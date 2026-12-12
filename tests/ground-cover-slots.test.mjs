// 12.12 (ENV-6, the second step): one model's instance buffer whose tufts stay where they were put
// (GroundCoverSlots.ts). Whatever came and went, the first `count` slots hold exactly the tufts that are in the
// field, every holder can still find its own, and the written span covers everything a reader has to send on.
import assert from "node:assert/strict";
import test from "node:test";
import {
  GROUND_COVER_MATRIX, appendGroundCoverBlock, appendGroundCoverTuft, beginGroundCoverSlots,
  createGroundCoverModelSlots, holdGroundCoverBlock, releaseGroundCoverSlots, settleGroundCoverSlots,
  turnGroundCoverSlots,
} from "../dist/code/browser/terrain/GroundCoverSlots.js";

const MATRIX = GROUND_COVER_MATRIX;

/** mulberry32: a run that fails can be replayed from its seed. */
function generator(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let nextTuft = 1;
/** A block of tufts no other block has: every float of a tuft names the tuft and its own place in it. */
function block(tufts) {
  const floats = new Float32Array(tufts * MATRIX);
  const ids = [];
  for (let tuft = 0; tuft < tufts; tuft++) {
    const id = nextTuft++;
    ids.push(id);
    for (let float = 0; float < MATRIX; float++) floats[tuft * MATRIX + float] = id * 16 + float;
  }
  return { floats, ids };
}

/** The tuft standing in a slot, checked float by float so that half a copy cannot pass for one. */
function tuftAt(matrices, place) {
  const first = matrices[place * MATRIX];
  const id = Math.floor(first / 16);
  for (let float = 0; float < MATRIX; float++) {
    assert.equal(matrices[place * MATRIX + float], id * 16 + float, `slot ${place}, float ${float}`);
  }
  return id;
}

/** What a reader of the batch has sent on: the whole of a new array, the written span of a known one. */
class Sent {
  constructor() {
    this.array = undefined;
    this.copy = new Float32Array(0);
    this.spans = 0;
    this.wholes = 0;
  }

  take(batch) {
    if (this.array !== batch.matrices) {
      this.array = batch.matrices;
      this.copy = batch.matrices.slice();
      this.wholes++;
    } else if (batch.dirtyTo > batch.dirtyFrom) {
      assert.ok(batch.dirtyFrom >= 0 && batch.dirtyTo <= batch.matrices.length / MATRIX, "the span lies in the buffer");
      this.copy.set(batch.matrices.subarray(batch.dirtyFrom * MATRIX, batch.dirtyTo * MATRIX), batch.dirtyFrom * MATRIX);
      this.spans++;
    }
    batch.dirtyFrom = 0;
    batch.dirtyTo = 0;
  }

  assertCurrent(batch, label) {
    const floats = batch.count * MATRIX;
    assert.ok(Buffer.compare(
      Buffer.from(this.copy.buffer, 0, floats * 4), Buffer.from(batch.matrices.buffer, 0, floats * 4)) === 0,
    `${label}: what was sent on is the field`);
  }
}

test("tufts that hold slots: the first count slots are the field through any coming and going", () => {
  const seen = { closed: 0, refilled: 0, grown: 0, emptied: 0, untouched: 0, tailOnly: 0, skippedSends: 0 };
  for (const seed of [1, 2, 3, 4]) {
    const random = generator(seed);
    const slot = createGroundCoverModelSlots("A.m2", false);
    const sent = new Sent();
    /** Blocks holding slots: their tufts and the places array the slots handed out. */
    const holders = new Set();
    for (let round = 0; round < 400; round++) {
      const label = `seed ${seed}, round ${round}`;
      const arrayBefore = slot.batch.matrices;
      const heldBefore = slot.held;
      beginGroundCoverSlots(slot);

      // Some leave: now and then all of them, or none.
      const leaveShare = round % 37 === 36 ? 1 : round % 5 === 4 ? 0 : random() * 0.3;
      let released = 0;
      for (const holder of [...holders]) {
        if (random() >= leaveShare) continue;
        releaseGroundCoverSlots(slot, holder.places);
        holders.delete(holder);
        released += holder.ids.length;
      }
      // Some come: fewer than left, as many, or more.
      const arrivals = round % 5 === 3 ? 0 : Math.floor(random() * 7);
      let added = 0;
      for (let arrival = 0; arrival < arrivals; arrival++) {
        const fresh = block(1 + Math.floor(random() * 40));
        const places = holdGroundCoverBlock(slot, fresh.floats);
        assert.equal(places.length, fresh.ids.length);
        holders.add({ ...fresh, places });
        added += fresh.ids.length;
      }
      // And the cut cells' tufts, written anew every time.
      const tail = block(round % 4 === 0 ? 0 : Math.floor(random() * 25));
      for (let tuft = 0; tuft < tail.ids.length; tuft++) appendGroundCoverTuft(slot, tail.floats, tuft * MATRIX);
      settleGroundCoverSlots(slot);

      const { batch } = slot;
      let held = 0;
      for (const holder of holders) held += holder.ids.length;
      assert.equal(slot.held, held, `${label}: held tufts`);
      assert.equal(batch.count, held + tail.ids.length, `${label}: count`);
      assert.equal(slot.freeCount, 0, `${label}: no slot is left given up`);
      const capacity = batch.matrices.length / MATRIX;
      assert.ok(Number.isInteger(Math.log2(capacity)) && capacity >= 2 && capacity >= batch.count, `${label}: capacity ${capacity}`);

      // Every holder finds each of its tufts where its places say, below the tail, and no two share a slot.
      const taken = new Uint8Array(held);
      for (const holder of holders) {
        for (let tuft = 0; tuft < holder.ids.length; tuft++) {
          const place = holder.places[tuft];
          assert.ok(place >= 0 && place < held, `${label}: place ${place} of ${held}`);
          assert.equal(taken[place], 0, `${label}: slot ${place} is named twice`);
          taken[place] = 1;
          assert.equal(tuftAt(batch.matrices, place), holder.ids[tuft], `${label}: the tuft in slot ${place}`);
        }
      }
      // The tail follows in the order it was written.
      for (let tuft = 0; tuft < tail.ids.length; tuft++) {
        assert.equal(tuftAt(batch.matrices, held + tuft), tail.ids[tuft], `${label}: tail tuft ${tuft}`);
      }
      // A tuft is written when it comes, when it closes a gap, and when it is in the tail — never otherwise.
      assert.ok(slot.written >= added + tail.ids.length, `${label}: wrote ${slot.written}`);
      assert.ok(slot.written <= added + tail.ids.length + Math.max(0, released - added), `${label}: wrote ${slot.written}, ${released} left, ${added} came`);

      if (released > added && held > 0) seen.closed++;
      if (released > 0 && added >= released) seen.refilled++;
      if (batch.matrices !== arrayBefore) seen.grown++;
      if (held === 0 && heldBefore > 0) seen.emptied++;
      if (released === 0 && added === 0) {
        if (tail.ids.length === 0) {
          seen.untouched++;
          assert.equal(slot.written, 0, `${label}: nothing to write`);
        } else {
          seen.tailOnly++;
        }
      }
      // The reader does not send every rebuild on; the span waits for it.
      if (random() < 0.3) {
        seen.skippedSends++;
        continue;
      }
      sent.take(batch);
      sent.assertCurrent(batch, label);
    }
    assert.ok(sent.spans > 100 && sent.wholes > 2, `seed ${seed}: ${sent.spans} spans, ${sent.wholes} whole buffers`);
  }
  for (const [what, count] of Object.entries(seen)) assert.ok(count > 0, `no round exercised ${what}`);
});

test("a rebuild that changes nothing leaves the span empty, and one that adds a block marks that block alone", () => {
  const slot = createGroundCoverModelSlots("A.m2", false);
  const first = [block(5), block(3), block(8)].map((one) => ({ ...one, places: undefined }));
  beginGroundCoverSlots(slot);
  for (const one of first) one.places = holdGroundCoverBlock(slot, one.floats);
  settleGroundCoverSlots(slot);
  assert.deepStrictEqual([slot.batch.count, slot.batch.dirtyFrom, slot.batch.dirtyTo], [16, 0, 16], "a new buffer is dirty throughout");
  assert.deepStrictEqual([...first[1].places], [5, 6, 7], "slots are handed out in order while none was given up");
  slot.batch.dirtyFrom = slot.batch.dirtyTo = 0;

  beginGroundCoverSlots(slot);
  settleGroundCoverSlots(slot);
  assert.deepStrictEqual([slot.batch.count, slot.batch.dirtyFrom, slot.batch.dirtyTo, slot.written], [16, 0, 0, 0]);

  // The middle block leaves and a block of two comes: it takes two of the three slots, the last tuft closes the third.
  beginGroundCoverSlots(slot);
  releaseGroundCoverSlots(slot, first[1].places);
  const came = block(2);
  const places = holdGroundCoverBlock(slot, came.floats);
  settleGroundCoverSlots(slot);
  assert.equal(slot.batch.count, 15);
  assert.deepStrictEqual([...places].sort((a, b) => a - b), [6, 7], "the newcomers took slots that were given up");
  assert.equal(first[2].places[7], 5, "the last tuft moved into the gap, and its holder knows");
  assert.equal(tuftAt(slot.batch.matrices, 5), first[2].ids[7]);
  assert.deepStrictEqual([slot.batch.dirtyFrom, slot.batch.dirtyTo, slot.written], [5, 8, 3], "three slots written, three marked");

  // Not taken: the next rebuild's writes widen the span instead of replacing it.
  beginGroundCoverSlots(slot);
  const more = block(1);
  holdGroundCoverBlock(slot, more.floats);
  settleGroundCoverSlots(slot);
  assert.deepStrictEqual([slot.batch.count, slot.batch.dirtyFrom, slot.batch.dirtyTo], [16, 5, 16]);
});

test("an ordered model is written over in the order its tufts come, whole blocks and single tufts alike", () => {
  const slot = createGroundCoverModelSlots("B.m2", true);
  const sent = new Sent();
  const random = generator(9);
  for (let round = 0; round < 60; round++) {
    beginGroundCoverSlots(slot);
    const expected = [];
    const parts = round % 7 === 6 ? 0 : 1 + Math.floor(random() * 6);
    for (let part = 0; part < parts; part++) {
      const one = block(1 + Math.floor(random() * 30));
      if (random() < 0.5) {
        appendGroundCoverBlock(slot, one.floats);
        expected.push(...one.ids);
      } else {
        // Every other tuft of it, as a cell the window's edge cut.
        for (let tuft = 0; tuft < one.ids.length; tuft += 2) {
          appendGroundCoverTuft(slot, one.floats, tuft * MATRIX);
          expected.push(one.ids[tuft]);
        }
      }
    }
    settleGroundCoverSlots(slot);
    const { batch } = slot;
    assert.equal(batch.count, expected.length, `round ${round}: count`);
    for (let place = 0; place < expected.length; place++) assert.equal(tuftAt(batch.matrices, place), expected[place]);
    assert.equal(slot.written, expected.length, "every tuft is written on every rebuild");
    assert.equal(slot.held, 0, "none of them holds a slot");
    if (expected.length > 0) assert.ok(batch.dirtyFrom === 0 && batch.dirtyTo >= expected.length, "all of it is dirty");
    sent.take(batch);
    sent.assertCurrent(batch, `round ${round}`);
  }
});

test("a model turned from walk order to slots and back starts empty each time", () => {
  const slot = createGroundCoverModelSlots("C.m2", true);
  const sent = new Sent();
  beginGroundCoverSlots(slot);
  const walked = block(12);
  appendGroundCoverBlock(slot, walked.floats);
  settleGroundCoverSlots(slot);
  sent.take(slot.batch);

  // To slots: nothing of the ordered field counts as held, the rebuild that turned it writes every tuft again.
  turnGroundCoverSlots(slot, false);
  beginGroundCoverSlots(slot);
  const held = [block(4), block(6)];
  const places = held.map((one) => holdGroundCoverBlock(slot, one.floats));
  const tail = block(2);
  for (let tuft = 0; tuft < 2; tuft++) appendGroundCoverTuft(slot, tail.floats, tuft * MATRIX);
  settleGroundCoverSlots(slot);
  assert.deepStrictEqual([slot.ordered, slot.held, slot.batch.count], [false, 10, 12]);
  assert.deepStrictEqual([...places[0], ...places[1]], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  sent.take(slot.batch);
  sent.assertCurrent(slot.batch, "turned to slots");

  // Back to walk order: the places handed out are forgotten by the caller, and the buffer is written over.
  turnGroundCoverSlots(slot, true);
  beginGroundCoverSlots(slot);
  const again = block(3);
  appendGroundCoverBlock(slot, again.floats);
  settleGroundCoverSlots(slot);
  assert.deepStrictEqual([slot.ordered, slot.held, slot.batch.count, slot.freeCount], [true, 0, 3, 0]);
  for (let place = 0; place < 3; place++) assert.equal(tuftAt(slot.batch.matrices, place), again.ids[place]);
  sent.take(slot.batch);
  sent.assertCurrent(slot.batch, "turned back");

  // And to slots once more: the owner records of the first time do not come back with it.
  turnGroundCoverSlots(slot, false);
  beginGroundCoverSlots(slot);
  const last = block(5);
  const lastPlaces = holdGroundCoverBlock(slot, last.floats);
  settleGroundCoverSlots(slot);
  assert.deepStrictEqual([...lastPlaces], [0, 1, 2, 3, 4]);
  beginGroundCoverSlots(slot);
  releaseGroundCoverSlots(slot, lastPlaces.slice(0, 2));
  settleGroundCoverSlots(slot);
  assert.equal(slot.batch.count, 3);
  assert.deepStrictEqual([0, 1, 2].map((place) => tuftAt(slot.batch.matrices, place)).sort((a, b) => a - b), last.ids.slice(2));
  sent.take(slot.batch);
  sent.assertCurrent(slot.batch, "slots again");
});
