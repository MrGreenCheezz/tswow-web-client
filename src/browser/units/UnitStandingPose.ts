// What a unit does standing still when no packet pose owns it: 6.03 and 6.04 (line A7a, slice C).
//
// The original client keeps two things here that the renderer used to flatten to `Stand`:
// * `UNIT_NPC_EMOTESTATE` (field 83, `Unit::SetEmoteState`, `Unit.h:970-971`): a stance the unit
//   holds — the blacksmith hammering, the miner, the dancer. It replaces Stand; the unit still walks
//   and runs, and the stance is back the moment it stops. That is why it is a *base*, not a queue
//   entry: `unitActionEndsOnMovement` erases a held emote for good, and the field does not change
//   again, so there would be nothing to bring it back.
// * `UNIT_FLAG_IN_COMBAT` (0x00080000, `UnitDefines.h:154`): the combat stance between swings,
//   Ready1H/2H/2HL/Bow/Rifle/Thrown/Unarmed by what the unit holds.
//
// 12.10 6.03, read in Wow.exe 3.3.5a 12340: the field's callback (0x0073f4b0, registered for unit offset 0x134 by
// 0x00741d00) only re-picks the unit's animation (0x0073ac30(0, −1)), and the one reader that turns the value into
// a pose is 0x007171c0, a rung of the base-animation chain 0x00724500 — after movement, the stand state (0x0071e1f0)
// and the attack stance (0x0071e0d0), before the swim idle, the crouch and Stand (0x0071e340). It plays the
// Emotes.dbc row's AnimID (+8) **whatever its EmoteSpecProc**: a SpecProc-0 row — ONESHOT_TALK 1 (85 creature_addon
// rows of the TDB dump), ONESHOT_READYBOW 48 (64), ONESHOT_SPELLPRECAST 50 (41), ONESHOT_ATTACK1H 36 (15, the
// soldiers at their training dummies) — is held and looped like any stance (05.10 played it once, on a change),
// and a row with AnimID 0 — STATE_SLEEP 12, STATE_SIT 13, STATE_DEAD 65, STATE_KNEEL 68, STATE_AT_EASE 313 — is
// Stand, not the stand state its EmoteSpecProcParam names (05.10 mapped 12/13/65/68 to stand states; nothing in
// Wow.exe reads SpecProc for the field but the sound of 0x00746ad0, SpecProc 2 only). The one exception: the unit
// the player's interaction window is open on (0x00bd07a8) sets aside a row with EmoteFlags 0x2000 — the miner
// stops and looks at the player, whom 0x00735f60 turns it to face (world/UnitFacing.ts).
//
// Everything here is pure and allocation-free per frame: the ladders are built once per value and
// shared, so a city of 500 units pays a field read and a comparison each.

import { ANIMATION_IDS, EMOTE_ANIMATIONS, EMOTE_FLAGS } from "../../generated/animations.js";
import { UPDATE_FIELDS } from "../../generated/updateFields.js";
import { weaponAnimTable } from "./WeaponAnimations.js"; // 05.10-A7a-D 6.06: /dbc/weapon-anims

/** `UNIT_FLAG_IN_COMBAT`, `UnitDefines.h:154`; the same constant `world/FactionRules.ts` exports. */
const UNIT_FLAG_IN_COMBAT = 0x00080000;
/** `SHEATH_STATE_*` (`SharedDefines.h`): byte 0 of `UNIT_FIELD_BYTES_2`. */
const SHEATH_STATE_UNARMED = 0;
const SHEATH_STATE_RANGED = 2;

const EQUIPMENT_SLOT_MAINHAND = 15;
const EQUIPMENT_SLOT_RANGED = 17;
const INVENTORY_TYPE_WEAPON = 13;
const INVENTORY_TYPE_RANGED = 15;
const INVENTORY_TYPE_TWO_HAND = 17;
const INVENTORY_TYPE_WEAPON_MAIN_HAND = 21;
const INVENTORY_TYPE_THROWN = 25;
const INVENTORY_TYPE_RANGED_RIGHT = 26;

