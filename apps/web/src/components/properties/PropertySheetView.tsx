import { useId, useRef, useSyncExternalStore, type ComponentType, type ReactNode } from 'react';
import {
  Copy,
  FileDown,
  Image,
  Origami,
  Pin,
  Play,
  RotateCcw,
  SquareDashed,
  Trash2,
  Type,
  type LucideIcon,
} from 'lucide-react';
import {
  visiblePropertyFields,
  type ActionField,
  type ColorField,
  type ControlVerb,
  type DirectionField,
  type NumberField,
  type PropertyCredit,
  type PropertyField,
  type PropertyNotice,
  type PropertySection,
  type PropertySheet,
  type PropertySheetAction,
  type RevealField,
  type SegmentedField,
  type SliderField,
  type StepperField,
} from '../../lib/propertyDescriptors';
import { AffineSpreadCredit } from '../paper/AffineSpreadCredit';
import { LayerRevealPad } from '../paper/LayerRevealControl';
import { SpreadDirectionCompass } from '../paper/LayerSpreadRows';
import { Button } from '../ui/Button';
import { CollapsibleSection, CollapsibleSectionHint } from '../ui/CollapsibleSection';
import { IconButton } from '../ui/IconButton';
import { Notice } from '../ui/Notice';
import { Pager } from '../ui/Pager';
import { SegmentedControl } from '../ui/SegmentedControl';
import {
  ColorRow,
  FieldRow,
  NumberRow,
  SegmentedRow,
  type SegmentedRowOption,
  SelectRow,
  SliderRow,
  StackedRow,
  TextRow,
  ToggleRow,
} from '../ui/fieldRows';
import styles from './PropertySheetView.module.css';

/**
 * Attributes a host puts on the sheet's own DOM and on every menu the sheet
 * opens outside it (a select's portalled list), so a press on either counts
 * as a press on the host's surface. `data-*` only: the host is marking the
 * surface, not styling or wiring it.
 */
export type PropertySurfaceProps = Record<`data-${string}`, string>;

/**
 * The names a catalog may put in `sheet.icon`. The catalog is JSX-free, so the
 * resolution to a glyph lives here; an unknown name draws nothing.
 */
const SHEET_ICONS: Record<string, LucideIcon> = {
  image: Image,
  text: Type,
  region: SquareDashed,
  'folded-figure': Origami,
  'inline-simulation': Play,
};

/**
 * The names a catalog may put in an action's `icon`, a header verb's or an
 * action row's button's: the glyphs the object's toolbar draws for the same
 * verbs (`foldedFigureActionIcons`), the Diagram's Step pane for its step's,
 * and the pin that holds a face still (the simulator's, as the Layer order
 * dialog's Hold still draws it).
 */
const ACTION_ICONS: Record<string, LucideIcon> = {
  export: FileDown,
  duplicate: Copy,
  delete: Trash2,
  'hold-still': Pin,
};

/**
 * The credits a segmented field may name (`SegmentedField.credit`), drawn
 * beside its label: the same component the spread rows draw beside Spread by.
 */
const CREDITS: Record<PropertyCredit, ComponentType> = {
  'affine-spread': AffineSpreadCredit,
};

/** A segmented field's options as a control takes them: one held back is greyed, its reason the tooltip. */
function segmentedOptions(field: SegmentedField): SegmentedRowOption[] {
  return field.options.map(({ id, label, reason }) =>
    reason === undefined ? { id, label } : { id, label, disabled: true, tooltip: reason }
  );
}

/** A field's credit, or nothing for a field that names none. */
function creditOf(credit: PropertyCredit | undefined): ReactNode {
  const Credit = credit ? CREDITS[credit] : undefined;
  return Credit ? <Credit /> : undefined;
}

/**
 * One {@link PropertySheet}, rendered.
 *
 * The renderer knows the eleven field kinds and the five commit protocols and
 * nothing else — not which object the sheet describes, nor where its values
 * live. Every decision that could differ per kind is data on the field:
 * `support` hides (`not-applicable`) or disables with `reason` (`unsupported`),
 * `reset` is the row's trailing affordance — on a toggle, an "Overridden" note
 * and a switch back to `inherited`; on an action row, a verb of its own before
 * the readout — and the protocol says how the row commits. That is what lets
 * a catalog be tested with identity `t` and `vi.fn` deps, and what keeps a new
 * object kind from needing a new form.
 *
 * `onCommit(fieldId)` fires once per recorded change — inside the discrete
 * commit, the draft commit, the continuous `end`, a reset (an action row's
 * too) and a stepper's press — never per input event, so a host can count
 * property edits without seeing values; never for an action row's button,
 * which starts what records its own. `onAction(actionId)` fires once per
 * press of a header verb.
 *
 * The parts only some kinds use — header `actions`, a warning subtitle, a
 * `stacked` segmented field, a segmented field's `credit`, a stepper, an
 * action row, a reveal pad, a direction compass, a `note`, a `help` mark, a
 * `spaced` section, a section's `notice` — draw nothing for a kind that
 * leaves them out, which renders as it always has.
 */
