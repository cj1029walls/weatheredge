#!/usr/bin/env python3
"""Today's MLB slate -> site/data.json: every ballpark's forecast at first pitch
and through the game, what that weather is worth in home runs and runs, the
starters, the plate umpire, and past games at the park in weather like it.

What the weather is worth comes from scripts/effects.py: heat, and wind blowing
out by what it has been worth at that park. Until 2027 the page quoted the
average of a dozen or so similar games instead: replayed over 2019-2026, that
number said +31% on its big home run days and got +8%. The new one, on the same
test, said +11% and got +12%. The similar games are still listed, as history.

Over/under leans and strikeout calls are gone: 120-145 and 52-49 in 2026, and
no version of either passed when past seasons were replayed.

Each day's numbers are archived before first pitch (data/predictions/) and
checked against the box scores (data/accuracy.json -> site/accuracy.json).

Usage:
  python scripts/daily_build.py                    # today (US/Eastern)
  python scripts/daily_build.py --date 2027-07-30

No third-party dependencies.
"""
import argparse, functools, json, os, statistics, sys, time, urllib.error, urllib.request
from datetime import datetime, timezone, timedelta
from zoneinfo import ZoneInfo

print = functools.partial(print, flush=True)
sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.join(os.path.dirname(os.path.abspath(__file__)), "mlb")]
import effects                                                                      # noqa: E402
import wx as W                                                                      # noqa: E402
from mlb_model import Model                                                         # noqa: E402
from parks import PARKS, MLBID_TO_CODE, wind_rel_angle, wind_sector, wind_label     # noqa: E402

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
HISTORY = os.path.join(ROOT, "data", "parks_history.json")
OUT = os.path.join(ROOT, "site", "data.json")
PREDS_DIR = os.path.join(ROOT, "data", "predictions")
ACCURACY = os.path.join(ROOT, "data", "accuracy.json")
SITE_ACCURACY = os.path.join(ROOT, "site", "accuracy.json")
ET = ZoneInfo("America/New_York")

API = "https://statsapi.mlb.com/api/v1/"
SCHED_URL = API + "schedule?sportId=1&date={date}"
NEXT_URL = API + "schedule?sportId=1&startDate={start}&endDate={end}&gameType=R,F,D,L,W"
BOX_URL = API + "game/{pk}/boxscore"
ARMS_URL = (API + "people?personIds={ids}&hydrate=stats(group=[pitching],type=[yearByYear],sportId=1)"
            "&fields=people,id,fullName,pitchHand,code,stats,splits,season,numTeams,stat,"
            "inningsPitched,strikeOuts,homeRuns,earnedRuns,gamesStarted")
FC_URL = ("https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}"
          "&hourly=temperature_2m,dew_point_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,"
          "cloud_cover,precipitation_probability,relative_humidity_2m,surface_pressure"
          "&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone={tz}&forecast_days=3")
# Regular season + the four postseason rounds. The schedule endpoint also
# returns spring training (S), exhibitions (E) and the All-Star Game (A):
# spring games would be built at the home club's MLB park (Yankee Stadium
# weather for a game in Tampa).
MLB_GAME_TYPES = {"R", "F", "D", "L", "W"}


def playable(g):
    """An MLB game that can still be played on this date (drops spring and
    exhibition games, the ASG, and postponed or cancelled ones)."""
    return (g.get("gameType", "R") in MLB_GAME_TYPES and
            (g.get("status") or {}).get("detailedState") not in ("Postponed", "Cancelled"))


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
            print(f"    retry {i+1}/{tries} in {wait}s: {type(e).__name__}")
            time.sleep(wait)


# ------------------------------------------------------------------ the books' totals, for display
ODDS_URL = ("https://api.the-odds-api.com/v4/sports/baseball_mlb/odds"
            "?apiKey={key}&regions=us&markets=totals&oddsFormat=american")
