import { describe, expect, it, vi } from 'vitest';
import { trimExploriBundle } from '../_lib/explori';

describe('trimming an ExplOri bundle', () => {
  it('drops the pickle, which is 47% of a response and unusable by any client', () => {
    const trimmed = trimExploriBundle({
      query_id: 'x',
      bundle_pickle_b64: 'gASV…',
      results: [],
    }) as Record<string, unknown>;
    expect(trimmed).not.toHaveProperty('bundle_pickle_b64');
    expect(trimmed.query_id).toBe('x');
  });

  it('drops per-result heat, which feeds a normalization upstream no longer uses', () => {
    const trimmed = trimExploriBundle({
      results: [
        { rank: 1, heat: { query: [1, 2], result: [3, 4] }, cp: { vertices: [], edges: [] } },
      ],
    }) as { results: Record<string, unknown>[] };
    expect(trimmed.results[0]).not.toHaveProperty('heat');
    expect(trimmed.results[0].rank).toBe(1);
  });

  it('keeps fields it has never heard of', () => {
    // A removal, not a whitelist: upstream is unversioned and may add fields, and
    // silently discarding them would turn "we do not use that yet" into "we
    // cannot see it".
    const trimmed = trimExploriBundle({
      results: [{ rank: 1, something_new: 42 }],
      also_new: true,
    }) as { results: Record<string, unknown>[]; also_new: boolean };
    expect(trimmed.results[0].something_new).toBe(42);
    expect(trimmed.also_new).toBe(true);
  });

  it('passes a non-object through untouched rather than inventing a shape', () => {
    expect(trimExploriBundle(null)).toBeNull();
    expect(trimExploriBundle([1, 2])).toEqual([1, 2]);
  });
});

/**
 * What the query proxy will and will not pass to upstream.
 *
 * This endpoint is the only thing between the public internet and one person's
 * single machine, so these are about what it *refuses*. Every case below reached
 * that machine before: `db_configs` was checked only for `Array.isArray` and
 * non-empty, and `tree` was re-serialized whole.
 *
 * `callExplori` is stubbed — nothing here contacts upstream.
 */
