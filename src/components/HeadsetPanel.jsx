import React, { useState, useRef, useEffect } from 'react';
import {
  Volume2,
  VolumeX,
  Mic,
  MicOff,
  Headphones,
  Play,
  Square,
  Sliders,
  RotateCcw,
  AppWindow,
  ArrowLeftRight,
} from 'lucide-react';
import { LiquidSlider } from './LiquidSlider.jsx';
import { AppleSwitch } from './AppleSwitch.jsx';
import { GlassSelect } from './GlassSelect.jsx';
import { GlassTooltip } from './GlassTooltip.jsx';
import {
  SURROUND_CHANNELS,
  EQ_BANDS,
  playDirectionalTone,
  playEqPreview,
} from '../utils/audioTest.js';
import { MIC_PRESETS, micStudio } from '../utils/micStudio.js';

// Универсальные геймерские пресеты EQ
const GAME_EQ_PRESETS = {
  flat: { label: 'Стандарт', values: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  fps: { label: 'FPS · Шаги', values: [-4, -3, -1, 0, 2, 3, 5, 6, 4, 2] },
  tactical: { label: 'Тактический', values: [-3, -2, 0, 1, 2, 4, 5, 4, 3, 1] },
  arena: { label: 'Шутер · Арена', values: [-2, -1, 1, 2, 1, 3, 4, 5, 3, 1] },
  bass: { label: 'Бас', values: [6, 5, 4, 2, 0, 0, 1, 2, 2, 1] },
  music: { label: 'Музыка', values: [3, 2, 1, 0, 0, 1, 2, 3, 3, 2] },
};

const SOUND_MODES = [
  { id: 'fps1', title: 'Игровой · FPS', meta: 'Акцент на шаги и дистанцию' },
  { id: 'fps2', title: 'Сбалансированный', meta: 'Универсальный профиль' },
  { id: 'music', title: 'Музыка', meta: 'Объёмный бас и чистые верха' },
  { id: 'voice', title: 'Голос', meta: 'Чёткая разборчивость речи' },
];

const ROOM_SIZES = [
  { id: 'small', label: 'Маленькая' },
  { id: 'medium', label: 'Средняя' },
  { id: 'large', label: 'Большая' },
];

function formatFreq(hz) {
  return hz >= 1000 ? `${hz / 1000}k` : `${hz}`;
}

// Убираем технические ID вроде (291d:385d) и префиксы Windows для чистого вида в выпадающем списке
function cleanAudioLabel(raw) {
  if (!raw) return 'Устройство по умолчанию';
  return raw
    .replace(/\s*\([0-9a-fA-F]{4}:[0-9a-fA-F]{4}\)\s*/g, '')
    .replace(/^Default\s*-\s*/i, '')
    .replace(/^Communications\s*-\s*/i, 'Связь · ')
    .trim();
}

export function HeadsetPanel({ audio, config, onSetAudio, onSetAppAudio, onUpdateConfig, onSwitchPlayback }) {
  const [tab, setTab] = useState('standard');
  const [activeChannel, setActiveChannel] = useState(null);
  const [isTestingAll, setIsTestingAll] = useState(false);
  const [roomSize, setRoomSize] = useState(() => localStorage.getItem('mchose_room') || 'medium');
  const [soundMode, setSoundMode] = useState(() => localStorage.getItem('mchose_mode') || 'fps1');
  const [eqPreset, setEqPreset] = useState(() => {
    const saved = localStorage.getItem('mchose_eq_preset');
    return saved && GAME_EQ_PRESETS[saved] ? saved : 'fps';
  });
  const [eqBands, setEqBands] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('mchose_eq_bands') || 'null');
      if (Array.isArray(saved) && saved.length === 10) return saved;
    } catch {}
    return [...GAME_EQ_PRESETS.fps.values];
  });

  const [localSpk, setLocalSpk] = useState(audio.speakerVolume);
  const [localMic, setLocalMic] = useState(audio.micVolume);
  const [localBal, setLocalBal] = useState(audio.balance ?? 0);
  const [localGameChat, setLocalGameChat] = useState(config.gameChatBalance ?? 0);
  const [localSessions, setLocalSessions] = useState({});
  const draggingRef = useRef(false);
  const throttleRef = useRef({});

  const [monitoring, setMonitoring] = useState(micStudio.monitoring);
  const [micCfg, setMicCfg] = useState({ ...micStudio.config });
  const [micDevices, setMicDevices] = useState({ inputs: [], outputs: [] });
  const [micMeter, setMicMeter] = useState(0);
  const [micError, setMicError] = useState('');

  const testTimerRef = useRef(null);

  useEffect(() => {
    if (!draggingRef.current) {
      setLocalSpk(audio.speakerVolume);
      setLocalMic(audio.micVolume);
      setLocalBal(audio.balance ?? 0);
    }
  }, [audio.speakerVolume, audio.micVolume, audio.balance]);

  useEffect(() => () => { if (testTimerRef.current) clearTimeout(testTimerRef.current); }, []);

  useEffect(() => {
    if (tab !== 'mic') return;
    micStudio.listDevices().then((res) => {
      setMicDevices(res);
      if (!micCfg.inputDeviceId) {
        const mchoseIn = res.inputs.find((d) => d.label.toLowerCase().includes('mchose'));
        if (mchoseIn) setMicCfg((p) => ({ ...p, inputDeviceId: mchoseIn.deviceId }));
      }
    });
  }, [tab, micCfg.inputDeviceId]);

  useEffect(() => {
    if (!monitoring) {
      setMicMeter(0);
      return;
    }
    const id = setInterval(() => setMicMeter(micStudio.getInputLevel()), 80);
    return () => clearInterval(id);
  }, [monitoring]);

  const sendThrottled = (key, fn) => {
    const now = performance.now();
    const entry = throttleRef.current[key] || { last: 0, timer: null };
    if (entry.timer) clearTimeout(entry.timer);
    if (now - entry.last >= 65) {
      entry.last = now;
      fn();
    } else {
      entry.timer = setTimeout(() => {
        entry.last = performance.now();
        fn();
      }, 65);
    }
    throttleRef.current[key] = entry;
  };

  const markDragging = () => {
    draggingRef.current = true;
    clearTimeout(throttleRef.current.dragReset);
    throttleRef.current.dragReset = setTimeout(() => { draggingRef.current = false; }, 220);
  };

  const handleSpeakerChange = (v) => {
    markDragging();
    setLocalSpk(v);
    sendThrottled('spk', () => onSetAudio({ speakerVolume: v }));
  };

  const handleMicChange = (v) => {
    markDragging();
    setLocalMic(v);
    sendThrottled('mic', () => onSetAudio({ micVolume: v }));
  };

  const handleBalanceChange = (v) => {
    markDragging();
    setLocalBal(v);
    sendThrottled('bal', () => onSetAudio({ balance: v }));
  };

  const handleGameChatChange = (v) => {
    markDragging();
    setLocalGameChat(v);
    sendThrottled('gc', () => onSetAudio({ gameChatBalance: v }));
  };

  const handleSessionVolume = (processName, v) => {
    setLocalSessions((prev) => ({ ...prev, [processName]: v }));
    sendThrottled(`app_${processName}`, () => onSetAppAudio({ process: processName, volume: v }));
  };

  const toggleMonitoring = async (enable) => {
    setMicError('');
    if (!enable) {
      await micStudio.stopMonitoring();
      setMonitoring(false);
      window.deviceHub?.setMicMonitoringActive?.(false);
      return;
    }
    try {
      await micStudio.startMonitoring(micCfg);
      setMonitoring(true);
      window.deviceHub?.setMicMonitoringActive?.(true);
      const res = await micStudio.listDevices();
      setMicDevices(res);
    } catch {
      setMicError('Нет доступа к микрофону');
      setMonitoring(false);
      window.deviceHub?.setMicMonitoringActive?.(false);
    }
  };

  const updateMicParam = (patch, restartStream = false) => {
    const next = { ...micCfg, ...patch };
    setMicCfg(next);
    if (monitoring) {
      if (restartStream) {
        micStudio.startMonitoring(next).catch(() => setMicError('Ошибка перезапуска микрофона'));
      } else {
        micStudio.applyParams(next);
      }
    } else {
      micStudio.config = next;
    }
  };

  const applyMicPreset = (p) => {
    updateMicParam({
      presetId: p.id,
      lowDb: p.low,
      midDb: p.mid,
      highDb: p.high,
      highPass: p.hpf,
      compressor: p.comp,
    });
  };

  const stopSurroundTest = () => {
    if (testTimerRef.current) clearTimeout(testTimerRef.current);
    setIsTestingAll(false);
    setActiveChannel(null);
  };

  const runFullSurroundTest = () => {
    if (isTestingAll) { stopSurroundTest(); return; }
    setIsTestingAll(true);
    let idx = 0;
    const step = () => {
      if (idx >= SURROUND_CHANNELS.length) {
        setIsTestingAll(false);
        setActiveChannel(null);
        return;
      }
      const ch = SURROUND_CHANNELS[idx];
      setActiveChannel(ch.id);
      playDirectionalTone(ch.angle, roomSize);
      idx += 1;
      testTimerRef.current = setTimeout(step, 520);
    };
    step();
  };

  const handleChannelClick = (ch) => {
    stopSurroundTest();
    setActiveChannel(ch.id);
    playDirectionalTone(ch.angle, roomSize);
    testTimerRef.current = setTimeout(() => setActiveChannel(null), 460);
  };

  const applyEqPreset = (key) => {
    const preset = GAME_EQ_PRESETS[key];
    if (!preset) return;
    setEqPreset(key);
    setEqBands([...preset.values]);
    try {
      localStorage.setItem('mchose_eq_preset', key);
      localStorage.setItem('mchose_eq_bands', JSON.stringify(preset.values));
    } catch {}
  };

  const updateEqBand = (index, val) => {
    const next = [...eqBands];
    next[index] = val;
    setEqPreset('custom');
    setEqBands(next);
    try {
      localStorage.setItem('mchose_eq_preset', 'custom');
      localStorage.setItem('mchose_eq_bands', JSON.stringify(next));
    } catch {}
  };

  const sessions = audio.sessions || [];

  const inputOptions = [
    { value: '', label: 'По умолчанию' },
    ...micDevices.inputs.map((d) => ({ value: d.deviceId, label: cleanAudioLabel(d.label) })),
  ];
  const outputOptions = [
    { value: '', label: 'По умолчанию' },
    ...micDevices.outputs.map((d) => ({ value: d.deviceId, label: cleanAudioLabel(d.label) })),
  ];

  return (
    <div className="flex flex-col gap-5">
      <div
        role="tablist"
        aria-label="Параметры наушников"
        className="inline-flex p-1 rounded-2xl liquid-pill self-start gap-0.5 flex-wrap"
      >
        {[
          { id: 'standard', label: 'Стандарт' },
          { id: 'mic', label: 'Голос и микрофон' },
          { id: 'eq', label: 'Эквалайзер' },
          { id: 'mode', label: 'Режим звука' },
          { id: 'surround', label: '7.1 · Звук' },
        ].map((item) => (
          <button
            key={item.id}
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`px-3.5 py-1.5 rounded-xl text-[13px] font-medium ios-spring cursor-pointer ${
              tab === item.id
                ? 'liquid-glass-strong text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* === 1. СТАНДАРТ === */}
      {tab === 'standard' && (
        <div className="flex flex-col gap-4">
          {Array.isArray(audio.playbackDevices) && audio.playbackDevices.length > 0 && (
            <div className="liquid-glass rounded-3xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 stagger-reveal">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-2xl bg-[var(--glass-subtle)] flex items-center justify-center text-[#007AFF] shrink-0">
                  <ArrowLeftRight className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[13.5px] font-semibold">Вывод звука</span>
                    <span className="px-1.5 py-0.5 rounded-md bg-[var(--glass-pill)] text-[10px] font-semibold text-[var(--text-secondary)]">
                      Ctrl+Shift+F10
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)] truncate">
                    Мгновенное переключение между наушниками и динамиками
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="min-w-[200px]">
                  <GlassSelect
                    value={audio.defaultPlaybackId || audio.playbackDevices[0]?.id || ''}
                    onChange={(val) => onSetAudio({ defaultPlaybackId: val, sync: true })}
                    options={audio.playbackDevices.map((d) => ({ value: d.id, label: d.name }))}
                  />
                </div>
                {audio.playbackDevices.length > 1 && (
                  <button
                    type="button"
                    onClick={() => (onSwitchPlayback ? onSwitchPlayback() : onSetAudio({ defaultPlaybackId: audio.playbackDevices.find((d) => d.id !== audio.defaultPlaybackId)?.id, sync: true }))}
                    className="h-9 px-3 rounded-2xl bg-[var(--glass-pill)] hover:bg-[var(--glass-subtle)] text-[12px] font-semibold text-[var(--text-primary)] ios-spring cursor-pointer"
                  >
                    Следующий
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="liquid-glass rounded-3xl p-5 flex flex-col gap-4 stagger-reveal">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[14.5px] font-semibold">Громкость мультимедиа</div>
                  <div className="text-[11.5px] text-[var(--text-secondary)] truncate">{audio.speakerName}</div>
                </div>
                <button
                  onClick={() => onSetAudio({ speakerMuted: !audio.speakerMuted, sync: true })}
                  aria-label="Звук"
                  className={`w-9 h-9 rounded-2xl flex items-center justify-center ios-spring cursor-pointer ${
                    audio.speakerMuted ? 'bg-[#FF3B30]/16 text-[#FF3B30]' : 'bg-[var(--glass-subtle)] text-[var(--text-primary)]'
                  }`}
                >
                  {audio.speakerMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              </div>

              <div className="flex items-center gap-3">
                <LiquidSlider value={localSpk} min={0} max={100} label="Громкость" valueText={`${localSpk}%`} onChange={handleSpeakerChange} />
                <span className="w-10 text-right text-[14px] font-semibold tabular-nums">{localSpk}</span>
              </div>

              <div className="pt-2 border-t border-[var(--glass-border-outer)] flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-[var(--text-secondary)] font-medium">Баланс Л / П</span>
                  <button onClick={() => handleBalanceChange(0)} className="text-[11.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] tabular-nums cursor-pointer">
                    {localBal === 0 ? 'Центр' : localBal < 0 ? `Л ${Math.abs(localBal)}` : `П ${localBal}`}
                  </button>
                </div>
                <LiquidSlider value={localBal} min={-100} max={100} step={5} accent="blue" label="Баланс" valueText={String(localBal)} onChange={handleBalanceChange} />
              </div>
            </div>

            <div className="liquid-glass rounded-3xl p-5 flex flex-col justify-between gap-4 stagger-reveal" style={{ animationDelay: '40ms' }}>
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[14.5px] font-semibold">Микрофон</div>
                  <div className="text-[11.5px] text-[var(--text-secondary)] truncate">{audio.micName}</div>
                </div>
                <button
                  onClick={() => onSetAudio({ micMuted: !audio.micMuted, sync: true })}
                  aria-label="Микрофон"
                  className={`w-9 h-9 rounded-2xl flex items-center justify-center ios-spring cursor-pointer ${
                    audio.micMuted ? 'bg-[#FF3B30]/16 text-[#FF3B30]' : 'bg-[#34C759]/16 text-[#34C759]'
                  }`}
                >
                  {audio.micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
              </div>

              <div className="flex items-center gap-3">
                <LiquidSlider value={localMic} min={0} max={100} accent="green" label="Микрофон" valueText={`${localMic}%`} onChange={handleMicChange} />
                <span className="w-10 text-right text-[14px] font-semibold tabular-nums">{localMic}</span>
              </div>

              <div className="pt-2 border-t border-[var(--glass-border-outer)] flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="inline-flex items-center gap-1 text-[var(--text-secondary)] font-medium">
                    Микс · Игра / Чат
                    <GlassTooltip
                      title="Баланс Игра / Чат"
                      text="Смещает баланс громкости между запущенной игрой и голосовым чатом одним ползунком."
                    />
                  </span>
                  <button onClick={() => handleGameChatChange(0)} className="text-[11.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] tabular-nums cursor-pointer">
                    {localGameChat === 0 ? '50 / 50' : localGameChat < 0 ? `Игра +${Math.abs(localGameChat)}%` : `Чат +${localGameChat}%`}
                  </button>
                </div>
                <LiquidSlider value={localGameChat} min={-100} max={100} step={5} accent="blue" label="Баланс Игра и Чат" valueText={String(localGameChat)} onChange={handleGameChatChange} />
              </div>
            </div>
          </div>

          {sessions.length > 0 && (() => {
            const hasMutedApps = sessions.some((s) => s.muted);
            return (
              <div className="liquid-glass rounded-3xl p-5 flex flex-col gap-3 stagger-reveal" style={{ animationDelay: '70ms' }}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AppWindow className="w-4 h-4 text-[var(--text-secondary)]" />
                    <span className="text-[14px] font-semibold">Громкость программ</span>
                    <span className="text-[11.5px] text-[var(--text-tertiary)] tabular-nums">({sessions.length})</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSetAudio({ muteOtherApps: !hasMutedApps, sync: true })}
                    className={`h-7 px-3 rounded-full text-[11.5px] font-semibold ios-spring cursor-pointer ${
                      hasMutedApps
                        ? 'bg-[#34C759]/16 text-[#34C759]'
                        : 'bg-[var(--glass-pill)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {hasMutedApps ? 'Вернуть звук всем' : 'Приглушить фон'}
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {sessions.map((s) => {
                    const vol = localSessions[s.process] ?? s.volume;
                    return (
                      <div key={s.process} className="px-3.5 py-2.5 rounded-2xl bg-[var(--glass-subtle)] flex items-center gap-3">
                        <button
                          onClick={() => onSetAppAudio({ process: s.process, muted: !s.muted, sync: true })}
                          className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 ios-spring cursor-pointer ${
                            s.muted ? 'bg-[#FF3B30]/16 text-[#FF3B30]' : 'bg-[var(--glass-pill)] text-[var(--text-primary)]'
                          }`}
                        >
                          {s.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                        </button>
                        <div className="flex-1 min-w-0">
                          <div className="flex justify-between text-[12.5px] mb-0.5">
                            <span className="font-medium truncate">{s.label}</span>
                            <span className="tabular-nums text-[var(--text-secondary)]">{vol}%</span>
                          </div>
                          <LiquidSlider value={vol} min={0} max={100} accent="blue" label={s.label} valueText={`${vol}%`} onChange={(v) => handleSessionVolume(s.process, v)} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* === 2. ГОЛОС И МИКРОФОН === */}
      {tab === 'mic' && (
        <div className="flex flex-col gap-4 stagger-reveal">
          <div className="liquid-glass rounded-3xl p-5 flex flex-col gap-4">
            <div className="rounded-2xl bg-[var(--glass-subtle)] p-1">
              <AppleSwitch
                checked={monitoring}
                onChange={toggleMonitoring}
                label="Мониторинг голоса"
                badge={
                  <GlassTooltip
                    title="Мониторинг голоса"
                    text="Передаёт сигнал с микрофона напрямую в наушники в реальном времени, чтобы слышать себя при настройке."
                  />
                }
              />
            </div>

            {micError && (
              <div className="px-3.5 py-2 rounded-2xl bg-[#FF3B30]/14 text-[#FF3B30] text-[12.5px] font-medium">
                {micError}
              </div>
            )}

            <div className="px-1 flex flex-col gap-1.5">
              <div className="flex justify-between text-[12px]">
                <span className="text-[var(--text-secondary)] font-medium">Уровень сигнала</span>
                <span className="tabular-nums text-[var(--text-secondary)]">{micMeter}%</span>
              </div>
              <div className="h-2 rounded-full bg-[var(--glass-subtle)] overflow-hidden">
                <div className="h-full rounded-full bg-[#34C759] transition-all duration-75" style={{ width: `${micMeter}%` }} />
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-[12.5px] font-semibold text-[var(--text-secondary)] px-1">Профиль микрофона</span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {MIC_PRESETS.map((p) => {
                  const active = micCfg.presetId === p.id;
                  return (
                    <button
                      key={p.id}
                      onClick={() => applyMicPreset(p)}
                      className={`py-2.5 px-3 rounded-2xl text-[12.5px] font-medium ios-spring cursor-pointer text-center ${
                        active
                          ? 'bg-[var(--text-primary)] text-[var(--bg-base)]'
                          : 'bg-[var(--glass-subtle)] text-[var(--text-primary)] hover:bg-[var(--glass-hover)]'
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              <div className="px-3.5 py-2.5 rounded-2xl bg-[var(--glass-subtle)] flex flex-col gap-1">
                <div className="flex justify-between text-[12.5px] items-center">
                  <span className="inline-flex items-center gap-1 font-medium">
                    Noise Gate
                    <GlassTooltip
                      title="Noise Gate"
                      text="Отсекает тихие фоновые шумы (кулеры, клики клавиатуры), открывая микрофон только когда ты говоришь."
                    />
                  </span>
                  <span className="font-semibold tabular-nums">
                    {micCfg.noiseGateDb <= -68 ? 'Выкл' : `${micCfg.noiseGateDb} дБ`}
                  </span>
                </div>
                <LiquidSlider value={micCfg.noiseGateDb} min={-70} max={-20} step={2} accent="blue" label="Noise Gate" valueText={`${micCfg.noiseGateDb} дБ`} onChange={(v) => updateMicParam({ noiseGateDb: v })} />
              </div>

              <div className="px-3.5 py-2.5 rounded-2xl bg-[var(--glass-subtle)] flex flex-col gap-1">
                <div className="flex justify-between text-[12.5px] items-center">
                  <span className="inline-flex items-center gap-1 font-medium">
                    Усиление (Gain)
                    <GlassTooltip
                      title="Усиление"
                      text="Увеличивает или снижает общую чувствительность микрофона на выходе обработки."
                    />
                  </span>
                  <span className="font-semibold tabular-nums">{micCfg.gainBoost}%</span>
                </div>
                <LiquidSlider value={micCfg.gainBoost} min={50} max={200} step={5} accent="green" label="Усиление микрофона" valueText={`${micCfg.gainBoost}%`} onChange={(v) => updateMicParam({ gainBoost: v })} />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              {[
                { key: 'lowDb', label: 'Низкие' },
                { key: 'midDb', label: 'Средние' },
                { key: 'highDb', label: 'Чёткость' },
              ].map((band) => (
                <div key={band.key} className="px-3 py-2 rounded-2xl bg-[var(--glass-subtle)] flex flex-col gap-1">
                  <div className="flex justify-between text-[12px]">
                    <span className="text-[var(--text-secondary)]">{band.label}</span>
                    <span className="font-semibold tabular-nums">
                      {micCfg[band.key] > 0 ? `+${micCfg[band.key]}` : micCfg[band.key]} дБ
                    </span>
                  </div>
                  <LiquidSlider value={micCfg[band.key]} min={-10} max={10} accent="blue" label={band.label} valueText={`${micCfg[band.key]} дБ`} onChange={(v) => updateMicParam({ [band.key]: v, presetId: 'custom' })} />
                </div>
              ))}
            </div>
          </div>

          <div className="liquid-glass rounded-3xl p-4 flex flex-col gap-2">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-1">
              <AppleSwitch
                checked={micCfg.noiseSuppression}
                onChange={(v) => updateMicParam({ noiseSuppression: v }, true)}
                label="Шумоподавление"
                badge={
                  <GlassTooltip
                    title="Шумоподавление"
                    text="Подавляет постоянный шум комнаты, вентиляторов и случайные фоновые звуки."
                  />
                }
              />
              <AppleSwitch
                checked={micCfg.compressor}
                onChange={(v) => updateMicParam({ compressor: v, presetId: 'custom' })}
                label="Компрессор речи"
                badge={
                  <GlassTooltip
                    title="Компрессор речи"
                    text="Выравнивает громкость голоса: подтягивает тихие фразы и сглаживает резкие крики."
                  />
                }
              />
              <AppleSwitch
                checked={micCfg.highPass}
                onChange={(v) => updateMicParam({ highPass: v, presetId: 'custom' })}
                label="High-Pass 85 Гц"
                badge={
                  <GlassTooltip
                    title="High-Pass фильтр"
                    text="Срезает низкочастотный гул стола, вибрации и задувание микрофона при дыхании."
                  />
                }
              />
              <AppleSwitch
                checked={micCfg.echoCancellation}
                onChange={(v) => updateMicParam({ echoCancellation: v }, true)}
                label="Эхоподавление"
              />
            </div>

            {/* Стеклянные выпадающие списки вместо системных Windows select */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 px-3 pt-2 pb-1">
              <GlassSelect
                label="Вход (микрофон)"
                value={micCfg.inputDeviceId}
                options={inputOptions}
                onChange={(val) => updateMicParam({ inputDeviceId: val }, true)}
              />
              <GlassSelect
                label="Вывод мониторинга"
                value={micCfg.outputDeviceId}
                options={outputOptions}
                onChange={(val) => updateMicParam({ outputDeviceId: val })}
              />
            </div>
          </div>
        </div>
      )}

      {/* === 3. ЭКВАЛАЙЗЕР === */}
      {tab === 'eq' && (
        <div className="liquid-glass rounded-3xl p-5 flex flex-col gap-5 stagger-reveal">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              {Object.entries(GAME_EQ_PRESETS).map(([key, item]) => (
                <button
                  key={key}
                  onClick={() => applyEqPreset(key)}
                  className={`px-3 py-1.5 rounded-xl text-[12.5px] font-medium ios-spring cursor-pointer ${
                    eqPreset === key
                      ? 'bg-[var(--text-primary)] text-[var(--bg-base)]'
                      : 'bg-[var(--glass-subtle)] text-[var(--text-secondary)] hover:bg-[var(--glass-hover)]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => playEqPreview(eqBands)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#007AFF] text-white text-[12.5px] font-medium ios-spring cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Тест
              </button>
              <button
                onClick={() => applyEqPreset('flat')}
                title="Сбросить"
                className="w-8 h-8 rounded-xl bg-[var(--glass-subtle)] hover:bg-[var(--glass-hover)] flex items-center justify-center ios-spring cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-10 gap-2 pt-2 pb-1">
            {EQ_BANDS.map((freq, idx) => (
              <div key={freq} className="flex flex-col items-center gap-2">
                <span className="text-[11px] font-semibold tabular-nums text-[var(--text-secondary)]">
                  {eqBands[idx] > 0 ? `+${eqBands[idx]}` : eqBands[idx]}
                </span>
                <input
                  type="range"
                  min={-12}
                  max={12}
                  step={1}
                  value={eqBands[idx]}
                  onChange={(e) => updateEqBand(idx, Number(e.target.value))}
                  aria-label={`${formatFreq(freq)} Гц`}
                  className="eq-vertical-slider"
                />
                <span className="text-[11px] text-[var(--text-tertiary)] font-mono">{formatFreq(freq)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* === 4. РЕЖИМ ЗВУКА === */}
      {tab === 'mode' && (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3.5 stagger-reveal">
            {SOUND_MODES.map((m) => {
              const active = soundMode === m.id;
              return (
                <button
                  key={m.id}
                  onClick={() => {
                    setSoundMode(m.id);
                    try { localStorage.setItem('mchose_mode', m.id); } catch {}
                  }}
                  className={`text-left rounded-3xl p-5 flex flex-col gap-1.5 ios-spring cursor-pointer ${
                    active ? 'liquid-glass-strong ring-2 ring-[#007AFF]/45' : 'liquid-glass'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[14.5px] font-semibold">{m.title}</span>
                    <span className={`w-2.5 h-2.5 rounded-full ${active ? 'bg-[#34C759]' : 'bg-[var(--glass-hover)]'}`} />
                  </div>
                  <span className="text-[12.5px] text-[var(--text-secondary)]">{m.meta}</span>
                </button>
              );
            })}
          </div>

          <div className="liquid-glass rounded-3xl p-4 flex flex-col gap-2 stagger-reveal">
            <AppleSwitch
              checked={config.autoCs2VolumeEnabled}
              onChange={(val) => onUpdateConfig({ autoCs2VolumeEnabled: val })}
              label="Авто-громкость в играх"
              badge={
                <GlassTooltip
                  title="Авто-громкость в играх"
                  text="Автоматически выставляет заданную громкость при запуске игры и возвращает прежний уровень после выхода."
                />
              }
            />
            {config.autoCs2VolumeEnabled && (
              <div className="px-3.5 pb-2 flex items-center gap-3">
                <Sliders className="w-4 h-4 text-[var(--text-secondary)]" />
                <LiquidSlider
                  value={config.autoCs2Volume ?? 80}
                  min={10}
                  max={100}
                  accent="blue"
                  label="Громкость в игре"
                  valueText={`${config.autoCs2Volume ?? 80}%`}
                  onChange={(v) => onUpdateConfig({ autoCs2Volume: v })}
                />
                <span className="w-10 text-right text-[13.5px] font-semibold tabular-nums">
                  {config.autoCs2Volume ?? 80}%
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* === 5. 7.1 ПРОСТРАНСТВЕННЫЙ ЗВУК === */}
      {tab === 'surround' && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 stagger-reveal">
          <div className="md:col-span-8 liquid-glass rounded-3xl p-6 flex flex-col items-center gap-4">
            <div className="text-[14.5px] font-semibold">Проверка динамиков</div>

            <div className="relative w-64 h-64">
              <div className="absolute inset-4 rounded-full border border-dashed border-[var(--glass-border-outer)] pointer-events-none" />
              <div className="absolute inset-14 rounded-full border border-[var(--glass-border-outer)] pointer-events-none" />

              <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-15 h-15 rounded-full liquid-glass-strong flex items-center justify-center z-10">
                <Headphones className="w-6 h-6" />
              </div>

              {SURROUND_CHANNELS.map((ch) => {
                const isActive = activeChannel === ch.id;
                return (
                  <button
                    key={ch.id}
                    onClick={() => handleChannelClick(ch)}
                    title={ch.label}
                    style={{ left: `${ch.x}%`, top: `${ch.y}%` }}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 w-10 h-10 rounded-full flex items-center justify-center text-[11px] font-semibold ios-spring cursor-pointer z-20 ${
                      isActive
                        ? 'bg-[var(--text-primary)] text-[var(--bg-base)] scale-115 shadow-lg'
                        : 'liquid-glass-strong text-[var(--text-primary)] hover:scale-108'
                    }`}
                  >
                    {ch.short}
                  </button>
                );
              })}
            </div>

            <button
              onClick={runFullSurroundTest}
              className={`inline-flex items-center gap-2 px-6 py-2.5 rounded-full text-[13.5px] font-semibold ios-spring cursor-pointer ${
                isTestingAll ? 'bg-[#FF3B30] text-white' : 'bg-[var(--text-primary)] text-[var(--bg-base)]'
              }`}
            >
              {isTestingAll ? <Square className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
              {isTestingAll ? 'Остановить' : 'Запуск теста'}
            </button>
          </div>

          <div className="md:col-span-4 liquid-glass rounded-3xl p-5 flex flex-col gap-3">
            <div className="text-[14px] font-semibold">Размер комнаты</div>
            <div className="flex flex-col gap-2 flex-1 justify-center">
              {ROOM_SIZES.map((r) => {
                const active = roomSize === r.id;
                return (
                  <button
                    key={r.id}
                    onClick={() => {
                      setRoomSize(r.id);
                      try { localStorage.setItem('mchose_room', r.id); } catch {}
                    }}
                    className={`py-3 px-4 rounded-2xl text-[13.5px] font-medium ios-spring cursor-pointer text-left flex items-center justify-between ${
                      active
                        ? 'bg-[var(--text-primary)] text-[var(--bg-base)]'
                        : 'bg-[var(--glass-subtle)] text-[var(--text-primary)] hover:bg-[var(--glass-hover)]'
                    }`}
                  >
                    <span>{r.label}</span>
                    {active && <span className="w-2 h-2 rounded-full bg-[#34C759]" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
