# Project map

For someone who edits the client by hand: what is running, how the data flows, what lies in which folder and where to
start a typical change. The numbers were taken on 10.12.2026, after `src/browser` was sorted into folders (plan, 13.10).

## What runs during the game

| What | Where the code is | What it does |
| --- | --- | --- |
| The page (a browser tab or an Electron window) | `src/browser/`, `src/world/`, `src/auth/` | draws the world and the interface, reads the input, talks to the game server itself in the server's protocol |
| The page's workers | `src/browser/renderworker/`, the `*.worker.ts` files | world rendering in a separate thread (if enabled), model poses, parsing of tiles and animations, relief volume |
| The gateway (Node.js, port 8090) | `src/gateway/` | forwards bytes between the page's WebSocket and the TCP of the game servers (`/auth`, `/world`); reads the files of the WoW client and of the dataset and serves them to the page over HTTP |
| The game servers (auth 3724, world 8085) | outside the project | decide the outcome of every game action |
| The Electron shell | `electron/` | the window, the processor cores, starting the gateway in the built version |

In development the page is served by Vite (port 5173), in the built form it is `dist/web`. Running and building are described in the
[README](../README.md) and [`bat/README.md`](../bat/README.md).

## How the data flows

**Login and world.** The page opens a WebSocket to the gateway, the gateway opens TCP to the server and forwards bytes both
ways. Login is [`src/auth/`](../src/auth/) (SRP6). [`src/transport/`](../src/transport/) cuts bytes into packets,
[`src/protocol/`](../src/protocol/) reads and writes the fields. World packets are received by
[`WorldClient.ts`](../src/world/WorldClient.ts), which hands them out to handlers by topic, the `*Handlers.ts` files
next to it; a handler parses the packet with a function from `*Protocol.ts` and writes the result into the fields of `WorldClient` and into
the world state ([`WorldState.ts`](../src/world/WorldState.ts)). Opcode numbers and update
fields are generated tables in `src/generated/` (the source is TrinityCore,
`tools/generate-protocol.mjs`).

**The frame.** Everything "current" lies in one object, `game`
([`game/Context.ts`](../src/browser/game/Context.ts)): the connection, the world state, the data clients,
the renderer. It is filled by [`app/Login.ts`](../src/browser/app/Login.ts) (the connection) and
[`app/EnterWorld.ts`](../src/browser/app/EnterWorld.ts) (entering the world and the data clients). Every frame
[`game/Loop.ts`](../src/browser/game/Loop.ts) reads the world state and the input
([`input/`](../src/browser/input/)), moves the player (physics and collisions are in `game/`) and hands the frame
to the renderer (`renderer.draw`).

**Rendering.** The world is drawn by [`render/WorldRenderer3D.ts`](../src/browser/render/WorldRenderer3D.ts) on
Three.js. The page talks to it through [`render/ClientRenderer.ts`](../src/browser/render/ClientRenderer.ts):
the same set of commands is executed by a renderer in the page or by a renderer in a worker
([`renderworker/`](../src/browser/renderworker/)). What exactly to draw (models, buildings, ground, water,
light, sky, effects) lies in folders by subsystem (the table below).

**Assets.** The project contains no game files. The gateway reads the client's MPQs and the dataset's DBCs and gives the page
textures, models, tiles and tables. Small tables are lines in
[`gateway/CatalogRoutes.ts`](../src/gateway/CatalogRoutes.ts), the other routes are in
[`gateway/Gateway.ts`](../src/gateway/Gateway.ts). On the page they are requested by the clients from
[`data/`](../src/browser/data/) and from the subsystem folders (`*Client.ts`).

