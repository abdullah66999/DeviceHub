# -*- coding: utf-8 -*-
"""
Модуль опроса беспроводных устройств по протоколам USB HID, Logitech HID++ 2.0 и Windows Bluetooth.
Поддерживает:
  1. MCHOSE V9 PRO (наушники, VID 291D / PID 385D)
  2. Attack Shark X3 (мышь, VID 1D57 / PID FA60)
  3. AJAZZ AK820MAX (клавиатура, VID 0C45 / PID FEFC)
  4. Logitech HID++ 2.0 (любые беспроводные мыши, клавиатуры и гарнитуры Logitech VID 046D)
  5. Системные Bluetooth-устройства Windows (через cfgmgr32 DEVPKEY_Bluetooth_Battery)
"""

import ctypes
from ctypes import wintypes
import hashlib
import threading
import time
import hid


class DeviceState:
    """Хранит актуальное состояние одного устройства (заряд, статус зарядки, связь)."""

    def __init__(self, device_id: str, name: str, kind: str, vid: int, pid: int):
        self.device_id = device_id
        self.name = name
        self.kind = kind
        self.vid = vid
        self.pid = pid
        self.dongle_present = False
        self.connected = False
        self.sleeping = False
        self.percent = None
        self.charging = False
        self.last_updated = 0.0
        self.extra = {}

    def to_dict(self) -> dict:
        return {
            "id": self.device_id,
            "name": self.name,
            "kind": self.kind,
            "vid": f"{self.vid:04X}",
            "pid": f"{self.pid:04X}",
            "donglePresent": self.dongle_present,
            "connected": self.connected,
            "sleeping": self.sleeping,
            "percent": self.percent,
            "charging": self.charging,
            "lastUpdated": int(self.last_updated * 1000) if self.last_updated else None,
            "extra": self.extra,
        }


class MchoseV9ProDriver:
    """
    Драйвер опроса батареи наушников MCHOSE V9 PRO (291D:385D).
    Запрос по HID (Usage Page FF90, 64 байта): 55 65 01 00 ...
    Ответ: 55 65 LL SS ..., где LL = процент (0..100), SS = статус (0x00 зарядка, 0x02 батарея, 0x1A выкл).
    """

    VID = 0x291D
    PID = 0x385D

    def __init__(self):
        self.state = DeviceState("mchose_v9_pro", "MCHOSE V9 Pro", "headset", self.VID, self.PID)

    def poll(self) -> DeviceState:
        devs = [d for d in hid.enumerate(self.VID, self.PID) if d["usage_page"] >= 0xFF00]
        self.state.dongle_present = len(devs) > 0
        if not devs:
            self.state.connected = False
            self.state.sleeping = False
            return self.state

        # Приоритет — интерфейс FF90, именно его использует M HUB
        devs.sort(key=lambda d: d["usage_page"] != 0xFF90)
        req = bytes([0x55, 0x65, 0x01] + [0] * 61)

        for d in devs:
            # FF22 — feature-only интерфейс, чтение с него даёт ошибку
            if d["usage_page"] == 0xFF22:
                continue
            h = hid.device()
            try:
                h.open_path(d["path"])
                h.set_nonblocking(True)
                # Очищаем старые пакеты из буфера
                while h.read(64):
                    pass
                h.write(req)
                deadline = time.monotonic() + 0.9
                while time.monotonic() < deadline:
                    r = h.read(64)
                    if r and len(r) >= 4 and r[0] == 0x55 and r[1] == 0x65 and r[2] <= 100:
                        pct = int(r[2])
                        st = int(r[3])
                        if st == 0x1A:
                            # Наушники выключены
                            self.state.connected = False
                            self.state.sleeping = True
                            self.state.charging = False
                        else:
                            self.state.connected = True
                            self.state.sleeping = False
                            self.state.percent = pct
                            self.state.charging = (st == 0x00)
                            self.state.last_updated = time.time()
                            self.state.extra["statusByte"] = f"0x{st:02X}"
                        return self.state
                    time.sleep(0.02)
            except Exception:
                pass
            finally:
                try:
                    h.close()
                except Exception:
                    pass

        # Если донгл подключён, но ответа нет — наушники выключены или вне зоны действия
        self.state.connected = False
        self.state.sleeping = self.state.percent is not None
        self.state.charging = False
        return self.state


# Общий 2.4 ГГц ресивер Beken (1D57:FA60 / 1D57:FA65) используется десятками мышек Attack Shark и Delux.
# Точную модель определяет байт r[1] в входном HID-пакете 03 <MM> ... (по спеке OpenMouse / AttackShark PROTOCOL).
ATTACK_SHARK_MODEL_MAP = {
    0x55: ("attack_shark_x11", "Attack Shark X11", "Attack Shark", False),
    0x07: ("attack_shark_x11_se", "Attack Shark X11 SE", "Attack Shark", False),
    0xBE: ("attack_shark_x11_pro", "Attack Shark X11 Pro", "Attack Shark", False),
    0x10: ("attack_shark_x3", "Attack Shark X3", "Attack Shark", True),
    0x85: ("attack_shark_x6", "Attack Shark X6", "Attack Shark", True),
    0x4D: ("attack_shark_x3", "Attack Shark X3", "Attack Shark", False),
    0x4E: ("attack_shark_x3_max", "Attack Shark X3 Max", "Attack Shark", False),
    0x01: ("attack_shark_x3_pro", "Attack Shark X3 Pro", "Attack Shark", False),
    0x24: ("attack_shark_v6", "Attack Shark V6", "Attack Shark", False),
    0xE5: ("attack_shark_v3_pro", "Attack Shark V3 Pro", "Attack Shark", False),
    0xEA: ("attack_shark_v3", "Attack Shark V3", "Attack Shark", False),
    0xB1: ("attack_shark_x1", "Attack Shark X1", "Attack Shark", False),
    0x02: ("attack_shark_x8_se", "Attack Shark X8 SE", "Attack Shark", False),
    0x06: ("attack_shark_x8_plus", "Attack Shark X8 Plus", "Attack Shark", False),
    0x08: ("attack_shark_x8_pro", "Attack Shark X8 Pro", "Attack Shark", False),
    0x04: ("attack_shark_g3", "Attack Shark G3", "Attack Shark", False),
    0x0E: ("attack_shark_g3_pro", "Attack Shark G3 Pro", "Attack Shark", False),
    0x20: ("delux_m600_pro", "Delux M600 Pro", "Delux", False),
    0x30: ("delux_m900_pro", "Delux M900 Pro", "Delux", False),
    0x3D: ("delux_m900_pro", "Delux M900 Pro", "Delux", False),
    0x47: ("io_nova_se", "IO Nova SE", "IO", False),
}


