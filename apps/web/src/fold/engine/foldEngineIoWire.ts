/**
 * What crosses the Fold engine's bridge for Import CP, Start from Edit's
 * folded figure, Send to Edit and the FOLD export (plan D10, D16), as
 * TypeScript sees it. Mirrors `crates/oristudio-fold-wasm/src/io/wire.rs`;
 * the Rust side is the truth. The conventions are `foldEngineWire.ts`'s:
 * inputs as the document and the tools spell them, outputs as the engine's
 * serde types (snake_case) in the `status` envelope, refusals as values with
 * a stable `code` and never a sentence.
 *
 * - **An import is opened, then picked.** Opening reads a file with the CP
 *   kernel's own loader, imports it against an empty sequence or after a
 *   state, and completes its layer order from its letters: a true ‹ n of m ›,
 *   held in the worker under an import handle. Picking lands one order as a
 *   step and returns the `cp-jump` op that stores it, landed exactly as every
 *   replay of that op will land it.
 * - **An empty sequence adopts the pattern's sheet** (`paper`): the caller
 *   sets the sequence's paper to it when it stores the step, so the replay
 *   lands the step from that sheet.
 * - **A stored `cp-jump`** goes through the ordinary `step` call; one that no
 *   longer lands is refused with one of these codes and the step is broken.
 * - **Or the Layer order dialog picks** (row H10): an opened import is opened
 *   onto the dialog's faces (`FoldImportLayerOpening`), and the order its
 *   Apply chose lands as a pick's does.
 *
 * Pure types and constants: no React, no store, no wasm.
 */

import type {
  OristudioCpDiagnosticEntry,
  OristudioCpFold3dGivenOrder,
  OristudioCpFoldedPaperScene,
  OristudioCpFoldSource,
} from '../../engine/oristudioCpTypes';
import type { FoldStateFingerprint } from '../document/foldDigest';
import type {
  FoldAdjustOrderOp,
  FoldCollapseOp,
  FoldCompletionChoice,
  FoldCpJumpOp,
  FoldPaperSide,
  SheetPoint,
} from '../document/foldSequenceDocument';
import type { ImportedCreasePatternFormat } from '../../lib/fileFormats';
import type { FoldRigidMotion } from './foldEngineSpatialWire';
import type { FoldStateSummary } from './foldEngineWire';

// ---------------------------------------------------------------------------
// Inputs

/** The formats the CP kernel's loaders read: the same four Edit imports. */
export type FoldImportFormat = ImportedCreasePatternFormat;

/**
 * A crease pattern file: its bytes, or its text (sent as UTF-8; `.orh` is
 * better sent as bytes). A sample that ships with Fold says so, and its step
 * records `origin: 'sample'` rather than its format.
 *
 * `orders` are layer orders the source carries beside its creases, for a
 * pattern with creases folded short of flat, which lands as a 3D state
 * (`implementation-plans/fold-3d-folds.md`, Import CP of a pattern with fold
 * angles): FOLD `faceOrders` over witnesses in the text's own coordinates —
 * the orders Edit's 3D figures keep from a Send to Edit. The engine takes the
 * first its gate accepts; a flat pattern reads none.
 */
export type FoldImportSource = {
  format: FoldImportFormat;
  sample?: boolean;
  orders?: readonly OristudioCpFold3dGivenOrder[];
} & ({ bytes: Uint8Array } | { text: string });

/**
 * Where an import lands:
 *
 * - `empty`: a sequence with no steps, which adopts the pattern's sheet — a
 *   square, a rectangle or a polygon — seen from `startSide` (`front` when
 *   absent);
 * - `after`: after the state this handle names, which must fit the pattern's
 *   sheet and still be held when an order is picked. The view is kept and the
 *   root continues. After a 3D state the root keeps its place and its plane
 *   becomes the table (`implementation-plans/fold-3d-folds.md`, D5 and D6):
 *   when it lies off the table, `up` names the side of the root face that
 *   faces the viewer, which the step stores (`FoldCpJumpOp.up`), refused as
 *   `import_needs_up` without one. Not read after a flat state.
 *
 * Either may carry `held`, a spot picked in Edit ({@link FoldHeldOnPaper}).
 * Where the pattern lands on the flat sheet — an empty sequence, or after
 * the state of its sheet — the face under it holds still, whether the
 * pattern lands flat or in 3D, and the step keeps it (`FoldCpJumpOp.heldAt`);
 * after a step the engine does not use it.
 */
