import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { projectVertices } from '@treemaker/origami-simulator';
import { parseStartFigureAsset } from './startFigureAsset';
import { orient, swayCentre, turntableCamera, turntableFrame } from './startFigureMesh';
import {
  pickStartFigure,
  START_FIGURE_ROTATION,
  START_FIGURES,
  type StartFigureId,
  type StartFigureModel,
} from './startFigures';

// Vitest's root is `apps/web`.
const read = (file: string) => readFileSync(resolve(process.cwd(), 'public/start', file));

/** The first bytes a picture of each kind starts with. */
const PICTURES: Record<string, (bytes: Buffer) => boolean> = {
  webp: (bytes) => bytes.subarray(8, 12).toString() === 'WEBP',
  png: (bytes) => bytes.subarray(1, 4).toString() === 'PNG',
};

describe.each(Object.entries<StartFigureModel>(START_FIGURES))('the %s', (_id, model) => {
  const asset = parseStartFigureAsset(JSON.parse(read(model.file).toString()));

  it('has a file the page can read', () => {
    expect(asset).not.toBeNull();
  });

  it('draws only from what is in its file', () => {
    const { positions, faceIndices, edgeIndices, edgeAssignments, skins, undetermined } =
      asset!.surface;
    const vertices = positions.length / 3;
    expect(Math.max(...faceIndices, ...edgeIndices)).toBeLessThan(vertices);
    expect(edgeIndices).toHaveLength(edgeAssignments.length * 2);
    for (const run of [...skins, undetermined]) {
      expect(run.faceIndexStart + run.faceIndexCount).toBeLessThanOrEqual(faceIndices.length);
      expect(run.edgeStart + run.edgeCount).toBeLessThanOrEqual(edgeAssignments.length);
    }
    for (const group of skins.flatMap((skin) => skin.hingeGroups)) {
      expect(group.edgeStart + group.edgeCount).toBeLessThanOrEqual(edgeAssignments.length);
    }
  });

  it('gives away the paper that shows and nothing else of its design', () => {
    // These are other people's designs. The hidden layers, the fold angles and the
    // crease pattern stay out, and so does where the design was on somebody's disk.
    expect(Object.keys(asset!).sort()).toEqual(
      ['component', 'document', 'solution', 'source', 'surface', 'version', 'view'].sort()
    );
    expect(Object.keys(asset!.surface).sort()).toEqual(
      [
        'edgeAssignments',
        'edgeIndices',
        'faceIndices',
        'positions',
        'sheet',
        'skins',
        'undetermined',
      ].sort()
    );
    expect(asset!.source).not.toMatch(/[\\/]/);
  });

  it('has a still picture for where the 3D figure cannot run', () => {
    const bytes = read(model.still);
    const kind = model.still.split('.').at(-1)!;
    expect(PICTURES[kind]?.(bytes), `${model.still} is not a ${kind}`).toBe(true);
  });

  it.runIf(model.swayDegrees !== undefined)('stays in the middle of its frame as it sways', () => {
    const { surface, view } = asset!;
    const sway = (model.swayDegrees! * Math.PI) / 180;
    // Any further and its axis has no one place to go (`swayCentre`).
    expect(sway).toBeGreaterThan(0);
    expect(sway).toBeLessThan(Math.PI / 2);

    const positions = orient(Float32Array.from(surface.positions), view.orient);
    const frame = turntableFrame(positions, {
      centre: swayCentre(positions, view.yaw, sway),
      perspective: model.perspective ?? false,
    });
    for (const yaw of [-1, -0.5, 0, 0.5, 1].map((part) => view.yaw + part * sway)) {
      const { screen } = projectVertices(positions, turntableCamera(frame, { yaw }, 100, 100));
      const across = Array.from(screen).filter((_, index) => index % 2 === 0);
      // In percent of the frame.
      expect(Math.abs((Math.min(...across) + Math.max(...across)) / 2 - 50)).toBeLessThan(3);
    }
  });

  it('credits a designer, over links a browser will follow', () => {
    expect(model.designer.name).not.toBe('');
    for (const href of [model.designer.href, model.diagram?.href]) {
      if (href !== undefined) expect(new URL(href).protocol).toBe('https:');
    }
  });
});

describe('which figure a visit gets', () => {
  it('is one the rotation names, each named once', () => {
    expect(new Set(START_FIGURE_ROTATION).size).toBe(START_FIGURE_ROTATION.length);
    for (const id of START_FIGURE_ROTATION) expect(START_FIGURES).toHaveProperty(id);
    expect(START_FIGURE_ROTATION).toContain(pickStartFigure(0.5));
  });

  it('is each of several as often as the others', () => {
    const rotation: [StartFigureId, ...StartFigureId[]] = ['penguin', 'christmas-tree-card'];
    const picked = Array.from({ length: 1000 }, (_, i) => pickStartFigure(i / 1000, rotation));
    expect(picked.filter((id) => id === 'penguin')).toHaveLength(500);
    expect(picked.filter((id) => id === 'christmas-tree-card')).toHaveLength(500);
  });

  it('is the only one there is, when there is one', () => {
    for (const random of [0, 0.5, 0.999999]) {
      expect(pickStartFigure(random, ['penguin'])).toBe('penguin');
    }
  });
});
