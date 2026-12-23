// The DBC tables this client reads, or is about to.
//
// Definitions come from WoWDBDefs and are vendored under tools/dbd/ so the build needs no
// network. `node tools/fetch-dbd.mjs` refreshes them. Keep the list to tables that are actually
// used: every entry is a file we carry and a licence obligation (see tools/dbd/README.md).

export const DBD_TABLES = [
  // Already read by the gateway and the generators.
  "AnimationData",
  "BattlemasterList",
  "CharSections",
  "CreatureDisplayInfo",
  "CreatureDisplayInfoExtra",
  "CreatureFamily",
  "CreatureModelData",
  "GameObjectDisplayInfo",
  "ItemDisplayInfo",
  "Map",
  "Spell",
  "SpellIcon",

  // Character appearance: geoset selection and the 512x512 skin atlas. Note that
  // CharComponentTextureSections is Cataclysm-era; in 3.3.5 the atlas rectangles are fixed in
  // the client, so there is no table to read them from.
  "CharBaseInfo",
  "CharHairGeosets",
  // What a freshly created character is wearing. Keyed on (race, class, sex) and carrying 24
  // parallel slots of item, *display* item and inventory type — the display column is what the
  // creation screen's 3D preview needs, so no `Item.dbc` chain is walked. Written in this
  // repository — see tools/dbd/README.md.
  "CharStartOutfit",
  "CharacterFacialHairStyles",
  "ChrClasses",
  "ChrRaces",
  "HelmetGeosetVisData",
  "ItemVisuals",
  "ItemVisualEffects",

  // Sound.
  "SoundEntries",
  "SoundEntriesAdvanced",
  "CreatureSoundData",
  "ZoneMusic",
  "ZoneIntroMusicTable",
  "FootstepTerrainLookup",
  "TerrainType",
  // The wind and the crickets: `AreaTable.AmbienceID` names a row here and that row names two
  // `SoundEntries` kits, day and night. Written in this repository — see tools/dbd/README.md.
  "SoundAmbience",
  // What a weapon sounds like when it lands, misses, is parried or is blocked. `WeaponImpactSounds`
  // is keyed on the weapon's subclass and its own material, `WeaponSwingSounds2` on the swing size
  // `ItemSubClass` gives that subclass, and `Item` says which subclass and material an entry is.
  "WeaponImpactSounds",
  "WeaponSwingSounds2",
  "ItemSubClass",
  "Item",
  // The interface's own noises under the names the client's own Lua calls them, for the ones
  // `SoundEntries.Name` does not spell the same way.
  "UISoundLookups",

  // World: zones, sky, water.
  "AreaTable",
  "AreaPOI",
  "Light",
  "LightParams",
  "LightIntBand",
  "LightFloatBand",
  "LightSkybox",
  "LiquidType",
  // 05.10-A7b-5 (7.09): the vertex format and flags a LiquidType.MaterialID names (3 rows: 1 water,
  // 2 magma/slime with height+UV, 3 procedural). Written in this repository — see tools/dbd/README.md.
  "LiquidMaterial",
  // The world-entry curtain: `Map.LoadingScreenID` names a row here, and the row names the art
  // and whether a `…Wide.blp` twin ships. Written in this repository from the 3.3.5a file's own
  // header (4 fields, 16-byte records).
  "LoadingScreens",
  // What grows on the ground. An ADT texture layer carries a `GroundEffectTexture` id; the row
  // names up to four `GroundEffectDoodad` models with their weights, how many of them a detail
  // cell gets, and the `TerrainType` a footstep on it plays. Both definitions were written in this
  // repository — see tools/dbd/README.md.
  "GroundEffectTexture",
  "GroundEffectDoodad",
  // Floor-indexed, bounded map sheets used by the original WorldMapFrame APIs. The local
  // TSWoW DungeonMap row type and this build's DBC header both describe eight 32-bit fields.
  "DungeonMap",
  "WorldMapArea",
  "WorldMapContinent",
  "WorldMapOverlay",
  "WorldMapTransforms",

  // Spells and talents.
  "SpellCastTimes",
  "SpellCategory",
  "SpellDuration",
  "SpellRadius",
  "SpellRange",
  "SpellDescriptionVariables",
  "SpellVisual",
  "SpellVisualEffectName",
  "SpellVisualKit",
  "SpellVisualKitModelAttach",
  "Talent",
  "TalentTab",
  "SkillLine",
  "SkillLineAbility",
  // The eight headings of the skills window. SkillLine.CategoryID points here; the localized
  // name and SortIndex are client data, not a web-client ordering convention.
  "SkillLineCategory",

  // Flight-master labels and the directed graph used to build CMSG_ACTIVATETAXIEXPRESS routes.
  // A discovered TaxiNodes bit is not evidence that a direct TaxiPath edge exists.
  "TaxiNodes",
  "TaxiPath",

  // What it takes to open a chest, an ore vein, a herb or a locked door. The server computes the
  // spell itself and accepts it even from a player who does not know it, but only if the client
  // sends exactly that one — so the client has to work it out the same way, from here.
  "Lock",
  // 05.10-5.17: a lock type's CursorName, the cursor 0x0070F9B0 shows over a locked object (a
  // dataset's own types, such as 1000 «Лесозаготовка» ("Lumbering") → Mine). Written in this repository — see
  // tools/dbd/README.md.
  "LockType",

  // Items, factions, emotes.
  "Faction",
  "FactionTemplate",
  "GemProperties",
  "ItemSet",
  "Emotes",
  "EmotesText",
  // EmotesTextData holds the sentences themselves; EmotesText only holds row ids into it. See
  // the local-addition note in tools/dbd/README.md.
  "EmotesTextData",
  // Client-media overlay only: maps a text-emote variant and source race/sex to a SoundEntries
  // row. It is deliberately not a gameplay table and is extracted beside visual patch metadata.
  "EmotesTextSound",
  "LFGDungeons",

  // Lifts and trams. The server never moves a GAMEOBJECT_TYPE_TRANSPORT — its relocation code is
  // commented out — so the path is the client's to walk, and these two tables are the path.
  "TransportAnimation",
  "TransportRotation",
];
