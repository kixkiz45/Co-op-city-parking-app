"""Resize a Rocketbox colour texture and, for tone brown or deep, darken the skin while keeping its shading.

Usage: skin.py in.tga out.jpg|out.png native|brown|deep|none-rgba [size]
"""
import sys
import numpy as np
from PIL import Image

TONES = {"brown": (0.50, 0.33, 0.22), "deep": (0.31, 0.19, 0.12)}

def recolor(im: Image.Image, tone: str) -> Image.Image:
    a = np.asarray(im.convert("RGB")).astype(np.float32) / 255
    hsv = np.asarray(im.convert("RGB").convert("HSV")).astype(np.float32) / 255
    h, s, v = hsv[..., 0] * 360, hsv[..., 1], hsv[..., 2]
    # Light skin: warm hue, low to medium saturation, reasonably bright. Soft edges avoid seams.
    hue_w = np.clip((1 - np.abs(h - 22) / 26) * 1.6, 0, 1)
    sat_w = np.clip((s - 0.07) / 0.06, 0, 1) * np.clip((0.88 - s) / 0.1, 0, 1)
    val_w = np.clip((v - 0.3) / 0.15, 0, 1)
    w = (hue_w * sat_w * val_w)[..., None]
    lum = (0.3 * a[..., 0] + 0.59 * a[..., 1] + 0.11 * a[..., 2])[..., None]
    target = np.array(TONES[tone], dtype=np.float32) * (lum / 0.62) ** 1.1
    out = a * (1 - w) + np.clip(target, 0, 1) * w
    return Image.fromarray((out * 255).astype(np.uint8))

if __name__ == "__main__":
    src, dst, tone = sys.argv[1:4]
    size = int(sys.argv[4]) if len(sys.argv) > 4 else 512
    im = Image.open(src).resize((size, size), Image.LANCZOS)
    if tone == "none-rgba":
        im.convert("RGBA").save(dst, optimize=True)
    else:
        (recolor(im, tone) if tone in TONES else im.convert("RGB")).save(dst, quality=82)
