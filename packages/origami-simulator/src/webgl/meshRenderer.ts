// Draws the folded mesh straight from the solver's position texture.
//
// This is the zero-readback render path: `drawElements` with the face index
// buffer, and the vertex shader `texelFetch`es the vertex position from the
// solver's `u_lastPosition` (+ `u_originalPosition`) using `gl_VertexID`, which
// under WebGL2 `drawElements` is the vertex index from the element buffer. So
// positions never leave the GPU -- no readback, no upload.
//
// The projection is the exact orbit projection the canvas-2D renderer used (see
// camera.ts), so the WebGL output matches what users already see. Faces are
// depth-tested (no painter's sort), two-tone via `gl_FrontFacing`, flat-lit from
// the screen-space derivative of view position. Edges are a `LINES` pass.
import type { GlCore } from './glCore.js';
import { sheetExtent, type CameraUniforms, type Mat3 } from './camera.js';
import type { FoldAssignment } from '../types.js';
import { trianglesBesideEdges } from '../edgeBeside.js';
import type { FoldedOrder } from '../foldedOrder.js';
import { orderedMesh } from '../orderedMesh.js';
import { SHADE_GLSL, shadeStrength } from '../shading.js';
import { EDGE_CODE } from '../edgeCodes.js';
import { AUX_END_ON_OUTLINE_RELATIVE, auxEndsOnOutline } from '../edgeBoundary.js';
import {
  CREASE_RUN_STRIDE,
  CREASE_STRAIGHT_RELATIVE,
  edgeCreaseRuns,
  meshAuxCreases,
  meshFoldRuns,
  shortestAuxCrease,
} from '../creaseRuns.js';
import { withVirtualVertices, type AuxOverlay, type VirtualVertices } from '../auxOverlay.js';
import { foldEdgeCosine, foldEdgeTables, foldEdgeTexels, foldRows } from '../foldEdges.js';
import {
  assertNoOpenDrawBatch,
  drawBatchState,
  restoreRestState,
  type DrawBatchState,
  type DrawStateGl,
} from './drawBatchState.js';
import { OrderedDraw } from './orderedDraw.js';
import { COVER_GLSL, deletePaperTable, uploadPaperTable, type PaperTable } from './paperTable.js';
import { LOOK_FRAG, LOOK_VERT, SEEN_LINES, SeenPaper } from './seenPaper.js';
import { NODES_GLSL, VIEW_GLSL } from './viewGlsl.js';

export interface MeshTopology {
  /** Triangle vertex indices, 3 per face. */
  faceIndices: Uint32Array;
  /** Edge vertex indices, 2 per edge. */
  edgeIndices: Uint32Array;
  /**
   * Per-edge fold assignment as an {@link EDGE_CODE}: 0=B(order), 1=M, 2=V,
   * 3=aux (a source `F` edge), 4=facet (a triangulation diagonal). Drives crease
   * colour so mountains and valleys read distinctly; the edge pass draws 0..2
   * always and 3 when {@link RenderSettings.showAux} asks for it.
   */
  edgeAssignments: Uint8Array;
  /**
   * Ends of aux creases that lie on their layer's outline though no outline
   * edge shares the vertex, for erode — see `EdgeBoundaryTopology.auxEnds`.
   */
  auxEnds?: Uint8Array;
  /**
   * The crease each aux edge is a piece of, for erode and for the shortest
   * crease drawn — see `EdgeBoundaryTopology.auxRuns`.
   */
  auxRuns?: Float32Array;
  /**
   * Where each aux edge's crease ends, for a frame that draws a fold as one
   * only past an angle — see `EdgeBoundaryTopology.auxRunEnds`.
   */
  auxRunEnds?: Int32Array;
  /**
   * The fold each fold edge is a piece of, for such a frame's shortest line
   * drawn in the aux pen — see `EdgeBoundaryTopology.foldRuns`.
   */
  foldRuns?: Float32Array;
  /**
   * Aux lines drawn on the paper (`auxOverlay`): their ends, placed in
   * triangles. Edge indices at or past `virtual.start` name these rather than
   * a node, so a renderer places them from the nodes' positions
   * (`withVirtualVertices`). Absent on a mesh with none.
   */
  virtual?: VirtualVertices;
  /**
   * Per edge, the triangle a drawn-on aux line lies on — one of them, for a
   * line across several of one face's; -1 for the mesh's own edges.
   */
  edgeTriangles?: Int32Array;
  /**
   * Per edge, a vertex of its own paper and one of the paper across it, or -1
   * for none; 2 per edge. Each half of the edge's ribbon then lies on the paper
   * on its side. Absent, the ribbon stands square to the eye, and paper that
   * rises toward the eye covers its half of the line.
   */
  edgeBeside?: Int32Array;
  /**
   * With {@link edgeBeside}, 1 per edge whose line the paper across it draws
   * too. Each of the two then draws the half on its own paper, and one of them
   * what lies past both, so a line thin enough to be see-through is no darker
   * for being drawn twice.
   */
  edgeTwice?: Uint8Array;
  /** Square texture edge length the solver packs vertices into. */
  textureDim: number;
  /**
   * A second list of triangles over the same vertices, drawn a run at a time
   * by {@link MeshDrawOptions.maskRange}: triangles of {@link faceIndices}
   * copied so that a set of them scattered through it is one run here, and
   * draws in one call. A spatial figure's stencil masks are such sets
   * (`apps/web/src/paper3d/spatialMaskCopy.ts`). Absent or empty: none.
   */
  maskIndices?: Uint32Array;
}

/**
 * Dash patterns by crease kind. A pattern is alternating on/off runs in device
 * pixels — the same shape `CanvasRenderingContext2D.setLineDash` and SVG's
 * `stroke-dasharray` take, and the same values Oriedita uses.
 */
export interface CreaseDash {
  border: readonly number[] | null;
  mountain: readonly number[] | null;
  valley: readonly number[] | null;
  /** The auxiliary crease pen's pattern; absent or null is solid. */
  aux?: readonly number[] | null;
}

/** Longest pattern the edge shader can hold, which bounds its uniform array. */
export const MAX_DASH_RUNS = 6;

/**
 * Crease kinds the edge shader draws, each at its own dash and width, indexed
 * by code: border, mountain, valley, aux.
 */
export const DASH_KINDS = 4;

/**
 * Where an edge of `lengthPx` starts in a packed dash pattern so the pattern is
 * centred on it — the middle of the first ink run at the edge's midpoint — as
 * the edge vertex shader's `dashPhase` computes it. The vector painter centres
 * its `stroke-dashoffset` by the same rule, which is what makes a dashed fold
 * look the same at both ends on screen and in the file.
 */
export function dashPhasePx(pattern: readonly number[] | null, lengthPx: number): number {
  if (!pattern || pattern.length === 0) return 0;
  const runs = pattern.length % 2 === 0 ? pattern : [...pattern, ...pattern];
  const total = runs.slice(0, MAX_DASH_RUNS).reduce((sum, run) => sum + Math.max(0, run), 0);
  if (!(total > 0)) return 0;
  const phase = (Math.max(0, runs[0] ?? 0) / 2 - lengthPx / 2) % total;
  return phase < 0 ? phase + total : phase;
}

/**
 * Pack dash patterns into the edge shader's flat uniform arrays, ordered by
 * assignment code so the fragment stage can index by `assignment` with no
 * per-kind branch.
 *
 * Exported because it is the whole of the shader's dash logic that can be
 * checked without a GL context: everything after this is a uniform upload and a
 * `mod`.
 */
export function packCreaseDash(dash: CreaseDash | undefined): {
  runs: Float32Array;
  counts: Int32Array;
} {
  const runs = new Float32Array(DASH_KINDS * MAX_DASH_RUNS);
  const counts = new Int32Array(DASH_KINDS);
  // Index order is the assignment code: 0=B, 1=M, 2=V, 3=aux.
  const kinds = [
    dash?.border ?? null,
    dash?.mountain ?? null,
    dash?.valley ?? null,
    dash?.aux ?? null,
  ];
  kinds.forEach((pattern, kind) => {
    if (!pattern || pattern.length === 0) return;
    // An odd-length pattern repeats inverted, as CSS and canvas both define it,
    // so doubling it here keeps the shader's "even run is ink" rule true without
    // the shader needing to know about parity.
    const normalized = pattern.length % 2 === 0 ? pattern : [...pattern, ...pattern];
    const count = Math.min(normalized.length, MAX_DASH_RUNS);
    counts[kind] = count;
    for (let i = 0; i < count; i += 1) {
      runs[kind * MAX_DASH_RUNS + i] = Math.max(0, normalized[i] ?? 0);
    }
  });
  return { runs, counts };
}

export interface RenderSettings {
  /** Folded display deformation only; simulation displacements default to one. */
  displacementScale?: number;
  frontColor: [number, number, number];
  backColor: [number, number, number];
  /** Crease colours by assignment; mountain/valley must differ to be legible. */
  mountainColor: [number, number, number];
  valleyColor: [number, number, number];
  borderColor: [number, number, number];
  /**
   * The auxiliary crease pen: a source `F` edge, {@link EDGE_CODE.aux}. Drawn
   * only when {@link showAux}; the colour defaults to {@link borderColor} and
   * the width to {@link edgeWidthPx}. Its dash is `creaseDash.aux`.
   */
  auxColor?: [number, number, number];
  /** Auxiliary crease width in device pixels; see {@link edgeWidthPx}. */
  auxWidthPx?: number;
  /** Draw the auxiliary creases. Off by default: they clutter a fold. */
  showAux?: boolean;
  /**
   * Erode (D8): how far an aux crease retreats from the outline of the layer
   * it is drawn on, as a fraction of the unfolded sheet's extent. Folds are
   * drawn to their ends whatever it is, and 0, the default, draws every crease
   * to its ends. Which ends retreat is `edgeBoundaryFlags`, the rule the
   * vector painter's `onBoundary` reads; the distance is the
   * painter's `erode × sheet` at the frame's camera, so the renderer has to
   * know the sheet's extent ({@link MeshRendererOptions.sheet}) and converts
   * per frame — a device-px figure would go stale on the first zoom.
   */
  erode?: number;
  /**
   * Degrees a mountain or valley fold has to be folded to (within half a
   * degree, `foldEdgeCosine`) to be drawn as a fold. Short of it, it is drawn
   * in the aux pen, hidden with the aux creases and measured as one by the fold
   * it is a piece of, but still runs to both its ends, the paper bent along it;
   * and the aux creases meeting it do not stop short of it, since erode's
   * outline keeps only the folds folded to it (`foldEdgesInFrame`). Measured
   * per frame on the GPU, from the positions it draws. Absent, every fold is a
   * fold however little it is folded. `MeshToPaperSceneOptions.foldEdgeAngle`
   * in a scene.
   */
  foldEdgeAngle?: number;
  lightDir: [number, number, number];
  background: [number, number, number];
  /**
   * Opacity of {@link background}. 1 fills the frame; 0 clears it to nothing, so
   * whatever sits behind the canvas shows through wherever the model does not
   * cover it — which is how an inline simulation window reads as sitting on the
   * crease pattern rather than over a hole punched in it. Defaults to opaque.
   */
  backgroundAlpha?: number;
  showFaces: boolean;
  showEdges: boolean;
  lighting: boolean;
  /**
   * How much of the shading band the light applies, 0–1 (`shadeFor`'s
   * strength): 1, the default, is the full band; 0 shades every face as an
   * unlit one. Read only while {@link lighting} is on.
   */
  lightStrength?: number;
  /**
   * The paper's edge — a border ribbon, {@link EDGE_CODE.border} — width in
   * device pixels. Every kind of line has its own width, as each has its own
   * colour and dash: the pens a style states are what the screen draws.
   */
  edgeWidthPx: number;
  /** Mountain fold width in device pixels; see {@link edgeWidthPx}. */
  mountainWidthPx: number;
  /** Valley fold width in device pixels; see {@link edgeWidthPx}. */
  valleyWidthPx: number;
  /**
   * Frame edge, in device pixels, that the line widths ({@link edgeWidthPx},
   * {@link mountainWidthPx}, {@link valleyWidthPx}, {@link auxWidthPx}) are
   * calibrated for. All four shrink by the same factor.
   *
   * Left unset, a crease keeps a constant on-screen weight however large the
   * frame is. That is what a *viewport* wants: a Simulate-workspace pane is a
   * window onto the fold, and its linework should stay crisp when the pane is
   * resized.
   *
   * Set, the crease shrinks with the frame below this edge, so the fold reads
   * identically at every size. That is what an *object* wants: an inline
   * simulation window is a picture on the crease pattern, sized by the CP
   * camera, and the model is fitted to the frame (see `fitExtent`) while a
   * constant-weight crease is not — so at thumbnail size the creases bury the
   * paper they annotate. The crease-pattern canvas reached the same rule for
   * vertices, for the same reason and in the same words; see
   * `VERTEX_SHRINK_EXPONENT` in `CreasePatternWebglCanvas`.
   *
   * Above the reference nothing changes, so a window large enough to read as a
   * viewport is left alone.
   */
  creaseWidthReferenceEdge?: number;
  /**
   * How fast the crease shrinks below {@link creaseWidthReferenceEdge}. 0 =
   * constant screen weight (the same as leaving the reference unset), 1 =
   * lockstep with the frame, so a crease stays the same fraction of the paper at
   * every size. Defaults to 1.
   */
  creaseWidthShrinkExponent?: number;
  /**
   * Set, the crease grows with the frame above {@link creaseWidthReferenceEdge}
   * by the same rule it shrinks below it, so it stays the same share of the
   * paper at every size. That is what a live view standing in for a picture
   * wants: Pose's 3D and simulated views sit on the stage a step's captured
   * picture is scaled up to fill, and a constant-weight crease drew a fraction
   * of the picture's.
   */
  creaseWidthGrows?: boolean;
  /**
   * Dash pattern per crease kind, as alternating on/off run lengths in device
   * pixels, or null for solid.
   *
   * Concrete arrays rather than a style name on purpose: the caller flattens its
   * style choice into colours and these patterns, so no renderer has to
   * interpret an enum. Three renderers each reading a style would be three
   * chances to disagree.
   */
  creaseDash?: CreaseDash;
  /** 0..1; below 1 draws faces translucent with depth write off (x-ray). */
  faceAlpha: number;
  /**
   * `paper` shades the two-tone sheet; `strain` colours each vertex by how far
   * its edges are stretched, which is where a crease pattern is not physically
   * foldable. Defaults to `paper` when omitted.
   */
  colorMode?: 'paper' | 'strain';
  /**
   * Percent axial strain drawn fully red in `strain` mode. Upstream's
   * `strainClip`, default 5%.
   */
  strainClip?: number;
  /**
   * The tint highlighted triangles are mixed toward, in a frame drawn with
   * `MeshDrawOptions.highlight` — a theme colour, so it travels with the rest of
   * the palette. Defaults to {@link DEFAULT_HIGHLIGHT_COLOR}.
   */
  highlightColor?: readonly [number, number, number];
  /** How far toward the tint, 0..1. Defaults to {@link DEFAULT_HIGHLIGHT_MIX}. */
  highlightMix?: number;
  /**
   * How far toward the viewer a crease is pushed, in NDC z, so it draws over the
   * face it lies on instead of z-fighting with it. Defaults to
   * {@link DEFAULT_CREASE_DEPTH_BIAS}.
   *
   * It is also how far *behind* the visible surface a crease may be and still be
   * drawn, so it has to stay far below the gap between two layers.
   *
   * In world depth this is `bias · depthRange`, and `cameraUniforms` sets
   * `depthRange = 2 · radius` — so a value chosen as a fraction of a model's
   * layer gap is camera-independent. Paper drawn at its true depth takes it
   * through {@link perspectiveCreaseDepthBias}.
   */
  creaseDepthBias?: number;
  /**
   * Whether the crease pass writes depth. Defaults to true.
   *
   * A caller draws creases *without* writing depth when something drawn later
   * has to be able to cover them. A folded figure does exactly that: its planes
   * are drawn far-to-near, and along a fold line two planes sit at the same
   * depth by construction — so the nearer one's paper must be able to paint over
   * the farther one's linework, which it can only do if that linework did not
   * claim the depth buffer first.
   *
   * Creases still *test* against depth either way. What this drops is their
   * ability to occlude, which for a line lying on the surface it annotates is
   * not something anything relies on.
   */
  creaseWritesDepth?: boolean;
}

