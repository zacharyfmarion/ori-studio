/**
 * Tests for what is pure in the motion corpus check (`fold-motion-corpus.mjs`):
 * its summary, and what changed since another run, in counts that name no file.
 * The run itself needs the Fold wasm and a corpus, and is run by hand.
 *
 * Run with `npm run test:scripts`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changedRows, changeLines, summaryLines } from './fold-motion-corpus.mjs';

const at = (step, more) => ({ file: 'secret.osf', sequence: 's', step, ms: 2, ...more });
const ROWS = [
  at('a', { op: 'valley', cut: null, panels: 2, ms: 1 }),
  at('b', { op: 'valley', cut: 'crossing', panels: 4 }),
  at('c', { op: 'petal', cut: null, panels: 6, ms: 9 }),
  at('d', { op: 'turn', cut: null, panels: 0 }),
  at('e', { op: 'petal', error: 'unreachable' }),
];

test('the summary counts what moves by kind of step, and names no file', () => {
  const lines = summaryLines(ROWS);
  assert.deepEqual(lines, [
    '4 steps, 1 errors',
    // A turn over moves no paper, so it is not one of the three.
    '2 of 3 that fold paper move (66.7%)',
    '  petal            moves 1',
    '  turn             moves 1',
    '  valley           crossing 1, moves 1',
    'ms a step: p50 2.0, p90 9.0, p99 9.0, max 9.0',
    'ms a sequence: p50 14.0, p90 14.0, p99 14.0, max 14.0',
  ]);
  assert.ok(!lines.join('\n').includes('secret'));
});

test('a run with nothing in it still has a summary', () => {
  assert.equal(summaryLines([])[1], '0 of 0 that fold paper move (0%)');
});

test('what changed is counted by kind of step, among the steps both runs asked about', () => {
  const after = [
    at('a', { op: 'valley', cut: 'no_path', panels: 2 }),
    // Slower is no change.
    at('b', { op: 'valley', cut: 'crossing', panels: 4, ms: 99 }),
    at('e', { op: 'petal', cut: null, panels: 6 }),
    at('new', { op: 'valley', cut: null, panels: 2 }),
  ];
  const changes = changedRows(ROWS, after);
  assert.deepEqual(
    changes.map(({ step, before }) => [step, before]),
    [
      ['a', 'moves'],
      ['e', 'error'],
    ]
  );
  assert.deepEqual(changeLines(changes), [
    '2 steps changed',
    '  petal            error -> moves 1',
    '  valley           moves -> no_path 1',
  ]);
});
