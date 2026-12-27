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
import type { LivePaperStyles } from './paperStyleHistory';
import { LINE_SWATCHES } from './paperSwatches';
import { PaperSwitch } from './PaperSwitch';
import { usePaperSliderSize } from './usePaperSliderSize';
import type { PaperEditOptions, PaperStylesBinding } from './usePaperStyles';
import { usePaperStyleOnScreen } from './usePaperStyleOnScreen';
import { useTypedText } from './useTypedText';
import styles from './PaperPenEditor.module.css';

/** The widest the slider goes, in pt. The field beside it takes any width a pen can have. */
const SLIDER_WIDTH_MAX = 3;

const roundWidth = (width: number) => Math.round(width * 100) / 100;

/** A row of the editor sets one thing of a pen, and follows that alone: a drag of it is no other row's. */
interface PenRowProps {
  part: PaperLinePart;
  live: LivePaperStyles;
  onChange: (to: Partial<Pen>, options?: PaperEditOptions) => void;
}

function usePen<Field extends keyof Pen>({ part, live }: PenRowProps, field: Field): Pen[Field] {
  return usePaperStyleOnScreen(live, (style) => penOf(style, part)[field]);
}

/** What a kind of line is drawn with: its colour, its width, its dashes and their ends. */
export function PaperPenEditor({
  part,
  live,
  edit,
}: {
  part: PaperLinePart;
  live: LivePaperStyles;
  edit: PaperStylesBinding['edit'];
}) {
  const row: PenRowProps = {
    part,
    live,
    onChange: (to, options) =>
      edit(
        penField(part),
        (current) => withPen(current, part, { ...penOf(current, part), ...to }),
        options
      ),
  };
  const isAux = part === 'auxCreases';

  return (
    <div className={styles.editor}>
      {/* Hidden, a diagram still draws the ones already in its paper: their pen stays here. */}
      {isAux && <ShowRow live={live} edit={edit} />}
      <ColorRow {...row} />
      <WidthRow {...row} />
      <DashRow {...row} />
      <EndsRow {...row} />
      {isAux && <ErodeRow live={live} edit={edit} />}
    </div>
  );
}

/** What only auxiliary creases have is a setting of the style's own, beside their pen. */
interface AuxRowProps {
  live: LivePaperStyles;
  edit: PaperStylesBinding['edit'];
}

function ShowRow({ live, edit }: AuxRowProps) {
  const { t } = useTranslation();
  const visible = usePaperStyleOnScreen(live, (style) => style.auxCreases.visible);
  return (
    <PaperSwitch
      label={t('dialogs:settings.paper.aux.show', 'Show them')}
      checked={visible}
      onChange={(to) =>
        edit('auxCreases.visible', (current) =>
          setPaperStyleField(current, 'auxCreases.visible', to)
        )
      }
    />
  );
}

function ColorRow(row: PenRowProps) {
  const { t } = useTranslation();
  const color = usePen(row, 'color');
  return (
    <Row label={t('dialogs:settings.paper.pen.color', 'Color')} tall wide>
      <PaperColorEditor
        label={t('dialogs:settings.paper.penColorNamed', '{{pen}} color', {
          pen: paperPartLabel(t, row.part),
        })}
        value={color}
        swatches={LINE_SWATCHES}
        onChange={(to, options) => row.onChange({ color: to }, options)}
      />
    </Row>
  );
}

function WidthRow(row: PenRowProps) {
  const { t } = useTranslation();
  const width = usePen(row, 'width');
  const sliderSize = usePaperSliderSize();
  const label = t('dialogs:settings.paper.pen.widthLabel', 'Width');
  return (
    <Row label={label}>
      <div className={styles.slider}>
        <Slider
          size={sliderSize}
          aria-label={label}
          aria-valuetext={t('dialogs:settings.paper.pen.points', '{{width}} pt', {
            width: roundWidth(width),
          })}
          min={PEN_WIDTH_RANGE.min}
          max={SLIDER_WIDTH_MAX}
          step={PEN_WIDTH_RANGE.step}
          value={Math.min(width, SLIDER_WIDTH_MAX)}
          onChange={(to) => row.onChange({ width: roundWidth(to) }, { run: 'width' })}
        />
        <NumberField
          className={styles.width}
          label={t('dialogs:settings.paper.pen.widthInPoints', 'Width in points')}
          value={roundWidth(width)}
          min={PEN_WIDTH_RANGE.min}
          max={PEN_WIDTH_RANGE.max}
          step={PEN_WIDTH_RANGE.step}
          suffix="pt"
          steppers={false}
          normalize={roundWidth}
          onCommit={(to) => row.onChange({ width: to })}
        />
      </div>
    </Row>
  );
}

