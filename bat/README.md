# WebClient launchers

**English** · [Русский](README.ru.md)

All the project's bat files are in this folder. The number in the name is the group: `0x` play, `1x` gateway, `2x` build,
`3x` other players. Start them with a double click; pass parameters from a console, for example
`"bat\02 Play - app (dev).bat" --priority=high`. Each script changes to the
WebClient folder itself, takes Node.js from `WEBCLIENT_NODE_DIR` or the bundled `.runtime\node` (otherwise
the system one), and keeps the window open on an error.

| File | What it does | Parameters |
| --- | --- | --- |
| `01 Play - browser.bat` | development in the browser in one click: starts the gateway in its own window if it is not running, then the Vite dev server with hot reload, and opens http://127.0.0.1:5173/ once both answer. If Vite is already running, a second one does not start: the script only opens the page | `--no-browser`: do not open the browser (this is how `02` starts it) |
| `02 Play - app (dev).bat` | development in an Electron window: the missing Vite (through `01 --no-browser`) and gateway (`10`) in separate windows, then the Electron window. Only something that answers on `/health` counts as the gateway: if port 8090 is taken by another program, the script says so. While the gateway is being built, the window says "The gateway is not running" («Шлюз не запущен») and opens the game as soon as it is up | shell parameters (below), for example `--priority=high`, `--webclient-url=…`, `--web-dir=dist\web` |
| `03 Play - app (built).bat` | the built Electron version `dist\electron\WoWWebClient.exe` (built by `21`): it serves the page on 5173 itself and starts the gateway itself if there is none | shell parameters, for example `--allow-stale` |
| `10 Gateway - start.bat` | build and start the gateway (`npm run gateway:dev`). The launchers `01`/`02` do this themselves | — |
| `11 Gateway - restart.bat` | stop the running gateway and start it again, after a TSWoW build that changed the client's patches. Rebuilds the gateway if its own sources are newer than the build (`tools\build-gateway.mjs --check`); a change to the page does not rebuild the gateway | `build`: always rebuild |
| `12 Gateway - stop.bat` | stop the gateway on 8090; if it is the one serving players (`32`), its page is stopped too. It does not touch someone else's program on the port | `--dry-run`: only say what would be stopped |
| `20 Build - game.bat` | build the web version (`npm run build`): `dist\web\` is the page, `dist\code\` is the gateway | — |
| `21 Build - app.bat` | the full build of the Electron version: the web version, then packaging (`electron\build.mjs`) into `dist\electron\` | — |
| `22 Build - assets.bat` | once: extract from the client the icons of spells and families, the names of items and creatures, the icons of items. The gateway does the rest itself on request | — |
| `23 Page - built.bat` | serve the built `dist\web\` on http://127.0.0.1:5173/ without a rebuild (`npm run preview`); start the gateway yourself | — |
| `30 Players - build kit.bat` | the players' app `dist\player\WoWWebClient.zip` and the kit `dist\For players\` (+ `dist\For players.zip`); opens the kit's folder at the end | `--url=http://…:8091/`: another address for this build |
| `31 Players - test locally.bat` | check the whole setup on your own machine: the same server as in `32`, but only on `127.0.0.1`, and the same app from `dist\player` against it | `browser`: the same page in the browser |
| `32 Players - start serving.bat` | serve the game: the players' site and the game (`dist\web`) on port 8091, the gateway on 8090, on all network interfaces | `build`: always rebuild the game |

`01`, `03` and `23` take the same port 5173, so run only one of them: by default the gateway accepts
a page only from http://127.0.0.1:5173/.

Inside the bat files there are only Latin letters: cmd reads them in the console's encoding, and Russian text there
would turn into garbage. That is why the scripts' messages are in English, and the scripts find each other by
number: the files can be renamed, but the numbers and the space after them must be kept.

## Sharp effect textures

