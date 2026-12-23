# Which WMO groups the camera sees: the rule captured from Wow.exe (02.11, item 7.52)

The owner on 02.11: on Cathedral Square another model lies on top of the cathedral. This is neither the data nor the server: `Stormwind.wmo` holds three versions of the cathedral in one place (`holy01` is the real one, `bazaarfacade03` and `cathy_facade01` are simplified copies for the distant view), and the old selection of groups kept all three.

The rule was not derived from decompilation or guessed from the names. It was captured from the real client: a test stand outside the repository runs Wow.exe 12340 on its own mini-server, places the camera at a given point and records every draw of the frame; the draws are matched with the MOBA batches of the WMO itself.

## The rule

1. The camera's group is the nearest surface strictly under the camera, of any slope and at any depth (`CollisionSource.staticWmoSurfaceState`). There is 1 mismatch with Wow.exe in 128 frames with a verdict (a height of 200 above the city). For comparison: "the room's box contains the camera" gives 23 mismatches, the ready-made `staticWmoFloorState` (level floor only) gives 9.
2. If a room of this building is under the camera (MOGP without 0x8), the portal walk starts only from it. Otherwise it starts from all exterior groups of the building (0x8).
3. A portal leads one way, from the side given in MOPR. The MOPT plane is not on the wire and is restored from the vertices: Newell's normal matched in sign on all 7547 portals of 716 roots of the client.
4. A group with MOGP 0x10000 is always drawn if it falls into the frame: `mountains` and `TreeFacades*` of Stormwind, `skyline`, `alley_tower`, `gatevis`, `sidetest`, `TowersFlight` of Silvermoon.
5. Having no portals of its own gives a group no rights. `cathy_facade01` and `bazaarfacade03` are portal targets without outgoing portals; the walls of Silvermoon are exterior groups that are not drawn from a room. The previous condition `portalCount === 0` was wrong.

A group's index in the collision does not match its index in the file (`.vmo` without the 0x80 groups, see `WmoMinimapAlign.ts`), so a room is looked up by flags and box. Since 02.11 the room fog looks up its group the same way (`locatedWmoFog`, item 7.55).

## What was captured

145 frames: Stormwind 137 (25 separate points and an 8×7 grid at two heights), Silvermoon 8. "Now" is a simulation of the previous code on the same cameras. Only WMO groups were counted; triangles are counted whole for the selected groups.

| | Frames | Wow.exe, triangles | Previous code: extra / missed, triangles | The rule: extra / missed, triangles |
| --- | --- | --- | --- | --- |
| Stormwind, the camera in the city | 42 | 791,185 | — | 19 / 20, 733,009 |
| Stormwind, the camera outside | 95 | 6,936,261 | — | 232 / 0, 7,329,710 |
| Stormwind, total | 137 | 7,727,446 | 2264 / 343, 19,550,641 | 251 / 20, 8,062,719 |
| Silvermoon, total | 8 | 728,342 | 177 / 23, 1,843,790 | 9 / 0, 741,832 |

Of the 20 misses, 19 fall on one frame with a wrong mode (that same height of 200). In the three Silvermoon frames from rooms the groups matched completely. The distant copy was selected where Wow.exe did not draw it: the previous code in 82 frames, the rule in 0.

The live client on the mini-server, the same camera, draw calls and triangles in the frame (the browser panel is hidden, 1–2 frames per second, so frame times were not compared; after a teleport the character stands on the ground, so this measurement does not cover the view from a height):

| Point | Before | After |
| --- | --- | --- |
| The square, ground | 810, 664k | 494, 547k |
| The cathedral steps | 937, 654k | 512, 560k |
| Trade District | 864, 892k | 434, 708k |
| Old Town | 907, 718k | 325, 506k |
| The road outside the city | 714, 784k | 364, 615k |

The new surface query costs about 3 µs on the whole collision of Stormwind (724,760 triangles). The FPS gain was not measured.

## How it works

