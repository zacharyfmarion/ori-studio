import {
  ANALYTICS_EVENTS,
  COUNT_BUCKETS,
  DIAGRAM_EMPTY_STEP_BUCKETS,
  DIAGRAM_MARKS_BUCKETS,
  DIAGRAM_PAGE_COUNT_BUCKETS,
  DIAGRAM_UPLOAD_COUNT_BUCKETS,
  DIAGRAM_UPLOAD_KB_BUCKETS,
  DIAGRAM_CONNECTED_SPREAD_PERCENT_BUCKETS,
  DIAGRAM_SPREAD_AXIS_DEGREE_BUCKETS,
  DIAGRAM_SPREAD_PERCENT_BUCKETS,
  DIAGRAM_SPREAD_SKEW_PERCENT_BUCKETS,
  DIAGRAM_STEP_BATCH_BUCKETS,
  DIAGRAM_TITLE_BLOCK_CREDIT_BUCKETS,
  bucketCount,
} from './events';
import type {
  DiagramAnnotationColor,
  DiagramAnnotationSnap,
  DiagramMarkStyleOption,
  DiagramMarkStyleValue,
  DiagramPoseCarryKept,
  DiagramPoseCarryResult,
  DiagramPoseCarryVia,
  DiagramViewCopiedFrom,
  DiagramViewCopiedRender,
  DiagramStarFillName,
  DiagramPushShapeName,
  DiagramLineModeName,
  DiagramTextSize,
  DiagramTextStyleOption,
  DiagramTextToggle,
  DiagramAnnotationTool,
  DiagramDivisionsPlaced,
  DiagramLineCover,
  DiagramBehindEnds,
  DiagramBehindLayers,
  DiagramFlipAxis,
  DiagramArrowShapeGesture,
  DiagramShapedArrowHalf,
  DiagramShapedArrowKind,
  DiagramCaptureKind,
  DiagramCaptureOutcome,
  DiagramCaptureVia,
  DiagramExportFormat,
  DiagramPdfPreset,
  DiagramPictureExportFormat,
  DiagramPictureFormat,
  DiagramPictureHand,
  DiagramPictureKind,
  DiagramPictureSide,
  DiagramTurnedBy,
  DiagramTurnModelInput,
  DiagramPageSetting,
  DiagramRepackScope,
  DiagramRepackVia,
  DiagramPictureUploadOutcome,
  DiagramPoseAction,
  DiagramPulledInto,
  DiagramPulledMarks,
  DiagramPulledMode,
  DiagramImportMenuFrom,
  DiagramImportWayName,
  DiagramImportedMarkEdit,
  DiagramMarksAction,
  DiagramMarksActionVia,
  DiagramMarksLiftedVia,
  DiagramMarksSelectedVia,
  PaperExportMarkShown,
  DiagramSourceWorkspace,
  DiagramExampleOutcome,
  DiagramShowAsName,
  DiagramShowAsVia,
  DiagramSpreadDirection,
  DiagramSpreadTracking,
  DiagramStepAddedSource,
  DiagramStepAddedVia,
  DiagramTurnAddedKind,
  DiagramTurnAddedVia,
  DiagramRotationTarget,
  DiagramStepOpenedMode,
  DiagramInstructionEditedVia,
  DiagramStepLinkAction,
  DiagramStepLinkPlace,
  DiagramStepOpenedVia,
  DiagramStyleChoiceName,
  DiagramTitleBlockBand,
  DiagramStepNumbersChoice,
  DiagramPaperSizeChoice,
  DiagramTitleBlockChoice,
  DiagramTitleBlockPatternFormat,
  DiagramTitleBlockCreditChange,
  DiagramTitleBlockSize,
  DiagramTitleBlockTextShown,
  DiagramView,
  DiagramStepsAction,
  DiagramStepsActionVia,
  DiagramStepsReorderMethod,
} from './events';
import type { LayerSpreadOptions } from '../cp-workspace/folded/foldedLayerSpread';
import { SPREAD_AMOUNT_RANGE } from '../cp-workspace/folded/layerSpreadSettings';
import { track } from './runtime';

/**
 * A step was added to the diagram.
 *
 * Hand-placed because adding a step is a store action reached from several
 * controls, none of which dispatches a `MENU_ACTION_ID`. Enums only: never the
 * instruction, the picture or its name.
 */
