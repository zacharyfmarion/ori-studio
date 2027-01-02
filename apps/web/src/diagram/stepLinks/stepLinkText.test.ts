import { describe, expect, it } from 'vitest';
import {
  followed,
  reordered,
  renumbered,
  sameLinkedText,
  withLink,
  withoutLink,
  type LinkedText,
} from './stepLinkText';

/** Twelve steps, `s1` to `s12`. */
const TWELVE = Array.from({ length: 12 }, (_step, index) => `s${index + 1}`);

/** A text with the numbers in brackets linked: "Repeat steps [6-9] behind". */
function linked(marked: string, order: readonly string[] = TWELVE): LinkedText {
  let made: LinkedText = { text: '', links: [] };
  marked.split(/\[(.+?)\]/).forEach((part, index) => {
    const at = { start: made.text.length, end: made.text.length };
    if (index % 2 === 0) {
      made = { ...made, text: made.text + part };
      return;
    }
    const [, first, between = '', last = first] = /^(\d+)(?:(\D+)(\d+))?$/.exec(part)!;
    const steps = { from: order[Number(first) - 1]!, to: order[Number(last) - 1]! };
    made = withLink(made, at, steps, order, between);
  });
  return made;
}

const without = (...ids: string[]) => TWELVE.filter((id) => !ids.includes(id));
/** The steps with `id` moved to just before `beforeId`, or to the end. */
const moving = (id: string, beforeId: string | null) => {
  const rest = without(id);
  rest.splice(beforeId === null ? rest.length : rest.indexOf(beforeId), 0, id);
  return rest;
};
const adding = (beforeId: string) => {
  const next = [...TWELVE];
  next.splice(next.indexOf(beforeId), 0, 'new');
  return next;
};

describe('the digits of a number in a text', () => {
  const one = (text: string, number: string, from: string, to = from): LinkedText => {
    const start = text.indexOf(number);
    const between = /\p{Nd}+(.*?)\p{Nd}+$/u.exec(number)?.[1] ?? '';
    return { text, links: [{ start, end: start + number.length, steps: { from, to }, between }] };
  };

  it('stay the ones it was typed in', () => {
    const now = adding('s3');
    for (const [was, next] of [
      ['كرر الخطوات ٦-٩ في الخلف', 'كرر الخطوات ٧-١٠ في الخلف'],
      ['كرر الخطوات ۶-۹ في الخلف', 'كرر الخطوات ۷-۱۰ في الخلف'],
      ['كرر الخطوات 6-9 في الخلف', 'كرر الخطوات 7-10 في الخلف'],
    ] as const) {
      const number = /\p{Nd}-\p{Nd}/u.exec(was)![0];
      expect(reordered(one(was, number, 's6', 's9'), TWELVE, now).text).toBe(next);
    }
    const range = one('من الخطوة (٦) إلى الخطوة (٩)', '٦) إلى الخطوة (٩', 's6', 's9');
    expect(reordered(range, TWELVE, now).text).toBe('من الخطوة (٧) إلى الخطوة (١٠)');
    expect(reordered(range, TWELVE, without('s6', 's7', 's8')).text).toBe('من الخطوة (٦)');
    expect(reordered(range, TWELVE, ['s1']).text).toBe('من الخطوة (?)');
  });

  it('are those of the number nearest it, for one picked from the list', () => {
    const pick = (text: string) => {
      const at = text.indexOf('|');
      const steps = { from: 's11', to: 's12' };
      const plain = { text: text.replace('|', ''), links: [] };
      return withLink(plain, { start: at, end: at }, steps, TWELVE).text;
    };
    expect(pick('A4: كرر الخطوة ٦ و|')).toBe('A4: كرر الخطوة ٦ و١١–١٢');
    expect(pick('كرر | و٦')).toBe('كرر ١١–١٢ و٦');
    expect(pick('كرر الخطوات |')).toBe('كرر الخطوات 11–12');
  });
});

