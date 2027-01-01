/**
 * A recorded diagram as a page: a cover, then one step at a time, with the strip
 * of steps above it and what folds it below. The parts are beside this file, and
 * the player says when anything has changed; here they are wired to each other.
 */
import type { Hex } from '../../../lib/paper/paperStyle';
import { onDensityChange } from '../../../lib/screenDensity';
import { DiagramPlayer } from '../../player/diagramPlayer';
import { coloredSide } from '../../player/paperFills';
import { cover } from './cover';
import styles from './diagramPage.module.css';
import { button, make, mark } from './element';
import { foldSlider } from './foldSlider';
import { KEEPS_NOTHING, keptPlace, type KeptPlace } from './keptPlace';
import { layerPanel } from './layerPanel';
import { modelView } from './modelView';
import { pageColors } from './pageColors';
import { COVER, type PageData } from './pageData';
import { pageHeader } from './pageHeader';
import { listenForKeys } from './pageKeys';
import type { PagePreview } from './pagePreview';
import { fillIn } from './pageWords';
import { paperPicker } from './paperPicker';
import { patternSwitch } from './patternSwitch';
import { patternView } from './patternView';
import { screenRatio } from './screenRatio';
import { stepButtons } from './stepButtons';
import { stepPictures } from './stepPictures';
import { stepStrip, type StripCard } from './stepStrip';
import { stepWords } from './stepWords';
import { viewPanel } from './viewPanel';

interface PageStep {
  words: string;
  /** Its own; null for a turn of the model. */
  number: number | null;
  /** Its own, or for a turn that of the step before. */
  near: number;
  isTurn: boolean;
}

export class DiagramPage {
  readonly element = make('div', { class: styles.page });
  private readonly steps: readonly PageStep[];
  private readonly total: number;
  private readonly kept: KeptPlace;
  private readonly player: DiagramPlayer;
  private readonly pictureOf: ReturnType<typeof stepPictures>;
  private readonly parts: ReturnType<DiagramPage['makeParts']>;
  private readonly other: Hex;
  private color: Hex;
  private isAtCover = true;
  private hasPattern = false;
  private isSwapped = false;
  /** What the page says at the moment. */
  private told: { place: number; isDrawn: boolean } | null = null;

  /** It fills `host`. `pictures` are the steps' small ones, as addresses. */
  constructor(
    host: HTMLElement,
    private readonly data: PageData,
    pictures: readonly (string | null)[],
    private readonly preview: PagePreview | null = null
  ) {
    const { diagram, cover: about } = data;
    this.steps = pageSteps(data);
    this.total = Math.max(...this.steps.map(({ near }) => near));
    this.kept = preview ? KEEPS_NOTHING : keptPlace(`${about.title}/${this.steps.length}`);

    const { paper } = diagram.style;
    const side = coloredSide(paper);
    this.color = paper[side];
    this.other = paper[side === 'front' ? 'back' : 'front'];
    this.pictureOf = stepPictures(pictures, { side, drawn: this.color });

    const canvas = make('canvas');
    this.player = new DiagramPlayer(canvas, diagram, {
      background: pageColors(this.color, this.other).field,
      isStill,
      onChange: () => this.follow(),
    });
    this.parts = this.makeParts(canvas);
    host.append(this.element);
    this.paint(this.color);
    this.listen();
    const start = preview ? preview.place : this.placeAsked();
    this.isAtCover = start === COVER;
    this.player.showAt(this.isAtCover ? this.last : start, this.isAtCover ? 1 : 0);
    if (preview?.hasPattern) this.showPattern(true);
  }

  private get last(): number {
    return this.steps.length - 1;
  }

