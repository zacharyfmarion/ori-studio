import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import { measureSnapLabel, measureStepPrompt } from './measurePrompts';

const t = ((_key: string, english: string) => english) as unknown as TFunction;

describe('measureStepPrompt', () => {
  it('asks for the two ends of a distance', () => {
    expect([0, 1].map((picked) => measureStepPrompt(t, 'distance', picked))).toEqual([
      'Pick first point',
      'Pick second point',
    ]);
  });

  it('asks for the vertex between the two ends of an angle', () => {
    expect([0, 1, 2].map((picked) => measureStepPrompt(t, 'angle', picked))).toEqual([
      'Pick first point',
      'Pick vertex point',
      'Pick second point',
    ]);
  });
});

describe('measureSnapLabel', () => {
  it('names what the pointer is on, and says when it is on nothing', () => {
    expect(
      (['vertex', 'grid', 'point', 'line', 'crossing', null] as const).map((kind) =>
        measureSnapLabel(t, kind)
      )
    ).toEqual(['vertex', 'grid', 'point', 'crease', 'crossing', 'free']);
  });
});
