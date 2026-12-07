import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isOpenLayerTarget } from '../../keyboard/shortcutDispatcher';
import { useTranslation } from 'react-i18next';
import { Check, Copy, Link2, X } from 'lucide-react';
import { track } from '../../analytics';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { copyToClipboard } from '../../lib/shareLink';
import {
  buildCreaseExportArtwork,
  composeCreaseExportSvg,
  CREASE_EXPORT_FIGURE_SPAN,
  creaseExportFigureHeight,
  creaseExportPaperStyle,
  DEFAULT_CREASE_EXPORT_FOLDED_FIGURE,
  DEFAULT_CREASE_EXPORT_OPTIONS,
  EMPTY_CREASE_EXPORT_CAPTION,
  SHARE_CARD_HEIGHT,
  SHARE_CARD_WIDTH,
  svgToPngCard,
  type CreaseExportFoldedFigureSettings,
} from '../../lib/creaseExport';
import { hasNonClassicCreases, isFlatFoldableFold } from '../../lib/creaseExportFold';
import {
  DEFAULT_ORISTUDIO_CP_FOLD_ANGLE_DISPLAY,
  ORISTUDIO_CP_FOLD_ANGLE_DISPLAYS,
  type OristudioCpFoldAngleDisplay,
} from '../../lib/creasePatternViewport';
import { cpFoldAngleDisplayLabel } from '../../i18n/enumLabels';
import { shareCardTitle } from '../../lib/shareCardText';
import { keyDigest } from '../../lib/keyDigest';
import { useFoldedFigurePreview } from '../folded/useFoldedFigurePreview';
import { useExportLayerOrder, useExportLayerOrderLookup } from '../export/useExportLayerOrder';
import { exportFigureSpreads, useExportFoldedSpread } from '../export/useExportFoldedSpread';
import { creaseExportSpreadDrawn } from '../../lib/creaseExportSpread';
import type { LayerSpreadOptions } from '../folded/foldedLayerSpread';
import { LayerSpreadRows } from '../../components/paper/LayerSpreadRows';
import {
  creaseExportFigureColours,
  creaseExportFigureStyle,
  openingCreaseExportFigure,
  useCreaseExportPaper,
} from '../../hooks/useCreaseExportPaper';
import type { LayerOrderApplied } from '../../lib/layerOrder/layerOrderRequest';
import {
  PAPER_EXPORT_STYLE_SLOT,
  type PaperExportStyleChoice,
} from '../../lib/paperExportSettings';
import { useSettingsStore } from '../../store/settingsStore';
import { LayerOrderReadoutReserved, LayerOrderRow } from '../../components/paper/LayerOrderRow';
import { PaperStyleRow } from '../../components/paperExport/PaperStylePicker';
import { readRememberedAuthor } from './cpShareService';
import { Button } from '../../components/ui/Button';
import { IconButton } from '../../components/ui/IconButton';
import { ColorRow, SegmentedRow } from '../../components/ui/fieldRows';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/Select';
import { Toggle } from '../../components/ui/Toggle';
import type { FoldedFigureSide } from '../../lib/foldedFigureSides';
import styles from './ShareLinkModal.module.css';

/**
 * The share modal for one crease pattern.
 *
 * Reads its draft from the store rather than from the selection: every selection-toolbar
 * action clears the selection as it runs, which unmounts the toolbar, so anything the
 * toolbar owned would vanish the moment this opened.
 *
 * Nothing is copied or focused on open. Writing to someone's clipboard as a side effect
 * of opening a dialog is a surprise — it silently replaces whatever they had — so copying
 * stays an explicit act: click Copy, or select the text.
 *
 * The controls are deliberately a fraction of the export dialog's. A social card is a
 * preview, not a deliverable; line style, width, point size, theme and background do not
 * earn a decision here, so they take `DEFAULT_CREASE_EXPORT_OPTIONS`. Title and author are
 * not controls at all — they are drawn *into* the card, through the same caption block
 * the export layout already lays out.
 *
 * Fold angle style is the one exception, and on a different footing. Line style is a
 * choice between two pictures that are equally true; with no fold-angle encoding the card
 * shows a pattern that *is not the pattern*, which is the same argument that makes the
 * encoding unconditional on the canvas. It also appears only when the document has creases
 * that are not full folds, so it adds nothing to the flat-pattern share this paragraph is
 * about.
 */