ODDS_TEAM_NAMES = {
    "Arizona Diamondbacks": "ARI", "Athletics": "ATH", "Oakland Athletics": "ATH", "Atlanta Braves": "ATL",
    "Baltimore Orioles": "BAL", "Boston Red Sox": "BOS", "Chicago Cubs": "CHC", "Cincinnati Reds": "CIN",
    "Cleveland Guardians": "CLE", "Colorado Rockies": "COL", "Chicago White Sox": "CWS", "Detroit Tigers": "DET",
    "Houston Astros": "HOU", "Kansas City Royals": "KC", "Los Angeles Angels": "LAA", "Los Angeles Dodgers": "LAD",
    "Miami Marlins": "MIA", "Milwaukee Brewers": "MIL", "Minnesota Twins": "MIN", "New York Mets": "NYM",
    "New York Yankees": "NYY", "Philadelphia Phillies": "PHI", "Pittsburgh Pirates": "PIT", "San Diego Padres": "SD",
    "Seattle Mariners": "SEA", "San Francisco Giants": "SF", "St. Louis Cardinals": "STL", "Tampa Bay Rays": "TB",
    "Texas Rangers": "TEX", "Toronto Blue Jays": "TOR", "Washington Nationals": "WSH",
}


def fetch_book_lines(now):
    """{"AWAY@HOME": [(first pitch UTC, median total across US books), ...]} for
    games that have not started: the endpoint also returns games in play, priced
    live. A list, because doubleheaders share AWAY@HOME."""
    key = (os.environ.get("ODDS_API_KEY") or "").strip()
    if not key:
        return {}
    try:
        events = get_json(ODDS_URL.format(key=key), tries=3)
    except Exception as e:
        print(f"odds api unavailable ({type(e).__name__}) — no totals shown")
        return {}
    out = {}
    for ev in events:
        away, home = ODDS_TEAM_NAMES.get(ev.get("away_team")), ODDS_TEAM_NAMES.get(ev.get("home_team"))
        try:
            start = datetime.fromisoformat(str(ev.get("commence_time")).replace("Z", "+00:00"))
        except ValueError:
            continue
        points = [oc["point"] for bk in ev.get("bookmakers", []) for mk in bk.get("markets", []) if mk.get("key") == "totals"
                  for oc in mk.get("outcomes", []) if oc.get("name") == "Over" and oc.get("point") is not None]
        if away and home and start > now and points:
            out.setdefault(f"{away}@{home}", []).append((start, statistics.median(points)))
    unmapped = sorted({n for ev in events for n in (ev.get("away_team"), ev.get("home_team")) if n and n not in ODDS_TEAM_NAMES})
    if unmapped:
        print(f"::warning::odds api: unmapped MLB team names {unmapped} — no total for their games")
    return out


def book_line(events, start):
    """The total of the event whose first pitch is closest to this game's."""
    if not events:
        return None
    t, total = min(events, key=lambda e: abs(e[0] - start))
    return total if abs(t - start) <= timedelta(minutes=150) else None


# ------------------------------------------------------------------ starters
def arms(ids):
    """{id: {name, hand, ip, era, k9, hr9, since}} over this season and last."""
    out, year = {}, datetime.now(ET).year
    ids = sorted({i for i in ids if i})
    for i in range(0, len(ids), 40):
        try:
            d = get_json(ARMS_URL.format(ids=",".join(map(str, ids[i:i + 40]))), tries=3)
        except Exception as e:
            print(f"starters unavailable ({type(e).__name__})")
            continue
        for p in d.get("people", []):
            by = {}
            for st in p.get("stats", []):
                for sp in st.get("splits", []):
                    if sp.get("numTeams") or sp.get("season") not in by:       # a traded man's total row wins
                        by[sp.get("season")] = sp.get("stat") or {}
            use = [by[str(y)] for y in (year, year - 1) if str(y) in by]
            ip = sum(innings(s.get("inningsPitched")) for s in use)
            if ip < 10:
                out[p["id"]] = dict(name=p.get("fullName"), hand=(p.get("pitchHand") or {}).get("code"))
                continue
            per9 = lambda k: 9 * sum(s.get(k) or 0 for s in use) / ip              # noqa: E731
            out[p["id"]] = dict(name=p.get("fullName"), hand=(p.get("pitchHand") or {}).get("code"), ip=round(ip, 1),
                                gs=sum(s.get("gamesStarted") or 0 for s in use), era=round(per9("earnedRuns"), 2),
                                k9=round(per9("strikeOuts"), 1), hr9=round(per9("homeRuns"), 2), since=min(int(y) for y in by if int(y) >= year - 1))
    return out


