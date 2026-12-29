/**
 * The painter: a {@link PaperScene} and a {@link PaperStyle} to an SVG page.
 *
 * The one place a scene's CSS px become points. A producer hands over the
 * picture at the camera its surface showed — or, for a References step, at the
 * page's own scale ({@link mmToCssPx}), so that its marks keep their on-screen
 * size on a sheet of any size; this module places it on a page
 * in pt (`width`/`height` with a matching viewBox, so an editor reads a 0.75 pt
 * pen as 0.75 pt), inks each face with the paper colour its side and shade
 * call for, and draws each line with the pen its role names. No React, no
 * store, no CP-workspace imports: the simulator worker can call it, and a test
 * can read the page off a hand-built scene.
 */
import { drawsAuxCrease, shadeColor } from '@treemaker/origami-simulator';
import type { PaperPage, PaperSizeMeasure } from './paperPage';
import type {
  PaperFaceItem,
  PaperLineItem,
  PaperLineRole,
  PaperMarkupItem,
  PaperScene,
  ScenePoint,
} from './paperScene';
import { hexToUnitRgb, unitRgbToHex } from './paperStyleResolve';
import { PT_TO_CSS_PX, type Hex, type PaperStyle, type Pen, type PenCap } from './paperStyle';
import { withWholeCreases } from './wholeCreases';
import { escapeXml } from '../xmlEscape';

/** Points per CSS px: the screen, at 96 px per inch. */
export const PT_PER_CSS_PX = 0.75;

export const PT_PER_MM = 72 / 25.4;

/**
 * A length on the page in the scene px that measure it at the screen's own
 * ratio ({@link PT_PER_CSS_PX}): how long a scene must draw something for it
 * to span `mm` on the page. A scene built at this size for its sheet is
 * painted at the screen's ratio whatever sheet size the page asks for, so
 * whatever it sizes in CSS px — a References step's marks — keeps that size.
 */
export function mmToCssPx(mm: number): number {
  return (mm * PT_PER_MM) / PT_PER_CSS_PX;
}

/**
 * Hairline stroke on each face, in its own fill colour.
 *
 * SVG renderers antialias adjacent polygon edges independently, which leaves a
 * visible seam grid across a dense mesh where the two coverages do not sum to
 * one. Stroking each face in its own colour closes the seam without changing
 * the colour. Every face the painter draws is opaque, so every face gets one,
 * unless it strokes its own outline: that pen lies where the seam would.
 */
export const SEAM_STROKE_WIDTH_PT = 0.4;

export interface PaperSvgResult {
  svg: string;
  widthPt: number;
  heightPt: number;
}

/**
 * Points per scene px for a page: whatever makes what the size measures span
 * the size asked for — the unfolded sheet, or the figure's longer side (its
 * bounds). A scene with nothing to measure (an empty one) has nothing to scale
 * by and takes the screen's ratio.
 */
export function pagePtPerPx(
  scene: PaperScene,
  page: PaperPage,
  measure: PaperSizeMeasure = 'sheet'
): number {
  const span = measure === 'figure' ? sceneFigureSpan(scene) : scene.sheet;
  if (!(span > 0)) return PT_PER_CSS_PX;
  return (page.sheet.mm * PT_PER_MM) / span;
}

/** A scene's drawing across its longer side, in scene px. */
function sceneFigureSpan({ bounds }: PaperScene): number {
  return Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
}

/** Every role a line can have, so a question over all of them misses none. */
const LINE_ROLES = [
  'edge',
  'mountain',
  'valley',
  'diagram-mountain',
  'diagram-valley',
  'diagram-hidden',
  'diagram-mountain-hidden',
  'diagram-valley-hidden',
  'aux',
] as const satisfies readonly PaperLineRole[];

/**
 * The widest pen the style draws a line with, in pt: the edge, fold and
 * diagram-crease pens, and the aux pen when aux creases show.
 */
export function widestPenPt(style: PaperStyle): number {
  let widest = 0;
  for (const role of LINE_ROLES) {
    const pen = penForRole(style, role);
    if (pen) widest = Math.max(widest, pen.width);
  }
  return widest;
}

