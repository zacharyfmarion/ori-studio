import { describe, expect, it } from 'vitest';
import { stepReferences } from './stepReferences';

/** The step numbers read in a text, as they stand in it. */
const read = (text: string, alone = false) =>
  stepReferences(text, alone).map(({ start, end }) => text.slice(start, end));

describe('a step number in a text', () => {
  it('is a number after the word step', () => {
    expect(read('Repeat steps 6-9 behind')).toEqual(['6-9']);
    expect(read('Repeat step 11 behind.')).toEqual(['11']);
    expect(read('STEP 4')).toEqual(['4']);
    expect(stepReferences('Repeat steps 6 – 9')[0]).toMatchObject({
      first: 6,
      last: 9,
      between: ' – ',
    });
  });

  it('is no other number', () => {
    for (const text of [
      'Fold 2 flaps',
      'Fold in 3 steps',
      'Doorstep 6',
      'Step 6th',
      'Step 6a',
      'Turn 90 degrees',
      'At step 1.5 mm',
      'Repeat 6-9 behind',
    ])
      expect(read(text), text).toEqual([]);
  });

  it('is each number of a list', () => {
    expect(read('Repeat steps 6, 8 and 10')).toEqual(['6', '8', '10']);
    expect(read('Repeat steps 2-4, 7 & 9-11 on the left')).toEqual(['2-4', '7', '9-11']);
    expect(read('Repeat step 6 on 2 flaps')).toEqual(['6']);
  });

  it('is a range with a word in it', () => {
    expect(read('Repeat steps 6 to 9')).toEqual(['6 to 9']);
    expect(read('From step 6 through step 9')).toEqual(['6 through step 9']);
    expect(read('Fold step 6 to the left')).toEqual(['6']);
  });

  it('is a number after a hash, and a text that is only a number where one stands for its steps', () => {
    expect(read('Repeat #6-9 behind')).toEqual(['#6-9']);
    expect(read('6-9')).toEqual([]);
    expect(read(' 6-9 ', true)).toEqual(['6-9']);
    expect(read('6-9 behind', true)).toEqual([]);
  });

  it.each([
    ['German', 'Schritte 6 bis 9 wiederholen', ['6 bis 9']],
    ['German', 'Schritt 6 und 8 wiederholen', ['6', '8']],
    ['Spanish', 'Repetir los pasos 6 a 9 por detrás', ['6 a 9']],
    ['French', 'Répéter les étapes 6 à 9 derrière', ['6 à 9']],
    ['French', 'Répéter l’étape 6 derrière', ['6']],
    ['Portuguese', 'Repita os passos 6 a 9 e 12', ['6 a 9', '12']],
    ['Russian', 'Повторите шаги 6–9 сзади', ['6–9']],
    ['Russian', 'Повторите шаг 6 сзади', ['6']],
    ['Japanese', 'ステップ6〜9を裏側も同様に', ['6〜9']],
    ['Japanese', '6〜9の手順を繰り返す', ['6〜9']],
    ['Japanese', '手順6から9', ['6から9']],
    ['Korean', '6~9단계를 뒤쪽도 반복', ['6~9']],
    ['Korean', '6단계부터 9단계까지', ['6단계부터 9']],
    ['Chinese', '背面重复第6-9步', ['6-9']],
    ['Chinese', '第 6 步到第 9 步', ['6 步到第 9']],
    ['Chinese', '重复步骤 6、8 和 10', ['6', '8', '10']],
  ])('is read in %s: %s', (_language, text, numbers) => {
    expect(read(text)).toEqual(numbers);
  });

  it.each([
    ['Japanese', '6ステップで折る'],
    ['Chinese', '第6个角'],
    ['Chinese', '折6步'],
  ])('is not a count of steps in %s: %s', (_language, text) => {
    expect(read(text)).toEqual([]);
  });

  it.each([
    ['English', 'Repeat the step 3 times'],
    ['English', 'Repeat the step 2 more times.'],
    ['English', 'Repeat the step 3 or 4 times'],
    ['English', 'Repeat the step 3 ×'],
    ['German', 'Den Schritt 3 Mal wiederholen'],
    ['German', 'Den Schritt 3-mal wiederholen'],
    ['Spanish', 'Repita el paso 3 veces'],
    ['French', 'Répéter l’étape 3 fois'],
    ['Portuguese', 'Repita o passo 3 vezes'],
    ['Russian', 'Повторите шаг 3 раза'],
    ['Japanese', '手順3回'],
    ['Chinese', '重复步骤3次'],
  ])('is not how many times in %s: %s', (_language, text) => {
    expect(read(text)).toEqual([]);
  });

  it.each([
    ['English', 'In this step 2 flaps are folded'],
    ['English', 'Repeat this step 3 or 4 times'],
    ['English', 'Undo the last step 3/4 of the way'],
    ['German', 'In diesem Schritt 2 Lagen falten'],
    ['Spanish', 'En el siguiente paso 2 capas se doblan'],
    ['French', 'Dans cette étape 2 rabats se plient'],
    ['Portuguese', 'Nesta etapa 2 abas dobram'],
    ['Russian', 'На этом шаге 2 клапана'],
    ['Japanese', 'この手順2枚'],
    ['Chinese', '在此步骤2个角'],
  ])('is not a number after one step pointed at in %s: %s', (_language, text) => {
    expect(read(text)).toEqual([]);
  });

  it('may follow several pointed at, or stand further on', () => {
    expect(read('Repeat these steps 6-9')).toEqual(['6-9']);
    expect(read('Repeat the last steps 6-9')).toEqual(['6-9']);
    expect(read('Die letzten Schritte 6-9 wiederholen')).toEqual(['6-9']);
    expect(read('上述步骤3-5')).toEqual(['3-5']);
    expect(read('In this step, see step 4')).toEqual(['4']);
  });

  it('is the one beside how many times', () => {
    expect(read('Repeat steps 6-9 3 times')).toEqual(['6-9']);
    expect(read('Repeat step 6, 3 times')).toEqual(['6']);
    expect(read('Repeat #6 times over')).toEqual(['#6']);
  });

  it('is found at once in the longest text a step takes', () => {
    const started = performance.now();
    stepReferences(`steps ${'6, '.repeat(300)}`);
    stepReferences(`steps 6${' '.repeat(990)}`);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
