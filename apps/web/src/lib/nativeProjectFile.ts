import { designKindRegistry } from '../designKinds';
import { readFoldedFigureCamera } from '../paper3d/folded3dCamera';
import { withFoldedFigureLayerOrders } from '../cp-workspace/folded/foldedFigureLayerOrders';
import { withFoldedFigureSpreads } from '../cp-workspace/folded/foldedFigureSpreads';
import { withHeldSpots } from '../cp-workspace/held/heldFacesFile';
import type { HeldSpotEntry } from '../cp-workspace/held/heldSpots';
import type { FoldArtifacts, FoldDocument } from '../engine/types';
import {
  CREASE_PATTERN_DOCUMENT_ID,
  isReservedDocumentId,
  type NativeDesignDocumentV8,
} from './nativeProjectDesigns';
import { IDENTITY_FOLDED_PLACEMENT } from '../engine/oristudioCpTypes';
import {
  hasPaperStyleOverrides,
  normalizePaperStyleOverrides,
  type PaperStyleOverrides,
} from './paper/paperStyle';
import { legacyPaperStyleOverrides } from './paper/paperStyleMigration';
import { readPaperScene } from './paper/paperSceneValidate';
import type {
  FoldedFigurePlacement,
  FoldedSourceBounds,
  OristudioCpDocumentSnapshot,
  OristudioCpFoldedFigureDisplayStyle,
  OristudioCpFoldedFigureEntry,
  OristudioCpFoldedFigureModel,
  OristudioCpFoldedFigureStatus,
} from '../engine/oristudioCpTypes';
import type { ImportedCreasePatternSource } from './creasePatternImport';
import type { Point } from './geometry';
import { ProjectFileFormatError } from './projectFileError';
import type { CreaseColorMode } from './sampleProject';
import type { OristudioCpSelection, OristudioCpViewportOptions } from './creasePatternViewport';
import {
  importedCpLineage,
  normalizeCpLineage,
  type OristudioCpLineage,
} from './oristudioCpLineage';
import { validateCpImages, type CpImage } from '../cp-workspace/images/cpImage';
import {
  bpDocumentSymmetry,
  defaultBpDocumentSymmetry,
  validateBpDocumentSymmetry,
  type BpDocumentSymmetry,
} from './bpTreeSymmetry';
import {
  validateTextAnnotations,
  type TextAnnotation,
} from '../cp-workspace/annotations/textAnnotation';
import {
  validateCpSuppressionRegions,
  type CpSuppressionRegion,
} from '../cp-workspace/annotations/suppressionRegion';
import { validateInlineSimulations } from '../cp-workspace/inlineSimulation/inlineSimulationFile';
import type { InlineSimulation } from '../cp-workspace/inlineSimulation/inlineSimulation';
import { validateUserCamera } from '../cp-workspace/renderer/camera';
import type { UserCamera } from '../cp-workspace/renderer/camera';
import {
  validateReferencesPlanCache,
  validateReferencesReaderState,
} from '../cp-workspace/references/referencesFile';
import type { ReferencesPlanCacheV1 } from '../cp-workspace/references/referencesPlanCache';
import type { ReferencesReaderStateV1 } from '../cp-workspace/references/referencesReaderState';

export const NATIVE_PROJECT_FORMAT = 'oristudio.project';
export { NATIVE_PROJECT_EXTENSION } from './fileFormats';
export const NATIVE_PROJECT_MIME_TYPE = 'application/vnd.oristudio.project+json';
export const NATIVE_PROJECT_SCHEMA_VERSION = 8;
/**
 * The newest `minimumReaderSchemaVersion` this build can honour. Ahead of the
 * schema version on purpose: a file holding diagrams or fold sequences is still
 * written as schema 8 — nothing else about the format moved — but asks for a
 * newer reader, so an older build refuses it ("update Ori Studio") instead of
 * opening it and deleting the document on its next save. Files without a
 * project document stay readable by every build that read them before. At
 * least every project document's reader ({@link NativeProjectDocumentValues}),
 * or this build refuses its own files.
 *
 * - 9: one diagram, `workspace.diagram`, as builds before the list wrote it.
 * - 10: the list, `workspace.diagrams` (v0.6.0). This build reads both and
 *   writes the list, so a file from before the list is migrated on its next
 *   save.
 * - 11: Fold's sequences, `workspace.foldSequences`. A reader-10 build knows
 *   the diagrams and not the sequences, so it must refuse a file holding them
 *   rather than open it and drop them on its next save. A development build
 *   stamped such a file 10: it still opens here, its sequences and all, and
 *   is stamped 11 on its next save.
 */
export const NATIVE_PROJECT_READER_VERSION = 11;

/**
 * A `minimumReaderSchemaVersion` a build writes: see
 * {@link NativeProjectFileV1.minimumReaderSchemaVersion}.
 */
export type NativeProjectReaderVersion = 1 | 8 | 9 | 10 | 11;

/**
 * The project-level documents a file carries, each under its own key of
 * `workspace`: documents of the project itself rather than of a design or of
 * the crease pattern, so they survive every replacement of either.
 *
 * Carried here, not interpreted: each is written by its own module and read
 * there, leniently, when the project is installed
 * (`store/workspaceStore/projectDocuments.ts`). The reader always sets every
 * key, empty for none; the writers leave a key out when there is none, so a
 * project without the document is written byte for byte as it was before the
 * document existed. A file holding one asks for the reader its slot names.
 */
export interface NativeProjectDocumentValues {
  /**
   * The Diagram workspace's documents, in order, each as
   * `diagram/document/diagramFile.ts` writes it. Reader 10.
   *
   * A list from the first build that wrote one, though a build may show one
   * diagram at a time: it carries every one, so a later build can keep
   * several in a project without older builds deleting all but one. The
   * reader sets `[]` for none, and reads a file from before the list — its
   * one diagram under `workspace.diagram`, reader 9 — as a list of one.
   */
  diagrams: Record<string, unknown>[];
  /**
   * The Fold workspace's sequences, as `fold/document/foldSequenceFile.ts`
   * writes them: an array, each sequence with its own `formatVersion`; `null`
   * for none. Reader 11 — the diagrams hold 10, which v0.6.0 reads without
   * knowing this key.
   */
  foldSequences: Record<string, unknown>[] | null;
}

export type NativeProjectDocumentKey = keyof NativeProjectDocumentValues;

/**
 * What a writer takes for the project documents: each one's value, none by
 * default, and how they were being read. File-level, like `unknownDesigns`:
 * only the writer of the whole file reads them, never a companion.
 */
export interface NativeProjectDocumentsWriteInput extends Partial<NativeProjectDocumentValues> {
  /**
   * The file's `workspace.viewState`, each document's under its own key
   * (`projectDocumentViewState`). Written `{}` when absent, so a project
   * without one is written as before.
   */
  workspaceViewState?: Record<string, unknown>;
}

/** How the file carries one project document. */
interface NativeProjectDocumentSlot<V> {
  /**
   * The oldest reader that keeps it. A build that cannot read the key must
   * refuse the file ("update Ori Studio") rather than open it and delete the
   * document on its next save.
   */
  readerVersion: NativeProjectReaderVersion;
  /**
   * The value carried from whatever the file holds under the key — or, for a
   * document whose key moved, under the key an older build wrote, which
   * `workspace` holds: none for anything malformed.
   */
  carry: (value: unknown, workspace: Record<string, unknown>) => V;
  /** Whether there is one to write; the key is left out otherwise. */
  isPresent: (value: V) => boolean;
}

const PROJECT_DOCUMENT_SLOTS: {
  [K in NativeProjectDocumentKey]: NativeProjectDocumentSlot<NativeProjectDocumentValues[K]>;
} = {
  diagrams: { readerVersion: 10, carry: diagramList, isPresent: (value) => value.length > 0 },
  // Anything but an array is none, and so is an array holding no object: an
  // entry that is not one is no sequence.
  foldSequences: {
    readerVersion: 11,
    carry: (value) => {
      const sequences = Array.isArray(value) ? value.filter(isRecord) : [];
      return sequences.length > 0 ? sequences : null;
    },
    isPresent: (value) => value !== null && value.length > 0,
  },
};

/**
 * The project's diagrams, in order: the list, or — in a file from before the
 * list (reader 9) — its one diagram under `workspace.diagram`, as a list of
 * one. That is the whole migration: the next save writes the list.
 *
 * An entry that is not an object is no diagram. No build writes both keys,
 * since one that reads only `workspace.diagram` refuses a file asking for
 * reader 10; the list wins.
 */