/** The six values of `ItemSubClass.WeaponReadySeq`, decoded against the subclasses (line A7a, A7-M3). */
const enum ReadySeq { TwoHand = 0, TwoHandLoose = 1, OneHand = 2, Bow = 3, Rifle = 4, Thrown = 5 }

/**
 * `ItemSubClass.dbc` class 2, column `WeaponReadySeq`, by subclass (read 05.10 from the dataset:
 * `.runtime/re-2026-10-05/A7a-C/probe-ready.mjs`). A fallback written into the code until the
 * `/dbc/weapon-anims` route of slice D (6.06) publishes the column; the values are the table's, not
 * guesses — including the two that differ from the attack-side `WeaponPose`: a crossbow (18) stands
 * like a rifle (4), and a wand (19) like a one-hander (2).
 */
const WEAPON_READY_SEQ: readonly ReadySeq[] = [
  /* 0 axe */ ReadySeq.OneHand, /* 1 axe2 */ ReadySeq.TwoHand, /* 2 bow */ ReadySeq.Bow,
  /* 3 gun */ ReadySeq.Rifle, /* 4 mace */ ReadySeq.OneHand, /* 5 mace2 */ ReadySeq.TwoHand,
  /* 6 polearm */ ReadySeq.TwoHandLoose, /* 7 sword */ ReadySeq.OneHand, /* 8 sword2 */ ReadySeq.TwoHand,
  /* 9 obsolete */ ReadySeq.OneHand, /* 10 staff */ ReadySeq.TwoHandLoose, /* 11 exotic */ ReadySeq.OneHand,
  /* 12 exotic2 */ ReadySeq.OneHand, /* 13 fist */ ReadySeq.OneHand, /* 14 misc */ ReadySeq.OneHand,
  /* 15 dagger */ ReadySeq.OneHand, /* 16 thrown */ ReadySeq.Thrown, /* 17 spear */ ReadySeq.TwoHandLoose,
  /* 18 crossbow */ ReadySeq.Rifle, /* 19 wand */ ReadySeq.OneHand, /* 20 fishing pole */ ReadySeq.TwoHandLoose,
];

function ladder(...names: readonly string[]): readonly number[] {
  const out: number[] = [];
  for (const name of names) {
    const id = ANIMATION_IDS[name];
    if (typeof id === "number" && !out.includes(id)) out.push(id);
  }
  return out;
}

/**
 * The stance for each `WeaponReadySeq`, best first. The fallbacks behind the first rung are what a
 * creature rig without that stance should stand in; AnimationData's own `Fallback` (Ready2HL → 25,
 * not 27) would skip the two-hander, which a polearm-wielding rig without 28 does have.
 */
const READY_LADDERS: readonly (readonly number[])[] = [
  ladder("Ready2H", "Ready1H", "ReadyUnarmed"),
  ladder("Ready2HL", "Ready2H", "Ready1H", "ReadyUnarmed"),
  ladder("Ready1H", "ReadyUnarmed"),
  ladder("ReadyBow", "ReadyUnarmed"),
  ladder("ReadyRifle", "ReadyBow", "ReadyUnarmed"),
  ladder("ReadyThrown", "ReadyUnarmed"),
];
export const READY_UNARMED: readonly number[] = ladder("ReadyUnarmed");

interface HeldItem { slot: number; inventoryType: number; subClass?: number }

