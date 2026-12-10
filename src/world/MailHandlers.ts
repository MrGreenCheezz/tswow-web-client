/**
 * Mail: the letters in the box, the result of a mail command, and the notice of a new letter. The mailbox opening is
 * in `SessionHandlers.ts`.
 *
 * One of `WorldClient`'s packet handlers, of those asked first (`#handleUtilityPacket` there): a handler answers
 * `true` when the packet is its own, and a packet taken here skips the end of `#dispatch`. The state it fills and the
 * commands that ask for these packets are in `WorldClient.ts`.
 */
import { OPCODES } from "../generated/opcodes.js";
import {
  buildGetMailList, MAIL_DELETED, MAIL_ITEM_TAKEN, MAIL_MADE_PERMANENT, MAIL_MONEY_TAKEN, MAIL_OK,
  MAIL_RETURNED_TO_SENDER, mailErrorText, parseMailCommandResult, parseMailListResult, parseReceivedMail,
} from "./MailProtocol.js";
import type { WorldPacket } from "./WorldConnection.js";
import type { WorldClient } from "./WorldClient.js";

export function handleMail(client: WorldClient, packet: WorldPacket): boolean {
  if (packet.opcode === OPCODES.SMSG_MAIL_LIST_RESULT) {
    client.mail = parseMailListResult(packet.payload);
    for (const entry of client.mail.mails) if (entry.senderGuid !== 0n) client.requestName(entry.senderGuid);
    client.onMailChanged?.();
    client.events.emit("MAIL_STATE_CHANGED", { kind: "list" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_SEND_MAIL_RESULT) {
    const result = parseMailCommandResult(packet.payload);
    client.mailResult = result;
    if (result.error !== MAIL_OK) client.mailMessage = { text: mailErrorText(result.error), error: true };
    else {
      const done = result.command === MAIL_ITEM_TAKEN ? "Предмет забран"
        : result.command === MAIL_MONEY_TAKEN ? "Деньги забраны"
        : result.command === MAIL_DELETED ? "Письмо удалено"
        : result.command === MAIL_RETURNED_TO_SENDER ? "Письмо возвращено"
        : result.command === MAIL_MADE_PERMANENT ? "Письмо скопировано" : "Письмо отправлено";
      client.mailMessage = { text: done, error: false };
      // Every one of these changes the list, so refresh it rather than patch it locally.
      if (client.mailboxGuid !== 0n) client.connection.send(OPCODES.CMSG_GET_MAIL_LIST, buildGetMailList(client.mailboxGuid));
    }
    client.onMailChanged?.();
    client.events.emit("MAIL_STATE_CHANGED", { kind: "result" });
    return true;
  }
  if (packet.opcode === OPCODES.SMSG_RECEIVED_MAIL) {
    parseReceivedMail(packet.payload);
    client.mailMessage = { text: "Вам пришло письмо", error: false };
    client.onMailChanged?.();
    client.events.emit("MAIL_STATE_CHANGED", { kind: "received" });
    return true;
  }
  return false;
}
