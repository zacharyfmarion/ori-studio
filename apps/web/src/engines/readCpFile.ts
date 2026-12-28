import { loadCpFile, titleFromFilename } from '../engine/loadCpFile';
import { decodeCpGeometryToSnapshot } from '../engine/oristudioCpGeometry';
import type { OristudioCpDocumentSnapshot } from '../engine/oristudioCpTypes';
import type { ImportedCreasePatternFormat } from '../lib/fileFormats';
import { createCpTaskSession } from './cpTaskSession';

/** How long a file may take to load before it is given up. */
const READ_TIMEOUT_MS = 30_000;

/**
 * The crease pattern in a file, read as Edit opens one, but in an engine of its
 * own that is closed after: a file that hangs or crashes it costs nothing that
 * is open. Rejects for a file the kernel refuses, for one that takes too long,
 * and when `signal` stops it.
 */
export async function readCpFile(
  bytes: Uint8Array,
  name: string,
  format: ImportedCreasePatternFormat,
  signal: AbortSignal = new AbortController().signal
): Promise<OristudioCpDocumentSnapshot> {
  const text = new TextDecoder().decode(bytes);
  const session = await createCpTaskSession(signal);
  try {
    const { client } = session;
    return await session.run(
      async () => {
        const handle = await loadCpFile(client, format, text, { title: titleFromFilename(name) });
        return decodeCpGeometryToSnapshot(await client.documentGeometry(handle));
      },
      signal,
      READ_TIMEOUT_MS
    );
  } finally {
    // Closing it frees whatever it loaded.
    await session.close().catch(() => undefined);
  }
}
