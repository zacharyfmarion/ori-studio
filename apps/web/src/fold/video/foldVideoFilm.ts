/**
 * A sequence as pictures (`foldVideo.ts`): its script, its steps' papers and
 * their words, joined into what any one picture of it is drawn from. Pure, so
 * the preview and the file cannot differ.
 */
import type { FoldMotionLeg, FoldMovingPaper, FoldStill } from '../engine/foldEngineMotionWire';
import type {
  FoldVideoLook,
  FoldVideoRange,
  FoldVideoScript,
  FoldVideoShot,
  FoldVideoSize,
} from './foldVideo';
import {
  foldVideoReach,
  foldVideoShotAt,
  foldVideoTrack,
  type FoldVideoReach,
  type FoldVideoTrack,
} from './foldVideoCamera';
import { foldVideoLayout, type FoldVideoBox } from './foldVideoLayout';
import { foldVideoMomentAt, planFoldVideo, type FoldVideoPlan } from './foldVideoPlan';

/** What a step says, and where in the picture. */
export interface FoldVideoCaption {
  step: number;
  number: number | null;
  sentence: string;
  box: FoldVideoBox;
}

/** Everything one picture is drawn from. */
export interface FoldVideoFrame {
  size: FoldVideoSize;
  paper: FoldMovingPaper;
  /** How far along its motion the paper is. */
  progress: number;
  shot: FoldVideoShot;
  /** Null without captions. */
  caption: FoldVideoCaption | null;
  /** The next paper to move, for a painter to have ready; null once there is none. */
  next: FoldMovingPaper | null;
}

interface FilmStep {
  legs: readonly FoldMotionLeg[];
  reach: FoldVideoReach;
  words: string;
}

export class FoldVideoFilm {
  readonly plan: FoldVideoPlan;
  private readonly steps: (FilmStep | undefined)[];
  /** Null until every step is in: where one is seen from depends on the others. */
  private track: FoldVideoTrack | null = null;

  constructor(
    private readonly script: FoldVideoScript,
    private readonly opening: FoldStill
  ) {
    this.plan = planFoldVideo(script.steps);
    this.steps = script.steps.map(() => undefined);
    this.follow();
  }

  addStep(step: number, legs: readonly FoldMotionLeg[], words: string): void {
    const asked = this.script.steps[step];
    if (legs.length !== asked?.folds.length)
      throw new RangeError(`Step ${step} has ${legs.length} motions for ${asked?.folds.length}`);
    this.steps[step] = { legs, reach: foldVideoReach(legs), words };
    this.follow();
  }

  /** What is drawn `at` milliseconds into a range, at normal speed; null until every step is in. */
  frameAt(
    range: FoldVideoRange,
    at: number,
    look: FoldVideoLook,
    size: FoldVideoSize
  ): FoldVideoFrame | null {
    if (!this.track) return null;
    const moment = foldVideoMomentAt(this.plan, range, at);
    const { paper, progress, shot } = foldVideoShotAt(this.track, moment, look, size);
    const box = foldVideoLayout(look, size).words;
    const { step, fold } = moment;
    return {
      size,
      paper: this.paperOf(paper) ?? this.opening.paper,
      progress,
      shot,
      caption: box && {
        step,
        number: this.script.steps[step]!.number,
        sentence: this.steps[step]!.words,
        box,
      },
      next: this.paperAfter(step, fold, range.last),
    };
  }

  private follow(): void {
    const reaches = this.steps.map((step) => step?.reach);
    if (reaches.every((reach) => reach !== undefined))
      this.track = foldVideoTrack(this.opening, reaches);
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
