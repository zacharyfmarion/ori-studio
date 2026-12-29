/**
 * The pictures Settings ▸ Paper shows a style in: a crease pattern, a simulation, a folded
 * figure and a diagram step. `scripts/generate-paper-style-pictures.mjs` makes them once
 * (`paperPictures.json`), as the app's own code leaves a picture before any ink; here they are
 * painted in a style, each as the surface it stands for draws it.
 *
 * Pure: no DOM, no store.
 */
import { distanceToSegment, insideRings, shadeFor } from '@treemaker/origami-simulator';
import { arrowPolyline } from '../../../diagram/annotate/annotationHit';
import { placeAnnotations } from '../../../diagram/annotate/paintAnnotations';
import type { KnownDiagramAnnotation } from '../../../diagram/document/diagramDocument';
import { diagramScenePaintStyle } from '../../../diagram/pictures/diagramPaperStyle';
import type { PictureBox } from '../../../diagram/pictures/paintDiagramStep';
import { drawPaperScene, type PaperCanvasContext } from '../../../lib/paper/paperCanvas';
import type {
  PaperFaceItem,
  PaperLineItem,
  PaperLineRole,
  PaperScene,
  ScenePoint,
} from '../../../lib/paper/paperScene';
import {
  DEFAULT_PAPER_STYLE,
  PT_TO_CSS_PX,
  lightStrength,
  type PaperLight,
  type PaperStyle,
  type Pen,
} from '../../../lib/paper/paperStyle';
import {
  PAPER_STYLE_POLICIES,
  lightVector,
  surfacePaperStyle,
  type Vec3,
} from '../../../lib/paper/paperStyleResolve';
import { sceneCutTo, statingCreases } from '../../../lib/paper/wholeCreases';
import stored from './paperPictures.json';
import {
  isPaperLinePart,
  type PaperLinePart,
  type PaperPart,
  type PaperSidePart,
} from './paperParts';

export const PAPER_PICTURE_IDS = ['pattern', 'simulation', 'folded', 'step'] as const;
export type PaperPictureId = (typeof PAPER_PICTURE_IDS)[number];

/** A part of the style that things are drawn from. */
type DrawnPart = Exclude<PaperPart, 'light'>;

/** Something a picture draws, and the part of the style it is drawn from. */
interface PictureItem {
  item: PaperFaceItem | PaperLineItem;
  part: DrawnPart;
  /** Which way a lit face is turned, in view space. */
  normal: Vec3 | null;
}

export interface PaperPicture {
  id: PaperPictureId;
  /** What is on show of it, in its own px, of which a pen of 1 pt is 4/3. */
  view: PictureBox;
  /** The unfolded sheet across. */
  sheet: number;
  items: PictureItem[];
  /** The outline of what shows of each side of the paper, as SVG path data; empty for none. */
  rims: Record<PaperSidePart, string>;
  /** A step's arrows, the box their ends are measured on, and the points along each in the picture's px. */
  marks: {
    frame: PictureBox;
    annotations: KnownDiagramAnnotation[];
    curves: ScenePoint[][];
  } | null;
  /** The parts of the style that show in it. */
  shows: ReadonlySet<PaperPart>;
}

/** An item as the file keeps it: `placed` in the script says what each place holds. */
type StoredItem =
  [0 | 1, Vec3 | 0, ...number[][]] | [PaperLineRole, number[], number, number, number[]?];

interface StoredPicture {
  sheet: number;
  rims: string[];
  items: StoredItem[];
  frame?: number[];
  annotations?: object[];
}

const ROLE_PARTS: Partial<Record<PaperLineRole, PaperLinePart>> = {
  mountain: 'mountainFolds',
  valley: 'valleyFolds',
  aux: 'auxCreases',
  'diagram-mountain': 'mountainDiagramCreases',
  'diagram-valley': 'valleyDiagramCreases',
};

function pointsOf(flat: readonly number[]): ScenePoint[] {
  return Array.from({ length: flat.length / 2 }, (_, i) => [flat[2 * i]!, flat[2 * i + 1]!]);
}

function endsOf(bits: number): [boolean, boolean] {
  return [(bits & 1) !== 0, (bits & 2) !== 0];
}

function readItem(from: StoredItem, face: number): PictureItem {
  if (typeof from[0] === 'number') {
    const [side, normal, ...rings] = from as [0 | 1, Vec3 | 0, ...number[][]];
    const item: PaperFaceItem = {
      kind: 'face',
      face,
      side: side === 0 ? 'front' : 'back',
      rings: rings.map(pointsOf),
      shade: 1,
      hidden: false,
    };
    return { item, part: item.side, normal: normal === 0 ? null : normal };
  }
  const [role, line, joined, retreats, whole] = from as Extract<StoredItem, [string, ...unknown[]]>;
  const [a, b] = pointsOf(line) as [ScenePoint, ScenePoint];
  const item: PaperLineItem = {
    kind: 'line',
    role,
    a,
    b,
    onBoundary: endsOf(retreats),
    joined: endsOf(joined),
    hidden: false,
  };
  if (whole) {
    const [from, to] = pointsOf(whole) as [ScenePoint, ScenePoint];
    item.whole = { a: from, b: to, onBoundary: endsOf(retreats) };
  }
  return { item, part: ROLE_PARTS[role] ?? 'edges', normal: null };
}