def decode_attack_shark_packet(r: list) -> dict:
    """Разбирает 5-байтовый HID-пакет 03 <MM> <EV> <ST> <NN> с донгла Beken 1D57:FA60 / FA65."""
    if not r or len(r) < 5 or int(r[0]) != 0x03:
        return {}
    model = int(r[1])
    info = ATTACK_SHARK_MODEL_MAP.get(model)
    out = {"modelByte": model, "modelHex": f"0x{model:02X}"}
    if info:
        out["slug"], out["name"], out["brand"], out["tenths"] = info
    else:
        out["tenths"] = False
    if int(r[2]) in (0x40, 0x41) and int(r[4]) <= 100:
        st = int(r[3])
        raw_val = int(r[4])
        is_tenths = bool(out["tenths"]) and raw_val <= 10
        out["hasBattery"] = True
        out["percent"] = min(100, raw_val * 10) if is_tenths else raw_val
        out["charging"] = (st == 0x03)
        out["stepPercent"] = 10 if out["tenths"] else 1
    else:
        out["hasBattery"] = False
    return out


class AttackSharkX3Driver:
    """
    Фоновый листенер для мышек Attack Shark / Delux на ресивере Beken (1D57:FA60 / FA65).
    Приёмник сам шлёт пакет статуса раз в ~2 секунды на интерфейс IF=2, Usage Page 000A:
      03 MM 40 ST NN
      - MM = точный байт модели (0x55 = X11, 0x10 = X3/R1, 0x85 = X6, 0x4E = X3 Max и т.д.)
      - ST = статус (0x01 батарея, 0x02 от кабеля, 0x03 заряжается)
      - NN = уровень заряда (% или десятки для 0x10/0x85)
    """

    VID = 0x1D57
    PID = 0xFA60
    PIDS = (0xFA60, 0xFA65)

    def __init__(self, on_update=None):
        self.state = DeviceState("attack_shark_x3", "Attack Shark (2.4 ГГц)", "mouse", self.VID, self.PID)
        self._on_update = on_update
        self._stop = threading.Event()
        self._lock = threading.Lock()
        self._thread = threading.Thread(target=self._run, name="AttackSharkListener", daemon=True)
        self._last_packet_mono = 0.0

    def start(self):
        self._thread.start()

    def stop(self):
        self._stop.set()

    def get_state(self) -> DeviceState:
        with self._lock:
            if self._last_packet_mono > 0 and (time.monotonic() - self._last_packet_mono) > 20.0:
                # Мышь не слала пакеты > 20 секунд (скорее всего, ушла в сон)
                self.state.connected = False
                self.state.sleeping = self.state.percent is not None
                self.state.charging = False
            return self.state

    def _find_path(self):
        for target_pid in self.PIDS:
            devs = [
                d for d in hid.enumerate(self.VID, target_pid)
                if d["interface_number"] == 2 and d["usage_page"] == 0x000A
            ]
            if devs:
                return devs[0]["path"], target_pid
        return None, self.PID

    def _run(self):
        while not self._stop.is_set():
            path, found_pid = self._find_path()
            with self._lock:
                self.state.pid = found_pid
                self.state.dongle_present = path is not None
                if not path:
                    self.state.connected = False
                    self.state.sleeping = False

            if not path:
                self._stop.wait(2.0)
                continue

            h = hid.device()
            try:
                h.open_path(path)
                h.set_nonblocking(True)
                while not self._stop.is_set():
                    try:
                        r = h.read(64)
                    except Exception:
                        break
                    decoded = decode_attack_shark_packet(r)
                    if decoded:
                        changed = False
                        with self._lock:
                            self.state.dongle_present = True
                            self.state.extra["modelByte"] = decoded["modelHex"]
                            if decoded.get("slug") and decoded.get("name"):
                                if self.state.name != decoded["name"]:
                                    changed = True
                                self.state.name = decoded["name"]
                                self.state.extra["resolvedModelId"] = decoded["slug"]
                                self.state.extra["resolvedBrand"] = decoded["brand"]
                            if decoded.get("hasBattery"):
                                pct = decoded["percent"]
                                charging = decoded["charging"]
                                if (
                                    self.state.percent != pct
                                    or self.state.charging != charging
                                    or not self.state.connected
                                ):
                                    changed = True
                                self.state.connected = True
                                self.state.sleeping = False
                                self.state.percent = pct
                                self.state.charging = charging
                                self.state.last_updated = time.time()
                                self.state.extra["stepPercent"] = decoded["stepPercent"]
                                self._last_packet_mono = time.monotonic()
                        if changed and self._on_update:
                            self._on_update()
                    time.sleep(0.1)
            except Exception:
                pass
            finally:
                try:
                    h.close()
                except Exception:
                    pass
            self._stop.wait(1.5)


