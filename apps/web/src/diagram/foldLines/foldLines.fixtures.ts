/**
 * Steps for the fold lines' tests, built by hand: a square sheet {@link SHEET}
 * pattern units across about the origin, its creases and faces given in
 * shares of it about its middle, and pictures as a capture stores them — the
 * sheet itself, or a flat fold given face by face.
 */
import { createAnnotation } from '../annotate/annotationModel';
import { CAPTURE_PX_PER_UNIT } from '../capture/captureGeometry';
import { cpDocument, cpLine } from '../capture/capture.fixtures';
import { cpPatternText } from '../../lib/cpPatternText';
import { degreesToFoldMagnitude } from '../../lib/foldAngle';
import { face, line, sceneOf } from '../../lib/paper/paperScene.fixtures';
import type { PaperScene } from '../../lib/paper/paperScene';
import {
  createDiagram,
  createStep,
  type DiagramAsset,
  type DiagramCpDocumentAsset,
  type DiagramCpRender,
  type DiagramCpSource,
  type DiagramDocument,
  type DiagramEntry,
  type DiagramPaperFaces,
  type DiagramScenePicture,
  type DiagramStep,
} from '../document/diagramDocument';
import { storedCpSource, storedSceneJson } from '../document/diagramFile';
import { cpSource } from '../document/diagramSteps.fixtures';
import { stepPatternOf, type StepPattern } from './stepPattern';

export const SHEET = 100;

export type Pt = [number, number];
/** A crease by its letter and its ends, and its fold angle where it is folded part way. */
export type Drawn = readonly [
  letter: 'mountain' | 'valley' | 'aux',
  from: Pt,
  to: Pt,
  degrees?: number,
];

/** A sheet's corners in shares of its width, `high` how high it is of that. */
const cornersOf = (high: number): Pt[] => [
  [-0.5, -0.5 * high],
  [0.5, -0.5 * high],
  [0.5, 0.5 * high],
  [-0.5, 0.5 * high],
];
const COLORS = { mountain: 'Red1', valley: 'Blue2', aux: 'Cyan3', edge: 'Black0' } as const;

/** A step's own pattern: the sheet's border and `creases`, `size` pattern units across. */
export function patternAsset(
  id: string,
  creases: readonly Drawn[],
  size = SHEET,
  high = 1
): DiagramCpDocumentAsset {
  const corners = cornersOf(high);
  const lines = [
    ...corners.map((from, k) => ['edge', from, corners[(k + 1) % 4]!] as const),
    ...creases,
  ].map(([letter, from, to, degrees]) =>
    cpLine(
      from[0] * size,
      from[1] * size,
      to[0] * size,
      to[1] * size,
      COLORS[letter],
      degrees === undefined ? undefined : degreesToFoldMagnitude(degrees)!
    )
  );
  const pattern = cpDocument();
  const { text } = cpPatternText({
    ...pattern,
    crease_pattern: { ...pattern.crease_pattern, line_segments: lines },
  });
  return {
    id,
    kind: 'cp-document',
    document: text,
    fingerprint: `fp-${id}`,
    drawnFingerprint: `fp-drawn-${id}`,
    bytes: text.length,
  };
}

/** A source over the whole sheet, its own `pattern` or, with none, linked to Edit's. */
export function sheetSource(
  pattern: string | undefined,
  render: DiagramCpRender,
  size = SHEET,
  high = 1
): DiagramCpSource {
  const [across, down] = [size / 2, (size * high) / 2];
  const source: DiagramCpSource = {
    ...cpSource(render),
    ...(pattern === undefined ? {} : { pattern }),
    scope: {
      kind: 'segment',
      region: {
        boundary: [cornersOf(high).map(([x, y]) => ({ x: x * size, y: y * size }))],
        bounds: { minX: -across, minY: -down, maxX: across, maxY: down },
        segmentIdHint: 0,
      },
    },
  };
  if (pattern === undefined) return source;
  const stored = storedCpSource(source);
  if (!stored) throw new Error('a source the file reads');
  return stored;
}

function pictureOf(scene: PaperScene, key: string, faces?: DiagramPaperFaces): DiagramScenePicture {
  const sceneJson = storedSceneJson(scene);
  if (sceneJson === null) throw new Error('a scene the file refuses');
  return {
    kind: 'scene',
    sceneJson,
    paperScale: CAPTURE_PX_PER_UNIT,
    styleKey: null,
    key,
    ...(faces ? { paperFaces: JSON.stringify(faces) } : {}),
  };
}

/** Where a point of the sheet is on a picture, in scene px, `lay` its place there in shares of the sheet. */
const px = ([x, y]: Pt): Pt => [x * SHEET * CAPTURE_PX_PER_UNIT, y * SHEET * CAPTURE_PX_PER_UNIT];

export const FLAT: Extract<DiagramCpRender, { mode: 'folded-flat' }> = {
  mode: 'folded-flat',
  side: 'front',
  rotationDeg: 0,
  foldCase: 1,
};

/** The sheet's border and `creases`, as a step's own pattern is read. */
export const patternOf = (creases: readonly Drawn[]): StepPattern =>
  stepPatternOf(sheetSource('own', FLAT), { own: patternAsset('own', creases) })!;

