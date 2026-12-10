// What a spell looks like, asked for the way a renderer can ask.
//
// `SpellMetadataClient` next door is `await load(ids)`, which is right for a window that opens
// with a list of spells in its hand. A cast is not that: it arrives between frames, for a spell
// nobody has mentioned before, and the renderer that wants to draw it is halfway through a frame
// and cannot await anything. So this is shaped like `EnvironmentClient.model` instead — ask every
// frame, get `undefined` until the answer lands, and never ask the same question twice.
//
// Two things are asked for that way, not one. A spell is named by `SMSG_SPELL_GO`; a *kit* is
// named by `SMSG_PLAY_SPELL_VISUAL` and `SMSG_PLAY_SPELL_IMPACT`, which carry a `SpellVisualKit`
// id and no spell at all. Slice S3 gave the second one a route, and the decision made here is that
// it shares this file's engine rather than getting a copy of it: the two differ in the path they
// fetch and in what a valid answer looks like, and in nothing else — same 200-id cap, same
// one-request-per-microtask batching, same bounded retry ladder, same "an answer of nothing is
// still an answer" cache. A second class with its own copy of `#drain` would be ninety lines that
// have to be kept in step by hand, and the failure mode of them drifting is a queue that retries
// forever. The queues themselves stay separate, because the two routes answer different questions.

import type {
  SpellVisualKit, SpellVisualKitRecord, SpellVisualMetadata,
} from "../../gateway/SpellVisual.js";

export type { SpellVisualKitRecord, SpellVisualMetadata };

/** The gateway takes at most this many ids at once, and says 400 above it. */
const BATCH = 200;

/**
 * A transient metadata failure backs off quickly, but is never made permanent. Once the ladder is
 * exhausted, later callers may retry at most once every thirty seconds for this client session.
 */
export const SPELL_VISUAL_RETRY_BACKOFF_MS = [2_000, 8_000, 30_000] as const;

/**
 * The `v` each route is asked with: the client's cache marker for the answer's shape, bumped by hand whenever the
 * gateway's answer gains a field (the history is beside each `url` below). The gateway does not read it.
 */
export const SPELL_VISUALS_ROUTE_VERSION = 15;
export const SPELL_VISUAL_KITS_ROUTE_VERSION = 5;

/**
 * One id-keyed metadata route, polled from inside a frame.
 *
 * Everything specific to a route is a method a subclass supplies; everything about *when* to ask
 * and what to remember lives here once.
 */
abstract class BatchedMetadataClient<Entry extends { id: number }> {
  onStatus: ((message: string, error: boolean) => void) | undefined;
  /** Fired after a successful batch has populated the cache, including empty answers. */
  onLoaded: ((ids: readonly number[]) => void) | undefined;
  protected readonly baseUrl: string;
  /** null marks an id the gateway answered for and that has nothing at all behind it. */
  readonly #cache = new Map<number, Entry | null>();
  readonly #queue = new Set<number>();
  readonly #inFlight = new Set<number>();
  readonly #failures = new Map<number, { attempts: number; after: number }>();
  readonly #now: () => number;
  #draining = false;
  #drainScheduled = false;

  constructor(gatewayWebSocketUrl: string, now: () => number = Date.now) {
    const url = new URL(gatewayWebSocketUrl);
    url.protocol = url.protocol === "wss:" || url.protocol === "https:" ? "https:" : "http:";
    this.baseUrl = url.origin;
    this.#now = now;
  }

  /** The URL one batch of ids is fetched from. */
  protected abstract url(ids: readonly number[]): string;
  /** Whether one element of the gateway's array is the shape this route promises. */
  protected abstract accept(value: unknown): value is Entry;
  /** Whether an accepted entry carries anything, or is the gateway saying "nothing here". */
  protected abstract meaningful(entry: Entry): boolean;

