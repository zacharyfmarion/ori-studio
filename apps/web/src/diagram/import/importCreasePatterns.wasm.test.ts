// @vitest-environment jsdom
/**
 * Crease patterns imported with the real kernels, files to steps: one step for
 * each sheet, each with a pattern of its own, and Edit left as it was. Edit's
 * kernel does not exist here, so an import that asked it anything would fail.
 */
import '../../layer-spread/captureWorker.testSupport';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { wasmAvailable } from '../../cp-workspace/sheets/sheetsWasmTestSupport';
import type { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpDocumentState,
} from '../../engine/oristudioCpTypes';
import type { PickedFile } from '../../platform/fileService';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  commitDiagramImport,
  importTarget,
  type ImportTarget,
} from '../../store/workspaceStore/diagramBatchImport';
import { InProcessWorker, WorkerErrorEvent } from '../capture/inProcessWorkers.testSupport';
import { refreshDiagramStep, showLinkedStepAs } from '../capture/stepCaptureActions';
import { linkStatusNow } from '../capture/useLinkStatus';
import {
  createDiagram,
  ownsPattern,
  stepsOf,
  type DiagramOwnedCpSource,
  type DiagramStep,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { readDiagram, writeDiagram } from '../document/diagramFile';
import * as foldLines from '../foldLines/foldLinesBetween';
import { renderDefox } from './defoxRenderer.js';
import { runImportJob, type ImportProgress } from './importJob';
import { CpImportPreparer } from './prepareCp';

vi.mock('../../engines/engineHost', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../engines/engineHost')>()),
  connectEngine: async () => {
    throw new Error('The import asked Edit’s kernel');
  },
  isEngineConnected: () => false,
}));
vi.mock('../../monitoring', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  reportError: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), message: vi.fn(), success: vi.fn() } }));
const analytics = vi.hoisted(() => ({ track: vi.fn(), trackDiagramFoldLinesDrawn: vi.fn() }));
vi.mock('../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics')>()),
  ...analytics,
}));
const cap = vi.hoisted(() => ({ bytes: null as number | null }));
vi.mock('../document/cpDocumentAsset', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../document/cpDocumentAsset')>();
  return {
    ...actual,
    get CP_DOCUMENT_MAX_BYTES() {
      return cap.bytes ?? actual.CP_DOCUMENT_MAX_BYTES;
    },
  };
});
const cut = vi.hoisted(() => ({
  change: null as ((sheet: OristudioCpDocumentSnapshot) => void) | null,
}));
vi.mock('../../cp-workspace/sheets/cutSheet', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../cp-workspace/sheets/cutSheet')>();
  return {
    ...actual,
    cutSheets: (document: OristudioCpDocumentSnapshot, index: CpSheetIndex) => {
      const result = actual.cutSheets(document, index);
      if (cut.change) cut.change(result.documents[0]!);
      return result;
    },
  };
});

const bitmap = vi.hoisted(() => ({ kept: false }));
vi.mock('../../store/workspaceStore/diagramCapture', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../store/workspaceStore/diagramCapture')>();
  /** A picture past the budget, as `keptPicture` keeps it: a browser's canvas draws the real one. */
  const asset = { kind: 'raster', src: 'data:,', widthPx: 1, heightPx: 1, bytes: 6 } as const;
  const drawn = {
    picture: { kind: 'asset', assetId: 'raster', paperScale: 1, styleKey: '', key: 'raster' },
    asset: { ...asset, id: 'raster' },
  } as Awaited<ReturnType<typeof actual.keptPicture>>;
  return {
    ...actual,
    keptPicture: (...args: Parameters<typeof actual.keptPicture>) =>
      bitmap.kept ? Promise.resolve(drawn) : actual.keptPicture(...args),
  };
});

const { engines, instead } = InProcessWorker;
const state = () => useWorkspaceStore.getState();
const steps = () => stepsOf(state().diagram!);
const never = () => new Promise<never>(() => undefined);

type CpLine = [kind: 1 | 2 | 3 | 4, ax: number, ay: number, bx: number, by: number];
/** A 400 square's border, cut where `at` says on its top and bottom. */
const rim = (...at: number[]): CpLine[] => [
  ...[-200, ...at].flatMap((x, index): CpLine[] => {
    const next = at[index] ?? 200;
    return [
      [1, x, -200, next, -200],
      [1, next, 200, x, 200],
    ];
  }),
  [1, 200, -200, 200, 200],
  [1, -200, 200, -200, -200],
];
const at = (dx: number, lines: CpLine[]): CpLine[] =>
  lines.map(([kind, ax, ay, bx, by]) => [kind, ax + dx, ay, bx + dx, by]);
