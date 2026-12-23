# TSWoW WebClient

**English** · [Русский](README.ru.md)

A WoW 3.3.5a (build 12340) client for TSWoW/TrinityCore that runs in a browser. There is one game and
several ways to start it:

- **the web version** is a page in the browser;
- **the Electron version** is the same page in a window of its own, whose processes are pinned to the
  performance cores and are not throttled in the background;
- **for other players**, your computer serves the game over the network, and the players open a link or
  start the app you sent them.

All of them share the same game code (`src/`).

The interface of the game is in Russian at the moment: the client is built around a Russian (ruRU) copy of
WoW 3.3.5a.

## What to run

All the launchers are in one folder, [`bat/`](bat/). The number in a name is its group: `0x` play, `1x` gateway,
`2x` build, `3x` other players. [`bat/README.md`](bat/README.md) describes each of them with its options.

| Task | Run | Result |
| --- | --- | --- |
| Develop in a browser | `01 Play - browser.bat` | starts the gateway and Vite, opens http://127.0.0.1:5173/ |
| Develop in Electron | `02 Play - app (dev).bat` | starts the gateway and Vite, opens the Electron window |
| Play on this machine | `21 Build - app.bat`, then `03 Play - app (built).bat` | `dist\electron\WoWWebClient.exe`, which starts the gateway itself |
| Check the built web version | `20 Build - game.bat`, then `23 Page - built.bat` | `dist\web` at http://127.0.0.1:5173/ |
| Make the kit for players | `30 Players - build kit.bat` | `dist\For players\` and `dist\For players.zip`, the file to send |
| Try the players' setup locally | `31 Players - test locally.bat` | the same server on `127.0.0.1` only, and the same app against it |
| Let other players in | `32 Players - start serving.bat` | the link `http://<PUBLIC_HOST>:8091/` |

The development launchers start only what is missing, each part in its own window. A gateway or a Vite server
that is already running is used as it is.

## Folders

| Folder | Contents |
| --- | --- |
| [`bat/`](bat/) | all the launchers: play, gateway, build, other players; the [guide](bat/README.md) also covers serving the game |
| [`electron/`](electron/) | the shell of the Electron version and its packaging ([`electron/README.md`](electron/README.md)) |

## Gateway

Without the gateway the page stays black, because the login screen reads the client's files through it. The gateway
connects the page to authserver and worldserver and serves resources from the client and the dataset.

- `10 Gateway - start.bat` builds and starts the gateway. The development launchers do this themselves.
- `11 Gateway - restart.bat` restarts the gateway after a TSWoW build. It rebuilds the gateway if `src/` has changed.
- `12 Gateway - stop.bat` stops the gateway, including one that is serving other players.
- `node tools\build-gateway.mjs` builds only the gateway (`src/gateway` and what it imports;
  `tsconfig.gateway.json`) into `dist\code` in a few seconds, without the page and without `vite build`, so a type
  error in the page's code does not get in the way. With `--check` it builds nothing and reports whether the build is
  older than the gateway's sources (exit code 0 means older). `npm run build` builds the page, the Electron version
  and the tests.
- The built `WoWWebClient.exe` starts the gateway itself and stops it when its window closes.
- `32 Players - start serving.bat` starts a gateway that is open to other players. Development on this machine goes
  through the same gateway.

## How it works

```text
Browser or Electron window
   │  page: Vite :5173 (development), dist/web :5173 (built), dist/web :8091 (for players)
   │  WebSocket /auth and /world, HTTP resources
   ▼
Gateway :8090 (src/gateway → dist/code) ──> authserver :3724, worldserver :8085
   └─> TSWoW DBC files and maps, the client's MPQ archives, local caches in data/
```

Only one thing at a time serves the page on `127.0.0.1:5173`: Vite, the built web version or the built Electron
version. The gateway accepts a page only from the addresses in `ALLOWED_ORIGINS`. Serving other players (`32`) adds
the players' address there by itself.

## Where things are

| Path | Contents |
| --- | --- |
| `src/browser/` | the page: world rendering, interface, input, in one folder per subsystem; see the [project map](docs/ARCHITECTURE.md) |
| `src/gateway/`, `src/auth/`, `src/transport/`, `src/protocol/`, `src/world/` | gateway, authentication, protocol, world state |
| `src/generated/` | generated tables (protocol, DBC, strings) |
| `index.html`, `glue.html`, `framexml.html`, `character-lab.html` | pages, the Vite entry points (`vite.config.mjs`) |
| `tools/` | generators, resource extraction, starting the gateway (`start-gateway.mjs`), serving players (`start-server.mjs`), the player kit (`player-kit.mjs`), checks |
| `tests/` | Node tests |
| `bench/` | the performance benchmark |
| `docs/` | the [work plan](docs/WORK_PLAN.md), the [live checks](docs/LIVE_CHECKS.md), the [memo for testers](docs/PLAYTEST.md), method, performance measurements, serving other players |
| `public/`, `data/` | static files of the page and local caches of client resources (not in git) |
| `dist/` | builds: `web/`, `code/` (gateway), `electron/`, `player/`, `For players/` (not in git) |

The project's older history (finished plans, hand-offs, audits; in Russian) was removed from the current tree. It is
still in git: [`docs/archive/` at a6ea642f](https://github.com/MrGreenCheezz/tswow-web-client/tree/a6ea642fe3d524aa127bfb4d2795ab2ddad7a70f/docs/archive).

## First start

1. Node.js 22+, either installed or in `.runtime\node` (the launchers find it there).
2. `npm install` in the root folder. The Electron version and the players' app also need `npm install` in `electron/`.
3. Copy `.env.example` to `.env` and set the paths to the client, TSWoW and TrinityCore. `npm run doctor` checks
   the settings. To serve other players, set `PUBLIC_HOST` as well.
4. Run `22 Build - assets.bat` once: it extracts icons and metadata from the client.

`dist\web` and `dist\electron` contain data from your own client, so they are local builds. The only files to send to
players are the ones in `dist\For players` (the `WoWWebClient.zip` app and two memos): nothing in that kit comes from
the WoW client. Serving the game (`32`) is different: it gives out `dist\web` over the network (port 8091), and the
gateway gives out client resources, to everyone who opens the link. `dist\web` contains the notice
`LOCAL_ONLY-NOT-FOR-REDISTRIBUTION.txt`; who gets access is the server owner's decision
([distribution plan](docs/DISTRIBUTION_PLAN.md)).

## npm commands

| Command | Same as |
| --- | --- |
| `npm run dev` | the Vite server from `01` (does not start the gateway) |
| `npm run build` | `20 Build - game.bat` |
| `npm run preview` | `23 Page - built.bat` |
| `npm run electron` | the window from `02` (does not start the gateway or Vite) |
| `npm run electron:build` | `21 Build - app.bat` |
| `npm run gateway` | `10 Gateway - start.bat` |
| `npm run server` | `32` (does not stop the local gateway or rebuild) |
| `npm run player:build` | the app from `30` (without the kit: `node tools\player-kit.mjs`) |
| `npm run test:source` | all the Node tests on the current sources |
| `npm run bench` | the benchmark, see `bench/README.md` |
