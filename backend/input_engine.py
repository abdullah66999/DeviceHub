# -*- coding: utf-8 -*-
"""
Расширенный движок ввода уровня Logitech G HUB / Wooting Wootility / Razer Synapse:
  - Snap Tap / SOCD (3 режима: last / neutral / first + микро-джиттер)
  - G HUB Sniper Shift (снижение скорости указателя при удержании клавиши-снайпера)
  - G HUB KeyControl: Caps Lock -> F13 (Push-to-Talk без КАПСа), Правый Alt -> Mute микрофона
  - Game Mode: блокировка Win, Caps Lock, Alt+Tab, Alt+F4
  - Авто-профили для игр (CS2 / Valorant / Apex)
"""

import ctypes
from ctypes import wintypes
import os
import random
import threading
import time
import psutil

WH_KEYBOARD_LL = 13
WM_KEYDOWN = 0x0100
WM_KEYUP = 0x0101
WM_SYSKEYDOWN = 0x0104
WM_SYSKEYUP = 0x0105
WM_QUIT = 0x0012

INPUT_KEYBOARD = 1
KEYEVENTF_KEYUP = 0x0002
KEYEVENTF_SCANCODE = 0x0008
LLKHF_INJECTED = 0x00000010
LLKHF_ALTDOWN = 0x00000020
MAPVK_VK_TO_VSC = 0
SNAP_EXTRA_INFO = 0x534E4150  # 'SNAP'

VK_A = 0x41
VK_D = 0x44
VK_W = 0x57
VK_S = 0x53
VK_TAB = 0x09
VK_F4 = 0x73
VK_F9 = 0x78
VK_F10 = 0x79
VK_F13 = 0x7C
VK_LWIN = 0x5B
VK_RWIN = 0x5C
VK_CAPITAL = 0x14
VK_LCONTROL = 0xA2
VK_RCONTROL = 0xA3
VK_LSHIFT = 0xA0
VK_RSHIFT = 0xA1
VK_LMENU = 0xA4   # Left Alt
VK_RMENU = 0xA5   # Right Alt
VK_XBUTTON1 = 0x05

SNIPER_KEY_MAP = {
    "lalt": VK_LMENU,
    "capslock": VK_CAPITAL,
    "lshift": VK_LSHIFT,
    "lctrl": VK_LCONTROL,
}

ULONG_PTR = ctypes.c_uint64 if ctypes.sizeof(ctypes.c_void_p) == 8 else ctypes.c_uint32
LRESULT = ctypes.c_int64 if ctypes.sizeof(ctypes.c_void_p) == 8 else ctypes.c_int32


class KBDLLHOOKSTRUCT(ctypes.Structure):
    _fields_ = [
        ("vkCode", wintypes.DWORD),
        ("scanCode", wintypes.DWORD),
        ("flags", wintypes.DWORD),
        ("time", wintypes.DWORD),
        ("dwExtraInfo", ULONG_PTR),
    ]


class KEYBDINPUT(ctypes.Structure):
    _fields_ = [
        ("wVk", wintypes.WORD),
        ("wScan", wintypes.WORD),
        ("dwFlags", wintypes.DWORD),
        ("time", wintypes.DWORD),
        ("dwExtraInfo", ULONG_PTR),
    ]


class _INPUT_UNION(ctypes.Union):
    _fields_ = [("ki", KEYBDINPUT), ("_pad", ctypes.c_byte * 32)]


class INPUT(ctypes.Structure):
    _fields_ = [("type", wintypes.DWORD), ("u", _INPUT_UNION)]


HOOKPROC = ctypes.WINFUNCTYPE(LRESULT, ctypes.c_int, wintypes.WPARAM, wintypes.LPARAM)

user32 = ctypes.windll.user32
kernel32 = ctypes.windll.kernel32

