/**
 * One corpus file, run through every Phase 1 check. Test-only.
 *
 * The file is opened as the app opens it (`openCorpusProject`), its crease
 * pattern loaded into the kernel, and then, per step: the stored picture
 * repainted, the link's status read, the step captured again as Refresh
 * would, and an unspread 3D step's window checked. The aux edit probe runs
 * last, on fresh copies of the pattern. A check that throws is recorded on
 * the case, never fatal to the run.
 */
import { isStep, type DiagramDocument, type DiagramStep } from '../document/diagramDocument';
import { captureRecord, captureSkipReason, windowCheck } from './datasetCapture';
import { caseText, sha256, type CorpusCase } from './datasetCorpus';
import { checkFile, openCorpusProject } from './datasetFile';
import { freePattern, loadOwnPattern, loadPattern, type LoadedPattern } from './datasetKernel';
import { repaintStep } from './datasetPaint';
import { auxProbe } from './datasetProbe';
import type { CaseResult, ResultsWriter, StepResult } from './datasetResults';
import { statusRecords } from './datasetStatus';

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The step captured again and its window checked, on its own pattern when it has one, else on the project's. */
async function captureOn(
  project: LoadedPattern | null,
  diagram: DiagramDocument,
  step: DiagramStep,
  write: (sceneJson: string) => string
): Promise<Pick<StepResult, 'capture' | 'window'>> {
  const skipped = (reason: string) => ({
    capture: { outcome: 'skipped' as const, reason },
    window: null,
  });
  const own = step.source?.kind === 'cp' ? step.source.pattern : undefined;
  const pattern = own === undefined ? project : await loadOwnPattern(diagram, own);
  if (!pattern) {
    if (own !== undefined) return skipped('its own pattern does not read');
    if (step.source?.kind === 'cp') return skipped('the project has no crease pattern');
    return skipped(captureSkipReason(step) ?? 'nothing to capture');
  }
  try {
    const { record: capture } = await captureRecord(pattern, diagram, step, write);
    if (capture.outcome !== 'captured') return { capture, window: null };
    try {
      return { capture, window: await windowCheck(pattern, diagram, step) };
    } catch (error) {
      return { capture, window: { error: message(error) } };
    }
  } finally {
    if (own !== undefined) await freePattern(pattern);
  }
}

export async function runCase(
  dir: string,
  kase: CorpusCase,
  writer: ResultsWriter
): Promise<CaseResult> {
  const started = performance.now();
  const failed = (error: unknown, partial: Partial<CaseResult> = {}): CaseResult => ({
    slug: kase.slug,
    sha256: kase.sha256,
    outcome: 'failed',
    error: message(error),
    loadMs: 0,
    totalMs: Math.round(performance.now() - started),
    style: null,
    file: null,
    steps: [],
    ...partial,
  });
  let pattern: LoadedPattern | null = null;
  try {
    const text = caseText(dir, kase);
    const opened = openCorpusProject(text);
    const file = checkFile(text, opened, kase, (name, contents) =>
      writer.writeGz(`cases/${kase.slug}/${name}`, contents)
    );
    const diagram = opened.diagram;
    if (!diagram)
      return failed(new Error('the file holds no diagram this build can read'), { file });
    pattern = opened.creasePattern ? await loadPattern(opened.creasePattern) : null;
    const loadMs = Math.round(performance.now() - started);
    const statuses = statusRecords({
      diagram,
      document: pattern?.document ?? null,
      sheets: pattern?.sheets ?? null,
      sequences: opened.foldSequences,
    });
    const steps: StepResult[] = [];
    const folder = (step: DiagramStep) => `cases/${kase.slug}/${step.id}`;
    let number = 0;
    for (const entry of diagram.steps) {
      if (!isStep(entry)) continue;
      number += 1;
      const step = entry;
      let repaint: StepResult['repaint'];
      try {
        const painted = repaintStep(step, diagram);
        const record = (svg: string | null, name: string) =>
          svg === null
            ? null
            : { svg: writer.writeGz(`${folder(step)}/${name}.svg`, svg), sha256: sha256(svg) };
        repaint = {
          picture: record(painted.svg, 'repaint'),
          zoomed: record(painted.zoomed, 'zoomed'),
        };
      } catch (error) {
        repaint = { error: message(error) };
      }
      const { capture, window } = await captureOn(pattern, diagram, step, (json) =>
        writer.writeGz(`${folder(step)}/capture.json`, json)
      );
      const source = step.unknown ? 'locked' : (step.source?.kind ?? 'empty');
      const render =
        step.source && 'render' in step.source ? (step.source.render?.mode ?? null) : null;
      const spread =
        step.source &&
        'render' in step.source &&
        step.source.render &&
        'spread' in step.source.render
          ? (step.source.render.spread?.kind ?? null)
          : null;
      steps.push({
        id: step.id,
        number,
        source,
        render,
        spread,
        storedKey: step.picture?.key ?? null,
        repaint,
        status: statuses.get(step.id) ?? null,
        capture,
        window,
        probe: null,
      });
    }
    if (opened.creasePattern) {
      const probes = await auxProbe(opened.creasePattern, diagram, diagram.steps.filter(isStep));
      for (const step of steps) step.probe = probes.get(step.id) ?? null;
    }
    return {
      slug: kase.slug,
      sha256: kase.sha256,
      outcome: 'ran',
      loadMs,
      totalMs: Math.round(performance.now() - started),
      style: diagram.style,
      file,
      steps,
    };
  } catch (error) {
    return failed(error);
  } finally {
    if (pattern) await freePattern(pattern);
  }
}
