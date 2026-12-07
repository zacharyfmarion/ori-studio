import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FOLD_FRONT_VIEW, type FoldOrbitAngles } from '../canvas/placed/foldPlacedCamera';
import { initialFoldReaderState, withFoldCursor } from '../document/foldReaderState';
import { sequenceOf, step } from '../document/foldSequence.fixtures';
import type {
  FoldPaperSide,
  FoldPlainOp,
  FoldSequenceDocument,
  FoldTurn3d,
} from '../document/foldSequenceDocument';
import { createFoldEngineCalls } from '../engine/foldEngineCalls';
import { createFoldSession } from '../session/foldSession';
import { inProcessFoldRuntime, memoryFoldDocument, settle } from '../session/foldSession.fixtures';
import { selectFoldCursorNode } from '../session/foldSessionState';
import { foldImportViewedSide } from './foldImportUp';
import { foldCursorReady } from './foldSessionWaits';

/**
 * Import CP on a raised anchor keeps the side of the face the folder sees
 * (`foldImportViewedSide`); before the first orbit it reads the side from
 * the pane's own default view. Right after a 3D turn that view is straight
 * on (`implementation-plans/fold-3d-hold-still.md`, L28), and the model is
 * seen turned, so the side picked is the turned model's, over the real
 * bridge.
 *
 * Skipped when the bridge has not been built (a fresh worktree before
 * `build:wasm`); CI builds it before the web tests run.
 */
const ROOT = process.cwd();
const WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const available = existsSync(WASM);

/** The book fold's right half raised to stand at 90°: the left half, the anchor, lies on the table. */
const RAISE: FoldPlainOp = {
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0.5, 0],
      [0.5, 1],
    ],
  },
  moving: [0.75, 0.5],
  seed: { scope: 'all' },
  landing: { kind: 'outer' },
  angle: 90,
  on: [0.75, 0.5],
};

const turned = (turn: FoldTurn3d): FoldSequenceDocument =>
  sequenceOf([
    step('fstep-1', null, RAISE),
    step('fstep-2', 'fstep-1', { kind: 'rotate-3d', turn }),
  ]);

/** The side Import CP keeps at `cursor`, the pane's orbit `orbit` (none before the first orbit). */
async function sideAt(
  document: FoldSequenceDocument,
  cursor: string,
  orbit: FoldOrbitAngles | null = null
): Promise<FoldPaperSide | null> {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const runtime = inProcessFoldRuntime(
    () => createFoldEngineCalls(new wasm.FoldEngine()),
    wasm.fold_engine_version()
  );
  const source = memoryFoldDocument({
    held: { document, readOnlyRaw: null },
    reader: withFoldCursor(initialFoldReaderState(document.id), document, cursor),
  });
  const session = createFoldSession({ document: source, runtime });
  session.retain();
  try {
    for (
      let round = 0;
      round < 20 && selectFoldCursorNode(session.store.getState()).status !== 'ok';
      round += 1
    )
      await settle();
    const ready = await foldCursorReady(session);
    if (ready.status !== 'ready') throw new Error(ready.status);
    return await foldImportViewedSide(session, ready, () => orbit);
  } finally {
    session.dispose();
  }
}

const other = (side: FoldPaperSide | null) =>
  side === 'front' ? 'back' : side === 'back' ? 'front' : null;

describe.skipIf(!available)('Import CP right after a 3D turn', () => {
  it('keeps the side of the turned model seen straight on', async () => {
    // The anchor lies face up: straight on, the eye sees its top.
    const straightOn = await sideAt(sequenceOf([step('fstep-1', null, RAISE)]), 'fstep-1', {
      ...FOLD_FRONT_VIEW,
    });
    expect(straightOn).not.toBeNull();
    // Spun a half turn about the vertical, the model shows the eye the anchor's underside.
    expect(await sideAt(turned({ frontBack: 0, leftRight: 0, spin: 180 }), 'fstep-2')).toBe(
      other(straightOn)
    );
    // Tipped toward the eye, nearly onto its edge, its top is still what is seen straight on, where an
    // eye raised to look over the flap, as a state's own default view is, would see its underside.
    expect(await sideAt(turned({ frontBack: 85, leftRight: 0, spin: 0 }), 'fstep-2')).toBe(
      straightOn
    );
    // Tipped past the edge, the underside.
    expect(await sideAt(turned({ frontBack: 120, leftRight: 0, spin: 0 }), 'fstep-2')).toBe(
      other(straightOn)
    );
  });

  it('reads the side from the eye where the folder has orbited', async () => {
    const straightOn = await sideAt(sequenceOf([step('fstep-1', null, RAISE)]), 'fstep-1', {
      ...FOLD_FRONT_VIEW,
    });
    // Spun a half turn, and the eye gone round behind it: the top again.
    const behind = { yaw: Math.PI, pitch: FOLD_FRONT_VIEW.pitch, roll: 0 };
    expect(await sideAt(turned({ frontBack: 0, leftRight: 0, spin: 180 }), 'fstep-2', behind)).toBe(
      straightOn
    );
  });
});
