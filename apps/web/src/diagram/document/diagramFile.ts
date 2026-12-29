import { readSpatialSpread } from '../../cp-workspace/folded/spatialSpreadSettings';
import { readSpreadPresentation } from '../../layer-spread/presentation';
/**
 * A diagram as it is stored in the project file (each of `workspace.diagrams`),
 * read leniently and written back exactly.
 *
 * Four rules, the first three from implementation-plans/diagram-workspace.md
 * (Contracts):
 *
 * - **Malformed is dropped.** A step, annotation or asset that does not read is
 *   left out; the rest of the diagram opens. A diagram that is not an object at
 *   all reads as no diagram.
 * - **Unknown is kept.** An unrecognised kind, field or enumerated value at
 *   any depth — a step's source or picture, a render or its camera, a
 *   thumbnail's line, a scene's item, an annotation, an asset — is not
 *   malformed: it is a newer build's work. So is content past what this build
 *   keeps: an SVG, a scene or a References card longer than its cap, a bitmap
 *   larger than it reads or in another format, a number past the range it
 *   reads. The enclosing step, annotation or asset is carried verbatim in its
 *   `unknown` field and written back unchanged, so a desktop build that lags
 *   the web build never deletes what it cannot show (decision 1 of the launch
 *   review, 2026-10-09).
 * - **A newer document opens read-only.** When `formatVersion` is above this
 *   build's, the whole raw value is kept and written back unchanged; what is
 *   shown is a best-effort reading of it. Nothing else does: a document-level
 *   field or value a newer build wrote falls back alone, and is written back
 *   as it came (`DiagramNewerFields`, decision 2 of the launch review).
 * - **Every setting is said; one unsaid is older, never the default.**
 *   (`implementation-plans/diagram-document-evolution.md`.) Look tweaks reach
 *   every diagram, but layout never moves without the user's consent, so a
 *   file says every page setting it was saved with, defaults included
 *   (`writePageSetup`). One it does not say was written by a build that did
 *   not know it, or before every setting was said (2026-10-12), and reads as
 *   that setting's *legacy* value — the value that draws the page as that
 *   build drew it — never as today's default, which only a new diagram takes
 *   (`PAGE_SETTINGS` in `pageSettings.ts`: both, in one table, so a default is
 *   changed in one line). New diagrams write `page.flowContinuation` explicitly. Files that
 *   predate the setting retain its absence on save until the author chooses a different flow.
 *   - **Adding a setting:** give it a default and a legacy value in that
 *     table. Its legacy value reproduces how pages were drawn before it
 *     existed, and never changes once a build that knows it has shipped.
 *   - **Retiring a setting:** put its key on the explicit list of retired
 *     fields (`RETIRED_PAGE_KEYS`), read there on purpose — migrated into what
 *     replaced it, or let go — and never write it again. A retired field is
 *     never left to be carried forever as a newer build's unknown field.
 *   Fields elsewhere left out at their default are either look (an
 *   annotation's pen, a label's size: a change to their default restyles
 *   every diagram, by design) or say something fixed by being absent (no
 *   placement; Fill, for an enlarged step's Size), a meaning that is never
 *   redefined; neither moves a page.
 *
 * The rules' shared machinery — the newer-build sentinel, lists read by id —
 * is `lib/documentFile`'s, for the project file's other documents to share;
 * what each field reads as is this file's.
 *
 * Every string a user typed passes through `xmlText` on the way in, so what is
 * stored can always be written into an SVG page. Every uploaded SVG is
 * sanitized again on the way in, and every uploaded bitmap's header checked
 * against its stored size (D7): a file edited by hand is held to the rules an
 * upload was.
 *
 * React-free and store-free. The DOM is reached only through the injected
 * `SanitizeEnv`, and only when the diagram holds an SVG.
 */

import { ANGLE_RADIUS_MM } from '../annotate/angleMarkStyle';
import { FOLDED_FIGURE_CAMERA_KEYS, readFoldedFigureCamera } from '../../paper3d/folded3dCamera';
import { readLayerSpread } from '../../cp-workspace/folded/layerSpreadSettings';
import type { DiagramWhiteArrowWidth } from '../../lib/stepDiagram/diagramInk';
import {
  PUSH_ARROW_LOOKS,
  type PushArrowLook,
  type WhiteArrowTail,
} from '../../lib/stepDiagram/stepDiagramGeometry';
import { readRegionReference } from '../../cp-workspace/regions/regionReference';
import {
  isNewerSheetThumbnail,
  readSheetThumbnail,
  type SheetThumbnail,
} from '../../cp-workspace/sheets/sheetThumbnail';
import { NEWER, finiteNumber, hasNewerKey, isRecord, readEntries } from '../../lib/documentFile';
import {
  isNewerDocumentPaperStyle,
  readDocumentPaperStyle,
} from '../../lib/paper/documentPaperStyle';
import { isNewerPaperScene, readPaperScene } from '../../lib/paper/paperSceneValidate';
import {
  isTurnDegreesPrecise,
  readTurnRotation,
  TURN_DIRECTIONS,
  TURN_ROTATION_KEYS,
} from '../../lib/steps/turn';
import { xmlText } from '../../lib/xmlEscape';
import {
  PICTURE_REACH,
  angleMarkArms,
  arrowShape,
  behindEnds,
  canHideUnder,
  CLOSE_UP_SCALE,
  DEFAULT_ROTATION,
  DEFAULT_WHITE_ARROW,
  depthEnds,
  DIVISIONS_OFFSET_MM,
  DIVISIONS_PARTS,
  GLYPH_SCALE,
  LABEL_KEPT_LENGTH,
  MAX_BEHIND_LAYERS,
  MAX_BEND,
  MAX_CLOSE_UP_RADIUS,
  MAX_PATH_NODES,
  MAX_SHADE_CORNERS,
  MAX_STEP_ANNOTATIONS,
  MIN_CLOSE_UP_RADIUS,
  MIN_SHADE_CORNERS,
  REPEAT_COUNT,
  ZOOM_SIDE,
  isAreaKind,
  isPointKind,
  isWithinReach,
  rectangleAngle,
  saysOwnPen,
  sinkArrowOf,
  unitsPerFrame,
  type AnnotationReach,
} from '../annotate/annotationModel';
import { isAnnotationColor } from '../annotate/annotationColors';
import { TEXT_OFFSET_PT_MAX, TEXT_SIZE_PT } from '../annotate/textStyle';
import { windowReach } from '../zoom/zoomModel';
import { digest } from '../pictures/pictureKey';
import { NEWER_PAPER_FACES, SCENE_JSON_MAX_BYTES, readPaperFaces } from './paperFacesFile';
import { readLayerOrderRecord } from '../../lib/layerOrder/layerOrderRecord';
import {
  EMBEDDED_RASTER_MAX_SIDE,
  SVG_STORED_MAX_BYTES,
  browserSanitizeEnv,
  rasterHeaderSize,
  sanitizeSvg,
  type SanitizeEnv,
} from '../upload/svgSanitize';
import {
  snapshotDiagramStyle,
  DEFAULT_DIAGRAM_STYLE,
  DIAGRAM_FOLD_MOMENTS,
  DIAGRAM_FOLD_SHOW_AS,
  DIAGRAM_FORMAT_VERSION,
  DIAGRAM_PAGE_SIDES,
  FLOW_CONTINUATIONS,
  STEP_NUMBER_DISPLAYS,
  STEP_NUMBER_PLACES,
  DIAGRAM_SHOW_AS,
  FIRST_PAGE_NUMBER_RANGE,
  FLOW_BANDS_RANGE,
  FLOW_WEIGHT_RANGE,
  PAGE_COLUMNS_RANGE,
  PAGE_MARGIN_MM_RANGE,
  PAGE_ROWS_RANGE,
  PAGE_STEPS_RANGE,
  PAPER_SIDE_MM_RANGE,
  PAPER_SIZES,
  PATH_WIDTH_MM_RANGE,
  STEPS_PER_PAGE_RANGE,
  TITLE_BLOCK_ART_SIZE_RANGE,
  TITLE_BLOCK_PARTS,
  TITLE_BLOCK_SHARE_RANGE,
  isStep,
  isTurn,
  canHoldLight,
  showAsOf,
  titleBlockCredit,
  titleBlockLine,
  titleBlockSource,
  carriedJson,
  isCreasePatternAsset,
  isKnownAsset,
  isPictureAsset,
  normalizePageSetup,
  PAGE_SETTING_KEYS,
  readHexColor,
  randomDiagramId,
  withReferencedAssets,
  isKnownAnnotation,
  type DiagramNewerFields,
  type DiagramTicks,
  type DiagramAnnotation,
  type DiagramAnnotationKind,
  type DiagramBehind,
  type DiagramFoldArrowHook,
  type DiagramImportedMark,
  type DiagramLineRunOn,
  type DiagramPathNode,
  type DiagramPleatKinks,
  type DiagramRotation,
  type KnownDiagramAnnotation,
  type DiagramAsset,
  type KnownDiagramAsset,
  type DiagramCpRender,
  type DiagramCpScope,
  type DiagramCpSource,
  type DiagramHeldFace,
  type DiagramDocument,
  type DiagramEntry,
  type DiagramFoldMoment,
  type DiagramFoldStepSource,
  type DiagramReferencesSource,
  type DiagramFixedPicture,
  type DiagramPicture,
  type DiagramHanStyle,
  type DiagramIdFactory,
  type DiagramPageSetup,
  type DiagramCreasePatternAsset,
  type DiagramRasterAsset,
  type DiagramShowAs,
  type DiagramStep,
  type DiagramStepSource,
  type DiagramStyle,
  type DiagramSvgAsset,
  type DiagramTitleBlockContent,
  type DiagramTitleBlockCredit,
  type DiagramTitleBlockCreditValue,
  type DiagramTitleBlockPatternSource,
  type DiagramTitleBlockSource,
  type DiagramTurn,
  type DiagramUnder,
  type DiagramPaperFaces,
  type DiagramScenePicture,
  type DiagramStepPlace,
  type DiagramStepZoom,
  type DiagramZoomEdge,
  type DiagramZoomAreaWas,
  type DiagramZoomOutline,
  type DiagramZoomShape,
  type QuarterTurns,
  type ReferencesPlanSettings,
} from './diagramDocument';
import { readFoldLines, writeFoldLines } from './foldLinesFile';
import { renumberedDocument } from '../stepLinks/stepLinks';
import { readStepLinks, writeStepLinks } from './stepLinksFile';
import { readPageArrangements, writePageArrangements } from './pageArrangements';
import { CP_DOCUMENT_KEYS, readCpDocumentAsset, writeCpDocumentAsset } from './cpDocumentAsset';
import { readStepLight, writeStepLight } from './stepLightFile';
import { validateStepDiagramModel } from './stepDiagramModelFile';
import {
  normalizeStepPlace,
  PLACE_OFFSETS,
  placeOffset,
  placeScale,
  placeTextWidth,
} from './stepPlace';

/** A diagram read from a file. */
export interface ReadDiagram {
  document: DiagramDocument;
  /**
   * The file was written by a newer build (`formatVersion` above this one's).
   * The document shown is a best-effort reading; nothing may change it, and
   * {@link raw} is what is written back.
   */
  readOnly: boolean;
  /** The value as read, for writing back a read-only diagram unchanged. */
  raw: Record<string, unknown>;
}

export interface ReadDiagramOptions {
  newId?: DiagramIdFactory;
  /** Parses and serializes the SVG assets sanitized on the way in; the browser's by default. */
  sanitizeEnv?: SanitizeEnv;
}

/**
 * Read one of `workspace.diagrams`. `null` for an absent diagram or one that
 * is not an object.
 */
export function readDiagram(value: unknown, options: ReadDiagramOptions = {}): ReadDiagram | null {
  if (!isRecord(value)) return null;
  const newId = options.newId ?? randomDiagramId;
  const formatVersion = typeof value.formatVersion === 'number' ? value.formatVersion : 1;
  // Made only when the diagram holds an SVG, so reading one without needs no DOM.
  let sanitizeEnv = options.sanitizeEnv;
  const env = () => (sanitizeEnv ??= browserSanitizeEnv());
  const assets = readAssets(value.assets, env);
  const thumbnails = thumbnailTable(value.thumbnails);
  // Two steps with one id would make every edit by id ambiguous; the first one wins.
  const steps = readEntries<DiagramEntry>(
    value.steps,
    (id, entry) => readEntry(id, entry, assets, env, thumbnails.resolve),
    lockedTurn
  );
  const arranged = readPageArrangements(value.pageArrangements);
  const titleBlock = readTitleBlockContent(value.titleBlockContent, assets);
  const { foldLines, newer: newerFoldLines } = readFoldLines(value.foldLines);
  const { stepLinks, newer: newerStepLinks } = readStepLinks(value.stepLinks, steps.filter(isStep));
  const newer = readNewerFields(
    value,
    arranged.newer,
    titleBlock.newer,
    newerFoldLines,
    newerStepLinks
  );
  const read: DiagramDocument = {
    formatVersion: DIAGRAM_FORMAT_VERSION,
    id: typeof value.id === 'string' && value.id.length > 0 ? value.id : newId('diagram'),
    title: typeof value.title === 'string' ? xmlText(value.title) : '',
    hanStyle: readHanStyle(value.hanStyle),
    style: readStyle(value.style),
    page: normalizePageSetup(value.page),
    ...(!isRecord(value.page) || !Object.hasOwn(value.page, 'flowContinuation')
      ? { implicitSpreadFlow: true as const }
      : {}),
    steps,
    assets,
    ...(Object.keys(arranged.arrangements).length > 0
      ? { pageArrangements: arranged.arrangements }
      : {}),
    ...(Object.keys(titleBlock.content).length > 0
      ? { titleBlockContent: titleBlock.content }
      : {}),
    ...(foldLines ? { foldLines } : {}),
    ...(stepLinks ? { stepLinks } : {}),
    ...(newer ? { newer } : {}),
  };
  // A build that does not know linked numbers may have moved the steps under them.
  const document = renumberedDocument(read);
  // The entries only a newer build's writing names go back with it, as they came.
  const carried = thumbnails.carriedBy(carriedJson(document));
  return {
    document: carried
      ? { ...document, newer: { ...document.newer, thumbnails: carried } }
      : document,
    readOnly: formatVersion > DIAGRAM_FORMAT_VERSION,
    raw: value,
  };
}

const DOCUMENT_KEYS = new Set([
  'formatVersion',
  'id',
  'title',
  'hanStyle',
  'style',
  'page',
  'steps',
  'assets',
  'thumbnails',
  'pageArrangements',
  'titleBlockContent',
  'foldLines',
  'stepLinks',
]);
/**
 * The page fields a build once wrote that this one has retired (the rule at
 * the top of this file), each with what a file that still says it is read
 * as: migrated into what replaced it, or let go. Either way it is read here
 * on purpose, never carried as a newer build's field, and never written.
 */
const RETIRED_PAGE_KEYS: ReadonlySet<string> = new Set([
  // Retired 2026-10-06, when every diagram came to fit each: the choice of One
  // scale (`paper`) or Fit each (`fit`). Whatever it says is let go.
  'scale',
]);
/** Every page field this build reads: each page setting (`PAGE_SETTINGS`), and the retired ones. */
const PAGE_KEYS: ReadonlySet<string> = new Set([...PAGE_SETTING_KEYS, ...RETIRED_PAGE_KEYS]);
const PAGE_ENUMS: Record<string, readonly string[]> = {
  size: PAPER_SIZES,
  orientation: ['portrait', 'landscape'],
  layout: ['grid', 'flow'],
  firstPageSide: DIAGRAM_PAGE_SIDES,
  flowContinuation: FLOW_CONTINUATIONS,
  stepNumbers: STEP_NUMBER_PLACES,
  stepNumberDisplay: STEP_NUMBER_DISPLAYS,
  // A word other than `auto`; a count is a number, read within its range below.
  flowBands: ['auto'],
};

/** The ranges a page's numbers are read within: past one, a number is a newer build's. */
const PAGE_RANGES: Readonly<Record<string, { readonly min: number; readonly max: number }>> = {
  marginMm: PAGE_MARGIN_MM_RANGE,
  columns: PAGE_COLUMNS_RANGE,
  rows: PAGE_ROWS_RANGE,
  stepsPerPage: STEPS_PER_PAGE_RANGE,
  pathWidthMm: PATH_WIDTH_MM_RANGE,
  flowBands: FLOW_BANDS_RANGE,
  flowPreferBands: FLOW_WEIGHT_RANGE,
  flowNesting: FLOW_WEIGHT_RANGE,
  flowSteadiness: FLOW_WEIGHT_RANGE,
};
const PAGE_NUMBERS_KEYS: ReadonlySet<string> = new Set(['enabled', 'first']);
const TITLE_BLOCK_KEYS: ReadonlySet<string> = new Set(['enabled', 'heightShare']);
const CUSTOM_SIZE_KEYS: ReadonlySet<string> = new Set(['widthMm', 'heightMm']);

/**
 * What a newer build wrote at the document's level that this build cannot
 * read, each part as it came (decision 2 of the launch review): a field it
 * has no name for, a Han style or a style it does not read, a page field it
 * has no name for or whose value it does not read. Each falls back alone —
 * shown as this build's default or nearest, the rest of the diagram editable
 * — and is written back as it came until it is changed here. A value of the
 * wrong type is damage rather than news, and is replaced as before. So is a
 * page arrangement this build does not read (`pageArrangements`, read by
 * `readPageArrangements`): the page is packed here as if none were stored.
 * And so is a part of the title block's content (`readTitleBlockContent`):
 * shown as the nearest here. A field of the fold lines it has no name for
 * (`readFoldLines`) goes back beside this build's own, and a text's linked
 * step numbers with one (`readStepLinks`) go back until one is linked here.
 */
function readNewerFields(
  value: Record<string, unknown>,
  pageArrangements: Record<string, unknown>,
  titleBlockContent: Record<string, unknown>,
  foldLines: DiagramNewerFields['foldLines'],
  stepLinks: DiagramNewerFields['stepLinks']
): DiagramNewerFields | undefined {
  const fields = Object.fromEntries(
    Object.entries(value).filter(([key]) => !DOCUMENT_KEYS.has(key))
  );
  const page = readNewerPage(value.page);
  const newer: DiagramNewerFields = {
    ...(Object.keys(fields).length > 0 ? { fields } : {}),
    ...(typeof value.hanStyle === 'string' && !HAN_STYLES.includes(value.hanStyle)
      ? { hanStyle: value.hanStyle }
      : {}),
    ...(isRecord(value.style) && isNewerDocumentPaperStyle(value.style)
      ? { style: value.style }
      : {}),
    ...(page ? { page } : {}),
    ...(Object.keys(pageArrangements).length > 0 ? { pageArrangements } : {}),
    ...(Object.keys(titleBlockContent).length > 0 ? { titleBlockContent } : {}),
    ...(foldLines ? { foldLines } : {}),
    ...(stepLinks ? { stepLinks } : {}),
  };
  return Object.keys(newer).length > 0 ? newer : undefined;
}

