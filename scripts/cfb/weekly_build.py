#!/usr/bin/env python3
"""CFB weekly slate build: upcoming FBS games + kickoff forecasts + similar-
weather venue history -> site/cfb/data.json (consumed by site/cfb/index.html).

Schedule + betting totals from CollegeFootballData.com (CFBD_API_KEY), read
through scripts/cfb/cfbd_cache.py: cached per endpoint, and when CFBD is down
the cached schedule is used and the page says so -- forecasts still refresh.
Weather from Open-Meteo (16-day horizon). History from
data/cfb/venues_history.json (Power 4 home venues, real closing totals).

Games at Power 4 venues get the full treatment (similar-weather O/U vs each
matched game's own closing total). Other FBS games still show kickoff
forecast, rain/delay outlook, and today's total — forecast-only, no history.

The similar games are matched on wind SPEED; the forecast's wind is also set
against the field where the stadium's direction is on file (venues.BEARING).

No third-party dependencies.
"""
import argparse, functools, json, os, statistics, sys, time
import urllib.error, urllib.request
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

print = functools.partial(print, flush=True)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
for _d in ("..", os.path.join("..", "odds")):
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), _d))
import cfbd_cache as cfbd       # every CFBD call goes through the shared cache
import venues                                        # noqa: E402
import wx                                            # noqa: E402
from prices import consensus_line                    # noqa: E402

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
HISTORY = os.path.join(ROOT, "data", "cfb", "venues_history.json")
OUT = os.path.join(ROOT, "site", "cfb", "data.json")

FC_URL = ("https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}"
          "&hourly=temperature_2m,dew_point_2m,wind_speed_10m,wind_direction_10m,"
          "wind_gusts_10m,snowfall,"
          "cloud_cover,precipitation_probability,relative_humidity_2m,surface_pressure"
          "&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=UTC&forecast_days=16")

P4 = venues.P4
# Real Eastern zone — a fixed -4 offset mislabels every kickoff after DST ends.
ET = ZoneInfo("America/New_York")

# Box-score metrics carried through from the history build. Each is reported
# against two baselines (all FBS games at P4 venues, and this venue's own
# history) and suppressed entirely when the matched sample is too thin.
METRICS = (
    ("pts", "SCORING", 0),
    ("pa",  "PASSING YDS", 0),
    ("ru",  "RUSHING YDS", 0),
    ("cp",  "COMPLETION %", 1),
    ("to",  "TURNOVERS", 1),
    ("fl",  "FUMBLES", 1),
)
MIN_METRIC_N = 12          # below this we show the count, not a percentage


def gv(d, *names):
    for n in names:
        if n in d and d[n] is not None:
            return d[n]
    return None


def get_json(url, tries=5, timeout=45):
    """Open-Meteo fetch with retries (CFBD goes through cfbd_cache, never here)."""
    hdrs = {"User-Agent": "dfsradar-build/1.0", "Accept": "application/json"}
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers=hdrs)
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read())
        except Exception as e:
            if i == tries - 1:
                raise
            wait = 45 if (isinstance(e, urllib.error.HTTPError) and e.code == 429) else 8 * (i + 1)
            print(f"    retry {i+1}/{tries} in {wait}s: {e}")
            time.sleep(wait)


def season_year(now):
    return now.year if now.month >= 2 else now.year - 1