  private makeParts(canvas: HTMLCanvasElement) {
    const { player, steps, kept } = this;
    const { words, cover: about, diagram } = this.data;
    const front = cover(about, words);
    const header = pageHeader(about.title, words, {
      onTitle: () => this.go(COVER),
      onView: () => panel.toggle(),
    });
    const cards: StripCard[] = steps.map(({ number, isTurn }, place) => ({
      place,
      kind: isTurn ? 'turn' : 'step',
      label: this.nameOf(place),
      number: diagram.script.hidesNumbers ? null : number,
    }));
    const strip = stepStrip(
      [{ place: COVER, kind: 'cover', label: about.title, number: null }, ...cards],
      words.steps,
      { isStill, onPick: (place) => this.go(place) }
    );
    const model = modelView(canvas, player, words, {
      hasTurned: kept.hasTurned(),
      onTurn: () => kept.turned(),
    });
    const hasPatterns = diagram.steps.some(({ read }) => read.pattern);
    const pattern = patternView(words);
    const toggle = hasPatterns
      ? patternSwitch(words.pattern, () => this.showPattern(!this.hasPattern))
      : null;
    const swap = button({ class: styles.swap, 'aria-label': words.swap }, () =>
      this.swap(!this.isSwapped)
    );
    const layers = layerPanel(player, words);
    const paper = paperPicker(this.color, words, (color) => this.paint(color));
    const panel = viewPanel(words, [toggle?.element ?? null, paper, layers.element], {
      opener: header.view,
      isStill,
      onChange: () => this.arrange(),
    });
    const sentences = stepWords(steps.map((step) => step.words));
    const slider = foldSlider(player, words);
    const buttons = stepButtons(words, {
      onPrevious: () => this.previous(),
      onNext: () => this.next(),
    });

    this.element.append(
      header.element,
      strip.element,
      make(
        'main',
        { class: styles.stage },
        placed(front, styles.cover!),
        placed(model.element, styles.model!),
        placed(pattern.element, styles.pattern!),
        swap
      ),
      make(
        'footer',
        { class: styles.controls },
        placed(sentences.element, styles.words!),
        placed(slider.element, styles.slider!),
        placed(buttons.previous, styles.previous!),
        placed(buttons.next, styles.next!)
      ),
      placed(panel.element, styles.side!)
    );
    return {
      ...{ front, header, strip, model, pattern, toggle, swap },
      ...{ panel, layers, sentences, slider, buttons },
    };
  }

  private listen(): void {
    const { player, parts } = this;
    new ResizeObserver(() => this.fit()).observe(parts.model.element);
    onDensityChange(() => this.fit());
    if (!this.preview) {
      window.addEventListener('hashchange', () => this.go(this.placeAsked()));
    }
    const atStep = (act: () => void) => () => (this.isAtCover ? false : act());
    listenForKeys({
      next: (isHeld) => this.next(isHeld),
      previous: atStep(() => this.previous()),
      togglePlay: atStep(() => parts.slider.togglePlay()),
      turnOver: atStep(() => player.turnOver()),
      togglePattern: atStep(() => this.showPattern(!this.hasPattern)),
      resetView: atStep(() => player.resetView()),
      toggleView: atStep(() => parts.panel.toggle()),
      close: () => parts.panel.closeDrawer(),
    });
  }

  // -------------------------------------------------------------------------
  // From place to place

  private go(place: number): void {
    const { player } = this;
    if (place === COVER) {
      if (this.isAtCover) return;
      this.isAtCover = true;
      return player.showAt(this.last, 1);
    }
    // The cover has the last step behind it, folded.
    const isThere = this.isAtCover && place === player.step;
    this.isAtCover = false;
    if (isThere) player.showAt(place, 0);
    else void player.goTo(place);
  }

  /** From the last step it is the cover again: to whoever asks for it once more, and not by a key that is held. */
  private next(isHeld = false): void {
    const { player, kept } = this;
    if (!this.isAtCover && player.goal !== this.last) return void player.next();
    if (isHeld) return;
    if (this.isAtCover) return this.go(this.placeKept() ?? 0);
    if (!player.hasArrived) return;
    kept.forget();
    this.go(COVER);
  }

  private previous(): void {
    if (this.player.goal === 0) this.go(COVER);
    else void this.player.previous();
  }

  private placeKept(): number | null {
    const place = this.kept.recall();
    return place !== null && place <= this.last ? place : null;
  }

  private placeAsked(): number {
    const asked = this.kept.asked();
    return asked === null ? COVER : this.steps.findIndex(({ number }) => number === asked);
  }

  // -------------------------------------------------------------------------
  // What it says

  private readonly follow = (): void => {
    const { player, parts, told } = this;
    const place = this.isAtCover ? COVER : player.step;
    const { isDrawn } = player;
    if (told?.place !== place || told.isDrawn !== isDrawn) {
      this.told = { place, isDrawn };
      this.tell(place);
    }
    parts.slider.follow();
    parts.model.follow();
    if (parts.panel.isOpen) parts.layers.follow();
  };

  private tell(place: number): void {
    const { player, parts, kept } = this;
    const { words, cover: about } = this.data;
    const isCover = place === COVER;
    const step = isCover ? null : this.steps[place]!;
    this.element.dataset.place = isCover ? 'cover' : String(place);
    parts.header.show(step && fillIn(words.stepOf, { number: step.near, total: this.total }));
    parts.strip.show(place);
    parts.model.show({
      label: step ? this.nameOf(place) : about.title,
      picture: this.pictureOf(player.step, this.color),
      isCover,
    });
    if (step) this.showWords(place);
    parts.slider.show();
    parts.pattern.show(this.data.diagram.steps[player.step]!.read.pattern ?? null);
    const was = this.placeKept();
    parts.buttons.show(
      !isCover
        ? place === this.last
          ? words.startOver
          : words.next
        : was === null
          ? words.start
          : fillIn(words.continueFrom, { number: this.steps[was]!.near })
    );
    parts.panel.setUsed(!isCover);
    this.arrange();
    kept.arriveAt(step && { place, number: step.near });
  }

