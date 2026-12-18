#!/usr/bin/env python3
"""Build a multi-window GDELT 2.0 15-minute archive under data/windows/.

Walks the newest N export windows listed in masterfilelist.txt (default 96 = 24h),
downloads each zip (404s / bad zips are skipped), keeps the top 40 events per window
and writes:

  data/windows/current.json      latest successful window
  data/windows/index.json        list of windows with counts, timestamps, top headlines
  data/windows/<stamp>.json      compact per-window payload (top 40 events)
  data/windows/day-rollup.json   24h summary: top events, country heatmap, tone average

Usage: python3 tools/gdelt-archive.py [--windows 96] [--out data/windows] [--workers 8]

Adapter note (stub): a browser adapter should fetch data/windows/current.json for the
live pulse and data/windows/index.json to list historical windows; each <stamp>.json is
fetched lazily. day-rollup.json feeds the heatmap / "last 24h" digest card.
"""
from __future__ import annotations

import argparse
import importlib.util
import io
import json
import sys
import time
import urllib.error
import urllib.request
import zipfile
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT_DIR = HERE.parent

_spec = importlib.util.spec_from_file_location("gdelt_window", HERE / "gdelt-window.py")
gw = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(gw)

PER_WINDOW = 40
ROLLUP_TOP = 40
INDEX_HEADLINES = 5


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def fetch_tail(url: str, nbytes: int, timeout: int = 60) -> bytes:
    req = urllib.request.Request(
        url, headers={"User-Agent": gw.UA, "Accept": "*/*", "Range": f"bytes=-{nbytes}"}
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def list_export_urls(n: int) -> list[str]:
    """Newest-first export URLs from the tail of masterfilelist.txt (suffix range request)."""
    nbytes = max(64_000, n * 400)
    while True:
        try:
            raw = fetch_tail(gw.MASTER, nbytes)
        except Exception as exc:  # noqa: BLE001
            print(f"masterfilelist range failed ({exc}); streaming full list", file=sys.stderr)
            raw = gw.fetch(gw.MASTER, timeout=300)
            nbytes = 0
        lines = raw.decode("utf-8", "replace").splitlines()[1:]  # first line may be partial
        exports = [gw.https(l.split()[-1]) for l in lines if "export.CSV.zip" in l]
        if len(exports) >= n or nbytes == 0 or nbytes > 8_000_000:
            break
        nbytes *= 3
    return list(reversed(exports))[:n]


def stamp_of(url: str) -> str:
    import re

    m = re.search(r"(\d{14})", url)
    return m.group(1) if m else ""


def process_window(url: str) -> dict | None:
    stamp = stamp_of(url)
    try:
        raw = gw.fetch(url, timeout=90)
        if len(raw) < 100:
            return None
        zf = zipfile.ZipFile(io.BytesIO(raw))
        rows = zf.read(zf.namelist()[0]).decode("utf-8", "replace").splitlines()
    except urllib.error.HTTPError as exc:
        print(f"skip {stamp}: HTTP {exc.code}", file=sys.stderr)
        return None
    except Exception as exc:  # noqa: BLE001
        print(f"skip {stamp}: {exc}", file=sys.stderr)
        return None
    if not rows:
        return None

    all_items = gw.parse_rows(rows, url, top_n=None)
    countries: Counter[str] = Counter()
    tone_sum = 0.0
    gold_sum = 0.0
    for it in all_items:
        m = it["metrics"]
        tone_sum += m["tone"]
        gold_sum += m["goldstein"]
        c = (it.get("geo") or {}).get("country")
        if c:
            countries[c] += 1
    n = len(all_items)

    events = []
    for it in all_items:
        m = it["metrics"]
        it["_score"] = abs(m["goldstein"]) * max(m["mentions"], 1)
    all_items.sort(key=lambda i: -i["_score"])
    for it in all_items[:PER_WINDOW]:
        m = it["metrics"]
        geo = it.get("geo") or {}
        events.append(
            {
                "id": it["key"],
                "title": it["title"],
                "url": it["url"],
                "ts": it["timestamp"],
                "score": round(it["_score"], 2),
                "goldstein": m["goldstein"],
                "mentions": m["mentions"],
                "articles": m["articles"],
                "tone": m["tone"],
                "code": m["event_code"],
                "country": geo.get("country"),
                "lat": geo.get("lat"),
                "lon": geo.get("lon"),
            }
        )

    return {
        "ok": True,
        "window": stamp,
        "window_iso": gw.stamp_iso(url),
        "source_url": url,
        "row_count": len(rows),
        "event_count": n,
        "tone_avg": round(tone_sum / n, 3) if n else 0.0,
        "goldstein_avg": round(gold_sum / n, 3) if n else 0.0,
        "countries": dict(countries.most_common(25)),
        "country_counts_full": dict(countries),
        "events": events,
    }


def write_json(path: Path, obj) -> None:
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--windows", "-n", type=int, default=96)
    ap.add_argument("--out", default=str(ROOT_DIR / "data" / "windows"))
    ap.add_argument("--workers", type=int, default=8)
    args = ap.parse_args()

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    t0 = time.time()

    urls = list_export_urls(args.windows)
    print(f"{len(urls)} candidate windows", file=sys.stderr)
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        results = list(pool.map(process_window, urls))

    windows = [r for r in results if r]  # newest first
    skipped = len(urls) - len(windows)
    if not windows:
        print(json.dumps({"ok": False, "error": "no windows archived"}))
        return 0

    keep = {f"{w['window']}.json" for w in windows} | {"current.json", "index.json", "day-rollup.json"}
    for old in out.glob("*.json"):
        if old.name not in keep:
            old.unlink()

    heat: Counter[str] = Counter()
    tone_sum = gold_sum = 0.0
    total_events = 0
    pool_events: list[dict] = []
    index_rows = []
    for w in windows:
        full_countries = w.pop("country_counts_full")
        heat.update(full_countries)
        total_events += w["event_count"]
        tone_sum += w["tone_avg"] * w["event_count"]
        gold_sum += w["goldstein_avg"] * w["event_count"]
        for e in w["events"]:
            pool_events.append({**e, "window": w["window"]})
        write_json(out / f"{w['window']}.json", w)
        index_rows.append(
            {
                "window": w["window"],
                "window_iso": w["window_iso"],
                "file": f"{w['window']}.json",
                "row_count": w["row_count"],
                "event_count": w["event_count"],
                "tone_avg": w["tone_avg"],
                "top_countries": dict(list(w["countries"].items())[:5]),
                "top_headlines": [
                    {"title": e["title"], "url": e["url"], "score": e["score"]}
                    for e in w["events"][:INDEX_HEADLINES]
                ],
            }
        )

    write_json(out / "current.json", windows[0])
    write_json(
        out / "index.json",
        {
            "generated": now_iso(),
            "requested_windows": args.windows,
            "window_count": len(windows),
            "total_events": total_events,
            "newest": windows[0]["window_iso"],
            "oldest": windows[-1]["window_iso"],
            "windows": index_rows,
        },
    )

    seen: set[str] = set()
    top: list[dict] = []
    for e in sorted(pool_events, key=lambda e: -e["score"]):
        if e["id"] in seen:
            continue
        seen.add(e["id"])
        top.append(e)
        if len(top) >= ROLLUP_TOP:
            break
    write_json(
        out / "day-rollup.json",
        {
            "generated": now_iso(),
            "from": windows[-1]["window_iso"],
            "to": windows[0]["window_iso"],
            "window_count": len(windows),
            "total_events": total_events,
            "tone_avg": round(tone_sum / total_events, 3) if total_events else 0.0,
            "goldstein_avg": round(gold_sum / total_events, 3) if total_events else 0.0,
            "score_formula": "abs(goldstein) * mentions",
            "top_events": top,
            "country_heatmap": dict(heat.most_common(120)),
        },
    )

    summary = {
        "ok": True,
        "windows_archived": len(windows),
        "windows_skipped": skipped,
        "total_events": total_events,
        "out": str(out),
        "seconds": round(time.time() - t0, 1),
    }
    print(json.dumps(summary))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