def load_upcoming(window_days=8):
    now = datetime.now(timezone.utc)
    et_now = datetime.now(ET)
    yr = season_year(et_now)
    end = now + timedelta(days=window_days)
    out = []
    # Bowls/CFP (seasonType=postseason) are only scheduled in December; asking
    # the rest of the year spent a CFBD call on every run for an empty list.
    for st in (("regular", "postseason") if et_now.month in (12, 1) else ("regular",)):
        try:
            games = cfbd.get("/games", year=yr, seasonType=st)
        except cfbd.Unavailable:
            if st == "postseason":
                continue           # not published until December
            raise
        for g in games:
            start = gv(g, "startDate", "start_date")
            if not start:
                continue
            hp = gv(g, "homePoints", "home_points")
            if hp is not None or gv(g, "completed"):
                continue
            hc = (gv(g, "homeClassification", "home_division") or "").lower()
            ac = (gv(g, "awayClassification", "away_division") or "").lower()
            if hc != "fbs" and ac != "fbs":
                continue
            # FBS-vs-FCS games behave differently (blowouts, running clocks) and
            # weather moves them less — worth flagging rather than silently mixing in.
            g["_fcs"] = (hc == "fcs" or ac == "fcs")
            try:
                utc = datetime.fromisoformat(start.replace("Z", "+00:00"))
            except ValueError:
                continue
            if not (now - timedelta(hours=6) <= utc <= end):
                continue
            g["_utc"] = utc
            g["_season_type"] = st
            out.append(g)
    print(f"upcoming FBS games in window: {len(out)}")
    return out, yr


def fetch_totals(yr, season_types):
    out = {}
    for st in season_types:
        try:
            recs = cfbd.get("/lines", year=yr, seasonType=st)
        except cfbd.Unavailable as e:
            print(f"lines {st} unavailable ({e})")
            continue
        for rec in recs:
            gid = gv(rec, "id", "gameId", "game_id")
            ous = [gv(l, "overUnder", "over_under") for l in rec.get("lines", [])]
            ous = [float(x) for x in ous if x is not None]
            if gid and ous:
                out[gid] = consensus_line(ous)     # the line most books hang, never a blend
    print(f"cfbd lines: totals for {len(out)} games")
    return out


ESPN_DAY = ("https://site.api.espn.com/apis/site/v2/sports/football/college-football/"
            "scoreboard?groups=80&dates={day}")


def name_bowls(games):
    """Fill in each postseason game's bowl name where CFBD has none. ESPN lists
    them under the same game ids. A bowl without a name is simply unnamed."""
    days = sorted({g["_utc"].astimezone(ET).strftime("%Y%m%d") for g in games
                   if g["_season_type"] == "postseason" and not gv(g, "notes")})
    names = {}
    for d in days:
        try:
            for e in get_json(ESPN_DAY.format(day=d), tries=2, timeout=20).get("events") or []:
                note = (e["competitions"][0].get("notes") or [{}])[0].get("headline")
                if note:
                    names[str(e["id"])] = note
        except Exception as e:
            print(f"  bowl names for {d} unavailable ({type(e).__name__})")
    for g in games:
        if not gv(g, "notes") and str(g["id"]) in names:
            g["notes"] = names[str(g["id"])]
    if days:
        print(f"bowl names: {len(names)} from ESPN for {len(days)} day(s)")


_TEAM_INFO = None
def team_info(yr):
    """{school: {lat, lon, logo, color, ab}} from /teams/fbs — travel badges
    plus the branding (logo/color/abbreviation) the 3D stadium view uses."""
    global _TEAM_INFO
    if _TEAM_INFO is None:
        _TEAM_INFO = {}
        try:
            for t in cfbd.get("/teams/fbs", year=yr):
                loc = gv(t, "location") or {}
                logos = gv(t, "logos") or []
                _TEAM_INFO[gv(t, "school")] = dict(
                    lat=gv(loc, "latitude"), lon=gv(loc, "longitude"),
                    logo=(logos[0] if logos else None),
                    color=gv(t, "color"), ab=gv(t, "abbreviation"))
        except Exception as e:
            print(f"team info unavailable ({e})")
    return _TEAM_INFO


def team_locations(yr):
    return {k: (v["lat"], v["lon"]) for k, v in team_info(yr).items()
            if v["lat"] is not None and v["lon"] is not None}


