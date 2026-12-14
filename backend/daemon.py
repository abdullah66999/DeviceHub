# -*- coding: utf-8 -*-
"""
Главный фоновый демон DeviceHub:
  - Поддержка чистого старта на любом ПК и сохранённой конфигурации пользователя
  - Нативные драйверы батареи (MCHOSE, Attack Shark, AJAZZ, Logitech HID++ 2.0, Bluetooth Windows)
  - Живой USB / 2.4GHz сканер и автоматический подбор фото устройств в фоне
"""

import ctypes
import datetime
import gc
import json
import os
import sys
import threading
import time

sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
sys.stdin.reconfigure(encoding="utf-8")

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(BASE_DIR)
DATA_DIR = os.environ.get("DEVICEHUB_DATA_DIR") or ROOT_DIR
os.makedirs(DATA_DIR, exist_ok=True)
CONFIG_PATH = os.path.join(DATA_DIR, "devicehub-config.json")
USER_ASSETS_DIR = os.path.join(DATA_DIR, "user-assets")

from hid_devices import (
    MchoseV9ProDriver,
    AttackSharkX3Driver,
    AjazzAk820MaxDriver,
    LogitechHidppDriver,
    BluetoothBatteryScanner,
    RazerHidDriver,
    SteelSeriesHidDriver,
    HyperXHidDriver,
    Compx24GDriver,
    GamepadDriver,
    ExtendedHeadsetsDriver,
)
from audio_control import SystemControl
from input_engine import InputEngine
from device_scanner import (
    scan_connected_hid_devices,
    save_custom_device_image,
    auto_fetch_device_image,
    collect_hid_diagnostics,
    BUILTIN_ASSETS_BY_VIDPID,
)
from tray_icons import render_tray_sticker_data_url
from battery_history import BatteryHistoryTracker

# На новом ПК список изначально пустой — пользователь добавляет реальные устройства через «+»
DEFAULT_USER_DEVICES = []

DEFAULT_CONFIG = {
    "snapTapEnabled": False,
    "socdMode": "last",
    "snapTapAD": True,
    "snapTapWS": False,
    "socdJitterMs": 0,
    "socdOnlyInGame": True,
    "counterStrafeTrainer": True,
    "blockWinKey": False,
    "blockCapsLock": False,
    "blockAltTab": False,
    "blockAltF4": False,
    "capsToF13": False,
    "raltMuteMic": False,
    "sniperEnabled": False,
    "sniperKey": "lalt",
    "sniperSpeed": 4,
    "gameChatBalance": 0,
    "autoCs2Profile": False,
    "autoCs2VolumeEnabled": False,
    "autoCs2Volume": 80,
    "autoCs2MouseRaw": False,
    "lowBatteryAlerts": True,
    "lowBatteryThreshold": 20,
    "trayColorByLevel": True,
    "trayPopupOnHover": True,
    "taskbarStripEnabled": False,
    "taskbarHideInGame": True,
    "eveningReminderEnabled": False,
    "eveningReminderHour": 21,
    "eveningReminderThreshold": 25,
    "eveningReminderDeferInGame": True,
    "gamepadVibrationAlerts": True,
    "autoDiscoverAdd": True,
    "ignoredDeviceIds": [],
    "pollIntervalSec": 8,
    "cachedBattery": {},
    "userDevices": DEFAULT_USER_DEVICES,
}


