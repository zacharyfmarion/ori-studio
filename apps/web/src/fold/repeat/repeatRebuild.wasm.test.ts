import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseNativeProjectFile } from '../../lib/nativeProjectFile';
import {
  isLockedStep,
  type FoldChoices,
  type FoldOp,
  type FoldPrecreaseOp,
  type FoldSequenceDocument,
  type FoldStep,
} from '../document/foldSequenceDocument';
import { readFoldSequences } from '../document/foldSequenceFile';
import { createFoldEngineCalls } from '../engine/foldEngineCalls';
import { createFoldEngineCompoundCalls } from '../engine/foldEngineCompoundCalls';
import { withFlatScenes } from '../engine/foldFlatScenes.fixtures';
import { runFoldSearch } from '../engine/foldSearch';
import type { RepeatSegment } from './repeatGeometry';
import {
  prepareRepeat,
  REPEAT_PREPARATION_MS,
  type RepeatRequest,
  type RepeatSourceStep,
} from './repeatPreparation';
import {
  rebuildSavedRepeatSearch,
  type RepeatCandidateCompare,
  type RepeatRebuildInput,
} from './repeatRebuild';
import { foldRepeatEntries } from './repeatRecord';

/**
 * A saved Repeat whose range holds an inserted precrease, rebuilt from that
 * range on the Repeat regressions. A precrease inserted after the sheet lies
 * in no saved range — a range runs from its first step to its last — so here
 * it goes in between two of the range's steps.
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

function stepsOf(document: FoldSequenceDocument): FoldStep[] {
  return document.steps.filter((step): step is FoldStep => !isLockedStep(step));
}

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

/** A source step of a range: `step` between the states `before` and `after`. */
function source(
  step: { id: string; op: FoldOp; choices?: FoldChoices },
  before: number,
  after: number
): RepeatSourceStep {
  return {
    id: step.id,
    op: step.op,
    ...(step.choices ? { choices: step.choices } : {}),
    before,
    after,
  };
}

/** A whole-line valley precrease through every layer, along the free line through `a` and `b`. */
function precrease(
  a: [number, number],
  b: [number, number],
  moving: [number, number]
): FoldPrecreaseOp {
  return {
    kind: 'precrease',
    line: { via: 'free', through: [a, b] },
    direction: 'valley',
    seed: { scope: 'all' },
    moving,
  };
}

/** What the step that landed `state` creased, as the walk reads it: its non-border creases and marks, in sheet coordinates. */
function madeBy(e: Engine, state: number): RepeatSegment[] {
  const poses = e.poses(state);
  return [
    ...poses.creases.filter((crease) => crease.kind !== 'border' && crease.made_at === poses.step),
    ...poses.marks.filter((mark) => mark.made_at === poses.step),
  ].map((crease) => ({ a: crease.from, b: crease.to }));
}

/** Segments as sorted, rounded end pairs, so two sets compare whichever way each segment runs. */
function unordered(segments: readonly RepeatSegment[]): string[] {
  const end = ({ x, y }: { x: number; y: number }) =>
    [x, y].map((v) => (Math.round(v * 1e9) / 1e9 + 0).toFixed(9)).join(',');
  return segments.map(({ a, b }) => [end(a), end(b)].sort().join(' – ')).sort();
}

/**
 * Whether the creases `a` and `b` lie along each other, however each set is
 * split: an entry folded on a later state crosses more creases than its
 * source did, so its crease is cut in more places.
 */
function sameCreases(a: readonly RepeatSegment[], b: readonly RepeatSegment[]): boolean {
  const along = (p: { x: number; y: number }, { a: from, b: to }: RepeatSegment) => {
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    const t = ((p.x - from.x) * dx + (p.y - from.y) * dy) / (dx * dx + dy * dy);
    return (
      t > -1e-9 && t < 1 + 1e-9 && Math.hypot(from.x + t * dx - p.x, from.y + t * dy - p.y) < 1e-7
    );
  };
  const covered = (by: readonly RepeatSegment[], set: readonly RepeatSegment[]) =>
    set.every(({ a: from, b: to }) =>
      [0.1, 0.3, 0.5, 0.7, 0.9].every((t) => {
        const p = { x: from.x + t * (to.x - from.x), y: from.y + t * (to.y - from.y) };
        return by.some((segment) => along(p, segment));
      })
    );
  return covered(a, b) && covered(b, a);
}

