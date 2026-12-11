import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FoldInsertAsk } from '../../../fold/insert/foldInsertAsk';

/** What the insert under way asks, set by the test; the session's verbs, spied on. */
const harness = vi.hoisted(() => ({
  ask: null as FoldInsertAsk | null,
  confirm: vi.fn(),
  replace: vi.fn(),
  cancel: vi.fn(() => true),
}));
vi.mock('../../../fold/insert/useFoldInsertAsk', () => ({
  useFoldInsertAsk: () => harness.ask,
  confirmFoldInsert: harness.confirm,
  replaceFoldInsert: harness.replace,
  cancelFoldInsert: harness.cancel,
}));

import i18n from '../../../i18n';
import { FOLD_INSERT_FAILED, FOLD_INSERT_REVIEW } from '../../../fold/insert/foldInsertAsk';
import { claimFoldInsertAsker } from '../../../fold/insert/foldInsertAsker';
import { useLayoutStore } from '../../../store/layoutStore';
import { allByRole, byRole, queryByRole } from '../../../test/roleQueries';
import { FoldInsertModal } from './FoldInsertDialog';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A failed insert, as `foldInsertAsk` words it (D8): Insert anyway beside its words where the refold ran. */
const failed = (refoldRan: boolean): FoldInsertAsk => ({
  code: FOLD_INSERT_FAILED,
  title: 'Insertion failed',
  heading: 'Insertion failed',
  text: refoldRan
    ? 'Step 3 no longer folds after this step. Replace deletes steps 3–4 and makes this step the last one.'
    : 'The later steps can’t be kept with this step in place. Replace deletes steps 3–4 and makes this step the last one.',
  anyway: refoldRan ? 'Insert anyway' : null,
  commit: { answer: 'replace', label: 'Replace' },
});

const REVIEW: FoldInsertAsk = {
  code: FOLD_INSERT_REVIEW,
  title: '',
  heading: 'Later steps change',
  text: 'Step 3 folds differently after this step.',
  anyway: null,
  commit: { answer: 'confirm', label: 'Insert anyway' },
};

let host: HTMLDivElement;
let root: Root;
let release: () => void = () => undefined;
const initialLayout = useLayoutStore.getInitialState();

beforeEach(async () => {
  await i18n.changeLanguage('en');
  harness.ask = null;
  for (const verb of [harness.confirm, harness.replace, harness.cancel]) verb.mockClear();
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
    render(failed(true), 'window');
    expect(dialog()).toBeNull();
    // An insert run some other way asks in the window too.
    render(failed(true), null);
    expect(dialog()).toBeNull();

    render(failed(true));
    expect(dialog()?.getAttribute('aria-label')).toBe('Insertion failed');
    act(() => useLayoutStore.setState({ activeWorkspace: 'edit' }));
    expect(dialog()).toBeNull();
  });

  it('says a failed insert under its title, over Cancel and Replace, with Insert anyway beside its words where the refold ran (D8)', () => {
    render(failed(true));
    const shown = dialog()!;
    const notice = shown.querySelector(`[data-fold-insert-ask="${FOLD_INSERT_FAILED}"]`)!;
    expect(notice.textContent).toContain(
      'Step 3 no longer folds after this step. Replace deletes steps 3–4 and makes this step the last one.'
    );
    // Replace is the primary verb, in the commit's place; Insert anyway stays beside the words.
    expect(shown.querySelector('[data-fold-insert-commit="replace"]')?.textContent?.trim()).toBe(
      'Replace'
    );
    click(byRole(shown, 'button', 'Replace'));
    expect(harness.replace).toHaveBeenCalledOnce();
    click(byRole(notice, 'button', 'Insert anyway'));
    expect(harness.confirm).toHaveBeenCalledOnce();
    click(byRole(shown, 'button', 'Cancel'));
    expect(harness.cancel).toHaveBeenCalledOnce();
  });

  it('offers no Insert anyway where the refold could not keep the step in place', () => {
    render(failed(false));
    const shown = dialog()!;
    expect(shown.textContent).toContain('The later steps can’t be kept with this step in place.');
    expect(allByRole(shown, 'button').map((button) => button.textContent?.trim())).not.toContain(
      'Insert anyway'
    );
    click(byRole(shown, 'button', 'Replace'));
    expect(harness.replace).toHaveBeenCalledOnce();
    expect(harness.confirm).not.toHaveBeenCalled();
  });

  it('says a review under its own title, its commit Insert anyway', () => {
    render(REVIEW);
    const shown = dialog()!;
    expect(shown.getAttribute('aria-label')).toBe('Later steps change');
    expect(shown.textContent).toContain('Step 3 folds differently after this step.');
    click(byRole(shown, 'button', 'Insert anyway'));
    expect(harness.confirm).toHaveBeenCalledOnce();
    expect(harness.replace).not.toHaveBeenCalled();
  });

  it('cancels on Escape and the close button, and not on a press on the backdrop', () => {
    render(failed(true));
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
