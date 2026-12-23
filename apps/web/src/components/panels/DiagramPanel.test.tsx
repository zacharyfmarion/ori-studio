import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { readDiagram } from '../../diagram/document/diagramFile';
import { drawPattern, editStepPattern } from '../../diagram/pattern/patternEditorActions';
import { stepCard, stepDetail } from '../../diagram/stepCard';
import { handleMenuAction } from '../../commands/menuActions';
import { handleShortcutRuntimeKeyDown } from '../../keyboard/shortcutRuntime';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { CommandDialogModal } from '../CommandDialogModal';
import { TooltipProvider } from '../ui/Tooltip';
import { DiagramPagePanel } from './DiagramPagePanel';
import { DiagramPanel } from './DiagramPanel';
import { createDiagram, insertSteps } from '../../diagram/document/diagramDocument';
import { cpDocumentAsset, ownedStep, stepsIn } from '../../diagram/document/diagramSteps.fixtures';

/**
 * The Diagram workspace through the store: what it shows for no diagram, what
 * Add step and the grid do to the store, and what the header holds.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const analytics = vi.hoisted(() => ({ trackDiagramViewSwitched: vi.fn() }));
vi.mock('../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics')>()),
  ...analytics,
}));

vi.mock('../../diagram/pattern/patternEditorActions', () => ({
  drawPattern: vi.fn(),
  editStepPattern: vi.fn(),
}));

const initialState = useWorkspaceStore.getInitialState();
let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  // Exercise the real virtualized grid with a viewport; jsdom has no layout.
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
    this: HTMLElement
  ) {
    return this.hasAttribute('data-index') ? 100 : 1000;
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  vi.mocked(drawPattern).mockClear();
  useWorkspaceStore.setState(initialState, true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root?.render(
      <TooltipProvider>
        <DiagramPanel />
        <CommandDialogModal />
      </TooltipProvider>
    )
  );
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const state = () => useWorkspaceStore.getState();
const buttonNamed = (name: string) =>
  [...(host?.querySelectorAll('button') ?? [])].find((button) => button.textContent === name) as
    HTMLButtonElement | undefined;
const options = () => [...(host?.querySelectorAll('[role="option"]') ?? [])] as HTMLElement[];
/** The extra step's card, after the last: null while the grid does not end in one. */
const extraCard = () => host?.querySelector<HTMLElement>('[role="option"][data-extra]') ?? null;

/** A key as the app's one keydown listener hands it to the shortcut runtime. */
function press(init: KeyboardEventInit, target: EventTarget = document.body) {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  Object.defineProperty(event, 'target', { value: target });
  let claimed = false;
  act(() => {
    claimed = handleShortcutRuntimeKeyDown(event, {
      context: { activeEditingContext: 'diagram' },
      menu: () => undefined,
    });
  });
  return claimed;
}

