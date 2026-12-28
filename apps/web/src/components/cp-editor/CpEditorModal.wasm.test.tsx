import { act } from 'react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CpEditorCommit, CpEditorRequest } from '../../cp-editor/cpEditorGateway';
import { wasmAvailable } from '../../cp-editor/inProcessCpKernel.testSupport';
import { engines, square, starting } from '../../cp-editor/privateCpEditor.testSupport';
import { FOLDS_FLAT_POLICY } from '../../cp-workspace/diagnostics/checkGate';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { accessibleName, allByRole, byRole, queryByRole } from '../../test/roleQueries';
import { MODAL_FULL_SCREEN_QUERY } from '../ui/ModalFrame';
import { CpEditorMount } from './CpEditorMount';
import {
  button,
  editor,
  EditorOnScreen,
  editorWindow,
  key,
  open,
  press,
  setUpWindow,
  show,
  tearDownWindow,
  until,
} from './cpEditorWindow.testSupport';

vi.mock('../../engines/cpTaskSession', async () => {
  const { testTaskSession } = await import('../../cp-editor/privateCpEditor.testSupport');
  return { createCpTaskSession: testTaskSession };
});
vi.mock('../../monitoring', () => ({ reportError: vi.fn() }));
vi.mock('../../cp-workspace/renderer/reglRenderer', async () => ({
  createReglRenderer: (await import('./cpEditorWindow.testSupport')).testRenderer,
}));
vi.mock('../../cp-workspace/renderer/webglSupport', async (original) => ({
  ...(await original<typeof import('../../cp-workspace/renderer/webglSupport')>()),
  cpWebglSupport: () => ({ supported: true }),
}));

/** Its one crease folds flat. */
const DIAGONAL = square(['Red1', -200, -200, 200, 200]);
/** A crease that ends inside the paper, which no flat fold has. */
const STRAY = square(['Red1', -200, -200, 0, 0]);
/** Three mountains and a valley that meet in the middle. */
const CROSS = square(
  ['Red1', -200, -200, 0, 0],
  ['Red1', 200, -200, 0, 0],
  ['Red1', 200, 200, 0, 0],
  ['Blue2', -200, 200, 0, 0]
);
const TWO_SHEETS = 'A step shows one sheet of paper: delete the others';

async function openOn(document: OristudioCpDocumentSnapshot, given: Partial<CpEditorRequest> = {}) {
  show(
    <>
      <CpEditorMount />
      <EditorOnScreen />
    </>
  );
  const opened = open({ start: { kind: 'previous', document }, ...given });
  await checked();
  return opened;
}
const checked = () =>
  until(() => {
    const { examined, revision } = editor!.getState();
    expect(examined?.check.revision).toBe(revision);
  });
const put = (document: OristudioCpDocumentSnapshot) =>
  act(async () => void (await editor!.putPattern(document, 'Import')));

const add = () => button('Add step');
const held = (on = add()) => on.getAttribute('aria-disabled') === 'true';
const busy = (on = add()) => on.getAttribute('aria-busy') === 'true';
/** What a screen reader says of the button after its name. */
const description = (on = add()) => {
  const id = on.getAttribute('aria-describedby');
  return id && document.getElementById(id)?.textContent;
};
const headline = () => button(/Foldability Error/);
const listIsOpen = () => headline().getAttribute('aria-expanded') === 'true';
const said = () => allByRole(document, 'alert').map((note) => note.textContent);

/** A commit that answers when told to. */
function waiting() {
  let answer: (ending: CpEditorCommit) => void = () => undefined;
  const commit = vi.fn<CpEditorRequest['commit']>(
    () =>
      new Promise<CpEditorCommit>((resolve) => {
        answer = resolve;
      })
  );
  return { commit, give: (ending: CpEditorCommit) => act(async () => answer(ending)) };
}

beforeEach(setUpWindow);
afterEach(() => {
  tearDownWindow();
  // The next window opens with the tool in hand.
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
});