/** The page fields of {@link readNewerFields}, under their keys; none when every one reads. */
function readNewerPage(value: unknown): Record<string, unknown> | undefined {
  if (!isRecord(value)) return undefined;
  const page: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (!PAGE_KEYS.has(key)) page[key] = entry;
    else if (Object.hasOwn(PAGE_ENUMS, key) && isNewerWord(entry, PAGE_ENUMS[key]!))
      page[key] = entry;
    else if (Object.hasOwn(PAGE_RANGES, key) && isPastRange(entry, PAGE_RANGES[key]!))
      page[key] = entry;
  }
  // A colour this build cannot read — another notation, a colour with alpha — is a newer build's.
  if (typeof value.pathColor === 'string' && readHexColor(value.pathColor) === null)
    page.pathColor = value.pathColor;
  const numbers = value.pageNumbers;
  if (
    isRecord(numbers) &&
    (hasNewerKey(numbers, PAGE_NUMBERS_KEYS) || isPastRange(numbers.first, FIRST_PAGE_NUMBER_RANGE))
  ) {
    page.pageNumbers = numbers;
  }
  const titleBlock = value.titleBlock;
  if (
    isRecord(titleBlock) &&
    (hasNewerKey(titleBlock, TITLE_BLOCK_KEYS) ||
      isPastRange(titleBlock.heightShare, TITLE_BLOCK_SHARE_RANGE))
  ) {
    page.titleBlock = titleBlock;
  }
  // A side past this build's range, or a field it has no name for: a newer build's sheet, shown held to the range.
  const customSize = value.customSize;
  if (
    isRecord(customSize) &&
    (hasNewerKey(customSize, CUSTOM_SIZE_KEYS) ||
      isPastRange(customSize.widthMm, PAPER_SIDE_MM_RANGE) ||
      isPastRange(customSize.heightMm, PAPER_SIDE_MM_RANGE))
  ) {
    page.customSize = customSize;
  }
  return Object.keys(page).length > 0 ? page : undefined;
}

/** The fields each kind of title block source this build knows has. */
const TITLE_BLOCK_SOURCE_KEYS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['step', new Set(['kind', 'stepId'])],
  ['none', new Set(['kind'])],
]);

/** The fields of a credit, and of a live step count, this build knows. */
const TITLE_BLOCK_CREDIT_KEYS: ReadonlySet<string> = new Set(['label', 'value']);
const STEP_COUNT_KEYS: ReadonlySet<string> = new Set(['kind']);

/**
 * The title block's content (`titleBlockContent`), each part read alone. A
 * source of a kind or with a field this build has no name for, credits with
 * such a credit or value, a size past its range, and a field of the content
 * it has no name for, are a newer build's: carried under its key, and shown
 * as the nearest here — a source as Auto, the credits as this build reads
 * them, a size held to its range. A part that does not read — the wrong type,
 * a step without its id, a file whose asset is not there — is dropped alone,
 * and so is a blank subtitle or note, a band colour that is no `#rrggbb`
 * colour (the band then follows the paper's), and a credit that is no object.
 * The crease pattern alone takes a file ({@link readTitleBlockPatternSource}).
 *
 * `byline` is retired: this branch's credits as one text, never released. It
 * reads as the note where the file says none, and is never written.
 */
function readTitleBlockContent(
  value: unknown,
  assets: Record<string, DiagramAsset>
): { content: DiagramTitleBlockContent; newer: Record<string, unknown> } {
  const content: { -readonly [K in keyof DiagramTitleBlockContent]: DiagramTitleBlockContent[K] } =
    {};
  const newer: Record<string, unknown> = {};
  if (!isRecord(value)) return { content, newer };
  let byline: string | undefined;
  for (const [key, part] of Object.entries(value)) {
    if (key === 'model') {
      const source = readTitleBlockSource(part);
      if (source === 'newer') newer.model = part;
      else if (source) content.model = source;
    } else if (key === 'pattern') {
      const source = readTitleBlockPatternSource(part, assets);
      if (source === 'newer') newer.pattern = part;
      else if (source) content.pattern = source;
    } else if (key === 'subtitle' || key === 'note') {
      // One of a kind this build has no name for — a richer text — is a newer build's: none here, and carried.
      if (isRecord(part) && typeof part.kind === 'string') newer[key] = part;
      const text =
        typeof part === 'string' ? (key === 'subtitle' ? titleBlockLine(part) : xmlText(part)) : '';
      if (text.trim() !== '') content[key] = text;
    } else if (key === 'credits') {
      const read = readTitleBlockCredits(part);
      if (read.newer) newer[key] = part;
      if (read.credits.length > 0) content.credits = read.credits;
    } else if (key === 'modelSize' || key === 'patternSize') {
      if (typeof part !== 'number' || !Number.isFinite(part)) continue;
      if (isPastRange(part, TITLE_BLOCK_ART_SIZE_RANGE)) newer[key] = part;
      content[key] = Math.min(
        TITLE_BLOCK_ART_SIZE_RANGE.max,
        Math.max(TITLE_BLOCK_ART_SIZE_RANGE.min, part)
      );
    } else if (key === 'bandColor') {
      // A look: one that is no `#rrggbb` colour reads as none, the band following the paper's colour.
      const color = readHexColor(part);
      if (color) content.bandColor = color;
    } else if (key === 'room') {
      // Layout, kept as said: a length the layout measured. One that is no length is dropped alone.
      if (typeof part === 'number' && Number.isFinite(part) && part > 0) content.room = part;
    } else if (key === 'byline') {
      if (typeof part === 'string') byline = xmlText(part);
    } else newer[key] = part;
  }
  if (content.note === undefined && byline?.trim()) content.note = byline;
  return { content, newer };
}

/** The credits this build reads, in order — a value of a kind it does not know as empty — and whether a newer build's are among them. */
function readTitleBlockCredits(value: unknown): {
  credits: DiagramTitleBlockCredit[];
  newer: boolean;
} {
  const credits: DiagramTitleBlockCredit[] = [];
  let newer = false;
  for (const entry of Array.isArray(value) ? value : []) {
    if (!isRecord(entry)) continue;
    const read = readCreditValue(entry.value);
    if (read === 'newer' || hasNewerKey(entry, TITLE_BLOCK_CREDIT_KEYS)) newer = true;
    const label = typeof entry.label === 'string' ? entry.label : '';
    credits.push(titleBlockCredit({ label, value: read === 'newer' || read === null ? '' : read }));
  }
  return { credits, newer };
}

/** A credit's value: text, the live step count, a newer build's (`'newer'`), or null for one that does not read. */
function readCreditValue(value: unknown): DiagramTitleBlockCreditValue | 'newer' | null {
  if (typeof value === 'string') return value;
  if (!isRecord(value) || typeof value.kind !== 'string') return null;
  return value.kind === 'step-count' && !hasNewerKey(value, STEP_COUNT_KEYS)
    ? { kind: 'step-count' }
    : 'newer';
}

/** A part's source: this build's, a newer build's (`'newer'`), or null for one that does not read. */
function readTitleBlockSource(value: unknown): DiagramTitleBlockSource | 'newer' | null {
  if (!isRecord(value) || typeof value.kind !== 'string') return null;
  const known = TITLE_BLOCK_SOURCE_KEYS.get(value.kind);
  if (!known || hasNewerKey(value, known)) return 'newer';
  return titleBlockSource(value);
}

/** The fields of a crease pattern uploaded from a file, as the title block's pattern names it. */
const UPLOAD_PATTERN_KEYS: ReadonlySet<string> = new Set(['kind', 'assetId']);

/**
 * The crease pattern's source: any part's ({@link readTitleBlockSource}), or
 * a file uploaded for it (`diagram-title-block-final-cp.md`), which reads
 * only while the asset it names is there and is an uploaded crease pattern.
 * One naming no such asset does not read, and is Auto. One naming an asset a
 * newer build wrote is carried as that build's, since only it can draw it.
 */
function readTitleBlockPatternSource(
  value: unknown,
  assets: Record<string, DiagramAsset>
): DiagramTitleBlockPatternSource | 'newer' | null {
  if (!isRecord(value) || value.kind !== 'upload') return readTitleBlockSource(value);
  if (hasNewerKey(value, UPLOAD_PATTERN_KEYS)) return 'newer';
  const { assetId } = value;
  if (typeof assetId !== 'string') return null;
  const asset = Object.hasOwn(assets, assetId) ? assets[assetId] : undefined;
  if (asset && !isKnownAsset(asset)) return 'newer';
  return isCreasePatternAsset(asset) ? { kind: 'upload', assetId } : null;
}

/** A finite number outside `range`: a newer build's, which reads further. */
function isPastRange(
  value: unknown,
  range: { readonly min: number; readonly max: number }
): boolean {
  return (
    typeof value === 'number' && Number.isFinite(value) && (value < range.min || value > range.max)
  );
}

const HAN_STYLES: readonly string[] = ['sc', 'tc', 'jp', 'kr'];

/**
 * A diagram's value in `workspace.diagrams`. A read-only diagram is written as
 * it was read; otherwise every field is named here, a locked step, annotation
 * or asset goes back exactly as it came, and an asset nothing refers to any
 * more is left out (`withReferencedAssets`).
 */
export function writeDiagram(
  current: DiagramDocument,
  readOnlyRaw: Record<string, unknown> | null = null
): Record<string, unknown> {
  if (readOnlyRaw) return readOnlyRaw;
  const document = withReferencedAssets(current);
  // What a newer build wrote that this one cannot read goes back in its place, as it came.
  const { newer } = document;
  const thumbnails = new ThumbnailWriter(document, newer?.thumbnails);
  const steps = document.steps.map((step) => writeStep(step, thumbnails));
  // Only a flow's: a grid packs no page, and a switch back to the flow packs its pages afresh.
  const pageArrangements = writePageArrangements(
    document.page.layout === 'flow' ? document.pageArrangements : undefined,
    newer?.pageArrangements
  );
  const foldLines = writeFoldLines(document.foldLines, newer?.foldLines);
  const stepLinks = writeStepLinks(document);
  return {
    formatVersion: DIAGRAM_FORMAT_VERSION,
    id: document.id,
    title: document.title,
    hanStyle: newer?.hanStyle ?? document.hanStyle,
    style: newer?.style ?? snapshotDiagramStyle(document.style),
    page: { ...writePageSetup(document), ...newer?.page },
    ...writeTitleBlockContent(document.titleBlockContent, newer?.titleBlockContent),
    steps,
    assets: Object.fromEntries(
      Object.entries(document.assets).map(([id, asset]) => [id, writeAsset(asset)])
    ),
    ...(pageArrangements ? { pageArrangements } : {}),
    ...(foldLines ? { foldLines } : {}),
    ...(stepLinks ? { stepLinks } : {}),
    ...thumbnails.table(),
    ...newer?.fields,
  };
}

/**
 * The thumbnails table as it is written (decision 4 of the launch review):
 * every thumbnail the steps' links show, once, under a key from its content,
 * as one string — so fifty steps linked to one sheet store its thumbnail
 * once, and the file is not a line per coordinate. A source names its
 * thumbnail by that key. The entries only a newer build's writing names
 * ({@link carriedJson}) are written back as they came, while that writing is
 * still in the diagram.
 */
class ThumbnailWriter {
  private readonly entries = new Map<string, unknown>();
  private readonly keys = new Map<string, string>();

  constructor(document: DiagramDocument, carried: Readonly<Record<string, unknown>> | undefined) {
    if (!carried) return;
    const names = carriedJson(document);
    for (const [key, entry] of Object.entries(carried)) {
      const quoted = JSON.stringify(key);
      if (names.some((json) => json.includes(quoted))) this.entries.set(key, entry);
    }
  }

  /** The key a thumbnail is written under: one per content, never another's. */
  keyOf(thumbnail: SheetThumbnail): string {
    const json = thumbnailJson(thumbnail);
    const known = this.keys.get(json);
    if (known !== undefined) return known;
    const base = `thumb-${digest(json)}`;
    let key = base;
    for (let suffix = 2; this.entries.has(key) && this.entries.get(key) !== json; suffix += 1)
      key = `${base}-${suffix}`;
    this.entries.set(key, json);
    this.keys.set(json, key);
    return key;
  }