/** No choice is asked on these ranges: a comparison asked one fails the test. */
const NO_CHOICE: RepeatCandidateCompare = () => {
  throw new Error('the preparation asked for a choice');
};

/**
 * The rebuild the walk asks, run as the worker runs a search, then checked
 * as the walk uses it: one more entry, X's; the entries before and after it
 * repeating their source steps; folded on the new parent, it lands; and what
 * it carries on is X's creases and their mirrors, which are what X's entry
 * creases.
 */
function rebuildsAndLands(e: Engine, input: RepeatRebuildInput, xId: string) {
  const { request, saved, inserted } = input;
  const live = e.live();
  const result = runFoldSearch(
    rebuildSavedRepeatSearch(e, input, NO_CHOICE),
    REPEAT_PREPARATION_MS
  );
  expect(e.live(), 'every trial state let go').toBe(live);
  if (result.status !== 'rebuilt') throw new Error(JSON.stringify(result));
  const { op, carried } = result;

  expect(op.steps).toHaveLength(saved.steps.length + 1);
  expect(op.steps.map((entry) => entry.sourceStep)).toEqual(request.steps.map((step) => step.id));
  expect(op.steps.map((entry) => entry.sourceStep)).toContain(xId);
  expect(op).toMatchObject({
    kind: 'repeat',
    source: request.source,
    axis: saved.axis,
    parentState: e.fingerprint(request.parent),
  });
  expect(op.side).toBe(saved.side);

  const landed = e.step(request.parent, op);
  if (landed.status !== 'ok') throw new Error(JSON.stringify(landed));
  expect(landed.fingerprint).toBe(op.steps.at(-1)!.expect);
  e.release([landed.state]);

  expect(carried.slice(0, inserted.length)).toEqual(inserted);
  const mirrors = carried.slice(inserted.length);
  expect(mirrors).toHaveLength(inserted.length);
  const x = op.steps.findIndex((entry) => entry.sourceStep === xId);
  const entries = foldRepeatEntries(e, request.parent, op.steps.slice(0, x + 1));
  expect(entries.refused).toBeNull();
  expect(sameCreases(mirrors, madeBy(e, entries.states.at(-1)!))).toBe(true);
  e.release(entries.states);
  expect(e.live()).toBe(live);
  return { op, mirrors };
}

