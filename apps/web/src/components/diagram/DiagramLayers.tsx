import { memo, useMemo } from 'react';
import { Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ListPress } from '../../lib/listSelection';
import type { AnnotationAction } from '../../diagram/annotate/annotationActions';
import { annotationLabel, lineTypeLabel } from '../../diagram/annotate/annotateTools';
import {
  DIAGRAM_LINE_TYPES,
  lineTypeOf,
  type DiagramLineType,
} from '../../diagram/annotate/lineTypes';
import {
  canHook,
  carriesColor,
  carriesConstantHead,
  carriesText,
  carriesTextStyle,
  CLOSE_UP_SCALE,
  CLOSE_UP_SCALE_STEP,
  closeUpScale,
  closeUpScaleWithin,
  DEFAULT_PLEAT_KINKS,
  foldArrowShapeOf,
  hookLookOf,
  isSolidArrow,
  LABEL_MAX_LENGTH,
  PLEAT_KINKS,
  pleatKinks,
  pushShapeOf,
  REPEAT_COUNT,
  hasTicks,
  repeatCount,
} from '../../diagram/annotate/annotationModel';
import { foldArrowShapeLabel, pushShapeLabel } from '../../diagram/annotate/annotateTools';
import { FOLD_ARROW_SHAPES, isFoldArrowShape } from '../../diagram/annotate/foldArrowShape';
import { isPushShape, PUSH_SHAPES, pushLookFor } from '../../diagram/annotate/pushShape';
import { layerNames } from '../../diagram/annotate/layerNames';
import {
  chosenValue,
  sharedNumber,
  sharedValue,
  switchedValue,
} from '../../diagram/annotate/sharedValue';
import { useFieldFocusRequest } from '../../diagram/annotate/useFieldFocusRequest';
import { useStepAnnotations } from '../../diagram/annotate/useStepAnnotations';
import {
  stepNumber,
  type DiagramStep,
  type KnownDiagramAnnotation,
} from '../../diagram/document/diagramDocument';
import { marksTouchingWindow, viewOfStep } from '../../diagram/zoom/stepView';
import { useAreaSubtitle } from '../../diagram/zoom/useZoomControls';
import { areaStatus } from '../../diagram/zoom/areaStatus';
import { frameSubtitle } from '../../diagram/zoom/zoomActions';
import { ZOOM_FRAME_ID, zoomShapeOf } from '../../diagram/zoom/zoomModel';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { shortcutLabelForAction } from '../../keyboard/shortcuts';
import { useShortcutResolution } from '../../store/shortcutStore';
import { ActionList } from '../ui/ActionList';
import { FieldRow, NumberRow, SegmentedRow, TextAreaRow, ToggleRow } from '../ui/fieldRows';
import { Notice } from '../ui/Notice';
import { SegmentedControl } from '../ui/SegmentedControl';
import {
  DiagramAnnotationGlyph,
  EnlargeGlyph,
  PushShapeGlyph,
  SolidArrowGlyph,
} from './DiagramAnnotateToolGlyph';
import { DiagramAnnotationIconVerb, DiagramAnnotationToolbar } from './DiagramAnnotationToolbar';
import { DiagramDepthControls } from './DiagramDepthControls';
import { DiagramCardMarksNotice } from './DiagramCardMarksNotice';
import { DiagramDivisionsControls } from './DiagramDivisionsControls';
import { DiagramInspectorHeader } from './DiagramInspectorHeader';
import { DiagramLayerList, DiagramLayerRow, DiagramLayersHeader } from './DiagramLayerList';
import { DiagramLayersSplit } from './DiagramLayersSplit';
import { DiagramLineTypeMark } from './DiagramLineTypeMark';
import { DiagramMarkColorRow } from './DiagramMarkColorRow';
import { DiagramPathNodeControls } from './DiagramPathNodeControls';
import { DiagramTextStyleRows } from './DiagramTextStyleRows';
import { DiagramAngleMarkControls } from './DiagramAngleMarkControls';
import { DiagramTicksRow } from './DiagramTicksRow';
import { DiagramWhiteArrowControls } from './DiagramWhiteArrowControls';
import { DiagramStarControls } from './DiagramStarControls';
import { DiagramRotationControls } from './DiagramRotationControls';
import { DiagramRotationRow } from './DiagramRotationRow';
import { boxedMarkOf } from '../../diagram/annotate/transformGrips';
import { DiagramZoomControls } from './DiagramZoomControls';
import { DiagramXRayControls } from './DiagramXRayControls';
import styles from './DiagramLayers.module.css';