class AjazzAk820MaxDriver:
    """
    Драйвер опроса батареи клавиатуры AJAZZ AK820MAX (Sonix 0C45:FEFC).
    Использует 3-пакетный протокол чтения информации устройства по интерфейсу IF=2 (Usage Page FF80):
      Пакет 1: 00 AA 10 18 00 ... -> ответ 55 10 18 00 ..., где [25] = заряд (%), [26] = 1/2 зарядка
      Пакет 2: 00 AA 10 18 18 ... -> продолжение передачи
      Пакет 3: 00 AA 10 08 30 00 00 01 ... -> корректное завершение транзакции (флаг last=1)
    """

    VID = 0x0C45
    PID = 0xFEFC

    def __init__(self):
        self.state = DeviceState("ajazz_ak820_max", "AJAZZ AK820 MAX", "keyboard", self.VID, self.PID)

    @staticmethod
    def _build_info_packets():
        packets = []
        for length, offset, last in [(24, 0, 0), (24, 24, 0), (8, 48, 1)]:
            buf = bytearray(33)
            buf[1:5] = [0xAA, 0x10, length, offset]
            buf[7] = last
            packets.append(bytes(buf))
        return packets

    @staticmethod
    def _ask(h, packet: bytes, timeout_s: float = 0.6):
        h.write(packet)
        deadline = time.monotonic() + timeout_s
        while time.monotonic() < deadline:
            r = h.read(64)
            if r and len(r) >= 5 and r[0] == 0x55 and r[1] == 0x10:
                return r
            time.sleep(0.015)
        return None

    def poll(self) -> DeviceState:
        devs = [
            d for d in hid.enumerate(self.VID, self.PID)
            if d["interface_number"] == 2 and d["usage_page"] == 0xFF80
        ]
        self.state.dongle_present = len(devs) > 0
        if not devs:
            self.state.connected = False
            self.state.sleeping = False
            return self.state

        h = hid.device()
        try:
            h.open_path(devs[0]["path"])
            h.set_nonblocking(True)
            while h.read(64):
                pass

            p1, p2, p3 = self._build_info_packets()
            # Делаем до 2 попыток — первая может разбудить 2.4 ГГц канал
            head = self._ask(h, p1, 0.7)
            if not head:
                # На случай зависшей предыдущей транзакции мягко закрываем её и повторяем запрос
                self._ask(h, p3, 0.25)
                head = self._ask(h, p1, 0.7)

            if head and len(head) > 26:
                # Обязательно дочитываем 2-ю и 3-ю части, чтобы контроллер закрыл транзакцию
                self._ask(h, p2, 0.4)
                self._ask(h, p3, 0.4)

                pct = int(head[25])
                charge_flag = int(head[26])
                if 1 <= pct <= 100:
                    self.state.connected = True
                    self.state.sleeping = False
                    self.state.percent = pct
                    self.state.charging = charge_flag in (1, 2)
                    self.state.last_updated = time.time()
                    self.state.extra["chargeFlag"] = charge_flag
                    return self.state

            # Если клавиатура в глубоком сне — не стираем последний известный процент
            self.state.connected = False
            self.state.sleeping = self.state.percent is not None
            self.state.charging = False
        except Exception:
            self.state.connected = False
            self.state.sleeping = self.state.percent is not None
        finally:
            try:
                h.close()
            except Exception:
                pass

        return self.state


def _infer_kind_from_text(name: str, dev_class: str = "") -> str:
    low = (name or "").lower()
    cls = (dev_class or "").lower()
    if any(w in low for w in ("dualsense", "dualshock", "xbox", "gamepad", "controller", "8bitdo", "joy-con", "flydigi", "vader", "direwolf", "apex 3", "apex 4", "dune fox")):
        return "gamepad"
    if any(w in low for w in ("headset", "headphone", "airpods", "buds", "g435", "g733", "pro x", "cloud", "barracuda", "arctis", "nova", "blackshark", "audio", "ear")):
        if "superlight" not in low and "mouse" not in low and "viper" not in low:
            return "headset"
    if any(w in low for w in ("keyboard", "kbd", "g915", "g715", "mx keys", "keychron", "ak820", "wooting")):
        return "keyboard"
    if any(w in low for w in ("mouse", "superlight", "viper", "g305", "g502", "g703", "mx master", "mx anywhere", "deathadder", "aerox", "vxe")):
        return "mouse"
    if "audio" in cls or "media" in cls:
        return "headset"
    if "keyboard" in cls:
        return "keyboard"
    return "mouse"


