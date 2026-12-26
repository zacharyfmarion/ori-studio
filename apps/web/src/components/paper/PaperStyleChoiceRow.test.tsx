import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_DOCUMENT_PAPER_STYLE,
  type DocumentPaperStyle,
} from '../../lib/paper/documentPaperStyle';
import { builtInPaperPreset } from '../../lib/paper/paperPresets';
import { useSettingsStore } from '../../store/settingsStore';
import { TooltipProvider } from '../ui/Tooltip';
import { PaperStyleChoiceRow } from './PaperStyleChoiceRow';

const analytics = vi.hoisted(() => ({ trackPaperStyleSettingsOpened: vi.fn() }));
vi.mock('../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics')>()),
  ...analytics,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Radix Select scrolls the selected option into view as it opens.
if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {};
}

let host: HTMLDivElement;
let root: Root;
const onChange = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  useSettingsStore.setState({ isSettingsOpen: false, settingsInitialTab: null });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  show();
});

/** The row on the built-in Diagram style; `own`, the document's where that is another. */
function show(own?: DocumentPaperStyle): void {
  act(() =>
    root.render(
      <TooltipProvider>
        <PaperStyleChoiceRow
          value={DEFAULT_DOCUMENT_PAPER_STYLE}
          own={own}
          disabled={false}
          label="Style"
          keptLabel="This diagram’s own"
          surface="diagram"
          onChange={onChange}
        />
      </TooltipProvider>
    )
  );
}

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const trigger = () => host.querySelector<HTMLButtonElement>('button[aria-label="Style"]')!;
const options = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')];

async function open() {
  await act(async () => {
    trigger().dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    );
  });
}

describe('PaperStyleChoiceRow › New style…', () => {
  it('ends the list, a plus where a pick shows its check', async () => {
    await open();
    const last = options().at(-1)!;
    expect(last.textContent?.trim()).toBe('New style…');
    expect(last.getAttribute('aria-selected')).not.toBe('true');
    expect(last.querySelector('svg')).not.toBeNull();
  });

  it('picks nothing, and opens Settings on Paper once the list has closed, counted by where it was picked', async () => {
    const shown = trigger().textContent;
    await open();
    await act(async () => options().at(-1)!.click());
    expect(onChange).not.toHaveBeenCalled();
    expect(trigger().textContent).toBe(shown);
    expect(document.querySelector('[role="option"]')).toBeNull();
    expect(useSettingsStore.getState().isSettingsOpen).toBe(true);
    expect(useSettingsStore.getState().settingsInitialTab).toBe('paper');
    expect(analytics.trackPaperStyleSettingsOpened).toHaveBeenCalledExactlyOnceWith('diagram');
  });

  it('opens nothing for a style picked, or a list closed without a pick', async () => {
    await open();
    await act(async () =>
      options()
        .find((option) => option.textContent?.trim() === 'Default')!
        .click()
    );
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ id: 'builtin:default' }));
    await open();
    await act(async () => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      );
    });
    expect(useSettingsStore.getState().isSettingsOpen).toBe(false);
    expect(analytics.trackPaperStyleSettingsOpened).not.toHaveBeenCalled();
  });
});

describe('PaperStyleChoiceRow › the document’s own style', () => {
  const keptOption = () =>
    options().find((option) => option.textContent?.trim() === 'This diagram’s own');

  it('stays in the list while another is shown in its place, to go back to', async () => {
    const plain = builtInPaperPreset('default').style;
    const own = { style: { ...plain, paper: { ...plain.paper, front: '#123456' } } };
    show(own);
    await open();
    await act(async () => keptOption()!.click());
    expect(onChange).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ style: own }));
  });

  it('is not listed twice where it is one of the choices', async () => {
    show(DEFAULT_DOCUMENT_PAPER_STYLE);
    await open();
    expect(keptOption()).toBeUndefined();
  });
});
