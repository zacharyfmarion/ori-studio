import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { projectVertices } from '@treemaker/origami-simulator';
import { figurePaper, LAYERED_FIGURE_VERSION, parseStartFigureAsset } from './startFigureAsset';
import { standFigure, turntableCamera } from './startFigureMesh';
import {
  EVERYDAY_START_FIGURES,
  pickStartFigure,
  START_FIGURE_SEASONS,
  START_FIGURES,
  startFigureFraming,
  startFiguresOn,
  type StartFigureModel,
} from './startFigures';

// Vitest's root is `apps/web`.
const PUBLIC = resolve(process.cwd(), 'public');
const read = (file: string) => readFileSync(resolve(PUBLIC, 'start', file));

/** The first bytes a picture of each kind starts with. */
const PICTURES: Record<string, (bytes: Buffer) => boolean> = {
  webp: (bytes) => bytes.subarray(8, 12).toString() === 'WEBP',
  png: (bytes) => bytes.subarray(1, 4).toString() === 'PNG',
};

describe.each(Object.entries<StartFigureModel>(START_FIGURES))('the %s', (id, model) => {
  const asset = parseStartFigureAsset(JSON.parse(read(model.file).toString()), id);
  const { sway } = startFigureFraming(model);

  it('has a file the page can read, that says whose it is', () => {
    expect(asset).not.toBeNull();
    // The page would take a file that says nothing, and draw it over any designer's name.
    expect(asset!.figure).toBe(id);
  });

  it('draws only from what is in its file', () => {
    const { positions, faceIndices, edgeIndices, edgeAssignments } = figurePaper(asset!);
    const vertices = positions.length / 3;
    expect(Math.max(...faceIndices, ...edgeIndices)).toBeLessThan(vertices);
    expect(edgeIndices).toHaveLength(edgeAssignments.length * 2);
    const runs =
      asset!.version === LAYERED_FIGURE_VERSION
        ? asset!.layers.ranges
        : [...asset!.surface.skins, asset!.surface.undetermined];
    for (const run of runs) {
      expect(run.faceIndexStart + run.faceIndexCount).toBeLessThanOrEqual(faceIndices.length);
      expect(run.edgeStart + run.edgeCount).toBeLessThanOrEqual(edgeAssignments.length);
    }
    if (asset!.version === LAYERED_FIGURE_VERSION) {
      expect(Math.max(...asset!.layers.orders.flat())).toBeLessThan(runs.length);
      return;
    }
    for (const group of asset!.surface.skins.flatMap((skin) => skin.hingeGroups)) {
      expect(group.edgeStart + group.edgeCount).toBeLessThanOrEqual(edgeAssignments.length);
    }
  });

  it('gives away the paper that shows and nothing else of its design', () => {
    // These are other people's designs. The hidden layers, the fold angles and the
    // crease pattern stay out, and so does where the design was on somebody's disk.
    const spread = asset!.version === LAYERED_FIGURE_VERSION;
    expect(Object.keys(asset!).sort()).toEqual(
      [
        'component',
        'document',
        'figure',
        'solution',
        'source',
        'version',
        'view',
        ...(spread ? ['layers', 'spread'] : ['surface']),
      ].sort()
    );
    expect(Object.keys(figurePaper(asset!)).sort()).toEqual(
      [
        'edgeAssignments',
        'edgeIndices',
        'faceIndices',
        'positions',
        'sheet',
        ...(spread ? ['orders', 'plane', 'ranges'] : ['skins', 'undetermined']),
      ].sort()
    );
    expect(asset!.source).not.toMatch(/[\\/]/);
  });

  it('has a still picture for where the 3D figure cannot run', () => {
    const bytes = read(model.still);
    const kind = model.still.split('.').at(-1)!;
    expect(PICTURES[kind]?.(bytes), `${model.still} is not a ${kind}`).toBe(true);
  });

  it('never turns by itself past the paper in its file', () => {
    const { turn = Math.PI } = asset!.view;
    expect(sway ?? Math.PI).toBeLessThanOrEqual(turn);
  });

  it.runIf(sway !== undefined)('stays in the middle of its frame as it sways', () => {
    const { view } = asset!;
    // Any further and its axis has no one place to go (`swayCentre`).
    expect(sway).toBeGreaterThan(0);
    expect(sway).toBeLessThan(Math.PI / 2);

    const { positions, frame } = standFigure(
      figurePaper(asset!).positions,
      view,
      startFigureFraming(model)
    );
    for (const yaw of [-1, -0.5, 0, 0.5, 1].map((part) => view.yaw + part * sway!)) {
      const { screen } = projectVertices(positions, turntableCamera(frame, { yaw }, 100, 100));
      const across = Array.from(screen).filter((_, index) => index % 2 === 0);
      // In percent of the frame. Its near side looms as it turns, which alone moves the
      // middle of the heart by 4. Turned about its own centre, it would be off by more.
      expect(Math.abs((Math.min(...across) + Math.max(...across)) / 2 - 50)).toBeLessThan(5);
    }
  });

  it('credits a designer, over links a browser will follow', () => {
    expect(model.designer.name).not.toBe('');
    const diagram = model.diagram === 'none' ? undefined : model.diagram.href;
    for (const href of [model.designer.href, diagram]) {
      if (href !== undefined) expect(new URL(href).protocol).toBe('https:');
    }
  });

  it('is credited by its entry alone, and by no text around it in any language', () => {
    // A name was part of the sentence once, and a reader's browser kept that sentence for
    // one visit after the model had changed: it credited the wrong person.
    const languages = readdirSync(resolve(PUBLIC, 'locales'), { withFileTypes: true });
    for (const { name } of languages.filter((entry) => entry.isDirectory())) {
      const words = JSON.parse(
        readFileSync(resolve(PUBLIC, 'locales', name, 'common.json')).toString()
      );
      expect(words.startFigure, name).toBeDefined();
      expect(JSON.stringify(words.startFigure), name).not.toContain(model.designer.name);
    }
  });
});