/** The crease depth bias a caller gets without asking: twice the least that beats a GPU's rounding. */
export const DEFAULT_CREASE_DEPTH_BIAS = 2e-5;

/**
 * `bias`, a crease's lift off its paper ({@link RenderSettings.creaseDepthBias}),
 * for paper drawn at its true depth ({@link MeshRendererOptions.perspectiveDepth}):
 * the same distance at the model's centre. Unconverted it would be about eight
 * times that, and creases tucked inside a fold would show through the paper over
 * them as specks.
 */
export function perspectiveCreaseDepthBias(bias: number, camera: CameraUniforms): number {
  const near = camera.camDist * 0.1;
  const far = camera.camDist + 2 * camera.depthRange;
  return (bias * camera.depthRange * 2 * far * near) / ((far - near) * camera.camDist ** 2);
}

/** Full lockstep with the frame — see {@link RenderSettings.creaseWidthShrinkExponent}. */
const DEFAULT_CREASE_SHRINK_EXPONENT = 1;

/**
 * How much a crease's declared width is scaled by, given the frame it is drawn
 * in. 1 whenever the settings ask for constant screen weight, and whenever the
 * frame is at or above the reference edge unless the crease grows with it
 * ({@link RenderSettings.creaseWidthGrows}).
 *
 * Keyed on the frame's short edge because that is what the model is fitted to
 * (see `fitExtent` in camera.ts), so the crease and the paper it lies on shrink
 * together.
 *
 * An on-screen shrink only, for the GPU and canvas-2D renderers. The vector
 * export writes its pens in pt as the style states them, so a frame-shrunk
 * inline window exports at the style's full widths.
 */
export function creaseFrameScale(settings: RenderSettings, width: number, height: number): number {
  const reference = settings.creaseWidthReferenceEdge ?? 0;
  const edge = Math.min(width, height);
  if (!(reference > 0) || !(edge > 0) || (edge >= reference && !settings.creaseWidthGrows))
    return 1;
  return Math.pow(
    edge / reference,
    settings.creaseWidthShrinkExponent ?? DEFAULT_CREASE_SHRINK_EXPONENT
  );
}

/**
 * Narrowest ribbon a rasterizer can carry, in device pixels.
 *
 * Below this the crease is drawn *at* this width and the weight it lost comes
 * out of its alpha instead, so the ink keeps thinning the whole way down rather
 * than pinning at a floor. Clamping the width alone would make a zoomed-out
 * window fatten again at the bottom of its range; shrinking the geometry alone
 * would flicker, because a sub-pixel ribbon lands on a sample or misses
 * depending on where it falls. The crease-pattern canvas's point program fades
 * sub-pixel dots for the same reason.
 */
const MIN_RASTER_CREASE_WIDTH_PX = 1;

/** The colour a fully transparent frame clears to — see the clear in `render`. */
const TRANSPARENT: readonly [number, number, number] = [0, 0, 0];

/**
 * Each crease kind's declared width in device pixels, ordered by assignment
 * code — border, mountain, valley, aux — as {@link packCreaseDash} orders the
 * dashes, so a renderer indexes it by an edge's code. The aux pen falls back
 * to the edge's width, as its colour falls back to the edge's.
 *
 * Shared by the GPU pass and the canvas-2D fallback, so the two cannot
 * disagree about which pen an edge is drawn at.
 */
export function creaseWidthsPx(
  settings: Pick<RenderSettings, 'edgeWidthPx' | 'mountainWidthPx' | 'valleyWidthPx' | 'auxWidthPx'>
): [number, number, number, number] {
  return [
    settings.edgeWidthPx,
    settings.mountainWidthPx,
    settings.valleyWidthPx,
    settings.auxWidthPx ?? settings.edgeWidthPx,
  ];
}

/**
 * The width and opacity a rasterizing renderer should draw a crease of
 * `widthPx` declared device pixels at, in this frame.
 *
 * Vector output does not go through this: SVG has no sample grid, so it draws
 * the true scaled width and needs no alpha.
 */
export function rasterCreaseInk(
  widthPx: number,
  settings: RenderSettings,
  width: number,
  height: number
): { widthPx: number; alpha: number } {
  const wanted = widthPx * creaseFrameScale(settings, width, height);
  const drawn = Math.max(wanted, MIN_RASTER_CREASE_WIDTH_PX);
  return { widthPx: drawn, alpha: Math.max(0, Math.min(1, wanted / drawn)) };
}

/**
 * Fold assignment to the code {@link MeshTopology.edgeAssignments} carries.
 *
 * Anything that is not a border, mountain, valley or flat collapses to 0: the
 * edge pass draws codes 0..2 and skips the rest, and an unassigned edge reads
 * as a paper boundary rather than as a crease it is not. `F` is the source
 * document's auxiliary crease; a diagonal `prepareFoldModel` invented is `F`
 * too, and {@link meshTopologyFor} tells them apart by `edgesFacet`.
 */
const ASSIGNMENT_CODE: Record<FoldAssignment, number> = {
  B: EDGE_CODE.border,
  M: EDGE_CODE.mountain,
  V: EDGE_CODE.valley,
  F: EDGE_CODE.aux,
  U: EDGE_CODE.border,
  C: EDGE_CODE.border,
  J: EDGE_CODE.border,
};

/**
 * Derive render topology from a prepared model.
 *
 * Shared by every renderer rather than rebuilt per renderer: the WebGL mesh
 * renderer and the SVG one have to agree about which edges are creases and what
 * kind, and two copies of this mapping is exactly how they would stop agreeing.
 */
export function meshTopologyFor(
  prepared: {
    indices: Uint32Array;
    edgesVertices: ReadonlyArray<readonly [number, number]>;
    edgesAssignment: ReadonlyArray<FoldAssignment>;
    /**
     * Which edges triangulation invented. Absent, every `F` edge is taken as a
     * source crease — right for a model prepared without triangulation, and for
     * a hand-built one that has no diagonals.
     */
    edgesFacet?: ReadonlyArray<boolean>;
    /**
     * The flat sheet, 3 per vertex. With it, an aux crease laid over the faces
     * rather than into them has the ends that lie on the paper's edge or a
     * fold stated (`auxEndsOnOutline`), so erode finds them, each aux edge
     * has the crease it is a piece of and where that crease ends
     * (`meshAuxCreases`), and each fold edge the fold
     * (`meshFoldRuns`). Without it, each is taken for a crease of its own.
     */
    originalPositions?: Float32Array;
    /** The mesh's node count: where the drawn-on lines' ends are numbered from. */
    vertexCount?: number;
    /** Aux lines drawn on the paper, appended as aux creases on ends of their own. */
    auxOverlay?: AuxOverlay;
  },
  /**
   * The solver's texture edge, which only the GL path reads — it is how the
   * vertex shader finds a position, not a property of the topology. A vector
   * renderer has no textures and can leave it out.
   */
  textureDim = 0
): MeshTopology {
  const edgeIndices = new Uint32Array(prepared.edgesVertices.length * 2);
  const edgeAssignments = new Uint8Array(prepared.edgesVertices.length);
  prepared.edgesVertices.forEach((edge, index) => {
    edgeIndices[index * 2] = edge[0];
    edgeIndices[index * 2 + 1] = edge[1];
    edgeAssignments[index] = prepared.edgesFacet?.[index]
      ? EDGE_CODE.facet
      : (ASSIGNMENT_CODE[prepared.edgesAssignment[index] ?? 'U'] ?? EDGE_CODE.border);
  });
  const topology: MeshTopology = {
    faceIndices: prepared.indices.slice(),
    edgeIndices,
    edgeAssignments,
    textureDim,
  };
  const flat = prepared.originalPositions;
  const auxEnds =
    flat && auxEndsOnOutline(topology, flat, AUX_END_ON_OUTLINE_RELATIVE * sheetExtent(flat));
  if (auxEnds) topology.auxEnds = auxEnds;
  const start = prepared.vertexCount ?? (flat ? flat.length / 3 : 0);
  const drawn = prepared.auxOverlay
    ? withAuxPieces(topology, prepared.auxOverlay, start)
    : topology;
  if (!flat) return drawn;
  const sheet = withVirtualVertices(flat, drawn.virtual);
  const straight = CREASE_STRAIGHT_RELATIVE * sheetExtent(flat);
  const aux = meshAuxCreases(drawn, sheet, straight);
  const foldRuns = meshFoldRuns(drawn, sheet, straight);
  return {
    ...drawn,
    ...(aux ? { auxRuns: aux.runs, auxRunEnds: aux.ends } : {}),
    ...(foldRuns ? { foldRuns } : {}),
  };
}

/**
 * The topology with each cut of the overlay appended as an aux crease between
 * two virtual vertices, numbered from `start`, its erode ends stated and its
 * triangle recorded.
 */
function withAuxPieces(topology: MeshTopology, overlay: AuxOverlay, start: number): MeshTopology {
  const meshEdges = topology.edgeAssignments.length;
  const pieces = overlay.triangles.length;
  const edgeIndices = new Uint32Array((meshEdges + pieces) * 2);
  edgeIndices.set(topology.edgeIndices);
  for (let i = 0; i < pieces * 2; i += 1)
    edgeIndices[meshEdges * 2 + i] = start + overlay.pieces[i]!;
  const edgeAssignments = new Uint8Array(meshEdges + pieces);
  edgeAssignments.set(topology.edgeAssignments);
  edgeAssignments.fill(EDGE_CODE.aux, meshEdges);
  const auxEnds = new Uint8Array(meshEdges + pieces);
  if (topology.auxEnds) auxEnds.set(topology.auxEnds);
  auxEnds.set(overlay.ends, meshEdges);
  const edgeTriangles = new Int32Array(meshEdges + pieces).fill(-1);
  edgeTriangles.set(overlay.triangles, meshEdges);
  return {
    ...topology,
    edgeIndices,
    edgeAssignments,
    auxEnds,
    edgeTriangles,
    virtual: { start, nodes: overlay.nodes, weights: overlay.weights },
  };
}

// Interleaved edge-vertex layout:
// [this, a, b, side, assignment, shrink, before, after, endA, endB, fold].
export const EDGE_STRIDE = 11;
const EDGE_ATTRS: ReadonlyArray<readonly [string, number]> = [
  ['a_this', 0],
  ['a_a', 1],
  ['a_b', 2],
  ['a_side', 3],
  ['a_assignment', 4],
  ['a_shrink', 5],
  ['a_before', 6],
  ['a_after', 7],
  ['a_endA', 8],
  ['a_endB', 9],
  ['a_fold', 10],
];

