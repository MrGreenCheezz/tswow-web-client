// 10.29 (26.10): the first entry's trace — off without ?first-entry-trace; the world is the loading screen's hide
// after it was shown (a clean start hides it first); the gateway lets the page read its answers' sizes.
import assert from "node:assert/strict";
import test from "node:test";
import { firstEntryMark, firstEntrySummary, firstEntryTracing, installFirstEntryTrace } from "../dist/code/browser/app/FirstEntryTrace.js";

test("off unless the address asks; on, the marks keep their order and the early hide is not the world", () => {
  class FakeSocket { addEventListener() {} }
  installFirstEntryTrace({ location: { search: "" }, WebSocket: FakeSocket });
  assert.equal(firstEntryTracing(), false);
  firstEntryMark("world");
  assert.match(String(firstEntrySummary()), /выключена/);
  const win = { location: { search: "?first-entry-trace" }, WebSocket: FakeSocket };
  installFirstEntryTrace(win);
  assert.equal(firstEntryTracing(), true);
  assert.notEqual(win.WebSocket, FakeSocket, "sockets are counted");
  firstEntryMark("world");
  firstEntryMark("loading");
  firstEntryMark("world");
  firstEntryMark("loading");
  assert.deepEqual(firstEntrySummary().marks.map((mark) => mark.mark), ["page", "loading", "world"]);
  assert.equal(typeof win.webclientFirstEntry, "function");
});

test("the gateway answers with Timing-Allow-Origin for the page's origins", async () => {
  // 09.12 (13.09): the header on an answer, not the line that sets it.
  const { startGateway } = await import("../dist/code/gateway/Gateway.js");
  const origins = ["http://127.0.0.1:5173", "http://localhost:5173"];
  const gateway = await startGateway({
    host: "127.0.0.1", port: 0, auth: { host: "127.0.0.1", port: 9 }, world: { host: "127.0.0.1", port: 9 },
    allowedOrigins: origins, datasetPollMs: 0,
  });
  try {
    const response = await fetch(`http://127.0.0.1:${gateway.port}/health`, { headers: { origin: origins[0] } });
    await response.arrayBuffer();
    assert.equal(response.headers.get("timing-allow-origin"), origins.join(", "));
  } finally {
    await gateway.close();
  }
});
