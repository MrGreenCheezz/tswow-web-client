/**
 * Ground cover as instance matrices, kept by detail cell (12.12, catalogue ENV-6).
 *
 * A tuft's matrix is a pure function of its cell — position, turn and size never depend on where the
 * player stands — yet every four-yard rebuild used to copy the five numbers of each tuft into a field
 * and compose forty thousand matrices from them again. Here a cell composes its matrices once, by
 * model, when a rebuild first reaches it, and a rebuild copies them: whole blocks for a cell that
 * lies inside the window, tuft by tuft for one the window's edge or the budget cuts.
 *
 * The tufts are, float for float, the ones `scatterGroundCover` with a deferred distance fade followed
 * by `writeGroundCoverInstanceMatrices` gives: the same cells nearest first, the same clip, the same
 * budget, the same order of models. A test walks both and compares the bytes.
 *
 * The second step (GroundCoverSlots.ts): a model the caller says need not keep the walk's order has
 * the tufts of a cell that stands whole in the field stay in their slots from one rebuild to the
 * next, so a rebuild writes only the cells that came and went and the few the edge cut. Such a
 * model's buffer holds the same tufts as before in another order. A model that keeps its order —
 * every model, unless the caller says otherwise — is still written over in walk order, in the same
 * order float for float.
 */
import {
  visitGroundCoverCells, writeGroundCoverInstanceMatrices,
  type GroundCoverBatch, type GroundCoverWalkOptions, type GrownCell,
} from "./GroundCover.js";
import {
  GROUND_COVER_MATRIX, appendGroundCoverBlock, appendGroundCoverTuft, beginGroundCoverSlots,
  createGroundCoverModelSlots, holdGroundCoverBlock, releaseGroundCoverSlots, settleGroundCoverSlots,
  turnGroundCoverSlots,
  type GroundCoverMatrixBatch, type GroundCoverModelSlots, type GroundCoverPlaces,
} from "./GroundCoverSlots.js";

export { GROUND_COVER_UPDATE_RANGES, type GroundCoverMatrixBatch } from "./GroundCoverSlots.js";

/** Floats in one instance matrix. */
const MATRIX = GROUND_COVER_MATRIX;

export interface GroundCoverMatrixField {
  /** By model path, in the order the walk first wrote each model — `scatterGroundCover`'s own. */
  readonly models: Map<string, GroundCoverMatrixBatch>;
  total: number;
  /** Cells the budget refused. */
  cellsDropped: number;
  /** Tufts inside the window whose ground has no height yet. */
  withoutHeight: number;
  /** Tufts the last scatter wrote into the buffers: all of them for a model kept in walk order. */
  written: number;
}

/**
 * A cell standing whole in a field: where each of its tufts stands in the buffers of the models that
 * keep slots. It belongs to the field that made it; the cell only points at the latest one.
 */
export interface GroundCoverPlacement {
  readonly owner: object;
  readonly kept: GroundCoverCellMatrices;
  /** The scatter that last found the cell whole. */
  pass: number;
  /** Per model of the cell, its tufts' slots; undefined for a model written over in walk order. */
  readonly places: (GroundCoverPlaces | undefined)[];
  /**
   * True when every model of the cell holds its slots, so that the next scatter that finds the cell
   * whole has nothing to write for it and nothing to ask its models.
   */
  settled: boolean;
}

/** What a cell keeps so that a rebuild copies its tufts instead of composing them again. */
export interface GroundCoverCellMatrices {
  /** The cell's models by number (`modelNumber`), in the order its tufts first name them. */
  readonly models: readonly number[];
  /** Per model of `models`, its tufts' matrices in index order. */
  readonly blocks: readonly Float32Array[];
  /** Two numbers a tuft: which of `models` it is (-1 for a slot without a model) and its place in that block. */
  readonly places: Int32Array;
  /** Tufts that have a model. */
  readonly tufts: number;
  /** False when some tuft stands on ground without a height yet; such a cell is never copied whole. */
  readonly complete: boolean;
  /** The box around every tuft of the cell, one without a model included. */
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  /** Where the cell's tufts stand in the field that last found it whole; that field alone reads it. */
  placed: GroundCoverPlacement | undefined;
}

/**
 * Model paths by number, so that a cell names its models by an array index and not by a map lookup
 * per cell and model on every rebuild. Never trimmed: a dataset has a few hundred ground-cover models.
 */