user32.SetWindowsHookExW.argtypes = [ctypes.c_int, HOOKPROC, wintypes.HINSTANCE, wintypes.DWORD]
user32.SetWindowsHookExW.restype = wintypes.HHOOK
user32.CallNextHookEx.argtypes = [wintypes.HHOOK, ctypes.c_int, wintypes.WPARAM, wintypes.LPARAM]
user32.CallNextHookEx.restype = LRESULT
user32.UnhookWindowsHookEx.argtypes = [wintypes.HHOOK]
user32.UnhookWindowsHookEx.restype = wintypes.BOOL
user32.SendInput.argtypes = [wintypes.UINT, ctypes.POINTER(INPUT), ctypes.c_int]
user32.SendInput.restype = wintypes.UINT
user32.MapVirtualKeyW.argtypes = [wintypes.UINT, wintypes.UINT]
user32.MapVirtualKeyW.restype = wintypes.UINT
user32.PostThreadMessageW.argtypes = [wintypes.DWORD, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
user32.PostThreadMessageW.restype = wintypes.BOOL
user32.GetAsyncKeyState.argtypes = [ctypes.c_int]
user32.GetAsyncKeyState.restype = ctypes.c_short
user32.GetForegroundWindow.argtypes = []
user32.GetForegroundWindow.restype = wintypes.HWND
user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
user32.GetWindowThreadProcessId.restype = wintypes.DWORD

kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
kernel32.OpenProcess.restype = wintypes.HANDLE
kernel32.QueryFullProcessImageNameW.argtypes = [wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD)]
kernel32.QueryFullProcessImageNameW.restype = wintypes.BOOL
kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
kernel32.CloseHandle.restype = wintypes.BOOL

INGAME_SOCD_EXES = {
    "cs2.exe",
    "valorant-win64-shipping.exe",
    "r5apex.exe",
    "deadlock.exe",
    "overwatch.exe",
    "fortniteclient-win64-shipping.exe",
    "marvel-win64-shipping.exe",
    "rustclient.exe",
    "rainbowsix.exe",
    "rainbowsix_vulkan.exe",
    "tslgame.exe",
}


def _send_key(vk: int, key_up: bool):
    sc = user32.MapVirtualKeyW(vk, MAPVK_VK_TO_VSC)
    flags = (KEYEVENTF_SCANCODE if sc else 0) | (KEYEVENTF_KEYUP if key_up else 0)
    inp = INPUT()
    inp.type = INPUT_KEYBOARD
    inp.u.ki.wVk = vk
    inp.u.ki.wScan = sc
    inp.u.ki.dwFlags = flags
    inp.u.ki.time = 0
    inp.u.ki.dwExtraInfo = SNAP_EXTRA_INFO
    user32.SendInput(1, ctypes.byref(inp), ctypes.sizeof(INPUT))


def _send_key_sequence(events: list):
    """Атомарно отправляет пачку нажатий/отпусканий клавиатуры (гарантирует KEYUP строго до KEYDOWN)."""
    if not events:
        return
    arr = (INPUT * len(events))()
    for idx, (vk, key_up) in enumerate(events):
        sc = user32.MapVirtualKeyW(vk, MAPVK_VK_TO_VSC)
        flags = (KEYEVENTF_SCANCODE if sc else 0) | (KEYEVENTF_KEYUP if key_up else 0)
        arr[idx].type = INPUT_KEYBOARD
        arr[idx].u.ki.wVk = vk
        arr[idx].u.ki.wScan = sc
        arr[idx].u.ki.dwFlags = flags
        arr[idx].u.ki.time = 0
        arr[idx].u.ki.dwExtraInfo = SNAP_EXTRA_INFO
    user32.SendInput(len(events), arr, ctypes.sizeof(INPUT))


def _get_foreground_exe_name() -> str:
    """Быстро (< 0.05 мс) определяет exe-файл активного окна на переднем плане."""
    try:
        hwnd = user32.GetForegroundWindow()
        if not hwnd:
            return ""
        pid = wintypes.DWORD(0)
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        if not pid.value:
            return ""
        hp = kernel32.OpenProcess(0x1000, False, pid.value)  # PROCESS_QUERY_LIMITED_INFORMATION
        if not hp:
            return ""
        try:
            buf = ctypes.create_unicode_buffer(260)
            sz = wintypes.DWORD(260)
            if kernel32.QueryFullProcessImageNameW(hp, 0, buf, ctypes.byref(sz)):
                return os.path.basename(buf.value).lower()
        finally:
            kernel32.CloseHandle(hp)
    except Exception:
        pass
    return ""