class LogitechHidppDriver:
    """
    Универсальный драйвер батареи для беспроводных устройств Logitech (VID 046D) по протоколу HID++ 2.0.
    Поддерживает Lightspeed / Unifying / Bolt ресиверы и прямое подключение:
      - Определяет реальное название модели через feature 0x0005 (DeviceNameType)
      - Читает заряд через feature 0x1004 (UnifiedBattery), 0x1000 (BatteryStatus) или 0x1001 (BatteryVoltage)
    """

    VID = 0x046D

    def __init__(self):
        self._cache = {}  # key -> DeviceState dict

    @staticmethod
    def _hidpp_xfer(h, report_id: int, dev_idx: int, feat_idx: int, func_sw: int, params: bytes = b"", timeout_s: float = 0.25):
        size = 20 if report_id == 0x11 else 7
        buf = bytearray(size)
        buf[0] = report_id
        buf[1] = dev_idx
        buf[2] = feat_idx
        buf[3] = func_sw
        if params:
            n = min(len(params), size - 4)
            buf[4:4 + n] = params[:n]
        try:
            h.write(bytes(buf))
        except Exception:
            return None

        deadline = time.monotonic() + timeout_s
        while time.monotonic() < deadline:
            r = h.read(64)
            if r and len(r) >= 7 and r[0] in (0x10, 0x11) and r[1] == dev_idx:
                # 0x8F / 0xFF — ошибка HID++ (например, устройство спит или фича не найдена)
                if r[2] == 0xFF or (r[0] == 0x11 and r[2] == 0x8F):
                    return None
                if r[2] == feat_idx and (r[3] & 0xF0) == (func_sw & 0xF0):
                    return r
            time.sleep(0.01)
        return None

    def _get_feature_index(self, h, dev_idx: int, feat_id: int) -> int:
        sw = 0x0A
        hi, lo = (feat_id >> 8) & 0xFF, feat_id & 0xFF
        r = self._hidpp_xfer(h, 0x11, dev_idx, 0x00, sw, bytes([hi, lo, 0x00]), 0.18)
        if not r:
            r = self._hidpp_xfer(h, 0x10, dev_idx, 0x00, sw, bytes([hi, lo, 0x00]), 0.18)
        if r and len(r) >= 5 and r[4] != 0:
            return int(r[4])
        return 0

    def _read_device_name(self, h, dev_idx: int, fallback: str) -> str:
        feat_name = self._get_feature_index(h, dev_idx, 0x0005)
        if not feat_name:
            return fallback
        r_len = self._hidpp_xfer(h, 0x11, dev_idx, feat_name, 0x0A, b"", 0.18)
        if not r_len or len(r_len) < 5:
            return fallback
        total_len = min(48, int(r_len[4]))
        if total_len <= 0:
            return fallback
        chunks = bytearray()
        offset = 0
        while offset < total_len:
            rc = self._hidpp_xfer(h, 0x11, dev_idx, feat_name, 0x1A, bytes([offset]), 0.18)
            if not rc or len(rc) <= 4:
                break
            chunks.extend(rc[4:])
            offset += max(1, len(rc) - 4)
        name = chunks[:total_len].split(b"\x00", 1)[0].decode("utf-8", errors="ignore").strip()
        if not name:
            return fallback
        return name if name.lower().startswith("logitech") else f"Logitech {name}"

    def _read_battery(self, h, dev_idx: int):
        # 1. UnifiedBattery (0x1004)
        f1004 = self._get_feature_index(h, dev_idx, 0x1004)
        if f1004:
            r = self._hidpp_xfer(h, 0x11, dev_idx, f1004, 0x1A, b"", 0.2)
            if r and len(r) >= 7:
                pct = int(r[4])
                flags = int(r[6])
                if 0 <= pct <= 100:
                    return pct, (flags in (1, 2, 3))

        # 2. BatteryStatus (0x1000)
        f1000 = self._get_feature_index(h, dev_idx, 0x1000)
        if f1000:
            r = self._hidpp_xfer(h, 0x11, dev_idx, f1000, 0x0A, b"", 0.2)
            if r and len(r) >= 7:
                pct = int(r[4])
                status = int(r[6])
                if 0 <= pct <= 100:
                    return pct, (status in (1, 2, 3))

        # 3. BatteryVoltage (0x1001) — грубая оценка по милливольтам Li-Ion
        f1001 = self._get_feature_index(h, dev_idx, 0x1001)
        if f1001:
            r = self._hidpp_xfer(h, 0x11, dev_idx, f1001, 0x0A, b"", 0.2)
            if r and len(r) >= 7:
                mv = (int(r[4]) << 8) | int(r[5])
                if 3200 <= mv <= 4300:
                    pct = max(0, min(100, int((mv - 3500) * 100 / 700)))
                    return pct, (int(r[6]) & 0x80) != 0

        return None, False

    def poll(self) -> dict:
        devs = [d for d in hid.enumerate(self.VID, 0) if d.get("usage_page") == 0xFF00]
        if not devs:
            return dict(self._cache)

        seen_pids = set()
        for d in devs:
            pid = int(d.get("product_id") or 0)
            if pid in seen_pids:
                continue
            seen_pids.add(pid)
            prod_str = (d.get("product_string") or "Logitech Device").strip()
            is_receiver = "receiver" in prod_str.lower() or "unifying" in prod_str.lower() or "bolt" in prod_str.lower()
            slots = [0x01, 0x02, 0x03, 0xFF] if is_receiver else [0xFF, 0x01]

            h = hid.device()
            try:
                h.open_path(d["path"])
                h.set_nonblocking(True)
                while h.read(64):
                    pass

                for slot in slots:
                    pct, charging = self._read_battery(h, slot)
                    if pct is None:
                        continue
                    real_name = self._read_device_name(h, slot, prod_str)
                    dev_id = f"logitech_{pid:04x}_{slot:02x}"
                    kind = _infer_kind_from_text(real_name)
                    self._cache[dev_id] = {
                        "id": dev_id,
                        "name": real_name,
                        "kind": kind,
                        "vid": f"{self.VID:04X}",
                        "pid": f"{pid:04X}",
                        "donglePresent": True,
                        "connected": True,
                        "sleeping": False,
                        "percent": pct,
                        "charging": charging,
                        "lastUpdated": int(time.time() * 1000),
                        "extra": {"protocol": "HID++ 2.0"},
                    }
            except Exception:
                pass
            finally:
                try:
                    h.close()
                except Exception:
                    pass

        return dict(self._cache)


class _GUID(ctypes.Structure):
    _fields_ = [
        ("Data1", wintypes.DWORD),
        ("Data2", wintypes.WORD),
        ("Data3", wintypes.WORD),
        ("Data4", ctypes.c_ubyte * 8),
    ]


class _DEVPROPKEY(ctypes.Structure):
    _fields_ = [("fmtid", _GUID), ("pid", wintypes.ULONG)]


def _make_guid(d1, d2, d3, d4_hex):
    return _GUID(d1, d2, d3, (ctypes.c_ubyte * 8)(*bytes.fromhex(d4_hex)))


_KEY_BT_BATT = _DEVPROPKEY(_make_guid(0x104EA319, 0x6EE2, 0x4701, "BD478DDBF425BBE5"), 2)
_KEY_FRIENDLY = _DEVPROPKEY(_make_guid(0xA45C254E, 0xDF1C, 0x4EFD, "802067D146A850E0"), 14)
_KEY_NAME = _DEVPROPKEY(_make_guid(0xB725F130, 0x47EF, 0x101A, "A5F102608C9EEBAC"), 10)
_KEY_CLASS = _DEVPROPKEY(_make_guid(0xA45C254E, 0xDF1C, 0x4EFD, "802067D146A850E0"), 9)


