import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseNativeProjectFile } from '../../lib/nativeProjectFile';
import {
  isLockedStep,
  type FoldChoices,
  type FoldOp,
  type FoldPrecreaseOp,
  type FoldRepeatOp,
  type FoldSequenceDocument,
  type FoldStep,
} from '../document/foldSequenceDocument';
import { readFoldSequences } from '../document/foldSequenceFile';
import { createFoldEngineCalls } from '../engine/foldEngineCalls';
import { createFoldEngineCompoundCalls } from '../engine/foldEngineCompoundCalls';
import { withFlatScenes } from '../engine/foldFlatScenes.fixtures';
import type { RepeatSegment } from './repeatGeometry';
import { prepareRepeat } from './repeatPreparation';
import { recordRepeat, type RepeatReseat } from './repeatRecord';

/**
 * A saved Repeat recorded again on the Repeat regressions, each path folded
 * again with a precrease inserted after the sheet: the Repeat's range does
 * not hold it, so its entries keep their ops (the re-seat here is the
 * identity) and only its pins move.
 */

const ROOT = process.cwd();
const WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const FIXTURES = resolve(ROOT, '../../tests/fixtures/fold-regressions');

type Engine = Awaited<ReturnType<typeof engine>>;

async function engine() {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const raw = new wasm.FoldEngine();
  return withFlatScenes({ ...createFoldEngineCalls(raw), ...createFoldEngineCompoundCalls(raw) });
}

function opened(name: string): FoldSequenceDocument {
  const project = parseNativeProjectFile(readFileSync(resolve(FIXTURES, name), 'utf8'));
  const [held] = readFoldSequences(project.workspace.foldSequences);
  if (!held) throw new Error(`${name}: no sequence`);
  return held.document;
}

/**
 * The precrease inserted after the sheet: a valley across the bottom left
 * corner, a crease no step of these paths folds along. (A midline would be
 * one: the repeat-behind-diagonal path's first squash no longer finds its
 * flap over a precreased one.)
 */
const CORNER: FoldPrecreaseOp = {
  kind: 'precrease',
  line: {
    via: 'free',
    through: [
      [0, 0.125],
      [0.125, 0],
    ],
  },
  direction: 'valley',
  seed: { scope: 'all' },
  moving: [0.03125, 0.03125],
};

const IDENTITY: RepeatReseat = ({ op, choices }) => ({ op, ...(choices ? { choices } : {}) });

/** `steps` folded in turn from `from`: every state they land, in order. */
function folded(
  e: Engine,
  from: number,
  steps: readonly { op: FoldOp; choices?: FoldChoices }[]
): number[] {
  const states: number[] = [];
  for (const step of steps) {
    const landed = e.step(states.at(-1) ?? from, step.op, step.choices);
    if (landed.status !== 'ok') throw new Error(`${step.op.kind}: ${JSON.stringify(landed)}`);
    states.push(landed.state);
  }
  return states;
}

/**
 * A fixture's one path folded from the sheet as saved, each step at its
 * stored fingerprint; and again with {@link CORNER} inserted after the
 * sheet, its first `kept` steps folded on it as they are saved.
 */
function twice(e: Engine, document: FoldSequenceDocument, kept: (steps: FoldStep[]) => number) {
  const steps = document.steps.filter((step): step is FoldStep => !isLockedStep(step));
  const sheet = e.sheet(document.paper);
  if (sheet.status !== 'ok') throw new Error('sheet');
  const old = [sheet.state, ...folded(e, sheet.state, steps)];
  for (const [i, step] of steps.entries())
    expect(e.fingerprint(old[i + 1]!), `${step.op.kind} replays to its stored fingerprint`).toBe(
      step.expect
    );
  const [x] = folded(e, sheet.state, [{ op: CORNER }]);
  const now = [sheet.state, x!, ...folded(e, x!, steps.slice(0, kept(steps)))];
  return { steps, old, now, x: x!, held: [...old, ...now.slice(1)] };
}

/** What the step that landed `state` creased, as the walk reads it: its non-border creases and marks, in sheet coordinates. */
function madeBy(e: Engine, state: number): RepeatSegment[] {
  const poses = e.poses(state);
  return [
    ...poses.creases.filter((crease) => crease.kind !== 'border' && crease.made_at === poses.step),
    ...poses.marks.filter((mark) => mark.made_at === poses.step),
  ].map((crease) => ({ a: crease.from, b: crease.to }));
}

/**
 * `saved` recorded again on `parent`, the state it folds from once the
 * corner precrease is in, as the walk asks; then folded there, as the walk
 * folds it.
 */
