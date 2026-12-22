import { describe, expect, it } from 'vitest';
import { DEFAULT_FOLDED_3D_CAMERA } from '../../paper3d/folded3dCamera';
import { regionReferenceFor } from '../../cp-workspace/regions/regionReference';
import { sheetRegions } from '../../cp-workspace/sheets/cpSheetRegions';
import {
  DEFAULT_DIAGRAM_STYLE,
  type DiagramCpRender,
  type DiagramCpScope,
  type DiagramHeldFace,
  type DiagramStep,
} from '../document/diagramDocument';
import { cpDocumentAsset, cpStep, ownedStep } from '../document/diagramSteps.fixtures';
import { referencesStep } from '../document/diagramSteps.fixtures';
import {
  cpDocument,
  movedLines,
  TWO_SQUARES,
  twoSquaresIndex,
  type FixtureLine,
} from './capture.fixtures';
import {
  chooseStepCreases,
  creasesFingerprint,
  drawnLinesFingerprint,
  knownCreasesOf,
} from './captureCreases';
import {
  drawnLinesUntracked,
  linkStatus,
  ownedPatternStatus,
  refreshKind,
  stepLinkStatus,
} from './linkStatus';
import { heldSpotFor, NO_HELD_SPOTS, type HeldSpotEntry } from '../../cp-workspace/held/heldSpots';

const sheets = twoSquaresIndex();
const [left] = sheetRegions(sheets);
const regionScope: DiagramCpScope = { kind: 'segment', region: regionReferenceFor(left!) };

const FOLDED: DiagramCpRender = { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 };
const CREASE_PATTERN: DiagramCpRender = { mode: 'crease-pattern', rotationDeg: 0 };
const VIEW = { yaw: 0.8, pitch: -0.9, zoom: 1.4 };
/** Every way of showing a sheet folded: each draws the sheet's aux lines on its paper. */
const FOLDED_RENDERS: DiagramCpRender[] = [
  FOLDED,
  { mode: 'folded-3d', side: 'front', camera: DEFAULT_FOLDED_3D_CAMERA },
  { mode: 'simulated', foldPercent: 0, view: VIEW },
  { mode: 'simulated', foldPercent: 60, view: VIEW },
];

/** The source a capture of `scope` from `document` would record. */
function linked(
  scope: DiagramCpScope,
  document = cpDocument(),
  render: DiagramCpRender = FOLDED,
  index = sheets
) {
  const choice = chooseStepCreases(document, scope, index);
  if (choice.status !== 'found') throw new Error('the scope should be found');
  const drawnFingerprint = drawnLinesFingerprint(choice.creases, render);
  return {
    scope,
    render,
    fingerprint: creasesFingerprint(choice.creases, render),
    ...(drawnFingerprint ? { drawnFingerprint } : {}),
  };
}

/** The same link as a build before folded pictures kept their drawn lines saved it. */
function savedBefore(
  scope: DiagramCpScope,
  document = cpDocument(),
  render: DiagramCpRender = FOLDED,
  index = sheets
) {
  const { drawnFingerprint: _drawn, ...source } = linked(scope, document, render, index);
  return source;
}

/** The left diagonal turned valley. */
const edited = () =>
  cpDocument(
    TWO_SQUARES.map((line, i): FixtureLine =>
      i === 7 ? ([...line.slice(0, 4), 'Blue2'] as FixtureLine) : line
    )
  );

