/**
 * A diagram that was read (`readDiagram.ts`), drawn in a paper style: all that a
 * player draws from (`diagram/player/recordedDiagram.ts`), and a picture of each
 * step for where it does not run.
 */
import { nextFoldTask } from '../../fold/engine/foldSearch';
import { FoldVideoFilm } from '../../fold/video/foldVideoFilm';
import { unlessStopped } from '../../fold/video/unlessStopped';
import type { PaperStyle } from '../../lib/paper/paperStyle';
import { isTurn, type DiagramDocument } from '../document/diagramDocument';
import {
  RECORDED_DIAGRAM_VERSION,
  type RecordedDiagram,
  type RecordedDrawing,
  type RecordedStep,
} from '../player/recordedDiagram';
import { recordPatterns } from '../player/recordedPatterns';
import { diagramVideoTurnPose } from '../video/diagramVideoPose';
import type { DiagramReading } from './readDiagram';
import { recordDrawing } from './recordDrawing';
import { stepCard } from './stepCards';

export interface DiagramRecording {
  diagram: RecordedDiagram;
  /** A step's picture as its card has it, as a `data:` URL; null for one with none. */
  cards: readonly (string | null)[];
}

export interface RecordDiagramOptions {
  document: Pick<DiagramDocument, 'assets' | 'hanStyle'>;
  style: PaperStyle;
  signal: AbortSignal;
  /** How much of it is done, from 0 to 1. */
  onProgress: (share: number) => void;
}

/** Null once stopped. */
export async function recordDiagram(
  { script, steps: readings }: DiagramReading,
  { document, style, signal, onProgress }: RecordDiagramOptions
): Promise<DiagramRecording | null> {
  const wait = unlessStopped(signal);
  const film = new FoldVideoFilm(script);
  readings.forEach(({ read }, k) => film.addStep(k, read));
  const spans = film.spans();
  const steps: RecordedStep[] = [];
  const cards: (string | null)[] = [];
  try {
    for (const [k, { entry, read, folds, apart = false, spread, footings }] of readings.entries()) {
      const pose = read.pose ?? diagramVideoTurnPose();
      const isAlone = read.opening === null;
      const asked = { entry, assets: document.assets, pose, span: spans[k]!, style };
      // Of a turn there is only a symbol, for where there is no paper to turn.
      const drawing: RecordedDrawing | null =
        isTurn(entry) && !isAlone
          ? null
          : await wait(recordDrawing({ ...asked, hanStyle: document.hanStyle }, footings));
      const nothing = { ...pose.box, paper: null, marks: [], reach: 0 };
      const { pattern: _pattern, ...own } = read;
      steps.push({
        isTurn: isTurn(entry),
        read: own,
        folds,
        apart,
        drawing: drawing ?? (isAlone ? nothing : null),
        spread,
      });
      cards.push(await wait(stepCard(entry, document, style)));
      onProgress((k + 1) / readings.length);
      // The window goes on answering meanwhile.
      await wait(nextFoldTask());
    }
  } catch (error) {
    if (signal.aborted) return null;
    throw error;
  }
  const patterns = recordPatterns(readings.map(({ read }) => read.pattern));
  return { diagram: { version: RECORDED_DIAGRAM_VERSION, style, script, steps, patterns }, cards };
}
