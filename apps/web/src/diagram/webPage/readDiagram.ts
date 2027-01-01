/**
 * A diagram as a page needs it, before anything of it is drawn: its steps as the
 * video's reader finds them (`diagram/video/diagramVideoReader.ts`), what the
 * layers of each picture can be opened with, and what its marks are on. Another
 * paper style leaves all of this as it is (`recordDiagram.ts`).
 */
import type {
  FoldVideoScript,
  FoldVideoStepFound,
  FoldVideoStepRead,
  ReadFoldVideo,
} from '../../fold/video/foldVideo';
import { unlessStopped } from '../../fold/video/unlessStopped';
import type { FoldMovingPaper } from '../../fold/engine/foldEngineMotionWire';
import { flatSceneOf, type FoldScene, type FoldStateScene } from '../../fold/engine/foldEngineWire';
import { nextFoldTask } from '../../fold/engine/foldSearch';
import { perspectiveSpread } from '../../layer-spread/presentation';
import {
  drawnInPerspective,
  isStep,
  posedRenderOf,
  type DiagramEntry,
} from '../document/diagramDocument';
import { heldOn, showsFront } from '../player/layerWays';
import type { RecordedLayers, RecordedSpread } from '../player/recordedDiagram';
import type {
  DiagramVideoReaderOptions,
  DiagramVideoStepSource,
} from '../video/diagramVideoReader';
import { pictureUnitIn } from '../video/diagramVideoPicturePlane';
import { authorsSpread, showsAppsFront } from './authorsSpread';
import { drawnFaces } from './drawnFaces';
import { heldInPicture } from './heldPanel';
import { footingsOnPieces, type MarkFootings } from './markFootings';
import { piecesInPicture, restingIn, type PicturedPaper } from './picturedPaper';
import {
  layersOfPaper,
  panelsShowing,
  spreadsOfState,
  type LyingPaper,
  type SolveSpread,
  type StateSpreads,
} from './recordLayers';

export interface DiagramReading {
  script: FoldVideoScript;
  steps: readonly StepReading[];
}

export interface StepReading extends Pick<FoldVideoStepFound, 'folds' | 'apart'> {
  entry: DiagramEntry;
  read: FoldVideoStepRead;
  spread: RecordedSpread;
  /** What opens the layers that its picture shows; null where nothing is known of them. */
  opens: StateSpreads | null;
  /** What its marks are on; null where nothing is known of those layers. */
  footings: MarkFootings | null;
}

export interface ReadDiagramOptions {
  /** The video's reader of this diagram, which tells `onSource` what it reads each step from. */
  readerOf: (onSource: DiagramVideoReaderOptions['onSource']) => ReadFoldVideo;
  solve: SolveSpread;
  signal: AbortSignal;
  /** How much of it is done, from 0 to 1. */
  onProgress: (share: number) => void;
}

/** Reading the steps takes longer than opening their layers, which goes on meanwhile. */
const READING = 0.8;

/** Null once stopped; rejects where the engine cannot answer. */
export async function readDiagram({
  readerOf,
  solve,
  signal,
  onProgress,
}: ReadDiagramOptions): Promise<DiagramReading | null> {
  const wait = unlessStopped(signal);
  const states = new FlatStates(solve);
  const sources: DiagramVideoStepSource[] = [];
  const reads: FoldVideoStepRead[] = [];
  const found: FoldVideoStepFound[] = [];
  let script: FoldVideoScript | null = null;
  const read = readerOf((step, source) => {
    sources[step] = source;
    // Each is solved while the steps after it are read.
    for (const state of [source.states?.start, source.states?.end]) states.begin(state);
  });
  await read({
    studio: {
      open: async (opened) => {
        script = opened;
        return true;
      },
      addStep: async (step, given) => {
        reads[step] = given;
      },
    },
    signal,
    onOpen: () => undefined,
    onStep: (step, { ...one }) => {
      found[step] = one;
      onProgress((READING * (step + 1)) / script!.steps.length);
    },
  });
  if (signal.aborted || !script) return null;
  const steps: StepReading[] = [];
  let lies: RestingPaper | null = null;
  try {
    for (const [k, source] of sources.entries()) {
      const papers: StepPapers = await wait(states.papersOf(source, reads[k]!, lies));
      const { folds, apart } = found[k]!;
      const { entry } = source;
      steps.push({ entry, read: reads[k]!, folds, apart, ...openedIn(entry, reads[k]!, papers) });
      lies = papers.left;
      onProgress(READING + ((1 - READING) * (k + 1)) / sources.length);
      // The window goes on answering meanwhile.
      await wait(nextFoldTask());
    }
  } catch (error) {
    if (signal.aborted) return null;
    throw error;
  }
  return { script, steps };
}

