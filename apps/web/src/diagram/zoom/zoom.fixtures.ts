import type {
  DiagramCpRender,
  DiagramLayerSpread,
  DiagramPaperCrease,
  DiagramPaperFaces,
  DiagramScenePicture,
  DiagramStep,
} from '../document/diagramDocument';
import { storedSceneJson } from '../document/diagramFile';
import { cpStep } from '../document/diagramSteps.fixtures';
import { CAPTURE_PX_PER_UNIT, sceneBoundsOf } from '../capture/captureGeometry';
import { storedScene } from '../pictures/storedScene';
import { rect } from '../xray/xray.fixtures';
import { turnClockwise } from '../../lib/geometry';
import type { PaperItem, PaperScene, ScenePoint } from '../../lib/paper/paperScene';
import { face, line, sceneOf } from '../../lib/paper/paperScene.fixtures';
import type { PicturePoint } from '../annotate/annotationModel';
import imprints from './__fixtures__/zoomImprint.json';

/**
 * Zach's crane as 16.0's spike captured it (`__fixtures__/zoomImprint.json`,
 * written by `artifacts/revision-2/16c/buildImprintFixtures.mjs` from the
 * spike's own captures), each capture as a flat step stores it: its scene,
 * and its faces in the form 16c keeps (`DiagramPaperFaces`).
 *
 * - `S`: step 22, the crane's last, in its linked pose (front, 157.5°, case 13).
 * - `C`: step 22 refolded with a reverse fold of the neck's tip, folded from
 *   face 18 rather than face 1, shown in S's pose: its fold holds another
 *   face still.
 * - `R21`: step 21, whose own fold holds another face still than step 22's.
 *
 * Each with no spread (`.none`), the default affine spread (`.affine`) and
 * the default depth spread (`.depth`). The cases are 16.0's two whose folds
 * hold different faces still: R (21 → 22) and C (22 → C), each with the frame
 * drawn on S (scene px, as drawn) and the truth — where N's own painter draws
 * the paper under the frame's centre.
 */

interface FixtureCapture {
  sceneJson: string;
  paperFaces: string;
  spread: DiagramLayerSpread | null;
}

export interface ImprintCase {
  label: string;
  /** The capture the frame is drawn on, and the one it lands on. */
  s: string;
  n: string;
  spread: 'none' | 'affine' | 'depth';
  frame: { centre: PicturePoint; radius: number };
  truth: PicturePoint;
}

const captures = imprints.captures as unknown as Record<string, FixtureCapture>;

export const IMPRINT_CASES = imprints.cases as unknown as ImprintCase[];

/** A capture of the crane as a flat step stores it, its faces kept or not. */
export function craneStep(key: string, { faces = true }: { faces?: boolean } = {}): DiagramStep {
  const capture = captures[key];
  if (!capture) throw new Error(`no capture ${key}`);
  const render: DiagramCpRender = {
    mode: 'folded-flat',
    side: 'front',
    rotationDeg: 157.5,
    foldCase: 1,
    ...(capture.spread ? { spread: capture.spread } : {}),
  };
  const picture: DiagramScenePicture = {
    kind: 'scene',
    sceneJson: capture.sceneJson,
    paperScale: CAPTURE_PX_PER_UNIT,
    styleKey: null,
    key: `scene-${key}`,
    ...(faces ? { paperFaces: capture.paperFaces } : {}),
  };
  return cpStep(`step-${key}`, render, picture);
}

export function imprintCase(label: string): ImprintCase {
  const found = IMPRINT_CASES.find((each) => each.label === label);
  if (!found) throw new Error(`no case ${label}`);
  return found;
}

/** A capture turned by `degrees` about the scene's origin, as a pose turns it: its scene and its unspread places. */
export function turnedCapture(step: DiagramStep, degrees: number): DiagramStep {
  if (step.picture?.kind !== 'scene' || step.source?.kind !== 'cp')
    throw new Error('a linked scene');
  const turn = turnClockwise(degrees);
  const at = ([x, y]: ScenePoint): ScenePoint => {
    const p = turn({ x, y });
    return [p.x, p.y];
  };
  const scene = storedScene(step.picture)!;
  const items = scene.items.map((item): PaperItem => {
    if (item.kind === 'face') return { ...item, rings: item.rings.map((ring) => ring.map(at)) };
    if (item.kind === 'line') {
      return {
        ...item,
        a: at(item.a),
        b: at(item.b),
        ...(item.whole
          ? { whole: { ...item.whole, a: at(item.whole.a), b: at(item.whole.b) } }
          : {}),
      };
    }
    return item;
  });
  const turned: PaperScene = { ...scene, items, bounds: sceneBoundsOf(items) };
  const faces = step.picture.paperFaces
    ? (JSON.parse(step.picture.paperFaces) as DiagramPaperFaces)
    : null;
  const paperFaces =
    faces &&
    JSON.stringify({
      ...faces,
      points: faces.points.map(([px, py, u, v]) => [px, py, ...at([u, v])]),
    });
  const render =
    step.source.render.mode === 'folded-flat'
      ? { ...step.source.render, rotationDeg: (step.source.render.rotationDeg + degrees) % 360 }
      : step.source.render;
  return {
    ...step,
    source: { ...step.source, render },
    picture: {
      ...step.picture,
      sceneJson: storedSceneJson(turned)!,
      key: `${step.picture.key}-turned`,
      ...(paperFaces ? { paperFaces } : {}),
    },
  };
}