export function trackDiagramStepAdded(
  picture: DiagramStepAddedSource,
  via: DiagramStepAddedVia
): void {
  track(ANALYTICS_EVENTS.diagramStepAdded, { picture, via });
}

/** A turn was added between steps (D22): a turn-over or a rotation, and where it was made. */
export function trackDiagramTurnAdded(
  kind: 'turn-over' | 'rotate',
  via: DiagramTurnAddedVia
): void {
  const turn: DiagramTurnAddedKind = kind === 'turn-over' ? 'turn_over' : 'rotate';
  track(ANALYTICS_EVENTS.diagramTurnAdded, { turn, via });
}

/**
 * A rotation's Amount set to Custom in the Step pane or the Layers pane: on
 * a turn or a rotate mark. Placed by hand: the segmented control is no menu
 * action, and a menu cannot set an angle. Never the angle itself.
 */
export function trackDiagramRotationCustomized(target: DiagramRotationTarget): void {
  track(ANALYTICS_EVENTS.diagramRotationCustomized, { target });
}

/**
 * One file of an upload, and what became of it. `sizeBytes` is the file's, when
 * it is known (a desktop pick is sized only by reading it); `count` is how many
 * files the upload carried. Enums and buckets only: never the file's name.
 */
export function trackDiagramPictureUploaded(
  format: DiagramPictureFormat,
  outcome: DiagramPictureUploadOutcome,
  sizeBytes: number | null,
  count: number
): void {
  track(ANALYTICS_EVENTS.diagramPictureUploaded, {
    format,
    outcome,
    kb_bucket:
      sizeBytes === null ? 'unknown' : bucketCount(sizeBytes / 1024, DIAGRAM_UPLOAD_KB_BUCKETS),
    upload_count_bucket: bucketCount(count, DIAGRAM_UPLOAD_COUNT_BUCKETS),
  });
}

/**
 * Pose's play button pressed over a step shown as Simulated that was saved
 * before its solver settled: the simulation goes on from the positions saved.
 */
export function trackDiagramSimulationResumed(): void {
  track(ANALYTICS_EVENTS.diagramSimulationResumed);
}

/**
 * Fold Again pressed on a Simulated step whose saved shape this build cannot
 * put back: the paper folds from flat, and leaving Pose saves what it shows.
 */
export function trackDiagramSimulationFoldedAgain(): void {
  track(ANALYTICS_EVENTS.diagramSimulationFoldedAgain);
}

/**
 * A step's instruction was written, and where: once a sitting at a field, not
 * once a pause in typing. Placed by hand: a field is no menu action. Never the
 * words, nor how many.
 */
export function trackDiagramInstructionEdited(via: DiagramInstructionEditedVia): void {
  track(ANALYTICS_EVENTS.diagramInstructionEdited, { via });
}

/**
 * A step's number in a text was linked to its step, or let go: `typed` once a
 * sitting at the field, `picked` once a visit to the list. Placed by hand: a
 * field is no menu action. Never the words, the numbers or the steps.
 */
export function trackDiagramStepLinkChanged(
  action: DiagramStepLinkAction,
  place: DiagramStepLinkPlace
): void {
  track(ANALYTICS_EVENTS.diagramStepLinkChanged, { action, place });
}

/** A step opened in detail, and in which half. */
export function trackDiagramStepOpened(
  via: DiagramStepOpenedVia,
  detail: DiagramStepOpenedMode
): void {
  track(ANALYTICS_EVENTS.diagramStepOpened, { via, detail });
}

/**
 * What `diagram annotation added` says about some marks alone: how equal
 * divisions were laid, a solid line's or a label's colour, a label's Bold,
 * halo and size (17b), and how much of the picture's lines a line mark lies
 * along, which it leaves out under it.
 */
export interface DiagramAnnotationAddedDetail {
  placed?: DiagramDivisionsPlaced;
  covers?: DiagramLineCover;
  color?: DiagramAnnotationColor;
  bold?: DiagramTextToggle;
  halo?: DiagramTextToggle;
  size?: DiagramTextSize;
  /** A star's fill, as the rail's Fill laid it (Revision 3). */
  fill?: DiagramStarFillName;
  /** A push arrow's shape, as the tool hint's Shape laid it. */
  shape?: DiagramPushShapeName;
  /** How the Line tool located a line it drew: where its ends were put (`free`), or by Axiom 2, 3 or 4. */
  lineMode?: DiagramLineModeName;
}

