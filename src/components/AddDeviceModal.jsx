import React, { useState, useEffect, useRef } from 'react';
import { X, Plus, Upload, Headphones, Mouse, Keyboard, Check, RefreshCw, ArrowLeft, Radio, ImagePlus } from 'lucide-react';

const KIND_OPTIONS = [
  { id: 'mouse', label: 'Мышь', icon: Mouse, defaultImage: './assets/attack_shark_x3.png' },
  { id: 'keyboard', label: 'Клавиатура', icon: Keyboard, defaultImage: './assets/ajazz_ak820_max.png' },
  { id: 'headset', label: 'Наушники', icon: Headphones, defaultImage: './assets/mchose_v9_pro.png' },
];

const KNOWN_PREVIEWS = {
  mchose_v9_pro: './assets/mchose_v9_pro.png',
  attack_shark_x3: './assets/attack_shark_x3.png',
  ajazz_ak820_max: './assets/ajazz_ak820_max.png',
};

export function AddDeviceModal({ open, onClose, existingDevices, scannedDevices, scanning, onScan, onAddDevice }) {
  const [mode, setMode] = useState('list'); // 'list' | 'manual'
  const [kind, setKind] = useState('mouse');
  const [name, setName] = useState('');
  const [vid, setVid] = useState('');
  const [pid, setPid] = useState('');
  const [customImageData, setCustomImageData] = useState(null);
  const fileRef = useRef(null);

  useEffect(() => {
    if (open) {
      setMode('list');
      onScan();
    }
  }, [open, onScan]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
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
    const defaultImg =
      KNOWN_PREVIEWS[item.id] ||
      KIND_OPTIONS.find((k) => k.id === item.kind)?.defaultImage ||
      './assets/attack_shark_x3.png';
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
    setMode('manual');
  };

  const handleOpenManual = () => {
    setKind('mouse');
    setName('');
    setVid('');
    setPid('');
    setCustomImageData(null);
    setMode('manual');
  };

  const handleManualSubmit = (e) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;

    const cleanId =
      vid && pid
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
        className="liquid-glass-strong rounded-[30px] w-full max-w-lg p-6 flex flex-col gap-4 stagger-reveal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {mode === 'manual' && (
              <button
                type="button"
                onClick={() => setMode('list')}
                aria-label="Назад"
                className="w-8 h-8 rounded-full bg-[var(--glass-subtle)] hover:bg-[var(--glass-hover)] flex items-center justify-center ios-spring cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <h2 className="text-[18px] font-bold tracking-tight">
              {mode === 'list' ? 'Добавить устройство' : 'Своё устройство и фото'}
            </h2>
          </div>

          <button
            onClick={onClose}
            aria-label="Закрыть"
            className="w-8 h-8 rounded-full bg-[var(--glass-subtle)] hover:bg-[var(--glass-hover)] flex items-center justify-center ios-spring cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {mode === 'list' ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between px-1">
              <span className="text-[12.5px] text-[var(--text-secondary)]">USB · 2.4 ГГц · Bluetooth</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onScan}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--glass-subtle)] hover:bg-[var(--glass-hover)] text-[12px] font-medium text-[#007AFF] ios-spring cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
                  Обновить
                </button>
                <button
                  type="button"
                  onClick={handleOpenManual}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full liquid-pill hover:bg-[var(--glass-hover)] text-[12px] font-medium text-[var(--text-primary)] ios-spring cursor-pointer"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  Вручную
                </button>
              </div>
            </div>

            {scannedDevices.length === 0 ? (
              <div className="rounded-[24px] bg-[var(--glass-subtle)] border border-[var(--glass-border-outer)] px-6 py-9 text-center flex flex-col items-center gap-3">
                <div className="w-12 h-12 rounded-2xl liquid-pill flex items-center justify-center text-[#007AFF]">
                  <Radio className={`w-6 h-6 ${scanning ? 'animate-pulse' : ''}`} />
                </div>
                <div className="flex flex-col gap-1 max-w-xs">
                  <span className="text-[14px] font-semibold text-[var(--text-primary)]">
                    {scanning ? 'Поиск подключённых устройств…' : 'Устройства не найдены'}
                  </span>
                  <span className="text-[12px] leading-relaxed text-[var(--text-secondary)]">
                    Подключите донгл 2.4 ГГц, USB-кабель или Bluetooth — девайс сразу появится здесь.
                  </span>
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={onScan}
                    className="px-4 py-2 rounded-full liquid-pill hover:bg-[var(--glass-hover)] text-[12.5px] font-semibold ios-spring cursor-pointer"
                  >
                    Проверить снова
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenManual}
                    className="px-4 py-2 rounded-full bg-[var(--text-primary)] text-[var(--bg-base)] text-[12.5px] font-semibold ios-spring cursor-pointer"
                  >
                    Добавить вручную
                  </button>
                </div>
              </div>
            ) : (
              <div className="max-h-80 soft-scroll flex flex-col gap-2 pr-1">
                {scannedDevices.map((item) => {
                  const alreadyAdded = existingIds.has(item.id);
                  const KindIcon = KIND_OPTIONS.find((k) => k.id === item.kind)?.icon || Mouse;
                  const knownThumb = KNOWN_PREVIEWS[item.id];
                  const subParts = [];
                  if (item.brand) subParts.push(item.brand);
                  if (item.batterySupported) {
                    subParts.push(item.transport === 'Bluetooth' ? 'Заряд Bluetooth' : 'Заряд 2.4 ГГц');
                  } else if (item.transport) {
                    subParts.push(item.transport);
                  }

                  return (
                    <div
                      key={`${item.vid}_${item.pid}_${item.id}`}
                      className="rounded-2xl bg-[var(--glass-subtle)] px-3.5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-xl bg-[var(--glass-pill)] flex items-center justify-center shrink-0 overflow-hidden">
                          {knownThumb ? (
                            <img src={knownThumb} alt={item.name} className="w-9 h-9 object-contain" draggable={false} />
                          ) : (
                            <KindIcon className="w-5 h-5 text-[var(--text-primary)]" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-[13.5px] font-semibold truncate">{item.name}</div>
                          <div className="text-[11.5px] text-[var(--text-secondary)] truncate">
                            {subParts.join(' · ') || 'USB устройство'}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCustomizeScanned(item)}
                          title="Выбрать своё фото"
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
                            type="button"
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
                })}
              </div>
            )}
          </div>
        ) : (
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
