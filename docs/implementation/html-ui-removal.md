# Removing the HTML interface: the list before removal

02.11.2026. Plan item 4.17. None of this has been removed yet. The owner's decisions: only the original WoW interface stays in the game, and the module windows are removed together with the HTML interface.

How the list was made: the import graph of `src/` and an analysis of the symbols that the original interface takes from `src/browser/ui/`. This is a static analysis; it was not checked in the game. The boundaries of the groups are refined during the split.

## The main point

The original interface now works by the scheme "our own frame first, otherwise HTML": `if (!toggleFrameXmlBags()) toggleAllBags()`. An HTML window appears when the original frame did not pass its check or did not load. This is what happened with the windows the owner saw on 01.11 next to the original ones (commit b1f65b1).

After the removal there is no such fallback: a failure of the original frame means that the window does not open. So the first stage is to measure how often the fallback fires in ordinary play and to close the cases found.

## How much code

`src/browser/ui/` without `framexml_compat`: 166 files, 50,858 lines.

| Group | Files | Lines | What we do |
| --- | --- | --- | --- |
| Logic without DOM, needed by the original interface | 42 | 8,830 | stays |
| Engine overlays | 12 | 1,718 | stays |
| Tools | 11 | 2,133 | stays |
| Mixed files | 19 | 10,428 | extract what is needed, remove the rest |
| Logic called only by the wiring | 5 | 589 | decide during the split |
| Windows and HUD | 65 | 16,219 | remove |
| Module windows | 12 | 10,941 | remove |

`ui/framexml_compat/` (23 files, about 15 thousand lines) is the renderer of the original interface itself, and it stays. The `framexml/` folder does not change either, except for the places where it calls HTML windows.

## Remove: windows and HUD (65 files)

- **Character and HUD:** CharacterSheet, CharacterSheetModel, UnitFrame, UnitFrames, Auras, CastBar, MirrorTimers, PetBar, Totems, VehicleBarGates, EquipmentSets, EquipmentSetModel, DragGhost, Slots, ItemSlots, ItemTargetClick, Widgets, Actions.
- **NPCs and trade:** Npc, NpcWait, VendorRepair, VendorRefund, VendorRefundRows, VendorQuantity, Bags, Bank, GuildBank, GuildBankModel, BarberShop, Petition, StableControls, NativeGiftWrap.
- **Social and groups:** Social, SocialPanel, ContactsModel, ChannelRoster, GroupMenu, GroupModel, LootRolls, LootRollModel, ReadyCheck, InteractionPrompts, LfgWait, LfgQueueClock, GmTickets.
- **Other windows:** WorldMap, WorldMapQuestPlacement, Calendar, CalendarModel, CalendarEditor, Talents, TalentTree, GlyphSockets, PetSpellbook, Reputation, Scoreboard, ScoreboardModel, ArenaWindow, ArenaModel, CombatLog, WorldView.
- **Styling:** NativeUiSkin, SettingsNavigation.

## Split: mixed files (19)

The original interface takes logic from them, and the rest of them is HTML.

| File | What must be kept |
| --- | --- |
| Spellbook | `castSpell`, loading of the spell data |
| ActionBar | `useSlot`, `getActionBarPage` |
| Professions | `craftProfessionRecipe`, `castProfessionRecipeOnItem`, `castProfessionRecipeOnTradeSlot`, `professionCraftRemaining`, `stopProfessionCraftRepeat` |
| Minimap | `currentAreaId`, `minimapWidgetAdapter`, the canvas that MinimapCluster borrows |
| Portraits | the portrait canvases that the original frames borrow, `setQuestGiverPortrait` |
| Frames | `visibleEquipmentFor`, unit models |
| Settings | storing and applying the settings: `settingOn`, `setSetting`, `watchSettingsApplied` |
| ChatDock | `combatHistory`, `onCombatEntry` |
| GameMenu | `cancelLogoutRequest`, `logoutPending`, `requestQuitToLogin`, `registerGameMenuAddonButton` |
| Windows | `registerEscapable` |
| Mail | `mailDraftAttachments` |
| Socketing | `newSocketInfoFromLua` |
| Macros | `frameXmlMacroStore` |
| Tracking | `isTracking`, `trackingSpellsOf`, `trackingFieldsSignature` |
| QuestLog | the quest log data that the original interface reads |
| Dom | only the elements that are still needed will remain |
| Guild, KeyBindings, NativeHudReplacement | probably not needed: the "is the HTML window open" checks go away together with the windows |

