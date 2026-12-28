/**
 * The web app's own modules, for a script that prepares something the app
 * ships: so what it makes is worked out by the code the app draws with and not
 * by a second copy of it.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const WEB = join(REPO, 'apps/web');

/**
 * Run `fn` with a loader for the web app's own modules.
 *
 * Without the app's config, for the reasons `apps/web/scripts/prerender-landing.mjs`
 * gives: nothing in it has to do with running a function, and some of it would act.
 * And with no reload socket: nothing here reloads, and two scripts at once would
 * both want its port.
 */
export async function withWebApp(fn) {
  const vite = await createServer({
    root: WEB,
    configFile: false,
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false },
    logLevel: 'warn',
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    return await fn((path) => vite.ssrLoadModule(path));
  } finally {
    await vite.close();
  }
}

/** One of the app's engines, ready to call: `bridge` is its folder under `src/generated/`. */
export async function engineOf(load, bridge) {
  const module = `src/generated/${bridge}/${bridge.replaceAll('-', '_')}`;
  const wasm = join(WEB, `${module}_bg.wasm`);
  if (!existsSync(wasm)) {
    throw new Error(`build ${bridge} first: npm --workspace @treemaker/web run build:${bridge}`);
  }
  const engine = await load(`/${module}.js`);
  engine.initSync({ module: readFileSync(wasm) });
  return engine;
}
