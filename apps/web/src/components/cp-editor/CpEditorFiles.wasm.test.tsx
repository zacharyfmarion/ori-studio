import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CpEditorRequest } from '../../cp-editor/cpEditorGateway';
import { wasmAvailable } from '../../cp-editor/inProcessCpKernel.testSupport';
import { square } from '../../cp-editor/privateCpEditor.testSupport';
import { runModalHistory } from '../../keyboard/dialogShortcuts';
import { hasUnsavedWork } from '../../lib/unsavedWork';
import type { PickedFile } from '../../platform/fileService';
import { allByRole, byRole, queryByRole } from '../../test/roleQueries';
import { CommandDialogModal } from '../CommandDialogModal';
import { CpEditorMount } from './CpEditorMount';
import {
  button,
  canvas,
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

vi.mock('../../engines/cpTaskSession', async (original) => ({
  ...(await original<typeof import('../../engines/cpTaskSession')>()),
  createCpTaskSession: (await import('../../cp-editor/privateCpEditor.testSupport'))
    .testTaskSession,
}));
vi.mock('../../monitoring', () => ({ reportError: vi.fn() }));
vi.mock('../../cp-workspace/renderer/reglRenderer', async () => ({
  createReglRenderer: (await import('./cpEditorWindow.testSupport')).testRenderer,
}));
vi.mock('../../cp-workspace/renderer/webglSupport', async (original) => ({
  ...(await original<typeof import('../../cp-workspace/renderer/webglSupport')>()),
  cpWebglSupport: () => ({ supported: true }),
}));
const picker = vi.hoisted(() => ({ files: null as readonly PickedFile[] | null, open: vi.fn() }));
vi.mock('../../platform/fileService', async (original) => ({
  ...(await original<typeof import('../../platform/fileService')>()),
  getFileService: () => ({ openBinaryFiles: picker.open }),
}));

/** A square with one crease, which folds flat. */
const STAR_CP = '1 0 0 1 0\n1 1 0 1 1\n1 1 1 0 1\n1 0 1 0 0\n2 0 0 1 1\n';
function file(name: string, text = STAR_CP): PickedFile {
  const bytes = new TextEncoder().encode(text);
  return { name, type: '', size: bytes.length, read: async () => bytes };
}
const pick = (...files: PickedFile[]) => {
  picker.files = files;
};
const drop = (...files: File[]) =>
  act(async () => {
    const event = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', {
      value: { types: ['Files'], items: [], files },
    });
    editorWindow()!.dispatchEvent(event);
  });

function openOn(given: Partial<CpEditorRequest> = {}) {
  show(
    <>
      <CpEditorMount />
      <EditorOnScreen />
      <CommandDialogModal />
    </>
  );
  return open(given);
}
/** On the pattern of the step before. */
async function openOnPattern() {
  const opened = openOn({
    start: { kind: 'previous', document: square(), byline: 'from step 4' },
  });
  await until(() => expect(canvas()).not.toBeNull());
  return opened;
}
const lines = () => editor!.getState().document?.document.crease_pattern.line_segments.length;
const start = () => document.querySelector('[data-cp-editor-empty]');
const zone = () => button(/^Drop a .cp/);
const question = () => queryByRole(document, 'dialog', 'Discard unsaved changes?');
const said = () => allByRole(document, 'alert').map((note) => note.textContent);

beforeEach(() => {
  setUpWindow();
  picker.files = null;
  picker.open.mockReset().mockImplementation(async () => picker.files);
});
afterEach(tearDownWindow);

describe.skipIf(!wasmAvailable)('the start screen', () => {
  it('has the focus on its drop zone, and goes when a file is in', async () => {
    openOn();
    await until(() => expect(document.activeElement).toBe(zone()));
    pick(file('Star.cp'));
    await press(/^Drop a .cp/);
    expect(picker.open).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ title: 'Import Crease Pattern', multiple: false })
    );
    await until(() => expect(canvas()).not.toBeNull());
    expect(start()).toBeNull();
    expect(lines()).toBe(5);
    expect(document.activeElement).toBe(document.querySelector('[data-cp-editor-stage]'));
  });

  it('goes when a blank square is asked for', async () => {
    openOn();
    await press('Start with a blank square');
    await until(() => expect(canvas()).not.toBeNull());
    expect(start()).toBeNull();
    expect(lines()).toBe(4);
  });

  it('stays, with the focus where it was, when no file is picked', async () => {
    openOn();
    await until(() => expect(document.activeElement).toBe(zone()));
    await press(/^Drop a .cp/);
    expect(start()).not.toBeNull();
    expect(document.activeElement).toBe(zone());
    expect(said()).toEqual([]);
  });
});

