/**
 * One model's ground cover as an instanced draw's buffer whose tufts stay where they were put
 * (12.12, catalogue ENV-6, the second step).
 *
 * A rebuild four yards on keeps all but the rim of the last field, yet copying the field together in
 * walk order moved every tuft: 2.4 MB a rebuild on the bench route, and that copy was most of what a
 * rebuild still cost. Here a cell's tufts take slots when the cell comes to stand whole in the field
 * and give them up when it leaves; a tuft taken out is replaced by one coming in or, failing that, by
 * the last one, so the first `count` slots are always the field. The tufts are the same ones; only
 * where each stands in the buffer differs, and that an opaque draw cannot show.
 *
 * A model drawn blended does show it — instances blend in buffer order — so such a model is kept
 * `ordered`: written over in walk order by every rebuild, as the first step of ENV-6 wrote them all.
 *
 * Laid out as: tufts that hold slots in `[0, held)`, then the tufts of cells the window's edge or the
 * budget cut, which are few and written anew each rebuild (the tail).
 */

/** Floats in one instance matrix. */
export const GROUND_COVER_MATRIX = 16;
const MATRIX = GROUND_COVER_MATRIX;
/** A model's buffer starts at this many tufts, the least an instanced draw is built for. */
const FIRST_CAPACITY = 2;
/** Above any slot. */
const NOWHERE = 0x7fffffff;

/**
 * How many written spans the reader of a batch lists for its buffer before folding them into one
 * range over the field. A renderer that sends its list whenever it draws the mesh has one span in it;
 * more are rebuilds whose mesh was not drawn, and those must not pile up without end.
 */
export const GROUND_COVER_UPDATE_RANGES = 8;

/** One model's share of a field, laid out as an instanced draw's own buffer. */
export interface GroundCoverMatrixBatch {
  /**
   * Sixteen floats a tuft. Only the first `count` tufts are the field's; what follows is room a
   * longer field left. Replaced by a larger array when the model outgrows it, so read it afresh
   * after every scatter.
   */
  matrices: Float32Array;
  count: number;
  /**
   * Tufts `[dirtyFrom, dirtyTo)` were written since whoever sends this buffer on last set both to 0;
   * empty when they are equal. Rebuilds widen the span and never narrow it, so a reader that skips
   * one loses nothing. A new `matrices` array is dirty throughout.
   */
  dirtyFrom: number;
  dirtyTo: number;
}

/**
 * Where each tuft of one held block stands. A plain array of small integers: a rebuild that holds a
 * whole field anew makes six thousand of these, and a typed array costs several times as much to make.
 */
export type GroundCoverPlaces = number[];

/** A model's buffer and who stands where in it, kept by a field from one scatter to the next. */
export interface GroundCoverModelSlots {
  readonly path: string;
  readonly batch: GroundCoverMatrixBatch;
  /** The scatter that last opened the model; any other number means it holds an older field. */
  pass: number;
  /** True while every rebuild writes the model's tufts over in walk order. */
  ordered: boolean;
  /** Tufts holding slots: `[0, held)`, holes of the rebuild under way included. */
  held: number;
  /** Per slot below `held`, the places array (see `holdGroundCoverBlock`) that names this slot. */
  ownerPlaces: (GroundCoverPlaces | undefined)[];
  /** And which entry of it; -1 for a hole. */
  ownerTuft: Int32Array;
  /** Slots given up by the rebuild under way and not yet taken. */
  free: Int32Array;
  freeCount: number;
  /** The tufts of cut cells, gathered in walk order and put after the held ones when the rebuild settles. */
  tail: Float32Array;
  tailCount: number;
  /** The span this rebuild has written so far. */
  from: number;
  to: number;
  /** Set when this rebuild replaced the buffer. */
  regrown: boolean;
  /** Tufts this rebuild wrote into the buffer. */
  written: number;
}

export function createGroundCoverModelSlots(path: string, ordered: boolean): GroundCoverModelSlots {
  return {
    path,
    batch: { matrices: new Float32Array(FIRST_CAPACITY * MATRIX), count: 0, dirtyFrom: 0, dirtyTo: 0 },
    pass: 0,
    ordered,
    held: 0,
    ownerPlaces: [],
    ownerTuft: new Int32Array(0),
    free: new Int32Array(0),
    freeCount: 0,
    tail: new Float32Array(0),
    tailCount: 0,
    from: NOWHERE,
    to: 0,
    regrown: true,
    written: 0,
  };
}

