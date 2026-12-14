import React, { useState, useEffect, useRef, useCallback } from 'react';
import { flushSync } from 'react-dom';
import {
  RefreshCw,
  Settings,
  Plus,
  Minus,
  Maximize2,
  Minimize2,
  X,
  ArrowLeft,
  ChevronRight,
  Radio,
  Moon,
  Headphones,
  Mouse,
  Keyboard,
  Gamepad2,
  BatteryMedium,
  Trash2,
} from 'lucide-react';
import { BatteryRing } from './components/BatteryRing.jsx';
import { HeadsetPanel } from './components/HeadsetPanel.jsx';
import { MousePanel } from './components/MousePanel.jsx';
import { KeyboardPanel } from './components/KeyboardPanel.jsx';
import { BatteryDashboard } from './components/BatteryDashboard.jsx';
import { SettingsModal } from './components/SettingsModal.jsx';
import { AddDeviceModal } from './components/AddDeviceModal.jsx';

function getKindIcon(kind) {
  if (kind === 'headset') return Headphones;
  if (kind === 'keyboard') return Keyboard;
  if (kind === 'gamepad') return Gamepad2;
  return Mouse;
}

function getKindDefaultImage(kind) {
  if (kind === 'headset') return './assets/mchose_v9_pro.png';
  if (kind === 'keyboard') return './assets/ajazz_ak820_max.png';
  return './assets/attack_shark_x3.png';
}

function getShortStatus(dev) {
  if (!dev.donglePresent) return 'Отключён';
  if (dev.charging) return 'Зарядка · 2.4GHz';
  if (dev.connected) return dev.extra?.protocol === 'Bluetooth' ? 'Bluetooth' : '2.4GHz';
  if (dev.sleeping && dev.percent !== null) return 'Сон · 2.4GHz';
  return 'Подключён';
}

