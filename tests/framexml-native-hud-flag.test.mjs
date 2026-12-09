import assert from "node:assert/strict";
import test from "node:test";
import { assertOrder, callArguments, familyFunction, guardOf, squeezed } from "./source-pins.mjs";

test("a latched add-on list fails the mount", async () => {
  // 13.09 (w2-mount): the mount named through the `worldMount` family; the latch by its guard, the bail by its order.
  const mount = await familyFunction("worldMount", "mountFrameXmlVertical");
  // The list fetch used to swallow every failure into []: the patch latch must end the mount with
  // its own message instead of booting with no add-ons.
  // 3.46 (13.10): the list call is fetchFrameXmlClientAddonList (the whole installed list beside the enabled one).
  const [onFailure] = callArguments(mount, "fetchFrameXmlClientAddonList(origin).catch");
  assert.deepEqual(guardOf(onFailure, "patchChainChanged = error"), ["isPatchChainChangedError(error)"],
    "a changed patch chain is latched, not swallowed");
  assert.ok(squeezed(onFailure).includes("patchChainChanged=error;elseconsole.warn("), "any other failure is only warned about");
  assertOrder(squeezed(mount), ["fetchFrameXmlClientAddonList(origin)",
    "if(patchChainChanged)return{ok:false,message:patchChainChanged.message};", "waitForFrameXmlLoginClock({"],
  "checked right after the list, before the mount waits for the world");
});
