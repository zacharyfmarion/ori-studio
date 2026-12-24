/**
 * Draws a sequence's video and writes its file (`fold/video/foldVideoStudio.ts`).
 * One is started for each export window and ended with it, with everything it
 * holds.
 */
import { expose, transfer } from 'comlink';
import { nextFoldTask } from '../fold/engine/foldSearch';
import {
  FOLD_VIDEO_FPS,
  FOLD_VIDEO_SIZES,
  type FoldVideoSize,
  type FoldVideoStudio,
} from '../fold/video/foldVideo';
import { createFoldVideoStudio } from '../fold/video/foldVideoStudio';
import { FoldVideoSurface } from '../fold/video/foldVideoSurface';
import { canWriteMp4, openMp4Writer, type Mp4Format } from '../lib/video/mp4Writer';

/**
 * Bits a second the encoder may spend for each pixel. At 1 the thin lines of a
 * model with many layers smear while it moves; from 3 up the file grows no more,
 * and its pictures are the drawn ones to the eye.
 */
const BITS_PER_PIXEL = 3;

const formatOf = ({ width, height }: FoldVideoSize): Mp4Format => ({
  width,
  height,
  fps: FOLD_VIDEO_FPS,
  bitrate: Math.round(width * height * BITS_PER_PIXEL),
});

const studio = createFoldVideoStudio({
  openCanvas: () => FoldVideoSurface.open(),
  canWrite: async () => {
    const sizes = Object.values(FOLD_VIDEO_SIZES);
    const answers = await Promise.all(sizes.map((size) => canWriteMp4(formatOf(size))));
    return answers.every(Boolean);
  },
  openFile: (size) => openMp4Writer(formatOf(size), { bottomRowFirst: true }),
  nextTask: nextFoldTask,
  now: () => performance.now(),
});

const api: FoldVideoStudio = {
  ...studio,
  draw: async (picture) => {
    const drawn = await studio.draw(picture);
    return drawn && transfer(drawn, [drawn]);
  },
  record: async (recording, onProgress) => {
    const file = await studio.record(recording, onProgress);
    return file && transfer(file, [file.buffer]);
  },
};

expose(api);