function EndsRow(row: PenRowProps) {
  const { t } = useTranslation();
  const cap = usePen(row, 'cap');
  const labelId = useId();
  return (
    <Row label={t('dialogs:settings.paper.pen.ends', 'Ends')} labelId={labelId}>
      <SegmentedControl
        aria-labelledby={labelId}
        size="sm"
        fill
        value={cap}
        onChange={(to) => row.onChange({ cap: to })}
        options={[
          { value: 'butt', label: penCapLabel(t, 'butt') },
          { value: 'round', label: penCapLabel(t, 'round') },
        ]}
      />
    </Row>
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
function DashRow(row: PenRowProps) {
  const { t } = useTranslation();
  const dash = usePen(row, 'dash');
  const cap = usePen(row, 'cap');
  const labelId = useId();
  /** The dash that Other… opened the field over, where that is one with a name. */
  const [typedOver, setTypedOver] = useState<number[] | null>(null);
  const field = useRef<HTMLInputElement>(null);
  /** Other… was just picked: the keyboard goes to its field as the list shuts. */
  const fieldNext = useRef(false);
  // Another dash than that, from an undo or another style, goes by its own name again.
  const choice: DashChoice =
    typedOver !== null && dash === typedOver ? 'custom' : dashPresetOf({ dash });
  const nameOf = (named: DashChoice) =>
    named === 'custom'
      ? t('dialogs:settings.paper.dash.other', 'Other…')
      : dashPresetLabel(t, named);
  const change = (to: number[] | null) => row.onChange({ dash: to });
  const pick = (picked: DashChoice) => {
    setTypedOver(picked === 'custom' ? dash : null);
    fieldNext.current = picked === 'custom';
    if (picked !== 'custom') change(dashPresetRuns(picked));
    else if (!dash) change(FIRST_TYPED_DASH);
  };

  return (
    <Row label={t('dialogs:settings.paper.pen.dashes', 'Dashes')} labelId={labelId} tall>
      <div className={styles.dashes}>
        <Select value={choice} onValueChange={(value) => pick(value as DashChoice)}>
          <SelectTrigger aria-labelledby={labelId}>
            <SelectValue>
              <span className={styles.dash}>
                <DashSample dash={dash} cap={cap} />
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
            {DASH_PRESETS.map((preset) => (
              <SelectItem key={preset.id} value={preset.id} textValue={nameOf(preset.id)}>
                <span className={styles.dash}>
                  <DashSample dash={preset.dash} cap="butt" />
                  {nameOf(preset.id)}
                </span>
              </SelectItem>
            ))}
            <SelectItem value="custom">{nameOf('custom')}</SelectItem>
          </SelectContent>
        </Select>
        {choice === 'custom' && <DashField ref={field} dash={dash} onChange={change} />}
      </div>
    </Row>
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

function ErodeRow({ live, edit }: AuxRowProps) {
  const { t } = useTranslation();
  const erode = usePaperStyleOnScreen(live, (style) => style.erode);
  const sliderSize = usePaperSliderSize();
  // As far as this style goes, where that is more than the slider's own range: a file can say so.
  // It never comes down again under the drag that lowers it.
  const [most, setMost] = useState<number>(ERODE_SLIDER_RANGE.max);
  if (erode > most) setMost(erode);
  const label = t('dialogs:settings.paper.erode', 'Erode');
  const percent = `${Math.round(erode * 10_000) / 100}%`;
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
            value={erode}
            onChange={(to) =>
              edit('erode', (current) => setPaperStyleField(current, 'erode', to), { run: 'erode' })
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
