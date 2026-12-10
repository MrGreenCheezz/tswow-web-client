import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  frontDoorGatewayOrigin, frontDoorHost, frontDoorReturn,
  gatewayOverride, gatewaySocketUrl, parseGatewayOverride, useFrontDoor,
} from "../dist/code/browser/glue/FrontDoor.js";
import { gatewayPolicy, storedGatewayAllowList } from "../dist/code/browser/data/Environment.js";
import { adoptWorldConnection } from "../dist/code/browser/app/WorldAdoption.js";
import { GlueRuntime } from "../dist/code/browser/glue/GlueRuntime.js";
import { createFixtureProvider } from "../dist/code/browser/glue/GlueLoader.js";
import { fakeGlueSession } from "../dist/code/browser/glue/GlueFakeSession.js";
import { showGlueLoadFailure } from "../dist/code/browser/glue/GlueRetry.js";
import {
  alternativeTerms, assertOrder, assignedExpression, blockAfter, callArguments, familyFunction, familySource,
  guardedBlock, guardOf, ifCondition, initializerOf, squeezed,
} from "./source-pins.mjs";

/**
 * G6: the GlueXML screens as the client's front door.
 *
 * Two things are checkable without a browser and are checked here — where a world sends the player
 * back to, and what "adopting a connection" actually does to the context — plus the wiring that
 * only a source pin can hold, because it lives behind
 * `ui/Dom.ts`, which resolves 170 elements at import time and cannot exist in node.
 */

const indexSource = new URL("../index.html", import.meta.url);
const glueSource = new URL("../glue.html", import.meta.url);
const cssSource = new URL("../src/browser/glue/glue.css", import.meta.url);
const globalStyleSource = new URL("../src/browser/style.css", import.meta.url);

/* --- 10.03: which gateways a link may point the page at ------------------------------------- */

const publicPage = { pageHostname: "203.0.113.10", defaultOrigin: "http://203.0.113.10:8090", allowedOrigins: [] };
const loopbackPage = { pageHostname: "127.0.0.1", defaultOrigin: "http://127.0.0.1:8090", allowedOrigins: [] };

test("a ?gateway= link is honoured only for a gateway the page already trusts", () => {
  // The page's own host on another port: the owner's serving layout.
  assert.deepEqual(gatewayOverride("?gateway=203.0.113.10:8090", publicPage),
    { kind: "use", origin: "http://203.0.113.10:8090" });
  assert.deepEqual(gatewayOverride("?gateway=http://203.0.113.10:9999", publicPage),
    { kind: "use", origin: "http://203.0.113.10:9999" });
  // A stranger's gateway would get the login screen's code and the SRP transcript.
  const evil = gatewayOverride("?gateway=evil.example:8090", publicPage);
  assert.equal(evil.kind, "refused");
  assert.equal(evil.origin, "http://evil.example:8090");
  assert.match(evil.reason, /не разрешён/);
  assert.match(evil.reason, /http:\/\/203\.0\.113\.10:8090/, "the refusal names the gateway actually used");
  // The reason is printed on the page the link opened: it must not hand the player a ready-made
  // command that trusts the very host the link tried to send them to.
  assert.doesNotMatch(evil.reason, /localStorage|setItem|evil\.example"\]/);
  // An allow-list entry, from the build or from this browser.
  assert.equal(gatewayOverride("?gateway=wss://gw.example.net/auth", publicPage).kind, "refused");
  assert.deepEqual(gatewayOverride("?gateway=wss://gw.example.net/auth",
    { ...publicPage, allowedOrigins: ["https://gw.example.net"] }),
    { kind: "use", origin: "https://gw.example.net" });
  assert.equal(gatewayOverride("?gateway=wss://gw.example.net/auth",
    { ...publicPage, allowedOrigins: ["http://gw.example.net"] }).kind, "refused",
    "the scheme is part of the origin");
  // The compiled default is always fine, even on another host.
  assert.equal(gatewayOverride("?gateway=https://gw.example.net",
    { ...publicPage, defaultOrigin: "https://gw.example.net" }).kind, "use");
  // Development: loopback page, loopback gateway, any spelling.
  assert.equal(gatewayOverride("?gateway=localhost:8091", loopbackPage).kind, "use");
  assert.equal(gatewayOverride("?gateway=[::1]:8091", loopbackPage).kind, "use");
  // …but a public page may not be pointed at the visitor's own machine.
  assert.equal(gatewayOverride("?gateway=127.0.0.1:8091", publicPage).kind, "refused");
  // Host comparison ignores case, as URLs do.
  assert.equal(gatewayOverride("?gateway=GW.Example.NET:8090",
    { ...publicPage, pageHostname: "Gw.Example.net" }).kind, "use");
  // No parameter, or one that is not an address: nothing to refuse.
  assert.deepEqual(gatewayOverride("", publicPage), { kind: "none" });
  assert.deepEqual(gatewayOverride("?gateway=javascript:alert(1)", publicPage), { kind: "none" });
  // The origin-only form answers the same.
  const warn = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args.join(" "));
  try {
    assert.equal(frontDoorGatewayOrigin("?gateway=evil.example:8090", publicPage), undefined);
    assert.equal(frontDoorGatewayOrigin("?gateway=203.0.113.10:8090", publicPage), "http://203.0.113.10:8090");
    assert.equal(warnings.length, 1, "a refusal is said once, in the console");
    // Outside a browser there is no page, so nothing is trusted by default.
    assert.equal(frontDoorGatewayOrigin("?gateway=127.0.0.1:8091"), undefined);
  } finally {
    console.warn = warn;
  }
});

