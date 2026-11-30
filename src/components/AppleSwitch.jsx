import React, { useId } from 'react';

/**
 * Компактный нативный iOS-тумблер на базе <input type="checkbox" switch>.
 */
export function AppleSwitch({ checked, onChange, label, meta = null, disabled = false, badge = null }) {
  const id = useId();

  return (
    <label
      htmlFor={id}
      className={`flex items-center justify-between gap-4 py-3 px-3.5 rounded-2xl transition-colors ${
        disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer hover:bg-[var(--glass-subtle)]'
      }`}
    >
      <div className="flex flex-col gap-0.5 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[14px] font-medium text-[var(--text-primary)] leading-snug">
            {label}
          </span>
          {badge}
        </div>
        {meta && (
          <span className="text-[12px] text-[var(--text-secondary)] leading-snug">
            {meta}
          </span>
        )}
      </div>

      <input
        id={id}
        type="checkbox"
        {...{ switch: '' }}
        checked={Boolean(checked)}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}
