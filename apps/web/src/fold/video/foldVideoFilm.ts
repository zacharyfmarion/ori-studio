/**
 * A video as pictures (`foldVideo.ts`): its steps' papers, drawings and words,
 * joined into what any one picture of it is drawn from. Pure, so the preview
 * and the file cannot differ.
 */
import { multiplyMat3, transposeMat3 } from '@treemaker/origami-simulator';
import type { PaperScene } from '../../lib/paper/paperScene';
import type { PaperStyle } from '../../lib/paper/paperStyle';
import { applyMat3 } from '../canvas/placed/foldPlacedCamera';
import type { FoldFrameMotion } from '../canvas/placed/foldPlacedViews';
import type { FoldMovingPaper } from '../engine/foldEngineMotionWire';
import { foldPaperUnderMarks } from './foldPaperUnderMarks';
import type {
  FoldVideoDrawingPlace,
  FoldVideoPicture,
  FoldVideoScript,
  FoldVideoShot,
  FoldVideoSize,
  FoldVideoStepRead,
  FoldVideoWindow,
} from './foldVideo';
import { FoldVideoCamera } from './foldVideoCamera';
import { foldVideoLayout, type FoldVideoBox } from './foldVideoLayout';
import {
  foldVideoReach,
  foldVideoTrack,
  type FoldVideoPaperName,
  type FoldVideoReach,
} from './foldVideoTrack';

/** What a step says, and where in the picture. */
export interface FoldVideoCaption {
  step: number;
  number: number | null;
  sentence: string;
  box: FoldVideoBox;
}

/** A step's crease pattern, and where in the picture. */
export interface FoldVideoShownPattern {
  step: number;
  pattern: PaperScene;
  box: FoldVideoBox;
}

export interface FoldVideoShownPaper {
  paper: FoldMovingPaper;
  /** How far along its motion it is. */
  progress: number;
  shot: FoldVideoShot;
  style: PaperStyle;
}

/** A step's drawing (`FoldVideoDrawing`), or a part of it. */
export interface FoldVideoShownDrawing {
  drawing: FoldVideoDrawingPlace;
  paper: boolean;
  marks: boolean;
  /** Where the plane it lies in is seen from. */
  shot: FoldVideoShot;
}

export interface FoldVideoShownWindow {
  window: FoldVideoWindow;
  /** Where the plane it lies in is seen from. */
  shot: FoldVideoShot;
}

/** One of the pictures a frame is made up of, on the background: the paper, what is cut off it, and the marks over that. */
export interface FoldVideoLayer {
  /** How much of it shows over those before it, 0 to 1. The first is whole. */
  share: number;
  paper: FoldVideoShownPaper | null;
  drawing: FoldVideoShownDrawing | null;
  /** Null where nothing is cut off. */
  window: FoldVideoShownWindow | null;
}

/** Everything one picture is drawn from. */
export interface FoldVideoFrame {
  size: FoldVideoSize;
  /** The color behind it all, as `#rrggbb`. */
  background: string;
  /** Back to front: one, but where one thing fades into another. */
  layers: readonly FoldVideoLayer[];
  style: PaperStyle;
  /** Null without crease patterns, and for a step that has none. */
  pattern: FoldVideoShownPattern | null;
  /** Null without captions. */
  caption: FoldVideoCaption | null;
  /** The next paper to move, for a painter to have ready; null once there is none. */
  next: FoldMovingPaper | null;
}

interface FilmStep extends FoldVideoStepRead {
  number: number | null;
  reach: FoldVideoReach;
}

/** A step's drawing as the film knows it: where it goes, and which of its pictures there are. */
export interface FoldVideoFilmDrawing extends Pick<FoldVideoShownDrawing, 'paper' | 'marks'> {
  place: FoldVideoDrawingPlace;
}

export class FoldVideoFilm {
  private readonly steps: (FilmStep | undefined)[];
  private readonly drawings: (FoldVideoFilmDrawing | undefined)[];
  /** The paper each step's marks are laid on, without the lines they are drawn along: null where they are along none. Found once it is asked for. */
  private readonly under: (FoldMovingPaper | null | undefined)[] = [];
  /** Where it is seen from, with the drawings of its steps and without: each found once it is asked for. */
  private cameras: { bare?: FoldVideoCamera; drawn?: FoldVideoCamera } = {};

  constructor(private readonly script: FoldVideoScript) {
    this.steps = script.steps.map(() => undefined);
    this.drawings = script.steps.map(() => undefined);
  }

  addStep(step: number, read: FoldVideoStepRead): void {
    const { number } = this.asked(step);
    this.steps[step] = { ...read, number, reach: foldVideoReach(read) };
    this.cameras = {};
  }

  addDrawing(step: number, drawing: FoldVideoFilmDrawing): void {
    this.asked(step);
    this.drawings[step] = drawing;
    this.under[step] = undefined;
    this.cameras = { ...this.cameras, drawn: undefined };
  }

  /** How much of its paper each step is seen with as it starts (`FoldVideoStudio.spans`). */
  spans(): readonly number[] {
    const camera = this.cameraFor(false);
    if (!camera) throw new Error('The video still lacks some of its steps.');
    return camera.spans();
  }

