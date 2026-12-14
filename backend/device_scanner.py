# -*- coding: utf-8 -*-
"""
Умный сканер подключённых USB / 2.4GHz / Bluetooth устройств и авто-подбор фото.
Тяжёлые библиотеки (PIL, numpy, rembg) импортируются ЛЕНИВО только при обработке фото,
чтобы фоновый процесс потреблял минимум оперативной памяти.
"""

import base64
from collections import deque
import io
import os
import re
import time
import urllib.parse
import urllib.request
import hid

# Системные контроллеры, встроенные тачпады, ИБП и хабы (скрываем из списка периферии)
IGNORED_VIDS = {
    0x04F3,  # Elan Touchpad
    0x048D,  # ITE Motherboard RGB
    0x8087,  # Intel Bluetooth/Chipset
    0x13D3,  # IMC Networks
    0x1D6B,  # Linux/Virtual hub
    0x06CB,  # Synaptics Touchpad
    0x27C6,  # Goodix Fingerprint
    0x05E3,  # Genesys Logic USB Hub
    0x2109,  # VIA Labs USB Hub
    0x1A40,  # Terminus USB Hub
    0x0BDA,  # Realtek Hub/BT
}

BRAND_BY_VID = {
    0x046D: "Logitech",
    0x1532: "Razer",
    0x1038: "SteelSeries",
    0x0951: "HyperX",
    0x03F0: "HyperX",
    0x1B1C: "Corsair",
    0x291D: "MCHOSE",
    0x1D57: "Attack Shark",
    0x0C45: "AJAZZ",
    0x3151: "Wooting",
    0x3434: "Keychron",
    0x3554: "VGN / VXE",
    0x373B: "MCHOSE",
    0x36A7: "Lamzu",
    0x3537: "Ninjutso",
    0x258A: "AULA",
    0x25A7: "Darmoshark",
    0x24AE: "Rapoo",
    0x0B05: "ASUS ROG",
    0x2EA8: "Glorious",
    0x320F: "Pulsar",
    0x1E7D: "ROCCAT",
    0x2516: "Cooler Master",
    0x1189: "WLmouse",
    0x054C: "Sony",
    0x045E: "Microsoft",
    0x057E: "Nintendo",
    0x2DC8: "8BitDo",
    0x05AC: "Apple",
    0x3367: "Endgame Gear",
    0x1395: "Sennheiser / EPOS",
    0x0ECB: "JBL",
    0x09DA: "Bloody",
    0x2717: "Xiaomi",
    0x2972: "FiiO",
    0x19F7: "Rode",
    0x0FD9: "Elgato",
    0x2B54: "Akko",
    0x31E3: "Wooting",
    0x195D: "Irocks",
    0x3142: "FIFINE",
    0x3837: "MCHOSE",
    0x04B4: "Flydigi",
    0x3669: "Flydigi",
    0x2F24: "Flydigi",
}

