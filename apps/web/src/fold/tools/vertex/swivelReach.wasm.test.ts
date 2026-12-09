import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseNativeProjectFile } from '../../../lib/nativeProjectFile';
import { foldPickIndex, type FoldPickIndex, type FoldSegmentPick } from '../../canvas/foldPicking';
import {
  isLockedStep,
  vertexDirectionOf,
  type FoldDirection,
  type FoldSequenceDocument,
  type FoldStep,
  type FoldVertexOp,
  type SheetPoint,
} from '../../document/foldSequenceDocument';
import { readFoldSequences } from '../../document/foldSequenceFile';
import { createFoldEngineCalls, type FoldEngineCalls } from '../../engine/foldEngineCalls';
import {
  createFoldEngineCompoundCalls,
  type FoldEngineCompoundCalls,
} from '../../engine/foldEngineCompoundCalls';
import {
  createFoldEngineVertexCalls,
  type FoldEngineVertexCalls,
} from '../../engine/foldEngineSquashCalls';
import type { FoldSwivelSitesOp } from '../../engine/foldEngineSquashWire';
import type { FoldEngineOutcome } from '../../engine/foldEngineWire';
import { flatScene } from '../../engine/foldFlatScenes.fixtures';
import {
  swivelReach,
  swivelReachAsk,
  swivelReachesNothing,
  swivelReachView,
  type FoldSwivelReach,
  type FoldSwivelReachAsk,
} from './swivelReach';

/**
 * A swivel's reach over the real bridge, in-process, on the example projects
 * (`tests/fixtures/fold-examples`): from the line that moves, the lines it
 * offers are exactly the ones it lands on — each offered lands the ways it
 * says, every line not offered folds at no site the engine finds, asked
 * through the family's own fold call rather than the question the reach
 * asks — and the swivel offered for the owner's edge and line is the one a
 * click previews and a commit lands, to the fingerprint the example stores.
 *
 * Skipped when the bridge has not been built (a fresh worktree before
 * `build:wasm`); CI builds it before the web tests run.
 */
const ROOT = process.cwd();
const WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const EXAMPLES = resolve(ROOT, '../../tests/fixtures/fold-examples');
const available = existsSync(WASM) && existsSync(EXAMPLES);

interface Engine {
  calls: FoldEngineCalls;
  compound: FoldEngineCompoundCalls;
  vertex: FoldEngineVertexCalls;
}

