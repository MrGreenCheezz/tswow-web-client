import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { assertOrder, assignedExpression, callArguments, familyFunction, guardedBlock, squeezed } from "./source-pins.mjs";

// 13.09 (w2-mount): the action router has no family yet; the orchestrator lists it (part `actions`).
const ACTIONS = ["browser/input/Actions.ts"];
const root = new URL("../", import.meta.url);
const source = (path) => readFile(new URL(path, root), "utf8");

test("character owns skills and collections as accessible fixed-size tabs", async () => {
  const [html, sheet, professions, windows] = await Promise.all([
    source("index.html"),
    source("src/browser/ui/CharacterSheet.ts"),
    source("src/browser/ui/Professions.ts"),
    source("src/browser/ui/GameWindows.ts"),
  ]);

  assert.match(html, /id="character-window"[^>]*data-window-fixed-size="true"/);
  assert.match(html, /id="character-tabs"[^>]*role="tablist"/);
  for (const tab of ["sheet", "skills", "collections"]) {
    assert.match(html, new RegExp(`id="character-tab-${tab}"[^>]*role="tab"[^>]*aria-controls="character-${tab}-pane"`));
    assert.match(html, new RegExp(`id="character-${tab}-pane"[^>]*role="tabpanel"`));
  }
  assert.match(sheet, /ArrowLeft/);
  assert.match(sheet, /ArrowRight/);
  assert.match(sheet, /Home/);
  assert.match(sheet, /End/);
  assert.match(sheet, /SKILL_LINE_MOUNTS\s*=\s*777/);
  assert.match(sheet, /SKILL_LINE_COMPANIONS\s*=\s*778/);
  assert.match(sheet, /petSpells/);
  assert.doesNotMatch(sheet, /`Заклинание \$\{spellId\}`/, "collection cards must not expose raw spell ids");
  assert.doesNotMatch(sheet, /`Питомец \$\{pet\.petNumber\}`/, "pet cards must not expose server pet numbers");
  assert.match(professions, /characterSkillsPane/);
  const skillsTab = professions.slice(professions.indexOf("export function showProfessions"), professions.indexOf("function muted"));
  assert.ok(skillsTab.length > 0);
  assert.doesNotMatch(skillsTab, /new Panel\(/, "the skills overview stays inside the character tab");
  assert.match(professions, /id: `profession-window-\$\{skillId\}`/,
    "crafting has a separate window for each learned profession");
  assert.doesNotMatch(professions, /`(?:Категория \$\{category\}|Навык \$\{skill\.skillId\})`/,
    "the player-facing skills tab must not expose internal row ids");
  assert.match(windows, /windowFixedSize[\s\S]*?style\.resize\s*=\s*"none"/);
});

test("character/spellbook routes reach the gated original owners only", async () => {
  const [windows, productionMount, owners, entry, actions] = await Promise.all([
    source("src/browser/ui/Windows.ts"),
    familyFunction("worldMount", "mountFrameXmlVertical"),
    familyFunction("worldMount", "createFrameXmlTalentOwners"),
    familyFunction("enterWorld", "enterWorld"),
    familyFunction(ACTIONS, "runAction"),
  ]);

  // 13.09 (w2-mount): the default keys are read from the binding table itself, not its source text.
  const { DEFAULT_BINDINGS } = await import("../dist/code/browser/input/Bindings.js");
  assert.deepEqual(DEFAULT_BINDINGS.toggleCharacter, ["KeyC", ""]);
  assert.deepEqual(DEFAULT_BINDINGS.toggleSpellbook, ["KeyP", ""]);
  assert.deepEqual(DEFAULT_BINDINGS.toggleTalents, ["KeyN", ""]);
  const routes = squeezed(actions);
  assert.ok(routes.includes("case\"toggleCharacter\":toggleFrameXmlCharacter();"));
  assert.ok(routes.includes("case\"toggleSpellbook\":toggleFrameXmlSpellBook();"));
  assert.ok(routes.includes("case\"toggleTalents\":toggleFrameXmlTalent();"));

  assert.match(windows, /characterToggle\.addEventListener\("click",\s*\(\) => \{\s*toggleFrameXmlCharacter\(\);\s*\}\);/);
  assert.match(windows, /spellbookToggle\.addEventListener\("click",\s*\(\) => \{\s*toggleFrameXmlSpellBook\(\);\s*\}\);/);
  assert.match(windows, /talentsToggle\.addEventListener\("click",\s*\(\) => \{\s*toggleFrameXmlTalent\(\);\s*\}\);/);

  const mount = squeezed(productionMount);
  for (const call of ["spellBookGate(", "createFrameXmlTalentOwners(", "frameXmlCharacterModelGate("]) {
    assert.ok(mount.includes(call), `the production mount acquires its owner through ${call}`);
  }
  const boot = squeezed(callArguments(productionMount, "new FrameXmlBoot")[0]);
  assert.ok(boot.includes("includeActiveTsAddons:options.includeActiveTsAddons??true"),
    "direct mounts retain generated blocks from the winning FrameXML TOC by default");
  assert.ok(squeezed(callArguments(entry, "module.mountFrameXmlVertical")[0]).includes("includeActiveTsAddons:true"),
    "world entry runs the modules' addons (owner, 12.10: no switch)");
  // 9.10: N is an add-on's owner when an add-on replaced ToggleTalentFrame, else the lazy stock one.
  assert.equal(assignedExpression(productionMount, "resources.talentOwner"), "talentOwners.talent");
  assert.ok(squeezed(owners).includes("createPatchedFrameXmlTalentOwner("));
  assert.ok(squeezed(owners).includes("createLazyFrameXmlTalentOwner("));
  const talent = guardedBlock(productionMount, "resources.talentOwnerCleanup = publishFrameXmlTalent(resources.talentOwner)");
  assert.deepEqual(talent.terms, ["resources.talentOwner"]);
  assertOrder(talent.body, ["hideTalentsWindow();", "publishFrameXmlTalent("],
    "patched acquisition closes native before publishing the one N owner");
  const character = guardedBlock(productionMount, "characterWindow.hidden = true;");
  assert.deepEqual(character.terms, ["resources.characterOwner"]);
  assert.ok(character.body.includes("publishFrameXmlCharacter("), "the character owner is published where native is hidden");
  const spellbook = guardedBlock(productionMount, "spellbookWindow.hidden = true;");
  assert.deepEqual(spellbook.terms, ["resources.spellbookFrame"]);
  assert.ok(spellbook.body.includes("publishFrameXmlSpellBook("), "the spellbook owner is published where native is hidden");
  assert.ok(mount.includes("publishFrameXmlBags("),
    "unrelated stock FrameXML capabilities must remain mounted");
  assert.ok(mount.includes("publishFrameXmlQuest("),
    "the production-owner change must not disable the quest vertical");
});

test("HUD has one centered game-menu button and diagnostics only lives inside that menu", async () => {
  const [html, windows, menu, css] = await Promise.all([
    source("index.html"),
    source("src/browser/ui/Windows.ts"),
    source("src/browser/ui/GameMenu.ts"),
    source("src/browser/style.css"),
  ]);

  // L7 4.10: Escape is written as aria-keyshortcuts by ui/HudKeys.ts (fixedChord), not fixed in the markup.
  assert.match(html, /id="game-menu-toggle"[^>]*aria-haspopup="dialog"[^>]*aria-controls="game-menu"/);
  assert.doesNotMatch(html, /id="professions-toggle"/);
  assert.doesNotMatch(html, /id="diagnostics-toggle"/);
  assert.match(windows, /gameMenuToggle\.addEventListener\("click",\s*toggleGameMenu\)/);
  assert.ok(squeezed(await familyFunction(ACTIONS, "runAction")).includes("toggleFrameXmlCharacterTab(\"SkillFrame\")"));
  assert.match(menu, /aria-expanded/);
  assert.match(css, /\.game-menu\s*\{[\s\S]*?top:\s*50%[\s\S]*?left:\s*50%[\s\S]*?resize:\s*none[\s\S]*?transform:\s*translate\(-50%,\s*-50%\)/,
    "the Escape menu opens as one stable centered game menu, not another drifting tool panel");
  assert.match(css, /\.game-menu \.ui-panel-body\s*\{[\s\S]*?overflow-y:\s*auto/,
    "all menu entries remain reachable on short viewports");
});

test("combat history is a keyboard-accessible chat tab, not a separate world overlay", async () => {
  const [html, format, combat, dock] = await Promise.all([
    source("index.html"),
    source("src/browser/ui/ChatFormat.ts"),
    source("src/browser/ui/CombatLog.ts"),
    source("src/browser/ui/ChatDock.ts"),
  ]);

  assert.doesNotMatch(html, /id="combat-log"/);
  assert.match(format, /id:\s*"combat",\s*title:\s*"Бой",\s*combat:\s*true/);
  assert.doesNotMatch(combat, /combatLog\.append/);
  assert.match(combat, /recordCombatEntry/);
  assert.match(dock, /aria-controls/);
  assert.match(dock, /chatTabs\.addEventListener\("keydown"/);
  assert.match(dock, /ArrowLeft/);
  assert.match(dock, /ArrowRight/);
});

test("interface scale is persisted and published for HUD geometry", async () => {
  const [model, settings, css, windows] = await Promise.all([
    source("src/browser/ui/SettingsModel.ts"),
    source("src/browser/ui/Settings.ts"),
    source("src/browser/style.css"),
    source("src/browser/ui/GameWindows.ts"),
  ]);

  assert.match(model, /id:\s*"uiScale"[\s\S]*?fallback:\s*100[\s\S]*?min:\s*75,\s*max:\s*125,\s*step:\s*5/);
  assert.match(settings, /setProperty\(\s*"--ui-scale"/);
  assert.match(settings, /dataset\["uiScale"\]/);
  assert.match(css, /--ui-scale-effective:\s*var\(--ui-scale\)/,
    "the published value needs one shared effective scale token");
  assert.match(css, /#bottom-hud[\s\S]*?scale:\s*var\(--ui-scale-effective\)/,
    "HUD controls must consume the setting instead of merely storing it");
  assert.match(css, /\.game-window[\s\S]*?scale:\s*var\(--ui-scale-effective\)/,
    "movable windows must consume the same setting");
  assert.match(css, /@media \(max-width: 620px\)[\s\S]*--ui-scale-effective:\s*min\(var\(--ui-scale\),\s*1\)/,
    "phone layouts may shrink but must not be enlarged beyond the viewport");
  assert.match(windows, /available\s*\/\s*this\.#uiScale\(\)/,
    "window max-height must be expressed in pre-scale CSS pixels so its painted bounds still fit");
});
