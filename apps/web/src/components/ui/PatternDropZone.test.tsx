import { act, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PickedFile } from '../../platform/fileService';
import { byRole } from '../../test/roleQueries';
import { ModalFrame } from './ModalFrame';
import { PatternDropZone } from './PatternDropZone';
import { useDialogFileDrop } from './useDialogFileDrop';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
});

describe('the crease-pattern drop zone', () => {
  const zone = () => byRole(host, 'button', /browse/) as HTMLButtonElement;

  it('says what it takes, one file or several, and browses on a press', () => {
    const onBrowse = vi.fn();
    act(() => root.render(<PatternDropZone dragging={false} onBrowse={onBrowse} />));
    expect(zone().textContent).toBe('Drop a .cp, .fold, .ori or .orh fileor click to browse');
    act(() => zone().click());
    expect(onBrowse).toHaveBeenCalledOnce();
    act(() => root.render(<PatternDropZone dragging={false} multiple onBrowse={onBrowse} />));
    expect(zone().textContent).toContain('Drop .cp, .fold, .ori or .orh files');
  });

  it('takes no press while disabled, and hands over its button for focus', () => {
    const onBrowse = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    act(() =>
      root.render(<PatternDropZone ref={ref} dragging={false} disabled onBrowse={onBrowse} />)
    );
    expect(ref.current).toBe(zone());
    act(() => zone().click());
    expect(onBrowse).not.toHaveBeenCalled();
  });
});

describe('files dragged over a dialog', () => {
  function Dialog({ onFiles }: { onFiles: (files: readonly PickedFile[]) => void }) {
    const { dragging, dropHandlers } = useDialogFileDrop(onFiles);
    return (
      <ModalFrame title="Import" onClose={() => {}} returnFocus={null} {...dropHandlers}>
        <PatternDropZone dragging={dragging} onBrowse={() => {}} />
      </ModalFrame>
    );
  }

  const dialog = () => byRole(host, 'dialog', 'Import');
  const zone = () => byRole(host, 'button', /browse/);
  function drag(
    type: 'dragover' | 'dragleave' | 'drop',
    { types = ['Files'], files = [] as File[], into = null as Element | null } = {}
  ) {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, relatedTarget: into });
    Object.defineProperty(event, 'dataTransfer', { value: { types, items: [], files } });
    act(() => void dialog().dispatchEvent(event));
    return event;
  }

  it('lights the drop zone while they are over any of it, and lets go as they leave', () => {
    act(() => root.render(<Dialog onFiles={() => {}} />));
    expect(zone().hasAttribute('data-dragging')).toBe(false);
    // Claimed, or the browser would refuse the drop.
    expect(drag('dragover').defaultPrevented).toBe(true);
    expect(zone().hasAttribute('data-dragging')).toBe(true);
    // Onto the drop zone inside it: still over the dialog.
    drag('dragleave', { into: zone() });
    expect(zone().hasAttribute('data-dragging')).toBe(true);
    drag('dragleave');
    expect(zone().hasAttribute('data-dragging')).toBe(false);
  });

  it('leaves a drag with no files alone', () => {
    act(() => root.render(<Dialog onFiles={() => {}} />));
    expect(drag('dragover', { types: ['text/plain'] }).defaultPrevented).toBe(false);
    expect(zone().hasAttribute('data-dragging')).toBe(false);
  });

  it('takes the files dropped, in their order, and keeps the browser from opening them', () => {
    const onFiles = vi.fn();
    act(() => root.render(<Dialog onFiles={onFiles} />));
    drag('dragover');
    const dropped = drag('drop', { files: [new File(['a'], '10.cp'), new File(['b'], '9.cp')] });
    expect(dropped.defaultPrevented).toBe(true);
    expect(onFiles).toHaveBeenCalledOnce();
    expect(onFiles.mock.calls[0]![0].map((file: PickedFile) => file.name)).toEqual([
      '10.cp',
      '9.cp',
    ]);
    expect(zone().hasAttribute('data-dragging')).toBe(false);
  });
});
