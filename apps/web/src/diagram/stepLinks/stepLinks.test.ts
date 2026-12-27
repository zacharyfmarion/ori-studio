import { describe, expect, it } from 'vitest';
import {
  createDiagram,
  createStep,
  duplicateStep,
  insertSteps,
  moveStep,
  removeSteps,
  setStepText,
  stepsOf,
  type DiagramDocument,
  type DiagramStep,
  type DiagramTurn,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { readDiagram, writeDiagram } from '../document/diagramFile';
import { orderGestureBetween } from '../document/orderGesture';
import { nudgeSteps } from '../document/stepOrder';
import { finished, typed } from './stepLinkTyping';
import { hasBrokenLink, plainText, renumbered } from './stepLinkText';
import {
  copyStepLinks,
  linkedTextOf,
  linkedHere,
  renumberedDocument,
  settleStepLinks,
  stepOrder,
  stepsWithBrokenLinks,
  withMarkLinks,
  withStepLinks,
} from './stepLinks';

const callout = (id: string, text: string): KnownDiagramAnnotation => ({
  id,
  kind: 'callout',
  from: [0.3, 0.3],
  to: [0.6, 0.2],
  text,
});

const step = (id: string, extra: Partial<DiagramStep> = {}): DiagramStep => ({
  ...createStep(),
  id,
  ...extra,
});

const turn = (id: string): DiagramTurn => ({ id, kind: 'turn-over', axis: 'vertical' });

/** `text` as an author types it. */
const written = (document: DiagramDocument, text: string, alone = false) => {
  const context = { order: stepOrder(document), alone };
  const { linked, unfinished } = typed(plainText(''), text, text.length, null, context);
  return finished(linked, unfinished, context);
};

/** Ten steps, a turn between the first two; the tenth's instruction and callout repeat 6 to 9. */
function tenSteps(): DiagramDocument {
  const steps = Array.from({ length: 9 }, (_step, index) => step(`s${index + 1}`));
  const last = step('s10', {
    text: 'Repeat steps 6-9 behind',
    annotations: [callout('c1', '6-9')],
  });
  const document = insertSteps(
    { ...createDiagram({ title: 'Crane' }), steps: [] },
    [steps[0]!, turn('t1'), ...steps.slice(1), last],
    0
  );
  return withMarkLinks(withStepLinks(document, 's10', written(document, last.text)), 's10', {
    c1: written(document, '6-9', true),
  });
}

const edit = (
  document: DiagramDocument,
  change: (document: DiagramDocument) => DiagramDocument
) => {
  const edited = change(document);
  return settleStepLinks(document, edited, orderGestureBetween(document, edited));
};
const words = (document: DiagramDocument, id = 's10') => {
  const found = stepsOf(document).find((each) => each.id === id)!;
  const marks = found.annotations as readonly KnownDiagramAnnotation[];
  return [found.text, ...marks.map(({ text }) => text)];
};

describe('the linked step numbers of a diagram', () => {
  it('follow their steps through an insert, a delete and a drag', () => {
    const document = tenSteps();
    const added = edit(document, (each) => insertSteps(each, [step('new')], 2));
    expect(words(added)).toEqual(['Repeat steps 7-10 behind', '7-10']);
    expect(words(edit(added, (each) => removeSteps(each, ['new', 's9'])))).toEqual([
      'Repeat steps 6-8 behind',
      '6-8',
    ]);
    expect(words(edit(document, (each) => moveStep(each, 's9', 0)))).toEqual([
      'Repeat steps 7-9 behind',
      '7-9',
    ]);
  });

  it('take a nudged step out of a range, and take one nudged into it in', () => {
    const document = tenSteps();
    expect(words(edit(document, (each) => nudgeSteps(each, ['s9'], 1)))[1]).toBe('6-8');
    expect(words(edit(document, (each) => nudgeSteps(each, ['s10'], -1)))[1]).toBe('6-10');
    expect(words(edit(document, (each) => nudgeSteps(each, ['s7'], 1)))[1]).toBe('6-9');
  });

  it('are the very document where no number changed, and leave the other steps as they are', () => {
    const document = tenSteps();
    const after = insertSteps(document, [step('new')], document.steps.length);
    expect(settleStepLinks(document, after, null)).toBe(after);
    expect(withStepLinks(document, 's10', document.stepLinks!.s10!)).toBe(document);
    expect(withStepLinks(document, 's10', written(document, words(document)[0]!))).toBe(document);
    const added = insertSteps(document, [step('new')], 0);
    const settled = settleStepLinks(document, added, null);
    expect(settled.steps.slice(0, -1)).toEqual(added.steps.slice(0, -1));
    expect(settled.steps[1]).toBe(added.steps[1]);
  });

  it('count no turn', () => {
    const document = tenSteps();
    const turned = insertSteps(document, [turn('t2')], 5);
    expect(settleStepLinks(document, turned, null)).toBe(turned);
  });

  it('are followed through an edit that says nothing of them', () => {
    const document = tenSteps();
    const reworded = edit(document, (each) => setStepText(each, 's10', 'Then repeat steps 6-9'));
    expect(words(edit(reworded, (each) => insertSteps(each, [step('new')], 0)))[0]).toBe(
      'Then repeat steps 7-10'
    );
    const replaced = edit(document, (each) => setStepText(each, 's10', 'Fold in half'));
    expect(Object.keys(replaced.stepLinks!)).toEqual(['c1']);
  });

  it('go with their step, and tell which steps lost what they name', () => {
    const document = tenSteps();
    expect(edit(document, (each) => removeSteps(each, ['s10'])).stepLinks).toBeUndefined();
    expect(stepsWithBrokenLinks(document).size).toBe(0);
    const lost = edit(document, (each) => removeSteps(each, ['s6', 's7', 's8', 's9']));
    expect(words(lost)).toEqual(['Repeat steps ? behind', '?']);
    expect([...stepsWithBrokenLinks(lost)]).toEqual(['s10']);
    const mark = edit(lost, (each) => setStepText(each, 's10', ''));
    expect([...stepsWithBrokenLinks(mark)]).toEqual(['s10']);
  });

  it('are linked in a copy of their step', () => {
    const document = tenSteps();
    const { document: copied, stepId } = duplicateStep(document, 's10')!;
    const linked = copyStepLinks(copied, [[stepId, 's10']]);
    const added = edit(linked, (each) => insertSteps(each, [step('new')], 0));
    expect(words(added, stepId)).toEqual(['Repeat steps 7-10 behind', '7-10']);
    expect(copyStepLinks(copied, [['s2', 's1']]).stepLinks).toEqual(document.stepLinks);
  });

  it('are pasted as they stand by then, and plain in a diagram without their steps', () => {
    const document = tenSteps();
    const copied = document.stepLinks!.c1!;
    const was = stepOrder(document);
    const pasted = (into: DiagramDocument, linked = copied) =>
      renumbered(linkedHere(into, linked, was), stepOrder(into)).text;
    expect(pasted(document)).toBe('6-9');
    expect(pasted(insertSteps(document, [step('new')], 0))).toBe('7-10');
    expect(pasted(removeSteps(document, ['s9']))).toBe('6-8');
    expect(pasted(moveStep(document, 's9', 0))).toBe('7-9');
    const without = removeSteps(document, ['s6', 's7', 's8', 's9']);
    expect(pasted(without)).toBe('?');
    const other = { ...createDiagram({ title: 'Other' }), steps: [step('other')] };
    expect(linkedHere(other, copied, was)).toEqual(plainText('6-9'));
    // One that had lost its steps says so wherever it goes.
    const lost = edit(document, () => without).stepLinks!.c1!;
    expect(hasBrokenLink(linkedHere(without, lost, was))).toBe(true);
    expect(hasBrokenLink(linkedHere(other, lost, was))).toBe(true);
  });
});

describe('linked step numbers in a diagram file', () => {
  const file = (document: DiagramDocument) =>
    JSON.parse(JSON.stringify(writeDiagram(document))) as Record<string, unknown>;
  const read = (value: unknown) => readDiagram(value)!.document;
  type Written = Record<string, { text: string; links: { at: number[]; steps: string[] }[] }>;

  it('come back as they were written, every step of a range named', () => {
    const document = tenSteps();
    const value = file(document);
    expect((value.stepLinks as Written).s10).toEqual({
      text: 'Repeat steps 6-9 behind',
      links: [{ at: [13, 16], steps: ['s6', 's7', 's8', 's9'] }],
    });
    expect(read(value).stepLinks).toEqual(document.stepLinks);
    expect(file(createDiagram({ title: 'None' }))).not.toHaveProperty('stepLinks');
    const lost = edit(document, (each) => removeSteps(each, ['s6', 's7', 's8', 's9']));
    expect(read(file(lost)).stepLinks!.c1!.links).toEqual([
      { start: 0, end: 1, steps: null, between: '' },
    ]);
  });

  it('find their steps after a build that carried them changed the diagram', () => {
    const value = file(tenSteps());
    const steps = value.steps as { id: string; text: string }[];
    // A step added before them and the last of them deleted, the words left as they were.
    const older = {
      ...value,
      steps: [
        steps[0],
        { ...steps[0]!, id: 'new' },
        ...steps.slice(1).filter((s) => s.id !== 's9'),
      ],
    };
    expect(words(read(older))).toEqual(['Repeat steps 7-9 behind', '7-9']);
    // The last of them dragged to the front.
    const dragged = [
      ...steps.filter(({ id }) => id === 's9'),
      ...steps.filter(({ id }) => id !== 's9'),
    ];
    expect(words(read({ ...value, steps: dragged }))).toEqual(['Repeat steps 7-9 behind', '7-9']);
    // Its words changed round the number, and at it.
    const reworded = (text: string) =>
      read({
        ...value,
        steps: steps.map((each) => (each.id === 's10' ? { ...each, text } : each)),
      });
    expect(
      words(edit(reworded('Now repeat steps 6-9'), (d) => insertSteps(d, [step('n')], 0)))[0]
    ).toBe('Now repeat steps 7-10');
    expect(reworded('Repeat steps 2-3 behind').stepLinks).not.toHaveProperty('s10');
  });

  it('drop what does not read, alone', () => {
    const document = tenSteps();
    const links = (...entries: unknown[]) =>
      read({
        ...file(document),
        stepLinks: { s10: { text: 'Repeat steps 6-9 behind', links: entries } },
      }).stepLinks;
    const good = { at: [13, 16], steps: ['s6', 's9'] };
    expect(links(good)!.s10!.links).toHaveLength(1);
    for (const bad of [
      null,
      { at: [13], steps: ['s6'] },
      { at: [12, 16], steps: ['s6'] },
      { at: ['13', 16], steps: ['s6'] },
      { at: [13, 16], steps: 's6' },
    ])
      expect(links(bad), JSON.stringify(bad)).toBeUndefined();
    expect(links(good, good)!.s10!.links).toHaveLength(1);
    for (const stepLinks of [
      [1],
      { s10: null },
      { s10: { text: 4, links: [] } },
      { gone: { text: '6', links: [{ at: [0, 1], steps: ['s6'] }] } },
    ])
      expect(read({ ...file(document), stepLinks }).stepLinks).toBeUndefined();
  });

  it('keep a newer build’s, until a number is linked in that text here', () => {
    const document = tenSteps();
    const entry = {
      text: '6-9',
      links: [{ at: [0, 3], steps: ['s6', 's9'], figure: 'back' }],
    };
    const newer = read({ ...file(document), stepLinks: { c1: entry } });
    expect(newer.stepLinks).toBeUndefined();
    expect(file(newer).stepLinks).toEqual({ c1: entry });
    const linked = withMarkLinks(newer, 's10', { c1: written(newer, '6-9', true) });
    expect((file(linked).stepLinks as Written).c1!.links).toEqual([
      { at: [0, 3], steps: ['s6', 's7', 's8', 's9'] },
    ]);
  });
});

it('a text’s links are read for its field', () => {
  const document = tenSteps();
  expect(linkedTextOf(document, 'c1', '6-9')).toBe(document.stepLinks!.c1);
  expect(linkedTextOf(document, 's1', 'Fold')).toEqual(plainText('Fold'));
  expect(renumberedDocument(document)).toBe(document);
});