/** Vertices per quad of a drawn crease's ribbon: two triangles. */
export const EDGE_QUAD_VERTICES = 6;

/**
 * Expand each drawn crease into a 2-triangle screen-space ribbon, or into its
 * two halves where {@link MeshTopology.edgeBeside} says what each lies on.
 * Border, mountain, valley and auxiliary edges are drawn (codes 0..3 — the
 * shader clips the auxiliary ribbons away unless `showAux`); the facet edges
 * from triangulation are skipped. Returns the interleaved vertex buffer, and
 * where each *source* edge's ribbon starts in it.
 *
 * The second half is what lets {@link MeshDrawOptions.edgeRange} be expressed in
 * the caller's own edge numbering: skipped edges make the mapping from an edge
 * index to a vertex offset non-linear, and a caller that assumed `6 · index`
 * would draw the wrong creases on any model with a facet edge in it. `start` is
 * `edgeCount + 1` long, so edges `[i, j)` own vertices `[start[i], start[j])`.
 *
 * Each vertex carries the crease its edge is a piece of (`edgeCreaseRuns`):
 * which of the crease's ends retreat as `shrink`, how far it goes on past the
 * edge, and, for an aux crease, the vertices it ends at (`auxRunEnds`, -1 on
 * any other line), so the vertex shader erodes and measures the crease rather
 * than the ribbon. And its edge's row among the folds (`foldRows`, -1 for any
 * other line) as `fold`, for a frame that draws a fold as one only past an
 * angle: such a frame asks whether a crease's end is on its outline. Exported
 * for the tests; the renderer is its only caller.
 */
export function buildEdgeQuads(topology: MeshTopology): {
  interleaved: Float32Array;
  vertexStart: Uint32Array;
} {
  const edgeCount = topology.edgeAssignments.length;
  let drawn = 0;
  for (let e = 0; e < edgeCount; e += 1) {
    if (topology.edgeAssignments[e]! <= EDGE_CODE.aux) drawn += 1;
  }
  const runs = edgeCreaseRuns(topology);
  const folds = foldRows(topology.edgeAssignments);
  const creaseEnds = topology.auxRunEnds;
  /** The `a_side` each quad of a ribbon runs from and to. */
  const quads: readonly (readonly [left: number, right: number])[] = topology.edgeBeside
    ? [
        [1, 0],
        [0, -1],
      ]
    : [[1, -1]];

  const out = new Float32Array(drawn * quads.length * EDGE_QUAD_VERTICES * EDGE_STRIDE);
  const vertexStart = new Uint32Array(edgeCount + 1);
  let v = 0;
  for (let e = 0; e < edgeCount; e += 1) {
    vertexStart[e] = v / EDGE_STRIDE;
    const assignment = topology.edgeAssignments[e]!;
    if (assignment > EDGE_CODE.aux) continue;
    const a = topology.edgeIndices[e * 2]!;
    const b = topology.edgeIndices[e * 2 + 1]!;
    const run = e * CREASE_RUN_STRIDE;
    const aux = assignment === EDGE_CODE.aux;
    const endA = aux ? (creaseEnds ? creaseEnds[e * 2]! : a) : -1;
    const endB = aux ? (creaseEnds ? creaseEnds[e * 2 + 1]! : b) : -1;
    const fold = folds[e]!;
    const emit = (thisIndex: number, side: number) => {
      out[v] = thisIndex;
      out[v + 1] = a;
      out[v + 2] = b;
      out[v + 3] = side;
      out[v + 4] = assignment;
      out[v + 5] = runs[run + 2]!;
      out[v + 6] = runs[run]!;
      out[v + 7] = runs[run + 1]!;
      out[v + 8] = endA;
      out[v + 9] = endB;
      out[v + 10] = fold;
      v += EDGE_STRIDE;
    };
    for (const [left, right] of quads) {
      // Two triangles: (Aleft, Aright, Bleft) and (Aright, Bright, Bleft).
      emit(a, left);
      emit(a, right);
      emit(b, left);
      emit(a, right);
      emit(b, right);
      emit(b, left);
    }
  }
  vertexStart[edgeCount] = v / EDGE_STRIDE;
  return { interleaved: out, vertexStart };
}

/** The `a_beside` of every ribbon vertex, in the order {@link buildEdgeQuads} laid them out. */
function besideVertices(
  beside: Int32Array,
  twice: Uint8Array | undefined,
  vertexStart: Uint32Array
): Float32Array {
  const out = new Float32Array(3 * vertexStart[beside.length / 2]!);
  for (let e = 0; 2 * e < beside.length; e += 1) {
    for (let v = vertexStart[e]!; v < vertexStart[e + 1]!; v += 1) {
      out[3 * v] = beside[2 * e]! + 1;
      out[3 * v + 1] = beside[2 * e + 1]! + 1;
      out[3 * v + 2] = twice?.[e] ?? 0;
    }
  }
  return out;
}

/** The `a_own` of every ribbon vertex: the triangles its edge lies on, counted from 1. */
function ownVertices(topology: MeshTopology, vertexStart: Uint32Array): Float32Array {
  const out = new Float32Array(2 * vertexStart.at(-1)!);
  trianglesBesideEdges(topology).forEach((triangles, e) => {
    for (let v = vertexStart[e]!; v < vertexStart[e + 1]!; v += 1) {
      triangles.forEach((triangle, k) => (out[2 * v + k] = triangle + 1));
    }
  });
  return out;
}

// Exported for the test that runs its projection as JS against the CPU's
// (`projectionParity.test.ts`); WebGL2 does not exist in Node to link it.
const faceVert = ({
  declares,
  node,
  moves,
}: {
  declares: string;
  node: string;
  moves: string;
}) => `#version 300 es
precision highp float;
uniform sampler2D u_lastVelocity;
${VIEW_GLSL}
${NODES_GLSL}
${declares}
out vec3 v_view;
out float v_strain;
// The point at rest, before the displacement: what a draw's tint clip is tested against.
out vec3 v_rest;

void main(){
  int node = ${node};
  ivec2 texel = ivec2(node % u_textureDim, node / u_textureDim);
  // velocityCalc stores this node's mean axial strain in the velocity alpha, the
  // same channel upstream reads back for its strain visualization.
  v_strain = texelFetch(u_lastVelocity, texel, 0).w;
  v_rest = texelFetch(u_originalPosition, texel, 0).xyz;
  vec3 view = toView(nodePosition(node));
  v_view = view;
  gl_Position = vec4(toNdc(view), toNdcDepth(view.z), 1.0);
  if (u_perspectiveDepth > 0.5) {
    float w = u_camDist - view.z;
    float near = u_camDist * 0.1;
    float far = u_camDist + 2.0 * u_depthRange;
    vec2 clip = view.xy * u_camDist * u_scale / (u_viewport * 0.5);
    // Times w, so the divide leaves toNdc's shift.
    if (u_principal != vec2(0.0)) clip += principalNdc() * w;
    gl_Position = vec4(clip, (far + near) / (far - near) * w - 2.0 * far * near / (far - near), w);
  }
${moves}
}`;

export const FACE_VERT = faceVert({ declares: '', node: 'gl_VertexID', moves: '' });
/** Simulated paper's, which draws the corners of an `OrderedMesh` too. */
export const SIMULATED_FACE_VERT = faceVert({
  declares: `${COVER_GLSL}
uniform float u_byCorner; // 1 where a vertex is a corner of a triangle, 0 where it is a node`,
  node: `u_byCorner > 0.5
    ? int(triangleNodes(gl_VertexID / 3)[gl_VertexID % 3] + 0.5)
    : gl_VertexID`,
  moves: `  if (u_byCorner > 0.5 && coversNothing(triangleNodes(gl_VertexID / 3).w)) gl_Position = NOWHERE;`,
});

export const FACE_FRAG = `#version 300 es
precision highp float;
in vec3 v_view;
in float v_strain;
in vec3 v_rest;
uniform vec3 u_frontColor;
uniform vec3 u_backColor;
uniform vec3 u_lightDir;
// How much of the light's shading applies: 0 unlit, 1 the full band. The
// switch and the strength in one uniform, so a lit frame sets no more of them.
uniform float u_lighting;
uniform float u_alpha;
uniform float u_strainMode;
uniform float u_strainClip;
// A highlight pass redraws chosen triangles mixed toward a tint; 0 elsewhere.
uniform vec3 u_tintColor;
uniform float u_tintMix;
// A draw's clipped tint: where dot(plane.xyz, rest) + plane.w > 0, the paper
// takes u_clipTint (rgb, mix) in place of the tint above; off while u_clipOn is 0.
uniform float u_clipOn;
uniform vec4 u_clipPlane;
uniform vec4 u_clipTint;
out vec4 fragColor;

// Upstream colours strain with THREE.Color.setHSL(hue, 1, 0.5), so match that
// exactly rather than inventing a ramp.
vec3 hueToRgb(float h){
  float r = abs(h*6.0 - 3.0) - 1.0;
  float g = 2.0 - abs(h*6.0 - 2.0);
  float b = 2.0 - abs(h*6.0 - 4.0);
  return clamp(vec3(r, g, b), 0.0, 1.0);
}

// The shade band is shared with the SVG and canvas-2D paths -- see shading.ts.
${SHADE_GLSL}

void main(){
  // Right on screen, then up: the cross product points out of the side that shows.
  vec3 normal = normalize(cross(dFdx(v_view), dFdy(v_view)));
  vec3 base = gl_FrontFacing ? u_frontColor : u_backColor;
  vec3 color;
  if (u_strainMode > 0.5){
    // Percent strain, clipped, mapped hue 0.7 (blue, relaxed) -> 0 (red, at the
    // clip). Upstream: scaledVal = (1 - e/clip) * 0.7.
    float e = min(v_strain*100.0, u_strainClip);
    // Flat-shade strain: lighting would read as strain that is not there.
    color = hueToRgb(clamp((1.0 - e/max(u_strainClip, 0.0001)) * 0.7, 0.0, 1.0));
  } else {
    // Unlit draws no light at all, as it always did, whatever the direction holds.
    float shade = u_lighting > 0.0 ? shadeFor(normal, u_lightDir, u_lighting) : 1.0;
    color = base*shade;
  }
  vec4 tint = vec4(u_tintColor, u_tintMix);
  if (u_clipOn > 0.5 && dot(u_clipPlane.xyz, v_rest) + u_clipPlane.w > 0.0) tint = u_clipTint;
  fragColor = vec4(mix(color, tint.rgb, tint.a), u_alpha);
}`;