test("the gateway policy is built from the page, the build and this browser", () => {
  const storage = { getItem: (key) => key === "webclient.gatewayAllowed" ? '["https://b.example"]' : null };
  const policy = gatewayPolicy({ protocol: "http:", hostname: "203.0.113.10" }, " https://a.example , ", storage, "");
  assert.deepEqual(policy, {
    pageHostname: "203.0.113.10",
    defaultOrigin: "http://203.0.113.10:8090",
    allowedOrigins: ["https://a.example", "https://b.example"],
  });
  assert.deepEqual(storedGatewayAllowList({ getItem: () => "not json" }), []);
  assert.deepEqual(storedGatewayAllowList({ getItem: () => '{"a":1}' }), []);
  assert.deepEqual(storedGatewayAllowList({ getItem() { throw new Error("blocked"); } }), []);
  assert.deepEqual(storedGatewayAllowList({ getItem: () => '["x", 3]' }), ["x"]);
});

test("the gateway override takes every spelling a player is likely to paste", () => {
  // The gateway's own routes are ws URLs, so that is a string likely to be copied.
  assert.equal(parseGatewayOverride("?gateway=ws://10.0.0.5:8090/auth"), "http://10.0.0.5:8090");
  assert.equal(parseGatewayOverride("?gateway=wss://gw.example.net/auth"), "https://gw.example.net");
  assert.equal(parseGatewayOverride("?gateway=http://127.0.0.1:8091"), "http://127.0.0.1:8091");
  assert.equal(parseGatewayOverride("?gateway=https://gw.example.net"), "https://gw.example.net");
  // A bare host:port, which is what the address actually is.
  assert.equal(parseGatewayOverride("?gateway=127.0.0.1:8091"), "http://127.0.0.1:8091");
  // Nothing to say, or nothing understandable: the compiled default stands.
  assert.equal(parseGatewayOverride(""), undefined);
  assert.equal(parseGatewayOverride("?gateway="), undefined);
  assert.equal(parseGatewayOverride("?gateway=%%%"), undefined);
  assert.equal(parseGatewayOverride("?gateway=javascript:alert(1)"), undefined,
    "only http(s)/ws(s) is an address; anything else is refused rather than half-understood");
  assert.equal(parseGatewayOverride("?gateway=file:///etc/passwd"), undefined);

  assert.equal(gatewaySocketUrl("http://127.0.0.1:8091", "/auth"), "ws://127.0.0.1:8091/auth");
  assert.equal(gatewaySocketUrl("https://gw.example.net", "/world"), "wss://gw.example.net/world");
});

