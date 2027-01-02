/**
 * What each picture of a recorded diagram is made up of, however its reader has
 * folded it, turned it and opened its layers. The video's own film says what
 * shows when and where it is seen from (`fold/video/foldVideoFilm.ts`); this
 * lays what the reader does over that. It needs no canvas.
 */
import type { LayerSpreadOptions, SpreadKind } from '../../cp-workspace/folded/foldedLayerSpread';
import type { Vec3 } from '../../fold/canvas/placed/foldPlacedCamera';
import { FOLD_TURN_VIEW, type FoldFrameMotion } from '../../fold/canvas/placed/foldPlacedViews';
import type { FoldMovingPaper } from '../../fold/engine/foldEngineMotionWire';
import type {
  FoldVideoDrawingPlace,
  FoldVideoLook,
  FoldVideoShot,
  FoldVideoSize,
} from '../../fold/video/foldVideo';
import {
  FoldVideoFilm,
  liesIn,
  type FoldVideoLayer,
  type FoldVideoShownPaper,
} from '../../fold/video/foldVideoFilm';
import type { FoldVideoMoment } from '../../fold/video/foldVideoPlan';
import { easeInOutSine } from '../../lib/foldMotion/foldPlayback';
import type { PaperStyle } from '../../lib/paper/paperStyle';
import { CarriedMarks } from './carriedMarks';
import {
  apartOf,
  depthOf,
  heldOn,
  isStacked,
  showsFront,
  STARTS,
  wayOf,
  type LayerWay,
  type RestingPaper,
} from './layerWays';
import { shotShifted, type MarkShift } from './markShifts';
import { OpenedPapers, type AskedLayers, type Opening } from './openedPapers';
import { seenFrom, turnedShare, type PlayerView } from './playerView';
import type { RecordedDiagram, RecordedLayers } from './recordedDiagram';
import { boxOf, freeOf, roomFor } from './stageRoom';
import { stepMomentAt, stepTimeline, type StepMoment, type StepTimeline } from './stepTimeline';

/** How the layers of a step are set, as in the app. */
export interface ReaderLayers {
  way: LayerWay;
  apart: number;
}
/** That for each step whose layers a reader has some way of their own. The others are as their authors have them. */
export type OpenedSteps = ReadonlyMap<number, ReaderLayers>;

/** On the way from one step to another: 0 as it begins, 1 once it is there. */
export type StagePass =
  /** What one step leaves is what the next takes up: one paper, from the end of `early` to the start of the step after it. */
  | { kind: 'joins'; early: number; share: number }
  /** The step that was there, as it was left, fades into the new one. */
  | { kind: 'fades'; from: number; folded: number; share: number };

/** What is on the stage and how it is seen: all that its picture is drawn from. */
export interface StageState {
  step: number;
  /** How far the step is folded, 0 to 1. */
  folded: number;
  pass: StagePass | null;
  view: PlayerView;
  opened: OpenedSteps;
  style: PaperStyle;
  /** The color behind it, as `#rrggbb`. */
  background: string;
  /** How many of the canvas's pixels something else lies over, on its right. */
  covered: number;
}

/** One of the pictures that what is on the stage is made up of (`FoldVideoLayer`), from where the reader sees it. */
export interface StageLayer extends Pick<FoldVideoLayer, 'share' | 'paper' | 'window'> {
  /** The step it is of. */
  step: number;
  /** Where the step's own picture of its paper is seen from; null where the paper itself shows, or nothing. */
  picture: FoldVideoShot | null;
  /** Where each of the step's marks is seen from, in the order of its drawing; none where they do not show. */
  marks: readonly FoldVideoShot[];
}

/** One of the film's layers, as the reader has it before they turn it. */
interface OpenLayer extends FoldVideoLayer {
  step: number;
  /** How much smaller it is drawn for all of it to stay on the stage. */
  room: number;
  /** Where its marks go; null where they are as they were drawn. */
  shifts: readonly MarkShift[] | null;
}

/** The paper that a step starts with, or leaves, as its author sees it. */
interface Rest extends Omit<RestingPaper, 'layers'> {
  /** Takes the paper's frame to the plane of the step's picture: null after the step, which that is not a picture of. */
  lies: FoldFrameMotion | null;
  /** Whether it stands out of that plane, and is more than layers on each other. */
  stands: boolean;
}

