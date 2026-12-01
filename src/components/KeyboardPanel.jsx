import React, { useState, useEffect, useRef } from 'react';
import { Keyboard, Gamepad2, Gauge, RotateCcw, ExternalLink, Cable, Radio } from 'lucide-react';
import { AppleSwitch } from './AppleSwitch.jsx';
import { LiquidSlider } from './LiquidSlider.jsx';
import { GlassTooltip } from './GlassTooltip.jsx';

const SOCD_MODES = [
  { id: 'last', label: 'Last Input', meta: 'Последняя' },
  { id: 'neutral', label: 'Neutral', meta: 'Стоп' },
  { id: 'first', label: 'First Input', meta: 'Первая' },
];

export function KeyboardPanel({
  device,
  inputState,
  config,
  keyboardSystem,
  onUpdateConfig,
  onSetKeyboardSystem,
  onResetCounterStrafe,
  onSetKeyboardTester,
  onOpenWebHid,
  onOpenExternal,
}) {
  const [tab, setTab] = useState('snaptap');
  const [pressedWasd, setPressedWasd] = useState({ w: false, a: false, s: false, d: false });
  const [activeCodes, setActiveCodes] = useState([]);
  const [maxNkro, setMaxNkro] = useState(0);
  const [lastHoldMs, setLastHoldMs] = useState(null);
  const downTimeRef = useRef({});
  const cs = inputState.counterStrafe || { total: 0, ideal: 0, idealPct: 0, avgOverlapMs: 0, avgGapMs: 0, events: [] };

  // Включаем быстрый live-поток анализатора, пока пользователь открыл вкладку Snap Tap / WASD
  const testerCbRef = useRef(onSetKeyboardTester);
  testerCbRef.current = onSetKeyboardTester;
  useEffect(() => {
    testerCbRef.current?.(tab === 'snaptap');
    return () => {
      testerCbRef.current?.(false);
    };
  }, [tab]);

  useEffect(() => {
    const mapWasd = (code) => {
      if (code === 'KeyW') return 'w';
      if (code === 'KeyA') return 'a';
      if (code === 'KeyS') return 's';
      if (code === 'KeyD') return 'd';
      return null;
    };

    const onDown = (e) => {
      if (!e.repeat) downTimeRef.current[e.code] = performance.now();
      const k = mapWasd(e.code);
      if (k) setPressedWasd((p) => (p[k] ? p : { ...p, [k]: true }));
      setActiveCodes((prev) => {
        if (prev.includes(e.code)) return prev;
        const next = [...prev, e.code];
        setMaxNkro((m) => (next.length > m ? next.length : m));
        return next;
      });
    };

    const onUp = (e) => {
      const start = downTimeRef.current[e.code];
      if (start) {
        setLastHoldMs(Math.round(performance.now() - start));
        delete downTimeRef.current[e.code];
      }
      const k = mapWasd(e.code);
      if (k) setPressedWasd((p) => (!p[k] ? p : { ...p, [k]: false }));
      setActiveCodes((prev) => prev.filter((c) => c !== e.code));
    };

    const onBlur = () => {
      setPressedWasd({ w: false, a: false, s: false, d: false });
      setActiveCodes([]);
      downTimeRef.current = {};
    };

    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const isSnapActive = Boolean(inputState.snapTapActive);

  return (
    <div className="flex flex-col gap-5">
      <div role="tablist" aria-label="Параметры клавиатуры" className="inline-flex p-1 rounded-2xl liquid-pill self-start gap-0.5 flex-wrap">
        {[
          { id: 'snaptap', label: 'Snap Tap · Контрстрейфы' },
          { id: 'rapidtrigger', label: 'Магнитка · Rapid Trigger' },
          { id: 'gamemode', label: 'Игровой режим · KeyControl' },
          { id: 'keys', label: 'Отклик и NKRO' },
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

      {/* === 1. SNAP TAP / SOCD === */}
      {tab === 'snaptap' && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-7 liquid-glass rounded-3xl p-5 flex flex-col gap-3 stagger-reveal">
            <div className="flex items-center justify-between gap-2 pb-1">
              <div className="flex items-center gap-2">
                <span className="text-[15px] font-semibold">Snap Tap</span>
                <GlassTooltip
                  title="Snap Tap (SOCD)"
                  text="Разрешает конфликт противоположных клавиш движения (A/D, W/S): при нажатии новой клавиши предыдущая мгновенно отпускается для резкого контр-стрейфа."
                />
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                    isSnapActive ? 'bg-[#34C759]/18 text-[#34C759]' : 'bg-[var(--glass-subtle)] text-[var(--text-secondary)]'
                  }`}
                >
                  {isSnapActive ? (inputState.autoActivated ? 'Авто' : 'Активен') : 'Выкл'}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[#34C759]/14 text-[#1e9e42] dark:text-[#4ade80] text-[10.5px] font-semibold">
                  FACEIT OK
                </span>
                <span
                  className="px-2 py-0.5 rounded-full bg-[#FF9500]/16 text-[#c76a00] dark:text-[#fbbf24] text-[10.5px] font-semibold"
                  title="На официальных серверах Valve Premier / ММ за Snap Tap может прилететь кик (Input automation)"
                >
                  Premier ⛔
                </span>
              </div>
              <span className="text-[11.5px] font-mono text-[var(--text-tertiary)]">Ctrl+Shift+F9</span>
            </div>

            <AppleSwitch
              checked={config.snapTapEnabled}
              onChange={(v) => onUpdateConfig({ snapTapEnabled: v })}
              label="Активен вручную"
            />
            <AppleSwitch
              checked={config.socdOnlyInGame !== false}
              onChange={(v) => onUpdateConfig({ socdOnlyInGame: v })}
              label="Только в окне игры (не мешать в чате)"
              badge={
                <GlassTooltip
                  title="Фильтр активного окна"
                  text="В браузере, Discord и блокноте Snap Tap не срабатывает, чтобы спокойно печатать текст, а включается только в игре и здесь на тесте."
                />
              }
            />
            <AppleSwitch
              checked={config.counterStrafeTrainer !== false}
              onChange={(v) => onUpdateConfig({ counterStrafeTrainer: v })}
              label="Тренажёр контрстрейфов (100% VAC Safe)"
              badge={
                <GlassTooltip
                  title="Легальный замер тайминга рук"
                  text="Только считывает переходы A↔D и считает перехлёст в миллисекундах без подмены клавиш. Безопасно даже в Premier."
                />
              }
            />

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-1.5 px-1">
                <span className="text-[12px] text-[var(--text-secondary)] font-medium">Алгоритм приоритета</span>
                <GlassTooltip
                  title="Режимы SOCD"
                  text="Last Input — работает последняя нажатая клавиша (классический Snap Tap). Neutral — обе клавиши гасят друг друга для полной остановки. First Input — держится первая нажатая."
                />
              </div>
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-[var(--glass-subtle)]">
                {SOCD_MODES.map((m) => {
                  const active = (config.socdMode || 'last') === m.id;
                  return (
                    <button
                      key={m.id}
                      onClick={() => onUpdateConfig({ socdMode: m.id })}
                      className={`py-2 px-2 rounded-xl text-center ios-spring cursor-pointer ${
                        active ? 'liquid-glass-strong text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      <div className="text-[12.5px] font-semibold">{m.label}</div>
                      <div className="text-[10.5px] text-[var(--text-tertiary)]">{m.meta}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1">
              <AppleSwitch checked={config.snapTapAD} onChange={(v) => onUpdateConfig({ snapTapAD: v })} label="Ось A / D" />
              <AppleSwitch checked={config.snapTapWS} onChange={(v) => onUpdateConfig({ snapTapWS: v })} label="Ось W / S" />
            </div>

            <div className="px-3.5 py-2.5 rounded-2xl bg-[var(--glass-subtle)] flex flex-col gap-1">
              <div className="flex justify-between text-[12.5px] items-center">
                <span className="inline-flex items-center gap-1 font-medium">
                  Микро-джиттер
                  <GlassTooltip
                    title="Микро-джиттер отпускания"
                    text="Добавляет небольшую случайную задержку (в мс) при переключении противоположных клавиш для более естественного тайминга."
                  />
                </span>
                <span className="font-semibold tabular-nums">
                  {config.socdJitterMs ? `0–${config.socdJitterMs} мс` : '0 мс'}
                </span>
              </div>
              <LiquidSlider value={config.socdJitterMs ?? 0} min={0} max={15} accent="green" label="Микро-джиттер" valueText={`${config.socdJitterMs ?? 0} мс`} onChange={(v) => onUpdateConfig({ socdJitterMs: v })} />
            </div>
          </div>

          {/* Тест WASD + живой анализатор контрстрейфов CS2 */}
          <div className="md:col-span-5 liquid-glass rounded-3xl p-5 flex flex-col justify-between gap-3 stagger-reveal" style={{ animationDelay: '45ms' }}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[14px] font-semibold">Тест WASD и Контрстрейфы</span>
              <div className="flex items-center gap-1.5">
                <span className="text-[11.5px] text-[var(--text-secondary)] tabular-nums">SOCD: {inputState.socdTriggers || 0}</span>
                <button
                  type="button"
                  onClick={() => onResetCounterStrafe?.()}
                  title="Сбросить замер контрстрейфов"
                  className="p-1.5 rounded-full liquid-pill hover:bg-[var(--glass-hover)] text-[var(--text-secondary)] ios-spring cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
              </div>
            </div>

            <div className="flex flex-col items-center gap-2 py-2">
              <KeyCap letter="W" active={pressedWasd.w} socd={isSnapActive && config.snapTapWS} />
              <div className="flex items-center gap-2.5">
                <KeyCap letter="A" active={pressedWasd.a} socd={isSnapActive && config.snapTapAD} />
                <KeyCap letter="S" active={pressedWasd.s} socd={isSnapActive && config.snapTapWS} />
                <KeyCap letter="D" active={pressedWasd.d} socd={isSnapActive && config.snapTapAD} />
              </div>
            </div>

            <div className="rounded-2xl bg-[var(--glass-subtle)] p-2.5 flex flex-col gap-2">
              <div className="grid grid-cols-3 gap-1.5 text-center">
                <div className="rounded-xl bg-[var(--glass-hover)] py-1.5 px-1">
                  <div className="text-[10px] text-[var(--text-secondary)]">Идеально</div>
                  <div className="text-[13px] font-bold tabular-nums text-[#1e9e42] dark:text-[#4ade80]">
                    {cs.total > 0 ? `${cs.idealPct}%` : '—'}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--glass-hover)] py-1.5 px-1">
                  <div className="text-[10px] text-[var(--text-secondary)]">Перехлёст</div>
                  <div className="text-[13px] font-bold tabular-nums">
                    {cs.total > 0 ? `${cs.avgOverlapMs} мс` : '—'}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--glass-hover)] py-1.5 px-1">
                  <div className="text-[10px] text-[var(--text-secondary)]">Пауза A↔D</div>
                  <div className="text-[13px] font-bold tabular-nums">
                    {cs.avgGapMs > 0 ? `${cs.avgGapMs} мс` : '—'}
                  </div>
                </div>
              </div>

              {cs.events && cs.events.length > 0 ? (
                <div className="flex items-center justify-center gap-1 flex-wrap">
                  {cs.events.slice(0, 4).map((ev, i) => (
                    <span
                      key={`${ev.dir}-${i}`}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold tabular-nums ${
                        ev.kind === 'ideal'
                          ? 'bg-[#34C759]/15 text-[#1e9e42] dark:text-[#4ade80]'
                          : ev.kind === 'overlap'
                          ? 'bg-[#FF3B30]/15 text-[#FF3B30]'
                          : 'bg-[#FF9500]/16 text-[#c76a00] dark:text-[#fbbf24]'
                      }`}
                    >
                      {ev.dir} {ev.ms}мс{ev.socd ? ' ⚡' : ''}
                    </span>
                  ))}
                </div>
              ) : (
                <div className="text-[11px] text-[var(--text-secondary)] text-center">
                  Пострейфьтесь A и D здесь или в CS2 для замера в мс
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* === 2. МАГНИТНЫЕ СВИТЧИ И RAPID TRIGGER === */}
      {tab === 'rapidtrigger' && (
        <div className="flex flex-col gap-4">
          <div className="liquid-glass rounded-3xl p-5 flex flex-col gap-4 stagger-reveal">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-[#34C759]/14 flex items-center justify-center shrink-0">
                  <Gauge className="w-5 h-5 text-[#34C759]" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[15px] font-semibold">
                      {device?.name || 'AJAZZ AK820 MAX ULTRA'} · Rapid Trigger
                    </span>
                    <GlassTooltip
                      title="Как работает Rapid Trigger по 2.4 ГГц и кабелю"
                      text="Магнитные датчики и Rapid Trigger хранятся во встроенной памяти самой клавиатуры — поэтому в игре они работают по радиоканалу 2.4 ГГц (1000 Гц) без кабеля! А провод USB-C нужен только на 1 минуту при изменении миллиметров через WebHID или для режима 8000 Гц."
                    />
                  </div>
                  <div className="text-[12px] text-[var(--text-secondary)] flex items-center gap-2 mt-0.5 flex-wrap">
                    <span>USB ID: {device?.vid || '0C45'}:{device?.pid || 'FEFC'}</span>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1">
                      {device?.charging ? <Cable className="w-3.5 h-3.5 text-[#34C759]" /> : <Radio className="w-3.5 h-3.5 text-[#007AFF]" />}
                      {device?.charging ? 'Кабель / Зарядка' : 'Радиоканал 2.4 ГГц'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => onOpenWebHid?.('https://ajazz.driveall.cn/')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--text-primary)] text-[var(--bg-base)] text-[12.5px] font-semibold ios-spring cursor-pointer"
                >
                  <Gauge className="w-3.5 h-3.5" />
                  Настроить Rapid Trigger (WebHID)
                </button>
                <button
                  type="button"
                  onClick={() => onOpenExternal?.('https://ajazz.driveall.cn/')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full liquid-pill hover:bg-[var(--glass-hover)] text-[12px] font-semibold ios-spring cursor-pointer"
                  title="Открыть официальный WebHID-конфигуратор AJAZZ в Chrome / Edge"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[#007AFF]" />
                  В браузере
                </button>
              </div>
            </div>

            <div className="rounded-2xl bg-[#34C759]/10 px-4 py-3 text-[12px] text-[var(--text-secondary)] leading-relaxed">
              <strong className="text-[var(--text-primary)]">Важно для безпровода:</strong> настроенные миллиметры <strong className="text-[var(--text-primary)]">Rapid Trigger</strong> сохраняются в чип самой клавиатуры и продолжают работать в CS2 по <strong className="text-[var(--text-primary)]">2.4 ГГц</strong> без кабеля. Кабель USB-C нужен только в момент правки миллиметров в WebHID-драйвере или для <strong className="text-[var(--text-primary)]">8000 Гц</strong>.
            </div>

            {/* Шпаргалка оптимальных значений для CS2 на магнитке */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <div className="rounded-2xl bg-[var(--glass-subtle)] px-3.5 py-3 flex flex-col gap-1">
                <span className="text-[11px] font-semibold text-[#007AFF]">Срабатывание (Actuation)</span>
                <span className="text-[15px] font-bold tabular-nums">0.2 – 0.4 мм</span>
                <span className="text-[11px] text-[var(--text-secondary)]">Для W / A / S / D; для Пробела и Shift ставь 0.8–1.2 мм, чтобы не мисскликать.</span>
              </div>
              <div className="rounded-2xl bg-[var(--glass-subtle)] px-3.5 py-3 flex flex-col gap-1">
                <span className="text-[11px] font-semibold text-[#34C759]">Rapid Trigger (Сброс)</span>
                <span className="text-[15px] font-bold tabular-nums">0.15 – 0.25 мм</span>
                <span className="text-[11px] text-[var(--text-secondary)]">Мгновенный сброс при движении пальца вверх — 100% легально для VAC и Premier.</span>
              </div>
              <div className="rounded-2xl bg-[var(--glass-subtle)] px-3.5 py-3 flex flex-col gap-1">
                <span className="text-[11px] font-semibold text-[#AF52DE]">Режимы CS2 / FACEIT</span>
                <span className="text-[15px] font-bold tabular-nums">RT + SOCD</span>
                <span className="text-[11px] text-[var(--text-secondary)]">В Premier держи только Rapid Trigger; на FACEIT можно дополнительно включить Snap Tap.</span>
              </div>
            </div>
          </div>

          <div className="liquid-glass rounded-3xl p-5 flex flex-col gap-2 stagger-reveal" style={{ animationDelay: '45ms' }}>
            <div className="flex items-center justify-between gap-2 pb-1">
              <div className="flex items-center gap-1.5">
                <span className="text-[14.5px] font-semibold">Чистый ввод Windows (под 1K–8K Hz и CS2)</span>
                <GlassTooltip
                  title="Защита от системных сбоев"
                  text="Отключает встроенные функции Windows StickyKeys, FilterKeys и ToggleKeys — случайное нажатие Shift 5 раз больше не прервёт раунд."
                />
              </div>
              <button
                type="button"
                onClick={() => setTab('keys')}
                className="px-3 py-1 rounded-full liquid-pill hover:bg-[var(--glass-hover)] text-[11.5px] font-semibold ios-spring cursor-pointer"
              >
                Отклик и NKRO →
              </button>
            </div>
            <AppleSwitch
              checked={Boolean(keyboardSystem.accessibilityDisabled)}
              onChange={(v) => onSetKeyboardSystem({ accessibilityDisabled: v })}
              label="Отключить залипание клавиш и окно 5× Shift (Sticky / FilterKeys)"
            />
          </div>
        </div>
      )}

      {/* === 2. ИГРОВОЙ РЕЖИМ И KEYCONTROL === */}
      {tab === 'gamemode' && (
        <div className="flex flex-col gap-4">
          <div className="liquid-glass rounded-3xl p-5 flex flex-col gap-1 stagger-reveal">
            <div className="flex items-center justify-between pb-2 px-1">
              <div className="flex items-center gap-2">
                <Gamepad2 className="w-4 h-4 text-[var(--text-secondary)]" />
                <span className="text-[14.5px] font-semibold">Авто-профили и KeyControl</span>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold ${
                  inputState.cs2Running ? 'bg-[#34C759]/18 text-[#34C759]' : 'bg-[var(--glass-subtle)] text-[var(--text-tertiary)]'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${inputState.cs2Running ? 'bg-[#34C759]' : 'bg-current'}`} />
                {inputState.cs2Running ? 'Игра активна' : 'Ожидание игры'}
              </span>
            </div>

            <AppleSwitch
              checked={config.autoCs2Profile}
              onChange={(v) => onUpdateConfig({ autoCs2Profile: v })}
              label="Авто-профиль в играх"
              badge={
                <GlassTooltip
                  title="Авто-профиль"
                  text="Автоматически включает Snap Tap при запуске игры и выключает после выхода из неё."
                />
              }
            />
            <AppleSwitch
              checked={Boolean(config.capsToF13)}
              onChange={(v) => onUpdateConfig({ capsToF13: v })}
              label="Caps Lock → F13 (Push-to-Talk)"
              badge={
                <GlassTooltip
                  title="Caps Lock → F13"
                  text="Переназначает Caps Lock на свободную клавишу F13: удобно биндить голосовой чат без случайного включения ЗАГЛАВНЫХ БУКВ."
                />
              }
            />
            <AppleSwitch
              checked={Boolean(config.raltMuteMic)}
              onChange={(v) => onUpdateConfig({ raltMuteMic: v })}
              label="Правый Alt → Mute микрофона"
              badge={
                <GlassTooltip
                  title="Быстрый Mute микрофона"
                  text="Одно нажатие Правого Alt мгновенно включает или отключает системный микрофон в любой игре."
                />
              }
            />
          </div>

          <div className="liquid-glass rounded-3xl p-4 grid grid-cols-1 md:grid-cols-2 gap-1 stagger-reveal" style={{ animationDelay: '45ms' }}>
            <AppleSwitch checked={config.blockWinKey} onChange={(v) => onUpdateConfig({ blockWinKey: v })} label="Блокировать Win" />
            <AppleSwitch checked={config.blockCapsLock} onChange={(v) => onUpdateConfig({ blockCapsLock: v })} label="Блокировать Caps Lock" />
            <AppleSwitch checked={config.blockAltTab} onChange={(v) => onUpdateConfig({ blockAltTab: v })} label="Блокировать Alt + Tab" />
            <AppleSwitch checked={config.blockAltF4} onChange={(v) => onUpdateConfig({ blockAltF4: v })} label="Блокировать Alt + F4" />
          </div>
        </div>
      )}

      {/* === 3. ОТКЛИК И NKRO === */}
      {tab === 'keys' && (
        <div className="flex flex-col gap-4">
          <div className="liquid-glass rounded-3xl p-5 flex flex-col gap-4 stagger-reveal">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <span className="text-[14.5px] font-semibold">Отклик и повтор Windows</span>
                <GlassTooltip
                  title="Tachyon · Макс. отклик"
                  text="Устанавливает минимальную задержку перед повтором клавиши (250 мс) и максимальную частоту повторения в Windows (31/31)."
                />
              </div>
              <button
                onClick={() => onSetKeyboardSystem({ repeatDelay: 0, repeatSpeed: 31 })}
                className="px-3.5 py-1.5 rounded-full text-[12px] font-semibold bg-[var(--text-primary)] text-[var(--bg-base)] ios-spring cursor-pointer"
              >
                Tachyon · Макс. отклик
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="px-3.5 py-2.5 rounded-2xl bg-[var(--glass-subtle)] flex flex-col gap-1">
                <div className="flex justify-between text-[13px]">
                  <span className="font-medium">Задержка повтора</span>
                  <span className="font-semibold tabular-nums">
                    {['250 мс', '500 мс', '750 мс', '1000 мс'][keyboardSystem.repeatDelay ?? 1]}
                  </span>
                </div>
                <LiquidSlider value={keyboardSystem.repeatDelay ?? 1} min={0} max={3} accent="blue" label="Задержка повтора" valueText={String(keyboardSystem.repeatDelay ?? 1)} onChange={(v) => onSetKeyboardSystem({ repeatDelay: v })} />
              </div>

              <div className="px-3.5 py-2.5 rounded-2xl bg-[var(--glass-subtle)] flex flex-col gap-1">
                <div className="flex justify-between text-[13px]">
                  <span className="font-medium">Скорость повтора</span>
                  <span className="font-semibold tabular-nums">{keyboardSystem.repeatSpeed ?? 31} / 31</span>
                </div>
                <LiquidSlider value={keyboardSystem.repeatSpeed ?? 31} min={0} max={31} accent="blue" label="Скорость повтора" valueText={`${keyboardSystem.repeatSpeed ?? 31} из 31`} onChange={(v) => onSetKeyboardSystem({ repeatSpeed: v })} />
              </div>
            </div>
          </div>

          <div className="liquid-glass rounded-3xl p-5 flex flex-col gap-3 stagger-reveal" style={{ animationDelay: '45ms' }}>
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-1.5">
                <Keyboard className="w-4 h-4 text-[var(--text-secondary)]" />
                <span className="text-[14px] font-semibold">Тестер клавиш · NKRO</span>
                <GlassTooltip
                  title="Тестер NKRO"
                  text="Показывает все одновременно нажатые клавиши, максимальное их количество и точное время удержания в миллисекундах."
                />
              </div>
              <span className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                Зажато: {activeCodes.length} · Пик: {maxNkro} {lastHoldMs !== null ? `· Удержание: ${lastHoldMs} мс` : ''}
              </span>
            </div>

            <div className="min-h-14 rounded-2xl bg-[var(--glass-subtle)] p-3 flex items-center flex-wrap gap-1.5">
              {activeCodes.length === 0 ? (
                <span className="text-[12.5px] text-[var(--text-tertiary)]">Нажми любые клавиши</span>
              ) : (
                activeCodes.map((code) => (
                  <span key={code} className="px-2.5 py-1 rounded-xl bg-[var(--text-primary)] text-[var(--bg-base)] text-[12px] font-mono font-semibold">
                    {code}
                  </span>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function KeyCap({ letter, active, socd }) {
  return (
    <div
      className={`mirror-keycap w-14 h-14 rounded-2xl flex items-center justify-center text-[17px] font-bold select-none ${
        active ? (socd ? 'is-active-green' : 'is-active-blue') : ''
      }`}
    >
      {letter}
    </div>
  );
}
