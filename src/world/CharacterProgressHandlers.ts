/**
 * One of `WorldClient`'s packet handlers: `#dispatch` there offers a packet to each in turn, and a handler answers
 * `true` when the packet is its own. The state it fills and the commands that ask for these packets are in
 * `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import { UPDATE_FIELDS } from "../generated/updateFields.js";
import { PacketReader } from "../protocol/PacketReader.js";
import { BANK_SLOT_OK, bankSlotResultText, parseBuyBankSlotResult } from "./BankProtocol.js";
import {
  parseAchievementData, parseAchievementEarned, parseBindPoint, parseCriteriaUpdate, parseEnchantTimeUpdate,
  parseEquipmentSetList, parseEquipmentSetSaved, parseEquipmentSetUseResult, parseExplorationExperience,
  parseFactionStanding, parseFactionVisible, parseForcedReactions, parseGuidOnly, parseInebriation,
  parseInitialFactions, parseItemTimeUpdate, parseLearnedSpell, parseLevelUpInfo, parsePlayedTime, parsePlayerBound,
  parseProficiency, parseReferAFriendFailure, parseRemovedSpell, parseServerFirstAchievement, parseSocketGems,
  parseStandState, parseSupercededSpell, parseTalentsInfo, parseTalentWipeConfirm, parseTitleEarned,
  parseUnlearnSpells,
} from "./CharacterProgressProtocol.js";
import { SHEATH_UNARMED } from "./CombatProtocol.js";
import { factionStandingReport, type FactionStandingReport } from "./FactionStandingReport.js";
import { formatGlobalStringByName } from "./GlobalStringFormat.js";
import { parseInspectTalent } from "./InspectProtocol.js";
import { itemRefundMessages, parseItemRefundInfo, parseItemRefundResult } from "./ItemRefundProtocol.js";
import {
  factionFlagsAfterAtWar, factionFlagsAfterStanding, parseSetFactionAtWar, reputationBaseOf,
} from "./ReputationReaction.js";
import { standStateSheathes } from "./SheathSetter.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

/** The refund packets (Wow.exe 0x006d1650, 0x006d9b40). */
function handleItemRefund(client: WorldClient, packet: WorldPacket): void {
  if (packet.opcode === OPCODES.SMSG_ITEM_REFUND_INFO_RESPONSE) {
    const { guid, info } = parseItemRefundInfo(packet.payload);
    if (!client.itemRefunds.accept(guid, info, client.state.objects.has(guid))) return;
    // The client asks its item cache for each cost item as the record lands (0x0067ca30 with
    // the query flag), so GetContainerItemPurchaseItem can link them.
    for (const cost of info.items) if (cost.itemId > 0 && cost.count > 0) client.itemTemplate(cost.itemId);
    client.onVendorChanged?.();
    return;
  }
  const result = parseItemRefundResult(packet.payload);
  const self = client.state.objects.get(client.state.selfGuid ?? 0n);
  const messages = itemRefundMessages(result, {
    honor: self?.fields.get(UPDATE_FIELDS.PLAYER_FIELD_HONOR_CURRENCY.offset) ?? 0,
    arena: self?.fields.get(UPDATE_FIELDS.PLAYER_FIELD_ARENA_CURRENCY.offset) ?? 0,
    itemName: (itemId) => {
      const template = client.itemTemplates.get(itemId);
      return template?.name ? template.name : undefined;
    },
  });
  for (const line of messages.lines) client.systemChat(line);
  if (messages.error) {
    client.itemMessage = { text: formatGlobalStringByName(messages.error, [], messages.error), error: true };
    client.onItemMessage?.();
    client.events.emit("ITEM_REFUND_ERROR", { error: messages.error });
  }
}

/**
 * What the character has become. None of this is in the update fields: reputation, achievements,
 * talents and the bind point each have their own packet, which is why a character sheet built
 * only out of object state can show health and very little else.
 */
