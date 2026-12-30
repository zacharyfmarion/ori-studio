/**
 * How wide an Arabic label is, in Noto Sans Arabic's own advances
 * (implementation-plans/diagram-arabic-text.md): what `labelAdvances.ts` is to
 * a Latin one. A page measures its Arabic with the font (`fontShaper.ts`); a
 * label's reach and a callout's box are asked for where no font is loaded.
 *
 * A letter has another shape, and another width, alone, at a word's end, at its
 * start and inside it. A lam and the alef after it are cut to fit one another,
 * and stand up to 0.04 em wider than the two are here, which a label's pad
 * holds. Kept equal to the bundled font by its test.
 */

/**
 * The Arabic block's letters, digits and punctuation, as hex code points and ranges, by the advances they share,
 * Regular and Bold, in thousandths of an em. How many a letter has says how it joins: four — alone, at a word's end, at
 * its start, inside it — one that joins the letters on both its sides; two — alone, at an end — one that joins only the
 * letter before it, as alef does; and one, one that joins none. Marks take no room, and are left out.
 */
const ARABIC_ADVANCES: readonly [
  letters: string,
  regular: readonly number[],
  bold: readonly number[],
][] = [
  ['620 626 649 6d0', [760, 736, 269, 343], [821, 800, 317, 384]],
  ['628 66e 67a-67b', [993, 1093, 269, 343], [1024, 1142, 317, 384]],
  ['633-634 69a-69c 6fa', [1209, 1269, 784, 850], [1370, 1439, 950, 1019]],
  ['635-636 69d-69e 6fb', [1306, 1352, 903, 949], [1422, 1442, 974, 1004]],
  ['637-638 69f', [788, 831, 677, 710], [844, 861, 737, 762]],
  ['639-63a 6a0 6fc', [507, 531, 503, 521], [570, 570, 557, 552]],
  ['640', [270, 270, 470, 270], [289, 289, 519, 289]],
  ['641 6a1-6a6', [983, 1098, 447, 495], [1024, 1115, 505, 529]],
  ['642 66f 6a7-6a8', [774, 808, 447, 495], [832, 855, 505, 529]],
  ['643 6ac-6ae', [882, 922, 412, 508], [931, 974, 454, 508]],
  ['644 6b5-6b8', [695, 730, 260, 300], [741, 791, 297, 344]],
  ['645', [484, 562, 525, 578], [548, 661, 582, 624]],
  ['646 6b9-6ba 6bc', [685, 730, 269, 343], [741, 805, 317, 384]],
  ['647', [672, 486, 574, 507], [771, 556, 641, 571]],
  ['678', [1171, 1147, 680, 754], [1291, 1270, 787, 854]],
  ['62a-62b 679 67c-680', [993, 1093, 299, 373], [1024, 1142, 359, 409]],
  ['62c-62e 681-682 684-685', [639, 649, 589, 637], [687, 739, 629, 654]],
  ['683 686-687 6bf', [659, 719, 589, 637], [687, 759, 629, 654]],
  ['63b-63c 6a9 6ab 6af-6b4', [877, 975, 412, 508], [909, 952, 454, 508]],
  ['63d-63f 64a 6cc 6ce 6d1', [760, 736, 299, 373], [821, 800, 359, 409]],
  ['6aa', [1018, 1091, 763, 838], [1034, 1122, 813, 900]],
  ['6bb 6bd', [685, 730, 299, 373], [741, 805, 359, 409]],
  ['6be 6ff', [672, 614, 574, 507], [771, 685, 641, 571]],
  ['6c1-6c2', [405, 479, 269, 438], [471, 586, 317, 515]],
  ['622-623 625 671-673', [235, 289], [271, 316]],
  ['624 648 6c4-6cb 6cf', [447, 472], [498, 524]],
  ['627', [238, 291], [273, 318]],
  ['629 6c0 6d5', [405, 486], [471, 556]],
  ['62f-630 688-690 6ee', [477, 532], [517, 571]],
  ['631-632 691-699 6ef', [367, 396], [409, 450]],
  ['675', [649, 702], [743, 788]],
  ['676-677', [858, 883], [968, 994]],
  ['6c3', [405, 479], [471, 586]],
  ['6cd', [760, 736], [821, 800]],
  ['6d2-6d3', [942, 549], [942, 561]],
  ['621 674', [411], [470]],
  ['660-669 6f0-6f9', [572], [572]],
  ['609', [649], [756]],
  ['60a', [833], [971]],
  ['60c', [328], [323]],
  ['60d', [365], [365]],
  ['61b', [344], [340]],
  ['61d', [604], [579]],
  ['61e', [289], [289]],
  ['61f', [434], [512]],
  ['66a', [473], [541]],
  ['66b-66c', [245], [271]],
  ['66d', [498], [498]],
  ['6d4', [299], [325]],
  ['6e5', [181], [211]],
  ['6e6', [351], [351]],
];

/** Written after a letter so that it does not join the next, as Persian does: it draws nothing. */
const ZERO_WIDTH_NON_JOINER = '\u200c';

const advancesOf = new Map(
  ARABIC_ADVANCES.flatMap(([letters, ...weights]) =>
    letters.split(' ').flatMap((range) => {
      const [first, last = first] = range.split('-').map((end) => Number.parseInt(end, 16));
      return Array.from({ length: last! - first! + 1 }, (_, at) => [first! + at, weights] as const);
    })
  )
);

/**
 * What each grapheme of an Arabic text is set at, Regular or `bold`, its
 * letters joined, in thousandths of an em; null for one that is not in the
 * table, a Latin letter or a space.
 */
export function arabicAdvances(graphemes: readonly string[], bold = false): (number | null)[] {
  const advances = graphemes.map(
    (grapheme) => advancesOf.get(grapheme.codePointAt(0)!)?.[bold ? 1 : 0]
  );
  const joinsNext = graphemes.map(
    (grapheme, at) =>
      advances[at]?.length === 4 &&
      !grapheme.includes(ZERO_WIDTH_NON_JOINER) &&
      (advances[at + 1]?.length ?? 1) > 1
  );
  return advances.map((own, at) =>
    own ? own[(joinsNext[at] ? 2 : 0) + (joinsNext[at - 1] ? 1 : 0)]! : null
  );
}