## Stays

- **Engine overlays:** HeadOverlay (bubbles, damage numbers), OverlayModel, NamePlates, LoadingScreen with Art and Worker, DeathScreenEffect, Notices, NoticeModel, Strings, Format, DebuffType.
- **Tools:** GmConsole, GmCommands, Diagnostics, DebugTab, PacketsModel, PacketsTab, PacketDiagnosticsReport, PerformanceCapture, PoseWorkerStatus, FpsCounter, FpsCounterText.
- **Logic:** ItemTooltip, Chat, ChatFormat, ChatLink, ChatInputOwner, CombatLogModel, SettingsModel, SettingsSections, EnhancedGraphics, EnhancedPresetRevision, ComparisonProfile, UnitSnapshot, Skills, SpellText and its modules, SpellNames, SpellRanks, SpellbookTabs, MacroModel, GuildModel, ProfessionRules, CharacterCreation, CombatCommands, NativeTargetCommands, PossessActionBar, ActionBarStockLayout, ActionDrag, IconImage, NpcText, QuestObjectiveMarkers, QuestTimer, WorldMapHierarchy, MinimapGossipPoi, NativeItemLocks, ItemDurationText, ItemTooltipExtensions, LogoutCountdown.
- **Decide during the split:** UnitTooltip, ActionBarAccountWiring, HudKeys, WelcomeHints, UnitFrameRefresh.
- **Graphics settings:** the "WebClient" category in the original settings is built from the same model (`FrameXmlOptions.ts` walks `SETTING_GROUPS`), so our graphics improvements stay available. This still has to be checked in the game.

## Module windows: remove

The owner's decision of 02.11. WindowSchema, WindowBuilderModel, WindowRender, ModuleLoader, WindowBuilder, WindowExpression, WindowBindings, WindowActions, WindowRegistry, WindowsTab, ModuleClient, WindowPatch — windows from `content/ui/*.json`, the tswow-content-studio format.

- `tswow-install/modules`, `TsWowModules`, `tswow-ai-made-modules` and `tswow-content-studio` have no such files. There are only two test screens in the `test` module on CleanTswow.
- Module interfaces in Lua (addons) work through the original interface and do not depend on these files.
- `WindowSchema` is imported by 33 files of `ui/`, and 6 of the imports come from files that stay. They can be removed only together with the split of the other windows.
- After the removal, windows from content-studio stop being shown in the client. The code stays in the Git history.
- The "Windows" («Окна») tab in the diagnostics window and the window editor go away with them.

## What disappears for the player and the developer

- The setting "Original WoW interface" («Оригинальный интерфейс WoW»), `?framexml=0`, the "WebClient interface + addons" mode (plan item 9.01).
- `?legacy-login` and the old login forms in `index.html` (`login-panel`, `character-panel`).
- The fallback HTML windows. A failure of the whole interface, which now ends with the words "WebClient is used" («используется WebClient»), must show a clear screen with the reason.

## What else may depend on HTML

Comments in the code say that these cases are left to HTML. Stage 1 must confirm each one. The comments are sometimes outdated: the boss frames and the bank already have original owners, although `FrameXmlWorldMount.ts:680` and `:695` say the opposite.

| Case | Where it is stated |
| --- | --- |
| "Enter Battle" («Войти в бой») while BattlefieldFrame is not listening | `FrameXmlPopupsController.ts:22` |
| Stable rows on top of the character window | `FrameXmlWorldMount.ts:773` |
| The vehicle row without the vehicle tables | `FrameXmlWorldMount.ts:718` |
| A server question while the name is still unknown | `FrameXmlServerPrompts.ts:26`, `FrameXmlPopups.ts:813` |
| Actions at the target frame | `FrameXmlWorldMount.ts:310` |
| The dungeon finder reward without AlertFrames.xml | `FrameXmlLfd.ts:1031` |
| Invitations, duels, resurrection | `FrameXmlPopupsNative.ts` |
| GM tickets | `FrameXmlWorldMount.ts`, the `toggleGmTickets` call |

