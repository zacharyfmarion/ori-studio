/**
 * The tool in hand: which one it is, what it draws with (its options, the line
 * type and the crease angle), what it has collected so far, and what its command
 * is sent. The pattern is that of the editor it is under.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCpEditor, useCpEditorController } from '../../cp-editor/CpEditorContext';
import type {
  OristudioCpCommandPayload,
  OristudioCpFoldDirectionHint,
  OristudioCpLineColor,
} from '../../engine/oristudioCpTypes';
import {
  cpKernelSnapCandidates,
  getOrieditaGridBasis,
  visibleOrieditaGridMetadata,
} from '../../lib/creasePatternViewport';
import {
  cpVariantHostAction,
  cpVariantModeForNamedAction,
  type CpToolSelection,
} from '../../lib/cpToolVariants';
import { creaseColorForFoldDirection } from '../../lib/foldAngle';
import type { Point } from '../../lib/geometry';
import {
  cpActionById,
  DEFAULT_ORISTUDIO_CP_ACTION_ID,
  type OristudioCpActionDefinition,
  type OristudioCpActionId,
} from '../../lib/oristudioCpActions';
import {
  cpCommandHoldsPinnedVertices,
  type OristudioCpCommandDefinition,
} from '../../lib/oristudioCpCommands';
import {
  IDLE_ORISTUDIO_CP_TOOL_STATE,
  transitionOristudioCpToolState,
} from '../../lib/oristudioCpToolState';
import { useSettingsStore } from '../../store/settingsStore';
import { DEFAULT_CREASE_ANGLE_DEGREES } from '../foldAngle/activeCreaseAngle';
import { useCpLineColorInversion } from '../lineColor/useCpLineColorInversion';
import { isCpMeasurementOperation } from '../measure';
import { cpKernelSnapRadiusModel } from '../snapRadius';
import { cpCommandPayloadDefaults } from '../tools/commandPayload';
import { cpCommandRunsWhenPicked, isWholeDocumentCpCommand } from '../tools/predicates';
import { useCpToolVariant } from '../tools/useCpToolVariant';
import { usePersistedCpToolOptions } from '../tools/usePersistedCpToolOptions';

/** Where the app keeps which tool was last picked, on whichever screen. */
export interface CpToolMemory {
  readonly last: () => OristudioCpActionId | null;
  readonly keep: (tool: OristudioCpActionId) => void;
}

export interface CpToolSurroundings {
  readonly memory: CpToolMemory;
  /** The tool the pattern asks to be opened with, for a user who has picked none. */
  readonly patternTool: CpToolSelection | null;
  /** Vertices a command must leave where they are. */
  readonly pinnedVertices: readonly Point[];
  /** Whether the pattern is the one being worked on, so that a held Control swaps mountain and valley. */
  readonly swapsLineColor: boolean;
}