/** Starts a rebuild: nothing written yet, and the tufts that are written anew each time are gone. */
export function beginGroundCoverSlots(slot: GroundCoverModelSlots): void {
  if (slot.ordered) slot.batch.count = 0;
  slot.tailCount = 0;
  slot.from = NOWHERE;
  slot.to = 0;
  slot.written = 0;
}

/**
 * Changes how the model is kept. Either way it starts empty: every tuft is written again by the
 * rebuild that turned it, and the caller forgets the places it handed out before.
 */
export function turnGroundCoverSlots(slot: GroundCoverModelSlots, ordered: boolean): void {
  slot.ordered = ordered;
  slot.batch.count = 0;
  slot.held = 0;
  slot.freeCount = 0;
  slot.tailCount = 0;
  slot.ownerPlaces.length = 0;
}

/** Room for `tufts` in the buffer, in powers of two as an instanced draw's capacity grows; `live` tufts are kept. */
function room(slot: GroundCoverModelSlots, tufts: number, live: number): Float32Array {
  const batch = slot.batch;
  let capacity = batch.matrices.length / MATRIX;
  if (tufts <= capacity) return batch.matrices;
  while (capacity < tufts) capacity *= 2;
  const grown = new Float32Array(capacity * MATRIX);
  grown.set(batch.matrices.subarray(0, live * MATRIX));
  batch.matrices = grown;
  slot.regrown = true;
  return grown;
}

/** A whole cell's tufts of an ordered model, next in walk order. */
export function appendGroundCoverBlock(slot: GroundCoverModelSlots, block: Float32Array): void {
  const batch = slot.batch;
  const tufts = block.length / MATRIX;
  room(slot, batch.count + tufts, batch.count).set(block, batch.count * MATRIX);
  batch.count += tufts;
  slot.written += tufts;
}

/**
 * One tuft of a cell the window's edge or the budget cut, next in walk order: straight into the
 * buffer of an ordered model, into the tail of one whose tufts hold slots.
 */
export function appendGroundCoverTuft(slot: GroundCoverModelSlots, block: Float32Array, from: number): void {
  let target: Float32Array;
  let at: number;
  if (slot.ordered) {
    const batch = slot.batch;
    at = batch.count * MATRIX;
    target = room(slot, batch.count + 1, batch.count);
    batch.count++;
    slot.written++;
  } else {
    at = slot.tailCount * MATRIX;
    if (at + MATRIX > slot.tail.length) {
      const grown = new Float32Array(Math.max(8 * MATRIX, slot.tail.length * 2));
      grown.set(slot.tail.subarray(0, at));
      slot.tail = grown;
    }
    target = slot.tail;
    slot.tailCount++;
  }
  for (let float = 0; float < MATRIX; float++) target[at + float] = block[from + float]!;
}

/**
 * Gives every tuft of `block` a slot — one given up earlier in this rebuild while there are any, the
 * next new one after that — and returns where each went. The array is the caller's to keep and to hand
 * back to `releaseGroundCoverSlots`; while it is out, a tuft moved to close a gap is followed in it.
 */
export function holdGroundCoverBlock(slot: GroundCoverModelSlots, block: Float32Array): GroundCoverPlaces {
  const tufts = block.length / MATRIX;
  const places: GroundCoverPlaces = new Array<number>(tufts);
  // Every held tuft was given up: the model starts over from its first slot.
  if (slot.freeCount === slot.held) {
    slot.held = 0;
    slot.freeCount = 0;
  }
  const fresh = tufts - slot.freeCount;
  const matrices = fresh > 0 ? room(slot, slot.held + fresh, slot.held) : slot.batch.matrices;
  if (fresh > 0) owners(slot, slot.held + fresh);
  const { free, ownerPlaces, ownerTuft } = slot;
  let { freeCount, held, from, to } = slot;
  if (freeCount === 0) {
    // Nothing was given up: the block goes after the held tufts in one piece. This is every block of
    // a rebuild that holds the field anew — a model just turned to slots, a cell cache made again.
    matrices.set(block, held * MATRIX);
    for (let tuft = 0; tuft < tufts; tuft++) {
      const place = held + tuft;
      ownerPlaces[place] = places;
      ownerTuft[place] = tuft;
      places[tuft] = place;
    }
    if (held < from) slot.from = held;
    slot.held = held + tufts;
    if (slot.held > to) slot.to = slot.held;
    slot.written += tufts;
    return places;
  }
  for (let tuft = 0; tuft < tufts; tuft++) {
    const place = freeCount > 0 ? free[--freeCount]! : held++;
    const at = place * MATRIX;
    const source = tuft * MATRIX;
    for (let float = 0; float < MATRIX; float++) matrices[at + float] = block[source + float]!;
    ownerPlaces[place] = places;
    ownerTuft[place] = tuft;
    places[tuft] = place;
    if (place < from) from = place;
    if (place >= to) to = place + 1;
  }
  slot.freeCount = freeCount;
  slot.held = held;
  slot.from = from;
  slot.to = to;
  slot.written += tufts;
  return places;
}

