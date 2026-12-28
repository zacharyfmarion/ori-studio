/**
 * The preview of a video: what time it is in it, and the picture of that time
 * (`foldVideo.ts`).
 *
 * Free of React: a window that rendered for every picture would starve the loop
 * that asks for them, so only its leaves listen (`subscribe`). Time is read off
 * the clock, never counted in pictures, and one picture is asked for at a time,
 * each for the time it is by then: drawn slowly the video skips, but it never
 * plays in slow motion.
 */
import type { FoldTransportClock } from '../../lib/foldMotion/foldTransport';
import type { FoldOrbitAngles } from '../canvas/placed/foldPlacedCamera';
import { FOLD_TURN_VIEW } from '../canvas/placed/foldPlacedViews';
import type { FoldVideoLook, FoldVideoPicture, FoldVideoRange, FoldVideoSize } from './foldVideo';
import {
  FOLD_VIDEO_LEAD_MS,
  foldVideoFrameMs,
  foldVideoFrames,
  foldVideoLength,
  foldVideoMomentAt,
  foldVideoSamePlace,
  foldVideoStepStart,
  type FoldVideoPlan,
} from './foldVideoPlan';

/** What plays: which steps, when, and what the viewer chose but for the turn of the model. */
export interface FoldVideoProgramme {
  plan: FoldVideoPlan;
  range: FoldVideoRange;
  look: Omit<FoldVideoLook, 'orbit'>;
  /** The diagrams it opens with are still to come: how long it is depends on them, and only its first picture shows. */
  waits?: boolean;
}

/** Where the pictures go, and the size in pixels it has room for, in the file's proportions. */
export interface FoldVideoScreen {
  size: FoldVideoSize;
  /** Takes the picture: it is the screen's to close. */
  show: (picture: ImageBitmap) => void;
}

/** A place in the video, in whole frames of the file. */
export interface FoldVideoPosition {
  frame: number;
  frames: number;
}

/** Whether there is a picture to look at yet, and whether the last one could be drawn. */
export type FoldVideoPictureState = 'none' | 'shown' | 'failed';

/** What the window can see of the player. */
interface FoldVideoPlayerState {
  playing: boolean;
  /** Its first picture is all there is, for now: see {@link FoldVideoProgramme.waits}. */
  waits: boolean;
  position: FoldVideoPosition;
  picture: FoldVideoPictureState;
}

export interface FoldVideoPlayerOptions {
  clock: FoldTransportClock;
  draw: (picture: FoldVideoPicture) => Promise<ImageBitmap | null>;
  /** A picture could not be drawn; said once until one can be again. */
  onFailed: (cause: unknown) => void;
}

export class FoldVideoPlayer {
  private programme: FoldVideoProgramme | null = null;
  private screen: FoldVideoScreen | null = null;
  private orbit: FoldOrbitAngles = FOLD_TURN_VIEW;

  /** The place the clock counts from, and since when: null while the video stands still. */
  private from = 0;
  private since: number | null = null;
  private frame = 0;
  /** Plays once the picture of now is up, so no moment is lost to a slow first one, or while there is no screen. */
  private playsNext = false;

  /** The studio is free for pictures: not before every step is in, nor while it makes the file. */
  private drawable = false;
  private drawing: Promise<void> | null = null;
  /** Something has changed since the picture under way was asked for. */
  private stale = false;

  private state: FoldVideoPlayerState = {
    playing: false,
    waits: false,
    position: { frame: 0, frames: 0 },
    picture: 'none',
  };
  private readonly listeners = new Set<() => void>();

  constructor(private readonly options: FoldVideoPlayerOptions) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly playing = (): boolean => this.state.playing;
  readonly waits = (): boolean => this.state.waits;
  /** The same object until the frame or the length changes. */
  readonly position = (): FoldVideoPosition => this.state.position;
  readonly picture = (): FoldVideoPictureState => this.state.picture;

  /** The same steps keep their place and go on as they were; other steps start over. */
  setProgramme(programme: FoldVideoProgramme): void {
    const was = this.programme;
    const at =
      was && isSameRange(was.range, programme.range) ? placeIn(programme, was, this.at()) : 0;
    this.programme = programme;
    this.moveTo(at);
  }

  /** Null while there is nowhere to show a picture: it stands still, and plays on from there once there is. */
  setScreen(screen: FoldVideoScreen | null): void {
    this.screen = screen;
    if (screen) {
      this.ask();
    } else if (this.since !== null) {
      this.stopClock(this.at());
      this.playsNext = true;
      this.publish();
    }
  }

  turn(orbit: FoldOrbitAngles): void {
    this.orbit = orbit;
    this.ask();
  }

  /** The studio has more to draw from than when the last picture was asked for. */
  readonly refresh = (): void => this.ask();

  /** From the beginning, every step being in; `plays` from when its first picture is up. */
  begin(plays: boolean): void {
    this.drawable = true;
    this.stand(0);
    this.playsNext = plays;
  }

  /** Stand still and ask for no more pictures. Resolves once none is under way: the studio does one thing at a time. */
  async hold(): Promise<void> {
    this.drawable = false;
    this.stand(this.at());
    await this.drawing;
  }

  /** The studio is free again after {@link hold}. */
  release(): void {
    this.drawable = true;
    this.ask();
  }

  /** Another studio takes over: there is nothing to show, or to ask for, until {@link begin}. */
  reset(): void {
    void this.hold();
    this.publish('none');
  }

