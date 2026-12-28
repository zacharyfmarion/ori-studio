import { expect, it, vi } from 'vitest';
import { trackHeldFaceChanged } from '../trackHeldFace';
const capture = vi.hoisted(() => vi.fn());
vi.mock('../runtime', () => ({ track: capture }));
it('reports where the held face changed and whether its side did, and nothing else', () => {
  trackHeldFaceChanged({ via: 'edit_pick', side_changed: true });
  trackHeldFaceChanged({ via: 'edit_reset', side_changed: false });
  const extra = { via: 'dialog_edit_figure', side_changed: false, spot: { x: 1, y: 2 } } as const;
  trackHeldFaceChanged(extra);
  expect(capture.mock.calls).toEqual([
    ['held face changed', { via: 'edit_pick', side_changed: true }],
    ['held face changed', { via: 'edit_reset', side_changed: false }],
    ['held face changed', { via: 'dialog_edit_figure', side_changed: false }],
  ]);
});

it('leaves out whether the side changed where the change does not know it', () => {
  capture.mockClear();
  trackHeldFaceChanged({ via: 'diagram_step_reset' });
  trackHeldFaceChanged({ via: 'dialog_fold_import', side_changed: true });
  expect(capture.mock.calls).toEqual([
    ['held face changed', { via: 'diagram_step_reset' }],
    ['held face changed', { via: 'dialog_fold_import', side_changed: true }],
  ]);
});