/**
 * An annotation drawn on a step's picture, by its tool, and how it was put
 * down: snapped, freely, or neither — and equal divisions, whether they were
 * dragged or put on a line with a click (`placed`), a solid line, the
 * colour it was drawn in, by name (`color`, 17a), a label, its colour,
 * Bold, halo and size, as the rail's Text Style set them (17b), and a line,
 * how much of the picture's lines it lies along (`covers_line`), which it
 * leaves out under it, a line the Line tool drew, how it located it
 * (`line_mode`), and a push arrow, the shape it was laid in (`shape`).
 * Which marks a diagram is drawn with, whether Annotate
 * is used at all, and whether snapping helps. Never where it is, nor a
 * label's words, nor a colour's value.
 */
export function trackDiagramAnnotationAdded(
  tool: DiagramAnnotationTool,
  snap: DiagramAnnotationSnap,
  { placed, size, covers, lineMode, ...detail }: DiagramAnnotationAddedDetail = {}
): void {
  track(ANALYTICS_EVENTS.diagramAnnotationAdded, {
    mark: tool,
    snap,
    ...(placed === undefined ? {} : { divisions: placed }),
    ...(size === undefined ? {} : { text_size: size }),
    ...(covers === undefined ? {} : { covers_line: covers }),
    ...(lineMode === undefined ? {} : { line_mode: lineMode }),
    ...detail,
  });
}

/**
 * A label's Bold, Halo or Size changed in the Layers pane (17b): which, and
 * what to — whether people style text beyond what they pull from References.
 * Never the text, nor a size but by name.
 */
export function trackDiagramTextStyled(
  option: DiagramTextStyleOption,
  value: DiagramTextToggle | DiagramTextSize
): void {
  track(ANALYTICS_EVENTS.diagramTextStyled, { option, value });
}

/**
 * One of a mark's own options changed (Revision 3): its kind, which option,
 * and what it became — equal divisions' Short Dividers on or off, a star's
 * Fill, an x-ray's Depth (bucketed) or Anchor (picked, or Auto again) — or
 * how: a star, an eye, an oval or a rectangle resized or turned by its
 * transform box (`handle`), or its Rotation typed in the Layers pane
 * (`field`). Whether the options the marks gained are used. Never where the
 * mark is, its size, its angle or how deep it goes past three.
 */
export function trackDiagramMarkStyled(
  mark: DiagramAnnotationTool,
  option: DiagramMarkStyleOption,
  value: DiagramMarkStyleValue
): void {
  track(ANALYTICS_EVENTS.diagramMarkStyled, { mark, option, value });
}

/**
 * A solid line's colour changed in the Layers pane (17a), or a label's (17b): its kind and the
 * colour, by name — whether a line's colour is changed after it is drawn,
 * and to what. Once per pick: a custom colour dragged about in the picker is
 * one. Never the colour itself.
 */
export function trackDiagramAnnotationRecolored(
  mark: DiagramAnnotationTool,
  color: DiagramAnnotationColor
): void {
  track(ANALYTICS_EVENTS.diagramAnnotationRecolored, { mark, color });
}

/**
 * A mark first put under a flap (15e): its kind, which of its Depths, and how
 * many flaps it goes under — whether people mark what is hidden, and on what.
 * Once, when the first Depth leaves 0; never where.
 */
export function trackDiagramAnnotationBehind(
  mark: DiagramAnnotationTool,
  ends: DiagramBehindEnds,
  layers: DiagramBehindLayers
): void {
  track(ANALYTICS_EVENTS.diagramAnnotationBehind, { mark, ends, layers });
}

/**
 * A mark flipped over in Annotate, from the Layers pane: its kind and which
 * way — whether flipping is used, and on what. Each flip; never where.
 */
export function trackDiagramAnnotationFlipped(
  mark: DiagramAnnotationTool,
  axis: DiagramFlipAxis
): void {
  track(ANALYTICS_EVENTS.diagramAnnotationFlipped, { mark, axis });
}

/**
 * Several marks selected in Annotate where one or none was: how, and how many
 * (bucketed). Once as the selection grows to several, not for each mark added
 * after. Never which marks.
 */
