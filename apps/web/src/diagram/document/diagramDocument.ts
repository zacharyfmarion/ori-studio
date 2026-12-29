import type { SpreadPresentation } from '../../layer-spread/presentation';
/**
 * The Diagram workspace's document: an ordered list of steps, the page they
 * are laid out on, and the paper style they are painted in.
 *
 * A diagram is a document of the *project*, beside the crease pattern and the
 * design tabs, not a view of the crease pattern (implementation-plans/
 * diagram-workspace.md, D1). Everything here is plain data and pure edits:
 * every edit returns the same object when it changes nothing, which is how the
 * store tells a no-op from an edit worth an undo entry.
 *
 * A step's number is its place among the steps; a turn between two steps —
 * the model turned over or round — has none (D22). Numbers are never stored.
 *
 * React-free, store-free and DOM-free.
 */

import type { FoldedFigureCamera } from '../../paper3d/folded3dCamera';
import type {
  AffineSpreadOptions,
  DepthSpreadOptions,
  LayerSpreadOptions,
  SpreadKind,
} from '../../cp-workspace/folded/foldedLayerSpread';
import {
  SHARED_SPREAD_STARTS,
  spreadOutOfPerspective,
  spreadStartsAmong,
  type LayerSpreadStarts,
} from '../../cp-workspace/folded/layerSpreadSettings';
import type { DiagramWhiteArrowWidth } from '../../lib/stepDiagram/diagramInk';
import type { StepDiagramModel } from '../../lib/stepDiagram/stepDiagramModel';
import type { PushArrowLook, WhiteArrowTail } from '../../lib/stepDiagram/stepDiagramGeometry';
import type { RegionReference } from '../../cp-workspace/regions/regionReference';
import type { SheetThumbnail } from '../../cp-workspace/sheets/sheetThumbnail';
import { randomId, type IdFactory } from '../../lib/documentFile';
import {
  DEFAULT_DOCUMENT_PAPER_STYLE,
  snapshotDocumentPaperStyle,
  type DocumentPaperStyle,
  type ResolvedDocumentPaperStyle,
} from '../../lib/paper/documentPaperStyle';
import { paperStyleValueEquals, type PaperLight } from '../../lib/paper/paperStyle';
import { sameTurnKind, type TurnKind, type TurnRotation } from '../../lib/steps/turn';
import { xmlText } from '../../lib/xmlEscape';
import { withCarriedAnnotations } from '../annotate/annotationCarry';
import {
  cleanAnnotation,
  MAX_STEP_ANNOTATIONS,
  sameAnnotation,
  withAnnotationReach,
  withUnder,
} from '../annotate/annotationModel';
import { followAreaRecords, recordAreaBeforeEdit } from '../zoom/areaRecord';
import type { LinkedText } from '../stepLinks/stepLinkText';
import { marksIntoUnits, startsWhole } from '../zoom/zoomFrames';
import { stepReach } from '../zoom/zoomModel';
import {
  authorMarksChanged,
  authorMarksOf,
  editedCardMarksGone,
  isCardMark,
  releaseCardMarks,
  releaseFoldLines,
  withEditTags,
} from './cardMarks';
import { noteOrderGesture } from './orderGesture';
import { samePageArrangements } from './pageArrangements';
import {
  FLOW_BANDS_RANGE,
  FLOW_WEIGHT_RANGE,
  GRID_PITCH_MM,
  PAGE_COLUMNS_RANGE,
  PAGE_ROWS_RANGE,
  PAGE_STEPS_RANGE,
  PAPER_SIDE_MM_RANGE,
  STEPS_PER_PAGE_RANGE,
  TITLE_BLOCK_ART_SIZE_DEFAULTS,
  TITLE_BLOCK_ART_SIZE_RANGE,
  TITLE_BLOCK_SHARE_RANGE,
} from './pageRanges';
import {
  DEFAULT_FLOW_PACKING,
  DEFAULT_PAGE_SETUP,
  DEFAULT_PATH_COLOR,
  DEFAULT_PATH_WIDTH_MM,
  PAGE_SETTINGS,
  PAGE_SETTING_KEYS,
  legacyStepsPerPage,
} from './pageSettings';

/** The version of this document's own shape, inside the project file. */
export const DIAGRAM_FORMAT_VERSION = 1;

/**
 * Which regional design Han characters are drawn in. The same code point has a
 * different glyph in each, and each font lacks some of the others' characters,
 * so a diagram keeps the one its author chose rather than taking the viewer's.
 */
export type DiagramHanStyle = 'sc' | 'tc' | 'jp' | 'kr';

/**
 * The sheet a diagram prints on: a named size, or `custom`, whose sides the
 * page setup says ({@link DiagramPageSetup.customSize}; since 2026-12-14,
 * `implementation-plans/diagram-custom-paper-and-one-column.md`). A build
 * before reads `custom` as a newer build's word: A4 there, written back as it
 * came.
 */
export type DiagramPaperSize = 'a4' | 'a5' | 'b5-jis' | 'letter' | 'custom';
/** A size with sides of its own (`PRINT_PAPER_MM`): every size but `custom`. */
export type DiagramNamedPaperSize = Exclude<DiagramPaperSize, 'custom'>;
/** A sheet's two sides, in mm. */
export interface DiagramPaperSheet {
  widthMm: number;
  heightMm: number;
}
export type DiagramPageOrientation = 'portrait' | 'landscape';
export type DiagramPageLayout = 'grid' | 'flow';
/**
 * Which side of a printed spread the first page falls on. Pages pair into
 * spreads from it — `left`: 1–2, 3–4, …; `right`: 1 alone, then 2–3, 4–5, … —
 * and each page's number prints at its outer corner. In the flow layout the
 * path runs on across each spread, leaving a left page at its spine and
 * coming into the right page there at the same height.
 */
export type DiagramPageSide = 'left' | 'right';
export const DIAGRAM_PAGE_SIDES: readonly DiagramPageSide[] = ['left', 'right'];

export const FLOW_CONTINUATIONS = ['stacked', 'spread'] as const;
export type DiagramFlowContinuation = (typeof FLOW_CONTINUATIONS)[number];

/**
 * Where a flow page puts each step's number
 * (`implementation-plans/step-number-placement.md`): `box`, at its box's top
 * left, its picture a fixed room under it, as every diagram drew it before the
 * choice; `ink`, a fixed gap from its drawing's top left ink
 * (`pages/stepNumberPlace.ts`). A later rule is a new value, never a change to
 * one of these, so no saved number moves. Grid pages keep their cell's corner
 * under either.
 */
export const STEP_NUMBER_PLACES = ['box', 'ink'] as const;
export type DiagramStepNumberPlace = (typeof STEP_NUMBER_PLACES)[number];

/**
 * How a diagram shows each step's number
 * (`implementation-plans/step-number-display.md`), on either layout: `apart`,
 * on its own — on a flow page where {@link DiagramStepNumberPlace} puts it, on
 * a grid at its cell's corner — as every diagram drew it before the choice;
 * `caption`, in bold before its caption's first line (a run-in,
 * `pages/stepNumberDisplay.ts`); `hidden`, nowhere. The flow's rule is kept
 * while its numbers are shown otherwise, so a number a hand moved keeps the
 * spot its offset is from.
 */
export const STEP_NUMBER_DISPLAYS = ['apart', 'caption', 'hidden'] as const;
export type DiagramStepNumberDisplay = (typeof STEP_NUMBER_DISPLAYS)[number];

/**
 * How a diagram's step numbers show, as one choice of the Page pane's sets it
 * (`pages/stepNumberDisplay.ts`): the display, and, where the choice is a flow
 * rule for numbers standing apart, that rule.
 */
export type DiagramStepNumbersSetup = Pick<DiagramPageSetup, 'stepNumberDisplay'> &
  Partial<Pick<DiagramPageSetup, 'stepNumbers'>>;

/**
 * How a diagram's pages are set up. Every setting is written to the file,
 * always; one a file does not say reads as its legacy value, and a new
 * diagram starts from each one's default: both are in one table
 * (`PAGE_SETTINGS`, `pageSettings.ts`). Older files retain their implicit spread flow on save.
 */
export interface DiagramPageSetup {
  size: DiagramPaperSize;
  /**
   * The `custom` size's sides ({@link PAPER_SIDE_MM_RANGE}): a paper size as
   * the named ones are, which {@link orientation} turns, its shorter side
   * across when upright whatever order they are said in (`paperSheet`).
   * Kept under a named size, and drawing nothing there; choosing Custom
   * starts it from the sheet the page has then, so no page moves
   * (`paperSizeEdit`).
   */
  customSize: DiagramPaperSheet;
  orientation: DiagramPageOrientation;
  /** 0–30 mm. */
  marginMm: number;
  layout: DiagramPageLayout;
  /** Grid layout only: 1–5 (one, a step to a row across the page, since 2026-12-14; 2–5 before). */
  columns: number;
  /** Grid layout only: 1–6. */
  rows: number;
  /**
   * Flow layout only: how many steps a page holds ({@link STEPS_PER_PAGE_RANGE})
   * when it has no count of its own ({@link DiagramStep.pageSteps}): the
   * default. The layout cuts each page into the rows that print the largest
   * pictures (`flowRows` in `pages/pagePlan.ts`). Kept on a grid, for when it
   * turns back to flow. A file without it reads `columns × rows`
   * ({@link legacyStepsPerPage}), as every flow file before it could be chosen.
   */
  stepsPerPage: number;
  /** Flow layout only: the band that joins one step to the next. */
  showPath: boolean;
  /** The band's printed width, mm ({@link PATH_WIDTH_MM_RANGE}). */
  pathWidthMm: number;
  /** The band's colour, `#rrggbb`. */
  pathColor: string;
  /** The side the first page prints on ({@link DiagramPageSide}). */
  firstPageSide: DiagramPageSide;
  /** How the flow ribbon continues between pages in a scrolling PDF or a printed spread. */
  flowContinuation: DiagramFlowContinuation;
  /** Draws {@link DiagramDocument.title} in a tab at the top of every page. */
  showTitle: boolean;
  pageNumbers: { enabled: boolean; first: number };
  /**
   * Flow layout only, with the four after it: how a page is packed
   * (`implementation-plans/diagram-flow-packing.md`, Decision 7), part of
   * every flow page's signature. The bands a page's steps are packed
   * into: `auto` tries each count and keeps the one that packs best, a number
   * ({@link FLOW_BANDS_RANGE}) holds every page to it.
   */
  flowBands: DiagramFlowBands;
  /** With {@link flowBands} `auto`: how strongly three bands are preferred, 0–1 ({@link FLOW_WEIGHT_RANGE}). */
  flowPreferBands: number;
  /** A step may stand in the bend between two bands, where that packs better. */
  flowBendSteps: boolean;
  /** How far a step rises or dips in its band to nest beside a taller one, 0–1. */
  flowNesting: number;
  /** How strongly a page's scale is held to the page before's, 0–1. */
  flowSteadiness: number;
  /**
   * Flow layout only: where each step's number goes while it stands apart
   * ({@link DiagramStepNumberPlace}). Not part of a page's signature:
   * switching keeps every page as packed.
   */
  stepNumbers: DiagramStepNumberPlace;
  /**
   * How each step's number is shown, on either layout ({@link DiagramStepNumberDisplay}):
   * apart, before its caption, or not at all. Not part of a page's signature,
   * as a caption is not: switching keeps every page as packed.
   */
  stepNumberDisplay: DiagramStepNumberDisplay;
  /**
   * A title block at the top of the first page (`implementation-plans/
   * diagram-title-block.md`): the title, the crease pattern and the finished
   * model, in a band {@link DiagramTitleBlockSetup.heightShare} of the
   * printable height tall. What it shows is the document's
   * ({@link DiagramDocument.titleBlockContent}); this is the room it takes.
   */
  titleBlock: DiagramTitleBlockSetup;
}

/** The first page's title block, as the page setup says it ({@link DiagramPageSetup.titleBlock}). */
export interface DiagramTitleBlockSetup {
  enabled: boolean;
  /**
   * How tall it is, as a share of the printable height
   * ({@link TITLE_BLOCK_SHARE_RANGE}): stored, so that no later build's
   * proportions move a saved first page.
   */
  heightShare: number;
}

/** How many bands a flow page is packed into ({@link DiagramPageSetup.flowBands}): chosen per page, or fixed. */
export type DiagramFlowBands = 'auto' | 2 | 3 | 4 | 5;

// Every page setting's default and legacy value, in one table, and the defaults made of it.
export {
  DEFAULT_FLOW_PACKING,
  DEFAULT_PAGE_SETUP,
  DEFAULT_PATH_COLOR,
  DEFAULT_PATH_WIDTH_MM,
  PAGE_SETTINGS,
  PAGE_SETTING_KEYS,
  legacyStepsPerPage,
};

// A fixed band count, and the range of the packing's three weights: in the import-free module, for a stored arrangement's reader.
export { FLOW_BANDS_RANGE, FLOW_WEIGHT_RANGE };

/**
 * The paper style every step is painted in: a document's own paper style
 * (`lib/paper/documentPaperStyle`), as a Fold sequence keeps one too. A
 * built-in with its saved values, or a resolved style: a user preset or the
 * export slot is resolved when it is chosen, so a printed diagram never
 * depends on the viewer's own settings.
 */
export type ResolvedDiagramStyle = ResolvedDocumentPaperStyle;
/** The id-only form is accepted from pre-launch files and callers. */
export type DiagramStyle = DocumentPaperStyle;

/** Freeze a legacy id-only style when saving or explicitly choosing it. */
export const snapshotDiagramStyle: (style: DiagramStyle) => ResolvedDiagramStyle =
  snapshotDocumentPaperStyle;

/** A quarter-turn count, clockwise. */
export type QuarterTurns = 0 | 1 | 2 | 3;

/**
 * A picture the user uploaded. Its pose is the source's own: applied when the
 * step is painted, around the shared asset, which is never rewritten (D5).
 */
export interface DiagramUploadSource {
  kind: 'upload';
  assetId: string;
  /** Clockwise, applied after {@link mirrored}. */
  rotationQuarterTurns: QuarterTurns;
  /** Flipped left to right, before the rotation. */
  mirrored: boolean;
}

/**
 * How a crease-pattern step chooses its creases (D3, D21): a whole region of
 * the pattern, picked in the Diagram and found again by its rim. The `kind`
 * leaves room for another way in a later file; a scope this build does not
 * know makes the step one it carries as it came.
 */
export type DiagramCpScope = { kind: 'segment'; region: RegionReference };

/**
 * What a crease-pattern step shows of its creases (D5): the pattern itself, the
 * flat folded model, or the folded model in 3D. Each keeps its own pose.
 */
export type DiagramCpRender =
  | { mode: 'defox'; snapshot: string }
  | {
      mode: 'crease-pattern';
      rotationDeg: number;
      /**
       * The paper filled with the style's back colour, and nothing else
       * changed: the same lines, turn and mountains and valleys as the front
       * (the Step pane's Front | Back). Written only for the back; absent, the
       * front, as every crease pattern was before.
       */
      side?: 'back';
      /**
       * On the back, the paper turned over side to side, as a real sheet is:
       * the pattern mirrored, and its mountains drawn as valleys and its
       * valleys as mountains — one pattern drawn from the front, read from
       * the back (the Step pane's Flip creases; Zach, 2026-10-12). Its turn
       * is the turned-over paper's, run the other way, as a flat fold's back
       * is. Kept on the front, where it draws nothing, so the back brings it
       * back. Written only when on.
       */
      flipCreases?: true;
    }
  | {
      mode: 'folded-flat';
      side: 'front' | 'back';
      rotationDeg: number;
      /** Which layer-ordering solution, 1-based. */
      foldCase: number;
      /**
       * The layers spread apart, by depth or affine (Phase 13): a choice
       * about the picture, kept by every other pose verb. Absent is none.
       */
      spread?: DiagramLayerSpread;
      presentation?: SpreadPresentation;
    }
  | {
      mode: 'folded-3d';
      camera: FoldedFigureCamera;
      side: 'front' | 'back';
      spread?: import('../../cp-workspace/folded/foldedFigureSpread').SpatialSpread;
    }
  | {
      /** The simulator's model at a fold %, from a camera (D19). */
      mode: 'simulated';
      /** 0 to 100: 0 is the flat sheet, captured without Pose. */
      foldPercent: number;
      view: DiagramSimulatedView;
      /**
       * Drawn in the layer order of the finished flat fold wherever that
       * stacks two layers, rather than by the depths the simulation left them
       * at (the Step pane's Folded layer order;
       * `implementation-plans/simulated-folded-order.md`). A setting of the
       * step's simulated picture: a render made anew keeps it, a Reset's and
       * the one Show as brings back included. Written only when on; absent is
       * off, for good.
       */
      foldedOrder?: true;
      /**
       * The simulator's positions the picture was drawn from, as Pose saved
       * them (`DiagramSavedShape`): what Pose opens on again. Absent on a step
       * saved before Pose kept them, or one captured without Pose (0%,
       * headless), which Pose folds from flat at its fold %. A render made
       * anew never carries the one before it: a shape is only ever beside the
       * picture drawn from it.
       */
      shape?: DiagramSimulatedShape;
    };

/**
 * A simulated step's stored shape: positions as this build saves them
 * (`DiagramSavedShape`), or any other record — another build's — carried as
 * it came while the render stands and never read (decision 5): Pose folds
 * such a step from flat, as one saved without positions.
 */
export type DiagramSimulatedShape = Readonly<Record<string, unknown>>;

/**
 * A simulated step's positions as Pose saves them
 * (`implementation-plans/diagram-simulated-pose-save-on-done.md`), with the
 * pins and pose its tools left (`implementation-plans/diagram-pose-simulator-tools.md`),
 * in the simulator's own encodings (`simulator/simulatorShape.ts`), so they
 * are put back exactly: the picture Pose drew from them is the one it shows.
 */
export type DiagramSavedShape = {
  /**
   * The region's flat sheet they belong to (`sk1:`, `simulatorSheetKey`): a
   * digest of the simulator's model, so other creases, another triangulation
   * or another count of nodes is another key, and Pose folds from flat instead.
   */
  sheet: string;
  /** `ss1:`: base64 of little-endian float32s, each node's offset from flat (×3), then each crease's angle. */
  state: string;
  /** Whether the solver had settled when Pose saved them: if not, Pose opens on them held, with Play to go on. */
  settled: boolean;
  /**
   * The faces pinned in Pose, `sp1:` (`encodeSheetPoints`): base64 of
   * little-endian float64 x, y, z a face, a point inside it on the flat
   * sheet, so a pin outlives anything that renumbers faces but leaves the
   * sheet alone. Written only when a face is pinned.
   */
  pins?: string;
  /**
   * The paper holds a pull's pose: it rests where a pull left it, and Spring
   * Back lets it go. Written only when it does. Clear Pins keeps a pose, so
   * one can be here without pins.
   */
  posed?: true;
};

/**
 * A flat fold's layers spread apart (`foldedLayerSpread.ts`), one of two
 * kinds: by depth — the deepest layer's step as a fraction of the model's
 * size, toward one of eight directions on the screen — or affine, DEFOX's
 * opening toward the sheet — τ, the layer held still, the skew and its axis
 * in the sheet's frame. Each value within its range below.
 */
export type DiagramLayerSpread = LayerSpreadOptions;
export type DiagramDepthSpread = DepthSpreadOptions;
export type DiagramAffineSpread = AffineSpreadOptions;

// A spread's ranges, defaults and start rule are every flat picture's — a
// Fold step's as well as a diagram step's — so they live beside the spread
// itself (`layerSpreadSettings.ts`), and the Diagram names them from there.
export {
  SPREAD_AMOUNT_RANGE,
  SPREAD_SKEW_RANGE,
  SPREAD_AXIS_RANGE,
  clampSpreadAmount,
  clampSpreadSkew,
  clampSpreadAxis,
  DEFAULT_DEPTH_SPREAD,
  DEFAULT_AFFINE_SPREAD,
  SHARED_CONNECTED_SPREAD as DEFAULT_LAYER_SPREAD,
  SHARED_SPREAD_STARTS as DEFAULT_SPREAD_STARTS,
  sameSpread,
} from '../../cp-workspace/folded/layerSpreadSettings';

/**
 * What a step's spread starts from: a new flat pose, or Spread Layers turned
 * on (`any`), and either kind chosen (`depth`, `affine`) — each the nearest
 * earlier step's, else its default.
 */
export type DiagramSpreadStarts = LayerSpreadStarts;

/** The spreads of the flat folds before `stepId`, nearest first: turns and newer builds' steps are passed over. */
function* earlierSpreads(document: DiagramDocument, stepId: string): Generator<DiagramLayerSpread> {
  for (let index = stepIndex(document, stepId) - 1; index >= 0; index -= 1) {
    const entry = document.steps[index]!;
    if (isTurn(entry) || isLockedStep(entry)) continue;
    const render = posedRenderOf(entry.source);
    if (render?.mode === 'folded-flat' && render.spread) yield render.spread;
  }
}

/**
 * The spread of the nearest step before `stepId` whose flat fold has one —
 * of `kind`, when one is asked for — for a step starting a spread: a
 * diagram's steps spread alike without a diagram-wide setting. Null when none
 * before it does.
 */
export function nearestEarlierSpread(
  document: DiagramDocument,
  stepId: string,
  kind?: SpreadKind
): DiagramLayerSpread | null {
  for (const spread of earlierSpreads(document, stepId)) {
    if (kind === undefined || spread.kind === kind) return spread;
  }
  return null;
}

/**
 * The way the nearest posed step before `stepId` shows its pattern (D19) — a
 * linked pattern or a Fold step — turns, uploads, References steps and a
 * newer build's steps passed over: what the pattern picker offers a step with
 * no link (review fix 3), so a step after a folded run links folded. Null when
 * no step before it is posed.
 */
export function nearestEarlierShowAs(
  document: DiagramDocument,
  stepId: string
): DiagramShowAs | null {
  for (let index = stepIndex(document, stepId) - 1; index >= 0; index -= 1) {
    const entry = document.steps[index]!;
    if (isTurn(entry) || isLockedStep(entry)) continue;
    const render = posedRenderOf(entry.source);
    if (render) return showAsOf(render);
  }
  return null;
}

/** {@link DiagramSpreadStarts} for a step of `document`: the shared start rule over the steps before it. */
export function spreadStartsFor(document: DiagramDocument, stepId: string): DiagramSpreadStarts {
  return spreadStartsAmong(earlierSpreads(document, stepId), SHARED_SPREAD_STARTS);
}