/* --- Where a world sends the player back to --------------------------------------------------- */

test("every exit from the world maps to one glue screen", () => {
  // Logout is the server letting go of the character: the character list comes back, over a fresh
  // connection because the used one has a world read loop on it.
  assert.deepEqual(frontDoorReturn("logout", true),
    { screen: "charselect", reconnect: true, closeWorld: false });
  // A failed enter is the same shape: the session is intact, the character is not.
  assert.deepEqual(frontDoorReturn("enter-failed", true),
    { screen: "charselect", reconnect: true, closeWorld: false });
  // A dead socket has no list behind it, so there is nothing for charselect to draw.
  assert.deepEqual(frontDoorReturn("connection-lost", true),
    { screen: "login", reconnect: false, closeWorld: true });
  assert.deepEqual(frontDoorReturn("relogin", true),
    { screen: "login", reconnect: false, closeWorld: true });

  // No realm chosen — a session that died under the world — is the login screen for every exit.
  for (const exit of ["logout", "enter-failed", "connection-lost", "relogin"]) {
    assert.deepEqual(frontDoorReturn(exit, false),
      { screen: "login", reconnect: false, closeWorld: true }, exit);
  }

  // `reconnect` and `closeWorld` are never both asked for: `GlueSession.connect` closes the
  // previous connection itself, and asking for both would close it twice.
  for (const exit of ["logout", "enter-failed", "connection-lost", "relogin"]) {
    for (const realm of [true, false]) {
      const plan = frontDoorReturn(exit, realm);
      assert.equal(plan.reconnect && plan.closeWorld, false, `${exit}/${realm}`);
    }
  }
});

test("the front-door registry is empty until a glue runtime actually stands", () => {
  assert.equal(frontDoorHost(), undefined, "nothing is registered before the screens stand");
  const exits = [];
  const host = {
    enteringWorld() { exits.push("entering"); },
    returnFromWorld(exit, message) { exits.push([exit, message]); },
  };
  useFrontDoor(host);
  assert.equal(frontDoorHost(), host);
  frontDoorHost().returnFromWorld("logout");
  assert.deepEqual(exits, [["logout", undefined]]);
  useFrontDoor(undefined);
  assert.equal(frontDoorHost(), undefined);
});

/* --- Adopting a live connection --------------------------------------------------------------- */

/** Only what a store is built over: `WorldStore`'s constructor writes `state.observer`. */
function fakeWorld() {
  return { state: { observer: undefined } };
}

test("adopting a connection points the context at it and binds both watchers once", () => {
  const target = { world: undefined, store: undefined };
  const world = fakeWorld();
  const hud = [];
  const death = [];
  const store = adoptWorldConnection(target, world, {
    bindHud: (value) => hud.push(value),
    bindDeathScreen: (value) => death.push(value),
    onListenerError: () => {},
  });

  assert.equal(target.world, world, "the context now points at this connection");
  assert.equal(target.store, store);
  assert.equal(store.state, world.state, "the store is built over this connection's own state");
  assert.equal(world.state.observer, store, "…and is what the state reports changes to");
  // Exactly once each, and both handed the same store: the HUD and the death layer read the same
  // character and must never disagree about whether it is alive.
  assert.deepEqual(hud, [store]);
  assert.deepEqual(death, [store]);
  assert.equal(hud[0], death[0]);
});

test("a second adoption detaches the first store instead of leaving it observing", () => {
  const target = { world: undefined, store: undefined };
  const first = fakeWorld();
  const second = fakeWorld();
  const bindings = { bindHud: () => {}, bindDeathScreen: () => {}, onListenerError: () => {} };

  const firstStore = adoptWorldConnection(target, first, bindings);
  assert.equal(first.state.observer, firstStore);
  const secondStore = adoptWorldConnection(target, second, bindings);

  assert.equal(first.state.observer, undefined, "the previous world reports to nobody");
  assert.equal(second.state.observer, secondStore);
  assert.equal(target.store, secondStore);
  assert.equal(target.world, second);
});