/**
 * The widest pen the painter will draw, in CSS px: a scene producer's ink
 * allowance for the tree and the stroke its hidden test measures a line by.
 */
export function widestPenCssPx(style: PaperStyle): number {
  return widestPenPt(style) * PT_TO_CSS_PX;
}

/**
 * The margin around the artwork, in pt: the page's `paddingMm`, or, when that
 * is smaller, room for the stroke that straddles the artwork's edge — half the
 * widest pen, or half the seam hairline. The crop is the geometry's extent,
 * and a pen is centred on it, so a zero margin would clip the outer half of
 * every outline; the default 5 mm is well clear of any pen.
 */
export function pageMarginPt(style: PaperStyle, page: PaperPage): number {
  const strokeRoomPt = Math.max(widestPenPt(style), SEAM_STROKE_WIDTH_PT) / 2;
  return Math.max(page.paddingMm * PT_PER_MM, strokeRoomPt);
}

/**
 * Paint a scene onto a page. The artwork is cropped to the scene's bounds —
 * hidden pieces included, so the page does not move when they are dropped —
 * with the margin ({@link pageMarginPt}) around it, at the scale that gives
 * what `measure` names the page's size. The pens keep their pt widths
 * whatever the scale, as a drawing editor's do. A picture measured by its
 * figure is of folded paper, and leaves out the aux creases too short to read
 * as lines ({@link figureDrawsLine}).
 */
export function paperSceneToSvg(
  scene: PaperScene,
  style: PaperStyle,
  page: PaperPage,
  measure: PaperSizeMeasure = 'sheet'
): PaperSvgResult {
  const ptPerPx = pagePtPerPx(scene, page, measure);
  const marginPt = pageMarginPt(style, page);
  const { bounds } = scene;
  const widthPt = (bounds.maxX - bounds.minX) * ptPerPx + marginPt * 2;
  const heightPt = (bounds.maxY - bounds.minY) * ptPerPx + marginPt * 2;
  const place = ([x, y]: ScenePoint): ScenePoint => [
    (x - bounds.minX) * ptPerPx + marginPt,
    (y - bounds.minY) * ptPerPx + marginPt,
  ];

  const elements: string[] = [];
  if (page.background !== null) {
    elements.push(
      `  <rect x="0" y="0" width="${num(widthPt)}" height="${num(heightPt)}" ` +
        `fill="${page.background}"/>`
    );
  }
  const body = sceneElements(scene, style, {
    project: place,
    unitsPerPt: 1,
    keepHiddenFaces: page.keepHiddenFaces,
    foldedFigure: measure === 'figure',
  });
  // One at a time, not spread: a large pattern's elements overflow the
  // argument limit (ORI-STUDIO-T).
  for (const element of body) elements.push(element);

  const svg = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" ` +
      `width="${num(widthPt)}pt" height="${num(heightPt)}pt" ` +
      `viewBox="0 0 ${num(widthPt)} ${num(heightPt)}" role="img" aria-label="Folded paper">`,
    // Round joins so neither the seam hairline nor a face's outline can spike
    // at a sliver's corner; each line carries its own cap.
    '  <g stroke-linejoin="round">',
    ...elements,
    '  </g>',
    '</svg>',
  ].join('\n');
  return { svg, widthPt, heightPt };
}

export interface PaperSvgBodyOptions {
  /** A scene point to the page's user units. */
  project: (point: ScenePoint) => ScenePoint;
  /**
   * Page user units per pt. A pen is stated in pt, and a page whose unit is not
   * the pt — the crease-pattern export's px box — draws it at that many units,
   * dashes with it. `1` is a page in pt, which is the painter's own.
   */
  unitsPerPt: number;
  keepHiddenFaces: boolean;
  /**
   * Whether the scene is of folded paper — a folded figure or a simulation —
   * rather than of the sheet: what leaves out the aux creases too short to
   * read as lines ({@link figureDrawsLine}). A crease pattern or a step's sheet
   * keeps every line it holds.
   */
  foldedFigure: boolean;
}

