/**
 * The studio of one video (`foldVideo.ts`), over whatever draws its pictures
 * and writes its file. It runs in a worker (`workers/foldVideoWorker.ts`), so
 * a recording never holds up the window, and it lets the worker's messages in
 * as it goes, so that one can be stopped.
 */
import { WebGlContextLostError } from '@treemaker/origami-simulator';
import type { PaperStyle } from '../../lib/paper/paperStyle';
import type { Mp4Writer } from '../../lib/video/mp4Writer';
import type { FoldMovingPaper } from '../engine/foldEngineMotionWire';
import {
  FOLD_VIDEO_FPS,
  FOLD_VIDEO_RATES,
  FOLD_VIDEO_SIZES,
  type FoldVideoSize,
  type FoldVideoStudio,
} from './foldVideo';
import { FoldVideoFilm, sameFoldVideoFrame, type FoldVideoFrame } from './foldVideoFilm';
import { foldVideoLength } from './foldVideoPlan';

/** Where pictures are drawn (`foldVideoSurface.ts`). */
export interface FoldVideoCanvas {
  /** Have a paper ready before it is drawn. */
  prepare: (paper: FoldMovingPaper) => void;
  /** Let go of every paper but these. */
  keep: (papers: readonly FoldMovingPaper[]) => void;
  draw: (frame: FoldVideoFrame, style: PaperStyle) => void;
  /** The picture just drawn, handed over. */
  take: () => ImageBitmap;
  /** The picture just drawn as RGBA pixels, its bottom row first. */
  read: (pixels: Uint8Array) => void;
}

export interface FoldVideoStudioTools {
  /** Null where this browser cannot draw a video. */
  openCanvas: () => FoldVideoCanvas | null;
  /** Whether this browser can write a video of each shape. */
  canWrite: () => Promise<boolean>;
  openFile: (size: FoldVideoSize) => Promise<Mp4Writer>;
  /** Lets in the messages that have come. */
  nextTask: () => Promise<void>;
  /** Milliseconds, monotonic. */
  now: () => number;
}

/** The most panels kept ready to draw: dozens of the usual papers, or a few of the largest. */
const MOST_PANELS = 20_000;

/** How long a recording works before it looks up, in milliseconds. */
const LOOK_UP_MS = 40;

export function createFoldVideoStudio(tools: FoldVideoStudioTools): FoldVideoStudio {
  let film: FoldVideoFilm | null = null;
  let style: PaperStyle | null = null;
  let canvas: FoldVideoCanvas | null = null;
  /** The papers the canvas has ready, the last used first. */
  let ready: FoldMovingPaper[] = [];
  let shown: FoldVideoFrame | null = null;
  let recording: { stopped: boolean; file: Mp4Writer | null } | null = null;

  const opened = () => {
    if (!film || !style) throw new Error('The video has not been opened.');
    return { film, style };
  };

  /** Makes a paper ready, and lets go of those used longest ago once there are too many. */
  const prepare = (paper: FoldMovingPaper) => {
    if (ready[0] !== paper) ready = [paper, ...ready.filter((other) => other !== paper)];
    let panels = 0;
    const kept = ready.findIndex((one, k) => {
      panels += one.ring_start.length - 1;
      return k > 1 && panels > MOST_PANELS;
    });
    if (kept >= 0) {
      ready = ready.slice(0, kept);
      canvas?.keep(ready);
    }
    canvas?.prepare(paper);
  };

  /** Draws on the canvas there is, or on another where that is gone. */
  const paintOnce = (frame: FoldVideoFrame): FoldVideoCanvas => {
    if (!canvas) {
      canvas = tools.openCanvas();
      ready = [];
    }
    if (!canvas) throw new Error('This browser cannot draw the video.');
    prepare(frame.paper);
    canvas.draw(frame, opened().style);
    return canvas;
  };

  const paint = (frame: FoldVideoFrame): FoldVideoCanvas => {
    try {
      return paintOnce(frame);
    } catch (error) {
      if (!(error instanceof WebGlContextLostError)) throw error;
      // The browser took the canvas back (a graphics reset, too many in use): start another.
      canvas = null;
      return paintOnce(frame);
    }
  };

  return {
    async open(script, opening) {
      film = new FoldVideoFilm(script, opening);
      style = script.style;
      canvas = tools.openCanvas();
      return { draws: canvas !== null, records: canvas !== null && (await tools.canWrite()) };
    },

    async addStep(step, legs, words) {
      opened().film.addStep(step, legs, words);
    },

    async draw({ range, at, look, size }) {
      const frame = opened().film.frameAt(range, at, look, size);
      if (!frame || (shown && sameFoldVideoFrame(shown, frame))) return null;
      const picture = paint(frame).take();
      shown = frame;
      const { next } = frame;
      // Once this picture is on its way, so that the next paper does not start with a stumble. If it
      // cannot be made ready, drawing it will say so.
      if (next && !ready.includes(next))
        void tools
          .nextTask()
          .then(() => prepare(next))
          .catch(() => undefined);
      return picture;
    },

    async record({ range, speed, look }, onProgress) {
      const { film } = opened();
      const run: NonNullable<typeof recording> = { stopped: false, file: null };
      recording = run;
      const size = FOLD_VIDEO_SIZES[look.shape];
      // How much of the plan passes between two frames.
      const step = (1000 / FOLD_VIDEO_FPS) * FOLD_VIDEO_RATES[speed];
      const frames = Math.round(foldVideoLength(film.plan, range) / step);
      try {
        const file = await tools.openFile(size);
        run.file = file;
        if (run.stopped) file.cancel();
        const pixels = new Uint8Array(size.width * size.height * 4);
        let last: FoldVideoFrame | null = null;
        let lookedUp = tools.now();
        for (let k = 0; k < frames; k += 1) {
          const frame = film.frameAt(range, k * step, look, size);
          if (!frame) throw new Error('The video still lacks some of its steps.');
          const same = last !== null && sameFoldVideoFrame(last, frame);
          if (!same) paint(frame).read(pixels);
          last = frame;
          await file.add(same ? null : pixels);
          if (tools.now() - lookedUp < LOOK_UP_MS) continue;
          onProgress(k / frames);
          await tools.nextTask();
          lookedUp = tools.now();
        }
        return await file.finish();
      } catch (error) {
        run.file?.cancel();
        if (run.stopped) return null;
        throw error;
      } finally {
        if (recording === run) recording = null;
      }
    },

    async stop() {
      if (!recording) return;
      recording.stopped = true;
      recording.file?.cancel();
    },
  };
}
