import { memo, useCallback, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Lock } from 'lucide-react';
import type { PaperPresetRow } from '../../../lib/paperPresetRows';
import { lightStrength, setPaperStyleField } from '../../../lib/paper/paperStyle';
import { Button } from '../../ui/Button';
import { PaperHistoryButtons } from './PaperHistoryButtons';
import { PaperPartEditor } from './PaperPartEditor';
import { paperPartLabel } from './paperPartLabels';
import { PaperPartRow, type PaperPartRowState } from './PaperPartRow';
import {
  isPaperSidePart,
  penShown,
  SHEET_LINE_PARTS,
  STEP_LINE_PARTS,
  type PaperLinePart,
  type PaperPart,
} from './paperParts';
import { LightSample, LineSample } from './PaperSamples';
import { PaperSides } from './PaperSides';
import type { LivePaperStyles } from './paperStyleHistory';
import { PaperStyleMenu } from './PaperStyleMenu';
import { PaperStyleNameField } from './PaperStyleNameField';
import { PaperSwitch } from './PaperSwitch';
import { PaperTextButton } from './PaperTextButton';
import type { PaperStylesBinding } from './usePaperStyles';
import { usePaperStyleOnScreen } from './usePaperStyleOnScreen';
import styles from './PaperInspector.module.css';

interface HeadProps {
  binding: PaperStylesBinding;
  /** On a phone a part opens on a screen of its own, and the style's ⋯ is up here. */
  phone: boolean;
  /** `PaperStyleNameField.takesFocus`: a style that was just made is there to be named. */
  nameTakesFocus: () => boolean;
  onDuplicate: (row: PaperPresetRow) => void;
  onDelete: (row: PaperPresetRow) => void;
}

/**
 * The style on screen, to change: its name, the colours of its paper, its lines and its light.
 * One part at a time is open, and the others step back while it is.
 */
export function PaperInspector({
  live,
  open,
  onToggle,
  onPoint,
  ...head
}: HeadProps &
  Pick<PaperPartRowState, 'onToggle' | 'onPoint'> & {
    live: LivePaperStyles;
    /** The part that is open here, or null. */
    open: PaperPart | null;
  }) {
  const { t } = useTranslation();
  const { phone } = head;
  const { edit } = head.binding;
  const foldsAsEdges = usePaperStyleOnScreen(live, (style) => style.foldsAsEdges);
  const quiet = open !== null;
  const swap = useCallback(
    () =>
      edit('paper.front', (current) => ({
        ...current,
        paper: { front: current.paper.back, back: current.paper.front },
      })),
    [edit]
  );

  const editor = open && <PaperPartEditor key={open} part={open} live={live} edit={edit} />;
  const rowOf = (part: PaperPart) => ({
    live,
    open: open === part,
    quiet: quiet && open !== part,
    phone,
    onToggle,
    onPoint,
    children: open === part ? editor : undefined,
  });
  const lineRow = (part: PaperLinePart) => <LineRow key={part} {...rowOf(part)} part={part} />;
  const side = open && isPaperSidePart(open) ? open : null;

  return (
    <div className={styles.inspector}>
      <Head {...head} quiet={quiet} />
      <Group title={t('dialogs:settings.paper.paperTitle', 'Paper')} quiet={quiet}>
        <PaperSides
          live={live}
          open={side}
          quiet={quiet}
          phone={phone}
          onToggle={onToggle}
          onPoint={onPoint}
          onSwap={swap}
        >
          {side && editor}
        </PaperSides>
      </Group>
      <Group title={t('dialogs:settings.paper.linesTitle', 'Lines')} quiet={quiet}>
        {SHEET_LINE_PARTS.map(lineRow)}
      </Group>
      <Group title={t('dialogs:settings.paper.diagramSteps', 'Diagram steps')} quiet={quiet}>
        {STEP_LINE_PARTS.map(lineRow)}
      </Group>
      <Group title={t('dialogs:settings.paper.foldedPaperTitle', 'Folded paper')} quiet={quiet}>
        <LightRow {...rowOf('light')} />
        <div className={styles.switch} data-quiet={quiet || undefined}>
          <PaperSwitch
            label={t('dialogs:settings.paper.folds.asEdges', 'Draw folds as edges')}
            note={t('dialogs:settings.paper.folds.asEdgesNote', 'In simulations')}
            checked={foldsAsEdges}
            onChange={(asEdges) =>
              edit('foldsAsEdges', (current) =>
                setPaperStyleField(current, 'foldsAsEdges', asEdges)
              )
            }
          />
        </div>
      </Group>
    </div>
  );
}

