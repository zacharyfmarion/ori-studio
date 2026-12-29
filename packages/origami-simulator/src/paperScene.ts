// The picture a folded mesh makes, as data: faces and lines in the order a
// painter draws them, with nothing about pens or colours in it.
//
// This is the half of the old SVG serializer that knew geometry — project,
// cut for a correct painter's order, find what is buried, put faces back
// together — with the half that knew ink taken out. A painter turns a scene
// into SVG or pixels by reading a style; the two producers that build scenes
// (the simulator, and the 3D folded figure through the same mesh path) never
// see one. That split is what lets the app's paper style reach every export
// through one painter rather than one serializer per surface.
//
// Scene coordinates are CSS pixels. The two producers here use the camera the
// surface showed, which they already have. The app's References step is drawn
// at the page's own scale instead, so that one of its px is 0.75 pt on the
// page whatever the sheet size and its marks keep their on-screen size. The
// painter is the one place they become points.
import {
  projectVertices,
  projectViewPoint,
  type CameraUniforms,
  type ProjectedVertices,
} from './webgl/camera.js';
import { buildBsp, traverseBsp, type BspItem, type Vec3 } from './bsp.js';
import { findVisiblePieces, type DrawnPiece } from './hiddenPieces.js';
import { coplanarRuns, outlineOf, sourceFaceGroups, type RunPiece } from './coplanarRuns.js';
import { shadeFor, shownNormal, type Vec3Like } from './shading.js';
import { linesAsLateAsUncovered, type DrawShape } from './lineDrawOrder.js';
import {
  farToNear,
  outside,
  shownPieces,
  shownSpans,
  type FoldedPaper,
  type PaperLine,
  type PaperTriangle,
  type ShownPiece,
  type Span,
} from './shownPaper.js';
import { tiledOutline } from './tiledOutline.js';
import { coveringTriangles, type FoldedOrder } from './foldedOrder.js';
import { EDGE_CODE } from './edgeCodes.js';
import { EDGE_BOUNDARY_A, EDGE_BOUNDARY_B, edgeBoundaryFlags } from './edgeBoundary.js';
import { creaseRunAt, type CreaseRun } from './creaseRuns.js';
import { withVirtualVertices } from './auxOverlay.js';
import { foldEdgesInFrame } from './foldEdges.js';
import {
  CREASE_LIFT,
  collectCreases,
  collectFaces,
  pointBounds,
  screenPoints,
  viewNormal,
  viewPoints,
  type Crease,
  type SvgMeshTopology,
  type Triangle,
} from './projectedMesh.js';

export type ScenePoint = [number, number];

/**
 * What a line is, which is what picks its pen. `'mountain'` / `'valley'` are a
 * line of a crease pattern — a fold, as the mesh and a folded figure emit
 * them. `'diagram-mountain'` / `'diagram-valley'` are an instruction on a
 * diagram step — fold here, this way — drawn in the style's diagram-crease
 * pens; a References step and a Diagram step's annotations emit them.
 * `'diagram-hidden'` is a diagram's hidden line, an edge behind the layers in
 * front of it (the "X-ray" line), drawn in the edge's pen, dotted; only a
 * Diagram step's annotations emit it. `'diagram-mountain-hidden'` /
 * `'diagram-valley-hidden'` are an instruction where it lies behind them, drawn
 * in its own diagram-crease pen, dotted; they emit those too.
 */
export type PaperLineRole =
  | 'edge'
  | 'mountain'
  | 'valley'
  | 'diagram-mountain'
  | 'diagram-valley'
  | 'diagram-hidden'
  | 'diagram-mountain-hidden'
  | 'diagram-valley-hidden'
  | 'aux';

export type PaperSide = 'front' | 'back';

export interface PaperFaceItem {
  kind: 'face';
  /** The source face this piece belongs to; pieces of one face share it. */
  face: number;
  side: PaperSide;
  /**
   * One ring for a simple region; several for a region with holes, or for
   * disjoint pieces of one face drawn as one item — one even-odd set either
   * way, drawn as one even-odd path: a ring inside an odd number of the
   * others is a hole. Every ring is closed, its last point joining its first.
   */
  rings: ScenePoint[][];
  /**
   * The role of the line along every edge of every ring, when the face draws
   * its outline itself: no separate line is emitted for any of those edges, so
   * a drawing editor gets the fill and its outline as one object. Absent, the
   * face draws no outline, and whatever lines bound it are items of their own.
   */
  outline?: PaperLineRole;
  /** The face shader's flat lighting factor; 1 is unlit. */
  shade: number;
  /** No pixel of the page shows this piece — see {@link MeshToPaperSceneOptions.markHidden}. */
  hidden: boolean;
  /** See {@link PaperLineItem.group}. */
  group?: string;
  /**
   * The piece lies where its face's clip reaches: on the positive side of
   * the plane a producer was asked to cut that face at, as the face shader's
   * clipped tint cuts it (a fold's moving side, cut at the fold line). A
   * painter's per-face ink may tint it apart from the rest of its face.
   * Absent on every other piece, and on every scene a file holds.
   */
  clipped?: boolean;
}

