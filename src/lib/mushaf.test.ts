import { describe, expect, it } from 'vitest';
import { surahs } from './quran';
import {
  QURAN_NORMS,
  QURAN_WORDS,
  TOTAL_MUSHAF_PAGES,
  ayahsOfPage,
  firstAyahOfPage,
  pageAyahLabel,
  pageOf,
  pageWordOffset,
  wordsOfPage,
} from './mushaf';

describe('standard 604-page mushaf', () => {
  it('has all 604 pages in order and covers every ayah exactly once', () => {
    expect(TOTAL_MUSHAF_PAGES).toBe(604);
    const seen: string[] = [];
    for (let p = 1; p <= 604; p++) {
      for (const { surah, ayah } of ayahsOfPage(p)) {
        seen.push(`${surah}:${ayah}`);
      }
    }
    const expected = surahs.flatMap((s) =>
      Array.from({ length: s.total_verses }, (_, i) => `${s.id}:${i + 1}`),
    );
    expect(seen).toEqual(expected);
  });

  it('finds the page of every ayah', () => {
    for (const { surah, ayah } of ayahsOfPage(604)) {
      expect(pageOf(surah, ayah)).toBe(604);
    }
    expect(pageOf(1, 1)).toBe(1);
    expect(pageOf(1, 7)).toBe(1);
    expect(pageOf(2, 1)).toBe(2);
    expect(pageOf(2, 255)).toBe(42);
    expect(firstAyahOfPage(1)).toEqual({ surah: 1, ayah: 1 });
    expect(firstAyahOfPage(604)).toEqual({ surah: 112, ayah: 1 });
    expect(pageAyahLabel(604)).toBe('الإخلاص ١–٤ · الفلق ١–٥ · الناس ١–٦');
  });

  it('indexes every word of the Quran once with its page offset', () => {
    expect(QURAN_WORDS).toHaveLength(QURAN_NORMS.length);
    expect(QURAN_WORDS.length).toBeGreaterThan(70000);
    expect(QURAN_NORMS.every((n) => n.length > 0)).toBe(true);
    expect(pageWordOffset(1)).toBe(0);
    expect(pageWordOffset(2)).toBe(wordsOfPage(1).length);
    let total = 0;
    for (let p = 1; p <= 604; p++) {
      const words = wordsOfPage(p);
      expect(pageWordOffset(p)).toBe(total);
      expect(QURAN_WORDS.slice(total, total + words.length).map((w) => w.key)).toEqual(
        words.map((w) => w.key),
      );
      expect(QURAN_WORDS.slice(total, total + words.length).every((w) => w.page === p)).toBe(true);
      total += words.length;
    }
    expect(total).toBe(QURAN_WORDS.length);
  });
});
