import { beforeEach, describe, expect, it } from 'vitest';
import { useFoldVideoUiStore } from './foldVideoUiStore';

const store = () => useFoldVideoUiStore.getState();

beforeEach(() => useFoldVideoUiStore.setState({ request: null }));

describe('the video window', () => {
  it('is one window: asked for again while it is open, it stays the one it was', () => {
    store().open(null, 3);
    const { request } = store();
    expect(request).toMatchObject({ source: 'fold', loadId: 3 });
    store().open(null, 4, 'diagram');
    expect(store().request).toBe(request);
  });

  it('is a new one each time it opens, which only its own closing closes', () => {
    store().open(null, 3);
    const first = store().request?.id ?? 0;
    store().closeRequest(first);
    expect(store().request).toBeNull();
    store().open(null, 3);
    expect(store().request?.id).not.toBe(first);
    store().closeRequest(first);
    expect(store().request).not.toBeNull();
  });
});
