import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { allByRole, byRole } from '../../test/roleQueries';
import { FoldSequencePlayer } from './FoldSequencePlayer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { track } = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock('../../analytics', () => ({ track }));

/** The swan's states, as their cards name them. */
const SHEET = 'Flat sheet: Start with a square, front side up.';
const FOLDED = 'Step 6 of 6: Outside reverse fold.';

let root: Root | null = null;
let container: HTMLDivElement | null = null;

/** What the reader asked their system for: less motion, or no preference. */
function readerPrefers(motion: 'reduced' | 'any') {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(prefers-reduced-motion: reduce)' && motion === 'reduced',
  }));
}

function render(): HTMLDivElement {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => root?.render(<FoldSequencePlayer />));
  return container;
}

/** The step on show, as its card names it. */
function selected(): string {
  const [card, ...others] = allByRole(container!, 'tab').filter(
    (tab) => tab.getAttribute('aria-selected') === 'true'
  );
  expect(others).toEqual([]);
  return card?.getAttribute('aria-label') ?? '';
}

function wait(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

/** Each step's timer is set once the step before it is on show, so they are waited out one by one. */
function waitSteps(count: number) {
  for (let step = 0; step < count; step += 1) wait(1500);
}

/** The folded model stays up longer than a step does, and then the sheet starts over. */
function waitOutTheFoldedModel() {
  wait(1500);
  expect(selected()).toBe(FOLDED);
  wait(1700);
  expect(selected()).toBe(SHEET);
}

/** Whether the steps are playing, as the one button says: it offers the other of the two. */
function playing(player: HTMLElement): boolean {
  const [button, ...others] = allByRole(player, 'button');
  expect(others).toEqual([]);
  const offered = button?.getAttribute('aria-label');
  expect(['Pause', 'Play the steps']).toContain(offered);
  return offered === 'Pause';
}

function press(key: string) {
  act(() => {
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  track.mockClear();
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('FoldSequencePlayer', () => {
  it('is the flat sheet, not playing, before any script runs: the page a reader is sent', () => {
    const markup = renderToStaticMarkup(<FoldSequencePlayer />);
    const cards = markup.match(/<button[^>]*role="tab"[^>]*>/g) ?? [];
    expect(cards.filter((card) => card.includes('aria-selected="true"'))).toEqual([
      expect.stringContaining(`aria-label="${SHEET}"`),
    ]);
    expect(markup).toContain('aria-label="Play the steps"');
    // Each pane's strip rests on its first cell.
    expect(markup.match(/translateX\((-?[\d.]+)%\)/g)?.slice(0, 2)).toEqual([
      'translateX(0%)',
      'translateX(0%)',
    ]);
  });

  it('shows the folded swan as its still, with a card for the sheet and for each of its steps', () => {
    readerPrefers('reduced');
    const player = render();

    expect(allByRole(player, 'tab').map((tab) => tab.getAttribute('aria-label'))).toEqual([
      SHEET,
      'Step 1 of 6: Fold and unfold.',
      'Step 2 of 6: Valley fold.',
      'Step 3 of 6: Valley fold.',
      'Step 4 of 6: Mountain fold.',
      'Step 5 of 6: Outside reverse fold.',
      FOLDED,
    ]);
    expect(selected()).toBe(FOLDED);
    expect(player.textContent).toContain('Traditional origami swan');
    expect(player.textContent).toContain('Step 6 of 6');
    // Both views of the step, as the workspace keeps them.
    expect(
      player.querySelector('img[alt="The swan’s paper as folded at this step."]')
    ).toBeTruthy();
    expect(player.querySelector('img[alt^="The swan’s crease pattern at this step"]')).toBeTruthy();
  });

  it('holds still for a reader who asked for less motion, until they press play', () => {
    readerPrefers('reduced');
    const player = render();

    wait(10_000);
    expect(selected()).toBe(FOLDED);
    expect(playing(player)).toBe(false);

    // Play starts over from the sheet, at once.
    act(() => byRole(player, 'button', 'Play the steps').click());
    expect(selected()).toBe(SHEET);
    expect(playing(player)).toBe(true);
    wait(1500);
    expect(selected()).toBe('Step 1 of 6: Fold and unfold.');
  });

  it('holds still where the browser cannot say what the reader prefers', () => {
    const player = render();

    wait(10_000);
    expect(selected()).toBe(FOLDED);
    expect(byRole(player, 'button', 'Play the steps')).toBeTruthy();
  });

  it('plays the steps on its own from the flat sheet, to the folded swan and over again', () => {
    readerPrefers('any');
    const player = render();

    // From the sheet as soon as it is on the page, with no wait on the folded swan first.
    expect(selected()).toBe(SHEET);
    expect(playing(player)).toBe(true);
    expect(player.textContent).toContain('Flat sheet');

    wait(1499);
    expect(selected()).toBe(SHEET);
    wait(1);
    expect(selected()).toBe('Step 1 of 6: Fold and unfold.');
    waitSteps(3);
    expect(selected()).toBe('Step 4 of 6: Mountain fold.');
    waitSteps(2);
    expect(selected()).toBe(FOLDED);
    waitOutTheFoldedModel();
    waitSteps(1);
    expect(selected()).toBe('Step 1 of 6: Fold and unfold.');
  });

  it('pauses on the step on show, and moves on at once when played again', () => {
    readerPrefers('any');
    const player = render();
    waitSteps(2);
    expect(selected()).toBe('Step 2 of 6: Valley fold.');

    act(() => byRole(player, 'button', 'Pause').click());
    expect(playing(player)).toBe(false);
    wait(10_000);
    expect(selected()).toBe('Step 2 of 6: Valley fold.');

    // The press is answered on the paper, not a step's wait later.
    act(() => byRole(player, 'button', 'Play the steps').click());
    expect(selected()).toBe('Step 3 of 6: Valley fold.');
    expect(playing(player)).toBe(true);
    wait(1499);
    expect(selected()).toBe('Step 3 of 6: Valley fold.');
    wait(1);
    expect(selected()).toBe('Step 4 of 6: Mountain fold.');
  });

  it('answers every press of the button, however soon after the last', () => {
    readerPrefers('any');
    const player = render();

    // Pressed twice before a step has had its time: each press shows on the page.
    wait(400);
    act(() => byRole(player, 'button', 'Pause').click());
    expect(selected()).toBe(SHEET);
    expect(playing(player)).toBe(false);
    wait(400);
    act(() => byRole(player, 'button', 'Play the steps').click());
    expect(selected()).toBe('Step 1 of 6: Fold and unfold.');
    expect(playing(player)).toBe(true);
  });

  it('starts over from the sheet at once when played from the folded swan', () => {
    readerPrefers('any');
    const player = render();

    act(() => byRole(player, 'tab', FOLDED).click());
    expect(selected()).toBe(FOLDED);
    expect(playing(player)).toBe(false);

    act(() => byRole(player, 'button', 'Play the steps').click());
    expect(selected()).toBe(SHEET);
    waitSteps(6);
    expect(selected()).toBe(FOLDED);
    waitOutTheFoldedModel();
  });

  it('stops playing when the reader picks a step, and shows that step', () => {
    readerPrefers('any');
    const player = render();

    act(() => byRole(player, 'tab', 'Step 4 of 6: Mountain fold.').click());
    expect(selected()).toBe('Step 4 of 6: Mountain fold.');
    expect(player.textContent).toContain('Step 4 of 6');
    expect(player.textContent).toContain('Mountain fold.');

    wait(10_000);
    expect(selected()).toBe('Step 4 of 6: Mountain fold.');
    expect(byRole(player, 'button', 'Play the steps')).toBeTruthy();
  });

  it('steps with the arrow keys, Home and End, keeping focus on the step on show', () => {
    readerPrefers('reduced');
    const player = render();
    byRole(player, 'tab', FOLDED).focus();

    press('ArrowRight');
    expect(selected()).toBe(FOLDED);

    press('ArrowLeft');
    expect(selected()).toBe('Step 5 of 6: Outside reverse fold.');
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      'Step 5 of 6: Outside reverse fold.'
    );

    press('ArrowLeft');
    press('ArrowLeft');
    expect(selected()).toBe('Step 3 of 6: Valley fold.');

    press('Home');
    expect(selected()).toBe(SHEET);
    press('ArrowLeft');
    expect(selected()).toBe(SHEET);

    press('End');
    expect(selected()).toBe(FOLDED);
    expect(document.activeElement).toBe(byRole(player, 'tab', FOLDED));
    // Only the step on show is in the tab order.
    expect(allByRole(player, 'tab').filter((tab) => tab.tabIndex === 0)).toHaveLength(1);
  });

  it('reports the first time a reader takes the steps into their own hands, once', () => {
    readerPrefers('any');
    const player = render();

    // Playing on its own is not the reader's doing.
    waitSteps(6);
    waitOutTheFoldedModel();
    expect(track).not.toHaveBeenCalled();

    act(() => byRole(player, 'tab', 'Step 2 of 6: Valley fold.').click());
    act(() => byRole(player, 'button', 'Play the steps').click());
    act(() => byRole(player, 'button', 'Pause').click());

    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith('landing feature opened', { feature: 'fold-sequence' });
  });
});
