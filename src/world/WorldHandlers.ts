/**
 * One of `WorldClient`'s packet handlers: `#dispatch` there offers a packet to each in turn, and a handler answers
 * `true` when the packet is its own. The state it fills and the commands that ask for these packets are in
 * `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import { parseAreaSpiritHealerTime, parseCorpseMapPosition, parseSpiritHealerConfirm } from "./DeathProtocol.js";
import {
  parseDungeonDifficulty, parseEncounterFrame, parseInstanceDifficulty, parseInstanceLockWarning,
  parseInstanceMapId, parseInstanceResetFailed, parseRaidGroupOnly, parseRaidInstanceInfo, parseRaidInstanceMessage,
} from "./InstanceProtocol.js";
import {
  activateTaxiReplyText, buildTaxiQuery, parseActivateTaxiReply, parseShowTaxiNodes, parseTaxiNodeStatus,
  TAXI_REPLY_OK,
} from "./TaxiProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import {
  buildCinematicAck, parseAreaTriggerMessage, parseBuildingDamage, parseCinematicId, parseDefenseMessage,
  parseOverrideLight, parsePhaseShift, parseSummonRequest, parseWeather, parseZoneUnderAttack,
} from "./WorldMessageProtocol.js";
import {
  instanceResetFailedText, instanceResetText, raidInstanceText, zoneUnderAttackText,
} from "./WorldMessageTexts.js";
import type { WorldClient } from "./WorldClient.js";

/**
 * The world around the character: weather, banners, flight paths, instances, corpses.
 *
 * Slice P4. Most of it is one packet in and a line of state out, but three of them are a
 * conversation the server is waiting on — a cinematic holds the player's view until it is told
 * the show is over, a movie stalls whatever script is behind it, and a summon offer expires.
 */