function diagramList(
  value: unknown,
  workspace: Record<string, unknown>
): Record<string, unknown>[] {
  if (Array.isArray(value)) return value.filter(isRecord);
  return isRecord(workspace.diagram) ? [workspace.diagram] : [];
}

const PROJECT_DOCUMENT_KEYS = Object.keys(PROJECT_DOCUMENT_SLOTS) as NativeProjectDocumentKey[];

/** Whether `values` holds a project document under `key` worth writing. */
function holdsProjectDocument<K extends NativeProjectDocumentKey>(
  values: Partial<NativeProjectDocumentValues>,
  key: K
): boolean {
  const value = values[key];
  return value !== undefined && PROJECT_DOCUMENT_SLOTS[key].isPresent(value);
}

/** Every project document a file's `workspace` holds, each as its slot carries none when absent or malformed. */
function readProjectDocumentValues(
  workspace: Record<string, unknown>
): NativeProjectDocumentValues {
  return Object.fromEntries(
    PROJECT_DOCUMENT_KEYS.map((key) => [
      key,
      PROJECT_DOCUMENT_SLOTS[key].carry(workspace[key], workspace),
    ])
  ) as unknown as NativeProjectDocumentValues;
}

/** The project documents to write: only those there are. */
function writtenProjectDocumentValues(
  values: Partial<NativeProjectDocumentValues>
): Partial<NativeProjectDocumentValues> {
  return Object.fromEntries(
    PROJECT_DOCUMENT_KEYS.filter((key) => holdsProjectDocument(values, key)).map((key) => [
      key,
      values[key],
    ])
  );
}

/**
 * The reader a file asks for: `base`, what the rest of it needs, raised to
 * what each project document it holds needs.
 */
function readerVersionWith(
  values: Partial<NativeProjectDocumentValues>,
  base: NativeProjectReaderVersion
): NativeProjectReaderVersion {
  let version = base;
  for (const key of PROJECT_DOCUMENT_KEYS) {
    const needed = PROJECT_DOCUMENT_SLOTS[key].readerVersion;
    if (needed > version && holdsProjectDocument(values, key)) version = needed;
  }
  return version;
}

export type NativeProjectDocumentKind =
  'treemaker-tree' | 'crease-pattern' | 'box-pleat' | 'explori';

/**
 * Which document the workspace was focused on when saved. This is the file's
 * own concept — distinct from the runtime `DocumentMode`/editing-context types —
 * so the format can grow document kinds (e.g. box-pleat) without dragging in the
 * viewport-surface unions.
 */
export type NativeProjectActiveMode = 'tree' | 'crease-pattern' | 'box-pleat';

export interface NativeProjectActor {
  app: 'Ori Studio';
  version: string;
  savedAt: string;
}

export interface NativeProjectSource {
  format: 'osf' | 'tmd' | 'tmd4' | 'tmd5' | 'cp' | 'fold' | 'ori' | 'orh';
  filename: string;
  path: string | null;
}

export interface NativeProjectBaseDocumentV1 {
  id: string;
  kind: NativeProjectDocumentKind;
  title: string;
  source: NativeProjectSource | null;
  extensions: Record<string, unknown>;
}

export interface NativeTreeDocumentV1 extends NativeProjectBaseDocumentV1 {
  kind: 'treemaker-tree';
  tree: {
    format: 'tmd5';
    text: string;
  };
}

export interface NativeCreasePatternDocumentV1 extends NativeProjectBaseDocumentV1 {
  kind: 'crease-pattern';
  creasePattern: {
    engine: 'oristudio-cp';
    document: OristudioCpDocumentSnapshot;
    source: ImportedCreasePatternSource | NativeProjectSource | null;
    foldProjection: FoldDocument | null;
    sourceFold: FoldDocument | null;
    lineage: OristudioCpLineage;
    /**
     * Superset feature (no Oriedita equivalent): reference images placed on the
     * canvas. Persisted only in `.osf`; omitted from every Oriedita export.
     * Added in schema v3; absent in v1/v2 files (migrated to `[]`).
     */
    images: CpImage[];
    /**
     * Superset feature: rich-text boxes placed on the canvas. Persisted only in
     * `.osf` (Oriedita export flattens each to `{x,y,text}`). Added in schema v4;
     * absent in older files (migrated to `[]`).
     */
    textAnnotations: TextAnnotation[];
    /**
     * Superset feature: live simulation windows placed on the canvas. Added in
     * schema v5; absent in older files (migrated to `[]`).
     *
     * Placement and provenance only — the captured fold each window runs is
     * rebuilt on load rather than stored. See
     * `implementation-plans/persist-inline-simulations.md`.
     */
    inlineSimulations: InlineSimulation[];
    /**
     * Superset feature: check-suppression regions placed on the canvas, each
     * with the classes it silences and (when detection made it) an attached
     * `ExactSolveInput`.
     *
     * **Additive, with no schema bump.** A region is absent from every older
     * file and reads back as `[]`, which is exactly what such a file means —
     * nothing suppressed — so an old `.osf` opens unchanged. The reverse
     * direction is the reason the bump would be wrong too: an older build
     * opening this file loses the regions and shows *more* findings than the
     * author saw, which is degraded but not misleading. See
     * `implementation-plans/crease-topology-repair.md`.
     */
    suppressionRegions: CpSuppressionRegion[];
  };
  viewState: {
    creaseColorMode: CreaseColorMode;
    selection: OristudioCpSelection;
    viewport: OristudioCpViewportOptions;
    /**
     * The canvas camera the document was last saved at — centre, zoom, and
     * rotation. Added in schema v7; absent in older files, which open auto-fit
     * as they always did.
     *
     * The view is document state, not a transient way of looking at the
     * document: a rotated canvas is how hex-pleated designs are authored for
     * their whole life, and every object created on that canvas is oriented
     * relative to it. Reopening square would tilt all of them.
     */
    camera: UserCamera | null;
    foldedFigures: OristudioCpFoldedFigureEntry[];
    activeFoldedFigureId: string | null;
    /**
     * The References workspace as the reader left it: the six settings, the
     * mode, the sheet (by its bounds), Landmarks first and the open card (by
     * its line). Null when there was nothing to say, and in every file written
     * before it existed — read as "as the session has it", which is what those
     * files always meant.
     *
     * **Additive, with no schema bump**, like `suppressionRegions`: an older
     * build drops it on read and opens References as it always did. The plan
     * itself is `artifacts.references`. See
     * `implementation-plans/references-persistence.md`.
     */
    references: ReferencesReaderStateV1 | null;
  };
}

export interface NativeBoxPleatDocumentV1 extends NativeProjectBaseDocumentV1 {
  kind: 'box-pleat';
  project: {
    engine: 'oristudio-bp';
    format: 'bps';
    text: string;
  };
  /**
   * Superset feature (no Box Pleating Studio equivalent): which flaps mirror
   * which, whether mirror draw is on, and which fold of the paper the mirror
   * represents. Persisted only in `.osf`; omitted from `.bps`/`.bpz` and every
   * other export. Added in schema v6; absent in older files, which open with
   * {@link ../lib/bpTreeSymmetry.defaultBpDocumentSymmetry}.
   *
   * The mirror *axis* is deliberately not here — it is derived from the sheet on
   * load, so it cannot go stale when the sheet is resized.
   */
  symmetry: BpDocumentSymmetry;
}

export type NativeProjectDocumentV1 =
  NativeTreeDocumentV1 | NativeCreasePatternDocumentV1 | NativeBoxPleatDocumentV1;