describe.skipIf(!wasmAvailable)('the commit button', () => {
  it('lands a pattern with nothing wrong with it, and closes the window', async () => {
    const opened = await openOn(DIAGONAL);
    expect(held()).toBe(false);
    expect(description()).toBeNull();
    await press('Add step');
    await until(() => expect(opened.outcome).toBe('committed'));
    expect(editorWindow()).toBeNull();
  });

  it('is held by the findings, which name it, and still takes the press: it opens their list', async () => {
    const opened = await openOn(STRAY);
    expect(held()).toBe(true);
    expect((add() as HTMLButtonElement).disabled).toBe(false);
    expect(description()).toContain('1 Foldability Error');
    act(() => add().focus());
    await until(() =>
      expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(
        'Fix the foldability errors to add this step'
      )
    );
    expect(listIsOpen()).toBe(false);
    await press('Add step');
    expect(listIsOpen()).toBe(true);
    expect(opened.outcome).toBeNull();
  });

  it("is held by the opener's condition, and says it", async () => {
    await openOn(STRAY, {
      gate: { checks: FOLDS_FLAT_POLICY, blockedReason: 'Fix', condition: () => TWO_SHEETS },
    });
    expect(held()).toBe(true);
    expect(description()).toBe(TWO_SHEETS);
    expect(said()).toEqual([]);
    await press('Add step');
    expect(said()).toEqual([TWO_SHEETS]);
    expect(listIsOpen()).toBe(false);
  });

  it('keeps its last verdict until the next one is in', async () => {
    await openOn(CROSS);
    // Two mountains and two valleys do not fold flat.
    await act(async () => void (await editor!.runCommand('CreaseMakeValley', { line_ids: [5] })));
    await checked();
    await act(async () => void (await editor!.undo()));
    const { examined, revision } = editor!.getState();
    expect(examined!.check.revision).not.toBe(revision);
    expect(held()).toBe(true);
    await checked();
    expect(held()).toBe(false);
    expect(queryByRole(document, 'button', /Foldability/)).toBeNull();
  });

  it('is not held by a check that could not run, which is said', async () => {
    starting.instead.set('executeCommand', () =>
      Promise.reject({ code: 'refused', message: 'refused' })
    );
    const opened = await openOn(STRAY);
    expect(byRole(document, 'status', 'The foldability check couldn’t run')).toBeTruthy();
    expect(held()).toBe(false);
    await press('Add step');
    await until(() => expect(opened.outcome).toBe('committed'));
  });

  it('is held while there is no pattern, and while the engine has stopped', async () => {
    show(<CpEditorMount />);
    open();
    await until(() => expect(engines).toHaveLength(1));
    await until(() => expect(description()).toMatch(/Import a pattern/));
    expect(held()).toBe(true);
    await press('Cancel');

    await openOn(DIAGONAL);
    expect(held()).toBe(false);
    act(() => engines[1]!.crash());
    await until(() => expect(description()).toBe('The editor has stopped working'));
    expect(held()).toBe(true);
    await press('Keep editing');
    await until(() => expect(held()).toBe(false));
  });
});

describe.skipIf(!wasmAvailable)('the button for the opener’s other way', () => {
  const OTHER = 'Add as crease pattern';
  const other = () => button(OTHER);

  it('lands a pattern the findings hold the commit button for', async () => {
    const commit = vi.fn<CpEditorRequest['commit']>(async () => ({ status: 'committed' }));
    const opened = await openOn(STRAY, { commit, instead: { label: OTHER, gate: {} } });
    expect([held(), held(other())]).toEqual([true, false]);
    expect(description(other())).toBeNull();
    await press(OTHER);
    await until(() => expect(opened.outcome).toBe('committed'));
    expect(commit).toHaveBeenCalledExactlyOnceWith(expect.anything(), expect.anything(), true);
  });

  it('shows what it does, and keeps the focus, while the commit button waits', async () => {
    const late = waiting();
    await openOn(DIAGONAL, { commit: late.commit, instead: { label: OTHER, gate: {} } });
    act(() => other().focus());
    await press(OTHER);
    await until(() => expect(late.commit).toHaveBeenCalledOnce());
    expect([busy(), busy(other())]).toEqual([false, true]);
    expect([held(), held(other())]).toEqual([true, true]);
    expect(document.activeElement).toBe(other());
    await late.give({ status: 'refused', title: 'Couldn’t add this step' });
    expect([held(), held(other())]).toEqual([false, false]);
    expect(document.activeElement).toBe(other());

    await press('Add step');
    await until(() => expect(late.commit).toHaveBeenCalledTimes(2));
    expect([busy(), busy(other())]).toEqual([true, false]);
  });

  it('is held by a condition of its own, and by there being no pattern', async () => {
    const instead = { label: OTHER, gate: { condition: () => TWO_SHEETS } };
    await openOn(STRAY, { instead });
    expect(held(other())).toBe(true);
    expect(description(other())).toBe(TWO_SHEETS);
    await press(OTHER);
    expect(said()).toEqual([TWO_SHEETS]);
    expect(listIsOpen()).toBe(false);
    await press('Cancel');

    show(<CpEditorMount />);
    open({ instead });
    await until(() => expect(description(other())).toMatch(/Import a pattern/));
    expect(held(other())).toBe(true);
  });
});

