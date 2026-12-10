/**
 * Every CVar Wow.exe 12340 registers, as facts about the original (5.37): the registering function, the name,
 * the flags and the default. The flags that matter here are 0x10 (kept in account-data slot 0, the account's
 * config) and 0x20 (slot 1, the character's): 0x00512890 → 0x007670e0 → 0x00767030 writes a registered CVar
 * whose `flags & 0x30` is the slot's mask and whose value is not its default (0x00766640, `SET %s "%s"\n`).
 *
 * How it was produced (15.11): `.runtime/ghidra-scripts/CallArgs.java` over every call of the registration
 * function 0x00767fc0 (name, help, flags, default, callback, category, …), its constant arguments read through
 * the decompiler's p-code — 443 call sites in 43 functions, 436 rows. Kept: the registering function, the name, the flags
 * and the default string (null where the default is computed or not a string). Left out: the help texts, and
 * the calls whose name is built at run time (0x006b9970's `synchronize…`; 0x0050fea0, Lua's RegisterCVar; and the
 * console `SET` of an unknown name, 0x007681f0). `cameraSmoothStyle` and `cameraSmoothTrackingStyle` take
 * their default through the pointer at 0x00ad1c2c, read by hand: `"4"` at 0x00a00b78.
 *
 * 15.11 (cvar7, dumps .runtime/re-2026-11-15/cvar7): a byte scan of every `call 0x00767fc0` (CallScan.java) found 446
 * sites — the 443 above and three in a function Ghidra had not analysed (0x004047e0: textureFilteringMode, UIFaster,
 * textureCacheSize, added below). The defaults read through a pointer were filled by hand: cameraView "2" (0x00ad1b90),
 * cameraViewBlendStyle "1" (0x00ad1b8c), and cameraSavedDistance/Pitch view 2's "5.55"/"10.0" (0x00ad1ba8 indexed by
 * atoi of cameraView's default). 0x005fd910's four loops of run-time names are generated (`cameraLoopRows`) from the
 * name pieces and default strings it reads — the same tables game/CameraCVars.ts holds, compared name by name with the
 * image's bytes (0x00ad1b54…0x00ad204c, all 274 equal).
 *
 * DOM-free data.
 */

import {
  CAMERA_FOLLOW_STATES, CAMERA_SMOOTH_STYLES, CAMERA_TERRAIN_TILT_FIELDS, CAMERA_TERRAIN_TILT_STATES, CAMERA_VIEW_AXES,
  CAMERA_VIEW_SUFFIXES, cameraCVarDefinition, cameraSmoothCVar, cameraSmoothViewDataCVar, cameraTerrainTiltCVar,
  cameraViewCVar,
} from "../../game/CameraCVars.js";