export function trackDiagramMarksSelected(via: DiagramMarksSelectedVia, count: number): void {
  track(ANALYTICS_EVENTS.diagramMarksSelected, {
    via,
    count_bucket: bucketCount(count, DIAGRAM_MARKS_BUCKETS),
  });
}

/**
 * A verb done to several selected marks at once
 * (`diagram-annotate-multi-select.md`): which, how many it took (bucketed),
 * and where. Never which marks, nor where they lie.
 */
export function trackDiagramMarksActedOn(
  action: DiagramMarksAction,
  count: number,
  via: DiagramMarksActionVia
): void {
  track(ANALYTICS_EVENTS.diagramMarksActedOn, {
    action,
    count_bucket: bucketCount(count, DIAGRAM_MARKS_BUCKETS),
    via,
  });
}

/**
 * A fold arrow shaped by hand for the first time — its arc made a path — by
 * the Edit Path gesture that did it, and for a fold-and-unfold arrow the half
 * that edit touched (`half`). Once per arrow, not per edit: whether arrows
 * are shaped at all, which way in people find, and whether a return is
 * reshaped first. Never where.
 */
export function trackDiagramArrowShaped(
  mark: DiagramShapedArrowKind,
  gesture: DiagramArrowShapeGesture,
  half?: DiagramShapedArrowHalf
): void {
  track(
    ANALYTICS_EVENTS.diagramArrowShaped,
    half === undefined ? { mark, gesture } : { mark, gesture, half }
  );
}

/**
 * A pose verb on a step's picture, and what the picture is. A spread verb
 * that leaves the layers spread also says how (Phase 13): its kind and the
 * amount bucketed, and a depth spread's direction or an affine one's layer
 * held still, with its skew and axis bucketed — never a value itself. A
 * turn-over says which side of the paper the picture shows after it, and a
 * crease pattern's paper side the side whose colour its paper takes. A step
 * to another layer order within a step's layer constraints, on the Layer
 * order host engine rather than the kernel's orders, is `constrained` (sent
 * only then), as Edit's `fold solution cycled` is. A turn set on the Rotation
 * slider says how (`turned_by`): let go on a stop, between stops, by a key,
 * or typed. A 3D or Simulated camera saved with a turn of Turn Model's in it
 * says what turned it (`input`): the rings, the fields, or both — never an
 * angle. A Simulated picture says what the simulator's hands left on it
 * (`hand`): posed, pinned, or neither — never which faces, nor how many.
 */
export function trackDiagramPicturePosed(
  action: DiagramPoseAction,
  picture: DiagramPictureKind,
  {
    spread,
    side,
    constrained,
    turnedBy,
    turnInput,
    hand,
  }: {
    spread?: DiagramSpreadTracking;
    side?: DiagramPictureSide;
    constrained?: true;
    turnedBy?: DiagramTurnedBy;
    turnInput?: DiagramTurnModelInput;
    hand?: DiagramPictureHand;
  } = {}
): void {
  track(ANALYTICS_EVENTS.diagramPicturePosed, {
    action,
    picture,
    ...(spread ? spreadProperties(spread) : {}),
    ...(side ? { side } : {}),
    ...(constrained ? { constrained: true } : {}),
    ...(turnedBy ? { turned_by: turnedBy } : {}),
    ...(turnInput ? { input: turnInput } : {}),
    ...(hand ? { hand } : {}),
  });
}

/**
 * A flat picture's spread as the events that say how one is set count it —
 * `diagram picture posed` and `fold spread changed` — its kind, amount and
 * how it goes: values here, bucketed by {@link spreadProperties}.
 */
export function spreadTracking(spread: LayerSpreadOptions): DiagramSpreadTracking {
  if (spread.kind === 'connected') return { kind: 'connected', amount: spread.amount };
  return spread.kind === 'depth'
    ? {
        kind: 'depth',
        direction: spread.toward.replace('-', '_') as DiagramSpreadDirection,
        amount: spread.amount,
      }
    : {
        kind: 'affine',
        amount: spread.amount,
        keep: spread.keep,
        skew: spread.skew,
        axisDeg: spread.axisDeg,
      };
}

