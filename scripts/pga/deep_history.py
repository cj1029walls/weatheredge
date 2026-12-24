#!/usr/bin/env python3
"""PGA deep history -> data/pga/deep.json

Player results for every PGA Tour event 2018-present from ESPN's public
scoreboard API, plus event-week weather rebuilt from the Open-Meteo archive
so editions can be tagged WINDY or CALM.

What this feeds:
  * the rating behind the PRO golf board (scripts/pga/rating.py): recent form,
    with a light nudge for results at this course
  * course history on the PRO board and in the Venue Atlas

Positions are ESPN's final leaderboard, with ties sharing the better number
(1 = winner). `order` alone does not: three men tied for 14th come back as 14,
15 and 16.

Weather tagging only where we know the course an edition was played on
(courses.py). Archive lookups are cached in data/pga/wx_cache.json by place and
date, so weekly runs only fetch new editions.

No third-party dependencies.
"""
import functools, json, os, re, sys, time, unicodedata, urllib.request
from datetime import datetime

print = functools.partial(print, flush=True)

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
from courses import ONE_OFF, home
import wx as W
OUT = os.path.join(ROOT, "data", "pga", "deep.json")
WX_CACHE = os.path.join(ROOT, "data", "pga", "wx_cache.json")

SEASONS = list(range(2018, datetime.now().year + 1))   # through the current season
SB_URL = "https://site.web.api.espn.com/apis/site/v2/sports/golf/pga/scoreboard?dates={y}"
ARC_URL = ("https://archive-api.open-meteo.com/v1/archive?latitude={lat}&longitude={lon}"
           "&start_date={d0}&end_date={d1}&hourly=wind_speed_10m,wind_gusts_10m"
           "&wind_speed_unit=mph&timezone={tz}")

# canonical event keys: regex on the (lowercased) ESPN event name.
# Sponsor names churn — the regexes anchor on the stable part.
CANON = [
    (r"sentry|tournament of champions", "sentry"),
    (r"st\.? jude", "st-jude"),
    (r"bmw championship", "bmw"),
    (r"tour championship", "tour-champ"),
    (r"wyndham|raymond james", "wyndham"),              # Sedgefield; renamed for 2027
    (r"bermuda", "bermuda"),
    (r"mexico open|vidanta", "mexico-open"),
    (r"world wide technology|wwt championship", "wwt"),
    (r"\brsm\b", "rsm"),
    (r"black desert|bank of utah", "black-desert"),
    (r"zozo|baycurrent", "japan"),
    (r"sony open", "sony"),
    (r"american express|amex|desert classic|careerbuilder", "amex"),
    (r"farmers insurance|torrey", "torrey"),
    (r"phoenix open|waste management", "phoenix"),
    (r"pebble beach|at&t pro-am", "pebble"),
    (r"genesis invitational|genesis open|riviera", "riviera"),
    (r"cognizant|honda classic", "honda"),
    (r"arnold palmer|bay hill", "bay-hill"),
    (r"players championship", "players"),
    (r"valspar", "valspar"),
    (r"texas open|valero", "valero"),
    (r"masters", "masters"),
    (r"heritage|rbc heritage|harbour town", "harbour-town"),
    (r"zurich classic", "zurich"),
    (r"byron nelson", "byron-nelson"),
    (r"pga championship", "pga-champ"),
    (r"colonial|charles schwab|crowne plaza|fort worth invitational", "colonial"),
    (r"memorial", "memorial"),
    (r"canadian open", "canadian"),
    (r"u\.?s\.? open", "us-open"),
    (r"travelers", "travelers"),
    (r"rocket mortgage|rocket classic", "detroit"),
    # Same event and course under a new sponsor: without one key each, the
    # history would start again with every rename.
    (r"truist|wells fargo", "truist"),                    # Quail Hollow
    (r"myrtle beach", "myrtle-beach"),
    (r"sompo|procore|fortinet|safeway open", "silverado"),
    (r"cadillac championship", "cadillac-championship"),  # Doral
    (r"isco championship", "isco-championship"),
    (r"john deere", "john-deere"),
    (r"scottish open", "scottish"),
    (r"open championship|british open", "the-open"),
    (r"3m open", "3m"),
    (r"barracuda", "barracuda"),
    (r"houston open", "houston"),
    (r"sanderson", "sanderson"),
    (r"shriners", "shriners"),
    (r"barbasol", "barbasol"),
    (r"greenbrier|military tribute", "greenbrier"),
    (r"puerto rico", "puerto-rico"),
    (r"corales|punta cana", "corales"),
    (r"olympic|olympics", "olympics"),
    (r"presidents cup|ryder cup", "team-cup"),
    # ESPN lists the 2026 debut as "Biltmore Championship Asheville"; our
    # schedule says "Biltmore Championship". Without an anchor the two slug
    # differently, the field lookup silently finds nothing, and next year's
    # editions would never file under the same key as this one.
    (r"biltmore", "biltmore"),
    # Next in line for the same bug: the Nov 12-15, 2026 debut in Austin. It was
    # announced as the Good Good Championship and renamed the Austin Championship
    # presented by Compliance Solutions before it was played.
    (r"austin championship|compliance solutions|good good", "austin"),
]