export function PropertySheetView({
  sheet,
  surfaceProps,
  onCommit,
  onAction,
}: {
  sheet: PropertySheet;
  surfaceProps?: PropertySurfaceProps;
  onCommit?: (fieldId: string) => void;
  onAction?: (actionId: string) => void;
}) {
  const Icon = sheet.icon ? SHEET_ICONS[sheet.icon] : undefined;
  const actions = sheet.actions ?? [];
  return (
    <div className={styles.sheet} data-property-sheet="" {...surfaceProps}>
      <header className={styles.header} data-actions={actions.length > 0 || undefined}>
        {Icon && (
          <span className={styles.icon}>
            <Icon size={14} aria-hidden />
          </span>
        )}
        <div className={styles.titles}>
          <h2 className={styles.title}>{sheet.title}</h2>
          {sheet.subtitle && (
            <span
              className={styles.subtitle}
              data-property-sheet-subtitle=""
              data-tone={sheet.subtitleTone}
            >
              {sheet.subtitle}
            </span>
          )}
        </div>
        {actions.length > 0 && (
          <div className={styles.actions}>
            {actions.map((action) => (
              <ActionButton key={action.id} action={action} onAction={onAction} />
            ))}
          </div>
        )}
      </header>
      {sheet.sections.map((section) => (
        <SectionView
          key={section.id}
          section={section}
          surfaceProps={surfaceProps}
          onCommit={onCommit}
        />
      ))}
    </div>
  );
}

function SectionView({
  section,
  surfaceProps,
  onCommit,
}: {
  section: PropertySection;
  surfaceProps?: PropertySurfaceProps;
  onCommit?: (fieldId: string) => void;
}) {
  const fields = visiblePropertyFields(section);
  if (fields.length === 0) return null;
  const fieldRows = fields.map((field) => (
    <FieldView key={field.id} field={field} surfaceProps={surfaceProps} onCommit={onCommit} />
  ));
  const notice = section.notice ? <SectionNoticeView notice={section.notice} /> : null;
  const rows = section.spaced ? (
    <div className={styles.spaced}>
      {fieldRows}
      {notice}
    </div>
  ) : (
    <>
      {fieldRows}
      {notice}
    </>
  );
  // An untitled section is the sheet's plain body: rows with no header to
  // fold behind, the shape a one-section sheet wants.
  if (section.title === undefined) {
    return (
      <div className={styles.section} data-property-sheet-section="">
        {section.description && (
          <CollapsibleSectionHint>{section.description}</CollapsibleSectionHint>
        )}
        {rows}
      </div>
    );
  }
  return (
    <CollapsibleSection
      title={section.title}
      description={section.description}
      collapsible={section.collapsible}
      defaultOpen={section.defaultOpen ?? true}
    >
      {rows}
    </CollapsibleSection>
  );
}

