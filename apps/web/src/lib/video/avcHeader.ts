/**
 * The header an H.264 encoder hands out for its film
 * (`VideoDecoderConfig.description`), put right where a browser gets it wrong.
 *
 * It is six bytes (a version, the profile and level, two counts), then the
 * film's settings and the pictures' settings (H.264's sequence and picture
 * parameter sets), each after its length.
 */

const SETTINGS_AT = 6;

/** The settings that start at `at`, where their length is. */
function settingsAt(header: Uint8Array, at: number): Uint8Array {
  const length = (header[at] << 8) | header[at + 1];
  return header.subarray(at + 2, at + 2 + length);
}

/** The header with the settings that start at `at` replaced. */
function withSettings(header: Uint8Array, at: number, settings: Uint8Array): Uint8Array {
  const after = at + 2 + settingsAt(header, at).length;
  return Uint8Array.from([
    ...header.subarray(0, at),
    settings.length >> 8,
    settings.length & 255,
    ...settings,
    ...header.subarray(after),
  ]);
}

/**
 * The header with the first byte of both settings written once. Some Firefox
 * encoders write it twice (Mozilla bug 2082867), and then nothing plays the
 * film.
 */
export function withoutDoubledBytes(header: Uint8Array): Uint8Array {
  const film = settingsAt(header, SETTINGS_AT);
  // The second byte is the profile, and no profile has the first byte's number.
  if (film[0] !== film[1]) return header;
  const single = withSettings(header, SETTINGS_AT, film.subarray(1));
  const picturesAt = SETTINGS_AT + 2 + (film.length - 1) + 1;
  return withSettings(single, picturesAt, settingsAt(single, picturesAt).subarray(1));
}

/**
 * The header saying that the pictures are in the limited range, as `writeI420`
 * makes them. macOS's system web view says the full range whatever it is given,
 * and a player that believes it shows white paper gray.
 */
export function sayLimitedRange(header: Uint8Array): Uint8Array {
  const film = settingsAt(header, SETTINGS_AT);
  // A 3 after two zeros says nothing: it keeps them from reading as the start of
  // something new. The bit cleared here always has a 1 close on either side, so
  // it never leaves two zeros that would need another.
  const places = [...film.keys()].filter(
    (i) => film[i] !== 3 || film[i - 1] !== 0 || film[i - 2] !== 0
  );
  const at = fullRangeBit(Uint8Array.from(places, (i) => film[i]));
  if (at === null) return header;
  const right = header.slice();
  right[SETTINGS_AT + 2 + places[at >> 3]] &= ~(128 >> (at & 7));
  return right;
}

/** The profiles whose settings begin with how the pixels are kept. */
const PIXEL_FORMAT_PROFILES = [44, 83, 86, 100, 110, 118, 122, 128, 134, 135, 138, 139, 244];

/**
 * The bit that says "full range", by its place in the film's settings; null
 * when they say limited, or say nothing, which means limited. Everything before
 * it has to be read to know where it is.
 */
function fullRangeBit(film: Uint8Array): number | null {
  let at = 0;
  const bit = () => {
    if (at >= film.length * 8) throw new RangeError('The H.264 header ends too soon.');
    const value = (film[at >> 3] >> (7 - (at & 7))) & 1;
    at += 1;
    return value;
  };
  const bits = (count: number) => {
    let value = 0;
    for (let i = 0; i < count; i += 1) value = value * 2 + bit();
    return value;
  };
  /** A number of any size: as many zeros as it has bits, a one, and its bits. */
  const number = () => {
    let size = 0;
    while (bit() === 0) size += 1;
    return 2 ** size - 1 + bits(size);
  };
  const numbers = (count: number) => {
    for (let i = 0; i < count; i += 1) number();
  };

  bits(8); // what these settings are
  const profile = bits(8);
  bits(16); // constraints, level
  number(); // the settings' own number
  if (PIXEL_FORMAT_PROFILES.includes(profile)) {
    if (number() === 3) bit(); // colour for every pixel
    numbers(2); // bits a pixel
    bit(); // lossless
    if (bit()) return null; // tables of its own, which no browser's encoder writes
  }
  number(); // how pictures are numbered
  const order = number();
  if (order === 0) number();
  if (order === 1) {
    bit();
    numbers(2);
    numbers(number());
  }
  number(); // pictures kept for reference
  bit(); // gaps allowed
  numbers(2); // width, height
  if (bit() === 0) bit(); // interlaced
  bit(); // how motion is inferred
  if (bit()) numbers(4); // cropping
  if (bit() === 0) return null; // nothing about how to show it
  if (bit() && bits(8) === 255) bits(32); // the pixels' shape
  if (bit()) bit(); // overscan
  if (bit() === 0) return null; // nothing about brightness and colour
  bits(3); // the kind of signal
  return bit() ? at - 1 : null;
}
