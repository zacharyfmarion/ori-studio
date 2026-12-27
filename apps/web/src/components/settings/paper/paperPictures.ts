/**
 * The pictures Settings ▸ Paper shows a style in: a crease pattern, a simulation, a folded
 * figure and a diagram step. `scripts/generate-paper-style-pictures.mjs` makes them once
 * (`paperPictures.json`), as the app's own code leaves a picture before any ink; here they are
 * painted in a style, each as the surface it stands for draws it.
 *
 * Pure: no DOM, no store.
 */
import { shadeFor } from '@treemaker/origami-simulator';
import { placeAnnotations } from '../../../diagram/annotate/paintAnnotations';
import type { DiagramAnnotation } from '../../../diagram/document/diagramDocument';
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
  PT_TO_CSS_PX,
  lightStrength,
  type PaperLight,
  type PaperStyle,
} from '../../../lib/paper/paperStyle';
import {
  PAPER_STYLE_POLICIES,
  lightVector,
  surfacePaperStyle,
  type Vec3,
} from '../../../lib/paper/paperStyleResolve';
import { paperSceneSvgBody } from '../../../lib/paper/paperSvg';
import { sceneCutTo, statingCreases } from '../../../lib/paper/wholeCreases';
import stored from './paperPictures.json';
import {
  isPaperLinePart,
  penOf,
  withPen,
  type PaperLinePart,
  type PaperPart,
  type PaperSidePart,
} from './paperParts';

export const PAPER_PICTURE_IDS = ['pattern', 'simulation', 'folded', 'step'] as const;
export type PaperPictureId = (typeof PAPER_PICTURE_IDS)[number];

/** Something a picture draws, and the part of the style it is drawn from. */
interface PictureItem {
  item: PaperFaceItem | PaperLineItem;
  part: PaperSidePart | PaperLinePart;
  /** Which way a lit face is turned, in view space. */
  normal: Vec3 | null;
}

export interface PaperPicture {
  id: PaperPictureId;
  /** What it is drawn on, in its own px, of which a pen of 1 pt is 4/3. */
  size: { width: number; height: number };
  /** The unfolded sheet across. */
  sheet: number;
  items: PictureItem[];
  /** The outline of what shows of each side of the paper, as SVG path data; empty for none. */
  rims: Record<PaperSidePart, string>;
  /** A step's arrows, and the box their ends are measured on. */
  marks: { frame: PictureBox; annotations: DiagramAnnotation[] } | null;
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
  annotations?: unknown[];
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
    size: { width, height },
    sheet,
    items,
    rims: { front: rims[0]!, back: rims[1]! },
    marks: annotations
      ? {
          frame: { x: x!, y: y!, width: frameWidth!, height: frameHeight! },
          annotations: annotations.map(
            (annotation, index) =>
              ({ ...(annotation as object), id: `arrow-${index}` }) as DiagramAnnotation
          ),
        }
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
  style: PaperStyle,
  part: Part
): Part | 'edges' {
  return id === 'simulation' && style.foldsAsEdges && FOLDS.has(part) ? 'edges' : part;
}

/**
 * Whether something of a picture is drawn from a part of the style: whether to have it on show while
 * that is being changed. A fold drawn as an edge is the edges', though its own pen says how wide it is.
 */
export function pictureShows(picture: PaperPicture, style: PaperStyle, part: PaperPart): boolean {
  return [...picture.shows].some((shown) => partDrawn(picture, style, shown) === part);
}

