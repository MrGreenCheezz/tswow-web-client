// 13.10 6.15: M2 ribbon emitters as Wow.exe's CRibbonEmitter runs them (read-only Ghidra, Wow.exe 3.3.5a 12340).
//
//   0x009808a0  Initialize(edgesPerSecond, edgeLifetime, …, rect {0,0,1,1}, rows = record+0x80, columns = +0x82):
//               the rate is ceil(edgesPerSecond) (+0x10c), the lifetime max(edgeLifetime, 0.25) (+0x110), the ring
//               holds ceil(lifetime · rate) + 2 edges — no fixed cap; one texture cell is 1/columns along the trail
//               (+0x5c) by 1/rows across it (+0x60).
//   0x00828a00  CM2Model::Animate, per ribbon per frame: colour (0x0097fb60), alpha × the model's alpha (0x0097fba0),
//               heightAbove/heightBelow (0x0097f610/0x0097f620), the texture slot (0x0097f5f0), visibility
//               (0x0097f570: hidden also forgets the previous position), then the bone frame (0x0097f940) and the
//               update (0x00980090) — the bone's Y axis (matrix row 1) is the ribbon's width, its Z axis (row 2)
//               the tangent the new edges curve along, record+0x08 its offset on the bone.
//   0x00980090  Update(dt): the first call steps 1/rate + 1e-4; dt is clamped to [0, lifetime]; edges whose
//               age + dt passes the lifetime retire first; dt · rate + carry new edges are laid along the curve
//               between last frame's bone and this one's (0x0097f700, 0x0097fef0: t = (i − carry)/(count − carry),
//               age −t·dt, then every edge ages by dt), and one more *head* edge is written at the bone itself
//               without advancing the ring, so the strip always reaches the bone. Gravity (record+0x7c, passed
//               unchanged by 0x00833a3b) moves every edge along world up by g·(2·age·dt + dt²), i.e. g·age² in all.
//               The vertex colour is the colour and alpha of the frame the edge was laid in — nothing fades it with
//               age; the length coordinate is cellU + age/lifetime · cellWidth, recomputed every frame from the
//               current slot (column = slot % columns, row = slot / columns: 0x0097f510).
//   0x00980b70  Render: the strip once per material/texture pair of the ribbon (`ParticleRender.ts`).
//
// 15.11 (6.15), read again (.runtime/re-2026-11-15/fx7/r1, r2): every frame 0x00980090 rewrites the texture
// coordinates of *every* laid edge from the current slot — u from +0x70 and the edge's age, v from +0x6c (first
// vertex, −Y·heightBelow) and +0x74 (second, +Y·heightAbove) — so a slot track that steps moves the whole strip to the
// new cell row at once; the row an edge was laid in is not kept. The draw (0x00980b70) is one triangle strip of
// 2·edges + 2 indices, oldest edge first, with the vertices relative to the bone's position (+0x2c) and the world
// matrix moved back by it; per material it sets the states `ribbonDrawState` below names.

import type { WvmRibbonEmitter, WvmTrack } from "../models/Wvm.js";
import { emitterTrackSequence, sampleTrack, type EmitterFrame } from "./Particles.js";

/**
 * 15.11 (6.15): the M2 material flag that turns a ribbon's depth test off. Model load 0x00832ea0 keeps, per ribbon
 * material, !(flags & 1) as lit, !(flags & 2) as fogged, !(flags & 8) as depth-tested, !(flags & 0x10) as
 * depth-writing and !(flags & 4) as culled, and 0x00980b70 sets them as GxRs 11, 12, 13 (DepthTest), 15
 * (DepthWrite) and 17 (Culling) before each pass. `Wvm.ts` calls this bit MATERIAL_BILLBOARD; on a ribbon it is the
 * depth test. Census of the client chain (`.runtime/re-2026-11-15/fx7/ribbon-census.txt`): 16 of 1,518 ribbon passes set
 * it (`shadowfury_impact_base`, `sealofvengeance_impact_base`), and all 1,518 set 0x10 — no ribbon writes depth.
 */
export const RIBBON_FLAG_NO_DEPTH_TEST = 0x08;

