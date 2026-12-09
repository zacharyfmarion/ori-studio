/**
 * A Fold step whose shown state is 3D, as a Diagram step pictures it
 * (`implementation-plans/fold-3d-folds.md`, "Downstream", D8, D10, D17): the
 * state in 3D through the Diagram's own 3D capture (`capture3dPicture`), the
 * path a linked pattern's `folded-3d` picture takes, from the spatial payload
 * Fold's engine answers for the state — Edit's render model with Fold's
 * order as its stacks, which passed Edit's gate (D0).
 *
 * - **The render follows the state.** A flat request of a 3D state — a pull,
 *   Show as Folded, a step whose state went 3D upstream — is drawn in 3D at
 *   the state's default view (`foldStateDiagramCamera`), its layers spread by
 *   the same share of the spatial control as the flat spread asked
 *   (`foldPlacedSpreadAmount`), as Fold's pane spreads a 3D state. A 3D
 *   request of a state now flat is drawn flat, spread as a pull spreads it.
 *   So a capture never refuses a step for the way it was last shown, as a
 *   linked pattern's capture never does (`renderForRoute`).
 * - **No marks.** Fold's engine pictures a fold's line and arrow on flat
 *   paper only (`step_action`: none for a 3D parent), so a step shown in 3D
 *   brings none; its words say the fold.
 * - **Spread that fails is dropped.** Layers the spatial spread cannot be
 *   solved for are drawn at rest and the render says so, by having none. A
 *   failure is reported once: the spread service answers every later ask of a
 *   state its solver refused with the one refusal it kept (`spreadService.ts`),
 *   which is not reported again. A capture stopped (`signal`) is no failure.
 *
 * Pure but for the spread's solve, which is the shared spread service's.
 */
import type { Folded3dSceneFold } from '../../cp-workspace/folded/folded3dStoredScene';
import { FOLD_KERNEL_TOLERANCES } from '../../fold/canvas/placed/foldPlacedCpuScene';
import { foldPlacedSpreadAmount } from '../../fold/canvas/placed/foldPlacedSpread';
import { isPlacedFoldScene, type FoldStateScene } from '../../fold/engine/foldEngineWire';
import { reportError } from '../../monitoring';
import { capture3dPicture } from '../capture/captureFolded';
import type {
  DiagramCpRender,
  DiagramLayerSpread,
  DiagramStyle,
} from '../document/diagramDocument';
import { foldStateDiagramCamera, type FoldStateView } from './foldStep3dCamera';
import {
  foldStepThumbnail,
  type FoldStepPicture,
  type FoldStepPictureInput,
} from './foldStepPicture';

/** A Fold step's 3D render. */
export type FoldStep3dRender = Extract<DiagramCpRender, { mode: 'folded-3d' }>;

/**
 * What the Diagram's 3D capture reads of a Fold state beside its render
 * model: it closed — Edit's gate admitted it (D0) — at Edit's tolerances (D12).
 */
export const FOLD_STATE_FOLD: Folded3dSceneFold = {
  verdict: { verdict: 'folded' },
  diagnostics: { tolerances: FOLD_KERNEL_TOLERANCES },
};

/**
 * The render a capture draws a Fold step in, for the state it shows
 * (see the module docs): `asked` routed by whether `shown` is 3D, and a 3D
 * render turned to `view` — the state's default view or its top — from its
 * side when one is named. `home` is the view the state starts at, which
 * `'default'` names and a state newly drawn in 3D is drawn at: the turn view
 * for a 3D turn's (`foldStateHomeView`). `flatSpread` is the spread a 3D
 * request of a state now flat is drawn with: Fold's, else the Diagram's
 * default (`foldPullRender`).
 */
export function foldStepRenderFor(
  asked: DiagramCpRender,
  shown: FoldStateScene,
  {
    view,
    home = 'default',
    flatSpread,
  }: { view?: FoldStateView; home?: FoldStateView; flatSpread: () => DiagramLayerSpread }
): DiagramCpRender {
  if (asked.mode === 'crease-pattern') return asked;
  if (!isPlacedFoldScene(shown)) {
    if (asked.mode !== 'folded-3d') return asked;
    return {
      mode: 'folded-flat',
      side: asked.side,
      rotationDeg: 0,
      foldCase: 1,
      spread: flatSpread(),
    };
  }
  const named = (at: FoldStateView): FoldStateView => (at === 'default' ? home : at);
  if (asked.mode === 'folded-3d') {
    return view
      ? { ...asked, camera: foldStateDiagramCamera(shown, named(view), asked.side) }
      : asked;
  }
  if (asked.mode !== 'folded-flat') return asked;
  const amount = foldPlacedSpreadAmount(asked.spread ?? null);
  return {
    mode: 'folded-3d',
    camera: foldStateDiagramCamera(shown, named(view ?? 'default'), asked.side),
    side: asked.side,
    ...(amount > 0 ? { spread: { kind: 'spatial', version: 1, amount } } : {}),
  };
}

/** The spread failures already reported: a refusal the spread service keeps comes back as the same error. */
const reported = new WeakSet<object>();

/**
 * Report a spread failure, unless this very error was reported already.
 *
 * Reported as an error of the Diagram's own, the failure its `cause`: a kept
 * refusal is one object for every surface that asks of the state — Fold's
 * cards, Edit's save — and Sentry drops an object it captured before, so the
 * Diagram's report would be lost whenever another surface reported first.
 */
function reportSpreadFailure(error: unknown): void {
  if (error !== null && typeof error === 'object') {
    if (reported.has(error)) return;
    reported.add(error);
  }
  reportError(error instanceof Error ? new Error(error.message, { cause: error }) : error, {
    surface: 'diagram:fold-3d-spread',
  });
}

/**
 * The step's picture of its 3D state in `render`'s pose, in the diagram's
 * light (`style`), with its thumbnail and no marks; and the render it was
 * drawn in, which has no spread when the spread could not be solved.
 * `signal` stops it, rejecting with an `AbortError`.
 */
export async function foldStep3dPicture(
  input: FoldStepPictureInput,
  render: FoldStep3dRender,
  style: DiagramStyle,
  signal?: AbortSignal
): Promise<{ picture: FoldStepPicture; render: FoldStep3dRender }> {
  if (!isPlacedFoldScene(input.shown)) throw new Error('A flat Fold state is not shown in 3D');
  const { spatial } = input.shown;
  const thumbnail = foldStepThumbnail(input.own);
  const fold = { snapshot: FOLD_STATE_FOLD, render: spatial.render };
  const draw = (spread: FoldStep3dRender['spread']) =>
    capture3dPicture(fold, render.camera, style, spatial.aux_lines, spread, signal);
  if (!render.spread)
    return { picture: { captured: await draw(undefined), marks: [], thumbnail }, render };
  try {
    return { picture: { captured: await draw(render.spread), marks: [], thumbnail }, render };
  } catch (error) {
    // Stopped, not failed: nothing to report, and nothing to draw.
    if (error instanceof DOMException && error.name === 'AbortError' && signal?.aborted)
      throw error;
    // Not the author's to act on: the step shows its layers at rest, and says so by keeping no spread.
    reportSpreadFailure(error);
    const { spread: _spread, ...atRest } = render;
    return { picture: { captured: await draw(undefined), marks: [], thumbnail }, render: atRest };
  }
}