/**
 * The Layers pane's body (Zach, 2026-10-05; redesign, 2026-10-18): what is
 * drawn on the step open in Annotate and the selected ones' inspector, in two
 * regions (`DiagramLayersSplit`).
 *
 * Over the list, the step and how many marks it holds; on a References step
 * whose card's marks are still part of its picture, which the list cannot
 * show, Annotate's notice that says so, with Make Editable (17e); and a notice
 * when some were made by a newer Ori Studio, which the list leaves out. The
 * list, one line a mark in the order they were drawn, a kind drawn twice
 * numbered (`layerNames`); a press selects one as a press on the canvas does,
 * and with Cmd or Shift adds to those selected
 * (`implementation-plans/diagram-annotate-multi-select.md`, D1).
 * An enlarged step's frame is its first row (Revision 2); a mark lying wholly
 * outside its window, which it keeps but sizes nothing by — and far off it, no
 * longer draws — is greyed; an enlarge area's row says which steps were
 * enlarged from it.
 *
 * Under the separator, the selection's inspector: the frame's controls
 * (`DiagramZoomControls`), or the marks' (`SelectedMarks`). The Snap switch
 * and the notice that the picture changed stay in the Step pane, with the
 * step (`DiagramStepAnnotations`).
 */
export function DiagramLayers({ step }: { step: DiagramStep }) {
  const { t } = useTranslation();
  const annotations = useStepAnnotations(step);
  const { known, selected, selectedIds, editable } = annotations;
  const chosen = useMemo(() => new Set(selectedIds), [selectedIds]);
  const number = useWorkspaceStore((state) =>
    state.diagram ? stepNumber(state.diagram, step.id) : null
  );
  const view = useMemo(() => viewOfStep(step), [step]);
  const frame = view.zoom;
  // The marks an enlarged step keeps but is not sized by: wholly outside its window (Zach, 2026-10-07).
  const outside = useMemo(() => {
    if (!view.window) return null;
    const touching = new Set(
      marksTouchingWindow(view.window, step.annotations).map((mark) => mark.id)
    );
    return new Set(
      step.annotations.filter((mark) => !touching.has(mark.id)).map((mark) => mark.id)
    );
  }, [view.window, step.annotations]);
  const names = useMemo(
    () =>
      layerNames(
        known,
        (index) => {
          const annotation = known[index]!;
          return carriesText(annotation.kind) && annotation.text
            ? { name: annotation.text, generic: false }
            : { name: annotationLabel(t, annotation), generic: true };
        },
        (name, count) =>
          t('panels:diagram.layers.numbered', '{{name}} {{number}}', { name, number: count })
      ),
    [known, t]
  );
  const frameSelected = frame !== null && chosen.has(ZOOM_FRAME_ID);
  const stepName = t('panels:diagram.pages.step', 'Step {{number}}', { number: number ?? '' });
  const instruction = step.text.trim();
  const place = instruction
    ? t('panels:diagram.layers.markPlace', '{{step}} · {{text}}', {
        step: stepName,
        text: instruction,
      })
    : stepName;

  const markCount = (count: number) =>
    t('panels:diagram.layers.markCount', {
      count,
      defaultValue_one: '{{count}} mark',
      defaultValue_other: '{{count}} marks',
    });
  const nameOf = (annotation: KnownDiagramAnnotation) =>
    names.get(annotation.id) ?? annotationLabel(t, annotation);

  const header = (
    <DiagramLayersHeader title={stepName} count={markCount(known.length + (frame ? 1 : 0))} />
  );
  const list = (
    <>
      {annotations.cardMarks && (
        <div className={styles.notice}>
          <DiagramCardMarksNotice
            cardMarks={annotations.cardMarks}
            disabled={!editable}
            onMakeEditable={() => annotations.makeMarksEditable('layers_notice')}
          />
        </div>
      )}
      {annotations.unknownCount > 0 && (
        <div className={styles.notice}>
          <Notice>
            {t(
              'panels:diagram.annotations.newer',
              'Some of this step’s annotations were made with a newer Ori Studio. They are kept, but not shown here.'
            )}
          </Notice>
        </div>
      )}
      <DiagramLayerList
        label={t('panels:diagram.layers.list', 'Layers')}
        empty={
          known.length === 0 && !frame
            ? t('panels:diagram.annotations.empty', 'Nothing drawn yet.')
            : null
        }
      >
        {frame && (
          <li>
            <FrameRow
              step={step}
              shape={frame.zoom.shape}
              selected={frameSelected}
              onPress={(press) => annotations.press(ZOOM_FRAME_ID, press)}
            />
          </li>
        )}
        {known.map((annotation) => (
          <li key={annotation.id}>
            <AnnotationRow
              annotation={annotation}
              name={nameOf(annotation)}
              selected={chosen.has(annotation.id)}
              withOthers={selected.length > 1 && chosen.has(annotation.id)}
              outside={outside?.has(annotation.id) ?? false}
              onPress={annotations.press}
              onRemove={editable ? annotations.remove : null}
            />
          </li>
        ))}
      </DiagramLayerList>
    </>
  );
  const inspector = frameSelected ? (
    <>
      <DiagramInspectorHeader
        title={t('panels:diagram.annotations.enlargedFrame', 'Enlarged frame')}
        detail={place}
      />
      <DiagramZoomControls step={step} target={FRAME_TARGET} />
    </>
  ) : selected.length > 0 ? (
    <SelectedMarks
      step={step}
      marks={selected}
      name={selected.length === 1 ? nameOf(selected[0]!) : markCount(selected.length)}
      place={place}
      editable={editable}
      annotations={annotations}
    />
  ) : null;
  return <DiagramLayersSplit header={header} list={list} inspector={inspector} />;
}

