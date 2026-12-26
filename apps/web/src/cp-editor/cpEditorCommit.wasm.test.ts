import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FOLDS_FLAT_POLICY } from '../cp-workspace/diagnostics/checkGate';
import type { OristudioCpDocumentSnapshot } from '../engine/oristudioCpTypes';
import { DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS } from '../lib/creasePatternViewport';
import { reportError } from '../monitoring';
import { cpCommitBlock, createCpEditorCommit, type CpEditorCommitting } from './cpEditorCommit';
import type {
  CpEditorCommit,
  CpEditorDraft,
  CpEditorGate,
  CpEditorRequest,
} from './cpEditorGateway';
import { wasmAvailable } from './inProcessCpKernel.testSupport';
import {
  createPrivateCpEditor,
  type CpExamination,
  type PrivateCpEditor,
  type PrivateCpEditorState,
} from './privateCpEditor';
import {
  engines,
  resetTestEngines,
  settled,
  square,
  starting,
} from './privateCpEditor.testSupport';

vi.mock('../engines/cpTaskSession', async () => {
  const { testTaskSession } = await import('./privateCpEditor.testSupport');
  return { createCpTaskSession: testTaskSession };
});
vi.mock('../monitoring', () => ({ reportError: vi.fn() }));

/** A crease from the middle to each corner, which fold flat. */
const CLEAN = square(
  ['Red1', 0, 0, 200, 200],
  ['Red1', 0, 0, -200, 200],
  ['Red1', 0, 0, -200, -200],
  ['Blue2', 0, 0, 200, -200]
);
/** A crease that ends inside the paper, which no flat fold has. */
const STRAY = square(['Red1', -200, -200, 0, 0]);
const without = (document: OristudioCpDocumentSnapshot, color: string) => ({
  ...document,
  crease_pattern: {
    ...document.crease_pattern,
    line_segments: document.crease_pattern.line_segments.filter((line) => line.color !== color),
  },
});
const NO_SHEET = without(STRAY, 'Black0');

const GATE: CpEditorGate = {
  checks: FOLDS_FLAT_POLICY,
  blockedReason: 'Fix the errors',
  condition: ({ sheets: { sheetCount } }) => (sheetCount === 1 ? null : `${sheetCount} sheets`),
};
/** What a crease pattern is landed by, errors and all. */
const UNCHECKED: CpEditorGate = { condition: GATE.condition };

const examinedNow = ({ examined, revision }: PrivateCpEditorState) =>
  examined?.check.revision === revision;

const opened: { editor: PrivateCpEditor; committing: CpEditorCommitting }[] = [];
/** An editor on a pattern, not checked yet, and a commit that answers with `answer`. */
async function open(
  document: OristudioCpDocumentSnapshot,
  answer: CpEditorRequest['commit'] = async () => ({ status: 'committed' }),
  instead?: CpEditorRequest['instead']
) {
  const editor = createPrivateCpEditor(document, {
    viewOptions: () => DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
    keepViewOptions: vi.fn(),
  });
  const commit = vi.fn(answer);
  const land = vi.fn();
  const committing = createCpEditorCommit(editor, { gate: GATE, instead, commit }, land);
  opened.push({ editor, committing });
  await settled(editor, (state) => !state.opening);
  return { editor, committing, commit, land };
}
async function openChecked(...given: Parameters<typeof open>) {
  const all = await open(...given);
  await settled(all.editor, examinedNow);
  return all;
}
/** A commit that answers when told to. */
function waiting() {
  let answer: (ending: CpEditorCommit) => void = () => undefined;
  const signals: AbortSignal[] = [];
  return {
    signals,
    give: (ending: CpEditorCommit) => answer(ending),
    commit: (_draft: CpEditorDraft, signal: AbortSignal) => {
      signals.push(signal);
      return new Promise<CpEditorCommit>((resolve) => {
        answer = resolve;
      });
    },
  };
}

beforeEach(resetTestEngines);
afterEach(async () => {
  await Promise.all(
    opened.splice(0).map(({ editor, committing }) => {
      committing.stop();
      return editor.close();
    })
  );
  vi.clearAllMocks();
});

