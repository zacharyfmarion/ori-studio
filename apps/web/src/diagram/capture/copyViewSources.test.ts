import { describe, expect, it, vi } from 'vitest';
import {
  createDiagram,
  createTurn,
  type DiagramDocument,
  type DiagramEntry,
  type DiagramStep,
} from '../document/diagramDocument';
import { cpStep, fixedPicture, scenePicture } from '../document/diagramSteps.fixtures';
import { copyViewSourcesOf } from './copyViewSources';

/** How each step shows its paper, by id: the core's reading of a step's render, stood in for here. */
const modes = vi.hoisted(() => new Map<string, string>());
vi.mock('./stepViewCarry', () => ({
  stepViewModeOf: (step: { id: string }) => modes.get(step.id) ?? 'not-folded',
}));

type Shown = 'folded-3d' | 'folded-flat' | 'crease-pattern' | 'simulated';

/** A step shown `shown`; a flat one keeps its faces on the paper unless `faces` is false. */
function step(id: string, shown: Shown, faces = true): DiagramStep {
  modes.set(id, shown);
  const picture = scenePicture(`scene-${id}`);
  return cpStep(id, undefined, faces ? { ...picture, paperFaces: '[]' } : picture);
}

function diagram(...steps: DiagramEntry[]): DiagramDocument {
  return { ...createDiagram({ newId: (kind) => `${kind}-1` }), steps };
}

const turnOver = () => createTurn({ kind: 'turn-over', axis: 'vertical' }, () => 'turn-1');
const newerTurn = () => ({ ...turnOver(), id: 'turn-2', unknown: { kind: 'spin' } });

describe('the steps Copy view from offers', () => {
  it('lists every other step shown the way the open one is, in diagram order', () => {
    const document = diagram(
      step('a', 'folded-flat'),
      step('b', 'folded-3d'),
      step('c', 'folded-flat', false),
      step('d', 'crease-pattern'),
      step('e', 'simulated'),
      step('f', 'folded-flat'),
      step('g', 'folded-flat')
    );
    expect(copyViewSourcesOf(document, 'f', 'folded-flat')).toEqual({
      previous: { id: 'e', number: 5, gives: { kind: 'no-view' } },
      listed: [
        { id: 'a', number: 1, gives: { kind: 'view' } },
        { id: 'g', number: 7, gives: { kind: 'view' } },
      ],
    });
  });

  it('finds the step before over the cards between them, and lists it when it gives its view', () => {
    const document = diagram(step('a', 'folded-3d'), turnOver(), step('b', 'folded-3d'));
    expect(copyViewSourcesOf(document, 'b', 'folded-3d')).toEqual({
      previous: { id: 'a', number: 1, gives: { kind: 'view' } },
      listed: [{ id: 'a', number: 1, gives: { kind: 'view' } }],
    });
  });

  it('says how the step before shows its paper when it shows it another way', () => {
    const document = diagram(step('a', 'crease-pattern'), step('b', 'folded-3d'));
    expect(copyViewSourcesOf(document, 'b', 'folded-3d').previous).toEqual({
      id: 'a',
      number: 1,
      gives: { kind: 'shown-as', mode: 'crease-pattern' },
    });
  });

  it('lists no step past a newer build’s card, which it cannot turn by, and says so for the step before', () => {
    const document = diagram(
      step('a', 'folded-flat'),
      newerTurn(),
      step('b', 'folded-flat'),
      turnOver(),
      step('c', 'folded-flat')
    );
    expect(copyViewSourcesOf(document, 'b', 'folded-flat')).toEqual({
      previous: { id: 'a', number: 1, gives: { kind: 'past-newer-card' } },
      listed: [{ id: 'c', number: 3, gives: { kind: 'view' } }],
    });
    expect(copyViewSourcesOf(document, 'c', 'folded-flat').listed.map(({ id }) => id)).toEqual([
      'b',
    ]);
  });

  it('asks a flat step for its faces on the paper, and a 3D step or a crease pattern for none', () => {
    const flat = diagram(step('a', 'folded-flat', false), step('b', 'folded-flat'));
    expect(copyViewSourcesOf(flat, 'b', 'folded-flat')).toEqual({
      previous: { id: 'a', number: 1, gives: { kind: 'no-faces' } },
      listed: [],
    });
    const spatial = diagram(step('a', 'folded-3d', false), step('b', 'folded-3d'));
    expect(copyViewSourcesOf(spatial, 'b', 'folded-3d').listed).toHaveLength(1);
    const pattern = diagram(step('a', 'crease-pattern', false), step('b', 'crease-pattern'));
    expect(copyViewSourcesOf(pattern, 'b', 'crease-pattern').listed).toHaveLength(1);
  });

  it('has no view from a 3D step that owns its pattern, which nothing folds for one, and has its flat view', () => {
    const own = (id: string, shown: Shown): DiagramStep => {
      const shownStep = step(id, shown);
      return { ...shownStep, source: { ...shownStep.source, pattern: 'pattern-1' } as never };
    };
    const spatial = diagram(step('a', 'folded-3d'), own('b', 'folded-3d'), step('c', 'folded-3d'));
    expect(copyViewSourcesOf(spatial, 'c', 'folded-3d')).toEqual({
      previous: { id: 'b', number: 2, gives: { kind: 'no-view' } },
      listed: [{ id: 'a', number: 1, gives: { kind: 'view' } }],
    });
    const flat = diagram(own('b', 'folded-flat'), step('c', 'folded-flat'));
    expect(copyViewSourcesOf(flat, 'c', 'folded-flat').listed).toHaveLength(1);
  });

  it('has no view from a flat fold kept as a picture alone, which no Refresh gives faces', () => {
    const image = { kind: 'asset', assetId: 'a', paperScale: 100, key: 'k' } as const;
    for (const picture of [fixedPicture(), image]) {
      modes.set('a', 'folded-flat');
      const flat = diagram(cpStep('a', undefined, picture), step('b', 'folded-flat'));
      expect(copyViewSourcesOf(flat, 'b', 'folded-flat')).toEqual({
        previous: { id: 'a', number: 1, gives: { kind: 'picture-only' } },
        listed: [],
      });
    }
  });

  it('has no step before the first, and nothing for a step not in the diagram', () => {
    const document = diagram(step('a', 'folded-flat'), step('b', 'folded-flat'));
    expect(copyViewSourcesOf(document, 'a', 'folded-flat')).toEqual({
      previous: null,
      listed: [{ id: 'b', number: 2, gives: { kind: 'view' } }],
    });
    expect(copyViewSourcesOf(document, 'gone', 'folded-flat')).toEqual({
      previous: null,
      listed: [],
    });
  });
});
