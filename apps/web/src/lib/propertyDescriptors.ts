/**
 * The descriptor language a properties sheet is written in.
 *
 * A kind's catalog (`build<Kind>Properties(target, deps)`) returns one
 * {@link PropertySheet}: plain data, no React, no store — the discipline
 * `cp-workspace/folded/foldedFigureActions.ts` set for verbs, applied to
 * fields. One generic renderer maps each field's `kind` to a shared row by
 * exhaustive switch, so a catalog is testable with an identity `t` and
 * `vi.fn` deps, and a new object kind adds a catalog rather than a form.
 *
 * Nothing here knows about the crease pattern, so a later Design-side
 * inspector can reuse the field and protocol types unchanged.
 *
 * Fields hold *properties* — things with a value — in eleven kinds, and a
 * property that cannot be expressed as one of them is a sign it is not a
 * property. Verbs on the object as a whole (Export…, Duplicate, Delete) may
 * also sit in the sheet's header, as `actions`, so a pane can read like the
 * Diagram's Step pane, whose header carries its step's verbs (Zach,
 * 2026-10-25: "id like it to look the same way that the diagram sidebar
 * looks"). They are the object's catalog verbs, the same ones its toolbar and
 * menu run, never new ones; and the two field kinds that are pressed rather
 * than set each hold a value rather than stand in for a verb: the stepper
 * steps one — which layer order shows — and an `action` row's button starts
 * what sets one somewhere else — a folded figure's held face, picked on the
 * canvas. Two kinds were added on purpose, as the stepper was, for a flat
 * folded figure's layer spread, laid out as the spread rows every other
 * workspace uses (`components/paper/LayerSpreadRows`): `reveal`, a point
 * dragged on a pad, and `direction`, one of eight ways; and one part, a
 * segmented field's `credit`, names the note the spread rows draw beside
 * Spread by while Affine is chosen. `action` was added on purpose too, for the
 * held face: a value with a default to go back to, set by a pick rather than
 * typed.
 * Every one of these parts is optional: a kind that uses none renders as it
 * always has. Every verb, wherever it sits, is a {@link ControlVerb}.
 */

import type { ControlVerb } from './controlVerb';

export type { ControlVerb };

/** The answer `foldedFigureAppearance.ts` gives, generalised: hide 'not-applicable', disable 'unsupported' with a reason. */
export type PropertySupport = 'supported' | 'unsupported' | 'not-applicable';

/**
 * A value that moves outside React — an orbit camera mid-drag, a fold
 * percentage. The row subscribes to it and re-renders alone; the sheet, and
 * the document-derived memos behind it, do not.
 */
export interface LiveValue<T> {
  read(): T;
  subscribe(listener: () => void): () => void;
}

interface FieldBase {
  /** Stable per kind ('opacity', 'frontColor', …). Doubles as the analytics `property` enum. */
  id: string;
  /** Already translated: the catalog calls `t('panels:cpProperties.<kind>.<id>', 'English')` literally. */
  label: string;
  support: PropertySupport;
  /** Translated; the row's title while 'unsupported'. */
  reason?: string;
  /** Translated history label. Absent for non-document fields (an app-wide preference). */
  undoLabel?: string;
  /**
   * Translated: what the property does, for one whose name cannot carry it —
   * an info mark after the label (`FieldRow.help`). Drawn by the kinds whose
   * rows have one: a toggle, a segmented control beside its label, a slider.
   */
  help?: string;
  /**
   * Put the property back to its default, when a default exists — a camera row
   * back to the fold's view. `ColorField.onClear`'s affordance generalised: a
   * reset is still a property edit, not a verb, and it records `undoLabel`
   * like any other commit.
   */
  reset?: () => void;
}

/**
 * Five commit protocols. Which one a field uses is data, so the renderer never
 * guesses how a control commits.
 */