def innings(s):
    whole, _, part = str(s or 0).partition(".")
    return int(whole) + int(part or 0) / 3


# ------------------------------------------------------------------ the game
_FC = {}


def get_forecast(meta, until):
    k = meta["name"]
    if not W.reaches(_FC.get(k), until):
        url = FC_URL.format(lat=meta["lat"], lon=meta["lon"], tz=meta["tz"].replace("/", "%2F"))
        _FC[k] = W.forecast(get_json, url, meta["lat"], meta["lon"], meta["tz"], until)
        time.sleep(0.5)
    return _FC[k]


def roof_closed(meta, temp, precip_prob):
    if meta["roof"] == "retract":
        return temp >= 95 or temp <= 48 or (precip_prob or 0) >= 45
    return meta["roof"] == "dome"


def similar(hist, temp, wind, rel):
    """Past open-air games here in weather like this, and how close "like" is."""
    games, sect = [g for g in hist["games"] if not g.get("rc")], wind_sector(rel)
    for dt, dw in ((6, 6), (8, 8), (10, 10)):
        rows = [g for g in games if abs(g["t"] - temp) <= dt and abs(g["w"] - wind) <= dw and wind_sector(g["rel"]) == sect]
        if len(rows) >= 12:
            break
    return rows, f"{dt}° and {dw} mph, wind {dict(out='blowing out', cross='across', **{'in': 'blowing in'})[sect]}"


def deg_to_compass(deg):
    dirs = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"]
    return dirs[round(deg / 22.5) % 16]


