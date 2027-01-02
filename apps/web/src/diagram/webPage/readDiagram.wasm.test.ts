/**
 * Diagrams read for a page, over the real engine and the solver of Default: each
 * corner of the paper goes where the app's own picture has it, in all three
 * kinds of spread and from both sides, and so does each point of a mark where
 * the app carries marks from one spread to another. Skipped when the bridges
 * have not been built; CI builds them first.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { connectedSpreadSource } from '../../cp-workspace/folded/connectedSpreadSource';
import { foldedFlatPaperScene } from '../../cp-workspace/folded/foldedFlatScene';
import {
  facesToHold,
  SPREAD_KEEPS,
  SPREAD_KINDS,
} from '../../cp-workspace/folded/foldedLayerSpread';
import type { FoldVideoPose, FoldVideoShot } from '../../fold/video/foldVideo';
import type { FoldVideoShownPaper } from '../../fold/video/foldVideoFilm';
import i18n from '../../i18n';
import type { PaperScene } from '../../lib/paper/paperScene';
import { DEFAULT_PAPER_STYLE } from '../../lib/paper/paperStyle';
import { FOLDED_3D_CAMERA_DISTANCE_FACTOR } from '../../paper3d/folded3dFrame';
import { applyMat3 } from '../../paper3d/roomCamera';
import { pictureMove } from '../annotate/annotationCarry';
import type { PicturePoint } from '../annotate/annotationModel';
import { distanceToSegment } from '../annotate/behindFlaps';
import { CAPTURE_PX_PER_UNIT, turnClockwise } from '../capture/captureGeometry';
import {
  createDiagram,
  createStep,
  createTurn,
  isTurn,
  posedRenderOf,
  spreadStartsFor,
  type DiagramCpSource,
  type DiagramDocument,
  type DiagramEntry,
  type DiagramFlatRender,
  type DiagramFoldStepSource,
  type DiagramScenePicture,
  type DiagramStep,
} from '../document/diagramDocument';
import { foldStepSource, linkedNow } from '../document/diagramSteps.fixtures';
import { foldScenePattern, PATTERN_PER_SHEET_UNIT } from '../fold/foldStepPicture';
import { FLAT, sheetSource } from '../foldLines/foldLines.fixtures';
import { storedScene } from '../pictures/storedScene';
import { apartOf, wayOf } from '../player/layerWays';
import type { PlanePoint, RecordedDiagram, RecordedMark } from '../player/recordedDiagram';
import { drawingOf, lineAt, stageStateOf } from '../player/recordedDiagram.testSupport';
import { AS_DRAWN, StageFilm, type OpenedSteps } from '../player/stageFilm';
import {
  patternOfState,
  pictureOfState,
  type FoldedState,
} from '../recognise/foldedStates.fixtures';
import { captured } from '../recognise/patternSteps.fixtures';
import {
  flatStatesOf,
  foldedByEngine,
  foldExample,
  hasFoldEngine,
} from '../recognise/realFolds.testSupport';
import { pictureUnitIn } from '../video/diagramVideoPicturePlane';
import { diagramVideoReaders } from '../video/diagramVideoReader';
import { chooseSteps } from './chooseSteps';
import { readDiagram, type DiagramReading } from './readDiagram';
import type { SolveSpread } from './recordLayers';

const SOLVER = resolve(
  'src/generated/oristudio-layer-spread-wasm/oristudio_layer_spread_wasm_bg.wasm'
);
let solve: SolveSpread;

const camera = { yaw: 0.5, pitch: 0.7, zoom: 1 };
/** How a flat fold can be drawn with its layers open. */
const SPREADS: Record<string, Partial<DiagramFlatRender>> = {
  none: {},
  Default: { spread: { kind: 'connected', version: 1, amount: 0.5, reveal: [0.3, -0.2] } },
  'Default in perspective': {
    spread: { kind: 'connected', version: 1, amount: 0.5, reveal: [0.3, -0.2] },
    presentation: { kind: 'perspective', camera, orderSide: 'front' },
  },
  'Affine, its top still': {
    spread: { kind: 'affine', amount: 0.06, keep: 'top', skew: 0.4, axisDeg: 25 },
  },
  'Affine, its bottom still': {
    spread: { kind: 'affine', amount: 0.06, keep: 'bottom', skew: 0, axisDeg: 0 },
  },
  Depth: { spread: { kind: 'depth', amount: 0.03, toward: 'up-left' } },
};
const SEEN = {
  'from the front': { side: 'front', rotationDeg: 0 },
  'turned, from behind': { side: 'back', rotationDeg: 75 },
} as const satisfies Record<string, Partial<DiagramFlatRender>>;
/**
 * How near the paper is to where its picture has it, as a share of the sheet.
 * The solver opens one fold a little otherwise where a crease pattern has other
 * creases in it than Fold does; and a picture in perspective is of the middle of
 * its opened layers, where the video has the middle of them closed.
 */
