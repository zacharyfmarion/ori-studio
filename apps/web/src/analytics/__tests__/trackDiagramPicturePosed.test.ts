import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A spread verb's event says how the layers are spread in enums and buckets
 * only (Phase 13, 13g): never an amount, skew or axis as the user set it.
 */

const runtime = vi.hoisted(() => ({ track: vi.fn() }));

vi.mock('../runtime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../runtime')>();
  return { ...actual, track: runtime.track };
});

const { trackDiagramPicturePosed } = await import('../trackDiagram');

beforeEach(() => {
  runtime.track.mockClear();
});

describe('trackDiagramPicturePosed', () => {
  it('sends a pose with no spread as its action and picture alone', () => {
    trackDiagramPicturePosed('turn_over', 'flat');
    expect(runtime.track).toHaveBeenCalledWith('diagram picture posed', {
      action: 'turn_over',
      picture: 'flat',
    });
  });

  it('sends the side a turn-over leaves the paper showing, as a word', () => {
    trackDiagramPicturePosed('turn_over', 'flat', { side: 'back' });
    expect(runtime.track).toHaveBeenCalledWith('diagram picture posed', {
      action: 'turn_over',
      picture: 'flat',
      side: 'back',
    });
  });

  it('tags a step within a step’s layer constraints, and only that (layer order H9)', () => {
    trackDiagramPicturePosed('next_solution', 'flat', { constrained: true });
    expect(runtime.track).toHaveBeenCalledWith('diagram picture posed', {
      action: 'next_solution',
      picture: 'flat',
      constrained: true,
    });
    trackDiagramPicturePosed('previous_solution', 'flat');
    expect(runtime.track).toHaveBeenLastCalledWith('diagram picture posed', {
      action: 'previous_solution',
      picture: 'flat',
    });
  });

  it('sends what the hands left on a Simulated picture, as a word', () => {
    trackDiagramPicturePosed('simulate', 'simulated', { hand: 'pinned' });
    expect(runtime.track).toHaveBeenCalledWith('diagram picture posed', {
      action: 'simulate',
      picture: 'simulated',
      hand: 'pinned',
    });
  });

  it('sends a crease pattern’s paper side, chosen in the Step pane, as a word', () => {
    // Front | Back under Show as: the paper's colour, not a turn-over.
    trackDiagramPicturePosed('paper_side', 'crease_pattern', { side: 'back' });
    expect(runtime.track).toHaveBeenCalledWith('diagram picture posed', {
      action: 'paper_side',
      picture: 'crease_pattern',
      side: 'back',
    });
  });

  it('sends a depth spread as its kind, direction and bucketed amount', () => {
    trackDiagramPicturePosed('spread_on', 'flat', {
      spread: { kind: 'depth', direction: 'down', amount: 0.025 },
    });
    expect(runtime.track).toHaveBeenCalledWith('diagram picture posed', {
      action: 'spread_on',
      picture: 'flat',
      spread_kind: 'depth',
      spread_amount_bucket: '<=2.5',
      spread_direction: 'down',
    });
  });

  it('buckets a Default spread’s amount as its slider shows it, on a ladder of its own', () => {
    // The height multiplier 0–2 reads 0–100%: the 25% default is in its own
    // bucket, not the top of the depth and affine ladder, where it always fell.
    const bucketOf = (amount: number) => {
      trackDiagramPicturePosed('spread_amount', 'flat', { spread: { kind: 'connected', amount } });
      return (runtime.track.mock.lastCall![1] as Record<string, unknown>).spread_amount_bucket;
    };
    expect(bucketOf(0.5)).toBe('<=25');
    expect(bucketOf(0.14)).toBe('<=10');
    expect(bucketOf(0)).toBe('<=10');
    expect(bucketOf(0.51)).toBe('<=50');
    expect(bucketOf(1)).toBe('<=50');
    expect(bucketOf(2)).toBe('>50');
    expect(runtime.track.mock.lastCall![1]).toEqual({
      action: 'spread_amount',
      picture: 'flat',
      spread_kind: 'connected',
      spread_amount_bucket: '>50',
    });
  });

  it('sends an affine spread as its kind, the layer held still, and its amount, skew and axis bucketed', () => {
    trackDiagramPicturePosed('spread_axis', 'flat', {
      spread: { kind: 'affine', amount: 0.03, keep: 'top', skew: 1, axisDeg: 81 },
    });
    const [, properties] = runtime.track.mock.calls[0]!;
    expect(properties).toEqual({
      action: 'spread_axis',
      picture: 'flat',
      spread_kind: 'affine',
      spread_amount_bucket: '<=7.5',
      spread_keep: 'top',
      spread_skew_bucket: '>99',
      spread_axis_bucket: '<=90',
    });
    trackDiagramPicturePosed('spread_skew', 'flat', {
      spread: { kind: 'affine', amount: 0.2, keep: 'bottom', skew: 0, axisDeg: 170 },
    });
    expect(runtime.track.mock.calls[1]![1]).toMatchObject({
      spread_amount_bucket: '>12.5',
      spread_skew_bucket: '<=0',
      spread_axis_bucket: '>135',
    });
    // Never a value as it was set.
    for (const [, sent] of runtime.track.mock.calls) {
      expect(
        Object.values(sent as Record<string, unknown>).every((value) => typeof value === 'string')
      ).toBe(true);
    }
  });
});