  /** The table, sorted by key so a save writes it one way; none when no step names one. */
  table(): { thumbnails?: Record<string, unknown> } {
    if (this.entries.size === 0) return {};
    return {
      thumbnails: Object.fromEntries(
        [...this.entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      ),
    };
  }
}

/**
 * A thumbnail's JSON, made once per thumbnail: a thumbnail never changes in
 * place, and the links a read names by one key share one (`readThumbnailOnce`),
 * so a save of fifty steps on one dense sheet writes its JSON once, not fifty times.
 */
const thumbnailJsonOf = new WeakMap<SheetThumbnail, string>();

/**
 * A thumbnail's content as one string: what the file's thumbnail table writes
 * once however many links share it, and so what tells two linked patterns
 * apart (the title block's choices, `pages/titleBlockChoices.ts`).
 */
export function thumbnailJson(thumbnail: SheetThumbnail): string {
  let json = thumbnailJsonOf.get(thumbnail);
  if (json === undefined) {
    json = JSON.stringify(thumbnail);
    thumbnailJsonOf.set(thumbnail, json);
  }
  return json;
}

/**
 * The page setup as written: every setting, always, whatever its value, in
 * the order of their table (`PAGE_SETTINGS`). A file says every choice it
 * was saved with — a default included — so a later change to a default
 * reaches only new diagrams, and a saved page is drawn and packed as it was.
 * A file that does not say one was written before this build knew it, or
 * before every setting was written (2026-10-12), and reads as its legacy
 * value (`normalizePageSetup`). A legacy file's implicit spread flow keeps its original encoding.
 */
function writePageSetup({ page, implicitSpreadFlow }: DiagramDocument): Record<string, unknown> {
  const whole = (key: keyof DiagramPageSetup): unknown =>
    key === 'pageNumbers'
      ? { enabled: page.pageNumbers.enabled, first: page.pageNumbers.first }
      : key === 'titleBlock'
        ? { enabled: page.titleBlock.enabled, heightShare: page.titleBlock.heightShare }
        : key === 'customSize'
          ? { widthMm: page.customSize.widthMm, heightMm: page.customSize.heightMm }
          : page[key];
  const result = Object.fromEntries(PAGE_SETTING_KEYS.map((key) => [key, whole(key)]));
  if (implicitSpreadFlow && page.flowContinuation === 'spread') delete result.flowContinuation;
  return result;
}

/**
 * The title block's content as written, only when a part is set: each part
 * set here, or a newer build's in its place as it came, in one order
 * (`TITLE_BLOCK_PARTS`), then the fields only a newer build has names for.
 */
function writeTitleBlockContent(
  content: DiagramTitleBlockContent | undefined,
  carried: Readonly<Record<string, unknown>> | undefined
): { titleBlockContent?: Record<string, unknown> } {
  const parts: Record<string, unknown> = {};
  for (const key of TITLE_BLOCK_PARTS) {
    const part =
      carried?.[key] ?? (key === 'credits' ? content?.credits?.map(writeCredit) : content?.[key]);
    if (part !== undefined) parts[key] = part;
  }
  for (const [key, part] of Object.entries(carried ?? {})) {
    if (!Object.hasOwn(parts, key)) parts[key] = part;
  }
  return Object.keys(parts).length > 0 ? { titleBlockContent: parts } : {};
}

function writeCredit(credit: DiagramTitleBlockCredit): Record<string, unknown> {
  return {
    label: credit.label,
    value: typeof credit.value === 'string' ? credit.value : { kind: credit.value.kind },
  };
}

function writeStep(step: DiagramEntry, thumbnails: ThumbnailWriter): Record<string, unknown> {
  if (isTurn(step)) {
    if (step.unknown) return step.unknown;
    return step.kind === 'rotate'
      ? { id: step.id, kind: step.kind, rotate: writeRotation(step.rotate) }
      : { id: step.id, kind: step.kind, axis: step.axis };
  }
  if (step.unknown) return step.unknown;
  return {
    id: step.id,
    revision: step.revision,
    source: writeSource(step.source, thumbnails),
    picture: writePicture(step.picture),
    annotations: step.annotations.map(writeAnnotation),
    annotatedPictureKey: step.annotatedPictureKey,
    text: step.text,
    breakBefore: step.breakBefore,
    // Only on a step with its own light: one that follows the diagram's saves as it did.
    ...(step.light ? { light: writeStepLight(step.light) } : {}),
    ...(step.importStatus ? { importStatus: step.importStatus } : {}),
    // Only on a step that starts a page with its own count: a file without one saves as it did.
    ...(step.pageSteps !== undefined ? { pageSteps: step.pageSteps } : {}),
    ...(step.zoom ? { zoom: writeStepZoom(step.zoom) } : {}),
    ...writeStepPlace(step),
  };
}

/** A source as written: a link's thumbnail by its key in the table. */
function writeSource(source: DiagramStepSource | null, thumbnails: ThumbnailWriter): unknown {
  if (!source || source.kind === 'upload') return source;
  // A linked pattern, a References card and a Fold step each name their thumbnail by its key in the table.
  return { ...source, thumbnail: thumbnails.keyOf(source.thumbnail) };
}

/** A picture as written: a References card's model as one string, so the file is not a line per coordinate. */
function writePicture(picture: DiagramPicture | null): unknown {
  return picture?.kind === 'step-diagram'
    ? { ...picture, model: JSON.stringify(picture.model) }
    : picture;
}

/**
 * A step's hand placement as written: a newer build's as it came, else this
 * build's as it keeps one (`normalizeStepPlace`: offsets to a tenth of a mm,
 * none of none, every field only when set) — and nothing when there is none.
 */
function writeStepPlace(step: DiagramStep): Record<string, unknown> {
  if (step.placeNewer) return { place: step.placeNewer };
  const place = normalizeStepPlace(step.place);
  return place ? { place } : {};
}

function writeAnnotation(annotation: DiagramAnnotation): Record<string, unknown> {
  if (!isKnownAnnotation(annotation)) return annotation.unknown;
  const {
    id,
    kind,
    from,
    to,
    bend,
    path,
    back,
    constantHead,
    tightReturn,
    hook,
    standsOn,
    runsOn,
    fromTail,
    look,
    width,
    tail,
    fill,
    color,
    text,
    bold,
    halo,
    sizePt,
    offsetPt,
    rotate,
    axis,
    other,
    points,
    ticks,
    radiusMm,
    hidden,
    kinks,
    repeats,
    mirrored,
    parts,
    offset,
    numbered,
    shortDividers,
    under,
    behind,
    radius,
    depth,
    scale,
    size,
    angle,
    edge,
    anchor,
    imported,
    unknown: _known,
    ...unwritten
  } = annotation;
  // Every field is written: a new one is a compile error here until it is, not dropped from the file.
  const _none: Record<string, never> = unwritten;
  return {
    id,
    kind,
    from,
    to,
    ...(bend !== undefined ? { bend } : {}),
    ...(path !== undefined ? { path: path.map(writePathNode) } : {}),
    ...(back !== undefined ? { back: back.map(writePathNode) } : {}),
    // Only when set: an arrow drawn before the choice is written as it was, and draws as it did.
    ...(constantHead ? { constantHead } : {}),
    // Only when set: a return laid before it is written as it was, and draws as it did.
    ...(tightReturn ? { tightReturn } : {}),
    // Only when set: a fold arrow drawn before the choice is written as it was, and draws as it did.
    ...(hook ? { hook } : {}),
    // Only when set: a U laid before it is written as it was, and draws between its ends as it did.
    ...(standsOn !== undefined ? { standsOn: [standsOn[0], standsOn[1]] } : {}),
    // Only when set: a line laid before it is written as it was, and draws between its ends as it did.
    ...(runsOn !== undefined ? { runsOn: writeRunsOn(runsOn) } : {}),
    // Only when set: a fold-and-unfold arrow drawn before the choice is written as it was, and draws as it did.
    ...(fromTail ? { fromTail } : {}),
    // Only when set: a push arrow drawn before the choice is written as it was, and draws as it did.
    ...(look ? { look } : {}),
    ...(width !== undefined ? { width } : {}),
    ...(tail !== undefined ? { tail } : {}),
    ...(fill !== undefined ? { fill } : {}),
    ...(color !== undefined ? { color } : {}),
    ...(text !== undefined ? { text } : {}),
    // Text's options (17b), each only as it is set: a plain label is written as every label was before them.
    ...(bold ? { bold } : {}),
    ...(halo ? { halo } : {}),
    ...(sizePt !== undefined ? { sizePt } : {}),
    ...(offsetPt !== undefined ? { offsetPt: [offsetPt[0], offsetPt[1]] } : {}),
    ...(rotate !== undefined ? { rotate: writeRotation(rotate) } : {}),
    ...(axis !== undefined ? { axis } : {}),
    ...(other !== undefined ? { other } : {}),
    // A shade's corners, each a pair, as a point is written.
    ...(points !== undefined ? { points: points.map(([x, y]) => [x, y]) } : {}),
    ...(ticks !== undefined ? { ticks } : {}),
    ...(radiusMm !== undefined ? { radiusMm } : {}),
    ...(hidden ? { hidden } : {}),
    ...(kinks !== undefined ? { kinks } : {}),
    ...(repeats !== undefined ? { repeats } : {}),
    ...(mirrored ? { mirrored } : {}),
    ...(parts !== undefined ? { parts } : {}),
    ...(offset !== undefined ? { offset } : {}),
    ...(numbered ? { numbered } : {}),
    ...(shortDividers ? { shortDividers } : {}),
    ...(radius !== undefined ? { radius } : {}),
    ...(scale !== undefined ? { scale } : {}),
    ...(size !== undefined ? { size } : {}),
    ...(angle !== undefined ? { angle } : {}),
    ...(edge !== undefined ? { edge } : {}),
    ...(anchor !== undefined ? { anchor } : {}),
    ...(depth !== undefined ? { depth } : {}),
    // A mark lifted from a References card (17d); the author's own are written as every mark was.
    ...(imported !== undefined ? { imported } : {}),
    // From end to end, as a reader expects it.
    ...(under !== undefined
      ? {
          under: {
            ...(under.from !== undefined ? { from: under.from } : {}),
            ...(under.to !== undefined ? { to: under.to } : {}),
            ...(under.hidden ? { hidden: under.hidden } : {}),
            ...(under.ownPen ? { ownPen: under.ownPen } : {}),
          },
        }
      : {}),
    ...(behind !== undefined
      ? {
          behind: {
            ...(behind.from !== undefined ? { from: behind.from } : {}),
            ...(behind.to !== undefined ? { to: behind.to } : {}),
          },
        }
      : {}),
  };
}

/** A shaped arrow's node, every field named, as an annotation's are. */
function writePathNode(node: DiagramPathNode): Record<string, unknown> {
  return {
    at: node.at,
    ...(node.in !== undefined ? { in: node.in } : {}),
    ...(node.out !== undefined ? { out: node.out } : {}),
    ...(node.type !== undefined ? { type: node.type } : {}),
  };
}

/** How a line runs on, every field named: its first end only when it has one. */
function writeRunsOn({ from, to, first }: DiagramLineRunOn): Record<string, unknown> {
  return { from, to, ...(first !== undefined ? { first } : {}) };
}

function writeAsset(asset: DiagramAsset): Record<string, unknown> {
  if (!isKnownAsset(asset)) return asset.unknown;
  switch (asset.kind) {
    case 'svg':
      return {
        id: asset.id,
        kind: 'svg',
        svg: asset.svg,
        widthPx: asset.widthPx,
        heightPx: asset.heightPx,
        bytes: asset.bytes,
      };
    case 'raster':
      return {
        id: asset.id,
        kind: 'raster',
        src: asset.src,
        widthPx: asset.widthPx,
        heightPx: asset.heightPx,
        bytes: asset.bytes,
      };
    case 'crease-pattern': {
      // Its lines as one string, so the file is not a line per coordinate (decision 4 of the launch review).
      const pattern = thumbnailJson(asset.pattern);
      return {
        id: asset.id,
        kind: 'crease-pattern',
        name: asset.name,
        pattern,
        bytes: pattern.length,
      };
    }
    case 'cp-document':
      return writeCpDocumentAsset(asset);
  }
}

/**
 * The fields each kind of source is written with, and the parts of one that
 * are records. A field outside its set is one a newer build added: read here,
 * it would be dropped on the way out, so it makes the step a newer build's
 * instead, carried whole and locked. A field joins its set only in the build
 * that reads it; a kind with no set is a newer build's.
 */
const SOURCE_KEYS: Readonly<Record<DiagramStepSource['kind'], ReadonlySet<string>>> = {
  upload: new Set(['kind', 'assetId', 'rotationQuarterTurns', 'mirrored']),
  cp: new Set([
    'kind',
    'pattern',
    'scope',
    'fingerprint',
    'drawnFingerprint',
    'thumbnail',
    'render',
    'remembered',
    'layerOrder',
    'held',
  ]),
  'references-step': new Set([
    'kind',
    'region',
    'fingerprint',
    'thumbnail',
    'mode',
    'settings',
    'card',
    'line',
    'side',
    'plan',
    'way',
    'sentence',
    'marks',
  ]),
  // In the order it is written (`readFoldStepSource` builds it so).
  'fold-step': new Set([
    'kind',
    'sequence',
    'step',
    'through',
    'moment',
    'path',
    'state',
    'engine',
    'thumbnail',
    'render',
    'sentence',
    'remembered',
  ]),
};
/**
 * The render modes a Fold step is shown in (`DIAGRAM_FOLD_SHOW_AS`): its crease
 * pattern, a flat state folded flat, a 3D state in 3D
 * (`implementation-plans/fold-3d-folds.md`, "Downstream"). Any other is a
 * newer build's. A build before 3D read `folded-3d` as one, so it carries such
 * a step whole and locked, its stored picture shown.
 */
const FOLD_RENDER_MODES: ReadonlySet<string> = new Set([
  'crease-pattern',
  'folded-flat',
  'folded-3d',
]);
/** Within a crease-pattern source: the scopes this build reads, and their fields. */
const CP_SCOPE_KEYS: Readonly<Record<DiagramCpScope['kind'], ReadonlySet<string>>> = {
  segment: new Set(['kind', 'region']),
};
/** A crease-pattern source's held face (`DiagramHeldFace`): its one word, and a picked spot's fields. */
const HELD_WORDS: readonly string[] = ['middle'];
const HELD_SPOT_KEYS: ReadonlySet<string> = new Set(['at', 'own']);
/** The fields a region is written with (`readRegionReference`), its box's, and a point's of its rim. */
const REGION_KEYS: ReadonlySet<string> = new Set(['boundary', 'bounds', 'segmentIdHint']);
const REGION_BOUNDS_KEYS: ReadonlySet<string> = new Set(['minX', 'minY', 'maxX', 'maxY']);
const REGION_POINT_KEYS: ReadonlySet<string> = new Set(['x', 'y']);
/** Within a References source: the planner's settings, the line, and the marks it pulled. */
const PLAN_SETTINGS_KEYS: ReadonlySet<string> = new Set([
  'precreaseGrid',
  'gridWhereNeeded',
  'allowDanglingFolds',
  'mergeSymmetricSteps',
]);
const PLAN_LINE_KEYS: ReadonlySet<string> = new Set(['n', 'd']);
const PULLED_MARKS_KEYS: ReadonlySet<string> = new Set(['letters', 'highlights']);
/**
 * The render modes this build reads, and the fields each is written with: a
 * mode or a field it has no name for is a newer build's render.
 */
const CP_RENDER_FIELDS: Readonly<Record<DiagramCpRender['mode'], ReadonlySet<string>>> = {
  defox: new Set(['mode', 'snapshot']),
  'crease-pattern': new Set(['mode', 'rotationDeg', 'side', 'flipCreases']),
  'folded-flat': new Set(['mode', 'side', 'rotationDeg', 'foldCase', 'spread', 'presentation']),
  'folded-3d': new Set(['mode', 'camera', 'side', 'spread']),
  // `shape` is the simulator's positions Pose saved, carried as they came (`readCpRender`).
  simulated: new Set(['mode', 'foldPercent', 'view', 'foldedOrder', 'shape']),
};
/** The fields each kind of picture is written with, as {@link SOURCE_KEYS} are a source's. */
const PICTURE_KEYS: Readonly<Record<DiagramPicture['kind'], ReadonlySet<string>>> = {
  asset: new Set([
    'kind',
    'assetId',
    'paperScale',
    'styleKey',
    'key',
    'sceneFrame',
    'spreadFailed',
  ]),
  scene: new Set([
    'kind',
    'sceneJson',
    'paperScale',
    'styleKey',
    'key',
    'paperFaces',
    'spreadFailed',
  ]),
  fixed: new Set(['kind', 'svg', 'widthPx', 'heightPx', 'key']),
  'step-diagram': new Set(['kind', 'model', 'mirrored', 'key']),
};
/** The fields each kind of asset is written with: one with another is carried, as one of a kind this build does not know. */
const ASSET_KEYS: Readonly<Record<KnownDiagramAsset['kind'], ReadonlySet<string>>> = {
  svg: new Set(['id', 'kind', 'svg', 'widthPx', 'heightPx', 'bytes']),
  raster: new Set(['id', 'kind', 'src', 'widthPx', 'heightPx', 'bytes']),
  'crease-pattern': new Set(['id', 'kind', 'name', 'pattern', 'bytes']),
  'cp-document': CP_DOCUMENT_KEYS,
};

/**
 * What this build makes of a step's source or picture: the value as it reads
 * — null when it does not — and whether a newer build wrote it, with a kind,
 * a field or a value this build has no name for at any depth, or with more
 * than this build keeps. A newer build's makes its step one, carried whole
 * and locked.
 */
interface StepPartRead<T> {
  read: T | null;
  newer: boolean;
}

/**
 * One entry in the order: a turn when it says what kind (D22) — a step never
 * does — and a step otherwise. A turn of a kind, or with a field or value,
 * this build does not know is a newer build's, carried whole as a locked turn
 * ({@link lockedTurn}).
 */
function readEntry(
  id: string,
  value: Record<string, unknown>,
  assets: Record<string, DiagramAsset>,
  env: () => SanitizeEnv,
  thumbnail: ThumbnailResolver
): DiagramEntry | typeof NEWER | null {
  return Object.hasOwn(value, 'kind')
    ? readTurn(id, value)
    : readStep(id, value, assets, env, thumbnail);
}

/**
 * A newer build's turn, carried whole: it can be moved or deleted, never
 * changed, and takes no number. Its kind is a stand-in, never drawn.
 */
function lockedTurn(id: string, value: Record<string, unknown>): DiagramEntry {
  return { id, kind: 'turn-over', axis: 'vertical', unknown: value };
}

/**
 * The keys a step is written with (`writeStep`). A step is built from named
 * fields, so any other key — a field a newer build added — would be dropped
 * on the way in and lost on the way out: it makes the step a newer build's
 * instead, carried whole and locked. A field joins this set only in the
 * build that reads it.
 */
const STEP_KEYS: ReadonlySet<string> = new Set([
  'importStatus',
  'id',
  'revision',
  'source',
  'picture',
  'annotations',
  'annotatedPictureKey',
  'text',
  'breakBefore',
  'light',
  'pageSteps',
  'zoom',
  'place',
]);

/** A record, when `value` is one, with a key outside `known`. */
function isNewerRecord(value: unknown, known: ReadonlySet<string>): boolean {
  return isRecord(value) && hasNewerKey(value, known);
}

/** A word where one of `known` goes, that is none of them: a newer build's. */
function isNewerWord(value: unknown, known: readonly string[]): boolean {
  return typeof value === 'string' && !known.includes(value);
}

/**
 * One step. A source or picture a newer build wrote makes the step a newer
 * build's, carried whole and locked: one of a kind, or with a field or a
 * value, this build has no name for at any depth — a crease-pattern source's
 * scope, a render's mode, field or camera (the remembered ones' too), a
 * thumbnail's line, a References card's plan, a scene's items — or with more
 * than this build keeps, or naming an asset of a kind this build does not
 * know, which only that newer build can draw ({@link readSource},
 * {@link readPicture}). So does a field of the step this build has no name
 * for ({@link STEP_KEYS}), a page count past the most it lays out
 * ({@link readPageSteps}), and a light past what it draws
 * ({@link readStepLight}). One of a known kind that does not read — or that
 * names an asset the file does not hold, or one dropped on the way in — is
 * left out, and the step keeps its words.
 */
function readStep(
  id: string,
  value: Record<string, unknown>,
  assets: Record<string, DiagramAsset>,
  env: () => SanitizeEnv,
  thumbnail: ThumbnailResolver
): DiagramStep {
  const zoom = value.zoom === undefined ? undefined : readStepZoom(value.zoom);
  // An enlarged step's marks are in its window's units, and reach as far as its window's reach.
  const reach = zoom && zoom !== NEWER && zoom.frame ? windowReach(zoom.frame) : PICTURE_REACH;
  const pageSteps = readPageSteps(value.pageSteps);
  const light = value.light === undefined ? undefined : readStepLight(value.light);
  const base: DiagramStep = {
    id,
    revision: wholeNumber(value.revision) ?? 0,
    source: null,
    picture: null,
    // More than a step holds is a newer build's step (below), carried whole and never parsed.
    annotations: tooManyAnnotations(value.annotations)
      ? []
      : readAnnotations(value.annotations, reach),
    annotatedPictureKey:
      typeof value.annotatedPictureKey === 'string' ? value.annotatedPictureKey : null,
    text: typeof value.text === 'string' ? xmlText(value.text) : '',
    breakBefore: value.breakBefore === true,
    ...(value.importStatus === 'pending' || value.importStatus === 'failed'
      ? { importStatus: value.importStatus }
      : {}),
    // A count past the most this build lays out starts a page of that most, the step a newer build's (below).
    ...(pageSteps === NEWER
      ? { pageSteps: PAGE_STEPS_RANGE.max }
      : typeof pageSteps === 'number'
        ? { pageSteps }
        : {}),
  };
  const paperFaces =
    isRecord(value.picture) &&
    value.picture.kind === 'scene' &&
    value.picture.paperFaces !== undefined
      ? readPaperFaces(value.picture.paperFaces)
      : undefined;
  const sourceRead = readSource(value.source, assets, thumbnail);
  const pictureRead = readPicture(value.picture, assets, env);
  // Marks are drawn in their step's frame: a newer build's step whose frame
  // or marks this build cannot read shows nothing.
  if (zoom === NEWER || tooManyAnnotations(value.annotations)) return { ...base, unknown: value };
  const framed = withZoom(base, zoom);
  // A newer build's step shows what this build reads of it (decision 2 of the
  // launch review): its picture, as its link and its frame say, and its marks
  // — never its hand placement, which this build would lay it out by.
  if (
    hasNewerKey(value, STEP_KEYS) ||
    isNewerWord(value.importStatus, ['pending', 'failed']) ||
    pageSteps === NEWER ||
    light === NEWER ||
    paperFaces === NEWER_PAPER_FACES ||
    sourceRead.newer ||
    pictureRead.newer
  ) {
    return {
      ...withPicture(framed, sourceRead.read, pictureRead.read, paperFaces),
      unknown: value,
    };
  }
  const read = withPicture(
    { ...framed, ...readStepPlace(value.place) },
    sourceRead.read,
    pictureRead.read,
    paperFaces
  );
  // A light is kept only on a step that can be drawn lit (D4); a damaged one is dropped.
  return light && canHoldLight(read.source) ? { ...read, light } : read;
}

/**
 * A step with its frame, when it is enlarged. One that does not read is
 * dropped, and the marks drawn in its window are out of step with the whole
 * picture.
 */
function withZoom(step: DiagramStep, zoom: DiagramStepZoom | null | undefined): DiagramStep {
  if (zoom === undefined) return step;
  return zoom === null ? { ...step, annotatedPictureKey: null } : { ...step, zoom };
}

/** A step with its source, and the picture that source takes. */
function withPicture(
  step: DiagramStep,
  source: DiagramStepSource | null,
  picture: DiagramPicture | null,
  paperFaces: ReturnType<typeof readPaperFaces> | undefined
): DiagramStep {
  if (source?.kind === 'upload') {
    // An upload is its asset: a source and a picture that disagree about which
    // one are not a picture to show.
    return picture?.kind === 'asset' && picture.assetId === source.assetId
      ? { ...step, source, picture }
      : step;
  }
  if (source?.kind === 'cp') {
    // A linked step may have no picture yet ("Pose to capture"); its picture is
    // a scene, a fixed picture, or a capture too detailed to keep as vector,
    // kept as a bitmap asset. A flat fold's scene keeps its faces when they
    // agree with it.
    const faces = withFittingFaces(picture, source.render, paperFaces);
    return { ...step, source, picture: faces?.kind === 'step-diagram' ? null : faces };
  }
  if (source?.kind === 'fold-step') {
    // A Fold step's picture is a scene of its state, or one too detailed to
    // keep as vector, kept as a bitmap; every state it shows has a layer
    // order, so there is no see-through development.
    const faces = withFittingFaces(picture, source.render, paperFaces);
    return {
      ...step,
      source,
      picture: faces?.kind === 'scene' || faces?.kind === 'asset' ? faces : null,
    };
  }
  if (source?.kind === 'references-step') {
    // A References step's picture is its card's diagram, or none.
    return { ...step, source, picture: picture?.kind === 'step-diagram' ? picture : null };
  }
  // A picture with no source to say what it is of is left out.
  return step;
}

/**
 * A posed picture with the faces on the paper it was read with, when they
 * agree with its scene and its pose is a flat fold; else as it was read,
 * without them. A fold whose layers could not be spread is drawn unspread,
 * whatever its spread.
 */
function withFittingFaces(
  picture: DiagramPicture | null,
  render: DiagramCpRender,
  paperFaces: ReturnType<typeof readPaperFaces> | undefined
): DiagramPicture | null {
  const flat = render.mode === 'folded-flat' ? render : null;
  if (
    picture?.kind !== 'scene' ||
    !flat ||
    !paperFaces ||
    paperFaces === NEWER_PAPER_FACES ||
    !paperFacesFitScene(
      paperFaces.faces,
      picture,
      flat.spread !== undefined && picture.spreadFailed !== true
    )
  ) {
    return picture;
  }
  // Its faces where a capture writes them, before the mark, so a load writes back what it read.
  const { spreadFailed, ...unmarked } = picture;
  return { ...unmarked, paperFaces: paperFaces.json, ...(spreadFailed ? { spreadFailed } : {}) };
}

/**
 * A Fold step's source a newer build wrote: a field this build has no name
 * for, a moment it does not know, a thumbnail it cannot keep, or a render —
 * shown, or remembered for the other way — of a mode a Fold step is not shown
 * in here, or one a newer build wrote (`isNewerRender`). Read here, it would
 * be written back without what this build cannot name, so the step is carried
 * whole instead.
 */
function isNewerFoldSource(value: Record<string, unknown>): boolean {
  if (
    hasNewerKey(value, SOURCE_KEYS['fold-step']) ||
    isNewerWord(value.moment, DIAGRAM_FOLD_MOMENTS) ||
    isNewerSheetThumbnail(value.thumbnail)
  ) {
    return true;
  }
  const newerMode = (render: unknown) =>
    isRecord(render) && typeof render.mode === 'string' && !FOLD_RENDER_MODES.has(render.mode);
  if (newerMode(value.render) || isNewerRender(value.render)) return true;
  if (!isRecord(value.remembered)) return false;
  return Object.entries(value.remembered).some(
    ([way, render]) =>
      !(DIAGRAM_FOLD_SHOW_AS as readonly string[]).includes(way) ||
      newerMode(render) ||
      isNewerRender(render)
  );
}

/**
 * A crease-pattern source a newer build wrote: a field, a scope, a render —
 * the one shown, or one remembered for another way of showing (D19) — a
 * thumbnail, a layer order or a held face this build has no name for, or a
 * pattern of its own that this build cannot read. Read here, such a source
 * would be written back without what this build cannot name, so the step is
 * carried whole instead.
 */
function isNewerCpSource(
  value: Record<string, unknown>,
  assets: Record<string, DiagramAsset>
): boolean {
  return (
    hasNewerKey(value, SOURCE_KEYS.cp) ||
    isNewerPattern(value.pattern, assets) ||
    isNewerScope(value.scope) ||
    isNewerRender(value.render) ||
    isNewerRemembered(value.remembered) ||
    isNewerSheetThumbnail(value.thumbnail) ||
    (value.layerOrder !== undefined && readLayerOrderRecord(value.layerOrder) === NEWER) ||
    isNewerWord(value.held, HELD_WORDS) ||
    isNewerRecord(value.held, HELD_SPOT_KEYS)
  );
}

/**
 * A step's own pattern that this build cannot name: anything but an id, or an
 * asset it does not read. Never damage to drop, which would leave the step
 * linked to Edit's pattern. One whose asset is gone reads as it is.
 */
function isNewerPattern(value: unknown, assets: Record<string, DiagramAsset>): boolean {
  if (value === undefined) return false;
  return typeof value !== 'string' || value.length === 0 || isUnknownAsset(value, assets);
}

/** A region with a field this build has no name for: of its own, of its box, or of a point of its rim. */
function isNewerRegion(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (hasNewerKey(value, REGION_KEYS) || isNewerRecord(value.bounds, REGION_BOUNDS_KEYS))
    return true;
  return (
    Array.isArray(value.boundary) &&
    value.boundary.some(
      (ring) => Array.isArray(ring) && ring.some((point) => isNewerRecord(point, REGION_POINT_KEYS))
    )
  );
}

/** A crease-pattern source's scope of a kind, or with a field, this build has no name for. */
function isNewerScope(value: unknown): boolean {
  if (!isRecord(value) || typeof value.kind !== 'string') return false;
  if (!Object.hasOwn(CP_SCOPE_KEYS, value.kind)) return true;
  return (
    hasNewerKey(value, CP_SCOPE_KEYS[value.kind as DiagramCpScope['kind']]) ||
    isNewerRegion(value.region)
  );
}

/**
 * A References source a newer build wrote: a field, a mode or a side, or a
 * field of its region, its planner's settings, its line or the marks it
 * pulled, that this build has no name for; or a thumbnail it cannot keep.
 */
function isNewerReferencesSource(value: Record<string, unknown>): boolean {
  return (
    hasNewerKey(value, SOURCE_KEYS['references-step']) ||
    isNewerRegion(value.region) ||
    isNewerSheetThumbnail(value.thumbnail) ||
    isNewerWord(value.mode, ['sequence', 'find']) ||
    isNewerWord(value.side, ['front', 'back']) ||
    isNewerRecord(value.settings, PLAN_SETTINGS_KEYS) ||
    isNewerRecord(value.line, PLAN_LINE_KEYS) ||
    isNewerRecord(value.marks, PULLED_MARKS_KEYS)
  );
}

/**
 * An upload source a newer build wrote: a field this build has no name for,
 * a turn past the four it draws, or an asset of a kind it does not know.
 */
function isNewerUploadSource(
  value: Record<string, unknown>,
  assets: Record<string, DiagramAsset>
): boolean {
  const turns = value.rotationQuarterTurns;
  return (
    hasNewerKey(value, SOURCE_KEYS.upload) ||
    (typeof turns === 'number' && Number.isFinite(turns) && readQuarterTurns(turns) === null) ||
    namesUnknownAsset(value, assets)
  );
}

/**
 * A render of a mode, with a field, a camera's field or a side this build
 * has no name for, a spread it does not read, or a fold past the whole of
 * one. A render that does not read at all is damage, judged where it is read.
 */
/** The most of a Defox saved view this build keeps (the importer's own cap). */
const DEFOX_SNAPSHOT_MAX = 2 * 1024 * 1024;

function isNewerRender(value: unknown): boolean {
  if (!isRecord(value) || typeof value.mode !== 'string') return false;
  if (!Object.hasOwn(CP_RENDER_FIELDS, value.mode)) return true;
  const fields = CP_RENDER_FIELDS[value.mode as DiagramCpRender['mode']];
  if (hasNewerKey(value, fields)) return true;
  switch (value.mode as DiagramCpRender['mode']) {
    // A snapshot past what this build keeps is a newer build's, not damage.
    case 'defox':
      return typeof value.snapshot === 'string' && value.snapshot.length > DEFOX_SNAPSHOT_MAX;
    case 'crease-pattern':
      return readPatternSide(value.side) === NEWER;
    case 'folded-flat':
      return (
        readSpreadPresentation(value.presentation) === NEWER ||
        readSpread(value.spread) === NEWER ||
        isNewerWord(value.side, ['front', 'back'])
      );
    case 'folded-3d':
      return (
        readSpatialSpread(value.spread) === NEWER ||
        isNewerRecord(value.camera, FOLDED_FIGURE_CAMERA_KEYS) ||
        isNewerWord(value.side, ['front', 'back'])
      );
    case 'simulated': {
      const foldPercent = finiteNumber(value.foldPercent);
      return (
        isNewerRecord(value.view, FOLDED_FIGURE_CAMERA_KEYS) ||
        (foldPercent !== null && (foldPercent < 0 || foldPercent > 100))
      );
    }
  }
}

/**
 * The side a crease pattern is seen from: the front when unsaid, as every one
 * was before it had a back; a newer build's when a word this build has no
 * name for; anything else, damage.
 */
function readPatternSide(value: unknown): 'front' | 'back' | typeof NEWER | null {
  return readPreset(value, ['front', 'back'] as const, 'front');
}

/** Remembered poses under a way of showing this build does not know, or one of them a newer build's render. */
function isNewerRemembered(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return Object.entries(value).some(
    ([way, render]) =>
      !(DIAGRAM_SHOW_AS as readonly string[]).includes(way) || isNewerRender(render)
  );
}

/** A source or picture naming an asset the table carries but this build cannot read. */
function namesUnknownAsset(
  value: Record<string, unknown>,
  assets: Record<string, DiagramAsset>
): boolean {
  return typeof value.assetId === 'string' && isUnknownAsset(value.assetId, assets);
}

function isUnknownAsset(id: string, assets: Record<string, DiagramAsset>): boolean {
  const asset = Object.hasOwn(assets, id) ? assets[id] : undefined;
  return asset !== undefined && !isKnownAsset(asset);
}

/** The thumbnail a link names by its key: undefined for a key the table does not hold. */
type ThumbnailResolver = (key: string) => unknown;

/**
 * A link's thumbnail, read once for each thumbnail the file holds: the links
 * that name one entry of the table share one thumbnail, as they share it in
 * the file, rather than fifty copies of a dense sheet's strokes.
 */
const readThumbnails = new WeakMap<object, SheetThumbnail | null>();

function readThumbnailOnce(value: unknown): SheetThumbnail | null {
  if (!isRecord(value)) return null;
  let thumbnail = readThumbnails.get(value);
  if (thumbnail === undefined) {
    thumbnail = readSheetThumbnail(value);
    readThumbnails.set(value, thumbnail);
  }
  return thumbnail;
}

/**
 * The thumbnails table as read (decision 4): each entry parsed when a link
 * first names it, and once. An entry is a thumbnail's JSON as one string; a
 * record is taken as the thumbnail itself. And the entries named anywhere a
 * newer build wrote ({@link carriedJson}), which go back with it as they came.
 */
function thumbnailTable(value: unknown): {
  resolve: ThumbnailResolver;
  carriedBy: (carried: readonly string[]) => Record<string, unknown> | undefined;
} {
  const table = isRecord(value) ? value : {};
  const parsed = new Map<string, unknown>();
  const resolve = (key: string): unknown => {
    if (!Object.hasOwn(table, key)) return undefined;
    if (parsed.has(key)) return parsed.get(key);
    const entry = table[key];
    let thumbnail: unknown = isRecord(entry) ? entry : undefined;
    if (typeof entry === 'string') {
      try {
        thumbnail = JSON.parse(entry);
      } catch {
        thumbnail = undefined;
      }
    }
    parsed.set(key, thumbnail);
    return thumbnail;
  };
  const carriedBy = (carried: readonly string[]) => {
    if (carried.length === 0) return undefined;
    const named = Object.entries(table).filter(([key]) => {
      const quoted = JSON.stringify(key);
      return carried.some((json) => json.includes(quoted));
    });
    return named.length > 0 ? Object.fromEntries(named) : undefined;
  };
  return { resolve, carriedBy };
}

/**
 * A step's source, by its kind: what reads of it, and whether a newer build
 * wrote it ({@link StepPartRead}). A kind this build has no name for is a
 * newer build's; anything that is not a source at all is none.
 */
function readSource(
  raw: unknown,
  assets: Record<string, DiagramAsset>,
  thumbnail: ThumbnailResolver
): StepPartRead<DiagramStepSource> {
  if (!isRecord(raw)) return { read: null, newer: false };
  // A link names its thumbnail by its key in the table; one from before the table holds it.
  const value =
    typeof raw.thumbnail === 'string' ? { ...raw, thumbnail: thumbnail(raw.thumbnail) } : raw;
  switch (value.kind) {
    case 'upload':
      return { read: readUploadSource(value, assets), newer: isNewerUploadSource(value, assets) };
    case 'cp':
      return { read: readCpSource(value), newer: isNewerCpSource(value, assets) };
    case 'references-step':
      return { read: readReferencesSource(value), newer: isNewerReferencesSource(value) };
    case 'fold-step':
      return { read: readFoldStepSource(value), newer: isNewerFoldSource(value) };
    default:
      return { read: null, newer: typeof value.kind === 'string' };
  }
}

/** An upload's source: the asset it shows, which must read, and how it is turned and flipped. */
function readUploadSource(
  value: Record<string, unknown>,
  assets: Record<string, DiagramAsset>
): DiagramStepSource | null {
  const assetId = value.assetId;
  if (typeof assetId !== 'string' || !hasPictureAsset(assets, assetId)) return null;
  return {
    kind: 'upload',
    assetId,
    rotationQuarterTurns: readQuarterTurns(value.rotationQuarterTurns) ?? 0,
    mirrored: value.mirrored === true,
  };
}

/** A whole number of quarter turns, 0 to 3; null for anything else. */
function readQuarterTurns(value: unknown): QuarterTurns | null {
  return value === 0 || value === 1 || value === 2 || value === 3 ? value : null;
}

/**
 * A crease-pattern source as a step stores it: through the file's own reader,
 * so what a capture writes is field for field what a load reads back — the
 * same shapes, in the same order. Null for one the reader refuses.
 */
export function storedCpSource(source: DiagramCpSource): DiagramCpSource | null {
  return readCpSource(JSON.parse(JSON.stringify(source)) as Record<string, unknown>);
}

/**
 * A crease-pattern source, every field checked; null when any does not read.
 * A layer order that does not read is dropped alone, and the step keeps its
 * picture; a newer build's locks the step ({@link isNewerCpSource}). So is a
 * drawn-lines fingerprint that is not one: the link is compared by its folds
 * alone, as one saved before the field is. So is a held face that does not
 * read: the step reads as one captured before held faces, which folds from
 * face 1 until its sheet's spot is picked.
 */
function readCpSource(value: Record<string, unknown>): DiagramCpSource | null {
  const scope = readCpScope(value.scope);
  const render = readCpRender(value.render);
  const thumbnail = readThumbnailOnce(value.thumbnail);
  const fingerprint = value.fingerprint;
  if (!scope || !render || !thumbnail) return null;
  if (typeof fingerprint !== 'string' || fingerprint.length === 0) return null;
  const drawnFingerprint =
    typeof value.drawnFingerprint === 'string' && value.drawnFingerprint.length > 0
      ? value.drawnFingerprint
      : null;
  const remembered = readRememberedPoses(value.remembered, render);
  const layerOrder = value.layerOrder === undefined ? null : readLayerOrderRecord(value.layerOrder);
  const held = readHeldFace(value.held);
  return {
    kind: 'cp',
    ...(typeof value.pattern === 'string' && value.pattern.length > 0
      ? { pattern: value.pattern }
      : {}),
    scope,
    fingerprint,
    ...(drawnFingerprint ? { drawnFingerprint } : {}),
    thumbnail,
    render,
    ...(remembered ? { remembered } : {}),
    ...(layerOrder && layerOrder !== NEWER && layerOrder.ok ? { layerOrder: layerOrder.json } : {}),
    ...(held ? { held } : {}),
  };
}

/**
 * A step's held face (`DiagramHeldFace`): the middle, or a spot of two finite
 * numbers, the step's own only when `own` is exactly `true` — any other
 * `own` reads as a spot that follows its sheet, as one written without it;
 * null for anything else.
 */
function readHeldFace(value: unknown): DiagramHeldFace | null {
  if (value === 'middle') return 'middle';
  if (!isRecord(value) || !Array.isArray(value.at) || value.at.length !== 2) return null;
  const [x, y] = value.at as unknown[];
  if (typeof x !== 'number' || !Number.isFinite(x) || typeof y !== 'number' || !Number.isFinite(y))
    return null;
  return value.own === true ? { at: [x, y], own: true } : { at: [x, y] };
}

/**
 * The poses a step remembers for the other ways of showing its pattern (D19):
 * each one that reads, under the way it shows; an entry that does not read,
 * or names the way the step is shown now, is dropped rather than the step.
 */
function readRememberedPoses(
  value: unknown,
  render: DiagramCpRender
): Partial<Record<DiagramShowAs, DiagramCpRender>> | null {
  if (!isRecord(value)) return null;
  const remembered: Partial<Record<DiagramShowAs, DiagramCpRender>> = {};
  for (const way of DIAGRAM_SHOW_AS) {
    const pose = readCpRender(value[way]);
    if (pose && showAsOf(pose) === way && way !== showAsOf(render)) remembered[way] = pose;
  }
  return Object.keys(remembered).length > 0 ? remembered : null;
}

/**
 * A Fold step's source as a step stores it: through the file's own reader, as
 * {@link storedCpSource} is, so what a capture writes is field for field what
 * a load reads back. Null for one the reader refuses.
 */
export function storedFoldStepSource(source: DiagramFoldStepSource): DiagramFoldStepSource | null {
  return readFoldStepSource(JSON.parse(JSON.stringify(source)) as Record<string, unknown>);
}

/**
 * A Fold step's source, every field checked, in the order it is written;
 * null when any does not read. A render a Fold step is not shown in —
 * simulated, a flat fold at another layer order than the sequence's — is
 * damage here: a newer build's mode made the step a newer build's before
 * this was reached. A remembered pose that does not read is dropped alone,
 * as a linked pattern's is; so is a sentence that is not a string. Its
 * thumbnail is the table's entry the link names, read once
 * (`readThumbnailOnce`), as a linked pattern's is. A run of steps names its
 * last as `through`: another step than its first, shown before the first
 * folds; one that is not is damage, as a step that does not read is.
 */
function readFoldStepSource(value: Record<string, unknown>): DiagramFoldStepSource | null {
  const { sequence, step, through, moment, path, state } = value;
  const ids = [sequence, step, path, state];
  if (ids.some((id) => typeof id !== 'string' || id.length === 0)) return null;
  if (typeof moment !== 'string' || !(DIAGRAM_FOLD_MOMENTS as readonly string[]).includes(moment))
    return null;
  if (
    through !== undefined &&
    (typeof through !== 'string' || through.length === 0 || through === step || moment !== 'before')
  ) {
    return null;
  }
  const engine = wholeNumber(value.engine);
  const thumbnail = readThumbnailOnce(value.thumbnail);
  const render = readFoldStepRender(value.render);
  if (engine === null || !thumbnail || !render) return null;
  const remembered = readRememberedPoses(value.remembered, render);
  const kept = remembered
    ? Object.fromEntries(
        Object.entries(remembered).filter(([, pose]) => readFoldStepRender(pose) !== null)
      )
    : null;
  return {
    kind: 'fold-step',
    sequence: sequence as string,
    step: step as string,
    ...(typeof through === 'string' ? { through } : {}),
    moment: moment as DiagramFoldMoment,
    path: path as string,
    state: state as string,
    engine,
    thumbnail,
    render,
    ...(typeof value.sentence === 'string' ? { sentence: xmlText(value.sentence) } : {}),
    // Last, where `withRememberedPoses` puts it: a load reads a step back key for key as a capture left it.
    ...(kept && Object.keys(kept).length > 0 ? { remembered: kept } : {}),
  };
}

/** A render a Fold step is shown in: a crease pattern, a flat fold at the sequence's one layer order, or a 3D state. */
function readFoldStepRender(value: unknown): DiagramCpRender | null {
  const render = readCpRender(value);
  if (!render || !FOLD_RENDER_MODES.has(render.mode)) return null;
  return render.mode === 'folded-flat' && render.foldCase !== 1 ? null : render;
}

/**
 * A References source as a step stores it: through the file's own reader, as
 * {@link storedCpSource} is. Null for one the reader refuses.
 */
export function storedReferencesSource(
  source: DiagramReferencesSource
): DiagramReferencesSource | null {
  return readReferencesSource(JSON.parse(JSON.stringify(source)) as Record<string, unknown>);
}

/**
 * Marks as a step stores them (17d): written and read back through the
 * file's own reader, as {@link storedReferencesSource} is, so the marks lifted
 * from a card are field for field what a load gives — the same shapes, in
 * the same order. One the reader would not take as this build's is left out.
 */
export function storedAnnotations(
  annotations: readonly KnownDiagramAnnotation[],
  reach: AnnotationReach = PICTURE_REACH
): KnownDiagramAnnotation[] {
  const written = JSON.parse(JSON.stringify(annotations.map(writeAnnotation))) as unknown;
  return readAnnotations(written, reach).filter(isKnownAnnotation);
}

/** A References source, every field checked; null when any does not read. */
function readReferencesSource(value: Record<string, unknown>): DiagramReferencesSource | null {
  const region = readRegionReference(value.region);
  const thumbnail = readThumbnailOnce(value.thumbnail);
  if (!region || !thumbnail) return null;
  // Null is a sheet that could not be fingerprinted when it was sent; an empty one is not a fingerprint.
  const fingerprint = value.fingerprint;
  if (fingerprint !== null && (typeof fingerprint !== 'string' || fingerprint.length === 0))
    return null;
  if (value.mode !== 'sequence' && value.mode !== 'find') return null;
  if (value.side !== 'front' && value.side !== 'back') return null;
  const settings = value.settings === null ? null : readPlanSettings(value.settings);
  const line = value.line === null ? null : readPlanLine(value.line);
  const card = value.card === null ? null : wholeNumber(value.card);
  if (settings === undefined || line === undefined) return null;
  if (value.card !== null && (card === null || card < 1)) return null;
  // Kept when they read, and dropped alone when they do not: they say which
  // plan and way, and a step that cannot say is still the step.
  const plan = typeof value.plan === 'string' && value.plan.length > 0 ? value.plan : undefined;
  const way = typeof value.way === 'string' && value.way.length > 0 ? value.way : undefined;
  const sentence = typeof value.sentence === 'string' ? xmlText(value.sentence) : undefined;
  const marks = readPulledMarks(value.marks);
  return {
    kind: 'references-step',
    region,
    fingerprint,
    thumbnail,
    mode: value.mode,
    settings,
    card,
    line,
    side: value.side,
    ...(plan !== undefined ? { plan } : {}),
    ...(way !== undefined ? { way } : {}),
    ...(sentence !== undefined ? { sentence } : {}),
    ...(marks !== undefined ? { marks } : {}),
  };
}

/**
 * Which of a card's marks a step pulled (17d): letters and reference lines,
 * each a boolean. One that does not read is dropped alone, as a plan or a
 * way is: the step pulls every mark again, as one sent before the choice.
 */
function readPulledMarks(value: unknown): DiagramReferencesSource['marks'] {
  if (
    !isRecord(value) ||
    typeof value.letters !== 'boolean' ||
    typeof value.highlights !== 'boolean'
  )
    return undefined;
  return { letters: value.letters, highlights: value.highlights };
}

/** The four planner settings, each a boolean; undefined when they do not read. */
function readPlanSettings(value: unknown): ReferencesPlanSettings | undefined {
  if (!isRecord(value)) return undefined;
  const { precreaseGrid, gridWhereNeeded, allowDanglingFolds, mergeSymmetricSteps } = value;
  const flags = [precreaseGrid, gridWhereNeeded, allowDanglingFolds, mergeSymmetricSteps];
  if (flags.some((flag) => typeof flag !== 'boolean')) return undefined;
  return {
    precreaseGrid: precreaseGrid as boolean,
    gridWhereNeeded: gridWhereNeeded as boolean,
    allowDanglingFolds: allowDanglingFolds as boolean,
    mergeSymmetricSteps: mergeSymmetricSteps as boolean,
  };
}

/** A line `n · p = d`, with a unit normal; undefined when it does not read. */
function readPlanLine(value: unknown): { n: [number, number]; d: number } | undefined {
  if (!isRecord(value) || !Array.isArray(value.n) || value.n.length !== 2) return undefined;
  const nx = finiteNumber(value.n[0]);
  const ny = finiteNumber(value.n[1]);
  const d = finiteNumber(value.d);
  if (nx === null || ny === null || d === null) return undefined;
  if (Math.abs(Math.hypot(nx, ny) - 1) > 1e-6) return undefined;
  return { n: [nx, ny], d };
}

function readCpScope(value: unknown): DiagramCpScope | null {
  if (!isRecord(value)) return null;
  if (value.kind === 'segment') {
    const region = readRegionReference(value.region);
    return region ? { kind: 'segment', region } : null;
  }
  return null;
}

function readCpRender(value: unknown): DiagramCpRender | null {
  if (!isRecord(value)) return null;
  const side = value.side === 'front' || value.side === 'back' ? value.side : null;
  const rotationDeg = finiteNumber(value.rotationDeg);
  switch (value.mode) {
    case 'defox':
      return typeof value.snapshot === 'string' &&
        value.snapshot.length <= DEFOX_SNAPSHOT_MAX &&
        isRecord(safeJson(value.snapshot))
        ? { mode: 'defox', snapshot: value.snapshot }
        : null;
    case 'crease-pattern': {
      const seen = readPatternSide(value.side);
      const flipCreases = readFlag(value.flipCreases);
      // A newer build's side made the step a newer build's before this was reached.
      if (rotationDeg === null || seen === null || seen === NEWER || flipCreases === null)
        return null;
      // The front is written as no side at all, and Flip creases off as nothing, so either read
      // said out loud is written back without it. Flip creases on the front is kept: the back brings it back.
      return {
        mode: 'crease-pattern',
        rotationDeg: normalizeDegrees(rotationDeg),
        ...(seen === 'back' ? { side: 'back' as const } : {}),
        ...(flipCreases ? { flipCreases: true as const } : {}),
      };
    }
    case 'folded-flat': {
      const foldCase = wholeNumber(value.foldCase);
      const spread = readSpread(value.spread);
      const presentation = readSpreadPresentation(value.presentation);
      if (presentation === null || presentation === NEWER) return null;
      if (!side || rotationDeg === null || foldCase === null || foldCase < 1) return null;
      // A newer build's spread made the step a newer build's before this was reached.
      if (spread === null || spread === NEWER) return null;
      return {
        mode: 'folded-flat',
        side,
        rotationDeg: normalizeDegrees(rotationDeg),
        foldCase,
        ...(spread ? { spread } : {}),
        ...(presentation ? { presentation } : {}),
      };
    }
    case 'folded-3d': {
      const camera = readFoldedFigureCamera(value.camera);
      const spread = readSpatialSpread(value.spread);
      if (spread === null || spread === NEWER) return null;
      return side && camera
        ? { mode: 'folded-3d', camera, side, ...(spread ? { spread } : {}) }
        : null;
    }
    case 'simulated': {
      const foldPercent = finiteNumber(value.foldPercent);
      const view = readFoldedFigureCamera(value.view);
      if (foldPercent === null || foldPercent < 0 || foldPercent > 100 || !view) return null;
      // Pose's saved positions, carried as they came — read only by Pose, which
      // folds from flat on any it cannot put back — and dropped alone when no record.
      const shape = isRecord(value.shape) ? value.shape : undefined;
      return {
        mode: 'simulated',
        foldPercent,
        view,
        // On only when `true`: any other value is dropped alone, and the step keeps its picture.
        ...(value.foldedOrder === true ? { foldedOrder: true as const } : {}),
        ...(shape ? { shape } : {}),
      };
    }
    default:
      return null;
  }
}

/**
 * A flat fold's spread (Phase 13), by the reading every flat picture's spread
 * shares (`readLayerSpread`): undefined when it has none, a newer build's
 * making the step one, damage dropping it.
 */
const readSpread = readLayerSpread;

/** An angle in [0, 360), so one rotation is written one way. */
function normalizeDegrees(degrees: number): number {
  const turned = degrees % 360;
  return turned < 0 ? turned + 360 : turned;
}

function readPicture(
  value: unknown,
  assets: Record<string, DiagramAsset>,
  env: () => SanitizeEnv
): StepPartRead<DiagramPicture> {
  if (!isRecord(value)) return { read: null, newer: false };
  if (typeof value.kind !== 'string') return { read: null, newer: false };
  if (!Object.hasOwn(PICTURE_KEYS, value.kind)) return { read: null, newer: true };
  const kind = value.kind as DiagramPicture['kind'];
  const read = readPictureOfKind(kind, value, assets, env);
  const newer =
    hasNewerKey(value, PICTURE_KEYS[kind]) ||
    read === NEWER ||
    (kind === 'asset' && namesUnknownAsset(value, assets));
  return { read: read === NEWER ? null : read, newer };
}

/**
 * A picture of a kind this build reads: null when it does not read, and a
 * newer build's when it holds more than this build keeps — a scene or an SVG
 * past its cap, a scene with an item or a field this build has no name for,
 * a References card drawn with a primitive it does not draw.
 */
function readPictureOfKind(
  kind: DiagramPicture['kind'],
  value: Record<string, unknown>,
  assets: Record<string, DiagramAsset>,
  env: () => SanitizeEnv
): DiagramPicture | typeof NEWER | null {
  const key = value.key;
  if (typeof key !== 'string' || key.length === 0) return null;
  const paperScale = positiveOrNull(value.paperScale);
  // A fold whose layers could not be spread, drawn unspread: anything but `true` says nothing.
  const spreadFailed = value.spreadFailed === true ? { spreadFailed: true as const } : {};
  switch (kind) {
    case 'asset': {
      const assetId = value.assetId;
      if (typeof assetId !== 'string' || !hasPictureAsset(assets, assetId)) return null;
      const styleKey =
        typeof value.styleKey === 'string' && value.styleKey.length <= 512 ? value.styleKey : null;
      const frame = value.sceneFrame;
      if (
        frame !== undefined &&
        (!Array.isArray(frame) ||
          frame.length !== 4 ||
          !frame.every((n) => typeof n === 'number' && Number.isFinite(n)) ||
          !(frame[2] > 0) ||
          !(frame[3] > 0))
      )
        return null;
      return {
        kind: 'asset',
        assetId,
        paperScale,
        ...(styleKey === null ? {} : { styleKey }),
        key,
        ...(frame === undefined ? {} : { sceneFrame: frame as [number, number, number, number] }),
        ...spreadFailed,
      };
    }
    case 'scene': {
      const read = readSceneJson(value.sceneJson);
      if (read === null || read === NEWER) return read;
      const styleKey = typeof value.styleKey === 'string' ? value.styleKey : null;
      const picture: DiagramScenePicture = {
        kind: 'scene',
        sceneJson: read.json,
        paperScale,
        styleKey,
        key,
        ...spreadFailed,
      };
      readScenes.set(picture, read.scene);
      return picture;
    }
    case 'fixed':
      return readFixedPicture(value, key, env());
    case 'step-diagram': {
      const read = validateStepDiagramModel(readModelJson(value.model));
      if (read.status === 'unknown') return NEWER;
      return read.status === 'ok'
        ? { kind: 'step-diagram', model: read.model, mirrored: value.mirrored === true, key }
        : null;
    }
  }
}

/**
 * A References card's model as stored: one string of JSON (decision 4), or
 * the record a file from before held. A string that is not JSON is no model.
 */
function readModelJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function positiveOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Each scene picture a load read, and the scene its JSON was checked as: what
 * a flat capture's faces are checked against (`paperFacesFitScene`) with no
 * second parse of a scene that may be megabytes.
 */
const readScenes = new WeakMap<DiagramScenePicture, unknown>();

/**
 * A stored scene, validated as any scene from a file is (`readPaperScene`,
 * which drops markup), and written back in the validated form, so what is kept
 * is only what was checked; with the scene it was checked as. One longer than
 * this build keeps, or with an item or a field it has no name for, is a newer
 * build's: carried whole with its step, never cut short.
 */
function readSceneJson(value: unknown): { json: string; scene: unknown } | typeof NEWER | null {
  if (typeof value !== 'string') return null;
  // Never parsed: past the cap, it is only carried.
  if (value.length > SCENE_JSON_MAX_BYTES) return NEWER;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return null;
  }
  if (isNewerPaperScene(parsed)) return NEWER;
  const scene = readPaperScene(parsed);
  if (!scene) return null;
  // The cap holds for what is kept, too: filling in a field's default can
  // make the written scene longer than the one read. A file this build saved
  // never does; one that does is carried as it came.
  const json = JSON.stringify(scene);
  return json.length <= SCENE_JSON_MAX_BYTES ? { json, scene } : NEWER;
}