export default function App() {
  const [devices, setDevices] = useState([]);
  const [devicesLoaded, setDevicesLoaded] = useState(false);
  const [discoveredDevices, setDiscoveredDevices] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [view, setView] = useState('hub');
  const [detailSubView, setDetailSubView] = useState('controls'); // 'controls' | 'battery'
  const [refreshing, setRefreshing] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [scannedDevices, setScannedDevices] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [toast, setToast] = useState(null);

  const [audio, setAudio] = useState({
    speakerVolume: 100,
    speakerMuted: false,
    speakerName: 'MCHOSE V9 PRO',
    speakerIsMchose: true,
    balance: 0,
    micVolume: 100,
    micMuted: false,
    micName: 'Mic (MCHOSE V9 PRO)',
    micIsMchose: true,
    sessions: [],
  });

  const [mouseSystem, setMouseSystem] = useState({
    pointerSpeed: 10,
    enhancePointerPrecision: false,
    wheelScrollLines: 3,
    doubleClickMs: 500,
    swapButtons: false,
  });

  const [keyboardSystem, setKeyboardSystem] = useState({
    repeatDelay: 1,
    repeatSpeed: 31,
    accessibilityDisabled: false,
  });

  const [inputState, setInputState] = useState({
    snapTapEnabled: false,
    snapTapActive: false,
    socdMode: 'last',
    snapTapAD: true,
    snapTapWS: false,
    socdJitterMs: 0,
    socdOnlyInGame: true,
    counterStrafeTrainer: true,
    liveTesterActive: false,
    blockWinKey: false,
    blockCapsLock: false,
    blockAltTab: false,
    blockAltF4: false,
    capsToF13: false,
    raltMuteMic: false,
    sniperEnabled: false,
    sniperKey: 'lalt',
    sniperSpeed: 4,
    autoCs2Profile: false,
    cs2Running: false,
    activeGame: null,
    autoActivated: false,
    socdTriggers: 0,
    hookActive: false,
    counterStrafe: { total: 0, ideal: 0, idealPct: 0, avgOverlapMs: 0, avgGapMs: 0, events: [] },
  });

  const [config, setConfig] = useState({
    snapTapEnabled: false,
    socdMode: 'last',
    snapTapAD: true,
    snapTapWS: false,
    socdJitterMs: 0,
    socdOnlyInGame: true,
    counterStrafeTrainer: true,
    blockWinKey: false,
    blockCapsLock: false,
    blockAltTab: false,
    blockAltF4: false,
    capsToF13: false,
    raltMuteMic: false,
    sniperEnabled: false,
    sniperKey: 'lalt',
    sniperSpeed: 4,
    gameChatBalance: 0,
    autoCs2Profile: false,
    autoCs2VolumeEnabled: false,
    autoCs2Volume: 80,
    autoCs2MouseRaw: false,
    lowBatteryAlerts: true,
    lowBatteryThreshold: 20,
    trayColorByLevel: true,
    trayPopupOnHover: true,
    taskbarStripEnabled: false,
    taskbarHideInGame: true,
    eveningReminderEnabled: false,
    eveningReminderHour: 21,
    eveningReminderThreshold: 25,
    eveningReminderDeferInGame: true,
    gamepadVibrationAlerts: true,
    autoDiscoverAdd: true,
    pollIntervalSec: 8,
  });

  const [appSettings, setAppSettings] = useState({
    autoLaunch: false,
    startMinimized: false,
  });
  const [isMaximized, setIsMaximized] = useState(false);

  const [themeMode, setThemeMode] = useState(() => {
    try {
      const stored = localStorage.getItem('color-scheme');
      return stored === 'light' || stored === 'dark' ? stored : 'system';
    } catch {
      return 'system';
    }
  });
  const [systemPrefersDark, setSystemPrefersDark] = useState(
    () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false
  );

  const hubHeadingRef = useRef(null);
  const detailHeadingRef = useRef(null);
  const toastTimerRef = useRef(null);
  const lastConfigEditAtRef = useRef(0);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === 'color-scheme') {
        const next = e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : 'system';
        setThemeMode(next);
        const meta = document.querySelector('meta[name="color-scheme"]');
        if (meta) meta.content = next === 'system' ? 'light dark' : next;
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const handleThemeChange = useCallback((mode) => {
    setThemeMode(mode);
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.content = mode === 'system' ? 'light dark' : mode;
    try {
      if (mode === 'system') localStorage.removeItem('color-scheme');
      else localStorage.setItem('color-scheme', mode);
    } catch {}
  }, []);

  const showToast = useCallback((text) => {
    setToast(text);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(() => {
    const api = window.deviceHub;
    if (!api) return;

    const unsubState = api.onState((payload) => {
      if (Array.isArray(payload.devices)) {
        setDevices(payload.devices);
        setDevicesLoaded(true);
        if (payload.devices.length === 0) {
          setView('hub');
          setSelectedId(null);
        } else {
          setSelectedId((prev) =>
            payload.devices.some((d) => d.id === prev) ? prev : payload.devices[0].id
          );
        }
      }
      if (Array.isArray(payload.discoveredDevices)) {
        setDiscoveredDevices(payload.discoveredDevices);
      }
      if (payload.audio) setAudio(payload.audio);
      if (payload.input) setInputState(payload.input);
      if (payload.config && Date.now() - lastConfigEditAtRef.current > 1400) {
        setConfig((prev) => ({ ...prev, ...payload.config }));
      }
      if (payload.mouseSystem) setMouseSystem(payload.mouseSystem);
      if (payload.keyboardSystem) setKeyboardSystem(payload.keyboardSystem);
      setRefreshing(false);
    });

    const unsubToast = api.onToast((msg) => {
      if (msg?.body) showToast(msg.body);
    });

    const unsubNav = api.onOpenDevice((devId) => {
      if (devId) {
        setSelectedId(devId);
        setView('detail');
      }
    });

    const unsubAppSettings = api.onAppSettings?.((s) => {
      if (s) setAppSettings((prev) => ({ ...prev, ...s }));
    });

    const unsubScan = api.onScanResult?.((list) => {
      setScannedDevices(Array.isArray(list) ? list : []);
      setScanning(false);
    });

    const unsubInputLive = api.onInputLive?.((inp) => {
      if (inp) setInputState(inp);
    });

    const unsubMaximized = api.onWindowMaximized?.((val) => {
      setIsMaximized(Boolean(val));
    });

    api.requestState();
    api.requestAppSettings?.();

    return () => {
      unsubState?.();
      unsubToast?.();
      unsubNav?.();
      unsubAppSettings?.();
      unsubScan?.();
      unsubInputLive?.();
      unsubMaximized?.();
    };
  }, [showToast]);

  // Единый плавный View Transition — ОДНО устройство морфится без двоения и ломок
  const openDeviceDetail = (dev) => {
    if (!dev) return;
    const apply = () => {
      flushSync(() => {
        setSelectedId(dev.id);
        setView('detail');
      });
    };

    if (!document.startViewTransition) {
      apply();
      detailHeadingRef.current?.focus();
      return;
    }

    const transition = document.startViewTransition(apply);
    transition.finished.finally(() => detailHeadingRef.current?.focus());
  };

  const navigateToHub = () => {
    const apply = () => {
      flushSync(() => setView('hub'));
    };

    if (!document.startViewTransition) {
      apply();
      hubHeadingRef.current?.focus();
      return;
    }

    const transition = document.startViewTransition(apply);
    transition.finished.finally(() => hubHeadingRef.current?.focus());
  };

  const handleScanDevices = useCallback(() => {
    setScanning(true);
    window.deviceHub?.scanDevices?.();
    setTimeout(() => setScanning(false), 3000);
  }, []);

  const handleAddDevice = (newDev) => {
    window.deviceHub?.addDevice?.(newDev);
    setSelectedId(newDev.id);
  };

  const handleRemoveDevice = (devId) => {
    const remaining = devices.filter((d) => d.id !== devId);
    if (selectedId === devId) setSelectedId(remaining[0]?.id || null);
    window.deviceHub?.removeDevice?.(devId);
  };

  const handleQuickConnectDiscovered = (item) => {
    handleAddDevice({
      id: item.id,
      name: item.name,
      shortName: item.name,
      brand: item.brand || '',
      kind: item.kind,
      vid: item.vid,
      pid: item.pid,
      image: getKindDefaultImage(item.kind),
      autoFetchImage: true,
    });
  };

  const handlePollNow = () => {
    setRefreshing(true);
    window.deviceHub?.pollNow();
    setTimeout(() => setRefreshing(false), 1100);
  };

  const handleUpdateConfig = (patch) => {
    lastConfigEditAtRef.current = Date.now();
    setConfig((prev) => ({ ...prev, ...patch }));
    window.deviceHub?.setConfig(patch);
  };

  const handleSetAudio = (patch) => {
    setAudio((prev) => ({ ...prev, ...patch }));
    window.deviceHub?.setAudio(patch);
  };

  const handleSetAppAudio = (patch) => window.deviceHub?.setAppAudio(patch);

  const handleSetMouseSystem = (patch) => {
    setMouseSystem((prev) => ({ ...prev, ...patch }));
    window.deviceHub?.setMouseSystem(patch);
  };

  const handleSetKeyboardSystem = (patch) => {
    setKeyboardSystem((prev) => ({ ...prev, ...patch }));
    window.deviceHub?.setKeyboardSystem(patch);
  };

  const handleSetAppSettings = (patch) => {
    setAppSettings((prev) => ({ ...prev, ...patch }));
    window.deviceHub?.setAppSettings?.(patch);
  };

  const activeDevice = devices.find((d) => d.id === selectedId) || devices[0];

  return (
    <div className="app-shell">
      {/* Айфоновский зеркальный световой блик (чистый лёгкий CSS, 0 МБ текстур!) */}
      <div className="mirror-sheen-layer" aria-hidden="true" />

      {/* Шапка */}
      <header className="titlebar-drag relative z-20 h-14 px-5 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5 titlebar-no-drag">
          {view === 'detail' ? (
            <button
              onClick={navigateToHub}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full liquid-pill hover:bg-[var(--glass-hover)] text-[13px] font-medium ios-spring cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Устройства
            </button>
          ) : (
            <div className="flex items-center pl-1 select-none">
              <span className="text-[19.5px] leading-none tracking-[-0.03em] text-[var(--text-primary)]">
                <span className="font-semibold">Device</span>
                <span className="font-normal opacity-60">Hub</span>
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 titlebar-no-drag">
          <button
            onClick={() => setAddModalOpen(true)}
            title="Добавить устройство"
            aria-label="Добавить устройство"
            className="w-8 h-8 rounded-full liquid-pill hover:bg-[var(--glass-hover)] flex items-center justify-center text-[var(--text-primary)] ios-spring cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>

          <button
            onClick={handlePollNow}
            title="Обновить"
            aria-label="Обновить"
            className="w-8 h-8 rounded-full liquid-pill hover:bg-[var(--glass-hover)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] ios-spring cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-[#007AFF]' : ''}`} />
          </button>

          <button
            onClick={() => setSettingsOpen(true)}
            title="Настройки"
            aria-label="Настройки"
            className="w-8 h-8 rounded-full liquid-pill hover:bg-[var(--glass-hover)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] ios-spring cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-[var(--glass-border-outer)] mx-1" />

          <button
            onClick={() => window.deviceHub?.minimizeWindow()}
            aria-label="Свернуть"
            title="Свернуть"
            className="w-8 h-8 rounded-full hover:bg-[var(--glass-subtle)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] ios-spring cursor-pointer"
          >
            <Minus className="w-4 h-4" />
          </button>

          <button
            onClick={() => window.deviceHub?.toggleMaximizeWindow?.()}
            aria-label={isMaximized ? 'Восстановить окно' : 'Развернуть на весь экран'}
            title={isMaximized ? 'Восстановить окно' : 'На весь экран'}
            className="w-8 h-8 rounded-full hover:bg-[var(--glass-subtle)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] ios-spring cursor-pointer"
          >
            {isMaximized ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>

          <button
            onClick={() => window.deviceHub?.hideToTray()}
            aria-label="Скрыть в трей"
            title="Скрыть в трей"
            className="w-8 h-8 rounded-full hover:bg-[#FF3B30]/15 flex items-center justify-center text-[var(--text-secondary)] hover:text-[#FF3B30] ios-spring cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 liquid-glass-strong px-4 py-2 rounded-full text-[13px] font-medium">
          {toast}
        </div>
      )}

      {/* === ЭКРАН 1: ГЛАВНАЯ ВИТРИНА ИЛИ ЧИСТЫЙ СТАРТ === */}
      {view === 'hub' || !activeDevice ? (
        !activeDevice ? (
          <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-10 pb-8 text-center gap-6">
            {devicesLoaded ? (
              <>
                <div className="liquid-glass-strong rounded-[32px] px-9 py-8 max-w-md w-full flex flex-col items-center gap-4 stagger-reveal">
                  <div className="w-14 h-14 rounded-2xl bg-[var(--glass-subtle)] flex items-center justify-center">
                    <Plus className="w-7 h-7 text-[#007AFF]" />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <h1 ref={hubHeadingRef} tabIndex={-1} className="text-[24px] font-bold tracking-tight outline-none">
                      Добавьте устройства
                    </h1>
                    <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
                      Подключите наушники, мышь или клавиатуру — программа сама определит бренд и подберёт фото.
                    </p>
                  </div>
                  <button
                    onClick={() => setAddModalOpen(true)}
                    className="mt-1 inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[var(--text-primary)] text-[var(--bg-base)] text-[13.5px] font-semibold ios-spring cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Добавить устройство
                  </button>
                </div>

                {discoveredDevices.length > 0 && (
                  <div className="w-full max-w-2xl flex flex-col items-center gap-2.5 stagger-reveal">
                    <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                      Найдено на этом ПК — нажмите, чтобы подключить
                    </span>
                    <div className="flex flex-wrap items-center justify-center gap-2.5">
                      {discoveredDevices.slice(0, 6).map((item) => {
                        const Icon = getKindIcon(item.kind);
                        return (
                          <button
                            key={item.id}
                            onClick={() => handleQuickConnectDiscovered(item)}
                            className="liquid-glass hover:scale-[1.02] rounded-2xl px-4 py-2.5 flex items-center gap-2.5 text-left ios-spring cursor-pointer"
                          >
                            <Icon className="w-4 h-4 text-[#007AFF] shrink-0" />
                            <div className="flex flex-col">
                              <span className="text-[13px] font-semibold leading-tight">{item.name}</span>
                              <span className="text-[11px] text-[var(--text-secondary)]">
                                {item.brand ? `${item.brand} · ` : ''}
                                {item.batterySupported ? 'Заряд поддерживается' : item.transport || 'USB'}
                              </span>
                            </div>
                            <Plus className="w-4 h-4 text-[var(--text-tertiary)] ml-1 shrink-0" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="text-[13px] text-[var(--text-secondary)]">Поиск устройств...</div>
            )}
          </main>
        ) : (
        <main className="relative z-10 flex-1 flex flex-col justify-between px-10 pb-7 pt-1 min-h-0">
          <div className="flex-1 grid grid-cols-1 md:grid-cols-12 items-center gap-4 min-h-0">
            <div key={`info_${activeDevice.id}`} className="md:col-span-5 flex flex-col items-start gap-4 pl-6 hero-swap">
              <h1
                ref={hubHeadingRef}
                tabIndex={-1}
                className="vt-title text-[48px] font-semibold tracking-tight leading-none outline-none"
                style={{ viewTransitionName: 'device-title' }}
              >
                {activeDevice.shortName || activeDevice.name}
              </h1>

              <div className="flex items-center gap-4 text-[14px] text-[var(--text-secondary)]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)] tabular-nums">
                  <BatteryMedium className="w-4.5 h-4.5 text-[#34C759]" />
                  {activeDevice.percent !== null ? `${activeDevice.percent}%` : '—'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  {activeDevice.connected ? (
                    <Radio className="w-3.5 h-3.5 text-[#34C759]" />
                  ) : (
                    <Moon className="w-3.5 h-3.5 text-[var(--text-tertiary)]" />
                  )}
                  {getShortStatus(activeDevice)}
                </span>
              </div>

              <button
                onClick={() => openDeviceDetail(activeDevice)}
                className="mt-1 inline-flex items-center gap-2 px-6 py-2.5 rounded-full liquid-glass-strong hover:scale-[1.03] text-[13.5px] font-semibold ios-spring cursor-pointer"
              >
                Настроить
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Парящий чистый белый рендер без фона и без двоения */}
            <div className="md:col-span-7 flex items-center justify-center h-full min-h-0">
              <button
                key={`hero_${activeDevice.id}`}
                onClick={() => openDeviceDetail(activeDevice)}
                className="group relative flex items-center justify-center w-[330px] h-[330px] md:w-[375px] md:h-[375px] bg-transparent border-0 cursor-pointer hero-swap"
                title={activeDevice.name}
              >
                <div className="mirror-floor-glow" aria-hidden="true" />
                <img
                  src={activeDevice.image}
                  alt={activeDevice.name}
                  style={{ viewTransitionName: 'device-hero' }}
                  className="floating-device-img hero-float w-full h-full transition-transform duration-300 group-hover:scale-[1.04]"
                  draggable={false}
                />
              </button>
            </div>
          </div>

          {/* Нижняя стеклянная панель устройств (чистый белый стиль, без цветных точек) */}
          <div className="flex items-center justify-center gap-4 pt-1 shrink-0 overflow-x-auto pb-1">
            {devices.map((dev) => {
              const isSelected = dev.id === activeDevice.id;
              return (
                <div
                  key={dev.id}
                  onClick={() => {
                    if (isSelected) openDeviceDetail(dev);
                    else setSelectedId(dev.id);
                  }}
                  onDoubleClick={() => openDeviceDetail(dev)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      if (isSelected) openDeviceDetail(dev);
                      else setSelectedId(dev.id);
                    }
                  }}
                  className={`group relative w-44 shrink-0 rounded-[26px] px-3.5 py-3.5 flex flex-col items-center gap-2 ios-spring cursor-pointer ${
                    isSelected
                      ? 'liquid-glass-strong ring-1 ring-[#007AFF]/40 -translate-y-1'
                      : 'liquid-glass opacity-86 hover:opacity-100 hover:-translate-y-0.5'
                  }`}
                >
                  {devices.length > 0 && (
                    <button
                      type="button"
                      title="Удалить устройство"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRemoveDevice(dev.id);
                      }}
                      className="absolute top-2.5 right-2.5 w-6 h-6 rounded-full bg-[var(--glass-subtle)] hover:bg-[#FF3B30]/18 hover:text-[#FF3B30] text-[var(--text-tertiary)] flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}

                  <div className="w-20 h-20 flex items-center justify-center">
                    <img
                      src={dev.image}
                      alt={dev.name}
                      className="floating-device-thumb w-full h-full transition-transform duration-200 group-hover:scale-105"
                      draggable={false}
                    />
                  </div>

                  <div className="text-[13px] font-semibold truncate w-full text-center">
                    {dev.shortName || dev.name}
                  </div>

                  <div className="flex items-center justify-center gap-2 text-[11.5px] text-[var(--text-secondary)] tabular-nums">
                    <span className="font-semibold text-[var(--text-primary)]">
                      {dev.percent !== null ? `${dev.percent}%` : '—'}
                    </span>
                    <span>·</span>
                    <span>{dev.connected ? '2.4GHz' : dev.sleeping ? 'Сон' : 'USB'}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </main>
        )
      ) : (
        /* === ЭКРАН 2: ПАНЕЛЬ НАСТРОЕК === */
        <div className="relative z-10 flex-1 flex min-h-0 px-4 pb-4 gap-4">
          <aside className="w-60 liquid-glass rounded-[28px] p-4 flex flex-col justify-between gap-4 shrink-0">
            <div className="flex flex-col items-center gap-2.5">
              <div className="w-40 h-40 flex items-center justify-center">
                <img
                  src={activeDevice.image}
                  alt={activeDevice.name}
                  style={{ viewTransitionName: 'device-hero' }}
                  className="floating-device-img w-full h-full"
                  draggable={false}
                />
              </div>

              <div className="text-center flex flex-col items-center gap-0.5">
                <h1
                  ref={detailHeadingRef}
                  tabIndex={-1}
                  className="vt-title text-[19px] font-bold tracking-tight outline-none"
                  style={{ viewTransitionName: 'device-title' }}
                >
                  {activeDevice.name}
                </h1>
                <span className="text-[12px] text-[var(--text-secondary)]">{getShortStatus(activeDevice)}</span>
              </div>

              <div className="w-full rounded-2xl bg-[var(--glass-subtle)] px-3.5 py-2.5 flex items-center justify-between mt-1">
                <div className="flex flex-col">
                  <span className="text-[11px] text-[var(--text-secondary)]">Заряд</span>
                  <span className="text-[18px] font-bold tabular-nums leading-tight">
                    {activeDevice.percent !== null ? `${activeDevice.percent}%` : '—'}
                  </span>
                </div>
                <BatteryRing
                  percent={activeDevice.percent}
                  connected={activeDevice.connected}
                  charging={activeDevice.charging}
                  sleeping={activeDevice.sleeping}
                  size={40}
                  strokeWidth={4}
                  showText={false}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1 max-h-40 soft-scroll">
              {devices.map((dev) => {
                const Icon = getKindIcon(dev.kind);
                const current = dev.id === activeDevice.id;
                return (
                  <button
                    key={dev.id}
                    onClick={() => setSelectedId(dev.id)}
                    className={`w-full px-3 py-2 rounded-2xl flex items-center justify-between gap-2 text-[13px] font-medium ios-spring cursor-pointer ${
                      current ? 'liquid-glass-strong text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:bg-[var(--glass-subtle)]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2 truncate">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{dev.shortName || dev.name}</span>
                    </span>
                    <span className="text-[12px] font-semibold tabular-nums shrink-0">
                      {dev.percent !== null ? `${dev.percent}%` : '—'}
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>

          <section className="flex-1 pr-1 soft-scroll min-w-0 flex flex-col gap-4">
            <div className="inline-flex p-1 rounded-2xl liquid-pill self-start gap-0.5 shrink-0">
              {[
                { id: 'controls', label: 'Управление' },
                { id: 'battery', label: 'Батарея и график (7д)' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setDetailSubView(t.id)}
                  className={`px-4 py-1.5 rounded-xl text-[13px] font-medium ios-spring cursor-pointer ${
                    detailSubView === t.id
                      ? 'liquid-glass-strong text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {detailSubView === 'battery' ? (
              <BatteryDashboard
                device={activeDevice}
                allDevices={devices}
                globalThreshold={config.lowBatteryThreshold ?? 20}
                onUpdateDevice={(id, patch) => window.deviceHub?.updateDevice?.(id, patch)}
                onClearHistory={(hk) => window.deviceHub?.clearDeviceHistory?.(hk)}
                onTestGamepadVibration={() => window.deviceHub?.testGamepadVibration?.()}
              />
            ) : (
              <>
            {activeDevice.kind === 'headset' && (
              <HeadsetPanel
                audio={audio}
                config={config}
                onSetAudio={handleSetAudio}
                onSetAppAudio={handleSetAppAudio}
                onUpdateConfig={handleUpdateConfig}
                onSwitchPlayback={() => window.deviceHub?.switchPlayback?.()}
              />
            )}
            {activeDevice.kind === 'mouse' && (
              <MousePanel
                device={activeDevice}
                mouseSystem={mouseSystem}
                config={config}
                onSetMouseSystem={handleSetMouseSystem}
                onUpdateConfig={handleUpdateConfig}
              />
            )}
            {activeDevice.kind === 'keyboard' && (
              <KeyboardPanel
                device={activeDevice}
                inputState={inputState}
                config={config}
                keyboardSystem={keyboardSystem}
                onUpdateConfig={handleUpdateConfig}
                onSetKeyboardSystem={handleSetKeyboardSystem}
                onResetCounterStrafe={() => window.deviceHub?.resetCounterStrafe?.()}
                onSetKeyboardTester={(active) => window.deviceHub?.setKeyboardTester?.(active)}
                onOpenWebHid={(url) => window.deviceHub?.openWebHidConfig?.(url)}
                onOpenExternal={(url) => window.deviceHub?.openExternalUrl?.(url)}
              />
            )}
            {activeDevice.kind === 'gamepad' && (
              <div className="liquid-glass rounded-[28px] p-6 flex flex-col gap-4 stagger-reveal">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-2xl bg-[var(--glass-subtle)] flex items-center justify-center">
                      <Gamepad2 className="w-5 h-5 text-[#007AFF]" />
                    </div>
                    <div>
                      <div className="text-[16px] font-bold">{activeDevice.name}</div>
                      <div className="text-[12.5px] text-[var(--text-secondary)]">
                        {activeDevice.extra?.protocol || 'USB / Bluetooth контроллер'} · {activeDevice.vid}:{activeDevice.pid}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handlePollNow}
                    className="px-4 py-2 rounded-full liquid-pill hover:bg-[var(--glass-hover)] text-[12.5px] font-semibold ios-spring cursor-pointer"
                  >
                    Обновить заряд
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-2xl bg-[var(--glass-subtle)] px-4 py-3">
                    <div className="text-[11.5px] text-[var(--text-secondary)]">Заряд батареи</div>
                    <div className="text-[22px] font-bold tabular-nums mt-0.5">
                      {activeDevice.percent !== null ? `${activeDevice.percent}%` : '—'}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[var(--glass-subtle)] px-4 py-3">
                    <div className="text-[11.5px] text-[var(--text-secondary)]">Статус</div>
                    <div className="text-[15px] font-semibold mt-1">
                      {activeDevice.charging ? 'Заряжается' : activeDevice.connected ? 'Подключён' : 'Отключён'}
                    </div>
                  </div>
                </div>
              </div>
            )}
              </>
            )}
          </section>
        </div>
      )}

      <AddDeviceModal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        existingDevices={devices}
        scannedDevices={scannedDevices}
        scanning={scanning}
        onScan={handleScanDevices}
        onAddDevice={handleAddDevice}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        themeMode={themeMode}
        systemPrefersDark={systemPrefersDark}
        onThemeChange={handleThemeChange}
        config={config}
        appSettings={appSettings}
        onUpdateConfig={handleUpdateConfig}
        onSetAppSettings={handleSetAppSettings}
      />
    </div>
  );
}
