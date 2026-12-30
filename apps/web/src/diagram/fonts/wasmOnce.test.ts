// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { wasmOnce } from './wasmOnce';

afterEach(() => vi.unstubAllGlobals());

describe('wasmOnce', () => {
  it('fetches on the first ask, keeps what it made, and tries again after a failure', async () => {
    const answers = [new Response(null, { status: 503 }), new Response(new Uint8Array([7]))];
    const fetched = vi.fn(async () => answers.shift()!);
    vi.stubGlobal('fetch', fetched);
    const load = wasmOnce('/assets/a.wasm', async (bytes) => ({ first: new Uint8Array(bytes)[0] }));
    expect(fetched).not.toHaveBeenCalled();
    await expect(load()).rejects.toThrow('/assets/a.wasm: 503');
    const [one, two] = await Promise.all([load(), load()]);
    expect(one).toEqual({ first: 7 });
    expect(two).toBe(one);
    expect(fetched).toHaveBeenCalledTimes(2);
  });
});
