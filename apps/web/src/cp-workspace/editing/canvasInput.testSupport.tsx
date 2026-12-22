/** A tool in hand over a pattern, with no screen round it, for tests of what the canvas is given. */
import { act, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { CpEditorProvider } from '../../cp-editor/CpEditorContext';
import { fakeCpEditor, type FakeCpEditor } from '../../cp-editor/cpEditorController.testSupport';
import type { CpEditorState } from '../../cp-editor/cpEditorController';
import type {
  OristudioCpCommandPreview,
  OristudioCpDocumentState,
  OristudioCpLineSegment,
} from '../../engine/oristudioCpTypes';
import type { Point } from '../../lib/geometry';
import { cpActionByOperation, type OristudioCpActionId } from '../../lib/oristudioCpActions';
import type { OristudioCpOperationId } from '../../lib/oristudioCpCommands';
import { createStarterOristudioCpDocument } from '../../lib/oristudioCpStarterDocument';
import {
  useCpCanvasInput,
  type CpCanvasInput,
  type CpCanvasSurroundings,
} from './useCpCanvasInput';
import { useCpMeasureSession, type CpMeasureSession } from './useCpMeasureSession';
import { useCpToolLifecycle, type CpToolLifecycle, type CpToolMemory } from './useCpToolLifecycle';

/** The square's border is creases 1 to 4. */
export const MOUNTAIN = 5;
export const VALLEY = 6;

export function crease(a: Point, b: Point, color: OristudioCpLineSegment['color']) {
  const [border] = createStarterOristudioCpDocument().crease_pattern.line_segments;
  return { ...border, a, b, color } as OristudioCpLineSegment;
}

/** The kernel gives the next file the handle of the one it replaces: only the load is another. */
export function patternOpen(loadSerial = 1): OristudioCpDocumentState {
  const starter = createStarterOristudioCpDocument();
  return {
    handle: 0,
    loadSerial,
    document: {
      ...starter,
      crease_pattern: {
        ...starter.crease_pattern,
        line_segments: [
          ...starter.crease_pattern.line_segments,
          crease({ x: -100, y: 0 }, { x: 100, y: 0 }, 'Red1'),
          crease({ x: 0, y: -100 }, { x: 0, y: 100 }, 'Blue2'),
        ],
      },
    },
    lastCommandResult: null,
  } as OristudioCpDocumentState;
}

export const preview = (
  answer: Partial<OristudioCpCommandPreview> = {}
): OristudioCpCommandPreview => ({
  segments: [],
  circles: [],
  points: [],
  diagnostics: [],
  ...answer,
});

export interface Hand {
  readonly editor: FakeCpEditor;
  readonly tool: CpToolLifecycle;
  readonly measure: CpMeasureSession;
  readonly input: CpCanvasInput;
  readonly pick: (operation: OristudioCpOperationId) => Promise<void>;
  readonly letGo: () => void;
}

export function toolInHand(
  state: Partial<CpEditorState> = {},
  surroundings: Partial<CpCanvasSurroundings> = {}
): Hand {
  const editor = fakeCpEditor({ document: patternOpen(), ...state });
  const root = createRoot(document.createElement('div'));
  const given: CpCanvasSurroundings = {
    releaseCanvasObjects: () => undefined,
    commitWebSide: () => undefined,
    ...surroundings,
  };
  let lastPicked: OristudioCpActionId | null = null;
  const memory: CpToolMemory = {
    last: () => lastPicked,
    keep: (picked) => (lastPicked = picked),
  };
  const pinnedVertices: Point[] = [];
  let held!: Pick<Hand, 'tool' | 'measure' | 'input'>;
  function Holder() {
    const tool = useCpToolLifecycle({
      memory,
      patternTool: null,
      pinnedVertices,
      swapsLineColor: true,
    });
    const measure = useCpMeasureSession(tool);
    const input = useCpCanvasInput(tool, measure, given);
    useEffect(() => {
      held = { tool, measure, input };
    });
    return null;
  }
  act(() =>
    root.render(
      <CpEditorProvider controller={editor}>
        <Holder />
      </CpEditorProvider>
    )
  );
  return {
    editor,
    get tool() {
      return held.tool;
    },
    get measure() {
      return held.measure;
    },
    get input() {
      return held.input;
    },
    pick: (operation) => act(async () => held.tool.pickTool(cpActionByOperation(operation)!, true)),
    letGo: () => act(() => root.unmount()),
  };
}