def build_game(g, hist, worth, model, lines, people, prior, now):
    home = MLBID_TO_CODE.get(g["teams"]["home"]["team"]["id"])
    away = MLBID_TO_CODE.get(g["teams"]["away"]["team"]["id"])
    if not home or not away:
        return None
    meta = PARKS[home]
    utc = datetime.fromisoformat(g["gameDate"].replace("Z", "+00:00"))
    et, tz = utc.astimezone(ET), ZoneInfo(meta["tz"])
    h = get_forecast(meta, utc + timedelta(hours=3))["hourly"]
    first = utc.astimezone(tz).strftime("%Y-%m-%dT%H")
    idx = next((i for i, t in enumerate(h["time"]) if t.startswith(first)), None)
    if idx is None:
        idx = min(range(len(h["time"])), key=lambda i: abs(datetime.fromisoformat(h["time"][i]).replace(tzinfo=tz) - utc))

    def at(k, i=idx, nd=None):
        v = (h.get(k) or [None] * len(h["time"]))[i]
        return None if v is None else round(v, nd) if nd else round(v)

    temp, wind, wdir, pp = at("temperature_2m"), at("wind_speed_10m"), h["wind_direction_10m"][idx], at("precipitation_probability")
    rel = wind_rel_angle(wdir, meta["bearing"])
    dome = roof_closed(meta, temp, pp)

    hourly, delay = [], None
    for i in range(max(0, idx - 1), min(len(h["time"]), idx + 4)) if not dome else ():      # an hour before through three after
        hh = datetime.fromisoformat(h["time"][i]).hour
        hourly.append(dict(lab=W.clock_et(h["time"][i], meta["tz"]), fp=i == idx, c=W.sky_word(at("cloud_cover", i), at("precipitation_probability", i), hh)[0],
                           t=at("temperature_2m", i), dew=at("dew_point_2m", i), w=at("wind_speed_10m", i), dir=deg_to_compass(h["wind_direction_10m"][i]),
                           rel=round(wind_rel_angle(h["wind_direction_10m"][i], meta["bearing"])),
                           rain=at("precipitation_probability", i), rh=at("relative_humidity_2m", i)))
    if hourly:
        worst = max((x["rain"] or 0) for x in hourly)
        delay = dict(level="clear" if worst < 20 else "watch" if worst < 45 else "likely" if worst < 70 else "severe", pct=worst)
    icon, sky = ("🏟️", "Indoor") if dome else W.sky_word(at("cloud_cover"), pp, utc.astimezone(tz).hour)

    out = dict(id=f"{away.lower()}-{home.lower()}-{g.get('gamePk', 0) % 1000}", away=away, home=home,
               park=meta["name"] + ("" if meta["roof"] == "open" else " · roof closed" if dome else " · roof open"),
               time=et.strftime("%-I:%M %p ET"), sortTime=et.hour * 100 + et.minute,
               temp=temp, wind=0 if dome else wind, gust=None if dome else at("wind_gusts_10m"), dir="—" if dome else deg_to_compass(wdir),
               windAngle=round(rel), windLabel="ROOF CLOSED" if dome else wind_label(rel),
               dew=at("dew_point_2m"), sky=sky, skyIcon=icon, dome=dome, gamePk=g.get("gamePk"),
               rain=pp, cloud=at("cloud_cover"), rh=at("relative_humidity_2m"), pres=at("surface_pressure"), delay=delay, hourly=hourly or None)

    if dome:                                    # what the roof is keeping out
        out["outside"] = dict(wind=wind, sky=W.sky_word(at("cloud_cover"), pp, utc.astimezone(tz).hour)[1])
    avg = (hist.get(home) or {}).get("avg") or {}
    count_on = W.expect(h["wind_speed_10m"][idx], (utc - now).total_seconds() / 3600)[0]     # the forecast, less its usual miss
    out.update(hr=0 if dome else worth.pct("hr", home, temp, count_on, rel), runs=0 if dome else worth.pct("r", home, temp, count_on, rel),
               hrPark=avg.get("hr"), rPark=avg.get("r"), parkFx=worth.park(home))
    if not dome and avg.get("n"):
        rows, note = similar(hist[home], temp, wind, rel)
        out.update(sample=len(rows), note=note,
                   hrGm=round(statistics.mean(x["hr"] for x in rows), 1) if rows else None,
                   rGm=round(statistics.mean(x["r"] for x in rows), 1) if rows else None,
                   matches=[dict(d=x["d"], t=x["t"], w=x["w"], r=x["r"], hr=x["hr"])
                            for x in sorted(rows, key=lambda x: x["d"], reverse=True)[:15]])

    # the books' total: live until first pitch, then the last one we saw
    out["total"] = (book_line(lines.get(f"{away}@{home}"), utc) if utc > now else (prior.get(g.get("gamePk")) or {}).get("total"))
    out["pitchers"] = {}
    for sd in ("away", "home"):
        pp_ = g["teams"][sd].get("probablePitcher") or {}
        if pp_.get("id"):
            out["pitchers"][sd] = dict(people.get(pp_["id"]) or {}, id=pp_["id"], name=pp_.get("fullName") or "TBD")
    plate = next((o["official"].get("fullName") for o in g.get("officials") or []
                  if o.get("officialType") == "Home Plate" and o.get("official")), None)
    if plate:
        u = model.ump(plate) or {}
        out["ump"] = dict(name=plate, **{k: u[k] for k in ("n", "k", "bb") if k in u})
    return out


