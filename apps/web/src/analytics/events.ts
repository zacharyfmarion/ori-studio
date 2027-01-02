/**
 * The analytics taxonomy: event names, the enum property values they carry, and
 * the bucketing helper that keeps numeric properties low-cardinality.
 *
 * Naming contract (mirrors AGENTS.md and docs/analytics.md): event names are
 * lowercase, space-separated; property keys are snake_case; property *values*
 * are only enums or bucketed strings — never raw user content (text-tool text,
 * filenames/paths, geometry/coordinates, node/edge data, image data).
 */

/** The value types a property may hold. Objects are intentionally excluded. */
export type AnalyticsPropertyValue = string | number | boolean | null | undefined | string[];
export type AnalyticsProperties = Record<string, AnalyticsPropertyValue>;

// ---------------------------------------------------------------------------
// Enum property values
// ---------------------------------------------------------------------------

/**
 * Where a diagram step's picture came from when it was added (D18 of the
 * Diagram plan). `empty` is a step added with nothing in it yet; `fold` a
 * Fold step's state (the Fold plan's D17); `pattern` a crease pattern drawn for
 * the step, which it owns.
 */
export type DiagramStepAddedSource = 'empty' | 'references' | 'svg' | 'raster' | 'fold' | 'pattern';

/**
 * A Fold step's op, as `fold step added` names it (the document's `FoldOpKind`, without Import CP's,
 * snake_case: the rabbit ear is `rabbit_ear`): the plain folds and turns, then the compound folds,
 * one block per family.
 */
export type FoldStepAddedOpKind =
  | 'valley'
  | 'mountain'
  | 'precrease'
  | 'unfold'
  | 'unfold_to'
  | 'repeat'
  | 'refold'
  | 'turn'
  | 'rotate'
  // A 3D turn of a 3D state, from the Rotate tool's rings, fields or Set upright.
  | 'rotate_3d'
  // Adjust order: the layer order alone, chosen in the Layer order dialog.
  | 'adjust_order'
  // Collapse: the state collapsed along creases it already has.
  | 'collapse'
  // The reverse fold.
  | 'inside_reverse'
  | 'outside_reverse'
  // The crimp and the tuck.
  | 'crimp'
  | 'pleat'
  | 'tuck'
  // The vertex folds.
  | 'squash'
  | 'petal'
  | 'rabbit_ear'
  | 'swivel'
  // The sinks.
  | 'open_sink'
  | 'closed_sink'
  | 'unsink';

/**
 * How much of the moving side a Fold step took: every layer, flaps picked, a
 * depth at a point, or the top flap the tools take by default when the folder
 * picked nothing (`top`, since 2026-10-13; stored as a flaps seed).
 */
export type FoldStepLayerScope = 'all' | 'flaps' | 'depth' | 'top';

/** How a Fold step's line was located: an axiom, an existing crease, or a free line. */
export type FoldStepVia = 'axiom' | 'crease' | 'free';

/** How much of its line a Fold precrease creased: all of it, a segment between two points, or a pinch. */
export type FoldStepExtent = 'whole' | 'segment' | 'pinch';

/**
 * Which layers a Fold precrease creased (`precrease_layers`, since
 * 2026-11-30): every layer its seed carries, as every precrease before then
 * did, or only the layers the folder chose and those the line joins to them.
 */
export type FoldStepPrecreaseLayers = 'carried' | 'chosen';

/**
 * Which end of a Fold pleat moved (`pleat_end`, since 2026-11-18): the end
 * beyond its valley line, the default, or beyond its mountain line (Swap).
 */
export type FoldStepPleatEnd = 'valley' | 'mountain';

/**
 * Where a Fold Collapse's new lines were drawn (`drawn_on`, since
 * 2026-12-10): on neither pane — no line drawn —, the folded pane, the crease
 * pattern, or both; or, whatever it changed, all of it in the crease pattern
 * editor's window (Draw pattern…).
 */
export type FoldStepCollapseDrawnOn =
  'none' | 'folded' | 'crease_pattern' | 'both' | 'pattern_editor';

/**
 * What a Fold Collapse held still (`hold`, since 2026-12-11): paper picked
 * with the Hold still pin, or with none picked the paper that leaves the
 * most of the sheet where it was — the paper the step before kept still
 * (`default_root`), or other paper (`default_other`), which a Collapse from
 * before the pin would have shown turned.
 */
export type FoldStepCollapseHold = 'picked' | 'default_root' | 'default_other';

/** How far a Fold rotation turned the model: its preset, or `other` for an exact angle (never the angle itself). */
export type FoldStepRotationAmount = 'eighth' | 'quarter' | 'half' | 'other';

/**
 * How far a 3D Fold step's valley or mountain fold goes (`fold_angle`, since
 * 2026-11-30): folded flat, open, one of the Fold angle slider's detents, or
 * any other angle — never the angle itself, as for a rotation's `amount`.
 */
export type FoldStepAngle = 'flat' | 'open' | 'deg45' | 'deg90' | 'deg135' | 'other';

/** Which part of the Fold angle control set a 3D step's angle (`fold_angle_input`): the slider, or its exact field. */
export type FoldStepAngleInput = 'slider' | 'typed';

/** Whether the paper a 3D step's line was picked on lay on the table or stood off it (`fold_plane`). */
export type FoldStepPlane = 'table' | 'raised';

/**
 * Where a Fold step went on the path (`placement`, since 2026-12-09): after
 * its last step, or put in before the next step, the steps after it folded
 * again on top of it — an insert that Insert anyway wrote, deleting steps,
 * included (`implementation-plans/fold-insert-step.md`, D9). A step starts
 * no new branch since 2026-12-10 (D7), so `branch`, sent for one that did
 * until then, is sent no more.
 */
export type FoldStepPlacement = 'append' | 'insert';

/**
 * How a Fold insert ended (`fold insert ended`'s `outcome`): written — as it
 * folded, after its review, or by Insert anyway once it failed (D9) — or
 * stopped before it wrote.
 */
export type FoldInsertEndOutcome = 'inserted' | 'cancelled';

/**
 * What an insert asked before it ended (`asked`, since 2026-12-11): nothing,
 * as its refold found nothing to ask about; its review of what the later
 * steps do differently (D3); or, once it failed, whether to insert anyway,
 * deleting the steps that no longer fold (D9).
 */
export type FoldInsertAsked = 'none' | 'review' | 'failed';

/**
 * Why an insert failed (`reason`, since 2026-12-11, D8): a step that no
 * longer folds with the new step in place, on the path or on another branch
 * (`broken`), or the refold could not keep the new step there (`refused`).
 */
export type FoldInsertFailureReason = 'broken' | 'refused';

/**
 * The step an insert put in (`op_kind`, since 2026-12-11): as `fold step
 * added` names it, or `import_cp` for an Import CP's, which it never names.
 */
export type FoldInsertOpKind = FoldStepAddedOpKind | 'import_cp';

/**
 * The worst of what an insert's refold found beyond the crease (`report`):
 * a step that no longer folds, the Import CP the crease stops at, a step
 * that folds differently, a step it could not check (`unchecked`, since
 * 2026-12-11) — on the path or another branch — or nothing.
 */
export type FoldInsertReportKind = 'clean' | 'differs' | 'unchecked' | 'broken' | 'stops';

/**
 * Where an insert was when it was cancelled (`cancelled_during`): folding the
 * later steps again, in its review, or — since 2026-12-11 — failed, asking
 * whether to insert anyway (D9).
 */
export type FoldInsertCancelledDuring = 'refolding' | 'review' | 'failed';

/**
 * Which paper a Repeat folds (`repeat_paper`, since 2026-12-02): `3d` where it
 * folds from, passes through or lands a 3D state, else `flat`.
 */
export type FoldRepeatPaper = 'flat' | '3d';

/**
 * How a Fold vertex fold named what it takes (`fold step added`, since
 * 2026-10-12): a petal fold's hinge — a crease already there, or its two
 * ends, which the fold creases (`hinge`) — and a swivel's form, by its edge
 * at a free vertex, by its edge on a folded edge (`fold`, since 2026-10-12)
 * by its valley and mountain (`valley_mountain`, since 2026-10-20) or by its
 * rays (`swivel_form`), the edge forms' target a crease or edge, or the line
 * through two points (`target`); and on a folded edge its kind, open or
 * inside (`swivel_kind`, since 2026-10-12); and a squash's hinge, the
 * folded edge it infers or a line drawn (`squash_hinge`, since 2026-10-21).
 * A swivel by its valley and mountain made with its other end says which
 * crease the two share (`swivel_shared`, since 2026-11-03): the valley or
 * the mountain in front, or the crease behind. A swivel by its valley and
 * mountain says which layer its valley was read on (`swivel_valley`, since
 * 2026-12-07): the one in front, or the one behind — either swivel's, made
 * with its other end; and where it read two ways, how that layer was settled
 * (`swivel_valley_from`): the only one that lands, the one its picks lay on,
 * in front when they named none, or the other one, switched to.
 */
export type FoldStepVertexForm =
  | { hinge: 'crease' | 'points' }
  | { squashHinge: 'folded' | 'line' }
  | { swivelForm: 'edge'; target: 'crease' | 'free' }
  | { swivelForm: 'fold'; target: 'crease' | 'free'; swivelKind: 'open' | 'inside' }
  | { swivelForm: 'rays' }
  | {
      swivelForm: 'valley_mountain';
      swivelKind: 'open' | 'inside';
      swivelShared?: 'valley' | 'mountain' | 'behind';
      swivelValley: 'front' | 'behind';
      swivelValleyFrom?: 'picks' | 'fallback' | 'only' | 'switched';
    };

/**
 * How the reader set a Fold step moving: Space, the Play button, or either on
 * a step already played through (Replay).
 */
export type FoldStepPlayVia = 'space' | 'button' | 'replay';

/**
 * Which choice the Fold engine offered (`fold choice offered`'s
 * `choice_kind`): the layer orders a valley or mountain fold can land in,
 * when the folder reviews them (`placement`), an axiom's roots, the stacks a
 * depth pick can take, the layer orders one part of an imported crease
 * pattern folds to (Import CP's chooser), or a compound fold's: the ways a
 * flap opens (`opening`), the orders its completion leaves (`order`), and
 * the layers a tuck can go against (`tuck_target`); a rabbit ear's fourth
 * crease (`emergent`), and a swivel's ridge — the crease of its four that
 * folds the other way (`ridge`); the pockets a closed sink's point can go
 * into (`pocket`). A rabbit ear's ridge was offered as `ridge` until its
 * fourth crease became its ridge. A swivel by its valley and mountain whose
 * valley lands read on either layer, the one in front or the one behind
 * (`swivel_valley`, since 2026-12-07).
 */
export type FoldChoiceKind =
  | 'placement'
  | 'axiom_root'
  | 'depth'
  | 'import_order'
  | 'opening'
  | 'order'
  | 'tuck_target'
  // The vertex folds.
  | 'emergent'
  | 'ridge'
  | 'squash_opening'
  | 'swivel_valley'
  // The sinks.
  | 'pocket';

/** What a change of a Fold step's layer spread did (`fold spread changed`): the Diagram's spread verbs, by name. */
export type FoldSpreadAction =
  | 'spread_on'
  | 'spread_off'
  | 'spread_kind'
  | 'spread_amount'
  | 'spread_direction'
  | 'spread_keep'
  | 'spread_skew'
  | 'spread_reveal'
  | 'spread_presentation'
  | 'spread_axis';

/** Where a Fold step's spread was changed: the Step pane's Spread section, or the canvas bar's toggle. */
export type FoldSpreadVia = 'step_pane' | 'canvas_bar';

/** How the Divide line split the segment it marked (`fold mark added`): into equal parts, or at a ratio. */
export type FoldMarkDivideMode = 'count' | 'ratio';

/** Which of the sheet's settings a Fold sequence's Paper pane changed (`fold sheet changed`). */
export type FoldSheetSetting = 'shape' | 'start_side';

/** A Fold sheet's shape by kind, as the sequence document stores it: never a size, a proportion or a side count. */
export type FoldSheetShape = 'square' | 'rectangle' | 'polygon';

/**
 * Which control added a diagram step. `grid` is the Diagram workspace's own:
 * the header's Add step, the empty state, and Insert before / after. `fold`
 * is a pull from Fold: the Diagram's From Fold… browser or Fold's Send to
 * Diagram, which `fold step sent to diagram` tells apart. `pattern_editor` is
 * the crease pattern editor opened from the Diagram.
 */
export type DiagramStepAddedVia =
  'grid' | 'references' | 'drop' | 'batch' | 'fold' | 'pattern_editor';

/** What a turn between steps is (D22). */
export type DiagramTurnAddedKind = 'turn_over' | 'rotate';

/**
 * Where a turn between steps was made: Add step ▾ in the header, a step's
 * menu (Insert … After), pulled from References with its turn-over card, or
 * a Fold sequence's turn pulled from Fold.
 */
export type DiagramTurnAddedVia = 'add_menu' | 'card_menu' | 'references' | 'empty_step' | 'fold';

/** What a rotation given an angle of its own is on: a turn between steps (D22), or a rotate mark on a step's picture. */
export type DiagramRotationTarget = 'turn' | 'mark';

/** An uploaded picture's file type, by its reported type and extension: never its name. */
export type DiagramPictureFormat = 'svg' | 'png' | 'jpeg' | 'webp' | 'other';

/**
 * What became of one uploaded file. `flattened` was added, but sanitizing
 * changed its look (a mask, a filter, flowed text); the rest were not added:
 * past a size cap, an SVG the sanitizer refused, not a picture at all, or a
 * bitmap that would not decode.
 */
export type DiagramPictureUploadOutcome =
  'ok' | 'flattened' | 'too_large' | 'rejected' | 'unsupported' | 'unreadable';

/**
 * How a step was opened in detail: Enter, a double-click on its card, one of
 * the card's own buttons, a step verb (its context menu or the Step pane), or
 * a double-click on an enlarge arrow in the Pages view, which opens the step
 * its area is on (Revision 2).
 */
export type DiagramStepOpenedVia = 'keyboard' | 'double_click' | 'card' | 'command' | 'pose_again';

/**
 * Where a step's instruction was written: on its card in the Steps view, or in
 * the Step pane's or the Layers pane's field.
 */
export type DiagramInstructionEditedVia = 'card' | 'step_pane' | 'layers_pane';

/** How a step's number in a text was linked to its step — by typing it, or from the list of steps — or let go. */
export type DiagramStepLinkAction = 'typed' | 'picked' | 'unlinked';

/** The text the number is in: a step's instruction, a callout's or a label's. */
export type DiagramStepLinkPlace = 'instruction' | 'callout' | 'label';

/** Which half of the detail a step opened in. */
export type DiagramStepOpenedMode = 'pose' | 'annotate';

/** The tool an annotation was drawn with: its kind, in the event's own spelling. */
export type DiagramAnnotationTool =
  | 'valley_arrow'
  | 'mountain_arrow'
  | 'fold_unfold_arrow'
  | 'pleat_arrow'
  | 'push_arrow'
  | 'white_arrow'
  | 'solid_arrow'
  | 'repeat_arrow'
  // No tool draws these since turns became steps (D22): a sign kept from before can still be deleted, and a rotate flipped.
  | 'turn_over'
  | 'rotate'
  | 'valley_line'
  | 'mountain_line'
  | 'hidden_line'
  // No tool draws it: a Fold step's mark, the rest of a pinch's line, which can be deleted.
  | 'uncreased_line'
  | 'solid_line'
  | 'label'
  | 'circle'
  | 'star'
  | 'eye'
  | 'oval'
  | 'rectangle'
  | 'right_angle'
  | 'callout'
  | 'angle_mark'
  | 'angle_bisector'
  | 'divisions'
  | 'close_up'
  | 'enlarge'
  | 'enlarge_frame'
  | 'x_ray'
  | 'shade';

/** A star's fill, by name (Revision 3): filled with ink, or an outline, white inside. */
export type DiagramStarFillName = 'filled' | 'outline';

/**
 * How the Line tool located a line: where its two ends were put (`free`),
 * or as an axiom's line, its ends put down along it — Axiom 2's, which folds
 * one point onto another; Axiom 3's, one edge or crease onto another; Axiom
 * 4's, through a point perpendicular to an edge or crease.
 */
export type DiagramLineModeName = 'free' | 'axiom_2' | 'axiom_3' | 'axiom_4';

/**
 * How a new annotation was put down (decision 9): snapped to a point of the
 * picture or another mark (either end, for a line), put down freely with ⌘
 * (Ctrl) held, with the Step pane's Snap switch off, with nothing near enough
 * — or a kind that never snaps (an arrow, a sign, a label; arrows snapped
 * until 2026-10-05).
 */
export type DiagramAnnotationSnap = 'snapped' | 'free' | 'off' | 'nothing_near' | 'none';

/**
 * How equal divisions were laid (Revision 2, ED1): dragged from one end of a
 * line to the other, or put on a line of the picture or a drawn one with a
 * click, which divides it whole.
 */
export type DiagramDivisionsPlaced = 'drag' | 'line';

/**
 * How much of the picture's lines a new line mark lies along, and so leaves
 * out under it: all of one (`whole`), a stretch of one (`part`), or none.
 */
