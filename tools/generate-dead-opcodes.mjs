import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

/**
 * Writes an ignored local protocol report: every inbound opcode this core declares and never
 * builds, with the reason its family exists at all.
 *
 * The plan's slice P9 asks for this list explicitly, and asks for it to be *justified* rather than
 * merely enumerated. The justification has two halves and only one of them is a judgement call.
 *
 * The mechanical half is the same sentence for all of them, and it is what `tools/generate-
 * protocol.mjs` measured: the opcode is declared in `Opcodes.h`, dispatched in `Opcodes.cpp`, and
 * named by no other file in the 1400-odd sources of this core. Nothing in this build can construct
 * it, so no client of this build can receive it. That is a fact about the source, re-derived on
 * every run, and it is why this file is generated rather than written.
 *
 * The judgement half is the grouping: which feature each opcode belonged to, and why that feature
 * is absent. Those are the `FAMILIES` below, and every dead opcode must match exactly one of them
 * — an opcode that matches none fails the run rather than landing in a silent "other" bucket.
 * That is the whole point of doing it this way: a core upgrade that adds a dead opcode nobody has
 * thought about stops the build instead of quietly enlarging a list nobody reads.
 */

const projectRoot = fileURLToPath(new URL("..", import.meta.url));
const protocolDataDir = join(projectRoot, "src", "generated", "protocol-data");
const coveragePath = join(protocolDataDir, "opcodeCoverage.ts");
const outputPath = join(protocolDataDir, "dead-opcodes.md");
const checkOnly = process.argv.includes("--check");

/**
 * Ordered: the first family that matches an opcode claims it, so the narrow patterns come before
 * the broad ones. Each `why` is one paragraph and is the reason the *family* is dead, not a
 * restatement of the mechanical fact above.
 */
const SILENT = new Set([
  "SMSG_AUCTION_REMOVED_NOTIFICATION",
  "SMSG_CAMERA_SHAKE",
  "SMSG_DYNAMIC_DROP_ROLL_RESULT",
  "SMSG_GAMEOBJECT_RESET_STATE",
  "SMSG_GHOSTEE_GONE",
  "SMSG_LOOT_ITEM_NOTIFY",
  "SMSG_LOOT_SLOT_CHANGED",
  "SMSG_OPEN_CONTAINER",
  "SMSG_PLAYER_SKINNED",
  "SMSG_QUERY_OBJECT_POSITION",
  "SMSG_QUERY_OBJECT_ROTATION",
  "SMSG_ZONE_MAP",
]);

