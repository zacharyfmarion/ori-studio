/**
 * What the measure tools read: the readings taken since one was picked up, the
 * one being taken, and the units they are shown in. The kernel measures; nothing
 * is kept once the tool is put down but the units.
 */
import { useCallback, useEffect, useMemo, useState, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { useCpEditor, useCpEditorController } from '../../cp-editor/CpEditorContext';
import {
  cpSelectionSize,
  ORIEDITA_PAPER_BOUNDS,
  type CpSnapTarget,
} from '../../lib/creasePatternViewport';
import type { Point } from '../../lib/geometry';
import type { OristudioCpCommandDefinition } from '../../lib/oristudioCpCommands';
import type { CpMeasureLayer } from '../CpMeasureLayer';
import {
  cpMeasureKindForOperation,
  cpMeasurePointCount,
  isCpMeasurementOperation,
  type CpAngleUnit,
  type CpMeasureKind,
  type CpMeasurement,
  type CpMeasureScale,
  type CpMeasureUnit,
} from '../measure';
import { readCpMeasurePreferences, writeCpMeasurePreferences } from '../measurePreferences';
import { measureSnapLabel, measureStepPrompt } from '../measurePrompts';
import type { CpToolLifecycle } from './useCpToolLifecycle';

/** None of its verbs ever changes but `take` and `dropLast`. Take them one by one. */
export interface CpMeasureSession {
  /** What the tool in hand measures. Null when it is no measure tool. */
  readonly kind: CpMeasureKind | null;
  /** What to pick next, or null while nothing is being measured. */
  readonly prompt: string | null;
  /** The figures drawn over the pattern, or null while nothing is being measured. */
  readonly layer: ComponentProps<typeof CpMeasureLayer> | null;
  /** What the tool's window lists, by that window's own names. */
  readonly window: {
    readonly measurements: readonly CpMeasurement[];
    readonly onHoverMeasurement: (index: number | null) => void;
    readonly measureUnit: CpMeasureUnit;
    readonly measureAngleUnit: CpAngleUnit;
    readonly measureScale: CpMeasureScale;
    readonly onMeasureUnitChange: (unit: CpMeasureUnit) => void;
    readonly onMeasureAngleUnitChange: (unit: CpAngleUnit) => void;
    readonly onMeasurePaperEdgeMmChange: (paperEdgeMm: number) => void;
  };

  /** How many points the canvas holds for the reading being taken. */
  readonly showPicked: (picked: number) => void;
  /** Those points and the pointer. */
  readonly showPoints: (points: readonly Point[]) => void;
  /** What the kernel reads between them, once it has them all. */
  readonly showValue: (value: number | null) => void;
  /** What the pointer is snapped to. */
  readonly showSnap: (kind: CpSnapTarget['kind'] | null) => void;
  /** Read between the points committed, or along the crease picked, and start the next. */
  readonly take: (
    command: OristudioCpCommandDefinition,
    points: readonly Point[],
    pickedLineIds: readonly number[]
  ) => void;
  /** Forget the last reading. False when there is none to forget, or creases are selected. */
  readonly dropLast: () => boolean;
}

export function useCpMeasureSession(tool: CpToolLifecycle): CpMeasureSession {
  const { t } = useTranslation();
  const open = useCpEditor((state) => state.document);
  const oristudioCpSelection = useCpEditor((state) => state.selection);
  const { previewCommand: previewOristudioCpCommand } = useCpEditorController();
  const {
    toolState: cpToolState,
    activeCommand: activeCpCommand,
    gridWidth: editableCpGridWidth,
    buildPayload: buildCpCommandPayload,
    showProgress,
  } = tool;
  const editableCp = open?.document ?? null;
  const editableCpHandle = open?.handle ?? null;
  const editableCpBounds = ORIEDITA_PAPER_BOUNDS;
  const editableSelectionSize = cpSelectionSize(oristudioCpSelection);

  // Readings taken in this measure session, oldest first, so several can be compared
  // side by side. They live for the tool session only — Escape (which deactivates the
  // tool) clears them; nothing is persisted.
  const [cpMeasurements, setCpMeasurements] = useState<readonly CpMeasurement[]>([]);
  const [cpHoveredMeasureIndex, setCpHoveredMeasureIndex] = useState<number | null>(null);
  // Points placed so far in the current measure pick, for the step prompt. A
  // sequence tool's points live on the canvas, so this mirrors its pick progress.
  const [cpMeasurePicked, setCpMeasurePicked] = useState(0);
  // The pick in progress — placed points plus the cursor — so the on-canvas figure
  // and its value track the mouse before anything is committed.
  const [cpMeasureLivePoints, setCpMeasureLivePoints] = useState<readonly Point[]>([]);
  const [cpMeasureLiveValue, setCpMeasureLiveValue] = useState<number | null>(null);
  // What the live point snapped onto, so a measurement never silently reads between
  // two points that only look like vertices.
  const [cpMeasureSnapKind, setCpMeasureSnapKind] = useState<CpSnapTarget['kind'] | null>(null);
  // Display units are a persisted user preference, not a document property: a
  // designer reads in the units they think in, whatever the file was authored in.
  const [cpMeasurePreferences, setCpMeasurePreferences] = useState(readCpMeasurePreferences);
  const setCpMeasureUnit = useCallback((unit: CpMeasureUnit) => {
    setCpMeasurePreferences((current) => {
      const next = { ...current, unit };
      writeCpMeasurePreferences(next);
      return next;
    });
  }, []);
  const setCpMeasureAngleUnit = useCallback((angleUnit: CpAngleUnit) => {
    setCpMeasurePreferences((current) => {
      const next = { ...current, angleUnit };
      writeCpMeasurePreferences(next);
      return next;
    });
  }, []);
  const setCpMeasurePaperEdgeMm = useCallback((paperEdgeMm: number) => {
    setCpMeasurePreferences((current) => {
      const next = { ...current, paperEdgeMm };
      writeCpMeasurePreferences(next);
      return next;
    });
  }, []);

  // Which measure tool is active decides what is being measured — there is no
  // kind parameter: Measure Length and Measure Angle are separate tools.
  const cpMeasureKind = cpMeasureKindForOperation(activeCpCommand?.operationId);

  // What one model unit is worth for this document: the Oriedita paper frame's
  // width is the "paper edge = 1" reference, and the grid width comes from the
  // document's own grid so "grid squares" tracks a grid change.
  const cpMeasureScale = useMemo<CpMeasureScale>(
    () => ({
      paperEdge: editableCpBounds.spanX,
      gridWidth: editableCpGridWidth ?? editableCpBounds.spanX,
      paperEdgeMm: cpMeasurePreferences.paperEdgeMm,
    }),
    [editableCpBounds.spanX, editableCpGridWidth, cpMeasurePreferences.paperEdgeMm]
  );

  const showPoints = useCallback((points: readonly Point[]) => {
    setCpMeasureLivePoints([...points]);
    if (points.length === 0) setCpMeasureLiveValue(null);
  }, []);

  const take = useCallback<CpMeasureSession['take']>(
    (command, points, pickedLineIds) => {
      // Measure tools are non-mutating: never execute (the kernel has no execute arm
      // by design). Ask the kernel for the exact length/angle at the committed points
      // and show it; then just finalize the tool state. The active *command* is always
      // the one Measure tool; which kernel operation computes the value follows the
      // chosen kind.
      const commitMeasureKind = cpMeasureKindForOperation(command.operationId);
      if (commitMeasureKind) {
        const kind = commitMeasureKind;
        // A one-click crease pick commits the crease id; its endpoints are the two
        // points the kernel measures between.
        const pickedCrease =
          points.length === 0 && pickedLineIds.length > 0
            ? editableCp?.crease_pattern.line_segments[pickedLineIds[0] - 1]
            : undefined;
        const measurePoints = pickedCrease ? [pickedCrease.a, pickedCrease.b] : [...points];
        if (measurePoints.length === 0) return;
        void previewOristudioCpCommand(
          command.operationId,
          buildCpCommandPayload(command, { points: measurePoints })
        ).then((preview) => {
          const value = preview?.measurement;
          if (value != null) {
            setCpMeasurements((current) => [...current, { kind, value, points: measurePoints }]);
          }
        });
        setCpMeasurePicked(0);
        setCpMeasureLivePoints([]);
        setCpMeasureLiveValue(null);
        showProgress(command.operationId, 0);
      }
    },
    [
      buildCpCommandPayload,
      editableCp?.crease_pattern.line_segments,
      previewOristudioCpCommand,
      showProgress,
    ]
  );

  /**
   * Drop the most recent measurement, while the measure tool is active and
   * nothing is selected. With a selection, Delete belongs to the crease delete —
   * quietly stealing it would risk the geometry instead of a readout.
   */
  const dropLastMeasurement = useCallback((): boolean => {
    if (!editableCp || editableSelectionSize > 0) return false;
    if (cpMeasurements.length === 0) return false;
    if (!isCpMeasurementOperation(cpToolState.activeOperationId)) return false;
    setCpMeasurements((current) => current.slice(0, -1));
    setCpHoveredMeasureIndex(null);
    return true;
  }, [editableCp, editableSelectionSize, cpMeasurements.length, cpToolState.activeOperationId]);

  useEffect(() => {
    setCpMeasurements([]);
    setCpMeasurePicked(0);
  }, [editableCpHandle]);

  // V1 measurement lifetime: a reading lives only while the measure tool is active.
  // Escape deactivates the tool (cancelOristudioCpToolState → idle) and switching
  // tools changes the operation, so both paths land here and clear it.
  useEffect(() => {
    if (
      cpToolState.phase !== 'active' ||
      !isCpMeasurementOperation(cpToolState.activeOperationId)
    ) {
      setCpMeasurements([]);
      setCpHoveredMeasureIndex(null);
      setCpMeasurePicked(0);
      setCpMeasureLivePoints([]);
      setCpMeasureLiveValue(null);
    }
  }, [cpToolState.activeOperationId, cpToolState.phase]);

  const measuring =
    isCpMeasurementOperation(activeCpCommand?.operationId) && cpToolState.phase === 'active';

  return {
    kind: cpMeasureKind,
    // Measure's prompt follows its kind, not the command's static 2-step list: an
    // angle collects three points, and the middle one is the vertex.
    prompt: measuring
      ? `${t('panels:creasePattern.measure', 'Measure')}: ${measureStepPrompt(
          t,
          cpMeasureKind ?? 'distance',
          cpMeasurePicked
        )}`
      : null,
    layer: measuring
      ? {
          measurements: cpMeasurements,
          hoveredIndex: cpHoveredMeasureIndex,
          liveKind: cpMeasureKind ?? 'distance',
          livePoints: cpMeasureLivePoints,
          liveValue: cpMeasureLiveValue,
          liveSnapLabel:
            cpMeasurePicked > 0 &&
            cpMeasurePicked < cpMeasurePointCount(cpMeasureKind ?? 'distance')
              ? measureSnapLabel(t, cpMeasureSnapKind)
              : null,
          unit: cpMeasurePreferences.unit,
          angleUnit: cpMeasurePreferences.angleUnit,
          scale: cpMeasureScale,
        }
      : null,
    window: {
      measurements: cpMeasurements,
      onHoverMeasurement: setCpHoveredMeasureIndex,
      measureUnit: cpMeasurePreferences.unit,
      measureAngleUnit: cpMeasurePreferences.angleUnit,
      measureScale: cpMeasureScale,
      onMeasureUnitChange: setCpMeasureUnit,
      onMeasureAngleUnitChange: setCpMeasureAngleUnit,
      onMeasurePaperEdgeMmChange: setCpMeasurePaperEdgeMm,
    },
    showPicked: setCpMeasurePicked,
    showPoints,
    showValue: setCpMeasureLiveValue,
    showSnap: setCpMeasureSnapKind,
    take,
    dropLast: dropLastMeasurement,
  };
}
