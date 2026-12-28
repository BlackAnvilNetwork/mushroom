#!/usr/bin/env python3
"""Slice Macks' two site-wide UI sprite sheets into assets/img/ui/*.webp.

Usage: python3 tools/slice-site-ui-art.py [sheet1.png sheet2.png]

Exterior dark slate is estimated per row and per column. Only background
connected to the crop edge is removed, so enclosed panel interiors stay intact.
"""
from __future__ import annotations

import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "assets" / "img" / "ui"
ATT = Path("/home/box/agent-data/agents/7b9f2a80-2ab0-4eb3-9192-1c2527c3ef88/attachments")
SHEETS = [
    ATT / "365f86affc0df9c0430b0caca283d58267fb6111894877b38e3501a22ba98f57.png",
    ATT / "d00ad09ed3604aaa9ebd1fdc305691c2672c5e726de7b0cfef7727e40d928fd3.png",
]

# Boxes on the 1152x864 source sheets.
SPRITES = {
    "modal-frame": (0, (50, 48, 566, 482), 520),
    "hero-frame": (0, (590, 48, 1096, 280), 560),
    "chart-frame": (0, (588, 318, 1096, 638), 560),
    "card-s-tier": (0, (52, 484, 308, 822), 280),
    "card-frame": (0, (318, 496, 556, 808), 280),
    "alert-banner": (0, (586, 644, 1096, 810), 560),
    "brand-crest": (1, (486, 44, 666, 338), 160),
    "header-bar": (1, (84, 96, 1054, 306), 800),
    "search-bar": (1, (208, 346, 946, 480), 640),
    "tab-active": (1, (108, 482, 570, 676), 400),
    "tab-inactive": (1, (584, 500, 1042, 674), 400),
    "ticker-frame": (1, (90, 680, 1048, 812), 720),
}


# Inner panel rectangles (source coordinates). These protect the interior even
# where a thin border has a small gap in its painted outline.
INTERIORS = {
    "modal-frame": (88, 96, 530, 450),
    "hero-frame": (602, 88, 1075, 252),
    "chart-frame": (606, 306, 1072, 610),
    "card-s-tier": (88, 522, 278, 786),
    "card-frame": (342, 520, 540, 790),
    "alert-banner": (604, 666, 1076, 790),
    "header-bar": (122, 146, 1020, 274),
    "search-bar": (234, 367, 922, 458),
    "tab-active": (116, 550, 548, 656),
    "tab-inactive": (606, 548, 1036, 656),
    "ticker-frame": (112, 716, 1038, 782),
}

# Additional insets from the protected interior to the area cleaned for text.
CLEAN_INSETS = {
    "modal-frame": (28, 30, 28, 24),
    "hero-frame": (24, 24, 24, 24),
    "chart-frame": (34, 30, 34, 30),
    "card-s-tier": (20, 24, 20, 24),
    "card-frame": (12, 14, 12, 14),
    "alert-banner": (20, 18, 20, 18),
    "header-bar": (24, 16, 24, 14),
    "search-bar": (104, 16, 30, 16),
    "tab-active": (24, 16, 24, 12),
    "tab-inactive": (24, 16, 24, 12),
    "ticker-frame": (20, 12, 20, 12),
}
FILLS = {
    "card-s-tier": (43, 35, 25),
    "alert-banner": (43, 23, 27),
    "tab-active": (43, 39, 29),
}

def components(mask: np.ndarray, diagonal: bool = False):
    h, w = mask.shape
    lab = np.zeros((h, w), dtype=np.int32)
    data = mask.tolist()
    labels = [[0] * w for _ in range(h)]
    steps = [(-1, 0), (1, 0), (0, -1), (0, 1)]
    if diagonal:
        steps += [(-1, -1), (-1, 1), (1, -1), (1, 1)]
    comps = []
    for y in range(h):
        for x in range(w):
            if not data[y][x] or labels[y][x]:
                continue
            n = len(comps) + 1
            labels[y][x] = n
            q = deque([(y, x)])
            count = 0
            border = False
            while q:
                cy, cx = q.popleft()
                count += 1
                if cy in (0, h - 1) or cx in (0, w - 1):
                    border = True
                for dy, dx in steps:
                    ny, nx = cy + dy, cx + dx
                    if 0 <= ny < h and 0 <= nx < w and data[ny][nx] and not labels[ny][nx]:
                        labels[ny][nx] = n
                        q.append((ny, nx))
            comps.append((count, border))
    lab = np.asarray(labels, dtype=np.int32)
    return lab, comps