const FAMILIES = [
  {
    title: "Voice chat",
    match: (name) => /VOICE|COMSAT|ECHO_PARTY_SQUELCH/.test(name),
    why: "Blizzard's built-in voice chat: the 3.3.5 client supports all of it, the server not a single "
      + "line. TrinityCore never implemented the voice server (comsat), the sessions or the muting of "
      + "a party member. The opcodes are declared only to keep the numbers in step with the client's.",
  },
  {
    title: "Arena spectating",
    match: (name) => name.includes("COMMENTATOR"),
    why: "The commentator mode: a separate client that watches an arena from the side and receives the "
      + "positions and health of both teams. It existed only in Blizzard's tournament builds, and its "
      + "server half never reached any public source.",
  },
  {
    title: "Dance Studio",
    match: (name) => name.includes("DANCE"),
    why: "The Dance Studio of 3.x: a player composed a dance out of moves and saved it. The feature was "
      + "shown, postponed and cut; what is left of it is opcodes and empty windows in the client and "
      + "nothing in the core.",
  },
  {
    title: "Minigames",
    match: (name) => name.includes("MINIGAME"),
    why: "The minigame framework (the chess event in Karazhan is the only thing that ever used it). The "
      + "core moves the pieces as ordinary units with spells, so it needs no minigame protocol.",
  },
  {
    title: "Declared obsolete by the client itself",
    match: (name) => name.includes("OBSOLETE") || name === "SMSG_GOGOGO_OBSOLETE" || name === "SMSG_LOTTERY_RESULT_OBSOLETE",
    why: "The opcode's own name says it is dead: Blizzard kept the number taken so that the table would "
      + "not shift, and stopped sending it. The core follows the client.",
  },
  {
    title: "Debugging, cheats and GM tools",
    match: (name) => /CHEAT|DEBUG|GODMODE|DBLOOKUP|DUMP_OBJECTS|FORCEACTIONSHOW|FORCE_DISPLAY_UPDATE|FORCE_SEND_QUEUED_PACKETS|GAMESPEED_SET|GAMETIME|CHECK_FOR_BOTS|AFK_MONITOR|EXPECTED_SPAM_RECORDS|SERVER_BUCK_DATA|TEST_DROP_RATE|DAMAGE_CALC_LOG|SEND_ALL_COMBAT_LOG|DEBUGAURAPROC|SCRIPT_MESSAGE|PROFILEDATA|CHARACTER_PROFILE|SERVER_INFO_RESPONSE|SERVERINFO|GM_PLAYER_INFO|CHEAT_PLAYER_LOOKUP|FORCE_ANIM|SUSPEND_COMMS|SERVERTIME/.test(name),
    why: "Developer and GM tools: shift the time, turn cooldowns off, dump objects, look at someone "
      + "else's profile. The core does the same with `.` chat commands, which need no opcode at all, "
      + "because the answer arrives as an ordinary system message.",
  },
  {
    title: "Dropped by the core in favour of update fields",
    match: (name) => /HEALTH_UPDATE|SET_FACTION_ATWAR|PET_MODE|PET_RENAMEABLE|FORCE_SET_VEHICLE_REC_ID|INSPECT_RESULTS_UPDATE|RESET_RANGED_COMBAT_TIMER|SPELL_UPDATE_CHAIN_TARGETS/.test(name),
    why: "The core reports the same thing through an object's update fields rather than in a packet of "
      + "its own. The client would accept either; the core chose one, and the other stayed declared.",
  },
  {
    title: "Batched and compressed forms the core does not build",
    match: (name) => /MULTIPLE_PACKETS|COMPRESSED_MOVES|ITEM_QUERY_MULTIPLE_RESPONSE|FORCE_SEND|SERVER_BUCK/.test(name),
    why: "Traffic optimisations: several packets in one, a compressed batch of movements, one answer for "
      + "several items. The core always sends them one by one, which is much simpler and much slower, "
      + "but that is its choice and not a missing capability.",
  },
  {
    title: "Battle.net and accounts",
    match: (name) => /AUTH_SRP6|REDIRECT_CLIENT|INVALID_PROMOTION_CODE|REFER_A_FRIEND|KICK_REASON|CHARACTER_LOGIN_FAILED|PLAY_TIME_WARNING|TOGGLE_XP_GAIN|RWHOIS/.test(name),
    why: "Account plumbing: redirection to another world server, promotion codes, refer-a-friend, "
      + "parental control of play time. Part of it lives on the authentication server in 3.3.5, and "
      + "part never lived anywhere.",
  },
  {
    title: "A sound the core does not play",
    match: (name) => name === "SMSG_PET_DISMISS_SOUND",
    why: "The sound of a dismissed pet. The core does send its neighbour `SMSG_PET_ACTION_SOUND`, about "
      + "once per ten commands to a summoned pet, but never this one: the dismissal is voiced by the "
      + "visual effect of the spell itself.",
  },
  {
    title: "A combat log the client does not show",
    match: (name) => /AURACASTLOG|RESISTLOG|SPELLBREAKLOG|SPELL_CHANCE|COMBAT_EVENT_FAILED|NOTIFY_DEST_LOC_SPELL_CAST|RESUME_CAST_BAR/.test(name),
    why: "The detailed combat log of the vanilla days: separate packets for a resist, for an effect that "
      + "triggers, for an interrupt. By 3.3.5 all of it had moved into `SMSG_SPELLLOGEXECUTE` and "
      + "`SMSG_SPELLNONMELEEDAMAGELOG`, which the core sends and which slice P-1 closed.",
  },
  {
    title: "PvP queues: the core runs them with one opcode",
    match: (name) => /JOINED_BATTLEGROUND_QUEUE|REMOVED_FROM_PVP_QUEUE|BATTLEGROUND_INFO_THROTTLED|BATTLEFIELD_PORT_DENIED|PVP_QUEUE_STATS|REPORT_PVP_AFK_RESULT|BATTLEFIELD_MGR_EJECT_PENDING|BATTLEFIELD_MGR_STATE_CHANGE|ARENA_TEAM_CHANGE_FAILED/.test(name),
    why: "Specialised queue notices: \"you have joined\", \"you have been removed\", \"you are asking too "
      + "often\". The core runs the whole queue with one `SMSG_BATTLEFIELD_STATUS` (slice P-7), leaving "
      + "it included, and builds none of these variants.",
  },
  {
    title: "Looking for group before 3.3",
    match: (name) => /UPDATE_LFG_LIST|OPEN_LFG_DUNGEON_FINDER/.test(name),
    why: "The manual \"looking for group\" list of earlier versions. The Dungeon Finder, closed by slice "
      + "P-5, replaced it, and the core does not support the old list.",
  },
  {
    title: "GM tickets: branches the core does not have",
    match: (name) => /GMRESPONSE_CREATE_TICKET|GMRESPONSE_DB_ERROR|GM_TICKET_STATUS_UPDATE|GMTICKETSYSTEM_TOGGLE/.test(name),
    why: "The remaining branches of the ticket system: creation on behalf of a GM, a database error, a "
      + "state change of someone else's ticket. The core answers a player with five opcodes (slice P-8) "
      + "and uses none of the others. `CMSG_GMTICKETSYSTEM_TOGGLE` is also the only opcode in the whole "
      + "protocol that is declared as the server's under a `CMSG_` name: the name is wrong, the "
      + "direction is real.",
  },
  {
    title: "Refusals the core replaces with a line of chat",
    match: (name) => /_ERROR|_FAILED|_DENIED|_THROTTLED|NOT_IN_PARTY|NPC_WONT_TALK|PLAYERBINDERROR|BINDZONEREPLY|DISMOUNTRESULT|GROUP_CANCEL|GUILD_DECLINE|SUMMON_CANCEL|PET_BROKEN|PET_UNLEARN_CONFIRM|QUEST_FORCE_REMOVE|QUESTUPDATE_FAILED|CHANGEPLAYER_DIFFICULTY_RESULT|CHARACTER_PROFILE_REALM_CONNECTED/.test(name),
    why: "Refusals that have a window or a line of their own in the client: \"you are not in a group\", "
      + "\"this NPC will not talk to you\", \"binding failed\". The core answers almost everywhere with a "
      + "system message in chat, which is shorter to write and the same for every refusal.",
  },
  {
    // Named one by one on purpose. A `() => true` here would make this the bucket every future
    // dead opcode silently falls into, and the whole value of this file is that it cannot happen.
    title: "Details the core is silent about",
    match: (name) => SILENT.has(name),
    why: "The last group, and what marks it is negative: the core simply reports nothing about these and "
      + "relies on the client seeing the result in update fields or in the next packet. A camera shake, "
      + "an opened container, a skinned corpse, an object's rotation on request, a zone map: the 3.3.5 "
      + "client can handle all of it and never receives any.",
  },
];

