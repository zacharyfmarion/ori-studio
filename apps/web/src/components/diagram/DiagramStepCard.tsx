import { memo, useCallback, useId, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ImagePlus,
  Link2,
  Lock,
  PenLine,
  PenTool,
  Rotate3d,
  RotateCcwSquare,
  RotateCw,
  ScanSearch,
  Upload,
} from 'lucide-react';
import type { TFunction } from 'i18next';
import type { ListPress } from '../../lib/listSelection';
import type { StepSlot } from '../../lib/steps/stepSlots';
import type { TurnBetween } from '../../lib/steps/turn';
import { turnCardWords } from '../../lib/steps/turnWords';
import { turnGlyphSvg } from '../../diagram/annotate/turnGlyph';
import {
  isLockedStep,
  isLockedTurn,
  ownsPattern,
  type DiagramAsset,
  type DiagramStep,
  type DiagramStyle,
  type DiagramTurn,
} from '../../diagram/document/diagramDocument';
import { layerOrderSummaryOf } from '../../diagram/capture/captureLayerOrder';
import { DIAGRAM_LINKS } from '../../diagram/capture/diagramLinks';
import {
  linkedSourceOf,
  needsPose,
  type DiagramLinkStatus,
} from '../../diagram/capture/linkStatus';
import type { StepPageFit } from '../../diagram/pages/pageOverflow';
import { stepPictureSource, type StepPictureSource } from '../../diagram/pictures/paintDiagramStep';
import { useStepPictureUrl } from '../../diagram/pictures/useStepPictureUrl';
import { useStepInstruction } from '../../diagram/useStepInstruction';
import { Button } from '../ui/Button';
import { DrawPatternIcon } from '../ui/DrawPatternIcon';
import type { DiagramImportWayId } from '../../diagram/actions/diagramImportWays';
import { DiagramImportMenu } from './DiagramImportMenu';
import { DiagramStepLinkField } from './DiagramStepLinkField';
import { DiagramPicturePreview } from './DiagramPicturePreview';
import {
  StepCard,
  StepCardBadge,
  StepCardDeleteVerb,
  StepCardInstructionEditor,
  StepCardPlaceholder,
  StepCardVerb,
} from '../ui/steps/StepCard';
import type { StepDragFace } from '../ui/steps/StepDragPicture';
import { TurnCard, TurnCardGlyph } from '../ui/steps/TurnCard';
import { PatternThumbnail } from '../ui/PatternThumbnail';
import styles from './DiagramStepCard.module.css';
import { capturedStyleChange } from '../../diagram/pictures/lighting';

/**
 * One step in the Steps grid: its number and kind, its picture, and its
 * instruction, on the shared step card (`ui/steps/StepCard`).
 *
 * An empty card's Upload…, Draw…, Link… and Import menu, a capture's Stop, and the
 * Edit Pattern, Adjust Pose and Annotate buttons over a picture are a pointer's shortcuts, hidden from
 * assistive technology and out of the tab order: the same verbs are in the
 * card's menu and the Step pane, where a keyboard and a screen reader reach
 * them. The card names itself from its number, kind, how
 * its link stands and its instruction, so a shortcut's label is not read as
 * part of it.
 *
 * A linked step — to a pattern, or to a sheet's card pulled from References —
 * shows its pattern's thumbnail beside its kind, and says over its picture
 * when the pattern has changed or gone.
 *
 * Every card a diagram can change has a Delete over its well's corner, beside
 * Adjust pose and Annotate (D24), and an empty one offers to be a turn instead
 * of a step: Turn over and Rotate, beside the ways to give it a picture.
 *
 * A double-click on its instruction writes it there; anywhere else on the card
 * it opens the step.
 *
 * Memoized: the virtualized grid hands every card stable props, so an edit to
 * one step repaints only its own card, not every dense picture beside it.
 */
