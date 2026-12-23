/**
 * The crease pattern Pose folds a step from, and the capture session those
 * folds are held in: Edit's pattern, asked for again at each capture, or the
 * step's own, opened at the first capture and kept until the step is left, so
 * that a drag pays for one engine and not one a frame.
 *
 * Each pattern has a session of its own. Two kernels number their figures
 * alike, so a figure is only ever freed, turned or drawn through the session
 * that folded it.
 */
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import type {
  DiagramCapturePattern,
  DiagramCaptureStore,
  LentCapturePattern,
} from '../../store/workspaceStore/diagramCapture';
import {
  EDIT_FIGURE_HANDLES,
  editPattern,
  stepPattern,
} from '../../store/workspaceStore/diagramPatternSources';
import { cpDocumentOf } from '../document/cpDocumentAsset';
import { isCpDocumentAsset, ownsPattern, type DiagramCpSource } from '../document/diagramDocument';
import type { CaptureSession, CaptureSessionDeps } from './captureSession';
import type { DiagramPattern } from './patternSource';

export interface PosePatterns {
  /** The session of the pattern folded last. */
  readonly session: CaptureSession;
  /** What a capture of the step is taken from: its own pattern is lent, and stays open. */
  captureFrom(source: DiagramCpSource): DiagramCapturePattern | LentCapturePattern;
  /** The step's pattern as it is now, waiting for nothing; null with none. */
  document(source: DiagramCpSource): OristudioCpDocumentSnapshot | null;
  /**
   * Let go of a pattern the step no longer has, and of what was folded from
   * it; whether it did. Not while a capture of it runs.
   */
  follow(): boolean;
  /** Let go of them all, for good or until the next capture. Not while a capture runs. */
  close(): void;
}

export function createPosePatterns(
  store: DiagramCaptureStore,
  /** The step's source as it is now; null once it has none to pose. */
  source: () => DiagramCpSource | null,
  sessionOn: (handles: Pick<CaptureSessionDeps, 'retain' | 'release' | 'epoch'>) => CaptureSession
): PosePatterns {
  const edit = sessionOn(EDIT_FIGURE_HANDLES);
  let own: { pattern: DiagramPattern; session: CaptureSession } | null = null;

  const ownDocument = (of: DiagramCpSource | null): OristudioCpDocumentSnapshot | null => {
    if (!ownsPattern(of)) return null;
    const asset = store.get().diagram?.assets[of.pattern];
    return isCpDocumentAsset(asset) ? cpDocumentOf(asset) : null;
  };
  /** The step's own pattern when last looked at; null while it has none. */
  let last = ownDocument(source());

  const closeOwn = () => {
    own?.session.dispose();
    void own?.pattern.close();
    own = null;
  };

  return {
    get session() {
      return own?.session ?? edit;
    },
    captureFrom(of) {
      if (!ownsPattern(of)) return {};
      return {
        pattern: of.pattern,
        lent: () => {
          if (!own) {
            const pattern = stepPattern(store, of.pattern);
            own = pattern && { pattern, session: sessionOn(pattern.handles) };
          }
          return own?.pattern ?? null;
        },
      };
    },
    document: (of) => (ownsPattern(of) ? ownDocument(of) : (editPattern(store)?.document ?? null)),
    follow() {
      const now = ownDocument(source());
      if (now === last) return false;
      last = now;
      edit.dispose();
      closeOwn();
      return true;
    },
    close() {
      edit.dispose();
      closeOwn();
    },
  };
}