/** The owner arrays cover `tufts` slots. */
function owners(slot: GroundCoverModelSlots, tufts: number): void {
  if (tufts > slot.ownerTuft.length) {
    let capacity = Math.max(FIRST_CAPACITY, slot.ownerTuft.length);
    while (capacity < tufts) capacity *= 2;
    const grown = new Int32Array(capacity);
    grown.set(slot.ownerTuft.subarray(0, slot.held));
    slot.ownerTuft = grown;
  }
  const ownerPlaces = slot.ownerPlaces;
  while (ownerPlaces.length < tufts) ownerPlaces.push(undefined);
}

/** Gives up the slots `holdGroundCoverBlock` returned; they are taken or closed before the rebuild settles. */
export function releaseGroundCoverSlots(slot: GroundCoverModelSlots, places: GroundCoverPlaces): void {
  const needed = slot.freeCount + places.length;
  if (needed > slot.free.length) {
    let capacity = Math.max(64, slot.free.length);
    while (capacity < needed) capacity *= 2;
    const grown = new Int32Array(capacity);
    grown.set(slot.free.subarray(0, slot.freeCount));
    slot.free = grown;
  }
  const { free, ownerPlaces, ownerTuft } = slot;
  let freeCount = slot.freeCount;
  for (let tuft = 0; tuft < places.length; tuft++) {
    const place = places[tuft]!;
    ownerPlaces[place] = undefined;
    ownerTuft[place] = -1;
    free[freeCount++] = place;
  }
  slot.freeCount = freeCount;
}

/**
 * Ends a rebuild: the slots still given up are closed with the last held tufts, the tail goes after
 * the held ones, and the batch learns its count and what was written.
 */
export function settleGroundCoverSlots(slot: GroundCoverModelSlots): void {
  const batch = slot.batch;
  if (slot.ordered) {
    if (batch.count > 0) {
      slot.from = 0;
      slot.to = batch.count;
    }
  } else {
    if (slot.freeCount > 0) close(slot);
    const { held, tailCount } = slot;
    const count = held + tailCount;
    if (tailCount > 0) {
      room(slot, count, held).set(slot.tail.subarray(0, tailCount * MATRIX), held * MATRIX);
      if (held < slot.from) slot.from = held;
      if (count > slot.to) slot.to = count;
      slot.written += tailCount;
    }
    batch.count = count;
  }
  if (slot.regrown) {
    // A new array has never been sent, whatever the span said about the one before it.
    slot.regrown = false;
    batch.dirtyFrom = 0;
    batch.dirtyTo = batch.count;
  } else if (slot.to > slot.from) {
    if (batch.dirtyTo > batch.dirtyFrom) {
      if (slot.from < batch.dirtyFrom) batch.dirtyFrom = slot.from;
      if (slot.to > batch.dirtyTo) batch.dirtyTo = slot.to;
    } else {
      batch.dirtyFrom = slot.from;
      batch.dirtyTo = slot.to;
    }
  }
}

/**
 * Closes the slots nobody took. With `n` of them the field ends `n` slots sooner; each gap below that
 * end takes the last tuft still standing above it, and there are exactly as many of the one as of the
 * other.
 */
function close(slot: GroundCoverModelSlots): void {
  const { free, freeCount, ownerPlaces, ownerTuft } = slot;
  const matrices = slot.batch.matrices;
  const end = slot.held - freeCount;
  let top = slot.held - 1;
  let { from, to } = slot;
  let moved = 0;
  for (let index = 0; index < freeCount; index++) {
    const gap = free[index]!;
    if (gap >= end) continue;
    while (ownerTuft[top]! < 0) top--;
    const at = gap * MATRIX;
    const source = top * MATRIX;
    for (let float = 0; float < MATRIX; float++) matrices[at + float] = matrices[source + float]!;
    const places = ownerPlaces[top]!;
    const tuft = ownerTuft[top]!;
    places[tuft] = gap;
    ownerPlaces[gap] = places;
    ownerTuft[gap] = tuft;
    ownerPlaces[top] = undefined;
    ownerTuft[top] = -1;
    top--;
    if (gap < from) from = gap;
    if (gap >= to) to = gap + 1;
    moved++;
  }
  slot.held = end;
  slot.freeCount = 0;
  slot.from = from;
  slot.to = to;
  slot.written += moved;
}
