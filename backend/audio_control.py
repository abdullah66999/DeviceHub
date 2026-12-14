# -*- coding: utf-8 -*-
"""
Оптимизированный модуль системного управления Windows (Core Audio + Win32).
Изменение громкости работает мгновенно без повторного сканирования всех аудиосессий.
"""

import ctypes
import winreg
import comtypes
from ctypes import wintypes
from comtypes import CLSCTX_ALL, COMMETHOD, GUID, HRESULT
from pycaw.pycaw import AudioUtilities, IAudioEndpointVolume, ISimpleAudioVolume, EDataFlow, ERole

# Игнорируем служебные фоновые процессы в микшере, чтобы не захламлять интерфейс
IGNORED_AUDIO_PROCS = {
    "electron.exe",
    "devicehub.exe",
    "antigravity.exe",
    "mchose hub.exe",
    "mchose hub watcher.exe",
    "audiodg.exe",
    "shellexperiencehost.exe",
    "searchhost.exe",
    "systemsettings.exe",
}

# COM-интерфейс Windows IPolicyConfig (аналог SoundSwitch) для мгновенного переключения вывода звука
CLSID_POLICY_CONFIG = GUID("{870af99c-171d-4f9e-af0d-e63df40c2bc9}")


class IPolicyConfig(comtypes.IUnknown):
    _iid_ = GUID("{f8679f50-850a-41cf-9c72-430f290290c8}")
    _methods_ = [
        COMMETHOD([], HRESULT, "GetMixFormat", (["in"], wintypes.LPCWSTR, "wszDeviceId"), (["in"], ctypes.c_void_p, "ppFormat")),
        COMMETHOD([], HRESULT, "GetDeviceFormat", (["in"], wintypes.LPCWSTR, "wszDeviceId"), (["in"], ctypes.c_int, "bDefault"), (["in"], ctypes.c_void_p, "ppFormat")),
        COMMETHOD([], HRESULT, "ResetDeviceFormat", (["in"], wintypes.LPCWSTR, "wszDeviceId")),
        COMMETHOD([], HRESULT, "SetDeviceFormat", (["in"], wintypes.LPCWSTR, "wszDeviceId"), (["in"], ctypes.c_void_p, "pEndpointFormat"), (["in"], ctypes.c_void_p, "mixFormat")),
        COMMETHOD([], HRESULT, "GetProcessingPeriod", (["in"], wintypes.LPCWSTR, "wszDeviceId"), (["in"], ctypes.c_int, "bDefault"), (["in"], ctypes.c_void_p, "pmftDefaultPeriod"), (["in"], ctypes.c_void_p, "pmftMinimumPeriod")),
        COMMETHOD([], HRESULT, "SetProcessingPeriod", (["in"], wintypes.LPCWSTR, "wszDeviceId"), (["in"], ctypes.c_void_p, "pmftPeriod")),
        COMMETHOD([], HRESULT, "GetShareMode", (["in"], wintypes.LPCWSTR, "wszDeviceId"), (["in"], ctypes.c_void_p, "pMode")),
        COMMETHOD([], HRESULT, "SetShareMode", (["in"], wintypes.LPCWSTR, "wszDeviceId"), (["in"], ctypes.c_void_p, "mode")),
        COMMETHOD([], HRESULT, "GetPropertyValue", (["in"], wintypes.LPCWSTR, "wszDeviceId"), (["in"], ctypes.c_void_p, "key"), (["in"], ctypes.c_void_p, "pv")),
        COMMETHOD([], HRESULT, "SetPropertyValue", (["in"], wintypes.LPCWSTR, "wszDeviceId"), (["in"], ctypes.c_void_p, "key"), (["in"], ctypes.c_void_p, "pv")),
        COMMETHOD([], HRESULT, "SetDefaultEndpoint", (["in"], wintypes.LPCWSTR, "wszDeviceId"), (["in"], ctypes.c_int, "role")),
        COMMETHOD([], HRESULT, "SetEndpointVisibility", (["in"], wintypes.LPCWSTR, "wszDeviceId"), (["in"], ctypes.c_int, "bVisible")),
    ]


