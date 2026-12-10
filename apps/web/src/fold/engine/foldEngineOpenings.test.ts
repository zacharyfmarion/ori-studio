import { describe, expect, it } from 'vitest';
import type { FoldChoices, FoldOp } from '../document/foldSequenceDocument';
import type { FoldEngineCompoundCalls } from './foldEngineCompoundCalls';
import type { FoldCompoundAnalysis } from './foldEngineCompoundWire';
import { askOpeningTip } from './foldEngineOpenings';
import type { FoldReverseAnalysis } from './foldEngineReverseWire';
import type { FoldEngineOutcome } from './foldEngineWire';

/** A tip as the engine reads one: what the answer carries, by identity. */
const TIP = { tip: [1, 2], flaps: [] } as unknown as FoldReverseAnalysis;

function engineAnswering(answer: FoldEngineOutcome<FoldCompoundAnalysis>) {
  const asks: { state: number; op: unknown; choices: FoldChoices | undefined }[] = [];
  const engine: Pick<FoldEngineCompoundCalls, 'compoundAnalysis'> = {
    compoundAnalysis(state, op, choices) {
      asks.push({ state, op, choices });
      return answer;
    },
  };
  return { engine, asks };
}

const ok = (answer: object) =>
  ({ status: 'ok', ...answer }) as unknown as FoldEngineOutcome<FoldCompoundAnalysis>;

const REVERSE: FoldOp = {
  kind: 'inside-reverse',
  line: { via: 'crease', at: [0.5, 0.5] },
  seed: { scope: 'all' },
};
const CRIMP: FoldOp = {
  kind: 'crimp',
  line: { via: 'crease', at: [0.5, 0.5] },
  second: { via: 'crease', at: [0.5, 0.75] },
  crimp: 'inside',
  seed: { scope: 'all' },
};

describe('askOpeningTip', () => {
  it('reads a reverse fold’s analysis, asked with the choices given', () => {
    const { engine, asks } = engineAnswering(ok({ family: 'reverse', analysis: TIP }));
    const choices: FoldChoices = { root: { n: [0, 1], d: 0.25 } };
    expect(askOpeningTip(engine, 7, REVERSE, choices)).toBe(TIP);
    expect(asks).toEqual([{ state: 7, op: REVERSE, choices }]);
  });

  it('reads a crimp’s tip, at its first line', () => {
    const { engine } = engineAnswering(ok({ family: 'crimp', analysis: { tip: TIP } }));
    expect(askOpeningTip(engine, 7, CRIMP)).toBe(TIP);
  });

  it('gives none when the engine refuses', () => {
    const { engine } = engineAnswering({
      status: 'refused',
      refusal: { code: 'choice_broken' },
      fixes: [],
      faces: [],
      vertices: [],
    } as unknown as FoldEngineOutcome<FoldCompoundAnalysis>);
    expect(askOpeningTip(engine, 7, REVERSE)).toBeNull();
  });

  it('asks nothing of an op that stores no opening', () => {
    const { engine, asks } = engineAnswering(ok({ family: 'reverse', analysis: TIP }));
    const tuck = { kind: 'tuck' } as unknown as FoldOp;
    const valley: FoldOp = {
      kind: 'valley',
      line: { via: 'crease', at: [0.5, 0.5] },
      seed: { scope: 'all' },
    };
    expect(askOpeningTip(engine, 7, tuck)).toBeNull();
    expect(askOpeningTip(engine, 7, valley)).toBeNull();
    expect(asks).toEqual([]);
  });
});