export type DiagramLineCover = 'whole' | 'part' | 'none';

/**
 * A mark's colour, by name (17a): the style's ink (none stored), References'
 * magenta, one of the five print colours, or one picked by hand. Never the
 * colour itself.
 */
export type DiagramAnnotationColor =
  | 'ink'
  | 'reference'
  | 'red'
  | 'orange'
  | 'green'
  | 'blue'
  | 'purple'
  | 'custom'
  // A shade's colour worked out from the paper: the one it has until one is picked.
  | 'auto';

/** One of a label's options on or off (17b): Bold, a halo. */
export type DiagramTextToggle = 'on' | 'off';

/**
 * A label's size, by name (17b): with the picture (none in pt), one of the
 * four Size offers, or another a file brought. Never the size itself.
 */
export type DiagramTextSize = 'picture' | '7' | '9' | '12' | '16' | 'other';

/** Which of a label's options the Layers pane changed (17b). */
export type DiagramTextStyleOption = 'bold' | 'halo' | 'size';

/**
 * Which of a mark's own options changed (Revision 3): equal divisions' Short
 * Dividers; a star's Fill; a star's, an eye's, an oval's or a rectangle's
 * size or turn — by its transform box on the canvas, or its turn typed in
 * the Layers pane's Rotation row; an x-ray's Depth and Anchor; a fold or
 * pleat arrow's Constant Arrowhead Size; a push arrow's Shape, and a valley,
 * mountain or fold-and-unfold arrow's; a repeat arrow's Repeats; and a fold
 * arrow's Behind, how its stretches behind a flap are drawn.
 */
export type DiagramMarkStyleOption =
  | 'short_dividers'
  | 'fill'
  | 'size'
  | 'rotation'
  | 'depth'
  | 'anchor'
  | 'radius'
  | 'visibility'
  | 'constant_head'
  | 'shape'
  | 'repeats'
  | 'behind_look';

/** A push arrow's Shape: the straight arrow, or Lang's fishtail. */
export type DiagramPushShapeName = 'straight' | 'fishtail';

/** A valley, mountain or fold-and-unfold arrow's Shape: an arc, or hooked. */
export type DiagramFoldArrowShapeName = 'arc' | 'hook';

/** How a fold arrow's stretches behind a flap are drawn, as its Behind row sets it: dotted, or left out. */
export type DiagramBehindLookName = 'dotted' | 'hidden';

/** An x-ray's depth, bucketed (Revision 3): one layer, two, or three and more. Never the count itself past that. */
export type DiagramXRayDepthBucket = '1' | '2' | '3+';

/** How many times a repeat arrow says its step is repeated, bucketed: once, twice, or three times and more. Never the count itself past that. */
export type DiagramRepeatsBucket = '1' | '2' | '3+';

/**
 * What a mark's option became, or how it was changed (Revision 3): a switch
 * on or off; a star filled or an outline; a size or a turn set by the
 * transform box's handles (`handle`) or typed in its row (`field`); an
 * x-ray's depth, bucketed, and its anchor picked on the canvas or put back
 * to the window's centre (`auto`); a push arrow's shape, or a fold arrow's;
 * a repeat arrow's count, bucketed; a fold arrow's look behind a flap.
 */
export type DiagramMarkStyleValue =
  | 'on'
  | 'off'
  | DiagramStarFillName
  | DiagramPushShapeName
  | DiagramFoldArrowShapeName
  | DiagramBehindLookName
  | 'handle'
  | 'field'
  | DiagramXRayDepthBucket
  | DiagramRepeatsBucket
  | 'picked'
  | 'auto';

/** A fold arrow or a white arrow, which Edit Path shapes: its kind, in the event's own spelling. */
export type DiagramShapedArrowKind =
  'valley_arrow' | 'mountain_arrow' | 'fold_unfold_arrow' | 'white_arrow';

/**
 * Which half of a fold-and-unfold arrow the edit that first shaped it
 * touched: its outgoing path (the tip included) or its return.
 */
export type DiagramShapedArrowHalf = 'out' | 'return';

/**
 * The Edit Path gesture that first shaped an arrow — an arc made a path, a
 * straight white arrow bent: a node dragged, a handle dragged, the curve
 * bent, a node added (a click on the curve or Add Node), a node made smooth
 * or a corner, a node taken out, or a node nudged with the arrow keys.
 */
/**
 * Which of a mark's Depths first put it under a flap (15e): an arrow's at its
 * tail or at its tip, or the one a line or a circle has for the whole of it.
 */
export type DiagramBehindEnds = 'tail' | 'tip' | 'whole';

/**
 * How an enlarged step got its frame (Revision 2): the Enlarged toggle turned
 * on (in Annotate's Step pane since 2026-10-08; Pose's before),
 * a new empty step after an enlarged one whose first picture lands the frame
 * it was seeded with (since 2026-10-08, a first link that keeps it:
 * `landSeededFrame`),
 * Update Enlarged Steps on the area it came from — Update All since
 * 2026-10-08, which places only the steps out of date (`update`) — or Update
 * on the step itself, once its area changed (`update_step`, since
 * 2026-10-08).
 */
export type DiagramStepEnlargedVia = 'toggle' | 'seeded' | 'update' | 'update_step';

/**
 * Where a capture put an enlarged step's frame: through an anchor face, through
 * a crease pattern's sheet, or copied in picture units (a step with no faces).
 */
export type DiagramStepEnlargedPlaced = 'face' | 'sheet' | 'picture';

/** The anchor a frame was placed by: the default rule's, a picked one, or none (copied in picture units). */
export type DiagramStepEnlargedAnchor = 'auto' | 'picked' | 'none';

/** An enlarge area's, or an enlarged step's frame's, shape. */
export type DiagramEnlargeShape = 'circle' | 'rounded';

/** What an enlargement edit was made on: an enlarge area, or an enlarged step's frame. */
export type DiagramEnlargementOn = 'area' | 'frame';

/** Which of an enlargement's settings changed: moved or resized by hand, its Shape, Size, Edge or Anchor, or the area deleted. */
export type DiagramEnlargementSetting = 'moved' | 'shape' | 'size' | 'edge' | 'anchor' | 'deleted';

/** What the setting became: the shape, Fill or a fixed Size, Cut or Whole, the anchor's rule. */
export type DiagramEnlargementValue =
  'circle' | 'rounded' | 'fill' | 'fixed' | 'cut' | 'whole' | 'auto' | 'picked';

/** A fixed Size, bucketed: never the value. */
export const DIAGRAM_ENLARGE_SIZE_BUCKETS = [1.5, 2, 3, 6] as const;

/** How many flaps a mark first goes under: one, two, or three and more. */
export type DiagramBehindLayers = '1' | '2' | '3+';

/** Which way a mark was flipped in Annotate: left to right, or top to bottom. */
export type DiagramFlipAxis = 'horizontal' | 'vertical';

export type DiagramArrowShapeGesture =
  'drag_node' | 'drag_handle' | 'bend' | 'add_node' | 'node_type' | 'delete_node' | 'nudge';

/**
 * A pose verb: on an uploaded picture (rotate, flip, reset), or on a linked one
 * (show it as its crease pattern, folded or simulated, turn it over, step to
 * another layer order, orbit the 3D view, bring Pose's simulator to rest at
 * a fold % and camera, or spread a flat fold's layers: on, off, the other
 * kind, another amount or direction, or an affine spread's other layer held
 * still, skew or axis; or put a crease pattern's
 * paper on the colour of one side, or flip its creases on its back; or turn
 * a 3D model on Turn Model's rings or by its angles, `turn_model`).
 */
export type DiagramPoseAction =
  | 'rotate_left'
  | 'rotate_right'
  | 'flip'
  | 'reset'
  // The Enlarged toggle turned off (Revision 2; in Annotate's Step pane since 2026-10-08, Pose's before):
  // turning it on is `diagram step enlarged`.
  | 'enlarge_off'
  | 'show_crease_pattern'
  | 'show_folded'
  | 'turn_over'
  | 'next_solution'
  | 'previous_solution'
  | 'choose_way'
  // `view_top` until 2026-12-09, when Pose dropped View From Above: retired, never sent again.
  | 'orbit'
  // A 3D picture's camera captured with a turn of Turn Model's in it: said how by `input`.
  | 'turn_model'
  | 'rotate_to'
  | 'upright'
  | 'show_simulated'
  | 'simulate'
  | 'spread_on'
  | 'spread_off'
  | 'spread_kind'
  | 'spread_amount'
  | 'spread_direction'
  | 'spread_keep'
  | 'spread_skew'
  | 'spread_reveal'
  | 'spread_presentation'
  | 'spread_axis'
  | 'paper_side'
  // A crease pattern on its back turned over side to side, or back (the Step pane's Flip creases).
  | 'flip_creases_on'
  | 'flip_creases_off'
  // A 3D or Simulated step given a light of its own in Pose's Light row (diagram-step-light D11): Custom set or
  // moved (once per drag or key press), Off, or back to the diagram's. Never its angles or strength.
  | 'light_custom'
  | 'light_off'
  | 'light_diagram'
  // A Simulated step's Folded layer order turned on, once its order was drawn, or off (the Step pane's switch).
  | 'layer_order_on'
  | 'layer_order_off';

/**
 * A side of the paper, for `diagram picture posed`: the one a picture shows
 * after `turn_over` (a flat fold, a 3D one or a References step), or the one
 * whose colour a crease pattern's paper takes after `paper_side` (the Step
 * pane's Front | Back).
 */
export type DiagramPictureSide = 'front' | 'back';

/**
 * What the simulator's hands left on a Simulated step's saved shape, for
 * `diagram picture posed`: a pose a pull left (whether or not faces are
 * pinned too), pinned faces alone, or neither.
 */
export type DiagramPictureHand = 'none' | 'pinned' | 'posed';

/**
 * How a step's turn was set on the Rotation slider, for `diagram picture
 * posed`'s `rotate_to`: on a stop the slider snapped to, elsewhere on the
 * slider (dragged, or stepped by a key), or an angle typed.
 */
export type DiagramTurnedBy = 'stop' | 'slider' | 'typed';

/**
 * What turned the model in Pose since its camera was last captured, for
 * `diagram picture posed`'s `turn_model` (3D), and its `simulate` when a turn
 * is in the camera saved (Simulated): Turn Model's rings, the Step pane's
 * angle fields, or both. Never an angle.
 */
export type DiagramTurnModelInput = 'rings' | 'fields' | 'mixed';

/** How a flat fold's layers are spread (13g): stepped by depth, or DEFOX's affine opening. */
export type DiagramSpreadKind = 'depth' | 'affine';

/** Which layer an affine spread holds still, as the front sees it. */
export type DiagramSpreadKeep = 'top' | 'bottom';

/**
 * How a spread verb left a fold's layers, for `diagram picture posed`: its
 * kind and amount, and a depth spread's direction or an affine one's layer
 * held still, skew and axis. The numbers are bucketed when sent.
 */
export type DiagramSpreadTracking =
  | { kind: 'connected'; amount: number }
  | { kind: 'depth'; direction: DiagramSpreadDirection; amount: number }
  | { kind: 'affine'; amount: number; keep: DiagramSpreadKeep; skew: number; axisDeg: number };

/** Where a flat fold's deeper layers step to, on the screen (Phase 13), in the event's own spelling. */
export type DiagramSpreadDirection =
  'up_left' | 'up' | 'up_right' | 'right' | 'down_right' | 'down' | 'down_left' | 'left';

/**
 * How far a spread goes, in percent — of the model for a depth spread, of the
 * way back to the sheet along its axis for an affine one — bucketed: `<=2.5` (the depth
 * default), `<=7.5` (the affine default, 3%), `<=12.5`, `>12.5`. Never the value.
 */
export const DIAGRAM_SPREAD_PERCENT_BUCKETS = [2.5, 7.5, 12.5] as const;

/**
 * How far a Default (connected) spread goes, in percent as its Amount slider
 * shows it — its height multiplier, 0 to 2, read as 0 to 100% — bucketed on
 * a ladder of its own: `<=10` (Fold's 7% start), `<=25` (the 25% every other
 * surface starts at), `<=50`, `>50`. The depth and affine ladder above would
 * put the 25% default in its top bucket every time. Never the value.
 */
export const DIAGRAM_CONNECTED_SPREAD_PERCENT_BUCKETS = [10, 25, 50] as const;

/** An affine spread's skew, in percent: none, some, most, all (the default). Never the value. */
export const DIAGRAM_SPREAD_SKEW_PERCENT_BUCKETS = [0, 50, 99] as const;

/** An affine spread's axis, in degrees, by quarter of its half turn (the default 81° is `<=90`). Never the value. */
export const DIAGRAM_SPREAD_AXIS_DEGREE_BUCKETS = [45, 90, 135] as const;

/**
 * What a step's picture is: an upload, by what it is stored as, or a capture
 * from the crease pattern, by how it shows it.
 */
export type DiagramPictureKind = 'svg' | 'raster' | 'references' | DiagramCaptureKind;

/** How a captured picture shows its pattern. */
export type DiagramCaptureKind = 'crease_pattern' | 'flat' | '3d' | 'simulated' | 'defox';

/**
 * What became of a capture: kept (`rasterized` when too detailed to keep as
 * vector, `no_layer_order` when the fold could not be ordered, `spread_failed`
 * when its layers could not be spread by Default and are drawn unspread, the
 * spread kept), or not: the 3D folder refused the creases, the user stopped
 * it, or it failed.
 */
export type DiagramCaptureOutcome =
  'ok' | 'no_layer_order' | 'spread_failed' | 'rasterized' | 'refused' | 'stopped' | 'failed';

/**
 * Which flow captured a picture: linking a step, relinking it, Refresh on one
 * step, Refresh all, Refresh on the selected steps, or landing a pattern the
 * step owns from the crease pattern editor. A Pose verb is `diagram picture
 * posed`.
 */
export type DiagramCaptureVia =
  | 'link'
  | 'relink'
  | 'refresh'
  | 'refresh_all'
  | 'refresh_selected'
  | 'show_as'
  | 'duplicate_as'
  | 'pattern_editor';

/** A way a linked step shows its pattern (D19), in the event's own spelling. */
export type DiagramShowAsName = 'crease_pattern' | 'folded' | 'simulated';

/**
 * Where the way a step shows its pattern was chosen: the Step pane's Show as
 * row, the pattern picker's, the card's Show as and Duplicate as menus, or the
 * button that landed what was drawn in the crease pattern editor. Pose's own
 * switch is counted by `diagram picture posed`.
 */
export type DiagramShowAsVia = 'pane' | 'picker' | 'card' | 'duplicate' | 'pattern_editor';

/**
 * Where a step started its flat pose afresh, offered the step before it to
 * carry from: linked shown Folded (`link`), drawn in the crease pattern editor
 * (`pattern_editor`), Show as Folded outside Pose (`show_as`), or Pose's own
 * Folded (`pose`).
 */
export type DiagramPoseCarryVia = 'link' | 'pattern_editor' | 'show_as' | 'pose';

/**
 * How a carry went: `carried`, or why the step kept the pose it was asked
 * for — the papers differ in size, too little of the paper stayed where it
 * was, or the step before is not a flat fold, keeps no faces on the paper, or
 * sits past a newer build's card.
 */
export type DiagramPoseCarryResult =
  'carried' | 'paper_size' | 'too_little_kept' | 'not_flat' | 'no_faces' | 'unknown_turn';

/** The share of the paper a carried pose keeps where it was, bucketed. */
export type DiagramPoseCarryKept = '<50%' | '<90%' | '<100%' | '100%';

/**
 * Which of Copy view from's entries a view was copied from: Previous step, a
 * step picked by its number, or, with several steps selected, one of them.
 */
export type DiagramViewCopiedFrom = 'previous' | 'step' | 'selected';

/** How the step a view was copied onto shows its paper: in 3D, folded flat, as a crease pattern, or Simulated. */
export type DiagramViewCopiedRender = 'folded_3d' | 'folded_flat' | 'crease_pattern' | 'simulated';

/**
 * The workspace a diagram step's Open in… went to: its pattern in Edit, its
 * sheet in References, or its step in Fold.
 */
export type DiagramSourceWorkspace = 'edit' | 'references' | 'fold';

/**
 * What became of a press on the empty Diagram's example: it opened, the
 * unsaved-changes prompt was declined, the file did not open, or it could not
 * be downloaded (offline, and not in the browser's cache).
 */
export type DiagramExampleOutcome = 'opened' | 'cancelled' | 'failed' | 'unavailable';

/**
 * What was done to several selected steps at once
 * (`implementation-plans/diagram-batch-step-actions.md`): deleted,
 * duplicated, their pictures refreshed, their layout on the pages reset, or
 * their fold lines drawn or taken away.
 */
export type DiagramStepsAction =
  'delete' | 'duplicate' | 'refresh' | 'reset_layout' | 'add_fold_lines' | 'remove_fold_lines';

/**
 * How the fold lines between two steps came to be drawn
 * (`implementation-plans/diagram-fold-lines-between-steps.md`): a step drawn
 * in the crease pattern editor, linked to a pattern, or imported, steps
 * switched on by hand, or a yes to the question whether to draw them.
 */