describe('linkStatus', () => {
  it('reads a region current against the pattern it was captured from, and stale once its creases change', () => {
    const source = linked(regionScope);
    expect(linkStatus(source, cpDocument(), sheets, NO_HELD_SPOTS)).toBe('current');
    expect(linkStatus(source, edited(), sheets, NO_HELD_SPOTS)).toBe('stale');
  });

  // The aux line in the left square (line 10) folds nothing, but every
  // picture of the square draws it: a crease pattern among its lines, a fold
  // on its paper. Moving it changed the picture Refresh would take, while a
  // folded step read current with Refresh disabled (bug 2, since 2026-10-03).
  it('reads a region stale when an aux line it draws moves, shown as its crease pattern or folded', () => {
    const scope = regionScope;
    const movedAux = cpDocument(
      TWO_SQUARES.map((line, i): FixtureLine => (i === 9 ? [0, 60, 50, 60, 'Cyan3'] : line))
    );
    expect(
      linkStatus(linked(scope, cpDocument(), CREASE_PATTERN), movedAux, sheets, NO_HELD_SPOTS)
    ).toBe('stale');
    for (const render of FOLDED_RENDERS) {
      expect(
        linkStatus(linked(scope, cpDocument(), render), cpDocument(), sheets, NO_HELD_SPOTS)
      ).toBe('current');
      expect(linkStatus(linked(scope, cpDocument(), render), movedAux, sheets, NO_HELD_SPOTS)).toBe(
        'stale'
      );
    }
  });

  // The first aux line on a sheet that had none: the case a fingerprint of
  // the folds alone can never see.
  it('reads a fold stale when an aux line is drawn on a sheet that had none, and not for one drawn on another sheet', () => {
    const bare = TWO_SQUARES.filter((_, i) => i !== 9);
    const bareSheets = twoSquaresIndex({ lines: bare });
    const withAux = (line: FixtureLine) => [...bare, line];
    const ownAux = withAux([20, 70, 40, 80, 'Cyan3']);
    const otherAux = withAux([170, 70, 190, 80, 'Cyan3']);
    for (const render of FOLDED_RENDERS) {
      const source = linked(regionScope, cpDocument(bare), render, bareSheets);
      expect(linkStatus(source, cpDocument(bare), bareSheets, NO_HELD_SPOTS)).toBe('current');
      expect(
        linkStatus(source, cpDocument(ownAux), twoSquaresIndex({ lines: ownAux }), NO_HELD_SPOTS)
      ).toBe('stale');
      expect(
        linkStatus(
          source,
          cpDocument(otherAux),
          twoSquaresIndex({ lines: otherAux }),
          NO_HELD_SPOTS
        )
      ).toBe('current');
    }
  });

  // Saved links: a folded step saved before it kept its drawn lines never
  // said which aux lines its picture drew. It reads as it did, so opening a
  // file changes no step's status, and its next capture starts keeping them.
  it('compares a folded link saved before it kept its drawn lines by its folds alone, as it was saved', () => {
    const movedAux = cpDocument(
      TWO_SQUARES.map((line, i): FixtureLine => (i === 9 ? [0, 60, 50, 60, 'Cyan3'] : line))
    );
    for (const render of FOLDED_RENDERS) {
      const saved = savedBefore(regionScope, cpDocument(), render);
      expect(saved).not.toHaveProperty('drawnFingerprint');
      expect(linkStatus(saved, cpDocument(), sheets, NO_HELD_SPOTS)).toBe('current');
      expect(linkStatus(saved, movedAux, sheets, NO_HELD_SPOTS)).toBe('current');
      expect(linkStatus(saved, edited(), sheets, NO_HELD_SPOTS)).toBe('stale');
    }
  });

  // A saved Defox view draws none of the pattern's lines: it keeps no drawn
  // lines, and an aux edit leaves it as it was.
  it('keeps no drawn lines for a crease pattern or a saved Defox view', () => {
    const movedAux = cpDocument(
      TWO_SQUARES.map((line, i): FixtureLine => (i === 9 ? [0, 60, 50, 60, 'Cyan3'] : line))
    );
    const defox: DiagramCpRender = { mode: 'defox', snapshot: '{}' };
    expect(linked(regionScope, cpDocument(), CREASE_PATTERN)).not.toHaveProperty(
      'drawnFingerprint'
    );
    expect(linked(regionScope, cpDocument(), defox)).not.toHaveProperty('drawnFingerprint');
    expect(
      linkStatus(linked(regionScope, cpDocument(), defox), movedAux, sheets, NO_HELD_SPOTS)
    ).toBe('current');
  });

  it('reads a sheet whose border is gone missing, before it reads it stale', () => {
    const source = linked(regionScope);
    expect(linkStatus(source, edited(), twoSquaresIndex({ left: false }), NO_HELD_SPOTS)).toBe(
      'missing'
    );
  });

  it('cannot say with no pattern open, or a sheet before the index is ready', () => {
    expect(linkStatus(linked(regionScope), null, sheets, NO_HELD_SPOTS)).toBe('unknown');
    expect(linkStatus(linked(regionScope), cpDocument(), null, NO_HELD_SPOTS)).toBe('unknown');
  });

  // Simulated Pose asks it of a step whose saved shape the simulator refused:
  // whether the step's folds changed since it was posed. An aux line folds
  // nothing, so moving one leaves the answer current, though the step's
  // picture is out of date for it.
  it('reads a step by the creases it remembers alone, as Simulated Pose asks', () => {
    const simulated: DiagramCpRender = { mode: 'simulated', foldPercent: 60, view: VIEW };
    const source = linked(regionScope, cpDocument(), simulated);
    const known = knownCreasesOf(source);
    const movedAux = cpDocument(
      TWO_SQUARES.map((line, i): FixtureLine => (i === 9 ? [0, 60, 50, 60, 'Cyan3'] : line))
    );
    expect(stepLinkStatus(regionScope, known, cpDocument(), sheets)).toBe('current');
    expect(stepLinkStatus(regionScope, known, edited(), sheets)).toBe('stale');
    expect(linkStatus(source, movedAux, sheets, NO_HELD_SPOTS)).toBe('stale');
    expect(stepLinkStatus(regionScope, known, movedAux, sheets)).toBe('current');
    expect(stepLinkStatus(regionScope, known, edited(), twoSquaresIndex({ left: false }))).toBe(
      'missing'
    );
    expect(stepLinkStatus(regionScope, known, null, sheets)).toBe('unknown');
  });

  // With "aux lines are facets" on, the aux line is built into the paper the
  // step was posed on: moving it changes the mesh, so a shape that no longer
  // fits is the pattern's doing, not another build's.
  it('reads an aux line moved stale when the sheet’s aux lines are facets of the step’s mesh', () => {
    const simulated: DiagramCpRender = { mode: 'simulated', foldPercent: 60, view: VIEW };
    const source = linked(regionScope, cpDocument(), simulated);
    const known = knownCreasesOf(source);
    const meshed = source.drawnFingerprint;
    expect(meshed).toBeDefined();
    const movedAux = cpDocument(
      TWO_SQUARES.map((line, i): FixtureLine => (i === 9 ? [0, 60, 50, 60, 'Cyan3'] : line))
    );
    expect(stepLinkStatus(regionScope, known, cpDocument(), sheets, meshed)).toBe('current');
    expect(stepLinkStatus(regionScope, known, movedAux, sheets, meshed)).toBe('stale');
    expect(stepLinkStatus(regionScope, known, edited(), sheets, meshed)).toBe('stale');
    // A link saved before it kept its drawn lines can be read by its folds alone.
    expect(stepLinkStatus(regionScope, known, movedAux, sheets, undefined)).toBe('current');
    // Gone is gone, whatever its lines.
    expect(
      stepLinkStatus(regionScope, known, edited(), twoSquaresIndex({ left: false }), meshed)
    ).toBe('missing');
  });
});

