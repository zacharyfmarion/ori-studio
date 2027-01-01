/**
 * What the Web page tab works with for the diagram that is open, as
 * `diagram/video/diagramVideoServices.ts` gathers it for the Video tab.
 */
import type { TFunction } from 'i18next';
import { prepareConnected } from '../../layer-spread/prepareConnected';
import { getFileService, type FileService } from '../../platform/fileService';
import type { DiagramDocument } from '../document/diagramDocument';
import { diagramVideoReaders } from '../video/diagramVideoReader';
import { openDiagramToRead } from '../video/diagramVideoServices';
import type { DiagramReading } from './readDiagram';
import { readDiagram } from './readDiagram';
import type { SolveSpread } from './recordLayers';

export interface WebPageServices {
  /** As it was when the window opened. */
  document: DiagramDocument;
  /** Works out how its paper moves and its layers open; null once stopped. */
  read: (
    signal: AbortSignal,
    onProgress: (share: number) => void
  ) => Promise<DiagramReading | null>;
  loadPage: () => Promise<{ script: string; style: string }>;
  fileService: () => FileService;
}

export function webPageServices(t: TFunction): WebPageServices {
  const opened = openDiagramToRead(t, 'diagram:web-page-export');
  return {
    document: opened.document,
    read: (signal, onProgress) =>
      readDiagram({
        readerOf: (onSource) => diagramVideoReaders({ ...opened, onSource }).read,
        solve: solvedUntil(signal),
        signal,
        onProgress,
      }),
    loadPage: () => import('virtual:diagram-page'),
    fileService: getFileService,
  };
}

/** The app's own solver, which lets go of what nobody waits for any more. */
function solvedUntil(signal: AbortSignal): SolveSpread {
  return async (fold) => {
    const { promise, release } = prepareConnected(fold);
    signal.addEventListener('abort', release, { once: true });
    try {
      return await promise;
    } finally {
      signal.removeEventListener('abort', release);
      release();
    }
  };
}