export type DiagramFoldLinesDrawnVia = 'pattern_editor' | 'link' | 'import' | 'switch' | 'question';

/** What fold lines were switched to. */
export type DiagramFoldLinesSwitch = 'on' | 'off';

/**
 * Whose fold lines were switched, and where: one step's, by the Step pane's
 * switch or the card's menu; every step's, by the diagram's own switch; or, in
 * Settings, those of the steps to come in any diagram.
 */
export type DiagramFoldLinesSwitchedVia = 'pane' | 'card' | 'diagram' | 'settings';

/**
 * What the author said the first time there were fold lines to draw: to draw
 * them from now on, not to, or neither, the question closed.
 */
export type DiagramFoldLinesAnswer = 'yes' | 'no' | 'closed';

/** What the author did to fold lines the app drew: changed them, which makes them theirs, or deleted them. */
export type DiagramFoldLinesEdit = 'changed' | 'deleted';

/** Where a verb on several selected steps was pressed: the Step pane, a menu, or the keys. */
export type DiagramStepsActionVia = 'pane' | 'menu' | 'keys';

/**
 * What was done to several selected marks of a step at once
 * (`implementation-plans/diagram-annotate-multi-select.md`): moved, turned
 * over, their arcs flipped, their shapes reset, one of the controls they
 * share changed (`style`), copied, cut or deleted.
 */
export type DiagramMarksAction =
  'move' | 'flip' | 'flip_arc' | 'reset_shape' | 'style' | 'copy' | 'cut' | 'delete';

/** Where a verb on several selected marks was done: on the canvas, in the Layers pane, or by the keys, the Edit menu's rows among them. */
export type DiagramMarksActionVia = 'canvas' | 'pane' | 'keys';

/**
 * How several marks came to be selected: a row added in the Layers list, a
 * mark added on the canvas, a box dragged round them, or Select All.
 */
export type DiagramMarksSelectedVia = 'list' | 'canvas' | 'box' | 'all';

/**
 * How steps were moved in the order: dragged, Move Earlier or Later by the
 * keys, the Step pane's Position, or a menu's Move Earlier or Later.
 */
export type DiagramStepsReorderMethod = 'drag' | 'keys' | 'position' | 'menu';

/** The list the References browser pulled cards from: a planned pattern's sequence, or the Find answer. */
export type DiagramPulledMode = 'sequence' | 'find';

/**
 * Where the References browser adds cards, fixed as it opens: after a step,
 * at the end, into an empty step, or in place of a References step's card.
 */
export type DiagramPulledInto = 'after' | 'end' | 'fill' | 'replace';

/** A row of the Diagram's Import menu: files through the step import dialog, the References browser, the Fold browser. */
export type DiagramImportWayName = 'file' | 'references' | 'fold';

/** Where the Import menu was opened: the empty Diagram, or an empty step's card. */
export type DiagramImportMenuFrom = 'empty_state' | 'card';

/**
 * Whether a pull's marks were lifted into annotations (17d) or left in the
 * picture, as every card was before: `baked` when any card's marks were more
 * than a step holds.
 */
export type DiagramPulledMarks = 'lifted' | 'baked';

/** What an edit did to a mark a References card brought (17d): changed for the first time, or taken away. */
export type DiagramImportedMarkEdit = 'changed' | 'deleted';

/**
 * Where Make Marks Editable was pressed (17e): the notice Annotate shows on a
 * step whose card's marks are in its picture — in the Step pane, or over the
 * Layers pane's list — the Step pane's Picture section, or the step card's menu.
 */
export type DiagramMarksLiftedVia = 'annotate_notice' | 'layers_notice' | 'step_pane' | 'card_menu';

/** The file Export picture… wrote. */
export type DiagramPictureExportFormat = 'svg' | 'png' | 'jpeg';

/** What the Diagram's export wrote: one PDF of the pages, one SVG of them laid out in spreads, or a ZIP of the steps' own files. */
export type DiagramExportFormat = 'pdf' | 'svg' | 'zip';

/** Who a diagram's PDF is for: a printer at home, or a print shop (bleed, page boxes and crop marks). */
export type DiagramPdfPreset = 'home' | 'print_shop';

/** The Diagram's two views: the steps as cards, or the printed pages. */
export type DiagramView = 'steps' | 'pages';

/**
 * Which page setting changed in the Page pane (D10). `scale` is retired: every diagram fits each since 2026-10-06.
 * `columns` and `rows` are the grid's; the flow takes `steps_per_page` instead (since 2026-10-07).
 * `page_steps` gives one flow page its own count of steps, and `page_steps_reset` returns it to the
 * default (since 2026-10-11). The `flow_*` settings are the flow's packing, in the Page pane's
 * Packing section (since 2026-10-12): Bands, Prefer three bands, Steps in bends, Nesting and
 * Scale steadiness, set or reset to the default. The `title_block*` settings are the title block's,
 * in Header & footer: the toggle, and what the block shows — its model and crease pattern and their
 * sizes, its subtitle, credits and note (since 2026-10-15; until then a byline, `title_block_byline`,
 * on preview builds only), and its band's colour (`title_block_band_color`, since 2026-10-15).
 * `paper_width` and `paper_height` are a custom paper size's sides, typed (since 2026-12-14).
 */
export type DiagramPageSetting =
  | 'size'
  | 'paper_width'
  | 'paper_height'
  | 'orientation'
  | 'margin'
  | 'layout'
  | 'columns'
  | 'rows'
  | 'steps_per_page'
  | 'page_steps'
  | 'page_steps_reset'
  | 'flow_bands'
  | 'flow_prefer_bands'
  | 'flow_bend_steps'
  | 'flow_nesting'
  | 'flow_steadiness'
  | 'path'
  | 'path_width'
  | 'path_color'
  | 'first_page_side'
  | 'flow_continuation'
  | 'title'
  | 'page_numbers'
  | 'first_page'
  | 'style'
  | 'han_style'
  | 'title_block'
  | 'title_block_model'
  | 'title_block_pattern'
  | 'title_block_model_size'
  | 'title_block_pattern_size'
  | 'title_block_subtitle'
  | 'title_block_credits'
  | 'title_block_note'
  | 'title_block_band_color'
  | 'step_numbers';

/**
 * Where the title block's model or crease pattern was set to come from: what Auto finds, a step chosen, none, or —
 * the crease pattern alone, since 2026-11-25 — a file uploaded for it.
 */
export type DiagramTitleBlockChoice = 'auto' | 'step' | 'none' | 'upload';

/** The format of a crease-pattern file uploaded for the title block (`title_block_pattern_format`), from its extension. */
export type DiagramTitleBlockPatternFormat = 'cp' | 'fold' | 'ori' | 'orh';

/**
 * What changed in the title block's credits (`title_block_credits`): a credit added or removed, its
 * label or its value typed, or its value made the live step count or typed instead of it.
 */
export type DiagramTitleBlockCreditChange =
  'add' | 'remove' | 'label' | 'value' | 'step_count_on' | 'step_count_off';

/** Whether the title block's subtitle or note prints after the change: it prints only with text. */
export type DiagramTitleBlockTextShown = 'shown' | 'hidden';

/** The title block's model or crease pattern size after the change: the app's default, or the author's own. */
export type DiagramTitleBlockSize = 'default' | 'custom';

/** The title block's band colour after the change: following the paper's colour, or one the author chose. */
export type DiagramTitleBlockBand = 'paper' | 'custom';

/**
 * How a diagram's step numbers show after the change: apart, at each box's
 * corner or by the drawing; in bold before each caption; or hidden.
 */
export type DiagramStepNumbersChoice = 'box' | 'ink' | 'caption' | 'hidden';

/** The paper size chosen (`paper_size`, with `size` only): a named size, or `custom` (since 2026-12-14). Never its sides. */
export type DiagramPaperSizeChoice = 'a4' | 'a5' | 'b5-jis' | 'letter' | 'custom';

/** What Re-pack packed afresh: one flow page (Re-pack Page) or every one (Re-pack All Pages). */
export type DiagramRepackScope = 'page' | 'all';

/**
 * Where Re-pack was pressed: the Page pane's Packing section, the Layers
 * pane's page list, or a page's context menu. (`notice`, the notice over the
 * Pages view that a step no longer fit its place, was sent until 2026-10-12,
 * when that notice went.)
 */
export type DiagramRepackVia = 'page_pane' | 'layers_pane' | 'context_menu';

/** A diagram style as chosen: a built-in by id, the Settings export style, or a saved preset (`custom`). */
export type DiagramStyleChoiceName = 'default' | 'diagram' | 'export-style' | 'custom';

/** The five top-level workspaces, plus the share screen. */
export type WorkspaceScreen =
  'design' | 'edit' | 'simulate' | 'references' | 'diagram' | 'fold' | 'share';
/**
 * A Design workspace's method, for the events that describe *one* design.
 *
 * No longer reported on `workspace viewed`: the workspace can hold a
 * circle-packed design beside a box-pleat one, so it has no single method, and
 * claiming one would be a lie a funnel then gets built on.
 */
export type DesignVariant = 'nux' | 'treemaker' | 'box-pleat' | 'explori';
export type DesignMethod = 'treemaker' | 'box-pleat' | 'explori';

/** How a design tab came into being. */
export type DesignTabSource = 'strip' | 'duplicate' | 'file' | 'replace-last';

/** Where a project came from when it was opened. */
export type ProjectOpenSource = 'file' | 'example' | 'new' | 'drop' | 'share';

/**
 * Which register the `/welcome` landing page rendered in: the desktop start
 * screen, or the compact masthead a phone gets instead.
 */
export type LandingSurface = 'desktop' | 'phone';

/** The landing sections below the fold, in page order. */
export type LandingSectionId =
  'what' | 'edit' | 'design' | 'simulate' | 'fold' | 'diagram' | 'compatibility' | 'get';

/** The landing page's calls to action. */
export type LandingCta = 'discord' | 'github' | 'scroll' | 'download' | 'start';

/**
 * Where a link out to the community Discord was followed from.
 *
 * One value, because the landing page's own Discord link is already counted as a
 * `landing cta clicked` with `cta: 'discord'` and must not be counted twice. This
 * event exists for the links the landing page's funnel cannot see — today the
 * workspace toolbar, which is somebody already inside the app going looking for
 * other people, a different act entirely from a visitor deciding to.
 */
export type CommunityLinkSurface = 'toolbar';

/**
 * A model the site or the start screen shows with its designer's leave, as a stable id of
 * ours: never the model's title or its designer's name.
 */
export type DesignerLinkModel = 'christmas-tree-card' | 'penguin' | 'woven-heart';

/** Where a designer's link was followed from. */
export type DesignerLinkSurface = 'fold-page' | 'start-screen';

/**
 * Which desktop build a download was started for.
 *
 * `releases-page` is not a build: it is the link a control carries when it has
 * no file to hand over, and it is in the same enum so that case is *counted*
 * rather than invisible. It has two causes, which {@link DesktopDownloadFallbackReason}
 * tells apart; only one of them is the GitHub fetch failing.
 *
 * These mirror `DesktopBuildId` in `platform/desktopDownload.ts`; `trackDesktopDownload`
 * passes one straight through, so the two cannot drift without a type error.
 */
export type DesktopDownloadBuild =
  | 'macos-arm64'
  | 'macos-intel'
  | 'windows-x64'
  | 'linux-deb'
  | 'linux-appimage'
  | 'linux-deb-arm64'
  | 'linux-appimage-arm64'
  | 'releases-page';

/**
 * Why a download went to the releases page instead of a file. Sent only with
 * `build: 'releases-page'`.
 *
 * - `no_platform`: the release was read, but there is nothing to recommend for
 *   this device — a phone, a tablet, or a host whose user agent names no desktop
 *   OS. The control is working as designed.
 * - `release_unresolved`: no builds were known yet — the GitHub lookup had not
 *   answered, or had failed (offline, rate-limited, blocked). The ratio of this
 *   one against real builds is the signal that the fetch is not working.
 *
 * Before this existed the two were one number, and the phones made it look like
 * GitHub was failing half the landing page's visitors.
 */
export type DesktopDownloadFallbackReason = 'no_platform' | 'release_unresolved';

/**
 * Where a download was started from.
 *
 * The question this exists to answer is whether the toolbar icon earns its place
 * in the workspace chrome, which no other property can express: a download from
 * `toolbar` came from somebody already using the app, and one from `landing`
 * from somebody deciding whether to.
 */
export type DesktopDownloadSurface =
  'start-screen' | 'landing' | 'toolbar' | 'about' | 'download-page';

/**
 * A page of the site — the landing's siblings, not the app's workspaces.
 *
 * The landing itself reports as `landing viewed`, which predates these pages and carries
 * a `surface` this one does not need; it is not folded in here so its history stays
 * comparable. Kept in step with `SitePageId` by the `viewed` hook's parameter type.
 */
export type SitePageViewedId = 'download' | 'fold' | 'diagrams' | 'oriedita' | 'faq';

/**
 * A feature slide in one of the landing carousels.
 *
 * Which of these people open is the page's most direct read on what the audience
 * actually came for, so the ids are stable and deliberately specific.
 */
export type LandingFeatureId =
  | 'edit-angles'
  | 'edit-media'
  | 'edit-foldability'
  | 'edit-share'
  | 'design-treemaker'
  | 'design-bp'
  | 'design-explori'
  | 'diagram-pages'
  | 'diagram-annotate'
  | 'diagram-pose'
  | 'diagrams-pose-penguin'
  | 'diagrams-pose-crane'
  | 'diagrams-pose-fan'
  | 'diagrams-fold-sequence'
  | 'diagrams-fold-import'
  | 'diagrams-annotate-arrows'
  | 'diagrams-annotate-marks'
  | 'diagrams-annotate-hidden'
  | 'diagrams-annotate-callouts'
  | 'diagrams-annotate-enlarge'
  | 'diagrams-annotate-enlarged'
  | 'diagrams-simulate'
  | 'diagrams-3d-rose'
  | 'diagrams-3d-box'
  | 'fold-sequence'
  | 'fold-tool-inside-reverse'
  | 'fold-tool-outside-reverse'
  | 'fold-tool-squash'
  | 'fold-tool-petal'
  | 'fold-tool-rabbit-ear'
  | 'fold-tool-crimp'
  | 'fold-tool-swivel'
  | 'fold-tool-collapse';

/** Export target formats (the file's kind only — never its name or contents). */
export type ExportFormat =
  | 'osf'
  | 'tm5'
  | 'tm4'
  | 'cp'
  | 'fold'
  | 'bps'
  | 'ori'
  | 'orh'
  | 'svg'
  | 'png'
  | 'zip'
  | 'pdf'
  | 'mp4';

/** Formats the folded-form (simulator) export offers. */
export type FoldedFormExportFormat = 'fold' | 'obj' | 'stl';

/** TreeMaker optimizer variants. */
export type OptimizerKind = 'scale' | 'edges' | 'strain';

/**
 * What a press of `G` was asking for, decided from the **scoped** selection
 * alone — never from the document.
 *
 * `spatial` is the selection the flat folder has no answer for: at least one
 * selected crease carries a fold angle other than a full mountain or valley, so
 * the fold goes to the computed 3D folder.
 *
 * No dashboard union is needed across the 3D change: `fold attempted` had no
 * call site before this feature — it existed only as a name in
 * {@link ANALYTICS_EVENTS} — so no build ever sent an earlier spelling of this
 * value.
 */
export type FoldMode = 'flat' | 'spatial';

/**
 * How a fold ended. Every one of these is a terminal branch of
 * `foldOristudioCpDocument`, so `fold attempted` and `fold completed` pair up
 * exactly.
 *
 * - `folded` — a figure was produced and it draws.
 * - `no-solutions` — the layer search ran and found no valid ordering.
 * - `contradiction` — two faces each have to lie above the other. Not an error:
 *   the transparent development still renders, with the pair highlighted.
 * - `not-drawable` — the fold returned, and there was nothing to draw.
 * - `simulated` — the user accepted the offer to simulate instead.
 * - `located` — the user asked to be shown the vertex the refusal named.
 * - `cancelled` — the user declined that offer, or the CAMV warning.
 * - `halted` — the user stopped a fold that was already running.
 * - `error` — the kernel refused.
 *
 * `located` is its own value rather than a `cancelled`, and it is the one that
 * says whether pointing at the diagnostic entry was worth building: a user who
 * takes it did not give up, they went to fix the pattern. Folding it into
 * `cancelled` would make the feature unmeasurable by construction.
 *
 * `halted` is deliberately **not** merged into `cancelled`. Declining a dialog
 * takes a couple of hundred milliseconds and says the user changed their mind
 * before any work happened; halting says they waited — possibly for many minutes
 * — and gave up. Those are the two things this feature exists to tell apart, and
 * one value cannot.
 *
 * The last four are `spatial` only, and each says something a placed 3D figure
 * still is: it drew, and this is what is true about it.
 *
 * - `local-crossing` — the paper passes through itself at some vertex.
 * - `transversal-crossing` — a folded crease passes through a face.
 * - `face-crossing` — two faces pass through each other, away from any crease.
 *   Until this value existed, such a figure was sent as `folded`.
 * - `no-layer-order` — placed, but no stacking could be computed.
 */