/**
 * The elements of a scene alone, with no `<svg>` wrapper, for a page another
 * writer owns: the crease-pattern export composes its folded figure beside the
 * sheet and places it by its own layout. The same pens, seam and erode rules
 * as {@link paperSceneToSvg}, at the caller's projection; the caller wraps the
 * result in whatever group it places the picture with, and gives that group
 * round joins as the page does, or the seam hairline and a face's outline can
 * spike at a corner.
 *
 * A markup item's coordinates are scene px, and the painter carries it onto
 * the page by a transform rather than by projecting its points, so a body
 * caller whose projection is not a uniform scale and a shift cannot carry one:
 * that throws ({@link markupTransform}) rather than placing the symbols
 * somewhere the lines are not.
 */
export function paperSceneSvgBody(
  scene: PaperScene,
  style: PaperStyle,
  options: PaperSvgBodyOptions
): string {
  return sceneElements(scene, style, options).join('\n');
}

function sceneElements(
  scene: PaperScene,
  style: PaperStyle,
  options: PaperSvgBodyOptions
): string[] {
  const elements: string[] = [];
  let group: string | undefined;
  for (const { group: next, inks } of paperSceneInk(scene, style, options)) {
    if (next !== group) {
      if (group !== undefined) elements.push('  </g>');
      if (next !== undefined) elements.push(`  <g id="${escapeXml(next)}">`);
      group = next;
    }
    for (const ink of inks) elements.push(inkElement(ink));
  }
  if (group !== undefined) elements.push('  </g>');
  return elements;
}

/**
 * Something to put on a page as it stands: the style's rules are all applied,
 * and its places and widths are the page's units.
 */
export type PaperInk =
  | {
      kind: 'face';
      /** Several are one even-odd set: the inner ones are holes whichever way they turn. */
      rings: ScenePoint[][];
      fill: Hex;
      stroke: Hex;
      width: number;
    }
  | {
      kind: 'line';
      from: ScenePoint;
      to: ScenePoint;
      color: Hex;
      width: number;
      cap: PenCap;
      dash: { runs: number[]; offset: number } | null;
    }
  | { kind: 'dot'; at: ScenePoint; radius: number; color: Hex }
  /** Markup in scene px, and the SVG `transform` that places it. */
  | { kind: 'markup'; svg: string; transform: string };

/**
 * The ink of a scene, in the order it goes on the page: item by item, but for
 * those the style draws nothing of. Everything the style says of a line or a
 * face is decided here, so that the SVG page and the canvas
 * (`paperCanvas.ts`) are one picture.
 */
export function* paperSceneInk(
  scene: PaperScene,
  style: PaperStyle,
  { project, unitsPerPt, keepHiddenFaces, foldedFigure }: PaperSvgBodyOptions
): Generator<{ group: string | undefined; inks: PaperInk[] }> {
  // Erode is a fraction of the sheet in the scene's own px, before any
  // projection, so a page scale does not change it.
  const erodePx = style.erode * scene.sheet;
  for (const item of (foldedFigure ? withWholeCreases(scene) : scene).items) {
    if (item.hidden && !keepHiddenFaces) continue;
    if (foldedFigure && item.kind === 'line' && !figureDrawsLine(item, erodePx, scene.sheet))
      continue;
    const inks =
      item.kind === 'face'
        ? faceInk(item, style, erodePx, project, unitsPerPt)
        : item.kind === 'line'
          ? lineInk(item, style, erodePx, project, unitsPerPt)
          : markupInk(item, project);
    if (inks.length > 0) yield { group: item.kind === 'markup' ? undefined : item.group, inks };
  }
}

