import type { CpCheckSuppressionRule } from '../cp-workspace/diagnostics/checkSuppression';
import type { UserCamera } from '../cp-workspace/renderer/camera';
import type {
  OristudioCpCommandPayload,
  OristudioCpCommandPreview,
  OristudioCpCommandResult,
  OristudioCpGridMetadata,
  OristudioCpLineSegment,
} from '../engine/oristudioCpTypes';
import type { CpSelectionTransform } from '../lib/creasePatternClipboard';
import type {
  OristudioCpViewportOptionKey,
  OristudioCpViewportOptions,
} from '../lib/creasePatternViewport';
import type { OristudioCpOperationId } from '../lib/oristudioCpCommands';
import type { CpPattern } from './cpUndo';

/**
 * What an editor has open and how it shows it. A field is the same object until
 * it changes, so a part that takes one redraws only for that one.
 */
export interface CpEditorState {
  /** Null with nothing open. */
  readonly document: CpPattern['document'] | null;
  readonly selection: CpPattern['selection'];
  readonly viewOptions: OristudioCpViewportOptions;
  /** What the background foldability check last found. A check run by hand answers in `document`. */
  readonly checkResult: OristudioCpCommandResult | null;
  /** Which findings are hidden, and where. */
  readonly suppressionRules: readonly CpCheckSuppressionRule[];
  /** The id of the finding being looked at. */
  readonly activeFinding: string | null;
  /** The view the pattern was opened with, then wherever it last settled. Null fits the pattern. */
  readonly camera: UserCamera | null;
  /** Changes each time a pattern is opened, together with its `camera`. */
  readonly loadId: number;
  /** Why the last change failed. */
  readonly error: string | null;
}

/** What changes an editor. Each promise says whether it worked; `error` says why not. */
export interface CpEditorVerbs {
  readonly runCommand: (
    operationId: OristudioCpOperationId,
    payload?: OristudioCpCommandPayload
  ) => Promise<boolean>;
  readonly setGridSize: (gridSize: number) => Promise<boolean>;
  /** `label` names the undo step. */
  readonly changeGrid: (
    patch: Partial<OristudioCpGridMetadata>,
    label?: string
  ) => Promise<boolean>;
  /** What a command would do, which changes nothing. Null when there is no answer to show. */
  readonly previewCommand: (
    operationId: OristudioCpOperationId,
    payload?: OristudioCpCommandPayload
  ) => Promise<OristudioCpCommandPreview | null>;
  /** A click on a crease: it alone, or with `additive` put in or taken out of what is selected. */
  readonly toggleLine: (id: number, additive?: boolean) => void;
  readonly togglePoint: (id: number, additive?: boolean) => void;
  readonly toggleCircle: (id: number, additive?: boolean) => void;
  /** Take a crease out. One that is not selected stays so. */
  readonly unselectLine: (id: number) => void;
  readonly setSelection: (selection: CpEditorState['selection']) => void;
  readonly clearSelection: () => void;
  /** Move or scale what is selected. */
  readonly transformSelection: (transform: CpSelectionTransform) => Promise<boolean>;
  /** Add creases, which are then what is selected. `label` names the undo step. */
  readonly insertLines: (segments: OristudioCpLineSegment[], label?: string) => Promise<boolean>;
  readonly setViewOption: <K extends OristudioCpViewportOptionKey>(
    key: K,
    value: OristudioCpViewportOptions[K]
  ) => void;
  /** Look at a finding: it is marked, and the view moves to it unless it is hidden. */
  readonly setActiveFinding: (id: string | null) => void;
  /** Record where the view has settled. It moves nothing. */
  readonly setCamera: (camera: UserCamera | null) => void;
}

/**
 * Whoever owns a crease pattern, as the tools see it. The controller and each of
 * its verbs are the same objects for as long as it lives, so a callback made
 * with one is never rebuilt for it.
 */
export interface CpEditorController extends CpEditorVerbs {
  /** The same object until something changes. */
  readonly getState: () => CpEditorState;
  /** Answers with what stops it. */
  readonly subscribe: (listener: () => void) => () => void;
}