# ------------------------------------------------------------------ what we said, and what happened
def load_prior(day):
    """Today's archive as the previous run left it: {gamePk: what we said}."""
    try:
        with open(os.path.join(PREDS_DIR, f"{day}.json")) as f:
            return {g["gamePk"]: g for g in json.load(f).get("games", []) if g.get("gamePk")}
    except FileNotFoundError:
        return {}
    except Exception as e:
        print(f"::warning::today's archive is unreadable ({type(e).__name__}) — rebuilding it")
        return {}


def archive(day, games, prior, started):
    """What we said is final at first pitch: a game that has started keeps what an
    earlier run said, and a game no run caught in time isn't archived or checked."""
    os.makedirs(PREDS_DIR, exist_ok=True)
    rows = [p for pk, p in prior.items() if pk in started]
    rows += [dict(v=2, **{k: g.get(k) for k in ("gamePk", "away", "home", "hr", "runs", "hrPark", "rPark", "dome", "total")})
             for g in games if g["gamePk"] not in started]
    with open(os.path.join(PREDS_DIR, f"{day}.json"), "w") as f:
        json.dump(dict(date=day, games=rows), f, separators=(",", ":"))


def check_day(day, preds):
    """[{game, what we said, what happened}] for one day's final games."""
    final = {}
    for d in get_json(SCHED_URL.format(date=day), tries=3).get("dates", []):
        for g in d.get("games", []):
            a, h = g["teams"]["away"].get("score"), g["teams"]["home"].get("score")
            if g.get("status", {}).get("abstractGameState") == "Final" and a is not None and h is not None:
                final[g["gamePk"]] = a + h
    out = []
    for p in preds["games"]:
        if p.get("gamePk") not in final:
            continue
        try:
            bt = get_json(BOX_URL.format(pk=p["gamePk"]), tries=2)["teams"]
            hr = sum(bt[s]["teamStats"]["batting"]["homeRuns"] for s in ("away", "home"))
            time.sleep(0.3)
        except Exception as e:
            print(f"    box score {p['gamePk']}: {type(e).__name__}")
            continue
        out.append(dict(v=2, m=f'{p["away"]}@{p["home"]}', hrPred=p.get("hr"), hrAct=hr, hrPark=p.get("hrPark"),
                        rPred=p.get("runs"), rAct=final[p["gamePk"]], rPark=p.get("rPark"), dome=p.get("dome", False)))
    return out


def said_happened(games):
    """Our number against the box scores, by size: what we said on average, and how
    far home runs ran from those parks' normal, measured at this stretch's own
    level (leaguewide home runs drift from year to year)."""
    g = [x for x in games if x.get("hrAct") is not None and x.get("hrPark") and x.get("hrPred") is not None and not x.get("dome")]
    if len(g) < 30:
        return None
    level = sum(x["hrAct"] for x in g) / sum(x["hrPark"] * (1 + x["hrPred"] / 100) for x in g)
    out = []
    for lab, keep in (("up", lambda v: v >= 10), ("flat", lambda v: -10 < v < 10), ("down", lambda v: v <= -10)):
        r = [x for x in g if keep(x["hrPred"])]
        if r:
            out.append(dict(k=lab, n=len(r), said=round(statistics.mean(x["hrPred"] for x in r)),
                            got=round(100 * (sum(x["hrAct"] for x in r) / (level * sum(x["hrPark"] for x in r)) - 1))))
    return out