**The interface.** In the world the stock WoW UI runs: its Lua is executed in Lua 5.1 built into WASM
([`lua/`](../src/browser/lua/)). Frames and their drawing into the DOM are handled by
[`ui/framexml_compat/`](../src/browser/ui/framexml_compat/). The answers to API functions (`UnitHealth`,
`GetRealmName`, …) are in [`framexml/`](../src/browser/framexml/), in folders by area of the game; in
`framexml/runtime/` are the function table (`FrameXmlWorldSeam.ts`), the answers from the real world
(`LiveWorldSeam.ts`) and the start of the whole interface on entering the world (`FrameXmlWorldMount.ts`). The login and character selection screens are [`glue/`](../src/browser/glue/).
HTML windows, settings and shared interface parts are [`ui/`](../src/browser/ui/).

## The folders of `src/`

| Folder | Files | What is there |
| --- | --- | --- |
| `src/browser/` | 1,321 | the page: the table below |
| `src/world/` | 203 | the world client: `WorldClient.ts`, packet handlers by topic (`*Handlers.ts`), packet formats by topic (`*Protocol.ts`), the world state `WorldState.ts`: the section below |
| `src/gateway/` | 124 | the gateway: `Gateway.ts`, table routes, reading of MPQs, DBCs and maps |
| `src/auth/`, `src/transport/`, `src/protocol/` | 13 | login (SRP6), WebSocket and cutting into packets, reading and writing of fields |
| `src/generated/` | 10 | facades of the generated tables; the tables themselves are in `client-data/` and `protocol-data/` and are not edited by hand |

### `src/browser/`

Only `main.ts` (assembling the page from its parts), `style.css` and 26 one-line forwarding files are left in the
root; the forwarding files are explained in "Layout rules". A folder's file and line counts include its subfolders.

| Folder | Files | Lines | What is there | The largest |
| --- | --- | --- | --- | --- |
| `app/` | 13 | 2,625 | starting the page: login, entering the world, the "an app, not a page" behavior, starting the renderer in a worker | `EnterWorld.ts` |
| `game/` | 83 | 21,441 | the current world: the `game` object, the frame, physics, collisions, camera, models of the game's rules (bags, repair, spell checks) | `Collision.ts`, `Physics.ts` |
| `input/` | 30 | 8,346 | keyboard and mouse: controls, movement, key bindings, actions | `Controls.ts`, `Movement.ts` |
| `render/` | 27 | 25,525 | the world renderer and what surrounds it: the page's commands, the scene camera, the frame budget and limit, memory accounting, measurements | `WorldRenderer3D.ts`: 19,973 |
| `renderworker/` | 27 | 3,943 | the renderer in a worker: the message protocol, frame encoding, the renderer's stand-in on the page | `RenderWorkerClient.ts` |
| `models/` | 31 | 13,891 | M2 models and their animation: assembly, poses, the WVM/WVA format, the character atlas | `AnimatedModel.ts`: 3,523 |
| `units/` | 49 | 6,801 | creatures and players in the scene: weapons in the hands and on the back, mounts, vehicles, standing poses, fading in and out | `VehiclePassengerPose.ts` |
| `gameobjects/` | 12 | 2,044 | game objects: their animation, elevators, transports | `TransportMotion.ts` |
| `effects/` | 38 | 11,636 | particles, ribbons, projectiles, spell visuals, weapon glow, camera shake | `Particles.ts`, `SpellVisualLifecycle.ts` |
| `wmo/` | 26 | 6,367 | buildings (WMO): the model, materials, portals and room visibility, lamps | `WmoModel.ts` |
| `terrain/` | 21 | 9,564 | the ground: tiles, layer blending, grass, the horizon, finding the zone | `Terrain.ts`: 3,043 |
| `water/` | 3 | 2,001 | water and other liquids | `Water.ts` |
| `environment/` | 12 | 1,321 | placing models and buildings on tiles: tile parsing, indexes, the request queue | `EnvironmentTileDecode.ts` |
| `lighting/` | 32 | 7,858 | light: world lighting, shadows, local light sources, quality levels | `CascadedShadows.ts`, `WorldLighting.ts` |
| `sky/` | 31 | 9,355 | sky, clouds, fog, weather, wind, the "cinematic" frame processing | `CinematicPost.ts` |
| `relief/` | 17 | 2,530 | relief volume on the ground, buildings and models (turned on by a setting) | `ReliefShader.ts` |
| `minimap/` | 9 | 1,425 | minimap data: tiles, geometry, belonging to a building | `WmoMinimapSelect.ts` |
| `portrait/` | 5 | 1,729 | portraits: a separate small scene with a camera | `PortraitRenderer.ts` |
| `sound/` | 3 | 1,176 | sound (outside the plan, the code is kept) | `Sound.ts` |
| `data/` | 57 | 10,306 | data from the gateway: table clients (`*Client.ts`, `*Metadata.ts`), textures, the cache, the gateway's address | `TextureLoad.ts` |
| `framexml/` | 409 | 111,855 | the stock UI in the world: the start and the API answers, in folders by area of the game: the table below | `runtime/LiveWorldSeam.ts`: 10,677 |
| `ui/` | 213 | 56,523 | HTML windows, settings, tooltips, the minimap, nameplates, the 2D layer of the scene (`SimpleScene.ts`) | `WindowSchema.ts` |
| `ui/framexml_compat/` | 33 | 16,961 | executing FrameXML: frames, their properties and drawing into the DOM | `FrameXmlDomRenderer.ts`: 6,010 |
| `glue/` | 74 | 21,248 | the login, realm selection and character selection screens | `GlueWidgets.ts`: 3,504 |
| `lua/` | 4 | 1,019 | Lua 5.1 in WASM and the bridge to it | `LuaApi.ts` |
| `macro/` | 5 | 1,115 | macro conditions and parsing | `MacroOptions.ts` |
| `bench/` | 27 | 10,991 | the measurement stand: scenes, a run, reports | `LiveFormalRenderBenchmarkHost.ts` |
| `lab/` | 3 | 1,346 | the page `character-lab.html`: a character without a login and without a server | `CharacterLab.ts` |

