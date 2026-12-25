/**
 * A sequence as pictures (`foldVideo.ts`): its steps' papers, marks and words,
 * joined into what any one picture of it is drawn from. Pure, so the preview
 * and the file cannot differ.
 */
import { multiplyMat3, transposeMat3 } from '@treemaker/origami-simulator';
import { applyMat3 } from '../canvas/placed/foldPlacedCamera';
import { FOLD_TURN_VIEW, type FoldFrameMotion } from '../canvas/placed/foldPlacedViews';
import type { FoldMovingPaper, FoldStill } from '../engine/foldEngineMotionWire';
import { foldPaperUnderMarks } from './foldPaperUnderMarks';
import type {
  FoldVideoLook,
  FoldVideoMarksPlace,
  FoldVideoPicture,
  FoldVideoScript,
  FoldVideoShot,
  FoldVideoSize,
  FoldVideoStepRead,
} from './foldVideo';
import {
  foldVideoReach,
  foldVideoShotAt,
  foldVideoTrack,
  type FoldVideoReach,
  type FoldVideoTrack,
} from './foldVideoCamera';
import { foldVideoLayout, type FoldVideoBox } from './foldVideoLayout';

/** What a step says, and where in the picture. */
export interface FoldVideoCaption {
  step: number;
  number: number | null;
  sentence: string;
  box: FoldVideoBox;
}

/** A step's marks over its paper. */
export interface FoldVideoShownMarks {
  marks: FoldVideoMarksPlace;
  /** How much of them shows, 0 to 1. */
  shown: number;
  /** Where the flat picture they are laid on is seen from. */
  shot: FoldVideoShot;
  /** The paper without the lines they are drawn along, which go as they come; null where they are along none. */
  under: FoldMovingPaper | null;
}

/** Everything one picture is drawn from. */
export interface FoldVideoFrame {
  size: FoldVideoSize;
  paper: FoldMovingPaper;
  /** How far along its motion the paper is. */
  progress: number;
  shot: FoldVideoShot;
  /** Null while there are none to see. */
  marks: FoldVideoShownMarks | null;
  /** The color behind it, as `#rrggbb`. */
  background: string;
  /** Null without captions. */
  caption: FoldVideoCaption | null;
  /** The next paper to move, for a painter to have ready; null once there is none. */
  next: FoldMovingPaper | null;
}

/** The picture its steps' paper is measured in ({@link FoldVideoFilm.spans}). */
const USUAL_LOOK: FoldVideoLook = {
  captions: true,
  diagrams: false,
  background: '#ffffff',
  orbit: FOLD_TURN_VIEW,
};
const USUAL_SIZE: FoldVideoSize = { width: 1, height: 1 };

interface FilmStep extends FoldVideoStepRead {
  number: number | null;
  reach: FoldVideoReach;
}

export class FoldVideoFilm {
  private readonly steps: (FilmStep | undefined)[];
  private readonly marks: (FoldVideoMarksPlace | undefined)[];
  /** The paper each step's marks are laid on (`FoldVideoShownMarks.under`), found once it is asked for. */
  private readonly under: (FoldMovingPaper | null | undefined)[] = [];
  /** Where it is seen from, with the marks of its steps and without: each found once it is asked for. */
  private tracks: { bare?: FoldVideoTrack; marked?: FoldVideoTrack } = {};

  constructor(
    private readonly script: FoldVideoScript,
    private readonly opening: FoldStill
  ) {
    this.steps = script.steps.map(() => undefined);
    this.marks = script.steps.map(() => undefined);
  }

  addStep(step: number, read: FoldVideoStepRead): void {
    const { number } = this.asked(step);
    this.steps[step] = { ...read, number, reach: foldVideoReach(read.legs) };
    this.tracks = {};
  }

  addMarks(step: number, marks: FoldVideoMarksPlace): void {
    this.asked(step);
    this.marks[step] = marks;
    this.under[step] = undefined;
    this.tracks = { ...this.tracks, marked: undefined };
  }

  /** How much of its paper each step is seen with as it starts (`FoldVideoStudio.spans`). */
  spans(): readonly number[] {
    const track = this.trackOf(false);
    if (!track) throw new Error('The video still lacks some of its steps.');
    return this.steps.map((_, step) => {
      const camera = { from: step, to: step, settled: 1 };
      const start = { step, marks: 0, fold: 0, progress: 0, camera };
      return USUAL_SIZE.width / foldVideoShotAt(track, start, USUAL_LOOK, USUAL_SIZE).shot.scale;
    });
  }

  /** What one picture is drawn from; null until every step is in. */
  frameAt({ range, moment, look, size }: FoldVideoPicture): FoldVideoFrame | null {
    const track = this.trackOf(look.diagrams);
    if (!track) return null;
    const { step, fold } = moment;
    const { number, words } = this.steps[step]!;
    const scene = foldVideoShotAt(track, moment, look, size);
    const { progress, shot, picture } = scene;
    const paper = this.paperOf(scene.paper) ?? this.opening.paper;
    const marks = look.diagrams && moment.marks > 0 ? this.marks[step] : undefined;
    if (marks && this.under[step] === undefined)
      this.under[step] = foldPaperUnderMarks(paper, progress, liesIn(picture, shot), marks);
    const box = foldVideoLayout(look, size).words;
    return {
      size,
      paper,
      progress,
      shot,
      marks: marks
        ? { marks, shown: moment.marks, shot: picture, under: this.under[step] ?? null }
        : null,
      background: look.background,
      caption: box && { step, number, sentence: words, box },
      next: this.paperAfter(step, fold, range.last),
    };
  }

  private asked(step: number): FoldVideoScript['steps'][number] {
    const asked = this.script.steps[step];
    if (!asked) throw new RangeError(`The video has no step ${step}`);
    return asked;
  }

  /** Null until every step is in: where one is seen from depends on the others. */
  private trackOf(diagrams: boolean): FoldVideoTrack | null {
    const steps = this.steps.flatMap((step) => step ?? []);
    if (steps.length < this.steps.length) return null;
    const reaches = steps.map(({ reach }) => reach);
    return diagrams
      ? (this.tracks.marked ??= foldVideoTrack(this.opening, reaches, this.marks))
      : (this.tracks.bare ??= foldVideoTrack(this.opening, reaches));
  }

  private paperOf(name: { step: number; leg: number } | null): FoldMovingPaper | null {
    return name && (this.steps[name.step]?.legs[name.leg]?.paper ?? null);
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

/** Whether two frames are one picture. */
export function sameFoldVideoFrame(a: FoldVideoFrame, b: FoldVideoFrame): boolean {
  return (
    a.paper === b.paper &&
    a.progress === b.progress &&
    a.marks?.marks === b.marks?.marks &&
    a.marks?.shown === b.marks?.shown &&
    a.background === b.background &&
    a.size.width === b.size.width &&
    a.size.height === b.size.height &&
    a.caption?.step === b.caption?.step &&
    sameShot(a.shot, b.shot)
  );
}

function sameShot(a: FoldVideoShot, b: FoldVideoShot): boolean {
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