The setting "Sharp effect textures" («Чёткие текстуры эффектов», enhanced graphics) takes spell textures upscaled in advance by a neural network
on the video card. The set lies in `.runtime\hd-textures\effects\` (it does not go into git) and is built from your client
with one command from the WebClient folder, in about a minute:

```
.runtime\node\node.exe tools\upscale-textures.mjs --set effects
```

- The program Real-ESRGAN is needed in `.runtime\tools\realesrgan\` (already downloaded). While the command runs, the video card is busy.
- A repeated run does only what is missing. Run it if a client patch changed the spell textures: until then
  the gateway gives out the originals for the changed textures. After an ordinary TSWoW build the gateway re-signs the set itself in seconds.
- `--dry-run`: only say what will be done; `--max-side 256`: upscale less (less memory).
- The gateway sees a new set without a restart; to turn the set off, put `HD_TEXTURES=0` in `.env`. Serving to players (`32`)
  does not give the set out unless `.env` has `PUBLIC_HD_TEXTURES=1`.

## Sharp world textures

The setting "Sharp world textures" («Чёткие текстуры мира», enhanced graphics) takes textures of the ground, buildings and (since 24.10) furnishings,
trees and the sky, upscaled twice by a neural network and compressed into the video card's BC7 format (as much video memory as
the ordinary ones take). Creatures, characters, equipment, the minimap, icons and water are not upscaled: on 04.11 creatures and items
were tried, there is almost no difference on the screen (0.0–0.1% of pixels), and the set was removed. The set lies in
`.runtime\hd-textures\world\` (it does not go into git) and is built from your client with one command from the WebClient folder, from
scratch in about an hour and a half:

```
.runtime\node\node.exe tools\upscale-textures.mjs --set world
```

- First the video card works (the realesrgan-x4plus network, about 50 minutes of net time, in batches), then the processor
  compresses the textures (4 threads, about 15 minutes). While the command runs, the computer is loaded, so do not start it while playing.
- `--compress-only`: only recompress (without the video card), `--workers 2`: fewer processor threads.
- A repeated run does only what is missing; after an ordinary TSWoW build the gateway re-signs the set itself.
  One texture (the statue at the waterfall in Howling Fjord) fails the check every time and stays the original; this is normal.
- The set takes about 8.7 GB (PNG and BC7 roughly in half, 12,670 textures). Players get only the BC7, the PNGs are needed only for
  a rebuild. The gateway gives the set out only to a browser with BC7 support and only with the setting on; `HD_TEXTURES=0` and
  serving to players (`32` without `PUBLIC_HD_TEXTURES=1`) do not give it out.

## Smoothed models

The setting "Smoothed models" («Сглаженные модели», enhanced graphics) takes copies of furnishings and creatures with rounder outlines,
a soft shadow in the creases and real relief on rocks. How it works and what it costs:
`docs\implementation\model-polish.md`. The copies lie next to the ordinary models in `data\visual-models\`. The gateway makes
a missing one itself on the first request, and remakes an outdated one itself after the patches are updated. To build them all in advance (one thread,
about 26 minutes, about 1 GB):

```
.runtime\node\node.exe tools\polish-models.mjs --all
```

`REFINED_MODELS=0` in `.env` turns the copies off. Serving to players (`32`) does not give them out unless `.env` has
`PUBLIC_REFINED_MODELS=1`. A new page for players is built by the script `20`.

## The Electron version: development and built

Before the first start: `npm install` in the `electron` folder (installs Electron).

`02` starts what is missing in separate windows and opens the Electron window. F11 is full screen,
F12 is DevTools, Ctrl+R reloads.

The built version (`21`, then `03` or `dist\electron\WoWWebClient.exe` itself):

1. Vite must **not** be running: the built version serves the page itself on
   http://127.0.0.1:5173/, the only address the gateway accepts by default.
2. The gateway does not have to be started separately. If nobody answers on 127.0.0.1:8090, the exe starts
   it itself from the WebClient folder and stops it when the window is closed (the log is
   `.runtime\logs\electron-gateway.log`). A gateway that is already running (`10`, `11`, `32`) is used as
   it is and is not stopped.
3. If `dist\code` is older than the gateway's sources, the exe does not start it: the window says "The gateway was built from
   old sources" («Шлюз собран из старых исходников») and waits until you start `10` (it will rebuild the gateway). To start the previous
   build as it is: `03 … --allow-stale` or `WoWWebClient.exe --allow-stale`.

`dist\electron\` must not be distributed: it contains a page built from the data of your client.
Players are sent the kit from `30`. The shell's code, the choice of the page and all launch parameters are described
in [`../electron/README.md`](../electron/README.md#launch-parameters).

## For other players

Your computer serves the game over the network, and the players connect to it. A player has two ways:

- **a browser**: open the link `http://<PUBLIC_HOST>:8091/`;
- **the app**: unpack the `WoWWebClient.zip` they were sent and run `WoWWebClient.exe`.
  It is an Electron window with the same page from your server.

