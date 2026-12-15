import { describe, expect, it } from 'vitest';
import { whiteEdgeMarkup } from './whiteEdge';

describe('whiteEdgeMarkup', () => {
  it('traces every shape and line in white at the width, round, its dashes whole, under round joins', () => {
    const markup =
      '<g stroke-linejoin="round">' +
      '<path d="M0,0L10,0L10,10Z" fill="#6795d0" stroke="#231f20" stroke-width="0.40"/>' +
      '<line x1="0" y1="5" x2="10" y2="5" stroke="#231f20" stroke-width="0.25" stroke-linecap="butt" ' +
      'stroke-dasharray="2 1" stroke-dashoffset="0.5"/>' +
      '<circle cx="5" cy="5" r="0.6" fill="#231f20"/>' +
      '</g>';
    expect(whiteEdgeMarkup(markup, 5.10236, 'edge-')).toBe(
      '<g stroke-linejoin="round"><g stroke-linejoin="round">' +
        '<path d="M0,0L10,0L10,10Z" fill="#ffffff" stroke="#ffffff" stroke-width="5.102"/>' +
        '<line x1="0" y1="5" x2="10" y2="5" stroke="#ffffff" stroke-width="5.102" stroke-linecap="round"/>' +
        '<circle cx="5" cy="5" r="0.6" fill="#ffffff"/>' +
        '</g></g>'
    );
  });

  it('keeps a shape that fills or strokes nothing so, and widens no shape that says no stroke width', () => {
    const markup =
      '<path d="M0,0L1,1" fill="none" stroke="#231f20"/><rect width="1" height="1" fill="#000" stroke="none"/>';
    expect(whiteEdgeMarkup(markup, 2, 'edge-')).toBe(
      '<g stroke-linejoin="round">' +
        '<path d="M0,0L1,1" fill="none" stroke="#ffffff"/><rect width="1" height="1" fill="#ffffff" stroke="none"/>' +
        '</g>'
    );
  });

  it('renames its ids under the prefix, so that it shares none with the picture over it, and leaves text alone', () => {
    const markup =
      '<defs><clipPath id="c"><rect width="1" height="1"/></clipPath></defs>' +
      '<g clip-path="url(#c)"><text fill="#231f20">fill="#231f20"</text></g>';
    expect(whiteEdgeMarkup(markup, 2, 'edge-')).toBe(
      '<g stroke-linejoin="round">' +
        '<defs><clipPath id="edge-c"><rect width="1" height="1"/></clipPath></defs>' +
        '<g clip-path="url(#edge-c)"><text fill="#ffffff">fill="#231f20"</text></g>' +
        '</g>'
    );
  });
});