/** {@link defaultSpreadStep}'s faces where its spread draws them, whole: the top half 2 px right of and below where it lies, the bottom as far left and up. */
export const DEFAULT_SPREAD_DRAWN = { top: rect(4, 4, 100, 50), bottom: rect(0, 0, 96, 46) };

/**
 * A hand-built fold in half, spread by Default, as its capture stores it
 * (`flatScenePicture`), in its fixture sheet's 100 px: the stored scene keeps
 * each face only as the pieces of it that show, cut apart where other paper
 * covers them, in the order of the faces' triangles — face by face, by number
 * (`visibleFragments`) — and each face's whole drawn ring is kept beside it
 * (`DiagramPaperFaces.drawn`). The half folded over (face 0, level 0, its back
 * up) is numbered before the half under it (face 1, level 1): so the stored
 * scene draws the top face first, its two triangles whole, then the strips of
 * the bottom one that show along its top and left edges, and then the ink
 * (`connectedPaperScene`): each face's edges, cut to the stretches of them
 * that show, each piece with its whole edge beside it. Unspread, the two lie
 * on one rectangle; the spread draws the top one 2 px right of and below it,
 * the bottom one as far left and up. With `spread: false`, the same fold with
 * no spread, as its capture stores it: the top face alone, drawing its own
 * outline, the bottom one buried under it. With `creases`, those aux creases
 * kept with its faces (`DiagramPaperFaces.creases`), on the unspread picture.
 */
export function defaultSpreadStep({
  spread = true,
  creases,
}: { spread?: boolean; creases?: DiagramPaperCrease[] } = {}): DiagramStep {
  const unspread = rect(2, 2, 98, 48);
  const { top, bottom } = DEFAULT_SPREAD_DRAWN;
  // An edge's ink: the piece of it that shows, its whole edge beside it.
  const ink = (
    face: number,
    a: ScenePoint,
    b: ScenePoint,
    piece: [ScenePoint, ScenePoint] = [a, b]
  ) => line('edge', piece[0], piece[1], { face, whole: { a, b, onBoundary: [false, false] } });
  const scene = sceneOf(
    spread
      ? [
          face([[top[0]!, top[1]!, top[2]!]], { face: 0, side: 'back' }),
          face([[top[0]!, top[2]!, top[3]!]], { face: 0, side: 'back' }),
          face([rect(0, 0, 96, 4)], { face: 1, side: 'front' }),
          face([rect(0, 4, 4, 46)], { face: 1, side: 'front' }),
          // The top face's edges whole; of the bottom one's right and lower
          // edges, the stretches the top face leaves.
          ...top.map((at, k) => ink(0, at, top[(k + 1) % top.length]!)),
          ink(1, bottom[0]!, bottom[1]!),
          ink(1, bottom[1]!, bottom[2]!, [bottom[1]!, [96, 4]]),
          ink(1, bottom[2]!, bottom[3]!, [[4, 46], bottom[3]!]),
          ink(1, bottom[3]!, bottom[0]!),
        ]
      : [face([unspread], { face: 0, side: 'back', outline: 'edge' })]
  );
  const points: [number, number, number, number][] = [];
  const ring = (mirrored: boolean) =>
    unspread.map(([x, y]) => {
      points.push([mirrored ? -x / 100 : x / 100, y / 100, x, y]);
      return points.length - 1;
    });
  const halves: [number, number, number][] = [
    [0, 1, 2],
    [0, 2, 3],
  ];
  const faces: DiagramPaperFaces = {
    points,
    rings: [ring(true), ring(false)],
    levels: [0, 1],
    ...(spread ? { triangles: [halves, halves], drawn: [top, bottom] } : {}),
    ...(creases ? { creases } : {}),
  };
  const sceneJson = storedSceneJson(scene);
  if (sceneJson === null) throw new Error('a scene the file refuses');
  const key = spread ? 'default-spread' : 'default-spread-off';
  const render: DiagramCpRender = {
    mode: 'folded-flat',
    side: 'front',
    rotationDeg: 0,
    foldCase: 1,
    ...(spread
      ? { spread: { kind: 'connected', version: 1, amount: 0.14, reveal: [0.8, 0.6] } }
      : {}),
  };
  return cpStep(`step-${key}`, render, {
    kind: 'scene',
    sceneJson,
    paperScale: 1,
    styleKey: null,
    key: `scene-${key}`,
    paperFaces: JSON.stringify(faces),
  });
}