### `src/browser/framexml/`

The stock UI asks the client through API functions; the answers are here. A window usually has several files
with a common beginning of the name: `FrameXmlAuction.ts` is the window's API answers, `…Live.ts` is data from the real world,
`…Canned.ts` is data for the development page `framexml.html`, `…Owner.ts` and `…Controller.ts` are who opens the stock window
and when, `…Mount.ts` is attaching the window on entering the world. In the root of the folder are
`main.ts` (the page `framexml.html`) and one forwarding file.

| Folder | Files | Lines | What is there |
| --- | --- | --- | --- |
| `runtime/` | 48 | 33,111 | the start of the interface and the shared part: `FrameXmlBoot.ts`, `FrameXmlWorldMount.ts`, the function table `FrameXmlWorldSeam.ts`, the answers `LiveWorldSeam.ts` and `CannedWorldSeam.ts`, the stubs `FrameXmlNeutralApi.ts`, CVars, saved variables, fonts, login and logout events |
| `addons/` | 9 | 1,874 | addons: loading, states, addons of TSWoW modules |
| `hud/` | 20 | 5,312 | action bars: slots and their availability, the pet bar, totems, stances, control of another creature, vehicles, runes |
| `input/` | 11 | 1,950 | controls: movement, camera, targeting, key bindings and their window |
| `macros/` | 8 | 1,169 | macros and their window |
| `combat/` | 14 | 2,585 | the combat log, combat text, spell events, threat |
| `units/` | 18 | 2,333 | information about units: power, reactions, portraits, models in windows, the pet, bosses |
| `tooltips/` | 8 | 1,680 | tooltips: items and spells, units, talents, quests |
| `spells/` | 11 | 2,946 | spells, the spellbook, professions |
| `talents/` | 9 | 2,207 | talents and glyphs |
| `character/` | 30 | 5,974 | the character window: stats, titles, currency, reputation, skills, equipment sets, companions, the dressing room, inspecting another player |
| `achievement/` | 8 | 2,318 | achievements |
| `items/` | 40 | 8,595 | bags, bank, guild bank, the cursor with an item, item actions, sockets, durability, loot |
| `mail/` | 12 | 2,327 | mail and reading of letters and books |
| `auction/` | 6 | 2,264 | the auction house |
| `npc/` | 45 | 7,539 | NPC windows: gossip, vendor and repair, trainer, flights, stables, barber shop, charters and the tabard |
| `quests/` | 21 | 3,317 | quests: the log, the quest giver window, icons on the map |
| `map/` | 14 | 2,510 | the world map, the minimap, the zone map, zone information |
| `chat/` | 4 | 1,768 | chat: API functions, colors, windows |
| `social/` | 29 | 10,078 | friends, guild, raid, group, the dungeon finder, the calendar, trade between players |
| `pvp/` | 22 | 3,729 | arena, battlegrounds, the scoreboard, queues, world states |
| `menu/` | 12 | 2,857 | the game menu, settings, help and GM requests |
| `popups/` | 8 | 2,536 | the server's questions and their confirmation windows |