/** [registering function, name, flags (null: computed), default (null: computed or none)]. */
const ROWS: readonly (readonly [number, string, number | null, string | null])[] = [  [0x006ec2c0, "SplineOpt", 0x1, "1"],
  [0x00401b60, "accountName", 0x40, ""],
  [0x00401b60, "accountList", 0x0, ""],
  [0x00401b60, "g_accountUsesToken", 0x0, "0"],
  [0x00401b60, "movie", 0x0, "1"],
  [0x00401b60, "expansionMovie", 0x0, "1"],
  [0x00401b60, "movieSubtitle", 0x0, "0"],
  [0x00401b60, "checkAddonVersion", 0x0, "1"],
  [0x00401b60, "mouseSpeed", 0x0, null],
  [0x00401b60, "Errors", 0x0, "0"],
  [0x00401b60, "ShowErrors", 0x0, "1"],
  [0x00401b60, "ErrorLevelMin", 0x0, "2"],
  [0x00401b60, "ErrorLevelMax", 0x0, "3"],
  [0x00401b60, "ErrorFilter", 0x0, "all"],
  [0x00401b60, "DesktopGamma", 0x0, "0"],
  [0x00401b60, "Gamma", 0x0, "1.0"],
  [0x00401b60, "lastCharacterIndex", 0x0, "0"],
  [0x00401b60, "readTOS", 0x0, "0"],
  [0x00401b60, "readEULA", 0x0, "0"],
  [0x00401b60, "readTerminationWithoutNotice", 0x0, "0"],
  [0x00401b60, "readScanning", 0x0, "0"],
  [0x00401b60, "readContest", 0x0, "0"],
  [0x00401b60, "screenshotFormat", 0x1, "jpeg"],
  [0x00401b60, "screenshotQuality", 0x1, "3"],
  [0x00401b60, "showToolsUI", 0x0, "-1"],
  [0x00401b60, "converted", 0x0, "0"],
  [0x00401b60, "accounttype", 0x0, ""],
  [0x00401ff0, "componentTextureLevel", 0x1, "8"],
  [0x00401ff0, "componentThread", 0x1, "1"],
  [0x00401ff0, "componentCompress", 0x1, "1"],
  [0x007f2790, "SkyCloudLOD", 0x0, "0"],
  [0x0052a980, "taintLog", 0x0, "0"],
  [0x0052a980, "scriptProfile", 0x0, "0"],
  [0x0051d9b0, "deselectOnClick", 0x10, "1"],
  [0x0051d9b0, "autoInteract", 0x10, null],
  [0x0051d9b0, "autoStand", 0x10, "1"],
  [0x0051d9b0, "autoDismount", 0x10, "1"],
  [0x0051d9b0, "autoDismountFlying", 0x10, "0"],
  [0x0051d9b0, "autoUnshift", 0x10, "1"],
  [0x0051d9b0, "autoClearAFK", 0x10, "1"],
  [0x0051d9b0, "blockTrades", 0x20, "0"],
  [0x0051d9b0, "lootUnderMouse", 0x10, "1"],
  [0x0051d9b0, "autoLootDefault", 0x10, "0"],
  [0x0051d9b0, "alwaysCompareItems", 0x10, "0"],
  [0x0051d9b0, "equipmentManager", 0x20, "0"],
  [0x0051d9b0, "assistAttack", 0x20, "0"],
  [0x0051d9b0, "autoRangedCombat", 0x10, "1"],
  [0x0051d9b0, "autoSelfCast", 0x20, "1"],
  [0x0051d9b0, "stopAutoAttackOnTargetChange", 0x20, "0"],
  [0x0051d9b0, "showTargetOfTarget", 0x10, "0"],
  [0x0051d9b0, "targetOfTargetMode", 0x10, "5"],
  [0x0051d9b0, "showTargetCastbar", 0x10, "1"],
  [0x0051d9b0, "showVKeyCastbar", 0x10, "1"],
  [0x0051d9b0, "rotateMinimap", 0x10, "0"],
  [0x0051d9b0, "minimapZoom", 0x20, "3"],
  [0x0051d9b0, "minimapInsideZoom", 0x20, "3"],
  [0x0051d9b0, "minimapPortalMax", 0x20, "99"],
  [0x0051d9b0, "scriptErrors", 0x10, "0"],
  [0x0051d9b0, "screenEdgeFlash", 0x10, "1"],
  [0x0051d9b0, "showLootSpam", 0x10, "1"],
  [0x0051d9b0, "displayFreeBagSlots", 0x10, "0"],
  [0x0051d9b0, "displayWorldPVPObjectives", 0x10, "1"],
  [0x0051d9b0, "showClock", 0x10, "1"],
  [0x0051d9b0, "colorblindMode", 0x10, "0"],
  [0x0051d9b0, "questFadingDisable", 0x10, "1"],
  [0x0051d9b0, "autoQuestWatch", 0x10, "1"],
  [0x0051d9b0, "autoQuestProgress", 0x10, "1"],
  [0x0051d9b0, "showQuestTrackingTooltips", 0x20, "1"],
  [0x0051d9b0, "mapQuestDifficulty", 0x20, "0"],
  [0x0051d9b0, "questLogCollapseFilter", 0x20, "0"],
  [0x0051d9b0, "advancedWatchFrame", 0x10, "0"],
  [0x0051d9b0, "watchFrameIgnoreCursor", 0x10, "0"],
  [0x0051d9b0, "watchFrameBaseAlpha", 0x10, "0"],
  [0x0051d9b0, "watchFrameState", 0x10, "0"],
  [0x0051d9b0, "showQuestObjectivesOnMap", 0x20, "1"],
  [0x0051d9b0, "trackedQuests", 0x120, ""],
  [0x0051d9b0, "trackedAchievements", 0x120, ""],
  [0x0051d9b0, "flaggedTutorials", 0x110, ""],
  [0x0051d9b0, "advancedWorldMap", 0x20, "0"],
  [0x0051d9b0, "worldMapOpacity", 0x20, "0"],
  [0x0051d9b0, "watchFrameWidth", 0x0, "0"],
  [0x0051d9b0, "trackerSorting", 0x20, "0"],
  [0x0051d9b0, "trackerFilter", 0x20, "7"],
  [0x0051d9b0, "profanityFilter", 0x10, "1"],
  [0x0051d9b0, "spamFilter", 0x10, "1"],
  [0x0051d9b0, "chatBubbles", 0x10, "1"],
  [0x0051d9b0, "chatBubblesParty", 0x10, "1"],
  [0x0051d9b0, "removeChatDelay", 0x10, "0"],
  [0x0051d9b0, "guildShowOffline", 0x10, "1"],
  [0x0051d9b0, "guildMemberNotify", 0x10, "0"],
  [0x0051d9b0, "guildRecruitmentChannel", 0x10, "1"],
  [0x0051d9b0, "lfgAutoFill", 0x10, "0"],
  [0x0051d9b0, "lfgAutoJoin", 0x10, "0"],
  [0x0051d9b0, "friendsViewButtons", 0x20, "0"],
  [0x0051d9b0, "friendsSmallView", 0x20, "0"],
  [0x0051d9b0, "chatStyle", 0x10, "im"],
  [0x0051d9b0, "wholeChatWindowClickable", 0x10, "1"],
  [0x0051d9b0, "conversationMode", 0x10, "popout"],
  [0x0051d9b0, "showTimestamps", 0x10, "none"],
  [0x0051d9b0, "chatMouseScroll", 0x10, "1"],
  [0x0051d9b0, "lockActionBars", 0x10, "1"],
  [0x0051d9b0, "alwaysShowActionBars", 0x10, "0"],
  [0x0051d9b0, "secureAbilityToggle", 0x10, "1"],
  [0x0051d9b0, "CombatDamage", 0x10, "1"],
  [0x0051d9b0, "CombatLogPeriodicSpells", 0x10, "1"],
  [0x0051d9b0, "PetMeleeDamage", 0x10, "1"],
  [0x0051d9b0, "PetSpellDamage", 0x10, "1"],
  [0x0051d9b0, "CombatHealing", 0x10, "1"],
  [0x0051d9b0, "enableCombatText", 0x10, "1"],
  [0x0051d9b0, "combatTextFloatMode", 0x10, "1"],
  [0x0051d9b0, "fctCombatState", 0x10, "0"],
  [0x0051d9b0, "fctDodgeParryMiss", 0x10, "0"],
  [0x0051d9b0, "fctDamageReduction", 0x10, "0"],
  [0x0051d9b0, "fctRepChanges", 0x10, "0"],
  [0x0051d9b0, "fctReactives", 0x10, "0"],
  [0x0051d9b0, "fctFriendlyHealers", 0x10, "0"],
  [0x0051d9b0, "fctComboPoints", 0x10, "0"],
  [0x0051d9b0, "fctLowManaHealth", 0x10, "1"],
  [0x0051d9b0, "fctEnergyGains", 0x10, "0"],
  [0x0051d9b0, "fctPeriodicEnergyGains", 0x10, "0"],
  [0x0051d9b0, "fctHonorGains", 0x10, "0"],
  [0x0051d9b0, "fctAuras", 0x10, "0"],
  [0x0051d9b0, "fctAllSpellMechanics", 0x10, "0"],
  [0x0051d9b0, "fctSpellMechanics", 0x10, "0"],
  [0x0051d9b0, "fctSpellMechanicsOther", 0x10, "0"],
  [0x0051d9b0, "xpBarText", 0x10, "0"],
  [0x0051d9b0, "playerStatusText", 0x10, "0"],
  [0x0051d9b0, "petStatusText", 0x10, "0"],
  [0x0051d9b0, "partyStatusText", 0x10, "0"],
  [0x0051d9b0, "targetStatusText", 0x10, "0"],
  [0x0051d9b0, "statusTextPercentage", 0x10, "0"],
  [0x0051d9b0, "showPartyBackground", 0x10, "0"],
  [0x0051d9b0, "partyBackgroundOpacity", 0x10, "0.5"],
  [0x0051d9b0, "hidePartyInRaid", 0x10, "0"],
  [0x0051d9b0, "showPartyPets", 0x20, "1"],
  [0x0051d9b0, "showRaidRange", 0x20, "0"],
  [0x0051d9b0, "showArenaEnemyFrames", 0x20, "1"],
  [0x0051d9b0, "showArenaEnemyCastbar", 0x20, "1"],
  [0x0051d9b0, "showArenaEnemyPets", 0x20, "1"],
  [0x0051d9b0, "fullSizeFocusFrame", 0x20, "0"],
  [0x0051d9b0, "buffDurations", 0x10, "1"],
  [0x0051d9b0, "showDispelDebuffs", 0x20, "0"],
  [0x0051d9b0, "showCastableBuffs", 0x20, "0"],
  [0x0051d9b0, "consolidateBuffs", 0x20, "0"],
  [0x0051d9b0, "showCastableDebuffs", 0x20, "0"],
  [0x0051d9b0, "showToastOnline", 0x10, "1"],
  [0x0051d9b0, "showToastOffline", 0x10, "1"],
  [0x0051d9b0, "showToastBroadcast", 0x10, "1"],
  [0x0051d9b0, "showToastFriendRequest", 0x10, "1"],
  [0x0051d9b0, "showToastConversation", 0x10, "1"],
  [0x0051d9b0, "showToastWindow", 0x10, "1"],
  [0x0051d9b0, "toastDuration", 0x10, "4"],
  [0x0051d9b0, "showNewbieTips", 0x10, "1"],
  [0x0051d9b0, "UberTooltips", 0x10, "1"],
  [0x0051d9b0, "showItemLevel", 0x10, "0"],
  [0x0051d9b0, "showTutorials", 0x10, "1"],
  [0x0051d9b0, "calendarShowWeeklyHolidays", 0x20, "1"],
  [0x0051d9b0, "calendarShowDarkmoon", 0x20, "1"],
  [0x0051d9b0, "calendarShowBattlegrounds", 0x20, "0"],
  [0x0051d9b0, "calendarShowLockouts", 0x20, "1"],
  [0x0051d9b0, "calendarShowResets", 0x20, "0"],
  [0x0051d9b0, "nameplateShowEnemies", 0x20, "0"],
  [0x0051d9b0, "nameplateShowEnemyPets", 0x20, "1"],
  [0x0051d9b0, "nameplateShowEnemyGuardians", 0x20, "1"],
  [0x0051d9b0, "nameplateShowEnemyTotems", 0x20, "1"],
  [0x0051d9b0, "nameplateShowFriends", 0x20, "0"],
  [0x0051d9b0, "nameplateShowFriendlyPets", 0x20, "1"],
  [0x0051d9b0, "nameplateShowFriendlyGuardians", 0x20, "1"],
  [0x0051d9b0, "nameplateShowFriendlyTotems", 0x20, "1"],
  [0x0051d9b0, "nameplateAllowOverlap", 0x20, "1"],
  [0x0051d9b0, "unitHighlights", 0x10, "1"],
  [0x0051d9b0, "enablePVPNotifyAFK", 0x10, "1"],
  // sprintf("%d", 3) into a local before the call (0x0051d9b0; re-2026-11-07/318/reg.c:315): a constant.
  [0x0051d9b0, "serviceTypeFilter", 0x10, "3"],
  [0x0051d9b0, "autojoinPartyVoice", 0x10, "1"],
  [0x0051d9b0, "autojoinBGVoice", 0x10, "0"],
  [0x0051d9b0, "PushToTalkSound", 0x10, "0"],
  [0x0051d9b0, "combatLogOn", 0x20, "1"],
  [0x0051d9b0, "showKeyring", 0x20, "0"],
  [0x0051d9b0, "showBattlefieldMinimap", 0x20, "0"],
  [0x0051d9b0, "playerStatLeftDropdown", 0x20, ""],
  [0x0051d9b0, "playerStatRightDropdown", 0x20, ""],
  [0x0051d9b0, "talentFrameShown", 0x10, "0"],
  [0x0051d9b0, "auctionDisplayOnCharacter", 0x10, "0"],
  [0x0051d9b0, "addFriendInfoShown", 0x10, "0"],
  [0x0051d9b0, "pendingInviteInfoShown", 0x10, "0"],
  [0x0051d9b0, "timeMgrUseMilitaryTime", 0x10, null],
  [0x0051d9b0, "timeMgrUseLocalTime", 0x10, "0"],
  [0x0051d9b0, "timeMgrAlarmTime", 0x10, "0"],
  [0x0051d9b0, "timeMgrAlarmMessage", 0x10, ""],
  [0x0051d9b0, "timeMgrAlarmEnabled", 0x10, "0"],
  [0x0051d9b0, "combatLogRetentionTime", 0x10, "300"],
  [0x0051d9b0, "currencyTokensUnused1", 0x20, "0"],
  [0x0051d9b0, "currencyTokensUnused2", 0x20, "0"],
  [0x0051d9b0, "currencyTokensBackpack1", 0x20, "0"],
  [0x0051d9b0, "currencyTokensBackpack2", 0x20, "0"],
  [0x0051d9b0, "showTokenFrame", 0x20, "0"],
  [0x0051d9b0, "showTokenFrameHonor", 0x20, "0"],
  [0x0051d9b0, "predictedHealth", 0x10, "1"],
  [0x0051d9b0, "predictedPower", 0x10, "1"],
  [0x0051d9b0, "threatWarning", 0x20, "3"],
  [0x0051d9b0, "threatWorldText", 0x10, "1"],
  [0x0051d9b0, "threatShowNumeric", 0x10, "0"],
  [0x0051d9b0, "threatPlaySounds", 0x10, "1"],
  [0x0051d9b0, "ShowAllSpellRanks", 0x10, "1"],
  [0x0051d9b0, "ShowClassColorInNameplate", 0x20, "0"],
  [0x0051d9b0, "previewTalents", 0x20, "0"],
  [0x0051d9b0, "lfgSelectedRoles", 0x120, "0"],
  [0x0051d9b0, "lfdCollapsedHeaders", 0x120, ""],
  [0x0051d9b0, "lfdSelectedDungeons", 0x120, ""],
  [0x0051d9b0, "lastTalkedToGM", 0x10, ""],
  [0x0051d9b0, "autoCompleteResortNamesOnRecency", 0x10, "1"],
  [0x0051d9b0, "autoCompleteWhenEditingFromCenter", 0x10, "1"],
  [0x0051d9b0, "autoCompleteUseContext", 0x10, "1"],
  [0x0051d9b0, "colorChatNamesByClass", 0x10, "0"],
  [0x0051d9b0, "autoFilledMultiCastSlots", 0x20, "0"],
  [0x0051d9b0, "minimapTrackedInfo", 0x20, ""],
  [0x0051d9b0, "questPOI", 0x20, "1"],
  [0x0051d9b0, "miniWorldMap", 0x20, "0"],
  [0x0051d9b0, "dontShowEquipmentSetsOnItems", 0x10, "0"],
  [0x005238a0, "uiScale", 0x0, "1.0"],
  [0x005238a0, "useUiScale", 0x0, "0"],
  [0x005e71a0, "POIShiftComplete", 0x0, "0.6"],
  [0x005fd910, "cameraSavedDistance", 0x20, "5.55"],
  [0x005fd910, "cameraSavedVehicleDistance", 0x20, "-1.0"],
  [0x005fd910, "cameraSavedPitch", 0x20, "10.0"],
  [0x005fd910, "mouseInvertYaw", 0x10, "0"],
  [0x005fd910, "mouseInvertPitch", 0x10, "0"],
  [0x005fd910, "cameraBobbing", 0x0, "0"],
  [0x005fd910, "cameraDistanceMoveSpeed", 0x10, "8.33"],
  [0x005fd910, "cameraPitchMoveSpeed", 0x10, "90"],
  [0x005fd910, "cameraYawMoveSpeed", 0x10, "180"],
  [0x005fd910, "cameraBobbingSmoothSpeed", 0x10, "0.8"],
  [0x005fd910, "cameraFoVSmoothSpeed", 0x10, "0.5"],
  [0x005fd910, "cameraDistanceSmoothSpeed", 0x10, "8.33"],
  [0x005fd910, "cameraGroundSmoothSpeed", 0x10, "7.5"],
  [0x005fd910, "cameraHeightSmoothSpeed", 0x10, "1.2"],
  [0x005fd910, "cameraPitchSmoothSpeed", 0x10, "45"],
  [0x005fd910, "cameraTargetSmoothSpeed", 0x10, "90"],
  [0x005fd910, "cameraYawSmoothSpeed", 0x10, "180"],
  [0x005fd910, "cameraFlyingMountHeightSmoothSpeed", 0x10, "2.0"],
  [0x005fd910, "cameraViewBlendStyle", 0x10, "1"],
  [0x005fd910, "cameraView", 0x10, "2"],
  [0x005fd910, "camerasmooth", 0x10, "1"],
  [0x005fd910, "cameraSmoothPitch", 0x10, "1"],
  [0x005fd910, "cameraSmoothYaw", 0x10, "1"],
  [0x005fd910, "cameraSmoothStyle", 0x10, "4"],
  [0x005fd910, "cameraSmoothTrackingStyle", 0x10, "4"],
  [0x005fd910, "cameraCustomViewSmoothing", 0x10, "0"],
  [0x005fd910, "cameraTerrainTilt", 0x10, "0"],
  [0x005fd910, "cameraTerrainTiltTimeMin", 0x10, "3.0"],
  [0x005fd910, "cameraTerrainTiltTimeMax", 0x10, "10.0"],
  [0x005fd910, "cameraWaterCollision", 0x10, "1"],
  [0x005fd910, "cameraHeightIgnoreStandState", 0x10, "0"],
  [0x005fd910, "cameraPivot", 0x10, "1"],
  [0x005fd910, "cameraPivotDXMax", 0x10, "0.05"],
  [0x005fd910, "cameraPivotDYMin", 0x10, "0.00"],
  [0x005fd910, "cameraDive", 0x10, "1"],
  [0x005fd910, "cameraSurfacePitch", 0x10, "0.0"],
  [0x005fd910, "cameraSubmergePitch", 0x10, "18.0"],
  [0x005fd910, "cameraSurfaceFinalPitch", 0x10, "5.0"],
  [0x005fd910, "cameraSubmergeFinalPitch", 0x10, "5.0"],
  [0x005fd910, "cameraDistanceMax", 0x10, "15.0"],
  [0x005fd910, "cameraDistanceMaxFactor", 0x10, "1.0"],
  [0x005fd910, "cameraPitchSmoothMin", 0x10, "0.0"],
  [0x005fd910, "cameraPitchSmoothMax", 0x10, "30.0"],
  [0x005fd910, "cameraYawSmoothMin", 0x10, "0.0"],
  [0x005fd910, "cameraYawSmoothMax", 0x10, "0.0"],
  [0x005fd910, "cameraSmoothTimeMin", 0x10, "0.1"],
  [0x005fd910, "cameraSmoothTimeMax", 0x10, "2.0"],
  [0x006b0dc0, "realmName", 0x0, ""],
  [0x00715330, "showfootprintparticles", 0x1, "1"],
  [0x00715330, "pathDistTol", 0x0, "1"],
  [0x007460c0, "ObjectSelectionCircle", 0x0, "1"],
  [0x00747860, "FootstepSounds", 0x0, "1"],
  [0x007e6150, "UnitNameOwn", 0x10, "0"],
  [0x007e6150, "UnitNameNPC", 0x10, "0"],
  [0x007e6150, "UnitNamePlayerGuild", 0x10, "1"],
  [0x007e6150, "UnitNamePlayerPVPTitle", 0x10, "1"],
  [0x007e6150, "UnitNameEnemyPlayerName", 0x10, "1"],
  [0x007e6150, "UnitNameEnemyPetName", 0x10, "1"],
  [0x007e6150, "UnitNameEnemyGuardianName", 0x10, "0"],
  [0x007e6150, "UnitNameEnemyTotemName", 0x10, "0"],
  [0x007e6150, "UnitNameFriendlyPlayerName", 0x10, "1"],
  [0x007e6150, "UnitNameFriendlyPetName", 0x10, "1"],
  [0x007e6150, "UnitNameFriendlyGuardianName", 0x10, "0"],
  [0x007e6150, "UnitNameFriendlyTotemName", 0x10, "0"],
  [0x007e6150, "UnitNameNonCombatCreatureName", 0x10, "0"],
  [0x007f3a10, "violenceLevel", 0x10, null],
  [0x006b0bf0, "decorateAccountName", 0x0, "0"],
  [0x006b0bf0, "realmListbn", 0x0, ""],
  [0x006b0bf0, "portal", 0x0, ""],
  [0x006b0bf0, "serverAlert", 0x0, "SERVER_ALERT_URL"],
  [0x006b0bf0, "realmList", 0x0, "us.logon.worldofwarcraft.com:3724"],
  [0x004067f0, "dbCompress", 0x0, "-1"],
  [0x004067f0, "locale", 0x0, "****"],
  [0x004067f0, "useEnglishAudio", 0x0, "0"],
  [0x004067f0, "processAffinityMask", 0x2, "0"],
  [0x004067f0, "timingTestError", 0x6, "0"],
  [0x004067f0, "timingMethod", 0x2, "0"],
  [0x0076ab80, "hwDetect", 0x1, "1"],
  [0x00769c90, "gxStereoConvergence", 0x1, "1"],
  [0x00769c90, "gxStereoSeparation", 0x1, "25"],
  [0x0076a630, "widescreen", 0x0, "1"],
  [0x0076a630, "gxWindow", 0x3, null],
  [0x0076a630, "gxMaximize", 0x3, null],
  [0x0076a630, "gxColorBits", 0x3, null],
  [0x0076a630, "gxDepthBits", 0x3, null],
  [0x0076a630, "gxResolution", 0x3, null],
  [0x0076a630, "gxRefresh", 0x3, "75"],
  [0x0076a630, "gxTripleBuffer", 0x3, "0"],
  [0x0076a630, "gxApi", 0x3, null],
  [0x0076a630, "gxVSync", 0x3, "1"],
  [0x0076a630, "gxAspect", 0x3, "1"],
  [0x0076a630, "gxCursor", 0x3, "1"],
  [0x0076a630, "gxMultisample", 0x3, null],
  [0x0076a630, "gxMultisampleQuality", 0x3, "0.0"],
  [0x0076a630, "gxFixLag", 0x3, null],
  [0x0076a630, "gxStereoEnabled", 0x1, "0"],
  [0x0076a630, "gxOverride", 0x1, ""],
  [0x0076a630, "maxFPS", 0x1, "200"],
  [0x0076a630, "maxFPSBk", 0x1, "30"],
  [0x0076a630, "videoOptionsVersion", 0x3, "0"],
  [0x0076a630, "windowResizeLock", 0x1, "0"],
  [0x0076a630, "fixedFunction", 0x3, "0"],
  [0x006b2cf0, "realmName", 0x0, ""],
  [0x004d1050, "StartTalkingDelay", 0x0, "0.0"],
  [0x004d1050, "StartTalkingTime", 0x0, "1.0"],
  [0x004d1050, "StopTalkingDelay", 0x0, "0.0"],
  [0x004d1050, "StopTalkingTime", 0x0, "2.0"],
  [0x004d1050, "OutboundChatVolume", 0x0, "1.0"],
  [0x004d1050, "InboundChatVolume", 0x0, "1.0"],
  [0x004d1050, "VoiceChatMode", 0x0, "0"],
  [0x004d1050, "VoiceActivationSensitivity", 0x0, "0.4"],
  [0x004d1050, "EnableMicrophone", 0x0, "1"],
  [0x004d1050, "EnableVoiceChat", 0x0, "0"],
  [0x004d1050, "VoiceChatSelfMute", 0x0, "0"],
  [0x004d1050, "PushToTalkButton", 0x0, "`"],
  [0x004d1050, "Sound_OutputQuality", 0x0, "1"],
  [0x004d1050, "Sound_NumChannels", 0x0, "32"],
  [0x004d1050, "Sound_EnableReverb", 0x0, "0"],
  [0x004d1050, "Sound_EnableSoftwareHRTF", 0x0, "0"],
  [0x004d1050, "Sound_VoiceChatInputDriverIndex", 0x0, "0"],
  [0x004d1050, "Sound_VoiceChatInputDriverName", 0x0, "Primary Sound Capture Driver"],
  [0x004d1050, "Sound_VoiceChatOutputDriverIndex", 0x0, "0"],
  [0x004d1050, "Sound_VoiceChatOutputDriverName", 0x0, "Primary Sound Driver"],
  [0x004d1050, "Sound_OutputDriverIndex", 0x0, "0"],
  [0x004d1050, "Sound_OutputDriverName", 0x0, "Primary Sound Driver"],
  [0x004d1050, "Sound_DSPBufferSize", 0x0, "0"],
  [0x004d1050, "Sound_EnableHardware", 0x0, "0"],
  [0x004d1050, "Sound_EnableMode2", 0x0, "0"],
  [0x004d1050, "Sound_EnableMixMode2", 0x0, "0"],
  [0x004d1600, "ChatMusicVolume", 0x0, "0.3"],
  [0x004d1600, "ChatSoundVolume", 0x0, "0.4"],
  [0x004d1600, "ChatAmbienceVolume", 0x0, "0.3"],
  [0x004d1600, "Sound_EnableSFX", 0x0, "1"],
  [0x004d1600, "Sound_EnableAmbience", 0x0, "1"],
  [0x004d1600, "Sound_EnableErrorSpeech", 0x0, "1"],
  [0x004d1600, "Sound_EnableMusic", 0x0, "1"],
  [0x004d1600, "Sound_EnableAllSound", 0x0, "1"],
  [0x004d1600, "Sound_MasterVolume", 0x0, "1.0"],
  [0x004d1600, "Sound_SFXVolume", 0x0, "1.0"],
  [0x004d1600, "Sound_MusicVolume", 0x0, "0.4"],
  [0x004d1600, "Sound_AmbienceVolume", 0x0, "0.6"],
  [0x004d1600, "Sound_ListenerAtCharacter", 0x0, "1"],
  [0x004d1600, "Sound_EnableEmoteSounds", 0x0, "1"],
  [0x004d1600, "Sound_ZoneMusicNoDelay", 0x0, "0"],
  [0x004d1600, "Sound_EnableArmorFoleySoundForSelf", 0x0, "1"],
  [0x004d1600, "Sound_EnableArmorFoleySoundForOthers", 0x0, "1"],
  [0x004d1600, "Sound_EnableDSPEffects", 0x0, null],
  [0x004d1600, "Sound_EnablePetSounds", 0x0, "1"],
  [0x004d1600, "Sound_EnableSoundWhenGameIsInBG", 0x0, "0"],
  [0x004d1600, "Sound_ChaosMode", 0x0, "0"],
  [0x004d1600, "Sound_MaxCacheSizeInBytes", 0x0, "16777216"],
  [0x004d1600, "Sound_MaxCacheableSizeInBytes", 0x0, "1048576"],
  [0x00877440, "SoundMemoryCache", 0x2, "4"],
  [0x004d9bd0, "gameTip", 0x0, "0"],
  [0x004d9bd0, "showGameTips", 0x0, "1"],
  [0x007e2250, "forceEnglishNames", 0x0, "0"],
  [0x006b9900, "synchronizeSettings", 0x0, "1"],
  [0x007ea260, "ffxDeath", 0x1, null],
  [0x007ea470, "ffxNetherWorld", 0x1, "1"],
  [0x007ea5f0, "ffxSpecial", 0x1, null],
  [0x008bfe80, "ffxGlow", 0x1, null],
  [0x008c12f0, "ffx", 0x1, "1"],
  [0x008c12f0, "ffxRectangle", 0x1, "1"],
  [0x00787780, "weatherDensity", 0x0, "2"],
  [0x00787780, "useWeatherShaders", 0x0, "1"],
  [0x007bd3a0, "shadowCull", 0x0, "1"],
  [0x007bd3a0, "shadowScissor", 0x0, "1"],
  [0x007bd3a0, "shadowInstancing", 0x0, "1"],
  [0x007e4a40, "shadowLOD", 0x1, "1"],
  [0x004026b0, "asyncThreadSleep", 0x1, "0"],
  [0x004026b0, "asyncHandlerTimeout", 0x1, "100"],
  [0x00402760, "M2UseZFill", 0x0, "1"],
  [0x00402760, "M2UseClipPlanes", 0x0, "1"],
  [0x00402760, "M2UseThreads", 0x0, "1"],
  [0x00402760, "M2BatchDoodads", 0x0, "1"],
  [0x00402760, "M2BatchParticles", 0x0, "1"],
  [0x00402760, "M2ForceAdditiveParticleSort", 0x0, "0"],
  [0x00402760, "M2Faster", 0x0, "1"],
  [0x00402760, "M2FasterDebug", 0x0, "0"],
  [0x004d2a30, "heapAllocTracking", 0x0, "1"],
  [0x005fd2c0, "Joystick", 0x0, "0"],
  [0x005fd2c0, "CinematicJoystick", 0x0, "0"],
  [0x005fd2c0, "enableWowMouse", 0x1, "0"],
  [0x0078e400, "farClipOverride", 0x1, "0"],
  [0x0078e400, "lod", 0x1, "0"],
  [0x0078e400, "mapShadows", 0x1, "1"],
  [0x0078e400, "MaxLights", 0x1, "4"],
  [0x0078e400, "shadowLevel", 0x1, "1"],
  [0x0078e400, "texLodBias", 0x1, "0.0"],
  [0x0078e400, "farclip", 0x1, "350"],
  [0x0078e400, "nearclip", 0x1, "0.2"],
  [0x0078e400, "specular", 0x1, "0"],
  [0x0078e400, "mapObjLightLOD", 0x1, "0"],
  [0x0078e400, "particleDensity", 0x1, "1.0"],
  [0x0078e400, "waterLOD", 0x1, "0"],
  [0x0078e400, "baseMip", 0x1, "0"],
  [0x0078e400, "horizonFarclipScale", 0x1, "4.0"],
  [0x0078e400, "horizonNearclipScale", 0x1, "0.7"],
  [0x0078e400, "showfootprints", 0x1, "1"],
  [0x0078e400, "bspcache", 0x1, "1"],
  [0x0078e400, "footstepBias", 0x1, "0.125"],
  [0x0078e400, "occlusion", 0x1, "1"],
  [0x0078e400, "worldPoolUsage", 0x1, "Dynamic"],
  [0x0078e400, "terrainAlphaBitDepth", 0x1, "8"],
  [0x0078e400, "groundEffectDensity", 0x1, "16"],
  [0x0078e400, "groundEffectDist", 0x1, "70.0"],
  [0x0078e400, "objectFade", 0x1, "1"],
  [0x0078e400, "objectFadeZFill", 0x1, "0"],
  [0x0078e400, "environmentDetail", 0x1, "1.0"],
  [0x0078e400, "hwPCF", 0x1, "1"],
  [0x0078e400, "extShadowQuality", 0x1, "0"],
  [0x0078e400, "projectedTextures", 0x1, "0"],
  [0x0078e400, "gxTextureCacheSize", 0x1, "0"],
  [0x0078e400, "spellEffectLevel", 0x1, "9"],
  // 15.11 (cvar7): three calls in a function Ghidra never made one of (entry 0x004047e0), found by a byte scan of every
  // call to 0x00767fc0 (.runtime/ghidra-scripts/CallScan.java): the call sites 0x0040484f, 0x00404877, 0x004048a2.
  [0x004047e0, "textureFilteringMode", 0x1, "1"],
  [0x004047e0, "UIFaster", 0x0, "3"],
  [0x004047e0, "textureCacheSize", 0x1, "32"],
];

