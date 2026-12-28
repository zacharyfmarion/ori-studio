import { FoldOrderStacks } from './orders/FoldOrderStacks';
import type { FoldOrderInspection } from '../../fold/orders/useFoldOrderInspection';
import { FoldOrderChooser } from './orders/FoldOrderChooser';
import type { FoldOrderResolution } from '../../fold/orders/useFoldOrderResolution';
import type { FoldCollapseConstraints } from '../../fold/creaseCollapse/useFoldCreaseCollapseConstraints';
import { useTranslation } from 'react-i18next';
import { ArrowLeftRight, Axis3d, Pin, RotateCcw, RotateCw } from 'lucide-react';
import type { TurnDirection, TurnRotationPreset } from '../../lib/steps/turn';
import {
  FOLD_TOOL_SHORTCUTS,
  type FoldKeyLabel,
  type FoldKind,
  type FoldShortcutId,
  type FoldToolId,
} from '../../fold/tools/foldToolCatalog';
import type {
  FoldWindowButton,
  FoldWindowLayerOrder,
  FoldWindowLead,
  FoldWindowProgress,
  FoldToolWindowModel,
} from '../../fold/tools/foldToolWindow';
import type { FoldExtentMode } from '../../fold/tools/precrease/precreaseExtent';
import type { FoldKindChoice } from '../../fold/tools/reverse/reverseToolWindow';
import { STORAGE_KEYS } from '../../lib/storage';
import { useIsPhoneLayout } from '../../platform/phoneLayout';
import { Button } from '../ui/Button';
import { FloatingPanelDock } from '../ui/FloatingPanel';
import { IconButton } from '../ui/IconButton';
import { LayerOrderIcon } from '../ui/LayerOrderIcon';
import { FieldRow } from '../ui/fieldRows/FieldRow';
import { NumberRow } from '../ui/fieldRows/NumberRow';
import { SegmentedRow } from '../ui/fieldRows/SegmentedRow';
import { SelectRow } from '../ui/fieldRows/SelectRow';
import { SliderRow } from '../ui/fieldRows/SliderRow';
import { TextRow } from '../ui/fieldRows/TextRow';
import { ToggleRow } from '../ui/fieldRows/ToggleRow';
import { SegmentedControl } from '../ui/SegmentedControl';
import { Spinner } from '../ui/Spinner';
import { ToolHintInstructions } from '../ui/tools/ToolHintInstructions';
import { ToolHintWindow } from '../ui/tools/ToolHintWindow';
import { FoldCrossSectionPicker } from './FoldCrossSectionPicker';
import { FoldCreaseCollapseControls } from './creaseCollapse/FoldCreaseCollapseControls';
import { FoldFlapChips } from './FoldFlapChips';
import { FoldKindMark } from './FoldKindMark';
import { FoldRefusalNotice } from './FoldRefusalNotice';
import { TurnFields } from '../paper/TurnFields';
import {
  FoldChoiceStepperRow,
  FoldReverseChoices,
  FoldReverseKindControl,
} from './reverse/FoldReverseControls';
import { FoldSinkChoices, FoldSinkLine } from './sink/FoldSinkControls';
import { hasVertexChoices } from '../../fold/tools/vertex/vertexToolWindow';
import { FoldVertexChoices, FoldVertexDirection } from './vertex/FoldVertexControls';
import styles from './FoldToolWindow.module.css';

/** The Locate line list's menu: as tall as the window allows, not the shared cap (`SelectContent.fit`). */
const LINE_MODE_CONTENT = { fit: 'available' } as const;

/** A few named ways, across the window: each by its short name, its whole name in its tooltip. */
function ChoiceControl<K extends string>({ choice }: { choice: FoldKindChoice<K> }) {
  return (
    <SegmentedControl<K>
      size="sm"
      fill
      aria-label={choice.label}
      value={choice.value}
      disabled={choice.disabled}
      options={choice.options.map((option) => ({
        value: option.value,
        label: option.short,
        tooltip: option.label,
        disabled: option.disabled,
      }))}
      onChange={choice.set}
    />
  );
}