/**
 * A simulated step's camera: the simulator viewport's orbit, its roll kept in
 * the orientation (`withRollAbsorbed`), as a folded figure's camera is — so
 * what Pose captures is what it shows, an upright set or a Shift-drag
 * included.
 */
export type DiagramSimulatedView = FoldedFigureCamera;

/** The camera a simulated step opens at: Simulate's own default view (`DEFAULT_SIMULATOR_VIEW`). */
export const DEFAULT_SIMULATED_VIEW: DiagramSimulatedView = {
  yaw: Math.PI / 4,
  pitch: -0.955,
  zoom: 1.4,
};

/**
 * A way a linked pattern is shown (D19): its crease pattern, its folded form
 * (flat or in 3D as its creases fold), or the simulator's model of it.
 */
export type DiagramShowAs = 'crease-pattern' | 'folded' | 'simulated';

/** The ways, in the order every surface offers them. */
export const DIAGRAM_SHOW_AS: readonly DiagramShowAs[] = ['crease-pattern', 'folded', 'simulated'];

/** A crease pattern's render. */
export type DiagramCreasePatternRender = Extract<DiagramCpRender, { mode: 'crease-pattern' }>;

/** The side of the paper whose colour a crease pattern is drawn on. */
export function creasePatternSide(render: DiagramCreasePatternRender): 'front' | 'back' {
  return render.side === 'back' ? 'back' : 'front';
}

/**
 * A crease pattern on the colour of `side`, its turn and Flip creases as they
 * were: the front written as no side at all.
 */
export function withCreasePatternSide(
  render: DiagramCreasePatternRender,
  side: 'front' | 'back'
): DiagramCreasePatternRender {
  return creasePatternRender(render.rotationDeg, side, render.flipCreases === true);
}

/** Whether a crease pattern is drawn turned over, mirrored and its mountains and valleys swapped: Flip creases on, and its back shown. */
export function creasesFlipped(render: DiagramCreasePatternRender): boolean {
  return render.side === 'back' && render.flipCreases === true;
}

/** A crease pattern with Flip creases on or off, its turn and side as they were: off written as nothing. */
export function withCreasesFlipped(
  render: DiagramCreasePatternRender,
  on: boolean
): DiagramCreasePatternRender {
  return creasePatternRender(render.rotationDeg, creasePatternSide(render), on);
}

/** A crease pattern's render, its fields in the order the file writes them, each optional one only when said. */
function creasePatternRender(
  rotationDeg: number,
  side: 'front' | 'back',
  flipCreases: boolean
): DiagramCreasePatternRender {
  return {
    mode: 'crease-pattern',
    rotationDeg,
    ...(side === 'back' ? { side: 'back' as const } : {}),
    ...(flipCreases ? { flipCreases: true as const } : {}),
  };
}

/** A flat fold's render. */
export type DiagramFlatRender = Extract<DiagramCpRender, { mode: 'folded-flat' }>;

/** A step shown as Simulated: the simulator's model at a fold %, from a camera (D19). */
export type DiagramSimulatedRender = Extract<DiagramCpRender, { mode: 'simulated' }>;

/**
 * Whether a render draws its fold in Perspective 3D: a flat fold whose layers
 * are spread connected, presented in perspective. A presentation left behind
 * on a fold now unspread, or spread another way, is not drawn: the step draws
 * as the flat fold it is.
 */
export function drawnInPerspective(render: DiagramCpRender): boolean {
  return (
    render.mode === 'folded-flat' &&
    render.spread?.kind === 'connected' &&
    render.presentation?.kind === 'perspective'
  );
}

/**
 * A flat fold whose layers its Default spread could not spread, as its step
 * keeps it: the spread kept, so the step says it failed and offers another
 * kind, and no presentation, which only a spread drawn is drawn in. With no
 * presentation, the spread is version 1 (`spreadOutOfPerspective`).
 */
export function spreadFailedRender(render: DiagramFlatRender): DiagramFlatRender {
  const { presentation: _presentation, ...kept } = render;
  return kept.spread ? { ...kept, spread: spreadOutOfPerspective(kept.spread) } : kept;
}

/** Whether a step's picture is its fold drawn unspread because its layers could not be spread (`spreadFailed`). */
export function spreadFailedOf(picture: DiagramPicture | null | undefined): boolean {
  return (picture?.kind === 'scene' || picture?.kind === 'asset') && picture.spreadFailed === true;
}

/** How a render shows its pattern. */
export function showAsOf(render: DiagramCpRender): DiagramShowAs {
  switch (render.mode) {
    case 'crease-pattern':
      return 'crease-pattern';
    case 'simulated':
      return 'simulated';
    default:
      return 'folded';
  }
}

/**
 * The face a linked step's fold holds still, as it was captured
 * (`implementation-plans/hold-still-face.md`, build decision 11): `middle`,
 * the middle of its sheet's paper, which a sheet with no picked spot holds;
 * or its sheet's picked spot, `at`, measured from the sheet outline's least
 * corner in pattern units, as the sheet keeps its spot (`HeldSpot.at`), so
 * the two compare exactly and move with the sheet.
 *
 * `own`: a spot picked for this step alone, in its Layer order dialog
 * (`implementation-plans/hold-still-face.md`, P3), measured the same way. It
 * never follows its sheet's spot, so a pick in Edit leaves the step as it is;
 * the step's Held face row puts it back on its sheet's. Only `true` is
 * written: a step without it follows its sheet.
 */
export type DiagramHeldFace =
  'middle' | { readonly at: readonly [number, number]; readonly own?: true };

/** A step drawn from a crease pattern: the open one, which it is linked to (D3), or its own. */
export interface DiagramCpSource {
  kind: 'cp';
  /**
   * The step's own pattern, as the {@link DiagramCpDocumentAsset} that holds
   * it: the step has nothing to do with Edit's. Absent, never null, on a step
   * linked to Edit's pattern. Kept when that asset is gone, since a step
   * without it would read as linked to Edit's. A build without the field
   * carries the step locked, as any source field it has no name for.
   */
  pattern?: string;
  scope: DiagramCpScope;
  /**
   * `foldedSourceFingerprint` over the creases the scope chose, from the same
   * document snapshot the capture used: what link status compares against.
   */
  fingerprint: string;
  /**
   * A folded picture's other half of its link (flat, 3D or simulated): the
   * relative fingerprint over every line its sheet holds, aux lines included,
   * since each draws the sheet's aux lines on its paper while `fingerprint`
   * covers only the lines it folds. The sheet is still found by those
   * (`chooseStepCreases`); this says whether the picture is out of date. Absent
   * for a crease pattern, whose `fingerprint` already covers every line, and
   * for a link saved before the field: it never said, so an aux edit cannot
   * mark it out of date until its next capture writes one, and Refresh is
   * offered on it meanwhile (`drawnLinesUntracked`). A build without the field
   * carries the step locked, as any source field it has no name for.
   */
  drawnFingerprint?: string;
  /** The pattern as it was linked, for the picker and a step whose pattern is gone. */
  thumbnail: SheetThumbnail;
  render: DiagramCpRender;
  /**
   * The pose each other way of showing the pattern last had (D19), so a look
   * at the crease pattern and back brings the folded side, turn and layer
   * order back. Never holds the way the step is shown now; absent when empty.
   */
  remembered?: Partial<Record<DiagramShowAs, DiagramCpRender>>;
  /**
   * The layer order chosen for the step in the Layer order dialog, as the
   * record's compact JSON (`lib/layerOrder/layerOrderRecord.ts`): its
   * constraints and the order shown, never a case number. On the source, so
   * it survives Show as and a switch to 3D; each constrained step carries its
   * own. Absent when the step has none, so a step without one is written as
   * before. A build without the field carries the step locked, as any source
   * field it has no name for, and so does this one a newer build's record.
   */
  layerOrder?: string;
  /**
   * The face its fold holds still (`stepHold.ts`), written by every capture
   * of a link made since held faces: its sheet's, or one picked for the step
   * alone (`own`). Absent on a step captured before: it keeps folding from
   * face 1, its picture as it was, until its sheet's spot is picked, when it
   * shows out of date and a Refresh holds that spot. Its turn, side and layer
   * order are relative to it. A build without the field carries the step
   * locked, as any source field it has no name for.
   */
  held?: DiagramHeldFace;
}

/**
 * Which state of a Fold step a picture shows (fold-workspace plan D17): the
 * state the step folds from, with what the step does drawn on it, as a
 * References card shows its step (`before`); or the state it lands, as the
 * Finished card shows the end (`after`).
 */
export type DiagramFoldMoment = 'before' | 'after';

export const DIAGRAM_FOLD_MOMENTS: readonly DiagramFoldMoment[] = ['before', 'after'];

/**
 * A step drawn from a step of a Fold sequence, and linked to it (plan D17).
 *
 * The link names the step by its ids, which the Fold document owns and never
 * reassigns (its steps are an append-only tree), and remembers two digests,
 * one role each: `path`, the step's `fh1:` — its path's identity — and
 * `state`, the `fs1:` of the state the picture shows, which alone says whether
 * the picture still shows it. `engine` is the Fold engine's version that
 * captured it, for diagnostics only: a new engine that lands the same state
 * leaves the link current.
 *
 * Its pose is a linked pattern's (`posedRenderOf`), in two of its ways: the
 * crease pattern of the step, or its flat folded form — its layer order is
 * the sequence's, never a choice, so `foldCase` is always 1. A fold's `side`
 * is the paper's as Fold shows it: `front` is the model as the sequence's
 * view has it, `back` the same model turned over.
 *
 * A link may name a run of steps drawn as one (`through`): precreases and
 * their mirror images — a precrease and a Repeat of it on the other side, or
 * two precreases that mirror each other — which a book draws on one picture
 * (`diagram/fold/foldPrecreaseMerge.ts`). `step` is then the run's first
 * step and `through` its last, always `before`: the picture is the state the
 * first folds from, the marks every step's. `path` is the last step's `fh1`,
 * which names every step above it, so a change to any of them is a change to
 * the link; `state` is still the state shown. A single step has no
 * `through`, and reads as it always did.
 */
export interface DiagramFoldStepSource {
  kind: 'fold-step';
  /** The sequence, `fold-<uuid>`. */
  sequence: string;
  /** The step whose fold the picture shows — a run's first — `fstep-<uuid>`. */
  step: string;
  /** A run's last step, when the picture draws more than one; absent for one step. */
  through?: string;
  moment: DiagramFoldMoment;
  /** The step's path as captured — a run's last step's: `fh1:…`. */
  path: string;
  /** The state shown as captured: `fs1:…`. */
  state: string;
  /** The Fold engine's version that captured it; diagnostic only. */
  engine: number;
  /** The step's crease pattern as it was linked, for the card and a step whose sequence is gone. */
  thumbnail: SheetThumbnail;
  /**
   * A crease pattern, a flat fold (`foldCase` 1) of a flat state, or a 3D
   * state in 3D (`folded-3d`: its camera, side and spatial spread, as a
   * linked pattern's); never simulated.
   */
  render: DiagramCpRender;
  /** The pose the other way of showing it last had, as a linked pattern's (D19); absent when empty. */
  remembered?: Partial<Record<DiagramShowAs, DiagramCpRender>>;
  /**
   * The step's generated sentence as it was pulled (XML-clean): while the
   * step's instruction still equals it the words are Fold's, and a refresh
   * that words the step otherwise brings its own; edited, they are the
   * reader's. Absent for a step whose fold says nothing (the flat sheet).
   */
  sentence?: string;
}

/** The last Fold step a link draws: a run's last (`through`), or its one step. */
export function lastFoldStepOf(source: Pick<DiagramFoldStepSource, 'step' | 'through'>): string {
  return source.through ?? source.step;
}

/** The ways a Fold step is shown: its crease pattern or its folded form, never simulated. */
export const DIAGRAM_FOLD_SHOW_AS: readonly DiagramShowAs[] = ['crease-pattern', 'folded'];

/**
 * A source whose picture is captured in a pose (D5, D19): a linked pattern
 * shown as its creases, folded or simulated, or a Fold step shown as its
 * crease pattern or folded. Its `render` is the pose and `remembered` the one
 * each other way last had, so every pose verb, Show as, the spread a new pose
 * starts from, the carry of marks and how its picture is measured read one
 * shape, whatever made the picture.
 */
export type DiagramPosedSource = DiagramCpSource | DiagramFoldStepSource;

/** Whether a source is captured in a pose ({@link DiagramPosedSource}). */
export function isPosedSource(
  source: DiagramStepSource | null | undefined
): source is DiagramPosedSource {
  return source?.kind === 'cp' || source?.kind === 'fold-step';
}

/** A crease pattern the step owns: nothing about it is asked of Edit. */
export type DiagramOwnedCpSource = DiagramCpSource & { readonly pattern: string };

/** A crease pattern linked to the one open in Edit. */
export type DiagramEditCpSource = DiagramCpSource & { readonly pattern?: undefined };

/** Whether a step's pattern is its own, kept in the file ({@link DiagramCpSource.pattern}). */
export function ownsPattern(
  source: DiagramStepSource | null | undefined
): source is DiagramOwnedCpSource {
  return source?.kind === 'cp' && source.pattern !== undefined;
}

/**
 * Whether a step is linked to a region of Edit's pattern: the only steps whose
 * status, verbs and captures may read what is open there.
 */
export function isEditLink(
  source: DiagramStepSource | null | undefined
): source is DiagramEditCpSource {
  return source?.kind === 'cp' && source.pattern === undefined;
}

/**
 * The pose a step's source is captured in: the one seam every pose reader
 * goes through, so a source that is not a region of Edit's pattern shares
 * them. Null for a source with no pose — an upload, a References card.
 */
export function posedRenderOf(
  source: DiagramStepSource | null | undefined
): DiagramCpRender | null {
  return isPosedSource(source) ? source.render : null;
}

/**
 * The pose to show a linked pattern in, as `way` (D19): the one it is shown in
 * now when that is the way, else the one that way last had, else that way's
 * start — a crease pattern or a flat fold lying as the step lies now, from the
 * front at the first layer order. A flat fold's back at a turn is its front at
 * the opposite turn, mirrored (Turn Over, 12d), so its front's turn is the one
 * carried, and so is a crease pattern's turned over (Flip creases); a crease
 * pattern's back alone is only its paper's colour, so its own turn
 * is. A flat fold asked of creases that fold in 3D becomes the 3D one where it
 * is captured (`renderForRoute`). A flat fold started here, not
 * remembered, has its layers spread by `spread` (13g: on by default — the
 * nearest earlier step's, `spreadStartsFor`); one remembered keeps its own.
 */
export function renderToShowAs(
  source: Pick<DiagramPosedSource, 'render' | 'remembered'>,
  way: DiagramShowAs,
  spread?: DiagramLayerSpread
): DiagramCpRender {
  const { render } = source;
  if (showAsOf(render) === way && render.mode !== 'defox') return render;
  const kept = source.remembered?.[way];
  if (kept && showAsOf(kept) === way && kept.mode !== 'simulated' && kept.mode !== 'defox')
    return kept;
  // Back to Simulated from another way: its camera and Folded layer order are
  // kept, its picture rebuilt at 0%, the one fold % a picture can be taken at
  // without Pose.
  if (way === 'simulated') {
    const last = kept?.mode === 'simulated' ? kept : null;
    return {
      mode: 'simulated',
      foldPercent: 0,
      view: last?.view ?? DEFAULT_SIMULATED_VIEW,
      ...(last?.foldedOrder ? { foldedOrder: true as const } : {}),
    };
  }
  const turnedOver =
    (render.mode === 'crease-pattern' && creasesFlipped(render)) ||
    (render.mode === 'folded-flat' && render.side === 'back');
  const turn =
    render.mode === 'crease-pattern' || render.mode === 'folded-flat'
      ? turnedOver
        ? (360 - render.rotationDeg) % 360
        : render.rotationDeg
      : 0;
  return way === 'crease-pattern'
    ? { mode: 'crease-pattern', rotationDeg: turn }
    : {
        mode: 'folded-flat',
        side: 'front',
        rotationDeg: turn,
        foldCase: 1,
        ...(spread ? { spread } : {}),
      };
}

/**
 * `after`, a new capture's source, keeping what the step's source before it
 * remembered and, when the way it is shown changes, the pose it had (D19).
 */
export function withRememberedPoses<S extends DiagramPosedSource>(
  before: DiagramStepSource | null,
  after: S
): S {
  const { remembered: _ignored, ...rest } = after;
  // Only a pose of the same kind of source is the same picture's other way, and Edit's pattern is not the step's own.
  const same =
    isPosedSource(before) &&
    before.kind === after.kind &&
    ownsPattern(before) === ownsPattern(after)
      ? before
      : null;
  const kept: Partial<Record<DiagramShowAs, DiagramCpRender>> = same ? { ...same.remembered } : {};
  if (same && showAsOf(same.render) !== showAsOf(after.render)) {
    kept[showAsOf(same.render)] = rememberedRender(same.render);
  }
  delete kept[showAsOf(after.render)];
  return (Object.keys(kept).length > 0 ? { ...rest, remembered: kept } : rest) as S;
}

/**
 * A render as a source remembers it: a simulated one without its shape, since
 * coming back to Simulated keeps only its camera and Folded layer order
 * (`renderToShowAs`).
 */
function rememberedRender(render: DiagramCpRender): DiagramCpRender {
  if (render.mode !== 'simulated' || !render.shape) return render;
  const { shape: _shape, ...kept } = render;
  return kept;
}

/** The planner settings a References plan was made with (D6): what made its steps the ones they are. */
export interface ReferencesPlanSettings {
  precreaseGrid: boolean;
  gridWhereNeeded: boolean;
  allowDanglingFolds: boolean;
  mergeSymmetricSteps: boolean;
}

/**
 * A step sent from References (D6): one card of its strip, kept as it was
 * drawn, with where it came from.
 *
 * The picture never follows the pattern. Planning a sheet again costs seconds
 * to minutes and need not give the same step, so the link only says whether
 * the sheet changed since the step was sent, and leads back to References.
 */
export interface DiagramReferencesSource {
  kind: 'references-step';
  /** The sheet, by its rim, in the segmentation every link is made in (D3). */
  region: RegionReference;
  /**
   * `foldedSourceFingerprint` over every line inside the sheet when the step
   * was sent: what link status compares. Null when the sheet was not found in
   * the segmentation to fingerprint, so its changes cannot be told.
   */
  fingerprint: string | null;
  /** The sheet as it was sent, for the card and the Step pane. */
  thumbnail: SheetThumbnail;
  /** A Find answer's step, or a card of the planner's sequence. */
  mode: 'sequence' | 'find';
  /** The planner settings a sequence card was planned under; null in Find. */
  settings: ReferencesPlanSettings | null;
  /** The number the strip printed on the card; null for a turn-over or the ending. */
  card: number | null;
  /** The plan step's line `n · p = d`, in the planner's unit frame; null for a card that folds none. */
  line: { n: [number, number]; d: number } | null;
  /** The side of the paper the card showed: what Reset Pose returns to. */
  side: 'front' | 'back';
  /**
   * The plan a card pulled from the References browser came from: its plan
   * cache key, as one string (`referencesPlanCacheKeyId`). Absent for a
   * Find answer, and on a step sent before the browser.
   */
  plan?: string;
  /**
   * The construction the card folds by, when its step offers more than one
   * way (`waySignature`): which of them the step shows.
   */
  way?: string;
  /**
   * The card's own sentence as it was pulled (XML-clean, as a step's text is
   * kept). While the step's instruction still equals it the words are the
   * card's, and a card replacing it brings its own; edited, they are the
   * reader's. Absent on a step sent before the browser.
   */
  sentence?: string;
  /**
   * Which of the card's marks were pulled (17d): its letters and its
   * reference lines, as the browser's Show menu had them. A Replace opens the
   * browser on them, and another way is pulled with them. Absent on a step
   * pulled before marks were lifted, which pulled every mark.
   */
  marks?: { letters: boolean; highlights: boolean };
}

/**
 * Where a step's picture comes from. The variants arrive with the phases that
 * build them, and a source this build does not know makes the step an
 * unknown, locked one (see {@link DiagramStep.unknown}).
 */
export type DiagramStepSource =
  DiagramUploadSource | DiagramCpSource | DiagramReferencesSource | DiagramFoldStepSource;

/**
 * A picture held in the assets table: an upload, or (from Phase 3) a capture
 * too large to keep inline. `key` names the picture, for the paint cache and
 * for telling whether annotations were drawn on it.
 */
export interface DiagramAssetPicture {
  kind: 'asset';
  /** Captured image rectangle in scene coordinates: x, y, width, height.
   * Retains the live camera framing when a large capture falls back to raster. */
  sceneFrame?: [number, number, number, number];
  assetId: string;
  /**
   * Picture px per crease-pattern unit, for a capture kept as a bitmap, for
   * one shared scale across a page (D10); null for an upload, whose paper's
   * size is unknown.
   */
  paperScale: number | null;
  /**
   * For a capture kept as a bitmap, the drawn style it was drawn in
   * (`diagramStyleKey`): a bitmap cannot be re-inked, so a change of style
   * makes it out of date. Absent for an upload.
   */
  styleKey?: string;
  key: string;
  /** A capture of a fold whose layers could not be spread, as a scene's ({@link DiagramScenePicture.spreadFailed}). */
  spreadFailed?: true;
}

/**
 * A captured picture as a paper scene (D2): a crease pattern, a flat folded
 * model or a 3D one, drawn in the diagram's pens when it is painted. Stored as
 * one compact string, hidden items already dropped.
 */
export interface DiagramScenePicture {
  kind: 'scene';
  /** The `PaperScene`, as JSON: inert, validated on load (markup dropped). */
  sceneJson: string;
  /** Scene px per crease-pattern unit, for one shared scale across a page (D10); null when unknown. */
  paperScale: number | null;
  /** For a 3D capture, the style its light was baked under (`folded3dSceneStyleKey`); null otherwise. */
  styleKey: string | null;
  key: string;
  /**
   * A flat fold's faces on the paper, as an enlarged step anchors its frame
   * to them (Revision 2): a {@link DiagramPaperFaces} as one string of compact
   * JSON, as `sceneJson` is a scene — written pretty-printed as a value it
   * would be a line per number. Written by flat captures only; absent on a
   * capture made before it, which anchors nothing until it is refreshed.
   */
  paperFaces?: string;
  /**
   * Set when its render asks the layers spread by Default and they could not
   * be — the solve over a resource limit, out of time, the worker gone — so
   * this is the fold drawn unspread, as with no spread at all: the step keeps
   * its spread to say so, and to offer another kind. Written only then; a
   * capture that spreads them leaves it behind with the picture it was for.
   */
  spreadFailed?: true;
}