def miles(a_lat, a_lon, b_lat, b_lon):
    from math import radians, sin, cos, asin, sqrt
    la1, lo1, la2, lo2 = map(radians, (a_lat, a_lon, b_lat, b_lon))
    h = sin((la2 - la1) / 2) ** 2 + cos(la1) * cos(la2) * sin((lo2 - lo1) / 2) ** 2
    return 3956 * 2 * asin(sqrt(h))


def elev_feet(v):
    """CFBD venue elevation, unit-ambiguous — normalize to feet."""
    try:
        v = float(v)
    except (TypeError, ValueError):
        return None
    return v if v >= 2600 else v * 3.28084


_VENUES = None
def venue_meta(vid):
    global _VENUES
    if _VENUES is None:
        _VENUES = {v["id"]: v for v in cfbd.get("/venues")}
    return _VENUES.get(vid)


_FC = {}
def forecast(lat, lon):
    k = (round(lat, 3), round(lon, 3))
    if k not in _FC:
        _FC[k] = get_json(wx.om(FC_URL.format(lat=lat, lon=lon)))
        time.sleep(0.8)
    return _FC[k]


def prefetch_forecasts(points, size=40):
    """Fetch many venues' forecasts per Open-Meteo request (it takes comma-
    separated coordinates and answers with a list in the same order), so
    forecast() then answers from memory. One request per venue meant ~110
    TLS handshakes on a Saturday slate; when each stalls for the 45-second
    timeout, as they did on Sept 25, 2026, the build cannot finish inside
    the job's time limit. Any batch that fails is left to forecast()."""
    todo, seen = [], set()
    for lat, lon in points:
        k = (round(lat, 3), round(lon, 3))
        if k not in _FC and k not in seen:
            seen.add(k)
            todo.append((k, lat, lon))
    got = 0
    for i in range(0, len(todo), size):
        chunk = todo[i:i + size]
        url = FC_URL.format(lat=",".join(str(p[1]) for p in chunk),
                            lon=",".join(str(p[2]) for p in chunk))
        try:
            res = get_json(wx.om(url))
        except Exception as e:
            print(f"    forecast batch of {len(chunk)} failed ({e}) — fetching those one by one")
            continue
        res = res if isinstance(res, list) else [res]
        if len(res) != len(chunk) or not all(
                isinstance(r, dict) and "hourly" in r and int(r.get("location_id") or 0) == j
                for j, r in enumerate(res)):
            print(f"    forecast batch answered {len(res)} of {len(chunk)} venues — fetching those one by one")
            continue
        for (k, _, _), r in zip(chunk, res):
            _FC[k] = r
        got += len(chunk)
        time.sleep(0.8)
    print(f"  forecasts: {got} of {len(todo)} venues in {-(-len(todo) // size)} request(s)")


def feels_like(temp, rh, wind):
    """Heat index when it's warm and humid, wind chill when it's cold and windy.

    Both are the standard NWS formulas; outside their valid ranges the honest
    answer is just the air temperature.
    """
    if temp is None:
        return None
    if temp >= 80 and rh is not None:
        t, r = float(temp), float(rh)
        hi = (-42.379 + 2.04901523 * t + 10.14333127 * r
              - 0.22475541 * t * r - 0.00683783 * t * t
              - 0.05481717 * r * r + 0.00122874 * t * t * r
              + 0.00085282 * t * r * r - 0.00000199 * t * t * r * r)
        if r < 13 and 80 <= t <= 112:
            hi -= ((13 - r) / 4) * ((17 - abs(t - 95)) / 17) ** 0.5
        elif r > 85 and 80 <= t <= 87:
            hi += ((r - 85) / 10) * ((87 - t) / 5)
        return round(max(hi, t))
    if temp <= 50 and wind and wind >= 3:
        t, v = float(temp), float(wind)
        wc = 35.74 + 0.6215 * t - 35.75 * v ** 0.16 + 0.4275 * t * v ** 0.16
        return round(min(wc, t))
    return round(temp)