  /** On from here, or over again from the end. */
  play(): void {
    if (!this.drawable || this.programme?.waits) return;
    const at = this.at();
    this.run(at < this.length() ? at : 0);
  }

  pause(): void {
    this.stand(this.at());
  }

  toggle(): void {
    if (this.since === null) this.play();
    else this.pause();
  }

  /** Stand still at a frame of the file. */
  seek(frame: number): void {
    if (!this.programme || this.programme.waits) return;
    const isLast = frame >= this.state.position.frames;
    this.stand(isLast ? this.length() : frame * foldVideoFrameMs(this.programme.plan));
  }

  /** To the start of the step after, or back to the start of this one and then of the one before. */
  skip(by: -1 | 1): void {
    if (!this.programme || this.programme.waits) return;
    const { plan, range } = this.programme;
    const at = this.at();
    const { step } = foldVideoMomentAt(plan, range, at);
    const begun = at - foldVideoStepStart(plan, range, step) > FOLD_VIDEO_LEAD_MS;
    const next = by > 0 ? step + 1 : begun ? step : Math.max(range.first, step - 1);
    this.moveTo(next > range.last ? this.length() : foldVideoStepStart(plan, range, next));
  }

  /** Milliseconds from the start of the range, at normal speed. */
  private at(): number {
    if (this.since === null || !this.programme) return this.from;
    const played = (this.options.clock.now() - this.since) * this.programme.plan.pace.rate;
    return Math.min(this.length(), this.from + played);
  }

  private length(): number {
    return this.programme ? foldVideoLength(this.programme.plan, this.programme.range) : 0;
  }

  /** Go there and carry on as it was: playing, about to, or standing still. */
  private moveTo(at: number): void {
    this.from = at;
    if (this.since !== null) this.since = this.options.clock.now();
    this.publish();
    this.ask();
  }

  private run(at: number): void {
    this.playsNext = false;
    this.from = at;
    this.since = this.options.clock.now();
    if (this.frame === 0) this.frame = this.options.clock.requestFrame(this.tick);
    this.publish();
    this.ask();
  }

  private stand(at: number): void {
    this.stopClock(at);
    this.publish();
    this.ask();
  }

  private stopClock(at: number): void {
    this.from = at;
    this.since = null;
    this.playsNext = false;
    if (this.frame !== 0) this.options.clock.cancelFrame(this.frame);
    this.frame = 0;
  }

  private readonly tick = (): void => {
    this.frame = 0;
    if (this.at() >= this.length()) {
      this.stand(this.length());
      return;
    }
    this.frame = this.options.clock.requestFrame(this.tick);
    this.publish();
    this.ask();
  };

  /** Ask for the picture of now, or let the one under way finish and ask then. */
  private ask(): void {
    const { programme, screen } = this;
    if (!this.drawable || !programme || !screen) return;
    this.stale = this.drawing !== null;
    if (this.stale) return;
    const { plan, range, look } = programme;
    this.drawing = this.options
      .draw({
        range,
        moment: foldVideoMomentAt(plan, range, this.at()),
        look: { ...look, orbit: this.orbit },
        size: screen.size,
      })
      .then((picture) => this.drawn(picture, screen), this.failed);
  }

  private drawn(picture: ImageBitmap | null, screen: FoldVideoScreen): void {
    this.drawing = null;
    // On the screen it was asked for, though that may be out of sight by now: the studio would not
    // draw the same one again.
    if (picture) screen.show(picture);
    // Null for the picture that is up, or before the first while a step's drawing is still to come.
    const isUp = picture !== null || this.state.picture !== 'none';
    if (isUp) this.publish('shown');
    if (this.stale) this.ask();
    else if (isUp && this.playsNext && this.screen) this.play();
  }

  /** Stands still without asking again, which would fail for ever: the next change asks. */
  private readonly failed = (cause: unknown): void => {
    this.drawing = null;
    this.stopClock(this.at());
    const said = this.state.picture === 'failed';
    this.publish('failed');
    if (!said) this.options.onFailed(cause);
  };

  private now(): FoldVideoPosition {
    if (!this.programme || this.programme.waits) return { frame: 0, frames: 0 };
    const { plan, range } = this.programme;
    const frames = foldVideoFrames(plan, range);
    return { frame: Math.min(frames, Math.round(this.at() / foldVideoFrameMs(plan))), frames };
  }

  /** Tell the listeners, if there is anything new to see. */
  private publish(picture = this.state.picture): void {
    const was = this.state;
    const playing = this.since !== null;
    const waits = this.programme?.waits === true;
    const { frame, frames } = this.now();
    const moved = frame !== was.position.frame || frames !== was.position.frames;
    const same = playing === was.playing && waits === was.waits && picture === was.picture;
    if (!moved && same) return;
    this.state = { playing, waits, picture, position: moved ? { frame, frames } : was.position };
    for (const listener of this.listeners) listener();
  }
}

/** Where a programme shows what another of the same steps shows at `at`. */
function placeIn(
  { plan, range, look }: FoldVideoProgramme,
  was: FoldVideoProgramme,
  at: number
): number {
  // Diagrams that were just asked for are shown at once, from the one of the step on screen.
  if (look.diagrams && !was.look.diagrams) {
    const { step } = foldVideoMomentAt(was.plan, range, at);
    return foldVideoStepStart(plan, range, step) + FOLD_VIDEO_LEAD_MS;
  }
  return foldVideoSamePlace(was.plan, plan, range, at);
}

function isSameRange(a: FoldVideoRange | undefined, b: FoldVideoRange): boolean {
  return a !== undefined && a.first === b.first && a.last === b.last;
}
