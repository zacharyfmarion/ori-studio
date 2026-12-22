/**
 * The Diagram reads Edit in one place.
 *
 * A step may keep a pattern of its own, and a line that reads the pattern open
 * in Edit would treat that step as linked to it: the wrong status, the wrong
 * sheet, the wrong picture, and nothing to say so. So the Diagram's code asks
 * `editPattern` (`store/workspaceStore/diagramPatternSources.ts`) or, in a
 * view, `useEditPattern`, and this fails on a new read anywhere else.
 *
 * Most reads are fields of the store, which import nothing, so it looks for
 * names in the code: not in comments, types or strings.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// Vitest's root is `apps/web`.
const SRC = resolve(process.cwd(), 'src');

/** Names that reach Edit's pattern, its figures, its view or its engine. */
const EDIT_NAMES: readonly RegExp[] = [
  // Its state and its verbs: `oristudioCpDocument`, `refreshOristudioCpDocument`.
  /^oristudioCp[A-Z]/,
  /^[a-z]\w*OristudioCp/,
  /^selectCp[A-Z]/,
  // Sheets, which are fetched from Edit's handle whatever document they are asked for.
  /^(ensure|peek|use)Cp(Sheet|Pattern)/,
  // The kernel its document is loaded in, and the figures held there.
  /^createCp\w*Runtime$/,
  /^(retain|release)FoldedFigureHandles?$/,
  /^foldedFigureHandleEpoch$/,
  /^figuresGivenOrder$/,
  /^(onEngineLost|abandonOnEngineLoss)$/,
];

interface Allowed {
  /** The names it may use; every one, for a file that is Edit's side of the Diagram. */
  names: readonly string[] | 'all';
  why: string;
}

/**
 * What reads Edit all the same. A new entry needs a reason a step with its own
 * pattern is safe from it; "the test failed" is not one.
 */
const ALLOWED: Record<string, Allowed> = {
  'store/workspaceStore/diagramPatternSources.ts': {
    names: 'all',
    why: 'Edit’s pattern, as the Diagram asks for it.',
  },
  'diagram/capture/useEditPattern.ts': {
    names: 'all',
    why: 'The same, for a view that follows it.',
  },
  'store/workspaceStore/diagramBatchImport.ts': {
    names: 'all',
    why: 'Import draws what it reads into Edit’s pattern, and undoes it there.',
  },
  'diagram/capture/useDiagramPatternSheets.ts': {
    names: ['useCpPatternSheets'],
    why: 'The sheets a step can be linked to are Edit’s.',
  },
  'diagram/references/referencesPulledSteps.ts': {
    names: ['oristudioCpDocument', 'ensureCpSheetIndex', 'abandonOnEngineLoss'],
    why: 'References plans the pattern open in Edit.',
  },
  'diagram/references/useReferencesSheets.ts': {
    names: ['oristudioCpDocument'],
    why: 'References plans the pattern open in Edit.',
  },
  'components/diagram/DiagramReferencesBrowser.tsx': {
    names: ['oristudioCpDocument'],
    why: 'References plans the pattern open in Edit.',
  },
  'diagram/capture/stepSolutionCursor.ts': {
    names: ['oristudioCpDocument'],
    why: 'Only compares it: a solution list is let go when Edit’s pattern changes.',
  },
  'store/workspaceStore/slices/diagramSlice.ts': {
    names: ['oristudioCpDocument'],
    why: 'Only compares it: tells the solution lists that it changed.',
  },
  'diagram/capture/captureGivenOrder.ts': {
    names: ['figuresGivenOrder'],
    why: 'Where it is written: handed the figures, it reads no store.',
  },
  'diagram/capture/engineLoss.ts': {
    names: ['abandonOnEngineLoss', 'onEngineLost'],
    why: 'Where it is written; a pattern hands it out as `whileAlive`.',
  },
  'diagram/capture/useStepLink.ts': {
    names: ['oristudioCpFoldRuns'],
    why: 'The list of folds running now, whoever asked: whether this one can be stopped.',
  },
  'diagram/capture/useCardLinks.ts': {
    names: ['oristudioCpFoldRuns'],
    why: 'The list of folds running now, whoever asked: whether this one can be stopped.',
  },
  'store/workspaceStore/diagramCapture.ts': {
    names: ['oristudioCpError'],
    why: 'Reads a thrown error’s code and words, not Edit.',
  },
  'diagram/dataset/datasetKernel.ts': {
    names: ['oristudioCpWorkerApi'],
    why: 'The diagram corpus’s kernel, which it starts for itself.',
  },
};

