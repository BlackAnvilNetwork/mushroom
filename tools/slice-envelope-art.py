#!/usr/bin/env python3
"""Slice Macks' unified hand-drawn envelope mockup into assets/img/envelope/*.webp.

Source: the single layout mockup (704x1437). Exterior background connected to
each crop border becomes transparent; enclosed slate fills (buttons, pills,
frames, wax) stay opaque. Edge alpha is feathered so rims do not halo.
"""
from __future__ import annotations

import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "assets" / "img" / "envelope"
MOCK = Path(
    "/home/box/agent-data/agents/7b9f2a80-2ab0-4eb3-9192-1c2527c3ef88/attachments/"
    "68e82510929a59138a2fce9c7376976b037d2c3bae0faf81419b258db19cf955.png"
)

# Inclusive-exclusive boxes on the 704x1437 mockup, with a little background margin.
SPRITES = {
    "corner-tl": (0, 0, 128, 214),
    "corner-tr": (548, 0, 704, 214),
    "corner-bl": (0, 1318, 160, 1437),
    "corner-br": (540, 1318, 704, 1437),
    "envelope-flap": (168, 4, 532, 234),
    "icon-close": (612, 4, 700, 92),
    "wax-seal": (4, 222, 136, 346),
    "pill-fill": (138, 252, 304, 298),
    "pill-outline": (304, 252, 398, 298),
    "facts-frame": (18, 426, 686, 680),
    "divider-crystal": (118, 802, 586, 892),
    "badge-pill": (486, 938, 680, 1008),
    "icon-scroll": (188, 1008, 232, 1052),
    "divider-gold": (140, 1054, 564, 1122),
    "rank-card-frame": (22, 1166, 182, 1276),
    "footer-vine": (0, 1272, 704, 1324),
    "btn-gold": (36, 1324, 194, 1394),
    "btn-slate": (198, 1322, 368, 1396),
}

MAX_SIDE = {
    "corner-tl": 220,
    "corner-tr": 240,
    "corner-bl": 240,
    "corner-br": 240,
    "envelope-flap": 560,
    "icon-close": 120,
    "wax-seal": 180,
    "pill-fill": 220,
    "pill-outline": 160,
    "facts-frame": 640,
    "divider-crystal": 520,
    "badge-pill": 240,
    "icon-scroll": 64,
    "divider-gold": 480,
    "rank-card-frame": 220,
    "footer-vine": 700,
    "btn-gold": 280,
    "btn-slate": 280,
}


def flood_exterior(bg_like: np.ndarray) -> np.ndarray:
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


def local_bg(crop: np.ndarray) -> np.ndarray:
    c = crop.astype(np.float32)
    border = np.concatenate([
        c[:3].reshape(-1, 3), c[-3:].reshape(-1, 3),
        c[:, :3].reshape(-1, 3), c[:, -3:].reshape(-1, 3),
    ])
    lum = border.sum(axis=1)
    dark = border[lum <= np.percentile(lum, 60)]
    if len(dark) < 8:
        return np.median(border, axis=0)
    return np.median(dark, axis=0)


def remove_bg(crop: np.ndarray, hard: float = 26.0, soft: float = 10.0) -> np.ndarray:
    rgb = crop.astype(np.float32)
    bg = local_bg(crop)
    dist = np.sqrt(((rgb - bg) ** 2).sum(axis=2))
    lum = rgb.sum(axis=2)
    bg_like = dist < hard
    # Dark blue-slate pixels reachable from the border are background.
    blueish = (rgb[:, :, 2] + 8 >= rgb[:, :, 0]) & (lum < 168) & (rgb[:, :, 0] < 62)
    bg_like = bg_like | (blueish & (dist < hard + 22))
    exterior = flood_exterior(bg_like)

    rim = np.zeros_like(exterior)
    rim[1:] |= exterior[:-1]
    rim[:-1] |= exterior[1:]
    rim[:, 1:] |= exterior[:, :-1]
    rim[:, :-1] |= exterior[:, 1:]

    alpha = np.ones(dist.shape, dtype=np.float32)
    alpha[exterior] = 0.0
    edge = rim & ~exterior
    feather = np.clip((dist - soft) / max(hard - soft, 1.0), 0.0, 1.0)
    alpha[edge] = np.minimum(alpha[edge], feather[edge])

    a_img = Image.fromarray((alpha * 255).astype(np.uint8), "L").filter(ImageFilter.GaussianBlur(0.55))
    alpha = np.asarray(a_img).astype(np.float32) / 255.0
    alpha[exterior] = 0.0

    out = np.dstack([rgb, alpha * 255.0])
    semi = (alpha > 0.02) & (alpha < 0.98)
    if semi.any():
        a = alpha[semi][:, None]
        fg = (rgb[semi] - (1.0 - a) * bg) / np.maximum(a, 0.15)
        out[semi, :3] = np.clip(fg, 0, 255)
    return out