export type FoldVerdict =
  | 'folded'
  | 'no-solutions'
  | 'contradiction'
  | 'not-drawable'
  | 'simulated'
  | 'located'
  | 'cancelled'
  | 'halted'
  | 'error'
  | 'local-crossing'
  | 'transversal-crossing'
  | 'face-crossing'
  | 'no-layer-order';

/**
 * Which way a press of a solution verb moved: on (`next`), on past the last
 * back to the first (`wrap`), or back one (`previous`, the Properties pane's
 * ‹ on a flat figure).
 */
export type FoldCycleDirection = 'next' | 'wrap' | 'previous';

/**
 * Which appearance setting a folded figure's Style menu changed.
 *
 * One value per adjustment: a colour drag counts once, when it starts, never
 * per pointer move — and never with the colour, which is the user's work. The
 * question is which of the six rows earn their place, not what anyone chose.
 */
export type FoldedFigureStyleOption =
  'display_style' | 'side' | 'front_color' | 'back_color' | 'line_color' | 'shadow';

/**
 * Which slot of the app-wide paper style an edit went to: what is drawn on
 * screen, or what an export draws when the user has set it apart.
 */
export type PaperStyleSlot = 'display' | 'export';

/**
 * The style field an edit touched, by its path. A fixed list — never a value:
 * a colour, a pen width or a light angle is the user's work. The question is
 * which fields anyone reaches for, and whether the export slot ever gets set
 * apart from display.
 *
 * Written out here rather than derived from the style's own field list, so the
 * taxonomy stays a leaf with no app imports; a test pins the two lists equal,
 * so a field added to the style cannot go uncounted.
 */
export const PAPER_STYLE_FIELD_NAMES = [
  'paper.front',
  'paper.back',
  'edges',
  'mountainFolds',
  'valleyFolds',
  'mountainDiagramCreases',
  'valleyDiagramCreases',
  'foldsAsEdges',
  'auxCreases.visible',
  'auxCreases.pen',
  'arrows',
  'erode',
  'light',
] as const;

export type PaperStyleFieldName = (typeof PAPER_STYLE_FIELD_NAMES)[number];

/**
 * Which preset was applied: a built-in by id, or `custom` for any preset the
 * user saved or imported — never its name, which is theirs.
 */
export type PaperPresetName = 'default' | 'diagram' | 'custom';

/**
 * How a style of the user's own came to be: New style, Duplicate, or an edit to
 * a built-in, which makes a copy that has it.
 */
export type PaperPresetSavedHow = 'new' | 'duplicate' | 'edit';

/** Where a preset file was written from: Export… beside the style's name, or its card's menu. */
export type PaperPresetExportSource = 'button' | 'card';

/** What opened a part of the style: its row, or a press on it in one of the pictures. */
export type PaperStylePartSource = 'row' | 'picture';

/**
 * Where an edit to the app-wide paper style was made: Settings ▸ Paper, the
 * Simulate options pane (docked, or in the touch View drawer — the name
 * `view drawer opened` gives it), the Simulate viewport's own verbs, or its
 * lighting key binding and context-menu row. (The Fold workspace's Paper tab
 * edited the colours until 2026-10-20, as `fold`; it picks a sequence's own
 * style now, counted as `fold paper style changed`.)
 */
export type PaperStyleEditSource = 'settings' | 'simulator-view-controls' | 'simulator';

/**
 * The style a slot runs, for the population rather than for an edit: a
 * built-in by id, `custom` for a preset the user saved or imported, unedited,
 * or `unsaved` for a style no saved preset holds — edited since its preset was
 * applied, or nobody's.
 */
export type PaperSlotStyleName = PaperPresetName | 'unsaved';

/** The export slot's style, which reads `linked` while it follows display. */
export type PaperExportSlotStyleName = PaperSlotStyleName | 'linked';

/**
 * How the last press of Export ended, for a dialog closed without a file:
 * never pressed, the save dialog dismissed, the save failed, or the dialog
 * closed while a ZIP's pages were still painting.
 */
export type PaperExportLastSave = 'none' | 'cancelled' | 'failed' | 'stopped';

/**
 * The sections of the Settings dialog, by the store's ids. Written out here
 * so the taxonomy stays a leaf with no app imports; a test pins it to
 * `SettingsTab` both ways.
 */
export type SettingsSectionName =
  'general' | 'appearance' | 'paper' | 'shortcuts' | 'workspace' | 'diagram';

/** The surfaces a document object can pin a paper-style field on. */
export type PaperOverrideSurface = 'inline-simulation' | 'folded-3d' | 'folded-flat';

/**
 * The surfaces that pick from a document's paper styles: the Diagram's Page
 * pane and Fold's Paper pane, for the document, and the video's window, for
 * the video alone.
 */
export type PaperStyleSurface = 'diagram' | 'fold' | 'video' | 'web-page';

/** The surfaces that export a paper picture through the shared painter. */
export type PaperExportSurface =
  'simulator' | 'inline-simulation' | 'folded-3d' | 'folded-flat' | 'references' | 'fold';

/** A paper export's format — the file's kind only, never its name. */
export type PaperImageExportFormat = 'svg' | 'png';
export type PaperExportFormat = PaperImageExportFormat | 'obj';

/** Whether an export kept the faces no pixel of the page shows (D4 in the plan). */
export type PaperExportHiddenFaces = 'kept' | 'dropped';

/** Which style a paper export was painted with: the Settings export slot, or a preset by kind. */
export type PaperExportStyleName = 'export-style' | PaperPresetName;

/** A paper export's page background: none, or a colour — never which colour. */
export type PaperExportBackground = 'transparent' | 'colour';

/** A PNG's density as the export dialog's picker names it; `none` for an SVG. */
export type PaperExportResolution = '1x' | '2x' | '3x' | '4x' | '300' | '600' | 'custom' | 'none';

/** The folded figure beside a crease pattern: the style it was drawn in, or none. */
export type CreasePatternFoldedFigure = 'none' | PaperExportStyleName;

/**
 * How that figure's layers were spread in the picture written: not at all
 * (`none`, also without a figure), or by kind — Default (`connected`),
 * `affine` or `depth`. Never a value of the spread.
 */
export type CreasePatternFoldedFigureSpread = 'none' | 'connected' | 'affine' | 'depth';

/** How a spread figure was written: as vector, or — a Default spread too complex to clip — a 300 dpi bitmap. */
export type CreasePatternSpreadRender = 'vector' | 'raster';

/**
 * The line width a crease pattern was saved at, bucketed: under the canvas's
 * thinnest (`<1`, the quarters only the export offers), the canvas's thinnest
 * (`1`), or heavier (`>1`). Never the width itself.
 */
export type CreasePatternLineWidth = '<1' | '1' | '>1';

/**
 * The size a crease pattern PNG was saved at, as pixels per page unit: `1x`
 * is the 1024 px image the export always made, `2x`–`4x` the larger ones its
 * Resolution menu offers. Sent for a PNG only.
 */
export type CreasePatternPngScale = '1x' | '2x' | '3x' | '4x';

/** Which of a surface's pages an export wrote: the one on show, or every one as a ZIP. */
export type PaperExportScope = 'this' | 'all';

/** Whether a page carried one of a diagram's optional marks — a References step's letters or reference lines. */
export type PaperExportMarkShown = 'shown' | 'hidden';

/** Where a foldability check was run from. */
export type FoldabilityCheckSource = 'pre-fold';

/** How a check-suppression region came to exist. */
export type CpSuppressionRegionSource = 'tool' | 'selection' | 'detect';

/**
 * Which of the exact solver's two stages a run reached.
 *
 * They behave completely differently and merging them would hide the one fact
 * that makes the wait tolerable: stage 1 fails fast (it is 4–21% of the wall)
 * and stage 2 only runs at all on a solve that would be accepted. A run that
 * ends in `geometry` is a refusal the user waited a moment for; one that ends in
 * `refinement` is a success they waited seconds to minutes for.
 */
export type CpExactSolveStage = 'geometry' | 'refinement';

/**
 * How an exact solve ended.
 *
 * `timeout` is separate from `rejected` because they mean opposite things to the
 * user: a rejection says the topology is wrong and editing is the way forward, a
 * timeout says the solve was going fine and ran out of clock, and only the
 * second one has a partial worth offering. They are told apart on
 * `movement_report.timed_out`, never by reading the reason string — that string
 * embeds a formatted number and is not a token.
 *
 * `malformed` is the shape with no `rejection_reasons` key at all: the solver
 * refused before running and reported `{status: "not_run", blockers: [...]}`, so
 * a UI reading only the reasons array would show "no reason".
 *
 * `ambiguous` is separate from `solved` because the two were the same number
 * until they weren't, and the difference is the feature's real success rate: the
 * solver accepted the answer but declined to call it exact, so the pattern still
 * fails the foldability check and the user still has repair work. Counted as
 * `solved` it made a run that cleared none of a file's seventy angle errors look
 * like a win.
 */
export type CpExactSolveVerdict =
  'solved' | 'ambiguous' | 'rejected' | 'timeout' | 'malformed' | 'error';

/**
 * The solver's `rejection_reasons` vocabulary, verbatim, plus the three endings
 * that carry no token — `timeout`, whose reason is a formatted string,
 * `malformed_input`, which has no reasons key, and `above_fold_precision`, which
 * is not a rejection at all but the explanation an `ambiguous` verdict needs.
 *
 * Sent as an enum because it is one: nine fixed tokens the compiler writes. The
 * blocker *messages* accompanying a malformed input are prose containing span
 * and vertex indices, and are never sent.
 */
export type CpExactSolveRejectionReason =
  | 'preflight_degenerate_edges'
  | 'preflight_boundary_failures'
  | 'candidate_status_failed'
  | 'movement_budget_exceeded'
  | 'odd_degree_vertices_worsened'
  | 'degenerate_edges_worsened'
  | 'unmodeled_crossings_worsened'
  | 'boundary_failures_worsened'
  | 'objective_not_improved'
  | 'timeout'
  | 'malformed_input'
  | 'above_fold_precision';

/**
 * What the user did with a finished solve.
 *
 * The question this exists to answer is whether the solve is *trusted*, which
 * the completion event cannot see: a solve that lands and is then reverted is a
 * failure of the feature however clean its residuals were. `accepted-partial` is
 * its own value rather than an `accepted`, because taking a timed-out partial is
 * a materially weaker endorsement than taking a completed solve, and merging
 * them would make the timeout path look as healthy as the successful one.
 */
export type CpExactSolveResolution = 'accepted' | 'accepted-partial' | 'retried';

/** How an image reached the Detect dialog. */
export type CpDetectImageSource = 'picker' | 'drop' | 'canvas-suggestion';

/** The likelihood gate's verdict on an image added to the canvas. */
export type CpDetectLikelihoodVerdict = 'likely' | 'unlikely';

/**
 * The gate's probability, bucketed. The operating threshold is 0.8, so the
 * `0.8-0.9` and `0.9+` buckets are the offers and the two below are the
 * near-misses worth knowing the size of.
 */
export function cpDetectScoreBucket(score: number): string {
  if (score < 0.5) return '<0.5';
  if (score < 0.8) return '0.5-0.8';
  if (score < 0.9) return '0.8-0.9';
  return '0.9+';
}

/** Where the Detect dialog stood when it was closed without importing. */
export type CpDetectDismissStage = 'upload' | 'confirm' | 'crop' | 'detecting' | 'review';

/**
 * Why a detection did not complete.
 *
 * The first four are the model store's own codes — the download half of a
 * first run, which is where a CDN or a bucket problem shows up. `worker_lost`
 * is the runtime dying under the inference (a wasm trap, an OOM), and
 * `inference` is every other failure of the model run itself.
 */
export type CpDetectFailureReason =
  | 'registry_unavailable'
  | 'registry_invalid'
  | 'download_failed'
  | 'integrity'
  | 'worker_lost'
  | 'inference';

/**
 * Where a simulator run was started from.
 *
 * `fold-3d-refused` is the *fold* offer — the 3D gate would not accept the
 * pattern at all. `fold-3d-no-layer-order` is the *verdict* offer — a figure
 * that placed and drew, whose layers could not be ordered — which is a
 * different thing, and the two must not be merged.
 *
 * Both are new: `fold simulation run` had no call site before this feature, so
 * nothing older is in the data to reconcile with.
 */
export type FoldSimulationSource = 'fold-3d-refused' | 'fold-3d-no-layer-order';

/** The coarse group a command id belongs to (derived from its id prefix). */
export type CommandGroup = 'file' | 'edit' | 'view' | 'cp' | 'bp' | 'optimize' | 'help' | 'other';

/**
 * The canvas a context menu was raised on.
 *
 * The surface, not the panel component: `tree` covers both tree canvases,
 * because they are one editor mounted twice and a menu opened on either is the
 * same fact about the same code.
 */
export type ContextMenuSurface =
  | 'crease-pattern'
  // The crease pattern editor's window, over the Diagram or Fold.
  | 'pattern-editor'
  | 'bp-packing'
  | 'tree'
  | 'design-tree'
  | 'simulator'
  | 'references'
  | 'diagram'
  // A Simulated step's live view in Pose: the simulator's rows, on a Diagram step.
  | 'diagram-pose'
  | 'fold';

/**
 * What the menu was raised *on*, coarsely.
 *
 * A closed vocabulary shared by every surface rather than each surface's own
 * primitive names: the question these menus exist to answer is whether people
 * right-click on things or on nothing, and one enum keeps that comparable
 * across canvases. `'empty'` is the interesting one — a menu raised on empty
 * space with a live selection is the flow this feature was built for.
 */
export type ContextMenuTargetKind =
  | 'empty'
  | 'selection'
  | 'step'
  | 'crease'
  | 'point'
  | 'circle'
  | 'text'
  | 'image'
  | 'region'
  | 'folded-figure'
  | 'flap'
  | 'river'
  | 'sheet'
  | 'node'
  | 'edge';

/**
 * What a picked reference was, on the References workspace's events.
 * `whole_cp` is the breakdown, which is not picked but asked for.
 */
export type ReferenceTargetKind = 'vertex' | 'crease' | 'whole_cp';

/** How the exactness probe classified the pattern a breakdown was made of. */
export type ReferenceExactnessClass = 'exact' | 'snappable' | 'off_lattice';

/**
 * Why a breakdown produced no sequence. `non_rectangular` is D10's refusal,
 * `point_cap` the `|P|` ceiling, `budget` the run's own clock,
 * `too_many_approximations` a plan that stopped rather than fold more lines
 * by references than a sequence can carry.
 */
export type ReferenceRefusalReason =
  'non_rectangular' | 'point_cap' | 'budget' | 'too_many_approximations' | 'error';

/**
 * How a ReferenceFinder query ended. `exact` when any construction lands on
 * the target (`err <= 1e-9`), `approximate` when only near ones came back,
 * `none` for an empty answer, `error` for a worker or extractor failure.
 */
export type ReferenceQueryOutcome = 'exact' | 'approximate' | 'none' | 'error';

/** Where an error was surfaced, for `app error` bucketing. */
export type AnalyticsErrorDomain =
  'bootstrap' | 'runtime' | 'render' | 'file_io' | 'settings' | 'panel';

// ---------------------------------------------------------------------------
// Event names
// ---------------------------------------------------------------------------

/**
 * Hand-placed event names. The two chokepoint events (`command invoked`,
 * `cp tool used`) flow through `trackCountedUse` and `app opened` / `app error`
 * through `track`, but these constants cover the Phase-4 domain events call
 * sites reference by name.
 */