test("a panel that throws inside an update is reported through the adoption's own hook", () => {
  const target = { world: undefined, store: undefined };
  const seen = [];
  const store = adoptWorldConnection(target, fakeWorld(), {
    bindHud: () => {},
    bindDeathScreen: () => {},
    onListenerError: (error) => seen.push(error),
  });
  const boom = new Error("панель упала");
  store.onListenerError(boom);
  assert.deepEqual(seen, [boom]);
});

/* --- The glue side of the handover ------------------------------------------------------------ */

const FIXTURE = {
  "Interface/GlueXML/GlueXML.toc": ["## Interface: 30300", "GlueStrings.lua", "GlueParent.xml"].join("\n"),
  "Interface/GlueXML/GlueStrings.lua": `
    GlueScreenInfo = {};
    SEEN = {};
    AUTH_UNKNOWN_ACCOUNT = "Неизвестная учетная запись";
    function SetGlueScreen(name) SEEN[#SEEN + 1] = "screen:" .. name; end
  `,
  "Interface/GlueXML/GlueParent.xml": `<Ui>
    <Frame name="GlueParent" setAllPoints="true">
      <Scripts>
        <OnLoad>self:RegisterEvent("OPEN_STATUS_DIALOG");</OnLoad>
        <OnEvent>SEEN[#SEEN + 1] = event .. "/" .. tostring(arg2);</OnEvent>
      </Scripts>
    </Frame>
  </Ui>`,
};

async function runtimeWith(api) {
  const runtime = new GlueRuntime({ provider: createFixtureProvider(FIXTURE), api: { locale: "ruRU", ...api } });
  await runtime.load();
  return runtime;
}

const evaluate = (runtime, expression) => {
  runtime.vm.setGlobal("__result", undefined);
  const outcome = runtime.vm.execute(`__result = (function() ${expression} end)()`, "@front-door-probe");
  assert.equal(outcome.ok, true, `${expression}: ${outcome.error ?? ""}`);
  return runtime.vm.getGlobal("__result");
};

test("auth challenge code 4 uses the selected locale's stock Glue string and records the code", async () => {
  const diagnostics = [];
  let closed = false;
  const runtime = await runtimeWith({
    authUrl: "ws://fixture.invalid/auth",
    connect: async () => ({
      send() {},
      async readExactly(length) {
        assert.equal(length, 3);
        return Uint8Array.of(0, 0, 4);
      },
      close() { closed = true; },
    }),
    onAuthDiagnostic: (code) => diagnostics.push(code),
  });
  try {
    await runtime.api.login("NONEXISTENT", "irrelevant");
    assert.equal(evaluate(runtime, "return SEEN[#SEEN]"),
      "OPEN_STATUS_DIALOG/Неизвестная учетная запись");
    assert.deepEqual(diagnostics, [4]);
    assert.equal(closed, true);
  } finally {
    runtime.close();
  }
});

test("EnterWorld hands the selected character to the host and nothing else", async () => {
  const canned = fakeGlueSession("charselect");
  const handed = [];
  const runtime = await runtimeWith({
    session: { connect: () => canned.connect() },
    enterWorld: (request) => handed.push(request),
  });
  runtime.session.beginSession(canned.auth);
  await runtime.session.connect(canned.realm);

  // Nothing selected: the corpus disables the button, but a list that changed under a click has to
  // be answered rather than crashed on.
  evaluate(runtime, "EnterWorld(); return 1");
  assert.deepEqual(handed, []);
  assert.equal(evaluate(runtime, "return #SEEN"), 1);
  assert.equal(evaluate(runtime, "return SEEN[1]"), "OPEN_STATUS_DIALOG/Персонаж не выбран.");

  evaluate(runtime, "SelectCharacter(2); return 1");
  evaluate(runtime, "EnterWorld(); return 1");
  assert.equal(handed.length, 1);
  assert.equal(handed[0].character.name, "Лиэрель", "the character the screen is showing");
  assert.equal(handed[0].index, 2, "1-based, as CharacterSelect counts");
  // The connection is deliberately *not* in the request: the session still owns it, and the host
  // was handed it when it supplied the connector.
  assert.deepEqual(Object.keys(handed[0]).sort(), ["character", "index"]);
  // No second dialog: the handover is silent, because the host is about to cover the screen.
  assert.equal(evaluate(runtime, "return #SEEN"), 1);
  runtime.close();
});

