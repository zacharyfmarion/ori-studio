// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { createStep } from '../document/diagramDocument';
import type { PickedFile } from '../../platform/fileService';
import type { ImportTarget } from '../../store/workspaceStore/diagramBatchImport';
import { runImportJob } from './importJob';
import type { PreparedCp } from './prepareCp';
import { useImportDialogStore } from './importDialogStore';
import { useWorkspaceStore } from '../../store/workspaceStore';

const mocks = vi.hoisted(() => ({
  prepare: vi.fn(),
  close: vi.fn(),
  commit: vi.fn(),
  limits: null as unknown,
}));
vi.mock('./prepareCp', async (original) => ({
  ...(await original<typeof import('./prepareCp')>()),
  CpImportPreparer: class {
    constructor(_diagram: unknown, limits: unknown) {
      mocks.limits = limits;
    }
    prepare = mocks.prepare;
    close = mocks.close;
  },
}));
vi.mock('../../store/workspaceStore/diagramBatchImport', () => ({
  commitDiagramImport: mocks.commit,
  importTarget: () => ({}),
}));
const analytics = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock('../../analytics', () => ({
  ...analytics,
  trackDiagramPictureUploaded: vi.fn(),
  bucketCount: () => '1-10',
  COUNT_BUCKETS: [],
}));
const pictures = vi.hoisted(() => ({ importStepPicture: vi.fn() }));
vi.mock('../upload/importStepPicture', async (original) => ({
  ...(await original<typeof import('../upload/importStepPicture')>()),
  importStepPicture: pictures.importStepPicture,
}));
const target: ImportTarget = {
  loadId: 0,
  diagram: null,
  anchor: { stepId: null, fills: false },
};
const options = { foldTimeoutMs: 5000, foldLines: null };
const prepared = (step = createStep()): PreparedCp => ({
  steps: [step],
  assets: [{ id: 'asset-1', kind: 'svg', svg: '<svg/>', widthPx: 4, heightPx: 4, bytes: 6 }],
  notices: [],
  refused: [],
  carried: 0,
});
const file = (name: string, content = name): PickedFile => ({
  name,
  type: '',
  size: content.length,
  read: vi.fn(async () => new TextEncoder().encode(content)),
});
beforeEach(() => {
  vi.clearAllMocks();
  mocks.close.mockResolvedValue(undefined);
  mocks.prepare.mockImplementation(async () => prepared());
  mocks.commit.mockImplementation((groups) =>
    groups.reduce((count: number, g: { steps: unknown[] }) => count + g.steps.length, 0)
  );
});
it('prepares duplicate CP contents once but publishes distinct ordered steps in one batch', async () => {
  const result = await runImportJob(
    [file('2.cp', 'same'), file('3.cp', 'same')],
    target,
    options,
    new AbortController().signal,
    new AbortController().signal,
    () => {}
  );
  expect(result.added).toBe(2);
  expect(mocks.prepare).toHaveBeenCalledTimes(1);
  expect(mocks.commit).toHaveBeenCalledTimes(1);
  const groups = mocks.commit.mock.calls[0]![0];
  expect(groups[0].steps[0].id).not.toBe(groups[1].steps[0].id);
  // The pattern both keep is staged, and counted, once.
  expect(groups.map((group: PreparedCp) => group.assets.length)).toEqual([1, 0]);
  expect(mocks.close).toHaveBeenCalledOnce();
});
it('stops at what it may prepare in all, the patterns the steps keep counted', async () => {
  mocks.prepare.mockImplementation(async () => {
    const [asset] = prepared().assets;
    return { ...prepared(), assets: [{ ...asset!, bytes: 100 * 1024 * 1024 }] };
  });
  const files = [file('1.cp'), file('2.cp'), file('3.cp')];
  const signal = new AbortController().signal;
  await expect(runImportJob(files, target, options, signal, signal, () => {})).rejects.toThrow(
    'exceed 384 MiB'
  );
  expect(mocks.prepare).toHaveBeenCalledTimes(2);
  expect(mocks.commit).not.toHaveBeenCalled();
  expect(mocks.close).toHaveBeenCalledOnce();
});
it('names a refused sheet by its place in the file, and a file’s only one by the file', async () => {
  mocks.prepare
    .mockResolvedValueOnce({ ...prepared(), refused: [{ sheet: 2, message: 'Too large' }] })
    .mockResolvedValueOnce({
      ...prepared(),
      steps: [],
      refused: [{ sheet: null, message: 'Too large' }],
    });
  const signal = new AbortController().signal;
  const files = [file('two.cp'), file('one.cp')];
  const result = await runImportJob(files, target, options, signal, signal, () => {});
  expect(result.added).toBe(1);
  expect(result.failures).toEqual([
    { name: 'two.cp · 2', message: 'Too large' },
    { name: 'one.cp', message: 'Too large' },
  ]);
});
it('reports malformed files and imports the remaining files', async () => {
  mocks.prepare.mockRejectedValueOnce(new Error('Malformed CP'));
  const result = await runImportJob(
    [file('bad.cp'), file('good.cp')],
    target,
    options,
    new AbortController().signal,
    new AbortController().signal,
    () => {}
  );
  expect(result.added).toBe(1);
  expect(result.failures).toEqual([{ name: 'bad.cp', message: 'Malformed CP' }]);
});
it('cancelling after preparation adds nothing', async () => {
  const controller = new AbortController();
  mocks.prepare.mockImplementation(async () => {
    controller.abort();
    return prepared();
  });
  await expect(
    runImportJob(
      [file('2.cp')],
      target,
      options,
      controller.signal,
      new AbortController().signal,
      () => {}
    )
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(mocks.commit).not.toHaveBeenCalled();
  expect(mocks.close).toHaveBeenCalledOnce();
});
it('lands the steps with their fold lines or without, as asked', async () => {
  const signal = new AbortController().signal;
  for (const foldLines of [true, false, null]) {
    await runImportJob([file('1.cp')], target, { ...options, foldLines }, signal, signal, () => {});
    expect(mocks.commit.mock.lastCall!.slice(1)).toEqual([target, foldLines]);
  }
  expect(analytics.track.mock.calls.map(([, { fold_lines }]) => fold_lines)).toEqual([
    'on',
    'off',
    undefined,
  ]);
});
it('Finish now leaves folding cancelled while continuing to stage every CP', async () => {
  const folds = new AbortController();
  folds.abort();
  const result = await runImportJob(
    [file('2.cp'), file('3.cp')],
    target,
    options,
    new AbortController().signal,
    folds.signal,
    () => {}
  );
  expect(result.added).toBe(2);
  expect(mocks.prepare).toHaveBeenCalledTimes(2);
  expect(mocks.limits).toMatchObject({ finish: { aborted: true }, cancel: { aborted: false } });
});

it('imports any picture the uploader takes, as an upload, and records what sanitizing changed', async () => {
  const notices = [{ kind: 'removed-external' }];
  pictures.importStepPicture
    .mockResolvedValueOnce({
      ok: true,
      content: { kind: 'raster', src: 'data:image/png;base64,AA', widthPx: 4, heightPx: 4 },
      bytes: 10,
      format: 'png',
      fileBytes: 10,
      notices: [],
    })
    .mockResolvedValueOnce({
      ok: true,
      content: { kind: 'svg', svg: '<svg/>', widthPx: 4, heightPx: 4 },
      bytes: 6,
      format: 'svg',
      fileBytes: 6,
      notices,
    })
    .mockResolvedValueOnce({ ok: false, format: 'jpeg', fileBytes: 3, reason: 'unreadable' });
  const noteDiagramPictureChanges = vi.fn();
  useWorkspaceStore.setState({ noteDiagramPictureChanges });
  const result = await runImportJob(
    [file('1.png'), file('2.svg'), file('3.jpg')],
    target,
    options,
    new AbortController().signal,
    new AbortController().signal,
    () => {}
  );
  const groups = mocks.commit.mock.calls[0]![0];
  expect(groups[0].assets[0]).toMatchObject({ kind: 'raster', widthPx: 4 });
  expect(groups[0].steps[0].picture.key).toBe(`asset:${groups[0].assets[0].id}`);
  expect(noteDiagramPictureChanges).toHaveBeenCalledWith(groups[1].assets[0].id, notices);
  expect(result.failures).toEqual([{ name: '3.jpg', message: 'the picture could not be read' }]);
});
it('lists only what an import takes when a drop opens the dialog', () => {
  useImportDialogStore.getState().open([file('a.cp'), file('notes.txt'), file('b.png')]);
  expect(useImportDialogStore.getState().files.map((f) => f.name)).toEqual(['a.cp', 'b.png']);
  useImportDialogStore.getState().close();
});
