/**
 * Reads the diagram into a video's studio
 * (`implementation-plans/fold-video-export.md`, part 7): its steps as
 * `diagramVideoSteps.ts` makes them out, each with its words, its camera, its
 * crease pattern and the way its paper moves; and then what the Diagram draws
 * of them.
 *
 * Pure but for what it is handed: no React, no store, no worker of its own.
 */
import { multiplyMat3, transposeMat3 } from '@treemaker/origami-simulator';
import type { TFunction } from 'i18next';
import { foldHomeRotation } from '../../fold/canvas/placed/foldPlacedCamera';
import {
  composeFrameMotion,
  foldFrameMotionOf,
  type FoldFrameMotion,
} from '../../fold/canvas/placed/foldPlacedViews';
import type { FoldSequenceDocument } from '../../fold/document/foldSequenceDocument';
import type { FoldMotionLeg } from '../../fold/engine/foldEngineMotionWire';
import type { FoldSession } from '../../fold/session/foldSession';
import { foldStepSentence } from '../../fold/stepSentence';
import type {
  FoldVideoDrawing,
  FoldVideoPose,
  FoldVideoStepFound,
  FoldVideoStepRead,
  FoldVideoStudio,
  ReadFoldVideo,
  ReadFoldVideoDrawings,
} from '../../fold/video/foldVideo';
import { FOLD_VIDEO_NO_MOTION, FOLD_VIDEO_TURN_MS } from '../../fold/video/foldVideoPace';
import { foldVideoPatternOf, type FoldVideoPatternState } from '../../fold/video/foldVideoPattern';
import type { FoldVideoServices } from '../../fold/video/foldVideoServices';
import { unlessStopped } from '../../fold/video/unlessStopped';
import type { PaperScene } from '../../lib/paper/paperScene';
import { cardOnTable } from '../capture/spatialPoseCarry';
import { cardOf } from '../capture/stepCards';
import {
  isTurn,
  type DiagramDocument,
  type DiagramEntry,
  type DiagramStep,
  type DiagramTurn,
} from '../document/diagramDocument';
import { diagramVideoDrawing } from './diagramVideoDrawing';
import {
  holdDiagramVideoEngine,
  type DiagramVideoEngine,
  type DiagramVideoMotion,
} from './diagramVideoEngine';
import { diagramVideoPatterns } from './diagramVideoPattern';
import { diagramVideoPose, diagramVideoTurnPose } from './diagramVideoPose';
import {
  diagramVideoScript,
  diagramVideoSteps,
  linkedFoldSteps,
  type DiagramVideoPaper,
  type DiagramVideoStates,
  type DiagramVideoStep,
} from './diagramVideoSteps';

export interface DiagramVideoReaderOptions {
  document: DiagramDocument;
  /** The sequence Fold shows; null for none. */
  sequence: FoldSequenceDocument | null;
  /** The entry selected in the Diagram; null for none. */
  selected: string | null;
  /** The session that has `sequence`. Asked for only where a step is linked to it, so that the engine starts for no other diagram. */
  session: () => FoldSession;
  t: TFunction;
  /** Hears why a step stands still, or has no paper, that the engine had no answer for. */
  onUnanswered: (cause: unknown) => void;
}

/** A step as it was read, and the paper it leaves; null for one without. */
interface ReadStep {
  read: FoldVideoStepRead & { pose: FoldVideoPose };
  found: FoldVideoStepFound;
  left: LyingPaper | null;
}

/** The paper the video has come to. */
interface LyingPaper {
  /** The state it is in, by the step of the sequence that folds to it; null for the sheet. */
  id: string | null;
  state: FoldVideoPatternState;
  /** Where it is seen from, in its own frame, and in what light. */
  camera: FoldVideoPose;
  light: DiagramStep['light'];
}

/** What a step plays that the engine has no answer for. */
const NO_FOLDS: Omit<DiagramVideoMotion, 'state'> = { legs: [], folds: [], collapsed: [] };

/** A step as its drawing is asked for. */
interface DrawnStep {
  entry: DiagramEntry;
  pose: FoldVideoPose;
  /** Its drawing is all there is of it. */
  alone: boolean;
}