export interface PaperLineItem {
  kind: 'line';
  role: PaperLineRole;
  a: ScenePoint;
  b: ScenePoint;
  /**
   * Whether each endpoint should retreat under the style's erode: the line
   * is an aux crease, and the end lies on the sheet boundary or on a fold
   * edge of the layer the line is drawn on. See `edgeBoundaryFlags` for the
   * rule, which the GPU and canvas-2D edge passes read from the same module.
   */
  onBoundary: [boolean, boolean];
  /**
   * The crease this line is a piece of, when the tree cut it: the whole
   * crease's ends in scene px and which of them retreat. Erode is measured on
   * the crease, as the edge shader and the canvas-2D fallback measure it —
   * the crease retreats, and the piece is what is left of it between the cuts
   * — so a piece cut near a flagged end keeps the stub past the pull where its
   * own length would have collapsed it, and a piece that does not own that end
   * still gives up what the pull takes. Absent when the line is the whole
   * crease, whose `a`, `b` and `onBoundary` then say it all.
   */
  whole?: PaperLineWhole;
  /**
   * The crease an aux line is a piece of, seen from `whole`, or from the line
   * where that is absent: how far it goes on past either end, however the paper
   * bends there. A fold drawn in the aux pen (`foldEdgeAngle`) is a piece of
   * the fold. For a producer that knows; absent, the crease is what the
   * scene's lines make up end to end. Never on a line a file holds, which
   * states a crease those lines would not make up as its `whole`.
   */
  run?: CreaseRun;
  /**
   * Whether each end continues into another line of the scene — the rest of
   * its own crease past a cut, or another crease or edge meeting it at a
   * vertex — where the painter joins the two rather than capping the end. A
   * mesh draws a crease as a chain of pieces, and a butt cap at every link
   * left a wedge-shaped gap on the outside of each bend. Absent, both ends are
   * the line's own and take its pen's cap.
   */
  joined?: [boolean, boolean];
  /**
   * Where the painter centres its pen's dash on it: `dot`, on the dot of a
   * pen that has one — a mountain pen's 8:2:1:2 — rather than on its first
   * dash. A short mountain line run on to show its pattern is, where centred
   * on a dash it would put its dot on one of its own ends. Absent, on a dash.
   */
  dashCentre?: 'dot';
  /** The face the line is drawn on, when one is known. */
  face?: number;
  hidden: boolean;
  /**
   * Items that follow one another with the same group are written as one
   * `<g>` with this id, so a drawing editor treats them as one object. A
   * producer makes it unique in its scene, and an XML name.
   */
  group?: string;
}

/** A cut line's whole crease: see {@link PaperLineItem.whole}. */
export interface PaperLineWhole {
  a: ScenePoint;
  b: ScenePoint;
  onBoundary: [boolean, boolean];
}

/**
 * Element markup the painter places on the page as it is: the step diagram's
 * symbols — fold arrows, the turn-over glyph, regions, marks and letters —
 * drawn by the one implementation that draws them on screen rather than by a
 * second copy in the painter. The mesh producer never emits one; the painter
 * wraps it in a group scaled from scene px to the page, in item order, so a
 * producer places it where the symbols belong among the faces and lines.
 */
export interface PaperMarkupItem {
  kind: 'markup';
  /**
   * SVG element markup in scene px, self-contained: every colour and width an
   * attribute, no class or stylesheet reference, since a file carries none.
   */
  svg: string;
  /**
   * What the markup draws inside, in scene px. The painter cannot measure
   * markup, so the producer states it — a scene's `bounds` covers it like any
   * other item's extent.
   */
  bounds: SceneBounds;
  /** Never buried: the symbols are drawn over the paper, not on a layer of it. */
  hidden: false;
}

export type PaperItem = PaperFaceItem | PaperLineItem | PaperMarkupItem;

export interface SceneBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface PaperScene {
  /** Extent of every item, hidden ones included. Zero when there are none. */
  bounds: SceneBounds;
  /** The unfolded sheet's extent in scene px, the unit erode is measured in. */
  sheet: number;
  /** Draw order, back to front. */
  items: PaperItem[];
  /**
   * How many faces the scene leaves out because nothing of them shows. Absent from
   * one that holds its buried faces, marked, and from one read back from a file.
   */
  facesLeftOut?: number;
}

