import { BufferSource, EncodedPacketSink, Input, MP4 } from 'mediabunny';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canWriteMp4, openMp4Writer, type Mp4Format } from './mp4Writer';

const SMALL: Mp4Format = { width: 16, height: 16, fps: 30, bitrate: 1_000_000 };
const SQUARE: Mp4Format = { width: 1080, height: 1080, fps: 30, bitrate: 4_000_000 };

/** What macOS's system web view hands out: right but for the bit that says the range is full. */
const HEADER = '01640020ffe1001127640020ac5650110089e5966e0404040401000428ee3cb0fdf8f800';

const gray = (level: number) => new Uint8Array(SMALL.width * SMALL.height * 4).fill(level);
const WHITE = gray(255);
const BLACK = gray(0);

interface Given {
  brightness: number;
  keyFrame: boolean;
  timestamp: number;
}

/** A browser's encoder that keeps up by itself, or works only when told to. */
class StandInEncoder extends EventTarget {
  static latest: StandInEncoder;
  static keepsUp = true;
  static supports = (_config: VideoEncoderConfig) => true;
  static isConfigSupported = async (config: VideoEncoderConfig) => ({
    supported: StandInEncoder.supports(config),
    config,
  });

  state = 'unconfigured';
  codec = '';
  readonly given: Given[] = [];
  /** What it calls its first picture, how late it says the pictures are, and the first it loses. */
  faults = { firstType: 'key', late: 0, lostFrom: Infinity };
  private done = 0;
  private readonly closed: (() => void)[] = [];

  constructor(private readonly init: VideoEncoderInit) {
    super();
    StandInEncoder.latest = this;
  }

  get encodeQueueSize() {
    return this.given.length - this.done;
  }

  configure({ codec }: VideoEncoderConfig) {
    this.codec = codec;
    this.state = 'configured';
  }

  encode(frame: StandInFrame, { keyFrame }: { keyFrame: boolean }) {
    this.given.push({ brightness: frame.brightness, keyFrame, timestamp: frame.timestamp });
    if (StandInEncoder.keepsUp) queueMicrotask(() => this.work(1));
  }

  /** Compresses the next pictures that are waiting. */
  work(count: number) {
    for (let i = 0; i < count && this.state === 'configured' && this.encodeQueueSize > 0; i += 1) {
      const { keyFrame, timestamp } = this.given[this.done];
      const data = Uint8Array.of(0, 0, 0, 2, keyFrame ? 0x65 : 0x41, this.done & 255);
      const type = this.done === 0 ? this.faults.firstType : keyFrame ? 'key' : 'delta';
      const chunk = {
        type,
        timestamp: timestamp + this.faults.late,
        byteLength: data.length,
        copyTo: (out: Uint8Array) => out.set(data),
      };
      const decoderConfig = {
        codec: this.codec,
        codedWidth: SMALL.width,
        codedHeight: SMALL.height,
        description: Uint8Array.from(Buffer.from(HEADER, 'hex')).buffer,
      };
      if (this.done < this.faults.lostFrom) {
        this.init.output(
          chunk as unknown as EncodedVideoChunk,
          this.done === 0 ? { decoderConfig } : {}
        );
      }
      this.done += 1;
      this.dispatchEvent(new Event('dequeue'));
    }
  }

  flush() {
    if (StandInEncoder.keepsUp) this.work(Infinity);
    return new Promise<void>((resolve, reject) => {
      if (this.encodeQueueSize === 0) resolve();
      this.closed.push(() => reject(new DOMException('Closed.', 'AbortError')));
    });
  }

  /** As when the system takes the encoder away. */
  stop(message: string) {
    this.close();
    this.init.error(new DOMException(message, 'EncodingError'));
  }

  close() {
    this.state = 'closed';
    for (const tell of this.closed) tell();
  }
}

class StandInFrame {
  readonly brightness: number;
  readonly timestamp: number;
  constructor([brightness]: Uint8Array, { timestamp }: VideoFrameBufferInit) {
    this.brightness = brightness;
    this.timestamp = timestamp;
  }
  close() {}
}