# stable-course coordinates for wind tagging (lat, lon, tz)
EVENT_COORDS = {
    "sentry": (20.999, -156.665, "Pacific/Honolulu"),        # Kapalua
    "st-jude": (35.057, -89.779, "America/Chicago"),         # TPC Southwind
    "tour-champ": (33.740, -84.308, "America/New_York"),     # East Lake
    "wyndham": (36.014, -79.887, "America/New_York"),        # Sedgefield
    "bermuda": (32.253, -64.863, "Atlantic/Bermuda"),        # Port Royal
    "sony": (21.274, -157.777, "Pacific/Honolulu"),          # Waialae
    "torrey": (32.905, -117.245, "America/Los_Angeles"),
    "phoenix": (33.640, -111.911, "America/Phoenix"),        # TPC Scottsdale
    "pebble": (36.567, -121.950, "America/Los_Angeles"),
    "riviera": (34.048, -118.501, "America/Los_Angeles"),
    "honda": (26.823, -80.140, "America/New_York"),          # PGA National
    "bay-hill": (28.462, -81.507, "America/New_York"),
    "players": (30.198, -81.394, "America/New_York"),        # TPC Sawgrass
    "valspar": (28.089, -82.756, "America/New_York"),        # Innisbrook
    "valero": (29.665, -98.400, "America/Chicago"),          # TPC San Antonio
    "masters": (33.503, -82.020, "America/New_York"),        # Augusta
    "harbour-town": (32.139, -80.803, "America/New_York"),
    "byron-nelson": (33.137, -96.726, "America/Chicago"),    # TPC Craig Ranch
    "colonial": (32.709, -97.362, "America/Chicago"),
    "memorial": (40.156, -83.121, "America/New_York"),       # Muirfield Village
    "travelers": (41.632, -72.640, "America/New_York"),      # TPC River Highlands
    "detroit": (42.421, -83.084, "America/Detroit"),
    "john-deere": (41.478, -90.392, "America/Chicago"),
    "3m": (45.177, -93.213, "America/Chicago"),              # TPC Twin Cities
    "houston": (29.773, -95.433, "America/Chicago"),         # Memorial Park
    "sanderson": (32.437, -90.129, "America/Chicago"),
    "shriners": (36.079, -115.283, "America/Los_Angeles"),   # TPC Summerlin
    "puerto-rico": (18.397, -65.836, "America/Puerto_Rico"),
    "corales": (18.565, -68.342, "America/Santo_Domingo"),
    "mexico-open": (20.691, -105.294, "America/Bahia_Banderas"),
    "wwt": (22.903, -110.021, "America/Mazatlan"),
    "amex": (33.672, -116.240, "America/Los_Angeles"),       # La Quinta
    "canadian": (43.840, -80.041, "America/Toronto"),        # TPC Toronto (2025-)
    "scottish": (56.051, -2.809, "Europe/London"),           # The Renaissance Club
    "japan": (35.383, 139.532, "Asia/Tokyo"),                # Yokohama (2025-)
    "zurich": (29.903, -90.189, "America/Chicago"),          # TPC Louisiana
    "truist": (35.116, -80.842, "America/New_York"),         # Quail Hollow
    "myrtle-beach": (33.757, -78.797, "America/New_York"),
    "silverado": (38.348, -122.266, "America/Los_Angeles"),
    "cadillac-championship": (25.814, -80.340, "America/New_York"),
    "isco-championship": (38.238, -85.592, "America/Kentucky/Louisville"),
    "biltmore": (35.438, -82.525, "America/New_York"),
    "austin": (30.293, -97.872, "America/Chicago"),
    "greenbrier": (37.786, -80.308, "America/New_York"),
    "rsm": (31.155, -81.386, "America/New_York"),            # Sea Island
    "black-desert": (37.168, -113.679, "America/Denver"),
}

WINDY_MPH = 12       # avg daytime wind over the event ≥ this -> WINDY edition


def get_json(url, tries=4, timeout=90):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
                "Accept": "application/json, text/plain, */*",
            })
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read())
        except Exception as e:
            if i == tries - 1:
                raise
            print(f"    retry {i+1}/{tries}: {e}")
            time.sleep(6 * (i + 1))


def canon_key(name, year=None):
    n = (name or "").lower()
    for rx, key in CANON:
        if re.search(rx, n):
            # The Sentry left Kapalua for Torrey Pines in 2027
            return "torrey" if key == "sentry" and year and int(year) >= 2027 else key
    return re.sub(r"[^a-z0-9]+", "-", n).strip("-")[:40] or None