  /** What one picture is drawn from; null until every step is in. */
  frameAt({ range, moment, look, size }: FoldVideoPicture): FoldVideoFrame | null {
    const camera = this.cameraFor(look.diagrams);
    if (!camera) return null;
    const { step, fold } = moment;
    const { number, words } = this.steps[step]!;
    const { pattern } = this.steps[step]!;
    const { style } = look;
    const { paper: name, progress, shot, picture } = camera.sceneAt(moment, look, size);
    const paper = { paper: this.paperOf(name)!, progress, shot, style };
    const layers: FoldVideoLayer[] = [{ share: 1, paper, drawing: null, window: null }];
    const drawing = look.diagrams && moment.marks > 0 ? this.drawings[step] : undefined;
    if (drawing) {
      const { place, ...parts } = drawing;
      layers.push({
        share: moment.marks,
        paper: this.underMarks(step, paper, picture, place),
        drawing: { drawing: place, ...parts, shot: picture },
        window: null,
      });
    }
    const boxes = foldVideoLayout(look, size);
    return {
      size,
      background: look.background,
      layers: whatShows(layers),
      style,
      pattern: (pattern && boxes.pattern && { step, pattern, box: boxes.pattern }) ?? null,
      caption: boxes.words && { step, number, sentence: words, box: boxes.words },
      next: this.paperAfter(step, fold, range.last),
    };
  }

  /** A step's paper as it is under its marks. */
  private underMarks(
    step: number,
    shown: FoldVideoShownPaper,
    picture: FoldVideoShot,
    marks: FoldVideoDrawingPlace
  ): FoldVideoShownPaper {
    const { paper, progress, shot } = shown;
    if (this.under[step] === undefined)
      this.under[step] = foldPaperUnderMarks(paper, progress, liesIn(picture, shot), marks);
    const under = this.under[step];
    return under ? { ...shown, paper: under, progress: 1 } : shown;
  }

  private asked(step: number): FoldVideoScript['steps'][number] {
    const asked = this.script.steps[step];
    if (!asked) throw new RangeError(`The video has no step ${step}`);
    return asked;
  }

  /** Null until every step is in: where one is seen from depends on the others. */
  private cameraFor(diagrams: boolean): FoldVideoCamera | null {
    const steps = this.steps.flatMap((step) => step ?? []);
    if (steps.length < this.steps.length) return null;
    const camera = (drawings?: readonly (FoldVideoDrawingPlace | undefined)[]) =>
      new FoldVideoCamera(
        foldVideoTrack(
          steps.map(({ reach }) => reach),
          drawings
        )
      );
    return diagrams
      ? (this.cameras.drawn ??= camera(this.drawings.map((drawing) => drawing?.place)))
      : (this.cameras.bare ??= camera());
  }

  private paperOf({ step, leg }: FoldVideoPaperName): FoldMovingPaper | null {
    const read = this.steps[step];
    return (leg === null ? read?.opening?.paper : read?.legs[leg]?.paper) ?? null;
  }

  private paperAfter(step: number, fold: number, last: number): FoldMovingPaper | null {
    for (let k = step; k <= last; k += 1) {
      const legs = this.steps[k]!.legs.slice(k === step ? fold + 1 : 0);
      const paper = legs.find((leg) => leg.paper)?.paper;
      if (paper) return paper;
    }
    return null;
  }
}

/** Takes the frame of a paper that `shot` is of to that of the flat picture `picture` is the same shot of. */
function liesIn(picture: FoldVideoShot, shot: FoldVideoShot): FoldFrameMotion {
  const r = multiplyMat3(transposeMat3(picture.rotation), shot.rotation);
  const [x, y, z] = applyMat3(r, shot.centre);
  const [a, b, c] = picture.centre;
  return { r, t: [a - x, b - y, c - z] };
}

/** The layers from the last one that is whole: nothing shows of those before it. */
const whatShows = (layers: readonly FoldVideoLayer[]) =>
  layers.slice(layers.map(({ share }) => share >= 1).lastIndexOf(true));

/** Whether two frames are one picture. */
export function sameFoldVideoFrame(a: FoldVideoFrame, b: FoldVideoFrame): boolean {
  return (
    a.style === b.style &&
    a.background === b.background &&
    a.size.width === b.size.width &&
    a.size.height === b.size.height &&
    a.caption?.step === b.caption?.step &&
    a.pattern?.step === b.pattern?.step &&
    a.layers.length === b.layers.length &&
    a.layers.every((layer, k) => sameLayer(layer, b.layers[k]!))
  );
}

function sameLayer(a: FoldVideoLayer, b: FoldVideoLayer): boolean {
  return (
    a.share === b.share &&
    a.paper?.paper === b.paper?.paper &&
    a.paper?.progress === b.paper?.progress &&
    a.paper?.style === b.paper?.style &&
    a.drawing?.drawing === b.drawing?.drawing &&
    a.drawing?.paper === b.drawing?.paper &&
    a.drawing?.marks === b.drawing?.marks &&
    a.window?.window === b.window?.window &&
    sameShot(a.paper?.shot, b.paper?.shot) &&
    sameShot(a.drawing?.shot, b.drawing?.shot) &&
    sameShot(a.window?.shot, b.window?.shot)
  );
}

function sameShot(a: FoldVideoShot | undefined, b: FoldVideoShot | undefined): boolean {
  if (!a || !b) return a === b;
  return (
    a.scale === b.scale &&
    a.radius === b.radius &&
    sameNumbers(a.principal, b.principal) &&
    sameNumbers(a.centre, b.centre) &&
    sameNumbers(a.rotation, b.rotation)
  );
}

const sameNumbers = (a: readonly number[], b: readonly number[]) =>
  a.every((value, k) => value === b[k]);