async function engine(): Promise<Engine> {
  const wasm = await import('../../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const fold = new wasm.FoldEngine();
  return {
    calls: createFoldEngineCalls(fold),
    compound: createFoldEngineCompoundCalls(fold),
    vertex: createFoldEngineVertexCalls(fold),
  };
}

function landed<T>(outcome: FoldEngineOutcome<T>): T {
  if (outcome.status !== 'ok') throw new Error(`refused: ${JSON.stringify(outcome.refusal)}`);
  return outcome;
}

function opened(name: string): FoldSequenceDocument {
  const project = parseNativeProjectFile(readFileSync(resolve(EXAMPLES, name), 'utf8'));
  const [held] = readFoldSequences(project.workspace.foldSequences);
  if (!held) throw new Error(`${name}: no sequence`);
  return held.document;
}

/** The state the `n`th step of the file (1 for its first) folds from, and the step. */
function parentOf(
  { calls }: Engine,
  document: FoldSequenceDocument,
  n: number
): { state: number; step: FoldStep } {
  const steps = new Map(
    document.steps.map((node) => {
      if (isLockedStep(node)) throw new Error(`${node.id} is locked`);
      return [node.id, node] as const;
    })
  );
  const step = [...steps.values()][n - 1];
  if (!step) throw new Error(`no step ${n}`);
  const path: FoldStep[] = [];
  for (
    let at = step.parent ? steps.get(step.parent) : undefined;
    at;
    at = at.parent ? steps.get(at.parent) : undefined
  ) {
    path.unshift(at);
  }
  let state = landed(calls.sheet(document.paper)).state;
  for (const each of path) state = landed(calls.step(state, each.op, each.choices)).state;
  return { state, step };
}

/** Whether `op` folds, by the family's own call: one order landed, or several to choose from. */
function folds({ calls, vertex }: Engine, state: number, op: FoldVertexOp): boolean {
  const tried = vertex.vertexFold(state, op);
  if (tried.status !== 'ok') return false;
  if (tried.result === 'landed') calls.release([tried.state]);
  else vertex.releaseVertexChoices([tried.pending]);
  return true;
}

/** The segment a pane offers through a sheet point: the one whose sheet stretch holds it. */
function segmentThrough(index: FoldPickIndex, at: SheetPoint): FoldSegmentPick {
  const segment = [...index.folded.segments, ...index.creasePattern.segments].find(
    ({ sheet: [a, b] }) => {
      const cross = (b[0] - a[0]) * (at[1] - a[1]) - (b[1] - a[1]) * (at[0] - a[0]);
      const along = (at[0] - a[0]) * (b[0] - a[0]) + (at[1] - a[1]) * (b[1] - a[1]);
      const length = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
      return Math.abs(cross) < 1e-9 && along > 0 && along < length;
    }
  );
  if (!segment) throw new Error(`no line through ${at.join(', ')}`);
  return segment;
}

const WAYS: readonly FoldDirection[] = ['valley', 'mountain'];

/**
 * Every line asked lands each way exactly when the reach says, at some site
 * the engine finds that lays the line on that very crease that way; every
 * offered line is kept the folder's way. How many lines it lands on
 * nowhere.
 */
function expectExactlyWhatLands(
  e: Engine,
  state: number,
  ask: FoldSwivelReachAsk,
  reach: FoldSwivelReach
): number {
  const offered = new Map(reach.landings.map((landing) => [landing.target, landing]));
  let nowhere = 0;
  for (const target of ask.targets) {
    if (target.id === ask.line.id || 'through' in target) continue;
    const name = `${ask.line.id} onto ${target.id}`;
    const sitesOp: FoldSwivelSitesOp = {
      kind: 'swivel',
      via: 'edge',
      edge: ask.line.at,
      target: { via: 'crease', at: target.at },
      direction: ask.direction,
      lineOntoLine: true,
    };
    const found = e.vertex.swivelSites(state, [sitesOp]);
    const on = found.line[0];
    const sites = on === null || on === undefined ? [] : (found.sites[on] ?? []);
    const onto = found.onto[0] ?? [];
    const lands = WAYS.map((direction, w) =>
      sites.some(
        (site, k) =>
          onto[k]?.[w] === true && folds(e, state, { ...sitesOp, fold: site.fold, direction })
      )
    );
    const landing = offered.get(target.id);
    expect(landing?.directions ?? [false, false], name).toEqual(lands);
    if (!landing) {
      nowhere += 1;
      continue;
    }
    // Kept as the folder asked it, folding when that way lands (and refused,
    // with the other way offered, when not).
    expect(vertexDirectionOf(landing.op), name).toBe(ask.direction);
    expect(folds(e, state, landing.op), name).toBe(lands[ask.direction === 'valley' ? 0 : 1]);
  }
  return nowhere;
}

/**
 * `value` with every number matched to rounding: the reach describes each
 * line once, so a target's preview may be another crease's on its line.
 */
function toRounding(value: unknown): unknown {
  if (typeof value === 'number') return expect.closeTo(value, 9);
  if (Array.isArray(value)) return value.map(toRounding);
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, x]) => [k, toRounding(x)]));
  return value;
}

/** The owner's swivel on the squashed kite's folded edge (step 7), from its parent state. */
function hisSwivel(e: Engine) {
  const document = opened('swivel-on-edge.osf');
  const { state, step } = parentOf(e, document, 7);
  const stored = step.op;
  if (stored.kind !== 'swivel' || !('fold' in stored) || !('edge' in stored))
    throw new Error('step 7 is the swivel on a folded edge');
  const index = foldPickIndex(flatScene(e.calls.scene(state)), e.calls.landmarks(state, []), []);
  const moving = segmentThrough(index, stored.edge);
  const target = stored.target.via === 'crease' ? segmentThrough(index, stored.target.at) : null;
  if (!target) throw new Error('step 7 lands on a crease');
  return { state, step, stored, index, moving, target };
}

