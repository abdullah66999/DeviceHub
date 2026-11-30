import React, { useState, useRef, useEffect, useId } from 'react';
import { ChevronDown, Check } from 'lucide-react';

/**
 * Стеклянный выпадающий список в стиле Apple iOS Liquid Glass.
 * Заменяет системный Windows <select> на плавное стеклянное меню с клавиатурной навигацией.
 */
export function GlassSelect({ label, value, options, onChange, placeholder = 'По умолчанию' }) {
  const [open, setOpen] = useState(false);
  const [openUp, setOpenUp] = useState(false);
  const wrapRef = useRef(null);
  const btnRef = useRef(null);
  const listId = useId();
  const labelId = useId();

  const selected = options.find((o) => o.value === value);

  const toggleOpen = () => {
    if (!open && btnRef.current) {
      const rect = btnRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      setOpenUp(spaceBelow < 220);
    }
    setOpen((v) => !v);
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="relative flex flex-col gap-1.5">
      {label && (
        <span id={labelId} className="text-[12px] font-medium text-[var(--text-secondary)] px-0.5">
          {label}
        </span>
      )}

      <button
        ref={btnRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-labelledby={label ? labelId : undefined}
        onClick={toggleOpen}
        className="w-full px-3.5 py-2.5 rounded-2xl liquid-pill hover:bg-[var(--glass-hover)] text-left flex items-center justify-between gap-2 text-[13px] font-medium text-[var(--text-primary)] ios-spring cursor-pointer"
      >
        <span className="truncate">{selected ? selected.label : placeholder}</span>
        <ChevronDown
          className={`w-4 h-4 text-[var(--text-secondary)] shrink-0 transition-transform duration-200 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <ul
          id={listId}
          role="listbox"
          className={`absolute left-0 right-0 z-50 liquid-glass-strong rounded-2xl p-1.5 max-h-52 soft-scroll flex flex-col gap-0.5 stagger-reveal ${
            openUp ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
          }`}
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <li key={opt.value} role="option" aria-selected={isSelected}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                    btnRef.current?.focus();
                  }}
                  className={`w-full px-3 py-2 rounded-xl text-left text-[12.5px] flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#007AFF] text-white font-semibold'
                      : 'text-[var(--text-primary)] hover:bg-[var(--glass-subtle)] font-medium'
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
