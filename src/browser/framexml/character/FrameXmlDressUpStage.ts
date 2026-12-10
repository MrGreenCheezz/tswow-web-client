/**
 * The dressing room's picture: every DressUpModel that shows a unit, drawn by the glue model stage
 * (GlueModelStage.ts) from the same composition route the world and the character screens use —
 * `/dbc/creature-models` for the body's display record, `/dbc/character-appearance` with the outfit
 * (`slot:inventoryType:displayId`) for the skin, face, hair, armour layers and geosets,
 * CharacterAtlasClient for the body sheet (CreatureModelClient.playerAppearance, the same call
 * ui/UnitModels.ts unitModelFor makes for the player in the world).
 *
 * 15.11 6.18: the stage hangs a source's `pieces` (GlueWornPieces.ts). The PlayerModels' sources carry
 * them (FrameXmlUnitModelLive.ts); the dressing room's do too — see `frameXmlDressUpPieces`.
 *
 * Nothing runs while no dress-up model is visible: the loop wakes on a model call or DressUpFrame's
 * OnShow and stops on the first frame after the last one hides. The stage's WebGL renderer is
 * created on its first drawn view, not at boot.
 */
import type { AttachedModel } from "../../../gateway/CharacterAppearance.js";
import { CreatureModelClient } from "../../data/CreatureModelClient.js";
import { GlueModelStage, type GlueModelSource } from "../../glue/GlueModelStage.js";
import type { GlueWornPiece } from "../../glue/GlueWornPieces.js"; // 15.11 6.18
import { SHEATH_MELEE, attachmentPoint } from "../../models/Attachment.js"; // 15.11 6.18
import { sheatheOf, worldAttachmentPoint } from "../../units/SheathPoints.js"; // 15.11 6.18
import { ATTACHMENT_HAND_LEFT, ATTACHMENT_HAND_RIGHT, ATTACHMENT_SHIELD } from "../../models/Wvm.js"; // 15.11 6.18
import type { FrameXmlFrame } from "../../ui/framexml_compat/FrameXmlTypes.js";
import type { FrameXmlDressUpModels, FrameXmlDressUpOutfit } from "./FrameXmlDressUp.js";
import type { FrameXmlModelTurns, FrameXmlUnitModels } from "../units/FrameXmlUnitModel.js";

export type FrameXmlDressUpModelSource = Pick<CreatureModelClient, "get" | "request" | "playerAppearance">;

/** The outfit's identity, in CreatureModelClient.playerAppearance's own spelling of the equipment. */
export function frameXmlDressUpKey(outfit: FrameXmlDressUpOutfit): string {
  const { look } = outfit;
  const worn = outfit.equipment.map((item) => `${item.slot}:${item.inventoryType}:${item.displayId}`
    + (item.subClass === undefined ? "" : `:${item.subClass}`)).join(",");
  return `dressup:${look.displayId}/${look.race}/${look.sex}/${look.skin}/${look.face}/${look.hairStyle}`
    + `/${look.hairColor}/${look.facialHair}/${worn}`
    + (look.classId === undefined ? "" : `/c${look.classId}`); // 05.10-A7a-G 6.18
}

/**
 * The stage source for one outfit: the native display's model and textures with the composed
 * appearance, fitted to the widget. Undefined until both the display record and the appearance
 * have arrived (both are asked for here).
 */
export function frameXmlDressUpSource(
  outfit: FrameXmlDressUpOutfit,
  models: FrameXmlDressUpModelSource,
): GlueModelSource | undefined {
  const { look } = outfit;
  const metadata = models.get(look.displayId);
  if (!metadata) { models.request(look.displayId); return undefined; }
  const appearance = models.playerAppearance(look.race, look.sex, look.skin, look.face, look.hairStyle,
    look.hairColor, look.facialHair, outfit.equipment,
    ...(look.classId === undefined ? [] : [look.classId])); // 05.10-A7a-G 6.18: the class, as unitModelFor
  if (!appearance) return undefined;
  const pieces = frameXmlDressUpPieces(outfit, appearance.attached ?? []); // 15.11 6.18
  return {
    key: `${frameXmlDressUpKey(outfit)}:${metadata.model}:${metadata.textures}`
      + (pieces.length > 0 ? `:${pieces.map((piece) => `${piece.item.slot}/${piece.item.side}@${piece.point}`).join(",")}` : ""),
    file: metadata.model,
    textures: metadata.textures,
    appearance,
    displayScale: metadata.scale,
    fitBody: true,
    ...(pieces.length > 0 ? { pieces } : {}),
  };
}