// The whole pattern selected and dragged: no crease changed (Zach, 2026-10-03:
// "Pattern missing everywhere" after a move).
describe('linkStatus after the pattern moved', () => {
  const dx = -503.7;
  const dy = 0.1 + 0.2;
  const movedDocument = (lines = TWO_SQUARES) => cpDocument(movedLines(lines, dx, dy));
  const movedSheets = twoSquaresIndex({ dx, dy });

  it('reads a linked step current, shown as its crease pattern or folded', () => {
    expect(
      linkStatus(
        linked(regionScope, cpDocument(), FOLDED),
        movedDocument(),
        movedSheets,
        NO_HELD_SPOTS
      )
    ).toBe('current');
    expect(
      linkStatus(
        linked(regionScope, cpDocument(), CREASE_PATTERN),
        movedDocument(),
        movedSheets,
        NO_HELD_SPOTS
      )
    ).toBe('current');
  });

  it('reads a References step current: its sheet moved, and no crease of it changed', () => {
    const choice = chooseStepCreases(cpDocument(), regionScope, sheets);
    if (choice.status !== 'found') throw new Error('found');
    const step = referencesStep('step-r', {
      region: regionScope.region,
      fingerprint: choice.creases.drawnFingerprint,
    });
    if (step.source?.kind !== 'references-step') throw new Error('a References step');
    expect(linkStatus(step.source, movedDocument(), movedSheets, NO_HELD_SPOTS)).toBe('current');
  });

  // A folded step is found by its folds, so an aux edit to a moved sheet is
  // an edit, not a lost sheet: Refresh rather than Relink.
  it('reads a fold stale, not missing, when its sheet moved and an aux line on it moved too', () => {
    const movedAux = movedDocument(
      TWO_SQUARES.map((line, i): FixtureLine => (i === 9 ? [0, 60, 50, 60, 'Cyan3'] : line))
    );
    for (const render of FOLDED_RENDERS) {
      expect(
        linkStatus(
          linked(regionScope, cpDocument(), render),
          movedDocument(),
          movedSheets,
          NO_HELD_SPOTS
        )
      ).toBe('current');
      expect(
        linkStatus(linked(regionScope, cpDocument(), render), movedAux, movedSheets, NO_HELD_SPOTS)
      ).toBe('stale');
    }
    // A crease pattern is found by every line it draws: moved and changed, it cannot be told which.
    expect(
      linkStatus(
        linked(regionScope, cpDocument(), CREASE_PATTERN),
        movedAux,
        movedSheets,
        NO_HELD_SPOTS
      )
    ).toBe('missing');
  });

  // D6: a card is fingerprinted on every line of its sheet when sent, and
  // nothing about that changes.
  it('reads a References step as before: stale for an aux edit in place, missing for one to a moved sheet', () => {
    const choice = chooseStepCreases(cpDocument(), regionScope, sheets);
    if (choice.status !== 'found') throw new Error('found');
    const step = referencesStep('step-r', {
      region: regionScope.region,
      fingerprint: choice.creases.drawnFingerprint,
    });
    if (step.source?.kind !== 'references-step') throw new Error('a References step');
    const auxLine = (lines: FixtureLine[]) =>
      lines.map((line, i): FixtureLine => (i === 9 ? [0, 60, 50, 60, 'Cyan3'] : line));
    expect(linkStatus(step.source, cpDocument(), sheets, NO_HELD_SPOTS)).toBe('current');
    expect(linkStatus(step.source, cpDocument(auxLine(TWO_SQUARES)), sheets, NO_HELD_SPOTS)).toBe(
      'stale'
    );
    expect(
      linkStatus(step.source, movedDocument(auxLine(TWO_SQUARES)), movedSheets, NO_HELD_SPOTS)
    ).toBe('missing');
  });

  it('reads it missing when it moved and changed beside a sheet of its shape, and stale when it changed in place', () => {
    // Moved, and its diagonal recoloured: two squares of the one shape, so it cannot be told which.
    const editedMoved = movedDocument(
      TWO_SQUARES.map((line, i): FixtureLine =>
        i === 7 ? ([...line.slice(0, 4), 'Blue2'] as FixtureLine) : line
      )
    );
    expect(linkStatus(linked(regionScope), editedMoved, movedSheets, NO_HELD_SPOTS)).toBe(
      'missing'
    );
    // Edited where it is: out of date, as before.
    expect(linkStatus(linked(regionScope), edited(), sheets, NO_HELD_SPOTS)).toBe('stale');
  });

  it('compares a step that keeps a fingerprint from before the change the old way', () => {
    const choice = chooseStepCreases(cpDocument(), regionScope, sheets);
    if (choice.status !== 'found') throw new Error('found');
    const old = {
      scope: regionScope,
      render: FOLDED,
      fingerprint: choice.creases.absolute.fingerprint,
    };
    expect(linkStatus(old, cpDocument(), sheets, NO_HELD_SPOTS)).toBe('current');
    expect(linkStatus(old, edited(), sheets, NO_HELD_SPOTS)).toBe('stale');
  });
});

