import assert from "node:assert/strict";
import test from "node:test";
import {
  assertOrder, callArguments, familyFunction, familyMember, familySource, initializerOf, squeezed,
} from "./source-pins.mjs";

import {
  benchmarkBrowserFromUserAgent,
  captureBenchmarkEnvironment,
  captureBenchmarkWebGl,
} from "../dist/code/browser/bench/BenchmarkManifest.js";
import { RenderBenchmarkRuntime } from "../dist/code/browser/bench/RenderBenchmarkRuntime.js";

const telemetry = {
  renderer: undefined,
  resources: {},
};

test("live environment helpers retain browser/WebGL capabilities without fingerprint-only GPU data", () => {
  assert.deepEqual(
    benchmarkBrowserFromUserAgent(
      "Mozilla/5.0 Chrome/123.4.5.6 Safari/537.36 Edg/123.4.5.6",
    ),
    {
      name: "Edge",
      version: "123.4.5.6",
    },
  );
  assert.equal("userAgent" in benchmarkBrowserFromUserAgent("Firefox/124"), false);

  const calls = [];
  const webgl = captureBenchmarkWebGl({
    VERSION: 0x1f02,
    SHADING_LANGUAGE_VERSION: 0x8b8c,
    getParameter(parameter) {
      calls.push(parameter);
      return parameter === 0x1f02 ? "WebGL 2.0" : "WebGL GLSL ES 3.00";
    },
    getSupportedExtensions() {
      return ["EXT_disjoint_timer_query_webgl2"];
    },
  });
  assert.deepEqual(webgl, {
    version: "WebGL 2.0",
    shadingLanguageVersion: "WebGL GLSL ES 3.00",
    extensions: ["EXT_disjoint_timer_query_webgl2"],
  });
  assert.deepEqual(calls, [0x1f02, 0x8b8c]);
  assert.deepEqual(captureBenchmarkWebGl(undefined), {
    version: "unsupported",
    shadingLanguageVersion: "unsupported",
    extensions: [],
  });
});

test("a live finish forwards immutable environment metadata while remaining non-formal", () => {
  const runtime = new RenderBenchmarkRuntime();
  const environment = captureBenchmarkEnvironment({
    canvas: {
      cssWidth: 1600, cssHeight: 900, backingWidth: 1500, backingHeight: 844,
      systemDpr: 1.25, effectivePixelRatio: 0.9375, renderScalePercent: 75,
    },
    lighting: 2,
    browser: { name: "Firefox", version: "124" },
    webgl: { version: "WebGL 2.0", shadingLanguageVersion: "GLSL", extensions: [] },
    settings: { lightingQuality: 2, renderScale: 75 },
  });
  runtime.start({ scenario: "stormwind", variant: "live", runIndex: 0, startedAt: 1_000 },
    undefined, undefined, environment);
  const summary = runtime.finish(2_000, telemetry, environment);

  assert.equal(summary.formalGateEligible, false);
  assert.deepEqual(summary.environment, { start: environment, finish: environment });
  assert.equal(summary.environment.start.lighting, 2);
  assert.equal(Object.isFrozen(summary.environment), true);
  assert.equal(Object.isFrozen(summary.environment.start.canvas), true);
  assert.deepEqual(JSON.parse(JSON.stringify(summary.environment)), summary.environment);
});

test("live metadata records the renderer ratio rather than recomputing it from browser inputs", () => {
  const metadata = captureBenchmarkEnvironment({
    canvas: {
      cssWidth: 0, cssHeight: 0, backingWidth: 0, backingHeight: 0,
      systemDpr: 3, effectivePixelRatio: 1.375, renderScalePercent: 25,
    },
    browser: { name: "Firefox", version: "124" },
    webgl: { version: "WebGL 2.0", shadingLanguageVersion: "GLSL", extensions: [] },
    settings: { renderScale: 25 },
  });
  assert.equal(metadata.canvas.effectivePixelRatio, 1.375);
  assert.deepEqual(metadata.browser, { name: "Firefox", version: "124" });
  assert.equal("userAgent" in metadata.browser, false);
});

test("the browser console runner captures live environment before finishing", async () => {
  // 09.12 (13.09): through the `page` family: the capture function by its locals, `finish` by its order.
  const environment = await familyFunction("page", "captureLiveBenchmarkEnvironment");
  const [record] = callArguments(environment, "return captureBenchmarkEnvironment");
  assert.ok(squeezed(record).includes("webgl,") && squeezed(record).includes("canvas,"), "the record is the live capture");
  // 21.10 ARC-2 S1: from the renderer's own context; the canvas's getContext throws once transferred.
  assert.equal(initializerOf(environment, "webgl"), "game.renderer ? game.renderer.benchmarkWebGl() : captureBenchmarkWebGl(undefined)");
  assert.doesNotMatch(await familySource("page"), /world3dCanvas\.getContext\(/);
  assert.ok(squeezed(initializerOf(environment, "canvas")).includes('effectivePixelRatio:game.renderer?.pixelRatio??("unsupported"asconst)'));
  assert.equal(initializerOf(environment, "values"), "settings()");
  const finish = await familyMember("page", "finish");
  assert.equal(initializerOf(finish, "environment"), "captureLiveBenchmarkEnvironment()");
  assert.deepEqual(callArguments(finish, "renderBenchmarkRuntime.finish"), ["endedAt", "telemetry", "environment"]);
  assertOrder(finish, ["captureLiveBenchmarkEnvironment()", "renderBenchmarkRuntime.finish("],
    "the live environment is captured before the run finishes");
});
