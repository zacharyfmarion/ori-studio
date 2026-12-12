import type { TFunction } from 'i18next';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONNECTED_SPREAD } from '../../cp-workspace/folded/layerSpreadSettings';
import { DEFAULT_FOLDED_3D_CAMERA } from '../../paper3d/folded3dCamera';
import {
  buildDiagramLinkedPoseActions,
  buildDiagramSpreadControls,
  isDefaultRender,
  type DiagramLinkedPoseState,
  layerOrderLabel,
  solutionPlaceLabel,
} from './diagramLinkedPoseActions';
import {
  DEFAULT_SIMULATED_VIEW,
  type DiagramCpRender,
  type DiagramLayerSpread,
} from '../document/diagramDocument';
import { storedSimulatedShape } from '../capture/simulatedShape';
import type { SimulatorShape } from '../../simulator/simulatorShape';

const t = ((_key: string, fallback: string, values?: Record<string, unknown>) =>
  fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
    String(values?.[name])
  )) as unknown as TFunction;

function build(state: Partial<DiagramLinkedPoseState>, pose = vi.fn(), setUpright?: () => void) {
  return buildDiagramLinkedPoseActions(
    {
      render: { mode: 'crease-pattern', rotationDeg: 0 },
      readOnly: false,
      busy: false,
      solutions: null,
      ...state,
    },
    { t, pose, ...(setUpright ? { setUpright } : {}) }
  );
}

const ids = (state: Partial<DiagramLinkedPoseState>) => build(state).map((action) => action.id);