export interface MeshToPaperSceneOptions {
  /** The unfolded sheet's extent, in the world units the positions are in. */
  sheet: number;
  /**
   * Apply the perspective divide. True (the default) matches the WebGL
   * renderer; false matches the orthographic canvas-2D fallback.
   */
  perspective?: boolean;
  /**
   * Whether the page can do without the pieces no pixel of it shows. On by default:
   * they are left out, or marked where the scene is a painter's order. Off, every
   * piece is there and none is marked, so that deleting a face in an editor reveals
   * the one beneath.
   */
  markHidden?: boolean;
  /** Shade faces by their normal against {@link lightDir}. Off gives every face 1. */
  lighting?: boolean;
  /** View-space light direction (x right, y up, z toward the eye). Unlit when absent. */
  lightDir?: Vec3Like;
  /** How much of the shading band the light applies (`shadeFor`'s strength); absent is the full band. */
  lightStrength?: number;
  /**
   * Source face per triangle of `faceIndices`. Absent, triangles joined by a
   * facet edge are one face (`sourceFaceGroups`).
   */
  faceGroups?: ArrayLike<number>;
  /**
   * Which side of the paper each triangle shows, 0 front and 1 back, per
   * triangle of `faceIndices`. Absent, the screen winding decides, as the GPU's
   * `gl_FrontFacing` does.
   */
  sides?: ArrayLike<number>;
  /**
   * Draw order among coplanar triangles, lowest first, per triangle of
   * `faceIndices` — the kernel's stacking within one plane, which the tree
   * cannot recover. See `BspItem.order`.
   */
  order?: ArrayLike<number>;
  /**
   * The same, per edge of `edgeIndices`: where a crease sits among the
   * coplanar faces it is drawn with. Absent, every crease is order 0. Only
   * read with {@link layers}, where a crease shares its plane's node with the
   * faces; otherwise a crease is nudged off its plane and never coplanar.
   */
  edgeOrder?: ArrayLike<number>;
  /**
   * The widest line the painter will draw, in scene px: the stroke the hidden
   * test measures a line by where the tree orders the scene. Defaults to the
   * default edge pen, 0.9 pt at 4/3 px per pt.
   */
  lineWidth?: number;
  /**
   * Treat the mesh's coplanar faces as ordered layers.
   *
   * For a producer whose kernel has already decided which faces share a plane,
   * to its own tolerance, and ordered them there — the 3D folded figure, whose
   * layers are exactly coplanar and every one of which is kept for the
   * painter. The tree's job is then only to order plane against plane, and
   * four things change from the simulator's rule:
   *
   * - the tree is cut in **view** space rather than screen space, where
   *   `coplanarEps` is a distance (see the note on `meshToPaperScene`);
   * - a crease is left exactly in its plane rather than lifted toward the eye
   *   ({@link CREASE_LIFT}), and the tree is given no ink allowance for it, so
   *   it lands in its plane's coplanar node with the faces;
   * - a coplanar node is sorted by {@link order} / {@link edgeOrder} before
   *   kind (`BuildBspOptions.orderBeforeKind`), so a buried layer's creases
   *   are drawn over that layer and under the one that covers it;
   * - `coplanarEps` is the kernel's coplanarity distance, in the world units
   *   the positions are in, rather than the tree's own machine-precision
   *   default, so float rounding cannot split a plane the kernel joined.
   *
   * {@link lineWidth} still measures the hidden test's stroke.
   */
  layers?: { coplanarEps: number };
  /**
   * The layers of the mesh's finished flat fold, to draw it in their order where
   * the paper passes through itself. Read only where buried pieces are marked
   * ({@link markHidden}). Absent, or with too much paper to work out what shows,
   * the nearest shows.
   */
  foldedOrder?: FoldedOrder;
  /** Leave faces out of the scene entirely. On by default. */
  showFaces?: boolean;
  /** Leave lines out of the scene entirely. On by default. */
  showEdges?: boolean;
  /**
   * Degrees a mountain or valley fold has to be folded to (within half a
   * degree, `foldEdgeCosine`) to be drawn as a fold. Short of it, it is an
   * `aux` line that still runs to both its ends, the paper bent along it, and
   * is measured by the fold it is a piece of; and the aux lines meeting it do
   * not stop short of it (`foldEdgesInFrame`). Absent, every fold is a fold
   * however little it is folded.
   * `RenderSettings.foldEdgeAngle` on screen.
   */
  foldEdgeAngle?: number;
}

const DEFAULT_LINE_WIDTH = 1.2;

const NO_BOUNDS: SceneBounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };

/**
 * How near a plane a crease may run, in scene px, without the tree cutting it
 * there. A crease lies in the planes of its own faces and close to many others,
 * and cutting it at every graze leaves hundreds of slivers. It stays far under
 * any pen, because a crease left whole is drawn in front of the plane: allowed
 * its own ink's width, a line on a buried layer showed along the edge of the
 * layer over it.
 */
const CREASE_GRAZE_PX = 0.01;

/**
 * About one step of the GPU's depth buffer, as a share of the camera's depth range:
 * lines no further apart than that are at one depth.
 */
const DEPTH_STEP = 2 ** -23;

/**
 * The scene a mesh makes at a camera.
 *
 * Usually only what shows of it (`shownPaper.ts`): each face's visible part, then
 * the lines, with the hidden stretches of those kept and marked. A scene that keeps
 * buried paper, or whose layers have an order ({@link
 * MeshToPaperSceneOptions.layers}), needs every piece in painter's order, which a
 * tree finds by cutting them (`bsp.ts`); so does one with too much paper to work
 * out what shows. There hidden pieces are marked in place, and each face's pieces
 * put back together where the order allows.
 *
 * Both work in *screen* space, with a third axis that keeps flat paper flat there
 * (`screenDepth`) — the space the GPU depth-tests in. Plain view depth will not
 * do: a tilted face bulges in it between its corners, so a line drawn on a layer
 * behind came out over the paper in front.
 *
 * Except under `layers`, where the tree cuts in view space: the kernel's
 * `coplanarEps` is a distance there and the eye is a real point. A cut point
 * projects onto the straight screen segment, the projection being central.
 */
