import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The events for several selected steps at once
 * (`implementation-plans/diagram-batch-step-actions.md`) say what was done,
 * where, and how many steps it took, bucketed: never which steps, nor the
 * count itself. And a step's instruction written says where, never the words.
 */

const runtime = vi.hoisted(() => ({ track: vi.fn() }));

vi.mock('../runtime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../runtime')>();
  return { ...actual, track: runtime.track };
});

const {
  trackDiagramInstructionEdited,
  trackDiagramStepLinkChanged,
  trackDiagramStepsActedOn,
  trackDiagramStepsReordered,
} = await import('../trackDiagram');

beforeEach(() => {
  runtime.track.mockClear();
});

describe('trackDiagramStepsActedOn', () => {
  it('sends the verb, where it was pressed and how many steps it took, bucketed', () => {
    trackDiagramStepsActedOn('duplicate', 2, 'pane');
    expect(runtime.track).toHaveBeenCalledWith('diagram steps acted on', {
      action: 'duplicate',
      count_bucket: '<=2',
      via: 'pane',
    });
    trackDiagramStepsActedOn('reset_layout', 7, 'menu');
    expect(runtime.track).toHaveBeenLastCalledWith('diagram steps acted on', {
      action: 'reset_layout',
      count_bucket: '<=10',
      via: 'menu',
    });
    trackDiagramStepsActedOn('delete', 120, 'keys');
    expect(runtime.track).toHaveBeenLastCalledWith('diagram steps acted on', {
      action: 'delete',
      count_bucket: '>50',
      via: 'keys',
    });
  });
});

describe('trackDiagramStepsReordered', () => {
  it('sends how the steps moved, how many, bucketed, and whether a split selection was gathered', () => {
    trackDiagramStepsReordered('drag', 1, false);
    expect(runtime.track).toHaveBeenCalledWith('diagram steps reordered', {
      method: 'drag',
      count_bucket: '<=1',
      gathered: false,
    });
    trackDiagramStepsReordered('position', 4, true);
    expect(runtime.track).toHaveBeenLastCalledWith('diagram steps reordered', {
      method: 'position',
      count_bucket: '<=5',
      gathered: true,
    });
  });
});

describe('trackDiagramInstructionEdited', () => {
  it('sends where the instruction was written, and nothing of it', () => {
    trackDiagramInstructionEdited('card');
    expect(runtime.track).toHaveBeenCalledExactlyOnceWith('diagram instruction edited', {
      via: 'card',
    });
  });
});

describe('trackDiagramStepLinkChanged', () => {
  it('sends how a number was linked or let go, and where, and nothing of it', () => {
    trackDiagramStepLinkChanged('typed', 'callout');
    expect(runtime.track).toHaveBeenCalledExactlyOnceWith('diagram step link changed', {
      action: 'typed',
      place: 'callout',
    });
  });
});
