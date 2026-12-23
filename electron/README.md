# Electron version

The same page as in the web version, in its own Electron window. Differences from the browser:

- the window's processes are pinned to the performance cores: on an i7-12700KF with Windows 10 the
  browser may otherwise end up on the efficiency cores, where a frame costs ~1.7 times more;
- the processes have raised priority, and the window is not throttled in the background;
- instead of a black screen the window says what is missing (the gateway, Vite, the connection to
  the server) and opens the game by itself when it appears;
- F11 — full screen, F12 — DevTools, Ctrl+R — reload.

The game's code is not duplicated here: the page comes from the common `../src/browser/`. The app
for other players is built from this same folder.

Launching and building are done by the bat files in [`../bat/`](../bat/README.md): `02` — development,
`21` — build, `03` — the built version, `30` — the app and the player kit. That guide also explains how
the built version and serving to other players work. This file covers the shell's code, the choice of
the page and the launch parameters.

## Files

| File | What it is |
| --- | --- |
| `main.cjs` | the main process: the window, the choice of the page, core pinning, priority, waiting screens |
| `static-server.cjs` | serves the built page: replaces Vite in the built version; `tools\start-server.mjs` uses it too |
| `gateway.cjs` | starts the gateway if the built version did not find a running one; checks the ports and how fresh the gateway build is |
| `gateway-target.cjs` | where the page's gateway is: port 8090 on the page's address or a setting from `server.json` / the parameters |
| `cpu-policy.ps1` | computes the mask of the performance cores and applies it to the window's processes |
| `player-update.cjs` | updating the player app without Electron: the format and verification of the signed `latest.json`, version comparison, a verified download, unpacking, `update.cmd` |
| `update-notice.cjs` | the small "A new version is available" («Доступна новая версия») window and the update sequence in the player app |
| `build.mjs` | packaging: `..\dist\electron\` (for this machine) or `--player` → `..\dist\player\` (for players) |
| `player-release.mjs` | for `build.mjs --player`: the signing key, the version number, the signed `latest.json`; not included in the app |

Before the first launch: `npm install` in this folder (it installs Electron).

## The built version and the gateway

The built version (`build.mjs` → `..\dist\electron\WoWWebClient.exe`: Electron + this shell +
the built page) starts the gateway itself if nothing answers on 127.0.0.1:8090:
`node tools/start-gateway.mjs` from the WebClient folder — on the code produced by the same build —
and stops it when the window closes. While the gateway is starting, the window shows
"Starting the gateway…" («Запуск шлюза…»). If it crashes, the window shows its error, and the log is in
`.runtime\logs\electron-gateway.log`. A gateway that is already running is used by the exe as is and is
not stopped.

Before starting it, the exe asks `node tools\build-gateway.mjs --check` whether `dist\code` is older
than the gateway's sources. If it is older, the gateway is not started: the window says
"The gateway was built from old sources" («Шлюз собран из старых исходников») and waits until the gateway
is started (`bat\10` rebuilds it). `--allow-stale` starts the previous build as is.

The built version looks for the WebClient folder two levels above itself. If `dist\electron\` is moved
to another place, the gateway has to be started by hand: the window waits for it. This folder must not
be distributed — it holds a page built from the data of the owner's client. Players are sent the app
from `build.mjs --player` (`bat\30`).

## Which page the window opens

The first that applies:

1. `--webclient-url=<address>` — opened as is, without checks (this is how the benchmark works).
2. `--server-url=<address>` or a `server.json` next to `main.cjs` — this is the player app
   (`build.mjs --player`). It opens the page from the server; while the server or its gateway does not
   answer, the window shows "No connection to the server" («Нет связи с сервером»).
3. The built page: `--web-dir` or the one embedded in `dist\electron`. The gateway starts by itself.
4. The Vite dev server at http://127.0.0.1:5173/. The developer starts the gateway, the window waits for
   it.

If the page is opened over plain http not from `127.0.0.1` (a server for players), the shell marks that
address and the gateway's address as secure. Otherwise Chromium does not grant cross-origin isolation,
and crowd poses are computed on the main thread (login over http works without this too — through
`src\auth\Sha1.ts`).

The shell waits for the gateway in the same place where the page looks for it: on port 8090 of the page's
address. If the server's gateway listens on another port or lives at another address (TLS, a proxy), this
is written in `server.json` (`"gatewayPort": 9000` or `"gatewayUrl": "https://gw.example"`;
`build.mjs --player` takes them from `--gateway-port=`/`--gateway-url=` or `GATEWAY_PORT` in `.env`) or
passed with the parameters below. The shell then opens the page with `?gateway=<address>`. The page accepts
a gateway under another name only if its build trusts it (`VITE_GATEWAY_ORIGIN` or
`VITE_GATEWAY_ALLOWED_ORIGINS`).

Development and the built version share one profile, so the interface settings are common. The player app
has a profile of its own.

## Updating the player app

Only the player app checks for updates: only `build.mjs --player` puts an `update.json` with the version
and the public key next to `main.cjs`. The check runs only when the window opens a server for players
(`server.json` or `--server-url`). The built version for this machine (`..\dist\electron\`) and the
development one have no such file and do not look for updates.

How this works for the owner and for a player is described in
[`../bat/README.md`](../bat/README.md#updating-the-app). In short:

- **Build.** Every `--player` build gets the version `<package.json version>.<N>` and signs
  `latest.json` with an Ed25519 key from `..\.runtime\player-update-key\`.
- **Check.** On the first load of the server's page the app requests
  `player/latest.json` and `player/latest.json.sig` relative to the page's address. The signature
  is verified over the exact bytes of the response, then the version is compared number by number.
- **Notice window.** This is a separate small frameless window over the top right corner. The buttons on
  its page (`data:`) lead to `http://update.invalid/<action>`, and `will-navigate` intercepts the
  navigation. There is no preload and no IPC, and the game page cannot reach it.
