import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LAYERED_FIGURE_VERSION,
  loadStartFigureAsset,
  parseStartFigureAsset,
  startFigureUrl,
  SURFACE_FIGURE_VERSION,
  type LayeredFigure,
  type SurfaceFigure,
} from './startFigureAsset';

/** One triangle: the least that is a figure. */
const TRIANGLE = {
  positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
  faceIndices: [0, 1, 2],
  edgeIndices: [0, 1],
  edgeAssignments: [0],
  sheet: 1,
};
const FILE = {
  figure: 'triangle',
  source: 'triangle.osf',
  document: 0,
  component: null,
  solution: 1,
};

const FIGURE: SurfaceFigure = {
  version: SURFACE_FIGURE_VERSION,
  ...FILE,
  view: { yaw: 0.5, orient: [0, 0, 0] },
  surface: {
    ...TRIANGLE,
    skins: [],
    undetermined: { faceIndexStart: 3, faceIndexCount: 0, edgeStart: 1, edgeCount: 0 },
  },
};

const SPREAD: LayeredFigure = {
  version: LAYERED_FIGURE_VERSION,
  ...FILE,
  view: { yaw: 0, orient: [0, 0, 0], turn: 0.8 },
  spread: 10,
  layers: {
    ...TRIANGLE,
    plane: { normal: [0, 1, 0], origin: [0, 0, 0] },
    ranges: [{ faceIndexStart: 0, faceIndexCount: 3, edgeStart: 0, edgeCount: 1 }],
    orders: [],
  },
};

describe('parseStartFigureAsset', () => {
  it.each([
    ['as it was folded', FIGURE],
    ['with its layers spread', SPREAD],
  ])('reads what the generator writes of a model %s', (_how, figure) => {
    expect(parseStartFigureAsset(JSON.parse(JSON.stringify(figure)), 'triangle')).toEqual(figure);
  });

  it.each<[string, unknown]>([
    ['nothing', null],
    ['text', 'a page about something else'],
    ['an older shape', { ...FIGURE, version: SURFACE_FIGURE_VERSION - 1 }],
    ['a shape from after this reader', { ...FIGURE, version: LAYERED_FIGURE_VERSION + 1 }],
    ['one shape under the other’s number', { ...FIGURE, version: LAYERED_FIGURE_VERSION }],
    ['the other way about', { ...SPREAD, version: SURFACE_FIGURE_VERSION }],
    ['no view', { ...FIGURE, view: undefined }],
    ['a view that is not numbers', { ...FIGURE, view: { yaw: '0', orient: [0, 0, 0] } }],
    ['half an orientation', { ...FIGURE, view: { yaw: 0, orient: [0, 0] } }],
    ['a turn that is not a number', { ...SPREAD, view: { ...SPREAD.view, turn: '45' } }],
    ['no surface', { ...FIGURE, surface: undefined }],
    ['no triangles', { ...FIGURE, surface: { ...FIGURE.surface, faceIndices: [] } }],
    ['no creases', { ...FIGURE, surface: { ...FIGURE.surface, edgeIndices: undefined } }],
    ['layers in no order', { ...SPREAD, layers: { ...SPREAD.layers, orders: undefined } }],
  ])('refuses %s', (_what, value) => {
    expect(parseStartFigureAsset(value, 'triangle')).toBeNull();
  });

  it('refuses another model’s file, which would be drawn over the wrong designer’s name', () => {
    expect(parseStartFigureAsset(FIGURE, 'square')).toBeNull();
    expect(parseStartFigureAsset(SPREAD, 'square')).toBeNull();
  });

  it('takes a file that does not say whose it is', () => {
    // The first ones did not, and a returning reader's browser can still have one.
    const { figure: _unnamed, ...old } = FIGURE;
    expect(parseStartFigureAsset(old, 'triangle')).toEqual(old);
  });
});

describe('loadStartFigureAsset', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks for the file under the site’s base, and answers with the figure', async () => {
    const fetched = vi.fn().mockResolvedValue({ ok: true, json: async () => FIGURE });
    vi.stubGlobal('fetch', fetched);
    const url = startFigureUrl('triangle.json');
    expect(url).toBe('/start/triangle.json');
    expect(await loadStartFigureAsset(url, 'triangle')).toEqual(FIGURE);
    expect(fetched.mock.calls[0]?.[0]).toBe(url);
  });

  it('answers with nothing when the file is not there, or is another model’s', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404 }));
    expect(await loadStartFigureAsset('/start/gone.json', 'triangle')).toBeNull();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => FIGURE }));
    expect(await loadStartFigureAsset('/start/square.json', 'square')).toBeNull();
  });
});