/** An ink as SVG: a face as one `<path>` — never a polygon, since a drawing editor's node tool reshapes only paths. */
function inkElement(ink: PaperInk): string {
  switch (ink.kind) {
    case 'face': {
      const { rings, fill, stroke, width } = ink;
      const d = rings.map((ring) => `M${ring.map(pointText).join('L')}Z`).join('');
      return (
        `  <path d="${d}"${rings.length > 1 ? ' fill-rule="evenodd"' : ''} fill="${fill}" ` +
        `stroke="${stroke}" stroke-width="${num(width)}"/>`
      );
    }
    case 'line': {
      const { from, to, color, width, cap, dash } = ink;
      const dashAttr = dash
        ? ` stroke-dasharray="${dash.runs.map(num).join(' ')}" ` +
          `stroke-dashoffset="${num(dash.offset)}"`
        : '';
      return (
        `  <line x1="${num(from[0])}" y1="${num(from[1])}" ` +
        `x2="${num(to[0])}" y2="${num(to[1])}" ` +
        `stroke="${color}" stroke-width="${num(width)}" ` +
        `stroke-linecap="${cap}"${dashAttr}/>`
      );
    }
    case 'dot': {
      const { at, radius, color } = ink;
      return `  <circle cx="${num(at[0])}" cy="${num(at[1])}" r="${num(radius)}" fill="${color}"/>`;
    }
    case 'markup':
      return `  <g transform="${ink.transform}">${ink.svg}</g>`;
  }
}

/**
 * A markup item placed on the page: its scene-px markup in a group whose
 * transform is the projection — the scale every line's coordinates took, and
 * the shift. Its pens are in scene px too, so a stroke drawn at the arrow
 * pen's CSS px comes out at the pen's pt when a scene px is a CSS px on the
 * page. Markup is placed, not repainted: a size scales it whole, strokes
 * included, where a line keeps its pen's pt. A producer whose marks should
 * keep their size as the lines keep their widths builds its scene at the
 * page's own scale ({@link mmToCssPx}), so the scale here is the screen's at
 * any size. A References step is built so, and its arrows, rings and letters
 * are the size they are on screen on every page.
 */
function markupInk(
  { svg }: PaperMarkupItem,
  project: (point: ScenePoint) => ScenePoint
): PaperInk[] {
  if (svg.trim() === '') return [];
  return [{ kind: 'markup', svg, transform: markupTransform(project) }];
}

/**
 * The `transform` that carries scene px onto the page under `project`, read
 * off three probes of it. Throws when the projection is not a uniform scale
 * and a shift — a rotation, a mirror, an anisotropic scale — since markup is
 * placed by this transform and could not follow the lines through one.
 */
export function markupTransform(project: (point: ScenePoint) => ScenePoint): string {
  const origin = project([0, 0]);
  const ex = project([1, 0]);
  const ey = project([0, 1]);
  const scaleX = ex[0] - origin[0];
  const scaleY = ey[1] - origin[1];
  const skew = Math.abs(ex[1] - origin[1]) + Math.abs(ey[0] - origin[0]);
  const tolerance = 1e-9 * Math.max(1, Math.abs(scaleX));
  if (!(scaleX > 0) || Math.abs(scaleX - scaleY) > tolerance || skew > tolerance) {
    throw new Error(
      'paper markup can only be placed by a uniform scale and a shift; ' +
        `the projection maps (1,0) to (${scaleX}, ${ex[1] - origin[1]}) ` +
        `and (0,1) to (${ey[0] - origin[0]}, ${scaleY})`
    );
  }
  // The shift is a place on the page, so two decimals; the scale is a
  // multiplier, and its rounding grows with the distance from the scene's
  // origin — at two decimals a symbol at the far side of a sheet-size page
  // lands a couple of points off the crease it points at, which is the one
  // thing this transform exists to prevent.
  return `translate(${num(origin[0])} ${num(origin[1])}) scale(${multiplier(scaleX)})`;
}

/** The colour a face is filled with: its side's paper, under its shade. */
export function paperFaceFill(
  style: Pick<PaperStyle, 'paper'>,
  side: PaperFaceItem['side'],
  shade: number
): Hex {
  const paper = side === 'front' ? style.paper.front : style.paper.back;
  return unitRgbToHex(shadeColor(hexToUnitRgb(paper), shade));
}

/**
 * A hidden line's dots, in widths of the pen it is drawn in. The style has no
 * pen of its own for one: a diagram draws a hidden edge as its edges, dotted,
 * and an instruction behind the paper in its own pen, dotted.
 */
const HIDDEN_LINE_DASH = [1, 2];

/** A pen as it draws what lies behind the paper. */
function dottedPen(pen: Pen): Pen {
  return { ...pen, dash: HIDDEN_LINE_DASH, cap: 'butt' };
}