const REPEAT = linked('Repeat steps [6-9] behind');
const after = (now: readonly string[], moved: readonly string[] = []) =>
  reordered(REPEAT, TWELVE, now, new Set(moved)).text;

describe('a range of steps in a text', () => {
  it.each([
    ['added before it', adding('s3'), 'Repeat steps 7-10 behind'],
    ['added just before it', adding('s6'), 'Repeat steps 7-10 behind'],
    ['added inside it', adding('s8'), 'Repeat steps 6-10 behind'],
    ['added just after it', adding('s10'), 'Repeat steps 6-9 behind'],
    ['deleted before it', without('s2'), 'Repeat steps 5-8 behind'],
    ['deleted after it', without('s11'), 'Repeat steps 6-9 behind'],
    ['deleted, its first', without('s6'), 'Repeat steps 6-8 behind'],
    ['deleted, its last', without('s9'), 'Repeat steps 6-8 behind'],
    ['deleted, one in the middle', without('s7'), 'Repeat steps 6-8 behind'],
    ['deleted, all but one', without('s6', 's7', 's8'), 'Repeat steps 6 behind'],
    ['deleted, every one', without('s6', 's7', 's8', 's9'), 'Repeat steps ? behind'],
  ])('with a step %s', (_what, now, text) => {
    expect(after(now)).toBe(text);
  });

  it.each([
    ['its last out', moving('s9', 's3'), 's9', 'Repeat steps 7-9 behind'],
    ['its last out, to the end', moving('s9', null), 's9', 'Repeat steps 6-8 behind'],
    ['its first out', moving('s6', null), 's6', 'Repeat steps 6-8 behind'],
    ['one from the middle out', moving('s7', null), 's7', 'Repeat steps 6-8 behind'],
    ['one within it', moving('s7', 's9'), 's7', 'Repeat steps 6-9 behind'],
    ['its first to its own end', moving('s6', 's10'), 's6', 'Repeat steps 6-9 behind'],
    ['another in', moving('s12', 's8'), 's12', 'Repeat steps 6-10 behind'],
    ['another past it', moving('s12', 's2'), 's12', 'Repeat steps 7-10 behind'],
  ])('with a step dragged: %s', (_what, now, moved, text) => {
    expect(after(now, [moved])).toBe(text);
  });

  it.each([
    ['its last, to the front', moving('s9', 's1'), 'Repeat steps 7-9 behind'],
    ['its last, to the end', moving('s9', null), 'Repeat steps 6-8 behind'],
    ['its first, to the front', moving('s6', 's1'), 'Repeat steps 7-9 behind'],
    ['its first, to the end', moving('s6', null), 'Repeat steps 6-8 behind'],
    ['one from the middle, to the front', moving('s7', 's1'), 'Repeat steps 7-9 behind'],
    ['one within it', moving('s7', 's9'), 'Repeat steps 6-9 behind'],
    ['another, in', moving('s2', 's8'), 'Repeat steps 5-9 behind'],
    [
      'all of it, to the front',
      ['s6', 's7', 's8', 's9', 's1', 's2', 's3', 's4', 's5', 's10', 's11', 's12'],
      'Repeat steps 1-4 behind',
    ],
    [
      'its last, with a step deleted and one added',
      ['s9', 'new', ...without('s3', 's9')],
      'Repeat steps 7-9 behind',
    ],
  ])(
    'takes the step out of order for the one moved, where no edit says: %s',
    (_what, now, text) => {
      expect(reordered(REPEAT, TWELVE, now).text).toBe(text);
    }
  );

  it('is of two steps still where one of them was moved away, and no edit says', () => {
    const pair = linked('Repeat steps [6-7] behind');
    expect(reordered(pair, TWELVE, moving('s7', 's1')).text).toBe('Repeat steps 7 behind');
    const three = linked('Repeat steps [6-8] behind');
    expect(reordered(three, TWELVE, moving('s6', 's1')).text).toBe('Repeat steps 7-8 behind');
  });

  it('follows its steps moved together, and a single number its step', () => {
    const block = ['s1', 's6', 's7', 's8', 's9', 's2', 's3', 's4', 's5', 's10', 's11', 's12'];
    expect(after(block, ['s6', 's7', 's8', 's9'])).toBe('Repeat steps 2-5 behind');
    const one = linked('Repeat step [11] behind');
    expect(reordered(one, TWELVE, moving('s11', 's2'), new Set(['s11'])).text).toBe(
      'Repeat step 2 behind'
    );
  });

  it('keeps what its author typed between the numbers, and moves the links after one that grows', () => {
    const text = linked('Steps [9 to 10], [3] and [11–12]');
    expect(reordered(text, TWELVE, adding('s1'), new Set()).text).toBe(
      'Steps 10 to 11, 4 and 12–13'
    );
    const back = reordered(
      reordered(text, TWELVE, adding('s1'), new Set()),
      adding('s1'),
      TWELVE,
      new Set()
    );
    expect(sameLinkedText(back, text)).toBe(true);
  });

  it('is the text it was where nothing changed', () => {
    expect(renumbered(REPEAT, TWELVE)).toBe(REPEAT);
    expect(reordered(REPEAT, TWELVE, adding('s10'), new Set())).toBe(REPEAT);
  });

  it('stays lost once its steps are gone', () => {
    const now = without('s6', 's7', 's8', 's9');
    const lost = reordered(REPEAT, TWELVE, now, new Set());
    expect(lost.links).toEqual([{ start: 13, end: 14, steps: null, between: '-' }]);
    expect(reordered(lost, now, [...now, 'new'], new Set())).toBe(lost);
  });
});

