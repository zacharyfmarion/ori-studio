// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { storageKey, STORAGE_KEYS } from '../lib/storage';
import { rendersStartScreen } from './startupHome';

const WELCOME_KEY = storageKey(STORAGE_KEYS.showWelcomeOnStartup);

afterEach(() => {
  localStorage.clear();
});

/**
 * The discard guard asks this before letting a dirty project go, so a wrong "no" loses
 * work without a prompt (the start screen clears the dirty flag when it mounts). A
 * wrong "yes" asks to discard on the way into Edit, where nothing would be discarded.
 */
describe('rendersStartScreen', () => {
  it('is true for the root while the start screen is the startup home', () => {
    expect(rendersStartScreen('/')).toBe(true);
  });

  it('is false for the root when the preference starts in Edit', () => {
    localStorage.setItem(WELCOME_KEY, 'false');
    expect(rendersStartScreen('/')).toBe(false);
  });

  it('is true for /welcome whatever the preference says, with or without its slash', () => {
    localStorage.setItem(WELCOME_KEY, 'false');
    expect(rendersStartScreen('/welcome')).toBe(true);
    expect(rendersStartScreen('/welcome/')).toBe(true);
  });

  it('is true for a localized landing', () => {
    localStorage.setItem(WELCOME_KEY, 'false');
    expect(rendersStartScreen('/zh-CN/')).toBe(true);
    expect(rendersStartScreen('/pt-BR')).toBe(true);
  });

  it.each(['/edit', '/design', '/download/', '/zh-CN/faq/', '/s/abcd1234'])(
    'is false for %s',
    (path) => {
      expect(rendersStartScreen(path)).toBe(false);
    }
  );
});