def weather_edge(temp, wind, rain, dome):
    """One composite score per game, so the slate can be ranked and labelled.

    Most college games have no weather edge at all; saying so plainly is more
    useful than dressing up a 5 mph breeze.
    """
    if dome:
        return dict(score=0, level="indoor")
    w = max(0.0, (wind or 0) - 10) * 1.2
    r = max(0.0, (rain or 0) - 25) * 0.14
    c = max(0.0, 45 - temp) * 0.45 if temp is not None else 0.0
    h = max(0.0, temp - 88) * 0.5 if temp is not None else 0.0
    score = round(w + r + c + h, 1)
    level = ("severe" if score >= 14 else "elevated" if score >= 8
             else "watch" if score >= 3 else "none")
    return dict(score=score, level=level)


# Every metric drifts across sixteen seasons, not just scoring -- turnovers ran
# 3.4 a game in 2010 and 2.4 in 2025. The history file ships era factors for
# points only, so the rest are derived here from the history itself: one factor
# per season per metric, mapping that season onto the reference season. Without
# this, a matched sample that happens to skew old reads as a weather effect.
_ERA_CACHE = {}
_ERA_LEAGUE = {}      # era-adjusted league baseline per metric
_ERA_VENUE = {}       # era-adjusted per-venue baseline, keyed by venue id


def _season_of(d):
    """History dates are YYYYMMDD; a January game belongs to the prior season."""
    y, m = int(d[:4]), int(d[4:6])
    return y - 1 if m < 2 else y


def build_era(hist_all):
    """{metric: {season: factor}} from every game in the history."""
    if _ERA_CACHE:
        return _ERA_CACHE
    keys = [k for k, _, _ in METRICS if k != "pts"]
    buckets = {k: {} for k in keys}
    for vid, v in hist_all.items():
        if vid.startswith("_"):
            continue
        for g in v.get("games") or []:
            s = _season_of(g["d"])
            for k in keys:
                if g.get(k) is not None:
                    buckets[k].setdefault(s, []).append(g[k])
    ref_season = max((int(s) for s in (hist_all.get("_era") or {})), default=None)
    for k, by_season in buckets.items():
        means = {s: statistics.mean(v) for s, v in by_season.items() if len(v) >= 30}
        ref = means.get(ref_season) or (statistics.mean(means.values()) if means else 0)
        _ERA_CACHE[k] = {s: (ref / m if m else 1.0) for s, m in means.items()} if ref else {}

    # A sample normalized to the reference season has to be compared against a
    # baseline normalized the same way, or the adjustment just moves the bias
    # from the numerator to the denominator. Rebuild both baselines in the
    # same units as _vals() now returns.
    pooled = {k: [] for k in keys}
    for vid, v in hist_all.items():
        if vid.startswith("_"):
            continue
        per_venue = {k: [] for k in keys}
        for g in v.get("games") or []:
            f_season = _season_of(g["d"])
            for k in keys:
                if g.get(k) is not None:
                    adj = g[k] * _ERA_CACHE[k].get(f_season, 1.0)
                    per_venue[k].append(adj)
                    pooled[k].append(adj)
        _ERA_VENUE[vid] = {k: (round(statistics.mean(x), 1) if x else None)
                           for k, x in per_venue.items()}
    _ERA_LEAGUE.update({k: (round(statistics.mean(x), 1) if x else None)
                        for k, x in pooled.items()})
    return _ERA_CACHE


def _vals(rows, key):
    if key == "pts":
        # era-normalized points when the history carries them, raw otherwise
        return [r.get("epts", r["pts"]) for r in rows if r.get("epts", r.get("pts")) is not None]
    era = _ERA_CACHE.get(key) or {}
    out = []
    for r in rows:
        v = r.get(key)
        if v is None:
            continue
        out.append(v * era.get(_season_of(r["d"]), 1.0))
    return out