# База точных моделей (VID, PID) -> (id, красивое название, тип, бренд)
KNOWN_MODELS_BY_VIDPID = {
    (0x291D, 0x385D): ("mchose_v9_pro", "MCHOSE V9 Pro", "headset", "MCHOSE"),
    (0x3837, 0x6045): ("mchose_x9", "MCHOSE X9", "headset", "MCHOSE"),
    (0x3142, 0x00C3): ("fifine_ht6", "FIFINE HT6 Wireless", "headset", "FIFINE"),
    # 1D57:FA60 / FA65 — общий Beken-донгл Attack Shark (X3, X11, X6, R1, V3, Delux M600/M900 Pro):
    # точную модель определяет байт r[1] в HID-пакете 03 <MM> 40 ..., поэтому базовое имя нейтральное.
    (0x1D57, 0xFA60): ("attack_shark_x3", "Attack Shark (2.4 ГГц)", "mouse", "Attack Shark"),
    (0x1D57, 0xFA65): ("attack_shark_x3", "Attack Shark (2.4 ГГц 8K)", "mouse", "Attack Shark"),
    (0x1D57, 0xFA55): ("attack_shark_x11_wired", "Attack Shark X11", "mouse", "Attack Shark"),
    (0x0C45, 0xFEFC): ("ajazz_ak820_max", "AJAZZ AK820 MAX", "keyboard", "AJAZZ"),
    # Sony DualSense / DualShock / PULSE 3D
    (0x054C, 0x0CE6): ("sony_dualsense", "Sony DualSense", "gamepad", "Sony"),
    (0x054C, 0x0DF2): ("sony_dualsense_edge", "Sony DualSense Edge", "gamepad", "Sony"),
    (0x054C, 0x09CC): ("sony_dualshock4", "Sony DualShock 4", "gamepad", "Sony"),
    (0x054C, 0x05C4): ("sony_dualshock4_v1", "Sony DualShock 4", "gamepad", "Sony"),
    (0x054C, 0x0D5E): ("sony_pulse_3d", "Sony PULSE 3D", "headset", "Sony"),
    # Microsoft Xbox
    (0x045E, 0x0B12): ("xbox_series", "Xbox Wireless Controller", "gamepad", "Microsoft"),
    (0x045E, 0x0B13): ("xbox_series_ble", "Xbox Wireless Controller", "gamepad", "Microsoft"),
    (0x045E, 0x02EA): ("xbox_one_s", "Xbox One Controller", "gamepad", "Microsoft"),
    (0x045E, 0x0B00): ("xbox_elite_2", "Xbox Elite Series 2", "gamepad", "Microsoft"),
    (0x045E, 0x02FE): ("xbox_wireless_adapter", "Xbox Wireless Adapter", "gamepad", "Microsoft"),
    # Популярные модели Wooting / Razer / SteelSeries / HyperX / Logitech / Corsair / ASUS / EGG
    (0x31E3, 0x1210): ("wooting_60he", "Wooting 60HE", "keyboard", "Wooting"),
    (0x31E3, 0x1220): ("wooting_60he_plus", "Wooting 60HE+", "keyboard", "Wooting"),
    (0x31E3, 0x1310): ("wooting_80he", "Wooting 80HE", "keyboard", "Wooting"),
    (0x046D, 0xC094): ("logitech_gpx", "Logitech G Pro X Superlight", "mouse", "Logitech"),
    (0x046D, 0xC09B): ("logitech_gpx2", "Logitech G Pro X Superlight 2", "mouse", "Logitech"),
    (0x046D, 0xC547): ("logitech_lightspeed", "Logitech Lightspeed", "mouse", "Logitech"),
    (0x046D, 0x0AC4): ("logitech_g535", "Logitech G535", "headset", "Logitech"),
    (0x046D, 0x0AF7): ("logitech_gpro_x2", "Logitech G Pro X 2 Lightspeed", "headset", "Logitech"),
    (0x1532, 0x00B7): ("razer_dav3_pro", "Razer DeathAdder V3 Pro", "mouse", "Razer"),
    (0x1532, 0x00A6): ("razer_viper_v2_pro", "Razer Viper V2 Pro", "mouse", "Razer"),
    (0x1532, 0x00C1): ("razer_viper_v3_pro", "Razer Viper V3 Pro", "mouse", "Razer"),
    (0x1532, 0x0555): ("razer_blackshark_v2_pro", "Razer BlackShark V2 Pro", "headset", "Razer"),
    (0x1038, 0x12AD): ("steelseries_arctis_7", "SteelSeries Arctis 7", "headset", "SteelSeries"),
    (0x1038, 0x12E0): ("steelseries_nova_7", "SteelSeries Arctis Nova 7", "headset", "SteelSeries"),
    (0x1038, 0x22A1): ("steelseries_nova_7_26", "SteelSeries Arctis Nova 7", "headset", "SteelSeries"),
    (0x1038, 0x227E): ("steelseries_nova_7_gen2", "SteelSeries Arctis Nova 7 Gen 2", "headset", "SteelSeries"),
    (0x0951, 0x1718): ("hyperx_cloud_2_wl", "HyperX Cloud II Wireless", "headset", "HyperX"),
    (0x03F0, 0x098D): ("hyperx_cloud_alpha_wl", "HyperX Cloud Alpha Wireless", "headset", "HyperX"),
    (0x03F0, 0x0D93): ("hyperx_cloud_3_wl", "HyperX Cloud III Wireless", "headset", "HyperX"),
    (0x1B1C, 0x0A4F): ("corsair_hs70_pro", "Corsair HS70 Pro Wireless", "headset", "Corsair"),
    (0x1B1C, 0x2A08): ("corsair_void_v2", "Corsair Void Wireless V2", "headset", "Corsair"),
    (0x1B1C, 0x0A97): ("corsair_hs80_max", "Corsair HS80 Max Wireless", "headset", "Corsair"),
    (0x0B05, 0x1B84): ("asus_rog_pelta", "ASUS ROG Pelta", "headset", "ASUS ROG"),
    (0x0B05, 0x18D6): ("asus_rog_strix_go", "ASUS ROG Strix Go 2.4", "headset", "ASUS ROG"),
    (0x3367, 0x1970): ("egg_op1w_4k", "Endgame Gear 4K", "mouse", "Endgame Gear"),
    (0x3554, 0xF58E): ("vxe_r1_pro", "VXE R1 Pro", "mouse", "VGN / VXE"),
}

