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

/**
 * Take the fields one by one: this object is a new one at every render. Of the
 * verbs, only `take` and `dropLast` ever change.
 */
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
  /**
   * Forget the last reading. False when there is none, and while anything is
   * selected: the key then deletes that.
   */
  readonly dropLast: () => boolean;
}

export function useCpMeasureSession(tool: CpToolLifecycle): CpMeasureSession {
  const { t } = useTranslation();
  const open = useCpEditor((state) => state.document);
  const selectionSize = useCpEditor((state) => cpSelectionSize(state.selection));
  const { previewCommand } = useCpEditorController();
  const { toolState, activeCommand, gridWidth, buildPayload, showProgress } = tool;
  const pattern = open?.document ?? null;
  const loadSerial = open?.loadSerial ?? null;

  // Readings taken in this measure session, oldest first, so several can be compared
  // side by side. They live for the tool session only — Escape (which deactivates the
  // tool) clears them; nothing is persisted.
  const [measurements, setMeasurements] = useState<readonly CpMeasurement[]>([]);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  // Points placed so far in the current measure pick, for the step prompt. A
  // sequence tool's points live on the canvas, so this mirrors its pick progress.
  const [picked, setPicked] = useState(0);
  // The pick in progress — placed points plus the cursor — so the on-canvas figure
  // and its value track the mouse before anything is committed.
  const [livePoints, setLivePoints] = useState<readonly Point[]>([]);
  const [liveValue, setLiveValue] = useState<number | null>(null);
  // What the live point snapped onto, so a measurement never silently reads between
  // two points that only look like vertices.
  const [snapKind, setSnapKind] = useState<CpSnapTarget['kind'] | null>(null);
  // Display units are a persisted user preference, not a document property: a
  // designer reads in the units they think in, whatever the file was authored in.
  const [preferences, setPreferences] = useState(readCpMeasurePreferences);
  const setUnit = useCallback((unit: CpMeasureUnit) => {
    setPreferences((current) => {
      const next = { ...current, unit };
      writeCpMeasurePreferences(next);
      return next;
    });
  }, []);
  const setAngleUnit = useCallback((angleUnit: CpAngleUnit) => {
    setPreferences((current) => {
      const next = { ...current, angleUnit };
      writeCpMeasurePreferences(next);
      return next;
    });
  }, []);
  const setPaperEdgeMm = useCallback((paperEdgeMm: number) => {
    setPreferences((current) => {
      const next = { ...current, paperEdgeMm };
      writeCpMeasurePreferences(next);
      return next;
    });
  }, []);

  // Which measure tool is active decides what is being measured — there is no
  // kind parameter: Measure Length and Measure Angle are separate tools.
  const kind = cpMeasureKindForOperation(activeCommand?.operationId);
  /** The kind while the tool is in hand, not only named. */
  const measuring = toolState.phase === 'active' ? kind : null;

  // What one model unit is worth for this document: the Oriedita paper frame's
  // width is the "paper edge = 1" reference, and the grid width comes from the
  // document's own grid so "grid squares" tracks a grid change.
  const scale = useMemo<CpMeasureScale>(
    () => ({
      paperEdge: ORIEDITA_PAPER_BOUNDS.spanX,
      gridWidth: gridWidth ?? ORIEDITA_PAPER_BOUNDS.spanX,
      paperEdgeMm: preferences.paperEdgeMm,
    }),
    [gridWidth, preferences.paperEdgeMm]
  );

  const showPoints = useCallback((points: readonly Point[]) => {
    setLivePoints([...points]);
    if (points.length === 0) setLiveValue(null);
  }, []);

  const take = useCallback<CpMeasureSession['take']>(
    (command, points, pickedLineIds) => {
      // Measure tools are non-mutating: never execute (the kernel has no execute arm
      // by design). Ask the kernel for the exact length/angle at the committed points
      // and show it; then just finalize the tool state.
      const commitKind = cpMeasureKindForOperation(command.operationId);
      if (!commitKind) return;
      // A one-click crease pick commits the crease id; its endpoints are the two
      // points the kernel measures between.
      const pickedCrease =
        points.length === 0 && pickedLineIds.length > 0
          ? pattern?.crease_pattern.line_segments[pickedLineIds[0] - 1]
          : undefined;
      const measurePoints = pickedCrease ? [pickedCrease.a, pickedCrease.b] : [...points];
      if (measurePoints.length === 0) return;
      void previewCommand(
        command.operationId,
        buildPayload(command, { points: measurePoints })
      ).then((preview) => {
        const value = preview?.measurement;
        if (value != null) {
          setMeasurements((current) => [
            ...current,
            { kind: commitKind, value, points: measurePoints },
          ]);
        }
      });
      setPicked(0);
      setLivePoints([]);
      setLiveValue(null);
      showProgress(command.operationId, 0);
    },
    [buildPayload, pattern?.crease_pattern.line_segments, previewCommand, showProgress]
  );

  const dropLast = useCallback((): boolean => {
    if (!pattern || selectionSize > 0) return false;
    if (measurements.length === 0) return false;
    if (!isCpMeasurementOperation(toolState.activeOperationId)) return false;
    setMeasurements((current) => current.slice(0, -1));
    setHoveredIndex(null);
    return true;
  }, [pattern, selectionSize, measurements.length, toolState.activeOperationId]);

  // Not by the handle, which the kernel gives again to the next file.
  useEffect(() => {
    setMeasurements([]);
    setHoveredIndex(null);
    setPicked(0);
  }, [loadSerial]);

  // V1 measurement lifetime: a reading lives only while the measure tool is active.
  // Escape deactivates the tool (cancelOristudioCpToolState → idle) and switching
  // tools changes the operation, so both paths land here and clear it.
  useEffect(() => {
    if (toolState.phase !== 'active' || !isCpMeasurementOperation(toolState.activeOperationId)) {
      setMeasurements([]);
      setHoveredIndex(null);
      setPicked(0);
      setLivePoints([]);
      setLiveValue(null);
    }
  }, [toolState.activeOperationId, toolState.phase]);

  return {
    kind,
    // Measure's prompt follows its kind, not the command's static 2-step list: an
    // angle collects three points, and the middle one is the vertex.
    prompt: measuring
      ? `${t('panels:creasePattern.measure', 'Measure')}: ${measureStepPrompt(t, measuring, picked)}`
      : null,
    layer: measuring
      ? {
          measurements,
          hoveredIndex,
          liveKind: measuring,
          livePoints,
          liveValue,
          liveSnapLabel:
            picked > 0 && picked < cpMeasurePointCount(measuring)
              ? measureSnapLabel(t, snapKind)
              : null,
          unit: preferences.unit,
          angleUnit: preferences.angleUnit,
          scale,
        }
      : null,
    window: {
      measurements,
      onHoverMeasurement: setHoveredIndex,
      measureUnit: preferences.unit,
      measureAngleUnit: preferences.angleUnit,
      measureScale: scale,
      onMeasureUnitChange: setUnit,
      onMeasureAngleUnitChange: setAngleUnit,
      onMeasurePaperEdgeMmChange: setPaperEdgeMm,
    },
    showPicked: setPicked,
    showPoints,
    showValue: setLiveValue,
    showSnap: setSnapKind,
    take,
    dropLast,
  };
}
