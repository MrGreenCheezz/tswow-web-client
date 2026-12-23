/**
 * Plan item 3.12 (04.10, L4): the stat difference a shopping tooltip draws under the equipped item
 * — «Если вы замените этот предмет, произойдут следующие изменения характеристик:» (if you replace this item, the
 * following stat changes will occur) and one row per changed stat — as Wow.exe 3.3.5a 12340 builds it (read-only
 * Ghidra, 2026-10-04, described here in this file's own words):
 *
 * * `SetHyperlinkCompareItem` (0x00631850) draws it only when it was handed the anchor tooltip; the
 *   difference (0x00631590) is the hovered item's table less the equipped item's (0x0061dbc0), and
 *   nothing is drawn when either item's record is not in the cache.
 * * One item's table (0x0061f4c0, a record; 0x006206d0 an item object): 75 slots — slot 0 the DPS
 *   (float), slot 1 + i stat index i. Stats of type t add to index 11 + t (0x0061b990); type 38
 *   (attack power) also adds to melee (8) and ranged (9) attack power, type 39 to ranged only;
 *   armour and the six resistances are indices 0-6; each socket adds one per colour bit to 69-72
 *   (meta, red, yellow, blue; 0x0061b930); the shield's block value is 60; the DPS is Σ (min + max)
 *   · 0.5 / (delay · 0.001) over both damage rows, in float (0x0061f410).
 * * The merges (0x0061ba90 → 0x0061b9e0), run on each table and again on the difference: feral
 *   attack power equal to melee drops to 0; then a combined stat is added into its parts and shown
 *   as itself only when the parts end equal (the parts are then cleared), else it is cleared —
 *   spell power 56 ← 53, 52; hit 42 ← 27-29; crit 43 ← 30-32; hit taken 44 ← 33-35; crit taken
 *   45 ← 36-38; haste 47 ← 39-41; POWER_REGEN0 61 ← mana regeneration 54; attack power 7 ← 8, 9.
 * * The rows (0x0062d930): the DPS when |Δ| > FLT_EPSILON as `%s%c%.1f%s %s` — green `|cff00ff00`
 *   and `+` above zero, red `|cffff2020` and `-` otherwise, `|r`, ITEM_MOD_DAMAGE_PER_SECOND_SHORT;
 *   then indices 0-68 except 49 and 50 (the attack-power stat types, shown through 7-9), and last
 *   the four sockets with their icon, each non-zero one as `%s%c%d%s %s` (0x00623810), on a white
 *   row. Before the first row: a blank gold row and ITEM_DELTA_DESCRIPTION, gold, wrapped
 *   (0x006237c0). Labels (0x0061bb20): RESISTANCE<i>_NAME, ITEM_MOD_<type>_SHORT, ITEM_MOD_*
 *   ATTACK_POWER_SHORT, ITEM_MOD_BLOCK_VALUE_SHORT, ITEM_MOD_POWER_REGEN<n>_SHORT,
 *   ITEM_MOD_HEALTH_REGEN_SHORT, EMPTY_SOCKET_<COLOUR>.
 *
 * 3.12 (06.11): a random property or suffix (0x0061fa20) and a heirloom's scaling (0x0061f550) are added below.
 *
 * 3.12 (13.10), read-only Ghidra on Wow.exe (`.runtime/re-2026-10-11/glue-1110/t1013-e.txt`, `-f`, `-g`):
 * * The item's spell auras (0x0061f350 → 0x0061b5e0), added after the stats: each of the five spells of the
 *   record (+0x100, whatever its trigger) whose row has SPELL_ATTR0_PASSIVE (0x40); each of its effects that
 *   is APPLY_AURA (6) adds BasePoints + 1 (the die is not rolled) by its aura: 13 MOD_DAMAGE_DONE → spell
 *   damage (53), 22 MOD_RESISTANCE → armour and resistances 0-6 by the school mask, 85 MOD_POWER_REGEN →
 *   POWER_REGEN<misc> (61 + misc), 99 MOD_ATTACK_POWER → melee (8), 124 MOD_RANGED_ATTACK_POWER → ranged (9),
 *   123 MOD_TARGET_RESISTANCE → spell penetration (58) as −(BasePoints + 1), 135 MOD_HEALING_DONE → 52,
 *   150 → 26 (BLOCK_RATING's slot, as the client has it), 158 MOD_SHIELD_BLOCKVALUE → block value (60),
 *   161 MOD_HEALTH_REGEN_IN_COMBAT → 68, 189 MOD_RATING → each rating of the mask through the table at
 *   0x00ad2dc8 (rating i → stat type 11 + i for 0-19, none for 20-22, 37 expertise, 44 armour penetration).
 *   A row this page has not loaded leaves the table unknown — no difference — and is asked for.
 * * A druid's feral attack power (0x0061f410 → 0x0061a8f0, the active player's class 11 only): a weapon
 *   (class 2) whose inventory type's equip mask (0x00a2d288) has the main-hand bit 0x8000 — types 13, 17,
 *   21, 22 — and whose DPS (both damage halves over delay · 0.001, float) is above 54.81 gives
 *   floor((DPS − 54.81) · 14 + 0.5); the feral slot (10) gets that plus the melee slot (8), and the merge
 *   then clears it when the two are equal.
 */