export type FoldImportTarget =
  | { kind: 'empty'; startSide?: 'front' | 'back'; held?: FoldHeldOnPaper }
  | { kind: 'after'; state: number; up?: FoldPaperSide; held?: FoldHeldOnPaper };

/**
 * A spot picked on a crease pattern, as an import names it
 * (`implementation-plans/hold-still-face.md`, build decision 12): where it
 * lies on the pattern's paper as fractions of the bounding box of its border
 * — x from its least x, y from its least y, in the pattern's own coordinates
 * (y down, as Edit draws it). Fractions, not coordinates: the CP kernel's
 * FOLD reader moves and scales a pattern into its own frame as the engine
 * reads it, and the box moves and scales with it.
 */
export type FoldHeldOnPaper = readonly [number, number];

/**
 * The Layer order dialog's Hold still pin, moved, as `importPickLayerOrder`
 * takes it (`implementation-plans/hold-still-face.md`, P10): the import then
 * lands holding the face under `spot`, in this one call.
 *
 * - `spot`: the point picked, in the coordinates of the opening's `source`
 *   (no fractions: the dialog's crease pattern is the source's own);
 * - `turnDeg`: how far Fold shows the import turned, clockwise on screen from
 *   the picture of its rest side (the opening's `held.rest_side`), in the new
 *   face's terms: the dialog's Apply turn;
 * - `startingFaceId`: the face the dialog held, as `source` numbers its faces
 *   (from 1). It must be the face under `spot`, or the engine refuses;
 * - `side`: the side the dialog showed at Apply, in the new face's terms. Left
 *   out, the rest side; the other lands the import turned over
 *   (`implementation-plans/fold-import-dialog-side.md`).
 */
export interface FoldImportHeldMove {
  readonly spot: readonly [number, number];
  readonly turnDeg: number;
  readonly startingFaceId: number;
  readonly side?: FoldPaperSide;
}

/**
 * What the completion may spend: orders listed per independent component (at
 * least one), and search nodes in all. Each defaults to the engine's
 * interactive bound; a search that needs more is refused as
 * `import_budget_exceeded` and may be asked again with more.
 */
export interface FoldImportLimits {
  perComponent?: number;
  maxNodes?: number;
}

// ---------------------------------------------------------------------------
// Outputs

/**
 * The sheet an import found, as the engine names it: a square or a rectangle,
 * or any other sheet as its corners, counter-clockwise in the unit sheet frame.
 */
export type FoldImportSheetShape =
  | { shape: 'square' }
  | { shape: 'rectangle'; width: number; height: number }
  | { shape: 'polygon'; points: [number, number][] };

/** What an import found. Points are in sheet coordinates. */
export interface FoldImportSummary {
  shape: FoldImportSheetShape;
  /**
   * The pattern was turned a quarter, counter-clockwise, to fit the sequence's
   * sheet. A polygon may be turned by another angle to fit; only a quarter is said.
   */
  quarter_turn: boolean;
  faces: number;
  mountains: number;
  valleys: number;
  precreases: number;
  /** Folded creases whose letter the completion decides. */
  unknown_letters: number;
  /** Of the mountains and valleys, those folded short of flat: the pattern lands in 3D. Absent when none. */
  open?: number;
  /** Non-crease annotations. Cyan/F lines are retained as flat crease marks instead. */
  guides: [SheetPoint, SheetPoint][];
  /** Segments, or pieces of them, that added nothing. */
  dropped: number;
}

/**
 * The sheet an empty sequence adopts, as the document stores its paper: a
 * polygon is the pattern's outline as Import starting sheet reads it.
 */
export type FoldImportAdoptedPaper =
  | { kind: 'square' }
  | { kind: 'rectangle'; aspect: [number, number] }
  | { kind: 'polygon'; points: [number, number][] };

/**
 * The sheet a pattern's border outlines ("Import starting sheet",
 * `import_sheet`), as the engine names a sheet (`SheetShape`): a square, a
 * rectangle by its sides in the frame the outline code chose, or any other
 * outline as its corners, counter-clockwise in the unit sheet frame. Checked
 * by the engine as a sheet it folds: convex, no side too short.
 */
export type FoldFoundSheet =
  | { shape: 'square' }
  | { shape: 'rectangle'; width: number; height: number }
  | { shape: 'polygon'; points: [number, number][] };

