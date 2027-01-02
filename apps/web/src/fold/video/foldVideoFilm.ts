/**
 * A video as pictures (`foldVideo.ts`): its steps' papers, drawings and words,
 * joined into what any one picture of it is drawn from. Pure, so the preview
 * and the file cannot differ.
 */
import { multiplyMat3, transposeMat3 } from '@treemaker/origami-simulator';
import type { PaperScene } from '../../lib/paper/paperScene';
import { paperStyleValueEquals, type PaperStyle } from '../../lib/paper/paperStyle';
import { applyMat3 } from '../canvas/placed/foldPlacedCamera';
import type { FoldFrameMotion } from '../canvas/placed/foldPlacedViews';
import type { FoldMovingPaper } from '../engine/foldEngineMotionWire';
import { foldPaperUnderMarks } from './foldPaperUnderMarks';
import type {
  FoldVideoDrawingPlace,
  FoldVideoLook,
  FoldVideoPicture,
  FoldVideoScript,
  FoldVideoShot,
  FoldVideoSize,
  FoldVideoStepRead,
  FoldVideoWindow,
} from './foldVideo';
import { FoldVideoCamera } from './foldVideoCamera';
import { foldVideoLayout, type FoldVideoBox } from './foldVideoLayout';
import type { FoldVideoMoment } from './foldVideoPlan';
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
  /** What its words start with. */
  number: number | null;
  reach: FoldVideoReach;
}

/** A step's drawing as the film knows it: where it goes, and which of its pictures there are. */
export interface FoldVideoFilmDrawing extends Pick<FoldVideoShownDrawing, 'paper' | 'marks'> {
  place: FoldVideoDrawingPlace;
}
const NO_DRAWING = { place: null, paper: false, marks: false };

export class FoldVideoFilm {
  private readonly steps: (FilmStep | undefined)[];
  private readonly drawings: (FoldVideoFilmDrawing | undefined)[];
  /** The paper each step's marks are laid on, without the lines they are drawn along: null where they are along none. Found once it is asked for. */
  private readonly under: (FoldMovingPaper | null | undefined)[] = [];
  /** The style asked for last, in the light of each step that has its own. */
  private lit: { style: PaperStyle; steps: PaperStyle[] } | null = null;
  /** Where it is seen from, with the drawings of its steps and without: each found once it is asked for. */
  private cameras: { bare?: FoldVideoCamera; drawn?: FoldVideoCamera } = {};

  constructor(private readonly script: FoldVideoScript) {
    this.steps = script.steps.map(() => undefined);
    this.drawings = script.steps.map(() => undefined);
  }