KNOWN_BATTERY_DRIVERS = {
    (0x291D, 0x385D): ("mchose_v9_pro", "MCHOSE V9 Pro", "headset"),
    (0x3837, 0x6045): ("mchose_x9", "MCHOSE X9", "headset"),
    (0x3142, 0x00C3): ("fifine_ht6", "FIFINE HT6 Wireless", "headset"),
    (0x1D57, 0xFA60): ("attack_shark_x3", "Attack Shark (2.4 ГГц)", "mouse"),
    (0x1D57, 0xFA65): ("attack_shark_x3", "Attack Shark (2.4 ГГц 8K)", "mouse"),
    (0x0C45, 0xFEFC): ("ajazz_ak820_max", "AJAZZ AK820 MAX", "keyboard"),
}

BUILTIN_ASSETS_BY_VIDPID = {
    ("291D", "385D"): "./assets/mchose_v9_pro.png",
    ("0C45", "FEFC"): "./assets/ajazz_ak820_max.png",
}

BATTERY_SUPPORTED_VIDS = {0x046D, 0x1532, 0x1038, 0x0951, 0x03F0, 0x054C, 0x045E, 0x3554, 0x373B, 0x25A7, 0x1B1C, 0x3142, 0x3837, 0x04B4, 0x3669, 0x2F24}


def _guess_kind(usages: set, name: str) -> str:
    low = (name or "").lower()
    if any(w in low for w in ("dualsense", "dualshock", "xbox", "gamepad", "controller", "8bitdo", "joy-con", "flydigi", "vader", "direwolf", "apex 3", "apex 4", "dune fox")):
        return "gamepad"
    if any(w in low for w in ("headset", "headphone", "audio", "airpods", "buds", "ear", "hyperx", "cloud", "g435", "g733", "barracuda", "arctis", "nova", "blackshark", "v9")):
        if not any(w in low for w in ("mouse", "keyboard", "ak820", "x3", "superlight", "viper")):
            return "headset"
    if any(w in low for w in ("mouse", "shark", "superlight", "viper", "deathadder", "g pro", "lamzu", "pulsar", "x3", "g305", "g502", "aerox", "vxe", "darmoshark", "zaopin")):
        return "mouse"
    if any(w in low for w in ("keyboard", "ajazz", "ak820", "aula", "wooting", "keychron", "rk", "ducky", "g915", "g715", "akko", "nuphy", "drunkdeer")):
        return "keyboard"

    has_gamepad = any(up == 0x0001 and u in (0x0004, 0x0005) for up, u in usages)
    has_mouse = (0x0001, 0x0002) in usages
    has_kbd = (0x0001, 0x0006) in usages
    has_phone = any(up == 0x000B or up == 0xFF90 for up, _ in usages)

    if has_gamepad and not has_mouse and not has_kbd:
        return "gamepad"
    if has_phone and not has_mouse and not has_kbd:
        return "headset"
    if has_mouse and not has_kbd:
        return "mouse"
    if has_kbd and not has_mouse:
        return "keyboard"
    return "mouse"