/** What a step starts with, or what it leaves. */
interface StepEnd {
  step: number;
  atEnd: boolean;
}

/** One that what shows is of, and how much: two on the way from one to the other. */
interface Part extends StepEnd {
  share: number;
}

const NO_LINES = new Float32Array();
/** How a paper is turned does not depend on the size of its picture. */
const ANY_SIZE: FoldVideoSize = { width: 1000, height: 1000 };
/** As much as a paper is deep to stand out of a picture, as a share of the picture's size. */
const STANDS = 0.01;
/** How much sooner than others one like that leaves its picture as it is turned: two of it would be seen. */
const SOONER = 3;

export class StageFilm {
  readonly steps: RecordedDiagram['steps'];
  readonly timelines: readonly StepTimeline[];
  /** The steps with their authors' flat pictures of the paper, where those are all that shows as they are not turned. */
  private readonly drawn: FoldVideoFilm;
  /** The steps with the paper itself in place of those. */
  private readonly bare: FoldVideoFilm;
  private readonly places: readonly (FoldVideoDrawingPlace | null)[];
  private readonly recorded = new Map<FoldMovingPaper, Partial<Record<End, RecordedLayers>>>();
  private readonly rests = new Map<string, Rest | null>();
  private readonly opened = new OpenedPapers();
  private readonly marks: CarriedMarks;

  constructor(private readonly diagram: RecordedDiagram) {
    const { script, steps } = diagram;
    this.steps = steps;
    this.timelines = steps.map(stepTimeline);
    this.marks = new CarriedMarks(steps, this.opened, (step) => {
      const [lies, authors] = [this.restOf(step, false)?.lies, this.askedOf(step, false, AS_DRAWN)];
      return lies && authors && { lies, authors };
    });
    this.drawn = new FoldVideoFilm(script);
    this.bare = new FoldVideoFilm(script);
    // The lines that marks are along are left out here, as the layers they are on can be open (`paperUnder`).
    this.places = steps.map(({ drawing }) => drawing && { ...drawing, lines: NO_LINES, reach: 0 });
    steps.forEach(({ read, drawing }, k) => {
      for (const film of [this.drawn, this.bare]) film.addStep(k, read);
      const place = this.places[k];
      if (!drawing || !place) return;
      const [paper, marks] = [drawing.paper !== null, drawing.marks.length > 0];
      this.drawn.addDrawing(k, { place, paper, marks });
      this.bare.addDrawing(k, { place, paper: paper && read.opening === null, marks });
    });
    steps.forEach((_, k) => this.noteLayers(k));
  }

  /** Back to front. `hasPictures` says whether the pictures of a step are there to be drawn. */
  layersAt(
    state: StageState,
    stage: FoldVideoSize,
    hasPictures: (step: number) => boolean
  ): readonly StageLayer[] {
    const moment = this.momentOf(state);
    // Beside what lies over it, as if that were all there is of it.
    const size = freeOf(stage, state.covered);
    const { step } = moment;
    const asked = { range: this.range, moment, look: lookOf(state), size };
    const open = (layers: readonly FoldVideoLayer[]) =>
      layers.map((layer, k) => {
        const isGoing = moment.fading && k === layers.length - 1;
        return isGoing
          ? this.openLayer(layer, moment.fading!, { ...state, pass: null }, size)
          : this.openLayer(layer, moment, state, size);
      });
    const see = (layers: readonly OpenLayer[]) =>
      layers.map((layer) => this.seenLayer(layer, state));

    const canTurn = this.canTurn(step);
    const turned = canTurn ? turnedShare(state.view) : 0;
    // The author's own picture, for as long as the paper is as they have it.
    const isAuthors = !canTurn || !state.opened.has(step) || !this.canOpen(moment);
    const hasPicture = !canTurn || hasPictures(step);
    const drawn = isAuthors && hasPicture ? this.drawn.frameAt(asked) : null;
    if (turned === 0 && drawn) return see(open(drawn.layers));
    const stands = (one: StepMoment) => this.restOf(one.step, false)?.stands ?? false;
    const left = (one: StepMoment) => Math.max(0, 1 - turned * (stands(one) ? SOONER : 1));
    // Marks are in the plane of a picture: beside a model that stands out of it, they are where they belong only from there.
    const turnedOff = (one: StepMoment) =>
      stands(one) ? { ...one, marks: one.marks * left(one) } : one;
    const fading = moment.fading && { ...moment.fading, ...turnedOff(moment.fading) };
    const seen: StageMoment = { ...moment, ...turnedOff(moment), ...(fading && { fading }) };
    const own = open(this.bare.frameAt({ ...asked, moment: seen })?.layers ?? []);
    if (turned === 0) return see(own);
    // What a close-up cuts off comes back as it is turned, and the flat picture goes.
    const whole = own.map((layer) => ({ ...layer, window: null }));
    const over = left(moment) > 0 && drawn?.layers.length === 1 ? drawn.layers[0]! : null;
    const overAll = over && { ...over, step, share: left(moment), room: 1, shifts: null };
    return see(overAll ? [...whole, overAll] : whole);
  }

