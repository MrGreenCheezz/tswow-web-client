# The minimap as in the original: what was recorded from Wow.exe (03.11, item 7.57)

The owner, 03.11: bring the minimap to the look of the original. The frame, the buttons and the compass already came from the stock FrameXML, but the contents of the circle were drawn by hand: a green polygon instead of the arrow, colored dots instead of icons, letters in a system font, our own gold outline, our own five zoom steps.

Everything below was recorded on a test stand outside the repository: the real Wow.exe 12340 on our own mini-server, with every draw call recorded and a PNG of the frame. The WebClient frames were taken from the same mini-server at the same points.

## How the minimap is built

Draw order according to the recorded calls:

1. The ground tiles, each as its own quad, in a 131×131 viewport at 720 lines (140 UI units); `Textures\MinimapMask.blp` goes as the second layer. Inside a building there is one quad instead: the images are already assembled in a separate 256×256 texture, so where they end the circle is black.
2. Party members (`PartyRaidBlips.blp`, the cell depends on class), then object icons (`ObjectIcons.blp`, 8×2 cells of 32), the corpse's tombstone (`POIIcons.blp`, cell 8).
3. The arrows on the rim: `Rotating-MinimapArrow.blp`, `Rotating-MinimapCorpseArrow.blp`, `Rotating-MinimapGroupArrow.blp`. The center is at 0.8 of the radius, the size is about 37 units, the image is turned toward the target.
4. The character's arrow, `MinimapArrow.blp`, 28 units, on top of all this and under the frame.

## Zoom

`Minimap:GetZoomLevels()` gives 6. There are two sets of steps, and what switches them is not `IsIndoors` but whether there is a building image underfoot: on Cathedral Square `IsIndoors` is empty, yet `SetZoom` writes `minimapInsideZoom`.

| Step | Outside, yards | Fit to the client's tiles | Inside a building, yards |
| --- | --- | --- | --- |
| 0 | 466.7 | 468 | 300 |
| 1 | 400 | 401 | 240 |
| 2 | 333.3 | 334 | 180 |
| 3 | 266.7 | 267 | 120 |
| 4 | 200 | 200.5 | 80 |
| 5 | 133.3 | 134 | 50 |

By default `minimapZoom` is 0 and `minimapInsideZoom` is 3. The WebClient frames at the building steps matched Wow.exe with a correction of 0.995 to 1.000: the square at 3 and 1, the city quarter at 2, the inn at 4. Step 0 inside a building was not compared separately.

## Tile tint

The ground tiles are multiplied by a color, and it is not a constant: their vertices have a normal, and Wow.exe draws them lit. By day in Elwynn it is (0.90; 0.79; 0.68), at midnight (0.55; 0.61; 0.67), in Duskwood (0.70; 0.77; 0.84). A fit of frames from seven combinations of zone and hour to the `Light.dbc` bands of the same places gives `0,396 + 0,45·ambient + 0,297·diffuse`, with a mean error of 0.03. The exact formula was not derived. Building images are not tinted: the gain is 0.96 to 0.99. The tiles lie one pixel left of and above the center at a circle of 131 pixels, at every step.

## Icons

A ring of fake NPCs around the character, one kind per point:

| What | In the Wow.exe frame |
| --- | --- |
| Quest status 8 | yellow `!`, cell (1,1) |
| Status 10 | yellow `?`, cell (2,1) |
| Status 7 | blue `!`, cell (3,1) |
| Statuses 2 and 4 | `!` only while tracking "Low Level Quests" («Задания низкого уровня») |
| Statuses 1, 3, 5, 6, 9 | nothing; for tracking, an ordinary unit |
| An ordinary NPC, the target (friendly and hostile), a lootable body | nothing |
| Tracking of creatures | a green (7,0), gold (6,0) or red (5,0) dot by reaction |
| Tracking of town NPCs, a resource | a gold dot, cell (0,1) or (6,0): indistinguishable in the frames |
| A quest icon and tracking together | only the quest icon |
| A party member nearby | a dot in the class color; out of sight, the class is taken from the reply to the name query |
| A party member beyond the circle | the `Rotating-MinimapGroupArrow` arrow |
| A ghost's corpse | a tombstone inside the circle, an arrow beyond the circle, at any distance |
| Anything else beyond the circle | nothing; it is not pinned to the rim |

