/**
 * The tool in hand: which one it is, what it draws with (its options, the line
 * type and the crease angle), what it has collected so far, and what its command
 * is sent. The pattern is that of the editor it is under.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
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
  type OristudioCpOperationId,
} from '../../lib/oristudioCpCommands';
import type { OristudioCpToolOptions } from '../../lib/oristudioCpToolSettings';
import {
  cancelOristudioCpToolState,
  IDLE_ORISTUDIO_CP_TOOL_STATE,
  transitionOristudioCpToolState,
  type OristudioCpToolState,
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

/** What the screen a tool is on tells it. Each is the same object until it changes. */
export interface CpToolSurroundings {
  readonly memory: CpToolMemory;
  /** The tool the pattern asks to be opened with, for a user who has picked none. */
  readonly patternTool: CpToolSelection | null;
  /** Vertices a command must leave where they are. */
  readonly pinnedVertices: readonly Point[];
  /** Whether the pattern is the one being worked on, so that a held Control swaps mountain and valley. */
  readonly swapsLineColor: boolean;
}

/**
 * Take the fields one by one: this object is a new one at every render, while a
 * field changes only with what it is made from. Of the verbs, only `pickTool`,
 * `putDown` and `buildPayload` ever change.
 */
export interface CpToolLifecycle {
  readonly toolState: OristudioCpToolState;
  readonly activeAction: OristudioCpActionDefinition | undefined;
  /** What the tool runs, which for one with several modes depends on its options. */
  readonly activeCommand: OristudioCpCommandDefinition | undefined;
  /** Take up a tool, or run it at once if that is all it does, or set the line type. */
  readonly pickTool: (action: OristudioCpActionDefinition, byName?: boolean) => void;
  /** Let go of the tool. False when none was in hand; Box Select is taken up next. */
  readonly putDown: () => boolean;

  readonly options: OristudioCpToolOptions;
  readonly setOptions: Dispatch<SetStateAction<OristudioCpToolOptions>>;
  /** The line type drawn with, swapped while Control is held. */
  readonly lineColor: OristudioCpLineColor;
  readonly setLineColor: (lineColor: OristudioCpLineColor) => void;
  readonly creaseAngle: number;
  readonly enterCreaseAngle: (
    degrees: number,
    direction: OristudioCpFoldDirectionHint | null
  ) => void;
  /** One cell of the pattern's grid, in model units. */
  readonly gridWidth: number | undefined;

  /** Voronoi's seeds, the only points that wait here and not on the canvas. */
  readonly points: readonly Point[];
  readonly setPoints: (points: Point[]) => void;
  /** Something is placed that the tool has not used yet. */
  readonly inputPending: boolean;
  /** The canvas holds `picked` inputs for the tool: its prompt asks for the next. */
  readonly showProgress: (operationId: OristudioCpOperationId, picked: number) => void;
  /** Drop what is waiting here, and keep the tool. */
  readonly clearInput: (operationId: OristudioCpOperationId) => void;
  /** The tool's command was answered: it starts over, if it is still in hand. */
  readonly settle: (operationId: OristudioCpOperationId, succeeded?: boolean) => void;

  /** What `command` is sent: `payload` over everything the tool decides. */
  readonly buildPayload: (
    command: OristudioCpCommandDefinition,
    payload?: OristudioCpCommandPayload
  ) => OristudioCpCommandPayload;
  /** The canvas says how far the kernel is to search round a point, in model units. */
  readonly setSnapDistance: (distance: number) => void;
}

