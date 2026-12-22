import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A Fold vertex fold's step is counted by how it named what it takes, enums
 * only: a petal fold's hinge, a swivel's form — by its edge at a pivot, by its
 * edge on a folded edge, or by its rays — an edge form's target, and on a
 * folded edge its kind, open or inside.
 */

const runtime = vi.hoisted(() => ({ track: vi.fn() }));

vi.mock('../runtime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../runtime')>();
  return { ...actual, track: runtime.track };
});

const { foldStepAngleBucket, trackFoldStepAdded } = await import('../trackFold');

beforeEach(() => {
  runtime.track.mockClear();
});

it('counts a Collapse by its creases set, its new lines, its orders, the toggle, the panes drawn on and what it held', () => {
  // Creases set alone: no new line is a bucket of its own.
  trackFoldStepAdded('collapse', {
    collapse: {
      creases: 3,
      newCreases: 0,
      openCreases: 0,
      orders: 1,
      throughAllLayers: false,
      drawnOn: 'none',
      hold: 'default_root',
    },
  });
  expect(runtime.track).toHaveBeenLastCalledWith('fold step added', {
    op_kind: 'collapse',
    crease_count_bucket: '<=5',
    new_creases: '<=0',
    open_creases: '<=0',
    order_count_bucket: '<=2',
    through_all_layers: false,
    drawn_on: 'none',
    hold: 'default_root',
  });
  // New lines alone, drawn on both panes through all layers: counts and enums, never the lines.
  trackFoldStepAdded('collapse', {
    collapse: {
      creases: 0,
      newCreases: 2,
      openCreases: 0,
      orders: 5,
      throughAllLayers: true,
      drawnOn: 'both',
      hold: 'picked',
    },
  });
  expect(runtime.track).toHaveBeenLastCalledWith('fold step added', {
    op_kind: 'collapse',
    crease_count_bucket: '<=1',
    new_creases: '<=5',
    open_creases: '<=0',
    order_count_bucket: '<=8',
    through_all_layers: true,
    drawn_on: 'both',
    hold: 'picked',
  });
  trackFoldStepAdded('collapse', {
    collapse: {
      creases: 1,
      newCreases: 1,
      openCreases: 0,
      orders: 1,
      throughAllLayers: false,
      drawnOn: 'folded',
      hold: 'default_other',
    },
  });
  expect(runtime.track).toHaveBeenLastCalledWith(
    'fold step added',
    expect.objectContaining({ new_creases: '<=1', drawn_on: 'folded', hold: 'default_other' })
  );
});

it('counts a Collapse’s folds short of flat on the new lines’ ladder, never the angles', () => {
  // One crease opened part way, and a new fold at an angle: a 3D Collapse.
  trackFoldStepAdded('collapse', {
    collapse: {
      creases: 1,
      newCreases: 1,
      openCreases: 2,
      orders: 1,
      throughAllLayers: false,
      drawnOn: 'crease_pattern',
      hold: 'default_root',
    },
  });
  expect(runtime.track).toHaveBeenLastCalledWith(
    'fold step added',
    expect.objectContaining({ op_kind: 'collapse', new_creases: '<=1', open_creases: '<=5' })
  );
  trackFoldStepAdded('collapse', {
    collapse: {
      creases: 1,
      newCreases: 0,
      openCreases: 1,
      orders: 1,
      throughAllLayers: false,
      drawnOn: 'none',
      hold: 'default_root',
    },
  });
  const properties = runtime.track.mock.lastCall?.[1] as Record<string, unknown>;
  expect(properties.open_creases).toBe('<=1');
  expect(Object.values(properties).every((value) => typeof value !== 'number')).toBe(true);
});

it('says what a Collapse held as an enum alone, never the point', () => {
  trackFoldStepAdded('collapse', {
    collapse: {
      creases: 2,
      newCreases: 0,
      openCreases: 0,
      orders: 1,
      throughAllLayers: false,
      drawnOn: 'none',
      hold: 'picked',
    },
  });
  const properties = runtime.track.mock.lastCall?.[1] as Record<string, unknown>;
  expect(Object.values(properties).every((value) => typeof value !== 'object')).toBe(true);
  expect(['picked', 'default_root', 'default_other']).toContain(properties.hold);
});

