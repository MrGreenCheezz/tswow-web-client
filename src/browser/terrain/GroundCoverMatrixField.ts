/**
 * Ground cover as instance matrices, kept by detail cell (12.12, catalogue ENV-6).
 *
 * A tuft's matrix is a pure function of its cell — position, turn and size never depend on where the
 * player stands — yet every four-yard rebuild used to copy the five numbers of each tuft into a field
 * and compose forty thousand matrices from them again. Here a cell composes its matrices once, by
 * model, when a rebuild first reaches it, and a rebuild copies them: whole blocks for a cell that
 * lies inside the window, tuft by tuft for one the window's edge or the budget cuts.
 *
 * The result is, float for float and in the same order, what `scatterGroundCover` with a deferred
 * distance fade followed by `writeGroundCoverInstanceMatrices` gives: the same cells nearest first,
 * the same clip, the same budget, the same order of models. A test walks both and compares the bytes.
 */
import {
  visitGroundCoverCells, writeGroundCoverInstanceMatrices,
  type GroundCoverBatch, type GroundCoverWalkOptions, type GrownCell,
} from "./GroundCover.js";

/** Floats in one instance matrix. */
const MATRIX = 16;
/** A model's buffer starts at this many tufts, the least an instanced draw is built for. */
const FIRST_CAPACITY = 2;

/** One model's share of a field, laid out as an instanced draw's own buffer. */
export interface GroundCoverMatrixBatch {
  /**
   * Sixteen floats a tuft. Only the first `count` tufts are the field's; what follows is room a
   * longer field left. Replaced by a larger array when the model outgrows it, so read it afresh
   * after every scatter.
   */
  matrices: Float32Array;
  count: number;
}

export interface GroundCoverMatrixField {
  /** By model path, in the order the walk first wrote each model — `scatterGroundCover`'s own. */
  readonly models: Map<string, GroundCoverMatrixBatch>;
  total: number;
  /** Cells the budget refused. */
  cellsDropped: number;
  /** Tufts inside the window whose ground has no height yet. */
  withoutHeight: number;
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
  return { models, blocks, places, tufts, complete, minX, maxX, minY, maxY };
}

/** One model's batch as a field keeps it from one scatter to the next. */
interface ModelSlot {
  readonly path: string;
  readonly batch: GroundCoverMatrixBatch;
  /** The scatter that last opened the batch; any other number means it holds an older field. */
  pass: number;
}

/** The batches behind one field, by model number, kept so that the next scatter writes over them. */
class FieldSlots {
  readonly byModel: (ModelSlot | undefined)[] = [];
  /** The batches this scatter opened, in the order it opened them: the field's model order. */
  readonly order: ModelSlot[] = [];
  used = 0;
  pass = 0;

  begin(): void {
    this.used = 0;
    this.pass++;
  }

  /** The model's batch, started over if this scatter has not written to it yet. */
  open(model: number): GroundCoverMatrixBatch {
    let slot = this.byModel[model];
    if (slot === undefined) {
      while (this.byModel.length <= model) this.byModel.push(undefined);
      slot = { path: modelPaths[model]!, batch: { matrices: new Float32Array(FIRST_CAPACITY * MATRIX), count: 0 }, pass: 0 };
      this.byModel[model] = slot;
    }
    if (slot.pass !== this.pass) {
      slot.pass = this.pass;
      slot.batch.count = 0;
      this.order[this.used++] = slot;
    }
    return slot.batch;
  }

  finish(models: Map<string, GroundCoverMatrixBatch>): void {
    const { order, used, byModel } = this;
    if (order.length !== used) order.length = used;
    // Walking four yards seldom changes the order models are first met in, so the map is only
    // rebuilt when it did.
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
    // A model that stopped growing takes its buffer with it.
    for (let model = 0; model < byModel.length; model++) {
      const slot = byModel[model];
      if (slot !== undefined && slot.pass !== this.pass) byModel[model] = undefined;
    }
  }

  empty(field: GroundCoverMatrixField): void {
    this.byModel.length = 0;
    this.order.length = 0;
    this.used = 0;
    field.models.clear();
    field.total = 0;
    field.cellsDropped = 0;
    field.withoutHeight = 0;
  }
}

const fieldSlots = new WeakMap<GroundCoverMatrixField, FieldSlots>();

/** Room for `floats` in the model's buffer, in powers of two as an instanced draw's capacity grows. */
function reserve(batch: GroundCoverMatrixBatch, floats: number): Float32Array {
  let capacity = batch.matrices.length;
  if (floats <= capacity) return batch.matrices;
  while (capacity < floats) capacity *= 2;
  const grown = new Float32Array(capacity);
  grown.set(batch.matrices.subarray(0, batch.count * MATRIX));
  batch.matrices = grown;
  return grown;
}

/**
 * The field around a point as instance matrices by model.
 *
 * `reuse` is the field the previous call returned; it is written over and returned, as
 * `scatterGroundCover` does with its own. `options.radius` is the clip, so a caller that draws a
 * narrower field fades the margin in its shader.
 */
export function scatterGroundCoverMatrices(
  options: GroundCoverWalkOptions,
  reuse?: GroundCoverMatrixField,
): GroundCoverMatrixField {
  const field = reuse ?? { models: new Map(), total: 0, cellsDropped: 0, withoutHeight: 0 };
  let slots = fieldSlots.get(field);
  if (slots === undefined) {
    slots = new FieldSlots();
    fieldSlots.set(field, slots);
    field.models.clear();
  }
  const writer = slots;
  writer.begin();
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
        for (let local = 0; local < models.length; local++) {
          const batch = writer.open(models[local]!);
          const block = blocks[local]!;
          const at = batch.count * MATRIX;
          reserve(batch, at + block.length).set(block, at);
          batch.count += block.length / MATRIX;
        }
        return kept.tufts;
      }
      const nearX = lowX > 0 ? lowX : highX < 0 ? -highX : 0;
      const nearY = lowY > 0 ? lowY : highY < 0 ? -highY : 0;
      if (nearX * nearX + nearY * nearY > clipSquared) return 0;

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
        const batch = writer.open(models[local]!);
        const block = blocks[local]!;
        const from = places[index * 2 + 1]! * MATRIX;
        const at = batch.count * MATRIX;
        const target = reserve(batch, at + MATRIX);
        for (let float = 0; float < MATRIX; float++) target[at + float] = block[from + float]!;
        batch.count++;
        written++;
      }
      return written;
    });
    writer.finish(field.models);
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
