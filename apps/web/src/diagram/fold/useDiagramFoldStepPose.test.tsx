import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FoldActionGeometry } from '../../fold/engine/foldEngineWire';
import {
  diagonalHalfScene,
  diagonalStandingScene,
  squareScene,
} from '../../fold/sequence/foldScene.fixtures';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { CapturedPicture } from '../capture/captureFolded';
import type { DiagramCpRender, DiagramStep } from '../document/diagramDocument';
import { foldStepStep } from '../document/diagramSteps.fixtures';
import {
  foldStepCapturedPicture,
  foldStepPicture,
  type FoldStepPictureInput,
} from './foldStepPicture';
import { useDiagramFoldStepPose, type DiagramFoldStepPose } from './useDiagramFoldStepPose';

/**
 * A Pose slider's preview of a Fold step (plan D17): as the Rotation or a
 * spread slider moves, the step's picture is drawn again from the states read
 * once — the picture alone. The step's arrows are laid once, by the capture
 * the drag's end makes, never on a move. Fold's session is stood in for; the
 * step's pictures are drawn by Fold's own code, and the arrows' laying is
 * watched.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const arrows = vi.hoisted(() => ({ laid: vi.fn() }));
vi.mock('./foldArrowLooks', async (importOriginal) => {
  const looks = await importOriginal<typeof import('./foldArrowLooks')>();
  arrows.laid.mockImplementation(looks.laidFoldArrows);
  return { ...looks, laidFoldArrows: arrows.laid };
});

// Fold's code as the gateway loads it: its own step pictures, and the states they are drawn from read from here.
const fold = vi.hoisted(() => ({ loaded: null as unknown, input: null as unknown, reads: 0 }));
vi.mock('../../workspaces/foldGateway', async (importOriginal) => {
  const entry = {
    ...(await import('./foldStepPicture')),
    foldSession: () => ({ retain: () => () => undefined }),
    readFoldStepCapture: async () => {
      fold.reads += 1;
      return { status: 'ready', input: fold.input };
    },
  };
  return {
    ...(await importOriginal<typeof import('../../workspaces/foldGateway')>()),
    loadFold: async () => (fold.loaded = entry),
    loadedFold: () => fold.loaded,
  };
});

/** The diagonal valley fold of the unit square, its top-left corner swung onto the bottom-right. */
const VALLEY: FoldActionGeometry = {
  kind: 'fold',
  direction: 'valley',
  line: [
    { x: 0, y: 0 },
    { x: 1, y: 1 },
  ],
  spans: [{ from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, hidden: false }],
  moving: [0],
  grip: { at: { x: 0.25, y: 0.75 }, image: { x: 0.75, y: 0.25 }, hidden_at: 0, hidden_image: 1 },
};

/** The square before the valley folds it, with the fold its capture draws an arrow for. */
const BEFORE_THE_FOLD: FoldStepPictureInput = {
  shown: squareScene(),
  own: {
    scene: diagonalHalfScene(),
    step: 1,
    sheet: [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
  },
  moment: 'before',
  action: VALLEY,
};

const FLAT = {
  mode: 'folded-flat',
  side: 'front',
  rotationDeg: 0,
  foldCase: 1,
} as const satisfies DiagramCpRender;
const SPREAD = {
  ...FLAT,
  spread: { kind: 'depth', amount: 0.2, toward: 'down' },
} as const satisfies DiagramCpRender;

const seen: { pose: DiagramFoldStepPose | null } = { pose: null };
let root: Root | null = null;

function Probe({ step }: { step: DiagramStep }) {
  const pose = useDiagramFoldStepPose(step);
  useLayoutEffect(() => {
    seen.pose = pose;
  });
  return null;
}

async function mounted(step: DiagramStep): Promise<DiagramFoldStepPose> {
  root = createRoot(document.createElement('div'));
  await act(async () => root!.render(<Probe step={step} />));
  return seen.pose!;
}

/** What the step's picture is drawn from, read once the drag starts, has come. */
async function read(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** The scene a captured picture holds: what a preview shows. */
function scene(captured: CapturedPicture | null) {
  if (captured?.kind !== 'picture' || captured.picture.kind !== 'scene')
    throw new Error('a scene picture');
  return captured.picture;
}

beforeEach(() => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  fold.input = { picture: BEFORE_THE_FOLD };
  fold.reads = 0;
  arrows.laid.mockClear();
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  seen.pose = null;
});

it('lays the step’s arrows in its capture: what no slider’s move may do', () => {
  expect(foldStepPicture(BEFORE_THE_FOLD, FLAT).marks.map((mark) => mark.kind)).toContain(
    'valley-arrow'
  );
  expect(arrows.laid).toHaveBeenCalled();
});

it('draws the Rotation slider’s preview as the picture alone, its arrows not laid', async () => {
  const pose = await mounted(foldStepStep('turned', { render: FLAT }));
  act(() => pose.turn!.preview(90));
  await read();

  const preview = seen.pose!.preview!;
  expect(preview.source).toMatchObject({ render: { ...FLAT, rotationDeg: 90 } });
  // The picture its capture lays the arrows on, turned as the slider is.
  expect(preview.picture).toEqual(
    scene(foldStepCapturedPicture(BEFORE_THE_FOLD, { ...FLAT, rotationDeg: 90 }))
  );
  // Read once: a later move draws from what was read.
  act(() => seen.pose!.turn!.preview(-45));
  expect(seen.pose!.preview!.picture).toEqual(
    scene(foldStepCapturedPicture(BEFORE_THE_FOLD, { ...FLAT, rotationDeg: 315 }))
  );
  expect(arrows.laid).not.toHaveBeenCalled();
});

it('draws a spread slider’s preview as the picture alone, its arrows not laid', async () => {
  const pose = await mounted(foldStepStep('spread', { render: SPREAD }));
  act(() => {
    pose.spread!.start();
  });
  await read();
  act(() => seen.pose!.spread!.preview('amount', 0.1));

  const preview = seen.pose!.preview!;
  const render = { ...SPREAD, spread: { ...SPREAD.spread, amount: 0.1 } };
  expect(preview.source).toMatchObject({ render });
  expect(preview.picture).toEqual(scene(foldStepCapturedPicture(BEFORE_THE_FOLD, render)));
  expect(arrows.laid).not.toHaveBeenCalled();
});

it('draws no Rotation preview of a flat fold whose state went 3D since, and reads it once', async () => {
  fold.input = { picture: { ...BEFORE_THE_FOLD, shown: diagonalStandingScene(), action: null } };
  const pose = await mounted(foldStepStep('stood', { render: FLAT }));
  act(() => pose.turn!.preview(90));
  await read();
  act(() => seen.pose!.turn!.preview(45));
  await read();

  // Never drawn flat: the drag's end captures it in 3D.
  expect(seen.pose!.preview).toBeNull();
  // What it is drawn from is kept, not read again on every move.
  expect(fold.reads).toBe(1);
});
