#!/usr/bin/env python3
"""Slice Macks' hand-drawn envelope sprite sheets into assets/img/envelope/*.webp.

Background removal is an exterior flood-fill: only sheet background that is
connected to the crop border becomes transparent, so the dark slate interiors
of buttons, icons, the medallion and the envelope flap stay opaque. Edge alpha
is feathered from colour distance so anti-aliased rims do not leave a halo.
"""
from __future__ import annotations

import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "assets" / "img" / "envelope"
ATT = Path("/home/box/agent-data/agents/7b9f2a80-2ab0-4eb3-9192-1c2527c3ef88/attachments")
SHEETS = {
    "s1": ATT / "1bcd5caeca22e4d58ee48a14038df5a1ff387b1c8a6810abee6b199ebaccfc01.png",
    "s2": ATT / "ac17a2984800903ab641e5fbaff1bcf461029e527a7a16356fe7ab724febb2b8.png",
    "s3": ATT / "0f62a7e6814394c60ec9576bdb0a410c08cd48b62cf0ec89dad65efc33b156f0.png",
}

# (sheet, box x0,y0,x1,y1) — boxes include a few px of background margin.
SPRITES = {
    "envelope-flap": ("s2", (438, 62, 800, 288)),
    "corner-tl": ("s2", (66, 928, 136, 1002)),
    "corner-tr": ("s2", (144, 928, 214, 1002)),
    "corner-bl": ("s2", (66, 1012, 136, 1088)),
    "corner-br": ("s2", (144, 1012, 214, 1088)),
    "divider-crystal": ("s2", (302, 600, 562, 652)),
    "divider-gold": ("s2", (310, 656, 556, 694)),
    "tier-seal": ("s1", (766, 242, 1048, 528)),
    "badge-pill": ("s1", (44, 436, 268, 522)),
    "facts-frame": ("s1", (584, 614, 916, 784)),
    "btn-gold": ("s3", (112, 192, 406, 342)),
    "btn-slate": ("s3", (116, 396, 414, 542)),
    "icon-share": ("s3", (176, 602, 326, 744)),
    "icon-open": ("s3", (346, 602, 488, 744)),
    "icon-copy-json": ("s3", (502, 606, 640, 738)),
    "icon-copy-md": ("s3", (656, 602, 802, 744)),
    "icon-close": ("s3", (820, 602, 964, 746)),
}

# Longest side after export, ~2x the intended CSS display size.
MAX_SIDE = {
    "envelope-flap": 720,
    "corner-tl": 128,
    "corner-tr": 128,
    "corner-bl": 128,
    "corner-br": 128,
    "divider-crystal": 520,
    "divider-gold": 480,
    "tier-seal": 220,
    "badge-pill": 280,
    "facts-frame": 420,
    "btn-gold": 420,
    "btn-slate": 420,
    "icon-share": 112,
    "icon-open": 112,
    "icon-copy-json": 112,
    "icon-copy-md": 112,
    "icon-close": 112,
}


def sheet_bg(im: np.ndarray) -> np.ndarray:
    border = np.concatenate([
        im[:8].reshape(-1, 3),
        im[-8:].reshape(-1, 3),
        im[:, :8].reshape(-1, 3),
        im[:, -8:].reshape(-1, 3),
    ])
    return np.median(border, axis=0)


