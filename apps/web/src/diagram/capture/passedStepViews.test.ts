import { describe, expect, it, vi } from 'vitest';
import type { PaperLight } from '../../lib/paper/paperStyle';
import type { TurnKind } from '../../lib/steps/turn';
import { DEFAULT_FOLDED_3D_CAMERA } from '../../paper3d/folded3dCamera';
import {
  createDiagram,
  createStep,
  createTurn,
  DEFAULT_SIMULATED_VIEW,
  type DiagramCpRender,
  type DiagramDocument,
  type DiagramEntry,
  type DiagramStep,
} from '../document/diagramDocument';
import {
  cpStep,
  foldStepStep,
  referencesStep,
  scenePicture,
} from '../document/diagramSteps.fixtures';
import {
  bookFold,
  posed,
  storedFaces,
  turned,
  type Face,
  type Point,
} from './flatPaper.testSupport';
import { flatPageOf } from './poseCarry';
import { passedStepViews, type PassedStepView, type PassedStepViews } from './passedStepViews';
import { FLAT_SHEET, flapUp, simulatedPaper } from './simulatedPaper.testSupport';
import { cardsBetween } from './stepCards';
import { carriedStepView } from './stepViewCarry';
import type { SpatialPaperMap } from './spatialPoseCarry';
import type { StepViewNow } from './stepViewModels';
import { walkedAtOnce } from './stepViewWalk';

type Side = 'front' | 'back';
type Flat = Extract<DiagramCpRender, { mode: 'folded-flat' }>;

const flat = (side: Side, rotationDeg: number, extra: Partial<Flat> = {}): Flat => ({
  mode: 'folded-flat',
  side,
  rotationDeg,
  foldCase: 1,
  ...extra,
});

/** A linked step holding `faces`, shown at `side` and `degrees`, its picture keeping them as a capture does. */
function flatStep(
  id: string,
  faces: Face[],
  side: Side,
  degrees: number,
  extra: Partial<Flat> = {}
): DiagramStep {
  return cpStep(id, flat(side, degrees, extra), {
    ...scenePicture(`scene-${id}`),
    paperFaces: JSON.stringify(storedFaces(faces, posed(side, degrees))),
  });
}

/**
 * A sheet in four strips, each turned its own way by the fold: strips turned
 * alike share a view, so how many are says how much of the paper lines up.
 */
function strips(...degrees: number[]): Face[] {
  return degrees.map((turn, index): Face => {
    const [from, to] = [-50 + index * 25, -25 + index * 25];
    const paper: Point[] = [
      [from, -50],
      [to, -50],
      [to, 50],
      [from, 50],
    ];
    return { paper, place: turned(turn) };
  });
}

const over = (id: string): DiagramEntry =>
  createTurn({ kind: 'turn-over', axis: 'vertical' }, () => id);
const quarter = (id: string): DiagramEntry =>
  createTurn({ kind: 'rotate', rotate: { amount: 'quarter', direction: 'cw' } }, () => id);
const newerCard = (id: string): DiagramEntry => ({ ...over(id), unknown: { kind: 'spin' } });

const diagram = (...steps: DiagramEntry[]): DiagramDocument => ({
  ...createDiagram({ newId: () => 'diagram-1' }),
  steps,
});

/** Each step read as the app reads it with no fold: a flat one's page, a crease pattern's render; a simulated one's paper, as a press puts it back, flat. */
function readNow(step: DiagramStep): StepViewNow {
  const source = step.source;
  if (source?.kind !== 'cp' && source?.kind !== 'fold-step') return { status: 'unread' };
  const { render } = source;
  if (render.mode === 'crease-pattern')
    return { status: 'read', end: { render, model: { mode: 'crease-pattern' } } };
  if (render.mode === 'simulated')
    return {
      status: 'read',
      end: { render, model: { mode: 'simulated', paper: simulatedPaper(FLAT_SHEET) } },
    };
  if (render.mode === 'folded-3d') return { status: 'on-press' };
  const page = flatPageOf(step);
  if (page === 'no-faces') return { status: 'needs-refresh' };
  if (typeof page === 'string') return { status: 'unread' };
  return { status: 'read', end: { render, model: { mode: 'folded-flat', page } } };
}

