#!/usr/bin/env python3
"""NFL weekly slate build: upcoming games + kickoff forecasts + similar-weather
history -> site/nfl/data.json (consumed by site/nfl/index.html).

Schedule comes from the nflverse games file (includes the full upcoming
season). Weather from Open-Meteo (16-day horizon covers the week). Totals
from The Odds API (same key as MLB — americanfootball_nfl).

The NFL edge over our MLB pipeline: history carries REAL closing totals for
every past game, so O/U hit rates are measured against the lines that
actually existed.

Usage:
  python scripts/nfl/weekly_build.py            # next 8 days
  python scripts/nfl/weekly_build.py --offline  # fixture-free sample guard

No third-party dependencies.
"""
import argparse, csv, functools, io, json, os, re, statistics, sys, time
import urllib.error, urllib.request
from datetime import datetime, timedelta, timezone

print = functools.partial(print, flush=True)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from stadiums import STADIUMS, axis_angle, wind_class, neutral_venue
import ourline                                       # noqa: E402
for _d in ("..", os.path.join("..", "odds")):
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), _d))
import wx                                            # noqa: E402
import effects                                       # noqa: E402
from prices import consensus_line, median_price      # noqa: E402

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
HISTORY = os.path.join(ROOT, "data", "nfl", "stadiums_history.json")
OUT = os.path.join(ROOT, "site", "nfl", "data.json")

GAMES_URL = "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv"
FC_URL = ("https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}"
          "&hourly=temperature_2m,dew_point_2m,wind_speed_10m,wind_direction_10m,"
          "wind_gusts_10m,snowfall,"
          "cloud_cover,precipitation_probability,relative_humidity_2m,surface_pressure"
          "&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch"
          "&timezone={tz}&forecast_days=16")
ODDS_URL = ("https://api.the-odds-api.com/v4/sports/americanfootball_nfl/odds"
            "?apiKey={key}&regions=us&markets=totals&oddsFormat=american")

ODDS_TEAM_NAMES = {
    "Arizona Cardinals":"ARI","Atlanta Falcons":"ATL","Baltimore Ravens":"BAL",
    "Buffalo Bills":"BUF","Carolina Panthers":"CAR","Chicago Bears":"CHI",
    "Cincinnati Bengals":"CIN","Cleveland Browns":"CLE","Dallas Cowboys":"DAL",
    "Denver Broncos":"DEN","Detroit Lions":"DET","Green Bay Packers":"GB",
    "Houston Texans":"HOU","Indianapolis Colts":"IND","Jacksonville Jaguars":"JAX",
    "Kansas City Chiefs":"KC","Las Vegas Raiders":"LV","Los Angeles Chargers":"LAC",
    "Los Angeles Rams":"LA","Miami Dolphins":"MIA","Minnesota Vikings":"MIN",
    "New England Patriots":"NE","New Orleans Saints":"NO","New York Giants":"NYG",
    "New York Jets":"NYJ","Philadelphia Eagles":"PHI","Pittsburgh Steelers":"PIT",
    "San Francisco 49ers":"SF","Seattle Seahawks":"SEA","Tampa Bay Buccaneers":"TB",
    "Tennessee Titans":"TEN","Washington Commanders":"WAS",
}

from zoneinfo import ZoneInfo
ET = ZoneInfo("America/New_York")  # real Eastern time: a fixed UTC-4 is an hour off from Nov 1 (DST ends)
ET_OFFSETS = {"America/New_York": 0, "America/Detroit": 0, "America/Chicago": -1,
              "America/Denver": -2, "America/Phoenix": -2, "America/Los_Angeles": -3,
              "America/Indiana/Indianapolis": 0}


# Neutral-site games (international series, Super Bowl) must not borrow the
# designated home team's stadium: nflverse flags them location="Neutral" and
# names the real venue in `stadium`. Resolve that name against our stadium
# table (covers Super Bowls and relocated US games); anything else is skipped
# loudly rather than shown with the wrong city's weather.
def _vkey(s):
    return re.sub(r"[^a-z0-9]", "", (s or "").lower())

VENUE_TO_TEAM = {_vkey(m["name"]): code for code, m in STADIUMS.items()}
VENUE_TO_TEAM[_vkey("NRG Stadium")] = "HOU"          # Reliant Stadium again since Aug 2026


def get_json(url, tries=5):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "dfsradar-build/1.0"})
            with urllib.request.urlopen(req, timeout=45) as r:
                return json.loads(r.read())
        except Exception as e:
            if i == tries - 1:
                raise
            wait = 45 if (isinstance(e, urllib.error.HTTPError) and e.code == 429) else 8 * (i + 1)
            print(f"    retry {i+1}/{tries} in {wait}s: {e}")
            time.sleep(wait)