  /**
   * The record if it has arrived, and a request for it if it has not.
   *
   * Safe to call every frame for the same id: the answer is remembered either way, including the
   * answer "this id has nothing", which is 17,000 of the client's spells and would otherwise be
   * seventeen thousand requests that never stop.
   */
  get(id: number): Entry | undefined {
    const known = this.#cache.get(id);
    if (known !== undefined) return known ?? undefined;
    if (this.#queue.has(id) || this.#inFlight.has(id)) return undefined;
    const failure = this.#failures.get(id);
    if (failure && this.#now() < failure.after) return undefined;
    this.#queue.add(id);
    this.#scheduleDrain();
    return undefined;
  }

  /** Whether anything is still outstanding, for the diagnostics line. */
  get pending(): number {
    return this.#queue.size + this.#inFlight.size;
  }

  /**
   * One request per turn of the event loop, however many casts happened in that frame.
   *
   * A pull of eight mobs opens with eight casts inside one tick; batching them costs one round
   * trip instead of eight, and the gateway builds its table once either way.
   */
  #scheduleDrain(): void {
    if (this.#drainScheduled) return;
    this.#drainScheduled = true;
    queueMicrotask(() => {
      this.#drainScheduled = false;
      void this.#drain();
    });
  }

  async #drain(): Promise<void> {
    if (this.#draining) return;
    this.#draining = true;
    try {
      while (this.#queue.size > 0) {
        const batch = [...this.#queue].slice(0, BATCH);
        for (const id of batch) {
          this.#queue.delete(id);
          this.#inFlight.add(id);
        }
        try {
          const response = await fetch(this.url(batch));
          if (!response.ok) throw new Error(`Spell visual gateway returned ${response.status}`);
          const value: unknown = await response.json();
          if (!Array.isArray(value) || !value.every((entry) => this.accept(entry))) {
            throw new Error("Spell visual gateway returned invalid data");
          }
          const wanted = new Set(batch);
          for (const entry of value as Entry[]) {
            if (!wanted.has(entry.id)) continue;
            // A record with nothing in it is the gateway saying "this shows nothing", which is an
            // answer and is remembered as one.
            this.#cache.set(entry.id, this.meaningful(entry) ? entry : null);
          }
          // Anything a valid gateway answer omitted is remembered as nothing. A malformed answer
          // is rejected above and follows the bounded transient-failure ladder instead.
          for (const id of batch) if (!this.#cache.has(id)) this.#cache.set(id, null);
          for (const id of batch) this.#failures.delete(id);
          this.onLoaded?.(batch);
        } catch (error) {
          const now = this.#now();
          for (const id of batch) {
            const attempts = (this.#failures.get(id)?.attempts ?? 0) + 1;
            const wait = SPELL_VISUAL_RETRY_BACKOFF_MS[
              Math.min(attempts - 1, SPELL_VISUAL_RETRY_BACKOFF_MS.length - 1)
            ]!;
            this.#failures.set(id, {
              attempts,
              after: now + wait,
            });
          }
          this.onStatus?.(error instanceof Error ? error.message : String(error), true);
        } finally {
          for (const id of batch) this.#inFlight.delete(id);
        }
      }
    } finally {
      this.#draining = false;
    }
  }
}

export class SpellVisualClient extends BatchedMetadataClient<SpellVisualMetadata> {
  protected override url(ids: readonly number[]): string {
    // v=5 adds DBC model-attach transforms to visual kits, including patched Cone of Cold.
    // v=6 leaves a formerly cached HD-overlay answer behind when switching to classic.
    // v=7 carries `areaSize` on effect placements that author a non-identity AreaEffectSize.
    // v=8 (05.10-A7a-E, slice E: 6.12–6.14 together) carries the missile's motion script and columns, and
    // kit shakes and chain beams. An older gateway ignores `v` and answers the v=7 shape, which this
    // validator still accepts: the new keys are optional and the page flies/draws as before without them.
    // Keeping the cache marker here prevents an older "no visual" response from turning
    // Auto Shot back into a generic cast after the gateway has been upgraded.
    // v=9 (13.10, 6.12/6.13): the whole SpellChainEffects row and its Combo rows on a kit's chains, with their
    // persistent/fan flags; `beamEnds` on a visual with beams; `destRaw`; `followGround` whenever any of its
    // four columns says something. An older gateway answers v=8's shape: the new keys are optional, a chain row
    // without them is filled with zeros (a straight band, as before) and a missile keeps its chest aim.
    // v=10 (25.10, 6.27): a kit's `tint` (CharProc 1) and `flash` (CharProc 13); an older gateway answers v=9 without them.
    // v=11 (26.10, 6.27): the spell's `dispelType`; an older gateway answers v=10 without it (every effect may light).
    // v=12 (29.10): `ammoMissile`; an older gateway answers v=11 without it (no ammo flies, the shot still plays).
    // v=13 (11.11, 5.05): `sheathKeep` on a spell and on its kits (Wow.exe 0x0073b140's play flag 0x20); an older gateway
    // answers v=12 without it, and every kit start is then judged as a start that does not keep the weapon out.
    // v=14 (11.11, 6.12): a missile's raw MissileAttachment `launch` (Wow.exe 0x00720bf0's index); an older gateway
    // answers v=13 without it: the missile leaves from `attachment` as before, except that a row with a cast offset
    // is then read on the directed spell hand whatever its MissileAttachment is (SpellVisualAttach.ts).
    // v=15 (15.11, 6.12, 6.11): a missile's `launchNow` (SpellVisual.Flags & 4, Wow.exe 0x00732ff0) and a kit's
    // `unitAlpha` (CharProc 14, 0x007265c0); an older gateway answers v=14 without them, and such a missile then leaves
    // from the hand when its CastKit animates, and the kit leaves its unit's alpha alone, as before.
    return `${this.baseUrl}/dbc/spell-visuals?v=${SPELL_VISUALS_ROUTE_VERSION}&ids=${ids.join(",")}`;
  }

  protected override accept(value: unknown): value is SpellVisualMetadata {
    return isSpellVisual(value);
  }

  protected override meaningful(entry: SpellVisualMetadata): boolean {
    return hasAnything(entry);
  }
}

/**
 * The same engine, pointed at the route that answers by `SpellVisualKit` id.
 *
 * The kit inside an answer is byte-for-byte the record a phase of a spell's answer carries, so
 * `isKit` below is the validator both routes share rather than a second opinion about the same
 * shape.
 */
export class SpellVisualKitClient extends BatchedMetadataClient<SpellVisualKitRecord> {
  protected override url(ids: readonly number[]): string {
    // v=2 (13.10, 6.13): the same chain fields as `/dbc/spell-visuals?v=9`.
    // v=3 (25.10, 6.27): `tint` and `flash`, as `/dbc/spell-visuals?v=10`.
    // v=4 (11.11, 5.05): the kit's `sheathKeep` (Flags 0x100), as `/dbc/spell-visuals?v=13`.
    // v=5 (15.11, 6.11): the kit's `unitAlpha` (CharProc 14), as `/dbc/spell-visuals?v=15`.
    return `${this.baseUrl}/dbc/spell-visual-kits?v=${SPELL_VISUAL_KITS_ROUTE_VERSION}&ids=${ids.join(",")}`;
  }

  protected override accept(value: unknown): value is SpellVisualKitRecord {
    if (!value || typeof value !== "object") return false;
    const record = value as Record<string, unknown>;
    if (typeof record["id"] !== "number" || !Number.isSafeInteger(record["id"])) return false;
    return record["kit"] === undefined || isKit(record["kit"]);
  }

  protected override meaningful(entry: SpellVisualKitRecord): boolean {
    return entry.kit !== undefined;
  }
}

function hasAnything(visual: SpellVisualMetadata): boolean {
  return Boolean(
    visual.autoRepeat ?? visual.precast ?? visual.cast ?? visual.impact ?? visual.state ?? visual.stateDone ?? visual.channel
      ?? visual.casterImpact ?? visual.targetImpact ?? visual.missileTargeting ?? visual.instantArea
      ?? visual.impactArea ?? visual.persistentArea ?? visual.missile ?? visual.ammoMissile // 29.10
      ?? visual.missileSound ?? visual.animEventSound,
  );
}

/** One `SpellVisualKit`, wherever it arrives from: a phase of a spell, or the kit route. */
function isKit(value: unknown): value is SpellVisualKit {
  if (!value || typeof value !== "object") return false;
  const shape = value as Record<string, unknown>;
  if (typeof shape["startAnimation"] !== "number" || !Number.isFinite(shape["startAnimation"])
    || typeof shape["animation"] !== "number" || !Number.isFinite(shape["animation"])
    || typeof shape["sound"] !== "number" || !Number.isFinite(shape["sound"])) return false;
  return Array.isArray(shape["effects"]) && shape["effects"].every(isEffect) && isKitExtras(shape); // 05.10-A7a-E
}

/** 05.10-A7a-E (6.13): a kit's optional `shake` and `chains` (v=8); malformed is rejected, absent is fine. */
function isKitExtras(shape: Record<string, unknown>): boolean {
  const shake = shape["shake"];
  if (shake !== undefined) {
    if (!Array.isArray(shake)) return false;
    for (const row of shake) {
      if (!row || typeof row !== "object") return false;
      const fields = row as Record<string, unknown>;
      if (!["type", "direction", "amplitude", "frequency", "duration", "phase", "coefficient"]
        .every((field) => finite(fields[field]))) return false;
    }
  }
  const chains = shape["chains"];
  if (chains !== undefined) {
    if (!Array.isArray(chains)) return false;
    for (const chain of chains) {
      if (!chain || typeof chain !== "object") return false;
      const slot = chain as Record<string, unknown>;
      if (!finite(slot["slot"]) || !finite(slot["proc"]) || !finite(slot["param1"])) return false;
      for (const flag of ["persistent", "fan"]) if (slot[flag] !== undefined && typeof slot[flag] !== "boolean") return false; // 13.10
      if (!isChainEffect(slot["effect"])) return false;
      const combos = slot["combos"]; // 13.10
      if (combos !== undefined && (!Array.isArray(combos) || !combos.every(isChainEffect))) return false;
    }
  }
  // 25.10 (6.27): CharProc 1 / 13 — an 0xRRGGBB tint, and a flash with its hold and fade in milliseconds.
  const tint = shape["tint"];
  if (tint !== undefined && !(Number.isInteger(tint) && (tint as number) >= 0 && (tint as number) <= 0xffffff)) return false;
  const flash = shape["flash"];
  if (flash !== undefined) {
    if (!flash || typeof flash !== "object") return false;
    const fields = flash as Record<string, unknown>;
    if (!Number.isInteger(fields["colour"]) || (fields["colour"] as number) < 0 || (fields["colour"] as number) > 0xffffff) return false;
    if (!finite(fields["delayMs"]) || !finite(fields["durationMs"])) return false;
  }
  if (shape["sheathKeep"] !== undefined && shape["sheathKeep"] !== true) return false; // 5.05 (11.11)
  const unitAlpha = shape["unitAlpha"]; // 15.11 (6.11): CharProc 14
  if (unitAlpha !== undefined) {
    if (!unitAlpha || typeof unitAlpha !== "object") return false;
    const fields = unitAlpha as Record<string, unknown>;
    if (!finite(fields["alpha"]) || (fields["alpha"] as number) <= 0 || (fields["alpha"] as number) > 1) return false;
    if (!finite(fields["ms"]) || (fields["ms"] as number) < 0) return false;
  }
  return true;
}

/** 13.10 (6.13): the SpellChainEffects columns of v=9 (LightningBeam.ts reads all of them). */
const CHAIN_V9_FIELDS = [
  "jointOffsetRadius", "jointsPerMinorJoint", "minorJointsPerMajorJoint", "minorJointScale", "majorJointScale",
  "jointMoveSpeed", "jointSmoothness", "minDurationBetweenJoints", "maxDurationBetweenJoints", "waveHeight", "waveFreq",
  "waveSpeed", "minWaveAngle", "maxWaveAngle", "minWaveSpin", "maxWaveSpin", "arcHeight", "minArcAngle", "maxArcAngle",
  "minArcSpin", "maxArcSpin", "delayBetweenEffects", "minFlickerOnDuration", "maxFlickerOnDuration",
  "minFlickerOffDuration", "maxFlickerOffDuration", "pulseSpeed", "pulseOnLength", "pulseFadeLength", "wavePhase",
] as const;

/**
 * One chain row. A v=8 row (an older gateway) lacks the v=9 columns: they are filled with 0 here, which draws
 * the straight band of before (no joints off the line, no wave, arc, flicker or pulse); a present one must be finite.
 */
function isChainEffect(effect: unknown): boolean {
  if (!effect || typeof effect !== "object") return false;
  const fields = effect as Record<string, unknown>;
  if (typeof fields["texture"] !== "string") return false;
  if (!["id", "width", "avgSegLen", "noiseScale", "texCoordScale", "textureLength", "segDuration", "segDelay",
    "flags", "jointCount", "blendMode", "renderLayer"].every((field) => finite(fields[field]))) return false;
  const color = fields["color"];
  if (!Array.isArray(color) || color.length !== 4 || !color.every(finite)) return false;
  let filled = false;
  for (const field of CHAIN_V9_FIELDS) {
    if (fields[field] === undefined) {
      fields[field] = 0;
      filled = true;
    } else if (!finite(fields[field])) return false;
  }
  // A v=8 row has no flicker or pulse times: its Flags 0x10/0x20 would blink it every frame or hide it whole.
  if (filled) fields["flags"] = (fields["flags"] as number) & ~0x30;
  const combo = fields["combo"];
  if (combo === undefined) fields["combo"] = [];
  else if (!Array.isArray(combo) || !combo.every(finite)) return false;
  return true;
}

function isSpellVisual(value: unknown): value is SpellVisualMetadata {
  if (!value || typeof value !== "object") return false;
  const visual = value as Record<string, unknown>;
  if (typeof visual["id"] !== "number" || !Number.isSafeInteger(visual["id"])) return false;
  if (visual["autoRepeat"] !== undefined && typeof visual["autoRepeat"] !== "boolean") return false;
  if (visual["dispelType"] !== undefined && !(Number.isInteger(visual["dispelType"]) && (visual["dispelType"] as number) > 0)) return false; // 26.10
  if (visual["sheathKeep"] !== undefined && visual["sheathKeep"] !== true) return false; // 5.05 (11.11)
  for (const phase of [
    "precast", "cast", "impact", "state", "stateDone", "channel", "casterImpact", "targetImpact",
    "missileTargeting", "instantArea", "impactArea", "persistentArea",
  ]) {
    const kit = visual[phase];
    if (kit === undefined) continue;
    if (!isKit(kit)) return false;
  }
  const missile = visual["missile"];
  if (missile !== undefined) {
    if (!missile || typeof missile !== "object") return false;
    const shape = missile as Record<string, unknown>;
    if (typeof shape["path"] !== "string" || typeof shape["scale"] !== "number"
      || !Number.isFinite(shape["scale"])) return false;
    if (typeof shape["attachment"] !== "number" || !Number.isFinite(shape["attachment"])
      || typeof shape["speed"] !== "number" || !Number.isFinite(shape["speed"])) return false;
    if (shape["sound"] !== undefined
      && (typeof shape["sound"] !== "number" || !Number.isFinite(shape["sound"]))) return false;
    if (!isMissileExtras(shape)) return false; // 05.10-A7a-E
  }
  const ammo = visual["ammoMissile"]; // 29.10: a missile without its file (gateway SpellVisualAmmoMissile)
  if (ammo !== undefined) {
    if (!ammo || typeof ammo !== "object") return false;
    const shape = ammo as Record<string, unknown>;
    if (!finite(shape["attachment"]) || !finite(shape["speed"]) || !isMissileExtras(shape)) return false;
  }
  const ends = visual["beamEnds"]; // 13.10 (6.13)
  if (ends !== undefined) {
    if (!ends || typeof ends !== "object") return false;
    const shape = ends as Record<string, unknown>;
    if (!finite(shape["attachment"]) || !finite(shape["dest"])) return false;
    if (shape["destRaw"] !== undefined && shape["destRaw"] !== true) return false;
    for (const field of ["castOffset", "impactOffset"]) if (shape[field] !== undefined && !finiteTriple(shape[field])) return false;
  }
  for (const field of ["missileSound", "animEventSound", "durationMs"]) {
    if (visual[field] !== undefined
      && (typeof visual[field] !== "number" || !Number.isFinite(visual[field]))) return false;
  }
  return true;
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const finiteTriple = (value: unknown): boolean => Array.isArray(value) && value.length === 3 && value.every(finite);

/** 05.10-A7a-E (6.12): the optional missile columns of v=8; malformed is rejected, absent is fine. */
function isMissileExtras(shape: Record<string, unknown>): boolean {
  const motion = shape["motion"];
  if (motion !== undefined) {
    if (!motion || typeof motion !== "object") return false;
    const row = motion as Record<string, unknown>;
    if (!finite(row["id"]) || typeof row["script"] !== "string" || !finite(row["count"])
      || !Number.isInteger(row["count"]) || (row["count"] as number) < 1) return false;
  }
  for (const field of ["dest", "pathType", "launch"]) if (shape[field] !== undefined && !finite(shape[field])) return false; // 11.11: launch
  if (shape["destRaw"] !== undefined && shape["destRaw"] !== true) return false; // 13.10
  if (shape["launchNow"] !== undefined && shape["launchNow"] !== true) return false; // 15.11 (6.12)
  for (const field of ["castOffset", "impactOffset"]) if (shape[field] !== undefined && !finiteTriple(shape[field])) return false;
  const ground = shape["followGround"];
  if (ground !== undefined) {
    if (!ground || typeof ground !== "object") return false;
    const row = ground as Record<string, unknown>;
    if (!["height", "dropSpeed", "approach", "flags"].every((field) => finite(row[field]))) return false;
  }
  return true;
}

function isEffect(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const effect = value as Record<string, unknown>;
  if (typeof effect["path"] !== "string"
    || typeof effect["attachment"] !== "number"
    || !Number.isFinite(effect["attachment"])
    || typeof effect["scale"] !== "number"
    || !Number.isFinite(effect["scale"])) return false;
  // Optional, and rejected rather than ignored when malformed: a NaN here would reach a scale.
  if (effect["areaSize"] !== undefined
    && (typeof effect["areaSize"] !== "number" || !Number.isFinite(effect["areaSize"]))) return false;
  const transform = effect["transform"];
  if (transform === undefined) return true;
  if (!transform || typeof transform !== "object") return false;
  const shape = transform as Record<string, unknown>;
  return Array.isArray(shape["offset"]) && shape["offset"].length === 3
    && shape["offset"].every((value) => typeof value === "number" && Number.isFinite(value))
    && Array.isArray(shape["rotation"]) && shape["rotation"].length === 3
    && shape["rotation"].every((value) => typeof value === "number" && Number.isFinite(value));
}
