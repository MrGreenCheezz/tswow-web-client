/**
 * Game objects: the template a query answers, and the two animations the server plays on an object.
 *
 * One of `WorldClient`'s packet handlers: `#dispatch` there offers a packet to each in turn, and a handler answers
 * `true` when the packet is its own. The state it fills and the commands that ask for these packets are in
 * `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import { PacketReader } from "../protocol/PacketReader.js";
import { GO_DESPAWN_ANIM_INDEX } from "./GameObjectDespawn.js";
import {
  parseGameObjectCustomAnim, parseGameObjectDespawnAnim, parseGameObjectQueryResponse,
} from "./GameObjectProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

export function handleGameObject(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_GAMEOBJECT_QUERY_RESPONSE) {
    const template = parseGameObjectQueryResponse(packet.payload);
    // A miss is stored as null so the entry is never asked for twice.
    const reader = new PacketReader(packet.payload);
    const entry = template?.entry ?? (reader.u32() & 0x7fffffff);
    client.gameObjectTemplates.set(entry, template ?? null);
    client.settleGameObjectTemplateWaiters(entry, template);
    client.onGameObjectsChanged?.();
    client.events.emit("QUERY_CACHE_CHANGED", { kind: "gameObject", id: entry });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_GAMEOBJECT_CUSTOM_ANIM) {
    const custom = parseGameObjectCustomAnim(packet.payload);
    client.onGameObjectAnimation?.(custom.guid, custom.animation);
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_GAMEOBJECT_DESPAWN_ANIM) {
    // The only warning a mined vein gives that it is going; the destroy update comes later.
    // 11.11 (6.03): and only that removes it. Wow.exe's handler (0x0070bef0) plays the model's Despawn and nothing
    // more (GameObjectAnimation.ts, GO_DESPAWN_ANIM_INDEX); the clip pins the object past its destroy until it ends.
    // GameObject::Delete sends this, then the object leaves the map and its destroy follows (GameObject.cpp:1001).
    const guid = parseGameObjectDespawnAnim(packet.payload);
    client.onGameObjectAnimation?.(guid, GO_DESPAWN_ANIM_INDEX);
    return true;
  }
  return false;
}