function FieldView({
  field,
  surfaceProps,
  onCommit,
}: {
  field: PropertyField;
  surfaceProps?: PropertySurfaceProps;
  onCommit?: (fieldId: string) => void;
}) {
  const disabled = field.support === 'unsupported';
  const title = disabled ? field.reason : undefined;
  const committed = () => onCommit?.(field.id);
  const reset = field.reset
    ? () => {
        field.reset?.();
        committed();
      }
    : undefined;

  switch (field.kind) {
    case 'toggle':
      return (
        <ToggleRow
          label={field.label}
          help={field.help}
          note={field.note?.text}
          checked={field.value}
          inherited={field.inherited}
          disabled={disabled}
          title={title}
          onChange={(next) => {
            field.commit(next);
            committed();
          }}
          onReset={reset}
        />
      );
    case 'select':
      return (
        <SelectRow
          label={field.label}
          value={field.value}
          options={field.options}
          placeholder={field.placeholder}
          disabled={disabled}
          title={title}
          onChange={(next) => {
            if (next === field.value) return;
            field.commit(next);
            committed();
          }}
          onReset={reset}
          contentProps={surfaceProps}
        />
      );
    case 'segmented':
      if (field.layout === 'stacked') {
        return (
          <StackedSegmentedFieldView
            field={field}
            disabled={disabled}
            title={title}
            onCommit={committed}
          />
        );
      }
      return (
        <SegmentedRow
          label={field.label}
          help={field.help}
          aside={creditOf(field.credit)}
          value={field.value}
          options={segmentedOptions(field)}
          disabled={disabled}
          title={title}
          onChange={(next) => {
            if (next === field.value) return;
            field.commit(next);
            committed();
          }}
          onReset={reset}
        />
      );
    case 'number':
      return (
        <NumberFieldView
          field={field}
          disabled={disabled}
          title={title}
          onCommit={committed}
          onReset={reset}
        />
      );
    case 'text':
      return (
        <TextRow
          label={field.label}
          value={field.value}
          placeholder={field.placeholder}
          disabled={disabled}
          title={title}
          onCommit={(next) => {
            field.commit(next);
            committed();
          }}
          onReset={reset}
        />
      );
    case 'slider':
      return (
        <SliderFieldView
          field={field}
          disabled={disabled}
          title={title}
          onCommit={committed}
          onReset={reset}
        />
      );
    case 'color':
      return (
        <ColorFieldView
          field={field}
          disabled={disabled}
          title={title}
          onCommit={committed}
          onReset={reset}
        />
      );
    case 'stepper':
      return (
        <StepperFieldView field={field} disabled={disabled} title={title} onCommit={committed} />
      );
    case 'action':
      return (
        <ActionFieldView field={field} disabled={disabled} title={title} onCommit={committed} />
      );
    case 'reveal':
      return (
        <RevealFieldView
          field={field}
          disabled={disabled}
          title={title}
          onCommit={committed}
          onReset={reset}
        />
      );
    case 'direction':
      return (
        <DirectionFieldView field={field} disabled={disabled} title={title} onCommit={committed} />
      );
  }
}

/**
 * The continuous protocol on the reveal pad (`LayerRevealPad`, the spread
 * rows' own): a drag opens the gesture once, follows each move, and ends it
 * once on release; an arrow key is a gesture of its own. A refused `begin`
 * leaves the dot where the value is, and `held` disables the pad while
 * another surface has the layer.
 */
function RevealFieldView({
  field,
  disabled,
  title,
  onCommit,
  onReset,
}: {
  field: RevealField;
  disabled: boolean;
  title?: string;
  onCommit: () => void;
  onReset?: () => void;
}) {
  return (
    <LayerRevealPad
      label={field.label}
      value={field.value}
      disabled={disabled || field.held}
      title={title}
      begin={field.begin}
      update={field.update}
      end={() => {
        field.end();
        onCommit();
      }}
      onReset={onReset}
    />
  );
}

/**
 * Eight buttons round a centre (`SpreadDirectionCompass`, the spread rows'
 * own), the chosen one pressed. A press of another is one commit; a refused
 * one — every one on an unsupported field, with its reason — keeps its place
 * and the focus, and does nothing.
 */
function DirectionFieldView({
  field,
  disabled,
  title,
  onCommit,
}: {
  field: DirectionField;
  disabled: boolean;
  title?: string;
  onCommit: () => void;
}) {
  return (
    <FieldRow label={field.label} kind="segmented" disabled={disabled} title={title}>
      <SpreadDirectionCompass
        label={field.groupLabel ?? field.label}
        directions={field.options.map((option) => ({
          value: option.id,
          label: option.label,
          pressed: option.id === field.value,
          disabled,
          waiting: false,
          hint: disabled ? field.reason : undefined,
          run: () => {
            if (disabled || option.id === field.value) return;
            field.commit(option.id);
            onCommit();
          },
        }))}
      />
    </FieldRow>
  );
}

/**
 * A section's notice, after its rows and inset as the Diagram's Picture
 * section insets its own: the sentence, and the fixes it offers as buttons
 * under it.
 */
function SectionNoticeView({ notice }: { notice: PropertyNotice }) {
  return (
    <div className={styles.notice}>
      <Notice
        tone={notice.tone}
        actions={(notice.actions ?? []).map((action) => ({
          id: action.id,
          label: action.label,
          disabled: action.disabled,
          run: action.run,
        }))}
      >
        {notice.text}
      </Notice>
    </div>
  );
}

/**
 * One of the object's verbs, in the header as the Step pane has its step's:
 * a small icon button named by its label, disabled with its hint.
 */
function ActionButton({
  action,
  onAction,
}: {
  action: PropertySheetAction;
  onAction?: (actionId: string) => void;
}) {
  const Icon = ACTION_ICONS[action.icon];
  return (
    <IconButton
      size="sm"
      aria-label={action.label}
      title={action.disabled && action.hint ? action.hint : action.label}
      disabled={action.disabled}
      onClick={() => {
        action.run();
        onAction?.(action.id);
      }}
    >
      {Icon && <Icon size={15} />}
    </IconButton>
  );
}