/**
 * 15.11 (6.15): the alpha reference of a ribbon pass, 0…1. 0x00980b70 → 0x00873ee0 takes it from the byte table
 * 0x00ad8b7c by the pass's Gx blend (M2 blend through 0x00a45570: 0→0, 1→1, 2→2, 3→10, 4→3, 5→4, 6→5), over 255:
 * opaque 0, alpha key 224, the others 1 — Gx blend 10 (M2 3, no-alpha add) reads 0. M2 blend 7 is past the end of
 * 0x00a45570 (no ribbon in the client uses it); here it has no gate.
 */
export function ribbonAlphaReference(blendMode: number): number {
  switch (blendMode) {
    case 1: return 224 / 255;
    case 2: case 4: case 5: case 6: return 1 / 255;
    default: return 0;
  }
}

/** 15.11 (6.15): the M2 material flag that leaves a ribbon pass unculled (0x00832ea0 keeps !(flags & 4) as culled). */
export const RIBBON_FLAG_TWO_SIDED = 0x04;

/**
 * 15.11 (fx11, 6.15): which face of this client's strip a culled ribbon keeps. Recorded on the stand (WowOracle
 * `runs/fx11-rib-haunt-500` #1023, `fx11-rib-assn-200` #1012, `fx11-rib2-*`): the two ribbons whose material leaves bit 4
 * clear (`haunt_missile`, `assassinate_missile`, flags 0x13) are drawn with D3DCULL_CW, the others with D3DCULL_NONE —
 * the same CW the original sets for a one-sided M2 batch, which this client draws as `FrontSide` over the file's own
 * triangle order. The original's strip runs below_k, above_k, below_k+1 (0x00980b70); `writeRibbonStrip` lays each quad
 * below_k, below_k+1, above_k+1, above_k — the opposite turn — so the face the original keeps is three's back face.
 */
export type RibbonFace = "both" | "back";

/** 15.11 (6.15): the M2 material flag that leaves a ribbon pass unlit (0x00832ea0 keeps !(flags & 1) as lit). */
export const RIBBON_FLAG_UNLIT = 0x01;

/**
 * 15.11 (fx11, 6.15): whether a ribbon pass is coloured by its vertices. Recorded on the stand (WowOracle
 * `runs/fx11-rib2-misd-300`, `-misd-800` #1005–1012: Misdirection's head ribbons, flags 0x14; `fx11-rib2-frog-200`,
 * `-frog-500`: ArrowFrog's, 0x16): a lit pass is drawn with the vertex shader `shaders\vertex\vs_3_0\color_t1.bls`,
 * which reads only position and texture coordinates and writes the colour 1.0 (its own `def c0`) for every vertex,
 * where an unlit pass (`cdiffuse_t1.bls`) passes the vertex diffuse — the ribbon's colour and alpha tracks — on. Under
 * the same pixel shader (`combiners_mod.bls`: texture × colour) a lit ribbon is its texture alone, unmodulated.
 */
export function ribbonVertexColoured(materialFlags: number): boolean {
  return (materialFlags & RIBBON_FLAG_UNLIT) !== 0;
}

/** 15.11 (6.15): the draw states one ribbon pass sets that this client follows (0x00980b70). */
export function ribbonDrawState(materialFlags: number, blendMode: number): { depthTest: boolean; alphaTest: number; face: RibbonFace; vertexColours: boolean } {
  return {
    depthTest: (materialFlags & RIBBON_FLAG_NO_DEPTH_TEST) === 0,
    alphaTest: ribbonAlphaReference(blendMode),
    face: (materialFlags & RIBBON_FLAG_TWO_SIDED) !== 0 ? "both" : "back",
    vertexColours: ribbonVertexColoured(materialFlags),
  };
}

export interface RibbonEdge {
  /** The bone's own path through the curve, for callers that ask where the trail is. */
  x: number; y: number; z: number;
  /** The two vertices, already placed: below = −Y·heightBelow side, above = +Y·heightAbove side. */
  belowX: number; belowY: number; belowZ: number;
  aboveX: number; aboveY: number; aboveZ: number;
  red: number; green: number; blue: number; alpha: number;
  age: number;
}