/**
 * A choice of a few named ways, under a heading of its own so their names
 * fit across the window: a precrease's extent (`data-fold-extent`), a petal
 * fold's hinge or a swivel's target (`data-fold-line-by`).
 */
function ChoiceSegments<K extends string>({
  choice,
  section,
}: {
  choice: FoldKindChoice<K>;
  section: 'extent' | 'lineBy' | 'swivelInput' | 'squashHinge';
}) {
  return (
    <div
      className={styles.section}
      data-fold-extent={section === 'extent' ? '' : undefined}
      data-fold-line-by={section === 'lineBy' ? '' : undefined}
      data-fold-swivel-input={section === 'swivelInput' ? '' : undefined}
      data-fold-squash-hinge={section === 'squashHinge' ? '' : undefined}
    >
      <span className={styles.heading}>{choice.label}</span>
      <ChoiceControl choice={choice} />
      {choice.note && <p className={styles.note}>{choice.note}</p>}
    </div>
  );
}

/** A toggle of the tool's own at the start of the footer's row, by its icon and name alone (`FoldWindowLead`). */
function LeadToggle({ lead }: { lead: FoldWindowLead }) {
  return (
    <IconButton
      size="sm"
      variant="toolbar"
      aria-label={lead.label}
      title={lead.label}
      aria-pressed={lead.pressed}
      isActive={lead.pressed}
      disabled={lead.disabled}
      onClick={() => lead.set(!lead.pressed)}
      data-fold-window-lead={lead.icon}
    >
      <Pin size={14} aria-hidden="true" />
    </IconButton>
  );
}

/** Opens the Layer order dialog, by the layer order's mark and its name alone (`FoldWindowLayerOrder`). */
function LayerOrderButton({ button }: { button: FoldWindowLayerOrder }) {
  return (
    <IconButton
      size="sm"
      variant="toolbar"
      aria-label={button.label}
      title={button.label}
      disabled={button.disabled}
      onClick={button.open}
      onPointerEnter={button.prefetch}
      onFocus={button.prefetch}
      data-fold-window-layer-order=""
    >
      <LayerOrderIcon size={14} />
    </IconButton>
  );
}

/**
 * Cancel or the commit, its key in its title. A busy one — the commit while
 * an insert folds the later steps again — turns a spinner before its label
 * and takes no click; its label is cut short rather than widening its column,
 * and said whole in its title. Where it counts its work, its face fills as
 * far as the work has come, and the count in words is its title and name.
 */
function FooterButton({
  button,
  variant,
  title,
}: {
  button: FoldWindowButton;
  variant: 'primary' | 'secondary';
  title: string;
}) {
  const busy = button.busy === true;
  const progress = busy ? button.progress : undefined;
  return (
    <Button
      size="sm"
      variant={variant}
      className={busy ? styles.busy : undefined}
      title={busy ? (progress?.said ?? button.label) : title}
      aria-label={progress?.said}
      disabled={button.disabled || busy}
      aria-busy={busy || undefined}
      onClick={button.run}
    >
      {busy ? (
        <>
          {progress ? <BusyFill progress={progress} /> : null}
          <Spinner size={13} />
          <span className={styles.busyLabel}>{button.label}</span>
        </>
      ) : (
        button.label
      )}
    </Button>
  );
}

/** How far a busy button's work has come: its face, filled from the start that far. */
function BusyFill({ progress }: { progress: FoldWindowProgress }) {
  const share = progress.total > 0 ? Math.min(1, Math.max(0, progress.done / progress.total)) : 0;
  return (
    <span
      className={styles.busyFill}
      data-busy-fill=""
      style={{ width: `${share * 100}%` }}
      aria-hidden="true"
    />
  );
}

/**
 * The Fold canvas's tool window: the app's window chrome (`ToolHintWindow`)
 * with what the tool in hand has to say inside it — how to locate the line and
 * the line mode while it is being located; then the fold's kind, the moving
 * side, the layers at the line, a refusal with its fixes, and Cancel / commit.
 *
 * One renderer for every Fold tool. What a tool shows is its model, built in
 * `fold/tools/foldToolWindow.ts`; nothing here knows which tool it draws.
 * Enter and Escape reach the commit and the cancel through the workspace's
 * keys, not these buttons; the buttons name those keys in their titles.
 *
 * Mounted outside any element with a context-menu handler: the window is
 * portaled, and portal events still bubble through React (`ToolHintWindow`).
 *
 * On a phone it starts collapsed to its title bar, so the paper stays in view
 * while points are picked, and opens by itself while a fold waits to be
 * decided and committed; a tap on the bar opens or closes it.
 */
