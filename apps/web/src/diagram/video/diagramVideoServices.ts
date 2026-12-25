/**
 * What the video's window works with for the diagram that is open, as
 * `fold/video/foldVideoServices.ts` gathers it for a sequence: the diagram and
 * the sequence it is linked to as they are now, while the window is opening.
 */
import type { TFunction } from 'i18next';
import type { FoldVideoServices } from '../../fold/video/foldVideoServices';
import { startFoldVideoStudio } from '../../fold/video/foldVideoStudioClient';
import { browserClock } from '../../lib/foldMotion/foldTransport';
import { reportError } from '../../monitoring';
import { getFileService } from '../../platform/fileService';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { foldSession } from '../../store/workspaceStore/foldSession';
import { shownFoldSequence } from '../../store/workspaceStore/foldState';
import { diagramVideoReaders } from './diagramVideoReader';

export function diagramVideoServices(t: TFunction): FoldVideoServices {
  const state = useWorkspaceStore.getState();
  // The window opens for a diagram, and closes with it.
  const document = state.diagram!;
  return {
    startStudio: startFoldVideoStudio,
    ...diagramVideoReaders({
      document,
      sequence: shownFoldSequence(state)?.document ?? null,
      selected: state.diagramSelectedStepId,
      session: foldSession,
      t,
      // The video goes on without that step's folds: no failure of the export's.
      onUnanswered: (cause) =>
        reportError(cause, { surface: 'diagram:video-export', tags: { stage: 'step' } }),
    }),
    fileService: getFileService,
    clock: browserClock,
  };
}
