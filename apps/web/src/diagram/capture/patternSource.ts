/**
 * The crease pattern a step's picture is made from, as the Diagram reads it:
 * its lines and sheets, what is held and ordered beside them, and the kernel
 * that folds them. The Diagram asks one of these for all of it, so nothing
 * that captures or poses a step has to know whose pattern it is.
 *
 * Types only: `store/workspaceStore/diagramPatternSources.ts` makes Edit's pattern and a step's own.
 */
import type { HeldSpotEntry } from '../../cp-workspace/held/heldSpots';
import type { CpSheetRegion } from '../../cp-workspace/sheets/cpSheetRegions';
import type { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import type { FoldDocument } from '../../engine/types';
import type { OristudioCpViewportOptions } from '../../lib/creasePatternViewport';
import type { FoldRunControls, FoldRunOptions } from '../../store/workspaceStore/foldRuns';
import type { OristudioCpFoldRunKind } from '../../store/workspaceStore/types';
import type {
  CaptureGivenOrder,
  CpCaptureRuntime,
  SheetPaper,
  SimulateFlat,
  SimulatePaper,
  SimulateShape,
} from './captureFolded';
import type { CaptureSessionDeps } from './captureSession';

/** What a step's Layer order look takes from the pattern's view: the crease pattern pane's pen. */
export type StepLayerOrderView = Pick<
  OristudioCpViewportOptions,
  'lineStyle' | 'lineWidth' | 'foldAngleDisplay'
>;

/**
 * Kernel work done as one fold run: its calls, bound to the run; the run's
 * Stop, for what the work runs outside the kernel; its controls, which say
 * when a Stop can reach it (`foldRuns.ts`); and the id a Stop names it by.
 */
export type PatternFold<T> = (
  runtime: CpCaptureRuntime,
  stop: AbortSignal,
  controls: FoldRunControls,
  runId: number
) => Promise<T>;

/** A pattern as it was when it was asked for; ask again for it as it is now. */
export interface DiagramPattern {
  /** The step's asset, or null for Edit's pattern. */
  readonly id: string | null;
  /** The same object while the pattern is the same: Pose compares it. */
  readonly document: OristudioCpDocumentSnapshot;
  /** The sheet index, built once for these creases; null when it could not be. */
  sheets(): Promise<CpSheetIndex | null>;
  /** The index if it is ready: status and previews never wait. */
  sheetsNow(): CpSheetIndex | null;
  /** Every sheet's picked spot, read when asked. None for a step's own pattern. */
  heldSpots(): readonly HeldSpotEntry[];
  /** The layer orders given with its creases, read when asked. None for a step's own pattern. */
  givenOrder(): CaptureGivenOrder | undefined;
  readonly sheetPaper: SheetPaper;
  readonly simulateFlat: SimulateFlat;
  readonly simulateShape: SimulateShape;
  readonly simulatePaper: SimulatePaper;
  /** The model the simulator folds for a sheet; null when it has none. */
  simulationFold(sheet: CpSheetRegion): Promise<FoldDocument | null>;
  /** The kernel's calls outside a fold run. */
  runtime(): CpCaptureRuntime;
  /** A fold the user can see and stop. Gives up when this pattern's engine is lost. */
  runFold<T>(
    kind: OristudioCpFoldRunKind,
    work: PatternFold<T>,
    options?: FoldRunOptions
  ): Promise<T>;
  /** Gives up when this pattern's engine is lost. */
  whileAlive<T>(work: Promise<T>): Promise<T>;
  /** Who counts the figures folded from it. */
  readonly handles: Pick<CaptureSessionDeps, 'retain' | 'release' | 'epoch'>;
  /** The Layer order dialog's pens: Edit's view options, or the defaults for a step's own. */
  layerOrderViewport(): StepLayerOrderView;
  close(): Promise<void>;
}