export const ANALYTICS_EVENTS = {
  appOpened: 'app opened',
  appError: 'app error',
  analyticsPreferenceChanged: 'analytics preference changed',
  /**
   * A command's first use in a counting window (`countedUses.ts`), with
   * `counting: 'first_in_window'`; `command uses counted` is its bucketed count
   * when the window closes. Builds from before 2026-11-25 sent one per press,
   * with no `counting`, and PostHog drops those at ingestion.
   */
  commandInvoked: 'command invoked',
  commandUsesCounted: 'command uses counted',
  /**
   * A context menu was raised on a canvas.
   *
   * The *open* is the event, not the item picked: an item that is one of the
   * app's commands already lands on `command invoked` at the `handleMenuAction`
   * chokepoint, and firing a second event for the same press would double-count
   * every verb these menus share with the menu bar. What the chokepoint cannot
   * say is that the menu was opened at all — including the opens that closed
   * again with nothing chosen, which is exactly the signal for whether the
   * menus offer the right verbs.
   *
   * Carries `surface`, `target_kind`, `has_selection`, `source` (pointer /
   * keyboard / touch), and a bucketed `item_count`.
   */
  contextMenuOpened: 'context menu opened',
  /** As `command invoked`, for the CP editor's operations: first use per window, then `cp tool uses counted`. */
  cpToolUsed: 'cp tool used',
  cpToolUsesCounted: 'cp tool uses counted',
  workspaceViewed: 'workspace viewed',
  /**
   * A section of the Settings dialog was on show: the one it opened on, then
   * each one picked. `section` is the section's id. Fired from the dialog, so
   * every way in counts — the toolbar's gear calls the store directly and never
   * reaches the `command invoked` chokepoint. Who saw Settings ▸ Paper is the
   * denominator the paper style's events are read against.
   */
  settingsSectionViewed: 'settings section viewed',
  /**
   * References workspace (`implementation-plans/reference-finder-integration.md`).
   * `reference target picked` is the pick itself — a vertex or a crease in the
   * References view; `reference query completed` is ReferenceFinder's answer
   * to it, with the outcome and a bucketed duration; `folding steps opened` is
   * a step list actually being shown for a target. All carry `target_kind`
   * (`vertex` / `crease`; Phase 5 adds `whole_cp`). Nothing about *which*
   * vertex or crease — a coordinate is the user's geometry.
   */
  referenceTargetPicked: 'reference target picked',
  referenceQueryCompleted: 'reference query completed',
  foldingStepsOpened: 'folding steps opened',
  /**
   * A whole-pattern breakdown run, however it ended: `completed` when the
   * planner produced a sequence, `cancelled` when a Stop landed, `refused`
   * when it could not (a non-rectangular sheet, the point cap, or a run
   * ceiling — which the sequence no longer sets, so that one is a driver's).
   *
   * Carries only enums and bucketed counts: `target_kind`, `lines_bucket`,
   * `aux_bucket`, `visible_aux_bucket`, `turn_overs_bucket`,
   * `mixed_steps_bucket`, `duration_bucket`, `exactness_class`, `grid_kind`
   * (`box` / `hex` / `none` — whether the plan opened with a precrease grid),
   * `grid_lines_bucket`, `grid_steps_bucket`, `grid_unwanted_bucket` (crease
   * the grid put where the pattern has none, in tenths of a sheet-length),
   * `reach_bucket` (crease the steps made past the pattern's own to end at
   * references, likewise), `dangling_folds` (`allowed` / `disallowed` — the
   * "Allow dangling folds" setting the plan was made under),
   * `symmetric_steps` (`merged` / `separate` — the "Merge symmetric steps"
   * setting, likewise), `cards_with_ways_bucket` (how many cards offer
   * another way to fold them) and, on a refusal, `refusal_reason`.
   * Never a fold
   * count, a line, a coordinate or anything else derived from the user's
   * geometry — the shape of a design is the design.
   */
  foldingStepsCompleted: 'folding steps completed',
  foldingStepsCancelled: 'folding steps cancelled',
  foldingStepsRefused: 'folding steps refused',
  /**
   * The References workspace looked in the plan cache — the plans saved with
   * a project, and the sheets planned this session — for the sheet it is about
   * to show, and found an entry for it. `outcome` is `hit` when the entry was
   * the plan wanted and was shown without planning, or which part of its key
   * said no: `planner_changed` (a release since), `settings_changed`, or
   * `sheet_changed` (the sheet's creases, or their numbering, moved). Whether
   * the cache earns its bytes in the file, and why it misses. Nothing about the
   * plan or the sheet.
   */
  referencesPlanRestored: 'references plan restored',
  /**
   * A CP-wide analysis finished. `unreachable_bucket` is how many of the
   * pattern's distinct lines the closure could not reach and ReferenceFinder
   * was asked about — the number that says whether the closure-first ordering
   * is doing the work the plan claims it does.
   */
  referenceBatchCompleted: 'reference batch completed',
  /**
   * A pattern's detail — the steps and the canvas — was opened from the
   * References list on a phone.
   *
   * Phone-only, because that is the one layout that shows the list and the
   * detail one at a time; everywhere else the detail is always on screen and
   * there is nothing to open. So every one of these is a phone session that got
   * past the list to the folds, which is the question putting the list first
   * raises. `source` is which press did it: a pattern's card, or a finding in
   * the notes under the cards.
   */
  referencesPatternOpened: 'references pattern opened',
  /**
   * The reader switched the References workspace between its two jobs —
   * finding one reference, or reading the precreasing sequence. `mode` is the
   * one switched *to* (`find` / `sequence`) and `source` what did it: the tab,
   * or the lead's line under the tabs that names the other job. The workspace
   * lands in Find and plans only when asked, so this is how often the sequence
   * is asked for at all, and whether the tab or the line is how it is found.
   */
  referencesModeChanged: 'references mode changed',
  /**
   * A tap on the sheet in Sequence mode moved the strip to the step that
   * made what was tapped. `target_kind` is `crease` or `vertex`; nothing
   * about which one, which would be the user's geometry.
   */
  referencesStepJumped: 'references step jumped',
  /**
   * A step's fold was set moving in the References workspace. `trigger` is
   * `user` (the button, Space or the menu row) or `auto` (the setting);
   * `direction` is `fold` or `unfold`; `step_kind` is `cp`, `aux`, `press`,
   * `turn_over` or `reference` (a ReferenceFinder step in the Find tab),
   * `tab` is `find` or `sequence`, and `way` — only on a card that offers
   * other ways to fold it — is `recommended` or `alternative`, so a way the
   * reader chose and then watched is told from one only glanced at. A pause is
   * not counted. Nothing about the fold itself.
   */
  referencesFoldPlayed: 'references fold played',
  /**
   * The reader looked at the other ways to fold a card of the sequence and
   * moved on: once per visit to a card on which they changed the way, sent as
   * they leave it, and never again for the same card of the same plan unless
   * they settle on a different way. `settled` is `recommended` (they looked
   * and kept the planner's pick) or `alternative`; `from_kind` is the pick's
   * kind of fold and `to_kind` the settled way's — the planner's codes, axiom
   * and the kinds of reference it lines up (`O2:cp`, a corner onto a mark);
   * `decided_by` is the criterion of the planner's ranking the pick won on
   * against the settled way (`none` when they kept the pick); `ways` and
   * `viewed` how many were offered and looked at; `step_kind` `cp`, `aux`
   * or `press`; `twin` whether it was a card of two mirrored folds. Which
   * picks readers overrule, and on which rule, is how the ranking gets
   * adjusted. Metadata about how the app folds one step — never a line, a
   * reference, a coordinate or a step number.
   */
  referencesWaysExplored: 'references ways explored',
  /** The "Auto-play folds" preference was switched; `enabled` is `on` / `off`. */
  referencesFoldAutoplayChanged: 'references fold autoplay changed',
  /**
   * The References "Show auxiliary creases" option was set; `shown` is `on` /
   * `off`, or `style` when it was reset to follow the paper style.
   */
  referencesAuxCreasesChanged: 'references aux creases changed',
  /**
   * The modal that warns that a precreasing sequence contains approximated
   * folds was shown — once per plan whose steps are not all exact, or that
   * stopped rather than approximate more lines than a sequence can carry.
   * Carries `reason` (`inexact` / `too_many`), `inexact_steps_bucket` (how
   * many steps are approximate or sighted from an approximation) and
   * `exactness_class`, so how often readers are warned, of what, and on
   * which class of pattern, is measurable. Nothing about the folds.
   */
  referencesApproximationWarningShown: 'references approximation warning shown',
  creasePatternBuilt: 'crease pattern built',
  optimizerRun: 'optimizer run',
  projectOpened: 'project opened',
  projectSaved: 'project saved',
  fileExported: 'file exported',
  foldabilityChecked: 'foldability checked',
  foldabilityFixApplied: 'foldability fix applied',
  foldAnglesSolved: 'fold angles solved',
  designMethodChosen: 'design method chosen',
  designTabOpened: 'design tab opened',
  designTabClosed: 'design tab closed',
  designTabRenamed: 'design tab renamed',
  designTabReordered: 'design tab reordered',
  designTabActivated: 'design tab activated',
  bpDesignAction: 'bp design action',
  bpOptimizerRun: 'bp optimizer run',
  bpPatternNotFound: 'bp pattern not found',
  bpFlapResized: 'bp flap resized',
  /**
   * A mirror pairing was made or broken by hand.
   *
   * Hand-placed because the three verbs — Pair with mirror, Pair all mirrored,
   * Unpair from mirror — are toolbar and context-menu rows that call the store
   * directly, so the `command invoked` chokepoint never sees them. Shared by
   * the box-pleat and ExplOri trees, which have the same verbs over the same
   * pairing model; `design_kind` says which. `pair_count_bucket` is bucketed
   * and everything else is an enum: no ids, no positions.
   */
  symmetryPairChanged: 'symmetry pair changed',
  /**
   * A check-suppression region was placed.
   *
   * Hand-placed because the `cp tool used` chokepoint cannot see it: that fires
   * inside `executeOristudioCpCommand`, and this tool commits web-side and never
   * reaches the kernel. `source` is the point — a region drawn by hand and one
   * created by a detection import are the same object doing two different jobs,
   * and only the first says anyone found the tool.
   */
  cpSuppressionRegionCreated: 'cp suppression region created',
  /**
   * An exact solve finished, however it finished.
   *
   * Distinct from the `command invoked` the chokepoint already captures for
   * `cp.exactSolve`: that counts intent, this counts outcome, and the gap
   * between the two is the feature's success rate. Carries the structured
   * properties the chokepoint cannot express — verdict, stage, reason, and
   * bucketed wall time.
   */
  cpExactSolveCompleted: 'cp exact solve completed',
  /**
   * The Accept / Try again gate was answered.
   *
   * The second half of the funnel. A solve that lands and is reverted is not a
   * success, and nothing before this event can tell the two apart.
   */
  cpExactSolveResolved: 'cp exact solve resolved',
  /**
   * The Image→CP funnel, in order. `command invoked` (`file.detectCpImage`)
   * opens the dialog; then an image is loaded, its rights are confirmed,
   * Detect is pressed, detection completes, and the pattern is imported. A
   * close at any point before the import is a `cp detect dismissed` with the
   * stage it happened at, so the drop-off between any two steps is a count,
   * not an inference.
   */
  cpDetectImageLoaded: 'cp detect image loaded',
  /**
   * The canvas entry to the same funnel. Every reference image added to the
   * Edit canvas is scored by the likelihood gate (`scored`, the denominator);
   * the ones that clear the threshold show the pill (`suggested`); the pill is
   * either taken (`accepted`, which then produces a `cp detect image loaded`
   * with `source: 'canvas-suggestion'`) or closed (`dismissed`). `scored`
   * carries a bucketed score and verdict only — the field false-positive rate
   * is read off the acceptance rate per bucket, never off the image.
   */
  cpDetectImageScored: 'cp detect image scored',
  cpDetectSuggested: 'cp detect suggested',
  cpDetectSuggestionAccepted: 'cp detect suggestion accepted',
  cpDetectSuggestionDismissed: 'cp detect suggestion dismissed',
  /**
   * The rights gate between an image loading and Detect was answered:
   * `accepted` is Continue, and `false` is Back. A close at the gate is a
   * `cp detect dismissed` at stage `confirm` instead, the same split the
   * dialog makes everywhere between abandoning and declining. No "shown"
   * event: every `cp detect image loaded` shows it.
   */
  cpDetectRightsAnswered: 'cp detect rights answered',
  cpDetectStarted: 'cp detect started',
  cpDetectCompleted: 'cp detect completed',
  cpDetectImported: 'cp detect imported',
  cpDetectDismissed: 'cp detect dismissed',
  /**
   * A run the user stopped, on any of the three surfaces that start one.
   *
   * Deliberately **not** a sixth `verdict` on `cp exact solve completed`: that
   * event counts the four endings the solver reaches, and a stopped run reached
   * none of them — folding it in would put "the user pressed Stop" inside the
   * feature's failure rate. Carries `kind` (which surface), `stage` (how far it
   * got) and a bucketed wall time, which together answer the question the
   * mechanism was chosen for: are people stopping the long hard-bucket solves,
   * or the short ones.
   */
  cpDetectCancelled: 'cp detect cancelled',
  /** A detector model's bytes arrived and verified — the first run's, or an offered update's. */
  cpDetectModelDownloaded: 'cp detect model downloaded',
  /**
   * A download that was asked for by hand — Settings ▸ Models, or the dialog's
   * update offer — did not verify. A first run's download failing is a
   * `cp detect completed` with `succeeded: false` and the same code as its
   * reason, since that is the funnel step it broke.
   */
  cpDetectModelDownloadFailed: 'cp detect model download failed',
  foldSimulationRun: 'fold simulation run',
  foldedFormExported: 'folded form exported',
  foldWarningShown: 'fold warning shown',
  foldWarningAccepted: 'fold warning accepted',
  foldAttempted: 'fold attempted',
  foldCompleted: 'fold completed',
  foldSolutionCycled: 'fold solution cycled',
  /**
   * A host's saved layer constraints did not all hold after an edit (layer
   * order plan, spec §10): a Diagram step's Refresh found some of them gone,
   * split or clashing, ran out of time checking them, or its creases now
   * fold in 3D. Whether constraints survive the edits made after them.
   */
  layerConstraintsNeedAttention: 'layer constraints need attention',
  /**
   * A record a reload detached, because an older build folded its Edit
   * figure again, let go with Dismiss rather than taken up by Review…'s
   * Apply. Whether people keep the constraints an older build dropped.
   */
  layerConstraintsDismissed: 'layer constraints dismissed',
  foldedFigureStyled: 'folded figure styled',
  /**
   * A field of the app-wide paper style was edited. `source` is where:
   * Settings ▸ Paper, the Simulate options pane's Paper and Creases rows, or the
   * Simulate viewport's lighting verb. `field` is the field's path. Once per
   * adjustment: a colour drag counts when it starts, never per pointer move, and
   * never with the value. The question is which fields earn their rows, and from
   * where. (Until 2026-12 it carried a `slot`: exports have a style of their own
   * by being pointed at one, not by being edited apart.)
   */
  paperStyleChanged: 'paper style changed',
  /**
   * A part of the style was opened to change it in Settings ▸ Paper: a side of
   * the paper, a kind of line, or the light, as `part`, `from` its row or a
   * press on it in a picture. Whether people find that the pictures can be
   * pressed.
   */
  paperStylePartOpened: 'paper style part opened',
  /**
   * A whole preset was applied to a slot. `preset` is a built-in's id or
   * `custom` for a saved or imported one — never its name. Whether the
   * built-ins cover what people want is what a high `custom` share answers.
   */
  paperPresetApplied: 'paper preset applied',
  /**
   * A preset was written to a `.json` file from Settings ▸ Paper. `source` is
   * `button` for Export… beside the style's name, or `card` for the menu on a
   * style's card. `preset` is a built-in's id or `custom` — never the name. The
   * file service's `file exported` fires for the same save.
   */
  paperPresetExported: 'paper preset exported',
  /**
   * A preset of the user's own was made — `how`: from New style, from
   * Duplicate, or by editing a built-in, which copies it. Never its name. With
   * `paper preset applied { preset: custom }` it says whether the presets
   * people make get used again.
   */
  paperPresetSaved: 'paper preset saved',
  /**
   * A preset file was read in Settings ▸ Paper: `succeeded`, or not, with the
   * parser's own `reason` (`invalid-json` / `not-a-preset`). A dismissed file
   * picker counts nothing. A read preset joins the list and is put on screen.
   */
  paperPresetImported: 'paper preset imported',
  /**
   * Exported pictures were given a style of their own (`linked: false`), or put
   * back on the one on screen (`linked: true`). Whether anyone wants exports to
   * look different from the screen at all.
   */
  paperExportLinkChanged: 'paper export link changed',
  /**
   * A document object had a paper-style field pinned, or the pin cleared
   * (`reset: true`), from its Properties sheet or the folded Style menu.
   * `surface` says which kind of object, `field` which row. Per-object pins
   * are the case D1 in the plan was designed around; this is how often it
   * happens at all.
   */
  paperStyleOverridden: 'paper style overridden',
  /**
   * A paper surface's view went out through the shared painter as an SVG or
   * PNG. `surface` says which, `format` which file, `hidden_faces` whether the
   * buried faces were kept — the default, and the setting D4 exists for;
   * `letters` and `highlights`, for References alone, whether the step's
   * letters and reference lines were on the page. The file service's
   * `file exported` fires too; this one carries what that chokepoint cannot
   * see.
   */
  paperExported: 'paper exported',
  /**
   * The export dialog opened on a paper surface's picture — the first step of
   * the funnel whose last is `paper exported`. Its triggers are toolbar and
   * context-menu verbs the menu chokepoint does not see.
   */
  paperExportOpened: 'paper export opened',
  /**
   * New style… picked at the end of a document's paper-style list (`surface`),
   * which opens Settings ▸ Paper: `settings section viewed` counts the dialog,
   * not where it was opened from.
   */
  paperStyleSettingsOpened: 'paper style settings opened',
  /**
   * The reader closed the export dialog without writing a file — the funnel's
   * other ending, so every dialog the reader ends is one `paper exported` or
   * one of these. `last_save` is how the last press of Export went: `none`,
   * `cancelled` (the save dialog was dismissed), `failed`, or `stopped` (closed
   * while a ZIP's pages were still painting). Changed their mind, against
   * something in the way. Fold's is a tab of its export window: only when it is
   * the one on show as that closes.
   */
  paperExportDismissed: 'paper export dismissed',
  /**
   * A save from the export dialog threw. The dialog shows the message and stays
   * open; this counts it, by `surface`, `format` and `scope`, and the error
   * itself goes to Sentry. Never the message.
   */
  paperExportFailed: 'paper export failed',
  foldedFigureOrbited: 'folded figure orbited',
  foldedFigureZoomed: 'folded figure zoomed',
  // Whether anyone reaches for a model up at all is the question this answers —
  // the orbit was a turntable about the paper's normal for every figure before
  // it, so a low count means standing models are rarer than assumed rather than
  // that the verb is hard to find.
  modelUprightSet: 'model upright set',
  /**
   * A view cube face was pressed. `face` is one of the six names, which is a
   * fixed enum and says nothing about the design — where the camera *was* is a
   * measured value about someone's model and stays out, as it does for
   * {@link ANALYTICS_EVENTS.modelUprightSet}.
   *
   * The question is which faces anyone actually uses: if it is only Top, the
   * cube is doing the job a "view from above" button would do more cheaply.
   */
  simulatorViewCubeSnapped: 'simulator view cube snapped',
  /**
   * A quarter turn about the line of sight, from the view cube's arrows.
   * `direction` is `cw` or `ccw` and says nothing about the design.
   *
   * Only the arrows are counted, not the Shift-drag beside them — an orbit drag
   * is not counted either, and a per-frame event would be noise. The question is
   * whether anyone finds the control at all.
   */
  simulatorViewRolled: 'simulator view rolled',
  /**
   * A pattern's detail — the simulator — was opened from the Simulate list on
   * a phone. {@link ANALYTICS_EVENTS.referencesPatternOpened}'s twin, and
   * phone-only for the same reason: that is the one layout that shows the list
   * and the simulator one at a time, and only a document with more than one
   * pattern has a list at all. No `source`: a card is the only press that opens
   * it.
   */
  simulatorPatternOpened: 'simulator pattern opened',
  /**
   * The simulator's tool changed. `tool` is the catalogue's id and `source`
   * where it was picked; a press on the tool already in hand changes nothing
   * and sends nothing. Escape is a source of its own, because it is how people
   * leave Pin, and how often they do says whether they want to.
   *
   * This and the nine tool events after it carry `surface`, the host the tools
   * ran in (`SimulatorToolSurface`): the Simulate workspace, or a Diagram
   * step's Pose. Events from before it existed have none, and were Simulate's.
   */
  simulatorToolSelected: 'simulator tool selected',
  /**
   * The phone layout's simulator tool sheet was opened: whether people find the
   * Tools pill that stands in for the rail. Kept apart from Edit's
   * `cp tool picker opened`, which dashboards compare across releases.
   */
  simulatorToolPickerOpened: 'simulator tool picker opened',
  /**
   * A Pin gesture finished: once per box or click, never per pointer move.
   * `gesture`, `mode` and `depth` are enums; `outcome` says whether it found
   * nothing, changed the set, or found only what was pinned; the set's size
   * after travels as a bucket. `depth` is how the "through all layers" option
   * gets used. Face ids, coordinates and exact counts are never sent.
   */
  simulatorPinsEdited: 'simulator pins edited',
  /**
   * An explicit Clear emptied a non-empty pin set, with the size before as a
   * bucket. A gesture that empties the set is `simulator pins edited` instead,
   * so nothing is counted twice.
   */
  simulatorPinsCleared: 'simulator pins cleared',
  /**
   * A simulator tool's option changed. Generic over tool and option, so a later
   * tool's options need no event of their own; values are `on` and `off`.
   */
  simulatorToolOptionChanged: 'simulator tool option changed',
  /**
   * The fold target first moved after a pin edit — once per pin set. This is
   * the feature's value question: do people fold and unfold around their pins,
   * or pin and stop?
   */
  simulatorPinnedFoldMoved: 'simulator pinned fold moved',
  /**
   * The solver's blow-up guard acted: `reset` put a non-finite model back to
   * flat, `arrest` drained runaway velocity. At most once per load per action,
   * with whether anything was pinned — pins over-constrain the paper, and this
   * says whether that matters in practice. These were repaired silently before.
   */
  simulatorSolverRecovered: 'simulator solver recovered',
  /**
   * A pull ended: once per drag, never per move. `outcome` is whether the pose
   * was kept or the drag abandoned (Escape, a second finger, a tool switch);
   * `input` whether a finger made it; with the pin count and how many creases it
   * turned as buckets. This is the Pull tool's value question: do people pull
   * models open, and keep what they pull?
   */
  simulatorModelPulled: 'simulator model pulled',
  /**
   * A press with the Pull tool did not grip: off the paper, on a pinned face, or
   * with nothing pinned to pull against. `no-pins` is how often people try Pull
   * before Pin, which says whether refusing it was right.
   */
  simulatorPullRefused: 'simulator pull refused',
  /**
   * The user switched what the open crease pattern's aux lines are in its
   * simulations. `aux_lines` is the new reading — `facets`, built into the
   * paper as flat creases it can bend at, or `drawn`, drawn on it and left out
   * of the simulation — and `file_says` what the file it came from implied,
   * which tells overriding a file apart from restating it.
   */
  simulatorAuxLinesChanged: 'simulator aux lines changed',
  /**
   * A pose ended, and what ended it: the fold control or a restart taking the
   * paper back, or Spring back asked for from the window, the menu or a key.
   * Whether people keep poses, or throw them away and how.
   */
  simulatorPoseReleased: 'simulator pose released',
  foldedFigureRehydrated: 'folded figure rehydrated',
  /**
   * A share link was published. Its card's folded figure: the style it was
   * drawn in, whose layer order, and how its layers were spread
   * (`folded_figure_spread`, with `spread_render` when spread).
   */
  creasePatternShared: 'crease pattern shared',
  /**
   * A crease pattern was saved as an SVG or PNG image from its export dialog.
   * `folded_figure` is the style the folded figure beside it was drawn in —
   * the export slot or a preset by kind — or `none` without one: whether the
   * figure is used, and whether its picker earns its place.
   * `folded_figure_spread` is how its layers were spread, and `spread_render`
   * whether that spread was written as vector or as a bitmap. The menu
   * chokepoint sees only the command, not what the dialog made of it.
   */
  creasePatternExported: 'crease pattern exported',
  shareLinkCopied: 'share link copied',
  shareLinkOpened: 'share link opened',
  /**
   * A step was added to the diagram. `source` is what its picture came from,
   * `via` the control that added it: which ways into the Diagram are used.
   */
  diagramStepAdded: 'diagram step added',
  /**
   * A turn added between steps (D22) — a turn-over or a rotation, unnumbered —
   * `via` where: whether turns are made by hand or come from References.
   */
  diagramTurnAdded: 'diagram turn added',
  /**
   * A rotation's Amount set to Custom, an angle of its own rather than 1/8,
   * 1/4 or 1/2 of a turn — on a turn or a rotate mark: whether the presets
   * are enough. Never the angle.
   */
  diagramRotationCustomized: 'diagram rotation customized',
  /**
   * The Fold workspace's canvas tools (plan D18). `fold step added` is a step
   * committed from the canvas — a fold, a precrease, an unfold or refold, a
   * turn, a crimp or a tuck — with how much it took (`layer_scope`) and how its line was located
   * (`via`), and a rotation how far it turned (`amount`, a preset or `other`); never the axiom (per-step axiom codes would add up to the axiom
   * histogram this document forbids). `fold refused` is a refusal shown to the
   * folder, by the engine's stable `code`, once per fold asked for, and once
   * per Import CP the dialog refused (an `import_*` code or the dialog's own,
   * with `face_count_bucket` when it was over the face cap, and
   * `stack_depth_bucket` when it stacked too deep); `fold
   * choice offered` is the engine handing back more than one answer the folder
   * then chooses between — an axiom's roots, or the stacks a depth pick can
   * take — with how many, bucketed.
   */
  foldStepAdded: 'fold step added',
  /** Explicit dependency refresh of a saved history return; no document content. */
  foldUnfoldRebuilt: 'fold unfold rebuilt',
  /** A saved Repeat updated from its source steps, as `fold unfold rebuilt` is an Unfold's: an update, not a step added. */
  foldRepeatRebuilt: 'fold repeat rebuilt',
  /** A refusal shown to the folder, by the engine's stable `code`; a Repeat's also says `op_kind: repeat`. */
  foldRefused: 'fold refused',
  /**
   * A refused line's last click made again on another target, the clicks
   * before it kept: the tool in hand, and the refusal's `code` as `fold
   * refused` sent it. Whether folders try past a refusal rather than start over.
   */
  foldLineRetried: 'fold line retried',
  /** More than one answer for the folder to choose between: `choice_kind`, and how many, bucketed. */
  foldChoiceOffered: 'fold choice offered',
  /** A layer-order review ended: accepted or cancelled, from a tool or Import CP's chooser, with how many orders, bucketed. */
  foldOrderResolved: 'fold order resolved',
  /** A press of Find more orders ended: finished, out of time or stopped, whether it found more, and the orders after it, bucketed. */
  foldOrdersSearched: 'fold orders searched',
  /**
   * An insert that refolded the later steps ended (`implementation-plans/fold-insert-step.md`):
   * written or cancelled; what it asked first and, failed, why; the kind of step it put in; the
   * worst its refold found, where a cancel came, how many steps it folded again and, where
   * Insert anyway deleted steps, how many, bucketed. Whether folders keep an insert once they
   * see what it changes, and what they do with one that fails.
   */
  foldInsertEnded: 'fold insert ended',
  /** The Divide line marked a segment: how it divided it, never where or into how many parts. */
  foldMarkAdded: 'fold mark added',
  /** The Paper pane's sheet changed: which setting, and the sheet's shape and starting side after it. */
  foldSheetChanged: 'fold sheet changed',
  /**
   * The Paper pane's Style picked another paper style for the sequence:
   * `style` as the Diagram's Page pane names its choice — a built-in by id,
   * the Settings export style, or `custom` for a saved preset, never its name.
   */
  foldPaperStyleChanged: 'fold paper style changed',
  /**
   * A Fold step's layer spread changed (Wave 5): turned on or off, its kind,
   * or one of its values — from the Step pane's Spread section or the
   * canvas bar's toggle (`via`). A change that leaves the layers spread also
   * says how, in the Diagram's spread properties (kind, the amount bucketed,
   * the direction or the layer held still, skew and axis bucketed); never a
   * value itself. A slider's drag is one event, at its end.
   */
  foldSpreadChanged: 'fold spread changed',
  spatialSpreadChanged: 'spatial spread changed',
  foldFreeLineSnapChanged: 'fold free line snapping changed',
  /**
   * The folded pane turned 3D: once each time it goes from flat to 3D,
   * fired from the 3D view as it mounts (`useFold3dViewShownEvent`), once the
   * worker has said whether it can draw. `drawer`: `gpu` (the worker) or
   * `cpu` (the pane's own canvas, where the worker cannot). Whether 3D
   * states are reached at all, and how often the slow path draws them.
   */
  fold3dViewShown: 'fold 3d view shown',
  /**
   * A 3D state on the folded pane was turned by dragging: once per drag that
   * turned it, on release, as `folded figure orbited` is Edit's. No
   * properties: an angle is a measured value about someone's model.
   */
  foldViewOrbited: 'fold view orbited',
  /**
   * A 3D turn was applied with the Rotate tool on a 3D state: once per step
   * it added, beside `fold step added`'s `rotate_3d`. `input`: what made it
   * (`rings`, `fields`, `set_upright`, or `mixed`); `axes`: which of its
   * angles it turned (`front_back`, `left_right`, `spin`, or `several`).
   * Never the angles: an orientation is a measured value about a design.
   */
  foldModelTurned: 'fold model turned',
  /**
   * The Fold engine crashed and the session restarted it, or gave up: how
   * often, why, and whether the steps came back (`trackFoldEngine.ts`).
   */
  foldEngineCrashed: 'fold engine crashed',
  /**
   * One file of an upload into the Diagram, and what became of it: whether
   * people's own drawings survive the sanitizer, and how big they are.
   */
  diagramPictureUploaded: 'diagram picture uploaded',
  /** A step opened in detail, by Enter or a double-click: whether the detail is used. */
  diagramStepOpened: 'diagram step opened',
  /** A step's instruction written, once a sitting at a field: whether writing on the cards is found and used. */
  diagramInstructionEdited: 'diagram instruction edited',
  /** A step's number in a text linked to its step, or let go: whether links are used, and by which way in. */
  diagramStepLinkChanged: 'diagram step link changed',
  /** An uploaded picture turned or flipped from the step detail or the Step pane. */
  diagramPicturePosed: 'diagram picture posed',
  /** A step's fresh flat pose carried from the step before it, or why not: whether the carry lands. */
  diagramPoseCarried: 'diagram pose carried',
  /**
   * Copy view from's Apply gave a step, or the steps selected, another step's
   * view, and its layer spread: whether matching steps' views gets used.
   */
  diagramViewCopied: 'diagram view copied',
  /** Pose's play button over a Simulated step saved before it settled: the solver let go on from there. */
  diagramSimulationResumed: 'diagram simulation resumed',
  /** Pose showed a Simulated step's picture because this build cannot put its saved shape back. */
  diagramOutdatedShapeShown: 'diagram outdated shape shown',
  /** Fold Again on such a step: folded from flat, its next save replacing the picture. */
  diagramSimulationFoldedAgain: 'diagram simulation folded again',
  /** An annotation drawn on a step's picture, by the tool that drew it. */
  diagramAnnotationAdded: 'diagram annotation added',
  /** A mark put behind a flap for the first time (15e): which ends, how deep. */
  diagramAnnotationBehind: 'diagram annotation behind',
  /** A mark flipped horizontally or vertically from the Layers pane: its kind, which way. */
  diagramAnnotationFlipped: 'diagram annotation flipped',
  /**
   * Several marks selected in Annotate, from one or none — in the list, on
   * the canvas, by a box or Select All — and how many: whether it is found,
   * and which way.
   */
  diagramMarksSelected: 'diagram marks selected',
  /**
   * A verb done to several selected marks at once — moved, flipped, restyled,
   * copied, cut, deleted — how many, and where: what selecting several is
   * for. One mark's verbs have events of their own.
   */
  diagramMarksActedOn: 'diagram marks acted on',
  /** A solid line's or a label's colour changed in the Layers pane (17a, 17b): its kind, the colour by name. Once per pick. */
  diagramAnnotationRecolored: 'diagram annotation recolored',
  /** A label's Bold, Halo or Size changed in the Layers pane (17b): which, and to what. */
  diagramTextStyled: 'diagram text styled',
  /** One of a mark's own options changed in the Layers pane (Revision 3): the mark's kind, which option, and to what. */
  diagramMarkStyled: 'diagram mark styled',
  /**
   * A mark a References card brought (17d) edited for the first time, or
   * taken away: its kind, and which. Whether people edit what they pull.
   */
  diagramImportedMarkEdited: 'diagram imported mark edited',
  /**
   * An old References step's card's marks lifted into annotations by Make
   * Marks Editable (17e): where it was pressed, and how many the step holds
   * now (bucketed). Whether steps made before marks were lifted are converted.
   */
  diagramReferencesMarksLifted: 'diagram references marks lifted',
  /** A frame placed on an enlarged step by a capture (Revision 2): how, through what, by which anchor. One per step placed. */
  diagramStepEnlarged: 'diagram step enlarged',
  /** An enlarge area or an enlarged step's frame changed: moved, its Shape, Size, Edge or Anchor, or an area deleted. */
  diagramEnlargementChanged: 'diagram enlargement changed',
  /** Annotate's Snap switch flipped in the Step pane. */
  diagramAnnotateSnapChanged: 'diagram annotate snap changed',
  /** A circular tool creation preference changed in the tool hint. */
  diagramCircleDrawingModeChanged: 'diagram circle drawing mode changed',
  /**
   * The Line tool's Locate line changed in its tool window: a free line, or
   * an axiom's line (Axiom 2, 3 or 4). Whether the axiom modes are found; the
   * lines drawn in them are counted by `diagram annotation added`'s
   * `line_mode`.
   */
  diagramLineModeChanged: 'diagram line mode changed',
  /**
   * An arrow shaped by hand for the first time (Edit Path): a fold arrow's arc
   * made a path, or a white arrow bent from the straight one it was laid as —
   * not each edit after. A fold-and-unfold arrow's says which half.
   */
  diagramArrowShaped: 'diagram arrow shaped',
  /** A step's picture taken away (Remove picture). */
  diagramPictureRemoved: 'diagram picture removed',
  /**
   * A step's picture written to a file (Export picture…): the first half of the
   * export, edit and replace round trip D7 is built for.
   */
  diagramPictureExported: 'diagram picture exported',
  /**
   * A step's picture captured from the crease pattern (D18): how it shows the
   * pattern, what became of it, and which flow asked — whether linking is used,
   * and how often folds fail or are stopped.
   */
  diagramPictureCaptured: 'diagram picture captured',
  diagramStepShownAs: 'diagram step shown as',
  /** A step's Open in Edit or Open in References: whether the way back to a step's source is used. */
  diagramSourceOpened: 'diagram source opened',
  /** The Diagram switched between its steps and its pages: whether the pages are looked at. */
  diagramViewSwitched: 'diagram view switched',
  /**
   * A verb done to several selected steps at once — Delete, Duplicate,
   * Refresh, Reset Layout, Add or Remove Fold Lines — how many, and where it
   * was pressed: whether selecting several steps is found, and what it is for.
   */
  diagramStepsActedOn: 'diagram steps acted on',
  /**
   * Lines drawn for the folds between two steps as a step was drawn, linked
   * or imported, as steps were switched on, or as the author said yes to them:
   * which way, and how many. Whether steps come with their fold lines.
   */
  diagramFoldLinesDrawn: 'diagram fold lines drawn',
  /**
   * Fold lines switched on or off, and where: one step's, the whole diagram's,
   * or the setting's. Whether what is drawn is wanted.
   */
  diagramFoldLinesSwitched: 'diagram fold lines switched',
  /** The question whether to draw fold lines at all, and the answer. Asked once: until it is answered, once each time the app is opened. */
  diagramFoldLinesAsked: 'diagram fold lines asked',
  /** Fold lines the app drew changed or deleted by the author, once per edit, and how many: how often the rule is wrong. */
  diagramFoldLinesEdited: 'diagram fold lines edited',
  /**
   * Steps moved in the order — dragged, nudged by the keys, given a Position,
   * or moved from a menu — how many, and whether a split selection was
   * gathered into one block.
   */
  diagramStepsReordered: 'diagram steps reordered',
  /**
   * The empty Diagram's example crane pressed, and what became of it: whether
   * a finished diagram to look at is wanted, and how often it fails to arrive.
   */
  diagramExampleOpened: 'diagram example opened',
  /** A link to the diagramming video walkthrough followed. */
  diagramTutorialOpened: 'diagram tutorial opened',
  /** A page setting changed in the Page pane: which ones are used, never their values. */
  diagramPageSetupChanged: 'diagram page setup changed',
  /**
   * The diagram written out from its export dialog (D18): a PDF of its pages
   * or a ZIP of its steps, how, and how big. Whether diagrams leave the app,
   * and in which form.
   */
  diagramExported: 'diagram exported',
  /**
   * A step's frame, number, picture or text moved by hand on the Pages view,
   * its picture's size set, or its caption's width set — by a width grip or
   * the pane, or in lines by its bottom grip — and committed, by a drag, the
   * arrow keys or the Step pane: whether hand placement is used, how, and on
   * which layout.
   */
  diagramStepPlaced: 'diagram step placed',
  /**
   * A hand placement taken back — a part, a caption's width, a step, a page
   * or the diagram — or a commit that left the part where the layout puts it:
   * how often the automatic placement is returned to, and from where.
   */
  diagramPlacementReset: 'diagram placement reset',
  /**
   * An edit that put steps in other cells, and so sent frames moved by hand
   * back to automatic placement: how often the reflow notice is seen.
   */
  diagramPlacementsReflowed: 'diagram placements reflowed',
  /**
   * A flow page, or every one, packed afresh on request (Re-pack Page, Re-pack
   * All Pages): how often a held arrangement is let go, and from where.
   */
  diagramPagesRepacked: 'diagram pages repacked',
  /**
   * The References browser opened in the Diagram (D20), and for where: what
   * `diagram steps pulled from references` is read against.
   */
  diagramReferencesBrowserOpened: 'diagram references browser opened',
  /**
   * A row chosen in the Diagram's Import menu, on the empty Diagram or an
   * empty step's card: which way in, and where the menu was. Whether the
   * menu is how people bring steps in, and which way.
   */
  diagramImportWayChosen: 'diagram import way chosen',
  /**
   * Cards pulled into the diagram from the References browser (D20): from a
   * planned pattern's sequence or the Find answer, how many, and where they
   * went. Whether the Diagram is where precreasing steps are chosen, and
   * whether filling and replacing are found. Never a card, a line or a sentence.
   */
  diagramStepsPulledFromReferences: 'diagram steps pulled from references',
  exploriSearch: 'explori search',
  exploriSearchFailed: 'explori search failed',
  exploriResultOpened: 'explori result opened',
  exploriSentToEdit: 'explori sent to edit',
  designSentToEdit: 'design sent to edit',
  /**
   * A crease pattern became a step of a Fold sequence (plan D16): a file, a
   * sample, or Edit's folded figure, by the step's closed `origin` — never a
   * name, a crease or an order — and whether it landed flat or in 3D
   * (`fold_state`). Whether Import CP is how people start in Fold, and from
   * where.
   */
  foldCpImported: 'fold cp imported',
  /**
   * Import CP of several files at once ended (a drop or a pick of many):
   * how many files the batch held and how many became steps, bucketed,
   * whether it reached its last file, and whether the files were dropped or
   * picked. Each step is also `fold cp imported`. Whether multi-file import
   * is used, how large batches run, and how often one stops part way. Never
   * a file name.
   */
  foldCpBatchEnded: 'fold cp batch ended',
  /**
   * A Fold sequence's crease pattern reached the Edit canvas, its precreases
   * as auxiliary lines. No property: there is one Send to Edit. Counted where
   * Edit took it, since a send can be refused after the menu chokepoint
   * counted the press.
   */
  foldSequenceSentToEdit: 'fold sequence sent to edit',
  /**
   * A Fold sequence was saved as one FOLD file from its export window, and how
   * many steps fold in it, bucketed. How often the file is wanted beside the
   * window's video (`fold video exported`) and step pictures (`paper exported`):
   * the file service's `file exported` fires for the same save, and for Edit's
   * FOLD files too. Never a title.
   */
  foldSequenceExported: 'fold sequence exported',
  /**
   * A Fold sequence or a diagram (`workspace`) was saved as a video from its
   * export window: the step on screen or all of them (`scope`), the tab's
   * choices, whether its paper style is another than the document's own
   * (`style_changed`) and which of the list it is (`style`), whether the model
   * was turned from the angle it opens at (`turned`), whether any step in it
   * cuts to its result instead of moving (`cuts`), whether it has steps from
   * or to a picture drawn from a crease pattern, which nobody folded in Fold,
   * and of how many of those it was made out how the paper gets there, those
   * that nothing can be read of included (`recognised`), and, bucketed, how
   * many steps it plays and how long it took to make. Which choices earn their
   * place, how often the motion falls back to a cut, whether diagrams that
   * were never in Fold are made into videos and how well those are read, and
   * whether making one is quick on people's own machines. The file service's
   * `file exported` fires for the same save. Never a title, a step's words, a
   * style's name or the angle, nor the pixels, the rate, the color or the
   * seconds chosen.
   */
  foldVideoExported: 'fold video exported',
  /**
   * The reader closed an export window from its Video tab without saving a
   * file: one left from another tab, or by saving another kind of file, sends
   * nothing. `last_save` is how the last press of Export went: never pressed,
   * the save dialog dismissed, failed, or stopped.
   */
  foldVideoExportDismissed: 'fold video export dismissed',
  /**
   * Something in an export window's Video tab failed, by `stage`: reading the steps'
   * motion, drawing their diagrams or the preview, making the file, or saving
   * it. The error itself goes to Sentry. Never the message.
   */
  foldVideoExportFailed: 'fold video export failed',
  /**
   * A diagram was saved as a web page to fold from, from its export window: of
   * all its steps or some of them (`scope`), whether its author left the crease
   * patterns in it or there were none (`pattern`), its paper style as `fold video
   * exported` has it, and, bucketed, how many steps it has and how large the
   * file is. Whether the page is wanted beside the PDF and the video, whether
   * authors keep their crease patterns to themselves, and whether files stay
   * small enough to send. The file service's `file exported` fires for the same
   * save. Nothing is ever sent from the page itself. Never a title, a step's
   * words or numbers, or a style's name.
   */
  diagramWebPageExported: 'diagram web page exported',
  /** The window was closed from its Web page tab without a file, as `fold video export dismissed` is of a video. */
  diagramWebPageExportDismissed: 'diagram web page export dismissed',
  /**
   * Something in the Web page tab failed, by `stage`: loading the page's code,
   * reading how the paper moves, drawing the steps, writing the page, or saving
   * it. The error itself goes to Sentry. Never the message.
   */
  diagramWebPageExportFailed: 'diagram web page export failed',
  /**
   * Fold steps became Diagram steps (fold-workspace plan D17): sent from
   * Fold — the step on screen, or the active path up to it — or pulled by the
   * Diagram's Fold browser, one or many. Whether the Diagram is where a Fold
   * sequence ends up, and from which side the link is made.
   */
  foldStepSentToDiagram: 'fold step sent to diagram',
  /**
   * The Diagram's Fold browser split a merged card into its steps, or joined
   * two cards into one step (implementation-plans/diagram-merge-symmetric-folds.md),
   * by the kind of run: whether the reader changes what Merge symmetric steps
   * starts with, and whether turned copies, offered apart, get joined.
   */
  diagramFoldMergeChanged: 'diagram fold merge changed',
  themeChanged: 'theme changed',
  localeChanged: 'locale changed',
  landingViewed: 'landing viewed',
  /**
   * A content page of the site was opened — `/download/` and its siblings.
   *
   * The pages exist to be found from a search result, and this is the only way to tell
   * whether they are: a page nobody arrives at is a page not worth translating further.
   */
  sitePageViewed: 'site page viewed',
  diagramSampleOpened: 'diagram sample opened',
  landingSectionViewed: 'landing section viewed',
  landingFeatureOpened: 'landing feature opened',
  landingCtaClicked: 'landing cta clicked',
  /**
   * A desktop installer link was followed.
   *
   * "Started", not "completed": a link hand-off is the last thing the page can
   * see. What happens after — GitHub's redirect, the transfer, the install — is
   * off this origin entirely.
   */
  desktopDownloadStarted: 'desktop download started',
  /**
   * A link out to the community Discord was followed.
   *
   * Nothing here dispatches through `handleMenuAction`, so the `command invoked`
   * chokepoint cannot see it — and "does anyone press this" is the only question
   * that decides whether an icon keeps a slot in the workspace chrome. Same
   * argument as `desktop download started`'s `toolbar` surface.
   */
  communityLinkOpened: 'community link opened',
  /**
   * A link to the designer of a model we show was followed: to their own page, or to
   * where they offer the model's diagram.
   *
   * We show a designer's work with their leave and a link in return. Whether anyone
   * follows it is what we can tell that designer, and what says the link earns its place
   * beside the picture.
   */
  designerLinkOpened: 'designer link opened',
  orieditaShortcutsImported: 'oriedita shortcuts imported',
  orieditaShortcutsOverrideAll: 'oriedita shortcuts override all',
  shortcutDefaultsSourceChanged: 'shortcut defaults source changed',
  cpSnapRadiusChanged: 'cp snap radius changed',
  cpWheelGestureChanged: 'cp wheel gesture changed',
  /**
   * The View pane's Aux line width was set. Fires only on a change, so the
   * event existing says the default (three quarters of Line width) was left.
   */
  cpAuxLineWidthChanged: 'cp aux line width changed',
  /** The View pane's Aux lines switch was flipped: whether hiding them is used at all. */
  cpAuxLinesVisibilityChanged: 'cp aux lines visibility changed',
  /**
   * The touch-only View drawer was opened.
   *
   * Fires nowhere else: under a fine pointer the pane is docked and there is no
   * drawer to open, so this counts *touch* sessions that went looking for the
   * view options. That is the question undocking the pane raises — whether the
   * canvas width was bought at the cost of controls nobody finds again — and it
   * cannot be answered from `command invoked`, since no menu action reaches it.
   *
   * `pane` names which side pane the sheet opened on (`cp-view-controls`,
   * `cp-properties`, `simulator-view-controls`, the Diagram's `diagram-step`,
   * `diagram-page` and `diagram-layers`, Fold's `fold-step` and `fold-paper`)
   * — an enum, never content. `surface: 'pattern-editor'` is the View sheet of
   * the crease pattern editor's window; the shell's own carries none.
   */
  viewDrawerOpened: 'view drawer opened',
  /**
   * A property of a selected canvas object was changed from the Properties
   * pane.
   *
   * The pane is the first surface that edits every canvas-object kind through
   * one renderer, so this is what says whether people edit there rather than on
   * the floating toolbars and menus that still exist — the question adding a
   * second surface for the same edits raises. Once per recorded change, never
   * per input event. `object_kind` is the kind table's key and `property` the
   * field's id: enums by construction, never a value.
   */
  canvasObjectPropertyChanged: 'canvas object property changed',
  /**
   * One of a selected canvas object's verbs was pressed in the Properties
   * pane's header (Export…, Duplicate, Delete on a folded figure).
   *
   * The same verbs are on the object's floating toolbar and its menu; this is
   * what says whether people reach for them in the pane too, which is the
   * question putting them there raises. Once per press. `object_kind` is the
   * kind table's key and `action` the verb's id: enums by construction.
   */
  canvasObjectActionUsed: 'canvas object action used',
  /**
   * The phone layout's tool sheet was opened.
   *
   * Phone-only, because that layout is the only one without a tool rail — so
   * every one of these is somebody who found the Tools pill, which is the whole
   * question replacing a visible rail with a button raises. No menu action
   * reaches it, so the `command invoked` chokepoint cannot see it, and `cp tool
   * used` counts what was picked rather than whether the surface was found.
   * `surface: 'pattern-editor'` is the crease pattern editor's window; Edit's
   * own carries none.
   */
  cpToolPickerOpened: 'cp tool picker opened',
  /**
   * A crease-pattern tool was starred or un-starred.
   *
   * Fires in both directions on purpose. The question this exists to answer is
   * whether the shipped defaults were the right ones, and a star-only event
   * cannot see a default being *rejected* — which is the sharper signal of the
   * two, since the defaults arrive without anyone asking for them.
   *
   * `action` is a CP action id: an enum drawn from a fixed shipped catalogue,
   * the same class of value as `cp tool used`'s `operation`, and no more user
   * content than that one is.
   */
  cpToolFavorited: 'cp tool favorited',
  /**
   * A favorite was moved to a new position in the list.
   *
   * Once per completed gesture, never from the store's move — that runs at
   * pointer-move rate and would emit dozens of events per drag.
   *
   * Carries no `method`: long press and drag is the only route, so the property
   * would be a constant. It gets one back when a second surface offers a second
   * way, and not before.
   *
   * The question it answers is discoverability. The gesture has no visible
   * affordance at all, so this count against `cp tool picker opened` is the only
   * evidence that anyone finds it.
   */
  cpToolFavoritesReordered: 'cp tool favorites reordered',
  /**
   * The phone layout's Fold tool sheet was opened, from the Tools pill in the
   * Fold header that stands in for the rail there. Kept apart from Edit's
   * `cp tool picker opened`, which dashboards compare across releases, as
   * Simulate's is.
   */
  foldToolPickerOpened: 'fold tool picker opened',
  /**
   * A Fold tool was starred or un-starred, in the phone tool sheet. Edit's
   * `cp tool favorited` for Fold's own list (`foldToolFavorites`), apart from
   * it for the same reason as the picker's event, and both ways for the same
   * reason as Edit's: whether the shipped defaults were the right ones.
   *
   * `tool` is a Fold rail item id — a tool, a line mode or a model verb — an
   * enum from the shipped catalogue, never user content.
   */
  foldToolFavorited: 'fold tool favorited',
  /**
   * A Fold favorite was moved by long press and drag: once per completed
   * gesture, as Edit's `cp tool favorites reordered` is.
   */
  foldToolFavoritesReordered: 'fold tool favorites reordered',
  /**
   * The phone layout moved between a design's panes.
   *
   * Phone-only, because that layout is the only one that shows a design's panes
   * one at a time — everywhere else they are side by side and there is nothing
   * to switch. `pane` is the kind's own pane id (`tree` | `packing` |
   * `results` | `inspector` | …), which is its vocabulary rather than a panel
   * component name, so it survives a component rename.
   *
   * `source` separates the pill from everything else that can move the pane —
   * the BP long-press inspector, a View menu entry — because the question the
   * pill raises is whether people find it, and a switch it did not cause would
   * flatter the number.
   */
  designPaneSwitched: 'design pane switched',
  /**
   * The start screen's 3D figure declined to start, and the static image is
   * standing in.
   *
   * Only the *failure* is instrumented. A decoration rendering is not a funnel
   * step, and firing on every cold start would bury the one thing worth
   * knowing: how many people's machines cannot run any of the simulator's GPU
   * paths, which is the same capability the Simulate workspace needs.
   */
  startFigureFallback: 'start figure fallback',
  /**
   * Every completed update check, including the ones that find nothing.
   *
   * The heartbeat. Without it, "the endpoint has been unreachable for a month"
   * and "there was no release this month" produce identical dashboards — and
   * the failure mode of a silent updater is that nobody notices for a long
   * time. Alert on the *absence* of `result: 'available'` after arming a
   * release, not on the presence of an error.
   */
  appUpdateChecked: 'app update checked',
  appUpdateAvailable: 'app update available',
  appUpdateDownloadStarted: 'app update download started',
  appUpdateDownloaded: 'app update downloaded',
  appUpdateRelaunched: 'app update relaunched',
  appUpdateFailed: 'app update failed',
  appUpdateDismissed: 'app update dismissed',
  /**
   * The Layer order dialog (`implementation-plans/layer-order-dialog.md`,
   * "Analytics"; spec §10). Built as facts by its pure model
   * (`layer-order/model/layerOrderAnalytics.ts`) and sent by
   * `trackLayerOrderFact` (`trackLayerOrder.ts`): enums and buckets only,
   * never a face, a letter or an exact count. The hosts' `layer constraints
   * need attention` is beside the fold events.
   */
  layerOrderDialogOpened: 'layer order dialog opened',
  layerConstraintAdded: 'layer constraint added',
  layerConstraintBlocked: 'layer constraint blocked',
  layerOrderDialogClosed: 'layer order dialog closed',
  /**
   * The face a fold holds still changed
   * (`implementation-plans/hold-still-face.md`, build decision 13): a sheet's,
   * picked with the Layer order dialog's pin from an Edit figure or selection,
   * picked in Edit, or put back to the middle of the paper; a Diagram step's
   * own, picked with its dialog's pin or put back to its sheet's; or a Fold
   * import's, picked with its dialog's pin. `via` says which
   * ({@link HeldFaceVia}), `side_changed` whether the new face lies across
   * the paper from the one held before (left out where the change folds
   * nothing to compare: a Diagram step put back to its sheet's). Sent by
   * `trackHeldFaceChanged`; never a face, a point or a sheet.
   */
  heldFaceChanged: 'held face changed',
  /** The crease pattern editor's window, sent by its gateway (`trackPatternEditor.ts`). */
  patternEditorOpened: 'pattern editor opened',
  patternEditorClosed: 'pattern editor closed',
} as const;