const menuItems = () =>
  [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((item) => item.textContent);

function addSteps(count: number) {
  for (let index = 0; index < count; index++) act(() => buttonNamed('Add step')?.click());
  return stepsIn(state().diagram!).map((step) => step.id);
}

describe('DiagramPanel', () => {
  it('opens on an empty state without making a diagram', () => {
    expect(host?.textContent).toContain('Start a diagram');
    // Its first step is there already, to be filled.
    expect(options()).toEqual([extraCard()]);
    expect(extraCard()?.textContent).toContain('Step 1');
    expect(buttonNamed('Go to Edit')?.closest('[role="option"]')).toBe(extraCard());
    expect(state().diagram).toBeNull();
    expect(state().dirty).toBe(false);
  });

  it('ends in one empty step after the last that has something, which is no step of the diagram', () => {
    const [first, second] = addSteps(2);
    // The last is empty already: there is no second empty one after it.
    expect(options()).toHaveLength(2);
    expect(extraCard()).toBeNull();
    act(() => void state().setDiagramStepText(second!, 'Fold in half.'));
    expect(options()).toHaveLength(3);
    expect(options().at(-1)).toBe(extraCard());
    expect(extraCard()?.textContent).toContain('Step 3');
    expect(stepsIn(state().diagram!).map((step) => step.id)).toEqual([first, second]);
    act(() => extraCard()!.click());
    expect(extraCard()!.getAttribute('aria-selected')).toBe('true');
    expect(state().diagram!.steps).toHaveLength(2);
  });

  it('writes the title a new diagram starts with, “Add a title”, with its first edit (Zach, 2026-10-15)', () => {
    act(() => buttonNamed('Add step')?.click());
    expect(state().diagram?.title).toBe('Add a title');
  });

  it('holds the tabs and the verbs in its header: no title, which the Page pane sets, and no count (Zach, 2026-10-15)', () => {
    addSteps(2);
    // The header opens on Steps | Pages: nothing to type in, and nothing before the tabs.
    expect(host?.querySelector('input, textarea')).toBeNull();
    const first = host?.querySelector('input, textarea, button, [role="tab"]');
    expect(first?.getAttribute('role')).toBe('tab');
    expect(first?.textContent).toBe('Steps');
    expect(host?.textContent).not.toContain('2 steps');
    expect(host?.textContent).not.toContain('1 page');
  });

  it('offers to draw a pattern with none open in Edit, beside linking one', () => {
    const more = document.querySelector('button[aria-label="More ways to add steps"]')!;
    act(() => {
      more.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    });
    const rows = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    const draw = rows.findIndex((row) => row.textContent === 'Draw pattern…');
    expect(rows[draw - 1]!.textContent).toBe('Link pattern…');
    expect(rows[draw - 1]!.hasAttribute('data-disabled')).toBe(true);
    expect(rows[draw]!.hasAttribute('data-disabled')).toBe(false);
    act(() => rows[draw]!.click());
    expect(drawPattern).toHaveBeenCalledOnce();
  });

  it('draws the first step’s pattern from the empty state, and an empty step’s from its card and its detail', () => {
    const { id: extra } = state().diagramExtraStep;
    act(() => buttonNamed('Draw…')?.click());
    expect(drawPattern).toHaveBeenCalledExactlyOnceWith(extra, stepCard(extra));
    expect(stepCard(extra)).toBe(extraCard());

    const [, second] = addSteps(2);
    act(() => state().selectDiagramStep(null));
    const draws = [...(host?.querySelectorAll('button') ?? [])].filter(
      (button) => button.textContent === 'Draw…'
    );
    act(() => draws[1]!.click());
    // Its buttons take no focus, so the card is what it goes back to.
    expect(drawPattern).toHaveBeenLastCalledWith(second, stepCard(second!));
    expect(stepCard(second!)).toBe(options()[1]);
    expect(state().diagramSelectedStepId).toBe(second);

    act(() => {
      state().openDiagramStep(second!);
    });
    const draw = buttonNamed('Draw Pattern…')!;
    expect(draw.previousElementSibling?.textContent).toBe('Upload Picture…');
    act(() => draw.click());
    expect(drawPattern).toHaveBeenLastCalledWith(second);
    expect(stepDetail()?.getAttribute('aria-label')).toBe('Step 2 of 2');
  });

  it('edits the pattern of a step from its card, which the focus goes back to', () => {
    const pattern = cpDocumentAsset('drawn');
    const diagram = insertSteps(
      { ...createDiagram(), assets: { drawn: pattern } },
      [ownedStep('one', 'drawn'), ownedStep('two', 'drawn')],
      0
    );
    act(() => useWorkspaceStore.setState({ diagram }));
    const icons = host!.querySelectorAll<HTMLButtonElement>('button[title="Edit Pattern…"]');
    expect(icons).toHaveLength(2);
    act(() => icons[1]!.click());
    expect(editStepPattern).toHaveBeenCalledExactlyOnceWith('two', stepCard('two'));
  });

  it('adds a step from the header, on the empty diagram and then after the selected step, each selected', () => {
    act(() => buttonNamed('Add step')?.click());
    expect(state().diagram?.steps).toHaveLength(1);
    expect(host?.textContent).not.toContain('Start a diagram');
    expect(options()).toHaveLength(1);
    expect(options()[0].getAttribute('aria-selected')).toBe('true');

    act(() => buttonNamed('Add step')?.click());
    expect(options()).toHaveLength(2);
    expect(options()[1].getAttribute('aria-selected')).toBe('true');
  });

  it('selects a card on click and drops the selection on a click between cards', () => {
    act(() => buttonNamed('Add step')?.click());
    act(() => buttonNamed('Add step')?.click());
    act(() => options()[0].click());
    expect(state().diagramSelectedStepId).toBe(stepsIn(state().diagram!)[0].id);
    act(() => (host?.querySelector('[role="listbox"]') as HTMLElement).click());
    expect(state().diagramSelectedStepId).toBeNull();
    expect(state().diagram?.steps).toHaveLength(2);
  });

  it('says a newer build’s diagram is read-only, and offers nothing that would change it', () => {
    act(() =>
      state().installDiagram(
        readDiagram({
          formatVersion: 99,
          id: 'diagram-x',
          title: 'Future',
          steps: [{ id: 's1', text: 'Hi' }],
        })
      )
    );
    expect(host?.textContent).toContain('opens read-only');
    expect(buttonNamed('Add step')?.disabled).toBe(true);
    expect(options()).toHaveLength(1);
    expect(extraCard()).toBeNull();
  });

  describe('the views', () => {
    it('switches to the pages from the header’s tabs, once, and counts it', async () => {
      // The page view's toolbar measures itself; jsdom has nothing to measure with.
      vi.stubGlobal(
        'ResizeObserver',
        class {
          observe() {}
          unobserve() {}
          disconnect() {}
        }
      );
      onTestFinished(() => {
        vi.unstubAllGlobals();
      });
      addSteps(2);
      const pages = [...(host?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])].find(
        (tab) => tab.textContent === 'Pages'
      )!;
      act(() => {
        pages.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
      });
      expect(state().diagramView).toBe('pages');
      expect(analytics.trackDiagramViewSwitched).toHaveBeenCalledExactlyOnceWith('pages');
      // The cards are gone; the page view says what it is doing.
      expect(options()).toHaveLength(0);
      expect(host?.querySelector('[role="status"]')).not.toBeNull();
    });

    it('switches to the pages for a diagram of turns alone, which no step stands either side of', () => {
      vi.stubGlobal(
        'ResizeObserver',
        class {
          observe() {}
          unobserve() {}
          disconnect() {}
        }
      );
      onTestFinished(() => {
        vi.unstubAllGlobals();
      });
      act(() => {
        state().insertDiagramTurn({ kind: 'turn-over', axis: 'vertical' });
        state().insertDiagramTurn({ kind: 'turn-over', axis: 'horizontal' });
      });
      // In the Steps view the turns are cards, and the first step is there after them.
      expect(options()).toHaveLength(3);
      expect(extraCard()?.textContent).toContain('Step 1');
      const pages = [...(host?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])].find(
        (tab) => tab.textContent === 'Pages'
      )!;
      act(() => {
        pages.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
      });
      expect(state().diagramView).toBe('pages');
      // The page view, not the cards: and no turn drawn on it, with no step either side.
      expect(options()).toHaveLength(0);
      expect(host?.querySelector('[role="status"]')).not.toBeNull();
    });
  });

  describe('keys', () => {
    it('walks the steps with the arrows, moves one with Alt, and lets Escape deselect', () => {
      const [first, second, third] = addSteps(3);
      act(() => state().selectDiagramStep(first));

      expect(press({ key: 'ArrowRight' })).toBe(true);
      expect(state().diagramSelectedStepId).toBe(second);
      expect(press({ key: 'ArrowRight', altKey: true })).toBe(true);
      expect(stepsIn(state().diagram!).map((step) => step.id)).toEqual([first, third, second]);

      expect(press({ key: 'Escape' })).toBe(true);
      expect(state().diagramSelectedStepId).toBeNull();
      // Nothing left to cancel: Escape goes on to whatever is beneath.
      expect(press({ key: 'Escape' })).toBe(false);
    });

    it('walks with ↑ and ↓ as well, and jumps to the ends with Home and End', () => {
      const [first, second, third] = addSteps(3);
      act(() => state().selectDiagramStep(first));
      expect(press({ key: 'ArrowDown' })).toBe(true);
      expect(state().diagramSelectedStepId).toBe(second);
      expect(press({ key: 'ArrowUp' })).toBe(true);
      expect(state().diagramSelectedStepId).toBe(first);
      expect(press({ key: 'End' })).toBe(true);
      expect(state().diagramSelectedStepId).toBe(third);
      expect(press({ key: 'Home' })).toBe(true);
      expect(state().diagramSelectedStepId).toBe(first);
    });

    it('goes on to the extra step after the last, where Enter opens and Delete deletes nothing', () => {
      const [, second] = addSteps(2);
      act(() => void state().setDiagramStepText(second!, 'Fold in half.'));
      const { id: extra } = state().diagramExtraStep;
      expect(press({ key: 'ArrowRight' })).toBe(true);
      expect(state().diagramSelectedStepId).toBe(extra);
      expect(press({ key: 'Enter' })).toBe(true);
      expect(state().diagramDetail).toBeNull();
      const menu = vi.fn(handleMenuAction);
      const event = new KeyboardEvent('keydown', { key: 'Delete', bubbles: true });
      act(() => {
        handleShortcutRuntimeKeyDown(event, {
          context: { activeEditingContext: 'diagram' },
          menu,
        });
      });
      expect(state().diagram!.steps).toHaveLength(2);
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(state().diagramSelectedStepId).toBe(extra);
      expect(press({ key: 'ArrowLeft' })).toBe(true);
      expect(state().diagramSelectedStepId).toBe(second);
    });

    it('goes on from a focused card when nothing is selected', () => {
      const [, second, third] = addSteps(3);
      act(() => state().selectDiagramStep(null));
      const card = options()[1];
      act(() => card.focus());
      expect(press({ key: 'ArrowRight' }, card)).toBe(true);
      expect(state().diagramSelectedStepId).toBe(third);
      expect(second).toBe(card.dataset.stepId);
    });

    it('leaves the arrows, Home and End to the title field, in the Page pane beside it', () => {
      const [first] = addSteps(2);
      act(() => state().selectDiagramStep(first));
      const pane = document.createElement('div');
      document.body.append(pane);
      const paneRoot = createRoot(pane);
      act(() =>
        paneRoot.render(
          <TooltipProvider>
            <DiagramPagePanel />
          </TooltipProvider>
        )
      );
      onTestFinished(() => {
        act(() => paneRoot.unmount());
        pane.remove();
      });
      const label = [...pane.querySelectorAll('label')].find(
        (each) => each.textContent === 'Title'
      )!;
      const titleField = document.getElementById(label.htmlFor) as HTMLTextAreaElement;
      act(() => titleField.focus());
      for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) {
        expect(press({ key }, titleField), key).toBe(false);
      }
      expect(state().diagramSelectedStepId).toBe(first);
    });

    it('leaves the arrows to a control that uses them', () => {
      const [first] = addSteps(2);
      act(() => state().selectDiagramStep(first));
      const strip = document.createElement('div');
      strip.setAttribute('role', 'tablist');
      const tab = document.createElement('button');
      strip.append(tab);
      document.body.append(strip);
      try {
        act(() => tab.focus());
        expect(press({ key: 'ArrowRight' }, tab)).toBe(false);
        expect(state().diagramSelectedStepId).toBe(first);
      } finally {
        strip.remove();
      }
    });

    it('opens the selected step’s menu from the keyboard', () => {
      addSteps(2);
      // jsdom lays nothing out, so give the card a box to anchor the menu to.
      const card = host?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]');
      card!.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect;
      expect(press({ key: 'F10', shiftKey: true })).toBe(true);
      expect(menuItems().some((row) => row?.startsWith('Delete Step'))).toBe(true);
    });
  });

  describe('the card menu', () => {
    it('selects the card it opens on and offers that step’s verbs', () => {
      const [first, second] = addSteps(2);
      act(() => {
        options()[0].dispatchEvent(
          new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            clientX: 10,
            clientY: 10,
          })
        );
      });
      expect(state().diagramSelectedStepId).toBe(first);
      // Each row is its label, then the key that runs it where there is one.
      // An empty step leads with the ways to give it a picture; the rest are submenus.
      const rows = menuItems();
      expect(rows).toHaveLength(12);
      [
        'Upload Picture…',
        'Draw Pattern…',
        'Link Pattern…',
        'From References…',
        'From File \\(CP, Defox\\)…',
        'Make Turn Over',
        'Make Rotate',
        'Duplicate Step',
        'Insert',
        'Move',
        'Picture',
        'Delete Step',
      ].forEach((label, index) => expect(rows[index]).toMatch(new RegExp(`^${label}`)));
      const move = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        (item) => item.textContent === 'Move'
      );
      act(() => {
        move?.focus();
        move?.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })
        );
      });
      const moveLater = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        (item) => item.textContent?.startsWith('Later')
      );
      expect(moveLater).toBeDefined();
      act(() => moveLater?.click());
      expect(stepsIn(state().diagram!).map((step) => step.id)).toEqual([second, first]);
    });

    it('gives focus back to the selected card when the menu closes', async () => {
      const [first] = addSteps(2);
      act(() => {
        options()[0].dispatchEvent(
          new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            clientX: 10,
            clientY: 10,
          })
        );
      });
      const duplicate = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        (item) => item.textContent?.startsWith('Duplicate Step')
      );
      act(() => duplicate?.click());
      // The menu hands focus back after it has unmounted, a task later.
      await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
      const copy = state().diagramSelectedStepId;
      expect(copy).not.toBe(first);
      expect((document.activeElement as HTMLElement | null)?.dataset.stepId).toBe(copy);
    });

    it('gives a confirmation focus, and the card focus back when it is cancelled', async () => {
      const [first] = addSteps(2);
      act(() => state().setDiagramStepText(first, 'Fold in half.'));
      act(() => {
        options()[0].dispatchEvent(
          new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            clientX: 10,
            clientY: 10,
          })
        );
      });
      const remove = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) =>
        item.textContent?.startsWith('Delete Step')
      );
      act(() => remove?.click());
      await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
      // The step has an instruction, so Delete asks; the menu's trap must not
      // keep focus from the dialog, which lands on its safe button.
      const cancel = document.activeElement as HTMLButtonElement | null;
      expect(cancel?.textContent).toBe('Cancel');
      expect(cancel?.closest('[data-shortcut-barrier]')).not.toBeNull();

      act(() => cancel?.click());
      expect(state().diagram?.steps).toHaveLength(2);
      expect((document.activeElement as HTMLElement | null)?.dataset.stepId).toBe(first);
    });

    it('deletes a step selected on the pages with Delete or Backspace, through its confirm, as on the cards', async () => {
      vi.stubGlobal(
        'ResizeObserver',
        class {
          observe() {}
          unobserve() {}
          disconnect() {}
        }
      );
      onTestFinished(() => {
        vi.unstubAllGlobals();
      });
      const [first] = addSteps(2);
      act(() => state().setDiagramStepText(first, 'Fold in half.'));
      // The Diagram's panel active, as the menu's Delete reads it.
      useWorkspaceStore.setState({ activePanelId: 'diagram' });
      // A click on a step on the pages selects it and its frame (Decision 7).
      act(() => {
        state().setDiagramView('pages');
        state().selectDiagramStep(first);
        state().selectDiagramPagesPart('frame');
      });
      const dialogTitle = () =>
        document.querySelector('[role="dialog"]')?.getAttribute('aria-label');
      const dialogButton = (name: string) =>
        [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
          (button) => button.textContent === name
        );
      for (const [key, answer] of [
        ['Delete', 'Cancel'],
        ['Backspace', 'Delete'],
      ] as const) {
        const menu = vi.fn(handleMenuAction);
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        let claimed = false;
        act(() => {
          claimed = handleShortcutRuntimeKeyDown(event, {
            context: { activeEditingContext: 'diagram' },
            menu,
          });
        });
        expect(claimed, key).toBe(true);
        expect(menu).toHaveBeenCalledExactlyOnceWith('edit.delete');
        await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
        expect(dialogTitle()).toBe('Delete step 1?');
        act(() => dialogButton(answer)?.click());
        await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
      }
      expect(stepsIn(state().diagram!).map((step) => step.id)).not.toContain(first);
      expect(state().diagram?.steps).toHaveLength(1);
    });

    it('offers the extra step what fills it, with nothing to duplicate or delete', () => {
      act(() => {
        extraCard()!.dispatchEvent(
          new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 })
        );
      });
      const rows = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
      expect(rows.map((row) => [row.textContent, row.hasAttribute('data-disabled')])).toEqual([
        ['Upload Picture…', false],
        ['Draw Pattern…', false],
        ['Link Pattern…', true],
        ['From References…', true],
        ['From File (CP, Defox)…', false],
        ['Make Turn Over', false],
        ['Make Rotate', false],
        ['Duplicate Step', true],
        [expect.stringMatching(/^Delete Step/), true],
      ]);
      act(() => rows[5]!.click());
      expect(state().diagram!.steps).toHaveLength(1);
      expect(extraCard()?.textContent).toContain('Step 1');
    });

    it('leaves the browser its own menu around the first step, where there are links', () => {
      const rightClick = (target: Element) => {
        const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
        act(() => {
          target.dispatchEvent(event);
        });
        return event.defaultPrevented;
      };
      expect(rightClick(host!.querySelector('a')!)).toBe(false);
      expect(menuItems()).toEqual([]);
    });

    it('offers Add Step on the space between cards', () => {
      addSteps(1);
      act(() => {
        (host?.querySelector('[role="listbox"]') as HTMLElement).dispatchEvent(
          new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 })
        );
      });
      expect(menuItems()).toEqual(['Add Step']);
    });
  });

  describe('dropped pictures', () => {
    const svgFile = (name: string) =>
      new File(['<svg xmlns="http://www.w3.org/2000/svg" width="12" height="9"/>'], name, {
        type: 'image/svg+xml',
      });

    /** A drag event as a browser hands one over: `files` is withheld until the drop. */
    function drag(type: 'dragover' | 'drop', target: Element, files: File[]) {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'dataTransfer', {
        value: {
          types: ['Files'],
          items: files.map((file) => ({ kind: 'file', type: file.type })),
          files: type === 'drop' ? files : [],
          dropEffect: 'none',
        },
      });
      act(() => {
        target.dispatchEvent(event);
      });
      return event;
    }

    it('shows the card a picture would land on, and fills that empty card', async () => {
      const [, second] = addSteps(2);
      const over = drag('dragover', options()[1], [svgFile('a.svg')]);
      expect(over.defaultPrevented).toBe(true);
      expect(options()[1].hasAttribute('data-drop-target')).toBe(true);

      const drop = drag('drop', options()[1], [svgFile('a.svg')]);
      expect(drop.defaultPrevented).toBe(true);
      expect(options()[1].hasAttribute('data-drop-target')).toBe(false);
      await vi.waitFor(() => expect(stepsIn(state().diagram!)[1].picture).not.toBeNull());
      expect(stepsIn(state().diagram!).map((step) => step.id)[1]).toBe(second);
      expect(state().diagram?.steps).toHaveLength(2);
      expect(state().diagramSelectedStepId).toBe(second);
      await vi.waitFor(() =>
        expect(options()[1].querySelector('[data-picture-preview]')).not.toBeNull()
      );
    });

    it('adds several dropped pictures as steps after the card they land on', async () => {
      const [first, second] = addSteps(2);
      drag('drop', options()[0], [svgFile('step-2.svg'), svgFile('step-1.svg')]);
      await vi.waitFor(() => expect(state().diagram?.steps).toHaveLength(4));
      const order = stepsIn(state().diagram!).map((step) => step.id);
      expect(order[0]).toBe(first);
      expect(order[3]).toBe(second);
    });

    it('starts a diagram from pictures dropped on the empty state, or on its first step', async () => {
      drag('drop', host!.querySelector('h2')!, [svgFile('a.svg')]);
      await vi.waitFor(() => expect(state().diagram?.steps).toHaveLength(1));
      act(() => state().installDiagram(null));
      drag('dragover', extraCard()!, [svgFile('a.svg')]);
      expect(extraCard()!.hasAttribute('data-drop-target')).toBe(true);
      drag('drop', extraCard()!, [svgFile('a.svg')]);
      await vi.waitFor(() => expect(state().diagram?.steps).toHaveLength(1));
    });

    it('adds the pictures dropped on the extra step at the end, one or several', async () => {
      const [first] = addSteps(1);
      act(() => void state().setDiagramStepText(first!, 'Fold in half.'));
      drag('drop', extraCard()!, [svgFile('step-2.svg'), svgFile('step-1.svg')]);
      await vi.waitFor(() => expect(state().diagram!.steps).toHaveLength(3));
      drag('drop', extraCard()!, [svgFile('step-3.svg')]);
      await vi.waitFor(() => expect(state().diagram!.steps).toHaveLength(4));
      const steps = stepsIn(state().diagram!);
      expect(steps[0]!.id).toBe(first);
      expect(steps.map((step) => step.picture !== null)).toEqual([false, true, true, true]);
      expect(state().diagramSelectedStepId).toBe(steps[3]!.id);
      // And it is there again after them.
      expect(options().at(-1)).toBe(extraCard());
    });

    it('keeps a drag that carries a picture among other files from the workspace target', () => {
      addSteps(1);
      // Above the React root, as the workspace's target is above the Diagram.
      const outer: string[] = [];
      const record = (event: Event) => outer.push(event.type);
      const types = ['dragenter', 'dragover', 'dragleave', 'drop'];
      for (const type of types) document.body.addEventListener(type, record);
      onTestFinished(() => {
        for (const type of types) document.body.removeEventListener(type, record);
      });
      const mixed = [svgFile('a.svg'), new File(['notes'], 'notes.txt', { type: 'text/plain' })];
      expect(drag('dragover', options()[0], mixed).defaultPrevented).toBe(true);
      const enter = new Event('dragenter', { bubbles: true, cancelable: true });
      Object.defineProperty(enter, 'dataTransfer', {
        value: {
          types: ['Files'],
          items: mixed.map((file) => ({ kind: 'file', type: file.type })),
          files: [],
        },
      });
      act(() => {
        options()[0].dispatchEvent(enter);
      });
      expect(drag('drop', options()[0], mixed).defaultPrevented).toBe(true);
      // The workspace target never saw any of it.
      expect(outer).toEqual([]);
    });

    it('takes a picture dropped on the header', async () => {
      addSteps(1);
      drag('drop', host!.querySelector('[role="tablist"]')!, [svgFile('a.svg')]);
      await vi.waitFor(() => expect(state().diagram?.steps).toHaveLength(1));
      await vi.waitFor(() => expect(stepsIn(state().diagram!)[0].picture).not.toBeNull());
    });

    it('fills the open step when a picture is dropped on the step detail', async () => {
      const [first] = addSteps(2);
      act(() => {
        state().openDiagramStep(first);
      });
      const detail = host!.querySelector('[role="region"]')!;
      expect(drag('dragover', detail, [svgFile('a.svg')]).defaultPrevented).toBe(true);
      drag('drop', detail, [svgFile('a.svg')]);
      await vi.waitFor(() => expect(stepsIn(state().diagram!)[0].picture).not.toBeNull());
      expect(state().diagram?.steps).toHaveLength(2);
      await vi.waitFor(() => expect(host!.querySelector('[role="region"] img')).not.toBeNull());
    });

    it('claims a picture dropped on a read-only diagram, and takes nothing', () => {
      act(() =>
        state().installDiagram(
          readDiagram({ formatVersion: 99, id: 'diagram-x', steps: [{ id: 's1', text: 'Hi' }] })
        )
      );
      const drop = drag('drop', options()[0], [svgFile('a.svg')]);
      expect(drop.defaultPrevented).toBe(true);
      expect(stepsIn(state().diagram!)[0].picture).toBeNull();
    });

    it('leaves a drop with no picture in it to the workspace', () => {
      addSteps(1);
      const project = new File(['{}'], 'crane.osf', { type: '' });
      expect(drag('drop', options()[0], [project]).defaultPrevented).toBe(false);
      expect(drag('dragover', options()[0], [project]).defaultPrevented).toBe(false);
    });
  });

  describe('the step detail', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20" viewBox="0 0 40 20"/>';
    const asset = {
      id: 'asset-a',
      kind: 'svg' as const,
      svg,
      widthPx: 40,
      heightPx: 20,
      bytes: svg.length,
    };
    const detail = () => host?.querySelector('[role="region"]') as HTMLElement | null;
    const namedButton = (label: string) =>
      host?.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`) ?? null;

    it('opens on Enter at a card, walks with ] and [, and Escape leaves it, then deselects', () => {
      const [first, second] = addSteps(2);
      act(() => state().selectDiagramStep(first));
      const card = options()[0];
      act(() => card.focus());

      expect(press({ key: 'Enter' }, card)).toBe(true);
      expect(state().diagramDetail).toBe('pose');
      expect(detail()?.getAttribute('aria-label')).toBe('Step 1 of 2');
      expect(document.activeElement).toBe(detail());

      expect(press({ key: ']' }, detail()!)).toBe(true);
      expect(state().diagramSelectedStepId).toBe(second);
      expect(detail()?.getAttribute('aria-label')).toBe('Step 2 of 2');
      // Enter inside the detail is not "open": it belongs to what has focus.
      expect(press({ key: 'Enter' }, detail()!)).toBe(false);

      expect(press({ key: 'Escape' }, detail()!)).toBe(true);
      expect(state()).toMatchObject({ diagramDetail: null, diagramSelectedStepId: second });
      expect(options()).toHaveLength(2);
      expect(press({ key: 'Escape' })).toBe(true);
      expect(state().diagramSelectedStepId).toBeNull();
    });

    it('leaves Enter to a focused link, and anything else that is not the steps', () => {
      const [first] = addSteps(1);
      act(() => state().selectDiagramStep(first));
      const link = document.createElement('a');
      link.href = 'https://example.com';
      document.body.append(link);
      onTestFinished(() => link.remove());
      act(() => link.focus());
      expect(press({ key: 'Enter' }, link)).toBe(false);
      expect(state().diagramDetail).toBeNull();
      // On the steps themselves, Enter opens the step.
      act(() => options()[0].focus());
      expect(press({ key: 'Enter' }, options()[0])).toBe(true);
    });

    it('leaves Enter to a focused button', () => {
      const [first] = addSteps(1);
      act(() => state().selectDiagramStep(first));
      const add = buttonNamed('Add step')!;
      act(() => add.focus());
      expect(press({ key: 'Enter' }, add)).toBe(false);
      expect(state().diagramDetail).toBeNull();
    });

    it('opens on a double-click, and closes with Done', () => {
      addSteps(2);
      act(() => {
        options()[1].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      });
      expect(detail()?.getAttribute('aria-label')).toBe('Step 2 of 2');
      act(() => buttonNamed('Done')?.click());
      expect(state().diagramDetail).toBeNull();
      expect(options()).toHaveLength(2);
    });

    it('offers an upload for an empty step, and turns an uploaded picture', () => {
      const [first, second] = addSteps(2);
      act(() => {
        state().setDiagramStepPicture(second, asset);
        state().openDiagramStep(first);
      });
      expect(host?.textContent).toContain('This step has no picture yet.');
      expect(buttonNamed('Upload Picture…')).toBeDefined();
      // With no crease pattern open, Go to Edit stands in for Link and References (D12).
      expect(buttonNamed('Go to Edit')).toBeDefined();
      expect(buttonNamed('Link Pattern…')).toBeUndefined();
      expect(namedButton('Previous Step')?.disabled).toBe(true);

      act(() => namedButton('Next Step')?.click());
      expect(host?.querySelector('img')).not.toBeNull();
      expect(namedButton('Reset Pose')?.disabled).toBe(true);
      act(() => namedButton('Rotate Right')?.click());
      expect(stepsIn(state().diagram!)[1].source).toMatchObject({
        rotationQuarterTurns: 1,
        mirrored: false,
      });
      act(() => namedButton('Flip Horizontally')?.click());
      expect(stepsIn(state().diagram!)[1].source).toMatchObject({
        rotationQuarterTurns: 3,
        mirrored: true,
      });
      act(() => namedButton('Reset Pose')?.focus());
      act(() => namedButton('Reset Pose')?.click());
      expect(stepsIn(state().diagram!)[1].source).toMatchObject({
        rotationQuarterTurns: 0,
        mirrored: false,
      });
      // Reset turned itself off; focus stays among the pose verbs.
      expect(document.activeElement?.closest('[role="toolbar"]')).not.toBeNull();
    });
  });

  describe('several steps selected (diagram-batch-step-actions)', () => {
    const rightClick = (card: HTMLElement) =>
      act(() => {
        card.dispatchEvent(
          new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            clientX: 10,
            clientY: 10,
          })
        );
      });
    const menuItem = (label: string) =>
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) =>
        item.textContent?.startsWith(label)
      );

    /** Three of four steps selected by Cmd-clicks, the third the primary. */
    function threeOfFour() {
      const ids = addSteps(4);
      act(() => {
        state().pressDiagramStep(ids[0]!, { toggle: false, range: false });
        state().pressDiagramStep(ids[1]!, { toggle: true, range: false });
        state().pressDiagramStep(ids[2]!, { toggle: true, range: false });
      });
      return ids;
    }

    it('keeps them on a right-click among them, and offers what acts on them all (D8)', () => {
      const [first, second, third, fourth] = threeOfFour();
      rightClick(options()[1]!);
      expect(state().diagramSelectedStepIds).toEqual([first, second, third]);
      // Each row its label, then its key: Delete's and Backspace's for Delete.
      const rows = menuItems();
      expect(rows.map((row) => row?.replace(/(Steps|Move).*$/, '$1'))).toEqual([
        'Duplicate 3 Steps',
        'Move',
        'Delete 3 Steps',
      ]);
      expect(rows.at(-1)).not.toBe('Delete 3 Steps');
      act(() => {
        menuItem('Move')?.focus();
        menuItem('Move')?.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })
        );
      });
      act(() => menuItem('Later')?.click());
      expect(stepsIn(state().diagram!).map((step) => step.id)).toEqual([
        fourth,
        first,
        second,
        third,
      ]);
      expect(state().diagramSelectedStepIds).toEqual([first, second, third]);
    });

    it('selects the card alone on a right-click outside them, and offers its own verbs', () => {
      const [, , , fourth] = threeOfFour();
      rightClick(options()[3]!);
      expect(state().diagramSelectedStepIds).toEqual([fourth]);
      expect(menuItem('Delete Step')).toBeDefined();
    });

    it('opens their menu at the primary from the keyboard, keeping them', () => {
      const ids = threeOfFour();
      const card = options()[2]!;
      card.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect;
      expect(press({ key: 'F10', shiftKey: true })).toBe(true);
      expect(menuItem('Delete 3 Steps')).toBeDefined();
      expect(state().diagramSelectedStepIds).toEqual(ids.slice(0, 3));
    });

    it('grows and shrinks a range from its anchor with Shift+arrows', () => {
      const [first, second, third] = addSteps(4);
      act(() => state().selectDiagramStep(first!));
      expect(press({ key: 'ArrowRight', shiftKey: true })).toBe(true);
      expect(press({ key: 'ArrowDown', shiftKey: true })).toBe(true);
      expect(state().diagramSelectedStepIds).toEqual([first, second, third]);
      expect(press({ key: 'ArrowLeft', shiftKey: true })).toBe(true);
      expect(state().diagramSelectedStepIds).toEqual([first, second]);
      expect(state().diagramSelectedStepId).toBe(second);
    });

    it('grows on from the focused card after Escape left nothing selected, not from the top', () => {
      const [, second, third, fourth] = addSteps(4);
      act(() => state().selectDiagramStep(second!));
      const card = options()[1]!;
      act(() => card.focus());
      expect(press({ key: 'Escape' }, card)).toBe(true);
      expect(state().diagramSelectedStepIds).toEqual([]);
      expect(document.activeElement).toBe(card);
      // As → would: the card after the focused one, then on from there.
      expect(press({ key: 'ArrowRight', shiftKey: true }, card)).toBe(true);
      expect(state().diagramSelectedStepIds).toEqual([third]);
      expect(press({ key: 'ArrowRight', shiftKey: true }, document.activeElement!)).toBe(true);
      expect(state().diagramSelectedStepIds).toEqual([third, fourth]);
    });

    it('deletes them all with Delete, asking once for all of them', async () => {
      const [first, second, third, fourth] = threeOfFour();
      act(() => state().setDiagramStepText(first, 'Fold in half.'));
      useWorkspaceStore.setState({ activePanelId: 'diagram' });
      const menu = vi.fn(handleMenuAction);
      act(() => {
        handleShortcutRuntimeKeyDown(
          new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }),
          { context: { activeEditingContext: 'diagram' }, menu }
        );
      });
      expect(menu).toHaveBeenCalledExactlyOnceWith('edit.delete');
      await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
      expect(document.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe(
        'Delete 3 steps?'
      );
      act(() =>
        [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
          .find((button) => button.textContent === 'Delete')
          ?.click()
      );
      await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
      expect(stepsIn(state().diagram!).map((step) => step.id)).toEqual([fourth]);
      // One undo step brings all three back.
      act(() => state().undoDiagram());
      expect(stepsIn(state().diagram!).map((step) => step.id)).toEqual([
        first,
        second,
        third,
        fourth,
      ]);
    });
  });
});