function passed(
  document: DiagramDocument,
  sourceId: string,
  asked: readonly string[],
  read: (step: DiagramStep) => StepViewNow = readNow
): PassedStepViews {
  return walkedAtOnce(passedStepViews(document, sourceId, new Set(asked)), read);
}

/** What each step asked for gets, by its id: its turn and side, or why it is left. */
function gets(
  document: DiagramDocument,
  sourceId: string,
  asked: readonly string[]
): Record<string, string> {
  const result = passed(document, sourceId, asked);
  if (result.status !== 'passed') throw new Error(result.status);
  return Object.fromEntries([...result.views].map(([id, view]) => [id, said(view)]));
}

function said(view: PassedStepView): string {
  if (view.kind !== 'view') return view.kind === 'left' ? view.why : view.kind;
  const { render } = view;
  if (render.mode !== 'folded-flat' && render.mode !== 'crease-pattern') return render.mode;
  return `${render.side ?? 'front'} ${render.rotationDeg}${view.same ? ' already' : ''}`;
}

describe('a view passed along flat steps', () => {
  // Each step turns one more strip than the step before: neighbours share three quarters, the ends none.
  const run = [
    strips(0, 0, 0, 0),
    strips(10, 0, 0, 0),
    strips(10, 20, 0, 0),
    strips(10, 20, 30, 0),
    strips(10, 20, 30, 40),
  ];
  const document = diagram(
    ...run.map((faces, index) => flatStep(`s${index}`, faces, 'front', index === 0 ? 30 : 0))
  );

  it('reaches a step whose paper shares too little with the source’s, through the steps between', () => {
    const end = (id: string) => {
      const now = readNow(document.steps.find((step) => step.id === id) as DiagramStep);
      if (now.status !== 'read') throw new Error(id);
      return now.end;
    };
    expect(carriedStepView(end('s0'), end('s4'), [])).toMatchObject({
      status: 'not-carried',
      why: 'too-little-kept',
    });
    expect(gets(document, 's0', ['s4'])).toEqual({ s4: 'front 30' });
  });

  it('gives a step the same view whichever others are asked for', () => {
    const all = gets(document, 's0', ['s1', 's2', 's3', 's4']);
    expect(all).toEqual({ s1: 'front 30', s2: 'front 30', s3: 'front 30', s4: 'front 30' });
    for (const id of ['s1', 's2', 's3', 's4']) expect(gets(document, 's0', [id])[id]).toBe(all[id]);
  });

  it('goes to the steps before the source too, each from the one after it', () => {
    expect(gets(document, 's4', ['s0', 's3'])).toEqual({ s0: 'front 0', s3: 'front 0 already' });
    const turnedEnd = diagram(
      ...run.map((faces, index) => flatStep(`s${index}`, faces, 'front', index === 4 ? 75 : 0))
    );
    expect(gets(turnedEnd, 's4', ['s0', 's1', 's2', 's3'])).toEqual({
      s0: 'front 75',
      s1: 'front 75',
      s2: 'front 75',
      s3: 'front 75',
    });
    expect(gets(turnedEnd, 's2', ['s0', 's4'])).toEqual({ s0: 'front 0 already', s4: 'front 0' });
  });

  it('gives what Previous step and Apply, pressed down the run, give', () => {
    let steps = document.steps as DiagramStep[];
    for (let index = 1; index < steps.length; index += 1) {
      const [before, step] = [readNow(steps[index - 1]!), readNow(steps[index]!)];
      if (before.status !== 'read' || step.status !== 'read') throw new Error('unread');
      const carried = carriedStepView(before.end, step.end, []);
      if (carried.status !== 'carried' || carried.render.mode !== 'folded-flat')
        throw new Error('not carried');
      const { side, rotationDeg } = carried.render;
      const applied = flatStep(steps[index]!.id, run[index]!, side, rotationDeg);
      steps = steps.map((each, at) => (at === index ? applied : each));
    }
    const pressed = Object.fromEntries(
      steps.slice(1).map((step) => {
        const render = (step.source as { render: Flat }).render;
        return [step.id, `${render.side} ${render.rotationDeg}`];
      })
    );
    expect(gets(document, 's0', ['s1', 's2', 's3', 's4'])).toEqual(pressed);
  });

  it('turns the side and the angle by the cards on the way, there and back', () => {
    const cards = diagram(
      flatStep('a', bookFold('left'), 'front', 30),
      over('over'),
      flatStep('b', bookFold('left'), 'front', 0),
      quarter('quarter'),
      flatStep('c', bookFold('left'), 'front', 0)
    );
    expect(gets(cards, 'a', ['b', 'c'])).toEqual({ b: 'back 330', c: 'back 60' });
    // The same cards undone: `c` on the front at 0° comes from `b` a quarter back.
    expect(gets(cards, 'c', ['a', 'b'])).toEqual({ a: 'back 90', b: 'front 270' });
  });

  it('counts the cards met since the last step that had the view, past the steps passed over', () => {
    const past = diagram(
      flatStep('a', bookFold('left'), 'front', 30),
      quarter('q1'),
      cpStep('pattern'),
      quarter('q2'),
      flatStep('b', bookFold('left'), 'front', 0)
    );
    expect(gets(past, 'a', ['pattern', 'b'])).toEqual({
      pattern: 'shown-another-way',
      b: 'front 210',
    });
  });

  it('takes the source’s layer spread along, through steps that keep their own', () => {
    const spread = { kind: 'depth' as const, amount: 0.05, toward: 'down' as const };
    const other = { kind: 'depth' as const, amount: 0.2, toward: 'up' as const };
    const spreads = diagram(
      flatStep('a', bookFold('left'), 'front', 30, { spread }),
      flatStep('b', bookFold('left'), 'front', 30, { spread: other }),
      flatStep('c', bookFold('left'), 'front', 30)
    );
    const result = passed(spreads, 'a', ['c']);
    expect(result.status === 'passed' && result.views.get('c')).toMatchObject({
      kind: 'view',
      render: { rotationDeg: 30, spread },
      same: false,
      // Not drawn lit: its own light stays.
      light: undefined,
    });
  });

  it('says which show it already', () => {
    const same = diagram(
      flatStep('a', bookFold('left'), 'back', 45),
      flatStep('b', bookFold('left'), 'back', 45),
      flatStep('c', bookFold('left'), 'back', 46)
    );
    expect(gets(same, 'a', ['b', 'c'])).toEqual({ b: 'back 45 already', c: 'back 45' });
  });
});