/**
 * A scene as a step stores it: through the file's own validator, so what a
 * capture writes is byte for byte what a load reads back, and only what was
 * checked is kept. Null for a scene the validator refuses.
 */
export function storedSceneJson(scene: unknown): string | null {
  const read = readPaperScene(scene);
  return read ? JSON.stringify(read) : null;
}

/**
 * A no-layer-order picture: our own SVG, sanitized again as an upload is
 * (D7), with its key as its ids' prefix — the key is the picture's, so a copy
 * in a duplicated step loads to the same bytes.
 */
function readFixedPicture(
  value: Record<string, unknown>,
  key: string,
  env: SanitizeEnv
): DiagramFixedPicture | typeof NEWER | null {
  if (typeof value.svg !== 'string') return null;
  // Longer than this build keeps: a newer build's, carried and never sanitized here.
  if (value.svg.length > SVG_STORED_MAX_BYTES) return NEWER;
  // A key that cannot prefix an id is refused by the sanitizer.
  const result = sanitizeSvg(value.svg, { idPrefix: key, mode: 'load', env });
  if (!result.ok) return null;
  // Checked again after sanitizing, as an SVG asset is: prefixing every id
  // lengthens the markup. A picture this build saved loads again; one that
  // does not is carried as it came.
  if (result.svg.length > SVG_STORED_MAX_BYTES) return NEWER;
  return {
    kind: 'fixed',
    svg: result.svg,
    widthPx: result.widthPx,
    heightPx: result.heightPx,
    key,
  };
}