import type { FrameXmlColor } from "../ui/framexml_compat/FrameXmlTypes.js";

/** What one item contributes: an ItemTemplate satisfies it. */
export interface GameTooltipStatSource {
  readonly stats: readonly { readonly type: number; readonly value: number }[];
  readonly resistances: readonly number[];
  readonly block: number;
  readonly damage: readonly { readonly min: number; readonly max: number }[];
  readonly delay: number;
  readonly sockets: readonly { readonly color: number }[];
  /** 3.12 (13.10): the record's class and inventory type, for a druid's feral attack power (0x0061a8f0). */
  readonly itemClass?: number;
  readonly inventoryType?: number;
  /**
   * 3.12 (13.10): the APPLY_AURA effects of the record's passive spells (0x0061f350 → 0x0061b5e0); absent
   * reads as none, `null` as not known yet (a row not loaded: `gameTooltipStatTableKnown` is false).
   */
  readonly spellAuras?: readonly GameTooltipItemAura[] | null;
  /**
   * 3.12 (06.11): what the link's random property or suffix adds (0x0061fa20, ItemRandomProperties.ts); absent
   * reads as none, `null` as not known yet (the tables or a type-3 spell row still on the way).
   */
  readonly randomEffects?: readonly GameTooltipRandomEffect[] | null;
  /** 3.12 (06.11): a heirloom's table at the level; `null` while the tables are on their way. */
  readonly scaled?: GameTooltipScaled | null;
}

/**
 * 3.12 (06.11): a heirloom at the level (0x0061f550, ItemScaling.ts): the distribution's stats, and what its flags take
 * from the level's row — armour (0xf801e0), the per-second damage pair (0x7e00), spell power (0x8000). `valid` is
 * whether both the distribution and the row are there; without them the table stays empty.
 */
export interface GameTooltipScaled {
  readonly valid: boolean;
  readonly stats: readonly { readonly type: number; readonly value: number }[];
  readonly armor?: number;
  readonly dps?: { readonly min: number; readonly max: number };
  readonly spellPower?: number;
}

/**
 * 3.12 (06.11): one effect of a random enchantment, as 0x0061f2b0 adds it: type 4 to resistance `arg`, type 5
 * to stat type `arg` (attack power also to melee and ranged, ranged attack power to ranged), type 3 its
 * spell's APPLY_AURA effects (0x0061b5e0), given as `auras`.
 */
export interface GameTooltipRandomEffect {
  readonly type: number;
  readonly arg: number;
  readonly amount: number;
  readonly auras?: readonly GameTooltipItemAura[];
}

/** 3.12 (13.10): one APPLY_AURA effect of a passive item spell: SpellEffect aura, MiscValue, BasePoints. */
export interface GameTooltipItemAura {
  readonly aura: number;
  readonly misc: number;
  readonly basePoints: number;
}

