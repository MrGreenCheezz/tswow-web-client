/** One item retained by the bounded admission heap; the displaced worst entry is reused. */
interface AdmissionEntry<T> {
  item: T;
  score: number;
  ordinal: number;
}

function compareAdmissionEntries<T>(left: AdmissionEntry<T>, right: AdmissionEntry<T>): number {
  if (left.score < right.score) return -1;
  if (left.score > right.score) return 1;
  if (left.ordinal < right.ordinal) return -1;
  if (left.ordinal > right.ordinal) return 1;
  return 0;
}

/** Whether `left` is the worse candidate and therefore belongs above `right` in a max-heap. */
function isWorse<T>(left: AdmissionEntry<T>, right: AdmissionEntry<T>): boolean {
  return compareAdmissionEntries(left, right) > 0;
}

function siftUp<T>(heap: AdmissionEntry<T>[], start: number): void {
  let index = start;
  while (index > 0) {
    const parent = Math.floor((index - 1) / 2);
    const entry = heap[index]!;
    const parentEntry = heap[parent]!;
    if (!isWorse(entry, parentEntry)) break;
    heap[index] = parentEntry;
    heap[parent] = entry;
    index = parent;
  }
}

function siftDown<T>(heap: AdmissionEntry<T>[], start: number): void {
  let index = start;
  while (true) {
    const left = index * 2 + 1;
    if (left >= heap.length) return;
    const right = left + 1;
    let worseChild = left;
    if (right < heap.length && isWorse(heap[right]!, heap[left]!)) worseChild = right;
    if (!isWorse(heap[worseChild]!, heap[index]!)) return;
    const entry = heap[index]!;
    heap[index] = heap[worseChild]!;
    heap[worseChild] = entry;
    index = worseChild;
  }
}

/**
 * Retains the exact stable lowest-scoring K items in one pass with O(K) storage.
 *
 * Equal scores are ordered by their original iterable ordinal. Invalid scores fail fast because
 * neither NaN nor an infinity has a well-defined place in the admission order.
 */
export function stableBoundedTopK<T>(
  items: Iterable<T>,
  k: number,
  scoreOf: (item: T) => number,
): T[] {
  checkAdmissionK(k);
  if (k === 0) return [];
  const heap: AdmissionEntry<T>[] = [];
  let ordinal = 0;
  for (const item of items) ordinal = admit(heap, k, item, scoreOf(item), ordinal);
  return retained(heap);
}

/**
 * `stableBoundedTopK` over the items of `items` that `accept` keeps, offered in order. Every
 * frame's admission passes call it over thousands of candidates: a predicate instead of a generator
 * spares one iterator result per candidate.
 */
export function stableBoundedTopKWhere<T>(
  items: readonly T[],
  accept: (item: T) => boolean,
  k: number,
  scoreOf: (item: T) => number,
): T[] {
  checkAdmissionK(k);
  if (k === 0) return [];
  const heap: AdmissionEntry<T>[] = [];
  let ordinal = 0;
  for (let index = 0; index < items.length; index++) {
    const item = items[index]!;
    if (accept(item)) ordinal = admit(heap, k, item, scoreOf(item), ordinal);
  }
  return retained(heap);
}

/**
 * P2-04c: `stableBoundedTopKWhere` as a reusable heap — the same retained items in the same order
 * (the lowest K by score, then by offer order), without a heap or result array per call. A caller
 * `reset`s it with its K, `offer`s the accepted items in order and `drainInto`s an output list.
 */
export class BoundedTopK<T> {
  readonly #entries: AdmissionEntry<T>[] = [];
  #size = 0;
  #k = 0;
  #ordinal = 0;

  reset(k: number): void {
    checkAdmissionK(k);
    this.#k = k;
    this.#size = 0;
    this.#ordinal = 0;
  }