describe.skipIf(!wasmAvailable)('a commit under way', () => {
  it('shows on the button, which keeps the focus', async () => {
    const late = waiting();
    const opened = await openOn(DIAGONAL, { commit: late.commit });
    act(() => add().focus());
    await press('Add step');
    await until(() => expect(late.commit).toHaveBeenCalledOnce());
    expect(busy()).toBe(true);
    expect(held()).toBe(true);
    expect(add().querySelector('[data-spinner]')).not.toBeNull();
    expect(document.activeElement).toBe(add());
    await late.give({ status: 'unchanged' });
    expect(opened.outcome).toBe('unchanged');
  });

  it.each([
    ['Cancel', () => press('Cancel')],
    ['the close button', () => press('Close Draw pattern')],
    ['Escape', () => key('Escape')],
  ])('is stopped by %s first, which closes the window the second time', async (_name, leave) => {
    const late = waiting();
    const opened = await openOn(DIAGONAL, { commit: late.commit });
    await press('Add step');
    await until(() => expect(late.commit).toHaveBeenCalledOnce());
    await leave();
    expect(busy()).toBe(false);
    await late.give({ status: 'committed' });
    expect(editorWindow()).not.toBeNull();
    expect(opened.outcome).toBeNull();
    await leave();
    expect(opened.outcome).toBe('cancelled');
  });

  it('that lands nothing says why, until the pattern is another', async () => {
    const opened = await openOn(DIAGONAL, {
      commit: async () => ({
        status: 'refused',
        title: 'This pattern doesn’t fold flat.',
        detail: 'Its layers cross.',
      }),
    });
    act(() => add().focus());
    await press('Add step');
    await until(() =>
      expect(said()).toEqual(['This pattern doesn’t fold flat. Its layers cross.'])
    );
    expect(held()).toBe(false);
    expect(document.activeElement).toBe(add());
    expect(opened.outcome).toBeNull();
    await put(square(['Blue2', -200, -200, 200, 200]));
    expect(said()).toEqual([]);
  });

  it('that lands nothing offers the opener’s other way, on the button that keeps the focus', async () => {
    const late = waiting();
    const opened = await openOn(DIAGONAL, { commit: late.commit });
    await press('Add step');
    await until(() => expect(late.commit).toHaveBeenCalledOnce());
    const title = 'This pattern doesn’t fold';
    await late.give({ status: 'refused', title, instead: 'Add as crease pattern' });
    act(() => button('Add as crease pattern').focus());
    await press('Add as crease pattern');
    await until(() => expect(late.commit).toHaveBeenCalledTimes(2));
    expect(late.commit.mock.lastCall![2]).toBe(true);
    expect(said()).toEqual([]);
    expect(busy()).toBe(true);
    expect(document.activeElement).toBe(add());
    await late.give({ status: 'refused', title: 'Couldn’t add this step' });
    expect(said()).toEqual(['Couldn’t add this step']);
    expect(queryByRole(document, 'button', 'Add as crease pattern')).toBeNull();
    await press('Add step');
    await until(() => expect(late.commit).toHaveBeenCalledTimes(3));
    expect(late.commit.mock.lastCall![2]).toBe(false);
    await late.give({ status: 'committed' });
    expect(opened.outcome).toBe('committed');
  });

  it('ends with the window', async () => {
    const signals: AbortSignal[] = [];
    await openOn(DIAGONAL, {
      commit: (_draft, signal) => {
        signals.push(signal);
        return new Promise(() => undefined);
      },
    });
    await press('Add step');
    await until(() => expect(signals).toHaveLength(1));
    show(null);
    expect(signals[0]!.aborted).toBe(true);
  });
});

