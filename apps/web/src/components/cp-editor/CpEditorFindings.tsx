import { useTranslation } from 'react-i18next';
import type { PrivateCpEditor } from '../../cp-editor/privateCpEditor';
import {
  CpDiagnosticHud,
  type CpDiagnosticHudProps,
} from '../../cp-workspace/diagnostics/CpDiagnosticHud';
import { Notice } from '../ui/Notice';
import { usePrivateCpEditor } from './usePrivateCpEditor';
import styles from './CpEditorFindings.module.css';

/** What the check says of the pattern, in the corner of the view: its findings, or that it could not run. */
export function CpEditorFindings({
  editor,
  ...hud
}: { editor: PrivateCpEditor } & CpDiagnosticHudProps) {
  const { t } = useTranslation();
  const unchecked = usePrivateCpEditor(
    editor,
    ({ examined }) => examined !== null && examined.check.result === null
  );
  return (
    <>
      <CpDiagnosticHud {...hud} belowPills />
      {unchecked && (
        <div className={styles.unchecked}>
          <Notice tone="warning">
            {t('dialogs:cpEditor.unchecked', 'The foldability check couldn’t run')}
          </Notice>
        </div>
      )}
    </>
  );
}
