import { beforeAll, describe, expect, it } from 'vitest';
import type { FoldPaper, SheetPoint } from '../document/foldSequenceDocument';
import { drawsSomething, type DrawnChanges } from './drawnChanges';
import { enginesAvailable, startEngines, type At, type Drawing } from './drawing.testSupport';

/**
 * What a drawing changes, over both real engines: the lines as the crease
 * pattern kernel cuts and joins them, and the Collapse they make as Fold's
 * engine folds it. Skipped when the bridges have not been built.
 */
type Engines = Awaited<ReturnType<typeof startEngines>>;

const MIDDLE: At = [0.5, 0.5];

/** The changes with every point to a millionth, and each line from its lower left end. */
function tidy({ creases, newCreases, newMarks }: DrawnChanges) {
  const point = ([x, y]: SheetPoint): SheetPoint => [
    Math.round(x * 1e6) / 1e6 + 0,
    Math.round(y * 1e6) / 1e6 + 0,
  ];
  const line = <T extends { a: SheetPoint; b: SheetPoint }>({ a, b, ...rest }: T) => {
    const ends = [point(a), point(b)].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    return { a: ends[0]!, b: ends[1]!, ...rest };
  };
  const sorted = <T extends { a: SheetPoint; b: SheetPoint }>(lines: readonly T[]) =>
    lines.map(line).sort((p, q) => p.a[0] - q.a[0] || p.a[1] - q.a[1] || p.b[1] - q.b[1]);
  return {
    creases: sorted(creases),
    newCreases: sorted(newCreases),
    newMarks: sorted(newMarks),
  };
}

const NOTHING = { creases: [], newCreases: [], newMarks: [] };