/** `import_sheet`'s answer. */
export interface FoldSheetFound {
  sheet: FoldFoundSheet;
}

/** An import opened: its orders completed, held until one is picked or it is released. */
export interface FoldImportOpened {
  /** The handle `importPick` and `releaseImports` take. */
  import: number;
  summary: FoldImportSummary;
  /** For an empty target, the paper the sequence adopts; null after a state. */
  paper: FoldImportAdoptedPaper | null;
  /** The true ‹ n of m ›: every order the letters allow when `exact`, a lower bound otherwise. */
  count: { orders: number; exact: boolean };
  /** Per independent component, its listed orders. A choice picks one index below each; all zeros is the default. */
  components: { orders: number; truncated: boolean; pairs?: [number, number][] }[];
  /** Search nodes the completion used. */
  nodes: number;
  /**
   * A pattern with creases folded short of flat, which lands as a 3D state
   * with one order (‹ 1 of 1 ›, no component to choose in): the order the
   * source carried, the only one when no paper stacks, or the first Edit's
   * own search found that the 3D state's gate accepts, with whether its search
   * had `others`. Absent for a flat pattern.
   */
  spatial?: FoldImportOpenedSpatial;
}

/** Where a 3D import's one order came from (`FoldImportOpened.spatial`). */
export interface FoldImportOpenedSpatial {
  order: 'carried' | 'unstacked' | 'searched';
  others: boolean;
}

/** An import landed as a step: the state, held like any step's, and the op to store. */
export interface FoldImportLanded {
  state: number;
  summary: FoldStateSummary;
  op: FoldCpJumpOp;
  /**
   * After a 3D state whose root lay off the table: how its plane was brought
   * to the table (D5), as a landed step carries it (`FoldStepLanded.rebase`).
   * Absent for every other import.
   */
  rebase?: FoldRigidMotion;
}

/** A landed import with its state's `fs1` fingerprint: what a commit takes. */
export interface FoldImportFingerprinted extends FoldImportLanded {
  fingerprint: FoldStateFingerprint;
}

/** A FOLD file. */
export interface FoldExported {
  text: string;
}

/**
 * What Send to Edit hands over for a state (`send_to_edit`): the crease
 * pattern as FOLD text, which Edit's import chokepoint reads, and for a 3D
 * state its figure (`implementation-plans/fold-3d-folds.md`, "Downstream",
 * "Send to Edit"). A flat state's text is the text it always was.
 */
export interface FoldSentToEdit {
  text: string;
  /** A 3D state's: for Edit to open in its 3D figure with Fold's order. */
  folded?: FoldSentFolded;
}

/**
 * A 3D state's layer order as it goes with its creases, and where the text's
 * lines lie, so Edit can move the order's witnesses as its import moves the
 * creases.
 */
export interface FoldSentFolded {
  /** FOLD `faceOrders` over faces named by witnesses, in the text's coordinates. */
  order: OristudioCpFold3dGivenOrder;
  /** `[minX, minY, maxX, maxY]` of every line in the text. */
  bounds: [number, number, number, number];
}

/**
 * What the Layer order dialog opens on for a held import
 * (`implementation-plans/layer-order-dialog.md`, row H10;
 * `import_layer_opening`):
 *
 * - `source`: the fold the dialog analyses, the import's stored crease
 *   pattern as Edit folds it whole, in the CP bridge's own shape; its
 *   `digest` is what `importPickLayerOrder` takes back with the relations;
 * - `shown`: the order the choice picks, drawn over the source's faces by
 *   the CP kernel (its front pass), which the dialog opens on, so an Apply
 *   that changed nothing is that choice;
 * - `look`: the side of the folded paper Fold shows the state from, and how
 *   far it turns it, clockwise on screen, from that side's picture;
 * - `held`: the Hold still pin ({@link FoldImportLayerHold}), only where the
 *   import from a file lands on the flat sheet (an empty sequence, a branch
 *   from its sheet, an update of a step that folds from it). `source` then
 *   starts from the face the import holds. Left out after a step, whose
 *   model continues from it, and for Adjust order.
 *
 * The engine remembers the match of the import's faces with the dialog's
 * until the import is opened again or let go.
 */
export interface FoldImportLayerOpening {
  source: OristudioCpFoldSource;
  shown: OristudioCpFoldedPaperScene;
  look: { side: 'front' | 'back'; turn_deg: number };
  held?: FoldImportLayerHold;
}