const modelNumbers = new Map<string, number>();
const modelPaths: string[] = [];

function modelNumber(path: string): number {
  let model = modelNumbers.get(path);
  if (model === undefined) {
    model = modelPaths.length;
    modelPaths.push(path);
    modelNumbers.set(path, model);
  }
  return model;
}

/** One tuft handed to the matrix writer, so that a cell's floats are that writer's own. */
const oneTuft: GroundCoverBatch = { x: [0], y: [0], z: [0], yaw: [0], scale: [0] };

function cellMatrices(cell: GrownCell): GroundCoverCellMatrices {
  const { paths, x, y, z, yaw, scale } = cell;
  const count = x.length;
  const places = new Int32Array(count * 2);
  const models: number[] = [];
  const counts: number[] = [];
  let tufts = 0;
  let complete = true;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let index = 0; index < count; index++) {
    const tuftX = x[index]!;
    const tuftY = y[index]!;
    if (tuftX < minX) minX = tuftX;
    if (tuftX > maxX) maxX = tuftX;
    if (tuftY < minY) minY = tuftY;
    if (tuftY > maxY) maxY = tuftY;
    if (Number.isNaN(z[index]!)) complete = false;
    const path = paths[index];
    if (path === undefined) {
      places[index * 2] = -1;
      continue;
    }
    const model = modelNumber(path);
    let local = models.indexOf(model);
    if (local < 0) {
      local = models.length;
      models.push(model);
      counts.push(0);
    }
    places[index * 2] = local;
    places[index * 2 + 1] = counts[local]!;
    counts[local] = counts[local]! + 1;
    tufts++;
  }
  const blocks = counts.map((tuftsOfModel) => new Float32Array(tuftsOfModel * MATRIX));
  for (let index = 0; index < count; index++) {
    const local = places[index * 2]!;
    if (local < 0) continue;
    oneTuft.x[0] = x[index]!;
    oneTuft.y[0] = y[index]!;
    oneTuft.z[0] = z[index]!;
    oneTuft.yaw[0] = yaw[index]!;
    oneTuft.scale[0] = scale[index]!;
    writeGroundCoverInstanceMatrices(oneTuft, blocks[local]!, places[index * 2 + 1]! * MATRIX);
  }
  return { models, blocks, places, tufts, complete, minX, maxX, minY, maxY, placed: undefined };
}

/** The buffers behind one field and the cells standing whole in it, kept so that the next scatter builds on them. */
class FieldSlots {
  readonly byModel: (GroundCoverModelSlots | undefined)[] = [];
  /** The models this scatter opened, in the order it opened them: the field's model order. */
  readonly order: GroundCoverModelSlots[] = [];
  used = 0;
  /** Models with slots, whether or not this scatter has opened them yet. */
  live = 0;
  pass = 0;
  /** This scatter's answer to which models are written over in walk order; all of them without one. */
  keepsOrder: ((model: string) => boolean) | undefined;
  /** Every cell this field holds slots for. */
  readonly placements: GroundCoverPlacement[] = [];
  /**
   * A cell and which of its models: tufts that take their slots once this scatter knows which
   * slots were given up.
   */
  readonly waiting: GroundCoverPlacement[] = [];
  readonly waitingLocal: number[] = [];
  waitingCount = 0;

  begin(keepsOrder: ((model: string) => boolean) | undefined): void {
    this.used = 0;
    this.waitingCount = 0;
    this.keepsOrder = keepsOrder;
    this.pass++;
  }

  /** The model's slots, started over if this scatter has not written to it yet. */
  open(model: number): GroundCoverModelSlots {
    let slot = this.byModel[model];
    if (slot === undefined || slot.pass !== this.pass) {
      const path = modelPaths[model]!;
      // Only a plain "no" lets go of the walk's order.
      const ordered = this.keepsOrder?.(path) !== false;
      if (slot === undefined) {
        while (this.byModel.length <= model) this.byModel.push(undefined);
        slot = createGroundCoverModelSlots(path, ordered);
        this.byModel[model] = slot;
        this.live++;
      } else if (slot.ordered !== ordered) {
        if (ordered) this.forget(model);
        turnGroundCoverSlots(slot, ordered);
      }
      slot.pass = this.pass;
      beginGroundCoverSlots(slot);
      this.order[this.used++] = slot;
    }
    return slot;
  }