describe('the steps a view passes over', () => {
  const book = (id: string, degrees = 0) => flatStep(id, bookFold('left'), 'front', degrees);

  it('leaves a step shown another way, whatever it is, and goes on past it', () => {
    const others: DiagramStep[] = [
      cpStep('pattern'),
      cpStep('spatial', { mode: 'folded-3d', camera: DEFAULT_FOLDED_3D_CAMERA, side: 'front' }),
      cpStep('simulated', { mode: 'simulated', foldPercent: 50, view: DEFAULT_SIMULATED_VIEW }),
      cpStep('defox', { mode: 'defox', snapshot: 'snap' }),
      createStep(() => 'empty'),
      referencesStep('references'),
      { ...book('newer'), unknown: { later: true } },
      // A flat fold in Perspective shows its paper by its camera: no flat view is its.
      flatStep('perspective', bookFold('left'), 'front', 0, {
        spread: { kind: 'connected', version: 1, amount: 0.05, reveal: 'left' } as never,
        presentation: {
          kind: 'perspective',
          camera: DEFAULT_FOLDED_3D_CAMERA,
          orderSide: 'front',
        },
      }),
    ];
    const document = diagram(book('a', 30), ...others, book('b'));
    const views = gets(document, 'a', [...others.map(({ id }) => id), 'b']);
    for (const { id } of others) expect(views[id], id).toBe('shown-another-way');
    expect(views.b).toBe('front 30');
  });

  it('leaves a step it shares too little paper with, and one of another size, and goes on past them', () => {
    const big = bookFold('left').map((face) => ({
      ...face,
      paper: face.paper.map(([x, y]): Point => [x * 2, y * 2]),
    }));
    const document = diagram(
      flatStep('a', strips(0, 0, 0, 0), 'front', 30),
      flatStep('scattered', strips(10, 20, 30, 40), 'front', 0),
      flatStep('big', big, 'front', 0),
      flatStep('b', strips(0, 0, 0, 90), 'front', 0)
    );
    expect(gets(document, 'a', ['scattered', 'big', 'b'])).toEqual({
      scattered: 'too-little-kept',
      big: 'paper-size',
      b: 'front 30',
    });
  });

  it('leaves a step whose paper it cannot read, saying why, and goes on past it', () => {
    const document = diagram(
      book('a', 30),
      cpStep('no-faces', flat('front', 0)),
      cpStep('unread', flat('front', 0)),
      book('b')
    );
    const result = passed(document, 'a', ['no-faces', 'unread', 'b'], (step) =>
      step.id === 'unread' ? { status: 'unread' } : readNow(step)
    );
    if (result.status !== 'passed') throw new Error(result.status);
    expect([...result.views].map(([id, view]) => [id, said(view)])).toEqual([
      ['no-faces', 'needs-refresh'],
      ['unread', 'unread'],
      ['b', 'front 30'],
    ]);
  });

  it('gives nothing past a newer build’s card, either way', () => {
    const document = diagram(
      book('a'),
      newerCard('n1'),
      book('b'),
      book('c', 30),
      book('d'),
      newerCard('n2'),
      book('e'),
      cpStep('pattern')
    );
    expect(gets(document, 'c', ['a', 'b', 'd', 'e', 'pattern'])).toEqual({
      a: 'past-newer-card',
      b: 'front 30',
      d: 'front 30',
      e: 'past-newer-card',
      pattern: 'shown-another-way',
    });
  });

  it('never gives the source its own view, asked for or not', () => {
    const document = diagram(book('a', 30), book('b'));
    expect(gets(document, 'a', ['a', 'b'])).toEqual({ b: 'front 30' });
  });
});

