import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serializePaperStylePreset } from '../../../lib/paper/paperPresets';
import type { FileService } from '../../../platform/fileService';
import { useSettingsStore } from '../../../store/settingsStore';
import { paintedCanvases } from '../../../test/paintedCanvases';
import { accessibleName, allByRole, byRole, queryByRole } from '../../../test/roleQueries';
import { WINDOW_FULL_SCREEN_QUERY } from '../../ui/ModalFrame';
import { TooltipProvider } from '../../ui/Tooltip';
import { SettingsSectionContext } from '../settingsSection';
import type { PaperPart, PaperSidePart } from './paperParts';
import { PAPER_PICTURES, STEPPED_BACK, type PaperPictureId } from './paperPictures';
import { placesIn } from './paperPictures.testSupport';
import { PaperSettings } from './PaperSettings';
import { paperStyleHistory } from './paperStyleHistory';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Radix Select scrolls the chosen option into view as it opens.
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
// jsdom scrolls nothing.
Element.prototype.scrollTo ??= () => {};

/** Told the part of every row that is drawn. */
const drawnRow = vi.hoisted(() => vi.fn<(part: string) => void>());
vi.mock('./PaperPartRow', async (importOriginal) => {
  const { PaperPartRow } = await importOriginal<typeof import('./PaperPartRow')>();
  return {
    PaperPartRow: (props: ComponentProps<typeof PaperPartRow>) => {
      drawnRow(props.part);
      return PaperPartRow(props);
    },
  };
});

const openTextFile = vi.fn<FileService['openTextFile']>(async () => null);
const saveTextFile = vi.fn<FileService['saveTextFile']>();
const fileService: FileService = {
  surface: 'web',
  supportsNativeDialogs: false,
  openTextFile,
  openBinaryFile: async () => null,
  openBinaryFiles: async () => null,
  saveTextFile,
  saveBinaryFile: async () => null,
};

let root: Root;
let host: HTMLDivElement;
/** What Settings asks the section when Escape is pressed: whether it had a use for it. */
let escape: (() => boolean) | null;
const setOwnBack = vi.fn<(own: boolean) => void>();
const section = {
  claimEscape: (first: () => boolean) => {
    escape = first;
    return () => {
      escape = null;
    };
  },
  setOwnBack,
};

function show({ phone = false } = {}) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: phone && query === WINDOW_FULL_SCREEN_QUERY,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  act(() =>
    root.render(
      <TooltipProvider>
        <SettingsSectionContext.Provider value={section}>
          <PaperSettings history={paperStyleHistory()} phone={phone} fileService={fileService} />
        </SettingsSectionContext.Provider>
      </TooltipProvider>
    )
  );
}

beforeEach(() => {
  useSettingsStore.setState(useSettingsStore.getInitialState(), true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  useSettingsStore.setState(useSettingsStore.getInitialState(), true);
});

const onScreen = () => useSettingsStore.getState().paperStyle.display;
const partButton = (part: PaperPart) =>
  host.querySelector<HTMLButtonElement>(`[data-paper-part="${part}"]`)!;
const partOf = (element: Element | null) => element?.getAttribute('data-paper-part');
const button = (name: string | RegExp) => byRole(host, 'button', name);
const press = (element: HTMLElement) => act(() => element.click());
const cardButtons = () => [
  ...host.querySelectorAll<HTMLButtonElement>('[data-paper-style] > button'),
];
/** The styles in the strip, in order, the one in use in brackets. */
const cards = () =>
  cardButtons().map((pick) => {
    const name = accessibleName(pick);
    return pick.closest('[data-in-use]') ? `[${name}]` : name;
  });
const card = (name: string) => cardButtons().find((pick) => accessibleName(pick) === name)!;
const pictureOf = (element: Element) =>
  element.closest('[data-paper-picture]')?.getAttribute('data-paper-picture');
const picture = (id: PaperPictureId) => host.querySelector(`[data-paper-picture="${id}"]`)!;
/** The pictures that have something pointed out, and what it is. */
const pointing = () =>
  [...host.querySelectorAll('[data-pointed-out]')].map((each) => [
    pictureOf(each),
    each.getAttribute('data-pointed-out'),
  ]);

/** A pointer comes onto something, or leaves it, and stays there. React takes its entering from its going over. */
function pointer(
  type: 'pointerover' | 'pointerout' | 'pointermove',
  target: Element,
  { pointerType = 'mouse', ...at }: MouseEventInit & { pointerType?: string } = {}
) {
  const event = new MouseEvent(type, { bubbles: true, ...at });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  act(() => {
    target.dispatchEvent(event);
    vi.advanceTimersByTime(80);
  });
}

/** A picture as large on screen as it was made, and a place on it where a part of the style is seen. */
function placeIn(id: PaperPictureId, part: PaperPart) {
  const { view } = PAPER_PICTURES[id];
  const target = picture(id).querySelector<HTMLElement>('[role="img"]')!;
  target.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: view.width, height: view.height }) as DOMRect;
  const [x, y] = placesIn(PAPER_PICTURES[id]).get(part)!;
  return { target, at: { clientX: x - view.x, clientY: y - view.y } };
}
/** A press on a part of the style in a picture. */
function pressIn(id: PaperPictureId, part: PaperPart) {
  const { target, at } = placeIn(id, part);
  act(() => {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, ...at }));
  });
}