function readMarks(frame: PictureBox, stored: object[]): NonNullable<PaperPicture['marks']> {
  const annotations = stored.map(
    (annotation, index) => ({ ...annotation, id: `arrow-${index}` }) as KnownDiagramAnnotation
  );
  const side = Math.max(frame.width, frame.height);
  const curves = annotations.map((annotation) =>
    arrowPolyline(annotation).map(([x, y]): ScenePoint => [frame.x + side * x, frame.y + side * y])
  );
  return { frame, annotations, curves };
}

/** A step has its text under it, so more is on show than its drawing. */
export const STEP_TEXT = { x: 58, y: 294, width: 284, height: 40 };
const STEP_VIEW: PictureBox = { x: -33, y: 2, width: 466, height: 344 };

function readPicture(id: PaperPictureId): PaperPicture {
  const pictures = stored.pictures as unknown as Record<PaperPictureId, StoredPicture>;
  const { sheet, rims, items: storedItems, frame, annotations } = pictures[id];
  const items = storedItems.map(readItem);
  const shows = new Set<PaperPart>(items.map(({ part }) => part));
  if (annotations) shows.add('arrows');
  if (items.some(({ normal }) => normal)) shows.add('light');
  const [width, height] = stored.size as [number, number];
  const [x, y, frameWidth, frameHeight] = frame ?? [];
  return {
    id,
    view: id === 'step' ? STEP_VIEW : { x: 0, y: 0, width, height },
    sheet,
    items,
    rims: { front: rims[0]!, back: rims[1]! },
    marks: annotations
      ? readMarks({ x: x!, y: y!, width: frameWidth!, height: frameHeight! }, annotations)
      : null,
    shows,
  };
}

export const PAPER_PICTURES = Object.fromEntries(
  PAPER_PICTURE_IDS.map((id) => [id, readPicture(id)])
) as Record<PaperPictureId, PaperPicture>;

/** A style as the surface a picture stands for draws it. */
function styleDrawn(id: PaperPictureId, style: PaperStyle): PaperStyle {
  switch (id) {
    case 'pattern':
      return surfacePaperStyle(style, PAPER_STYLE_POLICIES.references);
    case 'simulation':
      return surfacePaperStyle(style, PAPER_STYLE_POLICIES.simulator);
    case 'folded':
      return surfacePaperStyle(style, PAPER_STYLE_POLICIES['folded-3d']);
    case 'step':
      return diagramScenePaintStyle({ style }, true);
  }
}

/** Whether a picture is of folded paper, not of the sheet. */
function isFolded(id: PaperPictureId): boolean {
  return id === 'simulation' || id === 'folded';
}

/** What a simulation draws in the Edges pen where the style says so. */
const FOLDS: ReadonlySet<PaperPart> = new Set(['mountainFolds', 'valleyFolds']);

/** The part of a style that something of a picture is drawn from: its own, or the edges for a fold drawn as one. */
function partDrawn<Part extends PaperPart>(
  { id }: PaperPicture,
  { foldsAsEdges }: Pick<PaperStyle, 'foldsAsEdges'>,
  part: Part
): Part | 'edges' {
  return id === 'simulation' && foldsAsEdges && FOLDS.has(part) ? 'edges' : part;
}

/**
 * Whether something of a picture is drawn from a part of the style: whether to have it on show while
 * that is being changed. A fold drawn as an edge is the edges', though its own pen says how wide it is.
 * Auxiliary creases that are hidden are in it too: they can be shown.
 */
export function pictureShows(
  picture: PaperPicture,
  style: Pick<PaperStyle, 'foldsAsEdges'>,
  part: PaperPart
): boolean {
  return [...picture.shows].some((shown) => partDrawn(picture, style, shown) === part);
}

/** All of a style that what is to be found in a picture goes by. */
export interface FindingStyle {
  foldsAsEdges: boolean;
  /** Whether the style shows auxiliary creases. A step has the ones in its paper anyway. */
  auxShows: boolean;
}

function isHidden({ id }: PaperPicture, { auxShows }: FindingStyle, part: PaperPart): boolean {
  return part === 'auxCreases' && !auxShows && id !== 'step';
}

/** Whether there is something of a part of the style to be found in a picture, as the style is now. */
export function isInPicture(picture: PaperPicture, style: FindingStyle, part: PaperPart): boolean {
  return !isHidden(picture, style, part) && pictureShows(picture, style, part);
}

