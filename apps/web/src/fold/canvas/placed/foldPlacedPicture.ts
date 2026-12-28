/**
 * A 3D state drawn small, for a card (`implementation-plans/fold-3d-folds.md`
 * §4, D8): the 3D paper core's picture builder (`folded3dPaperScene`, the one
 * the pane's no-GPU path, the Diagram and Edit's export draw from), on the
 * mesh the pane draws, at the state's default view (`foldStateDefaultView`),
 * lit by the paper style's light as the pane lights it (D14), on the same page
 * as a flat state's card (`foldStatePicture`): transparent, fitted to the
 * figure, without what nothing shows.
 *
 * The view is a function of the state alone, never the live orbit — the turn
 * view where a 3D turn landed it (`atTurnView`, `foldStepLandsAtTurnView`;
 * `implementation-plans/fold-3d-hold-still.md`, L28) — so a card's key — the
 * state's fingerprint, whether it is seen at the turn view, the look and the
 * spread — names one picture. A 3D state never reaches the flat painter.
 *
 * Pure but for the spread: its solve is the shared spread service's
 * (`ensureSpatialSpread`), as the pane's is.
 */
import { cameraUniforms, type CameraUniforms } from '@treemaker/origami-simulator';
import { ensureSpatialSpread } from '../../../cp-workspace/folded/folded3dSpread';
import type { PaperScene } from '../../../lib/paper/paperScene';
import type { PaperStyle } from '../../../lib/paper/paperStyle';
import { PAPER_STYLE_POLICIES, surfacePaperStyle } from '../../../lib/paper/paperStyleResolve';
import { paperSceneToSvg } from '../../../lib/paper/paperSvg';
import { reportError } from '../../../monitoring';
import type { Folded3dMesh } from '../../../paper3d/folded3dMesh';
import { folded3dPaperScene } from '../../../paper3d/folded3dScene';
import { folded3dFrameFillZoom } from '../../../paper3d/folded3dWindow';
import type { FoldPlacedScene } from '../../engine/foldEngineWire';
import { foldHomeOrient, foldHomeRotation, foldOrbitView } from './foldPlacedCamera';
import { FOLD_KERNEL_TOLERANCES } from './foldPlacedCpuScene';
import { foldPlacedMesh, type FoldPlacedMesh } from './foldPlacedMesh';
import { foldPosedMesh } from './foldPlacedSpread';
import { foldStateDefaultView } from './foldPlacedViews';

/** The card's page, as a flat state's card has it (`foldStatePicture`'s). */
const CARD_PAGE = {
  sheet: { mm: 30 },
  paddingMm: 0.5,
  background: null,
  keepHiddenFaces: false,
} as const;

/** The square the picture is built in, CSS px: the page fits the figure, so only the pens' allowance reads it. */
const CARD_BOX_PX = 300;

/**
 * The camera a card is drawn at: the state's default view under its home
 * camera, the turn view for a state a 3D turn landed (`atTurnView`), the
 * model filling the box.
 */
export function foldPlacedCardCamera(
  scene: FoldPlacedScene,
  built: Pick<FoldPlacedMesh, 'kernel'>,
  mesh: Pick<Folded3dMesh, 'center' | 'radius'>,
  atTurnView = false
): CameraUniforms {
  const home = foldHomeRotation(scene.view);
  const view = foldOrbitView(
    foldStateDefaultView(scene, home, atTurnView),
    foldHomeOrient(home, built.kernel)
  );
  return cameraUniforms(
    { ...view, zoom: folded3dFrameFillZoom(CARD_BOX_PX, CARD_BOX_PX) },
    mesh.center,
    mesh.radius,
    CARD_BOX_PX,
    CARD_BOX_PX
  );
}

/**
 * The state's picture at its default view — the turn view where `atTurnView`
 * says a 3D turn landed it — drawn on `mesh` (the state's own mesh by
 * default; the spread mesh, posed), or null when the core cannot build one
 * (past its budgets) or it draws nothing.
 */
export function foldPlacedPictureScene(
  scene: FoldPlacedScene,
  style: PaperStyle,
  mesh?: Folded3dMesh,
  built: FoldPlacedMesh | null = foldPlacedMesh(scene.spatial),
  atTurnView = false
): PaperScene | null {
  if (!built) return null;
  const drawn = mesh ?? built.mesh;
  const picture = folded3dPaperScene(
    drawn,
    scene.spatial.render,
    foldPlacedCardCamera(scene, built, drawn, atTurnView),
    {
      style,
      markHidden: true,
      tolerances: FOLD_KERNEL_TOLERANCES,
      displayStyle: 'Paper5',
    }
  );
  return picture.items.length > 0 ? picture : null;
}

function svgUrl(
  picture: PaperScene | null,
  style: PaperStyle,
  mm: number = CARD_PAGE.sheet.mm
): string | null {
  if (!picture) return null;
  const { svg } = paperSceneToSvg(
    picture,
    surfacePaperStyle(style, PAPER_STYLE_POLICIES['folded-3d']),
    { ...CARD_PAGE, sheet: { mm } },
    'figure'
  );
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * The 3D state's card as an SVG data URL, its layers at rest, at the turn
 * view where `atTurnView` says a 3D turn landed it; null when it has nothing
 * to draw. `mm` is its page's, as a flat state's (`foldStatePictureUrl`).
 */
export function foldPlacedPictureUrl(
  scene: FoldPlacedScene,
  style: PaperStyle,
  atTurnView = false,
  mm?: number
): string | null {
  return svgUrl(foldPlacedPictureScene(scene, style, undefined, undefined, atTurnView), style, mm);
}

/**
 * The 3D state's card with its layers spread by the spatial `amount` the
 * pane spreads it by (`foldPlacedSpreadAmount`): the spread mesh once the
 * shared service has solved it, posed as the pane poses it. Where it cannot
 * spread — the skins fallback, or a solve that failed — the card shows the
 * state at rest, as the pane does; a card let go of aborts its solve. Seen
 * at the turn view where `atTurnView` says a 3D turn landed it, as at rest.
 */
export async function spreadFoldPlacedPictureUrl(
  scene: FoldPlacedScene,
  style: PaperStyle,
  amount: number,
  signal: AbortSignal,
  atTurnView = false
): Promise<string | null> {
  const built = foldPlacedMesh(scene.spatial);
  if (!built) return null;
  const atRest = () =>
    svgUrl(foldPlacedPictureScene(scene, style, undefined, built, atTurnView), style);
  if (built.kind !== 'material' || !(amount > 0)) return atRest();
  let spread: Folded3dMesh;
  try {
    spread = await ensureSpatialSpread(scene.spatial.render, scene.spatial.aux_lines, signal);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    // Not the folder's to act on: the card shows the state at rest, as the pane does.
    reportError(error, { surface: 'fold:card-spread' });
    return atRest();
  }
  return svgUrl(
    foldPlacedPictureScene(scene, style, foldPosedMesh(spread, amount), built, atTurnView),
    style
  );
}