/**
 * {@link TWO_SQUARES} with the left diagonal cut in two where the aux line
 * meets it, as drawing that aux line cuts it in Edit. Nothing drawn changed.
 */
const CUT_DIAGONAL: FixtureLine[] = TWO_SQUARES.flatMap((line, i): FixtureLine[] =>
  i === 7
    ? [
        [0, 0, 50, 50, 'Red1'],
        [50, 50, 100, 100, 'Red1'],
      ]
    : [line]
);
const cutSheets = twoSquaresIndex({ lines: CUT_DIAGONAL });

// implementation-plans/drawing-fingerprint.md: a link is of the drawing, so
// Edit cutting a line into pieces, or Delete Extra Vertices joining them, is
// not a change.
describe('linkStatus when its sheet’s lines are only cut or joined', () => {
  it('reads a link current with its lines cut into pieces since, or joined again', () => {
    for (const render of [CREASE_PATTERN, ...FOLDED_RENDERS]) {
      const whole = linked(regionScope, cpDocument(), render);
      expect(linkStatus(whole, cpDocument(CUT_DIAGONAL), cutSheets, NO_HELD_SPOTS)).toBe('current');
      const cut = linked(regionScope, cpDocument(CUT_DIAGONAL), render, cutSheets);
      expect(cut.fingerprint).toBe(whole.fingerprint);
      expect(linkStatus(cut, cpDocument(), sheets, NO_HELD_SPOTS)).toBe('current');
    }
  });

  it('still reads a cut piece recoloured as a change', () => {
    const recut = cpDocument(
      CUT_DIAGONAL.map((line, i): FixtureLine =>
        i === 8 ? ([...line.slice(0, 4), 'Blue2'] as FixtureLine) : line
      )
    );
    for (const render of [CREASE_PATTERN, ...FOLDED_RENDERS]) {
      expect(
        linkStatus(linked(regionScope, cpDocument(), render), recut, cutSheets, NO_HELD_SPOTS)
      ).toBe('stale');
    }
  });

  it('reads a link kept piece by piece (`rc1:`, from before) by that rule, a cut included', () => {
    const choice = chooseStepCreases(cpDocument(), regionScope, sheets);
    if (choice.status !== 'found') throw new Error('found');
    for (const [render, fingerprint] of [
      [FOLDED, choice.creases.pieces.fingerprint],
      [CREASE_PATTERN, choice.creases.pieces.drawnFingerprint],
    ] as const) {
      const old = { scope: regionScope, render, fingerprint };
      expect(fingerprint.startsWith('rc1:')).toBe(true);
      expect(linkStatus(old, cpDocument(), sheets, NO_HELD_SPOTS)).toBe('current');
      expect(linkStatus(old, edited(), sheets, NO_HELD_SPOTS)).toBe('stale');
      // Its pieces are what it remembers: until a capture rewrites it, a cut is a change.
      expect(linkStatus(old, cpDocument(CUT_DIAGONAL), cutSheets, NO_HELD_SPOTS)).toBe('stale');
      // And it still finds its sheet after a move, by its own rule.
      const [dx, dy] = [-503.7, 0.1 + 0.2];
      expect(
        linkStatus(
          old,
          cpDocument(movedLines(TWO_SQUARES, dx, dy)),
          twoSquaresIndex({ dx, dy }),
          NO_HELD_SPOTS
        )
      ).toBe('current');
    }
  });

  it('reads a folded picture’s drawn lines kept piece by piece by that rule', () => {
    const choice = chooseStepCreases(cpDocument(), regionScope, sheets);
    if (choice.status !== 'found') throw new Error('found');
    // As a build before the drawing's fingerprint saved a folded step.
    const old = {
      scope: regionScope,
      render: FOLDED,
      fingerprint: choice.creases.pieces.fingerprint,
      drawnFingerprint: choice.creases.pieces.drawnFingerprint,
    };
    expect(linkStatus(old, cpDocument(), sheets, NO_HELD_SPOTS)).toBe('current');
    const auxMoved = cpDocument(
      TWO_SQUARES.map((line, i): FixtureLine => (i === 9 ? [0, 60, 50, 60, 'Cyan3'] : line))
    );
    expect(linkStatus(old, auxMoved, sheets, NO_HELD_SPOTS)).toBe('stale');
  });
});

