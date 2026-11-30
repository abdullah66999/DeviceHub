# -*- coding: utf-8 -*-
"""
Генератор чистых векторных иконок (8x SSAA) для системного трея Windows 11.
Прозрачный фон без рамок: аккуратный белый силуэт устройства сверху + чёткая цифра заряда снизу
с мягкой тенью для читаемости на светлой и тёмной панели задач.
"""

import base64
import io
import os
from PIL import Image, ImageDraw, ImageFilter, ImageFont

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
    # Изящная дужка + мягкие овальные амбушюры (в координатах 256x256)
    d.arc([58, 12, 198, 146], start=180, end=360, fill=color, width=20)
    d.rounded_rectangle([42, 74, 86, 142], radius=22, fill=color)
    d.rounded_rectangle([170, 74, 214, 142], radius=22, fill=color)


def _draw_mouse(d: ImageDraw.ImageDraw, color):
    # Минималистичный силуэт беспроводной мыши (как Apple/Logitech)
    d.rounded_rectangle([76, 12, 180, 148], radius=50, fill=color)
    # Прорезь колеса прокрутки (вырез прозрачностью)
    d.rounded_rectangle([120, 32, 136, 70], radius=8, fill=(0, 0, 0, 0))


def _draw_keyboard(d: ImageDraw.ImageDraw, color):
    # Аккуратная компактная клавиатура 75% с вырезами клавиш
    d.rounded_rectangle([24, 28, 232, 134], radius=22, fill=color)
    cut = (0, 0, 0, 0)
    for x in (46, 84, 122, 160, 198):
        d.rounded_rectangle([x, 48, x + 22, 70], radius=5, fill=cut)
    d.rounded_rectangle([46, 86, 76, 108], radius=5, fill=cut)
    d.rounded_rectangle([86, 86, 170, 108], radius=5, fill=cut)
    d.rounded_rectangle([180, 86, 210, 108], radius=5, fill=cut)


def render_tray_sticker_png(kind: str, percent, charging: bool = False, connected: bool = True) -> bytes:
    pct_val = int(percent) if percent is not None else None
    key = ("v2", kind, pct_val, bool(charging), bool(connected))
    if key in _ICON_CACHE:
        return _ICON_CACHE[key]

    # Рисуем в 256x256 (8x от финального 32x32) для идеально гладких векторных краёв
    S = 256
    fg = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(fg)

    silhouette_color = (255, 255, 255, 255) if (connected or pct_val is not None) else (190, 196, 208, 225)
    if kind == "headset":
        _draw_headset(d, silhouette_color)
    elif kind == "keyboard":
        _draw_keyboard(d, silhouette_color)
    else:
        _draw_mouse(d, silhouette_color)

    # Текст заряда снизу (без «%», чтобы цифры были крупными и не слипались в 16–24px)
    if pct_val is None:
        txt = "—"
        txt_color = (180, 188, 200, 240)
    else:
        txt = str(pct_val)
        if charging or pct_val > 25:
            txt_color = (74, 222, 128, 255)
        elif pct_val > 15:
            txt_color = (251, 191, 36, 255)
        else:
            txt_color = (248, 113, 113, 255)

    font = _get_font(94 if len(txt) >= 3 else 102)
    bbox = d.textbbox((0, 0), txt, font=font)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    tx = (S - tw) // 2 - bbox[0]
    ty = 152 + (96 - th) // 2 - bbox[1]
    d.text((tx, ty), txt, font=font, fill=txt_color)

    # Маленькая зелёная точка зарядки справа сверху
    if charging:
        d.ellipse([198, 12, 242, 56], fill=(52, 199, 89, 255))

    # Мягкая тень под белым силуэтом и цифрами, чтобы отлично читалось и на светлом трее Windows
    alpha = fg.split()[3]
    shadow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    shadow_layer = Image.new("RGBA", (S, S), (0, 0, 0, 175))
    shadow.paste(shadow_layer, (0, 6), alpha)
    shadow = shadow.filter(ImageFilter.GaussianBlur(7))

    combined = Image.alpha_composite(shadow, fg)
    out_img = combined.resize((32, 32), Image.Resampling.LANCZOS)

    buf = io.BytesIO()
    out_img.save(buf, format="PNG")
    raw = buf.getvalue()
    _ICON_CACHE[key] = raw
    return raw


def render_tray_sticker_data_url(kind: str, percent, charging: bool = False, connected: bool = True) -> str:
    raw = render_tray_sticker_png(kind, percent, charging=charging, connected=connected)
    return "data:image/png;base64," + base64.b64encode(raw).decode("ascii")