const FRAME_TARGET = { kind: 'frame' } as const;

/**
 * An enlarged step's frame, as the first row of its list (Revision 2, Z10):
 * "Enlarged frame", and after it where it came from. Pressed, it selects the
 * frame, as a click on its boundary on the canvas does.
 */
function FrameRow({
  step,
  shape,
  selected,
  onPress,
}: {
  step: DiagramStep;
  shape: 'circle' | 'rounded';
  selected: boolean;
  onPress: (press: ListPress) => void;
}) {
  const { t } = useTranslation();
  const diagram = useWorkspaceStore((state) => state.diagram);
  // In the Step pane's words: the area changed, or was deleted (review fix 4).
  const area = useMemo(() => (diagram ? areaStatus(diagram, step.id) : null), [diagram, step.id]);
  return (
    <DiagramLayerRow
      glyph={<EnlargeGlyph shape={shape} />}
      name={t('panels:diagram.annotations.enlargedFrame', 'Enlarged frame')}
      note={frameSubtitle(t, area)}
      pressed={selected}
      onPress={onPress}
      data={FRAME_ROW}
    />
  );
}

const FRAME_ROW = { 'data-zoom-frame-row': '' } as const;

/**
 * A mark's row: its glyph, its name, and after it — for an enlarge area —
 * which steps were enlarged from it; greyed, saying why on hover, when it
 * lies wholly outside an enlarged step's frame; and at its end its own
 * Delete, which takes that mark alone. Pressed again, it lets the mark go.
 * Selected with others it has no Delete, only its room: the inspector's
 * takes them all (`diagram-annotate-multi-select.md`, D4). Drawn again only
 * when something of its own changes: a box dragged on the canvas changes the
 * selection as it goes, in a list of up to five hundred.
 */
const AnnotationRow = memo(function AnnotationRow({
  annotation,
  name,
  selected,
  withOthers,
  outside,
  onPress,
  onRemove,
}: {
  annotation: KnownDiagramAnnotation;
  name: string;
  selected: boolean;
  /** Selected as one of several. */
  withOthers: boolean;
  outside: boolean;
  onPress: (id: string, press: ListPress) => void;
  /** Its own Delete; null where the step's marks cannot change. */
  onRemove: ((id: string) => void) | null;
}) {
  const { t } = useTranslation();
  const subtitle = useAreaSubtitle(annotation.kind === 'zoom' ? annotation : null);
  return (
    <DiagramLayerRow
      glyph={
        isSolidArrow(annotation) ? (
          <SolidArrowGlyph />
        ) : annotation.kind === 'zoom' ? (
          <EnlargeGlyph shape={zoomShapeOf(annotation)} />
        ) : (
          <DiagramAnnotationGlyph
            kind={annotation.kind}
            color={annotation.color}
            fill={annotation.fill}
            pushShape={pushShapeOf(annotation)}
          />
        )
      }
      name={name}
      note={subtitle || null}
      dimmed={outside}
      title={
        outside
          ? t('panels:diagram.annotations.outsideFrame', 'Outside the enlarged frame')
          : undefined
      }
      remove={
        !onRemove
          ? undefined
          : withOthers
            ? 'space'
            : {
                label: t('panels:diagram.layers.deleteMark', 'Delete {{name}}', { name }),
                onRemove: () => onRemove(annotation.id),
              }
      }
      pressed={selected}
      onPress={(press) => onPress(annotation.id, press)}
      data={outside ? OUTSIDE_ROW : undefined}
    />
  );
});