/** Whether `id` names a picture this build reads: a crease pattern uploaded for the title block is never a step's. */
function hasPictureAsset(assets: Record<string, DiagramAsset>, id: string): boolean {
  return isPictureAsset(Object.hasOwn(assets, id) ? assets[id] : undefined);
}

/** The fields each kind is written with; any other makes the annotation a newer build's. */
const ANNOTATION_FIELDS: Readonly<Record<DiagramAnnotationKind, ReadonlySet<string>>> = (() => {
  // Every kind can be a mark lifted from a References card (17d).
  const base = ['id', 'kind', 'from', 'to', 'imported'];
  const fields = (...more: string[]) => new Set([...base, ...more]);
  // `behindLook` and `pocket` only as this change's first builds wrote them.
  const fold = ['bend', 'path', 'under', 'behind', 'behindLook', 'pocket', 'constantHead', 'hook'];
  return {
    'valley-arrow': fields(...fold),
    'mountain-arrow': fields(...fold, 'standsOn'),
    // `hook`, a fold-and-unfold arrow's loop over its tip; `tightReturn`, its arc's return drawn beside it;
    // `fromTail`, its stroke started at its tail.
    'fold-unfold-arrow': fields(...fold, 'back', 'tightReturn', 'fromTail'),
    'pleat-arrow': fields('kinks', 'mirrored', 'under', 'behind', 'constantHead'),
    // `fishtail` only as this change's first builds wrote it (`readPushLook`).
    'push-arrow': fields('look', 'fishtail'),
    'white-arrow': fields('path', 'width', 'tail', 'fill', 'under'),
    'repeat-arrow': fields('repeats'),
    'turn-over': fields('axis'),
    rotate: fields('rotate'),
    'valley-line': fields('under', 'behind', 'runsOn'),
    'mountain-line': fields('under', 'behind', 'runsOn'),
    'hidden-line': fields(),
    'uncreased-line': fields(),
    'solid-line': fields('color', 'under', 'behind'),
    label: fields('text', 'color', 'bold', 'halo', 'sizePt', 'offsetPt'),
    circle: fields('under', 'behind', 'radius'),
    'right-angle': fields(),
    callout: fields('text'),
    'angle-mark': fields('other', 'ticks', 'radiusMm', 'hidden'),
    divisions: fields('parts', 'offset', 'mirrored', 'ticks', 'numbered', 'shortDividers'),
    'close-up': fields('radius', 'scale'),
    zoom: fields('radius', 'size', 'angle', 'scale', 'edge', 'anchor'),
    star: fields('fill', 'angle', 'scale'),
    eye: fields('angle', 'scale'),
    oval: fields('size', 'angle'),
    rectangle: fields('size', 'angle'),
    'x-ray': fields('radius', 'anchor', 'depth'),
    shade: fields('points', 'color'),
  };
})();

