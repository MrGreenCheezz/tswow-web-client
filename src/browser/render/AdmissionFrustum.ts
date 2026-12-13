/**
 * 13.12 (12.11, ENV-3): the frustum of one environment admission pass.
 *
 * `admitEnvironmentInto` asks `environmentObjectVisibleInFrustum` about every candidate — some
 * 1,450 on the bench's route, on every other frame. Each question checked all the planes for
 * malformed numbers (twice for a sphere: `unitSphereVisibleInFrustum` checks them again) and took
 * the length of every normal with a square root. The planes are the same for the whole pass.
 *
 * Here they are read once: checked, and kept as numbers with their normals' lengths. The answer for
 * a placement is the two functions' own, arithmetic for arithmetic — they stay the reference, and a
 * test holds this to them on malformed planes, spheres and boxes as well as on sound ones.
 */

import type { EnvironmentObject } from "../../gateway/VMapProtocol.js";
import type { EnvironmentVisibilitySphere, UnitFrustumPlane } from "./WorldRenderer3D.js";

/** A plane takes five numbers: its normal, its constant and the normal's length. */
const STRIDE = 5;

export class AdmissionFrustum {
  #planes: readonly UnitFrustumPlane[] = [];
  #margin = 0;
  /** Read at the first question, as the reference reads the planes only when asked. */
  #read = false;
  /** Everything is visible: no planes, a margin that is not one, or a malformed plane. */
  #open = true;
  #count = 0;
  #numbers = new Float64Array(6 * STRIDE);

  /** The planes and margin of the pass that follows. */
  set(planes: readonly UnitFrustumPlane[], margin: number): void {
    this.#planes = planes;
    this.#margin = margin;
    this.#read = false;
  }

  /** Lets go of the planes after a pass. */
  clear(): void {
    this.#planes = [];
    this.#read = false;
  }

  #readPlanes(): void {
    this.#read = true;
    this.#open = true;
    const planes = this.#planes;
    const margin = this.#margin;
    if (!Number.isFinite(margin) || margin < 0 || planes.length === 0) return;
    if (this.#numbers.length < planes.length * STRIDE) this.#numbers = new Float64Array(planes.length * STRIDE);
    const numbers = this.#numbers;
    // Every plane first: a malformed later plane must not let an earlier one turn a placement away.
    for (let index = 0; index < planes.length; index++) {
      const plane = planes[index];
      if (!plane) return;
      const { x: nx, y: ny, z: nz } = plane.normal;
      const constant = plane.constant;
      if (!Number.isFinite(nx) || !Number.isFinite(ny) || !Number.isFinite(nz)
        || !Number.isFinite(constant)) return;
      const normalLengthSquared = nx * nx + ny * ny + nz * nz;
      if (!(normalLengthSquared > 0) || !Number.isFinite(normalLengthSquared)) return;
      const at = index * STRIDE;
      numbers[at] = nx;
      numbers[at + 1] = ny;
      numbers[at + 2] = nz;
      numbers[at + 3] = constant;
      numbers[at + 4] = Math.sqrt(nx * nx + ny * ny + nz * nz);
    }
    this.#count = planes.length;
    this.#open = false;
  }

  /**
   * `environmentObjectVisibleInFrustum(object, planes, margin, sphere)`: a placement with a box by
   * its box, any other by `sphere` (visible when it has none).
   */
  sees(object: EnvironmentObject, sphere: EnvironmentVisibilitySphere | undefined): boolean {
    if (!this.#read) this.#readPlanes();
    if (this.#open) return true;
    const numbers = this.#numbers;
    const count = this.#count;
    const margin = this.#margin;
    const bounds = object.bounds;
    if (bounds === undefined) {
      if (!sphere) return true;
      const { x, y, z, radius } = sphere;
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)
        || !Number.isFinite(radius) || radius < 0) return true;
      for (let index = 0; index < count; index++) {
        const at = index * STRIDE;
        const distance = numbers[at]! * x + numbers[at + 1]! * y + numbers[at + 2]! * z + numbers[at + 3]!;
        if (!Number.isFinite(distance)) return true;
        if (distance < -(radius + margin) * numbers[at + 4]!) return false;
      }
      return true;
    }
    const { minX, minY, minZ, maxX, maxY, maxZ } = bounds;
    if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(minZ)
      || !Number.isFinite(maxX) || !Number.isFinite(maxY) || !Number.isFinite(maxZ)
      || minX > maxX || minY > maxY || minZ > maxZ) return true;
    // Scene bounds: x=[minX,maxX], y=[minZ,maxZ], z=[-maxY,-minY]; the corner furthest along the normal.
    for (let index = 0; index < count; index++) {
      const at = index * STRIDE;
      const nx = numbers[at]!;
      const ny = numbers[at + 1]!;
      const nz = numbers[at + 2]!;
      const x = nx >= 0 ? maxX : minX;
      const y = ny >= 0 ? maxZ : minZ;
      const z = nz >= 0 ? -minY : -maxY;
      const distance = nx * x + ny * y + nz * z + numbers[at + 3]!;
      if (!Number.isFinite(distance)) return true;
      if (distance < -margin * numbers[at + 4]!) return false;
    }
    return true;
  }
}
