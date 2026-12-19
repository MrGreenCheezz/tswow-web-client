import * as THREE from "three";

/**
 * 19.12 (12.11, 12.16): the program of each face pass of a material three draws in two passes, remembered between draws.
 *
 * three r185 draws a transparent two-sided material as back faces, then front faces (`renderObject`), and before each of
 * the two draws sets `material.needsUpdate`. Its `setProgram` then sees a changed version and derives the program anew:
 * the whole parameter record (`getParameters`), the cache key string, and a fresh list of uniforms — ≈4.5 KB of garbage a
 * draw, twice a batch, every frame, to land on the same two programs as the frame before (the bench's movement route:
 * 15 trees with a cobweb batch in view, 130 KB a frame of 520).
 *
 * The order of the faces is the picture of such a batch (alpha blend, no depth written), so it stays on three's two-pass
 * path. What is taken away is only the re-derivation: when the one thing that changed since this material's previous draw
 * is that bump, the remembered program and uniform list of this face are put back and the material's version marked seen,
 * so three goes on as it does for any material that was not touched. Every other reason three has to derive a program is
 * still three's to notice (the light setup, fog, instancing, skinning, the output space, tone mapping, …): it compares
 * them itself once the version matches.
 *
 * What is remembered is dropped whenever it may no longer be right:
 * - the version moved by anything but one bump since the previous draw (a real `needsUpdate`, a warm-up compile, a draw
 *   by another renderer): this face is derived by three, the other face's record is dropped;
 * - a draw left what three records about the conditions of the material's program different from before it (the fields
 *   its own reasons are compared with — `CONDITIONS`): the other face's record was made under the old ones, and is
 *   dropped. That is every case of three deriving a program for one of its own reasons (each of them is a comparison
 *   with one of these fields, which the derivation then rewrites), and the case of a material drawn by a plain mesh and
 *   an instanced one in one frame, which is derived as before;
 * - a program was compiled for the material (its uniform set is a new object): the other face's is dropped;
 * - three's record of the material is not the one the programs were remembered with (a restored context starts a new
 *   store, with no uniform set yet): nothing is put back;
 * - the previous draw of the material was not the other face (so this is not three's pair at all): nothing is put back.
 *
 * A property changed without `needsUpdate` is therefore noticed no sooner than on a one-sided material, where three never
 * looked without it.
 *
 * The fields read and written are three's own bookkeeping (`renderer.properties`): `__version`, `currentProgram`,
 * `uniformsList`, `uniforms`. `tests/two-pass-program-memo.test.mjs` pins the lines of three this rests on and runs the
 * memo against a model of them.
 */
export interface ThreeMaterialProperties {
  __version?: number;
  currentProgram?: unknown;
  uniformsList?: unknown;
  uniforms?: unknown;
  [condition: string]: unknown;
}

/**
 * What three r185 records with a material's program and compares before it trusts that program again
 * (`updateCommonMaterialProperties`, and what `getProgram` writes beside it).
 */
export const CONDITIONS: readonly string[] = [
  "lightsStateVersion", "needsLights", "outputColorSpace", "batching", "batchingColor", "instancing", "instancingColor",
  "instancingMorph", "skinning", "morphTargets", "morphNormals", "morphColors", "morphTargetsCount", "numClippingPlanes",
  "numIntersection", "vertexAlphas", "vertexTangents", "toneMapping", "fog", "envMap", "environment", "envMapRotation",
  "lightProbeGrid",
];

class FaceRecord {
  held = false;
  program: unknown = undefined;
  list: unknown = null;
}

class MaterialRecord {
  /** The material's version after its previous draw. */
  seen = Number.NaN;
  /** The side of its previous draw; -1 before the first. */
  lastSide = -1;
  /** The uniform set the lists were made from. */
  uniforms: unknown = undefined;
  readonly back = new FaceRecord();
  readonly front = new FaceRecord();
  /** This draw: the previous one was the other face and only three's bump lies between them. */
  paired = false;
  /** This draw: a record was put back. */
  restored = false;
  /** This draw: {@link CONDITIONS} as three held them before it. */
  readonly conditions: unknown[] = new Array<unknown>(CONDITIONS.length).fill(undefined);
}

