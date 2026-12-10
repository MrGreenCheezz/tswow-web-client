/**
 * The guild: its roster, the answer to a guild query, the info line, an invitation, and the results and events of
 * guild commands. The guild bank is in `GuildBankHandlers.ts`.
 *
 * One of `WorldClient`'s packet handlers, of those asked first (`#handleUtilityPacket` there): a handler answers
 * `true` when the packet is its own, and a packet taken here skips the end of `#dispatch`. The state it fills and the
 * commands that ask for these packets are in `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import { UPDATE_FIELDS } from "../generated/updateFields.js";
import { GE_BANK_TEXT_CHANGED, GE_GUILDBANKBAGSLOTS_CHANGED } from "./GuildBankProtocol.js";
import {
  GE_MOTD, guildErrorText, parseGuildCommandResult, parseGuildEvent, parseGuildInfo, parseGuildInvite,
  parseGuildQueryResponse, parseGuildRoster,
} from "./GuildProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import { guildEventText } from "./WorldMessageTexts.js";
import type { WorldClient } from "./WorldClient.js";

export function handleGuild(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_GUILD_ROSTER) {
    client.guildRoster = parseGuildRoster(packet.payload);
    for (const member of client.guildRoster.members) {
      // 06.11 (9.05): the roster row's sex and class, not an answer: a later query still brings the race.
      client.names.seed(member.guid, member.name, { race: 0, gender: member.gender, classId: member.classId });
    }
    client.onGuildChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_GUILD_QUERY_RESPONSE) {
    const guild = parseGuildQueryResponse(packet.payload);
    // 3.12 (04.10, L4): the name goes to the cache; an answer only the unit tooltip asked for,
    // about someone else's guild, leaves the player's own guild slot alone (GuildNameCache.ts).
    const ownGuildId = client.state.objects.get(client.state.selfGuid ?? 0n)?.fields.get(UPDATE_FIELDS.PLAYER_GUILDID.offset);
    if (client.guildNames.accept(guild.guildId, guild.name, ownGuildId)) return true;
    client.guildQuery = guild;
    client.onGuildChanged?.();
    if (client.tabardVendorGuid !== 0n) {
      client.events.emit("TABARD_VENDOR_CHANGED", { guid: client.tabardVendorGuid });
    }
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_GUILD_INFO) {
    client.guildInfo = parseGuildInfo(packet.payload);
    client.onGuildChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_GUILD_INVITE) {
    client.guildInvite = parseGuildInvite(packet.payload);
    client.onGuildChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_GUILD_COMMAND_RESULT) {
    const result = parseGuildCommandResult(packet.payload);
    client.guildMessage = result.result === 0 ? undefined : { text: guildErrorText(result.result, result.name), error: true };
    // A successful roster or membership change is easiest to reflect by asking again.
    if (result.result === 0) client.requestGuildRoster();
    client.onGuildChanged?.();
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_GUILD_EVENT) {
    const event = parseGuildEvent(packet.payload);
    const who = event.params[0] ?? "";
    client.guildMessage = { text: event.type === GE_MOTD ? `Гильдия: ${who}` : guildEventText(event.type, event.params), error: false };
    client.requestGuildRoster();
    client.onGuildChanged?.();
    // The bank's own events (a tab bought or renamed, the new total, the daily reset) reach the vault.
    if (event.type >= GE_GUILDBANKBAGSLOTS_CHANGED && event.type <= GE_BANK_TEXT_CHANGED) {
      client.events.emit("GUILD_BANK_CHANGED", { guildEvent: { type: event.type, params: event.params } });
    }
    return true;
  }
  return false;
}
