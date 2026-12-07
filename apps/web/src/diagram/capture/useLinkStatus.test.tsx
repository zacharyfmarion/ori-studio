import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sequenceOf, step, valleyAt } from '../../fold/document/foldSequence.fixtures';
import type { FoldSequenceDocument } from '../../fold/document/foldSequenceDocument';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { DiagramStep } from '../document/diagramDocument';
import { foldStepStep } from '../document/diagramSteps.fixtures';

/**
 * Whether the Diagram holds the Fold session for its links (plan D17): the
 * session starts the engine and replays, so it is held only for a link the
 * replay can tell. The context hook is stubbed to record what it is asked.
 */
const asked = vi.hoisted(() => ({ wants: [] as boolean[] }));
vi.mock('../fold/useFoldLinkContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../fold/useFoldLinkContext')>()),
  useFoldLinkContext: (wants: boolean) => {
    asked.wants.push(wants);
    return { sequences: useWorkspaceStore.getState().foldSequences, replay: null };
  },
}));

// The pattern's sheets, as the index the kernel builds for the capture fixtures' two squares.
vi.mock('../../cp-workspace/sheets/useCpSheetIndexState', async (importOriginal) => {
  const { twoSquaresIndex } = await import('./capture.fixtures');
  const sheets = twoSquaresIndex();
  return {
    ...(await importOriginal<typeof import('../../cp-workspace/sheets/useCpSheetIndexState')>()),
    useCpSheetIndex: () => sheets,
  };
});

const { useDiagramLinkStatuses } = await import('./useLinkStatus');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SHOWN = sequenceOf([
  step('fstep-1', null, valleyAt(0.5)),
  step('fstep-2', 'fstep-1', valleyAt(0.25)),
]);
const OTHER = sequenceOf(SHOWN.steps, undefined, 'fold-other');

let root: Root | null = null;
let host: HTMLDivElement | null = null;

/** Each step's status, as the cards show it. */
function Probe({ steps }: { steps: readonly DiagramStep[] }) {
  const statuses = useDiagramLinkStatuses(steps);
  return (
    <>
      {steps.map((step) => (
        <output key={step.id} data-step-id={step.id} data-status={statuses.get(step.id)} />
      ))}
    </>
  );
}

const statusOf = (stepId: string) =>
  host?.querySelector<HTMLElement>(`[data-step-id="${stepId}"]`)?.dataset.status;

function render(steps: readonly DiagramStep[], sequences: readonly FoldSequenceDocument[]) {
  useWorkspaceStore.setState({
    foldSequences: sequences.map((document) => ({ document })) as never,
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(<Probe steps={steps} />));
  return asked.wants.at(-1);
}

beforeEach(() => {
  asked.wants = [];
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
});

const linked = (sequence: string, stepId = 'fstep-2') => [
  foldStepStep('s1', { sequence, step: stepId }),
];

describe('the Diagram’s hold on the Fold session (D17)', () => {
  it('holds it for a link to a step of the sequence Fold shows', () => {
    expect(render(linked(SHOWN.id), [SHOWN, OTHER])).toBe(true);
  });

  it.each([
    ['its sequence is gone', linked('fold-gone'), [SHOWN], 'missing'],
    ['its step is gone', linked(SHOWN.id, 'fstep-gone'), [SHOWN], 'missing'],
    ['its sequence is not the one Fold shows', linked(OTHER.id), [SHOWN, OTHER], 'unknown'],
    ['the project has no sequence', linked(SHOWN.id), [], 'missing'],
  ])('does not hold it when %s, and still tells the link', (_label, steps, sequences, status) => {
    expect(render(steps, sequences)).toBe(false);
    expect(statusOf('s1')).toBe(status);
  });
});

// `implementation-plans/hold-still-face.md`, build decision 11: a pick in Edit is news to the cards.
describe('a folded step whose sheet’s spot is picked in Edit', () => {
  it('reads out of date as soon as the spot is picked, and current again once it is reset', async () => {
    const { cpDocument, twoSquaresIndex } = await import('./capture.fixtures');
    const { chooseStepCreases, creasesFingerprint, drawnLinesFingerprint } =
      await import('./captureCreases');
    const { regionReferenceFor } = await import('../../cp-workspace/regions/regionReference');
    const { sheetRegions } = await import('../../cp-workspace/sheets/cpSheetRegions');
    const { heldSpotFor } = await import('../../cp-workspace/held/heldSpots');
    const { cpStep } = await import('../document/diagramSteps.fixtures');
    const pattern = cpDocument();
    const [left] = sheetRegions(twoSquaresIndex());
    const scope = { kind: 'segment' as const, region: regionReferenceFor(left!) };
    const choice = chooseStepCreases(pattern, scope, twoSquaresIndex());
    if (choice.status !== 'found') throw new Error('found');
    const flat = {
      mode: 'folded-flat' as const,
      side: 'front' as const,
      rotationDeg: 0,
      foldCase: 1,
    };
    const held = cpStep('s-held', flat);
    const source = {
      ...held.source!,
      scope,
      fingerprint: creasesFingerprint(choice.creases, flat),
      drawnFingerprint: drawnLinesFingerprint(choice.creases, flat)!,
      held: 'middle' as const,
    };
    useWorkspaceStore.setState({
      oristudioCpDocument: { handle: 1, document: pattern, geometry: null } as never,
    });
    render([{ ...held, source }], []);
    expect(statusOf('s-held')).toBe('current');
    act(() =>
      useWorkspaceStore.setState({
        oristudioCpHeldSpots: [
          { kind: 'spot', spot: heldSpotFor(choice.creases, { x: 30, y: 70 }) },
        ],
      })
    );
    expect(statusOf('s-held')).toBe('stale');
    act(() => useWorkspaceStore.setState({ oristudioCpHeldSpots: [] }));
    expect(statusOf('s-held')).toBe('current');
  });
});
