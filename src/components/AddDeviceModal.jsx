import React, { useState, useEffect, useRef } from 'react';
import { X, Search, Plus, Upload, Headphones, Mouse, Keyboard, Check, RefreshCw } from 'lucide-react';

const KIND_OPTIONS = [
  { id: 'mouse', label: 'Мышь', icon: Mouse, defaultImage: './assets/attack_shark_x3.png' },
  { id: 'keyboard', label: 'Клавиатура', icon: Keyboard, defaultImage: './assets/ajazz_ak820_max.png' },
  { id: 'headset', label: 'Наушники', icon: Headphones, defaultImage: './assets/mchose_v9_pro.png' },
];

export function AddDeviceModal({ open, onClose, existingDevices, scannedDevices, scanning, onScan, onAddDevice }) {
  const [tab, setTab] = useState('scan');
  const [kind, setKind] = useState('mouse');
  const [name, setName] = useState('');
  const [vid, setVid] = useState('');
  const [pid, setPid] = useState('');
  const [customImageData, setCustomImageData] = useState(null);
  const fileRef = useRef(null);

  useEffect(() => {
    if (open) onScan();
  }, [open, onScan]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const existingIds = new Set(existingDevices.map((d) => d.id));

  const handleSelectFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setCustomImageData(reader.result);
    reader.readAsDataURL(file);
  };

  const handleQuickAddScanned = (item) => {
    const defaultImg = KIND_OPTIONS.find((k) => k.id === item.kind)?.defaultImage || './assets/attack_shark_x3.png';
    onAddDevice({
      id: item.id,
      name: item.name,
      shortName: item.name,
      brand: item.brand || '',
      kind: item.kind,
      vid: item.vid,
      pid: item.pid,
      image: defaultImg,
      autoFetchImage: true,
    });
    onClose();
  };

  const handleCustomizeScanned = (item) => {
    setKind(item.kind);
    setName(item.name);
    setVid(item.vid);
    setPid(item.pid);
    setCustomImageData(null);
    setTab('manual');
  };

  const handleManualSubmit = (e) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;

    const cleanId = vid && pid
      ? `custom_${vid.toLowerCase()}_${pid.toLowerCase()}_${Date.now().toString(36)}`
      : `custom_${kind}_${Date.now().toString(36)}`;
    const defaultImg = KIND_OPTIONS.find((k) => k.id === kind)?.defaultImage || './assets/attack_shark_x3.png';

    onAddDevice({
      id: cleanId,
      name: trimmed,
      shortName: trimmed,
      kind,
      vid: vid.trim().toUpperCase(),
      pid: pid.trim().toUpperCase(),
      image: customImageData ? undefined : defaultImg,
      imageDataUrl: customImageData || undefined,
      autoFetchImage: !customImageData,
    });

    setName('');
    setVid('');
    setPid('');
    setCustomImageData(null);
    onClose();
  };

  const previewImg =
    customImageData || KIND_OPTIONS.find((k) => k.id === kind)?.defaultImage || './assets/attack_shark_x3.png';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Добавить устройство"
    >
      <div
        className="liquid-glass-strong rounded-[30px] w-full max-w-lg p-6 flex flex-col gap-5 stagger-reveal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-[18px] font-bold tracking-tight">Добавить устройство</h2>
          <button
            onClick={onClose}
            aria-label="Закрыть"
            className="w-8 h-8 rounded-full bg-[var(--glass-subtle)] hover:bg-[var(--glass-hover)] flex items-center justify-center ios-spring cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-[var(--glass-subtle)]">
          <button
            onClick={() => setTab('scan')}
            className={`py-2 rounded-xl text-[13px] font-medium ios-spring cursor-pointer ${
              tab === 'scan' ? 'liquid-glass-strong text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'
            }`}
          >
            Найдено на ПК
          </button>
          <button
            onClick={() => setTab('manual')}
            className={`py-2 rounded-xl text-[13px] font-medium ios-spring cursor-pointer ${
              tab === 'manual' ? 'liquid-glass-strong text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'
            }`}
          >
            Своё устройство / фото
          </button>
        </div>

        {tab === 'scan' && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between px-1">
              <span className="text-[12.5px] text-[var(--text-secondary)]">Подключённые USB / 2.4GHz</span>
              <button onClick={onScan} className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#007AFF] cursor-pointer">
                <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
                Обновить
              </button>
            </div>

            <div className="max-h-72 soft-scroll flex flex-col gap-2 pr-1">
              {scannedDevices.length === 0 ? (
                <div className="py-10 text-center text-[13px] text-[var(--text-tertiary)] flex flex-col items-center gap-2">
                  <Search className="w-5 h-5" />
                  <span>{scanning ? 'Поиск устройств...' : 'Устройства не обнаружены'}</span>
                </div>
              ) : (
                scannedDevices.map((item) => {
                  const alreadyAdded = existingIds.has(item.id);
                  const KindIcon = KIND_OPTIONS.find((k) => k.id === item.kind)?.icon || Mouse;
                  return (
                    <div key={`${item.vid}_${item.pid}`} className="rounded-2xl bg-[var(--glass-subtle)] px-4 py-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-[var(--glass-pill)] flex items-center justify-center shrink-0">
                          <KindIcon className="w-4.5 h-4.5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[13.5px] font-semibold truncate">{item.name}</div>
                          <div className="text-[11.5px] text-[var(--text-secondary)] font-mono truncate">
                            {item.brand ? `${item.brand} · ` : ''}
                            {item.vid}:{item.pid}
                            {item.batterySupported ? (item.transport === 'Bluetooth' ? ' · Заряд BT' : ' · Заряд HID') : ''}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => handleCustomizeScanned(item)}
                          className="px-2.5 py-1.5 rounded-xl bg-[var(--glass-pill)] hover:bg-[var(--glass-hover)] text-[12px] font-medium ios-spring cursor-pointer"
                        >
                          Фото
                        </button>
                        {alreadyAdded ? (
                          <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#34C759]/15 text-[#34C759] text-[12px] font-semibold">
                            <Check className="w-3.5 h-3.5" />
                            Есть
                          </span>
                        ) : (
                          <button
                            onClick={() => handleQuickAddScanned(item)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[var(--text-primary)] text-[var(--bg-base)] text-[12px] font-semibold ios-spring cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Добавить
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {tab === 'manual' && (
          <form onSubmit={handleManualSubmit} className="flex flex-col gap-4">
            <div className="grid grid-cols-3 gap-2">
              {KIND_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = kind === opt.id;
                return (
                  <button
                    type="button"
                    key={opt.id}
                    onClick={() => setKind(opt.id)}
                    className={`py-2.5 px-3 rounded-2xl flex items-center justify-center gap-2 text-[13px] font-medium ios-spring cursor-pointer ${
                      active ? 'bg-[var(--text-primary)] text-[var(--bg-base)]' : 'bg-[var(--glass-subtle)] text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-4 p-3 rounded-2xl bg-[var(--glass-subtle)]">
              <div className="w-24 h-24 flex items-center justify-center shrink-0">
                <img src={previewImg} alt="Превью" className="floating-device-thumb w-full h-full" />
              </div>
              <div className="flex-1 flex flex-col gap-2">
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={handleSelectFile} className="hidden" />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl liquid-glass-strong text-[12.5px] font-semibold ios-spring cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {customImageData ? 'Выбрать другое фото' : 'Загрузить фото девайса'}
                </button>
                <span className="text-[11px] text-[var(--text-secondary)]">
                  Если не загружать — фото подберётся по названию автоматически, фон вырежется сам
                </span>
              </div>
            </div>

            <label className="flex flex-col gap-1.5 text-[12.5px] font-medium">
              <span>Название устройства</span>
              <input
                type="text"
                required
                placeholder="Например: Logitech G Pro X Superlight"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="px-3.5 py-2.5 rounded-2xl bg-[var(--glass-subtle)] border border-[var(--glass-border-outer)] text-[14px] text-[var(--text-primary)] outline-none focus:border-[#007AFF]"
              />
            </label>

            <button
              type="submit"
              className="w-full py-3 rounded-2xl bg-[var(--text-primary)] text-[var(--bg-base)] text-[14px] font-semibold ios-spring cursor-pointer"
            >
              Добавить
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
