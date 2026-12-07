import { describe, expect, it } from 'vitest';
import { SimulationClock } from '../src/simulationClock.js';
import type { SolverBackend } from '../src/solverBackend.js';
import type { SimulatorDiagnostics } from '../src/types.js';

/**
 * A backend that costs a fixed, controllable amount of simulated time per step,
 * so budget behaviour can be asserted without depending on how fast the machine
 * running the tests happens to be.
 */
function fakeBackend(options: {
  msPerStep: number;
  velocity?: (step: number) => number;
  strain?: (step: number) => number;
}) {
  let step = 0;
  let clock = 0;
  let arrests = 0;
  let resets = 0;
  const backend: SolverBackend & {
    elapsed(): number;
    arrests(): number;
    resets(): number;
  } = {
    step(count) {
      step += count;
      clock += count * options.msPerStep;
    },
    setFoldPercent() {},
    setFoldProfile() {},
    setMaterial() {},
    setFixedNodes() {},
    reset() {
      step = 0;
      resets += 1;
    },
    arrestDynamics() {
      arrests += 1;
    },
    readPositions() {
      return 0;
    },
    readColors() {
      return 0;
    },
    readDiagnostics(): SimulatorDiagnostics {
      return { warnings: [], errors: [], maxEdgeStrain: options.strain ? options.strain(step) : 0 };
    },
    maxVelocity() {
      return options.velocity ? options.velocity(step) : 1;
    },
    get stepCount() {
      return step;
    },
    dispose() {},
    elapsed: () => clock,
    arrests: () => arrests,
    resets: () => resets,
  };
  return { backend, now: () => clock };
}

describe('SimulationClock budget', () => {
  it('runs many steps on a cheap model and few on an expensive one', () => {
    const cheap = fakeBackend({ msPerStep: 0.01 });
    const expensive = fakeBackend({ msPerStep: 5 });

    const cheapTick = new SimulationClock({ budgetMs: 8, chunkSteps: 1, now: cheap.now }).runFrame(
      cheap.backend
    );
    const expensiveTick = new SimulationClock({
      budgetMs: 8,
      chunkSteps: 1,
      now: expensive.now,
    }).runFrame(expensive.backend);

    // This is the whole point of the change: the budget absorbs model cost, so
    // frame time stays bounded instead of the step count staying constant.
    expect(cheapTick.steps).toBeGreaterThan(expensiveTick.steps * 10);
    expect(expensiveTick.steps).toBeLessThanOrEqual(3);
  });

  it('keeps frame time near the budget regardless of model cost', () => {
    for (const msPerStep of [0.01, 0.5, 4]) {
      const { backend, now } = fakeBackend({ msPerStep });
      const clock = new SimulationClock({ budgetMs: 8, chunkSteps: 1, now });
      const tick = clock.runFrame(backend);
      // One chunk of overshoot is expected -- the budget is checked between
      // chunks, so the last chunk can cross the deadline.
      expect(tick.elapsedMs).toBeLessThanOrEqual(8 + msPerStep);
    }
  });

  it('respects maxStepsPerFrame so a fast backend cannot run away', () => {
    const { backend, now } = fakeBackend({ msPerStep: 0 });
    const clock = new SimulationClock({ budgetMs: 8, chunkSteps: 10, maxStepsPerFrame: 100, now });
    expect(clock.runFrame(backend).steps).toBeLessThanOrEqual(100 + 10);
  });
});

