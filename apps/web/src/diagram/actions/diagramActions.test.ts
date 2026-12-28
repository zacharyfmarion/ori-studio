import type { TFunction } from 'i18next';
import { describe, expect, it, vi } from 'vitest';

import {
  buildDiagramStepActions,
  diagramStepChoice,
  diagramStepCommand,
  placementState,
  type DiagramStepAction,
  type DiagramStepActionDeps,
  type DiagramStepActionState,
  type DiagramStepGroup,
} from './diagramActions';

const t = ((_key: string, fallback: string) => fallback) as unknown as TFunction;

function deps(): DiagramStepActionDeps {
  return {
    t,
    insert: vi.fn(),
    insertTurn: vi.fn(),
    makeTurn: vi.fn(),
    duplicate: vi.fn(),
    move: vi.fn(),
    toggleBreak: vi.fn(),
    uploadPicture: vi.fn(),
    drawPattern: vi.fn(),
    editPattern: vi.fn(),
    linkPattern: vi.fn(),
    refreshPicture: vi.fn(),
    updateEnlarged: vi.fn(),
    updateAllEnlarged: vi.fn(),
    openInEdit: vi.fn(),
    openInReferences: vi.fn(),
    openInFold: vi.fn(),
    replaceFromReferences: vi.fn(),
    makeMarksEditable: vi.fn(),
    switchFoldLines: vi.fn(),
    fromReferences: vi.fn(),
    fromFold: vi.fn(),
    importSteps: vi.fn(),
    showAs: vi.fn(),
    duplicateAs: vi.fn(),
    adjustPose: vi.fn(),
    annotate: vi.fn(),
    exportPicture: vi.fn(),
    removePicture: vi.fn(),
    remove: vi.fn(),
  };
}

function build(state: Partial<DiagramStepActionState>, bound = deps()) {
  return buildDiagramStepActions(
    {
      index: 1,
      count: 3,
      locked: false,
      readOnly: false,
      hasPicture: false,
      hasSource: false,
      link: null,
      // A link, unless a test says otherwise, is to a pattern.
      linkKind: state.link ? 'cp' : null,
      breakBefore: false,
      lightingChanged: false,
      facesMissing: false,
      drawnLinesUntracked: false,
      capturing: false,
      patternOpen: true,
      showAs: null,
      poseAgain: false,
      cardMarks: null,
      enlargedArea: null,
      heldAreas: null,
      ...state,
    } as DiagramStepActionState,
    bound
  );
}

/** The catalog as the menu arranges it: an id per row, and a group as its id and its rows. */
function outline(actions: readonly DiagramStepAction[]): (string | [string, string[]])[] {
  return actions.map((action) =>
    action.kind === 'group' ? [action.id, action.items.map((item) => item.id)] : action.id
  );
}

function group(
  actions: readonly DiagramStepAction[],
  id: DiagramStepGroup['id']
): DiagramStepGroup | undefined {
  return actions.find(
    (action): action is DiagramStepGroup => action.kind === 'group' && action.id === id
  );
}

/** Every verb, wherever the menu keeps it. */
function commands(actions: readonly DiagramStepAction[]): DiagramStepAction[] {
  return actions.flatMap((action) => (action.kind === 'group' ? commands(action.items) : [action]));
}

const INSERT: [string, string[]] = [
  'insert',
  ['insert-before', 'insert-after', 'insert-turn-over', 'insert-rotate'],
];
const MOVE: [string, string[]] = ['move', ['move-earlier', 'move-later', 'start-page']];

