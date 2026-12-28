import { describe, expect, it, vi } from 'vitest';
import type { OristudioCpDocumentState } from '../engine/oristudioCpTypes';
import { emptyOristudioCpSelection } from '../lib/creasePatternViewport';
import { createStarterOristudioCpDocument } from '../lib/oristudioCpStarterDocument';
import { copyCpLines, pasteCpLines } from './cpClipboard';
import type { CpEditorVerbs } from './cpEditorController';

/** The starter sheet, a square of four borders. */
const starter = createStarterOristudioCpDocument();
const document = { document: starter } as OristudioCpDocumentState;
const [border] = starter.crease_pattern.line_segments;

function copyOf(...lines: number[]) {
  const copied = copyCpLines({ document, selection: { ...emptyOristudioCpSelection(), lines } });
  if (!copied) throw new Error('nothing was copied');
  return copied;
}

function pattern(takes = true) {
  return vi.fn<CpEditorVerbs['insertLines']>(async () => takes);
}

describe('Copy', () => {
  it('keeps the selected creases, and starts the cascade of pastes again', () => {
    expect(copyOf(1, 2)).toMatchObject({
      clipboard: { kind: 'cp-lines', lines: starter.crease_pattern.line_segments.slice(0, 2) },
      clipboardPasteCount: 0,
      error: null,
      projectMessage: 'Copied 2 CP lines',
    });
  });

  it('keeps nothing with no crease selected, or nothing open', () => {
    const points = { ...emptyOristudioCpSelection(), points: [1] };
    expect(copyCpLines({ document, selection: points })).toBeNull();
    const lines = { ...emptyOristudioCpSelection(), lines: [1] };
    expect(copyCpLines({ document: null, selection: lines })).toBeNull();
  });
});

describe('Paste', () => {
  it('steps each paste off the last, as one undo step each', async () => {
    const { clipboard } = copyOf(1);
    const insert = pattern();
    const first = await pasteCpLines(clipboard, () => 0, insert);
    expect(first).toEqual({
      clipboardPasteCount: 1,
      error: null,
      projectMessage: 'Pasted 1 CP lines',
    });
    await pasteCpLines(clipboard, () => 1, insert);

    const offsets = insert.mock.calls.map(([[segment]]) => ({
      x: segment.a.x - border.a.x,
      y: segment.a.y - border.a.y,
    }));
    expect(offsets[0].x).toBeGreaterThan(0);
    expect(offsets[1]).toEqual({ x: offsets[0].x * 2, y: offsets[0].y * 2 });
    expect(insert.mock.calls.map(([, label]) => label)).toEqual([
      'Paste CP lines',
      'Paste CP lines',
    ]);
  });

  it('lands on the point it is given, and leaves the cascade where it was', async () => {
    const { clipboard } = copyOf(1);
    const insert = pattern();
    const at = { x: clipboard.bounds.minX + 7, y: clipboard.bounds.minY + 11 };
    const pasted = await pasteCpLines(clipboard, () => 3, insert, at);
    expect(pasted?.clipboardPasteCount).toBe(3);
    const [[segment]] = insert.mock.calls[0];
    expect(segment.a).toEqual({ x: border.a.x + 7, y: border.a.y + 11 });
  });

  it('keeps nothing when the pattern would not take them', async () => {
    await expect(pasteCpLines(copyOf(1).clipboard, () => 0, pattern(false))).resolves.toBeNull();
  });

  it('has nothing to paste from an empty clipboard, or one with something else on it', async () => {
    const insert = pattern();
    await expect(pasteCpLines(null, () => 0, insert)).resolves.toBeNull();
    await expect(pasteCpLines({ kind: 'tree' }, () => 0, insert)).resolves.toBeNull();
    expect(insert).not.toHaveBeenCalled();
  });
});