// Creases are drawn as screen-space quads, not GL LINES: native line width is
// clamped to 1px on Metal/ANGLE, which makes creases nearly invisible on a busy
// model. Each edge becomes a camera-facing ribbon of constant pixel width. The
// vertex shader projects both endpoints, erodes the flagged ends, takes the
// screen-space perpendicular, and offsets this vertex by +/- half the width.
//
// The program for paper in layers lays each half of the ribbon on the paper on its
// side, and leaves what hides it to the depth test. The one for simulated paper asks
// what is in front of the line instead (`seenPaper.ts`). What sets the two apart is
// what each `declares` and does with the ribbon at its place.
const edgeVert = ({ declares, places }: { declares: string; places: string }) => `#version 300 es
precision highp float;
in float a_this;       // node index to place this vertex at
in float a_a;          // edge endpoint A (for direction)
in float a_b;          // edge endpoint B
in float a_side;       // +1 / -1 across the ribbon, 0 on the edge itself
in float a_assignment; // crease type
in float a_shrink;     // which ends of the crease retreat: bit 1 = A's side, bit 2 = B's
in float a_before;     // how far the crease goes on past A, in lengths of the edge
in float a_after;      // and past B
in float a_endA;       // the vertex an aux crease ends at past A, and past B; -1 on any other line
in float a_endB;
in float a_fold;       // the fold this ribbon draws: its row in u_foldTable, or -1
// Vertices past the nodes: the ends of aux lines drawn on the paper. Two texels
// each, the triangle's three nodes and then their weights.
uniform sampler2D u_virtual;
uniform int u_virtualStart;
uniform int u_virtualDim;
// A fold drawn as one only past an angle (RenderSettings.foldEdgeAngle); off
// while u_foldsByAngle is 0, and then nothing below reads the table. Its rows,
// one per texel, are foldEdgeTexels': a fold's four nodes from row 0, a
// vertex's folds from u_foldVertexRow, the fold lists from u_foldListRow.
uniform float u_foldsByAngle;
uniform float u_foldCos;
uniform sampler2D u_foldTable;
uniform int u_foldTableDim;
uniform int u_foldVertexRow;
uniform int u_foldListRow;
${VIEW_GLSL}
${NODES_GLSL}
// Half of each kind's ribbon width, indexed by assignment code as the dash
// arrays are: every line is drawn at its own pen's width.
uniform float u_halfWidthPx[${DASH_KINDS}];
uniform float u_showAux;
uniform float u_erodePx;
uniform float u_minAuxPx;
uniform float u_depthBias;
// The same dash uniforms the fragment stage reads; see EDGE_FRAG.
uniform float u_dashRuns[${DASH_KINDS * MAX_DASH_RUNS}];
uniform int u_dashCount[${DASH_KINDS}];
// The same at every corner, so nothing is mixed. Not flat: Metal reads a flat value from
// another corner than WebGL, and browsers rewrite the indices of every draw to make up for it.
out float v_assignment;
// Distance into the dash pattern in pixels, for dashing. Exact across a
// straight two-triangle ribbon, so the fragment stage can measure the run it
// is in.
out float v_alongPx;

// The pattern's starting position that centres it on an edge of this length,
// so both ends of a fold line look the same — the vector painter's
// stroke-dashoffset (dashPhasePx), and the same rule on screen as in the file.
float dashPhase(int kind, float len){
  int count = u_dashCount[kind];
  if (count <= 0) return 0.0;
  int base = kind * ${MAX_DASH_RUNS};
  float total = 0.0;
  for (int i = 0; i < ${MAX_DASH_RUNS}; i++){
    if (i >= count) break;
    total += u_dashRuns[base + i];
  }
  if (total <= 0.0) return 0.0;
  return mod(u_dashRuns[base] * 0.5 - len * 0.5, total);
}

ivec2 virtualTexel(int at){
  return ivec2(at % u_virtualDim, at / u_virtualDim);
}

vec4 foldRow(int row){
  return texelFetch(u_foldTable, ivec2(row % u_foldTableDim, row / u_foldTableDim), 0);
}

// foldEdges.ts's foldedPast, line for line: the two triangles' normals about
// the fold's edge, whose angle is the fold's.
bool foldedPast(int fold){
  vec4 quad = foldRow(fold);
  if (quad.z < 0.0 || quad.w < 0.0) return true;
  vec3 a = nodePosition(int(quad.x + 0.5));
  vec3 e = nodePosition(int(quad.y + 0.5)) - a;
  vec3 n1 = cross(e, nodePosition(int(quad.z + 0.5)) - a);
  vec3 n2 = cross(e, nodePosition(int(quad.w + 0.5)) - a);
  float scale = length(n1) * length(n2);
  if (!(scale > 0.0)) return true;
  return -dot(n1, n2) < u_foldCos * scale;
}

// Whether a vertex is on this frame's outline: foldEdgesInFrame's onOutline.
bool onOutline(int vertex){
  vec4 entry = foldRow(u_foldVertexRow + vertex);
  if (entry.z > 0.5) return true;
  int start = u_foldListRow + int(entry.x + 0.5);
  int count = int(entry.y + 0.5);
  for (int i = 0; i < count; i++){
    if (foldedPast(int(foldRow(start + i).x + 0.5))) return true;
  }
  return false;
}

// A node, or a point of a triangle placed by its weights, which ride the
// triangle wherever the solver moves its nodes.
vec3 fetchPosition(int index){
  if (index < u_virtualStart) return nodePosition(index);
  int at = (index - u_virtualStart) * 2;
  vec3 nodes = texelFetch(u_virtual, virtualTexel(at), 0).xyz;
  vec3 weights = texelFetch(u_virtual, virtualTexel(at + 1), 0).xyz;
  return weights.x * nodePosition(int(nodes.x + 0.5)) +
    weights.y * nodePosition(int(nodes.y + 0.5)) +
    weights.z * nodePosition(int(nodes.z + 0.5));
}

// Shares toNdc with the face pass rather than restating it, so creases cannot
// drift off their faces.
vec2 projectNdc(int index){
  return toNdc(toView(fetchPosition(index)));
}

float projectDepth(int index){
  return toNdcDepth(toView(fetchPosition(index)).z);
}

${declares}
void main(){
  int assignment = int(a_assignment + 0.5);
  // A fold short of the angle draws in the aux pen, and is measured as an aux
  // crease is, by the fold it is a piece of. The paper still bends along it,
  // so it keeps a fold's ends, which never retreat. The same at every corner
  // of the ribbon: it asks only of the fold.
  bool byAngle = u_foldsByAngle > 0.5;
  bool bent = byAngle && a_fold > -0.5 && !foldedPast(int(a_fold + 0.5));
  if (bent) assignment = ${EDGE_CODE.aux};
  v_assignment = float(assignment);
  // An auxiliary crease the style hides: put every vertex of its ribbon behind
  // the far plane, so the triangle is clipped before it costs a fragment.
  if (assignment == ${EDGE_CODE.aux} && u_showAux < 0.5){
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    v_alongPx = 0.0;
    return;
  }
  int indexA = int(a_a + 0.5);
  int indexB = int(a_b + 0.5);
  bool atA = int(a_this + 0.5) == indexA;
  vec3 viewA = toView(fetchPosition(indexA));
  vec3 viewB = toView(fetchPosition(indexB));
  if (u_perspectiveDepth > 0.5) {
    float lo = 0.0;
    float hi = 1.0;
    float near = u_camDist * 0.1;
    float far = u_camDist + 2.0 * u_depthRange;
    for (int bound = 0; bound < 2; ++bound) {
      float da = bound == 0 ? u_camDist - viewA.z - near : far - u_camDist + viewA.z;
      float db = bound == 0 ? u_camDist - viewB.z - near : far - u_camDist + viewB.z;
      if (da < 0.0 && db < 0.0) { gl_Position = vec4(0.0,0.0,2.0,1.0); v_alongPx = 0.0; return; }
      if (da < 0.0) lo = max(lo, da / (da-db));
      else if (db < 0.0) hi = min(hi, da / (da-db));
    }
    vec3 originalA = viewA;
    viewA = mix(originalA, viewB, lo);
    viewB = mix(originalA, viewB, hi);
  }
  // Pixel space, so the ribbon has constant on-screen width regardless of
  // aspect ratio, and so the erode is measured as the painter measures it.
  vec2 halfViewport = u_viewport * 0.5;
  vec2 pxA = toNdc(viewA) * halfViewport;
  vec2 pxB = toNdc(viewB) * halfViewport;
  vec2 dirPx = pxB - pxA;
  float len = length(dirPx);
  // The crease this ribbon is a piece of, as creaseRuns.ts's auxEdgeInk has it:
  // its length on screen, and which of its ends retreat. An aux crease's end
  // retreats only while this frame's outline holds it.
  int shrink = int(a_shrink + 0.5);
  if (byAngle && !bent && assignment == ${EDGE_CODE.aux}){
    if ((shrink & 1) != 0 && !onOutline(int(a_endA + 0.5))) shrink &= 2;
    if ((shrink & 2) != 0 && !onOutline(int(a_endB + 0.5))) shrink &= 1;
  }
  bool shrinkA = (shrink & 1) != 0;
  bool shrinkB = (shrink & 2) != 0;
  float crease = len * (1.0 + a_before + a_after);
  // An auxiliary crease too short to read as a line once its ends are pulled
  // in is not drawn.
  if (assignment == ${EDGE_CODE.aux} &&
      crease - u_erodePx * (float(shrinkA) + float(shrinkB)) < u_minAuxPx){
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    v_alongPx = 0.0;
    return;
  }
  // Erode (D8), as the vector painter's erodeLine: a retreating end of the
  // crease is pulled in by the erode distance and the ribbon keeps what that
  // leaves of its own span, an end that stays is drawn to, and a pull that
  // would reach the crease's midpoint collapses it — the ribbon has no area
  // and nothing is drawn — where the painter drops it.
  float tA = 0.0;
  float tB = 1.0;
  if (u_erodePx > 0.0 && (shrinkA || shrinkB) && len > 0.0){
    if (u_erodePx >= crease * 0.5){
      tA = 0.5;
      tB = 0.5;
    } else {
      if (shrinkA) tA = clamp(u_erodePx / len - a_before, 0.0, 1.0);
      if (shrinkB) tB = 1.0 - clamp(u_erodePx / len - a_after, 0.0, 1.0);
    }
  }
  float t = atA ? tA : tB;
  vec2 pxThis = mix(pxA, pxB, t);
  // The eroded segment is what the dash is centred on, as the painter centres
  // its stroke-dashoffset on the segment it draws.
  float erodedLen = len * (tB - tA);
  // This vertex sits at one end or the other, so the distance along the edge is
  // 0 or the whole length; the rasterizer interpolates between them. The phase
  // is the same at both ends, so the interpolation stays exact.
  float phase = dashPhase(assignment, erodedLen);
  v_alongPx = (atA ? 0.0 : erodedLen) + phase;
  vec2 perpPx = len > 0.0001 ? vec2(-dirPx.y, dirPx.x) / len : vec2(0.0);
  float halfPx = u_halfWidthPx[assignment];
  float side = a_side;
  // Bias toward the viewer so a crease sits on top of the face it lies on —
  // and, where the model has coplanar layers, on top of *that* face and nothing
  // behind it. See RenderSettings.creaseDepthBias. An eroded end takes the
  // depth of the point it moved to, interpolated as the rasterizer would.
  float depthA = toNdcDepth(viewA.z);
  float depthB = toNdcDepth(viewB.z);
  float depth = mix(depthA, depthB, t) - u_depthBias;
${places}
  vec2 offsetPx = perpPx * halfPx * side;
  gl_Position = vec4((pxThis + offsetPx) / halfViewport, depth, 1.0);
}`;

/** Paper in layers: {@link MeshTopology.edgeBeside} says what each half of a ribbon lies on. */
const LAYERED_LINES = {
  declares: `in vec3 a_beside; // 1 + a vertex of its paper, 1 + one across it (0 = none), 1 if that draws it too

// The plane that holds an edge and one vertex beside it: which side of the edge
// the vertex is on, and how much deeper the plane is where the ribbon's + side is.
// Paper seen so nearly edge-on that the ribbon is wider holds it less tight: all
// the way over, it would come forward through what covers it.
vec2 paperBeside(float beside, vec2 pxA, vec2 dirPx, vec2 perpPx, float halfPx, float depthA, float depthB){
  vec3 view = toView(fetchPosition(int(beside + 0.5) - 1));
  vec2 px = toNdc(view) * (u_viewport * 0.5) - pxA;
  float across = dot(px, perpPx) / halfPx;
  float edgeDepth = mix(depthA, depthB, dot(px, dirPx) / dot(dirPx, dirPx));
  float side = across < 0.0 ? -1.0 : 1.0;
  return vec2(side, side * (toNdcDepth(view.z) - edgeDepth) / max(abs(across), 2.0));
}`,
  places: `if (a_beside.x > 0.5 && len > 0.0001){
    vec2 own = paperBeside(a_beside.x, pxA, dirPx, perpPx, halfPx, depthA, depthB);
    vec2 across = a_beside.y < 0.5 ? own : paperBeside(a_beside.y, pxA, dirPx, perpPx, halfPx, depthA, depthB);
    // Two that draw one line each draw the half on their own paper. Past both
    // papers, where they lie on one side of the line, only one of them does.
    bool theirs = across.x != own.x || a_beside.x < a_beside.y;
    if (a_beside.z > 0.5 && side != own.x && theirs) side = 0.0;
    // Lay this half of the ribbon on the paper on its side: the nearer of two, or
    // where there is none, the nearer of the planes the paper on the other goes on in.
    vec2 deeper = side * vec2(own.y, across.y);
    depth += own.x == across.x ? min(deeper.x, deeper.y) : own.x == side ? deeper.x : deeper.y;
  }`,
};

// Exported for the tests that check the GLSL says what the JS expects — the
// uniform array sizes, the aux clip and the erode — since no WebGL2 exists in
// Node to link it; the browser parity bench links it for real.
export const EDGE_VERT = edgeVert(LAYERED_LINES);
export const SEEN_EDGE_VERT = edgeVert(SEEN_LINES.vertex);

const edgeFrag = ({
  declares,
  discards,
}: {
  declares: string;
  discards: string;
}) => `#version 300 es
precision highp float;
// The dash uniforms are declared in both stages, and a uniform shared across
// stages must agree in precision; ints default to highp in a vertex shader.
precision highp int;
in float v_assignment;
in float v_alongPx;
// Codes match EDGE_CODE: 0=B, 1=M, 2=V, 3=aux.
uniform vec3 u_mountainColor;
uniform vec3 u_valleyColor;
uniform vec3 u_borderColor;
uniform vec3 u_auxColor;
// Each kind's opacity, by code: below 1 only where its width fell under a
// pixel and the lost weight came out of alpha (see rasterCreaseInk).
uniform float u_creaseAlpha[${DASH_KINDS}];
// Dash runs for the four drawn kinds, packed [B..., M..., V..., aux...] with
// MAX runs each, and how many of those runs each kind actually uses (0 =
// solid).
uniform float u_dashRuns[${DASH_KINDS * MAX_DASH_RUNS}];
uniform int u_dashCount[${DASH_KINDS}];
out vec4 fragColor;
${declares}
/** True where the dash pattern is "on" at this distance along the edge. */
bool dashOn(int kind, float alongPx){
  int count = u_dashCount[kind];
  if (count <= 0) return true;
  int base = kind * ${MAX_DASH_RUNS};
  float total = 0.0;
  for (int i = 0; i < ${MAX_DASH_RUNS}; i++){
    if (i >= count) break;
    total += u_dashRuns[base + i];
  }
  if (total <= 0.0) return true;
  float pos = mod(alongPx, total);
  float acc = 0.0;
  for (int i = 0; i < ${MAX_DASH_RUNS}; i++){
    if (i >= count) break;
    acc += u_dashRuns[base + i];
    // Even runs are ink, odd runs are gaps, matching setLineDash and
    // stroke-dasharray.
    if (pos < acc) return i - (i / 2) * 2 == 0;
  }
  return true;
}

void main(){
  int assignment = int(v_assignment + 0.5);
  vec3 color = u_borderColor;
  if (assignment == 1) color = u_mountainColor;
  else if (assignment == 2) color = u_valleyColor;
  else if (assignment == ${EDGE_CODE.aux}) color = u_auxColor;
  // Discarding rather than blending to the background: a gap has to show the
  // face behind the crease, and it must not write depth either.
  if (!dashOn(assignment, v_alongPx)) discard;
  ${discards}
  fragColor = vec4(color, u_creaseAlpha[assignment]);
}`;

