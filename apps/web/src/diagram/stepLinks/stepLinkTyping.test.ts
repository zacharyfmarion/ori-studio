import { describe, expect, it } from 'vitest';
import { plainText, type LinkedText } from './stepLinkText';
import { finished, typed, type StepLinkContext } from './stepLinkTyping';

const order = Array.from({ length: 12 }, (_step, index) => `s${index + 1}`);
const IN_WORDS: StepLinkContext = { order, alone: false };
const IN_CALLOUT: StepLinkContext = { order, alone: true };

/** A field being typed in: its text, the caret and what is not finished yet. */
class Field {
  caret: number;
  unfinished: number | null = null;
  constructor(
    public linked: LinkedText = plainText(''),
    readonly context: StepLinkContext = IN_WORDS
  ) {
    this.caret = linked.text.length;
  }
  /** The field's text becomes `text`, as one keystroke or a paste makes it. */
  set(text: string, caret: number) {
    const next = typed(this.linked, text, caret, this.unfinished, this.context);
    this.linked = next.linked;
    this.caret = next.caret;
    this.unfinished = next.unfinished;
    return this;
  }
  put(words: string) {
    const { text } = this.linked;
    const at = this.caret;
    return this.set(text.slice(0, at) + words + text.slice(at), at + words.length);
  }
  type(words: string) {
    for (const key of words) this.put(key);
    return this;
  }
  backspace() {
    const { text } = this.linked;
    return this.set(text.slice(0, this.caret - 1) + text.slice(this.caret), this.caret - 1);
  }
  at(caret: number) {
    this.caret = caret;
    return this;
  }
  leave() {
    this.linked = finished(this.linked, this.unfinished, this.context);
    this.unfinished = null;
    return this;
  }
  /** The text with its linked numbers in brackets. */
  get marked() {
    let out = '';
    let at = 0;
    for (const { start, end } of this.linked.links) {
      out += `${this.linked.text.slice(at, start)}[${this.linked.text.slice(start, end)}]`;
      at = end;
    }
    return out + this.linked.text.slice(at);
  }
}

const field = (context?: StepLinkContext) => new Field(undefined, context);

describe('typing a step number', () => {
  it('links it at the next character', () => {
    const typing = field().type('Repeat steps 6-9');
    expect(typing.marked).toBe('Repeat steps 6-9');
    expect(typing.type(' ').marked).toBe('Repeat steps [6-9] ');
    expect(typing.type('behind').marked).toBe('Repeat steps [6-9] behind');
    expect(typing.linked.links[0]).toMatchObject({ steps: { from: 's6', to: 's9' } });
  });

  it('links it on leaving the field', () => {
    expect(field().type('Repeat step 11').leave().marked).toBe('Repeat step [11]');
    expect(field().type('Repeat step 11').at(3).put('!').marked).toBe('Rep!eat step [11]');
    expect(field().type('Fold 11').leave().marked).toBe('Fold 11');
  });

  it('links each number of a list, and a range with a word in it', () => {
    expect(field().type('Repeat steps 6, 8 and 10.').marked).toBe(
      'Repeat steps [6], [8] and [10].'
    );
    expect(field().type('Repeat steps 6 to 9 behind').marked).toBe('Repeat steps [6 to 9] behind');
    expect(field().type('第6-9步').marked).toBe('第[6-9]步');
    expect(field().type('6~9단계').marked).toBe('[6~9]단계');
  });

  it('links all of what is pasted, but what its caret is still at', () => {
    expect(field().put('Repeat steps 6-9 and 11, then step 3').leave().marked).toBe(
      'Repeat steps [6-9] and [11], then step [3]'
    );
  });

  it('leaves other numbers, and steps there are not', () => {
    expect(field().type('Fold 2 flaps ').leave().marked).toBe('Fold 2 flaps ');
    expect(field().type('Repeat steps 10-14 ').leave().marked).toBe('Repeat steps 10-14 ');
    expect(field().type('Repeat steps 9-6 ').leave().marked).toBe('Repeat steps 9-6 ');
    expect(field().type('Repeat step 0 ').leave().marked).toBe('Repeat step 0 ');
    // Written as no link writes one: linked, they would lose what was typed.
    expect(field().type('Repeat step 03 ').leave().marked).toBe('Repeat step 03 ');
    expect(field().type('Repeat steps 6-6 ').leave().marked).toBe('Repeat steps 6-6 ');
    expect(field().type('Model 12#3 ').leave().marked).toBe('Model 12#3 ');
  });

  it('lets a number go once its next word says it counts times', () => {
    const typing = field().type('Repeat the step 3 ');
    expect(typing.marked).toBe('Repeat the step [3] ');
    expect(typing.type('times').marked).toBe('Repeat the step 3 times');
    expect(typing.backspace().marked).toBe('Repeat the step [3] time');
    expect(field().type('Repeat steps 6-9 3 times').marked).toBe('Repeat steps [6-9] 3 times');
    // Picked by hand, with no word before it, it goes the same way and stays gone.
    const steps = { from: 's3', to: 's3' };
    const byHand = (text: string, start: number) =>
      new Field({ text, links: [{ start, end: start + 1, steps, between: '' }] });
    expect(byHand('Do 3', 3).type(' times over').marked).toBe('Do 3 times over');
    // One linked there already says it is a step, whatever is typed round it.
    expect(byHand('3 times', 0).type(' over').marked).toBe('[3] times over');
  });

  it('links a number after a hash, and takes the hash away', () => {
    const typing = field().type('Repeat #6-9');
    expect(typing.marked).toBe('Repeat #6-9');
    typing.type(' ');
    expect(typing.marked).toBe('Repeat [6-9] ');
    expect(typing.caret).toBe('Repeat 6-9 '.length);
    expect(field().put('Repeat #6-9, #11 and #12').leave().marked).toBe(
      'Repeat [6-9], [11] and [12]'
    );
    expect(field().type('Like ##3 ').marked).toBe('Like [3] ');
    // Before a number that was there, the caret stays before it.
    const there = field().put('Like 6-9').at('Like '.length).type('#');
    expect(there.marked).toBe('Like [6-9]');
    expect(there.caret).toBe('Like '.length);
  });

  it('links a callout that is only a number', () => {
    expect(field(IN_CALLOUT).type('6-9').leave().marked).toBe('[6-9]');
    expect(field(IN_CALLOUT).type('6-9').marked).toBe('6-9');
    expect(field().type('6-9').leave().marked).toBe('6-9');
  });

  it('links one in Arabic, in the digits it is typed in', () => {
    const typing = field().type('كرر الخطوات ٦-٩');
    expect(typing.marked).toBe('كرر الخطوات ٦-٩');
    expect(typing.type(' في الخلف').marked).toBe('كرر الخطوات [٦-٩] في الخلف');
    expect(typing.linked.links[0]).toMatchObject({ steps: { from: 's6', to: 's9' } });
    expect(field().type('كرر الخطوات من 6 إلى 9 في الخلف').marked).toBe(
      'كرر الخطوات من [6 إلى 9] في الخلف'
    );
    expect(field().type('كرر الخطوتين 6 و7.').marked).toBe('كرر الخطوتين [6] و[7].');
    expect(field().type('كرر ##٦-#٩ ').marked).toBe('كرر [٦-٩] ');
    expect(field(IN_CALLOUT).type('٦-٩').leave().marked).toBe('[٦-٩]');
    expect(field().type('الخطوات ٦ـ').leave().marked).toBe('الخطوات [٦]ـ');
    expect(field().type('الخطوات ٦ـ٩ ').marked).toBe('الخطوات [٦ـ٩] ');
    const times = field().type('كرر الخطوة ٣ ');
    expect(times.marked).toBe('كرر الخطوة [٣] ');
    expect(times.type('مرات').marked).toBe('كرر الخطوة ٣ مرات');
    // Two kinds of digits in one number, or a nought before it: no link writes those.
    for (const text of ['الخطوات 6-٩ ', 'الخطوة ٠٣ ', 'الخطوة 1٢ ', 'الخطوة ١٣ '])
      expect(field().type(text).leave().marked).toBe(text);
  });

  it('leaves the numbers that were there', () => {
    const old = new Field(plainText('Repeat steps 6-9 behind'));
    expect(old.type(', as in step 2 ').leave().marked).toBe(
      'Repeat steps 6-9 behind, as in step [2] '
    );
    // Its author unlinked it: more typed after it links nothing.
    const unlinked = new Field(plainText('Repeat steps 6-9'));
    expect(unlinked.type(' behind').leave().marked).toBe('Repeat steps 6-9 behind');
  });
});

