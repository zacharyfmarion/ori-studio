import { describe, expect, it } from 'vitest';
import { EDGE_CODE } from '../src/edgeCodes.js';
import { largestTriangles, type FoldedOrder } from '../src/foldedOrder.js';
import { describeGlEvent, GL_ENUMS, type GlEvent } from '../src/testingGl.js';
import { createGlRaster } from '../src/testingGlRaster.js';
import {
  cameraUniforms,
  projectViewPoint,
  toViewSpace,
  type CameraUniforms,
} from '../src/webgl/camera.js';
import type { GlCore } from '../src/webgl/glCore.js';
import {
  DEFAULT_HIGHLIGHT_COLOR,
  DEFAULT_HIGHLIGHT_MIX,
  EMPHASIS_MIX,
  MeshRenderer,
  type MeshDrawOptions,
  type MeshTopology,
  type RenderSettings,
} from '../src/webgl/meshRenderer.js';

// Paper drawn in the order of its finished fold, on the GL raster: every pixel against the
// rule the order stands for, worked out there on its own (`ruled`). Which lines show is the
// shader's to say, from the paper it was shown: the browser parity bench has the pixels.

const SIZE = 48;
const seenFrom = (yaw: number, pitch: number) =>
  cameraUniforms({ yaw, pitch, zoom: 1 }, [0, 0, 0], 1, SIZE, SIZE);
const ABOVE = seenFrom(0, 0);
const VIEWS: [from: string, camera: CameraUniforms][] = [
  ['above', ABOVE],
  ['below', seenFrom(0, Math.PI)],
  ['above, tilted', seenFrom(0.5, -0.7)],
  ['below, tilted', seenFrom(-0.4, 2.5)],
];

const PAPER: RenderSettings = {
  frontColor: [1, 1, 1],
  backColor: [1, 1, 1],
  mountainColor: [0, 0, 0],
  valleyColor: [0, 0, 0],
  borderColor: [0, 0, 0],
  lightDir: [0, 0, 1],
  background: [1, 1, 1],
  showFaces: true,
  showEdges: false,
  lighting: false,
  edgeWidthPx: 2,
  mountainWidthPx: 2,
  valleyWidthPx: 2,
  faceAlpha: 1,
};
const INKED: RenderSettings = { ...PAPER, showEdges: true };

type Point = readonly [x: number, y: number, z: number];

/** A piece of paper by its corners: x to the right, z up, and y toward an eye above. */
interface Layer {
  /** Counterclockwise to that eye, its front looks up. */
  corners: readonly Point[];
  /** It has yet to turn over: the finished fold has its other side up. */
  turning?: true;
  /** It is no face of the finished fold. */
  loose?: true;
}

type Pair = readonly [upper: number, lower: number];

/**
 * A mesh of layers with a line round each, and which of them the fold lays over which:
 * also those that are still far from lying so, which only their depths can tell apart.
 */
function fold(layers: readonly Layer[], pairs: readonly Pair[], far: readonly Pair[] = []) {
  const points: Point[] = [];
  const triangles: { corners: number[]; layer: number }[] = [];
  const lines: number[][] = [];
  layers.forEach(({ corners }, layer) => {
    const outline = corners.map((point) => points.push(point) - 1);
    outline.forEach((end, i) => {
      lines.push([outline.at(i - 1)!, end]);
      if (i > 1) triangles.push({ corners: [outline[0]!, outline[i - 1]!, end], layer });
    });
  });
  const topology: MeshTopology = {
    faceIndices: Uint32Array.from(triangles.flatMap(({ corners }) => corners)),
    edgeIndices: Uint32Array.from(lines.flat()),
    edgeAssignments: Uint8Array.from(lines, () => EDGE_CODE.border),
    textureDim: 8,
  };
  const faces = Int32Array.from(triangles, ({ layer }) => (layers[layer]!.loose ? -1 : layer));
  const order: FoldedOrder = {
    faces,
    frontUp: Uint8Array.from(layers, ({ corners: [a, b, c], turning = false }) => {
      const area = (b![0] - a![0]) * (c![2] - a![2]) - (b![2] - a![2]) * (c![0] - a![0]);
      return Number(area > 0 !== turning);
    }),
    pairs: Uint32Array.from([...pairs, ...far].flat()),
    largest: largestTriangles(faces, layers.length, {
      positions: points.flat(),
      faceIndices: topology.faceIndices,
    }),
  };
  return { points, triangles, topology, order, stacked: new Set(pairs.map(String)) };
}
type Fold = ReturnType<typeof fold>;

