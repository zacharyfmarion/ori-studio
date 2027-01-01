/**
 * What each picture of a recorded diagram is made up of, however its reader has
 * folded it, turned it and opened its layers. The video's own film says what
 * shows when and where it is seen from (`fold/video/foldVideoFilm.ts`); this
 * lays what the reader does over that. It needs no canvas.
 */
import { transposeMat3 } from '@treemaker/origami-simulator';
import { applyMat3 } from '../../fold/canvas/placed/foldPlacedCamera';
import { FOLD_TURN_VIEW } from '../../fold/canvas/placed/foldPlacedViews';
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
  isStacked,
  panelAt,
  showsFront,
  STARTS,
  wayOf,
  type HeldBy,
  type LayerWay,
  type RestingPaper,
} from './layerWays';
import { shotShifted, type MarkShift } from './markShifts';
import { OpenedPapers, type AskedLayers, type Opening } from './openedPapers';
import { seenFrom, turnedShare, type PlayerView } from './playerView';
import type { RecordedDiagram, RecordedLayers } from './recordedDiagram';
import { besideCover, boxOf, roomFor } from './stageRoom';
import { stepMomentAt, stepTimeline, type StepMoment, type StepTimeline } from './stepTimeline';

/** How a reader has the layers: null for as the author of each step has them. */
export interface ReaderLayers {
  way: LayerWay | null;
  apart: number | null;
}

/** On the way from one step to another: 0 as it begins, 1 once it is there. */
export type StagePass =
  /** What one step leaves is what the next takes up: one paper, from the end of `early` to the start of the step after it. */
  | { kind: 'joins'; early: number; share: number }
  /** The step that was there, as it was left, fades into the new one. */
  | { kind: 'fades'; from: number; folded: number; share: number };

/** What is on the stage and how it is seen: all that its picture is drawn from. */
export interface StageState extends ReaderLayers {
  step: number;
  /** How far the step is folded, 0 to 1. */
  folded: number;
  pass: StagePass | null;
  view: PlayerView;
  style: PaperStyle;
  /** The color behind it, as `#rrggbb`. */
  background: string;
  /** How many of the canvas's pixels something else lies over, on its right. */
  covered: number;
}

/** A mark of a step, by its place in the step's drawing, and where the plane it lies in is seen from. */
export interface StageMark {
  step: number;
  mark: number;
  shot: FoldVideoShot;
}

/** One of the pictures that what is on the stage is made up of (`FoldVideoLayer`), from where the reader sees it. */
export interface StageLayer extends Pick<FoldVideoLayer, 'share' | 'paper' | 'window'> {
  /** A step as its author drew its paper, in place of the paper itself. */
  picture: { step: number; shot: FoldVideoShot } | null;
  marks: readonly StageMark[];
}

/** One of the film's layers, as the reader has it before they turn it. */
interface OpenLayer extends FoldVideoLayer {
  /** How much smaller it is drawn for all of it to stay on the stage. */
  room: number;
  /** Where its marks go; null where they are as they were drawn. */
  shifts: readonly MarkShift[] | null;
}

const NO_LINES = new Float32Array();
/** How a paper is turned does not depend on the size of its picture. */
const ANY_SIZE: FoldVideoSize = { width: 1000, height: 1000 };

export class StageFilm {
  readonly steps: RecordedDiagram['steps'];
  readonly timelines: readonly StepTimeline[];
  /** The steps with their authors' flat pictures of the paper, where those are all that shows as they are not turned. */
  private readonly drawn: FoldVideoFilm;
  /** The steps with the paper itself in place of those. */
  private readonly bare: FoldVideoFilm;
  private readonly places: readonly (FoldVideoDrawingPlace | null)[];
  private readonly recorded = new Map<FoldMovingPaper, Partial<Record<End, RecordedLayers>>>();
  private readonly rests = new Map<string, Omit<RestingPaper, 'layers'> | null>();
  private readonly opened = new OpenedPapers();
  private readonly marks: CarriedMarks;