In both cases the player does not need World of Warcraft: the page, textures, models and sounds come from
your computer, and the game connection goes through your gateway to your authserver and worldserver.

### A playtest with people you know, step by step

1. **Ports.** On the router (or wherever your external address points), TCP **8091** (the page) and **8090** (the gateway)
   are forwarded to this computer. Nothing else has to be opened: 3724 and 8085 stay
   inside the machine. On the first start of serving, allow Node.js network access in the Windows prompt.
2. **Accounts.** Each tester gets their own account on your authserver (in the worldserver console:
   `account create <login> <password>`, in the game as a GM: `.account create <login> <password>`). Without one
   there is no way in, neither through the browser nor through the app.
3. **The game servers.** authserver and worldserver are running, as for your ordinary play.
4. **The kit.** `30 Players - build kit.bat` → the folder `dist\For players\` and next to it
   `dist\For players.zip`. Check it on your own machine: `31 Players - test locally.bat` (only
   `127.0.0.1`, not visible from outside).
5. **Serving.** `32 Players - start serving.bat`: keep the window open while the test goes on.
6. **Send the testers** `For players.zip` (or the files from the folder), and each one their login and password:
   write them into the line "Login: ______ Password: ______" («Логин: ______ Пароль: ______») of the file `Как начать.txt` ("How to start") or send them separately.
7. **After the test** close the serving window (or `12 Gateway - stop.bat`); `11 Gateway -
   restart.bat` brings back the ordinary local gateway.

### The player kit

`30` first builds the app, then `tools\player-kit.mjs` puts together in `dist\For players\`:

| File | What it is |
| --- | --- |
| `WoWWebClient.zip` | the player's app (a copy of `dist\player\WoWWebClient.zip`) |
| `Как начать.txt` | "How to start": what this is, the two ways in (the app; the browser by the link `http://<PUBLIC_HOST>:<PUBLIC_WEB_PORT>/` from `.env`), a line for the login and password, the keys |
| `Плейтест.txt` | "Playtest": [`docs/PLAYTEST.ru.md`](../docs/PLAYTEST.ru.md) as plain text: what to check and how to report problems |

Next to it is `dist\For players.zip` with the same folder, so that one file can be sent. The text files are in
UTF-8 with a BOM and Windows line endings: Notepad opens them correctly. The real address gets
only into these local files (`dist` does not go into git). Without `dist\player\WoWWebClient.zip` or without
`PUBLIC_HOST` in `.env` (and without `--url=`) the kit is not built, and the script says why.

### Check on your own machine before sending

