/**
 * What the Web page tab works with for the diagram that is open, as
 * `diagram/video/diagramVideoServices.ts` gathers it for the Video tab.
 */
import type { TFunction } from 'i18next';
import { prepareConnected } from '../../layer-spread/prepareConnected';
import { lazyModule } from '../../lib/lazyModule';
import { getFileService, type FileService } from '../../platform/fileService';
import type { DiagramDocument } from '../document/diagramDocument';
import { diagramVideoReaders } from '../video/diagramVideoReader';
import { openDiagramToRead } from '../video/diagramVideoServices';
import { readDiagram, type DiagramReading } from './readDiagram';
import type { SolveSpread } from './recordLayers';
import { writeWebPage, type WriteWebPage } from './writeWebPage';

/** What runs in the page, as its own build wrote it (`vite/diagramPage.ts`). */
export interface WebPageCode {
  /** As it can stand in an element of a page, and the hash that says it is that one. */
  script: string;
  scriptHash: string;
  /** Where the script can also be had, for as long as the app is open. */
  scriptUrl: string;
  style: string;
}

export interface WebPageServices {
  /** As it was when the window opened. */
  document: DiagramDocument;
  /** Works out how its paper moves and its layers open; null once stopped. */
  read: (
    signal: AbortSignal,
    onProgress: (share: number) => void
  ) => Promise<DiagramReading | null>;
  loadPage: () => Promise<WebPageCode>;
  write: WriteWebPage;
  fileService: () => FileService;
}

const code = lazyModule<WebPageCode>(async () => {
  const { script, scriptHash, style } = await import('virtual:diagram-page');
  const scriptUrl = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }));
  return { script, scriptHash, scriptUrl, style };
});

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
    // A reload by itself would close the diagram.
    loadPage: () => code.load({ reload: false }),
    write: writeWebPage,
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
