#!/usr/bin/env python3
"""PGA weekly build: this week's tournament + round-by-round forecasts with
AM/PM tee-time wave splits -> site/pga/data.json.

The golf DFS edge: half the field tees off early, half late. When wind (or
rain) is lopsided between waves, one half of the field plays a different golf
course. We quantify that per round from the hourly forecast.

Waves: AM ≈ 7:00-12:00 local, PM ≈ 12:00-18:00 local.
Schedule is curated in scripts/pga/schedule.py — no API dependency.

No third-party dependencies.
"""
import functools, json, os, re, statistics, sys, time, urllib.request
from datetime import datetime, timedelta

print = functools.partial(print, flush=True)
ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
sys.path.insert(0, os.path.dirname(__file__))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
from schedule import EVENTS
import wx as W

OUT = os.path.join(ROOT, "site", "pga", "data.json")

FC_URL = ("https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}"
          "&hourly=temperature_2m,wind_speed_10m,wind_gusts_10m,cloud_cover,"
          "precipitation_probability,relative_humidity_2m,snowfall"
          "&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone={tz}&forecast_days=16")

from zoneinfo import ZoneInfo
ET = ZoneInfo("America/New_York")  # real Eastern time: a fixed UTC-4 is an hour off from Nov 1 (DST ends)
WINDOW = 15                        # days ahead the forecast reaches
TZ = {"America/New_York": "ET", "America/Toronto": "ET", "America/Kentucky/Louisville": "ET", "America/Chicago": "CT",
      "America/Denver": "MT", "America/Phoenix": "MST", "America/Los_Angeles": "PT"}


def day(s):
    return datetime.strptime(s, "%Y-%m-%d").date()


def dates(e):
    a, b = day(e["r1"]), day(e["end"])
    return f"{a.strftime('%b %-d')}–{b.strftime('%-d') if a.month == b.month else b.strftime('%b %-d')}"


def get_json(url, tries=5):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "dfsradar-build/1.0"})
            with urllib.request.urlopen(req, timeout=45) as r:
                return json.loads(r.read())
        except Exception as e:
            if i == tries - 1:
                raise
            time.sleep(8 * (i + 1))
            print(f"    retry {i+1}/{tries}: {e}")


def wave_stats(rows):
    """rows: list of (hour, temp, wind, gust, rain, cloud)"""
    if not rows:
        return None
    return dict(wind=round(statistics.mean(r[2] for r in rows)),
                gust=round(max(r[3] for r in rows)),
                temp=round(statistics.mean(r[1] for r in rows)),
                rain=round(max((r[4] or 0) for r in rows)))


def atlas(course):
    """The course's page in the Venue Atlas, if it has one."""
    s = re.sub(r"[^a-z0-9]+", "-", course.replace("&", " and ").lower()).strip("-")
    return s if os.path.exists(os.path.join(ROOT, "site", "atlas", s, "index.html")) else None


