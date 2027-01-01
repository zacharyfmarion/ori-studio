import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CpEditorProvider } from '../../cp-editor/CpEditorContext';
import { fakeCpEditor, type FakeCpEditor } from '../../cp-editor/cpEditorController.testSupport';
import type { OristudioCpDocumentState } from '../../engine/oristudioCpTypes';
import { emptyOristudioCpSelection } from '../../lib/creasePatternViewport';
import { cpToolSelectionForMouseMode } from '../../lib/cpToolVariants';
import {
  cpActionById,
  cpActionByOperation,
  type OristudioCpActionId,
} from '../../lib/oristudioCpActions';
import type { OristudioCpOperationId } from '../../lib/oristudioCpCommands';
import { createStarterOristudioCpDocument } from '../../lib/oristudioCpStarterDocument';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  useCpToolLifecycle,
  type CpToolLifecycle,
  type CpToolSurroundings,
} from './useCpToolLifecycle';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The kernel gives the next file the handle of the one it replaces.
const patternOpen = (loadSerial = 1) =>
  ({
    handle: 0,
    loadSerial,
    document: createStarterOristudioCpDocument(),
    lastCommandResult: null,
  }) as OristudioCpDocumentState;

const A = { x: -100, y: -50 };
const B = { x: 50, y: 25 };

let root: Root;
let editor: FakeCpEditor;
let lastPicked: OristudioCpActionId | null;
let tool: CpToolLifecycle;
const patternSaves = cpToolSelectionForMouseMode('DRAW_CREASE_FREE_1');

function hold(surroundings: Partial<CpToolSurroundings> = {}) {
  const given: CpToolSurroundings = {
    memory: { last: () => lastPicked, keep: (picked) => (lastPicked = picked) },
    patternTool: null,
    pinnedVertices: [],
    swapsLineColor: true,
    ...surroundings,
  };
  function Hand() {
    const inHand = useCpToolLifecycle(given);
    useEffect(() => {
      tool = inHand;
    });
    return null;
  }
  act(() =>
    root.render(
      <CpEditorProvider controller={editor}>
        <Hand />
      </CpEditorProvider>
    )
  );
}

const action = (operation: OristudioCpOperationId) => cpActionByOperation(operation)!;
const pick = (operation: OristudioCpOperationId, byName?: boolean) =>
  act(async () => tool.pickTool(action(operation), byName));

beforeEach(() => {
  localStorage.clear();
  root = createRoot(document.createElement('div'));
  editor = fakeCpEditor({ document: patternOpen() });
  lastPicked = null;
});

afterEach(() => {
  act(() => root.unmount());
  localStorage.clear();
});

describe('the tool a pattern opens with', () => {
  it('is Box Select', () => {
    hold();
    expect(tool.activeCommand?.operationId).toBe('CreaseSelect');
    expect(lastPicked).toBeNull();
  });

  it('is the one the pattern asks for', () => {
    hold({ patternTool: patternSaves });
    expect(tool.activeCommand?.operationId).toBe('DrawCreaseFree');
    expect(lastPicked).toBeNull();
  });

  it('is the last one picked anywhere, whatever the pattern asks for', () => {
    lastPicked = action('PerpendicularDraw').id;
    hold({ patternTool: patternSaves });
    expect(tool.activeCommand?.operationId).toBe('PerpendicularDraw');
  });

  it('is none while nothing is open', () => {
    editor = fakeCpEditor();
    hold();
    expect(tool.toolState.phase).toBe('idle');
    act(() => editor.setState({ document: patternOpen() }));
    expect(tool.activeCommand?.operationId).toBe('CreaseSelect');
  });
});

describe('picking a tool', () => {
  it('puts it in hand and has the app remember it', async () => {
    hold();
    await pick('DrawCreaseFree');
    expect(tool.activeAction?.id).toBe(action('DrawCreaseFree').id);
    expect(cpActionById(lastPicked!)?.id).toBe(action('DrawCreaseFree').id);
    expect(editor.runCommand).not.toHaveBeenCalled();
  });

  it('by the name of one of its modes sets that mode, and by its button keeps the last', async () => {
    hold();
    await pick('LineSegmentRatioSet', true);
    expect(tool.activeAction?.id).toBe(action('LineSegmentDivision').id);
    expect(tool.activeCommand?.operationId).toBe('LineSegmentRatioSet');
    await pick('DrawCreaseFree');
    await pick('LineSegmentDivision');
    expect(tool.activeCommand?.operationId).toBe('LineSegmentRatioSet');
  });

  it('that acts at once runs it on the editor’s own pattern, and keeps the tool in hand', async () => {
    const edit = useWorkspaceStore.getState();
    editor.setState({ selection: { ...emptyOristudioCpSelection(), lines: [2] } });
    hold();
    await pick('DrawCreaseFree');
    await pick('OrganizeCircles');
    expect(editor.runCommand).toHaveBeenCalledExactlyOnceWith(
      'OrganizeCircles',
      expect.objectContaining({ line_ids: [2] })
    );
    expect(tool.activeCommand?.operationId).toBe('DrawCreaseFree');
    expect(lastPicked).toBe(action('DrawCreaseFree').id);
    expect(useWorkspaceStore.getState()).toBe(edit);
  });
});

