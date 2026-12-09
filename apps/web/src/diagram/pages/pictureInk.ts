/**
 * Where a picture's ink is: every region its markup paints, read from the
 * markup a page draws it with (`cellPicture`), so a step's number can be set
 * a fixed gap from what is drawn rather than from the picture's frame
 * (`implementation-plans/step-number-placement.md`).
 *
 * Read from geometry, never from pixels: the same on every platform, in every
 * export, and in Node. A filled shape is its outline; a stroke is a band half
 * its pen either side of its line, its ends squared off (a round cap or join
 * reaches no further); paper painted white is ink as much as a black line, as
 * on paper. Each region is clipped by the clip paths it is drawn under — a
 * close-up's window — each taken as its convex hull. Text is taken as a box
 * its characters fill at its size, and a nested `<svg>`, which on a page is
 * only ever an upload or a fixed picture drawn whole into its box, as that box:
 * nothing finer is read of either. Dashes are read as solid, and a mask as
 * nothing.
 *
 * Asked only two things (`stepNumberPlace.ts`): where the ink starts across a
 * band of heights, and where it starts down a band of widths. For both, a
 * region is as far as its outline reaches, which is why outlines are all it
 * keeps.
 *
 * Pure: markup in, polygons out.
 */
import { PT_PER_MM } from '../../lib/paper/paperSvg';

/** The ink of a picture, in mm on its page. */
export interface PictureInk {
  /** Each region painted, as its outline's points: `[x0, y0, x1, y1, …]`. */
  regions: number[][];
  /** What every region reaches, or null where nothing is painted. */
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
}

/** No ink at all. */
export const NO_INK: PictureInk = { regions: [], bounds: null };

