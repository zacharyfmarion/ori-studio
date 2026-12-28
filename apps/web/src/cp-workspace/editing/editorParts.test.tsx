import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CpEditorProvider } from '../../cp-editor/CpEditorContext';
import { fakeCpEditor, type FakeCpEditor } from '../../cp-editor/cpEditorController.testSupport';
import { CpViewControlsPanel } from '../../components/panels/CpViewControlsPanel';
import type {
  OristudioCpCommandResult,
  OristudioCpDocumentState,
  OristudioCpLineSegment,
} from '../../engine/oristudioCpTypes';
import { emptyOristudioCpSelection } from '../../lib/creasePatternViewport';
import { FOLD_MAGNITUDE_UNITS_PER_DEGREE } from '../../lib/foldAngle';
import { createStarterOristudioCpDocument } from '../../lib/oristudioCpStarterDocument';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useCpDocumentCamera } from '../camera/useCpDocumentCamera';
import { cpOverlayViewStore } from '../cpOverlayViewStore';
import { useCpDiagnosticList } from '../diagnostics/useCpDiagnosticList';
import { CpFoldAngleLayer } from '../foldAngle/CpFoldAngleLayer';
import {
  useDirectionHintAvailable,
  useDirectionHintSelection,
} from '../foldAngle/useDirectionHintSelection';
import { useFoldAngleAvailable, useFoldAngleSelection } from '../foldAngle/useFoldAngleSelection';
import { useCpGridWidth } from '../toolOptions/useCpGridWidth';
import { usePickToolSelectionReset } from '../tools/usePickToolSelectionReset';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * The parts Edit shares with any other screen that edits a pattern: each acts on
 * the editor it is under, and is an error under none. Edit's store is empty here,
 * so a part that read it would find nothing.
 */

function crease(color: string, y: number, foldMagnitude?: number): OristudioCpLineSegment {
  const [border] = createStarterOristudioCpDocument().crease_pattern.line_segments;
  return {
    ...border,
    a: { x: 0, y },
    b: { x: 200, y },
    color,
    ...(foldMagnitude === undefined ? {} : { fold_magnitude: foldMagnitude }),
  };
}

// A mountain folded to 90° (line 5) and an undecided crease (line 6).
const snapshot = createStarterOristudioCpDocument();
snapshot.crease_pattern.line_segments.push(
  crease('Red1', 10, 90 * FOLD_MAGNITUDE_UNITS_PER_DEGREE),
  crease('None', 60)
);
const segments = snapshot.crease_pattern.line_segments;

const camera = { centerX: 5, centerY: 6, zoom: 2, rotation: 0 };

const patternOpen = () =>
  fakeCpEditor({
    document: { document: snapshot, lastCommandResult: null } as OristudioCpDocumentState,
    selection: { ...emptyOristudioCpSelection(), lines: [5, 6] },
    checkResult: {
      operation: 'CheckCamv',
      status: 'OracleTested',
      diagnostics: ['1 issue'],
      diagnostic_entries: [
        { id: 'finding', kind: 'CheckCamv', severity: 'error', message: '', point: null },
      ],
    } as unknown as OristudioCpCommandResult,
    camera,
  });

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  const identity = { origin: [0, 0], ex: [1, 0], ey: [0, 1] } as const;
  cpOverlayViewStore.set({
    model: identity as never,
    user: identity as never,
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** What `use` answers under `editor`. */
function read<T>(editor: FakeCpEditor, use: () => T): T {
  let answer: T | undefined;
  function Probe() {
    answer = use();
    return null;
  }
  mount(editor, <Probe />);
  return answer as T;
}

function mount(editor: FakeCpEditor, part: ReactElement) {
  act(() => root.render(<CpEditorProvider controller={editor}>{part}</CpEditorProvider>));
}

const labels = () =>
  [...host.querySelectorAll('[data-fold-angle-badge]')].map((b) => b.textContent);

describe('a part of the editor', () => {
  const parts: [string, () => unknown][] = [
    ['the pick tools', () => usePickToolSelectionReset('VertexSolveFoldAngles')],
    ['the grid width', () => useCpGridWidth()],
    ['the fold angle', () => useFoldAngleSelection()],
    ['whether there is a fold angle', () => useFoldAngleAvailable()],
    ['the direction hint', () => useDirectionHintSelection()],
    ['whether there is a direction hint', () => useDirectionHintAvailable()],
    ['the foldability list', () => useCpDiagnosticList()],
    ['the camera', () => useCpDocumentCamera({})],
  ];
  const elements: [string, ReactElement][] = [
    ...parts.map(([name, use]): [string, ReactElement] => {
      const Part = () => {
        use();
        return null;
      };
      return [name, <Part key={name} />];
    }),
    [
      'the fold angle labels',
      <CpFoldAngleLayer lineSegments={segments} toolReplacedLineIds={[]} />,
    ],
    ['the view options', <CpViewControlsPanel />],
  ];

  it.each(elements)('is an error with no editor: %s', (_name, part) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => act(() => root.render(part))).toThrow('outside any editor');
  });
});

