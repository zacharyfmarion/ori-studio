import { useId, useSyncExternalStore, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { cpCommitBlock } from '../../cp-editor/cpEditorCommit';
import type { CpEditorOpening } from '../../cp-editor/cpEditorGateway';
import { Button } from '../ui/Button';
import { Spinner } from '../ui/Spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/Tooltip';
import { usePrivateCpEditor } from './usePrivateCpEditor';
import styles from './CpEditorCommitButton.module.css';

/** Why there is nothing to land, whatever the pattern is like. */
function useUnready({ editor, importing }: CpEditorOpening, t: TFunction): string | null {
  const reading = useSyncExternalStore(importing.subscribe, importing.isBusy);
  const state = usePrivateCpEditor(editor, ({ engine, opening, document }) => {
    if (engine === 'lost') return 'lost';
    if (opening || (document && engine === 'starting')) return 'opening';
    return document ? null : 'empty';
  });
  if (state === 'lost') return t('dialogs:cpEditor.stopped', 'The editor has stopped working');
  if (state === 'opening' || reading) {
    return t('dialogs:cpEditor.opening', 'Opening the crease pattern…');
  }
  if (state === 'empty') {
    return t('dialogs:cpEditor.empty', 'Import a pattern or start with a blank square first');
  }
  return null;
}

/**
 * The window's commit button, or the one beside it that lands the pattern in the
 * request's other way (`instead`). While it cannot be pressed to any effect it
 * says why, and still takes the press: under a finger there is no tooltip.
 * `findingsId` is what names the check's findings.
 */
export function CpEditorCommitButton({
  opening,
  instead = false,
  findingsId,
  buttonRef,
  onPress,
}: {
  opening: CpEditorOpening;
  instead?: boolean;
  findingsId: string;
  buttonRef?: Ref<HTMLButtonElement>;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const { request, editor, committing } = opening;
  const { label, gate } = (instead && request.instead) || {
    label: request.commitLabel,
    gate: request.gate,
  };
  const landing = useSyncExternalStore(committing.subscribe, committing.getState);
  // A way that only the note names has no button of its own: the one there is shows it.
  const busy = landing.busy && (landing.instead === instead || !request.instead);
  // Of an older pattern while a check is on its way: the button keeps its last verdict.
  const examined = usePrivateCpEditor(editor, (state) => state.examined);
  const block = examined && cpCommitBlock(examined, gate);
  const unready = useUnready(opening, t);
  const reasonId = useId();

  const byFindings = !unready && block?.by === 'checks';
  const reason =
    unready ?? (block?.by === 'condition' ? block.reason : block && gate.blockedReason);

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            ref={buttonRef}
            size="sm"
            variant={instead ? 'secondary' : 'primary'}
            aria-disabled={landing.busy || reason ? true : undefined}
            aria-busy={busy || undefined}
            aria-describedby={reason ? (byFindings ? findingsId : reasonId) : undefined}
            onClick={onPress}
          >
            {busy && <Spinner size={13} />}
            <span className={styles.label} data-busy={busy || undefined}>
              {label}
            </span>
          </Button>
        </TooltipTrigger>
        {reason && !landing.busy && <TooltipContent>{reason}</TooltipContent>}
      </Tooltip>
      {reason && !byFindings && (
        <span id={reasonId} hidden>
          {reason}
        </span>
      )}
    </>
  );
}