export function meshToPaperScene(
  positions: Float32Array,
  topology: SvgMeshTopology,
  camera: CameraUniforms,
  options: MeshToPaperSceneOptions
): PaperScene {
  const sheet = options.sheet * camera.scale;
  const lineWidth = Math.max(0, options.lineWidth ?? DEFAULT_LINE_WIDTH);
  const layers = options.layers;
  const perspective = options.perspective ?? true;
  const projected = projectVertices(withVirtualVertices(positions, topology.virtual), camera, {
    perspective,
  });
  // Where the tree cuts: see the note above. Under `layers` a crease has no
  // lift — it belongs to a layer of the plane it lies in, and its order there
  // says which.
  const cutPoints = (indices: readonly number[], crease: boolean): Vec3[] =>
    layers
      ? viewPoints(projected, indices)
      : screenPoints(projected, indices, camera, {
          perspective,
          lift: crease ? CREASE_LIFT * camera.depthRange : 0,
        });
  const toScreen = (point: Vec3): ScenePoint =>
    layers ? projectViewPoint(point, camera, perspective) : [point[0], point[1]];
  // Collected even when faces are not drawn: they are what tells a line which
  // face it is drawn on.
  const triangles = collectFaces(topology, projected);
  // The ends that erode with every fold an edge; and, when a fold is one only
  // past an angle, what each edge draws as in this frame.
  const everyFold = edgeBoundaryFlags(topology, projected.count);
  const frame =
    options.foldEdgeAngle === undefined
      ? null
      : foldEdgesInFrame(topology, positions, options.foldEdgeAngle, everyFold);
  const creases =
    options.showEdges === false
      ? []
      : collectCreases(
          frame ? { ...topology, edgeAssignments: frame.codes } : topology,
          projected,
          (code) => code <= EDGE_CODE.aux
        );
  const attributes = triangleAttributes(triangles, topology, projected, options);
  const owners = creaseOwners(creases, triangles, topology.edgeTriangles);
  const faceOfLine = lineFaces(owners, triangles, attributes);
  const boundary = frame?.flags ?? everyFold;
  // The crease each aux line is a piece of, where the topology states them: in
  // a frame that draws a fold as one only past an angle, a fold short of it is
  // measured by its fold, and an aux crease's ends retreat as the frame's
  // outline says.
  const lineRuns = frame
    ? topology.auxRuns || topology.foldRuns
      ? frame.runs
      : undefined
    : topology.auxRuns;
  // How many drawn lines end at each vertex: an end another one shares is a
  // joint, not an end of the line.
  const linesAt = new Uint32Array(projected.count);
  for (const crease of creases) {
    linesAt[crease.from] = (linesAt[crease.from] ?? 0) + 1;
    linesAt[crease.to] = (linesAt[crease.to] ?? 0) + 1;
  }

  /** A piece of a crease between two points of it, `vertexAt` placing the crease's own ends. */
  const pieceOf =
    (vertexAt: (vertex: number) => Vec3, carriesOn: boolean) =>
    (index: number, ends: readonly Vec3[], hidden: boolean): PaperLineItem =>
      lineItem(creases[index]!, ends, vertexAt, toScreen, {
        hidden,
        carriesOn,
        boundary,
        auxRuns: lineRuns,
        linesAt,
        face: faceOfLine[index],
      });

  // No buried paper to keep, and no layers the caller has ordered.
  if (!layers && !options.order && options.markHidden !== false && options.showFaces !== false) {
    const place = (vertex: number): Vec3 => cutPoints([vertex], false)[0]!;
    const paper: FoldedPaper = {
      triangles: triangles.map(({ a, b, c }): PaperTriangle => [place(a), place(b), place(c)]),
      covering: options.foldedOrder
        ? coveringTriangles(options.foldedOrder, triangles, {
            positions,
            faceIndices: topology.faceIndices,
          })
        : triangles.map(() => []),
    };
    const lines = creases.map(({ from, to }, index): PaperLine => ({
      a: place(from),
      b: place(to),
      on: owners[index]!,
    }));
    const faces = shownFaces(paper, triangles, attributes);
    if (faces) {
      const spans = shownSpans(lines, paper, CREASE_LIFT * camera.depthRange);
      const points = [...paper.triangles, ...lines.map(({ a, b }) => [a, b])];
      return {
        bounds: pointBounds(points.map((ends) => ends.map(toScreen))) ?? NO_BOUNDS,
        sheet,
        items: withLines(
          faces,
          lines,
          spans,
          pieceOf(place, false),
          DEPTH_STEP * camera.depthRange
        ),
        facesLeftOut: facesOf(attributes) - facesOf(faces),
      };
    }
  }

  const items: BspItem[] = [];
  if (options.showFaces !== false) {
    triangles.forEach((triangle, index) => {
      items.push({
        kind: 0,
        ref: index,
        order: options.order?.[triangle.source],
        points: cutPoints([triangle.a, triangle.b, triangle.c], false),
      });
    });
  }
  creases.forEach((crease, index) => {
    items.push({
      kind: 1,
      ref: index,
      order: layers ? options.edgeOrder?.[crease.edge] : undefined,
      points: cutPoints([crease.from, crease.to], true),
    });
  });
  // In screen space depth is a plain comparison, so the view is orthographic
  // and the eye sits infinitely far along +depth (nearer = larger depth). In
  // view space the eye is where the shader puts it, at `camDist` along +depth,
  // or as far as the orthographic fallback's.
  const eye: Vec3 = [0, 0, layers && perspective ? camera.camDist : Number.MAX_SAFE_INTEGER];
  const tree = layers
    ? buildBsp(items, { edgeInk: 0, eye, coplanarEps: layers.coplanarEps, orderBeforeKind: true })
    : buildBsp(items, { edgeInk: CREASE_GRAZE_PX, eye });
  const traversed = traverseBsp(tree, eye);
  // Under `layers` a crease first follows its own face's piece. Then every
  // line is drawn as late as nothing covers it, as the GPU draws its creases
  // after the paper (see `lineDrawOrder.ts`) — except that under `layers` a
  // line stays under every face parallel to its own (the triangles it lies
  // on, `creaseOwners`): a plane's stack of layers lies exactly over itself,
  // so a line on a buried layer touches the faces that bury it without being
  // covered by them, and only the kernel's order (or, a hair apart, the
  // tree's) says which is on top. Past the faces of other planes — across a
  // bend, or meeting it at a vertex — it goes as in a simulated mesh, which
  // has no such stacks.
  const ordered = (
    layers
      ? creasesAfterOwnFace(
          traversed,
          {
            faceOf: (piece) => attributes[piece.ref]!.face,
            ownersOf: (crease) => owners[crease.ref]!,
          },
          layers.coplanarEps
        )
      : traversed
  ).map((item) => ({ item, screen: item.points.map(toScreen) }));
  const normals = triangleNormals(triangles, projected);
  const pieces = linesAsLateAsUncovered(
    ordered,
    ({ item, screen }): DrawShape =>
      item.kind === 1
        ? {
            kind: 'line',
            a: screen[0]!,
            b: screen[1]!,
            // Under `layers` the kernel's order says what lies over what.
            under: !layers && creases[item.ref]!.assignment === EDGE_CODE.aux,
          }
        : { kind: 'face', rings: [screen], group: attributes[item.ref]!.face },
    {
      // The widest pen, which is wider than the seam: a face no nearer a line
      // than that reaches none of its ink, and the line can go before it
      // without splitting the face it is a piece of.
      reach: lineWidth,
      ...(layers
        ? {
            stays: (line, face) =>
              owners[ordered[line]!.item.ref]!.some((owner) =>
                normals.parallel(owner, ordered[face]!.item.ref)
              ),
          }
        : {}),
    }
  );
  // A vertex where the tree cut — what an uncut end of a crease piece still
  // carries verbatim, whichever space the cut was made in.
  const pieceAt = pieceOf((vertex) => cutPoints([vertex], true)[0]!, true);
  const bounds = pointBounds(pieces.map((piece) => piece.screen));
  if (!bounds) return { bounds: NO_BOUNDS, sheet, items: [] };

  // The order says what covers what; it does not say what survives. Sampled on
  // the pieces rather than on merged outlines, because the test reads better on
  // small pieces than on one big shape — the same reason the cull used to come
  // before the merge when it deleted rather than marked.
  const hidden =
    options.markHidden === false
      ? null
      : findVisiblePieces(
          pieces.map(({ item, screen }): DrawnPiece => ({
            points: screen,
            strokeWidth: item.kind === 1 ? lineWidth : 0,
          })),
          {
            minX: bounds.minX - lineWidth,
            minY: bounds.minY - lineWidth,
            width: bounds.maxX - bounds.minX + lineWidth * 2,
            height: bounds.maxY - bounds.minY + lineWidth * 2,
          }
        ).map((visible) => !visible);

  // Merge only among the pieces that show. A hidden piece between two visible
  // pieces of one face used to be deleted, leaving them adjacent; here it stays,
  // and the merged face is emitted where the run's *last* piece stood, so the
  // hidden piece still precedes everything that covered it. On the page nothing
  // changes — every piece that hid the buried one is still drawn after it — but
  // a painter that keeps buried faces promises that deleting a cover reveals
  // what the tree put beneath it, and a run's earlier pieces have moved past
  // the buried piece. That is harmless for a buried piece of the run's own
  // face, which tiles the same plane and overlaps none of it, and for one that
  // lies off to the side; a run is cut where a buried piece of another face,
  // or a buried line, overlaps what the run has gathered so far — see
  // `splitAtBuried`.
  const survivors: number[] = [];
  pieces.forEach((_, index) => {
    if (!hidden?.[index]) survivors.push(index);
  });
  const runPieces: RunPiece[] = survivors.map((index) => {
    const { item, screen } = pieces[index]!;
    const face = item.kind === 0 ? attributes[item.ref]! : null;
    return {
      // A line never merges, and neither does a face whose group is missing.
      group: face ? face.face : -1,
      // Compared, not assumed equal from the face.
      fill: face ? fillOf(face) : '',
      points: screen,
    };
  });
  const merged = new Map<number, PaperFaceItem>();
  const absorbed = new Set<number>();
  const pieceBounds = pieces.map(({ screen }) => pointBounds([screen]));
  const buriedOverlaps = (index: number, group: number, extent: SceneBounds): boolean => {
    const { item } = pieces[index]!;
    if (item.kind === 0 && attributes[item.ref]!.face === group) return false;
    const box = pieceBounds[index];
    return (
      box !== null &&
      box.minX <= extent.maxX &&
      box.maxX >= extent.minX &&
      box.minY <= extent.maxY &&
      box.maxY >= extent.minY
    );
  };
  const runs: Array<[number, number]> = [];
  for (const run of coplanarRuns(runPieces)) {
    runs.push(...splitAtBuried(run, survivors, runPieces, pieceBounds, buriedOverlaps));
  }
  for (const [start, end] of runs) {
    const rings = outlineOf(runPieces.slice(start, end).map((piece) => piece.points));
    // Null means the run does not resolve to closed loops, so it goes out as
    // the pieces it already is.
    if (!rings) continue;
    for (let i = start; i < end; i += 1) absorbed.add(survivors[i]!);
    const first = pieces[survivors[start]!]!.item;
    merged.set(
      survivors[end - 1]!,
      faceItem(
        attributes[first.ref]!,
        rings.map((ring) => ring.map(([x, y]): ScenePoint => [x, y])),
        false
      )
    );
  }

  const out: PaperItem[] = [];
  pieces.forEach(({ item, screen }, index) => {
    const replacement = merged.get(index);
    if (replacement) {
      out.push(replacement);
      return;
    }
    if (absorbed.has(index)) return;
    const isHidden = hidden?.[index] ?? false;
    if (item.kind === 0) {
      out.push(faceItem(attributes[item.ref]!, [screen], isHidden));
      return;
    }
    out.push(pieceAt(item.ref, item.points, isHidden));
  });

  return { bounds, sheet, items: out };
}

