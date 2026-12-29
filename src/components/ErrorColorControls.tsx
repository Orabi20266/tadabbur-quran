import type { CSSProperties } from 'react';
import {
  DEFAULT_ERROR_COLOR,
  ERROR_COLOR_PRESETS,
  colorInputValue,
} from '../lib/readerPrefs';
import type { Settings } from '../lib/types';

type ColorKey = 'wordErrorColor' | 'tashkeelErrorColor';
type ColorSettings = Pick<Settings, ColorKey>;

const GROUPS: {
  key: ColorKey;
  label: string;
  sample: string;
  fallback: string;
}[] = [
  { key: 'wordErrorColor', label: 'لون خطأ الكلمة', sample: 'كلمة خاطئة', fallback: '#b03a2e' },
  { key: 'tashkeelErrorColor', label: 'لون خطأ الحركة', sample: 'حركة خاطئة', fallback: '#8a5a00' },
];

/** Lets the reader choose how word mistakes and vowel mistakes are coloured. */
export function ErrorColorControls({
  settings,
  onChange,
}: {
  settings: ColorSettings;
  onChange: (patch: Partial<ColorSettings>) => void;
}) {
  return (
    <div className="color-controls">
      {GROUPS.map(({ key, label, sample, fallback }) => {
        const value = settings[key];
        const current = colorInputValue(value, fallback);
        return (
          <div className="color-group" key={key}>
            <div className="row wrap" style={{ gap: 8 }}>
              <strong className="small">{label}</strong>
              <span className="spacer" />
              <span
                className="color-sample"
                style={{ '--sample-color': current } as CSSProperties}
              >
                {sample}
              </span>
            </div>
            <div className="swatches">
              {ERROR_COLOR_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  className={`swatch${value === preset.value ? ' is-active' : ''}`}
                  style={{ background: preset.value }}
                  onClick={() => onChange({ [key]: preset.value })}
                  aria-label={`${label}: ${preset.name}`}
                  aria-pressed={value === preset.value}
                  title={preset.name}
                />
              ))}
              <label className="swatch swatch-custom" title="لون مخصص">
                <input
                  type="color"
                  value={current}
                  onChange={(e) => onChange({ [key]: e.target.value })}
                  aria-label={`${label}: لون مخصص`}
                />
              </label>
              {value !== DEFAULT_ERROR_COLOR ? (
                <button
                  type="button"
                  className="chip-btn"
                  onClick={() => onChange({ [key]: DEFAULT_ERROR_COLOR })}
                >
                  الافتراضي
                </button>
              ) : null}
            </div>
          </div>
        );
      })}
      <p className="muted small">
        تُطبَّق الألوان على الكلمات المختلفة أثناء التلاوة، مع بقاء التتبّع مستمراً
        وإصدار نغمة التنبيه.
      </p>
    </div>
  );
}
