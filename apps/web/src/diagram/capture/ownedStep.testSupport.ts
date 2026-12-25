/**
 * Steps that own their pattern, and steps linked to Edit's, made as the app
 * makes them over the real kernel. `kernel` is Edit's, or the drawing window's.
 */
import { ensureCpSheetIndex } from '../../cp-workspace/sheets/cpSheetIndex';
import { sheetRegions } from '../../cp-workspace/sheets/cpSheetRegions';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { diagramPatternTarget } from '../../store/workspaceStore/diagramPatternStep';
import { restoreOristudioCpDocument } from '../../store/workspaceStore/oristudioCpRuntime';
import type { OristudioCpWorkerApi } from '../../workers/oristudioCpWorkerApi';
import { stepsOf } from '../document/diagramDocument';
import { commitPattern } from '../pattern/commitPattern';
import { loadCpDocument } from './loadedCpDocument';
import { linkDiagramStep } from './stepCaptureActions';

const state = () => useWorkspaceStore.getState();

/**
 * `drawing` landed as the pattern editor lands one, shown as its crease
 * pattern: as the pattern of a step at the end, or of `into`, which it is put
 * back in. The step's id.
 */
export async function ownStep(
  kernel: OristudioCpWorkerApi,
  drawing: OristudioCpDocumentSnapshot,
  into?: string
): Promise<string> {
  const { document, sheets, handle } = await loadCpDocument(kernel, drawing);
  if (into === undefined)
    useWorkspaceStore.setState({ diagramSelectedStepId: null, diagramSelectedStepIds: [] });
  const landed = await commitPattern(
    { document, sheets, from: 'start', changed: true, withKernel: (work) => work(kernel) },
    new AbortController().signal,
    diagramPatternTarget(state(), into === undefined ? undefined : { kind: 'step', stepId: into }),
    'crease-pattern'
  );
  if (landed.status !== 'committed')
    throw new Error(`The pattern was not landed: ${landed.status}`);
  await kernel.freeDocument(handle);
  return into ?? stepsOf(state().diagram!).at(-1)!.id;
}

/** `drawing` open in Edit, on the engine the app is connected to, and `links` steps at the end linked to its sheet. */
export async function openInEdit(
  drawing: OristudioCpDocumentSnapshot,
  links = 0
): Promise<string[]> {
  const open = await restoreOristudioCpDocument(drawing, null as never);
  useWorkspaceStore.setState({ oristudioCpDocument: open });
  const [sheet] = sheetRegions((await ensureCpSheetIndex(open.document))!);
  const linked: string[] = [];
  for (let at = 0; at < links; at += 1) {
    const stepId = state().addDiagramStep()!;
    if (!(await linkDiagramStep(stepId, sheet!, 'folded')))
      throw new Error('The step was not linked');
    linked.push(stepId);
  }
  return linked;
}