/**
 * A Default spread's amount, in percent as its slider shows it: the height
 * multiplier's range, 0 to 2, read as 0 to 100% (`LayerSpreadRows`).
 */
const CONNECTED_SPREAD_PERCENT_PER_AMOUNT = 100 / SPREAD_AMOUNT_RANGE.connected.max;

/**
 * A spread's enum and bucketed properties: never a value itself. A Default
 * spread's amount is a height multiplier, bucketed as its slider shows it on
 * a ladder of its own; the others' are a share of the model or of the way
 * back to the sheet.
 */
export function spreadProperties(spread: DiagramSpreadTracking): Record<string, string> {
  const percent = (fraction: number) => Math.round(fraction * 10_000) / 100;
  if (spread.kind === 'connected') {
    const shown = Math.round(spread.amount * CONNECTED_SPREAD_PERCENT_PER_AMOUNT * 100) / 100;
    return {
      spread_kind: spread.kind,
      spread_amount_bucket: bucketCount(shown, DIAGRAM_CONNECTED_SPREAD_PERCENT_BUCKETS),
    };
  }
  const common = {
    spread_kind: spread.kind,
    spread_amount_bucket: bucketCount(percent(spread.amount), DIAGRAM_SPREAD_PERCENT_BUCKETS),
  };
  return spread.kind === 'depth'
    ? { ...common, spread_direction: spread.direction }
    : {
        ...common,
        spread_keep: spread.keep,
        spread_skew_bucket: bucketCount(percent(spread.skew), DIAGRAM_SPREAD_SKEW_PERCENT_BUCKETS),
        spread_axis_bucket: bucketCount(spread.axisDeg, DIAGRAM_SPREAD_AXIS_DEGREE_BUCKETS),
      };
}

/** A step's picture removed, and what it was. */
export function trackDiagramPictureRemoved(picture: DiagramPictureKind): void {
  track(ANALYTICS_EVENTS.diagramPictureRemoved, { picture });
}

/** A step's picture exported, by the file's kind: never its name. */
export function trackDiagramPictureExported(format: DiagramPictureExportFormat): void {
  track(ANALYTICS_EVENTS.diagramPictureExported, { format });
}

/** A step's picture captured from the crease pattern, and what became of it. */
export function trackDiagramPictureCaptured(
  picture: DiagramCaptureKind,
  outcome: DiagramCaptureOutcome,
  via: DiagramCaptureVia
): void {
  track(ANALYTICS_EVENTS.diagramPictureCaptured, { picture, outcome, via });
}

/**
 * A step's fresh flat pose, offered the step before it to carry from: whether
 * it was carried, or why not, and how much of the paper the pose it found
 * keeps where it was (`implementation-plans/diagram-pose-carry.md`).
 */
export function trackDiagramPoseCarried(
  via: DiagramPoseCarryVia,
  result: DiagramPoseCarryResult,
  kept?: number
): void {
  const bucket: DiagramPoseCarryKept | undefined =
    kept === undefined
      ? undefined
      : kept < 0.5
        ? '<50%'
        : kept < 0.9
          ? '<90%'
          : kept < 0.995
            ? '<100%'
            : '100%';
  track(ANALYTICS_EVENTS.diagramPoseCarried, { via, result, ...(bucket ? { kept: bucket } : {}) });
}

/**
 * Copy view from's Apply gave a step another step's view
 * (`implementation-plans/diagram-copy-step-view.md`): from which entry, how
 * the step shows its paper, `across_turn` only when a turn or rotate symbol
 * lay between the two steps, `spread_changed` only when the Apply gave the
 * step another layer spread than its own with the view
 * (`implementation-plans/diagram-copy-view-spread.md`), and `light_changed`
 * only when it gave a 3D step another light than its own
 * (`implementation-plans/diagram-step-light.md`, D9). For an Apply on the
 * steps selected outside Pose, one or several
 * (`implementation-plans/diagram-batch-copy-view.md`), `count`, bucketed, is
 * how many took the view, and each of the three is said when it holds for any
 * of them. Never the view, the spread or the light itself, nor which steps.
 */