/**
 * A simulated mesh's scene with every line drawn as late as nothing covers
 * it, and its aux lines under the others they land among, as
 * {@link meshToPaperScene} draws them now: for a scene stored before it did,
 * whose faces still paint over the lines they only touch. Its faces are read as
 * the merged rings they are now, and its markup keeps its place, with no line
 * moved past it. A line such a capture marked buried and dropped, under another
 * line or under the faces it ran between, stays gone.
 */
export function withLinesDrawnLate(scene: PaperScene): PaperScene {
  const items = linesAsLateAsUncovered(scene.items, (item): DrawShape => {
    switch (item.kind) {
      case 'line':
        return { kind: 'line', a: item.a, b: item.b, under: item.role === 'aux' };
      case 'face':
        return { kind: 'face', rings: item.rings };
      default:
        return { kind: 'fixed' };
    }
  });
  return { ...scene, items };
}

/**
 * Each crease moved to follow the piece of its own triangle, where the tree
 * drew that piece after it. Everything else keeps its order.
 *
 * A crease on the line where two planes meet is coplanar with both, and the
 * tree files it under whichever plane's node it reaches first. Filed under the
 * neighbour's, it is drawn before its own face, whose antialiased edge then
 * covers half its ink — the thin-line fault the GPU avoids by drawing each
 * plane's creases after that plane's paper. Its own triangle is one it lies on
 * (`creaseOwners`) — by index, not position: a buried layer's crease sits at
 * the same coordinates as the layer over it, and must not follow that one —
 * and the piece of it the crease lies on is the piece that still holds
 * both endpoints, since a cut leaves the same crossing on the face's edge as
 * on the crease. The crease goes after that piece's run of its face, so a
 * face's pieces stay consecutive for the merge, and lands over nothing the
 * piece itself is not over — the piece being nearer than everything the tree
 * drew between.
 */