function readySeqOf(item: HeldItem): ReadySeq | undefined {
  const type = item.inventoryType;
  const weapon = type === INVENTORY_TYPE_WEAPON || type === INVENTORY_TYPE_TWO_HAND
    || type === INVENTORY_TYPE_WEAPON_MAIN_HAND || type === INVENTORY_TYPE_RANGED
    || type === INVENTORY_TYPE_THROWN || type === INVENTORY_TYPE_RANGED_RIGHT;
  // A relic in the ranged slot is class 4: its subclass would read as a class-2 sword.
  if (!weapon) return undefined;
  // 05.10-A7a-D: the route's WeaponReadySeq (WeaponAnimations.ts); this file's table stays the fallback.
  if (item.subClass !== undefined) return (weaponAnimTable().subclass(item.subClass)?.ready as ReadySeq | undefined) ?? WEAPON_READY_SEQ[item.subClass];
  // Appearance payloads from before the optional subclass: the inventory type is all there is.
  switch (type) {
    case INVENTORY_TYPE_TWO_HAND: return ReadySeq.TwoHand;
    case INVENTORY_TYPE_WEAPON:
    case INVENTORY_TYPE_WEAPON_MAIN_HAND: return ReadySeq.OneHand;
    case INVENTORY_TYPE_RANGED: return ReadySeq.Bow;
    case INVENTORY_TYPE_THROWN: return ReadySeq.Thrown;
    // 26 is guns, crossbows and wands alike; without the subclass nothing tells them apart.
    default: return undefined;
  }
}

/**
 * The combat stance for what the unit is holding *now*: a drawn melee weapon is the main hand's
 * subclass, a drawn ranged weapon the ranged slot's, empty hands ReadyUnarmed. An off-hand alone
 * does not make a stance — the original's table is keyed by the main hand.
 *
 * Sheathed weapons (`SHEATH_STATE_UNARMED`) make no stance at all: the unit keeps Stand. A caster
 * fights with its weapons away, and whether Wow.exe raises its fists between casts is not known
 * here (open for the 14.25 side-by-side); Stand is what this client always drew, so the unknown
 * case keeps it rather than guessing a boxer's guard.
 */
export function readyStance(attached: readonly HeldItem[] | undefined, sheath: number | undefined): readonly number[] | undefined {
  if (sheath === SHEATH_STATE_UNARMED) return undefined;
  if (attached === undefined) return READY_UNARMED;
  if (sheath !== SHEATH_STATE_RANGED) return meleeReadyStance(attached); // 6.04 (15.11, combat7): 0x00714dd0
  for (const item of attached) {
    if (item.slot !== EQUIPMENT_SLOT_RANGED) continue;
    const seq = readySeqOf(item);
    return seq === undefined ? READY_UNARMED : READY_LADDERS[seq] ?? READY_UNARMED;
  }
  return READY_UNARMED;
}

/** 6.04 (15.11, combat7): the inventory types of class-2 items (CombatAnimations.ts' list): weapon, ranged, 2H, MH, OH, thrown, ranged-right. */
const WEAPON_INVENTORY_TYPES: ReadonlySet<number> = new Set([13, 15, 17, 21, 22, 25, 26]);
const EQUIPMENT_SLOT_OFFHAND = 16;

/**
 * 6.04 (15.11, combat7): Wow.exe's melee stance selector 0x00714dd0 (re-2026-11-15/combat7/g2.c), which the attack
 * stance rung 0x0071e0d0 plays for a unit with a melee target of its own (+0xa20) when no stance is named (+0xb88 −1)
 * and it is not swimming (0x29). A hard-coded table, like the parry's 0x0073b050 — ItemSubClass.WeaponReadySeq is not
 * read: the main hand's item when it is a weapon (class 2), else the off hand's; by its subclass 0 4 7 11 13 14 15 20 →
 * Ready1H (26); 1 5 8 12 → Ready2H (27), Ready1H when the off hand holds anything (Titan's Grip); 6 10 17 → Ready2HL
 * (28); any other subclass, or no weapon in either hand → ReadyUnarmed (25). A payload without the subclass falls back
 * on the inventory type (two-hand → Ready2H, else Ready1H), as the swing's ladder does.
 */