/** Folded in half down its middle. */
const HALVED: CpLine[] = [...rim(0), [3, 0, -200, 0, 200]];
/** That folded in half again, across. */
const QUARTERED: CpLine[] = [
  ...[-200, 200].flatMap((side): CpLine[] => [
    [1, -200, side, 0, side],
    [1, 0, side, 200, side],
    [1, side, -200, side, 0],
    [1, side, 0, side, 200],
    [3, 0, 0, 0, side],
  ]),
  [3, -200, 0, 0, 0],
  [2, 0, 0, 200, 0],
];
/** Folded into thirds, over and under. */
const PLEATED: CpLine[] = [...rim(-100, 100), [3, -100, -200, -100, 200], [2, 100, -200, 100, 200]];
/** Rolled up over a strip too narrow for it: no order of its layers is right. */
const ROLLED: CpLine[] = [...rim(-40, 40), [3, -40, -200, -40, 200], [3, 40, -200, 40, 200]];
/** Two creases that cross with no vertex there: nothing folds. */
const CROSSED: CpLine[] = [...rim(0), [3, 0, -200, 0, 200], [2, -200, 0, 200, 0]];
/** A sheet with a window in it. */
const FRAME: CpLine[] = [
  ...rim(),
  [1, -50, -50, 50, -50],
  [1, 50, -50, 50, 50],
  [1, 50, 50, -50, 50],
  [1, -50, 50, -50, -50],
];
/** An aux line across one half, which changes no fold. */
const SCORE: CpLine[] = [[4, 30, -40, 160, 90]];
const cp = (...sheets: CpLine[][]) =>
  sheets
    .flat()
    .map((line) => line.join(' '))
    .join('\n');
const file = (name: string, text: string): PickedFile => {
  const bytes = new TextEncoder().encode(text);
  return { name, type: '', size: bytes.byteLength, read: async () => bytes };
};

interface Run {
  target?: ImportTarget;
  foldTimeoutMs?: number;
  foldLines?: boolean;
  cancel?: AbortSignal;
  finish?: AbortSignal;
  onProgress?: (progress: ImportProgress) => void;
}
const run = (files: PickedFile[], options: Run = {}) =>
  runImportJob(
    files,
    options.target ?? importTarget(),
    { foldTimeoutMs: options.foldTimeoutMs ?? 20_000, foldLines: options.foldLines ?? true },
    options.cancel ?? new AbortController().signal,
    options.finish ?? new AbortController().signal,
    options.onProgress ?? (() => undefined)
  );
const sourceOf = (step: DiagramStep): DiagramOwnedCpSource => {
  if (!ownsPattern(step.source)) throw new Error(`${step.id} owns no pattern`);
  return step.source;
};
const modes = () => steps().map((step) => sourceOf(step).render.mode);
const patterns = () => Object.keys(state().diagram!.assets);

