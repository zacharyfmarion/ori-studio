/**
 * Tests for what is pure in the recogniser's corpus check
 * (`recognise-corpus.mjs`): its summary, and what changed since another run, in
 * counts that name no file. The run itself needs the wasm bridges and a corpus,
 * and is run by hand.
 *
 * Run with `npm run test:scripts`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changedRows, changeLines, summaryLines } from './recognise-corpus.mjs';

const at = (step, more) => ({ file: 'secret.osf', diagram: 'd', step, ...more });
const ms = (recognise, move) => ({ recognise, move });
const told = (step, done, folds, more) =>
  at(step, { done, folds, cut: null, turns: 0, turned: null, ms: ms(5, 2), ...more });
const ROWS = [
  at('a', { done: 'anew', reason: 'first', ms: ms(1, 0) }),
  told('b', 'folded', ['valley', 'petal', 'valley']),
  told('c', 'folded', ['inside-reverse'], { cut: 'no_path', ms: ms(30, 9) }),
  told('d', 'creased', ['precrease'], { turned: 'over' }),
  told('e', 'nothing', [], { turns: 1, turned: -45 }),
  told('f', 'unknown', [], { cut: 'order' }),
  at('g', { done: 'unread', reason: 'link stale' }),
  at('h', { done: 'unread', reason: 'no paper', ms: ms(0, 0) }),
  at('i', { done: 'anew', reason: 'after one without paper', ms: ms(5, 1) }),
  at('j', { error: 'unreachable' }),
  at('k', { done: 'alone', reason: 'another design' }),
];

test('the summary counts what was done, by which folds and what moves, and names no file', () => {
  const lines = summaryLines(ROWS);
  assert.deepEqual(lines, [
    '10 steps, 1 errors',
    '2 unread: link stale 1, no paper 1',
    '2 start anew: after one without paper 1, first 1',
    '1 alone: another design 1',
    '5 told from the step before',
    '  creased          1: precrease 1',
    '  folded           2: inside-reverse 1, petal 1, valley 2',
    '  nothing          1',
    '  unknown          1',
    // Nothing was done to the paper of one of the five.
    '2 of 4 that fold paper move (50.0%)',
    '  creased          moves 1',
    '  folded           moves 1, no_path 1',
    '  unknown          order 1',
    '2 come to be turned on their own: over 1, turned after a turn 1',
    'ms to recognise a step: p50 5.0, p90 30.0, p99 30.0, max 30.0',
    'ms to move its paper: p50 2.0, p90 9.0, p99 9.0, max 9.0',
    'ms a diagram: p50 74.0, p90 74.0, p99 74.0, max 74.0',
  ]);
  assert.ok(!lines.join('\n').includes('secret'));
});

test('a run with nothing in it still has a summary', () => {
  assert.deepEqual(summaryLines([]).slice(0, 7), [
    '0 steps, 0 errors',
    '0 unread',
    '0 start anew',
    '0 alone',
    '0 told from the step before',
    '0 of 0 that fold paper move (0%)',
    '0 come to be turned on their own',
  ]);
});

test('what changed is counted by what was done, among the steps both runs asked about', () => {
  const after = [
    at('a', { done: 'unread', reason: 'no paper', ms: ms(1, 0) }),
    told('b', 'folded', ['petal', 'valley', 'valley']),
    told('c', 'folded', ['inside-reverse']),
    // Slower is no change.
    told('d', 'creased', ['precrease'], { turned: 'over', ms: ms(99, 99) }),
    told('e', 'nothing', [], { turns: 1 }),
    told('f', 'folded', ['tuck'], { cut: 'order' }),
    at('i', { done: 'alone', reason: 'another design' }),
    told('j', 'folded', ['squash']),
    told('new', 'folded', ['valley']),
  ];
  const changes = changedRows(ROWS, after);
  assert.deepEqual(
    changes.map(({ step, before }) => [step, before.done]),
    [
      ['a', 'anew'],
      ['b', 'folded'],
      ['c', 'folded'],
      ['e', 'nothing'],
      ['f', 'unknown'],
      ['i', 'anew'],
      ['j', 'error'],
    ]
  );
  assert.deepEqual(changeLines(changes), [
    '7 steps changed',
    '  anew             now alone 1, now unread 1',
    '  error            now folded 1',
    '  folded           no_path -> moves 1, other folds 1',
    '  nothing          turned otherwise 1',
    '  unknown          now folded 1',
  ]);
});

test('the rows of a run read back are no change', () => {
  const readBack = JSON.parse(JSON.stringify(ROWS));
  assert.deepEqual(changedRows(readBack, ROWS), []);
});
