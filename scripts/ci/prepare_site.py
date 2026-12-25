#!/usr/bin/env python3
"""Last step before the site is uploaded to Pages (publish.yml and daily.yml).

Works on the checked-out copy of site/ only: nothing here is committed. Each
job is on its own -- if one fails, it is reported and the site still goes out
with everything else.

  stamp    every page asks for its scripts and styles with ?v=<hash of those
           files>, so a browser never pairs a new page with an old script. A
           tag that comes without a version gets one, so none can be forgotten
  sitemap  the dates search engines read: pages that carry forecasts, props or
           the record changed today; the rest keep the date in the file
  log      every graded call of every sport in one file, for the record page's
           "show every call" (the pages' own feeds carry only the latest few)
  words    the forecasts and the record as plain text inside the pages, at the
           <!--words--> mark. The cards are drawn by script, so a search engine
           or an assistant that doesn't run scripts used to see an empty page
"""
import glob, hashlib, html, json, os, re, sys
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
    for p in sorted(glob.glob(os.path.join(SITE, "assets", "*.*")) + glob.glob(os.path.join(SITE, "atlas", "*.js"))) + [os.path.join(SITE, "pro", "gate.js")]:
        with open(p, "rb") as f:
            h.update(f.read())
    v, n = h.hexdigest()[:8], 0
    ours = re.compile(r'((?:src|href)="(?:[^":?]*/)?(?:assets/[^"/?]+|atlas|gate)\.(?:js|css))(?:\?v=\w+)?"')     # with or without a version already
    for p in pages():
        s = read(p)
        t = ours.sub(r'\g<1>?v=' + v + '"', s)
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


