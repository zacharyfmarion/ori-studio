import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { allByRole, byRole } from '../../test/roleQueries';
import { NumberField } from './NumberField';
import {
  PreviewDialog,
  PreviewDialogFrame,
  PreviewDialogPage,
  type PreviewDialogTab,
} from './PreviewDialog';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
});

function render(props: Partial<ComponentProps<typeof PreviewDialog>> = {}) {
  const onClose = vi.fn();
  act(() =>
    root.render(
      <PreviewDialog
        title="Export"
        icon={null}
        onClose={onClose}
        onSubmit={() => undefined}
        busy={false}
        returnFocus={null}
        preview={<p>The picture</p>}
        options={<button type="button">An option</button>}
        footer={<button type="submit">Export</button>}
        {...props}
      />
    )
  );
  return { onClose };
}

const dialog = () => byRole(document, 'dialog', 'Export');
const pressBeside = () =>
  act(() => dialog().dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));

function press(target: EventTarget, key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

describe('PreviewDialog', () => {
  it('closes on a press beside it, but not while that would end what is being made', () => {
    const { onClose } = render();
    pressBeside();
    expect(onClose).toHaveBeenCalledOnce();

    const kept = render({ working: true });
    pressBeside();
    expect(kept.onClose).not.toHaveBeenCalled();
    press(window, 'Escape');
    expect(kept.onClose).toHaveBeenCalledOnce();
    act(() => byRole(dialog(), 'button', 'Close Export').click());
    expect(kept.onClose).toHaveBeenCalledTimes(2);
  });

  it('cannot be closed while a save is in flight', () => {
    const { onClose } = render({ busy: true, working: true });
    pressBeside();
    press(window, 'Escape');
    act(() => byRole(dialog(), 'button', 'Close Export').click());
    expect(onClose).not.toHaveBeenCalled();
  });

  it('hears its own keys wherever focus is, and before the control they were aimed at', () => {
    const heard: string[] = [];
    render({ onKeyDown: ({ key }) => heard.push(`dialog ${key}`) });
    const option = byRole(dialog(), 'button', 'An option');
    option.addEventListener('keydown', ({ key }) => heard.push(`option ${key}`));
    press(option, ' ');
    press(document.body, 'ArrowRight');
    expect(heard).toEqual(['dialog  ', 'option  ', 'dialog ArrowRight']);
  });

  it('submits with a number that lies between two steps of its field', () => {
    const onSubmit = vi.fn();
    const field = { label: 'Speed', value: 1.33, min: 0.25, max: 4, step: 0.05 };
    render({ onSubmit, options: <NumberField {...field} onCommit={() => undefined} /> });
    act(() => byRole(dialog(), 'button', 'Export').click());
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('leaves the keys to a dialog opened over it', () => {
    const onKeyDown = vi.fn();
    render({ onKeyDown });
    const over = document.createElement('div');
    over.setAttribute('role', 'dialog');
    over.setAttribute('aria-modal', 'true');
    document.body.append(over);
    press(over, ' ');
    expect(onKeyDown).not.toHaveBeenCalled();
    over.remove();
    press(document.body, ' ');
    expect(onKeyDown).toHaveBeenCalledOnce();
  });
});

describe('a dialog with tabs', () => {
  type Page = Partial<ComponentProps<typeof PreviewDialogPage>>;
  const verbs = {
    film: { onClose: vi.fn(), onSubmit: vi.fn(), onKeyDown: vi.fn() },
    files: { onClose: vi.fn(), onSubmit: vi.fn(), onKeyDown: vi.fn() },
  };
  const onValueChange = vi.fn();
  const onHeldChange = vi.fn();

  beforeEach(() => {
    for (const page of Object.values(verbs))
      Object.values(page).forEach((verb) => verb.mockClear());
    onValueChange.mockClear();
    onHeldChange.mockClear();
  });

  const LIST = [
    { value: 'film', label: 'Film', icon: null },
    { value: 'files', label: 'Files', icon: null },
  ];

  /** Both pages, `value`'s the one on show, and a tab for each of `list`. */
  function renderTabs(
    value: 'film' | 'files',
    film: Page = {},
    list: readonly PreviewDialogTab[] = LIST
  ): void {
    const page = (name: 'film' | 'files', props: Page = {}) => (
      <PreviewDialogPage
        active={value === name}
        busy={false}
        preview={<p>The picture</p>}
        options={<input aria-label={`Name of the ${name}`} defaultValue="Crane" />}
        footer={<button type="submit">Export {name}</button>}
        {...verbs[name]}
        {...props}
      />
    );
    act(() =>
      root.render(
        <PreviewDialogFrame
          title="Export"
          icon={null}
          returnFocus={null}
          tabs={{
            label: 'Export as',
            value,
            onValueChange,
            onHeldChange,
            list,
          }}
        >
          {page('film', film)}
          {list.length > 1 && page('files')}
        </PreviewDialogFrame>
      )
    );
  }

  const surface = () => dialog().querySelector<HTMLElement>('[role="document"]')!;
  const tab = (name: string) => byRole(dialog(), 'tab', name) as HTMLButtonElement;
  const choose = (name: string) =>
    act(() => {
      tab(name).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    });

  it('names the tabs, and the page by its own', () => {
    renderTabs('film');
    expect(allByRole(byRole(dialog(), 'tablist', 'Export as'), 'tab')).toHaveLength(2);
    expect(tab('Film').getAttribute('aria-selected')).toBe('true');
    const shown = byRole(dialog(), 'tabpanel', 'Film');
    expect(tab('Film').getAttribute('aria-controls')).toBe(shown.id);
    expect(shown.hidden).toBe(false);
    // The other's page is only out of sight, so its tab points at nothing.
    expect(tab('Files').hasAttribute('aria-controls')).toBe(false);
    choose('Files');
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith('files');
  });

  it('points a tab out with its badge, which is no part of what its page is called', () => {
    renderTabs('files', {}, [LIST[0]!, { ...LIST[1]!, badge: 'New' }]);
    expect(tab('Files New').getAttribute('aria-controls')).toBe(
      byRole(dialog(), 'tabpanel', 'Files').id
    );
  });

  it('shows no tab where there is only one: the title, and its page', () => {
    renderTabs('film', { working: true }, LIST.slice(0, 1));
    expect(dialog().querySelector('[role="tablist"], [role="tab"], [role="tabpanel"]')).toBeNull();
    expect(dialog().querySelector('header')?.textContent).toBe('Export');
    expect(dialog().textContent).toContain('The picture');
    expect(onHeldChange).toHaveBeenLastCalledWith(true);
  });

  it('keeps what was typed on a page that is left', () => {
    renderTabs('film');
    const name = () => dialog().querySelector<HTMLInputElement>('[aria-label="Name of the film"]')!;
    name().value = 'Swan';
    renderTabs('files');
    expect(name().closest('[role="tabpanel"]')?.hasAttribute('hidden')).toBe(true);
    renderTabs('film');
    expect(name().value).toBe('Swan');
    expect(name().closest('[role="tabpanel"]')?.hasAttribute('hidden')).toBe(false);
  });

  it('sends its keys, its Enter and its closing to the page on show', () => {
    renderTabs('film');
    renderTabs('files');
    press(document.body, 'ArrowRight');
    press(surface(), 'Enter');
    press(window, 'Escape');
    pressBeside();
    act(() => byRole(dialog(), 'button', 'Close Export').click());
    expect(verbs.files.onKeyDown).toHaveBeenCalled();
    expect(verbs.files.onSubmit).toHaveBeenCalledOnce();
    expect(verbs.files.onClose).toHaveBeenCalledTimes(3);
    for (const verb of Object.values(verbs.film)) expect(verb).not.toHaveBeenCalled();
  });

  it('stays on a page that is making something', () => {
    renderTabs('film');
    expect(onHeldChange).toHaveBeenLastCalledWith(false);
    for (const work of [{ working: true }, { busy: true }]) {
      renderTabs('film', work);
      expect(onHeldChange).toHaveBeenLastCalledWith(true);
      expect(tab('Film').disabled).toBe(false);
      expect(tab('Files').disabled).toBe(true);
      choose('Files');
      expect(onValueChange).not.toHaveBeenCalled();
      pressBeside();
      expect(verbs.film.onClose).not.toHaveBeenCalled();
    }
    renderTabs('film');
    expect(onHeldChange).toHaveBeenLastCalledWith(false);
    expect(tab('Files').disabled).toBe(false);
  });

  it('takes the focus back from a page that goes out of sight', () => {
    renderTabs('film');
    act(() => dialog().querySelector<HTMLElement>('[aria-label="Name of the film"]')!.focus());
    // As the menu bar turns the window: no press on a tab.
    renderTabs('files');
    expect(document.activeElement).toBe(surface());
    act(() => tab('Files').focus());
    renderTabs('film');
    expect(document.activeElement).toBe(tab('Files'));
  });
});
