import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ERROR_COLOR,
  ERROR_COLOR_PRESETS,
  colorInputValue,
  isHexColor,
  readerColorVars,
} from './readerPrefs';

describe('reader colour preferences', () => {
  it('accepts only 6-digit hex colours', () => {
    expect(isHexColor('#b03a2e')).toBe(true);
    expect(isHexColor('#B03A2E')).toBe(true);
    expect(isHexColor('red')).toBe(false);
    expect(isHexColor('#abc')).toBe(false);
    expect(isHexColor(DEFAULT_ERROR_COLOR)).toBe(false);
    expect(ERROR_COLOR_PRESETS.every((p) => isHexColor(p.value))).toBe(true);
  });

  it('follows the theme by default and overrides only custom colours', () => {
    expect(readerColorVars({
      wordErrorColor: DEFAULT_ERROR_COLOR,
      tashkeelErrorColor: DEFAULT_ERROR_COLOR,
    })).toEqual({});
    expect(readerColorVars({
      wordErrorColor: '#123456',
      tashkeelErrorColor: DEFAULT_ERROR_COLOR,
    })).toEqual({ '--word-error': '#123456' });
    expect(readerColorVars({
      wordErrorColor: 'invalid',
      tashkeelErrorColor: '#abcdef',
    })).toEqual({ '--tashkeel-error': '#abcdef' });
  });

  it('falls back to theme colours for the native colour input', () => {
    expect(colorInputValue(DEFAULT_ERROR_COLOR, '#b03a2e')).toBe('#b03a2e');
    expect(colorInputValue('#654321', '#b03a2e')).toBe('#654321');
  });
});