def slate_mask(rgb: np.ndarray) -> np.ndarray:
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    return (b >= r + 5) & (b >= g - 3) & (g >= r - 2) & (rgb.max(axis=2) < 100)


def estimate_bg(rgb: np.ndarray) -> np.ndarray:
    """Estimate the painted slate from each row and column, ignoring artwork."""
    h, w, _ = rgb.shape
    slate = slate_mask(rgb)
    fallback = np.median(rgb[slate], axis=0) if slate.any() else np.array([26, 38, 45], np.float32)

    def axis_estimate(a, m):
        out = np.zeros((a.shape[0], 3), np.float32)
        valid = np.zeros(a.shape[0], bool)
        for i in range(a.shape[0]):
            # Use the outer ends first; they are usually exterior background.
            ends = np.concatenate([a[i, :12], a[i, -12:]])
            em = np.concatenate([m[i, :12], m[i, -12:]])
            if em.sum() >= 6:
                out[i] = np.median(ends[em], axis=0)
                valid[i] = True
            elif m[i].sum() >= 6:
                out[i] = np.median(a[i][m[i]], axis=0)
                valid[i] = True
        if not valid.any():
            return np.repeat(fallback[None, :], a.shape[0], axis=0)
        idx = np.arange(a.shape[0])
        for c in range(3):
            out[:, c] = np.interp(idx, idx[valid], out[valid, c])
        k = 9
        padded = np.pad(out, ((k, k), (0, 0)), mode="edge")
        return np.array([np.median(padded[i:i + 2 * k + 1], axis=0) for i in range(len(out))], np.float32)

    rows = axis_estimate(rgb, slate)
    cols = axis_estimate(rgb.transpose(1, 0, 2), slate.T)
    bg = rows[:, None, :] + cols[None, :, :] - np.median(rows, axis=0)
    return 0.65 * rows[:, None, :] + 0.35 * bg