/**
 * A segmented field laid out `stacked`: the label over the control, the
 * control across the row (the Step pane's Show as). The visible label names
 * the group, so it is announced once.
 */
function StackedSegmentedFieldView({
  field,
  disabled,
  title,
  onCommit,
}: {
  field: SegmentedField;
  disabled: boolean;
  title?: string;
  onCommit: () => void;
}) {
  const labelId = useId();
  return (
    <StackedRow
      label={field.label}
      labelId={labelId}
      aside={creditOf(field.credit)}
      disabled={disabled}
      title={title}
    >
      <SegmentedControl
        size="sm"
        fill
        aria-labelledby={labelId}
        value={field.value}
        disabled={disabled}
        options={segmentedOptions(field).map(({ id, ...option }) => ({ value: id, ...option }))}
        onChange={(next) => {
          if (next === field.value) return;
          field.commit(next);
          onCommit();
        }}
      />
    </StackedRow>
  );
}

/**
 * A row's verb as the row draws it: refused — keeping its place and the focus
 * a press gave it, and doing nothing — while its descriptor refuses it, or
 * while the whole field is unsupported, with the field's reason as its hint
 * then. `after` runs once the verb has run: a step's commit, a reset's.
 */
function refusable(
  verb: ControlVerb,
  unsupported: boolean,
  reason: string | undefined,
  after?: () => void
): ControlVerb {
  const refused = unsupported || verb.disabled;
  return {
    label: verb.label,
    disabled: refused,
    hint: unsupported ? (reason ?? verb.hint) : verb.hint,
    run: () => {
      if (refused) return;
      verb.run();
      after?.();
    },
  };
}

/**
 * ‹ where it stands ›, in a row with its label and its note, and the row's
 * button after it when it has one. A refused verb — the descriptor's, or every
 * one on an unsupported field, with its reason — keeps its place and its focus
 * and does nothing. A step that runs is one commit; the button opens what it
 * opens and commits nothing.
 */
function StepperFieldView({
  field,
  disabled,
  title,
  onCommit,
}: {
  field: StepperField;
  disabled: boolean;
  title?: string;
  onCommit: () => void;
}) {
  const step = (verb: ControlVerb | undefined) =>
    verb ? refusable(verb, disabled, field.reason, onCommit) : undefined;
  // Named by the row's label, so "Layer order" is said once.
  const labelId = useId();
  const pager = (
    <Pager labelledBy={labelId} previous={step(field.previous)} next={step(field.next)}>
      {field.readout}
    </Pager>
  );
  const action = field.action ? refusable(field.action, disabled, field.reason) : undefined;
  return (
    <FieldRow
      label={field.label}
      labelId={labelId}
      kind="text"
      disabled={disabled}
      title={title}
      note={field.note?.text}
      noteKind={field.note?.kind}
    >
      {action ? (
        <span className={styles.stepper}>
          {pager}
          <Button
            size="sm"
            variant="secondary"
            title={action.disabled ? action.hint : undefined}
            aria-disabled={action.disabled || undefined}
            onClick={action.run}
          >
            {action.label}
          </Button>
        </span>
      ) : (
        pager
      )}
    </FieldRow>
  );
}

/**
 * Where a value stands and the one button that does something about it, at
 * the row's end; and, while the value has a default to go back to, the reset
 * before the readout, so the button keeps its place — and the focus — as the
 * reset comes and goes (Zach: nothing that appears on change may move the
 * control being edited). The three are a group named by the row's label, and
 * the button is described by the readout, so "Pick" is heard with where the
 * value stands. The button starts what it starts and commits nothing; the
 * reset is one commit. A refused verb — the descriptor's, or both on an
 * unsupported field, with its reason — keeps its place and its focus and does
 * nothing.
 */