const OUTSIDE_ROW = { 'data-outside-frame': '' } as const;

/**
 * The selected marks' inspector: one mark's name over its step, or how many
 * they are; their verbs (`DiagramAnnotationToolbar`), Edit Path's node verbs,
 * and their place in the folds. Between, the rows of a kind's own controls —
 * those every one of them has, each showing what they share and setting it on
 * them all (`implementation-plans/diagram-annotate-multi-select.md`, D2 and
 * D3). Text, Edit Path and an anchor are one mark's.
 */
function SelectedMarks({
  step,
  marks,
  name,
  place,
  editable,
  annotations,
}: {
  step: DiagramStep;
  /** One or more, in the list's order. */
  marks: readonly KnownDiagramAnnotation[];
  /** One mark's name in the list, numbered among marks of its kind; or how many are selected. */
  name: string;
  /** Their step, and the step's instruction. */
  place: string;
  editable: boolean;
  annotations: ReturnType<typeof useStepAnnotations>;
}) {
  const { t } = useTranslation();
  const resolution = useShortcutResolution();
  const only = marks.length === 1 ? marks[0]! : null;
  const ids = marks.map(({ id }) => id);
  // One field per selection: an uncommitted draft, or a colour pick still under way, ends with it rather than carrying
  // over to the next. Each row's own, as they lie side by side: two with one key, and the first is left behind.
  const keyOf = (row: string) => `${row} ${ids.join(' ')}`;
  // A label or a callout just put down on the canvas asks for its text (D8).
  const field = useFieldFocusRequest<HTMLTextAreaElement>(only?.id ?? null, 'text');
  /** Whether every one of them is of a kind that has a row. */
  const all = (has: (kind: KnownDiagramAnnotation['kind']) => boolean) =>
    marks.every((mark) => has(mark.kind));

  const keyed = ({ label, shortcutId }: Pick<AnnotationAction, 'label' | 'shortcutId'>) => {
    const shortcut = shortcutId ? shortcutLabelForAction(shortcutId, resolution) : undefined;
    return shortcut ? `${label} (${shortcut})` : label;
  };
  const nodeActions = annotations.actions.filter((action) => action.group === 'node');
  // Delete beside the mark's name, so a mark with no other verb takes no line for them (Zach, 2026-10-18); several's
  // is a row that says how many it takes.
  const remove = annotations.actions.find((action) => action.id === 'delete');
  const typeName = t('panels:diagram.annotations.lineType', 'Type');
  const rotations = marks.flatMap((mark) =>
    mark.kind === 'rotate' && mark.rotate ? [mark.rotate] : []
  );

  return (
    <>
      <DiagramInspectorHeader
        title={name}
        detail={place}
        action={remove && only ? <DiagramAnnotationIconVerb action={remove} keyed={keyed} /> : null}
      />
      <DiagramAnnotationToolbar
        label={name}
        actions={annotations.actions.filter(
          (action) => action.group !== 'node' && action.id !== 'delete'
        )}
        keyed={keyed}
      />
      {remove && !only && (
        <div className={styles.verbs}>
          <ActionList
            aria-label={t('panels:diagram.batch.selectionActions', 'Selection actions')}
            groups={[
              [
                {
                  id: remove.id,
                  label: remove.label,
                  icon: Trash2,
                  disabled: remove.disabled,
                  hint: keyed(remove),
                  tone: 'danger',
                  run: remove.run,
                },
              ],
            ]}
          />
        </div>
      )}
      {nodeActions.length > 0 && (
        <DiagramPathNodeControls
          actions={nodeActions}
          node={annotations.node}
          count={annotations.nodeCount}
          keyed={keyed}
        />
      )}
      {only && carriesText(only.kind) && (
        <TextAreaRow
          key={keyOf('text')}
          label={t('panels:diagram.annotations.text', 'Text')}
          value={only.text ?? ''}
          rows={1}
          singleLine
          maxLength={LABEL_MAX_LENGTH}
          disabled={!editable}
          fieldRef={field}
          onEscape={annotations.finishText}
          onCommit={(text, session) => annotations.setText(only.id, text, session)}
        />
      )}
      {rotations.length === marks.length && (
        <DiagramRotationControls
          key={keyOf('turn')}
          rotations={rotations}
          amountLabel={t('panels:diagram.annotations.turn', 'Turn')}
          target="mark"
          disabled={!editable}
          onChange={(change) => annotations.setRotation(ids, change)}
        />
      )}
      {all((kind) => lineTypeOf(kind) !== null) && (
        <FieldRow label={typeName} kind="segmented" disabled={!editable}>
          <SegmentedControl<DiagramLineType>
            size="sm"
            iconsOnly
            aria-label={typeName}
            value={chosenValue(sharedValue(marks, ({ kind }) => lineTypeOf(kind)))}
            disabled={!editable}
            options={DIAGRAM_LINE_TYPES.map((type) => ({
              value: type,
              label: lineTypeLabel(t, type),
              tooltip: lineTypeLabel(t, type),
              icon: <DiagramLineTypeMark type={type} />,
            }))}
            onChange={(type) => annotations.setLineType(ids, type)}
          />
        </FieldRow>
      )}
      {all(carriesColor) && (
        <DiagramMarkColorRow
          key={keyOf('color')}
          marks={marks}
          editable={editable}
          onChange={(color, pick) => annotations.setColor(ids, color, pick)}
        />
      )}
      {all(carriesTextStyle) && (
        // A label's Bold, Halo and Size (17b), under its colour.
        <DiagramTextStyleRows
          marks={marks}
          editable={editable}
          onChange={(option) => annotations.setTextStyle(ids, option)}
        />
      )}
      {all((kind) => kind === 'angle-mark') && (
        <DiagramAngleMarkControls
          marks={marks}
          editable={editable}
          onVisible={(visible) => annotations.setAngleVisible(ids, visible)}
          onRadius={(radiusOf) => annotations.setAngleRadius(ids, radiusOf)}
        />
      )}
      {all((kind) => kind === 'divisions') ? (
        <DiagramDivisionsControls
          key={keyOf('divisions')}
          step={step}
          marks={marks}
          editable={editable}
          onParts={(partsOf) => annotations.setParts(ids, partsOf)}
          onOffset={(offsetOf) => annotations.setDivisionsOffset(ids, offsetOf)}
          onTicks={(ticks) => annotations.setTicks(ids, ticks)}
          onNumbered={(numbered) => annotations.setNumbered(ids, numbered)}
          onShortDividers={(short) => annotations.setShortDividers(ids, short)}
        />
      ) : (
        all(hasTicks) && (
          <DiagramTicksRow
            marks={marks}
            disabled={!editable || marks.every(({ hidden }) => hidden)}
            onChange={(ticks) => annotations.setTicks(ids, ticks)}
          />
        )
      )}
      {all((kind) => kind === 'pleat-arrow') && (
        <NumberRow
          label={t('panels:diagram.annotations.kinks', 'Kinks')}
          {...sharedNumber(
            marks,
            ({ kinks }) => kinks ?? DEFAULT_PLEAT_KINKS,
            (kinksOf) => annotations.setKinks(ids, kinksOf)
          )}
          min={1}
          max={PLEAT_KINKS.length}
          disabled={!editable}
          normalize={pleatKinks}
        />
      )}
      {all((kind) => kind === 'repeat-arrow') && (
        <NumberRow
          label={t('panels:diagram.annotations.repeats', 'Repeats')}
          help={t(
            'panels:diagram.annotations.repeatsHelp',
            'How many times the step is repeated: one stroke across the arrow for each.'
          )}
          {...sharedNumber(
            marks,
            ({ repeats }) => repeatCount(repeats),
            (repeatsOf) => annotations.setRepeats(ids, repeatsOf)
          )}
          min={REPEAT_COUNT.min}
          max={REPEAT_COUNT.max}
          minChars={2}
          disabled={!editable}
          normalize={repeatCount}
        />
      )}
      {all((kind) => hookLookOf(kind) !== null) && (
        // A valley, mountain or fold-and-unfold arrow's: the arc every arrow is laid as, or hooked to the side it bulged.
        <SegmentedRow
          label={t('panels:diagram.annotations.foldArrowShape', 'Shape')}
          help={t(
            'panels:diagram.annotations.foldArrowShapeHelp',
            'Hook loops a valley or fold-and-unfold arrow behind its tail, and takes a mountain arrow round the edge of the paper. Flip Arc moves the hook to the other side.'
          )}
          value={chosenValue(sharedValue(marks, foldArrowShapeOf))}
          disabled={!editable}
          options={FOLD_ARROW_SHAPES.map((shape) =>
            // A hook is drawn between two ends apart: one whose ends meet has none to draw.
            shape === 'hook' && !marks.some(canHook)
              ? {
                  id: shape,
                  label: foldArrowShapeLabel(t, shape),
                  disabled: true,
                  tooltip: t(
                    'panels:diagram.annotations.foldArrowHookTooShort',
                    'Its ends are too close together to draw a hook between them.'
                  ),
                }
              : { id: shape, label: foldArrowShapeLabel(t, shape) }
          )}
          onChange={(shape) => {
            if (isFoldArrowShape(shape)) annotations.setFoldArrowShape(ids, shape);
          }}
        />
      )}
      {all(carriesConstantHead) && (
        // On for every arrow drawn now; off on one saved before, which draws as it did.
        <ToggleRow
          label={t('panels:diagram.annotations.constantHead', 'Constant Arrowhead Size')}
          help={t(
            'panels:diagram.annotations.constantHeadHelp',
            'Keep the arrowhead full size, however short the arrow.'
          )}
          checked={switchedValue(sharedValue(marks, ({ constantHead }) => constantHead === true))}
          disabled={!editable}
          onChange={(constant) => annotations.setConstantHead(ids, constant)}
        />
      )}
      {all((kind) => kind === 'push-arrow') && (
        // The shape the tool hint's Shape laid it in; straight on one saved before the fishtail. Each the push it draws.
        <SegmentedRow
          label={t('panels:diagram.annotations.pushShape', 'Shape')}
          help={t(
            'panels:diagram.annotations.pushShapeHelp',
            'Fishtail is drawn at a fixed size, pointing at the spot pushed. Straight stretches between its ends.'
          )}
          value={chosenValue(sharedValue(marks, pushShapeOf))}
          disabled={!editable}
          options={PUSH_SHAPES.map((shape) => ({
            id: shape,
            label: pushShapeLabel(t, shape),
            icon: <PushShapeGlyph shape={shape} />,
          }))}
          onChange={(shape) =>
            annotations.setPushLook(ids, isPushShape(shape) ? pushLookFor(shape) : null)
          }
        />
      )}
      {all((kind) => kind === 'close-up') && (
        <NumberRow
          label={t('panels:diagram.annotations.scale', 'Scale')}
          {...sharedNumber(marks, closeUpScale, (scaleOf) =>
            annotations.setCloseUpScale(ids, scaleOf)
          )}
          min={CLOSE_UP_SCALE.min}
          max={CLOSE_UP_SCALE.max}
          step={CLOSE_UP_SCALE_STEP}
          suffix="×"
          disabled={!editable}
          normalize={closeUpScaleWithin}
        />
      )}
      {all((kind) => kind === 'white-arrow') && (
        <DiagramWhiteArrowControls
          marks={marks}
          editable={editable}
          onChange={(look) => annotations.setWhiteArrowLook(ids, look)}
        />
      )}
      {all((kind) => kind === 'zoom') && (
        <DiagramZoomControls step={step} target={{ kind: 'area', areas: marks }} />
      )}
      {all((kind) => kind === 'x-ray') && (
        <DiagramXRayControls key={keyOf('x-ray')} step={step} marks={marks} />
      )}
      {all((kind) => kind === 'star') && (
        <DiagramStarControls
          marks={marks}
          editable={editable}
          onFill={(fill) => annotations.setStarFill(ids, fill)}
        />
      )}
      {marks.every((mark) => boxedMarkOf(mark) !== null) && (
        // A star's turn, an eye's, an oval's: any mark with a transform box (Revision 3).
        <DiagramRotationRow
          marks={marks}
          editable={editable}
          onChange={(degreesOf) => annotations.setMarkAngle(ids, degreesOf)}
        />
      )}
      <DiagramDepthControls step={step} marks={marks} editable={editable} />
      {all((kind) => kind === 'turn-over') && (
        <SegmentedRow
          label={t('panels:diagram.annotations.axis', 'Turns')}
          value={chosenValue(sharedValue(marks, ({ axis }) => axis ?? 'vertical'))}
          disabled={!editable}
          options={[
            { id: 'vertical', label: t('panels:diagram.annotations.sideToSide', 'Side to Side') },
            {
              id: 'horizontal',
              label: t('panels:diagram.annotations.topToBottom', 'Top to Bottom'),
            },
          ]}
          onChange={(axis) => annotations.setAxis(ids, axis as 'vertical' | 'horizontal')}
        />
      )}
    </>
  );
}