export function diagramVideoReaders({
  document,
  sequence,
  selected,
  session,
  t,
  onUnanswered,
}: DiagramVideoReaderOptions): Pick<FoldVideoServices, 'read' | 'readDrawings'> {
  const { assets, hanStyle } = document;
  /** The steps each studio was given. */
  const given = new WeakMap<FoldVideoStudio, DrawnStep[]>();

  const read: ReadFoldVideo = async ({ studio, signal, onOpen, onStep }) => {
    if (signal.aborted) return;
    const wait = unlessStopped(signal);
    const linked = linkedFoldSteps(document, sequence);
    const engine =
      sequence && linked.length > 0
        ? holdDiagramVideoEngine(session(), sequence, onUnanswered)
        : null;
    try {
      const landed: DiagramVideoStates = engine ? await wait(engine.landed(linked)) : new Map();
      const steps = diagramVideoSteps(document, sequence, landed);
      const script = diagramVideoScript(document, steps);
      const chosen = steps.findIndex(({ entry }) => entry.id === selected);
      const shown = chosen < 0 ? null : chosen;
      const opened = wait(studio.open(script)).then((draws) =>
        onOpen({ script, style: document.style, shown, posed: true, draws })
      );
      opened.catch(() => undefined);

      const drawn: DrawnStep[] = [];
      given.set(studio, drawn);
      const patternOf = diagramVideoPatterns();
      // The engine works on each step while the studio takes what came before it.
      await oneAhead(steps, wait, {
        make: async ({ entry, paper }, k, before: ReadStep | null) =>
          isTurn(entry)
            ? readTurn(entry, before, steps[k + 1])
            : readStep(entry, paper, {
                pattern: patternOf(entry) ?? undefined,
                lying: before?.left ?? null,
                engine,
              }),
        take: async ({ read, found }, { entry }, k) => {
          await wait(studio.addStep(k, read));
          drawn.push({ entry, pose: read.pose, alone: read.opening === null });
          onStep(k, found);
        },
      });
      await opened;
    } catch (error) {
      if (!signal.aborted) throw error;
    } finally {
      engine?.release();
    }
  };

  const readStep = async (
    step: DiagramStep,
    paper: DiagramVideoPaper | null,
    {
      pattern,
      lying,
      engine,
    }: {
      /** The one its link keeps, for a step without paper. */
      pattern: PaperScene | undefined;
      lying: LyingPaper | null;
      engine: DiagramVideoEngine | null;
    }
  ): Promise<ReadStep> => {
    const { light } = step;
    // On one line: the video breaks its words into lines of its own.
    const words = step.text.replace(/\s*[\r\n]+\s*/g, ' ');
    const start =
      lying && lying.id === paper?.from
        ? { state: lying.state, opening: undefined }
        : paper && (await engine?.still(paper.from));
    if (!paper || !start) {
      const pose = diagramVideoPose(step, assets, null) ?? diagramVideoTurnPose();
      return alone({ words, pose, light, pattern });
    }
    const { scene } = start.state;
    const pose = diagramVideoPose(step, assets, scene) ?? {
      ...diagramVideoTurnPose(),
      rotation: foldHomeRotation(scene.view),
    };
    const moved = await engine?.motion(paper, start.state);
    const { legs, folds, state, collapsed } = moved ?? { ...NO_FOLDS, state: start.state };
    return {
      read: {
        opening: start.opening,
        legs: legs.length > 0 ? legs : [FOLD_VIDEO_NO_MOTION],
        words,
        pose,
        light,
        pattern: foldVideoPatternOf(start.state, state, collapsed),
      },
      found: { folds, cut: legs.find(({ cut }) => cut)?.cut ?? null },
      left: {
        id: moved ? paper.to : paper.from,
        state,
        camera: cameraAfter(pose, legs),
        light,
      },
    };
  };

  const readTurn = (
    turn: DiagramTurn,
    before: ReadStep | null,
    next: DiagramVideoStep | undefined
  ): ReadStep => {
    const card = cardOf(turn)!;
    const words = foldStepSentence(t, { op: 'turn', turn: card });
    const lying = before?.left;
    if (!lying)
      return alone({ words, pose: diagramVideoTurnPose(), pattern: before?.read.pattern });
    const { id, state, light } = lying;
    const camera = { ...lying.camera, window: null };
    const seenNext =
      next && !isTurn(next.entry) && next.paper?.from === id
        ? diagramVideoPose(next.entry, assets, state.scene)
        : null;
    const turned = seenNext?.rotation ?? multiplyMat3(cardOnTable(card), camera.rotation);
    return {
      read: {
        legs: [FOLD_VIDEO_NO_MOTION],
        words,
        pose: { ...camera, turned },
        light,
        pattern: foldVideoPatternOf(state, state),
      },
      found: { folds: [FOLD_VIDEO_TURN_MS], cut: null },
      left: { ...lying, camera: { ...camera, rotation: turned } },
    };
  };

  const readDrawings: ReadFoldVideoDrawings = async ({ studio, signal, style, all, onStep }) => {
    const steps = [...(given.get(studio) ?? []).entries()].filter(([, { alone }]) => all || alone);
    if (signal.aborted || steps.length === 0) return;
    const wait = unlessStopped(signal);
    try {
      const spans = await wait(studio.spans());
      await oneAhead(steps, wait, {
        make: async ([k, { entry, pose, alone }]) =>
          // Of a turn there is only a symbol, for where there is no paper to turn.
          isTurn(entry) && !alone
            ? null
            : diagramVideoDrawing({ entry, assets, pose, span: spans[k]!, style, hanStyle }),
        take: async (drawing, [k, { pose, alone }]) => {
          const shown = drawing ?? (alone ? nothingAt(pose) : null);
          if (shown) await wait(studio.addDrawing(k, shown));
          onStep(k, drawing !== null);
        },
      });
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  };

  return { read, readDrawings };
}

/** A step without paper: its picture, or a turn's symbol, is all there is of it. */
const alone = (
  read: Pick<FoldVideoStepRead, 'words' | 'light' | 'pattern'> & { pose: FoldVideoPose }
): ReadStep => ({
  read: { opening: null, legs: [FOLD_VIDEO_NO_MOTION], ...read },
  found: { folds: [], cut: null },
  left: null,
});

/** The drawing of a step with nothing to draw: the video has no picture of a step with neither paper nor a drawing. */
const nothingAt = ({ box }: FoldVideoPose): FoldVideoDrawing => ({
  ...box,
  paper: null,
  marks: null,
  lines: new Float32Array(),
  reach: 0,
});

/** Where a step's paper is seen from once it is folded, in the frame it has by then (`FoldMotionLeg.landing`). */
function cameraAfter(pose: FoldVideoPose, legs: readonly FoldMotionLeg[]): FoldVideoPose {
  const plane = legs.reduce<FoldFrameMotion>(
    (motion, { landing }) => composeFrameMotion(motion, foldFrameMotionOf(landing)),
    { r: transposeMat3(pose.rotation), t: pose.origin }
  );
  return { ...pose, rotation: transposeMat3(plane.r), origin: plane.t };
}

/** Makes something of each item, given what was made of the one before, and hands it over: the next is under way by then. */
async function oneAhead<Item, Made>(
  items: readonly Item[],
  wait: <T>(work: Promise<T>) => Promise<T>,
  {
    make,
    take,
  }: {
    make: (item: Item, at: number, before: Made | null) => Promise<Made>;
    take: (made: Made, item: Item, at: number) => Promise<void>;
  }
): Promise<void> {
  const begin = (at: number, before: Made | null) => {
    if (at === items.length) return null;
    const making = make(items[at]!, at, before);
    // Should it all end before this one's turn comes, nobody waits for it.
    making.catch(() => undefined);
    return making;
  };
  let coming = begin(0, null);
  for (let at = 0; coming; at += 1) {
    const made = await wait(coming);
    coming = begin(at + 1, made);
    await take(made, items[at]!, at);
  }
}