/** A picture as the painter takes it, its faces in the style's light. */
function sceneIn({ view, sheet, items }: PaperPicture, light: PaperLight): PaperScene {
  const direction = lightVector(light.azimuth, light.elevation);
  const strength = lightStrength(light);
  return statingCreases({
    bounds: {
      minX: view.x,
      minY: view.y,
      maxX: view.x + view.width,
      maxY: view.y + view.height,
    },
    sheet,
    items: items.map(({ item, normal }) =>
      item.kind === 'face' && normal && light.enabled
        ? { ...item, shade: shadeFor(normal, direction, strength) }
        : item
    ),
  });
}

/** The stretches of a picture, in the order they are drawn, that are drawn from one part each. */
function forEachRun(
  picture: PaperPicture,
  style: Pick<PaperStyle, 'foldsAsEdges'>,
  visit: (part: DrawnPart, start: number, end: number) => void
): void {
  const parts = picture.items.map(({ part }) => partDrawn(picture, style, part));
  let start = 0;
  parts.forEach((part, index) => {
    if (parts[index + 1] === part) return;
    visit(part, start, index + 1);
    start = index + 1;
  });
}

/** How near a line a press is still on it, in a picture's px. */
const LINE_REACH = 5.5;

/**
 * What is seen at a point of a picture, as the part of the style it is drawn from: the nearest of the
 * lines beside the point, a step's arrows among them, or else the side of the paper there. Null for
 * neither.
 */
export function partSeenAt(
  picture: PaperPicture,
  style: FindingStyle,
  at: ScenePoint
): DrawnPart | null {
  let nearest: DrawnPart | null = null;
  let reach = LINE_REACH;
  const pass = (part: DrawnPart, a: ScenePoint, b: ScenePoint) => {
    const off = distanceToSegment(at, a, b);
    if (off < reach) [nearest, reach] = [part, off];
  };
  for (const curve of picture.marks?.curves ?? []) {
    curve.slice(1).forEach((to, index) => pass('arrows', curve[index]!, to));
  }
  // From the top down, to the paper that hides what is under it.
  for (let index = picture.items.length - 1; index >= 0; index -= 1) {
    const { item, part } = picture.items[index]!;
    if (item.kind === 'face') {
      if (insideRings(item.rings, at)) return nearest ?? part;
    } else if (!isHidden(picture, style, part)) {
      pass(partDrawn(picture, style, part), item.a, item.b);
    }
  }
  return nearest;
}

/** How much larger a box of a picture is shown in one `width` by `height`: as large as it fits. */
function fitScale(box: PictureBox, width: number, height: number): number {
  return Math.min(width / box.width, height / box.height);
}

/** Has what is drawn on a canvas `width` by `height` be a box of a picture, as large as it fits, in the middle. */
export function showOn(
  context: Pick<CanvasRenderingContext2D, 'scale' | 'translate'>,
  box: PictureBox,
  width: number,
  height: number
): void {
  const scale = fitScale(box, width, height);
  context.translate(width / 2, height / 2);
  context.scale(scale, scale);
  context.translate(-(box.x + box.width / 2), -(box.y + box.height / 2));
}

/** The point of a picture that `showOn` has at a point of the canvas. */
export function shownAt(
  [x, y]: ScenePoint,
  box: PictureBox,
  width: number,
  height: number
): ScenePoint {
  const scale = fitScale(box, width, height);
  return [
    (x - width / 2) / scale + box.x + box.width / 2,
    (y - height / 2) / scale + box.y + box.height / 2,
  ];
}

/** How much is left of the other lines while those of one part are pointed out. */
export const STEPPED_BACK = 0.18;

/**
 * Draws a picture's faces and lines in a style, in the picture's own px. The lines of `pointedOut` are
 * found by the others stepping back: a line is as wide as its pen, whatever is pointed out.
 */
export function drawPicture(
  context: PaperCanvasContext & Pick<CanvasRenderingContext2D, 'globalAlpha'>,
  picture: PaperPicture,
  style: PaperStyle,
  { pointedOut = null, penScale = 1 }: { pointedOut?: PaperPart | null; penScale?: number } = {}
): void {
  const drawn = styleDrawn(picture.id, style);
  const scene = sceneIn(picture, drawn.light);
  const draw = (items: PaperScene) =>
    drawPaperScene(context, items, drawn, {
      project: (point) => point,
      unitsPerPt: PT_TO_CSS_PX * penScale,
      foldedFigure: isFolded(picture.id),
    });
  if (!pointedOut || !isPaperLinePart(pointedOut)) {
    draw(scene);
    return;
  }
  forEachRun(picture, style, (part, start, end) => {
    context.globalAlpha = isPaperLinePart(part) && part !== pointedOut ? STEPPED_BACK : 1;
    draw(sceneCutTo(scene, scene.items.slice(start, end)));
  });
  context.globalAlpha = 1;
}

/** A step's arrows in their pen, as SVG over the rest; empty for a picture that has none. */
export function pictureMarks({ marks }: PaperPicture, arrows: Pen): string {
  if (!marks) return '';
  const { frame, annotations } = marks;
  const placed = placeAnnotations(annotations, frame, Math.max(frame.width, frame.height), {
    style: { ...DEFAULT_PAPER_STYLE, arrows },
  });
  return placed?.markup() ?? '';
}