/** Whether three draws this material as one face of a two-pass pair, or as a one-sided blend: the draws worth a look. */
export function twoPassFaceCandidate(material: THREE.Material): boolean {
  return material.transparent === true && material.forceSinglePass === false && material.side !== THREE.DoubleSide;
}

export class TwoPassProgramMemo {
  readonly #records = new WeakMap<THREE.Material, MaterialRecord>();
  /** Draws a record was put back for, and draws left to three, since the start (for the bench's probes and tests). */
  restoredDraws = 0;
  derivedDraws = 0;

  /** Before three's draw of `material` (a {@link twoPassFaceCandidate}); `properties` is three's record of it. */
  enter(material: THREE.Material, properties: ThreeMaterialProperties): void {
    let record = this.#records.get(material);
    if (record === undefined) {
      record = new MaterialRecord();
      this.#records.set(material, record);
    }
    const side = material.side;
    const face = side === THREE.BackSide ? record.back : record.front;
    record.paired = record.lastSide !== -1 && record.lastSide !== side && material.version === record.seen + 1;
    record.restored = record.paired && face.held && record.uniforms === properties.uniforms;
    const conditions = record.conditions;
    for (let index = 0; index < CONDITIONS.length; index++) conditions[index] = properties[CONDITIONS[index]!];
    if (record.restored) {
      properties.__version = material.version;
      properties.currentProgram = face.program;
      properties.uniformsList = face.list;
      this.restoredDraws++;
    } else {
      this.derivedDraws++;
    }
  }

  /** After the same draw. */
  leave(material: THREE.Material, properties: ThreeMaterialProperties): void {
    const record = this.#records.get(material);
    if (record === undefined) return;
    const side = material.side;
    const back = side === THREE.BackSide;
    const face = back ? record.back : record.front;
    const other = back ? record.front : record.back;
    if (!record.restored && !record.paired) other.held = false;
    if (properties.uniforms !== record.uniforms) {
      other.held = false;
      record.uniforms = properties.uniforms;
    }
    if (other.held) {
      const conditions = record.conditions;
      for (let index = 0; index < CONDITIONS.length; index++) {
        if (conditions[index] !== properties[CONDITIONS[index]!]) { other.held = false; break; }
      }
    }
    face.program = properties.currentProgram;
    face.list = properties.uniformsList;
    face.held = face.program !== undefined && face.list !== null && face.list !== undefined;
    record.seen = material.version;
    record.lastSide = side;
  }
}

const INSTALLED = new WeakMap<object, TwoPassProgramMemo>();

/**
 * Puts the memo around `renderer.renderBufferDirect`, once per renderer. Every draw passes through the wrapper; all but
 * the faces of a two-pass pair (and one-sided blends, which the memo then leaves alone) go straight on.
 */
export function installTwoPassProgramMemo(renderer: THREE.WebGLRenderer): TwoPassProgramMemo | undefined {
  const installed = INSTALLED.get(renderer);
  if (installed) return installed;
  type Direct = THREE.WebGLRenderer["renderBufferDirect"];
  const direct: Direct | undefined = renderer.renderBufferDirect;
  if (typeof direct !== "function" || typeof renderer.properties?.get !== "function") return undefined;
  const memo = new TwoPassProgramMemo();
  INSTALLED.set(renderer, memo);
  const wrapped: Direct = function (this: THREE.WebGLRenderer, camera, scene, geometry, material, object, group) {
    if (!twoPassFaceCandidate(material)) {
      direct.call(this, camera, scene, geometry, material, object, group);
      return;
    }
    // Read on every draw: three makes a new store when its context is restored (and nothing remembered matches it).
    const properties = this.properties.get(material) as ThreeMaterialProperties;
    memo.enter(material, properties);
    direct.call(this, camera, scene, geometry, material, object, group);
    memo.leave(material, properties);
  };
  renderer.renderBufferDirect = wrapped;
  return memo;
}
