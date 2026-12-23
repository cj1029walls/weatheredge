#!/usr/bin/env python3
"""Build the historical park/weather dataset.

For every team's CURRENT park, collect every regular-season game since the park
qualified (see parks.py), with per-game runs, home runs, and strikeouts from
Retrosheet game logs, joined to the historical hourly weather at that park from
the Open-Meteo archive API.

Output: data/parks_history.json
  { "<TEAM>": { "games": [ {d, dn, t, dew, w, rel, r, hr, so}, ... ],
                "avg":   {r, hr, so, n} },
    "_league": {r, hr, so, n},
    "_built":  "YYYY-MM-DD", "_seasons": [..] }

Game fields: d=YYYYMMDD, dn=D/N, t=temp°F, dew=dewpoint°F, w=wind mph,
rel=wind blow-toward angle relative to CF axis (deg), p=precip inches over
the ~3h game window (0 = dry), r=total runs, hr=total HRs, so=total strikeouts.

No third-party dependencies — runs on a bare GitHub Actions Python.
"""
import csv, functools, io, json, os, statistics, sys, time, urllib.request, zipfile
from datetime import date
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from parks import PARKS, RETRO_TO_CODE, wind_rel_angle
import wx as W                                       # noqa: E402

print = functools.partial(print, flush=True)   # live logs on CI

# Completed seasons only; from November the one that just ended counts too (it
# is skipped with a warning until Retrosheet publishes it).
SEASONS = list(range(2015, date.today().year + (1 if date.today().month >= 11 else 0)))
# v5: 2019 -> 2015. Per-park qualification still governed by parks.py 'since'
# (ATL 2017, TEX 2020, ATH 2025), so no park inherits another stadium's games.
OUT = os.path.join(os.path.dirname(__file__), "..", "data", "parks_history.json")
UMPS_OUT = os.path.join(os.path.dirname(__file__), "..", "data", "umps_history.json")

GL_URL = "https://www.retrosheet.org/gamelogs/gl{year}.zip"
ARCHIVE_URL = ("https://archive-api.open-meteo.com/v1/archive?latitude={lat}&longitude={lon}"
               "&start_date={start}&end_date={end}"
               "&hourly=temperature_2m,dew_point_2m,wind_speed_10m,wind_direction_10m,precipitation"
               "&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timezone={tz}")

# Retrosheet game-log fixed field positions (0-indexed). See glfields.txt.
F_DATE, F_VTEAM, F_HTEAM, F_VSCORE, F_HSCORE, F_DAYNIGHT = 0, 3, 6, 9, 10, 12
F_VHR, F_VSO, F_HHR, F_HSO = 25, 32, 53, 60
F_UMP_NAME = 78   # home-plate umpire name ("First Last")

CHADWICK_URL = "https://raw.githubusercontent.com/chadwickbureau/retrosheet/master/gamelog/GL{year}.TXT"

