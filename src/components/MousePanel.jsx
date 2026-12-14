import React, { useState, useRef } from 'react';
import { Gauge, RotateCcw, Crosshair, MousePointerClick, Target } from 'lucide-react';
import { AppleSwitch } from './AppleSwitch.jsx';
import { LiquidSlider } from './LiquidSlider.jsx';
import { GlassTooltip } from './GlassTooltip.jsx';

const SNIPER_KEYS = [
  { id: 'lalt', label: 'Left Alt' },
  { id: 'capslock', label: 'Caps Lock' },
  { id: 'lshift', label: 'Left Shift' },
  { id: 'lctrl', label: 'Left Ctrl' },
];

export function MousePanel({ device, mouseSystem, config, onSetMouseSystem, onUpdateConfig }) {
  const [tab, setTab] = useState('sensor');

  const [liveHz, setLiveHz] = useState(0);
  const [peakHz, setPeakHz] = useState(0);
  const [hzHistory, setHzHistory] = useState([]);
  const timestampsRef = useRef([]);

  const [clickStats, setClickStats] = useState({ total: 0, minMs: null, doubleClicks: 0, lastMs: null });
  const lastClickRef = useRef(0);

  const [dpi, setDpi] = useState(() => Number(localStorage.getItem('shark_dpi') || 800));
  const [sens, setSens] = useState(() => Number(localStorage.getItem('shark_sens') || 1.0));

  const handlePointerMove = (e) => {
    const events = e.nativeEvent.getCoalescedEvents ? e.nativeEvent.getCoalescedEvents() : [e.nativeEvent];
    const now = performance.now();
    const list = timestampsRef.current;
    for (let i = 0; i < events.length; i++) list.push(events[i].timeStamp || now);
    while (list.length > 0 && now - list[0] > 450) list.shift();
    if (list.length >= 4) {
      const spanSec = (list[list.length - 1] - list[0]) / 1000;
      if (spanSec > 0.04) {
        const hz = Math.round((list.length - 1) / spanSec);
        if (hz <= 8500) {
          setLiveHz(hz);
          setPeakHz((prev) => (hz > prev ? hz : prev));
          setHzHistory((prev) => [...prev.slice(-27), hz]);
        }
      }
    }
  };

  const handleTestClick = () => {
    const now = performance.now();
    const diff = lastClickRef.current ? Math.round(now - lastClickRef.current) : null;
    lastClickRef.current = now;
    setClickStats((prev) => ({
      total: prev.total + 1,
      lastMs: diff,
      minMs: diff !== null && (prev.minMs === null || diff < prev.minMs) ? diff : prev.minMs,
      doubleClicks: diff !== null && diff < 60 ? prev.doubleClicks + 1 : prev.doubleClicks,
    }));
  };

  const isOptimalRaw = !mouseSystem.enhancePointerPrecision && mouseSystem.pointerSpeed === 10;
  const edpi = Math.round(dpi * sens);
  const cm360 = edpi > 0 ? (41563.6 / edpi).toFixed(1) : '—';

  return (
    <div className="flex flex-col gap-5">
      <div role="tablist" aria-label="Параметры мыши" className="inline-flex p-1 rounded-2xl liquid-pill self-start gap-0.5">
        {[
          { id: 'sensor', label: 'Сенсор и Windows' },
          { id: 'sniper', label: 'Sniper Shift · eDPI' },
          { id: 'tests', label: 'Диагностика' },
        ].map((item) => (
          <button
            key={item.id}
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`px-4 py-1.5 rounded-xl text-[13px] font-medium ios-spring cursor-pointer ${
              tab === item.id
                ? 'liquid-glass-strong text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* === 1. СЕНСОР И WINDOWS === */}
      {tab === 'sensor' && (
        <div className="flex flex-col gap-4">
          <div className="liquid-glass rounded-3xl p-5 flex flex-col gap-3 stagger-reveal">
            <div className="flex items-center justify-between gap-2 pb-1">
              <span className="text-[14.5px] font-semibold">Указатель Windows</span>
              {isOptimalRaw ? (
                <span className="px-3 py-1 rounded-full text-[11.5px] font-semibold bg-[#34C759]/16 text-[#34C759]">
                  1:1 · Raw
                </span>
              ) : (
                <button
                  onClick={() => onSetMouseSystem({ pointerSpeed: 10, enhancePointerPrecision: false })}
                  className="px-3.5 py-1.5 rounded-full text-[12px] font-semibold bg-[var(--text-primary)] text-[var(--bg-base)] ios-spring cursor-pointer"
                >
                  Сбросить в 6/11 (1:1)
                </button>
              )}
            </div>

            <AppleSwitch
              checked={mouseSystem.enhancePointerPrecision}
              onChange={(v) => onSetMouseSystem({ enhancePointerPrecision: v })}
              label="Ускорение указателя"
              badge={
                <GlassTooltip
                  title="Ускорение указателя (Pointer Acceleration)"
                  text="Меняет скорость курсора в зависимости от резкости рывка. В шутерах рекомендуется держать выключенным для стабильной мышечной памяти."
                />
              }
            />

            <div className="px-3.5 py-2.5 rounded-2xl bg-[var(--glass-subtle)] flex flex-col gap-1.5">
              <div className="flex justify-between text-[13px] items-center">
                <span className="inline-flex items-center gap-1 font-medium">
                  Скорость указателя
                  <GlassTooltip
                    title="Скорость указателя 1:1"
                    text="Значение 10/20 (6/11 в Windows) передаёт движение сенсора без программного масштабирования."
                  />
                </span>
                <span className="font-semibold tabular-nums">
                  {mouseSystem.pointerSpeed} / 20 {mouseSystem.pointerSpeed === 10 ? '(6/11)' : ''}
                </span>
              </div>
              <LiquidSlider value={mouseSystem.pointerSpeed} min={1} max={20} label="Скорость указателя" valueText={`${mouseSystem.pointerSpeed} из 20`} onChange={(v) => onSetMouseSystem({ pointerSpeed: v })} />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              <div className="px-3.5 py-2.5 rounded-2xl bg-[var(--glass-subtle)] flex flex-col gap-1.5">
                <div className="flex justify-between text-[13px]">
                  <span className="font-medium">Прокрутка колеса</span>
                  <span className="font-semibold tabular-nums">{mouseSystem.wheelScrollLines ?? 3} строк</span>
                </div>
                <LiquidSlider value={mouseSystem.wheelScrollLines ?? 3} min={1} max={12} accent="blue" label="Прокрутка колеса" valueText={`${mouseSystem.wheelScrollLines ?? 3}`} onChange={(v) => onSetMouseSystem({ wheelScrollLines: v })} />
              </div>

              <div className="px-3.5 py-2.5 rounded-2xl bg-[var(--glass-subtle)] flex flex-col gap-1.5">
                <div className="flex justify-between text-[13px]">
                  <span className="font-medium">Интервал двойного клика</span>
                  <span className="font-semibold tabular-nums">{mouseSystem.doubleClickMs ?? 500} мс</span>
                </div>
                <LiquidSlider value={mouseSystem.doubleClickMs ?? 500} min={200} max={900} step={25} accent="blue" label="Двойной клик" valueText={`${mouseSystem.doubleClickMs ?? 500} мс`} onChange={(v) => onSetMouseSystem({ doubleClickMs: v })} />
              </div>
            </div>

            <AppleSwitch
              checked={Boolean(mouseSystem.swapButtons)}
              onChange={(v) => onSetMouseSystem({ swapButtons: v })}
              label="Поменять ЛКМ и ПКМ местами"
            />
          </div>

          <div className="liquid-glass rounded-3xl px-5 py-3.5 flex items-center justify-between text-[12.5px] stagger-reveal">
            <span className="text-[var(--text-secondary)]">USB HID</span>
            <span className="font-mono">{device.vid}:{device.pid} · шаг батареи {device.extra?.stepPercent || 10}%</span>
          </div>
        </div>
      )}

      {/* === 2. SNIPER SHIFT + КАЛЬКУЛЯТОР eDPI === */}
      {tab === 'sniper' && (
        <div className="flex flex-col gap-3">
          <div className="liquid-glass rounded-3xl p-4 flex flex-col gap-2 stagger-reveal">
            <div className="flex items-center gap-2">
              <Target className="w-4 h-4 text-[#007AFF]" />
              <span className="text-[14.5px] font-semibold">Sniper Shift (DPI Clutch)</span>
              <GlassTooltip
                title="Sniper Shift"
                text="Временно снижает скорость курсора пока зажата выбранная клавиша — удобно для точного прицеливания. При отпускании скорость сразу возвращается."
              />
            </div>

            <AppleSwitch
              checked={Boolean(config.sniperEnabled)}
              onChange={(v) => onUpdateConfig({ sniperEnabled: v })}
              label="Активировать при удержании клавиши"
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <div className="flex flex-col gap-1">
                <span className="text-[11.5px] text-[var(--text-secondary)] px-1">Клавиша удержания</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {SNIPER_KEYS.map((k) => (
                    <button
                      key={k.id}
                      onClick={() => onUpdateConfig({ sniperKey: k.id })}
                      className={`py-1.5 px-2.5 rounded-xl text-[12px] font-medium ios-spring cursor-pointer ${
                        (config.sniperKey || 'lalt') === k.id
                          ? 'bg-[var(--text-primary)] text-[var(--bg-base)]'
                          : 'bg-[var(--glass-subtle)] text-[var(--text-primary)] hover:bg-[var(--glass-hover)]'
                      }`}
                    >
                      {k.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="px-3.5 py-2 rounded-2xl bg-[var(--glass-subtle)] flex flex-col justify-center gap-1">
                <div className="flex justify-between text-[12px]">
                  <span className="font-medium">Скорость в прицеле</span>
                  <span className="font-semibold tabular-nums">{config.sniperSpeed ?? 4} / 20</span>
                </div>
                <LiquidSlider value={config.sniperSpeed ?? 4} min={1} max={10} accent="blue" label="Скорость Sniper Shift" valueText={`${config.sniperSpeed ?? 4}`} onChange={(v) => onUpdateConfig({ sniperSpeed: v })} />
              </div>
            </div>

            <AppleSwitch
              checked={Boolean(config.autoCs2MouseRaw)}
              onChange={(v) => onUpdateConfig({ autoCs2MouseRaw: v })}
              label="Авто-режим Raw 1:1 в играх"
              badge={
                <GlassTooltip
                  title="Авто-режим Raw 1:1"
                  text="Автоматически выключает ускорение указателя и выставляет 6/11 (1:1) при запуске игры."
                />
              }
            />
          </div>

          <div className="liquid-glass rounded-3xl p-4 flex flex-col gap-2.5 stagger-reveal" style={{ animationDelay: '45ms' }}>
            <div className="flex items-center gap-2">
              <Crosshair className="w-4 h-4 text-[#007AFF]" />
              <span className="text-[14.5px] font-semibold">Калькулятор eDPI</span>
              <GlassTooltip
                title="Эффективный DPI (eDPI)"
                text="Реальная чувствительность в шутерах (DPI × сенса в игре) и расстояние по коврику для полного разворота на 360°."
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="flex flex-col gap-2">
                <div className="flex justify-between text-[12.5px]">
                  <span className="text-[var(--text-secondary)]">DPI</span>
                  <span className="font-semibold tabular-nums">{dpi}</span>
                </div>
                <div className="flex gap-1.5">
                  {[400, 800, 1600, 3200].map((v) => (
                    <button
                      key={v}
                      onClick={() => {
                        setDpi(v);
                        try { localStorage.setItem('shark_dpi', String(v)); } catch {}
                      }}
                      className={`flex-1 py-1.5 rounded-xl text-[12px] font-medium ios-spring cursor-pointer ${
                        dpi === v ? 'bg-[var(--text-primary)] text-[var(--bg-base)]' : 'bg-[var(--glass-subtle)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-[12.5px]">
                  <span className="text-[var(--text-secondary)]">Чувствительность в игре</span>
                  <span className="font-semibold tabular-nums">{sens.toFixed(2)}</span>
                </div>
                <LiquidSlider
                  value={sens}
                  min={0.2}
                  max={4.0}
                  step={0.05}
                  accent="blue"
                  label="Чувствительность в игре"
                  valueText={sens.toFixed(2)}
                  onChange={(v) => {
                    setSens(v);
                    try { localStorage.setItem('shark_sens', String(v)); } catch {}
                  }}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-2xl bg-[var(--glass-subtle)] px-3.5 py-2.5">
                <div className="text-[11px] text-[var(--text-secondary)]">eDPI (CS2)</div>
                <div className="text-[21px] font-bold tracking-tight tabular-nums leading-tight mt-0.5">{edpi}</div>
              </div>
              <div className="rounded-2xl bg-[var(--glass-subtle)] px-3.5 py-2.5">
                <div className="text-[11px] text-[var(--text-secondary)]">Оборот 360°</div>
                <div className="text-[21px] font-bold tracking-tight tabular-nums leading-tight mt-0.5">
                  {cm360} <span className="text-[12.5px] font-medium text-[var(--text-secondary)]">см</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {[
                { game: 'Valorant', val: (sens / 3.181818).toFixed(2) },
                { game: 'Apex Legends', val: sens.toFixed(2) },
                { game: 'Overwatch 2', val: (sens * 3.333333).toFixed(2) },
              ].map((g) => (
                <div key={g.game} className="rounded-2xl bg-[var(--glass-subtle)] px-3 py-2 flex flex-col">
                  <span className="text-[10.5px] text-[var(--text-tertiary)] truncate">{g.game}</span>
                  <span className="text-[14px] font-semibold tabular-nums mt-0.5">{g.val}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* === 3. ДИАГНОСТИКА === */}
      {tab === 'tests' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div
            onPointerMove={handlePointerMove}
            className="liquid-glass rounded-3xl p-5 flex flex-col justify-between gap-4 border border-dashed border-[var(--glass-border-outer)] hover:border-[#007AFF] cursor-crosshair stagger-reveal"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Gauge className="w-4 h-4 text-[#007AFF]" />
                <span className="text-[14px] font-semibold">Polling Rate</span>
                <GlassTooltip
                  title="Частота опроса (Гц)"
                  text="Сколько раз в секунду мышь отправляет координаты сенсора в ПК. Поводи мышкой внутри поля, чтобы замерить реальный пик."
                />
              </div>
              <button
                onClick={() => { timestampsRef.current = []; setLiveHz(0); setPeakHz(0); setHzHistory([]); }}
                className="w-7 h-7 rounded-xl bg-[var(--glass-subtle)] hover:bg-[var(--glass-hover)] flex items-center justify-center ios-spring cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-baseline justify-between">
              <div className="text-[34px] font-bold tracking-tight tabular-nums leading-none">
                {liveHz} <span className="text-[14px] font-medium text-[var(--text-secondary)]">Гц</span>
              </div>
              <div className="text-right">
                <div className="text-[11px] text-[var(--text-tertiary)]">ПИК</div>
                <div className="text-[18px] font-semibold text-[#34C759] tabular-nums">{peakHz} Гц</div>
              </div>
            </div>

            {(() => {
              const valid = hzHistory.filter((v) => v > 0);
              if (valid.length < 3) {
                return (
                  <div className="text-[11px] text-[var(--text-tertiary)]">
                    Поводи мышкой по кругу 1–2 секунды для замера стабильности сенсора
                  </div>
                );
              }
              const avgHz = Math.round(valid.reduce((s, v) => s + v, 0) / valid.length);
              const jitterHz = Math.round(Math.max(...valid.map((v) => Math.abs(v - avgHz))));
              const stable = jitterHz <= Math.max(40, avgHz * 0.12);
              return (
                <div className="flex items-center justify-between text-[11.5px]">
                  <span className="text-[var(--text-secondary)] tabular-nums">
                    Среднее: <strong className="text-[var(--text-primary)]">{avgHz} Гц</strong>
                  </span>
                  <span className={`px-2 py-0.5 rounded-full font-semibold tabular-nums ${
                    stable ? 'bg-[#34C759]/14 text-[#34C759]' : 'bg-[#FF9F0A]/14 text-[#FF9F0A]'
                  }`}>
                    Разброс ±{jitterHz} Гц
                  </span>
                </div>
              );
            })()}

            <div className="h-12 flex items-end gap-1 pt-2">
              {Array.from({ length: 28 }).map((_, i) => {
                const v = hzHistory[i] || 0;
                const h = peakHz > 0 ? Math.max(8, Math.round((v / Math.max(peakHz, 1000)) * 100)) : 8;
                return (
                  <div key={i} style={{ height: `${h}%` }} className={`flex-1 rounded-full ${v > 0 ? 'bg-[#007AFF]/75' : 'bg-[var(--glass-subtle)]'}`} />
                );
              })}
            </div>
          </div>

          <div className="liquid-glass rounded-3xl p-5 flex flex-col justify-between gap-4 stagger-reveal" style={{ animationDelay: '45ms' }}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <MousePointerClick className="w-4 h-4 text-[#34C759]" />
                <span className="text-[14px] font-semibold">Тест дабл-клика</span>
                <GlassTooltip
                  title="Проверка микриков"
                  text="Ловит случайные паразитные двойные нажатия быстрее 60 мс, возникающие при износе переключателей мыши."
                />
              </div>
              <button
                onClick={() => {
                  lastClickRef.current = 0;
                  setClickStats({ total: 0, minMs: null, doubleClicks: 0, lastMs: null });
                }}
                className="w-7 h-7 rounded-xl bg-[var(--glass-subtle)] hover:bg-[var(--glass-hover)] flex items-center justify-center ios-spring cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              onMouseDown={handleTestClick}
              className="w-full py-6 rounded-2xl bg-[var(--glass-subtle)] hover:bg-[var(--glass-hover)] text-[14px] font-semibold ios-spring cursor-pointer"
            >
              Кликай здесь ({clickStats.total})
            </button>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-[var(--glass-subtle)] py-2">
                <div className="text-[10.5px] text-[var(--text-tertiary)]">ПОСЛ.</div>
                <div className="text-[14px] font-semibold tabular-nums">
                  {clickStats.lastMs !== null ? `${clickStats.lastMs} мс` : '—'}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--glass-subtle)] py-2">
                <div className="text-[10.5px] text-[var(--text-tertiary)]">МИН.</div>
                <div className="text-[14px] font-semibold tabular-nums">
                  {clickStats.minMs !== null ? `${clickStats.minMs} мс` : '—'}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--glass-subtle)] py-2">
                <div className="text-[10.5px] text-[var(--text-tertiary)]">СБОИ &lt;60мс</div>
                <div className={`text-[14px] font-semibold tabular-nums ${clickStats.doubleClicks > 0 ? 'text-[#FF3B30]' : 'text-[#34C759]'}`}>
                  {clickStats.doubleClicks}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