function creasesAfterOwnFace(
  pieces: readonly BspItem[],
  mesh: {
    /** The source face of a face piece. */
    faceOf: (piece: BspItem) => number;
    /** The triangles (face `ref`s) a crease piece lies on: see `creaseOwners`. */
    ownersOf: (crease: BspItem) => readonly number[];
  },
  eps: number
): BspItem[] {
  const near = (a: Vec3, b: Vec3): boolean =>
    Math.abs(a[0] - b[0]) <= eps && Math.abs(a[1] - b[1]) <= eps && Math.abs(a[2] - b[2]) <= eps;
  const holds = (piece: BspItem, point: Vec3): boolean =>
    piece.points.some((vertex) => near(vertex, point));
  // Indexed once rather than scanned per crease: a crease the tree already
  // drew after its own face has no piece to find, and scanning to the end for
  // every such crease made this pass quadratic in the pieces — seconds on a
  // deep figure, where the tree itself takes milliseconds.
  /** Where each triangle's pieces stand, in draw order. */
  const piecesOf = new Map<number, number[]>();
  /** Per face piece, the last index of the run of its face's pieces it belongs to. */
  const runEnd = new Int32Array(pieces.length);
  pieces.forEach((piece, index) => {
    if (piece.kind !== 0) return;
    const list = piecesOf.get(piece.ref);
    if (list) list.push(index);
    else piecesOf.set(piece.ref, [index]);
  });
  for (let index = pieces.length - 1; index >= 0; index -= 1) {
    const piece = pieces[index]!;
    if (piece.kind !== 0) continue;
    const next = pieces[index + 1];
    const continues = next && next.kind === 0 && mesh.faceOf(next) === mesh.faceOf(piece);
    runEnd[index] = continues ? runEnd[index + 1]! : index;
  }
  /** Index of the piece each moved crease follows. */
  const after = new Map<number, number>();
  pieces.forEach((piece, index) => {
    if (piece.kind !== 1) return;
    const [a, b] = piece.points;
    if (!a || !b) return;
    let first: number | undefined;
    for (const ref of mesh.ownersOf(piece)) {
      for (const j of piecesOf.get(ref) ?? []) {
        if (j <= index || (first !== undefined && j >= first)) continue;
        const candidate = pieces[j]!;
        if (!holds(candidate, a) || !holds(candidate, b)) continue;
        first = j;
        break;
      }
    }
    if (first !== undefined) after.set(index, runEnd[first]!);
  });
  if (after.size === 0) return pieces.slice();

  const moved = new Map<number, BspItem[]>();
  for (const [crease, target] of after) {
    const list = moved.get(target) ?? [];
    list.push(pieces[crease]!);
    moved.set(target, list);
  }
  const out: BspItem[] = [];
  pieces.forEach((piece, index) => {
    if (!after.has(index)) out.push(piece);
    const following = moved.get(index);
    if (following) out.push(...following);
  });
  return out;
}

/**
 * How far from parallel two triangles may be and still be one stack's, in
 * radians: far past float rounding and the kernel's own angle tolerance
 * (1e-7), and far below any fold a picture shows as a bend.
 */
const PARALLEL_RADIANS = 1e-3;

/**
 * Whether two triangles lie in parallel planes, by their view-space normals —
 * whole triangles rather than the pieces the tree cut, which can be slivers
 * with no steady plane of their own. Read once per triangle.
 */
function triangleNormals(
  triangles: readonly Triangle[],
  projected: ProjectedVertices
): { parallel: (a: number, b: number) => boolean } {
  const unit = new Map<number, Vec3 | null>();
  const normalOf = (index: number): Vec3 | null => {
    if (unit.has(index)) return unit.get(index)!;
    const triangle = triangles[index];
    let normal: Vec3 | null = null;
    if (triangle) {
      const [x, y, z] = viewNormal(triangle, projected);
      const length = Math.hypot(x, y, z);
      if (length > 0) normal = [x / length, y / length, z / length];
    }
    unit.set(index, normal);
    return normal;
  };
  const cos = Math.cos(PARALLEL_RADIANS);
  return {
    parallel(a, b) {
      const u = normalOf(a);
      const v = normalOf(b);
      return u !== null && v !== null && Math.abs(u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) >= cos;
    },
  };
}

/**
 * A run of survivors, cut wherever a buried piece that sits between two of its
 * pieces overlaps the pieces gathered before it. Each half still merges and is
 * emitted at its own last piece, so no piece of the run moves past a buried
 * piece it could hide. The overlap test is by bounding box — conservative, so
 * it only ever leaves a face in more pieces than necessary — and a buried piece
 * of the run's own face never cuts it: the pieces of one face tile a plane and
 * cannot cover each other.
 */
