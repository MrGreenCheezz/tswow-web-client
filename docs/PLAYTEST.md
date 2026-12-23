# WoW WebClient playtest

Thank you for agreeing to help. WoW WebClient is a World of Warcraft 3.3.5a client that runs in a
browser or in a small app. You do not need to install the game itself: everything comes from the server.
The client is still in development, so bugs are expected. Finding them is what this test is for.

## 1. How to get in

**The app is the better choice** (more stable and faster than a browser):

1. Unpack the whole `WoWWebClient.zip` you were sent into any folder you can write to
   (for example `Documents\WoWWebClient`, but not `Program Files`).
2. Run `WoWWebClient.exe`. If Windows shows "Windows protected your PC" («Система Windows защитила ваш компьютер»),
   that is because the program has no digital signature: press "More info" («Подробнее») → "Run anyway" («Выполнить в любом случае»).
3. Enter the login and password you were sent.

**Or a browser:** open the link you were sent (`http://…:8091/`) in Chrome, Edge or another
Chromium browser. Firefox and Safari have not been tested.

Keys in the app: **F11** is full screen, **Ctrl+R** reloads, **F12** opens the developer
tools (you will need them for a report, section 4).

If the window says "No connection to the server" («Нет связи с сервером»), the server is off. The app will connect by itself
once the server is running.

## 2. What to try

You do not have to do all of it: play as usual and note what goes wrong. If you checked something from the
list and it is fine, that is useful to know too.

**Login and character**
- The login screen, choosing a realm, creating a character (race, class, appearance), entering the world.
- Leaving to the character menu and entering again.

**Movement and camera**
- Running, jumping, swimming, jumping out of the water near the shore.
- Camera: the mouse wheel, turning with the left and right buttons, indoors (does it go into walls and the ceiling).
- Flying on a gryphon or a wyvern, ships and zeppelins, elevators.

**Combat and abilities**
- Attacking, spells, action bars, dragging abilities out of the spellbook.
- Tooltips of spells and items: numbers, not formulas.
- Death, the ghost, resurrection at the body or at the spirit healer.

**Interface**
- Bags, equipment, the character window, talents, the spellbook.
- Quests: accept, complete, turn in; the quest log, tracking, the world map and the minimap.
- Vendors, trainers, mail, auction house, bank.
- Settings (Esc → Settings («Настройки»)): graphics, sound, controls, key bindings.

**Together**
- A group: inviting, trading, loot rolls, the portrait menu.
- The dungeon finder and the dungeon itself.
- Whether you can see each other, and whether other players move smoothly.

**Graphics and speed**
- How different zones look by day and by night, weather, water.
- Smoothness: where the FPS drops, where the game freezes.
- Switching the graphics between "classic / enhanced" («классическая / улучшенная») in the settings.

## 3. What is already known

No need to write about these:
- Sound and chat do not fully work; we will finish them later.
- The first visit to a new zone can take long: the server prepares models and textures on the first request.
- The app has no digital signature, so Windows warns you on the first start.

## 4. How to report a problem

The more detail, the better. For each problem:

1. **What happened** and **what you expected**.
2. **Where**: the zone, the approximate place, the time of day in the game.
3. **How to repeat it**: what you did before it. Does it happen again?
4. **A screenshot** (Win+Shift+S) or a short video.
5. **The app or a browser** (which one).

Once, at the start, send your computer's specs: processor, video card, memory,
screen resolution, monitor refresh rate (Hz).

**If something broke** (a window does not open, a button does not work, everything froze): press **F12**,
open the **Console** tab, paste these one at a time and send the result (a screenshot or text):

```
webclientUnhandledOpcodes()
webclientPacketErrors()
frameXmlWorld().errors.length
```

Red lines in the same Console tab are useful too.

**If it is slow**: in the place where it is slow, run `webclientRecordFreezes()` in the Console,
close the console (F12) and play for a minute. The recording runs for 60 seconds, then the report file is saved by itself.
Send it.

## 5. Overall impressions

At the end, a few words:
- What you liked, and what annoyed you the most.
- How close it is to the original client (if you have played it).
- Convenience: controls, interface, loading speed.
- Would you keep playing like this, and what has to be fixed first for that?