export interface NativeProjectFileV1 {
  format: typeof NATIVE_PROJECT_FORMAT;
  schemaVersion: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  /**
   * The oldest reader that can open this file without losing data.
   *
   * `1` for anything a v1–v7 build could read losslessly; `8` once the file
   * holds more than the old format could express; raised to what each project
   * document it holds needs — `10` for diagrams (`9` in files from before the
   * list), `11` for fold sequences (see {@link NATIVE_PROJECT_READER_VERSION}).
   * Declarative only in practice — a v7 build already rejects
   * `schemaVersion: 8` because 8 is not in its enumerated list — but it is what
   * makes the refusal say *why*.
   */
  minimumReaderSchemaVersion: NativeProjectReaderVersion;
  createdBy: NativeProjectActor;
  modifiedBy: NativeProjectActor;
  workspace: {
    id: string;
    title: string;
    /**
     * The design tab that was active. Stored, not derived: v1–v7 inferred it
     * from `activeMode` + document kind, which cannot name one of two designs
     * of the same kind.
     */
    activeDocumentId: string;
    /**
     * Legacy focus hint. Read during migration, where it is the only signal for
     * which design was active; **not written** in v8, where `activeDocumentId`
     * says it directly and a second source of truth would only drift.
     */
    activeMode?: NativeProjectActiveMode;
    /**
     * The design tabs, in tab order, plus at most one crease-pattern document
     * under the reserved id.
     */
    designs: NativeDesignDocumentV8[];
    creasePattern: NativeCreasePatternDocumentV1 | null;
    /**
     * Design documents whose `kind` this build does not recognize.
     *
     * Kept verbatim and re-emitted on save. A file written by a build with a
     * design kind this one lacks opens, shows the tabs it understands, and does
     * not silently destroy the rest on the next save.
     */
    unknownDesigns: unknown[];
    /**
     * How the project's own documents were being read, each under its own
     * key — Fold's reader state under `fold` — carried, not interpreted, like
     * the documents (`store/workspaceStore/projectDocuments.ts`). Written
     * `{}` when there is none.
     */
    viewState: Record<string, unknown>;
    // And a key per project document — the diagrams, the fold sequences — set
    // by the reader, left out by the writers when there is none:
    // `NativeProjectDocumentValues`.
  } & Partial<NativeProjectDocumentValues>;
  artifacts: {
    fold?: {
      documentId: string;
      value: FoldArtifacts;
    };
    /**
     * The References workspace's plans, per sheet, so a reopened project
     * shows the plan the reader read rather than replanning it — a replan can
     * come out different (`implementation-plans/references-persistence.md`).
     *
     * Derived and disposable: an entry whose key no longer matches its sheet is
     * thrown away and the sheet replans; nothing is migrated. An older build's
     * `validateArtifacts` never names it, so it is dropped there harmlessly.
     */
    references?: {
      documentId: string;
      value: ReferencesPlanCacheV1;
    };
  };
  extensions: Record<string, unknown>;
}

export type NativeProjectFileV8 = NativeProjectFileV1;
export type NativeProjectFile = NativeProjectFileV8;

export interface NativeTreeProjectInput {
  title: string;
  filename: string;
  path: string | null;
  tmd5Text: string;
  creasePatternCompanion?: Omit<
    NativeCreasePatternProjectInput,
    'appVersion' | 'filename' | 'path' | 'now'
  > | null;
  appVersion: string;
  now?: Date;
}

/**
 * The project documents (`NativeProjectDocumentsWriteInput`) are file-level
 * like `unknownDesigns` and `fileExtensions`: only
 * {@link createNativeCreasePatternProjectFile} reads them, never a companion.
 * Each defaults to none.
 */
export interface NativeCreasePatternProjectInput extends NativeProjectDocumentsWriteInput {
  title: string;
  filename: string;
  path: string | null;
  document: OristudioCpDocumentSnapshot;
  source: ImportedCreasePatternSource | NativeProjectSource | null;
  foldProjection: FoldDocument | null;
  sourceFold?: FoldDocument | null;
  foldArtifacts: FoldArtifacts | null;
  creaseColorMode: CreaseColorMode;
  selection: OristudioCpSelection;
  viewport: OristudioCpViewportOptions;
  /**
   * Canvas camera to persist (schema v7). Optional so older call sites and
   * tests omit it; written as `null`, which reads back as "auto-fit".
   */
  camera?: UserCamera | null;
  foldedFigures: OristudioCpFoldedFigureEntry[];
  activeFoldedFigureId: string | null;
  lineage: OristudioCpLineage;
  /**
   * Superset feature: reference images placed on the canvas (§ image support).
   * Optional so older call sites (and tests) omit it; written as `[]` when absent.
   */
  images?: CpImage[];
  /** Superset feature: rich-text boxes placed on the canvas (schema v4). */
  textAnnotations?: TextAnnotation[];
  /** Superset feature: inline simulation windows (schema v5). */
  inlineSimulations?: InlineSimulation[];
  /** The References reader's state; written as `null` when absent. */
  referencesReaderState?: ReferencesReaderStateV1 | null;
  /** The References plan cache, written to `artifacts.references` when present. */
  referencesPlanCache?: ReferencesPlanCacheV1 | null;
  /**
   * Superset feature: check-suppression regions. Optional and additive — see
   * {@link NativeCreasePatternDocumentV1}'s field of the same name for why this
   * rides in without a schema bump.
   */
  suppressionRegions?: CpSuppressionRegion[];
  /**
   * Document-level extension bag carried forward from a loaded file. Threading
   * this back on save preserves data written by a *newer* app version across a
   * round-trip through an *older* one (forward-compat). Defaults to `{}`.
   */
  extensions?: Record<string, unknown>;
  /**
   * The sheets' held spots (`cp-workspace/held/heldSpots.ts`), saved in the
   * extensions bag under `oristudio.heldFaces` (`heldFacesFile.ts`); none,
   * the default, writes the bag as it came.
   */
  heldSpots?: readonly HeldSpotEntry[];
  /**
   * Design documents of a kind this build cannot read, carried through verbatim.
   *
   * Same forward-compatibility contract as the design writer's: a project saved
   * by a newer build may hold designs this one has no descriptor for, and
   * dropping them here would delete a user's work on a round trip through an
   * older version. Defaults to `[]`.
   */
  unknownDesigns?: unknown[];
  /** File-level extension bag, carried forward for the same reason. */
  fileExtensions?: Record<string, unknown>;
  appVersion: string;
  now?: Date;
}

export interface NativeBoxPleatProjectInput {
  title: string;
  filename: string;
  path: string | null;
  /** The Box Pleating Studio project serialized as `.bps` JSON text. */
  bps: string;
  /**
   * Superset feature: mirror-draw state (schema v6). Optional so older call
   * sites and tests omit it; written as the default when absent.
   */
  symmetry?: BpDocumentSymmetry;
  /** The crease pattern sent to Edit, bundled so the workspace round-trips. */
  creasePatternCompanion?: Omit<
    NativeCreasePatternProjectInput,
    'appVersion' | 'filename' | 'path' | 'now'
  > | null;
  appVersion: string;
  now?: Date;
}

/**
 * Serialize whatever documents the workspace currently holds into a single
 * native project file. Any combination of a TreeMaker tree, a Box-Pleat design,
 * and a crease pattern may be present; each is emitted only when supplied. This
 * is the multi-document path — the single-kind `createNative*ProjectFile`
 * helpers below are thin wrappers over it.
 */
/** One design tab, ready to write. */
export interface NativeDesignInput {
  /** The tab's id. Round-trips, so tab identity survives a save/open cycle. */
  id: string;
  title: string;
  /** Design kind id — validated against the registry on read. */
  kind: string;
  /** Codec output. */
  text: string;
  /** Dialect label for diagnostics (`tmd5`, `bps`). */
  format: string;
  viewState?: Record<string, unknown>;
  extensions?: Record<string, unknown>;
}

/** The project documents (`NativeProjectDocumentsWriteInput`) each default to none. */
export interface NativeProjectDocumentsInput extends NativeProjectDocumentsWriteInput {
  /** Workspace-level title (usually the active document's title). */
  workspaceTitle: string;
  filename: string;
  path: string | null;
  /** Design tabs, in tab order. */
  designs: NativeDesignInput[];
  /** Which design tab was active. */
  activeDesignId?: string;
  /** Unrecognized design documents carried forward from a loaded file. */
  unknownDesigns?: unknown[];
  creasePattern?: Omit<
    NativeCreasePatternProjectInput,
    'appVersion' | 'filename' | 'path' | 'now'
  > | null;
  /**
   * File-level extension bag carried forward from a loaded project, preserved on
   * save for forward-compat (see the doc-level note on
   * {@link NativeCreasePatternProjectInput.extensions}). Defaults to `{}`.
   */
  extensions?: Record<string, unknown>;
  appVersion: string;
  now?: Date;
}

/**
 * v1–v7 document ids, kept as constants because the legacy migration preserves
 * them **verbatim** as tab ids rather than renumbering to `design-N`.
 *
 * Renumbering would look tidier and would be wrong: the id is the registry key
 * and the `.osf` identity, so rewriting it on open would detach a design from
 * anything that referenced it. It also means tab ids are not always `design-N`,
 * which `nextDesignTabId` handles by taking the tabs already present.
 */