type Matrix = readonly [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** What an element inherits and what it is drawn under. */
interface Paint {
  m: Matrix;
  fill: boolean;
  stroke: boolean;
  strokeWidth: number;
  /** Not drawn at no opacity, whatever its children say. */
  opaque: boolean;
  /** Its `visibility`, which a child may set again. */
  shown: boolean;
  fontSize: number;
  anchor: string;
  baseline: string;
  /** The convex clips it is drawn under, outermost first, each as points in mm. */
  clips: readonly number[][];
}

interface Token {
  kind: 'open' | 'close' | 'text';
  name: string;
  attributes: Record<string, string>;
  selfClosing: boolean;
  text: string;
}

/** Elements that are never painted where they stand: their content is drawn by reference, or not at all. */
const UNPAINTED = new Set([
  'defs',
  'clippath',
  'mask',
  'pattern',
  'marker',
  'symbol',
  'lineargradient',
  'radialgradient',
  'filter',
  'style',
  'title',
  'desc',
  'metadata',
  'script',
]);

/** Shapes a clip path may hold. */
const CLIP_SHAPES = new Set(['circle', 'ellipse', 'rect', 'path', 'polygon', 'polyline']);

/**
 * The ink a picture's markup paints, in mm on its page: the markup a page
 * draws the picture with (`cellPicture`), in pt from the page's top left.
 */
export function pictureInk(markup: string): PictureInk {
  const tokens = tokenize(markup);
  const clipDefs = clipDefinitions(tokens);
  const regions: number[][] = [];
  const root: Paint = {
    m: [1 / PT_PER_MM, 0, 0, 1 / PT_PER_MM, 0, 0],
    fill: true,
    stroke: false,
    strokeWidth: 1,
    opaque: true,
    shown: true,
    fontSize: 16,
    anchor: 'start',
    baseline: 'auto',
    clips: [],
  };
  const stack: { name: string; paint: Paint }[] = [];
  let skipDepth = 0;
  let skipName = '';
  let text: TextRun | null = null;
  const current = () => stack.at(-1)?.paint ?? root;
  const emit = (points: number[], paint: Paint) => {
    let clipped: number[] | null = points;
    for (const clip of paint.clips) {
      clipped = clipToConvex(clipped, clip);
      if (!clipped) return;
    }
    if (clipped.length >= 2) regions.push(clipped);
  };

  for (const token of tokens) {
    if (skipDepth > 0) {
      if (token.name === skipName && token.kind === 'open' && !token.selfClosing) skipDepth += 1;
      else if (token.name === skipName && token.kind === 'close') skipDepth -= 1;
      continue;
    }
    if (token.kind === 'text') {
      if (text) text.lines.at(-1)!.chars += visibleCharacters(token.text);
      continue;
    }
    if (token.kind === 'close') {
      if (token.name === 'text' && text) {
        emitText(text, emit);
        text = null;
      }
      // Close the innermost open element of this name, and any left open inside it.
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        if (stack[i]!.name === token.name) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const { name, attributes } = token;
    const style = { ...attributes, ...inlineStyle(attributes.style) };
    if (UNPAINTED.has(name) || style.display === 'none') {
      if (!token.selfClosing) {
        skipDepth = 1;
        skipName = name;
      }
      continue;
    }
    const paint = paintOf(current(), style, attributes, clipDefs);
    if (name === 'svg' || name === 'image' || name === 'foreignobject') {
      // Drawn whole into its box: an upload's picture, which is not read inside.
      const x = length(attributes.x);
      const y = length(attributes.y);
      const width = length(attributes.width);
      const height = length(attributes.height);
      if (visible(paint) && width > 0 && height > 0)
        emit(
          transformed(paint.m, [x, y, x + width, y, x + width, y + height, x, y + height]),
          paint
        );
      if (!token.selfClosing) {
        skipDepth = 1;
        skipName = name;
      }
      continue;
    }
    if (name === 'text') {
      const x = firstNumber(attributes.x) + firstNumber(attributes.dx);
      const y = firstNumber(attributes.y) + firstNumber(attributes.dy);
      text = { paint, lines: [{ x, y, size: paint.fontSize, chars: 0 }] };
      if (!token.selfClosing) stack.push({ name, paint });
      continue;
    }
    if (name === 'tspan') {
      if (text) {
        // A run placed on its own starts a line of its own; one that is not runs on.
        const line = text.lines.at(-1)!;
        const placed = ['x', 'y', 'dx', 'dy'].some((key) => attributes[key] !== undefined);
        if (placed) {
          const x =
            attributes.x !== undefined
              ? firstNumber(attributes.x)
              : line.x + firstNumber(attributes.dx);
          const y =
            attributes.y !== undefined
              ? firstNumber(attributes.y)
              : line.y + firstNumber(attributes.dy);
          text.lines.push({ x, y, size: paint.fontSize, chars: 0 });
        } else {
          line.size = Math.max(line.size, paint.fontSize);
        }
      }
      if (!token.selfClosing) stack.push({ name, paint });
      continue;
    }
    if (visible(paint)) shapeInk(name, attributes, paint, emit);
    if (!token.selfClosing) stack.push({ name, paint });
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const region of regions) {
    for (let i = 0; i < region.length; i += 2) {
      minX = Math.min(minX, region[i]!);
      maxX = Math.max(maxX, region[i]!);
      minY = Math.min(minY, region[i + 1]!);
      maxY = Math.max(maxY, region[i + 1]!);
    }
  }
  return {
    regions,
    bounds: regions.length > 0 ? { minX, minY, maxX, maxY } : null,
  };
}

/** The leftmost ink between heights `top` and `bottom`, mm; null where there is none. */
export function inkLeftBetween(ink: PictureInk, top: number, bottom: number): number | null {
  let least = Infinity;
  for (const region of ink.regions) {
    const at = extremeIn(region, 1, top, bottom, 0);
    if (at < least) least = at;
  }
  return Number.isFinite(least) ? least : null;
}

/** The highest ink between `left` and `right`, mm (the least y); null where there is none. */
export function inkTopBetween(ink: PictureInk, left: number, right: number): number | null {
  let least = Infinity;
  for (const region of ink.regions) {
    const at = extremeIn(region, 0, left, right, 1);
    if (at < least) least = at;
  }
  return Number.isFinite(least) ? least : null;
}

/**
 * The least value of a region's `along` coordinate where its `across`
 * coordinate lies in [from, to]: at a point of its outline inside the band, or
 * where an edge crosses one of the band's sides. A filled region's least
 * reach in a band is always on its outline, so the outline is enough.
 */
function extremeIn(
  region: readonly number[],
  across: 0 | 1,
  from: number,
  to: number,
  along: 0 | 1
): number {
  let least = Infinity;
  const n = region.length / 2;
  for (let i = 0; i < n; i += 1) {
    const a = region[2 * i + across]!;
    const v = region[2 * i + along]!;
    if (a >= from && a <= to && v < least) least = v;
    if (n < 2) continue;
    const j = (i + 1) % n;
    const b = region[2 * j + across]!;
    const w = region[2 * j + along]!;
    for (const side of [from, to]) {
      if ((a - side) * (b - side) < 0) {
        const at = v + ((w - v) * (side - a)) / (b - a);
        if (at < least) least = at;
      }
    }
  }
  return least;
}

/** What an element is drawn with: its parent's paint, its own transform, fill, stroke and clip. */
function paintOf(
  parent: Paint,
  style: Record<string, string>,
  attributes: Record<string, string>,
  clipDefs: ReadonlyMap<string, readonly Token[]>
): Paint {
  const m = attributes.transform
    ? multiply(parent.m, parseTransform(attributes.transform))
    : parent.m;
  const painted = (value: string | undefined, opacity: string | undefined, inherited: boolean) => {
    if (opacity !== undefined && Number(opacity) <= 0) return false;
    if (value === undefined) return inherited;
    const v = value.trim().toLowerCase();
    return v !== 'none' && v !== 'transparent';
  };
  const strokeWidth =
    style['stroke-width'] !== undefined ? length(style['stroke-width']) : parent.strokeWidth;
  const fontSize = style['font-size'] !== undefined ? length(style['font-size']) : parent.fontSize;
  const visibility = style.visibility;
  const opacity = style.opacity;
  let clips = parent.clips;
  const clipRef = /url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/.exec(style['clip-path'] ?? '');
  if (clipRef) {
    const clip = clipPolygon(clipDefs.get(clipRef[1]!), m);
    if (clip) clips = [...clips, clip];
  }
  return {
    m,
    fill: painted(style.fill, style['fill-opacity'], parent.fill),
    stroke: painted(style.stroke, style['stroke-opacity'], parent.stroke),
    strokeWidth: Number.isFinite(strokeWidth) ? strokeWidth : parent.strokeWidth,
    opaque: parent.opaque && (opacity === undefined || Number(opacity) > 0),
    shown:
      visibility === undefined
        ? parent.shown
        : visibility !== 'hidden' && visibility !== 'collapse',
    fontSize: Number.isFinite(fontSize) && fontSize > 0 ? fontSize : parent.fontSize,
    anchor: style['text-anchor'] ?? parent.anchor,
    baseline: style['dominant-baseline'] ?? parent.baseline,
    clips,
  };
}

/** A shape's regions: its fill's outline, and a band round each piece of its stroke. */
function shapeInk(
  name: string,
  attributes: Record<string, string>,
  paint: Paint,
  emit: (points: number[], paint: Paint) => void
): void {
  const outlines = shapeOutlines(name, attributes);
  if (!outlines) return;
  for (const { points, closed } of outlines) {
    if (points.length < 2) continue;
    if (paint.fill && name !== 'line' && points.length >= 6)
      emit(transformed(paint.m, points), paint);
    if (!paint.stroke || !(paint.strokeWidth > 0)) continue;
    const half = paint.strokeWidth / 2;
    const n = points.length / 2;
    if (n === 1) {
      const [x, y] = [points[0]!, points[1]!];
      emit(transformed(paint.m, square(x, y, half)), paint);
      continue;
    }
    const last = closed ? n : n - 1;
    for (let i = 0; i < last; i += 1) {
      const j = (i + 1) % n;
      emit(
        transformed(
          paint.m,
          band(points[2 * i]!, points[2 * i + 1]!, points[2 * j]!, points[2 * j + 1]!, half)
        ),
        paint
      );
    }
  }
}

/** A shape's outlines in its own units, each closed or open; null for an element that draws no shape. */
function shapeOutlines(
  name: string,
  attributes: Record<string, string>
): { points: number[]; closed: boolean }[] | null {
  switch (name) {
    case 'path':
      return pathOutlines(attributes.d ?? '');
    case 'line':
      return [
        {
          points: [
            length(attributes.x1),
            length(attributes.y1),
            length(attributes.x2),
            length(attributes.y2),
          ],
          closed: false,
        },
      ];
    case 'polyline':
    case 'polygon': {
      const values = numbers(attributes.points ?? '');
      if (values.length % 2 === 1) values.pop();
      return [{ points: values, closed: name === 'polygon' }];
    }
    case 'rect': {
      const x = length(attributes.x);
      const y = length(attributes.y);
      const w = length(attributes.width);
      const h = length(attributes.height);
      if (!(w > 0) || !(h > 0)) return null;
      return [{ points: [x, y, x + w, y, x + w, y + h, x, y + h], closed: true }];
    }
    case 'circle': {
      const r = length(attributes.r);
      return r > 0
        ? [{ points: ellipse(length(attributes.cx), length(attributes.cy), r, r), closed: true }]
        : null;
    }
    case 'ellipse': {
      const rx = length(attributes.rx);
      const ry = length(attributes.ry);
      return rx > 0 && ry > 0
        ? [{ points: ellipse(length(attributes.cx), length(attributes.cy), rx, ry), closed: true }]
        : null;
    }
    default:
      return null;
  }
}

/** A text being read: how it is painted, and each of its lines' start, size and characters. */
interface TextRun {
  paint: Paint;
  lines: { x: number; y: number; size: number; chars: number }[];
}

/** Whether an element is drawn at all. */
function visible(paint: Paint): boolean {
  return paint.opaque && paint.shown;
}

/**
 * A text's boxes, a line each: as wide as its characters at 0.6 em, from its
 * ascent to its descent, set by its anchor and its baseline.
 */
function emitText(text: TextRun, emit: (points: number[], paint: Paint) => void): void {
  const { paint } = text;
  if (!visible(paint) || !(paint.fill || paint.stroke)) return;
  for (const line of text.lines) {
    if (line.chars === 0) continue;
    const size = line.size;
    const width = 0.6 * size * line.chars;
    const left =
      paint.anchor === 'middle'
        ? line.x - width / 2
        : paint.anchor === 'end'
          ? line.x - width
          : line.x;
    const [top, bottom] =
      paint.baseline === 'central' || paint.baseline === 'middle'
        ? [line.y - 0.4 * size, line.y + 0.4 * size]
        : paint.baseline === 'hanging' || paint.baseline === 'text-before-edge'
          ? [line.y, line.y + size]
          : [line.y - 0.8 * size, line.y + 0.25 * size];
    emit(
      transformed(paint.m, [left, top, left + width, top, left + width, bottom, left, bottom]),
      paint
    );
  }
}

/** Characters a text run shows: its letters, white space run together. */
function visibleCharacters(raw: string): number {
  const decoded = raw.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, '_');
  return decoded.replace(/\s+/g, ' ').trim().length;
}

/** Every clip path's shapes, by id, as tokens. */
function clipDefinitions(tokens: readonly Token[]): Map<string, Token[]> {
  const defs = new Map<string, Token[]>();
  let open: { id: string; shapes: Token[]; transform: string | undefined } | null = null;
  for (const token of tokens) {
    if (token.kind === 'open' && token.name === 'clippath') {
      if (token.attributes.clipPathUnits === 'objectBoundingBox') continue;
      open = {
        id: token.attributes.id ?? '',
        shapes: [],
        transform: token.attributes.transform,
      };
      if (token.selfClosing) open = null;
      continue;
    }
    if (!open) continue;
    if (token.kind === 'close' && token.name === 'clippath') {
      if (open.id) defs.set(open.id, open.shapes);
      open = null;
      continue;
    }
    if (token.kind === 'open' && CLIP_SHAPES.has(token.name)) {
      // A clip path's own transform comes before its shape's.
      const transform = [open.transform, token.attributes.transform].filter(Boolean).join(' ');
      open.shapes.push({
        ...token,
        attributes: { ...token.attributes, ...(transform ? { transform } : {}) },
      });
    }
  }
  return defs;
}

/** A clip path's shapes in mm, drawn by an element at `m`, as their convex hull; null for none. */
function clipPolygon(shapes: readonly Token[] | undefined, m: Matrix): number[] | null {
  if (!shapes || shapes.length === 0) return null;
  const points: number[] = [];
  for (const shape of shapes) {
    const own = shape.attributes.transform
      ? multiply(m, parseTransform(shape.attributes.transform))
      : m;
    for (const outline of shapeOutlines(shape.name, shape.attributes) ?? [])
      points.push(...transformed(own, outline.points));
  }
  return points.length >= 6 ? convexHull(points) : null;
}

/** The convex hull of some points, counter-clockwise in a y-down frame as Andrew's monotone chain gives it. */
function convexHull(flat: readonly number[]): number[] {
  const points: [number, number][] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) points.push([flat[i]!, flat[i + 1]!]);
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const p of points) {
    while (lower.length >= 2 && cross(lower.at(-2)!, lower.at(-1)!, p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: [number, number][] = [];
  for (let i = points.length - 1; i >= 0; i -= 1) {
    const p = points[i]!;
    while (upper.length >= 2 && cross(upper.at(-2)!, upper.at(-1)!, p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)].flat();
}

/**
 * A region clipped by a convex polygon (Sutherland–Hodgman), whichever way
 * the clip winds; null where nothing of it is left.
 */
export function clipToConvex(region: readonly number[], clip: readonly number[]): number[] | null {
  const n = clip.length / 2;
  if (n < 3) return [...region];
  let area = 0;
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    area += clip[2 * i]! * clip[2 * j + 1]! - clip[2 * j]! * clip[2 * i + 1]!;
  }
  const sign = area >= 0 ? 1 : -1;
  let output: number[] = [...region];
  for (let i = 0; i < n && output.length > 0; i += 1) {
    const j = (i + 1) % n;
    const [ax, ay, bx, by] = [clip[2 * i]!, clip[2 * i + 1]!, clip[2 * j]!, clip[2 * j + 1]!];
    const inside = (x: number, y: number) => sign * ((bx - ax) * (y - ay) - (by - ay) * (x - ax));
    const input = output;
    output = [];
    const count = input.length / 2;
    if (count === 1) {
      if (inside(input[0]!, input[1]!) >= -1e-9) output.push(input[0]!, input[1]!);
      continue;
    }
    for (let k = 0; k < count; k += 1) {
      const [px, py] = [input[2 * k]!, input[2 * k + 1]!];
      const q = (k + 1) % count;
      const [qx, qy] = [input[2 * q]!, input[2 * q + 1]!];
      const dp = inside(px, py);
      const dq = inside(qx, qy);
      if (dp >= 0) output.push(px, py);
      if (dp >= 0 !== dq >= 0 && count > 1) {
        const t = dp / (dp - dq);
        output.push(px + (qx - px) * t, py + (qy - py) * t);
      }
    }
  }
  return output.length > 0 ? output : null;
}

/** A band `half` either side of a segment, its ends squared off by as much. */
function band(x1: number, y1: number, x2: number, y2: number, half: number): number[] {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.hypot(dx, dy);
  if (!(length > 0)) return square(x1, y1, half);
  const [ux, uy] = [(dx / length) * half, (dy / length) * half];
  // Along the segment by `u`, across it by `n` (u turned a quarter).
  const [nx, ny] = [-uy, ux];
  return [
    x1 - ux + nx,
    y1 - uy + ny,
    x2 + ux + nx,
    y2 + uy + ny,
    x2 + ux - nx,
    y2 + uy - ny,
    x1 - ux - nx,
    y1 - uy - ny,
  ];
}

function square(x: number, y: number, half: number): number[] {
  return [x - half, y - half, x + half, y - half, x + half, y + half, x - half, y + half];
}

/** An ellipse's outline, as many points as keep each chord within a twentieth of a unit of it. */
function ellipse(cx: number, cy: number, rx: number, ry: number): number[] {
  const n = Math.min(256, Math.max(8, Math.ceil(Math.PI * Math.sqrt(Math.max(rx, ry) / 0.1))));
  const points: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const t = (2 * Math.PI * i) / n;
    points.push(cx + rx * Math.cos(t), cy + ry * Math.sin(t));
  }
  return points;
}

/** How many numbers each path command takes. */
const PATH_ARGUMENTS: Readonly<Record<string, number>> = {
  M: 2,
  L: 2,
  H: 1,
  V: 1,
  C: 6,
  S: 4,
  Q: 4,
  T: 2,
  A: 7,
  Z: 0,
};

/**
 * A path's subpaths, each flattened to points, and whether it closes. Read
 * as far as it is well formed, as a browser draws it: a command missing its
 * numbers ends it.
 */
function pathOutlines(d: string): { points: number[]; closed: boolean }[] {
  const outlines: { points: number[]; closed: boolean }[] = [];
  const parts = d.match(/[a-df-z]|[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) ?? [];
  const isCommand = (part: string) => /^[a-z]$/i.test(part);
  let points: number[] = [];
  let [x, y] = [0, 0];
  let [startX, startY] = [0, 0];
  // The last control point, for a smooth curve's reflection, and the command that set it.
  let [cx, cy] = [0, 0];
  let lastCommand = '';
  let command = '';
  let i = 0;
  const next = () => Number(parts[i++]);
  while (i < parts.length) {
    if (isCommand(parts[i]!)) command = parts[i++]!;
    else if (command === '' || /^z$/i.test(command)) break;
    const upper = command.toUpperCase();
    const needs = PATH_ARGUMENTS[upper];
    if (needs === undefined) break;
    if (upper === 'Z') {
      if (points.length >= 2) outlines.push({ points, closed: true });
      points = [];
      [x, y] = [startX, startY];
      lastCommand = command;
      continue;
    }
    if (i + needs > parts.length || parts.slice(i, i + needs).some(isCommand)) break;
    const relative = command !== upper;
    const ox = relative ? x : 0;
    const oy = relative ? y : 0;
    // A subpath drawn on after a close starts where that one did.
    if (points.length === 0 && upper !== 'M') points.push(x, y);
    switch (upper) {
      case 'M':
        if (points.length >= 4) outlines.push({ points, closed: false });
        x = ox + next();
        y = oy + next();
        [startX, startY] = [x, y];
        points = [x, y];
        // Pairs after a move are lines.
        command = relative ? 'l' : 'L';
        break;
      case 'L':
        x = ox + next();
        y = oy + next();
        points.push(x, y);
        break;
      case 'H':
        x = ox + next();
        points.push(x, y);
        break;
      case 'V':
        y = oy + next();
        points.push(x, y);
        break;
      case 'C': {
        const [x1, y1, x2, y2] = [ox + next(), oy + next(), ox + next(), oy + next()];
        const [ex, ey] = [ox + next(), oy + next()];
        cubic(points, x, y, x1, y1, x2, y2, ex, ey);
        [cx, cy, x, y] = [x2, y2, ex, ey];
        break;
      }
      case 'S': {
        const smooth = /^[cs]$/i.test(lastCommand);
        const [x1, y1] = smooth ? [2 * x - cx, 2 * y - cy] : [x, y];
        const [x2, y2] = [ox + next(), oy + next()];
        const [ex, ey] = [ox + next(), oy + next()];
        cubic(points, x, y, x1, y1, x2, y2, ex, ey);
        [cx, cy, x, y] = [x2, y2, ex, ey];
        break;
      }
      case 'Q': {
        const [x1, y1] = [ox + next(), oy + next()];
        const [ex, ey] = [ox + next(), oy + next()];
        quadratic(points, x, y, x1, y1, ex, ey);
        [cx, cy, x, y] = [x1, y1, ex, ey];
        break;
      }
      case 'T': {
        const smooth = /^[qt]$/i.test(lastCommand);
        const [x1, y1] = smooth ? [2 * x - cx, 2 * y - cy] : [x, y];
        const [ex, ey] = [ox + next(), oy + next()];
        quadratic(points, x, y, x1, y1, ex, ey);
        [cx, cy, x, y] = [x1, y1, ex, ey];
        break;
      }
      case 'A': {
        const [rx, ry, rotation, large, sweep] = [next(), next(), next(), next(), next()];
        const [ex, ey] = [ox + next(), oy + next()];
        arc(points, x, y, rx, ry, rotation, large !== 0, sweep !== 0, ex, ey);
        [x, y] = [ex, ey];
        break;
      }
    }
    lastCommand = command;
  }
  if (points.length >= 4) outlines.push({ points, closed: false });
  return outlines;
}

/** Points along a cubic, after its start, as many as keep them near to it. */
function cubic(
  out: number[],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number
): void {
  const reach =
    Math.hypot(x1 - x0, y1 - y0) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(x3 - x2, y3 - y2);
  const n = Math.min(64, Math.max(4, Math.ceil(reach / 2)));
  for (let k = 1; k <= n; k += 1) {
    const t = k / n;
    const u = 1 - t;
    out.push(
      u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
      u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3
    );
  }
}

function quadratic(
  out: number[],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): void {
  const reach = Math.hypot(x1 - x0, y1 - y0) + Math.hypot(x2 - x1, y2 - y1);
  const n = Math.min(64, Math.max(4, Math.ceil(reach / 2)));
  for (let k = 1; k <= n; k += 1) {
    const t = k / n;
    const u = 1 - t;
    out.push(u * u * x0 + 2 * u * t * x1 + t * t * x2, u * u * y0 + 2 * u * t * y1 + t * t * y2);
  }
}

/** Points along an elliptical arc, after its start (SVG's endpoint form, F.6.5). */
function arc(
  out: number[],
  x1: number,
  y1: number,
  rxIn: number,
  ryIn: number,
  rotationDeg: number,
  large: boolean,
  sweep: boolean,
  x2: number,
  y2: number
): void {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx === 0 || ry === 0 || (x1 === x2 && y1 === y2)) {
    out.push(x2, y2);
    return;
  }
  const phi = (rotationDeg * Math.PI) / 180;
  const [cos, sin] = [Math.cos(phi), Math.sin(phi)];
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const x1p = cos * dx + sin * dy;
  const y1p = -sin * dx + cos * dy;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const numerator = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const denominator = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const factor = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, numerator / denominator));
  const cxp = (factor * rx * y1p) / ry;
  const cyp = (-factor * ry * x1p) / rx;
  const centreX = cos * cxp - sin * cyp + (x1 + x2) / 2;
  const centreY = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  const start = angle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let delta = angle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  if (sweep && delta < 0) delta += 2 * Math.PI;
  const n = Math.min(128, Math.max(4, Math.ceil((Math.abs(delta) * Math.max(rx, ry)) / 2)));
  for (let k = 1; k <= n; k += 1) {
    const t = start + (delta * k) / n;
    const [ex, ey] = [rx * Math.cos(t), ry * Math.sin(t)];
    out.push(centreX + cos * ex - sin * ey, centreY + sin * ex + cos * ey);
  }
}

