/**
 * A recorded diagram on a canvas (`recordedDiagram.ts`): which step shows, how
 * far it is folded, how it is turned and how far its layers are open, and the
 * way from one of those to another. It knows nothing of the page around it,
 * which asks it for what is next and is told when anything has changed.
 *
 * Used by the page a diagram is exported as and by the app alike, so it takes
 * in no React, no store, no fold engine and no words
 * (`implementation-plans/diagram-web-page-export.md`).
 */
import { easeInOutSine } from '../../lib/foldMotion/foldPlayback';
import type { Hex } from '../../lib/paper/paperStyle';
import type { SpreadKeep, SpreadKind } from '../../cp-workspace/folded/foldedLayerSpread';
import { DiagramStage } from './diagramStage';
import { isStacked, pointedTo, type LayerWay } from './layerWays';
import { startingWay } from './openedPapers';
import { coloredSide, type PaperSide } from './paperFills';
import { PlayerClock, type ClockTrack } from './playerClock';
import {
  AUTHORS_VIEW,
  betweenViews,
  isAuthorsView,
  isFromBehind,
  turnedBy,
  unwound,
  zoomedBy,
  type PlayerView,
} from './playerView';
import type { PlanePoint, RecordedDiagram, RecordedStep } from './recordedDiagram';
import { isTouched, StageFilm, type StagePass, type StageState } from './stageFilm';
import { StagePictures } from './stagePictures';
import { LEAD_MS, TAIL_MS, type StepMotion, type StepTimeline } from './stepTimeline';

export interface DiagramPlayerOptions {
  /** The color behind the model, as `#rrggbb`. */
  background: Hex;
  /** Whether nothing is to move but what is asked to. */
  isStill: () => boolean;
  /** Called at once as another step comes up, and after every frame that is drawn. */
  onChange: () => void;
}

/** How the layers of what shows are, for a control. */
export interface PlayerLayers {
  way: LayerWay;
  apart: number;
  /** Whether any of its paper lies on other paper. */
  canOpen: boolean;
}

const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));

/** As far as a slider has to be for it to be seen which way layers open. */
const SEEN_APART = 0.35;
const LEAST_APART = 0.05;

/** What is left of a fold is made in this long as the next step is asked for: at least, and for a whole one. */
const FINISH_MS = { least: 120, whole: 480 };
const JOIN_MS = 380;
const FADE_MS = 260;
const FAR_FADE_MS = 200;
const UNFOLD_MS = 520;
const TURN_MS = 520;
/** How long a fold half made takes to its nearer end, for its layers to be opened there. */
const SETTLE_MS = 350;
/** For how long nothing may change before the author's pictures are made as fine as they show. */
const REST_MS = 150;

const WAIT_MS = {
  /** Before a turn of the model is made, as it comes up. */
  turn: 250,
  /** Before a step that is repeated is folded, and again once it is. */
  read: 1300,
  done: 1000,
  /** Between two folds of a step, and before one that is folded again. */
  between: 170,
  again: 650,
  /** Between the two pictures of a step that has nothing between them. */
  jump: 1500,
};