const LEGACY_TREE_DOCUMENT_ID = 'tree';
const LEGACY_BOX_PLEAT_DOCUMENT_ID = 'box-pleat';

export function isNativeProjectFilename(filename: string): boolean {
  return /\.osf$/i.test(filename);
}

/**
 * Write a project file.
 *
 * Designs this build could not read are written back **into `workspace.designs`**,
 * beside the ones it could, rather than left in the `unknownDesigns` field they
 * were parked in.
 *
 * That field is an in-memory distinction — "designs I can open" versus "designs I
 * am only carrying" — and the reader has no use for it: `validateV8` builds
 * `unknownDesigns` by scanning `workspace.designs` for kinds it does not know,
 * and never reads the field itself. Writing them there and only there meant a
 * design survived exactly one save and then vanished, including for the build
 * that *could* read it. Merging here makes the file the union it is supposed to
 * be, and costs nothing for the common case of having none.
 *
 * A project document the file holds none of is left out, as the writers leave
 * it out: the reader sets every key, `null` for none, so a file read and
 * written again would otherwise gain a key for every project document this
 * build knows — and stop being the bytes it was.
 */
export function serializeNativeProjectFile(file: NativeProjectFile): string {
  const workspace = withoutAbsentProjectDocuments(file.workspace);
  const unknown = workspace.unknownDesigns ?? [];
  const written = {
    ...file,
    workspace:
      unknown.length === 0
        ? workspace
        : { ...workspace, designs: [...workspace.designs, ...unknown], unknownDesigns: [] },
  };
  return `${JSON.stringify(written, null, 2)}\n`;
}

/** `workspace` without the project-document keys that hold none, every other key where it was. */
function withoutAbsentProjectDocuments<W extends Partial<NativeProjectDocumentValues>>(
  workspace: W
): W {
  const absent = new Set<string>(
    PROJECT_DOCUMENT_KEYS.filter((key) => key in workspace && !holdsProjectDocument(workspace, key))
  );
  if (absent.size === 0) return workspace;
  return Object.fromEntries(Object.entries(workspace).filter(([key]) => !absent.has(key))) as W;
}

export function parseNativeProjectFile(text: string): NativeProjectFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid Ori Studio project JSON';
    // Malformed JSON is a complete answer; a RangeError ("Invalid string length",
    // heap exhaustion) is not, so that one stays open to the size annotation.
    if (error instanceof SyntaxError) {
      throw new ProjectFileFormatError('project_file_damaged', message, { cause: error });
    }
    throw new Error(message, { cause: error });
  }
  return migrateNativeProjectFile(parsed);
}

export function migrateNativeProjectFile(value: unknown): NativeProjectFile {
  // Nothing here identifies the file as ours, so it is the wrong file rather
  // than a broken one — a JSON array, or someone's .fold renamed to .osf.
  if (!isRecord(value)) {
    throw new ProjectFileFormatError(
      'project_file_unrecognized',
      'Ori Studio project must contain a JSON object'
    );
  }
  if (value.format !== NATIVE_PROJECT_FORMAT) {
    throw new ProjectFileFormatError(
      'project_file_unrecognized',
      'File is not an Ori Studio project'
    );
  }

  const minimumReaderSchemaVersion = numberField(value.minimumReaderSchemaVersion);
  if (
    minimumReaderSchemaVersion !== null &&
    minimumReaderSchemaVersion > NATIVE_PROJECT_READER_VERSION
  ) {
    throw new ProjectFileFormatError(
      'project_file_too_new',
      `Ori Studio project requires reader schema ${minimumReaderSchemaVersion}, but this app supports ${NATIVE_PROJECT_READER_VERSION}`
    );
  }

  const schemaVersion = numberField(value.schemaVersion);
  if (schemaVersion === NATIVE_PROJECT_SCHEMA_VERSION) {
    return validateV8(value);
  }
  if (
    schemaVersion === 1 ||
    schemaVersion === 2 ||
    schemaVersion === 3 ||
    schemaVersion === 4 ||
    schemaVersion === 5 ||
    schemaVersion === 6 ||
    schemaVersion === 7
  ) {
    return migrateLegacyToV8(value);
  }
  if (schemaVersion === null) {
    throw new ProjectFileFormatError(
      'project_file_damaged',
      'Ori Studio project is missing schemaVersion'
    );
  }
  // A version above the newest we know is a file from the future — the one case
  // here the user can act on, by updating. Anything else (0, 2.5, -1) is a file
  // no build ever wrote.
  throw new ProjectFileFormatError(
    schemaVersion > NATIVE_PROJECT_SCHEMA_VERSION ? 'project_file_too_new' : 'project_file_damaged',
    `Unsupported Ori Studio project schemaVersion ${schemaVersion}`
  );
}

/**
 * Serialize a whole workspace: N design tabs in order, plus the one crease
 * pattern the Edit canvas holds.
 *
 * `minimumReaderSchemaVersion` is 8 only when the file actually needs it — more
 * than one design, or a design of a kind the old shape could not name. A file a
 * v1–v7 build could still read losslessly keeps 1, so updating this app does not
 * strand every project a user has.
 */
export function createNativeProjectFile(input: NativeProjectDocumentsInput): NativeProjectFileV8 {
  const actor = actorFromInput(input);
  const designs: NativeDesignDocumentV8[] = input.designs.map((design) => ({
    id: design.id,
    title: design.title.trim() || 'Untitled Design',
    payload: { kind: design.kind, text: design.text, format: design.format },
    viewState: design.viewState ?? {},
    extensions: design.extensions ?? {},
  }));

  const creasePattern = input.creasePattern
    ? createNativeCreasePatternDocument(
        {
          ...input.creasePattern,
          filename: input.filename,
          path: input.path,
          appVersion: input.appVersion,
          now: input.now,
        },
        CREASE_PATTERN_DOCUMENT_ID
      )
    : null;

  const legacyReadable = designs.length <= 1 && (input.unknownDesigns?.length ?? 0) === 0;

  return {
    format: NATIVE_PROJECT_FORMAT,
    schemaVersion: NATIVE_PROJECT_SCHEMA_VERSION,
    minimumReaderSchemaVersion: readerVersionWith(input, legacyReadable ? 1 : 8),
    createdBy: actor,
    modifiedBy: actor,
    workspace: {
      id: 'workspace',
      title: input.workspaceTitle.trim() || 'Untitled',
      activeDocumentId: input.activeDesignId ?? designs[0]?.id ?? CREASE_PATTERN_DOCUMENT_ID,
      designs,
      creasePattern,
      // Re-emitted verbatim so a design kind this build does not know survives a
      // round trip through it.
      unknownDesigns: input.unknownDesigns ?? [],
      ...writtenProjectDocumentValues(input),
      viewState: input.workspaceViewState ?? {},
    },
    artifacts: referencesArtifacts(input.creasePattern?.referencesPlanCache),
    extensions: input.extensions ?? {},
  };
}

export function createNativeTreeProjectFile(input: NativeTreeProjectInput): NativeProjectFileV8 {
  return createNativeProjectFile({
    workspaceTitle: input.title,
    filename: input.filename,
    path: input.path,
    designs: [
      {
        id: LEGACY_TREE_DOCUMENT_ID,
        title: input.title,
        kind: 'treemaker',
        text: input.tmd5Text,
        format: 'tmd5',
      },
    ],
    creasePattern: input.creasePatternCompanion ?? null,
    appVersion: input.appVersion,
    now: input.now,
  });
}

export function createNativeBoxPleatProjectFile(
  input: NativeBoxPleatProjectInput
): NativeProjectFileV8 {
  return createNativeProjectFile({
    workspaceTitle: input.title,
    filename: input.filename,
    path: input.path,
    designs: [
      {
        id: LEGACY_BOX_PLEAT_DOCUMENT_ID,
        title: input.title,
        kind: 'box-pleat',
        text: input.bps,
        format: 'bps',
        viewState: {
          symmetry: bpDocumentSymmetry(input.symmetry ?? defaultBpDocumentSymmetry()),
        },
      },
    ],
    creasePattern: input.creasePatternCompanion ?? null,
    appVersion: input.appVersion,
    now: input.now,
  });
}

