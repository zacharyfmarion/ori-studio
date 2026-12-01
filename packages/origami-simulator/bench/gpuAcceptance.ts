export interface PositionComparison {
  maxAbs: number;
  meanAbs: number;
}

/** Compare positions without allowing NaN or infinity to disappear into metrics. */
export function compareFinitePositions(
  a: ArrayLike<number>,
  b: ArrayLike<number>
): PositionComparison {
  if (a.length !== b.length) {
    throw new Error('position length mismatch: ' + a.length + ' !== ' + b.length);
  }
  let maxAbs = 0;
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) {
    const av = a[i]!;
    const bv = b[i]!;
    if (!Number.isFinite(av)) throw new Error('left position[' + i + '] is not finite: ' + av);
    if (!Number.isFinite(bv)) throw new Error('right position[' + i + '] is not finite: ' + bv);
    const delta = Math.abs(av - bv);
    if (!Number.isFinite(delta)) throw new Error('position delta[' + i + '] is not finite');
    sum += delta;
    if (!Number.isFinite(sum)) throw new Error('position delta sum is not finite at index ' + i);
    if (delta > maxAbs) maxAbs = delta;
  }
  const meanAbs = a.length === 0 ? 0 : sum / a.length;
  if (!Number.isFinite(meanAbs)) throw new Error('mean position delta is not finite');
  return { maxAbs, meanAbs };
}

/** Locate every non-finite number in structured rows returned by the browser. */
export function findNonFiniteNumbers(value: unknown, path = 'row'): string[] {
  const failures: string[] = [];
  const seen = new WeakSet<object>();
  const visit = (current: unknown, currentPath: string): void => {
    if (typeof current === 'number') {
      if (!Number.isFinite(current)) failures.push(currentPath + '=' + current);
      return;
    }
    if (current === null || current === undefined || typeof current !== 'object') return;
    if (seen.has(current)) return;
    seen.add(current);
    if (Array.isArray(current)) {
      current.forEach((entry, index) => visit(entry, currentPath + '[' + index + ']'));
      return;
    }
    if (ArrayBuffer.isView(current) && !(current instanceof DataView)) {
      Array.from(current as unknown as ArrayLike<unknown>).forEach((entry, index) =>
        visit(entry, currentPath + '[' + index + ']')
      );
      return;
    }
    for (const [key, entry] of Object.entries(current)) {
      visit(entry, currentPath + '.' + key);
    }
  };
  visit(value, path);
  return failures;
}

export interface StabilityAcceptanceRow {
  fixture: string;
  backend: 'webgl2' | 'reference';
  integrator?: 'euler' | 'verlet';
  timeStepScale?: number;
  pinned?: boolean;
  pulled?: boolean;
  firstBadStep: number | null;
  firstBadKind: 'nonfinite' | 'strain' | null;
}

function scenarioKey(row: StabilityAcceptanceRow): string {
  return JSON.stringify([
    row.fixture,
    row.integrator ?? 'euler',
    row.timeStepScale ?? 1,
    row.pinned === true,
    row.pulled === true,
  ]);
}

/** Pair GPU and reference outcomes and reject one-sided or non-finite instability. */
export function findStabilityMismatches(rows: readonly StabilityAcceptanceRow[]): string[] {
  const failures: string[] = [];
  const pairs = new Map<string, Partial<Record<'webgl2' | 'reference', StabilityAcceptanceRow>>>();
  for (const row of rows) {
    const key = scenarioKey(row);
    const pair = pairs.get(key) ?? {};
    if (pair[row.backend]) failures.push(key + ': duplicate ' + row.backend + ' row');
    pair[row.backend] = row;
    pairs.set(key, pair);
    if (row.firstBadKind === 'nonfinite') {
      failures.push(key + ': ' + row.backend + ' became non-finite at step ' + row.firstBadStep);
    }
  }
  for (const [key, pair] of pairs) {
    const gpu = pair.webgl2;
    const reference = pair.reference;
    if (!gpu || !reference) {
      failures.push(key + ': missing ' + (!gpu ? 'webgl2' : 'reference') + ' row');
      continue;
    }
    if (gpu.firstBadKind !== reference.firstBadKind) {
      failures.push(
        key + ': instability kind mismatch: webgl2=' + gpu.firstBadKind + ', reference=' + reference.firstBadKind
      );
    }
    const bothStrain = gpu.firstBadKind === 'strain' && reference.firstBadKind === 'strain';
    if (!bothStrain && gpu.firstBadStep !== reference.firstBadStep) {
      failures.push(
        key + ': first bad step mismatch: webgl2=' + gpu.firstBadStep + ', reference=' + reference.firstBadStep
      );
    }
  }
  return failures;
}
