import { connectedFlatPicture, spreadFailedPicture } from '../capture/captureFolded';
import { prepareConnected } from '../../layer-spread/prepareConnected';
import { foldScenePattern } from './foldStepPicture';
/**
 * A Diagram step's picture, captured from a step of a Fold sequence (plan
 * D17): the Fold session is held while it works — so it runs from the
 * Diagram with no Fold surface open — the step and the state it folds from
 * are waited for as the session replays them, the engine is asked what they
 * are, and the picture, its marks and its source are made from the answers
 * (`foldStepPicture`, and `foldStep3dPicture` for a state shown in 3D).
 *
 * Never folds anything itself: what a step lands is the session's replay of
 * the sequence, cached by its path, so a capture asks the engine only about
 * states it has landed — but for the steps inside a Repeat a merged run of
 * precreases draws (`foldRunCapture.ts`). The session is injected, so this
 * is tested over a fake one; the app binds it in `foldStepActions.ts`.
 *
 * React-free and store-free.
 */

import type { TFunction } from 'i18next';
import { borrowFolded3dModel } from '../../cp-workspace/folded/folded3dStoredScene';
import { foldStateSpread } from '../../fold/document/foldStepSpread';
import type { FoldSequenceDocument } from '../../fold/document/foldSequenceDocument';
import { flatSceneOf, isPlacedFoldScene } from '../../fold/engine/foldEngineWire';
import {
  foldStepReady,
  type FoldStepReady,
  type FoldStepWaitRefusal,
} from '../../fold/io/foldSessionWaits';
import { posesRepeatState } from '../../fold/repeat/repeatState';
import { changedCreases, type CreaseSegment } from '../../fold/repeat/repeatVerification';
import {
  FOLD_TOP_EYE,
  foldCardEye,
  foldPlacedSides,
  type FoldPlacedSides,
} from '../../fold/sequence/foldSeenSides';
import { foldNodeSentenceStep } from '../../fold/sequence/foldSentenceStep';
import { foldStateFrame } from '../../fold/sequence/foldStateFrame';
import type { FoldSession } from '../../fold/session/foldSession';
import { FOLD_SCENE_QUERY } from '../../fold/session/foldStateQueries';
import { xmlText } from '../../lib/xmlEscape';
import type { CapturedPicture } from '../capture/captureFolded';
import {
  DEFAULT_DIAGRAM_STYLE,
  DEFAULT_LAYER_SPREAD,
  randomDiagramId,
  spreadFailedRender,
  type DiagramCpRender,
  type DiagramFoldMoment,
  type DiagramFoldStepSource,
  type DiagramIdFactory,
  type DiagramLayerSpread,
  type DiagramStyle,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { storedFoldStepSource } from '../document/diagramFile';
import { diagramCreaseWords, foldDiagramSentence } from './foldDiagramSentence';
import { diagramFoldConstruction } from './foldCreaseConstruction';
import { foldStepMarkAction } from './foldStepMarkPlan';
import { foldStepPicture as foldStepPictureOf, type FoldStepPictureInput } from './foldStepPicture';
import { foldStateHomeView, foldStateSeenFromAbove, type FoldStateView } from './foldStep3dCamera';
import { foldStep3dPicture, foldStepRenderFor } from './foldStep3dPicture';
import { foldRepeatCallout, foldRepeatCalloutOnCreases } from './foldRepeatCallout';
import { readFoldRunCapture } from './foldRunCapture';
import { picturesItsTurn } from './foldTurnTarget';

/** Which Fold step a picture is captured from, at which moment, in which pose. */
export interface FoldStepCaptureRequest {
  sequence: string;
  step: string;
  /** The last of a run of steps drawn as one, from `step`, before it folds (`foldPrecreaseMerge.ts`). */
  through?: string;
  moment: DiagramFoldMoment;
  /**
   * A crease pattern, a flat fold at `foldCase` 1, or a 3D state in 3D. The
   * picture follows the state shown: a flat fold of a 3D state is drawn in
   * 3D, and a 3D render of a flat state flat (`foldStepRenderFor`).
   */
  render: DiagramCpRender;
  /**
   * A view the state names to picture a 3D state from (`foldStateDiagramCamera`),
   * in place of the render's camera, from the render's side: its default
   * view, which Reset Pose asks for. Absent, the render's own camera, or the
   * default view for a state newly drawn in 3D.
   */
  view?: FoldStateView;
}

export type FoldStepCaptureResult =
  | {
      status: 'captured';
      /** The step's source as captured: its digests, thumbnail, render and sentence. */
      source: DiagramFoldStepSource;
      captured: CapturedPicture;
      /** The fold's line and arrow, tagged as the source's; empty when it brings none. */
      marks: KnownDiagramAnnotation[];
    }
  /** The step is gone from the sequence, or no longer folds. */
  | { status: 'missing' }
  /**
   * Fold cannot say: the sequence is not the one it shows (one is shown, plan
   * D7), a newer build made the step, the engine could not be reached, or
   * the step is a run of steps drawn as one that passes through a 3D state
   * (`placed`: a merged step is pictured on flat paper only;
   * `implementation-plans/fold-3d-folds.md`, "Downstream").
   */
  | { status: 'unknown'; why: 'not-shown' | 'locked' | 'unavailable' | 'placed' };

/**
 * What a Fold step's picture is made from, as the session's replay has it:
 * the states either side of the step, what the step does, and the step
 * itself — everything `foldStepPicture` draws from, so a pose drawn again
 * from it needs no engine (a spread's slider, dragged). Asked of the session
 * the caller holds.
 */
export interface FoldStepCaptureInput {
  picture: FoldStepPictureInput;
  /** The step's replay — a run's first's. */
  ready: FoldStepReady;
  /**
   * Generated words for the before picture, a 3D parent's letters read at the
   * view its picture starts at (`home`); and a 3D turn's own words for the
   * state it leaves (`picturesItsTurn`). The Finished step has no instruction.
   */
  sentence?: string;
  /**
   * The same words with a 3D parent's letters read from above, for a card
   * posed so (`implementation-plans/fold-3d-hold-still.md`, L20); absent for a
   * flat parent, whose letters read the same from every eye.
   */
  fromAboveSentence?: string;
  /**
   * The view the shown state starts at and Reset Pose returns to
   * (`foldStateHomeView`): the turn view for a 3D turn's state (L28). Absent,
   * its default view.
   */
  home?: FoldStateView;
  engineVersion: number;
  /**
   * A run of steps drawn as one (`foldRunCapture.ts`): its last step's
   * replay, whose path names every step of the run. Absent for one step.
   */
  last?: FoldStepReady;
}

/** Why a capture cannot be made from a step, as one that is not ready says. */
export type FoldStepCaptureRefusal = Exclude<FoldStepCaptureResult, { status: 'captured' }>;

/** A run of steps drawn as one that passes through a 3D state: a merged step is pictured flat only. */
export const PLACED: FoldStepCaptureRefusal = { status: 'unknown', why: 'placed' };

/** What a capture says of a step the session cannot give it (`foldStepReady`'s refusal). */
export function captureRefusal(reason: FoldStepWaitRefusal['reason']): FoldStepCaptureRefusal {
  switch (reason) {
    case 'missing':
    case 'broken':
      return { status: 'missing' };
    case 'not-shown':
      return { status: 'unknown', why: 'not-shown' };
    case 'locked':
      return { status: 'unknown', why: 'locked' };
    case 'not-live':
      return { status: 'unknown', why: 'unavailable' };
  }
}

/**
 * The spread a pulled Fold step's flat fold is drawn with: as Fold spreads
 * the state it shows (`foldStateSpread`) — the state before the step is its
 * parent's picture, the state after it the step's own — else the Diagram's
 * default (`DEFAULT_LAYER_SPREAD`): a state Fold shows unspread is spread all
 * the same (owner, 2026-11-03), and so is one of a sequence that is not the
 * one given.
 */
export function foldShownSpread(
  document: FoldSequenceDocument | null | undefined,
  sequence: string,
  target: { step: string; moment: DiagramFoldMoment }
): DiagramLayerSpread {
  const spread =
    document?.id === sequence ? foldStateSpread(document, target.step, target.moment) : null;
  return spread ?? DEFAULT_LAYER_SPREAD;
}

/**
 * The creases a step changed, as Repeat finds them (`changedCreases`): its
 * two states read through the engine's poses, as Repeat reads a range that
 * touches 3D — a 3D state has no flat scene. Null when either is not read.
 */
async function changedCreasesOf(
  session: FoldSession,
  ready: FoldStepReady
): Promise<CreaseSegment[] | null> {
  const [was, now] = await Promise.all([
    session.withState(ready.parentState, (engine, id) => engine.poses(id)),
    session.withState(ready.state, (engine, id) => engine.poses(id)),
  ]);
  if (was.status !== 'answered' || now.status !== 'answered') return null;
  return changedCreases(posesRepeatState(was.value), posesRepeatState(now.value));
}

/**
 * Read what a Fold step's picture is made from — or a run's, drawn as one — or why it cannot be.
 *
 * The scenes are the session's shared answers (`FOLD_SCENE_QUERY`), as Fold's
 * own surfaces read them: the engine is asked once per state, and every
 * capture and Pose view of a state gets the one scene object, so what is
 * built per render model — its mesh, its spread's material, its pictures — is
 * built once while it is drawn from (`borrowFolded3dModel` bounds how many
 * states keep their meshes and captures). Nothing that reads them may write to
 * them. The state before the step, and the fold's line and arrow, are read
 * only for a picture of that state ('before'), the one that draws them; so are
 * the two states' poses that a Repeat from flat paper landing 3D points its
 * callout from (`changedCreasesOf`).
 */
export async function readFoldStepCapture(
  session: FoldSession,
  request: Pick<FoldStepCaptureRequest, 'sequence' | 'step' | 'through' | 'moment'>,
  t: TFunction
): Promise<{ status: 'ready'; input: FoldStepCaptureInput } | FoldStepCaptureRefusal> {
  const ready = await foldStepReady(session, request.sequence, request.step);
  if (ready.status !== 'ready') return captureRefusal(ready.reason);
  if (request.through !== undefined) {
    return readFoldRunCapture(session, { ...request, through: request.through }, ready, t);
  }
  const before = request.moment === 'before';
  const [own, ownScene, parent, parentAsked] = await Promise.all([
    session.withState(ready.state, async (engine, id) => {
      const [summary, acted, engineVersion] = await Promise.all([
        engine.summary(id),
        before ? engine.stepAction(id) : null,
        engine.engineVersion(),
      ]);
      return { summary, action: acted?.status === 'ok' ? acted.action : null, engineVersion };
    }),
    session.query(ready.state, FOLD_SCENE_QUERY),
    session.withState(ready.parentState, (engine, id) => engine.summary(id)),
    before ? session.query(ready.parentState, FOLD_SCENE_QUERY) : null,
  ]);
  if (
    own.status !== 'answered' ||
    ownScene.status !== 'answered' ||
    parent.status !== 'answered' ||
    (parentAsked !== null && parentAsked.status !== 'answered')
  ) {
    return { status: 'unknown', why: 'unavailable' };
  }
  // Either side may be 3D: a 3D state has no flat frame, and is pictured in 3D (plan "Downstream").
  const scene = ownScene.value;
  const parentScene = parentAsked?.value ?? null;
  // The session keeps these as long as it keeps their scenes: what a 3D one's pictures build is kept only
  // while it is among the few drawn from last, not as long as the session keeps it.
  for (const each of [scene, parentScene])
    if (each && isPlacedFoldScene(each)) borrowFolded3dModel(each.spatial.render);
  const shown = before ? parentScene : scene;
  if (shown === null) return { status: 'unknown', why: 'unavailable' };
  const flat = flatSceneOf(scene);
  const parentFlat = parentScene ? flatSceneOf(parentScene) : null;
  const { summary, action, engineVersion } = own.value;
  const steps = session.store.getState().sequence?.steps;
  const stored = steps?.find((step) => step.id === request.step);
  if (!steps || !stored) return { status: 'missing' };
  let node = stored;
  // The state shown starts at the turn view when a 3D turn landed it (L28): the step's own, or its parent's before it.
  const home = foldStateHomeView(before ? steps.find((step) => step.id === stored.parent) : stored);
  let sentence: string | undefined;
  let fromAboveSentence: string | undefined;
  if (before) {
    const parentFrame = parentFlat ? foldStateFrame(parentFlat) : null;
    const childFrame = flat ? foldStateFrame(flat) : null;
    const constructed = diagramFoldConstruction(steps, stored, parentFrame, childFrame);
    node = constructed;
    // The letter as the step's picture shows the paper, and a fold that stands read from its hinges (#716),
    // as the strip reads them: a 3D parent's sides at the view its picture starts at, and from above for a
    // card posed so (L20).
    const said = (placedParent: FoldPlacedSides | null) =>
      foldDiagramSentence(
        t,
        diagramCreaseWords(
          foldNodeSentenceStep(constructed, {
            parent: parentFrame,
            child: childFrame,
            report: ready.folded,
            pockets: ready.pockets,
            spatial: ready.spatial,
            placedParent,
          }),
          parentFrame,
          childFrame
        )
      );
    const placed = isPlacedFoldScene(shown) ? shown : null;
    sentence = said(placed && foldPlacedSides(placed, foldCardEye(home === 'turn')));
    if (placed) fromAboveSentence = said(foldPlacedSides(placed, FOLD_TOP_EYE));
  } else if (picturesItsTurn(stored)) {
    // A 3D turn's own card: the state it leaves, in the turn's words (L19).
    sentence = foldDiagramSentence(
      t,
      foldNodeSentenceStep(stored, { parent: null, child: null, report: null })
    );
  }
  const op = node.op ?? null;
  let repeat: FoldStepPictureInput['repeat'];
  // A Repeat's callout on the flat paper it folds from; one from a 3D parent gets none (R17). One that lands 3D
  // is pointed at the creases it changed, read through the engine's poses; unread, the step is pictured all the
  // same, without its callout, as a mark the engine cannot give is left off: no step is left out of a pull.
  if (before && op?.kind === 'repeat' && parentFlat) {
    if (flat) repeat = foldRepeatCallout(parentFlat, flat, parent.value.step, op.axis, t);
    else {
      const changed = await changedCreasesOf(session, ready);
      if (changed) repeat = foldRepeatCalloutOnCreases(parentFlat, changed, op, t);
    }
  }
  return {
    status: 'ready',
    input: {
      picture: {
        shown,
        // Every crease made since the state it folds from is the step's: a Repeat's every operation's.
        own: { scene, step: summary.step, sheet: summary.sheet, since: parent.value.step },
        moment: request.moment,
        // A collapse's marks are the creases it folds: the engine draws none of an import. On flat paper
        // only: a 3D fold of flat paper is drawn on it with its line and arrow, one of a 3D parent with none.
        action:
          before && parentFlat
            ? foldStepMarkAction(action, { op, parent: parentFlat, child: flat })
            : null,
        ...(repeat ? { repeat } : {}),
      },
      ready,
      sentence,
      ...(fromAboveSentence !== undefined ? { fromAboveSentence } : {}),
      home,
      engineVersion,
    },
  };
}

/**
 * The words a captured picture keeps: its letters read from above when it is
 * posed so (L20) — whichever side it shows, as a flat card's words read the
 * same from both — else at the view its picture starts at.
 */
export function foldStepCapturedSentence(
  input: Pick<FoldStepCaptureInput, 'picture' | 'sentence' | 'fromAboveSentence'>,
  render: DiagramCpRender
): string | undefined {
  const { shown } = input.picture;
  const fromAbove =
    input.fromAboveSentence !== undefined &&
    render.mode === 'folded-3d' &&
    isPlacedFoldScene(shown) &&
    foldStateSeenFromAbove(shown, render.camera, render.side);
  return fromAbove ? input.fromAboveSentence : input.sentence;
}

/**
 * Capture a Diagram step's picture from a Fold step, start to finish. A 3D
 * state is drawn in the diagram's light, `style` (a flat one is inked when
 * painted, and needs none). `signal` stops it between its stages, rejecting
 * with an `AbortError`: a 3D picture once its state is read, and its spread
 * while it is solved (`foldStep3dPicture`).
 */
export async function captureFoldStep(
  session: FoldSession,
  request: FoldStepCaptureRequest,
  {
    t,
    newId = randomDiagramId,
    style = DEFAULT_DIAGRAM_STYLE,
    signal,
  }: { t: TFunction; newId?: DiagramIdFactory; style?: DiagramStyle; signal?: AbortSignal }
): Promise<FoldStepCaptureResult> {
  const release = session.retain();
  try {
    const read = await readFoldStepCapture(session, request, t);
    if (read.status !== 'ready') return read;
    if (signal?.aborted) throw new DOMException('Capture cancelled', 'AbortError');
    const { picture: input, ready, engineVersion, last } = read.input;
    // The render follows the state shown: a 3D state in 3D, a flat one flat; one a 3D turn landed, at the turn view.
    const asked = foldStepRenderFor(request.render, input.shown, {
      ...(request.view ? { view: request.view } : {}),
      ...(read.input.home ? { home: read.input.home } : {}),
      flatSpread: () =>
        foldShownSpread(session.store.getState().sequence, request.sequence, request),
    });
    let render = asked;
    // Prototype measurement hook (round 4, tiny folds): the Fold step each picture's arrows are drawn for, said only
    // while that picture is drawn, which is synchronous (`foldStepPicture.ts`, `recordTravel`).
    const foldStepPicture: typeof foldStepPictureOf = (...args) => {
      const page = globalThis as { __r4Step?: string };
      page.__r4Step = request.step;
      try {
        return foldStepPictureOf(...args);
      } finally {
        delete page.__r4Step;
      }
    };
    let picture: ReturnType<typeof foldStepPicture>;
    const shownFlat = flatSceneOf(input.shown);
    if (asked.mode === 'folded-3d') {
      const drawn = await foldStep3dPicture(input, asked, style, signal);
      picture = drawn.picture;
      render = drawn.render;
    } else if (asked.mode === 'folded-flat' && asked.spread?.kind === 'connected' && shownFlat) {
      const scene = foldScenePattern(shownFlat, asked.side);
      const lease = prepareConnected(scene);
      try {
        const spread = await connectedFlatPicture(
          scene,
          asked.rotationDeg,
          asked.spread,
          lease.promise,
          asked.presentation
        );
        if (spread.kind === 'spread')
          picture = foldStepPicture(input, asked, newId, spread.connected, spread.captured);
        else {
          // Layers that could not be spread are drawn unspread, the spread kept to say so (`spreadFailedPicture`).
          const { spread: _spread, presentation: _presentation, ...unspread } = asked;
          const drawn = foldStepPicture(input, unspread, newId);
          picture = { ...drawn, captured: spreadFailedPicture(drawn.captured) };
          render = spreadFailedRender(asked);
        }
      } finally {
        lease.release();
      }
    } else {
      picture = foldStepPicture(input, asked, newId);
    }
    const sentence = foldStepCapturedSentence(read.input, render);
    const source = storedFoldStepSource({
      kind: 'fold-step',
      sequence: request.sequence,
      step: request.step,
      ...(last && request.through !== undefined ? { through: request.through } : {}),
      moment: request.moment,
      // A run's last step's path, which names every step of it.
      path: (last ?? ready).path,
      state: request.moment === 'after' ? ready.fingerprint : ready.parentFingerprint,
      engine: engineVersion,
      thumbnail: picture.thumbnail,
      render,
      ...(sentence !== undefined ? { sentence: xmlText(sentence) } : {}),
    });
    if (!source) throw new Error('The capture made a link the file cannot read');
    return { status: 'captured', source, captured: picture.captured, marks: picture.marks };
  } finally {
    release();
  }
}