/** More annotations than a step of this build holds: a newer build's step, not one to cut short. */
function tooManyAnnotations(value: unknown): boolean {
  return Array.isArray(value) && value.length > MAX_STEP_ANNOTATIONS;
}

/**
 * A step's annotations (D8), by the file's three rules: one that does not read
 * is dropped; one of a kind, a field or an enumerated value this build does
 * not know — or a well-formed value past the ranges it reads — is a newer
 * build's, and is carried verbatim. A second annotation with an id already
 * read is dropped.
 */
function readAnnotations(value: unknown, reach: AnnotationReach): DiagramAnnotation[] {
  return readEntries<DiagramAnnotation>(
    value,
    (id, entry) => readAnnotation(id, entry, reach),
    (id, unknown) => ({ id, unknown })
  );
}

/**
 * One annotation: its kind's fields, then the tag a mark lifted from a
 * References card carries (17d) — a state this build does not know is news,
 * told before any damage, as for the rest.
 */
function readAnnotation(
  id: string,
  entry: Record<string, unknown>,
  reach: AnnotationReach
): KnownDiagramAnnotation | typeof NEWER | null {
  const imported = readImported(entry.imported);
  if (imported === NEWER) return NEWER;
  const read = readAnnotationOfKind(id, entry, reach);
  if (read === null || read === NEWER || imported === undefined) return read;
  return imported === null ? null : { ...read, imported };
}

/** A lifted mark's tag (17d): unsaid, the author's; `untouched` or `edited`; another word, a newer build's; anything else, damage. */
function readImported(value: unknown): DiagramImportedMark | undefined | typeof NEWER | null {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') return null;
  return value === 'untouched' || value === 'edited' ? value : NEWER;
}

function readAnnotationOfKind(
  id: string,
  entry: Record<string, unknown>,
  reach: AnnotationReach
): KnownDiagramAnnotation | typeof NEWER | null {
  if (typeof entry.kind !== 'string') return null;
  if (!Object.hasOwn(ANNOTATION_FIELDS, entry.kind)) return NEWER;
  const kind = entry.kind as DiagramAnnotationKind;
  const fields = ANNOTATION_FIELDS[kind];
  if (Object.keys(entry).some((key) => !fields.has(key))) return NEWER;
  const from = readAnnotationPoint(entry.from, reach);
  // A sign's, a label's, an enlarge area's, an eye's, a shape's, an x-ray's or a shade's one place is `from`; `to` is
  // written as it again.
  const to =
    isPointKind(kind) ||
    kind === 'zoom' ||
    kind === 'eye' ||
    isAreaKind(kind) ||
    kind === 'x-ray' ||
    kind === 'shade'
      ? from
      : readAnnotationPoint(entry.to, reach);
  if (from === null || to === null) return null;
  if (from === NEWER || to === NEWER) return NEWER;
  // How deep it goes in the folds, or the ends an older build put behind a flap: news before damage, as for the rest.
  const under = readUnder(entry.under, kind);
  if (under === NEWER || under === null) return under;
  const behind = readBehind(entry.behind, behindEnds(kind));
  if (behind === NEWER || behind === null) return behind;
  // No build writes both.
  if (under && behind) return NEWER;
  // An arrow's head kept its size however short it is: only a kind whose
  // fields name it gets this far with one. Unsaid, it shrinks, as it did.
  const constantHead = readFlag(entry.constantHead);
  if (constantHead === null) return null;
  // A fold-and-unfold arc's return drawn beside it: only that kind's fields name it. Unsaid, it bows wider, as it did.
  const tightReturn = readFlag(entry.tightReturn);
  if (tightReturn === null) return null;
  // A fold arrow drawn hooked: only a kind whose fields name it gets this far with one.
  const hook = readHook(entry.hook);
  if (hook === null || hook === NEWER) return hook;
  // The tip a mountain fold's U stands on: only that kind's fields name it, and
  // only its U stands on one — no build of this one writes it beside anything else.
  const standsOn =
    entry.standsOn === undefined ? undefined : readAnnotationPoint(entry.standsOn, reach);
  if (standsOn === null || standsOn === NEWER) return standsOn;
  if (standsOn && hook !== true) return NEWER;
  // A fold-and-unfold arrow's stroke started at its tail: unsaid, a rim in, as it was.
  const fromTail = readFlag(entry.fromTail);
  if (fromTail === null) return null;
  const annotation: KnownDiagramAnnotation = {
    id,
    kind,
    from,
    to: [to[0], to[1]],
    ...(under ? { under } : {}),
    // This change's first builds left out what was behind an end with a `behindLook` of its own.
    ...(behind && entry.behindLook === 'hidden' ? { under: { ...behind, hidden: true } } : {}),
    ...(behind && entry.behindLook !== 'hidden' ? { behind } : {}),
    ...(constantHead ? { constantHead: true } : {}),
    ...(tightReturn ? { tightReturn: true } : {}),
    ...(hook ? { hook } : {}),
    ...(standsOn ? { standsOn } : {}),
    ...(fromTail ? { fromTail: true } : {}),
  };
  switch (kind) {
    case 'valley-arrow':
    case 'mountain-arrow':
    case 'fold-unfold-arrow': {
      // A shaped arrow first, before an absent bend is filled in: a path is not the default arc.
      if (entry.path !== undefined) {
        // An arc and a path both: no build of this one writes that, but for a hooked arrow shaped by hand, which
        // keeps its side for Reset Shape.
        if (entry.bend !== undefined && !hook) return NEWER;
        const bend = readBend(entry.bend);
        if (bend === null || bend === NEWER) return bend;
        const path = readPath(entry.path, reach);
        if (path === null || path === NEWER) return path;
        const first = path[0]!.at;
        const last = path[path.length - 1]!.at;
        // The arrow's ends are its path's: one that says otherwise does not read.
        if (first[0] !== from[0] || first[1] !== from[1] || last[0] !== to[0] || last[1] !== to[1])
          return null;
        const shaped = { ...annotation, ...(bend !== undefined ? { bend } : {}), path };
        if (entry.back === undefined) return shaped;
        // A fold-and-unfold arrow's return shaped by hand: a path from the tip.
        const back = readPath(entry.back, reach);
        if (back === null || back === NEWER) return back;
        const start = back[0]!.at;
        if (start[0] !== to[0] || start[1] !== to[1]) return null;
        return { ...shaped, back };
      }
      // A return with no path to return along: no build of this one writes that.
      if (entry.back !== undefined) return NEWER;
      if (entry.bend === undefined) {
        const shape = arrowShape(annotation);
        return shape.kind === 'arc' ? { ...annotation, bend: shape.bend } : annotation;
      }
      const bend = readBend(entry.bend);
      if (bend === null || bend === NEWER) return bend;
      return { ...annotation, bend: bend! };
    }
    case 'white-arrow': {
      // Always a path, with its two presets: a value either preset does not
      // know is news, told before any damage, as for a whole annotation.
      const path = entry.path === undefined ? null : readPath(entry.path, reach);
      const width = readPreset(entry.width, WHITE_ARROW_WIDTHS, DEFAULT_WHITE_ARROW.width);
      const tail = readPreset(entry.tail, WHITE_ARROW_TAILS, DEFAULT_WHITE_ARROW.tail);
      const fill = readFill(entry.fill);
      if (path === NEWER || width === NEWER || tail === NEWER || fill === NEWER) return NEWER;
      if (path === null || width === null || tail === null || fill === null) return null;
      // The arrow's ends are its path's: one that says otherwise does not read.
      const first = path[0]!.at;
      const last = path[path.length - 1]!.at;
      if (first[0] !== from[0] || first[1] !== from[1] || last[0] !== to[0] || last[1] !== to[1])
        return null;
      return { ...annotation, path, width, tail, ...(fill !== undefined ? { fill } : {}) };
    }
    case 'label': {
      // Its words, then its options (17b): news before damage, as for the rest.
      const text = readLabelText(entry.text);
      const color = readColor(entry.color);
      const bold = readFlag(entry.bold);
      const halo = readFlag(entry.halo);
      const sizePt = readTextSize(entry.sizePt);
      const offsetPt = readTextOffset(entry.offsetPt);
      if (text === NEWER || color === NEWER || sizePt === NEWER || offsetPt === NEWER) return NEWER;
      if (
        text === null ||
        color === null ||
        bold === null ||
        halo === null ||
        sizePt === null ||
        offsetPt === null
      )
        return null;
      return {
        ...annotation,
        text,
        ...(color !== undefined ? { color } : {}),
        ...(bold ? { bold: true } : {}),
        ...(halo ? { halo: true } : {}),
        ...(sizePt !== undefined ? { sizePt } : {}),
        ...(offsetPt !== undefined ? { offsetPt } : {}),
      };
    }
    // A callout's words are read as a label's: one line, as long as a label may be.
    case 'callout': {
      const text = readLabelText(entry.text);
      return text === null || text === NEWER ? text : { ...annotation, text };
    }
    case 'rotate': {
      const rotate = readRotation(entry.rotate);
      return rotate === null || rotate === NEWER ? rotate : { ...annotation, rotate };
    }
    case 'turn-over': {
      const axis = readAxis(entry.axis);
      return axis === null || axis === NEWER ? axis : { ...annotation, axis };
    }
    case 'right-angle':
      // `to` says which way it opens, from its corner, at any distance: at the corner it opens no way.
      return from[0] === to[0] && from[1] === to[1] ? null : annotation;
    case 'angle-mark': {
      // Its second arm, and its ticks; a count past three is news, told before damage.
      const other = readAnnotationPoint(entry.other, reach);
      const ticks = readTicks(entry.ticks);
      if (other === NEWER || ticks === NEWER) return NEWER;
      if (other === null || ticks === null) return null;
      const radiusMm = entry.radiusMm === undefined ? undefined : finiteNumber(entry.radiusMm);
      if (
        radiusMm === null ||
        (radiusMm !== undefined && radiusMm <= 0) ||
        (entry.hidden !== undefined && entry.hidden !== true)
      )
        return null;
      if (
        radiusMm !== undefined &&
        (radiusMm < ANGLE_RADIUS_MM.min || radiusMm > ANGLE_RADIUS_MM.max)
      )
        return NEWER;
      const mark: KnownDiagramAnnotation = {
        ...annotation,
        other,
        ...(ticks !== undefined ? { ticks } : {}),
        ...(radiusMm !== undefined ? { radiusMm } : {}),
        ...(entry.hidden === true ? { hidden: true } : {}),
      };
      // Arms that make no angle mark none.
      return angleMarkArms(mark) ? mark : null;
    }
    case 'repeat-arrow': {
      // How many times it says its step is repeated; a count past this build's is news.
      const repeats = readRepeats(entry.repeats);
      if (repeats === NEWER || repeats === null) return repeats;
      return { ...annotation, ...(repeats !== undefined ? { repeats } : {}) };
    }
    case 'pleat-arrow': {
      // Its Zs and the side they step to; a count past five is news, told before damage.
      const kinks = readKinks(entry.kinks);
      const mirrored = readMirrored(entry.mirrored);
      if (kinks === NEWER) return NEWER;
      if (kinks === null || mirrored === null) return null;
      return {
        ...annotation,
        ...(kinks !== undefined ? { kinks } : {}),
        ...(mirrored ? { mirrored: true } : {}),
      };
    }
    case 'divisions': {
      // Its parts and its offset, which it must have, its ticks, its side,
      // whether it prints its count and whether its dividers between its ends
      // are short (Revision 3); a value past the ranges this build draws is
      // news, told before damage.
      const parts = readDivisionsParts(entry.parts);
      const offset = readDivisionsOffset(entry.offset);
      const ticks = readTicks(entry.ticks);
      const mirrored = readMirrored(entry.mirrored);
      const numbered = readNumbered(entry.numbered);
      const shortDividers = readFlag(entry.shortDividers);
      if (parts === NEWER || offset === NEWER || ticks === NEWER) return NEWER;
      if (
        parts === null ||
        offset === null ||
        ticks === null ||
        mirrored === null ||
        numbered === null ||
        shortDividers === null
      ) {
        return null;
      }
      return {
        ...annotation,
        parts,
        offset,
        ...(ticks !== undefined ? { ticks } : {}),
        ...(mirrored ? { mirrored: true } : {}),
        ...(numbered ? { numbered: true } : {}),
        ...(shortDividers ? { shortDividers: true } : {}),
      };
    }
    case 'close-up': {
      // Its area's radius, which it must have, and its scale; a value past the
      // ranges this build draws is news, told before damage.
      const radius = readCloseUpRadius(entry.radius, unitsPerFrame(reach));
      const scale = readCloseUpScale(entry.scale);
      if (radius === NEWER || scale === NEWER) return NEWER;
      if (radius === null || scale === null) return null;
      return { ...annotation, radius, ...(scale !== undefined ? { scale } : {}) };
    }
    case 'zoom':
      return readZoomArea(annotation, entry);
    case 'solid-line': {
      // Its colour (17a); unsaid, the style's arrow ink.
      const color = readColor(entry.color);
      if (color === NEWER || color === null) return color;
      return color !== undefined ? { ...annotation, color } : annotation;
    }
    case 'star': {
      // Its fill, as a white arrow's; its scale, as a close-up's, past its
      // range a newer build's — news before damage, as for the rest. Its turn
      // is any number, read within [0, 360); one that does not read is
      // dropped alone, and the star kept upright.
      const fill = readFill(entry.fill);
      const scale = readGlyphScale(entry.scale);
      if (fill === NEWER || scale === NEWER) return NEWER;
      if (fill === null || scale === null) return null;
      const angle = finiteNumber(entry.angle);
      return {
        ...annotation,
        ...(fill !== undefined ? { fill } : {}),
        ...(angle !== null ? { angle: normalizeDegrees(angle) } : {}),
        ...(scale !== undefined ? { scale } : {}),
      };
    }
    case 'eye': {
      // Its scale as a star's, past its range a newer build's; the way it
      // looks any number, read within [0, 360), one that does not read
      // dropped alone, and the eye kept looking right (Revision 3).
      const scale = readGlyphScale(entry.scale);
      if (scale === NEWER || scale === null) return scale;
      const angle = finiteNumber(entry.angle);
      return {
        ...annotation,
        ...(angle !== null ? { angle: normalizeDegrees(angle) } : {}),
        ...(scale !== undefined ? { scale } : {}),
      };
    }
    case 'oval':
    case 'rectangle': {
      // Its size, as an enlarge area's rounded rectangle's: always written —
      // without one it does not read — and past R3-30b's range a newer
      // build's, news before damage. Its turn any number, read within
      // [0, 180) as a half turn draws it the same; one that does not read
      // dropped alone, and the shape kept upright (Revision 3).
      const size = readZoomSize(entry.size, unitsPerFrame(reach));
      if (size === NEWER || size === null) return size;
      const angle = finiteNumber(entry.angle);
      return { ...annotation, size, ...(angle !== null ? { angle: rectangleAngle(angle) } : {}) };
    }
    case 'shade': {
      // Its corners, which it must have, the first at `from`, and its colour;
      // more corners than this build lays, or a corner past reach, is news,
      // told before damage.
      const points = readShadeCorners(entry.points, reach);
      const color = readColor(entry.color);
      if (points === NEWER || color === NEWER) return NEWER;
      if (points === null || color === null) return null;
      const first = points[0]!;
      if (first[0] !== from[0] || first[1] !== from[1]) return null;
      return { ...annotation, points, ...(color !== undefined ? { color } : {}) };
    }
    case 'x-ray': {
      // Its window's radius, as an enlarge circle's is read, and its depth,
      // which it must have — a whole number from one, with no upper bound
      // (Revision 3); a radius past the range this build draws is news, told
      // before damage. Its anchor, a point on the paper, dropped alone when it
      // does not read, and the window counted at its centre.
      const radius = readCloseUpRadius(entry.radius, unitsPerFrame(reach));
      const depth = readDepth(entry.depth);
      if (radius === NEWER) return NEWER;
      if (radius === null || depth === null) return null;
      const anchor = readPaperPoint(entry.anchor);
      return { ...annotation, radius, depth, ...(anchor !== null ? { anchor } : {}) };
    }
    case 'push-arrow': {
      // Lang's fishtail, or unsaid the straight arrow it always was; a sink's
      // push as this change's earlier builds wrote it, the Solid Arrow it is now.
      const look = readPushLook(entry.look, entry.fishtail);
      if (look === NEWER) return NEWER;
      if (look === null) return null;
      if (look === 'solid') return sinkArrowOf(annotation) ?? annotation;
      return look ? { ...annotation, look } : annotation;
    }
    // Nothing beyond the fields every kind has. Each kind is named, so a new
    // one is a compile error here until it says what it reads.
    case 'valley-line':
    case 'mountain-line': {
      // How a line too short to show its pattern runs on past its ends.
      const runsOn = readRunsOn(entry.runsOn);
      if (runsOn === NEWER || runsOn === null) return runsOn;
      return runsOn ? { ...annotation, runsOn } : annotation;
    }
    case 'hidden-line':
    case 'uncreased-line':
      return annotation;
    case 'circle': {
      const radius =
        entry.radius === undefined
          ? undefined
          : readCloseUpRadius(entry.radius, unitsPerFrame(reach));
      if (radius === null || radius === NEWER) return radius;
      return { ...annotation, ...(radius !== undefined ? { radius } : {}) };
    }
  }
}

/** The fields a shaped arrow's node is written with; any other makes the arrow a newer build's. */
const PATH_NODE_FIELDS: ReadonlySet<string> = new Set(['at', 'in', 'out', 'type']);

/**
 * A shaped arrow's path, by the file's rules. Damage: not a list, fewer than
 * two nodes, a node that is not a record, or a point — a node's or a
 * handle's — that is not two numbers. A newer build's: more nodes than this
 * build shapes, a field on a node it has no name for, a `type` other than
 * `corner`, a handle before the tail or after the tip, or a point past
 * reach. News is told before damage, as for a whole annotation. Whether a
 * smooth node's handles are in line is never asked: that is editing's rule.
 */
/**
 * A shade's corners: three or more points, each as an annotation's point is
 * read. More than this build lays is a newer build's, as a corner past reach
 * is; fewer than three close nothing, and do not read.
 */
function readShadeCorners(
  value: unknown,
  reach: AnnotationReach
): [number, number][] | typeof NEWER | null {
  if (!Array.isArray(value) || value.length < MIN_SHADE_CORNERS) return null;
  if (value.length > MAX_SHADE_CORNERS) return NEWER;
  const corners: [number, number][] = [];
  let past = false;
  for (const entry of value) {
    const corner = readAnnotationPoint(entry, reach);
    if (corner === null) return null;
    if (corner === NEWER) past = true;
    else corners.push(corner);
  }
  return past ? NEWER : corners;
}