def extract(crop: np.ndarray, name: str) -> np.ndarray:
    rgb = crop.astype(np.float32)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    bg = estimate_bg(rgb)
    dist = np.sqrt(((rgb - bg) ** 2).sum(axis=2))

    # Cool slate, including darker shadows, is background. Warm wood, moss,
    # crimson and bright crystals remain foreground.
    cool = (b >= r + 3) & (b >= g - 4) & (rgb.max(axis=2) < 112)
    dark = (rgb.max(axis=2) < 62) & (b >= r - 3) & (b >= g - 5)
    bg_like = (dist < 19) | (cool & (dist < 48)) | (dark & (dist < 30))
    if name == "card-s-tier":
        # The gold card has a warm outer glow; remove the faint halo too.
        glow = (rgb.max(axis=2) < 88) & (np.abs(r - b) < 38) & (g < 78)
        bg_like |= glow & (dist < 55)

    # Warm wood, leaves and crimson remain opaque even when they are dark.
    warm = ((r >= b + 5) | (g >= b + 5)) & (rgb.max(axis=2) >= 30)
    if name == "card-s-tier":
        warm &= ~glow
    bg_like &= ~warm

    h, w = rgb.shape[:2]
    yy, xx = np.mgrid[:h, :w]
    inner = np.zeros((h, w), dtype=bool)
    if name in INTERIORS:
        x0, y0, _, _ = SPRITES[name][1]
        ix0, iy0, ix1, iy1 = INTERIORS[name]
        inner = (xx + x0 >= ix0) & (xx + x0 < ix1) & (yy + y0 >= iy0) & (yy + y0 < iy1)
        bg_like[inner] = False

    if name == "hero-frame":
        # Keep the thin grey-brown upper vine and rail, which are close in
        # colour to the painted background.
        x0, y0, _, _ = SPRITES[name][1]
        band = (xx+x0 >= 606) & (xx+x0 < 1070) & (yy+y0 >= 68) & (yy+y0 <= 96)
        neutral = ((bg[..., 2]-bg[..., 0]) - (rgb[..., 2]-rgb[..., 0]) > 8) & (dist > 10)
        bg_like[band & neutral] = False
        rail = (xx+x0 >= 600) & (xx+x0 < 1078) & (yy+y0 >= 89) & (yy+y0 <= 96)
        bg_like[rail] = False

    # Preserve dark painted outlines immediately beside warm or bright artwork.
    strong = ~bg_like
    near = np.asarray(Image.fromarray((strong * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(3))) > 0
    outline = near & (rgb.sum(axis=2) < bg.sum(axis=2) - 22)
    bg_like &= ~outline

    lab, comps = components(bg_like)
    ext_ids = [i + 1 for i, (_, border) in enumerate(comps) if border]
    exterior = np.isin(lab, ext_ids)

    fg = ~exterior
    lab2, comps2 = components(fg, diagonal=True)
    if comps2:
        biggest = max(c[0] for c in comps2)
        keep = [i + 1 for i, c in enumerate(comps2) if c[0] >= max(20, min(120, biggest * 0.003))]
        fg = np.isin(lab2, keep)

    alpha = fg.astype(np.float32)
    # Soften only the immediate boundary, preserving dark interior outlines.
    fg_img = Image.fromarray((fg * 255).astype(np.uint8))
    eroded = np.asarray(fg_img.filter(ImageFilter.MinFilter(3))) > 0
    edge = fg & ~eroded
    alpha[edge] = np.clip((dist[edge] - 6) / 24, 0.55, 1.0)

    out_rgb = rgb.copy()
    semi = (alpha > 0.02) & (alpha < 0.98)
    if semi.any():
        a = alpha[semi][:, None]
        out_rgb[semi] = np.clip((rgb[semi] - (1 - a) * bg[semi]) / np.maximum(a, 0.35), 0, 255)

    # Replace the deep interior with a clean, semi-opaque painted fill so that
    # stretching the nine-slice centre cannot create seams behind text.
    if name in INTERIORS:
        x0, y0, _, _ = SPRITES[name][1]
        ix0, iy0, ix1, iy1 = INTERIORS[name]
        inset = CLEAN_INSETS.get(name, (18, 18, 18, 18))
        l, t, rr, b = inset
        cx0, cy0 = ix0 - x0 + l, iy0 - y0 + t
        cx1, cy1 = ix1 - x0 - rr, iy1 - y0 - b
        fill = np.array(FILLS.get(name, (22, 33, 41)), dtype=np.float32)
        deep = (xx >= cx0) & (xx < cx1) & (yy >= cy0) & (yy < cy1)
        median = np.median(rgb[deep], axis=0)

        # Recolour the surrounding slate gradually while retaining inner rules
        # and technical crosshairs from the original painting.
        slate = slate_mask(rgb)
        if name in ("card-s-tier", "alert-banner"):
            slate = rgb.max(axis=2) < 100
        elif name == "tab-active":
            slate |= (rgb.max(axis=2) < 110) & (yy + y0 >= 556)
        tone = inner & slate
        tone_a = np.asarray(Image.fromarray((tone * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.0))).astype(np.float32) / 255
        tone_a[~inner] = 0
        adjusted = np.clip(fill + (rgb - median) * 0.85, 0, 255)
        out_rgb = out_rgb * (1 - tone_a[..., None]) + adjusted * tone_a[..., None]

        d = np.minimum.reduce([xx - cx0, cx1 - 1 - xx, yy - cy0, cy1 - 1 - yy]).astype(np.float32)
        blend = np.clip((d + 1) / 14.0, 0, 1)
        # Preserve mushrooms, crystals and leaves extending into the panel.
        art = ~slate
        if name not in ("alert-banner", "card-s-tier", "tab-active"):
            art_a = np.asarray(Image.fromarray((art * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(3))).astype(np.float32) / 255
            blend *= 1 - art_a
        out_rgb = out_rgb * (1 - blend[..., None]) + fill * blend[..., None]
        target_alpha = 0.98 if name == "modal-frame" else 0.95
        ia = np.maximum(blend, tone_a)
        alpha = alpha * (1 - ia) + target_alpha * ia

    if name == "search-bar":
        x0, y0, _, _ = SPRITES[name][1]
        socket = (xx+x0 >= 224) & (xx+x0 < 326) & (yy+y0 >= 362) & (yy+y0 < 464) & fg
        out_rgb[socket] = rgb[socket]
        alpha[socket] = 1.0

    out = np.dstack([out_rgb, alpha * 255])
    out[alpha <= 0.0, :3] = 0
    return out


def prepare_header(sheet: np.ndarray):
    """Separate the central medallion from the header and rebuild the bar behind it."""
    s = sheet.copy()
    # The two wings of the header run from about x=100 to x=1040.
    # Continue a clean section of the right wing through the medallion.
    left, right = 330, 815
    donor_l, donor_r = 822, 838
    donor = sheet[:, donor_l:donor_r].copy()
    for x in range(left, right):
        t = (x - left) % (2 * (donor_r - donor_l))
        j = t if t < donor_r - donor_l else 2 * (donor_r - donor_l) - 1 - t
        s[96:306, x] = donor[96:306, j]
    return s


def trim(im: Image.Image) -> Image.Image:
    a = np.asarray(im)[..., 3]
    ys, xs = np.where(a > 12)
    if not len(xs):
        return im
    return im.crop((max(0, int(xs.min()) - 2), max(0, int(ys.min()) - 2),
                    min(im.width, int(xs.max()) + 3), min(im.height, int(ys.max()) + 3)))


# Corner cuts (top, right, bottom, left), donor ranges for each straight rail,
# and the interior fill. Corners stay at native pixels; each edge between them
# becomes one continuous rail sampled (median) from a clean stretch of that
# edge, so border-image stretch never smears vines, crystals or filigree and
# never repeats ornament clumps.
RAILS = {
    "modal-frame":  ((120, 120, 120, 120), {"bottom": (210, 290), "left": (190, 240), "right": (190, 240)}, (22, 33, 41, 249)),
    "hero-frame":   ((80, 80, 80, 80),     {"top": (80, 110), "bottom": (200, 290), "left": (95, 125), "right": (95, 125)}, (22, 33, 41, 242)),
    "chart-frame":  ((64, 64, 64, 64),     {"top": (150, 200), "bottom": (150, 200), "left": (130, 180), "right": (130, 180)}, (22, 33, 41, 242)),
    "card-s-tier":  ((70, 70, 70, 70),     {"top": (72, 86), "bottom": (72, 86), "left": (80, 96), "right": (80, 96)}, (43, 35, 25, 242)),
    "card-frame":   ((46, 46, 46, 46),     {"top": (100, 128), "bottom": (100, 128), "left": (130, 165), "right": (130, 165)}, (22, 33, 41, 242)),
    "alert-banner": ((56, 56, 56, 56),     {"top": (120, 180), "bottom": (120, 180), "left": (70, 95), "right": (70, 95)}, (43, 23, 27, 242)),
    "header-bar":   ((80, 150, 80, 150),   {"top": (420, 540), "bottom": (420, 540), "left": (85, 105), "right": (85, 105)}, (22, 33, 41, 242)),
    "search-bar":   ((44, 80, 44, 170),    {"top": (300, 420), "bottom": (300, 420), "left": (58, 74), "right": (58, 74)}, (22, 33, 41, 242)),
    "ticker-frame": ((46, 120, 46, 120),   {"top": (200, 300), "bottom": (200, 300), "left": (50, 68), "right": (50, 68)}, (22, 33, 41, 242)),
    # Tabs: the raised centre plaque is removed from the frame (the top rail is
    # continued from the shoulders) and saved separately as a native-aspect crest.
    "tab-active":   ((92, 84, 30, 84),     {"top": (62, 76), "bottom": (150, 300), "left": (100, 120), "right": (100, 120)}, (43, 39, 29, 242)),
    "tab-inactive": ((62, 74, 22, 74),     {"top": (62, 76), "bottom": (150, 300), "left": (75, 95), "right": (75, 95)}, (22, 33, 41, 242)),
}


def prepare_nine_slice(im: Image.Image, name: str) -> Image.Image:
    """Keep native corners; replace each edge with a clean continuous rail."""
    if name not in RAILS:
        return im
    (t, r, b, l), donors, fill = RAILS[name]
    fill = np.array(fill, np.float32)
    src = np.asarray(im).astype(np.float32).copy()
    h, w = src.shape[:2]
    out = src.copy()

    if "top" in donors:
        top = np.median(src[:t, donors["top"][0]:donors["top"][1]], axis=1)
    else:
        # Modal top: reuse the mossy lower rail, flipped, aligned to the outer edge.
        rail = np.median(src[h-b:, donors["bottom"][0]:donors["bottom"][1]], axis=1)[::-1]
        def first_opaque(col):
            ys = np.where(col[..., 3] > 180)[0]
            return int(ys[0]) if len(ys) else 0
        shift = first_opaque(src[:t, 12]) - first_opaque(rail)
        top = np.zeros_like(rail)
        top[:] = fill
        top[:, 3] = 0
        for y in range(t):
            sy = y - shift
            if 0 <= sy < len(rail):
                top[y] = rail[sy]
            elif sy >= len(rail):
                top[y] = fill
    bot = np.median(src[h-b:, donors["bottom"][0]:donors["bottom"][1]], axis=1)
    left = np.median(src[donors["left"][0]:donors["left"][1], :l], axis=0)
    right = np.median(src[donors["right"][0]:donors["right"][1], w-r:], axis=0)

    out[:t, l:w-r] = top[:, None, :]
    out[h-b:, l:w-r] = bot[:, None, :]
    out[t:h-b, :l] = left[None, :, :]
    out[t:h-b, w-r:] = right[None, :, :]

    blend = 6
    for k in range(blend):
        a = (k + 1) / (blend + 1)
        for band in (slice(0, t), slice(h-b, h)):
            out[band, l+k] = out[band, l+k] * a + src[band, l+k] * (1 - a)
            out[band, w-r-1-k] = out[band, w-r-1-k] * a + src[band, w-r-1-k] * (1 - a)
        for band in (slice(0, l), slice(w-r, w)):
            out[t+k, band] = out[t+k, band] * a + src[t+k, band] * (1 - a)
            out[h-b-1-k, band] = out[h-b-1-k, band] * a + src[h-b-1-k, band] * (1 - a)
    out[t:h-b, l:w-r] = fill
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGBA")


def _fade_edges(a: np.ndarray, fx: float, fy_top: float, fy_bottom: float) -> np.ndarray:
    h, w = a.shape[:2]
    x = np.arange(w, dtype=np.float32)
    y = np.arange(h, dtype=np.float32)
    mx = np.clip(np.minimum(x, w - 1 - x) / fx, 0, 1) if fx else np.ones(w, np.float32)
    mt = np.clip(y / fy_top, 0, 1) if fy_top else np.ones(h, np.float32)
    mb = np.clip((h - 1 - y) / fy_bottom, 0, 1) if fy_bottom else np.ones(h, np.float32)
    a[..., 3] *= mx[None, :] * mt[:, None] * mb[:, None]
    return a


def save_stier_crests(im: Image.Image):
    """Native-aspect centre crests of the gold S-tier card, overlaid by CSS."""
    boxes = {
        "stier-crest-top": ((62, 0, 182, 56), (10, 0, 8)),
        "stier-crest-bottom": ((62, 258, 182, 314), (10, 8, 0)),
        "stier-crest-left": ((0, 118, 46, 198), (0, 10, 10)),
        "stier-crest-right": ((197, 118, 243, 198), (0, 10, 10)),
    }
    for out_name, (box, (fx, ft, fb)) in boxes.items():
        a = np.asarray(im.crop(box)).astype(np.float32).copy()
        if "left" in out_name:
            # fade only the inner (right) edge
            w = a.shape[1]
            x = np.arange(w, dtype=np.float32)
            a[..., 3] *= np.clip((w - 1 - x) / 8.0, 0, 1)[None, :]
            y = np.arange(a.shape[0], dtype=np.float32)
            a[..., 3] *= (np.clip(y / 10.0, 0, 1) * np.clip((a.shape[0] - 1 - y) / 10.0, 0, 1))[:, None]
        elif "right" in out_name:
            x = np.arange(a.shape[1], dtype=np.float32)
            a[..., 3] *= np.clip(x / 8.0, 0, 1)[None, :]
            y = np.arange(a.shape[0], dtype=np.float32)
            a[..., 3] *= (np.clip(y / 10.0, 0, 1) * np.clip((a.shape[0] - 1 - y) / 10.0, 0, 1))[:, None]
        else:
            a = _fade_edges(a, fx, ft, fb)
        Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), "RGBA").save(
            OUT / (out_name + ".webp"), "WEBP", quality=92, method=6, alpha_quality=100, lossless=False)


