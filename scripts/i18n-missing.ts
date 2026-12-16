/**
 * Lists the English strings that have no Filipino version yet, for the native-speaker
 * writer (plan: Languages). Missing strings fall back to English on the site, so this is
 * a to-do list, not an error. Run: npm run i18n:missing  (add --strict to fail on gaps)
 */
import { en } from '../src/locales/en.ts';
import { fil } from '../src/locales/fil.ts';

type Tree = { [key: string]: string | readonly string[] | Tree };

function leaves(tree: Tree, prefix = ''): [string, string | readonly string[]][] {
  return Object.entries(tree).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === 'string' || Array.isArray(value)
      ? [[path, value as string | readonly string[]] as [string, string | readonly string[]]]
      : leaves(value as Tree, path);
  });
}

function lookup(tree: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((node, key) => (node && typeof node === 'object' ? (node as Tree)[key] : undefined), tree);
}

const all = leaves(en as unknown as Tree);
const missing = all.filter(([path]) => lookup(fil, path) === undefined);

for (const [path, text] of missing) {
  console.log(`${path}\t${Array.isArray(text) ? text.join(' / ') : text}`);
}
console.log(`\n${all.length - missing.length} of ${all.length} strings have Filipino text; ${missing.length} still show in English.`);

if (process.argv.includes('--strict') && missing.length > 0) process.exitCode = 1;