describe('the linked pose verbs', () => {
  it('does nothing for the way already shown: pressed again, a Simulated step would go back to 0%', () => {
    const pose = vi.fn();
    const actions = build(
      {
        render: { mode: 'simulated', foldPercent: 40, view: { yaw: 0.8, pitch: -0.9, zoom: 1.4 } },
      },
      pose
    );
    actions.find((action) => action.id === 'show-simulated')!.run();
    expect(pose).not.toHaveBeenCalled();
    actions.find((action) => action.id === 'show-folded')!.run();
    expect(pose).toHaveBeenCalledWith('show-folded');
  });

  it('offers what each way of showing the pattern can do', () => {
    const modes = ['show-crease-pattern', 'show-folded', 'show-simulated'];
    expect(ids({})).toEqual([...modes, 'rotate-left', 'rotate-right', 'reset']);
    expect(
      ids({ render: { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 } })
    ).toEqual([
      ...modes,
      'turn-over',
      'rotate-left',
      'rotate-right',
      'upright',
      'previous-solution',
      'next-solution',
      'spread-layers',
      'reset',
    ]);
    expect(
      ids({ render: { mode: 'folded-3d', camera: DEFAULT_FOLDED_3D_CAMERA, side: 'front' } })
    ).toEqual([...modes, 'turn-over', 'set-upright', 'turn-model', 'spread-layers', 'reset']);
    // A flat fold spread in Perspective 3D: its live view's verbs, the flat ones' turns gone.
    expect(
      ids({
        render: {
          mode: 'folded-flat',
          side: 'front',
          rotationDeg: 0,
          foldCase: 1,
          spread: DEFAULT_CONNECTED_SPREAD,
          presentation: {
            kind: 'perspective',
            camera: DEFAULT_FOLDED_3D_CAMERA,
            orderSide: 'front',
          },
        },
      })
    ).toEqual([...modes, 'turn-over', 'set-upright', 'spread-layers', 'reset']);
    // A simulation is posed in its own viewport (Pose's transport and its tools); here, how it is
    // shown, which way is up, and letting go of what the hands left on it.
    expect(
      ids({ render: { mode: 'simulated', foldPercent: 0, view: { yaw: 0, pitch: 0, zoom: 1 } } })
    ).toEqual([...modes, 'set-upright', 'clear-pins', 'spring-back', 'reset']);
  });

  it('offers Clear Pins and Spring Back on a Simulated step, refusing each, saying why, with nothing to let go', () => {
    const render = { mode: 'simulated' as const, foldPercent: 60, view: DEFAULT_SIMULATED_VIEW };
    const pose = vi.fn();
    const clearPins = vi.fn();
    const springBack = vi.fn();
    /** The two verbs, with the live simulator's (`live`) or without one. */
    const hands = (state: Partial<DiagramLinkedPoseState>, live = true) => {
      const actions = buildDiagramLinkedPoseActions(
        { render, readOnly: false, busy: false, solutions: null, ...state },
        { t, pose, ...(live ? { clearPins, springBack } : {}) }
      );
      return {
        clear: actions.find((action) => action.id === 'clear-pins')!,
        spring: actions.find((action) => action.id === 'spring-back')!,
      };
    };

    // Nothing pinned, nothing posed: there all the same, refused, saying why.
    const idle = hands({ hand: { pinned: 0, posed: false } });
    expect(idle.clear).toMatchObject({
      label: 'Clear Pins',
      disabled: true,
      waiting: false,
      hint: 'Nothing is pinned',
    });
    expect(idle.spring).toMatchObject({
      label: 'Spring Back',
      disabled: true,
      waiting: false,
      hint: 'The paper isn’t posed',
    });
    idle.clear.run();
    idle.spring.run();
    // No simulator running (loading, outdated, no WebGL2): refused for that, as Set Upright is,
    // whatever pins and pose the Step pane reads on the step's record meanwhile.
    const none = hands({}, false);
    expect(none.clear).toMatchObject({
      disabled: true,
      hint: 'Its live view isn’t showing, so its pins can’t be cleared',
    });
    expect(none.spring).toMatchObject({
      disabled: true,
      hint: 'Its live view isn’t showing, so the paper can’t spring back',
    });
    none.clear.run();
    none.spring.run();
    expect(clearPins).not.toHaveBeenCalled();
    expect(springBack).not.toHaveBeenCalled();

    // Pins and a pose: each lets go of its own, the live view's verb, never a pose of the step.
    const both = hands({ hand: { pinned: 3, posed: true } });
    expect(both.clear).toMatchObject({ disabled: false, waiting: false, hint: undefined });
    expect(both.spring).toMatchObject({ disabled: false, waiting: false, hint: undefined });
    both.clear.run();
    both.spring.run();
    expect(clearPins).toHaveBeenCalledOnce();
    expect(springBack).toHaveBeenCalledOnce();
    expect(pose).not.toHaveBeenCalled();
    // Either alone.
    expect(hands({ hand: { pinned: 1, posed: false } })).toMatchObject({
      clear: { disabled: false },
      spring: { disabled: true },
    });
    expect(hands({ hand: { pinned: 0, posed: true } })).toMatchObject({
      clear: { disabled: true },
      spring: { disabled: false },
    });

    // As a pin or a pull on the canvas, they change the live paper: a capture running holds
    // the picture's verbs, not these, and a read-only diagram, which keeps none of it, lets
    // them act as its canvas does.
    for (const state of [{ busy: true }, { readOnly: true }, { readOnly: true, busy: true }]) {
      const live = hands({ hand: { pinned: 2, posed: true }, ...state });
      expect(live.clear).toMatchObject({ disabled: false, waiting: false, hint: undefined });
      expect(live.spring).toMatchObject({ disabled: false, waiting: false, hint: undefined });
    }
    hands({ hand: { pinned: 2, posed: true }, busy: true }).clear.run();
    expect(clearPins).toHaveBeenCalledTimes(2);
    // Read-only and nothing to let go: refused for that, not for the diagram.
    expect(hands({ hand: { pinned: 0, posed: false }, readOnly: true }).clear.hint).toBe(
      'Nothing is pinned'
    );

    // Only a Simulated step has them.
    expect(
      ids({ render: { mode: 'folded-3d', camera: DEFAULT_FOLDED_3D_CAMERA, side: 'front' } })
    ).not.toContain('clear-pins');
  });

  it('sets a 3D or Simulated step upright in its live view, never as a pose, and holds it, saying why, with none', () => {
    const renders = [
      { mode: 'folded-3d' as const, camera: DEFAULT_FOLDED_3D_CAMERA, side: 'front' as const },
      { mode: 'simulated' as const, foldPercent: 60, view: { yaw: 0.3, pitch: -0.4, zoom: 1 } },
    ];
    for (const render of renders) {
      const pose = vi.fn();
      const setUpright = vi.fn();
      const live = build({ render, liveView: true }, pose, setUpright).find(
        (action) => action.id === 'set-upright'
      )!;
      expect(live).toMatchObject({ label: 'Set Upright', disabled: false, waiting: false });
      live.run();
      expect(setUpright).toHaveBeenCalledTimes(1);
      expect(pose).not.toHaveBeenCalled();
      // The picture alone, as with no WebGL2 there or the simulator still loading: nothing to take an up from.
      const still = build({ render }, pose, setUpright).find(
        (action) => action.id === 'set-upright'
      )!;
      expect(still).toMatchObject({
        disabled: true,
        hint: 'Its live view isn’t showing, so there is no up to set',
      });
      still.run();
      // Waits for a capture as every verb does.
      build({ render, liveView: true, busy: true }, pose, setUpright)
        .find((action) => action.id === 'set-upright')!
        .run();
      expect(setUpright).toHaveBeenCalledTimes(1);
      expect(pose).not.toHaveBeenCalled();
    }
  });

  it('turns Turn Model on and off as a toggle, never as a pose, and never waits for a capture', () => {
    const render = {
      mode: 'folded-3d' as const,
      camera: DEFAULT_FOLDED_3D_CAMERA,
      side: 'front' as const,
    };
    const pose = vi.fn();
    const setTurnModel = vi.fn();
    const turnModel = (state: Partial<DiagramLinkedPoseState>) =>
      buildDiagramLinkedPoseActions(
        { render, readOnly: false, busy: false, solutions: null, ...state },
        { t, pose, setTurnModel }
      ).find((action) => action.id === 'turn-model')!;

    const off = turnModel({ liveView: true });
    expect(off).toMatchObject({
      label: 'Turn Model',
      disabled: false,
      waiting: false,
      pressed: false,
    });
    off.run();
    expect(setTurnModel).toHaveBeenLastCalledWith(true);
    // Pressed again, it turns off.
    turnModel({ liveView: true, turnModel: true }).run();
    expect(setTurnModel).toHaveBeenLastCalledWith(false);
    // A capture running holds every verb that changes the picture, but not this.
    const busy = turnModel({ liveView: true, busy: true });
    expect(busy).toMatchObject({ disabled: false, waiting: false });
    expect(busy.hint).toBeUndefined();
    busy.run();
    expect(setTurnModel).toHaveBeenCalledTimes(3);
    expect(pose).not.toHaveBeenCalled();

    // No live view: held from turning on, saying why, but never from turning off.
    const held = turnModel({});
    expect(held).toMatchObject({
      disabled: true,
      hint: 'Its live view isn’t showing, so there is no model to turn',
    });
    held.run();
    expect(setTurnModel).toHaveBeenCalledTimes(3);
    expect(turnModel({ turnModel: true })).toMatchObject({ disabled: false, pressed: true });
    // Read-only still disables it.
    expect(turnModel({ liveView: true, readOnly: true })).toMatchObject({ disabled: true });

    // Only a 3D picture offers it: not a Simulated step, nor a perspective spread (L5).
    expect(
      ids({ render: { mode: 'simulated', foldPercent: 0, view: { yaw: 0, pitch: 0, zoom: 1 } } })
    ).not.toContain('turn-model');
  });

  it('stands a flat fold upright while its mirror axes are unknown or found, and holds it, saying why, for a fold with none', () => {
    const flat = {
      mode: 'folded-flat' as const,
      side: 'front' as const,
      rotationDeg: 150,
      foldCase: 13,
    };
    const upright = (mirrorAxes?: readonly number[] | null) =>
      build({ render: flat, ...(mirrorAxes === undefined ? {} : { mirrorAxes }) }).find(
        (action) => action.id === 'upright'
      )!;
    // Not known until the fold is held: a press folds it and finds out.
    expect(upright()).toMatchObject({ label: 'Upright', disabled: false });
    expect(upright(null)).toMatchObject({ disabled: false });
    expect(upright([112.5])).toMatchObject({ disabled: false });
    expect(upright([])).toMatchObject({
      disabled: true,
      hint: 'This fold has no mirror axis to stand on',
    });
    const pose = vi.fn();
    build({ render: flat, mirrorAxes: [112.5] }, pose)
      .find((action) => action.id === 'upright')!
      .run();
    expect(pose).toHaveBeenCalledWith('upright');
  });

  it('marks how the pattern is shown, and runs each verb by its id', () => {
    const pose = vi.fn();
    const actions = build(
      { render: { mode: 'folded-flat', side: 'back', rotationDeg: 0, foldCase: 3 } },
      pose
    );
    expect(actions.find((action) => action.id === 'show-folded')?.pressed).toBe(true);
    expect(actions.find((action) => action.id === 'show-crease-pattern')?.pressed).toBe(false);
    actions.find((action) => action.id === 'turn-over')?.run();
    expect(pose).toHaveBeenCalledWith('turn-over');
    expect(actions.find((action) => action.id === 'next-solution')?.label).toBe('Next Layer Order');
  });

  // Disabled under the focus, a verb drops it on the page, and every verb
  // starts a capture: so a capture holds the verbs without disabling them.
  it('holds every verb while a capture runs, focusable and saying why, and runs none', () => {
    const pose = vi.fn();
    const actions = build(
      { busy: true, render: { mode: 'crease-pattern', rotationDeg: 30 } },
      pose
    );
    for (const action of actions) {
      expect(action).toMatchObject({
        disabled: false,
        waiting: true,
        hint: 'Its picture is being captured',
      });
      action.run();
    }
    expect(pose).not.toHaveBeenCalled();
  });

  it('keeps a verb’s own reason over the capture’s', () => {
    const reset = build({ busy: true }).find((action) => action.id === 'reset');
    expect(reset).toMatchObject({
      disabled: true,
      waiting: false,
      hint: 'Already in its starting pose',
    });
  });

  it('disables every verb on a read-only diagram, saying why', () => {
    for (const action of build({ readOnly: true, busy: true })) {
      expect(action).toMatchObject({
        disabled: true,
        waiting: false,
        hint: 'This diagram was made with a newer Ori Studio and opens read-only',
      });
    }
  });

  it('offers another layer order unless the fold is known to have only one', () => {
    const next = (state: Partial<DiagramLinkedPoseState>, foldCase = 1) =>
      build({
        render: { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase },
        ...state,
      }).find((action) => action.id === 'next-solution');
    expect(next({ solutions: null })?.disabled).toBe(false);
    expect(next({ solutions: { discovered: 1, hasNext: false } })).toMatchObject({
      disabled: true,
      hint: 'This fold has one layer order',
    });
    // Past the first, the next wraps back round.
    expect(next({ solutions: { discovered: 1, hasNext: false } }, 2)?.disabled).toBe(false);
    // None at all: nothing to go on to, and it says so.
    expect(next({ solutions: { discovered: 1, hasNext: false, none: true } })).toMatchObject({
      disabled: true,
      hint: 'This fold has no layer order',
    });
  });

  it('goes back to the layer order before, but not from the first (D23)', () => {
    const previous = (foldCase: number) =>
      build({ render: { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase } }).find(
        (action) => action.id === 'previous-solution'
      );
    expect(previous(1)).toMatchObject({ disabled: true, hint: 'This is its first layer order' });
    expect(previous(3)?.disabled).toBe(false);
    // In order: back, on.
    const ids = build({
      render: { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 2 },
    }).map((action) => action.id);
    expect(ids.indexOf('previous-solution') + 1).toBe(ids.indexOf('next-solution'));
  });

  // D9's stop-gap until H9: a record's order is no place in the kernel's enumeration.
  it('offers ‹ › on a step whose order is a layer order record’s, whatever the kernel found (H9)', () => {
    const pose = vi.fn();
    // At rest, from saved data alone: the kernel's facts of its held fold (one of one) say nothing of what fits.
    const actions = build(
      {
        render: { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 },
        solutions: { discovered: 1, hasNext: false },
        constrained: true,
        place: null,
      },
      pose
    );
    for (const id of ['previous-solution', 'next-solution'] as const) {
      const action = actions.find((candidate) => candidate.id === id)!;
      expect(action.disabled).toBe(false);
      action.run();
    }
    expect(pose.mock.calls).toEqual([['previous-solution'], ['next-solution']]);
    // The rest of its pose is as any flat fold's.
    expect(actions.find((action) => action.id === 'turn-over')?.disabled).toBe(false);
  });

  it('holds a constrained step’s ‹ › at the ends its solutions cursor found, on every pager, in its words (H9)', () => {
    const constrained = (
      index: number,
      n: number,
      exact: boolean,
      {
        stopsAtLast = false,
        record = null,
        stale = false,
        ended,
      }: {
        stopsAtLast?: boolean;
        record?: DiagramLinkedPoseState['record'];
        stale?: boolean;
        ended?: 'next' | 'previous';
      } = {}
    ) => {
      const actions = buildDiagramLinkedPoseActions(
        {
          render: { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 },
          readOnly: false,
          busy: false,
          solutions: { discovered: 1, hasNext: false },
          constrained: true,
          place: {
            position: { index, total: { n, exact } },
            counted: true,
            ...(ended ? { ended: { previous: ended === 'previous', next: ended === 'next' } } : {}),
          },
          record,
          stale,
        },
        { t, pose: vi.fn() },
        { stopsAtLast }
      );
      const verb = (id: string) => actions.find((action) => action.id === id)!;
      return { previous: verb('previous-solution'), next: verb('next-solution') };
    };
    // The solutions that fit, counted by the pictures of a side: never the fold's layer orders.
    expect(constrained(1, 3, true).previous).toMatchObject({
      disabled: true,
      hint: 'This is its first solution',
    });
    expect(constrained(1, 3, false).next.disabled).toBe(false);
    // Not final, ‹ goes on looking at the first found: the count may list one before it (E9).
    expect(constrained(1, 3, false).previous.disabled).toBe(false);
    // Not final: the count may find more, so › goes on looking.
    expect(constrained(3, 3, false).next.disabled).toBe(false);
    // The Step pane's never wraps on a constrained step (its unconstrained one does, D23): final, it waits.
    for (const stopsAtLast of [false, true]) {
      expect(constrained(3, 3, true, { stopsAtLast }).next).toMatchObject({
        disabled: true,
        hint: 'This is its last solution',
      });
      expect(constrained(3, 3, true, { stopsAtLast }).previous.disabled).toBe(false);
    }
    // One picture from this side is not one layer order: no "This fold has one layer order".
    expect(constrained(1, 1, true).next).toMatchObject({
      disabled: true,
      hint: 'This is its last solution',
    });
    // A way a step proved to end (E9) waits there, whatever the count says.
    expect(constrained(3, 3, false, { ended: 'next' }).next).toMatchObject({
      disabled: true,
      hint: 'This is its last solution',
    });
    expect(constrained(2, 3, false, { ended: 'previous' }).previous).toMatchObject({
      disabled: true,
      hint: 'This is its first solution',
    });
    // Its record needs a look since an edit (D14), clashing or any other summary: both wait for Review…,
    // wherever a press last stood, in Edit's words.
    for (const reason of ['conflict', 'timeout', 'unresolved'] as const) {
      for (const verb of Object.values(
        constrained(2, 3, false, { record: { constraints: 2, attention: { reason, count: 1 } } })
      )) {
        expect(verb).toMatchObject({
          disabled: true,
          hint: 'Review the layer constraints that need attention first',
        });
      }
    }
    // An order chosen with no constraint has none to review: the order itself (D16).
    expect(
      constrained(2, 3, false, {
        record: { constraints: 0, attention: { reason: 'timeout', count: 0 } },
      }).next
    ).toMatchObject({
      disabled: true,
      hint: 'Review the chosen layer order first',
    });
    // Its pattern changed since it was captured: both wait for a Refresh.
    for (const verb of Object.values(constrained(2, 3, false, { stale: true }))) {
      expect(verb).toMatchObject({
        disabled: true,
        hint: 'Its pattern changed since it was captured',
      });
    }
    // A record that needs nothing, on creases as captured, steps.
    expect(
      constrained(2, 3, false, { record: { constraints: 2, attention: null } }).next.disabled
    ).toBe(false);
  });

  it('reads out where a constrained step stands once a press asked, and nothing at rest (H9, D11)', () => {
    const flat = { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 } as const;
    const at = (index: number, n: number, exact: boolean, counted = true) => ({
      position: { index, total: { n, exact } },
      counted,
    });
    expect(solutionPlaceLabel(flat, null, t)).toBeNull();
    // Not "2 of 3+" until the count is final: the index counts the solutions found so far, not their rank (E9).
    expect(solutionPlaceLabel(flat, at(2, 3, false), t)).toEqual({ count: 'Solution 2' });
    expect(solutionPlaceLabel(flat, at(2, 3, true), t)).toEqual({ count: '2 of 3' });
    // Too large to count (D7): the stepper steps with no total.
    expect(solutionPlaceLabel(flat, at(3, 3, false, false), t)).toEqual({ count: 'Solution 3' });
    expect(
      solutionPlaceLabel({ mode: 'crease-pattern', rotationDeg: 0 }, at(2, 3, true), t)
    ).toBeNull();
  });

  it('says where a flat fold stands among the layer orders found', () => {
    const t = ((_key: string, fallback: string, values?: Record<string, unknown>) =>
      fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
        String(values?.[name] ?? '')
      )) as never;
    const flat = (foldCase: number) =>
      ({ mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase }) as const;
    expect(layerOrderLabel(flat(2), null, t)).toEqual({ count: '2' });
    expect(layerOrderLabel(flat(2), { discovered: 5, hasNext: false }, t)).toEqual({
      count: '2 of 5',
    });
    expect(layerOrderLabel(flat(2), { discovered: 3, hasNext: true }, t)?.count).toBe('2 of 3+');
    // Never fewer found than the one shown.
    expect(layerOrderLabel(flat(4), { discovered: 3, hasNext: true }, t)?.count).toBe('4 of 4+');
    expect(layerOrderLabel({ mode: 'crease-pattern', rotationDeg: 0 }, null, t)).toBeNull();
    // A fold whose layers could not be ordered has none, not one.
    expect(layerOrderLabel(flat(1), { discovered: 1, hasNext: false, none: true }, t)).toEqual({
      count: 'None',
    });
  });

  // The Pose toolbar's ‹ › have no readout (Round 4, H8): each holds at its end, where the Step pane's › wraps.
  it('holds Next Layer Order at the last order once the count is done, for a pager with no readout', () => {
    const next = (
      solutions: DiagramLinkedPoseState['solutions'],
      foldCase: number,
      stopsAtLast: boolean
    ) =>
      buildDiagramLinkedPoseActions(
        {
          render: { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase },
          readOnly: false,
          busy: false,
          solutions,
        },
        { t: ((_key: string, fallback: string) => fallback) as never, pose: vi.fn() },
        { stopsAtLast }
      ).find((action) => action.id === 'next-solution')!;
    // The last of five, all found: held with no readout, on round to the first with one.
    expect(next({ discovered: 5, hasNext: false }, 5, true)).toMatchObject({
      disabled: true,
      hint: 'This is its last layer order',
    });
    expect(next({ discovered: 5, hasNext: false }, 5, false).disabled).toBe(false);
    // Short of the last, or while the search may find more, or before it has looked: on.
    expect(next({ discovered: 5, hasNext: false }, 4, true).disabled).toBe(false);
    expect(next({ discovered: 5, hasNext: true }, 5, true).disabled).toBe(false);
    expect(next(null, 1, true).disabled).toBe(false);
    // One only, as before.
    expect(next({ discovered: 1, hasNext: false }, 1, true)).toMatchObject({
      disabled: true,
      hint: 'This fold has one layer order',
    });
  });

  it('resets only a pose that has moved', () => {
    expect(isDefaultRender({ mode: 'crease-pattern', rotationDeg: 0 })).toBe(true);
    expect(isDefaultRender({ mode: 'crease-pattern', rotationDeg: 15 })).toBe(false);
    expect(
      isDefaultRender({ mode: 'folded-flat', side: 'back', rotationDeg: 0, foldCase: 1 })
    ).toBe(false);
    expect(
      isDefaultRender({ mode: 'folded-3d', camera: { ...DEFAULT_FOLDED_3D_CAMERA }, side: 'front' })
    ).toBe(true);
    expect(
      isDefaultRender({
        mode: 'folded-3d',
        camera: { ...DEFAULT_FOLDED_3D_CAMERA, yaw: 0 },
        side: 'front',
      })
    ).toBe(false);
    expect(build({}).find((action) => action.id === 'reset')).toMatchObject({
      disabled: true,
      hint: 'Already in its starting pose',
    });
  });

  it('resets a Simulated step flat at the starting view while a face is pinned or the paper posed', () => {
    const flat = { mode: 'simulated' as const, foldPercent: 0, view: DEFAULT_SIMULATED_VIEW };
    const read: SimulatorShape = {
      sheet: 'sk1:sheet',
      pins: [],
      posed: false,
      state: Float32Array.from([0]),
    };
    const shaped = (hand: Partial<SimulatorShape>) => ({
      ...flat,
      shape: storedSimulatedShape({ ...read, ...hand }, true),
    });
    const reset = (render: DiagramCpRender) =>
      build({ render }).find((action) => action.id === 'reset')!;
    expect(isDefaultRender(flat)).toBe(true);
    // Positions alone, flat and still: nothing the hands did.
    expect(isDefaultRender(shaped({}))).toBe(true);
    expect(reset(shaped({})).disabled).toBe(true);
    expect(isDefaultRender({ ...flat, foldPercent: 40 })).toBe(false);
    expect(isDefaultRender(shaped({ pins: [[0.5, 0.5, 0]] }))).toBe(false);
    expect(isDefaultRender(shaped({ posed: true }))).toBe(false);
    expect(reset(shaped({ pins: [[0.5, 0.5, 0]] })).disabled).toBe(false);
    // Another build's record, which Pose folds from flat: nothing here to let go of.
    expect(isDefaultRender({ ...flat, shape: { pins: [[0.5, 0.5]], posed: true, id: 'a' } })).toBe(
      true
    );
  });
});