test("a page with no world behind it says so instead of doing nothing", async () => {
  const canned = fakeGlueSession("charselect");
  const stubs = [];
  const runtime = new GlueRuntime({
    provider: createFixtureProvider(FIXTURE),
    api: { locale: "ruRU", session: { connect: () => canned.connect() } },
    onStub: (kind, name) => stubs.push(`${kind}:${name}`),
  });
  await runtime.load();
  runtime.session.beginSession(canned.auth);
  await runtime.session.connect(canned.realm);
  evaluate(runtime, "SelectCharacter(1); return 1");
  evaluate(runtime, "EnterWorld(); return 1");

  assert.equal(evaluate(runtime, "return #SEEN"), 1);
  assert.equal(evaluate(runtime, "return SEEN[1]"),
    "OPEN_STATUS_DIALOG/Вход в мир доступен на главной странице клиента (index.html).");
  assert.ok(stubs.includes("global:EnterWorld"), `recorded stubs: ${stubs.join(", ")}`);
  runtime.close();
});

/* --- Wiring that only a source pin can hold --------------------------------------------------- */

test("index.html hosts the glue stage and the world panel, and no other way in", async () => {
  const html = await readFile(indexSource, "utf8");
  assert.match(html, /<div id="glue-host" hidden>/, "the runtime shows the stage once it stands");
  assert.match(html, /<div id="glue-stage"><\/div>/);
  assert.match(html, /<div id="glue-status"><\/div>/);
  assert.match(html, /id="world-panel"/);
  assert.match(html, /<input id="gateway" type="hidden" \/>/, "EnterWorld reads the gateway from it");
  for (const gone of ["login-panel", "login-form", "character-panel", "create-form"]) {
    assert.doesNotMatch(html, new RegExp(`id="${gone}"`), `the old ${gone} is gone`);
  }
});

test("FrameXML controls neutralize the global native control chrome", async () => {
  const [globalCss, glueCss] = await Promise.all([
    readFile(globalStyleSource, "utf8"),
    readFile(cssSource, "utf8"),
  ]);

  // The global native skin intentionally targets the login/character forms, but these values are
  // unsafe for the client's authored 16px realm rows unless the scoped glue skin resets them.
  assert.match(globalCss, /input,\s*select,\s*button\s*\{[^}]*min-height:\s*44px/s,
    "the global native skin carries the 44px control minimum");
  assert.match(globalCss, /input,\s*select,\s*button\s*\{[^}]*border-radius:\s*8px/s,
    "the global native skin rounds buttons");
  assert.match(globalCss, /button:not\(:disabled\):hover\s*\{[^}]*filter:\s*brightness\(1\.18\)/s,
    "the global native skin applies generic hover brightness");

  const controls = glueCss.match(
    /#glue-stage\s+\[data-framexml-type="Button"\],\s*#glue-stage\s+\[data-framexml-type="CheckButton"\]\s*\{([^}]*)\}/s,
  )?.[1] ?? "";
  assert.match(controls, /min-height:\s*0/, "FrameXML controls clear the global minimum height");
  assert.match(controls, /border-radius:\s*0/, "FrameXML controls keep client-authored corners");
  assert.match(controls, /filter:\s*none/, "FrameXML controls keep client-authored hover state");
});

