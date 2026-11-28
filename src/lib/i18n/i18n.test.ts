// Dictionary parity: every EN key exists in ID (structure identical) and
// every {placeholder} set matches between languages. Checked by TS types too,
// but the runtime test catches template drift that types do not.

import { describe, expect, it } from 'vitest';
import { id } from './id';
import { en } from './en';
import { t } from './index';

function collectPlaceholders(s: string): string[] {
  return [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

function walk(a: unknown, b: unknown, path: string, onLeaf: (p: string, x: string, y: string) => void) {
  if (typeof a === 'string' && typeof b === 'string') {
    onLeaf(path, a, b);
    return;
  }
  if (typeof a === 'object' && typeof b === 'object' && a !== null && b !== null) {
    const ka = Object.keys(a as Record<string, unknown>).sort();
    const kb = Object.keys(b as Record<string, unknown>).sort();
    expect(ka).toEqual(kb);
    for (const k of ka) {
      walk((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`, onLeaf);
    }
  }
}

describe('ID/EN dictionary parity', () => {
  it('has identical key structure in both languages', () => {
    walk(id, en, '', () => {});
  });

  it('uses the same {placeholders} in ID and EN templates', () => {
    walk(id, en, '', (_p, idStr, enStr) => {
      const idPh = idStr.match(/\{|\}/) ? collectPlaceholders(idStr) : [];
      const enPh = enStr.match(/\{|\}/) ? collectPlaceholders(enStr) : [];
      if (idPh.length > 0 || enPh.length > 0) {
        expect(enPh).toEqual(idPh);
      }
    });
  });

  it('interpolates placeholders with t()', () => {
    const out = t(id.states.offline, { time: '06:00' });
    expect(out).not.toContain('{time}');
  });

  it('keeps unknown placeholders untouched', () => {
    expect(t('a {missing} b', {})).toBe('a {missing} b');
  });
});
