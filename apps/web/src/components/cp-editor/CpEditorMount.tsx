import { useEffect, useState } from 'react';
import {
  closeCpEditor,
  registerCpEditorMount,
  useCpEditorOpening,
} from '../../cp-editor/cpEditorGateway';
import { createPrivateCpEditor, type CpEditorStart } from '../../cp-editor/privateCpEditor';
import { pushWindowEntry } from '../../routing/windowEntry';
import { patternEditorPorts } from '../../store/workspaceStore/patternEditorPorts';
import { ClosedWhenLeft } from '../ClosedWhenLeft';
import { ErrorBoundary } from '../errors/ErrorBoundary';
import { CpEditorModal } from './CpEditorModal';

const make = (start: CpEditorStart) => createPrivateCpEditor(start, patternEditorPorts);
const cancel = (id: number) => void closeCpEditor(id, 'cancelled');

/**
 * The crease pattern editor's place at the app root (`App.tsx`): nothing until a
 * workspace opens it through its gateway. A window that crashes answers
 * `cancelled` and leaves a notice, so its opener never waits.
 */
export function CpEditorMount() {
  const opening = useCpEditorOpening();
  const [crashed, setCrashed] = useState<number | null>(null);
  useEffect(() => registerCpEditorMount(make, pushWindowEntry), []);
  const shown = opening?.id ?? crashed;
  return (
    <>
      <ClosedWhenLeft id={opening?.id ?? null} onLeft={cancel} />
      {shown !== null && (
        <ErrorBoundary
          key={shown}
          surface="overlay:cp-editor"
          variant="overlay"
          // Its opener has its answer: only another opening shows it again.
          retryable={false}
          onError={() => {
            closeCpEditor(shown, 'crashed');
            setCrashed(shown);
          }}
        >
          {opening && <CpEditorModal opening={opening} />}
        </ErrorBoundary>
      )}
    </>
  );
}
