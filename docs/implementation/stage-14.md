# Stage 14. Live acceptance

> Part of the [implementation plan](https://github.com/MrGreenCheezz/tswow-web-client/blob/a6ea642fe3d524aa127bfb4d2795ab2ddad7a70f/docs/archive/IMPLEMENTATION_PLAN.ru.md). The items of the stage are in the [work plan](../WORK_PLAN.md).

**How a live session is run.**
- **Permission.** The live check runs on the owner's realm (auth/world/MySQL are the owner's processes). An agent runs it only with the owner's explicit permission for that session, does not start or restart the owner's servers, and does not use other people's accounts. P1 with a second player needs a second simultaneous session.
- **Preparation.**
  - The build: either the local Electron (`bat\21 Build - app.bat`: Vite does not hold 5173) or Vite dev — one of the two.
  - If `src/gateway/**` changed in the milestone, the gateway has been restarted (0.1).
  - The test characters are known: "Test" («Тестовый»), class 13 HERO, level 80; class checks need a standard class and, if possible, a DK.
  - The initial state is recorded with a read-only SELECT: inventory, money, quests, the bind location. Credentials are not written into reports.
- **During the session.**
  - For each item: the steps, the expected result, the actual result, the evidence — a screenshot, packets from the "Packets" diagnostics («Пакеты»), the server state by SELECT before and after.
  - For measurements — a v2 recording (`webclientRecordFreezes()`).
- **At the end of the session.**
  - `webclientUnhandledOpcodes()` and `webclientPacketErrors()` are empty or explained;
  - `copy(frameXmlWorld().errors)` — 0 new ones;
  - `frameXmlWorld().api.filter(r => !r.neutral)` after the main windows have been opened — only voice and BN.
- **Result.** The plan item gets the status "accepted" (or "diverges" with the number of the new defect); a record in `docs/parity/parity-execution.ru.md`; the P0/P1 rows of the matrices are updated.
- **When.** A live session is held at the end of every milestone (V-1…V-6), for the items the milestone closed. The release (14.26) comes after V-6.

### 14.01–14.08 — P0
**Approach:** the rows of the P0 matrix (`parity-p0-matrix.ru.md`), each by the common criterion of the matrix. Each row has the plan items whose result it checks:
- **14.01** (login):
  - 1.19 — name error codes;
  - 2.07 — renaming;
  - 10.05 — connection status and the queue;
  - 10.06 — localized errors;
  - 10.07 — remembering the account;
  - 10.08 — the realm list.
- **14.02** (movement): 5.05–5.13; 5.06 — an observer sees the swimmer in the water.
- **14.03** (transitions):
  - 1.17 — a near teleport without a loading screen;
  - 2.01 — a dungeon portal;
  - 5.02 — taxi and the path from the create block;
  - 11.01 — a ship.
- **14.04** (combat):
  - 1.04 — stances and keys;
  - 5.01 — knockback;
  - 5.05 — the right button attacks;
  - 3.01 — the combat log;
  - 3.02 — `/castsequence`;
  - 1.14 — auto shot does not blink constantly.
- **14.05** (death):
  - 6.05 — the body is visible;
  - 2.01 — a ghost enters a dungeon to its body;
  - 3.06 — durability after death;
  - 2.02 — repair after death.
- **14.06** (quest): 1.12 — "Share" («Поделиться»); 3.13 — headers, the tracker, QuestPOI; a paid turn-in.
- **14.07** (loot and equipment):
  - 2.05 — a poison or a sharpening stone;
  - 2.06 — skinning;
  - 1.15 — a paladin's relic;
  - 3.12 — item comparison.
- **14.08** (logout): the 20-second timer on an account without Instant logout; 4.13 — the counter.

### 14.09–14.20 — P1
**Approach:** the rows of the P1 matrix (`parity-p1-matrix.ru.md`), plus the items:
- **14.09** — 2.02 repair, ItemExtendedCost with the server charging.
- **14.10** — reopening the trainer, profession and class, 3.29.
- **14.11** — 2.04 talent reset, 1.07 the second specialization, 3.12 talent tooltips.
- **14.14** — 1.21 winning an auction.
- **14.15** — 1.05 and 1.10: the portrait menu (trade, duel, assistant, focus, difficulty).
- **14.16** — social without chat: friends, adding and removing an ignore, /who; chat is out of the plan.
- **14.18** — 11.02 vehicles, 5.24 pets.
- **14.19** — 3.14 battleground (the scoreboard, "Leave" («Покинуть»), the flag through 2.01), 3.15 arena teams, 1.09 the PvP flag.

### 14.21 — Checks of the work of 28.09 (hand-off §5.2)
**Approach:** go through the list of hand-off §5.2 after 0.1. Among other things: titles (`/dbc/char-titles`), the feminine forms on a female character, "Trade" («Обмен») — after 1.05.

### 14.22 — Area triggers
**Approach:**
1. The Deadmines portal on foot: the teleport, `CMSG_AREATRIGGER` in "Packets" («Пакеты»).
2. A tavern outside a capital (for example, the Lion's Pride Inn («Гордость льва») in Goldshire): the rest flag and the icon at the portrait. Check the tavern's trigger with a read-only SELECT from `areatrigger_tavern`.
3. An "explore" objective — a quest from `areatrigger_involvedrelation`.
4. The WSG flag — if a battleground is available.

### 14.23 — Mechanisms and sound
**Approach:**
1. An armorer: repairing one item and all of them, guild repair.
2. An innkeeper: "Make this your home" («Сделать домом»), then the hearthstone.
3. A talent reset at the trainer with the price.
4. A stance and a form with the "1" key.
5. A poison or a sharpening stone; disenchanting; skinning.
6. A knockback from an NPC; Blink in a boss fight.
7. DK: runes, no Lua error on login (3.03).

### 14.24 — World and models
**Approach:**
1. Dungeons made of one WMO after 0.1 (7.01): walls, collision, camera, zone name, minimap.
2. The Stormwind guards: helmet, shoulders, sword, stance (6.01, 6.02, 6.04); a blacksmith with an emote state (6.03).
3. The Darkshire tavern against a frame of the original (7.02).
4. Stormwind from 70–150 yards (7.03).
5. Night in Elwynn (7.04).
6. A swimmer at the surface through a second player's eyes (5.06).
7. For visual items — frames before and after with the same camera and time of day.

### 14.25 — A paired reference of the original
**Approach:**
- The owner takes frames and video in `F:\Circle\Wow.exe` by the scene list of `CLIENT_PARITY_PLAN.md` §4: camera, time, weather, settings from `Config.wtf`.
- The comparison is `tools/compare-parity-png.mjs` (overlay, heat map, spread of repeats).
- Also here — the original's behavior for the open questions: an empty click on the AmmoSlot, the step and slope thresholds (5.07), the camera distance (5.14), collapsing the trainer's headers (3.29).

### 14.26 — The FPS gate and the release pass
**Approach:** the P0 scenes of 12.01 pass the approved threshold. All P0/P1 are accepted. 0 open S0/S1 except those the owner has ruled on. The remaining S2 come with a reproduction and a priority (`CLIENT_PARITY_PLAN.md` §7.7).