export function FoldToolWindow({
  container,
  model,
  keyLabel,
  onFrame,
  resolution,
  acceptOrder,
  orderReady = false,
  constrain = null,
  inspection,
  tool,
}: {
  /**
   * The tool in hand: with the step the window is at (`model.phase`), what it
   * shows from its top when either changes, its first instruction in view.
   */
  tool?: string;
  /** The viewport cell the window anchors to. */
  resolution?: FoldOrderResolution | null;
  acceptOrder?: () => void;
  orderReady?: boolean;
  /** Edit layer order… for a Collapse's orders reviewed (`useFoldCreaseCollapseConstraints`); null for every other review. */
  constrain?: FoldCollapseConstraints | null;
  inspection?: FoldOrderInspection;
  container: HTMLElement | null;
  model: FoldToolWindowModel | null;
  /** The label of a Fold key; without it the buttons name none. */
  keyLabel?: FoldKeyLabel;
  /** The window's frame, as it mounts and goes: what a phone's pane fits its paper above (`useFoldWindowInset`). */
  onFrame?: (frame: HTMLElement | null) => void;
}) {
  const { t } = useTranslation();
  const phone = useIsPhoneLayout();
  if (!model) return null;
  if (resolution?.active)
    return (
      <ToolHintWindow
        container={container}
        collapseKey={STORAGE_KEYS.foldToolHintCollapsed}
        title={t('tools:fold.order.choose', 'Choose layer order')}
        meta=""
        ariaLabel={t('tools:fold.order.choose', 'Choose layer order')}
        collapsible={false}
        height={phone ? 'capped' : 'default'}
        onFrame={onFrame}
        {...(tool !== undefined ? { startKey: `${tool}:order` } : {})}
      >
        <FoldOrderChooser
          index={resolution.index}
          count={resolution.count}
          exact={resolution.exact}
          error={resolution.failed}
          movingVaries={resolution.movingVaries}
          ready={orderReady && !resolution.waiting && !resolution.failed}
          waiting={resolution.waiting}
          searching={resolution.searching}
          searched={resolution.searched}
          onStep={resolution.step}
          onBack={resolution.back}
          onAccept={acceptOrder ?? (() => {})}
          onSearch={!resolution.exact && resolution.canSearch ? resolution.search : undefined}
          onStop={resolution.searching ? resolution.stop : undefined}
          constrain={constrain}
        />
        {inspection && <FoldOrderStacks inspection={inspection} />}
      </ToolHintWindow>
    );
  // A button no key runs (Insert anyway takes a click) names none.
  const titled = (label: string, shortcut: FoldShortcutId | undefined) => {
    const key = shortcut ? keyLabel?.(shortcut) : undefined;
    return key ? `${label} (${key})` : label;
  };
  // The tool's own key beside its name, so a key that took another tool is seen at once. Not on a phone: no keys.
  const toolShortcut =
    tool !== undefined && tool in FOLD_TOOL_SHORTCUTS
      ? FOLD_TOOL_SHORTCUTS[tool as FoldToolId]
      : undefined;
  const toolKey = !phone && toolShortcut ? keyLabel?.(toolShortcut) : undefined;
  const windowTitle = toolKey ? `${model.title} · ${toolKey}` : model.title;
  const {
    instructions,
    lineMode,
    freeLineSnap,
    secondLine,
    kind,
    extent,
    foldAngle,
    movingSide,
    layers,
    refusal,
    divide,
    compound,
    tuck,
    vertex,
    sink,
    rotate,
    rotate3d,
    steps,
    repeat,
    creaseCollapse,
    footer,
  } = model;

  return (
    <ToolHintWindow
      container={container}
      collapseKey={STORAGE_KEYS.foldToolHintCollapsed}
      title={windowTitle}
      meta={model.meta}
      ariaLabel={t('tools:fold.window.label', 'Fold tool options')}
      // A phone's pane is the paper the tool picks points on: the open window
      // would cover it, so it starts as its title bar, and opens by itself
      // once there is a fold to decide and commit.
      startsCollapsed={phone}
      needsAttention={phone && model.phase === 'preview'}
      // Open, it keeps to a third of a phone's height, so the fold it
      // previews stays in view above it.
      height={phone ? 'capped' : 'default'}
      onFrame={onFrame}
      {...(tool !== undefined ? { startKey: `${tool}:${model.phase}` } : {})}
    >
      <div className={styles.section}>
        <ToolHintInstructions
          heading={instructions.heading}
          intro={instructions.intro}
          items={instructions.items}
          ordered
          current={instructions.current}
        />
        {instructions.notes.map((note) => (
          <p key={note} className={styles.note}>
            {note}
          </p>
        ))}
      </div>
      {/* The sequence tools: the step Unfold to step returns to, or the steps Repeat starts and ends with, then Repeat's axis. */}
      {(steps || repeat) && (
        <div className={styles.section} data-fold-sequence="">
          {steps && (
            <SelectRow
              label={steps.label}
              value={steps.value}
              options={steps.options}
              disabled={steps.disabled}
              divider={false}
              onChange={steps.set}
            />
          )}
          {repeat?.end && (
            <SelectRow
              label={repeat.end.label}
              value={repeat.end.value}
              options={repeat.end.options}
              disabled={repeat.end.disabled}
              divider={false}
              onChange={repeat.end.set}
            />
          )}
          {repeat && (
            <SelectRow
              label={repeat.axis.label}
              value={repeat.axis.value}
              placeholder={repeat.axis.placeholder}
              options={repeat.axis.options}
              disabled={repeat.axis.disabled}
              divider={false}
              onChange={repeat.axis.set}
            />
          )}
        </div>
      )}
      {/* A petal fold's hinge, or a swivel's target: how it is named, which its steps above follow. */}
      {vertex?.input && <ChoiceSegments choice={vertex.input} section="swivelInput" />}
      {vertex?.hinge && <ChoiceSegments choice={vertex.hinge} section="squashHinge" />}
      {vertex?.lineBy && <ChoiceSegments choice={vertex.lineBy} section="lineBy" />}
      {/* No dividers: the window divides its own sections. */}
      {divide && (
        <div className={styles.section} data-fold-divide="">
          <SegmentedRow
            label={divide.mode.label}
            value={divide.mode.value}
            options={divide.mode.options}
            disabled={divide.disabled}
            onChange={(mode) => divide.mode.set(mode === 'ratio' ? 'ratio' : 'count')}
          />
          {divide.parts && (
            <NumberRow
              label={divide.parts.label}
              value={divide.parts.value}
              min={divide.parts.min}
              max={divide.parts.max}
              step={1}
              disabled={divide.disabled}
              onCommit={divide.parts.set}
            />
          )}
          {divide.ratio && (
            <>
              <TextRow
                label={divide.ratio.left.label}
                value={divide.ratio.left.value}
                disabled={divide.disabled}
                onCommit={divide.ratio.left.set}
              />
              <TextRow
                label={divide.ratio.right.label}
                value={divide.ratio.right.value}
                disabled={divide.disabled}
                onCommit={divide.ratio.right.set}
              />
              <p className={styles.note}>{divide.ratio.readout}</p>
            </>
          )}
          <Button
            size="sm"
            variant="secondary"
            disabled={divide.clear.disabled}
            onClick={divide.clear.run}
          >
            {divide.clear.label}
          </Button>
        </div>
      )}
      {lineMode && (
        <div className={styles.section}>
          <SelectRow
            label={lineMode.label}
            value={lineMode.value}
            options={lineMode.options}
            disabled={lineMode.disabled}
            divider={false}
            onChange={lineMode.set}
            // Every construction in view: nine options outgrow the shared 220px cap, which hid the last one and a half behind a scroll.
            contentProps={LINE_MODE_CONTENT}
          />
          {/* A crimp's second line, located after the first: a select as the first's is, the names too long for a segment. */}
          {secondLine && (
            <SelectRow
              label={secondLine.label}
              value={secondLine.value}
              options={secondLine.options}
              disabled={secondLine.disabled}
              divider={false}
              onChange={secondLine.set}
            />
          )}
        </div>
      )}
      {freeLineSnap && (
        <div className={styles.section}>
          <ToggleRow
            label={freeLineSnap.label}
            help={freeLineSnap.help}
            checked={freeLineSnap.checked}
            disabled={freeLineSnap.disabled}
            divider={false}
            onChange={freeLineSnap.set}
          />
        </div>
      )}
      {/* How Repeat is saved, and how many operations it repeats. */}
      {repeat && (repeat.individual || repeat.summary) && (
        <div className={styles.section} data-fold-repeat-saving="">
          {repeat.individual && (
            <ToggleRow
              label={repeat.individual.label}
              checked={repeat.individual.checked}
              disabled={repeat.individual.disabled}
              note={repeat.individual.note}
              divider={false}
              onChange={repeat.individual.set}
            />
          )}
          {repeat.summary && <p className={styles.note}>{repeat.summary}</p>}
        </div>
      )}
      {/* A source operation's matching layer orders: the chooser every fold's orders are chosen with. */}
      {repeat?.order && (
        <div className={styles.section} data-fold-repeat-order="">
          <FoldOrderChooser
            index={repeat.order.index}
            count={repeat.order.count}
            exact
            ready={repeat.order.ready}
            waiting={repeat.order.waiting}
            error={repeat.order.failed}
            onStep={repeat.order.step}
            onBack={repeat.order.back}
            onAccept={repeat.order.accept}
          />
        </div>
      )}
      {/* Collapse's mode, letter in hand and toggle, and what is set: its status line keeps its room. */}
      {creaseCollapse && (
        <div className={styles.section}>
          <FoldCreaseCollapseControls controls={creaseCollapse} />
        </div>
      )}
      {kind && (
        <div className={styles.section}>
          <FieldRow label={kind.label} kind="segmented" divider={false} disabled={kind.disabled}>
            <SegmentedControl<FoldKind>
              size="sm"
              iconsOnly
              aria-label={kind.label}
              value={kind.value}
              disabled={kind.disabled}
              options={kind.options.map((option) => ({
                value: option.value,
                label: option.label,
                icon: <FoldKindMark kind={option.value} />,
                // A letter names nothing to someone who has not met it; a kind that cannot fold here says why.
                tooltip: option.reason ? `${option.label} - ${option.reason}` : option.label,
                disabled: option.disabled,
              }))}
              onChange={kind.set}
            />
          </FieldRow>
        </div>
      )}
      {/* A precrease's extent: the whole line, a segment or a pinch, under a heading of its own so the three names fit. */}
      {extent && <ChoiceSegments<FoldExtentMode> choice={extent} section="extent" />}
      {/* A valley's or mountain's fold angle, in the slot Extent fills for Precrease: switching them moves nothing above. */}
      {foldAngle && (
        <div className={styles.section} data-fold-angle="">
          <SliderRow
            label={foldAngle.label}
            value={foldAngle.value}
            min={foldAngle.min}
            max={foldAngle.max}
            step={foldAngle.step}
            bigStep={foldAngle.bigStep}
            range={foldAngle.range}
            blocked={foldAngle.blocked}
            detents={foldAngle.detents}
            format={foldAngle.format}
            exact={foldAngle.exact}
            disabled={foldAngle.disabled}
            divider={false}
            onCommit={foldAngle.set}
            onDrag={foldAngle.drag}
            onEnter={foldAngle.commit}
          />
        </div>
      )}
      {/* Rotate's amount — a part of a turn, or an exact angle — then which way the model turns. */}
      {rotate && (
        <div className={styles.section} data-fold-rotate="">
          <span className={styles.heading}>{rotate.amount.label}</span>
          <SegmentedControl<TurnRotationPreset>
            size="sm"
            fill
            aria-label={rotate.amount.label}
            value={rotate.amount.value}
            disabled={rotate.disabled}
            options={rotate.amount.options.map((option) => ({
              value: option.value,
              label: option.label,
              tooltip: option.tooltip,
            }))}
            onChange={rotate.amount.set}
          />
          <NumberRow
            label={rotate.degrees.label}
            value={rotate.degrees.value}
            step={rotate.degrees.step}
            bigStep={rotate.degrees.bigStep}
            suffix={rotate.degrees.suffix}
            disabled={rotate.disabled}
            // A number that names no turn leaves the field as it was.
            normalize={(typed) => (rotate.degrees.accepts(typed) ? typed : rotate.degrees.value)}
            onCommit={rotate.degrees.set}
          />
        </div>
      )}
      {rotate && (
        <div className={styles.section} data-fold-rotate-direction="">
          <span className={styles.heading}>{rotate.direction.label}</span>
          <SegmentedControl<TurnDirection>
            size="sm"
            fill
            aria-label={rotate.direction.label}
            value={rotate.direction.value}
            disabled={rotate.disabled}
            options={rotate.direction.options.map((option) => ({
              value: option.value,
              label: option.label,
              icon:
                option.value === 'cw' ? (
                  <RotateCw size={13} aria-hidden="true" />
                ) : (
                  <RotateCcw size={13} aria-hidden="true" />
                ),
            }))}
            onChange={rotate.direction.set}
          />
        </div>
      )}
      {/* Rotate on a 3D state: a field per ring, in the ring's colour. */}
      {rotate3d && (
        <div className={styles.section} data-fold-rotate-3d-section="">
          <TurnFields controls={rotate3d} />
        </div>
      )}
      {/* A reverse fold's or a crimp's kind, only while both fit: the title names the one folded. */}
      {model.reversePreference && (
        <div className={styles.section}>
          <SelectRow
            label={model.reversePreference.label}
            value={model.reversePreference.value}
            options={model.reversePreference.options.map((option) => ({
              id: option.value,
              label: option.short,
            }))}
            disabled={model.reversePreference.disabled}
            divider={false}
            onChange={(value) => {
              if (value === 'auto' || value === 'inside' || value === 'outside')
                model.reversePreference?.set(value);
            }}
          />
          {model.reversePreference.note && (
            <p className={styles.note}>{model.reversePreference.note}</p>
          )}
        </div>
      )}
      {compound?.kind && (
        <div className={styles.section} data-fold-reverse-kind="">
          <FoldReverseKindControl kind={compound.kind} />
        </div>
      )}
      {vertex && (vertex.kind || vertex.direction || vertex.note) && (
        <div className={styles.section} data-fold-vertex="">
          <FoldVertexDirection controls={vertex} />
        </div>
      )}
      {vertex && hasVertexChoices(vertex) && (
        <div className={styles.section} data-fold-choices="">
          <FoldVertexChoices controls={vertex} />
        </div>
      )}
      {sink && (sink.kind || sink.depth) && (
        <div className={styles.section} data-fold-sink-kind="">
          <FoldSinkLine controls={resolution ? { ...sink, order: null } : sink} />
        </div>
      )}
      {movingSide && (
        <div className={styles.section}>
          <FieldRow
            label={movingSide.label}
            kind="static"
            divider={false}
            disabled={movingSide.disabled}
          >
            <Button
              size="sm"
              variant="secondary"
              title={titled(movingSide.swapLabel, movingSide.shortcut)}
              disabled={movingSide.disabled}
              onClick={movingSide.swap}
            >
              <ArrowLeftRight size={13} aria-hidden="true" />
              {movingSide.swapLabel}
            </Button>
          </FieldRow>
        </div>
      )}
      {layers && (
        <div className={styles.section} data-fold-layers="">
          <div className={styles.layersHeader}>
            <span className={styles.heading}>{layers.title}</span>
            {layers.summary && <span className={styles.summary}>{layers.summary}</span>}
          </div>
          {layers.picker ? (
            <FoldCrossSectionPicker
              model={layers.picker}
              disabled={layers.disabled}
              onToggle={layers.toggle}
              {...(layers.toggleLayer ? { onToggleLayer: layers.toggleLayer } : {})}
              onHover={layers.hover}
              {...(layers.hoverLayer ? { onHoverLayer: layers.hoverLayer } : {})}
            />
          ) : (
            <p className={styles.note} role="status">
              {layers.finding}
            </p>
          )}
          {/* Why layers picked as one crease together, while a pick joins several. */}
          {layers.joined && (
            <p className={styles.note} data-fold-layers-joined="">
              {layers.joined}
            </p>
          )}
          {/* A precrease on a 3D state: why its picks crease whole flaps. */}
          {layers.flatOnly && (
            <p className={styles.note} data-fold-layers-flat-only="">
              {layers.flatOnly}
            </p>
          )}
          {layers.picker && <p className={styles.note}>{layers.help}</p>}
          <FoldFlapChips
            chips={layers.chips}
            disabled={layers.disabled}
            onToggle={layers.toggle}
            onHover={layers.hover}
          />
        </div>
      )}
      {compound && (compound.opening || (!resolution && compound.order)) && (
        <div className={styles.section} data-fold-choices="">
          <FoldReverseChoices controls={resolution ? { ...compound, order: null } : compound} />
        </div>
      )}
      {/* A tuck's layers to tuck against, which the folded paper lights, and its order. */}
      {tuck && (tuck.note || tuck.target || (!resolution && tuck.order)) && (
        <div className={styles.section} data-fold-tuck="">
          {tuck.note && <p className={styles.note}>{tuck.note}</p>}
          {tuck.target && <FoldChoiceStepperRow stepper={tuck.target} />}
          {tuck.additional?.map((item) => (
            <ToggleRow
              key={item.label}
              label={item.label}
              checked={item.checked}
              disabled={item.disabled}
              onChange={item.toggle}
            />
          ))}
          {!resolution && tuck.order && <FoldChoiceStepperRow stepper={tuck.order} />}
        </div>
      )}
      {sink && (sink.pocket || (!resolution && sink.order)) && (
        <div className={styles.section} data-fold-choices="">
          <FoldSinkChoices controls={resolution ? { ...sink, order: null } : sink} />
        </div>
      )}
      {/* Docked to the window's bottom edge, the body scrolling under it: the
          refusal is read whole, and the fold is a press away, however much
          the window holds above them. */}
      {(refusal || footer) && (
        <FloatingPanelDock data-fold-window-dock="">
          {/* The last seed's refusal keeps its place, dimmed, until this one's answer is in. */}
          {refusal && (
            <div className={styles.section} data-held={model.held ? '' : undefined}>
              <FoldRefusalNotice notice={refusal} />
            </div>
          )}
          {footer && (
            <div className={styles.section} data-footer="">
              <div
                className={styles.footer}
                data-single={footer.cancel ? undefined : ''}
                data-lead={footer.lead ? '' : undefined}
              >
                {/* A verb of the tool's own that is no step, a row of its own above the pair. */}
                {footer.aside && (
                  <Button
                    size="sm"
                    variant="secondary"
                    className={styles.aside}
                    title={titled(footer.aside.title, footer.aside.shortcut)}
                    disabled={footer.aside.disabled}
                    onClick={footer.aside.run}
                    data-fold-window-aside={footer.aside.icon}
                  >
                    <Axis3d size={13} aria-hidden="true" />
                    {footer.aside.label}
                  </Button>
                )}
                {/* The tool's own, by their icons, before the pair: always in the row, so the pair never moves. */}
                {footer.lead && (
                  <div className={styles.lead}>
                    <LeadToggle lead={footer.lead} />
                    {footer.layerOrder && <LayerOrderButton button={footer.layerOrder} />}
                  </div>
                )}
                {footer.cancel && (
                  <FooterButton
                    button={footer.cancel}
                    variant="secondary"
                    title={titled(footer.cancel.label, footer.cancel.shortcut)}
                  />
                )}
                <FooterButton
                  button={footer.commit}
                  variant="primary"
                  title={titled(footer.commit.label, footer.commit.shortcut)}
                />
              </div>
            </div>
          )}
        </FloatingPanelDock>
      )}
    </ToolHintWindow>
  );
}