/**
 * A flat fold's faces as anchoring an enlarged step's frame needs them
 * (Revision 2), each wireframe point once. Paper coordinates are pattern
 * units about the centre of the paper's box, shared by every step of one
 * paper; the unspread picture is the step's picture as its pose draws it
 * (side, turn, case) with no spread, in scene px. A point's drawn place is
 * never stored: with a spread on it is in the stored scene, each face whole
 * there, and with none it is its unspread place.
 */
export interface DiagramPaperFaces {
  /** Per point: its place on the paper, then on the unspread picture. */
  points: [number, number, number, number][];
  /**
   * Per face, in the kernel's face order (the `face` the stored scene's face
   * items carry): its corners as indices into `points`, in its outline's
   * order; empty for a face the kernel could not name on the paper.
   */
  rings: number[][];
  /** Per face: the longest chain of display layers stacked over its own as the picture is seen (`layerLevels`); the greatest is backmost. */
  levels: number[];
  /** Render triangles, per face, as indices into that face's ring. */
  triangles?: [number, number, number][][];
  /** Whole projected rings, separate from the visible clipped pieces. */
  drawn?: [number, number][][];
  /**
   * Each face's own aux creases (the kernel's `aux_lines`, Revision 3,
   * R3-16b B), on the unspread picture as `points`' last two are:
   * `[face, ax, ay, bx, by, ends]`, `ends` saying which of its ends retreats
   * under erode as the picture's own creases do — 1 the first, 2 the second,
   * 3 both. What an x-ray's window draws on the faces it shows: the stored
   * scene has only the creases of the faces that show, where they show.
   * Absent on a capture made before they were kept.
   */
  creases?: DiagramPaperCrease[];
}

/** One of {@link DiagramPaperFaces.creases}: `[face, ax, ay, bx, by, ends]`. */
export type DiagramPaperCrease = [number, number, number, number, number, number];

/**
 * A fold with no layer order (D4): the kernel's transparent development, which
 * has no paper scene, as our own SVG — sanitized at capture and on load.
 */
export interface DiagramFixedPicture {
  kind: 'fixed';
  svg: string;
  widthPx: number;
  heightPx: number;
  key: string;
}

/**
 * A References card's picture (D6): its step diagram in the planner's unit
 * frame, painted afresh at every size so its marks keep their weight.
 */
export interface DiagramStepDiagramPicture {
  kind: 'step-diagram';
  model: StepDiagramModel;
  /** Seen from the paper's back: x reflected about the sheet, every fold named from that side. */
  mirrored: boolean;
  key: string;
}

/** A step's captured picture. Variants arrive with their phases, as sources do. */
export type DiagramPicture =
  DiagramAssetPicture | DiagramScenePicture | DiagramFixedPicture | DiagramStepDiagramPicture;

/**
 * What an annotation draws (D8): a fold arrow — kept (valley, mountain) or
 * made and unfolded — a push, a white arrow, the turn-over and rotate glyphs,
 * a crease line in the diagram's pens, a solid line in a colour of its own,
 * as References draws the lines a step lines up against (17a), a label, a
 * circle round a point, as
 * References rings one, a right angle marked in a corner, and a callout: a
 * line from a point to a box of words, as diagrams say "repeat behind" — an
 * angle marked halved, as a bisector's equal angles are (15b), a pleat
 * arrow, its shaft a lightning bolt, as diagrams mark a crimp or a pleat (15c),
 * a close-up: a ring round an area of the picture and a larger one beside
 * it, the area drawn again inside it at a larger size (15f), and equal
 * divisions: a line set off from a line of the picture, cut into equal parts
 * by strokes across it, each part ticked, as a draftsman's dimension is
 * (Revision 2), and an enlarge area: a circle or a rounded rectangle marking
 * what a later step may show enlarged (Revision 2), a star, filled or
 * outlined, naming a point, an eye, in profile, saying where the next view
 * is from, and an oval or a rectangle, an outline round an area of any size
 * and proportion, as a diagram rings the places a repeat applies to, and an
 * x-ray: a circular window cut into a flat fold's picture, inside which its
 * top layers at one point are taken away and the faces beneath drawn in
 * their side's colour with their edges (Revision 3), and a repeat arrow: a
 * short arrow with a wide open head and a stroke across its stem for each
 * time a step is repeated, as Harbin's repeat symbol is — drawing one changes
 * no other step.
 */
export type DiagramAnnotationKind =
  | 'valley-arrow'
  | 'mountain-arrow'
  | 'fold-unfold-arrow'
  | 'pleat-arrow'
  | 'push-arrow'
  | 'white-arrow'
  /**
   * Repeat the step (Harbin's symbol, after Lang's conventions): a short
   * arrow toward where it is repeated, its head a wide open V, a stroke
   * across its stem for each time.
   */
  | 'repeat-arrow'
  | 'turn-over'
  | 'rotate'
  | 'valley-line'
  | 'mountain-line'
  | 'hidden-line'
  /**
   * The rest of a partial precrease's fold, not creased — a pinch's line across
   * the paper it would fold — dotted, as diagrams draw it: a Fold step's mark,
   * never a tool's.
   */
  | 'uncreased-line'
  | 'solid-line'
  | 'label'
  | 'circle'
  | 'right-angle'
  | 'callout'
  | 'angle-mark'
  | 'divisions'
  | 'close-up'
  | 'zoom'
  | 'star'
  | 'eye'
  | 'oval'
  | 'rectangle'
  | 'x-ray'
  /**
   * A shade: a translucent tone over an area of the picture — the part a sink
   * pushes in, a flap to squash — laid by its corners, under every other mark.
   */
  | 'shade';

/**
 * How an enlarged step draws its frame (Revision 2): only where it crosses
 * paper (look 1), or all of it (look 2).
 */
export type DiagramZoomEdge = 'cut' | 'whole';

/** An enlarge area's, or an enlarged step's frame's, shape: a circle, or a rectangle with rounded corners. */
export type DiagramZoomShape = 'circle' | 'rounded';

/**
 * A circle or a rounded rectangle, centred on `centre` and turned clockwise
 * by `angle` degrees: exactly one of `radius` and `size`. In whatever units
 * it is held in — a step's picture units, or the paper's.
 */
export interface DiagramZoomOutline {
  centre: [number, number];
  /** A circle's radius. */
  radius?: number;
  /** A rounded rectangle's width and height. */
  size?: [number, number];
  /** Degrees clockwise; unsaid, 0. */
  angle?: number;
}

/**
 * An enlarged step (Revision 2): it shows a frame of its own picture,
 * captured from an earlier step at one moment and its own from then on.
 */
export interface DiagramStepZoom {
  /**
   * Provenance only: the id of the area it was captured from, directly or
   * through an enlarged step. Never read to draw.
   */
  from: string;
  shape: DiagramZoomShape;
  /**
   * The frame in this step's picture units, as drawn (onto its spread). The
   * step's marks are in the units of its upright box, the window: the window
   * is its frame. On a step with no picture yet (seeded empty), the source's
   * frame copied in picture units: what its first picture shows when the
   * imprint cannot land there.
   */
  frame?: DiagramZoomOutline;
  /**
   * The frame on the paper, in paper coordinates, and `on`, the anchor's
   * point on the paper; `picked` when the anchor was picked. Absent where the
   * capture had no faces to imprint through. A step with no faces of its own
   * keeps the one it was captured with, for a picture with faces to land —
   * until its frame is set by hand, which then is the frame.
   */
  imprint?: DiagramZoomOutline & { on: [number, number]; picked?: true };
  /** As an area's: that many times the area as it prints, 1.25–6; unsaid, Fill. */
  scale?: number;
  /** As an area's: unsaid, the shape's own. */
  edge?: DiagramZoomEdge;
  /**
   * The area as it was when this step's frame was captured from it (review
   * fix 4): what says the step is out of date once the area is moved,
   * resized, reshaped, re-anchored, or given another Size or Edge by hand
   * (`zoom/areaStatus.ts`). Unsaid in a file written before it: such a step
   * is given one at the first hand edit of its area (`zoom/areaRecord.ts`).
   */
  areaWas?: DiagramZoomAreaWas;
}

/**
 * An enlarge area as an enlarged step captured it (review fix 4): the step
 * it was on — which names it once it is deleted — its outline there, in that
 * step's picture units, a picked anchor, on the paper, and its Size and Edge,
 * which the capture copied: a step whose own differ set them itself, and
 * Update keeps them. Unsaid, as on the area: Fill, and the shape's own.
 */
export interface DiagramZoomAreaWas {
  stepId: string;
  outline: DiagramZoomOutline;
  anchor?: [number, number];
  scale?: number;
  edge?: DiagramZoomEdge;
}

/**
 * A step placed by hand on the printed pages
 * (`implementation-plans/diagram-page-overrides.md`): every field optional,
 * and absent means where the layout puts it. Offsets are print mm, to a tenth
 * (`stepPlace.ts`), and one of none is never kept.
 */
export interface DiagramStepPlace {
  /**
   * The whole step, away from its cell, mm, in the page's reading terms:
   * `along` its row's reading direction (right on a row read left to right,
   * left on one read right to left), and `across` always down the page.
   * Kept only while the step keeps its place: its cell on a grid, its page,
   * band and place along the band in the flow (`pages/stepPlaces.ts`,
   * `pages/repackedFrames.ts`).
   */
  frame?: [along: number, across: number];
  /** Each part away from where the layout puts it in the frame: mm, on the page's axes (+x right, +y down). */
  number?: [dx: number, dy: number];
  picture?: [dx: number, dy: number];
  text?: [dx: number, dy: number];
  /**
   * The picture's scale, pinned, in the measure Fit each sizes its kind of
   * picture by: mm per pattern unit for one that knows its paper, its
   * frame's longer side in mm for one that is fitted. A pin of the other
   * kind than the picture is now sleeps, kept until a picture of its kind
   * comes back. Finite and above zero.
   */
  scale?: DiagramPlaceScale;
  /**
   * The caption's measure, pinned: the width its lines are set at, mm, to a
   * tenth (`implementation-plans/diagram-caption-resize.md`). Its height is
   * always its text's. Not structure: a flow page holding its arrangement
   * keeps it, and a re-pack sizes the step's box for it. Finite and above
   * zero; how wide it may print is the layout's to hold.
   */
  textWidth?: number;
}

/** A pinned scale ({@link DiagramStepPlace.scale}): the `PictureMeasure` the layout passes around. */
export type DiagramPlaceScale = { mmPerUnit: number } | { frameMm: number };

/** A part of a step that can be moved by hand: the frame carries the others. */
export type DiagramPlaceOffset = 'frame' | 'number' | 'picture' | 'text';

/**
 * What a reset of a step's placement clears: one offset — the text's with
 * the caption's pinned width — the pinned scale, the pinned caption width
 * alone (`textWidth`), every offset (`position`), or the lot (`all`), which
 * drops a newer build's record too.
 */
export type DiagramPlaceReset = DiagramPlaceOffset | 'scale' | 'textWidth' | 'position' | 'all';

/**
 * How many ticks an equality mark draws: across each half of an angle mark,
 * on each part of equal divisions. A second set of equal angles or parts in a
 * step takes two.
 */
export type DiagramTicks = 1 | 2 | 3;

/** How many Zs a pleat arrow's shaft has: a crimp's one, a pleat's two, up to five. */
export type DiagramPleatKinks = 1 | 2 | 3 | 4 | 5;

/**
 * The ends of a mark that lie behind a flap (15e), and for each how many of
 * the layers at that end are over it, the top one first; an end not named
 * is in front. A circle's one end is its centre, `from`.
 */
export interface DiagramBehind {
  from?: number;
  to?: number;
}

/**
 * How deep in the folds a mark goes at each end, from one (`markDepth.ts`); an
 * end not named is in front. A line and a circle have one Depth, `from`.
 */
export interface DiagramUnder {
  from?: number;
  to?: number;
  /** A fold, white or solid arrow left out where it is under the paper, rather than dotted. */
  hidden?: true;
  /**
   * A valley or mountain line dotted in its own pen where it is under the
   * paper. Unsaid, in the edges': one saved before it could say. Only ever
   * written true.
   */
  ownPen?: true;
}

/**
 * How a valley, mountain or fold-and-unfold arrow is hooked: `true`, its
 * kind's own hook; `tip`, a loop over the tip of the paper it starts on.
 */
export type DiagramFoldArrowHook = true | 'tip';

/** An end of a line: `from` or `to`. */
export type DiagramLineEnd = 'from' | 'to';

/**
 * How a valley or mountain line too short to show its pattern runs on
 * (`foldLineRunOn.ts`): how far past each end it may, in lengths of the line
 * itself — which a move that turns or scales the picture leaves true — and
 * the end it runs on past alone, where there is one. What it lacks goes half
 * past each end, or with `first` all past that end — unless the other end
 * has room for its half where it is drawn, and then half past each after all.
 * No end takes what another has no room for: an end whose room runs out runs
 * on as far as it goes, and the line is that much shorter. Every drawing also
 * passes each arrowhead beside it no nearer than 0.4 mm as it draws it, and
 * stops 1.5 mm short of one in its way (`runOnHeads.ts`).
 */
export interface DiagramLineRunOn {
  /** How far past `from` it may run on, in lengths of the line. */
  from: number;
  /** How far past `to` it may run on, in lengths of the line. */
  to: number;
  /**
   * The end on blank page, where the other end opens onto the model: all the
   * line lacks goes past it, as far as its room goes, and none past the other
   * end, whose room is then how far its page stays blank. Unsaid: half past
   * each end.
   */
  first?: DiagramLineEnd;
}

/**
 * How far, and which way, a rotate glyph turns the model: a turn's rotation
 * (`lib/steps/turn.ts`) — one of the presets, or an angle of the author's own
 * (`diagramRotation.ts`), written `{ degrees, direction }` (`diagramFile.ts`).
 */
export type DiagramRotation = TurnRotation;

/**
 * A node of a shaped arrow's path, in picture units like everything else an
 * annotation holds — handles too, as points rather than offsets, so any move
 * of the picture carries them by mapping each point and a mirror needs
 * nothing turned over.
 *
 * The segment from one node to the next is the cubic Bézier through the
 * first's `at` and `out` and the second's `in` and `at`; a handle left out
 * lies on its node. The tail has no `in` and the tip no `out`. A node is
 * smooth — its two handles kept in line as they are edited — unless it is a
 * `corner`; that is a rule of editing, never of reading.
 */
export interface DiagramPathNode {
  at: [number, number];
  in?: [number, number];
  out?: [number, number];
  type?: 'corner';
}

/**
 * A mark drawn on a step's picture (D8), in **picture units**: the origin at
 * the top-left of the picture's frame, y down, one unit the frame's longer
 * side. The frame is the posed picture's bounds — a References step's, its
 * sheet — so a mark stays on what it points at whatever size the picture is
 * drawn. It is compiled into the step-diagram vocabulary each time it is
 * painted (`annotate/annotationPrimitives.ts`), at the size it is painted at.
 */
export interface KnownDiagramAnnotation {
  /** `annotation-<uuid>`. */
  id: string;
  kind: DiagramAnnotationKind;
  /**
   * Where it starts: an arrow's tail, a line's end, a glyph's centre, a
   * label's anchor — its centre, or the point its words hang off (17b,
   * `offsetPt`) — a right angle's corner, the point a callout marks, an angle
   * mark's vertex, one end of the line equal divisions measure.
   */
  from: [number, number];
  /**
   * Where it ends: an arrow's tip, the middle of a callout's box; `from` again
   * for a glyph or a label; for a right angle, a point along the diagonal into
   * the angle — only its direction is read; for an angle mark, a point along
   * its first arm — only its direction is read; for equal divisions, the
   * measured line's other end.
   */
  to: [number, number];
  /** An angle mark's second arm: a point along it, only its direction read (15b). */
  other?: [number, number];
  /**
   * A shade's corners, in order round it: 3 to 64 (`MAX_SHADE_CORNERS`),
   * always written, the first at `from` (`to` is `from` again). The area they
   * close is what it tones.
   */
  points?: [number, number][];
  /** An angle mark's ticks across each half, or equal divisions' on each part; one when unsaid (15b, Revision 2). */
  ticks?: DiagramTicks;
  /** Equal-angle indicator radius in printed millimetres; absent keeps its original size. */
  radiusMm?: number;
  /** An equal-angle indicator kept in Layers but omitted from the drawing. */
  hidden?: true;
  /** A pleat arrow's Zs; one when unsaid (15c). */
  kinks?: DiagramPleatKinks;
  /** How many times a repeat arrow says its step is repeated, a stroke across its stem for each; one when unsaid. */
  repeats?: number;
  /**
   * A pleat arrow whose Zs step to the left of the way it points, as the
   * picture shows it; unsaid, to the right (15c). Equal divisions whose line
   * lies to the left of the way from `from` to `to` runs; unsaid, to the
   * right. Only ever written true.
   */
  mirrored?: true;
  /** How many equal parts equal divisions cut their line into: 2 to 32, always written (Revision 2). */
  parts?: number;
  /**
   * How far equal divisions' line is set off the line they measure, in
   * millimetres as it prints — the first print length a mark stores — 0 to
   * 15, always written: at 0 it lies on it (Revision 2).
   */
  offset?: number;
  /** Equal divisions that print their count beside their line; unsaid, they do not. Only ever written true. */
  numbered?: true;
  /**
   * Equal divisions whose dividers between their ends are short strokes
   * across their line, 1.65 mm either side, rather than run to the line they
   * measure, where they would draw over the fold they locate (Revision 3,
   * R3-1 A, R3-2 A); unsaid, every divider runs there. Only ever written true.
   */
  shortDividers?: true;
  /**
   * How deep a fold, pleat, white or solid arrow, a valley, mountain or solid
   * line, or a circle goes in the folds: dotted where it is under the paper, on
   * a flat fold, the one picture that knows its layers. Unsaid, in front.
   */
  under?: DiagramUnder;
  /**
   * What `under` was before it: the ends that lie behind a flap (15e), dotted
   * from each until they come out from under it. Read, and drawn as it was;
   * a mark whose Depth is set has `under` instead.
   */
  behind?: DiagramBehind;
  /**
   * A fold arrow's arc: its sagitta as a share of its chord, positive bulging
   * to the left of its travel as the page shows it. Flip arc negates it.
   * Absent on an arrow shaped by hand, which has a `path` instead — unless it
   * is hooked, whose side it keeps for Reset Shape.
   */
  bend?: number;
  /**
   * A valley, mountain or fold-and-unfold arrow drawn hooked
   * (`hookedArrowGeometry.ts`): a valley fold's with a loop at its tail, out
   * past the tail and back beside it, then on to its tip; a fold-and-unfold
   * arrow's with a smaller loop of its own, over the tip it starts on, its
   * return coming back up beside it; a mountain fold's as a U round the edge
   * of the paper that goes behind, its tip tucked under that edge. Worked out
   * from its two ends and its side — the sign of `bend` — every time it is
   * drawn, so nothing else is stored. Shaped by hand it has a `path` too, and
   * keeps its `bend`, so Reset Shape brings the hook back. Unsaid, an arc, as
   * every fold arrow was before the choice. `tip`: a loop over the tip of the
   * paper it starts on instead of its kind's own hook, as a mountain fold of a
   * tip is drawn — out past the tip, round over it, and back across the paper
   * to where the tip lands.
   */
  hook?: DiagramFoldArrowHook;
  /**
   * The tip of the paper a mountain fold's U stands on (`hook: true`), in
   * picture units: a tip the fold takes across the model, its tail on one
   * edge beside it and its tip just under the other. With it, the U is drawn
   * at its print size wherever it is drawn: its ends slide along the lines
   * from this tip through `from` and `to`, which are its ends as the canvas
   * draws them, to where its arch rises above the tip as far as they lie
   * apart (`standingHookEnds`). Laid by the Fold import only where the tip's
   * edges run straight as deep as the smallest print needs. Moving either end
   * drops it, the arrow a plain U between the ends the canvas showed; moving,
   * turning or mirroring the whole arrow takes it along; Arc drops it with the
   * hook. Unsaid, a U is drawn between its ends as they are, as every U was
   * before it.
   */
  standsOn?: [number, number];
  /**
   * A valley or mountain line too short to show its pattern at the smallest
   * print (`foldLineRunOn.ts`): how it runs on past its ends. Every drawing
   * lengthens it, at the size it prints, toward two whole cycles of its pen's
   * dash, as far as its ends have the room. Unsaid, drawn between its ends.
   */
  runsOn?: DiagramLineRunOn;
  /**
   * A fold arrow shaped by hand (Edit Path): its nodes, tail first, at least
   * two, the first at `from` and the last at `to`. Written only once an arrow
   * is reshaped; an arrow that never was keeps its exact arc (`bend`). A
   * white arrow always has one: it is laid straight, and shaped from there.
   */
  path?: DiagramPathNode[];
  /**
   * A fold-and-unfold arrow's return shaped by hand (Edit Path), as a path of
   * its own: from the tip — its first node where `path`'s last is, carrying
   * the return's first handle — back to beside the tail, where its head is.
   * Only with `path`: the arrow's first edit writes both, the return as it
   * was drawn, and each half is edited on its own after. Absent (an older
   * file's path), the return is derived from the path where it is drawn, and
   * follows it until the arrow's next edit writes it.
   */
  back?: DiagramPathNode[];
  /**
   * A fold or pleat arrow whose head keeps its full size however short the
   * arrow is — and a fold-and-unfold arrow's return its full opening beside
   * the mark. Unsaid, both shrink with a short arrow, capped at a share of
   * its length, as every arrow did before the choice: so a diagram saved
   * then draws as it did. Every arrow the Diagram draws from now on is laid
   * with it (`createAnnotation`); a mark lifted from a References card is
   * not, so it still draws as the card does. Only ever written true.
   */
  constantHead?: true;
  /**
   * A fold-and-unfold arrow's return drawn beside the arrow, from the same
   * turn to the same place beside the tail: an arc's turning as the arc does,
   * rather than bowing wider; a looped arrow's bowed less than the usual
   * one. Laid by the Fold import on a return that would otherwise run along
   * an edge of the paper (`foldArrowLooks.ts`, rule 12, round 7). Unsaid, the
   * return is drawn as every return was before. Only ever written true; a
   * path shaped by hand draws its own return.
   */
  tightReturn?: true;
  /**
   * A fold-and-unfold arrow whose stroke starts at its tail, or where it
   * leaves the ring its tail is in. Unsaid, it starts a ring's radius in,
   * ring or no ring, leaving a gap at a tail with no ring: so a diagram saved
   * before draws as it did, and a mark lifted from a References card draws as
   * the card does. Every fold-and-unfold arrow the Diagram draws from now on
   * is laid with it (`createAnnotation`). Only ever written true.
   */
  fromTail?: true;
  /**
   * A push arrow drawn as a glyph of a fixed print size pointing at `to`, the
   * point it pushes, the way `from` → `to` runs — `from` is read only for its
   * direction: `fishtail`, Lang's short hollow arrow whose shaft flares into
   * two tail points with a notch between them (Zach's pick, 2026-12-16).
   * Unsaid, the straight arrow with a cleft tail stretched from `from` to
   * `to`, as every push arrow was before the choice: so a diagram saved then
   * draws as it did. Every push arrow the Diagram lays from now on is a
   * fishtail (`createAnnotation`), Annotate's and a Fold step's; a sink a
   * Fold step brings is pushed with a Solid Arrow instead (`sinkArrowOf`).
   */
  look?: PushArrowLook;
  /** A white arrow's width: one of three print sizes, in ink, as every mark's is (decision 14). */
  width?: DiagramWhiteArrowWidth;
  /** A white arrow's tail: drawn to a point, cut square, or cleft in a V. */
  tail?: WhiteArrowTail;
  /**
   * A white arrow filled with the arrow's ink: a solid arrow (15d). Unsaid, it
   * is filled with the page's white, as every white arrow was before.
   */
  fill?: 'black';
  /**
   * A close-up's area (15f): the radius of the ring round it, in picture
   * units. Its centre is `from`; the close-up's is `to`. An enlarge area's,
   * when it is a circle (Revision 2): its centre is `from`, and `to` again.
   * An x-ray's window, a circle about `from`, and `to` again (Revision 3).
   * A drawn circle's radius; absent on legacy, fixed-size point markers.
   */
  radius?: number;
  /**
   * How many steps an x-ray peels its window by (Revision 3, R3-34 A,
   * `implementation-plans/diagram-xray-peel.md`): each takes away one face on
   * top in the window, the window's whole top layer before anything under
   * it, the face nearest its anchor first. A whole number from 1, always
   * written; one past the window's steps is drawn at the deepest.
   */
  depth?: number;
  /**
   * How many times larger a close-up draws its area (15f): its ring is
   * `radius` times this. Two when unsaid. An enlarge area's Size, which the
   * steps enlarged from it copy: that many times the area as it prints,
   * 1.25–6; unsaid, Fill (Revision 2). A star's or an eye's size, times its
   * print size, 0.5–4; unsaid, 1 (Revision 3).
   */
  scale?: number;
  /**
   * An enlarge area that is a rounded rectangle: its width and height in
   * picture units, about its centre `from`. Exactly one of this and `radius`
   * (Revision 2). An oval's or a rectangle's, always written, so it rings the
   * same part of the picture at any print size (Revision 3).
   */
  size?: [number, number];
  /**
   * An enlarge area's turn, in degrees clockwise, from a pose that carried it;
   * unsaid, 0 (Revision 2). A star's turn on the page, one point up at 0, and
   * the way an eye looks, clockwise from looking right, each within
   * [0, 360); an oval's or a rectangle's turn, by its handles or a pose that
   * carried it, within [0, 180); unsaid, 0 (Revision 3).
   */
  angle?: number;
  /** How the steps enlarged from an area draw their frame; unsaid, its shape's own (Revision 2). */
  edge?: DiagramZoomEdge;
  /**
   * An enlarge area's picked anchor: a point on the paper, in paper
   * coordinates; unsaid, the default rule (Revision 2). An x-ray's: the point
   * on the paper whose nearest face each step of its depth takes first
   * (R3-35 A); unsaid, the window's centre (Revision 3).
   */
  anchor?: [number, number];
  /**
   * A solid line's colour (17a), or a label's (17b): a `#rrggbb` string,
   * printed as given in any style. Unsaid, the style's arrow ink, so a change
   * of style recolours it. A shade's: the colour it gives white paper, laid
   * as a highlighter is; unsaid, Auto — a tone worked out from the style's
   * paper, so a change of paper recolours it.
   */
  color?: string;
  /** A label's or a callout's text. */
  text?: string;
  /**
   * A label set in Noto Sans Bold (17b): the text fonts come in Regular and
   * Bold only. Unsaid, Regular. Only ever written true.
   */
  bold?: true;
  /**
   * A label knocked out of what it stands on (17b): a stroke under its
   * letters in the paper's face where it stands on a References step's sheet,
   * else in the page's white. Unsaid, none. Only ever written true.
   */
  halo?: true;
  /**
   * A label's em in print pt (17b), 4 to 48, so it keeps its size at every
   * size its picture prints. Unsaid, a share of the frame (`LABEL_SIZE`), so
   * it scales with its picture (D8).
   */
  sizePt?: number;
  /**
   * How far a label's words hang off `from`, its anchor, in print pt, y down
   * (17b): its centre is drawn there, keeping its distance in print at every
   * size, as a References letter keeps its distance from its ring. Unsaid,
   * the words are centred on `from`.
   */
  offsetPt?: [number, number];
  rotate?: DiagramRotation;
  /** The axis a turn-over turns the model about. */
  axis?: 'vertical' | 'horizontal';
  /**
   * A mark lifted from the References card the step shows (17d): `untouched`
   * as it was pulled, `edited` once the author changed it. It follows the
   * card — Replace from References and another way swap it — where a mark
   * with none is the author's own. Read only on a step that shows a card
   * (`isCardMark`), and on one made from a crease pattern, where an
   * `untouched` line is one the app drew (`isFoldLine`); unsaid on every mark
   * drawn by hand.
   */
  imported?: DiagramImportedMark;
  unknown?: undefined;
}