export const EDGE_FRAG = edgeFrag({ declares: '', discards: '' });
export const SEEN_EDGE_FRAG = edgeFrag(SEEN_LINES.fragment);

/**
 * How one {@link MeshRenderer.render} call composes with the ones around it.
 *
 * Both fields default to today's behaviour — clear the whole buffer, draw every
 * face — so a caller that passes nothing is byte-identical to one written before
 * this existed. That is deliberate: the solver path must not change.
 *
 * They exist because `faceAlpha`, `frontColor` and `backColor` are *uniforms*,
 * so one draw can only express one opacity. A folded figure needs two: the cells
 * whose layer order the kernel resolved are opaque, and the cells it could not
 * order are translucent, which is the honest way to say "these could be either
 * way round". Without `clear` the second draw would erase the first, and without
 * `faceRange` the first would already have painted the faces the second wants.
 */
export interface MeshDrawOptions {
  /**
   * Scoped coverage/mask pass. Applied after material state, reset after
   * drawing. Handed the context outside a batch and the batch's copy of its
   * state inside one, so it must set state through its argument only.
   */
  configureDrawState?: (gl: DrawStateGl) => void;
  /**
   * Clear colour and depth before drawing. Pass `false` for every pass after the
   * first of a multi-pass frame.
   */
  clear?: boolean;
  /**
   * A contiguous run of `topology.faceIndices` to draw, in *indices* (three per
   * triangle). Clamped to the buffer, so an out-of-range request draws less
   * rather than reading past the end.
   */
  faceRange?: { start: number; count: number };
  /**
   * A run of `topology.maskIndices` to draw in place of {@link faceRange}, in
   * indices, clamped to that buffer as `faceRange` is to its own: on a mesh
   * with none it draws nothing. The same program, uniforms and state as a
   * face draw; only where its triangles are read from differs, and the face
   * shader reads a vertex by its index alone (`gl_VertexID`), so a triangle
   * copied there draws exactly as it does from `faceIndices`.
   */
  maskRange?: { start: number; count: number };
  /**
   * A contiguous run of `topology.edgeAssignments` to draw, in **edges**.
   *
   * The crease half of `faceRange`, and it exists for the same reason: a folded
   * figure draws its determined cells opaque and its undetermined ones
   * translucent in a second pass, and each pass has to bring its own creases or
   * they are drawn at the wrong opacity — or, if the second pass simply omitted
   * them, not at all.
   *
   * Expressed in the caller's edge numbering rather than in ribbon vertices,
   * because auxiliary and facet edges are skipped by `buildEdgeQuads` and the
   * mapping is therefore not `6 · index`.
   */
  edgeRange?: { start: number; count: number };
  /**
   * Redraw the triangles set by {@link MeshRenderer.setHighlightTriangles}, mixed
   * toward {@link RenderSettings.highlightColor}. Interactive frames ask for it;
   * an export never does, so the highlight is chrome on the screen and never
   * ink in a file.
   */
  highlight?: boolean;
  /**
   * Mix this draw's faces toward a colour: `[r, g, b, mix]`, each 0..1, laid
   * over the lit paper exactly as the highlight is (`mix(paper, tint, mix)`).
   *
   * For a caller that draws its faces one range at a time and wants some of
   * them tinted — a folded figure's moving set, or paper a fold refuses. Faces
   * only; the creases of the same draw are untouched. Absent, or a mix of 0,
   * draws the paper as it is, and costs nothing unless the draw before it was
   * tinted.
   */
  tint?: readonly [number, number, number, number];
  /**
   * A tint for part of this draw's faces: where a point of the paper at rest
   * (its `originalPosition`, before any displacement) lies on the positive
   * side of `plane` — `[nx, ny, nz, w]`, `nx·x + ny·y + nz·z + w > 0` — the
   * paper takes `tint` in place of {@link tint}. A fold's moving side, cut
   * at the fold line across faces it crosses. Tested at rest, so a face keeps
   * its cut wherever a displacement (a layer spread) moves it.
   */
  tintClip?: {
    plane: readonly [number, number, number, number];
    tint: readonly [number, number, number, number];
  };
}

/**
 * How far a flagged crease end retreats in this frame, in the camera's pixels:
 * the style's fraction of the sheet, times the sheet's extent at the camera's
 * scale — the vector painter's `erode × scene.sheet`, where the scene's sheet
 * is the world extent at that same scale.
 */
export function erodePx(
  settings: Pick<RenderSettings, 'erode'>,
  sheet: number,
  camera: Pick<CameraUniforms, 'scale'>
): number {
  const erode = settings.erode ?? 0;
  if (!(erode > 0) || !(sheet > 0) || !(camera.scale > 0)) return 0;
  return erode * sheet * camera.scale;
}

/**
 * The least length of an aux crease drawn in this frame, in the camera's
 * pixels: {@link shortestAuxCrease} at its scale. 0, which draws every crease,
 * for a renderer that does not know its sheet.
 */
export function minAuxPx(sheet: number, camera: Pick<CameraUniforms, 'scale'>): number {
  if (!(sheet > 0) || !(camera.scale > 0)) return 0;
  return shortestAuxCrease(sheet) * camera.scale;
}

/** Whether a render draws a frame whole, as {@link MeshRendererOptions.simulated} paper has to be. */
function isWhole(options: MeshDrawOptions): boolean {
  const { clear, faceRange, maskRange, edgeRange, configureDrawState } = options;
  return clear !== false && !(faceRange ?? maskRange ?? edgeRange ?? configureDrawState);
}

/** Clamp a face-index count or offset into `[0, limit]`. */
function clampRange(value: number, limit: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(Math.floor(value), Math.max(0, limit));
}

/** A highlight with no colour of its own: the app's default accent blue. */
export const DEFAULT_HIGHLIGHT_COLOR: readonly [number, number, number] = [0.38, 0.69, 0.94];
/** How far a highlighted face is mixed toward its tint. */
export const DEFAULT_HIGHLIGHT_MIX = 0.45;
/** What the tint uniforms hold after a highlight pass: equal to no draw's tint. */
const HIGHLIGHT_TINT_LOADED: readonly [number, number, number, number] = [NaN, NaN, NaN, NaN];

export interface MeshRendererOptions {
  /**
   * Draw paper at its true depth all the way across, as a perspective eye sees
   * it. Without it a panel's depth is mixed straight across the screen from its
   * corners, which sets the middle of a tilted one too far back: lines and layers
   * behind it come through.
   */
  perspectiveDepth?: boolean;
  /**
   * The paper is a simulation's: at any slope, and free to pass through itself. It is
   * drawn at its true depth, and each line where no paper is in front of it
   * (`seenPaper.ts`), so a frame is drawn whole: by one render, outside a draw batch.
   * Left out, the paper is taken to lie in layers, and {@link MeshTopology.edgeBeside} to
   * say what its lines lie on.
   */
  simulated?: boolean;
  /**
   * The unfolded sheet's extent in the mesh's world units (`sheetExtent`), the
   * unit {@link RenderSettings.erode} and the shortest aux crease drawn
   * ({@link minAuxPx}) are fractions of. Absent or 0, neither applies — a
   * renderer that does not know its sheet cannot measure by it.
   */
  sheet?: number;
}

export class MeshRenderer {
  private readonly gl: WebGL2RenderingContext;
  /** Shared with every other mesh on the context ({@link takeMeshPrograms}). */
  private readonly programs: MeshPrograms;
  private readonly faceProgram: WebGLProgram;
  private readonly edgeProgram: WebGLProgram;
  private readonly paper: Elements;
  private readonly edgeBuffer: WebGLBuffer;
  /** What each ribbon vertex is told of its paper (`a_beside` or `a_own`), or null for nothing. */
  private readonly besideBuffer: WebGLBuffer | null = null;
  private readonly edgeVao: WebGLVertexArrayObject;
  /** `MeshTopology.maskIndices` on the GPU, behind a VAO of its own, or null for none. */
  private readonly masks: (Elements & { count: number }) | null;
  private readonly faceCount: number;
  private readonly edgeVertexCount: number;
  /** Ribbon vertex offset per source edge — see {@link buildEdgeQuads}. */
  private readonly edgeVertexStart: Uint32Array;
  /** Where the ribbons of the drawn-on aux lines start: past every other edge's. */
  private readonly drawnOnVertexStart: number;
  /** The drawn-on aux lines' ends (`MeshTopology.virtual`), or null for none. */
  private readonly virtual: { texture: WebGLTexture; start: number; width: number } | null;
  /**
   * The fold tables (`foldEdgeTexels`) on the GPU, built by the first frame
   * that draws a fold as one only past an angle: undefined until then, null
   * for a mesh with no fold. The topology is held until they are built.
   */
  private foldTable: FoldTable | null | undefined;
  private foldTopology: MeshTopology | null;
  private readonly textureDim: number;
  /** See {@link MeshRendererOptions.sheet}. */
  private readonly sheet: number;
  private readonly perspectiveDepth: boolean;
  private readonly simulated: boolean;
  private readonly faceUniforms: UniformLocations;
  private readonly edgeUniforms: UniformLocations;
  private disposed = false;
  /** The mesh's triangles, kept to cut highlight subsets from. */
  private readonly faceIndices: Uint32Array;
  /** What a simulated mesh's lines are looked up through; null for any other. */
  private table: PaperTable | null = null;
  /** The mesh in the order of its finished fold, or null to draw it by depth ({@link setFoldedOrder}). */
  private ordered: { paper: OrderedDraw; corners: Elements } | null = null;
  private highlight: Elements | null = null;
  /** Indices (three per triangle) in the highlight buffer. */
  private highlightCount = 0;
  /**
   * The tint the face program's `u_tintColor`/`u_tintMix` hold now, or null
   * while they mix nothing — so a run of untinted draws uploads nothing, and a
   * tinted one only when it differs from the draw before it.
   */
  private loadedTint: readonly [number, number, number, number] | null = null;
  /** The clipped tint the face program holds now (`u_clipOn` on), or null while it holds none. */
  private loadedClip: NonNullable<MeshDrawOptions['tintClip']> | null = null;
  /** Scoped to one synchronous frame; nothing survives another context user. */
  private drawBatch: {
    /** The program and the VAO bound by the batch's last draw. */
    program?: WebGLProgram;
    vao?: WebGLVertexArrayObject;
    face?: { camera: CameraUniforms; settings: RenderSettings };
    edge?: {
      camera: CameraUniforms;
      settings: RenderSettings;
      inks: ReturnType<typeof rasterCreaseInk>[];
    };
    /** The fixed-function state the batch has asked for and sent (`drawBatchState`). */
    state: DrawBatchState;
  } | null = null;

  /** Reuse pipeline uniforms across range draws of one immutable mesh/frame,
   * and send a draw's fixed-function state only where it changes.
   * The callback may call render, and set coverage/depth state and clear
   * through the copy it is handed, never on the context itself: the copy would
   * not see it. It must not change programs, VAOs or textures. Camera/settings
   * objects must stay immutable within this scope. Ordinary renders never cache.
   * While it runs, another mesh's draw, batch or construction on the context
   * and every `GlCore` call that touches GL throw (`assertNoOpenDrawBatch`).
   * The end puts the context back in its rest state (`restoreRestState`), the
   * state the batch found.
   */
  withDrawBatch(draw: (gl: DrawStateGl) => void): void {
    if (this.drawBatch) throw new Error('Nested mesh draw batch');
    const gl = this.gl;
    const state = drawBatchState(gl);
    this.drawBatch = { state };
    let returned: unknown;
    try {
      returned = draw(state);
    } finally {
      this.drawBatch = null;
      state.end();
      restoreRestState(gl);
    }
    // An async callback type-checks as `(gl) => void`, but whatever it does
    // after its first await runs after this end, on a closed copy and outside
    // the batch: refuse it here, where its author will see it.
    if (typeof (returned as { then?: unknown } | undefined)?.then === 'function') {
      throw new Error('A mesh draw batch’s callback must not be async');
    }
  }