function readPath(value: unknown, reach: AnnotationReach): DiagramPathNode[] | typeof NEWER | null {
  if (!Array.isArray(value) || value.length < 2) return null;
  if (value.length > MAX_PATH_NODES) return NEWER;
  if (!value.every(isRecord)) return null;
  const last = value.length - 1;
  const newer = value.some(
    (node, index) =>
      Object.keys(node).some((key) => !PATH_NODE_FIELDS.has(key)) ||
      (index === 0 && node.in !== undefined) ||
      (index === last && node.out !== undefined) ||
      (typeof node.type === 'string' && node.type !== 'corner')
  );
  if (newer) return NEWER;
  const nodes: DiagramPathNode[] = [];
  let past = false;
  for (const entry of value) {
    if (entry.type !== undefined && entry.type !== 'corner') return null;
    const at = readAnnotationPoint(entry.at, reach);
    const handles = (['in', 'out'] as const).map((side) =>
      entry[side] === undefined ? undefined : readAnnotationPoint(entry[side], reach)
    );
    if (at === null || handles.includes(null)) return null;
    if (at === NEWER || handles.includes(NEWER)) {
      past = true;
      continue;
    }
    const [inHandle, outHandle] = handles as ([number, number] | undefined)[];
    nodes.push({
      at,
      ...(inHandle ? { in: inHandle } : {}),
      ...(outHandle ? { out: outHandle } : {}),
      ...(entry.type === 'corner' ? { type: 'corner' as const } : {}),
    });
  }
  return past ? NEWER : nodes;
}

/** A mark's or an x-ray's depth: a whole number from one; anything else — unsaid too — damage. */
function readDepth(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : null;
}

/** An angle mark's ticks, or equal divisions': unsaid, one; a whole count past three, a newer build's; anything else, damage. */
function readTicks(value: unknown): DiagramTicks | undefined | typeof NEWER | null {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) return null;
  return value <= 3 ? (value as DiagramTicks) : NEWER;
}

/** A label's or a callout's words: one line, as long as a label may be; longer, a newer build's; not a string, damage. */
function readLabelText(value: unknown): string | typeof NEWER | null {
  if (typeof value !== 'string') return null;
  const text = xmlText(value);
  return text.length > LABEL_KEPT_LENGTH ? NEWER : text;
}

/**
 * A label's Bold or halo (17b), equal divisions' short dividers (Revision 3),
 * or a crease pattern's Flip creases, read as `numbered` is: unsaid or false,
 * no; true, yes; anything else, damage.
 */
function readFlag(value: unknown): boolean | null {
  if (value === undefined) return false;
  return typeof value === 'boolean' ? value : null;
}

/**
 * A fold arrow's bend: unsaid, none; a finite number other than 0 within
 * `MAX_BEND` either way, that bend; a larger one, a newer build's; anything
 * else, damage.
 */
function readBend(value: unknown): number | undefined | typeof NEWER | null {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value) || value === 0) return null;
  return Math.abs(value) > MAX_BEND ? NEWER : value;
}

/**
 * How a fold arrow is hooked: unsaid or no, not; yes, its kind's own hook; a
 * look this build draws (`tip`), that look; any other word, a newer build's;
 * anything else, damage.
 */
function readHook(value: unknown): DiagramFoldArrowHook | undefined | typeof NEWER | null {
  if (value === undefined || value === false) return undefined;
  if (value === true) return true;
  if (typeof value !== 'string') return null;
  return value === 'tip' ? value : NEWER;
}

/**
 * A label's size in pt (17b): unsaid, with the picture; a finite number from
 * 4 to 48, that size; a larger one, a newer build's; anything else, damage.
 */
function readTextSize(value: unknown): number | undefined | typeof NEWER | null {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < TEXT_SIZE_PT.min) return null;
  return value <= TEXT_SIZE_PT.max ? value : NEWER;
}

/**
 * How far a label's words hang off its anchor, in pt (17b): unsaid, centred
 * on it; two finite numbers each within ±200 pt, that offset; one further, a
 * newer build's; anything else, damage.
 */
function readTextOffset(value: unknown): [number, number] | undefined | typeof NEWER | null {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length !== 2) return null;
  const [dx, dy] = value as unknown[];
  if (
    typeof dx !== 'number' ||
    typeof dy !== 'number' ||
    !Number.isFinite(dx) ||
    !Number.isFinite(dy)
  )
    return null;
  return Math.abs(dx) <= TEXT_OFFSET_PT_MAX && Math.abs(dy) <= TEXT_OFFSET_PT_MAX
    ? [dx, dy]
    : NEWER;
}

/**
 * A solid line's colour (17a), or a label's (17b): unsaid, the style's arrow ink; a `#rrggbb`
 * string, that colour; any other string, a newer build's — a named colour, a
 * theme's — and anything else, damage. Read as a white arrow's fill is.
 */
function readColor(value: unknown): string | undefined | typeof NEWER | null {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') return null;
  return isAnnotationColor(value) ? value : NEWER;
}

/**
 * How a push arrow is drawn: unsaid, the straight arrow every push was before
 * the choice; a look this build draws, that look; any other word, a newer
 * build's; anything else, damage. `fishtail: true`, as this change's first
 * builds wrote a fishtail before there was a second look, reads as one, and
 * is never written. `solid`, which this change's earlier builds pushed a sink
 * with before it was the Solid Arrow (owner, 2026-12-17), is told apart for
 * the reader to make that Solid Arrow (`sinkArrowOf`); nothing writes it.
 */
function readPushLook(
  look: unknown,
  fishtail: unknown
): PushArrowLook | 'solid' | undefined | typeof NEWER | null {
  const first = readFlag(fishtail);
  if (first === null) return null;
  if (look === undefined) return first ? 'fishtail' : undefined;
  if (typeof look !== 'string') return null;
  if (look === 'solid') return look;
  return (PUSH_ARROW_LOOKS as readonly string[]).includes(look) ? (look as PushArrowLook) : NEWER;
}

/** A white arrow's fill: unsaid, the page's white; `black`, a solid arrow (15d); another word, a newer build's; anything else, damage. */
function readFill(value: unknown): 'black' | undefined | typeof NEWER | null {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') return null;
  return value === 'black' ? value : NEWER;
}

/**
 * How deep a mark goes in the folds: unsaid or empty, not at all. An end its
 * kind has no Depth at, `hidden` on a kind that is only dotted, or `ownPen` on
 * one that never says, is a newer build's; a Depth that is not a whole number
 * from one, or not a record, is damage.
 */
function readUnder(
  value: unknown,
  kind: DiagramAnnotationKind
): DiagramUnder | undefined | typeof NEWER | null {
  if (value === undefined) return undefined;
  if (!isRecord(value)) return null;
  const ends = depthEnds(kind);
  const known: readonly string[] = [
    ...ends,
    ...(canHideUnder(kind) ? ['hidden'] : []),
    ...(saysOwnPen(kind) ? ['ownPen'] : []),
  ];
  if (Object.keys(value).some((key) => !known.includes(key))) return NEWER;
  const under: DiagramUnder = {};
  for (const end of ends) {
    if (value[end] === undefined) continue;
    const depth = readDepth(value[end]);
    if (depth === null) return null;
    under[end] = depth;
  }
  const [hidden, ownPen] = [readFlag(value.hidden), readFlag(value.ownPen)];
  if (hidden === null || ownPen === null) return null;
  if (under.from === undefined && under.to === undefined) return undefined;
  return {
    ...under,
    ...(hidden ? { hidden: true as const } : {}),
    ...(ownPen ? { ownPen: true as const } : {}),
  };
}

/**
 * The ends of a mark behind a flap (15e): unsaid or empty, none. An end its
 * kind has no name for, or more layers than this build counts, is a newer
 * build's; a count that is not a whole number of layers, or not a record,
 * is damage.
 */
function readBehind(
  value: unknown,
  ends: readonly ('from' | 'to')[]
): DiagramBehind | undefined | typeof NEWER | null {
  if (value === undefined) return undefined;
  if (!isRecord(value)) return null;
  if (Object.keys(value).some((key) => !(ends as readonly string[]).includes(key))) return NEWER;
  const behind: DiagramBehind = {};
  for (const end of ends) {
    const layers = value[end];
    if (layers === undefined) continue;
    if (typeof layers !== 'number' || !Number.isInteger(layers) || layers < 1) return null;
    if (layers > MAX_BEHIND_LAYERS) return NEWER;
    behind[end] = layers;
  }
  return behind.from !== undefined || behind.to !== undefined ? behind : undefined;
}

/** The fields a line's run-on is written with; any other makes the line a newer build's. */
const RUN_ON_FIELDS: ReadonlySet<string> = new Set(['from', 'to', 'first']);

/** The room an end alone gives a line past that end, in its lengths: as far as it needs, for any line longer than a thousandth of the length it must show. */
const AS_FAR_AS_IT_NEEDS = 1000;

/**
 * How a line too short to show its pattern runs on (`DiagramLineRunOn`):
 * unsaid, it does not. Its room past each end, in lengths of the line, and
 * the end it runs on past first, where it has one. A field it has no name
 * for, or a first end that is a word but no end, is a newer build's; a room
 * that is not a length, or no record, is damage. An end alone, as this
 * change's first builds wrote it, runs on past that end as far as it needs,
 * and not past the other.
 */
function readRunsOn(value: unknown): DiagramLineRunOn | undefined | typeof NEWER | null {
  if (value === undefined) return undefined;
  if (value === 'from') return { from: AS_FAR_AS_IT_NEEDS, to: 0 };
  if (value === 'to') return { from: 0, to: AS_FAR_AS_IT_NEEDS };
  if (typeof value === 'string') return NEWER;
  if (!isRecord(value)) return null;
  if (hasNewerKey(value, RUN_ON_FIELDS)) return NEWER;
  const [from, to] = [finiteNumber(value.from), finiteNumber(value.to)];
  if (from === null || to === null || from < 0 || to < 0) return null;
  const { first } = value;
  if (first === undefined) return { from, to };
  if (first === 'from' || first === 'to') return { from, to, first };
  return typeof first === 'string' ? NEWER : null;
}

/**
 * A close-up's area's radius (15f), which it must have: one smaller or
 * larger than this build draws, a newer build's; anything that is not a
 * size — unsaid too — damage. Its largest is the picture's frame's: in an
 * enlarged step's window's units, `perFrame` times as large (`unitsPerFrame`).
 */
function readCloseUpRadius(value: unknown, perFrame = 1): number | typeof NEWER | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  return value < MIN_CLOSE_UP_RADIUS || value > MAX_CLOSE_UP_RADIUS * perFrame ? NEWER : value;
}

/** A close-up's scale (15f): unsaid, twice; one past the range this build draws, a newer build's; anything else, damage. */
function readCloseUpScale(value: unknown): number | undefined | typeof NEWER | null {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  return value < CLOSE_UP_SCALE.min || value > CLOSE_UP_SCALE.max ? NEWER : value;
}

/**
 * A star's or an eye's scale (Revision 3): unsaid, its print size; a positive number,
 * as a close-up's is read, past {@link GLYPH_SCALE} a newer build's; anything
 * else, damage.
 */
function readGlyphScale(value: unknown): number | undefined | typeof NEWER | null {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  return value < GLYPH_SCALE.min || value > GLYPH_SCALE.max ? NEWER : value;
}

/**
 * An enlarge area (Revision 2): a circle's radius, as a close-up's area's is
 * read, or a rounded rectangle's size, exactly one of them — both or neither
 * does not read; its turn, its Size, its Edge and a picked anchor, each
 * unsaid by default. A value past what this build reads is a newer build's,
 * told before damage; a turn, Size, Edge or anchor that does not read is
 * dropped alone, and the area is kept.
 */
function readZoomArea(
  annotation: KnownDiagramAnnotation,
  entry: Record<string, unknown>
): KnownDiagramAnnotation | typeof NEWER | null {
  const radius = entry.radius === undefined ? undefined : readCloseUpRadius(entry.radius);
  const size = entry.size === undefined ? undefined : readZoomSize(entry.size);
  const scale = readCloseUpScale(entry.scale);
  const edge = entry.edge === undefined ? undefined : readPreset(entry.edge, ZOOM_EDGES, 'cut');
  if (radius === NEWER || size === NEWER || scale === NEWER || edge === NEWER) return NEWER;
  if ((radius === undefined) === (size === undefined) || radius === null || size === null)
    return null;
  const angle = finiteNumber(entry.angle);
  const anchor = readPaperPoint(entry.anchor);
  return {
    ...annotation,
    ...(radius !== undefined ? { radius } : {}),
    ...(size !== undefined ? { size } : {}),
    ...(angle !== null ? { angle } : {}),
    ...(scale !== undefined && scale !== null ? { scale } : {}),
    ...(edge !== undefined && edge !== null ? { edge } : {}),
    ...(anchor !== null ? { anchor } : {}),
  };
}

/** How an enlarged step draws its frame, as this build draws it. */
const ZOOM_EDGES: readonly DiagramZoomEdge[] = ['cut', 'whole'];
/** An enlarge area's, or a frame's, shapes, as this build draws them. */
const ZOOM_SHAPES: readonly DiagramZoomShape[] = ['circle', 'rounded'];

/**
 * A rounded rectangle's width and height: two sizes, each from a slip to
 * twice the picture's frame — past that, a newer build's, as a close-up's
 * radius is, `perFrame` times as large in a window's units; anything that is
 * not two sizes, damage.
 */
function readZoomSize(value: unknown, perFrame = 1): [number, number] | typeof NEWER | null {
  if (!Array.isArray(value) || value.length !== 2) return null;
  const [width, height] = value;
  if (
    ![width, height].every((side) => typeof side === 'number' && Number.isFinite(side) && side > 0)
  )
    return null;
  const sides = [width, height] as [number, number];
  return sides.some((side) => side < ZOOM_SIDE.min || side > ZOOM_SIDE.max * perFrame)
    ? NEWER
    : sides;
}

/** A point on the paper, in paper coordinates: two finite numbers, or null. Paper is never past reach. */
function readPaperPoint(value: unknown): [number, number] | null {
  if (!Array.isArray(value) || value.length !== 2) return null;
  const [x, y] = value;
  return typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y)
    ? [x, y]
    : null;
}

/** The fields an enlarged step's `zoom` is written with; any other makes the step a newer build's. */
const STEP_ZOOM_KEYS: ReadonlySet<string> = new Set([
  'from',
  'shape',
  'frame',
  'imprint',
  'scale',
  'edge',
  'areaWas',
]);
/** The fields an outline is written with; an imprint's add its paper point and whether it was picked. */
const OUTLINE_KEYS: ReadonlySet<string> = new Set(['centre', 'radius', 'size', 'angle']);
const IMPRINT_KEYS: ReadonlySet<string> = new Set([...OUTLINE_KEYS, 'on', 'picked']);
/** The fields the area a step was captured from is recorded with (review fix 4). */
const AREA_WAS_KEYS: ReadonlySet<string> = new Set([
  'stepId',
  'outline',
  'anchor',
  'scale',
  'edge',
]);

/**
 * An enlarged step's `zoom` (Revision 2). A field, a shape or an edge this
 * build has no name for, or a value past what it reads, is a newer build's,
 * and makes the step one: locked, written back whole. Anything else that does
 * not read is damage: the zoom is dropped (the step's marks were in its
 * window's units, so they are out of step with the whole picture now).
 */
function readStepZoom(value: unknown): DiagramStepZoom | typeof NEWER | null {
  if (!isRecord(value)) return null;
  if (hasNewerKey(value, STEP_ZOOM_KEYS)) return NEWER;
  const shape =
    typeof value.shape === 'string' ? readPreset(value.shape, ZOOM_SHAPES, 'circle') : null;
  const edge = value.edge === undefined ? undefined : readPreset(value.edge, ZOOM_EDGES, 'cut');
  const scale = readCloseUpScale(value.scale);
  const frame =
    value.frame === undefined ? undefined : readZoomOutline(value.frame, OUTLINE_KEYS, true);
  const imprint =
    value.imprint === undefined ? undefined : readZoomOutline(value.imprint, IMPRINT_KEYS, false);
  const areaWas = readAreaWas(value.areaWas);
  if (
    shape === NEWER ||
    edge === NEWER ||
    scale === NEWER ||
    frame === NEWER ||
    imprint === NEWER ||
    areaWas === NEWER
  ) {
    return NEWER;
  }
  if (typeof value.from !== 'string' || value.from.length === 0) return null;
  if (shape === null || edge === null || scale === null || frame === null || imprint === null)
    return null;
  const outlines = [frame, imprint].filter(
    (outline) => outline !== undefined
  ) as DiagramZoomOutline[];
  // Its outlines are its shape: a circle's a radius, a rectangle's a size.
  if (outlines.some((outline) => (outline.radius !== undefined) !== (shape === 'circle')))
    return null;
  let readImprint: DiagramStepZoom['imprint'];
  if (imprint !== undefined) {
    const raw = value.imprint as Record<string, unknown>;
    const on = readPaperPoint(raw.on);
    if (on === null || (raw.picked !== undefined && raw.picked !== true)) return null;
    readImprint = { ...imprint, on, ...(raw.picked === true ? { picked: true as const } : {}) };
  }
  return {
    from: value.from,
    shape,
    ...(frame !== undefined ? { frame } : {}),
    ...(readImprint !== undefined ? { imprint: readImprint } : {}),
    ...(scale !== undefined ? { scale } : {}),
    ...(edge !== undefined ? { edge } : {}),
    ...(areaWas !== undefined ? { areaWas } : {}),
  };
}

/**
 * The area an enlarged step was captured from, as it was then (review fix
 * 4): its step's id, its outline in that step's picture units, a picked
 * anchor on the paper, and the Size and Edge the capture copied, each
 * unsaid by default as on the area. A field this build has no name for, or
 * a value past what it reads, is a newer build's, as the zoom's own are.
 * Unsaid — a file from before it — or damaged, there is none, and the step
 * is not known to be out of date until its area is edited: the record alone
 * is dropped, never the frame.
 */
function readAreaWas(value: unknown): DiagramZoomAreaWas | undefined | typeof NEWER {
  if (value === undefined || !isRecord(value)) return undefined;
  if (hasNewerKey(value, AREA_WAS_KEYS)) return NEWER;
  const outline = readZoomOutline(value.outline, OUTLINE_KEYS, true);
  const scale = readCloseUpScale(value.scale);
  const edge = value.edge === undefined ? undefined : readPreset(value.edge, ZOOM_EDGES, 'cut');
  if (outline === NEWER || scale === NEWER || edge === NEWER) return NEWER;
  const anchor = value.anchor === undefined ? undefined : readPaperPoint(value.anchor);
  if (
    typeof value.stepId !== 'string' ||
    value.stepId.length === 0 ||
    outline === null ||
    anchor === null
  )
    return undefined;
  if (scale === null || edge === null) return undefined;
  return {
    stepId: value.stepId,
    outline,
    ...(anchor !== undefined ? { anchor } : {}),
    ...(scale !== undefined ? { scale } : {}),
    ...(edge !== undefined ? { edge } : {}),
  };
}