describe('crease patterns', () => {
  const pattern = (id: string, rotationDeg: number, extra: object = {}) =>
    cpStep(id, { mode: 'crease-pattern', rotationDeg, ...extra });

  it('take the view straight from the source, asked for alone', () => {
    // Turned over twice: straight, the source's own back; through `b`, which is drawn over, `c`'s colour.
    const document = diagram(
      pattern('a', 30, { side: 'back' }),
      over('o1'),
      pattern('b', 0),
      over('o2'),
      pattern('c', 0)
    );
    const read: string[] = [];
    const result = passed(document, 'a', ['c'], (step) => {
      read.push(step.id);
      return readNow(step);
    });
    expect(result).toMatchObject({ status: 'passed' });
    expect(gets(document, 'a', ['c'])).toEqual({ c: 'back 30' });
    expect(gets(document, 'a', ['b', 'c'])).toEqual({ b: 'back 330', c: 'back 30' });
    expect(read).toEqual(['a', 'c']);
  });
});

describe('simulated steps', () => {
  const LIGHT: PaperLight = { enabled: true, azimuth: 10, elevation: 45, strength: 0.5 };
  const simulated = (id: string, yaw: number, foldPercent = 50) =>
    cpStep(id, { mode: 'simulated', foldPercent, view: { yaw, pitch: -0.5, zoom: 1 + yaw } });

  it('take the camera and the source’s light straight from the source, reading no step between', () => {
    const document = diagram(
      { ...simulated('a', 1), light: LIGHT },
      simulated('b', 0, 0),
      flatStep('flat', bookFold('left'), 'front', 0),
      simulated('c', 1, 90),
      { ...simulated('d', 1), light: LIGHT }
    );
    const read: string[] = [];
    const result = passed(document, 'a', ['c', 'd'], (step) => {
      read.push(step.id);
      return readNow(step);
    });
    if (result.status !== 'passed') throw new Error(result.status);
    // Turned so already, but in the diagram's light: the light is given.
    expect(result.views.get('c')).toEqual({
      kind: 'view',
      render: { mode: 'simulated', foldPercent: 90, view: { yaw: 1, pitch: -0.5, zoom: 2 } },
      light: LIGHT,
      same: false,
    });
    expect(result.views.get('d')).toMatchObject({ kind: 'view', same: true });
    expect(read).toEqual(['a', 'c', 'd']);
    // Its own zoom and fold % stay.
    const onto = passed(document, 'a', ['b']);
    expect(onto.status === 'passed' && onto.views.get('b')).toMatchObject({
      render: { foldPercent: 0, view: { yaw: 1, pitch: -0.5, zoom: 1 } },
      same: false,
    });
  });

  it('are left when only Pose has their model, and the next one still takes the view', () => {
    const document = diagram(simulated('a', 1), simulated('old', 0), simulated('b', 0));
    const result = passed(document, 'a', ['old', 'b'], (step) =>
      step.id === 'old' ? { status: 'needs-pose' } : readNow(step)
    );
    if (result.status !== 'passed') throw new Error(result.status);
    expect(result.views.get('old')).toEqual({ kind: 'left', why: 'needs-pose' });
    expect(result.views.get('b')).toMatchObject({ kind: 'view', render: { view: { yaw: 1 } } });
  });

  it('get nothing from one only Pose has the model of, which says so', () => {
    const document = diagram(simulated('old', 1), simulated('b', 0));
    const read: string[] = [];
    const result = passed(document, 'old', ['b'], (step) => {
      read.push(step.id);
      return step.id === 'old' ? { status: 'needs-pose' } : readNow(step);
    });
    expect(result).toEqual({ status: 'needs-pose' });
    expect(read).toEqual(['old']);
  });

  it('are left to the press where their model is read on one alone, and one of other paper is left', () => {
    const document = diagram(simulated('a', 1), simulated('b', 0), simulated('c', 0));
    const ahead = passed(document, 'a', ['b', 'c'], () => ({ status: 'on-press' }));
    if (ahead.status !== 'passed') throw new Error(ahead.status);
    expect([...ahead.views.values()]).toEqual([{ kind: 'on-press' }, { kind: 'on-press' }]);
    // Each against the source, whatever the one between them came to.
    const paper = {
      b: simulatedPaper(FLAT_SHEET, { width: 300 }),
      c: simulatedPaper(flapUp(0.5, 1)),
    };
    const onPress = passed(document, 'a', ['b', 'c'], (step) => {
      const now = readNow(step);
      if (now.status !== 'read' || step.id === 'a') return now;
      const model = { mode: 'simulated', paper: paper[step.id as 'b' | 'c'] } as const;
      return { status: 'read', end: { ...now.end, model } };
    });
    if (onPress.status !== 'passed') throw new Error(onPress.status);
    expect(onPress.views.get('b')).toEqual({ kind: 'left', why: 'paper-size' });
    expect(onPress.views.get('c')).toMatchObject({ kind: 'view', render: { view: { yaw: 1 } } });
  });
});