/**
 * What shows at each pixel: of the paper there, leave out each layer that another one there
 * covers, and the nearest of the rest does, or of all where that leaves none. Several
 * answers where two are as near.
 */
function ruled(mesh: Fold, camera: CameraUniforms): string[][] {
  const placed = mesh.points.map((point) => {
    const view = toViewSpace(...point, camera);
    const [x, y] = projectViewPoint(view, camera);
    return { x, y, near: 1 / (camera.camDist - view[2]) };
  });
  type Pixel = { x: number; y: number };
  const areaOf = (a: Pixel, b: Pixel, c: Pixel) =>
    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const triangles = mesh.triangles.map(({ corners, layer }) => {
    const [a, b, c] = [placed[corners[0]!]!, placed[corners[1]!]!, placed[corners[2]!]!];
    return { a, b, c, layer, area: areaOf(a, b, c) };
  });
  // The rows of a frame run down, so what turns counterclockwise there has a negative area.
  const fromAbove = new Map(
    triangles.map(({ layer, area }) => [layer, area < 0 === (mesh.order.frontUp[layer] === 1)])
  );
  const covers = (over: number, under: number) =>
    fromAbove.get(over) === fromAbove.get(under) &&
    mesh.stacked.has(String(fromAbove.get(over) ? [over, under] : [under, over]));

  return Array.from({ length: SIZE * SIZE }, (_, pixel) => {
    const at = { x: (pixel % SIZE) + 0.5, y: Math.floor(pixel / SIZE) + 0.5 };
    const paper = triangles.flatMap(({ a, b, c, layer, area }, triangle) => {
      const [u, v, w] = [areaOf(at, b, c) / area, areaOf(at, c, a) / area, areaOf(at, a, b) / area];
      if (Math.min(u, v, w) < 0) return [];
      return [{ triangle, layer, near: u * a.near + v * b.near + w * c.near }];
    });
    const bare = paper.filter(({ layer }) => !paper.some((other) => covers(other.layer, layer)));
    const left = bare.length ? bare : paper;
    const nearest = Math.max(...left.map(({ near }) => near));
    const tops = left.filter(({ near }) => near >= nearest - 1e-12);
    return tops.length ? tops.map(({ triangle }) => `t${triangle}`) : [''];
  });
}

/** What a label of the raster shows: paper is opaque though it is blended. */
function seen(label: string): string {
  if (label.startsWith('clear')) return '';
  return /^blend\([\d,]+\)\[([^@]+)@1\|/.exec(label)?.[1] ?? label;
}

/** The pixels that show something else than the rule has there. */
const wrong = (color: readonly string[], rule: readonly string[][]) =>
  color.flatMap((label, pixel) =>
    rule[pixel]!.includes(seen(label)) ? [] : [{ pixel, shows: seen(label), rule: rule[pixel] }]
  );

/** A draw without what an order has its program told, which stays there until the next that has one. */
const withoutOrder = (event: string) =>
  event.replace(/\["u_(?:triangles|trianglesDim|largest|covered|byCorner)",\[[^\]]*\]\],?/g, '');

/** What draws and clears do, one after another; runs of one kind are one. */
function passes(events: readonly GlEvent[]): string {
  const kinds = events.map((event) => {
    if (event.kind === 'clear')
      return event.clear.mask === GL_ENUMS.STENCIL_BUFFER_BIT ? 'unmark' : 'clear';
    const { program, state, uniforms } = event.draw;
    if (!state.colorMask[0]) return 'mark';
    if (program.attributes.has('a_assignment')) return 'lines';
    return (uniforms.get('u_tintMix')?.[0] ?? 0) === 0 ? 'paper' : 'highlight';
  });
  return kinds.filter((kind, i) => kind !== kinds[i - 1]).join(' ');
}

