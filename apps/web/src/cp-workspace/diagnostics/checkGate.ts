/**
 * What a foldability check does to a button: its findings block it, warn beside
 * it, or leave it alone. Whoever shows the button decides which, for each kind
 * of finding.
 *
 * It takes the background check only. What a check run by hand found is on the
 * canvas too (`visibleEntries.ts`), and never blocks.
 */
import type {
  OristudioCpCommandResult,
  OristudioCpDiagnosticEntry,
} from '../../engine/oristudioCpTypes';
import {
  cpDiagnosticCheckClasses,
  NO_CP_CHECK_SUPPRESSION,
  partitionCpDiagnosticsBySuppression,
  type CpCheckClass,
  type CpCheckSuppressionRule,
} from './checkSuppression';
import { cpDiagnosticClass } from './severity';

/** A kind of finding: a theorem that fails, or why a vertex has no verdict. */
export type CpGateKey =
  CpCheckClass | 'numberOfFolds' | 'interiorBorder' | 'undecided' | 'unexamined';

export type CpGateAction = 'block' | 'warn' | 'ignore';

/** What each kind of finding does, and a check that could not run. */
export type CpGatePolicy = Readonly<Record<CpGateKey | 'checkFailed', CpGateAction>>;

/** For a pattern that has to fold flat. What the check cannot decide is let through. */
export const FOLDS_FLAT_POLICY: CpGatePolicy = {
  numberOfFolds: 'block',
  maekawa: 'block',
  kawasaki: 'block',
  bigLittleBig: 'block',
  vertexClosure: 'block',
  interiorBorder: 'warn',
  checkFailed: 'warn',
  undecided: 'ignore',
  unexamined: 'ignore',
};

/** The background check's last answer about a pattern. */
export interface CpCheckAnswer {
  /** The revision of the pattern it is about. */
  readonly revision: number;
  /** Null when the check could not run. */
  readonly result: OristudioCpCommandResult | null;
}

/** `checking` while there is no answer for the pattern as it is now. */
export type CpGateState = 'ok' | 'warn' | 'blocked' | 'checking';

/**
 * The kinds a finding counts as. More than one when the kernel put two faults of
 * a vertex into one entry; none for a rule this build has no kind for.
 */
export function cpGateKeys(entry: OristudioCpDiagnosticEntry): readonly CpGateKey[] {
  const classes = cpDiagnosticCheckClasses(entry);
  if (classes.length > 0) return classes;
  if (entry.rule === 'NumberOfFolds') return ['numberOfFolds'];
  if (entry.rule === 'InteriorBorder') return ['interiorBorder'];
  const kind = cpDiagnosticClass(entry);
  return kind === 'undecided' || kind === 'unexamined' ? [kind] : [];
}

/** How far apart two findings at one place can be, in the pattern's own units: rounding, no more. */
const SAME_PLACE = 1e-6;

/** Whether two findings are of the same fault. Its colour tells of a second one (`cpGateKeys`). */
function sameFinding(one: OristudioCpDiagnosticEntry, other: OristudioCpDiagnosticEntry): boolean {
  if (one.rule !== other.rule || one.violation_color !== other.violation_color) return false;
  if (!one.point || !other.point) return false;
  return Math.hypot(one.point.x - other.point.x, one.point.y - other.point.y) < SAME_PLACE;
}

/** `check` without the findings in `known`, which an earlier pattern had already. */
export function withoutKnownFindings(
  check: CpCheckAnswer,
  known: readonly OristudioCpDiagnosticEntry[]
): CpCheckAnswer {
  if (!check.result || known.length === 0) return check;
  const diagnostic_entries = check.result.diagnostic_entries?.filter(
    (entry) => !known.some((other) => sameFinding(entry, other))
  );
  return { ...check, result: { ...check.result, diagnostic_entries } };
}

const STATES: Readonly<Record<CpGateAction, CpGateState>> = {
  block: 'blocked',
  warn: 'warn',
  ignore: 'ok',
};

function strictest(actions: readonly CpGateAction[]): CpGateAction {
  if (actions.includes('block')) return 'block';
  return actions.includes('warn') ? 'warn' : 'ignore';
}

function entryAction(entry: OristudioCpDiagnosticEntry, policy: CpGatePolicy): CpGateAction {
  const keys = cpGateKeys(entry);
  if (keys.length > 0) return strictest(keys.map((key) => policy[key]));
  // An error of a kind nobody has decided on still blocks.
  return cpDiagnosticClass(entry) === 'error' ? 'block' : 'warn';
}

/** Where the button stands for the pattern at `revision`. Findings `suppression` hides do not count. */
export function evaluateCpCheckGate(
  check: CpCheckAnswer | null,
  revision: number,
  policy: CpGatePolicy,
  suppression: readonly CpCheckSuppressionRule[] = NO_CP_CHECK_SUPPRESSION
): CpGateState {
  if (!check || check.revision !== revision) return 'checking';
  if (!check.result) return STATES[policy.checkFailed];
  const { visible } = partitionCpDiagnosticsBySuppression(
    check.result.diagnostic_entries ?? [],
    suppression
  );
  return STATES[strictest(visible.map((entry) => entryAction(entry, policy)))];
}