describe('the links of a text changed by an edit that says nothing of them', () => {
  it.each([
    ['Please repeat steps 6-9 behind', '6-9'],
    ['Repeat steps 6-9', '6-9'],
    ['Repeat steps 6-9, then stop', '6-9'],
    ['Then do steps 6-9 again', '6-9'],
  ])('follow it: %s', (text, number) => {
    const { links } = followed(REPEAT, text);
    expect(links).toHaveLength(1);
    expect(text.slice(links[0]!.start, links[0]!.end)).toBe(number);
  });

  it('are let go where it cannot tell which number is theirs', () => {
    expect(followed(REPEAT, 'Do steps 6-9, not 6-9 mm').links).toEqual([]);
  });

  it('are let go where the words no longer say a step', () => {
    const three = linked('Repeat step [3] behind');
    for (const text of ['Fold 3 flaps behind', 'Repeat 3 times behind', 'Fold in 3 parts'])
      expect(followed(three, text).links, text).toEqual([]);
    expect(followed(three, 'As at step 3, again').links).toHaveLength(1);
  });

  it.each(['Repeat steps 6-8 behind', 'Repeat steps 6-99 behind', 'Repeat steps 16-9 behind', ''])(
    'are let go where it changed them: %s',
    (text) => {
      expect(followed(REPEAT, text)).toEqual({ text, links: [] });
    }
  );
});

describe('a number linked by hand', () => {
  it('replaces the one there, and keeps its dash', () => {
    const text = linked('Repeat steps [6 – 9] behind');
    const [{ start, end }] = text.links as [LinkedText['links'][number]];
    const next = withLink(text, { start, end }, { from: 's2', to: 's4' }, TWELVE);
    expect(next.text).toBe('Repeat steps 2 – 4 behind');
    expect(next.links).toEqual([
      { start: 13, end: 18, steps: { from: 's2', to: 's4' }, between: ' – ' },
    ]);
  });

  it('is plain text once unlinked', () => {
    const plain = withoutLink(REPEAT, 13);
    expect(plain).toEqual({ text: 'Repeat steps 6-9 behind', links: [] });
    expect(reordered(plain, TWELVE, adding('s1'), new Set())).toBe(plain);
  });
});
