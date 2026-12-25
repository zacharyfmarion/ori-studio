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
import type { FoldVideoStudioClient, ReadFoldVideo, ReadFoldVideoMarks } from './foldVideo';
import { foldVideoMarksReader, type FoldVideoMarksOf } from './foldVideoMarksSource';
import { foldVideoReader } from './foldVideoSource';
import { startFoldVideoStudio } from './foldVideoStudioClient';

export interface FoldVideoServices {
  startStudio: () => FoldVideoStudioClient;
  read: ReadFoldVideo;
  readMarks: ReadFoldVideoMarks;
  fileService: () => FileService;
  clock: FoldTransportClock;
}

/** What a step's caption says. */
export type FoldVideoSentence = (t: TFunction, step: FoldSentenceStep) => string;

/** What the Diagram says of a step and draws on it. Handed in, since Fold does not import the Diagram. */
export interface FoldVideoDiagram {
  sentence: FoldVideoSentence;
  marksOf: FoldVideoMarksOf;
}

export function foldVideoServices(
  t: TFunction,
  { sentence, marksOf }: FoldVideoDiagram
): FoldVideoServices {
  const session = foldSession();
  return {
    startStudio: startFoldVideoStudio,
    read: foldVideoReader({ session, t, sentence }),
    readMarks: foldVideoMarksReader({ session, t, marksOf }),
    fileService: getFileService,
    clock: browserClock,
  };
}