def metric_block(rows, hist_avg, league, dome, vid=None):
    """Each metric vs both baselines, or an honest blank when the sample is thin.

    Points baselines already ship era-adjusted (the history averages epts);
    the rest are adjusted here so numerator and denominator share units.
    """
    out = []
    for key, label, nd in METRICS:
        vals = _vals(rows, key)
        n = len(vals)
        cur = round(statistics.mean(vals), nd) if n else None
        if key == "pts":
            lg = league.get(key)
            vn = (hist_avg or {}).get(key)
        else:
            lg = _ERA_LEAGUE.get(key, league.get(key))
            vn = (_ERA_VENUE.get(str(vid)) or {}).get(key, (hist_avg or {}).get(key))
        def pct(base):
            if dome or cur is None or not base or n < MIN_METRIC_N:
                return None
            return round((cur - base) / base * 100)
        out.append(dict(k=key, label=label, n=n, cur=cur,
                        lgAvg=lg, vnAvg=vn,
                        lgPct=pct(lg), vnPct=pct(vn)))
    return out


def match_games(hist_games, temp, wind, dome):
    if dome:
        return hist_games, "indoor games (domed venue)"
    for dt, dw in ((6, 4), (8, 6), (12, 8), (15, 99)):
        rows = [g for g in hist_games
                if abs(g["t"] - temp) <= dt and abs(g["w"] - wind) <= dw]
        if len(rows) >= 10:
            note = f"±{dt}° temp, ±{dw} mph wind" if dw < 99 else f"±{dt}° temp (widened)"
            return rows, note
    return rows, "small sample — widest window"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--offline", action="store_true")
    args = ap.parse_args()

    hist_all = json.load(open(HISTORY)) if os.path.exists(HISTORY) else None
    if not hist_all:
        sys.exit("data/cfb/venues_history.json missing — run the CFB history workflow first.")
    league = hist_all["_league"]
    build_era(hist_all)

    upcoming, yr = ([], season_year(datetime.now(ET))) if args.offline else load_upcoming()
    sts = sorted({g["_season_type"] for g in upcoming}) or ["regular"]
    name_bowls(upcoming)
    totals = {} if (args.offline or not upcoming) else fetch_totals(yr, sts)

    pts = []
    for g in upcoming:
        vid = gv(g, "venueId", "venue_id")
        meta = venue_meta(vid) if vid else None
        if meta and gv(meta, "latitude") is not None:
            pts.append((meta["latitude"], meta["longitude"]))
    prefetch_forecasts(pts)

    games, skipped = [], 0
    for g in upcoming:
        home, away = gv(g, "homeTeam", "home_team"), gv(g, "awayTeam", "away_team")
        vid = gv(g, "venueId", "venue_id")
        if not home or not away or not vid:
            skipped += 1
            continue
        hist = hist_all.get(str(vid))
        meta = venue_meta(vid)
        if not meta or gv(meta, "latitude") is None:
            skipped += 1
            continue
        lat, lon = meta["latitude"], meta["longitude"]
        tz = gv(meta, "timezone") or "America/New_York"
        dome = bool(gv(meta, "dome"))
        vname = venues.NAME.get(vid) or gv(meta, "name") or "?"
        bearing = venues.BEARING.get(vid)
        bowl = g["_season_type"] == "postseason"
        hconf = gv(g, "homeConference", "home_conference")
        aconf = gv(g, "awayConference", "away_conference")
        conf = hconf if hconf in P4 else (aconf if aconf in P4 else "Other")
        utc = g["_utc"]
        local = utc.astimezone(ZoneInfo(tz))
        et_dt = utc.astimezone(ET)
        tbd = bool(gv(g, "startTimeTBD", "start_time_tbd"))

        fc = forecast(lat, lon)
        h = fc["hourly"]
        want = utc.strftime("%Y-%m-%dT%H")
        idx = next((i for i, t in enumerate(h["time"]) if t.startswith(want)), None)
        if idx is None:
            skipped += 1
            continue
        temp = round(h["temperature_2m"][idx]); dew = round(h["dew_point_2m"][idx])
        wind = round(h["wind_speed_10m"][idx])
        wdir = h.get("wind_direction_10m", [None] * len(h["time"]))[idx]
        cloud = h["cloud_cover"][idx]; pp = h["precipitation_probability"][idx]
        rh = h["relative_humidity_2m"][idx]; pres = h["surface_pressure"][idx]
        snow_h = h.get("snowfall") or [None] * len(h["time"])
        gust_h = h.get("wind_gusts_10m") or [None] * len(h["time"])
        icon, sky = ("🏟️", "Indoor") if dome else wx.sky_word(cloud, pp, local.hour, temp, snow_h[idx])
        ax = None if dome or bearing is None or wdir is None else round(wx.axis_angle(wdir, bearing))

        hourly = []
        if not dome:
            for off in range(-1, 4):
                j = idx + off
                if j < 0 or j >= len(h["time"]):
                    continue
                hh = datetime.fromisoformat(h["time"][j] + ":00+00:00" if len(h["time"][j]) == 13 else h["time"][j]).replace(tzinfo=timezone.utc)
                loc_h = hh.astimezone(ZoneInfo(tz))
                ic, _ = wx.sky_word(h["cloud_cover"][j], h["precipitation_probability"][j], loc_h.hour,
                                    h["temperature_2m"][j], snow_h[j])
                wd_j = (h.get("wind_direction_10m") or [None] * len(h["time"]))[j]
                hourly.append(dict(
                    lab=hh.astimezone(ET).strftime("%-I %p"), fp=(off == 0), c=ic,
                    t=round(h["temperature_2m"][j]), w=round(h["wind_speed_10m"][j]),
                    g=None if gust_h[j] is None else max(round(gust_h[j]), round(h["wind_speed_10m"][j])),
                    ax=None if bearing is None or wd_j is None else round(wx.axis_angle(wd_j, bearing)),
                    rain=None if h["precipitation_probability"][j] is None else round(h["precipitation_probability"][j]),
                    rh=None if h["relative_humidity_2m"][j] is None else round(h["relative_humidity_2m"][j])))
        delay = None
        if not dome and hourly:
            # kickoff onward: the hour before is shown, but it isn't the game
            game_h = hourly[next((i for i, x in enumerate(hourly) if x["fp"]), 0):]
            worst = max((x["rain"] or 0) for x in game_h)
            delay = dict(level=("clear" if worst < 20 else "watch" if worst < 45
                                else "likely" if worst < 70 else "severe"), pct=worst)

        today_line = totals.get(g["id"])
        badges = []
        tl = team_locations(yr).get(away)
        if tl:
            try:
                d_mi = miles(tl[0], tl[1], lat, lon)
                if d_mi >= 1200:
                    badges.append(dict(k="LONG HAUL",
                                       txt=f"{away} travels {round(d_mi):,} miles"))
            except Exception:
                pass
        ef = elev_feet(gv(meta, "elevation"))
        if ef and ef >= 4000:
            badges.append(dict(k="ALTITUDE", txt=f"{round(ef):,} ft — thin air, tired legs"))
        base = dict(
            id=str(g["id"]), away=away, home=home, week=gv(g, "week"), conf=conf,
            p4=venues.power((home, hconf), (away, aconf)), stadium=vname,
            neutral=bool(gv(g, "neutralSite", "neutral_site")),
            stage="Bowl season" if bowl else None,       # CFBD calls every bowl "week 1"
            bowl=(gv(g, "notes") or None) if bowl else None,
            day=et_dt.strftime("%a %b %-d"),
            time="TBD" if tbd else et_dt.strftime("%-I:%M %p ET"),
            sortTime=utc.isoformat(),
            temp=temp, dew=dew, wind=0 if dome else wind,
            windLabel="ROOF/DOME" if dome else f"{wind} mph wind",
            sky=sky, skyIcon=icon, dome=dome,
            rain=None if pp is None else round(pp),
            rh=None if rh is None else round(rh),
            pres=None if pres is None else round(pres),
            feels=None if dome else feels_like(temp, rh, wind),
            edge=weather_edge(None if dome else temp, wind, pp, dome),
            fcs=bool(g.get("_fcs")),
            hourly=hourly or None, delay=delay, total=today_line,
            badges=badges or None,
            windDir=None if (dome or wdir is None) else round(wdir),
            gust=None if dome or gust_h[idx] is None else max(round(gust_h[idx]), wind),
            wet=None if dome else wx.wet(temp, snow_h[idx]),
            bearing=None if dome else bearing, ax=ax,
            windClass=None if ax is None else wx.wind_class(ax),
            kickHour=local.hour,
            awayLogo=(team_info(yr).get(away) or {}).get("logo"),
            homeLogo=(team_info(yr).get(home) or {}).get("logo"),
            awayColor=(team_info(yr).get(away) or {}).get("color"),
            homeColor=(team_info(yr).get(home) or {}).get("color"),
            awayAb=(team_info(yr).get(away) or {}).get("ab") or away[:4].upper(),
            homeAb=(team_info(yr).get(home) or {}).get("ab") or home[:4].upper())

        if hist:
            rows, note = match_games(hist["games"], temp, wind, dome)
            n = len(rows)
            pts_vals = _vals(rows, "pts")
            m_pts = statistics.mean(pts_vals) if pts_vals else 0
            avg_pts = hist["avg"].get("pts") or league.get("pts")
            lined = [x for x in rows if x.get("res")]
            overs = sum(1 for x in lined if x["res"] == "over")
            unders = sum(1 for x in lined if x["res"] == "under")
            base.update(
                sample=n,
                # None, not 0: below MIN_METRIC_N a headline % reads as a signal
                # when it is really just noise. The page renders None as "PTS —".
                pts=(round((m_pts - avg_pts) / avg_pts * 100)
                     if avg_pts and n >= MIN_METRIC_N and not dome else
                     (0 if dome else None)),
                ptsGm=(round(m_pts, 1) if n else None), ptsStad=avg_pts,
                metrics=metric_block(rows, hist.get("avg"), league, dome, vid),
                venueN=hist["avg"].get("n", 0),
                ou=dict(over=round(overs / len(lined) * 100) if lined else 0,
                        under=round(unders / len(lined) * 100) if lined else 0,
                        push=round((len(lined) - overs - unders) / len(lined) * 100) if lined else 0,
                        n=len(lined)),
                # no per-stadium wind factor: the spread between stadiums is what
                # chance alone produces (see venue_test in scripts/pro/cfb_wx.py)
                note=note,
                matches=[dict(d=x["d"], t=x["t"], w=x["w"], pts=x["pts"],
                              line=x["line"], res=x["res"])
                         for x in sorted(rows, key=lambda x: x["d"], reverse=True)[:12]])
        else:
            base.update(sample=0, pts=None, ptsGm=0, ptsStad=0, metrics=[], venueN=0,
                        ou=dict(over=0, under=0, push=0, n=0),
                        note="forecast only — no venue history", matches=[])
        games.append(base)

    if skipped:
        print(f"skipped {skipped} games (no venue/coords/forecast slot)")

    parts = []
    live = [g for g in games if not g["dome"]]
    bowls = any(g["stage"] for g in games)
    p4live = live if bowls else ([g for g in live if g["p4"]] or live)
    vs = lambda g: f"{g['away']} {'vs' if g['neutral'] else '@'} {g['home']}"
    if live:
        cold = min(live, key=lambda g: g["temp"])
        windy = max(p4live, key=lambda g: g["wind"])
        parts.append(f"Coldest kickoff: {cold['temp']}° for {vs(cold)}.")
        if windy["wind"] >= 12:
            parts.append(f"Wind watch: {windy['wind']} mph for {vs(windy)} at {windy['stadium']}.")
        wet = sorted([g for g in p4live if (g.get('rain') or 0) >= 45], key=lambda x: -x['rain'])[:4]
        for word, kinds in (("Snow risk", ("snow",)), ("Rain or snow", ("mix",)), ("Rain risk", ("rain", None))):
            hit = [g for g in wet if g.get("wet") in kinds]
            if hit:
                parts.append(f"{word}: " + ", ".join(f"{vs(g)} ({g['rain']}%)" for g in hit) + ".")
        if not wet:
            parts.append("No serious rain or snow " + ("in the bowls ahead." if bowls else "on the Power 4 slate."))
    domes = sum(1 for g in games if g["dome"])
    if domes:
        parts.append(f"{domes} game{'s' if domes > 1 else ''} indoors — weather-neutral.")

    counts = {k: 0 for k in ("severe", "elevated", "watch", "none", "indoor")}
    for g in games:
        counts[(g.get("edge") or {}).get("level", "none")] += 1
    if counts["none"] and not counts["severe"] and not counts["elevated"]:
        parts.append("Most of this slate is weather-neutral.")

    payload = dict(generated=datetime.now(ET).strftime("%Y-%m-%d %H:%M ET"),
                   league=league, seasons=hist_all.get("_seasons"),
                   era=hist_all.get("_era") and True or False,
                   counts=counts, tz="ET",
                   label=games and min(games, key=lambda x: x["sortTime"])["stage"] or None,
                   brief=" ".join(parts),
                   games=sorted(games, key=lambda x: x["sortTime"]))
    st = cfbd.status()
    if st:
        # Built from cached CFBD data: forecasts are fresh, schedule/lines are
        # not. Say so where the page already renders text (the brief).
        payload["stale"] = True
        payload["status"] = st
        payload["brief"] = (f"⚠ {cfbd.stale_note()} Kickoff forecasts refreshed "
                            f"{payload['generated']}. " + payload["brief"]).strip()
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(payload, f, separators=(",", ":"))
    print(f"Wrote {OUT}: {len(games)} games")


