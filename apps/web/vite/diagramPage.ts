/**
 * `virtual:diagram-page`: the script and the styles of the page that a diagram is
 * exported as, for the file to have in it (`src/diagram/webPage/webPageFile.ts`).
 *
 * They are a page of their own and not a part of the app's, so they are bundled
 * by themselves, as the service worker is. They come to the app as text, in a
 * chunk that is loaded with the export, and with the script's hash, by which the
 * file says that it runs no other.
 */
import { createHash } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { build, type Plugin } from 'vite';
import { generateScopedName } from '../scripts/cssModuleNames.mjs';

const ID = 'virtual:diagram-page';
const RESOLVED = `\0${ID}`;

/** Whoever folds from it may have an older phone or tablet than its author's computer. */
const TARGET = ['safari15.4', 'chrome105', 'edge105', 'firefox110'];

export function diagramPage(entry: string): Plugin {
  const bundled = new Set<string>();
  return {
    name: 'ori-diagram-page',
    resolveId: (id) => (id === ID ? RESOLVED : null),
    async load(id) {
      if (id !== RESOLVED) return null;
      const { modules, ...page } = await bundlePage(entry);
      for (const file of modules) {
        if (file.includes('/node_modules/')) continue;
        bundled.add(file);
        this.addWatchFile(file);
      }
      return Object.entries(page)
        .map(([name, text]) => `export const ${name} = ${JSON.stringify(text)};\n`)
        .join('');
    },
    configureServer({ watcher, moduleGraph }) {
      // None of them is a module of the app's, so that a change to one reloads nothing by itself.
      watcher.on('change', (file) => {
        const page = bundled.has(file) && moduleGraph.getModuleById(RESOLVED);
        if (page) moduleGraph.invalidateModule(page);
      });
    },
  };
}

/** Code that does not end the element it is in: the same to the script, in its strings and its patterns. */
export const insideScript = (code: string) => code.replace(/<(?=\/script|!--)/gi, '\\x3c');

/** `modules` are the files that are in it, those of packages too. */
export async function bundlePage(entry: string) {
  const output = await build({
    configFile: false,
    logLevel: 'warn',
    css: { modules: { generateScopedName } },
    build: {
      write: false,
      target: TARGET,
      cssMinify: 'esbuild',
      lib: { entry, formats: ['iife'], name: 'oriDiagramPage', cssFileName: 'page' },
    },
  });
  const built = Array.isArray(output) ? output[0] : output;
  if (!built || !('output' in built)) throw new Error(`${entry} produced a watcher, not a build`);
  const chunks = built.output.filter((one) => one.type === 'chunk');
  const styles = built.output.filter((one) => one.type === 'asset');
  if (chunks.length !== 1 || styles.length !== 1) {
    throw new Error(
      `The diagram page has to be one script and one stylesheet, and came out as ${built.output.map(({ fileName }) => fileName).join(', ')}`
    );
  }
  const script = insideScript(chunks[0]!.code);
  return {
    script,
    scriptHash: `sha256-${createHash('sha256').update(script).digest('base64')}`,
    style: String(styles[0]!.source),
    modules: chunks[0]!.moduleIds.map((file) => file.split('?')[0]!).filter(isAbsolute),
  };
}
