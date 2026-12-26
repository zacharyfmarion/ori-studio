/** Landing the pattern: whether it may be, and one press of the commit button from start to end. */
import { createStore } from 'zustand/vanilla';
import {
  evaluateCpCheckGate,
  withoutKnownFindings,
  type CpCheckAnswer,
  type CpGateState,
} from '../cp-workspace/diagnostics/checkGate';
import { isCpEngineLost } from '../engines/cpLongSession';
import i18n from '../i18n';
import { reportError } from '../monitoring';
import type { CpEditorCommit, CpEditorGate, CpEditorRequest } from './cpEditorGateway';
import type { CpExamination, PrivateCpEditor } from './privateCpEditor';

/** What keeps an examined pattern from being landed: the opener's condition, or the check's findings. */
export type CpCommitBlock =
  { readonly by: 'condition'; readonly reason: string } | { readonly by: 'checks' };

/** What the check's findings do to a button. */
export function cpCheckVerdict(check: CpCheckAnswer, gate: CpEditorGate): CpGateState {
  if (!gate.checks) return 'ok';
  const counted = withoutKnownFindings(check, gate.known?.() ?? []);
  return evaluateCpCheckGate(counted, check.revision, gate.checks);
}

/** The condition comes first: with no sheet there is nothing the findings are about. */
export function cpCommitBlock(
  { check, drawing }: CpExamination,
  gate: CpEditorGate
): CpCommitBlock | null {
  const reason = drawing && gate.condition?.(drawing);
  if (reason) return { by: 'condition', reason };
  return cpCheckVerdict(check, gate) === 'blocked' ? { by: 'checks' } : null;
}

/** Why the last press landed nothing. True of the pattern at `revision` only. */
export interface CpCommitNote {
  readonly revision: number;
  readonly title: string;
  readonly detail?: string;
  /** The name of another way to land it (`press`). */
  readonly instead?: string;
}

export interface CpCommitState {
  readonly busy: boolean;
  /** Whether what it is busy with is the other way to land the pattern. */
  readonly instead: boolean;
  readonly note: CpCommitNote | null;
}

export interface CpEditorCommitting {
  readonly getState: () => CpCommitState;
  readonly subscribe: (listener: () => void) => () => void;
  /**
   * Land the pattern as it is now, or `instead` in the other way: the request's,
   * or the one the note names. Answers true when it is the check's findings that
   * keep it.
   */
  readonly press: (instead?: boolean) => Promise<boolean>;
  /** Give up on what a press started. Whether there was anything to give up. */
  readonly stop: () => boolean;
}

type Ending = CpEditorCommit | { readonly status: 'blocked'; readonly block: CpCommitBlock };

const STOPPED: Ending = { status: 'stopped' };

const failed = (title: string): Ending => ({
  status: 'failed',
  title,
  detail: i18n.t('dialogs:cpEditor.failedDetail', 'Nothing has changed. Try again.'),
});

const whenAborted = (signal: AbortSignal): Promise<Ending> =>
  new Promise((resolve) => {
    if (signal.aborted) resolve(STOPPED);
    signal.addEventListener('abort', () => resolve(STOPPED), { once: true });
  });

export function createCpEditorCommit(
  editor: PrivateCpEditor,
  request: Pick<CpEditorRequest, 'gate' | 'instead' | 'commit'>,
  land: (outcome: 'committed' | 'unchanged') => void
): CpEditorCommitting {
  const store = createStore<CpCommitState>(() => ({ busy: false, instead: false, note: null }));
  let running: AbortController | null = null;
  /** The last press's hold on the pattern, given back. A stopped one can be late. */
  let last: Promise<unknown> = Promise.resolve();

  const isRunning = () => editor.getState().engine === 'running';
  /** The last answers, if they are about the pattern as it is now. */
  const current = (): CpExamination | null => {
    const { examined, revision } = editor.getState();
    return examined?.check.revision === revision ? examined : null;
  };
  const answered = (): Promise<void> =>
    new Promise((resolve) => {
      const look = () => {
        if (!current() && isRunning()) return;
        leave();
        resolve();
      };
      const leave = editor.subscribe(look);
      look();
    });

  const attempt = async (signal: AbortSignal, instead: boolean): Promise<Ending> => {
    if (signal.aborted) return STOPPED;
    const hold = await editor.hold();
    if (!hold) {
      // An engine that died has a notice of its own.
      if (!isRunning()) return STOPPED;
      return failed(i18n.t('dialogs:cpEditor.unread', 'This crease pattern couldn’t be read.'));
    }
    const given = whenAborted(signal);
    try {
      await Promise.race([answered(), given]);
      const examined = current();
      // An engine that died meanwhile took a change asked for before the press with it.
      if (signal.aborted || !isRunning() || !examined) return STOPPED;
      const { draft } = hold;
      const { gate } = (instead && request.instead) || request;
      const block = cpCommitBlock({ check: examined.check, drawing: draft }, gate);
      if (block) return { status: 'blocked', block };
      const ending = await Promise.race([request.commit(draft, signal, instead), given]);
      // The opener takes a dead engine for a failure of its own: that has its notice.
      return ending.status === 'failed' && !isRunning() ? STOPPED : ending;
    } finally {
      hold.release();
    }
  };

  const failure = (error: unknown): Ending => {
    if (isCpEngineLost(error) || !isRunning()) return STOPPED;
    reportError(error, { surface: 'cp-editor:commit' });
    return failed(i18n.t('dialogs:cpEditor.failed', 'This crease pattern couldn’t be saved.'));
  };

  const say = (words: Omit<CpCommitNote, 'revision'>): void => {
    store.setState({ note: { revision: editor.getState().revision, ...words } });
  };
  const refuse = (block: CpCommitBlock): boolean => {
    if (block.by === 'condition') say({ title: block.reason });
    return block.by === 'checks';
  };

  return {
    getState: store.getState,
    subscribe: (listener) => store.subscribe(() => listener()),
    press: async (instead = false) => {
      if (running || !isRunning() || !editor.getState().document) return false;
      // Not by the answers in hand: a change asked for and not in yet may mend the pattern.
      const mine = (running = new AbortController());
      store.setState({ busy: true, instead, note: null });
      const run = last.then(() => attempt(mine.signal, instead)).catch(failure);
      last = run;
      const ending = await run;
      if (running !== mine) return false;
      running = null;
      store.setState({ busy: false });
      if (ending.status === 'committed' || ending.status === 'unchanged') land(ending.status);
      if (ending.status === 'refused' || ending.status === 'failed') {
        say({ title: ending.title, detail: ending.detail, instead: ending.instead });
      }
      return ending.status === 'blocked' && refuse(ending.block);
    },
    stop: () => {
      if (!running) return false;
      running.abort();
      running = null;
      store.setState({ busy: false });
      return true;
    },
  };
}