## Order of work

Each stage is a separate local commit with a type check and tests. Nothing is removed irrevocably before the checks in the game: the code stays in the Git history.

1. **Measure.** Temporarily write every appearance of an HTML window under the original interface to the console. Go through ordinary play, close the cases found.
2. **Remove the old login.** Done 02.11: removed `?legacy-login`, the forms in `index.html`, 480 of the 630 lines of `app/Login.ts`. If the login screen did not load, there is now a message and a "Retry" («Повторить») button instead of the old forms.
3. **Remove the switch.** Done 02.11: removed the setting, `?framexml=0` and the addons-only mode. If the interface did not load, the world is covered by a screen with the reason and a "Retry" («Повторить») button.
4. **Remove the fallback paths.** Done 02.11: the keys, chat commands, micro buttons, the game menu and `EnterWorld.ts` address only the original windows; `/barber` and the `toggleKeyBindings` action are removed; the HTML game menu is deleted. HTML windows are still drawn but not visible: a single rule in `style.css` hides them, and removing it brings them back. If the check of an original window fails, a message with the reason appears and the window does not open. The question about saving to a dungeon without a boss table is now asked by the original dialog, not by HTML. Only the fallback paths of chat input remain (`chatInput.focus()`): stage 6 removes them together with the HTML chat.
5. **Split the mixed files** and move `FrameXmlWorldMount.ts` to the extracted logic. Three parts of four are done (02.11, commits f6d25fc, 4c232e4, cc33132), then the work was stopped by the owner's decision: it is expensive, and the player sees no difference. Part 4 remains, see the section "Where we stopped".
6. **Remove the windows and the HUD** in batches and take their calls out of the wiring: `app/EnterWorld.ts` 149 symbols, `app/Login.ts` 70, `input/Actions.ts` 46, `game/Loop.ts` 45, `input/Controls.ts` 24, `main.ts` 17. The most frequent dependency is `Widgets`: 20 files import it.
7. **Clean up.** `style.css` (3,992 lines), `index.html`, `Dom.ts`, the tests.

## Where we stopped (02.11)

Stages 1–4 are done, stage 5 is three quarters done. The game works: the windows are only the original ones, the HTML windows are still in the code, but a rule in `style.css` hides them. It is better to continue in a new session: start with this section, part 4 of stage 5.

**Extracted from HTML:** `TrackingSpells`, `MacroStore`, `MacroRun`, `PetCommands`, `EscapeWindows`, `TooltipTypes`, `ToolWidgets`, `SpellCast`, `SpellData`, `SpellTooltip`, `ActionSlots`, `ProfessionCraft`, `EquipmentSetUse`, `SettingsWindow` (the window is separated from `Settings.ts`; it is the window that gets removed), `UnitModels`, `UnitNames`, `CombatHistory`, `QuestLogData`, `HtmlWindowHosts`.

**Stay, although they were on the removal list:** `Tooltip.ts` (used by `NativeAppShell`, `GmConsole`, `HeadOverlay`, `ItemTooltip`, the object name card in `Controls`) and `ActionBarAccountSync.ts`. `ActionBarAccountWiring.ts` can probably be removed: with `nativeHud: () => false` it does almost nothing.

**Part 4 of stage 5: what must survive the removal of the windows.** These are side effects inside the HTML code that the game depends on. Each one has to be moved before stage 6.