describe('3D steps', () => {
  const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1] as const;
  const SHEET: SpatialPaperMap = {
    faces: [
      {
        ring: [
          [-50, -50],
          [50, -50],
          [50, 50],
          [-50, 50],
        ],
        frame: [...IDENTITY] as never,
      },
    ],
    width: 100,
    height: 100,
  };
  const spatial = (id: string, yaw: number, kind: 'cp' | 'fold-step' = 'fold-step') => {
    const render: DiagramCpRender = {
      mode: 'folded-3d',
      camera: { yaw, pitch: -0.5, zoom: 1 + yaw },
      side: 'front',
    };
    return kind === 'cp' ? cpStep(id, render) : foldStepStep(id, { render });
  };
  const readAll = (step: DiagramStep): StepViewNow =>
    step.source?.kind === 'fold-step'
      ? {
          status: 'read',
          end: { render: step.source.render, model: { mode: 'folded-3d', spatial: SHEET } },
        }
      : readNow(step);

  it('take the camera and the source’s light, keeping their own zoom', () => {
    const light = { kind: 'off' } as unknown as PaperLight;
    const document = diagram(
      { ...spatial('a', 1), light },
      spatial('b', 0),
      { ...spatial('c', 1), light },
      spatial('d', 1)
    );
    const result = passed(document, 'a', ['b', 'c', 'd'], readAll);
    if (result.status !== 'passed') throw new Error(result.status);
    expect(result.views.get('b')).toMatchObject({
      kind: 'view',
      render: { camera: { yaw: 1, pitch: -0.5, zoom: 1 } },
      light,
      same: false,
    });
    expect(result.views.get('c')).toMatchObject({ kind: 'view', same: true });
    // The same camera in the diagram's light: the light is given.
    expect(result.views.get('d')).toMatchObject({ kind: 'view', light, same: false });
  });

  it('leave one read only by a fold to the press, and pass over it', () => {
    const document = diagram(spatial('a', 1), spatial('linked', 0, 'cp'), spatial('b', 0));
    const result = passed(document, 'a', ['linked', 'b'], readAll);
    if (result.status !== 'passed') throw new Error(result.status);
    expect(result.views.get('linked')).toEqual({ kind: 'on-press' });
    expect(result.views.get('b')).toMatchObject({ kind: 'view' });
  });

  it('are the press’s to tell when the source itself is read only by a fold, and no others are read', () => {
    const newer = createTurn({ kind: 'turn-over', axis: 'vertical' }, () => 'newer');
    const document = diagram(
      spatial('a', 1),
      spatial('linked', 0, 'cp'),
      flatStep('flat', bookFold('left'), 'front', 0),
      spatial('b', 0),
      { ...newer, unknown: { kind: 'spin' } },
      spatial('c', 0)
    );
    const read = vi.fn(readAll);
    const result = passed(document, 'linked', ['a', 'flat', 'b', 'c'], read);
    expect(result).toEqual({
      status: 'passed',
      views: new Map([
        ['flat', { kind: 'left', why: 'shown-another-way' }],
        ['b', { kind: 'on-press' }],
        ['c', { kind: 'left', why: 'past-newer-card' }],
        ['a', { kind: 'on-press' }],
      ]),
    });
    expect(read.mock.calls.map(([step]) => step.id)).toEqual(['linked']);
  });
});