export function createNativeCreasePatternProjectFile(
  input: NativeCreasePatternProjectInput
): NativeProjectFileV1 {
  const actor = actorFromInput(input);
  const title = input.title.trim() || input.document.title || 'Untitled CP';
  return {
    format: NATIVE_PROJECT_FORMAT,
    schemaVersion: NATIVE_PROJECT_SCHEMA_VERSION,
    // An unreadable design is exactly the case an older build must refuse, for
    // the same reason the design writer raises the bar: it cannot round-trip
    // what it cannot parse. A project document raises it further, for the same reason.
    minimumReaderSchemaVersion: readerVersionWith(
      input,
      (input.unknownDesigns?.length ?? 0) > 0 ? 8 : 1
    ),
    createdBy: actor,
    modifiedBy: actor,
    workspace: {
      id: 'workspace',
      title,
      activeDocumentId: CREASE_PATTERN_DOCUMENT_ID,
      // A crease pattern is not a design: it holds no design tabs at all. Designs
      // of a kind this build cannot read are a different matter — they are not
      // "no designs", they are designs it must not touch — so they ride through.
      designs: [],
      creasePattern: createNativeCreasePatternDocument(input, CREASE_PATTERN_DOCUMENT_ID),
      unknownDesigns: input.unknownDesigns ?? [],
      ...writtenProjectDocumentValues(input),
      viewState: input.workspaceViewState ?? {},
    },
    artifacts: {
      ...(input.foldArtifacts && input.foldProjection
        ? {
            fold: {
              documentId: 'crease-pattern',
              value: input.foldArtifacts,
            },
          }
        : {}),
      ...referencesArtifacts(input.referencesPlanCache),
    },
    extensions: input.fileExtensions ?? {},
  };
}

/** The References plan cache as the file's artifact, or nothing when there is none. */
function referencesArtifacts(
  cache: ReferencesPlanCacheV1 | null | undefined
): Pick<NativeProjectFileV1['artifacts'], 'references'> {
  return cache ? { references: { documentId: CREASE_PATTERN_DOCUMENT_ID, value: cache } } : {};
}

function createNativeCreasePatternDocument(
  input: NativeCreasePatternProjectInput,
  id: string
): NativeCreasePatternDocumentV1 {
  const title = input.title.trim() || input.document.title || 'Untitled CP';
  return {
    id,
    kind: 'crease-pattern',
    title,
    source: sourceFromFilename(input.filename, input.path),
    creasePattern: {
      engine: 'oristudio-cp',
      document: input.document,
      source: input.source,
      foldProjection: input.foldProjection,
      sourceFold: input.sourceFold ?? null,
      lineage: input.lineage,
      images: input.images ?? [],
      textAnnotations: input.textAnnotations ?? [],
      inlineSimulations: input.inlineSimulations ?? [],
      suppressionRegions: input.suppressionRegions ?? [],
    },
    viewState: {
      creaseColorMode: input.creaseColorMode,
      selection: input.selection,
      viewport: input.viewport,
      camera: input.camera ?? null,
      foldedFigures: nativeFoldedFigures(input.foldedFigures),
      activeFoldedFigureId: activeFoldedFigureId(input.foldedFigures, input.activeFoldedFigureId),
      references: input.referencesReaderState ?? null,
    },
    // Preserve any extension bag carried forward from a loaded file rather than
    // clobbering it with `{}` — keeps forward-compat data written by a newer app
    // version across a round-trip through this one. The figures' layer orders
    // and spreads, and the sheets' held spots, are saved in it, and only when
    // there are any: a bag is otherwise written as it came.
    extensions: withFoldedFigureSpreads(
      withFoldedFigureLayerOrders(
        withHeldSpots(input.extensions ?? {}, input.heldSpots ?? []),
        input.foldedFigures
      ),
      input.foldedFigures
    ),
  };
}

function nativeFoldedFigures(
  entries: OristudioCpFoldedFigureEntry[]
): OristudioCpFoldedFigureEntry[] {
  // A layer order is saved in the extensions bag, never on the figure, set or
  // not: a figure is written as it was before layer orders existed. So is a
  // detached one held on the figure for review: the bag's `detached` list keeps it.
  // So are a spread and the scene a reopened figure draws it from.
  return entries.map(
    ({
      layerOrder: _savedInTheBag,
      detachedLayerOrder: _keptInTheBag,
      spread: _spreadInTheBag,
      spreadScene: _sceneInTheBag,
      ...entry
    }) => ({
      ...entry,
      handle: null,
      status: entry.status === 'loading' ? 'stale' : entry.status,
      // Written even when empty: the key's presence is what tells the reader a
      // style-aware build wrote this figure, so it follows the app style rather
      // than having its (mirrored, effective) model colours read back as pins.
      appearance: entry.appearance ?? {},
    })
  );
}

function activeFoldedFigureId(
  entries: OristudioCpFoldedFigureEntry[],
  activeId: string | null
): string | null {
  return activeId && entries.some((entry) => entry.id === activeId) ? activeId : null;
}

function validateFoldedFigures(value: unknown): OristudioCpFoldedFigureEntry[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry, index) => validateFoldedFigure(entry, index));
}

/**
 * Read one folded figure back.
 *
 * **This function is the drop.** The writer spreads `...entry`, so anything on a
 * figure is written; this builds an explicit literal, so anything *not named
 * here* silently vanishes on the way back in with no type error to show for it.
 * `contradiction` was lost that way for months. A field added to
 * `OristudioCpFoldedFigureEntry` has to be added here too, and the round-trip
 * test in `nativeProjectFile.test.ts` is what says so.
 *
 * `layerOrder`, `spread` and `spreadScene` alone are not named, on purpose:
 * they are saved in the crease pattern's extensions bag, and attached at
 * install (`linkFoldedFigureLayerOrders`, `linkFoldedFigureSpreads`), for the
 * reason this function exists.
 */
function validateFoldedFigure(value: unknown, index: number): OristudioCpFoldedFigureEntry {
  const entry = recordField(value, `document.viewState.foldedFigures[${index}]`);
  const snapshot = isRecord(entry.snapshot)
    ? (entry.snapshot as unknown as OristudioCpFoldedFigureEntry['snapshot'])
    : null;
  const folded3d = isRecord(entry.folded3d)
    ? (entry.folded3d as unknown as OristudioCpFoldedFigureEntry['folded3d'])
    : null;
  const heldAt = foldedFigureHeldAt(entry);
  return {
    id: stringField(entry.id, `document.viewState.foldedFigures[${index}].id`),
    title: stringField(entry.title, `document.viewState.foldedFigures[${index}].title`),
    handle: null,
    sourceKind: foldedFigureSourceKind(entry.sourceKind, folded3d != null),
    sourceCpRevision: numberField(entry.sourceCpRevision),
    startingFaceId: numberField(entry.startingFaceId),
    // How its face was chosen; absent on a figure saved before held faces,
    // which keeps its face, and written only when present, so its bytes do too.
    ...(heldAt !== undefined ? { heldAt } : {}),
    displayStyle:
      foldedFigureDisplayStyle(entry.displayStyle) ??
      foldedFigureDisplayStyle(snapshot?.display_style) ??
      'Paper5',
    status: foldedFigureStatus(entry.status),
    // Exactly one of the two is the witness of what kind of figure this is, and
    // both being set is a state the rest of the app has no branch for. A file
    // holding both is damaged rather than ambiguous, so the flat one — the older
    // field, and the one a 3D figure never writes — loses.
    snapshot: folded3d != null ? null : snapshot,
    folded3d,
    renderSnapshot: isRecord(entry.renderSnapshot)
      ? (entry.renderSnapshot as unknown as OristudioCpFoldedFigureEntry['renderSnapshot'])
      : null,
    // A 3D figure's stored picture. Absent on a flat figure and on every file
    // written before scenes existed — those draw from `renderSnapshot` instead
    // (D1's additive rule: the schema version does not move).
    scene: readPaperScene(entry.scene),
    placement: foldedFigurePlacement(entry),
    // The viewpoint the stored picture was taken at. It cannot be *applied* on
    // load — re-projecting needs the render model, which is deliberately not
    // persisted — but it is what a refold restores, so losing it would silently
    // move the figure the first time it is refolded.
    camera: readFoldedFigureCamera(entry.camera),
    // The frame the figure draws inside. Persisted rather than recomputed for
    // the same reason as the camera — it comes from the render model, which is
    // not persisted — and a figure that lost it would fall back to the
    // projection's own bounds and start resizing as it turns again.
    frameRadius: positiveNumber(entry.frameRadius),
    sourceBounds: foldedSourceBoundsField(entry.sourceBounds),
    sourceFingerprint: typeof entry.sourceFingerprint === 'string' ? entry.sourceFingerprint : null,
    sourceLineIds: Array.isArray(entry.sourceLineIds)
      ? entry.sourceLineIds.filter((id): id is number => typeof id === 'number')
      : [],
    // Falls back to the folded set rather than to empty: a file written before
    // this field existed still has one honest answer for "which creases was this
    // scoped to", and an empty list would silently disable "simulate instead".
    sourceScopedLineIds: Array.isArray(entry.sourceScopedLineIds)
      ? entry.sourceScopedLineIds.filter((id): id is number => typeof id === 'number')
      : Array.isArray(entry.sourceLineIds)
        ? entry.sourceLineIds.filter((id): id is number => typeof id === 'number')
        : [],
    error: typeof entry.error === 'string' ? entry.error : null,
    contradiction: isRecord(entry.contradiction)
      ? (entry.contradiction as unknown as OristudioCpFoldedFigureEntry['contradiction'])
      : null,
    appearance: foldedFigureAppearance(entry, folded3d?.model ?? snapshot?.model),
  };
}