- `Loop.ts` asks `staticWmoSurfaceState` at the camera and tells the renderer `setCameraWmoSurface`. While the collision around is not ready, the last answer stays; until the first answer the old walks work.
- `WorldRenderer3D.#wmoGroupsFromCamera` decides whether the camera is in a room relative to this building and calls `walkWmoFromCamera` (`WmoCameraWalk.ts`). A building made only of rooms (`wmoInteriorOnly`) goes the previous way. A building without exterior groups, seen from outside, does too.
- Groups of the previous range selection that did not get into the walk stay attached but out of view: only layer 0 of the mesh is cleared (`setWmoRoomInView`). Their shadow proxies are child objects on their own layers, and Three walks children regardless of the parent's layers, so shadows do not flicker when the camera turns (Wow.exe also draws them in the shadow pass, copies included), and a room is ready as soon as its portal falls into the frame.
- The account's range (`environmentShellRange`) applies here too.

## The world from a room (item 7.53)

From a room Wow.exe draws the ground and the distant world if and only if the portal walk reached an exterior group on the screen. 71 frames were captured with the camera above a room, 28 of them at the real exits of ten buildings, facing the exit and with the back to it (`tests/fixtures/wmo-world-through-doors-wow.json`):

| | Frames | Ground in Wow.exe |
| --- | --- | --- |
| Reached the outside | 17 | present in all 17 |
| Did not reach the outside | 54 | absent in 53, present in 1 |

There is one miss, `g-8860-340-200`: the camera at a height of 200 above `Warrior01`; this frame's mode is wrong for the group rule too. The Goldshire smithy has two doors, so with the back to one the other is visible, and the ground is there; the rule predicts this. The test computes the same with the real code of `walkWmoFromCamera`.

How it works:

- `#updateOutsideHidden` asks for the walk at the start of the frame, right after the ground is built and before the environment is selected. The walk is cached by the matrix, so it does not run a second time in that frame.
- The ground, the water, the distant terrain, the grass and the distant lights are not removed: they move to a layer that only the shadow cameras draw (`setOutsideInView`). Mountains keep casting a shadow, and a door in the frame shows the world in the same frame. While nothing is hidden, the pass costs nothing.
- The environment selection (`admitEnvironmentInto`, `onlyBuilding`) lets through this building and its doodads and returns the rest as rejected by the frustum, so it can also cast a shadow. When the answer changes, the selection runs at once, not a frame later.
- The sky, units and objects stay: the walls cover them.
- If the collision fits two twin groups, the room is determined ambiguously, and the world is not hidden: a wrong start of the walk must not remove the world when a door is in view.

A live measurement on the mini-server, 1280×720, the same sequence of points, the median:

| Point | World | Without hiding: calls, triangles | With hiding |
| --- | --- | --- | --- |
| Cathedral Square | hidden | 494, 547k | 97, 74k |
| The cathedral stairs | hidden | 512, 560k | 67, 61k |
| Trade District | hidden | 434, 708k | 241, 106k |
| Old Town | hidden | 325, 506k | 180, 91k |
| The road at the gates | visible | 541, 648k | 563, 648k |

Wow.exe has 37,939 primitives on the square. In the Goldshire inn with the back to the door there are 69 calls and 55k triangles, facing the door 649 and 849k. On turning to the door the world is there already in the first frame (430 calls), and the models finish loading in three frames (551). The frames of the square with and without hiding differ only in the leaves in the wind, the character's breathing and the chat text.

The frame time was captured in a hidden browser panel at 1–2 frames per second and is only a rough guide: on the square CPU 10.2 → 5.8 ms, GPU 7.4 → 5.4 ms. FPS in a visible window was not captured.

## The walk as in Wow.exe (item 7.54, 15.11)

Read in Wow.exe, the dumps are in `.runtime/re-2026-11-15/portal5/`: the walk `0x7ac060`, its calls `0x7ad1f0` (the camera in a room), `0x79a160` → `0x7b3a10` → `0x7ad350` (the camera outside), the portal's rectangle `0x7a9090` → `0x7a85e0` → `0x7a72a0`, `0x7a6b90`, the camera in a portal `0x7a7210`, the frustum from a rectangle `0x790e20`. The code: `src/browser/wmo/WmoPortalFrusta.ts`.

