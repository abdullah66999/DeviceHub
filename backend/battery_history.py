# -*- coding: utf-8 -*-
"""
7-дневный трекер истории батареи и прогнозирования для DeviceHub:
  - Фиксирует реальные точки заряда (при изменении %/статуса или каждые 10 мин) без дорисовок при выключенном ПК
  - Вычисляет скорость разряда (%/час), скорость зарядки (%/час) и точный прогноз остатка времени
  - Строит ряды графиков: 12ч назад + 12ч прогноз, 24ч, 3 дня и 7 дней
"""

import json
import os
import threading
import time

SEVEN_DAYS_SEC = 7 * 86400
TWELVE_HOURS_SEC = 12 * 3600
MAX_CONTIGUOUS_GAP_SEC = 35 * 60


class BatteryHistoryTracker:
    """Хранит реальную историю батареи устройств за 7 дней и считает аналитику разряда."""

    def __init__(self, data_dir: str):
        self._path = os.path.join(data_dir, "battery-history.json")
        self._lock = threading.Lock()
        self._dirty = False
        self._last_save_ts = 0.0
        self._data = self._load()

    def _load(self) -> dict:
        if os.path.exists(self._path):
            try:
                with open(self._path, "r", encoding="utf-8") as f:
                    raw = json.load(f)
                if isinstance(raw, dict) and isinstance(raw.get("history"), dict):
                    cutoff = time.time() - SEVEN_DAYS_SEC
                    cleaned = {}
                    for k, pts in raw["history"].items():
                        if isinstance(pts, list):
                            cleaned[k] = [
                                {"t": int(p["t"]), "p": int(p["p"]), "c": bool(p.get("c", False))}
                                for p in pts
                                if isinstance(p, dict) and isinstance(p.get("t"), (int, float))
                                and isinstance(p.get("p"), (int, float)) and p["t"] >= cutoff
                            ]
                    return {"history": cleaned}
            except Exception:
                pass
        return {"history": {}}

    def save(self, force: bool = False):
        now = time.monotonic()
        with self._lock:
            if not self._dirty and not force:
                return
            if not force and (now - self._last_save_ts) < 25.0:
                return
            snapshot = json.dumps(self._data, ensure_ascii=False)
            self._dirty = False
            self._last_save_ts = now
        try:
            with open(self._path, "w", encoding="utf-8") as f:
                f.write(snapshot)
        except Exception:
            pass

    def record(self, history_key: str, percent, charging: bool, connected: bool):
        if not history_key or not connected or percent is None:
            return
        now = int(time.time())
        pct = max(0, min(100, int(percent)))
        chg = bool(charging)

        with self._lock:
            pts = self._data["history"].setdefault(history_key, [])
            cutoff = now - SEVEN_DAYS_SEC
            if pts and pts[0]["t"] < cutoff:
                pts[:] = [p for p in pts if p["t"] >= cutoff]

            if pts:
                last = pts[-1]
                dt = now - last["t"]
                if last["p"] == pct and last["c"] == chg and dt < 600:
                    return
                if dt < 15 and last["p"] == pct and last["c"] == chg:
                    return

            pts.append({"t": now, "p": pct, "c": chg})
            if len(pts) > 2500:
                pts[:] = pts[-2500:]
            self._dirty = True

    def clear_device_history(self, history_key: str):
        with self._lock:
            self._data["history"].pop(history_key, None)
            self._dirty = True
        self.save(force=True)

    @staticmethod
    def _split_segments(pts: list) -> list:
        """Разбивает историю на непрерывные сессии по признаку зарядки и разрывов > 35 мин."""
        if len(pts) < 2:
            return []
        segments = []
        cur = [pts[0]]
        for p in pts[1:]:
            prev = cur[-1]
            if (p["t"] - prev["t"]) > MAX_CONTIGUOUS_GAP_SEC or (p["c"] != prev["c"]):
                if len(cur) >= 2:
                    segments.append(cur)
                cur = [p]
            else:
                cur.append(p)
        if len(cur) >= 2:
            segments.append(cur)
        return segments

    def _compute_rates(self, pts: list, now: int) -> tuple:
        """Возвращает (drain_per_hour, charge_per_hour, drain_sessions, charge_sessions)."""
        segs = self._split_segments(pts)
        drain_w_sum = 0.0
        drain_w_total = 0.0
        chg_w_sum = 0.0
        chg_w_total = 0.0
        drain_sessions = 0
        charge_sessions = 0

        for seg in segs:
            dt_s = seg[-1]["t"] - seg[0]["t"]
            if dt_s <= 0:
                continue
            dt_h = dt_s / 3600.0
            dp = seg[-1]["p"] - seg[0]["p"]
            age_weeks = max(0.0, (now - seg[-1]["t"]) / SEVEN_DAYS_SEC)
            recency_w = 0.5 ** age_weeks  # старые недели весят вдвое меньше

            if not seg[0]["c"]:
                # Сессия разряда: минимум 20 минут и заметное изменение >= 2%
                if dt_s >= 1200 and (-dp) >= 2:
                    rate = (-dp) / dt_h
                    if 0.05 <= rate <= 60.0:
                        weight = dt_h * recency_w
                        drain_w_sum += rate * weight
                        drain_w_total += weight
                        drain_sessions += 1
            else:
                # Сессия зарядки: минимум 10 минут и рост >= 3%
                if dt_s >= 600 and dp >= 3:
                    rate = dp / dt_h
                    if 1.0 <= rate <= 300.0:
                        weight = dt_h * recency_w
                        chg_w_sum += rate * weight
                        chg_w_total += weight
                        charge_sessions += 1

        drain_rate = round(drain_w_sum / drain_w_total, 2) if drain_w_total > 0 else None
        chg_rate = round(chg_w_sum / chg_w_total, 1) if chg_w_total > 0 else None
        return drain_rate, chg_rate, drain_sessions, charge_sessions

    @staticmethod
    def _downsample(pts: list, max_points: int = 96) -> list:
        if len(pts) <= max_points:
            return pts
        step = len(pts) / float(max_points)
        out = [pts[int(i * step)] for i in range(max_points - 1)]
        out.append(pts[-1])
        return out

    def get_analytics(self, history_key: str, cur_percent, charging: bool, connected: bool) -> dict:
        now = int(time.time())
        with self._lock:
            pts = list(self._data["history"].get(history_key, []))

        drain_rate, chg_rate, drain_sessions, charge_sessions = self._compute_rates(pts, now)

        est_left_min = None
        est_to_full_min = None
        if cur_percent is not None:
            pct_f = float(cur_percent)
            if charging and pct_f < 100 and chg_rate and chg_rate > 0.5:
                est_to_full_min = max(1, int(round(((100.0 - pct_f) / chg_rate) * 60.0)))
            elif not charging and drain_rate and drain_rate > 0.05:
                est_left_min = max(1, int(round((pct_f / drain_rate) * 60.0)))

        typical_life_h = round(100.0 / drain_rate, 1) if (drain_rate and drain_rate > 0.1) else None

        # Ряд -12ч..0ч + прогноз 0ч..+12ч для всплывающей карточки и дашборда
        cut_12h = now - TWELVE_HOURS_SEC
        past_12h = self._downsample([p for p in pts if p["t"] >= cut_12h], max_points=64)
        if cur_percent is not None and connected:
            if not past_12h or (now - past_12h[-1]["t"]) > 15:
                past_12h = past_12h + [{"t": now, "p": int(cur_percent), "c": bool(charging)}]

        forecast_12h = []
        if cur_percent is not None:
            p0 = float(cur_percent)
            forecast_12h.append({"t": now, "p": round(p0, 1), "c": bool(charging)})
            if charging and chg_rate:
                for step_h in (1, 2, 3, 4, 6, 8, 12):
                    nxt = min(100.0, p0 + chg_rate * step_h)
                    forecast_12h.append({"t": now + step_h * 3600, "p": round(nxt, 1), "c": True})
                    if nxt >= 100.0:
                        if step_h < 12:
                            forecast_12h.append({"t": now + 12 * 3600, "p": 100.0, "c": True})
                        break
            elif not charging and drain_rate:
                for step_h in (1, 2, 3, 4, 6, 8, 10, 12):
                    nxt = max(0.0, p0 - drain_rate * step_h)
                    forecast_12h.append({"t": now + step_h * 3600, "p": round(nxt, 1), "c": False})
                    if nxt <= 0.0:
                        break

        cut_24h = now - 86400
        cut_3d = now - 3 * 86400
        series_24h = self._downsample([p for p in pts if p["t"] >= cut_24h], max_points=96)
        series_3d = self._downsample([p for p in pts if p["t"] >= cut_3d], max_points=110)
        series_7d = self._downsample(pts, max_points=120)

        return {
            "historyKey": history_key,
            "samplesCount": len(pts),
            "drainPerHour": drain_rate,
            "chargePerHour": chg_rate,
            "drainSessions": drain_sessions,
            "chargeSessions": charge_sessions,
            "estimatedLeftMinutes": est_left_min,
            "estimatedToFullMinutes": est_to_full_min,
            "typicalBatteryLifeHours": typical_life_h,
            "past12h": past_12h,
            "forecast12h": forecast_12h,
            "series24h": series_24h,
            "series3d": series_3d,
            "series7d": series_7d,
        }