/** Where a mark the app brought stands (17d): as it came, or changed by the author since. */
export type DiagramImportedMark = 'untouched' | 'edited';

/**
 * An annotation this build cannot read, kept verbatim so a newer build's work
 * survives a round trip through this one: a kind, or a value of one of its
 * enums, this build does not know, or a field it has no name for.
 */
export interface UnknownDiagramAnnotation {
  id: string;
  unknown: Record<string, unknown>;
}

export type DiagramAnnotation = KnownDiagramAnnotation | UnknownDiagramAnnotation;

export function isKnownAnnotation(
  annotation: DiagramAnnotation
): annotation is KnownDiagramAnnotation {
  return annotation.unknown === undefined;
}

/** Uploaded vector art, sanitized (D7): only ever shown as an image. */
export interface DiagramSvgAsset {
  id: string;
  kind: 'svg';
  /** Sanitized markup, its ids prefixed with the asset's id. */
  svg: string;
  widthPx: number;
  heightPx: number;
  /** What it costs in the file. */
  bytes: number;
}

/** An uploaded bitmap, re-encoded to a PNG or JPEG data URL at most 2048 px a side. */
export interface DiagramRasterAsset {
  id: string;
  kind: 'raster';
  src: string;
  widthPx: number;
  heightPx: number;
  bytes: number;
}

/** Uploaded art a step shows as its picture: vector or bitmap. */
export type DiagramPictureAsset = DiagramSvgAsset | DiagramRasterAsset;

/**
 * A crease pattern uploaded from a file (`.cp`, `.fold`, `.ori`, `.orh`) for
 * the title block to draw as the final crease pattern
 * (`implementation-plans/diagram-title-block-final-cp.md`): the file's lines
 * as read, every role kept — what the block draws of them is its own rule
 * (`pages/titleBlockContent.ts`) — fitted to a {@link CREASE_PATTERN_ASSET_BOX}
 * box. The original file is not kept. Never a step's picture.
 */
export interface DiagramCreasePatternAsset {
  id: string;
  kind: 'crease-pattern';
  /** The file's name, one plain line: shown in the Page pane, and never sent anywhere. */
  name: string;
  /** The lines, in the shape a link's thumbnail has, written as one JSON string. */
  pattern: SheetThumbnail;
  /** What it costs in the file: its lines' JSON's length. */
  bytes: number;
}

/**
 * The side of the box an uploaded crease pattern's lines are fitted to: ten
 * times a link's thumbnail (100), since a link can be captured again and an
 * upload is the only copy the diagram has (F-4).
 */
export const CREASE_PATTERN_ASSET_BOX = 1000;

/**
 * A crease pattern a step owns ({@link DiagramCpSource.pattern}), whole and
 * editable, where {@link DiagramCreasePatternAsset} is only a drawing of one.
 * Never changed in place: an edited pattern is a new asset, so steps that
 * share one part when either is edited.
 */
export interface DiagramCpDocumentAsset {
  id: string;
  kind: 'cp-document';
  /** The pattern as text (`lib/cpPatternText.ts`), read on first use (`cpDocumentOf`). */
  document: string;
  /**
   * The fingerprints of its one sheet, as a capture of it keeps them: over the
   * lines it folds, and over every line it draws. Aux lines make them differ,
   * and one pattern can serve steps shown both ways.
   */
  fingerprint: string;
  drawnFingerprint: string;
  /** What it costs in the file: its text's length. */
  bytes: number;
}

/** An asset this build reads: a picture, an uploaded crease pattern, or a step's own. */
export type KnownDiagramAsset =
  DiagramPictureAsset | DiagramCreasePatternAsset | DiagramCpDocumentAsset;

/** An asset this build cannot read, kept verbatim like an unknown annotation. */
export interface UnknownDiagramAsset {
  id: string;
  unknown: Record<string, unknown>;
}

export type DiagramAsset = KnownDiagramAsset | UnknownDiagramAsset;

export function isKnownAsset(asset: DiagramAsset): asset is KnownDiagramAsset {
  return !('unknown' in asset);
}

/** Whether an asset is a picture a step can show: this build's SVG or bitmap. */
export function isPictureAsset(asset: DiagramAsset | undefined): asset is DiagramPictureAsset {
  return (
    asset !== undefined && isKnownAsset(asset) && (asset.kind === 'svg' || asset.kind === 'raster')
  );
}

/** Whether an asset is an uploaded crease pattern this build reads. */
export function isCreasePatternAsset(
  asset: DiagramAsset | undefined
): asset is DiagramCreasePatternAsset {
  return asset !== undefined && isKnownAsset(asset) && asset.kind === 'crease-pattern';
}

/** Whether an asset is a step's own crease pattern this build reads. */
export function isCpDocumentAsset(
  asset: DiagramAsset | undefined
): asset is DiagramCpDocumentAsset {
  return asset !== undefined && isKnownAsset(asset) && asset.kind === 'cp-document';
}

export interface DiagramStep {
  /** Import kept a CP preview because folding was deferred or failed. */
  importStatus?: 'pending' | 'failed';
  /** `step-<uuid>`. */
  id: string;
  /**
   * Bumped whenever the source changes. A capture started against one revision
   * is discarded if it lands after another (async captures, D4).
   */
  revision: number;
  /** `null` is an empty step. */
  source: DiagramStepSource | null;
  /** The captured result; `null` until captured. */
  picture: DiagramPicture | null;
  annotations: DiagramAnnotation[];
  /** The picture key the annotations were drawn on (D8). */
  annotatedPictureKey: string | null;
  /** The instruction under the picture. */
  text: string;
  /** Start a new page at this step. */
  breakBefore: boolean;
  /**
   * Flow layout only: a page starts at this step and holds this many steps
   * (`implementation-plans/diagram-flow-pages.md`), a whole number in
   * {@link PAGE_STEPS_RANGE}. It starts a page as {@link breakBefore} does,
   * and stands for {@link DiagramPageSetup.stepsPerPage} on that page alone.
   * Unset on a page that fills with the default. A grid ignores it and keeps
   * it, for when it turns back to flow. Kept up to date by the store as steps
   * come and go (`retainPageCounts`), so later pages stay still.
   */
  pageSteps?: number;
  /** Set when the step is enlarged (Revision 2): the frame of its picture it shows. */
  zoom?: DiagramStepZoom;
  /**
   * The step's own light (`implementation-plans/diagram-step-light.md`, D1):
   * what it is drawn in when it is shown lit — Folded in 3D, or Simulated —
   * in place of the diagram's, which a later change of the diagram's light
   * does not reach. Unset, the step follows the diagram's light, as every
   * step did before. Kept only while its source can be drawn lit
   * ({@link canHoldLight}).
   */
  light?: PaperLight;
  /** Set when the step is placed by hand on the printed pages; never empty. */
  place?: DiagramStepPlace;
  /**
   * A newer build's placement, with a field this build has no name for: the
   * raw `place`, written back as it came and never applied, so the step
   * prints where the layout puts it and stays editable. Never beside
   * {@link place}. Carried as it is through every edit but for its `frame`,
   * which this build knows belongs to the step's cell: it goes home when the
   * step changes cell — in the flow, when it does not keep its place
   * (`pages/repackedFrames.ts`) — as this build's does, and a duplicate does
   * not copy it. A reset of the whole placement
   * drops the lot.
   */
  placeNewer?: Record<string, unknown>;
  /**
   * Set when the step was written by a newer build in a shape this one cannot
   * read: the raw step, re-emitted verbatim on save. Such a step is locked — it
   * can be moved or deleted, never edited.
   */
  unknown?: Record<string, unknown>;
}

/**
 * Turning the whole model between two steps (D22): over, about an axis, or
 * round by a part of a turn. What a turn is, without its id — the turn every
 * sequence of steps shares (`lib/steps/turn.ts`).
 */
export type DiagramTurnKind = TurnKind;

/**
 * A turn in the diagram's order (D22): an entry beside the steps, selected,
 * moved, deleted and undone as a step is, with no picture, no instruction and
 * no number — the steps either side of it read 3 and 4.
 */
export type DiagramTurn = DiagramTurnKind & {
  /** `turn-<uuid>`. */
  id: string;
  /**
   * A newer build's turn, carried whole: its raw form, written back as it came.
   * Its kind is then a stand-in, never drawn or changed; it is moved or
   * deleted, and it takes no number, as any turn.
   */
  unknown?: Record<string, unknown>;
};

/** One entry in a diagram's order: a step, or a turn between steps. */
export type DiagramEntry = DiagramStep | DiagramTurn;

/** Whether an entry is a turn rather than a step. */
export function isTurn(entry: DiagramEntry): entry is DiagramTurn {
  return 'kind' in entry;
}

/** A turn written by a newer build: it can be moved or deleted, never changed or drawn. */
export function isLockedTurn(turn: DiagramTurn): boolean {
  return turn.unknown !== undefined;
}

/** Whether an entry is a step rather than a turn. */
export function isStep(entry: DiagramEntry): entry is DiagramStep {
  return !isTurn(entry);
}

export interface DiagramDocument {
  formatVersion: typeof DIAGRAM_FORMAT_VERSION;
  /** `diagram-<uuid>`. */
  id: string;
  /** The header, the page title tab and the export filename's stem. */
  title: string;
  hanStyle: DiagramHanStyle;
  style: DiagramStyle;
  page: DiagramPageSetup;
  /** An older file omitted the continuation setting. Preserve that spelling until its flow is changed. */
  implicitSpreadFlow?: true;
  /** The steps and the turns between them, in order (D22): a step's number counts the steps before it. */
  steps: DiagramEntry[];
  /** Uploaded art, shared by id between steps, duplicates and undo snapshots. */
  assets: Record<string, DiagramAsset>;
  /**
   * How each flow page was packed, by the id of the step it starts with
   * (`implementation-plans/diagram-flow-packing.md`, Decision 1): held while
   * its signature matches the page's structure (`pages/pageSignature.ts`), so
   * a picture or caption edit moves no step. Absent where none is stored; the
   * layout packs such a page and the store adopts what it packed. A page whose
   * structure changed, or that Re-pack Page let go, keeps the one it was last
   * held in until then: not held, but saying which band each of its steps was
   * in, which a frame moved by hand keeps its offset in
   * (`pages/repackedFrames.ts`).
   */
  pageArrangements?: Readonly<Record<string, DiagramPageArrangement>>;
  /**
   * What the first page's title block shows (`implementation-plans/
   * diagram-title-block.md`), each part set by hand; absent where none is.
   * Never part of the page setup: what the block shows moves no step, but
   * that its words may grow the flow's block, to the room the layout measured
   * after the author's edit of them ({@link DiagramTitleBlockContent.room}).
   */
  titleBlockContent?: DiagramTitleBlockContent;
  /** Which steps have the app draw their fold lines (`foldLines/`); absent where none was ever asked. */
  foldLines?: DiagramFoldLines;
  /**
   * The step numbers in the diagram's words that follow their steps
   * (`stepLinks/`), by the id of the step whose instruction, or of the mark
   * whose text, they are in; absent where none is linked. Kept up as every
   * edit lands (`settleStepLinks`).
   */
  stepLinks?: Readonly<Record<string, LinkedText>>;
  /** What a newer build wrote here that this build cannot read, written back as it came. */
  newer?: DiagramNewerFields;
}

/** A stretch of the sheet, `[x1, y1, x2, y2]` in shares of its longer side about its middle. */
export type DiagramSheetStretch = readonly [number, number, number, number];

/** Whether the app draws a step's fold lines, taken from the step after it. */
export interface DiagramStepFoldLines {
  /**
   * Off is its author's word. Unsaid, it waits: for its author to say whether
   * they want any, or for {@link DiagramFoldLines.on} to be turned on again.
   */
  on?: boolean;
  /** Where its author took a line away: none is drawn there again until they turn the step off and on. */
  removed?: readonly DiagramSheetStretch[];
}

/**
 * Which steps have the app draw their fold lines
 * (`implementation-plans/diagram-fold-lines-between-steps.md`). Kept on the
 * document rather than on each step, so a build that does not know them
 * carries them and still edits the steps.
 */
export interface DiagramFoldLines {
  /**
   * The diagram's own switch: whether steps added from now on are turned on.
   * Set by hand, with every step; unsaid, it is as the app's setting has it.
   */
  on?: boolean;
  /**
   * Each step's switch, by its id. A step with none was never asked: one from
   * before fold lines were drawn, or added while they were off.
   */
  steps: Readonly<Record<string, DiagramStepFoldLines>>;
}

/**
 * Where a part of the title block comes from, set by hand: a step of the
 * diagram's, or none. A part not set is Auto (`pages/titleBlockContent.ts`),
 * and so is a step that is gone.
 */
export type DiagramTitleBlockSource = { kind: 'step'; stepId: string } | { kind: 'none' };

/**
 * Where the title block's crease pattern comes from, set by hand: what any
 * part takes, or a file uploaded for it — the crease-pattern asset it names
 * ({@link DiagramCreasePatternAsset}; `implementation-plans/
 * diagram-title-block-final-cp.md`). The model takes no file.
 */
export type DiagramTitleBlockPatternSource =
  DiagramTitleBlockSource | { kind: 'upload'; assetId: string };

/**
 * The parts of the first page's title block set by hand ({@link DiagramDocument.titleBlockContent};
 * `implementation-plans/diagram-title-block.md`, Phase 1c). Plain text throughout. An unsaid subtitle,
 * credits or note is none, for good; an unsaid size is the app's ({@link TITLE_BLOCK_ART_SIZE_DEFAULTS}).
 */
export interface DiagramTitleBlockContent {
  /** The finished model: a step's picture. */
  model?: DiagramTitleBlockSource;
  /** The crease pattern: a linked step's pattern, or a file's ({@link DiagramTitleBlockPatternSource}). */
  pattern?: DiagramTitleBlockPatternSource;
  /** The small line over the title's band ("Subtitle" in a new diagram, for its author to type over): one line, never blank. */
  subtitle?: string;
  /** The credits under the band, in order; never empty. */
  credits?: readonly DiagramTitleBlockCredit[];
  /** Free text under the credits, its line breaks kept; never blank. */
  note?: string;
  /** The model's height, as a share of the block's, within {@link TITLE_BLOCK_ART_SIZE_RANGE}. */
  modelSize?: number;
  /** The crease pattern's side, as a share of the block's height, within {@link TITLE_BLOCK_ART_SIZE_RANGE}. */
  patternSize?: number;
  /**
   * The band's colour as its author chose it, `#rrggbb` (Zach, 2026-10-15): the band, the subtitle's rule and the
   * credits' dividers, and what the title's white or ink is chosen against. Unsaid, they follow the paper's colour
   * (`pages/titleBlockColumn.ts`, `titleBlockInks`), so a new paper colour changes an untouched band.
   */
  bandColor?: string;
  /**
   * How tall its words stood, mm — with the art, where a narrow block stands it under them — as the layout measured
   * them after the author's last edit of them, to half a
   * millimetre (`pages/titleBlockGeometry.ts`, `titleBlockRoom`; Zach, 2026-10-15: the header reflows): layout,
   * kept as the file says it, so a file opens as it was saved. The flow's block grows to it past its share, up to half
   * the printable height (`grownTitleBlockMm`). Unsaid: the block at its share. Written by the store with the
   * packing it adopts ({@link setTitleBlockRoom}), never by an edit of its own.
   */
  room?: number;
}

/** One credit: a label over its value, each one line. A credit with nothing in it is kept, half typed. */
export interface DiagramTitleBlockCredit {
  label: string;
  value: DiagramTitleBlockCreditValue;
}

/** A credit's value: text, or the diagram's step count, kept up to date (the number its last numbered step prints). */
export type DiagramTitleBlockCreditValue = string | { kind: 'step-count' };

/** One change to the credits, by a credit's place in the list: added (at the end, or at `at`), removed, or a field of it set. */
export type DiagramTitleBlockCreditEdit =
  | { op: 'add'; credit?: DiagramTitleBlockCredit; at?: number }
  | { op: 'remove'; at: number }
  | { op: 'set'; at: number; label?: string; value?: DiagramTitleBlockCreditValue };

/**
 * The parts of the title block an edit sets ({@link setTitleBlockContent}): `auto` takes a part's source away, a
 * blank subtitle or note takes it away, `default` a size, and `paper` the band's colour, which then follows the
 * paper's.
 */