  /** How the layers are set that the reader sees, or those of the end that a fold is nearer to; null where nothing is known of them. */
  layersIn({
    step,
    folded,
    opened,
  }: StageState): (ReaderLayers & Pick<RestingPaper, 'layers'>) | null {
    const atEnd = this.steps[step]!.isTurn ? folded > 0.5 : folded >= 0.5;
    const resting = this.restingOf(step, atEnd);
    return resting && { ...this.setAt({ step, atEnd }, opened), layers: resting.layers };
  }

  /** What a kind of spread starts from in a step, as in the app: the nearest that its author has up to there, or else the kind's own. */
  startOf(kind: SpreadKind, step: number): ReaderLayers {
    const theirs = this.steps.slice(0, step + 1).map(({ spread }) => spread.own);
    const start = theirs.reverse().find((own) => own?.kind === kind) ?? STARTS[kind];
    return { way: this.wayIn(step, start), apart: apartOf(start) };
  }

  canTurn(step: number): boolean {
    return this.steps[step]!.read.opening !== null;
  }

  /** How many pixels one unit of a step's picture is, as its author has it; null for a step that has none. */
  pictureScale(step: number, size: FoldVideoSize): number | null {
    const moment = { step, marks: 1, fold: 0, progress: 0, camera: restingOn(step) };
    const look = lookOf({ style: this.diagram.style, background: '#ffffff' });
    const frame = this.drawn.frameAt({ range: this.range, moment, look, size });
    return frame?.layers.at(-1)?.drawing?.shot.scale ?? null;
  }

  /** Every paper there is to draw these steps from; what was made for the others is let go. */
  papersFor(steps: ReadonlySet<number>): readonly FoldMovingPaper[] {
    const papers = new Set(
      [...steps].flatMap((step) => {
        const { opening, legs } = this.steps[step]!.read;
        // One that a step only starts with is an earlier step's.
        const rests = [false, true].map((atEnd) => this.restOf(step, atEnd));
        return [opening, ...legs, ...rests].flatMap((one) => one?.paper ?? []);
      })
    );
    const layers = [...papers].flatMap((paper) => Object.values(this.recorded.get(paper) ?? {}));
    this.opened.keep(new Set(layers));
    this.marks.keep(steps);
    return [...papers, ...this.opened.papers(), ...this.marks.papers()];
  }

  private get range() {
    return { first: 0, last: this.steps.length - 1 };
  }

  private momentOf({ step, folded, pass }: StageState): StageMoment {
    const at = (k: number, share: number) =>
      stepMomentAt(k, this.steps[k]!, this.timelines[k]!, share);
    if (pass?.kind !== 'joins') {
      const fading = pass && {
        ...at(pass.from, pass.folded),
        share: 1 - easeInOutSine(pass.share),
      };
      return { ...at(step, folded), camera: restingOn(step), ...(fading && { fading }) };
    }
    const { early, share } = pass;
    const here = share < 0.5 ? at(early, 1) : at(early + 1, 0);
    const camera = { from: early, to: early + 1, settled: easeInOutSine(share) };
    return { ...here, marks: here.marks * Math.abs(1 - 2 * share), camera };
  }

  // -------------------------------------------------------------------------
  // The layers of the paper