beforeEach(() => {
  StandInEncoder.keepsUp = true;
  StandInEncoder.supports = () => true;
  vi.stubGlobal('VideoEncoder', StandInEncoder);
  vi.stubGlobal('VideoFrame', StandInFrame);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** What a player finds in a file. */
async function played(file: Uint8Array) {
  const input = new Input({ source: new BufferSource(file), formats: [MP4] });
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw new Error('the file has no video');
  const packets = [];
  for await (const packet of new EncodedPacketSink(track).packets()) packets.push(packet);
  const decoder = await track.getDecoderConfig();
  return {
    seconds: await track.computeDuration(),
    times: packets.map((packet) => packet.timestamp),
    order: packets.map((packet) => packet.data[5]),
    keyFrames: packets.flatMap((packet, i) => (packet.type === 'key' ? [i] : [])),
    size: [await track.getCodedWidth(), await track.getCodedHeight()],
    colors: await track.getColorSpace(),
    header: Buffer.from(decoder?.description as Uint8Array).toString('hex'),
  };
}

/** Long enough for everything already on its way to arrive. */
const settled = () => new Promise((resolve) => setImmediate(resolve));

describe('the file', () => {
  it('plays every picture in order, for a frame each, with a key frame every two seconds', async () => {
    const writer = await openMp4Writer(SMALL);
    for (let i = 0; i < 75; i += 1) await writer.add(i % 2 ? WHITE : BLACK);
    const film = await played(await writer.finish());

    expect(film.order).toEqual(Array.from({ length: 75 }, (_, i) => i));
    expect(film.times).toEqual(Array.from({ length: 75 }, (_, i) => expect.closeTo(i / 30, 6)));
    expect(film.seconds).toBeCloseTo(2.5, 6);
    expect(film.keyFrames).toEqual([0, 60]);
    expect(film.size).toEqual([16, 16]);
  });

  it('says how to read its colors, wherever a player looks', async () => {
    const writer = await openMp4Writer(SMALL);
    await writer.add(WHITE);
    const film = await played(await writer.finish());

    expect(film.colors).toEqual({
      primaries: 'bt709',
      transfer: 'iec61966-2-1',
      matrix: 'bt709',
      fullRange: false,
    });
    expect(film.header).toBe(HEADER.replace('e5966e', 'e5966a'));
  });

  it('has its index in front, so it plays while it loads', async () => {
    const writer = await openMp4Writer(SMALL);
    await writer.add(WHITE);
    const text = Buffer.from(await writer.finish()).toString('latin1');

    expect(text.indexOf('moov')).toBeGreaterThan(0);
    expect(text.indexOf('moov')).toBeLessThan(text.indexOf('mdat'));
  });

  it('starts at once with a key frame, whatever the encoder calls its first picture', async () => {
    const writer = await openMp4Writer(SMALL);
    Object.assign(StandInEncoder.latest.faults, { firstType: 'delta', late: 33_333 });
    await writer.add(WHITE);
    await writer.add(BLACK);
    const film = await played(await writer.finish());

    expect(film.times).toEqual([0, expect.closeTo(1 / 30, 6)]);
    expect(film.keyFrames).toEqual([0]);
  });
});

describe('the pictures', () => {
  const brightness = () => StandInEncoder.latest.given.map((picture) => picture.brightness);

  it('shows the last picture again when there is no new one', async () => {
    const writer = await openMp4Writer(SMALL);
    await writer.add(WHITE);
    await writer.add(null);
    await writer.add(BLACK);
    await writer.add(null);

    expect(brightness()).toEqual([235, 235, 16, 16]);
    expect((await played(await writer.finish())).seconds).toBeCloseTo(4 / 30, 6);
  });

  it('reads the pixels at once, so their array can be used for the next picture', async () => {
    const writer = await openMp4Writer(SMALL);
    const pixels = gray(255);
    const added = writer.add(pixels);
    pixels.fill(0);
    await added;
    await writer.add(null);

    expect(brightness()).toEqual([235, 235]);
  });

  it('takes the bottom row first when asked to', async () => {
    const pixels = gray(0);
    pixels.fill(255, pixels.length / 2);
    const upright = await openMp4Writer(SMALL);
    await upright.add(pixels);
    expect(brightness()).toEqual([16]);

    const flipped = await openMp4Writer(SMALL, { bottomRowFirst: true });
    await flipped.add(pixels);
    expect(brightness()).toEqual([235]);
  });

  it('refuses a picture of another size, and a repeat of none', async () => {
    const writer = await openMp4Writer(SMALL);
    await expect(writer.add(null)).rejects.toThrow('no last picture');
    await expect(writer.add(new Uint8Array(12))).rejects.toThrow('16 × 16');
  });
});

describe('an encoder that falls behind', () => {
  /** Pictures added until the writer holds one back, and that one's promise. */
  async function heldBack() {
    StandInEncoder.keepsUp = false;
    const writer = await openMp4Writer(SMALL);
    for (let i = 0; i < 4; i += 1) await writer.add(WHITE);
    const outcome = { settled: false };
    const adding = writer.add(WHITE).finally(() => {
      outcome.settled = true;
    });
    adding.catch(() => undefined);
    await settled();
    expect(outcome.settled).toBe(false);
    return { writer, adding, encoder: StandInEncoder.latest };
  }

  it('is given no more until it has room', async () => {
    const { adding, encoder } = await heldBack();
    encoder.work(1);
    await expect(adding).resolves.toBeUndefined();
  });

  it('stops the writer when it stops, and the reason is passed on', async () => {
    const { writer, adding, encoder } = await heldBack();
    encoder.stop('out of memory');

    const reason = new Error('The video encoder stopped: out of memory');
    await expect(adding).rejects.toEqual(reason);
    await expect(writer.add(WHITE)).rejects.toEqual(reason);
    await expect(writer.finish()).rejects.toEqual(reason);
  });

  it('is let go when the video is given up, with nobody left waiting', async () => {
    const { writer, adding, encoder } = await heldBack();
    writer.cancel();

    await expect(adding).rejects.toMatchObject({ name: 'AbortError' });
    await expect(writer.finish()).rejects.toMatchObject({ name: 'AbortError' });
    expect(encoder.state).toBe('closed');
  });
});

describe('finishing', () => {
  /** A video with one picture that the encoder has still to compress. */
  async function finishing() {
    StandInEncoder.keepsUp = false;
    const writer = await openMp4Writer(SMALL);
    await writer.add(WHITE);
    const file = writer.finish();
    file.catch(() => undefined);
    return { writer, file, encoder: StandInEncoder.latest };
  }

  it('fails when the encoder stops on the last pictures', async () => {
    const { file, encoder } = await finishing();
    encoder.stop('the device was lost');
    await expect(file).rejects.toThrow('The video encoder stopped');
  });

  it('can still be given up', async () => {
    const { writer, file } = await finishing();
    writer.cancel();
    await expect(file).rejects.toMatchObject({ name: 'AbortError', message: /was stopped/ });
  });

  it('fails when pictures are missing, rather than giving a shorter film', async () => {
    const writer = await openMp4Writer(SMALL);
    StandInEncoder.latest.faults.lostFrom = 1;
    await writer.add(WHITE);
    await writer.add(BLACK);

    await expect(writer.finish()).rejects.toThrow('returned 1 of 2 pictures');
  });

  it('frees the encoder', async () => {
    const writer = await openMp4Writer(SMALL);
    await writer.add(WHITE);
    await writer.finish();

    expect(StandInEncoder.latest.state).toBe('closed');
    await expect(writer.add(WHITE)).rejects.toThrow('finished');
  });
});

describe('what a browser can write', () => {
  it.each<[size: string, format: Mp4Format, codec: string]>([
    ['1080 × 1080', SQUARE, 'avc1.640020'],
    ['1920 × 1080', { ...SQUARE, width: 1920 }, 'avc1.640028'],
    ['1080 × 1920', { ...SQUARE, height: 1920 }, 'avc1.640028'],
    ['1920 × 1080 at 60', { ...SQUARE, width: 1920, fps: 60 }, 'avc1.64002a'],
  ])('asks for no more than %s needs', async (_size, format, codec) => {
    await openMp4Writer(format);
    expect(StandInEncoder.latest.codec).toBe(codec);
  });

  it('settles for a plainer kind of H.264 where the best is missing', async () => {
    StandInEncoder.supports = ({ codec }) => codec.startsWith('avc1.42');
    expect(await canWriteMp4(SQUARE)).toBe(true);
    await openMp4Writer(SQUARE);
    expect(StandInEncoder.latest.codec).toBe('avc1.42e020');
  });

  it.each<[reason: string, format: Mp4Format]>([
    ['an odd width', { ...SQUARE, width: 1079 }],
    ['an odd height', { ...SQUARE, height: 1081 }],
    ['a size H.264 does not go to', { ...SQUARE, width: 16_384, height: 16_384 }],
  ])('refuses %s', async (_reason, format) => {
    expect(await canWriteMp4(format)).toBe(false);
    await expect(openMp4Writer(format)).rejects.toThrow('cannot encode');
  });

  it('says no where the browser has no H.264, or no encoder at all', async () => {
    StandInEncoder.supports = () => false;
    expect(await canWriteMp4(SQUARE)).toBe(false);
    vi.stubGlobal('VideoEncoder', undefined);
    expect(await canWriteMp4(SQUARE)).toBe(false);
  });
});
