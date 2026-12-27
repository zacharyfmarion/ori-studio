import { useId, useRef, useState, type ReactNode, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { dashPresetLabel, penCapLabel } from '../../../i18n/enumLabels';
import {
  DASH_PRESETS,
  dashPresetOf,
  dashPresetRuns,
  type DashChoice,
} from '../../../lib/paper/paperDashPresets';
import { formatDashText, parseDashText } from '../../../lib/paper/paperDashText';
import {
  ERODE_SLIDER_RANGE,
  PEN_WIDTH_RANGE,
  setPaperStyleField,
  type PaperStyle,
  type Pen,
} from '../../../lib/paper/paperStyle';
import { NumberField } from '../../ui/NumberField';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/Select';
import { Slider } from '../../ui/Slider';
import { PaperColorEditor } from './PaperColorEditor';
import { paperPartLabel } from './paperPartLabels';
import { penField, penOf, withPen, type PaperLinePart } from './paperParts';
import { DashSample } from './PaperSamples';
import { LINE_SWATCHES } from './paperSwatches';
import { PaperSwitch } from './PaperSwitch';
import { usePaperSliderSize } from './usePaperSliderSize';
import type { PaperStylesBinding } from './usePaperStyles';
import { useTypedText } from './useTypedText';
import styles from './PaperPenEditor.module.css';

/** The widest the slider goes, in pt. The field beside it takes any width a pen can have. */
const SLIDER_WIDTH_MAX = 3;

const roundWidth = (width: number) => Math.round(width * 100) / 100;

/** What a kind of line is drawn with: its colour, its width, its dashes and their ends. */
export function PaperPenEditor({
  part,
  style,
  edit,
}: {
  part: PaperLinePart;
  style: PaperStyle;
  edit: PaperStylesBinding['edit'];
}) {
  const { t } = useTranslation();
  const id = useId();
  const sliderSize = usePaperSliderSize();
  const pen = penOf(style, part);
  const change = (to: Partial<Pen>, options?: { run?: boolean }) =>
    edit(
      penField(part),
      (current) => withPen(current, part, { ...penOf(current, part), ...to }),
      options
    );
  const widthLabel = t('dialogs:settings.paper.pen.widthLabel', 'Width');
  const isAux = part === 'auxCreases';

  return (
    <div className={styles.editor}>
      {/* Hidden, a diagram still draws the ones already in its paper: their pen stays here. */}
      {isAux && (
        <PaperSwitch
          label={t('dialogs:settings.paper.aux.show', 'Show them')}
          checked={style.auxCreases.visible}
          onChange={(visible) =>
            edit('auxCreases.visible', (current) =>
              setPaperStyleField(current, 'auxCreases.visible', visible)
            )
          }
        />
      )}
      <Row label={t('dialogs:settings.paper.pen.color', 'Color')} tall wide>
        <PaperColorEditor
          label={t('dialogs:settings.paper.penColorNamed', '{{pen}} color', {
            pen: paperPartLabel(t, part),
          })}
          value={pen.color}
          swatches={LINE_SWATCHES}
          onChange={(color, options) => change({ color }, options)}
        />
      </Row>
      <Row label={widthLabel}>
        <div className={styles.slider}>
          <Slider
            size={sliderSize}
            aria-label={widthLabel}
            aria-valuetext={t('dialogs:settings.paper.pen.points', '{{width}} pt', {
              width: roundWidth(pen.width),
            })}
            min={PEN_WIDTH_RANGE.min}
            max={SLIDER_WIDTH_MAX}
            step={PEN_WIDTH_RANGE.step}
            value={Math.min(pen.width, SLIDER_WIDTH_MAX)}
            onChange={(width) => change({ width: roundWidth(width) }, { run: true })}
          />
          <NumberField
            className={styles.width}
            label={t('dialogs:settings.paper.pen.widthInPoints', 'Width in points')}
            value={roundWidth(pen.width)}
            min={PEN_WIDTH_RANGE.min}
            max={PEN_WIDTH_RANGE.max}
            step={PEN_WIDTH_RANGE.step}
            suffix="pt"
            steppers={false}
            normalize={roundWidth}
            onCommit={(width) => change({ width })}
          />
        </div>
      </Row>
      <Row label={t('dialogs:settings.paper.pen.dashes', 'Dashes')} labelId={`${id}-dash`} tall>
        <DashEditor labelId={`${id}-dash`} pen={pen} onChange={(dash) => change({ dash })} />
      </Row>
      <Row label={t('dialogs:settings.paper.pen.ends', 'Ends')} labelId={`${id}-ends`}>
        <SegmentedControl
          aria-labelledby={`${id}-ends`}
          size="sm"
          fill
          value={pen.cap}
          onChange={(cap) => change({ cap })}
          options={[
            { value: 'butt', label: penCapLabel(t, 'butt') },
            { value: 'round', label: penCapLabel(t, 'round') },
          ]}
        />
      </Row>
      {isAux && <ErodeRow style={style} edit={edit} sliderSize={sliderSize} />}
    </div>
  );
}

/** A line of the editor: what it sets, and its control beside that. */
function Row({
  label,
  labelId,
  tall = false,
  wide = false,
  children,
}: {
  label: string;
  labelId?: string;
  /** Its control is more than a line high: the label is beside the first. */
  tall?: boolean;
  /** A phone has the control's whole width for it, and only says the label. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={styles.row} data-tall={tall || undefined} data-wide={wide || undefined}>
      <span className={styles.label} id={labelId}>
        {label}
      </span>
      {children}
    </div>
  );
}

/** How a dash that is typed starts, on a solid line. */
const FIRST_TYPED_DASH = [6, 2];

/** The dashes that have a name, and Other… to type one. */
function DashEditor({
  labelId,
  pen,
  onChange,
}: {
  labelId: string;
  pen: Pen;
  onChange: (dash: number[] | null) => void;
}) {
  const { t } = useTranslation();
  /** The dash that Other… opened the field over, where that is one with a name. */
  const [typedOver, setTypedOver] = useState<number[] | null>(null);
  const field = useRef<HTMLInputElement>(null);
  /** Other… was just picked: the keyboard goes to its field as the list shuts. */
  const fieldNext = useRef(false);
  // Another dash than that, from an undo or another style, goes by its own name again.
  const choice: DashChoice =
    typedOver !== null && pen.dash === typedOver ? 'custom' : dashPresetOf(pen);
  const nameOf = (dash: DashChoice) =>
    dash === 'custom' ? t('dialogs:settings.paper.dash.other', 'Other…') : dashPresetLabel(t, dash);
  const pick = (dash: DashChoice) => {
    setTypedOver(dash === 'custom' ? pen.dash : null);
    fieldNext.current = dash === 'custom';
    if (dash !== 'custom') onChange(dashPresetRuns(dash));
    else if (!pen.dash) onChange(FIRST_TYPED_DASH);
  };

  return (
    <div className={styles.dashes}>
      <Select value={choice} onValueChange={(value) => pick(value as DashChoice)}>
        <SelectTrigger aria-labelledby={labelId}>
          <SelectValue>
            <span className={styles.dash}>
              <DashSample dash={pen.dash} cap={pen.cap} />
              {nameOf(choice)}
            </span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent
          fit="available"
          onCloseAutoFocus={(event) => {
            if (!fieldNext.current) return;
            fieldNext.current = false;
            event.preventDefault();
            field.current?.focus();
            field.current?.select();
          }}
        >
          {DASH_PRESETS.map(({ id, dash }) => (
            <SelectItem key={id} value={id} textValue={nameOf(id)}>
              <span className={styles.dash}>
                <DashSample dash={dash} cap="butt" />
                {nameOf(id)}
              </span>
            </SelectItem>
          ))}
          <SelectItem value="custom">{nameOf('custom')}</SelectItem>
        </SelectContent>
      </Select>
      {choice === 'custom' && <DashField ref={field} dash={pen.dash} onChange={onChange} />}
    </div>
  );
}

/** A dash typed as its runs, taken when the field is left; one that is none puts back what was there. */
function DashField({
  dash,
  onChange,
  ref,
}: {
  dash: number[] | null;
  onChange: (dash: number[] | null) => void;
  ref: Ref<HTMLInputElement>;
}) {
  const { t } = useTranslation();
  const noteId = useId();
  const { field } = useTypedText(formatDashText(dash), (typed) => {
    const runs = parseDashText(typed);
    if (runs !== undefined && formatDashText(runs) !== formatDashText(dash)) onChange(runs);
  });
  return (
    <>
      <input
        {...field}
        ref={ref}
        type="text"
        className={styles.runs}
        aria-label={t('dialogs:settings.paper.dash.pattern', 'Dash pattern')}
        aria-describedby={noteId}
        autoComplete="off"
      />
      <span className={styles.note} id={noteId}>
        {t('dialogs:settings.paper.dash.patternHint', 'line, gap, line, gap…')}
      </span>
    </>
  );
}

function ErodeRow({
  style,
  edit,
  sliderSize,
}: {
  style: PaperStyle;
  edit: PaperStylesBinding['edit'];
  sliderSize: 'md' | 'lg';
}) {
  const { t } = useTranslation();
  // As far as this style goes, where that is more than the slider's own range: a file can say so.
  // It never comes down again under the drag that lowers it.
  const [most, setMost] = useState<number>(ERODE_SLIDER_RANGE.max);
  if (style.erode > most) setMost(style.erode);
  const label = t('dialogs:settings.paper.erode', 'Erode');
  const percent = `${Math.round(style.erode * 10_000) / 100}%`;
  return (
    <div className={styles.erode}>
      <Row label={label}>
        <div className={styles.slider}>
          <Slider
            size={sliderSize}
            aria-label={label}
            aria-valuetext={percent}
            min={ERODE_SLIDER_RANGE.min}
            max={most}
            step={ERODE_SLIDER_RANGE.step}
            value={style.erode}
            onChange={(erode) =>
              edit('erode', (current) => setPaperStyleField(current, 'erode', erode), { run: true })
            }
          />
          <span className={styles.percent}>{percent}</span>
        </div>
      </Row>
      <p className={styles.note}>
        {t(
          'dialogs:settings.paper.erodeNote',
          'Pulls their ends back from the edges of the paper.'
        )}
      </p>
    </div>
  );
}
