import assert from "node:assert/strict";
import test from "node:test";

const {
  createFrameXmlSettingsCVar,
  FRAME_XML_SETTINGS_CVARS,
  FRAME_XML_WEBCLIENT_CVARS,
} = await import("../dist/code/browser/framexml/runtime/FrameXmlSettingsCVar.js");
const { defaultSettings, SETTING_DEFINITIONS } = await import("../dist/code/browser/ui/SettingsModel.js");

function fakeSettings() {
  let values = defaultSettings();
  const writes = [];
  const adapter = createFrameXmlSettingsCVar({
    getSettings: () => values,
    setSetting: (id, value) => {
      writes.push({ id, value });
      values = { ...values, [id]: value };
    },
  });
  return { adapter, writes, values: () => values };
}

test("the supported table is only the settings the browser currently consumes", () => {
  assert.deepEqual(
    FRAME_XML_SETTINGS_CVARS.map(({ cvar, setting }) => [cvar, setting]),
    [
      ["bottomLeftActionBar", "actionBarBottomLeft"],
      ["bottomRightActionBar", "actionBarBottomRight"],
      ["rightActionBar", "actionBarRight"],
      ["rightTwoActionBar", "actionBarRight2"],
      ["rotateMinimap", "minimapRotate"],
      ["ShowAllSpellRanks", "spellbookHideLowerRanks"],
      ["chatBubbles", "chatBubbles"],
      ["enableCombatText", "floatingCombatText"],
      ["nameplateShowEnemies", "plateEnemies"],
      ["nameplateShowFriends", "plateFriends"],
      ["ShowVKeyCastbar", "plateCastBars"],
      ["ShowClassColorInNameplate", "plateClassColours"],
      ["nameplateAllowOverlap", "plateOverlap"],
      ["ffxGlow", "fullscreenGlow"],
      ["autoLootDefault", "autoLoot"],
      ["lootUnderMouse", "lootUnderMouse"],
      // The stock Combat panel's STOP_AUTO_ATTACK, read by WorldClient.selectTarget (5.05).
      ["stopAutoAttackOnTargetChange", "stopAutoAttackOnTargetChange"],
      // L18 5.05: the stock Combat panel's «Ближний/дальний бой» (Auto Attack/Auto Shot), read by the autoRangedCombat controller.
      ["autoRangedCombat", "autoRangedCombat"],
      // 5.05 (11.11): the stock «Автоматически спешиваться» (auto dismount) pair, read by WorldClient's mounted-cast rule (0x0071b0c0).
      ["autoDismount", "autoDismount"],
      ["autoDismountFlying", "autoDismountFlying"],
      // 5.05 (15.11): autoStand, read by the world client's sitting-cast rule.
      ["autoStand", "autoStand"],
      // DEC-A 3.11: the stock Combat panel's ASSIST_ATTACK, read by ASSISTTARGET and the stock AssistUnit.
      ["assistAttack", "assistAttack"],
      // The stock Controls panel's BLOCK_TRADES, read by WorldClient on a trade offer (5.25).
      ["blockTrades", "blockTrades"],
      // The stock Features panel's equipment-manager switch, persisted so GearManagerToggleButton
      // survives a reload (FrameXmlEquipmentSets.ts); an ownWindow setting, drawn by that panel alone.
      ["equipmentManager", "equipmentManager"],
      ["Sound_MasterVolume", "volumeMaster"],
      ["Sound_SFXVolume", "volumeEffects"],
      ["Sound_MusicVolume", "volumeMusic"],
      ["Sound_AmbienceVolume", "volumeAmbience"],
      ["Sound_EnableAllSound", "soundEnabled"],
      ["Sound_EnableSFX", "soundEffectsEnabled"],
      ["Sound_EnableMusic", "musicEnabled"],
      ["Sound_EnableAmbience", "ambienceEnabled"],
      ["groundEffectDist", "grassRadius"],
      ["environmentDetail", "objectDistance"],
      ["particleDensity", "particleDensity"], // 11.11 (6.15)
      ["uiscale", "uiScale"],
      // 5.14: the stock Camera, Mouse and Controls panels.
      ["cameraDistanceMaxFactor", "cameraDistancePercent"],
      ["cameraSmoothStyle", "cameraSmoothStyle"],
      ["cameraYawSmoothSpeed", "cameraYawSmoothSpeed"],
      ["mouseSpeed", "mouseSpeedPercent"],
      ["cameraYawMoveSpeed", "mouseLookSpeed"],
      ["mouseInvertPitch", "mouseInvertPitch"],
      ["deselectOnClick", "deselectOnClick"],
      // L8 5.14: the Camera panel's WATER_COLLISION (game/CameraWater.ts).
      ["cameraWaterCollision", "cameraWaterCollision"],
      // 5.14 (11.11): FOLLOW_TERRAIN, HEAD_BOB and SMART_PIVOT (game/CameraTerrainTilt.ts, CameraBob.ts, CameraPivot.ts).
      ["cameraTerrainTilt", "cameraTerrainTilt"],
      ["cameraBobbing", "cameraBobbing"],
      ["cameraPivot", "cameraPivot"],
    ],
  );
});