  constructor(private readonly diagram: RecordedDiagram) {
    const { script, steps } = diagram;
    this.steps = steps;
    this.timelines = steps.map(stepTimeline);
    this.marks = new CarriedMarks(steps, this.opened);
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
    size: FoldVideoSize,
    hasPictures: (step: number) => boolean
  ): readonly StageLayer[] {
    const moment = this.momentOf(state);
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
      layers.map((layer) => this.seenLayer(layer, state, size));

    const canTurn = this.canTurn(step);
    const turned = canTurn ? turnedShare(state.view) : 0;
    // The author's own picture, for as long as the paper is as they have it.
    const isAuthors = !canTurn || !isTouched(state) || !this.canOpen(moment);
    const hasPicture = !canTurn || hasPictures(step);
    const drawn = isAuthors && hasPicture ? this.drawn.frameAt(asked) : null;
    if (turned === 0 && drawn) return see(open(drawn.layers));
    const own = open(this.bare.frameAt(asked)?.layers ?? []);
    if (turned === 0) return see(own);
    // What a close-up cuts off comes back as it is turned, and the flat picture goes.
    const whole = own.map((layer) => ({ ...layer, window: null }));
    const over = turned < 1 && drawn?.layers.length === 1 ? drawn.layers[0]! : null;
    return see(over ? [...whole, { ...over, share: 1 - turned, room: 1, shifts: null }] : whole);
  }

