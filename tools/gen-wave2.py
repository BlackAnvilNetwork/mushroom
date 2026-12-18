#!/usr/bin/env python3
"""Generate assets/js/adapters-wave2.js — run from repo root: python3 tools/gen-wave2.py"""
from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "assets/js/adapters-wave2.js"

HEADER = r'''/** Wave-2 adapters: unwired catalog sources + new free open CORS/snapshot feeds. */
import {
  clip,
  fetchJson,
  fetchText,
  fmtPct,
  fmtUsd,
  parseFeed,
  stripHtml,
} from "./util.js";

const P = {
  business: ["business", "Business"],
  tech: ["tech", "Tech / AI"],
  markets: ["markets", "Markets / Crypto"],
  trending: ["trending", "Trending"],
  world: ["world", "World / Earth"],
  jobs: ["jobs", "Jobs"],
};

function adapter(spec) {
  const [categoryId, categoryLabel] = P[spec.pillar];
  return {
    ttlMinutes: 15,
    kind: "article",
    delivery: "browser_direct",
    priority: 2,
    license: "",
    ...spec,
    categoryId,
    categoryLabel,
  };
}

function rss(spec) {
  return adapter({
    kind: "article",
    priority: 2,
    async collect() {
      const xml = await fetchText(this.url);
      return parseFeed(xml)
        .slice(0, spec.limit || 12)
        .map((item) => ({
          title: item.title,
          summary: item.summary || item.title,
          soundByte: clip(item.summary || item.title, 180),
          url: item.link,
          timestamp: item.date,
          tags: spec.tags || [],
          kind: spec.kind || "article",
          key: item.link || item.title,
        }));
    },
    ...spec,
  });
}

function num(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

async function hnList(path, limit = 12) {
  const ids = await fetchJson(`https://hacker-news.firebaseio.com/v0/${path}.json`);
  const slice = (ids || []).slice(0, limit);
  const items = [];
  for (const id of slice) {
    try {
      const item = await fetchJson(`https://hacker-news.firebaseio.com/v0/item/${id}.json`);
      if (!item || item.deleted || item.dead) continue;
      items.push({
        title: item.title || clip(stripHtml(item.text || ""), 120) || `HN ${id}`,
        summary: clip(stripHtml(item.text || item.title || ""), 280),
        soundByte: `${item.title || "HN item"} · ${item.score || 0} points · ${item.descendants || 0} comments`,
        url: item.url || `https://news.ycombinator.com/item?id=${id}`,
        timestamp: item.time ? item.time * 1000 : Date.now(),
        tags: ["hacker-news", item.type || "story"].filter(Boolean),
        kind: item.type === "job" ? "job" : "article",
        metrics: { points: item.score || 0, comments: item.descendants || 0 },
        key: String(id),
      });
    } catch {
      /* skip */
    }
  }
  return items;
}

export const WAVE2_ADAPTERS = [
'''

FOOTER = "];\n"


def rss_entry(id_: str, name: str, url: str, pillar: str, tags: list[str], *, delivery: str | None = None, kind: str = "article", limit: int = 12, priority: int = 2) -> str:
    delivery_line = f'\n    delivery: "{delivery}",' if delivery else ""
    return f'''  rss({{
    id: "{id_}",
    name: "{name}",
    pillar: "{pillar}",
    priority: {priority},{delivery_line}
    url: "{url}",
    tags: {json.dumps(tags)},
    kind: "{kind}",
    limit: {limit},
  }}),
'''


def main() -> None:
    parts = [HEADER]

    # --- include the large hand-authored body from a sibling fragment if present,
    # otherwise embed the compact essential set below via exec of BODY ---
    body_path = Path(__file__).with_name("gen-wave2-body.jsfrag")
    if body_path.exists():
        parts.append(body_path.read_text())
    else:
        raise SystemExit(f"Missing {body_path}; write the JS fragment first")

    parts.append(FOOTER)
    text = "".join(parts)
    OUT.write_text(text)
    ids = re.findall(r'id:\s*"([^"]+)"', text)
    print(f"wrote {OUT} · {len(ids)} adapters · {OUT.stat().st_size} bytes")
    dupes = [i for i in ids if ids.count(i) > 1]
    if dupes:
        print("DUPLICATES", sorted(set(dupes)))


if __name__ == "__main__":
    main()
