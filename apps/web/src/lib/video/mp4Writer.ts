/**
 * An MP4 made picture by picture, in the browser. The browser's own H.264
 * encoder compresses the pictures and Mediabunny puts them in the file; nothing
 * is uploaded.
 *
 * Nothing here waits on a timer: a page nobody is looking at has its timers
 * slowed to a crawl. The encoder's own events are not.
 */
import {
  BufferTarget,
  EncodedPacket,
  EncodedVideoPacketSource,
  Mp4OutputFormat,
  Output,
} from 'mediabunny';
import { sayLimitedRange, withoutDoubledBytes } from './avcHeader';
import { I420_COLORS, i420Length } from './i420';

export interface Mp4Format {
  /** Both sides in pixels, and even: a video keeps one colour for every square of four. */
  width: number;
  height: number;
  fps: number;
  /** Bits a second to aim for. */
  bitrate: number;
}

export interface Mp4Writer {
  /**
   * The next picture, as `i420.ts` says. It is read at once, so its array may be
   * used again. Resolves when there is room for another.
   */
  add(picture: Uint8Array): Promise<void>;
  /** The whole file, once every picture is in it. */
  finish(): Promise<Uint8Array>;
  /** Gives up and frees the encoder. An `add` or `finish` under way rejects with an `AbortError`. */
  cancel(): void;
}

/** Whether this browser can encode such a video. */
export async function canWriteMp4(format: Mp4Format): Promise<boolean> {
  return (await encoderConfig(format)) !== null;
}

/** How many pictures may wait for the encoder. */
const MOST_WAITING = 4;

/** A player can start, or jump, only at a key frame: a picture kept whole. */
const SECONDS_BETWEEN_KEY_FRAMES = 2;

export async function openMp4Writer(format: Mp4Format): Promise<Mp4Writer> {
  const { width, height, fps } = format;
  const config = await encoderConfig(format);
  if (!config) throw new Error(`This browser cannot encode a ${width} × ${height} video.`);

  let pictures = 0;
  const chunks: EncodedChunk[] = [];
  let decoder: VideoDecoderConfig | undefined;

  /** Why nothing more can be done, once that is so. */
  let over: Error | null = null;
  let waiting: (() => void)[] = [];
  const wake = () => {
    const waiters = waiting;
    waiting = [];
    for (const resume of waiters) resume();
  };
  const end = (reason: Error) => {
    over ??= reason;
    if (encoder.state !== 'closed') encoder.close();
    wake();
  };
  const fail = (error: unknown) => {
    end(new Error(`The video encoder stopped: ${error instanceof Error ? error.message : error}`));
  };
  /** Resolves once `ready`, looking again whenever the encoder has news. */
  const until = async (ready: () => boolean) => {
    while (!over && !ready()) await new Promise<void>((resume) => waiting.push(resume));
    if (over) throw over;
  };

  const encoder = new VideoEncoder({
    output(chunk, metadata) {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      chunks.push({ data, type: chunk.type, timestamp: chunk.timestamp });
      decoder ??= metadata?.decoderConfig;
    },
    error: fail,
  });
  encoder.addEventListener('dequeue', wake);
  encoder.configure(config);

  return {
    async add(picture) {
      if (over) throw over;
      if (picture.length !== i420Length(width, height)) {
        throw new Error(`A picture of ${width} × ${height} cannot have ${picture.length} bytes.`);
      }
      const frame = new VideoFrame(picture, {
        format: 'I420',
        codedWidth: width,
        codedHeight: height,
        colorSpace: I420_COLORS,
        timestamp: Math.round((pictures * 1e6) / fps),
        duration: Math.round(1e6 / fps),
      });
      const keyFrame = pictures % Math.round(fps * SECONDS_BETWEEN_KEY_FRAMES) === 0;
      encoder.encode(frame, { keyFrame });
      frame.close();
      pictures += 1;
      await until(() => encoder.encodeQueueSize <= MOST_WAITING);
    },

    async finish() {
      if (over) throw over;
      let flushed = false;
      encoder.flush().then(() => {
        flushed = true;
        wake();
      }, fail);
      await until(() => flushed);
      end(new Error('This video is finished.'));
      // Chrome can lose an encoder and tell only after the flush (Chromium issue 529852980).
      if (!decoder || chunks.length !== pictures) {
        throw new Error(`The video encoder returned ${chunks.length} of ${pictures} pictures.`);
      }
      return mp4File(chunks, decoder, fps);
    },

    cancel() {
      end(new DOMException('The video was stopped.', 'AbortError'));
    },
  };
}