export interface DiscreteCommit<T> {
  /** Toggles, selects, segmented controls: one commit per interaction. */
  protocol: 'discrete';
  value: T;
  commit(next: T): void;
}

export interface DraftCommit<T> {
  /** Typed fields: commit on blur, Enter or a step; the row skips a no-op commit. */
  protocol: 'draft';
  value: T;
  commit(next: T): void;
}

export interface ContinuousCommit<T> {
  /** Sliders and colour pickers: many updates, one recorded gesture. */
  protocol: 'continuous';
  value: T;
  /**
   * Opens the layer's undo bracket; false when another owner holds it (the row
   * then resyncs and does nothing). Called once per gesture by the row.
   */
  begin(): boolean;
  /** Per pointer move; writes the store, records nothing. A no-op once the bracket was aborted underneath it. */
  update(next: T): void;
  /** Closes the bracket once and records `undoLabel` once. */
  end(): void;
  /** True while another surface holds this layer's bracket — the row renders disabled. */
  held: boolean;
}

export interface PropertyOption {
  id: string;
  label: string;
}

export type ToggleField = FieldBase & {
  kind: 'toggle';
  /**
   * The value the row shows once `reset` has cleared it — what it follows
   * while nothing is pinned. A toggle offers no reset button (`FieldRow`), so
   * while `reset` is offered, switching to this value runs `reset` rather than
   * pinning a value that merely agrees with it.
   */
  inherited?: boolean;
  /**
   * Why the switch cannot do what it says now, under its label, read with it
   * (a folded figure's "Spread layers" on a 3D figure). A reason only: a
   * toggle's note line is the one "Overridden" takes.
   */
  note?: FieldNote & { kind: 'reason' };
} & DiscreteCommit<boolean>;
/** `value: null` is the mixed state — nothing chosen, the placeholder shown. */
export type SelectField = FieldBase & {
  kind: 'select';
  options: readonly PropertyOption[];
  placeholder?: string;
} & DiscreteCommit<string | null>;
/**
 * A credit a renderer draws beside a field's label, by name — the catalog is
 * JSX-free, as an icon's name keeps it: `affine-spread` is where affine
 * spreading comes from (DEFOX), the note the spread rows draw beside Spread by
 * (`AffineSpreadCredit`).
 */
export type PropertyCredit = 'affine-spread';

export interface SegmentedPropertyOption extends PropertyOption {
  /** Why this option alone is held back: greyed, with this as its tooltip. */
  reason?: string;
}

export type SegmentedField = FieldBase & {
  kind: 'segmented';
  options: readonly SegmentedPropertyOption[];
  /**
   * `stacked` puts the label over the control and the control across the
   * row, as the Step pane's Show as is: for choices too wide to sit beside
   * their label in a narrow pane. Beside it otherwise.
   */
  layout?: 'beside' | 'stacked';
  /** A credit beside the label while it applies: Spread by while Affine is chosen. */
  credit?: PropertyCredit;
} & DiscreteCommit<string | null>;
export type NumberField = FieldBase & {
  kind: 'number';
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  normalize?: (value: number) => number;
  /** The row shows this while it moves (an orbit mid-drag) and `value` otherwise. */
  live?: LiveValue<number>;
} & DraftCommit<number>;
export type TextField = FieldBase & { kind: 'text'; placeholder?: string } & DraftCommit<string>;
export type SliderField = FieldBase & {
  kind: 'slider';
  min: number;
  max: number;
  step?: number;
  format?: (value: number) => string;
  /** The slider's accessible name, when the label says less out of its section ("Amount": "Spread amount"). */
  ariaLabel?: string;
  /** What a value means, read in place of the bare number ("5% of the model"). */
  valueText?: (value: number) => string;
} & ContinuousCommit<number>;
/** `value` is `#rrggbb`. */
export type ColorField = FieldBase & {
  kind: 'color';
  /**
   * Keep `reset` live while the row is 'unsupported'. An unsupported row's
   * reset is disabled with it, which is right while the whole pin is inert;
   * this is for a colour that is moot here but pinned as part of a pen whose
   * other parts still draw — a fold pen while every fold is drawn as an edge,
   * whose width still sets how heavy those folds are.
   */
  resetWhileUnsupported?: boolean;
} & ContinuousCommit<string>;