def main():
    now = datetime.now(ET)
    today = now.date()
    current = next((e for e in EVENTS if day(e["end"]) >= today), None)
    upcoming = [e for e in EVENTS if e["r1"] > (current["r1"] if current else today.isoformat())][:3]
    left = sum(1 for e in EVENTS if day(e["end"]) >= today)
    if left < 3:
        print(f"::warning::scripts/pga/schedule.py has {left} event(s) left — add next season's schedule")

    payload = dict(generated=now.strftime("%Y-%m-%d %H:%M ET"),
                   event=None, rounds=[], waves=[], brief="",
                   onDeck=[dict(name=e["name"], course=e["course"], city=e["city"], dates=dates(e), atlas=atlas(e["course"])) for e in upcoming])

    if current:
        r1, end = day(current["r1"]), day(current["end"])
        team, small = bool(current.get("team")), bool(current.get("small"))
        payload["event"] = dict(hole=current.get("hole"), name=current["name"], course=current["course"],
                                city=current["city"], team=team, small=small, pairs=bool(current.get("pairs")),
                                tz=TZ.get(current["tz"], "local"), dates=dates(current), r1=current["r1"], end=current["end"])
        opens = r1 - timedelta(days=WINDOW)
        if today >= opens:
            url = FC_URL.format(lat=current["lat"], lon=current["lon"], tz=current["tz"].replace("/", "%2F"))
            dusk = datetime(r1.year, r1.month, r1.day, 18, tzinfo=ZoneInfo(current["tz"]))      # round 1 at the least
            fc = W.forecast(get_json, url, current["lat"], current["lon"], current["tz"], dusk)
            h = fc["hourly"]
            snowfall = h.get("snowfall") or [None] * len(h["time"])
            by_day = {}
            for i, t in enumerate(h["time"]):
                d, hr = t[:10], int(t[11:13])
                if not (6 <= hr <= 19):
                    continue
                vals = (hr, h["temperature_2m"][i], h["wind_speed_10m"][i],
                        h["wind_gusts_10m"][i], h["precipitation_probability"][i],
                        h["cloud_cover"][i], snowfall[i])
                if any(v is None for v in vals[1:4]):
                    continue
                by_day.setdefault(d, []).append(vals)

            early, late = ("early starters", "late starters") if small else ("morning wave", "afternoon wave")
            d, ri = r1, 0
            while d <= end:
                rows = by_day.get(d.isoformat(), [])
                rd = dict(name=f"{'Day' if team else 'Round'} {ri + 1} · {d.strftime('%a')}",
                          date=d.strftime("%a %b %-d"), inWindow=bool(rows))
                if rows:
                    am = wave_stats([r for r in rows if 7 <= r[0] < 12])
                    pm = wave_stats([r for r in rows if 12 <= r[0] < 18])
                    allday = wave_stats(rows)
                    worst = allday["rain"]
                    wettest = max(rows, key=lambda r: r[4] or 0)
                    falls = W.wet(wettest[1], wettest[6])
                    rd.update(
                        temp=allday["temp"], wind=allday["wind"], gust=allday["gust"], rain=worst, wet=falls,
                        sky=W.sky_word(statistics.mean((r[5] or 0) for r in rows), worst, 12, wettest[1], wettest[6])[1],
                        delay=("clear" if worst < 20 else "watch" if worst < 45
                               else "likely" if worst < 70 else "severe"),
                        am=am, pm=pm,
                        hourly=[dict(lab=f"{r[0]%12 or 12}{'a' if r[0]<12 else 'p'}",
                                     t=round(r[1]), w=round(r[2]),
                                     rain=None if r[4] is None else round(r[4]))
                                for r in rows if 7 <= r[0] <= 18])
                    # the draw matters in the first two rounds -- not in match play
                    if am and pm and ri < 2 and not team:
                        diff = pm["wind"] - am["wind"]
                        if abs(diff) >= 4:
                            rd["waveEdge"] = dict(
                                calmer="AM" if diff > 0 else "PM", diff=abs(diff),
                                txt=f"{late if diff > 0 else early} get {abs(diff)} mph more wind: "
                                    f"edge to the {early if diff > 0 else late}")
                        elif abs(am["rain"] - pm["rain"]) >= 25:
                            wetter_am = am["rain"] > pm["rain"]
                            rd["waveEdge"] = dict(
                                calmer="PM" if wetter_am else "AM",
                                diff=abs(am["rain"] - pm["rain"]),
                                txt=f"{early if wetter_am else late} carry the {'rain' if falls == 'rain' else 'snow'} risk: "
                                    f"edge to the {late if wetter_am else early}")
                        if rd.get("waveEdge"):
                            t = rd["waveEdge"]["txt"]
                            if not small:
                                t = t.replace("wave get ", "wave gets ").replace("wave carry ", "wave carries ")
                            rd["waveEdge"]["txt"] = t[0].upper() + t[1:]
                payload["rounds"].append(rd)
                d += timedelta(days=1)
                ri += 1

            # brief
            parts = []
            inw = [r for r in payload["rounds"] if r.get("inWindow")]
            if inw:
                windy = max(inw, key=lambda r: r["wind"])
                if windy["wind"] >= 12:
                    parts.append(f"{windy['name'].split(' · ')[0]} is the wind day: "
                                 f"{windy['wind']} mph average, gusts to {windy['gust']}.")
                edges = [r for r in inw if r.get("waveEdge")]
                for r in edges[:2]:
                    parts.append(f"{r['name'].split(' · ')[0]}: {r['waveEdge']['txt']}.")
                wet = [r for r in inw if r["rain"] >= 45]
                if wet:
                    parts.append("Rain watch: " + ", ".join(f"{r['name'].split(' · ')[0]} ({r['rain']}%)"
                                                            for r in wet) + ".")
                elif not edges:
                    parts.append("Nothing in the forecast separates the days or the draw." if team or len(inw) < 2 else
                                 "No serious weather separation this week: early and late tee times play close to even.")
            payload["brief"] = " ".join(parts)
        else:
            # weeks away: say when it starts and when the forecast does
            payload["waiting"] = dict(opens=opens.isoformat(), first=r1.isoformat())
            payload["brief"] = (f"Next up: {current['name']} at {current['course']}, {dates(current)}. "
                                f"The first round-by-round forecast posts {opens.strftime('%B %-d')}.")

    if not current:
        payload["seasonComplete"] = True
        payload["brief"] = "The season is complete. The radar returns with the first event of the new one."
    with open(OUT, "w") as f:
        json.dump(payload, f, separators=(",", ":"))
    ev = payload["event"]["name"] if payload["event"] else "no event"
    print(f"Wrote {OUT}: {ev}, {len([r for r in payload['rounds'] if r.get('inWindow')])} rounds in window")


if __name__ == "__main__":
    main()