function meleeReadyStance(attached: readonly HeldItem[]): readonly number[] {
  let main: HeldItem | undefined;
  let off: HeldItem | undefined;
  for (const item of attached) {
    if (item.slot === EQUIPMENT_SLOT_MAINHAND) main = item;
    else if (item.slot === EQUIPMENT_SLOT_OFFHAND) off = item;
  }
  const weapon = main !== undefined && WEAPON_INVENTORY_TYPES.has(main.inventoryType) ? main
    : off !== undefined && WEAPON_INVENTORY_TYPES.has(off.inventoryType) ? off : undefined;
  if (weapon === undefined) return READY_UNARMED;
  if (weapon.subClass === undefined) {
    return weapon.inventoryType === INVENTORY_TYPE_TWO_HAND ? READY_LADDERS[ReadySeq.TwoHand]! : READY_LADDERS[ReadySeq.OneHand]!;
  }
  switch (weapon.subClass) {
    case 0: case 4: case 7: case 11: case 13: case 14: case 15: case 20: return READY_LADDERS[ReadySeq.OneHand]!;
    case 1: case 5: case 8: case 12: return off !== undefined ? READY_LADDERS[ReadySeq.OneHand]! : READY_LADDERS[ReadySeq.TwoHand]!;
    case 6: case 10: case 17: return READY_LADDERS[ReadySeq.TwoHandLoose]!;
    default: return READY_UNARMED;
  }
}

/** 12.10 6.03: Emotes.dbc EmoteFlags 0x2000 — the row 0x007171c0 sets aside on the unit the player is talking to. */
export const EMOTE_FLAG_STOPS_FOR_INTERACTION = 0x2000;

/**
 * 12.10 6.03: the pose an emote state holds (0x007171c0): the Emotes.dbc row's AnimID whatever its
 * EmoteSpecProc, Stand for a row whose AnimID is 0, undefined for no row (a value the table does not
 * know is no stance at all). `interacting`: the unit is the one the player's interaction window is open
 * on, which sets aside a row with EmoteFlags 0x2000.
 */
export function emoteStateAnimation(emote: number, interacting = false): number | undefined {
  const flags = EMOTE_FLAGS[emote];
  if (interacting && flags !== undefined && (flags & EMOTE_FLAG_STOPS_FOR_INTERACTION) !== 0) return undefined;
  const row = EMOTE_ANIMATIONS[emote];
  if (row !== undefined) return row.animation;
  // The generated table drops the AnimID-0 rows; EMOTE_FLAGS keeps every row, so it says the row is there.
  return flags !== undefined ? ANIMATION_IDS.Stand : undefined;
}

const stanceLadders = new Map<number, readonly number[]>();
let standLadder: readonly number[] | undefined;
let stealthLadder: readonly number[] | undefined;

/** What `UnitPose` carries for this module; a structural subset so the module stays pure. */
export interface StandingPose {
  stealth?: boolean;
  standState: number;
  /** The raw `UNIT_NPC_EMOTESTATE`, when not zero. Only what changed it is compared. */
  npcEmote?: number;
  /** The resolved AnimationData id of a held emote state. */
  emoteState?: number;
  /** The combat stance ladder, while `UNIT_FLAG_IN_COMBAT` is up. */
  ready?: readonly number[];
  /**
   * 5.05 (15.11, bow9): the auto-repeat rung 0x00714f90 (BowDraw.ts) — LoadBow/HoldBow and their kin, then the ready
   * stance a rig without them stands in. It comes before the stand state and the emote state, as in 0x00724500.
   */
  rangedLoad?: readonly number[];
}

const rangedLoadLadders = new Map<number, Map<readonly number[], readonly number[]>>();

/** 5.05 (15.11, bow9): `stance` first, then `ready` (the ranged stance this client drew before); shared arrays. */
export function rangedLoadLadder(stance: number, ready: readonly number[] | undefined): readonly number[] {
  const tail = ready ?? READY_UNARMED;
  let byTail = rangedLoadLadders.get(stance);
  if (byTail === undefined) rangedLoadLadders.set(stance, byTail = new Map());
  let ladder = byTail.get(tail);
  if (ladder === undefined) byTail.set(tail, ladder = tail.includes(stance) ? tail : [stance, ...tail]);
  return ladder;
}