export function ShareLinkModal() {
  const { t } = useTranslation();
  const draft = useWorkspaceStore((state) => state.oristudioCpShareDraft);
  const dismiss = useWorkspaceStore((state) => state.dismissOristudioCpShare);
  const publish = useWorkspaceStore((state) => state.publishOristudioCpShare);
  const foldShareFigure = useWorkspaceStore((state) => state.foldOristudioCpShareFigure);
  const shareLayerOrderHost = useWorkspaceStore((state) => state.oristudioCpShareLayerOrderHost);
  const hasDocument = useWorkspaceStore((state) => state.oristudioCpDocument !== null);

  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [showGrid, setShowGrid] = useState(false);
  const [showFolded, setShowFolded] = useState(false);
  const [foldAngleDisplay, setFoldAngleDisplay] = useState<OristudioCpFoldAngleDisplay>(
    DEFAULT_ORISTUDIO_CP_FOLD_ANGLE_DISPLAY
  );
  const [side, setSide] = useState<FoldedFigureSide>('Front0');
  const [figureStyle, setFigureStyle] = useState<PaperExportStyleChoice>(PAPER_EXPORT_STYLE_SLOT);
  const [frontColor, setFrontColor] = useState(DEFAULT_CREASE_EXPORT_FOLDED_FIGURE.frontColor);
  const [backColor, setBackColor] = useState(DEFAULT_CREASE_EXPORT_FOLDED_FIGURE.backColor);
  // The kernel's own layer order the card shows, stepped by the Layer order row.
  const [foldCase, setFoldCase] = useState(DEFAULT_CREASE_EXPORT_FOLDED_FIGURE.foldCase);
  // The card's figure with its layers spread, or null for none: the card's own setting.
  const [spreadSetting, setSpreadSetting] = useState<LayerSpreadOptions | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [justCopied, setJustCopied] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const open = draft !== null;
  const url = draft?.url ?? null;

  useEffect(() => {
    if (!open) return;
    setAuthor(readRememberedAuthor());
    // The card opens showing what the editor was showing. Read imperatively, like
    // the remembered author beside it: this is a snapshot taken when the dialog
    // opens, not a subscription — the component stays mounted between shares, so a
    // `useState` initial value would freeze at whatever the app started with.
    setFoldAngleDisplay(
      useWorkspaceStore.getState().oristudioCpViewport.foldAngleDisplay ??
        DEFAULT_ORISTUDIO_CP_FOLD_ANGLE_DISPLAY
    );
    // The folded figure on the style last picked for it, shared with the
    // crease-pattern export, its paper colours from that style (E15).
    const opening = openingCreaseExportFigure();
    setFigureStyle(opening.style);
    setFrontColor(opening.colours.frontColor);
    setBackColor(opening.colours.backColor);
    setFoldCase(DEFAULT_CREASE_EXPORT_FOLDED_FIGURE.foldCase);
    // The spread last saved or shared with, shared with the export: off the first time.
    setSpreadSetting(opening.spread);
  }, [open]);

  // A new style re-seeds Front and Back from its paper; editing them after
  // pins over it.
  const pickFigureStyle = (style: PaperExportStyleChoice) => {
    const colours = creaseExportFigureColours(
      creaseExportFigureStyle(useSettingsStore.getState().paperStyle, style)
    );
    setFigureStyle(style);
    setFrontColor(colours.frontColor);
    setBackColor(colours.backColor);
  };

  // The layer-order solver assumes a flat-folded model, so a pattern with partial folds
  // has no figure to draw and fails inside the solver rather than at the boundary. Gate
  // the option instead of offering something that cannot work.
  const isFlat = useMemo(
    () =>
      draft
        ? isFlatFoldableFold(
            draft.fold,
            draft.segments.find((entry) => entry.id === draft.segmentId) ?? null
          )
        : true,
    [draft]
  );
  const canFold = hasDocument && isFlat;

  // Deliberately not `!isFlat`: a 0° crease is flat-foldable but is not a full fold,
  // and the card draws it faded either way. See `hasNonClassicCreases`.
  const hasFoldAngles = useMemo(
    () =>
      draft
        ? hasNonClassicCreases(
            draft.fold,
            draft.segments.find((entry) => entry.id === draft.segmentId) ?? null
          )
        : false,
    [draft]
  );

  const foldedSettings: CreaseExportFoldedFigureSettings = useMemo(
    () => ({ side, frontColor, backColor, foldCase, spread: spreadSetting }),
    [side, frontColor, backColor, foldCase, spreadSetting]
  );

  const foldFn = useCallback(
    (settings: CreaseExportFoldedFigureSettings) => foldShareFigure(settings),
    [foldShareFigure]
  );
  const segment = useMemo(
    () => (draft ? (draft.segments.find((entry) => entry.id === draft.segmentId) ?? null) : null),
    [draft]
  );
  // The Layer order dialog's side of the card's figure, for the draft open now.
  const layerOrderHost = useMemo(
    () => (draft ? shareLayerOrderHost() : null),
    [draft, shareLayerOrderHost]
  );
  const foldInOrder = useCallback(
    (settings: CreaseExportFoldedFigureSettings, order: LayerOrderApplied) => {
      if (!layerOrderHost) throw new Error('This share cannot fold a chosen layer order');
      return layerOrderHost.foldInOrder(segment, settings, order);
    },
    [layerOrderHost, segment]
  );
  const orderFor = useExportLayerOrderLookup();
  // The modal stays mounted between shares, and the fold reads the document as
  // it stands, its aux lines and folded-figure settings as well as the sheet's
  // creases: a share after any change to it, or of another file's sheet, is
  // folded again, and one with nothing changed reuses its fold.
  const documentVersion = useWorkspaceStore((state) =>
    state.oristudioCpDocument
      ? `${state.oristudioCpDocument.loadSerial}.${state.oristudioCpDocument.changeSerial ?? ''}`
      : ''
  );
  const cacheKeyPrefix = useMemo(
    () =>
      draft ? `${draft.segmentId}:${documentVersion}:${keyDigest([draft.payload], 'shr1:')}` : '',
    [draft, documentVersion]
  );

  const folded = useFoldedFigurePreview({
    enabled: open && showFolded && canFold,
    settings: foldedSettings,
    fold: canFold ? foldFn : null,
    foldInOrder: canFold && layerOrderHost ? foldInOrder : null,
    orderFor,
    cacheKeyPrefix,
    onError: () => setShowFolded(false),
  });
  const paper = useCreaseExportPaper(figureStyle);
  const trimmedAuthor = author.trim();
  const editLayerOrderRef = useRef<HTMLButtonElement | null>(null);
  const cardMade = url
    ? t(
        'dialogs:share.layerOrderPublished',
        'The link’s card is made. Create another link to change it.'
      )
    : undefined;
  const layerOrder = useExportLayerOrder({
    surface: 'share_card',
    host: layerOrderHost,
    segment,
    preview: folded,
    settings: foldedSettings,
    style: paper.style,
    name: title.trim() || t('dialogs:share.titlePlaceholder', 'Untitled crease pattern'),
    byline: trimmedAuthor
      ? t('dialogs:share.byline', 'by {{author}}', { author: trimmedAuthor })
      : null,
    setFoldCase,
    // The card is uploaded once, as the link is made: after that it cannot change.
    held: cardMade ?? null,
    // A spread figure opens the dialog on X-ray, so its stepper walks the orders the spread tells apart (D5).
    xray: exportFigureSpreads(open && showFolded && canFold, folded, spreadSetting),
    scope: draft,
    editRef: editLayerOrderRef,
    t,
  });
  // The figure's layers spread, settled into the picture the card paints.
  const paintedStyle = useMemo(
    () => creaseExportPaperStyle(paper.style, { frontColor, backColor }),
    [paper.style, frontColor, backColor]
  );
  const figureHeight = useMemo(
    () =>
      draft
        ? creaseExportFigureHeight(draft.fold, draft.segments, draft.segmentId)
        : CREASE_EXPORT_FIGURE_SPAN,
    [draft]
  );
  const spread = useExportFoldedSpread({
    enabled: open && showFolded && canFold,
    preview: folded,
    setting: spreadSetting,
    setSetting: setSpreadSetting,
    turnDeg: layerOrder.turnDeg,
    style: paintedStyle,
    figureHeight,
    held: cardMade,
    t,
  });
  const foldedSpread = spread.picture;
  // No status line while the figure folds or spreads: the last card stays, dimmed.
  const cardBusy = folded.folding || spread.busy;
  // Create link waits for the figure the card shows — its fold, its layer
  // order, its spread — so a link is never made with a card that lacks it.
  const figureWaits =
    showFolded &&
    canFold &&
    ((folded.figure === null && folded.error === null) || cardBusy || layerOrder.busy);

  useEffect(() => {
    // While the Layer order dialog it opened is up, Escape is that dialog's.
    if (!open || layerOrder.ordering) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // An open Select or menu in the card closes itself first.
      if (isOpenLayerTarget(event.target)) return;
      event.preventDefault();
      dismiss();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [dismiss, open, layerOrder.ordering]);

  // The card is composed from the same primitives the export dialog previews with, so
  // what is published is what was shown.
  //
  // Deliberately captionless: title and author are *metadata*, not artwork. They ride in
  // the OpenGraph tags, where Discord, Slack and iMessage lay them out in their own
  // typography beside the image. Drawing them into the PNG as well would render them
  // twice, at a size and font we do not control, and would waste card area that the
  // crease pattern should have.
  const card = useMemo(() => {
    if (!draft) return null;
    const artwork = buildCreaseExportArtwork(
      draft.fold,
      draft.segments,
      {
        ...DEFAULT_CREASE_EXPORT_OPTIONS,
        segmentId: draft.segmentId,
        foldAngleDisplay,
        showGrid: showGrid && draft.grid !== null,
        includeFoldedFigure: showFolded && folded.figure !== null,
        foldedFigure: foldedSettings,
      },
      {
        foldedFigure: folded.figure,
        foldedFigureScene: folded.scene,
        paper,
        foldedFigureTransform: folded.transform,
        grid: draft.grid,
        ...(layerOrder.turnDeg !== 0 ? { foldedFigureTurnDeg: layerOrder.turnDeg } : {}),
        ...(foldedSpread ? { foldedFigureSpread: foldedSpread } : {}),
      }
    );
    const page = composeCreaseExportSvg(artwork, EMPTY_CREASE_EXPORT_CAPTION);
    return { ...page, background: artwork.palette.canvas };
  }, [
    draft,
    foldAngleDisplay,
    showGrid,
    showFolded,
    folded.figure,
    folded.scene,
    folded.transform,
    foldedSettings,
    paper,
    layerOrder.turnDeg,
    foldedSpread,
  ]);

  // Exactly what the Worker will write into the OpenGraph tags — same helpers, so the
  // preview cannot promise a card the crawler never receives.
  const cardText = {
    title: title.trim() || t('dialogs:share.titlePlaceholder', 'Untitled crease pattern'),
    author: author.trim() || null,
  };
  const shareHost = url ? new URL(url).host : window.location.host;

  const previewSrc = useMemo(
    () => (card ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(card.svg)}` : null),
    [card]
  );

  // Stepped aside while the Layer order dialog it opened is up, every hook
  // above having run, so the draft's settings and its fold are here after.
  if (!draft || !card || layerOrder.ordering) return null;

  const renderCard = async (): Promise<Uint8Array | null> => {
    try {
      return await svgToPngCard(card.svg, card.width, card.height, { background: card.background });
    } catch (error) {
      // A card is decoration; the Worker serves a generic one when R2 has nothing, so a
      // failure here must never take the share link down with it.
      console.warn('[share] preview card render failed:', error);
      return null;
    }
  };

  const onPublish = async () => {
    // The card shows its figure as it will be uploaded, or not at all: never on its way.
    if (figureWaits) return;
    setPublishing(true);
    try {
      await publish({
        title: title.trim(),
        author: author.trim() || null,
        renderCard,
        // The style is the card's only when it carries the figure.
        foldedFigureStyle: showFolded && canFold ? figureStyle : null,
        foldedFigureSpread: showFolded && canFold ? spreadSetting : null,
        // What the card has, not what was asked: a spread that could not be made is none.
        foldedFigureSpreadDrawn:
          showFolded && folded.figure !== null ? creaseExportSpreadDrawn(foldedSpread) : null,
        foldedFigureLayerOrder:
          showFolded && folded.figure !== null && layerOrder.chosen ? 'chosen' : 'default',
      });
    } finally {
      setPublishing(false);
    }
  };

  const copy = async () => {
    if (!url) return;
    if (await copyToClipboard(url)) {
      setJustCopied(true);
      window.setTimeout(() => setJustCopied(false), 1500);
      // Funnel step after `crease pattern shared`. The URL itself is never sent.
      track('share link copied');
    } else {
      inputRef.current?.select();
    }
  };

  return (
    // A shortcut barrier, as the export dialogs are: Space on its style picker
    // or its switches is theirs, not the Edit workspace's behind it.
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('dialogs:shareLink.title', 'Share crease pattern')}
      data-shortcut-barrier=""
      className="simple-modal"
      onMouseDown={dismiss}
    >
      <div
        role="document"
        className={`simple-modal__document ${styles.modal}`}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="simple-modal__header">
          <span>
            <Link2 size={15} aria-hidden="true" />
            {t('dialogs:shareLink.title', 'Share crease pattern')}
          </span>
          <IconButton
            size="sm"
            aria-label={t('dialogs:shareLink.close', 'Close share')}
            onClick={dismiss}
          >
            <X size={15} />
          </IconButton>
        </header>

        {/* Controls left, preview right. The preview is the thing being judged, so it gets
            its own lit surface and stays put while the controls beside it change. */}
        <div className={styles.columns}>
          <div className={styles.controls}>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{t('dialogs:share.title', 'Title')}</span>
              <input
                type="text"
                className="ph-no-capture"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={100}
                placeholder={t('dialogs:share.titlePlaceholder', 'Untitled crease pattern')}
              />
            </label>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{t('dialogs:share.author', 'Author')}</span>
              <input
                type="text"
                className="ph-no-capture"
                value={author}
                onChange={(event) => setAuthor(event.target.value)}
                maxLength={60}
                placeholder={t('dialogs:share.authorPlaceholder', 'Optional')}
              />
            </label>

            <div className={styles.divider} />

            {/* Only where there is an angle to encode; see `hasNonClassicCreases`. */}
            {hasFoldAngles && (
              <div className={styles.toggleRow}>
                <span>{t('dialogs:share.foldAngleDisplay', 'Fold angle style')}</span>
                <Select
                  value={foldAngleDisplay}
                  onValueChange={(next) => setFoldAngleDisplay(next as OristudioCpFoldAngleDisplay)}
                >
                  <SelectTrigger
                    aria-label={t('dialogs:share.foldAngleDisplay', 'Fold angle style')}
                    className="export-modal__select"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ORISTUDIO_CP_FOLD_ANGLE_DISPLAYS.map((display) => (
                      <SelectItem key={display} value={display}>
                        {cpFoldAngleDisplayLabel(t, display)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className={styles.toggleRow}>
              <span>
                {t('dialogs:share.grid', 'Show grid lines')}
                {!draft.grid && (
                  <small className="export-modal__hint">
                    {t(
                      'dialogs:share.gridNeedsCp',
                      'Open an editable crease pattern to draw its grid'
                    )}
                  </small>
                )}
              </span>
              <Toggle
                checked={showGrid}
                disabled={!draft.grid}
                onChange={setShowGrid}
                aria-label={t('dialogs:share.grid', 'Show grid lines')}
              />
            </div>

            <div className={styles.toggleRow}>
              <span>
                {t('dialogs:share.foldedFigure', 'Show folded figure')}
                {!isFlat && (
                  <small className="export-modal__hint">
                    {t(
                      'dialogs:share.foldedFigureNeedsFlat',
                      'This preview folds flat only, and this pattern has creases that are not full folds'
                    )}
                  </small>
                )}
                {folded.error && (
                  <small className="export-modal__hint export-modal__hint--error" role="alert">
                    {folded.error}
                  </small>
                )}
              </span>
              <Toggle
                checked={showFolded}
                disabled={!canFold}
                onChange={(next) => {
                  folded.clearError();
                  setShowFolded(next);
                }}
                aria-label={t('dialogs:share.foldedFigure', 'Show folded figure')}
              />
            </div>

            {showFolded && canFold && (
              // FieldRows, as the Export dialog's folded section and the sidebars draw them:
              // the style, the side, its colours, its layer order, then its layers spread,
              // head-on (no Presentation row). Layer order and Spread by stand over their
              // controls, which this column is too narrow to hold beside their labels.
              <div className={styles.folded}>
                <PaperStyleRow value={figureStyle} onChange={pickFigureStyle} />
                <SegmentedRow
                  label={t('dialogs:share.side', 'Side')}
                  value={side}
                  options={[
                    { id: 'Front0', label: t('dialogs:share.sideFront', 'Front') },
                    { id: 'Back1', label: t('dialogs:share.sideBack', 'Back') },
                  ]}
                  onChange={(next) => setSide(next as FoldedFigureSide)}
                />
                <ColorRow
                  label={t('dialogs:share.frontColor', 'Front color')}
                  value={frontColor}
                  onChange={setFrontColor}
                />
                <ColorRow
                  label={t('dialogs:share.backColor', 'Back color')}
                  value={backColor}
                  onChange={setBackColor}
                />
                <LayerOrderRow
                  ref={editLayerOrderRef}
                  layout="stacked"
                  pager={{
                    previous: layerOrder.row.previous,
                    next: layerOrder.row.next,
                    readout: layerOrder.row.readout ?? <LayerOrderReadoutReserved />,
                  }}
                  edit={layerOrder.row.edit}
                  disabled={layerOrder.row.disabled}
                  note={layerOrder.row.note?.text}
                  noteKind={layerOrder.row.note?.kind}
                  onEditIntent={layerOrder.prefetch}
                />
                <LayerSpreadRows
                  kindLayout="stacked"
                  toggle={spread.rows.toggle}
                  spread={spread.rows.spread}
                />
              </div>
            )}
          </div>

          <div className={styles.previewPane}>
            <span className={styles.fieldLabel}>
              {t('dialogs:share.linkPreview', 'Link preview')}
            </span>

            <div className={styles.embed}>
              {/* No status line while the figure folds or spreads: the last card stays, dimmed. */}
              <div
                className={styles.embedImage}
                aria-busy={cardBusy || undefined}
                style={{
                  aspectRatio: `${SHARE_CARD_WIDTH} / ${SHARE_CARD_HEIGHT}`,
                  // `svgToPngCard` fills the whole canvas with this before drawing, so the
                  // preview must letterbox against it too — against the app background it
                  // would show a framing the published PNG never has.
                  background: card.background,
                }}
              >
                {previewSrc && (
                  <img
                    data-busy={cardBusy || undefined}
                    src={previewSrc}
                    alt={t('dialogs:share.previewAlt', 'Preview of the shared crease pattern')}
                  />
                )}
              </div>
              <div className={styles.embedMeta}>
                <div className={styles.embedTitle}>{shareCardTitle(cardText)}</div>
                <div className={styles.embedHost}>{shareHost}</div>
              </div>
            </div>
          </div>
        </div>

        {/* The link and its primary action live in the footer, so the one thing the dialog
            exists to produce is always in the same place. */}
        <footer className={`simple-modal__footer ${styles.footer}`}>
          {url ? (
            <>
              <input
                ref={inputRef}
                type="text"
                readOnly
                className={`${styles.url} ph-no-capture`}
                value={url}
                aria-label={t('dialogs:shareLink.url', 'Share link')}
                onFocus={(event) => event.currentTarget.select()}
              />
              <Button variant="primary" onClick={() => void copy()}>
                {justCopied ? (
                  <Check size={14} aria-hidden="true" />
                ) : (
                  <Copy size={14} aria-hidden="true" />
                )}
                {justCopied
                  ? t('dialogs:shareLink.copied', 'Copied')
                  : t('dialogs:shareLink.copy', 'Copy link')}
              </Button>
            </>
          ) : (
            <>
              {/* Same shape as the published state, so the footer does not jump when the
                  link appears — and it answers the question the button raises before it is
                  pressed: nothing has left this machine yet, or why it cannot yet be made. */}
              <span className={styles.status}>
                {figureWaits
                  ? t(
                      'dialogs:share.waitingForFigure',
                      'Create link waits for the folded figure to be drawn.'
                    )
                  : t(
                      'dialogs:share.notPublished',
                      'Nothing is published until you create the link.'
                    )}
              </span>
              <Button
                variant="primary"
                disabled={publishing || figureWaits}
                onClick={() => void onPublish()}
              >
                <Link2 size={14} aria-hidden="true" />
                {publishing
                  ? t('dialogs:share.creating', 'Creating link…')
                  : t('dialogs:share.create', 'Create link')}
              </Button>
            </>
          )}
        </footer>

        {/* The note says what is true *now*: before publishing, that the settings are
            about to be frozen; after, what the recipient actually gets. */}
        <p className={styles.note}>
          {url
            ? t(
                'dialogs:share.scope',
                'Anyone with this link opens their own editable copy — they cannot change your original. Links cannot be deleted or changed once created, and carry the crease pattern only: not reference images, annotations, or saved simulations.'
              )
            : t(
                'dialogs:share.scopeDraft',
                'Set the title, author and figure first: a link is a permanent snapshot — it cannot be edited or deleted afterwards, so changes mean creating another one. Carries the crease pattern only — the folded figure appears in the preview, not in the link.'
              )}
        </p>
      </div>
    </div>
  );
}