  /** Where each paper's layers are found: with the end of it that they are known at. */
  private noteLayers(step: number): void {
    const { read, spread } = this.steps[step]!;
    const { opening, legs } = read;
    const note = (
      paper: FoldMovingPaper | null | undefined,
      end: End,
      layers: typeof spread.before
    ) => {
      if (paper && layers) this.recorded.set(paper, { ...this.recorded.get(paper), [end]: layers });
    };
    const moving = legs.filter((leg) => leg.paper);
    // A fold that is not shown has its paper only as it lies afterwards: before it, it is the one the step starts with.
    if (moving.length === 0 || moving[0]!.cut) note(opening?.paper, 'goal', spread.before);
    else note(moving[0]!.paper, 'start', spread.before);
    note(moving.at(-1)?.paper, 'goal', spread.after);
  }

  /** Null for a step that has no paper. */
  private restOf(step: number, atEnd: boolean): Rest | null {
    const key = `${step}:${atEnd}`;
    const has = this.rests.get(key);
    if (has !== undefined) return has;
    const last = this.steps[step]!.read.legs.length - 1;
    const at = atEnd ? { marks: 0, fold: last, progress: 1 } : { marks: 1, fold: 0, progress: 0 };
    const look = lookOf({ style: this.diagram.style, background: '#ffffff' });
    const moment = { step, ...at, camera: restingOn(step) };
    const frame = this.bare.frameAt({ range: this.range, moment, look, size: ANY_SIZE });
    const { paper, drawing } = frame?.layers.at(-1) ?? {};
    const lies = paper && drawing ? liesIn(drawing.shot, paper.shot) : null;
    const rest = paper && {
      paper: paper.paper,
      atEnd: paper.progress >= 1,
      rotation: paper.shot.rotation,
      lies,
      stands: lies !== null && this.standsIn(step, paper, lies),
    };
    this.rests.set(key, rest ?? null);
    return rest ?? null;
  }

  private standsIn(
    step: number,
    { paper, progress }: FoldVideoShownPaper,
    { r }: FoldFrameMotion
  ): boolean {
    const { left, right, bottom, top } = this.steps[step]!.drawing!;
    return depthOf(paper, progress >= 1, r) > STANDS * Math.max(right - left, top - bottom);
  }

  /** The paper that a step starts with or leaves, and what its layers can be opened with; null where nothing is known of those. */
  private restingOf(step: number, atEnd: boolean): RestingPaper | null {
    const rest = this.restOf(step, atEnd);
    const layers = rest && this.recorded.get(rest.paper)?.[rest.atEnd ? 'goal' : 'start'];
    return rest && layers ? { ...rest, layers } : null;
  }

  /** How the layers of a step's paper are to lie, before it or after it. */
  private askedOf(step: number, atEnd: boolean, opened: OpenedSteps): AskedLayers | null {
    const resting = this.restingOf(step, atEnd);
    if (!resting) return null;
    const { way, apart } = this.setAt({ step, atEnd }, opened);
    // A turn moves no layer on another: what it holds as it starts it holds to its end.
    const pictured = this.picturedIn(step, atEnd && !this.steps[step]!.isTurn);
    // What is set means what it does in the picture of the step that it is set for.
    const of = opened.has(step) ? { step, atEnd } : pictured;
    const hasAppsFront = this.hasAppsFront(of);
    // What a picture holds tells nothing once its step is folded, or of its other side.
    const isAsPictured = !pictured.atEnd && this.hasAppsFront(pictured) === hasAppsFront;
    const { held } = this.steps[pictured.step]!.spread;
    return {
      ...resting,
      way,
      apart: way.kind === 'connected' ? apart * this.steps[of.step]!.spread.lift : apart,
      heldBy: heldOn(resting, hasAppsFront, isAsPictured ? held : null),
    };
  }

  /** How they are set there: by the reader, or else by the author. */
  private setAt({ step, atEnd }: StepEnd, opened: OpenedSteps): ReaderLayers {
    const pictured = this.picturedIn(step, atEnd).step;
    const own = this.steps[pictured]!.spread.own ?? { ...STARTS.connected, amount: 0 };
    return opened.get(step) ?? { way: this.wayIn(pictured, own), apart: apartOf(own) };
  }

  /** The way that a spread of the app's goes in a step: where that is in perspective, Default goes straight up. */
  private wayIn(step: number, spread: LayerSpreadOptions): LayerWay {
    const isStraightUp = spread.kind === 'connected' && this.steps[step]!.spread.lift > 1;
    return isStraightUp ? { kind: 'connected', pad: [0, 0] } : wayOf(spread);
  }