/**
 * A short line under a row's label, read with it (`FieldRow.note`).
 *
 * - `reason`: why the row cannot be used now ("Layer order couldn’t be
 *   determined for this figure."). It keeps the label's ink and wraps, since
 *   it is there to be read.
 * - `status`: a quiet fact about the value ("3 constraints"): one line, in
 *   tertiary ink, cut short rather than wrapped.
 */
export interface FieldNote {
  kind: 'reason' | 'status';
  /** Translated. */
  text: string;
}

export interface SteppedCommit {
  /**
   * A stepper: each press of ‹ or › is one commit, under that verb's own undo
   * label. A refused verb (`disabled`) keeps its place and the focus a press
   * gave it, and a press does nothing.
   */
  protocol: 'stepped';
  /** Where it stands, read out between the two ("2 of 5+"), and announced as it changes. */
  readout: string;
  /** Back to the one before; its place stays empty when absent. */
  previous?: ControlVerb;
  /** On to the next; its place stays empty when absent. */
  next?: ControlVerb;
  /** A button after the pager, for what the row opens ("Edit…", the Layer order dialog). */
  action?: ControlVerb;
}

/**
 * A value stepped through one at a time, ‹ where it stands › — a folded
 * figure's layer orders, as the Diagram's pager steps a flat fold's. On an
 * 'unsupported' field every verb is refused, with `reason` as its hint.
 */
export type StepperField = FieldBase & { kind: 'stepper'; note?: FieldNote } & SteppedCommit;

/**
 * An action row's button: a word, as the stepper's Edit… is, with an icon
 * before it where one names the same thing elsewhere.
 */
export interface FieldAction extends ControlVerb {
  /** An icon name, resolved by the renderer; an unknown name draws nothing. */
  icon?: string;
  /**
   * Set on a button that turns something on and off — a pick waiting on the
   * canvas — and true while it is on: drawn pressed, and a press turns it
   * off. Absent on a button that is not a toggle.
   */
  pressed?: boolean;
}

export interface ActionCommit {
  /**
   * Nothing in the row sets the value: the button starts what does — a pick
   * on the canvas — and that records its own entry, so a press commits
   * nothing, as the stepper's Edit… opens what it opens and commits nothing.
   * The reset is the row's one commit.
   */
  protocol: 'action';
  /** Translated; where the value stands ("Middle of the paper"), read before the button. */
  readout: string;
  /** The row's one button, at its end. */
  action: FieldAction;
  /**
   * The value back to its default, while it has one to go back to. A reset
   * like any field's — a property edit, counted as a commit, refused with the
   * row while it is unsupported — but a verb, since this row names it for
   * what it does ("Hold the middle of the paper again") where "Reset <label>
   * to default" says less, and refuses it with why while it cannot act (a
   * fold in flight). Drawn before the readout, so the button keeps its place
   * as the reset comes and goes.
   */
  resetVerb?: ControlVerb;
}

/**
 * A value read out, with one button that does something about it — a flat
 * folded figure's held face: "Middle of the paper" or "Picked", and Pick,
 * which arms a pick on the canvas — and a way back to the default before the
 * readout. On an 'unsupported' field the button and the reset are both
 * refused, with `reason` as their hint.
 */
export type ActionField = Omit<FieldBase, 'reset'> & {
  kind: 'action';
  note?: FieldNote;
  /** Not this kind's: its reset has a name of its own, {@link ActionCommit.resetVerb}. */
  reset?: never;
} & ActionCommit;