describe('typing at a linked number', () => {
  const linked = () => field().type('Repeat steps 6-9 behind');

  it('moves it along with the text', () => {
    expect(linked().at(0).type('2. ').marked).toBe('2. Repeat steps [6-9] behind');
    expect(linked().at(7).type('all ').marked).toBe('Repeat all steps [6-9] behind');
  });

  it('takes all of it with Backspace', () => {
    const typing = linked().at('Repeat steps 6-9'.length).backspace();
    expect(typing.marked).toBe('Repeat steps  behind');
    expect(typing.caret).toBe('Repeat steps '.length);
    expect(typing.type('2-4 ').marked).toBe('Repeat steps [2-4]  behind');
  });

  it('is typing a number again while it is not finished', () => {
    const typing = field().type('Repeat steps 6-8').backspace();
    expect(typing.linked.text).toBe('Repeat steps 6-');
    expect(typing.type('9 ').marked).toBe('Repeat steps [6-9] ');
  });

  it('lets it go, and links what it became', () => {
    expect(linked().at('Repeat steps 6'.length).type('0').marked).toBe('Repeat steps 60-9 behind');
    expect(linked().at('Repeat steps 6-'.length).type('1').leave().marked).toBe(
      'Repeat steps 6-19 behind'
    );
    const range = field().type('Repeat step 6 ').at('Repeat step 6'.length).type('-9');
    expect(range.marked).toBe('Repeat step 6-9 ');
    expect(range.leave().marked).toBe('Repeat step [6-9] ');
  });

  it('makes a range of a number linked by hand, whatever the words round it', () => {
    const picked = new Field({
      text: 'Repeat 6 behind',
      links: [{ start: 7, end: 8, steps: { from: 's6', to: 's6' }, between: '' }],
    });
    expect(picked.at(8).type('-9').leave().marked).toBe('Repeat [6-9] behind');
  });

  it('replaces one whose steps are gone', () => {
    const lost = new Field({
      text: 'Repeat steps ? behind',
      links: [{ start: 13, end: 14, steps: null, between: '-' }],
    });
    expect(lost.at(0).type('!').linked.links).toHaveLength(1);
    lost.at('!Repeat steps ?'.length).backspace();
    expect(lost.linked).toEqual({ text: '!Repeat steps  behind', links: [] });
    expect(lost.type('2-4').leave().marked).toBe('!Repeat steps [2-4] behind');
  });
});
