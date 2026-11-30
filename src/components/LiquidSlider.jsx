import React, { useId } from 'react';

/**
 * Нативный range-слайдер в стиле iOS Liquid Glass.
 * Синхронизирует --control-value, --attr-min и --attr-max для точной заливки дорожки.
 */
export function LiquidSlider({
  value,
  min = 0,
  max = 100,
  step = 1,
  onChange,
  label,
  valueText,
  accent = 'default', // 'default' | 'blue' | 'green'
  className = '',
}) {
  const id = useId();
  const accentClass = accent === 'blue' ? 'accent-blue' : accent === 'green' ? 'accent-green' : '';

  return (
    <input
      id={id}
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      aria-label={label}
      aria-valuetext={valueText || String(value)}
      onChange={(e) => onChange(Number(e.target.value))}
      style={{
        '--attr-min': min,
        '--attr-max': max,
        '--control-value': value,
      }}
      className={`liquid-slider ${accentClass} ${className}`}
    />
  );
}
