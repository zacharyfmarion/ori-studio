/**
 * An imported crease pattern made into steps, one for each of its sheets: the
 * sheet is cut out, becomes the step's own pattern, and is pictured folded
 * flat, or as its crease pattern where it does not fold. Nothing is added to
 * the diagram here, and Edit has no part in it.
 */
import { keptPicture, captureStepRequest } from '../../store/workspaceStore/diagramCapture';
import {
  ownedDiagramPattern,
  type OwnedDiagramPattern,
} from '../../store/workspaceStore/diagramPatternSources';
import { useWorkspaceStore } from '../../store/workspaceStore';
import i18n from '../../i18n';
import { boundariesMatch } from '../../cp-workspace/regions/regionReference';
import { sheetRegions } from '../../cp-workspace/sheets/cpSheetRegions';
import { cutSheets } from '../../cp-workspace/sheets/cutSheet';
import { decodeCpGeometryToSnapshot } from '../../engine/oristudioCpGeometry';
import { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import type { Point } from '../../lib/geometry';
import {
  captureStep,
  fixedPicture,
  type CaptureStepResult,
  type CpCaptureRuntime,
} from '../capture/captureFolded';
import { ownedPattern } from '../capture/ownedPattern';
import { createPatternEngine } from '../capture/ownedPatternSession';
import { poseCarryAfter, type PoseCarryLookup, type PoseCarrySource } from '../capture/poseCarry';
import { NEW_LINK_HOLD } from '../capture/stepHold';
import {
  createStep,
  DEFAULT_LAYER_SPREAD,
  type DiagramAsset,
  type DiagramCpRender,
  type DiagramStep,
  type DiagramStyle,
  type KnownDiagramAsset,
} from '../document/diagramDocument';
import { patternRefusal } from '../pattern/commitPattern';
import type { DefoxEntry } from './defoxRenderer.js';
import { geometryBounds } from './geometryBounds';

export interface PreparedCp {
  steps: DiagramStep[];
  /** What its steps name that the diagram does not have yet: their patterns, and pictures kept as bitmaps. */
  assets: KnownDiagramAsset[];
  notices: string[];
  /** The sheets that make no step, and why; `sheet` counts from 1, null when the file has only one. */
  refused: { sheet: number | null; message: string }[];
  /** How many of its steps were posed from the step before them (`poseCarry.ts`). */
  carried: number;
}

export interface CpImportLimits {
  /** Cancel. */
  cancel: AbortSignal;
  /** Finish import now: nothing more is folded. */
  finish: AbortSignal;
  foldTimeoutMs: number;
}

const FOLDED: DiagramCpRender = {
  mode: 'folded-flat',
  side: 'front',
  rotationDeg: 0,
  foldCase: 1,
};
const CREASE_PATTERN: DiagramCpRender = { mode: 'crease-pattern', rotationDeg: 0 };

/** One import's crease patterns, one after another on an engine of its own. */
export class CpImportPreparer {
  private readonly engine = createPatternEngine();
  /** The diagram's assets and the import's own so far: what a pattern is looked for among. */
  private readonly assets: Record<string, DiagramAsset>;
  private readonly style: DiagramStyle;
  private readonly limits: CpImportLimits;

  constructor(
    diagram: { assets: Readonly<Record<string, DiagramAsset>>; style: DiagramStyle },
    limits: CpImportLimits
  ) {
    this.assets = { ...diagram.assets };
    this.style = diagram.style;
    this.limits = limits;
    // Ends whatever the engine is doing, its start included.
    limits.cancel.addEventListener('abort', () => void this.close(), { once: true });
  }

  /** Ends the engine. Never rejects. */
  close(): Promise<void> {
    return this.engine.close();
  }

  /**
   * A file's steps, or the reason there are none. `carry` is the step they
   * land after: each folded step starts where the step before it left the
   * paper, so a sequence imported a crease pattern a step is posed once.
   */
  async prepare(
    text: string,
    name: string,
    carry: PoseCarryLookup | null,
    defox?: Extract<DefoxEntry, { ok: true }>
  ): Promise<PreparedCp> {
    const t = i18n.t;
    const { document, sheets } = await this.read(text, name);
    const { documents, leftOut } = cutSheets(document, sheets);
    if (documents.length === 0) throw new Error(patternRefusal({ status: 'no-sheet' }, t));
    if (defox && documents.length > 1)
      throw new Error(
        t(
          'panels:diagram.import.defoxRegions',
          'This saved view has more than one sheet of paper, so it can’t become a step.'
        )
      );
    const prepared: PreparedCp = { steps: [], assets: [], notices: [], refused: [], carried: 0 };
    if (leftOut > 0)
      prepared.notices.push(
        t('panels:diagram.import.linesOutside', {
          count: leftOut,
          defaultValue_one: '1 line outside the paper was left out.',
          defaultValue_other: '{{count}} lines outside the paper were left out.',
        })
      );
    let previous = carry;
    for (const [at, region] of sheetRegions(sheets).entries()) {
      try {
        const cut = { document: documents[at]!, boundary: region.boundary };
        const step = await this.step(cut, previous, prepared, defox);
        prepared.steps.push(step);
        previous = poseCarryAfter(step);
      } catch (error) {
        if (this.limits.cancel.aborted) throw error;
        const message = errorText(error);
        prepared.refused.push({ sheet: documents.length === 1 ? null : at + 1, message });
      }
    }
    return prepared;
  }

  /** A file as it was drawn, and its sheets. The engine keeps nothing of it. */
  private read(text: string, name: string) {
    return this.timed(async () => {
      const { client } = await this.engine.session();
      const handle = await client.loadCp(text, name);
      try {
        const geometry = await client.documentGeometry(handle);
        geometryBounds(geometry);
        return {
          document: decodeCpGeometryToSnapshot(geometry),
          sheets: new CpSheetIndex(await client.sheetIndex(handle)),
        };
      } finally {
        await client.freeDocument(handle).catch(() => undefined);
      }
    });
  }

  /** The step one sheet makes. Throws the reason when it makes none. */
  private async step(
    cut: { document: OristudioCpDocumentSnapshot; boundary: Point[][] },
    carry: PoseCarryLookup | null,
    prepared: PreparedCp,
    defox?: Extract<DefoxEntry, { ok: true }>
  ): Promise<DiagramStep> {
    const store = { get: useWorkspaceStore.getState, set: useWorkspaceStore.setState };
    const loaded = ownedDiagramPattern(store, { id: '', document: cut.document }, this.engine);
    try {
      const { asset, request } = await this.own(cut, loaded);
      /** The step with its picture made: only now does the import keep the pattern. */
      const made = async ({ source, captured }: Captured): Promise<DiagramStep> => {
        const { picture, asset: bitmap } = await keptPicture(captured, source.render, this.style);
        this.keep(prepared, bitmap ? [asset, bitmap] : [asset]);
        return { ...createStep(), source, picture };
      };

      let importStatus: ImportStatus = 'pending';
      if (!defox && !this.limits.finish.aborted) {
        const from = carry?.status === 'source' ? carry.source : null;
        const folded = await this.fold(loaded, (runtime, stop) =>
          captureStep(runtime, request(FOLDED, from, stop))
        );
        if (folded.status === 'folded') {
          if (folded.result.carried?.status === 'carried') prepared.carried += 1;
          return await made(folded.result);
        }
        importStatus = folded.status;
        prepared.notices.push(folded.why);
      }
      const flat = request(CREASE_PATTERN);
      // A saved view brings its picture, so the paper of this one is not worth building.
      if (defox) delete flat.sheetPaper;
      const drawn = await this.timed(() => captureStep(loaded.runtime(), flat));
      if (drawn.status !== 'captured')
        throw new Error(`The pattern gave no picture (${drawn.status})`);
      if (!defox) return { ...(await made(drawn)), importStatus };
      const picture = fixedPicture(defox.svg);
      this.keep(prepared, [asset]);
      // A saved view is of the folds, so its fingerprint is a fold's.
      const { fingerprint } = asset;
      const render: DiagramCpRender = { mode: 'defox', snapshot: defox.snapshot };
      return { ...createStep(), source: { ...drawn.source, fingerprint, render }, picture };
    } finally {
      await loaded.close();
    }
  }

  /** A cut sheet, loaded, as a pattern a step can own, and what a capture of it is asked. Throws the reason when it cannot be one. */
  private async own(
    { document, boundary }: { document: OristudioCpDocumentSnapshot; boundary: Point[][] },
    loaded: OwnedDiagramPattern
  ) {
    const t = i18n.t;
    const sheets = (await this.timed(() => loaded.sheets()))!;
    const [sheet, ...others] = sheetRegions(sheets);
    if (!sheet || others.length > 0 || !boundariesMatch(sheet.boundary, boundary))
      throw new Error(
        t(
          'panels:diagram.import.sheetChanged',
          'This sheet’s border could not be read on its own, so the sheet was left out.'
        )
      );
    const owned = ownedPattern({ document, sheets }, this.assets);
    if (owned.status !== 'ready') throw new Error(patternRefusal(owned, t));
    const { asset, scope } = owned;
    const pattern: OwnedDiagramPattern = { ...loaded, id: asset.id, document: owned.document };
    const look = { style: this.style, spreadStart: DEFAULT_LAYER_SPREAD };
    const request = (render: DiagramCpRender, carry?: PoseCarrySource | null, stop?: AbortSignal) =>
      captureStepRequest(
        pattern,
        sheets,
        look,
        { scope, render, hold: NEW_LINK_HOLD, carry },
        stop
      );
    return { asset, request };
  }

  /** A fold within its time, or why there is none. Whatever stops one ends the engine's session under it. */
  private async fold(
    pattern: OwnedDiagramPattern,
    capture: (runtime: CpCaptureRuntime, stop: AbortSignal) => Promise<CaptureStepResult>
  ): Promise<{ status: 'folded'; result: Captured } | { status: ImportStatus; why: string }> {
    const t = i18n.t;
    const { cancel, finish, foldTimeoutMs } = this.limits;
    const late = new AbortController();
    const stop = AbortSignal.any([cancel, finish, late.signal]);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await pattern.fold((runtime) => {
        // The limit is the fold's: not of starting an engine or loading the pattern.
        timer = setTimeout(() => late.abort(), foldTimeoutMs);
        return capture(runtime, stop);
      }, stop);
      if (result.status === 'captured' && !result.noLayerOrder) return { status: 'folded', result };
      return {
        status: 'failed',
        why: t(
          'panels:diagram.import.noSolution',
          'No folded state was found; the step keeps its crease pattern.'
        ),
      };
    } catch (error) {
      if (cancel.aborted) throw error;
      if (finish.aborted)
        return {
          status: 'pending',
          why: t(
            'panels:diagram.import.foldDeferred',
            'Folding was left for later; the step keeps its crease pattern.'
          ),
        };
      return {
        status: 'failed',
        // Said apart: a longer limit helps a fold that ran out of time, never one the engine refused.
        why: late.signal.aborted
          ? t(
              'panels:diagram.import.foldTimeout',
              'Folding took longer than the time limit; the step keeps its crease pattern.'
            )
          : t(
              'panels:diagram.import.foldFailed',
              'Folding failed; the step keeps its crease pattern.'
            ),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /** Work that folds nothing, which should take no time: past 30 s the engine is ended, as one that hangs. */
  private async timed<T>(work: () => Promise<T>): Promise<T> {
    const session = await this.engine.session();
    return session.run(work, this.limits.cancel);
  }

  private keep(prepared: PreparedCp, assets: readonly KnownDiagramAsset[]): void {
    for (const asset of assets) {
      if (Object.hasOwn(this.assets, asset.id)) continue;
      this.assets[asset.id] = asset;
      prepared.assets.push(asset);
    }
  }
}

type Captured = Extract<CaptureStepResult, { status: 'captured' }>;
type ImportStatus = NonNullable<DiagramStep['importStatus']>;

/** What went wrong, for the import's list: an engine rejects with an envelope, which is no Error. */
export function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === 'object' && error !== null && 'message' in error
    ? String(error.message)
    : String(error);
}