def drop_small_components(rgba: np.ndarray, min_frac: float = 0.03) -> np.ndarray:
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
    keep = {i for i, sz in enumerate(sizes) if i and sz >= max(18, biggest * min_frac)}
    keep.add(int(np.argmax(sizes)))
    out = rgba.copy()
    drop = mask & ~np.isin(lab, list(keep))
    out[drop, 3] = 0
    return out



def mask_footer_buttons(rgba: np.ndarray, name: str, box: tuple[int, int, int, int]) -> np.ndarray:
    """Drop footer buttons that overlap the bottom corner crops, keeping side vines and corner moss."""
    out = rgba.copy()
    x0, y0, x1, y1 = box
    h, w = out.shape[:2]
    # Buttons occupy roughly x 30..674, y 1324..1390 in mockup coordinates.
    for y in range(h):
        gy = y + y0
        for x in range(w):
            gx = x + x0
            in_button_band = 1322 <= gy <= 1391
            if name == "corner-bl" and in_button_band and gx >= 31:
                out[y, x, 3] = 0
            if name == "corner-br" and in_button_band and gx <= 674:
                out[y, x, 3] = 0
    return out



def soft_extract(crop: np.ndarray, floor: float = 6.0, ceil: float = 22.0) -> np.ndarray:
    """Keep faint painted lines by mapping colour distance directly to alpha."""
    rgb = crop.astype(np.float32)
    bg = local_bg(crop)
    dist = np.sqrt(((rgb - bg) ** 2).sum(axis=2))
    alpha = np.clip((dist - floor) / max(ceil - floor, 1.0), 0.0, 1.0)
    return np.dstack([rgb, alpha * 255.0])


def trim(rgba: np.ndarray, pad: int = 1) -> np.ndarray:
    a = rgba[:, :, 3]
    ys, xs = np.where(a > 8)
    if len(ys) == 0:
        return rgba
    y0 = max(0, int(ys.min()) - pad)
    y1 = min(rgba.shape[0], int(ys.max()) + 1 + pad)
    x0 = max(0, int(xs.min()) - pad)
    x1 = min(rgba.shape[1], int(xs.max()) + 1 + pad)
    return rgba[y0:y1, x0:x1]


def resize_max(im: Image.Image, max_side: int) -> Image.Image:
    w, h = im.size
    m = max(w, h)
    if m <= max_side:
        return im
    s = max_side / m
    return im.resize((max(1, round(w * s)), max(1, round(h * s))), Image.Resampling.LANCZOS)


def interior_fill(rgba: np.ndarray) -> np.ndarray:
    """Median colour of opaque dark interior pixels."""
    rgb = rgba[:, :, :3]
    a = rgba[:, :, 3]
    lum = rgb.sum(axis=2)
    sel = (a > 220) & (lum < 160) & (rgb[:, :, 0] < 70)
    if sel.sum() < 30:
        sel = a > 220
    return np.median(rgb[sel], axis=0)


def clear_facts_inner_grid(rgba: np.ndarray) -> np.ndarray:
    """Erase the mockup's 3x2 cell dividers so the outer vine frame can 9-slice cleanly."""
    out = rgba.copy()
    h, w = out.shape[:2]
    fill = interior_fill(out)
    # Outer vine/brass border occupies roughly the outer 7% ; keep corner crystals.
    inset_x = int(round(w * 0.055))
    inset_y = int(round(h * 0.10))
    y0, y1 = inset_y, h - inset_y
    x0, x1 = inset_x, w - inset_x
    region = out[y0:y1, x0:x1]
    # Keep only pixels that are part of corner ornaments? Interior is flat + brass lines.
    # Replace the whole inner rectangle with the sampled slate, plus a faint grain.
    rng = np.random.default_rng(7)
    noise = rng.normal(0, 1.1, size=region[:, :, :3].shape)
    painted = np.clip(fill + noise, 0, 255)
    region[:, :, :3] = painted
    region[:, :, 3] = 255
    out[y0:y1, x0:x1] = region
    return out