export interface WowCVarRegistration {
  readonly name: string;
  readonly flags: number | undefined;
  readonly defaultValue: string | undefined;
  /** The function that registers it (0x00767fc0's caller). */
  readonly registrar: number;
}

type Row = readonly [number, string, number | null, string | null];

/**
 * 0x005fd910's loops (15.11): "camera" + Distance|Pitch|Yaw + the eight view suffixes with flags 0x50 (0x10, the
 * account's config slot, and 0x40) after `cameraView`; then, after `cameraCustomViewSmoothing`, per style (Never…Smarter)
 * `cameraSmooth` + state + Delay|Factor, `cameraSmoothViewData` + axis + Delay|Factor and `cameraTerrainTilt` + state +
 * Absorb|Delay|Factor, flags 0x10. The defaults are game/CameraCVars.ts's, which are the image's strings.
 */
function cameraLoopRows(which: "views" | "smoothing"): Row[] {
  const rows: Row[] = [];
  const row = (name: string, flags: number): void => {
    rows.push([0x005fd910, name, flags, cameraCVarDefinition(name)?.defaultValue ?? null]);
  };
  if (which === "views") {
    for (let view = 0; view < CAMERA_VIEW_SUFFIXES.length; view += 1) {
      for (const axis of CAMERA_VIEW_AXES) row(cameraViewCVar(axis, view), 0x50);
    }
    return rows;
  }
  for (let style = 0; style < CAMERA_SMOOTH_STYLES.length; style += 1) {
    for (let state = 0; state < CAMERA_FOLLOW_STATES.length; state += 1) {
      row(cameraSmoothCVar(style, state, false), 0x10);
      row(cameraSmoothCVar(style, state, true), 0x10);
    }
    for (let axis = 0; axis < CAMERA_VIEW_AXES.length; axis += 1) {
      row(cameraSmoothViewDataCVar(style, axis, false), 0x10);
      row(cameraSmoothViewDataCVar(style, axis, true), 0x10);
    }
    for (let state = 0; state < CAMERA_TERRAIN_TILT_STATES.length; state += 1) {
      for (let field = 0; field < CAMERA_TERRAIN_TILT_FIELDS.length; field += 1) row(cameraTerrainTiltCVar(style, state, field), 0x10);
    }
  }
  return rows;
}