/** 3.12 (13.10): 0x00ad2dc8 — combat rating i → the stat type its MOD_RATING aura adds to; -1 none. */
const RATING_STAT_TYPES: readonly number[] = [
  11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, -1, -1, -1, 37, 44,
];

/** 3.12 (13.10): 0x0061b5e0 — one aura into the table (slot = 1 + index). */
function addAura(table: number[], { aura, misc, basePoints }: GameTooltipItemAura): void {
  const amount = basePoints + 1;
  const add = (index: number, value: number): void => { table[1 + index] = table[1 + index]! + value; };
  switch (aura) {
    case 13: add(53, amount); break; // MOD_DAMAGE_DONE → +0xd8
    case 22: for (let school = 0; school < 7; school += 1) if ((misc & (1 << school)) !== 0) add(school, amount); break;
    case 85: if (misc >= 0 && 61 + misc < GAME_TOOLTIP_STAT_SLOTS - 1) add(61 + misc, amount); break; // +0xf8 + misc·4
    case 99: add(MELEE_ATTACK_POWER, amount); break;
    case 123: add(58, -1 - basePoints); break; // MOD_TARGET_RESISTANCE: −(BasePoints + 1)
    case 124: add(RANGED_ATTACK_POWER, amount); break;
    case 135: add(52, amount); break;
    case 150: add(26, amount); break;
    case 158: add(BLOCK_VALUE, amount); break;
    case 161: add(68, amount); break;
    case 189:
      for (let rating = 0; rating < RATING_STAT_TYPES.length; rating += 1) {
        const type = RATING_STAT_TYPES[rating]!;
        if ((misc & (1 << rating)) !== 0 && type !== -1) add(STAT_TYPE_BASE + type, amount);
      }
      break;
    default: break;
  }
}

/** 3.12 (06.11): 0x0061f2b0 — one random enchantment effect into the table. */
function addRandom(table: number[], { type, arg, amount, auras }: GameTooltipRandomEffect): void {
  const add = (index: number, value: number): void => {
    if (index >= 0 && index < GAME_TOOLTIP_STAT_SLOTS - 1) table[index] = table[index]! + value;
  };
  if (type === 3) for (const aura of auras ?? []) addAura(table, aura);
  else if (type === 4) add(1 + arg, amount);
  else if (type === 5) {
    add(1 + STAT_TYPE_BASE + arg, amount);
    if (arg === ITEM_MOD_ATTACK_POWER) add(1 + MELEE_ATTACK_POWER, amount);
    if (arg === ITEM_MOD_ATTACK_POWER || arg === ITEM_MOD_RANGED_ATTACK_POWER) add(1 + RANGED_ATTACK_POWER, amount);
  }
}

/** 3.12 (13.10): 0x00a2d288's inventory types whose equip mask has the main-hand bit 0x8000. */
const FERAL_INVENTORY_TYPES = new Set([13, 17, 21, 22]);
const ITEM_CLASS_WEAPON = 2;
/** 0x00a246f4 (54.81f) and 0x00a246f8 (14.0f). */
const FERAL_DPS_FLOOR = Math.fround(54.81);
const FERAL_PER_DPS = 14;

/** 3.12 (13.10): 0x0061a8f0 — the feral attack power of a weapon whose damage halves sum to `halves`. */
export function gameTooltipFeralAttackPower(item: GameTooltipStatSource, halves: number): number {
  if (item.itemClass !== ITEM_CLASS_WEAPON || !FERAL_INVENTORY_TYPES.has(item.inventoryType ?? -1) || !(item.delay > 0)) return 0;
  const f = Math.fround;
  const dps = f(halves / f(f(item.delay) * f(0.001)));
  if (!(dps > FERAL_DPS_FLOOR)) return 0;
  return Math.trunc(Math.floor((dps - FERAL_DPS_FLOOR) * FERAL_PER_DPS + 0.5));
}

