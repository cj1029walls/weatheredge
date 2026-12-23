#!/usr/bin/env python3
"""Last step before the site is uploaded to Pages (publish.yml and daily.yml).

Works on the checked-out copy of site/ only: nothing here is committed. Each
job is on its own -- if one fails, it is reported and the site still goes out
with everything else.

  stamp    every page asks for its scripts and styles with ?v=<hash of those
           files>, so a browser never pairs a new page with an old script (it
           used to be edited by hand on every page, and was forgotten once)
  sitemap  the dates search engines read: pages that carry forecasts, props or
           the record changed today; the rest keep the date in the file
"""
import glob, hashlib, os, re, sys
from datetime import datetime
from zoneinfo import ZoneInfo

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SITE = os.path.join(ROOT, "site")
TODAY = datetime.now(ZoneInfo("America/New_York")).strftime("%Y-%m-%d")


def read(p):
    with open(p, encoding="utf-8") as f:
        return f.read()


def write(p, s):
    with open(p, "w", encoding="utf-8") as f:
        f.write(s)


def pages():
    return sorted(glob.glob(os.path.join(SITE, "**", "*.html"), recursive=True))


def stamp():
    h = hashlib.sha1()
    for p in sorted(glob.glob(os.path.join(SITE, "assets", "*.*")) + glob.glob(os.path.join(SITE, "atlas", "*.js"))):
        with open(p, "rb") as f:
            h.update(f.read())
    v, n = h.hexdigest()[:8], 0
    for p in pages():
        s = read(p)
        t = re.sub(r'((?:src|href)="[^"?]*(?:assets/|atlas\.)[^"?]*\?v=)[0-9A-Za-z]+', r"\g<1>" + v, s)
        if t != s:
            write(p, t)
            n += 1
    return f"scripts and styles are version {v} on {n} pages"


def sitemap():
    p = os.path.join(SITE, "sitemap.xml")
    s = read(p)

    def one(m):
        path = re.sub(r"^https?://[^/]+/", "", m.group(2))
        daily = path == "" or re.match(r"(weather|mlb|nfl|cfb|pga|nascar|props|record)/", path)
        return f"{m.group(1)}{m.group(2)}</loc>{m.group(3)}<lastmod>{TODAY if daily else m.group(4)}</lastmod>"
    t, n = re.subn(r"(<loc>)([^<]+)</loc>(.*?)<lastmod>([^<]*)</lastmod>", one, s)
    if n:
        write(p, t)
    return f"dates refreshed for {n} addresses"


JOBS = [stamp, sitemap]


def main():
    bad = 0
    for job in JOBS:
        try:
            print(f"{job.__name__}: {job()}")
        except Exception as e:
            bad += 1
            print(f"::warning title=Site preparation::{job.__name__} skipped ({type(e).__name__}: {e})")
    return 0 if bad < len(JOBS) else 1


if __name__ == "__main__":
    sys.exit(main())