/** A step shown as its crease pattern: the sheet, its picture a whole one across. */
export function patternStep(
  id: string,
  pattern: string,
  {
    render = {},
    size = SHEET,
    high = 1,
  }: { render?: { side?: 'back'; flipCreases?: true }; size?: number; high?: number } = {}
): DiagramStep {
  const corners = cornersOf(high).map(([x, y]) => px([(x * size) / SHEET, (y * size) / SHEET]));
  const scene = sceneOf([face([corners]), line('edge', corners[0]!, corners[1]!, { face: 0 })]);
  return {
    ...createStep(() => id),
    source: sheetSource(pattern, { mode: 'crease-pattern', rotationDeg: 0, ...render }, size, high),
    picture: pictureOf(scene, `scene-${id}-${pattern}`),
  };
}

/** A face of a flat fold. */
export interface FoldedFace {
  /** Its corners on the sheet. */
  paper: Pt[];
  /** Where the fold lays the sheet's points, in shares of it; where they are for a face that did not move. */
  lay?: (point: Pt) => Pt;
  /** Which side of the paper it shows. */
  side?: 'front' | 'back';
  /** How far its layer is spread. */
  spread?: Pt;
  /** The level kept with it, where that is not its place among the faces. */
  level?: number;
}

const HALF: Pt[] = [
  [-0.5, -0.5],
  [0, -0.5],
  [0, 0.5],
  [-0.5, 0.5],
];
export const mirrored = ([x, y]: Pt): Pt => [-x, y];

/** The sheet folded in half along x = 0: the left half where it lay, the right one folded over it, its back up. */
export const BOOK: FoldedFace[] = [
  { paper: HALF },
  { paper: HALF.map(mirrored), lay: mirrored, side: 'back' },
];
/** The crease of it, a valley from the front. */
export const BOOK_CREASE: Drawn = ['valley', [0, -0.5], [0, 0.5]];

/** A strip of the sheet across its x, as a face's corners. */
export const strip = (x0: number, x1: number, y0 = -0.5, y1 = 0.5): Pt[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

/** Both sides of the sheet folded in to its middle, where they meet: the left one, and the right one. */
export const DOORS: readonly [FoldedFace, FoldedFace] = [
  { paper: strip(-0.5, -0.25), lay: ([x, y]) => [-0.5 - x, y], side: 'back' },
  { paper: strip(0.25, 0.5), lay: ([x, y]) => [0.5 - x, y], side: 'back' },
];
/** The creases of them. {@link BOOK_CREASE} then folds the whole in half, between the two. */
export const DOOR_CREASES: readonly [Drawn, Drawn] = [
  ['valley', [-0.25, -0.5], [-0.25, 0.5]],
  ['valley', [0.25, -0.5], [0.25, 0.5]],
];

/** A step shown folded flat, its faces back to front. */
export function foldedStep(
  id: string,
  pattern: string,
  faces: readonly FoldedFace[],
  { stored = true, render = FLAT }: { stored?: boolean; render?: DiagramCpRender } = {}
): DiagramStep {
  const points: [number, number, number, number][] = [];
  const spread = faces.some((each) => each.spread);
  const rings = faces.map(({ paper, lay = (point) => point }) =>
    paper.map((corner) => {
      points.push([corner[0] * SHEET, corner[1] * SHEET, ...px(lay(corner))]);
      return points.length - 1;
    })
  );
  const scene = sceneOf(
    faces.map(({ paper, lay = (point) => point, side = 'front', spread: by = [0, 0] }, index) =>
      face(
        [
          paper.map((corner) => {
            const [x, y] = lay(corner);
            return px([x + by[0], y + by[1]]);
          }),
        ],
        { face: index, side, outline: 'edge' }
      )
    )
  );
  const posed =
    spread && render.mode === 'folded-flat'
      ? { ...render, spread: { kind: 'depth' as const, amount: 0.05, toward: 'down' as const } }
      : render;
  return {
    ...createStep(() => id),
    source: sheetSource(pattern, posed),
    picture: pictureOf(
      scene,
      `scene-${id}-${pattern}`,
      stored
        ? { points, rings, levels: faces.map(({ level }, k) => level ?? faces.length - 1 - k) }
        : undefined
    ),
  };
}

/**
 * `step` with fold lines its author drew, each along a crease: for a picture
 * that has the sheet's upper left corner in its own.
 */
export function withLines(step: DiagramStep, ...creases: readonly Drawn[]): DiagramStep {
  const at = ([x, y]: Pt): Pt => [x + 0.5, y + 0.5];
  const lines = creases.map(([letter, from, to], k) => {
    const kind = letter === 'mountain' ? 'mountain-line' : 'valley-line';
    const box = { width: 1, height: 1 };
    return createAnnotation(kind, at(from), at(to), box, () => `${step.id} line ${k + 1}`);
  });
  return { ...step, annotations: [...step.annotations, ...lines] };
}

/** A diagram of `steps`, each pattern under its id. */
export function diagramOf(
  steps: readonly DiagramEntry[],
  patterns: Readonly<Record<string, readonly Drawn[]>>
): DiagramDocument {
  const assets: Record<string, DiagramAsset> = {};
  for (const [id, creases] of Object.entries(patterns)) assets[id] = patternAsset(id, creases);
  return { ...createDiagram({ title: 'Lines' }), steps: [...steps], assets };
}