const nearEnough = ({ spread, made }: { spread: string; made: Made }) => {
  if (spread === 'Default in perspective') return 0.06;
  return spread === 'Default' && made === 'a crease pattern' ? 0.02 : 2e-4;
};

/** What a picture is made from: a crease pattern, or a state of a sequence in Fold. */
type Made = 'a crease pattern' | 'Fold';
const WAYS = (['a crease pattern', 'Fold'] as const).flatMap((made) =>
  Object.entries(SEEN).flatMap(([seen, view]) =>
    Object.entries(SPREADS)
      // Of a crease pattern drawn in perspective nothing says how its paper lies.
      .filter(([, { presentation }]) => made === 'Fold' || !presentation)
      .map(([spread, layers]) => ({
        spread,
        seen,
        made,
        render: { ...FLAT, ...layers, ...view } as DiagramFlatRender,
      }))
  )
);

/** A state as a step shows it: how its faces are drawn, and the picture of them. */
interface DrawnState {
  step: DiagramStep;
  faces: FoldedState['scene'];
  drawn: PaperScene;
}

/** How the last picture of an example is drawn, and whether its model is turned over for that. */
interface LastPicture {
  render: DiagramFlatRender;
  isTurned?: boolean;
}

/** What each fold of an example leaves, drawn that way, and what is read of it for a page. */
async function picturesOf(
  example: string,
  made: Made,
  drawnSo: DiagramFlatRender,
  last: LastPicture = { render: drawnSo }
) {
  const sequence = foldExample(example);
  const { session, runtime } = await foldedByEngine(sequence);
  onTestFinished(() => session.dispose());
  const states = await flatStatesOf(session, sequence);
  const assets: DiagramDocument['assets'] = {};
  const pictures: DrawnState[] = [];
  for (const [k, { id, ...state }] of states.entries()) {
    const name = `step ${k + 1}`;
    const render = k === states.length - 1 ? last.render : drawnSo;
    assets[name] = patternOfState(name, state);
    const source: DiagramFoldStepSource | DiagramCpSource =
      made === 'Fold'
        ? foldStepSource({
            sequence: sequence.id,
            step: id ?? states[1]!.id!,
            moment: id ? 'after' : 'before',
            render,
          })
        : sheetSource(name, render, PATTERN_PER_SHEET_UNIT);
    // What is folded from a crease pattern has its front where it is seen from in front.
    const scene = made === 'Fold' ? state.scene : { ...state.scene, flipped: false };
    pictures.push(await drawnState({ ...createStep(() => name), source }, { ...state, scene }));
  }
  const { sheet, nodes } = session.store.getState();
  const fingerprintOf = (id: string | null) => (id === null ? sheet : nodes.get(id))!.fingerprint!;
  const steps: DiagramEntry[] = linkedNow(
    pictures.map(({ step }) => step),
    sequence,
    fingerprintOf
  );
  if (last.isTurned) steps.splice(-1, 0, createTurn({ kind: 'turn-over', axis: 'vertical' }));
  const document = captured({ ...createDiagram(), steps, assets });
  const reading = await readDiagram({
    readerOf: (onSource) =>
      diagramVideoReaders({
        document,
        sequence,
        selected: null,
        session: () => session,
        runtime,
        editPattern: () => Promise.reject(new Error('no picture is linked to Edit')),
        paperFaces: () => Promise.reject(new Error('every picture has its faces')),
        t: i18n.t.bind(i18n),
        onUnanswered: (cause) => {
          throw cause;
        },
        onSource,
      }).read,
    solve,
    signal: new AbortController().signal,
    onProgress: () => undefined,
  });
  return { document, pictures, reading: reading! };
}