def _find_endpoint(data_flow, keyword="MCHOSE"):
    try:
        enumerator = AudioUtilities.GetDeviceEnumerator()
        collection = enumerator.EnumAudioEndpoints(data_flow.value, 1)
        count = collection.GetCount()
        for i in range(count):
            dev = collection.Item(i)
            wrapped = AudioUtilities.CreateDevice(dev)
            name = wrapped.FriendlyName or ""
            if keyword.lower() in name.lower():
                return dev, name, True
    except Exception:
        pass

    try:
        enumerator = AudioUtilities.GetDeviceEnumerator()
        dev = enumerator.GetDefaultAudioEndpoint(data_flow.value, ERole.eMultimedia.value)
        wrapped = AudioUtilities.CreateDevice(dev)
        return dev, (wrapped.FriendlyName or "По умолчанию"), False
    except Exception:
        return None, "Не найдено", False


def _get_volume_interface(device):
    interface = device.Activate(IAudioEndpointVolume._iid_, CLSCTX_ALL, None)
    return ctypes.cast(interface, ctypes.POINTER(IAudioEndpointVolume))


class SystemControl:
    """Быстрое управление Windows Core Audio и Win32-настройками периферии."""

    def get_audio_state(self) -> dict:
        comtypes.CoInitialize()
        try:
            spk_dev, spk_name, spk_mchose = _find_endpoint(EDataFlow.eRender, "MCHOSE")
            mic_dev, mic_name, mic_mchose = _find_endpoint(EDataFlow.eCapture, "MCHOSE")

            spk_vol, spk_mute, balance = 50, False, 0
            if spk_dev:
                vol = _get_volume_interface(spk_dev)
                spk_vol = round(vol.GetMasterVolumeLevelScalar() * 100)
                spk_mute = bool(vol.GetMute())
                try:
                    if vol.GetChannelCount() >= 2:
                        left = vol.GetChannelVolumeLevelScalar(0)
                        right = vol.GetChannelVolumeLevelScalar(1)
                        peak = max(left, right, 0.001)
                        balance = round(((right - left) / peak) * 100)
                except Exception:
                    balance = 0

            mic_vol, mic_mute = 80, False
            if mic_dev:
                vol = _get_volume_interface(mic_dev)
                mic_vol = round(vol.GetMasterVolumeLevelScalar() * 100)
                mic_mute = bool(vol.GetMute())

            playback_devs, default_pb_id = self._list_playback_devices()

            return {
                "speakerVolume": spk_vol,
                "speakerMuted": spk_mute,
                "speakerName": spk_name,
                "speakerIsMchose": spk_mchose,
                "balance": balance,
                "micVolume": mic_vol,
                "micMuted": mic_mute,
                "micName": mic_name,
                "micIsMchose": mic_mchose,
                "playbackDevices": playback_devs,
                "defaultPlaybackId": default_pb_id,
                "sessions": self._list_audio_sessions(),
            }
        except Exception as e:
            return {
                "speakerVolume": 50,
                "speakerMuted": False,
                "speakerName": "Недоступно",
                "speakerIsMchose": False,
                "balance": 0,
                "micVolume": 80,
                "micMuted": False,
                "micName": "Недоступно",
                "micIsMchose": False,
                "playbackDevices": [],
                "defaultPlaybackId": None,
                "sessions": [],
                "error": str(e),
            }
        finally:
            comtypes.CoUninitialize()

    @staticmethod
    def _list_playback_devices() -> tuple:
        devices = []
        default_id = None
        try:
            enumerator = AudioUtilities.GetDeviceEnumerator()
            try:
                def_dev = enumerator.GetDefaultAudioEndpoint(EDataFlow.eRender.value, ERole.eMultimedia.value)
                default_id = def_dev.GetId()
            except Exception:
                default_id = None
            collection = enumerator.EnumAudioEndpoints(EDataFlow.eRender.value, 1)
            count = collection.GetCount()
            for i in range(count):
                dev = collection.Item(i)
                dev_id = dev.GetId()
                wrapped = AudioUtilities.CreateDevice(dev)
                name = (wrapped.FriendlyName or f"Вывод #{i + 1}").strip()
                devices.append({
                    "id": dev_id,
                    "name": name,
                    "isDefault": bool(default_id and dev_id == default_id),
                })
        except Exception:
            pass
        return devices, default_id

    def list_playback_devices(self) -> list:
        comtypes.CoInitialize()
        try:
            devs, _ = self._list_playback_devices()
            return devs
        finally:
            comtypes.CoUninitialize()

    def set_default_playback_device(self, device_id: str) -> dict:
        if not device_id:
            return {"ok": False, "error": "empty_id"}
        comtypes.CoInitialize()
        try:
            policy = comtypes.CoCreateInstance(CLSID_POLICY_CONFIG, interface=IPolicyConfig, clsctx=CLSCTX_ALL)
            for role in (ERole.eConsole.value, ERole.eMultimedia.value, ERole.eCommunications.value):
                policy.SetDefaultEndpoint(device_id, role)
            devs, _ = self._list_playback_devices()
            matched = next((d for d in devs if d["id"] == device_id), None)
            return {"ok": True, "id": device_id, "name": matched["name"] if matched else "Аудиовывод"}
        except Exception as e:
            return {"ok": False, "error": str(e)}
        finally:
            comtypes.CoUninitialize()

    def cycle_playback_device(self) -> dict:
        comtypes.CoInitialize()
        try:
            devs, def_id = self._list_playback_devices()
            if len(devs) < 2:
                return {"ok": False, "reason": "single_device", "devices": devs}
            cur_idx = next((i for i, d in enumerate(devs) if d["id"] == def_id), 0)
            nxt = devs[(cur_idx + 1) % len(devs)]
            policy = comtypes.CoCreateInstance(CLSID_POLICY_CONFIG, interface=IPolicyConfig, clsctx=CLSCTX_ALL)
            for role in (ERole.eConsole.value, ERole.eMultimedia.value, ERole.eCommunications.value):
                policy.SetDefaultEndpoint(nxt["id"], role)
            return {"ok": True, "id": nxt["id"], "name": nxt["name"]}
        except Exception as e:
            return {"ok": False, "error": str(e)}
        finally:
            comtypes.CoUninitialize()

    @staticmethod
    def _list_audio_sessions() -> list:
        result = []
        seen = set()
        try:
            for s in AudioUtilities.GetAllSessions():
                if not s.Process:
                    continue
                pname = s.Process.name()
                low = (pname or "").lower()
                if not low or low in seen or low in IGNORED_AUDIO_PROCS:
                    continue
                seen.add(low)
                simple = s._ctl.QueryInterface(ISimpleAudioVolume)
                result.append({
                    "process": pname,
                    "label": pname.replace(".exe", "").replace(".EXE", ""),
                    "volume": round(simple.GetMasterVolume() * 100),
                    "muted": bool(simple.GetMute()),
                })
        except Exception:
            pass
        result.sort(key=lambda x: x["label"].lower())
        return result[:12]

    def set_speaker_volume(self, percent: int):
        comtypes.CoInitialize()
        try:
            dev, _, _ = _find_endpoint(EDataFlow.eRender, "MCHOSE")
            if dev:
                _get_volume_interface(dev).SetMasterVolumeLevelScalar(
                    max(0, min(100, int(percent))) / 100.0, None
                )
        finally:
            comtypes.CoUninitialize()

    def set_speaker_mute(self, muted: bool):
        comtypes.CoInitialize()
        try:
            dev, _, _ = _find_endpoint(EDataFlow.eRender, "MCHOSE")
            if dev:
                _get_volume_interface(dev).SetMute(1 if muted else 0, None)
        finally:
            comtypes.CoUninitialize()

    def set_speaker_balance(self, balance: int):
        comtypes.CoInitialize()
        try:
            dev, _, _ = _find_endpoint(EDataFlow.eRender, "MCHOSE")
            if dev:
                vol = _get_volume_interface(dev)
                if vol.GetChannelCount() >= 2:
                    master = max(vol.GetMasterVolumeLevelScalar(), 0.01)
                    b = max(-100, min(100, int(balance)))
                    left = master * (1.0 if b <= 0 else (100 - b) / 100.0)
                    right = master * (1.0 if b >= 0 else (100 + b) / 100.0)
                    vol.SetChannelVolumeLevelScalar(0, max(0.0, min(1.0, left)), None)
                    vol.SetChannelVolumeLevelScalar(1, max(0.0, min(1.0, right)), None)
        finally:
            comtypes.CoUninitialize()

    def set_mic_volume(self, percent: int):
        comtypes.CoInitialize()
        try:
            dev, _, _ = _find_endpoint(EDataFlow.eCapture, "MCHOSE")
            if dev:
                _get_volume_interface(dev).SetMasterVolumeLevelScalar(
                    max(0, min(100, int(percent))) / 100.0, None
                )
        finally:
            comtypes.CoUninitialize()

    def set_mic_mute(self, muted: bool):
        comtypes.CoInitialize()
        try:
            dev, _, _ = _find_endpoint(EDataFlow.eCapture, "MCHOSE")
            if dev:
                _get_volume_interface(dev).SetMute(1 if muted else 0, None)
        finally:
            comtypes.CoUninitialize()

    def set_app_session_volume(self, process_name: str, volume=None, muted=None):
        comtypes.CoInitialize()
        try:
            target = (process_name or "").lower()
            for s in AudioUtilities.GetAllSessions():
                if s.Process and s.Process.name().lower() == target:
                    simple = s._ctl.QueryInterface(ISimpleAudioVolume)
                    if volume is not None:
                        simple.SetMasterVolume(max(0, min(100, int(volume))) / 100.0, None)
                    if muted is not None:
                        simple.SetMute(1 if muted else 0, None)
        except Exception:
            pass
        finally:
            comtypes.CoUninitialize()

    def set_mute_other_apps(self, unmute_all: bool = False):
        """Приглушает фоновые программы (оставляя игры и голосовой чат), либо возвращает звук всем."""
        KEEP_PROCS = ("cs2.exe", "valorant", "r5apex", "dota2", "tslgame", "fc26", "fortnite", "gta5", "rustclient", "discord.exe", "telegram.exe", "ts3client", "teamspeak")
        comtypes.CoInitialize()
        try:
            for s in AudioUtilities.GetAllSessions():
                if not s.Process:
                    continue
                low = s.Process.name().lower()
                if low in IGNORED_AUDIO_PROCS:
                    continue
                simple = s._ctl.QueryInterface(ISimpleAudioVolume)
                if unmute_all:
                    simple.SetMute(0, None)
                elif not any(k in low for k in KEEP_PROCS):
                    simple.SetMute(1, None)
        except Exception:
            pass
        finally:
            comtypes.CoUninitialize()

    def set_game_chat_balance(self, balance: int):
        """
        Sonar-баланс Игра / Чат (-100 = только игра, 0 = поровну, +100 = только чат).
        Регулирует громкость игровых процессов против голосовых клиентов (Discord / Telegram / TS3).
        """
        GAME_PROCS = ("cs2.exe", "valorant", "r5apex", "dota2", "tslgame", "fc26", "fortnite", "gta5", "rustclient")
        CHAT_PROCS = ("discord.exe", "telegram.exe", "ts3client", "teamspeak", "skype")
        b = max(-100, min(100, int(balance)))
        game_vol = 1.0 if b <= 0 else max(0.05, (100 - b) / 100.0)
        chat_vol = 1.0 if b >= 0 else max(0.05, (100 + b) / 100.0)

        comtypes.CoInitialize()
        try:
            for s in AudioUtilities.GetAllSessions():
                if not s.Process:
                    continue
                low = s.Process.name().lower()
                simple = s._ctl.QueryInterface(ISimpleAudioVolume)
                if any(k in low for k in GAME_PROCS):
                    simple.SetMasterVolume(game_vol, None)
                elif any(k in low for k in CHAT_PROCS):
                    simple.SetMasterVolume(chat_vol, None)
        except Exception:
            pass
        finally:
            comtypes.CoUninitialize()

    # ---------------- ПАРАМЕТРЫ МЫШИ WINDOWS ----------------

    def get_mouse_settings(self) -> dict:
        user32 = ctypes.windll.user32
        speed = ctypes.c_int(10)
        user32.SystemParametersInfoW(0x0070, 0, ctypes.byref(speed), 0)
        params = (ctypes.c_int * 3)()
        user32.SystemParametersInfoW(0x0003, 0, params, 0)
        scroll_lines = ctypes.c_uint(3)
        user32.SystemParametersInfoW(0x0068, 0, ctypes.byref(scroll_lines), 0)
        dbl_ms = int(user32.GetDoubleClickTime())
        swapped = bool(user32.GetSystemMetrics(23))
        return {
            "pointerSpeed": int(speed.value),
            "enhancePointerPrecision": bool(params[2] != 0),
            "wheelScrollLines": int(scroll_lines.value),
            "doubleClickMs": dbl_ms,
            "swapButtons": swapped,
        }

    def set_mouse_speed(self, speed: int):
        val = max(1, min(20, int(speed)))
        ctypes.windll.user32.SystemParametersInfoW(0x0071, 0, ctypes.c_void_p(val), 3)

    def set_mouse_precision(self, enabled: bool):
        user32 = ctypes.windll.user32
        params = (ctypes.c_int * 3)()
        user32.SystemParametersInfoW(0x0003, 0, params, 0)
        params[0], params[1], params[2] = (6, 10, 1) if enabled else (0, 0, 0)
        user32.SystemParametersInfoW(0x0004, 0, params, 3)

    def set_wheel_scroll_lines(self, lines: int):
        val = max(1, min(20, int(lines)))
        ctypes.windll.user32.SystemParametersInfoW(0x0069, val, None, 3)

    def set_double_click_ms(self, ms: int):
        val = max(200, min(900, int(ms)))
        ctypes.windll.user32.SetDoubleClickTime(val)

    def set_swap_buttons(self, swap: bool):
        ctypes.windll.user32.SwapMouseButton(1 if swap else 0)

    # ---------------- ПАРАМЕТРЫ КЛАВИАТУРЫ WINDOWS ----------------

    def get_keyboard_settings(self) -> dict:
        user32 = ctypes.windll.user32
        delay = ctypes.c_int(1)
        speed = ctypes.c_uint(31)
        user32.SystemParametersInfoW(0x0016, 0, ctypes.byref(delay), 0)
        user32.SystemParametersInfoW(0x000A, 0, ctypes.byref(speed), 0)
        acc_disabled = self.get_accessibility_keys_disabled()
        return {
            "repeatDelay": int(delay.value),
            "repeatSpeed": int(speed.value),
            "accessibilityDisabled": acc_disabled,
        }

    @staticmethod
    def get_accessibility_keys_disabled() -> bool:
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Control Panel\Accessibility\StickyKeys", 0, winreg.KEY_READ) as k1:
                v1, _ = winreg.QueryValueEx(k1, "Flags")
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Control Panel\Accessibility\Keyboard Response", 0, winreg.KEY_READ) as k2:
                v2, _ = winreg.QueryValueEx(k2, "Flags")
            return str(v1) == "506" and str(v2) == "122"
        except Exception:
            return False

    @staticmethod
    def set_accessibility_keys_disabled(disabled: bool):
        targets = (
            (r"Control Panel\Accessibility\StickyKeys", "506" if disabled else "510"),
            (r"Control Panel\Accessibility\Keyboard Response", "122" if disabled else "126"),
            (r"Control Panel\Accessibility\ToggleKeys", "58" if disabled else "62"),
        )
        for path, val in targets:
            try:
                with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, path, 0, winreg.KEY_SET_VALUE) as k:
                    winreg.SetValueEx(k, "Flags", 0, winreg.REG_SZ, val)
            except Exception:
                pass

    def set_keyboard_delay(self, delay: int):
        val = max(0, min(3, int(delay)))
        ctypes.windll.user32.SystemParametersInfoW(0x0017, val, None, 3)

    def set_keyboard_speed(self, speed: int):
        val = max(0, min(31, int(speed)))
        ctypes.windll.user32.SystemParametersInfoW(0x000B, val, None, 3)
