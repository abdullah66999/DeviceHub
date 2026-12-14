import React, { useState, useEffect } from 'react';
import { Headphones, Mouse, Keyboard, Gamepad2, Zap } from 'lucide-react';

function DeviceMiniIcon({ kind }) {
  const cls = 'w-3.5 h-3.5 shrink-0';
  if (kind === 'headset') return <Headphones className={cls} />;
  if (kind === 'keyboard') return <Keyboard className={cls} />;
  if (kind === 'gamepad') return <Gamepad2 className={cls} />;
  return <Mouse className={cls} />;
}

/**
 * Компактная стеклянная полоска устройств на панели задач Windows рядом с часами.
 * При наведении открывает всплывающую карточку заряда с графиком, при клике — окно DeviceHub.
 */
export function TaskbarStripView() {
  const [devices, setDevices] = useState([]);
  const [colorByLevel, setColorByLevel] = useState(true);
  const [globalThresh, setGlobalThresh] = useState(20);

  useEffect(() => {
    const api = window.deviceHub;
    if (!api) return;
    const unsub = api.onState?.((payload) => {
      if (Array.isArray(payload?.devices)) setDevices(payload.devices);
      if (payload?.config) {
        setColorByLevel(payload.config.trayColorByLevel !== false);
        setGlobalThresh(payload.config.lowBatteryThreshold ?? 20);
      }
    });
    api.requestState?.();
    return () => unsub?.();
  }, []);

  return (
    <div className="w-full h-full flex items-center justify-end px-1">
      <div className="h-[30px] rounded-full liquid-glass-strong px-1.5 flex items-center gap-1">
        {devices.map((d) => {
          const pct = d.percent;
          const th = d.lowThreshold || globalThresh;
          const color = d.charging
            ? (pct === 100 ? '#38BDF8' : '#34C759')
            : pct !== null && pct <= th
            ? '#FF3B30'
            : colorByLevel && pct !== null
            ? (pct <= th * 2 ? '#FF9500' : '#4ADE80')
            : 'var(--text-primary)';

          return (
            <button
              key={d.id}
              type="button"
              onMouseEnter={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                window.deviceHub?.taskbarHoverDevice?.(d.id, {
                  left: Math.round(r.left),
                  top: Math.round(r.top),
                  width: Math.round(r.width),
                  height: Math.round(r.height),
                });
              }}
              onClick={() => window.deviceHub?.openMainFromPopup?.(d.id)}
              className="h-[22px] px-2 rounded-full hover:bg-[var(--glass-hover)] inline-flex items-center gap-1 text-[11.5px] font-semibold tabular-nums transition-colors cursor-pointer"
            >
              <span className="text-[var(--text-primary)] opacity-85">
                <DeviceMiniIcon kind={d.kind} />
              </span>
              <span style={{ color }}>{pct !== null && pct !== undefined ? `${pct}%` : '—'}</span>
              {d.charging && <Zap className="w-2.5 h-2.5 text-[#34C759]" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