async function drawnState(step: DiagramStep, state: FoldedState): Promise<DrawnState> {
  const render = posedRenderOf(step.source) as DiagramFlatRender;
  const { spread, presentation, side, rotationDeg } = render;
  const fold = foldScenePattern(state.scene, side);
  const connected = spread?.kind === 'connected' ? await solve(fold) : undefined;
  const turn = turnClockwise(rotationDeg);
  const drawn = foldedFlatPaperScene(fold, {
    spread,
    presentation,
    connected,
    markHidden: false,
    toScenePx: (point) => {
      const { x, y } = turn(point);
      return [x * CAPTURE_PX_PER_UNIT, y * CAPTURE_PX_PER_UNIT];
    },
    scale: CAPTURE_PX_PER_UNIT,
  });
  return {
    step: { ...step, picture: pictureOfState(state, render, connected) },
    faces: state.scene,
    drawn,
  };
}

const recordedOf = ({ script, steps }: DiagramReading): RecordedDiagram => ({
  version: 1,
  style: DEFAULT_PAPER_STYLE,
  script,
  steps: steps.map(({ entry, read, folds, apart = false, spread }) => ({
    isTurn: isTurn(entry),
    read,
    folds,
    apart,
    drawing: null,
    spread,
  })),
  patterns: null,
});

/** Where a place of a step's paper is in the plane of its picture, which shows what is nearer larger where it is in perspective. */
const inPlane =
  ({ rotation, origin, radius }: FoldVideoPose) =>
  (x: number, y: number, z: number): PlanePoint => {
    const [u, v, toward] = applyMat3(rotation, [x - origin[0], y - origin[1], z - origin[2]]);
    const eye = radius === null ? Infinity : radius * FOLDED_3D_CAMERA_DISTANCE_FACTOR;
    const nearer = 1 / (1 - toward / eye);
    return [u * nearer, v * nearer];
  };

/** Where a picture has each corner of its faces in its plane, by the corner's place on the sheet. */
function cornersDrawn({ step, faces, drawn }: DrawnState, { box }: FoldVideoPose) {
  const { bounds } = storedScene(step.picture as DiagramScenePicture)!;
  const unit = pictureUnitIn(box) / Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
  const seen = new Set<number>();
  return drawn.items.flatMap((item) => {
    // What is drawn first of a face is all of it; what follows is the parts that show.
    if (item.kind !== 'face' || seen.has(item.face)) return [];
    seen.add(item.face);
    return item.rings[0]!.map(([x, y], k) => {
      const corner = faces.sheet_points[faces.faces[item.face]!.points[k]!]!;
      return {
        sheet: [corner.x, corner.y] as const,
        at: [box.left + (x - bounds.minX) * unit, box.top - (y - bounds.minY) * unit] as const,
      };
    });
  });
}

/** A point of a picture, as its marks are kept, in the picture's plane. */
const fromPicture = ([u, v]: PicturePoint, { box }: FoldVideoPose): PlanePoint => [
  box.left + u * pictureUnitIn(box),
  box.top - v * pictureUnitIn(box),
];

/** How far from the edge of other paper a mark is that is on one layer and no other. */
const CLEAR = 5e-3;

/**
 * Places on one layer and no other in a picture: middles and corners of the
 * paper that shows, and with its layers closed, of what lies under that too.
 */
function onOneLayer({ step, drawn }: DrawnState, isClosed: boolean): PicturePoint[] {
  const { items, bounds } = storedScene(step.picture as DiagramScenePicture)!;
  const unit = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
  const ringsOf = (scene: Pick<PaperScene, 'items'>) =>
    scene.items.flatMap((item) => {
      if (item.kind !== 'face' || item.hidden) return [];
      return [
        item.rings[0]!.map(([x, y]): PicturePoint => [
          (x - bounds.minX) / unit,
          (y - bounds.minY) / unit,
        ]),
      ];
    });
  const shown = ringsOf({ items });
  const edgesNear = (at: PicturePoint) =>
    shown.filter((ring) => ring.some((b, k) => distanceToSegment(at, ring.at(k - 1)!, b) < CLEAR))
      .length;
  const middles = shown.map((ring): PicturePoint => {
    const [x, y] = [0, 1].map((axis) => ring.reduce((sum, at) => sum + at[axis]!, 0) / ring.length);
    return [x!, y!];
  });
  const corners = (isClosed ? ringsOf(drawn) : shown).flat();
  return [
    ...middles.filter((at) => edgesNear(at) === 0),
    ...corners.filter((at) => edgesNear(at) <= 1),
  ];
}