const SLOT_MAIN_HAND = 15;
const SLOT_OFF_HAND = 16;
const SLOT_RANGED = 17;
const INVTYPE_SHIELD = 14;
const INVTYPE_RANGED = 15;

/**
 * 15.11 6.18: where the dressing room hangs each worn model. `SetUnit`/`Dress` show a copy of the unit
 * (the same 0x005975e0 as a PlayerModel), so its own pieces hang where the world hangs them at that
 * moment — by the unit's sheath state and the items' SheatheType (`worldAttachmentPoint`). A try-on of a
 * weapon goes through 0x005980d0 → 0x004eacd0 with the "in the hand" argument 0, into the slot it picks:
 * the main hand (1) for a one- or two-hander, a gun, crossbow, wand or thrown weapon; the off hand for an
 * off-hand weapon, a holdable or a bow (2), a shield on its own point (0). Glows are not hung here: the
 * copy's would need the unit, a try-on's the link's enchant (not read).
 */
export function frameXmlDressUpPieces(outfit: FrameXmlDressUpOutfit, attached: readonly AttachedModel[]): GlueWornPiece[] {
  const pieces: GlueWornPiece[] = [];
  const sheath = outfit.look.sheath ?? 0;
  for (const item of attached) {
    const point = outfit.tried?.has(item.slot)
      ? dressUpTriedPoint(item)
      : worldAttachmentPoint(item, sheath, sheatheOf(item, outfit.look));
    if (point !== undefined) pieces.push({ item, point });
  }
  return pieces;
}

function dressUpTriedPoint(item: AttachedModel): number | undefined {
  if (item.slot === SLOT_MAIN_HAND) return ATTACHMENT_HAND_RIGHT;
  if (item.slot === SLOT_OFF_HAND) return item.inventoryType === INVTYPE_SHIELD ? ATTACHMENT_SHIELD : ATTACHMENT_HAND_LEFT;
  if (item.slot === SLOT_RANGED) return item.inventoryType === INVTYPE_RANGED ? ATTACHMENT_HAND_LEFT : ATTACHMENT_HAND_RIGHT;
  return attachmentPoint(item, SHEATH_MELEE);
}

export interface FrameXmlDressUpStageOptions {
  readonly gatewayOrigin: string;
  readonly models: FrameXmlDressUpModels;
  readonly elementFor: (frame: FrameXmlFrame) => HTMLElement | undefined;
  readonly isVisible: (frame: FrameXmlFrame) => boolean;
  readonly creatureModels?: FrameXmlDressUpModelSource | undefined;
  readonly onDiagnostic?: (message: string) => void;
  /**
   * 11.11 6.18: the PlayerModels that show a unit (FrameXmlUnitModel.ts) — the character, pet and
   * inspect windows — drawn by this same stage, so one WebGL renderer serves every unit window.
   */
  readonly units?: Pick<FrameXmlUnitModels<unknown>, "frames" | "has" | "resolve"> | undefined;
  /** 11.11 6.18: SetRotation's step, given one update per drawn step of each shown model. */
  readonly turns?: Pick<FrameXmlModelTurns, "update"> | undefined;
  /** The page's frame scheduler; injectable for tests. */
  readonly requestFrame?: (callback: () => void) => number;
  readonly cancelFrame?: (handle: number) => void;
}

export class FrameXmlDressUpStage {
  readonly #options: FrameXmlDressUpStageOptions;
  readonly #models: FrameXmlDressUpModelSource;
  #stage: GlueModelStage | undefined;
  /** The last source each model resolved: kept on screen while a new outfit's answer is in flight. */
  readonly #shown = new Map<FrameXmlFrame, { readonly displayId: number; readonly source: GlueModelSource }>();
  #handle: number | undefined;
  #previous = 0;
  #disposed = false;