function ActionFieldView({
  field,
  disabled,
  title,
  onCommit,
}: {
  field: ActionField;
  disabled: boolean;
  title?: string;
  onCommit: () => void;
}) {
  const labelId = useId();
  const readoutId = useId();
  const action = refusable(field.action, disabled, field.reason);
  const reset = field.resetVerb
    ? refusable(field.resetVerb, disabled, field.reason, onCommit)
    : undefined;
  const Icon = field.action.icon ? ACTION_ICONS[field.action.icon] : undefined;
  return (
    <FieldRow
      label={field.label}
      labelId={labelId}
      kind="text"
      disabled={disabled}
      title={title}
      note={field.note?.text}
      noteKind={field.note?.kind}
    >
      <span
        className={styles.action}
        role="group"
        aria-labelledby={labelId}
        data-disabled={disabled || undefined}
      >
        <span className={styles.lead}>
          {reset && (
            // The reset on the left of what it resets, as the Diagram's Layers
            // inspector has it (DiagramStepPlacement): a small icon button.
            <IconButton
              size="sm"
              aria-label={reset.label}
              title={reset.disabled && reset.hint ? reset.hint : reset.label}
              aria-disabled={reset.disabled || undefined}
              onClick={reset.run}
            >
              <RotateCcw size={14} aria-hidden="true" />
            </IconButton>
          )}
          <span className={styles.readout} id={readoutId}>
            {field.readout}
          </span>
        </span>
        <Button
          size="sm"
          variant="secondary"
          isActive={field.action.pressed}
          aria-pressed={field.action.pressed}
          aria-describedby={readoutId}
          title={action.disabled ? action.hint : undefined}
          aria-disabled={action.disabled || undefined}
          onClick={action.run}
        >
          {Icon && <Icon size={14} aria-hidden="true" />}
          {action.label}
        </Button>
      </span>
    </FieldRow>
  );
}

/**
 * A number row that shows a live value while one moves (an orbit mid-drag) and
 * the committed value otherwise. Subscribed here so only this row re-renders
 * for it.
 */
function NumberFieldView({
  field,
  disabled,
  title,
  onCommit,
  onReset,
}: {
  field: NumberField;
  disabled: boolean;
  title?: string;
  onCommit: () => void;
  onReset?: () => void;
}) {
  const live = field.live;
  const liveValue = useSyncExternalStore<number | undefined>(
    live?.subscribe ?? subscribeNothing,
    live?.read ?? readNothing
  );
  return (
    <NumberRow
      label={field.label}
      value={liveValue ?? field.value}
      min={field.min}
      max={field.max}
      step={field.step}
      suffix={field.suffix}
      disabled={disabled}
      title={title}
      normalize={field.normalize}
      onCommit={(next) => {
        field.commit(next);
        onCommit();
      }}
      onReset={onReset}
    />
  );
}

function subscribeNothing(): () => void {
  return () => {};
}

function readNothing(): undefined {
  return undefined;
}

/**
 * The continuous protocol on a slider: `GestureSlider` opens the gesture on
 * the first `input` and closes it on the native `change`, and a refused
 * `begin` leaves the thumb where the value is. `held` disables the row while
 * another surface has the layer.
 */
function SliderFieldView({
  field,
  disabled,
  title,
  onCommit,
  onReset,
}: {
  field: SliderField;
  disabled: boolean;
  title?: string;
  onCommit: () => void;
  onReset?: () => void;
}) {
  return (
    <SliderRow
      label={field.label}
      help={field.help}
      ariaLabel={field.ariaLabel}
      valueText={field.valueText}
      value={field.value}
      min={field.min}
      max={field.max}
      step={field.step}
      disabled={disabled || field.held}
      title={title}
      format={field.format}
      onChange={field.update}
      onGestureStart={field.begin}
      onGestureCommit={() => {
        field.end();
        onCommit();
      }}
      commitLabel={field.undoLabel ?? ''}
      onReset={onReset}
    />
  );
}

/**
 * The continuous protocol on a colour swatch: the native picker fires `change`
 * per pointer move while open, so the first one opens the gesture and the
 * blur that closes the picker ends it. The latch is a ref rather than the
 * bracket's own state because a `begin` refused for the whole pick must not
 * be retried on every move of that same pick.
 */
function ColorFieldView({
  field,
  disabled,
  title,
  onCommit,
  onReset,
}: {
  field: ColorField;
  disabled: boolean;
  title?: string;
  onCommit: () => void;
  onReset?: () => void;
}) {
  const pick = useRef<'idle' | 'open' | 'refused'>('idle');
  return (
    <ColorRow
      label={field.label}
      value={field.value}
      disabled={disabled || field.held}
      clearDisabled={(disabled && !field.resetWhileUnsupported) || field.held}
      title={title}
      onChange={(next) => {
        if (pick.current === 'refused') return;
        if (pick.current === 'idle') {
          if (!field.begin()) {
            pick.current = 'refused';
            return;
          }
          pick.current = 'open';
        }
        field.update(next);
      }}
      onCommit={() => {
        const state = pick.current;
        pick.current = 'idle';
        if (state !== 'open') return;
        field.end();
        onCommit();
      }}
      onClear={onReset}
    />
  );
}