def flood_exterior(bg_like: np.ndarray) -> np.ndarray:
    """True where a background-like pixel is connected to the crop border."""
    h, w = bg_like.shape
    seen = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if bg_like[y, x] and not seen[y, x]:
                seen[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if bg_like[y, x] and not seen[y, x]:
                seen[y, x] = True
                q.append((y, x))
    while q:
        y, x = q.popleft()
        for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
            if 0 <= ny < h and 0 <= nx < w and bg_like[ny, nx] and not seen[ny, nx]:
                seen[ny, nx] = True
                q.append((ny, nx))
    return seen


def local_bg(crop: np.ndarray, fallback: np.ndarray) -> np.ndarray:
    """Median of the darker border pixels, so a vignette on one sheet side still matches."""
    c = crop.astype(np.float32)
    border = np.concatenate([
        c[:3].reshape(-1, 3), c[-3:].reshape(-1, 3),
        c[:, :3].reshape(-1, 3), c[:, -3:].reshape(-1, 3),
    ])
    lum = border.sum(axis=1)
    dark = border[lum <= np.percentile(lum, 55)]
    if len(dark) < 8:
        return fallback
    return np.median(dark, axis=0)


def remove_bg(crop: np.ndarray, bg: np.ndarray, hard: float, soft: float) -> np.ndarray:
    rgb = crop.astype(np.float32)
    bg = local_bg(crop, bg)
    dist = np.sqrt(((rgb - bg) ** 2).sum(axis=2))
    bg_like = dist < hard
    # Sheet backgrounds are dark blue and vary by vignette. Treat dark, blue-leaning
    # pixels as background too, but only when they are reachable from the border,
    # so enclosed slate fills stay opaque.
    lum = rgb.sum(axis=2)
    blueish = (rgb[:, :, 2] + 6 >= rgb[:, :, 0]) & (lum < 175) & (rgb[:, :, 0] < 70)
    bg_like = bg_like | (blueish & (dist < hard + 28))
    exterior = flood_exterior(bg_like)

    # Grow the exterior one pixel into the anti-aliased rim, then feather.
    rim = np.zeros_like(exterior)
    rim[1:] |= exterior[:-1]
    rim[:-1] |= exterior[1:]
    rim[:, 1:] |= exterior[:, :-1]
    rim[:, :-1] |= exterior[:, 1:]

    alpha = np.ones(dist.shape, dtype=np.float32)
    alpha[exterior] = 0.0
    edge = rim & ~exterior
    # soft..hard maps partial coverage; pixels far from bg stay opaque.
    feather = np.clip((dist - soft) / max(hard - soft, 1.0), 0.0, 1.0)
    alpha[edge] = np.minimum(alpha[edge], feather[edge])

    # Slight blur on alpha only, then keep fully exterior pixels clear.
    a_img = Image.fromarray((alpha * 255).astype(np.uint8), "L").filter(ImageFilter.GaussianBlur(0.6))
    alpha = np.asarray(a_img).astype(np.float32) / 255.0
    alpha[exterior] = 0.0

    # Decontaminate edge colour: pull semi-transparent pixels away from bg.
    out = np.dstack([rgb, alpha * 255.0])
    semi = (alpha > 0.02) & (alpha < 0.98)
    if semi.any():
        a = alpha[semi][:, None]
        fg = (rgb[semi] - (1.0 - a) * bg) / np.maximum(a, 0.15)
        out[semi, :3] = np.clip(fg, 0, 255)
    return out


def drop_small_components(rgba: np.ndarray, min_frac: float = 0.04) -> np.ndarray:
    """Remove stray guide-line fragments and neighbouring debris not part of the sprite."""
    mask = rgba[:, :, 3] > 40
    h, w = mask.shape
    lab = np.zeros((h, w), dtype=np.int32)
    sizes = [0]
    n = 0
    for y in range(h):
        for x in range(w):
            if mask[y, x] and lab[y, x] == 0:
                n += 1
                q = deque([(y, x)])
                lab[y, x] = n
                cnt = 0
                while q:
                    cy, cx = q.popleft()
                    cnt += 1
                    for ny in range(cy - 1, cy + 2):
                        for nx in range(cx - 1, cx + 2):
                            if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and lab[ny, nx] == 0:
                                lab[ny, nx] = n
                                q.append((ny, nx))
                sizes.append(cnt)
    if n <= 1:
        return rgba
    biggest = max(sizes)
    keep = {i for i, sz in enumerate(sizes) if i and sz >= max(24, biggest * min_frac)}
    # Always keep the dominant component.
    keep.add(int(np.argmax(sizes)))
    out = rgba.copy()
    drop = mask & ~np.isin(lab, list(keep))
    out[drop, 3] = 0
    return out



def erase_corner_guides(rgba: np.ndarray, name: str) -> np.ndarray:
    """Drop the faint sheet guide lines that touch the corner brackets."""
    out = rgba.copy()
    h, w = out.shape[:2]
    rgb = out[:, :, :3].astype(np.int16)
    a = out[:, :, 3]
    mx = rgb.max(axis=2)
    mn = rgb.min(axis=2)
    guide = (a > 40) & ((mx - mn) < 32) & (rgb[:, :, 2] + 8 >= rgb[:, :, 0]) & (rgb.sum(axis=2) > 140) & (rgb.sum(axis=2) < 310)
    region = np.zeros((h, w), dtype=bool)
    if name == "corner-tl":
        region[: min(h, 10), : min(w, 8)] = True
    elif name == "corner-tr":
        region[: min(h, 8), max(0, w - 10) :] = True
        region[min(h, 8) : min(h, 12), max(0, w - 8) :] = True
    elif name == "corner-bl":
        region[max(0, h - 10) :, : min(w, 8)] = True
    elif name == "corner-br":
        region[max(0, h // 2) :, : min(w, 16)] = True
    out[guide & region, 3] = 0
    return out


def trim(rgba: np.ndarray, pad: int = 2) -> np.ndarray:
    a = rgba[:, :, 3]
    ys, xs = np.where(a > 8)
    if len(ys) == 0:
        return rgba
    y0 = max(0, ys.min() - pad)
    y1 = min(rgba.shape[0], ys.max() + 1 + pad)
    x0 = max(0, xs.min() - pad)
    x1 = min(rgba.shape[1], xs.max() + 1 + pad)
    return rgba[y0:y1, x0:x1]


def resize_max(im: Image.Image, max_side: int) -> Image.Image:
    w, h = im.size
    m = max(w, h)
    if m <= max_side:
        return im
    s = max_side / m
    return im.resize((max(1, round(w * s)), max(1, round(h * s))), Image.Resampling.LANCZOS)


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    loaded = {k: np.asarray(Image.open(p).convert("RGB")) for k, p in SHEETS.items()}
    bgs = {k: sheet_bg(v.astype(np.float32)) for k, v in loaded.items()}
    # Sheet 3 border is a painted frame; estimate bg from interior gutters instead.
    s3 = loaded["s3"].astype(np.float32)
    bgs["s3"] = np.median(s3[150:175, 250:800].reshape(-1, 3), axis=0)

    preview = []
    for name, (sheet, box) in SPRITES.items():
        im = loaded[sheet]
        x0, y0, x1, y1 = box
        crop = im[y0:y1, x0:x1]
        hard = 34.0 if sheet != "s2" else 28.0
        soft = 12.0
        rgba = remove_bg(crop, bgs[sheet], hard, soft)
        if name.startswith("corner-") or name.startswith("icon-"):
            rgba = drop_small_components(rgba, min_frac=0.08)
        if name.startswith("corner-"):
            rgba = erase_corner_guides(rgba, name)
        rgba = trim(rgba, pad=2)
        pil = Image.fromarray(np.clip(rgba, 0, 255).astype(np.uint8), "RGBA")
        pil = resize_max(pil, MAX_SIDE[name])
        dest = OUT / f"{name}.webp"
        pil.save(dest, "WEBP", quality=86, method=6)
        print(f"{name:18} {pil.size[0]:4}x{pil.size[1]:<4} {dest.stat().st_size/1024:6.1f} KB")
        preview.append((name, pil))

    # Contact sheet on a checker so halos are obvious.
    cols = 4
    cell_w, cell_h = 280, 220
    rows = (len(preview) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * cell_w, rows * cell_h), (18, 24, 32))
    for i, (name, pil) in enumerate(preview):
        cx, cy = (i % cols) * cell_w, (i // cols) * cell_h
        tile = Image.new("RGBA", (cell_w - 8, cell_h - 22), (0, 0, 0, 255))
        px = tile.load()
        for y in range(tile.height):
            for x in range(tile.width):
                c = 70 if ((x // 8) + (y // 8)) % 2 == 0 else 120
                px[x, y] = (c, c, c, 255)
        thumb = pil.copy()
        thumb.thumbnail((tile.width - 8, tile.height - 8), Image.Resampling.LANCZOS)
        tile.alpha_composite(thumb, ((tile.width - thumb.width) // 2, (tile.height - thumb.height) // 2))
        sheet.paste(tile.convert("RGB"), (cx + 4, cy + 18))
    sheet.save("/workspace/envelope-art/contact.png")
    total = sum((OUT / f"{n}.webp").stat().st_size for n in SPRITES)
    print(f"total {total/1024:.1f} KB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