describe.skipIf(!wasmAvailable)('importing crease patterns', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('Worker', InProcessWorker);
    vi.stubGlobal('ErrorEvent', WorkerErrorEvent);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    InProcessWorker.reset();
    cap.bytes = null;
    cut.change = null;
    bitmap.kept = false;
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** Every step reads its own pattern, and a Refresh finds nothing to change. */
  async function settled() {
    expect(InProcessWorker.running()).toBe(0);
    for (const { id } of steps()) {
      const before = state().diagram!;
      const step = steps().find((entry) => entry.id === id)!;
      expect(linkStatusNow(step)).toBe('current');
      expect(await refreshDiagramStep(id)).toBe(true);
      expect(steps().find((entry) => entry.id === id)).toEqual(step);
      expect(state().diagram).toBe(before);
    }
    expect(InProcessWorker.running()).toBe(0);
  }

  it('makes a folded step of every sheet, each with a pattern of its own, as one undo step', async () => {
    const edit = {
      oristudioCpDocument: { handle: 1, loadSerial: 3 } as OristudioCpDocumentState,
      oristudioCpRevision: 7,
      oristudioCpSelection: { ...state().oristudioCpSelection },
      oristudioCpHistoryPast: [{ label: 'Drawn' } as never],
      oristudioCpHistoryFuture: [],
    };
    useWorkspaceStore.setState(edit);
    const result = await run([
      file('1.cp', cp(HALVED, at(500, PLEATED))),
      file('2.cp', cp(PLEATED)),
    ]);
    expect(result).toMatchObject({ added: 3, failures: [], notices: [] });
    expect(modes()).toEqual(['folded-flat', 'folded-flat', 'folded-flat']);
    expect(steps().every((step) => step.picture && !step.importStatus)).toBe(true);
    expect(new Set(steps().map((step) => sourceOf(step).pattern)).size).toBe(3);
    // One engine for the lot, and Edit's none; and it let every pattern go.
    expect(engines).toHaveLength(1);
    const { calls } = engines[0]!;
    const loads = calls.filter((name) => name === 'loadCp' || name === 'loadDocument');
    expect(loads).toHaveLength(5);
    expect(calls.filter((name) => name === 'freeDocument')).toHaveLength(5);
    expect(state().diagramHistory.past.map((entry) => entry.label)).toEqual(['Import steps']);
    expect(state().diagramSelectedStepIds).toEqual([steps()[0]!.id]);
    for (const [name, value] of Object.entries(edit))
      expect(state()[name as keyof typeof edit]).toBe(value);
    await settled();

    const imported = state().diagram!;
    expect(state().undoDiagram()).toBe(true);
    expect(state().diagram).toBeNull();
    expect(state().redoDiagram()).toBe(true);
    expect(state().diagram).toBe(imported);
    expect(state().oristudioCpHistoryPast).toBe(edit.oristudioCpHistoryPast);
  });

  it('draws on each step the folds the next one makes, on the step it lands after too', async () => {
    const lines = () =>
      steps().map((step) =>
        (step.annotations as KnownDiagramAnnotation[]).map(({ kind, imported }) => [kind, imported])
      );
    expect(await run([file('1.cp', cp(rim()))])).toMatchObject({ added: 1, lined: 0 });
    const worked = vi.spyOn(foldLines, 'foldLinesBetween');
    const result = await run([file('2.cp', cp(HALVED)), file('3.cp', cp(QUARTERED))]);
    expect(result).toMatchObject({ added: 2, lined: 2, failures: [] });
    const line = ['valley-line', 'untouched'];
    expect(lines()).toEqual([[line], [line], []]);
    // The two that were staged together were compared before they landed.
    expect(worked).toHaveBeenCalledTimes(1);
    expect(analytics.trackDiagramFoldLinesDrawn.mock.calls).toEqual([['import', 2]]);
    await settled();
    expect(state().undoDiagram()).toBe(true);
    expect(lines()).toEqual([[]]);
  });

  it('draws none when asked not to, whatever the diagram does with other new steps', async () => {
    await run([file('1.cp', cp(rim()))], { foldLines: false });
    state().setDiagramAllFoldLines(true);
    const without = await run([file('2.cp', cp(HALVED)), file('3.cp', cp(QUARTERED))], {
      foldLines: false,
    });
    // The first step's own switch is on, and it draws the fold to the new one.
    expect(without).toMatchObject({ added: 2, lined: 1 });
    expect(steps().map(({ annotations }) => annotations.length)).toEqual([1, 0, 0]);
    expect(Object.keys(state().diagram!.foldLines!.steps)).toEqual([steps()[0]!.id]);
  });

  it('keeps every step’s pattern through a saved file', async () => {
    await run([file('1.cp', cp(HALVED, at(500, PLEATED)))]);
    const read = readDiagram(JSON.parse(JSON.stringify(writeDiagram(state().diagram!))))!;
    useWorkspaceStore.setState({ diagram: read.document });
    await settled();
  });

  it('lands though Edit’s pattern changes meanwhile, and not in a diagram changed meanwhile', async () => {
    let edits = 0;
    const onProgress = () => {
      edits += 1;
      useWorkspaceStore.setState({
        oristudioCpDocument: { handle: 1, loadSerial: edits } as OristudioCpDocumentState,
        oristudioCpRevision: edits,
      });
    };
    expect(await run([file('1.cp', cp(HALVED))], { onProgress })).toMatchObject({ added: 1 });
    expect(edits).toBeGreaterThan(2);

    const before = state().diagram!;
    const rename = () => state().setDiagramTitle('Renamed meanwhile');
    await expect(run([file('2.cp', cp(PLEATED))], { onProgress: rename })).rejects.toThrow(
      'changed while importing'
    );
    expect(state().diagram!.steps).toBe(before.steps);
    expect(InProcessWorker.running()).toBe(0);
  });

  it('says how many lines are outside every sheet, and counts no border shared by two', async () => {
    const outside: CpLine[] = [
      [2, 900, 0, 950, 0],
      [3, 900, 50, 950, 50],
    ];
    const result = await run([
      file('two.cp', cp(HALVED, outside)),
      file('one.cp', cp(PLEATED, outside.slice(1))),
      // Two sheets, their top border drawn as one line.
      file(
        'shared.cp',
        cp([[1, -200, -200, 700, -200], ...rim().slice(1), ...at(500, rim().slice(1))])
      ),
    ]);
    expect(result.notices).toEqual([
      { name: 'two.cp', message: '2 lines outside the paper were left out.' },
      { name: 'one.cp', message: '1 line outside the paper was left out.' },
    ]);
    expect(result).toMatchObject({ added: 4, failures: [] });
    await settled();
  });

  it('gives a file with no sheet, or one that cannot be read, a row and imports the rest', async () => {
    const result = await run([
      file('open.cp', cp(HALVED.slice(1))),
      file('empty.cp', ''),
      file('nan.cp', '1 0 0 NaN 1'),
      file('good.cp', cp(HALVED)),
    ]);
    expect(result.failures).toEqual([
      {
        name: 'open.cp',
        message: 'No sheet of paper was found: the pattern needs a closed border',
      },
      { name: 'empty.cp', message: expect.any(String) },
      { name: 'nan.cp', message: expect.any(String) },
    ]);
    expect(result.added).toBe(1);
    expect(modes()).toEqual(['folded-flat']);
  });

  it('refuses a sheet too large to keep, with its size and the limit, and lands the rest', async () => {
    cap.bytes = 1_300;
    const result = await run([
      file('1.cp', cp(HALVED, at(500, [...PLEATED, [4, 0, -10, 0, 10], [4, 20, -10, 20, 10]]))),
    ]);
    expect(result.failures).toEqual([
      { name: '1.cp · 2', message: expect.stringMatching(/\d.*\d/) },
    ]);
    expect(result.added).toBe(1);
    expect(patterns()).toHaveLength(1);
  });

  it('leaves out a sheet that does not come out of its file as it was in it', async () => {
    cut.change = (sheet) => {
      for (const line of sheet.crease_pattern.line_segments)
        for (const point of [line.a, line.b]) if (point.y === 200) point.y = 180;
    };
    const result = await run([file('1.cp', cp(HALVED, at(500, PLEATED)))]);
    expect(result.failures).toEqual([
      {
        name: '1.cp · 1',
        message: 'This sheet’s border could not be read on its own, so the sheet was left out.',
      },
    ]);
    expect(result.added).toBe(1);
  });

  it('draws the crease pattern of a sheet that does not fold, holes and all, and says why', async () => {
    const result = await run([
      file('rolled.cp', cp(ROLLED)),
      file('crossed.cp', cp(CROSSED)),
      file('good.cp', cp(HALVED)),
    ]);
    expect(steps().map((step) => step.importStatus)).toEqual(['failed', 'failed', undefined]);
    expect(modes()).toEqual(['crease-pattern', 'crease-pattern', 'folded-flat']);
    expect(result.failures).toEqual([]);
    expect(result.notices).toEqual([
      {
        name: 'rolled.cp',
        message: 'No folded state was found; the step keeps its crease pattern.',
      },
      { name: 'crossed.cp', message: expect.stringContaining('keeps its crease pattern') },
    ]);
    await settled();
  });

  it('keeps the crease pattern of a fold that comes out with nothing to draw', async () => {
    instead.set('foldedFigurePaperScene', async () => null);
    await run([file('1.cp', cp(HALVED))]);
    expect(steps()[0]).toMatchObject({ importStatus: 'failed', picture: { kind: 'scene' } });
    expect(modes()).toEqual(['crease-pattern']);
  });

  describe('when a fold is ended', () => {
    const outcomes: [string, string, (run: Run, folding: Promise<void>) => void][] = [
      [
        'by its time limit',
        'Folding took longer than the time limit; the step keeps its crease pattern.',
        (options) => {
          options.foldTimeoutMs = 60;
        },
      ],
      [
        'by its engine',
        'Folding failed; the step keeps its crease pattern.',
        (_options, folding) => void folding.then(() => engines.at(-1)!.crash()),
      ],
      [
        'by Finish import now',
        'Folding was left for later; the step keeps its crease pattern.',
        (options, folding) => {
          const finish = new AbortController();
          options.finish = finish.signal;
          void folding.then(() => finish.abort());
        },
      ],
    ];
    /** The first fold hangs; the ones after it do not. */
    function hang(): Promise<void> {
      return new Promise((resolve) => {
        instead.set('foldFigure', () => {
          instead.delete('foldFigure');
          resolve();
          return never();
        });
      });
    }

    it.each(outcomes)('%s, draws its crease pattern on a new one', async (how, why, end) => {
      const options: Run = {};
      end(options, hang());
      const result = await run([file('1.cp', cp(FRAME)), file('2.cp', cp(HALVED))], options);
      const finished = how.includes('Finish');
      expect(result.notices[0]).toEqual({ name: '1.cp', message: why });
      expect(result.failures).toEqual([]);
      expect(steps().map((step) => step.importStatus)).toEqual(
        finished ? ['pending', 'pending'] : ['failed', undefined]
      );
      expect(result.notices).toHaveLength(1);
      expect([engines.length, InProcessWorker.running()]).toEqual([2, 0]);
      await settled();
    });

    it('by Cancel, adds nothing and leaves no engine', async () => {
      const cancel = new AbortController();
      void hang().then(() => cancel.abort());
      await expect(
        run([file('1.cp', cp(HALVED)), file('2.cp', cp(HALVED))], { cancel: cancel.signal })
      ).rejects.toMatchObject({ name: 'AbortError' });
      expect(state().diagram).toBeNull();
      expect(state().diagramHistory.past).toEqual([]);
      expect([engines.length, InProcessWorker.running()]).toEqual([1, 0]);
      expect(analytics.track).not.toHaveBeenCalled();
    });

    it('by Cancel while an engine is still starting, waits for nothing', async () => {
      vi.stubGlobal('crossOriginIsolated', true);
      const cancel = new AbortController();
      instead.set('setCancelBuffer', () => {
        cancel.abort();
        return never();
      });
      await expect(
        run([file('1.cp', cp(HALVED))], { cancel: cancel.signal })
      ).rejects.toMatchObject({ name: 'AbortError' });
      expect([engines.length, InProcessWorker.running()]).toEqual([1, 0]);
    });
  });

  it('gives every file a row when no engine starts, and adds nothing', async () => {
    InProcessWorker.offline = true;
    const result = await run([file('1.cp', cp(HALVED))]);
    expect(result).toMatchObject({ added: 0, failures: [{ name: '1.cp' }] });
    expect(state().diagram).toBeNull();
    expect(InProcessWorker.running()).toBe(0);
  });

  it('keeps one pattern for the same sheet, in the import and in the diagram already', async () => {
    // The same file twice, then the same sheet in a file that is not the same.
    const same = [file('1.cp', cp(HALVED)), file('again.cp', cp(HALVED))];
    await run([...same, file('beside.cp', cp(HALVED, at(500, PLEATED)))]);
    expect(new Set(steps().map((step) => step.id)).size).toBe(4);
    expect(patterns()).toHaveLength(2);
    const [kept] = patterns();
    await run([file('later.cp', cp(HALVED)), file('other.cp', cp(PLEATED))]);
    expect(steps()).toHaveLength(6);
    expect(patterns()).toHaveLength(3);
    expect(steps().filter((step) => sourceOf(step).pattern === kept)).toHaveLength(4);
    await settled();
  });

  it('keeps a picture too large to draw as lines beside the pattern it is of', async () => {
    bitmap.kept = true;
    await run([file('1.cp', cp(HALVED)), file('2.cp', cp(PLEATED))]);
    expect(steps().map((step) => step.picture)).toEqual([
      expect.objectContaining({ assetId: 'raster' }),
      expect.objectContaining({ assetId: 'raster' }),
    ]);
    expect(patterns().sort()).toEqual(
      ['raster', ...steps().map((step) => sourceOf(step).pattern)].sort()
    );
  });

  it('starts each fold where the step before it left the paper, and the first where it lands', async () => {
    await run([file('1.cp', cp(HALVED))]);
    const { id } = steps()[0]!;
    const back = { mode: 'folded-flat', side: 'back', rotationDeg: 90, foldCase: 1 } as const;
    const diagram = state().diagram!;
    useWorkspaceStore.setState({
      diagram: {
        ...diagram,
        steps: steps().map((step) => ({ ...step, source: { ...sourceOf(step), render: back } })),
      },
    });
    expect(await refreshDiagramStep(id)).toBe(true);
    await run([file('2.cp', cp(PLEATED)), file('3.cp', cp(HALVED, at(500, PLEATED)))]);
    expect(steps()).toHaveLength(4);
    for (const step of steps().slice(1))
      expect(sourceOf(step).render).toMatchObject({ side: 'back', rotationDeg: 90 });
    expect(analytics.track).toHaveBeenLastCalledWith('diagram import completed', {
      format: 'batch',
      count: '<=5',
      failures: '<=1',
      carried: '<=5',
      fold_lines: 'on',
    });
    await settled();
  });

  it.each([
    ['sheet', [file('1.cp', cp(HALVED, at(500, PLEATED), at(1000, HALVED)))]],
    [
      'file',
      [file('1.cp', cp(HALVED)), file('2.cp', cp(PLEATED)), file('3.cp', cp(HALVED, SCORE))],
    ],
  ])('starts a fold from the %s before it with nothing to land after', async (_from, files) => {
    await run(files);
    expect(modes()).toEqual(['folded-flat', 'folded-flat', 'folded-flat']);
    // Two of the three: the first has no step before it.
    expect(analytics.track).toHaveBeenLastCalledWith(
      'diagram import completed',
      expect.objectContaining({ carried: '<=5' })
    );
  });

  it('fills an empty step with the first sheet, keeping its words', async () => {
    const stepId = state().addDiagramStep()!;
    state().setDiagramStepText(stepId, 'Fold in half');
    await run([file('1.cp', cp(HALVED, at(500, PLEATED)))]);
    expect(steps().map((step) => step.id)[0]).toBe(stepId);
    expect(steps()).toHaveLength(2);
    expect(steps()[0]).toMatchObject({ text: 'Fold in half' });
    await settled();
  });

  it('folds a step left for later when it is shown folded, and lets its mark go', async () => {
    const finish = new AbortController();
    finish.abort();
    await run([file('1.cp', cp(HALVED))], { finish: finish.signal });
    const [step] = steps();
    expect(step).toMatchObject({ importStatus: 'pending' });
    expect(await showLinkedStepAs(step!.id, 'folded', 'pane')).toBe(true);
    expect(steps()[0]!.importStatus).toBeUndefined();
    expect(modes()).toEqual(['folded-flat']);
    await settled();
  });

  describe('from a Defox project', () => {
    const square = () => ({
      V: [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      Vf: [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      FV: [[0, 1, 2, 3]],
      EV: [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 0],
      ],
      FE: [[0, 1, 2, 3]],
      EF: [[0], [0], [0], [0]],
      Ff: [false],
      EA: ['B', 'B', 'B', 'B'],
      UV: [],
      FU: [[]],
      UA: [],
      Vc: [0, 0, 0, 0],
      VV: [
        [1, 3],
        [0, 2],
        [1, 3],
        [0, 2],
      ],
    });
    const view = () => {
      const [entry] = renderDefox(
        JSON.stringify([
          { id: 1, fold_cp: square(), fold: square(), params: {}, lin: { S: [0] }, symbols: [] },
        ])
      );
      if (!entry?.ok) throw new Error('fixture');
      return entry;
    };
    async function prepare(change: (cp: string) => string = (text) => text) {
      const limits = {
        cancel: new AbortController().signal,
        finish: new AbortController().signal,
        foldTimeoutMs: 20_000,
      };
      const preparer = new CpImportPreparer(createDiagram(), limits);
      try {
        const entry = view();
        return { entry, prepared: await preparer.prepare(change(entry.cp), 'a', null, entry) };
      } finally {
        await preparer.close();
      }
    }

    it('keeps a saved view’s picture, and the pattern it is of', async () => {
      const { entry, prepared } = await prepare(() => cp(HALVED, SCORE));
      expect(prepared).toMatchObject({ notices: [], refused: [] });
      expect(commitDiagramImport([prepared], importTarget())).toBe(1);
      const [step] = steps();
      expect(sourceOf(step!).render).toEqual({ mode: 'defox', snapshot: entry.snapshot });
      expect(step!.importStatus).toBeUndefined();
      expect(step!.picture?.kind).toBe('fixed');
      expect(linkStatusNow(step!)).toBe('current');
      expect(patterns()).toEqual([sourceOf(step!).pattern]);
      expect(InProcessWorker.running()).toBe(0);
      // Its picture came with it: the pattern's faces, slow on a real project, are not asked for.
      expect(engines[0]!.calls).not.toContain('exportFoldLines');
    });

    it('is refused when it has more than one sheet', async () => {
      await expect(prepare((text) => `${text}\n${cp(at(900, rim()))}`)).rejects.toThrow(
        'more than one sheet of paper'
      );
    });
  });
});