1. `30`: build the app and the kit.
2. `31`: start the players' server in a separate window and open the built
   app against it. `31 … browser` opens the same page in the browser (http://127.0.0.1:8091/).
3. Close the server's window (or `12`): the check is over.

The server listens only on `127.0.0.1` here: it is not visible from outside, even if the ports are forwarded.
The app is the same one that will go to the players; its server address is replaced by the parameter `--server-url`.

There is one difference from the real address: a browser considers `127.0.0.1` secure, so login in
the browser goes through Web Crypto here, and through the built-in SHA-1 for the players. That path is covered
by the test `tests/sha1-fallback.test.mjs`.

### Setup (once)

1. `.env` has the address at which players see your computer: `PUBLIC_HOST`. The page's port is
   `PUBLIC_WEB_PORT` (8091 by default). Everything else is taken from the ordinary settings.
2. TCP ports **8091** (the page) and **8090** (the gateway) must be forwarded from outside to this computer.
   WebClient players do not need ports 3724 and 8085: the gateway on this same machine connects to
   the authserver and the worldserver.
3. On the first start of `32` Windows asks whether to allow Node.js network access. Allow it,
   otherwise nobody can connect from outside.

### Starting to serve

`32 Players - start serving.bat`:

1. stops a gateway that works only for this machine;
2. rebuilds the game if `src\` is newer than the build (`32 … build` always rebuilds);
3. starts the page and the gateway for players in one window.

At `http://<PUBLIC_HOST>:8091/` players see a site (the folder `site\`): download the app,
register, play in the browser. The game itself is `http://<PUBLIC_HOST>:8091/play/`; the player's app
opens it directly, past the site, and so do the apps already installed. Registration is open to
everyone: it creates an account in the `auth` database from `worldserver.conf` (like `account create`), and the password
does not leave the browser: only the salt and the SRP6 verifier go to the server. The limits: 3 accounts an hour from
one address, 30 an hour in total. `PUBLIC_REGISTRATION=0` in `.env` closes registration; the accounts
created are visible in the serving window as a line `Registered account …`.

Close the window (or run `12`) to stop serving. Development on this machine works at the same time
through the same gateway: Vite, `02` and `WoWWebClient.exe` pick it up. After a TSWoW build the gateway
restarts by itself (`GATEWAY_RESTART_ON_PATCH`): at once if nobody is connected, otherwise no later than
in 5 minutes; players see a countdown and the message "The server is restarting after an update" («Сервер перезапускается после обновления»)
(`GATEWAY_RESTART_DEADLINE_MIN`, `0` means wait for the players as long as needed). `11` brings back the ordinary
local mode, and serving will have to be started again.

Changes to the game reach the players without rebuilding the app: they get the page and the assets from
the server. The app has to be rebuilt when the shell itself changes (`electron\`), and then
the installed apps update by themselves (see "Updating the app"), and when `PUBLIC_HOST`
or `PUBLIC_WEB_PORT` changes. An update will not deliver a change of address: an installed app keeps its own
`server.json` with the old address, and the players will have to be sent a new archive.

### The app for players

`30` builds `..\dist\player\WoWWebClient\` and the archive `WoWWebClient.zip` (~130 MB). Inside:

- Electron;
- the shell `electron\main.cjs`;
- `server.json` with the page's address;
- `update.json` with the app's version and the public update key;
- `README.txt` with instructions for the player.

The archive has no page, no gateway and no files of the WoW client.

How the app differs from a browser:

- **Login over http.** The server's address is marked as secure. That is why Web Crypto and
  cross-origin isolation work, as on `127.0.0.1`.
- **The server is unavailable.** The window says "No connection to the server" («Нет связи с сервером») and connects by itself when the server
  is up.
- **The processor.** The app does not pin processes to cores and does not start PowerShell: an unsigned
  exe with PowerShell looks too much like what antiviruses catch. `--cpu-class=fastest` turns
  pinning on by hand.
- **The Windows warning.** Windows may show "Windows protected your PC" («Система Windows защитила ваш компьютер»),
  because the exe has no digital signature. This is explained in the player's `README.txt` and in `Как начать.txt`.
- **Updates.** The app finds and installs a new version itself (below).

### Updating the app

There is no need to send out a new archive: the installed apps update by themselves.

1. **The version.** Each build of `30` gets the next number: `0.1.0.<N>`, where `0.1.0` is the version from
   `electron\package.json` and `N` is the counter of player builds on this machine. The number does not
   have to be edited. Versions are compared as numbers, part by part: `0.1.0.10` is newer than `0.1.0.9`. The first three numbers
   can be raised but not lowered: the build will refuse.
2. **The signed description.** Next to the archive the build puts `dist\player\latest.json`, with the version,
   size, SHA-256 and name of the archive, and `latest.json.sig`, an Ed25519 signature of the exact bytes of
   `latest.json` (one line of base64).
3. **Serving.** `32` gives them out together with the page: `/player/latest.json`,
   `/player/latest.json.sig`, `/player/WoWWebClient.zip`, read-only, with an ETag and `no-cache`.
   The server picks a new build up at once, without a restart, and on start it writes which version
   it offers.
4. **The check in the app.** When the server's page has opened, the app requests
   `latest.json` and the signature once (3 seconds; on any error it stays silent). If the signature matches the key
   built into the app and the version is newer, the upper right corner of the window shows "A new
   version N is available" («Доступна новая версия N») with the buttons "Update" («Обновить») and "Later" («Позже»).
   - **"Update".** The archive is downloaded with a progress display. Its size and SHA-256 are compared with the signed
     `latest.json`, then the archive is unpacked into a temporary folder (`tar` from Windows). A small
     `update.cmd` waits until the app closes and copies the new files over its folder.
     The player's `server.json` and their own files in the folder stay. Then the app starts
     again. The log is `update.log` next to the exe.
   - **It did not work.** If the app's folder is closed for writing (for example, `Program Files`) or
     something failed, the window says why and offers "Download in the browser" («Скачать в браузере»).
   - **"Later".** Closes the prompt until the next start and remembers nothing.

#### The signing key

- It is created on the first build of `30` in `..\.runtime\player-update-key\`: `private.pem`, `public.pem`
  and `release.json` with the version counter. The `.runtime` folder does not go into git.
- The public key is built into every app, the private one stays only on this
  machine. So an update cannot be forged over plain http: the app accepts only a `latest.json`
  signed with this key, and only an archive with the signed size and checksum.
- Keep a copy of this folder. Without it new builds will get another key, and the installed apps
  will not accept them: the players will have to download the archive by hand once.
- Apps built before updates existed will not update by themselves: they need to be sent a new archive
  once.

#### Check an update on your own machine

1. Run `30` and copy `..\dist\player\WoWWebClient` into another folder: this is the "installed"
   app.
2. Run `30` once more: the version goes up by one.
3. Run `31 … browser` (the server is only on `127.0.0.1`; the browser can be closed) and the copied
   app with the parameter `--server-url=http://127.0.0.1:8091/`. It offers the new version, and after
   the update it starts with the same `--server-url`.

### Limitations

- **No HTTPS.** The page goes over plain http. The SRP6 login and the game packets are protected the same way as
  in the original client: the password is not sent, packet headers are encrypted, the contents (for example,
  chat) are not. In a browser over http there is no Web Crypto, so login uses the built-in SHA-1
  (`src/auth/Sha1.ts`), and there is no cross-origin isolation, so crowd poses are computed on the main
  thread. The app does not have these limitations.
- **The client's files are available to everyone.** Anyone who opens the link gets files of the WoW client from your
  computer. The project's former README called public hosting unsupported; whom to let in
  is your decision.
- **The connection limit.** No more than 8 WebSocket connections from one address and 256 in total. If
  the forwarding hides the players' real addresses, they all share one limit, which is about 4–8
  simultaneous players.
- **Load on the server.** The first players start asset extraction on the server: the caches in `data\`
  fill up as people play. There is no compression and no rate limit on requests (see
  [`docs/DISTRIBUTION_PLAN.md`](../docs/DISTRIBUTION_PLAN.md)).
