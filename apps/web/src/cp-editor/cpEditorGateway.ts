/**
 * The one door into the crease pattern editor's window, and what the editor and
 * the workspace that opens it say to each other. The editor knows nothing about
 * steps, so nothing here imports the store, `components/` or `diagram/`.
 */
import { toast } from 'sonner';
import { create } from 'zustand';
import { trackPatternEditorClosed, trackPatternEditorOpened } from '../analytics';
import type { CpGatePolicy } from '../cp-workspace/diagnostics/checkGate';
import { takeCpRegionFocus } from '../cp-workspace/regions/regionFocusRequest';
import { cpCamera } from '../cp-workspace/renderer/cpCameraRegistry';
import { resetShiftLatch } from '../cp-workspace/touchModifiers/shiftLatch';
import type { CpSheetIndex } from '../engine/oristudioCpSheetIndex';
import type {
  OristudioCpDiagnosticEntry,
  OristudioCpDocumentSnapshot,
} from '../engine/oristudioCpTypes';
import type { CpClient } from '../engines/cpTaskSession';
import i18n from '../i18n';
import { endWheelBurst } from '../lib/wheelBurst';
import {
  cpCheckVerdict,
  cpCommitBlock,
  createCpEditorCommit,
  type CpEditorCommitting,
} from './cpEditorCommit';
import { createCpEditorImport, type CpEditorImporting } from './cpEditorImport';
import type { CpEditorStart, CpPatternOrigin, PrivateCpEditor } from './privateCpEditor';

/** Runs `work` on the editor's engine. */
export type WithCpKernel = <T>(work: (client: CpClient) => Promise<T>) => Promise<T>;

/** The pattern as it is drawn. */
export interface CpEditorDrawing {
  readonly document: OristudioCpDocumentSnapshot;
  readonly sheets: CpSheetIndex;
  readonly from: CpPatternOrigin;
}

/** The pattern handed to the opener to land. */
export interface CpEditorDraft extends CpEditorDrawing {
  readonly changed: boolean;
  /** A picture asks it for the sheet's own faces. */
  readonly withKernel: WithCpKernel;
}

/** What came of landing a draft: the first two close the editor, the others leave it as it was. */
export type CpEditorCommit =
  | { readonly status: 'committed' | 'unchanged' | 'stopped' }
  | {
      readonly status: 'refused' | 'failed';
      readonly title: string;
      readonly detail?: string;
      /** The name of another way to land it, which `commit` can be asked for next. */
      readonly instead?: string;
    };

/** What keeps a pattern from being landed. */
export interface CpEditorGate {
  /** Left out, the check's findings keep nothing back. */
  readonly checks?: CpGatePolicy;
  /** What the button says while they block it. */
  readonly blockedReason?: string;
  /** Findings that do not count: those of the pattern this one goes on from. */
  known?(): readonly OristudioCpDiagnosticEntry[];
  /**
   * Why this pattern cannot be landed, or null. Asked before the findings
   * count, and again each time the button is drawn.
   */
  condition?(drawing: CpEditorDrawing): string | null;
}

/** A pattern to open on. */
export interface CpEditorPattern {
  readonly document: OristudioCpDocumentSnapshot;
  /** Where it came from ("from step 6"). */
  readonly byline?: string;
}

/** What to open the editor on. Its words are the opener's, translated. */
export interface CpEditorRequest {
  /** Who opened it, for analytics. */
  readonly surface: 'diagram' | 'fold';
  readonly title: string;
  /** What it is drawn for ("Step 7"). */
  readonly subject?: string;
  readonly start:
    | { readonly kind: 'empty' }
    | ({ readonly kind: 'previous' | 'step' } & CpEditorPattern)
    /** The window waits for the answer, and starts empty on null. */
    | {
        readonly kind: 'previous';
        find(withKernel: WithCpKernel): Promise<CpEditorPattern | null>;
      };
  readonly commitLabel: string;
  readonly discardMessage: string;
  readonly gate: CpEditorGate;
  /** Another way to land it, with a button of its own beside the commit button. */
  readonly instead?: { readonly label: string; readonly gate: CpEditorGate };
  /**
   * Land the pattern, or `instead` in the other way: the one above, or the one
   * the last answer named. Nothing may land once `signal` aborts: the answer is
   * not read.
   */
  commit(draft: CpEditorDraft, signal: AbortSignal, instead: boolean): Promise<CpEditorCommit>;
  /** Where focus goes as it closes. */
  returnFocus(): HTMLElement | null;
}

/** How an opening ended. */
export type CpEditorOutcome =
  | 'committed'
  | 'unchanged'
  | 'cancelled'
  /** Another one is open. */
  | 'busy'
  /** Its engine did not start, or Edit's canvas is on screen. The user has been told. */
  | 'unavailable';

/** One opening, as the window shows it. */
export interface CpEditorOpening {
  readonly id: number;
  readonly request: CpEditorRequest;
  readonly editor: PrivateCpEditor;
  readonly committing: CpEditorCommitting;
  readonly importing: CpEditorImporting;
  /** The pattern it opened on: null for none, undefined when that is not known. */
  openedOn(): CpEditorPattern | null | undefined;
}