/**
 * The pen a line's role draws with, or null when the style leaves that role
 * out: aux creases are in the scene whenever the mesh carries them, and it is
 * the style that says whether they show. A pattern's mountain and valley take
 * the fold pens and a step's instruction the diagram-crease pens; which one a
 * line is, the scene's producer says.
 */
export function penForRole(style: PaperStyle, role: PaperLineRole): Pen | null {
  switch (role) {
    case 'edge':
      return style.edges;
    case 'mountain':
      return style.mountainFolds;
    case 'valley':
      return style.valleyFolds;
    case 'diagram-mountain':
      return style.mountainDiagramCreases;
    case 'diagram-valley':
      return style.valleyDiagramCreases;
    case 'diagram-hidden':
      return dottedPen(style.edges);
    case 'diagram-mountain-hidden':
      return dottedPen(style.mountainDiagramCreases);
    case 'diagram-valley-hidden':
      return dottedPen(style.valleyDiagramCreases);
    case 'aux':
      return style.auxCreases.visible ? style.auxCreases.pen : null;
  }
}

/**
 * A face, stroked with its outline's pen when it draws one, so the fill and
 * the outline move together. A dashed pen draws a line per edge after the fill
 * instead, each dash centred on its edge as an outline drawn in lines is.
 */
function faceInk(
  face: PaperFaceItem,
  style: PaperStyle,
  erodePx: number,
  place: (point: ScenePoint) => ScenePoint,
  unitsPerPt: number
): PaperInk[] {
  const rings = face.rings
    .filter((ring) => ring.length >= 3)
    .map((ring) => ring.map((point) => place(point)));
  if (rings.length === 0) return [];
  const fill = paperFaceFill(style, face.side, face.shade);
  const pen = face.outline ? penForRole(style, face.outline) : null;
  if (pen && !pen.dash) {
    return [{ kind: 'face', rings, fill, stroke: pen.color, width: pen.width * unitsPerPt }];
  }
  const width = SEAM_STROKE_WIDTH_PT * unitsPerPt;
  const inks: PaperInk[] = [{ kind: 'face', rings, fill, stroke: fill, width }];
  if (!pen) return inks;
  return inks.concat(
    faceOutlineLines(face).flatMap((line) => lineInk(line, style, erodePx, place, unitsPerPt))
  );
}

/**
 * The lines a face's outline stands for: one per edge of every ring it fills,
 * in the outline's role, on the face and hidden with it. Empty when the face
 * draws no outline. For a drawer that draws an outline as lines — the canvas,
 * and the painter's dashed pen — so each draws the lines the producer would
 * otherwise have emitted after the face.
 */
export function faceOutlineLines(face: PaperFaceItem): PaperLineItem[] {
  const role = face.outline;
  if (!role) return [];
  return face.rings
    .filter((ring) => ring.length >= 3)
    .flatMap((ring) =>
      ring.map((a, i): PaperLineItem => ({
        kind: 'line',
        role,
        a,
        b: ring[(i + 1) % ring.length]!,
        onBoundary: [false, false],
        face: face.face,
        hidden: face.hidden,
      }))
    );
}

function lineInk(
  line: PaperLineItem,
  style: PaperStyle,
  erodePx: number,
  place: (point: ScenePoint) => ScenePoint,
  unitsPerPt: number
): PaperInk[] {
  const pen = penForRole(style, line.role);
  if (!pen) return [];
  const eroded = erodeLine(line, erodePx);
  if (!eroded) return [];
  const from = place(eroded[0]);
  const to = place(eroded[1]);
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  if (!(length > 0)) return [];
  const runs = penDashPt(pen)?.map((run) => run * unitsPerPt) ?? null;
  const dash = runs && { runs, offset: centredDashOffset(runs, length, line.dashCentre) };
  const { color } = pen;
  const width = pen.width * unitsPerPt;
  const [joinsA, joinsB] = joints(line, eroded, pen, dash !== null);
  // Joined at both ends, the line is all joint; at one, the pen's cap stays on
  // the other end, and the joint is a dot the width of the line. A piece
  // shorter than its own width, drawn round, is a blob — where a crease peeks
  // out from under a face by a sliver — and the pieces either side each reach
  // half a width into the span it covers, so it draws nothing they do not.
  if (joinsA && joinsB && length < width) return [];
  const cap = joinsA && joinsB ? 'round' : pen.cap;
  const inks: PaperInk[] = [{ kind: 'line', from, to, color, width, cap, dash }];
  if (joinsA !== joinsB)
    inks.push({ kind: 'dot', at: joinsA ? from : to, radius: width / 2, color });
  return inks;
}

