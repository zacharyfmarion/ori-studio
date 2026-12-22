import '../../layer-spread/captureWorker.testSupport';
// @vitest-environment jsdom
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FoldOp } from '../../fold/document/foldSequenceDocument';
import { createFoldEngineCalls } from '../../fold/engine/foldEngineCalls';
import { createFoldSession, type FoldSession } from '../../fold/session/foldSession';
import { inProcessFoldRuntime, settle } from '../../fold/session/foldSession.fixtures';
import { frameOf, withBehindLook } from '../annotate/annotationModel';
import { annotationDrawing } from '../annotate/annotationPrimitives';
import { CARD_FRAME_PX } from '../annotate/canvasInk';
import { pictureGeometry } from '../annotate/pictureGeometry';
import {
  distanceToEdge,
  shareShown,
  tuckedArcHead,
  underAny,
} from '../annotate/tuckedHead.testSupport';
import { DEFAULT_DIAGRAM_STYLE, isKnownAnnotation, isStep } from '../document/diagramDocument';
import { paintScene, stepPictureSource } from '../pictures/paintDiagramStep';

const ROOT = process.cwd();
const WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const FIXTURE = resolve(ROOT, '../../tests/fixtures/fold-examples/tuck-under-two-flaps.osf');
const available = existsSync(WASM);

const held = vi.hoisted(() => ({ session: null as FoldSession | null }));
vi.mock('../../store/workspaceStore/foldSession', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../store/workspaceStore/foldSession')>()),
  foldSession: () => {
    if (!held.session) throw new Error('no test session');
    return held.session;
  },
}));

const { useWorkspaceStore } = await import('../../store/workspaceStore/store');
const { foldSessionDocumentSource } = await import('../../store/workspaceStore/foldSession');
const { pullFromFold } = await import('./foldBrowserActions');

async function bridge() {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  return inProcessFoldRuntime(
    () => createFoldEngineCalls(new wasm.FoldEngine()),
    wasm.fold_engine_version()
  );
}

const state = () => useWorkspaceStore.getState();

describe.skipIf(!available)('a tuck’s arrow pulled from Fold, drawn going under the paper', () => {
  beforeAll(async () => {
    const { loadFold } = await import('../../workspaces/foldGateway');
    await loadFold();
  }, 30_000);

  beforeEach(async () => {
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    held.session = createFoldSession({
      document: foldSessionDocumentSource(useWorkspaceStore),
      runtime: await bridge(),
    });
    held.session.retain();
    await settle();
    const ops = JSON.parse(readFileSync(FIXTURE, 'utf8')).workspace.foldSequences[0].steps.map(
      (step: { op: FoldOp }) => step.op
    ) as FoldOp[];
    for (const op of ops) {
      const committed = await held.session.commitStep(op);
      if (committed.status !== 'committed') throw new Error(`commit: ${committed.status}`);
      await settle();
    }
  });

  afterEach(() => {
    held.session?.dispose();
    held.session = null;
  });

  it('tucks only its head’s point under the pocket its flap goes into, where its stroke goes under', async () => {
    // The top folded down and tucked under both corner flaps, pulled as the step before it lands.
    const tuck = state().foldSequences[0]!.document.steps[2]!;
    expect(
      await pullFromFold(
        [{ kind: 'step', step: tuck.id, moment: 'before' }],
        { kind: 'end' },
        { via: 'fold' }
      )
    ).toBe(1);
    const { steps, assets } = state().diagram!;
    const step = steps.filter(isStep)[0]!;
    const arrow = step.annotations
      .filter(isKnownAnnotation)
      .find((mark) => mark.kind === 'valley-arrow' && mark.pocket);
    expect(arrow?.behind?.to).toBeGreaterThanOrEqual(1);
    // On a card, over the picture's layers, with Behind: Hidden chosen for it.
    const source = stepPictureSource(step, assets);
    expect(source?.kind).toBe('scene');
    const painted = source?.kind === 'scene' ? paintScene(source, DEFAULT_DIAGRAM_STYLE) : null;
    const frame = frameOf(painted!.frame.width, painted!.frame.height)!;
    const drawing = annotationDrawing(
      [withBehindLook(arrow!, 'hidden')],
      frame,
      CARD_FRAME_PX,
      DEFAULT_DIAGRAM_STYLE,
      pictureGeometry(step, assets, DEFAULT_DIAGRAM_STYLE).layers
    );
    const tucked = tuckedArcHead(drawing);
    expect(tucked).not.toBeNull();
    const { head, cover, goesUnder, mm } = tucked!;
    expect(underAny(head.tip, cover)).toBe(true);
    expect(shareShown(head, cover)).toBeGreaterThan(0.75);
    expect(distanceToEdge(goesUnder, cover) / mm).toBeLessThan(1);
  }, 60_000);
});
