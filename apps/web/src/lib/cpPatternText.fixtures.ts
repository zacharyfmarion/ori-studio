import type {
  OristudioCpDocumentSnapshot,
  OristudioCpLineSegment,
} from '../engine/oristudioCpTypes';

const COLORS = [
  'Angle',
  'None',
  'Black0',
  'Red1',
  'Blue2',
  'Cyan3',
  'Orange4',
  'Magenta5',
  'Green6',
  'Yellow7',
  'Purple8',
  'Other9',
  'Grey10',
];

function line(at: number, patch: Partial<OristudioCpLineSegment>): OristudioCpLineSegment {
  return {
    // Thirds, so the coordinates use every digit a number has.
    a: { x: -200 + at / 3, y: 200 - at / 7 },
    b: { x: 200 - at / 3, y: -200 + at / 9 },
    active: 'Inactive0',
    color: 'Red1',
    selected: 0,
    customized: 0,
    customized_color: { red: 100, green: 200, blue: 200 },
    ...patch,
  };
}

/** A pattern with one of everything the kernel's document holds, what a pattern's text leaves out included. */
export function everyMark(): OristudioCpDocumentSnapshot {
  return {
    title: 'secret-commission.cp',
    crease_pattern: {
      line_segments: [
        ...COLORS.map((color, at) => line(at, { color })),
        line(20, { color: 'Red1', fold_magnitude: 900_000_000 }),
        line(21, { color: 'Blue2', fold_magnitude: 0 }),
        line(22, { color: 'None', fold_direction_hint: 'Mountain' }),
        line(23, { color: 'None', fold_direction_hint: 'Valley' }),
        line(24, {
          color: 'Cyan3',
          customized: 1,
          customized_color: { red: 1, green: 2, blue: 3 },
        }),
        line(25, { selected: 2 }),
        line(26, { active: 'ActiveBoth3' }),
      ],
      aux_line_segments: [line(30, { color: 'Orange4' }), line(31, { color: 'Yellow7' })],
      circles: [
        {
          x: 10 / 3,
          y: -5,
          r: 12.5,
          color: 'Cyan3',
          customized: 1,
          customized_color: { red: 9, green: 8, blue: 7 },
        },
      ],
      points: [{ x: 1 / 3, y: -0 }],
      texts: [{ x: 1, y: 2, text: 'a private note' }],
      grid: {
        interval_grid_size: 3,
        grid_size: 22,
        grid_xa: 1,
        grid_xb: 0.5,
        grid_xc: 2,
        grid_ya: 1,
        grid_yb: 0.25,
        grid_yc: 3,
        grid_angle: 60,
        base_state: 'Full',
        vertical_scale_position: 1,
        horizontal_scale_position: 2,
        draw_diagonal_gridlines: true,
      },
    },
    operation_frame: {
      active: true,
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 },
      ],
    },
    metadata: { source: 'the whole file it came from' },
  };
}