  /** A model turned back to walk order: no cell holds slots in it any more. */
  forget(model: number): void {
    for (const placement of this.placements) {
      const local = placement.kept.models.indexOf(model);
      if (local < 0) continue;
      placement.places[local] = undefined;
      placement.settled = false;
    }
  }

  /** The cell starts standing whole in this field. */
  place(kept: GroundCoverCellMatrices): GroundCoverPlacement {
    const places: (GroundCoverPlaces | undefined)[] = [];
    for (let local = 0; local < kept.models.length; local++) places.push(undefined);
    const placement: GroundCoverPlacement = { owner: this, kept, pass: 0, places, settled: false };
    this.placements.push(placement);
    kept.placed = placement;
    return placement;
  }

  wait(placement: GroundCoverPlacement, local: number): void {
    this.waiting[this.waitingCount] = placement;
    this.waitingLocal[this.waitingCount] = local;
    this.waitingCount++;
  }

  /**
   * Ends a scatter. The cells it did not find whole give their slots up first, so that the cells
   * that came take those very slots and only the difference is closed or appended.
   */
  finish(field: GroundCoverMatrixField): void {
    const { order, used, byModel, placements, pass, waiting, waitingLocal } = this;
    for (let index = placements.length - 1; index >= 0; index--) {
      const placement = placements[index]!;
      if (placement.pass === pass) continue;
      const { kept, places } = placement;
      for (let local = 0; local < places.length; local++) {
        const held = places[local];
        if (held === undefined) continue;
        const slot = byModel[kept.models[local]!];
        if (slot !== undefined) releaseGroundCoverSlots(slot, held);
      }
      if (kept.placed === placement) kept.placed = undefined;
      // Walked from the end, the last one has been looked at already.
      const last = placements.pop()!;
      if (last !== placement) placements[index] = last;
    }
    for (let index = 0; index < this.waitingCount; index++) {
      const placement = waiting[index]!;
      const local = waitingLocal[index]!;
      const { kept } = placement;
      placement.places[local] = holdGroundCoverBlock(byModel[kept.models[local]!]!, kept.blocks[local]!);
    }
    waiting.length = 0;
    this.waitingCount = 0;

    if (order.length !== used) order.length = used;
    let written = 0;
    for (let index = 0; index < used; index++) {
      const slot = order[index]!;
      settleGroundCoverSlots(slot);
      written += slot.written;
    }
    field.written = written;

    // Walking four yards seldom changes the order models are first met in, so the map is only
    // rebuilt when it did.
    const models = field.models;
    let same = models.size === used;
    if (same) {
      let index = 0;
      for (const [path, batch] of models) {
        const slot = order[index++]!;
        if (slot.path !== path || slot.batch !== batch) {
          same = false;
          break;
        }
      }
    }
    if (!same) {
      models.clear();
      for (let index = 0; index < used; index++) models.set(order[index]!.path, order[index]!.batch);
    }
    // A model that stopped growing takes its buffer with it. Every cell that held slots in it went
    // unfound above, so nothing points into it.
    for (let model = 0; model < byModel.length; model++) {
      const slot = byModel[model];
      if (slot === undefined || slot.pass === pass) continue;
      byModel[model] = undefined;
      this.live--;
    }
  }

  empty(field: GroundCoverMatrixField): void {
    for (const placement of this.placements) {
      if (placement.kept.placed === placement) placement.kept.placed = undefined;
    }
    this.placements.length = 0;
    this.waiting.length = 0;
    this.waitingCount = 0;
    this.byModel.length = 0;
    this.order.length = 0;
    this.used = 0;
    this.live = 0;
    field.models.clear();
    field.total = 0;
    field.cellsDropped = 0;
    field.withoutHeight = 0;
    field.written = 0;
  }
}

const fieldSlots = new WeakMap<GroundCoverMatrixField, FieldSlots>();

/**
 * The field around a point as instance matrices by model.
 *
 * `reuse` is the field the previous call returned; it is written over and returned, as
 * `scatterGroundCover` does with its own. `options.radius` is the clip, so a caller that draws a
 * narrower field fades the margin in its shader.
 *
 * `keepsOrder` says, per model path, whether the model's tufts must come in walk order — the order
 * `scatterGroundCover` gives, which a blended draw shows. Where it answers false, a reused field
 * leaves the tufts of the cells it still holds where they stand (GroundCoverSlots.ts): the model's
 * buffer then holds the same tufts in another order. Asked once a model a scatter; an answer may
 * change between scatters. Without it every model keeps the walk's order.
 */
