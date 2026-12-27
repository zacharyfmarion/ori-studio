import { describe, expect, it, vi } from 'vitest';

vi.mock('../../commands/menuActions', () => ({ handleMenuAction: vi.fn() }));

import type { FoldCommand } from '../foldActions';
import { foldStepMenuItems } from './foldStepMenu';

const DRAW: FoldCommand = {
  kind: 'command',
  id: 'draw-pattern',
  label: 'Draw pattern…',
  icon: 'draw-pattern',
  disabled: false,
  title: 'What it does',
  run: vi.fn(),
};

describe('foldStepMenuItems', () => {
  it('says what a verb does on its row, and why it cannot run instead when it cannot', () => {
    const run = vi.fn();
    const [row] = foldStepMenuItems([DRAW], run);
    expect(row).toMatchObject({ label: 'Draw pattern…', hint: 'What it does', disabled: false });
    if (row?.kind === 'action') row.onSelect();
    expect(run).toHaveBeenCalledExactlyOnceWith('fold.draw-pattern');
    const [blocked] = foldStepMenuItems([{ ...DRAW, disabled: true, hint: 'Why not' }], run);
    expect(blocked).toMatchObject({ hint: 'Why not', disabled: true });
  });
});