export function trackDiagramViewCopied({
  from,
  render,
  acrossTurn,
  spreadChanged,
  lightChanged = false,
  count,
}: {
  from: DiagramViewCopiedFrom;
  render: DiagramViewCopiedRender;
  acrossTurn: boolean;
  spreadChanged: boolean;
  lightChanged?: boolean;
  count?: number;
}): void {
  track(ANALYTICS_EVENTS.diagramViewCopied, {
    from,
    render,
    ...(acrossTurn ? { across_turn: true } : {}),
    ...(spreadChanged ? { spread_changed: true } : {}),
    ...(lightChanged ? { light_changed: true } : {}),
    ...(count !== undefined
      ? { count_bucket: bucketCount(count, DIAGRAM_STEP_BATCH_BUCKETS) }
      : {}),
  });
}

/** The way a step shows its pattern, chosen (D19), and from where. */
export function trackDiagramStepShownAs(showAs: DiagramShowAsName, via: DiagramShowAsVia): void {
  track(ANALYTICS_EVENTS.diagramStepShownAs, { show_as: showAs, via });
}

/** A step's source opened in its own workspace. */
export function trackDiagramSourceOpened(workspace: DiagramSourceWorkspace): void {
  track(ANALYTICS_EVENTS.diagramSourceOpened, { workspace });
}

/** The References browser opened (D20), and where what it adds would go. */
export function trackDiagramReferencesBrowserOpened(into: DiagramPulledInto): void {
  track(ANALYTICS_EVENTS.diagramReferencesBrowserOpened, { into });
}

/** A row chosen in the Diagram's Import menu, and where the menu was. */
export function trackDiagramImportWayChosen(
  way: DiagramImportWayName,
  from: DiagramImportMenuFrom
): void {
  track(ANALYTICS_EVENTS.diagramImportWayChosen, { way, from });
}

/** Cards pulled from the References browser into the diagram (D20): from which list, where to, how many (bucketed). */
export function trackDiagramStepsPulledFromReferences(
  mode: DiagramPulledMode,
  into: DiagramPulledInto,
  count: number,
  shown: {
    letters: PaperExportMarkShown;
    reference_lines: PaperExportMarkShown;
    marks: DiagramPulledMarks;
  }
): void {
  track(ANALYTICS_EVENTS.diagramStepsPulledFromReferences, {
    mode,
    into,
    count_bucket: bucketCount(count, COUNT_BUCKETS),
    ...shown,
  });
}

/**
 * A mark a References card brought edited for the first time, or taken
 * away (17d): its kind — a pulled letter is a `label` — and which. Fired by
 * the edit, so after an undo a fresh edit counts again: a rough count of
 * whether people edit what they pull. Never the mark.
 */
export function trackDiagramImportedMarkEdited(
  mark: DiagramAnnotationTool,
  edit: DiagramImportedMarkEdit
): void {
  track(ANALYTICS_EVENTS.diagramImportedMarkEdited, { mark, edit });
}

/**
 * An old References step's card's marks made annotations by Make Marks
 * Editable (17e): where it was pressed, and how many of its card's marks the
 * step holds now — on an enlarged step, those its frame holds — bucketed.
 * Never a mark.
 */
export function trackDiagramReferencesMarksLifted(via: DiagramMarksLiftedVia, count: number): void {
  track(ANALYTICS_EVENTS.diagramReferencesMarksLifted, {
    via,
    count_bucket: bucketCount(count, COUNT_BUCKETS),
  });
}

/** The Diagram's view switched, by the tabs or a verb that shows the pages. */
export function trackDiagramViewSwitched(view: DiagramView): void {
  track(ANALYTICS_EVENTS.diagramViewSwitched, { view });
}

/**
 * A verb done to several selected steps at once (`diagram-batch-step-actions.md`):
 * which, how many steps and turns it took (bucketed), and where it was
 * pressed. Never which steps.
 */
export function trackDiagramStepsActedOn(
  action: DiagramStepsAction,
  count: number,
  via: DiagramStepsActionVia
): void {
  track(ANALYTICS_EVENTS.diagramStepsActedOn, {
    action,
    count_bucket: bucketCount(count, DIAGRAM_STEP_BATCH_BUCKETS),
    via,
  });
}

/**
 * Steps and turns moved in the order: how, how many (bucketed), and whether
 * a split selection was gathered into one block. Never where to.
 */
