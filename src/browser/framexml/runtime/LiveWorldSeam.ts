import {
  ACTION_BUTTON_ITEM, ACTION_BUTTON_MACRO, ACTION_BUTTON_SPELL,
} from "../../../world/ActionBarProtocol.js";
import { onFollowChange } from "../../input/Follow.js";
import {
  isPlayerGhost, PLAYER_FLAGS_AFK, PLAYER_FLAGS_DND, PLAYER_FLAGS_IN_PVP, PLAYER_FLAGS_PVP_TIMER, PLAYER_FLAGS_RESTING,
  player as playerFields, readByte, readField, unit as unitField,
  UNIT_DYNFLAG_TAPPED, UNIT_DYNFLAG_TAPPED_BY_PLAYER,
} from "../../../world/Fields.js";
import { UPDATE_FIELDS } from "../../../generated/updateFields.js";
import { globalString } from "../../../generated/globalStrings.js";
import { FrameXmlRefundModel } from "../items/FrameXmlRefund.js";
import { frameXmlReputationBase } from "../character/FrameXmlReputationResolver.js";
import { armGiftWrap, cancelGiftWrap, giftWrapLocks, isWrappingPaper, wrapWithPendingPaper } from "../../game/GiftWrap.js";
import { REACTION_FRIENDLY, REACTION_HOSTILE, REACTION_NEUTRAL } from "../../../world/FactionRules.js";
import { isWorldObjectDead } from "../../../world/WorldState.js";
import type { WorldObjectState } from "../../../world/WorldState.js";
import { attackPower as characterAttackPower } from "../../../world/CharacterStatFields.js";
import type { WorldClient } from "../../../world/WorldClient.js";
import type { LevelUpInfo } from "../../../world/CharacterProgressProtocol.js";
import type { WorldStore } from "../../../world/WorldStore.js";
import { SELF } from "../../../world/WorldStore.js";
import {
  INVENTORY_SLOT_BAG_0,
  INVENTORY_SLOT_BAG_START,
  BANK_BAG_SLOTS,
  BANK_SLOT_BAG_START,
  BUYBACK_SLOT_START,
  BUYBACK_SLOTS,
  EQUIPMENT_SLOT_NAMES,
  INVENTORY_SLOT_ITEM_START,
  KEYRING_SLOTS,
  KEYRING_SLOT_START,
  entryOf,
  fieldGuid,
  inventoryWatch,
  isBankSlot,
  itemWear,
  playerInventory,
  slotAt,
  stackCount,
} from "../../game/Inventory.js";
import type { BuybackSlotState, ItemSlotState, PlayerInventoryState } from "../../game/Inventory.js";
import { itemUseSpellId, requestInventoryItemUse } from "../../game/GroundTarget.js";
import {
  bindEnchantWithCursor, cancelItemTarget, observeItemTarget, pendingItemTarget, replaceEnchantWithCursor,
  sessionEnchantFlags, targetItemWithCursor, targetTradeSlotWithCursor, type ItemTargetOutcome,
} from "../../game/SpellCursor.js";
import { END_BOUND_TRADEABLE_ITEM_ENCHANT } from "../../game/BoundTradeable.js"; // L1 (2.05/3.22)
import { frameXmlObservePendingSpells } from "../items/FrameXmlBoundTradeable.js"; // L1 (2.05)
import { frameXmlObserveOwnCastChanges } from "../combat/FrameXmlOwnCastChanges.js"; // 2.05 (13.10)
import { observeGroundTarget } from "../../game/GroundTarget.js"; // 2.05 (13.10)
import { frameXmlSpellWeaponIcon, type SpellWeaponIconPlayer } from "../spells/FrameXmlSpellWeaponIcon.js"; // widgets9 3.21/3.43
import { observeSpellEnchantQuestion } from "../../game/MainHandEnchant.js"; // 05.10-2.05
import { frameXmlResetCursor } from "../items/FrameXmlSetCursor.js"; // 05.10-5.17 review
import { onHardwareCursorChange } from "../../input/HardwareCursor.js"; // 5.17 (11.11)
import { currencyTokenSlots } from "../../units/CarriedItems.js"; // L1 (2.05)
import { frameXmlLiveDropItemOnUnit } from "../items/FrameXmlDropItemOnUnit.js"; // L1 (1.10)
import { frameXmlBuyMerchantItemInSlot } from "../npc/FrameXmlMerchantCursor.js"; // L1 (3.23)
import {
  FRAMEXML_TRADE_ENCHANT_SLOT, findSpellTargetItem, frameXmlItemTargetErrorText, frameXmlStopSpellTargeting,
} from "../items/FrameXmlItemTargeting.js";
import { runFrameXmlNativeEscape } from "../menu/FrameXmlGameMenuController.js";
import { bonusBarOffset as worldBonusBarOffset } from "../../game/BonusBar.js";
import type { ItemTemplate } from "../../../world/QueryCacheProtocol.js";
import {
  FRAMEXML_BIND_CONFIRM_EVENTS, FRAMEXML_BIND_WHEN_EQUIPPED, FRAMEXML_BIND_WHEN_USE, FRAMEXML_DUAL_WIELD_SPELLS,
  FRAMEXML_INVENTORY_ALERT_SLOTS, FRAMEXML_INVSLOT_AMMO, FRAMEXML_INVTYPE_AMMO, FRAMEXML_INVTYPE_NON_EQUIP,
  FRAMEXML_ITEM_CLASS_CONSUMABLE,
  FRAMEXML_ITEM_FIELD_FLAG_SOULBOUND, FRAMEXML_ITEM_INVENTORY_BAG_BIT_OFFSET, FRAMEXML_ITEM_INVENTORY_LOCATION_BAGS,
  FRAMEXML_ITEM_INVENTORY_LOCATION_PLAYER, frameXmlEquipmentSlotsForInventoryType,
} from "../items/FrameXmlItemActions.js";
import { ITEM_EQUIP_COOLDOWN_MS } from "../../../world/ItemProtocol.js";
import { withEventOwnersExcluded } from "../../ui/framexml_compat/FrameXmlRuntime.js";
import { readSkills } from "../../ui/Skills.js";
import { frameXmlUnitSkinnableLine, type FrameXmlSkinnableLine } from "../tooltips/FrameXmlSkinnableTooltip.js";
import { frameXmlUnitSubName } from "../tooltips/FrameXmlUnitSubName.js";
import { minimapPingUnitToken } from "../map/FrameXmlMinimapPing.js"; // 7.57 (11.11)
import {
  frameXmlCritChanceFromAgility, frameXmlHealthRegenFromSpirit, frameXmlManaRegenFromSpirit, type FrameXmlRegenUnit,
} from "../character/FrameXmlRegenStats.js";
import type { CharacterRegenTables } from "../../data/CharacterRegenClient.js";
import { FrameXmlServerPromptsModel } from "../popups/FrameXmlServerPrompts.js";
import { FrameXmlQuestPoiModel, frameXmlQuestPoiMask, type FrameXmlQuestPoiQuest } from "../quests/FrameXmlQuestPoi.js";
import { questPoiShiftComplete } from "../quests/FrameXmlQuestPoiLayout.js"; // 3.13d (L6)
import { frameXmlQuestWorldMapArea } from "../quests/FrameXmlQuestPoiMapArea.js"; // 3.58 (24.10)
import { frameXmlInstanceIsDynamic, frameXmlInstancePlayerDifficulty } from "../social/FrameXmlInstanceDynamic.js"; // 5.28 (L6)
import { frameXmlLootOwnerLines, type FrameXmlLootOwnerLine } from "../tooltips/FrameXmlLootOwnerTooltip.js"; // 5.28 (L6)
import {
  FrameXmlUnitTooltipRefresh, frameXmlUnitGuildName, frameXmlUnitPendingAnswers, frameXmlUnitSummonTitle,
  frameXmlSummonSpellWait, // 3.12 (13.10)
} from "../tooltips/FrameXmlUnitTooltipExtras.js"; // 3.12 (04.10, L4)
import { frameXmlCreatureTypeId } from "../units/FrameXmlCreatureType.js"; // 3.12 (13.10)
import { frameXmlUnitTooltipFacts, type FrameXmlUnitFactionRow } from "../tooltips/FrameXmlUnitTooltipFacts.js"; // 4.04 (13.10)
import { frameXmlFarMemberTooltipFacts } from "../tooltips/FrameXmlUnitTooltipFacts.js"; // 4.04 (11.11)
import type { GameTooltipUnitFacts } from "../../glue/GlueUnitTooltip.js"; // 4.04 (13.10)

/** 4.04 (13.10): the unit tooltip's world judgements the mount hands the seam (FrameXmlWorldMount.ts). */
export interface FrameXmlUnitTooltipHooks {
  /** 0x007251c0(player, unit) as a ReputationRank: the creature type word is written below friendly (4). */
  playerRank(unit: WorldObjectState): number | undefined;
  /** CanAttack 0x00729740: a drunk player sees such a unit lower (0x004f7290). */
  canAttack(unit: WorldObjectState): boolean;
  /** 0x007293d0: RESURRECTABLE under a dead player the player can assist. */
  canAssist(unit: WorldObjectState): boolean;
  /** The faction line's Faction.dbc row (with a reputation) and its name. */
  faction(unit: WorldObjectState): { readonly row: FrameXmlUnitFactionRow; readonly name: string | undefined } | undefined;
}
import { characterCombatRatingBonus, type CharacterStatCatalog } from "../../../world/CharacterStatData.js";
import { maxHealthModifierOf, spellCritFromIntellectOf } from "../../../world/StatTooltipValues.js"; // 4.03 (13.10)
import {
  MIRROR_TIMER_BREATH, MIRROR_TIMER_FATIGUE, MIRROR_TIMER_NAMES, mirrorTimerRemaining,
} from "../../../world/MirrorTimerProtocol.js";
import { GROUPTYPE_LFG, GROUPTYPE_RAID, LOOT_METHOD_MASTER, MEMBER_STATUS_ONLINE, MEMBER_STATUS_PVP } from "../../../world/GroupProtocol.js";
import type { GroupMember } from "../../../world/GroupProtocol.js";
import {
  GROUP_UPDATE_AURAS,
  GROUP_UPDATE_CUR_HP,
  GROUP_UPDATE_CUR_POWER,
  GROUP_UPDATE_LEVEL,
  GROUP_UPDATE_MAX_HP,
  GROUP_UPDATE_MAX_POWER,
  GROUP_UPDATE_POWER_TYPE,
  GROUP_UPDATE_STATUS,
  MEMBER_STATUS_DEAD,
  MEMBER_STATUS_GHOST,
  type PartyMemberStats,
} from "../../../world/PartyProtocol.js";
import { MEMBER_STATUS_AFK, MEMBER_STATUS_DND, MEMBER_STATUS_PVP_FFA } from "../../../world/PartyProtocol.js";
import {
  frameXmlGroupRoles, frameXmlPartyLeaderIndex, frameXmlPlayerFlagAfk, frameXmlPlayerFlagDnd,
  frameXmlPlayerFlagResting, frameXmlRaidTargetIndex, frameXmlRestState, frameXmlXpExhaustion,
  type FrameXmlGroupRoles,
} from "../units/FrameXmlPlayerStatus.js";
import {
  frameXmlGroupHas, frameXmlGroupLeader, frameXmlRaidIndex, frameXmlRaidOfficer, frameXmlUnitFlagsInCombat,
} from "../units/FrameXmlUnitRelations.js";
import {
  FrameXmlControlEdge, frameXmlControlWords, frameXmlHasFullControl, frameXmlInControl,
} from "../input/FrameXmlControl.js";
import { FrameXmlGroupCommandsModel } from "../social/FrameXmlGroupCommands.js";
import { FrameXmlTargetingModel } from "../input/FrameXmlTargetingApi.js";
import { FRAMEXML_LIVE_TARGET_NEAREST } from "../input/FrameXmlTargetNearestLive.js"; // L2 1.10
import { liveCameraViews } from "../../game/CameraViewsLive.js"; // DEC-B 3.11
import { CHAT_MSG_ADDON, LANG_ADDON } from "../../../world/SessionProtocol.js";
import { CHAT_MSG_CHANNEL, CHAT_MSG_SYSTEM, languageForRace } from "../../../world/ChatProtocol.js";
import type { ChatMessage } from "../../../world/ChatProtocol.js";
import { CHAT_YOU_JOINED_NOTICE, type ChannelNotify } from "../../../world/ChannelProtocol.js";
import { isVehicleActionBar } from "../../../world/PetProtocol.js";
import {
  buildCarriedItemCounts,
  questObjectiveLabel,
  splitQuestMoney,
  QUEST_OBJECTIVES,
  QUEST_STATE_COMPLETE,
  QUEST_STATE_FAIL,
} from "../../../world/QuestProtocol.js";
import type {
  QuestCarriedItemStack,
  QuestTemplate,
} from "../../../world/QuestProtocol.js";
import type { QuestLogEntry } from "../../../world/Fields.js";
import type { VendorItem } from "../../../world/VendorProtocol.js";
import type { VendorCost } from "../../../gateway/VendorCostMetadata.js";
import {
  TRAINER_SPELL_AVAILABLE,
  TRAINER_SPELL_KNOWN,
  TRAINER_SPELL_UNAVAILABLE,
} from "../../../world/TrainerProtocol.js";
import type { SpellMetadata } from "../../data/SpellMetadata.js";
import type { SpellSkillAbilityInfo } from "../../../gateway/TalentMetadata.js";
import { frameXmlShapeshiftForms, type FrameXmlShapeshiftForm } from "../hud/FrameXmlShapeshiftForms.js";
import { createMacroContext, frameXmlSeamMacroSource, macroFormMemo } from "../../macro/MacroContext.js";
import type { MacroContext } from "../../macro/MacroOptions.js";
import { FrameXmlWorldStates } from "../pvp/FrameXmlWorldStates.js";
import { LiveFrameXmlCalendar } from "../social/FrameXmlCalendar.js";
import { FrameXmlLfdModel } from "../social/FrameXmlLfd.js";
import { FrameXmlLootModel, type FrameXmlLootHostContext } from "../items/FrameXmlLoot.js";
import { FrameXmlPopupsModel } from "../popups/FrameXmlPopups.js";
import { FrameXmlFriendsModel, frameXmlSocialAreaLookup } from "../social/FrameXmlFriends.js";
import { FrameXmlMailModel } from "../mail/FrameXmlMail.js";
import { FrameXmlTradeModel, tradePotentialBindEnchant } from "../social/FrameXmlTrade.js";
import { FrameXmlThreatModel } from "../combat/FrameXmlThreat.js";
import { FrameXmlQuestAbandonModel } from "../quests/FrameXmlQuestAbandon.js";
import { FrameXmlChatWindowFlags } from "../chat/FrameXmlChatWindowFlags.js";
import { FrameXmlMechanicsModel } from "./FrameXmlMechanics.js";
import { FrameXmlPvpFlagModel } from "../pvp/FrameXmlPvpFlag.js";
import { FrameXmlBattlefieldScoreModel } from "../pvp/FrameXmlScoreboard.js";
import { FrameXmlAreaSpiritHealerModel, frameXmlAreaSpiritHealerLiveContext } from "../pvp/FrameXmlAreaSpiritHealer.js"; // L3 5.25
import { FrameXmlDifficultyModel } from "../social/FrameXmlDifficulty.js";
import { FrameXmlEncounters, frameXmlBossTokenIndex } from "../units/FrameXmlEncounters.js";
import { FrameXmlWorldEvents } from "./FrameXmlWorldEvents.js";
import {
  frameXmlCreatureEntry, frameXmlUnitCreatureFamily, frameXmlUnitCreatureType, type FrameXmlCreatureTypeNames,
} from "../units/FrameXmlCreatureType.js";
import {
  frameXmlTrainerAbilityReq, frameXmlTrainerNumAbilityReq, frameXmlTrainerSkillLine, frameXmlTrainerSkillReq,
  frameXmlTrainerServiceGroup, type FrameXmlTrainerRequirementSource,
  frameXmlTradeskillServiceGroup, TRADESKILL_SERVICE_GROUP_NAMES, // 3.24
} from "../npc/FrameXmlTrainerRequirements.js";
import {
  FrameXmlTrainerList, TRAINER_STATE_AVAILABLE, TRAINER_STATE_UNAVAILABLE, TRAINER_STATE_USED,
  type FrameXmlTrainerListSource, // 3.24
} from "../npc/FrameXmlTrainerGroups.js";
import { frameXmlTrainerBuyAll, frameXmlTrainerSkillLineModel } from "../npc/FrameXmlTrainerSkillLines.js"; // L12 3.29
import { FrameXmlTrainerListChanges } from "../npc/FrameXmlTrainerListChange.js"; // 3.29 (13.10)
import { frameXmlStockTrainerType } from "../npc/FrameXmlTrainerController.js"; // 3.24
import type { TrainerSpell } from "../../../world/TrainerProtocol.js";
import type { SpellLearnEffectsTable } from "../../data/SpellLearnEffectsClient.js";

/** The trainer list's empty rows, and the type filter's word for each state (FrameXmlTrainerGroups.ts). */
const NO_TRAINER_ROWS: readonly TrainerSpell[] = Object.freeze([]);
const TRAINER_STATE_FILTERS = ["available", "unavailable", "used"] as const;
import { FrameXmlTalentGroupModel } from "../talents/FrameXmlTalentGroup.js";
import { FrameXmlGlobalCooldownEdge, frameXmlGlobalCooldownFor, frameXmlLaterCooldown } from "../hud/FrameXmlGlobalCooldown.js"; // L12 5.30; L13-review 5.30: …For (by category) in place of …Answer + globalCooldownDurationIn
import type { FrameXmlCooldownAnswer } from "../hud/FrameXmlGlobalCooldown.js"; // 3.39 (12.10)
import { itemUseSpellCategory } from "../../../world/SpellCooldownParts.js"; // 3.39 (12.10)
import { itemUseCooldownBlock } from "../../game/ItemUseCooldown.js"; // 3.39 (12.10)
import type { GlobalCooldownView } from "../../game/PredictedGlobalCooldown.js"; // L13-review 5.30
import { FrameXmlTalentPreviewModel } from "../talents/FrameXmlTalentPreview.js";
import { FrameXmlQuestShareModel } from "../quests/FrameXmlQuestShare.js";
import { FrameXmlSupportModel } from "./FrameXmlSupport.js";
import type { FrameXmlQuestLogModel, FrameXmlQuestLogNames } from "../quests/FrameXmlQuestLog.js";
import { createLiveFrameXmlQuestLog } from "../quests/FrameXmlQuestLogLive.js";
import { FrameXmlAutoRepeatEdge, frameXmlIsAttackSpell } from "../hud/FrameXmlActionRepeat.js";
import { frameXmlSelectionColorOfRank, UNIT_FLAG_PLAYER_CONTROLLED } from "../units/FrameXmlSelectionColor.js"; // 5.05 (11.11)
import { frameXmlAutoRepeatShown, frameXmlIsAutoRepeatSpell } from "../hud/FrameXmlAutoRepeatWanted.js"; // L18 5.05
import { frameXmlClassHasRelicSlot } from "../items/FrameXmlRelicSlot.js";
import { FrameXmlArenaRosterModel } from "../pvp/FrameXmlArenaRoster.js";
import type { FrameXmlCurrencyModel } from "../character/FrameXmlCurrency.js";
import { createLiveFrameXmlCurrency } from "../character/FrameXmlCurrencyLive.js";
import { FrameXmlArenaOpponents } from "../pvp/FrameXmlArena.js";
import type { FrameXmlAuctionModel } from "../auction/FrameXmlAuction.js";
import { createLiveFrameXmlAuction } from "../auction/FrameXmlAuctionLive.js";
import type { FrameXmlSocketModel } from "../items/FrameXmlSocketModel.js";
import { createLiveFrameXmlSocket } from "../items/FrameXmlSocketLive.js";
import type { FrameXmlInspectModel } from "../character/FrameXmlInspect.js";
import { createLiveFrameXmlInspect } from "../character/FrameXmlInspectLive.js";
import { createFrameXmlRepair, type FrameXmlRepairModel } from "../npc/FrameXmlRepair.js";
import {
  FRAMEXML_INVENTORY_ALERT_AMMO, createFrameXmlInventoryAlerts, frameXmlAmmoAlertStatus, frameXmlItemAlertStatus,
  type FrameXmlInventoryAlerts,
} from "../items/FrameXmlInventoryAlerts.js";
import { FRAMEXML_OFFHAND_EQUIPMENT_SLOT, frameXmlOffhandIsWeapon } from "../items/FrameXmlDurabilityFrame.js";
import { createFrameXmlWorldEntry, type FrameXmlWorldEntry } from "./FrameXmlWorldEntry.js";
import { FrameXmlAutoCompleteModel } from "../chat/FrameXmlAutoComplete.js"; // L5c 3.18
import { repair as repairSession } from "../../game/Repair.js";
import type { FrameXmlBarberModel } from "../npc/FrameXmlBarber.js";
import { createLiveFrameXmlBarber } from "../npc/FrameXmlBarberLive.js";
import type { FrameXmlGlyphModel } from "../talents/FrameXmlGlyph.js";
import { createLiveFrameXmlGlyphs } from "../talents/FrameXmlGlyphLive.js";
import { createLiveFrameXmlTitles, liveFrameXmlTitleWearer } from "../character/FrameXmlTitlesLive.js";
import type { FrameXmlTitleModel } from "../character/FrameXmlTitles.js";
import { createLiveFrameXmlEquipmentSets } from "../character/FrameXmlEquipmentSetsLive.js";
import type { FrameXmlEquipmentSetModel } from "../character/FrameXmlEquipmentSets.js";
import type { FrameXmlAchievementModel } from "../achievement/FrameXmlAchievement.js";
import { createLiveFrameXmlAchievement } from "../achievement/FrameXmlAchievementLive.js";
import type { FrameXmlGuildBankModel } from "../items/FrameXmlGuildBank.js";
import { createLiveFrameXmlGuildBank } from "../items/FrameXmlGuildBankLive.js";
import { createLiveFrameXmlTradeSkill, type FrameXmlTradeSkillLiveHost, type FrameXmlTradeSkillModel } from "../spells/FrameXmlTradeSkill.js";
import { frameXmlLiveDungeonEncounters, frameXmlPopupsLiveContext } from "../popups/FrameXmlPopupsLive.js";
import { frameXmlLiveMailTextSource } from "../mail/FrameXmlMailTextLive.js"; // 5.28 (15.11)
import {
  FrameXmlMacroModel, createFrameXmlMemoryMacroStore, type FrameXmlMacroIcons, type FrameXmlMacroStore,
} from "../macros/FrameXmlMacro.js";
import { FrameXmlCursorModel, type FrameXmlActionButton } from "../items/FrameXmlCursor.js";
import { FrameXmlBindingModel } from "../input/FrameXmlBinding.js";
import { FrameXmlChatColors } from "../chat/FrameXmlChatColors.js";
import type { InputAction } from "../../input/Bindings.js";
import {
  attachLiveFrameXmlNpcWindows, createLiveFrameXmlNpcWindows, detachLiveFrameXmlNpcWindows,
  liveFrameXmlBankInventorySlot, liveFrameXmlGameObjectName, liveFrameXmlInteractionNpc, liveFrameXmlNpcUseContainerItem,
  liveFrameXmlInteractionUnit,
  type LiveFrameXmlNpcWindows,
} from "../npc/FrameXmlGossipLive.js";
import { frameXmlBankContainer, frameXmlIsBankContainer, FRAMEXML_FIRST_BANK_INVENTORY_ID } from "../items/FrameXmlBank.js";
import { frameXmlQuestTrivial } from "../npc/FrameXmlGossip.js";
import { frameXmlTaxiMapBounds } from "../npc/FrameXmlTaxi.js";
import { questGreenRange } from "./FrameXmlWorldSeam.js";
import type { LfgStockCatalog } from "../../data/LfgDungeons.js";
import { FrameXmlHudMechanicsLive } from "../hud/FrameXmlHudMechanicsLive.js";
import { FrameXmlCastEventsLive } from "../combat/FrameXmlCastEvents.js";
import { FrameXmlSpellActive } from "../combat/FrameXmlSpellActive.js"; // 06.11 (3.01)
import { FrameXmlCombatLogLive } from "../combat/FrameXmlCombatLogLive.js";
import { FrameXmlMultiCastLive } from "../hud/FrameXmlMultiCastLive.js";
import { spellFailureText } from "../../../world/SpellProtocol.js";
import { FrameXmlPetActionBarLive } from "../hud/FrameXmlPetActionBarLive.js";
import { FrameXmlPossessModel } from "../hud/FrameXmlPossess.js"; // 11.02-IF
import { POSSESS_BONUS_BAR_OFFSET, POSSESS_FIRST_SLOT, POSSESS_MIRRORED_SLOTS } from "../../../world/PossessBar.js"; // 11.02-IF; P1-16 review
import { FrameXmlVehicleModel } from "../hud/FrameXmlVehicle.js"; // 11.02-F2
import { FrameXmlPetDeclensionModel } from "../units/FrameXmlPetDeclension.js"; // L17 3.09
import { FrameXmlVehicleAimModel } from "../hud/FrameXmlVehicleAim.js"; // 11.02-E
import { vehicleCatalog } from "../../data/VehicleClient.js"; // 11.02-F2
import type { VehicleCatalog } from "../../../world/VehicleDbc.js"; // 11.02-F2
/** 11.02-F2: no party members whose stats can name a vehicle seat (alone, or in a raid). */
const NO_PARTY_GUIDS: readonly bigint[] = Object.freeze([]);
import { FrameXmlMap, type FrameXmlMapSource } from "../map/FrameXmlMap.js";
import { frameXmlPetExperience } from "../units/FrameXmlPetExperience.js";
import { frameXmlHunterPet } from "../npc/FrameXmlStable.js";
import { FRAMEXML_PET_HAPPINESS_EVENT, FrameXmlPetHappinessWatch, frameXmlPetHappiness } from "../units/FrameXmlPetHappiness.js"; // 3.36 (L14)
import { FRAMEXML_UNIT_MODEL_CHANGED, watchFrameXmlUnitModelChanges } from "../units/FrameXmlUnitModelEvents.js"; // 11.11 6.18
import { frameXmlHasPetUI } from "../units/FrameXmlHasPetUI.js"; // L15 5.05
import { frameXmlPetFoodTypes, type FrameXmlPetFoodNames } from "../units/FrameXmlPetFood.js"; // 05.10-petfood
import { liveFrameXmlHelmCloak } from "../character/FrameXmlHelmCloak.js"; // 05.10-A7a-A 6.09
import { PLAYER_FLAGS_HIDE_CLOAK, PLAYER_FLAGS_HIDE_HELM } from "../../../world/CharacterStatFields.js"; // 05.10-A7a-A 6.09
import { FrameXmlCompanionModel, frameXmlPetCanBeRenamed, frameXmlUnitMounted } from "../character/FrameXmlCompanions.js";
import { frameXmlPetSpellBonusDamage } from "../units/FrameXmlPetSpellPower.js";
import { createFrameXmlServices, type FrameXmlServices, type FrameXmlSendMailItem } from "../npc/FrameXmlServices.js";
import type { WorldStateUiRow } from "../../../world/WorldStateUiData.js";
import { ensureSpellNames } from "../../ui/SpellNames.js";
import { auraListed } from "../../../world/AuraListed.js"; // 05.11 (3.68)
import { AuraOrder, type AuraOrderRules } from "../../../world/AuraOrder.js"; // 3.68 (11.11)
import { QUALITY_LINK_COLORS, itemChatLink, spellChatLink } from "../../ui/ChatLink.js";
import { className, classFileName, classSpellFamily, raceBaseLanguage, raceFileName, raceName } from "../../ui/UnitSnapshot.js";
import { femaleOf } from "../../ui/UnitSnapshot.js"; // L3-review
import { frameXmlActionInRange, type ActionRangeHost } from "../hud/FrameXmlActionRange.js";
import { frameXmlItemNamed, frameXmlShapeshiftFormIndex } from "../spells/FrameXmlRangeQueries.js"; // widgets5 batch 2
import { FRAMEXML_SPELL_UNIT_TOKEN, frameXmlSpellHasRange, type FrameXmlSpellBookSlot } from "../spells/FrameXmlSpellQueries.js"; // range8
import { // 19.10
  frameXmlSpellCastable, frameXmlSpellHasPower, frameXmlSpellUsable, frameXmlTotemCategorySlotMask as totemCategorySlotMask,
  type ActionUsableHost,
} from "../hud/FrameXmlActionUsable.js";
import { settledHoveredUnitGuid } from "../../game/HoverTarget.js";
import { clientLocale } from "../../data/Environment.js";
import {
  isTracking, trackingFieldsSignature, trackingSpellsOf, type TrackingSpell,
} from "../../ui/TrackingSpells.js";
import { activeTownTracker, setTownTracker, townTrackersOf, type TownTracker } from "../../ui/TownTracking.js"; // 03.11
import {
  AURA_FLAGS,
  type ActiveAura,
} from "../../../world/AuraProtocol.js";
import {
  FRAMEXML_POWER_MAX_EVENTS,
  FRAMEXML_POWER_EVENTS,
  FRAMEXML_POWER_TOKENS,
  frameXmlInventorySlotInfo,
  frameXmlItemEntry,
  FRAMEXML_CHAT_WINDOW_GROUPS,
  FRAMEXML_SEAM_EVENTS,
  frameXmlCombatLogWindowInfo,
  frameXmlGeneralWindowInfo,
  frameXmlChatEventArgs,
  frameXmlChatEventName,
  frameXmlChannelNotice,
  frameXmlChatTextIsValid,
  frameXmlChatTypeCode,
  frameXmlEscapeLocalChatText,
  frameXmlGuid,
  frameXmlLanguageName,
  frameXmlLfgMode,
  FRAMEXML_LANGUAGE_SKILLS,
  FRAMEXML_TRACKING_NONE_TEXTURE,
  type FrameXmlInstanceInfo,
  type FrameXmlLfgMode,
  type FrameXmlTrackingInfo,
  type FrameXmlChatSender,
  type FrameXmlChatTarget,
  type FrameXmlChatWindowChannels,
  type FrameXmlChatWindowInfo,
  type FrameXmlCastingInfo,
  type FrameXmlChannelInfo,
  type FrameXmlMerchantItemInfo,
  type FrameXmlMerchantCostInfo,
  type FrameXmlItemInfo,
  type FrameXmlBuybackItemInfo,
  type FrameXmlAuraInfo,
  type FrameXmlSpellCooldown,
  type FrameXmlShapeshiftFormInfo,
  type FrameXmlMirrorTimerInfo,
  type FrameXmlSpellTabInfo,
  type FrameXmlSkillLineInfo,
  type FrameXmlMinimapZone,
  type FrameXmlZonePvpInfo,
  type FrameXmlContainerItemInfo,
  type FrameXmlContainerItemCooldown,
  type FrameXmlInventorySlotInfo,
  type FrameXmlUnitStat,
  type FrameXmlUnitArmor,
  type FrameXmlUnitAttackPower,
  type FrameXmlUnitDamage,
  type FrameXmlUnitRangedDamage,
  type FrameXmlQuestLogTitle,
  type FrameXmlQuestLogLeaderBoard,
  type FrameXmlQuestItemInfo,
  type FrameXmlQuestItemMetadata,
  type FrameXmlQuestCreatureMetadata,
  type FrameXmlQuestRewardSpell,
  type FrameXmlActionTooltip,
  type FrameXmlFactionInfo,
  type FrameXmlWatchedFactionInfo,
  type FrameXmlFactionRow,
  type FrameXmlSeamPump,
  type FrameXmlWorldSeam,
} from "./FrameXmlWorldSeam.js";
import type { BattlefieldList } from "../../../world/PvpProtocol.js";
import { FRAMEXML_DISPLAYED_POWER, frameXmlObjectPower, frameXmlPartyPower, type FrameXmlPowerKeepers } from "../units/FrameXmlUnitPower.js"; // 11.10, 3.41
import { formatSpellDescription } from "../../ui/SpellText.js"; // 12.10
import { sessionSpellDescriptionContext } from "../../ui/SpellTextLiveContext.js"; // 12.10
import { frameXmlPlayerSpellCost, frameXmlSpellInfo } from "../spells/FrameXmlSpellInfo.js"; // 3.43 (15.11)
import { frameXmlSpellRow } from "../spells/FrameXmlSpellInfo.js"; // 3.43 (15.11, names10)
import type { SpellInfoRow } from "../../../world/SpellInfoTable.js"; // 3.43 (15.11, names10)
import { installSpellTextActionSpell } from "../../ui/SpellTextActionSpell.js"; // 3.43 (15.11)
import { sessionPetCostUnit } from "../../ui/SpellTextPetCost.js"; // 3.43 (15.11, follow-up)
import type { FrameXmlSpellInfo } from "./FrameXmlWorldSeam.js"; // 3.43 (15.11)
import {
  createFrameXmlTalentResolvers,
  type FrameXmlTalentMetadata,
  type FrameXmlTalentResolvers,
  type FrameXmlTalentSnapshot,
} from "../talents/FrameXmlTalentResolver.js";
import {
  resolveFrameXmlHonorSnapshot,
  type FrameXmlHonorSnapshot,
} from "../character/FrameXmlHonorResolver.js";
import {
  createFrameXmlSkillResolvers,
  frameXmlSkillAbandonable,
  type FrameXmlSkillRow,
  type FrameXmlSkillMetadata,
  type FrameXmlSkillResolvers,
} from "../character/FrameXmlSkillResolver.js";
import type { FrameXmlSettingsCVarAdapter } from "./FrameXmlSettingsCVar.js";
import { createFrameXmlOptionsModel, type FrameXmlOptionsModel } from "../menu/FrameXmlOptions.js";
import type { FrameXmlInventoryTooltipItem } from "../tooltips/FrameXmlCharacterTooltip.js";
import type { ReputationCatalog } from "../../../gateway/ReputationMetadata.js";
import { frameXmlFactionInfoById } from "../units/FrameXmlFactionById.js";
import {
  frameXmlQuestGiverRead,
  performFrameXmlQuestGiverCommand,
  resolveFrameXmlQuestGiverCommand,
} from "../quests/FrameXmlQuestGiverAdapter.js";
import { frameXmlQuestText } from "../quests/FrameXmlQuestText.js"; // 3.53
import { cachedQuestRewardSpellInfo } from "../quests/FrameXmlQuestRewardData.js";
import { publishFrameXmlNativeBankCursor } from "../items/FrameXmlItemCursorBridge.js";
import { frameXmlLootMethod, FRAMEXML_LOOT_METHODS, type FrameXmlLootMethod } from "../items/FrameXmlGroupLoot.js";
import { itemEnchantmentIds, itemObjectNameRandom, itemObjectRandom } from "../../data/ItemEnchantments.js"; // 06.11 (3.12): itemObjectRandom
import { ITEM_FIELD_FLAG_WRAPPED } from "../../../world/GiftWrapProtocol.js"; // 06.11 (3.12)
import { itemLinkFields, itemRandomDisplayName, type ItemRandomTables } from "../../data/ItemRandomProperties.js"; // 06.11 (3.12)
import type {
  FrameXmlBattlegroundCatalog,
} from "../pvp/FrameXmlBattlegrounds.js";
import { FRAMEXML_BATTLEGROUND_TYPE_IDS } from "../pvp/FrameXmlBattlegrounds.js";
import type { PvpDifficultyTable } from "../../data/PvpDifficultyClient.js"; // 11.11 (3.24)
import {
  FrameXmlBattlegroundTypeList, frameXmlBattlegroundCanEnter, frameXmlBattlegroundHoliday,
} from "../pvp/FrameXmlBattlegroundRules.js"; // 11.11 (3.24)
import {
  BATTLEGROUND_AA,
  STATUS_IN_PROGRESS,
  STATUS_WAIT_JOIN,
  STATUS_WAIT_QUEUE,
} from "../../../world/PvpProtocol.js";
import { FrameXmlBattlefieldListState } from "../pvp/FrameXmlBattlefieldList.js"; // 3.24
import { FrameXmlWorldPvpModel, type FrameXmlWorldPvpArea } from "../pvp/FrameXmlWorldPvpQueue.js"; // 3.24
import { FrameXmlHelpModel } from "../menu/FrameXmlHelp.js"; // 3.24
import { activeGossipPoi, type GossipPoiMark } from "../../game/GossipPoi.js"; // 3.13
import { macroShown, parseMacroShown, resolveMacroShown, type MacroShown, type MacroShownHost } from "../../macro/MacroShownAction.js"; // 1.14
import { macroShownCommands } from "../macros/FrameXmlMacroCommands.js"; // 1.14
import { queryMacroCastSequence } from "../../macro/MacroCastSequence.js"; // 1.14 (15.11)

const ALLIANCE_RACE_IDS = new Set([1, 3, 4, 7, 11]);
const HORDE_RACE_IDS = new Set([2, 5, 6, 8, 10]);

/**
 * The same seam over this client's real world state — slice F3's seam (b).
 *
 * Every read below is the read `src/browser/ui/ActionBar.ts` already performs, cited line by line,
 * because the point of the exercise is that the FrameXML bar and the DOM bar are looking at the
 * *same* state and not at two interpretations of it:
 *
 * | this seam | `ui/ActionBar.ts` |
 * |---|---|
 * | `#button(slot)` | `contentOf` — `game.world.actionButtons.find(b => b.slot === …)` (:258-261) |
 * | slot numbering | `actionSlot(page, column)`, `page * 12 + column` (`ActionBarProtocol.ts:96`) |
 * | `actionTexture` | `spellIcon` — `game.spells.get(id)?.iconId` (:219-221), by path rather than by id; see below |
 * | `actionCooldown` | `world.cooldownState(id)` and `world.cooldownRemaining(id, now)` (:444-457) |
 * | `actionUsable` | `spellButtonUsable(metadata)` and the cooldown, the same two gates `slotBlockedBy` applies (:274-288) |
 * | `useAction` | `useSlot(column, page)` (:291-314) |
 * | player fields | `unit.health/maxHealth/level/powerType/power/maxPower` (`ui/Frames.ts:275-281`) |
 * | selected target | `world.targetGuid` and `world.state.objects` (selection is polled because `selectTarget` has no event) |
 * | target name/classification | `world.names` / `world.creatureTemplates`, nil while the query cache is empty |
 * | minimap zone IDs | `world.mapId` + `world.worldStateContext`; labels require the optional `minimapZone` resolver |
 *
 * **The icon is a path, not a URL, and that is the one deliberate difference.** `ui/ActionBar.ts`
 * builds `spellIconUrl(iconId)` because an `IconButton` is an `<img>` whose `src` it sets directly.
 * The FrameXML renderer resolves a *texture name* through `frameXmlTexturePath` and the gateway's
 * `/texture`, so this seam answers `metadata.iconPath` — the client's own
 * `Interface\Icons\…` string, which is also what the real `GetActionTexture` returns. Measured
 * against the running gateway: `/texture?path=Interface\Icons\Spell_Fire_FlameBolt.blp` and
 * `/spell-icon/185` both answer 200 with the same 5,412 bytes, so the two routes are the same
 * picture and nothing had to be re-plumbed.
 *
 * **What this seam does not do.** It is constructed in the world and mounted by the ordinary
 * default-on route; It is not the DOM HUD's replacement and
 * nothing outside the mounted FrameXML route can reach it.
 * Item actions share the cached texture/inventory and cooldown sources used by the bags. The
 * optional host action dispatcher also shares macro/equipment-set execution with keyboard input.
 * Faction and hostility have separate boundaries: the player's `UnitFactionGroup` is derived from
 * its authoritative race byte, while object relations still carry only a `UNIT_FIELD_FACTIONTEMPLATE`
 * id and need the optional `reaction` callback's exact resolver. The current mount leaves that
 * relation resolver absent, so live hostility stays neutral/unknown rather than inventing an alias.
 *
 * The world bus's `MINIMAP_PING` coordinates are absolute world points. Stock `Minimap.lua`
 * expects normalized local offsets, so the seam raises that event only through the host's
 * `minimapPingArgs` projection (7.57, 11.11), tied to the minimap's zoom and rotation.
 */

/** How often the seam re-reads the world; 60 ms is four world ticks and under a rendered frame. */
const LIVE_POLL_SECONDS = 0.06;
/** 19.10: how often the action slots' IsUsableAction pairs are re-taken (#reconcileActionUsable). */
const ACTION_USABLE_POLL_MS = 100;
/** range8: NUM_PET_ACTION_SLOTS (MAX_UNIT_ACTION_BAR_INDEX), the pet bar GetSpellCooldown's id search ends with. */
const PET_BAR_SLOTS = 10;
const EMPTY_SPELL_TABS: readonly FrameXmlSpellTabInfo[] = Object.freeze([]);
const NO_SPELL_MODIFIERS: readonly never[] = Object.freeze([]);

/**
 * The paper-doll edges stock PaperDollFrame answers with `PaperDollFrame_UpdateStats()` for the
 * player (PaperDollFrame.lua:187-194); UNIT_RESISTANCES runs `PaperDollFrame_SetResistances()` first.
 * UNIT_ATTACK_POWER is not one: that frame registers it and does nothing with it.
 */
const PAPER_DOLL_STATS_EVENTS: ReadonlySet<string> = new Set([
  FRAMEXML_SEAM_EVENTS.resistances, FRAMEXML_SEAM_EVENTS.stats, FRAMEXML_SEAM_EVENTS.rangedAttackPower,
  FRAMEXML_SEAM_EVENTS.attackSpeed, FRAMEXML_SEAM_EVENTS.damage, FRAMEXML_SEAM_EVENTS.rangedDamage,
  FRAMEXML_SEAM_EVENTS.damageDoneMods,
]);
const PAPER_DOLL_FRAME: ReadonlySet<string> = new Set(["PaperDollFrame"]);

function isArenaBattlefieldList(list: BattlefieldList | undefined): boolean {
  return !!list
    && typeof list.battlemasterGuid === "bigint"
    && list.battlemasterGuid !== 0n
    && list.fromWhere === 0
    && list.bgTypeId === 6;
}

export interface LiveWorldSeamContext {
  /** 7.57 (11.11): MINIMAP_PING's offset for a world point, by the minimap's zoom and rotation (Minimap.ts). */
  readonly minimapPingArgs?: (x: number, y: number) => readonly [number, number] | undefined;
  readonly mailDraftAttachments?: () => readonly bigint[];
  readonly stableSlotPrice?: (slotsOwned: number) => number | undefined;
  readonly mapSource?: FrameXmlMapSource;
  readonly worldStateUi?: () => readonly WorldStateUiRow[] | undefined;
  /** Exact class/level coefficients from the configured dataset's gtChanceToSpellCrit tables. */
  readonly characterStats?: () => CharacterStatCatalog | undefined;
  /** 3.23C: the melee crit and spirit regeneration tables (CharacterRegenClient.ts); undefined until they land. */
  readonly characterRegen?: () => CharacterRegenTables | undefined;
  /** 3.29/3.23F: the LEARN_SPELL/SKILL_STEP effects (SpellLearnEffectsClient.ts); undefined until they land. */
  readonly spellLearnEffects?: () => SpellLearnEffectsTable | undefined;
  readonly world: () => WorldClient | undefined;
  readonly store: () => WorldStore | undefined;
  readonly spell: (id: number) => SpellMetadata | undefined;
  /**
   * 3.43 (15.11, names10): any spell's compact row (`/dbc/spell-info`) for the by-id globals when `spell` has no full row;
   * absent, the page's table for the session's gateway (FrameXmlSpellInfo.ts `sessionSpellInfoRow`).
   */
  readonly spellInfoRow?: (id: number) => SpellInfoRow | undefined;
  /** 11.02-F2: the vehicle tables; absent, the page's `vehicleCatalog()` (browser/data/VehicleClient.ts). */
  readonly vehicles?: () => VehicleCatalog | undefined;
  /** Resolved spell cache for the name form of `GetSpellInfo`; never fetches in a Lua C-API read. */
  readonly spells?: () => Iterable<SpellMetadata>;
  /** Authoritative SkillLineAbility supersession rows, cached by TalentClient. */
  readonly spellAbilities?: (id: number) => readonly SpellSkillAbilityInfo[] | undefined;
  /** The interface-owned focus identity; sampled on the seam's existing rendered-frame path. */
  readonly focusGuid?: () => bigint | undefined;
  /** Its writer, for `FocusUnit`/`ClearFocus` (FrameXmlTargetingApi.ts); absent, those change nothing. */
  readonly setFocus?: (guid: bigint | undefined) => void;
  /** Optional FactionTemplate resolver supplied by the host when client-side faction data is ready. */
  readonly reaction?: (left: WorldObjectState, right: WorldObjectState) => number | undefined;
  /** 3.12 (13.10): 0x007251c0(unit, player) as a ReputationRank 0..7 (game/UnitStandingRank.ts); UnitReaction(unit, "player"). */
  readonly unitRankToPlayer?: (unit: WorldObjectState) => number | undefined;
  /** 4.04 (13.10): the unit tooltip's world judgements (Targeting.ts, game/UnitStandingRank.ts); absent, those rows stay out. */
  readonly unitTooltip?: FrameXmlUnitTooltipHooks;
  /**
   * 5.05 (12.10): the unit's view of the player with the reputation rules on top (`Targeting.unitReactionToPlayer`),
   * for UnitSelectionColor (0x00521bf0). Absent: `reaction(unit, player)` — the template masks and forced reactions.
   */
  readonly unitReactionToPlayer?: (unit: WorldObjectState) => number | undefined;
  /** Optional resolver joining Faction.dbc metadata to the live faction map. */
  readonly reputation?: (world: WorldClient) => readonly FrameXmlFactionRow[] | undefined;
  /** Already fetched catalog linking Faction.dbc IDs to reputation-list slots. */
  readonly reputationCatalog?: () => ReputationCatalog | undefined;
  /** 06.11 (3.01): Faction.dbc's name for a reputation-list slot, hidden or not; undefined until the table lands. */
  readonly reputationName?: (listId: number) => string | undefined;
  /** 06.11 (3.01): the booted VM's GlobalStrings; undefined before the boot. */
  readonly globalString?: (name: string) => string | undefined;
  /** 07.11 (3.18): a CVar as Lua's GetCVar answers it (the settings rows, then the VM's map); undefined before the boot. */
  readonly luaCVar?: (name: string) => string | undefined;
  /** 06.11 (3.12): the random property tables (ItemRandomProperties.ts); undefined until they land. */
  readonly randomTables?: () => ItemRandomTables | undefined;
  /** SkillLine/SkillLineCategory metadata; absent means this host has no skill rows yet. */
  readonly skillMetadata?: () => FrameXmlSkillMetadata | undefined;
  /** Talent tree metadata; absent means Blizzard_TalentUI must remain safely empty. */
  readonly talentMetadata?: () => FrameXmlTalentMetadata | undefined;
  /** Explicit host revision for talent metadata and spell-name enrichment. */
  readonly talentMetadataRevision?: () => number;
  /** Resolve the current `WorldMapArea` id used by Quest POI filtering, when area metadata is ready. */
  readonly worldMapAreaId?: () => number | undefined;
  /**
   * The render loop's measured requestAnimationFrame cadence (`WorldRenderer3D.fps`), for
   * `GetFramerate`; absent, the seam answers 0 rather than a made-up rate.
   */
  readonly framerate?: () => number;
  /** `performance.now()` milliseconds — the clock the world's cooldowns are stamped in. */
  readonly monotonic: () => number;
  /** The global cooldown's end, in the same milliseconds; `game.globalCooldownUntil`. */
  readonly globalCooldownUntil: () => number;
  /**
   * L13-review 5.30: the page's model by row (game/PredictedGlobalCooldown.ts `globalCooldownView`): the end and the
   * length of the global cooldown of the row's own category, and the redraw edge's revision. Without it: the shared end.
   */
  readonly globalCooldown?: GlobalCooldownView | undefined;
  /** Cast a spell the way the rest of the client casts one; `ui/Spellbook.castSpell`. */
  readonly castSpell: (id: number) => void;
  /** Configured bank bag slot price for the number already bought; cache-only. */
  readonly bankSlotPrice?: (slotsBought: number) => number | undefined;
  /** The keyboard/main-bar page, in stock Lua's 1-based 1..6 numbering. */
  readonly actionBarPage?: () => number;
  readonly changeActionBarPage?: (page: number) => void;
  /** Execute an absolute 1-based action slot through the same dispatcher as keyboard input. */
  readonly useAction?: (slot: number, button?: string) => void;
  /** Optional skill-line tabs; absent hosts get one truthful undivided resolved-spell tab. */
  readonly spellTabs?: () => readonly FrameXmlSpellTabInfo[];
  /** 1-based tab ordinal for a spell. Returning undefined keeps it in the fallback tab. */
  readonly spellTabFor?: (spellId: number) => number | undefined;
  /**
   * Whether a known spell is a lower rank of another known one (FrameXmlSpellBookTabs.ts): the
   * rows `GetSpellTabInfo`'s highest-rank offset/count leave out and
   * `GetKnownSlotFromHighestRankSlot` steps over while `ShowAllSpellRanks` is off.
   */
  readonly spellIsLowerRank?: (spellId: number) => boolean;
  /** Optional CVar bridge used by SpellBookFrame's Show All Spell Ranks checkbox. */
  readonly getCVarBool?: (name: string) => boolean | undefined;
  readonly setCVar?: (name: string, value: boolean) => void;
  /** Optional settings-backed string CVar bridge used by stock options panels. */
  readonly settingsCVar?: FrameXmlSettingsCVarAdapter;
  /** Optional host bridge for FrameXML's `SendChatMessage`; called only for valid payloads. */
  readonly sendChatMessage?: FrameXmlChatSender;
  /** Host audio path for a stock `PlaySound` name. */
  readonly playSound?: (name: string) => void;
  /** Cached item texture resolver; it must not perform network I/O from a C-API read. */
  readonly itemTexture?: (entry: number) => string | undefined;
  /** The loot packet's display-id icons, auto-loot switch and modifier (FrameXmlLootHost.ts). */
  readonly lootHost?: FrameXmlLootHostContext;
  /** Cached item metadata for quest rewards; it must not perform network I/O from a C-API read. */
  readonly itemInfo?: (entry: number) => FrameXmlQuestItemMetadata | undefined;
  /** Cache-only ItemExtendedCost lookup; the vendor packet carries only the row id. */
  readonly vendorCost?: (id: number) => VendorCost | undefined;
  /** Cached creature metadata for quest targets; it must not perform network I/O from a C-API read. */
  readonly creatureInfo?: (entry: number) => FrameXmlQuestCreatureMetadata | undefined;
  /** Prefetches unresolved quest item/spell metadata outside C-API reads and reports cache arrival. */
  readonly prefetchQuestMetadata?: (
    itemIds: readonly number[],
    spellIds: readonly number[],
    onChanged: () => void,
  ) => void;
  /**
   * Resolve the server's numeric map/zone/area context to the exact labels and PvP tuple the
   * minimap asks for. The callback is optional because the mount currently does not expose the
   * area's cache; returning undefined is preferable to manufacturing a zone or faction.
   */
  readonly minimapZone?: (
    mapId: number | undefined,
    zoneId: number | undefined,
    areaId: number | undefined,
  ) => FrameXmlMinimapZone | undefined;
  /** 3.24: AreaTable rows (name, parent, flags) and the player's current area, for the world-PvP queue. */
  readonly areaRecord?: (areaId: number) => FrameXmlWorldPvpArea | undefined;
  readonly currentAreaId?: () => number;
  /**
   * Whether the loading curtain is up (`game.worldLoading`). The client takes its zone edges from
   * the world it has finished loading: under the curtain the map id has already moved while the
   * world states still name the old zone, so nothing is published until it drops, and then one
   * edge names where the player actually is. Absent means never loading.
   */
  readonly worldLoading?: () => boolean;
  /**
   * Whether the player stands inside an indoor WMO group (one without the group's outdoor flag), the
   * test the client makes when a zone or sub-zone name changes: indoors it raises
   * ZONE_CHANGED_INDOORS instead of ZONE_CHANGED (Wow.exe 0x005204C0 with 0x007A1480). Absent means
   * outdoors.
   */
  readonly playerIndoors?: () => boolean;
  /** 19.10: `World::QueryOutdoors` for the usability check (SPELL_ATTR0_OUTDOORS_ONLY); undefined while unknown. */
  readonly playerOutdoors?: () => boolean | undefined;
  /** Cached `/dbc/battlegrounds` rows; C-API reads never start a fetch. */
  readonly battlegroundCatalog?: () => FrameXmlBattlegroundCatalog | undefined;
  /**
   * The `/dbc/lfg-dungeons` catalog in its version-2 shape, loaded before boot; undefined keeps
   * every stock LFD answer empty and the native finder in charge (FrameXmlLfd.ts).
   */
  readonly lfgCatalog?: () => LfgStockCatalog | undefined;
  /**
   * Client locale for `Languages.dbc` names in chat and the language menu; `clientLocale()` (the
   * configured VITE_CLIENT_LOCALE, ruRU by default) when absent.
   */
  readonly locale?: string;
  /**
   * `MapDifficulty.MaxPlayers` for a map and 0-based difficulty, when a host has the table. Absent,
   * GetInstanceInfo falls back to the counts measured on this dataset (see `instanceInfo`).
   */
  readonly instanceMaxPlayers?: (mapId: number, difficulty: number) => number | undefined;
  /** The mount's profession tables, subclass words and craft queue; absent, every trade skill stays closed. */
  readonly tradeSkill?: FrameXmlTradeSkillLiveHost;
  /** The two account-data macro stores (Macros.ts); absent, the macro API holds an empty, unsaved set. */
  readonly macroStore?: FrameXmlMacroStore;
  /** The macro window's icon lists, fetched when it first opens (FrameXmlMacroIcons.ts). */
  readonly macroIcons?: FrameXmlMacroIcons;
  /** RunBinding's verb for a compiled-in action (`Actions.runAction`). */
  readonly runBinding?: (action: InputAction) => boolean;
  /** QuestSort header and QuestInfo tag names (QuestLogNameClient.ts); without them those stay unnamed. */
  readonly questLogNames?: FrameXmlQuestLogNames | undefined;
  /** 3.23A: the creature type/family names (CreatureTypeClient.ts); undefined until the route answers. */
  readonly creatureTypes?: { table(): FrameXmlCreatureTypeNames | undefined } | undefined;
  /** 05.10-petfood: CreatureFamily.PetFoodMask and ItemPetFood names (PetFoodClient.ts); undefined until the route answers. */
  readonly petFoods?: { table(): FrameXmlPetFoodNames | undefined } | undefined; // 05.10-petfood
  /** 4.04 (11.11): beast lore's PET_SPELLS_TEMPLATE names (PetSpellClient.ts). */
  readonly petSpells?: { table(): { familySpells(family: number): readonly string[] } | undefined } | undefined;
  /** 3.24 (11.11): PvpDifficulty brackets for a battleground's canEnter (PvpDifficultyClient.ts). */
  readonly pvpDifficulty?: { table(): PvpDifficultyTable | undefined } | undefined;
}

interface LiveCastState {
  readonly spellId: number;
  readonly channel: boolean;
  readonly castID: number | undefined;
}

interface LiveChatChannel {
  readonly number: number;
  readonly shortName: string;
  readonly displayName: string;
  /** The held ChatChannels id (`WorldClient.channels`), 0 for a custom channel: stock's `arg7`. */
  readonly zoneChannelId: number;
}

interface LiveContainer {
  readonly id: number;
  readonly slots: readonly ItemSlotState[];
  readonly name: string | undefined;
  readonly bagFamily: number | undefined;
}

/**
 * The 3.3.5 unit ids, lower-cased as the binding hands them over, each optionally followed by any
 * number of `target`s («party1target», «targettarget»). `TargetUnit` given one of these selects
 * that unit or nothing; only a string that is none of them is a name to look for.
 */
const FRAMEXML_UNIT_TOKEN =
  /^(?:player|target|focus|mouseover|pet|vehicle|npc|none|party[1-4]|partypet[1-4]|raid\d{1,2}|raidpet\d{1,2}|arena[1-5]|arenapet[1-5]|boss[1-4])(?:target)*$/;

/** The server may include a numeric prefix and/or a zone suffix in a channel display name. */
function shortChannelName(raw: string): string {
  return raw.trim()
    .replace(/^\d+\.\s*/, "")
    .replace(/\s+-\s+[^-]+$/, "")
    .trim();
}

function displayChannelName(raw: string, number: number): string {
  const trimmed = raw.trim();
  return /^\d+\.\s*/.test(trimmed) ? trimmed : `${number}. ${trimmed}`;
}

function isResolvedFactionRow(value: unknown): value is FrameXmlFactionRow {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<FrameXmlFactionRow>;
  const listId = row.listId;
  return typeof listId === "number" && Number.isInteger(listId) && listId >= 0
    && typeof row.name === "string" && row.name.length > 0
    && typeof row.description === "string"
    && typeof row.standingId === "number" && Number.isInteger(row.standingId)
    && row.standingId >= 1 && row.standingId <= 8
    && typeof row.barMin === "number" && Number.isFinite(row.barMin)
    && typeof row.barMax === "number" && Number.isFinite(row.barMax)
    && typeof row.barValue === "number" && Number.isFinite(row.barValue)
    && typeof row.canToggleAtWar === "boolean"
    && typeof row.isHeader === "boolean"
    && typeof row.isChild === "boolean"
    && typeof row.hasRep === "boolean";
}

export class LiveWorldSeam implements FrameXmlWorldSeam {
  readonly worldStates: FrameXmlWorldStates;
  readonly calendar: LiveFrameXmlCalendar;
  readonly lfd: FrameXmlLfdModel;
  /** The stock LootFrame/GroupLootFrame C API and its events (FrameXmlLoot.ts). */
  readonly loot: FrameXmlLootModel;
  /** The stock StaticPopup/ReadyCheckFrame confirmations (FrameXmlPopups.ts). */
  readonly popups: FrameXmlPopupsModel;
  /** The stock FriendsFrame/RaidFrame C API: friends, ignore, who, guild, raid (FrameXmlFriends.ts). */
  readonly friends: FrameXmlFriendsModel;
  /** The stock MailFrame C API and its send draft (FrameXmlMail.ts). */
  readonly mail: FrameXmlMailModel;
  /** The stock TradeFrame C API (FrameXmlTrade.ts). */
  readonly trade: FrameXmlTradeModel;
  /** The stock currency C API over the known-currency bits and the token slots (FrameXmlCurrencyLive.ts). */
  readonly currency: FrameXmlCurrencyModel;
  /** The enemy arena team behind `arenaN`/`arenapetN` and GetNumArenaOpponents (FrameXmlArena.ts). */
  readonly arena: FrameXmlArenaOpponents;
  /** The stock AuctionFrame C API, its sell slot and multisell (FrameXmlAuction.ts). */
  readonly auction: FrameXmlAuctionModel;
  /** The stock ItemSocketingFrame C API over the equipped/carried item and its gems (FrameXmlSocketModel.ts). */
  readonly socket: FrameXmlSocketModel;
  /** The stock InspectFrame C API over the inspection packets (FrameXmlInspect.ts). */
  readonly inspect: FrameXmlInspectModel;
  /** Stops the attach-time link between the item-target cursor and the enchant/glyph cursors. */
  #unobserveSpellCursors: (() => void) | undefined;
  /** The merchant's repair and the repair cursor (FrameXmlRepair.ts, browser/game/Repair.ts). */
  readonly repair: FrameXmlRepairModel = createFrameXmlRepair(repairSession);
  /** UPDATE_INVENTORY_ALERTS over `inventoryAlertStatus` (FrameXmlInventoryAlerts.ts). */
  readonly inventoryAlerts: FrameXmlInventoryAlerts = createFrameXmlInventoryAlerts((index) => this.inventoryAlertStatus(index));
  /** PLAYER_LEAVING_WORLD/PLAYER_ENTERING_WORLD around a loading screen (FrameXmlWorldEntry.ts). */
  readonly worldEntry: FrameXmlWorldEntry = createFrameXmlWorldEntry();
  /** 05.10-A7a-A 6.09: ShowHelm/ShowCloak/ShowingHelm/ShowingCloak over PLAYER_FLAGS (FrameXmlHelmCloak.ts). */
  readonly helmCloak = liveFrameXmlHelmCloak(() => this.#context.world());
  /** L5c 3.18: GetAutoCompleteResults over contacts, guild roster, group and whispers. */
  readonly autoComplete = new FrameXmlAutoCompleteModel({
    world: () => this.#context.world(),
    inGuild: () => {
      const player = this.#unit("player");
      return player?.typeId !== TYPEID_PLAYER || (readField(player, "PLAYER_GUILDID") ?? 0) > 0;
    },
    now: () => this.#context.monotonic(),
    // 07.11 (3.18): the three autoComplete* CVars as SetCVar left them (Wow.exe 0x00512830…0x00512870).
    cvar: (name) => this.#context.luaCVar?.(name),
  });
  /** The stock BarberShopFrame C API over the chair and the player's appearance (FrameXmlBarber.ts). */
  readonly barber: FrameXmlBarberModel;
  readonly barberPrepare: () => Promise<void>;
  /** The stock GlyphFrame C API over the glyph fields, SMSG_TALENTS_INFO and `/dbc/glyphs` (FrameXmlGlyphLive.ts). */
  readonly glyphs: FrameXmlGlyphModel;
  /** The stock title picker's C API over the title fields and `/dbc/char-titles` (FrameXmlTitlesLive.ts). */
  readonly titles: FrameXmlTitleModel;
  /** The stock equipment manager's C API over the equipment-set packets and the bags (FrameXmlEquipmentSetsLive.ts). */
  readonly equipmentSets: FrameXmlEquipmentSetModel;
  /** The stock PetPaperDollFrame's companion C API over the known mount/critter spells (FrameXmlCompanions.ts). */
  readonly companions: FrameXmlCompanionModel;
  /** The stock PetActionBarFrame and the pet commands over the pet bar packet (FrameXmlPetActionBarLive.ts). */
  readonly petActions: FrameXmlPetActionBarLive;
  /** 11.02-IF: the possess bar and the possessed unit's spells on the main bar (FrameXmlPossess.ts). */
  readonly possess: FrameXmlPossessModel;
  /** 11.02-F2: the vehicle C API and the UNIT_*_VEHICLE events over the vehicle tables (FrameXmlVehicle.ts). */
  readonly vehicle: FrameXmlVehicleModel;
  /** 11.02-E: VehicleAim* and VEHICLE_ANGLE_UPDATE on the mover's pitch (FrameXmlVehicleAim.ts). */
  readonly vehicleAim: FrameXmlVehicleAimModel;
  /** L17 3.09: PetRename's checks and declensions, PET_FORCE_NAME_DECLENSION (FrameXmlPetDeclension.ts). */
  readonly petDeclension: FrameXmlPetDeclensionModel;
  /** The stock achievement C API over the achievement packets; the mount hands it the catalog (FrameXmlAchievement.ts). */
  readonly achievement: FrameXmlAchievementModel;
  /** The stock GuildBankFrame C API and its vault cursor (FrameXmlGuildBank.ts). */
  readonly guildBank: FrameXmlGuildBankModel;
  /** The stock TradeSkillFrame C API over the professions and the native craft queue (FrameXmlTradeSkill.ts). */
  readonly tradeSkill: FrameXmlTradeSkillModel;
  /** The macro C API over the account-data macro stores, and the macro cursor (FrameXmlMacro.ts). */
  readonly macros: FrameXmlMacroModel;
  /** The one cursor over the item, macro and vault holders, plus spells and lifted actions (FrameXmlCursor.ts). */
  readonly cursor: FrameXmlCursorModel = new FrameXmlCursorModel(this);
  /** The binding C API over this client's key table (FrameXmlBinding.ts). */
  readonly keyBindings: FrameXmlBindingModel;
  /** The options C API over the settings adapter, when the host supplies one (FrameXmlOptions.ts). */
  readonly options: FrameXmlOptionsModel | undefined;
  /** The stock Gossip/Bank/Taxi/ItemText frames' models (FrameXmlGossipLive.ts). */
  readonly gossip: LiveFrameXmlNpcWindows["gossip"];
  readonly bank: LiveFrameXmlNpcWindows["bank"];
  readonly taxi: LiveFrameXmlNpcWindows["taxi"];
  readonly itemText: LiveFrameXmlNpcWindows["itemText"];
  /** The stock Tabard/Guild- and ArenaRegistrar/Petition frames' models (FrameXmlGossipLive.ts). */
  readonly tabard: LiveFrameXmlNpcWindows["tabard"];
  readonly registrar: LiveFrameXmlNpcWindows["registrar"];
  readonly petition: LiveFrameXmlNpcWindows["petition"];
  /** The stock PetStableFrame's model (FrameXmlStable.ts, FrameXmlStableLive.ts). */
  readonly stable: LiveFrameXmlNpcWindows["stable"];
  readonly map: FrameXmlMap;
  /** The totem bar, the hit indicator and the temporary weapon enchants (FrameXmlHudMechanicsLive.ts). */
  readonly hudMechanics: FrameXmlHudMechanicsLive;
  /** 3.02: SENT/SUCCEEDED/FAILED_QUIET/(NOT_)INTERRUPTIBLE and notInterruptible (FrameXmlCastEvents.ts). */
  readonly castEvents: FrameXmlCastEventsLive;
  /** 3.01: the combat log's entries, filters and events (FrameXmlCombatLogLive.ts). */
  readonly combatLog: FrameXmlCombatLogLive;
  /** 3.07: the Call of the Elements bar (FrameXmlMultiCastLive.ts). */
  readonly multiCast: FrameXmlMultiCastLive;
  readonly services: FrameXmlServices;
  /** The stock threat C API over `WorldClient.threat` and its two UNIT_THREAT_* edges (FrameXmlThreat.ts). */
  readonly threat: FrameXmlThreatModel;
  /** The stock quest log's abandon confirmation over `abandonQuest` (FrameXmlQuestAbandon.ts). */
  readonly questAbandon: FrameXmlQuestAbandonModel;
  /** The chat cache's LOCKED/DOCKED/UNINTERACTABLE flags, per attach like `#chatWindowShown`. */
  readonly chatWindows = new FrameXmlChatWindowFlags();
  /** Arena teams, the possess bar, the battlefield winner and the add-on channel (FrameXmlMechanics.ts). */
  readonly mechanics: FrameXmlMechanicsModel;
  /** The PvP flag, its timer, the scoreboard, difficulty/IsInInstance and the arena roster (plan A1 slice B). */
  readonly pvpFlag: FrameXmlPvpFlagModel;
  readonly scoreboard: FrameXmlBattlefieldScoreModel;
  /** L3 5.25: the battleground spirit guide's queue (FrameXmlAreaSpiritHealer.ts). */
  readonly areaSpiritHealer: FrameXmlAreaSpiritHealerModel;
  readonly difficulty: FrameXmlDifficultyModel;
  /** The boss1…bossN units and INSTANCE_ENCOUNTER_ENGAGE_UNIT (3.16, FrameXmlEncounters.ts). */
  readonly encounters: FrameXmlEncounters;
  /** PET_ATTACK_*, CHARACTER_POINTS_CHANGED, COMBAT_RATING_UPDATE, PARTY_LOOT_METHOD_CHANGED, UNIT_PET_EXPERIENCE (3.22). */
  readonly worldEvents: FrameXmlWorldEvents;
  /** UnitCreatureType/UnitCreatureFamily (3.23A, FrameXmlCreatureType.ts). */
  readonly creatureTypes: { type(unit: string): string | undefined; family(unit: string): string | undefined | null };
  /** SetActiveTalentGroup and ACTIVE_TALENT_GROUP_CHANGED (FrameXmlTalentGroup.ts). */
  readonly talentGroup: FrameXmlTalentGroupModel;
  /** The stock talent preview (3.33, FrameXmlTalentPreview.ts). */
  readonly talentPreview: FrameXmlTalentPreviewModel;
  /** GetQuestLogPushable, QuestLogPushQuest and the sharer's MSG_QUEST_PUSH_RESULT lines (FrameXmlQuestShare.ts). */
  readonly questShare: FrameXmlQuestShareModel;
  /** FlagTutorial, IsTutorialFlagged, GMReportLag (FrameXmlSupport.ts, 5.25/8.17). */
  readonly support: FrameXmlSupportModel;
  /** 3.13c: QuestMapUpdateAllQuests, QuestPOIGetQuestIDByVisibleIndex, QuestPOIGetIconInfo, GetQuestPOILeaderBoard (FrameXmlQuestPoi.ts). */
  readonly questPoi: FrameXmlQuestPoiModel;
  /** 3.13c: the POI rows of the last quest-log read, per monotonic millisecond (FrameXmlQuestPoi.ts). */
  #questPoiRows: { at: number; list: object; rows: readonly FrameXmlQuestPoiQuest[] } | undefined;
  /** 3.22a: INSTANCE_BOOT_*, QUEST_ACCEPT_CONFIRM, GetInstanceBootTimeRemaining, ConfirmAcceptQuest (FrameXmlServerPrompts.ts). */
  readonly serverPrompts: FrameXmlServerPromptsModel;
  /** Quest log headers, collapsing and the quest-log extras (FrameXmlQuestLog.ts, plan item 3.13a/b). */
  readonly questLog: FrameXmlQuestLogModel;
  /** START/STOP_AUTOREPEAT_SPELL over `WorldClient.autoRepeatSpellId`, read once a frame (FrameXmlActionRepeat.ts). */
  readonly #autoRepeat = new FrameXmlAutoRepeatEdge();
  readonly arenaRoster: FrameXmlArenaRosterModel;
  /** The unit menus' assistant and main tank/assist commands over the group packets (FrameXmlGroupCommands.ts). */
  readonly groupCommands: FrameXmlGroupCommandsModel;
  /** Focus, assist, dismount and the stance bar's cancel (FrameXmlTargetingApi.ts). */
  readonly targeting: FrameXmlTargetingModel;
  /** L2 1.10: TargetNearest* and TargetLast* over the browser's Tab list and target history. */
  readonly targetNearest = FRAMEXML_LIVE_TARGET_NEAREST;
  /** DEC-B 3.11: the stock UI's camera views on the page's camera (game/CameraViewsLive.ts). */
  readonly cameraViews = liveCameraViews;
  /** The last PLAYER_CONTROL_LOST/GAINED told to Lua (FrameXmlControl.ts). */
  readonly #controlEdge = new FrameXmlControlEdge();
  #serviceSignature = "";

  petExperience(): readonly [number, number] { return frameXmlPetExperience(this.#pet()) ?? [0, 0]; }
  petSpellBonusDamage(): number | undefined {
    return this.#pet() ? frameXmlPetSpellBonusDamage(this.#self()) : undefined;
  }

  #sendMailItems(): readonly FrameXmlSendMailItem[] {
    const world = this.#context.world();
    return (this.#context.mailDraftAttachments?.() ?? []).map((guid): FrameXmlSendMailItem => {
      const item = world?.state.objects.get(guid);
      const entry = item ? entryOf(item) : 0;
      const template = this.#itemTemplate(world, entry);
      const metadata = this.#context.itemInfo?.(entry);
      const count = item ? readField(item, "ITEM_FIELD_STACK_COUNT") : undefined;
      return [template?.name ?? metadata?.name, this.#context.itemTexture?.(entry), count ?? 0,
        template?.quality ?? metadata?.quality];
    });
  }

  #servicesSignature(): string {
    return JSON.stringify([this.#sendMailItems(), this.services.nextStableSlotCost(),
      this.services.stableSlots(), this.#context.world()?.stableMasterGuid?.toString()]);
  }
  realmName(): string | undefined {
    return this.#context.world()?.realmName;
  }

  gameTime(): readonly [number, number] | undefined {
    const time = this.#context.world()?.currentGameTime?.(this.#context.monotonic());
    if (!time || !Number.isFinite(time.minuteOfDay)) return undefined;
    const minutes = Math.floor((time.minuteOfDay % 1440 + 1440) % 1440);
    return [Math.floor(minutes / 60), minutes % 60];
  }

  framerate(): number {
    return this.#context.framerate?.() ?? 0;
  }

  /** The last CMSG_PING/SMSG_PONG round trip WorldClient measured, for GetNetStats. */
  netLatency(): number | undefined {
    return this.#context.world()?.latencyMs;
  }

  /** The world socket's KB/s in and out WorldClient measures, for GetNetStats. */
  netBandwidth(): { inKBps: number; outKBps: number } | undefined {
    return this.#context.world()?.netBandwidth?.();
  }

  readonly name = "live";
  readonly #context: LiveWorldSeamContext;
  /**
   * The mount builds this seam without `locale` (it hands `clientLocale()` only to FrameXmlBoot),
   * so the fallback is the same configured client locale rather than a fixed ruRU: an enUS client
   * must hear "Common", not «всеобщий», and GetDefaultLanguage must match its own chat lines.
   */
  get locale(): string { return this.#context.locale ?? clientLocale(); }
  #pump: FrameXmlSeamPump | undefined;
  #releaseNativeBankCursor: (() => void) | undefined;
  /** `count` is set for a split part (SplitContainerItem): the next drop sends CMSG_SPLIT_ITEM for that many. */
  #itemCursor: { world: WorldClient; bag: number; slot: number; guid: bigint; count?: number } | undefined;
  readonly #unsubscribe: (() => void)[] = [];
  #polledAt = 0;
  /**
   * The two combat edges last told to Lua: the player's own swing (`WorldClient.attacking`, from
   * SMSG_ATTACK_START/STOP) as PLAYER_ENTER/LEAVE_COMBAT, and `UNIT_FLAG_IN_COMBAT` on the player as
   * PLAYER_REGEN_DISABLED/ENABLED. Both start false at attach, so the first check publishes a fight
   * already under way (PlayerFrame keeps its combat glow only from these events).
   */
  #meleeAnnounced = false;
  /** `WorldClient.attackStops` already announced as PLAYER_LEAVE_COMBAT. */
  #meleeStops = 0;
  #combatAnnounced = false;
  /** A level-up packet waiting for its level to land, with the free talent points before it. */
  #pendingLevelUp: { info: LevelUpInfo; pointsBefore: number } | undefined;
  /** The last published shape of the bar, so a change fires one event instead of sixty a second. */
  #barSignature = "";
  /** P1-16: spell-slot timers without a snapshot, as `slot:end` (constant while they run). */
  #actionCooldownSignature = "";
  /** 19.10: the last ACTIONBAR_UPDATE_USABLE pairs (#reconcileActionUsable) and when they were taken. */
  #actionUsableSignatureValue = "";
  #actionUsableCheckedAt = Number.NEGATIVE_INFINITY;
  /** 06.11 (3.01): the TRIGGER_ACTIVATE list and its last answers. */
  readonly #spellActive = new FrameXmlSpellActive();
  /** P1-16 review: the possess/vehicle page's mirrored timers and usability (`#currentMirroredActionSignature`). */
  #mirroredActionSignature = "";
  #itemCooldownSignature = "";
  /** 3.39 (12.10): the holds the stock bags last heard of (#reconcileItemCooldowns). */
  #itemHoldSignature = "";
  #actionPage = 1;
  readonly #mirrorTimerSignatures = new Map<number, string>();
  #spellSignature = "";
  #spellCooldownSignature = "";
  #shapeshiftSignature = "";
  #shapeshiftActiveSignature = "";
  #shapeshiftCooldownSignature = "";
  #bonusActionBarOffset = 0;
  #comboSignature = "";
  #bankSlotsBought: number | undefined;
  #bankerGuid: bigint | undefined;
  /** Last vendor list shape delivered to stock MerchantFrame. */
  #merchantSignature = "";
  /** L12 5.30: the global cooldown's last end, for the stock sweeps' redraw edge (FrameXmlGlobalCooldown.ts). */
  readonly #globalCooldownEdge = new FrameXmlGlobalCooldownEdge();
  readonly #trainerFilters = new Map<string, boolean>([
    ["available", true], ["unavailable", true], ["used", false],
  ]);
  /** 3.29: the trainer window's headers, collapsing, order and selection (FrameXmlTrainerGroups.ts). */
  readonly #trainerList = new FrameXmlTrainerList<TrainerSpell>(this.#trainerListSource());
  /** 3.29 (13.10): which WorldClient trainer callbacks are new lists (FrameXmlTrainerListChange.ts). */
  readonly #trainerChanges = new FrameXmlTrainerListChanges();
  /** L12 3.29: GetTrainerSkillLines and the skill-line filter over that list (FrameXmlTrainerSkillLines.ts). */
  readonly trainerSkillLines = frameXmlTrainerSkillLineModel(this.#trainerList,
    () => this.#pump?.fire(FRAMEXML_SEAM_EVENTS.trainerUpdate));
  /** Last published stock bag-id shapes; inventory fields are coalesced by WorldStore.any. */
  #containerSignatures = new Map<number, string>();
  /**
   * Every item entry those shapes were read from — the carried slots and the bags themselves — as
   * of the last reconcile; undefined until there was one. An item answer about any other entry (a
   * crowd's gear, a hundred at a time) cannot change a shape (`QUERY_CACHE_CHANGED` below).
   */
  #containerEntries: Set<number> | undefined;
  /** The same for the quest signature: every reward, choice and objective item it named. */
  #questItemIds: Set<number> | undefined;
  /** And the creature and game-object objectives whose names it read. */
  #questCreatureIds: Set<number> | undefined;
  #questGameObjectIds: Set<number> | undefined;
  /** Paper-doll signatures are sampled at the same 60 ms world boundary as other derived state. */
  #inventorySignature = "";
  #statsSignature = "";
  #resistanceSignature = "";
  #attackPowerSignature = "";
  #rangedAttackPowerSignature = "";
  #attackSpeedSignature = "";
  #damageSignature = "";
  #rangedDamageSignature = "";
  #damageModifierSignature = "";
  /** Quest fields and cached templates are read only at their existing world/store event edges. */
  #questLogSignature = "";
  #unitQuestLogSignature = "";
  #questProgressSignature = "";
  #questMetadataPrefetchSignature = "";
  #questMetadataInvalidated = false;
  /** The selected quest, by id: the client keeps the quest, so a rebuilt log keeps the selection. */
  #questSelectionId = 0;
  #currentMapQuestIdsCache: readonly number[] | undefined;
  #currentMapQuestWorld: WorldClient | undefined;
  #currentMapQuestMapId: number | undefined;
  #currentMapQuestAreaId: number | undefined;
  #reputationSignature = "";
  #skillSignature = "";
  #skillRevision = 0;
  #talentRevision = 0;
  #talentMetadataRevision = Number.NaN;
  #petTalentOwnerSeen = false;
  #petTalentOwnerGuid: bigint | undefined;
  #petTalentsAtOwnerChange: WorldClient["petTalents"];
  #awaitPetTalentPacket = false;
  readonly #talentResolvers: FrameXmlTalentResolvers;
  #honorSignature = "";
  #honorCurrencySignature = "";
  #selectedSkillId: number | undefined;
  readonly #collapsedSkillCategories = new Set<number>();
  readonly #skillResolvers: FrameXmlSkillResolvers;
  #selectedFactionId: number | undefined;
  /** Last type index passed through GetBattlegroundInfo; stock calls this before GetBattlefieldInfo. */
  #selectedBattleground = 1;
  /** 3.24 (11.11): the sorted battleground type list behind the 1-based indices (FrameXmlBattlegroundRules.ts). */
  readonly #battlegroundTypeList = new FrameXmlBattlegroundTypeList();
  /** 3.24: the client's one battlefield list — type, battlemaster, instances, selection (FrameXmlBattlefieldList.ts). */
  readonly battlefieldListState = new FrameXmlBattlefieldListState();
  /** 3.13: the gossip POI last seen alive (GossipPoi.ts), so its end is one WORLD_MAP_UPDATE. */
  #gossipPoi: GossipPoiMark | undefined;
  /** 3.24: the GM ticket C API and events behind stock HelpFrame (FrameXmlHelp.ts). */
  readonly help = new FrameXmlHelpModel({
    world: () => this.#context.world(),
    uiError: (key) => { this.#pump?.fire("UI_ERROR_MESSAGE", globalString(key) ?? key); },
  });
  /** 3.24: the Wintergrasp queue behind the stock queue eye (FrameXmlWorldPvpQueue.ts). */
  readonly worldPvp = new FrameXmlWorldPvpModel({
    world: () => this.#context.world(),
    area: (id) => (id > 0 ? this.#context.areaRecord?.(id) : undefined),
    currentAreaId: () => {
      const area = this.#context.currentAreaId?.() ?? 0;
      return area > 0 ? area : this.#context.world()?.worldStateContext?.areaId ?? 0;
    },
  });
  /** A battlemaster list is valid only for the world/session that delivered it. */
  #arenaListWorld: WorldClient | undefined;
  #arenaListReference: BattlefieldList | undefined;
  #arenaListFresh = false;
  #arenaWasPublished = false;
  #arenaClosing = false;
  /** Only the first attach may adopt a list that arrived before FrameXML mounted. */
  #arenaInitialAttach = true;
  /**
   * When each SMSG_BATTLEFIELD_STATUS snapshot (a fresh object per packet) was first read, on the
   * monotonic clock: its clocks are the server's at send time and count on from there.
   */
  readonly #battlefieldStatusSeen = new WeakMap<object, number>();
  readonly #collapsedFactionIds = new Set<number>();
  /** Quest ids explicitly removed from the client-local watch list. An empty set means "all". */
  readonly #unwatchedQuestIds = new Set<number>();
  #spellEntriesCache: readonly { id: number; slot: number }[] | undefined;
  #spellEntriesCacheWorld: WorldClient | undefined;
  #spellEntriesCacheKnown: unknown;
  #spellEntriesCacheTabs: readonly FrameXmlSpellTabInfo[] | undefined;
  #spellCvars = new Map<string, boolean>([["showallspellranks", false]]);
  #health = -1;
  #money: number | undefined;
  #power = -1;
  #powerMax = -1;
  #powerType = -1;
  /** Last selected target identity published to FrameXML; selection itself has no EventBus edge. */
  #targetGuid: bigint | undefined;
  #targetName = "";
  /** Last target-of-target identity published; the source is current target's UNIT_FIELD_TARGET. */
  #targetTargetGuid: bigint | undefined;
  #targetTargetName = "";
  /** Last focus identity published; focus is client state and has no world EventBus edge. */
  #focusGuid: bigint | undefined;
  #focusName = "";
  /** Last pet object identity published to FrameXML; the authoritative token is petSpells.guid. */
  #petGuid: bigint | undefined;
  #petName = "";
  /** The current four-slot non-raid group shape, used only to publish membership edges. */
  #partySignature = "";
  /** Last world location tuple whose zone edge was published; primitive fields avoid rAF objects. */
  #zoneKnown = false;
  #zoneMapId: number | undefined;
  #zoneId: number | undefined;
  #areaId: number | undefined;
  /** Last sampled WorldMapArea id used to refresh WatchFrame's current-map POI filter. */
  #worldMapAreaKnown = false;
  #worldMapAreaId: number | undefined;
  /**
   * The numeric location can stay fixed while AreaClient fills its cache later. Keep the resolved
   * primitive shape separately so that nil -> known and label/PvP changes still publish one edge;
   * primitive fields also avoid retaining or allocating a per-frame snapshot object here.
   */
  /** The zone and sub-zone names last published, "" for none — the two texts the client compares. */
  #zoneText = "";
  #zoneSubZoneText = "";
  /** Last aura/metadata shape handed to FrameXML, sampled on the existing 60 ms poll. */
  #auraSignature = "";
  /** The selected target's aura shape; target transitions seed this so the next poll is quiet. */
  #targetAuraSignature = "";
  /** The current focus's aura shape; focus transitions seed this so the next poll is quiet. */
  #focusAuraSignature = "";
  /** The current target-of-target aura shape; transitions seed this so the next poll is quiet. */
  #targetTargetAuraSignature = "";
  /** The pet aura shape; pet bar/object transitions seed this so the next poll is quiet. */
  #petAuraSignature = "";
  /** Local line IDs are only for FrameXML links; the wire packet has no line ID. */
  #chatLineId = 0;
  /** `GetChatWindowChannels(1)` as last announced with UPDATE_CHAT_WINDOWS (`#chatWindowsUpdated`). */
  #chatWindowsSignature = "";
  /** The chat cache's SHOWN flags as the stock frames wrote them (`setChatWindowShown`); per attach. */
  readonly #chatWindowShown = new Map<number, boolean>();
  /**
   * The chat cache's colours (FrameXmlChatColors.ts), scoped like the client's per-character cache:
   * a `ChangeChatColor` outlives `/reload`, whose remount builds a new seam.
   */
  readonly chatColors = new FrameXmlChatColors(() => {
    const world = this.#context.world();
    const self = world?.state.selfGuid;
    return self === undefined ? undefined : JSON.stringify([world?.realmName ?? "", self.toString()]);
  });
  /** The settled world pick last announced with UPDATE_MOUSEOVER_UNIT. */
  #mouseoverGuid: bigint | undefined;
  /** Minimap indicator shapes, sampled on the 60 ms poll: tracking, mail, LFG eye, difficulty. */
  #trackingSignature = "";
  #mailSignature = "";
  /** What the last MSG_QUERY_NEXT_MAIL_TIME was asked against; see `#queryPendingMail`. */
  #mailQueryWorld: WorldClient | undefined;
  #mailNotice: unknown;
  #mailboxOpen = false;
  #lfgSignature = "";
  #instanceSignature = "";
  /** The world deletes a cast before emitting STOP; retain only its identity until that edge. */
  readonly #castStates = new Map<bigint, LiveCastState>();

  constructor(context: LiveWorldSeamContext) {
    this.#context = context;
    this.calendar = new LiveFrameXmlCalendar(context.world, context.monotonic);
    this.lfd = new FrameXmlLfdModel({
      world: () => context.world(),
      catalog: () => context.lfgCatalog?.(),
      playerLevel: () => this.unitLevel("player") ?? 0,
      playerClassId: () => {
        const player = this.#self();
        return player ? unitField.classId(player) : undefined;
      },
      playerName: () => this.unitName("player"),
      playerGuid: () => context.world()?.state.selfGuid,
      playerFaction: () => {
        const faction = this.unitFactionGroup("player");
        return faction === "Alliance" || faction === "Horde" ? faction : undefined;
      },
      partyMemberCount: () => this.partyMemberCount(),
      raidMemberCount: () => this.raidMemberCount(),
      isPartyLeader: () => this.isPartyLeader(),
      inDungeonInstance: () => this.instanceInfo()?.[1] === "party",
      item: (entry) => {
        const metadata = context.itemInfo?.(entry);
        return metadata && metadata.name.length > 0
          ? { name: metadata.name, texture: context.itemTexture?.(entry) ?? metadata.texture, quality: metadata.quality }
          : undefined;
      },
      // 3.55: the reward's picture by its display id, and the cache request for its name (FrameXmlLfd.ts).
      displayIcon: (displayId) => context.lootHost?.displayIcon?.(displayId),
      prefetchItems: (itemIds, onChanged) => context.prefetchQuestMetadata?.(itemIds, [], onChanged),
      monotonic: () => context.monotonic(),
      // The 2.09 boss table: GetLFGProposal's encounter counts and GetLFGProposalEncounter.
      dungeonEncounters: frameXmlLiveDungeonEncounters,
    });
    this.popups = new FrameXmlPopupsModel(frameXmlPopupsLiveContext({
      world: () => context.world(),
      self: () => this.#self(),
      unitGuid: (unit) => this.#unitGuid(unit),
      playerLevel: () => this.unitLevel("player") ?? 0,
      spellName: (id) => context.spell(id)?.name,
      // DELETE_ITEM_CONFIRM names the stock cursor's item as #itemLink does (the realm's template,
      // else the client metadata); the native "Destroy" («Разрушить») picks a bag item up onto the same cursor,
      // unless the letter or the trade holds it (pickupContainerItem's rule).
      cursorItem: () => {
        const source = this.#cursorSource();
        if (!source?.item) return undefined;
        const entry = entryOf(source.item);
        const template = this.#itemTemplate(context.world(), entry);
        const metadata = context.itemInfo?.(entry);
        return {
          bag: source.bag, slot: source.slot,
          name: (template?.found ? template.name : metadata?.name) ?? "",
          quality: (template?.found ? template.quality : metadata?.quality) ?? 1,
        };
      },
      pickupItem: (bag, slot) => {
        const world = context.world();
        const inventory = world && typeof world.state.objects?.get === "function" ? playerInventory(world.state) : undefined;
        const source = inventory && slotAt(inventory, bag, slot);
        if (!source?.item || source.guid === 0n || this.mail.attached(source.guid) || this.trade.offered(source.guid)) return false;
        this.#setCursor(source);
        return this.#cursorSource() !== undefined;
      },
      clearCursor: () => this.clearCursor(),
      // Older seam doubles omit the clock; the world stamps its requests with performance.now().
      monotonic: () => (typeof context.monotonic === "function" ? context.monotonic() : performance.now()),
    }));
    this.loot = new FrameXmlLootModel({
      world: () => context.world(),
      item: (entry) => context.itemInfo?.(entry),
      displayIcon: (displayId) => context.lootHost?.displayIcon?.(displayId),
      randomName: (name, randomId) => this.#randomName(name, randomId), // 06.11 (3.12)
      playerLevel: () => this.unitLevel("player") ?? 0,
      autoLootDefault: () => context.lootHost?.autoLootDefault?.() ?? false,
      autoLootModifier: () => context.lootHost?.autoLootModifier?.() ?? false,
      playSound: (name) => this.playSound(name),
    });
    const socialAreas = frameXmlSocialAreaLookup(() => context.mapSource?.metadata());
    this.friends = new FrameXmlFriendsModel({
      world: () => context.world(),
      playerGuid: () => context.world()?.state.selfGuid,
      playerName: () => this.unitName("player"),
      // PLAYER_GUILDID/PLAYER_GUILDRANK are PUBLIC fields: the player's and any visible player's.
      // A player object whose PLAYER_GUILDID is 0 (or absent: a create block omits zero fields) is
      // «in no guild» — /gquit and a kick zero it; undefined means «no such player object».
      unitGuild: (unit) => {
        const object = this.#unit(unit);
        if (object?.typeId !== TYPEID_PLAYER) return undefined;
        const guildId = readField(object, "PLAYER_GUILDID") ?? 0;
        return guildId > 0 ? { guildId, rankId: readField(object, "PLAYER_GUILDRANK") ?? 0 } : { guildId: 0, rankId: 0 };
      },
      areaName: socialAreas.areaName,
      mapInfo: socialAreas.mapInfo,
      classInfo: (classId, female) => { // L3-review: `female` (0x7159e0's sex)
        const token = classFileName(classId);
        return token === undefined ? undefined : [className(classId, female), token];
      },
      // L3-review: `female` (0x715970's sex)
      raceName: (raceId, female) => raceFileName(raceId) === undefined ? undefined : raceName(raceId, female),
      female: (guid) => this.#nameFemale(guid), // L3-review
      memberFacts: (guid) => {
        const world = context.world();
        const stats = world?.partyStats.get(guid);
        const object = world?.state.objects.get(guid);
        // 06.11 (9.05): out of sight the class is the name answer's, as GetRaidRosterInfo 0x573690 reads it.
        const cachedClass = object ? undefined : world?.names?.details?.(guid)?.classId;
        return {
          level: stats?.level ?? (object ? unitField.level(object) : undefined),
          classId: object ? unitField.classId(object) : cachedClass === 0 ? undefined : cachedClass,
          areaId: stats?.zoneId,
          dead: object ? isWorldObjectDead(object) : undefined,
        };
      },
      monotonic: () => context.monotonic(),
    });
    // Mail and trade share this seam's one bag cursor: a stock bag click picks an item up, and the
    // attachment/trade slot takes it from the same GUID-checked source (#cursorSource).
    {
      const carried = (guid: bigint): ItemSlotState | undefined => {
        const world = context.world();
        const inventory = world && typeof world.state.objects?.get === "function"
          ? playerInventory(world.state) : undefined;
        return inventory
          ? [...inventory.backpack, ...inventory.bags.flatMap((bag) => bag.slots)]
            .find((slot) => slot.guid === guid && slot.item !== undefined)
          : undefined;
      };
      const cursorItem = (): { guid: bigint; bag: number; slot: number } | undefined => {
        const source = this.#cursorSource();
        return source ? { guid: source.guid, bag: source.bag, slot: source.slot } : undefined;
      };
      const shared = {
        item: (entry: number) => context.itemInfo?.(entry),
        itemLink: (guid: bigint) => this.#itemLink(carried(guid)?.item),
        // 06.11 (3.12): the windows name items with their random suffix and link at the player's level.
        randomName: (name: string, randomId: number) => this.#randomName(name, randomId),
        itemRandomId: (guid: bigint) => { const item = carried(guid)?.item; return item ? itemObjectNameRandom(item) : 0; },
        playerLevel: () => this.#playerLevel(),
        cursorItem,
        clearCursor: () => this.clearCursor(),
        pickupItem: (guid: bigint) => { const slot = carried(guid); if (slot) this.#setCursor(slot); },
        prefetchItems: (entries: readonly number[], onChanged: () => void) =>
          context.prefetchQuestMetadata?.(entries, [], onChanged),
        // An attachment or offer moved: repaint the carried bags' lock state (containerItemInfo).
        locksChanged: () => {
          for (const id of [0, 1, 2, 3, 4]) this.#pump?.fire(FRAMEXML_SEAM_EVENTS.bagUpdate, id);
        },
      };
      this.mail = new FrameXmlMailModel({
        ...shared,
        world: () => context.world(),
        itemObject: (guid) => {
          const slot = carried(guid);
          return slot?.item
            ? { entry: entryOf(slot.item), count: stackCount(slot), randomPropertyId: itemObjectNameRandom(slot.item) }
            : undefined;
        },
        creatureName: (entry) => context.creatureInfo?.(entry)?.name,
        // 5.28 (15.11): GetInboxText's body sources (FrameXmlMailTextLive.ts).
        mailText: frameXmlLiveMailTextSource((text) => this.#questText(text), (name) => this.getCVar(name)),
      });
      this.trade = new FrameXmlTradeModel({
        ...shared,
        world: () => context.world(),
        displayIcon: (displayId) => context.lootHost?.displayIcon?.(displayId),
        itemPosition: (guid) => {
          const slot = carried(guid);
          return slot ? { bag: slot.bag, slot: slot.slot } : undefined;
        },
        spellName: (id) => context.spell(id)?.name,
        // TRADE_POTENTIAL_BIND_ENCHANT (2.05): the item object and the played time the client counts in.
        potentialBindEnchant: (guid) => {
          const world = context.world();
          return tradePotentialBindEnchant(world?.state.objects.get(guid), world?.playedSecondsNow?.(context.monotonic()),
            sessionEnchantFlags);
        },
      });
    }
    // The stock auction house's sell slot takes from the same carried bags and bag cursor.
    this.auction = createLiveFrameXmlAuction({
      world: () => context.world(),
      itemInfo: (entry) => context.itemInfo?.(entry),
      itemTexture: (entry) => context.itemTexture?.(entry),
      prefetchItems: (itemIds, spellIds, onChanged) => context.prefetchQuestMetadata?.(itemIds, spellIds, onChanged),
      cursorSource: () => this.#cursorSource(),
      setCursor: (slot) => this.#setCursor(slot),
      clearCursor: () => this.clearCursor(),
      itemLink: (item) => this.#itemLink(item),
      randomName: (name, randomId) => this.#randomName(name, randomId), // 06.11 (3.12)
      playerLevel: () => this.unitLevel("player") ?? 0,
      playerClassRace: () => {
        const player = this.#self();
        return player ? { classId: unitField.classId(player), raceId: unitField.race(player) } : undefined;
      },
      locksChanged: () => { for (const id of [0, 1, 2, 3, 4]) this.#pump?.fire(FRAMEXML_SEAM_EVENTS.bagUpdate, id); },
    });
    // The stock guild bank deposits from and withdraws into the same bags and bag cursor.
    this.guildBank = createLiveFrameXmlGuildBank({
      world: () => context.world(),
      itemInfo: (entry) => context.itemInfo?.(entry),
      itemTexture: (entry) => context.itemTexture?.(entry),
      prefetchItems: (itemIds, spellIds, onChanged) => context.prefetchQuestMetadata?.(itemIds, spellIds, onChanged),
      cursorSource: () => this.#cursorSource(),
      clearCursor: () => this.clearCursor(),
      playerLevel: () => this.unitLevel("player") ?? 0,
      macroItemIcon: (index) => this.macros.itemIcon(index),
      randomName: (name, randomId) => this.#randomName(name, randomId), // 06.11 (3.12)
    });
    // Stock socketing reads the same equipment, carried slots and bag cursor (FrameXmlSocketLive.ts).
    this.socket = createLiveFrameXmlSocket({
      world: () => context.world(),
      equipment: (slot) => this.#equipmentSlot("player", slot),
      container: (bag, slot) => this.#liveContainerSlot(bag, slot),
      cursorSource: () => this.#cursorSource(),
      setCursor: (slot) => this.#setCursor(slot),
      clearCursor: () => this.clearCursor(),
      itemInfo: (entry) => context.itemInfo?.(entry),
      itemTexture: (entry) => context.itemTexture?.(entry),
      prefetchItems: (itemIds, spellIds, onChanged) => context.prefetchQuestMetadata?.(itemIds, spellIds, onChanged),
      locksChanged: () => { for (const id of [0, 1, 2, 3, 4]) this.#pump?.fire(FRAMEXML_SEAM_EVENTS.bagUpdate, id); },
      randomName: (name, randomId) => this.#randomName(name, randomId), // 06.11 (3.12)
      now: () => context.monotonic() / 1000,
    });
    // Inspection: the unit the stock frame names, the inspection maps and the talent trees (FrameXmlInspectLive.ts).
    this.inspect = createLiveFrameXmlInspect({
      world: () => context.world(),
      unitObject: (unit) => this.#unit(unit),
      canAttack: (unit) => this.unitCanAttack("player", unit),
      itemInfo: (entry) => context.itemInfo?.(entry),
      itemTexture: (entry) => context.itemTexture?.(entry),
      prefetchItems: (itemIds, spellIds, onChanged) => context.prefetchQuestMetadata?.(itemIds, spellIds, onChanged),
      talentMetadata: () => context.talentMetadata?.(),
    });
    // The barber chair: the player's appearance bytes and the gateway's barber tables (FrameXmlBarberLive.ts).
    ({ model: this.barber, prepare: this.barberPrepare } = createLiveFrameXmlBarber({ world: () => context.world() }));
    // The glyph sockets: the player's glyph fields, the talents packet and the gateway's glyph tables.
    this.glyphs = createLiveFrameXmlGlyphs({
      world: () => context.world(),
      spellName: (spellId) => this.spellInfo(spellId)?.[0],
    }).model;
    // The title picker: the chosen/known title fields, the sex byte and the gateway's CharTitles rows.
    this.titles = createLiveFrameXmlTitles({ world: () => context.world() }).model;
    // The equipment manager: WorldClient's sets, the bags for where each piece is, the worn pictures, the macro icons.
    this.equipmentSets = createLiveFrameXmlEquipmentSets({
      world: () => context.world(),
      itemTexture: (entry) => this.#itemTexture(entry),
      macroIcon: (index) => this.macros.icon(index),
      macroIconCount: () => this.macros.iconCount(),
    });
    // The pet page's companions: the known mount/critter spells, the player's mount aura and the
    // critters it summoned (FrameXmlCompanions.ts). Skill lines answer only once the catalog is
    // ready, so a spell without rows is «none», not «not yet».
    this.companions = new FrameXmlCompanionModel({
      knownSpells: () => context.world()?.knownSpells,
      spell: (id) => context.spell(id),
      skillLines: (id) => {
        const ready = context.skillMetadata ? context.skillMetadata()?.ready === true : true;
        return ready ? (context.spellAbilities?.(id) ?? []).map((row) => row.skillLine) : undefined;
      },
      mounted: () => frameXmlUnitMounted(this.#self()),
      hasAura: (spellId) => {
        const world = context.world();
        const guid = world?.state.selfGuid;
        if (!world || guid === undefined) return false;
        const auras = world.auras?.get(guid);
        if (auras) {
          for (const aura of auras.values()) if (aura.spellId === spellId) return true;
          return false;
        }
        return typeof world.aurasFor === "function" && world.aurasFor(guid).some((aura) => aura.spellId === spellId);
      },
      forEachSummon: (visit) => {
        const world = context.world();
        const self = world?.state.selfGuid;
        if (!world || self === undefined || typeof world.state.objects?.values !== "function") return;
        for (const object of world.state.objects.values()) {
          // TYPEID_UNIT: a critter is a creature; the player's own object names nobody as its summoner.
          if (object.typeId !== 3 || readField(object, "UNIT_FIELD_SUMMONEDBY") !== self) continue;
          const spellId = readField(object, "UNIT_CREATED_BY_SPELL");
          if (spellId !== undefined && spellId > 0) visit(spellId, object.guid);
        }
      },
      cast: (spellId) => context.castSpell(spellId),
      dismissCritter: (guid) => context.world()?.dismissCritter?.(guid),
      // GetSpellCooldown's answer by spell id: a book slot number and a spell id share one numeric argument in
      // `spellCooldown`, and a mount's id can be a valid slot. 3.47 (12.10): Wow.exe 0x0053e490 asks 0x00809000
      // like it (`#spellCooldownAnswer`), not the bare snapshot this read before.
      cooldown: (spellId) => this.#spellCooldownAnswer(spellId),
      pickup: (spellId, type, index) => this.cursor.pickupCompanion(spellId, type, index),
      locale: () => this.locale,
    });
    // The professions read the same skills, recipes and carried slots as ui/Professions.ts.
    this.tradeSkill = createLiveFrameXmlTradeSkill(context);
    // Currencies: PLAYER_FIELD_KNOWN_CURRENCIES, the token slots and the item cache's names.
    this.currency = createLiveFrameXmlCurrency(context);
    // Arena opponents: the players in sight on the other arena team, and their pets.
    this.arena = new FrameXmlArenaOpponents({
      world: () => context.world(), spell: (id) => context.spell(id), monotonic: () => context.monotonic(),
    });
    this.achievement = createLiveFrameXmlAchievement(() => context.world(), () => this.unitFactionGroup("player"));
    // Macros and key bindings: this client's own stores, which the native windows write too.
    this.macros = new FrameXmlMacroModel({
      store: context.macroStore ?? createFrameXmlMemoryMacroStore(),
      ...(context.macroIcons ? { icons: context.macroIcons } : {}),
      placeOnActionBar: (slot, macro) => {
        const world = context.world();
        if (!world) return false;
        world.setActionButton(slot - 1, macro, ACTION_BUTTON_MACRO);
        return true;
      },
      shownIcon: (body) => this.#macroShownIcon(body), // 1.14 (11.11)
    });
    this.keyBindings = new FrameXmlBindingModel(context.runBinding ? { runAction: context.runBinding } : {});
    // The extra bars live on the server (3.32): PLAYER_FIELD_BYTES byte 2, CMSG_SET_ACTIONBAR_TOGGLES.
    this.options = context.settingsCVar ? createFrameXmlOptionsModel(context.settingsCVar, {
      toggles: () => {
        const self = this.#self();
        const bits = self ? readByte(self, "PLAYER_FIELD_BYTES", 2) : undefined;
        return bits === undefined ? undefined : bits & 0x0f;
      },
      send: (bars) => context.world()?.setActionBarToggles?.(bars),
    }) : undefined;
    this.map = new FrameXmlMap(context.mapSource ?? { metadata: () => undefined, location: () => undefined });
    // Totems, the hit indicator and the weapon imbues: the world's packet records and the same
    // unit-token resolution the unit frames use; totem spell names are fetched outside C-API reads.
    this.hudMechanics = new FrameXmlHudMechanicsLive({
      world: () => context.world(),
      store: () => context.store(),
      monotonic: () => context.monotonic(),
      spell: (id) => context.spell(id),
      unitGuid: (unit) => this.#unitGuid(unit),
      prefetchSpells: (ids, onLoaded) => ensureSpellNames(ids, onLoaded),
    });
    this.castEvents = new FrameXmlCastEventsLive({
      spell: (id) => context.spell(id),
      castUnit: (guid) => this.#castUnit(guid),
      castUnits: (guid) => this.#castUnits(guid), // 3.02: every token
      book: () => (context.world()?.knownSpells ?? []).map((known) => context.spell(known.id)),
      // Test worlds stand in for parts of WorldClient; a missing table is no aura and no cast.
      auras: (guid) => context.world()?.auras?.get(guid),
      cast: (guid) => context.world()?.casts?.get(guid),
      guidName: (guid) => {
        const world = context.world();
        if (!world) return undefined;
        return this.#targetNameFor(world.state?.objects?.get(guid)) ?? world.names?.get(guid);
      },
      selection: () => this.#target()?.guid,
    });
    // 06.11: UNKNOWNOBJECT in the client's words, as 0x0074d750 reads it.
    const globalStringOf = context.globalString;
    if (globalStringOf) this.castEvents.useGlobalStrings(globalStringOf);
    this.multiCast = new FrameXmlMultiCastLive({
      world: () => context.world(),
      spell: (id) => context.spell(id),
      castSpell: (id) => context.castSpell(id),
    });
    this.combatLog = new FrameXmlCombatLogLive({
      world: () => context.world(),
      spell: (id) => context.spell(id),
      prefetchSpells: (ids) => ensureSpellNames(ids),
      name: (guid) => {
        const world = context.world();
        if (!world) return undefined;
        return this.#targetNameFor(world.state?.objects?.get(guid)) ?? world.names?.get(guid);
      },
      reaction: (object) => {
        const self = this.#self();
        return self ? context.reaction?.(self, object) : undefined;
      },
      targetGuid: () => this.#target()?.guid,
      focusGuid: () => this.#focus()?.guid,
      failureText: (spellId, result) => spellFailureText({ castCount: 0, spellId, result }),
      stateEvents: () => context.store()?.events,
      ...(context.globalString ? { globalString: context.globalString } : {}),
      ...(context.reputationName ? { reputationName: context.reputationName } : {}),
    });
    // The pet bar: WorldClient's pet packet, timers and swing, the same unit tokens for a target.
    this.petActions = new FrameXmlPetActionBarLive({
      world: () => context.world(),
      monotonic: () => context.monotonic(),
      spell: (id) => context.spell(id),
      unitGuid: (unit) => this.#unitGuid(unit),
      prefetchSpells: (ids, onLoaded) => ensureSpellNames(ids, onLoaded),
    });
    // 11.02-IF: the possess bar over the same world and pet bar model; the seam's own bonus-bar edge.
    this.possess = new FrameXmlPossessModel({
      world: () => context.world(),
      spell: (id) => context.spell(id),
      prefetchSpells: (ids) => ensureSpellNames(ids), // 04.11
      unitGuid: (unit) => this.#unitGuid(unit),
      petBar: () => this.petActions,
      bonusBarChanged: () => this.#reconcileBonusActionBar(),
      vehicles: () => (context.vehicles ?? vehicleCatalog)(), // 11.02-F2
    });
    // 11.02-F2: the vehicle C API and events over the same world and the vehicle tables.
    this.vehicle = new FrameXmlVehicleModel({
      world: () => context.world(),
      catalog: () => (context.vehicles ?? vehicleCatalog)(),
      unitGuid: (unit) => this.#unitGuid(unit),
      partyGuids: () => {
        const group = context.world()?.group;
        if (!group || (group.groupType & GROUPTYPE_RAID) !== 0 || group.members.length === 0) return NO_PARTY_GUIDS;
        return group.members.slice(0, 4).map((member) => member.guid);
      },
      nameOf: (guid) => {
        const world = context.world();
        const object = world?.state.objects.get(guid);
        return (object ? this.#targetNameFor(object) : undefined) ?? world?.names.get(guid);
      },
    });
    // 11.02-E: the aim over the same world and tables; the pitch is the movement code's (game/VehicleAim.ts).
    this.vehicleAim = new FrameXmlVehicleAimModel({
      world: () => context.world(),
      catalog: () => (context.vehicles ?? vehicleCatalog)(),
    });
    // L17 3.09: the pet rename's ruRU declensions over the same world.
    this.petDeclension = new FrameXmlPetDeclensionModel({ world: () => context.world(), locale: () => this.locale });
    ({
      gossip: this.gossip, bank: this.bank, taxi: this.taxi, itemText: this.itemText,
      tabard: this.tabard, registrar: this.registrar, petition: this.petition, stable: this.stable,
    } = createLiveFrameXmlNpcWindows({
      world: () => context.world(),
      unitName: (unit) => this.unitName(unit),
      unitClassName: (unit) => this.unitClass(unit)?.[0],
      unitRaceName: (unit) => this.unitRace(unit)?.[0],
      unitSex: (unit) => this.unitSex(unit),
      unitFlags: (unit) => {
        const player = unit === "player" ? this.#self() : undefined;
        return player ? unitField.flags(player) : undefined;
      },
      playerFaction: () => {
        const faction = this.unitFactionGroup("player");
        return faction === "Alliance" || faction === "Horde" ? faction : undefined;
      },
      itemTemplate: (entry) => {
        const template = this.#itemTemplate(context.world(), entry);
        return template?.found ? template : undefined;
      },
      itemAppearance: (entry) =>
        `${this.#itemTemplate(context.world(), entry)?.quality ?? ""}:${this.#itemTexture(entry) ?? ""}`,
      questLog: () => this.#questRows().map((row) => ({
        questId: row.questId, complete: (row.state & QUEST_STATE_COMPLETE) !== 0,
      })),
      questTrivial: (level) => {
        const playerLevel = this.unitLevel("player");
        return frameXmlQuestTrivial(level, playerLevel, questGreenRange(playerLevel));
      },
      containerSlot: (bagId, slot) => this.#liveContainerSlot(bagId, slot),
      cursorSlot: () => this.#cursorSource(),
      clickBankSlot: (bag, slot) => this.clickNativeBankSlot(bag, slot),
      clearCursor: () => this.clearCursor(),
      continent: (mapId) => frameXmlTaxiMapBounds(
        context.mapSource?.metadata()?.continents?.find((row) => row.mapId === mapId),
        context.mapSource?.metadata()?.mapAreas.find((area) => area.mapId === mapId && area.areaId === 0)),
      mapTransforms: () => context.mapSource?.metadata()?.transforms,
      itemTexture: (entry) => this.#itemTexture(entry),
    }));
    this.services = createFrameXmlServices({
      sendMailItems: () => this.#sendMailItems(),
      stableService: () => {
        const world = context.world();
        const stable = world?.stable;
        return stable && world?.stableMasterGuid !== 0n && world?.stableMasterGuid === stable.npcGuid
          ? { masterGuid: stable.npcGuid, slotsOwned: stable.stableSlots } : undefined;
      },
      stableSlotPrice: (owned) => context.stableSlotPrice?.(owned),
    });
    this.worldStates = new FrameXmlWorldStates(() => context.worldStateUi?.(), () => {
      const world = context.world();
      const location = world?.worldStateContext;
      if (!world || !location) return undefined;
      const serverTime = world.currentServerTime?.(context.monotonic());
      return { ...location, phaseMask: world.phaseMask, states: world.worldStates,
        ...(serverTime === undefined ? {} : { serverTime }) };
    });
    this.threat = new FrameXmlThreatModel({
      world: () => context.world(),
      unitGuid: (unit) => this.#unitGuid(unit),
      inInstance: () => {
        const type = this.instanceInfo()?.[1];
        return type === "party" || type === "raid";
      },
      inGroup: () => this.partyMemberCount() > 0 || this.raidMemberCount() > 0,
    });
    this.questAbandon = new FrameXmlQuestAbandonModel({
      selection: () => this.#questSelectionIndex(),
      entry: (index) => {
        const entry = this.#questAt(index);
        return entry ? { slot: entry.slot, questId: entry.questId } : undefined;
      },
      locate: (questId) => {
        const entry = this.#questRows().find((row) => row.questId === questId);
        return entry ? { slot: entry.slot, questId: entry.questId } : undefined;
      },
      title: (questId) => this.#questTemplateById(questId)?.title,
      questItems: (questId) => {
        const template = this.#questTemplateById(questId);
        return template ? [template.startItem, ...template.itemObjectives.map((objective) => objective.itemId)] : undefined;
      },
      carriedItems: () => {
        const inventory = this.#inventoryOf(context.world());
        if (!inventory) return undefined;
        const entries = new Set<number>();
        for (const slot of [...inventory.backpack, ...inventory.keyring, ...inventory.bags.flatMap((bag) => bag.slots)]) {
          if (slot.item) entries.add(entryOf(slot.item));
        }
        return entries;
      },
      abandon: (entry) => context.world()?.abandonQuest(entry.slot),
    });
    this.mechanics = new FrameXmlMechanicsModel({
      world: () => context.world(),
      self: () => this.#self(),
      spell: (id) => context.spell(id),
    });
    const monotonic = (): number => (typeof context.monotonic === "function" ? context.monotonic() : performance.now());
    this.pvpFlag = new FrameXmlPvpFlagModel({
      flags: () => this.#playerFlags(),
      now: monotonic,
      togglePvp: (enable) => context.world()?.togglePvp(enable),
    });
    this.scoreboard = new FrameXmlBattlefieldScoreModel({
      world: () => context.world(), now: monotonic, worldStateUi: () => context.worldStateUi?.(),
    });
    // L3 5.25: acts only while stock owns the confirmations (the AREA_SPIRIT_HEAL dialog is stock's).
    this.areaSpiritHealer = new FrameXmlAreaSpiritHealerModel(frameXmlAreaSpiritHealerLiveContext({
      world: () => context.world(),
      self: () => this.#self(),
      reaction: (self, other) => context.reaction?.(self, other),
      owned: () => this.popups.popupsOwned,
      monotonic: () => context.monotonic(),
    }));
    this.encounters = new FrameXmlEncounters({ events: () => context.world()?.events });
    const creatureTemplate = (object: WorldObjectState) => {
      const entry = frameXmlCreatureEntry(object);
      return entry === undefined ? undefined : context.world()?.creatureTemplates.get(entry);
    };
    this.creatureTypes = {
      type: (unit) => {
        const object = this.#unit(unit);
        return object ? frameXmlUnitCreatureType(object, creatureTemplate(object), context.creatureTypes?.table()) : undefined;
      },
      family: (unit) => {
        const names = context.creatureTypes?.table();
        if (!names) return undefined;
        const object = this.#unit(unit);
        return (object ? frameXmlUnitCreatureFamily(object, creatureTemplate(object), names) : undefined) ?? null;
      },
    };
    this.worldEvents = new FrameXmlWorldEvents({
      self: () => this.#self(),
      object: (guid) => context.world()?.state.objects.get(guid),
      pet: () => this.#pet(),
      group: () => context.world()?.group,
    });
    this.difficulty = new FrameXmlDifficultyModel({
      world: () => context.world(),
      instanceType: () => {
        const mapId = context.world()?.mapId;
        return mapId === undefined ? undefined : context.mapSource?.metadata()?.maps.find((row) => row.id === mapId)?.instanceType;
      },
      inArena: () => this.arena.inArena(),
    });
    this.talentGroup = new FrameXmlTalentGroupModel({
      talents: () => {
        const talents = context.world()?.talents;
        return talents ? { activeSpec: talents.activeSpec, specCount: talents.specs.length } : undefined;
      },
      castSpell: (id) => context.castSpell(id),
    });
    this.talentPreview = new FrameXmlTalentPreviewModel({
      snapshot: (pet) => pet ? this.#talentResolvers.petTalentSnapshot() : this.#talentResolvers.talentSnapshot(),
      packet: (pet) => pet ? context.world()?.petTalents : context.world()?.talents,
      learn: (pet, talents) => {
        const world = context.world();
        if (!world) return;
        if (!pet) { world.learnPreviewTalents(talents); return; }
        const guid = world.petSpells?.guid;
        if (guid !== undefined && guid !== 0n) world.learnPetTalents(guid, talents);
      },
    });
    this.support = new FrameXmlSupportModel(() => context.world());
    this.questShare = new FrameXmlQuestShareModel({
      questIdAt: (index) => this.#questAt(index === 0 ? undefined : index)?.questId,
      questFlags: (questId) => this.#questTemplateById(questId)?.flags,
      hasPlayer: () => this.#self() !== undefined,
      partyMemberCount: () => this.partyMemberCount(),
      raidMemberCount: () => this.raidMemberCount(),
      share: (questId) => context.world()?.shareQuest(questId),
      cachedName: (guid) => context.world()?.names.get(guid),
    });
    this.serverPrompts = new FrameXmlServerPromptsModel({ world: () => context.world(), monotonic: () => context.monotonic() });
    const questAreas = frameXmlSocialAreaLookup(() => context.mapSource?.metadata());
    this.questLog = createLiveFrameXmlQuestLog({
      world: () => context.world(), rows: () => this.#questRows(), template: (id) => this.#questTemplateById(id),
      playerLevel: () => this.unitLevel("player"), areaName: questAreas.areaName, names: context.questLogNames,
      itemLink: (entry) => this.itemInfo(entry)?.[1], itemTexture: (entry) => this.#itemTexture(entry),
      itemCooldown: (entry) => this.itemCooldown(entry),
    });
    // 3.13c: the quest POI C API over the POI responses and the displayed map (FrameXmlQuestPoi.ts).
    this.questPoi = new FrameXmlQuestPoiModel({
      enabled: () => this.getCVar("questPOI") !== "0",
      quests: () => this.#questPoiQuests(),
      blobs: (questId) => context.world()?.questPoi?.get(questId),
      point: (blob, x, y) => this.map.questPoiPoint(blob, x, y),
      mapReady: () => this.map.hasAreaData,
      fallbackArea: () => this.#resolvedWorldMapAreaId(),
      player: () => this.#self()?.position,
      leaderBoardLine: (logIndex, poiIndex) => this.#questPoiLeaderBoard(logIndex, poiIndex),
      // 3.13d (L6): the icon spread's map size and the POIShiftComplete CVar (FrameXmlQuestPoiLayout.ts).
      mapWidthYards: () => this.map.questPoiMapWidth(),
      shiftComplete: () => questPoiShiftComplete(this.getCVar("POIShiftComplete")),
      // 3.58 (24.10): GetQuestWorldMapAreaID (FrameXmlQuestPoiMapArea.ts, Wow.exe 0x005e2b60).
      worldMapArea: (questId) => frameXmlQuestWorldMapArea({
        quests: () => this.#questPoiQuests(),
        blobs: (id) => context.world()?.questPoi?.get(id),
        player: () => this.#self()?.position,
        currentMapArea: () => this.map.questCurrentMapArea(),
        mapAreaMapId: (id) => this.map.mapAreaMapId(id),
        // The log header above the quest is its ZoneOrSort (FrameXmlQuestLog.ts); a quest not in the log has none.
        headerMapArea: (id) => (this.questLog.indexOfQuest(id) === undefined ? 0
          : this.map.zoneMapArea((this.#questTemplateById(id)?.sortId ?? 0) | 0)),
      }, questId),
    });
    this.arenaRoster = new FrameXmlArenaRosterModel({
      world: () => context.world(), self: () => this.#self(), now: monotonic,
    });
    this.groupCommands = new FrameXmlGroupCommandsModel({
      world: () => context.world(), unitGuid: (unit) => this.#unitGuid(unit),
    });
    this.targeting = new FrameXmlTargetingModel({
      world: () => context.world(),
      unitGuid: (unit) => this.#unitGuid(unit),
      namedGuid: (name) => this.#relationGuid(name) ?? this.#nearestNamed(name, false),
      setFocus: (guid) => context.setFocus?.(guid),
      activeStanceEntries: () => this.#shapeshiftForms().filter((form) => this.#shapeshiftActive(form)),
      // DEC-A 3.11: AssistUnit's UI error (Wow.exe 0x005216f0) and the assistAttack CVar (0x00bd0918).
      uiError: (name) => { this.#pump?.fire("UI_ERROR_MESSAGE", globalString(name) ?? name); }, // DEC-A 3.11
      assistAttack: () => this.getCVarBool("assistAttack") === true, // DEC-A 3.11
    });
    this.#skillResolvers = createFrameXmlSkillResolvers(() => ({
      player: this.#self(),
      playerRevision: this.#skillRevision,
      talent: this.#context.skillMetadata?.(),
    }));
    this.#talentResolvers = createFrameXmlTalentResolvers(() => {
      const world = this.#context.world();
      const talent = this.#context.talentMetadata?.();
      const family = world?.petSpells?.creatureFamily;
      const petTalents = this.#currentPetTalents(world);
      return {
        player: this.#self(),
        playerRevision: this.#talentRevision,
        talents: world?.talents,
        talentsRevision: this.#talentRevision,
        petGuid: world?.petSpells?.guid,
        petFamilyMask: family === undefined ? undefined : talent?.petTalentMask?.(family),
        petTalents,
        petTalentsRevision: this.#talentRevision,
        talent,
      };
    });
  }

  attach(pump: FrameXmlSeamPump): void {
    // A mount/unmount can reattach the same seam. Do not leave the old packet listeners alive.
    if (this.#pump) this.detach();
    this.#pump = pump;
    // 3.43 (15.11): macro and item buttons for the multi-cast cost (0x005a8c30, ui/SpellTextActionSpell.ts).
    this.#unsubscribe.push(installSpellTextActionSpell((wire) => this.#costActionSpell(wire)));
    // A new FrameXML load starts from the dock's default selection, «Общий» (general).
    this.#chatWindowShown.clear();
    this.chatWindows.reset();
    // The chat cache's colours before anything can print a line (FrameXmlChatColors.ts).
    this.chatColors.attach(pump);
    this.threat.attach(pump);
    this.mechanics.attach(pump);
    this.possess.attach(pump); // 11.02-IF
    this.vehicle.attach(pump); // 11.02-F2
    this.vehicleAim.attach(pump); // 11.02-E
    this.petDeclension.attach(pump); // L17 3.09
    // First look at the player's flags (entering the world) or a re-mount over the same session.
    this.pvpFlag.flagsChanged();
    this.scoreboard.attach(pump);
    this.areaSpiritHealer.attach(pump); // L3 5.25
    this.difficulty.attach(pump);
    this.encounters.attach(pump);
    this.worldEvents.attach(pump, this.#context.store());
    this.talentGroup.attach(pump);
    this.talentPreview.attach(pump);
    this.questShare.attach(pump);
    this.serverPrompts.attach(pump);
    this.questPoi.reset();
    this.questLog.attach(pump);
    this.#autoRepeat.attach(pump, frameXmlAutoRepeatShown(this.#context.world())); // L18 5.05: was world()?.autoRepeatSpellId
    this.arenaRoster.attach(pump);
    this.#serviceSignature = this.#servicesSignature();
    this.worldStates.attach(pump);
    this.calendar.attach(pump);
    this.lfd.attach(pump);
    attachLiveFrameXmlNpcWindows(this, pump);
    this.loot.attach(pump);
    this.popups.attach(pump);
    this.friends.attach(pump);
    this.mail.attach(pump);
    this.trade.attach(pump);
    this.currency.attach(pump);
    this.help.attach(pump); // 3.24
    this.arena.attach(pump);
    this.auction.attach(pump);
    this.socket.attach(pump);
    this.inspect.attach(pump);
    this.repair.attach(pump);
    this.inventoryAlerts.attach(pump);
    this.autoComplete.attach(); // L5c 3.18
    this.worldEntry.attach(pump, {
      world: this.#context.world()?.events, store: this.#context.store()?.events, selfGuid: () => this.#selfGuid(),
    });
    // One pending spell, as the client has (Wow.exe DAT_00d3f4e4): the item-target cursor going up
    // drops a waiting enchant or glyph, and a waiting enchant drops the item-target cursor.
    this.#unobserveSpellCursors?.();
    const stopItemCursor = observeItemTarget((armed) => {
      if (!armed) return;
      this.tradeSkill.cancelTargeting();
      this.glyphs.cancelTargeting();
    });
    const stopEnchantCursor = this.tradeSkill.observeTargeting((armed) => {
      if (armed) cancelItemTarget();
    });
    // L1 (2.05): every arm and drop of either raises ACTIONBAR_UPDATE_STATE + CURRENT_SPELL_CAST_CHANGED (0x0053b480).
    // 2.05 (13.10): the reticle and the glyph cursor are pending spells too (0x0080cce0, 0x00806200).
    const stopPendingSpellEvents = frameXmlObservePendingSpells(() => this.#pump,
      [observeItemTarget, (observer) => this.tradeSkill.observeTargeting(observer),
        observeGroundTarget, (observer) => this.glyphs.observeTargeting(observer)]); // 2.05 (13.10)
    // 05.10-2.05: the weapon pick's question, 0x0081b530(0x28d, "%s", "spellenchant") (game/MainHandEnchant.ts).
    const stopSpellEnchant = observeSpellEnchantQuestion(() => { this.#pump?.fire("END_BOUND_TRADEABLE", "spellenchant"); });
    this.#unobserveSpellCursors = () => {
      stopSpellEnchant(); // 05.10-2.05
      frameXmlResetCursor(); // 05.10-5.17 review: the interface going away takes its SetCursor choice along
      stopItemCursor();
      stopEnchantCursor();
      stopPendingSpellEvents(); // L1 (2.05)
    };
    this.barber.attach(pump);
    this.glyphs.attach(pump);
    this.companions.attach(pump);
    this.titles.attach(pump);
    this.equipmentSets.attach(pump);
    this.achievement.attach(pump);
    this.guildBank.attach(pump);
    this.tradeSkill.attach(pump);
    this.macros.attach(pump);
    this.cursor.attach(pump);
    this.keyBindings.attach(pump);
    this.map.attach(pump);
    this.hudMechanics.attach(pump);
    this.combatLog.attach(pump);
    this.multiCast.attach(pump);
    this.petActions.attach(pump);
    this.#context.world()?.requestWorldStateTime?.();
    this.#releaseNativeBankCursor = publishFrameXmlNativeBankCursor({
      clickBankSlot: (slot) => this.clickNativeBankSlot(slot.bag, slot.slot),
    });
    // Reattachment can follow a world reset. The first poll must describe the new world's current
    // state, not compare it with the old world's signatures.
    this.#polledAt = Number.NEGATIVE_INFINITY;
    this.#meleeAnnounced = false;
    this.#meleeStops = this.#context.world()?.attackStops ?? 0;
    this.#combatAnnounced = false;
    this.#controlEdge.reset();
    this.#pendingLevelUp = undefined;
    this.#barSignature = "";
    this.#actionCooldownSignature = "";
    this.#actionUsableSignatureValue = ""; // 19.10
    this.#actionUsableCheckedAt = Number.NEGATIVE_INFINITY;
    this.#mirroredActionSignature = "";
    this.#itemCooldownSignature = "";
    this.#itemHoldSignature = ""; // 3.39 (12.10)
    this.#actionPage = this.actionBarPage();
    this.#mirrorTimerSignatures.clear();
    this.#spellSignature = "";
    this.#spellCooldownSignature = "";
    this.#shapeshiftSignature = "";
    this.#shapeshiftActiveSignature = "";
    this.#shapeshiftCooldownSignature = "";
    this.#bonusActionBarOffset = this.bonusBarOffset();
    this.#comboSignature = "";
    this.#bankSlotsBought = undefined;
    this.#bankerGuid = undefined;
    this.#merchantSignature = "";
    this.#trainerList.clear();
    this.#trainerFilters.set("available", true);
    this.#trainerFilters.set("unavailable", true);
    this.#trainerFilters.set("used", false);
    this.#containerSignatures.clear();
    this.#inventorySignature = "";
    this.#statsSignature = "";
    this.#resistanceSignature = "";
    this.#attackPowerSignature = "";
    this.#rangedAttackPowerSignature = "";
    this.#attackSpeedSignature = "";
    this.#damageSignature = "";
    this.#rangedDamageSignature = "";
    this.#damageModifierSignature = "";
    this.#questLogSignature = "";
    this.#unitQuestLogSignature = "";
    this.#questProgressSignature = "";
    this.#questMetadataPrefetchSignature = "";
    this.#questMetadataInvalidated = false;
    this.#questSelectionId = 0;
    this.#invalidateCurrentMapQuestIds();
    this.#reputationSignature = "";
    this.#skillSignature = "";
    this.#honorSignature = "";
    this.#honorCurrencySignature = "";
    // Keep this monotonic across detach/reattach. The resolver cache is intentionally shared by
    // the seam, so resetting to zero could make a newly attached world with the same player object
    // look unchanged and retain rows from the previous world snapshot.
    this.#skillRevision += 1;
    this.#talentRevision += 1;
    this.#talentMetadataRevision = Number.NaN;
    this.#petTalentOwnerSeen = false;
    this.#petTalentOwnerGuid = undefined;
    this.#petTalentsAtOwnerChange = undefined;
    this.#awaitPetTalentPacket = false;
    this.#selectedSkillId = undefined;
    this.#collapsedSkillCategories.clear();
    this.#selectedFactionId = undefined;
    this.#selectedBattleground = 1;
    this.#battlegroundTypeList.reset(); // 11.11 (3.24): 0x0054e220/0x0054e720 rebuild it per world
    this.#arenaListWorld = undefined;
    this.#arenaListReference = undefined;
    this.#arenaListFresh = false;
    this.#arenaWasPublished = false;
    this.#arenaClosing = false;
    if (this.#arenaInitialAttach) {
      this.#arenaInitialAttach = false;
      const initialWorld = this.#context.world();
      const initialList = initialWorld?.battlefieldList;
      if (initialWorld && initialList !== undefined) {
        this.#arenaListWorld = initialWorld;
        this.#arenaListReference = initialList;
        this.#arenaListFresh = true;
      }
    }
    this.#collapsedFactionIds.clear();
    this.#unwatchedQuestIds.clear();
    this.#invalidateSpellEntries();
    this.#health = -1;
    this.#money = this.#currentMoney();
    this.#power = -1;
    this.#powerMax = -1;
    this.#powerType = -1;
    this.#targetGuid = this.#target()?.guid;
    this.#targetName = this.#targetNameFor(this.#target()) ?? "";
    this.#comboSignature = String(this.comboPoints("player", "target"));
    this.#bankSlotsBought = this.bankSlots()?.[0];
    this.#bankerGuid = this.#context.world()?.bankerGuid;
    this.#targetTargetGuid = this.#targetTarget()?.guid;
    this.#targetTargetName = this.#targetNameFor(this.#targetTarget()) ?? "";
    this.#focusGuid = this.#focus()?.guid;
    this.#focusName = this.#targetNameFor(this.#focus()) ?? "";
    this.#petGuid = this.#pet()?.guid;
    this.#petName = this.#targetNameFor(this.#pet()) ?? "";
    this.#partySignature = this.#partyShapeSignature();
    this.#zoneKnown = false;
    this.#zoneMapId = undefined;
    this.#zoneId = undefined;
    this.#areaId = undefined;
    this.#worldMapAreaKnown = true;
    this.#worldMapAreaId = this.#resolvedWorldMapAreaId();
    this.#zoneText = "";
    this.#zoneSubZoneText = "";
    this.#auraSignature = this.#auraShapeSignature("player");
    this.#targetAuraSignature = this.#auraShapeSignature("target");
    this.#focusAuraSignature = this.#auraShapeSignature("focus");
    this.#targetTargetAuraSignature = this.#auraShapeSignature("targettarget");
    this.#petAuraSignature = this.#auraShapeSignature("pet");
    this.#castStates.clear();
    this.#chatLineId = 0;
    // Empty shapes: the first poll after attach publishes whatever the world already has (a
    // tracker switched on before the mount, mail waiting at login, a queue in progress).
    this.#mouseoverGuid = undefined;
    this.#trackingSignature = "";
    this.#mailSignature = "";
    this.#mailQueryWorld = undefined;
    this.#lfgSignature = "";
    this.#instanceSignature = "";
    const store = this.#context.store();
    if (store) {
      // PLAYER_SKILL_INFO_1_1 is a 384-word private array. Subscribe to the complete named field
      // when the store exposes its range primitive; the 60 ms signature poll remains the
      // compatibility path for older focused store doubles.
      const fieldRange = (store as unknown as {
        fieldRange?: (subject: typeof SELF, name: "PLAYER_SKILL_INFO_1_1", listener: () => void) => (() => void);
      }).fieldRange;
      if (typeof fieldRange === "function") {
        this.#unsubscribe.push(fieldRange.call(store, SELF, "PLAYER_SKILL_INFO_1_1", () => {
          this.#skillRevision += 1;
          this.#publishSkillLinesChanged();
        }));
      }
      // HonorFrame reads six private player words. Subscribe to each named word rather than polling
      // or interpreting PLAYER_FIELD_BYTES2; the resolver returns undefined until all are present.
      // Keep the two stock event families separate: kill/contribution fields refresh
      // PLAYER_PVP_KILLS_CHANGED, while currency fields refresh HONOR_CURRENCY_UPDATE.
      for (const name of [
        "PLAYER_FIELD_KILLS",
        "PLAYER_FIELD_TODAY_CONTRIBUTION",
        "PLAYER_FIELD_YESTERDAY_CONTRIBUTION",
        "PLAYER_FIELD_LIFETIME_HONORABLE_KILLS",
      ] as const) {
        this.#unsubscribe.push(store.field(SELF, name, () => this.#publishHonorChanged("stats")));
      }
      for (const name of [
        "PLAYER_FIELD_HONOR_CURRENCY",
        "PLAYER_FIELD_ARENA_CURRENCY",
      ] as const) {
        this.#unsubscribe.push(store.field(SELF, name, () => this.#publishHonorChanged("currency")));
      }
      // The store is the cheap half: a field subscription costs nothing until the field moves, and
      // health is the field that moves most. Everything the store cannot answer — the bar's
      // contents, the cooldown table — is polled in `tick`, because neither lives in a field.
      this.#unsubscribe.push(store.field(SELF, "UNIT_FIELD_HEALTH", () => {
        pump.fire(FRAMEXML_SEAM_EVENTS.health, "player");
      }));
      // The combat flag is UNIT_FIELD_FLAGS' bit 19: PLAYER_REGEN_* within the frame it lands in;
      // the fear/confusion/possession bits are PLAYER_CONTROL_* the same way (FrameXmlControl.ts).
      this.#unsubscribe.push(store.field(SELF, "UNIT_FIELD_FLAGS", () => {
        this.#reconcileCombat();
        this.#reconcileControl();
      }));
      // 11.02-IF: Wow.exe's PLAYER_FARSIGHT callback (0x006e4fd0) — the possess bar and
      // PLAYER_FARSIGHT_FOCUS_CHANGED within the update that moved the field (FrameXmlPossess.ts).
      this.#unsubscribe.push(store.field(SELF, "PLAYER_FARSIGHT", () => this.possess.tick()));
      this.#unsubscribe.push(store.field(SELF, "UNIT_FIELD_MAXHEALTH", () => {
        pump.fire(FRAMEXML_SEAM_EVENTS.maxHealth, "player");
      }));
      this.#unsubscribe.push(store.field(SELF, "UNIT_FIELD_LEVEL", () => {
        // PlayerFrame.lua listens to UNIT_LEVEL for the level text. PLAYER_LEVEL_UP is the level-up
        // packet's own event (#publishLevelUp), not this field's: the field also moves at login,
        // where a bare PLAYER_LEVEL_UP made ChatFrame.lua:2567 raise on `format(LEVEL_UP, nil)`.
        pump.fire(FRAMEXML_SEAM_EVENTS.unitLevel, "player");
        this.#publishLevelUp();
      }));
      // The form byte is written by Unit::SetShapeshiftForm. Publish the action-page edge as
      // soon as that authoritative field arrives; the 60 ms poll also catches metadata arrival.
      // 3.50: the same word's byte 1 is the PvP flags (UNIT_BYTE2_FLAG_PVP 0x01, FFA 0x04), and the stock
      // PlayerFrame repaints its PvP badge only on UNIT_FACTION("player") (PlayerFrame.lua:133-136 →
      // PlayerFrame_UpdatePvPStatus): flagging for PvP showed the timer (PLAYER_FLAGS_CHANGED) and
      // never the faction badge. A change of the PvP bits — not of the sheath or the form — is that edge.
      let selfPvpFlags = this.#selfPvpFlags();
      this.#unsubscribe.push(store.field(SELF, "UNIT_FIELD_BYTES_2", () => {
        this.#reconcileShapeshiftActive();
        this.#reconcileBonusActionBar();
        const pvpFlags = this.#selfPvpFlags();
        if (pvpFlags !== selfPvpFlags) {
          selfPvpFlags = pvpFlags;
          pump.fire(FRAMEXML_SEAM_EVENTS.faction, "player");
        }
      }));
      // And the faction template itself, the event's own field (Wow.exe maps UNIT_FIELD_FACTIONTEMPLATE
      // to UNIT_FACTION in its field-event table, 0x00608880).
      this.#unsubscribe.push(store.field(SELF, "UNIT_FIELD_FACTIONTEMPLATE", () => {
        pump.fire(FRAMEXML_SEAM_EVENTS.faction, "player");
      }));
      this.#unsubscribe.push(store.field(SELF, "PLAYER_XP", () => {
        pump.fire(FRAMEXML_SEAM_EVENTS.experience);
      }));
      // 5.19: the watched faction is this player word; the server writing it is the answer to
      // SetWatchedFactionIndex (Wow.exe 0x005d0ba0 changes nothing locally).
      this.#unsubscribe.push(store.field(SELF, "PLAYER_FIELD_WATCHED_FACTION_INDEX", () => {
        this.#publishReputationChanged();
      }));
      // One word carries the inn bit, AFK and DND (Player.h:354-359), and stock keeps a listener
      // per family: PLAYER_UPDATE_RESTING repaints the «zzz» (PlayerFrame_UpdateStatus) and
      // PLAYER_FLAGS_CHANGED("player") the «<AFK>» name — so each bit family gets its own edge,
      // and a ghost/GM bit moving fires neither.
      let playerFlags = this.#playerFlags() ?? 0;
      this.#unsubscribe.push(store.field(SELF, "PLAYER_FLAGS", () => {
        const next = this.#playerFlags() ?? 0;
        const changed = playerFlags ^ next;
        playerFlags = next;
        // The PvP timer's deadline is decided on the flag change itself (FrameXmlPvpFlag.ts).
        this.pvpFlag.flagsChanged();
        if ((changed & PLAYER_FLAGS_RESTING) !== 0) pump.fire(FRAMEXML_SEAM_EVENTS.resting);
        // PlayerFrame shows the PvP timer on PLAYER_FLAGS_CHANGED (PlayerFrame.lua:235-240).
        // 05.10-A7a-A 6.09: the helm and cloak bits too — the stock Display panel's two boxes re-read
        // ShowingHelm/ShowingCloak on this event. (Wow.exe's PLAYER_FLAGS handler 0x006e0fd0 fires
        // event 0x18f, PLAYER_FLAGS_CHANGED, at 0x006e1062 for every change of the word, not per bit.)
        if ((changed & (PLAYER_FLAGS_AFK | PLAYER_FLAGS_DND | PLAYER_FLAGS_IN_PVP | PLAYER_FLAGS_PVP_TIMER
          | PLAYER_FLAGS_HIDE_HELM | PLAYER_FLAGS_HIDE_CLOAK)) !== 0) {
          pump.fire(FRAMEXML_SEAM_EVENTS.playerFlags, "player");
        }
      }));
      // The rested bonus ticks down with every kill (ExhaustionTick_OnEvent redraws the tick).
      this.#unsubscribe.push(store.field(SELF, "PLAYER_REST_STATE_EXPERIENCE", () => {
        pump.fire(FRAMEXML_SEAM_EVENTS.exhaustion);
      }));
      // PLAYER_AMMO_ID is the AmmoSlot's item (`#ammoEntry`), written by Player::SetAmmo/RemoveAmmo.
      // The stock slot repaints on UNIT_INVENTORY_CHANGED("player") (PaperDollFrame.lua:1192, the
      // AmmoSlot's OnEvent in PaperDollFrame.xml), so a new ammo takes that edge at once; the carried
      // count moving under it (a shot, a sale) is caught by the paper doll's 60 ms poll in `tick`.
      this.#unsubscribe.push(store.field(SELF, "PLAYER_AMMO_ID", () => this.#reconcilePaperDollInventory()));
      // Inventory fields have no named WorldStore event. `any` is the store's coalesced mutation
      // edge, so one packet batch produces at most one BAG_UPDATE per changed stock container and
      // one PLAYER_MONEY edge for changed coinage.
      const any = (store as unknown as {
        any?: (listener: () => void) => (() => void);
      }).any;
      if (typeof any === "function") {
        // `any` fires on every flush in which anything at all changed, which in a crowd is every
        // frame, while the containers and the carried counts only move with the player's own slot
        // fields and item objects. The store's inventory watch (`Inventory.ts`) says when those
        // did, so the two signature walks below run for an inventory change and not for a
        // neighbour's step. Cached textures and names are still caught by the 60 ms poll in `tick`
        // (containers) and by the cache edges below (quests); a cache change that has no edge of
        // its own is picked up by the same bounded poll here. A focused store double without the
        // watch's primitives keeps the old every-flush behaviour.
        const watch = typeof (store as { fieldRange?: unknown }).fieldRange === "function"
          && typeof (store as { object?: unknown }).object === "function" && store.events && store.state
          ? inventoryWatch(store) : undefined;
        // Attach seeds the container and quest signatures itself (`#reconcileContainers(true)`
        // below), so the inventory as it stands now is the one they were built from.
        let seenRevision = watch?.revision;
        let questPolledAt = Number.NEGATIVE_INFINITY;
        // The quest log's own words — a kill counter, an accepted quest — are the other store input
        // of the quest signature. Their event is emitted earlier in the same flush than `any`.
        let questFieldsMoved = false;
        if (watch) {
          this.#unsubscribe.push(store.events.on("PLAYER_QUEST_LOG_UPDATE", ({ guid }) => {
            if (guid === this.#selfGuid()) questFieldsMoved = true;
          }));
        }
        this.#unsubscribe.push(any.call(store, () => {
          const revision = watch?.revision;
          const inventoryMoved = revision === undefined || revision !== seenRevision;
          seenRevision = revision;
          if (inventoryMoved) this.#reconcileContainers();
          this.#reconcileMoney();
          this.#reconcileBankSlots();
          // PLAYERBANKSLOTS_CHANGED and the bank bags' BAG_UPDATE (FrameXmlBank.ts).
          this.bank.reconcile();
          // Item-objective progress is derived from the same carried fields. The signature gate
          // keeps ordinary inventory changes quiet when no quest objective count moved.
          const now = typeof this.#context.monotonic === "function" ? this.#context.monotonic() : performance.now();
          if (inventoryMoved || questFieldsMoved || now - questPolledAt >= LIVE_POLL_SECONDS * 1000) {
            questFieldsMoved = false;
            questPolledAt = now;
            this.#publishQuestLogChange();
          }
        }));
      }
      // Selection is a WorldClient property rather than a store field. Store events still carry
      // the authoritative updates for whichever object is currently selected. The small guard is
      // intentional: older player-only test doubles supplied just `field`, and player/cast seams
      // must retain their detach behavior when no event bus is present.
      const events = store.events;
      if (events) {
        this.#unsubscribe.push(events.on("OBJECT_CREATED", () => {
          this.#reconcileTarget();
          this.#reconcileTargetTarget();
          this.#reconcileFocus();
          this.#reconcilePet();
        }));
        this.#unsubscribe.push(events.on("OBJECT_DESTROYED", () => {
          this.#reconcileTarget();
          this.#reconcileTargetTarget();
          this.#reconcileFocus();
          this.#reconcilePet();
        }));
        this.#unsubscribe.push(events.on("PLAYER_ENTERING_WORLD", () => {
          this.#reconcileTarget();
          this.#reconcileTargetTarget();
          this.#reconcileFocus();
          this.#reconcilePet();
          this.#skillRevision += 1;
          this.#publishSkillLinesChanged();
        }));
        this.#unsubscribe.push(events.on("UNIT_TARGET", ({ guid }) => {
          // `UNIT_FIELD_TARGET` is the server's target mirror. It is only a selection edge when it
          // belongs to this client's own unit; a neighbour changing whom *they* target must not
          // repaint this player's TargetFrame.
          if (guid === this.#selfGuid()) this.#reconcileTarget();
          if (guid === this.#targetGuid && this.#target()?.guid === guid) this.#reconcileTargetTarget();
          // FocusFrame's OnEvent runs TargetofTarget_Update(self.totFrame) for UNIT_TARGET of its
          // own unit; the focus's target has no cached identity here, its frame reads it back.
          if (guid === this.#focusGuid && this.#focus()?.guid === guid) pump.fire(FRAMEXML_SEAM_EVENTS.unitTarget, "focus");
        }));
        const targetField = <Name extends "UNIT_HEALTH" | "UNIT_MAX_HEALTH" | "UNIT_LEVEL" | "UNIT_FACTION" | "UNIT_DISPLAY_POWER" | "UNIT_POWER" | "UNIT_MAX_POWER">(
          name: Name,
          event: string,
        ): void => {
          this.#unsubscribe.push(events.on(name, ({ guid }) => {
            this.#reconcileTarget();
            this.#reconcileTargetTarget();
            this.#reconcileFocus();
            this.#reconcilePet();
            if (guid === this.#targetGuid && this.#target()?.guid === guid) {
              if (event === FRAMEXML_SEAM_EVENTS.health || event === FRAMEXML_SEAM_EVENTS.maxHealth
                || event === FRAMEXML_SEAM_EVENTS.unitLevel || event === FRAMEXML_SEAM_EVENTS.faction
                || event === FRAMEXML_SEAM_EVENTS.unitDisplayPower) {
                pump.fire(event, "target");
              } else {
                const powerType = this.#target() ? unitField.powerType(this.#target()!) ?? 0 : 0;
                pump.fire(event === "UNIT_POWER"
                  ? (FRAMEXML_POWER_EVENTS[powerType] ?? "UNIT_MANA")
                  : (FRAMEXML_POWER_MAX_EVENTS[powerType] ?? "UNIT_MAXMANA"), "target");
              }
            }
            if (guid === this.#petGuid && this.#pet()?.guid === guid) {
              if (event === FRAMEXML_SEAM_EVENTS.health || event === FRAMEXML_SEAM_EVENTS.maxHealth
                || event === FRAMEXML_SEAM_EVENTS.unitLevel || event === FRAMEXML_SEAM_EVENTS.faction
                || event === FRAMEXML_SEAM_EVENTS.unitDisplayPower) {
                pump.fire(event, "pet");
              } else {
                const powerType = this.#pet() ? unitField.powerType(this.#pet()!) ?? 0 : 0;
                pump.fire(event === "UNIT_POWER"
                  ? (FRAMEXML_POWER_EVENTS[powerType] ?? "UNIT_MANA")
                  : (FRAMEXML_POWER_MAX_EVENTS[powerType] ?? "UNIT_MAXMANA"), "pet");
              }
            }
            if (guid === this.#focusGuid && this.#focus()?.guid === guid) {
              if (event === FRAMEXML_SEAM_EVENTS.health || event === FRAMEXML_SEAM_EVENTS.maxHealth
                || event === FRAMEXML_SEAM_EVENTS.unitLevel || event === FRAMEXML_SEAM_EVENTS.faction
                || event === FRAMEXML_SEAM_EVENTS.unitDisplayPower) {
                pump.fire(event, "focus");
              } else {
                const powerType = this.#focus() ? unitField.powerType(this.#focus()!) ?? 0 : 0;
                pump.fire(event === "UNIT_POWER"
                  ? (FRAMEXML_POWER_EVENTS[powerType] ?? "UNIT_MANA")
                  : (FRAMEXML_POWER_MAX_EVENTS[powerType] ?? "UNIT_MAXMANA"), "focus");
              }
            }
            if (guid === this.#targetTargetGuid && this.#targetTarget()?.guid === guid) {
              if (event === FRAMEXML_SEAM_EVENTS.health || event === FRAMEXML_SEAM_EVENTS.maxHealth
                || event === FRAMEXML_SEAM_EVENTS.unitLevel || event === FRAMEXML_SEAM_EVENTS.faction
                || event === FRAMEXML_SEAM_EVENTS.unitDisplayPower) {
                pump.fire(event, "targettarget");
              } else {
                const powerType = this.#targetTarget()
                  ? unitField.powerType(this.#targetTarget()!) ?? 0 : 0;
                pump.fire(event === "UNIT_POWER"
                  ? (FRAMEXML_POWER_EVENTS[powerType] ?? "UNIT_MANA")
                  : (FRAMEXML_POWER_MAX_EVENTS[powerType] ?? "UNIT_MAXMANA"), "targettarget");
              }
            }
            // The focus's target has no cached identity (its frame is shown by TargetFrame_OnUpdate
            // polling UnitExists); resolving it here is two map reads per event.
            const focusTarget = this.#focusTarget();
            if (focusTarget !== undefined && focusTarget.guid === guid) {
              if (event === FRAMEXML_SEAM_EVENTS.health || event === FRAMEXML_SEAM_EVENTS.maxHealth
                || event === FRAMEXML_SEAM_EVENTS.unitLevel || event === FRAMEXML_SEAM_EVENTS.faction
                || event === FRAMEXML_SEAM_EVENTS.unitDisplayPower) {
                pump.fire(event, "focus-target");
              } else {
                const powerType = unitField.powerType(focusTarget) ?? 0;
                pump.fire(event === "UNIT_POWER"
                  ? (FRAMEXML_POWER_EVENTS[powerType] ?? "UNIT_MANA")
                  : (FRAMEXML_POWER_MAX_EVENTS[powerType] ?? "UNIT_MAXMANA"), "focus-target");
              }
            }
            const partyUnit = this.#partyUnitForGuid(guid);
            if (partyUnit) {
              if (event === FRAMEXML_SEAM_EVENTS.health || event === FRAMEXML_SEAM_EVENTS.maxHealth
                || event === FRAMEXML_SEAM_EVENTS.unitLevel || event === FRAMEXML_SEAM_EVENTS.faction
                || event === FRAMEXML_SEAM_EVENTS.unitDisplayPower) {
                pump.fire(event, partyUnit);
              } else {
                const powerType = this.#partyPowerType(guid);
                pump.fire(event === "UNIT_POWER"
                  ? (FRAMEXML_POWER_EVENTS[powerType] ?? "UNIT_MANA")
                  : (FRAMEXML_POWER_MAX_EVENTS[powerType] ?? "UNIT_MAXMANA"), partyUnit);
              }
            }
            // The boss frames (3.16): the same unit events for each bossN the unit is.
            const bossIndex = this.encounters.indexOf(guid);
            if (bossIndex > 0) {
              const bossUnit = `boss${bossIndex}`;
              if (event === "UNIT_POWER" || event === "UNIT_MAX_POWER") {
                const powerType = this.#partyPowerType(guid);
                pump.fire(event === "UNIT_POWER"
                  ? (FRAMEXML_POWER_EVENTS[powerType] ?? "UNIT_MANA")
                  : (FRAMEXML_POWER_MAX_EVENTS[powerType] ?? "UNIT_MAXMANA"), bossUnit);
              } else {
                pump.fire(event, bossUnit);
              }
            }
          }));
        };
        targetField("UNIT_HEALTH", FRAMEXML_SEAM_EVENTS.health);
        targetField("UNIT_MAX_HEALTH", FRAMEXML_SEAM_EVENTS.maxHealth);
        targetField("UNIT_LEVEL", FRAMEXML_SEAM_EVENTS.unitLevel);
        targetField("UNIT_FACTION", FRAMEXML_SEAM_EVENTS.faction);
        targetField("UNIT_DISPLAY_POWER", FRAMEXML_SEAM_EVENTS.unitDisplayPower);
        targetField("UNIT_POWER", "UNIT_POWER");
        targetField("UNIT_MAX_POWER", "UNIT_MAX_POWER");
        // 3.36 (L14): the pet's POWER5 is its happiness; Wow.exe signals slot 4 as UNIT_HAPPINESS, which
        // PetFrame.lua:23 listens to. UNIT_POWER names no slot, so the watch compares the word.
        const petHappiness = new FrameXmlPetHappinessWatch();
        this.#unsubscribe.push(events.on("UNIT_POWER", ({ guid }) => {
          if (guid !== this.#petGuid) return;
          const pet = this.#pet();
          if (pet?.guid === guid && petHappiness.changed(pet)) pump.fire(FRAMEXML_PET_HAPPINESS_EVENT, "pet");
        }));
        this.#unsubscribe.push(events.on("PLAYER_QUEST_LOG_UPDATE", ({ guid }) => {
          if (guid !== this.#selfGuid()) return;
          this.#publishQuestUnitChange();
        }));
        this.#unsubscribe.push(events.on("UNIT_DYNAMIC_FLAGS", ({ guid }) => {
          if (guid === this.#targetGuid && this.#target()?.guid === guid) {
            pump.fire(FRAMEXML_SEAM_EVENTS.aura, "target");
          } else if (guid === this.#focusGuid && this.#focus()?.guid === guid) {
            pump.fire(FRAMEXML_SEAM_EVENTS.aura, "focus");
          } else if (guid === this.#targetTargetGuid && this.#targetTarget()?.guid === guid) {
            pump.fire(FRAMEXML_SEAM_EVENTS.aura, "targettarget");
          } else if (guid === this.#petGuid && this.#pet()?.guid === guid) {
            pump.fire(FRAMEXML_SEAM_EVENTS.aura, "pet");
          }
        }));
        this.#unsubscribe.push(events.on("UNIT_FLAGS", ({ guid }) => {
          if (guid === this.#targetGuid && this.#target()?.guid === guid) {
            pump.fire(FRAMEXML_SEAM_EVENTS.playerFlags, "target");
          } else if (guid === this.#focusGuid && this.#focus()?.guid === guid) {
            pump.fire(FRAMEXML_SEAM_EVENTS.playerFlags, "focus");
          } else if (guid === this.#targetTargetGuid && this.#targetTarget()?.guid === guid) {
            pump.fire(FRAMEXML_SEAM_EVENTS.playerFlags, "targettarget");
          }
        }));
        // UNIT_FIELD_DISPLAYID arriving or changing (the player's own on login, a shapeshift, a
        // mount) is the client's UNIT_PORTRAIT_UPDATE: CharacterMicroButton_OnEvent and
        // UnitFrame_OnEvent call SetPortraitTexture again for that unit, which is how a stock
        // claim made before the object was in view gets its face.
        this.#unsubscribe.push(events.on("UNIT_DISPLAY_ID", ({ guid }) => {
          const unit = this.#castUnit(guid) ?? (guid === this.#focusTarget()?.guid ? "focus-target" : undefined);
          if (unit !== undefined) pump.fire(FRAMEXML_SEAM_EVENTS.unitPortrait, unit);
          // 11.11 6.18: Wow.exe raises UNIT_MODEL_CHANGED with every UNIT_PORTRAIT_UPDATE (0x00618110, flags 3).
          if (unit !== undefined && unit !== "focus-target") pump.fire(FRAMEXML_UNIT_MODEL_CHANGED, unit);
        }));
        // 11.11 6.18: a player's visible items and helm/cloak bits (FrameXmlUnitModelEvents.ts).
        if (typeof store.any === "function") this.#unsubscribe.push(watchFrameXmlUnitModelChanges({
          any: (listener) => store.any(listener),
          unit: (token) => this.#unitObject(token),
          fire: (event, unit) => { pump.fire(event, unit); },
        }));
        this.#unsubscribe.push(events.on("UNIT_NPC_FLAGS", ({ guid }) => {
          if (guid === this.#targetGuid && this.#target()?.guid === guid) {
            pump.fire(FRAMEXML_SEAM_EVENTS.classification, "target");
          } else if (guid === this.#focusGuid && this.#focus()?.guid === guid) {
            pump.fire(FRAMEXML_SEAM_EVENTS.classification, "focus");
          } else if (guid === this.#targetTargetGuid && this.#targetTarget()?.guid === guid) {
            pump.fire(FRAMEXML_SEAM_EVENTS.classification, "targettarget");
          }
        }));
      }
    }
    const world = this.#context.world();
    if (world) {
      this.#unsubscribe.push(world.events.on("BANK_OPENED", ({ bankerGuid }) => {
        if (bankerGuid === undefined) this.clearCursor();
        if (bankerGuid === this.#bankerGuid) return;
        this.#bankerGuid = bankerGuid;
        pump.fire(bankerGuid === undefined
          ? FRAMEXML_SEAM_EVENTS.bankFrameClosed : FRAMEXML_SEAM_EVENTS.bankFrameOpened);
      }));
      this.#unsubscribe.push(world.events.on("COMBO_POINTS_CHANGED", () => this.#reconcileComboPoints()));
      // MSG_RAID_TARGET_UPDATE, whole list or one mark: TargetFrame/FocusFrame re-read
      // GetRaidTargetIndex(self.unit) on the stock event and carry no argument.
      this.#unsubscribe.push(world.events.on("RAID_TARGET_UPDATE", () => {
        pump.fire(FRAMEXML_SEAM_EVENTS.raidTarget);
      }));
      // 7.57 (11.11): every ping, the player's own included (FrameXmlMinimapPing.ts, Wow.exe 0x0057eb80).
      this.#unsubscribe.push(world.events.on("MINIMAP_PING", ({ guid, x, y }) => {
        const offset = this.#context.minimapPingArgs?.(x, y);
        if (!offset) return;
        const unit = minimapPingUnitToken(guid, world.state.selfGuid,
          (member) => this.#partyUnitForGuid(member), (member) => this.#raidUnitForGuid(member));
        pump.fire("MINIMAP_PING", unit, offset[0], offset[1]);
      }));
      // INIT_WORLD_STATES is the authoritative map/zone/area edge. The same primitive comparison
      // is also run in tick because mapId can become known on the movement path first.
      this.#reconcileZone(true);
      // ChatFrame_OnLoad initially registers only channel traffic. Configure its saved window
      // groups before replaying lines so the initial backlog reaches the freshly loaded frame.
      // Real WorldClient always owns a channel Map.  Keep older focused seam doubles that only
      // model auras/casts/minimap free of a synthetic chat configuration edge.
      if (world.channels instanceof Map) this.#chatWindowsUpdated(pump, true);
      this.#replayChat(world, pump);
      const previousGroupCallback = world.onGroupChanged;
      // The player's own role byte rides the group list header (SMSG_GROUP_LIST `ownRoles`);
      // PlayerFrame refreshes its role icon on PLAYER_ROLES_ASSIGNED, not on the roster edge.
      let ownRoles = world.group?.ownRoles;
      const groupCallback = () => {
        try {
          previousGroupCallback?.();
        } finally {
          this.#reconcileParty();
          pump.fire(FRAMEXML_SEAM_EVENTS.partyLeaderChanged);
          this.worldEvents.groupChanged();
          const roles = world.group?.ownRoles;
          if (roles !== ownRoles) {
            ownRoles = roles;
            pump.fire(FRAMEXML_SEAM_EVENTS.playerRolesAssigned);
          }
        }
      };
      world.onGroupChanged = groupCallback;
      this.#unsubscribe.push(() => {
        if (world.onGroupChanged === groupCallback) world.onGroupChanged = previousGroupCallback;
      });
      const previousTrainerCallback = world.onTrainerChanged;
      const trainerCallback = () => {
        // 3.29 (13.10): only a new list resets the collapse and the line filter; a purchase's answer changes
        // no list and its refresh is a state change (FrameXmlTrainerListChange.ts). Told to the list before
        // the owner repaints, so its TRAINER_UPDATE reads the list as it now is.
        const change = this.#trainerChanges.classify(world);
        if (change === "list") this.#trainerList.listChanged();
        else if (change === "state") this.#trainerList.stateChanged();
        try { previousTrainerCallback?.(); }
        finally {
          // EnterWorld's single owner routes this callback to either stock or native UI. A direct
          // seam mount has no such callback, so only that standalone path emits the stock edge.
          if (!previousTrainerCallback) pump.fire(FRAMEXML_SEAM_EVENTS.trainerUpdate);
        }
      };
      world.onTrainerChanged = trainerCallback;
      this.#unsubscribe.push(() => {
        if (world.onTrainerChanged === trainerCallback) world.onTrainerChanged = previousTrainerCallback;
      });
      if (this.#partySignature !== "") pump.fire(FRAMEXML_SEAM_EVENTS.partyMembers);
      // SMSG_LEVELUP_INFO precedes the level it announces (`Player::GiveLevel` sends it before
      // SetLevel); the event waits for the level field so the talent points can be measured.
      this.#unsubscribe.push(world.events.on("LEVEL_UP", (info) => {
        const self = this.#self();
        this.#pendingLevelUp = {
          info, pointsBefore: self ? readField(self, "PLAYER_CHARACTER_POINTS1") ?? 0 : 0,
        };
        this.#publishLevelUp();
      }));
      this.#unsubscribe.push(world.events.on("PET_BAR_CHANGED", () => {
        this.#reconcilePet(true);
      }));
      this.#unsubscribe.push(world.events.on("TALENTS_CHANGED", ({ pet }) => {
        // WorldClient emits once per authoritative talent packet/reset. Stock Blizzard_TalentUI
        // listens to separate player and pet edges; neither is a polled synthetic packet.
        this.#talentRevision += 1;
        this.#pump?.fire(pet ? FRAMEXML_SEAM_EVENTS.petTalentsChanged
          : FRAMEXML_SEAM_EVENTS.talentsChanged);
        // Then the group edge, as the client's handler does (0x5c9e50).
        if (!pet) this.talentGroup.talentsChanged();
      }));
      this.#unsubscribe.push(world.events.on("QUEST_PUSH_RESULT", ({ guid, result }) => {
        this.questShare.result(guid, result);
      }));
      this.#unsubscribe.push(world.events.on("CHAT_MESSAGE", (message) => {
        this.#emitChatMessage(pump, world, message);
      }));
      // Only when the channel list stock reads has changed: a member count or a roster leaves
      // `GetChatWindowChannels` as it was (`#chatWindowsUpdated`).
      this.#unsubscribe.push(world.events.on("CHANNEL_CHANGED", () => {
        this.#chatWindowsUpdated(pump);
      }));
      this.#unsubscribe.push(world.events.on("WORLD_STATE_CHANGED", () => {
        this.#invalidateCurrentMapQuestIds();
        this.#reconcileZone(true);
      }));
      this.#unsubscribe.push(world.events.on("WORLD_STATE_CHANGED", ({ variableId }) => {
        if (variableId === undefined || variableId === 3191) {
          // ArenaFrame repaints its season/rated affordances on the stock status edge. Do not
          // synthesize a battlemaster list or SHOW event when the list context is absent.
          if (this.isBattlefieldArena()) pump.fire(FRAMEXML_SEAM_EVENTS.battlefieldStatus);
        }
      }));
      this.#unsubscribe.push(world.events.on("QUEST_LOG_CHANGED", () => {
        this.#invalidateCurrentMapQuestIds();
        this.#publishQuestLogChange();
      }));
      this.#unsubscribe.push(world.events.on("REPUTATION_CHANGED", () => {
        this.#publishReputationChanged();
      }));
      // 2.10: SMSG_ITEM_REFUND_RESULT codes 10/11 are UI errors (Wow.exe 0x006d9b40 → 0x005216f0).
      this.#unsubscribe.push(world.events.on("ITEM_REFUND_ERROR", ({ error }) => {
        pump.fire("UI_ERROR_MESSAGE", globalString(error) ?? error);
      }));
      // WorldClient already owns the packet parsing and queue/list state. Forward only the exact
      // stock edges; the registrations are removed with the rest of this seam on every detach.
      this.#unsubscribe.push(world.events.on("BATTLEFIELD_QUEUE_CHANGED", () => {
        pump.fire(FRAMEXML_SEAM_EVENTS.battlefieldStatus);
      }));
      // 3.24: each SMSG_BATTLEFIELD_MGR_* packet raises Wow.exe's BATTLEFIELD_MGR_* event (FrameXmlWorldPvpQueue.ts);
      // the world's own answers (no edge) raise nothing, as Wow.exe's sends raise nothing.
      this.#unsubscribe.push(world.events.on("BATTLEFIELD_CHANGED", ({ battleId, edge }) => {
        if (edge) pump.fire(...this.worldPvp.edgeEvent(battleId, edge));
      }));
      this.#unsubscribe.push(world.events.on("BATTLEFIELD_LIST_CHANGED", () => {
        const previousArena = this.#arenaWasPublished;
        const list = world.battlefieldList;
        const nextArena = isArenaBattlefieldList(list);
        if (previousArena && !nextArena) {
          // Stock ArenaFrame checks IsBattlefieldArena before processing BATTLEFIELDS_CLOSED. Keep
          // the prior packet context authoritative for this synchronous close dispatch, then
          // publish the new queue/stale state below.
          this.#arenaClosing = true;
          pump.fire(FRAMEXML_SEAM_EVENTS.arenaClose);
          this.#arenaClosing = false;
        }
        this.#arenaListWorld = list === undefined ? undefined : world;
        this.#arenaListReference = list;
        this.#arenaListFresh = list !== undefined;
        const currentArena = nextArena;
        this.#arenaWasPublished = currentArena;
        // 3.24: Wow.exe's own edges for a battleground list (0x0054e390): BATTLEFIELDS_SHOW for a
        // battlemaster's (stock BattlefieldFrame), NPC_PVPQUEUE_ANYWHERE for a random battlemaster's,
        // PVPQUEUE_ANYWHERE_SHOW for the PvP tab's. An arena-typed list keeps its published route below.
        const edges = this.battlefieldListState.receive(list);
        if (list?.bgTypeId === BATTLEGROUND_AA) pump.fire(FRAMEXML_SEAM_EVENTS.battlefieldList);
        else for (const edge of edges) pump.fire(edge);
        if (currentArena && !previousArena) pump.fire(FRAMEXML_SEAM_EVENTS.arenaShow);
      }));
      this.#unsubscribe.push(world.events.on("QUEST_PROGRESS", (event) => {
        this.#publishQuestProgress(event);
      }));
      this.#unsubscribe.push(world.events.on("QUEST_POI", () => {
        // The payload is intentionally empty in WorldClient; the packet itself is the
        // authoritative edge and there is no per-rAF POI scan here.
        this.#invalidateCurrentMapQuestIds();
        pump.fire(FRAMEXML_SEAM_EVENTS.questPoiUpdate);
        // Keep the stock tracker fresh even when the optional WorldMapFrame is not mounted.
        pump.fire(FRAMEXML_SEAM_EVENTS.worldMapUpdate);
      }));
      // FrameXML may mount after login, while a cast is already running. Capture its identity now:
      // WorldClient removes the map entry before publishing STOP, so a later fallback cannot know
      // whether this was a channel or which castID CastingBarFrame put on its bar.
      // FrameXML can mount after either the player or selected target has started casting. Keep
      // both identities until their STOP edge; WorldClient deletes the map entry first.
      for (const guid of [
        this.#selfGuid(), this.#targetGuid, this.#focusGuid, this.#targetTargetGuid, this.#petGuid,
      ]) {
        const cast = guid === undefined ? undefined : world.casts.get(guid);
        if (guid !== undefined && cast) {
          this.#castStates.set(guid, {
            spellId: cast.spellId,
            channel: cast.channel,
            castID: cast.castCount,
          });
        }
      }
      this.#unsubscribe.push(world.events.on("SPELL_CAST_START", (event) => {
        const units = this.#castUnits(event.casterGuid); // 3.02: every token
        if (units.length === 0) return;
        const cast = world.casts.get(event.casterGuid);
        const state: LiveCastState = {
          spellId: cast?.spellId ?? event.spellId,
          channel: event.channel,
          castID: cast?.castCount,
        };
        this.#castStates.set(event.casterGuid, state);
        this.castEvents.onCastStart(event.casterGuid);
        for (const unit of units) {
          if (state.channel) {
            pump.fire(FRAMEXML_SEAM_EVENTS.channelStart, unit);
          } else {
            pump.fire(FRAMEXML_SEAM_EVENTS.castStart, unit, ...this.#castIdentity(state));
          }
        }
      }));
      this.#unsubscribe.push(world.events.on("SPELL_CAST_STOP", (event) => {
        const units = this.#castUnits(event.casterGuid); // 3.02: every token
        if (units.length === 0) {
          // A target can be deselected before its STOP packet arrives. Do not let that old
          // identity leak into a later selection, and never repaint the new target.
          if (event.casterGuid !== this.#selfGuid()) this.#castStates.delete(event.casterGuid);
          return;
        }
        const state = this.#castStates.get(event.casterGuid);
        const cast = world.casts.get(event.casterGuid);
        const effective: LiveCastState = state ?? {
          spellId: cast?.spellId ?? event.spellId,
          channel: cast?.channel ?? false,
          castID: cast?.castCount,
        };
        this.castEvents.onCastStop(event.casterGuid);
        // 3.02: FAILED and INTERRUPTED come from SPELL_CAST_RESULT (Wow.exe 0x007fecc0), which then
        // raises STOP only while the spell is the unit's current cast. A failure with no cast this
        // seam saw start (an instant refused, the second packet of an interrupt pair) stops nothing.
        const reason = event.reason ?? (event.interrupted ? "interrupted" : "success");
        for (const unit of units) {
          if (effective.channel) {
            if (state !== undefined || reason === "success") pump.fire(FRAMEXML_SEAM_EVENTS.channelStop, unit);
          } else if (state !== undefined || reason === "success") {
            pump.fire(FRAMEXML_SEAM_EVENTS.castStop, unit, ...this.#castIdentity(effective));
          }
        }
        this.#castStates.delete(event.casterGuid);
      }));
      // 5.18: AUTOFOLLOW_BEGIN with the name and AUTOFOLLOW_END (Wow.exe events 0x165/0x166).
      this.#unsubscribe.push(onFollowChange((change) => {
        if (change.kind === "begin") pump.fire(FRAMEXML_SEAM_EVENTS.autofollowBegin, change.name);
        else pump.fire(FRAMEXML_SEAM_EVENTS.autofollowEnd);
      }));
      // 5.17 (11.11): CURSOR_UPDATE (0x113) whenever what the pointer shows changes (input/HardwareCursor.ts).
      this.#unsubscribe.push(onHardwareCursorChange(() => { pump.fire("CURSOR_UPDATE"); }));
      // 3.02: the request and the outcome (FrameXmlCastEvents.ts).
      this.#unsubscribe.push(world.events.on("SPELL_CAST_SENT", (event) => this.castEvents.onSent(pump, event)));
      this.#unsubscribe.push(world.events.on("SPELL_CAST_RESULT", (event) => this.castEvents.onResult(pump, event)));      // 3.47 (12.10): the client's own refusal of a request on cooldown ends in the same 0x007fecc0 (0x00808200's
      // last call, for the request's caster) — UNIT_SPELLCAST_FAILED with the count the request drew.
      this.#unsubscribe.push(world.events.on("SPELL_CAST_REFUSED_LOCAL", (event) => {
        if (event.casterGuid === undefined || event.castCount === undefined) return;
        this.castEvents.onResult(pump, {
          casterGuid: event.casterGuid, spellId: event.spellId, castCount: event.castCount, result: event.result,
        });
      }));
      // 2.05 (13.10): the own cast's ACTIONBAR_UPDATE_STATE + CURRENT_SPELL_CAST_CHANGED, after the events above.
      this.#unsubscribe.push(frameXmlObserveOwnCastChanges(world, () => this.#pump));
      this.#unsubscribe.push(world.events.on("SPELL_CAST_DELAYED", (event) => {
        const units = this.#castUnits(event.casterGuid); // 3.02: every token
        if (units.length === 0) return;
        const cast = world.casts.get(event.casterGuid);
        const state = this.#castStates.get(event.casterGuid);
        const effective: LiveCastState = state ?? {
          spellId: cast?.spellId ?? 0,
          channel: cast?.channel ?? false,
          castID: cast?.castCount,
        };
        // The protocol has no failure distinction here. DELAYED is the only truthful event.
        for (const unit of units) pump.fire(FRAMEXML_SEAM_EVENTS.castDelayed, unit, ...this.#castIdentity(effective));
      }));
      this.#unsubscribe.push(world.events.on("SPELL_CHANNEL_UPDATE", (event) => {
        // WorldClient emits the zero update immediately before deleting the cast and then emits
        // SPELL_CAST_STOP. Let that STOP become CHANNEL_STOP; this event is only the update edge.
        for (const unit of this.#castUnits(event.casterGuid)) pump.fire(FRAMEXML_SEAM_EVENTS.channelUpdate, unit); // 3.02
      }));
      // SpellBookFrame is deliberately driven through the packet bus instead of claiming the
      // WorldClient's single legacy onSpellsChanged/onCooldownsChanged callbacks. The poll below
      // still catches removals and initial-spell replacement, for which the packet bus has no
      // dedicated event, while these edges make a learned spell/cooldown repaint immediate.
      this.#unsubscribe.push(world.events.on("SPELL_LEARNED", (event) => {
        this.#invalidateSpellEntries();
        pump.fire(FRAMEXML_SEAM_EVENTS.spellsChanged);
        // arg1 is the tab: SpellBookFrame_OnEvent concatenates it into
        // `"SpellBookSkillLineTab"..arg1.."Flash"` (SpellBookFrame.lua:62-64), which raised on a nil
        // for every spell learned. A spell with no tab yet (its line still loading) flashes nothing.
        const tab = this.#context.spellTabFor
          ? this.#context.spellTabFor(event.spellId)
          : this.#spellTabs(world).length > 0 ? 1 : undefined;
        if (tab !== undefined) pump.fire(FRAMEXML_SEAM_EVENTS.learnedSpellInTab, tab);
        this.#spellSignature = this.#spellShapeSignature(world);
      }));
      this.#unsubscribe.push(world.events.on("SPELL_COOLDOWN_STARTED", () => {
        pump.fire(FRAMEXML_SEAM_EVENTS.spellUpdateCooldown);
        this.#spellCooldownSignature = this.#spellCooldownShapeSignature(world);
        this.#reconcileItemCooldowns();
        this.#reconcileActionCooldowns(); // P1-16
      }));
      this.#unsubscribe.push(world.events.on("ITEM_COOLDOWN_STARTED", () => {
        this.#reconcileItemCooldowns();
        this.#reconcileActionCooldowns(); // P1-16
      }));
      // P1-16 review: slots 121–132 under a possess or vehicle bar answer from the pet bar's timers
      // (FrameXmlPossess.ts), and stock ActionButton redraws them only on these two events. Subscribed
      // after `petActions.attach`, so its own handler has stamped the new timers by now.
      this.#unsubscribe.push(world.events.on("PET_COOLDOWNS_CHANGED", () => {
        if (this.possess.mirrorIndex(POSSESS_FIRST_SLOT) === undefined) return;
        this.#mirroredActionSignature = this.#currentMirroredActionSignature();
        pump.fire(FRAMEXML_SEAM_EVENTS.actionCooldown);
        this.#fireActionUsable(pump); // 19.10
      }));
      this.#unsubscribe.push(world.events.on("QUERY_CACHE_CHANGED", (event) => {
        if (event.kind === "cleared") {
          // The realm invalidated every client query answer. Consume one forced refresh on the
          // current quest targets even when the metadata clients deliberately keep their old name
          // visible until replacement data arrives.
          this.#questMetadataPrefetchSignature = "";
          this.#questMetadataInvalidated = true;
          this.#publishQuestLogChange(true);
          return;
        }
        // Every visible piece of gear of every player in view, and every creature nearby, is asked
        // of the server, so a crowd answers a few hundred of these in a burst, and each one rebuilt
        // the signatures below. An answer can only move a signature that read its entry: the
        // carried slots and bags for the containers, the quests' reward, objective and target
        // entries for the log (recorded when each was last built; before that, every answer
        // counts).
        const entry = typeof event.id === "number" ? event.id : undefined;
        const concerns = (entries: Set<number> | undefined): boolean =>
          entry === undefined || entries === undefined || entries.has(entry);
        if (event.kind === "item") {
          // Item quality/name/bag-family metadata can arrive after the inventory update. The
          // signature includes those resolved fields, so ContainerFrame gets one redraw without
          // asking the query cache from a render loop.
          if (concerns(this.#containerEntries)) this.#reconcileContainers();
          // The open bank's slots and bank bags the same way (FrameXmlBank.ts; free with no banker).
          this.bank.reconcile();
          // QuestInfo reward rows use the same synchronous item metadata cache. Once a query
          // arrives, repaint the selected log so an unresolved row becomes a real icon/name.
          if (concerns(this.#questItemIds)) this.#publishQuestLogChange();
          return;
        }
        if (event.kind === "gameObject") {
          if (concerns(this.#questGameObjectIds)) this.#publishQuestLogChange();
          return;
        }
        if (event.kind !== "creature") return;
        if (concerns(this.#questCreatureIds)) this.#publishQuestLogChange();
        this.#reconcileFocus();
        this.#reconcileTargetTarget();
        const namedUnits: readonly [
          "target" | "focus" | "targettarget" | "pet", WorldObjectState | undefined, string,
        ][] = [
          ["target", this.#target(), this.#targetName],
          ["focus", this.#focus(), this.#focusName],
          ["targettarget", this.#targetTarget(), this.#targetTargetName],
          ["pet", this.#pet(), this.#petName],
        ];
        for (const [unit, object, previousName] of namedUnits) {
          if (!object || object.typeId !== TYPEID_UNIT) continue;
          const entry = readField(object, "OBJECT_FIELD_ENTRY");
          if (entry !== event.id) continue;
          const name = this.#targetNameFor(object) ?? "";
          if (name === previousName) continue;
          if (unit === "target") this.#targetName = name;
          else if (unit === "focus") this.#focusName = name;
          else if (unit === "targettarget") this.#targetTargetName = name;
          else this.#petName = name;
          pump.fire(FRAMEXML_SEAM_EVENTS.unitName, unit);
        }
      }));
      // 5.24: a pet's given name arrived (SMSG_PET_NAME_QUERY_RESPONSE): UNIT_NAME_UPDATE for each
      // named unit that is that pet, as the creature-template answer above does for a kind's name.
      this.#unsubscribe.push(world.events.on("PET_NAME_CHANGED", ({ petNumber }) => {
        const petNumberOffset = UPDATE_FIELDS.UNIT_FIELD_PETNUMBER.offset;
        const namedPets: readonly ["target" | "focus" | "targettarget" | "pet", WorldObjectState | undefined, string][] = [
          ["target", this.#target(), this.#targetName],
          ["focus", this.#focus(), this.#focusName],
          ["targettarget", this.#targetTarget(), this.#targetTargetName],
          ["pet", this.#pet(), this.#petName],
        ];
        for (const [unit, object, previousName] of namedPets) {
          if (!object || object.typeId !== TYPEID_UNIT || object.fields.get(petNumberOffset) !== petNumber) continue;
          const name = this.#targetNameFor(object) ?? "";
          if (name === previousName) continue;
          if (unit === "target") this.#targetName = name;
          else if (unit === "focus") this.#focusName = name;
          else if (unit === "targettarget") this.#targetTargetName = name;
          else this.#petName = name;
          pump.fire(FRAMEXML_SEAM_EVENTS.unitName, unit);
        }
      }));
      this.#unsubscribe.push(world.events.on("AURA_CHANGED", ({ guid }) => {
        // 3.02: a casting unit's immunities may have moved (Wow.exe 0x0072f5d0, before UNIT_AURA).
        this.castEvents.onAuraChanged(pump, guid);
        // Focus is client-owned and ToT is derived from a mutable target field; reconcile both
        // before accepting an aura packet so an old GUID cannot repaint a newly bound unit token.
        this.#reconcileFocus();
        this.#reconcileTargetTarget();
        if (guid === this.#selfGuid()) {
          this.#auraSignature = this.#auraShapeSignature("player");
          pump.fire(FRAMEXML_SEAM_EVENTS.aura, "player");
        } else if (guid === this.#targetGuid && this.#target()?.guid === guid) {
          this.#targetAuraSignature = this.#auraShapeSignature("target");
          pump.fire(FRAMEXML_SEAM_EVENTS.aura, "target");
        } else if (guid === this.#focusGuid && this.#focus()?.guid === guid) {
          this.#focusAuraSignature = this.#auraShapeSignature("focus");
          pump.fire(FRAMEXML_SEAM_EVENTS.aura, "focus");
        } else if (guid === this.#targetTargetGuid && this.#targetTarget()?.guid === guid) {
          this.#targetTargetAuraSignature = this.#auraShapeSignature("targettarget");
          pump.fire(FRAMEXML_SEAM_EVENTS.aura, "targettarget");
        } else if (guid === this.#petGuid && this.#pet()?.guid === guid) {
          this.#petAuraSignature = this.#auraShapeSignature("pet");
          pump.fire(FRAMEXML_SEAM_EVENTS.aura, "pet");
        } else {
          const partyUnit = this.#partyUnitForGuid(guid);
          if (partyUnit) pump.fire(FRAMEXML_SEAM_EVENTS.aura, partyUnit);
        }
      }));
      this.#unsubscribe.push(world.events.on("PARTY_MEMBER_STATS", ({ guid }) => {
        this.#publishPartyStats(guid);
      }));
      // If FrameXML mounted after the inventory packet, seed the current player containers once.
      this.#reconcileContainers(true);
      this.#reconcilePaperDoll(true);
      this.#publishQuestLogChange(true);
      this.#publishQuestUnitChange();
      // WorldMapFrame normally primes this edge, but it is outside the bounded vertical world
      // slice. Replay it once so WatchFrame can apply its local-zone filter on first paint.
      pump.fire(FRAMEXML_SEAM_EVENTS.worldMapUpdate);
      this.#publishReputationChanged(true);
      this.#publishHonorChanged("all", true);
      if (this.#talentResolvers.talentSnapshot() !== undefined) {
        this.#talentMetadataRevision = this.#context.talentMetadataRevision?.() ?? 0;
        pump.fire(FRAMEXML_SEAM_EVENTS.talentsChanged);
      }
      if (this.#talentResolvers.petTalentSnapshot() !== undefined) {
        this.#talentMetadataRevision = this.#context.talentMetadataRevision?.() ?? 0;
        pump.fire(FRAMEXML_SEAM_EVENTS.petTalentsChanged);
      }
    }
    // If the list arrived before FrameXML mounted, expose it once to the freshly loaded stock
    // root; subsequent packet callbacks and the bounded poll use the same signature gate.
    this.#reconcileMerchant(true);
    pump.fire(FRAMEXML_SEAM_EVENTS.actionSlotChanged, 0);
    pump.fire(FRAMEXML_SEAM_EVENTS.actionCooldown);
    // FrameXML may mount after the server's initial aura packet. Seed one redraw only when there
    // is a real aura snapshot; an empty world needs no synthetic edge and keeps old seam fakes
    // that do not expose aura state compatible.
    if (this.#auraSignature !== "") pump.fire(FRAMEXML_SEAM_EVENTS.aura, "player");
    if (this.isBattlefieldArena()) {
      this.#arenaWasPublished = true;
      pump.fire(FRAMEXML_SEAM_EVENTS.battlefieldList);
      pump.fire(FRAMEXML_SEAM_EVENTS.arenaShow);
    }
  }

  detach(): void {
    this.encounters.detach();
    this.worldEvents.detach();
    this.worldStates.detach();
    this.calendar.detach();
    this.lfd.detach();
    detachLiveFrameXmlNpcWindows(this);
    this.loot.detach();
    this.popups.detach();
    this.friends.detach();
    this.mail.detach();
    this.trade.detach();
    this.currency.detach();
    this.help.detach(); // 3.24
    this.arena.detach();
    this.auction.detach();
    this.socket.detach();
    this.inspect.detach();
    this.repair.detach();
    this.inventoryAlerts.detach();
    this.worldEntry.detach();
    this.autoComplete.detach(); // L5c 3.18
    this.#unobserveSpellCursors?.();
    this.#unobserveSpellCursors = undefined;
    this.barber.detach();
    this.glyphs.detach();
    this.companions.detach();
    this.titles.detach();
    this.equipmentSets.detach();
    this.achievement.detach();
    this.guildBank.detach();
    this.tradeSkill.detach();
    this.macros.detach();
    this.cursor.detach();
    this.keyBindings.detach();
    this.map.detach();
    this.hudMechanics.detach();
    this.combatLog.detach();
    this.multiCast.detach();
    this.petActions.detach();
    this.chatColors.detach();
    this.threat.detach();
    this.mechanics.detach();
    this.possess.detach(); // 11.02-IF
    this.vehicle.detach(); // 11.02-F2
    this.vehicleAim.detach(); // 11.02-E
    this.petDeclension.detach(); // L17 3.09
    this.scoreboard.detach();
    this.areaSpiritHealer.detach(); // L3 5.25
    this.difficulty.detach();
    this.talentGroup.detach();
    this.talentPreview.detach();
    this.questShare.detach();
    this.serverPrompts.detach();
    this.questLog.detach();
    this.#autoRepeat.detach();
    this.arenaRoster.detach();
    this.clearCursor();
    this.#releaseNativeBankCursor?.();
    this.#releaseNativeBankCursor = undefined;
    for (const off of this.#unsubscribe.splice(0)) off();
    this.#castStates.clear();
    this.#pump = undefined;
    this.#polledAt = Number.NEGATIVE_INFINITY;
    this.#barSignature = "";
    this.#spellSignature = "";
    this.#spellCooldownSignature = "";
    this.#merchantSignature = "";
    this.#containerSignatures.clear();
    this.#inventorySignature = "";
    this.#statsSignature = "";
    this.#resistanceSignature = "";
    this.#attackPowerSignature = "";
    this.#rangedAttackPowerSignature = "";
    this.#attackSpeedSignature = "";
    this.#damageSignature = "";
    this.#rangedDamageSignature = "";
    this.#damageModifierSignature = "";
    this.#questLogSignature = "";
    this.#unitQuestLogSignature = "";
    this.#questProgressSignature = "";
    this.#questMetadataPrefetchSignature = "";
    this.#questMetadataInvalidated = false;
    this.#questSelectionId = 0;
    this.#invalidateCurrentMapQuestIds();
    this.#reputationSignature = "";
    this.#honorSignature = "";
    this.#honorCurrencySignature = "";
    this.#selectedFactionId = undefined;
    this.#arenaListWorld = undefined;
    this.#arenaListReference = undefined;
    this.#arenaListFresh = false;
    this.#arenaWasPublished = false;
    this.#arenaClosing = false;
    this.#collapsedFactionIds.clear();
    this.#unwatchedQuestIds.clear();
    this.#invalidateSpellEntries();
    this.#health = -1;
    this.#power = -1;
    this.#powerMax = -1;
    this.#powerType = -1;
    this.#targetGuid = undefined;
    this.#targetName = "";
    this.#targetTargetGuid = undefined;
    this.#targetTargetName = "";
    this.#focusGuid = undefined;
    this.#focusName = "";
    this.#petGuid = undefined;
    this.#petName = "";
    this.#partySignature = "";
    this.#zoneKnown = false;
    this.#zoneMapId = undefined;
    this.#zoneId = undefined;
    this.#areaId = undefined;
    this.#worldMapAreaKnown = false;
    this.#worldMapAreaId = undefined;
    this.#zoneText = "";
    this.#zoneSubZoneText = "";
    this.#auraSignature = "";
    this.#targetAuraSignature = "";
    this.#focusAuraSignature = "";
    this.#targetTargetAuraSignature = "";
    this.#petAuraSignature = "";
    this.#chatLineId = 0;
    this.#mouseoverGuid = undefined;
    this.#trackingSignature = "";
    this.#mailSignature = "";
    this.#mailQueryWorld = undefined;
    this.#lfgSignature = "";
    this.#instanceSignature = "";
  }

  #selfGuid(): bigint | undefined {
    return this.#context.world()?.state.selfGuid;
  }

  /** Emit one parsed line, translating the GUID/name boundary before Lua sees it. */
  #emitChatMessage(pump: FrameXmlSeamPump, world: WorldClient, message: ChatMessage): void {
    if (message.language === (LANG_ADDON | 0) || message.type === CHAT_MSG_ADDON) return;
    // An achievement line's `$a` link and `$g` gender are the client's to write, from the catalog;
    // the line waits for it once (FrameXmlAchievement.chatLine).
    const written = this.achievement.chatLine(message, (line) => { if (this.#pump === pump) this.#emitChatMessage(pump, world, line); });
    if (!written) return;
    message = written;
    if (message.channelNotice && this.#emitChannelNotice(pump, world, message.channelNotice)) return;
    const mappedEventName = frameXmlChatEventName(message.type);
    const eventName = mappedEventName ?? "CHAT_MSG_SYSTEM";
    const fallback = mappedEventName === undefined;
    const channel = message.type === CHAT_MSG_CHANNEL
      ? this.#channelInfo(world, message.channel)
      : undefined;
    // A channel line without a joined-channel match would be dropped by stock ChatFrame anyway;
    // suppressing it here also keeps the seam honest while the native chat is owned by FrameXML.
    if (message.type === CHAT_MSG_CHANNEL && channel === undefined) return;
    // Text the client wrote itself is prose: its pipes are doubled so stock parses them as
    // literal characters (`ChatMessage.local`). Server text keeps every escape it was sent with.
    const text = message.local ? frameXmlEscapeLocalChatText(message.text) : message.text;
    const displayMessage: ChatMessage = fallback
      ? {
        ...message,
        text,
        type: CHAT_MSG_SYSTEM,
        language: 0,
        senderGuid: 0n,
        senderName: "",
        receiverGuid: 0n,
        receiverName: "",
        channel: "",
        tag: 0,
      }
      : text === message.text ? message : { ...message, text };
    const sender = fallback ? "" : displayMessage.senderName
      || (displayMessage.senderGuid === world.state.selfGuid ? world.selfName : undefined)
      || (displayMessage.senderGuid === 0n ? "" : world.displayName(displayMessage.senderGuid));
    const args = frameXmlChatEventArgs(
      displayMessage,
      sender ?? "",
      ++this.#chatLineId,
      channel?.number ?? 0,
      channel?.shortName,
      channel?.displayName,
      this.locale,
      channel?.zoneChannelId ?? 0,
    );
    pump.fire(eventName, ...args);
  }

  /**
   * One `SMSG_CHANNEL_NOTIFY` as the client raises it: `CHAT_MSG_CHANNEL_NOTICE` (`_USER`, `_JOIN`,
   * `_LEAVE`) with stock's layout — `arg1` the notice token, `arg2` the player it is about, `arg4`
   * «N. name», `arg5` the second player (who kicked, who banned), `arg7` the zone channel id,
   * `arg8` the number, `arg9` the short name, and a number in `arg10`, which stock compares with 0
   * (ChatFrame.lua:2796). This is what keeps stock ChatFrame's own channel list true: it drops a
   * channel on `YOU_LEFT` alone (:2714-2717) and re-reads `GetChatWindowChannels` on
   * `UPDATE_CHAT_WINDOWS`, raised here ahead of a `YOU_JOINED` so the new channel is on the list
   * its own notice is filtered against.
   *
   * A join that replaced the zone channel of the same id (`ChannelNotify.replacedChannel`) is the
   * client's `YOU_CHANGED` («Смена канала: [1. Общий: Западный край]», changed channel: [1. General: Westfall],
   * GlobalStrings.lua:1611). Its id and number are the old channel's; the list is re-read ahead of it only when the
   * name stock lists has changed (`#chatWindowsUpdated`).
   *
   * False — and the caller writes the native system line as before — when stock has no sentence
   * for the code, or the notice is about a channel the player is not in: stock shows a channel
   * notice only for a channel on its list (:2697-2724), so «wrong password» or «not in area» for a
   * channel never joined would be swallowed. `INVITE` is the exception stock itself makes.
   */
  #emitChannelNotice(pump: FrameXmlSeamPump, world: WorldClient, notice: ChannelNotify): boolean {
    const changed = notice.code === CHAT_YOU_JOINED_NOTICE && notice.replacedChannel !== undefined;
    const shape = changed
      ? { event: "CHAT_MSG_CHANNEL_NOTICE", token: "YOU_CHANGED" } as const
      : frameXmlChannelNotice(notice.code, notice.oldMemberFlags, notice.newMemberFlags);
    if (!shape) return false;
    const channel = this.#channelInfo(world, notice.channel);
    if (!channel && shape.token !== "INVITE") return false;
    if (notice.code === CHAT_YOU_JOINED_NOTICE) this.#chatWindowsUpdated(pump, !changed);
    const nameOf = (guid: bigint): string => guid === 0n ? ""
      : world.names?.get(guid) ?? (guid === world.state.selfGuid ? world.selfName : undefined)
        ?? world.displayName(guid);
    pump.fire(
      shape.event,
      shape.token,
      notice.name || nameOf(notice.guid),
      "",
      channel?.displayName ?? notice.channel,
      nameOf(notice.actorGuid),
      "",
      notice.channelId,
      channel?.number ?? 0,
      channel?.shortName ?? shortChannelName(notice.channel),
      0,
      ++this.#chatLineId,
      frameXmlGuid(notice.guid),
    );
    return true;
  }

  /**
   * Resolve an incoming channel name to stock ChatFrame's 1-based current channel slot: the held
   * channel of that exact name, else the first one sharing its short name (a replayed line from a
   * zone channel since swapped for the next zone's).
   */
  #channelInfo(world: WorldClient, channel: string): LiveChatChannel | undefined {
    if (!channel || !(world.channels instanceof Map)) return undefined;
    const wanted = shortChannelName(channel);
    const info = (name: string, number: number, channelId: number | undefined): LiveChatChannel => ({
      number,
      shortName: shortChannelName(name),
      displayName: displayChannelName(name, number),
      zoneChannelId: channelId ?? 0,
    });
    let byShortName: LiveChatChannel | undefined;
    let index = 1;
    for (const [name, held] of world.channels) {
      if (typeof name === "string") {
        if (name === channel) return info(name, index, held?.channelId);
        if (byShortName === undefined && shortChannelName(name) === wanted) {
          byShortName = info(name, index, held?.channelId);
        }
      }
      index += 1;
    }
    return byShortName;
  }

  /**
   * Raise UPDATE_CHAT_WINDOWS when `GetChatWindowChannels(1)` answers something new, or always
   * when `force`d (attach, a plain join, a replay that held notices).
   *
   * Every UPDATE_CHAT_WINDOWS re-runs `FloatingChatFrame_Update` and `ChatFrame_ConfigEventHandler`
   * for each window, and both `Show()` a window whose `shown` is set (FloatingChatFrame.lua:138-142,
   * ChatFrame.lua:2506-2508), while nothing in stock re-hides the dock's unselected frames
   * afterwards. The client itself raises this event only when chat settings load, so window 1's
   * `shown` is the chat cache's flag ChatFrame1 wrote from its own OnShow/OnHide
   * ({@link frameXmlGeneralWindowInfo}): with «Журнал боя» (combat log) selected it is false and the update only
   * re-reads the lists. Before that, measured on the stock corpus, one update left ChatFrame1 and
   * ChatFrame2 both shown until «Общий» (general) was clicked. A member count or a roster, which change
   * nothing stock reads, still raise nothing.
   *
   * A zone channel swapped in its slot still does when its name changes, as the dataset's
   * «Общий: %s» (General) does (ChatChannels.dbc): stock matches a channel only while the incoming "N. name"
   * is longer than the listed name (ChatFrame.lua:2708), so a stale «Общий: Элвиннский лес» (General: Elwynn Forest) on
   * the list would swallow every line of a shorter «Общий: Даларан».
   */
  #chatWindowsUpdated(pump: FrameXmlSeamPump, force = false): void {
    const signature = JSON.stringify(this.chatWindowChannels(1));
    if (!force && signature === this.#chatWindowsSignature) return;
    this.#chatWindowsSignature = signature;
    pump.fire(FRAMEXML_SEAM_EVENTS.chatWindowsUpdated);
  }

  /** Replay only the newest bounded non-addon lines; the world backlog itself remains untouched. */
  #replayChat(world: WorldClient, pump: FrameXmlSeamPump): void {
    const replay: ChatMessage[] = [];
    const chatLog = world.chatLog ?? [];
    for (let index = chatLog.length - 1; index >= 0 && replay.length < 128; index -= 1) {
      const message = chatLog[index];
      if (message === undefined) continue;
      if (message.language === (LANG_ADDON | 0) || message.type === CHAT_MSG_ADDON) continue;
      replay.push(message);
    }
    replay.reverse();
    for (const message of replay) this.#emitChatMessage(pump, world, message);
    // A replayed `YOU_LEFT` takes its channel off stock's list even when the player has since
    // joined it again; one more UPDATE_CHAT_WINDOWS leaves the list as the world has it now.
    if (replay.some((message) => message.channelNotice !== undefined)) this.#chatWindowsUpdated(pump, true);
  }

  /**
   * Reconcile the cheap raw location edge and, when due, the optional AreaClient's resolved shape.
   * The latter is a second freshness key because its cache can become ready after IDs are stable.
   */
  #reconcileZone(resolveShape: boolean): void {
    const pump = this.#pump;
    const world = this.#context.world();
    if (!pump || !world) return;
    const context = world.worldStateContext;
    const mapId = world.mapId ?? context?.mapId;
    const zoneId = context?.zoneId;
    const areaId = context?.areaId;
    // No world location yet: do not publish a fake initial zone and do not mark this as seen. A
    // later INIT_WORLD_STATES packet remains a real first-area edge.
    if (mapId === undefined && zoneId === undefined && areaId === undefined) return;
    // Under the loading curtain nothing is compared or recorded: the first tick after it sees the
    // difference from the last published place and resolves it at once (one edge, not two).
    if (this.#context.worldLoading?.() === true) return;
    const locationChanged = !this.#zoneKnown
      || this.#zoneMapId !== mapId || this.#zoneId !== zoneId || this.#areaId !== areaId;
    // A raw location transition must resolve immediately to preserve one edge. When IDs are
    // stable, only the existing throttled poll asks the optional AreaClient resolver again; this
    // keeps late metadata fresh without turning every rendered frame into an area lookup.
    if (!locationChanged && !resolveShape) return;
    const zone = this.#minimapZone();
    const zoneText = zone?.zoneText ?? "";
    const subZoneText = zone?.subZoneText ?? "";
    const textChanged = zoneText !== this.#zoneText || subZoneText !== this.#zoneSubZoneText;
    if (!textChanged && !locationChanged) return;
    const previousMapId = this.#zoneMapId;
    const previousZoneId = this.#zoneId;
    const first = !this.#zoneKnown;
    this.#zoneKnown = true;
    this.#zoneMapId = mapId;
    this.#zoneId = zoneId;
    this.#areaId = areaId;
    this.#zoneText = zoneText;
    this.#zoneSubZoneText = subZoneText;
    // The client's zone setter (Wow.exe 0x005204C0) raises one event per change, never two:
    // another zone id is ZONE_CHANGED_NEW_AREA; the same zone with a changed zone or sub-zone name
    // is ZONE_CHANGED, or ZONE_CHANGED_INDOORS when the player is inside an indoor WMO group; any
    // other change (another area id with the same names, a PvP answer) raises nothing, the getters
    // being read on demand. Its zone id is cleared only when the world is torn down for the login
    // or character screen (0x00529160 from 0x00406510), so the first place after entering the
    // world is always a NEW_AREA — which is also the one edge a late mount needs for
    // Minimap_Update. A worldport keeps the id: the same zone after it raises nothing. The server's
    // zone ids are per map, so another map is another zone here too.
    if (first || previousMapId !== mapId || previousZoneId !== zoneId) {
      pump.fire(FRAMEXML_SEAM_EVENTS.zoneChangedNewArea);
    } else if (textChanged) {
      pump.fire(this.#context.playerIndoors?.() === true
        ? FRAMEXML_SEAM_EVENTS.zoneChangedIndoors
        : FRAMEXML_SEAM_EVENTS.zoneChanged);
    }
  }

  #minimapZone(): FrameXmlMinimapZone | undefined {
    const world = this.#context.world();
    const context = world?.worldStateContext;
    return this.#context.minimapZone?.(
      world?.mapId ?? context?.mapId,
      context?.zoneId,
      context?.areaId,
    );
  }

  #resolvedWorldMapAreaId(): number | undefined {
    const areaId = this.#context.worldMapAreaId?.();
    return typeof areaId === "number" && Number.isSafeInteger(areaId) && areaId >= 0
      ? areaId
      : undefined;
  }

  /**
   * AreaClient is filled asynchronously after the world-state packet. Keep the WatchFrame POI
   * filter fresh on the existing 60 ms poll, while stable area metadata stays completely quiet.
   */
  #reconcileWorldMapArea(resolve: boolean): void {
    if (!resolve || !this.#pump) return;
    const next = this.#resolvedWorldMapAreaId();
    if (!this.#worldMapAreaKnown) {
      this.#worldMapAreaKnown = true;
      this.#worldMapAreaId = next;
      return;
    }
    if (next === this.#worldMapAreaId) return;
    this.#worldMapAreaId = next;
    this.#invalidateCurrentMapQuestIds();
    this.#pump.fire(FRAMEXML_SEAM_EVENTS.worldMapUpdate);
  }

  #castIdentity(cast: LiveCastState): readonly [string, string, number | undefined] {
    const metadata = this.#context.spell(cast.spellId);
    const name = metadata?.name ?? `Заклинание ${cast.spellId}`;
    return [name, metadata?.rank ?? "", cast.castID];
  }

  /** The book only exposes resolved, non-hidden rows; metadata arrival is part of the signature. */
  #resolvedSpellEntries(world = this.#context.world()): readonly { id: number; slot: number }[] {
    if (!world) return [];
    return (world.knownSpells ?? [])
      .map((known, order) => ({ id: known.id, slot: Number.isFinite(known.slot) ? known.slot : order }))
      .filter(({ id }) => {
        const metadata = this.#context.spell(id);
        return metadata !== undefined && metadata.hidden !== true;
      })
      .sort((left, right) => left.slot - right.slot || left.id - right.id);
  }

  #invalidateSpellEntries(): void {
    this.#spellEntriesCache = undefined;
    this.#spellEntriesCacheWorld = undefined;
    this.#spellEntriesCacheKnown = undefined;
    this.#spellEntriesCacheTabs = undefined;
  }

  #spellEntries(world = this.#context.world()): readonly { id: number; slot: number }[] {
    const known = world?.knownSpells;
    const suppliedTabs = this.#context.spellTabs?.();
    const tabs = suppliedTabs ?? EMPTY_SPELL_TABS;
    if (this.#spellEntriesCacheWorld === world && this.#spellEntriesCacheKnown === known
      && this.#spellEntriesCacheTabs === suppliedTabs
      && this.#spellEntriesCache !== undefined) return this.#spellEntriesCache;
    const entries = [...this.#resolvedSpellEntries(world)];
    // A host that supplies a tab resolver owns the not-ready state as well.  In particular, the
    // world mount deliberately returns [] while TalentClient is still loading; do not turn that
    // authoritative empty answer into the legacy one-undivided-tab fallback below.  Older seam
    // hosts which do not provide either callback retain the pre-SpellBook fallback behaviour.
    const normalized = this.#context.spellTabs !== undefined
      ? (tabs.length === 0 ? [] : entries)
      : entries;
    const tabbed = this.#context.spellTabs !== undefined && tabs.length > 0 && this.#context.spellTabFor
      ? normalized
      // Once a host has authoritative skill-line tabs, a resolved spell with no line is not a
      // spellbook row (the native Spellbook applies the same boundary). Keeping it out also keeps
      // each tab's offset/count tuple aligned with the global book index.
      .filter(({ id }) => {
        const tab = this.#context.spellTabFor?.(id);
        return tab !== undefined && tab >= 1 && tab <= tabs.length;
      })
      .sort((left, right) => {
        const leftTab = this.#context.spellTabFor?.(left.id) ?? Number.MAX_SAFE_INTEGER;
        const rightTab = this.#context.spellTabFor?.(right.id) ?? Number.MAX_SAFE_INTEGER;
        return leftTab - rightTab || left.slot - right.slot || left.id - right.id;
      })
      : normalized;
    this.#spellEntriesCacheWorld = world;
    this.#spellEntriesCacheKnown = known;
    this.#spellEntriesCacheTabs = suppliedTabs;
    this.#spellEntriesCache = tabbed;
    return tabbed;
  }

  #spellShapeSignature(world = this.#context.world()): string {
    return this.#spellEntries(world).map(({ id, slot }) => {
      const metadata = this.#context.spell(id);
      return `${id}:${slot}:${metadata?.name ?? ""}:${metadata?.rank ?? ""}:${metadata?.iconPath ?? ""}:${this.#context.spellTabFor?.(id) ?? ""}`;
    }).join(",");
  }

  #spellCooldownShapeSignature(world = this.#context.world()): string {
    if (!world) return "";
    const timers = [...(world.cooldownSnapshots ?? new Map()).entries()]
      .filter(([spellId, snapshot]) => this.#context.spell(spellId) !== undefined
        && snapshot.endsAt > this.#context.monotonic())
      .sort(([left], [right]) => left - right)
      .map(([spellId, snapshot]) => `${spellId}:${snapshot.startedAt}:${snapshot.duration}:${snapshot.endsAt}`)
      .join(",");
    // 3.37(a): the book greys a held spell too (`GetSpellCooldown` 0,0,0 with the spell refused), so
    // a hold's release repaints it even when no timer starts.
    const holds = world.cooldownHolds;
    if (!holds || holds.size === 0) return timers;
    return `${timers}|h:${[...holds.keys()].sort((left, right) => left - right).join(",")}`;
  }

  #spellEntry(index: number, world = this.#context.world()): { id: number; slot: number } | undefined {
    if (!Number.isInteger(index) || index < 1) return undefined;
    return this.#spellEntries(world)[index - 1];
  }

  #spellId(value: number, world = this.#context.world()): number | undefined {
    const entry = this.#spellEntry(value, world);
    if (entry) return entry.id;
    // This fallback is useful to host probes and harmless for Lua: stock SpellBookFrame passes a
    // 1-based book slot, while a few addons pass a spell id to the same C APIs.
    return world?.knownSpells?.some((known) => known.id === value) ? value : undefined;
  }

  #spellTabs(world = this.#context.world()): readonly FrameXmlSpellTabInfo[] {
    const supplied = this.#context.spellTabs?.();
    if (this.#context.spellTabs !== undefined) return supplied ?? EMPTY_SPELL_TABS;
    const count = this.#resolvedSpellEntries(world).length;
    return count === 0 ? [] : [["", "", 0, count, 0, count]];
  }

  #castInfo(
    unit: "player" | "target" | "focus" | "targettarget" | "pet",
    channel: boolean,
  ): FrameXmlCastingInfo | FrameXmlChannelInfo | undefined {
    const world = this.#context.world();
    const guid = unit === "player" ? world?.state.selfGuid
      : unit === "target" ? this.#target()?.guid
        : unit === "focus" ? this.#focus()?.guid
          : unit === "targettarget" ? this.#targetTarget()?.guid
            : this.#pet()?.guid;
    const pump = this.#pump;
    if (guid === undefined || !world || !pump) return undefined;
    const cast = world.casts.get(guid);
    if (!cast || cast.channel !== channel) return undefined;
    const metadata = this.#context.spell(cast.spellId);
    const name = metadata?.name ?? `Заклинание ${cast.spellId}`;
    const rank = metadata?.rank ?? "";
    const texture = metadata?.iconPath ?? "";
    // `startedAt` is performance.now() while the Lua API is GetTime() milliseconds. Align the
    // epochs through the elapsed monotonic interval instead of exposing either raw clock.
    const startMs = pump.now() * 1000 - (this.#context.monotonic() - cast.startedAt);
    const endMs = startMs + cast.duration;
    const notInterruptible = this.castEvents.notInterruptible(guid);
    if (channel) {
      return [name, rank, name, texture, startMs, endMs, false, notInterruptible];
    }
    return [name, rank, name, texture, startMs, endMs, false, cast.castCount, notInterruptible];
  }

  // ---- player containers -----------------------------------------------

  /** Map stock bag ids to the inventory projection's host bag/slot layout. */
  #liveContainer(id: number, inventory: PlayerInventoryState, world: WorldClient): LiveContainer | undefined {
    if (id === 0) {
      return { id, slots: inventory.backpack, name: "Рюкзак", bagFamily: 0 };
    }
    if (id === -2) {
      return { id, slots: inventory.keyring, name: "Связка ключей", bagFamily: 0 };
    }
    // BANK_CONTAINER (-1) and the bank bags 5..11, stock BankFrame's containers (FrameXmlBank.ts).
    if (frameXmlIsBankContainer(id)) {
      return frameXmlBankContainer(id, inventory, (entry) => {
        const template = this.#itemTemplate(world, entry);
        return template?.found ? template : undefined;
      });
    }
    if (!Number.isInteger(id) || id < 1 || id > 4) return undefined;
    const bag = inventory.bags.find((candidate) => candidate.bagSlot === INVENTORY_SLOT_BAG_START + id - 1);
    if (!bag) return undefined;
    const template = this.#itemTemplate(world, entryOf(bag.bag));
    return {
      id,
      slots: bag.slots,
      name: template?.found ? template.name : undefined,
      bagFamily: template?.found ? template.bagFamily : undefined,
    };
  }

  /** `entries`, when given, collects every item entry the projection is read from. */
  #liveContainers(world = this.#context.world(), entries?: Set<number>): Map<number, LiveContainer> {
    const result = new Map<number, LiveContainer>();
    if (!world) return result;
    // Focused seams may expose a world shell before its object map is ready. Inventory reads are
    // unavailable in that snapshot; leave the container projection empty until it is authoritative.
    if (typeof world.state.objects?.get !== "function") return result;
    const inventory = playerInventory(world.state);
    if (!inventory) return result;
    // A carried bag's own template names its stock container (1-4, `#liveContainer`).
    if (entries) for (const bag of inventory.bags) entries.add(entryOf(bag.bag));
    for (const id of [-2, 0, 1, 2, 3, 4]) {
      const container = this.#liveContainer(id, inventory, world);
      if (!container) continue;
      result.set(id, container);
      if (entries) for (const slot of container.slots) entries.add(entryOf(slot.item));
    }
    return result;
  }

  #liveContainerSlot(bagId: number, slot: number): ItemSlotState | undefined {
    if (!Number.isInteger(slot) || slot < 1) return undefined;
    const world = this.#context.world();
    if (!world || typeof world.state.objects?.get !== "function") return undefined;
    const inventory = playerInventory(world.state);
    if (!inventory) return undefined;
    return this.#liveContainer(bagId, inventory, world)?.slots[slot - 1];
  }

  #containerShapeSignature(container: LiveContainer): string {
    return [
      container.slots.length,
      container.name ?? "",
      container.bagFamily ?? "",
      ...container.slots.map((slot) => [
        slot.guid,
        entryOf(slot.item),
        stackCount(slot),
        slot.item ? this.#itemTemplate(this.#context.world(), entryOf(slot.item))?.quality ?? "" : "",
        slot.item ? this.#itemTexture(entryOf(slot.item)) ?? "" : "",
      ].join(":")),
    ].join("|");
  }

  /** Turn one coalesced inventory/cache mutation into the stock BAG_UPDATE(id) edges. */
  #reconcileContainers(force = false): void {
    const pump = this.#pump;
    if (!pump) return;
    const entries = new Set<number>();
    const next = this.#liveContainers(undefined, entries);
    this.#containerEntries = entries;
    const changed = new Set<number>();
    for (const id of this.#containerSignatures.keys()) {
      if (!next.has(id)) changed.add(id);
    }
    const signatures = new Map<number, string>();
    for (const [id, container] of next) {
      const signature = this.#containerShapeSignature(container);
      signatures.set(id, signature);
      if (force || this.#containerSignatures.get(id) !== signature) changed.add(id);
    }
    this.#containerSignatures = signatures;
    for (const id of [...changed].sort((left, right) => left - right)) {
      pump.fire(FRAMEXML_SEAM_EVENTS.bagUpdate, id);
    }
  }

  #currentMoney(): number | undefined {
    // Focused seams can expose a self GUID before the object map is populated. Keep that
    // incomplete snapshot unknown instead of making the money read take down attach/tick.
    const world = this.#context.world();
    const guid = world?.state.selfGuid;
    const objects = world?.state.objects;
    const player = guid !== undefined && typeof objects?.get === "function"
      ? objects.get(guid) : undefined;
    const money = player ? playerFields.money(player) : undefined;
    return money === undefined || !Number.isFinite(money) ? undefined : Math.max(0, Math.trunc(money));
  }

  /** Publish one PLAYER_MONEY edge for each authoritative coinage transition. */
  #reconcileMoney(): void {
    const pump = this.#pump;
    if (!pump) return;
    const next = this.#currentMoney();
    // An absent player/world is an unknown snapshot, not a coinage transition. Preserve the last
    // authoritative value and wait for a real field value before publishing PLAYER_MONEY.
    if (next === undefined) return;
    if (next === this.#money) return;
    this.#money = next;
    pump.fire(FRAMEXML_SEAM_EVENTS.playerMoney);
  }

  #reconcileBankSlots(): void {
    const bought = this.bankSlots()?.[0];
    if (bought === undefined || bought === this.#bankSlotsBought) return;
    this.#bankSlotsBought = bought;
    this.#pump?.fire(FRAMEXML_SEAM_EVENTS.playerBankBagSlotsChanged);
  }

  #reconcileComboPoints(): void {
    const next = String(this.comboPoints("player", "target"));
    if (next === this.#comboSignature) return;
    this.#comboSignature = next;
    this.#pump?.fire(FRAMEXML_SEAM_EVENTS.unitComboPoints, "player");
  }

  #shapeshiftForms() {
    return frameXmlShapeshiftForms(this.#context.world()?.knownSpells ?? [],
      this.#context.spell, this.#context.spellAbilities);
  }

  #shapeshiftActive(form: FrameXmlShapeshiftForm): boolean {
    const world = this.#context.world();
    const player = this.#self();
    if (!world || !player) return false;
    if (form.formId !== undefined) return unitField.shapeshiftForm(player) === form.formId;
    return world.aurasFor(player.guid).some((aura) => aura.spellId === form.spellId
      && (aura.casterGuid === undefined || aura.casterGuid === player.guid));
  }

  #reconcileShapeshiftForms(): void {
    const next = this.#shapeshiftForms()
      .map((form) => `${form.spellId}:${form.order}:${form.texture}:${form.name}`).join("|");
    if (next === this.#shapeshiftSignature) return;
    this.#shapeshiftSignature = next;
    this.#shapeshiftActiveSignature = "";
    this.#pump?.fire(FRAMEXML_SEAM_EVENTS.updateShapeshiftForms);
    this.#reconcileShapeshiftActive();
  }

  #reconcileShapeshiftActive(): void {
    const next = this.#shapeshiftForms().map((form) => this.#shapeshiftActive(form) ? "1" : "0").join("");
    if (next === this.#shapeshiftActiveSignature) return;
    this.#shapeshiftActiveSignature = next;
    this.#pump?.fire(FRAMEXML_SEAM_EVENTS.updateShapeshiftForm);
  }

  #reconcileBonusActionBar(): void {
    const next = this.bonusBarOffset();
    if (next === this.#bonusActionBarOffset) return;
    this.#bonusActionBarOffset = next;
    this.#pump?.fire(FRAMEXML_SEAM_EVENTS.updateBonusActionBar);
  }

  #shapeshiftCooldownRemaining(spellId: number, now: number): number {
    const world = this.#context.world();
    const direct = Math.max(0, (world?.cooldownSnapshots?.get(spellId)?.endsAt ?? 0) - now);
    return Math.max(direct, world?.cooldownRemaining?.(spellId, now) ?? 0);
  }

  #reconcileShapeshiftCooldowns(): void {
    const world = this.#context.world();
    const now = this.#context.monotonic();
    const next = this.#shapeshiftForms().map((form) => {
      // 3.47 (12.10): the snapshot GetShapeshiftFormCooldown answers from (`cooldownState`: a category part too),
      // and a hold, which starts and ends with no timer moving.
      if (world?.isSpellOnHold?.(form.spellId)) return `${form.spellId}:h`;
      const cooldown = world?.cooldownState?.(form.spellId);
      const remaining = this.#shapeshiftCooldownRemaining(form.spellId, now);
      return remaining > 0
        ? `${form.spellId}:${cooldown?.startedAt ?? ""}:${cooldown?.duration ?? ""}:${Math.round(now + remaining)}` : "";
    }).join("|");
    if (next === this.#shapeshiftCooldownSignature) return;
    this.#shapeshiftCooldownSignature = next;
    this.#pump?.fire(FRAMEXML_SEAM_EVENTS.updateShapeshiftCooldown);
    this.#pump?.fire(FRAMEXML_SEAM_EVENTS.updateShapeshiftUsable);
  }

  #itemTemplate(world: WorldClient | undefined, entry: number) {
    return world && world.itemTemplates instanceof Map ? world.itemTemplates.get(entry) : undefined;
  }

  #itemTexture(entry: number): string | undefined {
    const texture = entry > 0 ? this.#context.itemTexture?.(entry) : undefined;
    return texture || undefined;
  }

  /** Carried inventory only: bank/buyback entries cannot satisfy an action-bar item. */
  #actionItems(entry: number): readonly ItemSlotState[] {
    const world = this.#context.world();
    if (!world || typeof world.state.objects?.get !== "function") return [];
    const inventory = playerInventory(world.state);
    if (!inventory) return [];
    return [...inventory.equipment, ...inventory.backpack, ...inventory.keyring,
      ...inventory.bags.flatMap((bag) => bag.slots)]
      .filter((slot) => slot.item !== undefined && entryOf(slot.item) === entry);
  }

  /**
   * Item spells use the realm's retained spell timer or its fixed equip cooldown. 3.39 (12.10): as Wow.exe asks
   * for an item (GetItemCooldown 0x00809030, GetContainerItemCooldown 0x005d7d90 → 0x008090c0 → 0x00807980): under
   * the item's own category for its spell (`itemUseSpellCategory`), through `cooldownState`/`cooldownRemaining` as
   * GetActionCooldown reads a spell — a sibling's category part holds the item with its own start, not a sweep that
   * restarts full each call — beside the global part of the spell's row; and a held item is `enable` 0
   * (`#heldCooldown`), which ContainerFrame_UpdateCooldown greys.
   * 3.47 (12.10): `asked` — whether the reader asks 0x00807980 at all (each reader's rule: `#itemCooldownAsked`, an
   * occupied bag slot, a worn item with a use spell). 0x00807980 sets `enable` 1 before it looks, so an asked item
   * that is ready answers `0, 0, 1` — one whose spell the page does not know too (0x008090c0 asks with no spell, and
   * 0x00807980 finds no row) — and one not asked keeps the reader's `0, 0, 0`.
   */
  #itemCooldown(entry: number, asked: boolean): FrameXmlContainerItemCooldown {
    const world = this.#context.world();
    const pump = this.#pump;
    if (!asked || !world || !pump) return [0, 0, 0];
    const template = this.#itemTemplate(world, entry);
    const spellId = itemUseSpellId(template);
    if (spellId === undefined) return [0, 0, 1];
    const now = this.#context.monotonic();
    const category = itemUseSpellCategory(template, spellId);
    const global = frameXmlGlobalCooldownFor(this.#context, world, this.#context.spell(spellId), now, pump.now());
    if (world.isSpellOnHold?.(spellId, category)) return this.#heldCooldown(world, spellId, category, global, now, pump);
    const equipEnd = world.itemCooldowns?.get(spellId) ?? 0;
    const equipRemaining = Math.max(0, equipEnd - now);
    const spellRemaining = world.cooldownRemaining(spellId, now, category);
    if (equipRemaining >= spellRemaining && equipRemaining > 0) {
      return frameXmlLaterCooldown([pump.now() - (ITEM_EQUIP_COOLDOWN_MS - equipRemaining) / 1000,
        ITEM_EQUIP_COOLDOWN_MS / 1000, 1], global);
    }
    if (spellRemaining <= 0) return global ?? [0, 0, 1]; // 3.47 (12.10): `enable` 1, as 0x00807980 sets it
    const snapshot = world.cooldownState?.(spellId, category);
    if (snapshot) {
      return frameXmlLaterCooldown([pump.now() - (now - snapshot.startedAt) / 1000, snapshot.duration / 1000, 1], global);
    }
    return frameXmlLaterCooldown([pump.now(), spellRemaining / 1000, 1], global);
  }

  /**
   * 3.47 (12.10): whether GetItemCooldown (0x00510fc0) and an item slot's GetActionCooldown (0x005a8e40) ask
   * 0x00807980 for an item: a carried copy (0x005a86b0) is asked through its object (0x008090c0), whatever its
   * spells; otherwise the item's record (0x00809030) is asked for its first on-use spell (a slot with a spell and
   * trigger 0) — none, or no record, and nothing is asked.
   */
  #itemCooldownAsked(world: WorldClient | undefined, entry: number,
    template = this.#itemTemplate(world, entry)): boolean {
    if (entry <= 0) return false;
    if (this.#actionItems(entry).length > 0) return true;
    return template?.spells?.some((spell) => spell.spellId > 0 && spell.trigger === 0) === true;
  }

  /**
   * 3.39 (12.10): a held spell or item as Wow.exe 0x00807980 answers it — `enable` 0 (the held entry's +0x24 clears
   * it), started now with the held part's length (WorldClient.heldCooldown: 1 ms for the spell's own entry, the
   * category recovery for a held category part), or the global part's start and length when that ends later (its
   * branch moves those, never `enable`). Stock CooldownFrame_SetTimer draws no sweep for `enable` 0, SpellBookFrame
   * dims the icon, and ContainerFrame_UpdateCooldown greys an item answering a length with `enable` 0.
   */
  #heldCooldown(world: WorldClient, spellId: number, category: number | undefined,
    global: FrameXmlCooldownAnswer | undefined, monotonic: number, pump: FrameXmlSeamPump): FrameXmlCooldownAnswer {
    const held = world.heldCooldown?.(spellId, category, monotonic);
    const length = held?.duration ?? 1;
    const end = pump.now() + ((held?.endsAt ?? monotonic + 1) - monotonic) / 1000;
    if (global && global[0] + global[1] > end) return [global[0], global[1], 0];
    return [pump.now(), length / 1000, 0];
  }

  /** Announce timer start/clear/expiry once, so stock bag and paperdoll sweeps stay current. */
  #reconcileItemCooldowns(): void {
    const world = this.#context.world();
    const pump = this.#pump;
    if (!world || !pump) return;
    const now = this.#context.monotonic();
    const equip = [...(world.itemCooldowns ?? new Map<number, number>())]
      .filter(([, end]) => end > now)
      .map(([id, end]) => `e:${id}:${end}`);
    const spells = [...(world.cooldownSnapshots ?? new Map())]
      .filter(([, snapshot]) => snapshot.endsAt > now)
      .map(([id, snapshot]) => `s:${id}:${snapshot.startedAt}:${snapshot.duration}:${snapshot.endsAt}`);
    const signature = [...equip, ...spells].sort().join("|");
    // 3.39 (12.10): a hold (a potion drunk in combat) starts and ends with no timer moving, yet it greys the bag
    // slot (`#itemCooldown`'s `enable` 0): BAG_UPDATE_COOLDOWN, so ContainerFrame asks again. The bar's pair for a
    // hold is #reconcileActionCooldowns' (`slot:h`).
    let holds = "";
    for (const [id, category] of world.cooldownHolds ?? new Map<number, number>()) holds += `${id}:${category},`;
    const timers = signature !== this.#itemCooldownSignature;
    if (!timers && holds === this.#itemHoldSignature) return;
    this.#itemCooldownSignature = signature;
    this.#itemHoldSignature = holds;
    pump.fire(FRAMEXML_SEAM_EVENTS.bagUpdateCooldown);
    if (!timers) return;
    pump.fire(FRAMEXML_SEAM_EVENTS.actionCooldown);
    this.#fireActionUsable(pump); // 19.10
  }

  /**
   * P1-16 (UI-6): ACTIONBAR_UPDATE_COOLDOWN + _USABLE once per edge of a spell slot's timer that
   * #reconcileItemCooldowns does not see — one with no snapshot behind it (a category timer from
   * SMSG_INITIAL_SPELLS, a bare `cooldowns` end) or one that outlasts its snapshot. `slot:end` is
   * constant while the timer runs, so a start, a reset and the natural end each change it once.
   * 3.37: an item slot's use spell counts the same, and a held spell is `slot:h` while it is held.
   * The pair stays a pair: `actionUsable` reads the remaining time, and stock
   * `ActionButton_UpdateUsable` repaints the icon only on its event. The global cooldown has its
   * own edge in `tick` (#globalCooldownEdge, COOLDOWN only; its end is the sweep's own).
   */
  #reconcileActionCooldowns(): void {
    const world = this.#context.world();
    const pump = this.#pump;
    if (!world || !pump) return;
    const now = this.#context.monotonic();
    let signature = "";
    for (const button of world.actionButtons) {
      // 3.37(c): an item slot runs on its use spell's timer (`#itemCooldown`), under the same rule.
      const template = button.type === ACTION_BUTTON_ITEM ? this.#itemTemplate(world, button.action) : undefined;
      const spellId = button.type === ACTION_BUTTON_SPELL ? button.action
        : button.type === ACTION_BUTTON_ITEM ? itemUseSpellId(template) : undefined;
      if (spellId === undefined) continue;
      // 3.39 (12.10): an item slot is asked under the item's own category (`#itemCooldown`).
      const category = template === undefined ? undefined : itemUseSpellCategory(template, spellId);
      // 3.37(a): a hold is no timer, yet its release is an edge: the icon greyed by `IsUsableAction`
      // comes back only on ACTIONBAR_UPDATE_USABLE, and a release may start no timer at all. 3.39 (12.10):
      // an item slot's too (a potion drunk in combat).
      if (world.isSpellOnHold?.(spellId, category)) {
        signature += `${button.slot}:h,`;
        continue;
      }
      const remaining = world.cooldownRemaining(spellId, now, category);
      if (remaining <= 0) continue;
      const end = now + remaining;
      const snapshot = world.cooldownSnapshots?.get(spellId);
      // The snapshot's own start, reset and end are #reconcileItemCooldowns' signature.
      if (snapshot && snapshot.endsAt > now && Math.abs(snapshot.endsAt - end) < 1) continue;
      signature += `${button.slot}:${Math.round(end)},`;
    }
    if (signature === this.#actionCooldownSignature) return;
    this.#actionCooldownSignature = signature;
    pump.fire(FRAMEXML_SEAM_EVENTS.actionCooldown);
    this.#fireActionUsable(pump); // 19.10
  }

  /**
   * P1-16 review: the possess/vehicle page's mirrored slots (121–130) as `enable:duration:usable`
   * each, "" while no such bar is on the main bar. Clock-free: a start comes with
   * PET_COOLDOWNS_CHANGED (handled in `attach`), so the poll only has to see a timer end (its triple
   * goes idle) and usability following the pet's power and life.
   */
  #currentMirroredActionSignature(): string {
    if (this.possess.mirrorIndex(POSSESS_FIRST_SLOT) === undefined) return "";
    let signature = "";
    for (let slot = POSSESS_FIRST_SLOT; slot < POSSESS_FIRST_SLOT + POSSESS_MIRRORED_SLOTS; slot++) {
      const index = this.possess.mirrorIndex(slot);
      if (index === undefined || index < 0) continue;
      const [, duration, enable] = this.possess.cooldown(index);
      signature += `${enable}:${duration}:${this.possess.usable(index) ? 1 : 0},`;
    }
    return signature;
  }

  /** P1-16 review: ACTIONBAR_UPDATE_* for the mirrored slots — the pair for a timer, USABLE alone otherwise. */
  #reconcileMirroredActions(): void {
    const pump = this.#pump;
    if (!pump) return;
    const next = this.#currentMirroredActionSignature();
    const previous = this.#mirroredActionSignature;
    if (next === previous) return;
    this.#mirroredActionSignature = next;
    const timers = (signature: string): string => signature.replace(/:[01],/g, ",");
    if (timers(next) !== timers(previous)) pump.fire(FRAMEXML_SEAM_EVENTS.actionCooldown);
    this.#fireActionUsable(pump); // 19.10
  }

  // ---- merchant ---------------------------------------------------------

  #vendorItems(world: WorldClient | undefined): readonly VendorItem[] {
    const items = world?.vendor?.items;
    if (!items) return [];
    // Extended-cost rows keep their original physical slots; the server validates each purchase.
    return items;
  }

  #vendorItem(index: number) {
    const world = this.#context.world();
    const vendor = world?.vendor;
    if (!vendor || !Number.isInteger(index) || index < 1) return undefined;
    return this.#vendorItems(world)[index - 1];
  }

  #vendorShape(world: WorldClient | undefined): string {
    const vendor = world?.vendor;
    if (!vendor) return "";
    return [vendor.guid.toString(), vendor.error ?? "", this.#merchantNameFor(world) ?? "",
      ...this.#vendorItems(world).map((item) => {
        const metadata = this.#context.itemInfo?.(item.itemId);
        const template = this.#itemTemplate(world, item.itemId);
        const cost = this.#context.vendorCost?.(item.extendedCost);
        return [
          item.slot, item.itemId, item.displayId, item.leftInStock, item.price, item.buyCount,
          item.extendedCost, metadata?.name ?? (template?.found ? template.name : "") ?? "",
          metadata?.texture ?? this.#itemTexture(item.itemId) ?? "",
          this.#merchantTemplateLink(item.itemId) ?? "",
          cost?.honor ?? "", cost?.arena ?? "", cost?.arenaBracket ?? "", cost?.rating ?? "",
          ...(cost?.items.map((required) => [required.entry, required.count,
            this.#context.itemInfo?.(required.entry)?.texture ?? this.#itemTexture(required.entry) ?? "",
            this.#merchantTemplateLink(required.entry) ?? "",
          ].join(":")) ?? []),
        ].join(":");
      }), this.#buybackShape(world)].join("|");
  }

  /**
   * Buyback lives in the player's private update fields, not in the vendor packet. Read just those
   * twelve GUID/price pairs so a field-only sell or buyback change reaches MERCHANT_UPDATE without
   * rebuilding the complete inventory projection on every rendered tick.
   */
  #buybackShape(world: WorldClient): string {
    const selfGuid = world.state.selfGuid;
    const player = selfGuid === undefined ? undefined : world.state.objects.get(selfGuid);
    if (!player) return "";
    const guidOffset = UPDATE_FIELDS.PLAYER_FIELD_VENDORBUYBACK_SLOT_1.offset;
    const priceOffset = UPDATE_FIELDS.PLAYER_FIELD_BUYBACK_PRICE_1.offset;
    const parts: string[] = [];
    for (let index = 0; index < BUYBACK_SLOTS; index += 1) {
      const guid = fieldGuid(player, guidOffset + index * 2);
      const item = guid === 0n ? undefined : world.state.objects.get(guid);
      const entry = item ? entryOf(item) : 0;
      const quantity = item
        ? item.fields.get(UPDATE_FIELDS.ITEM_FIELD_STACK_COUNT.offset) ?? 1
        : 0;
      const price = player.fields.get(priceOffset + index) ?? 0;
      parts.push(`${index}:${guid}:${entry}:${quantity}:${price}`);
    }
    return parts.join(",");
  }

  /** Publish exactly one stock lifecycle edge for each vendor identity/list transition. */
  #reconcileMerchant(force = false): void {
    const pump = this.#pump;
    const world = this.#context.world();
    if (!pump) return;
    const next = this.#vendorShape(world);
    if (!force && next === this.#merchantSignature) return;
    this.merchantChanged(next === "" ? "closed" : this.#merchantSignature === "" ? "show" : "update");
  }

  /**
   * Atomically publish a vendor edge and advance the poll signature.  EnterWorld's packet callback
   * and the rendered-frame poll both use this method, so a callback followed by the next tick can
   * never emit a duplicate SHOW/UPDATE/CLOSED pair.
   */
  merchantChanged(event: "show" | "update" | "closed", force = false): void {
    const pump = this.#pump;
    if (!pump) return;
    if (event === "closed") {
      if (this.#merchantSignature === "") return;
      this.#merchantSignature = "";
      pump.fire(FRAMEXML_SEAM_EVENTS.merchantClosed);
      return;
    }
    const next = this.#vendorShape(this.#context.world());
    if (next === "" || (!force && next === this.#merchantSignature)) return;
    const previous = this.#merchantSignature;
    this.#merchantSignature = next;
    pump.fire(previous === "" ? FRAMEXML_SEAM_EVENTS.merchantShow : FRAMEXML_SEAM_EVENTS.merchantUpdate);
  }

  merchantNumItems(): number {
    return this.#vendorItems(this.#context.world()).length;
  }

  merchantItemInfo(index: number): FrameXmlMerchantItemInfo | undefined {
    const item = this.#vendorItem(index);
    if (!item) return undefined;
    const world = this.#context.world();
    const metadata = this.#context.itemInfo?.(item.itemId);
    const template = this.#itemTemplate(world, item.itemId);
    const name = metadata?.name ?? (template?.found ? template.name : undefined) ?? `Предмет ${item.itemId}`;
    const texture = metadata?.texture ?? this.#itemTexture(item.itemId);
    const available = item.leftInStock !== 0;
    // Stock Lua still offers a click when isUsable=false. The buy method below enforces the
    // same unresolved-cost gate, while this flag makes the pending row visibly unavailable.
    const costKnown = item.extendedCost === 0 || this.#context.vendorCost?.(item.extendedCost) !== undefined;
    // 5.22: Wow.exe 0x5e9250 also reddens armour and weapons without the proficiency (SMSG_SET_PROFICIENCY).
    const proficient = !template?.found || (world?.isProficient?.(template.itemClass, template.subClass) ?? true);
    return [name, texture, item.price, item.buyCount, item.leftInStock,
      available && costKnown && proficient, item.extendedCost > 0];
  }

  #merchantTemplateLink(entry: number): string | undefined {
    if (!Number.isSafeInteger(entry) || entry <= 0) return undefined;
    const template = this.#itemTemplate(this.#context.world(), entry);
    const metadata = this.#context.itemInfo?.(entry);
    const name = template?.found ? template.name : metadata?.name;
    const quality = template?.found ? template.quality : metadata?.quality;
    if (!name || !Number.isInteger(quality) || quality === undefined || quality < 0) return undefined;
    // A vendor row is an item template, not an instance. TrinityCore builds this exact base-item
    // form with zero enchant, gems and random-property fields for template links
    // (Transmogrification::GetItemLink(uint32 entry)). Never present it as a purchased instance.
    return itemChatLink(entry, quality, name);
  }

  merchantItemLink(index: number): string | undefined {
    const item = this.#vendorItem(index);
    return item ? this.#merchantTemplateLink(item.itemId) : undefined;
  }

  merchantItemMaxStack(index: number): number {
    const item = this.#vendorItem(index);
    if (!item) return 0;
    // Wow.exe 0x005842d0: 1 for a row sold BuyCount ≥ 2 at a time (a pack of arrows is never
    // split into 255 packs) and while the item is unknown, else the item's stack.
    if (item.buyCount >= 2) return 1;
    return this.#itemTemplate(this.#context.world(), item.itemId)?.stackable ?? 1;
  }

  merchantItemCostInfo(index: number): FrameXmlMerchantCostInfo {
    const item = this.#vendorItem(index);
    const cost = item && item.extendedCost > 0 ? this.#context.vendorCost?.(item.extendedCost) : undefined;
    return cost ? [cost.honor, cost.arena, cost.items.length] : [0, 0, 0];
  }

  merchantItemCostItem(index: number, costIndex: number): readonly [string | undefined, number, string | undefined] | undefined {
    const item = this.#vendorItem(index);
    if (!item || item.extendedCost === 0 || !Number.isInteger(costIndex) || costIndex < 1) return undefined;
    const required = this.#context.vendorCost?.(item.extendedCost)?.items[costIndex - 1];
    if (!required) return undefined;
    // The DBC row names a template entry. Its link is available only when name and quality are
    // known from the server item template or cached metadata.
    return [this.#context.itemInfo?.(required.entry)?.texture ?? this.#itemTexture(required.entry),
      required.count, this.#merchantTemplateLink(required.entry)];
  }

  itemInfo(value: unknown): FrameXmlItemInfo | undefined {
    const entry = frameXmlItemEntry(value);
    if (entry === undefined) return undefined;
    const template = this.#itemTemplate(this.#context.world(), entry);
    const metadata = this.#context.itemInfo?.(entry);
    const name = template?.found ? template.name : metadata?.name;
    const quality = template?.found ? template.quality : metadata?.quality;
    if (!name || !Number.isInteger(quality) || quality === undefined || quality < 0) return undefined;
    // 06.11 (3.12): a link's item is named with its random suffix and the link comes back rebuilt as
    // Wow.exe rebuilds it (0x00516c60 → 0x0061e290): its enchant, three gems, random property and
    // factor, the player's level, the suffixed name. An id or a name answers the template's link.
    if (typeof value === "string" && value.includes("item:")) {
      const fields = itemLinkFields(value);
      const shown = this.#randomName(name, fields[5]!);
      return [shown, itemChatLink(entry, quality, shown, fields[0], fields[5], {
        gems: fields.slice(1, 4), suffixFactor: fields[6], level: this.#playerLevel(),
      }), quality];
    }
    const link = this.#merchantTemplateLink(entry);
    return link ? [name, link, quality] : undefined;
  }

  #liveBuyback(index: number): BuybackSlotState | undefined {
    const world = this.#context.world();
    if (!world?.vendor || !Number.isInteger(index) || index < 1 || index > BUYBACK_SLOTS) return undefined;
    const inventory = playerInventory(world.state);
    return inventory?.buyback.filter((slot) => slot.item !== undefined)[index - 1];
  }

  buybackNumItems(): number {
    const inventory = this.#context.world() ? playerInventory(this.#context.world()!.state) : undefined;
    if (!inventory || !this.#context.world()?.vendor) return 0;
    let count = 0;
    for (const slot of inventory.buyback) if (slot.item !== undefined) count += 1;
    return count;
  }

  buybackItemInfo(index: number): FrameXmlBuybackItemInfo | undefined {
    const slot = this.#liveBuyback(index);
    if (!slot?.item) return undefined;
    const entry = entryOf(slot.item);
    const metadata = this.#context.itemInfo?.(entry);
    const template = this.#itemTemplate(this.#context.world(), entry);
    const name = metadata?.name ?? (template?.found ? template.name : undefined) ?? `Предмет ${entry}`;
    const texture = metadata?.texture ?? this.#itemTexture(entry);
    const quantity = stackCount(slot);
    // 06.11 (3.12): the item object's name (0x00585070 → 0x00707c20), its random suffix unless wrapped.
    return [this.#randomName(name, itemObjectNameRandom(slot.item)), texture, slot.price, quantity, quantity, slot.price > 0];
  }

  buybackItemLink(index: number): string | undefined {
    return this.#itemLink(this.#liveBuyback(index)?.item);
  }

  buyMerchantItem(index: number, count: number): void {
    const item = this.#vendorItem(index);
    if (!item || item.leftInStock === 0 || !Number.isInteger(count) || count < 1) return;
    // A missing DBC row would make GetMerchantItemCostInfo answer zeroes. Stock Lua treats that
    // as a free purchase, so never submit an extended-cost request until its row is known.
    if (item.extendedCost > 0 && !this.#context.vendorCost?.(item.extendedCost)) return;
    this.#context.world()?.buyFromVendor(item.slot, count);
  }

  buybackItem(index: number): void {
    const slot = this.#liveBuyback(index);
    if (!slot?.item || slot.price <= 0) return;
    // The protocol expects absolute PLAYER_FIELD_VENDORBUYBACK_SLOT_1 numbering (74..85).
    this.#context.world()?.buybackFromVendor(slot.slot);
  }

  closeMerchant(): void { this.#context.world()?.closeVendor(); }
  canMerchantRepair(): boolean { return this.repair.canMerchantRepair(); }
  repairAllCost(): readonly [number, boolean] { return this.repair.repairAllCost() ?? [0, false]; }
  canGuildBankRepair(): boolean { return this.repair.canGuildBankRepair(); }
  inRepairMode(): boolean { return this.repair.inRepairMode(); }

  /**
   * Poll the two things no field subscription can see: what is on the bar, and what is recovering.
   *
   * `actionButtons` is a plain array replaced wholesale when `SMSG_ACTION_BUTTONS` lands, and the
   * cooldown table is a `Map` written by half a dozen packet handlers; neither is an update field,
   * so neither has a subscription to take. A signature comparison is what turns «read it every
   * frame» into «fire an event when it actually changed».
   */
  tick(now: number): void {
    const pump = this.#pump;
    const world = this.#context.world();
    if (!pump || !world) return;
    // A holder that let go on its own (the item moved, the vault closed) takes the grid and picture along.
    this.cursor.sync();
    // The client raises UPDATE_INVENTORY_ALERTS before UPDATE_INVENTORY_DURABILITY in one pass (0x005e90d0).
    this.inventoryAlerts.tick();
    this.repair.tick();
    this.calendar.tick();
    // Loot edges (LOOT_OPENED/…/CANCEL_LOOT_ROLL) follow the packets within one rendered frame.
    this.loot.tick();
    this.map.tick();
    // PLAYER_TOTEM_UPDATE for a totem that ran out or lost its creature; UNIT_INVENTORY_CHANGED for an imbue.
    this.hudMechanics.tick();
    this.multiCast.tick();
    // A scoreboard packet waits for its rows' names before UPDATE_BATTLEFIELD_SCORE (FrameXmlScoreboard.ts).
    this.scoreboard.tick();
    // Mail/trade repaint once item names or sender names arrive (their packet edges are events).
    this.mail.tick();
    this.trade.tick();
    this.itemText.tick(); // 5.28 (L6): a mail copy's sender name came (ItemTextGetCreator)
    this.#unitAnswers.tick(); // 3.12 (04.10, L4): a unit tooltip's guild or loot owner name came
    // KNOWN_CURRENCY_TYPES_UPDATE / CURRENCY_DISPLAY_UPDATE edges, once Blizzard_TokenUI took them.
    this.currency.tick();
    this.help.tick(); // 3.24: the GM ticket's world (FrameXmlHelp.ts)
    // 3.13: the gossip POI's end — its 480 s or the player within 10 yards — rebuilds the map's landmarks, and
    // Wow.exe's rebuild raises WORLD_MAP_UPDATE (0x00546310 → 0x0081b530(0x163)): the open world map drops the flag.
    // No POI, no player read: the render tick stays free of object scans (framexml-quest-seam's read count).
    const poi = world?.gossipPoi ? activeGossipPoi(world, performance.now(), this.#self()?.position) : undefined;
    if (this.#gossipPoi !== undefined && poi !== this.#gossipPoi) pump.fire(FRAMEXML_SEAM_EVENTS.worldMapUpdate);
    this.#gossipPoi = poi;
    // ARENA_OPPONENT_UPDATE, UNIT_PET and the enemy frames' UNIT_* edges (outside an arena: two queue slots).
    this.arena.tick();
    this.auction.tick();
    this.socket.tick();
    this.barber.tick();
    // GLYPH_ADDED/REMOVED/UPDATED once the realm's answer has moved a socket.
    this.glyphs.tick();
    // One CRITERIA_UPDATE per frame, however many criteria the packets since the last one moved.
    this.achievement.tick();
    // A bank opened or closed without a packet (the native window, a relog): GUILDBANKFRAME_* edges.
    this.guildBank.tick();
    // The open trade skill: deferred TRADE_SKILL_* edges, the repeat count, bags and item replies.
    this.tradeSkill.tick();
    // 3.29: the group tables landed under an open trainer; stock's row indexes changed meaning.
    if (this.#trainerList.groupingChanged()) pump.fire(FRAMEXML_SEAM_EVENTS.trainerUpdate);
    // L12 5.30: the global cooldown's end moved (a request, its refusal or acceptance): as Wow.exe after
    // its history write (0x00805d70 → 0x005a7cc0, 0x0053bac0), the stock sweeps redraw.
    if (this.#globalCooldownEdge.changed(this.#context.globalCooldown?.revision() ?? this.#context.globalCooldownUntil())) { // L13-review 5.30: any category
      pump.fire(FRAMEXML_SEAM_EVENTS.actionCooldown); // L12 5.30
      pump.fire(FRAMEXML_SEAM_EVENTS.spellUpdateCooldown); // L12 5.30
    }
    // A key changed in the native window or a module action added: UPDATE_BINDINGS (throttled).
    this.keyBindings.tick(now);
    this.#reconcileActionPage();
    this.#reconcileMirrorTimers();
    // Selection is a plain WorldClient property: `selectTarget` sends the packet but intentionally
    // emits no EventBus edge. Reconcile it before the throttled reads so a click is visible on the
    // next rendered frame rather than waiting for the 60 ms data poll.
    this.#reconcileTarget();
    this.#reconcileComboPoints();
    this.#reconcileTargetTarget();
    this.#reconcileFocus();
    // The settled hover is one Map lookup; reading it every frame also catches a hovered unit
    // that despawned, which has no pointer event of its own.
    this.#reconcileMouseover(world, pump);
    // The player's swing is a plain WorldClient property with no bus edge; one read a frame.
    this.#reconcileMelee(world, pump);
    // The repeating spell (Auto Shot, Shoot) is a plain WorldClient property too.
    this.#autoRepeat.sync(frameXmlAutoRepeatShown(world)); // L18 5.05: the wanted shot too (0x007fe140), was world.autoRepeatSpellId
    // Resolving AreaClient metadata can allocate a small result object. Keep that callback on the
    // existing 60 ms seam poll, while still reconciling raw IDs immediately when they move.
    const resolveZone = now - this.#polledAt >= LIVE_POLL_SECONDS;
    this.#reconcileZone(resolveZone);
    this.#reconcileWorldMapArea(resolveZone);
    const targetName = this.#targetNameFor(this.#target()) ?? "";
    if (targetName !== this.#targetName) {
      this.#targetName = targetName;
      pump.fire(FRAMEXML_SEAM_EVENTS.unitName, "target");
    }
    const focusName = this.#targetNameFor(this.#focus()) ?? "";
    if (focusName !== this.#focusName) {
      this.#focusName = focusName;
      pump.fire(FRAMEXML_SEAM_EVENTS.unitName, "focus");
    }
    const targetTargetName = this.#targetNameFor(this.#targetTarget()) ?? "";
    if (targetTargetName !== this.#targetTargetName) {
      this.#targetTargetName = targetTargetName;
      pump.fire(FRAMEXML_SEAM_EVENTS.unitName, "targettarget");
    }
    if (now - this.#polledAt < LIVE_POLL_SECONDS) return;
    this.#polledAt = now;
    this.worldStates.tick();
    // The server's confirmations (invites, death, summon, ready check …) sit in single-slot world
    // fields with no bus edge; they are compared on this poll, within 60 ms of their packet.
    this.popups.tick();
    // L3 5.25: the spirit guide in range and SMSG_AREA_SPIRIT_HEALER_TIME (Wow.exe 0x524010 each frame).
    this.areaSpiritHealer.tick();
    // Guild packets reach only WorldClient's single onGuildChanged slot and the group list only
    // onGroupChanged; the social model compares their field identities on this poll instead.
    this.friends.tick();
    const serviceSignature = this.#servicesSignature();
    if (serviceSignature !== this.#serviceSignature) {
      this.#serviceSignature = serviceSignature;
      pump.fire("MAIL_SEND_INFO_UPDATE");
      pump.fire("PET_STABLE_UPDATE");
    }
    // Merchant presentation reads item/name/texture metadata for every supported row. Keep that
    // cache-backed work on the bounded poll just like the other non-event-driven snapshots; packet
    // callbacks still use merchantChanged() for immediate lifecycle edges.
    this.#reconcileMerchant();
    // Faction metadata may resolve after the server standing packet. Keep the
    // same bounded poll as the other cache-backed FrameXML data and gate the
    // edge by shape so repeated REPUTATION_CHANGED packets stay quiet.
    this.#publishReputationChanged();
    // Skill metadata arrives independently of the player update block. The resolver cache and
    // this primitive signature turn that late arrival into one redraw edge, not a per-rAF scan.
    this.#publishSkillLinesChanged();
    const talentMetadataRevision = this.#context.talentMetadataRevision?.() ?? 0;
    if (talentMetadataRevision !== this.#talentMetadataRevision) {
      const hadRevision = Number.isFinite(this.#talentMetadataRevision);
      this.#talentMetadataRevision = talentMetadataRevision;
      // A late TalentClient/spell-name arrival repaints the already mounted stock tree once. The
      // first unavailable snapshot is silent; no synthetic player talent update is fabricated.
      if (hadRevision || this.#talentResolvers.talentSnapshot() !== undefined) {
        pump.fire(FRAMEXML_SEAM_EVENTS.talentsChanged);
      }
      if (this.#talentResolvers.petTalentSnapshot() !== undefined) {
        pump.fire(FRAMEXML_SEAM_EVENTS.petTalentsChanged);
      }
    }
    // Inventory fields are event-driven through WorldStore.any; this bounded poll only catches
    // focused seam doubles and cached texture changes which have no named world event.
    this.#reconcileContainers();
    this.#reconcileItemCooldowns();
    this.#reconcilePaperDoll();
    // Coinage normally arrives through the named WorldStore field subscription; this bounded
    // fallback also catches focused seam doubles that mutate the player without flushing fields.
    this.#reconcileMoney();
    // Likewise the combat flag, whose store subscription publishes it within the frame, and a
    // level-up whose level field reached a double with no store. SMSG_CLIENT_CONTROL_UPDATE has no
    // bus edge at all: this poll is where a control change without a flag reaches Lua.
    this.#reconcileCombat();
    this.#reconcileControl();
    this.#publishLevelUp();
    this.#reconcileBankSlots();
    // The spell list and cooldown map are not update fields. Keep their signatures primitive and
    // sample them at the same 60 ms boundary as the action bar, so removal/initial replacement
    // (which have no dedicated EventBus edge) still redraw the stock book without a per-rAF walk.
    const spellSignature = this.#spellShapeSignature(world);
    if (spellSignature !== this.#spellSignature) {
      this.#invalidateSpellEntries();
      this.#spellSignature = spellSignature;
      pump.fire(FRAMEXML_SEAM_EVENTS.spellsChanged);
    }
    // COMPANION_LEARNED/UNLEARNED/UPDATE: the known set, rows that arrived, the mount aura and the
    // critter in view, on the same 60 ms boundary as the spell list above (FrameXmlCompanions.ts).
    this.companions.tick();
    // PET_BAR_UPDATE for a bar whose kind or spell rows changed without a packet, and
    // PET_BAR_UPDATE_USABLE on the pet's power and life: one pet read a poll, none without a pet.
    this.petActions.tick();
    // 11.02-IF: the possess bar for a far sight or charm change with no store edge, and late spell rows.
    this.possess.tick();
    // 11.02-F2: seat, passenger, kit and mover changes as UNIT_*_VEHICLE and the rest (FrameXmlVehicle.ts).
    this.vehicle.tick();
    this.vehicleAim.tick(); // 11.02-E: VEHICLE_ANGLE_UPDATE when the mover's pitch moved (after the mover-change events above)
    // KNOWN_TITLES_UPDATE / UNIT_NAME_UPDATE on the title fields and EQUIPMENT_SETS_CHANGED on the
    // set list: two player-object reads a poll, which is why they sit on this boundary rather than
    // on every rendered frame (the quest log pins zero object reads per sub-60 ms tick).
    this.titles.tick();
    this.equipmentSets.tick();
    this.#reconcileShapeshiftForms();
    const spellCooldownSignature = this.#spellCooldownShapeSignature(world);
    if (spellCooldownSignature !== this.#spellCooldownSignature) {
      this.#spellCooldownSignature = spellCooldownSignature;
      pump.fire(FRAMEXML_SEAM_EVENTS.spellUpdateCooldown);
    }
    this.#reconcileShapeshiftCooldowns();
    // Group membership normally arrives through WorldClient.onGroupChanged. Keep this existing
    // bounded poll only as a fallback for hosts that mutate the snapshot without invoking it;
    // never scan the roster on every rendered frame.
    this.#reconcileParty();
    this.#reconcileMinimapIndicators(world, pump);

    const auraSignature = this.#auraShapeSignature("player");
    if (auraSignature !== this.#auraSignature) {
      this.#auraSignature = auraSignature;
      pump.fire(FRAMEXML_SEAM_EVENTS.aura, "player");
    }
    this.#reconcileShapeshiftActive();
    this.#reconcileBonusActionBar();
    const targetAuraSignature = this.#auraShapeSignature("target");
    if (targetAuraSignature !== this.#targetAuraSignature) {
      this.#targetAuraSignature = targetAuraSignature;
      pump.fire(FRAMEXML_SEAM_EVENTS.aura, "target");
    }
    const focusAuraSignature = this.#auraShapeSignature("focus");
    if (focusAuraSignature !== this.#focusAuraSignature) {
      this.#focusAuraSignature = focusAuraSignature;
      pump.fire(FRAMEXML_SEAM_EVENTS.aura, "focus");
    }
    const targetTargetAuraSignature = this.#auraShapeSignature("targettarget");
    if (targetTargetAuraSignature !== this.#targetTargetAuraSignature) {
      this.#targetTargetAuraSignature = targetTargetAuraSignature;
      pump.fire(FRAMEXML_SEAM_EVENTS.aura, "targettarget");
    }

    const bar = world.actionButtons
      .map((button) => `${button.slot}:${button.type}:${button.action}:${this.actionTexture(button.slot + 1) ?? ""}`
        + (button.type === ACTION_BUTTON_ITEM ? `:${this.actionCount(button.slot + 1)}:${this.isEquippedAction(button.slot + 1)}`
          // 19.10: a reagent spell's count (0x005aa5c0 raises ACTIONBAR_SLOT_CHANGED for the slots of a bag change).
          : this.isConsumableAction(button.slot + 1) ? `:${this.actionCount(button.slot + 1)}` : "")
        // 1.14 (15.11): what a macro stands for now — Wow.exe re-resolves every macro each frame (0x0052af40 →
        // 0x00566660 → 0x005650c0) and raises ACTIONBAR_SLOT_CHANGED for its slots on a change (0x005aa920), so a
        // `/castsequence` step or a `[mod]` clause repaints the button even when its icon stays.
        + (button.type === ACTION_BUTTON_MACRO ? `:${this.#macroShownKey(this.macros.slotBody(button.action))}` : ""))
      .join(",");
    if (bar !== this.#barSignature) {
      this.#barSignature = bar;
      pump.fire(FRAMEXML_SEAM_EVENTS.actionSlotChanged, 0);
    }
    // P1-16 (UI-6): cooldown edges, not a 250 ms bucket of the remaining time (that re-fired the
    // pair four times a second per recovering slot). Snapshot timers are #reconcileItemCooldowns'.
    this.#reconcileActionCooldowns();
    this.#reconcileMirroredActions(); // P1-16 review: the possess/vehicle page
    this.#reconcileActionUsable(); // 19.10: power, auras, forms, combo points, reagents, target
    // Power has no `SELF` field of its own — the index depends on the power type — so it is polled
    // beside the two above rather than subscribed like health.
    const player = this.#self();
    const powerType = player ? unitField.powerType(player) ?? 0 : 0;
    const power = player ? unitField.power(player) ?? 0 : 0;
    const powerMax = player ? unitField.maxPower(player) ?? 0 : 0;
    const typeChanged = powerType !== this.#powerType;
    const powerChanged = power !== this.#power;
    const powerMaxChanged = powerMax !== this.#powerMax;
    if (typeChanged) {
      this.#powerType = powerType;
      this.#power = power;
      this.#powerMax = powerMax;
      // UnitFrameManaBar_UpdateType must run first. It selects the new token and unregisters the
      // old power event; the two following events then update the value and maximum under that token.
      pump.fire(FRAMEXML_SEAM_EVENTS.unitDisplayPower, "player");
      pump.fire(FRAMEXML_POWER_EVENTS[powerType] ?? "UNIT_MANA", "player");
      pump.fire(FRAMEXML_POWER_MAX_EVENTS[powerType] ?? "UNIT_MAXMANA", "player");
    } else {
      if (powerChanged) {
        this.#power = power;
        pump.fire(FRAMEXML_POWER_EVENTS[powerType] ?? "UNIT_MANA", "player");
      }
      if (powerMaxChanged) {
        this.#powerMax = powerMax;
        pump.fire(FRAMEXML_POWER_MAX_EVENTS[powerType] ?? "UNIT_MAXMANA", "player");
      }
    }
    const health = player ? unitField.health(player) ?? 0 : 0;
    if (health !== this.#health) this.#health = health;
  }

  containerNumSlots(bagId: number): number {
    const world = this.#context.world();
    if (!world || typeof world.state.objects?.get !== "function") return 0;
    const inventory = playerInventory(world.state);
    return inventory ? this.#liveContainer(bagId, inventory, world)?.slots.length ?? 0 : 0;
  }

  containerNumFreeSlots(bagId: number): readonly [number, number | undefined] {
    const world = this.#context.world();
    if (!world || typeof world.state.objects?.get !== "function") return [0, undefined];
    const inventory = playerInventory(world.state);
    const container = inventory ? this.#liveContainer(bagId, inventory, world) : undefined;
    if (!container) return [0, undefined];
    return [container.slots.filter((slot) => slot.item === undefined).length, container.bagFamily];
  }

  containerItemInfo(bagId: number, slot: number): FrameXmlContainerItemInfo | undefined {
    const item = this.#liveContainerSlot(bagId, slot);
    if (!item?.item) return undefined;
    const world = this.#context.world();
    const entry = entryOf(item.item);
    const template = this.#itemTemplate(world, entry);
    // The client has count and (when its item query has arrived) quality. The optional host cache
    // supplies the exact renderer-compatible texture without making this read perform I/O. The
    // server's lock bit is not in the item update state; the client's own locks are: an item
    // attached to the send draft or offered in the trade window is locked, as in the client.
    const locked = this.mail.attached(item.guid) || this.trade.offered(item.guid)
      || this.auction.selling(item.guid) || this.socket.staged(item.guid)
      || giftWrapLocks(world, item.guid) ? true : undefined;
    return [this.#itemTexture(entry), stackCount(item), locked,
      template?.found ? template.quality : undefined, undefined];
  }

  containerItemTooltip(bagId: number, slot: number): FrameXmlInventoryTooltipItem | undefined {
    const item = this.#liveContainerSlot(bagId, slot);
    if (!item?.item) return undefined;
    const entry = entryOf(item.item);
    if (!Number.isSafeInteger(entry) || entry <= 0) return undefined;
    const world = this.#context.world();
    const template = this.#itemTemplate(world, entry);
    const metadata = this.#context.itemInfo?.(entry);
    return {
      entry, count: stackCount(item), enchantments: itemEnchantmentIds(item.item),
      durationLeft: readField(item.item, "ITEM_FIELD_DURATION") ?? 0, // 5.22 (04.10, L4): absent is 0
      random: itemObjectRandom(item.item), // 06.11 (3.12)
      ...(template?.found === true ? { template } : {}),
      ...(metadata && metadata.name.length > 0 ? { metadata: {
        entry, name: metadata.name, displayId: 0,
        quality: metadata.quality ?? (template?.found === true ? template.quality : 0),
        inventoryType: template?.found === true ? template.inventoryType : 0,
        stackable: template?.found === true ? template.stackable : 0,
        iconId: 0,
      } } : {}),
    };
  }

  containerItemLink(bagId: number, slot: number): string | undefined {
    return this.#itemLink(this.#liveContainerSlot(bagId, slot)?.item);
  }

  containerItemCooldown(bagId: number, slot: number): FrameXmlContainerItemCooldown {
    // 3.47 (12.10): 0x005d7d90 asks 0x008090c0 for any item in the slot (`enable` 1 when ready); an empty slot 0, 0, 0.
    const item = this.#liveContainerSlot(bagId, slot)?.item;
    return this.#itemCooldown(entryOf(item), item !== undefined);
  }

  bagName(bagId: number): string | undefined {
    const world = this.#context.world();
    if (!world) return undefined;
    const inventory = playerInventory(world.state);
    if (!inventory) return undefined;
    return this.#liveContainer(bagId, inventory, world)?.name;
  }

  useContainerItem(bagId: number, slot: number): void {
    const world = this.#context.world();
    const item = this.#liveContainerSlot(bagId, slot);
    if (!world || !item?.item || item.guid === 0n) return;
    // A locked item (attached to the send draft or offered in the trade) is not used, as in the
    // client: the letter or the trade already holds it, even on the inbox tab. The client asks its
    // lock (item+0x394 bit 0) before any spell cursor (0x005d8650).
    if (this.mail.attached(item.guid) || this.trade.offered(item.guid)) return;
    if (this.auction.selling(item.guid)) return;
    // … or staged in a stock socket (FrameXmlSocketModel.staged).
    if (this.socket.staged(item.guid)) return;
    // … or waiting as gift-wrapping paper (game/GiftWrap.ts: the paper is locked while it waits).
    if (giftWrapLocks(world, item.guid)) return;
    // A waiting enchant or item-target spell takes it; any other spell cursor is dropped first.
    if (this.#spellCursorClick(item.item, item.guid)) return;
    // The repair cursor repairs a right-clicked item before any window takes it (FrameXmlRepair.ts).
    if (this.repair.clickItem(item.item, item.guid)) return;
    // As in the client, a right-clicked bag item goes into the open send-mail draft or trade window.
    if (this.mail.useItem(item.guid) || this.trade.useItem(item.guid)) return;
    // … or, with the stock Auctions tab showing, into the auction sell slot (SetAuctionsTabShowing).
    if (this.auction.useItem(item.guid)) return;
    // … or, with the stock guild bank shown, into its current tab (FrameXmlGuildBank.useItem).
    if (this.guildBank.useItem({ entry: entryOf(item.item), bag: item.bag, slot: item.slot })) return;
    // At an open bank it moves across; a readable item is read (FrameXmlGossipLive.ts).
    if (liveFrameXmlNpcUseContainerItem(this, world, bagId, slot, item)) return;
    // A glyph raises the glyph cursor and USE_GLYPH; its socket is chosen in GlyphFrame (FrameXmlGlyph.ts).
    if (this.glyphs.useItem({
      guid: item.guid, bag: item.bag, slot: item.slot,
      spellId: itemUseSpellId(this.#itemTemplate(world, entryOf(item.item))),
    })) return;
    // What is left is the client's own order (ContainerFrame.lua:722-734 has already kept the buyback
    // tab and an extended-cost refund out of it): at a merchant the stack is sold, gear is worn, a
    // bind-on-use item asks first, and only the rest is a plain use. Measured before this: a right
    // click on a belt sent CMSG_USE_ITEM, which HandleUseItemOpcode refuses for anything with an
    // InventoryType («some item classes can be used only in equipped state»), so nothing happened.
    if (world.vendor !== undefined) {
      world.sellToVendor(item.guid);
      return;
    }
    this.#useCarriedItem(world, item, () => this.useContainerItem(bagId, slot));
  }

  /** The Lua cursor holds a GUID and a wire position; only the realm changes the inventory. */
  #cursorSource(): ItemSlotState | undefined {
    const selected = this.#itemCursor;
    if (!selected) return undefined;
    const world = this.#context.world();
    const inventory = world?.state && typeof world.state.objects?.get === "function"
      ? playerInventory(world.state) : undefined;
    const source = inventory && slotAt(inventory, selected.bag, selected.slot);
    // A split part outlives its stack no better than a whole item outlives its slot.
    if (world !== selected.world || !source?.item || source.guid !== selected.guid
      || (selected.count !== undefined && selected.count >= stackCount(source))
      || (isBankSlot(selected.bag, selected.slot) && world.bankerGuid === undefined)) {
      this.clearCursor();
      return undefined;
    }
    return source;
  }

  #setCursor(source: ItemSlotState | undefined): void {
    const world = this.#context.world();
    this.#itemCursor = source?.item && source.guid !== 0n && world
      ? { world, bag: source.bag, slot: source.slot, guid: source.guid } : undefined;
    // One thing on the cursor: an item picked up drops a macro held there.
    if (this.#itemCursor) this.macros.clearCursor();
    if (this.#itemCursor) this.guildBank.clearCursor();
    if (typeof document !== "undefined") {
      document.body?.classList?.toggle("framexml-item-cursor", this.#itemCursor !== undefined);
    }
    this.#pump?.fire("CURSOR_UPDATE");
  }

  #clickItemSlot(target: ItemSlotState | undefined): boolean {
    if (!target) return false;
    const world = this.#context.world();
    if (!world) return false;
    const source = this.#cursorSource();
    if (source) {
      if (source.bag === target.bag && source.slot === target.slot) {
        this.clearCursor();
        return true;
      }
      if ((isBankSlot(source.bag, source.slot) || isBankSlot(target.bag, target.slot))
        && world.bankerGuid === undefined) {
        this.clearCursor();
        return false;
      }
      const held = this.#itemCursor;
      if (held?.count !== undefined) {
        // A split part: CMSG_SPLIT_ITEM names its destination; the realm makes the stack or refuses.
        world.splitItem(source.bag, source.slot, target.bag, target.slot, held.count);
        this.clearCursor();
        return true;
      }
      // Dropped on the paper doll, an unbound bind-on-equip item asks first (EQUIP_BIND_CONFIRM,
      // FrameXmlItemActions.ts); the hand lets go either way, as in the client.
      const template = target.bag === INVENTORY_SLOT_BAG_0 && target.slot < INVENTORY_SLOT_ITEM_START
        ? this.#itemTemplate(world, entryOf(source.item)) : undefined;
      if (template?.found) {
        this.#equipCarriedItem(world, source, template, FRAMEXML_BIND_CONFIRM_EVENTS.equip,
          { bag: target.bag, slot: target.slot });
        this.clearCursor();
        return true;
      }
      // CMSG_SWAP_INV_ITEM/CMSG_SWAP_ITEM ask the server to move or swap these exact positions.
      // No local item is removed, and stale cursor GUIDs are rejected above before a packet goes out.
      world.moveItem(source.bag, source.slot, target.bag, target.slot);
      this.clearCursor();
      return true;
    }
    if (!target.item || target.guid === 0n
      || (isBankSlot(target.bag, target.slot) && world.bankerGuid === undefined)) return false;
    this.#setCursor(target);
    return true;
  }

  /**
   * The item-target cursor's click (game/SpellCursor.ts): true when it took the item — sent, or
   * refused with the client's message in UIErrorsFrame and the cursor kept.
   */
  #spellCursorTakesItem(item: WorldObjectState | undefined, guid: bigint): boolean {
    return this.#spellCursorOutcome(targetItemWithCursor(item, guid));
  }

  /** An item-target outcome told to the stock UI: an error line or the replace question. */
  #spellCursorOutcome(outcome: ItemTargetOutcome): boolean {
    if (outcome.kind === "none") return false;
    if (outcome.kind === "refused") this.#pump?.fire("UI_ERROR_MESSAGE", frameXmlItemTargetErrorText(outcome.error));
    // END_REFUND carries the kind EndRefund answers with (0x0081b530(0x28c, "%d", 1)): 1, the enchant.
    if (outcome.kind === "confirm" && outcome.event === "END_REFUND") this.#pump?.fire(outcome.event, 1);
    // L1 (2.05/3.22): END_BOUND_TRADEABLE carries its kind (0x0081b530(0x28d, "%s", "itemenchant")).
    else if (outcome.kind === "confirm" && outcome.event === "END_BOUND_TRADEABLE") this.#pump?.fire(outcome.event, END_BOUND_TRADEABLE_ITEM_ENCHANT);
    else if (outcome.kind === "confirm") this.#pump?.fire(outcome.event, outcome.oldName, outcome.newName);
    return true;
  }

  /**
   * The spell-cursor step of `UseContainerItem`/`UseInventoryItem` (Wow.exe 0x005d8650,
   * 0x005e8a60): a pending spell that can take an item takes this one (0x005210d0) — the stock
   * TradeSkillFrame's enchant or the item-target cursor (2.05) — and any other pending spell, the
   * glyph cursor or the native reticle, is dropped first (0x007fd620 && !0x007fd760 → 0x00809a60)
   * and the click goes on. True when a cursor took the click.
   */
  #spellCursorClick(item: WorldObjectState | undefined, guid: bigint): boolean {
    if (this.tradeSkill.targetItem(guid)) return true;
    if (pendingItemTarget() === undefined) {
      this.glyphs.cancelTargeting();
      runFrameXmlNativeEscape("stopTargeting");
      return false;
    }
    return this.#spellCursorTakesItem(item, guid);
  }

  spellTargetItem(query: unknown): void {
    const world = this.#context.world();
    if (!world || pendingItemTarget() === undefined) return;
    const place = findSpellTargetItem(playerInventory(world.state), query,
      (entry, item) => { // 06.11 (3.12): the suffixed name (0x00753b20 → 0x00707c20)
        const name = world.itemTemplates.get(entry)?.name;
        return name === undefined ? undefined : this.#randomName(name, itemObjectNameRandom(item));
      }, currencyTokenSlots(world.state)); // L1 (2.05): 118–149
    if (place) this.#spellCursorTakesItem(place.item, place.guid);
  }

  clickTargetTradeButton(index: number): void {
    const world = this.#context.world();
    if (!world?.tradeOpen || index !== FRAMEXML_TRADE_ENCHANT_SLOT) return;
    // The stock TradeSkillFrame's enchant is the usual pending spell here (an enchanter's recipe).
    if (this.tradeSkill.targetTradeSlot()) return;
    this.#spellCursorOutcome(targetTradeSlotWithCursor());
  }

  bindEnchant(): void {
    if (this.tradeSkill.bindEnchant()) return;
    this.#spellCursorOutcome(bindEnchantWithCursor());
  }

  // ---- 2.10 purchase refunds (FrameXmlRefund.ts) ------------------------------------------------

  readonly #refund = new FrameXmlRefundModel({
    item: (bag, slot, equipped) => {
      const world = this.#context.world();
      const place = equipped
        ? (world && typeof world.state.objects?.get === "function" ? playerInventory(world.state)?.equipment[slot - 1] : undefined)
        : this.#liveContainerSlot(bag, slot);
      return place?.item && place.guid !== 0n ? { guid: place.guid, item: place.item } : undefined;
    },
    info: (guid) => this.#context.world()?.itemRefunds?.info.get(guid),
    played: () => this.#context.world()?.playedSecondsNow?.(this.#context.monotonic()),
    lootGuid: () => this.#context.world()?.loot?.guid,
    itemTexture: (entry) => this.#itemTexture(entry),
    itemLink: (entry) => (this.#itemTemplate(this.#context.world(), entry)?.found ? this.#entryLink(entry) : undefined),
    refund: (guid) => this.#context.world()?.refundItem?.(guid) ?? undefined,
    ask: (guid) => this.#context.world()?.requestItemRefundInfo?.(guid) === true, // 2.10 (04.10, L4): sent now
  });

  /** 2.10: the stock item tooltip's refund seconds (Wow.exe 0x006277f0; FrameXmlRefund.tooltipSeconds). */
  containerItemRefundSeconds(bag: number, slot: number): number | undefined {
    return this.#refund.tooltipSeconds(bag, slot, false);
  }

  inventoryItemRefundSeconds(unit: string, slot: number): number | undefined {
    return unit.toLowerCase() === "player" ? this.#refund.tooltipSeconds(0, slot, true) : undefined;
  }

  containerItemPurchaseInfo(bag: number, slot: number, equipped: boolean): readonly unknown[] | undefined {
    return this.#refund.purchaseInfo(bag, slot, equipped);
  }

  containerItemPurchaseItem(bag: number, slot: number, index: number, equipped: boolean): readonly unknown[] | undefined {
    return this.#refund.purchaseItem(bag, slot, index, equipped);
  }

  containerRefundItemPurchase(bag: number, slot: number, equipped: boolean): void {
    const error = this.#refund.refund(bag, slot, equipped);
    if (error) this.#pump?.fire("UI_ERROR_MESSAGE", globalString(error) ?? error);
  }

  /** Wow.exe 0x00523370: 1 → 0x005210d0 with the answer (as BindEnchant), 2 → 0x005c4ff0 (AcceptSockets). */
  endRefund(kind: number): void {
    if (kind === 1) this.bindEnchant();
    else if (kind === 2) this.socket.accept();
  }

  replaceEnchant(): void {
    if (this.tradeSkill.replaceEnchant()) return;
    this.#spellCursorOutcome(replaceEnchantWithCursor());
  }

  replaceTradeEnchant(): void {
    if (!this.#context.world()?.tradeOpen) return;
    if (this.tradeSkill.targetTradeSlot(true)) return;
    this.#spellCursorOutcome(targetTradeSlotWithCursor(undefined, undefined, true));
  }

  pickupContainerItem(bagId: number, slot: number): void {
    const target = this.#liveContainerSlot(bagId, slot);
    // With nothing held, a click on a bag item drops any spell cursor and goes on (Wow.exe 0x005d7ff0
    // → 0x00809a60): stock sends a click meant for the cursor through UseContainerItem instead
    // (ContainerFrame.lua:698, SpellCanTargetItem), so this is a drag or a macro's pickup.
    if (!this.cursor.occupied() && target?.item && target.guid !== 0n) frameXmlStopSpellTargeting(this);
    // The repair cursor repairs what an empty hand clicks (FrameXmlRepair.ts): nothing held at all —
    // a spell, action or set on the cursor takes the click's other branches in 0x005d7ff0.
    if (!this.cursor.occupied() && this.repair.clickItem(target?.item, target?.guid ?? 0n)) return;
    // … then waiting gift-wrapping paper wraps it (Wow.exe 0x005d7ff0 → 0x006dcf20, game/GiftWrap.ts).
    if (!this.cursor.occupied() && target?.item && target.guid !== 0n && wrapWithPendingPaper(
      this.#context.world(), target,
      this.mail.attached(target.guid) || this.trade.offered(target.guid) || this.auction.selling(target.guid)
        || this.socket.staged(target.guid) || giftWrapLocks(this.#context.world(), target.guid),
    )) return;
    // A held guild bank stack goes into exactly this bag slot (FrameXmlGuildBank.dropOnBagSlot).
    if (target && this.guildBank.dropOnBagSlot(target)) return;
    // A locked bag item (attached to the send draft or offered in the trade) is neither picked up
    // nor swapped with the cursor's item, as in the client. Measured before this: an offered item
    // picked up again and dropped on another trade slot left the stock trade model and WorldClient
    // disagreeing about which item that slot held. Dropping it back on its own slot still clears.
    if (target?.item && target.guid !== 0n && (this.mail.attached(target.guid) || this.trade.offered(target.guid)
      || this.auction.selling(target.guid))
      && this.#cursorSource()?.guid !== target.guid) return;
    // A gem staged in a stock socket is locked the same way; its socket gives it back.
    if (target?.item && target.guid !== 0n && this.socket.staged(target.guid)) return;
    this.#clickItemSlot(target);
  }

  /** The bank panel is still native; its slot coordinates use the same world inventory projection. */
  clickNativeBankSlot(bag: number, slot: number): boolean {
    const world = this.#context.world();
    if (!world || world.bankerGuid === undefined || !isBankSlot(bag, slot)) return false;
    const inventory = playerInventory(world.state);
    if (bag === INVENTORY_SLOT_BAG_0 && slot >= BANK_SLOT_BAG_START
      && slot < BANK_SLOT_BAG_START + BANK_BAG_SLOTS
      && (!inventory || slot - BANK_SLOT_BAG_START >= inventory.bankBagSlotsBought)) return false;
    return this.#clickItemSlot(inventory && slotAt(inventory, bag, slot));
  }

  cursorHasItem(): boolean { return this.#cursorSource() !== undefined || this.guildBank.cursorHasItem(); }

  cursorInfo(): readonly unknown[] {
    const macro = this.macros.cursorInfo();
    if (macro) return macro;
    const vault = this.guildBank.cursorInfo();
    if (vault) return vault;
    const source = this.#cursorSource();
    if (!source?.item) return [];
    const entry = entryOf(source.item);
    const link = this.#itemLink(source.item);
    return link ? ["item", entry, link] : ["item", entry];
  }

  clearCursor(): void {
    // Any cursor reset lets waiting gift-wrapping paper go (Wow.exe 0x00519280 → 0x006cef80).
    cancelGiftWrap();
    this.macros.clearCursor();
    this.guildBank.clearCursor();
    if (!this.#itemCursor) return;
    this.#setCursor(undefined);
  }

  // ---- paper doll -------------------------------------------------------

  inventorySlotInfo(name: string): FrameXmlInventorySlotInfo | undefined {
    return frameXmlInventorySlotInfo(name);
  }

  #equipmentSlot(unit: string, slot: number): ItemSlotState | undefined {
    // The keyring's inventory ids 87..118 (KeyRingButtonIDToInvSlotID), which its tooltip reads through.
    if (unit === "player" && slot > KEYRING_SLOT_START && slot <= KEYRING_SLOT_START + KEYRING_SLOTS) {
      return this.#inventoryOf(this.#context.world())?.keyring[slot - KEYRING_SLOT_START - 1];
    }
    // Stock BankFrame reads the bank as inventory ids 40..74 (BankButtonIDToInvSlotID, FrameXmlBank.ts).
    if (unit === "player" && slot >= FRAMEXML_FIRST_BANK_INVENTORY_ID) {
      return liveFrameXmlBankInventorySlot(this.#context.world(), slot);
    }
    if (unit !== "player" || !Number.isInteger(slot) || slot < 1 || slot > 23) return undefined;
    const world = this.#context.world();
    if (!world || typeof world.state.objects?.get !== "function") return undefined;
    const inventory = world ? playerInventory(world.state) : undefined;
    if (!inventory) return undefined;
    if (slot <= 19) return inventory.equipment[slot - 1];
    const bag = inventory.bags.find((candidate) => candidate.bagSlot === 19 + slot - 20);
    if (!bag) return undefined;
    // The four bag buttons are inventory slots 20..23. Their item is the bag object itself, while
    // the opcodes still address it through the player's bag (255) at slots 19..22.
    return {
      index: slot - 1,
      item: bag.bag,
      guid: bag.guid,
      bag: INVENTORY_SLOT_BAG_0,
      slot: bag.bagSlot,
    };
  }

  /**
   * The AmmoSlot, inventory id 0 (`INVSLOT_AMMO`, GetInventorySlotInfo("AmmoSlot")), is no item
   * position: its item is PLAYER_AMMO_ID, the entry `Player::SetAmmo` wrote (Player.cpp:12246-12266),
   * and its count every carried stack of that entry — the `GetItemCount` sum `HandleSetAmmoOpcode`
   * checks (ItemHandler.cpp:829). Nothing while the field is 0. The field outlives the last arrow:
   * a shot spends one with DestroyItemCount (Spell.cpp:5102-5103) and only the next shot with none
   * left clears it (Spell.cpp:7429-7432), so a count of 0 keeps the entry.
   */
  #ammoEntry(unit: string): number | undefined {
    const player = unit === "player" ? this.#self() : undefined;
    const entry = player ? readField(player, "PLAYER_AMMO_ID") : undefined;
    return entry !== undefined && Number.isSafeInteger(entry) && entry > 0 ? entry : undefined;
  }

  inventoryItemTexture(unit: string, slot: number): string | undefined {
    if (slot === FRAMEXML_INVSLOT_AMMO) {
      const ammo = this.#ammoEntry(unit);
      return ammo === undefined ? undefined : this.#itemTexture(ammo);
    }
    const item = this.#equipmentSlot(unit, slot)?.item;
    return item ? this.#itemTexture(entryOf(item)) : undefined;
  }

  inventoryItemLink(unit: string, slot: number): string | undefined {
    if (slot === FRAMEXML_INVSLOT_AMMO) {
      const ammo = this.#ammoEntry(unit);
      return ammo === undefined ? undefined : this.#entryLink(ammo);
    }
    return this.#itemLink(this.#equipmentSlot(unit, slot)?.item);
  }

  #itemLink(item: WorldObjectState | undefined): string | undefined {
    return item ? this.#entryLink(entryOf(item), item) : undefined;
  }

  /** 06.11 (3.12): `name` with the random suffix of `randomId` (0x00706d70); the bare name until the tables land. */
  #randomName(name: string, randomId: number): string {
    const tables = randomId !== 0 ? this.#context.randomTables?.() : undefined;
    return tables ? itemRandomDisplayName(name, randomId, tables, globalString("ITEM_SUFFIX_TEMPLATE")) : name;
  }

  #playerLevel(): number {
    const world = this.#context.world();
    const player = world?.state.selfGuid === undefined ? undefined : world.state.objects.get(world.state.selfGuid);
    return player ? readField(player, "UNIT_FIELD_LEVEL") ?? 0 : 0;
  }

  /**
   * An entry's chat link as Wow.exe writes an item object's (0x0061e3a0 → 0x0061e290): permanent
   * enchant, the three socket gems, a 0, random property and suffix factor, the player's level, and
   * the suffixed name. A wrapped gift links none of its enchantments or random property. Without
   * `item` the parts are zero.
   */
  #entryLink(entry: number, item?: WorldObjectState): string | undefined {
    if (!Number.isSafeInteger(entry) || entry <= 0) return undefined;
    const world = this.#context.world();
    const template = this.#itemTemplate(world, entry);
    const metadata = this.#context.itemInfo?.(entry);
    const name = template?.found ? template.name : metadata?.name;
    const quality = template?.found ? template.quality : metadata?.quality;
    const color = QUALITY_LINK_COLORS[quality ?? 1] ?? QUALITY_LINK_COLORS[1];
    const wrapped = item !== undefined && ((readField(item, "ITEM_FIELD_FLAGS") ?? 0) & ITEM_FIELD_FLAG_WRAPPED) !== 0;
    const parts = wrapped ? undefined : item;
    const enchantOffset = UPDATE_FIELDS.ITEM_FIELD_ENCHANTMENT_1_1.offset;
    const enchant = (index: number): number => parts?.fields.get(enchantOffset + index * 3) ?? 0;
    const random = parts ? itemObjectNameRandom(parts) : 0;
    const suffix = parts ? readField(parts, "ITEM_FIELD_PROPERTY_SEED") ?? 0 : 0;
    const shown = name ? this.#randomName(name, random) : name;
    return `|c${color}|Hitem:${entry}:${enchant(0)}:${enchant(2)}:${enchant(3)}:${enchant(4)}:0:${random}:${suffix}:${this.#playerLevel()}|h[${shown || "Item"}]|h|r`;
  }

  /** Item identity for GameTooltip; all reads stay on the already-cached world snapshot. */
  inventoryItemTooltip(unit: string, slot: number): FrameXmlInventoryTooltipItem | undefined {
    if (slot === FRAMEXML_INVSLOT_AMMO) {
      // The AmmoSlot's entry and carried count (`#ammoEntry`); ammo has no enchantment or durability.
      const ammo = this.#ammoEntry(unit);
      return ammo === undefined ? undefined : this.#entryTooltip(ammo, this.itemCount(ammo, false), []);
    }
    const state = this.#equipmentSlot(unit, slot);
    if (!state?.item) return undefined;
    const entry = entryOf(state.item);
    if (!Number.isSafeInteger(entry) || entry <= 0) return undefined;
    // 5.22 (04.10, L4): the worn item's time left, absent read as 0 (FrameXmlCharacterTooltip.ts).
    const result = this.#entryTooltip(entry, stackCount(state), itemEnchantmentIds(state.item),
      readField(state.item, "ITEM_FIELD_DURATION") ?? 0);
    const durability = readField(state.item, "ITEM_FIELD_DURABILITY");
    const random = itemObjectRandom(state.item); // 06.11 (3.12)
    // 06.11 (3.12): a heirloom is drawn at the level of the unit wearing it (0x0061e740), the inspected one too.
    const wearer = this.#unitObject(unit);
    const unitLevel = wearer ? readField(wearer, "UNIT_FIELD_LEVEL") : undefined;
    const extra = { random, ...(unitLevel !== undefined && unitLevel > 0 ? { unitLevel } : {}) };
    return typeof durability === "number" && Number.isFinite(durability) && durability >= 0
      ? { ...result, durability, ...extra } : { ...result, ...extra };
  }

  /** The cached template and the host's metadata of an entry, for GameTooltip; nothing is fetched. */
  #entryTooltip(entry: number, count: number, enchantments: readonly number[], durationLeft?: number): FrameXmlInventoryTooltipItem {
    const template = this.#itemTemplate(this.#context.world(), entry);
    const metadata = this.#context.itemInfo?.(entry);
    return {
      entry, count, enchantments, durationLeft, // 5.22 (04.10, L4): durationLeft
      ...(template?.found === true ? { template } : {}),
      ...(metadata && metadata.name.length > 0 ? { metadata: {
        entry, name: metadata.name, displayId: 0,
        quality: metadata.quality ?? (template?.found === true ? template.quality : 0),
        inventoryType: template?.found === true ? template.inventoryType : 0,
        stackable: template?.found === true ? template.stackable : 0,
        iconId: 0,
      } } : {}),
    };
  }

  inventoryItemCount(unit: string, slot: number): number {
    if (slot === FRAMEXML_INVSLOT_AMMO) {
      const ammo = this.#ammoEntry(unit);
      return ammo === undefined ? 0 : this.itemCount(ammo, false);
    }
    const item = this.#equipmentSlot(unit, slot);
    return item?.item ? stackCount(item) : 0;
  }

  inventoryItemBroken(unit: string, slot: number): boolean {
    const object = this.#equipmentSlot(unit, slot)?.item;
    if (!object) return false;
    const durability = readField(object, "ITEM_FIELD_DURABILITY");
    const maxDurability = readField(object, "ITEM_FIELD_MAXDURABILITY");
    // A missing owner-only durability pair is unknown, not evidence of a broken item. A zero
    // durability value is the one authoritative broken state the update fields carry.
    return typeof maxDurability === "number" && maxDurability > 0
      && typeof durability === "number" && durability <= 0;
  }

  inventoryItemCooldown(unit: string, slot: number): FrameXmlContainerItemCooldown {
    // 3.47 (12.10): 0x005e7e60 asks 0x008090c0 only for a worn item with a use spell (0x00707c60); else 0, 0, 0.
    const entry = entryOf(this.#equipmentSlot(unit, slot)?.item);
    return this.#itemCooldown(entry, itemUseSpellId(this.#itemTemplate(this.#context.world(), entry)) !== undefined);
  }

  inventoryItemLocked(): boolean {
    // ITEM_FIELD_FLAGS is public, but it does not mean the client-side temporary lock used by
    // ContainerFrame. No authoritative lock bit is retained by this host.
    return false;
  }

  useInventoryItem(unit: string, slot: number): void {
    const world = this.#context.world();
    const item = this.#equipmentSlot(unit, slot);
    if (!world || !item?.item || item.guid === 0n) return;
    // A waiting enchant or item-target spell takes the worn one; any other spell cursor is dropped
    // first (2.05; Wow.exe 0x005e8a60 asks 0x007fd620/0x007fd760 as UseContainerItem does).
    if (this.#spellCursorClick(item.item, item.guid)) return;
    // The repair cursor repairs it (0x005e8a60: cursor mode 0x11 at a merchant). Nothing else of a
    // merchant's applies: the paper doll's right click goes on to Item::Use (0x00708c20), which has
    // no sell branch — worn gear is not sold from the paper doll.
    if (this.repair.clickItem(item.item, item.guid)) return;
    const entry = entryOf(item.item);
    const template = this.#itemTemplate(world, entry);
    if (template === undefined && this.#awaitItemTemplate(world, item, entry, () => this.useInventoryItem(unit, slot))) return;
    // Worn gear with no use effect sends nothing, as in the client; the realm would only refuse it.
    if (template?.found && itemUseSpellId(template) === undefined) return;
    // Equipment and bag use share the existing authoritative opcode bridge. Do not synthesize a
    // client-side equip/use operation when the world has not exposed an item to that bridge.
    this.#useItemAfterBindPrompt(world, item, template);
  }

  pickupInventoryItem(unit: string, slot: number): void {
    if (unit === "player" && slot === FRAMEXML_INVSLOT_AMMO) {
      this.#dropOnAmmoSlot();
      return;
    }
    const target = this.#equipmentSlot(unit, slot);
    // A waiting enchant or item-target spell takes a worn one (2.05), before the repair cursor, as
    // 0x005e85d0 asks 0x007fd620 && 0x007fd760 first with nothing held; an empty slot is not its.
    if (!this.cursor.occupied() && target?.item && target.guid !== 0n
      && (this.tradeSkill.targetItem(target.guid) || this.#spellCursorTakesItem(target.item, target.guid))) return;
    // The repair cursor repairs what an empty hand clicks (FrameXmlRepair.ts), as 0x005e85d0: nothing held at all.
    if (!this.cursor.occupied() && this.repair.clickItem(target?.item, target?.guid ?? 0n)) return;
    this.#clickItemSlot(target);
  }

  /**
   * `PickupInventoryItem(INVSLOT_AMMO)`, the AmmoSlot's click and its OnReceiveDrag (PaperDollFrame.xml):
   * the slot is no item position (`#ammoEntry`), so the held item is not moved there but named to
   * CMSG_SET_AMMO — a whole stack or a split part alike, since no stack moves — and the hand lets go.
   * The realm judges it as it judges a drop on a row the item cannot take (`#equipCarriedItem`):
   * `Player::CanUseAmmo` refuses anything but INVTYPE_AMMO with EQUIP_ERR_ONLY_AMMO_CAN_GO_HERE
   * (Player.cpp:12216-12244). 3.23 (15.11): with no bag item held the binding has already handled the
   * click — the ammo on and off the cursor (FrameXmlAmmoCursor.ts, Wow.exe 0x005E85D0).
   */
  #dropOnAmmoSlot(): void {
    const world = this.#context.world();
    const source = this.#cursorSource();
    if (!world || !source?.item) return;
    const entry = entryOf(source.item);
    this.clearCursor();
    if (entry > 0) world.setAmmo(entry);
  }

  // ---- the stock item actions (FrameXmlItemActions.ts) ------------------

  /** An equip or swap held while a bind prompt is up: EquipPendingItem sends it, CancelPendingEquip drops it. */
  #pendingEquip: {
    world: WorldClient;
    /** The stock slot id the prompt was fired with, which its answer hands back. */
    slot: number;
    source: { bag: number; slot: number; guid: bigint };
    target?: { bag: number; slot: number };
  } | undefined;
  /** A use held while USE_BIND is up (ConfirmBindOnUse). */
  #pendingUse: { world: WorldClient; bag: number; slot: number; guid: bigint } | undefined;
  /** Drops the one click waiting for its item template (`#awaitItemTemplate`). */
  #cancelPendingTemplateClick: (() => void) | undefined;

  #inventoryOf(world: WorldClient | undefined): PlayerInventoryState | undefined {
    return world && typeof world.state.objects?.get === "function" ? playerInventory(world.state) : undefined;
  }

  #itemSoulbound(item: WorldObjectState | undefined): boolean {
    return item !== undefined && ((readField(item, "ITEM_FIELD_FLAGS") ?? 0) & FRAMEXML_ITEM_FIELD_FLAG_SOULBOUND) !== 0;
  }

  /** `Player::CanDualWield` is the dual-wield passive's effect; the known spells say whether it is there. */
  #canDualWield(world: WorldClient): boolean {
    return Array.isArray(world.knownSpells) && world.knownSpells.some((spell) => FRAMEXML_DUAL_WIELD_SPELLS.has(spell.id));
  }

  /** An item by id, link or — over the session's cached templates only — name; nothing is fetched. */
  #itemEntryOf(world: WorldClient | undefined, value: unknown): number | undefined {
    const direct = frameXmlItemEntry(value);
    if (direct !== undefined) return direct;
    if (typeof value !== "string" || value.length === 0 || !(world?.itemTemplates instanceof Map)) return undefined;
    const wanted = value.toLowerCase();
    for (const template of world.itemTemplates.values()) {
      if (template.found && template.name.toLowerCase() === wanted) return template.entry;
    }
    return undefined;
  }

  /** A prompt counts as asked only when a handler took it (UIParent's); with none, nobody could ever answer. */
  #askBindPrompt(event: string, ...args: readonly unknown[]): boolean {
    return (this.#pump?.fire(event, ...args) ?? 0) > 0;
  }

  /**
   * The stock slot id (1-based) an equip of this template would fill: the first empty of the slots its
   * InventoryType may take, else the first (`Player::FindEquipSlot`); 0 for a type that fits no row.
   */
  #equipTargetSlot(world: WorldClient, template: ItemTemplate): number {
    const candidates = frameXmlEquipmentSlotsForInventoryType(template.inventoryType, this.#canDualWield(world));
    const inventory = this.#inventoryOf(world);
    const empty = candidates.find((index) => index < EQUIPMENT_SLOT_NAMES.length
      ? inventory?.equipment[index]?.item === undefined
      : !inventory?.bags.some((bag) => bag.bagSlot === index));
    const chosen = empty ?? candidates[0];
    return chosen === undefined ? 0 : chosen + 1;
  }

  /**
   * The realm decides what a right-clicked item does, but it decides by packet: CMSG_SET_AMMO for ammo,
   * CMSG_AUTOEQUIP_ITEM for gear, CMSG_USE_ITEM for the rest, and it refuses the wrong one. The template
   * tells them apart; one still on its way holds the click (`#awaitItemTemplate`), and `retry` is the
   * click made again.
   */
  #useCarriedItem(world: WorldClient, item: ItemSlotState, retry: () => void): void {
    const entry = entryOf(item.item);
    const template = this.#itemTemplate(world, entry);
    if (template === undefined && this.#awaitItemTemplate(world, item, entry, retry)) return;
    // Wrapping paper (ITEM_FLAG_IS_WRAPPER) is not used: it waits for the item it wraps (Wow.exe
    // 0x00708c20 → 0x006d67e0, game/GiftWrap.ts); a wrapped gift goes on and opens (CMSG_OPEN_ITEM).
    if (isWrappingPaper(item.item, template?.found ? template.flags : undefined)) {
      armGiftWrap(world, item);
      return;
    }
    // Ammo is neither worn nor used: its entry becomes PLAYER_AMMO_ID through CMSG_SET_AMMO, the one
    // handler that takes INVTYPE_AMMO (HandleSetAmmoOpcode, ItemHandler.cpp:814; Player::CanUseAmmo,
    // Player.cpp:12216). Measured before this: Rough Arrow sent CMSG_AUTOEQUIP_ITEM, which
    // FindEquipSlot has no row for.
    if (template?.found && template.inventoryType === FRAMEXML_INVTYPE_AMMO) {
      world.setAmmo(entry);
      return;
    }
    const worn = item.bag === INVENTORY_SLOT_BAG_0 && item.slot < INVENTORY_SLOT_ITEM_START;
    // Gear is what fits an equipment row or a bag slot; a template naming no such InventoryType is not.
    if (template?.found && !worn && frameXmlEquipmentSlotsForInventoryType(template.inventoryType, true).length > 0) {
      this.#equipCarriedItem(world, item, template, FRAMEXML_BIND_CONFIRM_EVENTS.autoEquip);
      return;
    }
    this.#useItemAfterBindPrompt(world, item, template);
  }

  /**
   * CMSG_AUTOEQUIP_ITEM — or CMSG_SWAP_ITEM/CMSG_SWAP_INV_ITEM into `target` — for a carried item, after
   * the bind prompt when wearing it would bind it: `event` is the auto-equip or the equip form
   * (FRAMEXML_BIND_CONFIRM_EVENTS), its argument the slot the item would take. A prompt nobody handles
   * (a corpus without UIParent) does not swallow the click: the realm binds on equip either way.
   */
  #equipCarriedItem(world: WorldClient, item: ItemSlotState, template: ItemTemplate, event: string,
    target?: { bag: number; slot: number }): void {
    const candidates = frameXmlEquipmentSlotsForInventoryType(template.inventoryType, this.#canDualWield(world));
    const slot = target ? target.slot + 1 : this.#equipTargetSlot(world, template);
    // A drop on a row the item cannot take is the realm's to refuse, not a prompt's to ask about.
    const fits = target === undefined || (target.bag === INVENTORY_SLOT_BAG_0 && candidates.includes(target.slot));
    if (fits && template.bonding === FRAMEXML_BIND_WHEN_EQUIPPED && !this.#itemSoulbound(item.item)) {
      this.#pendingEquip = {
        world, slot, source: { bag: item.bag, slot: item.slot, guid: item.guid }, ...(target ? { target } : {}),
      };
      if (this.#askBindPrompt(event, slot)) return;
      this.#pendingEquip = undefined;
    }
    if (target) world.moveItem(item.bag, item.slot, target.bag, target.slot);
    else world.equipItem(item.bag, item.slot);
  }

  /** CMSG_USE_ITEM (or CMSG_OPEN_ITEM, WorldClient.useItem), after USE_BIND for an unbound bind-on-use item. */
  #useItemAfterBindPrompt(world: WorldClient, item: ItemSlotState, template: ItemTemplate | undefined): void {
    if (template?.found && template.bonding === FRAMEXML_BIND_WHEN_USE && !this.#itemSoulbound(item.item)) {
      this.#pendingUse = { world, bag: item.bag, slot: item.slot, guid: item.guid };
      if (this.#askBindPrompt(FRAMEXML_BIND_CONFIRM_EVENTS.use)) return;
      this.#pendingUse = undefined;
    }
    requestInventoryItemUse(item, () => world.useItem(item.bag, item.slot, item.guid));
  }

  /**
   * The same right click means «wear» for a belt and «drink» for a potion, and only the item's template
   * says which. One not yet in the session cache is asked of the realm (CMSG_ITEM_QUERY_SINGLE) and the
   * click waits for the answer — one click at a time, resumed once, and only while the same item still
   * stands in that slot (WorldClient.useItem keeps the same rule for its own deferred use). False when
   * this world cannot be asked, which leaves the click to the plain use.
   */
  #awaitItemTemplate(world: WorldClient, item: ItemSlotState, entry: number, retry: () => void): boolean {
    if (entry <= 0 || typeof world.itemTemplate !== "function" || typeof world.events?.on !== "function") return false;
    this.#cancelPendingTemplateClick?.();
    if (world.itemTemplate(entry) !== undefined) return false;
    const { bag, slot, guid } = item;
    const off = world.events.on("QUERY_CACHE_CHANGED", (event) => {
      if (event.kind === "item" ? event.id !== entry : event.kind !== "cleared") return;
      cancel();
      if (event.kind !== "item" || this.#context.world() !== world) return;
      const inventory = this.#inventoryOf(world);
      const current = inventory && slotAt(inventory, bag, slot);
      if (current?.guid === guid) retry();
    });
    const cancel = (): void => {
      off();
      const index = this.#unsubscribe.indexOf(cancel);
      if (index >= 0) this.#unsubscribe.splice(index, 1);
      if (this.#cancelPendingTemplateClick === cancel) this.#cancelPendingTemplateClick = undefined;
    };
    this.#cancelPendingTemplateClick = cancel;
    // Detach drains this list, so a held click never outlives the seam's world subscriptions.
    this.#unsubscribe.push(cancel);
    return true;
  }

  equipPendingItem(slot: number | undefined): void {
    const pending = this.#pendingEquip;
    this.#pendingEquip = undefined;
    const world = this.#context.world();
    if (!pending || !world || pending.world !== world || (slot !== undefined && slot !== pending.slot)) return;
    // The realm may have moved the item while the prompt was up: the answer names the item, not the slot.
    const inventory = this.#inventoryOf(world);
    const source = inventory && slotAt(inventory, pending.source.bag, pending.source.slot);
    if (!source?.item || source.guid !== pending.source.guid) return;
    if (pending.target) world.moveItem(source.bag, source.slot, pending.target.bag, pending.target.slot);
    else world.equipItem(source.bag, source.slot);
  }

  cancelPendingEquip(slot: number | undefined): void {
    // OnHide cancels after OnAccept too (StaticPopup.lua:1535): an answered prompt has nothing to drop.
    if (this.#pendingEquip && (slot === undefined || slot === this.#pendingEquip.slot)) this.#pendingEquip = undefined;
  }

  confirmBindOnUse(): void {
    const pending = this.#pendingUse;
    this.#pendingUse = undefined;
    const world = this.#context.world();
    if (!pending || !world || pending.world !== world) return;
    const inventory = this.#inventoryOf(world);
    const source = inventory && slotAt(inventory, pending.bag, pending.slot);
    if (!source?.item || source.guid !== pending.guid) return;
    requestInventoryItemUse(source, () => world.useItem(source.bag, source.slot, source.guid));
  }

  /**
   * `PutItemInBackpack()` / `PutItemInBag(20..23)`: the held item into that container's first free slot
   * (CMSG_AUTOSTORE_BAG_ITEM; CMSG_SPLIT_ITEM to the slot for a split part), or — no bag in the slot —
   * into the slot itself, which is how a held bag is equipped there. False with nothing held or nowhere
   * to go, and stock opens the bag instead.
   */
  storeCursorItemInBag(bagId: number): boolean {
    const world = this.#context.world();
    const source = this.#cursorSource();
    const inventory = this.#inventoryOf(world);
    if (!world || !source?.item || !inventory) return false;
    const container = this.#liveContainer(bagId, inventory, world);
    if (!container) {
      if (bagId < 1 || bagId > 4) return false;
      const bagSlot = INVENTORY_SLOT_BAG_START + bagId - 1;
      return this.#clickItemSlot({ index: bagId - 1, item: undefined, guid: 0n, bag: INVENTORY_SLOT_BAG_0, slot: bagSlot });
    }
    const count = this.#itemCursor?.count;
    if (count !== undefined) {
      const free = container.slots.find((candidate) => candidate.item === undefined);
      if (free) world.splitItem(source.bag, source.slot, free.bag, free.slot, count);
    } else {
      world.storeItemInBag(source.bag, source.slot, bagId === 0 ? INVENTORY_SLOT_BAG_0 : INVENTORY_SLOT_BAG_START + bagId - 1);
    }
    this.clearCursor();
    return true;
  }

  /**
   * `SplitContainerItem(bag, slot, count)`: the part goes on the cursor, as in the client, and the next
   * slot click (`#clickItemSlot`) or bag button (`storeCursorItemInBag`) sends CMSG_SPLIT_ITEM naming its
   * destination; the realm makes the new stack. False for anything but a proper part of an unlocked stack.
   */
  splitContainerItem(bagId: number, slot: number, count: number): boolean {
    const world = this.#context.world();
    const source = this.#liveContainerSlot(bagId, slot);
    if (!world || !source?.item || source.guid === 0n || !Number.isInteger(count) || count < 1
      || count >= stackCount(source)) return false;
    if (isBankSlot(source.bag, source.slot) && world.bankerGuid === undefined) return false;
    // Locked as pickupContainerItem locks: the letter, the trade, the auction or a socket holds it.
    if (this.mail.attached(source.guid) || this.trade.offered(source.guid) || this.auction.selling(source.guid)
      || this.socket.staged(source.guid)) return false;
    this.#setCursor(source);
    if (!this.#itemCursor) return false;
    this.#itemCursor = { ...this.#itemCursor, count };
    return true;
  }

  deleteSplitCursorItem(): boolean {
    const count = this.#itemCursor?.count;
    if (count === undefined) return false;
    const world = this.#context.world();
    const source = this.#cursorSource();
    if (world && source) world.destroyItem(source.bag, source.slot, count);
    this.clearCursor();
    return true;
  }

  autoEquipCursorItem(): void {
    const world = this.#context.world();
    const source = this.#cursorSource();
    // A split part is a stack, and a stack is not worn.
    if (!world || !source?.item || this.#itemCursor?.count !== undefined) return;
    const template = this.#itemTemplate(world, entryOf(source.item));
    this.clearCursor();
    if (template?.found) this.#equipCarriedItem(world, source, template, FRAMEXML_BIND_CONFIRM_EVENTS.autoEquip);
    else world.equipItem(source.bag, source.slot);
  }

  /** L1 (1.10): `DropItemOnUnit(unit)` (Wow.exe 0x0051bdd0, FrameXmlDropItemOnUnit.ts). */
  dropItemOnUnit(unit: string): void {
    const world = this.#context.world();
    if (!world) return;
    frameXmlLiveDropItemOnUnit(unit, {
      world,
      cursorItem: () => {
        const source = this.#cursorSource();
        return source?.item && source.guid !== 0n ? { guid: source.guid, item: source.item } : undefined;
      },
      unit: (token) => this.#unit(token),
      self: () => this.#self(),
      canAttack: (token) => this.unitCanAttack("player", token),
      autoEquip: () => this.autoEquipCursorItem(),
      offered: (guid) => this.trade.offered(guid),
      clickTradeSlot: (slot) => this.trade.clickPlayerSlot(slot, false),
      clearCursor: () => this.clearCursor(),
      error: (name) => { this.#pump?.fire("UI_ERROR_MESSAGE", globalString(name) ?? name); },
      now: () => this.#context.monotonic(),
    });
  }

  /**
   * L1 (3.23): `PickupMerchantItem` with a bag item held (Wow.exe 0x005853a0): CMSG_SELL_ITEM for the
   * whole item and the hand lets go; a split part smaller than its stack stays held. False with no
   * bag item held.
   */
  sellCursorItemToMerchant(): boolean {
    const source = this.#cursorSource();
    if (!source?.item) return false;
    if (this.#itemCursor?.count !== undefined) return true;
    this.#context.world()?.sellToVendor(source.guid);
    this.clearCursor();
    return true;
  }

  /** 3.23 (15.11): the AmmoSlot for cursor type 9 (FrameXmlAmmoCursor.ts): PLAYER_AMMO_ID, its carried count, CMSG_SET_AMMO. */
  readonly ammoSlot = {
    entry: (): number | undefined => this.#ammoEntry("player"),
    carried: (entry: number): number => this.itemCount(entry, false),
    set: (entry: number): void => { this.#context.world()?.setAmmo(entry); },
  };

  /** L1 (3.23): the open merchant's row `index` (one-based) as 0x00584080 finds it: its item entry. */
  merchantItemEntry(index: number): number | undefined {
    const item = this.#vendorItem(index);
    return item && item.slot !== 0 ? item.itemId : undefined;
  }

  /** L1 (3.23): the held row into a container slot or the player's inventory id − 1 (FrameXmlMerchantCursor.ts). */
  buyMerchantItemInSlot(index: number, bagId: number | undefined, slot: number): boolean | undefined {
    const place = bagId === undefined
      ? (Number.isInteger(slot) && slot >= 1 && slot <= 0xff ? { bag: INVENTORY_SLOT_BAG_0, slot: slot - 1 } : undefined)
      : this.#liveContainerSlot(bagId, slot);
    return frameXmlBuyMerchantItemInSlot(this.#context.world(), this.#vendorItem(index), place);
  }

  equipCursorItem(slot: number): void {
    if (this.#cursorSource() === undefined) return;
    this.#clickItemSlot(this.#equipmentSlot("player", slot));
  }

  /** `EquipItemByName(item[, slot])`: the first carried copy is worn, into `slot` when one is named. */
  equipItemByName(value: unknown, slot: number | undefined): void {
    const world = this.#context.world();
    const entry = this.#itemEntryOf(world, value);
    const inventory = this.#inventoryOf(world);
    if (!world || entry === undefined || !inventory) return;
    const source = [...inventory.backpack, ...inventory.bags.flatMap((bag) => bag.slots)]
      .find((candidate) => candidate.item !== undefined && entryOf(candidate.item) === entry);
    if (!source) return;
    const template = this.#itemTemplate(world, entry);
    const target = slot !== undefined && slot >= 1 && slot <= 23 ? { bag: INVENTORY_SLOT_BAG_0, slot: slot - 1 } : undefined;
    if (template?.found) {
      this.#equipCarriedItem(world, source, template,
        target ? FRAMEXML_BIND_CONFIRM_EVENTS.equip : FRAMEXML_BIND_CONFIRM_EVENTS.autoEquip, target);
    } else if (target) {
      world.moveItem(source.bag, source.slot, target.bag, target.slot);
    } else {
      world.equipItem(source.bag, source.slot);
    }
  }

  /**
   * A highlight only: the realm still judges the drop, and a held split part fits no slot but the
   * AmmoSlot, which takes an INVTYPE_AMMO entry whatever the stack (`#dropOnAmmoSlot`). The AmmoSlot
   * asks too: it is a PaperDollItemSlotButton, whose CURSOR_UPDATE calls CursorCanGoInSlot(self:GetID()).
   */
  cursorCanGoInSlot(slot: number): boolean {
    const world = this.#context.world();
    const source = this.#cursorSource();
    if (!world || !source?.item) return false;
    const template = this.#itemTemplate(world, entryOf(source.item));
    if (!template?.found) return false;
    if (slot === FRAMEXML_INVSLOT_AMMO) return template.inventoryType === FRAMEXML_INVTYPE_AMMO;
    if (this.#itemCursor?.count !== undefined) return false;
    return frameXmlEquipmentSlotsForInventoryType(template.inventoryType, this.#canDualWield(world)).includes(slot - 1);
  }

  containerItemDurability(bagId: number, slot: number): readonly [number, number] | undefined {
    const wear = itemWear(this.#liveContainerSlot(bagId, slot)?.item);
    return wear ? [wear.durability, wear.maximum] : undefined;
  }

  inventoryItemDurability(slot: number): readonly [number, number] | undefined {
    const wear = itemWear(this.#equipmentSlot("player", slot)?.item);
    return wear ? [wear.durability, wear.maximum] : undefined;
  }

  inventoryItemQuality(unit: string, slot: number): number | undefined {
    const item = this.#equipmentSlot(unit, slot)?.item;
    if (!item) return undefined;
    const entry = entryOf(item);
    const template = this.#itemTemplate(this.#context.world(), entry);
    return template?.found ? template.quality : this.#context.itemInfo?.(entry)?.quality;
  }

  inventoryItemId(unit: string, slot: number): number | undefined {
    const entry = entryOf(this.#equipmentSlot(unit, slot)?.item);
    return entry > 0 ? entry : undefined;
  }

  containerItemId(bagId: number, slot: number): number | undefined {
    const entry = entryOf(this.#liveContainerSlot(bagId, slot)?.item);
    return entry > 0 ? entry : undefined;
  }

  /** Carried bags and the keyring, the bank on request; worn gear is `isEquippedItem`'s, as in the client. */
  itemCount(value: unknown, includeBank: boolean): number {
    const world = this.#context.world();
    const entry = this.#itemEntryOf(world, value);
    const inventory = this.#inventoryOf(world);
    return entry === undefined || !inventory ? 0 : this.#carriedCount(inventory, entry, includeBank);
  }

  /**
   * `itemCount`'s sum over an inventory already built: the backpack, the keyring and the carried bags,
   * the bank and its bags on request. Plain loops, because the paper doll's 60 ms poll runs it too.
   */
  #carriedCount(inventory: PlayerInventoryState, entry: number, includeBank: boolean): number {
    let count = 0;
    const add = (slots: readonly ItemSlotState[]): void => {
      for (const candidate of slots) {
        if (candidate.item !== undefined && entryOf(candidate.item) === entry) count += stackCount(candidate);
      }
    };
    add(inventory.backpack);
    add(inventory.keyring);
    for (const bag of inventory.bags) add(bag.slots);
    if (includeBank) {
      add(inventory.bank);
      for (const bag of inventory.bankBags) add(bag.slots);
    }
    return count;
  }

  /** The use spell's name and rank from the cached spell row; nil until the template and the row are both known. */
  itemSpell(value: unknown): readonly [string, string] | undefined {
    const world = this.#context.world();
    const entry = this.#itemEntryOf(world, value);
    const template = entry === undefined ? undefined : this.#itemTemplate(world, entry);
    const spellId = itemUseSpellId(template);
    const spell = spellId === undefined ? undefined : this.#context.spell(spellId);
    return spell ? [spell.name, spell.rank] : undefined;
  }

  itemIcon(value: unknown): string | undefined {
    const entry = this.#itemEntryOf(this.#context.world(), value);
    return entry === undefined ? undefined : this.itemTexture(entry);
  }

  isEquippableItem(value: unknown): boolean | undefined {
    const world = this.#context.world();
    const entry = this.#itemEntryOf(world, value);
    const template = entry === undefined ? undefined : this.#itemTemplate(world, entry);
    if (!template?.found || !Number.isInteger(template.inventoryType)) return undefined;
    return template.inventoryType !== FRAMEXML_INVTYPE_NON_EQUIP;
  }

  isEquippedItem(value: unknown): boolean {
    const world = this.#context.world();
    const entry = this.#itemEntryOf(world, value);
    const inventory = this.#inventoryOf(world);
    if (entry === undefined || !inventory) return false;
    return inventory.equipment.some((worn) => worn.item !== undefined && entryOf(worn.item) === entry)
      || inventory.bags.some((bag) => entryOf(bag.bag) === entry);
  }

  /** Whether the item has a use at all; the realm's own checks (level, class, reagents) are not modelled. */
  isUsableItem(value: unknown): boolean | undefined {
    const world = this.#context.world();
    const entry = this.#itemEntryOf(world, value);
    const template = entry === undefined ? undefined : this.#itemTemplate(world, entry);
    return template?.found ? itemUseSpellId(template) !== undefined : undefined;
  }

  isConsumableItem(value: unknown): boolean | undefined {
    const world = this.#context.world();
    const entry = this.#itemEntryOf(world, value);
    const template = entry === undefined ? undefined : this.#itemTemplate(world, entry);
    return template?.found ? template.itemClass === FRAMEXML_ITEM_CLASS_CONSUMABLE : undefined;
  }

  itemCooldown(value: unknown): FrameXmlContainerItemCooldown {
    const world = this.#context.world();
    const entry = this.#itemEntryOf(world, value);
    // 3.47 (12.10): a ready item that is asked answers 0, 0, 1 (`#itemCooldownAsked`), not 0, 0, 0.
    return entry === undefined ? [0, 0, 0] : this.#itemCooldown(entry, this.#itemCooldownAsked(world, entry));
  }

  /**
   * `GetInventoryItemsForSlot(slot, table)`: every carried item that fits the paper-doll slot, keyed by
   * the equipment manager's packed location (Constants.lua:183-186: ITEM_INVENTORY_LOCATION_PLAYER, and
   * for a bag ITEM_INVENTORY_LOCATION_BAGS with the stock container id above bit 8 and the 1-based slot
   * below it), plus the worn item under PLAYER + slot, which PaperDollFrameItemFlyout_Show removes
   * itself. Flat (location, id, …) for FrameXmlItemActions' Lua half to key; the bank is not offered.
   */
  inventoryItemsForSlot(slot: number): readonly number[] {
    const world = this.#context.world();
    if (!world || !Number.isInteger(slot) || slot < 1 || slot > 23) return [];
    const result: number[] = [];
    const worn = this.#equipmentSlot("player", slot)?.item;
    if (worn) result.push(FRAMEXML_ITEM_INVENTORY_LOCATION_PLAYER + slot, entryOf(worn));
    const dualWield = this.#canDualWield(world);
    for (const [bagId, container] of this.#liveContainers(world)) {
      // The keyring (-2) holds no gear.
      if (bagId < 0) continue;
      container.slots.forEach((candidate, index) => {
        if (!candidate.item) return;
        const template = this.#itemTemplate(world, entryOf(candidate.item));
        if (!template?.found) return;
        if (!frameXmlEquipmentSlotsForInventoryType(template.inventoryType, dualWield).includes(slot - 1)) return;
        result.push(FRAMEXML_ITEM_INVENTORY_LOCATION_PLAYER + FRAMEXML_ITEM_INVENTORY_LOCATION_BAGS
          + (bagId << FRAMEXML_ITEM_INVENTORY_BAG_BIT_OFFSET) + index + 1, template.entry);
      });
    }
    return result;
  }

  /**
   * `GetInventoryAlertStatus(index)` over DurabilityFrame's own slot order (FRAMEXML_INVENTORY_ALERT_SLOTS)
   * and the ammo twelfth, by the client's rules (FrameXmlInventoryAlerts.ts, Wow.exe 0x005e8fe0): broken
   * 2, durability 5 or less 1, 20 or fewer rounds of the AmmoSlot's entry 1.
   */
  inventoryAlertStatus(index: number): number {
    if (index === FRAMEXML_INVENTORY_ALERT_AMMO) {
      const ammo = this.#ammoEntry("player");
      return ammo === undefined ? 0 : frameXmlAmmoAlertStatus(ammo, this.itemCount(ammo, false));
    }
    const equipmentIndex = FRAMEXML_INVENTORY_ALERT_SLOTS[index - 1];
    if (equipmentIndex === undefined) return 0;
    const item = this.#inventoryOf(this.#context.world())?.equipment[equipmentIndex]?.item;
    return item ? frameXmlItemAlertStatus(readField(item, "ITEM_FIELD_FLAGS"),
      readField(item, "ITEM_FIELD_DURABILITY"), readField(item, "ITEM_FIELD_MAXDURABILITY")) : 0;
  }

  /** `OffhandHasWeapon()`: the off-hand item's class is a weapon's (FrameXmlDurabilityFrame.ts, 0x005eac10). */
  offhandHasWeapon(): boolean {
    const world = this.#context.world();
    const item = this.#inventoryOf(world)?.equipment[FRAMEXML_OFFHAND_EQUIPMENT_SLOT]?.item;
    const template = item ? this.#itemTemplate(world, entryOf(item)) : undefined;
    return frameXmlOffhandIsWeapon(template?.found ? template.itemClass : undefined);
  }

  // ---- quest log and tracker --------------------------------------------

  questGiverCall(name: string, args: readonly unknown[]): readonly unknown[] {
    const world = this.#context.world();
    if (!world) return [];
    const command = resolveFrameXmlQuestGiverCommand(name, args, world);
    if (command) {
      performFrameXmlQuestGiverCommand(world, command);
      return [];
    }
    const menuFacts = world.questList && name === "GetActiveTitle" ? {
      activeCompleteByQuestId: new Map(this.#questRows().map((entry) => [
        entry.questId, (entry.state & QUEST_STATE_COMPLETE) !== 0,
      ])),
    } : undefined;
    return frameXmlQuestGiverRead(name, args, world, {
      ...(menuFacts ? { menuFacts } : {}),
      formatText: (text) => this.#questText(text),
      rewardMetadata: {
        item: (itemId) => {
          const cached = this.#questItemInfo({ itemId, count: 1 });
          return cached && cached[1] ? {
            name: cached[0], texture: cached[1],
            ...(cached[3] === undefined ? {} : { quality: cached[3] }),
            ...(cached[4] === undefined ? {} : { isUsable: cached[4] }),
          } : undefined;
        },
        link: (itemId) => this.#merchantTemplateLink(itemId),
        spell: (spellId) => {
          const cached = this.#context.spell(spellId);
          const known = Array.isArray(world.knownSpells)
            ? world.knownSpells.some((spell) => spell.id === spellId) : undefined;
          return cachedQuestRewardSpellInfo(cached, known);
        },
      },
    }) ?? [];
  }

  /** 3.53: a quest text as Wow.exe hands it to Lua — `$N`, `$C`, `$R`, `$G…;`, `$B` read for the player. */
  #questText(text: string): string {
    if (!text.includes("$")) return text;
    return frameXmlQuestText(text, {
      name: this.unitName("player"),
      className: this.unitClass("player")?.[0],
      raceName: this.unitRace("player")?.[0],
      female: this.unitSex("player") === 3,
    });
  }

  /** The browser log is the compact, header-free order present in the player's update fields. */
  #questRows(): QuestLogEntry[] {
    const player = this.#self();
    return player ? playerFields.quests(player) : [];
  }

  /** A 1-based index of the displayed log (headers included, FrameXmlQuestLog.ts), or the selection. */
  #questAt(index: number | undefined): QuestLogEntry | undefined {
    const resolved = index === undefined ? this.#questSelectionIndex() : index;
    if (!Number.isInteger(resolved) || resolved < 1) return undefined;
    return this.questLog.entryAt(resolved);
  }

  #questSelectionIndex(): number {
    return this.#questSelectionId > 0 ? this.#questIndexForId(this.#questSelectionId) ?? 0 : 0;
  }

  #questTemplate(entry: QuestLogEntry | undefined): QuestTemplate | undefined {
    return entry ? this.#questTemplateById(entry.questId) : undefined;
  }

  #questTemplateById(questId: number): QuestTemplate | undefined {
    const templates = this.#context.world()?.questTemplates;
    return templates instanceof Map ? templates.get(questId) : undefined;
  }

  #questIndexForId(questId: number): number | undefined {
    return this.questLog.indexOfQuest(questId);
  }

  #invalidateCurrentMapQuestIds(): void {
    this.#currentMapQuestIdsCache = undefined;
    this.#currentMapQuestWorld = undefined;
    this.#currentMapQuestMapId = undefined;
    this.#currentMapQuestAreaId = undefined;
  }

  /**
   * Quest POI responses are the authoritative current-WorldMapArea membership used by
   * WatchFrame's default local-zone filter. The world client keeps one response per quest; no
   * map scan or network request belongs on this C-API read.
   */
  #currentMapQuestIds(): readonly number[] {
    const world = this.#context.world();
    const mapId = world?.mapId;
    const worldMapAreaId = this.#resolvedWorldMapAreaId();
    if (!world || typeof mapId !== "number" || !Number.isSafeInteger(mapId) || mapId < 0
      || typeof worldMapAreaId !== "number" || !Number.isSafeInteger(worldMapAreaId)
      || worldMapAreaId < 0 || !(world.questPoi instanceof Map)) {
      return [];
    }
    if (this.#currentMapQuestIdsCache !== undefined
      && this.#currentMapQuestWorld === world
      && this.#currentMapQuestMapId === mapId
      && this.#currentMapQuestAreaId === worldMapAreaId) {
      return this.#currentMapQuestIdsCache;
    }
    const ids: number[] = [];
    for (const entry of this.#questRows()) {
      const blobs = world.questPoi.get(entry.questId);
      if (Array.isArray(blobs) && blobs.some((blob) => blob.worldMapAreaId === worldMapAreaId)) {
        ids.push(entry.questId);
      }
    }
    this.#currentMapQuestWorld = world;
    this.#currentMapQuestMapId = mapId;
    this.#currentMapQuestAreaId = worldMapAreaId;
    this.#currentMapQuestIdsCache = ids;
    return ids;
  }

  /**
   * Build the carried-item side of item objectives from the same private inventory fields as the
   * browser quest UI. A non-zero guid without a resolved item is deliberately unknown, not zero.
   */
  #questCarriedItems(): ReadonlyMap<number, number> | undefined {
    const world = this.#context.world();
    if (!world || typeof world.state.objects?.get !== "function") return undefined;
    const inventory = playerInventory(world.state);
    if (!inventory) return undefined;
    const slots = [
      ...inventory.equipment,
      ...inventory.backpack,
      ...inventory.keyring,
      ...inventory.bags.flatMap((bag) => bag.slots),
    ];
    const stacks: QuestCarriedItemStack[] = [];
    for (const slot of slots) {
      if (slot.guid !== 0n && !slot.item) return undefined;
      if (!slot.item) continue;
      const entry = entryOf(slot.item);
      if (entry <= 0) return undefined;
      stacks.push({ itemId: entry, count: stackCount(slot) });
    }
    return buildCarriedItemCounts(stacks);
  }

  #questObjectives(index?: number): FrameXmlQuestLogLeaderBoard[] | undefined {
    const entry = this.#questAt(index);
    const template = this.#questTemplate(entry);
    if (!entry || !template) return undefined;
    const rows: FrameXmlQuestLogLeaderBoard[] = [];
    for (const [objectiveIndex, objective] of template.objectives.entries()) {
      const slot = objective.slot ?? objectiveIndex;
      const have = entry.counters[slot] ?? 0;
      const world = this.#context.world();
      const resolvedName = objective.gameObject
        ? world?.gameObjectTemplates?.get(objective.entry)?.name
        : this.#context.creatureInfo?.(objective.entry)?.name
          ?? world?.creatureTemplates?.get(objective.entry)?.name;
      const text = questObjectiveLabel({
        kind: objective.gameObject ? "gameObject" : "creature",
        id: objective.entry,
        poiIndex: slot,
        text: objective.text,
        have,
        need: objective.count,
        done: have >= objective.count,
      }, resolvedName);
      rows.push([
        `${text}: ${have}/${objective.count}`,
        objective.gameObject ? "object" : "monster",
        have >= objective.count,
      ]);
    }
    const carried = this.#questCarriedItems();
    for (const [objectiveIndex, objective] of template.itemObjectives.entries()) {
      const have = carried?.get(objective.itemId);
      const resolvedName = this.#context.itemInfo?.(objective.itemId)?.name
        ?? this.#itemTemplate(this.#context.world(), objective.itemId)?.name;
      const text = questObjectiveLabel({
        kind: "item",
        id: objective.itemId,
        poiIndex: QUEST_OBJECTIVES + (objective.slot ?? objectiveIndex),
        text: "",
        have: have ?? Number.NaN,
        need: objective.count,
        done: have !== undefined && have >= objective.count,
      }, resolvedName);
      rows.push([
        have === undefined
          ? text
          : `${text}: ${have}/${objective.count}`,
        "item",
        have !== undefined && have >= objective.count,
      ]);
    }
    return rows;
  }

  /**
   * 3.13c: the log's quests as the POI code reads them — displayed row, watched, and 0x5e2950's
   * objective mask from the same counters and carried items the leaderboard reads (FrameXmlQuestPoi.ts).
   * Built once per log list and monotonic millisecond: WorldMapFrame asks per quest in one update.
   */
  #questPoiQuests(): readonly FrameXmlQuestPoiQuest[] {
    const at = this.#context.monotonic();
    const list = this.questLog.list();
    if (this.#questPoiRows?.at === at && this.#questPoiRows.list === list) return this.#questPoiRows.rows;
    const rows: FrameXmlQuestPoiQuest[] = [];
    let carried: ReadonlyMap<number, number> | undefined | null = null;
    for (const [index, row] of list.rows.entries()) {
      if (row.header) continue;
      const entry = row.entry;
      const template = this.#questTemplateById(entry.questId);
      if (!template) continue;
      if (template.itemObjectives.length > 0 || (template.sourceItems?.length ?? 0) > 0) carried ??= this.#questCarriedItems();
      const have = (itemId: number): number | undefined => (carried ? carried.get(itemId) ?? 0 : undefined);
      const mask = frameXmlQuestPoiMask({
        failed: (entry.state & QUEST_STATE_FAIL) !== 0,
        serverComplete: (entry.state & QUEST_STATE_COMPLETE) !== 0,
        creatures: template.objectives.map((objective, slot) => {
          const at = objective.slot ?? slot;
          return { slot: at, done: (entry.counters[at] ?? 0) >= objective.count };
        }),
        items: template.itemObjectives.map((objective, slot) => {
          const count = have(objective.itemId);
          return { slot: objective.slot ?? slot, done: count !== undefined && count >= objective.count };
        }),
        sourceItems: (template.sourceItems ?? []).flatMap((itemId, slot) => itemId > 0 && itemId !== template.startItem
          ? [{ slot, carried: (have(itemId) ?? 0) > 0 }] : []),
        eventObjective: (template.flags & 6) !== 0,
      });
      rows.push({ questId: entry.questId, logIndex: index + 1, complete: mask === -1,
        watched: !this.#unwatchedQuestIds.has(entry.questId), mask,
        // 3.13d (L6): 0x5e0ea0(slot, 1) for the icon spread — met with something to do (objectives,
        // player kills, an event, a cost); required reputation is not in this client's quest record.
        spreadMet: mask === -1 && (template.objectives.length > 0 || template.itemObjectives.length > 0
          || (template.requiredPlayerKills ?? 0) > 0 || (template.flags & 6) !== 0 || (template.requiredMoney ?? 0) > 0) });
    }
    this.#questPoiRows = { at, list, rows };
    return rows;
  }

  /**
   * 3.13c: `GetQuestPOILeaderBoard`'s line (0x5e58c0): POI 0..3 the creature/object slot, 4..9 the item
   * slot, 10..15 the ItemDrop slot's item when it is a required item — the log's own line for it.
   */
  #questPoiLeaderBoard(logIndex: number, poiIndex: number): FrameXmlQuestLogLeaderBoard | undefined {
    const row = this.questLog.rowAt(logIndex);
    const template = row && !row.header ? this.#questTemplateById(row.entry.questId) : undefined;
    if (!template) return undefined;
    let line = -1;
    if (poiIndex < 4) {
      line = template.objectives.findIndex((objective, slot) => (objective.slot ?? slot) === poiIndex);
    } else {
      const itemId = poiIndex < 10 ? undefined : template.sourceItems?.[poiIndex - 10];
      const item = template.itemObjectives.findIndex((objective, slot) => itemId === undefined
        ? (objective.slot ?? slot) === poiIndex - 4 : itemId > 0 && objective.itemId === itemId);
      if (item >= 0) line = template.objectives.length + item;
    }
    return line >= 0 ? this.questLogLeaderBoard(line + 1, logIndex) : undefined;
  }

  #questShapeSignature(): string {
    const rows = this.#questRows();
    // Item objectives all use one carried snapshot for this boundary. Do not walk the full
    // equipment/backpack/bag graph once per quest row when a single quest-log edge arrives.
    const hasItemObjectives = rows.some((entry) => (this.#questTemplate(entry)?.itemObjectives.length ?? 0) > 0);
    const carried = hasItemObjectives ? this.#questCarriedItems() : undefined;
    // The entries whose cached rows this signature reads, for the query-answer edges.
    const itemIds = new Set<number>();
    const creatureIds = new Set<number>();
    const gameObjectIds = new Set<number>();
    for (const entry of rows) {
      const template = this.#questTemplate(entry);
      for (const item of template?.rewardItems ?? []) itemIds.add(item.itemId);
      for (const item of template?.rewardChoiceItems ?? []) itemIds.add(item.itemId);
      for (const objective of template?.itemObjectives ?? []) itemIds.add(objective.itemId);
      for (const objective of template?.objectives ?? []) {
        (objective.gameObject ? gameObjectIds : creatureIds).add(objective.entry);
      }
    }
    this.#questItemIds = itemIds;
    this.#questCreatureIds = creatureIds;
    this.#questGameObjectIds = gameObjectIds;
    return rows.map((entry) => {
      const template = this.#questTemplate(entry);
      return [
        entry.slot, entry.questId, entry.state, entry.timer, ...entry.counters,
        template?.title ?? "", template?.level ?? 0, template?.suggestedPlayers ?? 0,
        template?.details ?? "", template?.objectivesText ?? "", template?.completedText ?? "",
        template?.rewardMoney ?? 0, template?.requiredMoney ?? 0, template?.rewardDisplaySpell ?? 0,
        template?.rewardSpellCast ?? 0, template?.rewardHonor ?? 0, template?.rewardTalents ?? 0,
        ...(template?.rewardItems ?? []).map((item) => {
          const metadata = this.#context.itemInfo?.(item.itemId);
          const cached = this.#itemTemplate(this.#context.world(), item.itemId);
          return [item.itemId, item.count, metadata?.name ?? cached?.name ?? "",
            metadata?.texture ?? this.#itemTexture(item.itemId) ?? "", metadata?.quality ?? cached?.quality ?? "",
            metadata?.isUsable ?? this.#questItemUsable(cached) ?? ""].join(":");
        }),
        ...(template?.rewardChoiceItems ?? []).map((item) => {
          const metadata = this.#context.itemInfo?.(item.itemId);
          const cached = this.#itemTemplate(this.#context.world(), item.itemId);
          return [item.itemId, item.count, metadata?.name ?? cached?.name ?? "",
            metadata?.texture ?? this.#itemTexture(item.itemId) ?? "", metadata?.quality ?? cached?.quality ?? "",
            metadata?.isUsable ?? this.#questItemUsable(cached) ?? ""].join(":");
        }),
        (() => {
          const spellId = template?.rewardDisplaySpell ?? 0;
          const spell = spellId > 0 ? this.#context.spell(spellId) : undefined;
          return [spell?.name ?? "", spell?.iconPath ?? "",
            Array.isArray(this.#context.world()?.knownSpells)
              && this.#context.world()!.knownSpells.some((known) => known.id === spellId)].join(":");
        })(),
        ...(template?.objectives ?? []).map((objective) => [
          objective.slot, objective.entry, objective.count, objective.gameObject, objective.itemDrop, objective.text,
          objective.gameObject
            ? this.#context.world()?.gameObjectTemplates?.get(objective.entry)?.name ?? ""
            : this.#context.creatureInfo?.(objective.entry)?.name
              ?? this.#context.world()?.creatureTemplates?.get(objective.entry)?.name ?? "",
        ].join(":")),
        ...(template?.itemObjectives ?? []).map((objective) => [
          objective.slot, objective.itemId, objective.count, carried?.get(objective.itemId) ?? "?",
          this.#context.itemInfo?.(objective.itemId)?.name
            ?? this.#itemTemplate(this.#context.world(), objective.itemId)?.name ?? "",
        ].join(":")),
      ].join(":");
    }).join("|");
  }

  /** Ask existing cache clients for reward and objective rows before synchronous quest C APIs. */
  #prefetchQuestMetadata(): void {
    const rows = this.#questRows();
    const world = this.#context.world();
    const forceRefresh = this.#questMetadataInvalidated;
    // Consume the invalidation before starting any query: focused test doubles may answer
    // synchronously, and a nested cache event must not start a second refresh wave.
    this.#questMetadataInvalidated = false;
    const itemIds = new Set<number>();
    const spellIds = new Set<number>();
    const creatureIds = new Set<number>();
    const gameObjectIds = new Set<number>();
    for (const entry of rows) {
      const template = this.#questTemplate(entry);
      for (const item of [...(template?.rewardItems ?? []), ...(template?.rewardChoiceItems ?? [])]) {
        // A row is already synchronously renderable when either cache can supply its name. Only
        // ask the host for entries that would currently return nil from the C API.
        if (item.itemId > 0 && (forceRefresh || this.#questItemInfo(item) === undefined)) {
          itemIds.add(item.itemId);
        }
      }
      for (const item of template?.itemObjectives ?? []) {
        if (item.itemId > 0 && (forceRefresh || !this.#context.itemInfo?.(item.itemId))) {
          itemIds.add(item.itemId);
        }
      }
      for (const objective of template?.objectives ?? []) {
        if (objective.text || objective.entry <= 0) continue;
        if (objective.gameObject) {
          if (forceRefresh || !world?.gameObjectTemplates?.get(objective.entry)) {
            gameObjectIds.add(objective.entry);
          }
        } else if (forceRefresh || (!this.#context.creatureInfo?.(objective.entry)
          && !world?.creatureTemplates?.get(objective.entry))) {
          creatureIds.add(objective.entry);
        }
      }
      const spell = template?.rewardDisplaySpell ?? 0;
      if (spell > 0 && !this.#context.spell(spell)) spellIds.add(spell);
    }
    for (const entry of creatureIds) world?.creatureTemplate?.(entry);
    for (const entry of gameObjectIds) world?.gameObjectTemplate?.(entry, 0n);
    const items = [...itemIds].sort((left, right) => left - right);
    const spells = [...spellIds].sort((left, right) => left - right);
    const signature = `${items.join(",")}|${spells.join(",")}|${[...creatureIds].sort().join(",")}|${[...gameObjectIds].sort().join(",")}`;
    if (signature === this.#questMetadataPrefetchSignature) return;
    this.#questMetadataPrefetchSignature = signature;
    if (items.length === 0 && spells.length === 0) return;
    // Cache clients may also publish their own QUERY_CACHE_CHANGED edge. Use the normal shape
    // gate here so an item arriving through both HTTP and the world query path repaints once.
    const changed = (): void => this.#publishQuestLogChange();
    this.#context.prefetchQuestMetadata?.(items, spells, changed);
    // Focused hosts may omit the richer callback but still expose the standard spell metadata
    // loader through the shared SpellNames helper. The callback is only a repaint edge; it does not
    // change the synchronous getter contract.
    if (spells.length > 0 && !this.#context.prefetchQuestMetadata) ensureSpellNames(spells, changed);
  }

  #publishQuestLogChange(force = false): void {
    const pump = this.#pump;
    if (!pump) return;
    this.#prefetchQuestMetadata();
    const next = this.#questShapeSignature();
    if (!force && next === this.#questLogSignature) return;
    this.#questLogSignature = next;
    pump.fire(FRAMEXML_SEAM_EVENTS.questLogUpdate);
  }

  #publishQuestUnitChange(): void {
    const pump = this.#pump;
    if (!pump) return;
    // A newly accepted quest may already have its quest template cached, so no
    // QUEST_LOG_CHANGED/query-response edge is guaranteed to follow the player field update.
    // Prime its target metadata here as well; the resulting cache edge repaints stock QuestLog.
    this.#prefetchQuestMetadata();
    const next = this.#questShapeSignature();
    if (next === this.#unitQuestLogSignature) return;
    this.#unitQuestLogSignature = next;
    pump.fire(FRAMEXML_SEAM_EVENTS.unitQuestLogChanged, "player");
  }

  #publishQuestProgress(event: { questId: number; entry: number; count: number; required: number }): void {
    const pump = this.#pump;
    if (!pump) return;
    const signature = [event.questId, event.entry, event.count, event.required].join(":");
    if (signature === this.#questProgressSignature) return;
    this.#questProgressSignature = signature;
    const index = this.#questIndexForId(event.questId);
    if (index !== undefined) pump.fire(FRAMEXML_SEAM_EVENTS.questWatchUpdate, index);
  }

  questLogEntryCount(): readonly [number, number] {
    return this.questLog.counts();
  }

  questLogTitle(index: number): FrameXmlQuestLogTitle {
    return this.questLog.title(index, (entry) => (entry.state & QUEST_STATE_FAIL) !== 0 ? -1
      : (entry.state & QUEST_STATE_COMPLETE) !== 0 ? 1 : undefined);
  }

  selectQuestLogEntry(index: number): void {
    if (index === 0) {
      this.#questSelectionId = 0;
      return;
    }
    // 3.13 (L6): Wow.exe 0x5dffa0 leaves the selection as it was for a header row (only a row past the
    // list clears it), so QuestLog_SetSelection on a header keeps GetQuestLogSelection and the stock
    // QuestLog_Update does not re-select — and re-expand — after CollapseQuestHeader.
    if (this.questLog.rowAt(index)?.header) return;
    const entry = this.#questAt(index);
    this.#questSelectionId = entry ? entry.questId : 0;
    if (entry) {
      const world = this.#context.world();
      if (world && world.questTemplates instanceof Map && !world.questTemplates.has(entry.questId)
        && typeof world.queryQuest === "function") {
        world.queryQuest(entry.questId);
      }
    }
  }

  questLogSelection(): number {
    return this.#questSelectionIndex();
  }

  questLogQuestText(index?: number): readonly [string, string] | undefined {
    const template = this.#questTemplate(this.#questAt(index));
    // 3.53: both strings through the quest text parser, as Wow.exe's GetQuestLogQuestText (0x005e0340).
    return template ? [this.#questText(template.details), this.#questText(template.objectivesText)] : undefined;
  }

  questLogLeaderBoardCount(index?: number): number {
    return this.#questObjectives(index)?.length ?? 0;
  }

  questLogLeaderBoard(objectiveIndex: number, questIndex?: number): FrameXmlQuestLogLeaderBoard | undefined {
    if (!Number.isInteger(objectiveIndex) || objectiveIndex < 1) return undefined;
    return this.#questObjectives(questIndex)?.[objectiveIndex - 1];
  }

  #questReward(index: number | undefined): QuestTemplate | undefined {
    return this.#questTemplate(this.#questAt(index));
  }

  #questItemUsable(item: ReturnType<WorldClient["itemTemplate"]>): boolean | undefined {
    if (!item) return undefined;
    const player = this.#self();
    if (!player) return undefined;
    const level = unitField.level(player);
    if (item.requiredLevel > 0 && (level === undefined || level < item.requiredLevel)) return false;
    const classId = unitField.classId(player);
    if (item.allowableClass !== 0 && (classId === undefined
      || (item.allowableClass & (1 << Math.max(0, classId - 1))) === 0)) return false;
    const raceId = unitField.race(player);
    if (item.allowableRace !== 0 && (raceId === undefined
      || (item.allowableRace & (1 << Math.max(0, raceId - 1))) === 0)) return false;
    // Skill/spell/reputation requirements are authoritative in ItemTemplate but their player-side
    // progress is not part of this world snapshot. Nil is honest here; false would claim the item
    // is unusable when the missing skill may in fact be present.
    if (item.requiredSkill > 0 || item.requiredSkillRank > 0 || item.requiredSpell > 0
      || item.requiredReputationFaction > 0) return undefined;
    return true;
  }

  #questItemInfo(item: { itemId: number; count: number } | undefined): FrameXmlQuestItemInfo | undefined {
    if (!item || !Number.isInteger(item.itemId) || item.itemId <= 0
      || !Number.isInteger(item.count) || item.count <= 0) return undefined;
    const world = this.#context.world();
    const template = this.#itemTemplate(world, item.itemId);
    const metadata = this.#context.itemInfo?.(item.itemId);
    // The stock row needs both its display name and icon. Do not hand Lua a partially resolved
    // item when the world template has supplied a name but the item metadata/icon cache has not
    // arrived yet: that would make QuestInfo paint a permanent blank icon and stop prefetch.
    const name = metadata?.name ?? template?.name;
    const texture = metadata?.texture ?? this.#itemTexture(item.itemId);
    if (typeof name !== "string" || name.length === 0 || typeof texture !== "string" || texture.length === 0) {
      return undefined;
    }
    const quality = metadata?.quality ?? template?.quality;
    const usable = metadata?.isUsable ?? this.#questItemUsable(template);
    return [name, texture, item.count, quality, usable];
  }

  questLogRewardCount(index?: number): number {
    return this.#questReward(index)?.rewardItems?.length ?? 0;
  }

  questLogChoiceCount(index?: number): number {
    return this.#questReward(index)?.rewardChoiceItems?.length ?? 0;
  }

  questLogRewardInfo(itemIndex: number, questIndex?: number): FrameXmlQuestItemInfo | undefined {
    if (!Number.isInteger(itemIndex) || itemIndex < 1) return undefined;
    return this.#questItemInfo(this.#questReward(questIndex)?.rewardItems?.[itemIndex - 1]);
  }

  questLogChoiceInfo(itemIndex: number, questIndex?: number): FrameXmlQuestItemInfo | undefined {
    if (!Number.isInteger(itemIndex) || itemIndex < 1) return undefined;
    return this.#questItemInfo(this.#questReward(questIndex)?.rewardChoiceItems?.[itemIndex - 1]);
  }

  /** GetQuestLogItemLink's reward and choice rows, the selected quest's (QuestInfo.xml, QuestLogFrame.xml). */
  questLogItemLink(type: unknown, itemIndex: number): string | undefined {
    if (!Number.isInteger(itemIndex) || itemIndex < 1) return undefined;
    const quest = this.#questReward(undefined);
    const rows = type === "reward" ? quest?.rewardItems : type === "choice" ? quest?.rewardChoiceItems : undefined;
    const item = rows?.[itemIndex - 1];
    return item ? this.#merchantTemplateLink(item.itemId) : undefined;
  }

  questLogRewardSpell(index?: number): FrameXmlQuestRewardSpell | undefined {
    const template = this.#questReward(index);
    const spellId = template?.rewardDisplaySpell ?? 0;
    if (!Number.isInteger(spellId) || spellId <= 0) return undefined;
    const metadata = this.#context.spell(spellId);
    if (!metadata) return undefined;
    const world = this.#context.world();
    const isSpellLearned = Array.isArray(world?.knownSpells)
      ? world.knownSpells.some((known) => known.id === spellId)
      : undefined;
    // SpellMetadata does not carry a profession/trade-skill classification. Keep that field nil
    // instead of presenting a false classification to QuestInfo_ShowRewards.
    return [metadata.iconPath, metadata.name, undefined, isSpellLearned];
  }

  questLogRewardMoney(index?: number): number {
    const value = this.#questReward(index)?.rewardMoney;
    return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
  }

  questLogRewardHonor(index?: number): number {
    const value = this.#questReward(index)?.rewardHonor;
    return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
  }

  questLogRewardArenaPoints(): number {
    // Arena points are not part of QuestTemplate's query payload in this client.
    return 0;
  }

  questLogRewardTalents(index?: number): number {
    const value = this.#questReward(index)?.rewardTalents;
    return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
  }

  questLogRewardXP(): number {
    // The server query has no XP reward field; the client does not have a level-formula cache here.
    return 0;
  }

  questLogRewardTitle(): string | undefined {
    // QuestTemplate retains only rewardTitleId. Title strings are not available in this client.
    return undefined;
  }

  questLogRequiredMoney(index?: number): number {
    const template = this.#questReward(index);
    const value = template?.requiredMoney ?? (typeof template?.rewardMoney === "number"
      ? splitQuestMoney(template.rewardMoney).required : 0);
    return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
  }

  questLogTimeLeft(index?: number): number | undefined {
    const entry = this.#questAt(index);
    if (!entry || !Number.isFinite(entry.timer) || entry.timer <= 0) return undefined;
    const world = this.#context.world();
    const now = world?.currentServerTime(this.#context.monotonic());
    return now === undefined ? undefined : Math.max(0, entry.timer - now);
  }

  questLogCompletionText(index?: number): string | undefined {
    const template = this.#questTemplate(this.#questAt(index));
    return template?.completedText;
  }

  questLogGroupNum(index?: number): number {
    return this.#questTemplate(this.#questAt(index))?.suggestedPlayers ?? 0;
  }

  questLogCurrentFailed(): boolean {
    return ((this.#questAt(undefined)?.state ?? 0) & QUEST_STATE_FAIL) !== 0;
  }

  questMapUpdateAllQuests(): number {
    return this.#currentMapQuestIds().length;
  }

  questPoiQuestIdByVisibleIndex(index: number): number | undefined {
    if (!Number.isInteger(index) || index < 1) return undefined;
    return this.#currentMapQuestIds()[index - 1];
  }

  questNumWatches(): number {
    return this.#questRows().filter((entry) => !this.#unwatchedQuestIds.has(entry.questId)).length;
  }

  questIndexForWatch(index: number): number | undefined {
    if (!Number.isInteger(index) || index < 1) return undefined;
    let watched = 0;
    const rows = this.#questRows();
    for (let row = 0; row < rows.length; row++) {
      const entry = rows[row];
      if (!entry || this.#unwatchedQuestIds.has(entry.questId)) continue;
      if (++watched === index) return this.#questIndexForId(entry.questId);
    }
    return undefined;
  }

  questIsWatched(index: number): boolean {
    const entry = this.#questAt(index);
    return entry !== undefined && !this.#unwatchedQuestIds.has(entry.questId);
  }

  addQuestWatch(index: number, _time?: number): void {
    const entry = this.#questAt(index);
    if (!entry || !this.#unwatchedQuestIds.delete(entry.questId)) return;
    this.#pump?.fire(FRAMEXML_SEAM_EVENTS.questWatchUpdate, index);
  }

  removeQuestWatch(index: number): void {
    const entry = this.#questAt(index);
    if (!entry || this.#unwatchedQuestIds.has(entry.questId)) return;
    this.#unwatchedQuestIds.add(entry.questId);
    this.#pump?.fire(FRAMEXML_SEAM_EVENTS.questWatchUpdate, index);
  }

  // ---- reputation ------------------------------------------------------

  #allFactionRows(): readonly FrameXmlFactionRow[] {
    const world = this.#context.world();
    const rows = world && this.#context.reputation?.(world);
    return Array.isArray(rows) ? rows.filter(isResolvedFactionRow) : [];
  }

  #visibleFactionRows(): readonly FrameXmlFactionRow[] {
    const visible: FrameXmlFactionRow[] = [];
    let collapsed = false;
    for (const row of this.#allFactionRows()) {
      if (row.isHeader) {
        collapsed = this.#collapsedFactionIds.has(row.listId);
        visible.push(row);
      } else if (!row.isChild || !collapsed) {
        visible.push(row);
      }
    }
    return visible;
  }

  #factionAt(index: number): FrameXmlFactionRow | undefined {
    return Number.isInteger(index) && index >= 1
      ? this.#visibleFactionRows()[index - 1]
      : undefined;
  }

  #factionIndex(listId: number | undefined): number {
    if (listId === undefined) return 0;
    const index = this.#visibleFactionRows().findIndex((row) => row.listId === listId);
    return index < 0 ? 0 : index + 1;
  }

  // 5.19: the flags are the world's own copy (WorldClient.setFactionAtWar/setFactionInactive flip
  // it as they send, like Wow.exe 0x005d0a10/0x005d1c10); the seam keeps no overrides of its own.
  #factionAtWar(row: FrameXmlFactionRow): boolean {
    return row.atWarWith === true;
  }

  #factionInactive(row: FrameXmlFactionRow): boolean {
    return row.isInactive === true;
  }

  /** The player's PLAYER_FIELD_WATCHED_FACTION_INDEX (WorldClient.watchedFactionListId). */
  #watchedFactionId(): number | undefined {
    return this.#context.world()?.watchedFactionListId;
  }

  #reputationShapeSignature(): string {
    return JSON.stringify([
      this.#visibleFactionRows().map((row) => [
        row.listId, row.name, row.description, row.standingId,
        row.barMin, row.barMax, row.barValue, row.canToggleAtWar,
        row.isHeader, row.isChild, row.hasRep,
        this.#factionAtWar(row), this.#factionInactive(row),
      ]),
      [...this.#collapsedFactionIds].sort((left, right) => left - right),
      this.#selectedFactionId === undefined ? "none" : this.#selectedFactionId,
      this.#watchedFactionId() ?? "none",
    ]);
  }

  #publishReputationChanged(force = false): void {
    const next = this.#reputationShapeSignature();
    if (!force && next === this.#reputationSignature) return;
    this.#reputationSignature = next;
    if (this.#allFactionRows().length > 0) {
      this.#pump?.fire(FRAMEXML_SEAM_EVENTS.reputationChanged);
    }
  }

  factionCount(): number {
    return this.#visibleFactionRows().length;
  }

  #factionInfoRow(row: FrameXmlFactionRow): FrameXmlFactionInfo {
    return [
      row.name,
      row.description,
      row.standingId,
      row.barMin,
      row.barMax,
      row.barValue,
      this.#factionAtWar(row),
      row.canToggleAtWar,
      row.isHeader,
      row.isHeader && this.#collapsedFactionIds.has(row.listId),
      row.hasRep,
      this.#watchedFactionId() === row.listId,
      row.isChild,
    ];
  }

  factionInfo(index: number): FrameXmlFactionInfo | undefined {
    const row = this.#factionAt(index);
    return row ? this.#factionInfoRow(row) : undefined;
  }

  factionInfoById(factionId: unknown): FrameXmlFactionInfo | undefined {
    const rows = this.#allFactionRows();
    return frameXmlFactionInfoById(
      factionId, this.#context.reputationCatalog?.(), rows,
      (index) => {
        const row = rows[index - 1];
        return row ? this.#factionInfoRow(row) : undefined;
      },
    );
  }

  selectedFaction(): number {
    return this.#factionIndex(this.#selectedFactionId);
  }

  setSelectedFaction(index: number): void {
    const next = index === 0 ? undefined : this.#factionAt(index)?.listId;
    if (next === this.#selectedFactionId) return;
    this.#selectedFactionId = next;
    this.#publishReputationChanged();
  }

  watchedFactionInfo(): FrameXmlWatchedFactionInfo | undefined {
    const watched = this.#watchedFactionId();
    const row = watched === undefined ? undefined : this.#allFactionRows().find((candidate) => candidate.listId === watched);
    return row ? [row.name, row.standingId, row.barMin, row.barMax, row.barValue] : undefined;
  }

  /**
   * Wow.exe 0x005d1420 → 0x005d0ba0: a row's list id, or none for 0, a header or an index past the
   * list, goes to the server; the answer is the player field's update, nothing changes here.
   */
  setWatchedFactionIndex(index: number): void {
    const row = this.#factionAt(index);
    this.#context.world()?.setWatchedFaction(row && !row.isHeader ? row.listId : undefined);
  }

  expandFactionHeader(index: number): void {
    const row = this.#factionAt(index);
    if (!row?.isHeader || !this.#collapsedFactionIds.delete(row.listId)) return;
    this.#publishReputationChanged();
  }

  collapseFactionHeader(index: number): void {
    const row = this.#factionAt(index);
    if (!row?.isHeader || this.#collapsedFactionIds.has(row.listId)) return;
    this.#collapsedFactionIds.add(row.listId);
    this.#publishReputationChanged();
  }

  isFactionInactive(index: number): boolean {
    const row = this.#factionAt(index);
    return row !== undefined && this.#factionInactive(row);
  }

  /** Wow.exe 0x005d1e50/0x005d1ee0 → 0x005d1c10: sent for any row, whatever its current state. */
  setFactionInactive(index: number): void {
    const row = this.#factionAt(index);
    if (!row || row.isHeader) return;
    this.#context.world()?.setFactionInactive(row.listId, true);
    this.#publishReputationChanged();
  }

  setFactionActive(index: number): void {
    const row = this.#factionAt(index);
    if (!row || row.isHeader) return;
    this.#context.world()?.setFactionInactive(row.listId, false);
    this.#publishReputationChanged();
  }

  /**
   * Wow.exe 0x005d1390 → 0x005d0a10 (rules on WorldClient.setFactionAtWar). The original does not
   * test canToggleAtWar here — the stock frame does before calling; peace in combat is refused
   * with ERR_NOT_IN_COMBAT (game message 0x1c2, a UI error line).
   */
  factionToggleAtWar(index: number): void {
    const row = this.#factionAt(index);
    const world = this.#context.world();
    if (!row || row.isHeader || !world) return;
    // The -3000 peace test is on base + wire standing (0x005d05b0), as the row itself shows.
    const base = frameXmlReputationBase(world, this.#context.reputationCatalog?.(), row.listId);
    if (world.setFactionAtWar(row.listId, !this.#factionAtWar(row), base) === "combat") {
      this.#pump?.fire("UI_ERROR_MESSAGE", globalString("ERR_NOT_IN_COMBAT") ?? "");
    }
    this.#publishReputationChanged();
  }

  accountExpansionLevel(): number {
    return 2;
  }

  isXpUserDisabled(): boolean {
    return false;
  }

  #rawField(object: WorldObjectState, name: string, index = 0): number | undefined {
    const field = (UPDATE_FIELDS as unknown as Record<string, { offset: number; size?: number }>)[name];
    if (!field || !Number.isInteger(index) || index < 0 || index >= (field.size ?? 1)) return undefined;
    const value = object.fields.get(field.offset + index);
    return value === undefined ? undefined : value;
  }

  /** Adjacent generated fields such as UNIT_FIELD_STAT0..4 are declared one word each. */
  #fieldAtOffset(object: WorldObjectState, name: string, index: number): number | undefined {
    const field = (UPDATE_FIELDS as unknown as Record<string, { offset: number }>)[name];
    if (!field || !Number.isInteger(index) || index < 0) return undefined;
    const value = object.fields.get(field.offset + index);
    return value === undefined ? undefined : value;
  }

  #fieldNumber(object: WorldObjectState, name: Parameters<typeof readField>[1]): number | undefined {
    const value = readField(object, name);
    return typeof value === "number" && Number.isFinite(value) ? value : undefined;
  }

  #signed(value: number | undefined): number {
    return value === undefined ? 0 : value | 0;
  }

  /** UpdateFields marks this array INT, but the 3.3.5 server stores its multiplier as a float. */
  #floatWord(value: number | undefined): number | undefined {
    if (value === undefined) return undefined;
    const bytes = new ArrayBuffer(4);
    const view = new DataView(bytes);
    view.setUint32(0, value >>> 0, true);
    const decoded = view.getFloat32(0, true);
    return Number.isFinite(decoded) ? decoded : undefined;
  }

  #unitObject(unit: string): WorldObjectState | undefined {
    return this.#unit(unit);
  }

  unitStat(unit: string, index: number): FrameXmlUnitStat {
    const object = this.#unitObject(unit);
    // The C API is one-based even though the generated fields are STAT0..STAT4.
    const i = Number.isInteger(index) ? index - 1 : -1;
    if (!object || i < 0 || i >= 5) return [0, 0, 0, 0];
    const effective = this.#signed(this.#fieldAtOffset(object, "UNIT_FIELD_STAT0", i));
    const positive = this.#signed(this.#fieldAtOffset(object, "UNIT_FIELD_POSSTAT0", i));
    const negative = this.#signed(this.#fieldAtOffset(object, "UNIT_FIELD_NEGSTAT0", i));
    // StatSystem.cpp publishes the total; stock PaperDoll subtracts buffs from the first
    // return for its tooltip. Adding the buffs again inflates the visible stat.
    return [effective, effective, positive, negative];
  }

  unitResistance(unit: string, index: number): FrameXmlUnitStat {
    const object = this.#unitObject(unit);
    const i = Number.isInteger(index) ? index : -1;
    if (!object || i < 0 || i >= 7) return [0, 0, 0, 0];
    const effective = this.#signed(this.#rawField(object, "UNIT_FIELD_RESISTANCES", i));
    const positive = this.#signed(this.#rawField(object, "UNIT_FIELD_RESISTANCEBUFFMODSPOSITIVE", i));
    const negative = this.#signed(this.#rawField(object, "UNIT_FIELD_RESISTANCEBUFFMODSNEGATIVE", i));
    return [effective - positive - negative, effective, positive, negative];
  }

  unitArmor(unit: string): FrameXmlUnitArmor {
    const [base, effective, positive, negative] = this.unitResistance(unit, 0);
    return [base, effective, base, positive, negative];
  }

  #attackPowerTuple(object: WorldObjectState | undefined, baseName: string, _modsName: string): FrameXmlUnitAttackPower {
    if (!object) return [0, 0, 0];
    // The signed TWO_SHORT halves, each scaled by the multiplier word and rounded as Wow.exe
    // 0x00610b60 / 0x00610ca0 answer them (CharacterStatFields.attackPower, shared with the native sheet).
    const power = characterAttackPower(object, baseName === "UNIT_FIELD_RANGED_ATTACK_POWER");
    return [power.base, power.positive, power.negative];
  }

  unitAttackPower(unit: string): FrameXmlUnitAttackPower {
    return this.#attackPowerTuple(this.#unitObject(unit), "UNIT_FIELD_ATTACK_POWER", "UNIT_FIELD_ATTACK_POWER_MODS");
  }

  unitRangedAttackPower(unit: string): FrameXmlUnitAttackPower {
    return this.#attackPowerTuple(this.#unitObject(unit), "UNIT_FIELD_RANGED_ATTACK_POWER", "UNIT_FIELD_RANGED_ATTACK_POWER_MODS");
  }

  attackPowerForStat(_statIndex: number, _statValue: number): number {
    // The client sends total AP and stat fields, but not the class-specific contribution formula.
    // A neutral zero keeps PaperDollFrame's explanatory tooltip numeric without inventing one.
    return 0;
  }

  /**
   * 3.23C (FrameXmlRegenStats.ts): the unit Wow.exe 0x60e130/0x612980/0x612a00 measure — the active
   * player or a unit with a pet number — by its own class, level and stats; any other unit none.
   */
  #regenUnit(unit: string): FrameXmlRegenUnit | undefined {
    const object = this.#unitObject(unit);
    const selfGuid = this.#context.world()?.state.selfGuid;
    if (!object || (object.guid !== selfGuid && (readField(object, "UNIT_FIELD_PETNUMBER") ?? 0) === 0)) return undefined;
    const stat = (index: number): number => this.#signed(this.#fieldAtOffset(object, "UNIT_FIELD_STAT0", index));
    return { classId: unitField.classId(object) ?? 0, level: unitField.level(object) ?? 0,
      agility: stat(1), intellect: stat(3), spirit: stat(4) };
  }

  critChanceFromAgility(unit: string): number {
    return frameXmlCritChanceFromAgility(this.#context.characterRegen?.(), this.#regenUnit(unit));
  }

  /**
   * 4.03 (13.10): Wow.exe 0x0060e1b0 → 0x0071bb70 (world/StatTooltipValues.ts) — the active player or a pet (the pet
   * paper doll asks "pet"), the class ratio times the intellect plus the base, 0 for a zero ratio or any other unit.
   */
  spellCritChanceFromIntellect(unit: string): number | undefined {
    return spellCritFromIntellectOf(this.#unitObject(unit), this.#context.world()?.state.selfGuid, this.#context.characterStats?.());
  }

  /** 4.03 (13.10): Wow.exe 0x00612870 — UNIT_FIELD_MAXHEALTHMODIFIER + 1 for the player or a pet, else 0. */
  unitMaxHealthModifier(unit = "player"): number {
    return maxHealthModifierOf(this.#unitObject(unit), this.#context.world()?.state.selfGuid);
  }

  unitHealthRegenRateFromSpirit(unit: string): number {
    return frameXmlHealthRegenFromSpirit(this.#context.characterRegen?.(), this.#regenUnit(unit));
  }

  unitManaRegenRateFromSpirit(unit: string): number {
    const regenUnit = this.#regenUnit(unit);
    return regenUnit ? frameXmlManaRegenFromSpirit(this.#context.characterRegen?.(), regenUnit) : 0;
  }

  combatRating(index: number): number {
    const object = this.#self();
    // FrameXML's CR_* constants are one-based; the core's array is zero-based.
    return object ? this.#rawField(object, "PLAYER_FIELD_COMBAT_RATING_1", index - 1) ?? 0 : 0;
  }

  combatRatingBonus(index: number): number {
    const object = this.#self();
    return object ? characterCombatRatingBonus(this.#context.characterStats?.(), unitField.classId(object) ?? 0,
      unitField.level(object) ?? 0, index, this.combatRating(index)) ?? 0 : 0;
  }

  /** 3.23B, Wow.exe 0x60e4e0: CR_ARMOR_PENETRATION's rating bonus (0x6de410), at most 100. */
  armorPenetration(): number {
    return Math.min(this.combatRatingBonus(25), 100);
  }

  critChance(): number {
    return this.#playerStatNumber("PLAYER_CRIT_PERCENTAGE");
  }

  expertise(): readonly [number, number] {
    return [this.#playerStatNumber("PLAYER_EXPERTISE"), this.#playerStatNumber("PLAYER_OFFHAND_EXPERTISE")];
  }

  expertisePercent(): readonly [number, number] {
    // Player.cpp::GetExpertiseDodgeOrParryReduction uses one quarter percent per point.
    const [main, off] = this.expertise();
    return [main / 4, off / 4];
  }

  #playerStatNumber(name: Parameters<typeof readField>[1]): number {
    const object = this.#self();
    return object ? this.#fieldNumber(object, name) ?? 0 : 0;
  }

  rangedCritChance(): number { return this.#playerStatNumber("PLAYER_RANGED_CRIT_PERCENTAGE"); }
  dodgeChance(): number { return this.#playerStatNumber("PLAYER_DODGE_PERCENTAGE"); }
  parryChance(): number { return this.#playerStatNumber("PLAYER_PARRY_PERCENTAGE"); }
  blockChance(): number { return this.#playerStatNumber("PLAYER_BLOCK_PERCENTAGE"); }
  shieldBlock(): number { return this.#playerStatNumber("PLAYER_SHIELD_BLOCK"); }

  spellCritChance(school: number): number {
    const object = this.#self();
    return object ? this.#floatWord(this.#rawField(object, "PLAYER_SPELL_CRIT_PERCENTAGE1", school - 1)) ?? 0 : 0;
  }

  spellBonusDamage(school: number): number {
    const object = this.#self();
    return object ? this.#signed(this.#rawField(object, "PLAYER_FIELD_MOD_DAMAGE_DONE_POS", school - 1))
      + this.#signed(this.#rawField(object, "PLAYER_FIELD_MOD_DAMAGE_DONE_NEG", school - 1)) : 0;
  }

  spellBonusHealing(): number { return this.#playerStatNumber("PLAYER_FIELD_MOD_HEALING_DONE_POS"); }

  spellPenetration(): number {
    // Player::ApplySpellPenetrationBonus stores the negative resistance modifier.
    return -this.#signed(this.#playerStatNumber("PLAYER_FIELD_MOD_TARGET_RESISTANCE"));
  }

  manaRegen(): readonly [number, number] {
    // StatSystem.cpp writes mana per second into the first (POWER_MANA) float of each array.
    return [this.#playerStatNumber("UNIT_FIELD_POWER_REGEN_FLAT_MODIFIER"),
      this.#playerStatNumber("UNIT_FIELD_POWER_REGEN_INTERRUPTED_FLAT_MODIFIER")];
  }

  unitDefense(unit: string): readonly [number, number] {
    const object = this.#unitObject(unit);
    // SKILL_DEFENSE = 95 in the compatible core's SharedDefines.h.
    const skill = object ? readSkills(object).find((entry) => entry.skillId === 95) : undefined;
    return skill ? [skill.value, skill.temporaryBonus + skill.permanentBonus
      + (object === this.#self() ? Math.trunc(this.combatRatingBonus(2)) : 0)] : [0, 0];
  }

  dodgeBlockParryChanceFromDefense(): number {
    const object = this.#self();
    if (!object) return 0;
    const [base, bonus] = this.unitDefense("player");
    // Player::UpdateBlockPercentage uses 0.04% per defense point above the level's cap.
    return (base + bonus - (unitField.level(object) ?? 0) * 5) * 0.04;
  }

  unitAttackSpeed(unit: string): readonly [number, number | undefined] {
    const object = this.#unitObject(unit);
    if (!object) return [1, undefined];
    // UpdateFields stores attack times in milliseconds; UnitAttackSpeed exposes seconds. Keep an
    // absent off-hand speed nil: Lua treats numeric zero as truthy and PaperDoll divides by it.
    const mainMs = this.#fieldNumber(object, "UNIT_FIELD_BASEATTACKTIME");
    const offMs = this.#fieldNumber(object, "UNIT_FIELD_BASEATTACKTIME") === undefined
      ? undefined : this.#rawField(object, "UNIT_FIELD_BASEATTACKTIME", 1);
    const main = mainMs !== undefined && mainMs > 0 ? mainMs / 1000 : 1;
    const off = offMs !== undefined && offMs > 0 ? offMs / 1000 : undefined;
    return [main, off];
  }

  #damageModifiers(object: WorldObjectState | undefined): readonly [number, number, number] {
    if (!object) return [0, 0, 1];
    const positive = this.#signed(this.#rawField(object, "PLAYER_FIELD_MOD_DAMAGE_DONE_POS", 0));
    const negative = this.#signed(this.#rawField(object, "PLAYER_FIELD_MOD_DAMAGE_DONE_NEG", 0));
    const rawPercent = this.#rawField(object, "PLAYER_FIELD_MOD_DAMAGE_DONE_PCT", 0);
    // The generated metadata says INT, but the 3.3.5 server stores this particular array with
    // SetFloatValue and serializes the float word unchanged. Missing/invalid state is neutral.
    const percent = rawPercent === undefined ? 1 : this.#floatWord(rawPercent) ?? 1;
    return [positive, negative, percent > 0 ? percent : 1];
  }

  unitDamage(unit: string): FrameXmlUnitDamage {
    const object = this.#unitObject(unit);
    const modifiers = this.#damageModifiers(object);
    return [
      object ? this.#fieldNumber(object, "UNIT_FIELD_MINDAMAGE") ?? 0 : 0,
      object ? this.#fieldNumber(object, "UNIT_FIELD_MAXDAMAGE") ?? 0 : 0,
      object ? this.#fieldNumber(object, "UNIT_FIELD_MINOFFHANDDAMAGE") ?? 0 : 0,
      object ? this.#fieldNumber(object, "UNIT_FIELD_MAXOFFHANDDAMAGE") ?? 0 : 0,
      ...modifiers,
    ];
  }

  unitRangedDamage(unit: string): FrameXmlUnitRangedDamage {
    const object = this.#unitObject(unit);
    const modifiers = this.#damageModifiers(object);
    const speed = object ? this.#rawField(object, "UNIT_FIELD_RANGEDATTACKTIME") : undefined;
    return [
      speed !== undefined && speed > 0 ? speed / 1000 : 1,
      object ? this.#fieldNumber(object, "UNIT_FIELD_MINRANGEDDAMAGE") ?? 0 : 0,
      object ? this.#fieldNumber(object, "UNIT_FIELD_MAXRANGEDDAMAGE") ?? 0 : 0,
      modifiers[0], modifiers[1], modifiers[2],
    ];
  }

  #paperDollSignature(kind: "inventory" | "stats" | "resistance" | "attackPower" | "rangedAttackPower" | "attackSpeed" | "damage" | "rangedDamage" | "damageModifier"): string | undefined {
    const object = this.#self();
    if (!object) return undefined;
    if (kind === "inventory") {
      const world = this.#context.world();
      const inventory = world ? playerInventory(world.state) : undefined;
      if (!inventory) return undefined;
      // The AmmoSlot as slot 0's readers draw it (`#ammoEntry`): a new PLAYER_AMMO_ID, an arrow spent,
      // sold or banked, and the entry's icon arriving each repaint it through this row's edge.
      const ammo = this.#ammoEntry("player");
      const ammoSignature = ammo === undefined ? ""
        : `${ammo}:${this.#carriedCount(inventory, ammo, false)}:${this.#itemTexture(ammo) ?? ""}`;
      return [...inventory.equipment, ...inventory.bags.map((bag) => ({
        index: bag.bagSlot,
        item: bag.bag,
        guid: bag.guid,
        bag: INVENTORY_SLOT_BAG_0,
        slot: bag.bagSlot,
      }))].map((slot) => [
        slot.guid, entryOf(slot.item), stackCount(slot),
        slot.item ? this.#itemTexture(entryOf(slot.item)) ?? "" : "",
        slot.item ? readField(slot.item, "ITEM_FIELD_DURABILITY") ?? "" : "",
        slot.item ? readField(slot.item, "ITEM_FIELD_MAXDURABILITY") ?? "" : "",
      ].join(":")).join("|") + `|ammo:${ammoSignature}`;
    }
    if (kind === "stats") {
      // Crit, rating, spellpower, avoidance and regeneration can change without a primary stat.
      // UNIT_STATS is handled by the stock PaperDoll for every displayed category.
      return [
        ...Array.from({ length: 5 }, (_, index) => this.unitStat("player", index + 1).join(":")),
        ...Array.from({ length: 25 }, (_, index) => this.combatRating(index + 1)),
        this.critChance(), this.rangedCritChance(), ...this.expertise(),
        ...Array.from({ length: 7 }, (_, index) => this.spellCritChance(index + 1)),
        ...Array.from({ length: 7 }, (_, index) => this.spellBonusDamage(index + 1)),
        this.spellBonusHealing(), this.spellPenetration(), ...this.manaRegen(),
        this.dodgeChance(), this.parryChance(), this.blockChance(), this.shieldBlock(),
        ...this.unitDefense("player"), unitField.level(object),
      ].join("|");
    }
    if (kind === "resistance") {
      return Array.from({ length: 7 }, (_, index) => this.unitResistance("player", index).join(":")).join("|");
    }
    if (kind === "attackPower") {
      return this.unitAttackPower("player").join(":");
    }
    if (kind === "rangedAttackPower") {
      return this.unitRangedAttackPower("player").join(":");
    }
    if (kind === "attackSpeed") {
      return this.unitAttackSpeed("player").join(":");
    }
    if (kind === "damage") {
      return this.unitDamage("player").join(":");
    }
    if (kind === "rangedDamage") {
      return this.unitRangedDamage("player").join(":");
    }
    return this.#damageModifiers(object).join(":");
  }

  #reconcilePaperDoll(force = false): void {
    const pump = this.#pump;
    if (!pump) return;
    // UNIT_RESISTANCES ahead of UNIT_STATS: of the stats edges it is the one whose PaperDollFrame
    // handler does the most (see `statsDelivered` below).
    const rows: readonly ["inventory" | "stats" | "resistance" | "attackPower" | "rangedAttackPower" | "attackSpeed" | "damage" | "rangedDamage" | "damageModifier", string, string][] = [
      ["inventory", "#inventorySignature", FRAMEXML_SEAM_EVENTS.inventoryChanged],
      ["resistance", "#resistanceSignature", FRAMEXML_SEAM_EVENTS.resistances],
      ["stats", "#statsSignature", FRAMEXML_SEAM_EVENTS.stats],
      ["attackPower", "#attackPowerSignature", FRAMEXML_SEAM_EVENTS.attackPower],
      ["rangedAttackPower", "#rangedAttackPowerSignature", FRAMEXML_SEAM_EVENTS.rangedAttackPower],
      ["attackSpeed", "#attackSpeedSignature", FRAMEXML_SEAM_EVENTS.attackSpeed],
      ["damage", "#damageSignature", FRAMEXML_SEAM_EVENTS.damage],
      ["rangedDamage", "#rangedDamageSignature", FRAMEXML_SEAM_EVENTS.rangedDamage],
      ["damageModifier", "#damageModifierSignature", FRAMEXML_SEAM_EVENTS.damageDoneMods],
    ];
    // An equip moves five or six of these rows in one poll, and PaperDollFrame answered each with
    // PaperDollFrame_UpdateStats — every stat row read and rewritten again, 1.4-2.3 ms apiece in
    // fengari over the stock corpus (Node 22, CharacterFrame open). The first stats edge of the poll
    // reaches it; the rest go to every other listener (PetPaperDollFrame, add-ons) and not to it.
    let statsDelivered = false;
    for (const [kind, _field, event] of rows) {
      const next = this.#paperDollSignature(kind);
      if (next === undefined) continue;
      const previous = kind === "inventory" ? this.#inventorySignature
            : kind === "stats" ? this.#statsSignature
              : kind === "resistance" ? this.#resistanceSignature
                : kind === "attackPower" ? this.#attackPowerSignature
                  : kind === "rangedAttackPower" ? this.#rangedAttackPowerSignature
                    : kind === "attackSpeed" ? this.#attackSpeedSignature
                      : kind === "damage" ? this.#damageSignature
                        : kind === "rangedDamage" ? this.#rangedDamageSignature
                          : this.#damageModifierSignature;
      if (!force && next === previous) continue;
      if (kind === "inventory") this.#inventorySignature = next;
      else if (kind === "stats") this.#statsSignature = next;
      else if (kind === "resistance") this.#resistanceSignature = next;
      else if (kind === "attackPower") this.#attackPowerSignature = next;
      else if (kind === "rangedAttackPower") this.#rangedAttackPowerSignature = next;
      else if (kind === "attackSpeed") this.#attackSpeedSignature = next;
      else if (kind === "damage") this.#damageSignature = next;
      else if (kind === "rangedDamage") this.#rangedDamageSignature = next;
      else this.#damageModifierSignature = next;
      if (!PAPER_DOLL_STATS_EVENTS.has(event)) {
        pump.fire(event, "player");
      } else if (statsDelivered) {
        withEventOwnersExcluded(event, PAPER_DOLL_FRAME, () => pump.fire(event, "player"));
      } else {
        statsDelivered = true;
        pump.fire(event, "player");
      }
    }
  }

  /**
   * `#reconcilePaperDoll`'s inventory row alone, for an edge that should not wait for the poll
   * (PLAYER_AMMO_ID); it leaves the signature the poll compares, so one change fires once.
   */
  #reconcilePaperDollInventory(): void {
    const pump = this.#pump;
    if (!pump) return;
    const next = this.#paperDollSignature("inventory");
    if (next === undefined || next === this.#inventorySignature) return;
    this.#inventorySignature = next;
    pump.fire(FRAMEXML_SEAM_EVENTS.inventoryChanged, "player");
  }

  // ---- the world, read the way `ui/ActionBar.ts` reads it ----------------

  #self(): WorldObjectState | undefined {
    const world = this.#context.world();
    const guid = world?.state.selfGuid;
    const objects = world?.state.objects;
    return world && guid !== undefined && typeof objects?.get === "function"
      ? objects.get(guid) : undefined;
  }

  /** 3.50: the player's UNIT_FIELD_BYTES_2 byte 1 (the PvP flags), 0 while the player is not in sight. */
  #selfPvpFlags(): number {
    const self = this.#self();
    return self ? unitField.pvpFlags(self) ?? 0 : 0;
  }

  /** Resolve only the four classic party slots; raid roster aliases are intentionally absent. */
  #partySlot(unit: string): number | undefined {
    const match = /^party([1-4])$/.exec(unit);
    if (!match) return undefined;
    const world = this.#context.world();
    const group = world?.group;
    const index = Number(match[1]) - 1;
    return group && (group.groupType & GROUPTYPE_RAID) === 0 && group.members[index] !== undefined
      ? index + 1
      : undefined;
  }

  #partyMember(unit: string): GroupMember | undefined {
    const slot = this.#partySlot(unit);
    if (slot === undefined) return this.#raidMember(unit);
    return this.#context.world()?.group?.members[slot - 1];
  }

  /**
   * 3.24: `raidN` as a unit, as Wow.exe answers it for the raid pullouts' rows (Blizzard_RaidUI.lua:897-1018:
   * UnitName, UnitHealth, UnitPower, UnitIsConnected over `"raid"..id`): the listed member, with the stats
   * SMSG_PARTY_MEMBER_STATS carries for every raid member, and its object while in view. The player's own row is
   * `#unit`'s (`#raidSelf`). Its UNIT_* edges are `#publishPartyStats`'.
   */
  #raidMember(unit: string): GroupMember | undefined {
    const raid = /^raid([1-9]\d?)$/.exec(unit);
    if (!raid) return undefined;
    const world = this.#context.world();
    const group = world?.group;
    if (!group || (group.groupType & GROUPTYPE_RAID) === 0) return undefined;
    const index = Number(raid[1]);
    return index === this.#raidSelfIndex(world) ? undefined : group.members[index - 1];
  }

  /** 3.24: the player's own `raidN` (the row after the listed members, `raidMemberCount`). */
  #raidSelf(unit: string): boolean {
    const raid = /^raid([1-9]\d?)$/.exec(unit);
    const world = this.#context.world();
    return !!raid && world?.group !== undefined && (world.group.groupType & GROUPTYPE_RAID) !== 0
      && Number(raid[1]) === this.#raidSelfIndex(world);
  }

  /** 3.24: the `raidN` naming a member, for its UNIT_* edges. */
  #raidUnitForGuid(guid: bigint): string | undefined {
    const group = this.#context.world()?.group;
    if (!group || (group.groupType & GROUPTYPE_RAID) === 0) return undefined;
    const index = group.members.findIndex((member) => member.guid === guid);
    return index < 0 ? undefined : `raid${index + 1}`;
  }

  #partyStats(unit: string): PartyMemberStats | undefined {
    const member = this.#partyMember(unit);
    return member === undefined ? undefined : this.#context.world()?.partyStats.get(member.guid);
  }

  #partyUnitForGuid(guid: bigint): string | undefined {
    const group = this.#context.world()?.group;
    if (!group || (group.groupType & GROUPTYPE_RAID) !== 0) return undefined;
    const index = group.members.slice(0, 4).findIndex((member) => member.guid === guid);
    return index < 0 ? undefined : `party${index + 1}`;
  }

  #partyPowerType(guid: bigint): number {
    const world = this.#context.world();
    const object = world?.state.objects.get(guid);
    return (object ? unitField.powerType(object) : undefined)
      ?? world?.partyStats.get(guid)?.powerType
      ?? 0;
  }

  #partyObject(unit: string): WorldObjectState | undefined {
    const member = this.#partyMember(unit);
    const world = this.#context.world();
    return world && member ? world.state.objects.get(member.guid) : undefined;
  }

  /** A primitive group shape keeps membership/order/status changes event-driven and allocation-light. */
  #partyShapeSignature(): string {
    const group = this.#context.world()?.group;
    if (!group || (group.groupType & GROUPTYPE_RAID) !== 0) return "";
    return [
      group.groupType,
      group.leaderGuid,
      ...group.members.slice(0, 4).map((member) => [
        member.guid, member.name, member.online, member.status, member.flags, member.roles,
      ].join("\u0001")),
    ].join("\u0002");
  }

  /** The selected object, without ever substituting the controlled player for a missing target. */
  #target(): WorldObjectState | undefined {
    const world = this.#context.world();
    const guid = world?.targetGuid;
    return world && guid !== undefined ? world.state.objects.get(guid) : undefined;
  }

  /** The selected target's target mirror, resolved only while both world objects are present. */
  #targetTarget(): WorldObjectState | undefined {
    const target = this.#target();
    const world = this.#context.world();
    const guid = target === undefined ? undefined : unitField.target(target);
    return world && guid !== undefined && guid !== 0n ? world.state.objects.get(guid) : undefined;
  }

  /** The interface-owned focus, resolved only while its object remains in world state. */
  #focus(): WorldObjectState | undefined {
    const world = this.#context.world();
    const guid = this.#context.focusGuid?.();
    return world && guid !== undefined && guid !== 0n ? world.state.objects.get(guid) : undefined;
  }

  /** The focus's target mirror, as `#targetTarget` reads the target's: both objects must be present. */
  #focusTarget(): WorldObjectState | undefined {
    const focus = this.#focus();
    const world = this.#context.world();
    const guid = focus === undefined ? undefined : unitField.target(focus);
    return world && guid !== undefined && guid !== 0n ? world.state.objects.get(guid) : undefined;
  }

  /** The pet GUID is authoritative only when both the pet bar and an in-range world object agree. */
  #pet(): WorldObjectState | undefined {
    const world = this.#context.world();
    const guid = world?.petSpells?.guid;
    return world && guid !== undefined && guid !== 0n ? world.state.objects.get(guid) : undefined;
  }

  #unit(unit: string): WorldObjectState | undefined {
    if (unit === "player") return this.#self();
    if (unit === "target") return this.#target();
    if (unit === "focus") return this.#focus();
    if (unit === "targettarget") return this.#targetTarget();
    // FocusFrame's target-of-target row (TargetFrame.xml:678 creates it for "focus-target").
    if (unit === "focus-target") return this.#focusTarget();
    if (unit === "pet") return this.#pet();
    if (unit === "mouseover") return this.#mouseover();
    // 11.02-F2: "vehicle" is the vehicle the character rides (Wow.exe 0x0060abf0); off one (or without the
    // vehicle tables) the guid-only answer below (#guidOnlyUnit) stays.
    if (unit === "vehicle") {
      const guid = this.vehicle.vehicleUnitGuid();
      if (guid !== undefined) return this.#context.world()?.state.objects.get(guid);
    }
    if (unit.startsWith("arena")) return this.arena.object(unit);
    if (unit.startsWith("boss")) {
      const guid = this.encounters.bossGuid(frameXmlBossTokenIndex(unit) ?? 0);
      return guid === undefined ? undefined : this.#context.world()?.state.objects.get(guid);
    }
    if (this.#raidSelf(unit)) return this.#self(); // 3.24
    return this.#partyObject(unit);
  }

  /**
   * The settled unit under the world cursor (`HoverTarget`), only while the same object is still
   * in this seam's world. Every unit query — UnitExists, UnitName, UnitLevel, UnitHealth,
   * UnitIsUnit, UnitGUID… — resolves `"mouseover"` through here.
   */
  #mouseover(): WorldObjectState | undefined {
    const world = this.#context.world();
    const guid = settledHoveredUnitGuid(world);
    return world && guid !== undefined ? world.state.objects.get(guid) : undefined;
  }

  /**
   * GUID-only tokens: identities stock and add-on code key maps by even when the object is out of
   * range, and which the seam deliberately does not promote to full units (no event stream keeps
   * their frames fresh). `raidN` follows `raidMemberCount`: the listed members in wire order, then
   * the player, whom the server's group list never carries.
   */
  #guidOnlyUnit(unit: string): bigint | undefined {
    const world = this.#context.world();
    const group = world?.group;
    const partyPet = /^partypet([1-4])$/.exec(unit);
    if (partyPet) {
      const member = this.#partyMember(`party${partyPet[1]}`);
      const petGuid = member === undefined ? undefined : world?.partyStats.get(member.guid)?.petGuid;
      return petGuid !== undefined && petGuid !== 0n ? petGuid : undefined;
    }
    const raid = /^raid([1-9]\d?)$/.exec(unit);
    if (raid) {
      if (!group || (group.groupType & GROUPTYPE_RAID) === 0) return undefined;
      const index = Number(raid[1]);
      return index === this.#raidSelfIndex(world) ? world?.state.selfGuid : group.members[index - 1]?.guid;
    }
    // An arena opponent or pet out of sight keeps its GUID for the match (FrameXmlArena.ts).
    if (unit.startsWith("arena")) return this.arena.guid(unit);
    if (unit === "vehicle") {
      // A vehicle's spell bar replaces the pet bar and carries the vehicle's own GUID
      // (`VehicleSpellInitialize`); an ordinary pet bar is not a vehicle.
      const petSpells = world?.petSpells;
      return petSpells && petSpells.guid !== 0n && isVehicleActionBar(petSpells.bar) ? petSpells.guid : undefined;
    }
    return undefined;
  }

  #unitGuid(unit: string): bigint | undefined {
    const object = this.#unit(unit);
    if (object) return object.guid;
    return this.#partyMember(unit)?.guid ?? this.#guidOnlyUnit(unit);
  }

  /** L17 3.14: a unit token's GUID as a number, for the per-frame map pins (no text form per call). */
  unitGuidValue(unit: string): bigint | undefined {
    return this.#unitGuid(unit);
  }

  /** `UnitGUID` in the text form chat's `arg12` already uses, so the two compare equal in Lua. */
  unitGuid(unit: string): string | undefined {
    const guid = this.#unitGuid(unit);
    return guid === undefined || guid === 0n ? undefined : frameXmlGuid(guid);
  }

  /** `UnitReaction`'s stock index from the FactionTemplate relation this seam already resolves. */
  unitReaction(left: string, right: string): number | undefined {
    // 3.12 (13.10): a unit's view of the player is its ReputationRank + 1 (0x0060d280 → 0x007251c0), so a
    // reputation faction reads «Уважение» (honored)… in the colour-blind line, not only 2/4/5
    // (game/UnitStandingRank.ts).
    const viewer = this.#context.unitRankToPlayer ? this.#unit(left) : undefined;
    if (viewer && viewer.guid !== this.#selfGuid() && this.#unit(right)?.guid === this.#selfGuid()) {
      const rank = this.#context.unitRankToPlayer!(viewer);
      if (rank !== undefined) return rank + 1;
    }
    const reaction = this.#reaction(left, right);
    return reaction === REACTION_HOSTILE ? 2
      : reaction === REACTION_NEUTRAL ? 4
        : reaction === REACTION_FRIENDLY ? 5 : undefined;
  }

  /** Announce a settled hover change; leaving every unit is not an UPDATE_MOUSEOVER_UNIT edge. */
  #reconcileMouseover(world: WorldClient, pump: FrameXmlSeamPump): void {
    const guid = settledHoveredUnitGuid(world);
    if (guid === this.#mouseoverGuid) return;
    this.#mouseoverGuid = guid;
    if (guid !== undefined) pump.fire(FRAMEXML_SEAM_EVENTS.mouseover);
  }

  /** Translate one world caster identity to a live FrameXML unit without aliasing old targets. */
  #castUnit(guid: bigint): "player" | "target" | "focus" | "targettarget" | "pet" | undefined {
    if (guid === this.#selfGuid()) return "player";
    if (guid === this.#targetGuid && this.#target()?.guid === guid) return "target";
    if (guid === this.#focusGuid && this.#focus()?.guid === guid) return "focus";
    if (guid === this.#targetTargetGuid && this.#targetTarget()?.guid === guid) return "targettarget";
    if (guid === this.#petGuid && this.#pet()?.guid === guid) return "pet";
    return undefined;
  }

  /**
   * 3.02: every token the caster answers to, in `#castUnit`'s order. Wow.exe raises a unit's
   * UNIT_SPELLCAST_* for each of its tokens, so a focus that is also the target fills both cast bars
   * (was: the first token only — the focus bar stayed empty while the target bar ran).
   */
  #castUnits(guid: bigint): readonly string[] {
    const units: string[] = [];
    if (guid === this.#selfGuid()) units.push("player");
    if (guid === this.#targetGuid && this.#target()?.guid === guid) units.push("target");
    if (guid === this.#focusGuid && this.#focus()?.guid === guid) units.push("focus");
    if (guid === this.#targetTargetGuid && this.#targetTarget()?.guid === guid) units.push("targettarget");
    if (guid === this.#petGuid && this.#pet()?.guid === guid) units.push("pet");
    return units;
  }

  /**
   * UnitName is deliberately nil until the client's own name/query cache has an answer. The
   * `displayName` helper's GUID fallback is useful for diagnostics, but it is not the stock
   * UnitName result and would make an unknown target look identified.
   */
  #targetNameFor(target: WorldObjectState | undefined): string | undefined {
    const world = this.#context.world();
    if (!world || !target) return undefined;
    const playerName = world.names.get(target.guid)
      ?? (target.guid === world.state.selfGuid ? world.selfName : undefined);
    if (playerName) return playerName;
    if (target.typeId !== TYPEID_UNIT) return undefined;
    // 5.24: a player's pet answers UnitName with the name it was given (CMSG_PET_NAME_QUERY).
    const petName = world.petNameOf?.(target);
    if (petName) return petName;
    const entry = readField(target, "OBJECT_FIELD_ENTRY");
    const creature = entry === undefined ? undefined : world.creatureTemplates.get(entry);
    return creature?.found && creature.name ? creature.name : undefined;
  }

  /** Publish one selection edge for a real target identity transition. */
  #reconcileTarget(): void {
    const nextGuid = this.#target()?.guid;
    if (nextGuid === this.#targetGuid) return;
    const previousGuid = this.#targetGuid;
    const world = this.#context.world();
    const selfGuid = this.#selfGuid();
    if (previousGuid !== undefined && previousGuid !== selfGuid) this.#castStates.delete(previousGuid);
    this.#targetGuid = nextGuid;
    if (nextGuid !== undefined) {
      const cast = world?.casts.get(nextGuid);
      if (cast) {
        this.#castStates.set(nextGuid, {
          spellId: cast.spellId,
          channel: cast.channel,
          castID: cast.castCount,
        });
      } else {
        this.#castStates.delete(nextGuid);
      }
    }
    this.#targetAuraSignature = this.#auraShapeSignature("target");
    this.#targetName = this.#targetNameFor(this.#target()) ?? "";
    this.#pump?.fire(FRAMEXML_SEAM_EVENTS.targetChanged);
  }

  /** Publish the target-of-target UNIT_TARGET edge for the currently selected target only. */
  #reconcileTargetTarget(): void {
    const nextGuid = this.#targetTarget()?.guid;
    if (nextGuid === this.#targetTargetGuid) return;
    const previousGuid = this.#targetTargetGuid;
    if (previousGuid !== undefined) this.#castStates.delete(previousGuid);
    this.#targetTargetGuid = nextGuid;
    const world = this.#context.world();
    if (nextGuid !== undefined) {
      const cast = world?.casts.get(nextGuid);
      if (cast) {
        this.#castStates.set(nextGuid, {
          spellId: cast.spellId,
          channel: cast.channel,
          castID: cast.castCount,
        });
      }
    }
    this.#targetTargetAuraSignature = this.#auraShapeSignature("targettarget");
    this.#targetTargetName = this.#targetNameFor(this.#targetTarget()) ?? "";
    this.#pump?.fire(FRAMEXML_SEAM_EVENTS.unitTarget, "target");
  }

  /** Publish one focus identity edge from the client-owned focus callback. */
  #reconcileFocus(): void {
    const nextGuid = this.#focus()?.guid;
    if (nextGuid === this.#focusGuid) return;
    const previousGuid = this.#focusGuid;
    if (previousGuid !== undefined) this.#castStates.delete(previousGuid);
    this.#focusGuid = nextGuid;
    const world = this.#context.world();
    if (nextGuid !== undefined) {
      const cast = world?.casts.get(nextGuid);
      if (cast) {
        this.#castStates.set(nextGuid, {
          spellId: cast.spellId,
          channel: cast.channel,
          castID: cast.castCount,
        });
      }
    }
    this.#focusAuraSignature = this.#auraShapeSignature("focus");
    this.#focusName = this.#targetNameFor(this.#focus()) ?? "";
    this.#pump?.fire(FRAMEXML_SEAM_EVENTS.focusChanged);
  }

  /**
   * A pet talent packet has no GUID. On a replacement pet, the core sends PET_SPELLS first and
   * TALENTS_INFO after it; wait for that new packet rather than showing the previous pet's ranks.
   */
  #notePetTalentOwner(world: WorldClient | undefined): void {
    const guid = world?.petSpells?.guid;
    if (!this.#petTalentOwnerSeen) {
      this.#petTalentOwnerSeen = true;
      this.#petTalentOwnerGuid = guid;
      return;
    }
    if (guid === this.#petTalentOwnerGuid) return;
    this.#petTalentOwnerGuid = guid;
    this.#awaitPetTalentPacket = guid !== undefined && guid !== 0n;
    this.#petTalentsAtOwnerChange = world?.petTalents;
  }

  #currentPetTalents(world: WorldClient | undefined): WorldClient["petTalents"] {
    this.#notePetTalentOwner(world);
    const packet = world?.petTalents;
    if (!this.#awaitPetTalentPacket) return packet;
    if (packet === this.#petTalentsAtOwnerChange) return undefined;
    this.#awaitPetTalentPacket = false;
    return packet;
  }

  /** Publish one UNIT_PET edge for a real pet bar/object identity transition. */
  #reconcilePet(force = false): void {
    this.#notePetTalentOwner(this.#context.world());
    const nextGuid = this.#pet()?.guid;
    if (nextGuid === this.#petGuid) {
      if (force) this.#pump?.fire(FRAMEXML_SEAM_EVENTS.petChanged, "player");
      return;
    }
    const previousGuid = this.#petGuid;
    if (previousGuid !== undefined) this.#castStates.delete(previousGuid);
    this.#petGuid = nextGuid;
    const world = this.#context.world();
    if (nextGuid !== undefined) {
      const cast = world?.casts.get(nextGuid);
      if (cast) {
        this.#castStates.set(nextGuid, {
          spellId: cast.spellId,
          channel: cast.channel,
          castID: cast.castCount,
        });
      }
    }
    this.#petAuraSignature = this.#auraShapeSignature("pet");
    this.#petName = this.#targetNameFor(this.#pet()) ?? "";
    this.#pump?.fire(FRAMEXML_SEAM_EVENTS.petChanged, "player");
  }

  /** Publish one membership edge when the bounded roster shape changes. */
  #reconcileParty(): void {
    const nextSignature = this.#partyShapeSignature();
    if (nextSignature === this.#partySignature) return;
    this.#partySignature = nextSignature;
    this.#pump?.fire(FRAMEXML_SEAM_EVENTS.partyMembers);
  }

  /** Translate one authoritative party-stats packet into the stock unit edge family. */
  #publishPartyStats(guid: bigint): void {
    const pump = this.#pump;
    // 3.24: in a raid the member's `raidN` (the raid pullouts' rows listen for it); in a party its `partyN`.
    const unit = this.#partyUnitForGuid(guid) ?? this.#raidUnitForGuid(guid);
    const world = this.#context.world();
    const stats = world?.partyStats.get(guid);
    if (!pump || !unit || !stats) return;
    const flags = stats.flags;
    if ((flags & (GROUP_UPDATE_STATUS | GROUP_UPDATE_CUR_HP)) !== 0) {
      pump.fire(FRAMEXML_SEAM_EVENTS.health, unit);
    }
    if ((flags & GROUP_UPDATE_MAX_HP) !== 0) pump.fire(FRAMEXML_SEAM_EVENTS.maxHealth, unit);
    if ((flags & GROUP_UPDATE_POWER_TYPE) !== 0) pump.fire(FRAMEXML_SEAM_EVENTS.unitDisplayPower, unit);
    const powerType = this.#partyPowerType(guid);
    if ((flags & GROUP_UPDATE_CUR_POWER) !== 0) {
      pump.fire(FRAMEXML_POWER_EVENTS[powerType] ?? "UNIT_MANA", unit);
    }
    if ((flags & GROUP_UPDATE_MAX_POWER) !== 0) {
      pump.fire(FRAMEXML_POWER_MAX_EVENTS[powerType] ?? "UNIT_MAXMANA", unit);
    }
    if ((flags & GROUP_UPDATE_LEVEL) !== 0) pump.fire(FRAMEXML_SEAM_EVENTS.unitLevel, unit);
    if ((flags & GROUP_UPDATE_AURAS) !== 0) pump.fire(FRAMEXML_SEAM_EVENTS.aura, unit);
  }

  /**
   * The button in one 1-based action slot.
   *
   * The corpus counts actions from 1 and the wire counts slots from 0 — `actionSlot(page, column)`
   * is `page * 12 + column` with both zero-based — so the conversion is exactly one subtraction,
   * and getting it wrong would shift the whole bar by one button.
   */
  #button(slot: number): { slot: number; action: number; type: number } | undefined {
    const world = this.#context.world();
    if (!world || slot <= 0) return undefined;
    const wire = slot - 1;
    return world.actionButtons.find((button) => button.slot === wire);
  }

  #metadata(slot: number): SpellMetadata | undefined {
    const button = this.#button(slot);
    if (!button || button.type !== ACTION_BUTTON_SPELL) return undefined;
    return this.#context.spell(button.action);
  }

  /** 1.14: a known spell by its name, the highest rank, remembered until the book changes (asked every frame by a macro button). */
  #knownSpellByName(name: string): SpellMetadata | undefined {
    const world = this.#context.world();
    // Test worlds stand in for parts of WorldClient; no book is no spell.
    if (!world || !Array.isArray(world.knownSpells)) return undefined;
    if (this.#macroSpellBook !== world.knownSpells || this.#macroSpellBookSize !== world.knownSpells.length) {
      this.#macroSpellBook = world.knownSpells;
      this.#macroSpellBookSize = world.knownSpells.length;
      this.#macroSpellNames.clear();
    }
    const key = name.toLowerCase();
    const remembered = this.#macroSpellNames.get(key);
    if (remembered) return remembered;
    let best: SpellMetadata | undefined;
    for (const known of world.knownSpells) {
      const spell = this.#context.spell(known.id);
      if (spell?.name?.toLowerCase() === key && (best === undefined || spell.spellLevel > best.spellLevel)) best = spell;
    }
    // Only a find: a row not cached yet may yet answer.
    if (best) this.#macroSpellNames.set(key, best);
    return best;
  }

  #macroSpellBook: unknown;
  #macroSpellBookSize = 0;
  readonly #macroSpellNames = new Map<string, SpellMetadata>();

  /** 1.14 (11.11): what a macro's text stands for right now, a spell or an item (macro/MacroShownAction.ts). */
  #macroShown(body: string | undefined): MacroShown | undefined {
    return body === undefined ? undefined : macroShown(body, macroShownCommands(), this.#macroShownHost);
  }

  /** 1.14 (15.11): a macro's shown item or spell as one word, for the bar signature (0x005650c0's «changed»). */
  #macroShownKey(body: string | undefined): string {
    const shown = this.#macroShown(body);
    if (shown === undefined) return "";
    return "item" in shown ? `i${shown.item}@${shown.target ?? ""}` : `s${shown.spell.toLowerCase()}@${shown.target ?? ""}`;
  }

  /** 1.14 (11.11): what 0x005650c0 reads of the world — the item cache by name, the inventory's slots. */
  readonly #macroShownHost: MacroShownHost = ((): MacroShownHost => {
    const seam = this;
    const objectAt = (fields: ReadonlyMap<number, number> | undefined, at: number): number | undefined => {
      const world = seam.#context.world();
      const low = fields?.get(at) ?? 0;
      const high = fields?.get(at + 1) ?? 0;
      if (!world || (low === 0 && high === 0)) return undefined;
      const item = world.state.objects.get((BigInt(high >>> 0) << 32n) | BigInt(low >>> 0));
      return item ? entryOf(item) : undefined;
    };
    return {
      get options() { return seam.macroContext(); },
      itemNamed: (text) => {
        // 0x00709de0: an `item:` anywhere names its id; else the item cache's record of that name (0x0053f3b0).
        const link = text.indexOf("item:");
        if (link >= 0) {
          const id = Number.parseInt(text.slice(link + 5), 10);
          return Number.isSafeInteger(id) && id !== 0 ? id : undefined;
        }
        const world = seam.#context.world();
        if (!world || !(world.itemTemplates instanceof Map)) return undefined;
        const wanted = text.toLowerCase();
        for (const [entry, template] of world.itemTemplates) {
          if (template.found && template.name.toLowerCase() === wanted) return entry;
        }
        return undefined;
      },
      inventoryItem: (slot) => objectAt(seam.#self()?.fields, UPDATE_FIELDS.PLAYER_FIELD_INV_SLOT_HEAD.offset + slot * 2),
      bagItem: (bag, slot) => {
        const world = seam.#context.world();
        const container = seam.#inventoryOf(world)?.bags.find((entry) => entry.bagSlot === INVENTORY_SLOT_BAG_START + bag);
        const item = container?.slots[slot]?.item;
        return item ? entryOf(item) : undefined;
      },
      castSequence: (sequence) => queryMacroCastSequence(sequence), // 1.14 (15.11): the stock QueryCastSequence
    };
  })();

  /**
   * 1.14 (11.11): a question-mark macro's icon (0x00566ac0): the item's (its record's display icon), else the spell's.
   * Not modelled: the spell's ActiveIconID, which 0x00566ac0 shows while the player has the spell's aura.
   */
  #macroShownIcon(body: string): string | undefined {
    const shown = this.#macroShown(body);
    if (shown === undefined) return undefined;
    if ("item" in shown) return this.#context.itemInfo?.(shown.item)?.texture || this.#itemTexture(shown.item);
    return this.#knownSpellByName(shown.spell)?.iconPath || undefined;
  }

  /** 1.14 (11.11): the item a macro stands for (+0x568), or undefined. */
  #macroBodyItem(body: string | undefined): number | undefined {
    const shown = this.#macroShown(body);
    return shown !== undefined && "item" in shown ? shown.item : undefined;
  }

  /**
   * 1.14: the spell a macro's text stands for right now — 0x005a89f0: an item's on-use spell when it stands for an
   * item (0x005a89b0 → 0x00706b90), else its own spell (+0x564).
   */
  #macroBodySpell(body: string | undefined): SpellMetadata | undefined {
    const shown = this.#macroShown(body);
    if (shown === undefined) return undefined;
    if ("item" in shown) {
      const spellId = itemUseSpellId(this.#itemTemplate(this.#context.world(), shown.item));
      return spellId === undefined ? undefined : this.#context.spell(spellId);
    }
    return this.#knownSpellByName(shown.spell);
  }

  /** 1.14: `GetMacroSpell(id)` (0x00567450): the macro's own spell, none while it stands for an item. */
  macroSpell(id: unknown): readonly [string, string] | undefined {
    const shown = this.#macroShown(this.macros.info(id)?.[2]);
    const spell = shown !== undefined && "spell" in shown ? this.#knownSpellByName(shown.spell) : undefined;
    return spell?.name ? [spell.name, spell.rank ?? ""] : undefined;
  }

  /**
   * 1.14 (11.11): `GetMacroItem(id)` (0x00567200): the item's name and link — a carried copy's (its random suffix, its
   * enchantments: 0x00707c20, 0x0061e3a0), else the cached record's (0x00706d70, 0x0061e360); nothing for an item the
   * cache has no record of (0x0067ca30).
   */
  macroItem(id: unknown): readonly [string, string] | undefined {
    const entry = this.#macroBodyItem(this.macros.info(id)?.[2]);
    if (entry === undefined) return undefined;
    const held = this.#actionItems(entry)[0]?.item;
    if (held) {
      const info = this.itemInfo(entry);
      const link = this.#itemLink(held);
      return info && link ? [this.#randomName(info[0], itemObjectNameRandom(held)), link] : undefined;
    }
    const info = this.itemInfo(entry);
    return info ? [info[0], info[1]] : undefined;
  }

  /** 1.14 (11.11): the slot's item as 0x005a8070 reads it: an item button's, or the item its macro stands for. */
  #slotItem(slot: number): number | undefined {
    const button = this.#button(slot);
    if (button?.type === ACTION_BUTTON_ITEM) return button.action;
    if (button?.type === ACTION_BUTTON_MACRO) return this.#macroBodyItem(this.macros.slotBody(button.action));
    return undefined;
  }

  /** 1.14: the slot's spell as 0x005a8c30 reads it: its own, or a macro's. */
  #slotSpell(slot: number): SpellMetadata | undefined {
    const button = this.#button(slot);
    if (button?.type === ACTION_BUTTON_MACRO) return this.#macroBodySpell(this.macros.slotBody(button.action));
    return this.#metadata(slot);
  }

  /**
   * 3.43 (15.11): 0x005a8c30's spell for the cost function's multi-cast step (ui/SpellTextActionSpell.ts), 0-based:
   * a macro's (0x005a89f0: its item's on-use spell, else its own) or an item button's on-use spell; 0 for none,
   * undefined while an item's template is not cached.
   */
  #costActionSpell(wire: number): number | undefined {
    const button = this.#button(wire + 1);
    if (!button) return 0;
    let item: number | undefined;
    if (button.type === ACTION_BUTTON_MACRO) {
      const shown = this.#macroShown(this.macros.slotBody(button.action));
      if (shown === undefined) return 0;
      if (!("item" in shown)) return this.#knownSpellByName(shown.spell)?.id ?? 0;
      item = shown.item;
    } else if (button.type === ACTION_BUTTON_ITEM) item = button.action;
    else return button.type === ACTION_BUTTON_SPELL ? button.action : 0;
    const world = this.#context.world();
    const template = world ? this.#itemTemplate(world, item) : undefined;
    return template === undefined ? undefined : itemUseSpellId(template) ?? 0;
  }

  hasAction(slot: number): boolean {
    return this.#button(slot) !== undefined;
  }

  actionTexture(slot: number): string | undefined {
    const button = this.#button(slot);
    if (button?.type === ACTION_BUTTON_ITEM) {
      return this.#context.itemInfo?.(button.action)?.texture || this.#itemTexture(button.action);
    }
    // widgets9 (3.21/3.43): GetActionTexture (0x005a97f0) asks 0x005a96d0 / 0x005a9760 first — the slot's spell as
    // 0x005a8c30 resolves it (its own, or a macro's) being Attack or a ranged auto-repeat spell — and answers the
    // weapon icon (FrameXmlSpellWeaponIcon.ts), as GetSpellTexture does; a macro showing Attack shows the weapon too.
    if (button?.type === ACTION_BUTTON_SPELL || button?.type === ACTION_BUTTON_MACRO) {
      const weapon = frameXmlSpellWeaponIcon(this.#slotSpell(slot), () => this.#weaponIconPlayer());
      if (weapon) return weapon;
    }
    // A macro wears the icon its window chose (the question mark when none was).
    if (button?.type === ACTION_BUTTON_MACRO) return this.macros.slotTexture(button.action);
    const metadata = this.#metadata(slot);
    // An empty `iconPath` is a real answer on this dataset — `SpellIcon` has no row for the id —
    // and the corpus' own branch for a missing texture hides the icon and shows the empty
    // quickslot art, which is exactly right.
    return metadata?.iconPath || undefined;
  }

  /** Only a macro carries text on a bar, and its name is the text (the slot number until it has one). */
  actionText(slot: number): string | undefined {
    const button = this.#button(slot);
    return button?.type === ACTION_BUTTON_MACRO ? this.macros.slotName(button.action) ?? String(button.action) : undefined;
  }

  /** Resolve the stock 1-based slot to its server action identity without treating the slot as a spell id. */
  actionTooltip(slot: number): FrameXmlActionTooltip | undefined {
    // 11.02-IF: slots 121-132 under the possess bar are the possessed unit's (FrameXmlPossess.ts).
    const mirrored = this.possess.mirrorIndex(slot);
    if (mirrored !== undefined) return this.possess.tooltip(mirrored);
    const button = this.#button(slot);
    if (!button || !Number.isSafeInteger(button.action) || button.action <= 0) return undefined;
    if (button.type === ACTION_BUTTON_SPELL) {
      const metadata = this.#metadata(slot);
      if (!metadata?.name) return undefined;
      return { kind: "spell", id: button.action, name: metadata.name, rank: metadata.rank };
    }
    if (button.type === ACTION_BUTTON_ITEM) {
      const metadata = this.#context.itemInfo?.(button.action);
      const template = this.#itemTemplate(this.#context.world(), button.action);
      const name = metadata?.name ?? (template?.found ? template.name : "");
      if (!name) return undefined;
      return { kind: "item", id: button.action, name };
    }
    if (button.type === ACTION_BUTTON_MACRO) return this.#macroTooltip(button.action); // 1.14 (11.11)
    // Equipment-set names are not present in the authoritative world snapshot; fail closed.
    return undefined;
  }

  /**
   * 1.14 (11.11): GameTooltip:SetAction over a macro (0x00631000 → 0x00630d20): with `#showtooltip` (+0x570) the item's
   * tooltip, else the spell's; otherwise — no mark, or nothing shown — the macro's name alone.
   */
  #macroTooltip(macroSlot: number): FrameXmlActionTooltip | undefined {
    const body = this.macros.slotBody(macroSlot);
    if (body === undefined) return undefined;
    const parse = parseMacroShown(body, macroShownCommands());
    const shown = parse.showTooltip ? resolveMacroShown(parse, this.#macroShownHost) : undefined;
    if (shown !== undefined && "item" in shown) {
      const template = this.#itemTemplate(this.#context.world(), shown.item);
      const name = this.#context.itemInfo?.(shown.item)?.name ?? (template?.found ? template.name : "");
      if (name) return { kind: "item", id: shown.item, name };
    } else if (shown !== undefined) {
      const spell = this.#knownSpellByName(shown.spell);
      if (spell?.name) return { kind: "spell", id: spell.id, name: spell.name, rank: spell.rank };
    }
    const name = this.macros.slotName(macroSlot);
    return name ? { kind: "macro", id: macroSlot, name } : undefined;
  }

  actionCount(slot: number): number {
    const button = this.#button(slot);
    if (button?.type === ACTION_BUTTON_SPELL) return this.#reagentCasts(this.#metadata(slot)); // 19.10 (0x007ffa30)
    // 1.14 (11.11): a macro's item counts as an item button's, its spell as a spell button's (0x005aa5c0: 0x005a8070,
    // else 0x005a8c30 → 0x007ffa30).
    const item = this.#slotItem(slot);
    if (item !== undefined) return this.#actionItems(item).reduce((count, held) => count + stackCount(held), 0);
    return button?.type === ACTION_BUTTON_MACRO ? this.#reagentCasts(this.#slotSpell(slot)) : 0;
  }

  /**
   * `GetActionCooldown`'s triple, translated from the two clocks this client keeps.
   *
   * The world stamps a cooldown in `performance.now()` milliseconds and the corpus reads
   * `GetTime()` seconds, so the start is expressed as «this many seconds ago» against the pump's
   * own clock rather than converted between epochs — which is the only translation that stays
   * right when the two clocks were started at different moments.
   */
  actionCooldown(slot: number): readonly [number, number, number] {
    const world = this.#context.world();
    const button = this.#button(slot);
    const pump = this.#pump;
    const item = this.#slotItem(slot); // 1.14 (11.11): a macro's item too (0x005a8070)
    if (item !== undefined) {
      // 3.47 (12.10): 0x005a8e40 asks only for an item whose record the cache has (0x0067ca30), carried
      // (0x005a86b0 → 0x008090c0) or by its on-use spell (0x00809030).
      const template = this.#itemTemplate(world, item);
      return this.#itemCooldown(item, template !== undefined && this.#itemCooldownAsked(world, item, template));
    }
    // 1.14 (11.11): a macro's spell as a spell button's (0x005a8e40 → 0x005a8c30 → 0x00809000).
    const macroSpell = button?.type === ACTION_BUTTON_MACRO ? this.#slotSpell(slot) : undefined;
    if (world && pump && macroSpell) return this.#spellCooldownAnswer(macroSpell.id);
    if (!world || !pump || !button || button.type !== ACTION_BUTTON_SPELL) return [0, 0, 0];
    // 3.47 (12.10): GetSpellCooldown's answer (`#spellCooldownAnswer`) — a ready spell `0, 0, 1` as 0x00807980 sets it,
    // not `0, 0, 0`; held, recovering and the global part (L12 5.30) as before.
    return this.#spellCooldownAnswer(button.action);
  }

  /**
   * 19.10: `IsUsableAction` as CGActionBar::UpdateUsableAction (Wow.exe 0x005a9e20) fills a slot: an item needs a
   * carried copy and no hold on its use spell (Spell_C_NeedsCooldownEvent 0x0080ac10 asks the hold, not the timer);
   * a spell — an item's use spell too — passes Spell_C_IsUsableAction (0x0080b5d0) and is then short of power or
   * not (0x008017e0), FrameXmlActionUsable.ts. A recovering spell or item stays usable: its sweep says the rest
   * (before 19.10 a timer greyed it, after ui/ActionBar.ts rather than the client). Other kinds need control.
   */
  actionUsable(slot: number): readonly [boolean, boolean] {
    const button = this.#button(slot);
    if (!button) return [false, false];
    const world = this.#context.world();
    const self = this.#self();
    const slotItem = this.#slotItem(slot); // 1.14 (11.11): a macro's item too (0x005a9e20 reads 0x005a8070)
    if (slotItem !== undefined) {
      const template = this.#itemTemplate(world, slotItem);
      const spellId = itemUseSpellId(template);
      if (this.#actionItems(slotItem).length === 0) return [false, false];
      if (world !== undefined && spellId !== undefined
        && itemUseCooldownBlock(world, template, spellId, this.#context.monotonic()) === "hold") return [false, false];
      const metadata = spellId === undefined ? undefined : this.#context.spell(spellId);
      if (!metadata || !self) return [true, false];
      const flags = template?.found ? template.flags : undefined;
      if (!frameXmlSpellCastable(self, metadata, this.#target(), this.#usableHost, flags)) return [false, false];
      return frameXmlSpellHasPower(self, metadata, this.#usableHost) ? [true, false] : [false, true]; // 3.57 (11.11): + runes
    }
    // 1.14: a macro answers for the spell it stands for, and one that stands for none as before.
    const macroSpell = button.type === ACTION_BUTTON_MACRO ? this.#slotSpell(slot) : undefined;
    if (button.type !== ACTION_BUTTON_SPELL && !macroSpell) return [this.#usableHost.hasControl(), false];
    const metadata = macroSpell ?? this.#metadata(slot);
    // A row or a character not cached yet: a doubt does not grey the button; a hold the world knows of does.
    if (!metadata) return [true, false];
    if (!self) {
      const held = ((metadata.attributes?.[0] ?? 0) & 0x2000000) !== 0 && this.#usableHost.onHold(metadata.id);
      return [!metadata.passive && !held, false];
    }
    return frameXmlSpellUsable(self, metadata, this.#target(), this.#usableHost);
  }

  /** 19.10: `IsUsableSpell(spell [, bookType])` (0x00541680): a book slot or a known spell's name, the same pair. */
  spellUsable(value: number | string, bookType: string | undefined): readonly [boolean, boolean] {
    const world = this.#context.world();
    let id: number | undefined;
    if (typeof value === "number") id = bookType === "pet" ? undefined : this.#spellId(value);
    else if (world && value.length > 0) {
      let level = -1;
      for (const known of world.knownSpells) {
        const spell = this.#context.spell(known.id);
        if (spell?.name === value && spell.spellLevel > level) { id = spell.id; level = spell.spellLevel; }
      }
    }
    const metadata = id === undefined ? undefined : this.#context.spell(id);
    const self = this.#self();
    return metadata && self ? frameXmlSpellUsable(self, metadata, this.#target(), this.#usableHost) : [false, false];
  }

  /** 19.10: what the usability check reads of the world (FrameXmlActionUsable.ts); cache-only reads. */
  readonly #usableHost: ActionUsableHost = ((): ActionUsableHost => {
    const seam = this;
    return {
      get range() { return seam.#actionRangeHost; },
      spell: (id) => seam.#context.spell(id),
      // 3.43 (15.11): Spell_C_HaveSpellPower's cost is 0x008012f0 itself (SpellTextCost.ts).
      playerSpellCost: (spell) => frameXmlPlayerSpellCost(spell, sessionSpellDescriptionContext()),
      auras: (guid) => seam.#context.world()?.aurasFor(guid) ?? [],
      itemCount: (entry) => seam.itemCount(entry, false),
      hasTotemCategory: (category) => seam.#carriesTotemCategory(category),
      equipped: (slot) => seam.#equippedForSpell(slot),
      comboPoints: (target) => {
        const combo = seam.#context.world()?.comboPoints;
        return combo !== undefined && combo.guid === target ? combo.points : 0;
      },
      // CGGameUI::m_hasControl: the last SMSG_CLIENT_CONTROL_UPDATE did not take the character away (a fear).
      hasControl: () => {
        const world = seam.#context.world();
        return world === undefined || world.controlRefusedGuid === undefined || world.controlRefusedGuid !== world.state.selfGuid;
      },
      onHold: (spellId) => seam.#context.world()?.isSpellOnHold?.(spellId) === true,
      instanceType: () => {
        const mapId = seam.#context.world()?.mapId;
        return mapId === undefined ? undefined
          : seam.#context.mapSource?.metadata()?.maps.find((row) => row.id === mapId)?.instanceType;
      },
      outdoors: () => seam.#context.playerOutdoors?.(),
      // The three CVars' defaults: autoSelfCast 1, autoUnshift 1, autoDismountFlying 0.
      cvar: (name) => seam.getCVarBool(name) ?? name !== "autoDismountFlying",
      // 3.57 (11.11): the rune and flying gates (FrameXmlActionUsableGates.ts): the realm's rune readings, and the
      // AreaTable flags of the area under the player, else of its zone (0x0051a1d0).
      runes: () => {
        const runes = seam.#context.world()?.runes;
        return runes && runes.length > 0 ? runes.map((rune) => ({ type: rune.type, ready: rune.readiness >= 255 })) : undefined;
      },
      flight: {
        areaFlags: () => {
          const world = seam.#context.world();
          const area = seam.#context.currentAreaId?.() || world?.worldStateContext?.areaId || 0;
          const row = (area > 0 ? seam.#context.areaRecord?.(area) : undefined)
            ?? (world?.worldStateContext?.zoneId ? seam.#context.areaRecord?.(world.worldStateContext.zoneId) : undefined);
          return row?.flags;
        },
        mapId: () => seam.#context.world()?.mapId,
        knowsSpell: (spellId) => seam.#context.world()?.knownSpells.some((spell) => spell.id === spellId) === true,
      },
    };
  })();

  /** `m_bag.FindTotemCategory(category, 0)`: a carried item of that TotemCategory, or one whose slots cover it. */
  #carriesTotemCategory(category: number): boolean {
    const world = this.#context.world();
    const inventory = this.#inventoryOf(world);
    if (!world || !inventory) return true;
    const wanted = totemCategorySlotMask(category);
    const carried = [...inventory.backpack, ...inventory.keyring, ...inventory.bags.flatMap((bag) => bag.slots)];
    for (const slot of carried) {
      if (!slot.item) continue;
      const template = this.#itemTemplate(world, entryOf(slot.item));
      if (!template?.found) continue;
      if (template.totemCategory === category) return true;
      // TotemCategory.dbc's masks are not served: the four elements and the Master Totem (21) by 0x005a7b50's map.
      if (wanted !== 0 && (totemCategorySlotMask(template.totemCategory) & wanted) === wanted) return true;
    }
    return false;
  }

  /** An equipment slot's item as EquippedItemMeetSpellRequirements reads it; undefined when empty or not cached. */
  #equippedForSpell(slot: number): { itemClass: number; subClass: number; usable: boolean; ammoType: number } | undefined {
    const world = this.#context.world();
    const item = this.#inventoryOf(world)?.equipment[slot]?.item;
    if (!world || !item) return undefined;
    const template = this.#itemTemplate(world, entryOf(item));
    if (!template?.found) return undefined;
    const durability = item.fields.get(UPDATE_FIELDS.ITEM_FIELD_DURABILITY.offset) ?? 0;
    const maxDurability = item.fields.get(UPDATE_FIELDS.ITEM_FIELD_MAXDURABILITY.offset) ?? 0;
    return {
      itemClass: template.itemClass, subClass: template.subClass,
      usable: maxDurability === 0 || durability > 0, ammoType: template.ammoType,
    };
  }

  /** 19.10: every slot's IsUsableAction pair, `slot` + u/m/- — ACTIONBAR_UPDATE_USABLE when it moves (0x005aa470). */
  #actionUsableSignature(): string {
    const world = this.#context.world();
    if (!world) return "";
    let signature = "";
    for (const button of world.actionButtons) {
      const [usable, noMana] = this.actionUsable(button.slot + 1);
      signature += `${button.slot}${usable ? "u" : noMana ? "m" : "-"},`;
    }
    return signature;
  }

  /**
   * 19.10: Wow.exe recomputes the pairs on the edges that move them (UpdateUsable 0x005aa470 from 14 callers,
   * UpdateUsablePower 0x005a8d30 on a power update) and raises the event only on a change; here a poll every
   * ACTION_USABLE_POLL_MS over the same pairs, so power, auras, forms, combo points, reagents and the target all count.
   */
  /**
   * 19.10: ACTIONBAR_UPDATE_USABLE from another edge (a timer, a hold, the mirrored bar): the pairs the buttons
   * repaint from are taken now, so the poll below does not raise the same news a second time.
   */
  #fireActionUsable(pump: FrameXmlSeamPump): void {
    pump.fire(FRAMEXML_SEAM_EVENTS.actionUsable);
    this.#actionUsableSignatureValue = this.#actionUsableSignature();
  }

  #reconcileActionUsable(): void {
    const pump = this.#pump;
    if (!pump) return;
    const now = this.#context.monotonic();
    if (now - this.#actionUsableCheckedAt < ACTION_USABLE_POLL_MS) return;
    this.#actionUsableCheckedAt = now;
    const signature = this.#actionUsableSignature();
    const previous = this.#actionUsableSignatureValue;
    if (signature !== previous) {
      this.#actionUsableSignatureValue = signature;
      // The first poll after an attach only takes the pairs: the buttons paint them on their own Update.
      if (previous !== "") pump.fire(FRAMEXML_SEAM_EVENTS.actionUsable);
    }
    this.#reconcileSpellActive(pump); // 06.11 (3.01): 0x0053cf10 after UpdateUsable
  }

  /** 06.11 (3.01): COMBAT_TEXT_UPDATE("SPELL_ACTIVE") for a reactive spell that just turned usable (FrameXmlSpellActive.ts). */
  #reconcileSpellActive(pump: FrameXmlSeamPump): void {
    const world = this.#context.world();
    const self = this.#self();
    if (!world || !self) return;
    const target = this.#target();
    // Test worlds stand in for parts of WorldClient; no book is no list.
    const names = this.#spellActive.pass(world, world.knownSpells ?? [], (id) => this.#context.spell(id), (row) => [
      frameXmlSpellCastable(self, row, target, this.#usableHost), frameXmlSpellHasPower(self, row, this.#usableHost), // 3.57 (11.11): + runes
    ]);
    for (const name of names) pump.fire("COMBAT_TEXT_UPDATE", "SPELL_ACTIVE", name);
  }

  /**
   * 19.10: CGActionBar::IsConsumableAction (0x005a9360): an item slot as before, and a spell with a reagent —
   * whose GetActionCount is then how many casts the bags hold (0x007ffa30, the smallest count / need).
   */
  isConsumableAction(slot: number): boolean {
    const button = this.#button(slot);
    if (this.#slotItem(slot) !== undefined) return true; // 1.14 (11.11): a macro's item too (0x005a8070)
    // 1.14 (11.11): a macro's spell as a spell button's (0x005a9360 → 0x005a8c30).
    const spell = button?.type === ACTION_BUTTON_SPELL ? this.#metadata(slot)
      : button?.type === ACTION_BUTTON_MACRO ? this.#slotSpell(slot) : undefined;
    return (spell?.reagents?.length ?? 0) > 0;
  }

  #reagentCasts(metadata: SpellMetadata | undefined): number {
    let casts = Number.MAX_SAFE_INTEGER;
    for (const reagent of metadata?.reagents ?? []) {
      casts = Math.min(casts, Math.trunc(this.itemCount(reagent.itemId, false) / reagent.count));
    }
    return casts === Number.MAX_SAFE_INTEGER ? 0 : casts;
  }

  isStackableAction(slot: number): boolean {
    // 1.14 (11.11): 0x005a8470 — the slot's item (0x005a8070, a macro's too) whose cached record stacks past one.
    const item = this.#slotItem(slot);
    const template = item === undefined ? undefined : this.#itemTemplate(this.#context.world(), item);
    return template?.found === true && template.stackable > 1;
  }

  isEquippedAction(slot: number): boolean {
    const item = this.#slotItem(slot); // 1.14 (11.11): a macro's item too (0x005a88b0 reads 0x005a8070)
    return item !== undefined && this.#actionItems(item)
      .some((held) => held.bag === INVENTORY_SLOT_BAG_0 && held.slot < INVENTORY_SLOT_BAG_START);
  }

  isCurrentAction(slot: number): boolean {
    const button = this.#button(slot);
    const world = this.#context.world();
    if (!button || !world) return false;
    // 1.14: a macro answers for the spell it stands for.
    const spell = button.type === ACTION_BUTTON_MACRO ? this.#slotSpell(slot) : undefined;
    if (button.type !== ACTION_BUTTON_SPELL && !spell) return false;
    const spellId = spell?.id ?? button.action;
    // A profession's opener while its stock trade skill window shows (FrameXmlTradeSkill.ts).
    if (this.tradeSkill.openerShowing(this.#context.spell(spellId))) return true;
    // The attack button is current while the player auto-attacks (Wow.exe 0x5aa240).
    // A sent request already counts: Wow.exe stores the target with the request (0x98e540) and
    // IsCurrentSpell(6603) reads that target (0x806030); 5.21.
    if (this.isAttackAction(slot)) return world.attacking === true || world.attackRequested === true;
    return world.isActiveMountSpell(spellId);
  }

  /** The slot's spell has SPELL_EFFECT_ATTACK first (Wow.exe 0x5a96d0, FrameXmlActionRepeat.ts). */
  isAttackAction(slot: number): boolean {
    return frameXmlIsAttackSpell(this.#slotSpell(slot)); // 1.14: a macro's too
  }

  /** The slot's spell is the one being repeated (Wow.exe 0x5a9470), not merely a repeating kind. */
  isAutoRepeatAction(slot: number): boolean {
    const button = this.#button(slot);
    const world = this.#context.world(); // L18 5.05
    // L18 5.05: 0x005a9470 reads the repeating slot (0x00d397d0) and the controller's wanted one (0x00d397cc).
    // 1.14: a macro's spell too.
    const spellId = button?.type === ACTION_BUTTON_SPELL ? button.action : button?.type === ACTION_BUTTON_MACRO ? this.#slotSpell(slot)?.id : undefined;
    return world !== undefined && spellId !== undefined // L18 5.05
      && frameXmlIsAutoRepeatSpell(spellId, world.autoRepeatSpellId, world.autoRanged?.wantedSpellId); // L18 5.05
  }

  /**
   * `IsActionInRange(slot [, unit])` (Wow.exe 0x005a9d50 → 0x005a94c0 → 0x00809610,
   * FrameXmlActionRange.ts): the slot's spell — an item's on-use spell for an item button, as
   * 0x005a8c30 resolves it — against the named unit, else the current target. 1, 0, or nil for a
   * target the spell cannot take. 1.14: a macro's spell when it stands for one.
   */
  actionInRange(slot: number, unit?: string): number | undefined {
    const world = this.#context.world();
    const button = this.#button(slot);
    if (!world || !button) return undefined;
    let spellId: number | undefined;
    if (button.type === ACTION_BUTTON_SPELL) spellId = button.action;
    else if (button.type === ACTION_BUTTON_ITEM) spellId = itemUseSpellId(this.#itemTemplate(world, button.action));
    else if (button.type === ACTION_BUTTON_MACRO) spellId = this.#slotSpell(slot)?.id; // 1.14
    if (spellId === undefined) return undefined;
    // 1.14 (11.11): with no unit named, a macro's own target — its holding group's `@unit` (+0x578, 0x005a94c0).
    const macroTarget = !unit && button.type === ACTION_BUTTON_MACRO
      ? this.#macroShown(this.macros.slotBody(button.action))?.target : undefined;
    const asked = unit || macroTarget;
    // A unit that names nothing leaves the guid empty, and 0x00809610 then takes the current target.
    const named = (asked ? this.#unit(asked.toLowerCase()) : undefined) ?? this.#target();
    return frameXmlActionInRange(this.#context.spell(spellId), this.#self(), named, this.#actionRangeHost);
  }

  /** What the range check asks of the world (FrameXmlActionRange.ts); cache-only reads. */
  readonly #actionRangeHost: ActionRangeHost = ((): ActionRangeHost => {
    const seam = this;
    const group = () => seam.#context.world()?.group;
    const member = (guid: bigint) => group()?.members.find((entry) => entry.guid === guid);
    const template = (unit: WorldObjectState) => unit.typeId === TYPEID_UNIT
      ? seam.#context.world()?.creatureTemplates.get(entryOf(unit)) : undefined;
    return {
      object: (guid) => seam.#context.world()?.state.objects.get(guid),
      reaction: (left, right) => seam.#context.reaction?.(left, right),
      // ChrRaces.CreatureType is 7 (humanoid) on every row of this dataset; a form's own type is not read.
      creatureType: (unit) => unit.typeId === TYPEID_PLAYER ? 7 : template(unit)?.creatureType ?? 0,
      creatureTypeFlags: (unit) => template(unit)?.flags ?? 0,
      get selfGuid() { return seam.#context.world()?.state.selfGuid; },
      inParty: (guid) => {
        const found = member(guid);
        const state = group();
        return found !== undefined && state !== undefined
          && ((state.groupType & GROUPTYPE_RAID) === 0 || found.subGroup === state.ownSubGroup);
      },
      inRaid: (guid) => member(guid) !== undefined,
      rangedModRange: () => {
        const self = seam.#self();
        const world = seam.#context.world();
        if (!self || !world) return undefined;
        // PLAYER_FIELD_INV_SLOT_HEAD + EQUIPMENT_SLOT_RANGED (17): the client reads the same slot.
        const at = UPDATE_FIELDS.PLAYER_FIELD_INV_SLOT_HEAD.offset + 17 * 2;
        const low = self.fields.get(at) ?? 0;
        const high = self.fields.get(at + 1) ?? 0;
        if (low === 0 && high === 0) return undefined;
        const item = world.state.objects.get((BigInt(high) << 32n) | BigInt(low >>> 0));
        return item ? seam.#itemTemplate(world, entryOf(item))?.rangedModRange : undefined;
      },
      playerSpellFamily: () => {
        const self = seam.#self();
        return self ? classSpellFamily(unitField.classId(self)) : undefined;
      },
      spellModifiers: () => seam.#context.world()?.spellModifiers.values() ?? NO_SPELL_MODIFIERS,
    };
  })();

  /** Stock arrows and keyboard input share the same main-bar page when the host supplies it. */
  actionBarPage(): number {
    const page = this.#context.actionBarPage?.() ?? this.#actionPage;
    return Number.isInteger(page) && page >= 1 && page <= 6 ? page : 1;
  }

  changeActionBarPage(page: number): void {
    if (!Number.isInteger(page) || page < 1 || page > 6 || page === this.actionBarPage()) return;
    if (this.#context.changeActionBarPage) {
      this.#context.changeActionBarPage(page);
      this.#reconcileActionPage();
    } else {
      this.#actionPage = page;
      this.#pump?.fire(FRAMEXML_SEAM_EVENTS.actionPageChanged);
    }
  }

  #reconcileActionPage(): void {
    const page = this.actionBarPage();
    if (page === this.#actionPage) return;
    this.#actionPage = page;
    this.#pump?.fire(FRAMEXML_SEAM_EVENTS.actionPageChanged);
  }

  /** The active core sends FATIGUE/BREATH; FIRE is a server-only environmental damage timer. */
  mirrorTimerInfo(index: number): FrameXmlMirrorTimerInfo {
    const type = index === 1 ? MIRROR_TIMER_FATIGUE : index === 2 ? MIRROR_TIMER_BREATH : undefined;
    if (type === undefined) return ["UNKNOWN"];
    const held = this.#context.world()?.mirrorTimers?.get(type);
    if (!held) return ["UNKNOWN"];
    const timer = type === MIRROR_TIMER_BREATH ? "BREATH" : "EXHAUSTION";
    return [timer, mirrorTimerRemaining(held.timer, held.receivedAt, this.#context.monotonic()),
      held.timer.maxValue, held.timer.scale, held.timer.paused ? 1 : 0, MIRROR_TIMER_NAMES[type]!];
  }

  mirrorTimerProgress(timer: string): number {
    const index = timer === "EXHAUSTION" ? 1 : timer === "BREATH" ? 2 : 0;
    const info = this.mirrorTimerInfo(index);
    return info[0] === "UNKNOWN" ? 0 : info[1];
  }

  #reconcileMirrorTimers(): void {
    const pump = this.#pump;
    if (!pump) return;
    for (const [type, index, token] of [
      [MIRROR_TIMER_FATIGUE, 1, "EXHAUSTION"], [MIRROR_TIMER_BREATH, 2, "BREATH"],
    ] as const) {
      const held = this.#context.world()?.mirrorTimers?.get(type);
      const previous = this.#mirrorTimerSignatures.get(type);
      if (!held) {
        if (previous !== undefined) {
          this.#mirrorTimerSignatures.delete(type);
          pump.fire(FRAMEXML_SEAM_EVENTS.mirrorTimerStop, token);
        }
        continue;
      }
      const timer = held.timer;
      const signature = `${held.receivedAt}:${timer.value}:${timer.maxValue}:${timer.scale}:${timer.paused}`;
      if (signature === previous) continue;
      this.#mirrorTimerSignatures.set(type, signature);
      // A repeated START updates the stock dialog's value and paused bit atomically, using the
      // authoritative snapshot. It also avoids the legacy PAUSE handler's mixed token/number arg.
      pump.fire(FRAMEXML_SEAM_EVENTS.mirrorTimerStart, ...this.mirrorTimerInfo(index));
    }
  }

  bonusBarOffset(): number {
    // The rule is shared with the native bar and keys 1 to = (game/BonusBar.ts).
    return worldBonusBarOffset(this.#context.world(), (id) => this.#context.spell(id));
  }

  /**
   * The only outbound chat path exposed to FrameXML. The host owns the world connection; this seam
   * only resolves the stock token and applies the server's byte limit before invoking it.
   */
  sendChatMessage(text: string, type: string, language: number | undefined, target: FrameXmlChatTarget): void {
    const code = frameXmlChatTypeCode(type);
    if (code === undefined || !frameXmlChatTextIsValid(text, code)) return;
    const resolvedTarget = typeof target === "number"
      ? code === CHAT_MSG_CHANNEL ? this.#channelTarget(target) : undefined
      : target;
    if (resolvedTarget === undefined) return;
    this.#context.sendChatMessage?.(text, code, language, resolvedTarget);
  }

  playSound(name: string): void {
    this.#context.playSound?.(name);
  }

  chatWindowMessages(windowId: number): readonly string[] {
    return windowId === 1 ? FRAMEXML_CHAT_WINDOW_GROUPS : [];
  }

  /**
   * Window 1's channels by short name, each with its zone channel id — the ChatChannels id a join
   * gave a built-in channel, 0 for a custom one. Stock keeps that id in `zoneChannelList` and
   * matches a notice's `arg7` against it (ChatFrame.lua:2710), which is how it follows General
   * from zone to zone.
   */
  chatWindowChannels(windowId: number): FrameXmlChatWindowChannels {
    if (windowId !== 1) return [];
    const channels = this.#context.world()?.channels;
    if (!(channels instanceof Map)) return [];
    const result: (string | number)[] = [];
    for (const [name, held] of channels) {
      if (typeof name !== "string") continue;
      result.push(shortChannelName(name), held?.channelId ?? 0);
    }
    return result;
  }

  /** Resolve stock's 1-based numeric `channelTarget` against the world's stable Map insertion order. */
  #channelTarget(target: number): string | undefined {
    if (!Number.isInteger(target) || target < 1) return undefined;
    const channels = this.#context.world()?.channels;
    if (!(channels instanceof Map)) return undefined;
    let index = 1;
    for (const name of channels.keys()) {
      if (index === target) return typeof name === "string" ? name : undefined;
      index += 1;
    }
    return undefined;
  }

  chatWindowInfo(windowId: number): FrameXmlChatWindowInfo | undefined {
    if (!Number.isInteger(windowId) || windowId < 1 || windowId > 10) return undefined;
    const base: FrameXmlChatWindowInfo = windowId === 1 ? frameXmlGeneralWindowInfo(this.#chatWindowShown.get(1) ?? true)
      : windowId === 2 ? frameXmlCombatLogWindowInfo(this.locale)
        : ["", 0, 1, 1, 1, 0, false, true, false, false];
    // Stock's own LOCKED/DOCKED/UNINTERACTABLE writes ride over the seam's answer (FrameXmlChatWindowFlags.ts).
    return this.chatWindows.apply(windowId, base, this.#chatWindowShown.get(windowId));
  }

  setChatWindowShown(windowId: number, shown: boolean): void {
    if (Number.isInteger(windowId) && windowId >= 1 && windowId <= 10) this.#chatWindowShown.set(windowId, shown);
  }

  useAction(slot: number, _unit?: string, mouseButton?: string): void {
    // A press with a macro on the cursor puts it on the button, as in the client.
    if (this.macros.placeCursor(slot)) return;
    const button = this.#button(slot);
    if (!button) return;
    if (this.#context.useAction) {
      // The clicking mouse button reaches a macro on the slot: `[btn:N]` (Wow.exe 0x5abbc0).
      this.#context.useAction(slot, mouseButton);
      return;
    }
    if (button.type === ACTION_BUTTON_SPELL) {
      this.#context.castSpell(button.action);
      return;
    }
    if (button.type !== ACTION_BUTTON_ITEM || !this.actionUsable(slot)[0]) return;
    const world = this.#context.world();
    // 19.10: a recovering item is usable (white under its sweep) yet its use is refused before a packet
    // (game/ItemUseCooldown.ts, 0x0080cce0's history check), as before.
    const template = this.#itemTemplate(world, button.action);
    const spellId = itemUseSpellId(template);
    if (world && spellId !== undefined && itemUseCooldownBlock(world, template, spellId, this.#context.monotonic()) !== undefined) return;
    const held = this.#actionItems(button.action)[0];
    if (world && held) requestInventoryItemUse(held, () => world.useItem(held.bag, held.slot, held.guid));
  }

  /** The slot's server word, split as `Player.h` `ActionButton::GetAction`/`GetType` split it. */
  actionButton(slot: number): FrameXmlActionButton | undefined {
    const button = this.#button(slot);
    return button ? { action: button.action, type: button.type } : undefined;
  }

  /** The native bar's own write (ui/ActionBar.ts `dropSlot`): CMSG_SET_ACTION_BUTTON plus the local copy. */
  setActionButton(slot: number, action: number, type: number): boolean {
    const world = this.#context.world();
    if (!world || !Number.isInteger(slot) || slot < 1 || slot > 144) return false;
    if (!Number.isSafeInteger(action) || action < 0 || action > 0x00ff_ffff) return false;
    world.setActionButton(slot - 1, action, type);
    return true;
  }

  spellBookSpellId(index: number, bookType: string | undefined): number | undefined {
    // Only the player's book is answered here. The pet book is the pet model's
    // (FrameXmlPetActionBar.ts): FrameXmlCursor resolves a "pet" slot before calling this.
    if (bookType !== undefined && bookType !== "spell") return undefined;
    return this.#spellEntry(index)?.id;
  }

  itemTexture(entry: number): string | undefined {
    return this.#context.itemInfo?.(entry)?.texture || this.#itemTexture(entry);
  }

  // ---- the player --------------------------------------------------------

  private player(unit: string): WorldObjectState | undefined {
    return unit === "player" ? this.#self() : undefined;
  }

  #merchantName(): string | undefined {
    const world = this.#context.world();
    return world ? this.#merchantNameFor(world) : undefined;
  }

  #merchantNameFor(world: WorldClient): string | undefined {
    const guid = world.vendor?.guid;
    if (!world || guid === undefined) return undefined;
    const object = world.state.objects.get(guid);
    return this.#targetNameFor(object) ?? world.names.get(guid);
  }

  /** Stock QuestFrame addresses the active giver as `questnpc`, independently of target selection. */
  #questNpc(): { world: WorldClient; guid: bigint; object: WorldObjectState } | undefined {
    const world = this.#context.world();
    const guid = world?.questDialog?.guid ?? world?.questList?.guid;
    if (!world || guid === undefined || guid === 0n) return undefined;
    const object = world.state.objects.get(guid);
    // With no object we cannot tell a streamed-out creature from a gameobject giver. Fail closed.
    if (!object || (object.typeId !== TYPEID_UNIT && object.typeId !== TYPEID_PLAYER)) return undefined;
    return { world, guid, object };
  }

  questNpcPortraitGuid(): bigint | undefined {
    const giver = this.#questNpc();
    // SetPortraitTexture displays the unit's current model. The server update field, not the
    // creature-template entry or the selected target, identifies that model. A missing/zero
    // display cannot produce a real portrait, so the host keeps QuestFrame's book fallback.
    return giver && (unitField.displayId(giver.object) ?? 0) > 0 ? giver.guid : undefined;
  }

  unitExists(unit: string): boolean {
    if (unit.toLowerCase() === "questnpc") return this.#questNpc() !== undefined;
    if (unit.toLowerCase() === "npc") return this.#context.world()?.vendor !== undefined
      || this.#context.world()?.trainer !== undefined
      // The open trade's partner is "NPC" to TradeFrame_Update (UnitName("NPC"), TradeFrame.lua:57).
      || this.trade.partnerName() !== undefined
      // The creature a conversation, flight map or bank is open with, as UnitName("npc") names it.
      || liveFrameXmlInteractionUnit(this.#context.world());
    return this.#unit(unit) !== undefined || this.#partyMember(unit) !== undefined;
  }

  unitName(unit: string): string | undefined {
    if (unit.toLowerCase() === "questnpc") {
      const giver = this.#questNpc();
      if (!giver) return undefined;
      return this.#targetNameFor(giver.object) ?? giver.world.names.get(giver.guid);
    }
    if (unit.toLowerCase() === "npc") {
      const world = this.#context.world();
      const partner = this.trade.partnerName();
      if (partner !== undefined) return partner;
      if (world?.vendor) return this.#merchantName();
      const trainer = world?.trainer;
      if (!trainer) {
        // GossipFrame/TaxiFrame/BankFrame title the conversation, flight master or banker (NPC lane).
        const npc = liveFrameXmlInteractionNpc(world);
        if (npc === undefined || !world) return undefined;
        const talker = world.state.objects.get(npc);
        return (talker ? this.#targetNameFor(talker) : undefined) ?? world.names.get(npc)
          ?? liveFrameXmlGameObjectName(world, talker);
      }
      const object = world.state.objects.get(trainer.guid);
      return (object ? this.#targetNameFor(object) : undefined) ?? world.names.get(trainer.guid);
    }
    return this.#partyMember(unit)?.name ?? this.#targetNameFor(this.#unit(unit)) ?? this.arena.name(unit);
  }

  unitPvpName(unit: string): string | undefined {
    // The worn title around the name («Рядовой Игрок», Private Player), from any player object's public
    // PLAYER_CHOSEN_TITLE and sex byte; the bare name until the CharTitles catalog lands, and for
    // anything that is not a player. Nil only without a name: CharacterFrame would print "nil".
    const name = this.unitName(unit);
    return name === undefined ? undefined : this.titles.displayName(name, liveFrameXmlTitleWearer(this.#unit(unit)));
  }

  unitLevel(unit: string): number | undefined {
    const object = this.#unit(unit);
    return (object ? unitField.level(object) : undefined) ?? this.#partyStats(unit)?.level;
  }

  /**
   * `UnitClass` answers the merged localised class name and the dataset's `ChrClasses.Filename`.
   *
   * The token is the dataset's, not a compiled ten: a TSWoW class (HERO is id 13, ARCHAEOLOGIST
   * id 12 on this dataset) answered nil before, and stock PaperDollFrame_SetStat's unguarded
   * `strupper` (PaperDollFrame.lua:268-269) aborted the stat pane after «Сила» (strength) and printed
   * «Человек, nil 80-го уровня» ("Human, level 80 nil"). The dataset's own FrameXML carries rows for both tokens
   * (Constants.lua:54-97 RAID_CLASS_COLORS, CLASS_SORT_ORDER, CLASS_ICON_TCOORDS; WorldStateFrame.lua
   * CLASS_BUTTONS), so the real client with this dataset answers exactly these strings.
   * `ensureFrameXmlCreationNames` learns the list before the world boot; until it is learned a
   * custom class stays nil rather than receiving an invented token.
   */
  unitClass(unit: string): readonly [string, string] | undefined {
    const object = this.#unit(unit);
    if (object) {
      // Wow.exe 0x60fec0 asks for any unit (type mask 8), so a creature answers its own class too.
      // L3-review: → 0x72aab0 → 0x71a590 names a unit in view by its sex byte.
      const classId = unitField.classId(object);
      const token = classFileName(classId);
      return token === undefined ? undefined : [className(classId, femaleOf(unitField.gender(object))), token];
    }
    // 06.11 (9.05): out of sight, the name answer's class and sex (0x67d770: entry +0x148, +0x144).
    const cached = this.#nameDetails(unit);
    const cachedToken = cached && cached.classId !== 0 ? classFileName(cached.classId) : undefined;
    if (cached && cachedToken !== undefined) return [className(cached.classId, femaleOf(cached.gender)), cachedToken];
    // An arena opponent out of sight keeps the class the client saw (Blizzard_ArenaUI.lua:133-136).
    const arenaClass = this.arena.classId(unit);
    const arenaToken = arenaClass === undefined ? undefined : classFileName(arenaClass);
    return arenaToken === undefined || arenaClass === undefined ? undefined : [className(arenaClass), arenaToken];
  }

  /** `UnitRace` with the dataset's `ChrRaces.ClientFileString`, custom rows included. */
  unitRace(unit: string): readonly [string, string] | undefined {
    const object = this.#unit(unit);
    if (object) {
      // Wow.exe 0x60fd40: any unit, by its race byte; a creature's 0 is no ChrRaces row and answers nil.
      // L3-review: → 0x72aa70 → 0x71a4b0 names a unit in view by its sex byte.
      const raceId = unitField.race(object);
      const token = raceFileName(raceId);
      return token === undefined ? undefined : [raceName(raceId, femaleOf(unitField.gender(object))), token];
    }
    // 06.11 (9.05): out of sight, the name answer's race and sex (0x67d770: entry +0x140, +0x144).
    const cached = this.#nameDetails(unit);
    const token = cached && cached.race !== 0 ? raceFileName(cached.race) : undefined;
    return cached && token !== undefined ? [raceName(cached.race, femaleOf(cached.gender)), token] : undefined;
  }

  /** 06.11 (9.05): the name cache's race, sex and class for a unit token's GUID (a member out of sight, an arena slot). */
  #nameDetails(unit: string): { readonly race: number; readonly gender: number; readonly classId: number } | undefined {
    const guid = this.#unitGuid(unit);
    return guid === undefined ? undefined : this.#context.world()?.names?.details?.(guid);
  }

  /**
   * L3-review: the sex a name answer carried (the name cache's +0x144, which GetRaidRosterInfo
   * 0x573690 and GetFriendInfo 0x6b4130 read), else the sex byte of the player's object in view.
   */
  #nameFemale(guid: bigint): boolean | undefined {
    const world = this.#context.world();
    const cached = world?.names?.details?.(guid)?.gender;
    if (cached !== undefined) return femaleOf(cached);
    const object = world?.state.objects.get(guid);
    return object?.typeId === TYPEID_PLAYER ? femaleOf(unitField.gender(object)) : undefined;
  }

  unitSex(unit: string): number | undefined {
    const object = this.#unit(unit);
    if (object?.typeId !== TYPEID_PLAYER) return undefined;
    const gender = object ? unitField.gender(object) : undefined;
    // The wire counts 0 male / 1 female; the API counts 1 neuter / 2 male / 3 female.
    return gender === undefined ? undefined : gender + 2;
  }

  unitHealth(unit: string): number {
    const object = this.#unit(unit);
    return (object ? unitField.health(object) : undefined) ?? this.#partyStats(unit)?.health ?? 0;
  }

  unitHealthMax(unit: string): number {
    const object = this.#unit(unit);
    return (object ? unitField.maxHealth(object) : undefined) ?? this.#partyStats(unit)?.maxHealth ?? 0;
  }

  // 11.10: the type argument, the active player's other powers and the tenths of rage and runic
  // power, as Wow.exe 0x0060ed40/0x0060ef40 answer them (FrameXmlUnitPower.ts).
  unitPower(unit: string, powerType = FRAMEXML_DISPLAYED_POWER): number {
    const object = this.#unit(unit);
    const world = this.#context.world();
    // 3.41 (11.11): a dead unit's power unless 0x00512a30 keeps it (FrameXmlUnitPower.ts).
    const keepers: FrameXmlPowerKeepers = {
      selfGuid: this.#selfGuid(),
      object: (guid) => world?.state.objects.get(guid),
      groupMembers: () => (world?.group?.members ?? []).map((member) => member.guid),
      cachedPet: (member) => world?.partyStats.get(member)?.petGuid,
    };
    return (object ? frameXmlObjectPower(object, powerType, object.guid === this.#selfGuid(), false, keepers) : undefined)
      ?? frameXmlPartyPower(this.#partyStats(unit), powerType, false) ?? 0;
  }

  unitPowerMax(unit: string, powerType = FRAMEXML_DISPLAYED_POWER): number {
    const object = this.#unit(unit);
    return (object ? frameXmlObjectPower(object, powerType, object.guid === this.#selfGuid(), true) : undefined)
      ?? frameXmlPartyPower(this.#partyStats(unit), powerType, true) ?? 0;
  }

  unitPowerType(unit: string): readonly [number, string] | undefined {
    const object = this.#unit(unit);
    const type = (object ? unitField.powerType(object) : undefined) ?? this.#partyStats(unit)?.powerType;
    if (type === undefined) return undefined;
    return [type, FRAMEXML_POWER_TOKENS[type] ?? "MANA"];
  }

  /** Resolve the player faction from the authoritative 3.3.5 race id; unknown ids stay nil. */
  unitFactionGroup(unit: string): string | undefined {
    if (unit !== "player") return undefined;
    const player = this.#self();
    if (!player || player.typeId !== TYPEID_PLAYER) return undefined;
    const raceId = unitField.race(player);
    if (raceId === undefined) return undefined;
    if (ALLIANCE_RACE_IDS.has(raceId)) return "Alliance";
    if (HORDE_RACE_IDS.has(raceId)) return "Horde";
    return undefined;
  }

  /** 3.12e: the creature's sub-name line SetUnit writes under its name (FrameXmlUnitSubName.ts). */
  unitSubName(unit: string): string | undefined {
    const world = this.#context.world();
    return world ? frameXmlUnitSubName(this.#unit(unit), (entry, guid) => world.creatureTemplate(entry, guid)) : undefined;
  }

  /**
   * 5.28 (L6): the MASTER_LOOTER/LOOT lines SetUnit writes for a corpse SMSG_LOOT_LIST named
   * (FrameXmlLootOwnerTooltip.ts); a name not known yet is asked for and its line left out.
   */
  unitLootOwners(unit: string): readonly FrameXmlLootOwnerLine[] {
    const world = this.#context.world();
    const guid = this.#unit(unit)?.guid;
    if (!world || guid === undefined) return [];
    return frameXmlLootOwnerLines(world.lootOwnersByUnit?.get(guid), (owner) => {
      const name = world.names.get(owner) ?? world.group?.members.find((member) => member.guid === owner)?.name;
      if (name === undefined) world.requestName(owner);
      return name;
    });
  }

  /** 3.12 (04.10, L4): one unit tooltip waiting for a guild or a name (FrameXmlUnitTooltipExtras.ts). */
  readonly #unitAnswers = new FrameXmlUnitTooltipRefresh();

  /** 3.12 (04.10, L4): redraw a unit tooltip once its guild or a corpse's loot owner name comes (0x0061ddd0). */
  watchUnitAnswers(unit: string, redraw: () => void): (() => void) | undefined {
    const world = this.#context.world();
    const object = this.#unit(unit);
    if (!world || !object) return undefined;
    // 3.12 (13.10): also a summon's spell row on its way, and what the 4.04 lines asked the caches for.
    const waits: (() => boolean)[] = [];
    const spellWait = frameXmlSummonSpellWait(object, (id) => this.#context.spell(id) !== undefined);
    if (spellWait) waits.push(spellWait);
    const factsWait = this.#unitFactsWait?.guid === object.guid ? this.#unitFactsWait.ready : undefined;
    if (factsWait) waits.push(factsWait);
    const ready = frameXmlUnitPendingAnswers(world, object,
      this.unitIsDead(unit) ? world.lootOwnersByUnit?.get(object.guid) : undefined, waits);
    return ready ? this.#unitAnswers.watch(ready, redraw) : undefined;
  }

  /** 4.04 (13.10): what the last `unitTooltipFacts` still waits for from the caches (watchUnitAnswers adds it). */
  #unitFactsWait: { readonly guid: bigint; readonly ready: () => boolean } | undefined;

  /**
   * 4.04 (13.10): the world's answers for GameTooltip:SetUnit's level line, faction, PvP, RESURRECTABLE, beast lore,
   * racial leader and quest rows (FrameXmlUnitTooltipFacts.ts → glue/GlueUnitTooltip.ts). A creature, item or
   * quest record not cached yet is asked for, and the tooltip is drawn again when it comes (0x0061ddd0).
   */
  unitTooltipFacts(unit: string): GameTooltipUnitFacts | undefined {
    const world = this.#context.world();
    const object = this.#unit(unit);
    this.#unitFactsWait = undefined;
    // 4.04 (11.11): a group member out of view — its group record's level, PLAYER_OFFLINE or its zone.
    if (world && !object && this.#partyMember(unit)) {
      const stats = this.#partyStats(unit);
      const zone = stats?.zoneId ?? 0;
      return frameXmlFarMemberTooltipFacts({
        online: this.unitIsConnected(unit), level: this.unitLevel(unit), health: stats?.health,
        zoneName: zone > 0 ? this.#context.areaRecord?.(zone)?.name : undefined,
        raceName: this.unitRace(unit)?.[0], className: this.unitClass(unit)?.[0],
      });
    }
    if (!world || !object || (object.typeId !== TYPEID_UNIT && object.typeId !== TYPEID_PLAYER)) return undefined;
    const hooks = this.#context.unitTooltip;
    const entry = frameXmlCreatureEntry(object);
    const record = entry === undefined ? undefined : world.creatureTemplates.get(entry);
    const names = this.#context.creatureTypes?.table();
    const missingCreatures: number[] = [];
    const missingItems: number[] = [];
    const creatureName = (id: number): string | undefined => {
      const name = this.#context.creatureInfo?.(id)?.name ?? world.creatureTemplate?.(id)?.name;
      if (!name) missingCreatures.push(id);
      return name || undefined;
    };
    const itemName = (id: number): string | undefined => {
      const name = this.#context.itemInfo?.(id)?.name ?? (world.itemTemplate?.(id) ?? this.#itemTemplate(world, id))?.name;
      if (!name) missingItems.push(id);
      return name || undefined;
    };
    const rows: { entry: QuestLogEntry; template: QuestTemplate }[] = [];
    for (const row of this.questLog.list().rows) {
      const template = row.header ? undefined : world.questTemplates.get(row.entry.questId);
      if (!row.header && template) rows.push({ entry: row.entry, template });
    }
    const faction = hooks?.faction(object);
    const facts = frameXmlUnitTooltipFacts({
      object, self: this.#self(), record,
      level: {
        creatureTypeId: names ? frameXmlCreatureTypeId(object, record, names) : record?.found ? record.creatureType : undefined,
        creatureTypeName: names ? (id) => names.typeName(id) : undefined,
        playerRank: hooks?.playerRank(object),
        unitRank: this.#context.unitRankToPlayer?.(object),
        canAttack: hooks?.canAttack(object) ?? false,
        raceName: object.typeId === TYPEID_PLAYER ? this.unitRace(unit)?.[0] : undefined,
        className: object.typeId === TYPEID_PLAYER ? this.unitClass(unit)?.[0] : undefined,
      },
      factionRow: faction?.row, factionName: faction?.name,
      canAssist: hooks?.canAssist(object) ?? false,
      foods: this.#context.petFoods?.table(),
      petSpells: this.#context.petSpells?.table(), // 4.04 (11.11)
      quests: {
        rows, creatureName, itemName, itemCount: (id) => this.itemCount(id, false),
        // 4.04 (11.11): 0x005e0ea0's standing (base + earned, 0x005d05b0) and coinage checks.
        reputation: (factionId) => {
          const catalog = this.#context.reputationCatalog?.();
          if (!catalog) return undefined;
          const listId = Object.keys(catalog.factions).find((key) => catalog.factions[key]?.factionId === factionId);
          if (listId === undefined) return 0;
          return frameXmlReputationBase(world, catalog, Number(listId)) + (world.factions.get(Number(listId))?.standing ?? 0);
        },
        money: () => { const self = this.#self(); return self ? readField(self, "PLAYER_FIELD_COINAGE") : undefined; },
      },
    });
    if (missingCreatures.length > 0 || missingItems.length > 0) {
      const guid = object.guid;
      this.#unitFactsWait = {
        guid,
        ready: () => missingCreatures.some((id) => world.creatureTemplates.get(id)?.name)
          || missingItems.some((id) => this.#itemTemplate(world, id)?.name || this.#context.itemInfo?.(id)?.name),
      };
    }
    return facts;
  }

  /** 3.12 (04.10, L4): any player's guild line from the guild cache (FrameXmlUnitTooltipExtras.ts). */
  unitGuildName(unit: string): string | undefined {
    const world = this.#context.world();
    return world ? frameXmlUnitGuildName(world, this.#unit(unit)) : undefined;
  }

  /** 3.12 (04.10, L4): the UNITNAME_SUMMON_TITLE line's key and owner (FrameXmlUnitTooltipExtras.ts). */
  unitSummonTitle(unit: string): { readonly globalName: string; readonly ownerName: string | undefined } | undefined {
    const world = this.#context.world();
    return world ? frameXmlUnitSummonTitle(world, this.#unit(unit), {
      spellEffects: (id) => this.#context.spell(id)?.effects,
      // 3.12 (13.10): a stranger's summon names a row this page never loaded — ask for it (watchUnitAnswers redraws).
      requestSpell: (id) => this.#context.prefetchQuestMetadata?.([], [id], () => undefined),
      // 3.12 (13.10): 0x0071f300 with the form's creature type first, once the type table has landed.
      creatureTypeId: (object) => {
        const names = this.#context.creatureTypes?.table();
        const entry = frameXmlCreatureEntry(object);
        return names ? frameXmlCreatureTypeId(object, entry === undefined ? undefined : world.creatureTemplates.get(entry), names)
          : undefined;
      },
    }) : undefined;
  }

  /**
   * The client's own «can be skinned» tooltip line for `unit` (FrameXmlSkinnableTooltip.ts). A
   * template the realm does not have reads as no type flags — the client's empty cache record does
   * the same — and one still being queried gives no line yet.
   */
  unitSkinnableLine(unit: string, colorblind = false): FrameXmlSkinnableLine | undefined {
    const world = this.#context.world();
    const object = this.#unit(unit);
    if (!world || !object) return undefined;
    return frameXmlUnitSkinnableLine({
      object,
      player: this.#self(),
      templateFlags: (entry, guid) => {
        const template = world.creatureTemplate(entry, guid);
        return template === undefined ? undefined : template.found ? template.flags : 0;
      },
      knownSpells: world.knownSpells ?? [],
      spellRow: (id) => this.#context.spell(id),
      colorblind,
    });
  }

  /**
   * `GameTooltip:SetInventoryItem`'s third value (Wow.exe 0x0062e050): the player's own item's repair
   * price (FrameXmlRepair.ts); another unit's or an empty slot's is 0.
   */
  inventoryItemRepairCost(unit: string, slot: number): number {
    if (unit.toLowerCase() !== "player") return 0;
    return this.repair.itemRepairCost(this.#equipmentSlot("player", slot)?.item);
  }

  /** `GameTooltip:SetBagItem`'s second value (Wow.exe 0x0062f420), the same price for a bag item. */
  containerItemRepairCost(bagId: number, slot: number): number {
    return this.repair.itemRepairCost(this.#liveContainerSlot(bagId, slot)?.item);
  }

  unitClassification(unit: string): string | undefined {
    const object = this.#unit(unit);
    if (!object) return undefined;
    if (object.typeId === TYPEID_PLAYER) return "normal";
    if (object.typeId !== TYPEID_UNIT) return undefined;
    const entry = readField(object, "OBJECT_FIELD_ENTRY");
    const classification = entry === undefined
      ? undefined
      : this.#context.world()?.creatureTemplates.get(entry)?.classification;
    return classification === undefined ? undefined : CREATURE_CLASSIFICATIONS[classification] ?? "normal";
  }

  unitIsUnit(left: string, right: string): boolean {
    const l = this.#unitGuid(left);
    const r = this.#unitGuid(right);
    return l !== undefined && r !== undefined && l === r;
  }

  /** `UnitHasRelicSlot` (Wow.exe 0x611330): a player object whose class has a relic slot. */
  unitHasRelicSlot(unit: string): boolean {
    const object = this.#unit(unit);
    return object?.typeId === TYPEID_PLAYER && frameXmlClassHasRelicSlot(unitField.classId(object));
  }

  unitIsPlayer(unit: string): boolean {
    return this.#partyMember(unit) !== undefined || this.#unit(unit)?.typeId === TYPEID_PLAYER;
  }

  /** Party status carries connectivity even when the member's object is outside this grid. */
  unitIsConnected(unit: string): boolean {
    const member = this.#partyMember(unit);
    if (member) {
      const stats = this.#partyStats(unit);
      // `status` is present only when GROUP_UPDATE_STATUS was carried. If an older stats packet
      // is folded onto a new group snapshot, the roster's own online bit remains authoritative
      // until a fresh status field arrives.
      const status = stats && (stats.flags & GROUP_UPDATE_STATUS) !== 0 ? stats.status : undefined;
      return status === undefined ? member.online : (status & MEMBER_STATUS_ONLINE) !== 0;
    }
    // Connectivity has no separate bit in WorldObjectState; an object in range is connected.
    return this.#unit(unit) !== undefined;
  }

  unitIsDead(unit: string): boolean {
    const stats = this.#partyStats(unit);
    if (stats && (stats.flags & GROUP_UPDATE_STATUS) !== 0
      && stats.status !== undefined && (stats.status & MEMBER_STATUS_DEAD) !== 0) return true;
    const object = this.#unit(unit);
    return object !== undefined && isWorldObjectDead(object);
  }

  unitIsGhost(unit: string): boolean {
    const stats = this.#partyStats(unit);
    if (stats && (stats.flags & GROUP_UPDATE_STATUS) !== 0 && stats.status !== undefined) {
      return (stats.status & MEMBER_STATUS_GHOST) !== 0;
    }
    const object = this.#unit(unit);
    return object !== undefined && isPlayerGhost(object);
  }

  unitIsCorpse(unit: string): boolean {
    return this.unitIsDead(unit);
  }

  /**
   * Relation is intentionally neutral until FactionTemplate.dbc is supplied. The world carries
   * only each object's template id, and `LiveWorldSeamContext` cannot reach `game.factions` without
   * changing the mount contract; inventing hostility from creature/player type would be unsafe.
   */
  #reaction(left: string, right: string): number | undefined {
    const l = this.#unit(left);
    const r = this.#unit(right);
    if (!l || !r) return undefined;
    if (l.guid === r.guid) return REACTION_FRIENDLY;
    // The actual mount currently has no resolver in its LiveWorldSeamContext, so this remains a
    // neutral/unknown answer there. A host with FactionTemplate.dbc can provide the exact relation
    // without making the seam guess from player-vs-creature type.
    return this.#context.reaction?.(l, r);
  }

  unitIsFriend(left: string, right: string): boolean {
    return this.#reaction(left, right) === REACTION_FRIENDLY;
  }

  unitIsEnemy(left: string, right: string): boolean {
    return this.#reaction(left, right) === REACTION_HOSTILE;
  }

  unitCanAttack(left: string, right: string): boolean {
    const reaction = this.#reaction(left, right);
    // A known neutral unit is attackable; an unresolved relation is not safe to act on.
    return reaction !== undefined && reaction !== REACTION_FRIENDLY;
  }

  unitPlayerControlled(unit: string): boolean {
    return this.unitIsPlayer(unit);
  }

  unitIsPVP(unit: string): boolean {
    const member = this.#partyMember(unit);
    // GroupMember.status is the server's authoritative PvP bit and remains available for an
    // out-of-range party slot; do not require a world object just to answer this PartyFrame edge.
    if (member) return (member.status & MEMBER_STATUS_PVP) !== 0;
    const object = this.#unit(unit);
    return object !== undefined && (unitField.pvpFlags(object) ?? 0) !== 0;
  }

  /**
   * 3.23B, Wow.exe 0x60cfb0: a unit in sight answers UNIT_BYTE2_FLAG_FFA_PVP (0x04) of
   * UNIT_FIELD_BYTES_2 byte 1; a party or raid member out of sight answers the group cache's
   * MEMBER_STATUS_PVP_FFA (0x10, Group.h:66).
   */
  unitIsPVPFreeForAll(unit: string): boolean {
    const object = this.#unit(unit);
    if (object) return ((unitField.pvpFlags(object) ?? 0) & 0x04) !== 0;
    const member = this.#partyMember(unit);
    if (!member) return false;
    const status = this.#context.world()?.partyStats.get(member.guid)?.status ?? member.status;
    return (status & MEMBER_STATUS_PVP_FFA) !== 0;
  }

  unitIsTapped(unit: string): boolean {
    const object = this.#unit(unit);
    return object !== undefined && ((unitField.dynamicFlags(object) ?? 0) & UNIT_DYNFLAG_TAPPED) !== 0;
  }

  unitIsTappedByPlayer(unit: string): boolean {
    const object = this.#unit(unit);
    return object !== undefined
      && ((unitField.dynamicFlags(object) ?? 0) & UNIT_DYNFLAG_TAPPED_BY_PLAYER) !== 0;
  }

  /** The all-threat-list bit is not represented by the current UNIT_DYNAMIC_FLAGS accessor. */
  unitIsTappedByAllThreatList(): boolean {
    return false;
  }

  unitSelectionColor(unit: string): readonly [number, number, number] | undefined {
    if (!this.unitExists(unit)) return undefined;
    // 5.05 (12.10): Wow.exe 0x0060da00 → 0x00521bf0 colours by the unit's view of the player (0x007251c0(unit,
    // player)), not the player's view UnitReaction("player", unit) gives (was `#reaction("player", unit)`).
    const object = this.#unit(unit);
    // 5.05 (11.11): a unit the player does not control takes 0x00bd0c94's row by its rank — Unfriendly orange
    // (FrameXmlSelectionColor.ts).
    const rank = object !== undefined && object.guid !== this.#selfGuid() // 5.05 (11.11)
      && ((unitField.flags(object) ?? 0) & UNIT_FLAG_PLAYER_CONTROLLED) === 0 ? this.#context.unitRankToPlayer?.(object) : undefined; // 5.05 (11.11)
    if (rank !== undefined) return frameXmlSelectionColorOfRank(rank); // 5.05 (11.11)
    const reaction = object !== undefined && this.#context.unitReactionToPlayer !== undefined
      && object.guid !== this.#selfGuid()
      ? this.#context.unitReactionToPlayer(object) : this.#reaction(unit, "player"); // 5.05 (12.10)
    return reaction === REACTION_HOSTILE
      ? [1, 0, 0]
      : reaction === REACTION_FRIENDLY ? [0, 1, 0] : [1, 1, 0];
  }

  unitXP(unit: string): number {
    const player = this.player(unit);
    return (player ? playerFields.experience(player) : 0) ?? 0;
  }

  unitXPMax(unit: string): number {
    const player = this.player(unit);
    return (player ? playerFields.nextLevelExperience(player) : 0) ?? 0;
  }

  money(): number {
    return this.#currentMoney() ?? 0;
  }

  comboPoints(source: string, target: string): number {
    const world = this.#context.world();
    if (source !== "player" || this.#selfGuid() === undefined || !world) return 0;
    const targetGuid = this.#unitGuid(target);
    const combo = world.comboPoints;
    return targetGuid !== undefined && combo?.guid === targetGuid
      ? Math.max(0, Math.min(5, Math.trunc(combo.points))) : 0;
  }

  bankSlots(): readonly [number, boolean] | undefined {
    const world = this.#context.world();
    if (!world || typeof world.state.objects?.get !== "function") return undefined;
    // The one byte `playerInventory(...).bankBagSlotsBought` reads, without building the three
    // hundred slots around it: `#reconcileBankSlots` asks on every store flush.
    const guid = world.state.selfGuid;
    const player = guid === undefined ? undefined : world.state.objects.get(guid);
    const bought = player ? readByte(player, "PLAYER_BYTES_2", 2) ?? 0 : undefined;
    return bought !== undefined && Number.isInteger(bought) && bought >= 0 && bought <= BANK_BAG_SLOTS
      ? [bought, bought === BANK_BAG_SLOTS] : undefined;
  }

  bankSlotCost(bought: number): number | undefined {
    if (!Number.isInteger(bought) || bought < 0 || bought >= BANK_BAG_SLOTS) return undefined;
    const price = this.#context.bankSlotPrice?.(bought);
    return price !== undefined && Number.isSafeInteger(price) && price >= 0 ? price : undefined;
  }

  buyBankSlot(): void {
    const world = this.#context.world();
    const slots = this.bankSlots();
    if (world?.bankerGuid !== undefined && slots && !slots[1]) world.buyBankSlot();
  }

  closeBankFrame(): void { this.#context.world()?.closeBank(); }

  partyMemberCount(): number {
    const group = this.#context.world()?.group;
    return group && (group.groupType & GROUPTYPE_RAID) === 0
      ? Math.min(4, group.members.length)
      : 0;
  }

  /**
   * `GetNumRaidMembers` counts the player, as the client does: stock walks `raid1..N` and
   * `GetRaidRosterInfo(1..N)` expecting to meet the player there (PlayerFrame.lua:473-491, the
   * «Группа N» (group N) indicator). SMSG_GROUP_LIST never lists its receiver (Group::SendUpdateToPlayer), so
   * the player is the one after the listed members — FrameXmlRaid's row order and `raid<N>` here.
   */
  raidMemberCount(): number {
    const world = this.#context.world();
    const group = world?.group;
    if (!group || (group.groupType & GROUPTYPE_RAID) === 0) return 0;
    return group.members.length + (this.#raidSelfIndex(world) === undefined ? 0 : 1);
  }

  /** The player's `raid<i>` index when the list left the player out (never listed on the wire). */
  #raidSelfIndex(world: WorldClient | undefined): number | undefined {
    const self = world?.state.selfGuid;
    const members = world?.group?.members;
    if (self === undefined || self === 0n || !members) return undefined;
    for (const member of members) if (member.guid === self) return undefined;
    return members.length + 1;
  }

  isPartyLeader(): boolean {
    const world = this.#context.world();
    const group = world?.group;
    const selfGuid = world?.state.selfGuid;
    return group !== undefined
      && selfGuid !== undefined
      && selfGuid !== 0n
      && group.leaderGuid === selfGuid;
  }

  lootMethod(): FrameXmlLootMethod | undefined {
    const world = this.#context.world();
    return frameXmlLootMethod(world?.group, world?.state.selfGuid);
  }

  lootThreshold(): number {
    return this.#context.world()?.group?.lootThreshold ?? 0;
  }

  setLootMethod(method: string, master: string | undefined, threshold: number | undefined): void {
    const world = this.#context.world();
    const group = world?.group;
    const entry = Object.entries(FRAMEXML_LOOT_METHODS).find(([, token]) => token === method);
    if (!world || !group || !entry || !this.isPartyLeader() || (group.groupType & GROUPTYPE_LFG) !== 0) return;
    const value = Number(entry[0]);
    const quality = threshold ?? group.lootThreshold;
    // HandleLootMethodOpcode accepts uncommon through artifact, and checks the master is a member.
    if (!Number.isInteger(quality) || quality < 2 || quality > 6) return;
    let masterGuid = 0n;
    if (value === LOOT_METHOD_MASTER) {
      if (!master) return;
      const name = master.toLocaleLowerCase();
      const selfGuid = world.state.selfGuid;
      if (master === "player" || this.unitName("player")?.toLocaleLowerCase() === name) {
        masterGuid = selfGuid ?? 0n;
      } else {
        const member = this.#partyMember(master) ?? group.members.find((candidate) => candidate.name.toLocaleLowerCase() === name);
        masterGuid = member?.guid ?? 0n;
      }
      if (masterGuid === 0n) return;
    }
    world.setLootMethod(value, masterGuid, quality);
  }

  setLootThreshold(threshold: number): void {
    const world = this.#context.world();
    const group = world?.group;
    if (!world || !group || !this.isPartyLeader() || (group.groupType & GROUPTYPE_LFG) !== 0
      || FRAMEXML_LOOT_METHODS[group.lootMethod] === undefined
      || !Number.isInteger(threshold) || threshold < 2 || threshold > 6) return;
    world.setLootMethod(group.lootMethod, group.masterLooterGuid, threshold);
  }

  partyMember(index: number): string | undefined {
    if (!Number.isInteger(index) || index < 1 || index > 4) return undefined;
    const group = this.#context.world()?.group;
    if (!group || (group.groupType & GROUPTYPE_RAID) !== 0) return undefined;
    return group.members[index - 1]?.name;
  }

  /**
   * `TargetUnit(unit or name[, exactMatch])`. A unit token selects that unit, or nothing when it is
   * absent. Anything else is a name, as stock `/target Name` (`SecureCmdList.TARGET`,
   * ChatFrame.lua:1143-1150) and `/targetexact` (`TargetUnit(target, 1)`, :1153-1160) pass it: the
   * nearest visible player or creature whose displayed name — `UnitName`'s own answer, so an
   * unnamed row never matches — is that name, case-insensitively. Without `exactMatch` a name that
   * only begins with the text counts too, after every whole-name match. That the partial match is a
   * prefix rather than a substring is this client's reading, not a measurement of the original.
   */
  targetUnit(unit: string, exactMatch = false): void {
    const world = this.#context.world();
    if (!world) return;
    const guid = this.#unitGuid(unit);
    if (guid !== undefined && guid !== 0n) {
      world.selectTarget(guid);
      return;
    }
    if (FRAMEXML_UNIT_TOKEN.test(unit)) return;
    const found = this.#nearestNamed(unit, exactMatch);
    if (found !== undefined) world.selectTarget(found);
  }

  /** The nearest in-range player or creature called `name` (see {@link targetUnit}). */
  #nearestNamed(name: string, exactMatch: boolean): bigint | undefined {
    const world = this.#context.world();
    const wanted = name.trim().toLocaleLowerCase();
    const objects = world?.state.objects;
    if (!world || !wanted || typeof objects?.values !== "function") return undefined;
    const origin = this.#self()?.position;
    let best: { guid: bigint; whole: boolean; distance: number } | undefined;
    for (const object of objects.values()) {
      if (object.typeId !== TYPEID_PLAYER && object.typeId !== TYPEID_UNIT) continue;
      const shown = this.#targetNameFor(object)?.toLocaleLowerCase();
      if (!shown) continue;
      const whole = shown === wanted;
      if (!whole && (exactMatch || !shown.startsWith(wanted))) continue;
      const position = object.guid === world.state.selfGuid ? origin : object.position;
      // A row the world has no position for is not somewhere the player can see.
      if (!position) continue;
      const distance = origin
        ? Math.hypot(position.x - origin.x, position.y - origin.y, position.z - origin.z) : 0;
      if (!best || (whole && !best.whole) || (whole === best.whole && distance < best.distance)) {
        best = { guid: object.guid, whole, distance };
      }
    }
    return best?.guid;
  }

  unitIsVisible(unit: string): boolean {
    return this.#unit(unit) !== undefined;
  }

  /** 11.02-IF: `UNIT_FLAG_POSSESSED` on the unit (Wow.exe 0x0060d860; FrameXmlPossess.ts). */
  unitIsPossessed(unit: string): boolean {
    return this.possess.unitIsPossessed(unit);
  }

  /** 3.36 (L14): Wow.exe 0x005d3b00 — the pet's UNIT_FIELD_POWER5 against PetPersonality row 1 (FrameXmlPetHappiness.ts). */
  petHappiness(): readonly [number | undefined, number] {
    return frameXmlPetHappiness(this.#pet(), (guid) => this.#context.world()?.state.objects.get(guid));
  }

  hasPetUI(): readonly [boolean, boolean] {
    // L15 5.05: Wow.exe 0x005d3960 → 0x0071b630 — a pet number gives the page, a hunter creator the
    // hunter's flag (FrameXmlHasPetUI.ts); the abandon byte (FrameXmlStable.ts) is PetCanBeAbandoned's.
    return frameXmlHasPetUI(this.#pet(), (guid) => this.#context.world()?.state.objects.get(guid)); // L15 5.05
  }

  /** 05.10-petfood: `GetPetFoodTypes()`, Wow.exe 0x005d3bd0 — the hunter pet's diet names (FrameXmlPetFood.ts). */
  petFoodTypes(): readonly string[] { // 05.10-petfood
    const world = this.#context.world();
    const pet = this.#pet();
    const entry = pet ? frameXmlCreatureEntry(pet) : undefined;
    const template = entry === undefined ? undefined : world?.creatureTemplates.get(entry);
    const family = template && template.found !== false ? template.creatureFamily : undefined;
    return frameXmlPetFoodTypes(pet, (guid) => world?.state.objects.get(guid), family, this.#context.petFoods?.table());
  } // 05.10-petfood

  /** `PetCanBeAbandoned`: the pet's UNIT_CAN_BE_ABANDONED flag — a hunter pet's (FrameXmlStable.ts). */
  petCanBeAbandoned(): boolean {
    return frameXmlHunterPet(this.#pet());
  }

  /** `PetCanBeRenamed`: the pet's UNIT_CAN_BE_RENAMED flag, cleared once a hunter pet has been named. */
  petCanBeRenamed(): boolean {
    return frameXmlPetCanBeRenamed(this.#pet());
  }

  /** `PetAbandon()`: CMSG_PET_ABANDON; the realm takes the bar down with the packet that follows. */
  petAbandon(): void {
    this.#context.world()?.abandonPet?.();
  }

  /** `PetRename(name)`: CMSG_PET_RENAME without declined forms, the stock popup's own call. */
  petRename(name: string): void {
    this.#context.world()?.renamePet?.(name);
  }

  /** Return the filtered 1-based player aura without exposing the server's raw slot number. */
  #playerAura(index: number, filter: string | undefined): ActiveAura | undefined {
    if (!Number.isInteger(index) || index <= 0
      || (filter !== "HELPFUL" && filter !== "HARMFUL")) return undefined;
    const world = this.#context.world();
    const selfGuid = world?.state.selfGuid;
    if (!world || selfGuid === undefined || typeof world.aurasFor !== "function") return undefined;
    let filteredIndex = 0;
    // 3.68 (11.11): CancelUnitBuff's index is UnitBuff's, through the same list (0x00804220 → 0x0072C9B0).
    for (const aura of this.#auraOrder.order(selfGuid, world.aurasFor(selfGuid), this.#auraOrderRules)) {
      if (!this.#auraCounted(aura, filter)) continue;
      filteredIndex += 1;
      if (filteredIndex === index) return aura;
    }
    return undefined;
  }

  /**
   * 5.20, Wow.exe 0x00542263: learning a spell whose first effect is STEAL_BENEFICIAL_BUFF (126)
   * aimed at an enemy (ImplicitTargetA 6) sets the player's steal mask to the SpellDispelType row's
   * Mask for its misc value, or `1 << misc` when that Mask is 0 — on this dataset only row 7
   * («Все», "all", Mask 0x1e) has one; Spellsteal (30449) names 1, Magic, so the mask is 2.
   * Zero for everyone else, which makes isStealable false for them (0x0053d680 tests it first).
   * Cached by the world's knownSpells array (replaced, never mutated) once every row has arrived.
   */
  #stealMask(): number {
    const known = this.#context.world()?.knownSpells;
    if (!Array.isArray(known)) return 0;
    if (known === this.#stealMaskKnown) return this.#stealMaskValue;
    let mask = 0;
    let complete = true;
    for (const entry of known) {
      const metadata = this.#context.spell(entry.id);
      if (!metadata) {
        complete = false;
        continue;
      }
      if (metadata.effects?.[0] !== 126 || metadata.implicitTargetA?.[0] !== 6) continue;
      const misc = metadata.effectMiscValue[0] ?? 0;
      mask = misc === 7 ? 0x1e : misc >= 0 && misc < 32 ? (1 << misc) >>> 0 : 0;
    }
    if (complete) {
      this.#stealMaskKnown = known;
      this.#stealMaskValue = mask;
    }
    return mask;
  }

  #stealMaskKnown: unknown;
  #stealMaskValue = 0;

  /**
   * UnitAura's isStealable, Wow.exe 0x0053d680: the player has a steal mask and can attack the
   * unit, the aura is not negative (flag 0x80), the spell is not passive (ATTR0 0x40), no active
   * effect (aura flag bits 0-2) applies aura 27, 35, 65, 119, 128, 129 or 143 (0x0076bed0), the
   * spell is not channeled (ATTR1 0x44) nor NOT_STEALABLE (ATTR4 0x40), and `1 << DispelType` is in
   * the mask. Rows from a gateway older than `/dbc/spells?v=15` have no DispelType: false.
   */
  #auraStealable(aura: ActiveAura, metadata: SpellMetadata | undefined, unit: string | undefined): boolean {
    const dispelType = metadata?.dispelType;
    if (unit === undefined || unit === "player" || dispelType === undefined || dispelType <= 0 || dispelType >= 32) return false;
    if ((aura.flags & AURA_FLAGS.negative) !== 0 || metadata?.passive) return false;
    const attributes = metadata?.attributes;
    if (!attributes || ((attributes[1] ?? 0) & 0x44) !== 0 || ((attributes[4] ?? 0) & 0x40) !== 0) return false;
    for (let effect = 0; effect < 3; effect++) {
      if ((aura.flags & (1 << effect)) === 0) continue;
      const type = metadata.effectAura[effect] ?? 0;
      if (type === 27 || type === 35 || type === 65 || type === 119 || type === 128 || type === 129 || type === 143) return false;
    }
    // The unit test before the mask, as 0x0053d680 orders it (0x00729740 first): a friendly target's
    // buffs never walk the known spells, which #stealMask does again while any row is missing.
    if (!this.unitCanAttack("player", unit)) return false;
    const mask = this.#stealMask();
    return mask !== 0 && ((1 << dispelType) & mask) !== 0;
  }

  /** Translate one world aura to the exact 3.3.5 UnitAura tuple. */
  #auraInfo(aura: ActiveAura, unit?: string): FrameXmlAuraInfo {
    const metadata = this.#context.spell(aura.spellId);
    // The packet's `duration` is the remaining duration at receipt; UnitAura's duration is the
    // full duration. `maxDuration` is therefore the authoritative numerator when present.
    const fullDuration = aura.maxDuration ?? aura.duration;
    const duration = fullDuration === undefined ? 0 : Math.max(0, fullDuration) / 1000;
    const pumpNow = this.#pump?.now() ?? 0;
    const expirationTime = duration > 0 && aura.expiresAt !== undefined
      ? pumpNow + (aura.expiresAt - this.#context.monotonic()) / 1000
      : 0;
    const world = this.#context.world();
    const selfGuid = world?.state.selfGuid;
    const unitCaster = (aura.casterGuid === selfGuid
      || (aura.casterGuid === undefined && (aura.flags & AURA_FLAGS.caster) !== 0))
      ? "player"
      : aura.casterGuid !== undefined && aura.casterGuid === this.#targetGuid
        ? "target"
        : aura.casterGuid !== undefined && aura.casterGuid === this.#focusGuid
          ? "focus"
          : aura.casterGuid !== undefined && aura.casterGuid === this.#targetTargetGuid
            ? "targettarget"
            : aura.casterGuid !== undefined && aura.casterGuid === this.#petGuid
              ? "pet"
              : undefined;
    return [
      metadata?.name ?? `Заклинание ${aura.spellId}`,
      metadata?.rank ?? "",
      metadata?.iconPath ?? "",
      aura.applications,
      // 5.20, Wow.exe 0x006147c0: SpellDispelType.InternalName where ImmunityPossible is set
      // ("Magic", "Curse", "Disease", "Poison", "" for Enrage) — resolved by the gateway.
      metadata?.debuffType,
      duration,
      expirationTime,
      unitCaster,
      this.#auraStealable(aura, metadata, unit),
      // shouldConsolidate: SPELL_ATTR7_CONSOLIDATED_RAID_BUFF (AttributesExG 0x10000000), the
      // bit 0x006147c0 reads at record +0x2c.
      ((metadata?.attributes?.[7] ?? 0) & 0x10000000) !== 0,
      aura.spellId,
    ];
  }

  /**
   * A primitive signature for the existing throttled poll. It includes metadata because the DBC
   * row can arrive after the aura packet; a changed name/rank/icon therefore gets one redraw too.
   */
  #auraShapeSignature(
    unit: "player" | "target" | "focus" | "targettarget" | "pet" = "player",
  ): string {
    const world = this.#context.world();
    const guid = unit === "player" ? world?.state.selfGuid
      : unit === "target" ? this.#target()?.guid
        : unit === "focus" ? this.#focus()?.guid
          : unit === "targettarget" ? this.#targetTarget()?.guid
            : this.#pet()?.guid;
    if (!world || guid === undefined || typeof world.aurasFor !== "function") return "";
    return world.aurasFor(guid).map((aura) => {
      const metadata = this.#context.spell(aura.spellId);
      return [
        aura.slot,
        aura.spellId,
        aura.flags,
        aura.casterLevel,
        aura.applications,
        aura.casterGuid ?? "",
        aura.maxDuration ?? "",
        aura.duration ?? "",
        aura.expiresAt ?? "",
        metadata?.name ?? `Заклинание ${aura.spellId}`,
        metadata?.rank ?? "",
        metadata?.iconPath ?? "",
        metadata?.debuffType ?? "\u0003",
      ].join("\u0001");
    }).join("\u0002");
  }

  // ---- unit auras -------------------------------------------------------

  unitAura(unit: string, index: number, filter: string | undefined): FrameXmlAuraInfo | undefined {
    const partyAura = this.#partyAura(unit, index, filter);
    if (partyAura !== undefined) return this.#auraInfo(partyAura, unit);
    if (unit !== "player" && unit !== "target" && unit !== "focus"
      && unit !== "targettarget" && unit !== "pet") return undefined;
    const aura = this.#unitAura(unit, index, filter);
    return aura === undefined ? undefined : this.#auraInfo(aura, unit);
  }

  /**
   * 3.43 (11.11): the slot `unitAura` reads, for GameTooltip:SetUnitAura — its caster level and count bytes, which
   * Wow.exe 0x00625f00 hands 0x00625350 (0x0061f890, 0x0061f8d0) for the description's level and stack multiplier.
   */
  unitAuraSlot(unit: string, index: number, filter: string | undefined):
    { readonly casterLevel: number; readonly applications: number } | undefined {
    const aura = this.#partyAura(unit, index, filter) ?? (unit === "player" || unit === "target" || unit === "focus"
      || unit === "targettarget" || unit === "pet" ? this.#unitAura(unit, index, filter) : undefined);
    return aura === undefined ? undefined : { casterLevel: aura.casterLevel, applications: aura.applications };
  }

  unitBuff(unit: string, index: number): FrameXmlAuraInfo | undefined {
    return this.unitAura(unit, index, "HELPFUL");
  }

  unitDebuff(unit: string, index: number): FrameXmlAuraInfo | undefined {
    return this.unitAura(unit, index, "HARMFUL");
  }

  /** 3.68 (11.11): each unit's aura list in Wow.exe's order (world/AuraOrder.ts). */
  readonly #auraOrder = new AuraOrder();
  #summonedEntriesBook: unknown;
  #summonedEntriesSize = -1;
  #summonedEntries = new Set<number>();

  /** 3.68 (11.11): what the order asks — 0x0053D580, 0x0053BD70 and 0x0053D750 over this seam's world. */
  readonly #auraOrderRules: AuraOrderRules = ((): AuraOrderRules => {
    const seam = this;
    const guidAt = (object: WorldObjectState | undefined, field: { readonly offset: number }): bigint => {
      const low = object?.fields.get(field.offset) ?? 0;
      const high = object?.fields.get(field.offset + 1) ?? 0;
      return (BigInt(high >>> 0) << 32n) | BigInt(low >>> 0);
    };
    const either = (object: WorldObjectState | undefined, first: { readonly offset: number }, second: { readonly offset: number }) => {
      const value = guidAt(object, first);
      return value !== 0n ? value : guidAt(object, second);
    };
    const knows = (spellId: number): boolean => {
      const world = seam.#context.world();
      return (Array.isArray(world?.knownSpells) && world.knownSpells.some((known) => known.id === spellId))
        || world?.petSpells?.spells?.some((known) => known.spellId === spellId) === true;
    };
    return {
      listed: (aura) => auraListed(aura, seam.#context.spell(aura.spellId), seam.#context.world()?.state.selfGuid, seam.#pet()?.guid,
        seam.#auraVision()), // 3.68 (15.11)
      own: (caster) => {
        const world = seam.#context.world();
        const self = world?.state.selfGuid;
        if (self === undefined) return false;
        if (caster === self) return true;
        const unit = world?.state.objects.get(caster);
        return either(unit, UPDATE_FIELDS.UNIT_FIELD_CHARM, UPDATE_FIELDS.UNIT_FIELD_SUMMON) === self
          || either(unit, UPDATE_FIELDS.UNIT_FIELD_CHARMEDBY, UPDATE_FIELDS.UNIT_FIELD_CREATEDBY) === self;
      },
      bookSpell: (spellId) => (knows(spellId) ? seam.#context.spell(spellId)?.effects : undefined),
      summonedCaster: (caster) => {
        const world = seam.#context.world();
        const unit = world?.state.objects.get(caster);
        if (!world || !unit || unit.typeId !== TYPEID_UNIT) return false;
        if (either(unit, UPDATE_FIELDS.UNIT_FIELD_CHARMEDBY, UPDATE_FIELDS.UNIT_FIELD_CREATEDBY) === 0n) return false;
        return seam.#playerSummonedEntries().has(entryOf(unit));
      },
    };
  })();

  /** 3.68 (11.11): 0x00542030's list — Effect 28 or 56's EffectMiscValue of each spell in the player's book. */
  #playerSummonedEntries(): ReadonlySet<number> {
    const world = this.#context.world();
    const book = Array.isArray(world?.knownSpells) ? world.knownSpells : [];
    if (this.#summonedEntriesBook !== book || this.#summonedEntriesSize !== book.length) {
      const entries = new Set<number>();
      let complete = true;
      for (const known of book) {
        const spell = this.#context.spell(known.id);
        if (!spell) { complete = false; continue; }
        const effect = spell.effects?.[0];
        const entry = spell.effectMiscValue[0] ?? 0;
        if ((effect === 28 || effect === 56) && entry !== 0) entries.add(entry);
      }
      // Kept only once every row is in: a row that lands later may yet add an entry.
      if (complete) { this.#summonedEntriesBook = book; this.#summonedEntriesSize = book.length; }
      this.#summonedEntries = entries;
    }
    return this.#summonedEntries;
  }

  /** 05.11 (3.68): whether UnitAura's index counts this aura: the list of AuraListed.ts, then the negative bit alone (Wow.exe 0x0072CAA8). */
  #auraCounted(aura: ActiveAura, filter: string): boolean {
    if (((aura.flags & AURA_FLAGS.negative) !== 0) !== (filter === "HARMFUL")) return false;
    return auraListed(aura, this.#context.spell(aura.spellId), this.#context.world()?.state.selfGuid, this.#pet()?.guid,
      this.#auraVision()); // 3.68 (15.11)
  }

  /** 3.68 (15.11): the active player's PLAYER_FIELD_BYTES2 byte 3 (0x004F72E0); undefined without one (AuraListed.ts). */
  #auraVision(): number | undefined {
    const self = this.#self();
    return self ? ((readField(self, "PLAYER_FIELD_BYTES2") ?? 0) >>> 24) & 0xff : undefined;
  }

  /** Return a filtered aura for either supported unit; UnitBuff/UnitDebuff bind fixed filters. */
  #unitAura(
    unit: "player" | "target" | "focus" | "targettarget" | "pet",
    index: number,
    filter: string | undefined,
  ): ActiveAura | undefined {
    if (!Number.isInteger(index) || index <= 0
      || (filter !== "HELPFUL" && filter !== "HARMFUL")) return undefined;
    const world = this.#context.world();
    const guid = unit === "player" ? world?.state.selfGuid
      : unit === "target" ? this.#target()?.guid
        : unit === "focus" ? this.#focus()?.guid
          : unit === "targettarget" ? this.#targetTarget()?.guid
            : this.#pet()?.guid;
    if (!world || guid === undefined || typeof world.aurasFor !== "function") return undefined;
    let filteredIndex = 0;
    for (const aura of this.#auraOrder.order(guid, world.aurasFor(guid), this.#auraOrderRules)) { // 3.68 (11.11)
      if (!this.#auraCounted(aura, filter)) continue;
      filteredIndex += 1;
      if (filteredIndex === index) return aura;
    }
    return undefined;
  }

  /**
   * Resolve only an in-range party object's authoritative ActiveAura rows.
   *
   * PartyMemberStats.auras are group-update rows, not ActiveAura rows: their flags have a
   * different protocol meaning and carry no application count/caster/duration fields.  In
   * particular, an out-of-range stats row cannot truthfully answer UnitBuff versus UnitDebuff,
   * so leave that query nil until the object enters range and `aurasFor` has authoritative flags.
   */
  #partyAura(unit: string, index: number, filter: string | undefined): ActiveAura | undefined {
    if (!Number.isInteger(index) || index <= 0
      || (filter !== "HELPFUL" && filter !== "HARMFUL")) return undefined;
    const member = this.#partyMember(unit);
    const world = this.#context.world();
    if (!member || !world) return undefined;
    if (!this.#partyObject(unit) || typeof world.aurasFor !== "function") return undefined;
    const auras = this.#auraOrder.order(member.guid, world.aurasFor(member.guid), this.#auraOrderRules); // 3.68 (11.11)
    let filteredIndex = 0;
    for (const aura of auras) {
      if (aura.spellId <= 0) continue;
      if (!this.#auraCounted(aura, filter)) continue;
      filteredIndex += 1;
      if (filteredIndex === index) return aura;
    }
    return undefined;
  }

  cancelUnitBuff(unit: string, index: number, filter: string | undefined): void {
    if (unit !== "player" || filter !== "HELPFUL") return;
    const aura = this.#playerAura(index, filter);
    if (aura === undefined) return;
    // Native BuffFrame only permits cancelling a resolved, non-passive spell. Keep unknown
    // metadata visible through UnitAura's fallback, but do not turn an unresolved row into an
    // unsafe cancel request.
    const metadata = this.#context.spell(aura.spellId);
    if (metadata?.passive !== false) return;
    this.#context.world()?.cancelAura(aura.spellId);
  }

  unitCastingInfo(unit: string): FrameXmlCastingInfo | undefined {
    return unit === "player" || unit === "target" || unit === "focus"
      || unit === "targettarget" || unit === "pet"
      ? this.#castInfo(unit, false) as FrameXmlCastingInfo | undefined
      : this.arena.castInfo(unit, false) as FrameXmlCastingInfo | undefined;
  }

  unitChannelInfo(unit: string): FrameXmlChannelInfo | undefined {
    return unit === "player" || unit === "target" || unit === "focus"
      || unit === "targettarget" || unit === "pet"
      ? this.#castInfo(unit, true) as FrameXmlChannelInfo | undefined
      : this.arena.castInfo(unit, true) as FrameXmlChannelInfo | undefined;
  }

  // ---- character skills -----------------------------------------------

  #allSkillRows(): readonly FrameXmlSkillRow[] {
    return this.#skillResolvers.skillRows();
  }

  #visibleSkillRows(): readonly FrameXmlSkillRow[] {
    const visible: FrameXmlSkillRow[] = [];
    let collapsed = false;
    for (const row of this.#allSkillRows()) {
      if (row.kind === "header") {
        collapsed = this.#collapsedSkillCategories.has(row.categoryId);
        visible.push(row);
      } else if (!collapsed) {
        visible.push(row);
      }
    }
    return visible;
  }

  #skillShapeSignature(): string {
    const rows = this.#visibleSkillRows();
    return rows.map((row) => row.kind === "header"
      ? `h:${row.categoryId}:${this.#collapsedSkillCategories.has(row.categoryId) ? 0 : 1}:${row.name}`
      : `s:${row.skillId}:${row.step}:${row.skillRank}:${row.numTempPoints}:${row.skillModifier}:${row.skillMaxRank}:${row.name}`
    ).join("|");
  }

  #publishSkillLinesChanged(force = false): void {
    const next = this.#skillShapeSignature();
    if (!force && next === this.#skillSignature) return;
    this.#skillSignature = next;
    if (this.#pump) this.#pump.fire(FRAMEXML_SEAM_EVENTS.skillLinesChanged);
  }

  skillLineCount(): number {
    return this.#visibleSkillRows().length;
  }

  skillLineInfo(index: number): FrameXmlSkillLineInfo {
    const rows = this.#visibleSkillRows();
    const row = Number.isInteger(index) && index >= 1 ? rows[index - 1] : undefined;
    if (!row) return ["", false, true, 0, 0, 0, 0, false, undefined, undefined, 0, 0, ""];
    if (row.kind === "header") {
      return [row.name, true, !this.#collapsedSkillCategories.has(row.categoryId),
        0, 0, 0, 0, false, undefined, undefined, 0, 0, ""];
    }
    return [row.name, false, true, row.skillRank, row.numTempPoints, row.skillModifier,
      row.skillMaxRank, frameXmlSkillAbandonable(row), undefined, undefined, 0, 0, ""];
  }

  abandonSkill(index: number): void {
    const row = Number.isInteger(index) && index >= 1 ? this.#visibleSkillRows()[index - 1] : undefined;
    // The stock button shows on `isAbandonable` alone (SkillFrame.lua:221); the core refuses the rest.
    if (row?.kind === "skill" && frameXmlSkillAbandonable(row)) this.#context.world()?.unlearnSkill(row.skillId);
  }

  adjustedSkillPoints(): number {
    // The current client has no authoritative skill-training point packet. Zero is the stock
    // reference's safe answer and keeps all purchase branches unreachable without fabrication.
    return 0;
  }

  selectedSkill(): number {
    if (this.#selectedSkillId === undefined) return 0;
    const index = this.#visibleSkillRows().findIndex((row) =>
      row.kind === "skill" && row.skillId === this.#selectedSkillId);
    return index < 0 ? 0 : index + 1;
  }

  setSelectedSkill(index: number): void {
    const row = Number.isInteger(index) && index >= 1 ? this.#visibleSkillRows()[index - 1] : undefined;
    this.#selectedSkillId = row?.kind === "skill" ? row.skillId : undefined;
  }

  #setSkillCategoryCollapsed(index: number, collapsed: boolean): void {
    const row = Number.isInteger(index) && index >= 1 ? this.#visibleSkillRows()[index - 1] : undefined;
    if (!row || row.kind !== "header") return;
    const wasCollapsed = this.#collapsedSkillCategories.has(row.categoryId);
    if (wasCollapsed === collapsed) return;
    if (collapsed) this.#collapsedSkillCategories.add(row.categoryId);
    else this.#collapsedSkillCategories.delete(row.categoryId);
    this.#publishSkillLinesChanged(true);
  }

  expandSkillHeader(index: number): void { this.#setSkillCategoryCollapsed(index, false); }
  collapseSkillHeader(index: number): void { this.#setSkillCategoryCollapsed(index, true); }
  addSkillUp(_index: number): void { /* no authoritative training packet */ }
  removeSkillUp(_index: number): void { /* no authoritative training packet */ }
  buySkillTier(_index: number): void { /* no authoritative training packet */ }
  cancelSkillUps(): void { /* no authoritative training packet */ }

  // ---- player and pet talents -------------------------------------------

  talentSnapshot(pet = false): FrameXmlTalentSnapshot | undefined {
    return this.talentPreview.apply(pet, pet ? this.#talentResolvers.petTalentSnapshot()
      : this.#talentResolvers.talentSnapshot());
  }

  learnTalent(tab: number, index: number, pet: boolean | undefined, group: number | undefined): void {
    const world = this.#context.world();
    const snapshot = this.talentSnapshot(pet === true);
    if (!world || !snapshot) return;
    const requestedGroup = group === undefined || !Number.isInteger(group)
      ? snapshot.activeTalentGroup : Math.trunc(group);
    if (requestedGroup !== snapshot.activeTalentGroup) return;
    const groupSnapshot = snapshot.groups[requestedGroup - 1];
    const cell = groupSnapshot?.tabs[tab - 1]?.talents[index - 1];
    if (!groupSnapshot?.active || !cell || cell.maxRank <= 0 || cell.rank >= cell.maxRank
      || groupSnapshot.unspentPoints === undefined || groupSnapshot.unspentPoints <= 0
      || cell.meetsPrereq !== true) return;
    if (pet === true) {
      const guid = world.petSpells?.guid;
      if (guid !== undefined && guid !== 0n) {
        world.learnPetTalents(guid, [{ talentId: cell.id, rank: cell.rank + 1 }]);
      }
    } else world.learnTalent(cell.id, cell.rank + 1);
  }

  // ---- player spellbook -------------------------------------------------

  // ---- honor / PvP statistics ------------------------------------------

  #honorSnapshot(): FrameXmlHonorSnapshot | undefined {
    return resolveFrameXmlHonorSnapshot(this.#self());
  }

  #publishHonorChanged(kind: "all" | "stats" | "currency" = "all", force = false): void {
    const snapshot = this.#honorSnapshot();
    const stats = snapshot === undefined ? "unavailable" : JSON.stringify([
      snapshot.todayHonorableKills,
      snapshot.yesterdayHonorableKills,
      snapshot.todayContribution,
      snapshot.yesterdayContribution,
      snapshot.lifetimeHonorableKills,
      snapshot.lifetimeContribution,
      snapshot.rank,
      snapshot.rankProgress,
    ]);
    const currency = snapshot === undefined
      ? "unavailable"
      : `${snapshot.honorCurrency}:${snapshot.arenaCurrency}`;
    const statsChanged = this.#honorSignature !== stats;
    const currencyChanged = this.#honorCurrencySignature !== currency;
    const publishStats = force || (kind === "all" || kind === "stats") && statsChanged;
    const publishCurrency = !force && (kind === "all" || kind === "currency") && currencyChanged;
    if (!publishStats && !publishCurrency) return;
    // A store may deliver several field writes before their callbacks run.  Do not let a
    // stats callback consume the currency signature (or vice versa): each callback owns only
    // the signature for its stock event family.  The attach path uses `all` and seeds both.
    if (kind === "all" || kind === "stats") this.#honorSignature = stats;
    if (kind === "all" || kind === "currency") this.#honorCurrencySignature = currency;
    if (publishStats) this.#pump?.fire(FRAMEXML_SEAM_EVENTS.pvpKillsChanged);
    if (publishCurrency) this.#pump?.fire(FRAMEXML_SEAM_EVENTS.honorCurrencyUpdate);
  }

  pvpSessionStats(): readonly [number, number] {
    const snapshot = this.#honorSnapshot();
    return snapshot === undefined
      ? [0, 0]
      : [snapshot.todayHonorableKills, snapshot.todayContribution];
  }

  pvpYesterdayStats(): readonly [number, number] {
    const snapshot = this.#honorSnapshot();
    return snapshot === undefined
      ? [0, 0]
      : [snapshot.yesterdayHonorableKills, snapshot.yesterdayContribution];
  }

  pvpLifetimeStats(): readonly [number, number | undefined] {
    const snapshot = this.#honorSnapshot();
    return snapshot === undefined
      ? [0, undefined]
      : [snapshot.lifetimeHonorableKills, snapshot.rank];
  }

  pvpRankInfo(_rank: number | undefined): readonly [string | undefined, number] {
    // The rank table is retired and absent from the authoritative world
    // snapshot. Keep nil name plus zero sentinel so stock HonorFrame can
    // render safely without claiming a rank that is not known.
    return [undefined, 0];
  }

  pvpRank(unit: string): number | undefined {
    return unit === "player" ? this.#honorSnapshot()?.rank : undefined;
  }

  pvpRankProgress(): number {
    return this.#honorSnapshot()?.rankProgress ?? 0;
  }

  pvpHonorCurrency(): number {
    return this.#honorSnapshot()?.honorCurrency ?? 0;
  }

  pvpArenaCurrency(): number {
    return this.#honorSnapshot()?.arenaCurrency ?? 0;
  }

  // ---- battleground queue ----------------------------------------------

  #battlegroundCatalog(): FrameXmlBattlegroundCatalog | undefined {
    const catalog = this.#context.battlegroundCatalog?.();
    if (!catalog || catalog.length !== FRAMEXML_BATTLEGROUND_TYPE_IDS.length) return undefined;
    for (let index = 0; index < FRAMEXML_BATTLEGROUND_TYPE_IDS.length; index += 1) {
      if (catalog[index]?.bgTypeId !== FRAMEXML_BATTLEGROUND_TYPE_IDS[index]) return undefined;
    }
    return catalog;
  }

  battlegroundCatalogReady(): boolean {
    return this.#battlegroundCatalog() !== undefined;
  }

  battlegroundTypeCount(): number {
    return this.#battlegroundCatalog()?.length ?? 0;
  }

  /** 11.11 (3.24): the world states the server sent, for HolidayWorldState (Wow.exe 0x00548d10). */
  #battlegroundWorldStates(): ReadonlyMap<number, number> | undefined {
    const states = this.#context.world()?.worldStates;
    return states instanceof Map ? states : undefined;
  }

  /** 11.11 (3.24): the catalog in the client's sorted type-list order (0x0054e720, SortBGList 0x0054c9f0). */
  #battlegroundTypes(): FrameXmlBattlegroundCatalog | undefined {
    const catalog = this.#battlegroundCatalog();
    return catalog && this.#battlegroundTypeList.rows(catalog, this.#battlegroundWorldStates());
  }

  /** 11.11 (3.24): canEnter (0x0054ba00, PvpDifficulty) and isHoliday (HolidayWorldState) of a row. */
  #battlegroundAccess(row: FrameXmlBattlegroundCatalog[number]): readonly [boolean, boolean] {
    const level = this.unitLevel("player") ?? 0;
    return [frameXmlBattlegroundCanEnter(row, level, this.#context.pvpDifficulty?.table()),
      frameXmlBattlegroundHoliday(row, this.#battlegroundWorldStates())];
  }

  battlegroundInfo(index: number): readonly [string, boolean, boolean, boolean, number] | undefined {
    const catalog = this.#battlegroundTypes();
    if (!catalog || !Number.isInteger(index) || index < 1 || index > catalog.length) return undefined;
    const row = catalog[index - 1];
    if (!row) return undefined;
    // 0x0054e010: name, canEnter, isHoliday, isRandom, id — of the sorted list's index-th id.
    const [canEnter, holiday] = this.#battlegroundAccess(row);
    return [row.name, canEnter, holiday, row.random, row.bgTypeId];
  }

  /** 3.24: the current list type's catalog row (0x00bea53c), else the PvP tab's selected one. */
  #currentBattlegroundRow(): FrameXmlBattlegroundCatalog[number] | undefined {
    const catalog = this.#battlegroundCatalog();
    const type = this.battlefieldListState.type;
    return (type === undefined ? undefined : catalog?.find((row) => row.bgTypeId === type))
      ?? this.#battlegroundTypes()?.[this.#selectedBattleground - 1];
  }

  battlefieldInfo(): readonly [string, string, number, ...unknown[]] | undefined {
    const row = this.#currentBattlegroundRow();
    if (!row) return undefined;
    const map = row.maps[0];
    // Battleground map descriptions follow the Map.dbc faction convention: description0 is Horde,
    // description1 is Alliance. Keep the other side as a truthful fallback if a map only carries
    // one localized description, and never invent a faction for an unresolved player.
    const faction = this.unitFactionGroup("player");
    const description = faction === "Alliance"
      ? map?.description1 ?? map?.description0
      : faction === "Horde"
        ? map?.description0 ?? map?.description1
        : map?.description0 !== undefined && map.description0 === map.description1
          ? map.description0
          : undefined;
    // 0x0054d770: the BattlemasterList name (the queue status names a slot by it too, so stock's
    // `queueMapName.." "..queueInstanceID == button.title` matches, BattlefieldFrame.lua:431), MaxGroupSize,
    // then canEnter and isHoliday as GetBattlegroundInfo answers them (11.11: 0x0054ba00, HolidayWorldState) and
    // isRandom (id 32).
    const [canEnter, holiday] = this.#battlegroundAccess(row);
    return [row.name, description ?? "", row.maxGroupSize, canEnter, holiday, row.random];
  }

  /** 3.24: JoinBattlefield's battleground branch (0x0054cc70) over the list (FrameXmlBattlefieldList.ts). */
  joinBattlefield(index: number, asGroup: boolean): void {
    const world = this.#context.world();
    const state = this.battlefieldListState;
    // A stale arena-typed list stays neutral: arena joins go only through a fresh battlemaster list.
    if (!world || state.type === undefined || state.type === BATTLEGROUND_AA) return;
    const row = this.#battlegroundCatalog()?.find((candidate) => candidate.bgTypeId === state.type);
    const map = this.#context.mapSource?.metadata()?.maps.find((candidate) => candidate.id === world.mapId);
    const join = state.join(index, asGroup, {
      maxGroupSize: row?.maxGroupSize,
      partyMembers: this.partyMemberCount(),
      raidMembers: this.raidMemberCount(),
      inBattleground: map?.instanceType === 3,
    });
    if (join.kind === "refused") this.#pump?.fire("UI_ERROR_MESSAGE", globalString(join.error) ?? join.error);
    else if (join.kind === "join") world.joinBattleground(join.guid, join.bgTypeId, join.instanceId, join.asGroup);
  }

  battlefieldStatus(index: number): readonly [string, string | undefined, number, number, number, number, boolean] {
    if (!Number.isInteger(index) || index < 1 || index > 2) return ["none", undefined, 0, 0, 0, 0, false];
    const world = this.#context.world();
    const status = world?.battlefieldQueues.get(index - 1);
    if (!status || status.cleared) return ["none", undefined, 0, 0, 0, 0, false];
    const row = this.#battlegroundCatalog()?.find((candidate) => candidate.bgTypeId === status.bgTypeId);
    const state = status.status === STATUS_WAIT_QUEUE
      ? "queued"
      : status.status === STATUS_WAIT_JOIN ? "confirm"
        : status.status === STATUS_IN_PROGRESS ? "active" : "none";
    // teamSize is the packet's arena type (BattlegroundMgr.cpp:206), 0 for a battleground: stock
    // reads non-zero as an arena, renames the queue ARENA_CASUAL/ARENA_RATED_MATCH "(N против N)" (N vs N)
    // (BattlefieldFrame.lua:242-248) and disables the entry dialog's Leave Queue (StaticPopup.lua:492).
    // That rename hides an arena's own name, which the seven-row catalog lacks; stock still
    // concatenates it unguarded (BattlefieldFrame.lua:431), so it is the invited map's Map.dbc name,
    // or "" while the all-arenas queue names no map.
    const arena = status.isArena;
    const name = row?.name ?? (arena
      ? this.#context.mapSource?.metadata()?.maps.find((map) => map.id === status.mapId)?.name ?? ""
      : undefined);
    return [
      state,
      name,
      status.clientInstanceId,
      status.minLevel,
      status.maxLevel,
      arena ? status.arenaType : 0,
      status.rated,
    ];
  }

  battlefieldQueueTimes(index: number): readonly [number, number] {
    const status = this.#context.world()?.battlefieldQueues.get(index - 1);
    if (!status || status.cleared || status.status !== STATUS_WAIT_QUEUE) return [0, 0];
    // Time2 is refreshed once a minute by the core (BattlegroundMgr.cpp:224); the client counts on.
    return [status.averageWaitTime, status.timeInQueue + this.#battlefieldStatusAge(status)];
  }

  battlefieldInstanceTimes(): readonly [number, number] {
    for (const status of this.#context.world()?.battlefieldQueues.values() ?? []) {
      if (status.cleared || status.status !== STATUS_IN_PROGRESS) continue;
      const age = this.#battlefieldStatusAge(status);
      // Time1 is 0 while the match runs and the auto-leave countdown once it has ended
      // (BattlegroundMgr.cpp:234); Time2 is the time since the match began.
      return [status.autoLeaveTime > 0 ? Math.max(0, status.autoLeaveTime - age) : 0, status.elapsedTime + age];
    }
    return [0, 0];
  }

  /** Milliseconds since this status snapshot was first read. */
  #battlefieldStatusAge(status: object): number {
    const now = this.#context.monotonic();
    const seen = this.#battlefieldStatusSeen.get(status);
    if (seen === undefined) this.#battlefieldStatusSeen.set(status, now);
    return seen === undefined ? 0 : Math.max(0, now - seen);
  }

  requestBattlegroundInstanceInfo(index: number): void {
    const row = this.#battlegroundTypes()?.[index - 1];
    if (!row) return;
    this.#selectedBattleground = index;
    // 3.24: 0x0054e5b0 makes the type current at once, before the answer.
    this.battlefieldListState.request(row.bgTypeId);
    this.#context.world()?.requestBattlefieldList(row.bgTypeId, 1);
  }

  joinBattleground(asGroup: boolean): void {
    const row = this.#battlegroundTypes()?.[this.#selectedBattleground - 1];
    if (!row) return;
    this.#context.world()?.joinBattleground(0n, row.bgTypeId, 0, asGroup);
  }

  sortBattlegroundList(): void {
    // 11.11 (3.24): SortBGList (0x0054c9f0) sorts the type list again by 0x0054a650 — random, holidays, MinLevel, id.
    const catalog = this.#battlegroundCatalog();
    if (catalog) this.#battlegroundTypeList.sort(catalog, this.#battlegroundWorldStates());
  }

  closeBattleground(): void {
    // Closing the queue page does not send CMSG_BATTLEFIELD_LIST or leave a queue. ArenaFrame's
    // OnHide does, however, retire the local battlemaster publication so a late status edge cannot
    // reopen a stale window; PVPBattleground's own protocol behavior remains packet-free.
    this.#arenaListFresh = false;
    this.#arenaWasPublished = false;
    // 3.24: CloseBattlefield (0x00549b40) raises BATTLEFIELDS_CLOSED and forgets the battlemaster —
    // stock BattlefieldFrame's OnHide calls it (BattlefieldFrame.xml:644-646), as the PvP pages do.
    this.battlefieldListState.close();
    this.#pump?.fire(FRAMEXML_SEAM_EVENTS.battlefieldClose);
  }

  isBattlefieldArena(): boolean {
    const world = this.#context.world();
    const list = world?.battlefieldList;
    return this.#arenaListFresh
      && this.#arenaListWorld === world
      && (this.#arenaClosing || this.#arenaListReference === list)
      && isArenaBattlefieldList(this.#arenaListReference);
  }

  currentArenaSeason(): number {
    const states = this.#context.world()?.worldStates;
    const value = states instanceof Map ? states.get(3191) : undefined;
    return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
  }

  canJoinBattlefieldAsGroup(): boolean {
    if (this.isBattlefieldArena()) return true;
    // 3.24: 0x0054c6e0 — the current list type's BattlemasterList.GroupsAllowed (record +0x28).
    const type = this.battlefieldListState.type;
    const row = type === undefined ? undefined : this.#battlegroundCatalog()?.find((candidate) => candidate.bgTypeId === type);
    return (row?.groupsAllowed ?? 0) !== 0;
  }

  joinArena(arenaSlot: number, asGroup: boolean, rated: boolean): void {
    const world = this.#context.world();
    const list = world?.battlefieldList;
    if (!world || !this.isBattlefieldArena() || !list || !Number.isInteger(arenaSlot)
      || arenaSlot < 0 || arenaSlot > 2
      || rated && (!asGroup || this.currentArenaSeason() === 0)
      || asGroup && (this.partyMemberCount() + this.raidMemberCount() === 0 || !this.isPartyLeader())
      || typeof world.joinArena !== "function") return;
    world.joinArena(list.battlemasterGuid, arenaSlot, asGroup, rated);
  }

  // ---- trainer ----------------------------------------------------------

  /** 3.24 (12.10): a trade skill trainer too (FrameXmlTrainerController.ts `frameXmlStockTrainerType`). */
  private trainerSupported(): boolean {
    return frameXmlStockTrainerType(this.#context.world()?.trainer?.trainerType);
  }

  /**
   * The list's view of the open trainer (3.29). A trade skill trainer (3.24) groups by kind of service,
   * named by GlobalStrings (FrameXmlTrainerRequirements.ts `frameXmlTradeskillServiceGroup`), and needs only
   * the learn-effect table for it; any other trainer groups by skill line and needs SkillLine as well.
   */
  #trainerListSource(): FrameXmlTrainerListSource<TrainerSpell> {
    const seam = this; // the `tradeskill` getter below has a `this` of its own
    return {
      rows: () => (this.trainerSupported() ? this.#context.world()?.trainer?.spells : undefined) ?? NO_TRAINER_ROWS,
      describable: (row) => { const spell = this.#context.spell(row.spellId); return spell !== undefined && spell.hidden !== true; },
      grouped: () => this.#context.spellLearnEffects?.() !== undefined
        && (this.isTradeskillTrainer() || this.#context.skillMetadata?.() !== undefined),
      get tradeskill() { return seam.isTradeskillTrainer(); },
      state: (row) => row.usable === TRAINER_SPELL_AVAILABLE ? TRAINER_STATE_AVAILABLE
        : row.usable === TRAINER_SPELL_KNOWN ? TRAINER_STATE_USED : TRAINER_STATE_UNAVAILABLE,
      group: (row) => (this.isTradeskillTrainer()
        ? frameXmlTradeskillServiceGroup(row.spellId, this.#trainerRequirementSource())
        : frameXmlTrainerServiceGroup(row.spellId, this.#trainerRequirementSource())) ?? 0,
      groupName: (group) => this.isTradeskillTrainer()
        ? globalString(TRADESKILL_SERVICE_GROUP_NAMES[group] ?? "")
        : this.#context.skillMetadata?.()?.skillLine(group)?.name,
      name: (row) => this.#context.spell(row.spellId)?.name ?? "",
      rank: (row) => this.#context.spell(row.spellId)?.rank,
      shown: (state) => this.#trainerFilters.get(TRAINER_STATE_FILTERS[state]) !== false,
    };
  }

  private trainerRow(index: number): TrainerSpell | undefined {
    return this.#trainerList.service(index);
  }

  /** 3.29: the visible rows, headers included (FrameXmlTrainerGroups.ts). */
  trainerServiceCount(): number {
    return this.#trainerList.count();
  }

  trainerServiceInfo(index: number): readonly [string, string | undefined, string, boolean] | undefined {
    return this.#trainerList.info(index);
  }

  trainerServiceCost(index: number): readonly [number, number, number] {
    const row = this.trainerRow(index);
    return row ? [row.moneyCost, row.pointCost[0], row.pointCost[1]] : [0, 0, 0];
  }
  trainerServiceLevelReq(index: number): number { return this.trainerRow(index)?.requiredLevel ?? 0; }
  // 3.23F: the row's requirements over the skill, spell and SkillLineAbility tables (FrameXmlTrainerRequirements.ts).
  #trainerRequirementSource(): FrameXmlTrainerRequirementSource {
    return {
      skillLineName: (id) => this.#context.skillMetadata?.()?.skillLine(id)?.name,
      playerSkills: () => { const self = this.#self(); return self ? readSkills(self) : []; },
      spell: (id) => this.#context.spell(id),
      knowsSpell: (id) => this.#context.world()?.knownSpells.some((spell) => spell.id === id) === true,
      spellAbilities: (id) => this.#context.spellAbilities?.(id),
      raceId: () => { const self = this.#self(); return self ? unitField.race(self) : undefined; },
      classId: () => { const self = this.#self(); return self ? unitField.classId(self) : undefined; },
      learnEffects: (id) => this.#context.spellLearnEffects?.()?.effects(id),
      skillAllowed: (line, race, klass) => this.#context.spellLearnEffects?.()?.skillAllowed(line, race, klass),
    };
  }
  trainerServiceSkillReq(index: number): readonly [string | undefined, number, boolean] {
    return frameXmlTrainerSkillReq(this.trainerRow(index), this.#trainerRequirementSource());
  }
  trainerServiceNumAbilityReq(index: number): number {
    return frameXmlTrainerNumAbilityReq(this.trainerRow(index));
  }
  trainerServiceAbilityReq(index: number, requirement: number): readonly [string | undefined, boolean] | undefined {
    return frameXmlTrainerAbilityReq(this.trainerRow(index), requirement, this.#trainerRequirementSource());
  }
  trainerServiceStepReq(_index: number): readonly [number | undefined, boolean] { return [undefined, false]; }
  trainerServiceIcon(index: number): string | undefined {
    const row = this.trainerRow(index);
    return row ? this.#context.spell(row.spellId)?.iconPath : undefined;
  }
  trainerServiceDescription(index: number): string | undefined {
    const row = this.trainerRow(index);
    const spell = row ? this.#context.spell(row.spellId) : undefined;
    // 12.10: written as Wow.exe 0x005959d0 writes it — through the description writer
    // (SpellText.ts), not as the raw Spell.dbc text with its markers.
    return spell ? formatSpellDescription(spell.description, spell, sessionSpellDescriptionContext()) : undefined;
  }
  trainerServiceSkillLine(index: number): string | undefined {
    return frameXmlTrainerSkillLine(this.trainerRow(index), this.#trainerRequirementSource());
  }
  trainerServiceItemLink(_index: number): string | undefined { return undefined; }
  trainerGreeting(): string | undefined {
    const trainer = this.#context.world()?.trainer;
    return this.trainerSupported() ? trainer?.greeting : undefined;
  }
  trainerType(): number | undefined { return this.#context.world()?.trainer?.trainerType; }
  trainerSelectionIndex(): number | undefined {
    return this.trainerSupported() ? this.#trainerList.selectionIndex() : undefined;
  }
  trainerContextSignature(): string {
    const trainer = this.#context.world()?.trainer;
    return trainer ? `${trainer.guid}:${trainer.trainerType}:${trainer.spells.map((row) =>
      `${row.spellId},${row.usable},${row.moneyCost},${row.pointCost.join(",")},${row.requiredLevel},`
      + `${row.requiredSkillLine},${row.requiredSkillRank},${row.requiredAbilities.join(",")}`).join(";")}` : "";
  }
  selectTrainerService(index: number): void {
    // Stock calls this from ClassTrainer_SetSelection and completes the repaint on that stack.
    // A synchronous description event would recursively enter ClassTrainer_SetSelection again.
    if (this.trainerSupported()) this.#trainerList.select(index);
  }
  isTradeskillTrainer(): boolean { return this.#context.world()?.trainer?.trainerType === 2; }
  buyTrainerService(index: number): void {
    // L12 3.29: 0 or less buys every visible available row in turn (0x595e60 → 0x594e50).
    if (index <= 0) { frameXmlTrainerBuyAll(this.#trainerList.entries(), (id) => this.#context.world()?.learnFromTrainer(id)); return; }
    const row = this.trainerRow(index);
    if (row?.usable === TRAINER_SPELL_AVAILABLE) this.#context.world()?.learnFromTrainer(row.spellId);
  }
  closeTrainer(): void {
    const world = this.#context.world();
    if (!world?.trainer || !this.trainerSupported()) return;
    world.closeTrainer();
    this.#trainerList.clear();
  }
  trainerChanged(event: "show" | "update" | "closed"): void {
    if (event === "closed") { this.closeTrainer(); return; }
    if (!this.trainerSupported()) return;
    // A list (0x596450) expands every group again; a state change rebuilds and reselects (0x596b00).
    if (event === "show") this.#trainerList.listChanged(); else this.#trainerList.reselect();
    this.#pump?.fire(event === "show" ? FRAMEXML_SEAM_EVENTS.trainerUpdate : FRAMEXML_SEAM_EVENTS.trainerDescriptionUpdate);
  }
  trainerTypeFilter(type: string): boolean { return this.#trainerFilters.get(type) === true; }
  setTrainerTypeFilter(type: string, enabled: boolean): void {
    if (this.#trainerFilters.has(type)) {
      this.#trainerFilters.set(type, enabled);
    }
    this.#trainerList.reselect();
    this.#pump?.fire(FRAMEXML_SEAM_EVENTS.trainerUpdate);
  }
  // 3.29 (0x596150 / 0x5961f0): a header row's group, or all for i <= 0; then TRAINER_UPDATE.
  collapseTrainerSkillLine(index: number): void {
    if (this.#trainerList.setExpanded(index, false)) this.#pump?.fire(FRAMEXML_SEAM_EVENTS.trainerUpdate);
  }
  expandTrainerSkillLine(index: number): void {
    if (this.#trainerList.setExpanded(index, true)) this.#pump?.fire(FRAMEXML_SEAM_EVENTS.trainerUpdate);
  }
  /**
   * `UnitCharacterPoints(unit)`: free talent points, then free primary profession slots —
   * PLAYER_CHARACTER_POINTS1/2 (`Player::SetFreePrimaryProfessions`, `Player.h:1518`). Wow.exe
   * 0x610fb0 reads both words for the active player only; any other unit answers 0 and 0.
   */
  characterPoints(unit: string): readonly [number, number] {
    const self = this.#self();
    const selfGuid = this.#context.world()?.state.selfGuid;
    if (!self || selfGuid === undefined || typeof unit !== "string" || this.#unitGuid(unit) !== selfGuid) return [0, 0];
    return [readField(self, "PLAYER_CHARACTER_POINTS1") ?? 0, readField(self, "PLAYER_CHARACTER_POINTS2") ?? 0];
  }

  randomBattlegroundHonorBonuses(): readonly [boolean, number, number, number, number] {
    const list = this.#context.world()?.battlefieldList;
    if (!list?.random) return [false, 0, 0, 0, 0];
    return [list.randomHasWin, list.randomWinHonor, list.randomWinArena, list.randomLossHonor, 0];
  }

  holidayBattlegroundHonorBonuses(): readonly [boolean, number, number, number, number] {
    // The current list's ordinary bonuses; isHoliday itself is GetBattlegroundInfo's (HolidayWorldState, 11.11).
    const list = this.#context.world()?.battlefieldList;
    if (!list) return [false, 0, 0, 0, 0];
    return [list.hasWin, list.winHonor, list.winArena, list.lossHonor, 0];
  }

  wintergraspWaitTime(): number | undefined {
    // The outdoor BattlefieldMgr state is intentionally not represented by this queue C-API.
    return undefined;
  }

  canQueueForWintergrasp(): boolean {
    return false;
  }

  spellTabCount(): number {
    return this.#spellTabs().length;
  }

  shapeshiftFormCount(): number { return this.#shapeshiftForms().length; }

  /** widgets5 batch 2: GetShapeshiftForm(flag), Wow.exe 0x0053d4b0 (FrameXmlRangeQueries.ts). */
  shapeshiftFormIndex(flag: boolean): number {
    const player = this.#self();
    if (!player) return 0;
    const active = this.#shapeshiftForms().map((form) => this.#shapeshiftActive(form));
    return frameXmlShapeshiftFormIndex(active, (unitField.shapeshiftForm(player) ?? 0) !== 0, flag);
  }

  /** widgets5 batch 2: the item an item argument names (0x00709de0), undefined for none. */
  #itemOf(item: number | string): number | undefined {
    if (typeof item === "number") return item !== 0 ? item : undefined;
    const world = this.#context.world();
    return frameXmlItemNamed(item, world?.itemTemplates instanceof Map ? world.itemTemplates : undefined);
  }

  /** widgets5 batch 2: IsItemInRange(item, unit), Wow.exe 0x0051c9c0 → 0x00809610, as actionInRange's rule. */
  itemInRange(item: number | string, unit: string): number | undefined {
    const world = this.#context.world();
    const id = this.#itemOf(item);
    if (!world || id === undefined) return undefined;
    const spellId = itemUseSpellId(this.#itemTemplate(world, id));
    if (spellId === undefined) return undefined;
    const named = this.#unit(unit.toLowerCase()) ?? this.#target();
    return frameXmlActionInRange(this.#context.spell(spellId), this.#self(), named, this.#actionRangeHost);
  }

  /** widgets5 batch 2: GetItemFamily(item), Wow.exe 0x00510f20 — the cached record's BagFamily. */
  itemFamily(item: number | string): number | undefined {
    const world = this.#context.world();
    const id = this.#itemOf(item);
    if (!world || id === undefined) return undefined;
    const template = this.#itemTemplate(world, id);
    return template?.found ? template.bagFamily : undefined;
  }

  /** range8: the row of an item's on-use spell (0x00706b90), IsHelpfulItem/IsHarmfulItem/ItemHasRange's spell. */
  itemUseSpellRow(item: number | string): SpellMetadata | undefined {
    const world = this.#context.world();
    const id = this.#itemOf(item);
    if (!world || id === undefined) return undefined;
    const spellId = itemUseSpellId(this.#itemTemplate(world, id));
    return spellId === undefined ? undefined : this.#context.spell(spellId);
  }

  /** range8: ItemHasRange(item), Wow.exe 0x0051c870 — the player's range pair without a target, either end not 0. */
  itemHasRange(item: number | string): boolean {
    const row = this.itemUseSpellRow(item);
    return row !== undefined && this.#self() !== undefined && frameXmlSpellHasRange(row, true, this.#actionRangeHost);
  }

  /**
   * range8: 0x00540670's name form → the book slot (0x0053f5e0 over both books' known spells, then 0x0053b4e0: the
   * spell's place in its book array, from the end). A spell in neither book's array answers nothing.
   */
  spellBookSlotByName(text: string, rank: string | undefined): FrameXmlSpellBookSlot | undefined {
    const found = this.#bookSpellByName(text, rank);
    const slot = found ? this.spellBookSlotOfId(found.spell.id, found.pet) : undefined;
    return found && slot !== undefined ? { slot, pet: found.pet } : undefined;
  }

  /** range8: 0x0053b4e0 — a spell id's 1-based slot in the player's or the pet's book array, searched from the end. */
  spellBookSlotOfId(spellId: number, pet: boolean): number | undefined {
    if (pet) {
      for (let index = this.petActions.book()?.count ?? 0; index >= 1; index--) {
        if (this.petActions.bookSpell(index)?.spellId === spellId) return index;
      }
      return undefined;
    }
    const entries = this.#spellEntries();
    for (let index = entries.length - 1; index >= 0; index--) {
      if (entries[index]!.id === spellId) return index + 1;
    }
    return undefined;
  }

  /** range8: a book slot's spell row (0x00be6d88 / 0x00be7d98 → 0x004cfd20); the pet book is SMSG_PET_SPELLS'. */
  spellBookRowAt(slot: number, pet: boolean): SpellMetadata | undefined {
    const id = pet ? this.petActions.bookSpell(slot)?.spellId : this.#spellEntry(slot)?.id;
    return id === undefined ? undefined : this.#context.spell(id);
  }

  /** range8: the caster 0x00541c60 / 0x00541af0 measure from — the player, or for the pet book the pet-bar unit. */
  #bookCaster(pet: boolean): WorldObjectState | undefined {
    return pet ? this.#unit("pet") : this.#self();
  }

  /**
   * range8: IsSpellInRange (0x00541c60 → 0x00809610, as actionInRange's rule). A text 0x0060abf0 refuses answers nil;
   * a token that names nothing leaves the current target, as actionInRange and itemInRange take it.
   */
  spellInRangeAt(slot: number, pet: boolean, unit: string): number | undefined {
    const row = this.spellBookRowAt(slot, pet);
    const caster = this.#bookCaster(pet);
    if (!row || !caster) return undefined;
    const lower = unit.toLowerCase();
    const named = this.#unit(lower);
    if (!named && !FRAMEXML_SPELL_UNIT_TOKEN.test(lower)) return undefined;
    return frameXmlActionInRange(row, caster, named ?? this.#target(), this.#actionRangeHost);
  }

  /** range8: SpellHasRange (0x00541af0), FrameXmlSpellQueries.ts `frameXmlSpellHasRange`. */
  spellHasRangeAt(slot: number, pet: boolean): boolean {
    const row = this.spellBookRowAt(slot, pet);
    const caster = this.#bookCaster(pet);
    return row !== undefined && caster !== undefined
      && frameXmlSpellHasRange(row, caster.typeId === TYPEID_PLAYER, this.#actionRangeHost);
  }

  /** range8: GetSpellCount (0x00540df0 → 0x00801770 → 0x007ffa30): 0 without a row. */
  spellCountAt(slot: number, pet: boolean): number {
    return this.#reagentCasts(this.spellBookRowAt(slot, pet));
  }

  /** range8: IsAutoRepeatSpell (0x005415d0): the repeating spell (0x007fe130) or the wanted one (0x007fe180). */
  isAutoRepeatSpellId(spellId: number): boolean {
    const world = this.#context.world();
    return world !== undefined && frameXmlIsAutoRepeatSpell(spellId, world.autoRepeatSpellId, world.autoRanged?.wantedSpellId);
  }

  shapeshiftFormInfo(index: number): FrameXmlShapeshiftFormInfo | undefined {
    if (!Number.isInteger(index) || index < 1) return undefined;
    const form = this.#shapeshiftForms()[index - 1];
    if (!form) return undefined;
    const castable = this.#shapeshiftCooldownRemaining(form.spellId, this.#context.monotonic()) <= 0;
    return [form.texture, form.name, this.#shapeshiftActive(form), castable];
  }

  /**
   * 3.47 (12.10): Wow.exe 0x0053c180 — a form within the bar asks 0x00809000 for its spell (`#spellCooldownAnswer`:
   * its category's part and the global part too, a held form `enable` 0, a ready one `0, 0, 1`); an index past the
   * bar answers `0, 0, 1`.
   */
  shapeshiftFormCooldown(index: number): FrameXmlSpellCooldown {
    const form = Number.isInteger(index) && index >= 1 ? this.#shapeshiftForms()[index - 1] : undefined;
    return form === undefined ? [0, 0, 1] : this.#spellCooldownAnswer(form.spellId);
  }

  castShapeshiftForm(index: number): void {
    if (!Number.isInteger(index) || index < 1) return;
    const form = this.#shapeshiftForms()[index - 1];
    if (form && this.shapeshiftFormInfo(index)?.[3]) this.#context.castSpell(form.spellId);
  }

  spellTabInfo(index: number): FrameXmlSpellTabInfo | undefined {
    if (!Number.isInteger(index) || index < 1) return undefined;
    return this.#spellTabs()[index - 1];
  }

  spellName(index: number, _bookType: string | undefined): readonly [string, string] | undefined {
    const id = this.#spellEntry(index)?.id;
    const metadata = id === undefined ? undefined : this.#context.spell(id);
    return metadata === undefined ? undefined : [metadata.name, metadata.rank];
  }

  /**
   * 3.43 (15.11, follow-up): `GetSpellInfo(id)` or `GetSpellInfo(name[, rank])`. Wow.exe 0x00540a30 takes a lone
   * number as a spell id; a name goes through 0x00540670 → 0x00540200 → 0x0053f5e0: a spell of the player's or the
   * pet's book by that name (a leading `!` dropped; failing that, `Name(Rank)` split at the bracket), its rank when one
   * is given, then the book slot (0x0053b4e0) — a spell in neither book answers nothing. Without a rank the client
   * takes its name list's head; here the highest rank (`#bookSpellByName`). Spell_info for a pet-book spell is the pet's.
   */
  spellInfo(idOrName: number | string, rank?: string): FrameXmlSpellInfo | undefined {
    let metadata: SpellInfoRow | undefined;
    let pet = false;
    if (typeof idOrName === "number") {
      if (!Number.isSafeInteger(idOrName) || idOrName <= 0) return undefined;
      metadata = this.#spellById(idOrName); // 3.43 (15.11, names10): any spell of the dataset
    } else {
      const found = this.#bookSpellByName(idOrName, rank);
      metadata = found?.spell;
      pet = found?.pet ?? false;
    }
    return this.#spellInfoOf(metadata, pet);
  }

  /** 3.43 (15.11, follow-up): `GetSpellInfo(index, bookType)` for the player's book (0x00540670; "pet" is FrameXmlPetActionBar's). */
  spellInfoAtSlot(index: number, _bookType: string): FrameXmlSpellInfo | undefined {
    const id = this.#spellEntry(index)?.id;
    return id === undefined ? undefined : this.#spellInfoOf(this.#context.spell(id), false);
  }

  /** 3.43 (15.11, follow-up): `GetSpellInfo(index, "pet")`'s spell, answered for the pet-bar unit (0x00540a30's pet flag). */
  petSpellInfo(spellId: number): FrameXmlSpellInfo | undefined {
    return this.#spellInfoOf(this.#context.spell(spellId), true);
  }

  /**
   * 3.43 (15.11, follow-up): `GetSpellCooldown(id)` (0x00540e80: a lone number is a spell id, any spell). range8: the
   * book is looked for as 0x00540e80 does — the player's book array first (from the end), then the pet's, then the pet
   * bar (0x005d3560); a pet's id reads the pet's own cooldown (0x00809000 with the pet flag), here the pet model's.
   */
  spellCooldownOf(spellId: number): FrameXmlSpellCooldown {
    if (!Number.isSafeInteger(spellId) || spellId <= 0) return [0, 0, 0];
    if (!this.#spellEntries().some((entry) => entry.id === spellId)) {
      for (let index = this.petActions.book()?.count ?? 0; index >= 1; index--) {
        if (this.petActions.bookSpell(index)?.spellId === spellId) return this.petActions.bookCooldown(index);
      }
      for (let index = 1; index <= PET_BAR_SLOTS; index++) {
        if (this.petActions.spellAt(index) === spellId) return this.petActions.cooldown(index);
      }
    }
    return this.#spellCooldownAnswer(spellId);
  }

  /** 0x0053f5e0 over both books: the player's known spells, then the pet book (SMSG_PET_SPELLS). */
  #bookSpellByName(text: string, rank: string | undefined): { spell: SpellMetadata; pet: boolean } | undefined {
    const find = (name: string, wanted: string | undefined): { spell: SpellMetadata; pet: boolean } | undefined => {
      if (!name) return undefined;
      const key = name.toLowerCase();
      const want = wanted ? wanted.toLowerCase() : undefined;
      let best: SpellMetadata | undefined;
      for (const known of this.#context.world()?.knownSpells ?? []) {
        const spell = this.#context.spell(known.id);
        if (!spell || spell.name?.toLowerCase() !== key) continue;
        if (want !== undefined && (spell.rank ?? "").toLowerCase() !== want) continue;
        if (best === undefined || spell.spellLevel > best.spellLevel) best = spell;
      }
      if (best) return { spell: best, pet: false };
      const book = this.petActions.book();
      for (let index = 1; index <= (book?.count ?? 0); index++) {
        const entry = this.petActions.bookSpell(index);
        if (!entry || entry.name.toLowerCase() !== key) continue;
        if (want !== undefined && (entry.rank ?? "").toLowerCase() !== want) continue;
        const spell = this.#context.spell(entry.spellId);
        if (spell) return { spell, pet: true };
      }
      return undefined;
    };
    if (rank !== undefined) return find(text, rank);
    // 0x00540200: `!` off, the whole text first, then `Name(Rank)` split at the last bracket (range8: 0x0076e720
    // searches from the end, so «Name(Rank)()» is the name «Name(Rank)» with an empty rank — MSBT's form).
    const name = text.startsWith("!") ? text.slice(1) : text;
    const whole = find(name, undefined);
    if (whole) return whole;
    const open = name.lastIndexOf("(");
    if (open < 0) return undefined;
    const close = name.indexOf(")", open + 1);
    return find(name.slice(0, open), name.slice(open + 1, close < 0 ? undefined : close));
  }

  /** 3.43 (15.11, names10): a spell by id for the by-id globals — the full row, else the dataset-wide compact one. */
  #spellById(id: number): SpellInfoRow | undefined {
    return frameXmlSpellRow(id, (spellId) => this.#context.spell(spellId), this.#context.spellInfoRow);
  }

  #spellInfoOf(metadata: SpellInfoRow | undefined, pet: boolean): FrameXmlSpellInfo | undefined {
    if (!metadata || !Number.isSafeInteger(metadata.id) || metadata.id <= 0
      || typeof metadata.name !== "string" || !metadata.name
      || typeof metadata.rank !== "string" || typeof metadata.iconPath !== "string"
      || !Number.isFinite(metadata.castTime)
      || !Number.isFinite(metadata.rangeMin) || !Number.isFinite(metadata.rangeMax)) return undefined;
    // 3.43 (15.11): the 3.3.5 order with the cost function's answer (Wow.exe 0x00540a30, FrameXmlSpellInfo.ts).
    return frameXmlSpellInfo(metadata, sessionSpellDescriptionContext(), () => this.#actionRangeHost.rangedModRange(), // 3.43 (15.11): the range's weapon
      pet ? { unit: sessionPetCostUnit() } : undefined); // 3.43 (15.11, follow-up): the pet book's unit
  }

  /**
   * `GetSpellLink`, from the same cached rows as `GetSpellName`: a book slot when `bookType` is
   * given, else a spell id, else the name of a spell in the player's book — the highest rank of
   * it, as the client resolves a name. A `"pet"` slot never reaches this: `frameXmlWithPetBook`
   * (FrameXmlPetActionBar.ts) answers it from the pet model, so here it has no link. A row that
   * has not arrived is nil, never a link to a «Spell N» the chat would then carry.
   */
  spellLink(indexOrSpell: number | string, bookType?: string): string | undefined {
    let id: number | undefined;
    if (bookType !== undefined) {
      if (bookType !== "spell" || typeof indexOrSpell !== "number") return undefined;
      id = this.#spellEntry(indexOrSpell)?.id;
    } else if (typeof indexOrSpell === "number") {
      id = Number.isSafeInteger(indexOrSpell) && indexOrSpell > 0 ? indexOrSpell : undefined;
    } else {
      const wanted = indexOrSpell.trim().toLocaleLowerCase();
      let best: SpellMetadata | undefined;
      for (const entry of wanted ? this.#spellEntries() : []) {
        const spell = this.#context.spell(entry.id);
        if (spell?.name.toLocaleLowerCase() !== wanted) continue;
        if (!best || spell.spellLevel > best.spellLevel) best = spell;
      }
      id = best?.id;
    }
    // 3.43 (15.11, names10): an id link for any spell of the dataset (the compact row when no full row is cached).
    const metadata = id === undefined ? undefined : this.#spellById(id);
    return metadata && metadata.name ? spellChatLink(metadata.id, metadata.name) : undefined;
  }

  spellTexture(index: number, _bookType: string | undefined): string | undefined {
    const id = this.#spellEntry(index)?.id;
    const spell = id === undefined ? undefined : this.#context.spell(id);
    // widgets9 (3.21/3.43): Attack and the ranged auto-repeat spells show the weapon (FrameXmlSpellWeaponIcon.ts).
    return frameXmlSpellWeaponIcon(spell, () => this.#weaponIconPlayer()) ?? spell?.iconPath;
  }

  /** widgets9: what 0x0053dc20's weapon icons read of the player. */
  #weaponIconPlayer(): SpellWeaponIconPlayer | undefined {
    const self = this.#self();
    if (!self) return undefined;
    return {
      form: ((readField(self, "UNIT_FIELD_BYTES_2") ?? 0) >>> 24) & 0xff,
      unitFlags: (readField(self, "UNIT_FIELD_FLAGS") ?? 0) >>> 0,
      unitFlags2: (readField(self, "UNIT_FIELD_FLAGS_2") ?? 0) >>> 0,
      slotEntry: (slot) => {
        const item = this.#equipmentSlot("player", slot)?.item;
        return item ? entryOf(item) : undefined;
      },
      itemKind: (entry) => this.#itemTemplate(this.#context.world(), entry),
      itemTexture: (entry) => this.#itemTexture(entry),
    };
  }

  spellCooldown(index: number, _bookType: string | undefined): FrameXmlSpellCooldown {
    const id = this.#spellId(index);
    return id === undefined ? [0, 0, 0] : this.#spellCooldownAnswer(id);
  }

  /**
   * One spell's cooldown as Wow.exe's 0x00809000 → 0x00807980 answers it — GetSpellCooldown (0x00540e80),
   * GetActionCooldown's spell slot (0x005a91c0 → 0x005a8e40), GetShapeshiftFormCooldown (0x0053c180) and
   * GetCompanionCooldown (0x0053e490) all ask it (3.47, 12.10: the last two read the bare snapshot before).
   * 0x00807980 sets `enable` 1 before it looks, so a ready spell answers `0, 0, 1`; `enable` is 0 only for a
   * cooldown held back (Stealth's, WorldClient.isSpellOnHold) — SpellButton_UpdateButton (SpellBookFrame.lua:462-467)
   * dims the icon to 0.4 for anything else. 3.39 (12.10): held, with Wow.exe's numbers (`#heldCooldown`); otherwise
   * through `cooldownState`/`cooldownRemaining` — the spell's own timer or its category's, so a sibling's category
   * part sweeps with the part's own start — beside the global part (L12 5.30, by the row's category), the later end
   * winning.
   */
  #spellCooldownAnswer(id: number): FrameXmlSpellCooldown {
    const world = this.#context.world();
    const pump = this.#pump;
    const monotonic = this.#context.monotonic();
    const global = !pump ? undefined
      : frameXmlGlobalCooldownFor(this.#context, world, this.#spellById(id), monotonic, pump.now()); // L13-review 5.30: by category; names10: any id
    if (world?.isSpellOnHold?.(id)) {
      return pump ? this.#heldCooldown(world, id, undefined, global, monotonic, pump) : [0, 0, 0];
    }
    const snapshot = world?.cooldownState?.(id);
    const remaining = world?.cooldownRemaining?.(id, monotonic) ?? 0;
    if (!pump) return [0, 0, 1];
    if (snapshot) {
      return frameXmlLaterCooldown([pump.now() - (monotonic - snapshot.startedAt) / 1000, snapshot.duration / 1000, 1], global); // L12 5.30
    }
    // No snapshot: the remaining time is the duration and the sweep starts full (GetActionCooldown's fallback).
    if (remaining > 0) return frameXmlLaterCooldown([pump.now(), remaining / 1000, 1], global);
    return global ?? [0, 0, 1]; // L12 5.30
  }

  spellAutocast(index: number, _bookType: string | undefined): readonly [boolean, boolean] {
    return this.#spellEntry(index) === undefined ? [false, false] : [false, false];
  }

  spellIsPassive(index: number, _bookType: string | undefined): boolean | undefined {
    const id = this.#spellEntry(index)?.id;
    return id === undefined ? undefined : this.#context.spell(id)?.passive;
  }

  /**
   * `SpellBook_GetSpellID` (SpellBookFrame.lua:591-601) counts in the rank-folded book while
   * `ShowAllSpellRanks` is off and asks for the real slot here: the `index`-th row that is not a
   * lower rank. Without a rank classifier every row is its own highest rank.
   */
  knownSlotFromHighestRankSlot(index: number, _bookType: string | undefined): number | undefined {
    const lower = this.#context.spellIsLowerRank;
    if (!lower) return this.#spellEntry(index) === undefined ? undefined : index;
    if (!Number.isInteger(index) || index < 1) return undefined;
    let seen = 0;
    const entries = this.#spellEntries();
    for (let slot = 0; slot < entries.length; slot += 1) {
      if (lower(entries[slot]!.id)) continue;
      seen += 1;
      if (seen === index) return slot + 1;
    }
    return undefined;
  }

  spellIsSelected(index: number, _bookType: string | undefined): boolean {
    // A profession's opener is the selected spell while its stock trade skill window shows.
    const opener = this.#spellEntry(index)?.id;
    if (opener !== undefined && this.tradeSkill.openerShowing(this.#context.spell(opener))) return true;
    return this.#spellEntry(index) !== undefined && false;
  }

  hasPetSpells(): boolean {
    return false;
  }

  castSpell(spell: number, _bookType: string | undefined): void {
    const id = this.#spellId(spell);
    if (id !== undefined) this.#context.castSpell(id);
  }

  updateSpells(): void {
    // The world owns the list and publishes its own packet/event edges; this call is the client's
    // `UpdateSpells()`, and what it does in the client is raise SPELLS_CHANGED. The stock book
    // repaints itself on nothing else: SpellBookSkillLineTab_OnClick, the two page arrows and
    // ShowAllSpellRanksCheckBox all end in UpdateSpells() and rely on SpellButton_OnEvent to
    // redraw the twelve buttons (SpellBookFrame.lua). Kept as a bare cache invalidation, a tab
    // click moved `selectedSkillLine` and not one button on the page.
    this.#invalidateSpellEntries();
    this.#pump?.fire(FRAMEXML_SEAM_EVENTS.spellsChanged);
  }

  getCVar(name: string): string | undefined {
    return this.#context.settingsCVar?.get(name);
  }

  getCVarDefault(name: string): string | undefined {
    return this.#context.settingsCVar?.getDefault(name);
  }

  getCVarBool(name: string): boolean | undefined {
    const settingValue = this.#context.settingsCVar?.get(name);
    if (settingValue !== undefined) return settingValue !== "" && settingValue !== "0";
    const supplied = this.#context.getCVarBool?.(name);
    return supplied ?? this.#spellCvars.get(name.toLowerCase());
  }

  setCVar(name: string, value: boolean): void {
    if (name.toLowerCase() === "showallspellranks") {
      this.#spellCvars.set(name.toLowerCase(), value);
    }
    this.#context.setCVar?.(name, value);
  }

  setCVarValue(name: string, value: unknown): boolean | undefined {
    const settingsCVar = this.#context.settingsCVar;
    if (settingsCVar) return settingsCVar.set(name, value);
    this.setCVar(name, value === true || value === 1 || value === "1" || value === "true");
    return undefined;
  }

  /**
   * `GetRestState` follows the rested bonus (`frameXmlRestState`): MainMenuBar.lua:350-358 paints
   * the bar blue for 1 and purple for 2, so the old constant 1 kept a rested-blue bar for a
   * character with no bonus at all.
   */
  restState(): readonly [number, string, number] {
    return frameXmlRestState(this.#restedExperience());
  }

  // ---- player status (FrameXmlPlayerStatus.ts) ---------------------------------------------

  #playerFlags(): number | undefined {
    const self = this.#self();
    return self === undefined ? undefined : playerFields.flags(self);
  }

  #restedExperience(): number | undefined {
    const self = this.#self();
    return self === undefined ? undefined : playerFields.restedExperience(self);
  }

  isResting(): boolean {
    return frameXmlPlayerFlagResting(this.#playerFlags());
  }

  xpExhaustion(): number | undefined {
    return frameXmlXpExhaustion(this.#restedExperience());
  }

  unitIsAFK(unit: string): boolean {
    return this.#unitAway(unit, frameXmlPlayerFlagAfk, MEMBER_STATUS_AFK);
  }

  unitIsDND(unit: string): boolean {
    return this.#unitAway(unit, frameXmlPlayerFlagDnd, MEMBER_STATUS_DND);
  }

  /**
   * A player in view carries `PLAYER_FLAGS` (a public field); a party member out of range only
   * the status byte of SMSG_PARTY_MEMBER_STATS, whose AFK/DND bits are `GroupMemberOnlineStatus`.
   * A creature has neither, and is never away.
   */
  #unitAway(unit: string, flag: (flags: number | undefined) => boolean, memberStatus: number): boolean {
    const object = this.#unit(unit);
    if (object !== undefined) return flag(playerFields.flags(object));
    return ((this.#partyStats(unit)?.status ?? 0) & memberStatus) !== 0;
  }

  partyLeaderIndex(): number {
    const world = this.#context.world();
    return frameXmlPartyLeaderIndex(world?.group, world?.state.selfGuid);
  }

  /**
   * PLAYER_LEVEL_UP with the stock nine arguments (ChatFrame.lua:2562-2600 prints each): the level,
   * the health and mana gained and the five stat gains from SMSG_LEVELUP_INFO, and the talent points
   * gained — which the packet does not carry — as the rise of PLAYER_CHARACTER_POINTS1 that
   * `InitTalentForLevel` writes beside the new level, the realm's own rule for every class.
   * Fired once the player's level field reads the packet's level.
   */
  #publishLevelUp(): void {
    const pending = this.#pendingLevelUp;
    const pump = this.#pump;
    const self = this.#self();
    if (!pending || !pump || !self || readField(self, "UNIT_FIELD_LEVEL") !== pending.info.level) return;
    this.#pendingLevelUp = undefined;
    const { info } = pending;
    const points = Math.max(0, (readField(self, "PLAYER_CHARACTER_POINTS1") ?? 0) - pending.pointsBefore);
    const stat = (index: number): number => info.statDelta[index] ?? 0;
    pump.fire(FRAMEXML_SEAM_EVENTS.levelUp, info.level, info.healthDelta, info.powerDelta[0] ?? 0, points,
      stat(0), stat(1), stat(2), stat(3), stat(4));
  }

  // ---- control (FrameXmlControl.ts) ----------------------------------------

  /** `HasFullControl`: no fear, confusion, possession or stun, and the mover is the character. */
  hasFullControl(): boolean {
    return frameXmlHasFullControl(frameXmlControlWords(this.#context.world(), this.#self()));
  }

  /** PLAYER_CONTROL_LOST / _GAINED when the player goes out of control and back (not for a stun or a vehicle). */
  #reconcileControl(): void {
    this.#controlEdge.reconcile(frameXmlInControl(frameXmlControlWords(this.#context.world(), this.#self())), this.#pump);
  }

  // ---- combat and the group's relations (FrameXmlUnitRelations.ts) ------

  /** PLAYER_ENTER_COMBAT / PLAYER_LEAVE_COMBAT: the player's own auto-attack started or stopped. */
  #reconcileMelee(world: WorldClient, pump: FrameXmlSeamPump): void {
    // Every SMSG_ATTACK_STOP for the player is a LEAVE, a refused request included: Wow.exe
    // 0x756800 case 0x144 → 0x756770 fires it without asking whether ENTER came first (5.21).
    const stops = world.attackStops ?? 0;
    if (stops !== this.#meleeStops) {
      this.#meleeStops = stops;
      this.#meleeAnnounced = false;
      pump.fire("PLAYER_LEAVE_COMBAT");
    }
    const attacking = world.attacking === true;
    if (attacking === this.#meleeAnnounced) return;
    this.#meleeAnnounced = attacking;
    pump.fire(attacking ? "PLAYER_ENTER_COMBAT" : "PLAYER_LEAVE_COMBAT");
  }

  /** PLAYER_REGEN_DISABLED / PLAYER_REGEN_ENABLED: the player's `UNIT_FLAG_IN_COMBAT` came or went. */
  #reconcileCombat(): void {
    const pump = this.#pump;
    if (!pump) return;
    const inCombat = this.inCombatLockdown();
    if (inCombat === this.#combatAnnounced) return;
    this.#combatAnnounced = inCombat;
    pump.fire(inCombat ? "PLAYER_REGEN_DISABLED" : "PLAYER_REGEN_ENABLED");
  }

  unitAffectingCombat(unit: string): boolean {
    const object = this.#unit(unit);
    return object !== undefined && frameXmlUnitFlagsInCombat(unitField.flags(object));
  }

  inCombatLockdown(): boolean {
    const self = this.#self();
    return self !== undefined && frameXmlUnitFlagsInCombat(unitField.flags(self));
  }

  /**
   * A unit token, or — as the calendar and the channel roster pass it — a player's name, to the
   * guid the group list knows. Names match the list's own and the player's, case aside.
   */
  #relationGuid(unitOrName: string): bigint | undefined {
    if (unitOrName.length === 0) return undefined;
    const byToken = this.#unitGuid(unitOrName.toLowerCase());
    if (byToken !== undefined) return byToken;
    const world = this.#context.world();
    const wanted = unitOrName.toLowerCase();
    const member = world?.group?.members.find((candidate) => candidate.name.toLowerCase() === wanted);
    if (member) return member.guid;
    return world?.selfName !== undefined && world.selfName.toLowerCase() === wanted ? world.state.selfGuid : undefined;
  }

  unitInParty(unitOrName: string): boolean {
    const world = this.#context.world();
    return frameXmlGroupHas(world?.group, world?.state.selfGuid, this.#relationGuid(unitOrName));
  }

  unitInRaid(unitOrName: string): number | undefined {
    const world = this.#context.world();
    return frameXmlRaidIndex(world?.group, world?.state.selfGuid, this.#relationGuid(unitOrName));
  }

  unitIsPartyLeader(unitOrName: string): boolean {
    return frameXmlGroupLeader(this.#context.world()?.group, this.#relationGuid(unitOrName));
  }

  unitIsRaidOfficer(unitOrName: string): boolean {
    const world = this.#context.world();
    return frameXmlRaidOfficer(world?.group, world?.state.selfGuid, this.#relationGuid(unitOrName));
  }

  #macroContext: MacroContext | undefined;

  /**
   * Macro conditions over this seam (macro/MacroContext.ts): its unit, group and bar answers, the
   * stance bar's own forms, and the world for what no stock function asks (mount, water, stealth).
   * The form walks (stance, bonus bar) are remembered until the learned spells, the form or the
   * resolved spell rows change: `bonusBarOffset` is a form lookup (game/BonusBar.ts) — a bonus bar
   * that comes from anything else (possession, line A9) must join the key.
   */
  macroContext(): MacroContext {
    if (this.#macroContext) return this.#macroContext;
    const world = (): WorldClient | undefined => this.#context.world();
    const revision = (): number | undefined => this.#context.talentMetadataRevision?.();
    // 11.02-IF: the possess bar outside the form memo — GetBonusBarOffset 5 and GetActionBarPage 1 (FrameXmlPossess.ts).
    const formBonusBar = macroFormMemo(world, revision)(() => this.bonusBarOffset());
    const source = frameXmlSeamMacroSource(this);
    return this.#macroContext = createMacroContext({
      ...source,
      world,
      shapeshiftForms: () => this.#shapeshiftForms(),
      spellRevision: revision,
      bonusBar: () => (this.possess.onMainBar() ? POSSESS_BONUS_BAR_OFFSET : formBonusBar()),
      actionBar: () => (this.possess.onMainBar() ? 1 : source.actionBar?.() ?? 0),
      spec: () => {
        const talents = this.#context.world()?.talents;
        return talents ? talents.activeSpec + 1 : 0;
      },
    });
  }

  unitGroupRoles(unit: string): FrameXmlGroupRoles {
    const world = this.#context.world();
    const group = world?.group;
    if (!group) return frameXmlGroupRoles(undefined);
    // The list never carries the player; the header does (`ownRoles`).
    if (unit === "player") return frameXmlGroupRoles(group.ownRoles);
    const guid = this.#unitGuid(unit);
    if (guid === undefined) return frameXmlGroupRoles(undefined);
    if (guid === world.state.selfGuid) return frameXmlGroupRoles(group.ownRoles);
    return frameXmlGroupRoles(group.members.find((member) => member.guid === guid)?.roles);
  }

  optOutOfLoot(): boolean {
    return this.#context.world()?.optOutOfLoot ?? false;
  }

  setOptOutOfLoot(passOnLoot: boolean): void {
    this.#context.world()?.setOptOutOfLoot(passOnLoot);
  }

  raidTargetIndex(unit: string): number | undefined {
    return frameXmlRaidTargetIndex(this.#context.world()?.raidTargets, this.#unitGuid(unit));
  }

  // ---- the base minimap -------------------------------------------------

  minimapZoneText(): string | undefined {
    const zone = this.#minimapZone();
    return zone?.minimapZoneText ?? zone?.zoneText;
  }

  zoneText(): string | undefined {
    return this.#minimapZone()?.zoneText;
  }

  subZoneText(): string | undefined {
    return this.#minimapZone()?.subZoneText;
  }

  zonePvpInfo(): FrameXmlZonePvpInfo | undefined {
    const zone = this.#minimapZone();
    if (!zone) return undefined;
    return [zone.pvpType, zone.isSubZonePvP, zone.factionName];
  }

  // ---- minimap indicators -------------------------------------------------

  /** Tracking spells among the known spells, by the same DBC test the native panel uses. */
  #trackingSpells(world: WorldClient | undefined): TrackingSpell[] {
    if (!world || !Array.isArray(world.knownSpells)) return [];
    return trackingSpellsOf(world.knownSpells.map((known) => known.id), (id) => this.#context.spell(id));
  }

  /** 03.11: the trackers that are not spells; which class gets the two extra ones is read off the player. */
  #townTrackers(): readonly TownTracker[] {
    const player = this.#self();
    return townTrackersOf(player ? unitField.classId(player) : undefined);
  }

  trackingCount(): number {
    return this.#trackingSpells(this.#context.world()).length + this.#townTrackers().length;
  }

  trackingInfo(index: number): FrameXmlTrackingInfo | undefined {
    const spells = this.#trackingSpells(this.#context.world());
    const spell = spells[index - 1];
    if (!spell) {
      const town = this.#townTrackers()[index - 1 - spells.length];
      // «other»: what stock's menu shows the picture of uncropped, and what Wow.exe answers for these.
      return town && [globalString(town.name) ?? town.name, town.texture, activeTownTracker() === town.name, "other"];
    }
    return [spell.name, this.#context.spell(spell.spellId)?.iconPath ?? "", isTracking(spell, this.#self()), "spell"];
  }

  trackingTexture(): string {
    const player = this.#self();
    const active = this.#trackingSpells(this.#context.world()).find((spell) => isTracking(spell, player));
    const spellTexture = active && this.#context.spell(active.spellId)?.iconPath;
    if (spellTexture) return spellTexture;
    const town = this.#townTrackers().find((row) => row.name === activeTownTracker());
    return town?.texture ?? FRAMEXML_TRACKING_NONE_TEXTURE;
  }

  /**
   * There is no tracking opcode: turning a tracker on is casting its spell and turning it off is
   * `CMSG_CANCEL_AURA`, exactly as the native panel does (Tracking.ts). The cast goes through the
   * host's `castSpell` — Spellbook.castSpell, the shared preflight with the known-spell, cooldown,
   * `spellCastBlockReason` (GCD, combat) and ground-target checks — so the stock button can bypass
   * none of them. The fields, not this call, then say what is tracked.
   */
  setTracking(index: number | undefined): void {
    const world = this.#context.world();
    const spells = this.#trackingSpells(world);
    const player = this.#self();
    if (!world) return;
    if (index === undefined) {
      for (const spell of spells) if (isTracking(spell, player)) world.cancelAura(spell.spellId);
      setTownTracker(undefined);
      return;
    }
    const spell = spells[index - 1];
    if (!spell) {
      // 03.11: one tracker at a time: a town tracker takes the place of the last one, spell or not.
      const town = this.#townTrackers()[index - 1 - spells.length];
      if (!town) return;
      if (activeTownTracker() === town.name) {
        setTownTracker(undefined);
        return;
      }
      for (const known of spells) if (isTracking(known, player)) world.cancelAura(known.spellId);
      setTownTracker(town.name);
      return;
    }
    if (isTracking(spell, player)) world.cancelAura(spell.spellId);
    else {
      setTownTracker(undefined);
      this.#context.castSpell(spell.spellId);
    }
  }

  /** `MSG_QUERY_NEXT_MAIL_TIME` answers 0 while unread mail waits and minus one day otherwise. */
  hasNewMail(): boolean {
    const next = this.#context.world()?.nextMailTime;
    return next !== undefined && next.nextMailTime >= 0;
  }

  latestMailSenders(): readonly string[] {
    const world = this.#context.world();
    if (!world || !this.hasNewMail()) return [];
    const names: string[] = [];
    for (const sender of world.nextMailTime?.senders ?? []) {
      // Player mail names a GUID (queried when the packet landed); creature mail names its entry.
      const name = sender.senderGuid !== 0n
        ? world.names.get(sender.senderGuid)
        : sender.altSenderType === MAIL_SENDER_CREATURE
          ? world.creatureTemplates.get(sender.altSenderId)?.name
          : undefined;
      if (name) names.push(name);
    }
    return names.slice(0, 3);
  }

  lfgMode(): FrameXmlLfgMode | undefined {
    const world = this.#context.world();
    if (!world) return undefined;
    return frameXmlLfgMode({
      lfgStatus: world.lfgStatus,
      lfgProposal: world.lfgProposal,
      lfgRoleCheck: world.lfgRoleCheck,
      groupType: world.group?.groupType,
      inGroup: world.group !== undefined,
      isGroupLeader: this.isPartyLeader(),
    });
  }

  /**
   * `GetInstanceInfo` from `Map.InstanceType` and the client's selected difficulties.
   *
   * `MapDifficulty.MaxPlayers` has no gateway route; a host may pass `instanceMaxPlayers`. Without
   * it the answer comes from this dataset's MapDifficulty.dbc, carried as data (`RAID_MAX_PLAYERS`,
   * `DUNGEON_MAX_PLAYERS`). A raid difficulty the map has no row for is downscaled the way the
   * server builds the instance, so a 25-player selection in Karazhan reads 10 and difficulty 1.
   * Inside a raid the server already reports the map's own difficulty when it differs from the
   * selection (Player.cpp:23348-23358). A raid map missing from the table, i.e. a TSWoW custom
   * raid, falls back to the uniform sizes of difficulties 1-3; its difficulty 0 stays unknown and
   * the answer is nil, so the stock flag hides rather than print an invented size.
   * `difficultyName` stays "": stock GetDungeonNameWithDifficulty (UIParent.lua:3374) then shows
   * the bare instance name.
   */
  instanceInfo(): FrameXmlInstanceInfo | undefined {
    const world = this.#context.world();
    const mapId = world?.mapId;
    if (!world || mapId === undefined) return undefined;
    const map = this.#context.mapSource?.metadata()?.maps.find((row) => row.id === mapId);
    if (!map) return undefined;
    const type = INSTANCE_TYPES[map.instanceType] ?? "none";
    const raid = type === "raid";
    // The map's own mode (SMSG_INSTANCE_DIFFICULTY), as Wow.exe GetInstanceInfo reads it (0x51a8c0);
    // the player's choice only until that packet has come for this map (5.28).
    let difficulty = world.instanceDifficulty ?? (raid ? world.raidDifficulty : world.dungeonDifficulty) ?? 0;
    const known = this.#context.instanceMaxPlayers?.(mapId, difficulty);
    let maxPlayers: number | undefined;
    if (known !== undefined) maxPlayers = known;
    else if (type === "party") maxPlayers = DUNGEON_MAX_PLAYERS[mapId] ?? 5;
    else if (!raid) maxPlayers = 0;
    else {
      const sizes = RAID_MAX_PLAYERS[mapId];
      if (sizes) {
        const scaled = downscaledRaidDifficulty((index) => sizes[index] !== undefined, difficulty);
        if (scaled !== undefined) difficulty = scaled;
        maxPlayers = scaled === undefined ? undefined : sizes[scaled];
      } else {
        maxPlayers = RAID_MAX_PLAYERS_BY_DIFFICULTY[difficulty];
      }
    }
    if (maxPlayers === undefined) return undefined;
    // 5.28 (L6): the player difficulty word and Map Flags & 0x100 (FrameXmlInstanceDynamic.ts).
    return [map.name, type, difficulty + 1, "", maxPlayers,
      frameXmlInstancePlayerDifficulty(world), frameXmlInstanceIsDynamic(mapId)];
  }

  /**
   * One edge per indicator whose shape moved since the previous 60 ms poll. Every «nothing to
   * show» shape is `""`, the value attach starts from, so an empty world stays silent while a
   * tracker, letter, queue or instance that predates the mount is published on the first poll.
   */
  #reconcileMinimapIndicators(world: WorldClient, pump: FrameXmlSeamPump): void {
    // The active tracker lives in three player words; which spells are known is read afresh
    // whenever the stock dropdown opens, so learning one is not a tracking edge.
    const tracking = trackingFieldsSignature(this.#self());
    if (tracking !== this.#trackingSignature) {
      this.#trackingSignature = tracking;
      pump.fire(FRAMEXML_SEAM_EVENTS.tracking);
    }
    this.#queryPendingMail(world);
    const mail = this.hasNewMail() ? `1|${this.latestMailSenders().join("\u0001")}` : "";
    if (mail !== this.#mailSignature) {
      this.#mailSignature = mail;
      pump.fire(FRAMEXML_SEAM_EVENTS.pendingMail);
    }
    const lfg = this.lfgMode()?.join("\u0001") ?? "";
    if (lfg !== this.#lfgSignature) {
      this.#lfgSignature = lfg;
      pump.fire(FRAMEXML_SEAM_EVENTS.lfgUpdate);
    }
    const info = this.instanceInfo();
    const instance = info === undefined || info[1] === "none" ? "" : info.join("\u0001");
    if (instance !== this.#instanceSignature) {
      this.#instanceSignature = instance;
      pump.fire(FRAMEXML_SEAM_EVENTS.instanceInfo);
    }
  }

  /**
   * Ask the server what `HasNewMail` answers. `world.nextMailTime` is only ever a reply:
   * TrinityCore sends MSG_QUERY_NEXT_MAIL_TIME only as the reply to one (HandleQueryNextMailTime,
   * MailHandler.cpp:622) and announces a new letter with SMSG_RECEIVED_MAIL alone
   * (Player::SendNewMail, Player.cpp:3084), which WorldClient turns into a fresh `mailMessage`.
   * Nothing else in this client sends the query, so without this the stock MiniMapMailFrame could
   * never show. It is asked in three cases: once per world, after the player object exists (the
   * handler is STATUS_LOGGEDIN, Opcodes.cpp:775); on every new `mailMessage` (the received-mail
   * notice, or a mailbox result); and when the mailbox closes, because the server recounts unread
   * mail on CMSG_GET_MAIL_LIST and on each read (MailHandler.cpp:322, :562). Each is one small
   * packet on a player action or a server notice, never a per-poll stream.
   */
  #queryPendingMail(world: WorldClient): void {
    if (!this.#self()) return;
    const notice = world.mailMessage;
    const mailboxOpen = Boolean(world.mailboxGuid);
    const ask = world !== this.#mailQueryWorld
      || (notice !== this.#mailNotice && notice !== undefined)
      || (this.#mailboxOpen && !mailboxOpen);
    this.#mailQueryWorld = world;
    this.#mailNotice = notice;
    this.#mailboxOpen = mailboxOpen;
    if (ask) world.requestNextMailTime?.();
  }

  // ---- chat languages ------------------------------------------------------

  /** The player's `ChrRaces.BaseLanguage`, learned from the dataset for custom races too. */
  #defaultLanguageId(): number | undefined {
    const player = this.#self();
    const raceId = player ? unitField.race(player) : undefined;
    if (raceId === undefined) return undefined;
    return raceBaseLanguage(raceId) ?? languageForRace(raceId);
  }

  /**
   * `GetDefaultLanguage`: stock ChatFrame compares every line's `arg3` with it and hides the
   * bracket for the player's own language (ChatFrame.lua:2901) — a Human no longer sees
   * «[всеобщий]» ([Common]) on every SAY line.
   */
  defaultLanguage(): string | undefined {
    const id = this.#defaultLanguageId();
    const name = id === undefined ? "" : frameXmlLanguageName(id, this.locale);
    return name || undefined;
  }

  /** The languages whose skill line is in the player's skill fields, in `Languages.dbc` order. */
  languages(): readonly string[] {
    const player = this.#self();
    const known = new Set(player ? readSkills(player).map((skill) => skill.skillId) : []);
    const names: string[] = [];
    for (const [language, skill] of Object.entries(FRAMEXML_LANGUAGE_SKILLS)) {
      if (!known.has(skill)) continue;
      const name = frameXmlLanguageName(Number(language), this.locale);
      if (name) names.push(name);
    }
    const fallback = this.defaultLanguage();
    // Skill fields can trail the player object; the racial language is known from the race alone.
    return names.length > 0 || fallback === undefined ? names : [fallback];
  }
}

/** `MailMessageType` MAIL_CREATURE: `altSenderId` is a creature entry. */
const MAIL_SENDER_CREATURE = 3;

/** `Map.InstanceType` to the strings stock `GetInstanceInfo` callers compare against. */
const INSTANCE_TYPES: Readonly<Record<number, string>> = Object.freeze({
  0: "none", 1: "party", 2: "raid", 3: "pvp", 4: "arena",
});

/**
 * Raid difficulty 1..3 sizes, uniform across this dataset (all 15 rows: 25/10/25); difficulty 0 is
 * raid-specific. Used only for a raid map missing from `RAID_MAX_PLAYERS`.
 */
const RAID_MAX_PLAYERS_BY_DIFFICULTY: Readonly<Record<number, number>> = Object.freeze({
  1: 25, 2: 10, 3: 25,
});

/**
 * `MapDifficulty.MaxPlayers` for every raid map (Map.InstanceType 2), indexed by 0-based
 * difficulty. A hole is a difficulty that the map has no row for. Measured on this dataset's
 * MapDifficulty.dbc (189 rows, 2026-09-24), which has 24 raid maps and 39 raid rows; difficulty 0
 * alone is 10 for 11 raids, 20 for 2, 25 for 7 and 40 for 4. Map.MaxPlayers cannot stand in for
 * it: Map.dbc says 5 for Ulduar and 0 for Icecrown Citadel.
 */
const RAID_MAX_PLAYERS: Readonly<Record<number, readonly number[]>> = Object.freeze({
  169: [40], 249: [10, 25], 309: [20], 409: [40], 469: [40], 509: [20], 531: [40], 532: [10],
  533: [10, 25], 534: [25], 544: [25], 548: [25], 550: [25], 564: [25], 565: [25], 568: [10],
  580: [25], 603: [10, 25], 615: [10, 25], 616: [10, 25], 624: [10, 25],
  631: [10, 25, 10, 25], 649: [10, 25, 10, 25], 724: [10, 25, 10, 25],
});

/**
 * The dungeon rows of the same table that are not 5-player: map 44 (the unused old Monastery) is
 * 10 and 229 (Blackrock Spire) is 15. Of the other 84 dungeon rows, 81 are 5 and three heroic rows
 * (553, 554, 598) say 0. For those three the answer stays 5, which is what Map.MaxPlayers says for
 * each of them; the real client's choice there is unmeasured.
 */
const DUNGEON_MAX_PLAYERS: Readonly<Record<number, number>> = Object.freeze({ 44: 10, 229: 15 });

/**
 * TrinityCore's GetDownscaledMapDifficultyData (DBCStores.cpp:827-849): a heroic difficulty the
 * map lacks drops to its normal size, any other drops by one, and then by one more.
 */
function downscaledRaidDifficulty(has: (difficulty: number) => boolean, difficulty: number): number | undefined {
  if (has(difficulty)) return difficulty;
  let next = difficulty > 1 ? difficulty - 2 : difficulty - 1;
  if (next >= 0 && has(next)) return next;
  next -= 1;
  return next >= 0 && has(next) ? next : undefined;
}

/** Object type ids in the 3.3.5 update block. */
const TYPEID_UNIT = 3;
const TYPEID_PLAYER = 4;

/** `CreatureTemplate.classification`, in the order sent by QueryCreatureResponse. */
const CREATURE_CLASSIFICATIONS: readonly string[] = Object.freeze([
  "normal", "elite", "rareelite", "worldboss", "rare",
]);