describe('the diagram step verbs', () => {
  it('leads a step with a picture with what is done to it, and groups the rest', () => {
    const linked = build({
      hasSource: true,
      hasPicture: true,
      link: 'current',
      showAs: 'folded',
      placement: { size: true, position: true, newer: false },
    });
    expect(outline(linked)).toEqual([
      'adjust-pose',
      'annotate',
      'duplicate',
      'show-as',
      'after-first',
      INSERT,
      'duplicate-as',
      MOVE,
      [
        'picture',
        [
          'upload-picture',
          'link-pattern',
          'refresh-picture',
          'open-in-edit',
          'picture-file',
          'export-picture',
          'remove-picture',
        ],
      ],
      ['page', ['reset-size', 'reset-position', 'reset-layout']],
      'after-groups',
      'delete',
    ]);
    // An upload: nothing to show another way, refresh or open in Edit, and placed nowhere.
    expect(outline(build({ hasSource: true, hasPicture: true }))).toEqual([
      'adjust-pose',
      'annotate',
      'duplicate',
      'after-first',
      INSERT,
      MOVE,
      [
        'picture',
        ['upload-picture', 'link-pattern', 'picture-file', 'export-picture', 'remove-picture'],
      ],
      'after-groups',
      'delete',
    ]);
  });

  it('shows and refreshes a step’s own pattern with nothing open in Edit, and links it anew', () => {
    const own = (state: Partial<DiagramStepActionState>) =>
      build({
        hasSource: true,
        hasPicture: true,
        linkKind: 'own',
        showAs: 'crease-pattern',
        patternOpen: false,
        ...state,
      });
    // As a linked step's, but edited in a window of its own rather than in Edit.
    expect(outline(own({ link: 'current' }))).toEqual([
      'edit-pattern',
      'adjust-pose',
      'annotate',
      'duplicate',
      'show-as',
      'after-first',
      INSERT,
      'duplicate-as',
      MOVE,
      [
        'picture',
        [
          'upload-picture',
          'link-pattern',
          'refresh-picture',
          'picture-file',
          'export-picture',
          'remove-picture',
        ],
      ],
      'after-groups',
      'delete',
    ]);
    const held = (state: Partial<DiagramStepActionState>) => {
      const actions = own(state);
      return [
        diagramStepChoice(actions, 'show-as'),
        diagramStepChoice(actions, 'duplicate-as'),
        diagramStepCommand(actions, 'refresh-picture'),
      ].map((action) => (action?.disabled ? action.hint : 'offered'));
    };
    const current = 'Already shows its pattern as it is';
    expect(held({ link: 'current' })).toEqual(['offered', 'offered', current]);
    expect(held({ link: 'stale' })).toEqual(['offered', 'offered', 'offered']);
    expect(held({ link: 'current', lightingChanged: true })[2]).toBe('offered');
    const gone = 'Its pattern is gone: relink it to another';
    expect(held({ link: 'missing' })).toEqual([gone, gone, gone]);

    expect(diagramStepCommand(own({ link: 'current', patternOpen: true }), 'link-pattern')).toEqual(
      expect.objectContaining({ label: 'Link Pattern…', disabled: false })
    );
    expect(diagramStepCommand(own({ link: 'current' }), 'link-pattern')).toMatchObject({
      disabled: true,
      hint: 'Open a crease pattern in Edit to link it',
    });
  });

  it('leads an empty step with the ways to give it a picture, or make it a turn, as its Step pane does', () => {
    expect(outline(build({}))).toEqual([
      'upload-picture',
      'draw-pattern',
      'link-pattern',
      'from-references',
      'import-steps',
      'make-turn-over',
      'make-rotate',
      'duplicate',
      'after-first',
      INSERT,
      MOVE,
      ['picture', ['adjust-pose', 'annotate', 'picture-file', 'export-picture', 'remove-picture']],
      'after-groups',
      'delete',
    ]);
    // None of its picture verbs can run, so the group says why for them all.
    expect(group(build({}), 'picture')).toMatchObject({
      disabled: true,
      hint: 'This step has no picture yet',
    });
  });

  it('offers to draw the pattern of an empty step alone, with none open in Edit too', () => {
    const drawn = (state: Partial<DiagramStepActionState>) =>
      diagramStepCommand(build(state), 'draw-pattern');
    expect(drawn({ patternOpen: false })).toMatchObject({
      label: 'Draw Pattern…',
      disabled: false,
    });
    expect(drawn({ capturing: true })).toMatchObject({
      disabled: true,
      hint: diagramStepCommand(build({ capturing: true }), 'upload-picture')!.hint,
    });
    expect(drawn({ locked: true })?.disabled).toBe(true);
    expect(drawn({ readOnly: true })?.disabled).toBe(true);
    expect(drawn({ hasSource: true, hasPicture: true })).toBeNull();
    expect(drawn({ hasSource: true, linkKind: 'own', link: 'current' })).toBeNull();
  });

  it('edits the pattern a step owns, whatever is open in Edit or being captured, and a linked step’s never', () => {
    const edited = (state: Partial<DiagramStepActionState>, bound = deps()) =>
      diagramStepCommand(
        build(
          { hasSource: true, hasPicture: true, linkKind: 'own', link: 'current', ...state },
          bound
        ),
        'edit-pattern'
      );
    const bound = deps();
    const offered = edited({ patternOpen: false, capturing: true }, bound);
    expect(offered).toMatchObject({ label: 'Edit Pattern…', disabled: false });
    offered!.run();
    expect(bound.editPattern).toHaveBeenCalledOnce();
    expect(edited({ link: 'stale', poseAgain: true })?.disabled).toBe(false);
    // Nothing is opened over the only copy of a pattern that does not read.
    expect(edited({ link: 'missing' })).toMatchObject({
      disabled: true,
      hint: 'Its pattern is gone: relink it to another',
    });
    for (const held of [{ locked: true }, { readOnly: true }])
      expect(edited(held)?.disabled, JSON.stringify(held)).toBe(true);
    for (const linkKind of ['cp', 'references', 'fold'] as const)
      expect(edited({ linkKind }), linkKind).toBeNull();
    expect(diagramStepCommand(build({}), 'edit-pattern')).toBeNull();
  });

  it('leads with Refresh while the card says the picture is out of date, and keeps it in Picture otherwise', () => {
    const placed = (state: Partial<DiagramStepActionState>) => {
      const actions = build({ hasSource: true, hasPicture: true, ...state });
      return {
        first: actions
          .slice(
            0,
            actions.findIndex((action) => action.kind === 'separator')
          )
          .map((action) => action.id),
        inPicture: group(actions, 'picture')!.items.some((item) => item.id === 'refresh-picture'),
      };
    };
    for (const behind of [{ link: 'stale' }, { link: 'current', lightingChanged: true }] as const) {
      expect(placed(behind), JSON.stringify(behind)).toEqual({
        first: ['adjust-pose', 'annotate', 'duplicate', 'refresh-picture'],
        inPicture: false,
      });
    }
    // Pose Again, for a step folded part way in the simulator, the same.
    expect(placed({ link: 'stale', poseAgain: true }).first).toContain('refresh-picture');
    // Up to date, not yet known, gone, or capturing: in Picture, held or not —
    // and a flat fold missing its faces, which Refresh helps but no chip names.
    for (const state of [
      { link: 'current' },
      { link: 'current', facesMissing: true },
      { link: 'unknown' },
      { link: 'missing' },
      { link: 'stale', capturing: true },
    ] as const) {
      expect(placed(state), JSON.stringify(state)).toEqual({
        first: ['adjust-pose', 'annotate', 'duplicate'],
        inPicture: true,
      });
    }
  });

  it('leads with an enlarged step’s Update while its area changed, as Refresh is led with (review fix 4)', () => {
    const enlarged = (outOfDate: boolean) => {
      const actions = build({
        hasSource: true,
        hasPicture: true,
        enlargedArea: { number: 2, outOfDate, updating: false },
      });
      return {
        top: actions.map((action) => action.id),
        picture: group(actions, 'picture')!.items.map((item) => item.id),
      };
    };
    expect(enlarged(true).top.indexOf('update-enlarged')).toBe(
      enlarged(true).top.indexOf('duplicate') + 1
    );
    expect(enlarged(true).picture).not.toContain('update-enlarged');
    expect(enlarged(false).top).not.toContain('update-enlarged');
    expect(enlarged(false).picture).toContain('update-enlarged');
  });

  it('holds a group none of whose verbs can run, saying why', () => {
    const readOnly = build({
      readOnly: true,
      hasSource: true,
      hasPicture: true,
      placement: { size: false, position: false, newer: false },
    });
    const readOnlyHint = 'This diagram was made with a newer Ori Studio and opens read-only';
    expect(group(readOnly, 'insert')).toMatchObject({ disabled: true, hint: readOnlyHint });
    expect(group(readOnly, 'move')).toMatchObject({ disabled: true, hint: readOnlyHint });
    expect(group(readOnly, 'page')).toMatchObject({ disabled: true, hint: readOnlyHint });
    // Export changes nothing, so Picture stays open.
    expect(group(readOnly, 'picture')).toMatchObject({ disabled: false });
    expect(group(readOnly, 'picture')?.hint).toBeUndefined();
    // The only step: every reason its rows give, once each.
    expect(group(build({ index: 0, count: 1, number: 1 }), 'move')).toMatchObject({
      disabled: true,
      hint: 'Already the first step\nAlready the last step\nThe first step always starts a page',
    });
    // A newer build's step keeps its placement.
    expect(
      group(
        build({
          locked: true,
          hasSource: true,
          placement: { size: true, position: false, newer: false },
        }),
        'page'
      )
    ).toMatchObject({
      disabled: true,
      hint: 'Made with a newer Ori Studio: it can be moved or deleted, not changed',
    });
    // Any verb that can run opens it.
    expect(group(build({ index: 0 }), 'move')).toMatchObject({ disabled: false });
  });

  it('offers On the Page only for a step placed by hand', () => {
    expect(group(build({ hasSource: true }), 'page')).toBeUndefined();
    expect(
      group(build({ placement: { size: false, position: false, newer: true } }), 'page')?.items.map(
        (item) => item.id
      )
    ).toEqual(['reset-layout']);
  });

  it('offers an empty step to be a turn instead, and no other (D24)', () => {
    const bound = deps();
    diagramStepCommand(build({}, bound), 'make-turn-over')?.run();
    diagramStepCommand(build({}, bound), 'make-rotate')?.run();
    expect(bound.makeTurn).toHaveBeenNthCalledWith(1, 'turn-over');
    expect(bound.makeTurn).toHaveBeenNthCalledWith(2, 'rotate');
    for (const step of [
      { hasSource: true },
      { hasSource: true, hasPicture: true },
      { locked: true },
    ]) {
      expect(diagramStepCommand(build(step), 'make-turn-over')).toBeNull();
    }
  });

  it('runs each through its bound callback', () => {
    const bound = deps();
    const actions = build({}, bound);
    diagramStepCommand(actions, 'insert-before')?.run();
    diagramStepCommand(actions, 'insert-after')?.run();
    diagramStepCommand(actions, 'move-later')?.run();
    diagramStepCommand(actions, 'duplicate')?.run();
    diagramStepCommand(actions, 'delete')?.run();
    diagramStepCommand(build({ hasPicture: true }, bound), 'upload-picture')?.run();
    diagramStepCommand(build({ hasPicture: true }, bound), 'export-picture')?.run();
    diagramStepCommand(
      build({ hasPicture: true, hasSource: true }, bound),
      'remove-picture'
    )?.run();
    diagramStepCommand(build({}, bound), 'link-pattern')?.run();
    diagramStepCommand(build({}, bound), 'draw-pattern')?.run();
    diagramStepCommand(build({ link: 'stale' }, bound), 'refresh-picture')?.run();
    diagramStepCommand(build({}, bound), 'from-references')?.run();
    diagramStepCommand(
      build({ link: 'stale', linkKind: 'references' }, bound),
      'open-in-references'
    )?.run();
    expect(bound.fromReferences).toHaveBeenCalledOnce();
    expect(bound.openInReferences).toHaveBeenCalledOnce();
    expect(bound.linkPattern).toHaveBeenCalledOnce();
    expect(bound.drawPattern).toHaveBeenCalledOnce();
    expect(bound.refreshPicture).toHaveBeenCalledOnce();
    expect(bound.uploadPicture).toHaveBeenCalledOnce();
    expect(bound.exportPicture).toHaveBeenCalledOnce();
    expect(bound.removePicture).toHaveBeenCalledOnce();
    expect(bound.insert).toHaveBeenNthCalledWith(1, 'before');
    expect(bound.insert).toHaveBeenNthCalledWith(2, 'after');
    expect(bound.move).toHaveBeenCalledWith('later');
    expect(bound.duplicate).toHaveBeenCalledOnce();
    expect(bound.remove).toHaveBeenCalledOnce();
  });

  it('stops moving at the ends, and says why', () => {
    const first = build({ index: 0 });
    expect(diagramStepCommand(first, 'move-earlier')).toMatchObject({
      disabled: true,
      hint: 'Already the first step',
    });
    expect(diagramStepCommand(first, 'move-later')?.disabled).toBe(false);
    const last = build({ index: 2 });
    expect(diagramStepCommand(last, 'move-later')?.disabled).toBe(true);
    const only = build({ index: 0, count: 1 });
    expect(diagramStepCommand(only, 'move-earlier')?.disabled).toBe(true);
    expect(diagramStepCommand(only, 'move-later')?.disabled).toBe(true);
  });

  it('lets a step from a newer build move and go, but not be copied', () => {
    const actions = build({ locked: true });
    expect(diagramStepCommand(actions, 'duplicate')?.disabled).toBe(true);
    expect(diagramStepCommand(actions, 'duplicate')?.hint).toContain('newer Ori Studio');
    expect(diagramStepCommand(actions, 'move-earlier')?.disabled).toBe(false);
    expect(diagramStepCommand(actions, 'delete')?.disabled).toBe(false);
  });

  it('disables every edit on a read-only diagram, with the reason, but not an export', () => {
    const actions = build({ readOnly: true, hasPicture: true, hasSource: true, link: 'stale' });
    for (const action of commands(actions)) {
      // Exporting and showing the pattern in Edit change nothing in the diagram.
      if (
        action.kind !== 'command' ||
        action.id === 'export-picture' ||
        action.id === 'open-in-edit'
      )
        continue;
      expect(action.disabled, action.id).toBe(true);
      expect(action.hint, action.id).toContain('read-only');
    }
    // An export changes nothing, so it is offered wherever there is a picture.
    expect(diagramStepCommand(actions, 'export-picture')).toMatchObject({ disabled: false });
    expect(diagramStepCommand(build({ readOnly: true }), 'export-picture')).toMatchObject({
      disabled: true,
      hint: 'This step has no picture yet',
    });
  });

  it('uploads a first picture, or replaces one, and exports or removes only one there is', () => {
    const empty = build({});
    expect(diagramStepCommand(empty, 'upload-picture')).toMatchObject({
      label: 'Upload Picture…',
      disabled: false,
    });
    expect(diagramStepCommand(empty, 'export-picture')).toMatchObject({
      disabled: true,
      hint: 'This step has no picture yet',
    });
    expect(diagramStepCommand(empty, 'remove-picture')?.disabled).toBe(true);
    const pictured = build({ hasPicture: true, hasSource: true });
    expect(diagramStepCommand(pictured, 'upload-picture')?.label).toBe('Replace Picture…');
    expect(diagramStepCommand(pictured, 'export-picture')?.disabled).toBe(false);
    expect(diagramStepCommand(pictured, 'remove-picture')?.disabled).toBe(false);
    // A newer build's step is only carried: it gets no picture from this one.
    expect(diagramStepCommand(build({ locked: true }), 'upload-picture')?.disabled).toBe(true);
    // Drawn as far as this build reads it, its picture can be exported, never removed (decision 2).
    const locked = build({ locked: true, hasPicture: true, hasSource: true });
    expect(diagramStepCommand(locked, 'export-picture')?.disabled).toBe(false);
    expect(diagramStepCommand(locked, 'remove-picture')).toMatchObject({
      disabled: true,
      hint: 'Made with a newer Ori Studio: it can be moved or deleted, not changed',
    });
  });

  it('annotates only a step with a picture this build can change', () => {
    const bound = deps();
    expect(diagramStepCommand(build({}), 'annotate')).toMatchObject({
      disabled: true,
      hint: 'Give the step a picture to annotate',
    });
    diagramStepCommand(build({ hasPicture: true, hasSource: true }, bound), 'annotate')?.run();
    expect(bound.annotate).toHaveBeenCalledOnce();
    expect(
      diagramStepCommand(build({ locked: true, hasPicture: true }), 'annotate')?.disabled
    ).toBe(true);
  });

  it('offers a linked pattern’s ways as Show As, the current one checked, and Duplicate As beside Duplicate', () => {
    const bound = deps();
    const actions = build({ hasSource: true, link: 'current', showAs: 'crease-pattern' }, bound);
    const showAs = diagramStepChoice(actions, 'show-as')!;
    expect(showAs.options.map((option) => [option.label, option.checked])).toEqual([
      ['Crease Pattern', true],
      ['Folded', false],
      ['Simulated', false],
    ]);
    showAs.options[1]!.run();
    expect(bound.showAs).toHaveBeenCalledWith('folded');
    // Duplicate As is a group of its own, after Insert; Show As leads.
    const ids = actions.map((action) => action.id);
    expect(ids.indexOf('duplicate-as')).toBe(ids.indexOf('insert') + 1);
    expect(ids.indexOf('show-as')).toBe(ids.indexOf('duplicate') + 1);
    diagramStepChoice(actions, 'duplicate-as')!.options[1]!.run();
    expect(bound.duplicateAs).toHaveBeenCalledWith('folded');
    // Not for a step that is not linked to the pattern.
    expect(diagramStepChoice(build({}), 'show-as')).toBeNull();
  });

  it('offers every way for a saved Defox view, which shows none of them yet', () => {
    const showAs = diagramStepChoice(build({ link: 'current', showAs: 'none' }), 'show-as');
    expect(showAs?.options.map((option) => option.id)).toEqual([
      'crease-pattern',
      'folded',
      'simulated',
    ]);
    expect(showAs?.options.some((option) => option.checked)).toBe(false);
  });

  it('holds Show As while there is no pattern to capture from, or its region is gone', () => {
    expect(
      diagramStepChoice(build({ link: 'current', showAs: 'folded', patternOpen: false }), 'show-as')
    ).toMatchObject({
      disabled: true,
      hint: 'Its crease pattern isn’t open',
    });
    expect(
      diagramStepChoice(build({ link: 'missing', showAs: 'folded' }), 'show-as')?.disabled
    ).toBe(true);
    expect(
      diagramStepChoice(build({ link: 'current', showAs: 'folded', capturing: true }), 'show-as')
        ?.disabled
    ).toBe(true);
    expect(
      diagramStepChoice(build({ link: 'current', showAs: 'folded', readOnly: true }), 'show-as')
        ?.disabled
    ).toBe(true);
  });

  it('poses a step with a picture or a link, and not an empty or a newer build’s one', () => {
    const bound = deps();
    expect(diagramStepCommand(build({}), 'adjust-pose')).toMatchObject({
      disabled: true,
      hint: 'Give the step a picture to pose',
    });
    // A linked step not captured yet: Pose is where it chooses how to show its pattern.
    diagramStepCommand(
      build({ hasSource: true, linkKind: 'cp', link: 'current' }, bound),
      'adjust-pose'
    )?.run();
    expect(bound.adjustPose).toHaveBeenCalledOnce();
    expect(
      diagramStepCommand(build({ locked: true, hasSource: true }), 'adjust-pose')?.disabled
    ).toBe(true);
    expect(
      diagramStepCommand(build({ readOnly: true, hasSource: true }), 'adjust-pose')?.disabled
    ).toBe(true);
  });

  it('links a step to a pattern, or relinks one, only with a pattern open', () => {
    expect(diagramStepCommand(build({}), 'link-pattern')).toMatchObject({
      label: 'Link Pattern…',
      disabled: false,
    });
    expect(diagramStepCommand(build({ link: 'current' }), 'link-pattern')?.label).toBe(
      'Relink Pattern…'
    );
    expect(diagramStepCommand(build({ patternOpen: false }), 'link-pattern')).toMatchObject({
      disabled: true,
      hint: 'Open a crease pattern in Edit to link it',
    });
    expect(diagramStepCommand(build({ locked: true }), 'link-pattern')?.disabled).toBe(true);
  });

  it('refreshes a linked step only when its pattern changed, or cannot be checked yet', () => {
    const refresh = (state: Partial<DiagramStepActionState>) =>
      diagramStepCommand(build({ hasSource: true, ...state }), 'refresh-picture');
    expect(refresh({ link: 'stale' })?.disabled).toBe(false);
    expect(refresh({ link: 'current' })).toMatchObject({
      disabled: true,
      hint: 'Already shows its pattern as it is',
    });
    expect(refresh({ link: 'missing' })).toMatchObject({
      disabled: true,
      hint: 'Its pattern is gone: relink it to another',
    });
    expect(refresh({ link: 'unknown' })?.disabled).toBe(false);
    expect(refresh({ link: 'unknown', patternOpen: false })?.disabled).toBe(true);
    // A 3D picture lit by an old style relights, even when its pattern is as it was.
    expect(refresh({ link: 'current', lightingChanged: true })?.disabled).toBe(false);
    expect(refresh({ link: 'missing', lightingChanged: true })?.disabled).toBe(true);
    // Not on a step that is not linked.
    expect(refresh({ link: null })).toBeNull();
  });

  // Every flat capture keeps its faces on the paper now (Revision 2), and an
  // enlarged step's frame anchors to them. A step captured before reads
  // current, so Refresh was disabled — while the enlarged step's notice says
  // "Refresh step N to anchor the frame".
  it('refreshes a current flat fold captured before its faces on the paper were kept', () => {
    const refresh = (state: Partial<DiagramStepActionState>) =>
      diagramStepCommand(
        build({ hasSource: true, facesMissing: true, ...state }),
        'refresh-picture'
      );
    expect(refresh({ link: 'current' })).toMatchObject({
      label: 'Refresh Picture',
      disabled: false,
    });
    expect(refresh({ link: 'current' })?.hint).toBeUndefined();
    expect(refresh({ link: 'stale' })?.disabled).toBe(false);
    // Still not without its pattern, or while it captures.
    expect(refresh({ link: 'missing' })?.disabled).toBe(true);
    expect(refresh({ link: 'unknown', patternOpen: false })?.disabled).toBe(true);
    expect(refresh({ link: 'current', capturing: true })?.disabled).toBe(true);
  });

  // An x-ray's window draws the creases of the faces it shows from what the capture kept (R3-16b B). A step captured
  // before reads current, so Refresh is offered to keep them.
  it('refreshes a current x-rayed flat fold whose faces were kept before their creases', () => {
    const refresh = (state: Partial<DiagramStepActionState>) =>
      diagramStepCommand(build({ hasSource: true, ...state }), 'refresh-picture');
    expect(refresh({ link: 'current', creasesMissing: true })).toMatchObject({
      label: 'Refresh Picture',
      disabled: false,
    });
    expect(refresh({ link: 'current', creasesMissing: true })?.hint).toBeUndefined();
    expect(refresh({ link: 'current', creasesMissing: false })?.disabled).toBe(true);
    expect(refresh({ link: 'current', creasesMissing: true, capturing: true })?.disabled).toBe(
      true
    );
  });

  // A folded link saved before links kept their sheet's drawn lines cannot
  // tell an aux edit since: it reads current, so Refresh was disabled on a
  // picture that may be behind its pattern's aux lines.
  it('refreshes a current folded step whose link cannot tell an aux edit', () => {
    const refresh = (state: Partial<DiagramStepActionState>) =>
      diagramStepCommand(
        build({ hasSource: true, drawnLinesUntracked: true, ...state }),
        'refresh-picture'
      );
    expect(refresh({ link: 'current' })).toMatchObject({
      label: 'Refresh Picture',
      disabled: false,
    });
    expect(refresh({ link: 'current' })?.hint).toBeUndefined();
    // Still not without its pattern, or while it captures.
    expect(refresh({ link: 'missing' })?.disabled).toBe(true);
    expect(refresh({ link: 'current', capturing: true })?.disabled).toBe(true);
  });

  it('poses again a step folded part way in the simulator, which only Pose captures', () => {
    const refresh = (state: Partial<DiagramStepActionState>) =>
      diagramStepCommand(build({ hasSource: true, poseAgain: true, ...state }), 'refresh-picture');
    expect(refresh({ link: 'stale' })).toMatchObject({ label: 'Pose Again', disabled: false });
    expect(refresh({ link: 'current' })).toMatchObject({ label: 'Pose Again', disabled: true });
  });

  it('updates an enlarged step from its area, beside Refresh Picture, only while the area is there (review fix 4)', () => {
    const bound = deps();
    const stale = { number: 22, outOfDate: true, updating: false };
    expect(
      diagramStepCommand(build({ hasSource: true, hasPicture: true }), 'update-enlarged')
    ).toBeNull();
    const enlarged = build(
      { link: 'current', hasSource: true, hasPicture: true, enlargedArea: stale },
      bound
    );
    // Up to date with its area, it waits beside Refresh Picture.
    const current = build({
      link: 'current',
      hasSource: true,
      hasPicture: true,
      enlargedArea: { ...stale, outOfDate: false },
    });
    const ids = group(current, 'picture')!.items.map((item) => item.id);
    expect(ids.indexOf('update-enlarged')).toBe(ids.indexOf('refresh-picture') + 1);
    const update = diagramStepCommand(enlarged, 'update-enlarged')!;
    // Its tooltip names the area it updates from, as the card's menu shows it (review of review fix 4).
    expect(update).toMatchObject({
      label: 'Update',
      disabled: false,
      hint: 'Place the frame again from step {{number}}’s area as it is now',
    });
    update.run();
    expect(bound.updateEnlarged).toHaveBeenCalledOnce();
    // An upload is enlarged too: the verb follows the frame, not a link.
    expect(
      diagramStepCommand(
        build({ hasSource: true, hasPicture: true, enlargedArea: stale }),
        'update-enlarged'
      )
    ).not.toBeNull();
    const held = (state: Partial<DiagramStepActionState>) =>
      diagramStepCommand(
        build({ hasSource: true, enlargedArea: { ...stale, number: 2 }, ...state }),
        'update-enlarged'
      );
    expect(held({ capturing: true })).toMatchObject({
      disabled: true,
      hint: 'Its picture is being captured',
    });
    expect(held({ readOnly: true })?.disabled).toBe(true);
  });

  it('holds Update on a step up to date with its area, as Refresh Picture is held, and waits while it runs (review of review fix 4)', () => {
    const bound = deps();
    const current = diagramStepCommand(
      build(
        {
          hasSource: true,
          hasPicture: true,
          enlargedArea: { number: 22, outOfDate: false, updating: false },
        },
        bound
      ),
      'update-enlarged'
    )!;
    expect(current).toMatchObject({
      disabled: true,
      hint: 'Up to date with step {{number}}’s area',
    });
    const running = diagramStepCommand(
      build(
        {
          hasSource: true,
          hasPicture: true,
          enlargedArea: { number: 22, outOfDate: true, updating: true },
        },
        bound
      ),
      'update-enlarged'
    )!;
    expect(running).toMatchObject({
      disabled: false,
      waiting: true,
      hint: 'Its picture is being captured',
    });
    running.run();
    expect(bound.updateEnlarged).not.toHaveBeenCalled();
  });

  it('offers Update All on the step that holds the area, held while none is out of date (review of review fix 4)', () => {
    const bound = deps();
    expect(
      diagramStepCommand(build({ hasSource: true, hasPicture: true }), 'update-all-enlarged')
    ).toBeNull();
    const held = diagramStepCommand(
      build({ hasSource: true, hasPicture: true, heldAreas: { outOfDate: 0 } }),
      'update-all-enlarged'
    );
    expect(held).toMatchObject({
      label: 'Update All',
      disabled: true,
      hint: 'Every step enlarged from this area is up to date',
    });
    const offered = diagramStepCommand(
      build({ hasSource: true, hasPicture: true, heldAreas: { outOfDate: 2 } }, bound),
      'update-all-enlarged'
    )!;
    expect(offered).toMatchObject({ disabled: false });
    expect(offered.hint).toMatch(/^Place the frame again on each step enlarged from this area/);
    offered.run();
    expect(bound.updateAllEnlarged).toHaveBeenCalledOnce();
  });

  it('shows a linked step’s pattern in Edit, even on a read-only diagram, while one is open', () => {
    const bound = deps();
    const open = diagramStepCommand(
      build({ link: 'current', readOnly: true }, bound),
      'open-in-edit'
    );
    expect(open?.disabled).toBe(false);
    open?.run();
    expect(bound.openInEdit).toHaveBeenCalledOnce();
    expect(
      diagramStepCommand(build({ link: 'current', patternOpen: false }), 'open-in-edit')
    ).toMatchObject({
      disabled: true,
      hint: 'Its crease pattern isn’t open',
    });
  });

  it('offers Add and Remove Fold Lines each while it has something to do, in Picture', () => {
    const bound = deps();
    const flat = (state: Partial<DiagramStepActionState>) =>
      build({ link: 'current', hasPicture: true, hasSource: true, ...state }, bound);
    const picture = (state: Partial<DiagramStepActionState>) =>
      group(flat(state), 'picture')!
        .items.map((item) => item.id)
        .filter((id) => id.endsWith('fold-lines'));
    // A surface with a switch in their place asks for neither.
    expect(picture({})).toEqual([]);
    expect(picture({ foldLines: { add: false, remove: false } })).toEqual([]);
    expect(picture({ foldLines: { add: true, remove: false } })).toEqual(['add-fold-lines']);
    expect(picture({ foldLines: { add: false, remove: true } })).toEqual(['remove-fold-lines']);

    const both = { foldLines: { add: true, remove: true } };
    const add = diagramStepCommand(flat(both), 'add-fold-lines');
    const remove = diagramStepCommand(flat(both), 'remove-fold-lines');
    expect([add?.label, remove?.label]).toEqual(['Add Fold Lines', 'Remove Fold Lines']);
    add?.run();
    remove?.run();
    expect(vi.mocked(bound.switchFoldLines).mock.calls).toEqual([[true], [false]]);
    expect(diagramStepCommand(flat({ ...both, readOnly: true }), 'add-fold-lines')?.disabled).toBe(
      true
    );
  });

  describe('a step sent from References', () => {
    const sent = (state: Partial<DiagramStepActionState> = {}, bound = deps()) =>
      build(
        { link: 'stale', linkKind: 'references', hasPicture: true, hasSource: true, ...state },
        bound
      );

    it('is never refreshed and never shown in Edit: it leads back to its sheet', () => {
      const actions = sent();
      expect(diagramStepCommand(actions, 'refresh-picture')).toBeNull();
      expect(diagramStepCommand(actions, 'open-in-edit')).toBeNull();
      expect(diagramStepCommand(actions, 'open-in-references')).toMatchObject({
        label: 'Open in References',
        disabled: false,
      });
      // Linking one to a pattern is a link, not a relink.
      expect(diagramStepCommand(actions, 'link-pattern')?.label).toBe('Link Pattern…');
    });

    it('replaces its card from the References browser, while the pattern is open and it can change', () => {
      const bound = deps();
      const replace = diagramStepCommand(sent({}, bound), 'replace-from-references');
      expect(replace).toMatchObject({ label: 'Replace from References…', disabled: false });
      replace?.run();
      expect(bound.replaceFromReferences).toHaveBeenCalledOnce();
      expect(
        diagramStepCommand(sent({ patternOpen: false }), 'replace-from-references')
      ).toMatchObject({
        disabled: true,
        hint: 'Its crease pattern isn’t open',
      });
      expect(
        diagramStepCommand(sent({ readOnly: true }), 'replace-from-references')?.disabled
      ).toBe(true);
      expect(diagramStepCommand(sent({ locked: true }), 'replace-from-references')?.disabled).toBe(
        true
      );
      // Only a References step has a card to replace.
      expect(
        diagramStepCommand(
          build({ link: 'current', linkKind: 'cp', hasSource: true }),
          'replace-from-references'
        )
      ).toBeNull();
    });

    it('offers Make Marks Editable where its card’s marks are part of its picture, between Replace and Open (17e)', () => {
      const bound = deps();
      // Lifted already, or nothing to lift: no verb at all.
      expect(diagramStepCommand(sent(), 'make-marks-editable')).toBeNull();
      const actions = sent({ cardMarks: { lifted: 12, total: 12, fits: true } }, bound);
      const make = diagramStepCommand(actions, 'make-marks-editable');
      expect(make).toMatchObject({ label: 'Make Marks Editable', disabled: false });
      make?.run();
      expect(bound.makeMarksEditable).toHaveBeenCalledOnce();
      const ids = group(actions, 'picture')!.items.map((action) => action.id);
      expect(ids.indexOf('make-marks-editable')).toBe(ids.indexOf('replace-from-references') + 1);
      expect(ids.indexOf('open-in-references')).toBe(ids.indexOf('make-marks-editable') + 1);
      // It splits the card the step already has: no pattern need be open.
      expect(
        diagramStepCommand(
          sent({ cardMarks: { lifted: 12, total: 12, fits: true }, patternOpen: false }),
          'make-marks-editable'
        )?.disabled
      ).toBe(false);
      expect(
        diagramStepCommand(
          sent({ cardMarks: { lifted: 12, total: 12, fits: true }, readOnly: true }),
          'make-marks-editable'
        )?.disabled
      ).toBe(true);
    });

    it('shows Make Marks Editable disabled, with how many marks the step would hold, past what a step holds (17e)', () => {
      // A t that sets the count, as i18next does.
      const counting = ((
        _key: string,
        fallback: string,
        options?: { count?: number; max?: number }
      ) =>
        fallback
          .replace('{{count}}', String(options?.count))
          .replace('{{max}}', String(options?.max))) as unknown as TFunction;
      const make = diagramStepCommand(
        sent({ cardMarks: { lifted: 612, total: 612, fits: false } }, { ...deps(), t: counting }),
        'make-marks-editable'
      );
      expect(make).toMatchObject({ disabled: true, hint: '612 marks: a step holds 500' });
      // The author's own among them: says so, as deleting some would make room.
      const crowded = diagramStepCommand(
        sent({ cardMarks: { lifted: 10, total: 501, fits: false } }, { ...deps(), t: counting }),
        'make-marks-editable'
      );
      expect(crowded).toMatchObject({
        disabled: true,
        hint: '501 marks with yours: a step holds 500',
      });
      expect(
        diagramStepCommand(
          sent({ cardMarks: { lifted: 12, total: 12, fits: true }, locked: true }),
          'make-marks-editable'
        )
      ).toMatchObject({
        disabled: true,
        hint: 'Made with a newer Ori Studio: it can be moved or deleted, not changed',
      });
    });

    it('opens its sheet on a read-only diagram too, while the pattern is open', () => {
      expect(diagramStepCommand(sent({ readOnly: true }), 'open-in-references')?.disabled).toBe(
        false
      );
      expect(diagramStepCommand(sent({ patternOpen: false }), 'open-in-references')).toMatchObject({
        disabled: true,
        hint: 'Its crease pattern isn’t open',
      });
    });
  });

  it('fills an empty step from References, while a pattern is open to plan', () => {
    expect(diagramStepCommand(build({}), 'from-references')).toMatchObject({
      label: 'From References…',
      disabled: false,
    });
    expect(diagramStepCommand(build({ patternOpen: false }), 'from-references')).toMatchObject({
      disabled: true,
      hint: 'Open a crease pattern in Edit to plan its folds',
    });
    expect(diagramStepCommand(build({ locked: true }), 'from-references')?.disabled).toBe(true);
    expect(diagramStepCommand(build({ readOnly: true }), 'from-references')?.disabled).toBe(true);
    // Only for an empty step: the header's From References… adds after one with a picture.
    expect(
      diagramStepCommand(build({ hasSource: true, hasPicture: true }), 'from-references')
    ).toBeNull();
  });

  it('holds the picture verbs while a capture runs, and removes a link with no picture yet', () => {
    const capturing = build({ link: 'stale', hasSource: true, capturing: true });
    for (const id of [
      'upload-picture',
      'link-pattern',
      'refresh-picture',
      'remove-picture',
    ] as const) {
      expect(diagramStepCommand(capturing, id), id).toMatchObject({
        disabled: true,
        hint: 'Its picture is being captured',
      });
    }
    // Linked, not yet posed: nothing to export, but a link to take away.
    const unposed = build({ link: 'current', hasSource: true, hasPicture: false });
    expect(diagramStepCommand(unposed, 'export-picture')?.disabled).toBe(true);
    expect(diagramStepCommand(unposed, 'remove-picture')?.disabled).toBe(false);
  });

  it('marks Delete as the dangerous one', () => {
    const actions = build({});
    expect(diagramStepCommand(actions, 'delete')?.danger).toBe(true);
    expect(diagramStepCommand(actions, 'duplicate')?.danger).toBeUndefined();
  });

  describe('a step linked to a Fold step (fold-workspace D17)', () => {
    const fold = (state: Partial<DiagramStepActionState> = {}) =>
      build({
        linkKind: 'fold',
        link: 'stale',
        hasSource: true,
        hasPicture: true,
        showAs: 'folded',
        patternOpen: false,
        ...state,
      });

    it('is refreshed and shown as from Fold, with no crease pattern open in Edit', () => {
      const bound = deps();
      const actions = fold();
      expect(diagramStepCommand(actions, 'refresh-picture')).toMatchObject({ disabled: false });
      expect(diagramStepCommand(actions, 'open-in-edit')).toBeNull();
      expect(diagramStepCommand(actions, 'open-in-fold')).toMatchObject({
        label: 'Open in Fold',
        disabled: false,
      });
      diagramStepCommand(
        build({ linkKind: 'fold', link: 'current', hasSource: true }, bound),
        'open-in-fold'
      )?.run();
      expect(bound.openInFold).toHaveBeenCalledOnce();
    });

    it('shows its crease pattern or its folded form, never simulated', () => {
      expect(diagramStepChoice(fold(), 'show-as')?.options.map((option) => option.id)).toEqual([
        'crease-pattern',
        'folded',
      ]);
      expect(diagramStepChoice(fold(), 'show-as')?.disabled).toBe(false);
    });

    it('says why it cannot be refreshed: up to date, or its step gone from Fold', () => {
      expect(diagramStepCommand(fold({ link: 'current' }), 'refresh-picture')).toMatchObject({
        disabled: true,
        hint: 'Already shows its step as it is',
      });
      const missing = fold({ link: 'missing' });
      expect(diagramStepCommand(missing, 'refresh-picture')).toMatchObject({
        disabled: true,
        hint: expect.stringContaining('Fold'),
      });
      expect(diagramStepCommand(missing, 'open-in-fold')?.disabled).toBe(true);
      // Not checked yet, a capture finds out.
      expect(diagramStepCommand(fold({ link: 'unknown' }), 'refresh-picture')?.disabled).toBe(
        false
      );
    });

    it('opens on a read-only diagram too', () => {
      expect(
        diagramStepCommand(fold({ readOnly: true, link: 'current' }), 'open-in-fold')?.disabled
      ).toBe(false);
    });
  });

  it('fills an empty step from Fold, only while the project has a Fold step to pull', () => {
    expect(diagramStepCommand(build({}), 'from-fold')).toBeNull();
    const bound = deps();
    const offered = build({ foldSteps: true }, bound);
    expect(diagramStepCommand(offered, 'from-fold')).toMatchObject({
      label: 'From Fold…',
      disabled: false,
    });
    diagramStepCommand(offered, 'from-fold')?.run();
    expect(bound.fromFold).toHaveBeenCalledOnce();
    expect(diagramStepCommand(build({ foldSteps: true, hasSource: true }), 'from-fold')).toBeNull();
  });

  it('fills an empty step from files, with or without a pattern open, as its card’s Import menu does', () => {
    const bound = deps();
    const offered = build({ patternOpen: false }, bound);
    expect(diagramStepCommand(offered, 'import-steps')).toMatchObject({
      label: 'From File (CP, Defox)…',
      disabled: false,
    });
    diagramStepCommand(offered, 'import-steps')?.run();
    expect(bound.importSteps).toHaveBeenCalledOnce();
    expect(diagramStepCommand(build({ locked: true }), 'import-steps')?.disabled).toBe(true);
    expect(diagramStepCommand(build({ readOnly: true }), 'import-steps')?.disabled).toBe(true);
    expect(diagramStepCommand(build({ capturing: true }), 'import-steps')?.disabled).toBe(true);
    // Only for an empty step: the header's Import steps… adds after one with a picture.
    expect(
      diagramStepCommand(build({ hasSource: true, hasPicture: true }), 'import-steps')
    ).toBeNull();
  });
});

describe('placementState', () => {
  it('says what of a step is placed by hand, and nothing for a step placed nowhere', () => {
    expect(placementState({})).toEqual({});
    expect(placementState({ place: { scale: { frameMm: 40 } } })).toEqual({
      placement: { size: true, position: false, newer: false },
    });
    expect(placementState({ place: { text: [1, 0] } })).toEqual({
      placement: { size: false, position: true, newer: false },
    });
    expect(placementState({ placeNewer: { basis: 2 } })).toEqual({
      placement: { size: false, position: false, newer: true },
    });
  });
});
