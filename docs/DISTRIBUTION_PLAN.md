# Plan: other people playing

State as of September 27, 2026. 04.10: the former `file:line` references were replaced with the names of functions,
constants and routes (line numbers shift); items 2 and 4 of "What is missing" were verified against the code.

## Done

The first working form of options 1 and 2a, over plain http, without TLS. How to use it is in
[`../bat/README.md`](../bat/README.md#for-other-players).

- **Serving from this machine.** `bat/32 Players - start serving.bat` → `tools/start-server.mjs`: `dist/web` on
  `PUBLIC_WEB_PORT` (8091) and the gateway on 8090 on all interfaces. `ALLOWED_ORIGINS` is extended with
  the `PUBLIC_HOST` address, `MODULE_UI_WRITE=0`, and after a TSWoW build the gateway restarts by itself.
  The page and the gateway are on different ports, so item 6 below is not in the way.
- **The player's app (2a).** `bat/30 Players - build kit.bat` → `dist/player/WoWWebClient.zip`:
  Electron with the shell and `server.json`, without the page and the client's data. The server's address is marked as
  secure (`unsafely-treat-insecure-origin-as-secure`), without a connection the window waits for the server, and PowerShell
  and pinning to cores are off. Then `tools/player-kit.mjs` assembles the testers' kit
  `dist/For players/` (the app, "How to start" («Как начать.txt») with the link from `.env`, "Playtest" («Плейтест.txt») from
  [`PLAYTEST.ru.md`](PLAYTEST.ru.md)) and `dist/For players.zip`.
- **Login in the browser over http.** Without `crypto.subtle`, SRP6 computes SHA-1 through `src/auth/Sha1.ts`
  (`tests/sha1-fallback.test.mjs`).
- **Updating the player's app (10.17, 12.10).** Building the player's app (`bat/30`) gives each build the version
  `<package.json>.<N>` and signs `dist/player/latest.json` with an Ed25519 key from
  `.runtime/player-update-key/`. Serving (`bat/32`) gives out `/player/latest.json`, the signature and the archive.
  On start the app checks the signature with its built-in key and offers the new version. It downloads the archive
  and compares it with the signed size and SHA-256, and `update.cmd` installs it over the folder,
  keeping `server.json`. If the folder is closed for writing, the app offers to download the archive in
  the browser. The details are in [`../bat/README.md`](../bat/README.md#updating-the-app).
  Checked by tests without Electron: a build in a sandbox, the check, the download, the unpacking, the real
  `update.cmd` on paths with spaces and Cyrillic. The prompt in the Electron window and the restart of the real
  exe were not checked.

Checked locally, on the WSL adapter; the address is not loopback, but is unreachable from outside:

- the page is served with COOP/COEP;
- the gateway's CORS lets the players' address through and refuses a foreign one;
- writing of modules is closed;
- the app from the unpacked archive opens the login screen and gets the gateway's assets, and it has
  Web Crypto and `crossOriginIsolated`;
- Chrome without the app opens the same screen in an insecure context;
- with the server off, the app waits and connects by itself.

It was not checked through the external address and from another computer, and neither was logging into an account.

What is left for option 1:

- items 1–5 and 8 below;
- TLS: a domain or a certificate for the IP is needed;
- an example of a reverse proxy, if one is needed.

## Goal

To make two ways of playing away from the server's machine:

- **Web by link.** The page and the gateway run on the server, the player opens `https://<domain>/` in
  a browser and installs nothing.
- **Electron at the player's.** The player installs a program. Two forms of it are possible:
  - **2a, a shell for the hosted web version.** The exe opens the same `https://<domain>/`, the assets come from
    the server. After the web version this is almost free.
  - **2b, a standalone client.** The gateway runs inside the exe, the assets are taken from the player's WoW client, and
    only the auth/world game connection goes to the server, as with the original client. The server
    does not serve assets.

## How it works now

The gateway has two roles:

1. **A protocol bridge**: TCP authserver/worldserver ↔ WebSocket. It has no game files in it.
2. **An asset supplier**: textures, models, sounds, DBC, the ground, collisions, interface files.

Both roles are tied to the server's machine:

- **The TSWoW dataset:** `dataset.conf`, DBC, `maps/`, `vmaps/`.
- **The client:** `F:\Circle`.
- **Metadata from the world DB:** `data/creatures.json`, `data/items.json`.
- **Caches:** `data/`.

On top of that:

- **Tables in the bundle.** The built page contains tables generated from the client:
  `globalStrings`, `classIcons`, `animations`.
- **The world by the realm list (10.27).** The page names the address of the chosen realm (`/world?realm=`), and the gateway
  connects to it only if that address was announced by its login server (`RealmAddresses.ts`). The login server
  chooses the address by the client, and its client is the gateway, so nothing has to change in `realmlist`:
  a local gateway gets the local address. `WORLD_FROM_REALMLIST=0` brings back the former
  behavior: every realm at `WORLD_HOST:WORLD_PORT`.

## Option 1: web by link

### What already exists

- **Settings.** The addresses and origins are configurable: `GATEWAY_HOST`, `ALLOWED_ORIGINS`,
  `VITE_GATEWAY_ORIGIN`, `WEB_ALLOWED_HOSTS` (`.env.example`). `VITE_GATEWAY_ORIGIN` is baked in at
  build time, so a change of domain means a rebuild.
- **HTTPS.** With an `https` gateway address the page switches to `wss://` by itself (`gatewayWebSocketUrl`
  in `src/browser/data/Environment.ts`).
- **The password.** SRP6 is done in the browser (`computeSrpProof` in `src/auth/Srp6.ts`); the gateway does not see the password.
- **Login attempts (10.01).** *12.10: in the code, takes effect after a gateway restart.* For the authserver and
  the worldserver all players come from the gateway's address, so the core's limits do not tell players apart: a ban
  by IP for `WrongPass` would ban everyone, binding an account to an IP does not work, and with
  `WrongPass.MaxCount = 0` password guessing is not limited. The gateway counts failures itself, by the address of the player's
  socket (`X-Forwarded-For` is not read): the authserver's answer "unknown account or wrong password" is
  a failure, a successful login resets the address's count. 5 failures in 15 minutes close `/auth` to the address for
  15 minutes (close code 4290, the player sees "Too many attempts" («Слишком много попыток»)); attempts still waiting for an answer
  are part of the same five. The gateway's log gets one line about the block, with the address and the number of failures, without
  the account name. The limit applies to loopback too; behind a reverse proxy all players share one count
  (see item 1 below); a gateway restart forgets the count. The `GATEWAY_LOGIN_*` settings are in `.env.example`,
  the code is `src/gateway/LoginAttemptLimiter.ts`.
- **Limits and caching:**
  - messages up to 64 KB;
  - 256 sockets in total, 8 per address;
  - backpressure;
  - deduplication of generators;
  - ETag and Cache-Control on most assets.

### What is missing

1. **The per-address limit behind a proxy.** Behind a reverse proxy all players have one address. The limit of 8 sockets per
   address (`MAX_BRIDGED_SOCKETS_PER_ADDRESS` and its check in `startGateway`, `Gateway.ts`)
   becomes shared, which is 4–8 players. A trusted-proxy setting
   is needed: take the player's address from `X-Forwarded-For` only if the connection came from the proxy's address.
2. **Writing modules behind a proxy.** The protection of `PUT /modules/*` trusted the socket's loopback
   address, while behind a local proxy every visitor looks like `127.0.0.1`. Hosting needs
   `MODULE_UI_WRITE=0`, and refusing writes while a proxy is on is more reliable.
   *04.10: in the code since 30.09, item 10.04 of the work plan (takes effect after a gateway restart)*
   (`src/gateway/ModuleWritePolicy.ts`):
   `assertModuleWritePolicy` does not let the gateway start with `MODULE_UI_WRITE=1` unless it is confined to
   loopback (the address and all `ALLOWED_ORIGINS`), and `moduleWriteRefusal` refuses a request with a non-loopback
   socket or `Origin` and with any of the proxy headers (`X-Forwarded-For`, `Forwarded`, `X-Real-IP`).
3. **No protection against overload:** neither a rate limit on HTTP requests nor a limit on the length of the generators'
   queue (the `waiting` queues in `src/gateway/GenerationLane.ts`). One client can swamp
   the server with asset extraction.
4. **No `Vary: Origin`.** CORS answers with an echo of `Origin`, but without `Vary: Origin` a proxy's or CDN's cache
   can give out a response with a foreign origin. *04.10: partly, in the code under item 10.12 (takes effect after a gateway restart)*: the cache classes
   with revalidation (`src/gateway/CachePolicy.ts`) send `Vary: Origin`; responses with a long or
   immutable lifetime were not checked across all routes.
5. **No compression.** Gzip is on only for the route `/dbc/declined-words` (`Gateway.ts`). Turn compression
   on at the proxy and measure the traffic.
6. **One origin for the page and the gateway will not work** (a conclusion from the fetch specification, not
   checked live). Almost all routes answer 403 without the `Origin` header, and a browser does not send `Origin` on
   GET requests to its own site. The solutions: the gateway on a separate subdomain (`gw.<domain>`), or letting
   such requests through in all GET routes.
7. **No production serving of `dist/web`.** `vite preview` is not meant for that. A static
   server or a proxy config with the COOP/COEP headers is needed. `electron/static-server.cjs` or
   a setup in Caddy/nginx will do.
8. **Cache warm-up.** The first players start asset extraction right on the server. On disk now:
   textures 1 GB, visual-models 3.2 GB, sound 0.6 GB, terrain-textures 0.4 GB. The caches must be warmed up
   in advance, and the traffic of one entry into the world measured.
9. **Documentation:** an example for Caddy or nginx (TLS, WebSocket upgrade, headers, compression, port 8090
   closed to the outside) and a launch checklist.

### Decisions for the owner

- **Who can open the link.** The page will give the files of the WoW client to everyone who opens it.
  The project's former README called public hosting unsupported. The options: leave access
  open, or close it with a VPN, a password on the proxy, a list of addresses.
- **Where the gateway runs and under which domain.** A sensible candidate is this machine: auth/world,
  the client and the dataset are here.
- **Encryption.** World packets encrypt only the headers (`WorldCrypt.ts`), and chat goes in plain
  text. So TLS is mandatory.

### Ready when

- From another computer, login, character selection and the world work through `https://<domain>/`.
- 10 simultaneous connections do not hit the limit.
- Port 8090 is closed from outside.

## Option 2a: an Electron shell for the hosted web version

- **How it works.** The exe opens `https://<domain>/`: the parameter `--webclient-url` already exists.
- **What to do.** A "for players" build with a baked-in address, without serving the page itself and without starting
  the gateway.
- **What it gives compared with a browser.** P-cores, priority, and no background throttling.
- **Limits.** Everything else is as with the web version, including the decision on access.
- **The amount of work** is small; it is done after option 1.

## Option 2b: standalone Electron with the player's client

### What can already be used

- **The asset supplier for the Unity client WowTest:** `tools/start-local-assets.mjs`,
  `src/gateway/LocalAssetStdio.ts`, `tools/client-pack.mjs`.
- **DBC from the client:** a DBC snapshot from the patch chain (`extractDbcs` in `tools/prepare-local-patches.mjs`)
  and the visual DBCs (`extractClientMediaDbcs` in `tools/extract-visual-dbc-overlay.mjs`).
- **Creature and item metadata.** The browser already requests them from the server with packets
  (`CreatureMetadata.ts` through `WorldClient.creatureTemplate`, which is `CMSG_CREATURE_QUERY`, `ItemMetadata.ts`
  through `WorldClient.itemTemplate`, which is `CMSG_ITEM_QUERY_SINGLE`). The JSON from the DB only speeds it up. Without it
  only an item's `iconId` is lost, and the icon is taken through `/item-icon/<displayId>`.
- **Routes from the client only.** Textures, models, sounds, interface files, the ground's splat layers,
  the minimap, the world map and icons are already read from the client's MPQs.

### What does not exist

1. **The ground.** The route `/terrain/<map>/<x>/<y>` gives out TrinityCore's `.map` from the dataset (`Gateway.ts`),
   and without it there is no world (`TerrainClient.#load` in `Terrain.ts`: on a 404 there is no tile). A generator of heights, holes, area and liquid straight from the client's ADT is needed
   (the MCVT and MH2O chunks). There is no such parser yet.
2. **Collisions.** vmaps (`/collision/model`, `/environment`) are needed for collisions. Without them the ground and
   rendering work, but one can walk through buildings (`#loadTile` in `game/CollisionSource.ts` takes
   a 404 for an empty tile). There is no generator
   of collisions from WMO/M2: `wmo-visual.mjs` discards collision-only triangles.
3. **The gateway does not start without a dataset.** It needs:
   - `dataset.conf` (`inspectRuntimePatchAlignment` in `tools/tswow-patch-contract.mjs`);
   - `datasetDirectory()` (`tools/paths.mjs`);
   - a base DBC_DIR for the list of tables (`prepareLocalPatchSnapshot` in `tools/prepare-local-patches.mjs`).

   A "client only" mode is needed.
4. **Tables in the page** (`globalStrings`, `classIcons`, `animations`): generate them on the first
   run from the player's client or give them out through the gateway, instead of baking them into the build.
5. **The server's address.** Set `AUTH_HOST`/`WORLD_HOST` in the exe's settings instead of `.env`.
6. **The windows of TSWoW modules** (`/modules/*`) lie in `tswow-install/modules/*/content` and `data/ui`,
   which the player does not have. The way of delivery is not chosen: together with the patches or from the server.
7. **Settings and packaging:**
   - a settings window: the client's folder and the server's address;
   - the gateway's dependencies inside the exe;
   - running the gateway on Electron's Node;
   - an installer and updates.

### A quick workaround (the owner's decision)

Items 1–2 can be closed by giving players the owner's `maps/` and `vmaps/` together with the patches. This is data
extracted from the client, like the patches themselves. It is quick, but it is distribution of derived data again.

### Ready when

An exe on another computer with a clean 3.3.5a client and the owner's patches works without WebClient, TSWoW and
MySQL: login, a world with ground and collisions, the modules' windows.

## Order of work

1. **Web by link.** The closest: items 1–6 are gateway changes, 7–9 are serving, the proxy and
   documentation.
2. **Electron 2a.** Right after the web version.
3. **Electron 2b**, a separate large track, in this order:
   1. a gateway mode without a dataset, and DBC from the client;
   2. a ground generator from ADT;
   3. collisions;
   4. the page's tables at run time;
   5. the modules' windows;
   6. packaging.

## Not checked

- The refusal of routes when the page and the gateway share an origin: a conclusion from the fetch specification.
- One player's traffic: the caches on disk were measured; the first entry over the network is 155.6 MB (26.10, `implementation/10.29-first-entry.md`), a repeated entry was not measured.
- Whether `chain.list("DBFilesClient\\")` can enumerate the tables without a listfile.
- Whether `DatasetFingerprint` survives missing metadata files.