export interface DiagramTitleBlockContentPatch {
  model?: DiagramTitleBlockSource | 'auto';
  pattern?: DiagramTitleBlockSource | 'auto';
  subtitle?: string;
  credits?: DiagramTitleBlockCreditEdit;
  note?: string;
  modelSize?: number | 'default';
  patternSize?: number | 'default';
  bandColor?: string | 'paper';
}

/** The parts of the title block's content, in the order a file writes them. */
export const TITLE_BLOCK_PARTS = [
  'model',
  'pattern',
  'subtitle',
  'credits',
  'note',
  'modelSize',
  'patternSize',
  'bandColor',
  'room',
] as const;

export { TITLE_BLOCK_ART_SIZE_DEFAULTS, TITLE_BLOCK_ART_SIZE_RANGE };

/**
 * A flow page as it was packed (`diagram-flow-packing.md`, Decision 1): the
 * structure it was packed for, its page scale, and each step's place. Its
 * numbers are kept rounded (`document/pageArrangements.ts`): mm to a
 * hundredth, scales to six significant digits.
 */
export interface DiagramPageArrangement {
  /**
   * The page's structure when it was packed (`pageSignature`): the arrangement
   * holds while it matches. One Re-pack Page let go is signed for no page
   * (`LET_GO_SIGNATURE` in `pages/pageArrangements.ts`).
   */
  signature: string;
  /**
   * The packer that packed it (`PACKER_VERSION` in `pages/flowArrangement.ts`),
   * for a later build to offer a re-pack with a better one. Information only:
   * it never decides whether the page holds. Absent on an arrangement saved
   * before packers were recorded (every one that holds was packed by `pack-3`).
   */
  packer?: string;
  /** The page scale it was packed at, which every step's reference scale was multiplied by. */
  k: number;
  /** Each of its steps' places, by step id. */
  steps: Readonly<Record<string, DiagramArrangedStep>>;
}

/** One step's place on a packed flow page ({@link DiagramPageArrangement}). */
export interface DiagramArrangedStep {
  /** Its box on the page, mm: left, top, width and height, number, picture and caption inside it. */
  box: [x: number, y: number, w: number, h: number];
  /**
   * The scale its picture prints at, absolute, in the measure a pin takes
   * ({@link DiagramPlaceScale}), so another step's re-pose never resizes it.
   */
  scale: DiagramPlaceScale;
  /** Its band, from 0 in reading order; a step standing in a bend, the band before that bend. */
  band: number;
  /** It stands in the bend after its band, between that band and the next. */
  bend?: true;
  /**
   * An enlarged step's Size when it was packed (`DiagramStepZoom.scale`): so
   * many times its area. Absent for Fill, and on a step that is not enlarged.
   * What its printed scale was packed for, so a Size changed since resizes
   * the step in its box rather than going unseen.
   */
  zoomScale?: number;
  /**
   * The room over its picture its number was packed in, mm, when its page was
   * packed with numbers by the drawing (`DiagramPageSetup.stepNumbers`): its
   * picture stands this far under its box's top, wherever the number goes
   * since. Absent, the fixed room every box had before (`NUMBER_ROOM_MM`).
   */
  numberRoom?: number;
}

/**
 * What a newer build wrote at the document's level that this build cannot
 * read, each part as it came (decision 2 of the launch review). The document
 * shows this build's own fallback in its place, and the file is written with
 * what came until it is changed here: setting a field here lets go of the
 * newer value that stood for it.
 */
export interface DiagramNewerFields {
  /** Fields of the document this build has no name for. */
  fields?: Readonly<Record<string, unknown>>;
  /** A Han style this build has no name for. */
  hanStyle?: string;
  /** The whole style, when its preset, or a field of it, is one this build has no name for. */
  style?: Readonly<Record<string, unknown>>;
  /**
   * Page fields this build has no name for, or whose value it does not read
   * — a word it does not know, a colour in another notation, a number past
   * the range it reads, page numbers with a field it has no name for — each
   * under its key.
   */
  page?: Readonly<Record<string, unknown>>;
  /**
   * The entries of the file's thumbnails table that a newer build's steps
   * name, as they came: written back while one of those steps is here.
   */
  thumbnails?: Readonly<Record<string, unknown>>;
  /**
   * Page arrangements with a field or a value this build has no name for,
   * each under its page's first step id, as they came. The page is packed
   * here as if none were stored; the newer one is written back in its place
   * until the page is re-packed here.
   */
  pageArrangements?: Readonly<Record<string, unknown>>;
  /**
   * Parts of the title block's content with a kind or a field this build has
   * no name for, or a size past its range, each under its part's key, as they
   * came — and fields of the content it has no name for, under theirs. Each
   * such part is shown as the nearest here (a source as Auto, the credits as
   * this build reads them, a size held to its range), and is written back
   * until that part is set here.
   */
  titleBlockContent?: Readonly<Record<string, unknown>>;
  /**
   * Fields of the document's fold lines, and of a step's switch by the step's
   * id, that this build has no name for: written back beside what this build
   * says there, a step's for as long as it has a switch.
   */
  foldLines?: {
    readonly fields?: Readonly<Record<string, unknown>>;
    readonly steps?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  };
  /**
   * Fields of the linked step numbers this build has no name for, and the
   * texts whose links it does not read — one with such a field, and one in a
   * step or a mark of a newer build's — each under its id, as they came: their
   * numbers are plain here, and they are written back until one is linked in
   * that text here.
   */
  stepLinks?: {
    readonly fields?: Readonly<Record<string, unknown>>;
    readonly texts?: Readonly<Record<string, unknown>>;
  };
}

export type DiagramIdFactory = IdFactory<'diagram' | 'step' | 'turn' | 'annotation' | 'asset'>;

export const randomDiagramId: DiagramIdFactory = randomId;

export const PAGE_MARGIN_MM_RANGE = { min: 0, max: 30 } as const;
// How many steps a page holds, by default and by its own count, the title block's share, a custom size's sides and
// a grid's columns and rows: a module of their own, for the pagination.
export {
  GRID_PITCH_MM,
  PAGE_COLUMNS_RANGE,
  PAGE_ROWS_RANGE,
  PAGE_STEPS_RANGE,
  PAPER_SIDE_MM_RANGE,
  STEPS_PER_PAGE_RANGE,
  TITLE_BLOCK_SHARE_RANGE,
};
export const FIRST_PAGE_NUMBER_RANGE = { min: 1, max: 9999 } as const;
/** The flow band's width, mm: from a thin line to three times the default. */
export const PATH_WIDTH_MM_RANGE = { min: 4, max: 60 } as const;

export const DEFAULT_DIAGRAM_STYLE: DiagramStyle = DEFAULT_DOCUMENT_PAPER_STYLE;

/**
 * The Han style a new diagram starts in, from the author's interface language:
 * Japanese and Korean authors get their own forms, everyone else Simplified
 * Chinese (the app's Chinese locale is zh-CN). Changeable per diagram.
 */
export function defaultHanStyle(locale: string | null | undefined): DiagramHanStyle {
  const language = (locale ?? '').toLowerCase();
  if (language.startsWith('ja')) return 'jp';
  if (language.startsWith('ko')) return 'kr';
  if (language === 'zh-tw' || language === 'zh-hk' || language.startsWith('zh-hant')) return 'tc';
  return 'sc';
}

export function createDiagram(
  options: {
    title?: string;
    hanStyle?: DiagramHanStyle;
    /** What its title block says from the start ({@link defaultTitleBlockContent}); none where unsaid. */
    titleBlockContent?: DiagramTitleBlockContent;
    newId?: DiagramIdFactory;
  } = {}
): DiagramDocument {
  const newId = options.newId ?? randomDiagramId;
  const content = options.titleBlockContent;
  return {
    formatVersion: DIAGRAM_FORMAT_VERSION,
    id: newId('diagram'),
    title: xmlText(options.title ?? ''),
    hanStyle: options.hanStyle ?? 'sc',
    style: DEFAULT_DIAGRAM_STYLE,
    page: DEFAULT_PAGE_SETUP,
    steps: [],
    assets: {},
    ...(content && Object.keys(content).length > 0 ? { titleBlockContent: content } : {}),
  };
}

/** The words a new diagram's title block starts with, in the author's language: each credit's label and value. */
export interface TitleBlockDefaultWords {
  /** The diagram's title ({@link DiagramDocument.title}): real text, printed as any title is, for the author to type over. */
  title: string;
  subtitle: string;
  author: string;
  /** Author's value: a stand-in for the author's name, which prints until they type theirs. */
  authorName: string;
  steps: string;
  recommendedPaper: string;
  /** Recommended paper's value. */
  paperSize: string;
}

/**
 * What a new diagram's title block says, written at its creation (Zach, 2026-10-15): the subtitle, and the credits
 * Author, Steps — the live count — and Recommended paper, in that order, each with a value, so that the header
 * prints whole from the start (an empty credit is not drawn). From then on they are the author's, in the file; a
 * diagram that does not say them has none.
 */
export function defaultTitleBlockContent(
  words: Omit<TitleBlockDefaultWords, 'title'>
): DiagramTitleBlockContent {
  const credits: DiagramTitleBlockCredit[] = [
    { label: titleBlockLine(words.author), value: titleBlockLine(words.authorName) },
    { label: titleBlockLine(words.steps), value: { kind: 'step-count' } },
    { label: titleBlockLine(words.recommendedPaper), value: titleBlockLine(words.paperSize) },
  ];
  const subtitle = titleBlockLine(words.subtitle);
  return { ...(subtitle.trim() ? { subtitle } : {}), credits };
}

export function createStep(newId: DiagramIdFactory = randomDiagramId): DiagramStep {
  return {
    id: newId('step'),
    revision: 0,
    source: null,
    picture: null,
    annotations: [],
    annotatedPictureKey: null,
    text: '',
    breakBefore: false,
  };
}

/** A turn (D22): a turn-over about the vertical axis, unless asked otherwise. */
export function createTurn(
  kind: DiagramTurnKind,
  newId: DiagramIdFactory = randomDiagramId
): DiagramTurn {
  return { ...kind, id: newId('turn') };
}

/** A step written by a newer build: it can be moved or deleted, never edited. */
export function isLockedStep(step: DiagramStep): boolean {
  return step.unknown !== undefined;
}

/** Whether a step has a picture, or a source to capture one from. */
export function stepHasPicture(step: DiagramStep): boolean {
  return step.source !== null || step.picture !== null;
}

/**
 * Whether deleting the step would throw work away: an instruction, a picture
 * or its source, annotations, or a step made by a newer build. An empty step
 * goes without asking.
 */
export function stepHasContent(step: DiagramStep): boolean {
  return (
    isLockedStep(step) ||
    step.text.trim() !== '' ||
    step.source !== null ||
    step.picture !== null ||
    step.annotations.length > 0
  );
}

/** Where an entry — a step or a turn — is in the diagram's order; -1 when it is not there. */
export function stepIndex(document: DiagramDocument, stepId: string): number {
  return document.steps.findIndex((step) => step.id === stepId);
}

/** The step with this id, or null — for a turn too, which is no step. */
export function stepById(document: DiagramDocument, stepId: string): DiagramStep | null {
  const entry = document.steps[stepIndex(document, stepId)];
  return entry && isStep(entry) ? entry : null;
}

/** The turn with this id, or null. */
export function turnById(document: DiagramDocument, turnId: string): DiagramTurn | null {
  const entry = document.steps[stepIndex(document, turnId)];
  return entry && isTurn(entry) ? entry : null;
}

/** The steps alone, in order: what is numbered, captured, laid out and exported. */
export function stepsOf(document: DiagramDocument): DiagramStep[] {
  return numbering(document.steps).steps;
}

/**
 * Each step's number, by its id: its place among the steps, turns left out
 * (D22), as References numbers its folds and not its turn-overs.
 */
export function stepNumbers(document: DiagramDocument): ReadonlyMap<string, number> {
  return numbering(document.steps).numbers;
}

/** A step's number, or null for a turn or an id not in the diagram. */
export function stepNumber(document: DiagramDocument, stepId: string): number | null {
  return stepNumbers(document).get(stepId) ?? null;
}

/**
 * The numbers of the steps either side of an entry: for a turn, the steps it
 * turns the model between. Null at either end.
 */
export function stepsAround(
  document: DiagramDocument,
  entryId: string
): { before: number | null; after: number | null } {
  const index = stepIndex(document, entryId);
  if (index < 0) return { before: null, after: null };
  const numbers = stepNumbers(document);
  const before = document.steps.slice(0, index).reverse().find(isStep);
  const after = document.steps.slice(index + 1).find(isStep);
  return {
    before: before ? numbers.get(before.id)! : null,
    after: after ? numbers.get(after.id)! : null,
  };
}

/** The steps and their numbers, once per order: every step card, page cell and export reads them. */
const numberings = new WeakMap<
  readonly DiagramEntry[],
  { steps: DiagramStep[]; numbers: Map<string, number> }
>();

function numbering(entries: readonly DiagramEntry[]): {
  steps: DiagramStep[];
  numbers: Map<string, number>;
} {
  let found = numberings.get(entries);
  if (!found) {
    const steps = entries.filter(isStep);
    found = { steps, numbers: new Map(steps.map((step, index) => [step.id, index + 1])) };
    numberings.set(entries, found);
  }
  return found;
}

/**
 * Where an add lands, read from a selection (D2, D7): after `stepId`, or at
 * the end when it is null; and whether an add may fill that step instead,
 * when it is an empty step — never after several selected entries, which an
 * add goes after.
 */
export interface DiagramAddAnchor {
  readonly stepId: string | null;
  readonly fills: boolean;
}

/**
 * Where an add lands: after the selected step, or at the end when nothing is
 * selected (D2's insertion rule).
 */
export function insertionIndex(document: DiagramDocument, selectedStepId: string | null): number {
  if (selectedStepId === null) return document.steps.length;
  const index = stepIndex(document, selectedStepId);
  return index < 0 ? document.steps.length : index + 1;
}

export function insertSteps(
  document: DiagramDocument,
  steps: readonly DiagramEntry[],
  index: number
): DiagramDocument {
  if (steps.length === 0) return document;
  const at = clampInteger(index, 0, document.steps.length);
  return {
    ...document,
    steps: [...document.steps.slice(0, at), ...steps, ...document.steps.slice(at)],
  };
}

/** An empty step's instruction once it is filled: the author's, if they wrote one, else what filled it came with. */
export function filledText(step: DiagramStep, incoming: string): string {
  return step.text.trim() === '' ? incoming : step.text;
}

/**
 * Steps made from files, placed by D2's insertion rule as a pull places its
 * cards: onto an empty anchor step, the first takes its place — the anchor's
 * id, its instruction if it has one, and its own marks, which stay as an
 * upload into the step keeps them — and the rest follow it; otherwise (or
 * when the first brings no picture to fill it with, or `fills` is false, as
 * after several selected entries) all go after the anchor, or at the end
 * with none. The steps they became, in order.
 */
export function placeImportedSteps(
  document: DiagramDocument,
  steps: readonly DiagramStep[],
  anchorStepId: string | null,
  fills = true
): { document: DiagramDocument; stepIds: string[] } {
  const [first, ...rest] = steps;
  const fill: DiagramPullAnchor | null =
    anchorStepId === null || !fills ? null : { kind: 'fill', stepId: anchorStepId };
  if (!first || !stepHasPicture(first) || !fill || !anchorTakesCard(document, fill)) {
    return {
      document: insertSteps(document, steps, insertionIndex(document, anchorStepId)),
      stepIds: steps.map((step) => step.id),
    };
  }
  const filled = updateStep(document, fill.stepId, (step) =>
    startsWhole(
      step,
      {
        ...step,
        importStatus: first.importStatus,
        source: first.source,
        picture: first.picture,
        ...(step.annotations.length === 0
          ? { annotations: first.annotations, annotatedPictureKey: first.annotatedPictureKey }
          : { annotations: [...step.annotations, ...first.annotations] }),
        text: filledText(step, first.text),
        revision: step.revision + 1,
      },
      document.assets
    )
  );
  return {
    document: insertSteps(filled, rest, stepIndex(filled, fill.stepId) + 1),
    stepIds: [fill.stepId, ...rest.map((step) => step.id)],
  };
}

/**
 * The entries `stepIds` names taken out; the same document for none. The
 * order alone: a page break or a page's own count on a removed step stays at
 * its place, handed to the next step that remains, by the store's
 * `retainPageCounts` as the edit lands (`pageCounts.ts`, rules 2 and 8).
 */
export function removeSteps(
  document: DiagramDocument,
  stepIds: readonly string[]
): DiagramDocument {
  const removing = new Set(stepIds);
  const steps = document.steps.filter((step) => !removing.has(step.id));
  return steps.length === document.steps.length ? document : { ...document, steps };
}

/**
 * Move an entry — a step or a turn — so it ends up at `toIndex` among the
 * entries (clamped). The order, and that this entry is the one picked up
 * (`orderGesture.ts`): page breaks and counts stay at their place, a moved
 * step's handed on, by the store's `retainPageCounts` as the edit lands
 * (`pageCounts.ts`, rules 3, 6 and 8). Several at once: `stepOrder.ts`.
 */
export function moveStep(
  document: DiagramDocument,
  stepId: string,
  toIndex: number
): DiagramDocument {
  const from = stepIndex(document, stepId);
  if (from < 0) return document;
  const to = clampInteger(toIndex, 0, document.steps.length - 1);
  if (to === from) return document;
  const steps = document.steps.slice();
  const [step] = steps.splice(from, 1);
  steps.splice(to, 0, step);
  return noteOrderGesture(
    document,
    { ...document, steps },
    { kind: 'moved', ids: new Set([stepId]) }
  );
}

/**
 * Where `moveStep` puts a step for it to be number `number` (clamped): just
 * before the step that will come after it, so a turn before that step stays
 * before it; as the last number, just after the last step.
 */
export function indexForStepNumber(
  document: DiagramDocument,
  stepId: string,
  number: number
): number {
  const rest = document.steps.filter((entry) => entry.id !== stepId);
  const others = rest.filter(isStep);
  const n = clampInteger(Math.round(number), 1, others.length + 1);
  if (n <= others.length) return rest.indexOf(others[n - 1]!);
  const last = others.at(-1);
  return last ? rest.indexOf(last) + 1 : 0;
}

/**
 * Whether a step's source can be drawn lit, and so keep a light of its own
 * (D4): a linked pattern or a Fold step, whichever way it is shown now. Show
 * as keeps the light for when it is shown lit again (D8).
 */
export function canHoldLight(source: DiagramStepSource | null): boolean {
  return source?.kind === 'cp' || source?.kind === 'fold-step';
}

/**
 * A step with its own light, or with none — following the diagram's again —
 * for `null` (D1). The same light again is the step itself, and a step whose
 * source cannot be drawn lit takes none. A new light bumps the revision, so a
 * capture begun in the old one never lands.
 */
export function withStepLight(step: DiagramStep, light: PaperLight | null): DiagramStep {
  if (light === null) {
    if (step.light === undefined) return step;
    const { light: _dropped, ...rest } = step;
    return { ...rest, revision: step.revision + 1 };
  }
  if (!canHoldLight(step.source)) return step;
  if (step.light !== undefined && paperStyleValueEquals(step.light, light)) return step;
  return { ...step, light, revision: step.revision + 1 };
}

/** Give a step its own light, or `null` to follow the diagram's again, its picture as it is (D1). */
export function setStepLight(
  document: DiagramDocument,
  stepId: string,
  light: PaperLight | null
): DiagramDocument {
  return updateStep(document, stepId, (step) => withStepLight(step, light));
}

/**
 * A copy of a step of this build's, with fresh ids for the step and its
 * annotations: what Duplicate places after it. Assets are shared by id, so a
 * copy costs no bytes. It starts no page — a new page, and its count, belong
 * to where the original starts one — and keeps no frame offset, which belongs
 * to the original's cell.
 */
export function copyStep(original: DiagramStep, newId: DiagramIdFactory): DiagramStep {
  const { place, placeNewer, pageSteps: _pageSteps, ...kept } = original;
  // Its pin and its parts' offsets are the original's; a frame offset belongs
  // to the original's cell — a newer build's too, whose `frame` this one knows.
  const { frame: _cell, ...placed } = place ?? {};
  const { frame: _newerCell, ...newer } = placeNewer ?? {};
  return {
    ...kept,
    ...(Object.keys(placed).length > 0 ? { place: placed } : {}),
    ...(Object.keys(newer).length > 0 ? { placeNewer: newer } : {}),
    id: newId('step'),
    revision: 0,
    breakBefore: false,
    annotations: original.annotations.map((annotation) => {
      const id = newId('annotation');
      // One carried verbatim from a newer build is written back from its raw
      // form, so the fresh id has to go there too, or the copy is written out
      // under the original's.
      return annotation.unknown
        ? { ...annotation, id, unknown: { ...annotation.unknown, id } }
        : { ...annotation, id };
    }),
  };
}

/**
 * A copy of a step, placed right after it, with fresh ids for the step and its
 * annotations ({@link copyStep}). A locked step is not duplicated: its raw
 * form names its own id, and a copy could only be a second step with the same
 * one.
 */
export function duplicateStep(
  document: DiagramDocument,
  stepId: string,
  newId: DiagramIdFactory = randomDiagramId
): { document: DiagramDocument; stepId: string } | null {
  const index = stepIndex(document, stepId);
  if (index < 0) return null;
  const original = document.steps[index];
  // A turn is not duplicated: two turns in a row are one turn, or none.
  if (isTurn(original) || isLockedStep(original)) return null;
  const copy = copyStep(original, newId);
  return { document: insertSteps(document, [copy], index + 1), stepId: copy.id };
}

/** The key of an upload's picture: the asset's, which never changes once stored. */
export function uploadPictureKey(assetId: string): string {
  return `asset:${assetId}`;
}

export function uploadStepParts(asset: KnownDiagramAsset): Pick<DiagramStep, 'source' | 'picture'> {
  return {
    source: { kind: 'upload', assetId: asset.id, rotationQuarterTurns: 0, mirrored: false },
    picture: {
      kind: 'asset',
      assetId: asset.id,
      paperScale: null,
      key: uploadPictureKey(asset.id),
    },
  };
}