describe('spreading a flat fold’s layers (Phase 13)', () => {
  const FLAT = {
    mode: 'folded-flat' as const,
    side: 'front' as const,
    rotationDeg: 0,
    foldCase: 1,
  };
  const SPREAD = { kind: 'depth' as const, amount: 0.05, toward: 'up-left' as const };
  const toggle = (state: Partial<DiagramLinkedPoseState>, pose = vi.fn()) =>
    build({ render: FLAT, ...state }, pose).find((action) => action.id === 'spread-layers')!;

  it('is a toggle: pressed while on, and pressed again it turns off', () => {
    const pose = vi.fn();
    const off = toggle({}, pose);
    expect(off).toMatchObject({ label: 'Spread Layers', pressed: false, disabled: false });
    off.run();
    const on = toggle({ render: { ...FLAT, spread: SPREAD } }, pose);
    expect(on.pressed).toBe(true);
    on.run();
    expect(pose.mock.calls).toEqual([['spread-layers'], ['spread-layers']]);
  });

  it('offers 3D spread, refuses unknown order, and waits for a capture', () => {
    const pose = vi.fn();
    const spatial = toggle(
      { render: { mode: 'folded-3d', camera: DEFAULT_FOLDED_3D_CAMERA, side: 'front' } },
      pose
    );
    expect(spatial).toMatchObject({ disabled: false });
    const reason = 'This fold has no layer order, so it has no layers to spread';
    expect(toggle({ seeThrough: true }, pose)).toMatchObject({ disabled: true, hint: reason });
    expect(
      toggle({ solutions: { discovered: 1, hasNext: false, none: true } }, pose)
    ).toMatchObject({ disabled: true, hint: reason });
    const waiting = toggle({ busy: true, render: { ...FLAT, spread: SPREAD } }, pose);
    expect(waiting).toMatchObject({ disabled: false, waiting: true, pressed: true });
    waiting.run();
    expect(pose).not.toHaveBeenCalled();
  });

  const AFFINE = {
    kind: 'affine' as const,
    amount: 0.03,
    keep: 'top' as const,
    skew: 1,
    axisDeg: 81,
  };
  const verbs = () => ({ kind: vi.fn(), direction: vi.fn(), keep: vi.fn() });
  const controlsWith =
    (deps: ReturnType<typeof verbs>) =>
    (state: Partial<DiagramLinkedPoseState>, shown: DiagramLayerSpread | null = null) =>
      buildDiagramSpreadControls(
        { render: FLAT, readOnly: false, busy: false, solutions: null, ...state },
        shown,
        { t, ...deps }
      );

  it('offers its kind and a depth spread’s direction only while on, the drag’s spread over the step’s', () => {
    const deps = verbs();
    const controls = controlsWith(deps);
    expect(controls({})).toBeNull();
    expect(controls({ render: { mode: 'crease-pattern', rotationDeg: 0 } }, SPREAD)).toBeNull();
    const on = controls({ render: { ...FLAT, spread: SPREAD } })!;
    expect(on).toMatchObject({ spread: SPREAD, disabled: false, keeps: [] });
    // Affine first (Zach, 2026-10-05).
    expect(on.kinds.map(({ value, label, pressed }) => [value, label, pressed])).toEqual([
      ['connected', 'Default', false],
      ['affine', 'Affine', false],
      ['depth', 'Depth', true],
    ]);
    expect(on.directions.map((option) => option.value)).toEqual([
      'up-left',
      'up',
      'up-right',
      'right',
      'down-right',
      'down',
      'down-left',
      'left',
    ]);
    expect(on.directions.filter((option) => option.pressed).map((option) => option.label)).toEqual([
      'Deeper layers up and left',
    ]);
    // The way it steps already is no change; another is. So for the kind.
    on.directions[0]!.run();
    on.directions[5]!.run();
    on.kinds[0]!.run();
    on.kinds[1]!.run();
    expect(deps.direction.mock.calls).toEqual([['down']]);
    expect(deps.kind.mock.calls).toEqual([['connected'], ['affine']]);
    // A drag's spread shows over the step's while it is previewed.
    expect(
      controls({ render: { ...FLAT, spread: SPREAD } }, { ...SPREAD, amount: 0.12 })!.spread.amount
    ).toBe(0.12);
  });

  it('offers an affine spread’s layer held still, and no directions', () => {
    const deps = verbs();
    const on = controlsWith(deps)({ render: { ...FLAT, spread: AFFINE } })!;
    expect(on).toMatchObject({ spread: AFFINE, directions: [] });
    expect(on.kinds.find((kind) => kind.pressed)?.value).toBe('affine');
    expect(on.keeps.map(({ value, label, pressed }) => [value, label, pressed])).toEqual([
      ['top', 'Top', true],
      ['bottom', 'Bottom', false],
    ]);
    on.keeps[0]!.run();
    on.keeps[1]!.run();
    expect(deps.keep.mock.calls).toEqual([['bottom']]);
  });

  it('shows a drag’s spread only while it is of the step’s kind, and no rows for a spread turned off', () => {
    const controls = controlsWith(verbs());
    // A preview begun before the kind changed under it.
    const switched = controls(
      { render: { ...FLAT, spread: AFFINE } },
      { ...SPREAD, amount: 0.12 }
    )!;
    expect(switched.spread).toEqual(AFFINE);
    // A preview left over from a spread since turned off.
    expect(controls({}, { ...SPREAD, amount: 0.12 })).toBeNull();
  });

  it('turns off on a fold with no layer order, though it cannot turn on there', () => {
    const pose = vi.fn();
    const on = toggle({ seeThrough: true, render: { ...FLAT, spread: SPREAD } }, pose);
    expect(on).toMatchObject({ pressed: true, disabled: false });
    on.run();
    expect(pose.mock.calls).toEqual([['spread-layers']]);
  });

  it('holds every choice while a capture runs, on a read-only diagram, and on a picture with no layers', () => {
    const deps = verbs();
    const controls = controlsWith(deps);
    for (const spread of [SPREAD, AFFINE]) {
      const build = (state: Partial<DiagramLinkedPoseState>) =>
        controls({ render: { ...FLAT, spread }, ...state })!;
      const choices = (built: ReturnType<typeof build>) => [
        ...built.kinds,
        ...built.directions,
        ...built.keeps,
      ];
      for (const choice of choices(build({ busy: true }))) {
        expect(choice).toMatchObject({
          waiting: true,
          disabled: false,
          hint: 'Its picture is being captured',
        });
      }
      expect(build({ readOnly: true })).toMatchObject({
        disabled: true,
        hint: 'This diagram was made with a newer Ori Studio and opens read-only',
      });
      for (const choice of choices(build({ seeThrough: true })))
        expect(choice).toMatchObject({ disabled: true, waiting: false });
      for (const state of [{ busy: true }, { readOnly: true }, { seeThrough: true }]) {
        for (const choice of choices(build(state))) choice.run();
      }
    }
    expect(deps.kind).not.toHaveBeenCalled();
    expect(deps.direction).not.toHaveBeenCalled();
    expect(deps.keep).not.toHaveBeenCalled();
  });
});