test("5.14 the camera and mouse CVars are the original's numbers and write through the settings", () => {
  const { adapter, writes, values } = fakeSettings();
  // 5.37 (15.11): GetCVarDefault of a stock row is Wow.exe's registered string ("1.0" at 0x009e1340).
  assert.equal(adapter.getDefault("cameraDistanceMaxFactor"), "1.0");
  assert.deepEqual(adapter.range("cameraDistanceMaxFactor"), [1, 2], "the stock slider's own 1–2");
  assert.equal(adapter.set("cameraDistanceMaxFactor", "1.5"), true);
  assert.equal(values().cameraDistancePercent, 150);
  assert.equal(adapter.get("cameraDistanceMaxFactor"), "1.5");
  assert.equal(adapter.getDefault("cameraSmoothStyle"), "4", "«Только при движении» (only when moving) by default");
  assert.equal(adapter.set("cameraSmoothStyle", "2"), true);
  assert.equal(adapter.get("cameraSmoothStyle"), "2");
  assert.equal(adapter.getDefault("cameraYawSmoothSpeed"), "180");
  assert.deepEqual(adapter.range("cameraYawSmoothSpeed"), [90, 270]);
  assert.equal(adapter.getDefault("mouseSpeed"), "1");
  assert.deepEqual(adapter.range("mouseSpeed"), [0.5, 1.5]);
  adapter.set("mouseSpeed", "0.75");
  assert.equal(values().mouseSpeedPercent, 75);
  assert.equal(adapter.getDefault("cameraYawMoveSpeed"), "180");
  assert.equal(adapter.getDefault("mouseInvertPitch"), "0");
  assert.equal(adapter.getDefault("deselectOnClick"), "1", "the stock StickyTargeting box inverts it itself");
  adapter.set("deselectOnClick", "0");
  assert.equal(values().deselectOnClick, false);
  assert.equal(writes.length, 4);
});

test("environmentDetail is the object distance as the stock multiplier, to 7.39's 2", () => {
  const { adapter, values } = fakeSettings();
  assert.equal(adapter.get("environmentDetail"), "1");
  assert.equal(adapter.getDefault("environmentDetail"), "1.0", "the registered string (5.37)");
  // 22.10 (7.39): the stock slider's 0.5-1.5 plus the far-view step (SceneryReach.ts), so the
  // stock video panel's GetCVarMax reaches it too.
  assert.deepEqual(adapter.range("environmentDetail"), [0.5, 2]);
  assert.equal(adapter.set("environmentDetail", "2"), true);
  assert.equal(values().objectDistance, 200);
  assert.equal(adapter.set("environmentDetail", "1.5"), true);
  assert.equal(values().objectDistance, 150);
  assert.equal(adapter.set("environmentDetail", "0.25"), true);
  assert.equal(values().objectDistance, 50, "clamped to the slider's floor");
});

