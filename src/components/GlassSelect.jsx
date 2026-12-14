import React, { useState, useRef, useEffect, useLayoutEffect, useId, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check } from 'lucide-react';

/**
 * Стеклянный выпадающий список в стиле Apple iOS Liquid Glass.
 * Рендерится через Portal в document.body, чтобы меню не перекрывалось соседними карточками.
 */
export function GlassSelect({ label, value, options, onChange, placeholder = 'По умолчанию' }) {
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState(null);
  const wrapRef = useRef(null);
  const btnRef = useRef(null);
  const menuRef = useRef(null);
  const listId = useId();
  const labelId = useId();

  const selected = options.find((o) => o.value === value);

  const updatePosition = useCallback(() => {
    if (!btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    const minW = Math.max(rect.width, 220);
    const maxW = Math.min(minW, window.innerWidth - 24);
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - maxW - 12));
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const openUp = spaceBelow < 210 && rect.top > spaceBelow;

    setMenuStyle({
      position: 'fixed',
      left: `${Math.round(left)}px`,
      width: `${Math.round(maxW)}px`,
      ...(openUp
        ? { bottom: `${Math.round(window.innerHeight - rect.top + 6)}px` }
        : { top: `${Math.round(rect.bottom + 6)}px` }),
    });
  }, []);

  const toggleOpen = () => {
    if (!open) updatePosition();
    setOpen((v) => !v);
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e) => {
      const inWrap = wrapRef.current && wrapRef.current.contains(e.target);
      const inMenu = menuRef.current && menuRef.current.contains(e.target);
      if (!inWrap && !inMenu) {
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

      {open &&
        menuStyle &&
        createPortal(
          <ul
            ref={menuRef}
            id={listId}
            role="listbox"
            style={menuStyle}
            className="z-[9999] liquid-popover rounded-2xl p-1.5 max-h-56 soft-scroll flex flex-col gap-0.5"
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
          </ul>,
          document.body
        )}
    </div>
  );
}
