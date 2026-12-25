// Loads a TypeScript file of the app for a check, with the files it imports from its own folder or from '@/lib'.
// (A check runs in plain Node: no bundler, so each file is turned into JavaScript here and handed over as a data: URL.)
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const lib = new URL('../src/lib/', import.meta.url);
const done = new Map();
async function asUrl(file) {
  if (done.has(file.href)) return done.get(file.href);
  const source = await readFile(file, 'utf8');
  let js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  for (const [whole, name] of [...js.matchAll(/from\s+['"]((?:\.\/|@\/lib\/)[^'"]+)['"]/g)]) {
    const next = name.startsWith('@/lib/') ? new URL(`${name.slice('@/lib/'.length)}.ts`, lib) : new URL(`${name}.ts`, file);
    js = js.replace(whole, `from '${await asUrl(next)}'`);
  }
  const url = `data:text/javascript;base64,${Buffer.from(js).toString('base64')}`;
  done.set(file.href, url);
  return url;
}
/** `path` is written from this folder: loadTs('../src/lib/stores.ts'). */
export const loadTs = async (path) => import(await asUrl(new URL(path, import.meta.url)));
