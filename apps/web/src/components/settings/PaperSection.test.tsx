import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { paperStyleHistory } from './paper/paperStyleHistory';
import { PaperSection } from './PaperSection';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('./paper/PaperSettings', () => {
  throw new Error('Failed to fetch dynamically imported module');
});

let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

describe('Settings ▸ Paper, whose code is a chunk of its own', () => {
  it('says that it is loading, and what to do when it could not be', async () => {
    const host = document.createElement('div');
    root = createRoot(host);
    act(() => root!.render(<PaperSection history={paperStyleHistory()} phone={false} />));
    expect(host.textContent).toContain('Loading paper styles');

    await act(async () => {
      await vi.dynamicImportSettled();
    });
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      'The paper styles couldn’t be loaded. Check your connection, then reload Ori Studio.'
    );
  });
});