  addStep(step: number, read: FoldVideoStepRead): void {
    const { number } = this.asked(step);
    const written = this.script.hidesNumbers ? null : number;
    this.steps[step] = { ...read, number: written, reach: foldVideoReach(read) };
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

  /** What one picture is drawn from; null until every step is in, and the drawing of any it shows that has no paper. */
  frameAt({ range, moment, look, size }: FoldVideoPicture): FoldVideoFrame | null {
    const { step, fold, fading } = moment;
    const shows = (k: number) => this.steps[k]!.opening !== null || this.drawings[k] !== undefined;
    if (!this.steps.every(Boolean) || !shows(step) || (fading && !shows(fading.step))) return null;
    const { number, words, pattern } = this.steps[step]!;
    const layers = this.layersAt(moment, look, size);
    if (fading) {
      const still = { from: fading.step, to: fading.step, settled: 1 };
      // Neither moves nor has marks on their way by then: one layer is all there is of each.
      const other = this.layersAt({ ...fading, camera: still }, look, size).at(-1)!;
      layers.push({ ...other, share: fading.share });
    }
    const boxes = foldVideoLayout(look, size);
    return {
      size,
      background: look.background,
      layers: whatShows(layers),
      style: look.style,
      pattern: (pattern && boxes.pattern && { step, pattern, box: boxes.pattern }) ?? null,
      caption: boxes.words && { step, number, sentence: words, box: boxes.words },
      next: this.paperAfter(step, fold, range.last),
    };
  }

  /** What shows of a step: its paper, as one step shows it and then as the next does, and its marks over that. */
  private layersAt(
    moment: Omit<FoldVideoMoment, 'fading'>,
    look: FoldVideoLook,
    size: FoldVideoSize
  ): FoldVideoLayer[] {
    const { step, marks } = moment;
    const { from, to, settled } = moment.camera;
    const camera = this.cameraFor(look.diagrams)!;
    const scene = camera.sceneAt(moment, look, size);
    /** In the light of one step and through its outline. */
    const shownBy = (k: number, share = 1): FoldVideoLayer => {
      const window = this.steps[k]!.pose?.window;
      return {
        share,
        paper: scene.paper && {
          paper: this.paperOf(scene.paper.name)!,
          progress: scene.paper.progress,
          shot: scene.paper.shot,
          style: this.styleOf(k, look.style),
        },
        drawing: null,
        window: window ? { window, shot: camera.planeOf(k, scene) } : null,
      };
    };
    const { place, ...parts } = this.drawings[step] ?? NO_DRAWING;
    const drawn = place && { drawing: place, shot: camera.planeOf(step, scene), ...parts };

    const paper = shownBy(from);
    // Where there is no paper at all, a turn between two of them, its marks are the step.
    const alone = drawn && { ...drawn, marks: drawn.marks && !drawn.paper };
    const layers = [scene.paper ? paper : { ...paper, drawing: alone }];
    if (to !== null && this.isShownOtherwise(from, to)) layers.push(shownBy(to, settled));
    if (drawn && look.diagrams && marks > 0) {
      const own = shownBy(step, marks);
      const under = drawn.paper ? null : own.paper && this.underMarks(step, own.paper, drawn);
      layers.push({ ...own, paper: under, drawing: drawn });
    }
    return layers;
  }

  /** Whether one paper is another picture as another step shows it. */
  private isShownOtherwise(step: number, other: number): boolean {
    const [a, b] = [this.steps[step]!, this.steps[other]!];
    if (a === b) return false;
    // By value: a step comes to its studio as a copy.
    return !paperStyleValueEquals(a.light, b.light) || Boolean(a.pose?.window ?? b.pose?.window);
  }

  /** The look of the paper in the light of a step. */
  private styleOf(step: number, style: PaperStyle): PaperStyle {
    const { light } = this.steps[step]!;
    if (!light) return style;
    if (this.lit?.style !== style) this.lit = { style, steps: [] };
    return (this.lit.steps[step] ??= { ...style, light });
  }

  /** A step's paper as it is under its marks. */
  private underMarks(
    step: number,
    shown: FoldVideoShownPaper,
    marks: FoldVideoShownDrawing
  ): FoldVideoShownPaper {
    const { paper, progress, shot } = shown;
    if (this.under[step] === undefined) {
      const lies = liesIn(marks.shot, shot);
      this.under[step] = foldPaperUnderMarks(paper, progress, lies, marks.drawing);
    }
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
      const { opening, legs } = this.steps[k]!;
      const [first] = legs;
      // One that its first fold moves shows as that fold's from the start.
      const rests = k > step && !(first?.paper && !first.cut);
      const later = [rests ? opening : null, ...legs.slice(k > step ? 0 : fold + 1)];
      const paper = later.find((one) => one?.paper)?.paper;
      if (paper) return paper;
    }
    return null;
  }
}

/** Takes the frame of a paper that `shot` is of to that of the flat picture `picture` is the same shot of. */
export function liesIn(picture: FoldVideoShot, shot: FoldVideoShot): FoldFrameMotion {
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
    // An outline goes along with what it shows.
    sameShot(a.paper?.shot, b.paper?.shot) &&
    sameShot(a.drawing?.shot, b.drawing?.shot)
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
