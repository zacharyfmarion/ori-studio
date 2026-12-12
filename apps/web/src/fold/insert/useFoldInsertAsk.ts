import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { foldSession } from '../../store/workspaceStore/foldSession';
import { useFoldPath } from '../sequence/useFoldPath';
import { useFoldSessionState } from '../session/useFoldSession';
import { foldInsertAsk, type FoldInsertAsk } from './foldInsertAsk';
import { foldInsertNumberOf } from './foldInsertPlacement';

/** Insert anyway: write the insert in review, or the failed one whose refold ran. */
export const confirmFoldInsert = (): void => void foldSession().confirmInsert();

/** Replace: write the failed insert's step in place of the later steps (D8). */
export const replaceFoldInsert = (): void => void foldSession().replaceInsert();

/** Stop the insert under way and go back to the preview; false when none runs. */
export const cancelFoldInsert = (): boolean => foldSession().cancelInsert();

/**
 * What the insert under way asks (`foldInsertAsk`), for the tool window and
 * the insert's own dialog alike: its review, or its failure, with the steps
 * numbered as the strip numbers them once it is written. Null while it asks
 * nothing; the path is read only while it asks.
 */
export function useFoldInsertAsk(): FoldInsertAsk | null {
  const { t, i18n } = useTranslation();
  const insert = useFoldSessionState((snapshot) => snapshot.insert);
  const { entries } = useFoldPath(insert.status === 'review' || insert.status === 'failed');
  const language = i18n.language;
  return useMemo(() => {
    if (insert.status !== 'review' && insert.status !== 'failed') return null;
    return foldInsertAsk(t, {
      insert,
      numberOf: foldInsertNumberOf(entries, insert.after, insert.op),
      language,
    });
  }, [t, insert, entries, language]);
}
