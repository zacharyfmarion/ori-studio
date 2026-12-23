#!/usr/bin/env node
/**
 * Post-deploy smoke test for the model store (`/models/*`).
 *
 * A deploy whose Function uploaded, but whose bucket binding is missing, or
 * whose registry was never published, reports success and then fails the
 * first user who opens Detect. This asks the deployed origin the three
 * questions that user's browser will: is there a registry, does it name a
 * current model whose manifest is served, and does the model's first byte
 * come back with the headers the page needs (a ranged 206, the total size,
 * and a cross-origin resource policy that satisfies `require-corp`).
 *
 * Read-only, checks both compatibility channels, no full model download.
 *
 * Usage: models-smoke.mjs <deployment-url>
 */

const base = process.argv[2]?.replace(/\/+$/, '');
if (!base) {
  console.error('usage: models-smoke.mjs <deployment-url>');
  process.exit(2);
}

// As long as share-smoke.mjs waits, for the reason it gives: for about a minute after a deploy,
// any request can land on a Cloudflare machine that does not have the deployment yet, and gets
// Cloudflare's own `404 text/html`. A real fault fails every try and only costs the wait.
const DEADLINE_MS = Number(process.env.MODELS_SMOKE_TIMEOUT_MS) || 180_000;
const RETRY_DELAY_MS = 3_000;

const got = (response) => `got ${response.status} ${response.headers.get('content-type')}`;

async function probe(registryKey) {
  const results = [];
  const check = (name, ok, detail) => results.push({ name, ok: Boolean(ok), detail });

  const registryResponse = await fetch(`${base}/models/${registryKey}`, {
    signal: AbortSignal.timeout(10000),
  });
  const registry = registryResponse.ok ? await registryResponse.json().catch(() => null) : null;
  check(
    `${registryKey} is served`,
    registryResponse.ok && registry?.schema === 'oristudio/cp-detect-model-registry/v1',
    `${got(registryResponse)} — 200 text/html means the Function did not upload; 404 text/html means ` +
      'this host is not serving this deployment; 404 JSON means registry.json was never published ' +
      '(scripts/cp-detect/publish-model.mjs); 500 means MODELS_R2 is not bound'
  );

  const family = registry?.families?.['cp-detector'];
  const current = family?.versions?.find((version) => version.id === family.current);
  check(
    `${registryKey} names a current cp-detector`,
    Boolean(current),
    `current=${family?.current ?? 'none'}`
  );

  if (current) {
    const manifestResponse = await fetch(
      new URL(current.manifest_url, `${base}/models/${registryKey}`),
      { signal: AbortSignal.timeout(10000) }
    );
    const manifest = manifestResponse.ok ? await manifestResponse.json().catch(() => null) : null;
    check(
      'the current manifest is served and matches',
      manifest?.id === current.id && manifest?.model?.sha256 === current.sha256,
      got(manifestResponse)
    );

    if (registryKey === 'registry.json') {
      check(
        'legacy clients retain a compatible model',
        manifest?.outputs && !('pixel_evidence' in manifest.outputs)
      );
    }

    const modelUrl = new URL(current.model_url, `${base}/models/${registryKey}`);
    const probe = await fetch(modelUrl, {
      headers: { Range: 'bytes=0-0' },
      signal: AbortSignal.timeout(10000),
    });
    const total = Number(/\/(\d+)$/.exec(probe.headers.get('content-range') ?? '')?.[1] ?? 0);
    check(
      'the model answers a first-byte probe with its size and the isolation headers',
      probe.status === 206 &&
        total === current.size_bytes &&
        probe.headers.get('cross-origin-resource-policy') === 'cross-origin' &&
        (probe.headers.get('cache-control') ?? '').includes('immutable'),
      `${got(probe)}, content-range ${probe.headers.get('content-range')}, CORP ${probe.headers.get('cross-origin-resource-policy')}`
    );
  }

  return results;
}

// The complete check every time: two requests of one try can reach machines that disagree.
const deadline = Date.now() + DEADLINE_MS;
let results = [];
let attempts = 0;
for (;;) {
  attempts += 1;
  try {
    results = [...(await probe('registry.json')), ...(await probe('registry-pixel-v1.json'))];
  } catch (error) {
    results = [{ name: 'model store responds', ok: false, detail: String(error) }];
  }
  if (results.every((result) => result.ok) || Date.now() >= deadline) break;
  await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
}

let failed = 0;
for (const result of results) {
  console.log(
    `${result.ok ? 'ok  ' : 'FAIL'} ${result.name}${result.ok ? '' : `\n     ${result.detail}`}`
  );
  if (!result.ok) failed += 1;
}
console.log(
  `\nmodel store smoke ${failed === 0 ? 'passed' : 'FAILED'}: ${results.length - failed} of ` +
    `${results.length} checks${attempts === 1 ? '' : ` (${attempts} attempts)`}`
);
process.exit(failed === 0 ? 0 : 1);