export function handleWorld(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_WEATHER) {
    client.weather = parseWeather(packet.payload);
    client.events.emit("WEATHER_CHANGED", client.weather);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_OVERRIDE_LIGHT) {
    // A zone lit by a script rather than by the time of day. Held rather than drawn: which
    // light row wins belongs to the renderer's own tables.
    const next = parseOverrideLight(packet.payload);
    // 15.11 (sky8, 7.67): what the light reads (0x412 → 0x007f11a0, 0x007f10a0).
    client.lightOverrides.receive(next.areaLightId, next.overrideLightId, next.milliseconds, performance.now());
    client.events.emit("WEATHER_CHANGED", client.weather);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_AREA_TRIGGER_MESSAGE) {
    client.events.emit("WORLD_MESSAGE", { text: parseAreaTriggerMessage(packet.payload), kind: "banner" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_DEFENSE_MESSAGE) {
    const message = parseDefenseMessage(packet.payload);
    client.events.emit("WORLD_MESSAGE", { text: message.text, kind: "defense" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ZONE_UNDER_ATTACK) {
    const areaId = parseZoneUnderAttack(packet.payload);
    client.events.emit("WORLD_MESSAGE", { text: zoneUnderAttackText(client.knownName("area", areaId)), kind: "defense" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_TRIGGER_CINEMATIC || packet.opcode === OPCODES.SMSG_TRIGGER_MOVIE) {
    const id = parseCinematicId(packet.payload);
    const movie = packet.opcode === OPCODES.SMSG_TRIGGER_MOVIE;
    // Skipped, deliberately — the plan puts cinematics outside this client. Skipping still has
    // to be said out loud: until the client answers, its view stays bound to the server's
    // camera creature and it cannot see its own character.
    if (movie) client.connection.send(OPCODES.CMSG_COMPLETE_MOVIE, buildCinematicAck());
    else {
      client.connection.send(OPCODES.CMSG_NEXT_CINEMATIC_CAMERA, buildCinematicAck());
      client.connection.send(OPCODES.CMSG_COMPLETE_CINEMATIC, buildCinematicAck());
    }
    client.events.emit("WORLD_MESSAGE", { text: `${movie ? "Ролик" : "Кинематика"} ${id} пропущен${movie ? "" : "а"}`, kind: "system" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SET_PHASE_SHIFT) {
    client.phaseMask = parsePhaseShift(packet.payload);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_DESTRUCTIBLE_BUILDING_DAMAGE) {
    const damage = parseBuildingDamage(packet.payload);
    client.events.emit("BUILDING_DAMAGE", damage);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SUMMON_REQUEST) {
    client.summonRequest = parseSummonRequest(packet.payload);
    client.summonExpiresAt = performance.now() + client.summonRequest.timeoutMilliseconds;
    client.requestName(client.summonRequest.summoner);
    client.events.emit("SUMMON_REQUEST", client.summonRequest);
    return true;
  }

  if (packet.opcode === OPCODES.SMSG_SHOWTAXINODES) {
    const menu = parseShowTaxiNodes(packet.payload);
    if (menu.guid !== client.pendingTaxiGuid && menu.guid !== client.pendingGossipServiceGuid) return true;
    client.pendingTaxiGuid = 0n;
    client.consumeGossipService(menu.guid);
    client.retriedNewTaxiPath = false;
    client.taxiMessage = undefined;
    client.taxiMenu = menu;
    client.events.emit("TAXI_MENU", client.taxiMenu);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_TAXINODE_STATUS) {
    const status = parseTaxiNodeStatus(packet.payload);
    // A burst of these arrives at login, one per flight master in view.
    client.taxiNodeStatus.set(status.guid, status.known);
    client.events.emit("TAXI_NODE_STATUS_CHANGED", { guid: status.guid, known: status.known });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_ACTIVATETAXIREPLY) {
    const reply = parseActivateTaxiReply(packet.payload);
    const menu = client.pendingTaxiActivationMenu;
    if (!menu || client.taxiMenu !== menu) return true;
    client.pendingTaxiActivationMenu = undefined;
    const guid = menu.guid;
    const text = activateTaxiReplyText(reply);
    client.taxiMessage = { text, error: reply !== TAXI_REPLY_OK };
    if (reply === TAXI_REPLY_OK) client.taxiMenu = undefined;
    client.events.emit("TAXI_CHANGED", { guid, reply });
    client.onCombatStatus?.(text, client.attacking, reply !== TAXI_REPLY_OK);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_NEW_TAXI_PATH) {
    // Empty by design: a node was just discovered, and the status packet that follows says
    // which. Asking for the menu again is what the original client does with it.
    client.events.emit("WORLD_MESSAGE", { text: "Открыт новый маршрут полёта", kind: "system" });
    if (client.pendingTaxiGuid !== 0n && !client.retriedNewTaxiPath) {
      client.retriedNewTaxiPath = true;
      client.connection.send(OPCODES.CMSG_TAXIQUERYAVAILABLENODES, buildTaxiQuery(client.pendingTaxiGuid));
    }
    return true;
  }

  if (packet.opcode === OPCODES.MSG_SET_DUNGEON_DIFFICULTY || packet.opcode === OPCODES.MSG_SET_RAID_DIFFICULTY) {
    const difficulty = parseDungeonDifficulty(packet.payload);
    if (packet.opcode === OPCODES.MSG_SET_RAID_DIFFICULTY) {
      client.raidDifficulty = difficulty.difficulty;
      // 1.08: as the dungeon's below (Wow.exe 0x5255a0 with its third argument set). On a map with the dynamic
      // difficulty flag, Map.dbc 0x100, Wow.exe leaves this word and calls 0x52d8d0 instead; that is not modelled.
      if (difficulty.inGroup && client.group) client.group.raidDifficulty = difficulty.difficulty;
    } else {
      client.dungeonDifficulty = difficulty.difficulty;
      // Group::SetDungeonDifficulty answers each member with inGroup set and sends no group
      // list; the client writes the group's value from it too (Wow.exe 0x525530).
      if (difficulty.inGroup && client.group) client.group.dungeonDifficulty = difficulty.difficulty;
    }
    client.events.emit("INSTANCE_CHANGED", { difficulty: difficulty.difficulty });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_INSTANCE_DIFFICULTY) {
    const difficulty = parseInstanceDifficulty(packet.payload);
    client.instanceDifficulty = difficulty.difficulty;
    client.instancePlayerDifficulty = difficulty.dynamic ? 1 : 0; // 5.28 (L6): the second word
    client.events.emit("INSTANCE_CHANGED", { difficulty: difficulty.difficulty });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_RAID_INSTANCE_INFO) {
    client.lockouts = parseRaidInstanceInfo(packet.payload);
    client.events.emit("INSTANCE_CHANGED", { lockouts: client.lockouts.length });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_RAID_INSTANCE_MESSAGE) {
    const message = parseRaidInstanceMessage(packet.payload);
    client.events.emit("WORLD_MESSAGE", {
      text: raidInstanceText(message.type, client.knownName("map", message.mapId), message.secondsLeft),
      kind: "system",
    });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_INSTANCE_RESET) {
    client.events.emit("WORLD_MESSAGE", { text: instanceResetText(client.knownName("map", parseInstanceMapId(packet.payload))), kind: "system" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_INSTANCE_RESET_FAILED) {
    const failure = parseInstanceResetFailed(packet.payload);
    client.events.emit("WORLD_MESSAGE", { text: instanceResetFailedText(failure.reason, client.knownName("map", failure.mapId)), kind: "system" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_RESET_FAILED_NOTIFY || packet.opcode === OPCODES.SMSG_UPDATE_LAST_INSTANCE) {
    parseInstanceMapId(packet.payload);
    return client.ignorePacket(packet);
  }
  if (packet.opcode === OPCODES.SMSG_INSTANCE_SAVE_CREATED || packet.opcode === OPCODES.SMSG_UPDATE_INSTANCE_OWNERSHIP) {
    // One word each, and this build hardcodes both: a bind was created, the party owns the
    // instance. Nothing to read, but they are answered for rather than dropped.
    return client.ignorePacket(packet);
  }
  if (packet.opcode === OPCODES.SMSG_INSTANCE_LOCK_WARNING_QUERY) {
    // The question the stock INSTANCE_LOCK dialog and the native prompt ask; SMSG_NEW_WORLD and
    // SMSG_INSTANCE_DIFFICULTY came first (the core sends this from InstanceMap::AddPlayerToMap).
    const warning = parseInstanceLockWarning(packet.payload);
    const receivedAt = performance.now();
    client.instanceLock = {
      expiresAt: receivedAt + warning.milliseconds, encounterMask: warning.encounterMask,
      previouslySaved: warning.previouslySaved, mapId: client.mapId ?? 0, difficulty: client.instanceDifficulty ?? 0, receivedAt,
    };
    client.events.emit("INSTANCE_LOCK_START", warning);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_RAID_GROUP_ONLY) {
    const only = parseRaidGroupOnly(packet.payload);
    // 3.22a: INSTANCE_BOOT_START/STOP and the deadline behind GetInstanceBootTimeRemaining (0x513ad0).
    client.events.emit("INSTANCE_BOOT", { milliseconds: only.homebindMilliseconds });
    // 0/0 only ends the warning (Player.cpp:22422); Wow.exe 0x6e3c10 prints nothing for it.
    if (only.homebindMilliseconds > 0 || only.reason !== 0) client.events.emit("WORLD_MESSAGE", {
      text: only.homebindMilliseconds > 0
        ? `Только для рейда: выход через ${Math.round(only.homebindMilliseconds / 1000)} с`
        : "Только для рейда",
      kind: "system",
    });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_UPDATE_INSTANCE_ENCOUNTER_UNIT) {
    client.events.emit("ENCOUNTER_FRAME", parseEncounterFrame(packet.payload));
    return true;
  }

  if (packet.opcode === OPCODES.SMSG_AREA_SPIRIT_HEALER_TIME) {
    const timer = parseAreaSpiritHealerTime(packet.payload);
    client.spiritHealerTimers.set(timer.guid, { milliseconds: timer.milliseconds, receivedAt: performance.now() });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SPIRIT_HEALER_CONFIRM) {
    const healer = parseSpiritHealerConfirm(packet.payload);
    client.spiritHealerConfirm = healer;
    client.events.emit("SPIRIT_HEALER_CONFIRM", { guid: healer });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CORPSE_MAP_POSITION_QUERY_RESPONSE) {
    client.corpseMapPosition = parseCorpseMapPosition(packet.payload);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CORPSE_NOT_IN_INSTANCE) {
    client.events.emit("WORLD_MESSAGE", { text: "Тело осталось в подземелье", kind: "system" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_FORCED_DEATH_UPDATE) {
    // Empty, and it means the release timer starts again from here.
    client.events.emit("WORLD_MESSAGE", { text: "Отсчёт освобождения духа сброшен", kind: "system" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_CLEAR_FAR_SIGHT_IMMEDIATE
    || packet.opcode === OPCODES.SMSG_MOVE_SET_CAN_TRANSITION_BETWEEN_SWIM_AND_FLY
    || packet.opcode === OPCODES.SMSG_MOVE_UNSET_CAN_TRANSITION_BETWEEN_SWIM_AND_FLY) {
    // Declared and never built. Grepping the whole core for each of these three finds only the
    // enum value and its `STATUS_NEVER` table row — no `WorldPacket` is ever constructed with
    // them, and for the two transition opcodes even the acknowledgement handler that would
    // receive the reply reads its fields and discards them (`MovementHandler.cpp:800`).
    //
    // So there is no layout to write down: anything here would be inferred from the shape of a
    // sibling rather than read off a sender, which is the one thing this client does not do.
    // They are named so the coverage ratchet counts them and so one arriving from somewhere
    // else is a fact in the log rather than a silent drop.
    return client.ignorePacket(packet);
  }
  return false;
}