class BluetoothBatteryScanner:
    """
    Читает заряд подключённых Bluetooth-устройств Windows через cfgmgr32.dll (без PowerShell и оверхеда).
    """

    def __init__(self):
        self._cfgmgr = getattr(ctypes, "windll", None) and ctypes.windll.cfgmgr32

    def _read_str_prop(self, devinst, key):
        prop_type = wintypes.ULONG(0)
        buf = ctypes.create_unicode_buffer(256)
        sz = wintypes.ULONG(512)
        if self._cfgmgr.CM_Get_DevNode_PropertyW(devinst, ctypes.byref(key), ctypes.byref(prop_type), buf, ctypes.byref(sz), 0) == 0:
            return buf.value.strip()
        return ""

    def poll(self) -> list:
        if not self._cfgmgr:
            return []
        try:
            buf_len = wintypes.ULONG(0)
            # CM_GETIDLIST_FILTER_PRESENT = 0x100
            if self._cfgmgr.CM_Get_Device_ID_List_SizeW(ctypes.byref(buf_len), None, 0x100) != 0 or buf_len.value == 0:
                return []
            buf = ctypes.create_unicode_buffer(buf_len.value)
            if self._cfgmgr.CM_Get_Device_ID_ListW(None, buf, buf_len.value, 0x100) != 0:
                return []
            raw = ctypes.wstring_at(buf, buf_len.value)
            dev_ids = [
                s for s in raw.split("\0")
                if s and ("BTHENUM" in s.upper() or "BTHLE\\" in s.upper() or "BTHLEDEVICE" in s.upper())
            ]

            by_name = {}
            for node_id in dev_ids:
                devinst = wintypes.DWORD(0)
                if self._cfgmgr.CM_Locate_DevNodeW(ctypes.byref(devinst), node_id, 0) != 0:
                    continue
                prop_type = wintypes.ULONG(0)
                val = ctypes.c_ubyte(0)
                sz = wintypes.ULONG(1)
                has_batt = self._cfgmgr.CM_Get_DevNode_PropertyW(
                    devinst, ctypes.byref(_KEY_BT_BATT), ctypes.byref(prop_type), ctypes.byref(val), ctypes.byref(sz), 0
                ) == 0
                pct = int(val.value) if (has_batt and 0 <= int(val.value) <= 100) else None

                dev_class = self._read_str_prop(devinst, _KEY_CLASS)
                # Если батарея не отдаётся, берём только реальную периферию (аудио/HID), а не системные службы
                if pct is None and dev_class.lower() not in ("audioendpoint", "media", "mouse", "keyboard", "hidclass", "xboxcomposite"):
                    continue

                name = self._read_str_prop(devinst, _KEY_FRIENDLY) or self._read_str_prop(devinst, _KEY_NAME)
                if not name:
                    continue
                low_name = name.lower()
                if any(skip in low_name for skip in (
                    "enumerator", "перечислитель", "adapter", "адаптер", "radio", "радио",
                    "personal area", "avrcp", "transport", "rfcomm", "microsoft bluetooth", "btle device"
                )):
                    continue
                short_hash = hashlib.md5(low_name.encode("utf-8")).hexdigest()[:8]
                prev = by_name.get(low_name)
                # Если у одного BT-устройства несколько узлов, приоритет отдаём тому, где есть заряд!
                if prev and prev.get("percent") is not None and pct is None:
                    continue
                by_name[low_name] = {
                    "id": f"bt_{short_hash}",
                    "name": name,
                    "kind": _infer_kind_from_text(name, dev_class),
                    "vid": "BTLE",
                    "pid": short_hash[:4].upper(),
                    "donglePresent": True,
                    "connected": True,
                    "sleeping": False,
                    "percent": pct,
                    "charging": False,
                    "lastUpdated": int(time.time() * 1000),
                    "extra": {"protocol": "Bluetooth"},
                }
            return list(by_name.values())
        except Exception:
            return []


class RazerHidDriver:
    """Драйвер батареи для беспроводных устройств Razer (VID 1532) по протоколу OpenRazer 90B."""

    VID = 0x1532

    def __init__(self):
        self._cache = {}

    @staticmethod
    def _razer_cmd(h, cmd_class: int, cmd_id: int, data_size: int = 2):
        # 90-байтный Razer USB report + report_id 0x00
        pkt = bytearray(91)
        pkt[0] = 0x00
        pkt[1] = 0x00  # status = new command
        pkt[2] = 0x1F  # transaction_id
        pkt[6] = data_size
        pkt[7] = cmd_class
        pkt[8] = cmd_id
        crc = 0
        for b in pkt[3:89]:
            crc ^= b
        pkt[89] = crc
        try:
            h.send_feature_report(bytes(pkt))
            time.sleep(0.03)
            resp = h.get_feature_report(0x00, 91)
            if resp and len(resp) >= 12 and resp[1] == 0x02:
                return resp
        except Exception:
            pass
        return None

    def poll(self) -> dict:
        devs = [d for d in hid.enumerate(self.VID, 0) if d.get("interface_number") in (0, 2, 3)]
        if not devs:
            return dict(self._cache)

        seen_pids = set()
        for d in devs:
            pid = int(d.get("product_id") or 0)
            if pid in seen_pids:
                continue
            h = hid.device()
            try:
                h.open_path(d["path"])
                r_bat = self._razer_cmd(h, 0x07, 0x80, 2)
                if not r_bat:
                    continue
                seen_pids.add(pid)
                raw_lvl = int(r_bat[10])
                pct = max(0, min(100, round(raw_lvl * 100 / 255)))
                r_chg = self._razer_cmd(h, 0x07, 0x84, 2)
                charging = bool(r_chg and r_chg[10] == 1)
                name = (d.get("product_string") or f"Razer ({pid:04X})").strip()
                dev_id = f"razer_{pid:04x}"
                self._cache[dev_id] = {
                    "id": dev_id,
                    "name": name if "razer" in name.lower() else f"Razer {name}",
                    "kind": _infer_kind_from_text(name),
                    "vid": f"{self.VID:04X}",
                    "pid": f"{pid:04X}",
                    "donglePresent": True,
                    "connected": True,
                    "sleeping": False,
                    "percent": pct,
                    "charging": charging,
                    "lastUpdated": int(time.time() * 1000),
                    "extra": {"protocol": "Razer HID"},
                }
            except Exception:
                pass
            finally:
                try:
                    h.close()
                except Exception:
                    pass
        return dict(self._cache)