def positions(rows):
    """[(name, place, out)] from ESPN's competitor list, ties sharing the better
    place. out = 1 for a player who did not finish (cut, withdrew): they rank
    behind everyone who did."""
    def rounds(c):
        return sum(1 for l in c.get("linescores") or [] if l.get("displayValue") not in (None, "", "-"))

    rows = sorted(rows, key=lambda c: c.get("order") or 10 ** 6)
    full = min(4, max((rounds(c) for c in rows), default=0))
    out, prev, place = [], None, 0
    for i, c in enumerate(rows):
        done = min(rounds(c), full)            # a playoff adds a fifth line
        tie = (c.get("score"), done)
        if tie != prev or c.get("score") in (None, ""):
            place, prev = c.get("order") or (i + 1), tie
        name = (c.get("athlete") or {}).get("displayName")
        if name:
            out.append((name, int(place), int(done < full)))
    return out


def norm_player(s):
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode()
    return re.sub(r"\s+", " ", s).strip()


_WX_FAILS = [0]
def event_wind(key, y, d0, d1, cache):
    """Average 7 AM-6 PM wind over the four days, or None when we don't know
    where the edition was played."""
    co = ONE_OFF.get((key, y)) or (EVENT_COORDS.get(key) if home(key, y) else None)
    if not co:
        return None
    lat, lon, tz = co
    ck = f"{lat},{lon}:{d0}"
    if ck in cache:
        return cache[ck]
    if not W.paid() or _WX_FAILS[0] >= 6:      # no key for the archive, or it isn't answering:
        return None                            # the cache stays clean, so a later run fills it in
    try:
        j = get_json(W.om(ARC_URL.format(lat=lat, lon=lon, d0=d0, d1=d1,
                                         tz=tz.replace("/", "%2F"))), tries=1, timeout=20)
        hrs = j.get("hourly") or {}
        winds = []
        for t, w in zip(hrs.get("time") or [], hrs.get("wind_speed_10m") or []):
            hh = int(t[11:13])
            if w is not None and 7 <= hh <= 18:
                winds.append(w)
        out = round(sum(winds) / len(winds), 1) if winds else None
        cache[ck] = out
        _WX_FAILS[0] = 0
        time.sleep(0.6)
        return out
    except Exception as e:
        _WX_FAILS[0] += 1
        print(f"    wx skip {key} {d0}: {e}")
        return None                # NOT cached — retried on the next run


def main():
    cache = {}
    if os.path.exists(WX_CACHE):
        try:
            cache = json.load(open(WX_CACHE))
        except Exception:
            cache = {}

    events, players = {}, {}
    for y in SEASONS:
        try:
            sb = get_json(SB_URL.format(y=y))
        except Exception as e:
            print(f"season {y}: unavailable ({e})")
            continue
        evs = sb.get("events") or []
        print(f"season {y}: {len(evs)} events")
        for ev in evs:
            name = ev.get("name") or ""
            key = canon_key(name, y)
            if not key or key == "team-cup" or "q-school" in key or key == "hero-world-challenge":
                continue          # match play, a qualifier and a 20-man exhibition
            comps = (ev.get("competitions") or [])
            if not comps:
                continue
            rows = comps[0].get("competitors") or []
            if len(rows) < 20:            # skip TGL/exhibitions/tiny fields
                continue
            date = (ev.get("date") or "")[:10]
            if not date:
                continue
            # already finished only (skip in-progress current event)
            status = ((ev.get("status") or {}).get("type") or {}).get("completed")
            if status is False:
                continue
            n = len(rows)
            e = events.setdefault(key, dict(names=set(), editions={}))
            e["names"].add(name)
            wind = event_wind(key, y, date, _plus3(date), cache)
            e["editions"][str(y)] = dict(d=date, n=n, name=name, wind=wind,
                                         windy=(wind is not None and wind >= WINDY_MPH))
            for ath, pos, gone in positions(rows):
                players.setdefault(norm_player(ath), []).append([key, y, pos, n, gone])

    # trim: players with fewer than 5 career starts add noise and bytes
    players = {p: sorted(rows, key=lambda r: (r[1],))
               for p, rows in players.items() if len(rows) >= 5}
    for e in events.values():
        e["names"] = sorted(e["names"])

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    json.dump(dict(built=datetime.utcnow().strftime("%Y-%m-%d"),
                   seasons=[SEASONS[0], SEASONS[-1]],
                   windyMph=WINDY_MPH, events=events, players=players),
              open(OUT, "w"))
    json.dump(cache, open(WX_CACHE, "w"))
    kb = os.path.getsize(OUT) // 1024
    tagged = sum(1 for e in events.values()
                 for ed in e["editions"].values() if ed["wind"] is not None)
    print(f"wrote {OUT}: {len(events)} events · {len(players)} players · "
          f"{tagged} weather-tagged editions · {kb} KB")


def _plus3(d):
    from datetime import timedelta
    return (datetime.strptime(d, "%Y-%m-%d") + timedelta(days=3)).strftime("%Y-%m-%d")


if __name__ == "__main__":
    main()