/** Which style it is, and what is done to it as a whole. It stays put over its parts. */
const Head = memo(function Head({
  binding,
  phone,
  quiet,
  nameTakesFocus,
  onDuplicate,
  onDelete,
}: HeadProps & { quiet: boolean }) {
  const { t } = useTranslation();
  const { inUse } = binding;
  const name = binding.nameOf(inUse);
  const own = inUse.builtIn === null;
  const { author } = inUse.preset;
  const exportLabel = t('dialogs:settings.paper.presets.export', 'Export…');
  const exportFile = () => void binding.exportFile(inUse, 'button');
  return (
    <div className={styles.head}>
      {own ? (
        <PaperStyleNameField
          className={styles.nameField}
          name={name}
          onRename={(to) => binding.rename(inUse, to)}
          takesFocus={nameTakesFocus}
          quiet={quiet}
        />
      ) : (
        <span className={styles.builtIn}>
          <span className={styles.name}>{name}</span>
          <Lock size={14} aria-hidden="true" />
        </span>
      )}
      <div className={styles.tools}>
        <PaperHistoryButtons
          undo={binding.undo}
          redo={binding.redo}
          canUndo={binding.canUndo}
          canRedo={binding.canRedo}
        />
        {phone && (
          <PaperStyleMenu
            row={inUse}
            name={name}
            onDuplicate={() => onDuplicate(inUse)}
            onDelete={() => onDelete(inUse)}
          />
        )}
      </div>
      <p className={styles.note} data-quiet={quiet || undefined}>
        {!own
          ? t('dialogs:settings.paper.styles.builtInNote', 'Built in. Edits make a copy.')
          : author
            ? t('dialogs:settings.paper.presets.by', 'By {{author}}', { author })
            : t('dialogs:settings.paper.styles.ownNote', 'Changes save as you go.')}
      </p>
      <span className={styles.export} data-quiet={quiet || undefined}>
        {phone ? (
          <PaperTextButton icon={<Download size={17} aria-hidden="true" />} onClick={exportFile}>
            {exportLabel}
          </PaperTextButton>
        ) : (
          <Button size="sm" variant="ghost" onClick={exportFile}>
            <Download size={15} aria-hidden="true" />
            {exportLabel}
          </Button>
        )}
      </span>
    </div>
  );
});

function Group({ title, quiet, children }: { title: string; quiet: boolean; children: ReactNode }) {
  return (
    <section className={styles.group}>
      <h3 className={styles.title} data-quiet={quiet || undefined}>
        {title}
      </h3>
      {children}
    </section>
  );
}

interface PartRowProps extends PaperPartRowState {
  live: LivePaperStyles;
}

const LineRow = memo(function LineRow({
  part,
  live,
  ...row
}: PartRowProps & { part: PaperLinePart }) {
  const { t } = useTranslation();
  const width = usePaperStyleOnScreen(live, (style) => penShown(style, part)?.width);
  return (
    <PaperPartRow
      {...row}
      part={part}
      name={paperPartLabel(t, part)}
      value={
        width === undefined
          ? t('dialogs:settings.paper.aux.hidden', 'Hidden')
          : t('dialogs:settings.paper.pen.points', '{{width}} pt', {
              width: Math.round(width * 100) / 100,
            })
      }
      sample={<LineSample part={part} live={live} />}
    />
  );
});

const LightRow = memo(function LightRow({ live, ...row }: PartRowProps) {
  const { t } = useTranslation();
  const percent = usePaperStyleOnScreen(live, ({ light }) =>
    light.enabled ? Math.round(lightStrength(light) * 100) : null
  );
  return (
    <PaperPartRow
      {...row}
      part="light"
      name={paperPartLabel(t, 'light')}
      value={percent === null ? t('dialogs:settings.paper.light.off', 'Off') : `${percent}%`}
      sample={<LightSample live={live} />}
    />
  );
});