def _detect_brand(vid: int, manufacturer: str, product: str) -> str:
    if vid in BRAND_BY_VID:
        return BRAND_BY_VID[vid]
    for src in (manufacturer, product):
        low = (src or "").lower()
        for brand in BRAND_BY_VID.values():
            if brand.lower().split()[0] in low:
                return brand
    clean_mfg = (manufacturer or "").strip()
    if clean_mfg and clean_mfg.lower() not in ("microsoft", "standard system devices", "(standard keyboards)", "bluetooth"):
        return clean_mfg
    return ""


def _build_nice_name(vid: int, pid: int, brand: str, product: str) -> str:
    prod = (product or "").strip()
    if prod:
        low = prod.lower()
        if brand and brand.lower().split()[0] not in low:
            return f"{brand} {prod}"
        return prod
    if brand:
        return f"{brand} ({vid:04X}:{pid:04X})"
    return f"USB Device ({vid:04X}:{pid:04X})"


def scan_connected_hid_devices(native_extra_items: list = None, bt_items: list = None) -> list:
    grouped = {}
    for d in hid.enumerate():
        vid = int(d.get("vendor_id") or 0)
        pid = int(d.get("product_id") or 0)
        if vid == 0 or vid in IGNORED_VIDS:
            continue
        key = (vid, pid)
        if key not in grouped:
            grouped[key] = {
                "vid": vid,
                "pid": pid,
                "product": (d.get("product_string") or "").strip(),
                "manufacturer": (d.get("manufacturer_string") or "").strip(),
                "usages": set(),
            }
        else:
            if not grouped[key]["product"] and d.get("product_string"):
                grouped[key]["product"] = d["product_string"].strip()
            if not grouped[key]["manufacturer"] and d.get("manufacturer_string"):
                grouped[key]["manufacturer"] = d["manufacturer_string"].strip()
        grouped[key]["usages"].add((int(d.get("usage_page") or 0), int(d.get("usage") or 0)))

    extra_by_vp = {
        ((it.get("vid") or "").upper(), (it.get("pid") or "").upper()): it
        for it in (native_extra_items or [])
        if it.get("vid") and it.get("pid")
    }

    items = []
    seen_ids = set()
    for (vid, pid), info in grouped.items():
        low_prod = (info["product"] or "").lower()
        if "hidi2c" in low_prod or "virtual" in low_prod or "aura led" in low_prod:
            continue

        pid_hex = f"{pid:04X}"
        vid_hex = f"{vid:04X}"
        brand = _detect_brand(vid, info["manufacturer"], info["product"])
        live_match = extra_by_vp.get((vid_hex, pid_hex))

        if (vid, pid) in KNOWN_MODELS_BY_VIDPID:
            driver_id, nice_name, kind, known_brand = KNOWN_MODELS_BY_VIDPID[(vid, pid)]
            brand = known_brand or brand
            battery_supported = (vid, pid) in KNOWN_BATTERY_DRIVERS or (vid in BATTERY_SUPPORTED_VIDS) or bool(live_match)
            if live_match and live_match.get("name"):
                nice_name = live_match["name"]
        elif live_match:
            driver_id = live_match["id"]
            nice_name = live_match["name"]
            kind = live_match["kind"]
            battery_supported = True
        else:
            driver_id = f"custom_{vid:04x}_{pid:04x}"
            nice_name = _build_nice_name(vid, pid, brand, info["product"])
            kind = _guess_kind(info["usages"], nice_name)
            battery_supported = vid in BATTERY_SUPPORTED_VIDS

        has_peripheral_usage = any(
            (up == 0x0001 and u in (0x0002, 0x0004, 0x0005, 0x0006))
            or up in (0x000B, 0x000C, 0xFF90, 0xFF80, 0xFF00)
            for up, u in info["usages"]
        )
        if not battery_supported and not has_peripheral_usage:
            continue

        seen_ids.add(driver_id)
        items.append({
            "id": driver_id,
            "vid": vid_hex,
            "pid": pid_hex,
            "name": nice_name,
            "brand": brand,
            "manufacturer": info["manufacturer"] or brand,
            "kind": kind,
            "batterySupported": battery_supported,
            "transport": "2.4GHz / USB",
        })

    # Добавляем подключённые Bluetooth-устройства (с зарядом и без)
    for bt in (bt_items or []):
        if bt["id"] in seen_ids:
            continue
        seen_ids.add(bt["id"])
        items.append({
            "id": bt["id"],
            "vid": bt.get("vid", "BTLE"),
            "pid": bt.get("pid", "0000"),
            "name": bt["name"],
            "brand": _detect_brand(0, bt["name"], bt["name"]),
            "manufacturer": "Bluetooth",
            "kind": bt.get("kind", "headset"),
            "batterySupported": bt.get("percent") is not None,
            "transport": "Bluetooth",
        })

    # Добавляем подключённые USB/Wireless аудио-гарнитуры Windows (даже если донгл без HID)
    seen_vp = {(it["vid"], it["pid"]) for it in items}
    for aud in (scan_usb_audio_devices() or []):
        vp = (aud["vid"], aud["pid"])
        if vp in seen_vp or aud["id"] in seen_ids:
            continue
        seen_vp.add(vp)
        seen_ids.add(aud["id"])
        items.append(aud)

    items.sort(key=lambda x: (not x["batterySupported"], x["name"].lower()))
    return items