/** A picture as the painter takes it, its faces in the style's light. */
function sceneIn({ size, sheet, items }: PaperPicture, light: PaperLight): PaperScene {
  const direction = lightVector(light.azimuth, light.elevation);
  const strength = lightStrength(light);
  return statingCreases({
    bounds: { minX: 0, minY: 0, maxX: size.width, maxY: size.height },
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
  style: PaperStyle,
  visit: (part: PaperSidePart | PaperLinePart, start: number, end: number) => void
): void {
  const parts = picture.items.map(({ part }) => partDrawn(picture, style, part));
  let start = 0;
  parts.forEach((part, index) => {
    if (parts[index + 1] === part) return;
    visit(part, start, index + 1);
    start = index + 1;
  });
}

/** Where a press on a picture lands on a part of the style, in stretches as {@link pictureLayers}. */
export interface PictureTarget {
  part: PaperSidePart | PaperLinePart;
  /** SVG path data: the inside of a side of the paper, or lines to be pressed near. */
  path: string;
}

/** What of a picture can be pressed, whatever it is drawn in. Its marks are not among them. */
export function pictureTargets(picture: PaperPicture, style: PaperStyle): PictureTarget[] {
  // Not `style`'s own answer: a step has the creases that are in its paper, hidden or not.
  const auxShows = styleDrawn(picture.id, style).auxCreases.visible;
  const targets: PictureTarget[] = [];
  forEachRun(picture, style, (part, start, end) => {
    if (part === 'auxCreases' && !auxShows) return;
    const path = picture.items.slice(start, end).map(({ item }) => pathOf(item));
    targets.push({ part, path: path.join('') });
  });
  return targets;
}

function pathOf(item: PictureItem['item']): string {
  if (item.kind === 'line') return `M${item.a.join(' ')}L${item.b.join(' ')}`;
  return item.rings.map((ring) => `M${ring.map((point) => point.join(' ')).join('L')}Z`).join('');
}

/** How much wider a pen is drawn while its lines are pointed out, in pt. */
const POINTED_OUT_PT = 0.5;

/** A stretch of a picture in the order it is drawn, all of one part of the style. */
export interface PictureLayer {
  part: PaperSidePart | PaperLinePart;
  /** SVG elements, in the picture's own px. */
  markup: string;
}

/**
 * A picture painted in a style, in stretches of one part each. The lines of `pointedOut` are
 * drawn a little wider than their pen, to be found by.
 */
export function pictureLayers(
  picture: PaperPicture,
  style: PaperStyle,
  pointedOut: PaperPart | null = null
): PictureLayer[] {
  const drawn = styleDrawn(picture.id, style);
  const scene = sceneIn(picture, drawn.light);
  const penned = (part: PaperSidePart | PaperLinePart): PaperStyle => {
    if (part !== pointedOut || !isPaperLinePart(part)) return drawn;
    const pen = penOf(drawn, part);
    return withPen(drawn, part, { ...pen, width: pen.width + POINTED_OUT_PT });
  };
  const layers: PictureLayer[] = [];
  forEachRun(picture, style, (part, start, end) => {
    const markup = paperSceneSvgBody(
      sceneCutTo(scene, scene.items.slice(start, end)),
      penned(part),
      {
        project: (point) => point,
        unitsPerPt: PT_TO_CSS_PX,
        keepHiddenFaces: false,
        foldedFigure: isFolded(picture.id),
      }
    );
    if (markup) layers.push({ part, markup });
  });
  if (picture.marks) {
    const { frame, annotations } = picture.marks;
    const framePx = Math.max(frame.width, frame.height);
    const placed = placeAnnotations(annotations, frame, framePx, { style: penned('arrows') });
    if (placed) layers.push({ part: 'arrows', markup: placed.markup() });
  }
  return layers;
}

/** A picture's faces and lines on a canvas, its px at `scale` and its pens at `penScale`. */
export function drawPicture(
  context: PaperCanvasContext,
  picture: PaperPicture,
  style: PaperStyle,
  { project, unitsPerPt }: { project: (point: ScenePoint) => ScenePoint; unitsPerPt: number }
): void {
  const drawn = styleDrawn(picture.id, style);
  drawPaperScene(context, sceneIn(picture, drawn.light), drawn, {
    project,
    unitsPerPt,
    foldedFigure: isFolded(picture.id),
  });
}