def check_pending(today):
    acc = json.load(open(ACCURACY)) if os.path.exists(ACCURACY) else {"days": {}}
    for name in sorted(os.listdir(PREDS_DIR)) if os.path.isdir(PREDS_DIR) else ():
        day = name[:-5]
        if day >= today or day in acc["days"]:
            continue
        try:
            with open(os.path.join(PREDS_DIR, name)) as f:
                preds = json.load(f)
            rows = check_day(day, preds) if preds.get("games") else []
        except Exception as e:
            print(f"  checking {day} failed ({type(e).__name__}) — will retry next run")
            continue
        if rows:
            acc["days"][day] = dict(games=rows)
            print(f"  checked {day}: {len(rows)} games")
    # "cumulative" is the 2026 record under the old rules; it is closed and stays as it was
    new = [g for d in acc["days"].values() for g in d["games"] if g.get("v") == 2]
    acc["now"] = dict(n=len(new), bins=said_happened(new))
    acc["before"] = said_happened([g for d in acc["days"].values() for g in d["games"] if g.get("v") != 2])
    acc["updated"] = today
    for path in (ACCURACY, SITE_ACCURACY):
        with open(path, "w") as f:
            json.dump(acc, f, separators=(",", ":"))


# ------------------------------------------------------------------ main
def next_games(day):
    """Off day or off-season: say when baseball is back."""
    d0 = datetime.strptime(day, "%Y-%m-%d")
    try:
        nxt = get_json(NEXT_URL.format(start=(d0 + timedelta(days=1)).strftime("%Y-%m-%d"), end=(d0 + timedelta(days=21)).strftime("%Y-%m-%d")), tries=2)
    except Exception as e:
        print(f"next-game lookup failed ({type(e).__name__})")
        return "No MLB games today."
    on = next((x["date"] for x in nxt.get("dates", []) if any(playable(g) for g in x.get("games", []))), None)
    if not on:
        return "No MLB games scheduled in the next three weeks. The radar returns on Opening Day."
    return f"No MLB games today. The board returns {datetime.strptime(on, '%Y-%m-%d').strftime('%A, %B %-d')}."


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--date")
    day = ap.parse_args().date or datetime.now(ET).strftime("%Y-%m-%d")
    now = datetime.now(timezone.utc)
    if not os.path.exists(HISTORY):
        sys.exit("data/parks_history.json missing — run the 'Build history' workflow first.")
    with open(HISTORY) as f:
        hist = json.load(f)
    sched = [g for d in get_json(SCHED_URL.format(date=day) + "&hydrate=probablePitcher,officials").get("dates", [])
             for g in d.get("games", []) if playable(g)]
    games, prior = [], load_prior(day)
    started = {g.get("gamePk") for g in sched if datetime.fromisoformat(g["gameDate"].replace("Z", "+00:00")) <= now}
    if sched:
        worth, model = effects.Baseball(hist), Model()
        lines = fetch_book_lines(now)
        people = arms([(g["teams"][s].get("probablePitcher") or {}).get("id") for g in sched for s in ("away", "home")])
        home = [PARKS[c] for c in (MLBID_TO_CODE.get(g["teams"]["home"]["team"]["id"]) for g in sched) if c in PARKS]
        _FC.update(W.prefetch(get_json, FC_URL, [(p["name"], p["lat"], p["lon"], p["tz"]) for p in home]))
        for g in sched:
            try:
                built = build_game(g, hist, worth, model, lines, people, prior, now)
                if built:
                    games.append(built)
            except Exception as e:
                print(f"  skip {g.get('gamePk')}: {type(e).__name__} {e}")
        if not games:
            sys.exit(f"All {len(sched)} scheduled games failed to build — refusing to publish an empty slate.")

    payload = dict(generated=datetime.now(ET).strftime("%Y-%m-%d %H:%M ET"), date=day,
                   dateLabel=datetime.strptime(day, "%Y-%m-%d").strftime("%A, %B %-d"),
                   note=None if games else next_games(day), since=(hist.get("_seasons") or [2015])[0],
                   games=sorted(games, key=lambda x: x["sortTime"]))
    with open(OUT, "w") as f:
        json.dump(payload, f, separators=(",", ":"))
    print(f"Wrote {OUT}: {len(games)} games for {day}")
    if games:
        archive(day, games, prior, started)
    check_pending(day)


if __name__ == "__main__":
    main()