/** `points` carried by `m`. */
function transformed(m: Matrix, points: readonly number[]): number[] {
  const out = new Array<number>(points.length);
  for (let i = 0; i + 1 < points.length; i += 2) {
    const x = points[i]!;
    const y = points[i + 1]!;
    out[i] = m[0] * x + m[2] * y + m[4];
    out[i + 1] = m[1] * x + m[3] * y + m[5];
  }
  return out;
}

function multiply(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

/** An SVG transform list as one matrix; a function this reader has no name for is left out. */
function parseTransform(value: string): Matrix {
  let m: Matrix = IDENTITY;
  for (const [, name, args] of value.matchAll(/([a-zA-Z]+)\s*\(([^)]*)\)/g)) {
    const v = numbers(args ?? '');
    let next: Matrix | null = null;
    switch (name) {
      case 'matrix':
        if (v.length === 6) next = [v[0]!, v[1]!, v[2]!, v[3]!, v[4]!, v[5]!];
        break;
      case 'translate':
        next = [1, 0, 0, 1, v[0] ?? 0, v[1] ?? 0];
        break;
      case 'scale':
        next = [v[0] ?? 1, 0, 0, v[1] ?? v[0] ?? 1, 0, 0];
        break;
      case 'rotate': {
        const a = ((v[0] ?? 0) * Math.PI) / 180;
        const [c, s] = [Math.cos(a), Math.sin(a)];
        const [px, py] = [v[1] ?? 0, v[2] ?? 0];
        next = [c, s, -s, c, px - c * px + s * py, py - s * px - c * py];
        break;
      }
      case 'skewX':
        next = [1, 0, Math.tan(((v[0] ?? 0) * Math.PI) / 180), 1, 0, 0];
        break;
      case 'skewY':
        next = [1, Math.tan(((v[0] ?? 0) * Math.PI) / 180), 0, 1, 0, 0];
        break;
    }
    if (next) m = multiply(m, next);
  }
  return m;
}

