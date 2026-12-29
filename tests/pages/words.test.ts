import { describe, expect, it } from 'vitest';
import { en } from '../../src/locales/en.ts';
import { fil } from '../../src/locales/fil.ts';

const sources = import.meta.glob<string>('../../src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true });

function keys(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return [prefix];
  return Object.entries(value).flatMap(([key, inner]) => keys(inner, prefix ? `${prefix}.${key}` : key));
}

const known = new Set(keys(en));
/** A plural exists as key_one and key_other, a "13th" as key_ordinal_other; a group can be asked for whole. */
const exists = (key: string) => known.has(key) || known.has(`${key}_other`) || known.has(`${key}_ordinal_other`) || [...known].some((k) => k.startsWith(`${key}.`));

describe('the words on the site', () => {
  it('has every text the pages ask for', () => {
    const missing: string[] = [];
    let asked = 0;
    for (const [file, source] of Object.entries(sources)) {
      for (const [, key] of source.matchAll(/\bt\(\s*'([a-zA-Z0-9_.]+)'(?!\s*\+)/g)) {
        asked += 1;
        if (!exists(key!)) missing.push(`${file}: ${key}`);
      }
    }
    expect(asked).toBeGreaterThan(300);
    expect(missing).toEqual([]);
  });

  it('has no Filipino text that English lacks', () => {
    expect(keys(fil).filter((key) => !known.has(key))).toEqual([]);
  });
});
