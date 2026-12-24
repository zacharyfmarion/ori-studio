import { useTranslation } from 'react-i18next';
import { foldVideoCutNote } from '../../../fold/video/foldVideoCutNote';
import type { FoldVideoShape, FoldVideoSpeed } from '../../../fold/video/foldVideo';
import type { FoldVideoScope } from '../../../fold/video/foldVideoSettings';
import type { FoldVideoExportBinding } from '../../../fold/video/useFoldVideoExport';
import { SegmentedRow, ToggleRow } from '../../ui/fieldRows';
import styles from './FoldVideoOptions.module.css';

/** Which steps the video plays and how it is made, and what to know of it before exporting. */
export function FoldVideoOptions({ binding }: { binding: FoldVideoExportBinding }) {
  const { t, i18n } = useTranslation();
  const { settings, patch, scope, setScope, reading, range, cuts, status, work } = binding;
  const disabled = work !== null;
  const cutNote =
    status === 'ready' && reading && range
      ? foldVideoCutNote({ steps: reading.script.steps, range, cuts }, i18n.language, t)
      : null;
  const dragHelp = t('dialogs:foldVideo.dragHelp', 'Drag the picture to choose the angle.');
  return (
    <>
      <section className={styles.section}>
        <SegmentedRow
          label={t('dialogs:paperExport.scope', 'Steps')}
          shortLabel
          value={scope}
          disabled={disabled}
          onChange={(id) => setScope(id as FoldVideoScope)}
          options={[
            {
              id: 'this',
              label: t('dialogs:paperExport.scopeThis', 'This step'),
              disabled: reading === null || reading.shown === null,
              tooltip:
                reading && reading.shown === null
                  ? t(
                      'dialogs:foldVideo.sheetOnScreen',
                      'The flat sheet is on screen. Go to a step to export it alone.'
                    )
                  : undefined,
            },
            { id: 'all', label: t('dialogs:paperExport.scopeAll', 'All steps') },
          ]}
        />
        <SegmentedRow
          label={t('dialogs:foldVideo.shape', 'Shape')}
          shortLabel
          value={settings.shape}
          disabled={disabled}
          onChange={(id) => patch({ shape: id as FoldVideoShape })}
          options={[
            { id: 'square', label: t('dialogs:foldVideo.shapeSquare', 'Square') },
            { id: 'wide', label: t('dialogs:foldVideo.shapeWide', 'Wide') },
            { id: 'tall', label: t('dialogs:foldVideo.shapeTall', 'Tall') },
          ]}
        />
        <SegmentedRow
          label={t('dialogs:foldVideo.speed', 'Speed')}
          shortLabel
          value={settings.speed}
          disabled={disabled}
          onChange={(id) => patch({ speed: id as FoldVideoSpeed })}
          options={[
            { id: 'slow', label: t('dialogs:foldVideo.speedSlow', 'Slow') },
            { id: 'normal', label: t('dialogs:foldVideo.speedNormal', 'Normal') },
            { id: 'fast', label: t('dialogs:foldVideo.speedFast', 'Fast') },
          ]}
        />
        <ToggleRow
          label={t('dialogs:foldVideo.captions', 'Captions')}
          checked={settings.captions}
          disabled={disabled}
          divider={false}
          onChange={(captions) => patch({ captions })}
        />
      </section>
      {status !== 'undrawable' && (
        <p className={styles.help}>
          {cutNote
            ? t('dialogs:foldVideo.then', '{{first}} {{next}}', { first: dragHelp, next: cutNote })
            : dragHelp}
        </p>
      )}
    </>
  );
}
