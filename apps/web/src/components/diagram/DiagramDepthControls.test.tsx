import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PicturePoint } from '../../diagram/annotate/annotationModel';
import {
  createDiagram,
  type DiagramCpRender,
  type KnownDiagramAnnotation,
} from '../../diagram/document/diagramDocument';
import { storedSceneJson } from '../../diagram/document/diagramFile';
import { cpStep, scenePicture, stepsIn } from '../../diagram/document/diagramSteps.fixtures';
import { face, sceneOf } from '../../lib/paper/paperScene.fixtures';
import type { ScenePoint } from '../../lib/paper/paperScene';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { TooltipProvider } from '../ui/Tooltip';
import { DiagramDepthControls } from './DiagramDepthControls';

const tracked = vi.hoisted(() => ({ behind: vi.fn(), styled: vi.fn(), acted: vi.fn() }));
vi.mock('../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics')>()),
  trackDiagramAnnotationBehind: tracked.behind,
  trackDiagramMarkStyled: tracked.styled,
  trackDiagramMarksActedOn: tracked.acted,
}));

/**
 * A mark's place in the folds, bound to the store: how deep it goes at each
 * end, and on a fold, white or solid arrow how it is drawn there; the rows
 * found by role and name as a person reads them.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FLAT: DiagramCpRender = { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 };

const rect = (x0: number, y0: number, x1: number, y1: number): ScenePoint[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];
/** A square sheet, a flap over the right of it, and one over that flap's right half. */
const FOLDED = {
  ...scenePicture(),
  sceneJson: storedSceneJson(
    sceneOf([
      face([rect(0, 0, 100, 100)], { face: 0 }),
      face([rect(50, 20, 90, 80)], { face: 1 }),
      face([rect(70, 30, 95, 70)], { face: 2 }),
    ])
  )!,
  key: 'scene-folded',
};

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  tracked.behind.mockClear();
  tracked.styled.mockClear();
  tracked.acted.mockClear();
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
});

const state = () => useWorkspaceStore.getState();
const marks = () => stepsIn(state().diagram!)[0]!.annotations as KnownDiagramAnnotation[];
const mark = () => marks()[0]!;

/** The section as the Layers pane mounts it, on every mark of the document's one step. */
function Section({ editable }: { editable: boolean }) {
  const step = useWorkspaceStore((store) => stepsIn(store.diagram!)[0]!);
  return (
    <DiagramDepthControls
      step={step}
      marks={step.annotations as KnownDiagramAnnotation[]}
      editable={editable}
    />
  );
}

function show(
  drawn: KnownDiagramAnnotation | KnownDiagramAnnotation[],
  { render = FLAT, editable = true }: { render?: DiagramCpRender; editable?: boolean } = {}
) {
  useWorkspaceStore.setState({
    diagram: {
      ...createDiagram({ newId: () => 'diagram-1' }),
      steps: [{ ...cpStep('step-f', render, FOLDED), annotations: [drawn].flat() }],
    },
  });
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <Section editable={editable} />
      </TooltipProvider>
    )
  );
}

