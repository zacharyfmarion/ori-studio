/**
 * A flat fold's saved picture turned as it is (`implementation-plans/
 * diagram-batch-copy-view.md`, "Turned in place, or folded again"): what a
 * capture of the same fold at another turn would store, with nothing folded.
 *
 * A capture draws the fold and turns the drawing (`flatScenePicture`), so the
 * same side of the same fold at another angle is its drawing turned further,
 * in the same pieces and the same order. It is turned from what was kept,
 * which is rounded ({@link storedSceneStep}), so a point can land one such
 * step from where a capture would put it: 0.01 px. A Refresh folds it afresh.
 *
 * Pure: no store, no kernel.
 */
import { turnClockwise } from '../../lib/geometry';
import type { PaperItem, ScenePoint } from '../../lib/paper/paperScene';
import {
  isLockedStep,
  type CapturedLink,
  type DiagramCpRender,
  type DiagramPaperFaces,
  type DiagramScenePicture,
  type DiagramStep,
} from '../document/diagramDocument';
import { storedCpSource } from '../document/diagramFile';
import { NEWER_PAPER_FACES, readPaperFaces } from '../document/paperFacesFile';
import { storedScene } from '../pictures/storedScene';
import { storeScene } from './captureFolded';
import { roundedTo, storedSceneStep } from './captureGeometry';

/**
 * A linked step shown as `render`, which only turns it: its source, and its
 * picture turned in place, as a capture would leave them. Null where a turn is
 * not all there is to it, and it has to be captured again: another side or
 * another way of showing it, layers spread now or before, or a picture that
 * is not a drawing with its faces on the paper.
 *
 * The step's link has to be current (`linkStatusNow`): its picture is then the
 * fold a capture would draw.
 */
export function turnedInPlace(step: DiagramStep, render: DiagramCpRender): CapturedLink | null {
  const { source, picture } = step;
  if (isLockedStep(step) || source?.kind !== 'cp' || picture?.kind !== 'scene') return null;
  const own = source.render;
  if (own.mode !== 'folded-flat' || render.mode !== 'folded-flat') return null;
  if (own.side !== render.side || own.foldCase !== render.foldCase) return null;
  if (own.spread || render.spread || picture.spreadFailed) return null;
  const turned = turnedFlatPicture(picture, render.rotationDeg - own.rotationDeg);
  const shown = turned && storedCpSource({ ...source, render });
  return shown ? { source: shown, picture: turned } : null;
}

/** A flat fold's picture, its layers not spread, turned `degrees` clockwise; null for one that keeps no faces on the paper. */
export function turnedFlatPicture(
  picture: DiagramScenePicture,
  degrees: number
): DiagramScenePicture | null {
  const scene = storedScene(picture);
  const read = readPaperFaces(picture.paperFaces);
  // Faces drawn apart from the paper's are a spread's (`flatScenePicture`).
  if (!scene || !read || read === NEWER_PAPER_FACES || read.faces.drawn) return null;
  const turn = turnClockwise(degrees);
  const turned = ([x, y]: ScenePoint): ScenePoint => {
    const point = turn({ x, y });
    return [point.x, point.y];
  };
  const captured = storeScene(
    { ...scene, items: scene.items.map((item) => turnedItem(item, turned)) },
    picture.paperScale,
    picture.styleKey,
    turnedFaces(read.faces, turned, storedSceneStep(scene.sheet))
  );
  return captured.kind === 'picture' && captured.picture.kind === 'scene' ? captured.picture : null;
}

function turnedItem(item: PaperItem, turned: (point: ScenePoint) => ScenePoint): PaperItem {
  switch (item.kind) {
    case 'face':
      return { ...item, rings: item.rings.map((ring) => ring.map(turned)) };
    case 'line': {
      const { a, b, whole } = item;
      return {
        ...item,
        a: turned(a),
        b: turned(b),
        ...(whole ? { whole: { ...whole, a: turned(whole.a), b: turned(whole.b) } } : {}),
      };
    }
    case 'markup':
      return item;
  }
}

/** The faces on the paper as a capture keeps them (`flatPaperFaces`): their places on the paper stay, those on the picture turn. */
function turnedFaces(
  faces: DiagramPaperFaces,
  turned: (point: ScenePoint) => ScenePoint,
  step: number
): DiagramPaperFaces {
  const kept = (x: number, y: number): ScenePoint => {
    const [u, v] = turned([x, y]);
    return [roundedTo(u, step), roundedTo(v, step)];
  };
  return {
    ...faces,
    points: faces.points.map(([x, y, u, v]) => [x, y, ...kept(u, v)]),
    ...(faces.creases
      ? {
          creases: faces.creases.map(([face, ax, ay, bx, by, ends]) => [
            face,
            ...kept(ax, ay),
            ...kept(bx, by),
            ends,
          ]),
        }
      : {}),
  };
}