/**
 * Where a held face changed: the dialog's pin on an Edit figure or selection,
 * Edit's Pick, Edit's reset; the dialog's pin on a Diagram step, that step's
 * reset to its sheet's face; the dialog's pin on a Fold import.
 */
export type HeldFaceVia =
  | 'dialog_edit_figure'
  | 'dialog_edit_pattern'
  | 'edit_pick'
  | 'edit_reset'
  | 'dialog_diagram_step'
  | 'diagram_step_reset'
  | 'dialog_fold_import';

export type AnalyticsEventName = (typeof ANALYTICS_EVENTS)[keyof typeof ANALYTICS_EVENTS];

// ---------------------------------------------------------------------------
// Bucketing
// ---------------------------------------------------------------------------

/**
 * Map a raw number to a bounded bucket label so we never ship a high-cardinality
 * (and potentially identifying) exact count. `thresholds` must be ascending;
 * returns `"<=t"` for the first threshold `t` the value fits under, else `">last"`.
 *
 * `bucketCount(37, [20, 80, 200]) === "<=80"`; `bucketCount(500, [20, 80, 200]) === ">200"`.
 */
export function bucketCount(value: number, thresholds: readonly number[]): string {
  for (const threshold of thresholds) {
    if (value <= threshold) return `<=${threshold}`;
  }
  const last = thresholds[thresholds.length - 1];
  return `>${last}`;
}