/** The Diagram's own code, by its path from `src`. */
function diagramFiles(): string[] {
  const under = (folder: string) =>
    readdirSync(resolve(SRC, folder), { recursive: true, encoding: 'utf8' }).map(
      (name) => `${folder}/${name}`
    );
  const named = (folder: string, prefix: RegExp) =>
    readdirSync(resolve(SRC, folder))
      .filter((name) => prefix.test(name))
      .map((name) => `${folder}/${name}`);
  return [
    ...under('diagram'),
    ...under('components/diagram'),
    ...named('components/panels', /^Diagram/),
    ...named('store/workspaceStore', /^diagram/),
    ...named('store/workspaceStore/slices', /^diagram/),
  ]
    .filter((path) => /\.tsx?$/.test(path))
    .filter((path) => !/\.(test|fixtures|testSupport)\.|\.d\.ts$/.test(path));
}

interface EditRead {
  name: string;
  line: number;
}

/** Each use of one of {@link EDIT_NAMES} in a file's code; what only its types name reads nothing. */
function editReads(path: string, source: string): EditRead[] {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const reads: EditRead[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isTypeNode(node) || ts.isInterfaceDeclaration(node)) return;
    if (ts.isIdentifier(node) && EDIT_NAMES.some((edit) => edit.test(node.text))) {
      const { line } = file.getLineAndCharacterOfPosition(node.getStart(file));
      reads.push({ name: node.text, line: line + 1 });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return reads;
}

const allows = (allowed: Allowed | undefined, name: string) =>
  allowed !== undefined && (allowed.names === 'all' || allowed.names.includes(name));

describe('what the Diagram reads of Edit', () => {
  const read = new Map(
    diagramFiles().map((path) => [path, editReads(path, readFileSync(resolve(SRC, path), 'utf8'))])
  );

  it('is asked for through its pattern', () => {
    const strays = [...read].flatMap(([path, reads]) =>
      reads
        .filter(({ name }) => !allows(ALLOWED[path], name))
        .map(({ name, line }) => `src/${path}:${line} reads ${name}`)
    );
    expect(
      strays,
      'Ask editPattern (store/workspaceStore/diagramPatternSources.ts) or, in a view, diagram/capture/useEditPattern.ts, once isEditLink has said the step is linked to Edit.'
    ).toEqual([]);
  });

  it('has no exception that nothing uses', () => {
    const unused = Object.entries(ALLOWED).flatMap(([path, { names }]) => {
      const used = new Set(read.get(path)?.map(({ name }) => name));
      if (names === 'all') return used.size === 0 ? [path] : [];
      return names.filter((name) => !used.has(name)).map((name) => `${path}: ${name}`);
    });
    expect(unused, 'Take these off the list above.').toEqual([]);
  });

  it('is found by the name read, not by a comment, a type or a string', () => {
    const source = [
      '// oristudioCpDocument',
      "import type { OristudioCpDocumentSnapshot } from '../engine/oristudioCpTypes';",
      "const words = 'oristudioCpDocument';",
      'interface Watched { oristudioCpDocument: OristudioCpDocumentSnapshot }',
      'const { oristudioCpDocument } = store.getState();',
      'const spots = useStore((state) => state.oristudioCpHeldSpots);',
      'void ensureCpSheetIndex(oristudioCpDocument);',
    ].join('\n');
    expect(editReads('x.ts', source)).toEqual([
      { name: 'oristudioCpDocument', line: 5 },
      { name: 'oristudioCpHeldSpots', line: 6 },
      { name: 'ensureCpSheetIndex', line: 7 },
      { name: 'oristudioCpDocument', line: 7 },
    ]);
  });
});
