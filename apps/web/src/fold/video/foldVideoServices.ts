/**
 * What the video's window works with: a studio of its own, the reader of the
 * shown sequence, the save dialog and the clock it plays by. The app's are
 * gathered here; a test hands the window its own.
 */
import type { TFunction } from 'i18next';
import { browserClock, type FoldTransportClock } from '../../lib/foldMotion/foldTransport';
import { getFileService, type FileService } from '../../platform/fileService';
import { foldSession } from '../../store/workspaceStore/foldSession';
import type { FoldSession } from '../session/foldSession';
import type { FoldSentenceStep } from '../stepSentence';
import type { FoldVideoStudioClient, ReadFoldVideo } from './foldVideo';

export interface FoldVideoServices {
  startStudio: () => FoldVideoStudioClient;
  read: ReadFoldVideo;
  fileService: () => FileService;
  clock: FoldTransportClock;
}

/** What a step's caption says. */
export type FoldVideoSentence = (t: TFunction, step: FoldSentenceStep) => string;

export function foldVideoServices(words: {
  t: TFunction;
  sentence: FoldVideoSentence;
}): FoldVideoServices {
  return {
    startStudio: startFoldVideoStudio,
    read: foldVideoReader({ session: foldSession(), ...words }),
    fileService: getFileService,
    clock: browserClock,
  };
}

// `foldVideoSource.ts` and `foldVideoStudioClient.ts` are being written beside this window.
// These two stand in for their imports until then: the window says that it could not read
// the steps.

function foldVideoReader(_options: {
  session: FoldSession;
  t: TFunction;
  sentence: FoldVideoSentence;
}): ReadFoldVideo {
  return () => Promise.reject(new Error('Reading a sequence for a video is not built yet.'));
}

function startFoldVideoStudio(): FoldVideoStudioClient {
  throw new Error('The video studio is not built yet.');
}
