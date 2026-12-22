/**
 * A step captured again the way Refresh captures it, and the 3D window check
 * on what an unspread 3D step folds into. Test-only.
 *
 * The request is the one `runDiagramCapture` builds: the step's scope and
 * render, what it remembers of its creases (`knownCreasesOf`), the diagram's
 * style, the sheet's paper and the spread a flat fold starts with. What this
 * Phase cannot capture headless is skipped and says so; it never passes.
 */
import type { PaperScene } from '@treemaker/origami-simulator';
import { resolveFoldRoute } from '../../cp-workspace/folded/foldRoute';
import { folded3dMesh } from '../../paper3d/folded3dMesh';
import { folded3dPaperScene, folded3dSceneCamera } from '../../paper3d/folded3dScene';
import {
  WINDOW_PARITY_BOX,
  compareWithWindow,
} from '../../paper3d/folded3dWindowParity.testSupport';
import { captureModel, captureStep, type CaptureStepResult } from '../capture/captureFolded';
import { chooseStepCreases, knownCreasesOf } from '../capture/captureCreases';
import {
  spreadStartsFor,
  type DiagramCpSource,
  type DiagramDocument,
  type DiagramStep,
} from '../document/diagramDocument';
import { diagramPaperStyle } from '../pictures/diagramPaperStyle';
import { stepDiagramStyle } from '../pictures/stepDiagramStyle';
import type { SanitizeEnv } from '../upload/svgSanitize';
import { sha256 } from './datasetCorpus';
import { CORPUS_HELD_SPOTS, stepStartingFace } from './datasetHold';
import type { LoadedPattern } from './datasetKernel';
import type { CaptureRecord, WindowRecord } from './datasetResults';
import { orderFreeDigest, sceneCounts } from './sceneCompare';

/** The app's capture limits (prepare and clip workers, 12 s each) are not run here; a step over this is not compared exactly. */
export const TIMING_SENSITIVE_MS = 10_000;

/** Why this Phase does not capture a step headless, or null when it does. */
export function captureSkipReason(step: DiagramStep): string | null {
  if (step.unknown) return "locked: a newer build's step";
  const source = step.source;
  if (!source) return 'an empty step';
  if (source.kind === 'fold-step') return 'a Fold-linked step (Phase 2)';
  if (source.kind === 'references-step') return 'a References card, which is never refreshed';
  if (source.kind !== 'cp') return `a ${source.kind} step`;
  if (source.layerOrder) return 'a layer-order record (Phase 2)';
  const { render } = source;
  if (
    render.mode === 'folded-3d' &&
    render.spread?.kind === 'spatial' &&
    render.spread.amount > 0
  ) {
    return 'a spatial spread (Phase 2)';
  }
  if (render.mode === 'simulated' && render.foldPercent === 0)
    return 'Simulated at 0%, which needs the simulator (Phase 2)';
  return null;
}

export interface Captured {
  record: CaptureRecord;
  /** What Refresh would store as the step's new source; set when captured. */
  source?: DiagramCpSource;
  scene?: PaperScene;
}

function notCaptured(
  result: Exclude<CaptureStepResult, { status: 'captured' }>,
  ms: number
): CaptureRecord {
  const detail =
    result.status === 'refused'
      ? JSON.stringify(result.refusal)
      : result.status === 'layer-order-lost'
        ? result.cause
        : undefined;
  return { outcome: 'not-captured', status: result.status, ...(detail ? { detail } : {}), ms };
}

/**
 * Captures `step` on `pattern`, as Refresh would. `source` stands in for the
 * step's own, as the aux probe's refreshed link does.
 */
export async function captureForRefresh(
  pattern: LoadedPattern,
  diagram: DiagramDocument,
  step: DiagramStep,
  options: { env?: SanitizeEnv; source?: DiagramCpSource } = {}
): Promise<{ result: CaptureStepResult | null; error?: string; ms: number }> {
  const source = options.source ?? (step.source as DiagramCpSource);
  const started = performance.now();
  try {
    const result = await captureStep(pattern.runtime, {
      document: pattern.document,
      sheets: pattern.sheets,
      scope: source.scope,
      ...(source.pattern === undefined ? {} : { pattern: source.pattern }),
      known: knownCreasesOf(source),
      render: source.render,
      // In the step's own light when it has one, as Refresh captures it (D5).
      style: stepDiagramStyle(diagram.style, step),
      sheetPaper: pattern.sheetPaper,
      spreadStart: spreadStartsFor(diagram, step.id).any,
      // As Refresh holds it (`followSheetHold`, written out: `datasetHold.ts`), on a corpus file with no picked
      // spot: a step captured before held faces keeps face 1. A capture older than held faces ignores both.
      hold: { follow: 'sheet', held: source.held },
      heldSpots: CORPUS_HELD_SPOTS,
      ...(options.env ? { env: options.env } : {}),
    });
    return { result, ms: Math.round(performance.now() - started) };
  } catch (error) {
    return {
      result: null,
      error: error instanceof Error ? error.message : String(error),
      ms: Math.round(performance.now() - started),
    };
  }
}

