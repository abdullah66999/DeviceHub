# -*- coding: utf-8 -*-
"""
Генератор чистых векторных иконок (8x SSAA) для системного трея Windows 11.
Прозрачный фон без рамок: компактный белый силуэт устройства сверху + крупные сверхчёткие цифры заряда снизу.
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
        r"C:\Windows\Fonts\seguibl.ttf",
        r"C:\Windows\Fonts\segoeuib.ttf",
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
    # Компактные наушники в верхней зоне (y=4..112)
    d.arc([70, 4, 186, 112], start=180, end=360, fill=color, width=18)
    d.rounded_rectangle([54, 52, 92, 112], radius=18, fill=color)
    d.rounded_rectangle([164, 52, 202, 112], radius=18, fill=color)


def _draw_mouse(d: ImageDraw.ImageDraw, color):
    # Компактная мышь в верхней зоне (y=4..112)
    d.rounded_rectangle([84, 4, 172, 112], radius=42, fill=color)
    d.rounded_rectangle([121, 20, 135, 52], radius=7, fill=(0, 0, 0, 0))


def _draw_keyboard(d: ImageDraw.ImageDraw, color):
    # Компактная клавиатура в верхней зоне (y=12..106)
    d.rounded_rectangle([32, 12, 224, 106], radius=18, fill=color)
    cut = (0, 0, 0, 0)
    for x in (52, 86, 120, 154, 188):
        d.rounded_rectangle([x, 30, x + 20, 48], radius=4, fill=cut)
    d.rounded_rectangle([52, 62, 80, 82], radius=4, fill=cut)
    d.rounded_rectangle([88, 62, 168, 82], radius=4, fill=cut)
    d.rounded_rectangle([176, 62, 204, 82], radius=4, fill=cut)


def _draw_gamepad(d: ImageDraw.ImageDraw, color):
    # Компактный геймпад в верхней зоне (y=12..108)
    d.rounded_rectangle([38, 16, 218, 92], radius=36, fill=color)
    d.pieslice([36, 42, 108, 114], start=0, end=180, fill=color)
    d.pieslice([148, 42, 220, 114], start=0, end=180, fill=color)
    cut = (0, 0, 0, 0)
    # Крестовина слева и кнопки справа
    d.rectangle([74, 42, 90, 68], fill=cut)
    d.rectangle([69, 47, 95, 63], fill=cut)
    d.ellipse([162, 42, 176, 56], fill=cut)
    d.ellipse([178, 52, 192, 66], fill=cut)


def render_tray_sticker_png(
    kind: str,
    percent,
    charging: bool = False,
    connected: bool = True,
    low_threshold: int = 20,
    color_by_level: bool = True,
) -> bytes:
    pct_val = int(percent) if percent is not None else None
    thresh = max(5, min(60, int(low_threshold)))
    key = ("v4", kind, pct_val, bool(charging), bool(connected), thresh, bool(color_by_level))
    if key in _ICON_CACHE:
        return _ICON_CACHE[key]
    if len(_ICON_CACHE) > 72:
        _ICON_CACHE.clear()

    # 256x256 -> 32x32 (8x SSAA)
    S = 256
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # Лёгкая жёсткая тень для читаемости (без размытия цифр)
    sil_shadow = (0, 0, 0, 110)
    silhouette_color = (255, 255, 255, 255) if (connected or pct_val is not None) else (190, 196, 208, 225)
    if kind == "headset":
        _draw_headset(d, silhouette_color)
    elif kind == "keyboard":
        _draw_keyboard(d, silhouette_color)
    elif kind == "gamepad":
        _draw_gamepad(d, silhouette_color)
    else:
        _draw_mouse(d, silhouette_color)

    if charging:
        # При 100% на зарядке — синий индикатор, иначе зелёный
        dot_col = (56, 189, 248, 255) if (pct_val == 100) else (52, 199, 89, 255)
        d.ellipse([204, 8, 246, 50], fill=dot_col)

    # Крупные чёткие цифры (занимают нижние ~56% иконки)
    if pct_val is None:
        txt = "—"
        txt_color = (180, 188, 200, 240)
    else:
        txt = str(pct_val)
        if charging:
            txt_color = (56, 189, 248, 255) if pct_val == 100 else (74, 222, 128, 255)
        elif pct_val <= thresh:
            txt_color = (248, 113, 113, 255)
        elif color_by_level:
            txt_color = (251, 191, 36, 255) if pct_val <= min(70, thresh * 2) else (74, 222, 128, 255)
        else:
            txt_color = (245, 247, 251, 255)

    font = _get_font(124 if len(txt) >= 3 else 138)
    bbox = d.textbbox((0, 0), txt, font=font)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    tx = (S - tw) // 2 - bbox[0]
    ty = 118 + (134 - th) // 2 - bbox[1]

    # Чёткая тёмная подложка-контур 8px (1px в финале) + яркая цифра
    d.text((tx, ty + 6), txt, font=font, fill=sil_shadow)
    d.text((tx, ty), txt, font=font, fill=txt_color, stroke_width=5, stroke_fill=(0, 0, 0, 120))

    out_img = img.resize((32, 32), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    out_img.save(buf, format="PNG")
    raw = buf.getvalue()
    _ICON_CACHE[key] = raw
    return raw


def render_tray_sticker_data_url(
    kind: str,
    percent,
    charging: bool = False,
    connected: bool = True,
    low_threshold: int = 20,
    color_by_level: bool = True,
) -> str:
    raw = render_tray_sticker_png(
        kind,
        percent,
        charging=charging,
        connected=connected,
        low_threshold=low_threshold,
        color_by_level=color_by_level,
    )
    return "data:image/png;base64," + base64.b64encode(raw).decode("ascii")