/** Threshold ladder for how many pages an export of every step wrote. */
export const PAPER_EXPORT_PAGE_COUNT_BUCKETS = [5, 10, 25] as const;

/** An uploaded picture's size, in KB: an icon, a drawing, a heavy export, a photo. */
export const DIAGRAM_UPLOAD_KB_BUCKETS = [50, 200, 1000, 5000] as const;

/** An exported web page's size, in KB: one to send in a message, by mail, and one too large for that. */
export const DIAGRAM_WEB_PAGE_KB_BUCKETS = [500, 1000, 2500, 5000, 10000, 25000] as const;

/** How many files one upload carried: one, a handful, a whole sequence. */
export const DIAGRAM_UPLOAD_COUNT_BUCKETS = [1, 5, 20, 50] as const;

/** A diagram's pages, or its steps' files: a leaflet, a booklet, a book. */
export const DIAGRAM_PAGE_COUNT_BUCKETS = [1, 2, 5, 10, 25] as const;

/** How many steps one verb moved or acted on: one, two, a few, a page, most of a diagram. */
export const DIAGRAM_STEP_BATCH_BUCKETS = [1, 2, 5, 10, 20, 50] as const;

/** How many marks of a step were selected or acted on together: two, a few, a sequence of creases, most of a step. */
export const DIAGRAM_MARKS_BUCKETS = [2, 5, 10, 20, 50] as const;