def save_tab_plaque(im: Image.Image, name: str):
    from PIL import ImageDraw
    specs = {
        "tab-active": ((96, 0, 366, 86), [(104, 42), (110, 32), (122, 20), (146, 6), (314, 6), (330, 18), (338, 34), (340, 76), (102, 76)]),
        "tab-inactive": ((108, 0, 346, 60), [(116, 32), (124, 14), (140, 4), (314, 4), (330, 14), (338, 32), (342, 50), (112, 50)]),
    }
    if name not in specs:
        return
    box, poly = specs[name]
    c = im.crop(box)
    m = Image.new("L", c.size, 0)
    ImageDraw.Draw(m).polygon([(x - box[0], y - box[1]) for x, y in poly], fill=255)
    a = np.asarray(c).astype(np.float32).copy()
    a[..., 3] *= np.asarray(m, np.float32) / 255.0
    Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), "RGBA").save(
        OUT / (name.replace("tab-", "tab-crest-") + ".webp"), "WEBP", quality=92, method=6, alpha_quality=100)


def save_centre_ornament(im: Image.Image, name: str):
    """Save the original central crystal so it can sit undistorted on a stretched frame."""
    boxes = {
        "hero-frame": ("hero-crystal", (170, 0, 330, 62)),
    }
    if name not in boxes:
        return
    out_name, box = boxes[name]
    a = np.asarray(im.crop(box)).copy()
    rgb = a[..., :3].astype(np.float32)
    # Remove the slate interior behind the ornament.
    slate = slate_mask(rgb)
    a[slate, 3] = 0
    h, w = a.shape[:2]
    # Fade the horizontal ends so the ornament blends into the frame edge.
    x = np.arange(w)
    fade = np.clip(np.minimum(x, w - 1 - x) / 18.0, 0, 1)
    a[..., 3] = (a[..., 3] * fade[None, :]).astype(np.uint8)
    ornament = trim(Image.fromarray(a, "RGBA"))
    ornament.save(OUT / (out_name + ".webp"), "WEBP", quality=80, method=6, alpha_quality=90)

    # A transparent vine-and-mushroom segment repeated along the hero's top.
    v = np.asarray(im.crop((310, 12, 438, 62))).copy()
    v[slate_mask(v[..., :3].astype(np.float32)), 3] = 0
    x = np.arange(v.shape[1])
    fade = np.clip(np.minimum(x, v.shape[1]-1-x) / 14.0, 0, 1)
    v[..., 3] = (v[..., 3] * fade[None, :]).astype(np.uint8)
    # Add transparent spacing so repeated ornaments remain airy.
    tile = np.zeros((50, 300, 4), np.uint8)
    tile[:, 86:214] = v
    Image.fromarray(tile, "RGBA").save(OUT / "hero-vines.webp", "WEBP", quality=80, method=6, alpha_quality=90)