export interface RibbonSystem {
  readonly ribbon: WvmRibbonEmitter;
  readonly globalSequences: Uint32Array;
  /** The laid edges, oldest first. The head edge is apart: it is rewritten at the bone every frame. */
  readonly edges: RibbonEdge[];
  head: RibbonEdge | undefined;
  /** Fractional edges owed (0x00980090's +0x1c). */
  pending: number;
  /** Whether the first update, which steps one edge interval, has run (+0x160 bit 0x10). */
  started: boolean;
  /** Whether a previous bone frame exists to curve from (+0x160 bit 1). */
  placed: boolean;
  /** The current texture slot (+0x170). */
  slot: number;
  /** ceil(lifetime · ceil(edgesPerSecond)) + 2: how many edges the ring of 0x009808a0 holds. */
  readonly capacity: number;
  /** Last and this frame's bone: position, Y axis, Z axis (9 numbers each). */
  readonly previous: Float64Array;
  readonly current: Float64Array;
  /** Retired edges, kept so a long trail does not allocate an object per edge. */
  readonly spare: RibbonEdge[];
}

/** 0x009808a0: below a quarter of a second the lifetime is a quarter of a second (0x00aa2d0c = 0.25). */
export const RIBBON_MIN_LIFETIME = 0.25;

/** ceil(edgesPerSecond), as 0x009808a0 stores it (+0x10c). */
export function ribbonRate(ribbon: WvmRibbonEmitter): number {
  return ribbon.edgesPerSecond > 0 ? Math.ceil(ribbon.edgesPerSecond) : 0;
}

export function ribbonLifetime(ribbon: WvmRibbonEmitter): number {
  return Math.max(RIBBON_MIN_LIFETIME, Number.isFinite(ribbon.edgeLifetime) ? ribbon.edgeLifetime : 0);
}

/** The ring size of 0x009808a0: ceil(lifetime · ceil(rate)) + 2 (0x00a4040c = 2.0). */
export function ribbonCapacity(ribbon: WvmRibbonEmitter): number {
  return Math.ceil(ribbonLifetime(ribbon) * ribbonRate(ribbon)) + 2;
}

export function createRibbonSystem(ribbon: WvmRibbonEmitter, globalSequences: Uint32Array): RibbonSystem {
  return {
    ribbon, globalSequences, edges: [], head: undefined, pending: 0, started: false, placed: false, slot: 0,
    capacity: ribbonCapacity(ribbon), previous: new Float64Array(9), current: new Float64Array(9), spare: [],
  };
}

/** Rewinds one trail while retaining its authored tracks and array identity. */
export function resetRibbonSystem(system: RibbonSystem): void {
  system.edges.length = 0;
  system.head = undefined;
  system.pending = 0;
  system.started = false;
  system.placed = false;
  system.slot = 0;
  system.previous.fill(0);
  system.current.fill(0);
}

/** Advances one ordinary ribbon frame; a hitch is deliberately capped at 100 ms. */
export function stepRibbon(system: RibbonSystem, seconds: number, frame: EmitterFrame): void {
  stepRibbonOnce(system, seconds > 0 && Number.isFinite(seconds) ? Math.min(seconds, 0.1) : 0, frame);
}

/** Explicit, bounded async catch-up for a newly resolved ribbon system (at most one second, 100 ms steps). */
export function stepRibbonCatchUp(system: RibbonSystem, seconds: number, frame: EmitterFrame): void {
  const duration = Math.min(1, Math.max(0, Number.isFinite(seconds) ? seconds : 0));
  if (duration <= 0) {
    stepRibbonOnce(system, 0, frame);
    return;
  }
  const startAnimation = frame.animationStartMs ?? frame.animationMs;
  const startWorld = frame.worldStartMs ?? frame.worldMs;
  const steps = Math.ceil(duration / 0.1);
  for (let index = 0; index < steps; index++) {
    const elapsed = Math.min(0.1, duration - index * 0.1);
    if (elapsed <= 0) break;
    const fraction = (index * 0.1 + elapsed) / duration;
    stepRibbonOnce(system, elapsed, {
      ...frame,
      animationMs: startAnimation + (frame.animationMs - startAnimation) * fraction,
      worldMs: startWorld + (frame.worldMs - startWorld) * fraction,
    });
  }
}

function sample(system: RibbonSystem, value: WvmTrack, frame: EmitterFrame, fallback: number, component = 0): number {
  return sampleTrack(value, frame.animationMs, frame.worldMs, system.globalSequences, fallback, component,
    emitterTrackSequence(value, frame.sequence), frame.inSequence === true); // 26.10 (6.27)
}