describe.skipIf(!existsSync(WASM))(
  'rebuildSavedRepeatSearch on the Repeat regressions (tests/fixtures/fold-regressions)',
  () => {
    it('repeat-behind-diagonal.osf: a precrease across the front flap’s tip, inserted before the petal fold, is repeated behind with the rest of the range', async () => {
      const e = await engine();
      const live = e.live();
      const document = opened('repeat-behind-diagonal.osf');
      const steps = stepsOf(document);
      const sheet = e.sheet(document.paper);
      if (sheet.status !== 'ok') throw new Error('sheet');
      const old = [sheet.state, ...folded(e, sheet.state, steps)];
      const saved = steps[8]!.op;
      if (saved.kind !== 'repeat') throw new Error('the last step is no Repeat');
      // Its range: the two kite precreases, then the petal fold.
      expect(saved.source).toMatchObject({ first: steps[5]!.id, last: steps[7]!.id });

      // Only the front flap's top layer moves across its tip: no layer is joined to it there.
      const x = {
        id: 'fstep-inserted',
        op: {
          kind: 'precrease',
          line: {
            via: 'free',
            through: [
              [0, 0.85],
              [0.15, 1],
            ],
          },
          direction: 'valley',
          seed: { scope: 'depth', at: [0.02, 0.97], layers: 1 },
        } satisfies FoldPrecreaseOp,
      };
      const [xState, petal] = folded(e, old[7]!, [x, steps[7]!]);
      const request: RepeatRequest = {
        parent: petal!,
        source: { first: steps[5]!.id, last: steps[7]!.id, revision: 'fh1:rebuilt' },
        steps: [
          source(steps[5]!, old[5]!, old[6]!),
          source(steps[6]!, old[6]!, old[7]!),
          source(x, old[7]!, xState!),
          source(steps[7]!, xState!, petal!),
        ],
        axis: saved.axis,
        baseline: steps[4]!.id,
      };
      const inserted = madeBy(e, xState!);
      expect(inserted.length).toBeGreaterThan(0);

      const { mirrors } = rebuildsAndLands(
        e,
        { request, saved, oldParent: old[8]!, inserted },
        x.id
      );

      // Across the diagonal y = x: (x, y) to (y, x).
      expect(unordered(mirrors)).toEqual(
        unordered(inserted.map(({ a, b }) => ({ a: { x: a.y, y: a.x }, b: { x: b.y, y: b.x } })))
      );
      e.release([...old, xState!, petal!]);
      expect(e.live()).toBe(live);
    });

    it('repeat-diagonal-precrease.osf: a precrease inserted inside a range repeated across the vertical center line is repeated with it', async () => {
      const e = await engine();
      const live = e.live();
      const document = opened('repeat-diagonal-precrease.osf');
      const [diagonal] = stepsOf(document);
      if (diagonal?.op.kind !== 'precrease') throw new Error('a precrease');
      // The diagonal precrease, then a quarter line: the range a Repeat across x = 1/2 was saved for.
      const quarter = { id: 'fstep-quarter', op: precrease([0.25, 0], [0.25, 1], [0.125, 0.5]) };
      const sheet = e.sheet(document.paper);
      if (sheet.status !== 'ok') throw new Error('sheet');
      const old = [sheet.state, ...folded(e, sheet.state, [diagonal, quarter])];
      const prepared = prepareRepeat(e, {
        parent: old[2]!,
        axis: { n: [1, 0], d: 0.5 },
        steps: [source(diagonal, old[0]!, old[1]!), source(quarter, old[1]!, old[2]!)],
        source: { first: diagonal.id, last: quarter.id, revision: 'fh1:saved' },
      });
      if (prepared.status !== 'ready') throw new Error(JSON.stringify(prepared));
      const saved = prepared.op;
      expect(saved.steps).toHaveLength(2);

      // An eighth line inserted between them: its mirror is the seven-eighths line.
      const x = { id: 'fstep-inserted', op: precrease([0.125, 0], [0.125, 1], [0.0625, 0.5]) };
      const [xState, parent] = folded(e, old[1]!, [x, quarter]);
      const request: RepeatRequest = {
        parent: parent!,
        source: { first: diagonal.id, last: quarter.id, revision: 'fh1:rebuilt' },
        steps: [
          source(diagonal, old[0]!, old[1]!),
          source(x, old[1]!, xState!),
          source(quarter, xState!, parent!),
        ],
        axis: saved.axis,
        baseline: null,
      };
      // The eighth line, cut where it crosses the diagonal.
      const inserted = madeBy(e, xState!);
      expect(unordered(inserted)).toEqual(
        unordered([
          { a: { x: 0.125, y: 0 }, b: { x: 0.125, y: 0.125 } },
          { a: { x: 0.125, y: 0.125 }, b: { x: 0.125, y: 1 } },
        ])
      );

      const { mirrors } = rebuildsAndLands(
        e,
        { request, saved, oldParent: old[2]!, inserted },
        x.id
      );

      // Across x = 1/2: (x, y) to (1 − x, y).
      expect(unordered(mirrors)).toEqual(
        unordered([
          { a: { x: 0.875, y: 0 }, b: { x: 0.875, y: 0.125 } },
          { a: { x: 0.875, y: 0.125 }, b: { x: 0.875, y: 1 } },
        ])
      );
      e.release([...old, xState!, parent!]);
      expect(e.live()).toBe(live);
    });
  }
);
