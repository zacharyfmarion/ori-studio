import { memo, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/Select';
import { StyleSwatch } from './PaperSamples';
import type { PaperStylesBinding } from './usePaperStyles';
import styles from './PaperExportsChoice.module.css';

const ON_SCREEN = 'on-screen';

/** Which style exported pictures use: the one on screen, or another whatever that is. */
export const PaperExportsChoice = memo(function PaperExportsChoice({
  rows,
  exportsUse,
  setExportsUse,
  nameOf,
}: Pick<PaperStylesBinding, 'rows' | 'exportsUse' | 'setExportsUse' | 'nameOf'>) {
  const { t } = useTranslation();
  const labelId = useId();
  return (
    <div className={styles.choice}>
      <span className={styles.label} id={labelId}>
        {t('dialogs:settings.paper.exports.use', 'Exported pictures use')}
      </span>
      <div className={styles.select}>
        <Select
          value={exportsUse?.key ?? ON_SCREEN}
          onValueChange={(key) => setExportsUse(rows.find((row) => row.key === key) ?? null)}
        >
          <SelectTrigger aria-labelledby={labelId}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent fit="available">
            <SelectItem value={ON_SCREEN}>
              {t('dialogs:settings.paper.exports.onScreen', 'Same as on screen')}
            </SelectItem>
            {rows.map((row) => (
              <SelectItem key={row.key} value={row.key} textValue={nameOf(row)}>
                <span className={styles.style}>
                  <StyleSwatch style={row.preset.style} />
                  <span className={styles.name}>{nameOf(row)}</span>
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
});