/**
 * The ladder for a unit standing still on its feet: the emote stance, then the crouch, then the combat
 * stance, then Stand. 12.10 6.03: the emote before the crouch, as 0x007171c0 comes before 0x0071e340's
 * StealthStand in Wow.exe's chain (05.10 had the crouch first). The emote stance outranks the combat
 * stance: the core clears the field when a creature engages (`Unit::Attack`, `Unit.cpp:6014`) and when
 * it dies (`Unit.cpp:9324`), so a stance that survives into combat is one a script set on purpose (a
 * channel, a stun) — Wow.exe's own attack stance comes first (0x0071e0d0), but it keys on a melee target
 * of the unit's own, not on UNIT_FLAG_IN_COMBAT, which is what `ready` here follows. Shared arrays —
 * nothing calls `push` on a `wanted` list.
 */
export function standingAnimations(pose: StandingPose): readonly number[] {
  if (pose.rangedLoad !== undefined && pose.rangedLoad.length > 0) return pose.rangedLoad; // 5.05 (15.11, bow9): 0x00714f90
  if (pose.emoteState !== undefined) {
    let stance = stanceLadders.get(pose.emoteState);
    if (stance === undefined) {
      stance = ANIMATION_IDS.Stand === pose.emoteState ? [pose.emoteState] : [pose.emoteState, ANIMATION_IDS.Stand];
      stanceLadders.set(pose.emoteState, stance);
    }
    return stance;
  }
  if (pose.stealth === true) return stealthLadder ??= ladder("StealthStand", "Stand");
  if (pose.ready !== undefined && pose.ready.length > 0) return pose.ready;
  return standLadder ??= [ANIMATION_IDS.Stand];
}

const NPC_EMOTESTATE = UPDATE_FIELDS.UNIT_NPC_EMOTESTATE.offset;
const FIELD_FLAGS = UPDATE_FIELDS.UNIT_FIELD_FLAGS.offset;
const FIELD_BYTES_2 = UPDATE_FIELDS.UNIT_FIELD_BYTES_2.offset;

/**
 * Fills the standing half of a freshly built pose from the unit's fields. 12.10 6.03: every value is a
 * held pose now (0x007171c0) — nothing is played once on a change any more, so nothing is returned and
 * the last frame's pose is not needed. `interacting`: the player's interaction window is open on this
 * unit (`world/UnitFacing.interactionNpcGuid`). Only an engaged unit scans its weapons, so the crowd
 * pays two `Map.get`s.
 */
export function applyStandingPose(
  pose: StandingPose,
  fields: ReadonlyMap<number, number>,
  attached: readonly HeldItem[] | undefined,
  interacting = false,
  shownSheath?: number,
): void {
  const emote = fields.get(NPC_EMOTESTATE) ?? 0;
  if (emote !== 0) {
    pose.npcEmote = emote;
    const held = emoteStateAnimation(emote, interacting); // 12.10 6.03: any row, AnimID 0 as Stand
    if (held !== undefined) pose.emoteState = held;
  }
  if (((fields.get(FIELD_FLAGS) ?? 0) & UNIT_FLAG_IN_COMBAT) !== 0) {
    // 5.05 (15.11, combat7): the sheath the unit shows (+0xb5c, UnitShownSheath.ts / world/SheathSetter.ts) when the
    // renderer knows it — what Wow.exe's stance choice reads — else the server's byte.
    const bytes2 = fields.get(FIELD_BYTES_2);
    const ready = readyStance(attached, shownSheath ?? (bytes2 === undefined ? undefined : bytes2 & 0xff));
    if (ready !== undefined) pose.ready = ready;
  }
}
