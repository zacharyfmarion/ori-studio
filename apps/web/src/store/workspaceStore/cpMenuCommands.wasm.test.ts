import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createMenuActionHandler,
  MENU_ACTION_IDS,
  type MenuActionId,
} from '../../commands/menuActions';
import { copyFromPattern, pasteIntoPattern } from '../../components/cp-editor/cpEditorClipboard';
import { copyCpLines } from '../../cp-editor/cpClipboard';
import { runCpMenuCommand } from '../../cp-editor/cpEditorVerbs';
import {
  inProcessClient,
  startCpKernel,
  wasmAvailable,
} from '../../cp-editor/inProcessCpKernel.testSupport';
import { createPrivateCpEditor, type PrivateCpEditor } from '../../cp-editor/privateCpEditor';
import { resetTestEngines, settled, square } from '../../cp-editor/privateCpEditor.testSupport';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpDocumentState,
} from '../../engine/oristudioCpTypes';
import {
  emptyOristudioCpSelection,
  type OristudioCpSelection,
} from '../../lib/creasePatternViewport';
import { restoreOristudioCpDocument } from './oristudioCpRuntime';
import { patternEditorPorts } from './patternEditorPorts';
import { useWorkspaceStore } from './store';

/**
 * Each crease-pattern command of the menus, run on the pattern open in Edit and
 * on the same pattern in an editor of its own, each on the real kernel: both
 * leave the same creases, selection, undo stack and clipboard, and ask their
 * screen for the same tool.
 */
const edit = vi.hoisted(() => ({ client: null as unknown }));
vi.mock('../../engines/engineHost', async (original) => ({
  ...(await original<typeof import('../../engines/engineHost')>()),
  connectEngine: async () => edit.client,
  isEngineConnected: () => edit.client !== null,
}));
vi.mock('../../engines/cpTaskSession', async () => {
  const { testTaskSession } = await import('../../cp-editor/privateCpEditor.testSupport');
  return { createCpTaskSession: testTaskSession };
});

const store = () => useWorkspaceStore.getState();

/** Creases with something for every command: a collinear pair, a crossing, a stub, a circle and points. */
function pattern(): OristudioCpDocumentSnapshot {
  const document = square(
    ['Red1', -150, -100, 50, -100],
    ['Blue2', -100, -150, -100, 50],
    ['Red1', -100, 0, 0, 0],
    ['Red1', 0, 0, 100, 0],
    ['Cyan3', 100, 50, 100, 150],
    ['Red1', 0, 120, 60, 170]
  );
  const { customized_color } = document.crease_pattern.line_segments[0]!;
  const circle = { x: 50, y: 50, r: 20, color: 'Cyan3', customized: 0, customized_color };
  const points = [
    { x: 0, y: 0 },
    { x: 33, y: 44 },
  ];
  const crease_pattern = { ...document.crease_pattern, points, circles: [circle] };
  return { ...document, crease_pattern } as OristudioCpDocumentSnapshot;
}

const drawn = ({ document }: OristudioCpDocumentState) => {
  const { line_segments, circles, points } = document.crease_pattern;
  return {
    lines: line_segments.map(({ color, a, b, fold_magnitude }) => ({
      color,
      a,
      b,
      fold_magnitude,
    })),
    circles: circles.map(({ color, x, y, r }) => ({ color, x, y, r })),
    points,
  };
};
/** What is on the clipboard, and what the status line says of a copy or a paste. */
const clipboard = (id: MenuActionId) => {
  const { clipboard: held, clipboardPasteCount, projectMessage } = store();
  const says = id === 'edit.copy' || id === 'edit.paste' ? projectMessage : null;
  return { held, clipboardPasteCount, says };
};

let own: PrivateCpEditor;
/** What a screen was asked for, a tool by its operation. */
const asked: string[] = [];
const screen = {
  pickTool: (operation: string) => asked.push(operation) > 0,
  openSurface: (surface: string) => asked.push(surface) > 0,
  copy: () => copyFromPattern(own),
  paste: () => pasteIntoPattern(own),
};

/** Not for a pattern alone: they need a reference analysis, a tree, or a folded solve. */
const ELSEWHERE: readonly MenuActionId[] = ['cp.exactSolve', 'cp.analyzeReferences', 'cp.build'];
const COMMANDS = MENU_ACTION_IDS.filter(
  (id) =>
    (id.startsWith('cp.') && !ELSEWHERE.includes(id)) ||
    /^insert\.|^edit\.(copy|paste|delete|selectAll|deselectAll)$/.test(id)
);
const SELECTED: Record<string, Partial<OristudioCpSelection>> = {
  nothing: {},
  creases: { lines: [5, 6, 10] },
  'a circle': { circles: [1] },
  'two points': { points: [1, 2] },
  'some of each': { lines: [5, 9], circles: [1], points: [1] },
};

beforeAll(async () => {
  if (wasmAvailable) edit.client = inProcessClient(await startCpKernel());
});
beforeEach(async () => {
  if (!wasmAvailable) return;
  resetTestEngines();
  asked.length = 0;
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  useWorkspaceStore.setState({
    oristudioCpDocument: await restoreOristudioCpDocument(pattern(), {
      format: 'cp',
      filename: 'pattern.cp',
      path: null,
    }),
    activePanelId: 'crease-pattern',
  });
  own = createPrivateCpEditor(pattern(), patternEditorPorts);
  await settled(own, ({ opening }) => !opening);
});
afterEach(() => own?.close());

describe.skipIf(!wasmAvailable).each(Object.entries(SELECTED))('with %s selected', (_, chosen) => {
  const selection = { ...emptyOristudioCpSelection(), ...chosen };

  it.each(COMMANDS)(
    '%s does the same to a pattern of Edit’s and to an editor’s own',
    async (id) => {
      const document = own.getState().document;
      const copied = copyCpLines({ document, selection: { ...selection, lines: [7, 8] } })!;
      useWorkspaceStore.setState(copied);
      store().setOristudioCpSelection(selection);
      own.setSelection(selection);

      const ran = await runCpMenuCommand(id, own, screen);
      const kept = clipboard(id);
      expect(drawn(store().oristudioCpDocument!)).toEqual(drawn({ document: pattern() } as never));
      useWorkspaceStore.setState(copied);
      const handler = createMenuActionHandler({
        workspace: store(),
        layout: {},
        fileService: {},
      } as never);
      const ranInEdit = await handler(id);

      const { oristudioCpActionRequest, oristudioCpSurfaceRequest, ...left } = store();
      expect({
        ran,
        creases: drawn(own.getState().document!),
        selection: own.getState().selection,
        past: own.getState().past.map(({ label }) => label),
        asked,
        kept,
        finding: own.getState().activeFinding,
        complaint: own.getState().error,
      }).toEqual({
        // Edit says it copied when nothing was selected; neither did.
        ran: ranInEdit && !(id === 'edit.copy' && selection.lines.length === 0),
        creases: drawn(left.oristudioCpDocument!),
        selection: left.oristudioCpSelection,
        past: left.oristudioCpHistoryPast.map(({ label }) => label),
        asked: [oristudioCpActionRequest?.operationId, oristudioCpSurfaceRequest?.kind].filter(
          Boolean
        ),
        kept: clipboard(id),
        finding: left.oristudioCpActiveDiagnosticId,
        complaint: left.error?.message ?? null,
      });

      for (let steps = own.getState().past.length; steps > 0; steps -= 1) await own.undo();
      expect(drawn(own.getState().document!)).toEqual(drawn({ document: pattern() } as never));
    }
  );
});