def fetch(url, tries=4, timeout=60):
    for i in range(tries):
        try:
            t0 = time.time()
            req = urllib.request.Request(url, headers={"User-Agent": "weatheredge-build/1.0"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                data = r.read()
            print(f"    fetched {url.split('?')[0]} ({len(data)//1024} KB, {time.time()-t0:.1f}s)")
            return data
        except Exception as e:
            print(f"    retry {i+1}/{tries} for {url.split('?')[0]}: {e}")
            if i == tries - 1:
                raise
            time.sleep(8 * (i + 1))

def load_season(year):
    # Prefer retrosheet.org; fall back to the Chadwick Bureau GitHub mirror,
    # which is fast and reliable from CI runners.
    try:
        raw = fetch(GL_URL.format(year=year), tries=2, timeout=45)
        zf = zipfile.ZipFile(io.BytesIO(raw))
        name = [n for n in zf.namelist() if n.lower().endswith(".txt")][0]
        data = zf.read(name)
    except Exception as e:
        print(f"  {year}: retrosheet.org unavailable ({e}); using Chadwick mirror")
        data = fetch(CHADWICK_URL.format(year=year), tries=3, timeout=45)
    rows = list(csv.reader(io.TextIOWrapper(io.BytesIO(data), encoding="latin-1")))
    return rows

UMPS = {}   # plate ump name -> [total_r, total_hr, total_so, n]  (ALL games, all parks)

def season_games(year):
    """Yield (team_code, yyyymmdd, day_night, runs, hr, so) for qualifying games."""
    rows = load_season(year)
    total_hr = 0
    kept = []
    for row in rows:
        try:
            d = row[F_DATE]
            home_retro = row[F_HTEAM]
            runs = int(row[F_VSCORE]) + int(row[F_HSCORE])
            hr = int(row[F_VHR]) + int(row[F_HHR])
            so = int(row[F_VSO]) + int(row[F_HSO])
            dn = row[F_DAYNIGHT].strip().upper() or "N"
        except (ValueError, IndexError):
            continue
        total_hr += hr
        # plate-ump aggregate uses EVERY parsed game (all parks, all seasons)
        try:
            ump = row[F_UMP_NAME].strip()
            # must look like "First Last" — guards against landing on an ID column
            if ump and " " in ump and ump != "(none)":
                s = UMPS.setdefault(ump, [0, 0, 0, 0])
                s[0] += runs; s[1] += hr; s[2] += so; s[3] += 1
        except IndexError:
            pass
        code = RETRO_TO_CODE.get(home_retro)
        if not code:
            continue
        meta = PARKS[code]
        if year < meta["since"] or year in meta["exclude"]:
            continue
        kept.append((code, d, dn, runs, hr, so))
    # Sanity: league HR totals per full season have been ~4200-7000 since 2015.
    if year != 2020 and not (3500 < total_hr < 8000):
        raise SystemExit(f"SANITY FAIL {year}: parsed league HR total {total_hr} — "
                         "Retrosheet field layout may have changed; aborting.")
    print(f"  {year}: {len(kept)} qualifying games (league HR parsed: {total_hr})")
    return kept

def roof_closed_hist(meta, temp, precip_in):
    """Roof state for a PAST game, mirroring daily_build.roof_closed().

    daily_build decides today's roof from the forecast (temp >= 95, <= 48, or
    rain chance >= 45%). History has measured inches rather than a chance, so
    any measurable precipitation in the game window stands in for that rung.
    """
    if meta["roof"] == "dome":
        return True
    if meta["roof"] == "retract":
        return temp >= 95 or temp <= 48 or (precip_in or 0) >= 0.01
    return False


def park_weather(code, years):
    """Hourly weather dict keyed 'YYYY-MM-DDTHH' for the park, local time."""
    meta = PARKS[code]
    out = {}
    # chunk by 2 seasons per request — smaller responses are served faster
    for i in range(0, len(years), 2):
        chunk = years[i:i+2]
        url = ARCHIVE_URL.format(lat=meta["lat"], lon=meta["lon"],
                                 start=f"{chunk[0]}-03-01", end=f"{chunk[-1]}-11-15",
                                 tz=meta["tz"].replace("/", "%2F"))
        data = json.loads(fetch(W.om(url)))
        h = data["hourly"]
        prec = h.get("precipitation", [None] * len(h["time"]))
        for t, temp, dew, ws, wd, pr in zip(h["time"], h["temperature_2m"],
                                            h["dew_point_2m"], h["wind_speed_10m"],
                                            h["wind_direction_10m"], prec):
            out[t[:13]] = (temp, dew, ws, wd, pr)
        time.sleep(1.5)
    return out

def main():
    print("Loading Retrosheet game logs…")
    by_park = {}
    seasons_used = []
    for year in SEASONS:
        try:
            games = season_games(year)
            seasons_used.append(year)
        except Exception as e:
            print(f"  {year}: unavailable ({e}) — skipping")
            continue
        for code, d, dn, runs, hr, so in games:
            by_park.setdefault(code, []).append((d, dn, runs, hr, so))
    if SEASONS[-1] not in seasons_used:
        print(f"::warning::Retrosheet {SEASONS[-1]} game logs not published yet — "
              "history stays a season behind until this workflow reruns")

    print("Joining historical weather per park…")
    history = {}
    league = {"r": [], "hr": [], "so": []}
    for code, games in sorted(by_park.items()):
        meta = PARKS[code]
        years = sorted({int(d[:4]) for d, *_ in games})
        wx = park_weather(code, years)
        rows = []
        for d, dn, runs, hr, so in games:
            hour = 13 if dn == "D" else 19
            day_key = f"{d[:4]}-{d[4:6]}-{d[6:8]}"
            w = wx.get(f"{day_key}T{hour:02d}")
            if not w or any(v is None for v in w[:4]):
                continue
            temp, dew, ws, wd, _ = w
            # precip over the ~3h game window (first pitch + 2h)
            precip = 0.0
            for hh in range(hour, hour + 3):
                slot = wx.get(f"{day_key}T{hh:02d}")
                if slot and slot[4] is not None:
                    precip += slot[4]
            rel = round(wind_rel_angle(wd, meta["bearing"]))
            # Retractable parks: the archive gives OUTDOOR weather, but if the roof
            # was shut none of it reached the field. Tag each game with the roof
            # state inferred from the same rule the live slate uses, so matching can
            # keep open-roof and closed-roof games apart instead of averaging a
            # 114F reading into a game played in climate control.
            rc = 1 if roof_closed_hist(meta, round(temp), round(precip, 2)) else 0
            rows.append(dict(d=d, dn=dn, t=round(temp), dew=round(dew),
                             w=round(ws), rel=rel, p=round(precip, 2), rc=rc,
                             r=runs, hr=hr, so=so))
            league["r"].append(runs); league["hr"].append(hr); league["so"].append(so)
        avg = dict(r=round(statistics.mean(x["r"] for x in rows), 2),
                   hr=round(statistics.mean(x["hr"] for x in rows), 2),
                   so=round(statistics.mean(x["so"] for x in rows), 2),
                   n=len(rows)) if rows else dict(r=0, hr=0, so=0, n=0)
        history[code] = dict(games=rows, avg=avg)
        print(f"  {code}: {len(rows)} games with weather")

    history["_league"] = dict(r=round(statistics.mean(league["r"]), 2),
                              hr=round(statistics.mean(league["hr"]), 2),
                              so=round(statistics.mean(league["so"]), 2),
                              n=len(league["r"]))
    history["_built"] = date.today().isoformat()
    history["_seasons"] = seasons_used
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(history, f, separators=(",", ":"))
    print(f"Wrote {OUT} — league avgs {history['_league']}")

    # plate-umpire aggregates (min 30 games behind the plate)
    if 40 <= len(UMPS) <= 400:
        league_n = sum(s[3] for s in UMPS.values())
        umps = {name: dict(r=round(s[0] / s[3], 2), hr=round(s[1] / s[3], 2),
                           so=round(s[2] / s[3], 2), n=s[3])
                for name, s in UMPS.items() if s[3] >= 30}
        umps["_league"] = dict(
            r=round(sum(s[0] for s in UMPS.values()) / league_n, 2),
            hr=round(sum(s[1] for s in UMPS.values()) / league_n, 2),
            so=round(sum(s[2] for s in UMPS.values()) / league_n, 2), n=league_n)
        with open(UMPS_OUT, "w") as f:
            json.dump(umps, f, separators=(",", ":"))
        print(f"Wrote {UMPS_OUT} — {len(umps) - 1} umpires with 30+ games")
    else:
        print(f"UMP SANITY: parsed {len(UMPS)} distinct plate umps — field layout "
              "may be off; skipping umps_history.json")

if __name__ == "__main__":
    main()