/**
 * Which ends of a line are joints the pen's own cap would open a gap at: an
 * end another line carries on from (`PaperLineItem.joined`), drawn round so
 * the two meet whole — the pieces a mesh draws one crease in bend at every
 * link, and a butt end at each left a wedge out of the outside of the bend.
 *
 * Only for a solid pen with butt caps: a round cap already joins, and a dash
 * is gaps on purpose. And never an end erode pulled back, which was meant to
 * stop short of what it met.
 */
function joints(
  line: PaperLineItem,
  eroded: readonly [ScenePoint, ScenePoint],
  pen: Pen,
  dashed: boolean
): [boolean, boolean] {
  if (!line.joined || pen.cap !== 'butt' || dashed) return [false, false];
  const stays = (end: ScenePoint, at: ScenePoint) => end[0] === at[0] && end[1] === at[1];
  return [line.joined[0] && stays(eroded[0], line.a), line.joined[1] && stays(eroded[1], line.b)];
}

/** A pen's dash as pt runs: its multiples times its pt width. */
export function penDashPt(pen: Pen): number[] | null {
  return pen.dash ? pen.dash.map((run) => run * pen.width) : null;
}

/**
 * The run of a pen's dash a line's pattern is centred on: its first, a dash;
 * or its third, the dot of a pen that has one — a mountain pen's 8:2:1:2
 * (`PaperLineItem.dashCentre`).
 */
export type DashCentre = 'dash' | 'dot';

/** A dash's period: the sum of its runs, twice that when they are odd in number, as SVG repeats them to keep on and off alternating. */
export function dashPeriod(runs: readonly number[]): number {
  const sum = runs.reduce((total, run) => total + run, 0);
  return runs.length % 2 === 1 ? sum * 2 : sum;
}

/**
 * Where along its dash the middle of a line centred on `on` lies: the middle
 * of the first run, or of the dot — the third of an even number of runs —
 * where the pen has one.
 */
export function dashCentreAt(runs: readonly number[], on: DashCentre): number {
  const [dash = 0, gap = 0, dot] = runs;
  if (on === 'dot' && dot !== undefined && runs.length % 2 === 0) return dash + gap + dot / 2;
  return dash / 2;
}

/**
 * The `stroke-dashoffset` that centres a dash pattern on a segment of this
 * length, so both ends of a fold line look the same: on the middle of its
 * first run, or of its dot (`on`).
 *
 * A pattern of runs `r₀ r₁ … rₙ` repeats with period `P = Σr` (twice that when
 * the list is odd, since SVG doubles it to keep on and off alternating), and is
 * mirror-symmetric about the middle of its first run — position `r₀/2` — for
 * every pattern this app writes (`8 2 1 2`, `4 2`, `1 2`, Oriedita's), and
 * about the middle of its dot, `r₀ + r₁ + r₂/2`, where it has one. With an
 * offset `d` the pattern position at distance `s` along the segment is
 * `s + d`, so the midpoint `L/2` lands on the centre `c` when
 *
 *     d ≡ c − L/2  (mod P),
 *
 * reduced into `[0, P)` because a negative offset is legal but reads badly.
 */
export function centredDashOffset(
  runsPt: readonly number[],
  lengthPt: number,
  on: DashCentre = 'dash'
): number {
  const period = dashPeriod(runsPt);
  if (!(period > 0)) return 0;
  const offset = (dashCentreAt(runsPt, on) - lengthPt / 2) % period;
  return offset < 0 ? offset + period : offset;
}

/**
 * Whether a folded figure draws a line: every one but an aux crease so short,
 * once its ends are pulled in from the outline, that it would read as a dot
 * rather than a line (`drawsAuxCrease`). The crease is what is measured
 * (`withWholeCreases`), not the line: the end of a long crease that shows from
 * under a layer is drawn however little of it shows, and so is a line that
 * does not say what crease it is of. Lengths in the scene's px, `sheet` the
 * scene's.
 */
