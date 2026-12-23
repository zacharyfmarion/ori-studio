import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import type { CpEditorController, CpEditorState } from './cpEditorController';

const CpEditorContext = createContext<CpEditorController | null>(null);

/** Everything inside edits the pattern `controller` owns. */
export function CpEditorProvider({
  controller,
  children,
}: {
  controller: CpEditorController;
  children: ReactNode;
}) {
  return <CpEditorContext.Provider value={controller}>{children}</CpEditorContext.Provider>;
}

/**
 * The editor this part is in, for its verbs and for reading its state inside a
 * callback. There is no default: falling back to Edit's would let a part of
 * another screen change Edit's pattern unnoticed.
 */
export function useCpEditorController(): CpEditorController {
  const controller = useContext(CpEditorContext);
  if (!controller) {
    throw new Error('A crease-pattern part was mounted outside any editor (CpEditorProvider)');
  }
  return controller;
}

/**
 * Part of the editor's state, redrawing when that part changes. As with a
 * zustand store, `selector` must not make a new object each time it is read.
 */
export function useCpEditor<T>(selector: (state: CpEditorState) => T): T {
  const controller = useCpEditorController();
  return useSyncExternalStore(controller.subscribe, () => selector(controller.getState()));
}
