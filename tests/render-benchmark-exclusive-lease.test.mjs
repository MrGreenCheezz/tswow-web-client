import assert from "node:assert/strict";
import test from "node:test";
import { formalRenderBenchmarkLeaseIdExhausted } from "../dist/code/browser/bench/RenderBenchmarkLeaseId.js";
import { assertOrder, conditionTerms, familyFunction, ifCondition } from "./source-pins.mjs";

import {
  acquireFormalRenderBenchmarkExclusiveLease,
  assertFormalRenderBenchmarkExclusiveLease,
  formalRenderBenchmarkExclusiveActive,
} from "../dist/code/browser/bench/RenderBenchmarkExclusiveLease.js";

test("formal render lease is exclusive, opaque, and idempotently released", () => {
  assert.equal(formalRenderBenchmarkExclusiveActive(), false);
  const first = acquireFormalRenderBenchmarkExclusiveLease();
  try {
    assert.equal(Object.isFrozen(first), true);
    assert.equal(Number.isSafeInteger(first.id), true);
    assert.equal(first.id > 0, true);
    assert.equal(formalRenderBenchmarkExclusiveActive(), true);
    assert.equal(assertFormalRenderBenchmarkExclusiveLease(first), undefined);
    assert.throws(
      () => acquireFormalRenderBenchmarkExclusiveLease(),
      /already active/,
    );
    assert.throws(
      () => assertFormalRenderBenchmarkExclusiveLease({ id: first.id, release: first.release }),
      /not active/,
      "a structurally similar object cannot forge ownership",
    );
  } finally {
    first.release();
    first.release();
  }
  assert.equal(formalRenderBenchmarkExclusiveActive(), false);

  const second = acquireFormalRenderBenchmarkExclusiveLease();
  try {
    assert.equal(second.id > first.id, true);
    first.release();
    assert.equal(formalRenderBenchmarkExclusiveActive(), true,
      "a stale release must not remove the new lease");
    assert.equal(assertFormalRenderBenchmarkExclusiveLease(second), undefined);
  } finally {
    second.release();
    second.release();
  }
  assert.equal(formalRenderBenchmarkExclusiveActive(), false);
});

test("formal render lease API is input-free and protects its safe-integer id", async () => {
  assert.equal(acquireFormalRenderBenchmarkExclusiveLease.length, 0);
  assert.equal(formalRenderBenchmarkExclusiveActive.length, 0);
  // 09.12 (13.09): the id rule on values (RenderBenchmarkLeaseId.ts), and its one call site through the helpers; the
  // frozen token is the first test's `Object.isFrozen(first)`.
  for (const next of [1, 2, Number.MAX_SAFE_INTEGER - 1]) assert.equal(formalRenderBenchmarkLeaseIdExhausted(next), false, String(next));
  for (const next of [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 2, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(formalRenderBenchmarkLeaseIdExhausted(next), true, String(next));
  }
  const allocate = await familyFunction(["browser/bench/RenderBenchmarkExclusiveLease.ts"], "allocateLeaseId");
  assert.deepEqual(conditionTerms(ifCondition(allocate, "formalRenderBenchmarkLeaseIdExhausted")),
    ["formalRenderBenchmarkLeaseIdExhausted(nextFormalRenderBenchmarkExclusiveLeaseId)"]);
  assertOrder(allocate, ["formalRenderBenchmarkLeaseIdExhausted(", "throw new RangeError", "nextFormalRenderBenchmarkExclusiveLeaseId++"],
    "the id is checked before it is handed out");
});