test("the stage styles are shared rather than copied into the two pages", async () => {
  const [css, glue, html] = await Promise.all([
    readFile(cssSource, "utf8"), readFile(glueSource, "utf8"), readFile(indexSource, "utf8"),
  ]);
  for (const rule of [
    "#glue-stage [data-framexml-type]",
    "#glue-stage input[data-framexml-input]",
    "#glue-stage [data-framexml-model-placeholder]",
    "object-view-box",
  ]) assert.ok(css.includes(rule), `glue.css must carry ${rule}`);
  // Below the world panel's own z-index of 100, so entering the world covers the glue screens
  // rather than fighting them.
  assert.match(css, /#glue-host\s*\{[^}]*z-index:\s*90/s);
  assert.ok(!glue.includes("data-framexml-type"),
    "glue.html must not keep a second copy of the widget rules");
  assert.ok(!html.includes("data-framexml-type"),
    "index.html must not carry a third copy either");
});

test("main.ts opens the glue screens, and a failure says so instead of leaving a blank page", async () => {
  // 09.12 (13.09): through the `page` family and the pin helpers, by the call and its arguments, not by the line.
  const source = await familySource("page");
  assert.ok(source.includes('import("./glue/FrontDoorHost.js")'),
    "the glue runtime is a dynamic import, so the page's first chunk does not carry the Lua VM");
  assert.doesNotMatch(source, /^import .*glue\/(Bootstrap|FrontDoorHost)\.js/m,
    "…which a static import would defeat");
  assert.doesNotMatch(source, /legacy|loginPanel|characterPanel|wireLoginForms/);
  // The gateway override has to reach the field: `EnterWorld` builds every asset client from it.
  assert.equal(assignedExpression(source, "gatewayInput.value"), 'gatewaySocketUrl(frontDoorGateway, "/auth")');
  assert.deepEqual(guardOf(source, "gatewayInput.value = "), ["frontDoorGateway"]);
  // 10.03: the override goes through the policy, never straight from the query.
  assert.deepEqual(callArguments(source, "gatewayOverride"), ["frontDoorSearch", "pageGatewayPolicy()"]);
  assert.doesNotMatch(source, /parseGatewayOverride/);
  const failure = blockAfter(source, ".catch((error: unknown) => {");
  // A runtime that never loaded has not shown its host, so the failure shows it — before either notice.
  assertOrder(failure, ["glueStage.hidden = true", "glueHost.hidden = false", "showGlueServerUnavailable("],
    "the host is shown before the failure is drawn into it");
  // The gateway down (10.16): the page says so and waits.
  const unavailable = guardedBlock(failure, "showGlueServerUnavailable(");
  assert.deepEqual(unavailable.terms, ["error instanceof GlueServerUnavailableError"]);
  assert.match(unavailable.body, /\breturn;/, "…and draws nothing else");
  // Anything else: the page says what happened and offers a reload.
  assert.ok(squeezed(callArguments(failure, "showGlueLoadFailure")[0]).includes("onRetry:()=>window.location.reload()"));
});

test("both failures of the login screen draw one notice that a retry can reach", () => {
  const made = [];
  const element = (tag) => {
    const node = {
      tag, className: "", textContent: "", style: {}, children: [], attributes: {}, listeners: {},
      setAttribute(name, value) { node.attributes[name] = value; },
      append(...nodes) { node.children.push(...nodes); },
      insertBefore(next, before) { node.children.splice(node.children.indexOf(before), 0, next); },
      addEventListener(type, listener) { node.listeners[type] = listener; },
      querySelector: () => null,
    };
    made.push(node);
    return node;
  };
  const container = element("div");
  let retried = 0;
  showGlueLoadFailure({
    container, detail: "Failed to fetch dynamically imported module", onRetry: () => { retried += 1; },
    document: { createElement: element },
  });
  const [box] = container.children;
  assert.equal(box.attributes.role, "alert");
  assert.deepEqual(box.children.map((child) => child.textContent),
    ["Экран входа не загрузился", "Failed to fetch dynamically imported module", "Повторить"]);
  box.children[2].listeners.click();
  assert.equal(retried, 1);
});

test("the road into a world ends in one adoption, and the resets are written once", async () => {
  // 09.12 (13.09): through the `login` family; each pin names the function it is about.
  const source = await familySource("login");
  // One list of resets, in one function (`familyFunction` fails unless exactly one file declares it), called by
  // every route out of a world.
  const reset = await familyFunction("login", "resetWorldUi");
  const outsideReset = source.replace(reset, "");
  for (const call of [
    "clearWorldContext();", "resetGuildBank();", "resetMacroWindow();", "resetLoadingScreen();",
    "resetDeathScreenEffect();", "settingsStore.detach();", "forgetMovementState();",
  ]) {
    assert.ok(reset.includes(call), `resetWorldUi makes ${call}`);
    assert.ok(!outsideReset.includes(call), `${call} is made only inside resetWorldUi`);
  }
  // The adoption tail is the shared function and not a second copy of the five lines.
  const adopt = await familyFunction("login", "adoptWorld");
  const adoption = callArguments(adopt, "adoptWorldConnection");
  assert.deepEqual(adoption.slice(0, 2), ["game", "world"]);
  assert.ok(squeezed(adoption[2]).includes("bindHud:bindPlayerHud"), "the HUD is bound by the shared function");
  assert.ok(squeezed(adoption[2]).includes("bindDeathScreen:bindDeathScreenEffect"));
  assert.ok(!source.replace(adopt, "").includes("adoptWorldConnection("), "no second adoption outside adoptWorld");
  assert.doesNotMatch(source, /new WorldStore\(/, "building the store is the shared function's job");
  assert.doesNotMatch(source, /bindPlayerHud\(game\.store\)/, "…and so is binding the HUD");
  // The way out asks the front door where to land.
  const leave = await familyFunction("login", "leaveWorld");
  assert.equal(initializerOf(leave, "front"), "frontDoorHost()");
  const handed = guardedBlock(leave, "front.returnFromWorld(");
  assert.deepEqual(handed.terms, ["front"]);
  assert.deepEqual(callArguments(leave, "front.returnFromWorld"), ["exit", "message"]);
  assert.match(handed.body, /\breturn;/, "the glue screens own the socket from there");
  // With no glue screens standing, nobody else closes the socket — the world held before the reset drops it.
  assert.equal(initializerOf(leave, "world"), "game.world");
  assertOrder(leave, ["const world = game.world", "resetWorldUi();", "front.returnFromWorld(", "world?.close();"],
    "with no glue screens standing, nobody else closes the socket");
});

test("every path that used to leave the world half-way now routes through leaveWorld", async () => {
  // 09.12 (13.09): each exit is pinned inside the handler it belongs to (`blockAfter` within `enterWorld`), by its
  // guard and its order, so the coming split of `EnterWorld.ts` moves the lines without touching this test.
  const source = await familyFunction("enterWorld", "enterWorld");
  // Logout. Before G6 `SMSG_LOGOUT_COMPLETE` was a notice and nothing else.
  const logout = blockAfter(source, 'onWorldEvent("LOGOUT_CHANGED", (state) => {');
  assertOrder(logout, ["if (!state.complete) return;", "game.world !== world", "clearQuestLog();", 'leaveWorld("logout")'],
    "a completed logout of this world clears the quest state and leaves");
  // Connection loss: `onWorldError` fires when the socket read threw, not on a bad packet.
  const lost = blockAfter(source, "world.onWorldError = (error) => {");
  assertOrder(lost, ["game.world !== world", "clearQuestLog();", 'leaveWorld("connection-lost"'],
    "a lost connection of this world clears the quest state and leaves");
  // The failed enter, guarded so a newer attempt is not torn down by an older one's unwinding.
  const failed = blockAfter(source, "} catch (error) {");
  assert.deepEqual(alternativeTerms(ifCondition(failed, "!entryLifecycle.isCurrent(generation)")),
    ["!entryLifecycle.isCurrent(generation)", "game.world !== world"]);
  assertOrder(failed, ["if (!entryLifecycle.isCurrent(generation)", "hideLoadingScreen();", "clearQuestLog();",
    'leaveWorld("enter-failed", message)'], "enter failure must clear quest state and leave only for the current generation");
  assert.equal(initializerOf(source, "generation"), "entryLifecycle.begin()");
  // The old hand-rolled tail must be gone from the failure branch.
  assert.ok(!squeezed(failed).includes("worldPanel.hidden=true"), "the failure branch leaves through leaveWorld only");
});