### `src/world/`

The folder is still flat; the files differ by the ending of the name.

| Files | How many | What is there |
| --- | ---: | --- |
| `WorldClient.ts` | 1 (6,763 lines) | the world client class: fields, which are what the client knows about the world and the character; commands to the server (`castSpell`, `sendMovement`, `offerTradeItem` …); `#dispatch`, which hands out the packets that arrived |
| `<Topic>Handlers.ts` | 34 (4,602 lines) | what to do with a packet that arrived: a function `handle…(client, packet)` made of `if (packet.opcode === OPCODES.SMSG_…)` branches; it answers `true` if the packet is its own |
| `<Topic>Protocol.ts` | 62 | the packet format: `parse…` reads, `build…` writes; keeps no state |
| `WorldState.ts` and the rest | 106 | the objects of the world and their movement, rules (spells, cooldowns, combat, transport), message texts |

The handlers are asked in three rounds; the order is set by `#dispatch`:

- **First** (`#handleUtilityPacket`, 16 files): `Time`, `Gossip`, `Loot`, `Auction`, `LfgQueue`, `Guild`,
  `Mail`, `Trade`, `Duel`, `Group`, `Chat`, `Item`, `Trainer`, `Death`, `SpellCast`, `Cooldown`. A packet
  taken here ends `#dispatch`: the end of the method (`#activateMover`, `#checkTarget`, `onStateChange`) is not
  executed. The same handlers work while entering the world, before the main loop starts.
- **Then** `MovementControl`: changes the server expects to be acknowledged (teleport, speed, map change).
- **The main chain**: object updates and the movement of neighbors (in `#dispatch` itself), then
  `CharacterProgress`, `QuestLog`, `SpellLog`, `Combat`, `GameObject`, `World`, `Party`, `Pet`, `LootRoll`,
  `GuildBank`, `Calendar`, `Channel`, `Contact`, `Petition`, `Lfg`, `Pvp`, `Session`. After any of them
  the end of `#dispatch` is executed.

Each packet has one branch, so the order of files inside a round decides nothing. Members of `WorldClient`
marked `@internal` (there are 86) are open only for the handler files: the page's code does not call them. A new
handler file means a call in `WorldClient.ts` and a line in `SOURCE_FAMILIES.worldClient`
(`tests/source-pins.mjs`); `tests/opcode-coverage.test.mjs` will remind you of a missing line.

## Where to start a change

- **The server sent a packet and the client does not understand it.** In the page's console, `webclientUnhandledOpcodes()`
  shows what arrived and was dropped. Parsing is a pure function in `src/world/<Topic>Protocol.ts`; the call and
  the write into the state are an `if (packet.opcode === OPCODES.SMSG_…)` branch in `src/world/<Topic>Handlers.ts`
  (look for neighboring packets of the same topic by opcode name in `src/world/`; the rounds of handlers are described above).
  Verify the packet's fields against the TrinityCore core, not against a guess.