  constructor(
    private readonly core: GlCore,
    topology: MeshTopology,
    options: MeshRendererOptions = {}
  ) {
    const gl = core.gl;
    assertNoOpenDrawBatch(gl);
    this.gl = gl;
    this.textureDim = topology.textureDim;
    this.sheet = Math.max(0, options.sheet ?? 0);
    this.simulated = options.simulated ?? false;
    this.perspectiveDepth = this.simulated || (options.perspectiveDepth ?? false);
    this.faceCount = topology.faceIndices.length;
    this.faceIndices = topology.faceIndices;

    this.programs = takeMeshPrograms(core, this.simulated);
    this.faceProgram = this.programs.face;
    this.edgeProgram = this.programs.edge;
    this.faceUniforms = this.programs.faceUniforms;
    this.edgeUniforms = this.programs.edgeUniforms;

    // Face pass: positions come from the texture via gl_VertexID, so the VAO
    // only holds the element buffer (no vertex attributes).
    this.paper = uploadElements(gl, topology.faceIndices);

    // The mask copy the same way: an element buffer and nothing else, in a
    // VAO of its own.
    this.masks = topology.maskIndices?.length
      ? { ...uploadElements(gl, topology.maskIndices), count: topology.maskIndices.length }
      : null;

    // Edge pass: each drawn crease becomes a 2-triangle screen-space ribbon (6
    // vertices), interleaved as `EDGE_ATTRS` lists it. Facet edges (the
    // triangulation diagonals, 4) are skipped — they are not lines anyone drew;
    // auxiliary creases (3) are built and clipped away by the shader unless the
    // settings show them.
    const { interleaved, vertexStart } = buildEdgeQuads(topology);
    this.edgeVertexCount = interleaved.length / EDGE_STRIDE;
    this.edgeVertexStart = vertexStart;
    const drawnOn = topology.edgeTriangles?.findIndex((triangle) => triangle >= 0) ?? -1;
    this.drawnOnVertexStart = drawnOn < 0 ? this.edgeVertexCount : vertexStart[drawnOn]!;
    this.edgeVao = createVao(gl);
    gl.bindVertexArray(this.edgeVao);
    this.edgeBuffer = uploadFloats(gl, interleaved);
    const stride = EDGE_STRIDE * 4;
    for (const [name, offset] of EDGE_ATTRS) {
      const loc = gl.getAttribLocation(this.edgeProgram, name);
      if (loc < 0) continue;
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 1, gl.FLOAT, false, stride, offset * 4);
    }
    const { edgeBeside, edgeTwice } = topology;
    if (this.simulated) {
      this.besideBuffer = this.tell('a_own', 2, ownVertices(topology, vertexStart));
      this.table = uploadPaperTable(gl, topology.faceIndices, null);
    } else if (edgeBeside) {
      // Left out, the attribute reads 0 for every vertex, which says nothing.
      this.besideBuffer = this.tell(
        'a_beside',
        3,
        besideVertices(edgeBeside, edgeTwice, vertexStart)
      );
    }