describe('what a tool has collected', () => {
  it('waits, until the tool is put down and Box Select is taken up', async () => {
    hold();
    await pick('VoronoiCreate');
    expect(tool.inputPending).toBe(false);
    act(() => tool.setPoints([A, B]));
    expect(tool.inputPending).toBe(true);
    act(() => void tool.putDown());
    expect(tool.points).toEqual([]);
    expect(tool.inputPending).toBe(false);
    expect(tool.activeCommand?.operationId).toBe('CreaseSelect');
  });

  it('on the canvas counts too, and moves the prompt on', async () => {
    hold();
    await pick('PerpendicularDraw');
    act(() => tool.showProgress('PerpendicularDraw', 1));
    expect(tool.inputPending).toBe(true);
    expect(tool.toolState.stepIndex).toBe(1);
    act(() => tool.settle('PerpendicularDraw'));
    expect(tool.toolState.stepIndex).toBe(0);
  });

  it('does not follow the tool to another pattern', async () => {
    hold();
    await pick('VoronoiCreate');
    act(() => tool.setPoints([A, B]));
    act(() => editor.setState({ document: patternOpen(2) }));
    expect(tool.activeCommand?.operationId).toBe('VoronoiCreate');
    expect(tool.points).toEqual([]);
    expect(tool.inputPending).toBe(false);
  });

  it('waits through a change to the pattern', async () => {
    hold();
    await pick('VoronoiCreate');
    act(() => tool.setPoints([A, B]));
    act(() => editor.setState({ document: patternOpen() }));
    expect(tool.points).toEqual([A, B]);
  });

  it('waits through a kernel that replaces a crashed one, with a handle of its own', async () => {
    hold({ patternTool: patternSaves });
    await pick('VoronoiCreate');
    act(() => tool.setPoints([A, B]));
    act(() => editor.setState({ document: { ...patternOpen(), handle: 7 } }));
    expect(tool.activeCommand?.operationId).toBe('VoronoiCreate');
    expect(tool.points).toEqual([A, B]);
  });

  it('can be dropped with the tool kept', async () => {
    hold();
    await pick('VoronoiCreate');
    act(() => tool.setPoints([A, B]));
    act(() => tool.clearInput('VoronoiCreate'));
    expect(tool.points).toEqual([]);
    expect(tool.activeCommand?.operationId).toBe('VoronoiCreate');
  });

  it('is not touched by the answer to a command of the tool before', async () => {
    hold();
    await pick('PerpendicularDraw');
    act(() => tool.showProgress('PerpendicularDraw', 1));
    const waiting = tool.toolState;
    act(() => tool.settle('DrawCreaseFree', false));
    expect(tool.toolState).toBe(waiting);
  });
});

describe('what a command is sent', () => {
  const sent = (operation: OristudioCpOperationId) =>
    tool.buildPayload(action(operation).command, { points: [A, B] });

  it('is what was picked, with the line type, the angle and the reach', async () => {
    hold();
    await pick('DrawCreaseFree');
    act(() => {
      tool.enterCreaseAngle(90, 'Mountain');
      tool.setSnapDistance(7);
    });
    expect(sent('DrawCreaseFree')).toEqual({
      points: [A, B],
      line_color: 'Red1',
      active_fold_magnitude_degrees: 90,
      selection_distance: 7,
    });
    await act(async () => tool.pickTool(cpActionById('cp.action.line-type.valley')!));
    expect(sent('DrawCreaseFree').line_color).toBe('Blue2');
    expect(tool.activeCommand?.operationId).toBe('DrawCreaseFree');
  });

  it('names the pins to a command that must hold them, and to no other', () => {
    hold({ pinnedVertices: [A] });
    expect(sent('CreaseMove').pinned_points).toEqual([A]);
    expect(sent('DrawCreaseFree')).not.toHaveProperty('pinned_points');
  });
});

// The canvas is handed several of these, and starts over or redraws for a new one.
it('hands on the same things while only the selection changes', () => {
  hold();
  const before = tool;
  act(() => editor.setState({ selection: { ...emptyOristudioCpSelection(), lines: [1] } }));
  expect(tool).not.toBe(before);
  const changed = (Object.keys(before) as (keyof CpToolLifecycle)[]).filter(
    (field) => tool[field] !== before[field]
  );
  expect(changed).toEqual(['pickTool']);
});

it('is an error outside an editor', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  function Hand() {
    useCpToolLifecycle({
      memory: { last: () => null, keep: () => undefined },
      patternTool: null,
      pinnedVertices: [],
      swapsLineColor: true,
    });
    return null;
  }
  expect(() => act(() => root.render(<Hand />))).toThrow(/outside any editor/);
  vi.restoreAllMocks();
});
