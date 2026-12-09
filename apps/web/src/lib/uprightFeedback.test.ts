import type { TFunction } from 'i18next';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const toasts = vi.hoisted(() => ({ error: vi.fn(), message: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));
const analytics = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock('../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../analytics')>()),
  ...analytics,
}));

import { ANALYTICS_EVENTS } from '../analytics/events';
import { announceUprightSet, countUprightSet } from './uprightFeedback';

/** i18next's fallback: the default value, as a locale without the key reads it. */
const t = ((_key: string, fallback: string) => fallback) as unknown as TFunction;

beforeEach(() => {
  toasts.success.mockClear();
  analytics.track.mockClear();
});

describe('Set upright’s feedback', () => {
  it('says it on every surface that announces, and counts the press once', () => {
    announceUprightSet(t);
    expect(toasts.success).toHaveBeenCalledTimes(1);
    expect(toasts.success).toHaveBeenCalledWith('Up direction set — drag to turn around it');
    expect(analytics.track).toHaveBeenCalledTimes(1);
    expect(analytics.track).toHaveBeenCalledWith(ANALYTICS_EVENTS.modelUprightSet);
  });

  it('counts the press once with no toast where the surface answers it itself (L29)', () => {
    countUprightSet();
    expect(toasts.success).not.toHaveBeenCalled();
    expect(analytics.track).toHaveBeenCalledTimes(1);
    expect(analytics.track).toHaveBeenCalledWith(ANALYTICS_EVENTS.modelUprightSet);
  });
});
