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
import type { FoldVideoStudioClient, ReadFoldVideo, ReadFoldVideoDrawings } from './foldVideo';
import { foldVideoDrawingsReader, type FoldVideoDrawingOf } from './foldVideoDrawingsSource';
import { foldVideoReader } from './foldVideoSource';
import { startFoldVideoStudio } from './foldVideoStudioClient';

export interface FoldVideoServices {
  startStudio: () => FoldVideoStudioClient;
  read: ReadFoldVideo;
  readDrawings: ReadFoldVideoDrawings;
  fileService: () => FileService;
  clock: FoldTransportClock;
}

/** What a step's caption says. */
export type FoldVideoSentence = (t: TFunction, step: FoldSentenceStep) => string;

/** What the Diagram says of a step and draws on it. Handed in, since Fold does not import the Diagram. */
export interface FoldVideoDiagram {
  sentence: FoldVideoSentence;
  drawingOf: FoldVideoDrawingOf;
}

export function foldVideoServices(
  t: TFunction,
  { sentence, drawingOf }: FoldVideoDiagram
): FoldVideoServices {
  const session = foldSession();
  return {
    startStudio: startFoldVideoStudio,
    read: foldVideoReader({ session, t, sentence }),
    readDrawings: foldVideoDrawingsReader({ session, t, drawingOf }),
    fileService: getFileService,
    clock: browserClock,
  };
}