describe.skipIf(!wasmAvailable)('a command that cannot be run', () => {
  const lengthen = () =>
    act(async () => void (await editor!.runCommand('LengthenCrease', { points: [] })));

  it('is said each time, by its code, and no other failure is', async () => {
    const error = vi.spyOn(toast, 'error').mockReturnValue(1);
    await openOn(DIAGONAL);
    engines[0]!.instead.set('executeCommand', () =>
      Promise.reject({ code: 'pinned_vertex', message: 'refused: pinned_vertex' })
    );
    await lengthen();
    await lengthen();
    expect(error).toHaveBeenCalledTimes(2);
    expect(error.mock.calls[0]).toEqual([
      'Ori Studio error',
      expect.objectContaining({ description: expect.stringMatching(/^That crease starts at a/) }),
    ]);

    // A file that cannot be opened is said in the note, and an engine that stops over the pattern.
    const damaged = { crease_pattern: { ...DIAGONAL.crease_pattern, line_segments: 'none' } };
    await put({ ...DIAGONAL, ...damaged } as never);
    expect(editor!.getState().error).not.toBeNull();
    engines[0]!.instead.set('executeCommand', () => new Promise(() => undefined));
    const dying = lengthen();
    act(() => engines[0]!.crash());
    await dying;
    await lengthen();
    expect(editor!.getState().engine).toBe('lost');
    expect(error).toHaveBeenCalledTimes(2);
  });

  it('is said while the pattern is being added', async () => {
    const error = vi.spyOn(toast, 'error').mockReturnValue(1);
    await openOn(DIAGONAL, { commit: waiting().commit });
    await press('Add step');
    await until(() => expect(busy()).toBe(true));
    await lengthen();
    expect(error).toHaveBeenCalledExactlyOnceWith(
      'Ori Studio error',
      expect.objectContaining({ description: expect.stringMatching(/while it is being saved/) })
    );
  });

  it('is said no longer than the window is open', async () => {
    vi.spyOn(toast, 'error').mockReturnValue('refused');
    const dismiss = vi.spyOn(toast, 'dismiss');
    const { commit, give } = waiting();
    const opened = await openOn(DIAGONAL, { commit });
    await press('Add step');
    await until(() => expect(commit).toHaveBeenCalled());
    await lengthen();
    expect(dismiss).not.toHaveBeenCalled();
    await give({ status: 'committed' });
    await until(() => expect(opened.outcome).toBe('committed'));
    expect(dismiss).toHaveBeenCalledExactlyOnceWith('refused');
  });
});

describe.skipIf(!wasmAvailable)('a small window with a mouse', () => {
  const names = () => allByRole(document, 'button').map(accessibleName);

  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === MODAL_FULL_SCREEN_QUERY,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  });

  it('has the import in its bar from the start, beside the view tools', async () => {
    show(<CpEditorMount />);
    open();
    await until(() => expect(button('Start with a blank square')).toBeTruthy());
    expect(names()).toContain('Import CP…');
    expect(names()).toContain('Snapping');
  });

  it('gives two ways to land the pattern the whole foot, and cancels from its bar', async () => {
    const instead = { label: 'Add as crease pattern', gate: {} };
    const opened = await openOn(DIAGONAL, { instead });
    expect(names()).toEqual(expect.arrayContaining(['Add as crease pattern', 'Add step']));
    expect(names()).not.toContain('Cancel');
    await press('Close Draw pattern');
    await until(() => expect(opened.outcome).toBe('cancelled'));
  });

  it('keeps Cancel beside the one way there is', async () => {
    await openOn(DIAGONAL);
    expect(names()).toContain('Cancel');
  });
});

describe.skipIf(!wasmAvailable)('an engine that has stopped', () => {
  it('puts the pattern and its findings out of reach until it is started again', async () => {
    await openOn(STRAY);
    await press('Rabbit Ear');
    const options = () => queryByRole(document, 'region', 'Crease pattern tool options');
    expect(options()).not.toBeNull();
    act(() => headline().focus());
    act(() => engines[0]!.crash());
    await until(() => button('Keep editing'));
    const beyond = headline().closest<HTMLElement>('[inert]')!;
    expect(beyond.querySelector('canvas')).not.toBeNull();
    expect(beyond.contains(button('Keep editing'))).toBe(false);
    expect(document.activeElement).toBe(document.querySelector('[data-cp-editor-stage]'));
    expect(options()).toBeNull();
    await press('Keep editing');
    await until(() => expect(options()).not.toBeNull());
    expect(headline().closest('[inert]')).toBeNull();
  });
});

describe.skipIf(!wasmAvailable)('Escape', () => {
  it('closes the list of findings first, and leaves the focus on what opens it', async () => {
    const opened = await openOn(STRAY);
    await press('Add step');
    await key('Escape');
    expect(listIsOpen()).toBe(false);
    expect(document.activeElement).toBe(headline());
    expect(opened.outcome).toBeNull();
    await key('Escape');
    expect(opened.outcome).toBe('cancelled');
  });

  it('leaves the focus in the window when the findings go', async () => {
    await openOn(STRAY);
    await press('Add step');
    await key('Escape');
    await put(DIAGONAL);
    await checked();
    expect(queryByRole(document, 'button', /Foldability/)).toBeNull();
    expect(document.activeElement).toBe(document.querySelector('[data-cp-editor-stage]'));
  });
});