describe.skipIf(!wasmAvailable)('what keeps a pattern from being landed', () => {
  const examined = async (document: OristudioCpDocumentSnapshot): Promise<CpExamination> =>
    (await openChecked(document)).editor.getState().examined!;

  it('is nothing for one sheet that folds flat, wherever it is', async () => {
    const far = {
      ...CLEAN,
      crease_pattern: {
        ...CLEAN.crease_pattern,
        line_segments: CLEAN.crease_pattern.line_segments.map((line) => ({
          ...line,
          a: { x: line.a.x + 83550, y: line.a.y + 19050 },
          b: { x: line.b.x + 83550, y: line.b.y + 19050 },
        })),
      },
    };
    expect(cpCommitBlock(await examined(CLEAN), GATE)).toBeNull();
    expect(cpCommitBlock(await examined(far), GATE)).toBeNull();
  });

  it('is what the check found', async () => {
    expect(cpCommitBlock(await examined(STRAY), GATE)).toEqual({ by: 'checks' });
  });

  it('is nothing the pattern it goes on from had already', async () => {
    const stray = await examined(STRAY);
    const found = stray.check.result!.diagnostic_entries!;
    expect(cpCommitBlock(stray, { ...GATE, known: () => found })).toBeNull();
    const another = await examined(square(['Red1', -200, -200, 0, 0], ['Red1', 200, 200, 50, 50]));
    expect(cpCommitBlock(another, { ...GATE, known: () => found })).toEqual({ by: 'checks' });
  });

  it("is the opener's condition before that", async () => {
    const block = cpCommitBlock(await examined(NO_SHEET), GATE);
    expect(block).toEqual({ by: 'condition', reason: '0 sheets' });
  });

  it('is not the condition when the sheets could not be read, nor a check that could not run', async () => {
    const { check } = await examined(NO_SHEET);
    expect(cpCommitBlock({ check, drawing: null }, GATE)).toEqual({ by: 'checks' });
    expect(cpCommitBlock({ check: { ...check, result: null }, drawing: null }, GATE)).toBeNull();
  });

  it('is the condition alone where the findings are left out', async () => {
    expect(cpCommitBlock(await examined(STRAY), UNCHECKED)).toBeNull();
    const block = cpCommitBlock(await examined(NO_SHEET), UNCHECKED);
    expect(block).toEqual({ by: 'condition', reason: '0 sheets' });
  });
});