interface RestingPaper extends LyingPaper {
  layers: RecordedLayers;
  spreads: StateSpreads;
}

/** A step's paper where it lies still and flat. */
interface StepPapers {
  /** As the step starts, where that is paper of its own. */
  before: RestingPaper | null;
  after: RestingPaper | null;
  /** As its picture shows it: that, or what an earlier step left. */
  pictured: RestingPaper | null;
  /** What the next step takes up. */
  left: RestingPaper | null;
}

/** The flat states that the paper of a diagram comes to, each worked out once. */
class FlatStates {
  private readonly spreads = new Map<FoldScene, Promise<StateSpreads>>();

  constructor(private readonly solve: SolveSpread) {}

  begin(state: FoldStateScene | undefined): void {
    const scene = flatSceneOf(state);
    if (scene) this.spreadsOf(scene).catch(() => undefined);
  }

  /** `lies` is the paper as the step before leaves it. */
  async papersOf(
    { states }: DiagramVideoStepSource,
    { legs, opening }: FoldVideoStepRead,
    lies: RestingPaper | null
  ): Promise<StepPapers> {
    const moving = legs.flatMap(({ paper, cut }) => (paper ? { paper, cut } : []));
    const [first, last] = [moving[0], moving.at(-1)];
    // Paper that jumps is there only as it lies afterwards: before that, it is what the step starts with.
    const starts = first && !first.cut ? first.paper : opening?.paper;
    const before = await this.resting(states?.start, starts, starts === opening?.paper);
    const after = await this.resting(states?.end, last?.paper, true);
    const pictured = starts ? before : opening === undefined ? lies : null;
    return { before, after, pictured, left: last ? after : pictured };
  }

  private async resting(
    state: FoldStateScene | undefined,
    paper: FoldMovingPaper | undefined,
    atEnd: boolean
  ): Promise<RestingPaper | null> {
    const scene = flatSceneOf(state);
    if (!scene || !paper) return null;
    const spreads = await this.spreadsOf(scene);
    const layers = layersOfPaper(spreads, { paper, atEnd });
    return layers && { scene, paper, atEnd, layers, spreads };
  }

  private spreadsOf(scene: FoldScene): Promise<StateSpreads> {
    const spreads = this.spreads.get(scene) ?? spreadsOfState(scene, this.solve);
    this.spreads.set(scene, spreads);
    return spreads;
  }
}

/** In perspective the app lifts the layers of Default this many times as far as they are set. */
const PERSPECTIVE_LIFT = perspectiveSpread({ amount: 1, reveal: [0, 0] }).amount;

/** How its author has a step's layers, and so what its marks are on. */
function openedIn(
  entry: DiagramEntry,
  { pose }: FoldVideoStepRead,
  { before, after, pictured }: StepPapers
): Pick<StepReading, 'spread' | 'opens' | 'footings'> {
  const layers = { before: before?.layers ?? null, after: after?.layers ?? null };
  const opens = pictured?.spreads ?? null;
  const render = isStep(entry) ? posedRenderOf(entry.source) : null;
  const showsPaper = render !== null && render.mode !== 'crease-pattern';
  if (!isStep(entry) || !pictured || !pose || !showsPaper)
    return {
      spread: { own: null, lift: 1, held: null, isFront: true, ...layers },
      opens,
      footings: null,
    };
  const faces = entry.picture ? drawnFaces(entry.picture, pose) : [];
  const own = authorsSpread(entry, faces, pictured.spreads, { ...pictured, pose });
  const isLifted = own?.kind === 'connected' && drawnInPerspective(render);
  const drawn = isLifted ? perspectiveSpread(own) : own;
  const shown: PicturedPaper = { ...pictured, pose, own: drawn };
  const resting = restingIn(shown);
  const isFront = showsAppsFront(entry, pictured.spreads);
  const hasAppsFront = showsFront(resting) === isFront;
  const panel = heldInPicture(faces, pictured.spreads, shown, hasAppsFront);
  const held = own?.kind === 'affine' && panel ? { keep: own.keep, at: panel.at } : null;
  const all = piecesInPicture(shown, heldOn(resting, hasAppsFront, held));
  // A mark is never on a layer that nothing shows of.
  const showing = own ? null : panelsShowing(pictured.spreads, pictured.paper, showsFront(resting));
  const pieces = showing ? all.filter(({ panel }) => showing.has(panel)) : all;
  return {
    spread: { own, lift: isLifted ? PERSPECTIVE_LIFT : 1, held, isFront, ...layers },
    opens,
    footings: footingsOnPieces(pictured.paper, pieces, pictureUnitIn(pose.box)),
  };
}