  /** How the layers are that the reader sees, or those of the end that a fold is nearer to; null where nothing is known of them. */
  layersIn({ step, folded, ...reader }: StageState): AskedLayers | null {
    return this.askedOf(step, this.steps[step]!.isTurn ? folded > 0.5 : folded >= 0.5, reader);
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

  /** The paper a step starts with, or leaves, and how that is turned; null for a step that has none. */
  private restOf(step: number, atEnd: boolean): Omit<RestingPaper, 'layers'> | null {
    const key = `${step}:${atEnd}`;
    const has = this.rests.get(key);
    if (has !== undefined) return has;
    const last = this.steps[step]!.read.legs.length - 1;
    const at = { step, marks: 0, fold: atEnd ? last : 0, progress: atEnd ? 1 : 0 };
    const look = lookOf({ style: this.diagram.style, background: '#ffffff' });
    const moment = { ...at, camera: restingOn(step) };
    const frame = this.bare.frameAt({ range: this.range, moment, look, size: ANY_SIZE });
    const shown = frame?.layers[0]?.paper;
    const rest = shown && {
      paper: shown.paper,
      atEnd: shown.progress >= 1,
      rotation: shown.shot.rotation,
    };
    this.rests.set(key, rest ?? null);
    return rest ?? null;
  }

  /** How the layers of a step's paper are to lie, before it or after it. */
  private askedOf(step: number, atEnd: boolean, reader: ReaderLayers): AskedLayers | null {
    const rest = this.restOf(step, atEnd);
    const layers = rest && this.recorded.get(rest.paper)?.[rest.atEnd ? 'goal' : 'start'];
    if (!rest || !layers) return null;
    const { own, held } = this.steps[this.picturedIn(step, atEnd)]!.spread;
    const resting = { ...rest, layers };
    // On top is what the reader sees on top: from behind, the bottom of the paper's own front.
    const isFront = showsFront(resting);
    const heldBy: HeldBy = (keep) => {
      const theirs = held?.keep === keep ? panelAt(rest.paper, held.at) : null;
      return theirs ?? layers.holds[isFront === (keep === 'top') ? 'top' : 'bottom'];
    };
    return {
      ...resting,
      way: reader.way ?? wayOf(own ?? STARTS.connected, resting, heldBy),
      apart: reader.apart ?? (own ? apartOf(own) : 0),
      heldBy,
      own,
    };
  }

  /** The step whose picture shows the paper that another starts with or leaves. */
  private picturedIn(step: number, atEnd: boolean): number {
    const { steps } = this;
    if (!atEnd && !steps[step]!.isTurn) return step;
    // A turn takes up the paper as the step before leaves it.
    if (!atEnd && step > 0) {
      return this.picturedIn(step - 1, this.timelines[step - 1]!.motion !== 'still');
    }
    const next = steps.findIndex(({ isTurn }, k) => k > step && !isTurn);
    const goesOn = next > 0 && steps[next]!.read.opening === undefined && steps[next]!.spread.own;
    return goesOn ? next : step;
  }

  private isTurning(step: number): boolean {
    return this.steps[step]!.isTurn && this.timelines[step]!.motion === 'moves';
  }

  private isOver(moment: StepMoment): boolean {
    const { motion } = this.timelines[moment.step]!;
    return !this.isTurning(moment.step) && motion !== 'still' && moment.progress >= 1;
  }

  private canOpen(moment: StepMoment): boolean {
    const asked = this.askedOf(moment.step, this.isOver(moment), AUTHORS_LAYERS);
    return asked !== null && isStacked(asked.layers);
  }

  /** How open the layers of what shows are; null for paper that is on its way, or that nothing is known of. */
  private openingAt(moment: StepMoment, state: StageState): Opening | null {
    const { step, open, progress } = moment;
    const asked = open > 0 ? this.askedOf(step, this.isOver(moment), state) : null;
    if (!asked) return null;
    const opening = { asked, open, turned: turnedShare(state.view) };
    const { pass } = state;
    const goingTo = (other: number, atEnd: boolean, share: number): Opening => {
      const next = this.askedOf(other, atEnd, state);
      return { ...opening, next: next && { asked: next, share } };
    };
    if (this.isTurning(step)) return goingTo(step, true, progress);
    if (pass?.kind !== 'joins') return { ...opening, next: null };
    const settled = easeInOutSine(pass.share);
    return step === pass.early
      ? goingTo(step + 1, false, settled)
      : goingTo(pass.early, true, 1 - settled);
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
    const { paper, drawing, window } = layer;
    const asDrawn = { ...layer, room: 1, shifts: null };
    if (!paper) return asDrawn;
    /** What its marks are over, where that is this paper and not its author's picture of it. */
    const plane = drawing?.marks && !drawing.paper ? drawing.shot : null;
    const under = (shown: FoldVideoShownPaper, shifts: readonly MarkShift[] | null) =>
      plane ? this.marks.paperUnder(step, shown, liesIn(plane, shown.shot), shifts) : shown;

    const opening = this.openingAt(moment, state);
    if (opening?.asked.paper !== paper.paper) return { ...asDrawn, paper: under(paper, null) };
    let shown: FoldVideoShownPaper = { ...paper, paper: this.opened.opened(opening), progress: 1 };
    // A close-up is cut off by its outline, not by the stage.
    const room =
      isTouched(state) && !window ? roomFor(boxOf(shown.shot, shown.paper.places), size) : 1;
    if (this.isTurning(step)) return { ...asDrawn, paper: under(shown, null), room };

    const authors = this.askedOf(step, false, AUTHORS_LAYERS);
    if (isTouched(state) && window && this.places[step]) {
      // The paper alone and the marks over it are two layers of one picture: both go as far.
      const lies = liesIn(plane ?? window.shot, shown.shot);
      const slide = this.marks.slideOn(step, shown.paper, lies, authors);
      shown = {
        ...shown,
        shot: slidBy(shown.shot, applyMat3(transposeMat3(lies.r), [...slide, 0])),
      };
    }
    if (!plane || (!isTouched(state) && opening.turned === 0)) {
      return { ...asDrawn, paper: under(shown, null), room };
    }
    const lies = liesIn(plane, shown.shot);
    const shifts = this.marks.shiftsOn(step, shown.paper, lies, authors);
    return { ...layer, paper: under(shown, shifts), room, shifts };
  }

  /** From where the reader sees it. */
  private seenLayer(
    { share, paper, drawing, window, room, shifts }: OpenLayer,
    { view, covered }: StageState,
    size: FoldVideoSize
  ): StageLayer {
    const boxes =
      covered === 0 || window
        ? []
        : [
            ...(paper ? [boxOf(paper.shot, paper.paper.places)] : []),
            ...(drawing ? [boxOf(drawing.shot, cornersOf(drawing.drawing))] : []),
          ].map(({ left, right, top, bottom }) => ({
            left: left * room,
            right: right * room,
            top: top * room,
            bottom: bottom * room,
          }));
    const { zoom, x } = besideCover(boxes, covered, size);
    const eye = { ...view, zoom: view.zoom * room * zoom, x: view.x + view.zoom * x };
    const shot = drawing && seenFrom(drawing.shot, eye);
    const step = drawing ? this.places.indexOf(drawing.drawing) : -1;
    const marks = drawing?.marks ? this.steps[step]!.drawing!.marks : [];
    return {
      share,
      paper: paper && { ...paper, shot: seenFrom(paper.shot, eye) },
      picture: drawing?.paper ? { step, shot: shot! } : null,
      window: window && { ...window, shot: seenFrom(window.shot, eye) },
      marks: marks.map((_, mark) => ({
        step,
        mark,
        shot: shifts ? shotShifted(shot!, shifts[mark]!) : shot!,
      })),
    };
  }
}

/** The end of a motion that a paper lies still at. */
type End = 'start' | 'goal';

type StageMoment = StepMoment & FoldVideoMoment & { fading?: StepMoment & { share: number } };

const AUTHORS_LAYERS: ReaderLayers = { way: null, apart: null };

export const isTouched = ({ way, apart }: ReaderLayers) => way !== null || apart !== null;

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

const cornersOf = ({ left, right, bottom, top }: FoldVideoDrawingPlace) => [
  ...[left, bottom, 0],
  ...[right, top, 0],
];

const slidBy = (shot: FoldVideoShot, [x, y, z]: readonly number[]): FoldVideoShot => {
  const [a, b, c] = shot.centre;
  return { ...shot, centre: [a - x!, b - y!, c - z!] };
};