/** Where a place of a flat picture is on the stage. */
function seenAt({ rotation, centre, scale }: FoldVideoShot, [x, y]: PlanePoint): PlanePoint {
  const [u, v] = applyMat3(rotation, [x - centre[0], y - centre[1], -centre[2]]);
  return [u * scale, v * scale];
}

/** Where the vertices of a paper are seen, in its own units. */
function verticesSeen({ paper, progress, shot }: FoldVideoShownPaper): PlanePoint[] {
  const count = paper.sheet.length / 2;
  const moment = paper.moments.filter((at) => at <= progress + 1e-6).length - 1;
  return Array.from({ length: count }, (_, v): PlanePoint => {
    const [x, y, z] = paper.places.subarray(3 * (moment * count + v));
    const [a, b, c] = shot.centre;
    const [across, up] = applyMat3(shot.rotation, [x! - a, y! - b, z! - c]);
    return [across, up];
  });
}

/**
 * How far each corner of the faces in a diagram's pictures is from where the
 * paper of `reading` has it. The paper that moves has no corner where only flat
 * creases meet: those are left out.
 */
function cornersCompared(
  { pictures, reading: theirs }: Awaited<ReturnType<typeof picturesOf>>,
  reading: DiagramReading,
  openedIn: (film: StageFilm, step: number) => OpenedSteps
) {
  const film = new StageFilm(recordedOf(reading));
  return theirs.steps.flatMap(({ read }, k) => {
    const pose = read.pose!;
    // Asked for by hand, the paper itself shows, and not the author's picture of it.
    const [layer] = film.layersAt(stageStateOf({ step: k, opened: openedIn(film, k) }), SIZE, yes);
    const { sheet, places } = layer!.paper!.paper;
    const plane = inPlane(pose);
    const placed = Array.from({ length: places.length / 3 }, (_, v) => ({
      sheet: [sheet[2 * v]!, sheet[2 * v + 1]!] as const,
      at: plane(places[3 * v]!, places[3 * v + 1]!, places[3 * v + 2]!),
    }));
    return cornersDrawn(pictures[k]!, pose).flatMap((corner) => {
      const vertex = placed.find(({ sheet }) => apartBy(sheet, corner.sheet) < 1e-5);
      return vertex ? [{ step: k + 1, off: apartBy(vertex.at, corner.at) }] : [];
    });
  });
}

/** The layers of one step that far apart, and otherwise as its author has them. */
function openedTo(film: StageFilm, step: number, apart: number, folded = 0): OpenedSteps {
  const { way } = film.layersIn(stageStateOf({ step, folded }))!;
  return new Map([[step, { way, apart }]]);
}

const yes = () => true;
const SIZE = { width: 800, height: 800 };
const apartBy = ([x, y]: PlanePoint, [u, v]: PlanePoint) => Math.hypot(u - x, v - y);

