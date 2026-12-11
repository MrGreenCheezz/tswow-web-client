// 11.12 (12.27): a bench city file with a server's real spawns in place of the grid crowd — every creature and game
// object the server shows around the point, each at its own place.
//
//   node bench/real-city.mjs <world dump .sql> [--base bench/dalaran.json] [--out bench/local/dalaran-real.json]
//                            [--radius 100] [--height 60] [--events 2,12]
//
// The dump is a world database as TrinityCore ships it (TDB_full_world_335.*.sql): it is read as a stream, nothing is
// written to any database. The point is the base city file's; the radius is the server's visibility distance. The
// local gateway (BENCH_GATEWAY_URL, 127.0.0.1:8090) is asked which creature and game object displays it knows; a spawn
// whose display it does not know is left out and counted. The file written holds the dump's rows and stays out of git.
//
// Kept: spawnMask & 1, phaseMask & 1, within `radius` yards in space (WorldObject::CanSeeOrDetect, is3D) and `height`
// yards of the point's z, not a trigger creature (flags_extra & 0x80), not bound to a game event unless `--events`
// lists it (a holiday's spawns), or bound by a negative id (present while the event is off) to an event not listed.
// Not handled: pools (one member of a pool at a time), conditions, spawns made by scripts at run time, waypoints (the
// creatures stand), auras.
import { createReadStream, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

const WANTED = new Set(['creature', 'creature_template', 'creature_addon', 'creature_template_addon', 'creature_equip_template',
  'gameobject', 'gameobject_template', 'gameobject_addon', 'game_event_creature', 'game_event_gameobject', 'game_event']);
const CREATURE_FLAG_EXTRA_TRIGGER = 0x80;

/** Calls `row(values)` for every tuple of an extended INSERT's VALUES list that starts at `from`. */
export function insertTuples(line, from, row) {
  let i = from;
  const n = line.length;
  while (i < n) {
    while (i < n && line[i] !== '(') { if (line[i] === ';') return; i++; }
    if (i >= n) return;
    i++;
    const values = [];
    for (;;) {
      if (line[i] === "'") {
        let text = '';
        i++;
        for (;;) {
          const c = line[i];
          if (c === undefined) throw new Error('A quoted value runs past the end of the line');
          if (c === '\\') { text += line[i + 1]; i += 2; }
          else if (c === "'") { if (line[i + 1] === "'") { text += "'"; i += 2; } else { i++; break; } }
          else { text += c; i++; }
        }
        values.push(text);
      } else {
        let j = i;
        while (j < n && line[j] !== ',' && line[j] !== ')') j++;
        const token = line.slice(i, j);
        values.push(token === 'NULL' ? null : Number(token));
        i = j;
      }
      if (line[i] === ',') { i++; continue; }
      if (line[i] === ')') { i++; break; }
      throw new Error(`Unexpected ${JSON.stringify(line[i])} at ${i}`);
    }
    row(values);
  }
}

/**
 * The spawns a server shows around a point, from the lines of a world database dump.
 * `options`: map, x, y, z, radius, height, events (the game events taken as running).
 */
export async function readSpawns(lines, options) {
  const { map, x, y, z, radius, height } = options;
  const events = new Set(options.events ?? []);
  const near = (px, py, pz) => (px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2 <= radius * radius && Math.abs(pz - z) <= height;
  const columns = new Map();
  const record = (table, values) => Object.fromEntries(columns.get(table).map((name, i) => [name, values[i]]));
  const creatures = [], gameObjects = [];
  const creatureTemplates = new Map(), gameObjectTemplates = new Map();
  const creatureAddons = new Map(), templateAddons = new Map(), equipment = new Map(), gameObjectAddons = new Map();
  const eventCreatures = new Map(), eventGameObjects = new Map(), eventNames = new Map();

  let defining = null;
  for await (const line of lines) {
    if (defining) {
      const column = line.match(/^\s+`([^`]+)`/);
      if (column) columns.get(defining).push(column[1]);
      else if (/^\)/.test(line)) defining = null;
      continue;
    }
    if (line.startsWith('CREATE TABLE `')) {
      const table = line.slice(14, line.indexOf('`', 14));
      if (WANTED.has(table)) { defining = table; columns.set(table, []); }
      continue;
    }
    if (!line.startsWith('INSERT INTO `')) continue;
    const table = line.slice(13, line.indexOf('`', 13));
    if (!WANTED.has(table)) continue;
    const names = columns.get(table);
    if (!names) throw new Error(`${table}: rows before the table's definition`);
    const at = (name) => { const i = names.indexOf(name); if (i < 0) throw new Error(`${table} has no column ${name}`); return i; };
    const from = line.indexOf(' VALUES ') + 8;
    if (table === 'creature' || table === 'gameobject') {
      const m = at('map'), px = at('position_x'), py = at('position_y'), pz = at('position_z');
      const list = table === 'creature' ? creatures : gameObjects;
      insertTuples(line, from, (v) => { if (v[m] === map && near(v[px], v[py], v[pz])) list.push(record(table, v)); });
    } else if (table === 'creature_template') insertTuples(line, from, (v) => creatureTemplates.set(v[0], v));
    else if (table === 'gameobject_template') insertTuples(line, from, (v) => gameObjectTemplates.set(v[0], v));
    else if (table === 'creature_addon') insertTuples(line, from, (v) => creatureAddons.set(v[0], v));
    else if (table === 'creature_template_addon') insertTuples(line, from, (v) => templateAddons.set(v[0], v));
    else if (table === 'gameobject_addon') insertTuples(line, from, (v) => gameObjectAddons.set(v[0], v));
    else if (table === 'creature_equip_template') {
      const c = at('CreatureID'), id = at('ID');
      insertTuples(line, from, (v) => equipment.set(`${v[c]}:${v[id]}`, record(table, v)));
    } else if (table === 'game_event') {
      const e = at('eventEntry'), d = at('description');
      insertTuples(line, from, (v) => eventNames.set(v[e], v[d]));
    } else {
      const e = at('eventEntry'), g = at('guid');
      const target = table === 'game_event_creature' ? eventCreatures : eventGameObjects;
      insertTuples(line, from, (v) => target.set(v[g], v[e]));
    }
  }

  const skipped = { phase: 0, spawnMask: 0, event: 0, noTemplate: 0, trigger: 0, noDisplay: 0 };
  const skippedEvents = new Map();
  const present = (row, bound) => {
    if (!(row.spawnMask & 1)) { skipped.spawnMask++; return false; }
    if (!(row.phaseMask & 1)) { skipped.phase++; return false; }
    const event = bound.get(row.guid);
    if (event !== undefined && (event > 0 ? !events.has(event) : events.has(-event))) {
      skipped.event++;
      skippedEvents.set(event, (skippedEvents.get(event) ?? 0) + 1);
      return false;
    }
    return true;
  };
  const outCreatures = [];
  for (const row of creatures) {
    if (!present(row, eventCreatures)) continue;
    const values = creatureTemplates.get(row.id);
    if (!values) { skipped.noTemplate++; continue; }
    const template = record('creature_template', values);
    if (template.flags_extra & CREATURE_FLAG_EXTRA_TRIGGER) { skipped.trigger++; continue; }
    const models = [template.modelid1, template.modelid2, template.modelid3, template.modelid4].filter((id) => id > 0);
    // The server draws one of the template's models at random; here the spawn's guid picks, so a file repeats.
    const display = row.modelid > 0 ? row.modelid : models.length ? models[row.guid % models.length] : 0;
    if (!display) { skipped.noDisplay++; continue; }
    const addonValues = creatureAddons.get(row.guid);
    const addon = addonValues ? record('creature_addon', addonValues)
      : templateAddons.has(row.id) ? record('creature_template_addon', templateAddons.get(row.id)) : undefined;
    const equip = row.equipment_id > 0 ? equipment.get(`${row.id}:${row.equipment_id}`) : undefined;
    outCreatures.push({ guid: row.guid, entry: row.id, name: template.name, display,
      x: row.position_x, y: row.position_y, z: row.position_z, o: row.orientation,
      scale: template.scale, level: template.maxlevel, faction: template.faction,
      npcFlags: row.npcflag || template.npcflag, unitFlags: row.unit_flags || template.unit_flags,
      ...(addon?.mount ? { mount: addon.mount } : {}),
      ...(addon ? { standState: addon.StandState ?? (addon.bytes1 ?? 0) & 0xff, emote: addon.emote ?? 0 } : {}),
      ...(equip ? { items: [equip.ItemID1, equip.ItemID2, equip.ItemID3] } : {}) });
  }
  const outGameObjects = [];
  for (const row of gameObjects) {
    if (!present(row, eventGameObjects)) continue;
    const values = gameObjectTemplates.get(row.id);
    if (!values) { skipped.noTemplate++; continue; }
    const template = record('gameobject_template', values);
    const addonValues = gameObjectAddons.get(row.guid);
    const addon = addonValues ? record('gameobject_addon', addonValues) : undefined;
    outGameObjects.push({ guid: row.guid, entry: row.id, name: template.name, type: template.type, display: template.displayId,
      x: row.position_x, y: row.position_y, z: row.position_z, o: row.orientation,
      rotation: [row.rotation0, row.rotation1, row.rotation2, row.rotation3], scale: template.size,
      state: row.state, animProgress: row.animprogress,
      ...(addon ? { parentRotation: [addon.parent_rotation0, addon.parent_rotation1, addon.parent_rotation2, addon.parent_rotation3] } : {}) });
  }
  const distance = (spawn) => Math.hypot(spawn.x - x, spawn.y - y);
  outCreatures.sort((a, b) => distance(a) - distance(b));
  outGameObjects.sort((a, b) => distance(a) - distance(b));
  return { creatures: outCreatures, gameObjects: outGameObjects, skipped,
    skippedEvents: [...skippedEvents].sort((a, b) => b[1] - a[1]).map(([event, count]) => ({ event, count, name: eventNames.get(Math.abs(event)) ?? '' })) };
}

async function main() {
  const args = process.argv.slice(2);
  const dump = args[0];
  const option = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : args[i + 1]; };
  if (!dump || dump.startsWith('--')) {
    console.error('Usage: node bench/real-city.mjs <world dump .sql> [--base bench/dalaran.json] [--out <file>] [--radius 100] [--height 60] [--events 2,12]');
    process.exit(2);
  }
  const basePath = option('--base', 'bench/dalaran.json');
  const base = JSON.parse(readFileSync(basePath, 'utf8'));
  const out = option('--out', `bench/local/${basename(basePath, '.json')}-real.json`);
  const radius = Number(option('--radius', 100)), height = Number(option('--height', 60));
  const events = String(option('--events', '')).split(',').filter(Boolean).map(Number);
  const gateway = process.env.BENCH_GATEWAY_URL ?? 'http://127.0.0.1:8090';
  const version = Number(readFileSync(resolve(import.meta.dirname, '../src/browser/models/CharacterAtlas.ts'), 'utf8').match(/CREATURE_MODEL_VERSION = (\d+)/)[1]);
  const ask = async (path) => {
    const response = await fetch(new URL(path, gateway), { headers: { Origin: 'http://127.0.0.1:5173' }, signal: AbortSignal.timeout(120000) });
    if (!response.ok) throw new Error(`${response.status} ${path}`);
    return response.json();
  };
  const batches = (ids, size) => Array.from({ length: Math.ceil(ids.length / size) }, (_, i) => ids.slice(i * size, (i + 1) * size));

  const lines = createInterface({ input: createReadStream(dump, { encoding: 'utf8', highWaterMark: 1 << 22 }), crlfDelay: Infinity });
  const spawns = await readSpawns(lines, { map: base.map, x: base.x, y: base.y, z: base.z, radius, height, events });

  const creatureRows = new Map();
  for (const batch of batches([...new Set(spawns.creatures.map((c) => c.display))], 80)) {
    for (const row of await ask(`/dbc/creature-models?v=${version}&ids=${batch.join(',')}`)) creatureRows.set(row.id, row);
  }
  const objectRows = new Map();
  for (const batch of batches([...new Set(spawns.gameObjects.map((g) => g.display).filter((id) => id > 0))], 150)) {
    for (const row of await ask(`/dbc/gameobjects?ids=${batch.join(',')}`)) objectRows.set(row.id, row);
  }
  const creatures = spawns.creatures.filter((c) => creatureRows.has(c.display));
  const gameObjects = spawns.gameObjects.filter((g) => objectRows.has(g.display));

  const city = { ...base, population: 1, walkers: 0, displays: [...new Set(creatures.map((c) => c.display))],
    spawns: { source: basename(dump), radius, events, creatures, gameObjects },
    gameObjectDisplays: [...objectRows.values()].map((row) => ({ id: row.id, model: row.model })) };
  // The grid crowd's casters are gone with the crowd.
  delete city.casts;
  delete city.mounts;
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(city));

  const models = new Set(creatures.map((c) => creatureRows.get(c.display).model));
  console.log(`${out}: ${creatures.length} creatures (${city.displays.length} displays, ${models.size} models, `
    + `${creatures.filter((c) => c.items).length} armed, ${creatures.filter((c) => c.mount).length} mounted), `
    + `${gameObjects.length} game objects (${objectRows.size} displays)`);
  console.log(`left out: ${spawns.creatures.length - creatures.length} creatures and ${spawns.gameObjects.length - gameObjects.length} game objects `
    + `with a display the gateway does not know; in the dump ${JSON.stringify(spawns.skipped)}`);
  if (spawns.skippedEvents.length) {
    console.log(`left out with their event: ${spawns.skippedEvents.map(({ event, count, name }) => `${count}x ${event} ${name}`).join(' | ')}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