/** How many of a diagram's steps had no picture when it was exported: none, one, a few, many. */
export const DIAGRAM_EMPTY_STEP_BUCKETS = [0, 1, 5, 20] as const;

/** How many credits the title block holds: none, the three a new diagram starts with, a few more, many. */
export const DIAGRAM_TITLE_BLOCK_CREDIT_BUCKETS = [0, 1, 2, 3, 5, 10] as const;

/** Default threshold ladder for element counts (nodes, lines, etc.). */
export const COUNT_BUCKETS = [1, 5, 10, 20, 50, 100, 200, 500] as const;

/**
 * Threshold ladder for how many answers a Fold choice offered. An axiom gives
 * at most three roots, and a depth pick one stack per layer under the point,
 * so the question is "two, a few, or a deep stack" and the general ladder
 * would put every choice in its first bucket.
 */
export const FOLD_CHOICE_COUNT_BUCKETS = [2, 3, 4, 8] as const;

/**
 * Threshold ladder for how many new lines a Fold Collapse adds
 * (`new_creases`): the standard count buckets, with none as a bucket of its
 * own, so a Collapse along the creases the paper has reads apart from one
 * that drew a line. Its folds short of flat (`open_creases`) are counted on
 * the same ladder, so a flat Collapse reads apart from a 3D one.
 */
export const FOLD_NEW_CREASE_COUNT_BUCKETS = [0, ...COUNT_BUCKETS] as const;

/**
 * Threshold ladder for a face count Fold refused as over its cap (4,096,
 * `fold refused`'s `face_count_bucket`): just over, a few times over, or far
 * past anything Fold could fold.
 */
export const FOLD_FACE_COUNT_BUCKETS = [8192, 16384, 32768] as const;

/**
 * Threshold ladder for the deepest stack, in layers, of a crease pattern Fold
 * refused as stacked too deep (`fold refused`'s `stack_depth_bucket`). The cap
 * is on triples of overlapping layers, not on one stack, so a pattern of many
 * stacks 150 deep can be refused as well as one stack of 300: real designs
 * refused in the cpoogle corpus stacked 130–600 deep.
 */
export const FOLD_STACK_DEPTH_BUCKETS = [200, 300, 500] as const;

/**
 * Threshold ladder for how many designs are open at once.
 *
 * Much tighter than {@link COUNT_BUCKETS}: the question is "does anyone use more
 * than one, and how many", and a ladder that starts at 1 and 5 answers it. The
 * element ladder would put every realistic workspace in the same bucket.
 */
export const DESIGN_TAB_COUNT_BUCKETS = [1, 2, 3, 5, 10] as const;

/**
 * Threshold ladder for how many CP tools someone has starred.
 *
 * Straddles {@link CP_DEFAULT_FAVORITE_ACTION_IDS} — five today — so the three
 * answers worth telling apart stay apart: fewer than shipped (they pruned), the
 * set they were given, and more (they are curating). The element ladder would
 * collapse all three into `<=10`.
 *
 * Retune it if the default count moves far, and know what that costs: buckets
 * are compared across releases, so a boundary that shifts makes the two sides of
 * the change incomparable. Cheap to get right now, before any of this has
 * shipped; expensive later.
 */
export const CP_FAVORITE_COUNT_BUCKETS = [0, 2, 5, 10, 20] as const;

/** Which surface a favorite was starred or moved from. */
export type CpFavoriteSurface = 'picker-sheet';

/**
 * Threshold ladder for how many Fold tools someone has starred: Edit's ladder
 * (`CP_FAVORITE_COUNT_BUCKETS`) moved to straddle Fold's four defaults
 * (`FOLD_DEFAULT_FAVORITE_IDS`), so pruned, as shipped and curating stay three
 * answers.
 */
export const FOLD_FAVORITE_COUNT_BUCKETS = [0, 3, 4, 10, 20] as const;

/**
 * Where a simulator tool was picked: Escape is the way back to Orbit, and the
 * tool window is the Pull tool's way to Pin when nothing is pinned.
 */
export type SimulatorToolSelectSource =
  'rail' | 'picker' | 'shortcut' | 'context-menu' | 'escape' | 'tool-window';

/** What ended a pose a pull left: the fold control, a restart, or Spring back from somewhere. */
export type SimulatorPoseReleaseSource =
  'fold-control' | 'restart' | 'tool-window' | 'context-menu' | 'shortcut';

/** Why a Pull press did not grip. */
export type SimulatorPullRefusal = 'missed' | 'pinned-face' | 'no-pins';

/**
 * Threshold ladder for how many creases a pull turned. Starts at 0: a pull that
 * moved nothing (a press let go where it was, a taut drag) is an answer too.
 */
export const SIMULATOR_MOVED_CREASE_BUCKETS = [0, 1, 5, 20, 100, 500] as const;

/** Where the simulator's pins were cleared from, in Simulate and in Diagram Pose alike. */
export type SimulatorPinsClearSource = 'tool-window' | 'context-menu' | 'shortcut';

/** Where a simulator tool option was changed. */
export type SimulatorToolOptionSource = 'tool-window' | 'context-menu' | 'shortcut';

/**
 * Threshold ladder for how many faces are pinned.
 *
 * Starts at 0, unlike {@link COUNT_BUCKETS}: a gesture that empties the set is
 * the answer to a question here (did a plain click on nothing clear it), and a
 * ladder that starts at 1 files an empty set with a single face.
 */
export const SIMULATOR_PIN_COUNT_BUCKETS = [0, 1, 5, 20, 100, 500] as const;

/**
 * Threshold ladder for how many stretches in one packing found no pattern.
 *
 * Tighter than {@link COUNT_BUCKETS} for the same reason as the design-tab
 * ladder: the interesting question is "one isolated overlap, or a design that is
 * broadly unsupported", and the element ladder puts both in `<=5`.
 */
export const BP_PATTERNLESS_STRETCH_BUCKETS = [1, 2, 4, 8] as const;

/**
 * Threshold ladder for how many packing circles a Send to Edit carried.
 *
 * Tighter than {@link COUNT_BUCKETS} because the question is about flap counts,
 * not element counts: a design with more than ~20 flaps is already unusual, and
 * the element ladder would put nearly every real design in `<=20`.
 *
 * Zero is its own bucket and is the one worth watching — a box-pleat design
 * whose flaps all have width or height sends no circles at all, and if that is
 * common the action needs to say so rather than appearing to do nothing.
 */
export const PACKING_CIRCLE_COUNT_BUCKETS = [0, 2, 4, 8, 16, 32] as const;

/**
 * How many mirror pairs one Pair verb made or broke.
 *
 * Pair and Unpair always report 1; the buckets exist for Pair all mirrored,
 * where the question is whether people reach for it on a handful of hand-drawn
 * flaps or to pair a whole imported design at once.
 */
export const SYMMETRY_PAIR_COUNT_BUCKETS = [1, 2, 5, 10, 20] as const;

/**
 * Threshold ladder for the crease-pattern snap radius, in Oriedita model units.
 *
 * Spans the slider (2-100) rather than any element count, and the interesting
 * reading is *direction*: `<=2` / `<=5` is someone asking for a tighter radius
 * than the default 10, `<=20` and above someone asking for a more forgiving one
 * — the touch case the setting was requested for. The default sits at the top of
 * `<=10`, which costs nothing, because the event fires only when the value
 * actually changes: it existing at all already means the default was left.
 */
export const CP_SNAP_RADIUS_BUCKETS = [2, 5, 10, 20, 50] as const;

/** Default threshold ladder for durations, in milliseconds. */
/**
 * Where a Send to Edit came from.
 *
 * The whole reason the quick action exists is the belief that the detail view is
 * a detour most of the time; this is the property that says whether that is true.
 */
export type ExploriSendSource = 'card' | 'detail';

/** Why a search did not produce results. An enum — never the server's prose. */
export type ExploriFailureReason =
  'network' | 'timeout' | 'upstream_error' | 'invalid_tree' | 'rate_limited' | 'unknown';

/**
 * Which bundle format an install can update itself from. Mirrors `InstallKind`
 * in `apps/tauri/src-tauri/src/updater.rs`.
 *
 * The point of carrying it is `other` — a Linux package install, which is
 * offered a download link rather than an in-place update. This is the only way
 * to measure what that restriction costs.
 */
export type UpdateInstallKind = 'app' | 'nsis' | 'appimage' | 'other';

/** What a completed update check found. */
export type UpdateCheckResult = 'none' | 'available' | 'error';

/** Whether the check ran on the app's schedule or because someone asked. */
export type UpdateTrigger = 'automatic' | 'manual';

/** The stage an update failed at. */
export type UpdateFailureStage = 'check' | 'download' | 'install';

/**
 * Why an update step failed.
 *
 * `signature` is the one worth alerting on: it means the payload did not verify
 * against the public key compiled into the app, which is either a corrupted
 * object or an attack, and — if it is a key mismatch — it is fleet-wide.
 * `stale_manifest` means the endpoint offered a version below one already seen.
 *
 * The transport reasons are named by the shell, which is the only place the
 * cause of a failed request can be read: the updater plugin reports every one
 * of them as the same "error sending request" string, which is how half the
 * Windows fleet spent a month filed under `unknown`. `dns`, `connect`, `tls`,
 * `proxy` and `timeout` are the causes it could name; `network` is a transport
 * failure it could not. `http_status`, `parse` and `no_platform_entry` are the
 * manifest's fault, and therefore fleet-wide; `unsupported` is this build's.
 * Mirrors `UpdateCheckErrorKind` in `platform/updateService.ts` plus the two
 * reasons only the frontend can raise.
 */
export type UpdateFailureReason =
  | 'network'
  | 'dns'
  | 'connect'
  | 'tls'
  | 'proxy'
  | 'timeout'
  | 'http_status'
  | 'parse'
  | 'no_platform_entry'
  | 'signature'
  | 'stale_manifest'
  | 'unsupported'
  | 'unknown';

/** How an offered update stopped being shown. */
export type UpdateDismissScope = 'skipped' | 'session' | 'revoked';

export const DURATION_MS_BUCKETS = [50, 100, 250, 500, 1000, 2500, 5000, 10000] as const;

/**
 * Threshold ladder for how long an exact solve ran, in milliseconds.
 *
 * Shaped around the measured native population rather than around round numbers:
 * easy solves sit at a p50 of 0.36 s, medium at 3.5 s with a p90 of 12.5 s, and
 * the hard bucket essentially always hits the 25 s cap. {@link DURATION_MS_BUCKETS}
 * tops out at ten seconds, which puts a healthy medium solve and a run that gave
 * up in the same bucket — the one distinction this ladder exists to keep.
 *
 * The top threshold is the default timeout, so `>25000` should be empty. If it
 * fills, the browser is slower than the native measurements by enough that the
 * cap itself is the thing to revisit.
 */
export const CP_EXACT_SOLVE_MS_BUCKETS = [250, 1000, 2500, 5000, 10000, 15000, 25000] as const;

/**
 * One detector inference, from tensor to outputs. Spans a GPU's quarter second
 * to a single wasm thread's minute, which is the spread `cp detect completed`
 * exists to measure across devices.
 */
export const CP_DETECT_INFERENCE_MS_BUCKETS = [
  250, 500, 1000, 2500, 5000, 10000, 30000, 60000,
] as const;

/**
 * Threshold ladder for how long a Fold video took to make, in milliseconds. The
 * goal is a one-minute video in 15 seconds or less on a fast laptop; the rungs
 * above it say how far off that slower machines and longer sequences are.
 */
export const FOLD_VIDEO_ENCODE_MS_BUCKETS = [
  1000, 2500, 5000, 15000, 30000, 60000, 120000, 300000,
] as const;

/**
 * Threshold ladder for how long a fold ran, in milliseconds.
 *
 * {@link DURATION_MS_BUCKETS} tops out at ten seconds, which is where a fold
 * starts being interesting rather than where it stops: the runs worth knowing
 * about are the ones people sit through for minutes and then give up on. This
 * ladder is the only way to answer "how long do people tolerate", and it is put
 * on **every** verdict rather than only on `halted`, because that question is
 * meaningless without "how long do folds take when they finish".
 */
export const FOLD_DURATION_MS_BUCKETS = [
  1000, 5000, 15000, 60000, 300000, 900000, 3600000,
] as const;

/**
 * Threshold ladder for how long a downloaded update sat before the user
 * relaunched into it, in milliseconds.
 *
 * Hours to days, not seconds: the other ladders measure how long someone waits
 * for the app, and this measures how long the app waits for someone. It is the
 * metric that says whether the affordance works — an update that is staged for
 * a week is one the chip failed to communicate, and that is indistinguishable
 * from a healthy install unless it is measured.
 */
export const UPDATE_PENDING_MS_BUCKETS = [
  60000, 900000, 3600000, 14400000, 86400000, 259200000, 604800000,
] as const;