/**
 * The Hold still pin an import's opening offers
 * (`implementation-plans/hold-still-face.md`, P8): where the import holds
 * still now, and how Fold shows the paper when a pick holds another face.
 */
export interface FoldImportLayerHold {
  /** The spot the import holds, in the source's coordinates, in its starting face; null for the middle of the sheet. */
  spot: [number, number] | null;
  /**
   * How far Fold turns the paper held by any face of the flat sheet,
   * clockwise on screen from the picture of `rest_side`, in [0, 360): the
   * opening's `look` without the dialog's Rotate. The same for every face.
   */
  rest_turn_deg: number;
  /** The side Fold shows it from: the side the sequence starts from, which no import turns over. */
  rest_side: 'front' | 'back';
}

/**
 * Adjust order's opening on a held state (`adjust_order_opening`,
 * `implementation-plans/fold-adjust-order.md`): an import's shape, over the
 * state's own crease pattern as Edit folds it whole, with the state's order
 * as `shown`. Nothing is held between it and the pick, which finds the match
 * again from the state and checks the digest.
 */
export type FoldAdjustOrderOpening = FoldImportLayerOpening;

/**
 * Add constraints…'s opening on the held state a previewed fold lands
 * (`fold_order_opening`, `implementation-plans/fold-order-constraints.md`):
 * Adjust order's opening of it, and `fixed`, flat `[upper, lower, …]` over
 * the source's faces as `shown` draws them: every pair the fold has decided,
 * or that Edit cannot draw, which the dialog holds (`LayerOrderRequest.fixed`).
 * Nothing is held between it and the pick.
 */
export interface FoldOrderOpening extends FoldImportLayerOpening {
  fixed: number[];
}

/**
 * The completion the dialog's Apply chose (`fold_order_pick`): the previewed
 * step's choice with each pair as the dialog left it, stored as the chooser
 * stores one, for the tool to commit the previewed op with.
 */
export interface FoldOrderPicked {
  completion: FoldCompletionChoice;
}

/** An Adjust order landed after a held state: its state, held like any step's, and the op it stores. */
export interface FoldAdjustOrderLanded {
  state: number;
  summary: FoldStateSummary;
  op: FoldAdjustOrderOp;
}

/**
 * What a Collapse holds still (`implementation-plans/fold-collapse-hold-still.md`),
 * in the sheet frame (y up): the paper under `at` stays where the parent has
 * it. `pieces` is the paper that moves as one, against the parent: each piece
 * as one sheet point inside each of its faces. `piece` is the piece held
 * still, and `root` the one the parent's root is on — `piece` when the paper
 * held is what a Collapse that held nothing kept still.
 */
export interface FoldCollapseHeld {
  /** The point whose paper holds still: the one picked, or the most paper's; the parent root's when nothing is held. */
  at: SheetPoint;
  pieces: SheetPoint[][];
  piece: number;
  root: number;
}

/** A Collapse opened (`collapse_open`): an import, and what it holds still when the engine can say. */
export interface FoldCollapseOpened extends FoldImportOpened {
  held?: FoldCollapseHeld;
}

/**
 * A Collapse's order as the op its step stores (`collapse_op`,
 * `implementation-plans/fold-collapse-existing-creases.md`): nothing lands;
 * the tool previews and commits it as any step.
 */
export interface FoldCollapseStep {
  op: FoldCollapseOp;
}

/** A landed Adjust order with its state's `fs1` fingerprint: what a commit takes. */
export interface FoldAdjustOrderFingerprinted extends FoldAdjustOrderLanded {
  fingerprint: FoldStateFingerprint;
}

/**
 * Every Import CP and FOLD export refusal code: the engine's
 * (`ImportRefusal::code` in `crates/oristudio-fold/src/import/mod.rs`), then
 * the bridge's (`IoRefusal::code`).
 */