// A spot picked on a sheet in Edit (`implementation-plans/hold-still-face.md`,
// build decision 11): the sheet's folded steps hold another face than it asks.
describe('linkStatus and the face a fold holds still', () => {
  const choice = chooseStepCreases(cpDocument(), regionScope, sheets);
  if (choice.status !== 'found') throw new Error('found');
  const [, right] = sheetRegions(sheets);
  const rightChoice = chooseStepCreases(
    cpDocument(),
    { kind: 'segment', region: regionReferenceFor(right!) },
    sheets
  );
  if (rightChoice.status !== 'found') throw new Error('found');
  /** A spot picked on the left square, at (25, 75): kept as (25, 75) from its corner. */
  const picked: HeldSpotEntry[] = [
    { kind: 'spot', spot: heldSpotFor(choice.creases, { x: 25, y: 75 }) },
  ];
  const pickedElsewhere: HeldSpotEntry[] = [
    { kind: 'spot', spot: heldSpotFor(choice.creases, { x: 80, y: 20 }) },
  ];
  const pickedOnTheRight: HeldSpotEntry[] = [
    { kind: 'spot', spot: heldSpotFor(rightChoice.creases, { x: 175, y: 75 }) },
  ];
  const held = (render: DiagramCpRender, face?: DiagramHeldFace) => ({
    ...linked(regionScope, cpDocument(), render),
    ...(face ? { held: face } : {}),
  });

  it('reads a fold captured before held faces current until its sheet’s spot is picked', () => {
    for (const render of [
      FOLDED,
      { mode: 'folded-3d', side: 'front', camera: DEFAULT_FOLDED_3D_CAMERA } as const,
    ]) {
      expect(linkStatus(held(render), cpDocument(), sheets, NO_HELD_SPOTS)).toBe('current');
      expect(linkStatus(held(render), cpDocument(), sheets, picked)).toBe('stale');
      // Another sheet's spot is nothing to it.
      expect(linkStatus(held(render), cpDocument(), sheets, pickedOnTheRight)).toBe('current');
    }
  });

  it('reads a fold holding the middle stale once a spot is picked, and one holding the spot until it moves or goes', () => {
    expect(linkStatus(held(FOLDED, 'middle'), cpDocument(), sheets, NO_HELD_SPOTS)).toBe('current');
    expect(linkStatus(held(FOLDED, 'middle'), cpDocument(), sheets, picked)).toBe('stale');
    expect(linkStatus(held(FOLDED, { at: [25, 75] }), cpDocument(), sheets, picked)).toBe(
      'current'
    );
    expect(linkStatus(held(FOLDED, { at: [25, 75] }), cpDocument(), sheets, pickedElsewhere)).toBe(
      'stale'
    );
    // Reset to the middle.
    expect(linkStatus(held(FOLDED, { at: [25, 75] }), cpDocument(), sheets, NO_HELD_SPOTS)).toBe(
      'stale'
    );
  });

  it('keeps a fold holding a face of its own current whatever its sheet picks, and stale only for its lines', () => {
    // Picked for the step alone in its Layer order dialog (P3–P5): Edit's pick or reset is nothing to it.
    const own: DiagramHeldFace = { at: [80, 20], own: true };
    for (const spots of [NO_HELD_SPOTS, picked, pickedElsewhere, pickedOnTheRight]) {
      expect(linkStatus(held(FOLDED, own), cpDocument(), sheets, spots)).toBe('current');
    }
    // Its very spot, read as following the sheet, goes out of date as any other.
    expect(linkStatus(held(FOLDED, { at: [80, 20] }), cpDocument(), sheets, picked)).toBe('stale');
    // Its creases edited: stale, as every link is.
    const edited = cpDocument(undefined, (cp, id) => (id === 8 ? { ...cp, color: 'Blue2' } : cp));
    expect(linkStatus(held(FOLDED, own), edited, sheets, picked)).toBe('stale');
  });

  it('keeps a held fold current when its sheet moved unchanged: its spot moved with it', () => {
    const [dx, dy] = [-503.7, 0.3];
    const movedSheets = twoSquaresIndex({ dx, dy });
    const moved = cpDocument(movedLines(TWO_SQUARES, dx, dy));
    expect(linkStatus(held(FOLDED, { at: [25, 75] }), moved, movedSheets, picked)).toBe('current');
    expect(linkStatus(held(FOLDED), moved, movedSheets, picked)).toBe('stale');
  });

  it('never reads a picture that folds nothing in the kernel out of date for a hold, nor a References card', () => {
    for (const render of [
      CREASE_PATTERN,
      { mode: 'simulated', foldPercent: 0, view: VIEW } as const,
    ]) {
      expect(linkStatus(held(render), cpDocument(), sheets, picked)).toBe('current');
    }
    const step = referencesStep('step-r', {
      region: regionScope.region,
      fingerprint: choice.creases.drawnFingerprint,
    });
    if (step.source?.kind !== 'references-step') throw new Error('a References step');
    expect(linkStatus(step.source, cpDocument(), sheets, picked)).toBe('current');
  });

  it('puts the step under Refresh all with every other out-of-date step', () => {
    const step = {
      ...cpStep('step-held', FOLDED),
      source: { kind: 'cp' as const, ...held(FOLDED, 'middle') },
    } as DiagramStep;
    const status = linkStatus(held(FOLDED, 'middle'), cpDocument(), sheets, picked);
    expect(refreshKind(step, status, DEFAULT_DIAGRAM_STYLE)).toBe('refresh');
  });
});

