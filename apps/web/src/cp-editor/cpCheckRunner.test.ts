import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OristudioCpCommandResult } from '../engine/oristudioCpTypes';
import { CP_CHECK_DEBOUNCE_MS, createCpCheckRunner } from './cpCheckRunner';

const CLEAN: OristudioCpCommandResult = {
  operation: 'CheckCamv',
  status: 'OracleTested',
  diagnostics: [],
};

/** An editor as the runner sees it: a revision, and a check that answers when the test says so. */
function editor(revision: number | null = 0) {
  const answers: {
    land(result: OristudioCpCommandResult): void;
    fail(error: unknown): void;
  }[] = [];
  const state = { revision };
  return {
    state,
    answers,
    run: vi.fn(
      () =>
        new Promise<OristudioCpCommandResult>((resolve, reject) =>
          answers.push({ land: resolve, fail: reject })
        )
    ),
    subject: () => state.revision,
    landed: vi.fn(),
    failed: vi.fn(),
  };
}

const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('createCpCheckRunner', () => {
  it('runs one check for a burst, once the last change has waited', async () => {
    const runner = createCpCheckRunner();
    const edited = editor();
    runner.schedule(edited);
    await vi.advanceTimersByTimeAsync(CP_CHECK_DEBOUNCE_MS - 1);
    runner.schedule(edited);
    await vi.advanceTimersByTimeAsync(CP_CHECK_DEBOUNCE_MS - 1);
    expect(edited.run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(edited.run).toHaveBeenCalledTimes(1);

    edited.answers[0]!.land(CLEAN);
    await settle();
    expect(edited.landed).toHaveBeenCalledExactlyOnceWith(CLEAN);
  });

  it("leaves another editor's check alone, scheduled or cancelled", async () => {
    const [first, second] = [editor(), editor()];
    const [firstRunner, secondRunner] = [createCpCheckRunner(), createCpCheckRunner()];
    firstRunner.schedule(first);
    secondRunner.schedule(second);
    secondRunner.cancel();
    await vi.advanceTimersByTimeAsync(CP_CHECK_DEBOUNCE_MS);
    expect(first.run).toHaveBeenCalledTimes(1);
    expect(second.run).not.toHaveBeenCalled();
  });

  it('drops an answer, good or bad, for a pattern that has changed since', async () => {
    const runner = createCpCheckRunner();
    const edited = editor();
    runner.schedule(edited);
    await vi.advanceTimersByTimeAsync(CP_CHECK_DEBOUNCE_MS);
    edited.state.revision = 1;
    edited.answers[0]!.land(CLEAN);
    await settle();

    runner.schedule(edited);
    await vi.advanceTimersByTimeAsync(CP_CHECK_DEBOUNCE_MS);
    edited.state.revision = 2;
    edited.answers[1]!.fail(new Error('gone'));
    await settle();

    expect(edited.landed).not.toHaveBeenCalled();
    expect(edited.failed).not.toHaveBeenCalled();
  });

  it('says when a check could not run', async () => {
    const runner = createCpCheckRunner();
    const edited = editor();
    const error = new Error('refused');
    runner.schedule(edited);
    await vi.advanceTimersByTimeAsync(CP_CHECK_DEBOUNCE_MS);
    edited.answers[0]!.fail(error);
    await settle();
    expect(edited.failed).toHaveBeenCalledExactlyOnceWith(error);
    expect(edited.landed).not.toHaveBeenCalled();
  });

  it('checks nothing with no pattern open', async () => {
    const edited = editor(null);
    createCpCheckRunner().schedule(edited);
    await vi.advanceTimersByTimeAsync(CP_CHECK_DEBOUNCE_MS);
    expect(edited.run).not.toHaveBeenCalled();
  });
});
