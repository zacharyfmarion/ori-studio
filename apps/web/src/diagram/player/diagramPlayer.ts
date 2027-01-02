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
import { FOLD_VIDEO_BETWEEN_MS, FOLD_VIDEO_PASS_MS } from '../../fold/video/foldVideoPlan';
import { easeInOutSine } from '../../lib/foldMotion/foldPlayback';
import type { Hex } from '../../lib/paper/paperStyle';
import type { SpreadKind } from '../../cp-workspace/folded/foldedLayerSpread';
import { DiagramStage } from './diagramStage';
import { apartOf, isStacked, pointedTo, STARTS, type AffineWay, type LayerWay } from './layerWays';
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
import {
  AS_DRAWN,
  StageFilm,
  type OpenedSteps,
  type ReaderLayers,
  type StagePass,
  type StageState,
} from './stageFilm';
import { StagePictures } from './stagePictures';
import { stepParts, type StepMotion, type StepTimeline } from './stepTimeline';

export interface DiagramPlayerOptions {
  /** The color behind the model, as `#rrggbb`. */
  background: Hex;
  /** Whether nothing is to move but what is asked to. */
  isStill: () => boolean;
  /** Called at once as another step comes up, and after every frame that is drawn. */
  onChange: () => void;
}

/** How the layers of what shows are, for a control. */
export interface PlayerLayers extends ReaderLayers {
  /** Whether any of its paper lies on other paper. */
  canOpen: boolean;
}

const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));

/** A step that is gone straight to comes up over the one that was there in this long. */
const CUT_MS = 160;
const TURN_MS = 416;
/** How long a fold half made takes to its nearer end, for its layers to be opened there. */
const SETTLE_MS = 280;
/** For how long nothing may change before the author's pictures are made as fine as they show. */
const REST_MS = 150;

