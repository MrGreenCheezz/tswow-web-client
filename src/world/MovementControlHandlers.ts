/**
 * One of `WorldClient`'s packet handlers: `#dispatch` there offers a packet to each in turn, and a handler answers
 * `true` when the packet is its own. This one is asked before the main chain, and a packet it takes skips the end of
 * `#dispatch`. It is `async` and awaits nothing today; `#dispatch` awaits it, and that turn of the microtask queue
 * per packet is left as it was.
 */
import { OPCODES } from "../generated/opcodes.js";
import { buildCharacterGuid } from "./CharacterProtocol.js";
import { isPlayerGhost } from "./Fields.js";
import {
  ackOpcodeForSpeed, buildForcedSpeedAck, buildKnockBackAck, buildMovementToggleAck, buildNotActiveMover,
  buildTeleportAck, buildWorldportAck, isForcedSpeed, isMovementToggle, knockBackMovement, movementToggleFor,
  parseClientControlUpdate, parseForcedSpeed, parseKnockBack, parseMovementToggle, parseMultipleMoves,
  parseNewWorld, parseTeleportRequest, parseTransferAborted, parseTransferPending,
} from "./MovementAckProtocol.js";
import { MOVEMENT_FLAGS } from "./MovementProtocol.js";
import { applyMovementToggle, refusalTakesControl } from "./MoverStates.js";
import {
  isSplineMoveState, isSplineSpeed, parseFlightSplineSync, parseSplineMoveState, parseSplineSpeed,
} from "./SplineStateProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

/**
 * The changes the server pushes and waits to have acknowledged.
 *
 * Until the ack arrives the server discards the player's movement entirely, so a portal, a
 * hearthstone or a spirit-healer revive used to leave the character frozen until relog; and a
 * speed change is only applied when its ack comes back, so mounts and sprints did nothing.
 */