def main():
    paths = [Path(p) for p in sys.argv[1:3]] if len(sys.argv) == 3 else SHEETS
    sheets = [np.asarray(Image.open(p).convert("RGB")) for p in paths]
    for s in sheets:
        if s.shape[:2] != (864, 1152):
            raise SystemExit(f"Expected 1152x864 sprite sheets, got {s.shape[1]}x{s.shape[0]}")
    OUT.mkdir(parents=True, exist_ok=True)
    header = prepare_header(sheets[1])
    total = 0
    for name, (idx, box, max_side) in SPRITES.items():
        src = header if name == "header-bar" else sheets[idx]
        x0, y0, x1, y1 = box
        rgba = extract(src[y0:y1, x0:x1], name)
        if name == "brand-crest":
            # Isolate the gold medallion from the horizontal bars behind it.
            h, w = rgba.shape[:2]
            yy, xx = np.mgrid[y0:y1, x0:x1]
            cx, cy = 576.0, 180.0
            ellipse = ((xx - cx) / 88.0) ** 2 + ((yy - cy) / 91.0) ** 2
            # Vertical crystal tips extend above and below the round medallion.
            top = (yy < 110) & (np.abs(xx - cx) < 22)
            bottom = (yy > 250) & (yy < 334) & (np.abs(xx - cx) < 28 * np.clip((334 - yy) / 40, 0, 1))
            mask = (ellipse <= 1) | top | bottom
            rgba[~mask, 3] = 0
        im = trim(Image.fromarray(np.clip(rgba, 0, 255).astype(np.uint8), "RGBA"))
        if name not in RAILS and max(im.size) > max_side:
            scale = max_side / max(im.size)
            im = im.resize((round(im.width * scale), round(im.height * scale)), Image.Resampling.LANCZOS)
        save_centre_ornament(im, name)
        if name == "card-s-tier":
            save_stier_crests(im)
        save_tab_plaque(im, name)
        im = prepare_nine_slice(im, name)
        dest = OUT / f"{name}.webp"
        im.save(dest, "WEBP", quality=92, method=6, alpha_quality=100)
        size = dest.stat().st_size
        total += size
        print(f"{dest.name}: {im.width}x{im.height}, {size} bytes")
    print(f"Total: {total} bytes ({total / 1024:.1f} KiB)")


if __name__ == "__main__":
    main()
