import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CpEditorProvider, useCpEditor } from './CpEditorContext';
import { fakeCpEditor, type FakeCpEditor } from './cpEditorController.testSupport';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
let drawn: (string | null)[];

function ErrorText() {
  const error = useCpEditor((state) => state.error);
  drawn.push(error);
  return <output>{error}</output>;
}

const show = (editor: FakeCpEditor) =>
  act(() =>
    root.render(
      <CpEditorProvider controller={editor}>
        <ErrorText />
      </CpEditorProvider>
    )
  );

beforeEach(() => {
  drawn = [];
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('useCpEditor', () => {
  it('redraws for what it takes, and for nothing else', () => {
    const editor = fakeCpEditor({ error: 'first' });
    show(editor);
    expect(drawn).toEqual(['first']);
    act(() => editor.setState({ activeFinding: 'finding' }));
    expect(drawn).toEqual(['first']);
    act(() => editor.setState({ error: 'second' }));
    expect(drawn).toEqual(['first', 'second']);
    expect(host.textContent).toBe('second');
  });

  it('reads the editor it is under, also when that is another one', () => {
    const one = fakeCpEditor({ error: 'one' });
    const other = fakeCpEditor({ error: 'other' });
    show(one);
    show(other);
    expect(host.textContent).toBe('other');
    act(() => one.setState({ error: 'one again' }));
    expect(host.textContent).toBe('other');
  });
});