/** Slot 0 the DPS, slot 1 + i stat index i, the last slot the client's flag word (always 0 here). */
export const GAME_TOOLTIP_STAT_SLOTS = 0x4b;

/** One row of the difference, in the shape GlueTooltipExtras writes. */
export interface GameTooltipStatDeltaRow {
  readonly text: string;
  readonly color: FrameXmlColor;
  readonly wrap?: boolean;
}

const GOLD: FrameXmlColor = Object.freeze({ r: 1, g: 210 / 255, b: 0, a: 1 });
const WHITE: FrameXmlColor = Object.freeze({ r: 1, g: 1, b: 1, a: 1 });
const GREEN = "|cff00ff00";
const RED = "|cffff2020";
/** FLT_EPSILON (0x009ea624). */
const DPS_EPSILON = 1.1920928955078125e-7;

const STAT_TYPE_BASE = 11;
const ATTACK_POWER = 7;
const MELEE_ATTACK_POWER = 8;
const RANGED_ATTACK_POWER = 9;
const FERAL_ATTACK_POWER = 10;
const ITEM_MOD_ATTACK_POWER = 38;
const ITEM_MOD_RANGED_ATTACK_POWER = 39;
const BLOCK_VALUE = 60;
/** 3.12 (06.11): 0x0061f550 adds a heirloom's spell power at table +0xe4, the combined spell power (56). */
const SCALED_SPELL_POWER = 56;
const SOCKET_FIRST = 69;
const SOCKET_COLORS = ["Meta", "Red", "Yellow", "Blue"] as const;
/** The highest stat type the table has a slot for (11 + 61 = 72). */
const MAX_STAT_TYPE = 61;

/** The stat type names of the client's table at 0x00ad65e8 (+0x2c), types 0-48; "" has no name. */
const STAT_TYPE_NAMES: readonly string[] = [
  "MANA", "HEALTH", "", "AGILITY", "STRENGTH", "INTELLECT", "SPIRIT", "STAMINA", "", "", "", "",
  "DEFENSE_SKILL_RATING", "DODGE_RATING", "PARRY_RATING", "BLOCK_RATING", "HIT_MELEE_RATING",
  "HIT_RANGED_RATING", "HIT_SPELL_RATING", "CRIT_MELEE_RATING", "CRIT_RANGED_RATING", "CRIT_SPELL_RATING",
  "HIT_TAKEN_MELEE_RATING", "HIT_TAKEN_RANGED_RATING", "HIT_TAKEN_SPELL_RATING", "CRIT_TAKEN_MELEE_RATING",
  "CRIT_TAKEN_RANGED_RATING", "CRIT_TAKEN_SPELL_RATING", "HASTE_MELEE_RATING", "HASTE_RANGED_RATING",
  "HASTE_SPELL_RATING", "HIT_RATING", "CRIT_RATING", "HIT_TAKEN_RATING", "CRIT_TAKEN_RATING",
  "RESILIENCE_RATING", "HASTE_RATING", "EXPERTISE_RATING", "ATTACK_POWER", "RANGED_ATTACK_POWER", "",
  "SPELL_HEALING_DONE", "SPELL_DAMAGE_DONE", "MANA_REGENERATION", "ARMOR_PENETRATION_RATING",
  "SPELL_POWER", "HEALTH_REGEN", "SPELL_PENETRATION", "BLOCK_VALUE",
];

/** 0x0061ba90's merges: the combined stat and its parts, in the client's order. */
const MERGES: readonly (readonly [number, readonly number[]])[] = [
  [56, [53, 52]], [42, [27, 28, 29]], [43, [30, 31, 32]], [44, [33, 34, 35]], [45, [36, 37, 38]],
  [47, [39, 40, 41]], [61, [54]], [ATTACK_POWER, [MELEE_ATTACK_POWER, RANGED_ATTACK_POWER]],
];