function withAssets(
  document: DiagramDocument,
  assets: readonly KnownDiagramAsset[]
): DiagramDocument {
  if (assets.length === 0) return document;
  const table = { ...document.assets };
  for (const asset of assets) table[asset.id] = asset;
  return { ...document, assets: table };
}

/**
 * One new step per picture, in the order given, inserted at `index`. The
 * assets go into the table; each step refers to its own by id.
 */
export function insertPictureSteps(
  document: DiagramDocument,
  assets: readonly KnownDiagramAsset[],
  index: number,
  newId: DiagramIdFactory = randomDiagramId
): { document: DiagramDocument; stepIds: string[] } {
  const steps = assets.map((asset) => ({ ...createStep(newId), ...uploadStepParts(asset) }));
  return {
    document: insertSteps(withAssets(document, assets), steps, index),
    stepIds: steps.map((step) => step.id),
  };
}

/**
 * Give a step a picture: it becomes an upload of `asset`, in its upright pose,
 * and keeps its instruction and annotations. Annotations drawn on another
 * picture stay where they were, and Annotate says the picture changed. An
 * upload never continues an enlarged run: a step given its first picture
 * starts whole (`startsWhole`), and one that had a picture keeps its frame.
 */
export function setStepPicture(
  document: DiagramDocument,
  stepId: string,
  asset: KnownDiagramAsset
): DiagramDocument {
  const step = stepById(document, stepId);
  if (!step || isLockedStep(step)) return document;
  const withAsset = withAssets(document, [asset]);
  // A card's marks are the author's once its picture is not the card (17d).
  return updateStep(withAsset, stepId, (step) =>
    startsWhole(
      step,
      releaseCardMarks(step, {
        ...step,
        // An import's fold notice is about the picture this replaces.
        importStatus: undefined,
        ...uploadStepParts(asset),
        revision: step.revision + 1,
      }),
      withAsset.assets
    )
  );
}

/** A linked step's picture as a capture made it: its source, and the picture with any bitmap it is kept as. */
export interface CapturedLink {
  source: DiagramPosedSource;
  picture: DiagramPicture | null;
  /** The bitmap a picture too detailed to keep as vector is kept as; `picture` names it. */
  asset?: KnownDiagramAsset;
  /** The pattern a step comes to own with this capture; `source` names it. */
  pattern?: DiagramCpDocumentAsset;
}

/**
 * Link a step to the pattern, or give a linked step a new capture: its source
 * and picture become the capture's, and it keeps its instruction and
 * annotations. A capture that changes nothing — the same source, and a picture
 * with the same key and the same faces on the paper — is no edit, so a
 * Refresh of a current step records no undo step.
 */
export function setLinkedPicture(
  document: DiagramDocument,
  stepId: string,
  link: CapturedLink
): DiagramDocument {
  const step = stepById(document, stepId);
  if (!step || isLockedStep(step)) return document;
  if (
    (step.picture?.key ?? null) === (link.picture?.key ?? null) &&
    paperFacesOn(step.picture) === paperFacesOn(link.picture) &&
    styleKeyOn(step.picture) === styleKeyOn(link.picture) &&
    JSON.stringify(step.source) === JSON.stringify(withRememberedPoses(step.source, link.source))
  ) {
    return document;
  }
  const withAsset = withAssets(
    document,
    [link.asset, link.pattern].filter((asset) => asset !== undefined)
  );
  return updatePicture(withAsset, stepId, (current) =>
    // A card's marks are the author's once its picture is a capture (17d).
    releaseCardMarks(
      current,
      withCarriedAnnotations(
        current,
        {
          ...current,
          importStatus: undefined,
          source: withRememberedPoses(current.source, link.source),
          picture: link.picture,
          revision: current.revision + 1,
        },
        withAsset.assets
      )
    )
  );
}

/**
 * A linked step's layer order record set, its picture as it is: what a
 * capture keeps when the record's order could not be drawn (layer order D10)
 * — the record, flagged — so the step says so at rest. Nothing else of the
 * source changes, so its link still says whether the picture is behind its
 * pattern. The same record again is no edit.
 */
export function setLinkedLayerOrder(
  document: DiagramDocument,
  stepId: string,
  layerOrder: string
): DiagramDocument {
  return updateStep(document, stepId, (step) => {
    if (step.source?.kind !== 'cp' || step.source.layerOrder === layerOrder) return step;
    return { ...step, source: { ...step.source, layerOrder }, revision: step.revision + 1 };
  });
}

/** A Fold step's capture: its source and picture, and the marks its fold brings (plan D17). */
export interface CapturedFoldStep extends CapturedLink {
  source: DiagramFoldStepSource;
  /** The step's line and arrow, tagged as the source's, in the picture's units; empty when it brings none. */
  marks: readonly KnownDiagramAnnotation[];
}

/**
 * Link a step to a Fold step, or give a Fold step's step a new capture: its
 * source and picture become the capture's, and it keeps its instruction and
 * the author's marks — carried with a turn, as a linked pattern's are.
 *
 * The marks the fold brought are the source's (`isCardMark`): they follow the
 * picture through a turn or a spread of the same state — one still as the
 * capture lays it as deep in the folds as it says, since a spread shows more
 * flaps or fewer — and otherwise — another state
 * after a change upstream, the other side, the other way of showing it — are
 * swapped for the capture's own, edited ones too, as a References card's are
 * on Replace (RM6); how many edited ones went is `replaced`. A capture that
 * changes nothing is no edit, as {@link setLinkedPicture}'s.
 */
export function setFoldStepPicture(
  document: DiagramDocument,
  stepId: string,
  link: CapturedFoldStep
): { document: DiagramDocument; replaced: number } {
  const step = stepById(document, stepId);
  if (!step || isLockedStep(step)) return { document, replaced: 0 };
  const source = withRememberedPoses(step.source, link.source);
  if (
    (step.picture?.key ?? null) === (link.picture?.key ?? null) &&
    paperFacesOn(step.picture) === paperFacesOn(link.picture) &&
    styleKeyOn(step.picture) === styleKeyOn(link.picture) &&
    JSON.stringify(step.source) === JSON.stringify(source)
  ) {
    return { document, replaced: 0 };
  }
  const withAsset = withAssets(document, link.asset ? [link.asset] : []);
  const was = step.source?.kind === 'fold-step' ? step.source : null;
  // The same state, from the same side and shown the same way: only turned or spread, which the carry follows.
  const posedOnly =
    was !== null &&
    was.sequence === source.sequence &&
    was.step === source.step &&
    was.through === source.through &&
    was.moment === source.moment &&
    was.state === source.state &&
    showAsOf(was.render) === showAsOf(source.render) &&
    renderSide(was.render) === renderSide(source.render);
  let replaced = 0;
  const next = updatePicture(withAsset, stepId, (current) => {
    // Its words are Fold's while they are still the sentence it was captured with (D20's rule): they follow the step's.
    const own = was?.sentence;
    const text =
      own !== undefined && current.text === own ? xmlText(source.sentence ?? '') : current.text;
    const captured: DiagramStep = {
      ...current,
      // An import's fold notice is about the picture this replaces.
      importStatus: undefined,
      source,
      picture: link.picture,
      text,
      revision: current.revision + 1,
    };
    const carried = withCarriedAnnotations(current, captured, withAsset.assets);
    if (posedOnly) {
      // A Repeat's untouched callout names a screen direction. Recapture its
      // wording and outside-paper box after a turn; an author's edits carry
      // normally. Other imported marks retain their shaped geometry as before.
      const callouts = link.marks.filter((mark) => mark.kind === 'callout');
      let calloutIndex = 0;
      const laid = marksIntoUnits(carried, link.marks, withAsset.assets);
      return {
        ...carried,
        annotations: carried.annotations.map((mark) => {
          if (!isKnownAnnotation(mark) || !mark.imported) return mark;
          if (mark.kind !== 'callout')
            return mark.imported === 'untouched' ? asDeepAs(laid, mark) : mark;
          const fresh = callouts[calloutIndex++];
          return mark.imported === 'untouched' && fresh ? { ...fresh, id: mark.id } : mark;
        }),
      };
    }
    const swapped = swapCardMarks(current, carried, link.marks, withAsset.assets);
    replaced = editedCardMarksGone(current, swapped);
    return swapped;
  });
  return { document: next, replaced };
}

/** Two marks whose ends are this near, in picture units, are one: half a millimetre on the Annotate canvas. */
const SAME_PLACE = 0.01;

/**
 * A mark a capture brought, with the Depths a new one gives it: those of the
 * one of `laid` that runs from the same place to the same place. As it is with
 * no such mark, and for one from before marks had Depths (`behind`); and one
 * under the paper already keeps the pen its dots are in.
 */
function asDeepAs(
  laid: readonly KnownDiagramAnnotation[],
  mark: KnownDiagramAnnotation
): KnownDiagramAnnotation {
  const near = ([ax, ay]: readonly [number, number], [bx, by]: readonly [number, number]) =>
    Math.hypot(ax - bx, ay - by) <= SAME_PLACE;
  const same = laid.find(
    (each) => each.kind === mark.kind && near(each.from, mark.from) && near(each.to, mark.to)
  );
  if (!same || mark.behind) return mark;
  const { ownPen } = mark.under ?? same.under ?? {};
  return withUnder(mark, { ...same.under, ownPen });
}

/** The side of the paper a render shows: a flat fold's, or a crease pattern's paper colour; the front for a view that says none. */
function renderSide(render: DiagramCpRender): 'front' | 'back' {
  if (render.mode === 'crease-pattern') return creasePatternSide(render);
  return render.mode === 'simulated' || render.mode === 'defox' ? 'front' : render.side;
}

/**
 * A picture's faces on the paper, as stored: a capture that adds them to a
 * picture drawn the same (its key unchanged) is still an edit, which keeps
 * every mark where it is.
 */
function paperFacesOn(picture: DiagramPicture | null): string | undefined {
  return picture?.kind === 'scene' ? picture.paperFaces : undefined;
}

/**
 * The style a captured picture says it was drawn in: a 3D one's light, a
 * bitmap's pens. A picture drawn the same in another — Off and a light at no
 * strength shade every face alike — is still an edit, or the step would go on
 * saying its light changed (`implementation-plans/diagram-step-light.md`, D7).
 */
function styleKeyOn(picture: DiagramPicture | null): string | null {
  if (picture?.kind === 'scene') return picture.styleKey;
  return picture?.kind === 'asset' ? (picture.styleKey ?? null) : null;
}

/** One References card, as a step is made from it. */
export interface SentReferencesStep {
  source: DiagramReferencesSource;
  /** The card's whole picture, its marks in it: what the step shows when they are not lifted. */
  picture: DiagramStepDiagramPicture;
  /**
   * The card split (17d): its paper as the picture, its marks as annotations
   * in picture units, tagged. Null for a card whose marks are past what a
   * step holds, pulled baked and said so; absent, pulled baked as a card was
   * before marks were lifted.
   */
  lifted?: LiftedCard | null;
  /** The card's sentence: the step's instruction until it is edited. */
  text: string;
}

/**
 * A References card split (17d): its sheet — the paper, as it stands — and
 * its marks, lifted. A Fold step arrives split the same way, its state the
 * picture and its fold's line and arrow the marks (`P` its picture's kind).
 */
export interface LiftedCard<P extends DiagramPicture = DiagramStepDiagramPicture> {
  picture: P;
  annotations: KnownDiagramAnnotation[];
}

/**
 * One Fold step, as a step is made from it (plan D17): its state's picture
 * and the marks its fold brings, tagged as the source's — never past what a
 * step holds, which a fold's line and arrow are not — and its sentence.
 */
export interface SentFoldStep {
  source: DiagramFoldStepSource;
  picture: DiagramScenePicture | DiagramAssetPicture;
  lifted: LiftedCard<DiagramScenePicture | DiagramAssetPicture>;
  /** The step's sentence (`source.sentence`), or none for the state after it. */
  text: string;
}

/** A step a pull makes: from a References card, or from a Fold step. */
export type SentDiagramStep = SentReferencesStep | SentFoldStep;

/** What a pull did beyond making steps (17d): the steps a card was pulled baked into, and the edited marks a Replace swapped away. */
export interface PulledMarks {
  /** Steps that show their card baked: its marks past what a step holds. */
  baked: string[];
  /** Marks lifted from the card a replaced step showed, edited by the author, that went with it. */
  replaced: number;
}

/**
 * Where the References browser puts the cards it pulls (D20), as it was
 * opened: after a step, at the end, into an empty step (filled by the first
 * card, the rest after it), or in place of a References step's picture
 * (Replace). A replaced step's instruction follows the new card only while it
 * is still the old card's own sentence (`DiagramReferencesSource.sentence`).
 */
export type DiagramPullAnchor =
  | { kind: 'after'; stepId: string }
  | { kind: 'end' }
  | { kind: 'fill'; stepId: string }
  | { kind: 'replace'; stepId: string };

/** What References sends: a card, made a step; or a turn-over card, made a turn (D22). */
export type SentReferencesEntry = SentReferencesStep | DiagramTurnKind;

/** What a pull sends: a References card or a Fold step, each made a step, or a turn between them (D22). */
export type SentDiagramEntry = SentDiagramStep | DiagramTurnKind;

/**
 * A card as the new step a pull makes of it: its marks lifted, in step with
 * its sheet, when they fit (17d); `baked` when they did not, and the card's
 * whole picture shows them. The Fold browser draws its cards so
 * (`foldPullPreviews.ts`), as the step Add makes.
 */
export function sentStep(
  card: SentDiagramStep,
  newId: DiagramIdFactory = randomDiagramId
): { step: DiagramStep; baked: boolean } {
  const step = createStep(newId);
  const lifted =
    card.lifted && card.lifted.annotations.length <= MAX_STEP_ANNOTATIONS ? card.lifted : null;
  const picture = lifted?.picture ?? card.picture;
  return {
    step: {
      ...step,
      source: card.source,
      picture,
      ...(lifted ? { annotations: [...lifted.annotations], annotatedPictureKey: picture.key } : {}),
      text: xmlText(card.text),
    },
    baked: !lifted && card.lifted !== undefined,
  };
}

/**
 * Cards pulled from References — or steps from Fold (plan D17), which pull
 * the same way — placed by `anchor`, in order: each a step, a turn-over card
 * (a Fold turn or rotation) a turn (D22). An anchor whose step is gone, or
 * can no longer be filled or replaced (it got a picture, it is a newer
 * build's), places the cards after it, or at the end. A step filled or
 * replaced takes the first card that makes a step; turns sent before it go
 * before it, never into it. The steps the cards became, in order — a filled
 * or replaced step first — and the turns.
 */
export function pullReferencesSteps(
  document: DiagramDocument,
  sent: readonly SentDiagramEntry[],
  anchor: DiagramPullAnchor,
  { newId = randomDiagramId }: { newId?: DiagramIdFactory } = {}
): { document: DiagramDocument; stepIds: string[]; turnIds: string[] } & PulledMarks {
  const baked: string[] = [];
  if (sent.length === 0) return { document, stepIds: [], turnIds: [], baked, replaced: 0 };
  const make = (card: SentDiagramEntry): DiagramEntry => {
    if ('kind' in card) return createTurn(card, newId);
    const made = sentStep(card, newId);
    if (made.baked) baked.push(made.step.id);
    return made.step;
  };
  const insertAt = (index: number, cards: readonly SentDiagramEntry[], into = document) => {
    const entries = cards.map(make);
    return {
      document: insertSteps(into, entries, index),
      stepIds: entries.filter(isStep).map((step) => step.id),
      turnIds: entries.filter(isTurn).map((turn) => turn.id),
    };
  };
  if (anchor.kind === 'end')
    return { ...insertAt(document.steps.length, sent), baked, replaced: 0 };
  const at = stepIndex(document, anchor.stepId);
  const target = stepById(document, anchor.stepId);
  const firstStep = sent.findIndex((card) => !('kind' in card));
  if (
    at < 0 ||
    !target ||
    anchor.kind === 'after' ||
    !anchorTakesCard(document, anchor) ||
    firstStep < 0
  ) {
    // Into a step that cannot take a card, or with no card that makes one: after it — a turn sent for
    // an empty step goes before it, which stays for the card that fills it.
    const before =
      target && firstStep < 0 && anchor.kind !== 'after' && anchorTakesCard(document, anchor);
    return {
      ...insertAt(at < 0 ? document.steps.length : before ? at : at + 1, sent),
      baked,
      replaced: 0,
    };
  }
  const first = sent[firstStep] as SentDiagramStep;
  const leading = sent.slice(0, firstStep);
  const rest = sent.slice(firstStep + 1);
  const words = (step: DiagramStep): string => {
    if (anchor.kind === 'fill') return filledText(step, xmlText(first.text));
    // Replaced: still the old card's words, they become the new card's; edited, they are the reader's.
    const own = sourceSentenceOf(step.source);
    return own !== undefined && step.text === own ? xmlText(first.text) : step.text;
  };
  // The card's marks follow the card (RM6): every one the old card brought
  // goes, edited or not, the new card's arrive, and the author's stay.
  let replaced = 0;
  const taken = updateStep(document, target.id, (step) => {
    const lifted = fits<DiagramPicture>(step, first.lifted) ? first.lifted : null;
    if (!lifted && first.lifted !== undefined) baked.push(step.id);
    // A card never continues an enlarged run: an empty step it fills starts whole, before its marks arrive (review fix 3).
    const next = startsWhole(
      step,
      {
        ...step,
        importStatus: undefined,
        source: first.source,
        picture: lifted?.picture ?? first.picture,
        text: words(step),
        revision: step.revision + 1,
      },
      document.assets
    );
    const swapped = swapCardMarks(step, next, lifted?.annotations ?? [], document.assets);
    replaced = editedCardMarksGone(step, swapped);
    return swapped;
  });
  const before = insertAt(at, leading, taken);
  const after = insertAt(at + leading.length + 1, rest, before.document);
  return {
    document: after.document,
    stepIds: [target.id, ...after.stepIds],
    turnIds: [...before.turnIds, ...after.turnIds],
    baked,
    replaced,
  };
}

/** Whether a card's lifted marks fit on `step` beside the author's own (17d): a step holds no more than a file keeps. */
function fits<P extends DiagramPicture>(
  step: DiagramStep,
  lifted: LiftedCard<P> | null | undefined
): lifted is LiftedCard<P> {
  return !!lifted && lifted.annotations.length + authorMarksOf(step).length <= MAX_STEP_ANNOTATIONS;
}

/**
 * The words a source's step was pulled with: a References card's, or a Fold
 * step's. While a step's instruction still equals them they are the
 * source's, and a source that brings others replaces them.
 */
export function sourceSentenceOf(source: DiagramStepSource | null): string | undefined {
  return source?.kind === 'references-step' || source?.kind === 'fold-step'
    ? source.sentence
    : undefined;
}

/**
 * A References step given another card or another way (17d, RM6): `next`,
 * the step with its new source and picture, with every mark the old card
 * brought taken away — edited or not, so trying another way never leaves two
 * arrows or two Ps — the new card's `arriving` first, in the step's units
 * (an enlarged step's window, `marksIntoUnits`), then the author's own, kept
 * where they were. Those are in step with the new picture if it is the
 * picture they were drawn on, or the same card's sheet seen from the same
 * side — its marks lifted now where they were baked, or pulled again — whose
 * paper has not moved under them (as Make Editable keeps them, §9); with
 * none, the step's marks are all the card's and in step with it.
 */
export function swapCardMarks(
  was: DiagramStep,
  next: DiagramStep,
  arriving: readonly KnownDiagramAnnotation[],
  assets: Readonly<Record<string, DiagramAsset>>
): DiagramStep {
  const own = next.annotations.filter((annotation) => !isCardMark(was, annotation));
  const placed = arriving.length > 0 ? marksIntoUnits(next, arriving, assets) : [];
  const key =
    own.length === 0 || sameSheetInStep(was, next)
      ? (next.picture?.key ?? null)
      : next.annotatedPictureKey;
  if (placed.length === 0 && own.length === next.annotations.length) {
    return key === next.annotatedPictureKey ? next : { ...next, annotatedPictureKey: key };
  }
  return { ...next, annotations: [...placed, ...own], annotatedPictureKey: key };
}

/**
 * Make Marks Editable (17e, RM8 and §9 of
 * `implementation-plans/diagram-references-annotations.md`): a References
 * step whose card's marks are still in its picture — every step pulled
 * before marks were lifted, and one pulled whole past what a step held —
 * shown as a fresh pull shows the card: `lifted`, the same card from the same
 * side split, its sheet the picture and every mark an annotation, tagged,
 * whatever the Show menu said. The author's marks stay, over the card's; in
 * step with the sheet if they were with the card, whose paper has not moved
 * under them, and under the notice still if they were not (`swapCardMarks`).
 * An enlarged step's marks go into its window. A step that records which
 * marks it was pulled with records them all now. The document itself when
 * `lifted` is not the step's card, brings nothing, or does not fit beside
 * the author's marks.
 */
export function makeCardMarksEditable(
  document: DiagramDocument,
  stepId: string,
  lifted: LiftedCard
): DiagramDocument {
  return updateStep(document, stepId, (step) => {
    const { picture, source } = step;
    if (source?.kind !== 'references-step' || picture?.kind !== 'step-diagram') return step;
    const card = lifted.picture;
    const same =
      card.mirrored === picture.mirrored &&
      stepDiagramCardKey(card.key) === stepDiagramCardKey(picture.key);
    if (!same || card.key === picture.key || lifted.annotations.length === 0 || !fits(step, lifted))
      return step;
    const next: DiagramStep = {
      ...step,
      source: source.marks ? { ...source, marks: { letters: true, highlights: true } } : source,
      picture: card,
      revision: step.revision + 1,
    };
    return swapCardMarks(step, next, lifted.annotations, document.assets);
  });
}

/**
 * Whether a References step's author's marks were in step with the card it
 * showed, `was`, and `next` shows the same card from the same side: one
 * sheet, its marks in the picture or lifted from it, so the paper under them
 * has not moved.
 */
function sameSheetInStep(was: DiagramStep, next: DiagramStep): boolean {
  const [before, after] = [was.picture, next.picture];
  return (
    before?.kind === 'step-diagram' &&
    after?.kind === 'step-diagram' &&
    was.annotatedPictureKey === before.key &&
    before.mirrored === after.mirrored &&
    stepDiagramCardKey(before.key) === stepDiagramCardKey(after.key)
  );
}

