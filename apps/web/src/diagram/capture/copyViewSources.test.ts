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
vi.mock('./stepViewCarry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./stepViewCarry')>()),
  stepViewModeOf: (step: { id: string }) => modes.get(step.id) ?? 'not-folded',
}));

type Shown = 'folded-3d' | 'folded-flat' | 'crease-pattern' | 'simulated' | 'defox';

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
      step('e', 'defox'),
      step('f', 'folded-flat'),
      step('g', 'folded-flat')
    );
    expect(copyViewSourcesOf(document, new Set(['f']))).toEqual({
      previous: { id: 'e', number: 5, gives: { kind: 'no-view' } },
      listed: [
        { id: 'a', number: 1, gives: { kind: 'view' } },
        { id: 'g', number: 7, gives: { kind: 'view' } },
      ],
    });
  });

  it('finds the step before over the cards between them, and lists it when it gives its view', () => {
    const document = diagram(step('a', 'folded-3d'), turnOver(), step('b', 'folded-3d'));
    expect(copyViewSourcesOf(document, new Set(['b']))).toEqual({
      previous: { id: 'a', number: 1, gives: { kind: 'view' } },
      listed: [{ id: 'a', number: 1, gives: { kind: 'view' } }],
    });
  });

  it('says how the step before shows its paper when it shows it another way', () => {
    const document = diagram(step('a', 'crease-pattern'), step('b', 'folded-3d'));
    expect(copyViewSourcesOf(document, new Set(['b'])).previous).toEqual({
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
    expect(copyViewSourcesOf(document, new Set(['b']))).toEqual({
      previous: { id: 'a', number: 1, gives: { kind: 'past-newer-card' } },
      listed: [{ id: 'c', number: 3, gives: { kind: 'view' } }],
    });
    expect(copyViewSourcesOf(document, new Set(['c'])).listed.map(({ id }) => id)).toEqual(['b']);
  });

  it('lists a simulated step for the simulated ones alone, whatever else is shown in 3D', () => {
    const document = diagram(
      step('a', 'simulated', false),
      step('b', 'folded-3d'),
      step('c', 'simulated')
    );
    expect(copyViewSourcesOf(document, new Set(['c']))).toEqual({
      previous: { id: 'b', number: 2, gives: { kind: 'shown-as', mode: 'folded-3d' } },
      listed: [{ id: 'a', number: 1, gives: { kind: 'view' } }],
    });
    expect(copyViewSourcesOf(document, new Set(['b'])).previous).toEqual({
      id: 'a',
      number: 1,
      gives: { kind: 'shown-as', mode: 'simulated' },
    });
  });

  it('asks a flat step for its faces on the paper, and a 3D step or a crease pattern for none', () => {
    const flat = diagram(step('a', 'folded-flat', false), step('b', 'folded-flat'));
    expect(copyViewSourcesOf(flat, new Set(['b']))).toEqual({
      previous: { id: 'a', number: 1, gives: { kind: 'no-faces' } },
      listed: [],
    });
    const spatial = diagram(step('a', 'folded-3d', false), step('b', 'folded-3d'));
    expect(copyViewSourcesOf(spatial, new Set(['b'])).listed).toHaveLength(1);
    const pattern = diagram(step('a', 'crease-pattern', false), step('b', 'crease-pattern'));
    expect(copyViewSourcesOf(pattern, new Set(['b'])).listed).toHaveLength(1);
  });

  it.each(['folded-flat', 'folded-3d', 'crease-pattern'] as const)(
    'has the view of a step that owns its pattern, shown as %s',
    (shown) => {
      const linked = step('b', shown);
      const own = { ...linked, source: { ...linked.source, pattern: 'pattern-1' } as never };
      const of = (before: DiagramStep) =>
        copyViewSourcesOf(diagram(before, step('c', shown)), new Set(['c']));
      expect(of(own)).toEqual(of(linked));
      expect(of(own).listed).toHaveLength(1);
    }
  );

  it('has no view from a flat fold kept as a picture alone, which no Refresh gives faces', () => {
    const image = { kind: 'asset', assetId: 'a', paperScale: 100, key: 'k' } as const;
    for (const picture of [fixedPicture(), image]) {
      modes.set('a', 'folded-flat');
      const flat = diagram(cpStep('a', undefined, picture), step('b', 'folded-flat'));
      expect(copyViewSourcesOf(flat, new Set(['b']))).toEqual({
        previous: { id: 'a', number: 1, gives: { kind: 'picture-only' } },
        listed: [],
      });
    }
  });

  it('has no step before the first, and nothing for a step not in the diagram', () => {
    const document = diagram(step('a', 'folded-flat'), step('b', 'folded-flat'));
    expect(copyViewSourcesOf(document, new Set(['a']))).toEqual({
      previous: null,
      listed: [{ id: 'b', number: 2, gives: { kind: 'view' } }],
    });
    expect(copyViewSourcesOf(document, new Set(['gone']))).toEqual({
      previous: null,
      listed: [],
    });
  });
});