describe('refreshKind', () => {
  const style = DEFAULT_DIAGRAM_STYLE;
  const view = { yaw: 0.8, pitch: -0.9, zoom: 1.4 };

  it('sends a step out of date to Refresh, unless it is folded part way in the simulator: that is Pose’s', () => {
    const flat = cpStep('step-flat', { mode: 'crease-pattern', rotationDeg: 0 });
    const atZero = cpStep('step-zero', { mode: 'simulated', foldPercent: 0, view });
    const folded = cpStep('step-folded', { mode: 'simulated', foldPercent: 40, view });
    expect(refreshKind(flat, 'stale', style)).toBe('refresh');
    expect(refreshKind(atZero, 'stale', style)).toBe('refresh');
    expect(refreshKind(folded, 'stale', style)).toBe('pose');
  });

  it('leaves a step up to date, one whose link cannot be checked, and one not linked to the pattern', () => {
    const flat = cpStep('step-flat', { mode: 'crease-pattern', rotationDeg: 0 });
    expect(refreshKind(flat, 'current', style)).toBeNull();
    expect(refreshKind(flat, 'unknown', style)).toBeNull();
    expect(refreshKind(flat, 'missing', style)).toBeNull();
    expect(refreshKind({ ...flat, source: null }, 'stale', style)).toBeNull();
  });
});