describe.skipIf(!wasmAvailable)('a press', () => {
  it('lands the pattern, which stands still meanwhile, and says so', async () => {
    const late = waiting();
    const { editor, committing, commit, land } = await openChecked(CLEAN, late.commit);
    const pressing = committing.press();
    await vi.waitFor(() => expect(commit).toHaveBeenCalledOnce());
    expect(committing.getState()).toEqual({ busy: true, instead: false, note: null });
    expect(commit.mock.calls[0]![0].document).toBe(editor.getState().document!.document);
    expect(await editor.setGridSize(16)).toBe(false);
    void committing.press();

    late.give({ status: 'unchanged' });
    expect(await pressing).toBe(false);
    expect(land.mock.calls).toEqual([['unchanged']]);
    expect(commit).toHaveBeenCalledOnce();
    expect(committing.getState().busy).toBe(false);
    expect(await editor.setGridSize(16)).toBe(true);
  });

  it('while the check is on its way waits for it, then lands the pattern', async () => {
    const { committing, commit, editor, land } = await open(CLEAN);
    expect(examinedNow(editor.getState())).toBe(false);
    await committing.press();
    expect(commit).toHaveBeenCalledOnce();
    expect(land).toHaveBeenCalledWith('committed');
  });

  it('while the check is on its way is refused by what it finds', async () => {
    const { committing, commit, editor } = await open(STRAY);
    expect(examinedNow(editor.getState())).toBe(false);
    expect(await committing.press()).toBe(true);
    expect(commit).not.toHaveBeenCalled();
    expect(committing.getState()).toMatchObject({ busy: false, note: null });
  });

  it('goes by the pattern once the changes asked for before it are in', async () => {
    const { committing, commit, editor } = await openChecked(CLEAN);
    void editor.putPattern(STRAY, 'Import');
    expect(await committing.press()).toBe(true);
    expect(commit).not.toHaveBeenCalled();

    // One that mends it, whatever the last answer was.
    await settled(editor, examinedNow);
    void editor.putPattern(CLEAN, 'Import');
    expect(await committing.press()).toBe(false);
    expect(commit).toHaveBeenCalledOnce();
  });

  it('is refused by an answer that is in, with nothing asked of the engine', async () => {
    const { committing, commit, editor } = await openChecked(STRAY);
    const asked = engines[0]!.calls.length;
    expect(await committing.press()).toBe(true);
    expect(engines[0]!.calls).toHaveLength(asked);
    expect(committing.getState().busy).toBe(false);

    await editor.putPattern(NO_SHEET, 'Import');
    await settled(editor, examinedNow);
    expect(await committing.press()).toBe(false);
    const { revision } = editor.getState();
    expect(committing.getState().note).toEqual({ revision, title: '0 sheets' });
    expect(commit).not.toHaveBeenCalled();
  });

  it('reads sheets again that could not be read, and says so when they still cannot', async () => {
    starting.instead.set('sheetIndex', () => Promise.reject(new Error('no sheets')));
    const { committing, commit, editor, land } = await openChecked(CLEAN);
    expect(editor.getState().examined!.drawing).toBeNull();
    await committing.press();
    expect(commit).not.toHaveBeenCalled();
    expect(committing.getState().note!.title).toMatch(/couldn’t be read/);

    engines[0]!.instead.clear();
    await committing.press();
    expect(land).toHaveBeenCalledWith('committed');
  });

  it('says what the opener refused or failed with, and can be tried again', async () => {
    const answers: CpEditorCommit[] = [
      { status: 'refused', title: 'It doesn’t fold flat', detail: 'Try another.' },
      { status: 'failed', title: 'No picture', detail: 'It took too long.' },
      { status: 'stopped' },
      { status: 'committed' },
    ];
    const { committing, editor, land } = await openChecked(CLEAN, async () => answers.shift()!);
    const { revision } = editor.getState();
    const said = [];
    for (let count = answers.length; count > 0; count -= 1) {
      await committing.press();
      said.push(committing.getState().note);
    }
    expect(said).toEqual([
      { revision, title: 'It doesn’t fold flat', detail: 'Try another.' },
      { revision, title: 'No picture', detail: 'It took too long.' },
      null,
      null,
    ]);
    expect(land.mock.calls).toEqual([['committed']]);
  });

  it('names the opener’s other way to land it, and takes that when asked to', async () => {
    const answers: CpEditorCommit[] = [
      { status: 'refused', title: 'It doesn’t fold', instead: 'Add it unfolded' },
      { status: 'refused', title: 'Not that way either' },
      { status: 'committed' },
    ];
    const { committing, commit, land } = await openChecked(CLEAN, async () => answers.shift()!);
    await committing.press();
    expect(committing.getState().note).toMatchObject({ instead: 'Add it unfolded' });
    await committing.press(true);
    expect(committing.getState().note!.instead).toBeUndefined();
    await committing.press();
    expect(commit.mock.calls.map(([, , instead]) => instead)).toEqual([false, true, false]);
    expect(land.mock.calls).toEqual([['committed']]);
  });

  it('in the request’s other way is refused by that way’s gate alone', async () => {
    const late = waiting();
    const instead = { label: 'Add it unfolded', gate: UNCHECKED };
    const { committing, commit, editor } = await openChecked(STRAY, late.commit, instead);
    expect(await committing.press()).toBe(true);
    expect(commit).not.toHaveBeenCalled();

    const pressing = committing.press(true);
    await vi.waitFor(() => expect(commit).toHaveBeenCalledOnce());
    expect(commit.mock.lastCall![2]).toBe(true);
    expect(committing.getState()).toEqual({ busy: true, instead: true, note: null });
    late.give({ status: 'stopped' });
    expect(await pressing).toBe(false);

    await editor.putPattern(NO_SHEET, 'Import');
    await settled(editor, examinedNow);
    expect(await committing.press(true)).toBe(false);
    expect(committing.getState().note).toMatchObject({ title: '0 sheets' });
    expect(commit).toHaveBeenCalledOnce();
  });

  it('that breaks the opener says so, reports it and lets the pattern go', async () => {
    const { committing, editor } = await openChecked(CLEAN, () => {
      throw new Error('boom');
    });
    await committing.press();
    expect(committing.getState().note!.title).toMatch(/couldn’t be saved/);
    expect(reportError).toHaveBeenCalledOnce();
    expect(await editor.setGridSize(16)).toBe(true);
  });
});

