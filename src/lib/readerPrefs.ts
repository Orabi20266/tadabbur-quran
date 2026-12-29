import type { CSSProperties } from 'react';
import type { Settings } from './types';

/** `'default'` follows the active light/dark theme tokens. */
export const DEFAULT_ERROR_COLOR = 'default';

export const ERROR_COLOR_PRESETS = [
  { name: 'أحمر', value: '#b03a2e' },
  { name: 'كهرماني', value: '#8a5a00' },
  { name: 'بنفسجي', value: '#6b3fa0' },
  { name: 'أزرق', value: '#1d5b8a' },
  { name: 'قرمزي', value: '#9c2b5b' },
  { name: 'أخضر داكن', value: '#2c6b4f' },
] as const;

export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
}

/** CSS custom properties applied to the reader so chosen colours take effect. */
export function readerColorVars(
  settings: Pick<Settings, 'wordErrorColor' | 'tashkeelErrorColor'>,
): CSSProperties {
  const vars: Record<string, string> = {};
  if (isHexColor(settings.wordErrorColor)) vars['--word-error'] = settings.wordErrorColor;
  if (isHexColor(settings.tashkeelErrorColor)) {
    vars['--tashkeel-error'] = settings.tashkeelErrorColor;
  }
  return vars as CSSProperties;
}

/** Value for `<input type="color">` when the setting still follows the theme. */
export function colorInputValue(value: string, fallback: string): string {
  return isHexColor(value) ? value : fallback;
}
