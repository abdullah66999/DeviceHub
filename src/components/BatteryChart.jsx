import React, { useState, useMemo, useRef } from 'react';

export function formatMinutesRu(totalMinutes) {
  if (totalMinutes === null || totalMinutes === undefined || !Number.isFinite(totalMinutes)) return null;
  const mins = Math.max(1, Math.round(totalMinutes));
  if (mins < 60) return `${mins} мин`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h >= 24) {
    const d = Math.floor(h / 24);
    const remH = h % 24;
    return remH > 0 ? `${d} д ${remH} ч` : `${d} д`;
  }
  return m > 0 ? `${h} ч ${m} мин` : `${h} ч`;
}

function formatTimeHm(unixSec, withDate = false) {
  const d = new Date(unixSec * 1000);
  const hm = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  if (!withDate) return hm;
  return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' }) + ' ' + hm;
}

/**
 * Общий интерактивный график заряда (поддерживает режим 12ч+12ч прогноза и историю 24ч/3д/7д).
 * При наведении или прокрутке колеса мыши показывает точное время и процент.
 */
export function BatteryChart({
  stats,
  range = '12h', // '12h' | '24h' | '3d' | '7d'
  height = 126,
  compact = false,
}) {
  const svgRef = useRef(null);
  const [hoverIdx, setHoverIdx] = useState(null);

  const { nowSec, minT, maxT, segments, forecastPts, allInspectable } = useMemo(() => {
    const now = Math.floor(Date.now() / 1000);
    const s = stats || {};
    let spanLeft = 12 * 3600;
    let spanRight = 12 * 3600;
    let rawPts = s.past12h || [];
    let fPts = s.forecast12h || [];

    if (range === '24h') {
      spanLeft = 24 * 3600;
      spanRight = 0;
      rawPts = s.series24h || [];
      fPts = [];
    } else if (range === '3d') {
      spanLeft = 3 * 86400;
      spanRight = 0;
      rawPts = s.series3d || [];
      fPts = [];
    } else if (range === '7d') {
      spanLeft = 7 * 86400;
      spanRight = 0;
      rawPts = s.series7d || [];
      fPts = [];
    }

    const tMin = now - spanLeft;
    const tMax = now + spanRight;

    // Разбиваем реальные точки по разрывам > 35 мин, чтобы честные простои ПК оставались пустыми
    const segs = [];
    let curSeg = [];
    for (const pt of rawPts) {
      if (pt.t < tMin || pt.t > now + 60) continue;
      if (curSeg.length > 0 && pt.t - curSeg[curSeg.length - 1].t > 2100) {
        segs.push(curSeg);
        curSeg = [pt];
      } else {
        curSeg.push(pt);
      }
    }
    if (curSeg.length > 0) segs.push(curSeg);

    const inspectable = [
      ...rawPts.filter((p) => p.t >= tMin && p.t <= now + 60).map((p) => ({ ...p, isForecast: false })),
      ...fPts.slice(1).map((p) => ({ ...p, isForecast: true })),
    ].sort((a, b) => a.t - b.t);

    return {
      nowSec: now,
      minT: tMin,
      maxT: tMax,
      segments: segs,
      forecastPts: fPts,
      allInspectable: inspectable,
    };
  }, [stats, range]);

  const W = compact ? 328 : 560;
  const H = height;
  const padL = 24;
  const padR = 10;
  const padT = 10;
  const padB = compact ? 18 : 22;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const toX = (t) => padL + ((Math.max(minT, Math.min(maxT, t)) - minT) / Math.max(1, maxT - minT)) * plotW;
  const toY = (p) => padT + ((100 - Math.max(0, Math.min(100, p))) / 100) * plotH;

  const handleMouseMove = (e) => {
    if (!allInspectable.length || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * W;
    const targetT = minT + ((relX - padL) / Math.max(1, plotW)) * (maxT - minT);
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < allInspectable.length; i++) {
      const d = Math.abs(allInspectable[i].t - targetT);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    setHoverIdx(best);
  };

  const handleWheel = (e) => {
    if (!allInspectable.length) return;
    e.preventDefault();
    setHoverIdx((prev) => {
      const cur = prev === null ? Math.max(0, allInspectable.length - 1) : prev;
      const step = e.deltaY < 0 ? 1 : -1;
      return Math.max(0, Math.min(allInspectable.length - 1, cur + step));
    });
  };

  const activePt = hoverIdx !== null && allInspectable[hoverIdx] ? allInspectable[hoverIdx] : null;
  const nowX = toX(nowSec);

  return (
    <div className="relative select-none flex flex-col gap-1">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="w-full overflow-visible cursor-crosshair"
        style={{ height }}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverIdx(null)}
        onWheel={handleWheel}
      >
        {/* Горизонтальные направляющие 0 / 50 / 100% */}
        {[100, 50, 0].map((val) => {
          const y = toY(val);
          return (
            <g key={val}>
              <line
                x1={padL}
                x2={W - padR}
                y1={y}
                y2={y}
                stroke="currentColor"
                strokeOpacity={val === 50 ? 0.1 : 0.14}
                strokeWidth="1"
              />
              <text
                x={padL - 5}
                y={y + 3}
                textAnchor="end"
                fill="currentColor"
                fillOpacity="0.45"
                fontSize={compact ? '9' : '10'}
              >
                {val}
              </text>
            </g>
          );
        })}

        {/* Линия «Сейчас» в режиме 12ч + 12ч */}
        {range === '12h' && (
          <line
            x1={nowX}
            x2={nowX}
            y1={padT}
            y2={H - padB}
            stroke="currentColor"
            strokeOpacity="0.24"
            strokeDasharray="2 3"
            strokeWidth="1"
          />
        )}

        {/* Прогноз (пунктир) */}
        {forecastPts.length >= 2 && (
          <polyline
            fill="none"
            stroke={forecastPts[forecastPts.length - 1]?.c ? '#38BDF8' : '#34C759'}
            strokeOpacity="0.72"
            strokeWidth="2"
            strokeDasharray="4 4"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={forecastPts.map((p) => `${toX(p.t).toFixed(1)},${toY(p.p).toFixed(1)}`).join(' ')}
          />
        )}

        {/* Реальные сегменты истории */}
        {segments.map((seg, idx) => {
          if (seg.length === 1) {
            const p = seg[0];
            return (
              <circle
                key={idx}
                cx={toX(p.t)}
                cy={toY(p.p)}
                r="2.8"
                fill={p.c ? '#38BDF8' : '#34C759'}
              />
            );
          }
          // Рисуем участками, чтобы зарядка светилась синим/голубым, а разряд зелёным
          return seg.slice(1).map((pt, j) => {
            const prev = seg[j];
            const isChg = pt.c || prev.c;
            return (
              <line
                key={`${idx}-${j}`}
                x1={toX(prev.t)}
                y1={toY(prev.p)}
                x2={toX(pt.t)}
                y2={toY(pt.p)}
                stroke={isChg ? '#38BDF8' : '#34C759'}
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            );
          });
        })}

        {/* Нижние подписи оси времени */}
        {range === '12h' ? (
          <>
            <text x={padL} y={H - 4} fill="currentColor" fillOpacity="0.45" fontSize="9.5">−12ч</text>
            <text x={nowX} y={H - 4} textAnchor="middle" fill="currentColor" fillOpacity="0.65" fontSize="9.5" fontWeight="600">Сейчас</text>
            <text x={W - padR} y={H - 4} textAnchor="end" fill="currentColor" fillOpacity="0.45" fontSize="9.5">+12ч</text>
          </>
        ) : (
          <>
            <text x={padL} y={H - 4} fill="currentColor" fillOpacity="0.45" fontSize="9.5">
              {range === '24h' ? '−24ч' : range === '3d' ? '−3 дня' : '−7 дней'}
            </text>
            <text x={W - padR} y={H - 4} textAnchor="end" fill="currentColor" fillOpacity="0.6" fontSize="9.5">Сейчас</text>
          </>
        )}

        {/* Подсветка точки при наведении / скролле */}
        {activePt && (
          <g>
            <line
              x1={toX(activePt.t)}
              x2={toX(activePt.t)}
              y1={padT}
              y2={H - padB}
              stroke="#007AFF"
              strokeWidth="1.2"
              strokeOpacity="0.7"
            />
            <circle
              cx={toX(activePt.t)}
              cy={toY(activePt.p)}
              r="4"
              fill={activePt.c ? '#38BDF8' : activePt.isForecast ? '#007AFF' : '#34C759'}
              stroke="#ffffff"
              strokeWidth="1.5"
            />
          </g>
        )}
      </svg>

      {/* Инфо-строка под графиком */}
      <div className="flex items-center justify-between text-[10.5px] text-[var(--text-secondary)] px-1 min-h-4 tabular-nums">
        {activePt ? (
          <>
            <span className="font-semibold text-[var(--text-primary)]">
              {activePt.isForecast ? 'Прогноз · ' : ''}
              {formatTimeHm(activePt.t, range === '3d' || range === '7d')}
            </span>
            <span className="font-bold text-[var(--text-primary)]">
              {Math.round(activePt.p)}%{activePt.c ? ' ⚡' : ''}
            </span>
          </>
        ) : (
          <>
            <span>Наведите на график или крутите колесо</span>
            <span>Точек: {stats?.samplesCount || 0}</span>
          </>
        )}
      </div>
    </div>
  );
}