/** A compressed picture: a key frame, or what changed since the ones before it. */
interface EncodedChunk {
  data: Uint8Array;
  type: 'key' | 'delta';
  /** Microseconds. */
  timestamp: number;
}

/** The file, its index in front, so that it plays while it loads. */
async function mp4File(
  chunks: readonly EncodedChunk[],
  decoder: VideoDecoderConfig,
  fps: number
): Promise<Uint8Array> {
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const track = new EncodedVideoPacketSource('avc');
  output.addVideoTrack(track, { frameRate: fps });
  await output.start();
  const decoderConfig = {
    ...decoder,
    colorSpace: I420_COLORS,
    description: sayLimitedRange(withoutDoubledBytes(headerBytes(decoder))),
  };
  const [first] = chunks;
  for (const chunk of chunks) {
    // The first is a key frame at the start, though not every encoder says so:
    // some call it a change, and some start a frame late (Mozilla bug 2082890).
    const type = chunk === first ? 'key' : chunk.type;
    const seconds = (chunk.timestamp - first.timestamp) / 1e6;
    await track.add(new EncodedPacket(chunk.data, type, seconds, 1 / fps), { decoderConfig });
  }
  await output.finalize();
  if (!target.buffer) throw new Error('The video file came out empty.');
  return new Uint8Array(target.buffer);
}

function headerBytes({ description }: VideoDecoderConfig): Uint8Array {
  if (!description) throw new Error('The video encoder gave no header.');
  return ArrayBuffer.isView(description)
    ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength)
    : new Uint8Array(description);
}

/** H.264's kinds of compression, the ones that make the smallest files first: High, Main, Baseline. */
const PROFILES = ['6400', '4d00', '42e0'];

/** H.264's levels, and the squares of 16 pixels each allows in a picture and in a second. */
const LEVELS = [
  { level: 31, inPicture: 3600, inSecond: 108_000 },
  { level: 32, inPicture: 5120, inSecond: 216_000 },
  { level: 40, inPicture: 8192, inSecond: 245_760 },
  { level: 42, inPicture: 8704, inSecond: 522_240 },
  { level: 51, inPicture: 36_864, inSecond: 983_040 },
  { level: 52, inPicture: 36_864, inSecond: 2_073_600 },
];

/** The best of what this browser's encoder says it can do; null when it can do none of it. */
async function encoderConfig(format: Mp4Format): Promise<VideoEncoderConfig | null> {
  const { width, height, fps, bitrate } = format;
  if (typeof VideoEncoder === 'undefined' || width % 2 !== 0 || height % 2 !== 0) return null;
  const squares = Math.ceil(width / 16) * Math.ceil(height / 16);
  const fit = LEVELS.find((it) => squares <= it.inPicture && squares * fps <= it.inSecond);
  if (!fit) return null;
  for (const profile of PROFILES) {
    const config: VideoEncoderConfig = {
      codec: `avc1.${profile}${fit.level.toString(16)}`,
      width,
      height,
      bitrate,
      framerate: fps,
      latencyMode: 'quality',
      avc: { format: 'avc' },
    };
    if (await isSupported(config)) return config;
  }
  return null;
}

/** A browser that throws at the question cannot do it either. */
async function isSupported(config: VideoEncoderConfig): Promise<boolean> {
  try {
    return (await VideoEncoder.isConfigSupported(config)).supported === true;
  } catch {
    return false;
  }
}