describe('SimulationClock convergence', () => {
  it('reports convergence once velocity stays below epsilon', () => {
    // Settles after 50 steps.
    const { backend, now } = fakeBackend({
      msPerStep: 0.01,
      velocity: (step) => (step < 50 ? 1 : 1e-9),
    });
    const clock = new SimulationClock({
      budgetMs: 1,
      chunkSteps: 10,
      convergenceEpsilon: 1e-5,
      convergenceTicks: 3,
      now,
    });

    let ticks = 0;
    while (!clock.converged && ticks < 100) {
      clock.runFrame(backend);
      ticks += 1;
    }
    expect(clock.converged).toBe(true);
  });

  it('spends no budget once converged', () => {
    const { backend, now } = fakeBackend({ msPerStep: 0.01, velocity: () => 0 });
    const clock = new SimulationClock({ budgetMs: 1, chunkSteps: 1, convergenceTicks: 1, now });

    clock.runFrame(backend);
    expect(clock.converged).toBe(true);

    // An idle simulator must cost nothing; this is what stops a settled model
    // burning a core forever.
    const idle = clock.runFrame(backend);
    expect(idle.steps).toBe(0);
    expect(idle.elapsedMs).toBe(0);
  });

  it('resumes after invalidate, so a new fold target is actually pursued', () => {
    const { backend, now } = fakeBackend({ msPerStep: 0.01, velocity: () => 0 });
    const clock = new SimulationClock({ budgetMs: 1, chunkSteps: 1, convergenceTicks: 1, now });

    clock.runFrame(backend);
    expect(clock.runFrame(backend).steps).toBe(0);

    // Without this, changing foldPercent on a settled model would silently do
    // nothing -- the clock would keep short-circuiting.
    clock.invalidate();
    expect(clock.converged).toBe(false);
    expect(clock.runFrame(backend).steps).toBeGreaterThan(0);
  });

  it('steps nothing once told the model is settled, until invalidated', () => {
    // A restored shape: put back as it was kept, at rest, whatever its velocity reads.
    const { backend, now } = fakeBackend({ msPerStep: 0.01, velocity: () => 1 });
    const clock = new SimulationClock({ budgetMs: 1, chunkSteps: 1, convergenceTicks: 3, now });

    clock.markSettled();
    expect(clock.converged).toBe(true);
    expect(clock.runFrame(backend).steps).toBe(0);
    expect(clock.runToConvergence(backend).steps).toBe(0);

    clock.invalidate();
    expect(clock.runFrame(backend).steps).toBeGreaterThan(0);
  });
});

describe('SimulationClock blow-up guard', () => {
  it('arrests the solve when edge strain exceeds the limit', () => {
    const { backend, now } = fakeBackend({ msPerStep: 0.01, strain: () => 9 });
    const clock = new SimulationClock({ budgetMs: 1, chunkSteps: 5, blowupStrain: 3, now });
    clock.runFrame(backend);
    expect((backend as unknown as { arrests(): number }).arrests()).toBeGreaterThan(0);
  });

  it('resets on a non-finite velocity, since draining velocity cannot repair NaN positions', () => {
    const { backend, now } = fakeBackend({ msPerStep: 0.01, velocity: () => Number.NaN });
    const clock = new SimulationClock({ budgetMs: 1, chunkSteps: 5, blowupStrain: 0, now });
    clock.runFrame(backend);
    const probe = backend as unknown as { arrests(): number; resets(): number };
    expect(probe.resets()).toBeGreaterThan(0);
    expect(probe.arrests()).toBe(0);
  });

  it('never reports a NaN model as converged', () => {
    // A NaN velocity fails `< epsilon`, so it must not be mistaken for stillness.
    // Otherwise the clock stops spending budget and the mesh stays invisible.
    const { backend, now } = fakeBackend({ msPerStep: 0.01, velocity: () => Number.NaN });
    const clock = new SimulationClock({ budgetMs: 1, chunkSteps: 5, convergenceTicks: 1, now });
    clock.runFrame(backend);
    expect(clock.converged).toBe(false);
  });

  it('leaves a healthy solve alone', () => {
    const { backend, now } = fakeBackend({
      msPerStep: 0.01,
      strain: () => 0.2,
      velocity: () => 0.1,
    });
    const clock = new SimulationClock({ budgetMs: 1, chunkSteps: 5, blowupStrain: 3, now });
    clock.runFrame(backend);
    expect((backend as unknown as { arrests(): number }).arrests()).toBe(0);
  });
});

describe('SimulationClock runToConvergence', () => {
  it('stops at convergence rather than burning the full step allowance', () => {
    const { backend, now } = fakeBackend({
      msPerStep: 0.001,
      velocity: (step) => (step < 200 ? 1 : 0),
    });
    const clock = new SimulationClock({ chunkSteps: 10, convergenceTicks: 2, now });
    const tick = clock.runToConvergence(backend, 100_000);

    expect(tick.converged).toBe(true);
    expect(tick.steps).toBeLessThan(400);
  });

  it('gives up at maxSteps when a model never settles', () => {
    const { backend, now } = fakeBackend({ msPerStep: 0.001, velocity: () => 1 });
    const clock = new SimulationClock({ chunkSteps: 10, now });
    const tick = clock.runToConvergence(backend, 500);

    expect(tick.converged).toBe(false);
    expect(tick.steps).toBeLessThanOrEqual(510);
  });
});

