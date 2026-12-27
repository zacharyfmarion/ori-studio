import { useMemo } from 'react';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { stepsWithBrokenLinks } from './stepLinks';

const NONE: ReadonlySet<string> = new Set();

/** The open diagram's steps where a linked step number has lost its step, by id. */
export function useStepsWithBrokenLinks(): ReadonlySet<string> {
  const diagram = useWorkspaceStore((state) => state.diagram);
  return useMemo(() => (diagram ? stepsWithBrokenLinks(diagram) : NONE), [diagram]);
}
