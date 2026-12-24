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
import {
  FOLD_VIDEO_FPS,
  FOLD_VIDEO_RATES,
  type FoldVideoPicture,
  type FoldVideoRange,
  type FoldVideoShape,
  type FoldVideoSize,
  type FoldVideoSpeed,
} from './foldVideo';
import {
  FOLD_VIDEO_LEAD_MS,
  foldVideoLength,
  foldVideoMomentAt,
  foldVideoStepStart,
  type FoldVideoPlan,
} from './foldVideoPlan';

/** What plays: which steps, how fast, and whether their words show. */
export interface FoldVideoProgramme {
  plan: FoldVideoPlan;
  range: FoldVideoRange;
  speed: FoldVideoSpeed;
  captions: boolean;
}

/** Where the pictures go, and the shape and the size in pixels it has room for. */
export interface FoldVideoScreen {
  shape: FoldVideoShape;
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
  /** Plays once the picture of now is up, so no moment is lost to a slow first one. */
  private playsNext = false;

  /** The studio is free for pictures: not before every step is in, nor while it makes the file. */
  private drawable = false;
  private drawing: Promise<void> | null = null;
  /** Something has changed since the picture under way was asked for. */
  private stale = false;

  private state: FoldVideoPlayerState = {
    playing: false,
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
  /** The same object until the frame or the length changes. */
  readonly position = (): FoldVideoPosition => this.state.position;
  readonly picture = (): FoldVideoPictureState => this.state.picture;

  /** The same steps keep their place and go on as they were; other steps start over. */
  setProgramme(programme: FoldVideoProgramme): void {
    const at = isSameRange(this.programme?.range, programme.range) ? this.at() : 0;
    this.programme = programme;
    this.moveTo(at);
  }

  /** Null while there is nowhere to show a picture. */
  setScreen(screen: FoldVideoScreen | null): void {
    this.screen = screen;
    this.ask();
  }

  turn(orbit: FoldOrbitAngles): void {
    this.orbit = orbit;
    this.ask();
  }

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

  /** Ask once more for the picture that could not be drawn. */
  retry(): void {
    this.ask();
  }

  /** On from here, or over again from the end. */
  play(): void {
    if (!this.drawable) return;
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
    const isLast = frame >= this.state.position.frames;
    this.stand(isLast ? this.length() : frame * this.frameMs());
  }

  /** To the start of the step after, or back to the start of this one and then of the one before. */
  skip(by: -1 | 1): void {
    if (!this.programme) return;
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
    const played = (this.options.clock.now() - this.since) * FOLD_VIDEO_RATES[this.programme.speed];
    return Math.min(this.length(), this.from + played);
  }

  private length(): number {
    return this.programme ? foldVideoLength(this.programme.plan, this.programme.range) : 0;
  }

  /** How much of the plan's time one frame of the file is. */
  private frameMs(): number {
    return ((this.programme ? FOLD_VIDEO_RATES[this.programme.speed] : 1) * 1000) / FOLD_VIDEO_FPS;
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
    this.drawing = this.options
      .draw({
        range: programme.range,
        at: this.at(),
        look: { shape: screen.shape, captions: programme.captions, orbit: this.orbit },
        size: screen.size,
      })
      .then(this.drawn, this.failed);
  }

  private readonly drawn = (picture: ImageBitmap | null): void => {
    this.drawing = null;
    if (picture && this.screen) this.screen.show(picture);
    else picture?.close();
    this.publish('shown');
    if (this.stale) this.ask();
    else if (this.playsNext) this.play();
  };

  /** Stands still without asking again, which would fail for ever: the next change asks. */
  private readonly failed = (cause: unknown): void => {
    this.drawing = null;
    this.stopClock(this.at());
    const said = this.state.picture === 'failed';
    this.publish('failed');
    if (!said) this.options.onFailed(cause);
  };

  /** Tell the listeners, if there is anything new to see. */
  private publish(picture = this.state.picture): void {
    const was = this.state;
    const playing = this.since !== null;
    const frames = Math.round(this.length() / this.frameMs());
    const frame = Math.min(frames, Math.round(this.at() / this.frameMs()));
    const moved = frame !== was.position.frame || frames !== was.position.frames;
    if (!moved && playing === was.playing && picture === was.picture) return;
    this.state = { playing, picture, position: moved ? { frame, frames } : was.position };
    for (const listener of this.listeners) listener();
  }
}

function isSameRange(a: FoldVideoRange | undefined, b: FoldVideoRange): boolean {
  return a !== undefined && a.first === b.first && a.last === b.last;
}