const field = (name: string) =>
  host!.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`);
const step = (name: string) =>
  host!.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
const press = (name: string) => act(() => step(name).click());
function type(name: string, value: string) {
  act(() => {
    field(name)!.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
      field(name),
      value
    );
    field(name)!.dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() => field(name)!.blur());
}
const look = (name: string) =>
  [...host!.querySelectorAll<HTMLButtonElement>('[role="group"][aria-label="Behind"] button')].find(
    (button) => button.textContent === name
  );
/** What a row says under its label, there to be read. */
const why = (name: string) =>
  field(name)!.closest('[data-field-row]')!.querySelector('[data-field-note="reason"]')
    ?.textContent;
const undoSteps = () => state().diagramHistory.past.length;

const arrow = (rest: Partial<KnownDiagramAnnotation> = {}): KnownDiagramAnnotation => ({
  id: 'a-1',
  kind: 'valley-arrow',
  from: [0.1, 0.5],
  to: [0.8, 0.5],
  bend: 0.02,
  ...rest,
});
/** One along the same line, drawn as a band. */
const white = (rest: Partial<KnownDiagramAnnotation> = {}): KnownDiagramAnnotation => ({
  id: 'w-1',
  kind: 'white-arrow',
  from: [0.1, 0.5],
  to: [0.8, 0.5],
  path: [{ at: [0.1, 0.5] }, { at: [0.8, 0.5] }],
  width: 'regular',
  tail: 'pointed',
  ...rest,
});

describe('an arrow’s Depths', () => {
  it('count the flaps each end goes under, from 0 in front of them all, one undo step a change', () => {
    show(arrow());
    expect([field('Tail Depth')!.value, field('Tip Depth')!.value]).toEqual(['0', '0']);
    const past = undoSteps();
    press('Increase Tip Depth');
    expect(mark().under).toEqual({ to: 1 });
    expect(undoSteps()).toBe(past + 1);
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Change depth');
    press('Increase Tip Depth');
    press('Increase Tip Depth');
    expect(mark().under).toEqual({ to: 3 });
    // The front flap, the one under it, and the sheet from the fold line: no deeper.
    press('Increase Tip Depth');
    expect(mark().under).toEqual({ to: 3 });
    expect(undoSteps()).toBe(past + 3);
    press('Increase Tail Depth');
    expect(mark().under).toEqual({ from: 1, to: 3 });
    expect([field('Tail Depth')!.value, field('Tip Depth')!.value]).toEqual(['1', '3']);
  });

  it('are a white arrow’s and a solid one’s too, through the same flaps', () => {
    for (const [mine, name] of [
      [white(), 'white_arrow'],
      [white({ fill: 'black', tail: 'square' }), 'solid_arrow'],
    ] as const) {
      show(mine);
      expect([field('Tail Depth')!.value, field('Tip Depth')!.value]).toEqual(['0', '0']);
      for (const deep of [1, 2, 3, 3]) {
        press('Increase Tip Depth');
        expect(mark()).toEqual({ ...mine, under: { to: deep } });
      }
      press('Increase Tail Depth');
      act(() => look('Hidden')!.click());
      expect(mark().under).toEqual({ from: 1, to: 3, hidden: true });
      expect(tracked.behind.mock.calls).toEqual([[name, 'tip', '1']]);
      expect(tracked.styled.mock.calls).toEqual([[name, 'behind_look', 'hidden']]);
      press('Decrease Tail Depth');
      for (let i = 0; i < 3; i += 1) press('Decrease Tip Depth');
      expect(mark()).toEqual(mine);
      act(() => root!.unmount());
      host!.remove();
      tracked.behind.mockClear();
      tracked.styled.mockClear();
    }
  });

  it('are counted once, when the arrow first goes under, by the end that did', () => {
    show(arrow());
    press('Increase Tip Depth');
    press('Increase Tip Depth');
    press('Increase Tail Depth');
    expect(tracked.behind.mock.calls).toEqual([['valley_arrow', 'tip', '1']]);
  });

  it('keep an end’s row where it has nothing to go under, at 0 and saying why', () => {
    // Its tail off the paper, over nothing.
    show(arrow({ from: [-0.4, 0.5], to: [0.2, 0.5] }));
    expect(field('Tail Depth')!.disabled).toBe(true);
    expect(field('Tail Depth')!.value).toBe('0');
    expect(why('Tail Depth')).toBe('Nothing lies over it here');
    expect(field('Tip Depth')!.disabled).toBe(false);
    expect(why('Tip Depth')).toBeUndefined();
  });

  it('show the deepest there is for a Depth set deeper, and keep the one set until it is changed', () => {
    show(arrow({ under: { to: 9 } }));
    expect(field('Tip Depth')!.value).toBe('3');
    act(() => field('Tip Depth')!.focus());
    act(() => field('Tip Depth')!.blur());
    expect(mark().under).toEqual({ to: 9 });
    press('Decrease Tip Depth');
    expect(mark().under).toEqual({ to: 2 });
  });

  it('keep one set deeper than its end goes while the other end, or how the arrow is drawn, is changed', () => {
    show(arrow({ under: { to: 9 } }));
    press('Increase Tail Depth');
    expect(mark().under).toEqual({ from: 1, to: 9 });
    act(() => look('Hidden')!.click());
    expect(mark().under).toEqual({ from: 1, to: 9, hidden: true });
  });

  it('are those that draw a mark saved with its ends behind a flap most nearly, and take its place when changed', () => {
    show(arrow({ behind: { to: 1 } }));
    expect([field('Tail Depth')!.value, field('Tip Depth')!.value]).toEqual(['0', '1']);
    expect(mark().behind).toEqual({ to: 1 });
    press('Increase Tail Depth');
    expect(mark()).toEqual(arrow({ under: { from: 1, to: 1 } }));
  });

  it('can put a mark saved behind a flap in front, even where it is dotted less than a Depth hides', () => {
    const line: KnownDiagramAnnotation = {
      id: 'l-1',
      kind: 'valley-line',
      from: [-0.3, 0.1],
      to: [0.004, 0.1],
    };
    show({ ...line, behind: { to: 1 } });
    expect(field('Depth')!.value).toBe('1');
    press('Decrease Depth');
    expect(mark()).toEqual(line);
    expect(field('Depth')!.disabled).toBe(true);
  });

  it('say an end has nothing over it before and after another is changed, so no row moves under the pointer', () => {
    // Saved with its tail behind, which leaves the paper at once: shown at 1, though no Depth takes it.
    show(arrow({ from: [0.001, 0.9], to: [0.6, 0.5], bend: 0.45, behind: { from: 1 } }));
    expect(field('Tail Depth')!.value).toBe('1');
    expect(field('Tail Depth')!.disabled).toBe(false);
    expect([why('Tail Depth'), why('Tip Depth')]).toEqual(['Nothing lies over it here', undefined]);
    press('Increase Tip Depth');
    expect(field('Tail Depth')!.value).toBe('0');
    expect(field('Tail Depth')!.disabled).toBe(true);
    expect([why('Tail Depth'), why('Tip Depth')]).toEqual(['Nothing lies over it here', undefined]);
  });

  it('cannot be changed on a step that cannot be edited', () => {
    show(arrow({ under: { to: 1 } }), { editable: false });
    expect(field('Tail Depth')!.disabled).toBe(true);
    expect(field('Tip Depth')!.disabled).toBe(true);
    expect(look('Hidden')!.disabled).toBe(true);
  });
});

describe('how a fold arrow is drawn where it is under the paper', () => {
  it.each(['valley-arrow', 'mountain-arrow', 'fold-unfold-arrow'] as const)(
    'is chosen on a %s once an end is under, dotted to begin with, and goes with the last end',
    (kind) => {
      show(arrow({ kind }));
      expect(look('Dotted')).toBeUndefined();
      press('Increase Tip Depth');
      expect(look('Dotted')!.getAttribute('aria-pressed')).toBe('true');
      const past = undoSteps();
      act(() => look('Hidden')!.click());
      expect(mark().under).toEqual({ to: 1, hidden: true });
      expect(undoSteps()).toBe(past + 1);
      // Pressed again, nothing changes and nothing is counted.
      act(() => look('Hidden')!.click());
      expect(undoSteps()).toBe(past + 1);
      expect(tracked.styled.mock.calls).toEqual([
        [`${kind.replaceAll('-', '_')}`, 'behind_look', 'hidden'],
      ]);
      // Kept as the arrow goes deeper, and gone once it is in front.
      press('Increase Tail Depth');
      expect(mark().under).toEqual({ from: 1, to: 1, hidden: true });
      press('Decrease Tail Depth');
      press('Decrease Tip Depth');
      expect(mark()).toEqual(arrow({ kind }));
      expect(look('Dotted')).toBeUndefined();
    }
  );

  it('is dotted again with Dotted', () => {
    show(arrow({ under: { to: 1, hidden: true } }));
    act(() => look('Dotted')!.click());
    expect(mark().under).toEqual({ to: 1 });
    expect(tracked.styled.mock.calls).toEqual([['valley_arrow', 'behind_look', 'dotted']]);
  });
});

describe('the Depth of any other mark', () => {
  it('is a pleat arrow’s two, always dotted', () => {
    show(arrow({ kind: 'pleat-arrow' }));
    press('Increase Tip Depth');
    expect(mark().under).toEqual({ to: 1 });
    expect(look('Dotted')).toBeUndefined();
  });

  it.each([
    ['valley-line', [0.1, 0.5], [0.8, 0.5], { ownPen: true }],
    ['mountain-line', [0.1, 0.5], [0.8, 0.5], { ownPen: true }],
    ['solid-line', [0.1, 0.5], [0.8, 0.5], {}],
    ['circle', [0.8, 0.5], [0.8, 0.5], {}],
  ] as [KnownDiagramAnnotation['kind'], PicturePoint, PicturePoint, object][])(
    'is one for the whole of a %s, always dotted, a fold line’s dots in its own pen',
    (kind, from, to, pen) => {
      show({ id: 'm-1', kind, from, to });
      expect(field('Tail Depth')).toBeNull();
      press('Increase Depth');
      expect(mark().under).toEqual({ from: 1, ...pen });
      expect(tracked.behind.mock.calls).toEqual([[kind.replaceAll('-', '_'), 'whole', '1']]);
      expect(look('Dotted')).toBeUndefined();
    }
  );

  it('gives a line saved with its dots in the edges’ pen its own once it is changed, not before', () => {
    const line: KnownDiagramAnnotation = {
      id: 'l-1',
      kind: 'valley-line',
      from: [0.1, 0.5],
      to: [0.8, 0.5],
      under: { from: 1 },
    };
    show(line);
    expect(field('Depth')!.value).toBe('1');
    act(() => field('Depth')!.focus());
    act(() => field('Depth')!.blur());
    expect(mark()).toEqual(line);
    press('Increase Depth');
    expect(mark().under).toEqual({ from: 2, ownPen: true });
  });

  it('is none for a mark that lies on no layer', () => {
    show({ id: 'l-1', kind: 'label', from: [0.5, 0.5], to: [0.5, 0.5], text: 'A' });
    expect(host!.textContent).toBe('');
  });

  it('is one line saying why on a picture that knows no flaps', () => {
    show(arrow(), { render: { mode: 'crease-pattern', rotationDeg: 0 } });
    expect(host!.textContent).toBe('In the foldsOnly a folded picture knows its flaps.');
    expect(field('Tip Depth')).toBeNull();
  });
});

describe('the Depths of several marks', () => {
  /** Ends under both flaps, and under the wider alone. */
  const deep = arrow({ id: 'deep' });
  const shallow = arrow({ id: 'shallow', to: [0.6, 0.5] });

  it('hold each to what lies over it, as one undo step, counted once for them all', () => {
    show([deep, shallow]);
    expect([field('Tail Depth')!.value, field('Tip Depth')!.value]).toEqual(['0', '0']);
    const past = undoSteps();
    type('Tip Depth', '3');
    expect(marks().map(({ under }) => under)).toEqual([{ to: 3 }, { to: 2 }]);
    expect(undoSteps()).toBe(past + 1);
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Change depth');
    expect([field('Tip Depth')!.value, field('Tip Depth')!.placeholder]).toEqual(['', 'Mixed']);
    expect(tracked.acted.mock.calls).toEqual([['style', 2, 'pane']]);
    expect(tracked.behind).not.toHaveBeenCalled();
    // As deep as each goes: no further, and back a flap each.
    expect(step('Increase Tip Depth').disabled).toBe(true);
    press('Decrease Tip Depth');
    expect(marks().map(({ under }) => under)).toEqual([{ to: 2 }, { to: 1 }]);
    expect(step('Increase Tip Depth').disabled).toBe(false);
  });

  it('are an arrow’s two where every one has two, and a line’s one where every one has one', () => {
    const line = (id: string, kind: KnownDiagramAnnotation['kind']): KnownDiagramAnnotation => ({
      id,
      kind,
      from: [0.1, 0.5],
      to: [0.8, 0.5],
    });
    show([line('v', 'valley-line'), line('m', 'mountain-line')]);
    press('Increase Depth');
    const own = { from: 1, ownPen: true };
    expect(marks().map(({ under }) => under)).toEqual([own, own]);
    act(() => root?.unmount());
    host?.remove();
    // A line has no tip to set, and an arrow no one Depth for all of it.
    show([line('v', 'valley-line'), deep]);
    expect(host!.textContent).toBe('');
  });

  it('are shared by a fold arrow and a white one, Behind with them', () => {
    show([deep, white()]);
    press('Increase Tip Depth');
    act(() => look('Hidden')!.click());
    const under = { to: 1, hidden: true };
    expect(marks()).toEqual([
      { ...deep, under },
      { ...white(), under },
    ]);
  });

  it('say nothing lies over them only where nothing lies over any', () => {
    const off = (id: string) => arrow({ id, from: [-0.4, 0.5], to: [0.2, 0.5] });
    show([off('a'), off('b')]);
    expect(why('Tail Depth')).toBe('Nothing lies over them here');
    expect(field('Tail Depth')!.disabled).toBe(true);
    act(() => root?.unmount());
    host?.remove();
    show([off('a'), deep]);
    expect(why('Tail Depth')).toBeUndefined();
    expect(field('Tail Depth')!.disabled).toBe(false);
  });

  it('offer Behind where every one is an arrow under a flap, nothing chosen while they differ', () => {
    show([
      arrow({ id: 'a', under: { to: 1, hidden: true } }),
      arrow({ id: 'b', kind: 'mountain-arrow', under: { to: 1 } }),
    ]);
    const chosen = () =>
      ['Dotted', 'Hidden'].filter((name) => look(name)!.getAttribute('aria-pressed') === 'true');
    expect(chosen()).toEqual([]);
    act(() => look('Hidden')!.click());
    expect(marks().map(({ under }) => under)).toEqual([
      { to: 1, hidden: true },
      { to: 1, hidden: true },
    ]);
    expect(chosen()).toEqual(['Hidden']);
    expect(tracked.acted.mock.calls).toEqual([['style', 2, 'pane']]);
    expect(tracked.styled).not.toHaveBeenCalled();
    act(() => root?.unmount());
    host?.remove();
    // One of them in front draws nothing behind.
    show([arrow({ id: 'a', under: { to: 1 } }), arrow({ id: 'b' })]);
    expect(look('Dotted')).toBeUndefined();
  });
});