def scan_usb_audio_devices() -> list:
    """
    Сканирует активные USB / 2.4 ГГц аудио-устройства воспроизведения Windows (Plug & Play),
    чтобы определять любые беспроводные гарнитуры, даже если их донгл не отдаёт HID-интерфейс.
    """
    out = []
    try:
        import winreg
        # Быстрое чтение PnP аудио-эндпоинтов с USB VID/PID без тяжёлого COM
        mm_root = r"SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio\Render"
        seen = set()
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, mm_root, 0, winreg.KEY_READ) as root:
            i = 0
            while True:
                try:
                    sub_id = winreg.EnumKey(root, i)
                    i += 1
                except OSError:
                    break
                try:
                    with winreg.OpenKey(root, sub_id, 0, winreg.KEY_READ) as k:
                        state, _ = winreg.QueryValueEx(k, "DeviceState")
                        if int(state) != 1:  # DEVICE_STATE_ACTIVE
                            continue
                    with winreg.OpenKey(root, rf"{sub_id}\Properties", 0, winreg.KEY_READ) as pk:
                        iface = ""
                        friendly = ""
                        dev_desc = ""
                        for prop_name in ("{b3f8fa53-0004-438e-9003-51a46e139bfc},2", "{a45c254e-df1c-4efd-8020-67d146a850e0},14"):
                            try:
                                v, _ = winreg.QueryValueEx(pk, prop_name)
                                if "usb" in str(v).lower():
                                    iface = str(v)
                                    break
                            except Exception:
                                pass
                        if not iface:
                            continue
                        m = re.search(r"VID_([0-9A-Fa-f]{4})&PID_([0-9A-Fa-f]{4})", iface)
                        if not m:
                            continue
                        vid = int(m.group(1), 16)
                        pid = int(m.group(2), 16)
                        if vid in IGNORED_VIDS or (vid, pid) in seen:
                            continue
                        seen.add((vid, pid))
                        try:
                            friendly, _ = winreg.QueryValueEx(pk, "{a45c254e-df1c-4efd-8020-67d146a850e0},2")
                        except Exception:
                            pass
                        try:
                            dev_desc, _ = winreg.QueryValueEx(pk, "{b3f8fa53-0004-438e-9003-51a46e139bfc},6")
                        except Exception:
                            pass
                        raw_name = str(friendly or dev_desc or f"USB Headset ({vid:04X}:{pid:04X})").strip()
                        low = raw_name.lower()
                        # Отсекаем мониторы / HDMI / колонки Realtek
                        if any(skip in low for skip in ("hdmi", "displayport", "nvidia", "amd", "realtek(r)", "high definition audio")):
                            continue
                        brand = _detect_brand(vid, raw_name, raw_name)
                        out.append({
                            "id": f"audio_{vid:04x}_{pid:04x}",
                            "vid": f"{vid:04X}",
                            "pid": f"{pid:04X}",
                            "name": _build_nice_name(vid, pid, brand, raw_name),
                            "brand": brand,
                            "manufacturer": brand or "USB Audio",
                            "kind": "headset",
                            "batterySupported": vid in BATTERY_SUPPORTED_VIDS,
                            "transport": "USB Audio / 2.4GHz",
                        })
                except Exception:
                    continue
    except Exception:
        pass
    return out


