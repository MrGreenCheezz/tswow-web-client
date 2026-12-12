import { access, mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import os from 'node:os';
import { shadowCascadeSummary, summarize, wmoRangeSummary, worldMaterialsSummary } from './metrics.mjs';
import { createRequestLedger, requestLedgerLine } from './request-ledger.mjs'; // 22.10 (12.14)
import { DEFAULT_BENCHMARK_ENV, DEFAULT_BENCHMARK_NAMES, DEFAULT_BENCHMARK_TARGET, heapProfileFileName, heapProfileSamplingOptions, parseBundleOptions,
  parseHeapProfileMode } from './run-options.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
// The repository requires Node >=22.15. A local runtime is already used by source tests on Windows.
if (Number(process.versions.node.split('.')[0]) < 22) {
  const localNode = resolve('.runtime/node/node.exe');
  await access(localNode).catch(() => { throw new Error('npm run bench requires Node >=22.15'); });
  const child = spawn(localNode, [fileURLToPath(import.meta.url), ...process.argv.slice(2)], { stdio: 'inherit', windowsHide: true });
  child.on('error', error => { console.error(error.message); process.exitCode = 1; });
  child.on('exit', code => { process.exitCode = code ?? 1; });
  await once(child, 'exit');
} else {
  await main();
}

async function main() {
  if (process.argv.includes('--additive-probe')) { await import('./additive-probe.mjs'); return; }
  const { default: puppeteer } = await import('puppeteer-core');
  const { buildBenchmarkBundle, buildRenderWorkerBench, BENCHMARK_SCRIPT_FILES, RENDER_WORKER_SCRIPT_FILES } = await import('./build.mjs');
  const { PNG } = await import('pngjs');
  const args = process.argv.slice(2);
  const value = (flag, fallback) => args.includes(flag) ? args[args.indexOf(flag) + 1] : fallback;
  const config = JSON.parse(await readFile('bench/config.json', 'utf8'));
  const smoke = args.includes('--smoke');
  const prepareOnly = args.includes('--prepare');
  const trace = args.includes('--trace');
  // --links: the harness names the draw behind every program linked inside a measured frame.
  const links = args.includes('--links');
  // Allocation sampling over the measured seconds (CDP HeapProfiler): where the frame's garbage comes
  // from. Its own overhead makes the run incomparable, like --trace. --heap-profile=promoted keeps only
  // what outlived the young generation (P1-03a): null, 'all' or 'promoted'.
  const heapProfileMode = parseHeapProfileMode(args);
  const heapProfile = heapProfileMode !== null;
  const diagnostic = args.includes('--diagnostic');
  // P2-09a: the frame budget sensor (two columns, a `budgetProbe` report per scenario); never valid.
  const budgetProbe = args.includes('--budget-probe');
  // 22.10 ARC-2 S5: --renderbridge loopback draws the world from the worker-message mirror (RenderBridgeLoopback.ts) and
  // adds the crossing's per-frame encode/clone/decode times and bytes; the default is the direct path.
  // 22.10 ARC-2 S6a: --renderbridge worker draws in a DedicatedWorker (src/browser/bench/BenchRender.worker.ts) while
  // the page keeps the world and posts it each frame (WorkerBenchPage.ts); the frame columns are the worker's.
  const renderBridge = value('--renderbridge', 'direct');
  if (!['direct', 'loopback', 'worker'].includes(renderBridge)) throw new Error('--renderbridge must be direct, loopback or worker');
  const workerBridge = renderBridge === 'worker';
  // 22.10 ARC-2 S6a: --load busies the page's main thread (8 ms of every page frame, 150 ms every 2 s), in-page or
  // with the worker renderer: the frames the main thread costs the drawing (checkpoint B). Never a valid result.
  const mainLoad = args.includes('--load');
  // 22.10 ARC-2 S6a: in worker mode the page posts its world after each worker frame (`worker`), or on its own rAF (`raf`).
  const pagePace = value('--page-pace', 'worker');
  if (!['worker', 'raf'].includes(pagePace)) throw new Error('--page-pace must be worker or raf');
  if (pagePace !== 'worker' && !workerBridge) throw new Error('--page-pace needs --renderbridge worker');
  const captureAbba = args.includes('--capture-abba');
  // Development runs under background load: the load is still recorded and the result is marked
  // incomparable, so such numbers can guide work but never replace a strict baseline.
  const allowLoad = args.includes('--allow-load');
  if (diagnostic && !trace) throw new Error('--diagnostic requires --trace; diagnostic timings are never comparable');
  if (workerBridge && (trace || diagnostic || links || captureAbba)) {
    throw new Error('--renderbridge worker: --trace, --diagnostic, --links and --capture-abba read the renderer on the page');
  }
  if (smoke) { config.durationSeconds = 3; config.warmupSeconds = 1; }
  const scenarios = value('--scenario', config.scenarios.join(',')).split(',');
  if (captureAbba && (scenarios.length !== 1 || scenarios[0] !== 'world-crowd-50'
    || trace || diagnostic || smoke || prepareOnly || args.includes('--baseline'))) {
    throw new Error('--capture-abba requires --scenario world-crowd-50 without --trace, --diagnostic, --smoke, --prepare or --baseline');
  }
  // Development only: --cpu-class slowest pins benchmark Chrome to efficiency cores instead.
  // --cpu-class none leaves Chrome where Windows puts it, as a player's browser runs.
  const cpuClass = value('--cpu-class', 'fastest');
  // --browser electron runs the scene in the Electron shell (electron/main.cjs), which applies
  // --cpu-class to its own processes; --headed shows Chrome's window instead of headless.
  const browserKind = value('--browser', 'chrome');
  if (!['chrome', 'electron'].includes(browserKind)) throw new Error('--browser must be chrome or electron');
  // 25.10 (12.14): the shell's fastest-cores (one logical CPU per performance core) and its --priority, as A/B sides.
  if (!['fastest', 'slowest', 'none', ...(browserKind === 'electron' ? ['fastest-cores'] : [])].includes(cpuClass)) {
    throw new Error('--cpu-class must be fastest, slowest or none (fastest-cores with --browser electron)');
  }
  const electronPriority = value('--electron-priority', 'abovenormal');
  if (!['normal', 'abovenormal', 'high'].includes(electronPriority)) throw new Error('--electron-priority must be normal, abovenormal or high');
  const headed = args.includes('--headed');
  // 21.10 (12.18): --vsync keeps the display's own rhythm (no frame-rate and vsync switches), so a scene
  // can be measured capped as a player sees it — the GPU clocks down when frames wait for the display.
  // Headless Chrome has no display to wait for, hence a visible window or the Electron shell.
  const vsync = args.includes('--vsync');
  if (vsync && browserKind === 'chrome' && !headed) throw new Error('--vsync needs --headed or --browser electron');
  const cpuPolicy = process.platform !== 'win32' || cpuClass === 'none'
    ? { policy: 'system-default', selected: null, mask: '0' }
    : JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
      resolve(browserKind === 'electron' ? 'electron/cpu-policy.ps1' : 'bench/cpu-policy.ps1'), '-Class', cpuClass],
    { encoding: 'utf8', windowsHide: true }));
  config.cpuPolicy = { policy: cpuPolicy.policy, selected: cpuPolicy.selected };
  const supportedScenarios = [...config.scenarios, 'world-crowd-10', 'world-crowd-50',
    'world-crowd-64', 'world-crowd-200', 'city', 'city-arrival'];
  if (scenarios.some(s => !supportedScenarios.includes(s))) throw new Error('Unknown scenario');
  if (workerBridge && scenarios.some(s => s !== 'movement' && !s.startsWith('world-crowd-') && !isCityScenario(s))) {
    throw new Error('--renderbridge worker draws the world scenarios only (movement, world-crowd-*, city, city-arrival)');
  }
  // Only a city run carries the city block, so every other scenario keeps its existing config hash.
  if (scenarios.some(isCityScenario)) {
    // 25.10 (perf): `--city <file>` — another city square (bench/dalaran.json) or the same one with a casting crowd
    // (bench/city-spells.json); a `halfMinute` in it sets the time of day (lamps at night).
    config.city = JSON.parse(await readFile(value('--city', 'bench/city.json'), 'utf8'));
    if (typeof config.city.halfMinute === 'number') config.halfMinute = config.city.halfMinute;
    // The city is measured at the live client's canvas size, so it runs on its own.
    if (scenarios.length !== 1) throw new Error('The city scenario runs alone');
    if (config.city.viewport) { config.width = config.city.viewport.width; config.height = config.city.viewport.height; }
  }
  // A player's own account settings (the `settings` object of a freeze recording, or a file of just
  // those values): the harness pushes them to the renderer the way the page does
  // (src/browser/render/RendererGraphicsSettings.ts), over the scenario's own graphics block. Part of the
  // config, so only runs with the same settings share a config hash.
  const settingsFile = value('--settings');
  if (settingsFile) {
    const parsed = JSON.parse(await readFile(settingsFile, 'utf8'));
    config.settings = parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : parsed;
  }
  const stamp = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-');
  const out = resolve('bench/results', stamp);
  await mkdir(out, { recursive: true });
  await mkdir('bench/build', { recursive: true });
  await mkdir('bench/cache', { recursive: true });
  const variantDir = value('--variant');
  // --target modules rebuilds the pre-MEM-1 production form (an A/B side; the run is invalid).
  const bundle = await buildBenchmarkBundle('bench/build', variantDir, parseBundleOptions(args));
  if (variantDir && bundle.variantFiles.length === 0) throw new Error(`--variant ${variantDir} replaced no source file`);
  const bundleTarget = bundle.bundleOptions.target;
  console.log(`Bundle target: ${[bundleTarget].flat().join(',')}${bundleTarget === DEFAULT_BENCHMARK_TARGET ? '' : ' (not the production target: the result is not valid)'}`);
  // P1-02a: --bench-env dev rebuilds the former bundle (import.meta.env undefined → three's shader
  // checks on); results before P1-02a compare only with it, and the run is invalid.
  const bundleEnv = bundle.bundleOptions.env;
  console.log(`Bundle env: ${bundleEnv}${bundleEnv === DEFAULT_BENCHMARK_ENV ? '' : ' (not the production env: the result is not valid)'}`);
  // 09.10: --bench-names keep rebuilds the former bundle (esbuild keepNames: a __name wrapper on every closure).
  const bundleNames = bundle.bundleOptions.names;
  console.log(`Bundle names: ${bundleNames}${bundleNames === DEFAULT_BENCHMARK_NAMES ? '' : ' (the former keepNames bundle: the result is not valid)'}`);
  const sha = data => createHash('sha256').update(data).digest('hex');
  const sourceHashes = {};
  for (const path of Object.keys(bundle.metafile.inputs).sort()) {
    // A module only the variant has (see bench/build.mjs) is covered by its `variant:` hash below.
    sourceHashes[path] = await readFile(path).then(sha, () => 'variant-only');
  }
  // A variant file replaces its working-tree source in the bundle, so it is what the hash covers.
  // 22.10 ARC-2 S6a: the worker mode's page and render worker, built with the same options and variant.
  const workerBundle = workerBridge ? await buildRenderWorkerBench('bench/build', variantDir, bundle.bundleOptions) : undefined;
  if (workerBundle) {
    for (const path of Object.keys(workerBundle.metafile.inputs).sort()) {
      sourceHashes[path] ??= await readFile(path).then(sha, () => 'variant-only');
    }
    for (const path of workerBundle.variantFiles) if (!bundle.variantFiles.includes(path)) bundle.variantFiles.push(path);
  }
  for (const path of bundle.variantFiles) sourceHashes[`variant:${path}`] = sha(await readFile(path));
  const sourceHash = sha(JSON.stringify(sourceHashes));
  // How the sources were built, beside their hashes but outside sourceHash: two sides of an A/B that
  // differ only in --target or --bench-env keep one sourceHash and differ in `bundle`.
  sourceHashes['bundle-options'] = sha(JSON.stringify(bundle.bundleOptions));
  const configHash = sha(JSON.stringify(config));
  // The asset cache depends on scenes and views, never on which CPUs run the browser.
  const preparationHash = sha(JSON.stringify({ ...config, cpuPolicy: undefined }));
  const git = (...commands) => {
    try { return execFileSync('git', commands, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
    catch { return null; }
  };
  const cacheFile = resolve('bench/cache/index.json');
  const cache = JSON.parse(await readFile(cacheFile, 'utf8').catch(() => '{}'));
  const preparedCache = JSON.parse(await readFile('bench/cache/prepared.json', 'utf8').catch(() => '{}'));
  const pending = new Map();
  const blobTasks = new Map();
  const requested = new Map();
  const requestFailures = [];
  const knownMissingTextureLines = new Set(); // 06.10-P1-00b
  let cacheMisses = 0;
  const gateway = new URL(process.env.BENCH_GATEWAY_URL ?? 'http://127.0.0.1:8090');
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(gateway.hostname)) throw new Error('Benchmark gateway must be loopback');
  const allowed = /^(?:\/dbc\/(?:creature-models|character-appearance|light\/\d+|ground-effects|liquid-types|spell-visuals|spell-visual-kits)|\/terrain\/|\/visual\/|\/texture(?:\?|$)|\/terrain-splat\/|\/terrain-layer\/|\/ground-cover\/|\/liquid\/|\/horizon\/|\/minimap\/\d+\/index\.json|\/environment\/)/; // 22.10 (7.44): minimap index
  // 22.10 (12.14): the requests the scene made, per route (bench/request-ledger.mjs); reset at each open.
  const requestLedger = createRequestLedger();
  async function asset(key) {
    if (pending.has(key)) return pending.get(key);
    const task = (async () => {
      let entry = cache[key];
      if (!entry) {
        cacheMisses++;
        const response = await fetch(new URL(key, gateway), {
          headers: { Origin: 'http://127.0.0.1:5173' }, signal: AbortSignal.timeout(120000) });
        if (!response.ok && response.status !== 404) throw new Error(`Asset ${response.status}: ${key}`);
        const bytes = Buffer.from(await response.arrayBuffer());
        entry = { status: response.status, type: response.headers.get('content-type') ?? 'application/octet-stream',
          sha256: sha(bytes), bytes: bytes.length };
        // Distinct URLs may name the same content. One writer per blob prevents a read racing
        // another URL's truncate/write of the same content-addressed file.
        if (!blobTasks.has(entry.sha256)) {
          blobTasks.set(entry.sha256, writeFile(resolve('bench/cache', entry.sha256), bytes).then(() => bytes));
        }
        await blobTasks.get(entry.sha256);
        cache[key] = entry;
      }
      if (!blobTasks.has(entry.sha256)) blobTasks.set(entry.sha256, readFile(resolve('bench/cache', entry.sha256)));
      const bytes = await blobTasks.get(entry.sha256);
      if (sha(bytes) !== entry.sha256) throw new Error(`Asset cache hash mismatch: ${key}`);
      requested.set(key, entry);
      return { entry, bytes };
    })();
    pending.set(key, task);
    try { return await task; } finally { pending.delete(key); }
  }
  // The page is cross-origin isolated like the dev server (vite.config.mjs), so the crowd pose
  // worker gets its SharedArrayBuffer. --no-isolation measures the page without it (dev only).
  const isolation = !args.includes('--no-isolation');
  // Electron and the dev server allow the JS Self-Profiling API (Document-Policy: js-profiling) for
  // the freeze recording. --js-profiling serves the bench page the same way, to measure its cost.
  const jsProfiling = args.includes('--js-profiling');
  // V8 switches for a diagnostic browser (--js-flags "--allow-natives-syntax"): the run is never valid.
  const jsFlags = value('--js-flags');
  const server = createServer(async (req, res) => {
    try {
      if (isolation) {
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
        res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
      }
      if (jsProfiling) res.setHeader('Document-Policy', 'js-profiling');
      if (req.method !== 'GET') { res.writeHead(405).end(); return; }
      const url = new URL(req.url, 'http://127.0.0.1');
      const key = url.pathname + url.search;
      if (url.pathname === '/') {
        res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><html><head><meta charset="utf-8"><title>Three.js benchmark</title>
          <style>html,body{margin:0;overflow:hidden;background:#213243}canvas{display:block;width:${config.width}px;height:${config.height}px}</style>
          <script>window.__benchRenderers=[];window.__THREE_DEVTOOLS__={dispatchEvent(e){if(e.detail?.isWebGLRenderer)window.__benchRenderers.push(e.detail)}};</script>
          ${mainLoad ? '<script>(()=>{const busy=ms=>{const end=performance.now()+ms;while(performance.now()<end);};const loop=()=>{busy(8);requestAnimationFrame(loop)};requestAnimationFrame(loop);setInterval(()=>busy(150),2000)})();</script>' : ''}
          </head><body><canvas></canvas><script type="module" src="${workerBridge ? '/bench-page.js' : '/harness.js'}"></script></body></html>`);
      } else if (url.pathname === '/config.json') {
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(config));
      } else if (Object.hasOwn(BENCHMARK_SCRIPT_FILES, url.pathname)) {
        res.writeHead(200, { 'content-type': 'text/javascript' }).end(await readFile(resolve('bench/build', BENCHMARK_SCRIPT_FILES[url.pathname])));
      } else if (workerBridge && Object.hasOwn(RENDER_WORKER_SCRIPT_FILES, url.pathname)) { // 22.10 ARC-2 S6a
        res.writeHead(200, { 'content-type': 'text/javascript' }).end(await readFile(resolve('bench/build', RENDER_WORKER_SCRIPT_FILES[url.pathname])));
      } else if (url.pathname === '/favicon.ico') {
        res.writeHead(204).end();
      } else if (/^\/textures\/water\/[A-Za-z]+_N\.jpg$/.test(url.pathname)) {
        // The repo's own ripple normal maps (public/), which the water leaves of a player's settings
        // (--settings) fetch from the page origin, as they do from Vite in the client.
        res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store' })
          .end(await readFile(resolve('public', url.pathname.slice(1))));
      } else if (allowed.test(key)) {
        const { entry, bytes } = await asset(key);
        requestLedger.record(key, bytes.length); // 22.10 (12.14)
        res.writeHead(entry.status, { 'content-type': entry.type, 'cache-control': 'public,max-age=31536000,immutable' }).end(bytes);
      } else {
        requestFailures.push(`Unexpected route: ${key}`);
        res.writeHead(404).end();
      }
    } catch (error) {
      requestFailures.push(error.message);
      if (!res.headersSent) res.writeHead(500);
      res.end('Benchmark asset failed');
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const executableCandidates = [process.env.BENCH_CHROME_PATH,
    process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/google-chrome',
    '/usr/bin/chromium'].filter(Boolean);
  let executablePath;
  if (browserKind === 'electron') {
    const electronPath = resolve('electron/node_modules/electron/dist/electron.exe');
    try { await access(electronPath); executablePath = electronPath; } catch {}
    if (!executablePath) { server.close(); throw new Error('Electron not found; run npm install in electron/'); }
  } else {
    for (const path of executableCandidates) { try { await access(path); executablePath = path; break; } catch {} }
    if (!executablePath) { server.close(); throw new Error('Chrome not found; set BENCH_CHROME_PATH'); }
  }
  // The shell's --uncapped sets the same frame-rate and vsync switches; its main.cjs adds the
  // two backgrounding switches itself.
  const chromeArgs = browserKind === 'electron'
    ? [resolve('electron'), `--cpu-class=${cpuClass}`, `--priority=${electronPriority}`, `--window=${config.width}x${config.height}`, '--inactive', // 25.10 (12.14)
      ...(vsync ? [] : ['--uncapped']), ...(jsFlags ? [`--js-flags=${jsFlags}`] : [])]
    : [...(vsync ? [] : ['--disable-frame-rate-limit', '--disable-gpu-vsync']), '--enable-precise-memory-info',
      '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', ...(jsFlags ? [`--js-flags=${jsFlags}`] : [])];
  let browser;
  const result = { schemaVersion: 1, timestamp: stamp, label: value('--label', smoke ? 'smoke' : trace ? 'trace' : 'measurement'),
    smoke, trace, diagnostic, captureAbba, heapProfileMode, config, configHash, sourceHash, sourceHashes, bundle: bundle.bundleOptions,
    renderBridge, mainLoad, ...(workerBridge ? { pagePace } : {}), // 22.10 ARC-2 S5, S6a
    git: { head: git('rev-parse', 'HEAD'), branch: git('branch', '--show-current'), dirty: Boolean(git('status', '--porcelain')) },
    host: { platform: os.platform(), release: os.release(), cpu: os.cpus()[0]?.model, cores: os.cpus().length,
      memoryBytes: os.totalmem(), node: process.version, cpuPolicy },
    browser: { kind: browserKind, headed: browserKind === 'electron' || headed, vsync, executablePath, args: chromeArgs,
      crossOriginIsolationHeaders: isolation, jsProfilingHeader: jsProfiling },
    scenarios: [], artifacts: `bench/results/${stamp}`, errors: [] };
  const resultPath = resolve('bench/results', `${stamp}.json`);
  async function hostLoad() {
    if (process.platform !== 'win32') return null;
    const ids = [process.pid];
    if (browser) {
      const session = await browser.target().createCDPSession();
      const { processInfo } = await session.send('SystemInfo.getProcessInfo');
      await session.detach();
      ids.push(...processInfo.map(p => p.id));
    }
    return JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass',
      '-File', resolve('bench/host-load.ps1'), '-ExcludeProcessIds', ids.join(',')],
    { encoding: 'utf8', windowsHide: true }));
  }
  /** Starts the desktop shell on the scene and attaches over its DevTools port. */
  async function launchElectron(url) {
    const probe = createServer();
    probe.listen(0, '127.0.0.1');
    await once(probe, 'listening');
    const port = probe.address().port;
    probe.close();
    const child = spawn(executablePath, [...chromeArgs, `--webclient-url=${url}`, `--remote-debugging-port=${port}`],
      { stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', data => process.stdout.write(`[electron] ${data}`));
    child.stderr.on('data', data => process.stderr.write(`[electron] ${data}`));
    // 25.10 (Electron 44): attach only once the window's page target exists. Attached earlier,
    // puppeteer-core 25 never saw the scene page Electron 44 opened afterwards (40 still reported it).
    const sceneOrigin = new URL(url).origin;
    let connected;
    for (let attempt = 0; attempt < 120 && !connected; attempt++) {
      if (child.exitCode !== null) throw new Error(`Electron exited with ${child.exitCode}`);
      try {
        const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        if (!targets.some(target => target.type === 'page' && String(target.url).startsWith(sceneOrigin))) throw new Error('no scene page yet');
        connected = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null, protocolTimeout: 300000 });
      } catch { await new Promise(done => setTimeout(done, 500)); }
    }
    if (!connected) { child.kill(); throw new Error('Electron DevTools endpoint did not answer'); }
    const disconnectAndClose = connected.close.bind(connected);
    connected.close = async () => {
      await disconnectAndClose().catch(() => {});
      if (child.exitCode === null) {
        try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
      }
    };
    return connected;
  }
  async function open(scenario) {
    const sceneUrl = `${origin}/?scenario=${scenario}${diagnostic ? '&diagnostic=1' : ''}${links ? '&links=1' : ''}${budgetProbe ? '&budgetprobe=1' : ''}${renderBridge !== 'direct' ? `&renderbridge=${renderBridge}` : ''}${pagePace === 'raf' ? '&pagepace=raf' : ''}`;
    let page;
    requestLedger.reset(); // 22.10 (12.14)
    if (browserKind === 'electron') {
      browser = await launchElectron(sceneUrl);
      for (let attempt = 0; attempt < 240 && !page; attempt++) { // 25.10 (12.14): 15 s missed a slow start now and then
        page = (await browser.pages()).find(candidate => candidate.url().startsWith(origin));
        if (!page) await new Promise(done => setTimeout(done, 250));
      }
      if (!page) throw new Error('Electron window did not open the scene');
      await page.setViewport({ width: config.width, height: config.height, deviceScaleFactor: config.pixelRatio });
    } else {
      browser = await puppeteer.launch({ executablePath, headless: !headed, args: chromeArgs,
        defaultViewport: { width: config.width, height: config.height, deviceScaleFactor: config.pixelRatio }, protocolTimeout: 300000 });
      page = await browser.newPage();
    }
    result.browser.version = await browser.version();
    page.setDefaultTimeout(config.timeoutSeconds * 1000);
    const pageErrors = [];
    page.on('pageerror', error => { pageErrors.push(error.message); console.error(`Page error: ${error.message}`); });
    page.on('console', message => {
      if (message.type() !== 'error') return;
      // 06.10-P1-00b: Chrome's own line for a texture the corpus lacks (the cache holds its 404); the
      // harness accounts for it (KnownMissingTextures.ts) and the result keeps it in readiness.
      const at = message.location()?.url;
      if (at && /^Failed to load resource: the server responded with a status of 404\b/.test(message.text())) {
        const key = (() => { try { const u = new URL(at); return u.origin === origin && u.pathname === '/texture' ? u.pathname + u.search : null; } catch { return null; } })();
        if (key && cache[key]?.status === 404) { knownMissingTextureLines.add(key); return; }
      }
      pageErrors.push(message.text()); console.error(message.text());
    });
    await page.goto(sceneUrl, { waitUntil: 'load' });
    // The shell has already pinned itself; re-applying its own policy here verifies the mask on
    // every process it owns. With --cpu-class none nothing is touched.
    if (process.platform === 'win32' && cpuClass !== 'none') {
      const session = await browser.target().createCDPSession();
      const { processInfo } = await session.send('SystemInfo.getProcessInfo');
      await session.detach();
      const policyArgs = browserKind === 'electron'
        ? ['-File', resolve('electron/cpu-policy.ps1'), '-Class', cpuClass, '-Priority', electronPriority, '-ProcessName', 'electron']
        : ['-File', resolve('bench/cpu-policy.ps1'), '-Class', cpuClass];
      const applied = JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass',
        ...policyArgs, '-ProcessIds', processInfo.map(p => p.id).join(',')],
      { encoding: 'utf8', windowsHide: true }));
      if (applied.mask !== cpuPolicy.mask || applied.applied.length === 0) throw new Error('CPU policy was not applied');
    }
    await Promise.race([
      page.waitForFunction(() => Boolean(window.__bench)),
      new Promise((_, reject) => page.once('pageerror', reject)),
    ]);
    const prepared = await page.evaluate(() => window.__bench.prepare());
    console.log(`${scenario}: ready, GPU ${prepared.hardware.gpu}`);
    // 22.10 (12.14): how long the scene took to settle the first time, and what it asked the server for until ready.
    prepared.requests = requestLedger.snapshot();
    requestLedger.reset();
    if (prepared.firstSettle) console.log(`${scenario}: first settle at ${prepared.firstSettle.atMs.toFixed(0)} ms after navigation, ${prepared.firstSettle.frames} frames (${prepared.firstSettle.ms.toFixed(0)} ms in settle)`);
    console.log(`${scenario}: preparation ${requestLedgerLine(prepared.requests)}`);
    // 22.10 ARC-2 S6a: the render worker's realm must be isolated too (the pose engine's SharedArrayBuffer).
    if (workerBridge) console.log(`${scenario}: render worker, crossOriginIsolated page ${prepared.hardware.pageCrossOriginIsolated} worker ${prepared.hardware.crossOriginIsolated}`);
    if (/swiftshader|llvmpipe|software rasterizer/i.test(prepared.hardware.gpu)) {
      throw new Error('Software GPU detected; hardware performance target cannot be evaluated');
    }
    return { page, pageErrors, prepared };
  }
  try {
    if (prepareOnly || (!smoke && (preparedCache.configHash !== preparationHash
      || scenarios.some(s => !preparedCache.scenarios?.includes(s))))) {
      console.log('Preparing immutable asset cache before measurement…');
      for (const scenario of scenarios) {
        const { page } = await open(scenario);
        // Key views alone miss assets only visible between them. Walk the exact timed route in
        // this disposable browser as well; no preparation timings are accepted as measurements.
        if (scenario === 'movement') await page.evaluate(() => window.__bench.run());
        for (const fraction of movementFractions(scenario)) await page.evaluate(f => window.__bench.view(f), fraction);
        await browser.close(); browser = undefined;
      }
      await writeFile('bench/cache/prepared.json', JSON.stringify({ configHash: preparationHash, scenarios }));
      console.log(`Asset preparation complete (${Object.keys(cache).length} cached URLs).`);
    }
    if (captureAbba) {
      const scenario = scenarios[0];
      const preflightLoad = await hostLoad();
      if (preflightLoad?.externalCpuCores > 2) {
        result.host.blockedLoad = preflightLoad;
        throw new Error(`External CPU load ${preflightLoad.externalCpuCores.toFixed(2)} cores exceeds 2.0`);
      }
      const { page, pageErrors, prepared } = await open(scenario);
      const runs = [];
      result.captureAbbaResult = { scenario, prepared, runs, pageErrors };
      for (const [index, enabled] of [false, true, true, false].entries()) {
        const before = await hostLoad();
        if (before?.externalCpuCores > 2) {
          result.host.blockedLoad = before;
          throw new Error(`External CPU load before run ${index + 1}: ${before.externalCpuCores.toFixed(2)} cores`);
        }
        await page.evaluate(captureEnabled => window.__bench.setWorldSubmissionCapture(captureEnabled), enabled);
        const missesBefore = cacheMisses;
        const raw = await page.evaluate(() => window.__bench.run());
        const summary = summarize(raw);
        const after = await hostLoad();
        const measurementCacheMisses = cacheMisses - missesBefore;
        runs.push({ order: index + 1, captureEnabled: enabled, raw, summary,
          hostLoad: { before, after }, measurementCacheMisses });
        console.log(`ABBA ${index + 1}/4 capture=${enabled}: ${summary.averageFps.toFixed(2)} FPS; CPU ${summary.cpuMs.mean.toFixed(2)}ms; GPU ${summary.gpuMs.mean?.toFixed(2) ?? 'unavailable'}ms; heap peak ${summary.peakJsHeapBytes ?? 'unavailable'}`);
        if (after?.externalCpuCores > 2) result.errors.push(`ABBA run ${index + 1}: external CPU load exceeds 2.0 cores`);
        if (measurementCacheMisses) result.errors.push(`ABBA run ${index + 1}: ${measurementCacheMisses} uncached assets`);
        if (raw.routeHeightMissing) result.errors.push(`ABBA run ${index + 1}: ${raw.routeHeightMissing} frames without route height`);
        if (raw.readiness.pending || raw.readiness.errors) result.errors.push(`ABBA run ${index + 1}: scene not ready`);
        await writeFile(resultPath, JSON.stringify({ ...result, incomplete: true }, null, 2));
      }
      if (pageErrors.length) result.errors.push(...pageErrors.map(error => `ABBA: ${error}`));
      await browser.close(); browser = undefined;
    } else if (!prepareOnly) {
      const preparationRetries = new Map();
      for (let scenarioIndex = 0; scenarioIndex < scenarios.length; scenarioIndex++) {
        const scenario = scenarios[scenarioIndex];
        console.log(`Starting ${scenario} (${config.durationSeconds}s measured)…`);
        const missesBefore = cacheMisses;
        const preflightLoad = await hostLoad();
        if (preflightLoad?.externalCpuCores > 2 && !diagnostic && !allowLoad) {
          result.host.blockedLoad = preflightLoad;
          throw new Error(`External CPU load ${preflightLoad.externalCpuCores.toFixed(2)} cores exceeds 2.0; benchmark conditions are not comparable`);
        }
        const { page, pageErrors, prepared } = await open(scenario);
        const loadBefore = await hostLoad();
        if (loadBefore?.externalCpuCores > 2 && !diagnostic && !allowLoad) {
          result.host.blockedLoad = loadBefore;
          throw new Error(`External CPU load ${loadBefore.externalCpuCores.toFixed(2)} cores exceeds 2.0; benchmark conditions are not comparable`);
        }
        const client = await page.createCDPSession();
        if (trace) await page.evaluate(() => {
          window.__benchProgramEvents = [];
          const renderer = window.__benchRenderers.at(-1);
          const seen = new Set(renderer.info.programs.map(p => p.id));
          window.__benchProgramEvents.push({ atMs: performance.now(), method: 'prepared',
            parallelShaderCompile: renderer.extensions.has('KHR_parallel_shader_compile'),
            checkShaderErrors: renderer.debug.checkShaderErrors,
            programs: renderer.info.programs.map(p => ({ id: p.id, type: p.type, cacheKey: p.cacheKey })) });
          // The first draw of every program created during the measurement: how long that draw
          // took (a program still linking makes it wait for the driver) and what drew it.
          window.__benchProgramFirstUse = [];
          window.__benchCompileCalls = [];
          // Free-form diagnostic records a --variant may push while traced (never read otherwise).
          window.__benchDebug = [];
          const firstUse = new Set(seen);
          const renderBufferDirect = renderer.renderBufferDirect;
          renderer.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
            const start = performance.now();
            const result = renderBufferDirect.call(this, camera, scene, geometry, material, object, group);
            const program = renderer.properties.get(material)?.currentProgram;
            if (program && !firstUse.has(program.id)) {
              firstUse.add(program.id);
              const chain = [];
              for (let node = object; node && chain.length < 6; node = node.parent) chain.push(node.name || node.type);
              window.__benchProgramFirstUse.push({ atMs: start, id: program.id, drawMs: performance.now() - start,
                material: material.type, materialName: material.name, object: chain.join(' < '),
                shadow: scene === null || material.isMeshDepthMaterial === true || material.isMeshDistanceMaterial === true });
            }
            return result;
          };
          for (const method of ['compile', 'render']) {
            const original = renderer[method].bind(renderer);
            renderer[method] = (...args) => {
              const target = renderer.getRenderTarget();
              const began = performance.now();
              const result = original(...args);
              // Every warm-pass compile call: when, how many materials it prepared, how long it took.
              if (method === 'compile') window.__benchCompileCalls.push([began, result?.size ?? -1, performance.now() - began]);
              const programs = renderer.info.programs.filter(p => !seen.has(p.id));
              for (const p of programs) seen.add(p.id);
              if (programs.length) window.__benchProgramEvents.push({ atMs: performance.now(), method,
                target: target ? { colorSpace: target.texture.colorSpace, type: target.texture.type } : null,
                outputColorSpace: renderer.outputColorSpace, toneMapping: renderer.toneMapping,
                programs: programs.map(p => ({ id: p.id, type: p.type, cacheKey: p.cacheKey })) });
              return result;
            };
          }
        });
        if (trace) await page.tracing.start({ path: join(out, `${scenario}.trace.json`), screenshots: false,
          categories: ['devtools.timeline', 'v8', 'blink.user_timing', 'gpu', 'disabled-by-default-devtools.timeline',
            'disabled-by-default-v8.gc', 'disabled-by-default-devtools.timeline.frame', 'disabled-by-default-devtools.timeline.stack'] });
        if (trace) { await client.send('Profiler.enable'); await client.send('Profiler.setSamplingInterval', { interval: 1000 }); await client.send('Profiler.start'); }
        if (heapProfile) {
          await client.send('HeapProfiler.enable');
          await client.send('HeapProfiler.startSampling', heapProfileSamplingOptions(heapProfileMode));
        }
        const missesAtMeasurement = cacheMisses;
        const raw = await page.evaluate(() => window.__bench.run());
        if (heapProfile) {
          const sampled = await client.send('HeapProfiler.stopSampling');
          await writeFile(join(out, heapProfileFileName(scenario, heapProfileMode)), JSON.stringify(sampled.profile));
        }
        if (trace) raw.programEvents = await page.evaluate(() => window.__benchProgramEvents);
        if (trace) raw.programFirstUse = await page.evaluate(() => window.__benchProgramFirstUse);
        if (trace) raw.compileCalls = await page.evaluate(() => window.__benchCompileCalls);
        if (trace) raw.debug = await page.evaluate(() => window.__benchDebug);
        // performance.now() of the measurement start mark: aligns atMs above with frames[].rafAtMs.
        if (trace) raw.benchStartMs = await page.evaluate(() => performance.getEntriesByName('bench-start').at(-1)?.startTime ?? null);
        // 21.10 (12.18): the same mark on the wall clock, so outside samplers (nvidia-smi, the GPU engine
        // counters) can be cut to the measured seconds; the window is `config.durationSeconds` long.
        raw.benchStartEpochMs = await page.evaluate(() => {
          const mark = performance.getEntriesByName('bench-start').at(-1);
          return mark ? performance.timeOrigin + mark.startTime : null;
        });
        if (diagnostic) raw.sceneStats = await page.evaluate(() => window.__bench.sceneStats());
        if (trace) {
          const profile = await client.send('Profiler.stop');
          await writeFile(join(out, `${scenario}.cpuprofile`), JSON.stringify(profile.profile));
          await page.tracing.stop();
        }
        raw.hostLoad = { preflight: preflightLoad, before: loadBefore, after: await hostLoad() };
        if (raw.hostLoad.after?.externalCpuCores > 2) result.errors.push(`${scenario}: external CPU load after measurement exceeds 2.0 cores`);
        const measurementMisses = cacheMisses - missesAtMeasurement;
        // Asset demand can vary at frustum edges between preparation frames. These passes only
        // finish populating the immutable cache; never select or discard runs based on FPS.
        if (measurementMisses && !smoke && !trace && (preparationRetries.get(scenario) ?? 0) < 3) {
          preparationRetries.set(scenario, (preparationRetries.get(scenario) ?? 0) + 1);
          console.log(`${scenario}: preparing ${measurementMisses} newly discovered assets; discarding this preparation pass.`);
          await browser.close(); browser = undefined;
          scenarioIndex--;
          continue;
        }
        const summary = summarize(raw);
        const screenshots = [];
        // Timed admission depends on which boundary frames RAF reaches. Recreate world crowd
        // views so their pixels compare fixed preparation, not different streaming histories.
        let screenshotPage = page;
        let screenshotErrors = [];
        // 25.10 (perf): --no-shots skips the fresh scene and its stills (series of timing runs only).
        const noShots = args.includes('--no-shots');
        if (!noShots && (scenario.startsWith('world-crowd-') || isCityScenario(scenario))) {
          await browser.close(); browser = undefined;
          const fresh = await open(scenario);
          screenshotPage = fresh.page; screenshotErrors = fresh.pageErrors;
        }
        for (const fraction of noShots ? [] : movementFractions(scenario)) {
          const view = await screenshotPage.evaluate(f => window.__bench.view(f), fraction);
          const name = `${scenario}-${fraction}.png`;
          await writeFile(join(out, name), Buffer.from(view.png.split(',')[1], 'base64'));
          screenshots.push(name);
        }
        pageErrors.push(...screenshotErrors);
        raw.runRequests = requestLedger.snapshot(); // 22.10 (12.14)
        console.log(`${scenario}: measurement ${requestLedgerLine(raw.runRequests)}`);
        const scenarioResult = { ...raw, summary, wmoRange: wmoRangeSummary(raw), shadowCascadeSummary: shadowCascadeSummary(raw), worldMaterials: worldMaterialsSummary(raw), prepared, screenshots, pageErrors,
          screenshotPolicy: scenario.startsWith('world-crowd-') || isCityScenario(scenario) ? 'fresh-prepared-scene-v1' : 'after-measurement-v1',
          cacheMisses: cacheMisses - missesBefore, measurementCacheMisses: measurementMisses };
        result.scenarios.push(scenarioResult);
        await writeFile(resultPath, JSON.stringify({ ...result, incomplete: true }, null, 2));
        console.log(`${scenario}: ${summary.averageFps.toFixed(2)} FPS; 1% ${summary.onePercentLowFps.toFixed(2)}; p99 ${summary.p99FrameMs.toFixed(2)}ms; >30ms ${summary.framesOver30Ms}; CPU ${summary.cpuMs.mean.toFixed(2)}ms; GPU ${summary.gpuMs.mean?.toFixed(2) ?? 'unavailable'}ms`);
        // P2-02b: renders and CPU of each shadow cascade over the measured frames, and why the cached one re-rendered.
        if (scenarioResult.shadowCascadeSummary) console.log(`${scenario}: shadow cascades ${scenarioResult.shadowCascadeSummary.cascades.map((c, i) => `#${i} ${c.renders} renders (${c.rendersPerMinute?.toFixed(0)}/min) ${c.cpuMsPerRender?.toFixed(3) ?? '-'} ms/render`).join(' · ')}; far reasons ${JSON.stringify(scenarioResult.shadowCascadeSummary.farReasons)}`);
        // 22.10 ARC-2 S5: the loopback crossing's cost per frame.
        if (raw.renderWorker) console.log(`${scenario}: render worker drew ${raw.renderWorker.workerFrames} frames; the page posted ${raw.renderWorker.pagePosts} worlds (${raw.renderWorker.pagePace}-paced) over ${raw.renderWorker.pageFrames} page frames, ${raw.renderWorker.pageIntervalsMs.filter(ms => ms > 100).length} of them > 100 ms${mainLoad ? ' (page under --load)' : ''}`); // 22.10 ARC-2 S6a
        // 22.10 ARC-2 S7: what the worker drew of the page's input.
        const smoothing = raw.renderWorker?.inputSmoothing;
        if (smoothing) console.log(`${scenario}: worker frames drew input fresh ${smoothing.fresh}, advanced only (splines, no velocity) ${smoothing.interpolated}, extrapolated ${smoothing.extrapolated}, held at the cap ${smoothing.held}; input age p50 ${smoothing.inputAgeMs.p50?.toFixed(1)} p99 ${smoothing.inputAgeMs.p99?.toFixed(1)} max ${smoothing.inputAgeMs.max?.toFixed(1)} ms`);
        if (summary.renderBridge) console.log(`${scenario}: renderbridge encode ${summary.renderBridge.encodeMs.mean?.toFixed(3)} + clone ${summary.renderBridge.cloneMs.mean?.toFixed(3)} + decode ${summary.renderBridge.decodeMs.mean?.toFixed(3)} = ${summary.renderBridge.totalMs.mean?.toFixed(3)} ms (p99 ${summary.renderBridge.totalMs.p99?.toFixed(3)}); ${summary.renderBridge.bytes.mean?.toFixed(0)} B/frame (world ${summary.renderBridge.frameBytes.mean?.toFixed(0)}, max ${summary.renderBridge.bytes.max})`);
        if (scenarioResult.wmoRange) console.log(`${scenario}: wmoRange ${scenarioResult.wmoRange.recomputes}/${scenarioResult.wmoRange.selects} recomputes/selects; ${scenarioResult.wmoRange.recomputesPerFrame.toFixed(3)} recomputes/frame`);
        // 12.12 (12.29): building materials built and removed inside the measured window; a removal while standing in one place says a cache limit is smaller than the place.
        if (scenarioResult.worldMaterials) console.log(`${scenario}: building materials ${scenarioResult.worldMaterials.created} built, ${scenarioResult.worldMaterials.evicted} removed in the window`);
        await browser.close(); browser = undefined;
        if (pageErrors.length) result.errors.push(...pageErrors.map(error => `${scenario}: ${error}`));
        if (measurementMisses) result.errors.push(`${scenario}: ${measurementMisses} uncached assets during measurement; run npm run bench -- --prepare, then repeat`);
        if (raw.routeHeightMissing) result.errors.push(`${scenario}: ${raw.routeHeightMissing} frames without route height`);
      }
    }
    const baselinePath = value('--baseline');
    if (baselinePath) {
      const baseline = JSON.parse(await readFile(baselinePath, 'utf8'));
      if (baseline.configHash !== configHash) throw new Error('Baseline configuration mismatch');
      const baselineDir = resolve(baseline.artifacts);
      result.comparison = { baseline: baselinePath, screenshots: [], metrics: [] };
      for (const current of result.scenarios) {
        const before = baseline.scenarios.find(s => s.scenario === current.scenario);
        if (!before) throw new Error(`Baseline missing ${current.scenario}`);
        if ((before.screenshotPolicy ?? 'after-measurement-v1') !== current.screenshotPolicy) {
          throw new Error(`Screenshot policy changed for ${current.scenario}; capture a matching baseline`);
        }
        result.comparison.metrics.push({ scenario: current.scenario,
          fpsChangePercent: 100 * (current.summary.averageFps / before.summary.averageFps - 1),
          p99ChangePercent: 100 * (current.summary.p99FrameMs / before.summary.p99FrameMs - 1),
          longFramesBefore: before.summary.framesOver30Ms, longFramesAfter: current.summary.framesOver30Ms });
        for (const name of current.screenshots) {
          const a = PNG.sync.read(await readFile(join(baselineDir, name)));
          const b = PNG.sync.read(await readFile(join(out, name)));
          if (a.width !== b.width || a.height !== b.height) throw new Error('Screenshot size mismatch');
          let changedPixels = 0, sumDelta = 0, maxDelta = 0;
          for (let i = 0; i < a.data.length; i += 4) {
            let changed = false;
            for (let c = 0; c < 3; c++) {
              const delta = Math.abs(a.data[i + c] - b.data[i + c]);
              sumDelta += delta; maxDelta = Math.max(maxDelta, delta); changed ||= delta !== 0;
            }
            if (changed) changedPixels++;
          }
          result.comparison.screenshots.push({ name, changedPixels, maxDelta,
            meanChannelDelta: sumDelta / (a.width * a.height * 3) });
        }
      }
    }
  } catch (error) {
    result.errors.push(error.stack ?? String(error));
    console.error(error.stack ?? error);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.close(); server.closeAllConnections();
    await Promise.allSettled([...pending.values()]);
    await writeFile(cacheFile, JSON.stringify(cache, null, 2));
    result.assetManifest = Object.fromEntries([...requested.entries()].sort(([a], [b]) => a.localeCompare(b)));
    result.assetHash = sha(JSON.stringify(result.assetManifest));
    result.errors.push(...requestFailures);
    result.knownMissingTextures = [...knownMissingTextureLines].sort(); // 06.10-P1-00b
    result.allowLoad = allowLoad;
    result.variant = variantDir ? { dir: variantDir, files: bundle.variantFiles } : null;
    // A player-style run (no pinning, a visible window or the desktop shell) answers a different
    // question than the strict P-core headless baseline, so it never replaces one.
    result.budgetProbeRun = budgetProbe; // P2-09a: each scenario carries its `budgetProbe` report
    result.valid = result.errors.length === 0 && !smoke && !prepareOnly && !diagnostic && !allowLoad && !mainLoad && !variantDir && !budgetProbe
      && browserKind === 'chrome' && !headed && !vsync && cpuClass !== 'none' && isolation && !jsProfiling && !jsFlags
      && bundleTarget === DEFAULT_BENCHMARK_TARGET && bundleEnv === DEFAULT_BENCHMARK_ENV
      && bundleNames === DEFAULT_BENCHMARK_NAMES;
    result.comparable = result.valid && !trace && !captureAbba && !heapProfile;
    await writeFile(resultPath, JSON.stringify(result, null, 2));
    console.log(`Result: ${resultPath}`);
    if (result.errors.length) { console.error(result.errors.slice(0, 8).join('\n')); process.exitCode = 1; }
  }
}

/** The Stormwind square (bench/city.json): built before timing, or arriving during it. */
function isCityScenario(scenario) {
  return scenario === 'city' || scenario === 'city-arrival';
}

function movementFractions(scenario) {
  return scenario === 'movement' ? [0, .5, 1] : scenario.startsWith('world-crowd-') || isCityScenario(scenario) ? [0, .5] : [0, 1];
}