An icon is 16 units. At 45 yards on step 5 it is 44 pixels from the center: 0.978 pixels per yard against the calculated 0.984.

## Landmark arrows

The arrows on the rim in Elwynn Forest lead to `AreaPOI.dbc` records: Goldshire (bearing 139.8° against the measured 139.5°), Northshire Abbey (57.6° against 59°), Stormwind (305.8°, visible only on step 5, while it is itself outside the circle).

The rule was checked at 14 positions, and a test computes it on the real `AreaPOI.dbc`:

- flag 0x1; zone and faction do not matter: a human sees Grom'gol;
- farther than 0.8 of the radius and no farther than 694.44 yards, on any step: the arrow is there at 690 and gone at 720. This number had already been recorded from Wow.exe for guard marks (`MinimapGossipPoi.ts`);
- there are no arrows over a building image: the inn and Stormwind.

## Tracking

`GetTrackingInfo` returns 13 entries of the `other` category without a single spell; a rogue also has "Poisons" («Яды») after "Food" («Еда»), and a hunter has "Stable Master" («Хозяин стойл») after the flight master. The names come from `MINIMAP_TRACKING_*`, the images from `Interface\Minimap\Tracking\`. One entry is active: turning them all on in a row leaves the last one. The display was recorded for repair, the innkeeper and the flight master; the other entries work the same way by NPC flags but were not recorded separately.

## Bugs found along the way

- The gateway answers 400 to a path without `.blp`, and `MINIMAP_POI_ICONS_TEXTURE` and `MINIMAP_GUIDE_ARROW_TEXTURE` lacked it. The guard mark icons of 3.13 had never been drawn.
- The canvas was 140 pixels at any size on screen. At 1080 lines the frame takes 197 pixels, and the map was stretched. The canvas size is now taken from the real size on screen, once a second or when the size changes.

## What is not closed

- **The ping on the minimap.** Closed 11.11 from the Wow.exe code (`.runtime/re-2026-11-11/minimap/`): the engine does not draw the ping; the stock `MinimapPing` frame draws it on the `MINIMAP_PING` event (the unit, x and y in fractions of the circle's width, 0x0057eb80). `Minimap:PingLocation` (0x0057ed70) sends a packet only in a party or raid and always raises the event for oneself: the server does not return the ping to the sender. `GetPingPosition` (0x0057efe0) computes the last ping from the player's current position. 3.3.5 has no "who placed it" line in the minimap tooltip. In the stock UI the canvas ring is not drawn (`FrameXmlMinimapPing.ts`).
- **The quest mark.** Closed 11.11: 3.3.5 has no quest POIs on the minimap (the icon lists are built from objects, 0x0057f7f0; the POI list is AreaPOI plus four client records, 0x007f6730), so the gold dot in the center of the area was removed. Quest marks on NPCs are in the table above.
- **The spirit healer and AreaPOI with a world state.** 11.11: the spirit healer's mark (0x007f4a00, `SpiritHealerMark.ts`) follows SMSG_DEATH_RELEASE_LOC: icon 8 inside the circle, a landmark arrow up to 694 yards, while the player is a ghost. An AreaPOI with a world state is shown only while the state's value is not 0 (0x00548d10), and the icon is always the first of the record.
- **Gray names inside a building.** This needs an object's membership in a WMO and group (in Wow.exe the object itself holds it, 0x0077f090/0x0077f160); our client has it only for the player. The same rule (0x0057f7f0) hides the dots of objects outside the WMO group the player stands in.
- **Order in the tracking menu.** Spells are placed before the town entries; the test stand has no tracking spells. Their joint state (`spell` and `other`) was not recorded either.
- **Raid.** The second row of `PartyRaidBlips` has the same colors as rings; when they are used was not recorded, so a filled dot is drawn.
- **Arrow limit.** Closed 07.11 from the Wow.exe code 0x007f44a0 (`MinimapGuideArrows.ts`): three arrows for everything together, that is AreaPOI landmarks, the guard mark and the corpse; the lower importance stays, then the nearer one.
- **Icon cutoff at the edge.** An icon is shown while its center is inside the circle. Between 0.67 and 1 of the radius the boundary was not recorded, nor was the threshold between a party member's dot and arrow (0.8 is used, as for landmarks).