function splitAtBuried(
  [start, end]: readonly [number, number],
  survivors: readonly number[],
  runPieces: readonly RunPiece[],
  pieceBounds: ReadonlyArray<SceneBounds | null>,
  buriedOverlaps: (index: number, group: number, extent: SceneBounds) => boolean
): Array<[number, number]> {
  const group = runPieces[start]!.group;
  const runs: Array<[number, number]> = [];
  let runStart = start;
  let extent: SceneBounds | null = null;
  for (let i = start; i < end; i += 1) {
    if (extent !== null) {
      let cut = false;
      for (let buried = survivors[i - 1]! + 1; buried < survivors[i]! && !cut; buried += 1) {
        cut = buriedOverlaps(buried, group, extent);
      }
      if (cut) {
        if (i - runStart > 1) runs.push([runStart, i]);
        runStart = i;
        extent = null;
      }
    }
    const box = pieceBounds[survivors[i]!];
    if (!box) continue;
    extent = extent
      ? {
          minX: Math.min(extent.minX, box.minX),
          minY: Math.min(extent.minY, box.minY),
          maxX: Math.max(extent.maxX, box.maxX),
          maxY: Math.max(extent.maxY, box.maxY),
        }
      : box;
  }
  if (end - runStart > 1) runs.push([runStart, end]);
  return runs;
}

interface TriangleAttributes {
  face: number;
  side: PaperSide;
  shade: number;
}

/** How a triangle is filled: two of one face shade alike up to rounding, which this takes away. */
function fillOf({ side, shade }: TriangleAttributes): string {
  return `${side}:${shade.toFixed(3)}`;
}

/** What every piece of a triangle inherits: its face, its side and its shade. */
function triangleAttributes(
  triangles: readonly Triangle[],
  topology: SvgMeshTopology,
  projected: ProjectedVertices,
  options: MeshToPaperSceneOptions
): TriangleAttributes[] {
  const groups = options.faceGroups ?? sourceFaceGroups(topology);
  const lightDir = options.lighting ? options.lightDir : undefined;
  return triangles.map((triangle) => ({
    face: groups[triangle.source] ?? -1,
    // The kernel knows which side of the paper a face shows; the simulator
    // does not, and reads it off the screen winding as `gl_FrontFacing` does.
    side: options.sides
      ? options.sides[triangle.source] === 1
        ? 'back'
        : 'front'
      : triangle.winding >= 0
        ? 'front'
        : 'back',
    shade: lightDir
      ? shadeFor(
          shownNormal(viewNormal(triangle, projected), triangle.winding),
          lightDir,
          options.lightStrength
        )
      : 1,
  }));
}

/**
 * The faces of a picture that keeps no buried paper, far to near: what shows of each
 * as one item, however many pieces it is in, apart where its shade changes. Null
 * where the paper is too much to work out.
 */
function shownFaces(
  paper: FoldedPaper,
  triangles: readonly Triangle[],
  attributes: readonly TriangleAttributes[]
): PaperFaceItem[] | null {
  const pieces = shownPieces(paper);
  if (!pieces) return null;
  pieces.sort((l, r) => triangles[l.triangle]!.depth - triangles[r.triangle]!.depth);
  const faces = new Map<string, { own: TriangleAttributes; polygons: ShownPiece['polygon'][] }>();
  for (const { triangle, polygon } of pieces) {
    const own = attributes[triangle]!;
    const key = `${own.face}:${fillOf(own)}`;
    const face = faces.get(key);
    if (face) face.polygons.push(polygon);
    else faces.set(key, { own, polygons: [polygon] });
  }
  return [...faces.values()].flatMap(({ own, polygons }) => {
    const rings = tiledOutline(polygons).map((ring) => ring.map(([x, y]): ScenePoint => [x, y]));
    return rings.length > 0 ? [faceItem(own, rings, false)] : [];
  });
}

/** How many source faces these are of. */
function facesOf(of: ReadonlyArray<{ face: number }>): number {
  return new Set(of.map(({ face }) => face)).size;
}

/**
 * The lines of such a picture among its faces: over them what shows of each, far to
 * near ({@link farToNear}) but the aux lines under the rest as the GPU draws them, and
 * first of all what does not show, marked.
 */
function withLines(
  faces: readonly PaperFaceItem[],
  lines: readonly PaperLine[],
  spans: readonly (readonly Span[])[],
  pieceAt: (index: number, ends: readonly Vec3[], hidden: boolean) => PaperLineItem,
  tie: number
): PaperItem[] {
  const pieces = (of: (index: number) => readonly Span[], hidden: boolean) =>
    lines.flatMap((line, index) =>
      of(index).map((span) => {
        const [a, b] = stretchOf(line, span);
        const item = pieceAt(index, [a, b], hidden);
        return { a, b, pen: item.role, item };
      })
    );
  const itemOf = ({ item }: { item: PaperLineItem }) => item;
  const shown = pieces((index) => spans[index]!, false);
  const aux = shown.filter(({ pen }) => pen === 'aux');
  const rest = shown.filter(({ pen }) => pen !== 'aux');
  return [
    ...pieces((index) => outside(spans[index]!), true).map(itemOf),
    ...faces,
    ...[...aux, ...farToNear(rest, tie)].map(itemOf),
  ];
}