class SteelSeriesHidDriver:
    """Драйвер батареи для гарнитур и мышек SteelSeries (VID 1038, Arctis / Nova)."""

    VID = 0x1038

    def __init__(self):
        self._cache = {}

    def poll(self) -> dict:
        devs = [d for d in hid.enumerate(self.VID, 0) if int(d.get("usage_page") or 0) >= 0xFF00]
        if not devs:
            return dict(self._cache)

        seen_pids = set()
        for d in devs:
            pid = int(d.get("product_id") or 0)
            if pid in seen_pids:
                continue
            h = hid.device()
            try:
                h.open_path(d["path"])
                h.set_nonblocking(True)
                while h.read(64):
                    pass
                for cmd in (bytes([0x06, 0x18] + [0] * 30), bytes([0x00, 0xB0] + [0] * 62)):
                    try:
                        h.write(cmd)
                        time.sleep(0.05)
                        r = h.read(64)
                        if r and len(r) >= 4:
                            val = int(r[2]) if r[0] == 0x06 else int(r[2])
                            pct = val * 25 if 0 <= val <= 4 else (val if 0 <= val <= 100 else None)
                            if pct is not None:
                                seen_pids.add(pid)
                                name = (d.get("product_string") or f"SteelSeries ({pid:04X})").strip()
                                dev_id = f"steelseries_{pid:04x}"
                                self._cache[dev_id] = {
                                    "id": dev_id,
                                    "name": name if "steelseries" in name.lower() else f"SteelSeries {name}",
                                    "kind": _infer_kind_from_text(name),
                                    "vid": f"{self.VID:04X}",
                                    "pid": f"{pid:04X}",
                                    "donglePresent": True,
                                    "connected": True,
                                    "sleeping": False,
                                    "percent": min(100, pct),
                                    "charging": len(r) >= 4 and r[3] == 1,
                                    "lastUpdated": int(time.time() * 1000),
                                    "extra": {"protocol": "SteelSeries HID"},
                                }
                                break
                    except Exception:
                        continue
            except Exception:
                pass
            finally:
                try:
                    h.close()
                except Exception:
                    pass
        return dict(self._cache)


class HyperXHidDriver:
    """Драйвер батареи для беспроводных гарнитур HyperX (VID 0951 / 03F0)."""

    VIDS = (0x0951, 0x03F0)

    def __init__(self):
        self._cache = {}

    def poll(self) -> dict:
        devs = [
            d for vid in self.VIDS for d in hid.enumerate(vid, 0)
            if int(d.get("usage_page") or 0) >= 0xFF00
        ]
        if not devs:
            return dict(self._cache)

        seen = set()
        for d in devs:
            vid = int(d.get("vendor_id") or 0)
            pid = int(d.get("product_id") or 0)
            if (vid, pid) in seen:
                continue
            h = hid.device()
            try:
                h.open_path(d["path"])
                h.set_nonblocking(True)
                while h.read(64):
                    pass
                for cmd in (bytes([0x21, 0xFF, 0x05] + [0] * 61), bytes([0x06, 0x00, 0x02] + [0] * 61)):
                    try:
                        h.write(cmd)
                        time.sleep(0.05)
                        r = h.read(64)
                        if r and len(r) >= 8:
                            cand = [int(x) for x in r[3:8] if 0 < int(x) <= 100]
                            if cand:
                                seen.add((vid, pid))
                                name = (d.get("product_string") or f"HyperX ({pid:04X})").strip()
                                dev_id = f"hyperx_{pid:04x}"
                                self._cache[dev_id] = {
                                    "id": dev_id,
                                    "name": name if "hyperx" in name.lower() else f"HyperX {name}",
                                    "kind": "headset",
                                    "vid": f"{vid:04X}",
                                    "pid": f"{pid:04X}",
                                    "donglePresent": True,
                                    "connected": True,
                                    "sleeping": False,
                                    "percent": cand[0],
                                    "charging": False,
                                    "lastUpdated": int(time.time() * 1000),
                                    "extra": {"protocol": "HyperX HID"},
                                }
                                break
                    except Exception:
                        continue
            except Exception:
                pass
            finally:
                try:
                    h.close()
                except Exception:
                    pass
        return dict(self._cache)


class Compx24GDriver:
    """Универсальный опрос 2.4 ГГц мышек на чипах Compx (VXE, VGN, Darmoshark, др. Attack Shark / MCHOSE)."""

    VIDS = (0x3554, 0x373B, 0x25A7, 0x1D57)

    def __init__(self):
        self._cache = {}

    def poll(self) -> dict:
        devs = [
            d for vid in self.VIDS for d in hid.enumerate(vid, 0)
            if not (vid == 0x1D57 and int(d.get("product_id") or 0) in (0xFA60, 0xFA65))
            and d.get("interface_number") == 2 and d.get("usage_page") == 0x000A
        ]
        if not devs:
            return dict(self._cache)

        for d in devs:
            vid = int(d.get("vendor_id") or 0)
            pid = int(d.get("product_id") or 0)
            h = hid.device()
            try:
                h.open_path(d["path"])
                h.set_nonblocking(True)
                deadline = time.monotonic() + 0.12
                while time.monotonic() < deadline:
                    r = h.read(64)
                    decoded = decode_attack_shark_packet(r)
                    if decoded.get("hasBattery"):
                        name = decoded.get("name") or (d.get("product_string") or f"Wireless Mouse ({pid:04X})").strip()
                        dev_id = f"custom_{vid:04x}_{pid:04x}"
                        extra = {"protocol": "2.4GHz HID", "modelByte": decoded["modelHex"]}
                        if decoded.get("slug"):
                            extra["resolvedModelId"] = decoded["slug"]
                            extra["resolvedBrand"] = decoded["brand"]
                        self._cache[dev_id] = {
                            "id": dev_id,
                            "name": name,
                            "kind": "mouse",
                            "vid": f"{vid:04X}",
                            "pid": f"{pid:04X}",
                            "donglePresent": True,
                            "connected": True,
                            "sleeping": False,
                            "percent": decoded["percent"],
                            "charging": decoded["charging"],
                            "lastUpdated": int(time.time() * 1000),
                            "extra": extra,
                        }
                        break
                    time.sleep(0.02)
            except Exception:
                pass
            finally:
                try:
                    h.close()
                except Exception:
                    pass
        return dict(self._cache)


