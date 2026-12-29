import type { OristudioCpFoldedRenderSnapshot } from '../../engine/oristudioCpTypes';

/** The kernel's picture of a flat fold: one triangle of paper. `pass` tells one fold's from another's. */
export function foldedRenderSnapshot(pass = 'paper-front-full'): OristudioCpFoldedRenderSnapshot {
  return {
    schema_version: 1,
    fixture: null,
    pass,
    primitives: [
      {
        sequence: 0,
        kind: 'fill_path',
        style: {
          paint: { kind: 'color', color: { red: 255, green: 255, blue: 50, alpha: 255 } },
          stroke: { kind: 'basic', width: 1, end_cap: 2, line_join: 0, miter_limit: 10 },
          antialias: 'off',
        },
        geometry: {
          kind: 'path',
          commands: [
            { command: 'move_to', point: { x: 20, y: 20 } },
            { command: 'line_to', point: { x: 40, y: 20 } },
            { command: 'line_to', point: { x: 20, y: 40 } },
            { command: 'close' },
          ],
        },
      },
    ],
  };
}
