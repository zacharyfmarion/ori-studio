import { afterEach, describe, expect, it } from 'vitest';
import { useWorkspaceStore } from '../store/workspaceStore';
import { hasUnsavedWork, registerUnsavedDraft } from './unsavedWork';

afterEach(() => useWorkspaceStore.setState({ dirty: false }));

describe('hasUnsavedWork', () => {
  it('is what the project says', () => {
    expect(hasUnsavedWork()).toBe(false);
    useWorkspaceStore.setState({ dirty: true });
    expect(hasUnsavedWork()).toBe(true);
  });

  it('counts a draft that is open, for as long as it is changed', () => {
    let changed = false;
    const leave = registerUnsavedDraft(() => changed);
    expect(hasUnsavedWork()).toBe(false);
    changed = true;
    expect(hasUnsavedWork()).toBe(true);
    leave();
    expect(hasUnsavedWork()).toBe(false);
  });
});