class _XINPUT_BATTERY_INFORMATION(ctypes.Structure):
    _fields_ = [("BatteryType", ctypes.c_ubyte), ("BatteryLevel", ctypes.c_ubyte)]


class _XINPUT_VIBRATION(ctypes.Structure):
    _fields_ = [("wLeftMotorSpeed", wintypes.WORD), ("wRightMotorSpeed", wintypes.WORD)]


class GamepadDriver:
    """
    Читает заряд и статус зарядки геймпадов:
      - Sony DualSense / DualSense Edge (054C:0CE6, 054C:0DF2) и DualShock 4 (054C:05C4, 054C:09CC) по USB/BT
      - Xbox Wireless / Elite / Series контроллеры (через системный XInput xinput1_4.dll)
    """

    SONY_VID = 0x054C
    DUALSENSE_PIDS = {0x0CE6, 0x0DF2}
    DUALSHOCK_PIDS = {0x05C4, 0x09CC}
    FLYDIGI_VIDS = (0x04B4, 0x3669, 0x2F24)

    def __init__(self):
        self._cache = {}
        try:
            self._xinput = ctypes.windll.xinput1_4
        except Exception:
            self._xinput = None

    def _poll_sony(self):
        devs = hid.enumerate(self.SONY_VID, 0)
        seen = set()
        for d in devs:
            pid = int(d.get("product_id") or 0)
            if pid not in self.DUALSENSE_PIDS and pid not in self.DUALSHOCK_PIDS:
                continue
            if pid in seen:
                continue
            h = hid.device()
            try:
                h.open_path(d["path"])
                h.set_nonblocking(True)
                r = h.read(78)
                if not r:
                    continue
                seen.add(pid)
                is_ds = pid in self.DUALSENSE_PIDS
                if is_ds:
                    # USB (report 0x01, len 64): byte 53; BT (report 0x31, len 78): byte 54
                    b = r[54] if (r[0] == 0x31 and len(r) > 54) else (r[53] if len(r) > 53 else 0)
                    lvl = b & 0x0F
                    chg_state = (b >> 4) & 0x0F
                    pct = min(100, (lvl + 1) * 10) if lvl <= 9 else 100
                    charging = chg_state in (1, 2)
                    name = "Sony DualSense Edge" if pid == 0x0DF2 else "Sony DualSense"
                else:
                    # DualShock 4: USB byte 30, BT byte 32
                    b = r[32] if (r[0] == 0x11 and len(r) > 32) else (r[30] if len(r) > 30 else 0)
                    lvl = b & 0x0F
                    cable = bool(b & 0x10)
                    pct = min(100, (lvl * 10) if cable else ((lvl + 1) * 10))
                    charging = cable and pct < 100
                    name = "Sony DualShock 4"

                dev_id = f"sony_{pid:04x}"
                self._cache[dev_id] = {
                    "id": dev_id,
                    "name": name,
                    "kind": "gamepad",
                    "vid": f"{self.SONY_VID:04X}",
                    "pid": f"{pid:04X}",
                    "donglePresent": True,
                    "connected": True,
                    "sleeping": False,
                    "percent": pct,
                    "charging": charging,
                    "lastUpdated": int(time.time() * 1000),
                    "extra": {"protocol": "PlayStation HID"},
                }
            except Exception:
                pass
            finally:
                try:
                    h.close()
                except Exception:
                    pass

    def _poll_xbox(self):
        if not self._xinput:
            return
        # XINPUT_DEVTYPE_GAMEPAD = 0x01; BATTERY_TYPE_DISCONNECTED = 0x00, WIRED = 0x01
        level_map = {0: 10, 1: 30, 2: 65, 3: 95}
        for idx in range(4):
            info = _XINPUT_BATTERY_INFORMATION()
            try:
                res = self._xinput.XInputGetBatteryInformation(idx, 0x01, ctypes.byref(info))
            except Exception:
                continue
            if res != 0 or info.BatteryType == 0x00:
                continue
            if info.BatteryType == 0x01:
                pct, charging = 100, True
            else:
                pct, charging = level_map.get(int(info.BatteryLevel), 65), False
            dev_id = f"xbox_pad_{idx}"
            self._cache[dev_id] = {
                "id": dev_id,
                "name": "Xbox Wireless Controller" if idx == 0 else f"Xbox Controller #{idx + 1}",
                "kind": "gamepad",
                "vid": "045E",
                "pid": "0B12",
                "donglePresent": True,
                "connected": True,
                "sleeping": False,
                "percent": pct,
                "charging": charging,
                "lastUpdated": int(time.time() * 1000),
                "extra": {"protocol": "Xbox XInput"},
            }

    def _poll_flydigi(self):
        devs = [
            d for vid in self.FLYDIGI_VIDS for d in hid.enumerate(vid, 0)
            if int(d.get("usage_page") or 0) >= 0xFF00
        ]
        seen = set()
        for d in devs:
            vid = int(d.get("vendor_id") or 0)
            pid = int(d.get("product_id") or 0)
            if (vid, pid) in seen:
                continue
            h = hid.device()
            try:
                h.open_path(d["path"])
                h.set_nonblocking(True)
                while h.read(64):
                    pass
                # Запрос статуса через vendor HID канал Flydigi (Vader / Apex / Direwolf)
                for req in (bytes([0x00, 0xFE, 0x00] + [0] * 29), bytes([0x5A, 0xA5, 0x01] + [0] * 29)):
                    try:
                        h.write(req)
                        time.sleep(0.05)
                        r = h.read(64)
                        if r and len(r) >= 8:
                            pct = None
                            for idx in (4, 5, 6, 7):
                                if idx < len(r) and 1 <= int(r[idx]) <= 100 and r[0] in (0xFE, 0x5A, 0xAA, 0x04):
                                    pct = int(r[idx])
                                    break
                            if pct is not None:
                                seen.add((vid, pid))
                                raw_name = (d.get("product_string") or "").strip()
                                name = raw_name if "flydigi" in raw_name.lower() else (f"Flydigi {raw_name}" if raw_name else "Flydigi Controller")
                                dev_id = f"flydigi_{vid:04x}_{pid:04x}"
                                self._cache[dev_id] = {
                                    "id": dev_id,
                                    "name": name,
                                    "kind": "gamepad",
                                    "vid": f"{vid:04X}",
                                    "pid": f"{pid:04X}",
                                    "donglePresent": True,
                                    "connected": True,
                                    "sleeping": False,
                                    "percent": pct,
                                    "charging": False,
                                    "lastUpdated": int(time.time() * 1000),
                                    "extra": {"protocol": "Flydigi HID"},
                                }
                                break
                    except Exception:
                        continue
            except Exception:
                pass
            finally:
                try:
                    h.close()
                except Exception:
                    pass

    def poll(self) -> dict:
        self._poll_sony()
        self._poll_xbox()
        self._poll_flydigi()
        return dict(self._cache)

    def vibrate(self, slot: int = 0, duration_ms: int = 260, intensity: float = 0.45) -> bool:
        """Короткий вибро-отклик XInput геймпада (для теста или напоминания о разряде)."""
        if not self._xinput:
            return False
        spd = max(0, min(65535, int(65535 * float(intensity))))
        vib_on = _XINPUT_VIBRATION(spd, spd)
        vib_off = _XINPUT_VIBRATION(0, 0)
        try:
            idx = max(0, min(3, int(slot)))
            if self._xinput.XInputSetState(idx, ctypes.byref(vib_on)) != 0:
                return False
            def _stop():
                try:
                    self._xinput.XInputSetState(idx, ctypes.byref(vib_off))
                except Exception:
                    pass
            t = threading.Timer(max(0.08, min(1.5, duration_ms / 1000.0)), _stop)
            t.daemon = True
            t.start()
            return True
        except Exception:
            return False