def _set_win_mouse_speed(speed: int):
    val = max(1, min(20, int(speed)))
    user32.SystemParametersInfoW(0x0071, 0, ctypes.c_void_p(val), 0)


def _get_win_mouse_speed() -> int:
    s = ctypes.c_int(10)
    user32.SystemParametersInfoW(0x0070, 0, ctypes.byref(s), 0)
    return int(s.value)


class InputEngine:
    def __init__(self, on_state_change=None, on_cs2_change=None, on_mic_mute_toggle=None, on_output_switch_toggle=None):
        self._on_state_change = on_state_change
        self._on_cs2_change = on_cs2_change
        self._on_mic_mute_toggle = on_mic_mute_toggle
        self._on_output_switch_toggle = on_output_switch_toggle
        self._lock = threading.Lock()
        self._stop = threading.Event()

        # Snap Tap / SOCD
        self.snap_tap_enabled = False
        self.socd_mode = "last"
        self.snap_tap_ad = True
        self.snap_tap_ws = False
        self.socd_jitter_ms = 0
        self.socd_only_in_game = True
        self.counter_strafe_trainer = True
        self.live_tester_active = False

        # Game Mode & KeyControl
        self.block_win_key = False
        self.block_caps_lock = False
        self.block_alt_tab = False
        self.block_alt_f4 = False
        self.caps_to_f13 = False
        self.ralt_mute_mic = False

        # G HUB Sniper Shift (снижение скорости мыши при удержании клавиши)
        self.sniper_enabled = False
        self.sniper_key = "lalt"
        self.sniper_speed = 4
        self._sniper_held = False
        self._speed_before_sniper = 10

        # Авто-профиль игр (CS2 / Valorant / Apex)
        self.auto_cs2_profile = False
        self.cs2_running = False
        self.active_game = None
        self.auto_activated = False

        self.socd_triggers = 0
        self._phys_down = {VK_A: False, VK_D: False, VK_W: False, VK_S: False}
        self._sent_down = {VK_A: False, VK_D: False, VK_W: False, VK_S: False}
        self._last_up_ns = {VK_A: 0, VK_D: 0, VK_W: 0, VK_S: 0}
        self._overlap_pending = None
        self._cs_events = []
        self._cs_total = 0
        self._cs_ideal = 0
        self._cs_overlaps_ms = []
        self._cs_gaps_ms = []
        self._fg_cache_ns = 0
        self._fg_exe = ""

        self._hook_id = None
        self._hook_thread_id = None
        self._hook_proc_ref = None
        self._hook_thread = None
        self._cs2_thread = threading.Thread(target=self._watch_games, name="GameWatcher", daemon=True)

    def start(self):
        self._cs2_thread.start()
        self._ensure_hook_state()

    def stop(self):
        self._stop.set()
        if self._sniper_held:
            _set_win_mouse_speed(self._speed_before_sniper)
            self._sniper_held = False
        self._stop_hook()

    def is_snap_tap_active(self) -> bool:
        return self.snap_tap_enabled or (self.auto_cs2_profile and self.cs2_running)

    def _needs_hook(self) -> bool:
        return (
            self.is_snap_tap_active()
            or self.counter_strafe_trainer
            or self.live_tester_active
            or self.block_win_key
            or self.block_caps_lock
            or self.block_alt_tab
            or self.block_alt_f4
            or self.caps_to_f13
            or self.ralt_mute_mic
            or self.sniper_enabled
            or self.auto_cs2_profile
        )

    def _is_socd_window_allowed(self, now_ns: int) -> bool:
        """Разрешает SOCD в играх и во время проверки в окне DeviceHub, не мешая печати в чате."""
        if not self.is_snap_tap_active():
            return False
        if not self.socd_only_in_game or self.live_tester_active:
            return True
        if (now_ns - self._fg_cache_ns) > 200_000_000:
            self._fg_exe = _get_foreground_exe_name()
            self._fg_cache_ns = now_ns
        return self._fg_exe in INGAME_SOCD_EXES or self._fg_exe in ("devicehub.exe", "electron.exe")

    def reset_counter_strafe(self):
        with self._lock:
            self._cs_events.clear()
            self._cs_total = 0
            self._cs_ideal = 0
            self._cs_overlaps_ms.clear()
            self._cs_gaps_ms.clear()
            self._overlap_pending = None
            self.socd_triggers = 0

    def set_live_tester(self, active: bool):
        with self._lock:
            self.live_tester_active = bool(active)
        self._ensure_hook_state()

    def update_config(self, cfg: dict):
        with self._lock:
            for k, attr in [
                ("snapTapEnabled", "snap_tap_enabled"),
                ("snapTapAD", "snap_tap_ad"),
                ("snapTapWS", "snap_tap_ws"),
                ("socdOnlyInGame", "socd_only_in_game"),
                ("counterStrafeTrainer", "counter_strafe_trainer"),
                ("blockWinKey", "block_win_key"),
                ("blockCapsLock", "block_caps_lock"),
                ("blockAltTab", "block_alt_tab"),
                ("blockAltF4", "block_alt_f4"),
                ("capsToF13", "caps_to_f13"),
                ("raltMuteMic", "ralt_mute_mic"),
                ("sniperEnabled", "sniper_enabled"),
                ("autoCs2Profile", "auto_cs2_profile"),
            ]:
                if k in cfg:
                    setattr(self, attr, bool(cfg[k]))

            if "socdMode" in cfg and cfg["socdMode"] in ("last", "neutral", "first"):
                self.socd_mode = cfg["socdMode"]
            if "socdJitterMs" in cfg:
                self.socd_jitter_ms = max(0, min(15, int(cfg["socdJitterMs"])))
            if "sniperKey" in cfg and cfg["sniperKey"] in SNIPER_KEY_MAP:
                self.sniper_key = cfg["sniperKey"]
            if "sniperSpeed" in cfg:
                self.sniper_speed = max(1, min(10, int(cfg["sniperSpeed"])))

            self.auto_activated = bool(self.auto_cs2_profile and self.cs2_running and not self.snap_tap_enabled)
        self._ensure_hook_state()

    def get_state(self) -> dict:
        with self._lock:
            avg_ov = round(sum(self._cs_overlaps_ms) / len(self._cs_overlaps_ms), 1) if self._cs_overlaps_ms else 0.0
            avg_gap = round(sum(self._cs_gaps_ms) / len(self._cs_gaps_ms), 1) if self._cs_gaps_ms else 0.0
            ideal_pct = round((self._cs_ideal / self._cs_total) * 100) if self._cs_total > 0 else 0
            return {
                "snapTapEnabled": self.snap_tap_enabled,
                "snapTapActive": self.is_snap_tap_active(),
                "socdMode": self.socd_mode,
                "snapTapAD": self.snap_tap_ad,
                "snapTapWS": self.snap_tap_ws,
                "socdJitterMs": self.socd_jitter_ms,
                "socdOnlyInGame": self.socd_only_in_game,
                "counterStrafeTrainer": self.counter_strafe_trainer,
                "liveTesterActive": self.live_tester_active,
                "blockWinKey": self.block_win_key,
                "blockCapsLock": self.block_caps_lock,
                "blockAltTab": self.block_alt_tab,
                "blockAltF4": self.block_alt_f4,
                "capsToF13": self.caps_to_f13,
                "raltMuteMic": self.ralt_mute_mic,
                "sniperEnabled": self.sniper_enabled,
                "sniperHeld": self._sniper_held,
                "sniperKey": self.sniper_key,
                "sniperSpeed": self.sniper_speed,
                "autoCs2Profile": self.auto_cs2_profile,
                "cs2Running": self.cs2_running,
                "activeGame": self.active_game,
                "autoActivated": self.auto_activated,
                "socdTriggers": self.socd_triggers,
                "hookActive": self._hook_id is not None,
                "counterStrafe": {
                    "total": self._cs_total,
                    "ideal": self._cs_ideal,
                    "idealPct": ideal_pct,
                    "avgOverlapMs": avg_ov,
                    "avgGapMs": avg_gap,
                    "events": list(self._cs_events),
                },
            }

    def _ensure_hook_state(self):
        if self._needs_hook():
            if not self._hook_thread or not self._hook_thread.is_alive():
                self._hook_thread = threading.Thread(target=self._run_hook_loop, name="KeyboardHook", daemon=True)
                self._hook_thread.start()
        else:
            self._stop_hook()

    def _stop_hook(self):
        tid = self._hook_thread_id
        if tid:
            user32.PostThreadMessageW(tid, WM_QUIT, 0, 0)
        for k in self._phys_down:
            self._phys_down[k] = False
            self._sent_down[k] = False

    def _emit_key_async(self, vk: int, key_up: bool):
        jitter = self.socd_jitter_ms
        if jitter <= 0:
            _send_key(vk, key_up=key_up)
            return
        delay_s = random.uniform(0.001, jitter / 1000.0)
        threading.Timer(delay_s, _send_key, args=(vk, key_up)).start()

    def _record_cs_event(self, kind: str, ms_val: float, direction: str, socd: bool = False):
        self._cs_total += 1
        if kind == "ideal":
            self._cs_ideal += 1
        if kind == "overlap":
            self._cs_overlaps_ms.append(ms_val)
            if len(self._cs_overlaps_ms) > 40:
                self._cs_overlaps_ms.pop(0)
        elif kind == "gap":
            self._cs_gaps_ms.append(ms_val)
            if len(self._cs_gaps_ms) > 40:
                self._cs_gaps_ms.pop(0)
        self._cs_events.insert(0, {
            "kind": kind,
            "ms": round(ms_val, 1),
            "dir": direction,
            "socd": socd,
        })
        if len(self._cs_events) > 10:
            self._cs_events = self._cs_events[:10]

    def _handle_pair(self, vk: int, opp: int, is_down: bool, now_ns: int, socd_active: bool) -> bool:
        vk_char = {VK_A: "A", VK_D: "D", VK_W: "W", VK_S: "S"}.get(vk, "")
        opp_char = {VK_A: "A", VK_D: "D", VK_W: "W", VK_S: "S"}.get(opp, "")
        track_cs = self.counter_strafe_trainer and vk in (VK_A, VK_D)
        mode = self.socd_mode

        if is_down:
            was_down = self._phys_down[vk]
            self._phys_down[vk] = True
            if was_down:
                return socd_active and (not self._sent_down[vk])

            # Замер контрстрейфов для пары A/D
            if track_cs:
                direction = f"{opp_char}→{vk_char}"
                if self._phys_down[opp]:
                    if socd_active and mode in ("last", "neutral"):
                        self._record_cs_event("ideal", 0.0, direction, socd=True)
                    else:
                        self._overlap_pending = {"from": opp, "to": vk, "downNs": now_ns}
                elif self._last_up_ns[opp] > 0:
                    gap_ms = (now_ns - self._last_up_ns[opp]) / 1_000_000.0
                    if 0.0 <= gap_ms <= 550.0:
                        self._record_cs_event("ideal" if gap_ms <= 24.0 else "gap", gap_ms, direction, socd=socd_active)
                if self.live_tester_active and self._on_state_change:
                    self._on_state_change(light=True)

            if not socd_active:
                self._sent_down[vk] = True
                return False

            if mode == "first":
                if self._phys_down[opp]:
                    self.socd_triggers += 1
                    if self._on_state_change:
                        self._on_state_change(light=True)
                    return True
                self._sent_down[vk] = True
                return False

            if mode == "neutral":
                if self._phys_down[opp]:
                    if self._sent_down[opp]:
                        self._emit_key_async(opp, key_up=True)
                        self._sent_down[opp] = False
                    self.socd_triggers += 1
                    if self._on_state_change:
                        self._on_state_change(light=True)
                    return True
                self._sent_down[vk] = True
                return False

            if self._sent_down[opp]:
                self._emit_key_async(opp, key_up=True)
                self._sent_down[opp] = False
                self.socd_triggers += 1
                if self._on_state_change:
                    self._on_state_change(light=True)
            self._sent_down[vk] = True
            return False
        else:
            self._phys_down[vk] = False
            self._last_up_ns[vk] = now_ns

            if track_cs:
                pend = self._overlap_pending
                if pend and pend.get("from") == vk:
                    ov_ms = (now_ns - pend["downNs"]) / 1_000_000.0
                    self._overlap_pending = None
                    to_char = {VK_A: "A", VK_D: "D"}.get(pend.get("to"), "?")
                    self._record_cs_event("ideal" if ov_ms <= 20.0 else "overlap", ov_ms, f"{vk_char}→{to_char}", socd=False)
                if self.live_tester_active and self._on_state_change:
                    self._on_state_change(light=True)

            was_sent = self._sent_down[vk]
            self._sent_down[vk] = False
            if not socd_active:
                return False

            if self._phys_down[opp] and not self._sent_down[opp]:
                if was_sent and self.socd_jitter_ms <= 0:
                    # Атомарное переключение: KEYUP(vk) строго раньше KEYDOWN(opp)
                    _send_key_sequence([(vk, True), (opp, False)])
                    self._sent_down[opp] = True
                    return True
                self._emit_key_async(opp, key_up=False)
                self._sent_down[opp] = True
            return not was_sent

    def _run_hook_loop(self):
        self._hook_thread_id = kernel32.GetCurrentThreadId()

        def low_level_proc(nCode, wParam, lParam):
            if nCode >= 0:
                kb = ctypes.cast(lParam, ctypes.POINTER(KBDLLHOOKSTRUCT)).contents
                if kb.dwExtraInfo == SNAP_EXTRA_INFO or (kb.flags & LLKHF_INJECTED):
                    return user32.CallNextHookEx(self._hook_id, nCode, wParam, lParam)

                vk = kb.vkCode
                is_down = wParam in (WM_KEYDOWN, WM_SYSKEYDOWN)
                is_up = wParam in (WM_KEYUP, WM_SYSKEYUP)
                alt_down = bool(kb.flags & LLKHF_ALTDOWN)

                # Хоткей Ctrl + Shift + F9 -> Snap Tap
                if is_down and vk == VK_F9:
                    ctrl = (user32.GetAsyncKeyState(VK_LCONTROL) & 0x8000) or (user32.GetAsyncKeyState(VK_RCONTROL) & 0x8000)
                    shift = (user32.GetAsyncKeyState(VK_LSHIFT) & 0x8000) or (user32.GetAsyncKeyState(VK_RSHIFT) & 0x8000)
                    if ctrl and shift:
                        with self._lock:
                            self.snap_tap_enabled = not self.snap_tap_enabled
                        if self._on_state_change:
                            self._on_state_change(light=False, toast=f"Snap Tap: {'вкл' if self.snap_tap_enabled else 'выкл'}")
                        return 1

                # Хоткей Ctrl + Shift + F10 -> переключение вывода звука (аналог SoundSwitch)
                if is_down and vk == VK_F10 and self._on_output_switch_toggle:
                    ctrl = (user32.GetAsyncKeyState(VK_LCONTROL) & 0x8000) or (user32.GetAsyncKeyState(VK_RCONTROL) & 0x8000)
                    shift = (user32.GetAsyncKeyState(VK_LSHIFT) & 0x8000) or (user32.GetAsyncKeyState(VK_RSHIFT) & 0x8000)
                    if ctrl and shift:
                        threading.Thread(target=self._on_output_switch_toggle, daemon=True).start()
                        return 1

                # G HUB Sniper Shift (снижение скорости мыши при удержании клавиши)
                if self.sniper_enabled and vk == SNIPER_KEY_MAP.get(self.sniper_key):
                    if is_down and not self._sniper_held:
                        self._sniper_held = True
                        self._speed_before_sniper = _get_win_mouse_speed()
                        threading.Thread(target=_set_win_mouse_speed, args=(self.sniper_speed,), daemon=True).start()
                    elif is_up and self._sniper_held:
                        self._sniper_held = False
                        threading.Thread(target=_set_win_mouse_speed, args=(self._speed_before_sniper,), daemon=True).start()

                # KeyControl: Правый Alt -> переключить Mute микрофона
                if self.ralt_mute_mic and vk == VK_RMENU and is_down:
                    if self._on_mic_mute_toggle:
                        threading.Thread(target=self._on_mic_mute_toggle, daemon=True).start()
                    return 1

                # KeyControl: Caps Lock -> F13 (Push-to-Talk без включения КАПС)
                if self.caps_to_f13 and vk == VK_CAPITAL:
                    if is_down or is_up:
                        _send_key(VK_F13, key_up=is_up)
                    return 1

                # Game Mode блокировки
                if self.block_win_key and vk in (VK_LWIN, VK_RWIN):
                    return 1
                if self.block_caps_lock and vk == VK_CAPITAL:
                    return 1
                if self.block_alt_tab and alt_down and vk == VK_TAB:
                    return 1
                if self.block_alt_f4 and alt_down and vk == VK_F4:
                    return 1

                # Snap Tap (SOCD) и тренажёр контрстрейфов
                now_ns = time.perf_counter_ns()
                socd_now = self._is_socd_window_allowed(now_ns)
                if (socd_now or self.counter_strafe_trainer) and (is_down or is_up):
                    suppress = False
                    if vk in (VK_A, VK_D) and (self.snap_tap_ad or self.counter_strafe_trainer):
                        opp = VK_D if vk == VK_A else VK_A
                        suppress = self._handle_pair(vk, opp, is_down, now_ns, socd_now and self.snap_tap_ad)
                    elif self.snap_tap_ws and socd_now and vk in (VK_W, VK_S):
                        opp = VK_S if vk == VK_W else VK_W
                        suppress = self._handle_pair(vk, opp, is_down, now_ns, True)
                    if suppress:
                        return 1

            return user32.CallNextHookEx(self._hook_id, nCode, wParam, lParam)

        self._hook_proc_ref = HOOKPROC(low_level_proc)
        self._hook_id = user32.SetWindowsHookExW(WH_KEYBOARD_LL, self._hook_proc_ref, None, 0)
        if not self._hook_id:
            self._hook_thread_id = None
            return

        if self._on_state_change:
            self._on_state_change(light=True)

        msg = wintypes.MSG()
        while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) != 0:
            user32.TranslateMessage(ctypes.byref(msg))
            user32.DispatchMessageW(ctypes.byref(msg))

        if self._hook_id:
            user32.UnhookWindowsHookEx(self._hook_id)
            self._hook_id = None
        self._hook_thread_id = None

    def _watch_games(self):
        WATCHED = {
            "cs2.exe": "CS2",
            "valorant-win64-shipping.exe": "Valorant",
            "r5apex.exe": "Apex Legends",
        }
        while not self._stop.is_set():
            found_game = None
            try:
                for proc in psutil.process_iter(["name"]):
                    low = (proc.info.get("name") or "").lower()
                    if low in WATCHED:
                        found_game = WATCHED[low]
                        break
            except Exception:
                pass

            found = found_game is not None
            changed = False
            toast_msg = None
            with self._lock:
                if found != self.cs2_running or found_game != self.active_game:
                    self.cs2_running = found
                    self.active_game = found_game
                    changed = True
                    if self.auto_cs2_profile:
                        self.auto_activated = found and not self.snap_tap_enabled
                        toast_msg = "Игровой профиль активен" if found else "Игровой профиль отключён"

            if changed:
                self._ensure_hook_state()
                if self._on_cs2_change:
                    self._on_cs2_change(found)
                if self._on_state_change:
                    self._on_state_change(light=False, toast=toast_msg)

            self._stop.wait(3.0)
