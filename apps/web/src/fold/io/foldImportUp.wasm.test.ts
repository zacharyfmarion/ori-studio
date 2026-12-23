import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FOLD_TOP_VIEW, type FoldOrbitAngles } from '../canvas/placed/foldPlacedCamera';
import { FOLD_TURN_VIEW, foldEyeDirection } from '../canvas/placed/foldPlacedViews';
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
 * the pane's own default view. Right after a 3D turn that view is the turn
 * view, from the front and 50° up (`implementation-plans/fold-3d-hold-still.md`,
 * L28), and the model is seen turned, so the side picked is the turned
 * model's, over the real bridge. The turns are in the table's angles
 * (section 15): stage 1–4's half spin is left/right 180°, a turn over side
 * to side.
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
  it('keeps the side of the turned model seen at the turn view', async () => {
    // The anchor lies face up: at the turn view, the eye sees its top.
    const atTurnView = await sideAt(sequenceOf([step('fstep-1', null, RAISE)]), 'fstep-1', {
      ...FOLD_TURN_VIEW,
    });
    expect(atTurnView).not.toBeNull();
    // Turned over side to side, the model shows the eye the anchor's underside.
    expect(await sideAt(turned({ frontBack: 0, leftRight: 180, spin: 0 }), 'fstep-2')).toBe(
      other(atTurnView)
    );
    // Tipped 125° toward the front, nearly onto its edge as the turn view, 50° up, sees it: its top is
    // still what that view sees, where the eye straight above, as the top view is, sees its underside.
    const tipped = turned({ frontBack: 125, leftRight: 0, spin: 0 });
    expect(await sideAt(tipped, 'fstep-2')).toBe(atTurnView);
    expect(await sideAt(tipped, 'fstep-2', { ...FOLD_TOP_VIEW })).toBe(other(atTurnView));
    // Tipped past the edge, the underside.
    expect(await sideAt(turned({ frontBack: 140, leftRight: 0, spin: 0 }), 'fstep-2')).toBe(
      other(atTurnView)
    );
  });

  it('reads the side from the eye where the folder has orbited', async () => {
    const atTurnView = await sideAt(sequenceOf([step('fstep-1', null, RAISE)]), 'fstep-1', {
      ...FOLD_TURN_VIEW,
    });
    // Turned over side to side, and the eye gone under the table, the view cube's Bottom: the top again.
    const below: FoldOrbitAngles = { yaw: 0, pitch: -Math.PI, roll: 0 };
    expect(foldEyeDirection(below)).toEqual([
      expect.closeTo(0, 12),
      expect.closeTo(0, 12),
      expect.closeTo(-1, 12),
    ]);
    expect(await sideAt(turned({ frontBack: 0, leftRight: 180, spin: 0 }), 'fstep-2', below)).toBe(
      atTurnView
    );
  });
});
