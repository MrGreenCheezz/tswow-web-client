/**
 * Keeps an effect that shows itself out of the draw until the warm pass has linked its programs.
 *
 * 12.12 (12.11). The effects of the air and the weather — leaves, pollen and fireflies, rain layers and splashes,
 * lightning, ground mist, cave dust, the rain cloud — are built hidden and decide for themselves, frame by frame,
 * when they are seen. A program is linked the first time its material is drawn, so the frame an effect first
 * appeared in paid for the link: on the movement route with the owner's settings the leaves' first frame was
 * 100 to 112 ms and the pollen's 28 ms, in every run.
 *
 * An object's own `visible` cannot hold it back: its effect sets that flag every frame. A material's `visible` is
 * a switch no effect touches, and three leaves a mesh or a point cloud whose material is not visible out of the
 * render list. So the gate closes on the material: `track` hands the object to the warm pass and hides each
 * material whose programs are not linked; `release`, after the frame's warm pass and before its submission,
 * shows a material again once they are, or after `maxFrames` passes regardless — the old first-draw cost, never
 * an effect that stays missing.
 */

import type * as THREE from "three";
import { programWarmupKind, type ProgramWarmup, type ProgramWarmupKind } from "./ProgramWarmup.js";

/** Warm passes a material waits for its programs before it is drawn anyway. */
export const EFFECT_PROGRAM_GATE_FRAMES = 120;

interface GatedMaterial {
  readonly geometry: THREE.BufferGeometry;
  readonly kind: ProgramWarmupKind;
  frames: number;
}

export class EffectProgramGate {
  readonly #warmup: Pick<ProgramWarmup, "registerObject" | "isLinked">;
  readonly #maxFrames: number;
  readonly #gated = new Map<THREE.Material, GatedMaterial>();
  /**
   * Materials this gate has decided about. The gate closes on a material once, when it first meets it: a later
   * `track` only renews the registration. Asking `isLinked` again about a material that is being drawn could
   * hide it for a frame — the warm pass answers for the programs it compiled, and a draw may have made others.
   */
  #seen = new WeakSet<THREE.Material>();

  constructor(warmup: Pick<ProgramWarmup, "registerObject" | "isLinked">, maxFrames = EFFECT_PROGRAM_GATE_FRAMES) {
    this.#warmup = warmup;
    this.#maxFrames = maxFrames;
  }

  /** Materials waiting for their programs. */
  get size(): number {
    return this.#gated.size;
  }

  /**
   * Hands every mesh and point cloud under `object` to the warm pass and closes the gate on each material that
   * would link on its first draw. Tracking an object again is cheap and wanted: the warm pass keeps a program
   * alive for a sleeping effect only while its keeper is among the recently registered, and a registration
   * renews that.
   */
  track(object: THREE.Object3D): void {
    this.#warmup.registerObject(object);
    object.traverse((child) => {
      const kind = programWarmupKind(child);
      if (!kind) return;
      const mesh = child as THREE.Mesh;
      const geometry = mesh.geometry;
      if (!geometry) return;
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        // A material hidden by its owner is not this gate's to show again.
        if (!material || !material.visible || this.#seen.has(material)) continue;
        this.#seen.add(material);
        if (this.#warmup.isLinked(material, geometry, kind)) continue;
        material.visible = false;
        this.#gated.set(material, { geometry, kind, frames: 0 });
      }
    });
  }

  /** Shows every material whose programs are linked now, or that has waited `maxFrames` passes. */
  release(): void {
    for (const [material, gated] of this.#gated) {
      if (gated.frames >= this.#maxFrames || this.#warmup.isLinked(material, gated.geometry, gated.kind)) {
        material.visible = true;
        this.#gated.delete(material);
      } else {
        gated.frames++;
      }
    }
  }

  /**
   * Opens every gate and forgets every decision: the world's resources are being dropped and the warm pass
   * forgets with them, so the next `track` of an object decides about its materials anew.
   */
  clear(): void {
    for (const material of this.#gated.keys()) material.visible = true;
    this.#gated.clear();
    this.#seen = new WeakSet();
  }
}