type MakeEditor = (start: CpEditorStart) => PrivateCpEditor;
/** Have the browser's Back leave the window (`onBack`), until the answer is called. */
type EnterHistory = (onBack: () => void) => () => void;

const useOpening = create<{ opening: CpEditorOpening | null }>()(() => ({ opening: null }));
let settle: ((outcome: CpEditorOutcome) => void) | null = null;
let mounted: { readonly makeEditor: MakeEditor; readonly enterHistory: EnterHistory } | null = null;
let leaveHistory: (() => void) | null = null;
let lastId = 0;

function sayUnavailable(): 'unavailable' {
  toast.error(
    i18n.t('toasts:cpEditor.unavailable', 'The crease pattern editor didn’t start. Try again.')
  );
  return 'unavailable';
}

/** The Shift latch and the wheel in hand are one for every canvas: neither goes from one to the next. */
function dropHeldInput(): void {
  endWheelBurst();
  resetShiftLatch();
}

/** Open the editor, and answer once with how it ended. Never rejects. */
export function openCpEditor(request: CpEditorRequest): Promise<CpEditorOutcome> {
  const { opening } = useOpening.getState();
  if (opening) return Promise.resolve('busy');
  // Two canvases that answer to the same keys and tools.
  if (cpCamera()) {
    toast.error(
      i18n.t(
        'toasts:cpEditor.editOpen',
        'The crease pattern editor can’t open while a crease pattern is open in Edit.'
      )
    );
    return Promise.resolve('unavailable');
  }
  if (!mounted) return Promise.resolve(sayUnavailable());

  // What was meant for another canvas is not this one's to answer.
  takeCpRegionFocus();
  dropHeldInput();

  const { start } = request;
  const id = (lastId += 1);
  let openedOn: CpEditorPattern | null | undefined;
  const openOn = (pattern: CpEditorPattern | null) => {
    openedOn = pattern;
    return pattern?.document ?? null;
  };
  const editor = mounted.makeEditor(
    'find' in start
      ? (withKernel) => start.find(withKernel).then(openOn)
      : openOn('document' in start ? start : null)
  );
  const outcome = new Promise<CpEditorOutcome>((resolve) => {
    settle = resolve;
  });
  const committing = createCpEditorCommit(editor, request, (how) => closeCpEditor(id, how));
  const importing = createCpEditorImport(editor, committing);
  useOpening.setState({
    opening: { id, request, editor, committing, importing, openedOn: () => openedOn },
  });
  leaveHistory = mounted.enterHistory(() => void closeCpEditor(id, 'cancelled'));
  trackPatternEditorOpened({ surface: request.surface, start: start.kind });
  editor.subscribe(() => {
    if (editor.getState().engine !== 'unavailable') return;
    if (closeCpEditor(id, 'unavailable')) sayUnavailable();
  });
  return outcome;
}

type CpEditorEnding = Exclude<CpEditorOutcome, 'busy'> | 'crashed';

function trackClosed({ request, editor }: CpEditorOpening, how: CpEditorEnding): void {
  const { from, examined } = editor.getState();
  const gate = (): 'ok' | 'warn' | 'blocked' | null => {
    if (!examined) return null;
    if (cpCommitBlock(examined, request.gate)) return 'blocked';
    return cpCheckVerdict(examined.check, request.gate) === 'warn' ? 'warn' : 'ok';
  };
  const { kind } = request.start;
  const opened = kind === 'empty' ? 'none' : kind;
  const startedFrom = from === 'start' ? opened : (from ?? 'none');
  trackPatternEditorClosed({
    surface: request.surface,
    outcome: how === 'crashed' || how === 'unavailable' ? 'failed' : how,
    gate: gate(),
    start: startedFrom,
  });
}

/**
 * End opening `id`, and its engine with it. Whether it was still open. One that
 * `crashed` answers its opener `cancelled`.
 */
export function closeCpEditor(id: number, how: CpEditorEnding): boolean {
  const { opening } = useOpening.getState();
  if (opening?.id !== id) return false;
  useOpening.setState({ opening: null });
  dropHeldInput();
  opening.committing.stop();
  opening.importing.stop();
  trackClosed(opening, how);
  void opening.editor.close();
  settle?.(how === 'crashed' ? 'cancelled' : how);
  settle = null;
  // Last: there is no pattern left for the way back to ask about.
  leaveHistory?.();
  leaveHistory = null;
  return true;
}

/** The window is there to show an opening. Answers with its leaving, which cancels one. */
export function registerCpEditorMount(
  makeEditor: MakeEditor,
  enterHistory: EnterHistory
): () => void {
  const mount = { makeEditor, enterHistory };
  mounted = mount;
  return () => {
    if (mounted !== mount) return;
    mounted = null;
    const { opening } = useOpening.getState();
    if (opening) closeCpEditor(opening.id, 'cancelled');
  };
}

export function useCpEditorOpening(): CpEditorOpening | null {
  return useOpening((state) => state.opening);
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  // For the scripts that drive a dev server, as `__treemakerWorkspaceStore` is.
  Object.assign(window, {
    __treemakerCpEditor: () => useOpening.getState().opening?.editor ?? null,
  });
}
