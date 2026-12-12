import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FoldInsertAsk } from '../../../fold/insert/foldInsertAsk';

/** What the insert under way asks, set by the test; the session's verbs, spied on. */
const harness = vi.hoisted(() => ({
  ask: null as FoldInsertAsk | null,
  confirm: vi.fn(),
  cancel: vi.fn(() => true),
}));
vi.mock('../../../fold/insert/useFoldInsertAsk', () => ({
  useFoldInsertAsk: () => harness.ask,
  confirmFoldInsert: harness.confirm,
  cancelFoldInsert: harness.cancel,
}));

import i18n from '../../../i18n';
import { FOLD_INSERT_FAILED, FOLD_INSERT_REVIEW } from '../../../fold/insert/foldInsertAsk';
import { claimFoldInsertAsker } from '../../../fold/insert/foldInsertAsker';
import { useLayoutStore } from '../../../store/layoutStore';
import { allByRole, byRole, queryByRole } from '../../../test/roleQueries';
import { FoldInsertModal } from './FoldInsertDialog';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A failed insert, as `foldInsertAsk` words it (D9): what broke, then what Insert anyway deletes. */
const FAILED: FoldInsertAsk = {
  code: FOLD_INSERT_FAILED,
  title: 'Insertion failed',
  text: 'Step 3 no longer folds with this step in place. Insert anyway deletes steps 3–4. Undo brings them back.',
  commit: 'Insert anyway',
};

const REVIEW: FoldInsertAsk = {
  code: FOLD_INSERT_REVIEW,
  title: 'Later steps change',
  text: 'Step 3 folds differently with this step in place.',
  commit: 'Insert anyway',
};

let host: HTMLDivElement;
let root: Root;
let release: () => void = () => undefined;
const initialLayout = useLayoutStore.getInitialState();

beforeEach(async () => {
  await i18n.changeLanguage('en');
  harness.ask = null;
  for (const verb of [harness.confirm, harness.cancel]) verb.mockClear();
  useLayoutStore.setState({ ...initialLayout, activeWorkspace: 'fold' }, true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  release();
  release = () => undefined;
  useLayoutStore.setState(initialLayout, true);
});

/** Render the dialog's mount, the insert under way asking `ask` where `asks` says. */
function render(ask: FoldInsertAsk | null, asks: 'window' | 'dialog' | null = 'dialog') {
  harness.ask = ask;
  release();
  release = asks ? claimFoldInsertAsker(asks) : () => undefined;
  act(() => root.render(<FoldInsertModal />));
}

const dialog = () => queryByRole(document, 'dialog', /./);
const click = (element: Element) =>
  act(() => element.dispatchEvent(new MouseEvent('click', { bubbles: true })));

describe('the insert’s own dialog', () => {
  it('shows only over Fold, while an insert that asks in it asks something', () => {
    // Nothing asked, or asked in the verb's own window: no dialog.
    render(null);
    expect(dialog()).toBeNull();
    render(FAILED, 'window');
    expect(dialog()).toBeNull();
    // An insert run some other way asks in the window too.
    render(FAILED, null);
    expect(dialog()).toBeNull();

    render(FAILED);
    expect(dialog()?.getAttribute('aria-label')).toBe('Insertion failed');
    act(() => useLayoutStore.setState({ activeWorkspace: 'edit' }));
    expect(dialog()).toBeNull();
  });

  it('says a failed insert under its title, over Cancel and Insert anyway, and no other button (D9)', () => {
    render(FAILED);
    const shown = dialog()!;
    const said = shown.querySelector(`[data-fold-insert-ask="${FOLD_INSERT_FAILED}"]`)!;
    expect(said.textContent).toBe(FAILED.text);
    // Insert anyway is the primary verb, in the commit's place; the words offer none of their own.
    expect(allByRole(shown, 'button').map((button) => button.textContent?.trim())).toEqual([
      '',
      'Cancel',
      'Insert anyway',
    ]);
    expect(byRole(shown, 'button', 'Close Insertion failed').textContent?.trim()).toBe('');
    click(byRole(shown, 'button', 'Insert anyway'));
    expect(harness.confirm).toHaveBeenCalledOnce();
    click(byRole(shown, 'button', 'Cancel'));
    expect(harness.cancel).toHaveBeenCalledOnce();
  });

  it('says its words as its own body, a paragraph no notice frames (D9)', () => {
    for (const ask of [FAILED, REVIEW]) {
      render(ask);
      const shown = dialog()!;
      const said = shown.querySelector(`[data-fold-insert-ask="${ask.code}"]`)!;
      expect([said.tagName, said.textContent]).toEqual(['P', ask.text]);
      // No notice: no live region of its own inside the dialog, and nothing toned.
      expect(said.closest('[role="status"], [role="alert"], [data-tone]')).toBeNull();
      expect([...allByRole(shown, 'status'), ...allByRole(shown, 'alert')]).toEqual([]);
    }
  });

  it('is described by its words: assistive tech reads them with its title as it opens', () => {
    for (const ask of [FAILED, REVIEW]) {
      render(ask);
      const shown = dialog()!;
      // The accessible description: the text of every element `aria-describedby` names.
      const ids = shown.getAttribute('aria-describedby')?.split(/\s+/).filter(Boolean) ?? [];
      expect(ids).not.toEqual([]);
      expect(ids.map((id) => document.getElementById(id)?.textContent).join(' ')).toBe(ask.text);
    }
  });

  it('says a review under its own title, its commit Insert anyway', () => {
    render(REVIEW);
    const shown = dialog()!;
    expect(shown.getAttribute('aria-label')).toBe('Later steps change');
    expect(shown.textContent).toContain('Step 3 folds differently with this step in place.');
    expect(allByRole(shown, 'button').map((button) => button.textContent?.trim())).toEqual([
      '',
      'Cancel',
      'Insert anyway',
    ]);
    click(byRole(shown, 'button', 'Insert anyway'));
    expect(harness.confirm).toHaveBeenCalledOnce();
  });

  it('cancels on Escape and the close button, and not on a press on the backdrop', () => {
    render(FAILED);
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(harness.cancel).toHaveBeenCalledOnce();
    click(byRole(dialog()!, 'button', 'Close Insertion failed'));
    expect(harness.cancel).toHaveBeenCalledTimes(2);
    act(() => {
      dialog()!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
    expect(harness.cancel).toHaveBeenCalledTimes(2);
  });
});
