/**
 * The paper scale of a picture taken through a camera — a 3D fold, a flat fold
 * in Perspective 3D, a simulated one — for step files drawn at one scale
 * (`StepFileModelSize`). Perspective draws near paper larger than far, so such
 * a picture records none and a page fits it to its cell. Its scale at the
 * depth of the model's middle is known, though, and is the size the model
 * would have beside its flat steps.
 *
 * Pure.
 */
import { fitExtent } from '@treemaker/origami-simulator';
import { CAPTURE_PX_PER_UNIT } from '../capture/captureGeometry';
import {
  drawnInPerspective,
  isTurn,
  posedRenderOf,
  type DiagramDocument,
  type DiagramScenePicture,
  type DiagramStep,
} from '../document/diagramDocument';
import { storedScene } from '../pictures/storedScene';

/** How much of its frame a camera fits a model to at zoom 1, as Perspective 3D frames its paper. */
const CAMERA_FIT = fitExtent(100, 100) / 100;

/** Scene px per pattern unit at the middle of the model a step's camera looks at; null for any other picture. */
export function cameraPaperScale(step: DiagramStep): number | null {
  const { picture, source } = step;
  if (picture?.kind !== 'scene' || picture.paperScale !== null) return null;
  const render = posedRenderOf(source);
  let scale: number | null = null;
  if (render?.mode === 'folded-3d') {
    scale = CAPTURE_PX_PER_UNIT * render.camera.zoom;
  } else if (render?.mode === 'folded-flat' && drawnInPerspective(render)) {
    scale = CAPTURE_PX_PER_UNIT * CAMERA_FIT * (render.presentation?.camera.zoom ?? 1);
  } else if (render?.mode === 'simulated' && source?.kind === 'cp') {
    // Framed on its own shape, so only its sheet says how large it was drawn.
    const { minX, minY, maxX, maxY } = source.scope.region.bounds;
    scale = (storedScene(picture)?.sheet ?? 0) / Math.max(maxX - minX, maxY - minY);
  }
  return scale !== null && scale > 0 && Number.isFinite(scale) ? scale : null;
}

/** Each picture at its scale, made once, so what its scene is read for is read once however often files are prepared. */
const scaled = new WeakMap<DiagramScenePicture, DiagramScenePicture>();

function atPaperScale(picture: DiagramScenePicture, paperScale: number): DiagramScenePicture {
  const kept = scaled.get(picture);
  if (kept?.paperScale === paperScale) return kept;
  const made = { ...picture, paperScale };
  scaled.set(picture, made);
  return made;
}

/** The diagram with each camera's picture at its {@link cameraPaperScale}, so one scale can hold them all. */
export function withCameraPaperScales(document: DiagramDocument): DiagramDocument {
  const steps = document.steps.map((entry) => {
    if (isTurn(entry) || entry.picture?.kind !== 'scene') return entry;
    const paperScale = cameraPaperScale(entry);
    return paperScale === null
      ? entry
      : { ...entry, picture: atPaperScale(entry.picture, paperScale) };
  });
  return { ...document, steps };
}
