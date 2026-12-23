# Live checks

The single list of what is done but not yet confirmed by the owner in the game. There are no other checklists: the old ones (05.10, 08.10) are in the [archive](https://github.com/MrGreenCheezz/tswow-web-client/blob/a6ea642fe3d524aa127bfb4d2795ab2ddad7a70f/docs/archive/README.md) together with the owner's marks. The number in brackets is an item of the [plan](WORK_PLAN.md).

**How to mark:** `+`, `-` or a couple of words in brackets right in the line. If something does not exist in your game (a class, a dungeon, a second player), skip the line. From the marks I close plan items, fix what was found and remove the checked lines from this file.

Current as of 05.11.2026. The owner's check of 04.11 went through 148 lines, and they are removed; the file with the owner's marks: [archive](https://github.com/MrGreenCheezz/tswow-web-client/blob/a6ea642fe3d524aa127bfb4d2795ab2ddad7a70f/docs/archive/LIVE_CHECKS-2026-11-04.ru.md). The remarks moved into the plan and will come back here as lines once they are fixed.

## 1a. Done from the plan on 12–13.10

- [ ] **Raid pull-outs** (3.24). On the "Raid" («Рейд») tab, pull a group out: the frame shows the members' health and can be dragged.
- [ ] **Help and GM tickets** (3.24). The help button opens the stock window: create, edit and delete a ticket; a GM's reply offers "Issue resolved" («Вопрос решён») and "I still need help" («Нужна ещё помощь»).

## 1l. The owner's remarks of 04.11 (04.11)

The gateway does not need a restart; refresh the page.

- [ ] **The character after a vehicle** (11.02). Get into a catapult, get out, turn the camera with the right button and run around: the model turns with the camera, faces where it runs, and the animations are normal. Try getting out while looking in different directions. If the animations are still strange, describe which ones.
- [ ] **Vehicle icons** (11.02). The first time you get into a vehicle, ability icons appear on all the buttons, even if with a small delay.

## 1m. Model polish (7.62, 04.11)

The gateway has already been restarted; refresh the page. With enhanced graphics the setting "Smoothed models" («Сглаженные модели»), in the section "Shadows and relief" («Тени и рельеф»), turns on by itself. To compare with the previous look, turn it off and refresh the page.

- [ ] **Roundness** (7.62). The Goldshire inn: barrels, jugs and chair backs are rounder, the picture on the wall is intact, posts and fences are not bloated, nothing sticks out or sinks in.
- [ ] **Rocks** (7.62). The rocks of Elwynn: a natural outline, with no ragged edges or holes.
- [ ] **Shadow in the creases** (7.62). Crates and lattice objects are darker inside, but not black.
- [ ] **Creatures** (7.62). Animals and creatures near you: the animations are the same, there are no tears in the body.
- [ ] **Smoothness** (7.62). On the test stand the frame did not get more expensive; in a big crowd it is +4–5%. If the game got noticeably worse, say where.
- [ ] **Light from the forge** (7.63). The Goldshire smithy in the evening: the light from the forges is warm and orange; there are no green or yellow-olive walls and floor. Also look at other places with fire: the inn, camps with campfires.
- [ ] **Entrances by day** (7.63). The Goldshire smithy and inn at noon: the doorway is not blown out to white. On the test stand it is blown out; write how it is in the game.
- [ ] **Volume settings** (7.64). Refresh the page. In a city, turn "Building volume" («Объём зданий») off and on again, then change the lighting level and change it back: walls and pavements keep their volume. Turn "Ground volume" («Объём земли») off, walk a little, turn it on and walk on: the ground has volume all the way. If the depth still disappears, write what you switched before that and where you are standing.

## 1n. Tooltips on objects (7.60, 05.11)

The gateway does not need a restart; refresh the page.

- [ ] **Onyxia's fissures** (7.60). Onyxia's Lair: when you hover, neither the floor nor the area next to it shows the tooltip "Lava Fissure" («Лавовый разлом»), the hand does not appear, and a target behind the fissure is selected as usual. The spots on the floor themselves remain: the original draws them too.
- [ ] **Names without an action** (7.60). An anvil, a forge or a campfire shows its name on hover, and so does a signpost by the road, but the cursor is the ordinary one and a click does nothing.
- [ ] **Quest objects** (7.60). A quest chest or item shows its name only when the quest is in the log.
- [ ] **Ordinary objects** (7.60). Doors, levers, mailboxes, herbs, ore, chests and chairs work as before. If something ordinary stopped responding, write what and where.

## 1o. The gray wall and dungeons (7.61, 05.11)

The gateway does not need a restart; refresh the page.

- [ ] **The opening in the Lair** (7.61). Onyxia's Lair: stand in the middle of the hall facing the far end. The opening with the "teeth" is dark, with no flat gray or beige fill. The hall is visible on the minimap.
- [ ] **Other dungeons** (7.61). Maps built from a single building now follow the same rules as Stormwind: the world outside is not drawn until some passage leads to it. The Deadmines and a couple more dungeons: walls and passages are in place, nothing disappears when the camera turns, the frame is no worse than before. If something is missing, write where and which way you were looking.

## 1p. The buff bar (3.68, 05.11)

The gateway does not need a restart; refresh the page.

- [ ] **Service auras** (3.68). The buff bar has no entries without an icon and with a number instead of a name, including those of the target and of group members. Ordinary buffs and debuffs are in place, and a right click removes exactly the buff that was clicked. Sometimes an icon may appear a fraction of a second later: the client is waiting for the spell's data. If a buff you need is missing, write its name.

## 1q. Short teleports (5.36, 05.11)

The gateway does not need a restart; refresh the page.

- [ ] **A blink without a loading screen** (5.36). A mage's Blink («Скачок»), or another short teleport, in Stormwind and Dalaran, including from the street toward a building: the loading screen never appears, the character stands on the floor and does not fall through it. If the character visibly ignored the keys for a moment, write how long it lasted.

## 1r. Body lean on slopes (6.44, 05.11)

The gateway with this code was built on 05.11; `bat\01` and `bat\03` will start it themselves if it is not running.

- [ ] **Beasts on a slope** (6.44). A wolf, horse, boar or raptor on a slope: the body follows the slope, the hooves are at the ground, and across the slope it stays upright. A kodo, spider, crab or basilisk also leans sideways. Humanoids stand upright, as before. Where a slope turns into level ground the body straightens smoothly, in a fraction of a second.
- [ ] **Mounted** (6.44). On a ground horse on a slope, the horse leans and you lean with it. On a bridge or a ramp in a city there is a lean too, following the bridge itself and not the ground under it.

## 1s. Spell marks on the ground (6.45, 05.11)

The gateway with this code was built on 05.11; `bat\01` and `bat\03` will start it themselves if it is not running.

- [ ] **A mark follows the terrain** (6.45). Flamestrike («Огненный столб»), Blizzard («Снежная буря»), Consecration («Освящение») or Frost Nova («Кольцо льда») on a slope and on uneven ground: the circle lies on the ground instead of hanging flat, and follows the terrain.
- [ ] **Indoors** (6.45). The same on the floor of a building or a dungeon, for example the burning ground at a boss: the mark lies on the floor. There may be stretched stripes on the wall next to it: Wow.exe has them too.
- [ ] **What takes no mark** (6.45). There is no mark on barrels, tables and other small models, on a pier or on creatures, as in Wow.exe. Compare if you notice a difference from the old client.

## 1t. Done on 06.11

The gateway with this code was built on 06.11; `bat\01` and `bat\03` will start it themselves if it is not running; restart a running one (`bat\11`).

- [ ] **Plaques and books** (3.69). Right-click a sign, a memorial plaque or a book on a stand (for example the plaques at the entrance to Stormwind or the books in the libraries): a reading window with the text opens, the pages turn, the paper or stone background is as in the original. From afar (more than 5.5 yards) it does not open.
- [ ] **Under lava and slime** (7.65, 7.10). The camera under lava (Onyxia's Lair near the entrance, Molten Core, Searing Gorge): the view is orange, not blue. Under slime it is green. If the fog density differs noticeably from the original, write.
- [ ] **Beams over loot** (6.41). The beams over bodies are slightly taller and brighter than before; for an elite they are noticeably bigger, for rares and bosses bigger still, and for a large boss the beam rises above the body. If it became too bright or is still hard to notice, write.
- [ ] **Trees in flight** (7.58). Fly over a forest and look ahead and down: a tree at the lower edge of the frame does not disappear while its crown is visible.
- [ ] **The sky of Dalaran** (7.59, an answer is needed). The flat 2D effects in the sky did not appear for me (Runeweaver Square, noon). If you see them again, take a screenshot and write the time of day and where you stood.
- [ ] **Onyxia does not fall asleep** (6.43). Before the fight she lies down. After the first hit or the first step she gets up and does not lie down again until the end of the fight. The same goes for other sleeping or sitting creatures when they are attacked. If she still sinks below the floor or looks at the ground, write in which phase (on the ground, takeoff, in the air, landing).
- [ ] **Frequent jumps** (6.42). Hold the space bar or press it right at each landing, standing and running, on foot and on a horse: each jump starts with its own push-off (JumpStart), the character does not freeze in the flight pose between jumps, and the landing does not keep playing over a new jump. Also watch another player or a bot who jumps often. If the fault is still there, describe what you see: which pose, standing or running.
- [ ] **Sliding along walls** (2.12). Run into a wall almost head-on, slightly at an angle, in both directions: the character slides along it instead of stopping dead. Check on the smooth walls of Stormwind, at columns and corners of buildings, on rocks. The character must not pass through walls or jitter against them. If it gets stuck or falls into a wall somewhere, write the place.
- [ ] **Entering the world by the realm list** (10.27). Log in as usual, in the browser and in the app: the world opens, the characters are in place. The gateway now connects to the world address from the list sent by the login server, not to its own `WORLD_HOST`. If entering the world stopped working, and works again with the line `WORLD_FROM_REALMLIST=0` in `.env`, write: it means the login server gives the gateway an address that the gateway cannot reach.
- [ ] **Combat text** (3.01). Turn on combat text in the interface options (Combat («Бой») → "Combat Text" («Текст боя»), show damage taken, healing, effects). In combat the following appears above the character:
  - damage taken;
  - "Dodge" («Уклонение»), "Parry" («Парирование»), "Miss" («Промах»);
  - healing with the healer's name;
  - mana and rage gains;
  - the start and end of effects;
  - "Unknown" («Неизвестно») instead of the name of a healer the client does not know yet;
  - reputation gains with the faction's name;
  - honor for defeating a player and for a quest, arena points for a quest;
  - the name of your effect that was dispelled or stolen;
  - "Interrupted" («Прервано») with the name of your interrupted spell;
  - extra attacks (for a rogue, from the sword specialization);
  - damage you took for someone else (for example, under a paladin's "Divine Sacrifice" («Божественная жертва»));
  - the name of an ability that lit up on the bar (after a dodge, a parry, at the target's low health).

  If you use MSBT, look there as well. If some message does not appear or appears one time too many, write which one and in what situation.
- [ ] **Heirlooms** (3.12). Hover over an heirloom (the quality "Heirloom" («Фамильная вещь»)): at a vendor, in a bag, on the character and on an inspected player.
  - Stats, armor and weapon damage match the character's level, and on an inspected player, that player's level.
  - At the bottom there is the line "Requires Level: 1 – 80 (N)" («Требуемый уровень: 1 – 80 (N)»), where N is the level the numbers are shown for.
  - With Shift, the comparison with the equipped item shows the difference for an heirloom too.
  - On ordinary items the white stats now go in the order "strength, agility, stamina, intellect, spirit", as in the original.

  If a number differs from what the item gives on the character, write the item and the level.
- [ ] **Random properties** (3.12). Hover over an item with a random suffix ("…of the Monkey" («…обезьяны»), «…со знаком …») in a bag, on the character, in the loot window and through a chat link:
  - the name has the suffix;
  - under the sockets there are white lines of its stats with numbers, without "$i";
  - at a vendor and in a quest reward such an item shows a green "<Random enchantment>" («<Случайное заклинание>»);
  - with Shift, the comparison with the equipped item shows the difference for such items too;
  - the suffix is also present in the windows: loot and roll, trade (your side and the other one), mail (the attachment, the subject and invoice of an auction letter, your own letter), auction house (the list, the sell slot, the message "You won the auction" («Вы выиграли торги»)), vendor buyback, socketing; a link from these windows shows the same numbers in chat as the item itself.

  If a number in a line does not match what the item gives on the character, write the item's name.
- [ ] **The minimap tooltip** (3.13, 07.11). Hover the mouse over a dot on the minimap: a quest giver ("!" or "?"), a group member, an NPC while tracking (for example, innkeepers). A tooltip with its name in gold appears next to the cursor; if there are several dots under the cursor, each name is on its own line. Hover also over an arrow at the edge of the map (a city, a guard's mark, your corpse): the name appears only when the cursor is almost at its center. When the mouse leaves the dots, the tooltip disappears.
  - An undiscovered flight master, for example in Northrend, is now visible on the minimap with its own icon. With "Colorblind Mode" («Режим для дальтоников») on in the interface options, there is the line "<Flight Master>" («<Распорядитель полётов>») under its name.
  - When tracking "Profession Trainers" («Учителя профессий»), the trainer's title is visible under the name, for example "<Tailoring Trainer>" («<Учитель портняжного дела>»).
  - There are no more than three arrows at the edge in total: cities, the guard's mark and the corpse together.

  If the tooltip does not appear or names the wrong thing, write what you hovered over.
- [ ] **Addons and autocomplete** (3.18, 07.11).
  - Third-party addons (MSBT, AnyIDTooltip) work as before: `/msbt` opens the settings window, and the addon's version is in its place there.
  - In the mail window, in the "To" («Кому») field, the names of friends and guild members are suggested as before.

  If an addon reports an error about an empty version or dependencies, send its text.
- [ ] **Thorns** (3.01). Hit someone who is under "Thorns" («Шипы») or a similar damage shield, or let someone hit you under such a shield. The number for the shield's damage appears above the one who struck, not above the shield's owner, and in the combat log the damage goes from the shield's owner to the one who struck.
- [ ] **Preloading in a long game** (10.22). Play for half an hour or more in a row, moving between zones. New places must stream in as fast as at the start of the session. Before, the background preparation of models stopped after 5 minutes of play.
- [ ] **The class of a distant member** (9.05). In a group or raid, when a member is far away and out of sight:
  - the raid window (Social («Общение») → Raid («Рейд»)) shows their class;
  - their dot on the minimap is colored by class;
  - a female member's class is in the feminine form (for example, "Priestess" («Жрица»)).
  - in an arena team's roster (PvP → Arena («Арена»)) a female member also has the feminine form, if you have already seen her in the game.

  Before, distant members had an empty class, and the forms were always masculine.
- [ ] **The green "!"** (5.28). Approach a flight master the character has not talked to yet, for example in Northrend. There is a green "!" above it instead of nothing. After the conversation, when the flight point is discovered, the mark disappears. If the flight master has a quest, the quest mark is shown instead of the green one.
- [ ] **Riders** (12.13). Look at mounted players and NPCs: in Stormwind, in Dalaran, bots on mounts. The rider sits in the saddle and sways together with the horse. The rider does not lag behind the saddle by a frame, does not jitter, does not hang in the air. The cloak and weapons are in place. If something is wrong, write which mount and in which movement: standing, running, jumping, turning.
- [ ] **Mounting the interface live** (12.19, an answer is needed).
  1. Enter the world in the browser (`bat\01`) and wait until the interface appears.
  2. In the developer console (F12 → Console) run `copy({ ...frameXmlWorld().numbers, fonts: frameXmlWorld().fonts.wait })` and paste the result into a message.
  3. Write by eye how many seconds the loading screen stayed and whether there was a moment after it when the world was visible without the interface.
  4. Later in the same session, teleport to another map (a portal, a dungeon): the loading screen must behave as before.
  5. Open each of these windows once: friends (the tabs "Ignore" («Чёрный список») and "Who" («Кто»)), mail ("Send Mail" («Написать письмо»)), the dungeon finder, a conversation with any NPC, bank, stables, loot from a mob. Expected: everything as before except one thing: in a conversation with an NPC the knob of the scroll bar on the right is now visible even with a short greeting (the arrows are disabled); that is how the original does it, according to the code of Wow.exe. In the bank, the stables and the loot window, icons may appear a frame later than the window on the first opening. If a scroll bar or tabs look different from before the update anywhere else, write in which window.
  6. (12.25, 10.12) Hidden windows are now built on first opening, not on entering the world. Open once each window you use: character, spells, talents, quests, friends, bags, map, mail, auction house, vendor, bank, the Esc menu. Expected: each opens as before, with its background and icons; for friends and the auction house, part of the background may appear a moment later on the very first opening. Write if a window noticeably stutters on first opening, stays without a background, or if one window covers another differently from before.

  On 09.12 the cause was found on the test stand and fixed: the mount paid a game frame for every 8 ms of work, and 27 files of the stock addons went one at a time. On the test stand with a busy frame: 17.7 s → 5.0 s. Restart the gateway before the check (`bat\11`): the fix is in it too. By the owner's decision the loading screen now waits for the interface. Expected: when the ground is loaded, the text under the bar is "Loading the interface…" («Загрузка интерфейса…»), the screen is taken down straight onto a ready interface, and all of it is noticeably shorter than 19 s. If the interface has not come up in 20 s, the screen is taken down without it; if it is still long, the numbers from step 2 will show what is left. The second fix of 09.12 (the tail of the mount): the windows' checks run in one render pass instead of a pass per change, and the interface fonts are requested in advance, so the page is built with them already there. On the test stand, in two steps: the mount without a game 3.69 s → 3.04 s and then 3.69 s → 2.83 s in another pair of runs, with a busy frame 5.76 s → 5.24 s and then 5.65 s → 4.65 s. What is on the screen after the mount and in 32 open windows matched the previous state, except the knob in the NPC conversation (step 5). The third fix, 10.12 (12.25): on entering the world the page builds only what is visible, 1.4 thousand elements instead of 24.7 thousand; a hidden window is built on first opening, and its pictures are requested in advance, in the first second after the mount. On the test stand the mount without a game went 2.42 s → 1.62–1.68 s; the settled picture of 32 windows matched the previous one (step 6). The gateway does not need a restart for this fix.

## 1u. Done on 11.11

The gateway with this code was built on 11.11: restart a running one (`bat\11`); one that is not running will be started by `bat\01` and `bat\03`. The lines marked "gateway" will not work without a restart.

Weapons and attacking (5.05, 1.14):

- [ ] **Weapons after the attack is stopped**. Hit a mob and stop attacking: the weapons stay in the hands, as in the original, and are not put away at once. Start attacking again: the character does not sheathe and draw the weapons anew.
- [ ] **Weapons are put away by themselves**. After a fight, loot a body, mount a horse, go into water and swim, or sit down (X): in each case the weapons are put away without the Z key. On a chair the weapons stay out. Start a spell with a cast bar (for example "Fireball" («Огненный шар»)) with weapons in hand: the weapons are put away. Strike again: the blade is drawn. If weapons stay in the hands too long somewhere, or are put away when they should not be, write after which action.
- [ ] **Weapons and spells** (gateway). After a fight, use a spell with a hand gesture (a bandage, any instant spell with an animation): the weapons are put away at the moment of the gesture. An ability that strikes with the weapon (for example "Sinister Strike" («Коварный удар»)) does not put the blade away, and there is no extra flicker of the sheath. During a channeled spell, start auto-attacking: the blade is drawn, and the channel does not hide it.
- [ ] **The bow does not flicker**. As a hunter, turn on auto shot and switch targets with Tab: the bow is not put away and drawn again. With the bow put away, press "Arcane Shot" («Чародейский выстрел»): the character draws the bow.
- [ ] **A spell while mounted**. On a ground horse, press a spell or "Auto Shot" («Автоматическая стрельба»): the character dismounts and casts. On a flying mount in the air: the character does not fall, and the red line "You are mounted" («Вы находитесь на средстве передвижения») appears at the top. In the options turn off "Auto Dismount" («Автоматически спешиваться»): on the ground the spell is refused too. Turn on "Auto Dismount in Flight" («Спешиваться в полёте»): in the air the character dismounts.
- [ ] **Range with a talent**. As a hunter with the talent "Hawk Eye" («Зоркий глаз»), the "Melee/ranged combat" mode («Ближний/дальний бой») shoots from the range extended by the talent.
- [ ] **Orange "Unfriendly"** («Неприязнь»). Select an NPC of a faction the character is "Unfriendly" with: the name background in the target frame is orange, not yellow.
- [ ] **The auto shot button**. As a hunter, turn on "Auto Shot" («Автоматическая стрельба»): the button is highlighted while the shooting goes on, and the highlight goes out after it is turned off.

Spell refusals (3.47):

- [ ] **Refusal texts**. A heal on a target at full health: at the top, "You are already at full health" («Вы уже абсолютно здоровы»). As a warrior without rage, press an ability: "Not enough rage" («Недостаточно ярости»). Order a pet's spell on a distant target: the refusal line has no "Pet:" prefix («Питомец:»).

Action buttons (3.57, gateway):

- [ ] **Death knight runes**. Spend both blood runes: "Plague Strike" («Удар чумы») and "Blood Strike" («Кровавый удар») on the bar turn blue until a rune comes back; with a death rune ready the button stays normal.
- [ ] **A flying mount outside the flying zones**. In Elwynn Forest, in Dalaran or in Wintergrasp the button of a flying mount is gray. In Outland, and in Northrend with "Cold Weather Flying" («Полёты в холодную погоду»), it is normal; in Northrend without that skill it is gray.

Tooltips (4.04, 3.43):

- [ ] **A distant group member**. In a group, hover over the frame of a member who is far away: level, race and class are visible, with their zone below. A member who left the game has the line "Offline" («Не в сети») and nothing else.
- [ ] **The threat icon**. Turn on the threat warning, hit a creature and hover over it: in the last line "N% Threat" («N% угрозы») there is a colored icon on the left (gray, yellow, orange or red), and the text of the line is shifted to the right.
- [ ] **Pet abilities** (gateway). As a hunter, use "Beast Lore" («Знание зверя») on a tameable wolf: after "Tameable" («Приручается») there is a line of abilities (for example "Bite, Furious Howl, Growl" («Укус, Неистовый вой, Рык»)). An untameable creature does not have it.
- [ ] **Spell numbers by level** (gateway). A mage of level 5 and above: "Fireball" («Огненный шар») rank 1 in the spellbook deals "16–25 damage" («16–25 ед. урона»), at level 1 "14–22". With a talent for a percentage of damage, the numbers in the tooltip grow by that percentage.
- [ ] **Stacks in a debuff's tooltip**. Three stacks of "Sunder Armor" («Раскол брони») on a target: the debuff's tooltip says "Armor decreased by 12%" («Броня ослаблена на 12%»), not by 4%.
- [ ] **A quest for reputation or money**. While the quest's condition is not met, the quest item is shown in the tooltip of the creature needed; once it is met, the line disappears.

The login screen (1.19, 3.46, 10.28):

- [ ] **Forbidden names** (gateway). On the character creation screen enter the name "Focus": the refusal "That name is reserved" («Это имя зарезервировано») comes at once, without the server's answer. An ordinary name passes as before. If the client refused a name that the original game accepts, write that name.
- [ ] **The addon list per character** (gateway). On the character selection screen press "AddOns" («Модификации»), choose one character in the list, untick an addon, press "Okay" («Окей»), and enter with that character: the addon is not loaded. For another character it is on. With "All characters" («Все персонажи») the tick of such an addon is gray.
- [ ] **Windowed mode on the login screen**. "Options" («Настройки») → "Video" («Видео»), untick "Windowed Mode" («Оконный режим»), "Okay" («Окей»): the page goes full screen. Tick it again: back to a window. If it does not work in the browser, and not in the game either, write which browser and what happens on the press.

Transports and vehicles (11.01, 11.02):

- [ ] **Elevators and platforms as before** (gateway). Ride the familiar elevators (Undercity, Thousand Needles, Thunder Bluff) and the Deeprun Tram: they move and stop where they did before, and the character does not fall through. The path's offset is now rotated the way the original does it; if some platform went the wrong way, write which one.
- [ ] **A rotating cabin** (gateway). A platform that turns while moving in the original: the cabin turns together with the path, and the character on it turns with the cabin and does not slide off.
- [ ] **The camera of a vehicle passenger**. Get into a vehicle as a passenger and ask the driver to turn: the camera smoothly catches up with your seat instead of jumping with it.
- [ ] **Leaving a vehicle**. Get out of different vehicles: ordinary seats exit along an arc, as before. If the character started leaving with a jerk somewhere, write which vehicle and which seat.

Battlegrounds (3.24, gateway):

- [ ] **The battleground list**. The PvP window (H) with a level 80 character: "Random Battleground" («Случайное поле боя») first, then the battlegrounds by ascending minimum level, all available. With a low-level character: only the battlegrounds with a fitting level bracket are visible, and there is no random one.
- [ ] **The holiday battleground**. On a "Call to Arms" weekend («Призыв к оружию»): the holiday battleground has a note about the weekend, and after the window is reopened it stands second. If the server does not show the holiday, skip this.

Minimap (7.57, 3.13):

- [ ] **A ping on the minimap**. Click the minimap: the stock ping (a rotating circle) appears at the click and goes out after 5 seconds. In a group your companion sees the ping too, and you see theirs. There are no golden quest dots on the minimap any more, as in the original; the "!" and "?" marks of NPCs remain.
- [ ] **The spirit healer on the minimap**. After death, release the spirit: there is an icon at the graveyard, on hover "Spirit Healer" («Целитель душ»); from afar there is an arrow on the rim. After resurrection the icon disappears.
- [ ] **Icons by world state**. In Wintergrasp the icons of towers and workshops are visible on the minimap once the server has sent their state.

Movement and hovering (5.04, 5.16, 5.17, 4.15):

- [ ] **Other players without hitches** (a second player is needed). The second character runs in zigzags and stops abruptly: their figure does not jerk back or jump ahead, but softly arrives where they stopped.
- [ ] **An NPC too far away**. Right-click a vendor from about ten paces: the line "You need to be closer to interact with that target" («Чтобы взаимодействовать с выбранной целью, вы должны подойти поближе») appears at once, without a waiting window. Up close the window opens. If some NPC stopped opening from the usual distance, write which one.
- [ ] **Tab from a vehicle**. In a vehicle with a separate gunner's seat, when there are no enemies around the vehicle itself but there are some in front of the gunner: Tab selects the enemy in front of the gunner.
- [ ] **Cursors** (gateway). The cursors over a vein, an herb, a chest and an NPC are the same as before; confirmation windows (for example, binding an item when equipping it) behave as in the original when the cursor changes.

## 1v. Done on 11.11, the third wave

No gateway restart is needed for this section; it is enough to refresh the page or restart the app (`bat\03` has been rebuilt).

Windows with models (6.18, 3.21):

- [ ] **A live model in the character window**. Open the character window (C): the character in the window stands and breathes and is not a frozen picture. The arrows under the model turn it, and it steps with its feet; let go, and it stands again. If the model became smaller, larger or shifted against the previous picture, or if parts that were visible before are missing, write or take a screenshot.
- [ ] **The model follows the gear**. With the window open, equip or remove an item (for example, a chestpiece): the model changes at once. Hide the helm in the options: the helm disappears in the window too.
- [ ] **Pet and inspection**. As a hunter or a warlock, the "Pet" tab («Питомец»): there is a live pet in the window, and the arrows turn it. Inspect another player: the inspection window shows their model.
- [ ] **The cost of the window**. Close the character window: the frame rate is the same as before it was opened.

Camera (5.14, 5.33):

- [ ] **Smart pivot** (on by default, as in the original). Lower the camera to the ground and pull the mouse up: the camera stays in place, and the view rises to the sky. Pull down: first the view returns, then the camera goes up. If the camera started to behave in an unfamiliar way, this is why; the tick "Smart Pivot" («Умный поворот») in the camera options turns it off.
- [ ] **Following the terrain**. Tick the box and run uphill and downhill: the camera smoothly, over a few seconds, tilts up when going uphill and down when going downhill, no more than 20°. Turn it off: the camera returns.
- [ ] **Head bob**. Tick the box, go to the first-person view and run: the view sways slightly in time with the steps and settles when you stop. There is no sway while mounted, in water or in a jump.
- [ ] **Camera and water**. On a shore with your back to a lake, lower the camera: it stops above the water instead of going under it. Dive and surface: each time the camera softly nods to a small downward tilt. At the surface the camera's pivot point is above the water; under water it is below it.

Combat and spells (5.05, 1.14, 3.47, 3.68):

- [ ] **Sitting and without a weapon**. Sit down (X) and press a spell: the character stands up and casts at once. Take off the bow and press "Auto Shot" («Автоматическая стрельба»): a refusal about equipment. Dead or as a ghost, press a spell: the refusal "You are dead" («Вы мертвы»).
- [ ] **The selection circle**. Select a creature with the "Unfriendly" («Неприязнь») standing: the circle under it is orange, not yellow. The circle under a corpse is gray.
- [ ] **An item in a macro**. A macro of the lines `#showtooltip` and `/use Hearthstone` (`/use Камень возвращения`) with the "?" icon on the bar: the button shows the stone's icon, on hover the stone's tooltip, and after use the cooldown runs. Without `#showtooltip` the tooltip has only the macro's name. A `/use` macro with a potion shows the number of potions on the button; when there are none, the button is gray.
- [ ] **Buff order**. When the character already has other people's buffs, cast your own: it goes first in the row, not to the end.
- [ ] **A yellow refusal line**. An ability that requires the weapon sheathed or drawn, when it is in the other state, writes a yellow line without the error sound.

Other players, Tab, the spirit healer (5.04, 5.16, 5.25):

- [ ] **A player without a connection** (a second player is needed). The second player runs and loses the connection or closes the client on the run: on your screen their character runs on for about half a second, slows down smoothly and stops after about a second and a half, without a two-second run and a hitch.
- [ ] **Tab from another faction's vehicle**. At the controls of the other faction's vehicle, Tab picks the vehicle's enemies, not the player's.
- [ ] **The spirit healer on a battleground**. After dying on a battleground, right-click a spirit whose countdown is already running: the window with the timer closes and opens again. A click on another spirit moves the queue to it.

Addons from the game (3.46):

- [ ] **Turning an addon off by command**. In the game, `/run DisableAddOn("AddonName")`, then `/reload`: the addon is not loaded. On the character selection screen, in "AddOns" («Модификации»), it is off for this character and on for the others.

Vehicles (11.02):

- [ ] **A projectile hits a target on its way**. In a siege vehicle, shoot so that the arc passes through an enemy vehicle halfway: the damage goes to the vehicle on the way, not to the aimed point. A shot that misses everyone flies as before.

## 1w. Done on 11.11, the fourth wave

Only the line marked "gateway" needs a gateway restart; for the rest it is enough to refresh the page or restart the app (`bat\03` has been rebuilt).

Water, lava and light (7.31, 7.65, 7.15):

- [ ] **Fel and lava without squares**. Shadowmoon Valley, the lake of green fel, seen from above: there are no squares along the grid, the pattern is larger (about 16 yards) and slowly drifts in one direction. The same for the lava of Searing Gorge. The liquids inside buildings (Onyxia's Lair, Molten Core) were not changed.
- [ ] **Ordinary water**. A lake, a river, a sea: the water pattern is four times larger than before and the animation is slightly slower: this is how it reads from Wow.exe. If next to the original it looks different or worse, write or take a screenshot.
- [ ] **Fog under lava and in the ocean**. Onyxia's Lair, with the camera in the lava near the entrance: the orange fog is denser right at the camera, and nothing is visible beyond 27 yards. Dive deep in the ocean: it gets darker, but the visibility range does not shrink.
- [ ] **The light of death**. Die and release the spirit in Stormwind: the gray light turns on at once, without a two-second transition, and is the same as outside the city. After resurrection the ordinary light also comes at once.

Chairs, doors, falling (7.24, 6.03, 6.07, 6.05, 6.20):

- [ ] **Sitting on a chair**. Sit on a low, a medium and a high chair or a bench (an inn): the character sits on the seat and does not hang above it.
- [ ] **Standing at a step**. Stand right next to a low step or a bench and do not move: the character does not hop onto it by itself. One step forward, and it climbs as before. On an elevator and on a ship's deck you stand as before. If somewhere the standing character ended up ankle-deep in the floor or in an object, write where.
- [ ] **Doors and chests**. Open and close a door or a gate (the gate of Onyxia's Lair): it opens once and stands open without twitching; one closed in the middle of opening goes back from the same place. A chest is closed until it is opened.
- [ ] **Veins and herbs**. Mine a vein or pick an herb: before disappearing it plays its animation instead of vanishing instantly. If an object stayed after gathering and does not disappear, write which one.
- [ ] **The end of flight in the air**. On a flying mount, dismount high in the air: there is no jump start, and after half a second the character falls.
- [ ] **A drowned body**. Die in deep water: the body lies in the drowned pose, not in the ordinary death pose.
- [ ] **Jumping and loot**. Open loot and press jump: the loot window closes.
- [ ] **A mount's trick in the air**. On a ground mount, jump off a ledge and in the air, without holding direction keys, press jump: the mount does its trick.

Spells and particles (6.12, 6.13, 6.11, 6.15):

- [ ] **A projectile's launch point** (gateway). Spells with a projectile cast by NPCs and players: the projectile flies out of its own point (from the chest, from the ground, above the head), not always from the hand. If some familiar projectile started flying from a strange place, write the spell.
- [ ] **An aura's beam**. An aura with a beam from another player or an NPC (a binding beam): while the aura is on, the beam runs from its caster to you, and it disappears together with the aura.
- [ ] **The glow in "Stealth"** («Незаметность»). A rogue with an enchanted weapon goes into "Stealth": the smoke and sparks fade together with the body, while the bright glow of the enchantment stays bright. This is how the original reads from a reconstruction of its code; if in Wow.exe it fades too, write.
- [ ] **Particles at night**. At night, on an NPC or a mount with effects: particles without a glow of their own darken together with the surroundings.
- [ ] **Particle density**. "Video Options" («Настройки видео») → "Effects" («Эффекты»): move "Particle Density" («Плотность частиц») to the minimum near a campfire or in combat: there are noticeably fewer sparks and less smoke. At the maximum it is as it was.

Interface (3.41, 3.23, 5.28, 7.57, 3.25, 4.16):

- [ ] **The mana of the dead**. Hover over the corpse of a mob with mana, or select it: the mana bar in the target frame is empty. For a dead group member and for yourself the mana is visible.
- [ ] **Merchandise in the hand**. Take a vendor's item on the cursor and press a button on the action bar: the button fires, and the item stays on the cursor. A click on the vendor's row with the same item on the cursor lets the item go.
- [ ] **An item's pages**. A plaque or a book with pages: the pages are shown.
- [ ] **A double click on the minimap**. In a group, click the minimap twice quickly: a ping is placed on each click.
- [ ] **The dungeon reward**. Complete a random dungeon to the end: the chat has the lines "Experience gained: …" («Получено опыта: …») and "Received: …" («Получено: …») (money).
- [ ] **Settings and Wow.exe**. With a character that has also been played in Wow.exe, change a setting here and log into Wow.exe: its character settings are in place. A setting changed here is kept in this browser.

Macros and Wow.exe (5.37):

- [ ] **A decision on the format**. An empty macro slot and a slot with our former JSON are now written in the Wow.exe format. Confirm, or write who else needs the JSON.
- [ ] **Macros from Wow.exe are visible here**. Create two macros in Wow.exe (a general one and a character one) and enter here with that character: in the macro window (`/macro`) they have the same names, icons and text. The former Wow.exe macros on this account had been overwritten earlier; an old copy remains only in the client's `macros-cache.old`.
- [ ] **A change does not break Wow.exe**. Change the text of one macro here and create a new one, then log into Wow.exe: all the macros are in place, the changed one has the new text, the new one is in the list, the icons are the same.
- [ ] **Macros made only here**. They are in place; after any change they are visible in Wow.exe too.
- [ ] **Macros of different characters**. With character A create a character macro, then enter with character B in the same browser: B does not have A's macro.
- [ ] **Deleting in Wow.exe**. In Wow.exe delete all the macros of a character and enter here with it: the window is empty, the old ones do not come back.
- [ ] **A character macro on the bar**. In Wow.exe put a character macro on the bar: here the same button has the same macro, and pressing it runs it. And the other way around: one placed here is visible on the button in Wow.exe. A button placed here earlier works as before.
- [ ] **Macro order**. In the macro window they go alphabetically; a renamed one moves to its place and stays selected.

Vehicles and combat (5.32, 6.43):

- [ ] **A vehicle and the one boarding it**. If you meet a vehicle that plays its own animation on boarding (the data has two such seats): while the animation runs, the vehicle is turned toward the one boarding.
- [ ] **Onyxia**. If in the fight she does not look at the tank, the original draws it that way too, as long as the server keeps her in the sleeping pose. If she lies down to sleep on the ground again, note after what (a hit, a spell, takeoff, a change of target).

## 1x. Done on 15.11

The gateway was rebuilt and started on 15.11 with this code. The lines marked "gateway" need the gateway of this build (`bat\10`, `bat\01` or `bat\03` will start it themselves); for the rest it is enough to refresh the page or restart the app.

Account data and Wow.exe (5.37):

- [ ] **The keys are the same**. Enter with a character whose bindings have already been changed in this client: the keys are the same. Change one key, then log into Wow.exe with the same account: this key is the same there, and the other Wow.exe keys are in place.
- [ ] **Other keys are not lost**. In Wow.exe, bind a key to a raid marker and to a mouse button; here change any other key; in Wow.exe the marker and the mouse are in place.
- [ ] **Character bindings**. In Wow.exe turn on "Character Specific Key Bindings" («Привязки персонажа»), bind a key and save; here this character has the same key, another one does not. Here untick the box and press "Okay" («Окей»): in Wow.exe the character has the account's shared keys again.
- [ ] **Stock settings are shared with Wow.exe**. Turn on auto loot and nameplates over friendly units here; in Wow.exe they are on too for this account and character, and its other settings are in place.
- [ ] **Settings follow the character**. Change the graphics quality and other settings here, then enter with the same character in the app (or in another browser): the settings are the same.
- [ ] **The first entry after the update**. The first entry with a character whose settings were stored by this client before: graphics and the rest are as they were, nothing was reset.
- [ ] **Tracking and zoom**. Track a quest and change the minimap zoom in Wow.exe; enter here: the quest is tracked, the zoom is the same. And the other way around.
- [ ] **The button of a deleted macro**. In Wow.exe delete a macro that was on the bar; enter here: this button is empty, and pressing it does nothing (before, another macro could fire).
- [ ] **Two accounts in one browser**. The first one's general macros do not appear for the second one, not even for a moment on entry.
- [ ] **Changing the character without a reload**. Character A: turn on "Block Trades" («Отклонять предложения об обмене») here. Enter (without reloading the page) with character B, for whom it was not turned on: for B it is off, and in Wow.exe it is off for B too.
- [ ] **Defaults after the update**. A character that played here before the update: enemy nameplates are in place, as they were. A new character: enemy nameplates are off (V turns them on), as in Wow.exe. For both, all spell ranks are visible and the loot window opens at the cursor, until you change that in the options (these are Wow.exe's account-wide defaults).

Tooltips and spell costs (3.43, 3.57; gateway):

- [ ] **Shiv** («Отравляющий укол»). A rogue with a dagger in the left hand: hover over "Shiv": the cost is 20 + weapon speed × 10 (a 1.8 s dagger is 38 energy); take the weapon off the left hand: 40.
- [ ] **Call of the Elements** («Зов Стихий»). A shaman: lay the totems out on the totem bar and hover over "Call of the Elements": the cost equals the sum of the four totems' mana; when mana is short, the button turns blue.
- [ ] **Health Funnel** («Канал здоровья»). A warlock: hover over "Health Funnel": the cost line looks like "N plus M per second" («N плюс M в секунду»).
- [ ] **Distracting Shot** («Отвлекающий выстрел»). A hunter of level 12–19 with a bow: "Distracting Shot" rank 1 has a number in its description, not a formula.

Minimap and objects (3.13, 4.15, 5.25):

- [ ] **Objects inside buildings are gray**. Stand in the street by an inn that has an NPC with a "!" inside: its icon on the minimap is dimmer than the others, and its name in the tooltip is gray. Go inside: the icons of the NPCs outside disappear, and the "!" inside becomes normal. If it was not like that in the original, write where.
- [ ] **"You are too far away"** («Вы слишком далеко»). Right-click a mailbox or a door from afar: "You are too far away." («Вы слишком далеко.») in the middle of the screen.
- [ ] **Two spirit healers**. On a battleground, as a ghost, approach two spirit healers at once: the one that came into view later is chosen.

Models in windows and on the login screen (6.18, 6.14):

- [ ] **The character window**. With the weapon sheathed, the weapon is on the back or at the belt, the helm and shoulders are visible; draw the weapon and reopen the window: it is in the hand, the fingers are closed; the enchantment glows.
- [ ] **Inspection**. Inspecting a geared player: the helm, shoulders and weapon are visible.
- [ ] **The dressing room**. The weapon tried on is in the hand, a shield is on the arm, a bow is in the left hand.
- [ ] **Character selection**. A dead one is pale blue, translucent, with small lights at the feet; an enchanted weapon glows; the weapon appears together with the figure, and the fingers close and the glow lights up a little later.
- [ ] **Character creation**. Nobody has a helm; the rogue has no throwing knife; the hunter has a gun in the right hand or a bow in the left, without an axe.

Vehicles, elevators, mount (11.02, 11.01, 6.20):

- [ ] **The stone lands on the target** (gateway). On a catapult or a demolisher (Wintergrasp), shoot so that the stone passes through an enemy vehicle or player: it stops at the target, and the flash and the cloud of the impact appear at the place of the hit at once, not later at the aimed point.
- [ ] **The rider repeats the vehicle**. If you meet a vehicle with the seats 2903, 2906, 2963 or 3886 (Vehicle 328, 332, 370): the rider moves with the vehicle's own animation, without poses of their own; after leaving it or dying, they are in their own pose again.
- [ ] **A tilted cabin**. Stand on cabin 194301 or 194303 while it turns: the character and other players stay on the cabin's floor and tilt together with it; a click on the turned cabin hits the model itself.
- [ ] **A mount's trick in water**. Ride into water waist-deep and press jump: nothing happens; in the shallows and on land the mount does its trick.

Spells and particles (6.12, 6.11, 6.15):

- [ ] **Where a projectile comes from**. NPCs that cast a spell without a cast animation: the projectile flies out of the hand or of the model's spell point. If a projectile flies from a strange place (the feet, the model's center), write which spell.
- [ ] **Smooth transparency**. A creature that changes its appearance to a translucent one or back: the transparency changes smoothly over about a second, not in a jump.
- [ ] **Particles as before**. Campfires, smoke, spells: the effects have not gained empty rectangles, and nothing has disappeared. If something has, write where.

Camera (5.14, 3.11, 5.33):

- [ ] **The camera and the water line**. Turn off "Camera above and below water" («Камера над и под водой»). Swim at the surface and slowly move the mouse up and down so that the camera crosses the water: it never stays "half in the water" with a line across the screen, but jumps over the surface.
- [ ] **Water in buildings**. Turn the option back on. Stand dry by a pool or a canal inside a city with your back to the water and look up: the camera stops above the water and does not dive under it.
- [ ] **Swimming with the right button**. Swim along the surface with the right button held and look slightly down (less than 18°): the character swims along the surface and does not dive. Lower the view more steeply: it dives.
- [ ] **The camera under fear**. Get feared: while the character runs around, the camera does not spin with its every turn but keeps its direction, and after half a second it smoothly moves behind the character's back.
- [ ] **The camera by a slope**. Stand with your back to a steep slope and walk backward, then step forward: the camera at once stands in front of the slope, without going into the ground, and then slowly (about two seconds) moves back.

Combat (5.05):

- [ ] **Other units' weapons during a cast**. An NPC with weapons in hand that casts a spell in combat: for the time of the cast the weapon goes to the back or the belt, and afterward it is in the hand again at the next strike. If it was different in the original, write for whom.
- [ ] **Weapons while talking and working**. A guard or a craftsman who is talking or working at an anvil: their weapon is on the back while the emote lasts.
- [ ] **Another player mounts up**. Another player, a warrior, mounts a horse or dives next to you: their weapon is on the back at once, without flicker.
- [ ] **The bow between shots**. A hunter (an NPC or a player) shoots a bow: the bow stays in the hands between shots.
- [ ] **"Auto Stand"** («Автоматически вставать»). Options → "Game" («Игра»): turn it off, and a spell cast while sitting is refused ("You must be standing", «Нужно встать»); turn it on, and the character stands up and casts.

Buildings, rooms, portals (7.54):

- [ ] **The city from outside**. Stormwind: stand on the road by the gate and look at the city: the buildings and rooms behind the gate are visible as before, and there are no holes or gray walls anywhere.
- [ ] **Doors**. Walk through Cathedral Square, the Trade District and Old Town, going in and out of doors: the walls and rooms behind the doors do not disappear or flicker when the camera turns.
- [ ] **The view from a room**. Stand inside any inn facing the door: the street and the neighboring houses are visible through the door; with your back to the door, only the room is. The same in a shop in Dalaran.
- [ ] **Onyxia's Lair**. Walk from the entrance to the hall: the cave walls are intact, there are no gray spots.

The interface for addons (3.21, 3.27, 3.34):

- [ ] **"Font not set"**. `/run local f=UIParent:CreateFontString() f:SetText("x")` gives the error window "<unnamed>:SetText(): Font not set". `/run local f=UIParent:CreateFontString() f:SetFontObject(GameFontNormal) f:SetText("x")` gives no error.
- [ ] **Addon windows**. Open the settings of MikScrollingBattleText (`/msbt`) and the WCollections window: no error about SetMinResize/SetMaxResize.
- [ ] **Scrolling a message window**. `/run ChatFrame2:SetScript("OnMessageScrollChanged", function() ChatFrame1:AddMessage("shift") end)`, then scroll the "Combat Log" («Журнал боя») with the wheel: the general chat gets "shift" on each shift.
- [ ] **strlenutf8**. `/run print(strlenutf8("Привет"))` prints 6 in the chat.
- [ ] **GetShapeshiftForm**. As a druid in bear form: `/run print(GetShapeshiftForm(), GetShapeshiftForm(true))` prints the number of the form's button on the stance bar, both numbers the same; without a form, 0 and 0.
- [ ] **IsItemInRange**. Target a friendly unit and keep bandages in a bag: `/run print(IsItemInRange("<name of the bandages>", "target"))` nearby and far away gives 1 or 0, like the range highlight of the button with the bandages.

## 1y. Done on 15.11 from measurements on the Wow.exe test stand

The rules below were taken by recording frames of the real Wow.exe on the test stand (with the owner's permission) and brought into the client. The gateway does not need a restart: only the page's code changed.

Sheathing on an instant spell (5.05):

- [ ] **An instant spell puts the weapon away**. A warrior with a two-hander in hand: on the run, press "Commanding Shout" («Командирский крик») and stop at once. The sword goes to the back and stays there after the shout, without flicker. "Battle Shout" («Боевой крик») and any strikes do not put the weapon away.
- [ ] **Sprint and slipping away**. A rogue with daggers in hand, out of combat: "Sprint" («Спринт») on the run may send the daggers to the belt (when the step began before the server's answer), and it is the same in Wow.exe. Strikes ("Sinister Strike" («Коварный удар»), "Kick" («Пинок»)) never put the weapon away.
- [ ] **Another unit's cast on the run**. Another player or an NPC running with a weapon in hand who starts a cast with a bar: the weapon goes to the back no later than after half a second of running.

Cutout particles (6.15):

- [ ] **Stones and leaves**. A mountain giant in Blade's Edge, or roots ("Entangling Roots", «Гнев деревьев») on a target: the flying pebbles are crisp and opaque, without a translucent fringe and without squares around them; the smoke and dust behind a pebble are covered by it; a pebble disappears at once at the very end of its flight and does not melt away. When such a giant is killed and disappears, its pebbles fade out together with it and do not vanish before the body. The falling leaves in Silvermoon are crisp, without squares. If the pebbles or leaves are gone entirely or are surrounded by squares, write where.

Sleep, sitting and turning (6.43, 5.32):

- [ ] **Onyxia in combat**. While she is hitting someone in melee, she stands. When her melee target is dropped (everyone moved away, a wipe, the air phase), she immediately lies down again, without the long "lies down" clip. Compare with Wow.exe on your server: by the measurement, the original does the same on the same packets. If in Wow.exe she stands in that case, write: it means the server sends something else that the test stand did not send.
- [ ] **A sleeping and a sitting mob**. A sleeping or sitting mob, after running along a path or finishing a fight, lies or sits down again where it stopped. A sleeping NPC does not show an emote (talking, roaring); a sitting one moves its upper body and does not stand up.
- [ ] **Looking at the place of the victim's death**. A rare case (TrinityCore does not send this flag on every kill): a mob that killed someone in melee looks, while standing, at the place of the victim's death, even after returning to its point; on the move it looks along its way. If mobs started to look "the wrong way" often, write where and after what.

Room fog (7.55):

- [ ] **The throne room of Stormwind**. Deep in the hall the haze is whitish, not bluish as in the street.
- [ ] **The Mage Quarter**. The small room next to the tower (above the Wizard's Sanctum): at the door to the tower the haze is as in the street, deep in the room it is noticeably whiter; the transition is smooth as you walk, without a jump. In the Sanctum itself the haze is blue and appears at once on the way down.
- [ ] **The Black Temple, the sewers**. The room's greenish haze, without a wall of fog in the distance.

The fog of Northrend and Outland (7.66):

- [ ] **Northrend by day**. Borean Tundra, Icecrown, the Storm Peaks: the haze thickens smoothly toward the horizon, and distant mountains show through it. At your usual (enhanced) lighting level the picture is almost as it was, with slightly more haze right at the horizon. If the edge of the loaded ground is visible somewhere, or the distance became noticeably murkier, write where.
- [ ] **Outland**. Netherstorm: a purple haze without a hard wall, the far ridges barely distinguishable. At the level "As in the original" («Как в оригинале») the distant buildings are drawn since the second wave of 15.11 (§1z); the dome over the Stormspire is drawn since the third wave of 15.11 (§1aa).
- [ ] **Inside Dalaran**. The hall of the Violet Citadel, the bank, the sewers: a light gray-blue haze on the far walls; at the exit to the street it smoothly turns into the street one.
- [ ] **The old world**. Stormwind, Elwynn Forest and any map before Outland: the fog in the street is the same as before.

After the full test run of 15.11 (5.37, 3.21, 3.27):

- [ ] **Quest text at once**. A character or an account where this setting was not touched: the quest text appears at once, and "Instant Quest Text" («Мгновенное отображение полного текста») is ticked; that is how it is registered in Wow.exe 3.3.5a. Untick it: the text appears gradually, and the choice is saved and visible in Wow.exe.
- [ ] **The guild event log**. The guild window → the event log: all the entries are visible, and the list does not break off after a few lines.
- [ ] **MSBT settings** (if the addon is on): the settings window opens, its buttons have captions, and there is no "Font not set" error.

## 1z. Done on 15.11, the second wave

The gateway was rebuilt and restarted with this code. The lines marked "gateway" need the gateway of this build (the owner's permanent gateway will come up with the same code); for the rest it is enough to refresh the page or restart the app. The ground of each place is rebuilt once on the first visit, so the first time the ground of a zone may appear a little later than usual.

The light of the Northrend zones (7.67, gateway):

- [ ] **Each zone has its own light**. By day, stand in the Storm Peaks, then fly to Icecrown, Dragonblight and Borean Tundra. The Peaks are lilac, with a dark violet haze; Icecrown is a dark blue-green; Dragonblight is a cold turquoise; the tundra is gray-blue. Before, all four were the same blue.
- [ ] **The border of zones**. Slowly cross the border of two zones (for example, the tundra and Dragonblight): the light changes smoothly over about a hundred steps, without a jump.
- [ ] **Dalaran and the rest of the world**. In Dalaran the city's light is the former one; outside Northrend nothing has changed.

Lamps (7.50, 7.51):

- [ ] **The blinking lamps of the Ghostlands**. Enhanced graphics, night: run up to Tranquillien from afar. The elven lampposts blink while still far away: the spot of light on the ground and the halo appear and go out in time with the glass. When the lamppost's model finishes loading, the light does not "switch on" and does not lose its rhythm. From 100–250 yards the lampposts are visible with an even weak glow.
- [ ] **Neighboring spots do not breathe**. Standing by a blinking lamppost among other lamps: the neighboring lamps' spots of light on the pavement are steady and do not get brighter and dimmer in time with the blinking.
- [ ] **Campfires and braziers**. Elwynn Forest (campfires, the watchtowers by the roads), Dalaran (lampposts): the fire flickers the same before and after the model streams in, and there is no jump in brightness as you approach.
- [ ] **The lamps of Northrend**. Howling Fjord, the vrykul villages, night: the lamps on the posts pulse even before they stream in, and the pulse does not break as you approach.

Settings (5.37, 3.27):

- [ ] **PvP objectives in the world**. A character that has not touched this setting: "Interface → Display" («Интерфейс → Отображение») → "PvP objectives" («Цели PvP-сражений») is set to "Always" («Всегда»); on Hellfire Peninsula the tower counter is visible across the whole zone.
- [ ] **The zone map on a battleground**. Enter a battleground without having chosen the zone map: the small zone map does not open by itself, and the world map's list shows "Never" («Никогда»); Shift+M opens and closes it. If you chose "In battlegrounds" («На полях боя») earlier, the choice is in place.
- [ ] **"Defaults" in the options** («По умолчанию»). "Interface" («Интерфейс») → any tab → "Defaults": all spell ranks are visible, enemy nameplates turn off, the loot window opens at the cursor. "Sound" («Звук») → "Defaults": master volume 100%, music 40%. "Video → Effects" («Видео → Эффекты») → "Defaults": the grass radius is 80, as before.
- [ ] **The "Video" and "Sound" windows** («Видео», «Звук»). Open both: not a single Lua error; the unavailable sliders (distance, weather, texture filtering, voice volumes) stand at their values and not at the very beginning.

Windows and tooltips (3.21):

- [ ] **The size of the chat window**. Drag the small corner at the lower right of the chat window: the window resizes with the cursor, does not get smaller than about 296×120 or larger than 608×400; after you let go the size stays.
- [ ] **The collections window** (if the WCollections addon is on). Drag an edge or a corner: the window resizes, and there is no error window.
- [ ] **The backdrop color**. Type `/run local f=CreateFrame("Frame") f:SetBackdrop({bgFile="Interface\\Tooltips\\UI-Tooltip-Background"}) print(f:GetBackdropColor())`: the chat shows four numbers 0.99999779…
- [ ] **The totem bar**. A shaman: hover over the totem selection button: the spell's tooltip appears, as before.
- [ ] **A pet ability's tooltip**. A hunter with a pet: `/run GameTooltip:SetOwner(UIParent,"ANCHOR_CURSOR") print(GameTooltip:SetSpellByID(<number of an ability on the pet bar>, true))` prints 1 and shows the tooltip.

Spells, pet and macros (3.43, 3.57, 3.68, 1.14; gateway):

- [ ] **Cast time with haste**. A mage or a priest with haste: the tooltip of "Fireball" («Огненный шар») or "Heal" («Исцеление») shows a time shorter than the table one.
- [ ] **A leatherworker's recipe**. The tooltip of the recipe "Reinforced Leather Armor" («Укрепленный кожаный доспех»): the time is less than 12.5 s and not less than 5 s.
- [ ] **A hunter's shots**. A hunter with a bow: the tooltip of "Steady Shot" («Верный выстрел») has a time that takes the weapon speed into account; "Arcane Shot" («Чародейский выстрел») has "Instant" («Мгновенное действие»).
- [ ] **A macro on the totem bar**. A shaman: put the macro `/cast Searing Totem` (`/cast Опаляющий тотем`) on a button of the totem bar: the cost of "Call of the Elements" («Зов Стихий») in the tooltip includes this totem.
- [ ] **A controlled creature**. A priest: "Mind Control" («Контроль над разумом») on a caster creature. The tooltip of its spell on the pet bar shows a cost recalculated for the creature's level; the button dims when the creature does not have enough mana for it.
- [ ] **A pet under crowd control**. A hunter: stun the pet (or wait for a mob to fear it): the buttons of its abilities dim, and after the effect ends they are bright again.
- [ ] **A spell by its number in the book**. `/run print(GetSpellInfo(1, "spell"))` prints the first spell of the book; with a pet, `/run print(GetSpellInfo(1, "pet"))` prints the pet's first ability with its cost.
- [ ] **Hidden auras**. A player or an NPC with the aura "In Love" («Влюбленный») or "Purveyor's Badge" («Значок поставщика»): without the needed detection there is no icon on the target's bar, with the detection aura there is. Ordinary buffs and debuffs on yourself and on the target are as before.
- [ ] **A /castsequence macro**. A macro with the "?" icon: `#showtooltip` and `/castsequence reset=target Heroic Strike, Sunder Armor` (`/castsequence reset=target Удар героя, Раскол брони`), or two spells of your own. After the first successful use the icon and the tooltip move to the second spell, after the second one back to the first; a change of target returns to the first step. With `reset=5`, after 5 seconds without presses it is the first step again.

Sheathing and combat (5.05, 5.32, 6.04, 6.06, 6.08):

- [ ] **Sheathing and drawing in the app**. In the app press Z: the hand plays the sheathing or drawing motion, and the weapon moves in the middle of the gesture. Another press during the gesture does nothing.
- [ ] **Weapons after entry**. Right after entering the game your character's weapon is where the server left it (usually on the back), and does not jump into the hand by itself.
- [ ] **A strike draws the weapon**. A warrior in combat: after a spell that put the sword away, the next auto-attack strike is with the sword in hand again; the sword appears at the moment of the strike.
- [ ] **Parrying without a weapon**. An NPC or a player whose weapon is on the back (for example, during a cast) parries your strike: the parry is an unarmed one; with a weapon in hand it is the ordinary one.
- [ ] **A spell outside the vehicle's bar** (gateway). In a vehicle or under control with an ability bar of its own, use a spell from the spellbook that is not on the bar: at once "You can't do that right now" («Сейчас нельзя»), and the spell is not used.
- [ ] **The combat stance**. A fight with a character or an NPC: with a two-hander and a shield or a second weapon (Titan's Grip, «Титанова хватка») the stance is the one-handed one; with a fishing pole, one-handed; with only a dagger in the left hand, one-handed and not the boxing one.
- [ ] **A new model's reaction to a strike**. The first fight with a creature of a new model (the animation is still loading): the target reacts (a parry, a wound) no earlier than the attacker's swing; if the strike's animation never arrived, the reaction is still visible, late, instead of being lost.
- [ ] **Looking at the place of death in the app**. In the app: an NPC that killed in melee stands after the fight facing the place where the victim fell, and does not turn away at once.

Effects and appearing (6.11, 6.12, 6.15; gateway):

- [ ] **Stealth** («Незаметность»). A rogue: with "Stealth" the character smoothly becomes strongly transparent over a second (noticeably more transparent than before) and comes back in the same second on leaving it. A priest: "Shadowform" («Уход в тень») is half translucent. If the character disappears almost completely or the transparency changes in a jump, write.
- [ ] **Townspeople appearing**. Run up to a village or a city: the townspeople and guards fade in smoothly over about a second (not half a second); a rogue in stealth and creatures summoned without a fade-in appear at once. The selected target does not start fading in again; a mount fades in together with its rider.
- [ ] **Arcane Missiles** («Чародейские стрелы»). A mage: the missiles fly out of the hands or of the model's spell point, not out of the right hand. For townspeople and guards who throw something and have no such points, the projectile flies from the feet. If a projectile flies from a strange place, write which spell and who.
- [ ] **Effect trails**. A warlock: "Shadowfury" («Неистовство Тьмы»), for a paladin "Seal of Vengeance" («Печать мщения»): the effect's ribbon trails are not cut off by the ground and walls. The trails of projectiles whose texture changes on the way change as a whole, not only at the head.
- [ ] **Darkening effects in the fog**. Zangarmarsh or Netherstorm: the translucent "darkening" effects on distant models fade to gray instead of brightening to white.

Distant objects at the exact lighting levels (7.66, 7.05):

- [ ] **Netherstorm**. The level "As in the original" («Как в оригинале») or "comparison" («сравнение»), day, the view from the hill toward Area 52: on the left a manaforge with towers shows through the purple haze, in the middle are the goblins' buildings, around them floating rocks; there are no empty spots in place of the buildings. The dome of Area 52 is not there yet at any level: this is a known tail of 7.66.
- [ ] **Borean Tundra**. The same level, the view north from Valiance Keep: the Nexus is visible far away on the left.
- [ ] **Stormwind**. The same level: the streets look as before; small things (mugs, bottles) disappear from a distance of about 30 yards, barrels and crates from about 100.
- [ ] **The ordinary level is unchanged**. The default lighting level (enhanced): in Netherstorm and Stormwind the picture and the smoothness are the same as before the change.
- [ ] **Smoothness at the exact level**. Netherstorm at the exact level: if there are noticeably fewer frames than at the enhanced one, write (buildings can be limited to 1100 yards).

Ground (7.16, 7.07; gateway):

- [ ] **The crystals of Crystalsong**. Crystalsong Forest below Dalaran, the purple crystals on the ground: move the camera: the pattern on the crystals shimmers smoothly together with the camera, without vertical stripes; the rest of the ground nearby does not change.
- [ ] **The ice of the Storm Peaks**. The ice by the lake is smooth, without stripes, and the glint moves with the camera.
- [ ] **A slope at the "comparison" level** («сравнение»). The lighting level "comparison", a sunlit slope at noon (Elwynn or the Storm Peaks), switch to the enhanced one and back: at "comparison" the lit ground is a little lighter and warmer than it was, without blowing out to white; a slope in shadow is as before.

## 1aa. Done on 15.11, the third wave

The gateway was rebuilt and restarted with this code. The lines marked "gateway" need the gateway of this build (the owner's permanent gateway will come up with the same code); for the rest it is enough to refresh the page or restart the app. The furnishings of each place (trees, buildings, objects) are rebuilt once on the first visit, so the first time they may appear a little later than usual.

The sky of Dalaran (7.59, the owner's remark of 04.11):

- [ ] **Night and dusk**. Dalaran, Runeweaver Square, at night (about 0:00) and at dusk (19:30–20:30): look up and around. There are no flat rectangular spots with straight edges (orange, brown, black); stars, clouds and soft orange flashes of the aurora are visible.
- [ ] **Day**. The same place by day: the sky is an even lilac, with clouds, without dark spots.

Map occluders (7.54, gateway):

- [ ] **The buildings of Dalaran are in place**. Dalaran, Runeweaver Square: stand facing east, with the camera behind and slightly above. Ahead are stone buildings, a wall and ledges behind two columns with ivy, as before; nowhere is there sky in place of houses, or roofs and banners hanging in the air. Turn the camera all the way around: not one building disappears.
- [ ] **The wall of Stormwind**. The road west of the Stormwind gate, outside the city, the camera low: the houses that the wall covers entirely do not show through and do not flicker. Raise the camera above the wall: the houses behind it appear at once, without delay or holes.

Sun and light (7.04, 7.67; gateway):

- [ ] **Looking at the sun**. By day in an open place (Elwynn Forest, noon) look straight at the sun and slowly turn away: while you look at the sun, the world darkens noticeably (by up to a third) and the glare is large; as the camera moves away, the light smoothly returns.
- [ ] **The sun behind a hill**. Stand so that a hill or a house covers the sun: the glare goes out in about half a second; step out, and it appears again. In Dalaran and indoors nothing changes.
- [ ] **The Lich King and Malygos** (gateway). Icecrown Citadel, the fight with the Lich King: when the phases change, the sky and fog change smoothly over 5–10 seconds (the blizzard, the storm of souls), and after the fight the light returns just as smoothly. The Eye of Eternity: when Malygos changes phases, the light transitions over 1–5 seconds.
- [ ] **Overlapping lights**. The south of the Eastern Kingdoms, near the point −11995, −2007, where two light areas meet: walk through it: the light changes without jumps.

Projectiles and strikes (6.12, 6.06; gateway):

- [ ] **A projectile at the moment of the throw**. A mage: with "Frostbolt" («Ледяная стрела») and "Fireball" («Огненный шар») the projectile appears not at the moment the cast ends but a little later, when the hand makes the throw in the animation (for a human, about 0.2 s later), and flies from the hand or the spell point; the hit on the target is also a little later. A warlock: the same with "Shadow Bolt" («Стрела Тьмы»). If a projectile hangs in the air or disappears before it flies out, write.
- [ ] **NPC projectiles**. Enemy casters: the projectile flies out at the moment of the gesture, not in the first frame of the cast; for townspeople and guards without spell points, from the feet, after the gesture ends.
- [ ] **Stopping the attack**. A fight with a creature of a new model (the animations are still loading): if the attack stopped a second or two after a strike, the target's reaction to that strike is still visible; if the target died from that strike, there is no reaction.

Vehicles and mounts (11.02, 5.05, 6.11, 6.20):

- [ ] **A passenger's camera**. Sit as a passenger in a vehicle's seat where someone else is driving (for example, a cannon on a machine): while the vehicle turns, the camera does not spin with it but looks toward the same side of the world.
- [ ] **A spell from a seat without attacking**. As a passenger in a vehicle, use an ordinary spell in a seat from which attacking is not allowed: at once "You can't do that right now" («Сейчас нельзя»), and the spell is not sent.
- [ ] **Passengers fade in with the vehicle**. Approach a vehicle that already has someone in it: the passengers in hidden seats fade in over a second together with it.
- [ ] **Dismounting from a mammoth**. On a two-seat mammoth with a passenger, dismount: the passenger is set down, and the mammoth disappears only after that, without a moment when the passenger hangs in the air.

Objects and the cursor (4.15, 3.69, 3.23):

- [ ] **Long objects**. Approach a long object (a gate, a cart, a big door) from the side at its edge, about 8 meters from the middle: the cursor is the ordinary one, and the click works.
- [ ] **A mailbox**. Step 7–8 paces away from a mailbox: the cursor is gray, a click writes "You are too far away." («Вы слишком далеко.»), and the mail does not open.
- [ ] **A bench**. A click on a bench from its end, farther than 3 paces from the last seat: "You are too far away." («Вы слишком далеко.»).
- [ ] **A notice board**. Stand to the side of a wide notice board, closer to its edge: a click opens the text; step 7 paces away from the edge: "You are too far away." («Вы слишком далеко.»).
- [ ] **Arrows on the cursor**. A hunter with arrows in the ammo slot: click the slot: the arrows are on the cursor and the slot is empty; click again: the arrows are back and the cursor is empty.
- [ ] **An item from the bar onto the portrait**. Take an item from the action bar on the cursor and drag it onto your portrait: the item is not equipped, as in the original. The same item from a bag is equipped when dropped on the portrait.

Spells in addons and macros (3.43, 3.21):

- [ ] **MSBT notifications** (if the addon is on). Use a spell with a cooldown longer than 3 s (for example, "Shield Bash" («Удар щитом») or "Fire Blast" («Огненный взрыв»)): when the cooldown ends, MSBT shows the notification "… ready" («… готово») with the spell's icon. Before, there were no notifications.
- [ ] **A spell's range**. The macro `/run print(IsSpellInRange("Огненный шар","target"), SpellHasRange("Огненный шар"))` (with the name of your own spell; here it is "Fireball"): on an enemy at 20 m "1 1", beyond the range "0 1", on a friendly target "nil 1".
- [ ] **Helpful, harmful, reagents**. `/run print(IsHelpfulSpell("<a heal>"), IsHarmfulSpell("<a damage spell>"), GetSpellCount("<a spell with a reagent>"))` gives "1 1 N", where N is how many uses the reagents in the bags are enough for.
- [ ] **A pet's cooldown**. A hunter with a pet: `/run print(GetSpellCooldown(<number of the pet's ability>))` right after it is used gives the start time and duration of the pet's cooldown, not "0 0 1".
- [ ] **Auto Shot** («Автоматическая стрельба»). A hunter: turn on "Auto Shot": `/run print(IsAutoRepeatSpell("Автоматическая стрельба"))` prints 1, and nil after it is stopped.

The login screen, letters and addons (5.37, 5.28, 3.46, 1.19, 2.09; gateway):

- [ ] **Options on the login screen**. On the login screen "Options → Video" («Параметры → Видео»): the gamma slider is at the beginning, the refresh rate is 75 Hz if it was not changed; "Sound" («Звук»): master volume 100%. There are no Lua errors.
- [ ] **An auction letter**. Open a letter about a sale or a purchase at the auction house: the invoice is shown, there is no letter text, there are no Lua errors; at the bottom there is a button "Make a copy" («Создать копию»); press it: an item "Letter" («Письмо») appears in the bags and the button disappears.
- [ ] **A reward letter**. A reward letter for a quest or a holiday (without a text of its own): the text is visible in the letter, with the character's name instead of $N and a word of the right gender instead of $g…;.
- [ ] **Profanity in letters**. Ask another player to send a letter with a swear word from the list: the signs "!@#$%^&*" are shown instead of the word (two signs per letter for Russian letters). If the profanity filter is off in Wow.exe (Interface → Social, «Интерфейс → Общение»), the word is visible as it is.
- [ ] **Declining a name**. A Russian character without declensions: in the declension window enter a foreign word in one field (for example «Тралла», a form of "Thrall", for «Артас», "Arthas"): the window opens again at once with the reason "The declension does not match the name" («Склонение не соответствует имени»), and no request goes to the server; with the right forms the declension is saved as before. For a name with a fleeting vowel (for example «Котёл» → «Котла») the form is accepted.
- [ ] **Renaming and addons**. A character with the rename flag: in "AddOns" («Модификации») turn some addon off for it, save, and rename the character. After the renaming the same addon is off for it, and the addon's settings are in place.
- [ ] **An addon's link**. An addon with `## Secure: 1` and a link file `<name>.url` has a link button in "AddOns" («Модификации»); the others do not.
- [ ] **The dungeon lockout window**. Enter a dungeon with a saved instance (the question about binding): the window "Bosses killed: N/M" («Убито боссов: N/M») is shown as before, and hovering gives the list of bosses without Lua errors.

Distant objects and rooms (7.66, 7.03, 7.05; gateway):

- [ ] **The dome of the Stormspire**. Netherstorm, any lighting level, Area 52, looking northeast toward the Stormspire: far away there is a pink dome with curved pillars and rings, as in the original; at the enhanced level it is bright, at the exact one it is seen through the haze. When you approach Area 52 from afar (more than 400 yards), the dome is visible at once and does not appear only up close. (This lifts the reservation in the "Netherstorm" line of §1z that there is no dome.)
- [ ] **The rooms of Stormwind at the exact level**. The level "As in the original" («Как в оригинале»): looking at the houses from the street, rooms and furniture are visible in the doors and windows even beyond 150 yards; small objects in the rooms disappear from 30 yards. If the frame rate became noticeably lower, write.
- [ ] **Dalaran at the exact level**. The picture is as before; write what the frame rate in the streets is.
- [ ] **The enhanced level is unchanged**. The default level in Stormwind and Dalaran: everything is as before.

Zone atmosphere (7.40, an experiment, off by default):

- [ ] **How to turn it on**. Settings → Effects → "Light and atmosphere" → "Zone atmosphere" («Настройки → Эффекты → Свет и атмосфера → Атмосфера зон»); lighting "Soft" («Мягкое») or "Full" («Полное»). At "As in the original" («Как в оригинале») and "Original + shadows" («Оригинал + тени») it draws nothing. Turn it off, and everything is as before.
- [ ] **The swamp**. The Swamp of Sorrows, west of Stonard, by the small backwaters, by day and in the evening: above the water and the wet ground, 5–25 yards away and farther, there is a patchy haze of the zone's fog color (ocher here), drifting slowly; at your feet it is clear; at the foot of the trees there is a soft lightening without a stripe and without darkening. Say whether the fog should be whiter.
- [ ] **The coast**. Westfall, at the edge of the sea: a light bright haze over the shallows, with ripples and foam visible through it; at sunset the haze is pink and gold.
- [ ] **The forest**. Elwynn Forest by the Eastvale Logging Camp at sunset, facing the sun: the shafts between the trunks are more noticeable, there is a thin haze on the slope; at night it is denser.
- [ ] **The cave**. The Fargodeep Mine or the Jasperlode Mine (Elwynn): the view is shorter, the fog is darker and earthier, dust hangs in the air and slowly sinks; outside there is no dust. This could not be captured on the test stand, so look with special care.
- [ ] **The cold**. Kharanos in the evening: the snowfield in the distance is slightly lighter and paler, there is light drifting snow over the road, and on the crests of the hills there is neither a stripe nor a flat upper edge. This is the strongest change; say whether it is too much.
- [ ] **Strength**. "Zone atmosphere strength, %" («Сила атмосферы зон, %»): at 0 nothing is visible, at 200 it is twice as dense.
- [ ] **The owner's decision**. Keep it as it is, tune it (what exactly) or remove it; whether to turn it on by default.

## 1ab. Done on 15.11, the fourth wave

The gateway did not change in this wave: it is enough to refresh the page or restart the app. Everything below was done without running the game: nobody has seen it yet, neither in a browser nor on the test stand.

A hunter's bow (5.05):

- [ ] **Drawing the string**. A hunter with a bow: turn on "Auto Shot" («Автоматическая стрельба») and stand still. Between shots the character takes an arrow (for a human, the arrow appears in the hand about half a second after the shot), the string is drawn by the end of the motion, and the character holds the bow drawn until the next shot. At the moment of the shot the arrow flies from the hand and the string is released. Before, there was a motionless combat stance between shots, and the string did not move.
- [ ] **On the move**. Move during auto shot: no arrow is nocked, the string is not drawn; stop, and it is nocked again.
- [ ] **Stopping auto shot**. Stop auto shot (Esc or a change of target): the arrow disappears from the hand at once, the bow is at rest, the character returns to the combat stance.
- [ ] **Another hunter**. Another hunter nearby (or a second character): the same is visible on them.
- [ ] **Gun and crossbow**. With a gun: between shots the character reloads and holds the gun at the shoulder, there is no cartridge in the hand, the gun does not move. With a crossbow: the same stance, the crossbow's string is drawn if the model has such an animation, there is no bolt in the hand.
- [ ] **The look of the bow**. A drawn bow has no shadow: this is a known remainder. If the arrow sits crooked in the hand, or the bow disappears or doubles, write which bow and which race.

Tab and nameplates (5.16, 6.37):

- [ ] **An enemy beyond the edge of the screen**. Stand facing an enemy 20 paces away and turn the camera sideways with the mouse so that the enemy goes beyond the edge of the screen: Tab does not take it, and there is no nameplate above it. Turn the camera back: the nameplate appears, Tab takes it.
- [ ] **An enemy behind you**. Stand between two enemies, one in front of you, the other 5 paces behind (the camera is behind, it is not visible): Tab switches only to the visible one. If none is visible, the target stays the same.
- [ ] **Behind the wall of Stormwind**. The road west of the Stormwind gate, the camera low above the ground: a creature behind the city wall, entirely covered by the wall, has no nameplate and Tab does not take it; step away so that the wall does not cover it, and the nameplate appears. A creature behind an ordinary wall or a tree, but in the frame, is still taken, as in the original.

Minimap (3.13):

- [ ] **Distant NPCs in houses**. Stand in the street 150 paces from an inn that has an NPC with a "!" inside, and zoom the minimap out: its icon is dim, the name in the tooltip is gray. Before, it was so only closer than 120 paces.
- [ ] **Ironforge**. In Ironforge, at the far end of the city, an NPC with a mark is shown as normal on the minimap and does not disappear.

Vehicles (11.02):

- [ ] **The aiming ring**. Get into a siege vehicle with an aiming arc (a catapult or a demolisher in Wintergrasp) and aim a shot: at the landing point a rotating aiming ring of the right size lies on the ground, turned together with the vehicle; when the arc goes out, the ring goes out with it, and the former light mark on the ground remains.
- [ ] **Cast preparation on the move**. A vehicle with a long spell preparation moves during the cast: the preparation pose stays on the whole body, the legs do not switch to running until the cast ends; after the cast the vehicle runs or stands as usual.
- [ ] **Changing seats**. Move from one passenger seat to another in a vehicle where the camera does not turn with the machine: after the change the view returns to the side of the world it was facing before.

Weapon icons and addons (3.21, 3.43, 5.37):

- [ ] **"Attack" in the spellbook** («Атака»). A warrior or a rogue with a weapon in the right hand, without a stance or stealth: "Attack" has the icon of this weapon. Take the weapon off: the icon becomes a gray circle. A hunter: "Auto Shot" («Автоматическая стрельба») has the icon of the bow or the gun.
- [ ] **"Attack" on the bar** («Атака»). Put "Attack" on the action bar and change the weapon in the right hand: the button's icon changes to the new weapon at once; take the weapon off: a gray circle; the spellbook has the same icon. A macro that shows "Attack" behaves the same way.
- [ ] **A druid's form**. A druid in cat form: "Attack" («Атака») still has the former icon and not the form's attack icon: this is a known remainder.
- [ ] **Event trace**. Type `/etrace`: the trace window shows the stream of events.
- [ ] **WCollections**. Press and release the settings button with an icon: the icon shifts on the press, there is no error window; choosing a color in the wardrobe works without errors.
- [ ] **A button from a macro**. Type `/run local b=CreateFrame("Button") print(b:IsMouseEnabled(), CreateFrame("Frame"):IsMouseEnabled())`: the chat shows "1 nil".
- [ ] **Saving settings immediately**. Change a key binding and type `/run UploadSettings()`: there is no error; after entering again the binding is in place.

Objects in the distance (7.66, 6.11, 7.58):

- [ ] **Objects at the edge of the range**. The lighting level "As in the original" («Как в оригинале»), Netherstorm or Elwynn Forest: walk toward rocks and bushes and away from them: small objects at the edge of the range do not pop out but smoothly fade in and melt away over the last meters; trees no longer "grow" out of small ones. Write if flicker or dark silhouettes in the distant fog are visible anywhere. Birds, butterflies, fish, waterfalls and furniture in houses still appear at once: this is a known remainder.
- [ ] **From a height**. The level "As in the original" («Как в оригинале»), a flight high above Netherstorm or Nagrand: small rocks and bushes below you disappear earlier than near the ground; trees of which only the crown is in the frame, with the bottom beyond the edge of the screen, do not disappear (the owner's remark of 04.11).
- [ ] **The enhanced level**. The default level: at the edge of the range trees and rocks fade in smoothly and do not grow; the frame rate is as before.
- [ ] **Chests and doors**. Approach a chest, a door or a mailbox that comes into view (after the object respawns or on entering a city): it fades in smoothly over about a second, without steps.

Addons, the fifth wave of 15.11 (3.43, 3.21, gateway):

- [ ] **Spell names by number**. Right after entering, type `/run print(GetSpellInfo(133))`: it prints "Fireball" («Огненный шар») for any character. On entry the chat no longer has MSBT's lines "Skill ID … has been removed by Blizzard".
- [ ] **Entry did not get longer**. The interface appears as quickly as before (the spell table, about 1 MB, is loaded once ahead of it; on a repeated entry it is already in the cache).
- [ ] **The world frame**. `/run print(WorldFrame:GetObjectType(), WorldFrame:GetEffectiveScale())` prints Frame and 1. Addons that attach to WorldFrame load without an error; with the interface hidden (Alt+Z) their frames stay on the screen, and clicks on the world work as before.

## 1ac. Done on 15.11, measurements on the Wow.exe test stand

These rules were taken from the real Wow.exe on the test stand with the owner's permission: the original was recorded in the same scenes, and our client was compared with its frames. The gateway did not change: it is enough to refresh the page or restart the app. Only one thing has been seen in a browser: after the Dalaran fix the buildings on Runeweaver Square are in place; the rest has not been seen yet, neither in a browser nor in the game.

Dalaran and Stormwind (7.54):

- [ ] **Runeweaver Square**. Stand by the fountain, with the camera behind at the usual distance, and slowly turn the camera a full circle; the same in two or three other streets. Not one building, roof, wall or shop that should be visible disappears; nowhere is there sky in place of houses, or roofs and banners hanging in the air. In Dalaran the frames may become smoother: about a third fewer parts of buildings are drawn.
- [ ] **The streets of Dalaran**. Walk from the square to the Eventide and the bank, then to the steps of the Violet Citadel and to Krasus' Landing, turning the camera: the houses and shops around the corner do not flicker and do not appear late when they come out from behind a wall.
- [ ] **The view from a doorway**. Go into the bank of Dalaran and stand facing the door: the street and the houses opposite are visible in the opening whole, without holes; the same in the hall of the Violet Citadel. In a shop where one room leads into another, look from the far room into the near one and outside: both rooms are visible.
- [ ] **Stormwind**. Walk the streets of the Trade District and the square by the cathedral, turning the camera: not one visible house disappears.

Light, fog and sun (7.67, 7.66, 7.04):

- [ ] **From Duskwood to Elwynn Forest**. Slowly walk along the road out of Duskwood to the east: the fog recedes smoothly, and the near fog does not "jump" into the distance before the sky brightens. Before, in the middle of the transition the fog began noticeably farther away.
- [ ] **The border of the Northrend zones**. The lighting level "As in the original" («Как в оригинале»): fly from Borean Tundra to Dragonblight (over the sea or over land). The light changes smoothly over about a hundred steps; the fog nearby grows gradually, without a jump right up to the camera.
- [ ] **A low sun**. In the evening (about 19:30) in an open place look at the low sun: the world darkens by about a fifth; turn away or hide the sun behind a hill, and the light returns fully. When a hill covers only part of the disc, our light changes all at once, while in the original it changes gradually: this is a known remainder.
- [ ] **Under water in Northrend and Outland**. Dive so that the camera goes under water: the distance under water sinks into the murk smoothly: at 50 paces it is still well visible, toward 200 almost nothing is; surface, and the ordinary fog is back at once. Before, the murk broke off as a wall at about 140 paces. On the classic continents it is as before under water.

Effects (6.15, 7.66):

- [ ] **Projectile trails**. A warlock: Haunt («Блуждающий дух»), or a rogue: Murder («Убийство»): the projectile's trail is visible from one side and disappears when seen from the other, as in the original. A hunter: Misdirection («Перенаправление») on a target: the little arrows above the head have their own color, without a tint and without flickering transparency.
- [ ] **A fading tree**. The level "As in the original" («Как в оригинале»), Netherstorm or Silvermoon: approach the edge of the trees' range: a fading tree is translucent as a single silhouette, and the inner branches do not show through the front ones.

Combat, weapons and mounts (5.05, 6.08, 6.43, 6.06, 6.20):

- [ ] **Canceling auto shot in the middle of a reload**. A hunter or an archer mob is shooting; stop auto shot while they are nocking an arrow: the arrow disappears from the hand at once and the string is released, but the character finishes the reload motion, holds the bow raised for about a second and only then lowers it. Before, they lowered the bow instantly (this refines the check "Stopping auto shot" in §1ab).
- [ ] **Z with two blades and a bow**. A hunter with a one-hander in each hand and a bow, weapons in hand: press Z: both blades go to the hips, then the left hand takes out the bow in a separate motion (about a second and a half after the press). Before, the bow jumped into the hand together with the left blade. When drawing a weapon, the hand returns to its ordinary pose as soon as the blade is in the palm.
- [ ] **A strike on a sleeper**. Hit a sleeping mob (or a sleeping boss): it flinches with its whole body, including the legs, and remains lying. Before, only the upper body flinched.
- [ ] **An attacker behind you**. Stand with your back to a mob that is hitting your pet or a companion in front of you: they flinch and parry on time, in step with the blows of the attacker you cannot see, and not late or all in a batch when you turn around.
- [ ] **A mammoth with a passenger**. On a two-seat mammoth with a passenger, dismount (or watch another player do it): the passenger jumps off, and the mammoth disappears together with the dismounting. If the server sent the dismount before the passenger's exit, the mammoth stays standing under the rider until the next change of mount, as in the original.

## 1ad. Done on 16.11, the fifth wave

The gateway was rebuilt and restarted on 16.11: the new routes for liquids and accounts answer, and it is enough to refresh the page or restart the app. On 16.11 the page was run on the test stand's mini-server (without Wow.exe): the nameplates are drawn and visible to an addon through WorldFrame; the account window opens with the stock button and looks like a stock one (the gateway setting stayed off, there were no real accounts); the lava at the Altar of Storms has no seams; Dalaran and Blackrock Mountain with the window of distant ground are drawn normally. The frame rate was not measured, and nothing has been seen in the game.

Nameplates (6.37, 3.21):

- [ ] **The look of the nameplates**. Approach a group of enemies and turn nameplates on (V): everything as before: the name, the level, the red bar, the dragon on an elite, the skull on a boss, the raid marker on the left; with a target selected the others are translucent, the target is on top, and while the target casts it has a cast bar with the spell's icon. They are now drawn by the interface layer and not by the scene: compare the border, the shade of the bars, the font and the shadow of the name with the frames of 03.11.
- [ ] **Nameplates as frames**. Type `/run local n=0 for _,f in ipairs({WorldFrame:GetChildren()}) do if not f:GetName() then n=n+1 end end print(WorldFrame:GetNumChildren(), n)`: the second number is not less than the number of nameplates on the screen; walk away from the enemies and repeat: the numbers do not decrease.
- [ ] **An addon changes the nameplates**. Type `/run for _,f in ipairs({WorldFrame:GetChildren()}) do if not f:GetName() then local _,b=f:GetRegions() b:Hide() end end`: the nameplates' borders disappear, the bars and names stay. Then `/run for _,f in ipairs({WorldFrame:GetChildren()}) do local b=f.GetChildren and f:GetChildren() if b and b.GetStatusBarColor then print(b:GetStatusBarColor()) end end`: for enemies it prints "1 0 0 1", for friends "0 1 0 1".
- [ ] **Alt+Z and a click**. Alt+Z: the interface disappears, the nameplates stay; a click on a nameplate selects the creature, as before.
- [ ] **A crowd**. Run through a crowd in a city (30–40 nameplates) with nameplates on: the frame rate is the same as before the change.

Liquids (7.09, 7.31, 7.65, 7.10):

- [ ] **Lava at Blackrock Mountain**. Searing Gorge and Burning Steppes: the lava flows in a large pattern that follows the bends of the channel, not in an even grid; at the joints of the pieces (33 yards each) the pattern does not break. If somewhere the pattern jumps sharply inside one cell, the original draws it that way too, by a reading of its code; report it if it catches the eye.
- [ ] **The green lava of Outland**. Shadowmoon Valley, the lakes of green lava: the pattern drifts unevenly, compressed in some places and stretched in others, without squares.
- [ ] **Lava in buildings**. Onyxia's Lair, the lava near the entrance: the texture flows slowly, a full cycle in 10 seconds; before, it stood still.
- [ ] **Water and slime in buildings**. The canals of the Undercity with slime and any pool in a building: the pattern of the water or slime is not rotated by 90° and not shifted relative to the rim; the slime flows.
- [ ] **Depth under water**. Dragonblight, dive into the sea to 5 and to 10 yards: the bottom and the rocks do not darken as you go down; the underwater view is the same at any depth. Before, the deeper, the darker.

Distant ground (7.08, 7.44):

- [ ] **The ground 1–2 km away**. Northrend, enhanced graphics, Borean Tundra by Valiance Keep or Dragonblight from a height: the ground 1–2 km away has real slopes and river beds, without sharp facets; the joint "near ground / distant ground" at a distance of about 800 yards is not visible as a hole; the frame rate is as before. Turn the camera on the spot: the distant ground does not disappear or flicker.
- [ ] **The far horizon**. Beyond 2 km, forests, roads and rivers are visible as on the minimap, not flat colored patches.
- [ ] **As in the original**. The lighting level "As in the original" («Как в оригинале»), Borean Tundra: the distant mountains and the Nexus stand in the haze in the same place as in the original.
- [ ] **Entering a zone**. Enter a new zone: the distant ground stays faceted for a short time, then becomes detailed; report if it stays faceted for long (the heights stream in two tiles at a time).

Registration and changing the password on the login screen (10.30):

- [ ] **Turning it on**. This is the first run on your real database: the windows write real accounts to the login database from `WORLDSERVER_CONF`. Put `GATEWAY_ACCOUNTS=1` in `.env` and restart the gateway (`bat\11`): the gateway's log has the line "Account forms on the login screen: on".
- [ ] **A new account**. On the login screen press "Account" («Учетная запись»): a dimmed window "New account" («Новая запись») in a border like that of the authenticator code window, fields with captions, "Accept" («Принять») and "Cancel" («Отмена»), and under the window the button "Change password" («Смена пароля»). A new name (Latin letters and digits, up to 16), the password twice, "Accept": "Creating account" («Создание учетной записи»), then "Account created" («Учетная запись создана»); the window closes, the name is in the login field, and logging in with this password works. The gateway's log has only "Account NAME: registered from …". The same name again: "Name unavailable" («Имя недоступно»); different passwords: "Passwords do not match." («Пароли не совпадают.»)
- [ ] **Changing the password**. "Change password" («Смена пароля»), a wrong old password: a refusal as in an ordinary login, and the password does not change. The right old password: "Password changed." («Пароль изменен.»): the old one no longer logs in, the new one does, the characters are in place.
- [ ] **Wow.exe with the new password**. Log into Wow.exe with the same account and the new password: it lets you in (the row in the database is the same as the core's).
- [ ] **A change during the game**. Change the password while this account is being played (for example, in Wow.exe): the game goes on; if the connection breaks, reconnecting asks for the password again.
- [ ] **Turning it off**. `GATEWAY_ACCOUNTS=0` (or remove the line), restart the gateway: "Account" («Учетная запись») behaves as before again, there is no window.
- [ ] **Before turning it on for players** (`bat\32`). The gateway must see the real address of every player: come in from outside from two different addresses: the lines "Account …: … from …" in the log show different addresses; if there is one address of a tunnel or a proxy everywhere, the limits become shared, and anyone can close registration for everyone. Over plain http the new verifier is visible on the way and the password can be guessed offline, so a public server needs TLS in front of the gateway. The login database from `WORLDSERVER_CONF` must be the same one used by the authorization server behind `/auth`, otherwise the registration "succeeds" but logging in is impossible. It is better to create a separate MySQL user with minimal rights and name it in `GATEWAY_ACCOUNTS_DB_USER` and `GATEWAY_ACCOUNTS_DB_PASSWORD` (the rights are in `.runtime/lane-2026-11-15/reg12-report.md`, section "After the review", F4). With `*` in `ALLOWED_ORIGINS` the windows do not turn on.

## 1ae. Sorting files into folders and splitting `WorldClient.ts` (13.10, 13.11, 13.13, 10.12)

The gateway does not need a restart: refresh the page; the built app, after `bat\21`.

- [ ] **The game after the files were sorted** (13.10, 13.11). The code did not change; the page's files are sorted into subsystem folders, the stock UI's files by area of the game ([project map](ARCHITECTURE.md)). Start the game in the browser and in the freshly built app: login, character selection and entering the world go as before, and the page's console has no module loading errors.
- [ ] **The game after `WorldClient.ts` was split** (13.13). The world packet handlers were moved into files by topic; the code of the branches and the order of dispatch did not change. Play as usual: combat with spells and cooldowns, a vendor, a trainer, loot, mail, a group, chat, a teleport or a map change: everything behaves as before, and `webclientUnhandledOpcodes()` and `webclientPacketErrors()` in the page's console show nothing new.

## 1af. Dalaran on the test stand with its real population (12.26, 12.28, 12.29, 11.12)

The gateway does not need a restart: refresh the page; the built app, after `bat\21`.

- [ ] **Dalaran after 11.12** (12.26, 12.28, 12.29, an answer is needed). The center of Dalaran by day, your settings, "Show FPS" («Показывать FPS») on. Stand for a minute slowly turning the camera, then run a circle around the city.
  - Before, once every 0.2 s one frame was longer by 40–49 ms, and models were loaded again when the camera turned. Is it smoother now? Write "world N FPS" («мир N FPS») and "world CPU M ms" («ЦП мира M мс») from the FPS line.
  - Turning the camera (12.29): before, single frames took 50–100 ms on a turn: the renderer assembled the shader program again for a creature or an object that came back into the frame. Make two full turns of the camera: there must be no such hitches on the second turn. If they remain, start the recording `webclientRecordFreezes()` in the page's console, repeat the turns and send the recording: it now has the number of evictions (`keeperEvictions`).
  - Buildings and creatures (12.12): before, walls that had left the frame were built and loaded their textures again each time the camera came back, and a creature's appearance was deleted as soon as its last wearer left. Now they stay in memory. By eye these are the same camera turns; in the `webclientRecordFreezes()` recording the number `worldMaterials.evicted` in the marks must not grow while you stand still.
  - The minimap in the city is the same: the dots of NPCs and resources in the street and indoors are visible where they were before (the rule "is the object indoors" did not change, only the cost of computing it).
  - After Dalaran, go to another zone and come back: memory and frames are no worse than before.

## 1ag. The first show of air and weather effects (12.11, 12.12)

The gateway does not need a restart: refresh the page; the built app, after `bat\21`.

- [ ] **The first show of air and weather effects** (12.11). Your settings, "Show FPS" («Показывать FPS») on.
  - Run from Goldshire into the forest and back to the meadow. Before, at the moment when leaves or pollen first appeared in the air, the frame froze for 30–110 ms. Now there must be no hitch, and the leaves and pollen are visible as before.
  - Turn on a thunderstorm (the diagnostics window, the tab "Debug" («Отладка»), the weather "Thunderstorm" («Гроза»)) or wait for rain. Before, the start of the rain and the first lightning each gave a hitch of 40–60 ms. Now the rain, splashes and lightning appear without a hitch; the lightning is visible from the first strike.
  - At night fireflies are visible above the meadow, as before.
  - If some effect disappeared or appears noticeably later than before, write which one and where.

## 1ah. Grass after 12.12 (12.05)

The gateway does not need a restart: refresh the page; the built app, after `bat\21`.

- [ ] **Grass after 12.12** (12.05, ENV-6). Your settings, "Show FPS" («Показывать FPS») on.
  - Run across the meadow by Goldshire and through the forest. The grass is the same as before: the same tufts in the same places, it does not flicker or disappear on the move, and appears in the distance in the same way.
  - Stand and turn the camera, then run some more: tufts do not disappear in chunks, and no extra ones appear in the middle of the meadow.
  - Before, every four yards one frame was longer by 8 ms. Now it is by 3–3.5 ms; by eye, running across the meadow must be smoother.
  - Ride in a straight line for a minute or two so that new tiles stream in. On new ground the grass appears as before: without bare stripes and without empty squares.
  - If your world is drawn in a worker, the same applies in that mode.
  - If the grass disappeared, flickers or looks different, write where.

## 1ai. Collision after 13.12 (12.11)

The gateway does not need a restart: refresh the page; the built app, after `bat\21`.

- [ ] **Collision after 13.12** (12.11, ENV-18). Collision tiles are now downloaded and parsed by a separate thread.
  - Enter the world in Stormwind and in Goldshire. The loading screen goes away as before; the character stands on the floor and does not fall through.
  - Walk around the city: walls, stairs, bridges and railings hold as before. Go into an inn and climb to the second floor.
  - Ride from Goldshire to Stormwind and on through the whole city: at tile borders the buildings ahead are solid by the time you reach them.
  - Teleport (the hearthstone, a portal) to another city: after loading there is a floor under your feet.
  - The status line at the bottom must not show errors "VMAP tile…". If one appears, write its text.
- [ ] **The environment at tile borders after 13.12** (12.11, ENV-1 and ENV-3). The list of trees, rocks and buildings is no longer rebuilt as a whole: when a tile arrives or leaves, only its part is edited. The selection of objects by distance (every 4 yards of the way) is computed from ready tables, and the selection by what the camera sees (every other frame) reads its bounds once.
  - Ride from Goldshire to Stormwind and back through the forest. Trees, fences, houses and the city itself appear in the distance in the same place and in the same way as before; nothing disappears or pops up along one line.
  - Teleport to another zone and come back: the environment is in place.
  - Go into the Goldshire inn and come out: the furniture and dishes inside are in place and appear at the door in the same way as before.
  - Walk around the streets of Stormwind and go out of the gate: the city is intact, houses and bridges do not disappear or flicker along one line (the buildings lie in several tiles at once).
  - Stand in the forest and in the city and turn the camera: trees and houses at the edge of the screen appear in the same way as before, nothing flickers or disappears at the edge; the shadows of objects behind you are in place.
  - By eye, riding across tile borders must be smoother: before, there were two long frames in a row there, now there is one, and it is shorter.

## 1aj. Fading objects after 19.12 (12.11)

The gateway does not need a restart: refresh the page; the built app, after `bat\21`.

- [ ] **Fading objects after 19.12** (12.11, step 51). A tree or a bush at the border of the objects' range is drawn transparent while it appears or leaves. The foliage of such copies is now drawn in one call instead of two.
  - Ride through Elwynn Forest and turn the camera: trees and bushes in the distance fade in and melt away smoothly, as before.
  - A fading tree does not show its own inner branches and back leaves through the crown; there are no dark silhouettes in the haze.
  - The foliage of a fading tree has the same color on both sides as a similar tree nearby that has already faded in.
  - The same in Northrend or Outland, where the trees are larger.

## 1ak. Translucent two-sided parts after 19.12 (12.11, 12.16)

The gateway does not need a restart: refresh the page; the built app, after `bat\21`.

- [ ] **Cobwebs and other translucent two-sided parts** (12.11, step 52). The cobwebs on the trees of Duskwood, translucent cloths and glass are drawn in two passes: the back faces, then the front ones. The order is the same; the client stopped choosing the render program for them anew every time.
  - Duskwood, trees with cobwebs: a cobweb is visible from both sides, with the same color and in the same haze as before; it does not flicker or turn black as the camera flies around.
  - Change the graphics preset ("As in the original" («как в оригинале») ↔ enhanced), turn shadows and haze on and off while standing in front of such a tree: the cobweb takes the new look at once together with everything else and does not stay in the former one.
  - A dungeon with lamps (12.24): translucent parts near a lamp light up and go dark together with the walls as you approach and walk away.
  - Dawn and dusk, entering a building and leaving it: the color and haze on the cobweb change together with the surroundings.

## 1al. Shader text after 19.12 (12.16)

The gateway does not need a restart: refresh the page; the built app, after `bat\21`.

- [ ] **Shader text after 19.12** (12.16, step 53). The edit of a shader's text (world light, haze, volume, fading copies, wetting) is now done once per kind of material and not for every new material.
  - Ride through Elwynn Forest and Stormwind: new trees, houses and ground appear lit and in the haze, as before; there are no black or "flat" objects.
  - Turn "Volume" («Объём») and its neural variant on and off: masonry and bark change at once on all objects, both those already standing and those that stream in later.
  - Rain: the ground and the pavement get wet, with rings from the drops and without them (the splash setting): both variants.
  - Change the graphics preset ("As in the original" («как в оригинале») ↔ enhanced) and walk on: new objects look according to the new preset.

## 2. Special conditions: when there is an opportunity

These need a second client (preferably the original Wow.exe), an installation with modules, the built app, a test serving setup, an account with 2FA, or the owner's decision.

- [ ] **One-time code (2FA)** (10.10). An account with two-factor protection: after the password a field for a six-digit code appears, the right code lets you in, a wrong one is refused.
- [ ] **A knockback through the eyes of a second client** (5.01). Under a shaman's Thunderstorm («Гром и молния») or a boss's blow the character flies in an arc and the keys do not steer; the second client sees the same arc upward.
- [ ] **Extra action bars are stored on the server** (3.32). Turn on an extra bar, then enter with the same character in another browser and in Wow.exe: the bar is visible.
- [ ] **A swimmer through the eyes of a second player** (5.06). The second client sees a swimmer the same way: shoulder-deep in the water.
- [ ] **A module that replaces the talent window** (3.26). With such a module (for example, retail-talents): N opens the module's window and closes it, Escape closes it too; the glyphs key opens the stock talent window on the glyphs tab, without "Loading error" («Ошибка загрузки»); resetting talents at a trainer opens the stock talent window with the question (3.45). An installation with the module is needed.
- [ ] **Module messages on entry** (9.03). With module addons: the windows get their data at once, and after an interface reload nothing arrives twice. An installation with modules is needed (now there is only default).
- [ ] **Updating the player's app** (10.17). Build with `bat\30 Players - build kit.bat`, copy `dist\player\WoWWebClient` into another folder, build once more; start `bat\31 Players - test locally.bat` with the parameter `browser`, then the copied exe with `--server-url=http://127.0.0.1:8091/`: in the corner there is "A new version is available" («Доступна новая версия»), "Update" («Обновить») downloads it, the app closes and opens as the new version. Keep a copy of the folder `.runtime\player-update-key`: without it the players will have to reinstall the app by hand once.
- [ ] **Electron: a renderer crash** (1.29). In the built app, end the renderer process in the task manager: the game reloads by itself; after three crashes in a minute there is an error message.
- [ ] **Garbage collections in the app** (12.16). Start the packaged app like this and send `gc-live.json` and a `webclientRecordFreezes()` recording from a city:

  ```
  WoWWebClient.exe --trace-startup=v8,disabled-by-default-v8.gc --trace-startup-format=json --trace-startup-duration=120 --trace-startup-file=gc-live.json
  ```

- [ ] **A full performance recording** (12.01, 12.07). About an hour: several scenes with three passes each with `webclientRecordFreezes()`: entering the world, a forest, a city, a dungeon, a fight. It is needed for the final FPS measurement (14.26); I will send detailed steps when you are ready. For the fight scene (12.12) a dungeon with bots is better: the `SMSG_SPELL_GO` line in `packets.byOpcode` shows whether the spell visuals are worth moving out of the packet's task.
- [ ] **Serving: the cache and closed pages** (10.13). On the test serving setup (the WSL address) open the game twice: the second time it is not downloaded again, and the service pages do not open from outside.
- [ ] **Restart of serving after a build** (10.15). On the test serving setup enter the game and build the data or an addon in TSWoW: at the top there is the countdown "The server will restart in M:SS" («Сервер перезапустится через M:SS»), after 5 minutes "The server is restarting after an update" («Сервер перезапускается после обновления») and a return to the login screen; when the gateway is up, "refresh the page" («обновите страницу»). Without players the gateway restarts at once.
- [ ] **The "Server unavailable" window** («Сервер недоступен») (10.16). Open the game with the gateway off: a window with the button "Retry" («Повторить»); after the gateway starts, the page loads by itself.
- [ ] **The reason for no pose acceleration over http** (10.18). On the test serving setup open the game in a browser over http: the performance panel has the line "on the main thread: the page is not isolated" («в основном потоке — страница не изолирована»); in the player's app, "in a worker" («в воркере»).
- [ ] **Several realms** (10.27). If you set up a second realm (a second `realmlist` row with another port or on another host): both are in the realm list, and the chosen one opens exactly itself, with its own characters on it.
- [ ] **Checking the settings** (10.19). `npm run doctor` reports whether the login and world servers and the gateway answer, and finds no errors in the settings.
- [ ] **Rendering in a worker** (12.14, ARC-2 S8). Since 22.10, in Electron the world is drawn in a worker by default (the FPS line "world N FPS · interface M FPS" («мир N FPS · интерфейс M FPS»)); in the browser it is drawn on the page, and the worker is there by `?renderworker=1`. The setting "Where the world is drawn" («Где рисуется мир»), in Graphics («Графика»), returns it to the page after a restart. On entry and on a teleport the loading screen stays a little longer, but the world is already in place when it lifts; the lines "Terrain"/"Environment" in the diagnostics window update; enter Stormwind from Elwynn: the floor, the indoor space, the fog and the water under the camera are as before; the name of the place is determined in buildings and cities.

  Go through the items:
  - the world is drawn; the window resizes and moves to a monitor with another scale;
  - teleport and map change; logout and repeated entry;
  - spells, auras, melee strikes and the reactions to them, emotes, the mount's trick, doors and elevators;
  - the target and focus rings, the ground targeting ring, the duel ring;
  - weather, indoors and outdoors, under water;
  - portraits in the frames, in the character window and in the stock windows;
  - changing graphics settings in the world;
  - the diagnostics window, the status line, FPS;
  - the tab in the background, then back.

  The city recordings were taken on 22.10 in Chrome and Electron (the analysis is in PERF_STATUS, step 25); the items above are left. Known: the world's assets are downloaded twice (the page and the worker; the HTTP cache helps), the statuses of the worker's clients are not shown, the formal benchmark is off in this mode.
- [ ] **Frames in the app** (12.21). The rebuilt app, your settings, "Show FPS" («Показывать FPS») on, Stormwind and
  Dalaran by day. The FPS line: "world N FPS · world CPU M ms · interface K FPS · …" («мир N FPS · ЦП мира M мс · интерфейс K FPS · …»).
  - If 1000 / N is about equal to M (for example, 40 FPS and 24 ms), the frame is limited by the processor.
  - If 1000 / N is noticeably larger than M (for example, 30 FPS and 15 ms), the frame waits for the video card or the screen; this did not happen on the test stand.
  - Look at both numbers twice: with another game running and without it. On the test stand a second game made the same frame
    1.4–2 times more expensive.
  - Write both numbers for each case.
- [ ] **Frames of the original for comparison** (14.25). Identical frames "Wow.exe / WebClient": the door of the Goldshire inn from inside; a slope at sunset on the classic preset; the night sky with the moon; clouds by day; the orange slime in Northrend; the minimap in the Stockade; a wet stone; "Mutilate" («Расправа») on the run; moonrise; an empty click on the ammo slot.

## 3. Final acceptance: at the end

End-to-end scenarios that have not been in the owner's marks yet.

- [ ] (14.15) A group and trade between two players: rolls, the ready check, the portrait menu.
- [ ] (14.16) Friends, ignore, /who.
- [ ] (14.17) A guild.

If it is not too much trouble, after a play session run these in the console (F12) and send the output: `webclientUnhandledOpcodes()`, `webclientPacketErrors()`, `frameXmlWorld().errors.length` (on 12.10 the first two were empty, which is good).