export function trackDiagramStepsReordered(
  method: DiagramStepsReorderMethod,
  count: number,
  gathered: boolean
): void {
  track(ANALYTICS_EVENTS.diagramStepsReordered, {
    method,
    count_bucket: bucketCount(count, DIAGRAM_STEP_BATCH_BUCKETS),
    gathered,
  });
}

/** The empty Diagram's example pressed, and what became of it. Never which file. */
export function trackDiagramExampleOpened(outcome: DiagramExampleOutcome): void {
  track(ANALYTICS_EVENTS.diagramExampleOpened, { outcome });
}

/** The Diagram workspace or marketing page’s video walkthrough followed. */
export function trackDiagramTutorialOpened(): void {
  track(ANALYTICS_EVENTS.diagramTutorialOpened);
}

/**
 * A page setting changed. Which one, never its value — except the style,
 * named as a built-in, the export style or `custom`, never a preset's name;
 * where the title block's model or pattern now comes from, never which step,
 * and the format of a crease-pattern file uploaded for it, never its name;
 * and for the title block's text and sizes, what a reader of the page would
 * see change, never the text or the size: whether its subtitle or note
 * prints, how its credits changed and how many it has, bucketed, whether
 * a size is the default, and whether the band follows the paper's colour —
 * never the colour; where the step numbers now go, by rule, never a
 * position; and the paper size chosen, by name or `custom`, never its sides.
 */
export function trackDiagramPageSetupChanged(
  setting: DiagramPageSetting,
  detail: {
    style?: DiagramStyleChoiceName;
    titleBlockChoice?: DiagramTitleBlockChoice;
    titleBlockPatternFormat?: DiagramTitleBlockPatternFormat;
    titleBlockCreditChange?: DiagramTitleBlockCreditChange;
    /** How many credits the block holds after the change, sent bucketed. */
    titleBlockCredits?: number;
    titleBlockSubtitle?: DiagramTitleBlockTextShown;
    titleBlockNote?: DiagramTitleBlockTextShown;
    titleBlockSize?: DiagramTitleBlockSize;
    titleBlockBand?: DiagramTitleBlockBand;
    stepNumbers?: DiagramStepNumbersChoice;
    paperSize?: DiagramPaperSizeChoice;
  } = {}
): void {
  track(ANALYTICS_EVENTS.diagramPageSetupChanged, {
    setting,
    ...(detail.style ? { style: detail.style } : {}),
    ...(detail.titleBlockChoice ? { title_block_choice: detail.titleBlockChoice } : {}),
    ...(detail.titleBlockPatternFormat
      ? { title_block_pattern_format: detail.titleBlockPatternFormat }
      : {}),
    ...(detail.titleBlockCreditChange
      ? { title_block_credit_change: detail.titleBlockCreditChange }
      : {}),
    ...(detail.titleBlockCredits !== undefined
      ? {
          title_block_credit_bucket: bucketCount(
            detail.titleBlockCredits,
            DIAGRAM_TITLE_BLOCK_CREDIT_BUCKETS
          ),
        }
      : {}),
    ...(detail.titleBlockSubtitle ? { title_block_subtitle: detail.titleBlockSubtitle } : {}),
    ...(detail.titleBlockNote ? { title_block_note: detail.titleBlockNote } : {}),
    ...(detail.titleBlockSize ? { title_block_size: detail.titleBlockSize } : {}),
    ...(detail.titleBlockBand ? { title_block_band: detail.titleBlockBand } : {}),
    ...(detail.stepNumbers ? { step_numbers: detail.stepNumbers } : {}),
    ...(detail.paperSize ? { paper_size: detail.paperSize } : {}),
  });
}

/** How a diagram's steps went out as files, for `diagram exported`. */
export interface DiagramStepFilesExported {
  fileType: 'svg' | 'png';
  /** A PNG's density; none for an SVG. */
  dpi: number | null;
  /** How each file prints its step's number, whether the export chose so or its files follow the pages. */
  number: DiagramStepNumbersChoice;
  text: boolean;
  sameSize: boolean;
  /** How large the model is drawn: by the pages' rule, filling each file, or at one scale. */
  modelSize: 'diagram' | 'fill' | 'one';
  transparent: boolean;
}

