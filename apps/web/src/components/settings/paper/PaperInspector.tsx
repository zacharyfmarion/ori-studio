import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Download } from 'lucide-react';
import type { PaperPresetRow } from '../../../lib/paperPresetRows';
import { lightStrength, setPaperStyleField } from '../../../lib/paper/paperStyle';
import { Button } from '../../ui/Button';
import { PaperHistoryButtons } from './PaperHistoryButtons';
import { PaperPartEditor } from './PaperPartEditor';
import { paperPartLabel } from './paperPartLabels';
import { PaperPartRow } from './PaperPartRow';
import {
  penOf,
  SHEET_LINE_PARTS,
  STEP_LINE_PARTS,
  type PaperLinePart,
  type PaperPart,
} from './paperParts';
import { LightSample, LineSample } from './PaperSamples';
import { PaperSides } from './PaperSides';
import { PaperStyleMenu } from './PaperStyleMenu';
import { PaperStyleNameField } from './PaperStyleNameField';
import { PaperSwitch } from './PaperSwitch';
import { PaperTextButton } from './PaperTextButton';
import type { PaperPartsOnShow } from './usePaperParts';
import type { PaperStylesBinding } from './usePaperStyles';
import styles from './PaperInspector.module.css';

/**
 * The style on screen, to change: its name, the colours of its paper, its lines and its light.
 * One part at a time is open, and the others step back while it is.
 */
export function PaperInspector({
  binding,
  parts,
  phone,
  nameTakesFocus,
  onToggle,
  onDuplicate,
  onDelete,
}: {
  binding: PaperStylesBinding;
  parts: PaperPartsOnShow;
  /** On a phone a part opens on a screen of its own, and the style's ⋯ is up here. */
  phone: boolean;
  /** `PaperStyleNameField.takesFocus`: a style that was just made is there to be named. */
  nameTakesFocus: () => boolean;
  onToggle: (part: PaperPart) => void;
  onDuplicate: (row: PaperPresetRow) => void;
  onDelete: (row: PaperPresetRow) => void;
}) {
  const { t } = useTranslation();
  const { inUse, style, edit } = binding;
  const { point } = parts;
  const open = phone ? null : parts.open;
  const quiet = open !== null;
  const name = binding.nameOf(inUse);
  const own = inUse.builtIn === null;
  const { author } = inUse.preset;
  const exportLabel = t('dialogs:settings.paper.presets.export', 'Export…');
  const exportFile = () => void binding.exportFile(inUse, 'button');

  const rowOf = (part: PaperPart, value: string, sample: ReactNode) => (
    <PaperPartRow
      key={part}
      part={part}
      name={paperPartLabel(t, part)}
      value={value}
      sample={sample}
      open={open === part}
      quiet={quiet && open !== part}
      phone={phone}
      onToggle={() => onToggle(part)}
      onPoint={point}
    >
      <PaperPartEditor part={part} style={style} edit={edit} />
    </PaperPartRow>
  );
  const lineRow = (part: PaperLinePart) =>
    rowOf(
      part,
      part === 'auxCreases' && !style.auxCreases.visible
        ? t('dialogs:settings.paper.aux.hidden', 'Hidden')
        : t('dialogs:settings.paper.pen.points', '{{width}} pt', {
            width: Math.round(penOf(style, part).width * 100) / 100,
          }),
      <LineSample style={style} part={part} />
    );

  return (
    <div className={styles.inspector}>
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
          <span className={styles.name}>{name}</span>
        )}
        <div className={styles.tools}>
          <PaperHistoryButtons {...binding} />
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

      <Group title={t('dialogs:settings.paper.paperTitle', 'Paper')} quiet={quiet}>
        <PaperSides
          style={style}
          open={open}
          phone={phone}
          onToggle={onToggle}
          onPoint={point}
          onSwap={() =>
            edit('paper.front', (current) => ({
              ...current,
              paper: { front: current.paper.back, back: current.paper.front },
            }))
          }
        >
          {(open === 'front' || open === 'back') && (
            <PaperPartEditor key={open} part={open} style={style} edit={edit} />
          )}
        </PaperSides>
      </Group>
      <Group title={t('dialogs:settings.paper.linesTitle', 'Lines')} quiet={quiet}>
        {SHEET_LINE_PARTS.map(lineRow)}
      </Group>
      <Group title={t('dialogs:settings.paper.diagramSteps', 'Diagram steps')} quiet={quiet}>
        {STEP_LINE_PARTS.map(lineRow)}
      </Group>
      <Group title={t('dialogs:settings.paper.foldedPaperTitle', 'Folded paper')} quiet={quiet}>
        {rowOf(
          'light',
          style.light.enabled
            ? `${Math.round(lightStrength(style.light) * 100)}%`
            : t('dialogs:settings.paper.light.off', 'Off'),
          <LightSample style={style} />
        )}
        <div className={styles.switch} data-quiet={quiet || undefined}>
          <PaperSwitch
            label={t('dialogs:settings.paper.folds.asEdges', 'Draw folds as edges')}
            note={t('dialogs:settings.paper.folds.asEdgesNote', 'In simulations')}
            checked={style.foldsAsEdges}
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