class DeviceHubDaemon:
    def __init__(self):
        self._stdout_lock = threading.Lock()
        self._config_lock = threading.Lock()
        self._stop = threading.Event()
        self._poll_trigger = threading.Event()
        self._alerted_low = set()
        self._evening_reminded_key = None
        self._ui_visible = True
        self._last_trim_ts = 0.0
        self._prev_volume_before_cs2 = None
        self._input_emit_lock = threading.Lock()
        self._input_emit_timer = None
        self._photo_fetching = set()

        self.config = self._load_config()
        self.sys_ctrl = SystemControl()
        self.history = BatteryHistoryTracker(DATA_DIR)

        # Встроенные нативные драйверы батареи
        self.mchose = MchoseV9ProDriver()
        self.shark = AttackSharkX3Driver(on_update=self._emit_state)
        self.ajazz = AjazzAk820MaxDriver()
        self.logitech = LogitechHidppDriver()
        self.razer = RazerHidDriver()
        self.steelseries = SteelSeriesHidDriver()
        self.hyperx = HyperXHidDriver()
        self.compx = Compx24GDriver()
        self.gamepad = GamepadDriver()
        self.ext_headsets = ExtendedHeadsetsDriver()
        self.bt = BluetoothBatteryScanner()

        self._extra_states = {}
        self._bt_states = []
        self._discovered_devices = []
        self._seen_plugged_ids = None

        self._restore_cached_battery()

        self.input_engine = InputEngine(
            on_state_change=self._on_input_change,
            on_cs2_change=self._on_cs2_change,
            on_mic_mute_toggle=self._toggle_mic_mute,
            on_output_switch_toggle=self._toggle_playback_device,
        )
        self.input_engine.update_config(self.config)

    def _toggle_mic_mute(self):
        try:
            cur = self.sys_ctrl.get_audio_state()
            new_mute = not bool(cur.get("micMuted"))
            self.sys_ctrl.set_mic_mute(new_mute)
            self._send({"type": "toast", "title": "DeviceHub", "body": f"Микрофон: {'выкл' if new_mute else 'вкл'}"})
            self._emit_state(include_audio=True)
        except Exception:
            pass

    def _toggle_playback_device(self):
        try:
            res = self.sys_ctrl.cycle_playback_device()
            if res.get("ok"):
                self._send({"type": "toast", "title": "SoundSwitch · DeviceHub", "body": f"Вывод: {res.get('name', 'Аудиовывод')}"})
            elif res.get("reason") == "single_device":
                self._send({"type": "toast", "title": "DeviceHub", "body": "Подключён только один активный вывод звука"})
            self._emit_state(include_audio=True)
        except Exception:
            pass

    def _load_config(self) -> dict:
        cfg = dict(DEFAULT_CONFIG)
        cfg["userDevices"] = []
        if os.path.exists(CONFIG_PATH):
            try:
                with open(CONFIG_PATH, "r", encoding="utf-8") as f:
                    saved = json.load(f)
                if isinstance(saved, dict):
                    cfg.update(saved)
            except Exception:
                pass
        if not isinstance(cfg.get("userDevices"), list):
            cfg["userDevices"] = []
        return cfg

    def _save_config(self):
        with self._config_lock:
            try:
                with open(CONFIG_PATH, "w", encoding="utf-8") as f:
                    json.dump(self.config, f, ensure_ascii=False, indent=2)
            except Exception:
                pass

    def _restore_cached_battery(self):
        cache = self.config.get("cachedBattery") or {}
        for drv in (self.mchose, self.shark, self.ajazz):
            saved = cache.get(drv.state.device_id)
            if isinstance(saved, dict) and isinstance(saved.get("percent"), int):
                drv.state.percent = saved["percent"]
                drv.state.last_updated = float(saved.get("lastUpdated", 0))
                drv.state.sleeping = True

    def _update_battery_cache(self, devices_list):
        cache = self.config.setdefault("cachedBattery", {})
        dirty = False
        for dev in devices_list:
            if dev.get("connected") and dev.get("percent") is not None:
                prev = cache.get(dev["id"])
                new_val = {"percent": dev["percent"], "lastUpdated": (dev.get("lastUpdated") or 0) / 1000.0}
                if not prev or prev.get("percent") != new_val["percent"]:
                    cache[dev["id"]] = new_val
                    dirty = True
        if dirty:
            self._save_config()

    def _send(self, msg: dict):
        with self._stdout_lock:
            try:
                sys.stdout.write(json.dumps(msg, ensure_ascii=False) + "\n")
                sys.stdout.flush()
            except Exception:
                pass

    def _on_cs2_change(self, running: bool):
        if running:
            if self.config.get("autoCs2VolumeEnabled"):
                try:
                    cur = self.sys_ctrl.get_audio_state()
                    self._prev_volume_before_cs2 = cur.get("speakerVolume")
                    self.sys_ctrl.set_speaker_volume(int(self.config.get("autoCs2Volume", 80)))
                except Exception:
                    pass
            if self.config.get("autoCs2MouseRaw"):
                try:
                    self.sys_ctrl.set_mouse_precision(False)
                    self.sys_ctrl.set_mouse_speed(10)
                except Exception:
                    pass
        else:
            if self._prev_volume_before_cs2 is not None and self.config.get("autoCs2VolumeEnabled"):
                try:
                    self.sys_ctrl.set_speaker_volume(int(self._prev_volume_before_cs2))
                except Exception:
                    pass
                self._prev_volume_before_cs2 = None

    def _on_input_change(self, light=False, toast=None):
        if toast:
            self._send({"type": "toast", "title": "DeviceHub", "body": toast})
        # Отправляем лёгкое обновление input-состояния асинхронно с троттлингом ~50 мс,
        # чтобы WH_KEYBOARD_LL хук никогда не блокировался на перерисовках.
        if light:
            with self._input_emit_lock:
                if self._input_emit_timer is not None:
                    return
                def _flush():
                    with self._input_emit_lock:
                        self._input_emit_timer = None
                    try:
                        self._send({"type": "input_live", "input": self.input_engine.get_state()})
                    except Exception:
                        pass
                t = threading.Timer(0.05, _flush)
                t.daemon = True
                self._input_emit_timer = t
                t.start()
            return
        threading.Thread(target=lambda: self._emit_state(include_audio=False), daemon=True).start()

    def _check_low_battery_alerts(self, devices_list):
        if not self.config.get("lowBatteryAlerts", True):
            return
        global_thresh = int(self.config.get("lowBatteryThreshold", 20))
        vib_enabled = bool(self.config.get("gamepadVibrationAlerts", True))
        for dev in devices_list:
            dev_id = dev["id"]
            thresh = int(dev.get("lowThreshold") or global_thresh)
            pct = dev.get("percent")
            if pct is None or dev.get("charging") or not dev.get("connected"):
                if pct is not None and pct > thresh + 5:
                    self._alerted_low.discard(dev_id)
                continue
            if pct <= thresh and dev_id not in self._alerted_low:
                self._alerted_low.add(dev_id)
                self._send({
                    "type": "low_battery",
                    "deviceId": dev_id,
                    "name": dev["name"],
                    "percent": pct,
                })
                if vib_enabled and dev.get("kind") == "gamepad":
                    self.gamepad.vibrate(slot=0, duration_ms=260, intensity=0.45)
            elif pct > thresh + 5:
                self._alerted_low.discard(dev_id)

    def _check_evening_reminder(self, devices_list):
        """Вечернее напоминание о зарядке (ждёт окончания игры в CS2)."""
        if not self.config.get("eveningReminderEnabled", False):
            return
        now = datetime.datetime.now()
        start_h = max(16, min(23, int(self.config.get("eveningReminderHour", 21))))
        if not (now.hour >= start_h or now.hour < 4):
            return
        night_date = (now - datetime.timedelta(days=1)).strftime("%Y-%m-%d") if now.hour < 4 else now.strftime("%Y-%m-%d")
        if self._evening_reminded_key == night_date:
            return
        if self.config.get("eveningReminderDeferInGame", True) and self.input_engine.cs2_running:
            return

        thresh = max(10, min(70, int(self.config.get("eveningReminderThreshold", 25))))
        low_devs = [
            {"id": d["id"], "name": d.get("shortName") or d["name"], "percent": d["percent"]}
            for d in devices_list
            if d.get("percent") is not None and not d.get("charging") and (d.get("connected") or d.get("sleeping")) and d["percent"] <= thresh
        ]
        if low_devs:
            self._evening_reminded_key = night_date
            self._send({"type": "evening_reminder", "devices": low_devs})

    @staticmethod
    def _trim_working_set():
        """Мягко сбрасывает неиспользуемые страницы памяти Windows в режиме трея."""
        try:
            ctypes.windll.kernel32.SetProcessWorkingSetSize(-1, ctypes.c_size_t(-1), ctypes.c_size_t(-1))
        except Exception:
            pass

    def _build_device_list(self) -> list:
        """Объединяет пользовательский список устройств с живыми данными HID / Logitech / Razer / BT / Gamepad драйверов."""
        native_map = {
            "mchose_v9_pro": self.mchose.state.to_dict(),
            "attack_shark_x3": self.shark.get_state().to_dict(),
            "ajazz_ak820_max": self.ajazz.state.to_dict(),
        }
        for e_id, e_state in self._extra_states.items():
            native_map[e_id] = e_state

        bt_by_id = {b["id"]: b for b in self._bt_states}
        bt_by_name = {b["name"].lower(): b for b in self._bt_states}
        native_by_vidpid = {
            (d["vid"], d["pid"]): d for d in native_map.values()
        }
        scanned_vidpids = {(d.get("vid"), d.get("pid")) for d in self._discovered_devices}
        scanned_ids = {d.get("id") for d in self._discovered_devices}
        cache = self.config.get("cachedBattery") or {}
        global_thresh = int(self.config.get("lowBatteryThreshold", 20))
        color_by_level = bool(self.config.get("trayColorByLevel", True))

        result = []
        config_dirty = False
        for udev in self.config.get("userDevices", []):
            uid = udev.get("id")
            vid = (udev.get("vid") or "").upper()
            pid = (udev.get("pid") or "").upper()
            uname_low = (udev.get("name") or "").lower()
            dev_thresh = int(udev.get("lowThreshold") or global_thresh)
            linked_to = udev.get("linkedTo") or None
            hist_key = linked_to or uid

            live = (
                native_map.get(uid)
                or native_by_vidpid.get((vid, pid))
                or bt_by_id.get(uid)
                or bt_by_name.get(uname_low)
            )
            if live:
                # Авто-уточнение точной модели (например, X11 / X6 / X3 Max вместо общего 1D57:FA60 -> X3)
                live_extra = live.get("extra") or {}
                res_id = live_extra.get("resolvedModelId")
                res_name = live.get("name")
                res_brand = live_extra.get("resolvedBrand")
                if res_id and res_name and not udev.get("customRenamed"):
                    cur_name = udev.get("name") or ""
                    is_placeholder = cur_name in ("", "Устройство", "Attack Shark", "2.4G Wireless Device", "Attack Shark (2.4 ГГц)", "Attack Shark (2.4 ГГц 8K)")
                    is_legacy_x3_mismatch = (cur_name == "Attack Shark X3" and res_id != "attack_shark_x3")
                    model_changed = bool(udev.get("resolvedModelId") and udev.get("resolvedModelId") != res_id)
                    if is_placeholder or is_legacy_x3_mismatch or model_changed or udev.get("resolvedModelId") != res_id:
                        if is_placeholder or is_legacy_x3_mismatch or model_changed:
                            udev["name"] = res_name
                            udev["shortName"] = res_name
                            if res_brand:
                                udev["brand"] = res_brand
                            config_dirty = True
                        if udev.get("resolvedModelId") != res_id:
                            udev["resolvedModelId"] = res_id
                            config_dirty = True
                        if res_id == "attack_shark_x3" and not udev.get("image"):
                            udev["image"] = "./assets/attack_shark_x3.png"
                            config_dirty = True
                        elif res_id != "attack_shark_x3" and udev.get("image") in (None, "", "./assets/attack_shark_x3.png"):
                            if uid not in self._photo_fetching:
                                self._photo_fetching.add(uid)
                                threading.Thread(
                                    target=self._async_fetch_device_photo,
                                    args=(uid, res_name, udev.get("kind") or live.get("kind") or "mouse", vid, pid),
                                    daemon=True,
                                ).start()

                merged = dict(live)
                merged["id"] = uid
                merged["name"] = udev.get("name") or live["name"]
                merged["shortName"] = udev.get("shortName") or merged["name"]
                merged["kind"] = udev.get("kind") or live["kind"]
                merged["brand"] = udev.get("brand") or res_brand or ""
                default_img = "./assets/attack_shark_x3.png" if uid == "attack_shark_x3" else f"./assets/{uid}.png"
                merged["image"] = udev.get("image") or default_img
                merged["tint"] = "white"
                merged["lowThreshold"] = udev.get("lowThreshold")
                merged["linkedTo"] = linked_to
                merged["historyKey"] = hist_key
                merged["isCustom"] = uid not in ("mchose_v9_pro", "attack_shark_x3", "ajazz_ak820_max")
                self.history.record(hist_key, merged.get("percent"), merged.get("charging", False), merged.get("connected", False))
                merged["batteryStats"] = self.history.get_analytics(
                    hist_key, merged.get("percent"), merged.get("charging", False), merged.get("connected", False)
                )
                merged["trayIcon"] = render_tray_sticker_data_url(
                    merged["kind"],
                    merged.get("percent"),
                    merged.get("charging", False),
                    merged.get("connected", False),
                    low_threshold=dev_thresh,
                    color_by_level=color_by_level,
                )
                result.append(merged)
            else:
                # Обычное USB / радиоканальное устройство: проверяем реальное наличие в USB
                present = (
                    (vid, pid) in scanned_vidpids
                    or uid in scanned_ids
                    or (vid in ("", "0000") and pid in ("", "0000"))
                )
                saved_batt = cache.get(uid)
                pct = saved_batt.get("percent") if isinstance(saved_batt, dict) else None
                kind = udev.get("kind") or "mouse"
                self.history.record(hist_key, pct, False, present)
                result.append({
                    "id": uid,
                    "name": udev.get("name") or "Устройство",
                    "shortName": udev.get("shortName") or udev.get("name") or "Устройство",
                    "kind": kind,
                    "brand": udev.get("brand") or "",
                    "vid": vid or "0000",
                    "pid": pid or "0000",
                    "image": udev.get("image") or "./assets/attack_shark_x3.png",
                    "tint": "white",
                    "lowThreshold": udev.get("lowThreshold"),
                    "linkedTo": linked_to,
                    "historyKey": hist_key,
                    "donglePresent": present,
                    "connected": present,
                    "sleeping": not present and pct is not None,
                    "percent": pct,
                    "charging": False,
                    "lastUpdated": None,
                    "extra": {},
                    "isCustom": True,
                    "batteryStats": self.history.get_analytics(hist_key, pct, False, present),
                    "trayIcon": render_tray_sticker_data_url(
                        kind, pct, False, present, low_threshold=dev_thresh, color_by_level=color_by_level
                    ),
                })
        if config_dirty:
            self._save_config()
        self.history.save()
        return result

    def _collect_native_extra_items(self) -> list:
        items = list(self._extra_states.values())
        shark_state = self.shark.get_state().to_dict()
        if shark_state.get("donglePresent"):
            items.append(shark_state)
        return items

    def _refresh_discovered(self):
        scanned = scan_connected_hid_devices(
            native_extra_items=self._collect_native_extra_items(),
            bt_items=self._bt_states,
        )
        self._discovered_devices = scanned
        cur_ids = {d["id"]: d for d in scanned}
        first_run = self._seen_plugged_ids is None
        added_ids = {d.get("id") for d in self.config.get("userDevices", [])}
        added_vp = {((d.get("vid") or "").upper(), (d.get("pid") or "").upper()) for d in self.config.get("userDevices", []) if d.get("vid") and d.get("pid")}
        ignored = set(self.config.get("ignoredDeviceIds") or [])

        if first_run:
            self._seen_plugged_ids = set(cur_ids.keys())
            new_plugs = [
                d for did, d in cur_ids.items()
                if did not in added_ids and did not in ignored and (d.get("vid"), d.get("pid")) not in added_vp
            ] if not added_ids else []
        else:
            new_plugs = [
                d for did, d in cur_ids.items()
                if did not in self._seen_plugged_ids and did not in added_ids and did not in ignored and (d.get("vid"), d.get("pid")) not in added_vp
            ]
            self._seen_plugged_ids = set(cur_ids.keys())

        if new_plugs:
            auto_add = bool(self.config.get("autoDiscoverAdd", True))
            if auto_add:
                added_names = []
                user_devs = self.config.setdefault("userDevices", [])
                for item in new_plugs[:4]:
                    vp = ((item.get("vid") or "").upper(), (item.get("pid") or "").upper())
                    defaults = {
                        "headset": "./assets/mchose_v9_pro.png",
                        "mouse": "./assets/attack_shark_x3.png",
                        "keyboard": "./assets/ajazz_ak820_max.png",
                        "gamepad": "./assets/attack_shark_x3.png",
                    }
                    res_model_id = (item.get("extra") or {}).get("resolvedModelId")
                    entry = {
                        "id": item["id"],
                        "name": item["name"],
                        "shortName": item["name"],
                        "brand": item.get("brand") or "",
                        "kind": item.get("kind") or "headset",
                        "vid": vp[0],
                        "pid": vp[1],
                        "image": BUILTIN_ASSETS_BY_VIDPID.get(vp) or defaults.get(item.get("kind"), "./assets/mchose_v9_pro.png"),
                    }
                    if res_model_id:
                        entry["resolvedModelId"] = res_model_id
                    if res_model_id == "attack_shark_x3":
                        entry["image"] = "./assets/attack_shark_x3.png"
                    user_devs.append(entry)
                    added_names.append(entry["name"])
                    is_placeholder = entry["name"] in ("Attack Shark (2.4 ГГц)", "Attack Shark (2.4 ГГц 8K)")
                    if vp not in BUILTIN_ASSETS_BY_VIDPID and res_model_id != "attack_shark_x3" and not is_placeholder:
                        self._photo_fetching.add(entry["id"])
                        threading.Thread(
                            target=self._async_fetch_device_photo,
                            args=(entry["id"], entry["name"], entry["kind"], vp[0], vp[1]),
                            daemon=True,
                        ).start()
                if added_names:
                    self._save_config()
                    self._send({
                        "type": "toast",
                        "title": "Plug & Play · DeviceHub",
                        "body": f"Авто-добавлено: {', '.join(added_names)}",
                    })
            else:
                first = new_plugs[0]
                self._send({
                    "type": "toast",
                    "title": "Новое устройство",
                    "body": f"Подключено: {first['name']} — можно добавить через «+»",
                })

    def _emit_state(self, include_audio=False):
        devices = self._build_device_list()
        self._update_battery_cache(devices)
        self._check_low_battery_alerts(devices)
        self._check_evening_reminder(devices)

        added_ids = {d.get("id") for d in devices}
        added_vp = {(d.get("vid"), d.get("pid")) for d in devices if d.get("vid") and d.get("pid")}
        unadded = [
            d for d in self._discovered_devices
            if d["id"] not in added_ids and (d["vid"], d["pid"]) not in added_vp
        ]

        payload = {
            "type": "state",
            "devices": devices,
            "discoveredDevices": unadded,
            "input": self.input_engine.get_state(),
            "config": self.config,
            "mouseSystem": self.sys_ctrl.get_mouse_settings(),
            "keyboardSystem": self.sys_ctrl.get_keyboard_settings(),
        }
        if include_audio:
            payload["audio"] = self.sys_ctrl.get_audio_state()
        self._send(payload)

    def _poll_extra_drivers(self):
        merged = {}
        for drv in (self.logitech, self.razer, self.steelseries, self.hyperx, self.compx, self.gamepad, self.ext_headsets):
            try:
                res = drv.poll()
                if isinstance(res, dict):
                    merged.update(res)
            except Exception:
                pass
        self._extra_states = merged

    def _poll_loop(self):
        while not self._stop.is_set():
            user_devs = self.config.get("userDevices", [])
            has_mchose = any(d.get("id") == "mchose_v9_pro" or (d.get("vid") == "291D" and d.get("pid") == "385D") for d in user_devs)
            has_ajazz = any(d.get("id") == "ajazz_ak820_max" or (d.get("vid") == "0C45" and d.get("pid") == "FEFC") for d in user_devs)

            if has_mchose or not user_devs:
                try:
                    self.mchose.poll()
                except Exception:
                    pass
            if has_ajazz or not user_devs:
                try:
                    self.ajazz.poll()
                except Exception:
                    pass

            self._poll_extra_drivers()
            try:
                self._bt_states = self.bt.poll()
            except Exception:
                pass
            try:
                self._refresh_discovered()
            except Exception:
                pass

            self._emit_state(include_audio=self._ui_visible)

            if not self._ui_visible and (time.monotonic() - self._last_trim_ts) > 60.0:
                self._last_trim_ts = time.monotonic()
                gc.collect()
                self._trim_working_set()

            interval = max(4, min(60, int(self.config.get("pollIntervalSec", 8))))
            self._poll_trigger.wait(timeout=interval)
            self._poll_trigger.clear()

    def _async_fetch_device_photo(self, dev_id: str, name: str, kind: str, vid: str, pid: str):
        try:
            fetched = auto_fetch_device_image(name, kind, vid, pid, USER_ASSETS_DIR)
            if not fetched:
                return
            for item in self.config.get("userDevices", []):
                if item.get("id") == dev_id:
                    item["image"] = fetched
                    break
            self._save_config()
            self._emit_state(include_audio=False)
        except Exception:
            pass

    def _handle_command(self, cmd: dict):
        action = cmd.get("action")

        if action == "poll_now":
            self._poll_trigger.set()

        elif action == "get_state":
            if not self._discovered_devices:
                try:
                    self._discovered_devices = scan_connected_hid_devices(
                        native_extra_items=self._collect_native_extra_items(),
                        bt_items=self._bt_states,
                    )
                except Exception:
                    pass
            self._emit_state(include_audio=True)

        elif action == "scan_devices":
            self._poll_extra_drivers()
            try:
                self._bt_states = self.bt.poll()
            except Exception:
                pass
            scanned = scan_connected_hid_devices(
                native_extra_items=self._collect_native_extra_items(),
                bt_items=self._bt_states,
            )
            self._discovered_devices = scanned
            self._send({"type": "scan_result", "devices": scanned})

        elif action == "get_diagnostics":
            try:
                text = collect_hid_diagnostics(bt_items=self._bt_states)
            except Exception as e:
                text = f"Error: {e}"
            self._send({"type": "diagnostics", "text": text})

        elif action == "add_device":
            dev = cmd.get("device") or {}
            if not dev.get("id") or not dev.get("name"):
                return
            img_data = dev.pop("imageDataUrl", None)
            auto_fetch = bool(dev.pop("autoFetchImage", False))
            need_bg_photo = False

            if img_data:
                try:
                    rel_path = save_custom_device_image(img_data, USER_ASSETS_DIR, auto_cutout=True)
                    dev["image"] = f"./{rel_path}"
                except Exception:
                    pass
            elif auto_fetch:
                vp = ((dev.get("vid") or "").upper(), (dev.get("pid") or "").upper())
                if vp in BUILTIN_ASSETS_BY_VIDPID:
                    dev["image"] = BUILTIN_ASSETS_BY_VIDPID[vp]
                else:
                    need_bg_photo = True

            if not dev.get("image"):
                defaults = {
                    "headset": "./assets/mchose_v9_pro.png",
                    "mouse": "./assets/attack_shark_x3.png",
                    "keyboard": "./assets/ajazz_ak820_max.png",
                }
                dev["image"] = defaults.get(dev.get("kind"), "./assets/attack_shark_x3.png")
            if not dev.get("shortName"):
                dev["shortName"] = dev["name"]

            user_devs = self.config.setdefault("userDevices", [])
            existing_idx = next((i for i, x in enumerate(user_devs) if x.get("id") == dev["id"]), None)
            if existing_idx is not None:
                user_devs[existing_idx].update(dev)
            else:
                user_devs.append(dev)
            ignored = list(self.config.get("ignoredDeviceIds") or [])
            if dev["id"] in ignored:
                self.config["ignoredDeviceIds"] = [x for x in ignored if x != dev["id"]]
            self._save_config()
            self._emit_state(include_audio=False)
            self._send({"type": "toast", "title": "DeviceHub", "body": f"Добавлено: {dev['name']}"})

            if need_bg_photo:
                threading.Thread(
                    target=self._async_fetch_device_photo,
                    args=(dev["id"], dev["name"], dev.get("kind", "mouse"), dev.get("vid", ""), dev.get("pid", "")),
                    daemon=True,
                ).start()

        elif action == "update_device":
            dev_id = cmd.get("id")
            patch = cmd.get("patch") or {}
            if (patch.get("name") or "").strip():
                patch["customRenamed"] = True
            img_data = patch.pop("imageDataUrl", None)
            if img_data:
                try:
                    rel_path = save_custom_device_image(img_data, USER_ASSETS_DIR, auto_cutout=True)
                    patch["image"] = f"./{rel_path}"
                except Exception:
                    pass
            for item in self.config.get("userDevices", []):
                if item.get("id") == dev_id:
                    item.update(patch)
                    break
            self._save_config()
            self._emit_state(include_audio=False)

        elif action == "remove_device":
            dev_id = cmd.get("id")
            user_devs = self.config.get("userDevices", [])
            self.config["userDevices"] = [d for d in user_devs if d.get("id") != dev_id]
            ignored = list(self.config.get("ignoredDeviceIds") or [])
            if dev_id and dev_id not in ignored:
                ignored.append(dev_id)
                self.config["ignoredDeviceIds"] = ignored[-40:]
            self._save_config()
            self._emit_state(include_audio=False)

        elif action == "set_config":
            patch = cmd.get("config", {})
            if isinstance(patch, dict):
                self.config.update(patch)
                self._save_config()
                self.input_engine.update_config(self.config)
                self._emit_state(include_audio=False)

        elif action == "set_audio":
            if "speakerVolume" in cmd:
                self.sys_ctrl.set_speaker_volume(cmd["speakerVolume"])
            if "speakerMuted" in cmd:
                self.sys_ctrl.set_speaker_mute(bool(cmd["speakerMuted"]))
            if "balance" in cmd:
                self.sys_ctrl.set_speaker_balance(cmd["balance"])
            if "micVolume" in cmd:
                self.sys_ctrl.set_mic_volume(cmd["micVolume"])
            if "micMuted" in cmd:
                self.sys_ctrl.set_mic_mute(bool(cmd["micMuted"]))
            if "gameChatBalance" in cmd:
                val = max(-100, min(100, int(cmd["gameChatBalance"])))
                self.config["gameChatBalance"] = val
                self.sys_ctrl.set_game_chat_balance(val)
            if "defaultPlaybackId" in cmd:
                res = self.sys_ctrl.set_default_playback_device(cmd["defaultPlaybackId"])
                if res.get("ok"):
                    self._send({"type": "toast", "title": "SoundSwitch · DeviceHub", "body": f"Вывод: {res.get('name', 'Аудиовывод')}"})
            if "muteOtherApps" in cmd:
                mute_bg = bool(cmd["muteOtherApps"])
                self.sys_ctrl.set_mute_other_apps(unmute_all=not mute_bg)
                self._send({"type": "toast", "title": "EarTrumpet · DeviceHub", "body": "Фоновые программы приглушены" if mute_bg else "Звук всем программам возвращён"})
            if cmd.get("sync"):
                self._emit_state(include_audio=True)

        elif action == "switch_playback":
            self._toggle_playback_device()

        elif action == "set_app_audio":
            self.sys_ctrl.set_app_session_volume(
                cmd.get("process", ""),
                volume=cmd.get("volume"),
                muted=cmd.get("muted"),
            )
            if cmd.get("sync"):
                self._emit_state(include_audio=True)

        elif action == "set_mouse_system":
            if "pointerSpeed" in cmd:
                self.sys_ctrl.set_mouse_speed(cmd["pointerSpeed"])
            if "enhancePointerPrecision" in cmd:
                self.sys_ctrl.set_mouse_precision(bool(cmd["enhancePointerPrecision"]))
            if "wheelScrollLines" in cmd:
                self.sys_ctrl.set_wheel_scroll_lines(cmd["wheelScrollLines"])
            if "doubleClickMs" in cmd:
                self.sys_ctrl.set_double_click_ms(cmd["doubleClickMs"])
            if "swapButtons" in cmd:
                self.sys_ctrl.set_swap_buttons(bool(cmd["swapButtons"]))
            if cmd.get("sync", True):
                self._emit_state(include_audio=False)

        elif action == "set_keyboard_system":
            if "repeatDelay" in cmd:
                self.sys_ctrl.set_keyboard_delay(cmd["repeatDelay"])
            if "repeatSpeed" in cmd:
                self.sys_ctrl.set_keyboard_speed(cmd["repeatSpeed"])
            if "accessibilityDisabled" in cmd:
                self.sys_ctrl.set_accessibility_keys_disabled(bool(cmd["accessibilityDisabled"]))
            if cmd.get("sync", True):
                self._emit_state(include_audio=False)

        elif action == "reset_counter_strafe":
            self.input_engine.reset_counter_strafe()
            self._send({"type": "input_live", "input": self.input_engine.get_state()})
            self._send({"type": "toast", "title": "DeviceHub", "body": "Статистика контрстрейфов сброшена"})

        elif action == "set_live_tester":
            self.input_engine.set_live_tester(bool(cmd.get("active", False)))
            self._send({"type": "input_live", "input": self.input_engine.get_state()})

        elif action == "set_ui_visible":
            self._ui_visible = bool(cmd.get("visible", True))
            if self._ui_visible:
                self._poll_trigger.set()
            else:
                gc.collect()
                self._trim_working_set()

        elif action == "clear_device_history":
            hk = str(cmd.get("historyKey") or cmd.get("id") or "")
            if hk:
                self.history.clear_device_history(hk)
                self._emit_state(include_audio=False)
                self._send({"type": "toast", "title": "DeviceHub", "body": "История заряда очищена"})

        elif action == "test_gamepad_vibration":
            ok = self.gamepad.vibrate(slot=0, duration_ms=260, intensity=0.5)
            self._send({
                "type": "toast",
                "title": "DeviceHub",
                "body": "Тест вибрации геймпада отправлен" if ok else "Подключённый XInput геймпад не найден",
            })

        elif action == "quit":
            self.history.save(force=True)
            self._stop.set()
            self._poll_trigger.set()

    def run(self):
        self.shark.start()
        self.input_engine.start()

        poll_thread = threading.Thread(target=self._poll_loop, name="BatteryPollLoop", daemon=True)
        poll_thread.start()

        try:
            for line in sys.stdin:
                line = line.strip()
                if not line:
                    continue
                try:
                    cmd = json.loads(line)
                    self._handle_command(cmd)
                except Exception as e:
                    self._send({"type": "error", "message": str(e)})
                if self._stop.is_set():
                    break
        except KeyboardInterrupt:
            pass
        finally:
            self.history.save(force=True)
            self._stop.set()
            self.shark.stop()
            self.input_engine.stop()


if __name__ == "__main__":
    DeviceHubDaemon().run()