/** Where the bone is and which way its Y and Z axes point, unnormalised (the bone's scale widens the strip). */
function boneFrame(ribbon: WvmRibbonEmitter, m: ArrayLike<number>, out: Float64Array): void {
  const [x, y, z] = ribbon.position;
  out[0] = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
  out[1] = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
  out[2] = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
  out[3] = m[4]!; out[4] = m[5]!; out[5] = m[6]!;
  out[6] = m[8]!; out[7] = m[9]!; out[8] = m[10]!;
}

function takeEdge(system: RibbonSystem): RibbonEdge {
  return system.spare.pop() ?? {
    x: 0, y: 0, z: 0, belowX: 0, belowY: 0, belowZ: 0, aboveX: 0, aboveY: 0, aboveZ: 0,
    red: 1, green: 1, blue: 1, alpha: 1, age: 0,
  };
}

/**
 * One point of 0x0097fef0's curve between last frame's bone (t = 0) and this one's (t = 1):
 * (1 − t)·(P + t·Zp·d) + t·(C − (1 − t)·Zc·d), for the bone itself and for its two width vertices.
 */
function placeEdge(system: RibbonSystem, edge: RibbonEdge, t: number, above: number, below: number): void {
  const p = system.previous;
  const c = system.current;
  const d = Math.hypot(c[0]! - p[0]!, c[1]! - p[1]!, c[2]! - p[2]!);
  const s = 1 - t;
  for (let axis = 0; axis < 3; axis++) {
    const from = p[axis]! + t * p[6 + axis]! * d;
    const to = c[axis]! - s * c[6 + axis]! * d;
    const centre = s * from + t * to;
    const belowAt = s * (from - p[3 + axis]! * below) + t * (to - c[3 + axis]! * below);
    const aboveAt = s * (from + p[3 + axis]! * above) + t * (to + c[3 + axis]! * above);
    if (axis === 0) { edge.x = centre; edge.belowX = belowAt; edge.aboveX = aboveAt; }
    else if (axis === 1) { edge.y = centre; edge.belowY = belowAt; edge.aboveY = aboveAt; }
    else { edge.z = centre; edge.belowZ = belowAt; edge.aboveZ = aboveAt; }
  }
}

function stepRibbonOnce(system: RibbonSystem, seconds: number, frame: EmitterFrame): void {
  const { ribbon, edges } = system;
  const rate = ribbonRate(ribbon);
  const lifetime = ribbonLifetime(ribbon);

  // 0x00828a00: the animated values of this frame.
  const visible = sample(system, ribbon.visibility, frame, 1) > 0.5;
  const above = sample(system, ribbon.heightAbove, frame, 0.5);
  const below = sample(system, ribbon.heightBelow, frame, 0.5);
  const red = sample(system, ribbon.color, frame, 1, 0);
  const green = sample(system, ribbon.color, frame, 1, 1);
  const blue = sample(system, ribbon.color, frame, 1, 2);
  // 11.11 (6.11): × the model's alpha (SetAlpha 0x0097fba0 gets track × m_effectiveAlpha), laid into new edges only.
  const modelAlpha = frame.modelAlpha === undefined ? 1 : Math.min(1, Math.max(0, frame.modelAlpha));
  const alpha = Math.min(1, Math.max(0, sample(system, ribbon.alpha, frame, 1))) * modelAlpha;
  system.slot = Math.max(0, Math.floor(sample(system, ribbon.textureSlot, frame, 0)));

  // 0x0097f570: hidden forgets the previous bone, so a ribbon that reappears does not curve in from where it was.
  if (!visible) system.placed = false;
  else {
    // 0x0097f940: last frame's bone becomes the previous one; the first frame is both.
    boneFrame(ribbon, frame.matrix, system.current);
    if (!system.placed) {
      system.previous.set(system.current);
      system.pending = 0;
      system.placed = true;
    }
  }

  // 0x00980090.
  let dt = seconds;
  if (!system.started && rate > 0) dt = 1 / rate + 1e-4;
  dt = Math.min(lifetime, Math.max(0, dt));
  while (edges.length > 0 && edges[0]!.age + dt > lifetime) system.spare.push(edges.shift()!);

  if (visible && system.placed && rate > 0) {
    const count = dt * rate + system.pending;
    const carry = system.pending;
    for (let index = 1; index <= Math.floor(count); index++) {
      const t = (index - carry) / (count - carry);
      const edge = takeEdge(system);
      placeEdge(system, edge, t, above, below);
      edge.age = -t * dt;
      edge.red = red; edge.green = green; edge.blue = blue; edge.alpha = alpha;
      edges.push(edge);
      // The ring holds the head too; the formula of 0x009808a0 never fills it, this only guards a bad record.
      if (edges.length >= system.capacity) system.spare.push(edges.shift()!);
    }
    system.pending = count - Math.floor(count);
    const head = system.head ?? takeEdge(system);
    placeEdge(system, head, 1, above, below);
    head.age = 0;
    head.red = red; head.green = green; head.blue = blue; head.alpha = alpha;
    system.head = head;
  }

  // Every laid edge ages; gravity runs along world up (Wow's z is the scene's y) as g·(2·age·dt + dt²).
  const gravity = ribbon.gravity;
  for (let index = 0; index < edges.length; index++) {
    const edge = edges[index]!;
    if (gravity !== 0) {
      const lift = (edge.age * 2 + dt) * gravity * dt;
      edge.y += lift;
      edge.belowY += lift;
      edge.aboveY += lift;
    }
    edge.age += dt;
  }
  system.started = true;
  if (visible) system.previous.set(system.current);
}

