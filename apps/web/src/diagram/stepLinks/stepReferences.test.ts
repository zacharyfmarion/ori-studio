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
      'اطوِ 2 من الأطراف',
      'الخطوة 6أ',
      'الخطوة ١٫٥ مم',
      'كرر 6-9 في الخلف',
    ])
      expect(read(text), text).toEqual([]);
  });

  it('is each number of a list', () => {
    expect(read('Repeat steps 6, 8 and 10')).toEqual(['6', '8', '10']);
    expect(read('Repeat steps 2-4, 7 & 9-11 on the left')).toEqual(['2-4', '7', '9-11']);
    expect(read('Repeat step 6 on 2 flaps')).toEqual(['6']);
  });

  it.each([
    ['English', 'After step 6, 2 flaps are free'],
    ['English', 'As in step 6; 3 layers'],
    ['German', 'Wie in Schritt 6, 2 Ecken falten'],
    ['Spanish', 'Como en el paso 6, 2 solapas'],
    ['French', 'Comme à l’étape 6, 2 rabats'],
    ['Portuguese', 'Como no passo 6, 2 abas'],
    ['Russian', 'Как в шаге 6, 2 клапана'],
    ['Arabic', 'كما في الخطوة 6، 2 من الأطراف'],
    ['Japanese', '手順6、8枚を折る'],
    ['Chinese', '如步骤6，8个角'],
    ['English', 'After step 6... 8 flaps'],
    ['English', 'After step 6… 8 flaps'],
  ])('goes no further where its clause ends in %s: %s', (_language, text) => {
    expect(read(text)).toEqual(['6']);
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
    // From one step to another, with the word for it either side.
    ['English', 'Repeat steps from 6 to 9', ['6 to 9']],
    ['English', 'Repeat steps 6 until 9', ['6 until 9']],
    ['German', 'Die Schritte von 6 bis 9', ['6 bis 9']],
    ['Spanish', 'Repita los pasos del 6 al 9', ['6 al 9']],
    ['Spanish', 'Repita del paso 6 hasta el 9', ['6 hasta el 9']],
    ['French', 'Répétez les étapes de 6 à 9', ['6 à 9']],
    ['French', 'Répétez les étapes 6 au 9', ['6 au 9']],
    ['Portuguese', 'Repita os passos de 6 a 9', ['6 a 9']],
    ['Portuguese', 'Repita os passos 6 ao 9', ['6 ao 9']],
    ['Portuguese', 'Repita os passos 6 até o 9', ['6 até o 9']],
    ['Russian', 'Повторите шаги с 6 по 9', ['6 по 9']],
    ['German', 'Schritte 6 bis einschließlich 9', ['6 bis einschließlich 9']],
    ['French', 'Répéter de l’étape 6 à la 9', ['6 à la 9']],
    ['Portuguese', 'Repita da etapa 6 até a 9', ['6 até a 9']],
    // Dashes and list marks as they are typed there.
    ['English', 'Repeat steps 6--9', ['6--9']],
    ['English', 'Repeat steps 6 → 9', ['6 → 9']],
    ['Russian', 'Повторите шаги 6...9', ['6...9']],
    ['Russian', 'Повторите шаги 6…9', ['6…9']],
    ['German', 'Schritte 6 u. 7', ['6', '7']],
    ['German', 'Schritte 6 sowie 7', ['6', '7']],
    ['Japanese', '手順6ー9', ['6ー9']],
    ['Japanese', '手順6・7', ['6', '7']],
    ['Korean', '6·7단계', ['6', '7']],
    ['Chinese', '步骤6－9', ['6－9']],
    ['Chinese', '步骤6——9', ['6——9']],
    ['Chinese', '背面重复6-9步', ['6-9']],
    ['Chinese', '重复6到9步', ['6到9']],
  ])('is read in %s: %s', (_language, text, numbers) => {
    expect(read(text)).toEqual(numbers);
  });

  it.each([
    ['one step', 'كرر الخطوة 6 على الجانب الآخر', ['6']],
    ['a range', 'كرر الخطوات 6-9 في الخلف', ['6-9']],
    ['a range, in Arabic digits', 'كرر الخطوات ٦-٩ في الخلف', ['٦-٩']],
    ['a range, in Persian digits', 'كرر الخطوات ۶–۹ في الخلف', ['۶–۹']],
    ['a range, with the line of a word for its dash', 'كرر الخطوات ٦ـ٩', ['٦ـ٩']],
    ['from and to', 'كرر الخطوات من 6 إلى 9', ['6 إلى 9']],
    ['from, and a dash', 'كرر الخطوات من 6-9', ['6-9']],
    ['from, each in brackets', 'كرر الخطوات من (6) إلى (9)', ['6) إلى (9']],
    ['from number to number', 'كرر الخطوات من رقم 6 إلى رقم 9', ['6 إلى رقم 9']],
    ['to', 'كرر الخطوات 6 إلى 9', ['6 إلى 9']],
    ['until', 'كرر الخطوات 6 حتى 9', ['6 حتى 9']],
    ['and until', 'كرر الخطوات من ٦ وحتى ٩', ['٦ وحتى ٩']],
    ['up to', 'كرر الخطوات من 6 إلى غاية 9', ['6 إلى غاية 9']],
    ['up to, in one word', 'كرر الخطوات من 6 لغاية 9', ['6 لغاية 9']],
    ['from step to step', 'كرر من الخطوة 6 إلى الخطوة 9', ['6 إلى الخطوة 9']],
    ['two steps', 'كرر الخطوتين 6 و7', ['6', '7']],
    ['two steps, at the start of a clause', 'الخطوتان 6 و7 للخلف', ['6', '7']],
    ['two steps, the and apart', 'كرر الخطوتين 6 و 7', ['6', '7']],
    ['two steps, the and against both', 'كرر الخطوتين 6و7', ['6', '7']],
    ['two steps, each named', 'كرر الخطوة 6 والخطوة 8', ['6', '8']],
    ['one or the other', 'انظر الخطوة 6 أو 7', ['6', '7']],
    ['a list', 'كرر الخطوات 6، 8، 10 و12', ['6', '8', '10', '12']],
    ['a list, with a comma before its and', 'كرر الخطوات 6؛ 8، و10', ['6', '8', '10']],
    ['a list, each in brackets', 'كرر الخطوات (6)، (8)', ['6', '8']],
    ['a list of ranges', 'كرر الخطوات 2-4 و7 و9-11', ['2-4', '7', '9-11']],
    ['a list of ranges in words', 'الخطوات من 2 إلى 4 ومن 7 إلى 9', ['2 إلى 4', '7 إلى 9']],
    ['by its number', 'كما في الخطوة رقم 6', ['6']],
    ['by their numbers', 'كرر الخطوتين رقمي 6 و7', ['6', '7']],
    ['by their numbers, several', 'كرر الخطوات أرقام 6 و8 و10', ['6', '8', '10']],
    ['in brackets', 'كرر الخطوات (6-9) في الخلف', ['6-9']],
    ['each in brackets', 'كرر الخطوتين (6) و(7)', ['6', '7']],
    ['a range in brackets', 'كرر الخطوات (من 6 إلى 9)', ['6 إلى 9']],
    ['a range, each in brackets', 'من الخطوة رقم (6) إلى الخطوة رقم (9)', ['6) إلى الخطوة رقم (9']],
    ['to the step, in one word', 'ارجع للخطوة 6', ['6']],
    ['and by the step, in one word', 'ابدأ وبالخطوة 6', ['6']],
    ['without the', 'كرر خطوة 6 وخطوات 8-9', ['6', '8-9']],
    ['the previous ones', 'كرر الخطوات السابقة 6-9', ['6-9']],
    ['the previous two', 'كرر الخطوتين السابقتين (6 و7)', ['6', '7']],
    ['the ones named before', 'كرر الخطوات نفسها 6-9', ['6-9']],
    ['these', 'كرر هذه الخطوات 6-9', ['6-9']],
    ['the same ones', 'كرر نفس الخطوات من 6 إلى 9', ['6 إلى 9']],
    // Words that end as "first" and "each" do.
    ['try the step', 'حاول الخطوة 6', ['6']],
    ['the shape of the step', 'شكل الخطوة 6', ['6']],
  ])('is read in Arabic, %s: %s', (_what, text, numbers) => {
    expect(read(text)).toEqual(numbers);
  });

  it('is read in Arabic however it is spelt', () => {
    for (const text of [
      'كَرِّرِ الخُطُواتِ مِنْ 6 إلى 9',
      'كرر الخطوات من 6 الى 9',
      'كرر الخطوات من 6 إلي 9',
      'كرر الخـطـوات من 6 إلـى 9',
      'كرر الخطوه 6 الي الخطوه 9',
      'كرر الخَطوةَ (6) حَتّى (9)',
    ])
      expect(
        stepReferences(text).map(({ first, last }) => [first, last]),
        text
      ).toEqual([[6, 9]]);
  });

  it.each([
    ['Japanese', '6ステップで折る'],
    ['Chinese', '第6个角'],
    ['Chinese', '折6步'],
    ['Arabic', 'اطوِ في 6 خطوات'],
    ['Arabic', 'كرر آخر 6 خطوات'],
    ['Arabic', 'الخطوات الـ6 الأخيرة'],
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
    ['French', 'Répéter l’étape 2 à 3 reprises'],
    ['Portuguese', 'Repita o passo 3 vezes'],
    ['Russian', 'Повторите шаг 3 раза'],
    ['Japanese', '手順3回'],
    ['Chinese', '重复步骤3次'],
    ['Arabic', 'كرر الخطوة 3 مرات'],
    ['Arabic', 'كرّر الخطوة 3 مرّات أخرى'],
    ['Arabic', 'كرر الخطوة ٣ مرات'],
    ['Arabic', 'كرر الخطوة (3) مرات'],
    ['Arabic', 'كرر الخطوة 12 مرة'],
    ['Arabic', 'كرر الخطوة 3 أو 4 مرات'],
    ['Arabic', 'كرر الخطوة من 3 إلى 4 مرات'],
    ['Arabic', 'كرر الخطوات السابقة 3 مرات'],
  ])('is not how many times in %s: %s', (_language, text) => {
    expect(read(text)).toEqual([]);
  });

  it.each([
    ['Spanish', 'Un paso de 3 a 5 capas'],
    ['French', 'Une étape de 2 plis'],
    ['Portuguese', 'Um passo de 3 abas'],
    ['Arabic', 'خطوة من 3 إلى 5 طبقات'],
  ])('is not what a step is made of in %s: %s', (_language, text) => {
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
    ['Arabic', 'في هذه الخطوة 2 من الأطراف'],
    ['Arabic', 'وبهذه الخطوة 2 من الأطراف'],
    ['Arabic', 'في هذة الخطوه 2 من الأطراف'],
    ['Arabic', 'كرر نفس الخطوة 2'],
    ['Arabic', 'كرر ذات الخطوة 2'],
    ['Arabic', 'في كل خطوة 2 من الأطراف'],
    ['Arabic', 'بعد آخر خطوة 2 من الأطراف'],
    ['Arabic', 'بعد أوّل خطوة 2 من الأطراف'],
    ['Arabic', 'في تلك الخطوة 2 من الأطراف'],
    ['Arabic', 'بعد الخطوة السابقة 2 من الأطراف'],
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
    for (const times of ['x3', '×3', 'x 3', '(x3)'])
      expect(read(`Repeat steps 6-9 ${times}`), times).toEqual(['6-9']);
    expect(read('Repeat steps 6-9x3')).toEqual(['6-9']);
    expect(read('كرر الخطوات 6-9 3 مرات')).toEqual(['6-9']);
    expect(read('كرر الخطوات ٦-٩ ×٣')).toEqual(['٦-٩']);
  });

  it('is found at once in the longest text a step takes', () => {
    const started = performance.now();
    stepReferences(`steps ${'6, '.repeat(300)}`);
    stepReferences(`steps ${Array.from({ length: 250 }, (_each, at) => at + 1).join(', ')}`);
    stepReferences(`steps 6${' '.repeat(990)}`);
    stepReferences(`الخطوات ${'6، '.repeat(300)}`);
    stepReferences(`الخطوات ${Array.from({ length: 250 }, (_each, at) => at + 1).join(' و')}`);
    stepReferences(`الخطوات${' '.repeat(490)}6${' '.repeat(490)}`);
    stepReferences('الخطوات '.repeat(125));
    stepReferences(`${'الخـ'.repeat(240)} 6`);
    stepReferences(`خ${'ـ'.repeat(990)}طوة 6`);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
