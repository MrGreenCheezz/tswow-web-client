# benilla as a reference for the work plan

Compiled on 02.10.2026. [benilla](https://github.com/samwhosung/benilla) is a WoW **1.12.1 (build 5875)** client in Rust and Bevy, written from scratch. The license is MIT OR Apache-2.0. The authors state that it contains no code of the original client.

The local copy is in `CPPClientExample/benilla`: a shallow clone, commit `9821765`, the directory is in `.gitignore`. Nothing was built or run. The paths below are given from `CPPClientExample/benilla/crates/`, the line numbers are at this commit.

## How to use it

- **Our reference is the same as before: Wow.exe 12340 and TrinityCore.** benilla shows where to look for a mechanism and how it may be built. Every decision is verified against 3.3.5a, as the [plan](WORK_PLAN.md) requires.
- **We carry over algorithms and rules, not the parsing of formats and the protocol.** What differs between 1.12 and 3.3.5a:
  - **Movement flags:**
    - `ONTRANSPORT`: `0x02000000` in 1.12 and `0x200` in 3.3.5;
    - `FALLING`: `0x2000` and `0x1000`;
    - the spline flags are different too.
  - **The transport tail in a movement packet:** 3.3.5 added `u32 time` and `i8 seat`, and with the interpolated flag also `time2`.
  - **M2:** 1.12 has format v256 with ranged tracks, WotLK has v264 with separate `.skin` and `.anim` files and arrays of times per sequence.
  - **Liquids:** `MCLQ` in 1.12, `MH2O` in 3.3.5.
  - **DBC:** the column layout differs. Some tables appeared only in WotLK: SpellMissile, TransportRotation, VehicleSeat.
  - **HitInfo:** a crit is `0x80` in 1.12 and `0x200` in 3.3.5.
  - The addresses in benilla's comments refer to Wow.exe 1.12.
- **Carrying over means rewriting from Rust to TypeScript.** We do not copy code. If an algorithm is carried over close to the original, we add a line about the source to `NOTICE.md` (MIT/Apache require the notice to be kept).

## Summary by usefulness

| Item | Usefulness | What it gives |
|---|---|---|
| **11.01** Transport | **high** | The timetable of ships and zeppelins, elevators, the deck, passengers, the camera, changing continents |
| 11.02 Vehicles | low | 1.12 has no vehicles; only the separation "player / camera / controlled object" is useful |
| **5.02/5.03** Splines | **high** | The answer to question A4.4: Catmull-Rom only by the mask, the first point comes from the packet |
| **5.04** Other players | **high** | A packet queue replayed by the sender's timestamps instead of a 2 s extrapolation |
| **5.06/5.10** Swimming | **high** | The threshold and the float line at 0.75 of the model's height, hysteresis 1/36: check against our 0.714·h |
| **5.07** Thresholds | **high** | The 50° slope matches; the step budget formula is a hypothesis for the open question |
| **5.14** Camera | **high** | Four stock camera mechanisms (our step D, not done) |
| 5.13, 5.18 | medium | The physics step in closed form; following |
| **6.03/6.04/6.06/6.07** Animations | **high** | The table for choosing animations of defense, strikes, stances, falling |
| **6.13/6.14** Beams, shake, glow | **high** | The formulas of chain beams and shake; the ItemVisuals chain |
| 6.15/6.17 Particles, M2 light | medium to high | The math of particles and ribbons; M2 light in an interior by MOCV and MOLR |
| 6.02, 6.05, 6.08, 6.12, 6.16, 6.21 | medium | The logic carries over, the fields and layouts are different |
| **7.01/7.03** WMO portals | **high** | A flood through portals with screen rectangles; without the 60-yard leash |
| **7.02, 7.04, 7.06/7.07, 7.14, 7.15** | **high** | Doodad set 0, Light blending, terrain lighting and MCSH, WMO minimaps, the "death" slot |
| 7.09/7.10, 7.12 | medium to high | The formulas of water and of color by depth; MFOG |
| 7.05, 7.08, 7.11, 7.13 | medium | Doodad fading by radius, WDL, SIDN, WMOAreaTable |

There are no counterparts for items 5.05, 5.08, 5.09 (1.12 has no flying), 5.11, 5.15–5.17, 5.19–5.26, 5.28–5.31, 6.01, 6.09–6.11, 6.18, 6.19, 7.17–7.23.

## Stage 11

### 11.01 Transport

**Files:**
- `benilla-app/src/transport.rs`:
  - `TransportAnchor` :78
  - `cycle_ms` :144
  - `reseek_to_map` :152
  - `tick_transports` :361
  - `write_deck_pose` :405
  - map change :442, :505
  - `compose_riders` :567
  - `ground_deck_riders` :614
  - `stamp_ride_frames` :656
  - a test on the real path 241 :710
- `benilla-formats/src/transports/mod.rs`: `TransportTimetable::build` :398, `sample` :654, Catmull-Rom :138-180.
- `benilla-formats/src/transport_period.rs`: `arc_time_ms` :91, `client_period_ms` :162.
- `benilla-formats/src/elevators.rs`: `elevator_sample` :101.
- `benilla-app/src/player/ride.rs`: `carry` :10, `update_attachment` :40.
- `benilla-app/src/player/movement_net.rs`: :269-273, `wire_transport` :348.
- `benilla-app/src/player/wire_in.rs`: :152-172, :384, :434-440.
- `benilla-world/src/ride_frame.rs`.

**Mechanism:**
- **The client computes the transport's position.** The server does not send it. The `u32` with `UPDATE_FLAG_TRANSPORT` is an anchor of progress along the path in ms. Every frame the path is sampled at the point `(anchor + elapsed) % period`.
- **Ships and zeppelins (type 15):** the timetable is built from `TaxiPathNode.dbc` and from `(taxiPathId, moveSpeed, accelRate)` of the GO template; the segments are Catmull-Rom.
  - A segment breaks at a map change or after a node with `Flags & 1`.
  - The period is computed as in the client. Each run between stops is solved with constant acceleration and rounded to ms separately, then the stops' `Delay × 1000` are added to the sum.
  - Precision is mandatory: an error in the period is multiplied by the number of cycles since the server started. benilla matches nine captured periods bit for bit.
- **Elevators (type 11):** the key frames of `TransportAnimation.dbc`. The position: `spawn + R(GAMEOBJECT_ROTATION)·lerp(frames)`.
- **The deck** is a kinematic collider. Its pose is written before the player's ground probes in the same frame, otherwise the player sees the deck of the previous frame.
- **Boarding without an opcode.** The player attaches when the support under them is a transport's collider, and detaches on the world or in water. A jump on the deck is ballistics in the deck's frame of reference.
  - Every frame: `pos = deck.pos + deck.rot·local`.
  - The increment of the deck's yaw is added to the turn of the body, the model and the camera, so the camera turns together with the ship.
- **Packets:** the transport flag and the tail with the transport always go together. The local turn: `face_yaw − boat_yaw`. A change of the flag without other changes is an out-of-turn heartbeat.
  - The merge mask of a server correction does not contain the transport flag, so a server pose does not remove it.
- **Observed passengers:** pose = deck ∘ local, without extrapolation. With `MONSTER_MOVE_TRANSPORT` the height is taken by a ray into the deck.
- **Changing continents:** the transport is kept through `SMSG_NEW_WORLD`, and its clock is moved to the first segment of the new map.
- **`ride_frame.rs`:** particles and ribbons on a transport live in the deck's frame of reference; only yaw is taken into account.

**To check in 3.3.5:**
- the flag values and the tail format (`time`, `seat`);
- `CMSG_MOVE_CHNG_TRANSPORT`;
- `TransportRotation.dbc`;
- what TC 3.3.5 fills the `u32` with for `UPDATEFLAG_TRANSPORT` (`Object.cpp`, `Transport.cpp`).

### 11.02 Vehicles and control

`benilla-app/src/player/embody.rs`, `view_subject.rs`, `scoped_view.rs`, `server_ride.rs`. The player, the camera point and the controlled object are separate. A loss of control removes only the controlled object, and ownership changes by GUID. 1.12 has no seats, VehicleSeat or SPELLCLICK.

## Stage 5

### 5.02/5.03 Splines and question A4.4

**Files:**
- `benilla-protocol/src/messages/monster_move.rs`: :15-116.
- `benilla-app/src/net/motion/spline.rs`: `sample` :75, `flight_attitude` :131, `catmull_rom` :161, `monster_move_spline` :183, `create_spline` :211, a test :1997-2038.

**Mechanism:**
- **On the ground, linear**, with a search by chord length; the height is taken from the terrain.
- **Catmull-Rom only with the `Flying` flag** (in 1.12 this is the Catmull-Rom mask). The ends are duplicated, so the curve passes through all the points.
  - The transport code uses another scheme: a virtual first node `2·c0−c1` from vmangos (`transports/mod.rs:67-69`). Verify our scheme against TC `spline.cpp InitCatmullRom`.
- **The first point is `start` from the packet**, not the unit's position shown now. The discrepancy is written to the trace.
- The turn on arrival is instant.
- A spline from a create block is shifted back by `time_passed`.
- Pitch in flight: `asin(dz/len)`. Roll is by the direction to the point 1000 ms ahead.

**3.3.5:**
- The Catmull-Rom mask: `Flying 0x2000 | Catmullrom 0x40000`.
- 1.12 has no Parabolic, Animation, Cyclic and Falling flags, so benilla gives nothing for the parabola of 5.03.
- The rule "the first point comes from the packet" in benilla describes 1.12. In our analysis of Wow.exe 3.3.5 (0x0073C8E0) the first point is the unit's current position. So the behavior changed between versions, and for us Wow.exe 3.3.5 decides.

### 5.04 Other players

**Files:** `benilla-app/src/net/motion/relay.rs` (constants :46-55); `net/motion/remote.rs`: `reconcile_lerp` :199, `apply_move` :245, `drain_pending_moves` :305, `extrapolate_remote_units` :326, `fall_arc_step` :550.

**Mechanism:**
- Each movement packet is queued with the firing time `prev_fire + Δ of the sender's timestamps`.
- The base is recomputed only for a standing unit: by the worst lateness of the last 32 packets. The shift is limited to [−500, +1000] ms, which matches our Wow.exe 0x006EB730.
- Before the firing, position and turn are smoothly brought together so that they coincide exactly at the moment of firing.
- Between packets there is dead reckoning by the flags with the same capsule as the player's.
- The jump arc: g = 19.291105, terminal speed 60.148 (7.0 with slow fall).
- The algorithm carries over, the bit values differ.

### 5.06/5.10 Swimming

**Files:** `benilla-app/src/player/swim.rs` (`SWIM_DEPTH_FRAC` :36, `SWIM_HYSTERESIS` :39, `update_swimming` :87, `drive_step` :280), `state.rs:45`.

**Mechanism:**
- Swimming turns on when the depth above the feet is more than `0.75·h` and turns off below `0.75·h − 1/36`.
- `h = CreatureModelData.collisionHeight × scale`.
- There is no gravity in water. The ceiling keeps the feet at `surface − 0.75·h`.
- One can rise only by pitching up while moving forward.

**Conclusion:**
- Our float line is now `min(1.45/2.03128·h, 0.95·h)`, that is ≈0.714·h. The number 1.45 was taken from WoWee; it is not in Wow.exe.
- benilla puts the feet `0.75·h` below the surface: for a human male ≈1.52 yards.
- Our review A9 found 0.75·h in Wow.exe 3.3.5 (0x009e9ee4, the sweep 0x0075f9d0 with SWIMMING), but interpreted it as shortening the body for collision and not as the float line.
- benilla for 1.12 uses the same 0.75 both for the swimming threshold and for the float line. This is an argument for reconsidering the interpretation and checking it with an A/B: live 14.02/14.24 and a comparison with a second client.

### 5.07 Thresholds

`benilla-app/src/player/state.rs:48-87`, the logic is in `mover.rs` (`step_up` :766, :510-553):
- step up 1.0 (2.0 for creatures);
- advance `max(H·tan50°, r+1/720)` = 1.1918;
- snapping to the ground ×1.849399 with a margin of 1/36;
- slope cos 50°;
- jump 7.955547.

The slope cos 50° and tan 50° in the scale of the step match our analysis of Wow.exe 3.3.5 (0x00a37f0c, 0x00a37f78). In 5.07 the exact step budget remains open; benilla's formula and the step 1.0 are a ready hypothesis to check at 0x006e8fc0.

### 5.13 The physics step

`mover.rs` (`fall_step` :586), `movement_net.rs:296-320`. There are no substeps. Falling is computed in closed form from the moment of the jump and so does not depend on the frame rate. Waiting for the terrain to stream in sends the skipped time as one `MOVE_TIME_SKIPPED`.

### 5.14 Camera

**Files:**
- `benilla-app/src/player/camera.rs`: click thresholds :27-30 (800 ms; 2.25° and 2°), pitch ±89° :458, the pivot point :461-464.
- `camera_dynamics.rs:10-80`: cameraPivot, cameraTerrainTilt, cameraBobbing, cameraWaterCollision.
- `camera_water.rs`, `camera_zoom.rs:12` (a ceiling of 50 yards).

**3.3.5:** the CVar names are common, the default values are taken from 1.12: verify.

### 5.18 Following

`benilla-app/src/player/follow.rs`. Following synthesizes a press of "forward" without a packet and goes straight. It is canceled by pressing movement keys; a jump does not interrupt it. Useful for a cross-check.

## Stage 6

### 6.03/6.04/6.06/6.07 Choosing animations

**Files:** `benilla-app/src/creature_anim/select.rs`:
- loot :38-51;
- `defense_anim` :476: Dodge 30, ShieldBlock 24, Parry 20–23 by weapon;
- `state_emote_anim` :526: `UNIT_NPC_EMOTESTATE`, suppressed during an interaction;
- strikes :539-559: 17/18/19/85, with the left hand 87/88/117;
- `wound_anim` :622: crit 10, in combat 9, otherwise 8;
- `ready_anim` :664: Ready1H 26, 2H 27, 2HL 28, Unarmed 25;
- Fall 40 and JumpLandRun 187 :199-247.

Also:
- `driver/mode.rs:298`: the stance only in combat and without movement;
- `creature_anim.rs`: one-shot animations on a torso mask while moving;
- `impact.rs`: the keys of strike events.

**3.3.5:** the AnimationData ids up to ~145 and VictimState match, the HitInfo bits do not.

### 6.13 Chain beams and shake

**Files:** `benilla-app/src/entities/chain_beam.rs`, `benilla-formats/src/spell_visual/mod.rs:44-130, 423-447`, `camera_shake.rs`.

**Beams:**
- A polyline caster → target 1 → target 2. Jump i burns from `t0 + i·stagger`.
- The ends are taken from the live units every frame.
- Additive blending without fog and without depth writes, up to three strands.

**Shake:**
- The amplitude is `amp/36`; beyond 80 yards it is ignored, beyond 9 yards it weakens as `0.7^((d−9)/9)`.
- On each axis only the strongest shake acts.

### 6.14 The glow of enchantments

`benilla-formats/src/item_visuals.rs`, `weapon_trail.rs`. The ItemVisuals id is taken from ItemDisplayInfo or SpellItemEnchantment. Five ItemVisualEffects models are taken from the row, and model i is attached to the item's attachment point i. The column indexes are different in 3.3.5.

### 6.15 Particles and ribbons

**Files:**
- `benilla-formats/src/particles.rs`: the over-life curve :84-142, head and tail :259-271, flicker :284-291, flags :310-342;
- `emit_timing.rs`;
- `benilla-world/src/particles/sim.rs`;
- `benilla-world/src/ribbons.rs`: gravity :45, a ring buffer `ceil(rate·life)+2`.

**3.3.5:** the simulation carries over, the layout of M2 v264 records is different.

### 6.17 M2 light in an interior

`benilla-world/src/interior.rs`, `lighting/prop_probes.rs`. Inside (a group counts as exterior with `MOGI & 0x48`), a ray is cast from the model into the WMO mesh. A spherical probe is baked at the hit point: MOCV by barycentric coordinates (floor 168, ceiling 96) plus the group's MOLR sources. The WMO v17 chunks match, so it carries over.

### The rest of stage 6

- **6.02** NPC weapons: `entities/equipment/resolve.rs:280-310`. In 3.3.5 `VIRTUAL_ITEM_SLOT_ID` is an item entry without INFO, so the weapon is resolved through the item cache.
- **6.05** A corpse: `entities/corpse.rs`, `dest_fx.rs`. The split is by `CORPSE_FLAG_BONES`; the skeleton is `<Race><Sex>DeathSkeleton`.
- **6.08** A sheathed weapon: `creature_anim/sheath.rs`.
- **6.12** Projectiles: `entities/missile.rs`.
  - The launch is by animation events; the arrival time is fixed at SPELL_GO; the projectile homes on the live attachment point; the flight is linear.
  - The SpellMissileMotion arcs appeared only in WotLK.
- **6.16** Animation of M2 materials: `benilla-world/src/doodad_anim/mat_anim.rs`.
- **6.20** Mounts: `entities/mount.rs`, attachment point 0, animation 91.
- **6.21** Ability animations: `creature_anim.rs`, `driver.rs`, the "whole body / torso only" rules.

## Stage 7

### 7.01/7.03 WMO portals

**Files:** `benilla-world/src/wmo_portal/mod.rs` (`WmoGroupVis` :119-135), `seed.rs`, `interior.rs`, `exterior_cull.rs`, `fog.rs`.

**Mechanism:**
- **A flood from the camera's group with a screen rectangle.** A portal is passed only if the camera is on its front side. The portal is projected into a rectangle, that one is intersected with the one carried along, and the branch ends when the rectangle collapses.
- **The camera's group** is found with a ray 1760 yards down against the collision faces (MOPY `0x84`), taking into account passages through portals.
- **From an interior, the outside is visible only through the "windows"** the flood has reached.
- **A doodad is drawn if any group whose MODR refers to it is visible.** There is no 60-yard leash.
- WMO v17 is the same, so it carries over almost unchanged.

### 7.04 Sky

**Files:**
- `benilla-formats/src/light.rs`: slots :35-44, `FALLBACK_LIGHT_ID` = 1 :133, `sample_blended` :446-510;
- `light/atmosphere.rs`, `light/tables.rs`;
- `benilla-world/src/lighting/daynight.rs`;
- `sky.rs`, `skybox.rs`, `sun/`, `clouds/`.

**Light blending:**
- We start with the map's global light. If there are no rows at all, Light id 1. This is the answer for the maps of 7.01 without Light rows.
- Then we go to each sphere with `dist ≤ end`, from the farthest to the nearest. The weight is 1 inside `start`, linear down to 0 toward `end`; the coordinates are in inches (×36).
- The sky dome: band rows 2–6 at elevations 90°, 16.8°, 9.8°, 3.7° and 1.8°.

**3.3.5:** columns were added to LightParams (`CloudTypeID`); verify the indexes.

### 7.06/7.07 Terrain lighting and MCSH

`benilla-assets/src/shaders/terrain.wgsl` :1-5, :153-160, :210-226:
- light per vertex: `clamp(ambient + diffuse·max(N·L,0) + point lights)`;
- highlight: row 9 × `max(N·H,0)^20`;
- MCSH: `diffuse·(0.3·shadow + 0.7)`, highlight × shadow;
- fog is linear by depth.

The MCSH format is the same. Confirm the formula with a paired frame.

### 7.09/7.10 Liquids

**Files:**
- `benilla-world/src/liquid/mod.rs`:
  - blending `rgb = primary·colorTex + detail + (secondary + 0.25)·detail.a`;
  - a palette of 64 rows by IntBand 14/15 (ocean) and 16/17 (rivers);
  - the depth index `min(byte/42,1)` for rivers and `/255` for the ocean;
- `liquid/surface.rs` (24 fps);
- `light.rs:46-50` (magma and slime);
- `water_fx/`.

**3.3.5:** the formulas carry over, the parsing does not: `MH2O` instead of `MCLQ`, and `LightID` in LiquidType instead of the hard-coded rows 6 and 7.

### The rest of stage 7

- **7.02** `terrain_stream/spawn/mod.rs:769`: doodad set 0 is always shown, plus the set from MODF.
- **7.05** `benilla-world/src/model_fade.rs:29-67`: fading by radius: ≤0.5 yards at 40–50, ≤2.5 at 100–125, ≤7 at 150–200; large ones do not disappear. Not checked for 3.3.5.
- **7.08** `wdl.wgsl`: distant terrain without lighting, in the fog color, starts at `farclip − 33`. Not checked for 3.3.5.
- **7.11** `benilla-assets/src/wmo.rs:497-498`, `lighting/daynight.rs:187-190`: the curve of the SIDN night glow. The MOSB skybox is in a group with the flag `0x40000`.
- **7.12** `wmo_portal/fog.rs`: choosing the MFOG; the color is `0xAARRGGBB`.
- **7.13** `benilla-formats/src/wmo_area.rs`, `benilla-world/src/world_point.rs:185`: the key is `wmoID + nameSet + groupId`. 3.3.5 added `AreaTableID`.
- **7.14** `benilla-app/src/minimap/interior.rs`, `benilla-formats/src/minimap_translate.rs`: WMO minimaps, the same in 3.3.5.
- **7.15** `light.rs:42-44, 433-441`: slot 4 turns on instantly, without blending; the ghost's skybox comes from LightSkybox.

## Techniques worth adopting

- **Traces with marks** (`player/move_trace.rs`): one line per event, convenient to compare with a recording of the real client. Suitable for the live acceptance of stage 14.
- **A deterministic snapshot** (`benilla-app/src/capture/`, `benilla-visual`): a frozen clock, a snapshot after the frame settles, a comparison with the reference. Suitable for paired frames.
- **Turning each mechanism off with an environment variable** for A/B (`WOW_NO_RIDE_FRAME`, `WOW_REMOTE_FLAT`) and "tripwires", a log of impossible states.
- **Tests on real DBCs that are skipped** when there is no data, and made mandatory by a flag (`wow_data_or_skip!`).
- **Census probes** (`capture/probes/particle_census.rs`, `perf/census.rs`): count instead of judging by eye.