# ------------------------------------------------------------------ the same page in words
def feed(name):
    try:
        with open(os.path.join(SITE, name), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def full_names():
    """{code: full name} for the NFL and MLB clubs, from the odds feed's own list."""
    sys.path[:0] = [os.path.join(ROOT, "scripts", "nfl"), os.path.join(ROOT, "scripts")]
    import daily_build
    import weekly_build
    return ({v: k for k, v in weekly_build.ODDS_TEAM_NAMES.items()},
            {v: k for k, v in reversed(list(daily_build.ODDS_TEAM_NAMES.items()))})


def sky(g):
    """'57°, 10 mph wind (gusts 21), 100% chance of rain'"""
    if g.get("dome"):
        return "indoors, so the weather stays out"
    bits = [f"{g['temp']}°", f"{g['wind']} mph wind" + (f" (gusts {g['gust']})" if (g.get("gust") or 0) >= g["wind"] + 8 else "")]
    wet = max(g.get("rain") or 0, (g.get("delay") or {}).get("pct") or 0)
    if wet >= 20:
        bits.append(f"{wet}% chance of {dict(snow='snow', mix='rain or snow').get(g.get('wet'), 'rain')}")
    return ", ".join(bits)


def football_worth(g):
    f = g.get("fx") or {}
    yards, pts = f.get("pass", f.get("pa")) or 0, f.get("pts") or 0
    bits = ([f"{-yards}% fewer passing yards"] if yards <= -3 else []) + ([f"{-pts}% fewer points"] if pts <= -3 else [])
    return f" A forecast like this has meant about {' and '.join(bits)}." if bits else ""


def lines():
    """{sport: (one paragraph, [a line for each game, round or race])}"""
    nfl_name, mlb_name = full_names()
    out = {}
    d = feed("nfl/data.json")
    g = d.get("games") or []
    rows = [(f"{nfl_name.get(x['away'], x['away'])} {'vs' if x.get('neutral') else 'at'} {nfl_name.get(x['home'], x['home'])}, {x['day']}, {x['time']}, "
             f"{x['stadium'].split(' ·')[0]}: {sky(x)}.{football_worth(x)}" + (f" Books' total {x['total']:g}." if x.get("total") else ""), -((x.get("fx") or {}).get("pts") or 0)) for x in g]
    out["nfl"] = (f"{len(g)} NFL games this week, {sum(1 for x in g if x.get('dome'))} of them indoors.", rows)
    d = feed("cfb/data.json")
    g = d.get("games") or []
    rows = [(f"{x['away']} {'vs' if x.get('neutral') else 'at'} {x['home']}" + (f", {x['bowl']}" if x.get("bowl") else "") + f", {x['day']}, {x['time']}, {x['stadium'].split(' ·')[0]}: {sky(x)}.{football_worth(x)}"
             + (f" Books' total {x['total']:g}." if x.get("total") else ""), -((x.get("fx") or {}).get("pts") or 0)) for x in g if not x.get("fcs")]
    out["cfb"] = (f"{len(rows)} college football games in the forecast window.", rows)
    d = feed("data.json")
    g = d.get("games") or []
    worth = lambda x: "" if x.get("dome") or abs(x.get("hr") or 0) < 3 else f" That is worth {x['hr']:+d}% home runs against the park's usual weather."     # noqa: E731
    rows = [(f"{mlb_name.get(x['away'], x['away'])} at {mlb_name.get(x['home'], x['home'])}, {x['time']}, {x['park'].split(' ·')[0]}: {sky(x)}.{worth(x)}", abs(x.get("hr") or 0)) for x in g]
    out["mlb"] = (f"{len(g)} MLB games today." if g else d.get("note") or "", rows)
    d = feed("pga/data.json")
    ev = d.get("event") or {}
    out["pga"] = (d.get("brief") or "", [(f"{ev.get('name')}, {r['name'].replace(' · ', ', ')}, {ev.get('course')}: {sky(dict(r, delay=None))}.", 0) for r in d.get("rounds") or [] if r.get("temp") is not None])
    d = feed("nascar/data.json")
    r = d.get("race") or {}
    out["nascar"] = (d.get("brief") or "", [(f"{r['name']}, {r['day']}, {r['time']}, {r['track']}: {sky(r)}.", 0)] if r.get("temp") is not None else [])
    return out


def record_lines():
    wl = lambda x: f"{x['w']}–{x['n'] - x['w']}"                                     # noqa: E731
    out = []
    s = feed("pro/nfl_record.json").get("summary")
    if s:
        out.append(f"NFL weather calls: {wl(s['overall'])}, {s['units']['u']:+.2f} units at the posted prices.")
    r = feed("pro/cfb_record.json")
    if r.get("summary"):
        out.append(f"College football trench calls: {wl(r['summary']['overall'])}." + (f" Weather totals: {wl(r['totals'])}." if (r.get("totals") or {}).get("n") else ""))
    for k, lab in (("pga", "Golf targets for a top-20 finish"), ("nascar", "NASCAR targets for a top-10 or top-5 finish")):
        s = feed(f"pro/{k}_record.json").get("summary")
        if s:
            out.append(f"{lab}: {wl(s['overall'])}.")
    s = feed("pro/record.json").get("summary")
    if s:
        out.append(f"MLB free home run pick: {wl(s['top1'])} at long prices. Value flags: {s['value']['w']} of {s['value']['n']}, {s['value']['units']:+.2f} units.")
    return out


def words():
    L, rec = lines(), record_lines()
    day = datetime.now(ZoneInfo("America/New_York")).strftime("%A, %B %-d, %Y")
    every = [r for v in L.values() for r in v[1]]
    big = [r[0] for r in sorted(every, key=lambda r: -r[1]) if r[1] >= 3][:12]
    blocks = {
        "index.html": ("Today in plain text", ["The strongest weather on the board:"] + big + ["Our record:"] + rec),
        "weather/index.html": ("Every sport's forecast in plain text", [r[0] for r in every] or [v[0] for v in L.values() if v[0]]),
        "record/index.html": ("The record in plain text", rec)}
    # out of season a sport's page has no forecasts to list: it keeps the one line saying when it is back
    blocks.update({f"{k}/index.html": ("Every forecast in plain text", [r[0] for r in v[1]]) for k, v in L.items() if v[0]})
    done = 0
    for name, (title, items) in blocks.items():
        p, items = os.path.join(SITE, name), [x for x in items if x]
        s = read(p)
        if "<!--words-->" not in s:
            continue
        cls = "sec" if '<main class="wrap"' in s else "wrap sec"      # the home page sets its margins section by section
        s = s.replace("<!--words-->", "" if not items else f'<section class="{cls}"><details class="more"><summary>{html.escape(title)}</summary><div class="in words"><p>{day}, all times Eastern.</p><ul>'
                      + "".join(f"<li>{html.escape(x, quote=False)}</li>" for x in items) + "</ul></div></details></section>")
        k = name.split("/")[0]
        if k in L and L[k][0]:                       # what the page says until its script has drawn it
            s = re.sub(r'(id="lede">)Loading[^<]*(</p>)', lambda m: m[1] + html.escape(L[k][0], quote=False) + m[2], s)
        write(p, s)
        done += 1
    return f"{len(every)} forecasts and {len(rec)} records written into {done} pages"


JOBS = [stamp, sitemap, log, words]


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
