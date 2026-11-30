import React from 'react';
import { Zap, Moon } from 'lucide-react';

/**
 * Возвращает фирменный цвет Apple в зависимости от уровня заряда.
 */
export function getBatteryColor(percent, connected, charging) {
  if (charging) return '#34C759';
  if (percent === null || percent === undefined) return '#8B91A0';
  if (!connected) return '#8B91A0';
  if (percent <= 20) return '#FF3B30';
  if (percent <= 45) return '#FF9500';
  return '#34C759';
}

/**
 * Кольцевой индикатор батареи в стиле виджета Apple «Аккумуляторы».
 */
export function BatteryRing({
  percent,
  connected = true,
  charging = false,
  sleeping = false,
  size = 54,
  strokeWidth = 5,
  showText = true,
}) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const safePct = typeof percent === 'number' ? Math.max(0, Math.min(100, percent)) : 0;
  const offset = circumference - (safePct / 100) * circumference;
  const color = getBatteryColor(percent, connected || sleeping, charging);

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
      aria-label={percent !== null && percent !== undefined ? `Заряд ${percent}%` : 'Нет данных о заряде'}
    >
      <svg width={size} height={size} className="-rotate-90">
        {/* Фоновая дорожка кольца */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--surface-hover)"
          strokeWidth={strokeWidth}
        />
        {/* Активная дуга заряда */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={percent === null || percent === undefined ? circumference : offset}
          style={{ transition: 'stroke-dashoffset 550ms cubic-bezier(0.22, 1, 0.36, 1), stroke 300ms ease' }}
        />
      </svg>

      {showText && (
        <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
          {charging ? (
            <Zap className="w-3.5 h-3.5 text-[#34C759] fill-[#34C759]" />
          ) : sleeping && !connected && percent !== null ? (
            <Moon className="w-3 h-3 text-[var(--text-tertiary)] mb-0.5" />
          ) : null}
          <span
            className="font-semibold tracking-tight tabular-nums text-[var(--text-primary)]"
            style={{ fontSize: size >= 64 ? '15px' : '12px' }}
          >
            {percent !== null && percent !== undefined ? `${percent}%` : '—'}
          </span>
        </div>
      )}
    </div>
  );
}