/**
 * A figure's `heldAt` (`implementation-plans/hold-still-face.md`, build
 * decision 5): the picked spot its face was resolved from, null for the
 * middle of the paper, or undefined — absent, or a value that is neither,
 * which reads as a figure saved before held faces, whose face is kept: the
 * one reading that never turns a figure.
 */
function foldedFigureHeldAt(entry: Record<string, unknown>): Point | null | undefined {
  const value = entry.heldAt;
  if (value === null) return null;
  if (!isRecord(value)) return undefined;
  const { x, y } = value;
  return typeof x === 'number' && Number.isFinite(x) && typeof y === 'number' && Number.isFinite(y)
    ? { x, y }
    : undefined;
}

/**
 * The style fields pinned on a figure.
 *
 * A file that carries the key was written by a build that knows the style, and
 * the record is read field by field (unknown keys and malformed values
 * dropped) — empty means "follows the app style", which is why the writer
 * always emits it. A file without the key predates the style: its figure's
 * model colours were the only appearance it had, so each one that differs from
 * Oriedita's default becomes a pin (D1 in the plan), and a figure with the
 * default colours follows. A 3D figure keeps its model under `folded3d`.
 */
function foldedFigureAppearance(
  entry: Record<string, unknown>,
  model: OristudioCpFoldedFigureModel | undefined
): PaperStyleOverrides | undefined {
  if ('appearance' in entry) {
    const overrides = normalizePaperStyleOverrides(entry.appearance);
    return hasPaperStyleOverrides(overrides) ? overrides : undefined;
  }
  return legacyPaperStyleOverrides(model);
}

/**
 * A folded figure's source region, absent in files written before provenance
 * was tracked. Such a figure simply offers no refold — see
 * `lib/foldedFigureStaleness.ts` — so a missing or malformed box is null rather
 * than an error.
 */
function foldedSourceBoundsField(value: unknown): FoldedSourceBounds | null {
  if (!isRecord(value)) return null;
  const minX = finiteNumber(value.minX);
  const minY = finiteNumber(value.minY);
  const maxX = finiteNumber(value.maxX);
  const maxY = finiteNumber(value.maxY);
  if (minX === null || minY === null || maxX === null || maxY === null) return null;
  return { minX, minY, maxX, maxY };
}

/**
 * A folded figure's display placement, tolerating both shapes we have written:
 * the current `placement` record, and the pre-placement `displayOffset` point,
 * which is exactly an identity placement carrying that offset.
 */
