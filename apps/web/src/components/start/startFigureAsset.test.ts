import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  loadStartFigureAsset,
  parseStartFigureAsset,
  START_FIGURE_VERSION,
  startFigureUrl,
  type StartFigureAsset,
} from './startFigureAsset';

/** One triangle: the least that is a figure. */
const FIGURE: StartFigureAsset = {
  version: START_FIGURE_VERSION,
  source: 'triangle.osf',
  document: 0,
  component: null,
  solution: 1,
  view: { yaw: 0.5, orient: [0, 0, 0] },
  surface: {
    positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
    faceIndices: [0, 1, 2],
    edgeIndices: [0, 1],
    edgeAssignments: [0],
    sheet: 1,
    skins: [],
    undetermined: { faceIndexStart: 3, faceIndexCount: 0, edgeStart: 1, edgeCount: 0 },
  },
};

describe('parseStartFigureAsset', () => {
  it('reads what the generator writes', () => {
    expect(parseStartFigureAsset(JSON.parse(JSON.stringify(FIGURE)))).toEqual(FIGURE);
  });

  it.each<[string, unknown]>([
    ['nothing', null],
    ['text', 'a page about something else'],
    ['an older shape', { ...FIGURE, version: START_FIGURE_VERSION - 1 }],
    ['no view', { ...FIGURE, view: undefined }],
    ['a view that is not numbers', { ...FIGURE, view: { yaw: '0', orient: [0, 0, 0] } }],
    ['half an orientation', { ...FIGURE, view: { yaw: 0, orient: [0, 0] } }],
    ['no surface', { ...FIGURE, surface: undefined }],
    ['no triangles', { ...FIGURE, surface: { ...FIGURE.surface, faceIndices: [] } }],
    ['no creases', { ...FIGURE, surface: { ...FIGURE.surface, edgeIndices: undefined } }],
  ])('refuses %s', (_what, value) => {
    expect(parseStartFigureAsset(value)).toBeNull();
  });
});

describe('loadStartFigureAsset', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks for the file under the site’s base, and answers with the figure', async () => {
    const fetched = vi.fn().mockResolvedValue({ ok: true, json: async () => FIGURE });
    vi.stubGlobal('fetch', fetched);
    const url = startFigureUrl('triangle.json');
    expect(url).toBe('/start/triangle.json');
    expect(await loadStartFigureAsset(url)).toEqual(FIGURE);
    expect(fetched.mock.calls[0]?.[0]).toBe(url);
  });

  it('answers with nothing when the file is not there', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404 }));
    expect(await loadStartFigureAsset('/start/gone.json')).toBeNull();
  });
});