  /**
   * Whether the front of the paper there is what the app has for the front of
   * the model (`keptSide`): as the step's picture shows it, and as a turn takes
   * it up, however far that has the model round.
   */
  private hasAppsFront({ step, atEnd }: StepEnd): boolean {
    const { isTurn, spread } = this.steps[step]!;
    if (isTurn) return step === 0 || this.hasAppsFront(this.leftBy(step - 1));
    const resting = this.restingOf(step, atEnd);
    return !resting || showsFront(resting) === spread.isFront;
  }

  /** What the next step takes up: of one in which nothing changes, what it starts with. */
  private leftBy(step: number): StepEnd {
    return { step, atEnd: this.timelines[step]!.motion !== 'still' };
  }

  /** The step whose picture shows the paper that another starts with or leaves. */
  private picturedIn(step: number, atEnd: boolean): StepEnd {
    const { steps } = this;
    if (!atEnd && !steps[step]!.isTurn) return { step, atEnd };
    // A turn takes up the paper as the step before leaves it.
    if (!atEnd && step > 0) {
      const before = this.leftBy(step - 1);
      return this.picturedIn(before.step, before.atEnd);
    }
    const next = steps.findIndex(({ isTurn }, k) => k > step && !isTurn);
    const goesOn = next > 0 && steps[next]!.read.opening === undefined && steps[next]!.spread.own;
    return goesOn ? { step: next, atEnd: false } : { step, atEnd };
  }

  private isTurning(step: number): boolean {
    return this.steps[step]!.isTurn && this.timelines[step]!.motion === 'moves';
  }

  /** Whether its paper lies as the step leaves it. */
  private isOver({ step, progress }: StepMoment): boolean {
    return this.timelines[step]!.motion !== 'still' && progress >= 1;
  }

  private canOpen(moment: StepMoment): boolean {
    const asked = this.askedOf(moment.step, this.isOver(moment), AS_DRAWN);
    return asked !== null && isStacked(asked.layers);
  }

  /** The step that shows; on the way from one to another both, that one first. */
  private partsOf(moment: StepMoment, { pass }: StageState): readonly [Part, Part?] {
    const { step, progress } = moment;
    const atEnd = this.isOver(moment);
    if (pass?.kind === 'joins') {
      const settled = easeInOutSine(pass.share);
      const [from, to] = [
        { ...this.leftBy(pass.early), share: 1 - settled },
        { step: pass.early + 1, atEnd: false, share: settled },
      ];
      return step === pass.early ? [from, to] : [to, from];
    }
    // A turn goes from how its model lies before it to how it does after.
    if (!this.isTurning(step) || atEnd) return [{ step, atEnd, share: 1 }];
    return [
      { step, atEnd, share: 1 - progress },
      { step, atEnd: true, share: progress },
    ];
  }

  /** How open the layers of what shows are; null for paper that is on its way, or that nothing is known of. */
  private openingAt(moment: StepMoment, state: StageState): Opening | null {
    const { step, open } = moment;
    if (open <= 0) return null;
    const [here, there] = this.partsOf(moment, state);
    const asked = this.askedOf(here.step, here.atEnd, state.opened);
    if (!asked) return null;
    const other = there && this.askedOf(there.step, there.atEnd, state.opened);
    // A picture in perspective shows how high its layers are from where its author sees it.
    const isSeenDeep = this.steps[step]!.read.pose?.radius != null;
    return {
      asked,
      next: other ? { asked: other, share: there!.share } : null,
      open,
      turned: isSeenDeep ? 1 : turnedShare(state.view),
    };
  }

  // -------------------------------------------------------------------------
  // The film's layers, as the reader has them

