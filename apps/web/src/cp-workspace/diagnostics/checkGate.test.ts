import { describe, expect, it } from 'vitest';
import type {
  OristudioCpCommandResult,
  OristudioCpDiagnosticEntry,
} from '../../engine/oristudioCpTypes';
import {
  cpGateKeys,
  evaluateCpCheckGate,
  withoutKnownFindings,
  type CpGateAction,
  type CpGateKey,
  type CpGatePolicy,
} from './checkGate';
import { cpCheckSuppressionRules } from './checkSuppression';
import { FOLDABILITY_RULES, SPATIAL_RULES } from './foldabilityMessages';

/** The rules the spatial check reports without calling them errors. */
const NOT_ERRORS: Readonly<Record<string, string>> = {
  InteriorBorder: 'warning',
  Undecided: 'info',
  UndecidedChoice: 'info',
  UnsplitJunction: 'info',
  NotEnoughCreases: 'info',
  TooManyUnknowns: 'info',
  NoUniqueAnswer: 'info',
};

function finding(
  rule: string,
  { color = 'Unknown', severity = NOT_ERRORS[rule] ?? 'error', x = 0 } = {}
): OristudioCpDiagnosticEntry {
  return {
    id: `${rule}-${color}`,
    kind: 'VertexFlatFoldability',
    severity,
    message: rule,
    point: { x, y: 0 },
    rule,
    violation_color: color,
  };
}

function checked(...entries: OristudioCpDiagnosticEntry[]): OristudioCpCommandResult {
  return {
    operation: 'CheckCamv',
    status: 'OracleTested',
    diagnostics: [],
    diagnostic_entries: entries,
  };
}

/** Every kind does `action`, but for those in `except`. */
function policy(
  action: CpGateAction,
  except: Partial<Record<CpGateKey | 'checkFailed', CpGateAction>> = {}
): CpGatePolicy {
  return {
    numberOfFolds: action,
    maekawa: action,
    kawasaki: action,
    bigLittleBig: action,
    vertexClosure: action,
    interiorBorder: action,
    undecided: action,
    unexamined: action,
    checkFailed: action,
    ...except,
  };
}

const gate = (
  entries: OristudioCpDiagnosticEntry[],
  rules: CpGatePolicy,
  suppression?: Parameters<typeof evaluateCpCheckGate>[3]
) => evaluateCpCheckGate({ revision: 4, result: checked(...entries) }, 4, rules, suppression);

describe('cpGateKeys', () => {
  it.each<[string, string, CpGateKey[]]>([
    ['NumberOfFolds', 'Unknown', ['numberOfFolds']],
    ['Maekawa', 'Unknown', ['maekawa']],
    ['Angles', 'Unknown', ['kawasaki']],
    ['Angles', 'NotEnoughMountain', ['kawasaki', 'maekawa']],
    ['BigLittleBig', 'Unknown', ['bigLittleBig']],
    ['BigLittleBig', 'Equal', ['bigLittleBig', 'maekawa']],
    ['Closure', 'Unknown', ['vertexClosure']],
    ['ClosureUnreachable', 'Unknown', ['vertexClosure']],
    ['Rigid', 'Unknown', ['vertexClosure']],
    ['SelfIntersection', 'Unknown', ['vertexClosure']],
    ['InteriorBorder', 'Unknown', ['interiorBorder']],
    ['Undecided', 'Unknown', ['undecided']],
    ['UndecidedChoice', 'Unknown', ['undecided']],
    ['UnsplitJunction', 'Unknown', ['unexamined']],
    ['NotEnoughCreases', 'Unknown', ['unexamined']],
    ['TooManyUnknowns', 'Unknown', ['unexamined']],
    ['NoUniqueAnswer', 'Unknown', ['unexamined']],
  ])('%s in the colour %s', (rule, color, keys) => {
    expect(cpGateKeys(finding(rule, { color }))).toEqual(keys);
  });

  // A rule the kernel gains or renames has to be given a kind, not guessed at.
  it.each([...FOLDABILITY_RULES, ...SPATIAL_RULES].filter((rule) => rule !== 'None'))(
    'has a kind for %s',
    (rule) => {
      expect(cpGateKeys(finding(rule))).not.toEqual([]);
    }
  );
});

