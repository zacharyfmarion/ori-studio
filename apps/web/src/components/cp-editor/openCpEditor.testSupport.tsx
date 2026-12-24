/** Not in `cpEditorWindow.testSupport`, which stands in for modules that the mount itself loads. */
import { act } from 'react';
import type { CpEditorRequest } from '../../cp-editor/cpEditorGateway';
import { CpEditorMount } from './CpEditorMount';
import {
  button,
  canvas,
  editor,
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

/** The first crease on {@link openOnSquare}'s square. */
export async function drawDiagonal() {
  await act(
    async () =>
      void (await editor!.runCommand('DrawCreaseFree', {
        points: [
          { x: -200, y: -200 },
          { x: 200, y: 200 },
        ],
      }))
  );
}
