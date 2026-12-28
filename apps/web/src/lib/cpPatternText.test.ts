import { describe, expect, it } from 'vitest';
import type { OristudioCpDocumentSnapshot } from '../engine/oristudioCpTypes';
import { cpPatternText, readCpPattern } from './cpPatternText';
import { everyMark } from './cpPatternText.fixtures';
import { createStarterOristudioCpDocument } from './oristudioCpStarterDocument';

const textOf = (document: OristudioCpDocumentSnapshot) => cpPatternText(document).text;

/** The same value, every record's keys the other way round. */
function reordered<T>(value: T): T {
  if (Array.isArray(value)) return value.map(reordered) as T;
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .reverse()
      .map(([key, entry]) => [key, reordered(entry)])
  ) as T;
}

describe('a pattern’s text', () => {
  it('is written this one way: saved files hold it, so a change here needs a new form beside it', () => {
    const document = createStarterOristudioCpDocument();
    const [edge] = document.crease_pattern.line_segments;
    document.crease_pattern.line_segments = [
      { ...edge!, color: 'Red1', fold_magnitude: 900_000_000 },
      { ...edge!, color: 'None', fold_direction_hint: 'Valley' },
    ];
    document.crease_pattern.circles = [
      {
        x: 0,
        y: 1,
        r: 2.5,
        color: 'Cyan3',
        customized: 0,
        customized_color: { red: 100, green: 200, blue: 200 },
      },
    ];
    document.crease_pattern.points = [{ x: 1, y: 2 }];
    const ends = '"a":{"x":-200,"y":200},"b":{"x":200,"y":200}';
    const color = '"customized":0,"customized_color":{"red":100,"green":200,"blue":200}';
    expect(textOf(document)).toBe(
      '{"crease_pattern":{"line_segments":[' +
        `{${ends},"color":"Red1",${color},"fold_magnitude":900000000},` +
        `{${ends},"color":"None",${color},"fold_direction_hint":"Valley"}],` +
        '"aux_line_segments":[],' +
        `"circles":[{"x":0,"y":1,"r":2.5,"color":"Cyan3",${color}}],` +
        '"points":[{"x":1,"y":2}],' +
        '"grid":{"interval_grid_size":2,"grid_size":8,"grid_xa":1,"grid_xb":0,"grid_xc":1,' +
        '"grid_ya":1,"grid_yb":0,"grid_yc":1,"grid_angle":90,"base_state":"WithinPaper",' +
        '"vertical_scale_position":0,"horizontal_scale_position":0,"draw_diagonal_gridlines":false}}}'
    );
  });

  it('is the same whatever is selected, active, titled or framed, and in whatever order the fields come', () => {
    const document = everyMark();
    const { crease_pattern: pattern } = document;
    const other: OristudioCpDocumentSnapshot = {
      crease_pattern: {
        ...pattern,
        line_segments: pattern.line_segments.map((line) => ({
          ...line,
          active: 'ActiveA1',
          selected: 1,
        })),
        texts: [],
      },
      metadata: {},
    };
    expect(textOf(other)).toBe(textOf(document));
    expect(textOf(reordered(document))).toBe(textOf(document));
  });

  it('differs for a line, an aux line, a circle, a point, the grid, an angle, a hint or a line’s own colour', () => {
    const before = textOf(everyMark());
    const edits: ((pattern: OristudioCpDocumentSnapshot['crease_pattern']) => void)[] = [
      (pattern) => (pattern.line_segments[0]!.a.x += 1e-9),
      (pattern) => pattern.line_segments.reverse(),
      (pattern) => (pattern.line_segments[13]!.fold_magnitude = 899_999_999),
      (pattern) => (pattern.line_segments[15]!.fold_direction_hint = 'Valley'),
      (pattern) => (pattern.line_segments[17]!.customized_color.blue = 4),
      (pattern) => pattern.aux_line_segments.pop(),
      (pattern) => (pattern.circles[0]!.r = 12),
      (pattern) => pattern.points.pop(),
      (pattern) => (pattern.grid.grid_size = 23),
    ];
    for (const edit of edits) {
      const document = everyMark();
      edit(document.crease_pattern);
      expect(textOf(document), String(edit)).not.toBe(before);
    }
  });

  it('holds no word of the file or its labels, and says when there were labels', () => {
    const { text, leftOutLabels } = cpPatternText(everyMark());
    expect(text).not.toMatch(/secret|private|whole file/);
    expect(leftOutLabels).toBe(true);
    expect(cpPatternText(createStarterOristudioCpDocument()).leftOutLabels).toBe(false);
  });

  it('reads back as the pattern at rest, and writes the same text again', () => {
    const document = everyMark();
    const { crease_pattern: pattern } = document;
    const read = readCpPattern(textOf(document))!;
    const atRest = (line: (typeof pattern.line_segments)[number]) => ({
      ...line,
      active: 'Inactive0',
      selected: 0,
    });
    expect(read).toEqual({
      crease_pattern: {
        ...pattern,
        line_segments: pattern.line_segments.map(atRest),
        aux_line_segments: pattern.aux_line_segments.map(atRest),
        points: [{ x: 1 / 3, y: 0 }],
        texts: [],
      },
      metadata: {},
    });
    expect(textOf(read)).toBe(textOf(document));
  });

  it('leaves out geometry with a coordinate that is not a number, written or read', () => {
    const whole = createStarterOristudioCpDocument();
    const broken = createStarterOristudioCpDocument();
    const [edge] = broken.crease_pattern.line_segments;
    broken.crease_pattern.line_segments.push({ ...edge!, b: { x: NaN, y: 0 } });
    broken.crease_pattern.aux_line_segments.push({ ...edge!, a: { x: 0, y: Infinity } });
    broken.crease_pattern.points.push({ x: 0, y: NaN });
    expect(textOf(broken)).toBe(textOf(whole));
    const damaged = textOf(whole).replace('"b":{"x":200', '"b":{"x":null');
    expect(readCpPattern(damaged)!.crease_pattern.line_segments).toHaveLength(3);
  });

  it('does not read damage, or a field it has no name for, which it would lose', () => {
    const text = textOf(everyMark());
    const { crease_pattern: pattern } = JSON.parse(text) as {
      crease_pattern: Record<string, unknown>;
    };
    const { grid, ...gridless } = pattern;
    const [first, ...rest] = pattern.line_segments as Record<string, unknown>[];
    for (const [label, value] of [
      ['cut short', text.slice(0, -1)],
      ['no pattern', '{}'],
      ['a list', '[]'],
      ['no grid', JSON.stringify({ crease_pattern: gridless })],
      ['lines that are no list', JSON.stringify({ crease_pattern: { ...pattern, points: {} } })],
      ['a field of its own', JSON.stringify({ crease_pattern: pattern, papers: 2 })],
      ['labels', JSON.stringify({ crease_pattern: { ...pattern, texts: [] } })],
      [
        'a grid that says more',
        JSON.stringify({ crease_pattern: { ...pattern, grid: { ...(grid as object), hue: 1 } } }),
      ],
      [
        'a line that says more',
        JSON.stringify({
          crease_pattern: { ...pattern, line_segments: [{ ...first, layer: 1 }, ...rest] },
        }),
      ],
      [
        'a field that is a record now',
        JSON.stringify({
          crease_pattern: { ...pattern, line_segments: [{ ...first, color: { h: 1 } }, ...rest] },
        }),
      ],
    ]) {
      expect(readCpPattern(value!), label).toBeNull();
    }
    expect(readCpPattern(text)).not.toBeNull();
  });
});