    gl.bindVertexArray(null);
    this.virtual = uploadVirtualVertices(gl, topology.virtual);
    this.foldTopology = topology;
  }

  /** Give every ribbon vertex `size` numbers for an attribute of the edge program. */
  private tell(attribute: string, size: number, data: Float32Array): WebGLBuffer {
    const gl = this.gl;
    const buffer = uploadFloats(gl, data);
    const loc = gl.getAttribLocation(this.edgeProgram, attribute);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    return buffer;
  }

  /**
   * Draw the mesh in the order of its finished flat fold, or by depth alone for null:
   * `foldedOrder.ts` says what that settles. Only {@link MeshRendererOptions.simulated}
   * paper has a use for it, and translucent paper is drawn by depth either way.
   */
  setFoldedOrder(order: FoldedOrder | null): void {
    const gl = this.gl;
    assertNoOpenDrawBatch(gl);
    if (!this.table) throw new Error('Only simulated paper is drawn in its folded order');
    const mesh = order && orderedMesh(this.faceCount / 3, order);
    deletePaperTable(gl, this.table);
    this.table = uploadPaperTable(gl, this.faceIndices, order && mesh && { order, mesh });
    this.dropOrder();
    if (!mesh) return;
    this.ordered = {
      paper: new OrderedDraw(gl, mesh),
      corners: uploadElements(gl, mesh.corners),
    };
    gl.bindVertexArray(null);
  }

  private dropOrder(): void {
    if (!this.ordered) return;
    deleteElements(this.gl, this.ordered.corners);
    this.ordered = null;
  }

  /**
   * The triangles a frame drawn with `highlight` redraws tinted — a pinned
   * face, say. Triangle indices into the mesh; any outside it are ignored, and
   * null or an empty list highlights nothing.
   */
  setHighlightTriangles(triangles: ArrayLike<number> | null): void {
    const gl = this.gl;
    // It binds VAOs, so a batch open now no longer knows which one is bound.
    if (this.drawBatch) this.drawBatch.vao = undefined;
    if (this.highlight) deleteElements(gl, this.highlight);
    this.highlight = null;
    this.highlightCount = 0;
    const triangleCount = this.faceCount / 3;
    const subset: number[] = [];
    for (let i = 0; i < (triangles?.length ?? 0); i += 1) {
      const triangle = triangles![i]!;
      if (!Number.isInteger(triangle) || triangle < 0 || triangle >= triangleCount) continue;
      subset.push(
        this.faceIndices[triangle * 3]!,
        this.faceIndices[triangle * 3 + 1]!,
        this.faceIndices[triangle * 3 + 2]!
      );
    }
    if (subset.length === 0) return;
    this.highlight = uploadElements(gl, Uint32Array.from(subset));
    gl.bindVertexArray(null);
    this.highlightCount = subset.length;
  }

  render(
    camera: CameraUniforms,
    settings: RenderSettings,
    target: WebGLFramebuffer | null,
    options: MeshDrawOptions = {}
  ): void {
    const gl = this.gl;
    const batch = this.drawBatch;
    if (!batch) assertNoOpenDrawBatch(gl);
    if (this.simulated && (batch || !isWhole(options))) {
      throw new Error('Simulated paper is drawn a whole frame at a time');
    }
    const translucent = settings.faceAlpha < 1;
    const hides = settings.showFaces && !translucent;
    const drawsEdges = settings.showEdges && this.edgeVertexCount > 0;
    const ordered = hides ? this.ordered : null;
    if (this.simulated && hides && drawsEdges) this.lookAtPaper(camera, settings);
    // Fixed-function state goes to the batch's copy inside a batch, which sends
    // only what changes just before each draw or clear (`drawBatchState`), and
    // straight to the context outside one. Either way it is asked for in full,
    // so a draw sees the same state in both.
    const s: DrawStateGl = batch ? batch.state : gl;
    s.bindFramebuffer(gl.FRAMEBUFFER, target);
    // The buffer may be larger than this render: it is shared by every inline
    // simulation window and sized to the largest of them, so each one draws into
    // the corner it needs.
    s.viewport(0, 0, camera.width, camera.height);
    s.colorMask(true, true, true, true);
    s.disable(gl.STENCIL_TEST);
    s.stencilMask(0xff);
    s.depthMask(true);
    s.enable(gl.DEPTH_TEST);
    s.depthFunc(gl.LEQUAL);
    if (options.clear ?? true) {
      // Straight (non-premultiplied) alpha, matching the context GlCore requests,
      // so the colour is left alone and only the alpha decides what shows through
      // — except at zero alpha, which clears to transparent *black* rather than to
      // the background colour nothing is going to show.
      //
      // Under straight alpha the two are the same picture, because the colour of a
      // fully transparent pixel is never read. WebKit reads it anyway: it
      // composites the drawing buffer as premultiplied whatever the context
      // attribute asked for, so `(r, g, b, 0)` reaches the page as `r, g, b`
      // *added* to whatever is behind the canvas. That is what put a grey
      // rectangle behind the welcome screen's figure on iOS Safari — `--bg-canvas`
      // #1b1f27 summed with the page's #282c34, measured as exactly #434b5b, and a
      // white one under the light theme, where the sum clips.
      //
      // Zeroing the colour is a no-op wherever the attribute is honoured, and the
      // only spelling that reads as "nothing here" under both interpretations.
      const backgroundAlpha = settings.backgroundAlpha ?? 1;
      const background = backgroundAlpha > 0 ? settings.background : TRANSPARENT;
      // Straight to the context even in a batch: no draw reads them, and a
      // batch's own clears (`renderSpatialMesh`'s) clear stencil alone.
      gl.clearColor(background[0], background[1], background[2], backgroundAlpha);
      gl.clearDepth(1);
      // Scissored to the viewport, because `clear` otherwise ignores it and
      // covers the whole shared buffer — which is sized for the largest window
      // in use, a power of two while sizes change, so it is often larger than
      // the window drawing. Unscissored, a buffer grown to 2048x2048 by a deep
      // zoom makes every render pay a full-buffer clear of a multisampled
      // colour buffer plus depth, whatever size the window drawing is:
      // measured flat at ~7.5ms per render across a 23x range of viewport
      // areas in WebKit, against ~2.8ms at a 512x512 buffer. Chromium hides it
      // behind a fast-clear path, which is why this only ever showed up on
      // Safari and the desktop shell.
      //
      // Safe because the viewport rect is the only part anyone reads: the frame
      // leaves through `createImageBitmap(canvas, 0, h - height, width, height)`,
      // exactly this rect. Keeping a previous window's pixels out of this one's
      // crop is what the clear is for, and clearing the crop does that.
      s.enable(gl.SCISSOR_TEST);
      s.scissor(0, 0, camera.width, camera.height);
      s.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      s.disable(gl.SCISSOR_TEST);
    }

    /** Whether a pass of this render blends, and so set the blend function. */
    let blended = false;
    if (settings.showFaces) {
      if (translucent) {
        s.enable(gl.BLEND);
        s.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        s.depthMask(false);
        blended = true;
      } else {
        s.disable(gl.BLEND);
        s.depthMask(true);
      }
      // A run of the mask copy reads its triangles through the mask VAO, any
      // other draw through the face VAO: one program and its uniforms either way.
      const masked = options.maskRange !== undefined;
      const range = masked ? options.maskRange : options.faceRange;
      const limit = masked ? (this.masks?.count ?? 0) : this.faceCount;
      this.bind(
        this.faceProgram,
        (masked && this.masks ? this.masks : (ordered?.corners ?? this.paper)).vao
      );
      if (batch?.face?.camera !== camera || batch.face.settings !== settings) {
        this.bindCommon(this.faceProgram, this.faceUniforms, camera);
        this.setFloat(
          this.faceProgram,
          this.faceUniforms,
          'u_displacementScale',
          settings.displacementScale ?? 1
        );
        this.setVec3(this.faceProgram, this.faceUniforms, 'u_frontColor', settings.frontColor);
        this.setVec3(this.faceProgram, this.faceUniforms, 'u_backColor', settings.backColor);
        this.setVec3(this.faceProgram, this.faceUniforms, 'u_lightDir', settings.lightDir);
        this.setFloat(
          this.faceProgram,
          this.faceUniforms,
          'u_lighting',
          settings.lighting ? shadeStrength(settings.lightStrength) : 0
        );
        this.setFloat(this.faceProgram, this.faceUniforms, 'u_alpha', settings.faceAlpha);
        this.setFloat(
          this.faceProgram,
          this.faceUniforms,
          'u_strainMode',
          settings.colorMode === 'strain' ? 1 : 0
        );
        this.setFloat(
          this.faceProgram,
          this.faceUniforms,
          'u_strainClip',
          settings.strainClip ?? 5
        );
        this.setFloat(this.faceProgram, this.faceUniforms, 'u_tintMix', 0);
        this.loadedTint = null;
        this.setFloat(this.faceProgram, this.faceUniforms, 'u_clipOn', 0);
        this.loadedClip = null;
        if (batch) batch.face = { camera, settings };
      }
      this.loadTint(options.tint && options.tint[3] > 0 ? options.tint : null);
      this.loadClip(options.tintClip ?? null);

      const first = clampRange(range?.start ?? 0, limit);
      const count = clampRange(range?.count ?? limit - first, limit - first);
      options.configureDrawState?.(s);
      if (ordered) {
        const [program, uniforms] = [this.faceProgram, this.faceUniforms];
        this.bindTriangles(program, uniforms, this.table!);
        this.setFloat(program, uniforms, 'u_byCorner', 1);
        this.paintInOrder(ordered.paper, program, uniforms, camera);
        this.setFloat(program, uniforms, 'u_byCorner', 0);
      } else if (count > 0) {
        batch?.state.flush();
        // UNSIGNED_INT indices, so the byte offset is four per index.
        gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, first * 4);
      }

      // The same triangles through the same shader, so they land at the same
      // depth and LEQUAL lets them over: a highlighted face that is hidden stays
      // hidden. Before the creases, which draw on top of the tint.
      if (options.highlight && this.highlight) {
        gl.bindVertexArray(this.highlight.vao);
        // Highlight changes the bound VAO and tint uniforms.
        if (batch) {
          batch.vao = this.highlight.vao;
          batch.face = undefined;
        }
        this.setVec3(
          this.faceProgram,
          this.faceUniforms,
          'u_tintColor',
          settings.highlightColor ?? DEFAULT_HIGHLIGHT_COLOR
        );
        this.setFloat(
          this.faceProgram,
          this.faceUniforms,
          'u_tintMix',
          settings.highlightMix ?? DEFAULT_HIGHLIGHT_MIX
        );
        // Not a tint any draw asked for, so the next tinted draw always uploads.
        this.loadedTint = HIGHLIGHT_TINT_LOADED;
        // The highlight is the whole triangle's: no clip.
        this.setFloat(this.faceProgram, this.faceUniforms, 'u_clipOn', 0);
        this.loadedClip = null;
        batch?.state.flush();
        // Paper the fold's order hides can be nearer than what was painted over it.
        if (ordered) s.depthFunc(gl.EQUAL);
        gl.drawElements(gl.TRIANGLES, this.highlightCount, gl.UNSIGNED_INT, 0);
        if (ordered) s.depthFunc(gl.LEQUAL);
      }
    }

    if (drawsEdges) {
      // Each kind at its own pen's width in device pixels, by assignment code,
      // through the same frame shrink and raster floor, so an inline window
      // thins all four alike. camera.width is device px.
      const cached = batch?.edge;
      const reuse = cached?.camera === camera && cached.settings === settings;
      const inks = reuse
        ? cached.inks
        : creaseWidthsPx(settings).map((widthPx) =>
            rasterCreaseInk(widthPx, settings, camera.width, camera.height)
          );
      const showAux = settings.showAux ?? false;
      // A hidden aux ribbon is clipped before it reaches a fragment, so its
      // alpha has nothing to blend.
      const faded = inks.some((ink, code) => ink.alpha < 1 && (showAux || code !== EDGE_CODE.aux));
      if (faded) {
        s.enable(gl.BLEND);
        // Colour blends against what is behind, but coverage must not: scaling
        // the frame's own alpha by a faded crease's would punch a hole through
        // the paper on a transparent-backed window.
        s.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        blended = true;
      } else {
        s.disable(gl.BLEND);
      }
      // A crease this faint has nothing to occlude, and writing depth would
      // order the translucent ribbons against each other.
      const writesDepth = !faded && (settings.creaseWritesDepth ?? true);
      s.depthMask(writesDepth);
      this.bind(this.edgeProgram, this.edgeVao);
      if (!reuse) {
        this.bindCommon(this.edgeProgram, this.edgeUniforms, camera);
        this.bindVirtual();
        this.bindFoldTable(settings.foldEdgeAngle);
        if (this.table) this.bindSeenPaper(this.table, hides);
        this.setFloat(
          this.edgeProgram,
          this.edgeUniforms,
          'u_displacementScale',
          settings.displacementScale ?? 1
        );
        this.setVec3(
          this.edgeProgram,
          this.edgeUniforms,
          'u_mountainColor',
          settings.mountainColor
        );
        this.setVec3(this.edgeProgram, this.edgeUniforms, 'u_valleyColor', settings.valleyColor);
        this.setVec3(this.edgeProgram, this.edgeUniforms, 'u_borderColor', settings.borderColor);
        this.setVec3(
          this.edgeProgram,
          this.edgeUniforms,
          'u_auxColor',
          settings.auxColor ?? settings.borderColor
        );
        gl.uniform1fv(
          this.location(this.edgeProgram, this.edgeUniforms, 'u_halfWidthPx'),
          Float32Array.from(inks, (ink) => ink.widthPx * 0.5)
        );
        gl.uniform1fv(
          this.location(this.edgeProgram, this.edgeUniforms, 'u_creaseAlpha'),
          Float32Array.from(inks, (ink) => ink.alpha)
        );
        this.setFloat(this.edgeProgram, this.edgeUniforms, 'u_showAux', showAux ? 1 : 0);
        // The painter's `erode × sheet` in this frame's pixels: the sheet at the
        // camera's scale, which is why it is computed here rather than resolved
        // into the settings once.
        this.setFloat(
          this.edgeProgram,
          this.edgeUniforms,
          'u_erodePx',
          erodePx(settings, this.sheet, camera)
        );
        this.setFloat(
          this.edgeProgram,
          this.edgeUniforms,
          'u_minAuxPx',
          minAuxPx(this.sheet, camera)
        );
        this.setFloat(
          this.edgeProgram,
          this.edgeUniforms,
          'u_depthBias',
          settings.creaseDepthBias ?? DEFAULT_CREASE_DEPTH_BIAS
        );
        // Dash runs are lengths along the crease in the same device pixels, so a
        // shrinking crease has to take its pattern with it or a thumbnail reads as
        // two long dashes rather than as a dashed line.
        this.setDash(settings.creaseDash, creaseFrameScale(settings, camera.width, camera.height));
        if (batch) batch.edge = { camera, settings, inks };
      }

      const edges = this.edgeVertexStart.length - 1;
      const firstEdge = clampRange(options.edgeRange?.start ?? 0, edges);
      const edgeCount = clampRange(
        options.edgeRange?.count ?? edges - firstEdge,
        edges - firstEdge
      );
      const firstVertex = this.edgeVertexStart[firstEdge]!;
      const endVertex = this.edgeVertexStart[firstEdge + edgeCount]!;
      options.configureDrawState?.(s);
      // The drawn-on lines first, though they are listed last, and hiding nothing: a
      // fold is drawn over the ones it meets, as in the vector picture.
      const drawnOn = Math.min(Math.max(firstVertex, this.drawnOnVertexStart), endVertex);
      if (endVertex > drawnOn) {
        s.depthMask(false);
        batch?.state.flush();
        gl.drawArrays(gl.TRIANGLES, drawnOn, endVertex - drawnOn);
        s.depthMask(writesDepth);
      }
      if (drawnOn > firstVertex) {
        batch?.state.flush();
        gl.drawArrays(gl.TRIANGLES, firstVertex, drawnOn - firstVertex);
      }
    }

    // Inside a batch these are asks that the next draw's own replace, since
    // every render asks each of them before it draws, and so cost nothing; the
    // batch's end puts the context back (`restoreRestState`).
    s.depthMask(true);
    s.colorMask(true, true, true, true);
    s.disable(gl.STENCIL_TEST);
    s.stencilMask(0xff);
    // Back to the state GlCore established at context creation. The solver's
    // compute passes share this context and never set blending themselves, so a
    // pass left enabled here would silently blend the next solve step into the
    // last one instead of replacing it.
    s.disable(gl.BLEND);
    // And the blend function back to GL's own, which no other user of this
    // context sets: a draw batch puts back the state it found, and can know the
    // blend function it found only if every blended render outside a batch puts
    // it back too. No draw reads it with blending off, so no picture changes.
    // Not inside a batch, where it would be no free ask: an unblended draw asks
    // for no blend function, so the next one would send this, and the next
    // blended draw its own function again. The batch's end puts it back instead
    // (`restoreRestState`).
    if (blended && !batch) s.blendFunc(gl.ONE, gl.ZERO);
    if (!batch) gl.bindVertexArray(null);
  }

  dispose(): void {
    // Once only: a second leave would take the programs from another mesh.
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    leaveMeshPrograms(this.programs);
    deleteElements(gl, this.paper);
    gl.deleteBuffer(this.edgeBuffer);
    if (this.besideBuffer) gl.deleteBuffer(this.besideBuffer);
    gl.deleteVertexArray(this.edgeVao);
    if (this.masks) deleteElements(gl, this.masks);
    if (this.virtual) gl.deleteTexture(this.virtual.texture);
    if (this.foldTable) gl.deleteTexture(this.foldTable.texture);
    if (this.highlight) deleteElements(gl, this.highlight);
    if (this.table) deletePaperTable(gl, this.table);
    this.dropOrder();
  }

  /**
   * Make `program` and `vao` current. Inside a draw batch, only what the
   * batch's last draw left different: a run of mask draws and paints switches
   * the VAO alone, since both use the face program.
   */
  private bind(program: WebGLProgram, vao: WebGLVertexArrayObject): void {
    const gl = this.gl;
    const batch = this.drawBatch;
    if (batch?.vao !== vao) {
      gl.bindVertexArray(vao);
      if (batch) batch.vao = vao;
    }
    if (batch?.program !== program) {
      gl.useProgram(program);
      if (batch) batch.program = program;
    }
  }

  /**
   * The drawn-on aux lines' table on unit 3, past the three `bindCommon` fills.
   * A mesh with none starts its virtual vertices past every index, so the
   * shader never reads the sampler and it can stay on unit 0.
   */
  private bindVirtual(): void {
    const gl = this.gl;
    if (this.virtual) {
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, this.virtual.texture);
    }
    this.setInt(this.edgeProgram, this.edgeUniforms, 'u_virtual', this.virtual ? 3 : 0);
    this.setInt(
      this.edgeProgram,
      this.edgeUniforms,
      'u_virtualStart',
      this.virtual?.start ?? NO_VIRTUAL_VERTICES
    );
    this.setInt(this.edgeProgram, this.edgeUniforms, 'u_virtualDim', this.virtual?.width ?? 1);
  }

  /**
   * The fold tables on `FOLD_TABLE_UNIT` and the angle's cosine, for a frame that draws a
   * fold as one only past an angle; off for any other, and for a mesh with no
   * fold, which no angle changes. Built on the unit they are bound to, so the
   * upload unbinds nothing another unit holds. The uniforms are sent only when
   * the program, which every mesh on the context shares, holds another mesh's
   * or none: see `MeshPrograms.foldRule`.
   */
  private bindFoldTable(angle: number | undefined): void {
    const gl = this.gl;
    let table: FoldTable | null = null;
    if (angle !== undefined) {
      gl.activeTexture(gl.TEXTURE0 + FOLD_TABLE_UNIT);
      if (this.foldTable === undefined) {
        const topology = this.foldTopology!;
        this.foldTopology = null;
        this.foldTable = uploadFoldTable(gl, foldEdgeTables(topology));
      }
      table = this.foldTable;
      if (table) gl.bindTexture(gl.TEXTURE_2D, table.texture);
    }
    const cos = table && angle !== undefined ? foldEdgeCosine(angle) : null;
    const loaded = this.programs.foldRule;
    if (!table || cos === null) {
      // Off, the shader reads none of the rest.
      if (loaded === null) return;
      this.programs.foldRule = null;
      this.setFloat(this.edgeProgram, this.edgeUniforms, 'u_foldsByAngle', 0);
      return;
    }
    if (loaded?.table === table && loaded.cos === cos) return;
    this.programs.foldRule = { table, cos };
    this.setFloat(this.edgeProgram, this.edgeUniforms, 'u_foldsByAngle', 1);
    this.setInt(this.edgeProgram, this.edgeUniforms, 'u_foldTable', FOLD_TABLE_UNIT);
    this.setInt(this.edgeProgram, this.edgeUniforms, 'u_foldTableDim', table.width);
    this.setInt(this.edgeProgram, this.edgeUniforms, 'u_foldVertexRow', table.vertexRow);
    this.setInt(this.edgeProgram, this.edgeUniforms, 'u_foldListRow', table.listRow);
    this.setFloat(this.edgeProgram, this.edgeUniforms, 'u_foldCos', cos);
  }

  /**
   * See which paper shows at each pixel of a frame, for {@link bindSeenPaper}: drawn as the
   * frame will be, into a target of the context's own.
   */
  private lookAtPaper(camera: CameraUniforms, settings: RenderSettings): void {
    const gl = this.gl;
    const { program, uniforms, seen } = this.programs.look!;
    // The last frame's lines read what this draws into.
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, null);
    seen.begin(camera.width, camera.height);
    gl.useProgram(program);
    this.bindCommon(program, uniforms, camera);
    this.setFloat(program, uniforms, 'u_displacementScale', settings.displacementScale ?? 1);
    this.bindTriangles(program, uniforms, this.table!);
    if (this.ordered) {
      gl.bindVertexArray(this.ordered.corners.vao);
      this.paintInOrder(this.ordered.paper, program, uniforms, camera);
    } else {
      gl.bindVertexArray(seen.vao);
      gl.drawArrays(gl.TRIANGLES, 0, this.faceCount);
    }
  }

  /** Paint the paper in its finished fold's order, with a program that is given its corners. */
  private paintInOrder(
    paper: OrderedDraw,
    program: WebGLProgram,
    cache: UniformLocations,
    { width, height }: CameraUniforms
  ): void {
    paper.paint(width, height, (layer) => this.setInt(program, cache, 'u_covered', layer));
  }

  /** The mesh's triangles on unit 5, for a program to look up by number. */
  private bindTriangles(program: WebGLProgram, cache: UniformLocations, table: PaperTable): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, table.triangles);
    this.setInt(program, cache, 'u_triangles', 5);
    this.setInt(program, cache, 'u_trianglesDim', table.trianglesDim);
    this.setInt(program, cache, 'u_largest', table.largest);
  }

  /**
   * What simulated paper's lines are looked up in: the frame as {@link lookAtPaper} saw it on
   * unit 4, unless its paper hides nothing, and the finished fold's order on units 6 and 7. A sampler
   * with nothing to read is never read, and shares the triangles' unit.
   */
  private bindSeenPaper(table: PaperTable, looked: boolean): void {
    const gl = this.gl;
    const [program, cache] = [this.edgeProgram, this.edgeUniforms];
    if (looked) {
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, this.programs.look!.seen.triangles);
    }
    this.setInt(program, cache, 'u_seen', looked ? 4 : 5);
    this.setFloat(program, cache, 'u_looked', looked ? 1 : 0);
    this.bindTriangles(program, cache, table);
    const { fold } = table;
    if (fold) {
      gl.activeTexture(gl.TEXTURE6);
      gl.bindTexture(gl.TEXTURE_2D, fold.over);
      gl.activeTexture(gl.TEXTURE7);
      gl.bindTexture(gl.TEXTURE_2D, fold.covering);
    }
    this.setInt(program, cache, 'u_over', fold ? 6 : 5);
    this.setInt(program, cache, 'u_overDim', fold?.overDim ?? 1);
    this.setInt(program, cache, 'u_covering', fold ? 7 : 5);
    this.setInt(program, cache, 'u_coveringDim', fold?.coveringDim ?? 1);
    this.setInt(program, cache, 'u_faces', fold?.faces ?? 0);
  }

  private bindCommon(program: WebGLProgram, cache: UniformLocations, camera: CameraUniforms): void {
    const gl = this.gl;
    // Position textures live in the solver's GlCore; bind them to units 0/1.
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.core.getTexture('u_lastPosition'));
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.core.getTexture('u_originalPosition'));
    // Unit 2 carries the velocity texture, whose alpha is the per-node strain the
    // strain colour mode reads. Bound for every pass so the face program can
    // sample it without a separate binding path.
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.core.getTexture('u_lastVelocity'));
    this.setInt(program, cache, 'u_lastPosition', 0);
    this.setInt(program, cache, 'u_originalPosition', 1);
    this.setInt(program, cache, 'u_lastVelocity', 2);
    this.setInt(program, cache, 'u_textureDim', this.textureDim);
    this.setVec3(program, cache, 'u_center', camera.center);
    this.setMat3(program, cache, 'u_view', camera.rotation);
    this.setFloat(program, cache, 'u_scale', camera.scale);
    this.setVec2(program, cache, 'u_viewport', [camera.width, camera.height]);
    // Always uploaded: a uniform keeps its value, so a centred camera after a
    // shifted one has to put the zero back.
    this.setVec2(
      program,
      cache,
      'u_principal',
      camera.principal ? [camera.principal[0], camera.principal[1]] : [0, 0]
    );
    this.setFloat(program, cache, 'u_depthRange', camera.depthRange);
    this.setFloat(program, cache, 'u_camDist', camera.camDist);
    this.setFloat(program, cache, 'u_perspectiveDepth', this.perspectiveDepth ? 1 : 0);
  }

  /** Put `tint` in the face program's tint uniforms, unless they hold it already. */
  private loadTint(tint: readonly [number, number, number, number] | null): void {
    const loaded = this.loadedTint;
    if (!tint && !loaded) return;
    if (tint && loaded && tint.every((value, i) => value === loaded[i])) return;
    if (tint)
      this.setVec3(this.faceProgram, this.faceUniforms, 'u_tintColor', [tint[0], tint[1], tint[2]]);
    this.setFloat(this.faceProgram, this.faceUniforms, 'u_tintMix', tint ? tint[3] : 0);
    // A copy, so a caller reusing its array cannot make a stale upload look current.
    this.loadedTint = tint ? [tint[0], tint[1], tint[2], tint[3]] : null;
  }

  /** Put `clip` in the face program's clip uniforms, unless they hold it already; null turns it off. */
  private loadClip(clip: NonNullable<MeshDrawOptions['tintClip']> | null): void {
    const loaded = this.loadedClip;
    if (!clip && !loaded) return;
    if (
      clip &&
      loaded &&
      clip.plane.every((value, i) => value === loaded.plane[i]) &&
      clip.tint.every((value, i) => value === loaded.tint[i])
    ) {
      return;
    }
    const gl = this.gl;
    if (clip) {
      gl.uniform4f(
        this.location(this.faceProgram, this.faceUniforms, 'u_clipPlane'),
        clip.plane[0],
        clip.plane[1],
        clip.plane[2],
        clip.plane[3]
      );
      gl.uniform4f(
        this.location(this.faceProgram, this.faceUniforms, 'u_clipTint'),
        clip.tint[0],
        clip.tint[1],
        clip.tint[2],
        clip.tint[3]
      );
    }
    this.setFloat(this.faceProgram, this.faceUniforms, 'u_clipOn', clip ? 1 : 0);
    // A copy, as the tint's is.
    this.loadedClip = clip
      ? {
          plane: [...clip.plane] as [number, number, number, number],
          tint: [...clip.tint] as [number, number, number, number],
        }
      : null;
  }

  private setDash(dash: CreaseDash | undefined, scale: number): void {
    const { runs, counts } = packCreaseDash(dash);
    if (scale !== 1) {
      for (let i = 0; i < runs.length; i += 1) runs[i] = (runs[i] ?? 0) * scale;
    }
    const gl = this.gl;
    gl.uniform1fv(this.location(this.edgeProgram, this.edgeUniforms, 'u_dashRuns'), runs);
    gl.uniform1iv(this.location(this.edgeProgram, this.edgeUniforms, 'u_dashCount'), counts);
  }

  private location(
    program: WebGLProgram,
    cache: UniformLocations,
    name: string
  ): WebGLUniformLocation | null {
    let location = cache.get(name);
    if (location === undefined) {
      location = this.gl.getUniformLocation(program, name);
      cache.set(name, location);
    }
    return location;
  }

  private setInt(p: WebGLProgram, c: UniformLocations, n: string, v: number): void {
    this.gl.uniform1i(this.location(p, c, n), v);
  }
  private setFloat(p: WebGLProgram, c: UniformLocations, n: string, v: number): void {
    this.gl.uniform1f(this.location(p, c, n), v);
  }
  private setVec2(p: WebGLProgram, c: UniformLocations, n: string, v: [number, number]): void {
    this.gl.uniform2f(this.location(p, c, n), v[0], v[1]);
  }
  private setVec3(
    p: WebGLProgram,
    c: UniformLocations,
    n: string,
    v: readonly [number, number, number]
  ): void {
    this.gl.uniform3f(this.location(p, c, n), v[0], v[1], v[2]);
  }
  /**
   * `Mat3` is row-major and GLSL's `mat3` is column-major, so this transposes on
   * the way in — the one place the two conventions meet. WebGL2 supports the
   * transpose flag (WebGL1 did not), so no shuffled copy is made per frame.
   */
  private setMat3(p: WebGLProgram, c: UniformLocations, n: string, v: Mat3): void {
    this.gl.uniformMatrix3fv(this.location(p, c, n), true, v as unknown as number[]);
  }
}

