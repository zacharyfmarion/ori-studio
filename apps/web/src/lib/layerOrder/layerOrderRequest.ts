/**
 * What every host hands the Layer order dialog, and what the dialog hands
 * back (`implementation-plans/layer-order-dialog.md`, "The shape of the
 * system"). The dialog reads no store and no host's document: an Edit figure,
 * an Edit selection, a Diagram step and Pose each build one request, and each
 * commits the one result through its own undo and its own kernel.
 *
 * Types only.
 */
import type {
  OristudioCpFoldedFigureModel,
  OristudioCpFoldedPaperScene,
  OristudioCpLineSegment,
} from '../../engine/oristudioCpTypes';
import type { OristudioCpFoldAngleDisplay, OristudioCpLineStyle } from '../creasePatternViewport';
import type { Point } from '../geometry';
import type { PaperStyle } from '../paper/paperStyle';
import type { SurfaceStylePolicy } from '../paper/paperStyleResolve';
import type { LayerOrderRecord } from './layerOrderRecord';

/**
 * The fold the dialog analyses: exactly what the host handed its crease
 * kernel, so the dialog's faces are the host's faces, one for one (approach
 * 2). Given back at Apply and folded again as it is, never reselected from the
 * document, whose order can renumber faces.
 */
export interface LayerOrderSource {
  /** The creases folded, in the crease pattern's coordinates, in the order the kernel took them. */
  readonly segments: readonly OristudioCpLineSegment[];
  /** The face the fold starts from, as the kernel numbers it: the one that stays put, front up. */
  readonly startingFaceId: number;
  /** The auxiliary lines carried onto the folded paper. They fold nothing. */
  readonly auxSegments: readonly OristudioCpLineSegment[];
  /** The kernel's model the host folds with: its scale and rotation place the folded paper. */
  readonly model: OristudioCpFoldedFigureModel;
  /**
   * The face-ring digest of the fold: over its ring vertex indices and the
   * input coordinates, never a folded or derived float, so the host's kernel
   * and the dialog's agree on it. Checked when the dialog opens and again on
   * the new fold at Apply.
   */
  readonly digest: string;
}

/**
 * The crease pattern a fold came from, out of a document that may hold many:
 * the sheet its creases lie on, as a Diagram step links one
 * (`cp-workspace/regions/regionCreases.ts`). What the crease-pattern pane
 * draws besides the source's creases, and what it frames. The host finds it
 * (`cp-workspace/regions/layerOrderRegion.ts`); the dialog never sees the
 * document.
 */
export interface LayerOrderRegion {
  /** The sheet's paper, its rings in the crease pattern's coordinates: what the pane fits. */
  readonly paper: readonly (readonly Point[])[];
  /**
   * The sheet's lines that fold nothing, its aux lines: drawn under the
   * source's creases in place of the whole document's, which the source
   * carries for the folded paper to clip.
   */
  readonly auxSegments: readonly OristudioCpLineSegment[];
}

/**
 * The paper the dialog paints its panes with, resolved by the host (approach
 * 3): each host picks its paper its own way, and the dialog never sees a
 * figure's pins or a Diagram's style.
 */
export interface LayerOrderLook {
  /** The effective style: the host's display style with whatever it pins applied. */
  readonly style: PaperStyle;
  /** The surface the style is read through. */
  readonly policy: SurfaceStylePolicy;
  /**
   * How far the host turns the folded paper on screen, in degrees, as a
   * Diagram step's `rotationDeg` does: the step's own, or an Edit figure's
   * on-canvas rotation in those terms. One map turns the scene and the pane.
   */
  readonly turnDeg: number;
  /**
   * The side of the folded paper the host's picture shows: a Diagram step's
   * `side`, or an Edit figure's front or back pass. The dialog opens on it,
   * and its turn is {@link turnDeg} from this side, the other way round from
   * the other.
   */
  readonly side: 'front' | 'back';
  /** Open with the hidden layers showing through, as an Edit figure in Transparent3 does. */
  readonly xray: boolean;
  /**
   * Edit's view's line style and width: the crease-pattern pane draws as
   * Edit's canvas does in them, whatever the host (D18), as Fold's crease
   * pattern pane does from the same view.
   */
  readonly lineStyle: OristudioCpLineStyle;
  readonly lineWidth: number;
  /** Edit's view's Fold angle style, which shades a crease folded short of 180° in that pane as Edit does. */
  readonly foldAngleDisplay: OristudioCpFoldAngleDisplay;
}

