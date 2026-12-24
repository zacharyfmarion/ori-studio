/**
 * What the video's window works with: a studio of its own, the reader of the
 * shown sequence, the save dialog and the clock it plays by. The app's are
 * gathered here; a test hands the window its own.
 */
import type { TFunction } from 'i18next';
import { browserClock, type FoldTransportClock } from '../../lib/foldMotion/foldTransport';
import { getFileService, type FileService } from '../../platform/fileService';
import { foldSession } from '../../store/workspaceStore/foldSession';
import type { FoldSentenceStep } from '../stepSentence';
import type { FoldVideoStudioClient, ReadFoldVideo } from './foldVideo';
import { foldVideoReader } from './foldVideoSource';
import { startFoldVideoStudio } from './foldVideoStudioClient';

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
