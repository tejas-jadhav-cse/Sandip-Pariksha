import {describe, expect, it} from 'vitest';
import en from '../../messages/en.json';
import mr from '../../messages/mr.json';
import {LOCALES} from '../../lib/i18n/locales';

type Tree = {[key: string]: string | Tree};

function flatten(tree: Tree, prefix = ''): string[] {
  return Object.entries(tree).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === 'string' ? [path] : flatten(value, path);
  });
}

function placeholders(value: string): string[] {
  return (value.match(/\{[a-zA-Z0-9_]+\}/g) ?? []).sort();
}

function valueAt(tree: Tree, path: string): string {
  const result = path.split('.').reduce<string | Tree | undefined>((node, key) => {
    if (node === undefined || typeof node === 'string') return undefined;
    return node[key];
  }, tree);
  if (typeof result !== 'string') throw new Error(`No string at ${path}`);
  return result;
}

describe('message catalogues', () => {
  const enKeys = flatten(en as Tree).sort();
  const mrKeys = flatten(mr as Tree).sort();

  it('covers both configured locales', () => {
    expect([...LOCALES]).toEqual(['en', 'mr']);
  });

  it('has no key in English that Marathi is missing', () => {
    expect(mrKeys.filter((key) => !enKeys.includes(key))).toEqual([]);
    expect(enKeys.filter((key) => !mrKeys.includes(key))).toEqual([]);
  });

  it('has no empty strings', () => {
    for (const key of enKeys) {
      expect(valueAt(en as Tree, key).trim(), `en.${key}`).not.toBe('');
      expect(valueAt(mr as Tree, key).trim(), `mr.${key}`).not.toBe('');
    }
  });

  it('keeps the same ICU placeholders in both locales', () => {
    for (const key of enKeys) {
      expect(placeholders(valueAt(mr as Tree, key)), key).toEqual(
        placeholders(valueAt(en as Tree, key)),
      );
    }
  });
});
