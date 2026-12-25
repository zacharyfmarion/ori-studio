import { describe, expect, it } from 'vitest';
import { createDiagram, type DiagramDocument } from './diagramDocument';
import { readDiagram, writeDiagram } from './diagramFile';

const written = (foldLines: unknown) => ({
  ...writeDiagram(createDiagram({ title: 'Lines' })),
  foldLines,
});
const read = (foldLines: unknown): DiagramDocument => readDiagram(written(foldLines))!.document;
const back = (foldLines: unknown) => writeDiagram(read(foldLines)).foldLines;

describe('fold lines in a diagram file', () => {
  it('come back as they were written, and are not written when none was asked', () => {
    const steps = {
      a: { on: true, removed: [[-0.5, 0, 0.5, 0]] },
      b: { on: false },
      // Waiting: for its author's word, or for the diagram's switch, with what was taken away.
      c: {},
      d: { removed: [[-0.5, 0, 0.5, 0]] },
    };
    for (const foldLines of [{ steps }, { on: true, steps }, { on: false, steps: {} }]) {
      expect(read(foldLines).foldLines).toEqual(foldLines);
      expect(back(foldLines)).toEqual(foldLines);
    }
    expect(writeDiagram(createDiagram({ title: 'None' }))).not.toHaveProperty('foldLines');
    expect(read(undefined)).not.toHaveProperty('foldLines');
    expect(read({ steps: {} })).not.toHaveProperty('foldLines');
  });

  it('drop what does not read, alone', () => {
    expect(
      read({
        on: 'no',
        steps: {
          a: {
            on: true,
            removed: [
              [0, 0, 1],
              [0, 0, 1, 'x'],
              [0, 0, 0.5, 0.25],
            ],
          },
          b: { on: 'yes' },
          c: null,
          d: { on: true, removed: 'all' },
        },
      }).foldLines
    ).toEqual({ steps: { a: { on: true, removed: [[0, 0, 0.5, 0.25]] }, d: { on: true } } });
    expect(read([1, 2])).not.toHaveProperty('foldLines');
  });

  it('keep the fields a newer build wrote, a step’s for as long as it has a switch', () => {
    const newer = {
      arrows: { on: true },
      steps: { a: { on: true, arrows: 'fold' }, b: { on: true } },
    };
    const document = read(newer);
    expect(document.foldLines).toEqual({ steps: { a: { on: true }, b: { on: true } } });
    expect(writeDiagram(document).foldLines).toEqual(newer);
    expect(
      writeDiagram({ ...document, foldLines: { steps: { a: { on: false } } } }).foldLines
    ).toEqual({ arrows: { on: true }, steps: { a: { on: false, arrows: 'fold' } } });
    const { foldLines: _none, ...without } = document;
    expect(writeDiagram(without).foldLines).toEqual({ arrows: { on: true }, steps: {} });
  });
});