test("6.15 particleDensity is the stock 0.1–1.0 slider (default 1.0) over the particle density setting", async () => {
  const { particleDensity, setParticleDensity } = await import("../dist/code/browser/effects/Particles.js");
  const { applyRendererGraphicsSettings } = await import("../dist/code/browser/render/RendererGraphicsSettings.js");
  const { adapter, values } = fakeSettings();
  assert.equal(adapter.get("particleDensity"), "1", "the default leaves every emitter at its authored rate");
  assert.equal(adapter.getDefault("particleDensity"), "1.0", "0x009e1340 = \"1.0\", the registered string (5.37)");
  assert.deepEqual(adapter.range("particleDensity"), [0.1, 1], "0x0078d860 and VideoOptionsPanels.lua: 0.1–1.0");
  assert.equal(adapter.set("particleDensity", "0.4"), true);
  assert.equal(values().particleDensity, 40);
  assert.equal(adapter.get("particleDensity"), "0.4");
  assert.equal(adapter.set("particleDensity", "0.05"), true);
  assert.equal(values().particleDensity, 10, "clamped to the slider's floor");
  // The setting reaches the emitters' global (0x00980f70) through the renderer half of applySettings.
  const renderer = new Proxy({}, { get: () => () => undefined });
  try {
    applyRendererGraphicsSettings(renderer, { ...values(), particleDensity: 30 }, undefined);
    assert.equal(particleDensity(), 0.3);
    applyRendererGraphicsSettings(renderer, defaultSettings(), undefined);
    assert.equal(particleDensity(), 1, "the default puts it back to 1");
  } finally {
    setParticleDensity(1);
  }
});

test("every other browser setting is a webclient_ CVar, once, and the spellbook's own switch is not", () => {
  const stock = new Set(FRAME_XML_SETTINGS_CVARS.map((row) => row.setting));
  const expected = SETTING_DEFINITIONS.filter((definition) => !definition.ownWindow && !stock.has(definition.id));
  assert.deepEqual(FRAME_XML_WEBCLIENT_CVARS.map((row) => [row.cvar, row.setting]),
    expected.map((definition) => [`webclient_${definition.id}`, definition.id]));
  assert.equal(FRAME_XML_WEBCLIENT_CVARS.some((row) => row.setting === "spellbookHideLowerRanks"), false);
  const { adapter, writes, values } = fakeSettings();
  assert.equal(adapter.get("WEBCLIENT_RENDERSCALE"), "100", "case-insensitive, the model's own unit");
  assert.equal(adapter.set("webclient_renderScale", "70"), true);
  assert.equal(values().renderScale, 70);
  assert.deepEqual(adapter.range("webclient_renderScale"), [50, 100]);
  assert.equal(adapter.range("webclient_showFps"), undefined, "a switch has no range");
  assert.equal(adapter.set("webclient_showFps", "1"), true);
  assert.equal(values().showFps, true);
  assert.deepEqual(writes, [{ id: "renderScale", value: 70 }, { id: "showFps", value: true }]);
});

test("nothing switches the interface or the modules' add-ons off, and a switch keeps its default", () => {
  const { adapter } = fakeSettings();
  assert.equal(adapter.get("webclient_originalFrameXml"), undefined, "the stock interface is the only one (owner, 02.11)");
  assert.equal(adapter.get("webclient_tswowAddons"), undefined, "the modules' interface has no switch (owner, 12.10)");
  assert.equal(adapter.getDefault("webclient_showFps"), "0", "an ordinary switch keeps its default");
});

test("the audio switches and ambience are their own settings; grass radius is yards, interface size a fraction", () => {
  const { adapter, writes, values } = fakeSettings();
  assert.equal(adapter.get("Sound_EnableAllSound"), "1");
  assert.equal(adapter.set("Sound_EnableMusic", "0"), true);
  assert.equal(values().musicEnabled, false);
  assert.equal(adapter.getDefault("Sound_AmbienceVolume"), "0.6");
  assert.equal(adapter.set("Sound_AmbienceVolume", "0.35"), true);
  assert.equal(values().volumeAmbience, 35);
  assert.equal(values().volumeMusic, 60, "ambience no longer moves music");
  assert.deepEqual(adapter.range("Sound_AmbienceVolume"), [0, 1]);
  assert.equal(adapter.get("groundEffectDist"), "80");
  assert.deepEqual(adapter.range("groundEffectDist"), [0, 180], "the browser's radius, not the client's 70-140");
  assert.equal(adapter.set("groundEffectDist", 120), true);
  assert.equal(values().grassRadius, 120);
  assert.equal(adapter.get("uiscale"), "1");
  assert.deepEqual(adapter.range("uiscale"), [0.75, 1.25]);
  assert.equal(adapter.set("uiScale", "0.9"), true);
  assert.equal(values().uiScale, 90);
  assert.equal(adapter.get("UISCALE"), "0.9");
  assert.equal(adapter.range("rotateMinimap"), undefined);
  assert.deepEqual(writes.map(({ id, value }) => [id, value]), [
    ["musicEnabled", false], ["volumeAmbience", 35], ["grassRadius", 120], ["uiScale", 90],
  ]);
});