/** A step's capture as the results record it; `write` stores its scene and returns where. */
export async function captureRecord(
  pattern: LoadedPattern,
  diagram: DiagramDocument,
  step: DiagramStep,
  write: (sceneJson: string) => string,
  env?: SanitizeEnv
): Promise<Captured> {
  const skip = captureSkipReason(step);
  if (skip) return { record: { outcome: 'skipped', reason: skip } };
  const { result, error, ms } = await captureForRefresh(pattern, diagram, step, env ? { env } : {});
  if (!result) return { record: { outcome: 'threw', error: error ?? 'unknown error', ms } };
  if (result.status !== 'captured') return { record: notCaptured(result, ms) };
  const { captured } = result;
  if (captured.kind === 'over-budget') {
    return {
      record: { outcome: 'over-budget', spreadFailed: captured.spreadFailed === true, ms },
      source: result.source,
    };
  }
  const { picture } = captured;
  if (picture.kind !== 'scene') {
    return {
      record: {
        outcome: 'not-captured',
        status: 'captured',
        detail: `a ${picture.kind} picture, not compared in Phase 1`,
        ms,
      },
      source: result.source,
    };
  }
  const scene = JSON.parse(picture.sceneJson) as PaperScene;
  return {
    record: {
      outcome: 'captured',
      key: picture.key,
      paperFacesSha256: sha256(JSON.stringify(picture.paperFaces ?? null)),
      sourceSha256: sha256(JSON.stringify(result.source)),
      fingerprint: result.source.fingerprint ?? 'none',
      orderFreeSha256: orderFreeDigest(scene),
      counts: sceneCounts(scene),
      spreadFailed: picture.spreadFailed === true,
      noLayerOrder: result.noLayerOrder,
      ms,
      timingSensitive: ms > TIMING_SENSITIVE_MS,
      scene: write(picture.sceneJson),
    },
    source: result.source,
    scene,
  };
}

/**
 * The 3D window check on an unspread 3D step: its fold, its own aux lines and
 * camera, the scene built for the window's box and compared with the
 * window's draw passes. Null for a step that does not fold in 3D now.
 */
export async function windowCheck(
  pattern: LoadedPattern,
  diagram: DiagramDocument,
  step: DiagramStep
): Promise<WindowRecord | null> {
  const source = step.source;
  if (source?.kind !== 'cp' || source.render.mode !== 'folded-3d') return null;
  // A spatial spread at 0 is drawn unspread (`settledFolded3dFigureScene`).
  if (source.render.spread && source.render.spread.amount > 0) return null;
  const choice = chooseStepCreases(
    pattern.document,
    source.scope,
    pattern.sheets,
    knownCreasesOf(source)
  );
  if (choice.status !== 'found') return null;
  const route = resolveFoldRoute(pattern.document, choice.creases.foldLineIds);
  if (route.kind !== 'spatial') return null;
  // From the face the step holds, as Pose folds it; a 3D fold older than held faces ignores it, and holds face 1.
  const face = await stepStartingFace(pattern.runtime, route.lineIds, source.held, choice.creases);
  const folded = await pattern.runtime.fold3d(
    route.lineIds,
    captureModel(pattern.document, 'front'),
    face
  );
  if (folded.status !== 'placed') return null;
  try {
    const aux = await pattern.runtime.aux3d(folded.handle);
    const built = folded3dMesh(folded.render, aux ?? undefined);
    if (built.kind !== 'mesh') return null;
    const camera = folded3dSceneCamera(source.render.camera, built.mesh, WINDOW_PARITY_BOX);
    const scene = folded3dPaperScene(built.mesh, folded.render, camera, {
      style: diagramPaperStyle(stepDiagramStyle(diagram.style, step)),
      markHidden: true,
      tolerances: folded.snapshot.diagnostics.tolerances,
      displayStyle: 'Paper5',
    });
    const result = compareWithWindow(built.mesh, scene, camera);
    return {
      painted: result.painted,
      paper: result.paper,
      missingInk: result.missingInk,
      strayInk: result.spuriousInkByRole,
      strayLines: result.linesWithSpuriousInk,
    };
  } finally {
    await pattern.runtime.free(folded.handle);
  }
}