/** 0x0061b9e0 with its last argument 1. */
function spread(table: number[], combined: number, parts: readonly number[]): void {
  const value = table[1 + combined]!;
  let equal = true;
  let previous = 0;
  for (let index = 0; index < parts.length; index += 1) {
    const slot = 1 + parts[index]!;
    table[slot] = table[slot]! + value;
    equal = equal && (index === 0 || table[slot] === previous);
    previous = table[slot]!;
  }
  if (!equal) {
    table[1 + combined] = 0;
    return;
  }
  table[1 + combined] = table[1 + parts[0]!]!;
  for (const part of parts) table[1 + part] = 0;
}

/** 0x0061ba90. */
function merge(table: number[]): void {
  if (table[1 + MELEE_ATTACK_POWER] === table[1 + FERAL_ATTACK_POWER]) table[1 + FERAL_ATTACK_POWER] = 0;
  for (const [combined, parts] of MERGES) spread(table, combined, parts);
}

/**
 * One item's table (0x0061f4c0, then 0x0061ba90). 3.12 (13.10): with the spell auras (0x0061f350) and, for a
 * druid (`druid`: the active player's class is 11), the feral attack power (0x0061f410 → 0x0061a8f0).
 */
export function gameTooltipItemStats(item: GameTooltipStatSource, druid = false): number[] {
  const table = new Array<number>(GAME_TOOLTIP_STAT_SLOTS).fill(0);
  // 3.12 (06.11): a heirloom is 0x0061f550's table instead (0x006265c0, 0x006206d0).
  if (item.scaled) {
    scaledStats(table, item, item.scaled, druid);
    merge(table);
    return table;
  }
  addStats(table, item.stats);
  for (const aura of item.spellAuras ?? []) addAura(table, aura); // 3.12 (13.10): 0x0061f350 after 0x0061b990
  addResistances(table, item);
  for (const socket of item.sockets.slice(0, 3)) {
    for (let bit = 0; bit < 4; bit += 1) {
      if ((socket.color & (1 << bit)) !== 0) table[1 + SOCKET_FIRST + bit] = table[1 + SOCKET_FIRST + bit]! + 1;
    }
  }
  table[1 + BLOCK_VALUE] = table[1 + BLOCK_VALUE]! + item.block;
  addRecordDamage(table, item, druid);
  // 3.12 (06.11): 0x006265c0 adds the link's random property after the record (0x0061fa20), before the merges.
  for (const effect of item.randomEffects ?? []) addRandom(table, effect);
  merge(table);
  return table;
}

/** 0x0061b990: stats of type t to index 11 + t; attack power also to melee and ranged, ranged attack power to ranged. */
function addStats(table: number[], stats: readonly { readonly type: number; readonly value: number }[], from = 0): void {
  for (const { type, value } of stats) {
    if (!Number.isInteger(type) || type < from || type > MAX_STAT_TYPE) continue;
    table[1 + STAT_TYPE_BASE + type] = table[1 + STAT_TYPE_BASE + type]! + value;
    if (type === ITEM_MOD_ATTACK_POWER) table[1 + MELEE_ATTACK_POWER] = table[1 + MELEE_ATTACK_POWER]! + value;
    if (type === ITEM_MOD_ATTACK_POWER || type === ITEM_MOD_RANGED_ATTACK_POWER) {
      table[1 + RANGED_ATTACK_POWER] = table[1 + RANGED_ATTACK_POWER]! + value;
    }
  }
}

/** 0x0061b8e0: armour and the six resistances of the record. */
function addResistances(table: number[], item: GameTooltipStatSource): void {
  for (let school = 0; school < 7; school += 1) table[1 + school] = table[1 + school]! + (item.resistances[school] ?? 0);
}