def clear_rank_pips(rgba: np.ndarray) -> np.ndarray:
    """Remove the baked 10-pip row so live segmented meters can be drawn in HTML."""
    out = rgba.copy()
    h, w = out.shape[:2]
    fill = interior_fill(out)
    # Pips sit in the lower interior band.
    y0 = int(h * 0.62)
    y1 = int(h * 0.86)
    x0 = int(w * 0.10)
    x1 = int(w * 0.90)
    rng = np.random.default_rng(3)
    region = out[y0:y1, x0:x1]
    noise = rng.normal(0, 1.0, size=region[:, :, :3].shape)
    region[:, :, :3] = np.clip(fill + noise, 0, 255)
    out[y0:y1, x0:x1] = region
    return out


def make_drawer_bg(src: np.ndarray) -> Image.Image:
    """Build a painterly slate tile from empty mockup background."""
    patch = src[688:792, 170:540].astype(np.float32)
    # Mirror into a larger tile so repeats don't seam.
    top = np.concatenate([patch, patch[:, ::-1]], axis=1)
    tile = np.concatenate([top, top[::-1]], axis=0)
    im = Image.fromarray(np.clip(tile, 0, 255).astype(np.uint8), "RGB")
    im = im.resize((360, 220), Image.Resampling.LANCZOS)
    return im


def extract_footer_vine(crop: np.ndarray) -> np.ndarray:
    """Cut the footer separator (centre crystal, leaves, hairline rule) out of the slate.

    The slate differs above and below the rule, and a border-sampled background
    sits far enough from the upper slate that the whole upper band stayed
    semi-opaque (a dark rectangle with a hard top edge over scrolled articles).
    Estimate the slate per row from background-only bands instead, and map the
    colour distance from that row's slate to alpha.
    """
    rgb = crop.astype(np.float32)
    h, w = rgb.shape[:2]
    bands = np.concatenate([rgb[:, 60:250], rgb[:, 470:640]], axis=1)
    row_bg = np.median(bands, axis=1)
    # Rows 30..33 carry the hairline rule and ornament bases; borrow neighbour slate.
    for y in range(30, min(34, h)):
        row_bg[y] = row_bg[28] if y <= 31 else row_bg[min(35, h - 1)]
    bg = np.repeat(row_bg[:, None, :], w, axis=1)
    dist = np.sqrt(((rgb - bg) ** 2).sum(axis=2))
    floor, ceil = 9.0, 26.0
    alpha = np.clip((dist - floor) / (ceil - floor), 0.0, 1.0)
    blurred = np.asarray(
        Image.fromarray((alpha * 255).astype(np.uint8), "L").filter(ImageFilter.GaussianBlur(0.5))
    ).astype(np.float32) / 255.0
    alpha = np.where(alpha <= 0.0, np.minimum(blurred, 0.12), np.maximum(alpha, blurred * 0.85))
    alpha[alpha < 0.04] = 0.0
    out = np.dstack([rgb, alpha * 255.0])
    semi = (alpha > 0.02) & (alpha < 0.98)
    if semi.any():
        a = alpha[semi][:, None]
        fg = (rgb[semi] - (1.0 - a) * bg[semi]) / np.maximum(a, 0.2)
        out[semi, :3] = np.clip(fg, 0, 255)
    return out


