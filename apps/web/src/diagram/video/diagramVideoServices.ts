/**
 * What the video's window works with for the diagram that is open, as
 * `fold/video/foldVideoServices.ts` gathers it for a sequence: the diagram and
 * what its pictures are linked to, the sequence in Fold and the crease pattern
 * in Edit, as they are now, while the window is opening.
 */
import type { TFunction } from 'i18next';
import type { FoldVideoServices } from '../../fold/video/foldVideoServices';
import { startFoldVideoStudio } from '../../fold/video/foldVideoStudioClient';
import { browserClock } from '../../lib/foldMotion/foldTransport';
import { reportError } from '../../monitoring';
import { getFileService } from '../../platform/fileService';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { storePaperFacesBackfill } from '../../store/workspaceStore/diagramPaperFaces';
import { editLinkContext } from '../../store/workspaceStore/diagramPatternSources';
import { foldSequenceSessionRuntime, foldSession } from '../../store/workspaceStore/foldSession';
import { shownFoldSequence } from '../../store/workspaceStore/foldState';
import { diagramVideoReaders } from './diagramVideoReader';

export function diagramVideoServices(t: TFunction): FoldVideoServices {
  const { getState: get, setState: set } = useWorkspaceStore;
  const state = get();
  // The window opens for a diagram, and closes with it.
  const document = state.diagram!;
  return {
    startStudio: startFoldVideoStudio,
    ...diagramVideoReaders({
      document,
      sequence: shownFoldSequence(state)?.document ?? null,
      selected: state.diagramSelectedStepId,
      session: foldSession,
      runtime: foldSequenceSessionRuntime,
      editPattern: () => editLinkContext({ get }),
      paperFaces: storePaperFacesBackfill({ get, set }, { paperOnly: true }),
      t,
      // The video goes on without that step's folds: no failure of the export's.
      onUnanswered: (cause) =>
        reportError(cause, { surface: 'diagram:video-export', tags: { stage: 'step' } }),
    }),
    fileService: getFileService,
    clock: browserClock,
  };
}
