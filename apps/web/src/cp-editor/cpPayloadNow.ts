/** What a command waiting its turn is about, once the changes before it have made other creases. */
import type {
  OristudioCpCommandPayload,
  OristudioCpDocumentSnapshot,
} from '../engine/oristudioCpTypes';

type Creases = OristudioCpDocumentSnapshot['crease_pattern'];

/** The ids `now` gives to what `ids` name in `was`. One that is gone is left out. */
function idsNow<T>(
  ids: readonly number[],
  was: readonly T[],
  now: readonly T[],
  placeOf: (item: T) => string
): number[] {
  const wanted = new Set(ids.flatMap((id) => (was[id - 1] ? [placeOf(was[id - 1])] : [])));
  const found = new Map<string, number>();
  now.forEach((item, index) => {
    const place = placeOf(item);
    if (wanted.has(place) && !found.has(place)) found.set(place, index + 1);
  });
  return ids.flatMap((id) => (was[id - 1] ? (found.get(placeOf(was[id - 1])) ?? []) : []));
}

/** Where a crease is, whichever end the kernel names first. */
function placeOfLine({ a, b }: Creases['line_segments'][number]): string {
  return [`${a.x},${a.y}`, `${b.x},${b.y}`].sort().join(' ');
}

const placeOfCircle = ({ x, y, r }: Creases['circles'][number]) => `${x},${y},${r}`;

/**
 * `payload`, whose ids are of `was`, with the ids the same creases and circles
 * have in `now`: a change moves the ids of what comes after it. Null when it
 * was about creases or circles alone and none of them is left.
 */
export function cpPayloadNow(
  payload: OristudioCpCommandPayload,
  { crease_pattern: was }: OristudioCpDocumentSnapshot,
  { crease_pattern: now }: OristudioCpDocumentSnapshot
): OristudioCpCommandPayload | null {
  if (was.line_segments === now.line_segments) return payload;
  const { line_ids: lines = [], circle_ids: circles = [], points = [] } = payload;
  if (lines.length + circles.length === 0) return payload;
  const line_ids = idsNow(lines, was.line_segments, now.line_segments, placeOfLine);
  const circle_ids = idsNow(circles, was.circles, now.circles, placeOfCircle);
  if (line_ids.length + circle_ids.length + points.length === 0) return null;
  return {
    ...payload,
    ...(payload.line_ids && { line_ids }),
    ...(payload.circle_ids && { circle_ids }),
  };
}