describe('the steps Copy view from offers for several steps', () => {
  const offered = (document: DiagramDocument, ...ids: string[]) => {
    const { previous, listed } = copyViewSourcesOf(document, new Set(ids));
    return {
      previous: previous && [previous.id, previous.gives],
      listed: listed.map(({ id }) => id),
    };
  };

  it('lists every step shown the way another of them is, the selected ones too', () => {
    const document = diagram(
      step('a', 'crease-pattern'),
      step('b', 'folded-flat'),
      step('c', 'folded-flat'),
      step('d', 'folded-3d'),
      step('e', 'folded-3d'),
      step('f', 'simulated')
    );
    expect(offered(document, 'b', 'c')).toEqual({
      previous: ['a', { kind: 'shown-as', mode: 'crease-pattern' }],
      listed: ['b', 'c'],
    });
    // Two ways among them: either can be given. The one crease pattern is no source for itself.
    expect(offered(document, 'a', 'c', 'e', 'f')).toEqual({
      previous: null,
      listed: ['b', 'd'],
    });
    expect(offered(document, 'b', 'c', 'd', 'e')).toEqual({
      previous: ['a', { kind: 'shown-as', mode: 'crease-pattern' }],
      listed: ['b', 'c', 'd', 'e'],
    });
  });

  it('has as Previous step the one before the first of them, wherever the others are', () => {
    const document = diagram(
      step('a', 'folded-flat'),
      turnOver(),
      step('b', 'folded-flat'),
      step('c', 'folded-flat'),
      step('d', 'folded-flat')
    );
    expect(offered(document, 'd', 'b').previous).toEqual(['a', { kind: 'view' }]);
    // A card among them is no step.
    expect(offered(document, 'turn-1', 'b').previous).toEqual(['a', { kind: 'view' }]);
    expect(offered(document, 'a', 'c').previous).toBeNull();
    expect(offered(document, 'turn-1')).toEqual({ previous: null, listed: [] });
  });

  it('lists a step only where one it is shown like is on its side of a newer build’s card', () => {
    const document = diagram(
      step('a', 'folded-flat'),
      step('b', 'folded-flat'),
      newerTurn(),
      step('c', 'folded-flat'),
      step('d', 'folded-3d'),
      step('e', 'folded-3d')
    );
    expect(offered(document, 'b', 'd', 'e')).toEqual({
      previous: ['a', { kind: 'view' }],
      listed: ['a', 'd', 'e'],
    });
    expect(offered(document, 'c', 'e')).toEqual({
      previous: ['b', { kind: 'past-newer-card' }],
      listed: ['d'],
    });
  });

  it('lists no selected step whose picture keeps no faces, though the others may take a view', () => {
    const document = diagram(
      step('a', 'folded-flat', false),
      step('b', 'folded-flat'),
      step('c', 'folded-flat')
    );
    expect(offered(document, 'a', 'b')).toEqual({ previous: null, listed: ['b', 'c'] });
  });
});
