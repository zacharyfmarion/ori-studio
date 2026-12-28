import { useCpSheetIndex } from '../../cp-workspace/sheets/useCpSheetIndexState';
import { useMemo } from 'react';
import { CREASE_PATTERN_DOCUMENT_ID } from '../../lib/nativeProjectDesigns';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useFoldSessionState } from '../session/useFoldSession';
import { linkedCpRevision } from './projectCpRevision';

export function useFoldCollapse() {
  const sequence = useFoldSessionState((state) => state.sequence);
  const cursor = useFoldSessionState((state) => state.cursor);
  const readOnly = useFoldSessionState((state) => state.readOnly);
  const cp = useWorkspaceStore((state) => state.oristudioCpDocument?.document ?? null);

  const node = sequence?.steps.find((step) => step.id === cursor);
  const op = node?.op;
  const source = op?.kind === 'cp-jump' ? op.source : undefined;
  // The sheet the step was imported from, found in the sheet index every link is made in.
  const sheets = useCpSheetIndex(!!source?.region);
  const revision = useMemo(
    () => (cp && source ? linkedCpRevision(cp, source, sheets) : null),
    [cp, source, sheets]
  );
  if (!node || op?.kind !== 'cp-jump' || !op.source) return null;
  const available = revision !== null && op.source.documentId === CREASE_PATTERN_DOCUMENT_ID;
  return { node, op, readOnly, available, changed: available && revision !== op.source.revision };
}