def fetch_book_totals():
    key = (os.environ.get("ODDS_API_KEY") or "").strip()
    if not key:
        print("odds api: no key — no live totals")
        return {}
    try:
        events = get_json(ODDS_URL.format(key=key), tries=3)
    except Exception as e:
        print(f"odds api unavailable ({e})")
        return {}
    out, now, live = {}, datetime.now(timezone.utc), 0
    for ev in events:
        a, h = ODDS_TEAM_NAMES.get(ev.get("away_team")), ODDS_TEAM_NAMES.get(ev.get("home_team"))
        if not a or not h:
            continue
        try:   # a game in play is priced live (points still to come), not the game total
            if datetime.fromisoformat(str(ev.get("commence_time")).replace("Z", "+00:00")) <= now:
                live += 1
                continue
        except ValueError:
            continue
        pts = [oc["point"] for bk in ev.get("bookmakers", []) for mk in bk.get("markets", [])
               if mk.get("key") == "totals" for oc in mk.get("outcomes", [])
               if oc.get("name") == "Over" and oc.get("point") is not None]
        if pts:
            line = consensus_line(pts)              # the line most books hang, never a blend like 48.25
            under = median_price([oc.get("price") for bk in ev.get("bookmakers", []) for mk in bk.get("markets", [])
                                  if mk.get("key") == "totals" for oc in mk.get("outcomes", [])
                                  if oc.get("name") == "Under" and oc.get("point") == line])
            out[f"{a}@{h}"] = (line, under)
    unmapped = sorted({n for ev in events for n in (ev.get("away_team"), ev.get("home_team"))
                       if n and n not in ODDS_TEAM_NAMES})
    if unmapped:
        print(f"::warning::odds api: unmapped NFL team names {unmapped} — no live total for those games")
    print(f"odds api: totals for {len(out)} NFL games"
          + (f" ({live} in play skipped)" if live else ""))
    return out


def load_upcoming(window_days=8):
    raw = urllib.request.urlopen(
        urllib.request.Request(GAMES_URL, headers={"User-Agent": "dfsradar-build/1.0"}),
        timeout=90).read()
    rows = list(csv.DictReader(io.TextIOWrapper(io.BytesIO(raw), encoding="utf-8")))
    today = datetime.now(ET).date()
    end = today + timedelta(days=window_days)
    out = []
    for r in rows:
        day = r.get("gameday") or ""
        try:
            d = datetime.strptime(day, "%Y-%m-%d").date()
        except ValueError:
            continue
        if not (today <= d <= end):
            continue
        if r.get("home_score"):
            continue                       # already played
        out.append(r)
    print(f"upcoming games in window: {len(out)}")
    # One NFL week at a time, like the PRO board: from Wednesday on, the 8-day
    # window also reaches NEXT Thursday's game, which put an 8-day-out forecast
    # into this week's slate (and often into the brief's coldest/windiest line).
    if out:
        first = min(out, key=lambda r: (r.get("gameday") or "", r.get("gametime") or ""))
        wk = (first.get("season"), first.get("week"))
        kept = [r for r in out if (r.get("season"), r.get("week")) == wk]
        if len(kept) != len(out):
            print(f"locked to season {wk[0]} week {wk[1]}: {len(kept)} of {len(out)} games")
        out = kept
    return out


_FC = {}
def forecast(meta, until):
    k = meta["name"]
    if not wx.reaches(_FC.get(k), until):
        url = FC_URL.format(lat=meta["lat"], lon=meta["lon"], tz=meta["tz"].replace("/", "%2F"))
        _FC[k] = wx.forecast(get_json, url, meta["lat"], meta["lon"], meta["tz"], until)
        time.sleep(1)
    return _FC[k]


def where(r):
    """(stadium record, its key in our history, neutral site?). No record: no venue on file."""
    if (r.get("location") or "Home") == "Home":
        return STADIUMS.get(r["home_team"]), r["home_team"], False
    site = VENUE_TO_TEAM.get(_vkey(r.get("stadium")))
    return (STADIUMS.get(site) if site else neutral_venue(r.get("stadium"))), site, True      # e.g. Rio, London


def weather_effect(football, nums, temp, wind, rain, snow):
    """What this weather does, in percent against a calm, mild, dry day: points,
    passing yards, receiving yards and kicking points. One size for the whole
    league -- differences between stadiums and between players are chance (see
    scripts/effects.py and ourline.py). Running does not move, so it isn't here."""
    out = dict(pts=football.pct("pts", temp, wind, rain, snow))
    if nums:
        out.update({k: nums.fx(k, temp, wind, rain, snow) for k in ("pass", "rec", "kick")})
    return out