function parseCoverage(source) {
  const inbound = new Map();
  const body = source.slice(source.indexOf("INBOUND_OPCODES"));
  for (const match of body.matchAll(/\["([A-Z_0-9]+)",\s*"(live|dead)"\]/g)) {
    if (!inbound.has(match[1])) inbound.set(match[1], match[2]);
  }
  if (inbound.size < 600) throw new Error(`Only ${inbound.size} inbound opcodes parsed from opcodeCoverage.ts`);
  return inbound;
}

function classify(dead) {
  const grouped = FAMILIES.map((family) => ({ ...family, opcodes: [] }));
  const unmatched = [];
  for (const name of dead) {
    const family = grouped.find((candidate) => candidate.match(name));
    if (family) family.opcodes.push(name);
    else unmatched.push(name);
  }
  if (unmatched.length > 0) {
    throw new Error(
      `${unmatched.length} dead opcodes belong to no family in tools/generate-dead-opcodes.mjs:\n  ${unmatched.join("\n  ")}`,
    );
  }
  return grouped.filter((family) => family.opcodes.length > 0);
}

function render(grouped, total, liveCount) {
  const sections = grouped.map((family) => {
    const list = family.opcodes.map((name) => `* \`${name}\``).join("\n");
    return `## ${family.title} (${family.opcodes.length})\n\n${family.why}\n\n${list}\n`;
  }).join("\n");

  return `# Dead inbound opcodes

Generated by `+ "`tools/generate-dead-opcodes.mjs`" + `. Do not edit by hand: change the table of families in the generator itself.

This is the explicit list of what the client does **not** handle, and of why that is not work left
undone but a fact about this build of the core.

Inbound opcodes declared: **${total + liveCount}**. Live: **${liveCount}**, all of them handled.
Dead: **${total}**.

The grounds are the same for every dead one and are measured again on each run of
\`npm run protocol:generate\`: the opcode is declared in \`Opcodes.h\`, dispatched in \`Opcodes.cpp\` and
**named nowhere else**, in none of the roughly 1400 sources of the core outside those two files.
So this build cannot construct it, and a client of this build cannot receive it.

The reverse is not true, and that cost us a whole family: "the server does not accept the opcode from a
client" does not mean "the server does not send it". Twenty-two \`MSG_\` opcodes are declared
\`Handle_NULL\` and are built by the core all the same; the report read the refusal as absence and did not
see them. That is why the sign of death here is the absence of a reference and not the handler's status.

There is exactly one trap, and it works the other way: the scan looks for the name in \`.cpp\` and \`.h\`
files and **does not tell a comment from code**. A commented-out mention makes an opcode "live". That
happened to \`SMSG_PET_GUIDS\` and to four of the \`MSG_MOVE_*\` family: the client names them and does not
parse them, because there is nothing to parse. The bias is deliberate: a false "live" costs one line in
the registry, a false "dead" costs a player frozen in place on the screens of those around them.

The families follow. Each explains why the opcode exists at all and why it is absent here. An opcode
that belongs to no family fails the generator: nobody reads a list that things can quietly be added to.

${sections}`;
}

const coverage = parseCoverage(await readFile(coveragePath, "utf8"));
const dead = [...coverage].filter(([, kind]) => kind === "dead").map(([name]) => name).sort();
const liveCount = coverage.size - dead.length;
const document = render(classify(dead), dead.length, liveCount);

if (checkOnly) {
  const current = await readFile(outputPath, "utf8").catch(() => "");
  if (current !== document) {
    throw new Error("The ignored protocol-data/dead-opcodes.md report is stale; run npm run deadopcodes:generate");
  }
  console.log(`Checked ${dead.length} dead opcodes across ${FAMILIES.length} families.`);
} else {
  await writeFile(outputPath, document, "utf8");
  console.log(`Wrote ${dead.length} dead opcodes across ${FAMILIES.length} families to ignored protocol-data/dead-opcodes.md.`);
}