describe.skipIf(!available)('a swivel’s reach over the real bridge', () => {
  it('offers, from the owner’s edge on the squashed kite, exactly the lines it lands on, his among them', async () => {
    const e = await engine();
    const { state, step, stored, index, moving, target } = hisSwivel(e);
    const ask = swivelReachAsk(index, {
      tool: 'swivel',
      swivelInput: 'line',
      swivelTarget: 'crease',
      picks: [moving],
      vertexDirection: 'valley',
    });
    if (!ask) throw new Error('no ask');
    expect(ask.line).toEqual({ id: moving.edge, at: expect.any(Array) });
    const reach = swivelReach(
      (op) => e.compound.compoundAnalysis(state, op),
      (ops) => e.vertex.swivelSites(state, ops),
      ask
    );
    const view = swivelReachView(reach);
    // His edge lands on his line.
    expect(view.lines.has(moving.edge)).toBe(true);
    const his = view.targets.get(moving.edge)?.get(target.edge);
    expect(his).toBeDefined();
    // Not everything is offered: the reach is a choice, not every line.
    expect(expectExactlyWhatLands(e, state, ask, reach)).toBeGreaterThan(0);
    // What the pointer previews over his line is what a click asks, and a commit lands his step.
    if (!his) return;
    expect(his.op).toMatchObject({
      kind: 'swivel',
      via: 'edge',
      direction: 'valley',
      lineOntoLine: true,
    });
    // To rounding: his line's description may be another crease's on it.
    const asked = landed(e.compound.compoundAnalysis(state, his.op));
    expect(asked.family === 'vertex' && asked.analysis).toEqual(toRounding(his.answer.analysis));
    expect(landed(e.calls.step(state, his.op)).fingerprint).toBe(step.expect);
    // His valley only. A mountain lands at the nearest site too, but lays
    // the line beside his crease, end to end with it, not on it (owner
    // feedback, 2026-12-08: a line lands on another only where their paper
    // overlaps).
    expect(his.directions).toEqual([true, false]);
    expect(stored.direction).toBe('valley');
    const onto = ask.targets.find((each) => each.id === target.edge);
    if (!onto || 'through' in onto) throw new Error('his target is a crease');
    const mountain: FoldSwivelSitesOp = {
      kind: 'swivel',
      via: 'edge',
      edge: ask.line.at,
      target: { via: 'crease', at: onto.at },
      direction: 'mountain',
      lineOntoLine: true,
    };
    const found = e.vertex.swivelSites(state, [mountain]);
    const [nearest] = found.sites[found.line[0] ?? -1] ?? [];
    expect(found.onto[0]?.[0]).toEqual([true, false]);
    expect(nearest && folds(e, state, { ...mountain, fold: nearest.fold })).toBe(true);
    // Both kinds land his: open and inside.
    expect(his.kinds).toEqual([true, true]);
  });

  it('keeps, asked inside, the owner’s swivel inside: its letters as figure 2 draws them', async () => {
    const e = await engine();
    const { state, step, index, moving, target } = hisSwivel(e);
    const asked = swivelReachAsk(index, {
      tool: 'swivel',
      swivelInput: 'line',
      swivelTarget: 'crease',
      picks: [moving],
      vertexDirection: 'valley',
    });
    if (!asked) throw new Error('no ask');
    const reachOf = (kind: 'open' | 'inside') =>
      swivelReach(
        (op) => e.compound.compoundAnalysis(state, op),
        (ops) => e.vertex.swivelSites(state, ops),
        { ...asked, kind }
      );
    const his = swivelReachView(reachOf('inside')).targets.get(moving.edge)?.get(target.edge);
    expect(his?.op).toMatchObject({ swivel: 'inside', lineOntoLine: true });
    const analysis = his?.answer.analysis;
    if (analysis?.kind !== 'swivel-by-edge') throw new Error('not a swivel by its edge');
    expect(analysis.creases.map((crease) => crease.letter)).toEqual([
      'valley',
      'valley',
      'mountain',
    ]);
    // It lands, and not as the open one does, at the open one's site: only its kind differs.
    if (!his) return;
    const inside = landed(e.calls.step(state, his.op));
    expect(inside.fingerprint).not.toBe(step.expect);
    const open = swivelReachView(reachOf('open')).targets.get(moving.edge)?.get(target.edge);
    expect(his.op).toEqual({ ...open?.op, swivel: 'inside' });
  });

  it('offers nothing on paper with no folded edge, where an old swivel about a free point still replays', async () => {
    const e = await engine();
    const document = opened('swivel-fold.osf');
    // Branch 1: the bottom edge onto the precreased diagonal, about the pivot clicked.
    const { state, step } = parentOf(e, document, 2);
    const stored = step.op;
    if (stored.kind !== 'swivel' || !('pivot' in stored))
      throw new Error('step 2 is a swivel at a pivot');
    const index = foldPickIndex(flatScene(e.calls.scene(state)), e.calls.landmarks(state, []), []);
    for (const direction of WAYS) {
      const ask = swivelReachAsk(index, {
        tool: 'swivel',
        swivelInput: 'line',
        swivelTarget: 'crease',
        picks: [segmentThrough(index, stored.edge)],
        vertexDirection: direction,
      });
      if (!ask) throw new Error('no ask');
      const reach = swivelReach(
        (op) => e.compound.compoundAnalysis(state, op),
        (ops) => e.vertex.swivelSites(state, ops),
        ask
      );
      // A swivel's creases meet on a folded edge: a flat sheet has none.
      expect(swivelReachesNothing(swivelReachView(reach))).toBe(true);
    }
    expect(landed(e.calls.step(state, stored)).fingerprint).toBe(step.expect);
  });
});