describe('a walk', () => {
  const book = (id: string, degrees = 0) => flatStep(id, bookFold('left'), 'front', degrees);
  const document = diagram(book('a'), book('b'), book('c', 30), book('d'), book('e'), book('f'));

  it('reads the source, then only the steps on the way to the last one asked for', () => {
    const read: string[] = [];
    passed(document, 'c', ['b', 'e'], (step) => {
      read.push(step.id);
      return readNow(step);
    });
    expect(read).toEqual(['c', 'd', 'e', 'b']);
  });

  it('is over early once a view is enough', () => {
    const read: string[] = [];
    const changes = (view: PassedStepView) => view.kind === 'view' && !view.same;
    const result = walkedAtOnce(
      passedStepViews(document, 'c', new Set(['a', 'd', 'f']), changes),
      (step) => {
        read.push(step.id);
        return readNow(step);
      }
    );
    expect(result.status === 'passed' && [...result.views.keys()]).toEqual(['d']);
    expect(read).toEqual(['c', 'd']);
  });

  it('has nothing to pass along from a step with no view, one it cannot read, or one that is gone', () => {
    const mixed = diagram(
      createStep(() => 'empty'),
      cpStep('no-faces', flat('front', 0)),
      book('b')
    );
    for (const id of ['empty', 'no-faces', 'gone'])
      expect(passed(mixed, id, ['b']), id).toEqual({ status: 'unread' });
  });

  it('applies the cards `cardsBetween` finds, over a run of them', () => {
    const cards = diagram(book('a', 30), quarter('q1'), quarter('q2'), over('o'), book('b'));
    const between = cardsBetween(cards, 'a', 'b') as readonly TurnKind[];
    expect(between).toHaveLength(3);
    // 30° and a half turn, 210°, then over about the vertical: 150° on the back.
    expect(gets(cards, 'a', ['b'])).toEqual({ b: 'back 150' });
  });
});