describe.skipIf(!wasmAvailable)('Import CP…', () => {
  it('puts a file in the pattern’s place, which undo gives back with its byline', async () => {
    await openOnPattern();
    expect(editorWindow()!.textContent).toContain('from step 4');
    pick(file('Star.cp'));
    act(() => button('Import CP…').focus());
    await press('Import CP…');
    await until(() => expect(lines()).toBe(5));
    expect(document.activeElement).toBe(button('Import CP…'));
    expect(editorWindow()!.textContent).not.toContain('from step 4');

    expect(runModalHistory('undo')).toBe(true);
    await until(() => expect(lines()).toBe(4));
    expect(editorWindow()!.textContent).toContain('from step 4');
    expect(runModalHistory('undo')).toBe(false);

    expect(runModalHistory('redo')).toBe(true);
    await until(() => expect(lines()).toBe(5));
    expect(editorWindow()!.textContent).not.toContain('from step 4');
  });

  it('takes a file dropped anywhere on the window', async () => {
    await openOnPattern();
    await drop(new File([''], 'notes.txt'), new File([STAR_CP], 'Star.cp'));
    await until(() => expect(lines()).toBe(5));
    expect(byRole(document, 'status', /Opened Star.cp, the first/)).toBeTruthy();
  });

  it('says why a file is refused, and leaves the pattern and the focus', async () => {
    await openOnPattern();
    pick(file('Bad.fold', '{'));
    act(() => button('Import CP…').focus());
    await press('Import CP…');
    await until(() =>
      expect(said()).toEqual([
        'Bad.fold couldn’t be opened. It may be damaged, or hold no crease pattern.',
      ])
    );
    expect(lines()).toBe(4);
    expect(document.activeElement).toBe(button('Import CP…'));
  });

  it('holds the commit button until the file is in', async () => {
    const opened = await openOnPattern();
    let give: () => void = () => undefined;
    const bytes = new TextEncoder().encode(STAR_CP);
    const read = () =>
      new Promise<Uint8Array>((resolve) => {
        give = () => resolve(bytes);
      });
    pick({ ...file('Star.cp'), read });
    await press('Import CP…');
    expect(button('Add step').getAttribute('aria-disabled')).toBe('true');
    await press('Add step');
    await act(async () => give());
    await until(() => expect(lines()).toBe(5));
    expect(opened.outcome).toBeNull();
    await until(() => expect(button('Add step').getAttribute('aria-disabled')).toBeNull());
  });

  it('is off while a commit works on the pattern', async () => {
    openOn({
      start: { kind: 'previous', document: square() },
      commit: () => new Promise(() => undefined),
    });
    await until(() => expect(editor!.getState().examined).not.toBeNull());
    await press('Add step');
    await until(() => expect(button('Import CP…').getAttribute('aria-disabled')).toBe('true'));
    await press('Import CP…');
    expect(picker.open).not.toHaveBeenCalled();
  });
});

describe.skipIf(!wasmAvailable)('leaving the window', () => {
  it.each([
    ['Cancel', () => press('Cancel')],
    ['the close button', () => press('Close Draw pattern')],
    ['Escape', () => key('Escape')],
  ])('by %s asks before it loses a change, and nothing else', async (_name, leave) => {
    const opened = await openOnPattern();
    expect(hasUnsavedWork()).toBe(false);
    pick(file('Star.cp'));
    await press('Import CP…');
    await until(() => expect(lines()).toBe(5));
    expect(hasUnsavedWork()).toBe(true);

    act(() => button('Import CP…').focus());
    await leave();
    expect(question()!.textContent).toContain('Your changes will be lost.');
    expect(document.activeElement).toBe(button('Keep editing'));
    await press('Keep editing');
    expect(question()).toBeNull();
    expect(document.activeElement).toBe(button('Import CP…'));
    expect(opened.outcome).toBeNull();
    expect(lines()).toBe(5);

    await leave();
    await press('Discard');
    expect(opened.outcome).toBe('cancelled');
    expect(editorWindow()).toBeNull();
    expect(hasUnsavedWork()).toBe(false);
  });

  it('asks nothing when the change was undone, or the pattern is the first there was', async () => {
    const undone = await openOnPattern();
    pick(file('Star.cp'));
    await press('Import CP…');
    await until(() => expect(lines()).toBe(5));
    runModalHistory('undo');
    await until(() => expect(lines()).toBe(4));
    await press('Cancel');
    expect(undone.outcome).toBe('cancelled');

    const first = openOn();
    await press(/^Drop a .cp/);
    await until(() => expect(canvas()).not.toBeNull());
    await press('Cancel');
    expect(first.outcome).toBe('cancelled');
  });

  it('takes its question with it when the window goes without an answer', async () => {
    await openOnPattern();
    pick(file('Star.cp'));
    await press('Import CP…');
    await until(() => expect(lines()).toBe(5));
    await press('Cancel');
    expect(question()).not.toBeNull();
    // Only the window goes: the dialogs' host stays where it was.
    show(
      <>
        {null}
        <EditorOnScreen />
        <CommandDialogModal />
      </>
    );
    await until(() => expect(question()).toBeNull());
  });
});
