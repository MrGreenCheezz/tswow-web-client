// 03.11 (6.37): the mark over a quest giver's head is a model, chosen as Wow.exe chooses it (0x00a34f5c, 0x00adac98).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  assertOrder, functionSource, initializerOf, memberSource, readSource, rendererMember,
} from "./source-pins.mjs";
import {
  QUEST_MARK_ATTACHMENT, QUEST_MARK_SEQUENCE, questMarkModel, questMarksByUnit, sameQuestMarks,
} from "../dist/code/browser/ui/QuestMarks.js";

const model = (name) => `Interface\\Buttons\\${name}.m2`;

test("each status has the model the client's two tables give it", () => {
  const expected = [
    [0, undefined],
    [1, "TalkToMeGrey"], // unavailable
    [2, "TalkToMe"], // low level available
    [3, "TalkToMeQuestion_LTBlue"], // low level reward (repeatable)
    [4, "TalkToMeBlue"], // low level available (repeatable)
    [5, "TalkToMeQuestion_Grey"], // incomplete
    [6, "TalkToMeQuestion_LTBlue"], // reward (repeatable)
    [7, "TalkToMeBlue"], // available (repeatable)
    [8, "TalkToMe"], // available
    [9, "TalkToMeQuestionMark"], // reward, no dot on the minimap
    [10, "TalkToMeQuestionMark"], // reward
  ];
  for (const [status, name] of expected) {
    assert.equal(questMarkModel(status, true), name && model(name), `status ${status}`);
  }
  assert.equal(questMarkModel(11, true), undefined, "past the table");
});

test("the three low level statuses wait for low level quests to be tracked, and nothing else does", () => {
  for (const status of [2, 3, 4]) assert.equal(questMarkModel(status, false), undefined, `status ${status}`);
  for (const status of [1, 5, 6, 7, 8, 9, 10]) assert.ok(questMarkModel(status, false), `status ${status}`);
});

test("marks are by unit, and what is not a unit here has none", () => {
  const statuses = new Map([[1n, 8], [2n, 10], [3n, 0], [4n, 8], [5n, 2]]);
  const marks = questMarksByUnit(statuses, (guid) => guid !== 4n, false);
  assert.deepEqual([...marks], [[1n, model("TalkToMe")], [2n, model("TalkToMeQuestionMark")]]);
});

test("06.11 (5.28): a flight master not discovered yet wears the green «!» where no quest mark is up", () => {
  const green = model("TalkToMeGreen");
  assert.equal(questMarkModel(0, false, false), green);
  assert.equal(questMarkModel(0, false, true), undefined, "discovered: nothing");
  assert.equal(questMarkModel(0, false, undefined), undefined, "no answer, or not a flight master: nothing");
  assert.equal(questMarkModel(2, false, false), green, "an untracked low level quest falls to the taxi mark");
  assert.equal(questMarkModel(2, true, false), model("TalkToMe"), "a tracked one is its own mark");
  assert.equal(questMarkModel(8, false, false), model("TalkToMe"), "a quest mark wins");
  // 1 and 2 have statuses, 3 only a taxi answer, 4 is discovered, 5 is not a flight master, 6 is no unit here.
  const statuses = new Map([[1n, 0], [2n, 10]]);
  const taxi = new Map([[1n, false], [2n, false], [3n, false], [4n, true], [5n, false], [6n, false]]);
  const marks = questMarksByUnit(statuses, (guid) => guid !== 6n, false, taxi, (guid) => guid !== 5n);
  assert.deepEqual([...marks], [[1n, green], [2n, model("TalkToMeQuestionMark")], [3n, green]]);
  assert.deepEqual([...questMarksByUnit(statuses, () => true, false)], [[2n, model("TalkToMeQuestionMark")]],
    "without the taxi answers, as before");
  const live = readFileSync(new URL("../src/browser/ui/QuestMarksLive.ts", import.meta.url), "utf8");
  assert.match(live, /world\.taxiNodeStatus, \(guid\) => \(\(objects\.get\(guid\)\?\.fields\.get\(NPC_FLAGS\) \?\? 0\) & UNIT_NPC_FLAG_FLIGHTMASTER\) !== 0\)/);
});

test("the marks are compared, so an unchanged frame hands nothing over", () => {
  const one = new Map([[1n, "a"]]);
  assert.equal(sameQuestMarks(one, new Map([[1n, "a"]])), true);
  assert.equal(sameQuestMarks(one, new Map([[1n, "b"]])), false);
  assert.equal(sameQuestMarks(one, new Map([[2n, "a"]])), false);
  assert.equal(sameQuestMarks(one, new Map()), false);
});

test("the mark hangs on PlayerName and plays its own sequence: 0 would leave it half a yard low", async () => {
  assert.equal(QUEST_MARK_ATTACHMENT, 18);
  assert.equal(QUEST_MARK_SEQUENCE, 190);
  // 13.09 (09.12, lane units): by member, local initializer, order and call — no whole lines or character windows.
  const flush = memberSource(await readSource("browser/effects/SpellVisualLifecycle.ts"), "#flushStateVisuals");
  assert.match(initializerOf(flush, "mark"),
    /attachment: QUEST_MARK_ATTACHMENT, scale: 1, occurrence: "questmark", modelSequence: QUEST_MARK_SEQUENCE\b/);
  const visuals = await rendererMember("#updateVisuals");
  assertOrder(visuals, ["this.#holdModelSequence(visual, client)", "this.#sequenceSpellModel(visual, now, client)"],
    "the held sequence is set before the spell model's sequence runs");
  assert.match(await rendererMember("setStateVisuals"), /modelSequence: effect\.modelSequence\b/);
  assert.match(functionSource(await readSource("browser/game/Loop.ts"), "frame"), /\bsyncQuestMarks\(\)/);
});