describe('evaluateCpCheckGate', () => {
  it('is checking until there is an answer for the pattern as it is now', () => {
    const clean = checked();
    expect(evaluateCpCheckGate(null, 4, policy('block'))).toBe('checking');
    expect(evaluateCpCheckGate({ revision: 3, result: clean }, 4, policy('block'))).toBe(
      'checking'
    );
    expect(evaluateCpCheckGate({ revision: 3, result: null }, 4, policy('block'))).toBe('checking');
    expect(evaluateCpCheckGate({ revision: 4, result: clean }, 4, policy('block'))).toBe('ok');
  });

  it('does what the policy says for each kind', () => {
    const states = { block: 'blocked', warn: 'warn', ignore: 'ok' } as const;
    for (const rule of ['NumberOfFolds', 'Angles', 'Closure', 'InteriorBorder', 'Undecided']) {
      const [key] = cpGateKeys(finding(rule));
      for (const action of ['block', 'warn', 'ignore'] as const) {
        expect(
          gate([finding(rule)], policy('ignore', { [key!]: action })),
          `${rule} ${action}`
        ).toBe(states[action]);
      }
    }
  });

  it('takes the strictest thing an entry counts as', () => {
    const both = finding('Angles', { color: 'NotEnoughMountain' });
    expect(gate([both], policy('ignore', { kawasaki: 'warn', maekawa: 'block' }))).toBe('blocked');
    expect(gate([both], policy('ignore', { kawasaki: 'warn' }))).toBe('warn');
  });

  it('takes the strictest entry, wherever it is in the list', () => {
    const rules = policy('ignore', { interiorBorder: 'warn', kawasaki: 'block' });
    const [border, angles, open] = ['InteriorBorder', 'Angles', 'Undecided'].map((rule) =>
      finding(rule)
    ) as [OristudioCpDiagnosticEntry, OristudioCpDiagnosticEntry, OristudioCpDiagnosticEntry];
    expect(gate([open, angles, border], rules)).toBe('blocked');
    expect(gate([open, border], rules)).toBe('warn');
    expect(gate([open], rules)).toBe('ok');
  });

  it('says what the policy does with a check that could not run', () => {
    const failed = { revision: 4, result: null };
    expect(evaluateCpCheckGate(failed, 4, policy('block', { checkFailed: 'warn' }))).toBe('warn');
    expect(evaluateCpCheckGate(failed, 4, policy('ignore', { checkFailed: 'block' }))).toBe(
      'blocked'
    );
  });

  it('goes by severity for a rule it has no kind for', () => {
    const rules = policy('ignore');
    expect(gate([finding('SomethingNew')], rules)).toBe('blocked');
    expect(gate([finding('SomethingNew', { severity: 'warning' })], rules)).toBe('warn');
    // Neither an error nor a warning: a vertex nothing was said about.
    const quiet = finding('SomethingNew', { severity: 'info' });
    expect(gate([quiet], rules)).toBe('ok');
    expect(gate([quiet], policy('ignore', { unexamined: 'block' }))).toBe('blocked');
  });

  it('leaves out what is suppressed, and only when all of it is', () => {
    const rules = policy('block');
    const noKawasaki = cpCheckSuppressionRules(['kawasaki']);
    expect(gate([finding('Angles')], rules, noKawasaki)).toBe('ok');
    expect(gate([finding('Angles', { color: 'Equal' })], rules, noKawasaki)).toBe('blocked');
  });
});

describe('withoutKnownFindings', () => {
  const left = (
    entries: OristudioCpDiagnosticEntry[],
    ...known: OristudioCpDiagnosticEntry[]
  ): OristudioCpDiagnosticEntry[] | undefined =>
    withoutKnownFindings({ revision: 4, result: checked(...entries) }, known).result!
      .diagnostic_entries;

  it('leaves out the faults an earlier pattern had, and no others', () => {
    const known = finding('Angles');
    const elsewhere = finding('Angles', { x: 1 });
    const other = finding('Maekawa');
    // The same vertex, which has the wrong count of folds now too.
    const worse = finding('Angles', { color: 'NotEnoughMountain' });
    expect(left([known, elsewhere, other, worse], known)).toEqual([elsewhere, other, worse]);
    expect(left([finding('Angles', { x: 1e-9 })], known)).toEqual([]);
  });

  it('keeps a finding with no place of its own', () => {
    const nowhere = { ...finding('Angles'), point: null };
    expect(left([nowhere], nowhere)).toEqual([nowhere]);
  });

  it('leaves alone a check that could not run, and one with nothing to leave out', () => {
    const failed = { revision: 4, result: null };
    expect(withoutKnownFindings(failed, [finding('Angles')])).toBe(failed);
    const clean = { revision: 4, result: checked(finding('Angles')) };
    expect(withoutKnownFindings(clean, [])).toBe(clean);
  });
});