  constructor(options: FrameXmlDressUpStageOptions) {
    this.#options = options;
    this.#models = options.creatureModels ?? new CreatureModelClient(options.gatewayOrigin);
  }

  /** Whether the loop is scheduled (tests, the preview). */
  get running(): boolean { return this.#handle !== undefined; }

  /** The source a model draws now: the current outfit's, or the last one while it resolves. */
  resolve(frame: FrameXmlFrame): GlueModelSource | undefined {
    if (!this.#options.models.has(frame)) return this.#options.units?.resolve(frame); // 11.11 6.18
    const outfit = this.#options.models.outfit(frame);
    if (!outfit) { this.#shown.delete(frame); return undefined; }
    const source = frameXmlDressUpSource(outfit, this.#models);
    if (source) {
      this.#shown.set(frame, { displayId: outfit.look.displayId, source });
      return source;
    }
    const last = this.#shown.get(frame);
    return last && last.displayId === outfit.look.displayId ? last.source : undefined;
  }

  /** A model call or an OnShow: draw until no dress-up model is visible. */
  wake(): void {
    if (this.#disposed || this.#handle !== undefined) return;
    this.#previous = performance.now();
    this.#schedule();
  }

  /** Every frame that shows a unit: the dress-up models, then the PlayerModels (11.11 6.18). */
  *#frames(): Generator<FrameXmlFrame> {
    yield* this.#options.models.frames();
    const units = this.#options.units;
    if (units) for (const frame of units.frames()) if (!this.#options.models.has(frame)) yield frame;
  }

  #visible(): boolean {
    for (const frame of this.#frames()) {
      if (this.#options.isVisible(frame)) return true;
    }
    return false;
  }

  /** 11.11 6.18: whether `frame`'s loaded model carries `animation` (the turn rule's clip test). */
  hasAnimation(frame: FrameXmlFrame, animation: number): boolean {
    return this.#stage?.hasAnimation(frame, animation) ?? false;
  }

  #schedule(): void {
    const request = this.#options.requestFrame ?? ((callback: () => void) => window.requestAnimationFrame(callback));
    this.#handle = request(() => this.#step());
  }

  #step(): void {
    this.#handle = undefined;
    if (this.#disposed) return;
    const now = performance.now();
    const elapsed = Math.min(0.25, Math.max(0, (now - this.#previous) / 1000));
    this.#previous = now;
    const visible = this.#visible();
    try {
      if (visible || this.#stage) {
        const stage = this.#stage ??= new GlueModelStage({
          gatewayOrigin: this.#options.gatewayOrigin,
          models: () => this.#frames(),
          elementFor: this.#options.elementFor,
          isVisible: this.#options.isVisible,
          resolveModel: (frame) => this.resolve(frame),
          ...(this.#options.onDiagnostic ? { onDiagnostic: this.#options.onDiagnostic } : {}),
        });
        // A hidden model's view is dropped here, so the last pass after a close frees it.
        // 11.11 6.18: the PlayerModel update (Wow.exe 0x005971b0) before the pass reads the sequence.
        const turns = this.#options.turns;
        if (turns && visible) for (const frame of this.#frames()) if (this.#options.isVisible(frame)) turns.update(frame);
        stage.reconcile();
        if (visible) stage.frame(elapsed, now);
      }
    } catch (error) {
      this.#options.onDiagnostic?.(`примерочная: ${error instanceof Error ? error.message : String(error)}`);
    }
    for (const frame of this.#shown.keys()) if (!this.#options.models.has(frame)) this.#shown.delete(frame);
    if (visible) this.#schedule();
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    if (this.#handle !== undefined) {
      const cancel = this.#options.cancelFrame ?? ((handle: number) => window.cancelAnimationFrame(handle));
      cancel(this.#handle);
      this.#handle = undefined;
    }
    this.#shown.clear();
    this.#stage?.dispose();
    this.#stage = undefined;
  }
}