/** A context for renderers of one mesh, and the frames they draw on it. */
function open({ points, topology, order }: Fold) {
  const raster = createGlRaster(
    { positions: points.flat(), topology, foldedOrder: order },
    { width: SIZE, height: SIZE }
  );
  const texture = raster.gl.createTexture();
  const core = { gl: raster.gl, getTexture: () => texture, contextLost: false };
  const renderer = () => new MeshRenderer(core as unknown as GlCore, topology, { simulated: true });
  const frame = (render: () => void) => {
    const from = raster.events.length;
    render();
    const events = raster.events.slice(from);
    const targets = events.map((event) =>
      event.kind === 'clear' ? event.clear.state.framebuffer : event.draw.state.framebuffer
    );
    const looks = events.filter((_, i) => targets[i] !== null);
    const { color, depth } = raster.frame();
    return {
      color: [...color],
      depth: [...depth],
      events: events.map(describeGlEvent),
      /** The paper as it was looked at for the lines, or null where it was not. */
      look: looks.length
        ? { color: [...raster.frame(targets[0]).color], passes: passes(looks) }
        : null,
      passes: passes(events.filter((_, i) => targets[i] === null)),
    };
  };
  return { raster, renderer, frame };
}
const draw = (mesh: MeshRenderer, settings = INKED, options: MeshDrawOptions = {}) =>
  mesh.render(ABOVE, settings, null, options);

/** A sheet from x0 to x1 and z0 to z1, front up: `y` high where x is 0, and `rise` higher where it is 1. */
const sheet = (
  [x0, x1]: readonly [number, number],
  [z0, z1]: readonly [number, number],
  y: number,
  rise = 0
): Point[] => [
  [x0, y + rise * x0, z0],
  [x1, y + rise * x1, z0],
  [x1, y + rise * x1, z1],
  [x0, y + rise * x0, z1],
];
const backUp = (corners: readonly Point[]) => [...corners].reverse();
/** Each of `count` layers over all the ones after it. */
const stackOf = (count: number) =>
  Array.from({ length: count * count }, (_, i): Pair => [Math.floor(i / count), i % count]).filter(
    ([upper, lower]) => upper < lower
  );

/** The top layer of the fold farthest from the eye, and one that slopes through the others. */
const STACK = fold(
  [
    { corners: sheet([-0.83, 0.31], [-0.72, 0.43], -0.05, 0.03) },
    { corners: backUp(sheet([-0.52, 0.77], [-0.41, 0.66], 0.01, -0.15)) },
    { corners: sheet([-0.27, 0.56], [-0.91, 0.24], 0.05, 0.07) },
    { corners: sheet([-0.64, 0.89], [-0.13, 0.87], 0.08) },
  ],
  stackOf(4)
);
/** Eighteen sides with something over them. */
const TALL = fold(
  Array.from({ length: 10 }, (_, k) => {
    const corners = sheet(
      [-0.93 + 0.093 * k, -0.11 + 0.107 * k],
      [-0.88 + 0.071 * k, 0.05 + 0.089 * k],
      -0.09 + 0.016 * k,
      ((k % 3) - 1) * 0.05
    );
    return { corners: k % 2 ? backUp(corners) : corners };
  }),
  stackOf(10)
);
/** An end of a strip or a fold across it, from its top to its bottom: at the left and the right in turn. */
const across = (k: number): Point[] => {
  const [x, y] = [(k % 2 ? 0.62 : -0.7) + 0.03 * k, [0, 0.05, 0.1, 0.03, 0.12][k]!];
  return [
    [x, y, 0.6 - 0.02 * k],
    [x - 0.04, y - 0.03, 0.03 * k - 0.64],
  ];
};
const STRIP = fold(
  [0, 1, 2, 3].map((k) => ({ corners: [...across(k), ...across(k + 1).reverse()] })),
  stackOf(4)
);
/** The first three each over the next, and the fourth, which nothing covers, behind them and beside. */
const RING = fold(
  [
    { corners: sheet([-0.82, 0.21], [-0.63, 0.12], 0.02, 0.08) },
    { corners: sheet([-0.37, 0.58], [-0.86, -0.02], -0.03, -0.05) },
    { corners: backUp(sheet([-0.55, 0.39], [-0.44, 0.46], 0.06)) },
    { corners: sheet([-0.71, 0.44], [-0.19, 0.83], -0.07) },
    { corners: sheet([-0.33, 0.79], [0.31, 0.92], 0.05) },
  ],
  [
    [0, 1],
    [1, 2],
    [2, 0],
    [3, 4],
  ]
);
/** Two layers, with paper of no face and a face stacked with nothing sloping through them. */
const PARTLY = fold(
  [
    { corners: sheet([-0.72, 0.33], [-0.61, 0.52], -0.05) },
    { corners: sheet([-0.36, 0.67], [-0.47, 0.74], 0.07) },
    { corners: sheet([-0.86, 0.83], [-0.28, 0.17], 0.03, 0.4), loose: true },
    { corners: sheet([0.11, 0.91], [-0.88, 0.05], 0.1, -0.3) },
  ],
  [[0, 1]]
);
/** The middle layer is seen from its lower side where the others are from their upper. */
const TURNING = fold(
  [
    { corners: sheet([-0.79, 0.38], [-0.68, 0.49], -0.05) },
    { corners: sheet([-0.48, 0.64], [-0.51, 0.71], 0.03, 0.25), turning: true },
    { corners: sheet([-0.31, 0.87], [-0.83, 0.32], 0.09) },
  ],
  [[0, 2]],
  [
    [0, 1],
    [1, 2],
  ]
);
/** The layer the fold has on top is still far behind the others, which have only slipped. */
const OPEN = fold(
  [
    { corners: sheet([-0.86, 0.15], [-0.57, 0.38], -0.8) },
    { corners: sheet([-0.43, 0.62], [-0.72, 0.26], 0.2) },
    { corners: backUp(sheet([-0.31, 0.55], [-0.35, 0.68], 0.27)) },
  ],
  [[1, 2]],
  [
    [0, 1],
    [0, 2],
  ]
);
/** A layer through two that stand steeply against it, no deeper than layers of one slope can slip. */
const STEEP = fold(
  [
    { corners: sheet([-0.31, 0.34], [-0.62, 0.41], -0.4, 1.8) },
    { corners: sheet([-0.33, 0.29], [-0.37, 0.66], 0.35, -1.8) },
    { corners: sheet([-0.42, 0.45], [-0.12, 0.17], -0.55, 1.8) },
  ],
  [[2, 0]],
  [
    [0, 1],
    [2, 1],
  ]
);