/**
 * Whether the anchor's own step takes the first card: an empty step to fill,
 * or a References step to replace, while it is still there and still so. A
 * step that got a picture some other way, or was taken away, takes nothing,
 * and every card goes after it (or at the end).
 */
export function anchorTakesCard(
  document: DiagramDocument | null,
  anchor: DiagramPullAnchor
): boolean {
  if (!document || (anchor.kind !== 'fill' && anchor.kind !== 'replace')) return false;
  const step = stepById(document, anchor.stepId);
  if (!step || isLockedStep(step)) return false;
  return anchor.kind === 'fill' ? !stepHasPicture(step) : step.source?.kind === 'references-step';
}

/** A step-diagram picture's key for a side: the model's own key, marked for the back. */
export function stepDiagramKey(modelKey: string, mirrored: boolean): string {
  const base = modelKey.endsWith(BACK_SUFFIX) ? modelKey.slice(0, -BACK_SUFFIX.length) : modelKey;
  return mirrored ? `${base}${BACK_SUFFIX}` : base;
}

const BACK_SUFFIX = '-back';

/** What a card's sheet with its marks lifted is keyed by (17d): after the card's own key, before the side's. */
const MARKS_SUFFIX = '-marks';

/**
 * The card a References picture shows, by its key (17d): the same on either
 * side, and whether its marks are in the picture or lifted from it — what
 * tells two pictures of one card, as the Way chooser and a paste do.
 */
export function stepDiagramCardKey(key: string): string {
  const front = stepDiagramKey(key, false);
  return front.endsWith(MARKS_SUFFIX) ? front.slice(0, -MARKS_SUFFIX.length) : front;
}

/**
 * The key of a card's sheet with its marks lifted (17d): the card's own,
 * marked `-marks`, then `-back` for the back. Never the baked picture's, so no
 * paint cache mixes a picture with its marks and one without.
 */
export function liftedStepDiagramKey(cardKey: string, mirrored: boolean): string {
  return stepDiagramKey(`${stepDiagramCardKey(cardKey)}${MARKS_SUFFIX}`, mirrored);
}

/**
 * Show a References step from one side or the other (D5: its pose is Turn
 * over). The picture is re-keyed, and its annotations are flipped with it
 * (D8), each fold named from the side it now shows (RM7: a valley line or
 * arrow a mountain, and back); the source keeps the side the card was sent
 * from.
 */
export function setReferencesSide(
  document: DiagramDocument,
  stepId: string,
  mirrored: boolean
): DiagramDocument {
  return updatePicture(document, stepId, (step) => {
    if (step.source?.kind !== 'references-step' || step.picture?.kind !== 'step-diagram')
      return step;
    if (step.picture.mirrored === mirrored) return step;
    const turned: DiagramStep = {
      ...step,
      picture: { ...step.picture, mirrored, key: stepDiagramKey(step.picture.key, mirrored) },
      revision: step.revision + 1,
    };
    return withCarriedAnnotations(step, turned, document.assets);
  });
}

/**
 * Fold a References step's card another way (D23): its picture becomes the
 * card drawn under that way — on the side the step shows — and the step
 * records the way and the card's sentence under it. Its instruction follows
 * only while it is still the old card's own words, as Replace's does. The
 * annotations stay where they were on a picture that changed (D8).
 */
export function setReferencesWay(
  document: DiagramDocument,
  stepId: string,
  way: {
    signature: string;
    picture: DiagramStepDiagramPicture;
    sentence: string;
    lifted?: LiftedCard | null;
  }
): DiagramDocument {
  return updatePicture(document, stepId, (step) => {
    if (step.source?.kind !== 'references-step' || step.picture?.kind !== 'step-diagram')
      return step;
    // The way it shows, baked or lifted: the same card.
    if (
      step.source.way === way.signature &&
      stepDiagramCardKey(step.picture.key) === stepDiagramCardKey(way.picture.key)
    ) {
      return step;
    }
    const sentence = xmlText(way.sentence);
    const own = step.source.sentence;
    // Lifted with the step's own choice of marks, when they fit beside the author's (17d).
    const lifted = fits(step, way.lifted) ? way.lifted : null;
    const chosen: DiagramStep = {
      ...step,
      source: { ...step.source, way: way.signature, sentence },
      picture: lifted?.picture ?? way.picture,
      text: own !== undefined && step.text === own ? sentence : step.text,
      revision: step.revision + 1,
    };
    // The card's marks follow the card (RM6); the author's stay where they were on a picture that changed (D8).
    return swapCardMarks(
      step,
      withCarriedAnnotations(step, chosen, document.assets),
      lifted?.annotations ?? [],
      document.assets
    );
  });
}

/** An upload's pose: how its shared asset is turned and flipped when the step is painted. */
export interface UploadPose {
  rotationQuarterTurns: QuarterTurns;
  mirrored: boolean;
}

/** The pose turned a quarter clockwise (1) or anticlockwise (-1), as it is shown. */
export function rotatePose(pose: UploadPose, quarterTurns: 1 | -1): UploadPose {
  const turns = (((pose.rotationQuarterTurns + quarterTurns) % 4) + 4) % 4;
  return { ...pose, rotationQuarterTurns: turns as QuarterTurns };
}

/**
 * The pose flipped left to right, as it is shown. The stored pose mirrors
 * first and turns after, so a flip of a turned picture also reverses its turn.
 */
export function mirrorPose(pose: UploadPose): UploadPose {
  return {
    rotationQuarterTurns: ((4 - pose.rotationQuarterTurns) % 4) as QuarterTurns,
    mirrored: !pose.mirrored,
  };
}

/**
 * Why a step's picture cannot be posed, or `null` when it can: it must be an
 * upload, and carry no annotation this build cannot read. A pose change carries
 * annotations with the picture (D8), and one that cannot be read cannot be
 * carried — it would be left pointing at the old pose.
 */
export function poseBlocker(step: DiagramStep): 'not-upload' | 'unknown-annotations' | null {
  if (isLockedStep(step) || step.source?.kind !== 'upload') return 'not-upload';
  const carried = step.annotations.some((annotation) => annotation.unknown !== undefined);
  if (carried) return 'unknown-annotations';
  return null;
}

/** Set an upload's pose, its annotations turned with it (D8). A no-op for a step {@link poseBlocker} refuses. */
export function setUploadPose(
  document: DiagramDocument,
  stepId: string,
  pose: UploadPose
): DiagramDocument {
  return updatePicture(document, stepId, (step) => {
    if (poseBlocker(step) !== null || step.source?.kind !== 'upload') return step;
    const { rotationQuarterTurns, mirrored } = step.source;
    if (rotationQuarterTurns === pose.rotationQuarterTurns && mirrored === pose.mirrored)
      return step;
    const posed: DiagramStep = {
      ...step,
      source: {
        ...step.source,
        rotationQuarterTurns: pose.rotationQuarterTurns,
        mirrored: pose.mirrored,
      },
      revision: step.revision + 1,
    };
    return withCarriedAnnotations(step, posed, document.assets);
  });
}

/**
 * A step's annotations edited: `edit` gets the readable ones and returns them
 * as they should be; one this build cannot read keeps its place. Touching
 * them marks them drawn on the picture the step has now (D8: "until they are
 * touched") — the author's: a mark a References card brought is in step
 * whatever, so touching only those leaves the author's out of step as they
 * were, under the notice (17d). A step with no picture takes none.
 */
export function editStepAnnotations(
  document: DiagramDocument,
  stepId: string,
  edit: (annotations: readonly KnownDiagramAnnotation[]) => readonly KnownDiagramAnnotation[]
): DiagramDocument {
  // A hand edit of an area tells a step enlarged from it with no record that it changed (review fix 4).
  const edited = updateStep(document, stepId, (step) => {
    if (step.picture === null) return step;
    const known = step.annotations.filter(isKnownAnnotation);
    // As this build writes them, whoever made them: within the step's reach, a label's text clean;
    // a mark its card brought, `edited` once it says anything else (17d).
    const edited = withAnnotationReach(stepReach(step), () =>
      withEditTags(known, edit(known).map(cleanAnnotation), cleanAnnotation)
    );
    if (sameAnnotations(edited, known)) return step;
    // A step holds no more than a file keeps.
    if (edited.length + (step.annotations.length - known.length) > MAX_STEP_ANNOTATIONS)
      return step;
    const next: DiagramStep = { ...step, annotations: mergeAnnotations(step.annotations, edited) };
    const touched = !annotationsOutOfStep(step) || authorMarksChanged(step, next);
    return touched ? { ...next, annotatedPictureKey: step.picture.key } : next;
  });
  return recordAreaBeforeEdit(document, edited, stepId);
}

/**
 * A step's annotations kept where they are on the picture it has now: what
 * the "picture changed" notice offers when they are right as they stand. A
 * no-op when they are already in step with it.
 */
export function keepStepAnnotations(document: DiagramDocument, stepId: string): DiagramDocument {
  return updateStep(document, stepId, (step) =>
    step.picture === null ||
    step.annotations.length === 0 ||
    step.annotatedPictureKey === step.picture.key
      ? step
      : { ...step, annotatedPictureKey: step.picture.key }
  );
}

/**
 * Whether a step's annotations were drawn on a picture other than the one it
 * has (D8): the author's — the marks a References card brought are made for
 * the picture they arrive with, and every carry takes them along (17d).
 */
export function annotationsOutOfStep(step: DiagramStep): boolean {
  return authorMarksOf(step).length > 0 && step.annotatedPictureKey !== (step.picture?.key ?? null);
}

/**
 * The step's annotations with the readable ones replaced by `edited`: each one
 * kept in its place, one taken out gone, a new one last — so one this build
 * cannot read keeps its place among them, and a newer build draws them in the
 * order it did.
 */
function mergeAnnotations(
  annotations: readonly DiagramAnnotation[],
  edited: readonly KnownDiagramAnnotation[]
): DiagramAnnotation[] {
  if (annotations.every(isKnownAnnotation)) return [...edited];
  const byId = new Map(edited.map((annotation) => [annotation.id, annotation]));
  const merged: DiagramAnnotation[] = [];
  for (const annotation of annotations) {
    if (!isKnownAnnotation(annotation)) merged.push(annotation);
    else if (byId.has(annotation.id)) {
      merged.push(byId.get(annotation.id)!);
      byId.delete(annotation.id);
    }
  }
  return [...merged, ...byId.values()];
}

/**
 * Whether two lists say the same, field for field: a control pressed on the
 * value it already shows builds a new annotation, and must not cost an undo step.
 */
function sameAnnotations(
  a: readonly KnownDiagramAnnotation[],
  b: readonly KnownDiagramAnnotation[]
): boolean {
  return (
    a.length === b.length && a.every((annotation, index) => sameAnnotation(annotation, b[index]))
  );
}

/**
 * Take a step's picture away, and its source with it. Its words and
 * annotations stay — a card's marks the author's now (17d).
 */
export function removeStepPicture(document: DiagramDocument, stepId: string): DiagramDocument {
  return updateStep(document, stepId, (step) =>
    stepHasPicture(step)
      ? releaseCardMarks(step, {
          ...step,
          importStatus: undefined,
          source: null,
          picture: null,
          revision: step.revision + 1,
        })
      : step
  );
}

/**
 * The asset a step's picture is drawn from, when it is one this build can
 * draw — a newer build's step's too, which is drawn as far as it reads.
 */
export function stepAsset(
  document: DiagramDocument,
  step: DiagramStep
): DiagramPictureAsset | null {
  if (step.picture?.kind !== 'asset') return null;
  const asset = document.assets[step.picture.assetId];
  return isPictureAsset(asset) ? asset : null;
}

/** Each carried value's JSON, made once: what a newer build wrote never changes here. */
const carriedJsonOf = new WeakMap<object, string>();

function jsonOnce(value: object): string {
  let json = carriedJsonOf.get(value);
  if (json === undefined) {
    json = JSON.stringify(value);
    carriedJsonOf.set(value, json);
  }
  return json;
}

/**
 * Everything a newer build wrote that this build carries without reading, as
 * JSON, one part each: its steps and turns, the annotations and assets this
 * build cannot read, and the document's own fields, page fields, style, page
 * arrangements, title block parts, fold line fields and linked step numbers it
 * does not read. An asset or a thumbnail named anywhere in it is kept, since
 * only that newer build knows what the name is for. The thumbnails carried
 * for those steps are no part of it: they are what it keeps.
 */
export function carriedJson(
  document: Pick<DiagramDocument, 'steps' | 'assets' | 'newer'>
): string[] {
  const parts: string[] = [];
  for (const entry of document.steps) {
    if (entry.unknown) parts.push(jsonOnce(entry.unknown));
    else if (!isTurn(entry)) {
      for (const annotation of entry.annotations) {
        if (!isKnownAnnotation(annotation)) parts.push(jsonOnce(annotation.unknown));
      }
    }
  }
  for (const asset of Object.values(document.assets)) {
    if (!isKnownAsset(asset)) parts.push(jsonOnce(asset.unknown));
  }
  const { newer } = document;
  for (const part of [
    newer?.fields,
    newer?.page,
    newer?.style,
    newer?.pageArrangements,
    newer?.titleBlockContent,
    newer?.foldLines,
    newer?.stepLinks,
  ]) {
    if (part) parts.push(jsonOnce(part));
  }
  return parts;
}

/**
 * The document as a file holds it: only the assets something still refers to.
 *
 * The store prunes as every edit lands, since each undo snapshot keeps its own
 * table, and the writer prunes again for a document from anywhere else (one
 * read from a hand-edited file). Four things keep an asset: a step's source
 * (the art it shows, or its own pattern) or picture naming it; the title
 * block's crease pattern naming it (a file uploaded for it); its id anywhere a
 * newer build wrote ({@link carriedJson}), which this build cannot read but
 * must not break; and being of a kind this build does not know, since only
 * that newer build knows what refers to it.
 * The same document comes back when nothing is dropped.
 */
export function withReferencedAssets(document: DiagramDocument): DiagramDocument {
  const kept = new Set<string>();
  for (const step of stepsOf(document)) {
    if (step.unknown) continue;
    if (step.source?.kind === 'upload') kept.add(step.source.assetId);
    if (step.source?.kind === 'cp' && step.source.pattern) kept.add(step.source.pattern);
    if (step.picture?.kind === 'asset') kept.add(step.picture.assetId);
  }
  const pattern = document.titleBlockContent?.pattern;
  if (pattern?.kind === 'upload') kept.add(pattern.assetId);
  // Read only for an asset no step of this build's names, which is rare.
  let carried: string[] | undefined;
  let dropped = false;
  const assets: Record<string, DiagramAsset> = {};
  for (const [id, asset] of Object.entries(document.assets)) {
    if (
      kept.has(id) ||
      !isKnownAsset(asset) ||
      (carried ??= carriedJson(document)).some((json) => json.includes(id))
    ) {
      assets[id] = asset;
    } else dropped = true;
  }
  return dropped ? { ...document, assets } : document;
}

export function setStepText(
  document: DiagramDocument,
  stepId: string,
  text: string
): DiagramDocument {
  const clean = xmlText(text);
  return updateStep(document, stepId, (step) =>
    step.text === clean ? step : { ...step, text: clean }
  );
}

export function setStepBreakBefore(
  document: DiagramDocument,
  stepId: string,
  breakBefore: boolean
): DiagramDocument {
  return updateStep(document, stepId, (step) =>
    step.breakBefore === breakBefore ? step : { ...step, breakBefore }
  );
}

/** What starts a page at a step: its own count ({@link DiagramStep.pageSteps}; null, none) and its page break. Each left as it is when unsaid. */
export interface DiagramPageStart {
  pageSteps?: number | null;
  breakBefore?: boolean;
}

/**
 * Steps' page starts set at once, by step id: a count clamped to
 * {@link PAGE_STEPS_RANGE}, null taking it away. A turn, an id the diagram
 * does not have and a newer build's step are left as they are, as every edit
 * leaves them (`updateStep`); the same document when nothing changes.
 */
export function setPageStarts(
  document: DiagramDocument,
  starts: ReadonlyMap<string, DiagramPageStart>
): DiagramDocument {
  if (starts.size === 0) return document;
  let changed = false;
  const steps = document.steps.map((entry) => {
    const start = starts.get(entry.id);
    if (!start || isTurn(entry) || isLockedStep(entry)) return entry;
    const next = withPageStart(entry, start);
    if (next !== entry) changed = true;
    return next;
  });
  return changed ? { ...document, steps } : document;
}

/** A step with its page start set; the same step when it already is. A count that is no number is no change. */
function withPageStart(step: DiagramStep, start: DiagramPageStart): DiagramStep {
  const asked = start.pageSteps;
  const pageSteps =
    asked === null
      ? undefined
      : asked === undefined || !Number.isFinite(asked)
        ? step.pageSteps
        : clampInteger(Math.round(asked), PAGE_STEPS_RANGE.min, PAGE_STEPS_RANGE.max);
  const breakBefore = start.breakBefore ?? step.breakBefore;
  if (pageSteps === step.pageSteps && breakBefore === step.breakBefore) return step;
  const { pageSteps: _was, ...rest } = step;
  return { ...rest, breakBefore, ...(pageSteps !== undefined ? { pageSteps } : {}) };
}

export function setDiagramTitle(document: DiagramDocument, title: string): DiagramDocument {
  const clean = xmlText(title);
  return document.title === clean ? document : { ...document, title: clean };
}

/**
 * The title block's content with each part `patch` says set: a source, or
 * `auto` taking it away; a subtitle or a note, a blank one taking it away; a
 * size, held to its range, the default taking it away; the band's colour, a
 * `#rrggbb` one (one that is no colour changing nothing), `paper` taking it
 * away; the credits by one edit, an index past the list changing nothing and
 * the last credit removed taking them away. A part it sets lets go of a newer
 * build's value for it, even one shown as this value; the same document when
 * nothing changes.
 */
export function setTitleBlockContent(
  document: DiagramDocument,
  patch: DiagramTitleBlockContentPatch
): DiagramDocument {
  const was = document.titleBlockContent ?? {};
  const source = (asked: DiagramTitleBlockSource | 'auto') =>
    asked === 'auto' ? undefined : (titleBlockSource(asked) ?? undefined);
  const text = (key: 'subtitle' | 'note', clean: (text: string) => string) => {
    const asked = patch[key];
    if (asked === undefined) return was[key];
    const cleaned = clean(asked);
    return cleaned.trim() ? cleaned : undefined;
  };
  const size = (key: 'modelSize' | 'patternSize') => {
    const asked = patch[key];
    if (asked === undefined || (asked !== 'default' && !Number.isFinite(asked))) return was[key];
    return asked === 'default' ? undefined : titleBlockArtSize(key, asked);
  };
  const credits = patch.credits ? editedCredits(was.credits ?? [], patch.credits) : was.credits;
  const bandColor =
    patch.bandColor === 'paper' ? undefined : (readHexColor(patch.bandColor) ?? was.bandColor);
  const next = titleBlockContentOf({
    model: patch.model === undefined ? was.model : source(patch.model),
    pattern: patch.pattern === undefined ? was.pattern : source(patch.pattern),
    subtitle: text('subtitle', titleBlockLine),
    credits: credits && credits.length > 0 ? credits : undefined,
    note: text('note', xmlText),
    modelSize: size('modelSize'),
    patternSize: size('patternSize'),
    bandColor,
    room: was.room,
  });
  const newer = withoutKeys(
    document.newer?.titleBlockContent,
    TITLE_BLOCK_PARTS.filter((key) => key !== 'room' && patch[key] !== undefined)
  );
  if (sameTitleBlockContent(was, next) && newer === document.newer?.titleBlockContent)
    return document;
  const { titleBlockContent: _was, ...rest } = document;
  const content = Object.keys(next).length > 0 ? { ...rest, titleBlockContent: next } : rest;
  return withNewer(content, { ...document.newer, titleBlockContent: newer });
}

/**
 * `document` with `asset`, a crease pattern read from a file, as its title
 * block's crease pattern (`implementation-plans/diagram-title-block-final-cp.md`):
 * the asset added and the pattern set to it in one edit, so one undo takes
 * both back. Setting the pattern lets go of a newer build's value for it, as
 * any setting of it does. An asset an earlier upload named goes when the edit
 * lands, as every asset nothing names (`withReferencedAssets`).
 */
export function setTitleBlockPatternUpload(
  document: DiagramDocument,
  asset: DiagramCreasePatternAsset
): DiagramDocument {
  const content = titleBlockContentOf({
    ...document.titleBlockContent,
    pattern: { kind: 'upload', assetId: asset.id },
  });
  const added: DiagramDocument = {
    ...document,
    assets: { ...document.assets, [asset.id]: asset },
    titleBlockContent: content,
  };
  return withNewer(added, {
    ...document.newer,
    titleBlockContent: withoutKeys(document.newer?.titleBlockContent, ['pattern']),
  });
}

/**
 * The crease-pattern asset the title block's pattern names, where it is set
 * to a file and the asset is this build's; null for any other pattern.
 */
export function titleBlockPatternAsset(
  document: Pick<DiagramDocument, 'titleBlockContent' | 'assets'>
): DiagramCreasePatternAsset | null {
  const pattern = document.titleBlockContent?.pattern;
  if (pattern?.kind !== 'upload') return null;
  const asset = Object.hasOwn(document.assets, pattern.assetId)
    ? document.assets[pattern.assetId]
    : undefined;
  return isCreasePatternAsset(asset) ? asset : null;
}

/**
 * `document` with the room its title block's words were measured to (`DiagramTitleBlockContent.room`, mm): what
 * the store keeps with a layout's packing after an edit of the words, no edit of its own. The same document where it
 * says that already, and for a room that is no length.
 */
export function setTitleBlockRoom(document: DiagramDocument, roomMm: number): DiagramDocument {
  if (!Number.isFinite(roomMm) || !(roomMm > 0) || document.titleBlockContent?.room === roomMm)
    return document;
  return {
    ...document,
    titleBlockContent: titleBlockContentOf({ ...document.titleBlockContent, room: roomMm }),
  };
}

/**
 * The first page's title block turned on or off by its toggle (`implementation-plans/diagram-title-block.md`,
 * Phase 1c). On: at today's share ({@link DEFAULT_PAGE_SETUP}; with no control for the share, a file's is the
 * default of its day) and, with `words`' — a new diagram's, in the author's language — the title where the diagram
 * has none, and the subtitle and credits where the content says nothing of them, so that the header is never bare
 * (Zach, 2026-10-15). Off: its share and its words kept. The author's own act, so the pages may move; the same
 * document where the block is already so.
 */
