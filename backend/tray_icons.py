# -*- coding: utf-8 -*-
"""
Генератор компактных иконок-стикеров для системного трея Windows 11 (64x64 RGBA).
Рисует стильный тёмный бейдж с белым силуэтом устройства (наушники / мышь / клавиатура)
и крупным читаемым процентом заряда снизу.
"""

import base64
import io
import os
from PIL import Image, ImageDraw, ImageFont

_ICON_CACHE = {}
_FONT_CACHE = {}


def _get_font(size: int):
    if size in _FONT_CACHE:
        return _FONT_CACHE[size]
    for path in (
        r"C:\Windows\Fonts\segoeuib.ttf",
        r"C:\Windows\Fonts\seguisb.ttf",
        r"C:\Windows\Fonts\arialbd.ttf",
    ):
        if os.path.exists(path):
            try:
                f = ImageFont.truetype(path, size)
                _FONT_CACHE[size] = f
                return f
            except Exception:
                pass
    f = ImageFont.load_default()
    _FONT_CACHE[size] = f
    return f


def _draw_headset(d: ImageDraw.ImageDraw, color):
    # Толстая дужка + две чёткие амбушюры (хорошо читается даже в 16x16)
    d.arc([15, 5, 49, 36], start=180, end=360, fill=color, width=5)
    d.rounded_rectangle([12, 18, 22, 33], radius=4, fill=color)
    d.rounded_rectangle([42, 18, 52, 33], radius=4, fill=color)


def _draw_mouse(d: ImageDraw.ImageDraw, color):
    # Аккуратная беспроводная мышка с колесом прокрутки
    d.rounded_rectangle([20, 5, 44, 34], radius=11, fill=color)
    # Прорезь колеса прокрутки
    d.rounded_rectangle([30, 9, 34, 17], radius=2, fill=(22, 26, 36, 255))


def _draw_keyboard(d: ImageDraw.ImageDraw, color):
    # Клавиатура с двумя рядами клавиш
    d.rounded_rectangle([8, 9, 56, 32], radius=5, fill=color)
    bg = (22, 26, 36, 255)
    # Верхний ряд клавиш
    for x in (13, 21, 29, 37, 45):
        d.rectangle([x, 14, x + 5, 19], fill=bg)
    # Нижний ряд + пробел
    d.rectangle([13, 23, 19, 27], fill=bg)
    d.rectangle([22, 23, 42, 27], fill=bg)
    d.rectangle([45, 23, 51, 27], fill=bg)


def render_tray_sticker_png(kind: str, percent, charging: bool = False, connected: bool = True) -> bytes:
    pct_val = int(percent) if percent is not None else None
    key = (kind, pct_val, bool(charging), bool(connected))
    if key in _ICON_CACHE:
        return _ICON_CACHE[key]

    S = 64
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # Чистая тёмная титановая подложка (отлично контрастирует и на светлой, и на тёмной панели Windows)
    d.rounded_rectangle([1, 1, S - 2, S - 2], radius=15, fill=(22, 26, 36, 238), outline=(255, 255, 255, 52), width=2)

    silhouette_color = (255, 255, 255, 255) if connected or pct_val is not None else (160, 168, 184, 220)
    if kind == "headset":
        _draw_headset(d, silhouette_color)
    elif kind == "keyboard":
        _draw_keyboard(d, silhouette_color)
    else:
        _draw_mouse(d, silhouette_color)

    # Текст процента снизу
    if pct_val is None:
        txt = "—"
        txt_color = (156, 163, 175, 255)
    else:
        txt = f"{pct_val}%"
        if charging or pct_val > 25:
            txt_color = (74, 222, 128, 255)  # яркий iOS-зелёный
        elif pct_val > 15:
            txt_color = (251, 191, 36, 255)  # жёлтый предупреждения
        else:
            txt_color = (248, 113, 113, 255)  # красный низкого заряда

    font_size = 20 if len(txt) >= 4 else 22
    font = _get_font(font_size)
    bbox = d.textbbox((0, 0), txt, font=font)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    tx = (S - tw) // 2 - bbox[0]
    ty = 36 + (24 - th) // 2 - bbox[1]
    d.text((tx, ty), txt, font=font, fill=txt_color)

    # Маленькая зелёная точка зарядки в правом верхнем углу при зарядке
    if charging:
        d.ellipse([49, 5, 58, 14], fill=(52, 199, 89, 255), outline=(22, 26, 36, 255), width=2)

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    raw = buf.getvalue()
    _ICON_CACHE[key] = raw
    return raw


def render_tray_sticker_data_url(kind: str, percent, charging: bool = False, connected: bool = True) -> str:
    raw = render_tray_sticker_png(kind, percent, charging=charging, connected=connected)
    return "data:image/png;base64," + base64.b64encode(raw).decode("ascii")