- The walk is depth-first, without a visited set: a group reached by two paths is visited twice, each time with its own rectangle. The depth is at most 10 (`0x00adfe40`), and it does not go back into the group it came from. The walk does not enter a group with 0x10000; that one is drawn by its own pass.
- A portal is passed from the side of the reference: the camera's distance to the plane, with the sign reversed for a negative side, is not less than zero. Side 0 works as +1.
- A portal's rectangle is computed once per frame: the polygon (the first 12 vertices) is clipped by the five planes of the view and only then projected. Fewer than three vertices means the portal is not visible. A camera within 0.01 of the plane and inside the polygon sees the whole screen through it.
- The new rectangle is the intersection with the current one, except for the top edge: `0x7ac060` takes that from the portal (in the listing 0x7ac311–0x7ac366 the right edge is compared twice and the top one never). A slice thinner than 0.001 leads nowhere.
- A group is drawn with the frustum of its path, not of the whole screen: a reached group whose box is outside that frustum is not drawn.
- From a room the walk enters only rooms, and a portal to the outside leaves a view (`0x7a8f20`, the rectangle of the portal itself). The exterior groups that fall into the view start their own walk through it. From outside, every exterior group in the frame starts a walk with the whole screen, and it too goes only into rooms (`target & 0x10008`).

A measurement on the same recordings (Node, the real code, `.runtime/re-2026-11-15/portal5/census.mjs`, `census2.mjs`; "extra" — selected and in the frame, Wow.exe did not draw it; "missed" — Wow.exe drew it, it is not selected):

| | Frames | Wow.exe, groups | Before: selected / extra / missed | After |
| --- | --- | --- | --- | --- |
| Stormwind and Silvermoon, from outside | 102 | 1016 | 1570 / 240 / 1 | 1529 / 199 / 1 |
| Stormwind and Silvermoon, from a room | 44 | 150 | 243 / 19 / 20 | 230 / 6 / 20 |
| The exits of ten buildings | 26 | 72 | 86 / 1 / 5 | 92 / 2 / 0 |
| Onyxia's Lair | 25 | 28 | 28 / 1 / 1 | 27 / 0 / 1 |

No group that Wow.exe draws was lost; the 5 misses at the exits were closed. The walk costs about 14 µs in Node on Stormwind against 8 (the largest number of visits per frame is 36) and, as before, repeats only when the camera moves.

