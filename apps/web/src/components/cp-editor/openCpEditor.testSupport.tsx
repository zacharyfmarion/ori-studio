/** Not in `cpEditorWindow.testSupport`, which stands in for modules that the mount itself loads. */
import type { CpEditorRequest } from '../../cp-editor/cpEditorGateway';
import { CpEditorMount } from './CpEditorMount';
import {
  button,
  canvas,
  EditorOnScreen,
  open,
  press,
  show,
  until,
} from './cpEditorWindow.testSupport';

/** Open the editor on its start screen. */
export function openOnNothing(given: Partial<CpEditorRequest> = {}) {
  show(
    <>
      <CpEditorMount />
      <EditorOnScreen />
    </>
  );
  return open(given);
}

/** {@link openOnNothing}, and start with a blank square. */
export async function openOnSquare(given: Partial<CpEditorRequest> = {}) {
  const opened = openOnNothing(given);
  await until(() => button('Start with a blank square'));
  await press('Start with a blank square');
  await until(() => {
    if (!canvas()) throw new Error('No canvas yet');
  });
  return opened;
}