describe('SimulationClock stagnation', () => {
  function runTicks(clock: SimulationClock, backend: SolverBackend, limit: number): number {
    let ticks = 0;
    while (!clock.converged && ticks < limit) {
      clock.runFrame(backend);
      ticks += 1;
    }
    return ticks;
  }

  it('settles a model whose velocity is stuck above epsilon', () => {
    // A pinned kabuto plateaus at 1.26e-5: its slowest node's velocity is too
    // small to change a float32 position, so neither moves again.
    const { backend, now } = fakeBackend({
      msPerStep: 0.01,
      velocity: (step) => (step < 50 ? 1 / (step + 1) : 1.26e-5),
    });
    const clock = new SimulationClock({
      budgetMs: 1,
      chunkSteps: 10,
      convergenceEpsilon: 1e-5,
      convergenceTicks: 3,
      now,
    });
    runTicks(clock, backend, 100);
    expect(clock.converged).toBe(true);
  });

  it('keeps running while the velocity is still falling, however slowly', () => {
    const { backend, now } = fakeBackend({
      msPerStep: 0.01,
      velocity: (step) => 1e-3 * Math.exp(-step / 1e6),
    });
    const clock = new SimulationClock({
      budgetMs: 1,
      chunkSteps: 10,
      convergenceEpsilon: 1e-5,
      now,
    });
    runTicks(clock, backend, 50);
    expect(clock.converged).toBe(false);
  });

  it('does not mistake a model moving at a steady speed for a stuck one', () => {
    const { backend, now } = fakeBackend({ msPerStep: 0.01, velocity: () => 0.5 });
    const clock = new SimulationClock({ budgetMs: 1, chunkSteps: 10, now });
    runTicks(clock, backend, 50);
    expect(clock.converged).toBe(false);
  });

  it('forgets the plateau on invalidate, so a new target is pursued', () => {
    const { backend, now } = fakeBackend({ msPerStep: 0.01, velocity: () => 1.26e-5 });
    const clock = new SimulationClock({ budgetMs: 1, chunkSteps: 10, convergenceTicks: 1, now });
    runTicks(clock, backend, 10);
    expect(clock.converged).toBe(true);

    clock.invalidate();
    clock.runFrame(backend);
    expect(clock.converged).toBe(false);
  });

  it('can be switched off', () => {
    const { backend, now } = fakeBackend({ msPerStep: 0.01, velocity: () => 1.26e-5 });
    const clock = new SimulationClock({ budgetMs: 1, chunkSteps: 10, stagnationCeiling: 0, now });
    runTicks(clock, backend, 50);
    expect(clock.converged).toBe(false);
  });
});

describe('SimulationClock recovery report', () => {
  it('says it reset a non-finite model', () => {
    const { backend, now } = fakeBackend({ msPerStep: 0.01, velocity: () => Number.NaN });
    const clock = new SimulationClock({ budgetMs: 1, chunkSteps: 5, now });
    expect(clock.runFrame(backend).recovered).toBe('reset');
  });

  it('says it arrested a runaway strain', () => {
    const { backend, now } = fakeBackend({ msPerStep: 0.01, strain: () => 9, velocity: () => 0.1 });
    const clock = new SimulationClock({ budgetMs: 1, chunkSteps: 5, blowupStrain: 3, now });
    expect(clock.runFrame(backend).recovered).toBe('arrest');
  });

  it('says nothing about a healthy tick', () => {
    const { backend, now } = fakeBackend({
      msPerStep: 0.01,
      strain: () => 0.2,
      velocity: () => 0.1,
    });
    const clock = new SimulationClock({ budgetMs: 1, chunkSteps: 5, now });
    expect(clock.runFrame(backend).recovered).toBeNull();
  });
});