/** A stretch of a line: its own end, to the bit, where it runs to one. */
function stretchOf({ a, b }: PaperLine, [from, to]: Span): [Vec3, Vec3] {
  const at = (t: number): Vec3 =>
    t === 0
      ? a
      : t === 1
        ? b
        : [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  return [at(from), at(to)];
}

/** The triangles on each edge, keyed by the edge's vertex pair. */
function trianglesByEdge(triangles: readonly Triangle[]): Map<string, number[]> {
  const byEdge = new Map<string, number[]>();
  triangles.forEach((triangle, index) => {
    for (const [from, to] of [
      [triangle.a, triangle.b],
      [triangle.b, triangle.c],
      [triangle.c, triangle.a],
    ] as const) {
      const key = vertexKey(from, to);
      const list = byEdge.get(key);
      if (list) list.push(index);
      else byEdge.set(key, [index]);
    }
  });
  return byEdge;
}

/**
 * The drawn triangles each crease lies on, index-aligned with `creases`: the
 * ones that share its edge or, for a line on ends of its own, the one recorded
 * for it (`edgeTriangles`). Empty for an edge no drawn triangle owns: under
 * `layers`, only a face that covers such a line keeps it under.
 */
function creaseOwners(
  creases: readonly Crease[],
  triangles: readonly Triangle[],
  edgeTriangles: ArrayLike<number> | undefined
): ReadonlyArray<readonly number[]> {
  const byEdge = trianglesByEdge(triangles);
  const collected = new Map<number, number>();
  if (edgeTriangles) triangles.forEach((triangle, index) => collected.set(triangle.source, index));
  return creases.map((crease) => {
    const own = edgeTriangles?.[crease.edge] ?? -1;
    if (own < 0) return byEdge.get(vertexKey(crease.from, crease.to)) ?? [];
    const index = collected.get(own);
    return index === undefined ? [] : [index];
  });
}

/**
 * The face each crease is drawn on: of the triangles it lies on, the one
 * nearer the eye — the face whose edge the line is painted over, since the
 * line is nudged toward the eye past it. Undefined for an edge no drawn
 * triangle owns. Index-aligned with `owners`.
 */
function lineFaces(
  owners: ReadonlyArray<readonly number[]>,
  triangles: readonly Triangle[],
  attributes: readonly TriangleAttributes[]
): Array<number | undefined> {
  return owners.map((list) => {
    let nearest: { depth: number; face: number } | undefined;
    for (const index of list) {
      const depth = triangles[index]!.depth;
      if (!nearest || depth > nearest.depth) nearest = { depth, face: attributes[index]!.face };
    }
    return nearest?.face;
  });
}

function vertexKey(from: number, to: number): string {
  return from < to ? `${from}_${to}` : `${to}_${from}`;
}

function faceItem(
  attributes: TriangleAttributes,
  rings: ScenePoint[][],
  hidden: boolean
): PaperFaceItem {
  return {
    kind: 'face',
    face: attributes.face,
    side: attributes.side,
    rings,
    shade: attributes.shade,
    hidden,
  };
}

function lineItem(
  crease: Crease,
  cut: readonly Vec3[],
  vertexAt: (vertex: number) => Vec3,
  toScreen: (point: Vec3) => ScenePoint,
  {
    hidden,
    carriesOn,
    boundary,
    auxRuns,
    linesAt,
    face,
  }: {
    hidden: boolean;
    /** Whether another piece of the crease is drawn on from an end that is not the crease's own. */
    carriesOn: boolean;
    boundary: Uint8Array;
    auxRuns: Float32Array | undefined;
    linesAt: Uint32Array;
    face: number | undefined;
  }
): PaperLineItem {
  const role = roleOf(crease.assignment);
  // A cut leaves a piece ending mid-crease; that end is nobody's boundary, or
  // erode would open a gap where the two pieces meet. An end is the crease's
  // own only when it still carries the vertex's position in the space the tree
  // cut in, which the tree keeps verbatim for an uncut end. Not on the page:
  // under `layers` a vertex's page position is its float32 view position
  // projected, while `projected.screen` holds the projection of the float64
  // view rounded to float32, and the two differ in their last bits at any
  // real camera.
  const own = (end: 0 | 1, vertex: number) => {
    const point = cut[end]!;
    const at = vertexAt(vertex);
    return point[0] === at[0] && point[1] === at[1] && point[2] === at[2];
  };
  const flags = boundary[crease.edge] ?? 0;
  const onBoundary: [boolean, boolean] = [
    (flags & EDGE_BOUNDARY_A) !== 0,
    (flags & EDGE_BOUNDARY_B) !== 0,
  ];
  const ownsA = own(0, crease.from);
  const ownsB = own(1, crease.to);
  // A cut piece carries the crease it was cut from, for the painter to erode
  // the crease rather than the piece. Both ends project onto the straight
  // screen segment the piece lies on — a central projection keeps a line
  // straight — so the piece is a span of it.
  const whole: PaperLineWhole | undefined =
    ownsA && ownsB
      ? undefined
      : { a: toScreen(vertexAt(crease.from)), b: toScreen(vertexAt(crease.to)), onBoundary };
  // A vertex is a joint when another drawn line ends there too.
  const joinedAt = (owns: boolean, vertex: number) =>
    owns ? (linesAt[vertex] ?? 0) > 1 : carriesOn;
  const joined: [boolean, boolean] = [joinedAt(ownsA, crease.from), joinedAt(ownsB, crease.to)];
  return {
    kind: 'line',
    role,
    a: toScreen(cut[0]!),
    b: toScreen(cut[1]!),
    onBoundary: [ownsA && onBoundary[0], ownsB && onBoundary[1]],
    ...(whole ? { whole } : {}),
    ...(auxRuns && role === 'aux' ? { run: creaseRunAt(auxRuns, crease.edge) } : {}),
    ...(joined[0] || joined[1] ? { joined } : {}),
    ...(face === undefined ? {} : { face }),
    hidden,
  };
}

function roleOf(code: number): PaperLineRole {
  switch (code) {
    case EDGE_CODE.mountain:
      return 'mountain';
    case EDGE_CODE.valley:
      return 'valley';
    case EDGE_CODE.aux:
      return 'aux';
    default:
      return 'edge';
  }
}
