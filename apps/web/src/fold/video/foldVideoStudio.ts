/**
 * The studio of one video (`foldVideo.ts`), over whatever draws its pictures
 * and writes its file. It runs in a worker (`workers/foldVideoWorker.ts`), so
 * a recording never holds up the window, and it lets the worker's messages in
 * as it goes, so that one can be stopped.
 */
import { WebGlContextLostError } from '@treemaker/origami-simulator';
import { paperStyleEquals, type PaperStyle } from '../../lib/paper/paperStyle';
import type { Mp4Writer } from '../../lib/video/mp4Writer';
import type { FoldMovingPaper } from '../engine/foldEngineMotionWire';
import type {
  FoldVideoDrawing,
  FoldVideoDrawingPlace,
  FoldVideoLook,
  FoldVideoSize,
  FoldVideoStudio,
} from './foldVideo';
import { FoldVideoFilm, sameFoldVideoFrame, type FoldVideoFrame } from './foldVideoFilm';
import { foldVideoFrameMs, foldVideoFrames, foldVideoMomentAt } from './foldVideoPlan';

/** The pictures of a step's drawing, opened. */
export type FoldVideoDrawnPictures = Pick<FoldVideoDrawing, 'paper' | 'marks'>;

/** The drawings that are open, by their places. */
export type FoldVideoOpenDrawings = ReadonlyMap<FoldVideoDrawingPlace, FoldVideoDrawnPictures>;

/** Where pictures are drawn (`foldVideoSurface.ts`). */
export interface FoldVideoCanvas {
  /** Have a paper ready before it is drawn. */
  prepare: (paper: FoldMovingPaper) => void;
  /** Let go of every paper but these. */
  keep: (papers: readonly FoldMovingPaper[]) => void;
  /** `drawings` has every one that the frame shows. */
  draw: (frame: FoldVideoFrame, drawings: FoldVideoOpenDrawings) => void;
  /** The picture just drawn, handed over. */
  take: () => ImageBitmap;
  /** The picture just drawn as the encoder takes it, in an array that is used again for the next. */
  read: () => Uint8Array;
}

export interface FoldVideoStudioTools {
  /** Null where this browser cannot draw a video. */
  openCanvas: () => FoldVideoCanvas | null;
  /** Whether this browser can write a video of that size. */
  canWrite: (size: FoldVideoSize) => Promise<boolean>;
  openFile: (size: FoldVideoSize) => Promise<Mp4Writer>;
  /** A picture in the little room of a file; it is used up. */
  packPicture: (picture: ImageBitmap) => Promise<Blob>;
  openPicture: (packed: Blob) => Promise<ImageBitmap>;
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
  let canvas: FoldVideoCanvas | null = null;
  /** The papers the canvas has ready, the last used first. */
  let ready: FoldMovingPaper[] = [];
  /** The pictures of each step's drawing. */
  const packed = new WeakMap<FoldVideoDrawingPlace, Record<'paper' | 'marks', Blob | null>>();
  /** Those shown last, opened: a step shows its own for a few seconds and is done with them. */
  const drawings = new Map<FoldVideoDrawingPlace, FoldVideoDrawnPictures>();
  /** The style asked for last. Every message brings its own copy, and for another one the painter would mix its pens anew. */
  let style: PaperStyle | null = null;
  let shown: FoldVideoFrame | null = null;
  let recording: { stopped: boolean; file: Mp4Writer | null } | null = null;

  const opened = () => {
    if (!film) throw new Error('The video has not been opened.');
    return film;
  };

  const settled = (look: FoldVideoLook): FoldVideoLook => {
    if (!style || !paperStyleEquals(style, look.style)) style = look.style;
    return { ...look, style };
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

  const pack = async (picture: ImageBitmap | null) => picture && tools.packPicture(picture);
  const unpack = async (picture: Blob | null) => picture && tools.openPicture(picture);

  /** Opens the drawings a frame shows, in place of the last ones. */
  const openDrawings = async ({ layers }: FoldVideoFrame): Promise<FoldVideoOpenDrawings> => {
    const asked = new Set(layers.flatMap(({ drawing }) => drawing?.drawing ?? []));
    if (asked.size === 0) return drawings;
    for (const [place, { paper, marks }] of drawings) {
      if (asked.has(place)) continue;
      paper?.close();
      marks?.close();
      drawings.delete(place);
    }
    for (const place of asked) {
      if (drawings.has(place)) continue;
      const { paper, marks } = packed.get(place)!;
      drawings.set(place, { paper: await unpack(paper), marks: await unpack(marks) });
    }
    return drawings;
  };

  /** Draws on the canvas there is, or on another where that is gone. */
  const paintOnce = (frame: FoldVideoFrame, drawn: FoldVideoOpenDrawings): FoldVideoCanvas => {
    if (!canvas) {
      canvas = tools.openCanvas();
      ready = [];
    }
    if (!canvas) throw new Error('This browser cannot draw the video.');
    // The one that shows least last: it is on its way in, or out, and first to be let go.
    for (const { paper } of [...frame.layers].reverse()) if (paper) prepare(paper.paper);
    canvas.draw(frame, drawn);
    return canvas;
  };

  /** Draws a frame, and has the picture off the canvas before the browser can take that back. */
  const paint = async <Picture>(
    frame: FoldVideoFrame,
    off: (canvas: FoldVideoCanvas) => Picture
  ): Promise<Picture> => {
    const drawn = await openDrawings(frame);
    try {
      return off(paintOnce(frame, drawn));
    } catch (error) {
      if (!(error instanceof WebGlContextLostError)) throw error;
      // The browser took the canvas back (a graphics reset, too many in use): start another.
      canvas = null;
      return off(paintOnce(frame, drawn));
    }
  };

  return {
    async open(script) {
      film = new FoldVideoFilm(script);
      canvas = tools.openCanvas();
      return canvas !== null;
    },

    canRecord: (size) => tools.canWrite(size),

    async addStep(step, read) {
      opened().addStep(step, read);
    },

    spans: async () => opened().spans(),

    async addDrawing(step, { paper, marks, ...place }) {
      const film = opened();
      packed.set(place, { paper: await pack(paper), marks: await pack(marks) });
      film.addDrawing(step, { place, paper: paper !== null, marks: marks !== null });
    },

    async draw(asked) {
      const frame = opened().frameAt({ ...asked, look: settled(asked.look) });
      if (!frame || (shown && sameFoldVideoFrame(shown, frame))) return null;
      const picture = await paint(frame, (canvas) => canvas.take());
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

    async record(video, onProgress) {
      const film = opened();
      const { range, plan, size } = video;
      const look = settled(video.look);
      const run: NonNullable<typeof recording> = { stopped: false, file: null };
      recording = run;
      const frames = foldVideoFrames(plan, range);
      try {
        const file = await tools.openFile(size);
        run.file = file;
        if (run.stopped) file.cancel();
        let last: { frame: FoldVideoFrame; picture: Uint8Array } | null = null;
        let lookedUp = tools.now();
        for (let k = 0; k < frames; k += 1) {
          const moment = foldVideoMomentAt(plan, range, k * foldVideoFrameMs(plan));
          const frame = film.frameAt({ range, moment, look, size });
          if (!frame) throw new Error('The video still lacks some of its steps.');
          if (!last || !sameFoldVideoFrame(last.frame, frame))
            last = { frame, picture: await paint(frame, (canvas) => canvas.read()) };
          await file.add(last.picture);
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