| Where | What it does | What it affects |
| --- | --- | --- |
| `Npc.ts`, around lines 433–439 and 1061 | `notifyFrameXmlTaxi`, `Charters`, `Stable`, `Battlemaster`, `Gossip` are called from the drawing functions | the original NPC and flight windows do not learn about the events |
| `Social.ts`, `Guild.ts` and other `show*` | the show functions print lines to the chat (see `FrameXmlPopupsNative.ts`) | messages about invitations and duels; the other `show*` from `EnterWorld` are not checked yet |
| `Frames.showTarget` | `setTargetPortrait`, `showAuras` → `setUnitAuraAppearance`, the object template request | the target portrait, how units look |
| `Frames.bindPlayerHud` | `setPlayerPortrait` | the player portrait |
| `WorldView.showWorldState` | requests for mount models and metadata, `showTarget` | models; the pass was not read in full |
| `CombatLog.ts` | `pushCombatLine`, `logSwing` (combat history, `showFloatingText`) | the original combat log, damage numbers |
| `QuestLog` | `showQuestLog` and `renderQuestTracker` request the metadata of quest objectives | objective names in `HeadOverlay` |
| `ChatDock` | `setNativeChatInputOwner` on load | the chat keys until the original chat is up |
| `PetBar.ts` | the question on releasing a pet hangs on HTML | without it the key releases the pet without a question |
| `ActionBar.showActionBar` | `--bottom-bars`, `--side-bars`, `notifyHudLayout` | check whether anything that stays reads them |

**Stage 6, HTML without an original replacement:** the row of vehicle buttons (`.is-vehicle`), the actions at the target frame, the boss and arena frames, the loading screen (the interface takes 19 seconds on average to come up, and the loading screen does not wait for it).

**Outside this item:** there are files with CRLF on disk that git does not see (`git ls-files --eol | grep w/crlf`); normalize them before a full run. The full run was not started after stage 4 and the parts of stage 5; the affected files were checked.

## Stage 1: the offline result (02.11)

The test stand: the original interface over a fake `WorldClient`, the windows are opened through the real key table (`input/Actions.ts`), a temporary counter `ui/HtmlFallbackWatch.ts` watches the page.

- **Windows by keys:** 14 of 14 opened as the original frame, no HTML appeared, 0 Lua errors. Checked: character, bags, key ring, backpack, spellbook, PvP, dungeon finder, talents, skills, quest log, world map, reputation, friends, key bindings.
- **At rest** only the empty `#raid-frames` is visible, 8 pixels high. This is the HTML raid grid; the original client does not have it.
- **A bug was found and fixed.** The original code disables the bag buttons while the game menu is open (`Disable_BagButtons`). A bag key at that moment gave a `Click` refusal, our code took it for a breakage and silently handed the bags to HTML until the end of the session. Such a press now does nothing, as in the original client.
- **The world map** without zone data opens HTML: the check of the original map waits for `/dbc/areas` and the player's position. After the removal the map simply does not open until the zones are loaded.
- **A small thing remains:** the `toggleKeyBindings` action (no key by default) closes the key window bypassing the menu, and the bag buttons stay disabled until the menu is opened next. The original client has no such action; it goes away in stage 4.
- **Not covered by the test stand:** NPC windows, server questions, group, battleground, vehicles. They need a real server; the live measurement will check this (LIVE_CHECKS, section 1c).

## Measurement in the game (02.11)

Two entries into the game, at least 12 minutes in the last one. The counter records only what appeared on the screen, so it does not know which windows were opened during that time.

- **HTML windows:** not one appeared. The fallback path never fired, and the list of failed checks is empty (it is kept only for the current entry).
- **`#head-overlay`** (bubbles, damage numbers) and **`#notices`** (refusals and hints, 4 times, 25 seconds): both are in the "Stays" list and do not count as fallback windows. The log does not keep what exactly `#notices` showed; there are 82 calls of `notice()` in the code, and under the original interface some of them could go to `UIErrorsFrame`. Look at this during the split, in stage 5.
- **The original interface takes 19 seconds per entry on average to come up** (37 seconds for two entries). The loading screen does not wait for it: it is taken down when the terrain and collision are ready. While the HTML panels exist, they cover the gap; in stage 6 check whether the player is left in the world with no interface at all, and if so, hold the loading screen until it appears.
- **Not confirmed:** NPC windows, server questions, group, battleground and vehicles on a real server, if they did not come up during this play session. After stage 4 a failure in them will mean that the window did not open.

## Tests

An estimate by the file names in the tests: 18 test files go away together with the windows, 116 will have to be edited. There are 1,309 test files in total, of which 1,018 do not name any `ui/` files. The script may have missed tests that are tied to the source code indirectly.