  offer(item: T, score: number): void {
    // K = 0 keeps nothing and, like `stableBoundedTopKWhere`, never looks at a score.
    if (this.#k === 0) return;
    if (!Number.isFinite(score)) throw new RangeError("stableBoundedTopK scores must be finite");
    const ordinal = this.#ordinal++;
    const entries = this.#entries;
    if (this.#size < this.#k) {
      let entry = entries[this.#size];
      if (entry) {
        entry.item = item;
        entry.score = score;
        entry.ordinal = ordinal;
      } else {
        entry = { item, score, ordinal };
        entries[this.#size] = entry;
      }
      this.#size++;
      siftUpWithin(entries, this.#size - 1);
    } else if (score < entries[0]!.score) {
      const worst = entries[0]!;
      worst.item = item;
      worst.score = score;
      worst.ordinal = ordinal;
      siftDownWithin(entries, 0, this.#size);
    }
  }

  /**
   * Writes the retained items into `out` from index `at` (its end unless given) in admission order,
   * lets go of them, and returns the index after the last one written.
   *
   * 13.12 (12.11, ENV-3): the entries are a heap with the worst on top, so the order comes from
   * taking the top off until none is left — the heap's own sort, in place. No two entries tie
   * (their offer ordinals differ), so there is one order by score and then ordinal, and this is the
   * order `sort(compareAdmissionEntries)` gave; that call was a third of an admission pass, its
   * comparator entered from the builtin for every comparison.
   */
  drainInto(out: T[], at = out.length): number {
    const entries = this.#entries;
    const size = this.#size;
    for (let end = size - 1; end > 0; end--) {
      const worst = entries[0]!;
      entries[0] = entries[end]!;
      entries[end] = worst;
      siftDownWithin(entries, 0, end);
    }
    let next = at;
    for (let index = 0; index < size; index++) {
      const entry = entries[index]!;
      out[next++] = entry.item;
      (entry as { item: T | undefined }).item = undefined;
    }
    this.#size = 0;
    return next;
  }
}

function siftUpWithin<T>(heap: AdmissionEntry<T>[], start: number): void {
  let index = start;
  while (index > 0) {
    const parent = Math.floor((index - 1) / 2);
    const entry = heap[index]!;
    const parentEntry = heap[parent]!;
    if (!isWorse(entry, parentEntry)) break;
    heap[index] = parentEntry;
    heap[parent] = entry;
    index = parent;
  }
}

function siftDownWithin<T>(heap: AdmissionEntry<T>[], start: number, size: number): void {
  let index = start;
  while (true) {
    const left = index * 2 + 1;
    if (left >= size) return;
    const right = left + 1;
    let worseChild = left;
    if (right < size && isWorse(heap[right]!, heap[left]!)) worseChild = right;
    if (!isWorse(heap[worseChild]!, heap[index]!)) return;
    const entry = heap[index]!;
    heap[index] = heap[worseChild]!;
    heap[worseChild] = entry;
    index = worseChild;
  }
}

function checkAdmissionK(k: number): void {
  if (!Number.isSafeInteger(k) || k < 0) {
    throw new RangeError("stableBoundedTopK K must be a non-negative safe integer");
  }
}

/** Offers one scored item to the bounded heap; returns the next ordinal. */
function admit<T>(heap: AdmissionEntry<T>[], k: number, item: T, score: number, ordinal: number): number {
  if (!Number.isFinite(score)) {
    throw new RangeError("stableBoundedTopK scores must be finite");
  }
  if (heap.length < k) {
    heap.push({ item, score, ordinal });
    siftUp(heap, heap.length - 1);
  } else if (score < heap[0]!.score) {
    // Every retained entry came earlier, so an equal score never displaces the worst one. Its
    // object takes the newcomer: no entry is allocated for a candidate that is not kept.
    const worst = heap[0]!;
    worst.item = item;
    worst.score = score;
    worst.ordinal = ordinal;
    siftDown(heap, 0);
  }
  return ordinal + 1;
}

function retained<T>(heap: AdmissionEntry<T>[]): T[] {
  heap.sort(compareAdmissionEntries);
  return heap.map(({ item }) => item);
}

/** One in-range unit, classified before the shared draw budget is applied. */
export interface UnitAdmissionCandidate<T> {
  readonly value: T;
  readonly distance: number;
  readonly pinned: boolean;
  readonly visible: boolean;
}

function selectVisibleAdmission<T>(
  candidates: readonly UnitAdmissionCandidate<T>[],
  budget: number,
): { readonly admitted: UnitAdmissionCandidate<T>[]; readonly dropped: number } {
  let eligible = 0;
  for (const candidate of candidates) {
    if (candidate.pinned || candidate.visible) eligible++;
  }
  const admitted = stableBoundedTopKWhere(
    candidates,
    (candidate) => candidate.pinned || candidate.visible,
    budget,
    ({ distance, pinned }) => pinned ? -1 : distance,
  );
  return { admitted, dropped: Math.max(0, eligible - admitted.length) };
}

/** Visibility-gated, pinned-first unit admission without a full candidate sort. */
export function selectUnitAdmission<T>(
  candidates: readonly UnitAdmissionCandidate<T>[],
  budget: number,
): { readonly admitted: UnitAdmissionCandidate<T>[]; readonly dropped: number } {
  return selectVisibleAdmission(candidates, budget);
}

/** Visibility-gated, pinned-first game-object admission without a full candidate sort. */
export function selectGameObjectAdmission<T>(
  candidates: readonly UnitAdmissionCandidate<T>[],
  budget: number,
): { readonly admitted: UnitAdmissionCandidate<T>[]; readonly dropped: number } {
  return selectVisibleAdmission(candidates, budget);
}