/** 0x0061f410 in float: (max + min) · 0.5 / (delay · 0.001), each damage row on its own; a druid's feral power. */
function addRecordDamage(table: number[], item: GameTooltipStatSource, druid: boolean): void {
  const f = Math.fround;
  const seconds = f(f(item.delay) * f(0.001));
  let dps = 0;
  let halves = 0;
  for (const damage of item.damage.slice(0, 2)) {
    const half = f(f(f(damage.max) + f(damage.min)) * 0.5);
    halves = f(halves + half);
    dps = f(half / seconds + dps);
  }
  table[0] = dps;
  // 3.12 (13.10): 0x0061f410 — the feral slot gets the weapon's feral power plus the melee slot.
  if (druid) table[1 + FERAL_ATTACK_POWER] = table[1 + FERAL_ATTACK_POWER]! + gameTooltipFeralAttackPower(item, halves) + table[1 + MELEE_ATTACK_POWER]!;
}

/** 0x00a25098 (0.0005f): a per-second damage pair times the delay in ms is twice the average hit. */
const HALF_SECONDS_PER_MS = Math.fround(0.0005);

/**
 * 3.12 (06.11): 0x0061f550 — nothing at all without both rows; else the passive auras, the distribution's stats of a
 * type above 0, the scaled armour (else the record's resistances), the scaled DPS (else the record's damage) with a
 * druid's feral power from it, and the scaled spell power into the combined slot. No sockets and no block.
 */
function scaledStats(table: number[], item: GameTooltipStatSource, scaled: GameTooltipScaled, druid: boolean): void {
  if (!scaled.valid) return;
  for (const aura of item.spellAuras ?? []) addAura(table, aura);
  addStats(table, scaled.stats, 1);
  if (scaled.armor === undefined) addResistances(table, item);
  else table[1] = table[1]! + scaled.armor;
  if (scaled.dps === undefined) addRecordDamage(table, item, druid);
  else {
    const f = Math.fround;
    const sum = f(scaled.dps.min + scaled.dps.max);
    table[0] = f(f(0.5) * sum);
    const halves = f(sum * f(item.delay) * HALF_SECONDS_PER_MS);
    if (druid) table[1 + FERAL_ATTACK_POWER] = table[1 + FERAL_ATTACK_POWER]! + gameTooltipFeralAttackPower(item, halves) + table[1 + MELEE_ATTACK_POWER]!;
  }
  if (scaled.spellPower !== undefined) table[1 + SCALED_SPELL_POWER] = table[1 + SCALED_SPELL_POWER]! + scaled.spellPower;
}

/**
 * L4-review (04.10): the random property (or, negative, suffix) id a chat link carries — its seventh
 * number after the entry (`item:entry:enchant:gem1:gem2:gem3:gem4:random:seed:level`); 0 without one.
 */
export function gameTooltipLinkRandomProperty(link: string | undefined): number {
  if (typeof link !== "string") return 0;
  const match = /(?:^|\|H)item:-?\d+((?::-?\d*)*)/.exec(link);
  const value = Number(match?.[1]?.split(":")[6] ?? 0);
  return Number.isFinite(value) ? Math.trunc(value) : 0;
}

/**
 * L4-review (04.10): whether the table Wow.exe builds for this item is known here. 3.12 (06.11): a record with a
 * ScalingStatValue (+0xbc) is built from ScalingStatDistribution at a level instead (0x006265c0 / 0x006206d0 →
 * 0x0061f550), known once `scaled` is — no difference before, rather than a wrong one from its bare template; an
 * instance with a random property or suffix adds that property's enchantments (→ 0x0061fa20), known once
 * `randomEffects` is (a heirloom takes none).
 */
export function gameTooltipStatTableKnown(
  item: {
    readonly scalingStatValue?: number; readonly spellAuras?: readonly GameTooltipItemAura[] | null;
    readonly randomEffects?: readonly GameTooltipRandomEffect[] | null; readonly scaled?: GameTooltipScaled | null;
  }, link: string | undefined,
): boolean {
  // 3.12 (13.10): + a spell row not loaded yet (`spellAuras: null`).
  if (item.spellAuras === null) return false;
  if ((item.scalingStatValue ?? 0) !== 0) return item.scaled !== undefined && item.scaled !== null;
  return gameTooltipLinkRandomProperty(link) === 0 || Array.isArray(item.randomEffects);
}

