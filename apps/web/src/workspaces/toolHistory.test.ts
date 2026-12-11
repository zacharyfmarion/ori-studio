import { describe, expect, it, vi } from 'vitest';
import {
  registerToolHistory,
  runToolHistory,
  subscribeToolHistory,
  toolHistoryAnswer,
  toolHistoryChanged,
  toolHistoryVersion,
  type ToolHistoryAnswer,
} from './toolHistory';

describe("a tool's own Undo and Redo", () => {
  it('is asked for its own context only, and passes to the document with no tool registered', () => {
    expect(toolHistoryAnswer('fold', 'undo')).toBe('pass');
    expect(runToolHistory('fold', 'undo')).toBe(false);
    const run = vi.fn();
    let answer: ToolHistoryAnswer = 'run';
    const unregister = registerToolHistory('fold', { answer: () => answer, run });
    try {
      expect(toolHistoryAnswer('fold', 'redo')).toBe('run');
      expect(toolHistoryAnswer('diagram', 'undo')).toBe('pass');
      expect(runToolHistory('fold', 'redo')).toBe(true);
      expect(run).toHaveBeenCalledWith('redo');
      // Held: taken, so the document's does not run, but nothing of the tool's runs either.
      answer = 'hold';
      expect(runToolHistory('fold', 'undo')).toBe(true);
      expect(run).toHaveBeenCalledOnce();
      answer = 'pass';
      expect(runToolHistory('fold', 'undo')).toBe(false);
      expect(run).toHaveBeenCalledOnce();
    } finally {
      unregister();
    }
    expect(toolHistoryAnswer('fold', 'undo')).toBe('pass');
  });

  it('tells the tool when it passes, before the document steps, and not when it runs or holds', () => {
    const passed = vi.fn();
    let answer: ToolHistoryAnswer = 'run';
    const unregister = registerToolHistory('fold', { answer: () => answer, run: vi.fn(), passed });
    try {
      expect(runToolHistory('fold', 'undo')).toBe(true);
      answer = 'hold';
      expect(runToolHistory('fold', 'redo')).toBe(true);
      expect(passed).not.toHaveBeenCalled();
      answer = 'pass';
      expect(runToolHistory('fold', 'undo')).toBe(false);
      expect(passed).toHaveBeenCalledExactlyOnceWith('undo');
    } finally {
      unregister();
    }
  });

  it('asks the latest registered, and the one before it once that one goes', () => {
    const first = registerToolHistory('fold', { answer: () => 'hold', run: vi.fn() });
    const second = registerToolHistory('fold', { answer: () => 'run', run: vi.fn() });
    try {
      expect(toolHistoryAnswer('fold', 'undo')).toBe('run');
      second();
      expect(toolHistoryAnswer('fold', 'undo')).toBe('hold');
    } finally {
      first();
      second();
    }
    expect(toolHistoryAnswer('fold', 'undo')).toBe('pass');
  });

  it('tells its listeners whenever an answer may have changed', () => {
    const listener = vi.fn();
    const stop = subscribeToolHistory(listener);
    const before = toolHistoryVersion();
    const unregister = registerToolHistory('fold', { answer: () => 'run', run: vi.fn() });
    toolHistoryChanged();
    unregister();
    stop();
    toolHistoryChanged();
    // Registered, changed, unregistered: three, and none after the listener stopped.
    expect(listener).toHaveBeenCalledTimes(3);
    expect(toolHistoryVersion()).toBe(before + 4);
  });
});