export const FOLD_IMPORT_REFUSAL_CODES = [
  'import_not_finite',
  'import_no_border',
  'import_outline_loops',
  'import_outline_invalid',
  'import_shape_unsupported',
  'import_shape_mismatch',
  'import_crease_off_sheet',
  'import_conflicting_creases',
  'import_crease_not_chord',
  'import_disconnected_creases',
  'import_non_convex_face',
  'import_too_many_faces',
  'import_stacked_too_deep',
  'import_not_flat_foldable',
  'import_ambiguous_overlap',
  'import_no_order',
  'import_budget_exceeded',
  'import_order_open',
  'import_witness_not_in_face',
  'import_relation_one_face',
  'import_needs_up',
  // A pattern with creases folded short of flat (it lands as a 3D state): asked
  // of a flat-only call; its angles fold no rigid paper; no layer order for it.
  'import_folds_in_3d',
  'import_not_foldable_3d',
  'import_3d_no_order',
  'import_internal',
  // The bridge's: a file the kernel cannot read, a stored step that no longer
  // lands, an incomplete figure, an export over the cap.
  'import_unreadable',
  'import_folded_form',
  'import_stored_unreadable',
  'import_order_broken',
  'import_figure_incomplete',
  'fold_export_too_large',
  // The Layer order dialog cannot open on a held import (row H10): the
  // import keeps its own chooser, so no one is shown this.
  'import_layer_unavailable',
  // A Collapse's own (`CollapseRefusal::code` in `crates/oristudio-fold/src/collapse.rs`):
  // nothing picked or drawn, a point that is not a number, an angle a Collapse
  // does not take, a stretch that is not the state's creases, a line named two
  // ways, folded creases that cannot fold flat at a vertex, and a new line
  // along a crease, a crease mark or the paper's edge.
  'collapse_empty',
  'collapse_not_finite',
  'collapse_angle_invalid',
  'collapse_crease_missing',
  'collapse_crease_twice',
  'collapse_not_flat_at_vertex',
  'collapse_new_line_on_line',
] as const;

export type FoldImportRefusalCode = (typeof FOLD_IMPORT_REFUSAL_CODES)[number];

/** The rule a Collapse's folded creases break at an inside vertex (`VertexRule`). */
export type FoldCollapseVertexRule = 'ends' | 'maekawa' | 'kawasaki';

/** Which of a Collapse's lists a refused entry is in (`CollapseList`). */
export type FoldCollapseList = 'creases' | 'newCreases' | 'newMarks';

/**
 * A Collapse's refusals, with the fields its tool reads (`CollapseRefusal`).
 * An entry is named by its list and its place there: in the list as asked
 * for `collapse_not_finite`, in the list as stored, merged and in its fixed
 * order, for the rest. Points are sheet points.
 *
 * Opening a Collapse, a refusal after its pattern is derived — the engine's
 * own at a vertex, or any of the import's — carries `findings` when Edit's
 * foldability check marks a vertex the Collapse touches (`IoRefusal::Marked`;
 * `implementation-plans/fold-collapse-foldability-markers.md`, D1, D2). What
 * Edit marks never refuses one by itself.
 */
export type FoldCollapseRefusalBody =
  | { readonly code: 'collapse_empty' }
  | {
      readonly code: 'collapse_not_finite';
      readonly list: FoldCollapseList;
      readonly index: number;
    }
  /**
   * An entry whose fold angle is not one a Collapse takes: outside (0°, 180°),
   * flat by Edit's snap, or on an Auxiliary mark. The web's reader and engine
   * call refuse such an angle first, so only a Rust caller meets this.
   */
  | {
      readonly code: 'collapse_angle_invalid';
      readonly list: FoldCollapseList;
      readonly index: number;
    }
  | { readonly code: 'collapse_crease_missing'; readonly index: number; readonly point: SheetPoint }
  | {
      readonly code: 'collapse_crease_twice';
      readonly list: FoldCollapseList;
      readonly index: number;
      readonly point: SheetPoint;
    }
  | {
      readonly code: 'collapse_new_line_on_line';
      readonly list: FoldCollapseList;
      readonly index: number;
      readonly point: SheetPoint;
    }
  | {
      readonly code: 'collapse_not_flat_at_vertex';
      readonly rule: FoldCollapseVertexRule;
      readonly point: SheetPoint;
      /** What Edit's check marks where the Collapse touches, when it marks any; a replay's never. */
      readonly findings?: readonly FoldCollapseFinding[];
    };

/**
 * A vertex Edit's foldability check marks in a Collapse's pattern, among
 * those the Collapse touches: Edit's `CheckCamv` entry as Edit's panel reads
 * it, without its sentence (the bridge drops every `message`). Its point and
 * segments are sheet points, `{ x, y }` as Edit spells them, where the
 * Collapse's refusals send `[x, y]`.
 */
export type FoldCollapseFinding = Omit<OristudioCpDiagnosticEntry, 'message'>;