export const DiagramStepCard = memo(function DiagramStepCard({
  step,
  assets,
  style,
  number,
  selected,
  several,
  tabStop,
  position,
  total,
  dropTarget,
  dragged,
  readOnly,
  onPress,
  onOpen,
  onUpload,
  onDraw,
  onEditPattern,
  link,
  pageFit,
  enlargedFrom,
  areaChanged = false,
  linkBroken = false,
  capture,
  patternOpen,
  foldSteps,
  onLink,
  onStop,
  onImport,
  onOpenIn,
  onGoToEdit,
  onMakeTurn,
  onDelete,
}: {
  step: DiagramStep;
  assets: Readonly<Record<string, DiagramAsset>>;
  /** The pens a captured picture is painted in. */
  style: DiagramStyle;
  /** 1-based, as the page will print it. */
  number: number;
  selected: boolean;
  /** Several cards are selected: a selected one shows no corner verbs. */
  several: boolean;
  /** Whether this card is the grid's tab stop. */
  tabStop: boolean;
  /** Its place among the grid's entries and how many there are, for a grid that mounts only some. */
  position?: number;
  total?: number;
  /** A picture dragged over the grid would land on this card. */
  dropTarget: boolean;
  /** It is among the cards being dragged to move them. */
  dragged?: boolean;
  readOnly: boolean;
  /** A press on the card, with its modifiers. */
  onPress: (stepId: string, press: ListPress) => void;
  /** Open this step in detail. */
  onOpen: (stepId: string) => void;
  /** Pick a picture for this step. Called from the click itself. */
  onUpload: (stepId: string) => void;
  /** Draw this step's pattern, in the crease pattern editor. */
  onDraw: (stepId: string) => void;
  /** Edit the pattern this step owns, there too. */
  onEditPattern: (stepId: string) => void;
  /** How the step's link stands; null for a step that is not linked. */
  link: DiagramLinkStatus | null;
  /** What the pages say of the step's place: its instruction cut with "…"; null where it fits. */
  pageFit: StepPageFit | null;
  /**
   * An enlarged step (Revision 2): the number of the step its area is on,
   * or null once the area is gone; undefined for a step that is not enlarged.
   */
  enlargedFrom?: number | null;
  /**
   * An enlarged step whose area was edited by hand since its frame was
   * captured from it (review fix 4): "Area changed", after the picture's
   * own out of date.
   */
  areaChanged?: boolean;
  /** A step's number in its instruction, or in a callout or a label on it, has lost its step. */
  linkBroken?: boolean;
  /** The step's capture while one runs, and whether its fold can be stopped. */
  capture: { stoppable: boolean } | null;
  /** A crease pattern is open to link an empty step to. */
  patternOpen: boolean;
  /** The project's Fold sequence has a step to take into an empty step. */
  foldSteps: boolean;
  /** Choose a pattern for this step. */
  onLink: (stepId: string) => void;
  onStop: (stepId: string) => void;
  /** Fill this empty step from files, References or Fold: its Import menu. */
  onImport: (stepId: string, way: DiagramImportWayId) => void;
  /** Open this step in Pose or Annotate, from the buttons over its picture. */
  onOpenIn: (stepId: string, mode: 'pose' | 'annotate') => void;
  /** Go to Edit: an empty step's way to a pattern when none is open. */
  onGoToEdit: () => void;
  /** Make this empty step a turn in its place (D24). */
  onMakeTurn: (stepId: string, kind: 'turn-over' | 'rotate') => void;
  /** Delete this step, asking first when it holds work. */
  onDelete: (stepId: string) => void;
}) {
  const { t } = useTranslation();
  const labelId = useId();
  const locked = isLockedStep(step);
  const [writing, setWriting] = useState(false);
  const writable = !readOnly && !locked;
  const text = step.text.trim();
  const picture = stepPictureSource(step, assets);
  const linked = linkedSourceOf(step);
  const sent = linked?.kind === 'references-step';
  const restyled = capturedStyleChange(step, style);
  // Its layer order's constraints need a Review… (layer order D10, D14), which a Refresh would not
  // settle: from saved data. One waiting for its creases to fold flat (D13) has nothing to review.
  const attention =
    !locked && linked?.kind === 'cp' && link !== 'missing'
      ? layerOrderSummaryOf(linked)?.attention
      : null;
  const flagged = attention != null && attention.reason !== 'route-3d';
  const chip = capture
    ? t('panels:diagram.card.capturing', 'Capturing…')
    : flagged
      ? t('panels:diagram.card.needsAttention', 'Needs attention')
      : link === 'stale'
        ? // A step sent from References is never refreshed: its sheet changed, that is all.
          sent
          ? t('panels:diagram.card.patternChanged', 'Pattern changed')
          : needsPose(step)
            ? // Folded part way in the simulator: only Pose captures it again (D19).
              t('panels:diagram.card.stalePoseAgain', 'Out of date · Pose again')
            : t('panels:diagram.card.stale', 'Out of date')
        : link === 'missing'
          ? linked?.kind === 'fold-step'
            ? t('panels:diagram.fold.cardMissing', 'Step missing')
            : t('panels:diagram.card.missing', 'Pattern missing')
          : areaChanged && !locked
            ? // Its area was moved, resized or re-anchored by hand: the Step pane's Update places it again (review fix 4).
              t('panels:diagram.card.areaChanged', 'Area changed')
            : linkBroken
              ? t('panels:diagram.card.linkBroken', 'Linked step deleted')
              : restyled === 'light'
                ? t('panels:diagram.card.lightingChanged', 'Lighting changed')
                : restyled === 'style'
                  ? t('panels:diagram.card.styleChanged', 'Style changed')
                  : pageFit === 'text-cut'
                    ? t('panels:diagram.card.textCut', 'Text doesn’t fit')
                    : null;
  // A press must not take focus from the card's keys.
  const keepFocus = (event: { preventDefault: () => void }) => event.preventDefault();

  return (
    <StepCard
      id={step.id}
      selected={selected}
      several={several}
      tabStop={tabStop}
      position={position}
      total={total}
      dropTarget={dropTarget}
      dragged={dragged}
      labelledBy={`${labelId}-number ${labelId}-kind${chip ? ` ${labelId}-chip` : ''}${enlargedFrom !== undefined ? ` ${labelId}-enlarged` : ''} ${labelId}-text`}
      title={t('panels:diagram.card.number', 'Step {{number}}', { number })}
      titleId={`${labelId}-number`}
      kind={
        <>
          {enlargedFrom !== undefined && !locked && (
            // Enlarged, and from which step's area (Revision 2): cards never draw across cards, so a chip, not
            // the arrow — in the header, beside the kind, where it covers none of the picture.
            <span className={styles.enlarged} data-enlarged-chip="">
              <ScanSearch size={11} aria-hidden="true" />
              <span id={`${labelId}-enlarged`}>
                {enlargedFrom === null
                  ? t('panels:diagram.card.enlarged', 'Enlarged')
                  : t('panels:diagram.card.enlargedFrom', 'Enlarged · {{number}}', {
                      number: enlargedFrom,
                    })}
              </span>
            </span>
          )}
          {linked && (
            <span className={styles.pattern}>
              <PatternThumbnail thumbnail={linked.thumbnail} />
            </span>
          )}
          <StepCardBadge id={`${labelId}-kind`}>
            {locked
              ? t('panels:diagram.card.badgeNewer', 'Newer')
              : stepKindLabel(step, picture, t)}
          </StepCardBadge>
        </>
      }
      paper={picture !== null}
      verbs={
        !readOnly && (
          <>
            {!locked && ownsPattern(step.source) && link !== 'missing' && (
              <StepCardVerb
                label={t('panels:diagram.actions.editPattern', 'Edit Pattern…')}
                onPress={() => onEditPattern(step.id)}
              >
                <DrawPatternIcon size={14} />
              </StepCardVerb>
            )}
            {!locked && (picture !== null || linked !== null) && (
              <StepCardVerb
                label={t('panels:diagram.actions.adjustPose', 'Adjust Pose')}
                onPress={() => onOpenIn(step.id, 'pose')}
              >
                <Rotate3d size={14} />
              </StepCardVerb>
            )}
            {!locked && picture !== null && (
              <StepCardVerb
                label={t('panels:diagram.actions.annotate', 'Annotate')}
                onPress={() => onOpenIn(step.id, 'annotate')}
              >
                <PenLine size={14} />
              </StepCardVerb>
            )}
            <StepCardDeleteVerb
              label={t('panels:diagram.actions.delete', 'Delete Step')}
              onDelete={() => onDelete(step.id)}
            />
          </>
        )
      }
      overlay={
        chip && (
          <span className={styles.chip} data-tone={capture ? 'progress' : 'warning'}>
            <span id={`${labelId}-chip`}>{chip}</span>
            {capture?.stoppable && (
              <button
                type="button"
                className={styles.stop}
                tabIndex={-1}
                aria-hidden="true"
                onMouseDown={keepFocus}
                onClick={(event) => {
                  event.stopPropagation();
                  onStop(step.id);
                }}
              >
                {t('panels:diagram.card.stop', 'Stop')}
              </button>
            )}
          </span>
        )
      }
      instruction={text === '' ? t('panels:diagram.card.noInstruction', 'No instruction') : text}
      instructionId={`${labelId}-text`}
      instructionEmpty={text === ''}
      onEditInstruction={writable ? () => setWriting(true) : undefined}
      editInstructionHint={t('panels:diagram.card.editInstruction', 'Double-click to edit')}
      instructionEditor={
        writing && writable ? (
          <DiagramCardInstruction step={step} onDone={() => setWriting(false)} />
        ) : undefined
      }
      onPress={onPress}
      onOpen={onOpen}
    >
      <DiagramStepWell step={step} assets={assets} style={style}>
        {!readOnly && (
          <span className={styles.shortcuts}>
            <Button
              size="sm"
              variant="secondary"
              tabIndex={-1}
              aria-hidden="true"
              onMouseDown={keepFocus}
              onClick={() => onUpload(step.id)}
            >
              <Upload size={13} aria-hidden="true" />
              {t('panels:diagram.card.upload', 'Upload…')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              tabIndex={-1}
              aria-hidden="true"
              onMouseDown={keepFocus}
              onClick={() => onDraw(step.id)}
            >
              <DrawPatternIcon size={13} />
              {t('panels:diagram.card.draw', 'Draw…')}
            </Button>
            {patternOpen && (
              <Button
                size="sm"
                variant="secondary"
                tabIndex={-1}
                aria-hidden="true"
                onMouseDown={keepFocus}
                onClick={(event) => {
                  // The picker selects the step itself.
                  event.stopPropagation();
                  onLink(step.id);
                }}
              >
                <Link2 size={13} aria-hidden="true" />
                {t('panels:diagram.card.link', 'Link…')}
              </Button>
            )}
            {!patternOpen && (
              <Button
                size="sm"
                variant="ghost"
                tabIndex={-1}
                aria-hidden="true"
                onMouseDown={keepFocus}
                onClick={(event) => {
                  event.stopPropagation();
                  onGoToEdit();
                }}
              >
                <PenTool size={13} aria-hidden="true" />
                {t('panels:diagram.card.goToEdit', 'Go to Edit')}
              </Button>
            )}
            <DiagramImportMenu
              from="card"
              pointerOnly
              size="sm"
              patternOpen={patternOpen}
              foldSteps={foldSteps}
              onChoose={(way) => onImport(step.id, way)}
            />
          </span>
        )}
        {!readOnly && (
          // Or no picture at all: the model turned over or round between two steps (D24).
          <span className={styles.turnWays}>
            <span className={styles.or}>{t('panels:diagram.card.orTurn', 'or a turn')}</span>
            <span className={styles.shortcuts}>
              <Button
                size="sm"
                variant="ghost"
                tabIndex={-1}
                aria-hidden="true"
                onMouseDown={keepFocus}
                onClick={(event) => {
                  event.stopPropagation();
                  onMakeTurn(step.id, 'turn-over');
                }}
              >
                <RotateCcwSquare size={13} aria-hidden="true" />
                {t('panels:diagram.card.turnOver', 'Turn over')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                tabIndex={-1}
                aria-hidden="true"
                onMouseDown={keepFocus}
                onClick={(event) => {
                  event.stopPropagation();
                  onMakeTurn(step.id, 'rotate');
                }}
              >
                <RotateCw size={13} aria-hidden="true" />
                {t('panels:diagram.card.rotate', 'Rotate')}
              </Button>
            </span>
          </span>
        )}
      </DiagramStepWell>
    </StepCard>
  );
});

/** A step's instruction being written on its card: the panes' field (`useStepInstruction`), where the text was. */
function DiagramCardInstruction({ step, onDone }: { step: DiagramStep; onDone: () => void }) {
  const { link, look } = useStepInstruction(step, 'card');
  // As it opens, with the caret after what is there: a double-click, then type.
  const open = useCallback((element: HTMLTextAreaElement | null) => {
    if (!element) return;
    element.focus({ preventScroll: true });
    element.setSelectionRange(element.value.length, element.value.length);
  }, []);
  return (
    <StepCardInstructionEditor onDone={onDone}>
      <DiagramStepLinkField {...look} link={link} lines="many" bare fieldRef={open} />
    </StepCardInstructionEditor>
  );
}

/**
 * A step card's well: its picture, or what stands in for one — a newer build's
 * lock, a link not captured yet, or an empty step's "No picture yet" and the
 * ways to give it one (`children`, an empty step's alone). The picture a drag
 * of the card carries draws the same well, without them.
 */
function DiagramStepWell({
  step,
  assets,
  style,
  children,
}: {
  step: DiagramStep;
  assets: Readonly<Record<string, DiagramAsset>>;
  style: DiagramStyle;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  if (stepPictureSource(step, assets)) {
    // A newer build's step shows its picture as far as this build reads it (decision 2), badged Newer.
    return <DiagramStepPicture step={step} assets={assets} style={style} />;
  }
  if (isLockedStep(step)) {
    return (
      <StepCardPlaceholder>
        <Lock size={18} aria-hidden="true" />
        {t('panels:diagram.card.locked', 'Made with a newer Ori Studio')}
      </StepCardPlaceholder>
    );
  }
  if (linkedSourceOf(step)) {
    return (
      <StepCardPlaceholder>
        {t('panels:diagram.card.notCaptured', 'Not captured yet')}
      </StepCardPlaceholder>
    );
  }
  return (
    <StepCardPlaceholder>
      <ImagePlus size={18} aria-hidden="true" />
      {t('panels:diagram.card.noPicture', 'No picture yet')}
      {children}
    </StepCardPlaceholder>
  );
}

/** A step's picture, painted in the diagram's pens: what a card's well shows. */
function DiagramStepPicture({
  step,
  assets,
  style,
}: {
  step: DiagramStep;
  assets: Readonly<Record<string, DiagramAsset>>;
  style: DiagramStyle;
}) {
  const url = useStepPictureUrl(step, assets, style);
  return (
    url && (
      <DiagramPicturePreview
        className={styles.picture}
        src={url}
        width={256}
        height={256}
        scale={1}
        autoSize
        settleMs={0}
        vectorWhileLoading={false}
      />
    )
  );
}

/**
 * A turn between two steps, in the Diagram's Steps grid (D24): the shared turn
 * card, its glyph drawn in the diagram's pens, as a page prints it.
 */
export const DiagramTurnCard = memo(function DiagramTurnCard({
  turn,
  between,
  style,
  selected,
  several,
  tabStop,
  position,
  total,
  dropTarget,
  dragged,
  readOnly,
  onPress,
  onDelete,
}: {
  turn: DiagramTurn;
  /** The numbers of the steps either side; null at an end. */
  between: TurnBetween;
  /** The pens the glyph is drawn in, as a page draws it. */
  style: DiagramStyle;
  selected: boolean;
  /** Several cards are selected: a selected one shows no corner verbs. */
  several: boolean;
  tabStop: boolean;
  /** Its place among the grid's entries and how many there are, for a grid that mounts only some. */
  position?: number;
  total?: number;
  /** A picture dragged over the grid would land here: a new step after the turn. */
  dropTarget: boolean;
  /** It is among the cards being dragged to move them. */
  dragged?: boolean;
  readOnly: boolean;
  /** A press on the card, with its modifiers. */
  onPress: (id: string, press: ListPress) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <TurnCard
      turn={turn}
      between={between}
      glyph={useDiagramTurnGlyph(turn, style)}
      selected={selected}
      several={several}
      tabStop={tabStop}
      position={position}
      total={total}
      dropTarget={dropTarget}
      dragged={dragged}
      onPress={onPress}
      onDelete={readOnly ? undefined : onDelete}
    />
  );
});

/** A turn's glyph as the diagram's pages print it, in its pens, for an image; null for a newer build's. */
function useDiagramTurnGlyph(turn: DiagramTurn, style: DiagramStyle): string | null {
  const locked = isLockedTurn(turn);
  return useMemo(() => {
    const svg = locked ? null : turnGlyphSvg(turn, style);
    return svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : null;
  }, [turn, style, locked]);
}

/** A turn card's well, its glyph in the diagram's pens: what a drag of the card carries. */
function DiagramTurnWell({ turn, style }: { turn: DiagramTurn; style: DiagramStyle }) {
  return <TurnCardGlyph turn={turn} glyph={useDiagramTurnGlyph(turn, style)} />;
}

/**
 * The picture a drag of a Diagram card carries (`StepsGrid`'s `drag`): its
 * header's words and its well, drawn from the entry as its card draws them —
 * a step's number and picture, or a turn's name and glyph.
 */
export function diagramDragFace(
  slot: StepSlot<DiagramStep, DiagramTurn>,
  assets: Readonly<Record<string, DiagramAsset>>,
  style: DiagramStyle,
  t: TFunction
): StepDragFace {
  if (slot.kind === 'turn') {
    return {
      title: turnCardWords(slot.entry, t).title,
      // As its card shows it: a glyph as a page prints it, on the paper's white.
      paper: !isLockedTurn(slot.entry),
      well: <DiagramTurnWell turn={slot.entry} style={style} />,
    };
  }
  return {
    title: t('panels:diagram.card.number', 'Step {{number}}', { number: slot.number }),
    paper: stepPictureSource(slot.entry, assets) !== null,
    well: <DiagramStepWell step={slot.entry} assets={assets} style={style} />,
  };
}

/**
 * What the step is, for its badge: where a linked step comes from and how it
 * is shown, or what an upload is.
 */
function stepKindLabel(step: DiagramStep, picture: StepPictureSource | null, t: TFunction): string {
  if (step.importStatus === 'pending') return t('panels:diagram.card.badgePending', 'Fold pending');
  if (step.importStatus === 'failed')
    return t('panels:diagram.card.badgeFailed', 'Fold unavailable');
  if (step.source?.kind === 'references-step')
    return t('panels:diagram.card.badgeReferences', 'References');
  if (step.source?.kind === 'fold-step') {
    // Where it comes from, by its link's descriptor, and how it shows it.
    const origin = DIAGRAM_LINKS['fold-step'].originLabel(t);
    switch (step.source.render.mode) {
      case 'crease-pattern':
        return t('panels:diagram.fold.badgeCreasePattern', '{{origin}} · Crease pattern', {
          origin,
        });
      case 'folded-3d':
        // As a linked pattern's 3D picture is named.
        return t('panels:diagram.fold.badgeFolded3d', '{{origin}} · Folded · 3D', { origin });
      default:
        return t('panels:diagram.fold.badgeFolded', '{{origin}} · Folded', { origin });
    }
  }
  if (step.source?.kind === 'cp') {
    switch (step.source.render.mode) {
      case 'defox':
        return t('panels:diagram.card.badgeDefox', 'Defox');
      case 'crease-pattern':
        return t('panels:diagram.card.badgeCreasePattern', 'Crease pattern');
      case 'folded-flat':
        return t('panels:diagram.card.badgeFolded', 'Folded');
      case 'folded-3d':
        return t('panels:diagram.card.badgeFolded3d', 'Folded · 3D');
      case 'simulated':
        return t('panels:diagram.card.badgeSimulated', 'Simulated · {{percent}}%', {
          percent: Math.round(step.source.render.foldPercent),
        });
    }
  }
  if (picture?.kind === 'asset') {
    return picture.asset.kind === 'svg'
      ? t('panels:diagram.card.badgeSvg', 'SVG')
      : t('panels:diagram.card.badgeImage', 'Image');
  }
  return t('panels:diagram.card.badgeEmpty', 'Empty');
}