/** 0x0061dbc0: hovered − equipped, merged again. */
export function gameTooltipStatDelta(hovered: readonly number[], worn: readonly number[]): number[] {
  const delta = new Array<number>(GAME_TOOLTIP_STAT_SLOTS).fill(0);
  delta[0] = Math.fround((hovered[0] ?? 0) - (worn[0] ?? 0));
  for (let slot = 1; slot < GAME_TOOLTIP_STAT_SLOTS - 1; slot += 1) delta[slot] = (hovered[slot] ?? 0) - (worn[slot] ?? 0);
  merge(delta);
  return delta;
}

/** 0x0061bb20's GlobalStrings key for stat index `index` (0-68); undefined past them. */
function statKey(index: number): string | undefined {
  if (index < 7) return `RESISTANCE${index}_NAME`;
  if (index === ATTACK_POWER) return "ITEM_MOD_ATTACK_POWER_SHORT";
  if (index === MELEE_ATTACK_POWER) return "ITEM_MOD_MELEE_ATTACK_POWER_SHORT";
  if (index === RANGED_ATTACK_POWER) return "ITEM_MOD_RANGED_ATTACK_POWER_SHORT";
  if (index === FERAL_ATTACK_POWER) return "ITEM_MOD_FERAL_ATTACK_POWER_SHORT";
  if (index < 60) {
    const name = STAT_TYPE_NAMES[index - STAT_TYPE_BASE] ?? "";
    return name ? `ITEM_MOD_${name}_SHORT` : "_SHORT";
  }
  if (index === BLOCK_VALUE) return "ITEM_MOD_BLOCK_VALUE_SHORT";
  if (index < 68) return `ITEM_MOD_POWER_REGEN${index - 61}_SHORT`;
  if (index === 68) return "ITEM_MOD_HEALTH_REGEN_SHORT";
  return undefined;
}

/** The rows 0x0062d930 writes for a difference; none when nothing changed. */
export function gameTooltipStatDeltaRows(
  delta: readonly number[], globalString: (key: string) => string | undefined,
): GameTooltipStatDeltaRow[] {
  const rows: GameTooltipStatDeltaRow[] = [];
  const label = (key: string): string => globalString(key) ?? "";
  const header = (): void => {
    if (rows.length > 0) return;
    rows.push({ text: " ", color: GOLD });
    rows.push({ text: label("ITEM_DELTA_DESCRIPTION"), color: GOLD, wrap: true });
  };
  const change = (value: number, text: string): void => {
    if (value === 0 || !Number.isFinite(value)) return;
    header();
    rows.push({ text: `${value > 0 ? GREEN : RED}${value > 0 ? "+" : "-"}${Math.abs(value)}|r ${text}`, color: WHITE });
  };
  const dps = delta[0] ?? 0;
  // A NaN (two items without a weapon delay) fails the comparison and writes nothing, as in x87.
  if (Math.abs(dps) > DPS_EPSILON) {
    header();
    const up = dps > 0;
    rows.push({
      text: `${up ? GREEN : RED}${up ? "+" : "-"}${Math.abs(dps).toFixed(1)}|r ${label("ITEM_MOD_DAMAGE_PER_SECOND_SHORT")}`,
      color: WHITE,
    });
  }
  for (let index = 0; index < SOCKET_FIRST; index += 1) {
    if (index === STAT_TYPE_BASE + ITEM_MOD_ATTACK_POWER || index === STAT_TYPE_BASE + ITEM_MOD_RANGED_ATTACK_POWER) continue;
    const value = delta[1 + index] ?? 0;
    if (value !== 0) change(value, label(statKey(index)!));
  }
  SOCKET_COLORS.forEach((colour, offset) => {
    const value = delta[1 + SOCKET_FIRST + offset] ?? 0;
    if (value === 0) return;
    change(value, `|TInterface\\ItemSocketingFrame\\UI-EmptySocket-${colour}.blp:12|t  ${label(`EMPTY_SOCKET_${colour.toUpperCase()}`)}`);
  });
  return rows;
}
