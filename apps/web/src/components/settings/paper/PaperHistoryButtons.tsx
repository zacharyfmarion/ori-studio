import { memo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Redo2, Undo2 } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../ui/Tooltip';
import type { PaperStylesBinding } from './usePaperStyles';
import styles from './PaperHistoryButtons.module.css';

/** Undo and redo of what has been done to the paper styles while Settings is open. */
export const PaperHistoryButtons = memo(function PaperHistoryButtons({
  undo,
  redo,
  canUndo,
  canRedo,
}: Pick<PaperStylesBinding, 'undo' | 'redo' | 'canUndo' | 'canRedo'>) {
  const { t } = useTranslation();
  return (
    <>
      <HistoryButton label={t('common:capability.undo', 'Undo')} can={canUndo} onPress={undo}>
        <Undo2 size={15} aria-hidden="true" />
      </HistoryButton>
      <HistoryButton label={t('common:capability.redo', 'Redo')} can={canRedo} onPress={redo}>
        <Redo2 size={15} aria-hidden="true" />
      </HistoryButton>
    </>
  );
});

/**
 * Not an `IconButton`, which is a box while it is disabled: with nothing to undo yet, these would be
 * the first thing seen of a style. `aria-disabled` leaves the keyboard on one after its last step.
 */
function HistoryButton({
  label,
  can,
  onPress,
  children,
}: {
  label: string;
  can: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className={styles.button}
          aria-label={label}
          aria-disabled={!can}
          onClick={can ? onPress : undefined}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
