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
  log      every graded call of every sport in one file, for the record page's
           "show every call" (the pages' own feeds carry only the latest few)
"""
import glob, hashlib, json, os, re, sys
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


def graded(name):
    with open(os.path.join(ROOT, "data", "pro", name), encoding="utf-8") as f:
        return json.load(f)


def odds(p):
    return "" if p is None else f"+{p}" if p > 0 else str(p)


def nth(n):
    return "won" if n == 1 else f"finished {n}" + ("th" if 10 < n % 100 < 14 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th"))


def log():
    """{sport: [[date or week, 1 hit / 0 miss, call, detail, right-hand note]]}, newest first."""
    out = {}
    rows = []
    for d, x in sorted(graded("results.json")["days"].items(), reverse=True):
        day = f"{d[:4]}-{d[4:6]}-{d[6:]}"
        for i, t in enumerate(x.get("targets") or []):
            if t.get("hit") is None or not (i == 0 or t.get("value")):
                continue
            kind = " and ".join([w for w, on in (("free pick", i == 0), ("value flag", t.get("value"))) if on])
            rows.append([day, int(t["hit"]), f"{t['player']} home run", f"{kind} · {t['game']} · we said {t['prob']}%", odds(t.get("price"))])
    out["mlb"] = rows
    rows = []
    for w, x in sorted(graded("nfl_results.json")["weeks"].items(), key=lambda t: int(t[0].split("-w")[1]), reverse=True):
        for l in x["leans"]:
            if l.get("hit") is not None:
                rows.append([w, int(l["hit"]), f"{l['who']} · {l['side'].lower()}" + (f" {l['line']}" if l.get("line") is not None else "") + (f" {l['prop']}" if l.get("prop") and l["k"] != "TOTAL" else ""),
                             l["game"] + (f" · actual {l['act']:g}" if l.get("act") is not None else ""), odds(l.get("price"))])
    out["nfl"] = rows
    rows = []
    for w, x in sorted(graded("cfb_results.json")["weeks"].items(), key=lambda t: int(t[0].split("-w")[1]), reverse=True):
        for l in x["leans"]:
            if l.get("hit") is not None:
                rows.append([w, int(l["hit"]), f"{l['who']} · {l['side'].lower()}",
                             l["game"] + (f" · {l['act']['ypc']} yards a carry, week's median {x['medYpc']}" if l.get("act") else ""), ""])
    totals = graded("cfb_totals.json")["calls"] if os.path.exists(os.path.join(ROOT, "data", "pro", "cfb_totals.json")) else []
    out["cfb"] = [[c["sortTime"][:10], int(c["hit"]), f"{c['away']} {'vs' if c['neutral'] else '@'} {c['home']} · under {c['line']:g}",
                   f"weather total · {c['act']} points scored", ""] for c in reversed(totals) if c.get("hit") is not None] + rows
    for sport, name, top, label in (("pga", "pga_results.json", "events", "event"), ("nascar", "nascar_results.json", "races", "race")):
        rows = []
        for x in sorted(graded(name)[top].values(), key=lambda e: e.get("date") or "", reverse=True):
            for l in x["leans"]:
                if l.get("hit") is not None:
                    fade = l["side"] == "FADE"
                    rows.append([x["date"], int(l["hit"]), l["who"] + (" · fade" if fade else ""),
                                 f"{x[label]} · {nth(l['pos'])}, " + ("called to miss" if fade else "needed") + f" the top {l.get('bar', 20)}",
                                 f"{l.get('p20', l.get('p'))}%" if l.get("p20", l.get("p")) is not None else ""])
        out[sport] = rows
    write(os.path.join(SITE, "record", "log.json"), json.dumps(out, separators=(",", ":"), ensure_ascii=False))
    return ", ".join(f"{k} {len(v)}" for k, v in out.items())


JOBS = [stamp, sitemap, log]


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