def drop_footer_side_stubs(rgba: np.ndarray) -> np.ndarray:
    """Remove the left and right vine stubs (and their glow) from the footer separator.

    Keeps the centre crystal, leaves and hairline rule. The rule is continued
    through the former stub columns by mirroring the clean rule beside them,
    then both ends fade to transparent so the line has no hard cutoff.
    """
    out = rgba.copy()
    h, w = out.shape[:2]
    # Hairline rule occupies this band on the 700x52 sprite.
    rule_y0, rule_y1 = 30, 35
    # Stub columns, inclusive. Clean rule sits just inside these bounds.
    left_end = 54
    right_start = 650
    left_join = 55
    right_join = 649

    for x in range(0, left_end + 1):
        src = left_join + (left_join - x)
        if 0 <= src < w:
            out[rule_y0:rule_y1, x] = out[rule_y0:rule_y1, src]
    for x in range(right_start, w):
        src = right_join - (x - right_join)
        if 0 <= src < w:
            out[rule_y0:rule_y1, x] = out[rule_y0:rule_y1, src]

    # Drop stub vines, side glows, and faint leftover specks beside them.
    left_clear = min(w, 78)
    right_clear = max(0, w - 78)
    for y in range(h):
        if rule_y0 <= y < rule_y1:
            continue
        out[y, :left_clear, 3] = 0
        out[y, right_clear:, 3] = 0

    fade = 96
    xs = np.arange(w, dtype=np.float32)
    left_t = np.clip(xs / fade, 0.0, 1.0)
    right_t = np.clip((w - 1 - xs) / fade, 0.0, 1.0)
    ramp = np.minimum(left_t, right_t)
    ramp = ramp * ramp * (3.0 - 2.0 * ramp)
    out[:, :, 3] *= ramp[None, :]
    out[out[:, :, 3] < 1.0, 3] = 0
    clear = out[:, :, 3] <= 0
    out[clear, :3] = 0
    return out


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    src = np.asarray(Image.open(MOCK).convert("RGB"))
    preview = []

    bg = make_drawer_bg(src)
    bg_path = OUT / "drawer-bg.webp"
    bg.save(bg_path, "WEBP", quality=82, method=6)
    print(f"{'drawer-bg':18} {bg.size[0]:4}x{bg.size[1]:<4} {bg_path.stat().st_size/1024:6.1f} KB")
    preview.append(("drawer-bg", bg.convert("RGBA")))

    for name, box in SPRITES.items():
        x0, y0, x1, y1 = box
        crop = src[y0:y1, x0:x1]
        hard = 24.0
        if name in {"pill-outline", "pill-fill", "icon-scroll"}:
            hard = 18.0
        if name == "footer-vine":
            rgba = extract_footer_vine(crop)
        else:
            rgba = remove_bg(crop, hard=hard, soft=8.0)
        if name in {"corner-bl", "corner-br"}:
            rgba = mask_footer_buttons(rgba, name, box)
        if name.startswith("corner-") or name.startswith("icon-") or name.startswith("pill-"):
            rgba = drop_small_components(rgba, 0.04)
        if name == "facts-frame":
            rgba = clear_facts_inner_grid(rgba)
        if name == "rank-card-frame":
            rgba = clear_rank_pips(rgba)
        rgba = trim(rgba, pad=1)
        pil = Image.fromarray(np.clip(rgba, 0, 255).astype(np.uint8), "RGBA")
        pil = resize_max(pil, MAX_SIDE[name])
        if name == "footer-vine":
            cleaned = drop_footer_side_stubs(np.asarray(pil).astype(np.float32))
            pil = Image.fromarray(np.clip(cleaned, 0, 255).astype(np.uint8), "RGBA")
        dest = OUT / f"{name}.webp"
        pil.save(dest, "WEBP", quality=84, method=6)
        print(f"{name:18} {pil.size[0]:4}x{pil.size[1]:<4} {dest.stat().st_size/1024:6.1f} KB")
        preview.append((name, pil))

    # Drop superseded sprites from the previous sheet pass.
    for stale in ("tier-seal.webp", "icon-share.webp", "icon-open.webp", "icon-copy-json.webp", "icon-copy-md.webp"):
        p = OUT / stale
        if p.exists():
            p.unlink()

    cols = 4
    cell_w, cell_h = 300, 230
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
    Path("/workspace/envelope-v2").mkdir(parents=True, exist_ok=True)
    sheet.save("/workspace/envelope-v2/contact.png")
    total = sum(p.stat().st_size for p in OUT.glob("*.webp"))
    print(f"files {len(list(OUT.glob('*.webp')))} total {total/1024:.1f} KB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