/**
 * A point in two dimensions, dragged on a pad — a Default layer spread's
 * reveal: which way, and how far, the deeper layers come out. Its readout
 * is how far, as a share of the pad; arrow keys step it, each step one
 * commit. A drag is one gesture on the continuous protocol; `reset` puts
 * the default back.
 */
export type RevealField = FieldBase & { kind: 'reveal' } & ContinuousCommit<
    readonly [number, number]
  >;

/** The eight ways a compass offers, clockwise from up and to the left. */
export type CompassDirection =
  'up-left' | 'up' | 'up-right' | 'right' | 'down-right' | 'down' | 'down-left' | 'left';

/**
 * One of eight ways, round a centre — which way a depth spread's deeper
 * layers step. Each option is a button named by its label; the one chosen is
 * pressed; one press is one commit. On an 'unsupported' field every button is
 * refused, keeping its place and the focus, with `reason` as its hint.
 */
export type DirectionField = FieldBase & {
  kind: 'direction';
  /** The group's accessible name ("Spread direction"), when the label says less out of its section. */
  groupLabel?: string;
  options: readonly { id: CompassDirection; label: string }[];
} & DiscreteCommit<CompassDirection | null>;

export type PropertyField =
  | ToggleField
  | SelectField
  | SegmentedField
  | NumberField
  | TextField
  | SliderField
  | ColorField
  | StepperField
  | ActionField
  | RevealField
  | DirectionField;

export type PropertyFieldKind = PropertyField['kind'];

/**
 * A sentence a section needs read, after its rows (`components/ui/Notice`):
 * what is wrong with what the rows show, and the fix it offers — a folded
 * figure's layer constraints that need attention, with Review…, as the
 * Diagram's Picture section has a step's. It says nothing a row's note
 * already does.
 */
export interface PropertyNotice {
  tone: 'info' | 'warning';
  /** Translated. */
  text: string;
  /** Buttons under the sentence; `id` is stable among them. */
  actions?: readonly (ControlVerb & { id: string })[];
}

export interface PropertySection {
  id: string;
  title?: string;
  /** e.g. "Shared with the Simulate workspace". */
  description?: string;
  collapsible?: boolean;
  defaultOpen?: boolean;
  /**
   * Rows a little apart rather than ruled edge to edge, as the Diagram Step
   * pane's Pose section has them.
   */
  spaced?: boolean;
  fields: readonly PropertyField[];
  /** After the rows, while there is something to say. */
  notice?: PropertyNotice;
}

/**
 * A verb on the object itself, in the sheet's header — Export…, Duplicate,
 * Delete — taken from the object's own catalog, as its toolbar and menu take
 * them (a catalog's command can be handed over as it is).
 */
export interface PropertySheetAction extends ControlVerb {
  /** Stable per kind ('export', 'duplicate', …). Doubles as the analytics `action` enum. */
  id: string;
  /** An icon name, resolved by the renderer. */
  icon: string;
}

export interface PropertySheet {
  /** The registry key; the analytics `object_kind` enum. */
  kind: string;
  targetId: string;
  title: string;
  /** Read-only context (an image's natural size, a figure's stale note) — the one place the sheet shows something it does not edit. */
  subtitle?: string;
  /** The subtitle drawn as a warning: a state that needs a look (a figure's layer constraints since an edit). */
  subtitleTone?: 'warning';
  /** An icon name, resolved by the renderer. */
  icon?: string;
  /** The object's verbs, at the header's end. */
  actions?: readonly PropertySheetAction[];
  sections: readonly PropertySection[];
}

/** Fields the renderer shows: everything but `not-applicable`. */
export function visiblePropertyFields(section: PropertySection): PropertyField[] {
  return section.fields.filter((field) => field.support !== 'not-applicable');
}

/** A sheet with no visible field anywhere has nothing to say; the renderer shows nothing. */
export function propertySheetIsEmpty(sheet: PropertySheet): boolean {
  return sheet.sections.every((section) => visiblePropertyFields(section).length === 0);
}