def collect_hid_diagnostics(bt_items: list = None) -> str:
    """Собирает краткую обезличенную диагностику подключённых USB/BT устройств для добавления поддержки новых моделей."""
    lines = ["=== DeviceHub HID Diagnostics ==="]
    seen = {}
    for d in hid.enumerate():
        vid = int(d.get("vendor_id") or 0)
        pid = int(d.get("product_id") or 0)
        if vid == 0 or vid in IGNORED_VIDS:
            continue
        key = (vid, pid)
        if key not in seen:
            seen[key] = {
                "prod": (d.get("product_string") or "").strip(),
                "mfg": (d.get("manufacturer_string") or "").strip(),
                "ifs": [],
            }
        seen[key]["ifs"].append(
            f"IF={d.get('interface_number')} UP=0x{int(d.get('usage_page') or 0):04X} U=0x{int(d.get('usage') or 0):04X}"
        )

    for (vid, pid), info in sorted(seen.items()):
        brand = _detect_brand(vid, info["mfg"], info["prod"])
        lines.append(f"USB {vid:04X}:{pid:04X} | brand={brand or '-'} | name={info['prod'] or '-'} | {', '.join(sorted(set(info['ifs'])))}")

    if bt_items:
        lines.append("--- Bluetooth ---")
        for b in bt_items:
            lines.append(f"BT {b.get('name')} | kind={b.get('kind')} | pct={b.get('percent')}")

    return "\n".join(lines)


