import React, { useState } from 'react';
import { BatteryCharging, Clock, TrendingDown, Zap, Trash2, Link2, Bell, Vibrate } from 'lucide-react';
import { BatteryChart, formatMinutesRu } from './BatteryChart.jsx';
import { LiquidSlider } from './LiquidSlider.jsx';
import { GlassTooltip } from './GlassTooltip.jsx';

const RANGES = [
  { id: '12h', label: '12ч + Прогноз' },
  { id: '24h', label: '24 часа' },
  { id: '3d', label: '3 дня' },
  { id: '7d', label: '7 дней' },
];

/**
 * Полноценный дашборд батареи устройства (7-дневная история, скорость разряда, прогноз и индивидуальные пороги).
 */
export function BatteryDashboard({
  device,
  allDevices = [],
  globalThreshold = 20,
  onUpdateDevice,
  onClearHistory,
  onTestGamepadVibration,
}) {
  const [range, setRange] = useState('12h');
  if (!device) return null;

  const stats = device.batteryStats || {};
  const effThreshold = device.lowThreshold || globalThreshold;
  const otherDevices = allDevices.filter((d) => d.id !== device.id);

  const etaValue = device.charging
    ? (device.percent === 100
      ? 'Заряжен'
      : stats.estimatedToFullMinutes
      ? `~${formatMinutesRu(stats.estimatedToFullMinutes)}`
      : 'Зарядка…')
    : stats.estimatedLeftMinutes
    ? `~${formatMinutesRu(stats.estimatedLeftMinutes)}`
    : 'Сбор данных';

  return (
    <div className="flex flex-col gap-4 stagger-reveal">
      {/* Карточка графика */}
      <div className="liquid-glass rounded-3xl p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <BatteryCharging className="w-4.5 h-4.5 text-[#34C759]" />
            <span className="text-[15px] font-semibold">История заряда и прогноз · {device.shortName || device.name}</span>
            <GlassTooltip
              title="Точный расчёт автономности"
              text="Учитывает реальные перепады >= 2% за 20+ мин в работе (офлайн-простой ПК не искажает статистику). Наведите или крутите колесо по графику, чтобы увидеть уровень в конкретную минуту."
            />
          </div>

          <div className="inline-flex p-1 rounded-2xl bg-[var(--glass-subtle)] gap-0.5">
            {RANGES.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setRange(r.id)}
                className={`px-3 py-1 rounded-xl text-[11.5px] font-semibold ios-spring cursor-pointer ${
                  range === r.id
                    ? 'liquid-glass-strong text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        {/* 4 плитки статистики */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <div className="rounded-2xl bg-[var(--glass-subtle)] px-3.5 py-2.5 flex flex-col gap-0.5">
            <span className="text-[11px] text-[var(--text-secondary)] flex items-center gap-1">
              <Clock className="w-3 h-3 text-[#007AFF]" />
              {device.charging ? 'До 100%' : 'Хватит ещё на'}
            </span>
            <span className="text-[15px] font-bold tabular-nums">{etaValue}</span>
          </div>

          <div className="rounded-2xl bg-[var(--glass-subtle)] px-3.5 py-2.5 flex flex-col gap-0.5">
            <span className="text-[11px] text-[var(--text-secondary)] flex items-center gap-1">
              <TrendingDown className="w-3 h-3 text-[#FF9500]" />
              Темп разряда
            </span>
            <span className="text-[15px] font-bold tabular-nums">
              {stats.drainPerHour ? `${stats.drainPerHour}% / ч` : '—'}
            </span>
          </div>

          <div className="rounded-2xl bg-[var(--glass-subtle)] px-3.5 py-2.5 flex flex-col gap-0.5">
            <span className="text-[11px] text-[var(--text-secondary)] flex items-center gap-1">
              <Zap className="w-3 h-3 text-[#34C759]" />
              Полный цикл
            </span>
            <span className="text-[15px] font-bold tabular-nums">
              {stats.typicalBatteryLifeHours ? `~${stats.typicalBatteryLifeHours} ч` : '—'}
            </span>
          </div>

          <div className="rounded-2xl bg-[var(--glass-subtle)] px-3.5 py-2.5 flex flex-col gap-0.5">
            <span className="text-[11px] text-[var(--text-secondary)]">Сессий замера</span>
            <span className="text-[15px] font-bold tabular-nums">
              {(stats.drainSessions || 0) + (stats.chargeSessions || 0)} ({stats.samplesCount || 0} тчк)
            </span>
          </div>
        </div>

        {/* Интерактивный SVG-график */}
        <div className="rounded-2xl bg-[var(--glass-subtle)] p-3.5">
          <BatteryChart stats={stats} range={range} height={175} />
        </div>
      </div>

      {/* Индивидуальные настройки уведомления и объединения подключений */}
      <div className="liquid-glass rounded-3xl p-5 flex flex-col gap-3.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#007AFF]" />
            <span className="text-[14.5px] font-semibold">Персональные параметры батареи</span>
          </div>
          <div className="flex items-center gap-2">
            {device.kind === 'gamepad' && (
              <button
                type="button"
                onClick={onTestGamepadVibration}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full liquid-pill hover:bg-[var(--glass-hover)] text-[11.5px] font-semibold ios-spring cursor-pointer"
              >
                <Vibrate className="w-3.5 h-3.5 text-[#34C759]" />
                Тест вибрации
              </button>
            )}
            <button
              type="button"
              onClick={() => onClearHistory?.(device.historyKey || device.id)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full liquid-pill hover:bg-[#FF3B30]/15 hover:text-[#FF3B30] text-[11.5px] font-semibold ios-spring cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Сбросить историю
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Личный порог предупреждения 5-50% */}
          <div className="rounded-2xl bg-[var(--glass-subtle)] px-4 py-3 flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[13px]">
              <span className="font-medium">Порог разряда (красный + алерт)</span>
              <span className="font-bold tabular-nums">{effThreshold}%</span>
            </div>
            <LiquidSlider
              value={effThreshold}
              min={5}
              max={50}
              step={5}
              accent="blue"
              label="Порог предупреждения устройства"
              valueText={`${effThreshold}%`}
              onChange={(v) => onUpdateDevice?.(device.id, { lowThreshold: v })}
            />
          </div>

          {/* Объединение 2.4 ГГц + Bluetooth в одну историю */}
          <div className="rounded-2xl bg-[var(--glass-subtle)] px-4 py-3 flex flex-col justify-center gap-1.5">
            <div className="flex items-center justify-between text-[12.5px]">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Link2 className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                Общая история (2.4G + BT)
              </span>
              <GlassTooltip
                title="Объединение двух режимов"
                text="Если одно устройство добавлено дважды (по радиоканалу 2.4 ГГц и по Bluetooth), выберите главное — они будут вести единый 7-дневный график."
              />
            </div>
            <select
              value={device.linkedTo || ''}
              onChange={(e) => onUpdateDevice?.(device.id, { linkedTo: e.target.value || null })}
              className="w-full rounded-xl bg-[var(--glass-pill)] border border-[var(--glass-border-outer)] px-3 py-1.5 text-[12.5px] text-[var(--text-primary)] outline-none cursor-pointer"
              style={{ colorScheme: 'light dark' }}
            >
              <option value="" style={{ backgroundColor: 'var(--bg-base)', color: 'var(--text-primary)' }}>
                Отдельная история ({device.shortName || device.name})
              </option>
              {otherDevices.map((d) => (
                <option key={d.id} value={d.id} style={{ backgroundColor: 'var(--bg-base)', color: 'var(--text-primary)' }}>
                  Объединить с: {d.shortName || d.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
    </div>
  );
}