describe.skipIf(!enginesAvailable)('what a drawing changes', () => {
  let engines: Engines;
  beforeAll(async () => {
    engines = await startEngines();
  });

  /** Fold what `drawing` changes on `state`, and see that the new step's pattern is the drawing. */
  async function lands(state: number, drawing: Drawing): Promise<number> {
    const next = engines.collapse(state, await drawing.changes());
    const again = await engines.open(next);
    const drawn = await drawing.document();
    const kinds = (lines: typeof drawn.crease_pattern.line_segments) =>
      lines.reduce<Record<string, number>>((lengths, { color, fold_magnitude, a, b }) => {
        const kind = `${color}@${fold_magnitude ?? 'flat'}`;
        const length = (lengths[kind] ?? 0) + Math.hypot(b.x - a.x, b.y - a.y);
        return { ...lengths, [kind]: Math.round(length * 1e4) / 1e4 };
      }, {});
    expect(kinds(again.opened.crease_pattern.line_segments)).toEqual(
      kinds(drawn.crease_pattern.line_segments)
    );
    return next;
  }

  /** The sheet folded in half along the middle, left to right. */
  async function halved(): Promise<number> {
    const sheet = engines.sheet();
    const drawing = await engines.open(sheet);
    await drawing.line('Blue2', [0.5, 0], [0.5, 1]);
    return lands(sheet, drawing);
  }

  it('is nothing until something is drawn', async () => {
    const drawing = await engines.open(await halved());
    const changes = await drawing.changes();
    expect(changes).toEqual({ ...NOTHING, edgeMoved: false, unassigned: false });
    expect(drawsSomething(changes)).toBe(false);
  });

  it('is a new crease for each fold drawn on bare paper, whole where others cut it', async () => {
    const sheet = engines.sheet();
    const drawing = await engines.open(sheet);
    await drawing.line('Blue2', [0, 0.5], [0.5, 0.5]);
    await drawing.line('Red1', [0.5, 0.5], [1, 0.5]);
    await drawing.line('Blue2', [0.5, 0], [0.5, 1]);
    const changes = await drawing.changes();
    expect(tidy(changes)).toEqual({
      ...NOTHING,
      newCreases: [
        { a: [0, 0.5], b: [0.5, 0.5], to: 'valley' },
        { a: [0.5, 0], b: [0.5, 1], to: 'valley' },
        { a: [0.5, 0.5], b: [1, 0.5], to: 'mountain' },
      ],
    });
    expect(drawsSomething(changes)).toBe(true);
    await lands(sheet, drawing);
  });

  it('opens a fold that is erased, or made auxiliary', async () => {
    const state = await halved();
    const erased = await engines.open(state);
    await erased.erase(MIDDLE);
    const opened = { ...NOTHING, creases: [{ a: [0.5, 0], b: [0.5, 1], to: 'open' }] };
    expect(tidy(await erased.changes())).toEqual(opened);
    const made = await engines.open(state);
    await made.recolor('Cyan3', MIDDLE);
    expect(tidy(await made.changes())).toEqual(opened);
    // The paper keeps the crease either way, as an auxiliary line.
    const next = await lands(state, made);
    const flat = await engines.open(next);
    await flat.erase(MIDDLE);
    expect(tidy(await flat.changes())).toEqual(NOTHING);
    expect(drawsSomething(await flat.changes())).toBe(false);
  });

  it('sets a crease that is there: an auxiliary line folded, a fold turned or given an angle', async () => {
    const state = await halved();
    const turned = await engines.open(state);
    await turned.recolor('Red1', MIDDLE);
    expect(tidy(await turned.changes()).creases).toEqual([
      { a: [0.5, 0], b: [0.5, 1], to: 'mountain' },
    ]);
    await lands(state, turned);

    const angled = await engines.open(state);
    await angled.setAngle(90, MIDDLE);
    expect(tidy(await angled.changes()).creases).toEqual([
      { a: [0.5, 0], b: [0.5, 1], to: 'valley', angle: 90 },
    ]);
    await angled.setAngle(0, MIDDLE);
    expect(tidy(await angled.changes()).creases).toEqual([
      { a: [0.5, 0], b: [0.5, 1], to: 'open' },
    ]);
    await angled.setAngle(180, MIDDLE);
    expect(tidy(await angled.changes())).toEqual(NOTHING);
  });

  it('folds an auxiliary line, recoloured or with a fold drawn over it', async () => {
    const sheet = engines.sheet();
    const marking = await engines.open(sheet);
    await marking.line('Cyan3', [0, 0.5], [1, 0.5]);
    expect(tidy(await marking.changes())).toEqual({
      ...NOTHING,
      newMarks: [{ a: [0, 0.5], b: [1, 0.5], letter: 'valley' }],
    });
    const marked = await lands(sheet, marking);
    const folded = { ...NOTHING, creases: [{ a: [0, 0.5], b: [1, 0.5], to: 'valley' }] };

    const recoloured = await engines.open(marked);
    await recoloured.recolor('Blue2', MIDDLE);
    expect(tidy(await recoloured.changes())).toEqual(folded);
    await lands(marked, recoloured);

    const drawnOver = await engines.open(marked);
    await drawnOver.line('Blue2', [0, 0.5], [1, 0.5]);
    expect(tidy(await drawnOver.changes())).toEqual(folded);
    engines.collapse(marked, await drawnOver.changes());
  });

  it('goes by the paper a line covers, not by where it is cut or joined', async () => {
    const state = await halved();
    const drawing = await engines.open(state);
    // Cuts the middle crease in two, and is gone again.
    await drawing.line('Blue2', [0, 0.5], [1, 0.5]);
    await drawing.erase([0.25, 0.5], [0.75, 0.5]);
    expect(tidy(await drawing.changes())).toEqual(NOTHING);

    // One half of it turned: the cut stays, and only that half changes.
    await drawing.line('Red1', [0, 0.5], [1, 0.5]);
    await drawing.recolor('Red1', [0.5, 0.75]);
    expect(tidy(await drawing.changes())).toEqual({
      ...NOTHING,
      creases: [{ a: [0.5, 0.5], b: [0.5, 1], to: 'mountain' }],
      newCreases: [{ a: [0, 0.5], b: [1, 0.5], to: 'mountain' }],
    });
  });

  it('is one new line where a drawn one runs on from a crease the paper has', async () => {
    const sheet = engines.sheet();
    const marking = await engines.open(sheet);
    await marking.line('Cyan3', [0.5, 0], [0.5, 0.5]);
    const marked = await lands(sheet, marking);
    const drawing = await engines.open(marked);
    await drawing.erase([0.5, 0.25]);
    await drawing.line('Blue2', [0.5, 0], [0.5, 1]);
    expect(tidy(await drawing.changes())).toEqual({
      creases: [{ a: [0.5, 0], b: [0.5, 0.5], to: 'valley' }],
      newCreases: [{ a: [0.5, 0.5], b: [0.5, 1], to: 'valley' }],
      newMarks: [],
    });
    await lands(marked, drawing);
  });

  it('leaves out a line on the paper’s edge, and an auxiliary line off the paper', async () => {
    const drawing = await engines.open(engines.sheet());
    await drawing.paste(['Cyan3', [0.2, 0], [0.6, 0]], ['Cyan3', [1.2, 0.2], [1.4, 0.6]]);
    expect(await drawing.changes()).toEqual({ ...NOTHING, edgeMoved: false, unassigned: false });
  });

  it('is only a new crease where a fold and an auxiliary line are drawn on one another', async () => {
    const drawing = await engines.open(engines.sheet());
    await drawing.paste(['Cyan3', [0, 0.5], [1, 0.5]], ['Blue2', [0.25, 0.5], [1, 0.5]]);
    expect(tidy(await drawing.changes())).toEqual({
      creases: [],
      newCreases: [{ a: [0.25, 0.5], b: [1, 0.5], to: 'valley' }],
      newMarks: [{ a: [0, 0.5], b: [0.25, 0.5], letter: 'valley' }],
    });
  });

  it('tells when the paper’s edge has moved, and not when it is only cut', async () => {
    const state = await halved();
    const cut = await engines.open(state);
    await cut.line('Blue2', [0, 0.3], [1, 0.3]);
    expect((await cut.changes()).edgeMoved).toBe(false);

    const open = await engines.open(engines.sheet());
    await open.erase([0.5, 0]);
    expect((await open.changes()).edgeMoved).toBe(true);
    await open.line('Black0', [0, 0], [1, 0]);
    expect((await open.changes()).edgeMoved).toBe(false);

    const wall = await engines.open(engines.sheet());
    await wall.line('Black0', [0.5, 0], [0.5, 1]);
    expect((await wall.changes()).edgeMoved).toBe(true);
  });

  it('tells of a line that says neither mountain nor valley', async () => {
    const drawing = await engines.open(engines.sheet());
    await drawing.line('None', [0.5, 0], [0.5, 1]);
    const changes = await drawing.changes();
    expect(changes.unassigned).toBe(true);
    expect(drawsSomething(changes)).toBe(true);
  });

  const PAPERS: [string, FoldPaper, At, At][] = [
    [
      'a rectangle',
      { shape: { kind: 'rectangle', aspect: [210, 297] }, startSide: 'front' },
      [0, 0.5],
      [210 / 297, 0.5],
    ],
    [
      'a triangle',
      {
        shape: {
          kind: 'polygon',
          points: [
            [0, 0],
            [1, 0],
            [0.5, 0.8],
          ],
        },
        startSide: 'front',
      },
      [0.5, 0],
      [0.5, 0.8],
    ],
  ];
  it.each(PAPERS)('finds its way back to the sheet on %s', async (_name, paper) => {
    const sheet = engines.sheet(paper);
    const outline = engines.fold.summary(sheet).sheet;
    const xs = outline.map(([x]) => x);
    const ys = outline.map(([, y]) => y);
    const left = Math.min(...xs);
    const bottom = Math.min(...ys);
    const drawing = await engines.open(sheet);
    // Up the middle of the sheet's box, which every one of these papers has a point or an edge on.
    const across = (Math.max(...xs) - left) / 2;
    const height = Math.max(...ys) - bottom;
    await drawing.line('Blue2', [across, 0], [across, height]);
    const { newCreases } = tidy(await drawing.changes());
    expect(newCreases).toHaveLength(1);
    expect(newCreases[0]!.a[0]).toBeCloseTo(left + across, 6);
    expect(newCreases[0]!.b[1]).toBeCloseTo(bottom + height, 6);
    await lands(sheet, drawing);
  });

  it('turns a preliminary base into a bird base in one step', async () => {
    const sheet = engines.sheet();
    const base = await engines.open(sheet);
    await base.line('Red1', [0, 0], [1, 1]);
    await base.line('Cyan3', [0, 1], [1, 0]);
    await base.line('Blue2', [0, 0.5], [1, 0.5]);
    await base.line('Blue2', [0.5, 0], [0.5, 1]);
    const preliminary = await lands(sheet, base);

    const bird = await engines.open(preliminary);
    // Where the petal folds meet the middle creases, in from each side.
    const near = Math.tan(Math.PI / 8) / 2;
    const [west, south, east, north]: At[] = [
      [near, 0.5],
      [0.5, near],
      [1 - near, 0.5],
      [0.5, 1 - near],
    ];
    const kites: [At, At][] = [
      [[0, 0], west!],
      [[0, 1], west!],
      [[0, 0], south!],
      [[1, 0], south!],
      [[1, 0], east!],
      [[1, 1], east!],
      [[0, 1], north!],
      [[1, 1], north!],
    ];
    for (const [corner, tip] of kites) await bird.line('Blue2', corner, tip);
    await bird.line('Red1', west!, north!);
    await bird.line('Red1', south!, east!);
    // The outer end of each middle crease opens: the petal folds cut them where they meet.
    await bird.recolor('Cyan3', [near / 2, 0.5], [0.5, near / 2]);
    await bird.erase([1 - near / 2, 0.5], [0.5, 1 - near / 2]);
    const { creases, newCreases, newMarks } = await bird.changes();
    expect(creases.map(({ to }) => to)).toEqual(['open', 'open', 'open', 'open']);
    expect(newCreases.map(({ to }) => to).sort()).toEqual([
      'mountain',
      'mountain',
      ...kites.map(() => 'valley'),
    ]);
    expect(newMarks).toEqual([]);
    const next = engines.collapse(preliminary, await bird.changes());
    // The mountain diagonal, in two halves, and the two petal folds; the inner middles and the kites.
    expect(engines.fold.summary(next)).toMatchObject({ creases: { mountain: 4, valley: 12 } });
  });
});
