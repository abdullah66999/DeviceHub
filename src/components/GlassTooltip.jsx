import React, { useId } from 'react';
import { Info } from 'lucide-react';

/**
 * Всплывающая стеклянная подсказка (toggletip) в стиле Apple Liquid Glass.
 * Построена на нативном popover="hint" + interestfor + CSS Anchor Positioning.
 * Открывается при наведении курсора, фокусе или клике и не обрезается границами карточек.
 */
export function GlassTooltip({ title, text, label = 'Подробнее' }) {
  const tipId = useId();
  const anchorName = `--tip-${tipId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  return (
    <span className="inline-flex items-center align-middle" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        aria-label={label}
        aria-expanded="false"
        style={{ anchorName }}
        {...{
          interestfor: tipId,
          popovertarget: tipId,
          popovertargetaction: 'show',
        }}
        className="glass-tip-trigger w-5 h-5 rounded-full inline-flex items-center justify-center text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--glass-subtle)] transition-colors cursor-help"
      >
        <Info className="w-3.5 h-3.5" />
      </button>

      <div
        id={tipId}
        role="tooltip"
        style={{ positionAnchor: anchorName }}
        {...{ popover: 'hint' }}
        className="glass-tooltip liquid-glass-strong rounded-2xl px-3.5 py-2.5 max-w-[260px] text-left"
      >
        {title && <div className="text-[12.5px] font-semibold text-[var(--text-primary)] mb-0.5">{title}</div>}
        <div className="text-[12px] leading-relaxed text-[var(--text-secondary)] font-normal">{text}</div>
      </div>
    </span>
  );
}
