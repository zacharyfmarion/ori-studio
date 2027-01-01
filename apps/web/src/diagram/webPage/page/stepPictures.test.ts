import { expect, it } from 'vitest';
import { FINDING_COLORS, withPaperMarked } from '../../player/paperFills';
import { svgDataUrl } from '../../player/stagePictures';
import { stepPictures } from './stepPictures';

it('has a step’s paper in the reader’s color, and a photo as it was taken', () => {
  const inColors = (front: string, back: string) =>
    `<svg><path d="" fill="${front}"/><path d="" fill="${back}"/></svg>`;
  const drawn = svgDataUrl(
    withPaperMarked(
      inColors('#da80a4', '#ffffff'),
      inColors(FINDING_COLORS.front, FINDING_COLORS.back)
    )
  );
  const photo = 'data:image/jpeg;base64,AAAA';
  const pictureOf = stepPictures([drawn, photo, null], { side: 'front', drawn: '#da80a4' });
  expect(pictureOf(0, '#da80a4')).toBe(drawn);
  const green = decodeURIComponent(pictureOf(0, '#4f9e63')!);
  expect(green).toContain('#4f9e63');
  expect(green).not.toContain('#da80a4');
  expect(green).toContain('#ffffff');
  expect([pictureOf(1, '#4f9e63'), pictureOf(2, '#4f9e63')]).toEqual([photo, null]);
});