Not repeated: the boxes of the MOBA batches (the group's box is used instead) and the terrain horizon.

## Map occluders (item 7.54, 15.11, portal8)

The dumps are in `.runtime/re-2026-11-15/portal8/`. The code: `src/browser/terrain/MapOccluders.ts`, the calls in `WmoPortalFrusta.ts`, `WmoCameraWalk.ts`, the hookup in `WorldRenderer3D.ts` (`#walkFromCamera`).

- In the data of Wow.exe at the address `0x00af0040` there is a table of 62 occluders, polygons placed by hand: the map number, flags, points. Map 0 has one — a wall west of the gates of Stormwind. Map 571 has 42 of them, 19 in Dalaran: the floor, the roof and the inner walls. There are more on maps 575, 600, 603, 609, 631.
- The project does not contain these points. The gateway reads the table from the player's own Wow.exe (`src/gateway/MapOccluderTable.ts`), having checked the layout of build 12340, and serves it per map: `/dbc/occluders/<map>?v=1`. The browser fetches it once per map (`MapOccluderClient.ts`). Without Wow.exe, or for another build, the answer is 404, and the walk goes without occluders, as before.
- Every frame `0x79a790` calls `0x7cd850`. For each occluder of the current map whose box (`0x7ccd20` grows it from the point (0,0,0)) touches the view frustum (`0x9839e0`), a volume is built by `0x7cd4e0`. It is the planes through the eye and each edge (`0x7912c0`) and the plane of the polygon itself. If the eye is under it, all the planes are flipped, so the volume is the polygon's shadow from the eye.
- `0x7cce00`: a sphere entirely in one volume is hidden. The exterior groups of a WMO are checked this way before the walk starts (`0x79a160`), and also the chunks of ground, liquids and doodads. `0x7ccfa0`: a portal whose vertices are all in one volume is not visible (`0x7a85e0`).
- A door between two rooms does not ask the occluders: `0x7ac060` sets bit 0x10 on the portal when neither the group it leaves nor the target is exterior (MOGP 0x8), and `0x7a85e0` asks `0x7ccfa0` only without this bit (`wmoPortalAsksOccluders`). The first version asked for all doors, and in Dalaran rooms behind rooms disappeared.
- Where whole volumes apply was captured from Wow.exe (occl11, 15.11): the streets of Dalaran, 6 points at eye level in 4 directions each, the camera 8 and 15 yards behind the character on Runeweaver Square, and also at the Eventide, Krasus' Landing and the Violet Citadel. Everywhere the whole volumes hide only what Wow.exe did not draw. The result: outside a room, including above a street, the volumes are whole; above a room of this building (`mapOccluderMode`, `"doors"`) they are built after the room's walk and are cut at the depth of the door views. Above a room of another building there are none.
- Door depth. `0x7a6e00` puts into 0x00d1c444 a plane through the eye along the gaze in model space. `0x7a70d0` gives a door view the largest distance of its vertices from this plane, not less than zero. `0x7905b0` takes the largest over all views, and this is 0x00adf59c (`wmoDoorViewDepth`; a door into a 0x10000 group counts too). A record without flag 1, at a depth greater than 1e-6, is cut by a plane at this depth along the gaze (`0x7f9650` keeps the far part). The volume's edges go through the remaining part, and the plane of the polygon itself is taken whole. If nothing is left of the polygon, there is no volume. If the depth is less than zero (not a single door to the outside), `0x79a870` does not draw the outside at all.
- A wrong guess of portal8: that a street above Dalaran cuts the volumes by the doors and whole volumes hide visible houses. The recordings disproved it. From the same camera behind the character on Runeweaver Square Wow.exe draws none of the groups 21, 24, 26, 28, 35, 62, 80 that "disappeared" then.

A measurement on the same recordings (`.runtime/re-2026-11-15/portal8/census.mjs`):

| | Frames | Wow.exe, groups | Before: selected / extra / missed | After |
| --- | --- | --- | --- | --- |
| Stormwind and Silvermoon, from outside | 102 | 1016 | 1529 / 199 / 1 | 1368 / 52 / 1 |
| Stormwind and Silvermoon, from a room | 44 | 150 | 230 / 6 / 20 | 230 / 6 / 20 |

There are no new misses. 147 extra groups went away, triangles outside 7.42 M → 7.24 M (Wow.exe has 7.10 M).

The occl11 rule on all recordings (`.runtime/re-2026-11-15/occl11/score.mjs`; a projection with a y scale of 1.9626, as in portal5; "before" is the portal8 rule):

| | Frames | Wow.exe, groups | Without occluders: selected / extra / missed | portal8 | occl11 |
| --- | --- | --- | --- | --- | --- |
| Stormwind, from outside | 97 | 895 | 1390 / 193 / 1 | 1229 / 46 / 1 | 1184 / 7 / 1 |
| Stormwind, from a room | 41 | 126 | 206 / 6 / 20 | the same | the same |
| Silvermoon (no occluders) | 8 | 145 | 163 / 6 / 0 | the same | the same |
| Dalaran, streets and above the city | 38 | 454 | 708 / 238 / 0 | 708 / 238 / 0 | 472 / 4 / 0 |
| Dalaran, from a room | 6 | 91 | 148 / 57 / 0 | 148 / 57 / 0 | 92 / 1 / 0 |

No group that Wow.exe draws was lost in any of the 190 frames. In Dalaran the WMO triangles on the streets went 4.58 M → 3.89 M, from rooms 0.92 M → 0.75 M. The Dalaran frames with the Wow.exe groups are in `tests/fixtures/wmo-camera-walk-dalaran-wow.json`, 44 frames.

`0x7968d0` is not a merge of views. This function cuts the screen without the door views into rectangles, and `0x796c10` paints them with the fog color on the far plane. This happens after the groups are selected, so it does not affect the number of groups.

## What is not closed

- **Extra groups from outside.** After the occluders there are 13 extra outside (Stormwind 7, Silvermoon 6), and 4 in Dalaran. The check of the MOBA batches (`0x7a7630`) will remove some of them: for it the batch boxes have to be added to the WWM artifact.
- **The cut by doors was not verified with a recording.** In the frames from rooms the door depth is 3–6 yards, and the cut volumes hide the same as the whole ones. The cut is taken from the code. It hides no more than the whole volumes, so nothing can disappear because of it.
- **The camera above a room of another building.** There are no volumes there: the door depth is given by that building's walk, and the order of walks in a frame is not defined. Wow.exe cuts them by this depth for the other buildings too.
- **Units** (`UnitSceneSight.ts`) are still culled by the portal8 rule: occluders only above a place without a WMO. The terrain horizon (`0x78fdc0`) was read but is not turned on: on the recordings it hides group 273 of Stormwind, which Wow.exe draws (see 7.53).
- **Which chunks are visible through an opening.** When the outside is visible, WebClient draws the world as usual, and Wow.exe draws less: over 17 frames 3474 chunks, 11,865 in the rectangle of the opening, 19,506 in the whole frustum. So there is another culling, probably by the horizon. Outside the city it is the same: 648k triangles on the road.
- **Buildings made only of rooms** (`wmoInteriorOnly`) go the previous way: the world is always drawn from them, although the walk cannot get outside.
- **Open doodads of 0x10000 groups.** Such a group is always drawn, while a doodad named only by exterior groups is hidden together with the world. Stormwind and Dalaran have no such references, Silvermoon has one (`sidetest`); it was not verified against Wow.exe.
- **The camera high above a room.** The frame `g-8860-340-200` shows that the rule of the camera's mode is incomplete: there Wow.exe draws the world and WebClient hides it.
- **Other cities.** Only two were captured; the rule is general, but Dalaran, Ironforge and the others were not verified.
- **`?renderworker=1`.** On the test stand the environment is empty in this mode even before the change, so the new path was not checked there.
- **The view from above, looking down.** The camera tilt command does not work on the test stand yet, and the view from a height was captured only close to the horizon.
- **Twin groups.** `wmoGroupOfCollision` returns the first group with the same flags and box. In the corpus of 1985 roots there are 19 such groups, in 9 roots, for which the first match is the wrong one. This does not affect the fog: twins have the same `fogIds`. But 14 of them are rooms of buildings with an outside (`Stratholme` 78–80, `Md_Junglecave`, `Md_Mushroomcave`, `Md_Warmcave`), and the walk starts from the wrong room: the real room may be two portals farther (`Stratholme` 80 from 77). The order of the groups gives the exact answer, as in `alignWmoMinimapGroups`. Item 7.56, not fixed, not checked in the game.

## Room fog: what the direct index gave (item 7.55)

`locatedWmoFog` took `model.groups[floor.groupIndex]`, that is, the `.vmo` index as a file index, with a comparison of flags as the only protection. This is a count over the MOGP headers and MFOG records only, without sampling cameras. There are 14 roots with active fog and dropped groups, with 445 groups of a shifted index in them:

- someone else's fog cannot be obtained through the direct index from any camera: the group at the direct index has no active record that reaches the common part of the boxes;
- 7 groups have active fog of their own, and all 7 silently lost it: in `Stormwind.wmo` and `Stormwindharbor.wmo` `magic05` and `magic10` (Mage Quarter) and `ThroneRoom05` (Wizard's Sanctum, color 112,202,244, end 333, radius 51), in `Blacktemple.wmo` `sewermouth` (Karabor Sewers, color 64,122,99, end 361, radius 351).

The lookup by flags and box costs 0.2–0.33 µs per call on the groups of Stormwind, with one call per frame, only for the building under the camera. The fog was not verified against Wow.exe: that needs a run of the test stand.