describe.skipIf(!wasmAvailable)('a stop', () => {
  it('ends it at once, drops its answer and lets the pattern go', async () => {
    const late = waiting();
    const { committing, editor, land } = await openChecked(CLEAN, late.commit);
    expect(committing.stop()).toBe(false);
    const pressing = committing.press();
    await vi.waitFor(() => expect(late.signals).toHaveLength(1));
    expect(committing.stop()).toBe(true);
    expect(committing.getState()).toMatchObject({ busy: false, note: null });
    expect(late.signals[0]!.aborted).toBe(true);
    late.give({ status: 'committed' });
    expect(await pressing).toBe(false);
    expect(land).not.toHaveBeenCalled();
    expect(await editor.setGridSize(16)).toBe(true);
  });

  it('as the pattern comes to stand still asks the opener nothing', async () => {
    const { committing, commit, editor } = await openChecked(CLEAN);
    const { hold } = editor;
    vi.spyOn(editor, 'hold').mockImplementation(async () => {
      const held = await hold();
      committing.stop();
      return held;
    });
    expect(await committing.press()).toBe(false);
    expect(commit).not.toHaveBeenCalled();
    expect(await editor.setGridSize(16)).toBe(true);
  });

  it('while the check is on its way lets the pattern go before it is in', async () => {
    const { committing, commit, editor } = await open(CLEAN);
    const holding = vi.spyOn(editor, 'hold');
    const pressing = committing.press();
    await vi.waitFor(() => expect(holding).toHaveBeenCalledOnce());
    expect(await holding.mock.results[0]!.value).not.toBeNull();
    committing.stop();
    expect(await pressing).toBe(false);
    expect(examinedNow(editor.getState())).toBe(false);
    expect(await editor.setGridSize(16)).toBe(true);
    expect(commit).not.toHaveBeenCalled();
  });

  it('before the pattern stood still leaves the next press to land it', async () => {
    const { committing, commit, land } = await open(CLEAN);
    const stopped = committing.press();
    committing.stop();
    const next = committing.press();
    expect(await stopped).toBe(false);
    expect(committing.getState().busy).toBe(true);
    await next;
    expect(commit).toHaveBeenCalledOnce();
    expect(land.mock.calls).toEqual([['committed']]);
  });
});

describe.skipIf(!wasmAvailable)('an engine that dies', () => {
  const quiet = ({ committing, land }: Awaited<ReturnType<typeof open>>) => {
    expect(committing.getState()).toMatchObject({ busy: false, note: null });
    expect(land).not.toHaveBeenCalled();
    const surfaces = vi.mocked(reportError).mock.calls.map(([, about]) => about?.surface);
    expect(surfaces).toEqual(['cp-editor:engine']);
  };

  it('ends a press that waits for the pattern', async () => {
    const all = await openChecked(CLEAN);
    engines[0]!.instead.set('restoreDocument', () => new Promise(() => undefined));
    void all.editor.putPattern(STRAY, 'Import');
    const pressing = all.committing.press();
    await vi.waitFor(() => expect(engines[0]!.calls).toContain('restoreDocument'));
    engines[0]!.crash();
    await pressing;
    quiet(all);
  });

  it('ends a press that waits for the check', async () => {
    const all = await open(CLEAN);
    const holding = vi.spyOn(all.editor, 'hold');
    const pressing = all.committing.press();
    await vi.waitFor(() => expect(holding).toHaveBeenCalledOnce());
    expect(await holding.mock.results[0]!.value).not.toBeNull();
    expect(examinedNow(all.editor.getState())).toBe(false);
    engines[0]!.crash();
    await pressing;
    quiet(all);
  });

  it('ends one whose picture was being made on it', async () => {
    const all = await openChecked(CLEAN, async (draft) => {
      const making = draft.withKernel((client) => client.loadDocument(CLEAN));
      engines[0]!.crash();
      await making;
      return { status: 'committed' };
    });
    await all.committing.press();
    quiet(all);
    expect(await all.committing.press()).toBe(false);
  });

  it('is not called a failure when that is how the opener answers it', async () => {
    const all = await openChecked(CLEAN, async (draft) => {
      const making = draft.withKernel((client) => client.loadDocument(CLEAN));
      engines[0]!.crash();
      return making.then(
        () => ({ status: 'committed' }) as const,
        () => ({ status: 'failed', title: 'Not added', detail: 'It stopped.' }) as const
      );
    });
    await all.committing.press();
    quiet(all);
  });
});