  /** With the layers of its paper opened, and its marks gone along with those. */
  private openLayer(
    layer: FoldVideoLayer,
    moment: StepMoment,
    state: StageState,
    size: FoldVideoSize
  ): OpenLayer {
    const { step } = moment;
    const { paper, drawing } = layer;
    const asDrawn = { ...layer, step, room: 1, shifts: null };
    if (!paper) return asDrawn;
    /** What its marks are over, where that is this paper and not its author's picture of it. */
    const plane = drawing?.marks && !drawing.paper ? drawing.shot : null;
    const under = (shown: FoldVideoShownPaper, shifts: readonly MarkShift[] | null) =>
      plane ? this.marks.paperUnder(step, shown, liesIn(plane, shown.shot), shifts) : shown;

    const opening = this.openingAt(moment, state);
    if (opening?.asked.paper !== paper.paper) return { ...asDrawn, paper: under(paper, null) };
    const parts = this.partsOf(moment, state).flatMap((part) => part ?? []);
    const opened = { ...paper, paper: this.opened.opened(opening), progress: 1 };
    const slide = this.slideOf(parts, opening, state.opened);
    const shown = { ...opened, shot: slidBy(opened.shot, slide) };
    const room = this.roomOf(parts, shown, state.opened, size);
    const isAsDrawn = opening.turned === 0 && parts.every((part) => !state.opened.has(part.step));
    if (!plane || isAsDrawn) return { ...asDrawn, paper: under(shown, null), room };
    const shifts = this.marks.shiftsOn(step, shown.paper, liesIn(plane, shown.shot));
    return { ...asDrawn, paper: under(shown, shifts), room, shifts };
  }

  /**
   * How far a close-up's paper goes back, for the layers that its marks are on
   * to stay where they are and the others to open round them: what it is there
   * to show would leave it otherwise.
   */
  private slideOf(parts: readonly Part[], { asked, open }: Opening, opened: OpenedSteps): Vec3 {
    const slide: [number, number, number] = [0, 0, 0];
    for (const { step, atEnd, share } of parts) {
      if (!opened.has(step) || !this.isCloseUp(step)) continue;
      const movesIn = (layers: OpenedSteps) => {
        const how = this.askedOf(step, atEnd, layers);
        return how && this.opened.movesOn(asked, how);
      };
      const [own, drawn] = [movesIn(opened), movesIn(AS_DRAWN)];
      if (!own || !drawn) continue;
      const went = this.marks.movedOn(step, asked.paper, own);
      const was = this.marks.movedOn(step, asked.paper, drawn);
      for (const axis of [0, 1, 2] as const) {
        slide[axis] += open * share * (was[axis] - went[axis]);
      }
    }
    return slide;
  }

  /** How much smaller it is for the layers that a reader opens to stay on the stage. A close-up is cut off by its outline, and not by that. */
  private roomOf(
    parts: readonly Part[],
    { shot, paper }: FoldVideoShownPaper,
    opened: OpenedSteps,
    size: FoldVideoSize
  ): number {
    const kept = parts.filter(({ step }) => opened.has(step) && !this.isCloseUp(step));
    if (kept.length === 0) return 1;
    const share = kept.reduce((sum, part) => sum + part.share, 0);
    return 1 - share * (1 - roomFor(boxOf(shot, paper.places), size));
  }

  private isCloseUp(step: number): boolean {
    return Boolean(this.steps[step]!.read.pose?.window);
  }

  /** From where the reader sees it. */
  private seenLayer(
    { step, share, paper, drawing, window, room, shifts }: OpenLayer,
    { view, covered }: StageState
  ): StageLayer {
    const eye = { ...view, zoom: view.zoom * room, x: view.x - covered / 2 };
    const shot = drawing && seenFrom(drawing.shot, eye);
    const marks = drawing?.marks ? this.steps[step]!.drawing!.marks : [];
    return {
      step,
      share,
      paper: paper && { ...paper, shot: seenFrom(paper.shot, eye) },
      picture: drawing?.paper ? shot : null,
      window: window && { ...window, shot: seenFrom(window.shot, eye) },
      marks: marks.map((_, mark) => (shifts ? shotShifted(shot!, shifts[mark]!) : shot!)),
    };
  }
}

/** The end of a motion that a paper lies still at. */
type End = 'start' | 'goal';

type StageMoment = StepMoment & FoldVideoMoment & { fading?: StepMoment & { share: number } };

/** Every step as its author has it. */
export const AS_DRAWN: OpenedSteps = new Map();

const restingOn = (step: number) => ({ from: step, to: step, settled: 1 });

const lookOf = ({
  style,
  background,
}: Pick<StageState, 'style' | 'background'>): FoldVideoLook => ({
  captions: false,
  diagrams: true,
  pattern: null,
  phone: false,
  background,
  style,
  orbit: FOLD_TURN_VIEW,
});

const slidBy = (shot: FoldVideoShot, [x, y, z]: Vec3): FoldVideoShot => {
  if (x === 0 && y === 0 && z === 0) return shot;
  const [a, b, c] = shot.centre;
  return { ...shot, centre: [a - x, b - y, c - z] };
};