/** The line in a row's sample. */
const lineIn = (part: PaperPart) => partButton(part).querySelector('svg path')!;
const field = (name: string) => host.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`);

function type(input: HTMLInputElement, text: string) {
  act(() => {
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** Answers for a pseudo-class that is a browser's to know. */
function matching(pseudoClass: string, answer: (element: Element) => boolean) {
  const { matches } = Element.prototype;
  vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector) {
    return selector === pseudoClass ? answer(this) : matches.call(this, selector);
  });
}

/** A menu or a list gives the keyboard back a turn after it shuts. */
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

/** Presses a key, and answers with its event: whether the browser is left to act on it too. */
async function key(target: Element, name: string) {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
  await act(async () => {
    target.dispatchEvent(event);
  });
  await settle();
  return event;
}

const rows = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];

async function openMenuOf(style: string) {
  await act(async () => {
    button(`More for ${style}`).dispatchEvent(
      new MouseEvent('pointerdown', { bubbles: true, button: 0 })
    );
  });
}

/** Picks a row of a style's ⋯. */
async function chooseFor(style: string, action: string) {
  await openMenuOf(style);
  await act(async () =>
    rows()
      .find((row) => row.textContent === action)!
      .click()
  );
  await settle();
}

/** Picks from a dropdown, by the name of it and of the option. */
async function pick(list: string, option: string) {
  await key(byRole(host, 'combobox', list), 'Enter');
  await act(async () => byRole(document, 'option', option).click());
  await settle();
}

it.each(['computer', 'phone'])(
  'Settings ▸ Paper imports a style from a file, on a %s',
  async (on) => {
    show({ phone: on === 'phone' });
    await act(async () => button('Import…').click());
    expect(openTextFile).toHaveBeenCalledOnce();
  }
);

describe('Settings ▸ Paper on a computer', () => {
  it('has the styles, the one on screen in four pictures, and its parts to change', () => {
    show();
    expect(cards()).toEqual(['[Default]', 'Diagram']);
    expect(host.querySelector('[data-paper-picture] ~ [data-paper-picture]')).not.toBeNull();
    expect(
      [...host.querySelectorAll('[data-paper-picture]')].map((tile) =>
        tile.getAttribute('data-paper-picture')
      )
    ).toEqual(['pattern', 'simulation', 'folded', 'step']);
    const inspector = byRole(host, 'region', 'The style in use');
    expect(allByRole(inspector, 'heading').map(accessibleName)).toEqual([
      'Paper',
      'Lines',
      'Diagram steps',
      'Folded paper',
    ]);
    expect([...inspector.querySelectorAll('[data-paper-part]')].map((row) => partOf(row))).toEqual([
      'front',
      'back',
      'edges',
      'mountainFolds',
      'valleyFolds',
      'auxCreases',
      'mountainDiagramCreases',
      'valleyDiagramCreases',
      'arrows',
      'light',
    ]);
    expect(inspector.textContent).toContain('Built in. Edits make a copy.');
  });

  it('credits the designer of the folded figure, and links to them', () => {
    show();
    const tile = host.querySelector('[data-paper-picture="folded"]')!;
    expect(tile.textContent).toContain('Designed by Brandon Wong');
    expect(byRole(tile, 'link', 'Brandon Wong').getAttribute('href')).toMatch(/^https:/);
  });

  it('opens one part at a time, and the others step back while it is', () => {
    show();
    press(partButton('valleyFolds'));
    const open = () =>
      [...host.querySelectorAll('[data-paper-part][aria-expanded="true"]')].map(partOf);
    expect(open()).toEqual(['valleyFolds']);
    expect(byRole(host, 'group', 'Valley folds').querySelector('input')).not.toBeNull();
    const row = (part: PaperPart) => partButton(part).parentElement!.dataset;
    expect([row('valleyFolds').quiet, row('edges').quiet]).toEqual([undefined, 'true']);

    press(partButton('edges'));
    expect(open()).toEqual(['edges']);
    press(partButton('edges'));
    expect(open()).toEqual([]);
    expect(host.querySelector('[data-quiet]')).toBeNull();
    // The keyboard is where it was.
    expect(partOf(document.activeElement)).toBe('edges');
  });

  it('opens the part that is pressed in a picture', () => {
    show();
    pressIn('simulation', 'back');
    expect(partButton('back').getAttribute('aria-expanded')).toBe('true');
  });

  describe('while the mouse is on a part', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('points it out in every picture that has it', () => {
      show();
      pointer('pointerover', partButton('mountainFolds'));
      expect(pointing()).toEqual([
        ['pattern', 'mountainFolds'],
        ['simulation', 'mountainFolds'],
      ]);
      pointer('pointerout', partButton('mountainFolds'));
      expect(pointing()).toEqual([]);
      // In a picture itself too.
      const { target, at } = placeIn('pattern', 'valleyFolds');
      pointer('pointermove', target, at);
      expect(pointing()).toEqual([
        ['pattern', 'valleyFolds'],
        ['simulation', 'valleyFolds'],
      ]);
      const arrows = picture('step').querySelector('[data-arrows]')!;
      pointer('pointermove', arrows);
      expect(pointing()).toEqual([['step', 'arrows']]);
      pointer('pointerout', arrows);
      expect(pointing()).toEqual([]);
    });

    it('lets go of a part the mouse goes over and away from in one go', () => {
      show();
      const { target, at } = placeIn('pattern', 'valleyFolds');
      act(() => {
        for (const type of ['pointermove', 'pointerout']) {
          target.dispatchEvent(new MouseEvent(type, { bubbles: true, ...at }));
        }
        vi.advanceTimersByTime(80);
      });
      expect(pointing()).toEqual([]);
    });

    it('lets go of a part whose picture goes away from under the mouse', () => {
      show();
      const { target, at } = placeIn('pattern', 'valleyFolds');
      pointer('pointermove', target, at);
      expect(pointing()).toHaveLength(2);
      press(button('Enlarge: Folded figure'));
      act(() => vi.advanceTimersByTime(80));
      press(button('Show all four: Folded figure'));
      expect(pointing()).toEqual([]);
    });

    it('outlines a side of the paper wherever it is seen', () => {
      show();
      const outlined = (side: PaperSidePart) =>
        Object.values(PAPER_PICTURES)
          .filter(({ id, rims }) =>
            [...picture(id).querySelectorAll('path')].some(
              (path) => rims[side] !== '' && path.getAttribute('d') === rims[side]
            )
          )
          .map(({ id }) => id);
      expect([outlined('front'), outlined('back')]).toEqual([[], []]);
      pointer('pointerover', partButton('front'));
      expect([outlined('front'), outlined('back')]).toEqual([['simulation', 'folded'], []]);
      pointer('pointerover', partButton('back'));
      expect([outlined('front'), outlined('back')]).toEqual([[], ['simulation', 'folded', 'step']]);
    });

    it('has the other lines step back in the pictures that have it, and each stays as wide', () => {
      const { frame, last } = paintedCanvases();
      show();
      /** How the lines of a picture are drawn: how much of them shows, and their widths. */
      const lines = (id: PaperPictureId) => {
        act(frame);
        const strokes = last(picture(id).querySelector('canvas')!).filter(({ width }) => width);
        const all = (of: 'alpha' | 'width') => [...new Set(strokes.map((each) => each[of]))].sort();
        return { shows: all('alpha'), widths: all('width') };
      };
      const [pattern, folded] = [lines('pattern'), lines('folded')];
      expect(pattern.shows).toEqual([1]);
      expect(pattern.widths.length).toBeGreaterThan(1);
      pointer('pointerover', partButton('mountainFolds'));
      expect(lines('pattern')).toEqual({ ...pattern, shows: [STEPPED_BACK, 1] });
      expect(lines('folded')).toEqual(folded);
      pointer('pointerout', partButton('mountainFolds'));
      expect(lines('pattern')).toEqual(pattern);
    });

    it('has a step’s arrows step back as its lines do, but for their own row', () => {
      show();
      const arrows = () => picture('step').querySelector('g[opacity]')?.getAttribute('opacity');
      expect(arrows()).toBeUndefined();
      pointer('pointerover', partButton('valleyDiagramCreases'));
      expect(arrows()).toBe(String(STEPPED_BACK));
      pointer('pointerover', partButton('arrows'));
      expect(arrows()).toBeUndefined();
    });

    it('points auxiliary creases that are hidden out where they are drawn all the same', () => {
      act(() => useSettingsStore.getState().setPaperStyleField('auxCreases.visible', false));
      show();
      pointer('pointerover', partButton('auxCreases'));
      expect(pointing()).toEqual([['step', 'auxCreases']]);
    });

    it('points nothing out for a finger, which is on nothing once it is lifted', () => {
      show();
      pointer('pointerover', partButton('edges'), { pointerType: 'touch' });
      const { target, at } = placeIn('pattern', 'edges');
      pointer('pointermove', target, { ...at, pointerType: 'touch' });
      expect(pointing()).toEqual([]);
    });
  });

  it('paints its pictures, and with the card in use again at each move of a drag', () => {
    const { frame, last } = paintedCanvases();
    show();
    press(partButton('edges'));
    const canvases = (of: string) => [...host.querySelectorAll<HTMLCanvasElement>(`${of} canvas`)];
    /** Which of them have a line in a colour. */
    const inked = (of: string, color: string) =>
      canvases(of).map((canvas) => last(canvas).some((paint) => paint.color === color));
    act(frame);
    expect(inked('[data-paper-picture]', onScreen().edges.color)).toEqual([true, true, true, true]);

    const drag = (color: string) => {
      type(field('Any other color')!, color);
      act(frame);
    };
    drag('#123456');
    drag('#234567');
    expect(cards()).toEqual(['[My Default]', 'Default', 'Diagram']);
    expect(inked('[data-paper-picture]', '#234567')).toEqual([true, true, true, true]);
    expect(inked('[data-paper-style]', '#234567')).toEqual([true, false, false]);

    // As small as it is there, the figure has heavier lines than to scale.
    const widest = (canvas: HTMLCanvasElement) =>
      Math.max(...last(canvas).map(({ width }) => width ?? 0));
    const [onCard, large] = ['[data-in-use]', '[data-paper-picture="folded"]'].map(
      (of) => canvases(of)[0]!
    );
    expect(widest(onCard!)).toBeGreaterThan(2 * widest(large!));
  });

  it('draws the row that is dragged again at each move, and no other', () => {
    show();
    press(partButton('valleyFolds'));
    // The first makes a copy of the built-in: a card more, and a name to change.
    type(field('Width')!, '2');
    drawnRow.mockClear();
    type(field('Width')!, '2.5');
    expect(partButton('valleyFolds').textContent).toContain('2.5 pt');
    expect(new Set(drawnRow.mock.calls.flat())).toEqual(new Set(['valleyFolds']));
  });

  it('shows each line on both sides of the paper', () => {
    show();
    const { front, back } = onScreen().paper;
    for (const part of ['edges', 'mountainDiagramCreases', 'arrows'] as const) {
      const sides = [...partButton(part).querySelectorAll('svg rect')];
      expect(sides.map((side) => side.getAttribute('fill'))).toEqual([back, front]);
      const [behind, over] = sides.map((side) => Number(side.getAttribute('width')));
      expect(over).toBe(behind! / 2);
      expect(lineIn(part).getAttribute('stroke')).toBe(onScreen()[part].color);
      // Over them both.
      expect(lineIn(part).previousElementSibling).toBe(sides.at(-1));
    }
  });

  it('opens with the style in use in sight, however many there are', () => {
    /** Where the card in use ends, in a strip that ends at 600. */
    let end = 900;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      return { right: this.dataset.inUse === undefined ? 600 : end } as DOMRect;
    });
    const strip = () => byRole(host, 'group', 'Paper styles');
    show();
    expect(strip().scrollLeft).toBe(339);
    act(() => root.render(null));
    end = 300;
    show();
    expect(strip().scrollLeft).toBe(0);
  });

  describe('with more styles than the strip shows', () => {
    const strip = () => byRole(host, 'group', 'Paper styles');

    beforeEach(() => {
      // Cards 100 wide, in a strip that shows 300 of them.
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement
      ) {
        if (this.dataset.paperStyle === undefined) return { left: 0, right: 300 } as DOMRect;
        const { children, scrollLeft } = this.parentElement!;
        const left = 100 * [...children].indexOf(this) - scrollLeft;
        return { left, right: left + 100 } as DOMRect;
      });
      show();
      const add = host.querySelector<HTMLElement>('[data-new-paper-style]')!;
      for (let made = 0; made < 4; made += 1) press(add);
      expect(cards()).toEqual([
        '[New style 4]',
        'New style 3',
        'New style 2',
        'New style',
        'Default',
        'Diagram',
      ]);
    });

    it('has one in sight that comes into use without a press, and leaves one that is pressed', () => {
      // The mouse stays there, and to a browser it is on that card for a while after the strip has moved.
      matching(':hover', (element) => element === card('Default').parentElement);
      // All but the edge of it is in sight.
      strip().scrollLeft = 520;
      press(card('Default'));
      expect(strip().scrollLeft).toBe(520);
      // The copy a change makes of it is the first of them.
      press(button('Kraft'));
      expect(cards()[0]).toBe('[My Default]');
      expect(strip().scrollLeft).toBe(0);
      press(button('Undo'));
      expect(cards()).toContain('[Default]');
      expect(strip().scrollLeft).toBe(339);
    });

    it('leaves one that is in sight, to the px a scroll is rounded by', () => {
      press(card('New style 2'));
      press(button('Undo'));
      // 40 px from the start of the strip, where the keyboard has a card come to.
      strip().scrollLeft = 260.4;
      press(button('Redo'));
      expect(cards()).toContain('[New style 2]');
      expect(strip().scrollLeft).toBe(260.4);
    });

    it('has the one in use in sight when it is imported once more, and not when nothing is', async () => {
      const { name, style } = useSettingsStore.getState().paperStyle.presets.at(-1)!;
      const importStyle = () => act(async () => button('Import…').click());
      strip().scrollLeft = 520;
      await importStyle();
      expect(strip().scrollLeft).toBe(520);
      const text = serializePaperStylePreset({ version: 1, name, style });
      openTextFile.mockResolvedValueOnce({ name: 'style.json', text, path: null });
      await importStyle();
      expect(cards()[0]).toBe('[New style 4]');
      expect(strip().scrollLeft).toBe(0);
    });
  });

  it('has all of a card in sight that the keyboard comes to, and leaves one that is pressed', () => {
    show();
    const brought: Element[] = [];
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
      brought.push(this);
    });
    /** Whether the keyboard is on something for a key, and not for a press on it. */
    let byKey = true;
    matching(':focus-visible', () => byKey);
    const add = host.querySelector<HTMLElement>('[data-new-paper-style]')!;
    act(() => card('Diagram').focus());
    act(() => button('More for Default').focus());
    act(() => add.focus());
    byKey = false;
    act(() => card('Diagram').focus());
    expect(brought).toEqual([card('Diagram').parentElement, card('Default').parentElement, add]);
  });

  it('says which styles are built in, and that a change makes a copy of one', () => {
    show();
    press(host.querySelector<HTMLElement>('[data-new-paper-style]')!);
    const locked = (element: Element) => element.querySelector('.lucide-lock') !== null;
    const note = 'Built in. Edits make a copy.';
    expect(cardButtons().map((pick) => [accessibleName(pick), locked(pick), pick.title])).toEqual([
      ['New style', false, 'New style'],
      ['Default', true, `Default\n${note}`],
      ['Diagram', true, `Diagram\n${note}`],
    ]);
    // Said after its name, which the title has in it.
    expect(cardButtons().map((pick) => pick.getAttribute('aria-description'))).toEqual([
      null,
      note,
      note,
    ]);
    const inspector = byRole(host, 'region', 'The style in use');
    expect(locked(inspector)).toBe(false);
    press(card('Diagram'));
    expect(locked(inspector)).toBe(true);
  });

  it('closes what is open in it on Escape before Settings closes', () => {
    show();
    press(button('Enlarge: Folded figure'));
    press(partButton('back'));
    let used = false;
    const pressEscape = () => {
      act(() => {
        used = escape!();
      });
      return used;
    };
    expect(pressEscape()).toBe(true);
    expect(partButton('back').getAttribute('aria-expanded')).toBe('false');
    expect(partOf(document.activeElement)).toBe('back');
    expect(host.querySelectorAll('[data-paper-picture]')).toHaveLength(1);
    expect(pressEscape()).toBe(true);
    expect(host.querySelectorAll('[data-paper-picture]')).toHaveLength(4);
    expect(pressEscape()).toBe(false);
  });

  it('shows one picture large, and all four again', () => {
    show();
    press(button('Enlarge: Diagram step'));
    expect(host.querySelector('[data-paper-picture]')!.getAttribute('data-paper-picture')).toBe(
      'step'
    );
    expect(host.querySelectorAll('[data-paper-picture]')).toHaveLength(1);
    press(button('Show all four: Diagram step'));
    expect(host.querySelectorAll('[data-paper-picture]')).toHaveLength(4);
  });

  it('keeps a change to a built-in in a copy, and takes it back', () => {
    show();
    press(partButton('front'));
    press(button('Kraft'));
    expect(cards()).toEqual(['[My Default]', 'Default', 'Diagram']);
    expect(button('Kraft').getAttribute('aria-pressed')).toBe('true');
    expect(field('Hex color')!.value).toBe(onScreen().paper.front.toUpperCase());
    expect(host.textContent).toContain('Changes save as you go.');

    const undo = button('Undo');
    expect(undo.getAttribute('aria-disabled')).toBe('false');
    act(() => undo.focus());
    press(undo);
    expect(cards()).toEqual(['[Default]', 'Diagram']);
    expect(undo.getAttribute('aria-disabled')).toBe('true');
    // Out of steps, the button keeps the keyboard, and does nothing.
    expect(document.activeElement).toBe(undo);
    press(undo);
    press(button('Redo'));
    expect(cards()).toEqual(['[My Default]', 'Default', 'Diagram']);
  });

  it('takes a colour that is typed as soon as it is one, and a short one once it is left', async () => {
    show();
    press(partButton('front'));
    const hex = () => field('Hex color')!;
    type(hex(), '#12345');
    expect(onScreen().paper.front).not.toBe('#123450');
    type(hex(), '#123456');
    expect(onScreen().paper.front).toBe('#123456');
    type(hex(), 'abc');
    expect(onScreen().paper.front).toBe('#123456');
    await key(hex(), 'Enter');
    expect(onScreen().paper.front).toBe('#aabbcc');
    expect(document.activeElement).not.toBe(hex());

    type(hex(), '#fff');
    await key(hex(), 'Escape');
    expect([onScreen().paper.front, hex().value]).toEqual(['#aabbcc', '#AABBCC']);
    type(hex(), 'red');
    act(() => hex().blur());
    expect(hex().value).toBe('#AABBCC');
  });

  it('swaps the sides of the paper in one step', () => {
    show();
    const { front, back } = onScreen().paper;
    press(button('Swap front and back'));
    expect(onScreen().paper).toEqual({ front: back, back: front });
    press(button('Undo'));
    expect(onScreen().paper).toEqual({ front, back });
  });

  it('gives a line a dash by its name, or one that is typed', async () => {
    show();
    press(partButton('edges'));
    await pick('Dashes', 'Other…');
    const pattern = () => field('Dash pattern')!;
    expect(document.activeElement).toBe(pattern());
    expect([pattern().value, onScreen().edges.dash]).toEqual(['6 2', [6, 2]]);
    type(pattern(), '4 1 2 1');
    await key(pattern(), 'Enter');
    expect(onScreen().edges.dash).toEqual([4, 1, 2, 1]);
    // What cannot be read as one changes nothing.
    type(pattern(), 'long, short');
    await key(pattern(), 'Enter');
    expect(onScreen().edges.dash).toEqual([4, 1, 2, 1]);
    type(pattern(), '9 9');
    await key(pattern(), 'Escape');
    expect([onScreen().edges.dash, pattern().value]).toEqual([[4, 1, 2, 1], '4 1 2 1']);

    await pick('Dashes', 'Solid');
    expect([onScreen().edges.dash, field('Dash pattern')]).toEqual([null, null]);
  });

  it('goes by a dash’s name again after an undo, or in another style', async () => {
    show();
    press(partButton('mountainDiagramCreases'));
    const list = () => byRole(host, 'combobox', 'Dashes').textContent;
    await pick('Dashes', 'Dotted');
    await pick('Dashes', 'Dashed');
    await pick('Dashes', 'Other…');
    expect([list(), field('Dash pattern')?.value]).toEqual(['Other…', '4 2']);
    press(button('Undo'));
    expect([list(), field('Dash pattern')]).toEqual(['Dotted', null]);

    await pick('Dashes', 'Other…');
    press(card('Default'));
    expect(list()).not.toBe('Other…');
    expect(field('Dash pattern')).toBeNull();
  });

  it('keeps the auxiliary creases’ pen at hand while they are hidden: a diagram draws some still', () => {
    show();
    press(partButton('auxCreases'));
    const visible = () => byRole(host, 'switch', 'Show them');
    if (visible().getAttribute('aria-checked') === 'true') press(visible());
    expect(onScreen().auxCreases.visible).toBe(false);
    expect(partButton('auxCreases').textContent).toContain('Hidden');
    expect([field('Width'), field('Erode')]).not.toContain(null);
  });

  it('has Erode go as far as the style does, and back up again once it is lowered', () => {
    act(() => useSettingsStore.getState().setPaperStyleField('erode', 0.1));
    show();
    press(partButton('auxCreases'));
    const erode = () => field('Erode')!;
    expect([erode().max, erode().value]).toEqual(['0.1', '0.1']);
    type(erode(), '0.05');
    expect([onScreen().erode, erode().max]).toEqual([0.05, '0.1']);
  });

  it('turns the light on by aiming it', async () => {
    show();
    press(partButton('light'));
    const light = byRole(host, 'switch', 'Shade folded paper');
    if (light.getAttribute('aria-checked') === 'true') press(light);
    expect(partButton('light').textContent).toContain('Off');
    await key(button(/^Light direction/u), 'ArrowRight');
    expect(onScreen().light.enabled).toBe(true);
    expect(partButton('light').textContent).toMatch(/\d+%/u);
  });

  it('takes back one control’s change at a time, though they were made one after the other', async () => {
    show();
    press(partButton('edges'));
    const { color } = onScreen().edges;
    type(field('Width')!, '2');
    type(field('Any other color')!, '#123456');
    press(button('Undo'));
    expect([onScreen().edges.width, onScreen().edges.color]).toEqual([2, color]);

    press(partButton('light'));
    const { azimuth } = onScreen().light;
    type(host.querySelector<HTMLInputElement>('input[type="range"]')!, '40');
    await key(button(/^Light direction/u), 'ArrowRight');
    expect(onScreen().light.azimuth).not.toBe(azimuth);
    press(button('Undo'));
    expect([onScreen().light.azimuth, onScreen().light.strength]).toEqual([azimuth, 0.4]);
  });

  it('makes a style that is there to be named, its paper to be coloured', async () => {
    show();
    press(host.querySelector<HTMLElement>('[data-new-paper-style]')!);
    expect(cards()).toEqual(['[New style]', 'Default', 'Diagram']);
    expect(partButton('front').getAttribute('aria-expanded')).toBe('true');
    const name = field('Style name')!;
    expect(document.activeElement).toBe(name);
    expect([name.selectionStart, name.selectionEnd]).toEqual([0, 'New style'.length]);
    type(name, '  Kraft and ink ');
    await key(name, 'Enter');
    expect(cards()).toEqual(['[Kraft and ink]', 'Default', 'Diagram']);
    // Left empty, or left with Escape, it is what it was.
    type(name, '  ');
    await key(name, 'Enter');
    type(name, 'Never');
    await key(name, 'Escape');
    expect([cards()[0], name.value]).toEqual(['[Kraft and ink]', 'Kraft and ink']);
  });

  it('gives a built-in only what can be done to it, and a style of one’s own the rest', async () => {
    show();
    await openMenuOf('Default');
    expect(rows().map((row) => row.textContent)).toEqual(['Duplicate', 'Export…']);
    await key(rows()[0]!, 'Escape');
    press(host.querySelector<HTMLElement>('[data-new-paper-style]')!);
    await openMenuOf('New style');
    expect(rows().map((row) => row.textContent)).toEqual([
      'Rename',
      'Duplicate',
      'Export…',
      'Delete',
    ]);
  });

  it('renames a style on its card, from its menu or by a double click', async () => {
    show();
    await chooseFor('Diagram', 'Duplicate');
    press(card('Default'));
    const onCard = () =>
      host.querySelector<HTMLInputElement>('[data-paper-style] input[aria-label="Style name"]');
    await chooseFor('Diagram copy', 'Rename');
    expect(document.activeElement).toBe(onCard());
    type(onCard()!, 'Ink');
    const enter = await key(onCard()!, 'Enter');
    expect([cards(), onCard()]).toEqual([['Ink', '[Default]', 'Diagram'], null]);
    // The keyboard goes on from the card, and the browser does not press it with the same key.
    expect(document.activeElement).toBe(card('Ink'));
    expect(enter.defaultPrevented).toBe(true);

    act(() => {
      card('Ink').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    expect(document.activeElement).toBe(onCard());
    await key(onCard()!, 'Escape');
    expect([cards()[0], onCard()]).toEqual(['Ink', null]);
    // A built-in has its name for good.
    act(() => {
      card('Diagram').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    expect(onCard()).toBeNull();
  });

  it('keeps a card as its style is renamed: a press on its ⋯ ends the name and opens the menu', async () => {
    show();
    press(host.querySelector<HTMLElement>('[data-new-paper-style]')!);
    const more = button('More for New style');
    type(field('Style name')!, 'Ink');
    act(() => field('Style name')!.blur());
    expect(cards()[0]).toBe('[Ink]');
    expect(button('More for Ink')).toBe(more);
  });

  it('deletes a style and leaves the keyboard on the one now in use', async () => {
    show();
    await chooseFor('Diagram', 'Duplicate');
    expect(cards()).toEqual(['[Diagram copy]', 'Default', 'Diagram']);
    await chooseFor('Diagram copy', 'Delete');
    expect(cards()).toEqual(['[Default]', 'Diagram']);
    expect(document.activeElement).toBe(card('Default'));
  });

  it('has exports use the style on screen, or one that is marked as theirs', async () => {
    show();
    await key(byRole(host, 'combobox', 'Exported pictures use'), 'Enter');
    expect(allByRole(document, 'option').map(accessibleName)).toEqual([
      'Same as on screen',
      'Default',
      'Diagram',
    ]);
    await act(async () => byRole(document, 'option', 'Diagram').click());
    expect(card('Diagram').parentElement!.textContent).toContain('For exports');
    expect(card('Default').parentElement!.textContent).not.toContain('For exports');
    expect(cards()).toEqual(['[Default]', 'Diagram']);
    await pick('Exported pictures use', 'Same as on screen');
    expect(host.textContent).not.toContain('For exports');
  });

  it('writes the style in use to a file, or any style from its card', async () => {
    saveTextFile.mockResolvedValue(null);
    show();
    await act(async () => button('Export…').click());
    await chooseFor('Diagram', 'Export…');
    expect(saveTextFile.mock.calls.map(([{ suggestedName }]) => suggestedName)).toEqual([
      'Default.json',
      'Diagram.json',
    ]);
  });
});

describe('Settings ▸ Paper on a phone', () => {
  const view = () => host.querySelector('[data-paper-picture]')!.getAttribute('data-paper-picture');
  const scroll = () => host.querySelector('[data-phone]')!.lastElementChild!;

  it('has one picture, with a tab for each, and everything else in one scroll under it', () => {
    show({ phone: true });
    expect(host.querySelectorAll('[data-paper-picture]')).toHaveLength(1);
    const tabs = byRole(host, 'group', 'Picture');
    expect(allByRole(tabs, 'button').map(accessibleName)).toEqual([
      'Pattern',
      'Simulation',
      'Folded',
      'Step',
    ]);
    press(byRole(tabs, 'button', 'Folded'));
    expect(view()).toBe('folded');
    expect(host.textContent).toContain('Designed by Brandon Wong');
    // Down the scroll: the styles, the one in use to change, and what exports use.
    for (const each of [
      byRole(host, 'group', 'Paper styles'),
      button('More for Default'),
      button('Export…'),
      partButton('light'),
      byRole(host, 'combobox', 'Exported pictures use'),
    ]) {
      expect(scroll().contains(each)).toBe(true);
    }
    expect(scroll().contains(tabs)).toBe(false);
  });

  it('opens a part under the picture, in place of the list, with the way back over it', () => {
    show({ phone: true });
    scroll().scrollTop = 420;
    press(partButton('valleyFolds'));
    expect(byRole(host, 'region', 'Valley folds').contains(button('Back'))).toBe(true);
    expect(document.activeElement).toBe(button('Back'));
    expect(host.querySelector('[data-paper-style], [data-paper-part]')).toBeNull();
    expect(view()).toBe('pattern');
    expect(queryByRole(host, 'group', 'Picture')).not.toBeNull();
    // The bar at the top of the window puts its own Back away: one of them is enough.
    expect(setOwnBack).toHaveBeenLastCalledWith(true);

    press(button('Back'));
    expect(setOwnBack).toHaveBeenLastCalledWith(false);
    expect(partOf(document.activeElement)).toBe('valleyFolds');
    expect(scroll().scrollTop).toBe(420);
  });

  it('turns to a picture that has the part that opens, where the one on show does not', () => {
    show({ phone: true });
    press(partButton('front'));
    expect(view()).toBe('simulation');
    press(button('Back'));
    press(partButton('arrows'));
    expect(view()).toBe('step');
  });

  it('starts at the top of a part, also of one picked in the picture while another is open', () => {
    show({ phone: true });
    const tops: unknown[] = [];
    scroll().scrollTo = ((options: ScrollToOptions) => tops.push(options.top)) as never;
    press(partButton('auxCreases'));
    pressIn('pattern', 'valleyFolds');
    expect(byRole(host, 'region', 'Valley folds')).not.toBeNull();
    expect(tops).toEqual([0, 0]);
  });

  it('goes back to the row where it was, though the list over it has grown', () => {
    show({ phone: true });
    let down = 300;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      return { top: this.dataset.paperPart ? down : 0 } as DOMRect;
    });
    scroll().scrollTop = 120;
    press(partButton('valleyFolds'));
    // Default became a copy, with a field for its name.
    down = 317;
    press(button('Back'));
    expect(scroll().scrollTop).toBe(137);
  });

  it('brings a field that takes the keyboard clear of it, and nothing else', async () => {
    const brought: Element[] = [];
    show({ phone: true });
    press(partButton('edges'));
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
      if (scroll().contains(this)) brought.push(this);
    });
    await pick('Dashes', 'Other…');
    // A phone's keypad of digits has no space to put between them.
    expect(field('Dash pattern')!.inputMode).toBe('');
    act(() => field('Width in points')!.focus());
    act(() => button('Back').focus());
    expect(brought).toEqual([field('Dash pattern'), field('Width in points')]);
  });

  it('goes back on Escape too, and then has no use for it', () => {
    show({ phone: true });
    press(partButton('edges'));
    let used = false;
    act(() => {
      used = escape!();
    });
    expect([used, partOf(document.activeElement)]).toEqual([true, 'edges']);
    act(() => {
      used = escape!();
    });
    expect(used).toBe(false);
  });

  it('undoes and redoes from a part’s own screen', () => {
    show({ phone: true });
    press(partButton('front'));
    const { front } = onScreen().paper;
    press(button('Kraft'));
    expect(onScreen().paper.front).not.toBe(front);
    press(button('Undo'));
    expect(onScreen().paper.front).toBe(front);
  });

  it('turns to the next picture by a swipe, which is no press on what it ends over', () => {
    show({ phone: true });
    /** Across the picture by `dx`, `dy` to one of its edges, and lifted there. */
    const drag = (dx: number, dy = 0, { clicks = true } = {}) => {
      const { target, at } = placeIn(view() as PaperPictureId, 'edges');
      const from = { clientX: at.clientX - dx, clientY: at.clientY - dy };
      const event = (type: string, where: MouseEventInit) =>
        target.dispatchEvent(new MouseEvent(type, { bubbles: true, ...where }));
      act(() => {
        event('pointerdown', from);
        event('pointerup', at);
        if (clicks) event('click', at);
      });
    };
    drag(-60);
    expect(view()).toBe('simulation');
    drag(-44);
    expect(view()).toBe('folded');
    drag(60);
    expect(view()).toBe('simulation');
    // Down more than across is no swipe.
    drag(50, 90, { clicks: false });
    expect(view()).toBe('simulation');
    expect(queryByRole(host, 'button', 'Back')).toBeNull();
    // Nor is a press, which opens what it is on.
    drag(-4);
    expect(view()).toBe('simulation');
    expect(queryByRole(host, 'button', 'Back')).not.toBeNull();
  });

  it('stops at the last picture', () => {
    show({ phone: true });
    press(byRole(byRole(host, 'group', 'Picture'), 'button', 'Step'));
    const tile = host.querySelector('[data-paper-picture]')!;
    act(() => {
      tile.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 200 }));
      tile.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 100 }));
    });
    expect(view()).toBe('step');
  });

  it('has one ⋯, beside the name of the style in use, and no Rename: the name is a field', async () => {
    show({ phone: true });
    press(host.querySelector<HTMLElement>('[data-new-paper-style]')!);
    expect(cards()).toEqual(['[New style]', 'Default', 'Diagram']);
    // No keyboard comes up over it: its card has the focus.
    expect(document.activeElement).toBe(card('New style'));
    expect(field('Style name')!.value).toBe('New style');
    expect(
      allByRole(host, 'button').filter((each) => /^More for/u.test(accessibleName(each)))
    ).toHaveLength(1);
    await openMenuOf('New style');
    expect(rows().map((row) => row.textContent)).toEqual(['Duplicate', 'Delete']);
    await act(async () => rows()[1]!.click());
    await settle();
    expect(cards()).toEqual(['[Default]', 'Diagram']);
    expect(document.activeElement).toBe(card('Default'));
  });
});