describe.each<[what: string, mesh: Fold]>([
  ['layers at the wrong depths', STACK],
  ['more layers than one round has room for', TALL],
  ['a strip folded to and fro', STRIP],
  ['a ring of layers, and free paper', RING],
  ['layers with paper through them that the order says nothing of', PARTLY],
  ['a layer part way through its fold', TURNING],
  ['a fold still open, its top layer far behind', OPEN],
  ['a fold still open, its layers steep to each other', STEEP],
])('%s', (_what, mesh) => {
  it.each(VIEWS)('shows what the fold has on top, seen from %s', (_from, camera) => {
    const { renderer, frame } = open(mesh);
    const drawn = renderer();
    const byDepth = frame(() => drawn.render(camera, PAPER, null));
    drawn.setFoldedOrder(mesh.order);
    const { color } = frame(() => drawn.render(camera, PAPER, null));
    expect(wrong(color, ruled(mesh, camera))).toEqual([]);
    expect(color).not.toEqual(byDepth.color);
  });

  it.each(VIEWS)('is looked at as it shows, by depth and in order, from %s', (_from, camera) => {
    const { renderer, frame } = open(mesh);
    const drawn = renderer();
    for (const order of [null, mesh.order]) {
      drawn.setFoldedOrder(order);
      const { look } = frame(() => drawn.render(camera, INKED, null));
      const { color } = frame(() => drawn.render(camera, PAPER, null));
      expect(look!.color.map(seen)).toEqual(color.map(seen));
    }
  });
});