export function scatterGroundCoverMatrices(
  options: GroundCoverWalkOptions,
  reuse?: GroundCoverMatrixField,
  keepsOrder?: (model: string) => boolean,
): GroundCoverMatrixField {
  const field = reuse ?? { models: new Map(), total: 0, cellsDropped: 0, withoutHeight: 0, written: 0 };
  let slots = fieldSlots.get(field);
  if (slots === undefined) {
    slots = new FieldSlots();
    fieldSlots.set(field, slots);
    field.models.clear();
  }
  const writer = slots;
  writer.begin(keepsOrder);
  const pass = writer.pass;
  const centreX = options.centre.x;
  const centreY = options.centre.y;
  const clipSquared = options.radius * options.radius;
  let withoutHeight = 0;
  try {
    const walked = visitGroundCoverCells(options, (cell, room) => {
      const kept = cell.matrices ??= cellMatrices(cell);
      // How far the cell's tufts can lie from the centre along each axis, and how near. A tuft's
      // own offset is `x - centre` rounded, and rounding keeps order, so it lies between the box's
      // two offsets; squares and their sum keep order too. A box that passes the scatter's test at
      // its far corner passes it for every tuft, and one that fails it at its near corner fails for
      // every tuft, to the last bit.
      const lowX = kept.minX - centreX;
      const highX = kept.maxX - centreX;
      const lowY = kept.minY - centreY;
      const highY = kept.maxY - centreY;
      const farX = Math.max(Math.abs(lowX), Math.abs(highX));
      const farY = Math.max(Math.abs(lowY), Math.abs(highY));
      const { models, blocks } = kept;
      if (kept.complete && kept.tufts <= room && farX * farX + farY * farY <= clipSquared) {
        // The cell stands whole in the field. A model in walk order takes its block now; one that
        // keeps slots already has the cell's tufts, unless the cell has only just come.
        let placement = kept.placed;
        if (placement !== undefined && placement.owner !== writer) placement = undefined;
        // Most cells of a walked rebuild: whole before, whole now, every model holding its slots.
        // Its models need no asking once every model of the field has been opened by this scatter
        // (the first few cells do that), for then none can be new, turned, or missing from the order.
        if (placement !== undefined && placement.settled && writer.used === writer.live) {
          placement.pass = pass;
          return kept.tufts;
        }
        let settled = true;
        for (let local = 0; local < models.length; local++) {
          const slot = writer.open(models[local]!);
          if (slot.ordered) {
            appendGroundCoverBlock(slot, blocks[local]!);
            settled = false;
            continue;
          }
          placement ??= writer.place(kept);
          // Held when this scatter ends, so the cell is settled by the next one all the same.
          if (placement.places[local] === undefined) writer.wait(placement, local);
        }
        if (placement !== undefined) {
          placement.pass = pass;
          placement.settled = settled;
        }
        return kept.tufts;
      }
      const nearX = lowX > 0 ? lowX : highX < 0 ? -highX : 0;
      const nearY = lowY > 0 ? lowY : highY < 0 ? -highY : 0;
      if (nearX * nearX + nearY * nearY > clipSquared) return 0;

      // Cut by the window's edge or by the budget: its tufts are written tuft by tuft on every
      // scatter, and a cell that stood whole before gives its slots up when this one ends.
      const { x, y, z } = cell;
      const { places } = kept;
      let written = 0;
      for (let index = 0; index < x.length && written < room; index++) {
        const dx = x[index]! - centreX;
        const dy = y[index]! - centreY;
        if (dx * dx + dy * dy > clipSquared) continue;
        if (Number.isNaN(z[index]!)) {
          withoutHeight++;
          continue;
        }
        const local = places[index * 2]!;
        if (local < 0) continue;
        appendGroundCoverTuft(writer.open(models[local]!), blocks[local]!, places[index * 2 + 1]! * MATRIX);
        written++;
      }
      return written;
    });
    writer.finish(field);
    field.total = walked.total;
    field.cellsDropped = walked.cellsDropped;
    field.withoutHeight = withoutHeight;
    return field;
  } catch (error) {
    // Half written over, a reused field is neither the last field nor the new one; empty is honest.
    writer.empty(field);
    throw error;
  }
}