/** ROWS with 0x005fd910's generated rows in registration order. */
function allRows(): Row[] {
  const rows: Row[] = [];
  for (const entry of ROWS) {
    rows.push(entry);
    if (entry[0] === 0x005fd910 && entry[1] === "cameraView") rows.push(...cameraLoopRows("views"));
    if (entry[0] === 0x005fd910 && entry[1] === "cameraCustomViewSmoothing") rows.push(...cameraLoopRows("smoothing"));
  }
  return rows;
}

const BY_NAME = new Map<string, WowCVarRegistration>();
for (const [registrar, name, flags, defaultValue] of allRows()) {
  const key = name.toLowerCase();
  // A name registered twice (realmName) keeps its first registration.
  if (BY_NAME.has(key)) continue;
  BY_NAME.set(key, { name, flags: flags ?? undefined, defaultValue: defaultValue ?? undefined, registrar });
}

/**
 * 15.11 (cvar7, follow-up): the registrations whose default 0x00767fc0's caller computes at start-up, and the value
 * it computes on a typical machine (Windows, a shader-capable card, two or more processors, the system mouse speed
 * left at its middle step). A CVar of Wow.exe always has a value, a computed default included; these are what GetCVar
 * answers before anything is stored. `byLocale` is the value for the client locale where the computation depends on
 * it: 0x00405dd0 keeps the index of Wow.ini's Language+Country in 0x00ad2fe0 (enUS koKR frFR deDE zhCN zhTW esES esMX
 * ruRU) at 0x00c5de9c. Dumps: .runtime/re-2026-11-15/cvar7/computed.c, gx.c, sysfns.c, tables5–7.txt.
 * timeMgrUseMilitaryTime is not here: the neutral map answers it by locale already.
 */