describe('a renderer with a folded order', () => {
  it('draws by depth again once it has none', () => {
    const { renderer, frame } = open(STACK);
    const mesh = renderer();
    const drawn = () => {
      const { events, ...rest } = frame(() => draw(mesh, PAPER));
      return { ...rest, events: events.map(withoutOrder) };
    };
    const before = drawn();
    mesh.setFoldedOrder(STACK.order);
    expect(drawn().color).not.toEqual(before.color);
    mesh.setFoldedOrder(null);
    expect(drawn()).toEqual(before);
  });

  it.each([
    ['translucent paper', { ...INKED, faceAlpha: 0.5 }],
    ['no paper', { ...INKED, showFaces: false }],
  ])('draws by depth as ever with %s', (_what, settings) => {
    const { renderer, frame } = open(STACK);
    const mesh = renderer();
    const plain = frame(() => draw(mesh, settings));
    mesh.setFoldedOrder(STACK.order);
    const ordered = frame(() => draw(mesh, settings));
    expect(ordered.color).toEqual(plain.color);
    expect(ordered.passes).toBe(plain.passes);
  });

  it('tints highlighted paper only where it shows', () => {
    const { renderer, frame } = open(STACK);
    const mesh = renderer();
    mesh.setFoldedOrder(STACK.order);
    // The layer the fold has on top, and the nearest one, which it has at the bottom.
    const tinted = STACK.triangles.flatMap(({ layer }, i) =>
      layer === 0 || layer === 3 ? [i] : []
    );
    mesh.setHighlightTriangles(tinted);
    const [plain, lighted] = [false, true].map((highlight) =>
      frame(() => draw(mesh, PAPER, { highlight })).color.map(seen)
    );
    const tint = [...DEFAULT_HIGHLIGHT_COLOR, DEFAULT_HIGHLIGHT_MIX].join();
    const expected = plain!.map((label) =>
      tinted.includes(Number(label.slice(1))) && label ? `h:${label}:${tint}` : label
    );
    expect(lighted).toEqual(expected);
    expect(lighted).not.toEqual(plain);
  });

  it('shows an emphasized layer over all the others, and looks its lines up as ever', () => {
    const { renderer, frame } = open(STACK);
    const mesh = renderer();
    mesh.setFoldedOrder(STACK.order);
    // The layer the fold has at the bottom, most of it under the others.
    const bottom = STACK.triangles.flatMap(({ layer }, i) => (layer === 3 ? [i] : []));
    mesh.setEmphasisTriangles(bottom);
    const [plain, emphasized] = [false, true].map((highlight) =>
      frame(() => draw(mesh, PAPER, { highlight }))
    );
    const tint = [...DEFAULT_HIGHLIGHT_COLOR, EMPHASIS_MIX].join();
    const alone = ruled({ ...STACK, triangles: bottom.map((i) => STACK.triangles[i]!) }, ABOVE);
    const over = plain!.color.map(seen).map((label, pixel) => {
      const there = alone[pixel]!.filter(Boolean);
      return there.length
        ? there.map((own) => `h:t${bottom[Number(own.slice(1))]}:${tint}`)
        : [label];
    });
    expect(wrong(emphasized!.color, over)).toEqual([]);
    expect(wrong(plain!.color, over).some(({ shows }) => !shows.startsWith('h:'))).toBe(true);
    expect(emphasized!.depth).toEqual(plain!.depth);

    const [lines, underLines] = [false, true].map((highlight) =>
      frame(() => draw(mesh, INKED, { highlight }))
    );
    expect(underLines!.look).toEqual(lines!.look);
    expect(underLines!.passes).toBe(lines!.passes.replace(/lines$/, 'highlight lines'));
  });

  // Ten layers have eighteen sides with something over them: eight to a round, three rounds.
  it.each<[string, MeshDrawOptions, string]>([
    ['its paper round by round and its lines after that', {}, 'lines'],
    ['a highlight between the two', { highlight: true }, 'highlight lines'],
  ])('draws %s', (_what, options, then) => {
    const { renderer, frame } = open(TALL);
    const mesh = renderer();
    mesh.setFoldedOrder(TALL.order);
    mesh.setHighlightTriangles([0]);
    const { look, passes } = frame(() => draw(mesh, INKED, options));
    const rounds = `clear unmark paper${' unmark mark paper'.repeat(3)}`;
    expect(look!.passes).toBe(rounds);
    expect(passes).toBe(`${rounds} ${then}`);
  });

  it('leaves another mesh on the context the frame it had', () => {
    const { renderer, frame } = open(STACK);
    const [mesh, other] = [renderer(), renderer()];
    // The uniforms of the programs they share included but for an order's own, and the textures
    // but for the last two units, which only an order is read from.
    const others = () => {
      const { events, ...rest } = frame(() => draw(other));
      return {
        ...rest,
        events: events.map((event) =>
          withoutOrder(event).replace(/(textures \[(?:\w+,){6})\w+,\w+/, '$1')
        ),
      };
    };
    const before = others();
    mesh.setFoldedOrder(STACK.order);
    for (const settings of [PAPER, INKED]) {
      draw(mesh, settings);
      expect(others()).toEqual(before);
    }
  });

  it('leaves the context’s state as it found it', () => {
    const { raster, renderer } = open(RING);
    const mesh = renderer();
    // Whatever reads a texture binds it first.
    const state = () => ({ ...raster.state(), textures: null, activeTexture: null });
    draw(mesh);
    const found = state();
    mesh.setFoldedOrder(RING.order);
    expect(state()).toEqual(found);
    draw(mesh);
    expect(state()).toEqual(found);
  });
});