describe('ownedPatternStatus', () => {
  /** The asset's fingerprints are `fp-1`, of its folds, and `fp-drawn-1`, of every line drawn. */
  const asset = cpDocumentAsset('asset-own');
  const assets = { [asset.id]: asset };
  const owned = (render: DiagramCpRender, fingerprint: string, drawnFingerprint?: string) => ({
    pattern: asset.id,
    render,
    fingerprint,
    ...(drawnFingerprint ? { drawnFingerprint } : {}),
  });

  it('reads a crease pattern by every line drawn, and a fold by its folds and its aux lines', () => {
    expect(ownedPatternStatus(owned(CREASE_PATTERN, 'fp-drawn-1'), assets)).toBe('current');
    expect(ownedPatternStatus(owned(CREASE_PATTERN, 'fp-1'), assets)).toBe('stale');
    for (const render of FOLDED_RENDERS) {
      expect(ownedPatternStatus(owned(render, 'fp-1'), assets)).toBe('current');
      expect(ownedPatternStatus(owned(render, 'fp-drawn-1'), assets)).toBe('stale');
      expect(ownedPatternStatus(owned(render, 'fp-1', 'fp-drawn-1'), assets)).toBe('current');
      expect(ownedPatternStatus(owned(render, 'fp-1', 'fp-drawn-2'), assets)).toBe('stale');
    }
  });

  it('is missing when the file holds no such pattern, or none that reads', () => {
    const source = owned(CREASE_PATTERN, 'fp-drawn-1');
    expect(ownedPatternStatus(source, {})).toBe('missing');
    expect(
      ownedPatternStatus(source, { [asset.id]: { ...asset, document: '{"not":"a pattern"}' } })
    ).toBe('missing');
    expect(
      ownedPatternStatus(source, { [asset.id]: { id: asset.id, kind: 'newer', raw: {} } as never })
    ).toBe('missing');
  });

  it('cannot call fingerprints taken by different rules a change', () => {
    const later = { ...asset, drawnFingerprint: 'rc2:abc' };
    const source = owned(CREASE_PATTERN, 'rc1:xyz');
    expect(ownedPatternStatus(source, { [asset.id]: later })).toBe('current');
    expect(ownedPatternStatus({ ...source, fingerprint: 'rc2:xyz' }, { [asset.id]: later })).toBe(
      'stale'
    );
  });

  it('is what Refresh is for as a link’s is, and is not told by the aux lines open in Edit', () => {
    const step = ownedStep('step-own', asset.id);
    expect(refreshKind(step, 'stale', DEFAULT_DIAGRAM_STYLE)).toBe('refresh');
    expect(refreshKind(step, 'current', DEFAULT_DIAGRAM_STYLE)).toBeNull();
    expect(refreshKind(step, 'missing', DEFAULT_DIAGRAM_STYLE)).toBeNull();
    const view = { yaw: 0.8, pitch: -0.9, zoom: 1.4 };
    const partly = ownedStep('step-own', asset.id, { mode: 'simulated', foldPercent: 40, view });
    expect(refreshKind(partly, 'stale', DEFAULT_DIAGRAM_STYLE)).toBe('pose');
    expect(drawnLinesUntracked(ownedStep('step-own', asset.id, FOLDED), cpDocument())).toBe(false);
  });
});