export interface WowCVarComputedDefault {
  readonly name: string;
  readonly value: string;
  readonly byLocale?: Readonly<Record<string, string>>;
}

export const WOW_CVAR_COMPUTED_DEFAULTS: readonly WowCVarComputedDefault[] = Object.freeze([
  // 0x00401b60: sprintf("%1.1f", 0x00869630) — the system mouse speed (0x00d41548) times a constant: "1.0" at the
  // Windows default speed.
  { name: "mouseSpeed", value: "1.0" },
  // 0x0051d9b0: "1" when 0x00c5de9c == 1 (koKR), else "0".
  { name: "autoInteract", value: "0", byLocale: { koKR: "1" } },
  // 0x007f3a10: "%d" of the table 0x00af4e14 by that index: 1 for koKR and zhCN, 2 for the others.
  { name: "violenceLevel", value: "2", byLocale: { koKR: "1", zhCN: "1" } },
  // 0x0076a630: "1" when 0x00c5de9c == 4 (zhCN), else "0" — full screen and not maximised.
  { name: "gxWindow", value: "0", byLocale: { zhCN: "1" } },
  { name: "gxMaximize", value: "0", byLocale: { zhCN: "1" } },
  // 0x0076a630: the detected formats through the table 0x00ad87c4 ("16", "24", "24", "30", "16", "24", "24", "32"):
  // a 32-bit desktop's X8R8G8B8 and the D24S8 depth buffer are "24" each.
  { name: "gxColorBits", value: "24" },
  { name: "gxDepthBits", value: "24" },
  // 0x0076a630: "%dx%d" of the desktop mode; a typical one.
  { name: "gxResolution", value: "1920x1080" },
  // 0x0076a630: the table 0x00ad87e4 (OpenGL, D3D9, D3D9Ex, D3D10, D3D11) by 0x008c8de0's choice; D3D9 on Windows.
  { name: "gxApi", value: "D3D9" },
  // 0x0076a630: "%d" of the detected multisample (+0x54) and fix-lag (+0x50) fields; one sample, and the lag fix on
  // (the detection's fields were not read further: these are the common values).
  { name: "gxMultisample", value: "1" },
  { name: "gxFixLag", value: "1" },
  // 0x004d1600: "1" when GetSystemInfo's processor count (0x0086b240) is 2 or more.
  { name: "Sound_EnableDSPEffects", value: "1" },
  // 0x007ea260, 0x007ea5f0, 0x008bfe80: "1" when the effect's +0x18 byte says the card can draw it.
  { name: "ffxDeath", value: "1" },
  { name: "ffxSpecial", value: "1" },
  { name: "ffxGlow", value: "1" },
].map((row) => Object.freeze(row)));