it('counts Repeat mode and a bucketed range size without source content', () => {
  trackFoldStepAdded('repeat', { repeat: { mode: 'individual', count: 7 } });
  expect(runtime.track).toHaveBeenCalledWith('fold step added', {
    op_kind: 'repeat',
    repeat_mode: 'individual',
    count_bucket: '<=10',
  });
  // Where its axis came from and which side it repeated on: enums only, never the axis.
  trackFoldStepAdded('repeat', {
    repeat: { mode: 'grouped', count: 3, axisSource: 'drawn_cp', side: 'behind' },
  });
  expect(runtime.track).toHaveBeenLastCalledWith('fold step added', {
    op_kind: 'repeat',
    repeat_mode: 'grouped',
    count_bucket: '<=5',
    axis_source: 'drawn_cp',
    side: 'behind',
  });
  // Whether its range ended before the step it was added after: an enum, never the steps.
  trackFoldStepAdded('repeat', {
    repeat: { mode: 'grouped', count: 2, side: 'same', rangeEnd: 'earlier' },
  });
  expect(runtime.track).toHaveBeenLastCalledWith('fold step added', {
    op_kind: 'repeat',
    repeat_mode: 'grouped',
    count_bucket: '<=5',
    side: 'same',
    range_end: 'earlier',
  });
});

it('says whether a Repeat folds flat paper or 3D, beside the side it repeated on, which it leaves as it was', () => {
  for (const paper of ['flat', '3d'] as const) {
    trackFoldStepAdded('repeat', {
      repeat: {
        mode: 'grouped',
        count: 1,
        axisSource: 'listed',
        side: 'same',
        rangeEnd: 'current',
        paper,
      },
    });
    expect(runtime.track).toHaveBeenLastCalledWith('fold step added', {
      op_kind: 'repeat',
      repeat_mode: 'grouped',
      count_bucket: '<=1',
      axis_source: 'listed',
      side: 'same',
      range_end: 'current',
      repeat_paper: paper,
    });
  }
});

it('says which end of a pleat moved, and nothing of the sort for another fold', () => {
  for (const pleatEnd of ['valley', 'mountain'] as const) {
    trackFoldStepAdded('pleat', { layerScope: 'top', via: 'crease', pleatEnd });
    expect(runtime.track).toHaveBeenLastCalledWith('fold step added', {
      op_kind: 'pleat',
      layer_scope: 'top',
      via: 'crease',
      pleat_end: pleatEnd,
    });
  }
  trackFoldStepAdded('crimp', { layerScope: 'all', via: 'free' });
  expect(runtime.track).toHaveBeenLastCalledWith('fold step added', {
    op_kind: 'crimp',
    layer_scope: 'all',
    via: 'free',
  });
});

it('says which layers a precrease creased: those its seed carries, or the ones chosen', () => {
  for (const precreaseLayers of ['carried', 'chosen'] as const) {
    trackFoldStepAdded('precrease', {
      layerScope: 'flaps',
      via: 'free',
      extent: 'whole',
      precreaseLayers,
    });
    expect(runtime.track).toHaveBeenLastCalledWith('fold step added', {
      op_kind: 'precrease',
      layer_scope: 'flaps',
      via: 'free',
      extent: 'whole',
      precrease_layers: precreaseLayers,
    });
  }
});

it('counts tuck targets only in buckets, distinguishing a single target from multiple targets', () => {
  for (const [targetCount, bucket] of [
    [1, '<=1'],
    [2, '<=5'],
    [6, '<=10'],
  ] as const) {
    trackFoldStepAdded('tuck', { layerScope: 'depth', via: 'free', targetCount });
    expect(runtime.track).toHaveBeenLastCalledWith('fold step added', {
      op_kind: 'tuck',
      layer_scope: 'depth',
      via: 'free',
      target_count_bucket: bucket,
    });
  }
});