describe('drawnLinesUntracked', () => {
  const withoutAux = () => cpDocument(TWO_SQUARES.filter((line) => line[4] !== 'Cyan3'));

  // Such a link reads by its folds alone, so an aux edit since it was saved
  // cannot be told: Refresh is offered on it all the same.
  it('marks a folded step linked before its link kept its drawn lines, on a pattern with aux lines', () => {
    for (const render of FOLDED_RENDERS)
      expect(drawnLinesUntracked(cpStep('step', render), cpDocument())).toBe(true);
  });

  it('leaves a link that keeps them, a crease pattern, a pattern without aux lines, a locked step and no pattern', () => {
    const step = cpStep('step', FOLDED);
    const tracked = {
      ...step,
      source: { ...step.source!, drawnFingerprint: 'rc1:drawn' },
    } as DiagramStep;
    expect(drawnLinesUntracked(tracked, cpDocument())).toBe(false);
    expect(drawnLinesUntracked(cpStep('step', CREASE_PATTERN), cpDocument())).toBe(false);
    expect(drawnLinesUntracked(step, withoutAux())).toBe(false);
    expect(drawnLinesUntracked({ ...step, unknown: {} }, cpDocument())).toBe(false);
    expect(drawnLinesUntracked(step, null)).toBe(false);
  });
});
