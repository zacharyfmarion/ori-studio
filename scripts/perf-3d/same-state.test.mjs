// Lane 7's precheck (`same-state.mjs`): two sides' replays of a model compare
// only when they land on the same states. Synthetic engine.json records stand
// in for engine.mjs's, so each difference is known by construction
// (`npm run test:scripts`).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stateDifferences } from './same-state.mjs';

/** One side: a sequence of a flat step and a 3D step, and the 3D step's saved scene. */
function side({ status = 'ok', creaseMarks = 414, auxPieces = 1379, scene = '{"a":1}' } = {}) {
  return {
    engine: {
      sequences: [
        {
          index: 0,
          rows: [
            { index: 0, status, placed: false, counts: { faces: 12 } },
            {
              index: 1,
              status,
              placed: true,
              counts: {
                faces: 956,
                planes: 2,
                cells: 1235,
                creaseMarks,
                auxPieces,
                auxMarks: 0,
              },
            },
          ],
        },
      ],
    },
    scenes: { 'seq0-step1.scene.json': scene },
  };
}

test('the same replay on both sides has no difference', () => {
  assert.deepEqual(stateDifferences(side(), side()), []);
  // Bytes or text alike.
  assert.deepEqual(
    stateDifferences(side(), {
      ...side(),
      scenes: { 'seq0-step1.scene.json': Buffer.from('{"a":1}') },
    }),
    []
  );
});

test("a later main's replay is told apart: statuses, counts and the scene's bytes", () => {
  const differences = stateDifferences(
    side(),
    side({ status: 'changed', creaseMarks: 400, auxPieces: 1383, scene: '{"a":2}' })
  );
  assert.deepEqual(differences, [
    'sequence 0 step 0: ok on the base, changed after',
    'sequence 0 step 1: ok on the base, changed after',
    'sequence 0 step 1: creaseMarks 414 on the base, 400 after',
    'sequence 0 step 1: auxPieces 1379 on the base, 1383 after',
    'seq0-step1.scene.json: the scenes differ from byte 5 (7 bytes on the base, 7 after)',
  ]);
});

test('what only one side has is a difference too', () => {
  const after = side();
  after.engine.sequences[0].rows.pop();
  after.engine.sequences.push({ index: 1, status: 'unreadable' });
  after.scenes = { 'seq0-step2.scene.json': '{}' };
  assert.deepEqual(stateDifferences(side(), after), [
    'sequence 0 step 1: on the base side only',
    'sequence 1: replayed on the after side only',
    'seq0-step1.scene.json: saved on the base side only',
    'seq0-step2.scene.json: saved on the after side only',
  ]);
  // A scene one byte longer differs where the shorter one ends.
  assert.deepEqual(stateDifferences(side(), side({ scene: '{"a":1} ' })), [
    'seq0-step1.scene.json: the scenes differ from byte 7 (7 bytes on the base, 8 after)',
  ]);
});