class ExtendedHeadsetsDriver:
    """
    Дополнительные проверенные протоколы гарнитур по открытым спецификациям HeadsetControl / BatteryHub:
      - Corsair Void / HS70 / HS80 / Virtuoso (VID 1B1C: запрос C9 64)
      - MCHOSE X9 (3837:6045) и FIFINE HT6 (3142:00C3): отчёт 55 65 01 на 0xFF90
      - Sony PULSE 3D (054C:0D5E): чтение пакета статуса с IF=3
    """

    CORSAIR_PIDS = {
        0x0A4F, 0x0A14, 0x0A16, 0x0A17, 0x0A1A, 0x0A1D, 0x0A2B, 0x0A38,
        0x0A51, 0x0A52, 0x0A55, 0x0A56, 0x0A75, 0x1B1C, 0x1B23, 0x1B27, 0x1B29, 0x1B2A,
    }

    def __init__(self):
        self._cache = {}

    def _poll_corsair(self):
        devs = [d for d in hid.enumerate(0x1B1C, 0) if int(d.get("product_id") or 0) in self.CORSAIR_PIDS]
        seen = set()
        for d in devs:
            pid = int(d.get("product_id") or 0)
            if pid in seen:
                continue
            h = hid.device()
            try:
                h.open_path(d["path"])
                h.set_nonblocking(True)
                while h.read(64):
                    pass
                h.write(bytes([0xC9, 0x64]))
                time.sleep(0.06)
                r = h.read(16)
                if r and len(r) >= 4 and r[2] <= 100:
                    seen.add(pid)
                    pct = int(r[2])
                    chg = len(r) >= 5 and int(r[4]) in (0, 2, 4, 5) and pct > 0 and int(r[4]) == 2
                    name = (d.get("product_string") or f"Corsair Headset ({pid:04X})").strip()
                    did = f"corsair_{pid:04x}"
                    self._cache[did] = {
                        "id": did,
                        "name": name if "corsair" in name.lower() else f"Corsair {name}",
                        "kind": "headset",
                        "vid": "1B1C",
                        "pid": f"{pid:04X}",
                        "donglePresent": True,
                        "connected": pct > 0,
                        "sleeping": pct == 0,
                        "percent": pct if pct > 0 else None,
                        "charging": chg,
                        "lastUpdated": int(time.time() * 1000),
                        "extra": {"protocol": "Corsair HID"},
                    }
            except Exception:
                pass
            finally:
                try:
                    h.close()
                except Exception:
                    pass

    def _poll_mchose_and_fifine(self):
        targets = (
            (0x3837, 0x6045, "mchose_x9", "MCHOSE X9"),
            (0x3142, 0x00C3, "fifine_ht6", "FIFINE HT6 Wireless"),
        )
        for vid, pid, did, label in targets:
            devs = [d for d in hid.enumerate(vid, pid) if int(d.get("usage_page") or 0) == 0xFF90]
            if not devs:
                continue
            h = hid.device()
            try:
                h.open_path(devs[0]["path"])
                h.set_nonblocking(True)
                while h.read(64):
                    pass
                h.write(bytes([0x55, 0x65, 0x01] + [0] * 61))
                time.sleep(0.08)
                r = h.read(64)
                if r and len(r) >= 4 and r[0] == 0x55 and r[1] == 0x65 and r[2] <= 100:
                    pct = int(r[2])
                    st = int(r[3])
                    off = (did == "mchose_x9" and st == 0x1A) or (did == "fifine_ht6" and st == 0x00 and pct == 0)
                    self._cache[did] = {
                        "id": did,
                        "name": label,
                        "kind": "headset",
                        "vid": f"{vid:04X}",
                        "pid": f"{pid:04X}",
                        "donglePresent": True,
                        "connected": not off,
                        "sleeping": off,
                        "percent": None if off else pct,
                        "charging": (st == 0x00 and not off),
                        "lastUpdated": int(time.time() * 1000),
                        "extra": {"protocol": "2.4GHz HID"},
                    }
            except Exception:
                pass
            finally:
                try:
                    h.close()
                except Exception:
                    pass

    def poll(self) -> dict:
        self._poll_corsair()
        self._poll_mchose_and_fifine()
        return dict(self._cache)
