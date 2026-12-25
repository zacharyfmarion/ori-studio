import { useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { foldVideoCutNote } from '../../../fold/video/foldVideoCutNote';
import { foldVideoLackNote } from '../../../fold/video/foldVideoLackNote';
import {
  FOLD_VIDEO_DIAGRAM_SECONDS,
  FOLD_VIDEO_RATE,
  FOLD_VIDEO_RESOLUTIONS,
  FOLD_VIDEO_SIDE,
  foldVideoRate,
  longestFoldVideoSide,
  type FoldVideoResolution,
  type FoldVideoScope,
  type FoldVideoSettings,
} from '../../../fold/video/foldVideoSettings';
import type { FoldVideoExportBinding } from '../../../fold/video/useFoldVideoExport';
import {
  ColorRow,
  NumberRow,
  SegmentedRow,
  SelectRow,
  StackedRow,
  ToggleRow,
} from '../../ui/fieldRows';
import { SegmentedControl } from '../../ui/SegmentedControl';
import styles from './FoldVideoOptions.module.css';

/** Which steps the video plays and how it is made, and what to know of it before exporting. */
export function FoldVideoOptions({ binding }: { binding: FoldVideoExportBinding }) {
  const { t, i18n } = useTranslation();
  const options = useRef<HTMLDivElement>(null);
  const { settings, scope, setScope, reading, range, cuts, status, work } = binding;
  const patch: FoldVideoExportBinding['patch'] = (change) => {
    keepRoom(options.current);
    binding.patch(change);
  };
  const rows = { ...binding, patch };
  const disabled = work !== null;
  const cutNote =
    status === 'ready' && reading && range
      ? foldVideoCutNote({ steps: reading.script.steps, range, cuts }, i18n.language, t)
      : null;
  const dragHelp = t('dialogs:foldVideo.dragHelp', 'Drag the picture to choose the angle.');
  return (
    <div ref={options} className={styles.options}>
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
        <SizeRows binding={rows} />
        <SpeedRows binding={rows} />
        <ToggleRow
          label={t('dialogs:foldVideo.captions', 'Captions')}
          checked={settings.captions}
          disabled={disabled}
          onChange={(captions) => patch({ captions })}
        />
        <ColorRow
          label={t('dialogs:paperExport.background', 'Background')}
          value={settings.background}
          disabled={disabled}
          onChange={(background) => patch({ background })}
        />
        <DiagramRows binding={rows} />
      </section>
      {status !== 'undrawable' && (
        <p className={styles.help}>
          {cutNote
            ? t('dialogs:foldVideo.then', '{{first}} {{next}}', { first: dragHelp, next: cutNote })
            : dragHelp}
        </p>
      )}
    </div>
  );
}

/**
 * Choosing something can take a row away. Where the column is scrolled, that
 * row's room stays, empty, at the column's end: without it the rows above
 * would move down, the one just pressed among them.
 */
function keepRoom(options: HTMLElement | null): void {
  const column = options?.parentElement;
  if (!column) return;
  const { scrollTop, clientHeight } = column;
  options.style.minHeight = scrollTop > 0 ? `${scrollTop + clientHeight}px` : '';
}

/** A size with a name and how sharp it is, or the pixels of a custom one. */
function SizeRows({ binding }: { binding: FoldVideoExportBinding }) {
  const { t } = useTranslation();
  const { settings, patch, size, refuses, work } = binding;
  const disabled = work !== null;
  return (
    <>
      <SelectRow
        label={t('dialogs:paperExport.size', 'Size')}
        value={settings.size}
        disabled={disabled}
        // Custom starts from the pixels it was.
        onChange={(id) => patch({ size: id as FoldVideoSettings['size'], ...size })}
        options={[
          { id: 'square', label: t('dialogs:foldVideo.sizeSquare', 'Square · 1:1') },
          { id: 'youtube', label: t('dialogs:foldVideo.sizeYoutube', 'YouTube video · 16:9') },
          { id: 'reels', label: t('dialogs:foldVideo.sizeReels', 'Reels and Shorts · 9:16') },
          { id: 'post', label: t('dialogs:foldVideo.sizePost', 'Instagram post · 4:5') },
          { id: 'custom', label: t('dialogs:foldVideo.sizeCustom', 'Custom') },
        ]}
      />
      {settings.size === 'custom' ? (
        <>
          <NumberRow
            label={t('dialogs:diagramExport.width', 'Width')}
            value={settings.width}
            {...FOLD_VIDEO_SIDE}
            max={longestFoldVideoSide(settings.height)}
            bigStep={20}
            minChars={4}
            suffix="px"
            disabled={disabled}
            onCommit={(width) => patch({ width })}
          />
          <NumberRow
            label={t('dialogs:diagramExport.height', 'Height')}
            value={settings.height}
            {...FOLD_VIDEO_SIDE}
            max={longestFoldVideoSide(settings.width)}
            bigStep={20}
            minChars={4}
            suffix="px"
            disabled={disabled}
            onCommit={(height) => patch({ height })}
          />
        </>
      ) : (
        <SegmentedRow
          label={t('dialogs:paperExport.resolution', 'Resolution')}
          shortLabel
          value={settings.resolution}
          disabled={disabled}
          onChange={(id) => patch({ resolution: id as FoldVideoResolution })}
          options={FOLD_VIDEO_RESOLUTIONS.map((id) => ({
            id,
            label: id === '4k' ? '4K' : id,
            ...(refuses(id) && { disabled: true, tooltip: foldVideoLackNote('size', t) }),
          }))}
        />
      )}
    </>
  );
}

function SpeedRows({ binding }: { binding: FoldVideoExportBinding }) {
  const { t } = useTranslation();
  const labelId = useId();
  const { settings, patch, work } = binding;
  const disabled = work !== null;
  return (
    <>
      {/* Under its label: beside it, its four names do not fit the row in every language. */}
      <StackedRow
        label={t('dialogs:foldVideo.speed', 'Speed')}
        labelId={labelId}
        disabled={disabled}
      >
        <SegmentedControl
          size="sm"
          fill
          aria-labelledby={labelId}
          value={settings.speed}
          disabled={disabled}
          // Custom starts from the speed it was.
          onChange={(speed) => patch({ speed, rate: foldVideoRate(settings) })}
          options={[
            { value: 'slow', label: t('dialogs:foldVideo.speedSlow', 'Slow') },
            { value: 'normal', label: t('dialogs:foldVideo.speedNormal', 'Normal') },
            { value: 'fast', label: t('dialogs:foldVideo.speedFast', 'Fast') },
            { value: 'custom', label: t('dialogs:foldVideo.speedCustom', 'Custom') },
          ]}
        />
      </StackedRow>
      {settings.speed === 'custom' && (
        <NumberRow
          label={t('dialogs:foldVideo.rate', 'Custom speed')}
          value={settings.rate}
          {...FOLD_VIDEO_RATE}
          minChars={4}
          suffix="×"
          disabled={disabled}
          onCommit={(rate) => patch({ rate })}
        />
      )}
    </>
  );
}

function DiagramRows({ binding }: { binding: FoldVideoExportBinding }) {
  const { t } = useTranslation();
  const { settings, patch, work } = binding;
  const disabled = work !== null;
  return (
    <>
      <ToggleRow
        label={t('dialogs:foldVideo.diagrams', 'Diagram first')}
        checked={settings.diagrams}
        disabled={disabled}
        divider={false}
        onChange={(diagrams) => patch({ diagrams })}
      />
      {settings.diagrams && (
        <NumberRow
          label={t('dialogs:foldVideo.diagramSeconds', 'Shown for')}
          value={settings.diagramSeconds}
          {...FOLD_VIDEO_DIAGRAM_SECONDS}
          minChars={3}
          suffix="s"
          disabled={disabled}
          divider={false}
          onCommit={(diagramSeconds) => patch({ diagramSeconds })}
        />
      )}
    </>
  );
}