- **The interface asks for an API function that does not exist or answers empty.** The function's name is in the table in
  `framexml/runtime/FrameXmlWorldSeam.ts`; the real answer is a method in `framexml/runtime/LiveWorldSeam.ts`, the answer for
  the development page `framexml.html` is in `CannedWorldSeam.ts`. The functions still answered by
  a stub are listed in `framexml/runtime/FrameXmlNeutralApi.ts`.
- **A stock window shows the wrong thing.** Find the window's folder in the `framexml/` table above; the window's API answers are in
  the file without an ending (`auction/FrameXmlAuction.ts`), the data from the world is in `…Live.ts`.
- **The page needs a table from a DBC.** Reading is `src/gateway/<Name>Metadata.ts`, the route's line is in
  `src/gateway/CatalogRoutes.ts`, the client on the page is `src/browser/data/<Name>Client.ts`, modeled on
  `RealmCategoryClient.ts`. After a gateway change you need `node tools/build-gateway.mjs` and a gateway restart.
- **A new setting.** The description is in `SETTING_DEFINITIONS` in `ui/SettingsModel.ts`; it is applied in
  `applySettings` in `ui/Settings.ts`. For a graphics setting the same call is repeated in
  `render/RendererGraphicsSettings.ts`, so that the test stand draws the same as the game; a test compares the two lists.
- **Something is drawn wrong.** Look by subsystem: a model or an animation is `models/` and `units/`, a building is
  `wmo/`, the ground is `terrain/`, light and shadows are `lighting/`, sky and weather are `sky/`, a spell effect is
  `effects/`. The render pass itself and the order of the frame are in `render/WorldRenderer3D.ts`.
- **A key or the mouse.** Bindings are `input/Bindings.ts`, actions by key are `input/Actions.ts`,
  movement is `input/Movement.ts`.

The check for any change: `node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit` and the test of your
area, `npm run test:file -- tests/<name>.test.mjs`. Tests import the sources by the path
`../dist/code/...`: at run time it is read as `src/...`, and no build is needed.

## Layout rules

- A new file goes into the folder of its subsystem. New files are not added to the root of `src/browser/`.
- Files are moved by a tool, not by hand: `tools/move-sources.mjs` moves files by a "from → to" list
  and itself rewrites the imports in the sources, tests and tools and the paths in the documents. What it cannot
  decide (a file name that a test joins to a folder at run time) it prints as a list; those places
  are fixed by hand. The order: `--check` before the move, `--dry-run`, the move, `--check` after it (the list of
  paths that do not exist must not grow), a type check, the tests of the affected files.
- Local projects that lie next to the client outside its git import the client's sources by
  path. For each such file a one-line forwarding file is left in the old place
  (`export * from "./models/Wvm.js"`); there are 27 of them: 26 in the root of `src/browser/` and one in the root of `framexml/`. The client's own code imports
  the new path. A forwarding file can be deleted once the neighbor moves to the new path; the key `--shim-for <folder>`
  creates them during a move.

## What is not sorted yet

The layout work of 10.12 removed 426 files from the root of `src/browser/` and sorted 407 files of `framexml/` by area
of the game; the split of 10.12 moved the packet handlers out of `WorldClient.ts` (10,970 lines → 6,763). Next in the
plan (13.11–13.13):

- **Flat folders:** `ui/` with 213 files (to be sorted after the HTML windows are removed, item 4.17: most
  of these files will go), `src/world/` with 203, `src/gateway/` with 124.
- **Large files:** `render/WorldRenderer3D.ts` with 19,973 lines, `framexml/runtime/LiveWorldSeam.ts` with
  10,677, `world/WorldClient.ts` with 6,763 (what is left in it is the fields and about 450 short commands; the longest
  method is 135 lines), `ui/framexml_compat/FrameXmlDomRenderer.ts` with 6,010,
  `framexml/runtime/CannedWorldSeam.ts` with 4,812, `framexml/runtime/FrameXmlWorldMount.ts` with 4,787,
  `gateway/Gateway.ts` with 4,566. In total `src` has 4 files longer than 5,000 lines and 13 from 2,000 to 5,000.