/**
 * Which host asked (spec §10). An analytics enum, sent as the dialog's
 * events' `surface`, and never shown:
 *
 * - `edit_figure`: Layer order… on an Edit folded figure;
 * - `edit_pattern`: Fold with layer order… on an Edit selection, before any figure exists;
 * - `diagram_step`: a Diagram step's Layer order row;
 * - `pose`: the Pose toolbar;
 * - `fold_import`: Fold's Import CP, choosing an imported crease pattern's order (H10).
 * - `fold_adjust_order`: Fold's Adjust order, choosing the step on screen's order again
 *   (`implementation-plans/fold-adjust-order.md`);
 * - `fold_order`: Add constraints… in Fold's Choose layer order, choosing among a fold's
 *   own orders (`implementation-plans/fold-order-constraints.md`);
 * - `crease_export`: the Export crease pattern dialog's folded figure;
 * - `share_card`: the Share modal's card figure.
 */
export type LayerOrderRequestSurface =
  | 'edit_figure'
  | 'edit_pattern'
  | 'diagram_step'
  | 'pose'
  | 'fold_import'
  | 'fold_adjust_order'
  | 'fold_order'
  | 'crease_export'
  | 'share_card';

export interface LayerOrderRequest {
  /** Which host asked, for the dialog's analytics (`LayerOrderRequestSurface`). */
  readonly surface?: LayerOrderRequestSurface;
  readonly source: LayerOrderSource;
  /**
   * The sheet the source's creases lie on, which the crease-pattern pane
   * shows alone. Left out when they lie on no one sheet: the pane then frames
   * the source's creases.
   */
  readonly region?: LayerOrderRegion | null;
  /** What is saved, if anything, with its points in the crease pattern's coordinates (`paperFrame.ts`). */
  readonly record: LayerOrderRecord | null;
  readonly look: LayerOrderLook;
  /**
   * The paper scene the host shows for this fold now, from either side: its
   * kernel's scene, over the same faces as `source` (the digest holds them
   * to it). With no record, the dialog opens on the order it draws, or the
   * fitting order closest to it (`layer_open_showing`, D19), and it letters
   * the faces from it before the engine answers, so a refusal can name one.
   * Left out, the dialog opens on the solver's first order.
   */
  readonly shown?: OristudioCpFoldedPaperScene | null;
  /**
   * Orders the host has decided and the dialog must keep, flat pairs of the
   * kernel's face indices as `LayerOrderApplied.relations` are: Fold's Add
   * constraints… holds every pair a fold has decided, so the dialog offers
   * only the fold's own orders (`implementation-plans/fold-order-constraints.md`).
   * The engine holds them as it holds the letters: forced, never open, kept
   * by every order it shows, steps to or counts. Left out, none. Not the Hold
   * still pin, which is `held`.
   */
  readonly fixed?: Uint32Array;
  /** What the host calls the fold, after the dialog's title: a figure's name, "Selection", a step's. */
  readonly name?: string;
  /**
   * The host's picture was folded from creases that have changed since, and
   * the source is the creases as they are now: its Apply also refolds it, as
   * the dialog's foot says beside Apply (D12). Left out otherwise.
   */
  readonly applyRefolds?: boolean;
  /**
   * Opened from the host's Review… on its flag (D14): the dialog opens on
   * the saved rows that need attention. Never set by the dialog itself; left
   * out for every other way in.
   */
  readonly review?: boolean;
  /**
   * Whether the folded pane offers Rotate Left and Right (H11). Left out for
   * every host that takes the turn with Apply; `false` for one that never
   * stores a turn (Fold's Adjust order, whose step keeps its parent's pose):
   * the dialog then shows no Rotate and its answers carry no turn.
   */
  readonly rotate?: boolean;
  /** Quieter, after the name: the design's credit when there is one ("Traditional", "by Birb"). */
  readonly byline?: string;
  /**
   * Offer the Hold still pin on the crease pattern pane's bar
   * (`implementation-plans/hold-still-face.md`, D2): Edit's two hosts, a
   * Diagram step's (the face held for that step alone) and Fold's Import CP
   * where the import lands on the flat sheet. Left out, no pin. Offered only
   * with Rotate (`rotate` left out), since a held face always hands a turn
   * back, and for a source that names its starting face (`startingFaceId`
   * from 1).
   */
  readonly held?: LayerOrderHeld;
}