export class DiagramPlayer {
  private state: StageState;
  private readonly film: StageFilm;
  private readonly pictures: StagePictures;
  private readonly stage: DiagramStage;
  private readonly clock: PlayerClock;
  private readonly folding: ClockTrack;
  private readonly turning: ClockTrack;
  private readonly resting: ClockTrack;
  private readonly side: PaperSide;
  /** The step it is on its way to. */
  private heading: number | null = null;
  private playing = false;
  private repeating = false;
  private speed = 1;
  private settling = false;
  private drawn = true;
  /** Each kind of spread as the reader last had it. */
  private readonly lastWays = new Map<SpreadKind, LayerWay>();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly diagram: RecordedDiagram,
    private readonly options: DiagramPlayerOptions
  ) {
    const { style } = diagram;
    this.side = coloredSide(style.paper);
    this.state = {
      step: 0,
      folded: 0,
      pass: null,
      view: AUTHORS_VIEW,
      way: null,
      apart: null,
      style,
      background: options.background,
      covered: 0,
    };
    this.clock = new PlayerClock(this.drawFrame);
    this.folding = this.clock.track();
    this.turning = this.clock.track();
    this.resting = this.clock.track();
    this.film = new StageFilm(diagram);
    this.pictures = new StagePictures(
      diagram.steps,
      (step) => this.film.pictureScale(step, this.stage.size),
      () => this.clock.ask()
    );
    this.stage = new DiagramStage(canvas, this.film, this.pictures, () => this.clock.ask());
    this.drawn = this.stage.canDraw;
  }

  dispose(): void {
    this.stop();
    this.clock.dispose();
    this.pictures.dispose();
    this.stage.dispose();
  }

  // -------------------------------------------------------------------------
  // What shows

  get step(): number {
    return this.state.step;
  }

  /** The step that it is on its way to, or else the one that shows. */
  get goal(): number {
    return this.heading ?? this.step;
  }

  /** False while it is on its way to a step, which shows before it is there. */
  get hasArrived(): boolean {
    return this.heading === null;
  }

  get folded(): number {
    return this.state.folded;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  get isRepeating(): boolean {
    return this.repeating;
  }

  get pace(): number {
    return this.speed;
  }

  /** False where the step could not be drawn: a picture of it is to be shown in place of the canvas. */
  get isDrawn(): boolean {
    return this.drawn;
  }

  /** What can be done with the step that shows. */
  get motion(): StepMotion {
    return this.drawn ? this.timeline.motion : 'picture';
  }

  get timeline(): StepTimeline {
    return this.film.timelines[this.state.step]!;
  }

  get canTurn(): boolean {
    return this.drawn && this.film.canTurn(this.state.step);
  }

  get isAuthorsView(): boolean {
    return isAuthorsView(this.state.view);
  }

  /** Null where nothing is known of them, or there is no paper. */
  get layers(): PlayerLayers | null {
    const asked = this.drawn ? this.film.layersIn(this.state) : null;
    if (!asked) return null;
    // A picture can have them further apart than a reader can take them.
    const apart = Math.min(1, asked.apart);
    return { way: asked.way, apart, canOpen: isStacked(asked.layers) };
  }

  /** Whether the reader has the layers some way of their own. */
  get hasOwnLayers(): boolean {
    return isTouched(this.state);
  }

  /** The canvas is this large, in its own pixels. */
  resize(width: number, height: number): void {
    const { canvas } = this;
    if (canvas.width === width && canvas.height === height) return;
    canvas.width = width;
    canvas.height = height;
    this.keepNear();
    // It was emptied by that, and is to be seen in this very frame.
    this.drawFrame();
  }

  /** Something lies over this many of the canvas's pixels, on its right: the model keeps clear of it. */
  setCovered(covered: number): void {
    this.set({ covered });
  }

  /** The side of the paper that has a color in another one, and what is behind it all. */
  setColors(paper: Hex, background: Hex): void {
    const { style } = this.diagram;
    this.set({ style: { ...style, paper: { ...style.paper, [this.side]: paper } }, background });
    this.keepNear();
  }

  // -------------------------------------------------------------------------
  // From step to step

  /** At once, with nothing in between. */
  showAt(step: number, folded: number): void {
    this.stop();
    this.turning.stop();
    this.set({ view: AUTHORS_VIEW });
    this.arrive(step, folded);
  }

  /** The next step is on its way from the end of this one, which is folded first. */
  next(): Promise<void> {
    return this.goTo(this.goal + 1);
  }

  previous(): Promise<void> {
    return this.goTo(this.goal - 1);
  }

  async goTo(to: number): Promise<void> {
    if (!this.diagram.steps[to] || to === this.goal) return;
    const { heading } = this;
    this.stop();
    // Asked for again before it was there: it is there now, and on its way to the one after it.
    if (heading !== null) this.arrive(heading, 0);
    const from = this.step;
    this.heading = to;
    // There is something to see on the way only between two that are side by side.
    const passes = Math.abs(to - from) === 1 && this.drawn && !this.options.isStill();
    if (!(await (passes ? this.passTo(to) : this.cutTo(to)))) return;
    this.heading = null;
    this.clock.ask();
    await this.begin(to > from);
  }

  /** False when something else has begun before it was there. */
  private async cutTo(to: number): Promise<boolean> {
    const { step: from, folded } = this.state;
    this.turning.stop();
    this.set({ view: AUTHORS_VIEW });
    if (!this.options.isStill()) return this.passWith(FAR_FADE_MS, to, 0, fadesFrom(from, folded));
    this.arrive(to, 0);
    return true;
  }

  private async passTo(to: number): Promise<boolean> {
    const from = this.step;
    const ahead = to > from;
    const [early, late] = ahead ? [from, to] : [to, from];
    const home = unwound(this.state.view);
    this.turning.stop();
    const settle = (share: number) =>
      this.set({ view: betweenViews(home, AUTHORS_VIEW, easeInOutSine(share)) });
    // On: what is left of this fold is made first. Back: the next one's paper unfolds again.
    const folds = ahead && this.timeline.motion === 'moves' && this.folded < 1;
    if (folds) {
      const left = 1 - this.folded;
      if (!(await this.fold(1, FINISH_MS.least + FINISH_MS.whole * left, settle))) return false;
    }
    const { motion } = this.film.timelines[to]!;
    const folded = !ahead && motion === 'moves' ? 1 : 0;
    const joins =
      !this.diagram.steps[late]!.apart && [early, late].every((k) => this.film.canTurn(k));
    const passAt = joins ? joinsAt(early, ahead) : fadesFrom(from, this.folded);
    const turnsHome = (share: number) => !folds && settle(share);
    if (!(await this.passWith(joins ? JOIN_MS : FADE_MS, to, folded, passAt, turnsHome)))
      return false;
    this.set({ view: AUTHORS_VIEW });
    return ahead || motion !== 'moves' || this.fold(0, UNFOLD_MS);
  }

  /** The step comes up, and what was there goes. */
  private async passWith(
    ms: number,
    step: number,
    folded: number,
    passAt: (share: number) => StagePass,
    each: (share: number) => void = () => undefined
  ): Promise<boolean> {
    this.arrive(step, folded, passAt(0));
    const done = await this.folding.run(ms, (share) => {
      this.set({ pass: passAt(share) });
      each(share);
    });
    if (done) this.endPass();
    return done;
  }

  private endPass(): void {
    if (!this.state.pass) return;
    this.set({ pass: null });
    this.keepNear();
  }

  private arrive(step: number, folded: number, pass: StagePass | null = null): void {
    this.set({ step, folded, pass });
    this.keepNear();
    this.options.onChange();
  }

  /** What a step does of itself as it comes up: a turn has nothing to read, and is made. */
  private async begin(ahead: boolean): Promise<void> {
    if (this.motion !== 'moves' && this.motion !== 'jumps') return;
    const turnsNow = ahead && this.stepNow.isTurn && !this.options.isStill();
    if (!turnsNow && !this.repeating) return;
    if (await this.wait(turnsNow ? WAIT_MS.turn : WAIT_MS.read)) await this.play();
  }

  // -------------------------------------------------------------------------
  // Folding it

  /** As the reader's own hand has it. */
  setFolded(folded: number): void {
    this.stop();
    this.set({ folded: clamp(folded) });
  }

  /** To how it is before the step or after it. */
  async foldTo(goal: 0 | 1): Promise<void> {
    this.stop();
    if (this.motion === 'jumps' || this.options.isStill()) this.set({ folded: goal });
    else await this.fold(goal, 200 + 500 * Math.abs(goal - this.folded));
  }

  pause(): void {
    this.stop();
    this.clock.ask();
  }

  async play(): Promise<void> {
    this.stop();
    this.playing = true;
    this.clock.ask();
    const isDone = this.motion === 'jumps' ? await this.playJumps() : await this.playFolds();
    if (!isDone) return;
    this.playing = false;
    this.clock.ask();
  }

  setRepeating(repeating: boolean): void {
    this.repeating = repeating;
    if (repeating && !this.playing) void this.play();
    else this.clock.ask();
  }

  setPace(pace: number): void {
    this.speed = pace;
    this.clock.ask();
  }

  private async playJumps(): Promise<boolean> {
    do {
      if (!(await this.wait(WAIT_MS.jump))) return false;
      this.set({ folded: this.folded < 0.5 ? 1 : 0 });
    } while (this.repeating);
    return true;
  }

  private async playFolds(): Promise<boolean> {
    if (this.folded > 0.995) {
      this.set({ folded: 0 });
      if (!(await this.wait(WAIT_MS.again))) return false;
    }
    while (await this.playOnce()) {
      if (!this.repeating) return true;
      if (!(await this.wait(WAIT_MS.done))) return false;
      this.set({ folded: 0 });
      if (!(await this.wait(WAIT_MS.read))) return false;
    }
    return false;
  }

  private async playOnce(): Promise<boolean> {
    const { lead, tail, legs } = this.timeline;
    const { folded } = this;
    const pace = () => this.speed;
    const play = (goal: number, ms: number) => this.fold(goal, ms, undefined, pace);
    if (folded < lead && !(await play(lead, LEAD_MS * (1 - folded / lead)))) return false;
    for (const [k, { from, to, ms }] of legs.entries()) {
      if (this.folded >= to - 1e-6) continue;
      const waits = k > 0 && this.folded <= from + 1e-6;
      if (waits && !(await this.wait(WAIT_MS.between, pace))) return false;
      if (!(await play(to, (ms * (to - this.folded)) / (to - from)))) return false;
    }
    return tail === 0 || this.folded >= 1 || play(1, (TAIL_MS * (1 - this.folded)) / tail);
  }

  private fold(
    goal: number,
    ms: number,
    each: (share: number) => void = () => undefined,
    pace?: () => number
  ): Promise<boolean> {
    const from = this.folded;
    const foldAt = (share: number) => {
      this.set({ folded: from + (goal - from) * easeInOutSine(share) });
      each(share);
    };
    return this.folding.run(ms, foldAt, pace);
  }

  private wait(ms: number, pace?: () => number): Promise<boolean> {
    return this.folding.run(ms, () => undefined, pace);
  }

  /** Whatever is under way is over, where it is. */
  private stop(): void {
    this.playing = false;
    this.settling = false;
    this.heading = null;
    this.folding.stop();
    this.endPass();
  }

  // -------------------------------------------------------------------------
  // Turning it

  /** By the reader's own hand, in radians. */
  turnBy(yaw: number, pitch: number): void {
    this.turning.stop();
    this.set({ view: turnedBy(this.state.view, yaw, pitch) });
  }

  /** About a point, in the canvas's pixels from its top left corner. */
  zoomBy(by: number, x: number, y: number): void {
    this.turning.stop();
    const { width, height } = this.canvas;
    const middle = (width - this.state.covered) / 2;
    this.set({ view: zoomedBy(this.state.view, by, x - middle, y - height / 2) });
  }

  slideBy(x: number, y: number): void {
    const { view } = this.state;
    if (view.zoom > 1) this.set({ view: { ...view, x: view.x + x, y: view.y + y } });
  }

  turnOver(): void {
    const { view } = this.state;
    this.turnTo({ ...view, yaw: isFromBehind(view) ? 0 : Math.PI, pitch: 0 });
  }

  resetView(): void {
    this.turnTo(AUTHORS_VIEW);
  }

  private turnTo(goal: PlayerView): void {
    const from = unwound(this.state.view);
    void this.turning.run(this.options.isStill() ? 0 : TURN_MS, (share) =>
      this.set({ view: betweenViews(from, goal, easeInOutSine(share)) })
    );
  }

  // -------------------------------------------------------------------------
  // Its layers

  setApart(apart: number): void {
    if (!this.layers) return;
    this.toRest();
    this.set({ apart: clamp(apart) });
  }

  setLayerKind(kind: SpreadKind): void {
    const asked = this.film.layersIn(this.state);
    if (!asked || asked.way.kind === kind) return;
    this.lastWays.set(asked.way.kind, asked.way);
    this.setWay(this.lastWays.get(kind) ?? startingWay(kind, asked));
  }

  setKeep(keep: SpreadKeep): void {
    const { layers } = this;
    if (layers) this.setWay({ ...layers.way, keep });
  }

  /** The pad is pointed at a place, 1 from its middle at its rim. */
  pointLayers(at: PlanePoint): void {
    const { layers } = this;
    if (layers) this.setWay(pointedTo(layers.way, at));
  }

  /** As the author of each step has them. */
  resetLayers(): void {
    this.lastWays.clear();
    this.set({ way: null, apart: null });
  }

  private setWay(way: LayerWay): void {
    const isFlat = (this.layers?.apart ?? 0) < LEAST_APART;
    this.toRest();
    this.set({ way, ...(isFlat && { apart: SEEN_APART }) });
  }

  /** Layers open where the paper lies still, so a fold half made goes to its nearer end to show them. */
  private toRest(): void {
    if (this.settling || this.stepNow.isTurn) return;
    const { folded } = this;
    if (this.motion !== 'moves' || folded === 0 || folded === 1) {
      if (this.playing) this.stop();
      return;
    }
    this.stop();
    this.settling = true;
    void this.fold(folded < 0.5 ? 0 : 1, SETTLE_MS).then((done) => {
      if (done) this.settling = false;
    });
  }

  // -------------------------------------------------------------------------

  private get stepNow(): RecordedStep {
    return this.diagram.steps[this.step]!;
  }

  private set(change: Partial<StageState>): void {
    this.state = { ...this.state, ...change };
    this.clock.ask();
  }

  private keepNear(): void {
    const { step, pass, style } = this.state;
    const last = this.diagram.steps.length - 1;
    const going = pass?.kind === 'fades' ? pass.from : step;
    // The last is the model itself, which a page shows before the first.
    const near = [step - 1, step, step + 1, going, last].filter((k) => k >= 0 && k <= last);
    const steps = new Set(near);
    this.pictures.want(steps, { side: this.side, color: style.paper[this.side] });
    this.stage.keep(steps);
  }

  private readonly drawFrame = (): void => {
    this.drawn = false;
    this.resting.stop();
    try {
      this.drawn = this.stage.draw(this.state);
      if (this.stage.isCoarse) void this.sharpenAtRest();
    } finally {
      this.options.onChange();
    }
  };

  private async sharpenAtRest(): Promise<void> {
    if (await this.resting.run(REST_MS, () => undefined)) this.stage.sharpen();
  }
}

const joinsAt =
  (early: number, ahead: boolean) =>
  (share: number): StagePass => ({ kind: 'joins', early, share: ahead ? share : 1 - share });

const fadesFrom =
  (from: number, folded: number) =>
  (share: number): StagePass => ({ kind: 'fades', from, folded, share });