test("boolean CVars use 0/1, are case-insensitive by name, and invert spell-rank visibility", () => {
  const { adapter, writes, values } = fakeSettings();

  assert.equal(adapter.get("CHATBUBBLES"), "1");
  assert.equal(adapter.set("chatbubbles", "0"), true);
  assert.equal(values().chatBubbles, false);
  assert.equal(adapter.get("chatBubbles"), "0");
  // GetCVarBool treats any non-empty value other than exactly "0" as on.
  assert.equal(adapter.set("ffxGlow", "false"), true);
  assert.equal(values().fullscreenGlow, true);

  // 5.37 (15.11): Wow.exe's registered "1" (0x0051d9b0), not this client's starting switch.
  assert.equal(adapter.getDefault("ShowAllSpellRanks"), "1");
  assert.equal(adapter.set("ShowAllSpellRanks", "1"), true);
  assert.equal(values().spellbookHideLowerRanks, false);
  assert.equal(adapter.get("showallspellranks"), "1");
  // 5.14 (11.11): ffxGlow's "false" is on, as it already was: no write (the setter re-stored the model each time).
  assert.deepEqual(writes.slice(0, 3), [
    { id: "chatBubbles", value: false },
    { id: "spellbookHideLowerRanks", value: false },
  ]);
});

test("stock volume fractions cross the model's percentage conversion and clamp", () => {
  const { adapter, writes, values } = fakeSettings();

  // 5.37 (15.11): the registered "1.0" (0x004d1600); the browser still starts at its own 70 %.
  assert.equal(adapter.getDefault("Sound_MasterVolume"), "1.0");
  assert.equal(adapter.get("Sound_MasterVolume"), "0.7");
  assert.equal(adapter.set("Sound_SFXVolume", "0.75"), true);
  assert.equal(values().volumeEffects, 75);
  assert.equal(adapter.get("sound_sfxvolume"), "0.75");
  assert.equal(adapter.set("Sound_MusicVolume", 2), true);
  assert.equal(values().volumeMusic, 100);
  assert.equal(adapter.get("Sound_MusicVolume"), "1");
  assert.equal(adapter.set("Sound_MasterVolume", "-1"), true);
  assert.equal(values().volumeMaster, 0);
  assert.equal(adapter.get("Sound_MasterVolume"), "0");
  assert.equal(adapter.set("Sound_SFXVolume", "not-a-number"), true);
  assert.equal(values().volumeEffects, 100, "invalid input follows the setting fallback");
  assert.deepEqual(writes.map(({ id, value }) => [id, value]), [
    ["volumeEffects", 75],
    ["volumeMusic", 100],
    ["volumeMaster", 0],
    ["volumeEffects", 100],
  ]);
});

test("action bars and world switches write through the supplied persistence/application callback", () => {
  const { adapter, writes, values } = fakeSettings();

  for (const cvar of ["bottomLeftActionBar", "bottomRightActionBar", "rightActionBar", "rightTwoActionBar"])
    assert.equal(adapter.set(cvar, true), true);
  assert.equal(adapter.set("rotateMinimap", false), true);
  assert.equal(adapter.set("nameplateShowEnemies", "0"), true);
  assert.equal(adapter.set("nameplateShowFriends", "1"), true);
  assert.deepEqual(writes.map(({ id, value }) => [id, value]), [
    ["actionBarBottomLeft", true],
    ["actionBarBottomRight", true],
    ["actionBarRight", true],
    ["actionBarRight2", true],
    // 5.14 (11.11): rotateMinimap "false" is the setting it has: no write.
    ["plateEnemies", false],
    ["plateFriends", true],
  ]);
  assert.equal(adapter.get("rightTwoActionBar"), "1");
  assert.equal(values().plateEnemies, false);
});