describe.skipIf(!hasFoldEngine || !existsSync(SOLVER))('a diagram read for a page', () => {
  beforeAll(async () => {
    const { initSync, solve_layer_spread } =
      await import('../../generated/oristudio-layer-spread-wasm/oristudio_layer_spread_wasm');
    initSync({ module: readFileSync(SOLVER) });
    solve = async (fold) => {
      const source = connectedSpreadSource(fold);
      return { source, solution: solve_layer_spread(source.input) };
    };
  });

  it.each(WAYS)('has the paper where its pictures do: $spread, $seen, of $made', async (way) => {
    for (const example of ['petal-fold.osf', 'kite-outside-reverse.osf']) {
      const drawn = await picturesOf(example, way.made, way.render);
      const compared = cornersCompared(drawn, drawn.reading, (film, step) => {
        const { own } = drawn.reading.steps[step]!.spread;
        return openedTo(film, step, own ? apartOf(own) : 0);
      });
      for (const { step, off } of compared)
        expect(off, `${example}, step ${step}`).toBeLessThan(nearEnough(way));
      expect(compared.length).toBeGreaterThan(40);
    }
  });

  it.each(
    Object.entries(SEEN).flatMap(([seen, view]) =>
      (['a crease pattern', 'Fold'] as const).map((made) => ({ seen, view, made }))
    )
  )('opens by Affine as the app does with the same values: $seen, of $made', async (way) => {
    const drawn = (layers: Partial<DiagramFlatRender>) =>
      ({ ...FLAT, ...layers, ...way.view }) as DiagramFlatRender;
    for (const example of ['petal-fold.osf', 'kite-outside-reverse.osf']) {
      // Nobody has opened these: the reader does, and the app's picture of the same is what it is held against.
      const { reading } = await picturesOf(example, way.made, drawn({}));
      for (const keep of SPREAD_KEEPS) {
        const spread = { kind: 'affine', amount: 0.06, keep, skew: 0.4, axisDeg: 25 } as const;
        const theirs = await picturesOf(example, way.made, drawn({ spread }));
        const asked = { way: wayOf(spread), apart: apartOf(spread) };
        const compared = cornersCompared(theirs, reading, (_, step) => new Map([[step, asked]]));
        // Of two halves that cover as much the app holds either one.
        const isSure = reading.steps.map(({ opens }) => facesToHold(opens!.front, keep).length < 2);
        const sure = compared.filter(({ step }) => isSure[step - 1]);
        for (const { step, off } of sure)
          expect(off, `${example}, step ${step}, ${keep}`).toBeLessThan(2e-4);
        expect(sure.length).toBeGreaterThan(90);
      }
    }
  });

  it.each(
    (['a crease pattern', 'Fold'] as const).flatMap((made) =>
      ['none', 'Depth', 'Affine, its top still', 'Affine, its bottom still'].map((next) => ({
        made,
        next,
      }))
    )
  )('keeps one layer still all through a turn of the model: of $made, next $next', async (way) => {
    const front = { ...FLAT, ...SEEN['from the front'] } as DiagramFlatRender;
    const render = { ...FLAT, ...SPREADS[way.next], side: 'back' } as DiagramFlatRender;
    for (const example of ['petal-fold.osf', 'kite-outside-reverse.osf']) {
      const { reading } = await picturesOf(example, way.made, front, { render, isTurned: true });
      const film = new StageFilm(recordedOf(reading));
      const next = reading.steps.length - 1;
      // The step after the turn goes on with the paper of the one before it.
      expect(film.steps[next]!.read.opening).toBeUndefined();
      const about = [
        { step: next - 2, folded: 1 },
        { step: next - 1, folded: 0 },
        { step: next - 1, folded: 1 },
        { step: next, folded: 0 },
      ];
      for (const keep of SPREAD_KEEPS) {
        const asked = {
          way: { kind: 'affine', keep, skew: 0.4, axisDeg: 25 },
          apart: 0.24,
        } as const;
        const opened: OpenedSteps = new Map(about.map(({ step }) => [step, asked]));
        const [before, ...others] = about.map((state) => {
          const [layer] = film.layersAt(stageStateOf({ ...state, opened }), SIZE, yes);
          return [...layer!.paper!.paper.places];
        });
        for (const places of others) {
          const off = places.map((place, k) => Math.abs(place - before![k]!));
          expect(Math.max(...off), `${example}, ${keep}`).toBeLessThan(1e-5);
        }
      }
    }
  });

  it('starts each kind of spread in a step as the app does, after steps in perspective', async () => {
    const spatial = { ...FLAT, ...SPREADS['Default in perspective'] } as DiagramFlatRender;
    const drawn = await picturesOf('petal-fold.osf', 'Fold', spatial, { render: FLAT });
    const film = new StageFilm(recordedOf(drawn.reading));
    const last = film.steps.length - 1;
    const starts = spreadStartsFor(drawn.document, drawn.document.steps[last]!.id);
    for (const kind of SPREAD_KINDS) {
      const { way, apart } = film.startOf(kind, last);
      expect(way).toEqual(wayOf(starts[kind]));
      expect(apart).toBeCloseTo(apartOf(starts[kind]), 5);
    }
    // And those steps say of themselves what their author set.
    const { apart } = film.layersIn(stageStateOf({ step: last - 1 }))!;
    expect(apart).toBeCloseTo(apartOf(spatial.spread!), 5);
  });

  it('can be cut anywhere: each step goes on as it would after those before it', async () => {
    const render = { ...FLAT, ...SPREADS.Depth } as DiagramFlatRender;
    for (const example of ['petal-fold.osf', 'kite-outside-reverse.osf']) {
      const { reading } = await picturesOf(example, 'Fold', render);
      const whole = new StageFilm(recordedOf(reading));
      for (const first of reading.steps.keys()) {
        const cut = chooseSteps(reading, first, first + 1);
        expect(cut.script.steps).toEqual([reading.script.steps[first]]);
        const alone = new StageFilm(recordedOf(cut));
        for (const folded of [0, 0.4, 1])
          for (const apart of [null, 0.7]) {
            const layersOf = (film: StageFilm, step: number) => {
              const opened = apart === null ? AS_DRAWN : openedTo(film, step, apart, folded);
              return film.layersAt(stageStateOf({ step, folded, opened }), SIZE, yes);
            };
            const [[there], [here]] = [layersOf(whole, first), layersOf(alone, 0)];
            const [was, is] = [there, here].map((layer) => verticesSeen(layer!.paper!));
            const off = was!.map((at, v) => apartBy(at, is![v]!));
            expect(Math.max(...off), `${example}, step ${first + 1}`).toBeLessThan(1e-5);
          }
      }
    }
  });

  it.each([
    ['none', 'Default'],
    ['none', 'Affine, its bottom still'],
    ['Default', 'Depth'],
    ['Depth', 'Affine, its top still'],
    ['Affine, its top still', 'Default'],
  ])('has marks go along as the app carries them: from %s to %s', async (from, to) => {
    for (const view of Object.values(SEEN)) {
      const drawn = (spread: string) => ({ ...FLAT, ...SPREADS[spread], ...view });
      const here = await picturesOf('petal-fold.osf', 'Fold', drawn(from) as DiagramFlatRender);
      const there = await picturesOf('petal-fold.osf', 'Fold', drawn(to) as DiagramFlatRender);
      const asThere = new StageFilm(recordedOf(there.reading));
      let compared = 0;
      for (const [k, { read, footings }] of here.reading.steps.entries()) {
        const [was, is] = [here.pictures[k]!.step, there.pictures[k]!.step];
        const move = pictureMove(was, is, {})!;
        const [pose, next] = [read.pose!, there.reading.steps[k]!.read.pose!];
        const points = onOneLayer(here.pictures[k]!, from === 'none');
        const marks = points.map((point): RecordedMark => {
          const placed = { points: [fromPicture(point, pose)], isLine: false, near: 0 };
          return { ...lineAt(0), points: placed.points, on: footings!(placed) };
        });
        // One with no place of its own stays where the picture is.
        const still: RecordedMark = { ...lineAt(0), points: [], on: [] };
        const recorded = recordedOf(here.reading);
        const steps = recorded.steps.map((step, at) =>
          at === k ? { ...step, drawing: drawingOf([still, ...marks], pose.box) } : step
        );
        const { way, apart } = asThere.layersIn(stageStateOf({ step: k }))!;
        const opened = new Map([[k, { way, apart }]]);
        const [layer] = new StageFilm({ ...recorded, steps }).layersAt(
          stageStateOf({ step: k, opened }),
          SIZE,
          yes
        );
        const [picture, ...others] = layer!.marks;
        for (const [m, shot] of others.entries()) {
          const goal = fromPicture(move.point(points[m]!), next);
          const off = apartBy(seenAt(shot, marks[m]!.points[0]!), seenAt(picture!, goal));
          expect(off / picture!.scale, `step ${k + 1}, ${points[m]}`).toBeLessThan(2e-3);
          compared += 1;
        }
      }
      expect(compared).toBeGreaterThan(40);
    }
  });
});