def drop_played(path=OUT, grace_hours=4):
    """Last-good slate kept during an outage: remove games that have already
    been played (kickoff + grace in the past) so they can't read as upcoming,
    and recount the summary chips from what is left."""
    try:
        with open(path) as f:
            d = json.load(f)
    except Exception:
        return
    cut = datetime.now(timezone.utc) - timedelta(hours=grace_hours)
    def upcoming(g):
        try:
            return datetime.fromisoformat(str(g.get("sortTime"))) >= cut
        except ValueError:
            return True
    games = d.get("games") or []
    kept = [g for g in games if upcoming(g)]
    if len(kept) == len(games):
        return
    counts = {k: 0 for k in ("severe", "elevated", "watch", "none", "indoor")}
    for g in kept:                       # same rule main() uses
        lvl = (g.get("edge") or {}).get("level", "none")
        counts[lvl if lvl in counts else "none"] += 1
    d.update(games=kept, counts=counts)
    with open(path, "w") as f:
        json.dump(d, f, separators=(",", ":"))
    print(f"outage: removed {len(games) - len(kept)} played game(s) from the kept slate")


def run():
    try:
        main()
    except cfbd.Unavailable as e:
        # No cached schedule to fall back on: keep last build, but label it
        # and drop games that have since been played.
        cfbd.mark_stale(OUT, e.why, field="brief")
        drop_played()
        print(f"::warning title=CFB free slate not refreshed::{e}")
    finally:
        cfbd.report("cfb free slate")


if __name__ == "__main__":
    run()
