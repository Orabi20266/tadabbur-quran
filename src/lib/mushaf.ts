import pageData from '../data/mushafPages.json';
import { arabicNumber, getSurah, normalizeArabic, wordsOf, wordKey } from './quran';
import type { DetectorWord } from './types';

/** One continuous run of ayahs on a standard 604-page mushaf page. */
export type MushafSegment = [surah: number, fromAyah: number, toAyah: number];

export const MUSHAF_PAGES = pageData.pages as MushafSegment[][];
export const TOTAL_MUSHAF_PAGES = pageData.totalPages;

export interface QuranWord extends DetectorWord {
  /** Standard mushaf page (1..604) containing this word. */
  page: number;
}

export function clampPage(page: number): number {
  if (!Number.isFinite(page)) return 1;
  return Math.min(TOTAL_MUSHAF_PAGES, Math.max(1, Math.round(page)));
}

export function segmentsOfPage(page: number): MushafSegment[] {
  return MUSHAF_PAGES[clampPage(page) - 1] ?? [];
}

export function ayahsOfPage(page: number): { surah: number; ayah: number }[] {
  const out: { surah: number; ayah: number }[] = [];
  for (const [surah, from, to] of segmentsOfPage(page)) {
    for (let ayah = from; ayah <= to; ayah++) out.push({ surah, ayah });
  }
  return out;
}

export function firstAyahOfPage(page: number): { surah: number; ayah: number } {
  return ayahsOfPage(page)[0] ?? { surah: 1, ayah: 1 };
}

/** The standard mushaf page holding `(surah, ayah)`. */
export function pageOf(surah: number, ayah: number): number {
  for (let i = 0; i < MUSHAF_PAGES.length; i++) {
    for (const [s, from, to] of MUSHAF_PAGES[i]) {
      if (s === surah && ayah >= from && ayah <= to) return i + 1;
    }
  }
  return 1;
}

/** Every word of one standard mushaf page, in recitation order. */
export function wordsOfPage(page: number): DetectorWord[] {
  const out: DetectorWord[] = [];
  for (const { surah, ayah } of ayahsOfPage(page)) {
    wordsOf(surah, ayah).forEach((_, index) => {
      out.push({ key: wordKey(surah, ayah, index), surah, ayah, index });
    });
  }
  return out;
}

/** Short label for the ayahs shown on a page (across one or more surahs). */
export function pageAyahLabel(page: number): string {
  return segmentsOfPage(page)
    .map(([surah, from, to]) => {
      const name = getSurah(surah).name;
      return from === to
        ? `${name} ${arabicNumber(from)}`
        : `${name} ${arabicNumber(from)}–${arabicNumber(to)}`;
    })
    .join(' · ');
}

/** All 6236 Quran words in mushaf order, with page and normalized letters. */
export const QURAN_WORDS: QuranWord[] = [];
export const QURAN_NORMS: string[] = [];
/** `PAGE_WORD_OFFSETS[p - 1]` is the absolute index of page p's first word. */
export const PAGE_WORD_OFFSETS: number[] = [];

for (let p = 1; p <= TOTAL_MUSHAF_PAGES; p++) {
  PAGE_WORD_OFFSETS[p - 1] = QURAN_WORDS.length;
  for (const { surah, ayah } of ayahsOfPage(p)) {
    const texts = wordsOf(surah, ayah);
    texts.forEach((text, index) => {
      QURAN_WORDS.push({ key: wordKey(surah, ayah, index), surah, ayah, index, page: p });
      QURAN_NORMS.push(normalizeArabic(text));
    });
  }
}

/** Absolute index in `QURAN_WORDS` of the first word on `page`. */
export function pageWordOffset(page: number): number {
  return PAGE_WORD_OFFSETS[clampPage(page) - 1] ?? 0;
}
