import { beforeEach, describe, expect, it } from 'vitest';
import { createExportWindowStore } from './exportWindowStore';

type Tab = 'pdf' | 'steps' | 'video';

let remembered: Tab;
let store: ReturnType<typeof createExportWindowStore<Tab>>;
const state = () => store.getState();
const open = (opening: Partial<Parameters<ReturnType<typeof state>['open']>[0]> = {}) =>
  state().open({ returnFocus: null, loadId: 3, ...opening });

beforeEach(() => {
  remembered = 'pdf';
  store = createExportWindowStore<Tab>(() => remembered);
});

describe('an export window', () => {
  it('opens on the tab asked for, or else where it opens by itself', () => {
    open({ tab: 'steps', scope: 'this' });
    expect(state().request).toMatchObject({ loadId: 3, tab: 'steps', scope: 'this' });
    state().closeRequest(state().request!.id);
    remembered = 'video';
    open();
    expect(state().request).toMatchObject({ tab: 'video', scope: 'all' });
  });

  it('is one window: asked for again it stays the one it was, on the tab asked for', () => {
    open();
    const { id } = state().request!;
    remembered = 'steps';
    open();
    expect(state().request).toMatchObject({ id, tab: 'pdf' });
    open({ tab: 'steps', scope: 'this' });
    expect(state().request).toMatchObject({ id, tab: 'steps', scope: 'this' });
    state().show('video');
    expect(state().request).toMatchObject({ id, tab: 'video', scope: 'this' });
  });

  it('stays on its tab while a file is being written there', () => {
    open();
    state().hold(true);
    open({ tab: 'steps' });
    state().show('video');
    expect(state().request?.tab).toBe('pdf');
    state().hold(false);
    state().show('video');
    expect(state().request?.tab).toBe('video');
  });

  it('is a new one for another project, and each time it opens, which only its own closing closes', () => {
    open();
    state().hold(true);
    const first = state().request!.id;
    open({ loadId: 4 });
    const second = state().request!;
    expect(second.id).not.toBe(first);
    expect(state().held).toBe(false);
    state().closeRequest(first);
    expect(state().request).toBe(second);
    state().hold(true);
    state().closeRequest(second.id);
    expect(state().request).toBeNull();
    expect(state().held).toBe(false);
    open({ loadId: 4 });
    expect(state().request?.id).not.toBe(second.id);
  });
});