describe('POST /api/explori/query — what reaches upstream', () => {
  const NODES = [
    { id: 0, x: 0, y: 0 },
    { id: 1, x: 1, y: 0 },
    { id: 2, x: -1, y: 0 },
    { id: 3, x: 0, y: 1 },
    { id: 4, x: 0, y: -1 },
  ];
  const EDGES = [
    { u: 0, v: 1, length: 1 },
    { u: 0, v: 2, length: 1 },
    { u: 0, v: 3, length: 1 },
    { u: 0, v: 4, length: 1 },
  ];

  async function post(body: unknown) {
    vi.resetModules();
    const sent: { body?: string } = {};
    vi.doMock('../_lib/explori', async () => {
      const actual = await vi.importActual<typeof import('../_lib/explori')>('../_lib/explori');
      return {
        ...actual,
        callExplori: async (_env: unknown, call: { body?: string }) => {
          sent.body = call.body;
          return new Response('{}', { status: 200 });
        },
      };
    });
    const { onRequestPost } = await import('../api/explori/query');
    const response = await onRequestPost({
      request: new Request('https://x/api/explori/query', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
      env: {},
    } as never);
    return { response, forwarded: sent.body ? JSON.parse(sent.body) : null };
  }

  const valid = {
    tree: { nodes: NODES, edges: EDGES },
    db_configs: [{ N: 4, symmetry: 'book' }],
    n: 5,
  };

  it('forwards a well-formed query, keeping each edge length', async () => {
    const { response, forwarded } = await post(valid);
    expect(response.status).toBe(200);
    // The length is the query signal — upstream weights the graph by it — so
    // dropping it while rebuilding the body would silently change every result.
    expect(forwarded.tree.edges).toEqual(EDGES);
    expect(forwarded.db_configs).toEqual([{ N: 4, symmetry: 'book' }]);
  });

  it('refuses a symmetry that would escape upstream’s cache path', async () => {
    // Upstream interpolates this into `db_{N}_{sym}` and `pickle.load`s it.
    const { response, forwarded } = await post({
      ...valid,
      db_configs: [{ N: 4, symmetry: '../../../../tmp/x' }],
    });
    expect(response.status).toBe(400);
    expect(forwarded).toBeNull();
  });

  it('refuses more databases than the archive holds', async () => {
    // 5,000 entries in a 2 KB request meant 5,000 index loads on one machine.
    const { response } = await post({
      ...valid,
      db_configs: Array.from({ length: 5000 }, () => ({ N: 4, symmetry: 'none' })),
    });
    expect(response.status).toBe(400);
  });

  it('collapses a repeated database rather than loading it twice', async () => {
    const { forwarded } = await post({
      ...valid,
      db_configs: [
        { N: 4, symmetry: 'book' },
        { N: 4, symmetry: 'book' },
      ],
    });
    expect(forwarded.db_configs).toEqual([{ N: 4, symmetry: 'book' }]);
  });

  it('refuses a branch whose endpoint names no node', async () => {
    // This raised a KeyError out of upstream's handler thread.
    const { response } = await post({
      ...valid,
      tree: { nodes: NODES, edges: [...EDGES.slice(1), { u: 0, v: 999, length: 1 }] },
    });
    expect(response.status).toBe(400);
  });

  it('drops sibling keys instead of relaying them', async () => {
    const { forwarded } = await post({
      ...valid,
      tree: { ...valid.tree, pad: 'x'.repeat(10_000) },
      unexpected: 'y'.repeat(10_000),
    });
    expect(Object.keys(forwarded)).toEqual(['tree', 'db_configs', 'n']);
    expect(Object.keys(forwarded.tree)).toEqual(['nodes', 'edges']);
  });

  it('refuses an oversized body by its declared length', async () => {
    vi.resetModules();
    const { onRequestPost } = await import('../api/explori/query');
    const request = new Request('https://x/api/explori/query', {
      method: 'POST',
      body: JSON.stringify(valid),
      headers: { 'Content-Length': String(1024 * 1024) },
    });
    const response = await onRequestPost({ request, env: {} } as never);
    expect(response.status).toBe(413);
  });

  it('refuses a non-finite coordinate', async () => {
    const { response } = await post({
      ...valid,
      tree: { nodes: [...NODES.slice(1), { id: 0, x: 'NaN', y: 0 }], edges: EDGES },
    });
    expect(response.status).toBe(400);
  });
});

/**
 * The proxy must accept what our own client sends.
 *
 * The `db_configs` cap was counted off the UI grid — four sizes times three
 * symmetries — and the client sends *thirteen* when every symmetry is selected,
 * because it expands `5 book` into `5 book` + `6 book` to match a fold upstream
 * does. So the one selection that asks for the whole archive was rejected with
 * "That is more databases than exist."
 *
 * The payload here is built by the client's own functions rather than written
 * out by hand, which is the only version of this test that would have caught it:
 * a hand-written fixture would have encoded the same wrong assumption.
 */
describe('POST /api/explori/query — accepts what the client actually sends', () => {
  const NODES = [
    { id: 0, x: 0, y: 0 },
    { id: 1, x: 1, y: 0 },
    { id: 2, x: -1, y: 0 },
    { id: 3, x: 0, y: 1 },
    { id: 4, x: 0, y: -1 },
  ];
  const EDGES = [
    { u: 0, v: 1, length: 1 },
    { u: 0, v: 2, length: 1 },
    { u: 0, v: 3, length: 1 },
    { u: 0, v: 4, length: 1 },
  ];

  async function send(dbConfigs: unknown) {
    vi.resetModules();
    const sent: { body?: string } = {};
    vi.doMock('../_lib/explori', async () => {
      const actual = await vi.importActual<typeof import('../_lib/explori')>('../_lib/explori');
      return {
        ...actual,
        callExplori: async (_env: unknown, call: { body?: string }) => {
          sent.body = call.body;
          return new Response('{}', { status: 200 });
        },
      };
    });
    const { onRequestPost } = await import('../api/explori/query');
    const response = await onRequestPost({
      request: new Request('https://x/api/explori/query', {
        method: 'POST',
        body: JSON.stringify({
          tree: { nodes: NODES, edges: EDGES },
          db_configs: dbConfigs,
          n: 5,
        }),
      }),
      env: {},
    } as never);
    return { response, forwarded: sent.body ? JSON.parse(sent.body) : null };
  }

  it('accepts every database the UI can select, expansion included', async () => {
    const [{ DEFAULT_DB_CONFIGS }, { exploriDbConfigsForQuery }] = await Promise.all([
      import('../../src/explori/document'),
      import('../../src/explori/exploriService'),
    ]);
    const everything = exploriDbConfigsForQuery(DEFAULT_DB_CONFIGS);
    // The expansion is the whole point: this is strictly more than the grid.
    expect(everything.length).toBeGreaterThan(DEFAULT_DB_CONFIGS.length);

    const { response, forwarded } = await send(everything);
    expect(response.status).toBe(200);
    expect(forwarded.db_configs).toHaveLength(everything.length);
  });

  it('still refuses an array long enough to be an attack', async () => {
    const { response } = await send(
      Array.from({ length: 5000 }, () => ({ N: 4, symmetry: 'none' }))
    );
    expect(response.status).toBe(400);
  });

  it('collapses duplicates, so upstream loads each index once', async () => {
    // The real bound on upstream work, whatever the array length.
    const { forwarded } = await send(
      Array.from({ length: 200 }, (_, i) => ({ N: 2 + (i % 4), symmetry: 'book' }))
    );
    expect(forwarded.db_configs).toHaveLength(4);
  });
});

/**
 * The desktop shell calls this proxy from `tauri://localhost`, so every answer
 * has to be readable cross-origin — the refusals included, or a refused query
 * on the desktop reads as "could not reach" rather than as the refusal it is.
 * `fetch` is stubbed so nothing here contacts upstream.
 */
describe('CORS — the desktop shell reads this proxy from its own origin', () => {
  async function load() {
    vi.resetModules();
    // The suites above stub `callExplori`; this one needs the real one.
    vi.doUnmock('../_lib/explori');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"query_id":"q","results":[]}', { status: 200 }))
    );
    return {
      query: await import('../api/explori/query'),
      tiling: await import('../api/explori/tiling'),
    };
  }

  it('answers a preflight for a JSON POST and a GET', async () => {
    const { query, tiling } = await load();
    for (const route of [query, tiling]) {
      const response = await route.onRequestOptions();
      expect(response.status).toBe(204);
      expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
      expect(response.headers.get('Access-Control-Allow-Methods')).toContain('POST');
      expect(response.headers.get('Access-Control-Allow-Headers')).toContain('Content-Type');
    }
  });

  it('marks a result, a refusal and a tiling readable from any origin', async () => {
    const { query, tiling } = await load();
    const post = (body: unknown) =>
      query.onRequestPost({
        request: new Request('https://x/api/explori/query', {
          method: 'POST',
          body: JSON.stringify(body),
        }),
        env: {},
      } as never);
    const nodes = [0, 1, 2, 3, 4].map((id) => ({ id, x: id, y: 0 }));
    const edges = [1, 2, 3, 4].map((v) => ({ u: 0, v, length: 1 }));

    const result = await post({ tree: { nodes, edges }, db_configs: [{ N: 4, symmetry: 'book' }] });
    expect(result.status).toBe(200);
    expect(result.headers.get('Access-Control-Allow-Origin')).toBe('*');

    const refusal = await post({ tree: { nodes, edges: [] }, db_configs: [] });
    expect(refusal.status).toBe(400);
    expect(refusal.headers.get('Access-Control-Allow-Origin')).toBe('*');

    const one = await tiling.onRequestGet({
      request: new Request('https://x/api/explori/tiling?id=1&N=4&sym=book'),
      env: {},
    } as never);
    expect(one.status).toBe(200);
    expect(one.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(one.headers.get('Cache-Control')).toContain('immutable');

    vi.unstubAllGlobals();
  });
});