/**
 * A frame's outline, in its step's picture units (`inPicture`, its centre
 * within reach, past which it is a newer build's) or its imprint's on the
 * paper: a centre, exactly one of a radius and a size, each a size, and a
 * turn. A field outside `keys` is a newer build's.
 */
function readZoomOutline(
  value: unknown,
  keys: ReadonlySet<string>,
  inPicture: boolean
): DiagramZoomOutline | typeof NEWER | null {
  if (!isRecord(value)) return null;
  if (hasNewerKey(value, keys)) return NEWER;
  const centre = inPicture ? readAnnotationPoint(value.centre) : readPaperPoint(value.centre);
  if (centre === NEWER) return NEWER;
  const radius = value.radius === undefined ? undefined : finiteNumber(value.radius);
  const size = value.size === undefined ? undefined : readPaperPoint(value.size);
  const angle = value.angle === undefined ? undefined : finiteNumber(value.angle);
  if (centre === null || radius === null || size === null || angle === null) return null;
  if ((radius === undefined) === (size === undefined)) return null;
  if (radius !== undefined && !(radius > 0)) return null;
  if (size !== undefined && !(size[0] > 0 && size[1] > 0)) return null;
  return {
    centre,
    ...(radius !== undefined ? { radius } : {}),
    ...(size !== undefined ? { size } : {}),
    ...(angle !== undefined ? { angle } : {}),
  };
}

/** An enlarged step's `zoom` as written: every optional field only when set, in the order it is read. */
function writeStepZoom(zoom: DiagramStepZoom): Record<string, unknown> {
  const outline = ({ centre, radius, size, angle }: DiagramZoomOutline) => ({
    centre,
    ...(radius !== undefined ? { radius } : {}),
    ...(size !== undefined ? { size } : {}),
    ...(angle !== undefined ? { angle } : {}),
  });
  return {
    from: zoom.from,
    shape: zoom.shape,
    ...(zoom.frame ? { frame: outline(zoom.frame) } : {}),
    ...(zoom.imprint
      ? {
          imprint: {
            ...outline(zoom.imprint),
            on: zoom.imprint.on,
            ...(zoom.imprint.picked ? { picked: true } : {}),
          },
        }
      : {}),
    ...(zoom.scale !== undefined ? { scale: zoom.scale } : {}),
    ...(zoom.edge !== undefined ? { edge: zoom.edge } : {}),
    ...(zoom.areaWas
      ? {
          areaWas: {
            stepId: zoom.areaWas.stepId,
            outline: outline(zoom.areaWas.outline),
            ...(zoom.areaWas.anchor ? { anchor: zoom.areaWas.anchor } : {}),
            ...(zoom.areaWas.scale !== undefined ? { scale: zoom.areaWas.scale } : {}),
            ...(zoom.areaWas.edge !== undefined ? { edge: zoom.areaWas.edge } : {}),
          },
        }
      : {}),
  };
}

/** The fields a step's placement is written with, and its pin's; any other is a newer build's. */
const PLACE_KEYS: ReadonlySet<string> = new Set([...PLACE_OFFSETS, 'scale', 'textWidth']);
const PLACE_SCALE_KEYS: ReadonlySet<string> = new Set(['mmPerUnit', 'frameMm']);

/**
 * A step's hand placement (`implementation-plans/diagram-page-overrides.md`).
 * A field this build has no name for, of the placement or of its pin, keeps
 * the whole record as it came, a newer build's (`placeNewer`): written back
 * verbatim and never applied, the step still editable — placement is how a
 * step is laid out, and a locked step would print with no picture. A field
 * that does not read is dropped alone, as is an offset of none; a placement
 * left with nothing is none. How large a pin may print is the layout's to
 * hold, not the reader's, which does not know the picture's units.
 */
function readStepPlace(value: unknown): Pick<DiagramStep, 'place' | 'placeNewer'> {
  if (!isRecord(value)) return {};
  if (
    hasNewerKey(value, PLACE_KEYS) ||
    (isRecord(value.scale) && hasNewerKey(value.scale, PLACE_SCALE_KEYS))
  ) {
    return { placeNewer: value };
  }
  const place: DiagramStepPlace = {};
  for (const part of PLACE_OFFSETS) {
    const offset = placeOffset(value[part]);
    if (offset) place[part] = offset;
  }
  const scale = placeScale(value.scale);
  if (scale) place.scale = scale;
  const textWidth = placeTextWidth(value.textWidth);
  if (textWidth !== null) place.textWidth = textWidth;
  return Object.keys(place).length > 0 ? { place } : {};
}

/**
 * Whether a flat capture's faces agree with its stored scene: every face the
 * scene draws is one `rings` lists, and — when the step's picture is spread,
 * where a face's drawn places are read from the scene — every named face is
 * drawn whole there once, one ring corner for corner with its own.
 */
function paperFacesFitScene(
  faces: DiagramPaperFaces,
  picture: DiagramScenePicture,
  spread: boolean
): boolean {
  let scene = readScenes.get(picture);
  if (scene === undefined) {
    try {
      scene = JSON.parse(picture.sceneJson);
    } catch {
      return false;
    }
  }
  const items = isRecord(scene) && Array.isArray(scene.items) ? scene.items : [];
  const whole = new Map<number, number | null>();
  for (const item of items) {
    if (!isRecord(item) || item.kind !== 'face' || typeof item.face !== 'number') continue;
    if (!Number.isInteger(item.face) || item.face < 0 || item.face >= faces.rings.length)
      return false;
    if (whole.has(item.face)) continue;
    whole.set(
      item.face,
      Array.isArray(item.rings) && item.rings.length === 1 && Array.isArray(item.rings[0])
        ? item.rings[0].length
        : null
    );
  }
  if (!spread || faces.drawn) return true;
  return faces.rings.every((ring, face) => ring.length === 0 || whole.get(face) === ring.length);
}

/**
 * How many steps the page a step starts holds (`DiagramStep.pageSteps`):
 * unsaid, none — the page fills with the default; a whole number past the
 * most this build lays out, a newer build's; a whole number under one, a
 * number not whole, or anything else, damage, dropped alone.
 */
function readPageSteps(value: unknown): number | undefined | typeof NEWER | null {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < PAGE_STEPS_RANGE.min)
    return null;
  return value <= PAGE_STEPS_RANGE.max ? value : NEWER;
}

/**
 * How many times a repeat arrow says its step is repeated: unsaid, once; a
 * whole count past the most this build draws, a newer build's; anything
 * else, damage.
 */
function readRepeats(value: unknown): number | undefined | typeof NEWER | null {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < REPEAT_COUNT.min)
    return null;
  return value <= REPEAT_COUNT.max ? value : NEWER;
}

/** A pleat arrow's Zs: unsaid, one; a whole count past five, a newer build's; anything else, damage. */
function readKinks(value: unknown): DiagramPleatKinks | undefined | typeof NEWER | null {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) return null;
  return value <= 5 ? (value as DiagramPleatKinks) : NEWER;
}

/**
 * How many parts equal divisions cut their line into, which they must say: a
 * whole number past the most this build draws, a newer build's; fewer than
 * two, not whole, or unsaid, damage.
 */
function readDivisionsParts(value: unknown): number | typeof NEWER | null {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < DIVISIONS_PARTS.min)
    return null;
  return value > DIVISIONS_PARTS.max ? NEWER : value;
}

/**
 * How far equal divisions' line stands off the line they measure, in mm,
 * which they must say: past the furthest this build draws, a newer build's;
 * below none, not a number, or unsaid, damage.
 */
function readDivisionsOffset(value: unknown): number | typeof NEWER | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < DIVISIONS_OFFSET_MM.min)
    return null;
  return value > DIVISIONS_OFFSET_MM.max ? NEWER : value;
}

/** Whether equal divisions print their count: unsaid or false, no; true, yes; anything else, damage. */
function readNumbered(value: unknown): boolean | null {
  if (value === undefined) return false;
  return typeof value === 'boolean' ? value : null;
}

/** Which side a pleat arrow's Zs step to, or equal divisions' line lies: unsaid or false, the right; true, the left; anything else, damage. */
function readMirrored(value: unknown): boolean | null {
  if (value === undefined) return false;
  return typeof value === 'boolean' ? value : null;
}

/** A white arrow's widths and tails, as this build draws them. */
const WHITE_ARROW_WIDTHS: readonly DiagramWhiteArrowWidth[] = ['narrow', 'regular', 'wide'];
const WHITE_ARROW_TAILS: readonly WhiteArrowTail[] = ['pointed', 'square', 'cleft'];

/** One of a set of presets: `fallback` when unsaid, a newer build's when a string this build has no name for. */
function readPreset<T extends string>(
  value: unknown,
  known: readonly T[],
  fallback: T
): T | typeof NEWER | null {
  if (value === undefined) return fallback;
  if (typeof value !== 'string') return null;
  return (known as readonly string[]).includes(value) ? (value as T) : NEWER;
}

/**
 * How far and which way a rotation turns: a quarter clockwise when unsaid.
 * Shared by the glyph and the turn (D22). A preset (`lib/steps/turn`), or an
 * angle — never both. An angle is written `{ degrees, direction }`; the Fold
 * launch build's `amount: 'degrees'` beside it reads the same. It is the
 * author's own as typed (`diagramRotation.ts`) or a Fold rotation's pulled in,
 * so any angle above none and below a whole turn, to a millionth. A build
 * before angles had no name for `degrees`, so it carries an angle's mark or
 * turn whole and locked by the first rule here; a whole turn or more, or
 * finer than a millionth, is news again.
 */
function readRotation(value: unknown): DiagramRotation | typeof NEWER | null {
  if (value === undefined) return DEFAULT_ROTATION;
  if (!isRecord(value)) return null;
  // A field it has no name for is news before a missing one is damage, as for a whole annotation.
  if (Object.keys(value).some((key) => !TURN_ROTATION_KEYS.has(key))) return NEWER;
  if (typeof value.direction !== 'string') return null;
  if (value.degrees === undefined) {
    if (typeof value.amount !== 'string') return null;
    // A preset, or an amount or direction this build has no name for: a newer build's.
    return readTurnRotation(value) ?? NEWER;
  }
  // Both a preset and an angle says two things at once: damage, not news.
  if (value.amount !== undefined && value.amount !== 'degrees') return null;
  const degrees = finiteNumber(value.degrees);
  if (degrees === null || degrees <= 0) return null;
  const direction = TURN_DIRECTIONS.find((known) => known === value.direction);
  if (degrees >= 360 || !isTurnDegreesPrecise(degrees) || !direction) return NEWER;
  return { amount: 'degrees', degrees, direction };
}

/**
 * A rotation as a diagram writes it: a preset as every build has written one,
 * `amount` first, or an angle `{ degrees, direction }` — the shape a build
 * before angles carries whole, rather than Fold's `amount: 'degrees'`.
 */
function writeRotation(rotation: DiagramRotation): Record<string, unknown> {
  return rotation.amount === 'degrees'
    ? { degrees: rotation.degrees, direction: rotation.direction }
    : { amount: rotation.amount, direction: rotation.direction };
}

/** The axis a turn-over turns about: the vertical one, side to side, when unsaid. */
function readAxis(value: unknown): 'vertical' | 'horizontal' | typeof NEWER | null {
  if (value === undefined) return 'vertical';
  if (typeof value !== 'string') return null;
  return value === 'vertical' || value === 'horizontal' ? value : NEWER;
}

/** A turn's fields, by its kind (D22): any other is a newer build's. */
const TURN_FIELDS: Readonly<Record<DiagramTurn['kind'], ReadonlySet<string>>> = {
  'turn-over': new Set(['id', 'kind', 'axis']),
  rotate: new Set(['id', 'kind', 'rotate']),
};

/**
 * One turn between steps (D22). A kind, a field or a value this build does
 * not know is a newer build's; a known one that does not read is left out.
 */
function readTurn(id: string, entry: Record<string, unknown>): DiagramTurn | typeof NEWER | null {
  if (typeof entry.kind !== 'string') return null;
  if (!Object.hasOwn(TURN_FIELDS, entry.kind)) return NEWER;
  const kind = entry.kind as DiagramTurn['kind'];
  if (Object.keys(entry).some((key) => !TURN_FIELDS[kind].has(key))) return NEWER;
  if (kind === 'rotate') {
    const rotate = readRotation(entry.rotate);
    return rotate === null || rotate === NEWER ? rotate : { id, kind, rotate };
  }
  const axis = readAxis(entry.axis);
  return axis === null || axis === NEWER ? axis : { id, kind, axis };
}

/**
 * A point in its step's units — its picture's, or an enlarged step's
 * window's — a newer build's when it reaches past where this build lets one
 * go there (`reach`).
 */
function readAnnotationPoint(
  value: unknown,
  reach: AnnotationReach = PICTURE_REACH
): [number, number] | typeof NEWER | null {
  if (!Array.isArray(value) || value.length !== 2) return null;
  const [x, y] = value;
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y))
    return null;
  return isWithinReach([x, y], reach) ? [x, y] : NEWER;
}

/**
 * The assets table, under its keys. An SVG is sanitized again and a bitmap
 * header-checked, and one that fails is dropped (the steps that showed it
 * become empty). One a newer build wrote — of a kind, or with a field, this
 * build has no name for; an SVG longer, or a bitmap larger, than it keeps; a
 * bitmap in a format it does not read; a step's own pattern longer than it
 * keeps, or damaged ({@link readCpDocumentAsset}) — is carried verbatim, and
 * the steps that name it are carried, locked, with it.
 */
function readAssets(value: unknown, env: () => SanitizeEnv): Record<string, DiagramAsset> {
  if (!isRecord(value)) return {};
  const out: Record<string, DiagramAsset> = {};
  for (const [id, entry] of Object.entries(value)) {
    if (!isRecord(entry) || typeof entry.kind !== 'string') continue;
    const asset = readAsset(id, entry, env);
    if (asset === NEWER) out[id] = { id, unknown: entry };
    else if (asset) out[id] = asset;
  }
  return out;
}

function readAsset(
  id: string,
  entry: Record<string, unknown>,
  env: () => SanitizeEnv
): KnownDiagramAsset | typeof NEWER | null {
  if (!Object.hasOwn(ASSET_KEYS, entry.kind as string)) return NEWER;
  const kind = entry.kind as KnownDiagramAsset['kind'];
  if (hasNewerKey(entry, ASSET_KEYS[kind])) return NEWER;
  switch (kind) {
    case 'svg':
      return readSvgAsset(id, entry, env());
    case 'raster':
      return readRasterAsset(id, entry);
    case 'crease-pattern':
      return readCreasePatternAsset(id, entry);
    case 'cp-document':
      return readCpDocumentAsset(id, entry);
  }
}

/**
 * A crease pattern uploaded for the title block, as a file holds it
 * (`diagram-title-block-final-cp.md`): its name, one line, and its lines as
 * the JSON a link's thumbnail is (`readSheetThumbnail`), every one. Lines a
 * newer build wrote — a role or field this build has no name for, or more
 * than it keeps — make it a newer build's, carried as it came; anything else
 * that does not read is dropped, and the title block's pattern naming it
 * reads as Auto.
 */
function readCreasePatternAsset(
  id: string,
  entry: Record<string, unknown>
): DiagramCreasePatternAsset | typeof NEWER | null {
  const { name, pattern } = entry;
  if (typeof name !== 'string' || typeof pattern !== 'string') return null;
  const parsed = safeJson(pattern);
  if (isNewerSheetThumbnail(parsed)) return NEWER;
  const lines = readSheetThumbnail(parsed);
  if (!lines) return null;
  return {
    id,
    kind: 'crease-pattern',
    name: titleBlockLine(name),
    pattern: lines,
    bytes: pattern.length,
  };
}

function readSvgAsset(
  id: string,
  entry: Record<string, unknown>,
  env: SanitizeEnv
): DiagramSvgAsset | typeof NEWER | null {
  if (typeof entry.svg !== 'string') return null;
  // Longer than this build keeps: a newer build's, carried and never sanitized here.
  if (entry.svg.length > SVG_STORED_MAX_BYTES) return NEWER;
  // The asset's id is its ids' prefix, as at import, which is what makes a
  // load of an untouched file change nothing.
  const result = sanitizeSvg(entry.svg, { idPrefix: id, mode: 'load', env });
  if (!result.ok) return null;
  if (result.svg.length > SVG_STORED_MAX_BYTES) return NEWER;
  return {
    id,
    kind: 'svg',
    svg: result.svg,
    widthPx: result.widthPx,
    heightPx: result.heightPx,
    bytes: result.svg.length,
  };
}

const RASTER_SRC = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/]+={0,2})$/;
/** A bitmap of a format this build does not read: a newer build's. */
const OTHER_RASTER_SRC = /^data:image\/[a-z0-9.+-]+;base64,/i;

/**
 * A bitmap as an upload stored it: a PNG or JPEG data URL whose header agrees
 * with the stored size, at most 2048 px a side. One in another image format,
 * or larger, is a newer build's; anything else is dropped.
 */
function readRasterAsset(
  id: string,
  entry: Record<string, unknown>
): DiagramRasterAsset | typeof NEWER | null {
  const { src, widthPx, heightPx } = entry;
  if (typeof src !== 'string' || typeof widthPx !== 'number' || typeof heightPx !== 'number')
    return null;
  const match = RASTER_SRC.exec(src);
  if (!match) return OTHER_RASTER_SRC.test(src) ? NEWER : null;
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(match[2]), (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
  const size = rasterHeaderSize(bytes, match[1]);
  if (!size || size.width !== widthPx || size.height !== heightPx) return null;
  if (Math.max(size.width, size.height) > EMBEDDED_RASTER_MAX_SIDE) return NEWER;
  return { id, kind: 'raster', src, widthPx, heightPx, bytes: src.length };
}

function readHanStyle(value: unknown): DiagramHanStyle {
  return value === 'sc' || value === 'tc' || value === 'jp' || value === 'kr' ? value : 'sc';
}

function readStyle(value: unknown): DiagramStyle {
  return readDocumentPaperStyle(value, snapshotDiagramStyle(DEFAULT_DIAGRAM_STYLE));
}

function wholeNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
