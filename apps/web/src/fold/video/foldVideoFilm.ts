/**
 * A sequence as pictures (`foldVideo.ts`): its steps' papers, marks and words,
 * joined into what any one picture of it is drawn from. Pure, so the preview
 * and the file cannot differ.
 */
import type { FoldMovingPaper, FoldStill } from '../engine/foldEngineMotionWire';
import type {
  FoldVideoMarks,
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
  marks: FoldVideoMarks;
  /** How much of them shows, 0 to 1. */
  shown: number;
  /** Where the flat picture they are laid on is seen from. */
  shot: FoldVideoShot;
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

interface FilmStep extends FoldVideoStepRead {
  number: number | null;
  reach: FoldVideoReach;
}

export class FoldVideoFilm {
  private readonly steps: (FilmStep | undefined)[];
  private readonly marks: (FoldVideoMarks | undefined)[];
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

  addMarks(step: number, marks: FoldVideoMarks): void {
    this.asked(step);
    this.marks[step] = marks;
    this.tracks = { ...this.tracks, marked: undefined };
  }

  /** What one picture is drawn from; null until every step is in. */
  frameAt({ range, moment, look, size }: FoldVideoPicture): FoldVideoFrame | null {
    const track = this.trackOf(look.diagrams);
    if (!track) return null;
    const { step, fold } = moment;
    const { number, words } = this.steps[step]!;
    const { paper, progress, shot, picture } = foldVideoShotAt(track, moment, look, size);
    const marks = look.diagrams && moment.marks > 0 ? this.marks[step] : undefined;
    const box = foldVideoLayout(look, size).words;
    return {
      size,
      paper: this.paperOf(paper) ?? this.opening.paper,
      progress,
      shot,
      marks: marks ? { marks, shown: moment.marks, shot: picture } : null,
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