def _cutout_and_center_pil(img, out_dir: str, auto_cutout: bool = True) -> str:
    """Общий хелпер вырезки фона и центрирования картинки в 560x560 прозрачный PNG без numpy."""
    from PIL import Image, ImageFilter

    img = img.convert("RGBA")
    if max(img.size) > 720:
        img.thumbnail((720, 720), Image.Resampling.LANCZOS)

    w, h = img.size
    px = img.load()
    has_alpha = False
    for sy in range(0, h, max(1, h // 24)):
        for sx in range(0, w, max(1, w // 24)):
            if px[sx, sy][3] < 240:
                has_alpha = True
                break
        if has_alpha:
            break

    if auto_cutout and not has_alpha and w > 4 and h > 4:
        # Оцениваем цвет фона по углам и мягко заливаем с краёв через BFS (< 15 мс)
        samples = []
        for cx, cy in ((2, 2), (w - 3, 2), (2, h - 3), (w - 3, h - 3)):
            samples.append(px[cx, cy][:3])
        bg_r = sum(c[0] for c in samples) // len(samples)
        bg_g = sum(c[1] for c in samples) // len(samples)
        bg_b = sum(c[2] for c in samples) // len(samples)
        max_dist_sq = 32 * 32

        def _is_bg(x, y):
            r, g, b, _ = px[x, y]
            dr = r - bg_r
            dg = g - bg_g
            db = b - bg_b
            return (dr * dr + dg * dg + db * db) < max_dist_sq

        visited = bytearray(w * h)
        q = deque()
        for x in range(w):
            for y in (0, h - 1):
                idx = y * w + x
                if not visited[idx] and _is_bg(x, y):
                    visited[idx] = 1
                    q.append((x, y))
        for y in range(h):
            for x in (0, w - 1):
                idx = y * w + x
                if not visited[idx] and _is_bg(x, y):
                    visited[idx] = 1
                    q.append((x, y))
        while q:
            cx, cy = q.popleft()
            for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                if 0 <= nx < w and 0 <= ny < h:
                    nidx = ny * w + nx
                    if not visited[nidx] and _is_bg(nx, ny):
                        visited[nidx] = 1
                        q.append((nx, ny))

        mask = Image.new("L", (w, h), 255)
        mpx = mask.load()
        for y in range(h):
            row = y * w
            for x in range(w):
                if visited[row + x]:
                    mpx[x, y] = 0
        mask = mask.filter(ImageFilter.GaussianBlur(0.8))
        img.putalpha(mask)

    bbox = img.getbbox()
    if bbox:
        cropped = img.crop(bbox)
        cw, ch = cropped.size
        target, pad = 560, 28
        scale = min((target - pad * 2) / max(cw, 1), (target - pad * 2) / max(ch, 1))
        nw, nh = max(1, int(cw * scale)), max(1, int(ch * scale))
        resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)
        canvas = Image.new("RGBA", (target, target), (0, 0, 0, 0))
        canvas.paste(resized, ((target - nw) // 2, (target - nh) // 2), resized)
        img = canvas

    os.makedirs(out_dir, exist_ok=True)
    fname = f"custom_{int(time.time() * 1000)}.png"
    img.save(os.path.join(out_dir, fname), "PNG", optimize=True)
    return f"user-assets/{fname}"


def save_custom_device_image(data_url: str, out_dir: str, auto_cutout: bool = True) -> str:
    """Сохраняет загруженную пользователем картинку и автоматически вырезает фон."""
    from PIL import Image

    _, b64 = data_url.split(",", 1) if "," in data_url else ("", data_url)
    img = Image.open(io.BytesIO(base64.b64decode(b64)))
    return _cutout_and_center_pil(img, out_dir, auto_cutout=auto_cutout)


def auto_fetch_device_image(name: str, kind: str, vid: str, pid: str, out_dir: str):
    """Автоматически подбирает фото устройства по VID:PID или названию модели."""
    vp = ((vid or "").upper(), (pid or "").upper())
    if vp in BUILTIN_ASSETS_BY_VIDPID:
        return BUILTIN_ASSETS_BY_VIDPID[vp]

    clean_name = re.sub(r"\([0-9a-fA-F]{4}:[0-9a-fA-F]{4}\)", "", name or "").strip()
    clean_name = re.sub(r"\b(USB\s*Receiver|Dongle|2\.4G\s*Receiver|Wireless\s*Receiver)\b", "", clean_name, flags=re.I).strip()
    if len(clean_name) < 3:
        return None

    kind_word = {
        "headset": "headset",
        "keyboard": "keyboard",
        "mouse": "mouse",
        "gamepad": "controller",
    }.get(kind, "gaming peripheral")
    queries = [
        (f"{clean_name} {kind_word} png", "+filterui:imagesize-medium+filterui:photo-transparent"),
        (f"{clean_name} {kind_word} product white background", "+filterui:imagesize-medium"),
    ]
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9",
    }

    from PIL import Image

    for q_text, qft in queries:
        try:
            url = f"https://www.bing.com/images/search?q={urllib.parse.quote(q_text)}&qft={urllib.parse.quote(qft)}&form=IRFLTR"
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=3.5) as resp:
                html = resp.read().decode("utf-8", errors="ignore")
            murls = re.findall(r"murl&quot;:&quot;(https?://[^&]+?)&quot;", html)
            for img_url in murls[:5]:
                try:
                    ireq = urllib.request.Request(img_url, headers={"User-Agent": headers["User-Agent"]})
                    with urllib.request.urlopen(ireq, timeout=3.5) as iresp:
                        ctype = (iresp.headers.get("Content-Type") or "").lower()
                        if "image" not in ctype and not re.search(r"\.(png|webp|jpg|jpeg)(\?|$)", img_url, re.I):
                            continue
                        raw = iresp.read(4 * 1024 * 1024)
                    img = Image.open(io.BytesIO(raw))
                    if img.width < 120 or img.height < 120:
                        continue
                    rel_path = _cutout_and_center_pil(img, out_dir, auto_cutout=True)
                    return f"./{rel_path}"
                except Exception:
                    continue
        except Exception:
            continue

    return None
