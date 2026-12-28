import { useEffect, useRef } from 'react';
import { useInRouterContext, useLocation } from 'react-router-dom';
import { useLayoutStore } from '../store/layoutStore';

interface ClosedWhenLeftProps {
  /** The opening on screen; null for none. */
  id: number | null;
  /** The route or the workspace `id` was opened in has been left. */
  onLeft: (id: number) => void;
}

/**
 * Tells a dialog mounted at the app root that the place it was opened in is no
 * longer on screen (the browser's Back, a workspace switch from the native
 * menu): what it would write belongs there.
 */
export function ClosedWhenLeft({ id, onLeft }: ClosedWhenLeftProps) {
  const workspace = useLayoutStore((state) => state.activeWorkspace);
  useLeft(id, workspace, onLeft);
  // A host's unit test mounts a dialog with no router.
  return useInRouterContext() ? <RouteLeft id={id} onLeft={onLeft} /> : null;
}

function RouteLeft({ id, onLeft }: ClosedWhenLeftProps) {
  const { pathname } = useLocation();
  useLeft(id, pathname, onLeft);
  return null;
}

/** `where` as it was when `id` was first seen is where it belongs. */
function useLeft(id: number | null, where: string, onLeft: (id: number) => void) {
  const at = useRef<{ id: number; where: string } | null>(null);
  useEffect(() => {
    if (id === null) {
      at.current = null;
      return;
    }
    const was = at.current;
    if (was?.id !== id) {
      at.current = { id, where };
      return;
    }
    if (was.where !== where) onLeft(id);
  }, [id, where, onLeft]);
}