function foldedFigurePlacement(entry: Record<string, unknown>): FoldedFigurePlacement {
  const placement = isRecord(entry.placement) ? entry.placement : null;
  if (placement) {
    return {
      offset: pointField(placement.offset) ?? { x: 0, y: 0 },
      scale: positiveNumber(placement.scale) ?? 1,
      rotation: finiteNumber(placement.rotation) ?? 0,
    };
  }
  const legacyOffset = pointField(entry.displayOffset);
  return legacyOffset ? { offset: legacyOffset, scale: 1, rotation: 0 } : IDENTITY_FOLDED_PLACEMENT;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * The kernel document, with any geometry it could not load dropped.
 *
 * A coordinate that was NaN or infinite in memory is written as JSON `null`,
 * and the kernel rejects `null` for `f64` — so one such crease used to make the
 * whole file unopenable ("invalid type: unit value, expected f64"). Nothing is
 * lost by dropping it: an element without a position was never drawn and can
 * never be picked. The one way such a crease is known to have arisen — a
 * four-point Copy or Move with a coincident source pair — is refused by the
 * kernel now; this is the reader's half, for files written before that.
 *
 * Only the carriers of bare coordinates are filtered. Everything else in the
 * document is handed to the kernel as it was, which is still its validator.
 */
function creasePatternDocumentField(
  document: Record<string, unknown>
): OristudioCpDocumentSnapshot {
  const creasePattern = isRecord(document.crease_pattern) ? document.crease_pattern : null;
  if (!creasePattern) return document as unknown as OristudioCpDocumentSnapshot;
  const keepIf = (key: string, valid: (entry: Record<string, unknown>) => boolean) => {
    const entries = creasePattern[key];
    return Array.isArray(entries)
      ? entries.filter((entry) => isRecord(entry) && valid(entry))
      : entries;
  };
  const finitePoint = (value: unknown) => pointField(value) !== null;
  const finiteSegment = (entry: Record<string, unknown>) =>
    finitePoint(entry.a) && finitePoint(entry.b);
  return {
    ...document,
    crease_pattern: {
      ...creasePattern,
      line_segments: keepIf('line_segments', finiteSegment),
      aux_line_segments: keepIf('aux_line_segments', finiteSegment),
      points: keepIf('points', finitePoint),
      circles: keepIf('circles', (entry) => finitePoint(entry) && finiteNumber(entry.r) !== null),
    },
  } as unknown as OristudioCpDocumentSnapshot;
}

/** A scale must be finite and > 0, else the figure would collapse or invert. */
function positiveNumber(value: unknown): number | null {
  const number = finiteNumber(value);
  return number !== null && number > 0 ? number : null;
}

function foldedFigureStatus(value: unknown): OristudioCpFoldedFigureStatus {
  if (value === 'ready' || value === 'stale' || value === 'loading' || value === 'error') {
    return value === 'loading' ? 'stale' : value;
  }
  // Anything else — including the retired `'unsupported'` a much older build
  // could in principle have written — reads as stale, which is the safe answer:
  // it offers a refold rather than claiming the figure is current.
  return 'stale';
}

/**
 * Where a stored figure came from.
 *
 * **Unknown is `'unknown'`, not `'generated-from-current-cp'`.** The old
 * fallback was the one value that makes a figure look refoldable from the
 * document's live creases, so a figure written by a newer build with a kind this
 * one has never heard of would be offered a Refold — through whichever folder
 * this build happens to have. `'unknown'` fails the
 * `isFoldedFromCurrentCpSourceKind` test instead, so the figure draws from its
 * stored picture and offers nothing it cannot do.
 *
 * `hasFolded3d` repairs the one case this build can be sure about: a file
 * written before `'generated-3d'` existed, carrying a 3D snapshot under the flat
 * kind. The witness on the entry outranks the label beside it.
 */
function foldedFigureSourceKind(
  value: unknown,
  hasFolded3d: boolean
): OristudioCpFoldedFigureEntry['sourceKind'] {
  if (hasFolded3d) return 'generated-3d';
  if (
    value === 'generated-from-current-cp' ||
    // Kept even with no `folded3d` beside it, which means the file went through
    // a reader that did not know the field and dropped it. The kind is still
    // true about where the figure came from, and it is what keeps Refold on the
    // menu — the only way to get the 3D state back.
    value === 'generated-3d' ||
    value === 'imported-folded-form' ||
    value === 'imported-preserved-frame'
  ) {
    return value;
  }
  // Absent, rather than unrecognised: every file written before provenance was
  // tracked has no kind at all, and those figures really were folded from the
  // document.
  return value === undefined || value === null ? 'generated-from-current-cp' : 'unknown';
}

function foldedFigureDisplayStyle(value: unknown): OristudioCpFoldedFigureDisplayStyle | null {
  if (
    value === 'None0' ||
    value === 'Development1' ||
    value === 'Wire2' ||
    value === 'Transparent3' ||
    value === 'Development4' ||
    value === 'Paper5'
  ) {
    return value;
  }
  return null;
}

/**
 * The design tab a file opens on, or null when it holds only a crease pattern.
 *
 * Replaces `activeNativeDocument`, which resolved the active document by *kind*
 * — a question that has no answer once a file can hold two designs of the same
 * kind. v8 stores the id.
 */
export function activeNativeDesign(file: NativeProjectFile): NativeDesignDocumentV8 | null {
  const { designs, activeDocumentId } = file.workspace;
  return designs.find((design) => design.id === activeDocumentId) ?? designs[0] ?? null;
}

function actorFromInput(input: { appVersion: string; now?: Date }): NativeProjectActor {
  return {
    app: 'Ori Studio',
    version: input.appVersion,
    savedAt: (input.now ?? new Date()).toISOString(),
  };
}

function sourceFromFilename(filename: string, path: string | null): NativeProjectSource | null {
  const format = extensionFormat(filename);
  if (!format) return null;
  return {
    format,
    filename,
    path,
  };
}

function extensionFormat(filename: string): NativeProjectSource['format'] | null {
  const extension = filename.split('.').pop()?.toLowerCase();
  if (
    extension === 'osf' ||
    extension === 'tmd' ||
    extension === 'tmd4' ||
    extension === 'tmd5' ||
    extension === 'cp' ||
    extension === 'fold' ||
    extension === 'ori' ||
    extension === 'orh'
  ) {
    return extension;
  }
  return null;
}

/**
 * Read a v8 file.
 *
 * Design documents are validated generically — id, title, and a `{kind, text,
 * format}` payload — with `kind` matched against the design-kind registry. One
 * unrecognized kind does not fail the file: it is preserved verbatim in
 * `unknownDesigns` and re-emitted on save, so a project written by a build with
 * a design kind this one lacks survives a round trip through it.
 */
function validateV8(value: Record<string, unknown>): NativeProjectFileV8 {
  const workspace = recordField(value.workspace, 'workspace');
  const knownKinds = new Set(designKindRegistry().ids as string[]);

  const designs: NativeDesignDocumentV8[] = [];
  const unknownDesigns: unknown[] = [];
  for (const entry of arrayField(workspace.designs, 'workspace.designs')) {
    const document = recordField(entry, 'workspace.designs[]');
    const payload = recordField(document.payload, 'design.payload');
    const kind = stringField(payload.kind, 'design.payload.kind');
    if (!knownKinds.has(kind)) {
      unknownDesigns.push(entry);
      continue;
    }
    const id = stringField(document.id, 'design.id');
    if (isReservedDocumentId(id)) {
      throw new ProjectFileFormatError(
        'project_file_damaged',
        `Design document may not use the reserved id ${JSON.stringify(id)}`
      );
    }
    designs.push({
      id,
      title: stringField(document.title, 'design.title'),
      payload: {
        kind,
        text: stringField(payload.text, 'design.payload.text'),
        format: typeof payload.format === 'string' ? payload.format : 'unknown',
      },
      // Drop-on-malformed, like the crease pattern's viewport and camera: a
      // corrupt pane layout must open with a default layout, never fail the file.
      viewState: isRecord(document.viewState) ? document.viewState : {},
      extensions: isRecord(document.extensions) ? document.extensions : {},
    });
  }

  const creasePattern =
    workspace.creasePattern === null || workspace.creasePattern === undefined
      ? null
      : (validateDocumentV1(workspace.creasePattern) as NativeCreasePatternDocumentV1);

  const activeDocumentId = stringField(workspace.activeDocumentId, 'workspace.activeDocumentId');
  // Carried, not interpreted: each project document's own module reads it
  // leniently when the project is installed.
  const documents = readProjectDocumentValues(workspace);

  return {
    format: NATIVE_PROJECT_FORMAT,
    schemaVersion: NATIVE_PROJECT_SCHEMA_VERSION,
    minimumReaderSchemaVersion: readerVersionWith(
      documents,
      designs.length > 1 || unknownDesigns.length > 0 ? 8 : 1
    ),
    createdBy: validateActor(recordField(value.createdBy, 'createdBy')),
    modifiedBy: validateActor(recordField(value.modifiedBy, 'modifiedBy')),
    workspace: {
      id: stringField(workspace.id, 'workspace.id'),
      title: stringField(workspace.title, 'workspace.title'),
      // Falls back rather than throwing: an active id naming a design this build
      // could not read is a legitimate consequence of `unknownDesigns`, not
      // corruption.
      activeDocumentId: designs.some((design) => design.id === activeDocumentId)
        ? activeDocumentId
        : (designs[0]?.id ?? CREASE_PATTERN_DOCUMENT_ID),
      designs,
      creasePattern,
      unknownDesigns,
      ...documents,
      viewState: isRecord(workspace.viewState) ? workspace.viewState : {},
    },
    artifacts: validateArtifacts(value.artifacts),
    extensions: isRecord(value.extensions) ? value.extensions : {},
  };
}

/**
 * Read a v1–v7 file and lift it into the v8 shape.
 *
 * Document ids migrate **verbatim** — a legacy tree becomes a tab with id
 * `tree`, a box-pleat design a tab with id `box-pleat`. Renumbering them to
 * `design-N` would look tidier and would detach each design from the identity
 * anything else recorded for it.
 */
function migrateLegacyToV8(value: Record<string, unknown>): NativeProjectFileV8 {
  const legacy = validateV1(value);
  const documents = legacy.workspace.documents ?? [];

  const designs: NativeDesignDocumentV8[] = [];
  for (const document of documents) {
    if (document.kind === 'treemaker-tree') {
      designs.push({
        id: document.id,
        title: document.title,
        payload: { kind: 'treemaker', text: document.tree.text, format: document.tree.format },
        viewState: {},
        extensions: document.extensions,
      });
    } else if (document.kind === 'box-pleat') {
      designs.push({
        id: document.id,
        title: document.title,
        payload: {
          kind: 'box-pleat',
          text: document.project.text,
          format: document.project.format,
        },
        // The mirror-draw state was a top-level field on the legacy document;
        // in v8 it rides the design's own view state.
        viewState: { symmetry: document.symmetry },
        extensions: document.extensions,
      });
    }
  }

  const creasePattern =
    (documents.find((document) => document.kind === 'crease-pattern') as
      NativeCreasePatternDocumentV1 | undefined) ?? null;

  // `activeMode` is the only signal a legacy file carries for which design was
  // active, which is why it is still read here and no longer written.
  const activeKind = legacy.workspace.activeMode === 'box-pleat' ? 'box-pleat' : 'treemaker';
  const active = designs.find((design) => design.payload.kind === activeKind) ?? designs[0] ?? null;

  return {
    ...legacy,
    schemaVersion: NATIVE_PROJECT_SCHEMA_VERSION,
    minimumReaderSchemaVersion: 1,
    workspace: {
      id: legacy.workspace.id,
      title: legacy.workspace.title,
      activeDocumentId: active?.id ?? CREASE_PATTERN_DOCUMENT_ID,
      designs,
      creasePattern,
      unknownDesigns: [],
      // A legacy file predates every project document.
      ...readProjectDocumentValues({}),
      viewState: legacy.workspace.viewState,
    },
  };
}

interface LegacyWorkspaceFile extends Omit<NativeProjectFileV8, 'workspace'> {
  workspace: {
    id: string;
    title: string;
    activeDocumentId: string;
    activeMode: NativeProjectActiveMode;
    documents: NativeProjectDocumentV1[];
    viewState: Record<string, unknown>;
  };
}

function validateV1(value: Record<string, unknown>): LegacyWorkspaceFile {
  const workspace = recordField(value.workspace, 'workspace');
  const documents = arrayField(workspace.documents, 'workspace.documents').map(validateDocumentV1);
  const activeDocumentId = stringField(workspace.activeDocumentId, 'workspace.activeDocumentId');
  const activeMode = stringField(workspace.activeMode, 'workspace.activeMode');
  if (activeMode !== 'tree' && activeMode !== 'crease-pattern' && activeMode !== 'box-pleat') {
    throw new ProjectFileFormatError(
      'project_file_damaged',
      `Unsupported Ori Studio activeMode ${JSON.stringify(activeMode)}`
    );
  }
  if (!documents.some((document) => document.id === activeDocumentId)) {
    throw new ProjectFileFormatError(
      'project_file_damaged',
      'Ori Studio project activeDocumentId does not match a document'
    );
  }

  return {
    format: NATIVE_PROJECT_FORMAT,
    schemaVersion: NATIVE_PROJECT_SCHEMA_VERSION,
    minimumReaderSchemaVersion: 1,
    createdBy: validateActor(recordField(value.createdBy, 'createdBy')),
    modifiedBy: validateActor(recordField(value.modifiedBy, 'modifiedBy')),
    workspace: {
      id: stringField(workspace.id, 'workspace.id'),
      title: stringField(workspace.title, 'workspace.title'),
      activeDocumentId,
      activeMode,
      documents,
      viewState: isRecord(workspace.viewState) ? workspace.viewState : {},
    },
    artifacts: validateArtifacts(value.artifacts),
    extensions: isRecord(value.extensions) ? value.extensions : {},
  } as LegacyWorkspaceFile;
}

function validateDocumentV1(value: unknown): NativeProjectDocumentV1 {
  const document = recordField(value, 'workspace.documents[]');
  const id = stringField(document.id, 'document.id');
  const title = stringField(document.title, 'document.title');
  const kind = stringField(document.kind, 'document.kind');
  const source = validateSource(document.source);
  const extensions = isRecord(document.extensions) ? document.extensions : {};

  if (kind === 'treemaker-tree') {
    const tree = recordField(document.tree, 'document.tree');
    const format = stringField(tree.format, 'document.tree.format');
    if (format !== 'tmd5') {
      throw new ProjectFileFormatError(
        'project_file_damaged',
        `Unsupported tree document format ${format}`
      );
    }
    return {
      id,
      kind,
      title,
      source,
      tree: {
        format: 'tmd5',
        text: stringField(tree.text, 'document.tree.text'),
      },
      extensions,
    };
  }

  if (kind === 'crease-pattern') {
    const creasePattern = recordField(document.creasePattern, 'document.creasePattern');
    const engine = stringField(creasePattern.engine, 'document.creasePattern.engine');
    if (engine !== 'oristudio-cp') {
      throw new ProjectFileFormatError(
        'project_file_damaged',
        `Unsupported crease-pattern engine ${JSON.stringify(engine)}`
      );
    }
    const viewState = isRecord(document.viewState) ? document.viewState : {};
    const foldedFigures = validateFoldedFigures(viewState.foldedFigures);
    return {
      id,
      kind,
      title,
      source,
      creasePattern: {
        engine,
        document: creasePatternDocumentField(
          recordField(creasePattern.document, 'document.creasePattern.document')
        ),
        source:
          validateSource(creasePattern.source) ?? validateImportedSource(creasePattern.source),
        foldProjection: isRecord(creasePattern.foldProjection)
          ? (creasePattern.foldProjection as unknown as FoldDocument)
          : null,
        sourceFold: isRecord(creasePattern.sourceFold)
          ? (creasePattern.sourceFold as unknown as FoldDocument)
          : null,
        lineage: isRecord(creasePattern.lineage)
          ? normalizeCpLineage(creasePattern.lineage)
          : importedCpLineage(),
        // Absent in v1/v2 files → []. Invalid entries are dropped, not thrown.
        images: validateCpImages(creasePattern.images),
        // Absent before schema v4 → []. Invalid entries are dropped, not thrown.
        textAnnotations: validateTextAnnotations(creasePattern.textAnnotations),
        inlineSimulations: validateInlineSimulations(creasePattern.inlineSimulations),
        // Absent in every file written before regions existed → [], i.e.
        // nothing suppressed, which is what those files mean.
        suppressionRegions: validateCpSuppressionRegions(creasePattern.suppressionRegions),
      },
      viewState: {
        creaseColorMode:
          viewState.creaseColorMode === 'agrh' || viewState.creaseColorMode === 'mvf'
            ? viewState.creaseColorMode
            : 'mvf',
        selection: isRecord(viewState.selection)
          ? (viewState.selection as unknown as OristudioCpSelection)
          : {
              lines: [],
              points: [],
              circles: [],
              texts: [],
              faces: [],
            },
        viewport: isRecord(viewState.viewport)
          ? (viewState.viewport as unknown as OristudioCpViewportOptions)
          : ({} as OristudioCpViewportOptions),
        // Absent before schema v7 → null, i.e. auto-fit. A malformed camera is
        // dropped rather than thrown, like every other viewState field.
        camera: validateUserCamera(viewState.camera),
        foldedFigures,
        activeFoldedFigureId: activeFoldedFigureId(
          foldedFigures,
          typeof viewState.activeFoldedFigureId === 'string' ? viewState.activeFoldedFigureId : null
        ),
        // Absent before it existed → null; malformed → null. Never fails the file.
        references: validateReferencesReaderState(viewState.references),
      },
      extensions,
    };
  }

  if (kind === 'box-pleat') {
    const project = recordField(document.project, 'document.project');
    const engine = stringField(project.engine, 'document.project.engine');
    if (engine !== 'oristudio-bp') {
      throw new ProjectFileFormatError(
        'project_file_damaged',
        `Unsupported box-pleat engine ${JSON.stringify(engine)}`
      );
    }
    const format = stringField(project.format, 'document.project.format');
    if (format !== 'bps') {
      throw new ProjectFileFormatError(
        'project_file_damaged',
        `Unsupported box-pleat project format ${format}`
      );
    }
    return {
      id,
      kind,
      title,
      source,
      project: {
        engine,
        format: 'bps',
        text: stringField(project.text, 'document.project.text'),
      },
      symmetry: validateBpDocumentSymmetry(document.symmetry) ?? defaultBpDocumentSymmetry(),
      extensions,
    };
  }

  throw new ProjectFileFormatError(
    'project_file_damaged',
    `Unsupported Ori Studio document kind ${JSON.stringify(kind)}`
  );
}

function validateActor(value: Record<string, unknown>): NativeProjectActor {
  return {
    app: 'Ori Studio',
    version: stringField(value.version, 'actor.version'),
    savedAt: stringField(value.savedAt, 'actor.savedAt'),
  };
}

function validateSource(value: unknown): NativeProjectSource | null {
  if (value === null || value === undefined || !isRecord(value)) return null;
  const format = value.format;
  if (
    format !== 'osf' &&
    format !== 'tmd' &&
    format !== 'tmd4' &&
    format !== 'tmd5' &&
    format !== 'cp' &&
    format !== 'fold' &&
    format !== 'ori' &&
    format !== 'orh'
  ) {
    return null;
  }
  return {
    format,
    filename: stringField(value.filename, 'source.filename'),
    path: typeof value.path === 'string' ? value.path : null,
  };
}

function validateImportedSource(value: unknown): ImportedCreasePatternSource | null {
  if (value === null || value === undefined || !isRecord(value)) return null;
  const format = value.format;
  if (format !== 'cp' && format !== 'fold' && format !== 'ori' && format !== 'orh') return null;
  return {
    format,
    filename: stringField(value.filename, 'source.filename'),
    path: typeof value.path === 'string' ? value.path : null,
  };
}

function validateArtifacts(value: unknown): NativeProjectFileV1['artifacts'] {
  if (!isRecord(value)) return {};
  const fold = isRecord(value.fold) ? value.fold : null;
  return {
    ...(fold
      ? {
          fold: {
            documentId: stringField(fold.documentId, 'artifacts.fold.documentId'),
            value: recordField(fold.value, 'artifacts.fold.value') as unknown as FoldArtifacts,
          },
        }
      : {}),
    ...validateReferencesArtifact(value.references),
  };
}

/**
 * The References plan cache, dropped rather than thrown when malformed: it is
 * derived data, and the worst a lost one costs is a replan.
 */
function validateReferencesArtifact(
  value: unknown
): Pick<NativeProjectFileV1['artifacts'], 'references'> {
  if (!isRecord(value) || typeof value.documentId !== 'string') return {};
  const cache = validateReferencesPlanCache(value.value);
  return cache ? { references: { documentId: value.documentId, value: cache } } : {};
}

function recordField(value: unknown, field: string): Record<string, unknown> {
  if (isRecord(value)) return value;
  throw new ProjectFileFormatError(
    'project_file_damaged',
    `Ori Studio project field ${field} must be an object`
  );
}

function arrayField(value: unknown, field: string): unknown[] {
  if (Array.isArray(value)) return value;
  throw new ProjectFileFormatError(
    'project_file_damaged',
    `Ori Studio project field ${field} must be an array`
  );
}

function stringField(value: unknown, field: string): string {
  if (typeof value === 'string') return value;
  throw new ProjectFileFormatError(
    'project_file_damaged',
    `Ori Studio project field ${field} must be a string`
  );
}

function numberField(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function pointField(value: unknown): Point | null {
  if (!isRecord(value)) return null;
  const x = numberField(value.x);
  const y = numberField(value.y);
  return x === null || y === null ? null : { x, y };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