export function useCpToolLifecycle({
  memory,
  patternTool,
  pinnedVertices,
  swapsLineColor,
}: CpToolSurroundings): CpToolLifecycle {
  const open = useCpEditor((state) => state.document);
  const selectedLineIds = useCpEditor((state) => state.selection.lines);
  const viewOptions = useCpEditor((state) => state.viewOptions);
  const loadId = useCpEditor((state) => state.loadId);
  const { runCommand } = useCpEditorController();
  const snapRadius = useSettingsStore((state) => state.cpSnapRadius);
  const pattern = open?.document ?? null;
  const handle = open?.handle ?? null;
  const loadSerial = open?.loadSerial ?? null;

  const [toolState, setToolState] = useState(IDLE_ORISTUDIO_CP_TOOL_STATE);
  const [chosenLineColor, setLineColor] = useState<OristudioCpLineColor>('Red1');
  /**
   * The active crease angle — the `|ρ|` a newly drawn mountain or valley takes.
   *
   * Beside the line type rather than among the options, which would tie it to the
   * tool-settings reset and make it a property of whichever tool is in hand.
   */
  const [creaseAngle, setCreaseAngle] = useState(DEFAULT_CREASE_ANGLE_DEGREES);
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
  const enterCreaseAngle = useCallback(
    (degrees: number, direction: OristudioCpFoldDirectionHint | null) => {
      setCreaseAngle(degrees);
      if (direction) setLineColor(creaseColorForFoldDirection(direction));
    },
    []
  );
  // Most of these are per-use and start at their defaults every session. The few
  // that are working preferences — the angle system, Fix Inaccurate's tolerance —
  // are opted into persistence by name; see `lib/cpToolOptionPersistence.ts`.
  const [options, setOptions] = usePersistedCpToolOptions();
  const [points, setPoints] = useState<Point[]>([]);
  /**
   * How much the canvas holds for the tool, as it reports it. Not `stepIndex`,
   * which stops at the last step: a start parked by a tool of one step would read 0.
   */
  const [picked, setPicked] = useState(0);
  const armedForRef = useRef<string | null>(null);

  // Upstream's `calculateLineColor()`: while the modifier is held the crease
  // colour reads inverted everywhere -- rail, preview, committed line -- while
  // `chosenLineColor` keeps the colour the user actually chose. Every read
  // below goes through the effective colour; only the writes touch the base.
  const { effectiveLineColor: lineColor } = useCpLineColorInversion(
    chosenLineColor,
    swapsLineColor
  );
  const gridWidth = useMemo(
    () =>
      pattern
        ? getOrieditaGridBasis(visibleOrieditaGridMetadata(pattern.crease_pattern.grid)).gridWidth
        : undefined,
    [pattern]
  );

  const activeAction = useMemo(
    () => (toolState.activeActionId ? cpActionById(toolState.activeActionId) : undefined),
    [toolState.activeActionId]
  );
  // Extend Line and Divided Line are one rail button over two kernel operations
  // each, so which one is armed depends on a tool option as well as the action.
  const { armTool, activeCommand } = useCpToolVariant({
    toolState,
    setToolState,
    toolOptions: options,
    activeAction,
  });

  /**
   * The radius the canvas last resolved *for the kernel*, in model units. The
   * canvas owns it because it holds the live camera, and says so here.
   * It is upstream's bounded law rather than the on-screen radius — the screen
   * floor exists to keep targets clickable when zoomed out, and the kernel reuses
   * this scalar for decisions that are not pointer proximity.
   */
  const snapDistanceRef = useRef(cpKernelSnapRadiusModel(snapRadius, 1));
  const setSnapDistance = useCallback((distance: number) => {
    snapDistanceRef.current = distance;
  }, []);
  // What a kernel-side snap may land on. The viewport owns snapping, so the
  // policy is stated once here and the kernel searches by it — see
  // `cpKernelSnapCandidates`.
  const snapPolicy = useMemo(
    () => (pattern ? cpKernelSnapCandidates(pattern.crease_pattern.grid, viewOptions) : undefined),
    [pattern, viewOptions]
  );
  const buildPayload = useCallback(
    (
      command: OristudioCpCommandDefinition,
      payload: OristudioCpCommandPayload = {}
    ): OristudioCpCommandPayload => ({
      ...cpCommandPayloadDefaults(
        command,
        gridWidth,
        lineColor,
        // The canvas publishes the radius it actually snapped with; re-deriving it
        // here from the rounded zoom percent would skew the kernel's search.
        snapDistanceRef.current,
        options,
        snapPolicy,
        creaseAngle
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
    [snapPolicy, lineColor, options, gridWidth, creaseAngle, pinnedVertices]
  );

  /** Put a tool in hand, in the mode `modes` names, with nothing left over from the last one. */
  const takeUp = useCallback(
    (
      action: OristudioCpActionDefinition,
      editable: boolean,
      modes?: Partial<OristudioCpToolOptions>
    ) => {
      setPoints([]);
      if (modes) setOptions((current) => ({ ...current, ...modes }));
      setToolState((state) => armTool(state, action, editable, modes));
    },
    [armTool, setOptions]
  );

  useEffect(() => {
    const documentKey = pattern ? String(handle ?? `editable-cp-${loadId}`) : null;
    if (!documentKey) {
      armedForRef.current = null;
      return;
    }
    const defaultAction = cpActionById(DEFAULT_ORISTUDIO_CP_ACTION_ID);
    if (armedForRef.current === documentKey) {
      if (!defaultAction) return;
      setToolState((state) =>
        state.phase === 'idle' ? armTool(state, defaultAction, true) : state
      );
      return;
    }
    armedForRef.current = documentKey;
    // Prefer the tool the user last selected (persisted across panel remounts),
    // then the document's native mouse mode, then the default tool.
    const persistedToolId = memory.last();
    const persistedAction = persistedToolId ? cpActionById(persistedToolId) : undefined;
    // Only consulted when the user has no tool of their own to restore, so the
    // document never overrides a mode they picked.
    const nativeSelection = persistedAction ? null : patternTool;
    const nextAction = persistedAction ?? nativeSelection?.action ?? defaultAction;
    if (nextAction) takeUp(nextAction, true, nativeSelection?.options);
  }, [armTool, toolState.phase, pattern, handle, memory, patternTool, loadId, takeUp]);

  const pickTool = useCallback(
    /**
     * `byName` means the caller picked this exact action — a shortcut bound to
     * "Divided Line (ratio)", a command request naming an operation — so a
     * merged tool's mode follows the action it named. The rail passes nothing:
     * its button is the tool, and which mode it runs in is the user's to keep.
     */
    (selected: OristudioCpActionDefinition, byName = false) => {
      if (selected.kind === 'line-type') {
        setLineColor(selected.lineColor);
        return;
      }

      // A caller naming a merged tool's non-host variant ("Divided Line
      // (ratio)") gets the tool that has the rail button, armed in the mode that
      // runs the variant it named. Arming the variant itself would light nothing
      // up, since the rail has no button for it.
      const modeOverrides = byName ? cpVariantModeForNamedAction(selected) : undefined;
      const action = cpVariantHostAction(selected);

      const command = action.command;

      // A whole-document verb (a repair sweep, a check) runs on the spot and
      // arms nothing, so it must not take the active-tool slot: the rail would
      // leave its button lit while the canvas had no tool, and clicks would go
      // nowhere. Decide before the state writes, not after them.
      const runsImmediately = !!pattern && isWholeDocumentCpCommand(command);
      if (runsImmediately) {
        setPoints([]);
      } else {
        takeUp(action, !!pattern, modeOverrides);
        // Persist the selection so the tool survives panel remounts (workspace switches).
        memory.keep(action.id);
      }

      if (!pattern || command.uiStatus !== 'ready' || (command.toolSteps?.length ?? 0) > 0) {
        return;
      }

      if (!cpCommandRunsWhenPicked(command)) {
        return;
      }

      void (async () => {
        const succeeded = await runCommand(
          command.operationId,
          buildPayload(command, {
            line_ids: selectedLineIds,
          })
        );
        setPoints([]);
        setToolState((state) =>
          state.activeActionId === action.id
            ? transitionOristudioCpToolState(
                state,
                succeeded ? { type: 'commit', keepActive: true } : { type: 'commandError' }
              )
            : state
        );
      })();
    },
    [buildPayload, pattern, memory, runCommand, selectedLineIds, takeUp]
  );

  useEffect(() => {
    if (!pattern) {
      setPoints([]);
      setToolState(IDLE_ORISTUDIO_CP_TOOL_STATE);
    }
  }, [pattern]);

  // Not by the handle, which the kernel gives again to the next file.
  useEffect(() => {
    setPoints([]);
  }, [loadSerial]);

  useEffect(() => {
    setPicked(0);
  }, [handle]);

  useEffect(() => {
    if (toolState.phase !== 'active' || !isCpMeasurementOperation(toolState.activeOperationId)) {
      setPicked(0);
    }
  }, [toolState.activeOperationId, toolState.phase]);

  const showProgress = useCallback<CpToolLifecycle['showProgress']>((operationId, picked) => {
    setPicked(picked);
    setToolState((state) => {
      if (state.activeOperationId !== operationId) return state;
      let next = transitionOristudioCpToolState(state, { type: 'cancel', keepActive: true });
      for (let i = 0; i < picked; i += 1) {
        next = transitionOristudioCpToolState(next, { type: 'advanceStep' });
      }
      return next;
    });
  }, []);

  const clearInput = useCallback<CpToolLifecycle['clearInput']>((operationId) => {
    setPoints([]);
    setToolState((state) =>
      state.activeOperationId === operationId
        ? transitionOristudioCpToolState(state, { type: 'cancel', keepActive: true })
        : state
    );
  }, []);

  const settle = useCallback<CpToolLifecycle['settle']>((operationId, succeeded = true) => {
    setToolState((state) =>
      state.activeOperationId === operationId
        ? transitionOristudioCpToolState(
            state,
            succeeded ? { type: 'commit', keepActive: true } : { type: 'commandError' }
          )
        : state
    );
  }, []);

  const putDown = useCallback(() => {
    const cancellation = cancelOristudioCpToolState(toolState);
    if (cancellation.handled) {
      setPoints([]);
      // Cleared here rather than left to the canvas's own reset, which does
      // report `onToolPickProgress(0)` on its way through — but this is what
      // makes the Cancel button disappear, and a control that outlives the
      // thing it cancels is the bug it was added to fix.
      setPicked(0);
      setToolState(cancellation.state);
    }
    return cancellation.handled;
  }, [toolState]);

  return {
    toolState,
    activeAction,
    activeCommand,
    pickTool,
    putDown,
    options,
    setOptions,
    lineColor,
    setLineColor,
    creaseAngle,
    enterCreaseAngle,
    gridWidth,
    points,
    setPoints,
    inputPending: picked > 0 || points.length > 0,
    showProgress,
    clearInput,
    settle,
    buildPayload,
    setSnapDistance,
  };
}
