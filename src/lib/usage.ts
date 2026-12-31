import { arabicNumber } from './quran';

export interface UsageLabel {
  /** Short display for a stat card, e.g. «٣ ساعات و٢٥ دقيقة». */
  label: string;
  /** Compact form for tight spaces, e.g. «٣ س · ٢٥ د». */
  short: string;
  hours: number;
  minutes: number;
}

export function formatUsage(ms: number): UsageLabel {
  const totalMinutes = Math.max(0, Math.floor(ms / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const h = arabicNumber(hours);
  const m = arabicNumber(minutes);
  if (hours === 0) {
    const label = minutes === 1 ? 'دقيقة واحدة' : `${m} دقيقة`;
    return { label, short: `${m} د`, hours, minutes };
  }
  const hourWord = hours === 1 ? 'ساعة واحدة' : `${h} ساعات`;
  const label = minutes === 0 ? hourWord : `${hourWord} و${minutes === 1 ? 'دقيقة واحدة' : `${m} دقيقة`}`;
  const short = minutes === 0 ? `${h} س` : `${h} س · ${m} د`;
  return { label, short, hours, minutes };
}

/** Remaining time until a prayer in natural Arabic. */
export function formatCountdown(ms: number): string {
  const totalMinutes = Math.max(0, Math.round(ms / 60000));
  if (totalMinutes < 1) return 'الآن';
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `بعد ${arabicNumber(minutes)} دقيقة`;
  if (minutes === 0) {
    const word = hours === 1 ? 'ساعة واحدة' : hours === 2 ? 'ساعتين' : `${arabicNumber(hours)} ساعات`;
    return `بعد ${word}`;
  }
  return `بعد ${arabicNumber(hours)} س و${arabicNumber(minutes)} د`;
}