/** Every registration by lower-cased name. */
export const WOW_CVAR_REGISTRY: ReadonlyMap<string, WowCVarRegistration> = BY_NAME;

/** A CVar's registration (any case of the name), or undefined. */
export function wowCVar(name: string): WowCVarRegistration | undefined {
  return BY_NAME.get(name.toLowerCase());
}

const COMPUTED_BY_NAME = new Map(WOW_CVAR_COMPUTED_DEFAULTS.map((row) => [row.name.toLowerCase(), row]));

/**
 * What a CVar of Wow.exe is before anything is stored (any case of the name): its registered default, else the value
 * its computed default has on a typical machine for `locale`; undefined for a name Wow.exe does not register.
 */
export function wowCVarStartValue(name: string, locale?: string): string | undefined {
  const registered = wowCVar(name)?.defaultValue;
  if (registered !== undefined) return registered;
  const computed = COMPUTED_BY_NAME.get(name.toLowerCase());
  if (!computed) return undefined;
  return (locale !== undefined ? computed.byLocale?.[locale] : undefined) ?? computed.value;
}

/** The account-data config slot a CVar is kept in: 0 (flag 0x10), 1 (0x20), or undefined (Config.wtf, none). */
export function wowCVarSlot(name: string): 0 | 1 | undefined {
  const flags = wowCVar(name)?.flags;
  if (flags === undefined) return undefined;
  const mask = flags & 0x30;
  return mask === 0x10 ? 0 : mask === 0x20 ? 1 : undefined;
}