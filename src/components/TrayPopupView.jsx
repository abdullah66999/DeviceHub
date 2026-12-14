import React, { useState, useEffect } from 'react';
import { BatteryCharging, Radio, Moon, ExternalLink, Headphones, Mouse, Keyboard, Gamepad2 } from 'lucide-react';
import { BatteryChart, formatMinutesRu } from './BatteryChart.jsx';

function KindIcon({ kind, className = 'w-4 h-4' }) {
  if (kind === 'headset') return <Headphones className={className} />;
  if (kind === 'keyboard') return <Keyboard className={className} />;
  if (kind === 'gamepad') return <Gamepad2 className={className} />;
  return <Mouse className={className} />;
}

/**
 * Всплывающая Apple Liquid Glass карточка над треем / виджетом панели задач.
 * Показывает заряд, прогноз оставшегося времени и график 12ч + 12ч прогноза.
 */
export function TrayPopupView() {
  const [devices, setDevices] = useState([]);
  const [activeId, setActiveId] = useState(null);

  useEffect(() => {
    const api = window.deviceHub;
    if (!api) return;

    const u1 = api.onState?.((payload) => {
      if (Array.isArray(payload?.devices)) setDevices(payload.devices);
    });
    const u2 = api.onPopupDevice?.((payload) => {
      if (payload?.deviceId) setActiveId(payload.deviceId);
      if (Array.isArray(payload?.devices)) setDevices(payload.devices);
    });
    api.requestState?.();
    return () => {
      u1?.();
      u2?.();
    };
  }, []);

  const dev = devices.find((d) => d.id === activeId) || devices[0];
  if (!dev) {
    return (
      <div className="w-full h-full p-2">
        <div className="w-full h-full rounded-[24px] liquid-glass-strong p-4 flex items-center justify-center text-[12.5px] text-[var(--text-secondary)]">
          Добавьте устройство в DeviceHub
        </div>
      </div>
    );
  }

  const pct = dev.percent;
  const stats = dev.batteryStats || {};
  const barColor = dev.charging
    ? (pct === 100 ? '#38BDF8' : '#34C759')
    : (pct !== null && pct <= (dev.lowThreshold || 20))
    ? '#FF3B30'
    : (pct !== null && pct <= (dev.lowThreshold || 20) * 2)
    ? '#FF9500'
    : '#34C759';

  const etaText = dev.charging
    ? (pct === 100
      ? 'Полностью заряжен'
      : stats.estimatedToFullMinutes
      ? `До 100%: ~${formatMinutesRu(stats.estimatedToFullMinutes)}`
      : 'Идёт зарядка…')
    : stats.estimatedLeftMinutes
    ? `Осталось: ~${formatMinutesRu(stats.estimatedLeftMinutes)}`
    : stats.samplesCount > 2
    ? 'Собираем темп разряда…'
    : 'Недостаточно данных для прогноза';

  const statusLabel = dev.charging
    ? 'Зарядка'
    : dev.connected
    ? (dev.extra?.protocol || '2.4 ГГц')
    : dev.sleeping
    ? 'Сон'
    : 'Отключён';

  return (
    <div
      className="w-full h-full p-1.5"
      onMouseEnter={() => window.deviceHub?.setPopupHovering?.(true)}
      onMouseLeave={() => window.deviceHub?.setPopupHovering?.(false)}
    >
      <div className="w-full h-full rounded-[24px] liquid-glass-strong px-4 py-3.5 flex flex-col justify-between gap-2.5 overflow-hidden">
        {/* Верх: переключатель если несколько устройств + имя + процент */}
        <div className="flex flex-col gap-2">
          {devices.length > 1 && (
            <div className="flex items-center gap-1.5 w-full">
              {devices.slice(0, 4).map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setActiveId(d.id)}
                  title={d.shortName || d.name}
                  className={`inline-flex items-center justify-center gap-1 px-2 py-1 rounded-full text-[10.5px] font-semibold ios-spring cursor-pointer min-w-0 flex-1 ${
                    d.id === dev.id
                      ? 'bg-[var(--text-primary)] text-[var(--bg-base)]'
                      : 'bg-[var(--glass-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <KindIcon kind={d.kind} className="w-3 h-3 shrink-0" />
                  <span className="truncate">{d.shortName || d.name}</span>
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[14.5px] font-bold truncate leading-tight flex items-center gap-1.5">
                <KindIcon kind={dev.kind} className="w-4 h-4 text-[#007AFF] shrink-0" />
                <span className="truncate">{dev.name}</span>
              </div>
              <div className="text-[11px] text-[var(--text-secondary)] flex items-center gap-1.5 mt-0.5">
                {dev.charging ? (
                  <BatteryCharging className="w-3 h-3 text-[#34C759]" />
                ) : dev.connected ? (
                  <Radio className="w-3 h-3 text-[#34C759]" />
                ) : (
                  <Moon className="w-3 h-3" />
                )}
                <span>{statusLabel}</span>
                <span>·</span>
                <span className="truncate">{etaText}</span>
              </div>
            </div>

            <div className="text-[22px] font-bold tabular-nums leading-none shrink-0" style={{ color: barColor }}>
              {pct !== null && pct !== undefined ? `${pct}%` : '—'}
            </div>
          </div>

          {/* Индикаторная полоса уровня */}
          <div className="h-1.5 w-full rounded-full bg-[var(--glass-subtle)] overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{ width: `${Math.max(2, pct || 0)}%`, backgroundColor: barColor }}
            />
          </div>
        </div>

        {/* График -12ч + 12ч прогноза */}
        <div className="rounded-2xl bg-[var(--glass-subtle)] px-2.5 pt-2 pb-1">
          <BatteryChart stats={stats} range="12h" height={114} compact />
        </div>

        {/* Подвал */}
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="text-[var(--text-secondary)] tabular-nums truncate">
            {stats.drainPerHour ? `Разряд: ~${stats.drainPerHour}%/ч` : stats.chargePerHour ? `Заряд: +${stats.chargePerHour}%/ч` : 'Мониторинг активен'}
          </span>
          <button
            type="button"
            onClick={() => window.deviceHub?.openMainFromPopup?.(dev.id)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full liquid-pill hover:bg-[var(--glass-hover)] font-semibold text-[var(--text-primary)] ios-spring cursor-pointer shrink-0"
          >
            Открыть
            <ExternalLink className="w-3 h-3 text-[#007AFF]" />
          </button>
        </div>
      </div>
    </div>
  );
}