export function setTitleBlockShown(
  document: DiagramDocument,
  enabled: boolean,
  words: TitleBlockDefaultWords
): DiagramDocument {
  const { titleBlock } = document.page;
  if (titleBlock.enabled === enabled) return document;
  const shown = setPageSetup(document, {
    titleBlock: enabled ? DEFAULT_PAGE_SETUP.titleBlock : { ...titleBlock, enabled },
  });
  if (!enabled) return shown;
  const titled = shown.title.trim() === '' ? setDiagramTitle(shown, words.title) : shown;
  if (saysTitleBlockWords(document)) return titled;
  const { subtitle, credits } = defaultTitleBlockContent(words);
  return {
    ...titled,
    titleBlockContent: titleBlockContentOf({ ...titled.titleBlockContent, subtitle, credits }),
  };
}

/** Whether the title block's content, or a newer build's carried with it, says anything of its subtitle or credits. */
function saysTitleBlockWords(document: DiagramDocument): boolean {
  const own = document.titleBlockContent;
  const newer = document.newer?.titleBlockContent;
  return (
    own?.subtitle !== undefined ||
    own?.credits !== undefined ||
    (newer !== undefined && ('subtitle' in newer || 'credits' in newer))
  );
}

/** The content with only the parts that say something, in {@link TITLE_BLOCK_PARTS}' order. */
function titleBlockContentOf(parts: {
  [K in keyof DiagramTitleBlockContent]: DiagramTitleBlockContent[K] | undefined;
}): DiagramTitleBlockContent {
  return Object.fromEntries(
    TITLE_BLOCK_PARTS.flatMap((key) => (parts[key] === undefined ? [] : [[key, parts[key]]]))
  ) as DiagramTitleBlockContent;
}

/** The credits after one edit; the same list where it changes nothing. */
function editedCredits(
  credits: readonly DiagramTitleBlockCredit[],
  edit: DiagramTitleBlockCreditEdit
): readonly DiagramTitleBlockCredit[] {
  const inList = (at: number) => Number.isInteger(at) && at >= 0 && at < credits.length;
  if (edit.op === 'add') {
    const credit = titleBlockCredit(edit.credit ?? { label: '', value: '' });
    const at =
      edit.at !== undefined && Number.isInteger(edit.at)
        ? Math.min(Math.max(edit.at, 0), credits.length)
        : credits.length;
    return [...credits.slice(0, at), credit, ...credits.slice(at)];
  }
  if (!inList(edit.at)) return credits;
  if (edit.op === 'remove') return credits.filter((_, index) => index !== edit.at);
  const was = credits[edit.at]!;
  const credit = titleBlockCredit({
    label: edit.label ?? was.label,
    value: edit.value ?? was.value,
  });
  if (sameCredit(credit, was)) return credits;
  return credits.map((entry, index) => (index === edit.at ? credit : entry));
}

/**
 * A line of the title block's text as stored — the subtitle, a credit's label or its text — cleaned as all typed
 * text is, a line break a space. The one rule for the file and an edit.
 */
export function titleBlockLine(text: string): string {
  return xmlText(text).replace(/[\r\n]+/g, ' ');
}

/** A credit as stored: its label and its text value each one line. */
export function titleBlockCredit(credit: DiagramTitleBlockCredit): DiagramTitleBlockCredit {
  const value =
    typeof credit.value === 'string'
      ? titleBlockLine(credit.value)
      : { kind: 'step-count' as const };
  return { label: titleBlockLine(credit.label), value };
}

/** A size as stored: held to {@link TITLE_BLOCK_ART_SIZE_RANGE}, and none at its default. */
export function titleBlockArtSize(
  key: 'modelSize' | 'patternSize',
  value: number
): number | undefined {
  const held = clampNumber(value, TITLE_BLOCK_ART_SIZE_RANGE, TITLE_BLOCK_ART_SIZE_DEFAULTS[key]);
  return held === TITLE_BLOCK_ART_SIZE_DEFAULTS[key] ? undefined : held;
}

/**
 * The model's and the pattern's sizes the block is laid out at: the content's, or the defaults — and the default for
 * a part set to none, which draws nothing, so that a size kept for when it comes back moves nothing meanwhile.
 */
export function titleBlockArtSizes(content: DiagramTitleBlockContent | undefined): {
  modelSize: number;
  patternSize: number;
} {
  const size = (key: 'modelSize' | 'patternSize', part: 'model' | 'pattern') =>
    content?.[part]?.kind === 'none'
      ? TITLE_BLOCK_ART_SIZE_DEFAULTS[key]
      : (content?.[key] ?? TITLE_BLOCK_ART_SIZE_DEFAULTS[key]);
  return { modelSize: size('modelSize', 'model'), patternSize: size('patternSize', 'pattern') };
}

/** The number a credit's live step count prints: the last numbered step's (turns are not numbered, D22). */
export function titleBlockStepCount(document: DiagramDocument): number {
  return stepNumbers(document).size;
}

/**
 * A title block source as this build holds it, its own fields and no other;
 * null for a kind it does not make, or a step without its id. The one rule
 * for both the file (`readDiagram` drops such a part) and an edit (which
 * takes it as Auto), so that what is set reads back the same.
 */
export function titleBlockSource(value: {
  readonly kind?: unknown;
  readonly stepId?: unknown;
}): DiagramTitleBlockSource | null {
  if (value.kind === 'none') return { kind: 'none' };
  return value.kind === 'step' && typeof value.stepId === 'string' && value.stepId.length > 0
    ? { kind: 'step', stepId: value.stepId }
    : null;
}

function sameTitleBlockContent(a: DiagramTitleBlockContent, b: DiagramTitleBlockContent): boolean {
  return (
    sameSource(a.model, b.model) &&
    sameSource(a.pattern, b.pattern) &&
    a.subtitle === b.subtitle &&
    (a.credits ?? []).length === (b.credits ?? []).length &&
    (a.credits ?? []).every((credit, index) => sameCredit(credit, b.credits![index]!)) &&
    a.note === b.note &&
    a.modelSize === b.modelSize &&
    a.patternSize === b.patternSize &&
    a.bandColor === b.bandColor &&
    a.room === b.room
  );
}

function sameCredit(a: DiagramTitleBlockCredit, b: DiagramTitleBlockCredit): boolean {
  return (
    a.label === b.label &&
    (typeof a.value === 'string' ? a.value === b.value : typeof b.value !== 'string')
  );
}

function sameSource(
  a: DiagramTitleBlockPatternSource | undefined,
  b: DiagramTitleBlockPatternSource | undefined
): boolean {
  if (a?.kind === 'step' || b?.kind === 'step')
    return a?.kind === 'step' && b?.kind === 'step' && a.stepId === b.stepId;
  if (a?.kind === 'upload' || b?.kind === 'upload')
    return a?.kind === 'upload' && b?.kind === 'upload' && a.assetId === b.assetId;
  return a?.kind === b?.kind;
}

export function setHanStyle(document: DiagramDocument, hanStyle: DiagramHanStyle): DiagramDocument {
  if (document.hanStyle === hanStyle && document.newer?.hanStyle === undefined) return document;
  return withNewer({ ...document, hanStyle }, { ...document.newer, hanStyle: undefined });
}

export function setDiagramStyle(document: DiagramDocument, style: DiagramStyle): DiagramDocument {
  if (diagramStyleEquals(document.style, style) && document.newer?.style === undefined)
    return document;
  return withNewer(
    { ...document, style: snapshotDiagramStyle(style) },
    { ...document.newer, style: undefined }
  );
}

/**
 * Apply a partial page setup, clamped to the legal ranges. A field it sets
 * lets go of a newer build's value for it, even one shown as this value.
 */
export function setPageSetup(
  document: DiagramDocument,
  patch: Partial<DiagramPageSetup>
): DiagramDocument {
  const next = normalizePageSetup({ ...document.page, ...patch });
  const newerPage = withoutKeys(document.newer?.page, Object.keys(patch));
  if (pageSetupEquals(document.page, next) && newerPage === document.newer?.page) return document;
  const updated = { ...document, page: next };
  if (patch.flowContinuation !== undefined) delete updated.implicitSpreadFlow;
  return withNewer(updated, { ...document.newer, page: newerPage });
}

/**
 * The document with `arrangements` as its stored page arrangements
 * ({@link DiagramDocument.pageArrangements}), and no field at all when there
 * are none; the same document when they say what it holds. A newer build's
 * carried arrangements stay as they are: this build's stand beside them,
 * and theirs are what the file writes.
 */
export function withPageArrangements(
  document: DiagramDocument,
  arrangements: Readonly<Record<string, DiagramPageArrangement>>
): DiagramDocument {
  if (samePageArrangements(document.pageArrangements, arrangements)) return document;
  const { pageArrangements: _was, ...rest } = document;
  return Object.keys(arrangements).length > 0 ? { ...rest, pageArrangements: arrangements } : rest;
}

/**
 * The arrangements stored for the pages `firstStepIds` start with dropped —
 * or every one, for null — a newer build's carried ones among them, which a
 * re-pack here lets go of: Re-pack Page and Re-pack All Pages. The same
 * document when none is stored there.
 */
export function withoutPageArrangements(
  document: DiagramDocument,
  firstStepIds: readonly string[] | null
): DiagramDocument {
  const own = document.pageArrangements;
  const newer = document.newer?.pageArrangements;
  const keys = firstStepIds ?? [...Object.keys(own ?? {}), ...Object.keys(newer ?? {})];
  const keptOwn = withoutKeys(own, keys);
  const keptNewer = withoutKeys(newer, keys);
  if (keptOwn === own && keptNewer === newer) return document;
  const { pageArrangements: _was, ...rest } = document;
  const next = keptOwn
    ? { ...rest, pageArrangements: keptOwn as Readonly<Record<string, DiagramPageArrangement>> }
    : rest;
  return keptNewer === newer
    ? next
    : withNewer(next, { ...document.newer, pageArrangements: keptNewer });
}

/** A document with the newer build's values that still stand, and no `newer` at all when none does. */
function withNewer(document: DiagramDocument, newer: DiagramNewerFields): DiagramDocument {
  const { newer: _was, ...rest } = document;
  const standing = Object.fromEntries(
    Object.entries(newer).filter(([, value]) => value !== undefined)
  );
  return Object.keys(standing).length > 0 ? { ...rest, newer: standing } : rest;
}

/** `record` without `keys`: the same record when it has none of them, and none when nothing is left. */
function withoutKeys(
  record: Readonly<Record<string, unknown>> | undefined,
  keys: readonly string[]
): Readonly<Record<string, unknown>> | undefined {
  if (!record || !keys.some((key) => Object.hasOwn(record, key))) return record;
  const rest = Object.fromEntries(Object.entries(record).filter(([key]) => !keys.includes(key)));
  return Object.keys(rest).length > 0 ? rest : undefined;
}

/**
 * Whether a step can become a turn in its place (D24): one with no picture and
 * no link — the empty card that offers it — made by this build.
 */
export function canBecomeTurn(entry: DiagramEntry): entry is DiagramStep {
  return isStep(entry) && !isLockedStep(entry) && entry.source === null && entry.picture === null;
}

/**
 * An empty step made a turn in its place (D24). A turn has no words and no
 * marks, so the step's go with it; a new page it started starts at the step
 * after it instead, where the turn now leads. Null for a step that is not
 * empty (`canBecomeTurn`), a turn, or an id the diagram does not have.
 */
export function stepToTurn(
  document: DiagramDocument,
  stepId: string,
  kind: DiagramTurnKind,
  newId: DiagramIdFactory = randomDiagramId
): { document: DiagramDocument; turnId: string } | null {
  const index = stepIndex(document, stepId);
  const entry = document.steps[index];
  if (!entry || !canBecomeTurn(entry)) return null;
  const turn = createTurn(kind, newId);
  const steps = document.steps.slice();
  steps[index] = turn;
  if (entry.breakBefore) {
    const next = steps.findIndex((candidate, at) => at > index && isStep(candidate));
    const following = steps[next];
    if (following && isStep(following) && !isLockedStep(following))
      steps[next] = { ...following, breakBefore: true };
  }
  return { document: { ...document, steps }, turnId: turn.id };
}

/**
 * Set what a turn is (D22): which axis it turns over, or how far and which way
 * it rotates. What it is already is no change; a newer build's turn is never
 * changed.
 */
export function setTurn(
  document: DiagramDocument,
  turnId: string,
  kind: DiagramTurnKind
): DiagramDocument {
  const index = stepIndex(document, turnId);
  const turn = document.steps[index];
  if (!turn || !isTurn(turn) || isLockedTurn(turn) || sameTurnKind(turn, kind)) return document;
  const steps = document.steps.slice();
  steps[index] = createTurn(kind, () => turn.id);
  return { ...document, steps };
}

/**
 * Edit one step's own picture — a capture, a relink, a re-pose, a References
 * step's side or way — as {@link updateStep} does, its marks carried with it
 * (`withCarriedAnnotations`): the records of the steps enlarged from an area
 * on it go with an area the picture carried, so a carry says no enlarged step
 * is out of date (review fix 4, `followAreaRecords`).
 */
function updatePicture(
  document: DiagramDocument,
  stepId: string,
  edit: (step: DiagramStep) => DiagramStep
): DiagramDocument {
  return followAreaRecords(document, updateStep(document, stepId, edit), stepId);
}

/**
 * Edit one step; a turn, an unknown id or a newer build's step is left as it
 * is. An edit that leaves the step a source that cannot be drawn lit — an
 * upload, a References card, none — takes its own light with it (D4), and one
 * that takes its crease pattern away takes the fold lines drawn for it.
 */
function updateStep(
  document: DiagramDocument,
  stepId: string,
  edit: (step: DiagramStep) => DiagramStep
): DiagramDocument {
  const index = stepIndex(document, stepId);
  if (index < 0) return document;
  const step = document.steps[index];
  if (isTurn(step) || isLockedStep(step)) return document;
  const edited = releaseFoldLines(step, edit(step));
  const next = canHoldLight(edited.source) ? edited : withStepLight(edited, null);
  if (next === step) return document;
  const steps = document.steps.slice();
  steps[index] = next;
  return { ...document, steps };
}

/** Every paper size, as the Page pane offers them: Custom last. */
export const PAPER_SIZES: readonly DiagramPaperSize[] = ['a4', 'a5', 'b5-jis', 'letter', 'custom'];

/**
 * A page setup from anything, every field checked and clamped, each falling
 * back on its own to its legacy value (`PAGE_SETTINGS`) where it is missing or
 * damaged: a file that does not say a setting was written by a build that did
 * not know it, and is drawn as that build drew it — never as today's default.
 * Used by the edit above, which says every field, and by the file reader, so
 * a hand-edited file and a stepper reach the same legal values.
 */
export function normalizePageSetup(value: unknown): DiagramPageSetup {
  const legacy = <K extends Exclude<keyof DiagramPageSetup, 'stepsPerPage'>>(key: K) =>
    PAGE_SETTINGS[key].legacy;
  const source = isRecord(value) ? value : {};
  const numbers = isRecord(source.pageNumbers) ? source.pageNumbers : {};
  const columns = clampWhole(source.columns, PAGE_COLUMNS_RANGE, legacy('columns'));
  const rows = clampWhole(source.rows, PAGE_ROWS_RANGE, legacy('rows'));
  return {
    size: PAPER_SIZES.includes(source.size as DiagramPaperSize)
      ? (source.size as DiagramPaperSize)
      : legacy('size'),
    customSize: readPaperSheet(source.customSize),
    orientation:
      source.orientation === 'landscape' || source.orientation === 'portrait'
        ? source.orientation
        : legacy('orientation'),
    marginMm: clampNumber(source.marginMm, PAGE_MARGIN_MM_RANGE, legacy('marginMm')),
    layout: source.layout === 'flow' || source.layout === 'grid' ? source.layout : legacy('layout'),
    columns,
    rows,
    stepsPerPage: clampWhole(
      source.stepsPerPage,
      STEPS_PER_PAGE_RANGE,
      PAGE_SETTINGS.stepsPerPage.legacy({
        columns: wholeOr(source.columns, columns),
        rows: wholeOr(source.rows, rows),
      })
    ),
    showPath: typeof source.showPath === 'boolean' ? source.showPath : legacy('showPath'),
    pathWidthMm: clampNumber(source.pathWidthMm, PATH_WIDTH_MM_RANGE, legacy('pathWidthMm')),
    pathColor: readHexColor(source.pathColor) ?? legacy('pathColor'),
    firstPageSide: DIAGRAM_PAGE_SIDES.includes(source.firstPageSide as DiagramPageSide)
      ? (source.firstPageSide as DiagramPageSide)
      : legacy('firstPageSide'),
    flowContinuation: FLOW_CONTINUATIONS.includes(
      source.flowContinuation as DiagramFlowContinuation
    )
      ? (source.flowContinuation as DiagramFlowContinuation)
      : legacy('flowContinuation'),
    showTitle: typeof source.showTitle === 'boolean' ? source.showTitle : legacy('showTitle'),
    pageNumbers: {
      enabled:
        typeof numbers.enabled === 'boolean' ? numbers.enabled : legacy('pageNumbers').enabled,
      first: clampWhole(numbers.first, FIRST_PAGE_NUMBER_RANGE, legacy('pageNumbers').first),
    },
    flowBands: readFlowBands(source.flowBands),
    flowPreferBands: clampNumber(
      source.flowPreferBands,
      FLOW_WEIGHT_RANGE,
      legacy('flowPreferBands')
    ),
    flowBendSteps:
      typeof source.flowBendSteps === 'boolean' ? source.flowBendSteps : legacy('flowBendSteps'),
    flowNesting: clampNumber(source.flowNesting, FLOW_WEIGHT_RANGE, legacy('flowNesting')),
    flowSteadiness: clampNumber(source.flowSteadiness, FLOW_WEIGHT_RANGE, legacy('flowSteadiness')),
    stepNumbers: STEP_NUMBER_PLACES.includes(source.stepNumbers as DiagramStepNumberPlace)
      ? (source.stepNumbers as DiagramStepNumberPlace)
      : legacy('stepNumbers'),
    stepNumberDisplay: STEP_NUMBER_DISPLAYS.includes(
      source.stepNumberDisplay as DiagramStepNumberDisplay
    )
      ? (source.stepNumberDisplay as DiagramStepNumberDisplay)
      : legacy('stepNumberDisplay'),
    titleBlock: readTitleBlockSetup(source.titleBlock),
  };
}

/** The custom size's sides from anything: each one checked and held to its range, else its legacy value. */
function readPaperSheet(value: unknown): DiagramPaperSheet {
  const legacy = PAGE_SETTINGS.customSize.legacy;
  if (!isRecord(value)) return legacy;
  return {
    widthMm: clampNumber(value.widthMm, PAPER_SIDE_MM_RANGE, legacy.widthMm),
    heightMm: clampNumber(value.heightMm, PAPER_SIDE_MM_RANGE, legacy.heightMm),
  };
}

/** The title block's setup from anything: whole, each field checked and clamped, or the legacy value where it is no object. */
function readTitleBlockSetup(value: unknown): DiagramTitleBlockSetup {
  const legacy = PAGE_SETTINGS.titleBlock.legacy;
  if (!isRecord(value)) return legacy;
  return {
    enabled: typeof value.enabled === 'boolean' ? value.enabled : legacy.enabled,
    heightShare: clampNumber(value.heightShare, TITLE_BLOCK_SHARE_RANGE, legacy.heightShare),
  };
}

/**
 * A flow page's band count from anything: `auto`, or a count rounded whole
 * and clamped to {@link FLOW_BANDS_RANGE}; anything else, the legacy value.
 */
function readFlowBands(value: unknown): DiagramFlowBands {
  if (value === 'auto') return 'auto';
  if (typeof value !== 'number' || !Number.isFinite(value)) return PAGE_SETTINGS.flowBands.legacy;
  return clampWhole(value, FLOW_BANDS_RANGE, FLOW_BANDS_RANGE.min) as DiagramFlowBands;
}

export function pageSetupEquals(a: DiagramPageSetup, b: DiagramPageSetup): boolean {
  return (
    a.size === b.size &&
    a.customSize.widthMm === b.customSize.widthMm &&
    a.customSize.heightMm === b.customSize.heightMm &&
    a.orientation === b.orientation &&
    a.marginMm === b.marginMm &&
    a.layout === b.layout &&
    a.columns === b.columns &&
    a.rows === b.rows &&
    a.stepsPerPage === b.stepsPerPage &&
    a.showPath === b.showPath &&
    a.pathWidthMm === b.pathWidthMm &&
    a.pathColor === b.pathColor &&
    a.firstPageSide === b.firstPageSide &&
    a.flowContinuation === b.flowContinuation &&
    a.showTitle === b.showTitle &&
    a.pageNumbers.enabled === b.pageNumbers.enabled &&
    a.pageNumbers.first === b.pageNumbers.first &&
    a.flowBands === b.flowBands &&
    a.flowPreferBands === b.flowPreferBands &&
    a.flowBendSteps === b.flowBendSteps &&
    a.flowNesting === b.flowNesting &&
    a.flowSteadiness === b.flowSteadiness &&
    a.stepNumbers === b.stepNumbers &&
    a.stepNumberDisplay === b.stepNumberDisplay &&
    a.titleBlock.enabled === b.titleBlock.enabled &&
    a.titleBlock.heightShare === b.titleBlock.heightShare
  );
}

/** A colour as `#rrggbb`, lower case; null for anything else. */
export function readHexColor(value: unknown): string | null {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null;
}

function diagramStyleEquals(a: DiagramStyle, b: DiagramStyle): boolean {
  if ('preset' in a || 'preset' in b) {
    return (
      'preset' in a &&
      'preset' in b &&
      a.preset === b.preset &&
      JSON.stringify(snapshotDiagramStyle(a).style) ===
        JSON.stringify(snapshotDiagramStyle(b).style)
    );
  }
  return JSON.stringify(a.style) === JSON.stringify(b.style);
}

function clampNumber(
  value: unknown,
  range: { min: number; max: number },
  fallback: number
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(range.max, Math.max(range.min, value));
}

function clampWhole(value: unknown, range: { min: number; max: number }, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return clampInteger(Math.round(value), range.min, range.max);
}

/** `value` as said, rounded whole, when it is a finite number; else `fallback`. */
function wholeOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
}

function clampInteger(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
