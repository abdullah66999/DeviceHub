import React, { useEffect, useRef } from 'react';
import { X, Sun, Moon, Monitor } from 'lucide-react';
import { AppleSwitch } from './AppleSwitch.jsx';
import { LiquidSlider } from './LiquidSlider.jsx';

export function SettingsModal({
  open,
  onClose,
  themeMode,
  systemPrefersDark,
  onThemeChange,
  config,
  appSettings,
  onUpdateConfig,
  onSetAppSettings,
}) {
  const closeBtnRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    closeBtnRef.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const themes = [
    { id: 'system', label: `Система (${systemPrefersDark ? 'тёмная' : 'светлая'})`, icon: Monitor },
    { id: 'light', label: 'Светлая', icon: Sun },
    { id: 'dark', label: 'Тёмная', icon: Moon },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Настройки"
    >
      <div
        className="liquid-glass-strong rounded-[30px] w-full max-w-xl max-h-[92vh] soft-scroll p-4 flex flex-col gap-2.5 stagger-reveal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-[18px] font-bold tracking-tight">Настройки</h2>
          <button
            ref={closeBtnRef}
            onClick={onClose}
            aria-label="Закрыть"
            className="w-8 h-8 rounded-full bg-[var(--glass-subtle)] hover:bg-[var(--glass-hover)] flex items-center justify-center ios-spring cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Тема */}
        <div className="flex flex-col gap-2">
          <span className="text-[12.5px] font-semibold text-[var(--text-secondary)] px-1">Тема</span>
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-[var(--glass-subtle)]">
            {themes.map((t) => {
              const Icon = t.icon;
              const active = themeMode === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => onThemeChange(t.id)}
                  className={`flex flex-col items-center justify-center gap-1 py-2.5 px-2 rounded-xl text-[11.5px] font-medium ios-spring cursor-pointer ${
                    active
                      ? 'liquid-glass-strong text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span className="text-center leading-tight">{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Система и трей (2 колонки для компактного вида без скролла) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 rounded-2xl bg-[var(--glass-subtle)] p-1.5">
          <AppleSwitch
            checked={Boolean(appSettings?.autoLaunch)}
            onChange={(v) => onSetAppSettings({ autoLaunch: v })}
            label="Автозапуск с Windows"
          />
          <AppleSwitch
            checked={Boolean(appSettings?.startMinimized)}
            onChange={(v) => onSetAppSettings({ startMinimized: v })}
            label="Запускать в трее"
          />
          <AppleSwitch
            checked={config.trayPopupOnHover !== false}
            onChange={(v) => onUpdateConfig({ trayPopupOnHover: v })}
            label="Карточка прогноза при наведении в трее"
          />
          <AppleSwitch
            checked={config.trayColorByLevel !== false}
            onChange={(v) => onUpdateConfig({ trayColorByLevel: v })}
            label="Цвет иконок по уровню заряда"
          />
          <AppleSwitch
            checked={Boolean(config.taskbarStripEnabled)}
            onChange={(v) => onUpdateConfig({ taskbarStripEnabled: v })}
            label="Мини-полоска девайсов на панели задач"
          />
          {config.taskbarStripEnabled && (
            <AppleSwitch
              checked={config.taskbarHideInGame !== false}
              onChange={(v) => onUpdateConfig({ taskbarHideInGame: v })}
              label="Прятать полоску во время игры (CS2)"
            />
          )}
          <AppleSwitch
            checked={config.lowBatteryAlerts}
            onChange={(v) => onUpdateConfig({ lowBatteryAlerts: v })}
            label="Уведомления о низком заряде"
          />
          <AppleSwitch
            checked={config.gamepadVibrationAlerts !== false}
            onChange={(v) => onUpdateConfig({ gamepadVibrationAlerts: v })}
            label="Вибрация геймпада при разряде"
          />
          <AppleSwitch
            checked={config.autoDiscoverAdd !== false}
            onChange={(v) => onUpdateConfig({ autoDiscoverAdd: v })}
            label="Plug & Play авто-добавление устройств"
          />
          <AppleSwitch
            checked={Boolean(config.eveningReminderEnabled)}
            onChange={(v) => onUpdateConfig({ eveningReminderEnabled: v })}
            label="Вечернее напоминание (ждёт CS2)"
          />
        </div>

        {config.eveningReminderEnabled && (
          <div className="px-4 py-2.5 rounded-2xl bg-[var(--glass-subtle)] flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2 text-[12.5px]">
              <span className="font-medium">Время напоминания (до 04:00)</span>
              <div className="flex items-center gap-1">
                {[19, 20, 21, 22, 23].map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => onUpdateConfig({ eveningReminderHour: h })}
                    className={`px-2 py-0.5 rounded-lg text-[11.5px] font-semibold ios-spring cursor-pointer ${
                      (config.eveningReminderHour ?? 21) === h
                        ? 'bg-[var(--text-primary)] text-[var(--bg-base)]'
                        : 'bg-[var(--glass-pill)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {h}:00
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-[12.5px] font-medium">Напоминать если ниже</span>
              <div className="flex items-center gap-3 flex-1 max-w-44">
                <LiquidSlider
                  value={config.eveningReminderThreshold ?? 25}
                  min={15}
                  max={60}
                  step={5}
                  accent="green"
                  label="Порог вечернего напоминания"
                  valueText={`${config.eveningReminderThreshold ?? 25}%`}
                  onChange={(v) => onUpdateConfig({ eveningReminderThreshold: v })}
                />
                <span className="text-[12.5px] font-semibold tabular-nums w-9 text-right">
                  {config.eveningReminderThreshold ?? 25}%
                </span>
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {config.lowBatteryAlerts && (
            <div className="px-3.5 py-2 rounded-2xl bg-[var(--glass-subtle)] flex items-center justify-between gap-2">
              <span className="text-[12.5px] font-medium shrink-0">Порог</span>
              <div className="flex items-center gap-2 flex-1">
                <LiquidSlider
                  value={config.lowBatteryThreshold}
                  min={10}
                  max={40}
                  step={5}
                  accent="blue"
                  label="Порог уведомления"
                  valueText={`${config.lowBatteryThreshold}%`}
                  onChange={(v) => onUpdateConfig({ lowBatteryThreshold: v })}
                />
                <span className="text-[12.5px] font-semibold tabular-nums w-8 text-right">
                  {config.lowBatteryThreshold}%
                </span>
              </div>
            </div>
          )}

          <div className={`px-3.5 py-2 rounded-2xl bg-[var(--glass-subtle)] flex items-center justify-between gap-2 ${!config.lowBatteryAlerts ? 'sm:col-span-2' : ''}`}>
            <span className="text-[12.5px] font-medium shrink-0">Опрос</span>
            <div className="flex items-center gap-1">
              {[5, 8, 15, 30].map((sec) => (
                <button
                  key={sec}
                  onClick={() => onUpdateConfig({ pollIntervalSec: sec })}
                  className={`px-2 py-0.5 rounded-lg text-[11.5px] font-medium ios-spring cursor-pointer ${
                    config.pollIntervalSec === sec
                      ? 'bg-[var(--text-primary)] text-[var(--bg-base)]'
                      : 'bg-[var(--glass-pill)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {sec}с
                </button>
              ))}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => window.deviceHub?.copyDiagnostics?.()}
          className="w-full py-2.5 px-4 rounded-2xl liquid-pill hover:bg-[var(--glass-hover)] text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] ios-spring cursor-pointer"
        >
          Скопировать HID-диагностику
        </button>
      </div>
    </div>
  );
}
