/** The drawings of a sequence read into a video's studio, over the session and a fake engine. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { DEFAULT_PAPER_STYLE } from '../../lib/paper/paperStyle';
import { initialFoldReaderState, withFoldCursor } from '../document/foldReaderState';
import { sequenceOf, step, valleyAt } from '../document/foldSequence.fixtures';
import { createFoldSession, type FoldSession } from '../session/foldSession';
import {
  fakeFoldEngine,
  inProcessFoldRuntime,
  memoryFoldDocument,
  type FakeFoldEngineOptions,
} from '../session/foldSession.fixtures';
import type { FoldVideoDrawing, FoldVideoStudio } from './foldVideo';
import { foldVideoDrawingsReader, type FoldVideoDrawingOf } from './foldVideoDrawingsSource';
import { marksOf } from './foldVideoPaper.fixtures';
import { FoldVideoReadError } from './foldVideoSource';

const DOCUMENT = sequenceOf([
  step('a', null, valleyAt(0.5)),
  step('b', 'a', { kind: 'turn', axis: 'vertical' }),
  step('c', 'b', valleyAt(0.25)),
]);

let session: FoldSession;
afterEach(() => session.dispose());

function readerOf(drawingOf: FoldVideoDrawingOf, engine?: FakeFoldEngineOptions) {
  session = createFoldSession({
    document: memoryFoldDocument({
      held: { document: DOCUMENT, readOnlyRaw: null },
      reader: withFoldCursor(initialFoldReaderState(DOCUMENT.id), DOCUMENT, 'c'),
    }),
    runtime: inProcessFoldRuntime(() => fakeFoldEngine(engine)),
  });
  const told: string[] = [];
  const taken: FoldVideoDrawing[] = [];
  const controller = new AbortController();
  const read = foldVideoDrawingsReader({ session, t: i18n.t.bind(i18n), drawingOf });
  const studio = {
    spans: async () => [3, 1, 2],
    addDrawing: async (at: number, of: FoldVideoDrawing) => {
      told.push(`studio takes ${at}`);
      taken[at] = of;
    },
  } as Partial<FoldVideoStudio> as FoldVideoStudio;
  return {
    told,
    taken,
    stop: () => controller.abort(),
    read: (all = true) =>
      read({
        studio,
        signal: controller.signal,
        style: DEFAULT_PAPER_STYLE,
        all,
        onStep: (at, marked) => told.push(marked ? `${at} has marks` : `${at} has none`),
      }),
  };
}

describe('the drawings read for a video', () => {
  it('are given to the studio step by step, and told of once it has them', async () => {
    const drawn = marksOf();
    const drawingOf = vi.fn<FoldVideoDrawingOf>(async (_session, { step }) =>
      step === 'b' ? null : drawn
    );
    const { told, taken, read } = readerOf(drawingOf);
    await read();
    expect(drawingOf.mock.calls.map(([, asked]) => asked)).toEqual(
      [
        ['a', 3],
        ['b', 1],
        ['c', 2],
      ].map(([step, span]) => ({
        sequence: DOCUMENT.id,
        step,
        span,
        style: DEFAULT_PAPER_STYLE,
      }))
    );
    expect(told).toEqual([
      'studio takes 0',
      '0 has marks',
      '1 has none',
      'studio takes 2',
      '2 has marks',
    ]);
    expect(taken[2]).toBe(drawn);
  });

  it('are none where the video does not show them: every step has its paper', async () => {
    const drawingOf = vi.fn<FoldVideoDrawingOf>();
    const { told, read } = readerOf(drawingOf);
    await read(false);
    expect(drawingOf).not.toHaveBeenCalled();
    expect(told).toEqual([]);
  });

  it('stop where they are told to, without a word', async () => {
    const { told, stop, read } = readerOf(async (_session, { step }) => {
      if (step === 'b') stop();
      return null;
    });
    await read();
    expect(told).toEqual(['0 has none']);
    // And before they start.
    await read();
    expect(told).toHaveLength(1);
  });

  it('say why they could not be read', async () => {
    const broken = readerOf(async () => {
      throw new Error('no marks');
    });
    await expect(broken.read()).rejects.toThrow('no marks');
  });

  it('are not read where a step of the sequence does not fold', async () => {
    const { read, told } = readerOf(async () => null, {
      refuse: (_op, parent) => (parent.length === 2 ? 'near_miss' : null),
    });
    await expect(read()).rejects.toBeInstanceOf(FoldVideoReadError);
    expect(told).toEqual([]);
  });
});