/** The Hold still pin's ask: where the host holds its fold now, and how it poses a fold it holds anew. */
export interface LayerOrderHeld {
  /**
   * The spot on the paper the host's fold is held by, in the crease
   * pattern's coordinates: the one it saved, which lies in
   * `source.startingFaceId`'s face; null when it saved none (it holds the
   * middle of the paper, or a figure from before a face could be held).
   */
  readonly spot: Point | null;
  /**
   * The `look.turnDeg` the host gives a fold it holds by a new face, its pose
   * started over (D5), in {@link restSide}'s terms: an Edit figure's, the
   * canvas camera's turn, so the figure's own reads 0°; a Diagram step's, 0;
   * Fold's, the turn its view gives any face held on the flat sheet.
   */
  readonly restTurnDeg: number;
  /**
   * The side of a fold held by a new face the host shows: Front for Edit
   * and the Diagram (D5); for Fold, the side its sequence shows the sheet
   * from, which a step cannot turn over. Left out, Front. A pick shows the
   * held face from this side, and Apply's turn is in its terms.
   */
  readonly restSide?: 'front' | 'back';
  /**
   * Open with the pin pressed, so the next face picked is held: the Diagram
   * Held face row's Pick. It presses once the dialog can offer it (its
   * session open, with a pose for its faces); it never adds to the dialog's
   * undo. Left out, the pin opens let go.
   */
  readonly armed?: boolean;
}

/**
 * What Apply hands back when the pin moved the held face (build decision 8):
 * the host folds `source` again from the new face, seeded with the order on
 * screen, and holds it by the new spot. Its answer's turn is then always set,
 * in the new fold's terms (clockwise on screen from the side it is shown
 * from, `LayerOrderHeld.restSide`: its front unless the host says otherwise,
 * D5).
 */
export interface LayerOrderHeldAnswer {
  /** The new spot, in the crease pattern's coordinates: a point inside the face picked (`ringInterior`). */
  readonly spot: Point;
  /** The face under it, as the kernel numbers `source`'s faces (from 1): the new fold's `startingFaceId`. */
  readonly startingFaceId: number;
  /**
   * It lies on the other side of the paper from `source.startingFaceId`'s
   * face: the relations, written from that face's front, are each the other
   * way up from the new one's (swap every pair).
   */
  readonly sideChanged: boolean;
  /** The order on screen, as `LayerOrderApplied.relations`: upper nearer a viewer of `source.startingFaceId`'s front. */
  readonly relations: Uint32Array;
}

/**
 * What Apply hands the host to commit: one fold with the chosen order
 * (approach 4), one undo step, and the record to save.
 */
export interface LayerOrderApplied {
  /** The record to save, with its points in the crease pattern's coordinates. */
  readonly record: LayerOrderRecord;
  /**
   * The whole chosen order, for the kernel's seeded fold: flat pairs of the
   * kernel's face indices, `[upper, lower, upper, lower, …]`, the upper face
   * nearer a viewer of the starting face's front.
   */
  readonly relations: Uint32Array;
  /** The fold the dialog analysed, as the request gave it: what the host folds again. */
  readonly source: LayerOrderSource;
}
