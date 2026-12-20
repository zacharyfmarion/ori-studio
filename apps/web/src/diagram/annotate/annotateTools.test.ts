import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { SHORTCUT_DEFINITIONS } from '../../keyboard/shortcuts';
import {
  ANNOTATE_TOOL_GROUPS,
  annotateToolBlocker,
  annotateToolHelp,
  annotateToolHint,
  annotationLabel,
  drawingKind,
  drawingLook,
  EDIT_PATH,
  isClickTool,
  isPickTool,
  LINE_TOOL,
  LINE_TYPE_SHORTCUTS,
  lineTypeForShortcut,
  toolForShortcut,
  type AnnotateToolHost,
} from './annotateTools';
import { ANNOTATION_KINDS, SOLID_ARROW_LOOK } from './annotationModel';
import { DIAGRAM_LINE_TYPES, isLineKind } from './lineTypes';

describe('the rail', () => {
  it('lays a white arrow in the solid arrow’s look with the Solid Arrow, named by its look in the list (15d)', () => {
    const t = i18n.getFixedT('en');
    expect(drawingKind('solid-arrow', 'valley')).toBe('white-arrow');
    expect(drawingLook('solid-arrow')).toEqual(SOLID_ARROW_LOOK);
    // Every other tool lays its kind as it is — but the Enlarge tools, each an area in a shape of its own (Revision 2).
    expect(drawingLook('white-arrow')).toEqual({});
    expect(drawingKind('enlarge', 'valley')).toBe('zoom');
    expect(drawingKind('enlarge-frame', 'valley')).toBe('zoom');
    expect(drawingLook('enlarge')).toEqual({ shape: 'circle' });
    expect(drawingLook('enlarge-frame')).toEqual({ shape: 'rounded' });
    // The Push Arrow tool lays the shape chosen in its tool hint, and no other tool takes one.
    expect(drawingLook('push-arrow', undefined, undefined, undefined, 'straight')).toEqual({
      pushShape: 'straight',
    });
    expect(drawingLook('white-arrow', undefined, undefined, undefined, 'straight')).toEqual({});
    expect(isClickTool('solid-arrow')).toBe(false);
    expect(annotationLabel(t, { kind: 'white-arrow', fill: 'black' })).toBe('Solid Arrow');
    expect(annotationLabel(t, { kind: 'white-arrow' })).toBe('White Arrow');
  });

  it('groups every tool once, after Select and Edit Path: one Line tool for the four lines (15a, 17a), the pleat, solid and repeat arrows among the arrows (15c, 15d), equal divisions, the close-up and the two Enlarge tools among the marks (Revision 2, 15f)', () => {
    expect(ANNOTATE_TOOL_GROUPS).toEqual([
      { id: 'select', tools: [null, 'edit-path'] },
      {
        id: 'arrows',
        tools: [
          'valley-arrow',
          'mountain-arrow',
          'fold-unfold-arrow',
          'pleat-arrow',
          'push-arrow',
          'white-arrow',
          'solid-arrow',
          'repeat-arrow',
        ],
      },
      { id: 'lines', tools: ['line', 'angle-bisector'] },
      // The two equality marks side by side (ED8).
      // Enlarge and Enlarge in Frame after Close-Up (Z1). The star after the circle, the eye after equal divisions, X-Ray
      // after Enlarge in Frame (Revision 3, R3-25 A).
      {
        id: 'marks',
        tools: [
          'circle',
          'star',
          'right-angle',
          'angle-mark',
          'divisions',
          'eye',
          'close-up',
          'enlarge',
          'enlarge-frame',
          'x-ray',
        ],
      },
      // The two shapes in a group of their own after Marks, as Affinity's rail has them (Revision 3, R3-25 A), and the
      // Shade, which tones an area.
      { id: 'shapes', tools: ['oval', 'rectangle', 'shade'] },
      { id: 'text', tools: ['label', 'callout'] },
    ]);
    // Every kind is drawn by a tool: each its own, the lines by Line in each
    // type, the angle mark by its picks (alone, or with a bisector's line) and
    // the shade by its corners' —
    // but the turn signs, which none draws: turning the model over or round is
    // a step between steps (D22; Zach, 2026-10-05) — and a pinch's uncreased
    // rest, a Fold step's mark. The enlarge area is laid by two tools of its
    // own, one for each shape (Revision 2).
    const drawn = ANNOTATE_TOOL_GROUPS.flatMap((group) => group.tools).flatMap((tool) =>
      isPickTool(tool)
        ? [tool === 'shade' ? tool : ('angle-mark' as const)]
        : DIAGRAM_LINE_TYPES.map((type) => drawingKind(tool, type))
    );
    expect([...new Set(drawn.filter((kind) => kind !== null))].sort()).toEqual(
      ANNOTATION_KINDS.filter(
        (kind) => kind !== 'turn-over' && kind !== 'rotate' && kind !== 'uncreased-line'
      ).sort()
    );
    // Nor has either a key: plain T, Turn Over's, picks nothing in the Diagram; R, Rotate's, picks the Rectangle
    // now, and Shift+O the Oval, the Circle's O paired (Revision 3, R3-25 A).
    const plain = SHORTCUT_DEFINITIONS.filter((definition) => definition.scope === 'diagram')
      .flatMap((definition) => definition.defaultChords)
      .filter((chord) => !chord.primary && !chord.ctrl && !chord.meta && !chord.alt && !chord.shift)
      .map((chord) => chord.key);
    expect(plain).toContain('t');
    expect(plain).toContain('space');
    expect(plain.filter((key) => key === 'r')).toEqual(['r']);
    expect(toolForShortcut('diagram.toolRectangle')).toBe('rectangle');
    expect(toolForShortcut('diagram.toolShade')).toBe('shade');
    expect(toolForShortcut('diagram.toolOval')).toBe('oval');
    // D divides (ED8), and picks Equal Divisions; E enlarges, Shift+E in a frame (Z1).
    expect(plain).toContain('d');
    expect(toolForShortcut('diagram.toolDivisions')).toBe('divisions');
    expect(plain).toContain('e');
    expect(toolForShortcut('diagram.toolEnlarge')).toBe('enlarge');
    expect(toolForShortcut('diagram.toolEnlargeFrame')).toBe('enlarge-frame');
    // Y for the eye (Revision 3, R3-25 A), free in the Diagram's scope and the global one.
    expect(plain.filter((key) => key === 'y')).toEqual(['y']);
    expect(toolForShortcut('diagram.toolEye')).toBe('eye');
    const lines = ['valley-line', 'mountain-line', 'hidden-line', 'solid-line'];
    expect(DIAGRAM_LINE_TYPES.map((type) => drawingKind('line', type))).toEqual(lines);
    expect(ANNOTATION_KINDS.filter(isLineKind)).toEqual(lines);
  });

  it('keeps the three first line keys and Solid’s (17a), each picking a line type rather than a tool', () => {
    expect(LINE_TYPE_SHORTCUTS).toEqual({
      valley: 'diagram.toolValleyLine',
      mountain: 'diagram.toolMountainLine',
      hidden: 'diagram.toolHiddenLine',
      solid: 'diagram.toolSolidLine',
    });
    expect(
      DIAGRAM_LINE_TYPES.map((type) => lineTypeForShortcut(LINE_TYPE_SHORTCUTS[type]))
    ).toEqual(DIAGRAM_LINE_TYPES);
    expect(DIAGRAM_LINE_TYPES.map((type) => toolForShortcut(LINE_TYPE_SHORTCUTS[type]))).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(lineTypeForShortcut('diagram.toolValleyArrow')).toBeUndefined();
  });
});

