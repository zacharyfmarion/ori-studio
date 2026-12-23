import { describe, expect, it } from 'vitest';
import { prefixIds } from '../pictures/prefixIds';
import { inkLeftBetween, inkTopBetween, pictureInk } from './pictureInk';

/** Markup drawn in mm: a page picture's markup is in pt. */
const inMm = (body: string) => `<g transform="scale(${72 / 25.4})">${body}</g>`;

describe('pictureInk', () => {
  it('reads a filled shape as its outline', () => {
    const ink = pictureInk(inMm('<path d="M10,10L30,10L30,30L10,30Z" fill="#ffffff"/>'));
    expect(ink.bounds).toEqual({
      minX: expect.closeTo(10, 9),
      minY: expect.closeTo(10, 9),
      maxX: expect.closeTo(30, 9),
      maxY: expect.closeTo(30, 9),
    });
    expect(inkLeftBetween(ink, 15, 20)).toBeCloseTo(10, 9);
    expect(inkTopBetween(ink, 12, 14)).toBeCloseTo(10, 9);
    expect(inkTopBetween(ink, 31, 40)).toBeNull();
  });

  it('grows a stroke by half its pen, its ends squared off', () => {
    const ink = pictureInk(
      inMm('<line x1="0" y1="0" x2="10" y2="0" stroke="#000000" stroke-width="2"/>')
    );
    expect(ink.bounds!.minX).toBeCloseTo(-1, 9);
    expect(ink.bounds!.maxX).toBeCloseTo(11, 9);
    expect(ink.bounds!.minY).toBeCloseTo(-1, 9);
    expect(ink.bounds!.maxY).toBeCloseTo(1, 9);
  });

  it('reads nothing that paints nothing', () => {
    const ink = pictureInk(
      inMm(
        '<path d="M0,0L10,0L10,10Z" fill="none"/>' +
          '<rect x="0" y="0" width="5" height="5" display="none"/>' +
          '<g opacity="0"><rect x="0" y="0" width="5" height="5"/></g>' +
          '<defs><clipPath id="c"><rect x="0" y="0" width="5" height="5"/></clipPath></defs>'
      )
    );
    expect(ink.bounds).toBeNull();
  });

  it('clips what a window clips, its own white included', () => {
    const ink = pictureInk(
      inMm(
        '<defs><clipPath id="w"><circle cx="50" cy="50" r="20"/></clipPath></defs>' +
          '<g clip-path="url(#w)"><rect x="0" y="0" width="100" height="100" fill="#ffffff"/></g>'
      )
    );
    // Read as a polygon inside the arc: within a tenth of a mm of it.
    const near = (actual: number, expected: number) =>
      expect(Math.abs(actual - expected)).toBeLessThan(0.1);
    near(ink.bounds!.minX, 30);
    near(ink.bounds!.maxX, 70);
    near(ink.bounds!.minY, 30);
    // Within the window's arc, not its box: at 9 mm off its middle it starts 17.86 mm over it.
    near(inkTopBetween(ink, 59, 61)!, 50 - Math.sqrt(400 - 81));
  });

  it('reads the same ink whatever a page names its ids', () => {
    // A step's number reads its picture alone, its ids as drawn; a page renames them for its cell.
    const markup = inMm(
      '<defs><clipPath id="w"><circle cx="50" cy="50" r="20"/></clipPath></defs>' +
        '<g clip-path="url(#w)"><rect x="0" y="0" width="100" height="100" fill="#ffffff"/></g>'
    );
    expect(pictureInk(prefixIds(markup, 'page-2-'))).toEqual(pictureInk(markup));
  });

  it('takes a nested picture, an upload, as its box', () => {
    const ink = pictureInk(
      inMm(
        '<svg x="5" y="6" width="10" height="4" viewBox="0 0 100 40" overflow="visible">' +
          '<path d="M-1000,-1000L1000,1000" stroke="#000000"/><svg><rect width="1" height="1"/></svg>' +
          '</svg>' +
          '<rect x="40" y="40" width="1" height="1"/>'
      )
    );
    expect(inkTopBetween(ink, 0, 20)).toBeCloseTo(6, 9);
    expect(inkLeftBetween(ink, 6, 10)).toBeCloseTo(5, 9);
    expect(ink.bounds!.maxY).toBeCloseTo(41, 9);
    expect(ink.regions).toHaveLength(2);
  });

  it('takes text as the box its characters fill, a line to each placed run', () => {
    const ink = pictureInk(
      inMm(
        '<text x="10" y="20" font-size="10" text-anchor="middle"><tspan font-weight="400">AB</tspan></text>' +
          '<text x="0" y="50" font-size="10"><tspan x="0" dy="0">A</tspan><tspan x="0" dy="12">BCD</tspan></text>'
      )
    );
    expect(inkLeftBetween(ink, 12, 22)).toBeCloseTo(4, 9);
    expect(inkTopBetween(ink, 4, 16)).toBeCloseTo(12, 9);
    // The second line reaches 18 mm across, 12 mm under the first.
    expect(inkLeftBetween(ink, 60, 60)).toBeCloseTo(0, 9);
    expect(ink.bounds!.maxY).toBeCloseTo(64.5, 9);
  });

  it('follows transforms, arcs and curves', () => {
    const ink = pictureInk(
      inMm(
        '<g transform="translate(100 0) rotate(90)"><rect x="0" y="0" width="10" height="2"/></g>' +
          '<path d="M 0 30 A 10 10 0 0 1 20 30" fill="none" stroke="#000000" stroke-width="1"/>' +
          '<path d="M0 60 C 0 50 20 50 20 60" fill="none" stroke="#000000" stroke-width="0"/>' +
          '<path d="M0 80 Q 10 70 20 80" fill="#000000"/>'
      )
    );
    // Turned a quarter about the origin, then moved: 98–100 across, 0–10 down.
    expect(inkLeftBetween(ink, 0, 10)).toBeCloseTo(98, 9);
    // The arc's top, half its pen over it, read as chords under it: within a tenth of a mm.
    expect(Math.abs(inkTopBetween(ink, 9, 11)! - 19.5)).toBeLessThan(0.1);
    // A stroke of no width draws nothing; a filled curve's top is halfway to its control point.
    expect(ink.bounds!.maxY).toBeCloseTo(80, 9);
    const curve = pictureInk(inMm('<path d="M0 80 Q 10 70 20 80" fill="#000000"/>'));
    expect(Math.abs(inkTopBetween(curve, 9.9, 10.1)! - 75)).toBeLessThan(0.1);
    const unstroked = pictureInk(
      inMm('<path d="M0 60 C 0 50 20 50 20 60" fill="none" stroke="#000000" stroke-width="0"/>')
    );
    expect(unstroked.bounds).toBeNull();
  });

  it('reads a path as far as it is well formed', () => {
    const ink = pictureInk(inMm('<path d="M0,0L10,0L10" stroke="#000000" stroke-width="0.5"/>'));
    expect(ink.bounds!.maxX).toBeCloseTo(10.25, 9);
    expect(ink.bounds!.maxY).toBeCloseTo(0.25, 9);
  });
});