describe('trackFoldStepAdded for a swivel', () => {
  it('sends its form, an edge form’s target, and on a folded edge its kind', () => {
    trackFoldStepAdded('swivel', {
      vertex: { swivelForm: 'fold', target: 'crease', swivelKind: 'open' },
    });
    expect(runtime.track).toHaveBeenCalledWith('fold step added', {
      op_kind: 'swivel',
      swivel_form: 'fold',
      target: 'crease',
      swivel_kind: 'open',
    });
    trackFoldStepAdded('swivel', {
      vertex: { swivelForm: 'fold', target: 'free', swivelKind: 'inside' },
    });
    expect(runtime.track).toHaveBeenLastCalledWith('fold step added', {
      op_kind: 'swivel',
      swivel_form: 'fold',
      target: 'free',
      swivel_kind: 'inside',
    });
    trackFoldStepAdded('swivel', { vertex: { swivelForm: 'edge', target: 'free' } });
    expect(runtime.track).toHaveBeenLastCalledWith('fold step added', {
      op_kind: 'swivel',
      swivel_form: 'edge',
      target: 'free',
    });
    trackFoldStepAdded('swivel', { vertex: { swivelForm: 'rays' } });
    expect(runtime.track).toHaveBeenLastCalledWith('fold step added', {
      op_kind: 'swivel',
      swivel_form: 'rays',
    });
    // By its valley and mountain: no target, its kind, and its valley's layer.
    trackFoldStepAdded('swivel', {
      vertex: { swivelForm: 'valley_mountain', swivelKind: 'inside', swivelValley: 'front' },
    });
    expect(runtime.track).toHaveBeenLastCalledWith('fold step added', {
      op_kind: 'swivel',
      swivel_form: 'valley_mountain',
      swivel_kind: 'inside',
      swivel_valley: 'front',
    });
    // Made with its other end: the crease the two share.
    trackFoldStepAdded('swivel', {
      vertex: {
        swivelForm: 'valley_mountain',
        swivelKind: 'open',
        swivelShared: 'behind',
        swivelValley: 'behind',
      },
    });
    expect(runtime.track).toHaveBeenLastCalledWith('fold step added', {
      op_kind: 'swivel',
      swivel_form: 'valley_mountain',
      swivel_kind: 'open',
      swivel_shared: 'behind',
      swivel_valley: 'behind',
    });
    // Its valley read two ways: how the layer it folds on was settled.
    trackFoldStepAdded('swivel', {
      vertex: {
        swivelForm: 'valley_mountain',
        swivelKind: 'inside',
        swivelValley: 'behind',
        swivelValleyFrom: 'picks',
      },
    });
    expect(runtime.track).toHaveBeenLastCalledWith('fold step added', {
      op_kind: 'swivel',
      swivel_form: 'valley_mountain',
      swivel_kind: 'inside',
      swivel_valley: 'behind',
      swivel_valley_from: 'picks',
    });
  });
});

describe('a 3D step (fold-3d-folds plan, Downstream)', () => {
  it('says its angle as a bucket, the paper it was picked on, and the control that set the angle once known', () => {
    trackFoldStepAdded('valley', {
      layerScope: 'all',
      via: 'free',
      fold3d: { angle: 'deg90', plane: 'table' },
    });
    expect(runtime.track).toHaveBeenLastCalledWith('fold step added', {
      op_kind: 'valley',
      layer_scope: 'all',
      via: 'free',
      fold_angle: 'deg90',
      fold_plane: 'table',
    });
    trackFoldStepAdded('mountain', {
      layerScope: 'top',
      via: 'crease',
      fold3d: { angle: 'other', plane: 'raised', angleInput: 'typed' },
    });
    expect(runtime.track).toHaveBeenLastCalledWith('fold step added', {
      op_kind: 'mountain',
      layer_scope: 'top',
      via: 'crease',
      fold_angle: 'other',
      fold_plane: 'raised',
      fold_angle_input: 'typed',
    });
    // A plane not known is not said.
    trackFoldStepAdded('valley', { layerScope: 'all', via: 'crease', fold3d: { angle: 'flat' } });
    expect(runtime.track).toHaveBeenLastCalledWith('fold step added', {
      op_kind: 'valley',
      layer_scope: 'all',
      via: 'crease',
      fold_angle: 'flat',
    });
  });

  it('buckets an angle by the slider’s detents, never the number', () => {
    expect([180, 0, 45, 90, 135, 179.9999999999, 37, 90.5, 1].map(foldStepAngleBucket)).toEqual([
      'flat',
      'open',
      'deg45',
      'deg90',
      'deg135',
      'flat',
      'other',
      'other',
      'other',
    ]);
  });
});

describe('where a step went on the path (fold-insert-step plan, Analytics)', () => {
  it('says it beside the step’s own properties when the caller read it, an enum only', () => {
    // No step starts a new branch (D7): after the last step, or in before the next.
    for (const placement of ['append', 'insert'] as const) {
      trackFoldStepAdded(
        'precrease',
        { layerScope: 'all', via: 'free', extent: 'whole' },
        placement
      );
      expect(runtime.track).toHaveBeenLastCalledWith('fold step added', {
        op_kind: 'precrease',
        layer_scope: 'all',
        via: 'free',
        extent: 'whole',
        placement,
      });
    }
    // A step with no properties of its own says it too.
    trackFoldStepAdded('turn', undefined, 'append');
    expect(runtime.track).toHaveBeenLastCalledWith('fold step added', {
      op_kind: 'turn',
      placement: 'append',
    });
  });

  it('says nothing of it when the caller did not read it', () => {
    trackFoldStepAdded('turn');
    expect(runtime.track).toHaveBeenLastCalledWith('fold step added', { op_kind: 'turn' });
  });
});