describe('under an editor that is not Edit', () => {
  let editor: FakeCpEditor;
  let edit: ReturnType<typeof useWorkspaceStore.getState>;

  beforeEach(() => {
    editor = patternOpen();
    edit = useWorkspaceStore.getState();
  });

  afterEach(() => {
    expect(useWorkspaceStore.getState()).toBe(edit);
  });

  it("a crease-picking tool clears that editor's selection", () => {
    read(editor, () => usePickToolSelectionReset('VertexSolveFoldAngles'));
    expect(editor.clearSelection).toHaveBeenCalledTimes(1);
    // Not again for a selection: that would take the picks away.
    act(() => editor.setState({ selection: { ...emptyOristudioCpSelection(), lines: [5] } }));
    expect(editor.clearSelection).toHaveBeenCalledTimes(1);
  });

  it('the grid width is that of its pattern', () => {
    expect(read(editor, useCpGridWidth)).toBe(50);
  });

  it('the fold angle is that of its selection, and is set there', async () => {
    expect(read(editor, useFoldAngleAvailable)).toBe(true);
    const angle = read(editor, useFoldAngleSelection);
    expect(angle.enabled).toBe(true);
    await angle.setDegrees(45);
    expect(editor.runCommand).toHaveBeenLastCalledWith('CreaseSetFoldAngle', {
      line_ids: [5, 6],
      fold_magnitude_degrees: 45,
    });
    await angle.setUnassigned();
    expect(editor.runCommand).toHaveBeenLastCalledWith('CreaseMakeUnassigned', {
      line_ids: [5, 6],
    });
  });

  it('the direction hint is that of its selection, and is set there', async () => {
    expect(read(editor, useDirectionHintAvailable)).toBe(true);
    const hint = read(editor, useDirectionHintSelection);
    expect(hint.enabled).toBe(true);
    await hint.setHint('Mountain');
    expect(editor.runCommand).toHaveBeenLastCalledWith('CreaseSetDirectionHint', {
      line_ids: [5, 6],
      direction_hint: 'Mountain',
    });
  });

  it('the fold angle labels follow its view option', () => {
    mount(editor, <CpFoldAngleLayer lineSegments={segments} toolReplacedLineIds={[]} />);
    expect(labels()).toEqual(['-90°']);
    act(() =>
      editor.setState({
        viewOptions: { ...editor.getState().viewOptions, foldAngleLabelsVisible: false },
      })
    );
    expect(labels()).toEqual([]);
  });

  it('the foldability list is that of its check, and looks at a finding there', () => {
    const list = read(editor, useCpDiagnosticList);
    expect(list.entries.map((entry) => entry.id)).toEqual(['finding']);
    list.selectDiagnostic('finding');
    expect(editor.setActiveFinding).toHaveBeenCalledWith('finding');
  });

  it("the foldability list hides what that editor's rules hide", () => {
    const [entry] = editor.getState().checkResult!.diagnostic_entries!;
    editor.setState({
      checkResult: {
        ...editor.getState().checkResult!,
        diagnostic_entries: [{ ...entry, rule: 'Angles' }],
      },
      suppressionRules: [{ scope: { kind: 'document' }, suppress: ['kawasaki'] }],
    });
    expect(read(editor, useCpDiagnosticList)).toMatchObject({ entries: [], hiddenCount: 1 });
  });

  it('the camera is its own, and is recorded there', () => {
    vi.useFakeTimers();
    const view = read(editor, () => useCpDocumentCamera({}));
    expect(view.initialCamera).toBe(camera);
    act(() => view.onCameraChange({ ...camera, zoom: 9 }));
    act(() => void vi.advanceTimersByTime(500));
    expect(editor.setCamera).toHaveBeenCalledWith({ ...camera, zoom: 9 });
  });

  it('the view options are its own', () => {
    mount(editor, <CpViewControlsPanel />);
    act(() => host.querySelector<HTMLElement>('button[aria-label="Grid"]')!.click());
    expect(editor.setViewOption).toHaveBeenCalledWith('gridVisible', false);
    act(() => host.querySelector<HTMLElement>('button[aria-label="Increase Grid size"]')!.click());
    expect(editor.setGridSize).toHaveBeenCalledWith(9);
  });
});
