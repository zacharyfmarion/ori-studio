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
import type { FoldStateScene } from '../../fold/engine/foldEngineWire';
import type { FoldSession, FoldSessionRuntime } from '../../fold/session/foldSession';
import { foldStatePatternThumbnail } from '../../fold/sequence/foldStateFrame';
import { foldStepSentence } from '../../fold/stepSentence';
import type {
  FoldVideoReadRequest,
  FoldVideoDrawing,
  FoldVideoPose,
  FoldVideoStepFound,
  FoldVideoStepRead,
  ReadFoldVideo,
  ReadFoldVideoDrawings,
} from '../../fold/video/foldVideo';
import { FOLD_VIDEO_NO_MOTION, FOLD_VIDEO_TURN_MS } from '../../fold/video/foldVideoPace';
import { foldVideoPatternOf } from '../../fold/video/foldVideoPattern';
import type { FoldVideoServices } from '../../fold/video/foldVideoServices';
import { unlessStopped } from '../../fold/video/unlessStopped';
import type { PaperScene } from '../../lib/paper/paperScene';
import type { TurnKind } from '../../lib/steps/turn';
import type { DiagramLinkContext } from '../capture/linkStatus';
import { cardOnTable } from '../capture/spatialPoseCarry';
import { cardOf } from '../capture/stepCards';
import { lacksPaperFaces, type PaperFacesBackfill } from '../capture/stepPaperFaces';
import {
  isStep,
  isTurn,
  type DiagramDocument,
  type DiagramEntry,
  type DiagramStep,
  type DiagramTurn,
} from '../document/diagramDocument';
import { drawnPattern, type StepPattern } from '../foldLines/stepPattern';
import { linksToEdit, stepPapers, type StepPapers } from '../recognise/stepPapers';
import { createStepRecogniser, type StepRecogniser } from '../recognise/stepRecogniser';
import { turnedView } from '../recognise/turnedView';
import { diagramVideoDrawing } from './diagramVideoDrawing';
import {
  diagramVideoEngine,
  isDrawnState,
  type DiagramVideoEngine,
  type DiagramVideoMotion,
  type DiagramVideoState,
} from './diagramVideoEngine';
import { diagramVideoPatterns } from './diagramVideoPattern';
import { diagramVideoPose, diagramVideoTurnPose } from './diagramVideoPose';
import { diagramVideoRecognised } from './diagramVideoRecognised';
import { holdDiagramVideoSequence } from './diagramVideoSequence';
import {
  diagramVideoScript,
  diagramVideoSteps,
  isDrawn,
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
  /** The engine that session has, for the steps that are drawn from crease patterns. Started only where there are some. */
  runtime: FoldSessionRuntime;
  /** Edit's crease pattern as it is now. Asked for only where a step is linked to it. */
  editPattern: () => Promise<DiagramLinkContext['cp']>;
  /** Asked for the steps with older pictures, which were kept without the faces of their paper. */
  paperFaces: PaperFacesBackfill;
  t: TFunction;
  /** Hears why a step stands still, or has no paper, that the engine had no answer for. */
  onUnanswered: (cause: unknown) => void;
  /** Hears what a step was read from, before the studio is given it. */
  onSource?: (step: number, source: DiagramVideoStepSource) => void;
}

export interface DiagramVideoStepSource {
  /** The diagram's own, its picture with the faces of its paper where those could be had. */
  entry: DiagramEntry;
  /** The states that its paper starts in and is left in; null for one that has none. */
  states: { start: FoldStateScene; end: FoldStateScene } | null;
}

/** A step as it was read, and the paper it leaves; null for one without. */
interface ReadStep {
  read: FoldVideoStepRead & { pose: FoldVideoPose };
  found: FoldVideoStepFound;
  /** The state it starts in. */
  start: DiagramVideoState | null;
  left: LyingPaper | null;
}

/** The paper the video has come to. */
interface LyingPaper {
  state: DiagramVideoState;
  /** Where it is seen from, in its own frame, and in what light. */
  camera: FoldVideoPose;
  light: DiagramStep['light'];
}

const NOTHING_LANDED: DiagramVideoStates = new Map();
const NO_EDIT_PATTERN: DiagramLinkContext['cp'] = { document: null, sheets: null, heldSpots: [] };