/**
 * The current slot's texture cell (0x0097f510, 0x009808a0): where it starts along the trail (+0x70) and how long it
 * is (+0x5c), and its row across the trail (+0x6c) and how tall (+0x60).
 */
function currentCell(system: RibbonSystem): { start: number; width: number; row: number; height: number } {
  const columns = Math.max(1, system.ribbon.textureColumns);
  const rows = Math.max(1, system.ribbon.textureRows);
  return {
    start: (system.slot % columns) / columns, width: 1 / columns,
    row: Math.floor(system.slot / columns) / rows, height: 1 / rows,
  };
}

/**
 * Writes the strip's triangles — laid edges oldest first, then the head at the bone — and says how many quads.
 * u = the current cell's start + age/lifetime · the cell's width, v = the current cell's row, below → above: both
 * from the slot of this frame for every edge, as 0x00980090 rewrites them.
 */
export function writeRibbonStrip(system: RibbonSystem, buffers: { positions: Float32Array; uvs: Float32Array; colors: Float32Array }): number {
  const { edges, head } = system;
  const lifetime = ribbonLifetime(system.ribbon);
  const { start, width, row, height } = currentCell(system);
  const capacity = Math.floor(buffers.positions.length / 12);
  const total = edges.length + (head ? 1 : 0);
  let quads = 0;
  for (let index = 0; index + 1 < total && quads < capacity; index++) {
    const near = edges[index]!;
    const far = index + 1 < edges.length ? edges[index + 1]! : head!;
    const at = quads * 12;
    const positions = buffers.positions;
    positions[at] = near.belowX; positions[at + 1] = near.belowY; positions[at + 2] = near.belowZ;
    positions[at + 3] = far.belowX; positions[at + 4] = far.belowY; positions[at + 5] = far.belowZ;
    positions[at + 6] = far.aboveX; positions[at + 7] = far.aboveY; positions[at + 8] = far.aboveZ;
    positions[at + 9] = near.aboveX; positions[at + 10] = near.aboveY; positions[at + 11] = near.aboveZ;

    const uNear = start + (near.age / lifetime) * width;
    const uFar = start + (far.age / lifetime) * width;
    const uvAt = quads * 8;
    const uvs = buffers.uvs;
    uvs[uvAt] = uNear; uvs[uvAt + 1] = row;
    uvs[uvAt + 2] = uFar; uvs[uvAt + 3] = row;
    uvs[uvAt + 4] = uFar; uvs[uvAt + 5] = row + height;
    uvs[uvAt + 6] = uNear; uvs[uvAt + 7] = row + height;

    const colorAt = quads * 16;
    const colors = buffers.colors;
    for (let corner = 0; corner < 4; corner++) {
      const edge = corner === 1 || corner === 2 ? far : near;
      const to = colorAt + corner * 4;
      colors[to] = edge.red;
      colors[to + 1] = edge.green;
      colors[to + 2] = edge.blue;
      colors[to + 3] = edge.alpha;
    }
    quads++;
  }
  return quads;
}