export async function handleMovementControl(client: WorldClient, packet: WorldPacket): Promise<boolean> {
  if (packet.opcode === OPCODES.SMSG_TRANSFER_PENDING) {
    client.pendingTransfer = parseTransferPending(packet.payload);
    client.onCombatStatus?.(`переход на карту ${client.pendingTransfer.mapId}`, client.attacking, false);
    return true;
  }

  if (packet.opcode === OPCODES.SMSG_NEW_WORLD) {
    const world = parseNewWorld(packet.payload);
    const transportTransfer = client.pendingTransfer?.mapId === world.mapId
      && client.pendingTransfer.transportEntry !== undefined;
    client.pendingTransfer = undefined;
    client.awaitingTransportArrivalMapId = transportTransfer ? world.mapId : undefined;
    // A template answer from the old map cannot authorize an interaction in the new one.
    client.settleAllGameObjectTemplateWaiters();
    // Nor can a question asked there: the innkeeper and the trainer stayed behind, and the core
    // binds a player to the instance left only while still inside it (Player::Update).
    client.binderConfirm = undefined;
    client.talentWipeConfirm = undefined;
    client.endInstanceLock();
    client.missiles.dispose(); // 11.02-E: the note lived on a unit of the old map (Wow.exe unit+0xf68)
    client.missileCollisions.dispose(); // 11.02 (11.11)
    client.targetHistory.reset(); // L2 1.10: 0x6e6020 → 0x528c30 clears last target, enemy and friend
    // TrinityCore removes the player from the old map, sends NEW_WORLD, then recreates self,
    // transport and visibility after WORLDPORT_ACK (Player.cpp:1887-1907; Map.cpp:3045-3080).
    // It therefore has no old-map OUT_OF_RANGE packet to retire these client objects. Keep the
    // controlled player through that small gap so the mover and its live auras remain valid,
    // but retire every neighbour, pet, transport and game object before the next animation frame.
    const selfGuid = client.state.selfGuid;
    const self = selfGuid === undefined ? undefined : client.state.objects.get(selfGuid);
    const ghostWorldport = self !== undefined && isPlayerGhost(self);
    if (ghostWorldport) {
      // MSG_CORPSE_QUERY projects an instance corpse onto its entrance map while the ghost is
      // outside. After WORLDPORT_ACK the core has placed the character on the new map (and may
      // auto-resurrect it in the corpse's dungeon), so that old projection is now stale.
      client.corpse = undefined;
      client.onDeathChanged?.();
    }
    const retired = new Set(client.state.clearExcept(selfGuid));
    // Packet-owned data can arrive without an object CREATE. No old-map visibility update
    // will retire those GUIDs after transfer, so include them even when no scene object exists.
    for (const cache of [client.auras, client.casts, client.taxiNodeStatus, client.spiritHealerTimers, client.questGiverStatus]) {
      for (const guid of cache.keys()) if (guid !== selfGuid) retired.add(guid);
    }
    for (const guid of retired) client.retireWorldObject(guid);
    // 5.23: what was asked on the old map is about objects that are gone.
    client.questGiverQueue.reset(performance.now());
    client.mapId = world.mapId;
    // The new map's own SMSG_INSTANCE_DIFFICULTY follows the WORLDPORT_ACK (5.28).
    client.instanceDifficulty = undefined;
    // Zone weather and scripted light are scoped to the map. A server that does not send an
    // explicit clear packet on transfer must not leave the previous zone's Dalaran/raid sky in
    // the new map while its first world packets are arriving.
    client.weather = undefined;
    client.lightOverrides.clear(); // 15.11 (sky8, 7.67): Wow.exe empties its list with the world (0x007f1d30)
    // With a transport, NEW_WORLD writes transport.pos (deck-local), not the player's world
    // location. The core relocates the player after WORLDPORT_ACK and sends absolute XYZ in the
    // destination self CREATE. Until then the renderer/terrain must have no false position.
    const position = transportTransfer
      ? undefined : { x: world.x, y: world.y, z: world.z, orientation: world.orientation };
    if (selfGuid !== undefined) {
      if (position) client.state.move(selfGuid, { flags: 0, position });
      else client.state.invalidatePosition(selfGuid);
    }
    // An old selected unit is gone after a map transfer. This also stops local melee/repeat
    // state without sending a speculative selection packet while WORLDPORT_ACK is in flight.
    client.checkTarget();
    // A battleground's end refuses the character's mover and leaves it to the client to drop that
    // at the teleport (Battleground.cpp BlockMovement: «no need to send with uint8(1)»); the core
    // allows the mover again on arrival without a packet (Player::SendInitialPacketsBeforeAddToMap).
    // Start over as at login: `#activateMover` claims the character after this packet, behind the ACK.
    client.movementReady = false;
    client.controlledGuid = undefined;
    // 11.02-A review: nor is any unit of the old map predicted any more.
    client.state.predictedGuid = undefined;
    client.controlRefusedGuid = undefined;
    client.controlAnnounced = false;
    // Nothing the player does counts until this is sent.
    client.connection.send(OPCODES.MSG_MOVE_WORLDPORT_ACK, buildWorldportAck());
    // The handler for ACK changes the player's map synchronously. Query only afterwards, so
    // QueryHandler resolves either the actual destination-map corpse or its removal on revive.
    if (ghostWorldport) client.queryCorpse();
    client.onWorldChanged?.(world.mapId, position);
    // The stock UI's PLAYER_LEAVING_WORLD/PLAYER_ENTERING_WORLD pair (FrameXmlWorldEntry.ts).
    client.events.emit("WORLD_TRANSFER", { mapId: world.mapId });
    client.onStateChange?.(client.state);
    return true;
  }

  if (packet.opcode === OPCODES.MSG_MOVE_TELEPORT_ACK) {
    const request = parseTeleportRequest(packet.payload);
    // Same-map teleports use this path rather than SMSG_NEW_WORLD. The reply goes out at once:
    // HandleMoveTeleportAck reads only `packedGuid, u32 counter, u32 time` (MovementHandler.cpp
    // :213-266, neither checked), and until it arrives HandleMovementOpcodes drops every movement
    // packet (:285-290) — so nothing sent after this can land at the old point.
    const reply = () => {
      client.connection.send(OPCODES.MSG_MOVE_TELEPORT_ACK,
        buildTeleportAck(request.guid, request.counter, Math.trunc(performance.now()) >>> 0));
      client.moverPacketSent(request.guid); // NET-21: Wow.exe 0x007413f0 case 199 → 0x0071f0c0
    };
    if (client.state.selfGuid !== undefined && request.guid === client.state.selfGuid) client.selfTeleported(request.movement, reply);
    else {
      // A client-moved creature (a vehicle, a charmed mob): Unit::NearTeleportTo has already
      // relocated it server-side (Unit.cpp:14054-14058), so it is snapped here too — or the next
      // movement packet this client sends for it would carry the old position back.
      client.state.teleport(request.guid, request.movement);
      reply();
    }
    client.onStateChange?.(client.state);
    return true;
  }

  // Everybody else's movement state. No acknowledgement exists for any of these — they are the
  // server-controlled twin of the FORCE family below, and they never name the player's own
  // mover, so applying them on receipt is the whole of the handling.
  if (isSplineMoveState(packet.opcode)) {
    const state = parseSplineMoveState(packet.opcode, packet.payload);
    client.state.applyMovementFlag(state.guid, state.flag, state.set);
    // 11.02-A: except a creature this client drives: `Unit::SetRooted` roots a non-player with the
    // spline opcode even while a client moves it (Unit.cpp:12306-12318), and its own next packet
    // would write the bit away — so the root is kept as its toggle as well.
    if (state.flag === MOVEMENT_FLAGS.root && state.guid === client.controlledGuid && state.guid !== client.state.selfGuid) {
      client.movementStateOf(state.guid).rooted = state.set;
    }
    return true;
  }

  if (isSplineSpeed(packet.opcode)) {
    const speed = parseSplineSpeed(packet.opcode, packet.payload);
    client.state.setSpeed(speed.guid, speed.name, speed.value);
    return true;
  }

  if (packet.opcode === OPCODES.SMSG_FLIGHT_SPLINE_SYNC) {
    const sync = parseFlightSplineSync(packet.payload);
    client.state.resyncSpline(sync.guid, sync.progress, performance.now());
    return true;
  }

  if (packet.opcode === OPCODES.SMSG_MOVE_KNOCK_BACK) {
    const knockBack = parseKnockBack(packet.payload);
    // Nothing moves until this goes back: `HandleMoveKnockBackAck` is what commits the position,
    // so a client that stays silent is one the server never launched. 5.01: and what it says is
    // what everybody else is shown (the core relays it as MSG_MOVE_KNOCK_BACK), so it already
    // says falling, from a fall clock of 0, along the server's jump — not the standing state
    // the character was in a moment before.
    const after = knockBackMovement(knockBack, client.currentMovement(knockBack.guid));
    client.connection.send(OPCODES.CMSG_MOVE_KNOCK_BACK_ACK, buildKnockBackAck(knockBack, after));
    client.moverPacketSent(knockBack.guid); // NET-21: the heartbeats of the arc start 500 ms after it
    if (knockBack.guid === client.state.selfGuid) {
      // Echoed by every acknowledgement until the physics reports its own fall.
      client.movementExtra = { fallTime: 0, jump: after.jump };
      // Wow.exe drops an open loot window on a knock back of the player (0x0072D1B0: 0x0071B6B0
      // → 0x00523640, the CMSG_LOOT_RELEASE sender), as it does on a near teleport.
      if (client.loot) client.closeLoot();
      // The flags only: the character is predicted locally, so `move` puts it where it is.
      client.state.move(knockBack.guid, after);
    }
    client.onKnockBack?.(knockBack);
    return true;
  }

  if (packet.opcode === OPCODES.SMSG_MULTIPLE_MOVES) {
    // The state a character logs in already holding: rooted, feather-falling, walking on water,
    // hovering. Each block is one of those packets in its own right and wants its own reply.
    for (const move of parseMultipleMoves(packet.payload)) {
      const toggle = movementToggleFor(move.opcode);
      if (!toggle) continue;
      client.connection.send(toggle.ackOpcode, buildMovementToggleAck(
        { guid: move.guid, counter: move.counter, name: toggle.name, value: undefined, ackOpcode: toggle.ackOpcode },
        client.currentMovement(move.guid)));
      client.moverPacketSent(move.guid); // NET-21
      applyMovementToggle(client.movementStateOf(move.guid), toggle.name, undefined);
    }
    return true;
  }

  if (packet.opcode === OPCODES.SMSG_CLIENT_CONTROL_UPDATE) {
    const control = parseClientControlUpdate(packet.payload);
    // Who the client may move. The server drops every movement packet from a client that has
    // not named its mover, and says nothing about it — so this reply is what keeps the character
    // moving at all. The claim spells the guid in full; the release is read packed by the core.
    if (control.allowed) client.connection.send(OPCODES.CMSG_SET_ACTIVE_MOVER, buildCharacterGuid(control.guid));
    else client.connection.send(OPCODES.CMSG_MOVE_NOT_ACTIVE_MOVER, buildNotActiveMover(control.guid));
    // M7-0: a refusal takes control away only from the unit it names. A late (vehicle, 0) after
    // (character, 1) must not leave the character unable to move. Before any allowance the
    // implicit mover is the character claimed at login (`#activateMover`).
    if (control.allowed) {
      client.movementReady = true;
      client.controlledGuid = control.guid;
    } else if (refusalTakesControl(client.controlledGuid, client.movementReady, client.state.selfGuid, control.guid)) {
      client.movementReady = false;
      client.controlledGuid = undefined;
    }
    // 11.02-A: a unit other than the character is now moved from here (Mover.ts): its positions are
    // this client's own, and a spline root kept from an earlier drive no longer says anything.
    const other = client.controlledGuid !== client.state.selfGuid ? client.controlledGuid : undefined;
    if (control.allowed && other !== undefined) client.movementStateOf(other).rooted = false;
    client.state.predictedGuid = other;
    // 11.02-A review: and nobody else's last packet carries it on any more (WorldState.settlePredicted).
    if (other !== undefined) client.state.settlePredicted(other);
    client.controlRefusedGuid = control.allowed ? undefined : control.guid;
    // From here on the server decides who moves what. Without this the claim made at login
    // would be re-made on the very next packet and take back control the server just revoked.
    client.controlAnnounced = true;
    client.onMovementStatus?.(client.movementReady, client.movementPacketsSent);
    return true;
  }

  if (packet.opcode === OPCODES.SMSG_TRANSFER_ABORTED) {
    client.pendingTransfer = undefined;
    const aborted = parseTransferAborted(packet.payload);
    client.onCombatStatus?.(`${aborted.text} (карта ${aborted.mapId})`, client.attacking, true);
    return true;
  }

  if (isForcedSpeed(packet.opcode)) {
    const speed = parseForcedSpeed(packet.opcode, packet.payload);
    client.connection.send(ackOpcodeForSpeed(speed.name), buildForcedSpeedAck(speed, client.currentMovement(speed.guid)));
    client.moverPacketSent(speed.guid); // NET-21
    // M7-0: the rate belongs to the unit the packet names (the character's map is `speeds`).
    client.speedsOf(speed.guid).set(speed.name, speed.speed);
    if (speed.guid === client.state.selfGuid) {
      // The state object too, and not only the physics map above: every OTHER rider's speed
      // reaches `state.setSpeed` through the MSG_MOVE_SET_* relay, so the renderer's mount gait
      // (A2's `unitTravelSpeed`) could pace a stranger's horse and not the owner's — the one
      // mount that is on screen in every session. Same store, same drop-on-default semantics.
      client.state.setSpeed(speed.guid, speed.name, speed.speed);
    }
    return true;
  }

  if (isMovementToggle(packet.opcode)) {
    const toggle = parseMovementToggle(packet.opcode, packet.payload);
    client.connection.send(toggle.ackOpcode, buildMovementToggleAck(toggle, client.currentMovement(toggle.guid)));
    client.moverPacketSent(toggle.guid); // NET-21
    // Acknowledged and then remembered. Acknowledging alone is what the client used to do, and
    // it is why a levitate, a water-walking buff and a root were all agreed to and then walked
    // straight through. M7-0: remembered for the unit named, the character's own being `movementState`.
    applyMovementToggle(client.movementStateOf(toggle.guid), toggle.name, toggle.value);
    return true;
  }

  return false;
}