const WAIT_MS = {
  /** Before a turn of the model is made, as it comes up. */
  turn: 250,
  /** Before a step that is repeated is folded, and again once it is. */
  read: 1300,
  done: 1000,
  /** Before one that is folded again. */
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
  /** The end of the step that its paper is on its way to by itself. */
  private bound: 0 | 1 | null = null;
  private playing = false;
  private repeating = false;
  private foldRate = 1;
  private settling = false;
  private drawn = true;
  /** The steps whose layers the reader has their own way. */
  private opened: OpenedSteps = AS_DRAWN;
  /** Each kind of spread as the reader last had it open on each step. */
  private readonly lastOpen = new Map<number, Map<SpreadKind, ReaderLayers>>();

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
      opened: this.opened,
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

  /** Whether its paper moves by itself, or is about to. */
  get isPlaying(): boolean {
    return this.playing || this.bound !== null;
  }

  get isRepeating(): boolean {
    return this.repeating;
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

  /** Whether it is another before its fold than after it. */
  private get canFold(): boolean {
    return this.motion === 'moves' || this.motion === 'jumps';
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

  /** Whether the reader has the layers of this step some way of their own. */
  get hasOwnLayers(): boolean {
    return this.opened.has(this.step);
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

  /** At once, with nothing in between. `asDrawn` has its layers as its author does, whatever the reader has done with them. */
  showAt(step: number, folded: number, { asDrawn = false } = {}): void {
    this.stop();
    this.turning.stop();
    this.set({ view: AUTHORS_VIEW });
    this.arrive(step, folded);
    if (asDrawn) this.set({ opened: AS_DRAWN });
  }

  /** Straight to a step, as it is before it is folded. */
  async goTo(to: number): Promise<void> {
    const isThere = to === this.step && this.hasArrived;
    if (this.diagram.steps[to] && !isThere) await this.goBy(() => this.cutTo(to), to);
  }

  /** Whether anything comes after what shows: another step, or the fold of this one. */
  get canGoOn(): boolean {
    return !this.isLast || (this.canFold && this.folded < 1);
  }

  /** On to the next step, once this one is folded: asked for while it folds, that is skipped. The last one is folded, and stays. */
  async next(): Promise<void> {
    if (!this.canGoOn) return;
    if (this.isLast) return this.foldTo(1);
    const to = this.step + 1;
    const isSkipped = this.isPlaying && this.folded < 1;
    if (isSkipped || !this.canPass) await this.goTo(to);
    else await this.goBy(() => this.passTo(to), to);
  }

  /** Back to the step before, which is unfolded; while this one folds for the next, to its own start. */
  async previous(): Promise<void> {
    const to = this.step - 1;
    if (this.goal > this.step) await this.foldTo(0);
    else if (!this.canPass) await this.goTo(to);
    else if (this.diagram.steps[to]) await this.goBy(() => this.passTo(to), to);
  }

  private get isLast(): boolean {
    return this.step === this.diagram.steps.length - 1;
  }

  /** Whether there is anything to see on the way from a step to the one beside it. */
  private get canPass(): boolean {
    return this.drawn && !this.options.isStill();
  }

  /** `go` is false when something else has begun before it was there. */
  private async goBy(go: () => Promise<boolean>, to: number): Promise<void> {
    const ahead = to > this.step;
    this.stop();
    this.heading = to;
    if (!(await go())) return;
    this.heading = null;
    this.clock.ask();
    await this.begin(ahead);
  }

  private async cutTo(to: number): Promise<boolean> {
    const { step: from, folded } = this.state;
    this.turning.stop();
    this.set({ view: AUTHORS_VIEW });
    if (!this.options.isStill()) {
      return this.passWith(CUT_MS, to, 0, fadesFrom(from, folded));
    }
    this.arrive(to, 0);
    return true;
  }

  /** On: what is left of this step is folded first. Back: the one before unfolds. */
  private async passTo(to: number): Promise<boolean> {
    const { step: from } = this;
    const ahead = to > from;
    const moves = (step: number) => this.film.timelines[step]!.motion === 'moves';
    if (ahead && moves(from) && !(await this.foldThrough(1))) return false;
    const [early, late] = ahead ? [from, to] : [to, from];
    // What one step leaves is what the next starts with: back from a fold that is made, it is not there to go on from.
    const joins =
      (ahead || this.folded === 0) &&
      !this.diagram.steps[late]!.apart &&
      [early, late].every((k) => this.film.canTurn(k));
    const passAt = joins ? joinsAt(early, ahead) : fadesFrom(from, this.folded);
    const unfolds = !ahead && moves(to);
    this.turnTo(AUTHORS_VIEW, FOLD_VIDEO_PASS_MS, this.pace);
    const passes = this.passWith(FOLD_VIDEO_PASS_MS, to, unfolds ? 1 : 0, passAt, this.pace);
    return (await passes) && (!unfolds || this.foldThrough(0));
  }

  /** The step comes up, and what was there goes. */
  private async passWith(
    ms: number,
    step: number,
    folded: number,
    passAt: (share: number) => StagePass,
    pace?: () => number
  ): Promise<boolean> {
    this.arrive(step, folded, passAt(0));
    const done = await this.folding.run(ms, (share) => this.set({ pass: passAt(share) }), pace);
    if (done) this.endPass();
    return done;
  }

  private endPass(): void {
    if (!this.state.pass) return;
    this.set({ pass: null });
    this.keepNear();
  }

  private arrive(step: number, folded: number, pass: StagePass | null = null): void {
    this.set({ step, folded, pass, opened: this.opened });
    this.keepNear();
    this.options.onChange();
  }

  /** What a step does of itself as it comes up: a turn has nothing to read, and is made. */
  private async begin(ahead: boolean): Promise<void> {
    if (!this.canFold) return;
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

  /** To how it is before the step or after it: asked for again on the way there, at once. */
  async foldTo(goal: 0 | 1): Promise<void> {
    const isSkipped = this.bound === goal;
    this.stop();
    if (isSkipped || this.motion === 'jumps' || this.options.isStill()) this.set({ folded: goal });
    else await this.foldThrough(goal);
  }

  pause(): void {
    this.stop();
    this.clock.ask();
  }

  async play(): Promise<void> {
    if (!this.canFold) return;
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

  /** How many times as fast as a video at normal speed it folds (`FOLD_VIDEO_RATES`). */
  setRate(rate: number): void {
    this.foldRate = rate;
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
    while (await this.foldThrough(1)) {
      if (!this.repeating) return true;
      if (!(await this.wait(WAIT_MS.done))) return false;
      this.set({ folded: 0 });
      if (!(await this.wait(WAIT_MS.read))) return false;
    }
    return false;
  }

  private readonly pace = () => this.foldRate;

  /** All that is left of the step one way or the other, each part of it as long as a video has it. */
  private async foldThrough(goal: 0 | 1): Promise<boolean> {
    this.bound = goal;
    const parts = stepParts(this.timeline);
    let wasFold = false;
    for (const { from, to, ms, isFold } of goal === 1 ? parts : [...parts].reverse()) {
      const end = goal === 1 ? to : from;
      const left = goal === 1 ? to - this.folded : this.folded - from;
      if (left < 1e-6) continue;
      const waits = wasFold && isFold;
      if (waits && !(await this.wait(FOLD_VIDEO_BETWEEN_MS, this.pace))) return false;
      if (!(await this.fold(end, (ms * left) / (to - from), this.pace))) return false;
      wasFold = isFold;
    }
    this.bound = null;
    this.clock.ask();
    return true;
  }

  private fold(goal: number, ms: number, pace?: () => number): Promise<boolean> {
    const from = this.folded;
    const foldAt = (share: number) =>
      this.set({ folded: share < 1 ? from + (goal - from) * easeInOutSine(share) : goal });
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
    this.bound = null;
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
    if (!this.canTurn) return;
    const { view } = this.state;
    this.turnTo({ ...view, yaw: isFromBehind(view) ? 0 : Math.PI, pitch: 0 });
  }

  resetView(): void {
    this.turnTo(AUTHORS_VIEW);
  }

  private turnTo(goal: PlayerView, ms = TURN_MS, pace?: () => number): void {
    const from = unwound(this.state.view);
    const turnAt = (share: number) =>
      this.set({ view: betweenViews(from, goal, easeInOutSine(share)) });
    void this.turning.run(this.options.isStill() ? 0 : ms, turnAt, pace);
  }

  // -------------------------------------------------------------------------
  // Its layers: those of the step that shows, and of no other

  setApart(apart: number): void {
    if (!this.layers) return;
    this.toRest();
    this.setLayers({ apart: clamp(apart) });
  }

  setLayerKind(kind: SpreadKind): void {
    const { layers } = this;
    if (!layers || layers.way.kind === kind) return;
    const last = this.lastOpen.get(this.step) ?? new Map<SpreadKind, ReaderLayers>();
    this.lastOpen.set(this.step, last);
    const { way, apart } = layers;
    if (apart > 0) last.set(way.kind, { way, apart });
    else last.delete(way.kind);
    this.toRest();
    this.setLayers(last.get(kind) ?? this.film.startOf(kind, this.step));
  }

  /** For Default and Depth: the pad is pointed at a place, 1 from its middle at its rim. */
  pointLayers(at: PlanePoint): void {
    const way = this.layers?.way;
    if (way && way.kind !== 'affine') this.setWay(pointedTo(way, at));
  }

  setAffine(change: Partial<Omit<AffineWay, 'kind'>>): void {
    const way = this.layers?.way;
    if (way?.kind === 'affine') this.setWay({ ...way, ...change });
  }

  /** As the author of the step has them. */
  resetLayers(): void {
    this.lastOpen.delete(this.step);
    this.openStep(null);
  }

  /** Layers that are flat open as far as the app starts them, for it to be seen which way they go. */
  private setWay(way: LayerWay): void {
    const apart = this.layers?.apart || apartOf(STARTS[way.kind]);
    this.toRest();
    this.setLayers({ way, apart });
  }

  private setLayers(change: Partial<ReaderLayers>): void {
    const { layers } = this;
    if (layers) this.openStep({ way: layers.way, apart: layers.apart, ...change });
  }

  private openStep(layers: ReaderLayers | null): void {
    const opened = new Map(this.opened);
    if (layers) opened.set(this.step, layers);
    else opened.delete(this.step);
    this.opened = opened;
    this.set({ opened });
  }

  /** Layers open where the paper lies still, so a fold half made goes to its nearer end to show them. */
  private toRest(): void {
    if (this.settling || this.stepNow.isTurn) return;
    const { folded } = this;
    if (this.motion !== 'moves' || folded === 0 || folded === 1) {
      if (this.isPlaying) this.stop();
      return;
    }
    this.stop();
    this.settling = true;
    const ms = this.options.isStill() ? 0 : SETTLE_MS;
    void this.fold(folded < 0.5 ? 0 : 1, ms).then((done) => {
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