export function figureDrawsLine(
  { role, whole }: Pick<PaperLineItem, 'role' | 'whole'>,
  erodePx: number,
  sheet: number
): boolean {
  if (role !== 'aux' || !whole) return true;
  const { a, b, onBoundary } = whole;
  return drawsAuxCrease(Math.hypot(b[0] - a[0], b[1] - a[1]), onBoundary, erodePx, sheet);
}

/**
 * A line's ink under erode: the segment to draw, or null for none.
 *
 * A whole crease erodes as {@link erodeSegment} says. A piece of a longer
 * crease (`line.whole`) is the span of that crease between its cuts, and the
 * crease is what retreats — as the edge shader and the canvas-2D
 * fallback measure it, on the whole edge — so the piece is what is left of
 * its span once the crease's flagged ends have pulled in: a piece cut 10 px
 * from a flagged end with an 8 px erode keeps its last 2 px rather than
 * collapsing on its own length, and a piece that does not own that end still
 * gives up what the pull takes. Nothing when the crease collapses or the span
 * lies wholly in a pulled-off end.
 */
export function erodeLine(
  line: Pick<PaperLineItem, 'a' | 'b' | 'onBoundary' | 'whole'>,
  erodePx: number
): [ScenePoint, ScenePoint] | null {
  const whole = line.whole;
  if (!whole || !(erodePx > 0)) return erodeSegment(line.a, line.b, line.onBoundary, erodePx);
  const eroded = erodeSegment(whole.a, whole.b, whole.onBoundary, erodePx);
  if (!eroded) return null;
  const dx = whole.b[0] - whole.a[0];
  const dy = whole.b[1] - whole.a[1];
  const span = dx * dx + dy * dy;
  if (!(span > 0)) return null;
  const along = (point: ScenePoint) =>
    ((point[0] - whole.a[0]) * dx + (point[1] - whole.a[1]) * dy) / span;
  const low = along(eroded[0]);
  const high = along(eroded[1]);
  // An end inside what is left keeps its own coordinates; one past a pulled
  // end lands exactly on it.
  const clamp = (point: ScenePoint): ScenePoint => {
    const t = along(point);
    return t < low ? eroded[0] : t > high ? eroded[1] : point;
  };
  const from = clamp(line.a);
  const to = clamp(line.b);
  if (from[0] === to[0] && from[1] === to[1]) return null;
  return [from, to];
}

/**
 * Erode (D8): each endpoint flagged as lying on its face's boundary is pulled
 * toward the segment's midpoint by `distance`; an interior endpoint stays. A
 * pull that reaches the midpoint would invert the segment, so it collapses
 * instead and null says to drop it. Scene px throughout.
 */
export function erodeSegment(
  a: ScenePoint,
  b: ScenePoint,
  onBoundary: readonly [boolean, boolean],
  distance: number
): [ScenePoint, ScenePoint] | null {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = Math.hypot(dx, dy);
  if (!(length > 0)) return null;
  if (!(distance > 0) || (!onBoundary[0] && !onBoundary[1])) return [a, b];
  if (distance >= length / 2) return null;
  const ux = (dx / length) * distance;
  const uy = (dy / length) * distance;
  return [onBoundary[0] ? [a[0] + ux, a[1] + uy] : a, onBoundary[1] ? [b[0] - ux, b[1] - uy] : b];
}

function pointText([x, y]: ScenePoint): string {
  return `${num(x)},${num(y)}`;
}

/** Two decimals, like every writer in the app: a hundredth of a pt is below any output device. */
function num(value: number): string {
  return Number.isFinite(value) ? value.toFixed(2) : '0';
}

/**
 * A multiplier, at the precision a double carries: rounded like a coordinate
 * it would displace whatever it scales by that rounding times the distance
 * from the origin, which is a visible error a page's width away.
 */
function multiplier(value: number): string {
  return Number.isFinite(value) ? String(Number(value.toPrecision(12))) : '1';
}