export function useCpToolLifecycle({
  memory,
  patternTool,
  pinnedVertices,
  swapsLineColor,
}: CpToolSurroundings) {
  const oristudioCpDocument = useCpEditor((state) => state.document);
  const selectedLineIds = useCpEditor((state) => state.selection.lines);
  const oristudioCpViewport = useCpEditor((state) => state.viewOptions);
  const projectLoadId = useCpEditor((state) => state.loadId);
  const { runCommand } = useCpEditorController();
  const cpSnapRadius = useSettingsStore((state) => state.cpSnapRadius);
  const editableCp = oristudioCpDocument?.document ?? null;
  const editableCpHandle = oristudioCpDocument?.handle ?? null;

  const [cpToolState, setCpToolState] = useState(IDLE_ORISTUDIO_CP_TOOL_STATE);
  const [activeCpLineColor, setActiveCpLineColor] = useState<OristudioCpLineColor>('Red1');
  /**
   * The active crease angle — the `|ρ|` a newly drawn mountain or valley takes.
   *
   * Panel state beside the active line colour, because it is the same kind of
   * thing: selection-independent authoring state that the tools read. Not a
   * `cpToolOptions` entry, which would tie it to the tool-settings reset and
   * make it a property of whichever tool happens to be armed.
   */
  const [activeCpCreaseAngle, setActiveCpCreaseAngle] = useState(DEFAULT_CREASE_ANGLE_DEGREES);
  /**
   * Apply a typed crease angle: the magnitude always, and the line type when the
   * entry named a direction with an explicit sign.
   *
   * Both halves, because a signed angle is a statement about the whole crease —
   * `-45` is "a 45 degree mountain", and setting the magnitude while leaving the
   * line type on valley would produce the crease the user did not ask for and
   * badge it `+45` to prove it.
   *
   * Writes the *base* colour, not the effective one: the inversion the modifier
   * key applies is a transient read of what the user chose, and typing an angle
   * should not bake a held Control into the choice.
   */
  const applyCreaseAngleEntry = useCallback(
    (degrees: number, direction: OristudioCpFoldDirectionHint | null) => {
      setActiveCpCreaseAngle(degrees);
      if (direction) setActiveCpLineColor(creaseColorForFoldDirection(direction));
    },
    []
  );
  // Most of these are per-use and start at their defaults every session. The few
  // that are working preferences — the angle system, Fix Inaccurate's tolerance —
  // are opted into persistence by name; see `lib/cpToolOptionPersistence.ts`.
  const [cpToolOptions, setCpToolOptions] = usePersistedCpToolOptions();
  const [cpToolPoints, setCpToolPoints] = useState<Point[]>([]);
  /**
   * The same count for *any* tool, not just the measuring ones.
   *
   * Every other signal the panel has for "this tool is holding input" is
   * derived: `cpToolState.stepIndex` is clamped to `steps.length - 1` by
   * `advanceStep`, so a parked start on a single-step tool still reads 0, and
   * `cpToolPoints` only ever fills for Voronoi. The canvas's own raw count is
   * the one unclamped answer, and it already arrives here — the 45
   * point-sequence tools, the line-entity one and the parked draw start of the
   * snap-draw tools all report through `onToolPickProgress`. Reading it directly
   * is what lets the on-screen Cancel appear for all of them.
   */
  const [cpToolPicked, setCpToolPicked] = useState(0);
  const defaultCpToolDocumentRef = useRef<string | null>(null);

  // Upstream's `calculateLineColor()`: while the modifier is held the crease
  // colour reads inverted everywhere -- rail, preview, committed line -- while
  // `activeCpLineColor` keeps the colour the user actually chose. Every read
  // below goes through the effective colour; only the two writes (metadata
  // restore, rail click) touch the base.
  const { effectiveLineColor: effectiveCpLineColor } = useCpLineColorInversion(
    activeCpLineColor,
    swapsLineColor
  );
  // Fallback grid extent for environments where the live viewport transform is
  // unavailable (initial paint before fit, jsdom tests). Mirrors the previous
  // fixed-world extent so a grid is always present; the live layer widens this
  // to the visible viewport once a screen CTM is available.
  const editableCpGridWidth = useMemo(
    () =>
      editableCp
        ? getOrieditaGridBasis(visibleOrieditaGridMetadata(editableCp.crease_pattern.grid))
            .gridWidth
        : undefined,
    [editableCp]
  );

  const activeCpAction = useMemo(
    () => (cpToolState.activeActionId ? cpActionById(cpToolState.activeActionId) : undefined),
    [cpToolState.activeActionId]
  );
  // Extend Line and Divided Line are one rail button over two kernel operations
  // each, so which one is armed depends on a tool option as well as the action.
  const { armTool: armCpTool, activeCommand: activeCpCommand } = useCpToolVariant({
    toolState: cpToolState,
    setToolState: setCpToolState,
    toolOptions: cpToolOptions,
    activeAction: activeCpAction,
  });

  // The `selection_distance` every tool command carries, exposed to the canvas so a
  // destination pick is gated on the same radius the kernel searches.
  /**
   * The radius the canvas last resolved *for the kernel*, in model units. The
   * canvas owns it because it holds the live camera; the panel only forwards it.
   * It is upstream's bounded law rather than the on-screen radius — the screen
   * floor exists to keep targets clickable when zoomed out, and the kernel reuses
   * this scalar for decisions that are not pointer proximity.
   */
  const cpSnapDistanceRef = useRef(cpKernelSnapRadiusModel(cpSnapRadius, 1));
  const handleCpSnapDistanceChange = useCallback((distance: number) => {
    cpSnapDistanceRef.current = distance;
  }, []);
  // What a kernel-side snap may land on. The viewport owns snapping, so the
  // policy is stated once here and the kernel searches by it — see
  // `cpKernelSnapCandidates`.
  const cpKernelSnapPolicy = useMemo(
    () =>
      editableCp
        ? cpKernelSnapCandidates(editableCp.crease_pattern.grid, oristudioCpViewport)
        : undefined,
    [editableCp, oristudioCpViewport]
  );
  const buildCpCommandPayload = useCallback(
    (
      command: OristudioCpCommandDefinition,
      payload: OristudioCpCommandPayload = {}
    ): OristudioCpCommandPayload => ({
      ...cpCommandPayloadDefaults(
        command,
        editableCpGridWidth,
        effectiveCpLineColor,
        // The canvas publishes the radius it actually snapped with; re-deriving it
        // here from the rounded zoom percent would skew the kernel's search.
        cpSnapDistanceRef.current,
        cpToolOptions,
        cpKernelSnapPolicy,
        activeCpCreaseAngle
      ),
      // The pins the operation must hold, sent for every command that reads them
      // and harmlessly ignored by the rest. Omitted when there are none, so a
      // document with no pins produces the payload it always did — which is what
      // keeps the Oriedita parity oracle looking at the same call.
      ...(pinnedVertices.length > 0 && cpCommandHoldsPinnedVertices(command.operationId)
        ? { pinned_points: pinnedVertices.map((pin) => ({ x: pin.x, y: pin.y })) }
        : {}),
      ...payload,
    }),
    [
      cpKernelSnapPolicy,
      effectiveCpLineColor,
      cpToolOptions,
      editableCpGridWidth,
      activeCpCreaseAngle,
      pinnedVertices,
    ]
  );

  useEffect(() => {
    const documentKey = editableCp
      ? String(editableCpHandle ?? `editable-cp-${projectLoadId}`)
      : null;
    if (!documentKey) {
      defaultCpToolDocumentRef.current = null;
      return;
    }
    const isNewDocument = defaultCpToolDocumentRef.current !== documentKey;
    defaultCpToolDocumentRef.current = documentKey;
    const defaultAction = cpActionById(DEFAULT_ORISTUDIO_CP_ACTION_ID);
    // Prefer the tool the user last selected (persisted across panel remounts),
    // then the document's native mouse mode, then the default tool.
    const persistedToolId = memory.last();
    const persistedAction = persistedToolId ? cpActionById(persistedToolId) : undefined;
    // Only consulted when the user has no tool of their own to restore, so the
    // document never overrides a mode they picked.
    const nativeSelection = persistedAction ? null : patternTool;
    const restoredAction = persistedAction ?? nativeSelection?.action;
    const nextAction = isNewDocument ? (restoredAction ?? defaultAction) : defaultAction;
    if (!nextAction) return;
    const modeOverrides = isNewDocument ? nativeSelection?.options : undefined;
    if (modeOverrides) setCpToolOptions((current) => ({ ...current, ...modeOverrides }));
    setCpToolState((state) =>
      isNewDocument || state.phase === 'idle'
        ? armCpTool(state, nextAction, true, modeOverrides)
        : state
    );
  }, [
    armCpTool,
    cpToolState.phase,
    editableCp,
    editableCpHandle,
    memory,
    patternTool,
    projectLoadId,
    setCpToolOptions,
  ]);

  const pickTool = useCallback(
    /**
     * `byName` means the caller picked this exact action — a shortcut bound to
     * "Divided Line (ratio)", a command request naming an operation — so a
     * merged tool's mode follows the action it named. The rail passes nothing:
     * its button is the tool, and which mode it runs in is the user's to keep.
     */
    (selected: OristudioCpActionDefinition, byName = false) => {
      if (selected.kind === 'line-type') {
        setActiveCpLineColor(selected.lineColor);
        return;
      }

      // A caller naming a merged tool's non-host variant ("Divided Line
      // (ratio)") gets the tool that has the rail button, armed in the mode that
      // runs the variant it named. Arming the variant itself would light nothing
      // up, since the rail has no button for it.
      const modeOverrides = byName ? cpVariantModeForNamedAction(selected) : undefined;
      const action = cpVariantHostAction(selected);

      const command = action.command;
      setCpToolPoints([]);

      // A whole-document verb (a repair sweep, a check) runs on the spot and
      // arms nothing, so it must not take the active-tool slot: the rail would
      // leave its button lit while the canvas had no tool, and clicks would go
      // nowhere. Decide before the state writes, not after them.
      const runsImmediately = !!editableCp && isWholeDocumentCpCommand(command);
      if (!runsImmediately) {
        if (modeOverrides) setCpToolOptions((current) => ({ ...current, ...modeOverrides }));
        setCpToolState((state) => armCpTool(state, action, !!editableCp, modeOverrides));
        // Persist the selection so the tool survives panel remounts (workspace switches).
        memory.keep(action.id);
      }

      if (!editableCp || command.uiStatus !== 'ready' || (command.toolSteps?.length ?? 0) > 0) {
        return;
      }

      if (!cpCommandRunsWhenPicked(command)) {
        return;
      }

      void (async () => {
        const succeeded = await runCommand(
          command.operationId,
          buildCpCommandPayload(command, {
            line_ids: selectedLineIds,
          })
        );
        setCpToolPoints([]);
        setCpToolState((state) =>
          state.activeActionId === action.id
            ? transitionOristudioCpToolState(
                state,
                succeeded ? { type: 'commit', keepActive: true } : { type: 'commandError' }
              )
            : state
        );
      })();
    },
    [
      armCpTool,
      buildCpCommandPayload,
      editableCp,
      memory,
      runCommand,
      selectedLineIds,
      setCpToolOptions,
    ]
  );

  useEffect(() => {
    if (!editableCp) {
      setCpToolPoints([]);
      setCpToolState(IDLE_ORISTUDIO_CP_TOOL_STATE);
    }
  }, [editableCp]);

  useEffect(() => {
    setCpToolPicked(0);
  }, [editableCpHandle]);

  useEffect(() => {
    if (
      cpToolState.phase !== 'active' ||
      !isCpMeasurementOperation(cpToolState.activeOperationId)
    ) {
      setCpToolPicked(0);
    }
  }, [cpToolState.activeOperationId, cpToolState.phase]);

  /**
   * The active tool is holding input the user has not finished placing.
   *
   * Escape's ladder asks this, and so does the hint window's on-screen Cancel:
   * abandoning a half-placed point sequence is one of the two rungs with no
   * pointer path at all, and a touch user who picked the wrong first point had
   * to finish the gesture and undo it.
   */
  const cpInputPending = cpToolPicked > 0 || cpToolPoints.length > 0;

  return {
    activeCpAction,
    activeCpCommand,
    activeCpCreaseAngle,
    applyCreaseAngleEntry,
    buildCpCommandPayload,
    cpInputPending,
    cpToolOptions,
    cpToolPoints,
    cpToolState,
    editableCpGridWidth,
    effectiveCpLineColor,
    handleCpSnapDistanceChange,
    pickTool,
    setActiveCpLineColor,
    setCpToolOptions,
    setCpToolPicked,
    setCpToolPoints,
    setCpToolState,
  };
}