export function handleCharacterProgress(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_LEVELUP_INFO) {
    const info = parseLevelUpInfo(packet.payload);
    client.events.emit("LEVEL_UP", info);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LEARNED_SPELL) {
    const spellId = parseLearnedSpell(packet.payload);
    if (!client.knownSpells.some((known) => known.id === spellId)) {
      client.knownSpells = [...client.knownSpells, { id: spellId, slot: client.knownSpells.length }];
      client.onSpellsChanged?.(client.knownSpells);
    }
    client.events.emit("SPELL_LEARNED", { spellId });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_REMOVED_SPELL) {
    const spellId = parseRemovedSpell(packet.payload);
    client.knownSpells = client.knownSpells.filter((known) => known.id !== spellId);
    client.onSpellsChanged?.(client.knownSpells);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SUPERCEDED_SPELL) {
    const change = parseSupercededSpell(packet.payload);
    // The core deliberately sends no `SMSG_LEARNED_SPELL` for a new rank: this packet replaces
    // the old one. When the old rank was never in the list — a learned-then-replaced chain, a
    // missed initial batch — renaming nothing would silently drop the spell the server believes
    // is known, so it is appended instead.
    if (client.knownSpells.some((known) => known.id === change.oldSpell)) {
      client.knownSpells = client.knownSpells.map((known) => (known.id === change.oldSpell ? { ...known, id: change.newSpell } : known));
    } else if (!client.knownSpells.some((known) => known.id === change.newSpell)) {
      client.knownSpells = [...client.knownSpells, { id: change.newSpell, slot: client.knownSpells.length }];
    }
    client.onSpellsChanged?.(client.knownSpells);
    client.events.emit("SPELL_LEARNED", { spellId: change.newSpell });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SEND_UNLEARN_SPELLS) {
    parseUnlearnSpells(packet.payload);
    return client.ignorePacket(packet);
  }
  if (packet.opcode === OPCODES.SMSG_BIND_POINT_UPDATE) {
    client.bindPoint = parseBindPoint(packet.payload);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_PLAYER_BOUND) {
    // Spell::EffectBind's own packet — only a bind sends it, while SMSG_BIND_POINT_UPDATE comes
    // with every login and port — so the line is said once per new home, in the client's words.
    const bound = parsePlayerBound(packet.payload);
    client.binderConfirm = undefined;
    client.events.emit("WORLD_MESSAGE", {
      text: formatGlobalStringByName("ERR_DEATHBIND_SUCCESS_S", [client.nameOf("area", bound.areaId)], "Ваш новый дом – %s."),
      kind: "system",
    });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_BINDER_CONFIRM) {
    // Player::SetBindPoint, from the innkeeper's gossip option: nothing moves until the answer.
    const guid = parseGuidOnly(packet.payload);
    client.binderConfirm = { guid, receivedAt: performance.now() };
    client.events.emit("BINDER_CONFIRM", { guid });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_INVALIDATE_PLAYER) {
    // 5.22: Wow.exe 0x635400 → 0x67a430 drops the cached name (a rename) and asks again for one it
    // held. This core never builds the packet (Opcodes.cpp only); a TSWoW module or another core can.
    const guid = parseGuidOnly(packet.payload);
    if (client.names.invalidate(guid)) client.requestName(guid);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SHOW_BANK) {
    const bankerGuid = parseGuidOnly(packet.payload);
    if (bankerGuid !== client.pendingBankerGuid && bankerGuid !== client.pendingGossipServiceGuid) return true;
    client.pendingBankerGuid = undefined;
    client.consumeGossipService(bankerGuid);
    client.bankerGuid = bankerGuid;
    client.bankMessage = undefined;
    client.events.emit("BANK_OPENED", { bankerGuid: client.bankerGuid });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_BUY_BANK_SLOT_RESULT) {
    // The bought slot itself arrives as a field update; this word only says whether it worked.
    const result = parseBuyBankSlotResult(packet.payload);
    client.bankMessage = { text: bankSlotResultText(result), error: result !== BANK_SLOT_OK };
    client.events.emit("BANK_OPENED", { bankerGuid: client.bankerGuid });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_STANDSTATE_UPDATE) {
    // 5.22: Unit::SetStandState sends it to the player alone, ahead of the field update. Wow.exe
    // 0x73f540 → 0x73f060 applies the state to the active player at once (pose, 0x6e2b30), so the
    // byte of UNIT_FIELD_BYTES_1 is written now; the block that follows carries the same value.
    const standState = parseStandState(packet.payload);
    const selfGuid = client.state.selfGuid;
    const self = selfGuid === undefined ? undefined : client.state.objects.get(selfGuid);
    const offset = UPDATE_FIELDS.UNIT_FIELD_BYTES_1.offset;
    const word = self?.fields.get(offset) ?? 0;
    if (selfGuid !== undefined && self && (word & 0xff) !== standState) {
      client.state.patchField(selfGuid, offset, ((word & ~0xff) | standState) >>> 0);
    }
    if (self && standStateSheathes(standState)) client.sendSheath(SHEATH_UNARMED, self); // 5.05 (11.11): 0x0073f060
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_PLAYED_TIME) {
    client.playedTime = parsePlayedTime(packet.payload);
    client.playedTimeReceivedAt = performance.now();
    client.events.emit("CHARACTER_SHEET_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SET_PROFICIENCY) {
    // 5.22: Wow.exe 0x6cdeb0 replaces the class's word (no event); the item checks read it.
    const proficiency = parseProficiency(packet.payload);
    client.proficiency.set(proficiency.itemClass, proficiency.subclassMask >>> 0);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_TITLE_EARNED) {
    const title = parseTitleEarned(packet.payload);
    if (title.earned) client.titles.add(title.maskId);
    else client.titles.delete(title.maskId);
    client.events.emit("CHARACTER_SHEET_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_EXPLORATION_EXPERIENCE) {
    const exploration = parseExplorationExperience(packet.payload);
    client.events.emit("EXPLORATION", exploration);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_INITIALIZE_FACTIONS) {
    client.factions.clear();
    for (const faction of parseInitialFactions(packet.payload)) client.factions.set(faction.listId, faction);
    client.events.emit("REPUTATION_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SET_FACTION_STANDING) {
    const update = parseFactionStanding(packet.payload);
    const reports: FactionStandingReport[] = [];
    for (const [index, standing] of update.standings.entries()) {
      const existing = client.factions.get(standing.listId);
      // 06.11 (3.01): what 0x005d20a0 reports, from the flags before this entry changes them.
      const report = factionStandingReport(index, standing.listId, existing?.flags ?? 0, existing?.standing ?? 0,
        standing.standing);
      if (report) reports.push(report);
      // L15 5.05: Wow.exe 0x005d20a0 — at war below unfriendly, peace when the rank rose (ReputationReaction.ts);
      // without the player's base standing (no catalog yet) the flag stays as it was.
      const base = reputationBaseOf(standing.listId); // L15 5.05
      const flags = base === undefined ? existing?.flags ?? 0 // L15 5.05
        : factionFlagsAfterStanding(existing?.flags ?? 0, base + (existing?.standing ?? 0), base + standing.standing); // L15 5.05
      client.factions.set(standing.listId, { listId: standing.listId, flags, standing: standing.standing }); // L15 5.05: flags
    }
    for (const report of reports) client.events.emit("FACTION_STANDING_REPORTED", report);
    client.events.emit("REPUTATION_CHANGED", {});
    return true;
  }
  // L15 5.05: Wow.exe 0x005d0850 — the core never sends it, but the client copies its at-war bit.
  if (packet.opcode === OPCODES.SMSG_SET_FACTION_ATWAR) { // L15 5.05
    const change = parseSetFactionAtWar(packet.payload); // L15 5.05
    const existing = client.factions.get(change.listId); // L15 5.05
    client.factions.set(change.listId, { listId: change.listId, flags: factionFlagsAfterAtWar(existing?.flags ?? 0, change.flags), // L15 5.05
      standing: existing?.standing ?? 0 }); // L15 5.05
    client.events.emit("REPUTATION_CHANGED", {}); // L15 5.05
    return true; // L15 5.05
  } // L15 5.05
  if (packet.opcode === OPCODES.SMSG_SET_FACTION_VISIBLE) {
    const listId = parseFactionVisible(packet.payload);
    const existing = client.factions.get(listId);
    // Bit 0 of the flags is "visible", which is what makes a faction appear on the sheet.
    client.factions.set(listId, { listId, flags: (existing?.flags ?? 0) | 1, standing: existing?.standing ?? 0 });
    client.events.emit("REPUTATION_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SET_FORCED_REACTIONS) {
    client.forcedReactions.clear();
    for (const reaction of parseForcedReactions(packet.payload)) client.forcedReactions.set(reaction.factionId, reaction.rank);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ACHIEVEMENT_EARNED) {
    const earned = parseAchievementEarned(packet.payload);
    if (earned.playerGuid === client.state.selfGuid) client.achievements.set(earned.achievementId, earned.date);
    client.events.emit("ACHIEVEMENT_EARNED", { achievementId: earned.achievementId, mine: earned.playerGuid === client.state.selfGuid });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CRITERIA_UPDATE) {
    const update = parseCriteriaUpdate(packet.payload);
    client.criteria.set(update.criteriaId, update.counter);
    client.events.emit("ACHIEVEMENT_STATE_CHANGED", { kind: "criteria", criteriaId: update.criteriaId, timeElapsed: update.timeElapsed });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ACHIEVEMENT_DELETED) {
    const reader = new PacketReader(packet.payload);
    client.achievements.delete(reader.u32());
    client.events.emit("ACHIEVEMENT_STATE_CHANGED", { kind: "deleted" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CRITERIA_DELETED) {
    const reader = new PacketReader(packet.payload);
    client.criteria.delete(reader.u32());
    client.events.emit("ACHIEVEMENT_STATE_CHANGED", { kind: "deleted" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ALL_ACHIEVEMENT_DATA || packet.opcode === OPCODES.SMSG_RESPOND_INSPECT_ACHIEVEMENTS) {
    const inspect = packet.opcode === OPCODES.SMSG_RESPOND_INSPECT_ACHIEVEMENTS;
    const data = parseAchievementData(packet.payload, inspect);
    if (!inspect) {
      client.achievements.clear();
      client.criteria.clear();
      for (const entry of data.completed) client.achievements.set(entry.achievementId, entry.date);
      for (const entry of data.criteria) client.criteria.set(entry.criteriaId, entry.counter);
      client.events.emit("CHARACTER_SHEET_CHANGED", {});
      client.events.emit("ACHIEVEMENT_STATE_CHANGED", { kind: "list" });
    } else if (data.playerGuid !== undefined) {
      client.inspectAchievements = {
        guid: data.playerGuid,
        completed: new Map(data.completed.map((entry) => [entry.achievementId, entry.date])),
        criteria: new Map(data.criteria.map((entry) => [entry.criteriaId, entry.counter])),
      };
      client.events.emit("ACHIEVEMENT_STATE_CHANGED", { kind: "inspect", guid: data.playerGuid });
    }
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SERVER_FIRST_ACHIEVEMENT) {
    parseServerFirstAchievement(packet.payload);
    return client.ignorePacket(packet);
  }
  if (packet.opcode === OPCODES.SMSG_TALENTS_INFO) {
    const talents = parseTalentsInfo(packet.payload);
    // A pet's talents share the opcode and are not the character's own. Both are kept: the
    // talent window shows the pet's tree beside the character's, and the packet's leading byte
    // is the only thing that says which of the two just arrived.
    if (talents.pet) client.petTalents = talents;
    else client.talents = talents;
    client.events.emit("TALENTS_CHANGED", { pet: talents.pet });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_TALENTS_INVOLUNTARILY_RESET) {
    client.events.emit("TALENTS_CHANGED", { pet: false });
    return true;
  }
  if (packet.opcode === OPCODES.MSG_TALENT_WIPE_CONFIRM) {
    // A quote, not a change: the talents move only after the answer, with SMSG_TALENTS_INFO. A
    // zero guid is the core's answer to one: ResetTalents found no talent spent
    // (SkillHandler.cpp:83-87, Player.cpp:4002-4006) — said, and nothing is asked.
    const quote = parseTalentWipeConfirm(packet.payload);
    client.talentWipeConfirm = quote.guid === 0n ? undefined : { ...quote, receivedAt: performance.now() };
    if (quote.guid !== 0n) client.events.emit("TALENT_WIPE_CONFIRM", { guid: quote.guid, cost: quote.cost });
    else client.onSpellStatus?.(formatGlobalStringByName("ERR_TALENT_WIPE_ERROR", [], "Очки талантов не расходовались."), true);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_INSPECT_TALENT) {
    // The packed guid comes first, so this is not `SMSG_TALENTS_INFO`'s shape (InspectProtocol.ts).
    const inspection = parseInspectTalent(packet.payload);
    client.inspections.set(inspection.guid, inspection);
    client.events.emit("INSPECT_TALENT_READY", { guid: inspection.guid });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_EQUIPMENT_SET_LIST) {
    client.equipmentSets = parseEquipmentSetList(packet.payload);
    client.pendingEquipmentSets.clear();
    client.events.emit("CHARACTER_SHEET_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_EQUIPMENT_SET_SAVED) {
    // The set that was just saved, now with the id it will be deleted and re-saved under. The
    // server does not re-send the list, so the set is folded in here or it stays invisible until
    // the next login.
    const saved = parseEquipmentSetSaved(packet.payload);
    const existing = client.equipmentSets.find((set) => set.setId === saved.setId);
    client.pendingEquipmentSets.confirm(saved.setId);
    // Wow.exe 0x5ae760: the guid names the set and ends its wait; a zero guid drops it instead.
    if (existing && saved.guid === 0n) client.equipmentSets = client.equipmentSets.filter((set) => set !== existing);
    else if (existing) existing.guid = saved.guid;
    client.events.emit("CHARACTER_SHEET_CHANGED", {});
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_EQUIPMENT_SET_USE_RESULT) {
    // The core writes a zero here whatever happened, and only documents 4 as "inventory full".
    // It is an inventory failure rather than a character one, so it goes where the bags show it.
    const result = parseEquipmentSetUseResult(packet.payload);
    // The stock equipment manager's EQUIPMENT_SWAP_FINISHED (FrameXmlEquipmentSetsLive.ts) waits on this.
    client.events.emit("EQUIPMENT_SET_USE_RESULT", { result });
    if (result !== 0) {
      client.itemMessage = { text: "Не удалось надеть набор: инвентарь заполнен", error: true };
      client.onItemMessage?.();
    }
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ITEM_TIME_UPDATE) {
    // 5.22: Item::SendTimeUpdate, seconds left (Item.cpp:1039). Wow.exe 0x6e6330 → 0x707070 keeps
    // the item's end as now + seconds; here the item's own field takes the seconds through the
    // state (the store hears it), as SMSG_ITEM_ENCHANT_TIME_UPDATE below, for an item this client has.
    const update = parseItemTimeUpdate(packet.payload);
    client.state.patchField(update.itemGuid, UPDATE_FIELDS.ITEM_FIELD_DURATION.offset, update.duration);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ITEM_ENCHANT_TIME_UPDATE) {
    const update = parseEnchantTimeUpdate(packet.payload);
    // The item's duration field is milliseconds as of the update block that carried it; the
    // packet restates what is left in whole seconds (Player::AddEnchantmentDuration divides by
    // 1000). Writing it back keeps the field the one place a countdown reads from — through the
    // state, so the store hears it, and only for an item this client has seen.
    client.state.patchField(update.itemGuid,
      UPDATE_FIELDS.ITEM_FIELD_ENCHANTMENT_1_1.offset + update.slot * 3 + 1, update.duration * 1000);
    client.events.emit("ITEM_ENCHANT_TIME_UPDATE", { ...update, receivedAt: performance.now() });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SOCKET_GEMS_RESULT) {
    const result = parseSocketGems(packet.payload);
    // This packet is authoritative too, and can precede the general object update. Slots 2-5
    // (SOCK_ENCHANTMENT_SLOT … BONUS_ENCHANTMENT_SLOT), the id word of each.
    for (const [index, enchantment] of result.enchantments.slice(0, 4).entries()) {
      client.state.patchField(result.itemGuid, UPDATE_FIELDS.ITEM_FIELD_ENCHANTMENT_1_1.offset + (index + 2) * 3, enchantment);
    }
    client.events.emit("SOCKET_GEMS_RESULT", result);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_READ_ITEM_OK || packet.opcode === OPCODES.SMSG_READ_ITEM_FAILED) {
    const readGuid = parseGuidOnly(packet.payload);
    // The refusal carries its own SMSG_INVENTORY_CHANGE_FAILURE; only OK opens the reader.
    if (packet.opcode === OPCODES.SMSG_READ_ITEM_OK) {
      // A mail copy carries its text by item guid (CMSG_ITEM_TEXT_QUERY), not as template pages (5.28).
      const text = client.itemTexts.get(readGuid);
      client.events.emit("ITEM_TEXT_OPENED", text === undefined ? { kind: "item", guid: readGuid } : { kind: "item", guid: readGuid, text });
    }
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ITEM_REFUND_INFO_RESPONSE || packet.opcode === OPCODES.SMSG_ITEM_REFUND_RESULT) {
    handleItemRefund(client, packet);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CROSSED_INEBRIATION_THRESHOLD) {
    parseInebriation(packet.payload);
    return client.ignorePacket(packet);
  }
  if (packet.opcode === OPCODES.SMSG_DURABILITY_DAMAGE_DEATH) {
    // Sent empty (Player.cpp:4888): dying cost 10 % durability, the amounts follow in item fields.
    // 5.22: Wow.exe 0x50c810 writes DURABILITYDAMAGE_DEATH as a system line (0x509dd0) and nothing more.
    client.recordSystemLine(formatGlobalStringByName("DURABILITYDAMAGE_DEATH", [], "Предметы вашей экипировки утратили 10% прочности."));
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_LEARNED_DANCE_MOVES) {
    return client.ignorePacket(packet);
  }
  if (packet.opcode === OPCODES.SMSG_PROPOSE_LEVEL_GRANT) {
    return client.ignorePacket(packet);
  }
  if (packet.opcode === OPCODES.SMSG_REFER_A_FRIEND_FAILURE) {
    parseReferAFriendFailure(packet.payload);
    return client.ignorePacket(packet);
  }
  return false;
}