/**
 * The diagram written out: a PDF for home or a print shop, the pages as one
 * SVG (no options: `how` is null), or a ZIP of its steps' files and how they
 * were made. `files` is the PDF's or the SVG's pages or the ZIP's files,
 * `steps` the diagram's steps, `empty` those with no picture, `enlarged`
 * those enlarged (Revision 2), `placed` those placed by hand and
 * `outsideMargin` those placed with a part past the margin — the one
 * placement notice the export lists, sent as `clash_bucket` — all bucketed.
 * `content` is what else the diagram holds: whether any of its text is in the
 * Arabic script and, for the PDF and the SVG, whether the first page carried
 * the title block, which step files have none of.
 * Enums and buckets only: never the title, a step or a size.
 */
export function trackDiagramExported(
  format: DiagramExportFormat,
  how: { preset: DiagramPdfPreset } | DiagramStepFilesExported | null,
  counts: {
    files: number;
    steps: number;
    empty: number;
    enlarged: number;
    placed?: number;
    outsideMargin?: number;
  },
  content: { arabicText: boolean; titleBlock?: boolean }
): void {
  const shown = (value: boolean) => (value ? 'shown' : 'hidden');
  track(ANALYTICS_EVENTS.diagramExported, {
    format,
    arabic_text: content.arabicText ? 'yes' : 'no',
    ...(content.titleBlock === undefined ? {} : { title_block: shown(content.titleBlock) }),
    ...(how === null
      ? {}
      : 'preset' in how
        ? { preset: how.preset }
        : {
            file_type: how.fileType,
            resolution: how.dpi === null ? 'none' : String(how.dpi),
            number: how.number,
            text: shown(how.text),
            canvas: how.sameSize ? 'same' : 'cropped',
            model_size: how.modelSize,
            background: how.transparent ? 'transparent' : 'white',
          }),
    file_count_bucket: bucketCount(counts.files, DIAGRAM_PAGE_COUNT_BUCKETS),
    step_count_bucket: bucketCount(counts.steps, COUNT_BUCKETS),
    empty_step_bucket: bucketCount(counts.empty, DIAGRAM_EMPTY_STEP_BUCKETS),
    // The same ladder: none, one, a few, many.
    enlarged_step_bucket: bucketCount(counts.enlarged, DIAGRAM_EMPTY_STEP_BUCKETS),
    placed_step_bucket: bucketCount(counts.placed ?? 0, DIAGRAM_EMPTY_STEP_BUCKETS),
    // Steps placed past the margin since 2026-10-12; before, steps with any placement clash.
    clash_bucket: bucketCount(counts.outsideMargin ?? 0, DIAGRAM_EMPTY_STEP_BUCKETS),
  });
}

/**
 * What a placement set: a part moved, its picture's size, or its caption's
 * measure — by a width grip or the Step pane (`text_width`), or by the
 * caption's bottom grip, which asks for a number of lines (`text_lines`).
 */
export type DiagramPlacedPart =
  'frame' | 'number' | 'picture' | 'text' | 'size' | 'text_width' | 'text_lines';
/** What a placement reset took back: a part, its picture's size, its caption's measure, or the whole step's placement. */
export type DiagramResetPart =
  'frame' | 'number' | 'picture' | 'text' | 'size' | 'text_width' | 'step';

/** Placement events contain choices and buckets only, never coordinates or sizes. */
export function trackDiagramStepPlaced(
  part: DiagramPlacedPart,
  via: 'drag' | 'keys' | 'pane',
  layout: 'grid' | 'flow'
): void {
  track(ANALYTICS_EVENTS.diagramStepPlaced, { part, via, layout });
}
export function trackDiagramPlacementReset(
  part: DiagramResetPart,
  scope: 'step' | 'page' | 'diagram',
  via: 'pane' | 'menu' | 'drag_home' | 'keys'
): void {
  track(ANALYTICS_EVENTS.diagramPlacementReset, { part, scope, via });
}
export function trackDiagramPlacementsReflowed(count: number): void {
  track(ANALYTICS_EVENTS.diagramPlacementsReflowed, {
    count_bucket: bucketCount(count, COUNT_BUCKETS),
  });
}

/** Re-pack Page or Re-pack All Pages, when it let an arrangement go: which, and where it was pressed. Never a page. */
export function trackDiagramPagesRepacked(scope: DiagramRepackScope, via: DiagramRepackVia): void {
  track(ANALYTICS_EVENTS.diagramPagesRepacked, { scope, via });
}