STAGE = dict(WC="Wild Card weekend", DIV="Divisional round", CON="Conference championships",
             SB="Super Bowl")


def match_games(hist_games, temp, wind, ax, dome):
    if dome:
        return [g for g in hist_games if g.get("dome")], "indoor games (roof closed)"
    wc = wind_class(ax)
    pool = [g for g in hist_games if not g.get("dome")]
    rows = []
    for dt, dw, use_class in ((10, 6, True), (12, 8, True), (12, 8, False)):
        rows = [g for g in pool
                if abs(g["t"] - temp) <= dt and abs(g["w"] - wind) <= dw
                and (not use_class or wind_class(g["ax"]) == wc)]
        if len(rows) >= 10:
            break
    return rows, f"±{dt}° temp, ±{dw} mph" + (f", {wc} wind" if use_class else "")


TZ_HRS = {"America/New_York": -5, "America/Detroit": -5, "America/Chicago": -6,
          "America/Denver": -7, "America/Phoenix": -7, "America/Los_Angeles": -8}

def _tz(team):
    st = STADIUMS.get(team)
    return TZ_HRS.get(st["tz"], -5) if st else -5

def schedule_notes(r, away, home):
    """Rest and travel, as facts. They used to carry league records ("97-96
    against the spread"), and one was a call; replayed from 1999 none of them
    is worth more than a coin flip, so they are here to read, not to bet."""
    out = []
    try:
        ar, hr = int(r.get("away_rest") or 7), int(r.get("home_rest") or 7)
    except ValueError:
        ar = hr = 7
    for team, days, other in ((away, ar, hr), (home, hr, ar)):
        if days <= 5:
            out.append(dict(k="SHORT WEEK", team=team, txt=f"{team} on {days} days' rest"))
        elif days >= 13:
            out.append(dict(k="OFF BYE", team=team, txt=f"{team} off the bye"))
        elif days - other >= 4:
            out.append(dict(k="MORE REST", team=team, txt=f"{team} with {days - other} more days' rest"))
    if (r.get("location") or "Home") == "Home":        # means nothing at a neutral or overseas site
        a_tz, h_tz = _tz(away), _tz(home)
        try:
            kick_et = int((r.get("gametime") or "13:00").split(":")[0])
        except ValueError:
            kick_et = 13
        if a_tz <= -7 and kick_et <= 13:
            out.append(dict(k="EARLY START", team=away, txt=f"{away} kicks off at {kick_et + a_tz + 5}:00 AM on its own clock"
                            if kick_et + a_tz + 5 < 12 else f"{away} plays early on its own clock"))
        elif a_tz == -5 and h_tz - a_tz <= -2:
            out.append(dict(k="CROSS-COUNTRY", team=away, txt=f"{away} travels {abs(h_tz - a_tz)} time zones west"))
    return dict(badges=out, rest=dict(away=ar, home=hr))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--offline", action="store_true")
    args = ap.parse_args()

    hist_all = json.load(open(HISTORY)) if os.path.exists(HISTORY) else None
    if not hist_all:
        sys.exit("data/nfl/stadiums_history.json missing — run the NFL history workflow first.")
    league = hist_all["_league"]
    football = effects.Football(hist_all)
    try:
        nums = ourline.Numbers()
    except Exception as e:
        print(f"::warning::no player weather effects ({type(e).__name__}) — points only")
        nums = None
    print(f"weather effect on points: {football.coef.get('pts')} from {football.n.get('pts')} outdoor games")
    upcoming = [] if args.offline else load_upcoming()
    totals = {} if args.offline else fetch_book_totals()

    places = [m for m, _, _ in map(where, upcoming) if m]
    _FC.update(wx.prefetch(get_json, FC_URL, [(m["name"], m["lat"], m["lon"], m["tz"]) for m in places]))
    games, held, before = [], [], wx.last_page(OUT)
    for r in upcoming:
        home, away = r["home_team"], r["away_team"]
        meta, site, neutral = where(r)
        if not meta:
            if neutral:
                print(f"::warning::{away}@{home} {r.get('gameday')} is a neutral-site game at "
                      f"'{r.get('stadium')}' — no venue on file, card skipped (not shown "
                      f"with {home}'s home-stadium weather). Add it to NEUTRAL_VENUES.")
            continue
        gt = r.get("gametime") or "13:00"
        try:
            et_h, et_m = int(gt.split(":")[0]), int(gt.split(":")[1])
        except (ValueError, IndexError):
            et_h, et_m = 13, 0
        day = r["gameday"]
        d_obj = datetime.strptime(day, "%Y-%m-%d")
        # kickoff in the venue's own clock (DST-correct, and right for venues
        # outside the US where a fixed offset table can't be)
        kick_local = datetime(d_obj.year, d_obj.month, d_obj.day, et_h, et_m,
                              tzinfo=ET).astimezone(ZoneInfo(meta["tz"]))
        local_h = kick_local.hour
        roof = meta["roof"]
        dome = roof == "dome" or (roof == "retract")   # retractables default closed for NFL

        gid = f"{away.lower()}-{home.lower()}-{day.replace('-','')}"
        try:
            fc = forecast(meta, kick_local + timedelta(hours=3))
        except Exception:
            # Open-Meteo is refusing and the backup covers the United States only:
            # a game in London keeps the forecast it had
            if gid not in before:
                raise
            games.append(before[gid])
            held.append(f"{away}@{home}")
            continue
        h = fc["hourly"]
        want = f"{kick_local.strftime('%Y-%m-%d')}T{local_h:02d}"
        idx = next((i for i, t in enumerate(h["time"]) if t.startswith(want)), None)
        if idx is None:
            print(f"  no forecast slot for {away}@{home} {want} — beyond horizon?")
            continue
        temp = round(h["temperature_2m"][idx]); dew = round(h["dew_point_2m"][idx])
        wind = round(h["wind_speed_10m"][idx]); wdir = h["wind_direction_10m"][idx]
        cloud = h["cloud_cover"][idx]; pp = h["precipitation_probability"][idx]
        rh = h["relative_humidity_2m"][idx]; pres = h["surface_pressure"][idx]
        axis_known = meta.get("bearing") is not None
        ax = round(axis_angle(wdir, meta["bearing"])) if axis_known else None
        snow_h = h.get("snowfall") or [None] * len(h["time"])
        gust_h = h.get("wind_gusts_10m") or [None] * len(h["time"])
        chance = max((x for x in h["precipitation_probability"][idx:idx + 4] if x is not None), default=0)   # to +3h
        count_on = wx.expect(h["wind_speed_10m"][idx], (kick_local - datetime.now(ET)).total_seconds() / 3600,
                             chance, sum(x or 0 for x in snow_h[idx:idx + 4]))
        fx = None if dome else weather_effect(football, nums, temp, *count_on)
        icon, sky = ("🏟️", "Indoor") if dome else wx.sky_word(cloud, pp, local_h, temp, snow_h[idx])

        hourly = []
        if not dome:
            for off in range(-1, 4):
                j = idx + off
                if j < 0 or j >= len(h["time"]):
                    continue
                hh = datetime.fromisoformat(h["time"][j])
                ic, _ = wx.sky_word(h["cloud_cover"][j], h["precipitation_probability"][j], hh.hour,
                                    h["temperature_2m"][j], snow_h[j])
                hourly.append(dict(
                    lab=wx.clock_et(h["time"][j], meta["tz"]), fp=(off == 0), c=ic,
                    t=round(h["temperature_2m"][j]), w=round(h["wind_speed_10m"][j]),
                    g=None if gust_h[j] is None else max(round(gust_h[j]), round(h["wind_speed_10m"][j])),
                    ax=(round(axis_angle(h["wind_direction_10m"][j], meta["bearing"]))
                        if axis_known else None),
                    rain=None if h["precipitation_probability"][j] is None else round(h["precipitation_probability"][j]),
                    rh=None if h["relative_humidity_2m"][j] is None else round(h["relative_humidity_2m"][j])))
        delay = None
        if not dome and hourly:
            # kickoff onward: the hour before is shown, but it isn't the game
            game_h = hourly[next((i for i, x in enumerate(hourly) if x["fp"]), 0):]
            worst = max((x["rain"] or 0) for x in game_h)
            delay = dict(level=("clear" if worst < 20 else "watch" if worst < 45
                                else "likely" if worst < 70 else "severe"), pct=worst)

        hist = (hist_all.get(site) if site and not meta.get("match") else None) \
            or {"games": [], "avg": {"pts": 0, "n": 0}}
        if hist["games"]:
            rows, note = match_games(hist["games"], temp, wind, ax, dome)
        else:
            rows, note = [], ("no NFL history at this neutral-site venue" if neutral
                              else "no history on file")
        n = len(rows)
        m_pts = statistics.mean(x["pts"] for x in rows) if rows else 0
        avg_pts = hist["avg"]["pts"] or league["pts"]
        # O/U measured against each matched game's OWN closing line — real hit rates
        lined = [x for x in rows if x.get("res")]
        overs = sum(1 for x in lined if x["res"] == "over")
        unders = sum(1 for x in lined if x["res"] == "under")
        pushes = len(lined) - overs - unders
        today_line, under_px = totals.get(f"{away}@{home}") or (None, None)

        wc = wind_class(ax) if ax is not None else None
        wind_label = ("ROOF CLOSED" if dome else
                      "wind (field axis not on file)" if wc is None else
                      {"along": "down the field axis", "cross": "crosswind",
                       "angled": "quartering wind"}[wc])
        games.append(dict(
            id=gid,
            away=away, home=home, week=r.get("week"),
            stadium=(meta["name"] + (f" · {meta['city']}" if meta.get("city") else "")
                     + (" · roof closed" if dome and roof != "dome" else "")),
            day=d_obj.strftime("%a %b %-d"), time=f"{et_h % 12 or 12}:{et_m:02d} {'PM' if et_h >= 12 else 'AM'} ET",
            sortTime=day + gt, neutral=neutral, stage=STAGE.get(r.get("game_type")),
            temp=temp, dew=dew, wind=0 if dome else wind, ax=ax, windClass=wc,
            gust=None if dome or gust_h[idx] is None else max(round(gust_h[idx]), wind),
            wet=None if dome else wx.wet(temp, snow_h[idx]),
            windDir=None if dome or wdir is None else round(wdir),
            bearing=None if dome else meta.get("bearing"),
            windLabel=wind_label, sky=sky, skyIcon=icon, dome=dome,
            rain=None if pp is None else round(pp),
            rh=None if rh is None else round(rh),
            pres=None if pres is None else round(pres),
            hourly=hourly or None, delay=delay,
            sample=n, pts=round((m_pts - avg_pts) / avg_pts * 100) if avg_pts and n else 0,
            ptsGm=round(m_pts, 1), ptsStad=avg_pts,
            ou=dict(over=round(overs / len(lined) * 100) if lined else 0,
                    under=round(unders / len(lined) * 100) if lined else 0,
                    push=round(pushes / len(lined) * 100) if lined else 0,
                    n=len(lined)),
            total=today_line, underPx=under_px, lineSource="book" if today_line else None,
            expect=None if dome else dict(zip(("wind", "rain", "snow"), count_on)),
            fx=fx, note=note,
            histNote=(f"Through {meta['was'][0]} these games were played in the old stadium next door."
                      if meta.get("was") and not neutral else None),
            matches=[dict(d=x["d"], t=x["t"], w=x["w"], ax=x["ax"], pts=x["pts"],
                          line=x["line"], res=x["res"])
                     for x in sorted(rows, key=lambda x: x["d"], reverse=True)[:15]],
            edge=schedule_notes(r, away, home),
        ))
        if dome:
            games[-1]["pts"] = 0

    wx.held_ok(held, len(games))

    # slate brief
    parts = []
    live = [g for g in games if not g["dome"]]
    if live:
        cold = min(live, key=lambda g: g["temp"]); windy = max(live, key=lambda g: g["wind"])
        parts.append(f"Coldest kickoff: {cold['temp']}° for {cold['away']} @ {cold['home']}.")
        if windy["wind"] >= 12:
            parts.append(f"Wind watch: {windy['wind']} mph {windy['windLabel']} for "
                         f"{windy['away']} @ {windy['home']} at {windy['stadium'].split(' ·')[0]}.")
        wet = sorted([g for g in live if (g.get('rain') or 0) >= 45], key=lambda x: -x['rain'])
        for word, kinds in (("Snow risk", ("snow",)), ("Rain or snow", ("mix",)), ("Rain risk", ("rain", None))):
            hit = [g for g in wet if g.get("wet") in kinds]
            if hit:
                parts.append(f"{word}: " + ", ".join(f"{g['away']} @ {g['home']} ({g['rain']}%)" for g in hit) + ".")
        if not wet:
            parts.append("No serious rain or snow on the slate.")
    domes = sum(1 for g in games if g["dome"])
    if domes:
        parts.append(f"{domes} game{'s' if domes > 1 else ''} under a roof.")

    payload = dict(generated=datetime.now(ET).strftime("%Y-%m-%d %H:%M ET"), tz="ET",
                   fxN=dict(games=football.n.get("pts"), qb=nums.d["pass"]["n"] if nums else None),
                   label=games and games[0]["stage"] or None,
                   league=league, seasons=hist_all.get("_seasons"),
                   brief=" ".join(parts),
                   games=sorted(games, key=lambda x: x["sortTime"]))
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(payload, f, separators=(",", ":"))
    print(f"Wrote {OUT}: {len(games)} games")


if __name__ == "__main__":
    main()
