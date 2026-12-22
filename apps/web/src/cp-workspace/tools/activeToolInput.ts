import type { OristudioCpCommandDefinition } from '../../lib/oristudioCpCommands';
import type { OristudioCpToolState } from '../../lib/oristudioCpToolState';
import { cpInputModel, type CpStepSnap } from './inputModelRegistry';
import type { ActiveToolMode } from './pointerRelease';

/** How the canvas takes a tool's input. */
export interface ActiveToolInput {
  mode: ActiveToolMode | null;
  stepKinds: CpStepSnap[];
  lineCount: number;
  dualMirror: boolean;
  converging: boolean;
  squareBisector: boolean;
  voronoi: boolean;
}

/**
 * The active tool's WebGL routing from its declarative steps: a drag mode; a
 * click-based `sequence` with a per-step kind (free point vs picked crease); or
 * null. A step that is neither cleanly a point nor a crease (e.g. Square
 * bisector's "2 segments or 3 points"), or variable-length / text ops, is
 * excluded until it gets dedicated handling.
 *
 * Every call makes a new `stepKinds`, and the canvas drops a half-placed sequence
 * when it is handed a new one: call it only when one of the arguments changes.
 */
export function activeToolInput(
  activeCpCommand: OristudioCpCommandDefinition | undefined,
  phase: OristudioCpToolState['phase'],
  selectedCircleCount: number
): ActiveToolInput {
  const idle = {
    mode: null,
    stepKinds: [] as CpStepSnap[],
    lineCount: 0,
    dualMirror: false,
    converging: false,
    squareBisector: false,
    voronoi: false,
  };
  if (!activeCpCommand || activeCpCommand.uiStatus !== 'ready' || phase !== 'active') {
    return idle;
  }
  const im = activeCpCommand.inputMode;
  if (
    im === 'drag-line' ||
    im === 'drag-box' ||
    im === 'drag-path' ||
    im === 'drag-vertex' ||
    im === 'pick-vertex'
  ) {
    return { ...idle, mode: im };
  }
  // Mirror Line branches per first pick between a 3-point sequence and a 2-line
  // sequence, so its step kinds are decided on the canvas at press time — not
  // statically from the registry. Flag it and leave stepKinds empty.
  if (activeCpCommand.operationId === 'SymmetricDraw') {
    return { ...idle, mode: 'sequence', dualMirror: true };
  }
  // Converging Lines (angle-restricted): first pick is a crease OR two points →
  // its two endpoints are the base; then pick one of the ray *intersections* those
  // endpoints generate. A bespoke canvas handler drives it (dual first click +
  // candidate-point converge), so leave stepKinds empty and flag it.
  if (activeCpCommand.operationId === 'DrawCreaseAngleRestricted') {
    return { ...idle, mode: 'sequence', converging: true };
  }
  // Angle Restricted Line: a press-drag-release draw (like the Line tool) whose
  // endpoint is angle-system-snapped. A bespoke canvas handler anchors on press,
  // kernel-previews the snapped segment during the drag, and commits on release —
  // so it is neither the generic drag-line nor a two-click point sequence.
  if (activeCpCommand.operationId === 'DrawCreaseAngleRestricted5') {
    return { ...idle, mode: 'angle-drag' };
  }
  // Square Bisector: dual first pick — a point starts 3-point mode (3 points + a
  // destination crease), a crease starts 2-line mode (2 source creases + a
  // destination crease). A bespoke canvas handler drives both (modes A + B).
  if (activeCpCommand.operationId === 'SquareBisector') {
    return { ...idle, mode: 'sequence', squareBisector: true };
  }
  // Voronoi: click to add/toggle seed points (kernel snaps + toggles + rebuilds the
  // whole diagram from the accumulated click list); the diagram + seeds render as a
  // live preview, then the contextual Apply button commits. A bespoke canvas handler
  // just accumulates clicks into `cpToolPoints`.
  if (activeCpCommand.operationId === 'VoronoiCreate') {
    return { ...idle, mode: 'sequence', voronoi: true };
  }
  // Text: existing texts are selected/dragged via the DOM overlay; the canvas only
  // reports an empty-space click so the panel can start an inline-edit draft there.
  if (activeCpCommand.operationId === 'Text') {
    return { ...idle, mode: 'text' };
  }
  // Everything below is driven by the explicit per-operation registry — never
  // by the step-prompt text. Line-entity (Lengthen) picks crease ids; point-
  // sequence and axis-from-line (Reflect) collect points with the registry's
  // per-step snap; other models (circle-apply, line-click-mutate, bespoke,
  // select-apply) have no dedicated engine yet.
  // CircleDrawTangentLine with exactly one circle selected: click a point to draw
  // the tangent from that circle through it (a synthetic 1-point sequence). With
  // 2+ circles it is an Apply-button op instead, handled off-canvas.
  if (activeCpCommand.operationId === 'CircleDrawTangentLine' && selectedCircleCount === 1) {
    return { ...idle, mode: 'sequence', stepKinds: ['point'] };
  }
  const inputModel = cpInputModel(activeCpCommand.operationId);
  if (inputModel?.model === 'line-entity') {
    return { ...idle, mode: 'line-entity', lineCount: inputModel.lineCount ?? 2 };
  }
  // Lengthen: drag the selection line, then click the target line. A bespoke drag
  // handler on the canvas drives both gestures and commits 3 points.
  if (inputModel?.model === 'lengthen') {
    return { ...idle, mode: 'lengthen' };
  }
  if (
    (inputModel?.model === 'point-sequence' || inputModel?.model === 'axis-from-line') &&
    inputModel.snapPerStep
  ) {
    return { ...idle, mode: 'sequence', stepKinds: [...inputModel.snapPerStep] };
  }
  return idle;
}
