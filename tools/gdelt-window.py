#!/usr/bin/env python3
"""Fetch the newest available GDELT 2.0 15-minute export window and emit JSON signals.

Uses lastupdate.txt first, then walks masterfilelist.txt backward until a zip downloads.
No API key. Prints JSON to stdout. Exit 0 even when empty so the seed job can continue.
"""
from __future__ import annotations

import io
import json
import re
import sys
import urllib.request
import zipfile
from datetime import datetime, timezone

UA = "MushroomAggregator/0.1 (BlackAnvilNetwork; gdelt-window)"
LASTUPDATE = "https://data.gdeltproject.org/gdeltv2/lastupdate.txt"
MASTER = "https://data.gdeltproject.org/gdeltv2/masterfilelist.txt"
TOP_N = 80

# CAMEO root codes → plain English for agent/human sound bytes
ROOT = {
    "01": "made a statement",
    "02": "appealed",
    "03": "expressed intent to cooperate",
    "04": "consulted / met",
    "05": "engaged diplomatically",
    "06": "materially cooperated",
    "07": "provided aid",
    "08": "yielded / conceded",
    "09": "investigated",
    "10": "demanded",
    "11": "disapproved",
    "12": "rejected / refused",
    "13": "threatened",
    "14": "protested",
    "15": "exhibited military posture",
    "16": "reduced relations",
    "17": "coerced",
    "18": "assaulted",
    "19": "fought",
    "20": "used unconventional mass violence",
}


def fetch(url: str, timeout: int = 45) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def https(url: str) -> str:
    return url.replace("http://", "https://")


def stamp_iso(stamp: str) -> str:
    m = re.search(r"(\d{14})", stamp or "")
    if not m:
        return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    s = m.group(1)
    return f"{s[0:4]}-{s[4:6]}-{s[6:8]}T{s[8:10]}:{s[10:12]}:{s[12:14]}Z"


def candidate_export_urls() -> list[str]:
    urls: list[str] = []
    try:
        text = fetch(LASTUPDATE, timeout=20).decode("utf-8", "replace")
        for token in text.split():
            if "export.CSV.zip" in token:
                urls.append(https(token))
    except Exception as exc:  # noqa: BLE001
        print(f"gdelt lastupdate warn: {exc}", file=sys.stderr)

    try:
        # Tail of masterfilelist is newest; take last ~40 export lines.
        text = fetch(MASTER, timeout=60).decode("utf-8", "replace")
        exports = [https(line.split()[-1]) for line in text.splitlines() if "export.CSV.zip" in line]
        for url in reversed(exports[-40:]):
            if url not in urls:
                urls.append(url)
    except Exception as exc:  # noqa: BLE001
        print(f"gdelt masterfilelist warn: {exc}", file=sys.stderr)
    return urls


def download_export(urls: list[str]) -> tuple[str, list[str]] | tuple[None, list]:
    for url in urls:
        try:
            raw = fetch(url, timeout=60)
            if len(raw) < 100:
                continue
            zf = zipfile.ZipFile(io.BytesIO(raw))
            name = zf.namelist()[0]
            rows = zf.read(name).decode("utf-8", "replace").splitlines()
            if rows:
                return url, rows
        except Exception as exc:  # noqa: BLE001
            print(f"gdelt skip {url}: {exc}", file=sys.stderr)
            continue
    return None, []


def fnum(value: str) -> float | None:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def parse_rows(rows: list[str], source_url: str, top_n: int | None = TOP_N) -> list[dict]:
    scored: list[tuple[float, dict]] = []
    window_stamp = stamp_iso(source_url)
    for line in rows:
        p = line.split("\t")
        if len(p) < 61:
            continue
        goldstein = fnum(p[30]) or 0.0
        mentions = int(fnum(p[31]) or 0)
        sources = int(fnum(p[32]) or 0)
        articles = int(fnum(p[33]) or 0)
        tone = fnum(p[34]) or 0.0
        actor1 = (p[6] or p[5] or "Actor").strip() or "Actor"
        actor2 = (p[16] or "").strip()
        root = (p[28] or "")[:2]
        action = ROOT.get(root, f"CAMEO {p[26] or root or '?'}")
        # ActionGeo_* are indices 51–58; FullName=52, Country=53, Lat=56, Long=57
        place = (p[52] or p[36] or p[44] or "").strip()
        country = (p[53] or p[37] or "").strip()
        lat = fnum(p[56])
        lon = fnum(p[57])
        url = (p[60] or "").strip() or source_url
        event_id = p[0]
        date_added = stamp_iso(p[59] or source_url)
        who = f"{actor1} ↔ {actor2}" if actor2 else actor1
        where = f" in {place}" if place else (f" ({country})" if country else "")
        title = f"{who} {action}{where}"
        summary = (
            f"GDELT 15-min event {event_id}: Goldstein {goldstein:+.1f}, "
            f"{mentions} mentions / {articles} articles, tone {tone:+.1f}."
        )
        sound = (
            f"In this 15-minute world window, {who} {action}"
            f"{where}. Goldstein {goldstein:+.1f}; {articles} articles."
        )
        rank = abs(goldstein) * max(mentions, 1) + articles * 0.5 + abs(tone)
        tag_place = (country or place or "world").lower()[:32]
        item = {
            "title": title[:220],
            "summary": summary[:280],
            "soundByte": sound[:220],
            "url": url,
            "timestamp": date_added or window_stamp,
            "tags": ["gdelt", "15min", root or "event", tag_place],
            "kind": "event",
            "metrics": {
                "goldstein": goldstein,
                "mentions": mentions,
                "sources": sources,
                "articles": articles,
                "tone": round(tone, 3),
                "event_code": p[26] or "",
                "window": re.search(r"(\d{14})", source_url).group(1) if re.search(r"(\d{14})", source_url) else "",
            },
            "geo": {"lat": lat, "lon": lon, "country": country or None} if lat is not None and lon is not None else None,
            "key": event_id,
        }
        scored.append((rank, item))
    scored.sort(key=lambda pair: -pair[0])
    return [item for _, item in (scored if top_n is None else scored[:top_n])]


def main() -> int:
    urls = candidate_export_urls()
    source_url, rows = download_export(urls)
    if not source_url:
        json.dump({"ok": False, "error": "no gdelt export available", "items": []}, sys.stdout)
        return 0
    items = parse_rows(rows, source_url)
    stamp = re.search(r"(\d{14})", source_url)
    payload = {
        "ok": True,
        "source_url": source_url,
        "window": stamp.group(1) if stamp else None,
        "window_iso": stamp_iso(source_url),
        "row_count": len(rows),
        "item_count": len(items),
        "items": items,
    }
    json.dump(payload, sys.stdout)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