describe('the tool window', () => {
  const t = i18n.t.bind(i18n);
  const mac: AnnotateToolHost = { coarse: false, primary: 'Cmd', alt: 'Option' };
  const ends = 'Hold Cmd to put an end down anywhere, without snapping.';
  const picks = 'Hold Cmd to put a point down anywhere, without snapping.';

  it('says each tool’s name, how to use it, and the keys it honours (decision 7)', () => {
    const hints = Object.fromEntries(
      ANNOTATE_TOOL_GROUPS.flatMap((group) => group.tools).map((tool) => [
        tool ?? 'select',
        annotateToolHint(t, tool, null, mac),
      ])
    );
    expect(hints).toEqual({
      // None for Select, where Annotate rests, as Edit's Box Select has none (review).
      select: null,
      // An arrow snaps nowhere (Zach, 2026-10-05): no key to put it down freely.
      'edit-path': {
        title: 'Edit Path',
        instructions: 'Select a fold arrow or a white arrow to shape it.',
        modifiers: [
          'Shift-drag a node to move it only across, up and down, or at 45°.',
          'Shift-drag a handle to turn it in 15° steps.',
          'Option-drag a smooth node’s handle to move it alone: the node becomes a corner.',
        ],
      },
      'valley-arrow': {
        title: 'Valley Fold Arrow',
        instructions: 'Drag from where the paper starts to where it lands.',
        modifiers: [],
      },
      'mountain-arrow': {
        title: 'Mountain Fold Arrow',
        instructions: 'Drag from where the paper starts to where it lands.',
        modifiers: [],
      },
      'fold-unfold-arrow': {
        title: 'Fold and Unfold Arrow',
        instructions:
          'Drag from where the paper starts to where it lands: it folds over, then back.',
        modifiers: [],
      },
      // Never snapped, as every arrow (15c).
      'pleat-arrow': {
        title: 'Pleat Arrow',
        instructions: 'Drag the way the paper is pleated or crimped.',
        modifiers: [],
      },
      'push-arrow': {
        title: 'Push Arrow',
        instructions: 'Drag toward the place to push.',
        modifiers: [],
      },
      'white-arrow': {
        title: 'White Arrow',
        instructions: 'Drag from where the paper starts to where it goes. Shape it with Edit Path.',
        modifiers: [],
      },
      // A white arrow in a look of its own (15d): drawn and shaped as one.
      'solid-arrow': {
        title: 'Solid Arrow',
        instructions: 'Drag from where the paper starts to where it goes. Shape it with Edit Path.',
        modifiers: [],
      },
      // Harbin's repeat symbol, after Lang: its count is the selected arrow's, in Layers.
      'repeat-arrow': {
        title: 'Repeat Arrow',
        instructions: 'Drag toward where the step is repeated. Set how many times in Layers.',
        modifiers: [],
      },
      line: { title: 'Line', instructions: 'Drag along the crease.', modifiers: [ends] },
      circle: {
        title: 'Circle',
        instructions:
          'Drag between opposite corners to bound the circle. Click for a small circle.',
        modifiers: ['Hold Cmd to put it down anywhere, without snapping.'],
      },
      // Put down as a circle is; turned in 15° steps with Select, or with the Star still in hand (Revision 3, R3-24 A,
      // R3-28 A; 18d).
      star: {
        title: 'Star',
        instructions: 'Click a point to mark it with a star.',
        modifiers: [
          'Hold Cmd to put it down anywhere, without snapping.',
          'Shift-drag a round handle at a corner to turn it in 15° steps.',
        ],
      },
      // Put down freely, a drag setting the way it looks and Shift holding that to 15° steps, as its box's handles do (Revision 3,
      // R3-8 A, R3-28 A): laying it turns nothing (18c review).
      eye: {
        title: 'Eye',
        instructions:
          'Drag from where the viewer stands toward what they look at, or click to look at the middle.',
        modifiers: [
          'Shift-drag to set the way it looks in 15° steps.',
          'Shift-drag a round handle at a corner to turn it in 15° steps.',
        ],
      },
      'right-angle': {
        title: 'Right Angle',
        instructions:
          'Click inside a right angle to mark it, or drag from a corner into the angle.',
        modifiers: [
          'Shift-drag to open it in 45° steps where it finds no right angle.',
          'Hold Cmd to put the corner it marks down anywhere, without snapping.',
        ],
      },
      // Its words are typed in the Layers pane, not in the window that says so.
      label: {
        title: 'Label',
        instructions: 'Click where the label goes, then type it in the Layers pane.',
        modifiers: [],
      },
      callout: {
        title: 'Callout',
        instructions:
          'Drag from a point to where the box goes, or click the point, then type its words in the Layers pane.',
        modifiers: ['Hold Cmd to put its point down anywhere, without snapping.'],
      },
      'angle-bisector': {
        title: 'Angle Bisector',
        instructions:
          'Click three points, the vertex second, or two lines; then the line it runs to.',
        modifiers: [picks],
      },
      'angle-mark': {
        title: 'Equal Angles',
        instructions: 'Click a point on one arm, the vertex, then a point on the other arm.',
        modifiers: [picks],
      },
      // Its count is typed next, and its offset set with Select: the window
      // says so, the ⌘ line every line's end has, and Shift's halves (Revision 2).
      divisions: {
        title: 'Equal Divisions',
        instructions:
          'Drag along a line from one end to the other, or click it, to divide it. Set the number of parts in Layers. With Select, drag the mark to set how far off the line it sits.',
        modifiers: [ends, 'With Select, Shift-drag the mark to move its line by half millimetres.'],
      },
      // Its rings are moved and sized with Select: the window says how, and Shift's halves (15f).
      'close-up': {
        title: 'Close-Up',
        instructions:
          'Drag between opposite corners of the area to show larger. Click for a standard size. With Select, drag either circle to move it, or its ring to resize it.',
        modifiers: ['Shift-drag the close-up’s ring to scale it by halves.'],
      },
      // A circle from its middle, never snapped, as a close-up's area (Revision 2, S1).
      enlarge: {
        title: 'Enlarge',
        instructions:
          'Drag between opposite corners of an area to mark it for an enlarged step. Click for a standard size.',
        modifiers: [],
      },
      // Corner to corner: Shift makes it square, Alt draws it from its middle (S2).
      'enlarge-frame': {
        title: 'Enlarge in Frame',
        instructions:
          'Drag from corner to corner round an area to mark it for an enlarged step. Click for a standard size.',
        modifiers: ['Shift-drag to make it square.', 'Option-drag to draw it out from its middle.'],
      },
      // Enlarge's circle, from its middle, never snapped; then its Depth is typed (Revision 3, R3-12 A, R3-14 A).
      'x-ray': {
        title: 'X-Ray',
        instructions:
          'Drag between opposite corners of an area to see through its top layer. Click for a standard size. Set the depth in Layers.',
        modifiers: [],
      },
      // Laid as Enlarge in Frame's area is, a click its standard size, put down freely (R3-24 A); its box resized by
      // R3-29c A's keys, with Select or with its tool still in hand (Revision 3; 18d review).
      oval: {
        title: 'Oval',
        instructions:
          'Drag from corner to corner round an area to ring it. Click for a standard size.',
        modifiers: [
          'Shift-drag to make it a circle.',
          'Option-drag to draw it out from its middle.',
          'Shift-drag a square to keep its proportions, or a round handle to turn it in 15° steps.',
          'Option-drag a square to resize it about its middle.',
        ],
      },
      rectangle: {
        title: 'Rectangle',
        instructions:
          'Drag from corner to corner round an area to ring it. Click for a standard size.',
        modifiers: [
          'Shift-drag to make it square.',
          'Option-drag to draw it out from its middle.',
          'Shift-drag a square to keep its proportions, or a round handle to turn it in 15° steps.',
          'Option-drag a square to resize it about its middle.',
        ],
      },
      // A press at each corner, snapped as a pick tool's points are; the first corner again lays it.
      shade: {
        title: 'Shade',
        instructions:
          'Click each corner of the area to shade, then click the first corner again to finish.',
        modifiers: [picks],
      },
    });
  });

  it('holds the Enlarge tools on an enlarged step, saying why, and no other (Revision 2)', () => {
    for (const tool of ANNOTATE_TOOL_GROUPS.flatMap((group) => group.tools)) {
      const enlargeTool = tool === 'enlarge' || tool === 'enlarge-frame';
      expect(annotateToolBlocker(t, tool, { enlarged: true })).toBe(
        enlargeTool
          ? 'This step is already enlarged — draw the area on a step that shows the whole model'
          : null
      );
      expect(annotateToolBlocker(t, tool, { enlarged: false })).toBeNull();
    }
  });

  it('says what a pick tool’s next press is for, and why its last drew nothing (15b)', () => {
    const hint = (
      tool: 'angle-bisector' | 'angle-mark' | 'shade',
      progress: Parameters<typeof annotateToolHint>[4]
    ) => annotateToolHint(t, tool, null, mac, progress)!.instructions;
    expect(hint('angle-bisector', { step: 'vertex', refusal: null })).toBe(
      'Click the angle’s vertex.'
    );
    expect(hint('angle-bisector', { step: 'line-end', refusal: null })).toBe(
      'Click the line it runs to, or where it ends.'
    );
    expect(hint('angle-bisector', { step: 'first', refusal: 'no-angle' })).toBe(
      'Those make no angle. Click a point on one arm of the angle, or a line.'
    );
    expect(hint('angle-mark', { step: 'other-arm', refusal: null })).toBe(
      'Click a point on the other arm.'
    );
    // With no sequence under way, its help.
    expect(hint('angle-mark', null)).toBe(
      'Click a point on one arm, the vertex, then a point on the other arm.'
    );
    // A shade's corners: the first, the next, and — from the third — the next or the close.
    expect(hint('shade', { step: 'shade-first', refusal: null })).toBe(
      'Click the first corner of the area to shade.'
    );
    expect(hint('shade', { step: 'shade-next', refusal: null })).toBe('Click the next corner.');
    expect(hint('shade', { step: 'shade-close', refusal: 'no-area' })).toBe(
      'Those corners close no area. Click the next corner, or the first corner again to finish.'
    );
  });

  it('says, locating a line by Axiom 2, what each press is for in Fold’s words, and why one picked nothing', () => {
    const hint = (progress: Parameters<typeof annotateToolHint>[4]) =>
      annotateToolHint(t, LINE_TOOL, null, mac, progress, null, 'bounds', 'axiom-2')!;
    expect(hint({ step: 'point-to-move', refusal: null }).instructions).toBe(
      'Click the point to move.'
    );
    expect(hint({ step: 'land', refusal: null }).instructions).toBe('Click where it should land.');
    expect(hint({ step: 'land', refusal: 'same-point' }).instructions).toBe(
      'It would land on itself. Click where it should land.'
    );
    expect(hint({ step: 'ends', refusal: null }).instructions).toBe(
      'Drag along the line from one end of the crease to the other, or click each end.'
    );
    expect(hint({ step: 'other-end', refusal: null }).instructions).toBe('Click where it ends.');
    expect(hint(null).modifiers).toEqual([
      'Hold Cmd to put a point down anywhere, or an end anywhere along the line, without snapping.',
    ]);
    expect(annotateToolHelp(t, LINE_TOOL, 'bounds', 'axiom-2')).toBe(
      'Click the point to move and where it lands, then drag along the line that folds it there.'
    );
    // Drawn freely, the Line tool's own help and key, whatever progress was last said.
    const free = annotateToolHint(t, LINE_TOOL, null, mac, { step: 'land', refusal: null })!;
    expect(free.instructions).toBe('Drag along the crease.');
    expect(free.modifiers).toEqual(['Hold Cmd to put an end down anywhere, without snapping.']);
  });

  it('says, locating a line by Axiom 3 or 4, what each press is for in Fold’s words', () => {
    const hint = (mode: 'axiom-3' | 'axiom-4', progress: Parameters<typeof annotateToolHint>[4]) =>
      annotateToolHint(t, LINE_TOOL, null, mac, progress, null, 'bounds', mode)!;
    expect(hint('axiom-3', { step: 'line-to-move', refusal: null }).instructions).toBe(
      'Click the edge or crease to move.'
    );
    expect(hint('axiom-3', { step: 'line-onto', refusal: null }).instructions).toBe(
      'Click the edge or crease to lay it on.'
    );
    expect(hint('axiom-3', { step: 'line-onto', refusal: 'same-line' }).instructions).toBe(
      'It would land on itself. Click the edge or crease to lay it on.'
    );
    // Its picks are lines, which no key frees: the key frees only the ends.
    expect(hint('axiom-3', null).modifiers).toEqual([
      'Hold Cmd to put an end down anywhere along the line, without snapping.',
    ]);
    expect(annotateToolHelp(t, LINE_TOOL, 'bounds', 'axiom-3')).toBe(
      'Click the edge or crease to move and the one to lay it on, then drag along the line that folds it there.'
    );
    expect(hint('axiom-4', { step: 'perpendicular-to', refusal: null }).instructions).toBe(
      'Click the edge or crease the fold is perpendicular to.'
    );
    expect(hint('axiom-4', { step: 'through', refusal: null }).instructions).toBe(
      'Click the point the fold passes through.'
    );
    // Its point is put down as Axiom 2's are.
    expect(hint('axiom-4', null).modifiers).toEqual([
      'Hold Cmd to put a point down anywhere, or an end anywhere along the line, without snapping.',
    ]);
    expect(annotateToolHelp(t, LINE_TOOL, 'bounds', 'axiom-4')).toBe(
      'Click an edge or crease and a point, then drag along the perpendicular through the point.'
    );
  });

  it('says what equal divisions clicked on no line could not do, until the next press (Revision 2)', () => {
    const notice = { tool: 'divisions', notice: 'no-line' } as const;
    expect(annotateToolHint(t, 'divisions', null, mac, null, notice)!.instructions).toBe(
      'Click on a line to divide it whole, or drag from one end to the other.'
    );
    // Said only for the tool it is about, and on a touch screen too.
    expect(annotateToolHint(t, 'circle', null, mac, null, notice)!.instructions).toBe(
      'Drag between opposite corners to bound the circle. Click for a small circle.'
    );
    expect(
      annotateToolHint(t, 'divisions', null, { ...mac, coarse: true }, null, notice)!.instructions
    ).toBe('Click on a line to divide it whole, or drag from one end to the other.');
  });

  it('says what an x-ray laid off the paper could not do, until the next press (review of 18e)', () => {
    const notice = { tool: 'x-ray', notice: 'no-paper' } as const;
    expect(annotateToolHint(t, 'x-ray', null, mac, null, notice)!.instructions).toBe(
      'Start on the paper: a window peels away the layers inside it.'
    );
    expect(annotateToolHint(t, 'divisions', null, mac, null, notice)!.instructions).toBe(
      annotateToolHint(t, 'divisions', null, mac)!.instructions
    );
  });

  it('names the keys as this platform does', () => {
    const other: AnnotateToolHost = { coarse: false, primary: 'Ctrl', alt: 'Alt' };
    expect(annotateToolHint(t, 'circle', null, other)!.modifiers).toEqual([
      'Hold Ctrl to put it down anywhere, without snapping.',
    ]);
    expect(annotateToolHint(t, EDIT_PATH, null, other)!.modifiers[2]).toBe(
      'Alt-drag a smooth node’s handle to move it alone: the node becomes a corner.'
    );
  });

  it('offers a finger no keys to hold', () => {
    const finger: AnnotateToolHost = { ...mac, coarse: true };
    for (const tool of ANNOTATE_TOOL_GROUPS.flatMap((group) => group.tools).filter(
      (each) => each !== null
    )) {
      const hint = annotateToolHint(t, tool, null, finger)!;
      expect(hint.modifiers).toEqual([]);
      // A label's and a callout's words, equal divisions' count and an x-ray's depth (review of 18e) are typed in the
      // Settings sheet's Layers tab there (review).
      if (tool === 'label' || tool === 'callout' || tool === 'divisions' || tool === 'x-ray') {
        expect(hint.instructions).toMatch(/ in Settings, under Layers\.$/);
      } else expect(hint.instructions).toBe(annotateToolHint(t, tool, null, mac)!.instructions);
    }
  });

  it('names the Settings it sends a finger to as no other button is named, in every language (review 4)', () => {
    // The sheet's pill and the app's own cog were both "Settings" in seven of nine, and the cog comes first.
    const locales = resolve(__dirname, '../../../public/locales');
    for (const locale of readdirSync(locales).filter((name) => !name.startsWith('.'))) {
      const common = JSON.parse(readFileSync(resolve(locales, locale, 'common.json'), 'utf8'));
      expect(common.toolbar.settings, locale).not.toBe(common.viewDrawer.openSettings);
    }
  });

  it('says what Edit Path can do to what is selected', () => {
    const say = (kind: Parameters<typeof annotateToolHint>[2]) =>
      annotateToolHint(t, EDIT_PATH, kind, mac)!.instructions;
    expect(say(null)).toBe('Select a fold arrow or a white arrow to shape it.');
    expect(say('label')).toBe('Only fold arrows and white arrows can be shaped.');
    expect(say('push-arrow')).toBe('Only fold arrows and white arrows can be shaped.');
    for (const kind of [
      'valley-arrow',
      'mountain-arrow',
      'fold-unfold-arrow',
      'white-arrow',
    ] as const) {
      expect(say(kind)).toMatch(/^Drag an arrow’s nodes/);
    }
  });
});