function numbers(value: string): number[] {
  return (value.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) ?? []).map(Number);
}

function firstNumber(value: string | undefined): number {
  return numbers(value ?? '')[0] ?? 0;
}

/** A length in user units (CSS px), from a number and its unit; 0 for none, or a percentage. */
function length(value: string | undefined): number {
  if (value === undefined) return 0;
  const match = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-z%]*)\s*$/i.exec(value);
  if (!match) return 0;
  const number = Number(match[1]);
  switch (match[2]!.toLowerCase()) {
    case '':
    case 'px':
      return number;
    case 'pt':
      return (number * 4) / 3;
    case 'pc':
      return number * 16;
    case 'mm':
      return (number * 96) / 25.4;
    case 'cm':
      return (number * 96) / 2.54;
    case 'in':
      return number * 96;
    default:
      return 0;
  }
}

/** A `style` attribute's declarations, by property. */
function inlineStyle(value: string | undefined): Record<string, string> {
  const style: Record<string, string> = {};
  for (const declaration of (value ?? '').split(';')) {
    const colon = declaration.indexOf(':');
    if (colon <= 0) continue;
    style[declaration.slice(0, colon).trim().toLowerCase()] = declaration.slice(colon + 1).trim();
  }
  return style;
}

/** The markup's tags and text, in order; names lower-cased, comments and declarations left out. */
function tokenize(markup: string): Token[] {
  const tokens: Token[] = [];
  const pattern =
    /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<[!?][^>]*>|<(\/)?([A-Za-z][\w:.-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/)?>|([^<]+)/g;
  for (const match of markup.matchAll(pattern)) {
    const [, closing, name, attributeText, selfClosing, text] = match;
    if (text !== undefined) {
      tokens.push({ kind: 'text', name: '', attributes: {}, selfClosing: false, text });
      continue;
    }
    if (!name) continue;
    const attributes: Record<string, string> = {};
    for (const [, key, double, single, bare] of (attributeText ?? '').matchAll(
      /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g
    )) {
      attributes[key!] = double ?? single ?? bare ?? '';
    }
    tokens.push({
      kind: closing ? 'close' : 'open',
      name: name.toLowerCase(),
      attributes,
      selfClosing: Boolean(selfClosing),
      text: '',
    });
  }
  return tokens;
}
