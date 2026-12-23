/**
 * The diagram corpus on steps that own their pattern: told and captured from
 * it, whatever crease pattern the project has, or none.
 */
import '../../layer-spread/captureWorker.testSupport';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { wasmAvailable } from '../../cp-workspace/sheets/sheetsWasmTestSupport';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import {
  DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
  emptyOristudioCpSelection,
} from '../../lib/creasePatternViewport';
import {
  createNativeCreasePatternProjectFile,
  createNativeProjectFile,
  serializeNativeProjectFile,
} from '../../lib/nativeProjectFile';
import { importedCpLineage } from '../../lib/oristudioCpLineage';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { diagramPatternTarget } from '../../store/workspaceStore/diagramPatternStep';
import { HALVED, RAISED } from '../capture/inProcessWorkers.testSupport';
import {
  insertSteps,
  isCpDocumentAsset,
  isStep,
  renderToShowAs,
  type DiagramCpDocumentAsset,
  type DiagramCpSource,
  type DiagramDocument,
  type DiagramStep,
} from '../document/diagramDocument';
import { writeDiagram } from '../document/diagramFile';
import { commitPattern } from '../pattern/commitPattern';
import { runCase } from './datasetCase';
import { sha256 } from './datasetCorpus';
import { cpKernel, freePattern, loadPattern } from './datasetKernel';
import { ResultsWriter } from './datasetResults';

describe.skipIf(!wasmAvailable)('the diagram corpus, on a step that owns its pattern', () => {
  let dir = '';
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'diagram-corpus-own-'));
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  /** A diagram of one step that owns `drawing`, landed as the pattern editor lands one. */
  async function owned(drawing: OristudioCpDocumentSnapshot): Promise<DiagramDocument> {
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    const pattern = await loadPattern(drawing);
    const { document, sheets } = pattern;
    const draft = {
      document,
      sheets,
      changed: true,
      withKernel: <T>(work: (kernel: ReturnType<typeof cpKernel>) => T) => work(cpKernel()),
    };
    const landed = await commitPattern(
      draft as Parameters<typeof commitPattern>[0],
      new AbortController().signal,
      diagramPatternTarget(useWorkspaceStore.getState()),
      'crease-pattern'
    );
    expect(landed).toEqual({ status: 'committed' });
    await freePattern(pattern);
    return useWorkspaceStore.getState().diagram!;
  }

  /** The case's steps, run from a file of `diagram` beside `project`'s crease pattern. */
  async function steps(diagram: DiagramDocument, project: OristudioCpDocumentSnapshot | null) {
    const written = { diagrams: [writeDiagram(diagram)], appVersion: '0', path: null };
    const text = serializeNativeProjectFile(
      project
        ? createNativeCreasePatternProjectFile({
            ...written,
            title: 'Own',
            filename: 'own.osf',
            document: project,
            source: null,
            foldProjection: null,
            foldArtifacts: null,
            creaseColorMode: 'mvf',
            selection: emptyOristudioCpSelection(),
            viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
            foldedFigures: [],
            activeFoldedFigureId: null,
            lineage: importedCpLineage(),
          })
        : createNativeProjectFile({
            ...written,
            workspaceTitle: 'Own',
            filename: 'own.osf',
            designs: [],
          })
    );
    writeFileSync(join(dir, 'own.osf'), text);
    const result = await runCase(
      dir,
      {
        slug: 'own',
        file: 'own.osf',
        sha256: sha256(text),
        bytes: text.length,
        run: 'default',
        tags: [],
        expectedLocked: [],
        knownStatuses: [],
      },
      new ResultsWriter(join(dir, 'out'))
    );
    expect(result).toMatchObject({ outcome: 'ran' });
    return result.steps;
  }

  /** `diagram` with its one step again after it, folded, its picture as it was. */
  function folded(diagram: DiagramDocument): DiagramDocument {
    const step = diagram.steps.find(isStep) as DiagramStep;
    const source = step.source as DiagramCpSource;
    const render = renderToShowAs(source, 'folded');
    return insertSteps(diagram, [{ ...step, id: 'folded', source: { ...source, render } }], 1);
  }

  it('tells it and captures it from its own pattern, beside another in the project or none', async () => {
    const diagram = folded(await owned(HALVED));
    const free = vi.spyOn(cpKernel(), 'freeDocument');
    const load = vi.spyOn(cpKernel(), 'loadDocument');
    const beside = await steps(diagram, RAISED);
    const alone = await steps(diagram, null);
    // Every pattern loaded is freed again.
    expect(free).toHaveBeenCalledTimes(load.mock.calls.length);
    for (const [flat, fold] of [beside, alone]) {
      expect(flat!.status).toMatchObject({ link: 'current', refresh: null });
      // Nothing changed, so what Refresh would store is what the step has, its pattern included.
      const { source } = diagram.steps.find(isStep)!;
      expect(flat!.capture).toMatchObject({
        outcome: 'captured',
        key: flat!.storedKey,
        sourceSha256: sha256(JSON.stringify(source)),
      });
      expect(fold!.capture).toMatchObject({ outcome: 'captured' });
    }
    expect(alone.map((step) => step.capture)).toEqual(
      beside.map((step) => ({ ...step.capture, ms: expect.any(Number) as number }))
    );
    expect(beside.map((step) => step.probe?.outcome)).toEqual(['skipped', 'skipped']);
  });

  it('says a step is out of date with its own pattern, or that the pattern does not read', async () => {
    const diagram = await owned(HALVED);
    const [asset] = Object.values(diagram.assets).filter(isCpDocumentAsset);
    const holding = (change: Partial<DiagramCpDocumentAsset>): DiagramDocument => ({
      ...diagram,
      assets: { [asset!.id]: { ...asset!, ...change } },
    });
    const drawnFingerprint = `${asset!.drawnFingerprint}-since`;
    const [stale] = await steps(holding({ drawnFingerprint }), null);
    expect(stale!.status).toMatchObject({ link: 'stale', refresh: 'refresh' });
    const [damaged] = await steps(holding({ document: '{', bytes: 1 }), HALVED);
    expect(damaged!.status).toMatchObject({ link: 'missing', refresh: null });
    expect(damaged!.capture).toEqual({
      outcome: 'skipped',
      reason: 'its own pattern does not read',
    });
  });
});