- **Installation.** `update.cmd` has two stages. The app starts the first one not detached
  (otherwise cmd has no console, and `robocopy`/`ping` would open windows of their own) and waits for it
  to exit. The second leaves, through `start /b`, the job object that libuv closes together with the app.
  It waits until the app's exe can be opened for writing and copies the files with `robocopy` without
  `/MIR`. The paths are passed in the environment variables `WOWUPD_*`: cmd reads a script file in the
  console's code page, but the environment is Unicode, so Cyrillic in a path does not break. PowerShell
  is not used.

## Launch parameters

They are passed through `bat\02 Play - app (dev).bat`, `bat\03 Play - app
(built).bat` or `WoWWebClient.exe`:

| Parameter | Meaning |
| --- | --- |
| `--webclient-url=<url>` | open this address, for example `http://127.0.0.1:5173/` |
| `--server-url=<url>` | a server for players instead of the address from `server.json`: this is how `bat\31` (a local test) points the app at `127.0.0.1` |
| `--web-dir=<folder>` | serve the built page from a folder, for example `dist\web` (the path is relative to the WebClient folder when launched through `bat\02` and `bat\03`) |
| `--port=<port>` | the port of the built page, 5173 by default; add another port to `ALLOWED_ORIGINS` |
| `--cpu-class=fastest\|fastest-cores\|slowest\|none` | cores: performance (the default; `none` in the player app), one logical CPU per performance core (for measurements, it gave no gain — PERF_STATUS, step 29), efficiency, left to Windows |
| `--priority=normal\|abovenormal\|high` | process priority, `abovenormal` by default (`normal` in the player app) |
| `--window=<width>x<height>` | window size, `1600x900` by default |
| `--uncapped` | no vsync and no frame rate limit (for measurements) |
| `--inactive` | the window opens without taking the focus (a test stand while the owner is playing) |
| `--no-isolation` | without the cross-origin isolation headers: crowd poses stay on the main thread |
| `--no-js-profiling` | without the `Document-Policy: js-profiling` header: a freeze recording (`O` → "Record freezes" («Записать фризы»)) runs without stack samples |
| `--gateway-port=<port>` | the gateway is on this port of the page's address, instead of 8090 and instead of `server.json` |
| `--gateway-url=<url>` | the gateway is at this address (another name, https), instead of `server.json` |
| `--allow-stale` | the built version starts the gateway even if `dist\code` is older than the sources |