/** Where a program's uniforms are, by name, each found the first time it is set. */
type UniformLocations = Map<string, WebGLUniformLocation | null>;

/** The programs a mesh is drawn with. */
interface MeshPrograms {
  /** What they were linked through: it knows if they have gone with their context. */
  readonly core: GlCore;
  readonly face: WebGLProgram;
  readonly edge: WebGLProgram;
  readonly faceUniforms: UniformLocations;
  readonly edgeUniforms: UniformLocations;
  /**
   * The fold table and cosine the edge program's fold rule holds now
   * (`MeshRenderer.bindFoldTable`), or null while the rule is off, as a
   * program links with every uniform at zero. Kept here, not on a mesh: a mesh
   * that never turns the rule on then sends none of its uniforms, unless
   * another mesh on the context left it on.
   */
  foldRule: { readonly table: FoldTable; readonly cos: number } | null;
  /** What a frame of simulated paper is looked at with before its lines are drawn; null for any other. */
  readonly look: { program: WebGLProgram; uniforms: UniformLocations; seen: SeenPaper } | null;
  /** The meshes that draw with them now. */
  users: number;
}

/**
 * The programs of each context, linked by its first mesh and deleted with its
 * last: linking takes longer than the rest of a mesh's making, and one context
 * can hold hundreds of meshes. Nothing of the mesh that drew last is left in
 * them, since every render sets the uniforms it reads (in a draw batch, the
 * first).
 */
const layeredProgramsOn = new WeakMap<WebGL2RenderingContext, MeshPrograms>();
const simulatedProgramsOn = new WeakMap<WebGL2RenderingContext, MeshPrograms>();

function takeMeshPrograms(core: GlCore, simulated: boolean): MeshPrograms {
  const { gl } = core;
  const programsOn = simulated ? simulatedProgramsOn : layeredProgramsOn;
  const held = programsOn.get(gl);
  // A context that was lost and restored is the same object without its programs.
  if (held && !held.core.contextLost) {
    held.users += 1;
    return held;
  }
  const programs: MeshPrograms = {
    core,
    face: compile(gl, simulated ? SIMULATED_FACE_VERT : FACE_VERT, FACE_FRAG),
    edge: simulated
      ? compile(gl, SEEN_EDGE_VERT, SEEN_EDGE_FRAG)
      : compile(gl, EDGE_VERT, EDGE_FRAG),
    faceUniforms: new Map(),
    edgeUniforms: new Map(),
    foldRule: null,
    look: simulated
      ? {
          program: compile(gl, LOOK_VERT, LOOK_FRAG),
          uniforms: new Map(),
          seen: new SeenPaper(gl),
        }
      : null,
    users: 1,
  };
  programsOn.set(gl, programs);
  return programs;
}

function leaveMeshPrograms(programs: MeshPrograms): void {
  programs.users -= 1;
  if (programs.users > 0) return;
  const { gl } = programs.core;
  gl.deleteProgram(programs.face);
  gl.deleteProgram(programs.edge);
  if (programs.look) {
    gl.deleteProgram(programs.look.program);
    programs.look.seen.dispose();
  }
  const programsOn = programs.look ? simulatedProgramsOn : layeredProgramsOn;
  if (programsOn.get(gl) === programs) programsOn.delete(gl);
}

function compile(
  gl: WebGL2RenderingContext,
  vertexSource: string,
  fragmentSource: string
): WebGLProgram {
  const vertex = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  if (!program) throw new Error('Unable to create mesh render program');
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(program) ?? 'unknown link error';
    gl.deleteProgram(program);
    throw new Error(`Mesh render program failed to link: ${info}`);
  }
  return program;
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Unable to create shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) ?? 'unknown compile error';
    gl.deleteShader(shader);
    throw new Error(`Mesh shader failed to compile: ${info}`);
  }
  return shader;
}

/** Where a mesh with no drawn-on aux lines starts them: past every index. */
const NO_VIRTUAL_VERTICES = 0x7fffffff;

/**
 * The virtual vertices as an RGBA32F table the edge shader reads with
 * `texelFetch`: two texels each, the triangle's nodes and then their weights,
 * row by row. Null when there are none.
 */
export function virtualVertexTexels(
  virtual: VirtualVertices,
  maxWidth: number
): { data: Float32Array; width: number; height: number } | null {
  const count = Math.floor(virtual.weights.length / 3);
  if (count === 0) return null;
  const texels = count * 2;
  const width = Math.max(1, Math.min(texels, maxWidth));
  const height = Math.ceil(texels / width);
  const data = new Float32Array(width * height * 4);
  for (let vertex = 0; vertex < count; vertex += 1) {
    for (let k = 0; k < 3; k += 1) {
      data[vertex * 8 + k] = virtual.nodes[vertex * 3 + k]!;
      data[vertex * 8 + 4 + k] = virtual.weights[vertex * 3 + k]!;
    }
  }
  return { data, width, height };
}

function uploadVirtualVertices(
  gl: WebGL2RenderingContext,
  virtual: VirtualVertices | undefined
): { texture: WebGLTexture; start: number; width: number } | null {
  const table =
    virtual && virtualVertexTexels(virtual, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number);
  if (!virtual || !table) return null;
  const texture = gl.createTexture();
  if (!texture) throw new Error('Unable to create the aux line texture');
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  // No mipmaps: with the default filter a float texture is incomplete, and
  // texelFetch reads zeros from it.
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA32F,
    table.width,
    table.height,
    0,
    gl.RGBA,
    gl.FLOAT,
    table.data
  );
  gl.bindTexture(gl.TEXTURE_2D, null);
  return { texture, start: virtual.start, width: table.width };
}

/**
 * The unit the fold tables are bound to. 0 to 3 hold the nodes' positions, at
 * rest and now, their velocities and the drawn-on lines' ends; simulated paper
 * takes 4 to 7 for the frame it looked at, its triangles and its folded order
 * (`bindSeenPaper`). A WebGL2 context has at least 16.
 */
const FOLD_TABLE_UNIT = 8;

/** The fold tables on the GPU, and where their vertex and list rows start. */
interface FoldTable {
  texture: WebGLTexture;
  width: number;
  vertexRow: number;
  listRow: number;
}

/** Upload `foldEdgeTexels` to the bound unit; null for a mesh with no fold. */
function uploadFoldTable(
  gl: WebGL2RenderingContext,
  tables: ReturnType<typeof foldEdgeTables>
): FoldTable | null {
  const texels = foldEdgeTexels(tables, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number);
  if (!texels) return null;
  const texture = gl.createTexture();
  if (!texture) throw new Error('Unable to create the fold table texture');
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  // As the aux line table: no mipmaps, or texelFetch reads zeros.
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA32F,
    texels.width,
    texels.height,
    0,
    gl.RGBA,
    gl.FLOAT,
    texels.data
  );
  return {
    texture,
    width: texels.width,
    vertexRow: texels.vertexRow,
    listRow: texels.listRow,
  };
}

/** Elements to draw, in a VAO that holds nothing else. */
interface Elements {
  vao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
}

/** Leaves its VAO bound. */
function uploadElements(gl: WebGL2RenderingContext, data: Uint32Array): Elements {
  const vao = createVao(gl);
  const buffer = gl.createBuffer();
  if (!buffer) throw new Error('Unable to create element buffer');
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data, gl.STATIC_DRAW);
  return { vao, buffer };
}

function deleteElements(gl: WebGL2RenderingContext, { vao, buffer }: Elements): void {
  gl.deleteVertexArray(vao);
  gl.deleteBuffer(buffer);
}

function uploadFloats(gl: WebGL2RenderingContext, data: Float32Array): WebGLBuffer {
  const buffer = gl.createBuffer();
  if (!buffer) throw new Error('Unable to create attribute buffer');
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  return buffer;
}

function createVao(gl: WebGL2RenderingContext): WebGLVertexArrayObject {
  const vao = gl.createVertexArray();
  if (!vao) throw new Error('Unable to create VAO for the mesh renderer');
  return vao;
}