describe('which figure a visit gets', () => {
  const CHRISTMAS = new Date(2026, 11, 25, 12);

  it.each<[string, Date, readonly string[]]>([
    ['the last evening of November', new Date(2026, 10, 30, 23, 59), ['penguin']],
    ['the first minute of December', new Date(2026, 11, 1), ['christmas-tree-card', 'woven-heart']],
    ['Christmas Day', CHRISTMAS, ['christmas-tree-card', 'woven-heart']],
    [
      'the last evening of New Year’s Day',
      new Date(2027, 0, 1, 23, 59),
      ['christmas-tree-card', 'woven-heart'],
    ],
    ['the morning after', new Date(2027, 0, 2), ['penguin']],
    ['the next December', new Date(2027, 11, 1), ['christmas-tree-card', 'woven-heart']],
  ])('on %s is one of that day’s', (_day, date, figures) => {
    expect([...startFiguresOn(date)].sort()).toEqual(figures);
  });

  it('is each of the day’s models as often as the others', () => {
    const picked = Array.from({ length: 1000 }, (_, i) => pickStartFigure(CHRISTMAS, i / 1000));
    expect(picked.filter((id) => id === 'christmas-tree-card')).toHaveLength(500);
    expect(picked.filter((id) => id === 'woven-heart')).toHaveLength(500);
  });

  it('is never one of two seasons that share a day', () => {
    for (let day = 1; day <= 366; day += 1) {
      const date = new Date(2028, 0, day, 12);
      const on = START_FIGURE_SEASONS.filter(({ isOn }) => isOn(date));
      expect(on.length, date.toDateString()).toBeLessThanOrEqual(1);
    }
  });

  it('comes from lists that name each model once', () => {
    for (const figures of [
      EVERYDAY_START_FIGURES,
      ...START_FIGURE_SEASONS.map((season) => season.figures),
    ]) {
      expect(new Set(figures).size).toBe(figures.length);
    }
  });
});