test("unsupported CVars never create state or call the host", () => {
  const { adapter, writes } = fakeSettings();

  for (const name of [
    "Sound_InterfaceVolume", "showTimestamps", "cameraPitchSmoothSpeed", "groundEffectDensity",
    "useUiScale", "gxResolution", "EnableVoiceChat", "webclient_", "webclient_spellbookHideLowerRanks", "",
  ]) {
    assert.equal(adapter.get(name), undefined, name);
    assert.equal(adapter.getDefault(name), undefined, name);
    assert.equal(adapter.set(name, "1"), false, name);
    assert.equal(adapter.range(name), undefined, name);
  }
  assert.deepEqual(writes, []);
});

test("the loot CVars are the native loot switches: autoLootDefault is «Автоподбор добычи» (auto loot), lootUnderMouse its own row", () => {
  const { adapter, writes, values } = fakeSettings();

  // InterfaceOptionsFrame.lua:322-323: both default to "0".
  assert.equal(adapter.getDefault("autoLootDefault"), "0");
  assert.equal(adapter.getDefault("lootUnderMouse"), "1", "Wow.exe's registered default (0x0051db1b), 5.37");
  assert.equal(adapter.get("lootundermouse"), "0");
  // LootFrame.lua:168 compares GetCVar("lootUnderMouse") with "1".
  assert.equal(adapter.set("lootUnderMouse", "1"), true);
  assert.equal(values().lootUnderMouse, true);
  assert.equal(adapter.get("lootUnderMouse"), "1");
  assert.equal(adapter.set("AUTOLOOTDEFAULT", 1), true);
  assert.equal(values().autoLoot, true, "the switch FrameXmlLootHost reads");
  assert.equal(adapter.get("autoLootDefault"), "1");
  assert.deepEqual(writes, [{ id: "lootUnderMouse", value: true }, { id: "autoLoot", value: true }]);
});

// DEC-A 3.11 (04.10, owner decision 4): assistAttack is the «Автоматическая помощь» (attack on assist) switch. Wow.exe registers
// it with "0" (FUN_00767fc0 "assistAttack", default string at 0x009e14a0, pointer 0x00bd0918) and AssistUnit
// (0x00525eb0) reads its integer at +0x30: GetCVar answers "0"/"1" over the setting the native key reads too.
test("DEC-A 3.11: assistAttack is a 0/1 CVar over the assistAttack setting, \"0\" by default", () => {
  const { adapter, writes, values } = fakeSettings();
  assert.equal(adapter.getDefault("assistAttack"), "0", "Wow.exe's default");
  assert.equal(adapter.get("ASSISTATTACK"), "0");
  assert.equal(adapter.set("assistAttack", "1"), true);
  assert.equal(values().assistAttack, true, "the switch native ASSISTTARGET reads (settingOn)");
  assert.equal(adapter.get("assistAttack"), "1");
  assert.equal(adapter.set("assistattack", 0), true);
  assert.equal(values().assistAttack, false);
  assert.deepEqual(writes, [{ id: "assistAttack", value: true }, { id: "assistAttack", value: false }]);
  assert.equal(FRAME_XML_WEBCLIENT_CVARS.some((row) => row.setting === "assistAttack"), false, "a stock CVar, not a webclient_ one");
});

test("5.05 (11.11): autoDismount / autoDismountFlying keep Wow.exe's defaults (0x0051da52 \"1\", 0x0051da77 \"0\") and round-trip", () => {
  const { adapter, values } = fakeSettings();
  assert.equal(adapter.get("autoDismount"), "1");
  assert.equal(adapter.get("autoDismountFlying"), "0");
  assert.equal(adapter.getDefault("autoDismount"), "1");
  assert.equal(adapter.getDefault("autoDismountFlying"), "0");
  assert.equal(adapter.set("autoDismountFlying", "1"), true);
  assert.equal(values().autoDismountFlying, true, "the stock checkbox reaches the setting EnterWorld hands the world client");
  assert.equal(adapter.set("autodismount", 0), true);
  assert.equal(values().autoDismount, false);
});
