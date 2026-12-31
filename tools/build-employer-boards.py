"""Compile the employer search directory from two CC BY 4.0 releases."""
import csv
import io
import json
import re
import subprocess
from pathlib import Path
from datetime import datetime, timezone
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
BASE = "https://raw.githubusercontent.com/"
DOUGAL = BASE + "dougal-paw/ats-job-boards/main/"
LASTROUND = BASE + "fyrosofttech/lastroundai-hiring-data/main/ats-directory/lastroundai-ats-company-directory-2026-08.csv"
FEEDS = {
    "greenhouse": "https://boards-api.greenhouse.io/v1/boards/{slug}/jobs",
    "ashby": "https://api.ashbyhq.com/posting-api/job-board/{slug}",
    "lever": "https://api.lever.co/v0/postings/{slug}?mode=json",
    "lever-eu": "https://api.eu.lever.co/v0/postings/{slug}?mode=json",
}
BOARDS = {
    "greenhouse": "https://job-boards.greenhouse.io/",
    "ashby": "https://jobs.ashbyhq.com/",
    "lever": "https://jobs.lever.co/",
    "lever-eu": "https://jobs.eu.lever.co/",
}


def download(url):
    return subprocess.check_output(["curl", "-fsSL", "--max-time", "60", url], text=True)


def compile_boards():
    boards = {}
    stats = json.loads(download(DOUGAL + "stats.json"))
    current = list(csv.DictReader(io.StringIO(download(DOUGAL + "boards.csv"))))
    if len(current) != stats["boardsWithOpenJobs"]:
        raise ValueError("Directory and metadata are from different releases")
    for row in csv.DictReader(io.StringIO(download(LASTROUND))):
        vendor, slug = row["ats_vendor"], row["board_slug"].strip()
        if vendor in BOARDS and re.fullmatch(r"[\w.-]+", slug) and slug not in (".", ".."):
            boards[vendor, slug.casefold()] = {
                "vendor": vendor, "slug": slug, "name": row["company_name"].strip() or slug,
                "asOf": row["last_crawled"], "directory": "LastRound AI",
            }

    for row in current:
        vendor, slug = row["ats"], row["slug"].strip()
        if vendor not in BOARDS or not re.fullmatch(r"[\w.-]+", slug) or slug in (".", ".."):
            continue
        key = vendor, slug.casefold()
        name = row["company_name"].strip() or boards.get(key, {}).get("name") or slug
        boards[key] = {
            "vendor": vendor, "slug": slug, "name": name, "asOf": stats["generatedAt"][:10],
            "directory": "Dougal Paw", "listed": int(row["open_jobs"]),
            "remote": int(row["remote_jobs"]), "withPay": int(row["jobs_with_pay_range"]),
        }

    rows = sorted(boards.values(), key=lambda b: (-b.get("listed", 0), b["name"].casefold()))
    for row in rows:
        slug = quote(row["slug"], safe="")
        row["url"] = BOARDS[row["vendor"]] + slug
        row["feed"] = FEEDS[row["vendor"]].format(slug=slug)
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "license": "https://creativecommons.org/licenses/by/4.0/",
        "credits": {"LastRound AI": "https://lastroundai.com/blog/salary-transparency-study-2026",
                    "Dougal Paw": "https://dougalpaw.com/guides/all-greenhouse-ashby-companies/"},
        "changes": "Combined by vendor and board slug, normalized URLs, retained the newer board counts.",
        "count": len(rows), "boards": rows,
    }


if __name__ == "__main__":
    output = ROOT / "data/discovery/employers.json"
    data = compile_boards()
    tmp = output.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    tmp.replace(output)
    print(data["count"], "distinct board endpoints")