function recordedOn(
  e: Engine,
  input: { saved: FoldRepeatOp; oldParent: number; parent: number; x: number }
) {
  const { saved, oldParent, parent, x } = input;
  const live = e.live();
  const result = recordRepeat(
    e,
    { parent, oldParent, op: saved, revision: 'fh1:inserted', inserted: madeBy(e, x) },
    IDENTITY
  );
  expect(e.live(), 'every state it folded let go').toBe(live);
  if (result.status !== 'recorded') throw new Error(JSON.stringify(result));
  const { op } = result;
  // The same entries, the same ops: only the pins move.
  expect(op).toMatchObject({
    kind: 'repeat',
    axis: saved.axis,
    source: { ...saved.source, revision: 'fh1:inserted' },
    parentState: e.fingerprint(parent),
  });
  expect(op.side).toBe(saved.side);
  const kept = ({ op: entry, choices, sourceStep }: FoldRepeatOp['steps'][number]) => ({
    entry,
    choices,
    sourceStep,
  });
  expect(op.steps.map(kept)).toEqual(saved.steps.map(kept));
  // Every entry lands with the corner precrease in it now, where it did not before.
  for (const [i, entry] of op.steps.entries())
    expect(entry.expect).not.toBe(saved.steps[i]!.expect);
  // As saved, its pins name the old states: on the new parent it is refused.
  expect(e.step(parent, saved)).toMatchObject({
    status: 'refused',
    refusal: { code: 'repeat_failed', reason: 'repeat_parent_changed' },
  });
  // Recorded again, it lands where its last entry says.
  const landed = e.step(parent, op);
  if (landed.status !== 'ok') throw new Error(JSON.stringify(landed));
  expect(landed.fingerprint).toBe(op.steps.at(-1)!.expect);
  e.release([landed.state]);
  expect(e.live()).toBe(live);
}

describe.skipIf(!existsSync(WASM))(
  'recordRepeat on the Repeat regressions (tests/fixtures/fold-regressions), a precrease inserted after the sheet',
  () => {
    it.each(['repeat-after-repeat.osf', 'repeat-behind-diagonal.osf'])(
      '%s: the saved Repeat, recorded again on the step before it folded with the corner precrease in, lands',
      async (name) => {
        const e = await engine();
        const live = e.live();
        const { steps, old, now, x, held } = twice(e, opened(name), (all) => all.length - 1);
        const saved = steps.at(-1)!.op;
        if (saved.kind !== 'repeat') throw new Error('the last step is no Repeat');

        recordedOn(e, { saved, oldParent: old.at(-2)!, parent: now.at(-1)!, x });

        e.release(held);
        expect(e.live()).toBe(live);
      }
    );

    it('repeat-behind-diagonal.osf: a saved Repeat whose own pins refused it before the insert is refused again, not re-pinned', async () => {
      const e = await engine();
      const live = e.live();
      const { steps, old, now, x, held } = twice(
        e,
        opened('repeat-behind-diagonal.osf'),
        (all) => all.length - 1
      );
      const saved = steps.at(-1)!.op;
      if (saved.kind !== 'repeat') throw new Error('the last step is no Repeat');
      const asked = { parent: now.at(-1)!, revision: 'fh1:inserted', inserted: madeBy(e, x) };

      // Folded from the step before its own parent, as if that step had changed since it was saved.
      const moved = old.at(-3)!;
      expect(e.step(moved, saved)).toMatchObject({
        status: 'refused',
        refusal: { code: 'repeat_failed', reason: 'repeat_parent_changed' },
      });
      expect(recordRepeat(e, { ...asked, oldParent: moved, op: saved }, IDENTITY)).toEqual({
        status: 'refused',
        code: 'repeat_parent_changed',
        at: 0,
      });

      // Its second entry saved landing elsewhere than it does.
      const drifted: FoldRepeatOp = {
        ...saved,
        steps: saved.steps.map((entry, i) =>
          i === 1 ? { ...entry, expect: saved.parentState } : entry
        ),
      };
      expect(e.step(old.at(-2)!, drifted)).toMatchObject({
        status: 'refused',
        refusal: { code: 'repeat_failed', reason: 'repeat_step_changed', step: 1 },
      });
      expect(recordRepeat(e, { ...asked, oldParent: old.at(-2)!, op: drifted }, IDENTITY)).toEqual({
        status: 'refused',
        code: 'repeat_step_changed',
        at: 1,
      });

      e.release(held);
      expect(e.live()).toBe(live);
    });

    it('repeat-diagonal-precrease.osf: the diagonal precrease repeated across the vertical center line, recorded again with the corner precrease in, lands', async () => {
      const e = await engine();
      const live = e.live();
      const { steps, old, now, x, held } = twice(
        e,
        opened('repeat-diagonal-precrease.osf'),
        (all) => all.length
      );
      // The fixture saves no Repeat: the one its regression prepares, on the path as saved.
      const [precrease] = steps;
      if (precrease?.op.kind !== 'precrease') throw new Error('a precrease');
      const prepared = prepareRepeat(e, {
        parent: old[1]!,
        axis: { n: [1, 0], d: 0.5 },
        steps: [
          {
            id: precrease.id,
            op: precrease.op,
            ...(precrease.choices ? { choices: precrease.choices } : {}),
            before: old[0]!,
            after: old[1]!,
          },
        ],
        source: { first: precrease.id, last: precrease.id, revision: 'fh1:saved' },
      });
      if (prepared.status !== 'ready') throw new Error(JSON.stringify(prepared));

      recordedOn(e, { saved: prepared.op, oldParent: old[1]!, parent: now.at(-1)!, x });

      e.release(held);
      expect(e.live()).toBe(live);
    });
  }
);