/** A step that a studio was given, as its drawing is asked for. */
interface GivenStep {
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
  runtime,
  editPattern,
  paperFaces,
  t,
  onUnanswered,
  onSource,
}: DiagramVideoReaderOptions): Pick<FoldVideoServices, 'read' | 'readDrawings'> {
  const { assets, hanStyle } = document;
  const given = new WeakMap<FoldVideoReadRequest['studio'], GivenStep[]>();

  const read: ReadFoldVideo = async ({ studio, signal, onOpen, onStep }) => {
    if (signal.aborted) return;
    const wait = unlessStopped(signal);
    const linked = linkedFoldSteps(document, sequence);
    const held =
      sequence && linked.length > 0 ? holdDiagramVideoSequence(session(), sequence) : null;
    let recogniser: StepRecogniser | null = null;
    try {
      const landed = held ? await wait(held.landed(linked)) : NOTHING_LANDED;
      const diagram = await wait(withPaperFaces(signal));
      const papers = await wait(papersOfSteps(diagram));
      const steps = diagramVideoSteps(diagram, sequence, landed, papers.status);
      const { paperOf } = papers;
      if (steps.some(({ paper }) => paper && isDrawn(paper.from)))
        recogniser = createStepRecogniser({ runtime, paperOf });
      const recognised = recogniser && diagramVideoRecognised(recogniser, assets);
      const engine = diagramVideoEngine({ sequence: held, recognised, onUnanswered });
      const script = diagramVideoScript(document, steps);
      const chosen = steps.findIndex(({ entry }) => entry.id === selected);
      const shown = chosen < 0 ? null : chosen;
      const opened = wait(studio.open(script)).then((draws) =>
        onOpen({ script, style: document.style, shown, posed: true, draws })
      );
      opened.catch(() => undefined);

      const taken: GivenStep[] = [];
      given.set(studio, taken);
      const patternOf = diagramVideoPatterns(
        steps.map(({ entry }) => entry),
        assets
      );
      // The engine works on each step while the studio takes what came before it.
      await oneAhead(steps, wait, {
        make: async ({ entry, paper }, k, before: ReadStep | null) =>
          isTurn(entry)
            ? readTurn(entry, before, { next: steps[k + 1], pattern: patternOf(entry) })
            : readStep(entry, paper, {
                patternOf: (to) => patternOf(entry, to),
                lying: before?.left ?? null,
                turns: turnsAfter(steps, k),
                engine,
              }),
        take: async ({ read, found, start, left }, { entry, paper, untold }, k) => {
          const states = start && left && { start: start.scene, end: left.state.scene };
          onSource?.(k, { entry, states });
          await wait(studio.addStep(k, read));
          taken.push({ entry, pose: read.pose, alone: read.opening === null });
          const apart = k > 0 && read.opening !== undefined;
          const recognised = left !== null && left.state.at === paper?.then;
          onStep(k, { ...found, ...(apart && { apart }), ...(untold && { recognised }) });
        },
      });
      await opened;
    } catch (error) {
      if (!signal.aborted) throw error;
    } finally {
      recogniser?.end();
      held?.release();
    }
  };

  /** The diagram, its older pictures with the faces of their paper where those can still be had. */
  const withPaperFaces = async (signal: AbortSignal): Promise<DiagramDocument> => {
    const older = document.steps.filter(
      (entry): entry is DiagramStep => isStep(entry) && lacksPaperFaces(entry)
    );
    if (older.length === 0) return document;
    const faced = await paperFaces(older, signal);
    return { ...document, steps: document.steps.map((entry) => faced.get(entry.id) ?? entry) };
  };

  const papersOfSteps = async (diagram: DiagramDocument): Promise<StepPapers> =>
    stepPapers(diagram, linksToEdit(diagram) ? await editPattern() : NO_EDIT_PATTERN);

  const readStep = async (
    step: DiagramStep,
    paper: DiagramVideoPaper | null,
    {
      patternOf,
      lying,
      turns,
      engine,
    }: {
      /** The one that goes by its links, for a step that Fold does not have the paper of; `to` is what Fold has it come to. */
      patternOf: (to?: StepPattern | null) => PaperScene | undefined;
      lying: LyingPaper | null;
      /** How the model is turned before the next step. */
      turns: readonly TurnKind[];
      engine: DiagramVideoEngine;
    }
  ): Promise<ReadStep> => {
    const { light } = step;
    // On one line: the video breaks its words into lines of its own.
    const words = step.text.replace(/\s*[\r\n]+\s*/g, ' ');
    const start = paper && (await startOf(paper, lying, turns, engine));
    if (!paper || !start) {
      const pose = diagramVideoPose(step, assets, null) ?? diagramVideoTurnPose();
      return alone({ words, pose, light, pattern: patternOf() });
    }
    const { state, opening } = start;
    const pose = diagramVideoPose(step, assets, state) ?? {
      ...diagramVideoTurnPose(),
      rotation: foldHomeRotation(state.scene.view),
    };
    const lyingAfter = (legs: readonly FoldMotionLeg[]) =>
      turnedView(cameraAfter(pose, legs).rotation, turns);
    const moved = (await engine.motion(paper, state, lyingAfter)) ?? stillIn(state);
    const { legs, folds } = moved;
    return {
      read: {
        opening,
        legs: legs.length > 0 ? legs : [FOLD_VIDEO_NO_MOTION],
        words,
        pose,
        light,
        pattern: isDrawnState(state)
          ? patternOf(isDrawnState(moved.left) ? null : patternIn(moved.left))
          : foldVideoPatternOf(state, moved.state, moved.collapsed),
      },
      found: { folds, cut: legs.find(({ cut }) => cut)?.cut ?? null },
      start: state,
      left: { state: moved.left, camera: cameraAfter(pose, legs), light },
    };
  };

  const readTurn = (
    turn: DiagramTurn,
    before: ReadStep | null,
    { next, pattern }: { next: DiagramVideoStep | undefined; pattern: PaperScene | undefined }
  ): ReadStep => {
    const card = cardOf(turn)!;
    const words = foldStepSentence(t, { op: 'turn', turn: card });
    const lying = before?.left;
    if (!lying) return alone({ words, pose: diagramVideoTurnPose(), pattern });
    const { state, light } = lying;
    const camera = { ...lying.camera, window: null };
    const seenNext =
      next && !isTurn(next.entry) && next.paper?.from === state.at
        ? diagramVideoPose(next.entry, assets, state)
        : null;
    const turned = seenNext?.rotation ?? multiplyMat3(cardOnTable(card), camera.rotation);
    return {
      read: {
        legs: [FOLD_VIDEO_NO_MOTION],
        words,
        pose: { ...camera, turned },
        light,
        pattern: isDrawnState(state) ? pattern : foldVideoPatternOf(state, state),
      },
      found: { folds: [FOLD_VIDEO_TURN_MS], cut: null },
      start: state,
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

/** The turns of the model between a step and the next one. */
function turnsAfter(steps: readonly DiagramVideoStep[], at: number): TurnKind[] {
  const later = steps.slice(at + 1);
  const next = later.findIndex(({ entry }) => !isTurn(entry));
  return later
    .slice(0, next < 0 ? undefined : next)
    .flatMap(({ entry }) => (isTurn(entry) ? [cardOf(entry)!] : []));
}

/**
 * The paper a step starts with; null where none can be had, or it is of no
 * use: of a picture that starts anew, with nothing done to the paper before the
 * next one does, there is no more to see than the picture.
 */
async function startOf(
  paper: DiagramVideoPaper,
  lying: LyingPaper | null,
  turns: readonly TurnKind[],
  engine: DiagramVideoEngine
) {
  if (lying?.state.at === paper.from) return { state: lying.state, opening: undefined };
  const isUsed = turns.length > 0 || engine.goesOn(paper);
  return isUsed ? engine.still(paper.from) : null;
}

/** The crease pattern of a state of Fold's, as a link would keep it. */
function patternIn({ scene }: DiagramVideoState): StepPattern | null {
  const thumbnail = foldStatePatternThumbnail(scene);
  return thumbnail && drawnPattern(thumbnail);
}

/** What a step plays that the engine has no answer for. */
const stillIn = (state: DiagramVideoState): DiagramVideoMotion => ({
  legs: [],
  folds: [],
  state,
  collapsed: [],
  left: state,
});

/** A step without paper: its picture, or a turn's symbol, is all there is of it. */
const alone = (
  read: Pick<FoldVideoStepRead, 'words' | 'light' | 'pattern'> & { pose: FoldVideoPose }
): ReadStep => ({
  read: { opening: null, legs: [FOLD_VIDEO_NO_MOTION], ...read },
  found: { folds: [], cut: null },
  start: null,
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
