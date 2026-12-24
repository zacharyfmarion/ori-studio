/**
 * A crease pattern as text: the kernel document as one line of JSON, with only
 * what makes the pattern the one it is, in one fixed order. So one pattern has
 * one text, "nothing changed" is two equal strings, and the text can be stored
 * in a file.
 *
 * It keeps the lines, aux lines, circles, points and grid. It leaves out what
 * an editor or a file format adds to them: the selection, the active marks,
 * the operation frame, the title, the metadata and the text labels.
 *
 * A saved file holds it, so what is written here is written for good. A build
 * that keeps more has to give whatever stores the text a field this one has no
 * name for, or this one reads the text as damaged ({@link readCpPattern}).
 */
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpLineSegment,
} from '../engine/oristudioCpTypes';
import { creasePatternDocumentField } from './cpDocumentField';
import { isRecord } from './documentFile';

/** What the text does with a value: one of a list by the rule of its elements, a record field by field. */
type Rule<T> =
  | 'left out'
  | (T extends readonly (infer Element)[]
      ? readonly [Fields<Element>]
      : T extends object
        ? Fields<T>
        : 'kept');

/** A rule for every field a type has, so a field added to it does not compile until it is decided on. */
type Fields<T> = { readonly [Key in keyof T]-?: Rule<NonNullable<T[Key]>> };

type AnyRule = 'kept' | 'left out' | readonly [AnyFields] | AnyFields;
type AnyFields = { readonly [key: string]: AnyRule };

const POINT = { x: 'kept', y: 'kept' } as const;
const COLOR = { red: 'kept', green: 'kept', blue: 'kept' } as const;

/** The fields kept, in the order they are written. */
const LINE: Fields<OristudioCpLineSegment> = {
  a: POINT,
  b: POINT,
  color: 'kept',
  customized: 'kept',
  customized_color: COLOR,
  fold_magnitude: 'kept',
  fold_direction_hint: 'kept',
  active: 'left out',
  selected: 'left out',
};

const DOCUMENT: Fields<OristudioCpDocumentSnapshot> = {
  crease_pattern: {
    line_segments: [LINE],
    aux_line_segments: [LINE],
    circles: [
      {
        x: 'kept',
        y: 'kept',
        r: 'kept',
        color: 'kept',
        customized: 'kept',
        customized_color: COLOR,
      },
    ],
    points: [POINT],
    grid: {
      interval_grid_size: 'kept',
      grid_size: 'kept',
      grid_xa: 'kept',
      grid_xb: 'kept',
      grid_xc: 'kept',
      grid_ya: 'kept',
      grid_yb: 'kept',
      grid_yc: 'kept',
      grid_angle: 'kept',
      base_state: 'kept',
      vertical_scale_position: 'kept',
      horizontal_scale_position: 'kept',
      draw_diagonal_gridlines: 'kept',
    },
    texts: 'left out',
  },
  title: 'left out',
  operation_frame: 'left out',
  metadata: 'left out',
};

export interface CpPatternText {
  readonly text: string;
  /** The pattern had text labels, which the text does not keep. */
  readonly leftOutLabels: boolean;
}

/** A pattern's text. Geometry with a coordinate that is not a number is left out, as a reader would drop it. */
export function cpPatternText(document: OristudioCpDocumentSnapshot): CpPatternText {
  const finite = creasePatternDocumentField(document as unknown as Record<string, unknown>);
  return {
    text: JSON.stringify(kept(finite, DOCUMENT as AnyFields)),
    leftOutLabels: document.crease_pattern.texts.length > 0,
  };
}

/**
 * The pattern a text holds, as a document to load: nothing selected, no title,
 * no labels. Null when the text is damaged, or holds a field this build has no
 * name for, which it would lose on the way back out. The values themselves are
 * the kernel's to refuse.
 */
export function readCpPattern(text: string): OristudioCpDocumentSnapshot | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || !reads(parsed, DOCUMENT as AnyFields)) return null;
  const { crease_pattern: pattern } = creasePatternDocumentField(parsed);
  return {
    crease_pattern: {
      ...pattern,
      line_segments: pattern.line_segments.map(atRest),
      aux_line_segments: pattern.aux_line_segments.map(atRest),
      texts: [],
    },
    metadata: {},
  };
}

/** A line as one nobody has touched: what the text leaves out of it. */
function atRest(line: OristudioCpLineSegment): OristudioCpLineSegment {
  return { ...line, active: 'Inactive0', selected: 0 };
}

function kept(value: unknown, rule: AnyRule): unknown {
  if (rule === 'kept') return value;
  if (isList(rule)) return (value as unknown[]).map((entry) => kept(entry, rule[0]));
  const from = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(rule)) {
    if (field !== 'left out' && from[key] != null) out[key] = kept(from[key], field);
  }
  return out;
}

/** Whether a parsed value has the shape {@link kept} gives it, and nothing besides. */
function reads(value: unknown, rule: AnyRule): boolean {
  if (rule === 'left out') return false;
  if (rule === 'kept') return typeof value !== 'object' || value === null;
  if (isList(rule)) {
    return Array.isArray(value) && value.every((entry) => reads(entry, rule[0]));
  }
  return (
    isRecord(value) &&
    Object.entries(value).every(
      ([key, field]) => Object.hasOwn(rule, key) && reads(field, rule[key]!)
    ) &&
    // A plain field may be missing, and the kernel says so; a part made of others may not.
    Object.entries(rule).every(
      ([key, field]) => typeof field === 'string' || Object.hasOwn(value, key)
    )
  );
}

function isList(rule: AnyRule): rule is readonly [AnyFields] {
  return Array.isArray(rule);
}
