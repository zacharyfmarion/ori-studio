import { useId, useRef } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import type { FoldVideoPatternPlace } from '../../../fold/video/foldVideo';
import { foldVideoCutNote } from '../../../fold/video/foldVideoCutNote';
import { foldVideoLackNote } from '../../../fold/video/foldVideoLackNote';
import { foldVideoOutdatedNote } from '../../../fold/video/foldVideoOutdatedNote';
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
  type FoldVideoSource,
} from '../../../fold/video/foldVideoSettings';
import type { FoldVideoExportBinding } from '../../../fold/video/useFoldVideoExport';
import { PaperStyleChoiceRow } from '../../paper/PaperStyleChoiceRow';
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
  const { source, settings, scope, setScope, reading, steps, range, cuts, status, work } = binding;
  const patch: FoldVideoExportBinding['patch'] = (change) => {
    keepRoom(options.current);
    binding.patch(change);
  };
  const rows = { ...binding, patch };
  const disabled = work !== null;
  const cutNote =
    status === 'ready' && range ? foldVideoCutNote({ steps, range, cuts }, i18n.language, t) : null;
  const dragHelp =
    binding.posed || status === 'undrawable'
      ? null
      : t('dialogs:foldVideo.dragHelp', 'Drag the picture to choose the angle.');
  const outdatedNote = range && foldVideoOutdatedNote({ steps, range }, i18n.language, t);
  const notes = [dragHelp, outdatedNote, cutNote].filter((note) => note !== null);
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
              tooltip: reading && reading.shown === null ? noStepShown(source, t) : undefined,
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
        <PaperStyleChoiceRow
          label={t('dialogs:foldVideo.paperStyle', 'Paper style')}
          help={t('dialogs:foldVideo.paperStyleHelp', 'For this video only.')}
          value={binding.style}
          own={binding.ownStyle}
          disabled={disabled}
          keptLabel={
            source === 'fold'
              ? t('panels:fold.paper.keptStyle', 'This sequence’s own')
              : t('panels:diagram.pagePane.keptStyle', 'This diagram’s own')
          }
          surface="video"
          onChange={binding.setStyle}
        />
        <ColorRow
          label={t('dialogs:paperExport.background', 'Background')}
          value={settings.background}
          disabled={disabled}
          onChange={(background) => patch({ background })}
        />
        <DiagramRows binding={rows} />
        {/* The last row, so that a size with room for it moves none of the others. */}
        {binding.patternPlace && (
          <ToggleRow
            label={t('dialogs:foldVideo.pattern', 'Crease pattern')}
            help={patternHelp(binding.patternPlace, t)}
            checked={settings.pattern}
            disabled={disabled}
            divider={false}
            onChange={(pattern) => patch({ pattern })}
          />
        )}
      </section>
      {notes.length > 0 && (
        <p className={styles.help}>
          {notes.reduce((first, next) =>
            t('dialogs:foldVideo.then', '{{first}} {{next}}', { first, next })
          )}
        </p>
      )}
    </div>
  );
}

/** What the crease pattern's switch does in a picture with that room for one. */
function patternHelp(place: FoldVideoPatternPlace, t: TFunction): string {
  return place === 'above'
    ? t('dialogs:foldVideo.patternHelp', 'Shows each step’s crease pattern above the model.')
    : t(
        'dialogs:foldVideo.patternHelpBeside',
        'Shows each step’s crease pattern to the right of the model.'
      );
}

/** Why there is no step to export alone. */
function noStepShown(source: FoldVideoSource, t: TFunction): string {
  return source === 'fold'
    ? t(
        'dialogs:foldVideo.sheetOnScreen',
        'The flat sheet is on screen. Go to a step to export it alone.'
      )
    : t('dialogs:foldVideo.noStepSelected', 'Select a step that has a picture to export it alone.');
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
  const { settings, patch, work, patternPlace } = binding;
  const disabled = work !== null;
  const fitsPattern = patternPlace !== null;
  return (
    <>
      <ToggleRow
        label={t('dialogs:foldVideo.diagrams', 'Diagram first')}
        checked={settings.diagrams}
        disabled={disabled}
        divider={fitsPattern && !settings.diagrams}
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
          divider={fitsPattern}
          onCommit={(diagramSeconds) => patch({ diagramSeconds })}
        />
      )}
    </>
  );
}