  private showWords(place: number): void {
    const { words, number, isTurn } = this.steps[place]!;
    const symbol = isTurn ? this.pictureOf(place, this.color) : null;
    const isNumbered = !this.data.diagram.script.hidesNumbers;
    this.parts.sentences.show({ words, number: symbol ?? (isNumbered ? number : null) });
  }

  /** A step as it is told of where it is not seen. */
  private nameOf(place: number): string {
    const { words: own, number } = this.steps[place]!;
    const { words } = this.data;
    if (number === null) return own;
    return fillIn(own === '' ? words.step : words.stepWords, { number, words: own });
  }

  private paint(color: Hex): void {
    const { element, player, parts } = this;
    this.color = color;
    const colors = pageColors(color, this.other);
    for (const [name, value] of Object.entries(colors)) {
      element.style.setProperty(`--${name}`, value);
    }
    player.setColors(color, colors.field);
    parts.strip.draw((place) => this.pictureOf(place === COVER ? this.last : place, color));
    // A picture in place of what cannot be drawn is in that color too.
    this.told = null;
  }

  // -------------------------------------------------------------------------
  // Where it all is

  private showPattern(isShown: boolean): void {
    const { toggle } = this.parts;
    // Its author may have left it out.
    if (!toggle) return;
    this.hasPattern = isShown;
    toggle.show(isShown);
    this.swap(false);
  }

  private swap(isSwapped: boolean): void {
    this.isSwapped = isSwapped;
    this.arrange();
  }

  /** Shows what is to be seen, and tells the parts on the stage what lies over them. */
  private arrange(): void {
    const { element, parts, isAtCover } = this;
    // What a drawer changes is the model, so that is the one to be seen.
    if (parts.panel.isOpen && parts.panel.over > 0) this.isSwapped = false;
    const isPattern = this.hasPattern && !isAtCover;
    parts.front.hidden = !isAtCover;
    parts.pattern.element.hidden = !isPattern;
    parts.swap.hidden = !isPattern;
    mark(
      element,
      'view',
      isAtCover ? 'cover' : !isPattern ? 'model' : this.isSwapped ? 'swapped' : 'both'
    );
    mark(element, 'pattern', this.hasPattern);
    mark(element, 'panel', parts.panel.isOpen);
    for (const one of [parts.sentences, parts.slider]) one.element.hidden = isAtCover;
    parts.buttons.previous.hidden = isAtCover;
    this.fit();
  }

  /** As many pixels as there is room for, and how many of them are under something. */
  private fit(): void {
    const { parts, player } = this;
    const { clientWidth, clientHeight } = parts.model.element;
    if (clientWidth === 0 || clientHeight === 0) return;
    const ratio = screenRatio();
    const page = this.element.getBoundingClientRect();
    const drawerFrom = page.right - parts.panel.over;
    const corner = this.cornerPicture();
    const { right } = parts.model.element.getBoundingClientRect();
    const under = Math.max(!this.isSwapped && corner ? corner.width : 0, right - drawerFrom, 0);
    parts.model.setRoom(clientWidth, under > 0);
    parts.pattern.setCorner(this.isSwapped ? corner : null);
    player.setCovered(under * ratio);
    player.resize(Math.round(clientWidth * ratio), Math.round(clientHeight * ratio));
  }

  /**
   * On a small screen the model or the crease pattern is a small picture in the
   * corner of the other, under the button that swaps them: how much of that
   * corner it takes.
   */
  private cornerPicture(): { width: number; height: number } | null {
    const { swap } = this.parts;
    if (swap.offsetWidth === 0) return null;
    const stage = swap.parentElement!.getBoundingClientRect();
    const { left, top } = swap.getBoundingClientRect();
    return { width: stage.right - left, height: stage.bottom - top };
  }
}

const isStill = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** An element that the page has a place for. */
function placed(element: HTMLElement, place: string): HTMLElement {
  element.classList.add(place);
  return element;
}

function pageSteps({ diagram: { script, steps } }: PageData): PageStep[] {
  const numbers = script.steps.map(({ number }) => number);
  let near = numbers.find((number) => number !== null) ?? 1;
  return steps.map(({ read, isTurn }, k) => {
    const number = numbers[k] ?? null;
    near = number ?? near;
    return { words: read.words, number, near, isTurn };
  });
}
