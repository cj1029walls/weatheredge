#!/usr/bin/env python3
"""NASCAR weekly build: next Cup race + green-flag forecast + rain/delay
outlook -> site/nascar/data.json.

Cup cars don't race ovals in the rain, so at an oval the rain number IS the
story: a delay pushes the race into the night or to Monday, which changes DFS
slates entirely. On a road course they race on, on wet-weather tires, so the
same number means changing grip instead. We also track the temperature swing
through the race window (grip goes up as the track cools).

Schedule is curated in scripts/nascar/schedule.py. Start times NASCAR had not
announced when it was entered are read from ESPN's calendar.

No third-party dependencies.
"""
import functools, json, os, re, sys, time, urllib.request
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

print = functools.partial(print, flush=True)
ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
sys.path.insert(0, os.path.dirname(__file__))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
from schedule import RACES
from deep_history import EXHIBITION, SB_URL
import wx as W

OUT = os.path.join(ROOT, "site", "nascar", "data.json")

FC_URL = ("https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}"
          "&hourly=temperature_2m,wind_speed_10m,wind_gusts_10m,cloud_cover,"
          "precipitation_probability,relative_humidity_2m"
          "&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone={tz}&forecast_days=16")

ET = ZoneInfo("America/New_York")  # real Eastern time: a fixed UTC-4 is an hour off from Nov 1 (DST ends)
WINDOW = 15                        # days ahead the forecast reaches
TBA_ET = "15:00"                   # the hours shown until a start time is announced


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


def day(s):
    return datetime.strptime(s, "%Y-%m-%d").date()


def green_flag(race):
    """Start time in ET as "HH:MM": ESPN's when it has one (it moves with the
    broadcast), else the schedule's, else None. ESPN files a race without a time
    at midnight Eastern."""
    try:
        for ev in get_json(SB_URL.format(y=race["date"][:4]), tries=2).get("events") or []:
            if bool(EXHIBITION.search(ev.get("name") or "")) != bool(race.get("exhibition")):
                continue
            t = datetime.fromisoformat((ev.get("date") or "").replace("Z", "+00:00")).astimezone(ET)
            if t.date().isoformat() == race["date"] and (t.hour, t.minute) != (0, 0):
                return t.strftime("%H:%M")
    except Exception as e:
        print(f"start time: ESPN's calendar unavailable ({e})")
    return race.get("et")


def clock(hhmm):
    h, m = map(int, hhmm.split(":"))
    return f"{h % 12 or 12}:{m:02d} {'PM' if h >= 12 else 'AM'} ET"


def atlas(track):
    """The track's page in the Venue Atlas, if it has one."""
    s = re.sub(r"[^a-z0-9]+", "-", track.lower()).strip("-")
    return s if os.path.exists(os.path.join(ROOT, "site", "atlas", s, "index.html")) else None


def main():
    now = datetime.now(ET)
    today = now.date()
    nxt = next((r for r in RACES if day(r["date"]) >= today), None)
    on_deck = [r for r in RACES if r["date"] > (nxt["date"] if nxt else today.isoformat())][:3]

    left = sum(1 for r in RACES if day(r["date"]) >= today)
    if left < 3:
        print(f"::warning::scripts/nascar/schedule.py has {left} race(s) left — add next season's schedule")
    payload = dict(generated=now.strftime("%Y-%m-%d %H:%M ET"), race=None, brief="",
                   onDeck=[dict(name=r["name"], track=r["track"], city=r["city"],
                                date=day(r["date"]).strftime("%a %b %-d"),
                                chase=bool(r.get("chase")), exhibition=bool(r.get("exhibition")), atlas=atlas(r["track"]))
                           for r in on_deck])

    if nxt:
        rdate = day(nxt["date"])
        opens = rdate - timedelta(days=WINDOW)
        et = green_flag(nxt)
        road = nxt["shape"]["kind"] == "road"
        race = dict(shape=nxt["shape"], key=nxt["key"], name=nxt["name"], track=nxt["track"], city=nxt["city"],
                    chase=bool(nxt.get("chase")), exhibition=bool(nxt.get("exhibition")), road=road,
                    date=nxt["date"], day=rdate.strftime("%A, %B %-d"),
                    time=clock(et) if et else "Time TBA", tba=not et, inWindow=False)
        if today >= opens:
            # green flag in track-local wall clock
            et_h, et_m = map(int, (et or TBA_ET).split(":"))
            green = datetime(rdate.year, rdate.month, rdate.day, et_h, et_m, tzinfo=ET)
            url = FC_URL.format(lat=nxt["lat"], lon=nxt["lon"], tz=nxt["tz"].replace("/", "%2F"))
            h = W.forecast(get_json, url, nxt["lat"], nxt["lon"], nxt["tz"], green + timedelta(hours=3))["hourly"]
            local = green.astimezone(ZoneInfo(nxt["tz"]))
            want = local.strftime("%Y-%m-%dT%H")
            idx = next((i for i, t in enumerate(h["time"]) if t.startswith(want)), None)
            if idx is not None and h["temperature_2m"][idx] is not None:
                race["inWindow"] = True
                hourly = []
                for off in range(-2, 5):
                    j = idx + off
                    if j < 0 or j >= len(h["time"]) or h["temperature_2m"][j] is None:
                        continue
                    hourly.append(dict(
                        lab=W.clock_et(h["time"][j], nxt["tz"]), fp=(off == 0),
                        t=round(h["temperature_2m"][j]), w=round(h["wind_speed_10m"][j]),
                        rain=None if h["precipitation_probability"][j] is None
                             else round(h["precipitation_probability"][j])))
                worst = max((x["rain"] or 0) for x in hourly) if hourly else 0
                temps = [x["t"] for x in hourly]
                race.update(
                    temp=round(h["temperature_2m"][idx]),
                    wind=round(h["wind_speed_10m"][idx]),
                    # forecast models occasionally put gusts under the sustained
                    # wind ("wind 6 mph (gusts 4)") — a gust is never below it
                    gust=max(round(h["wind_gusts_10m"][idx] or 0), round(h["wind_speed_10m"][idx])),
                    rain=None if h["precipitation_probability"][idx] is None
                         else round(h["precipitation_probability"][idx]),
                    rh=None if h["relative_humidity_2m"][idx] is None
                       else round(h["relative_humidity_2m"][idx]),
                    sky=W.sky_word(h["cloud_cover"][idx], h["precipitation_probability"][idx], local.hour,
                                   h["temperature_2m"][idx])[1],
                    hourly=hourly,
                    tempSwing=(max(temps) - min(temps)) if temps else 0,
                    delay=dict(level=("clear" if worst < 20 else "watch" if worst < 45
                                      else "likely" if worst < 70 else "severe"), pct=worst))
                when = "at the green flag" if et else "around 3 PM ET (no start time announced yet)"
                parts = [f"{nxt['name']} at {nxt['track']}: {race['temp']}° and "
                         f"{race['sky'].lower()} {when}, wind {race['wind']} mph"
                         + (f" (gusts {race['gust']})." if race["gust"] > race["wind"] + 1 else ".")]
                if road:
                    if worst >= 45:
                        parts.append(f"Rain is the story: {worst}% peak chance. On a road course Cup cars race on in the "
                                     "wet with rain tires, so expect a change of grip rather than a postponement.")
                    elif worst >= 20:
                        parts.append(f"Some rain around ({worst}% peak). Road courses race in the wet, on rain tires.")
                    else:
                        parts.append("No rain threat.")
                elif worst >= 45:
                    parts.append(f"Rain is the story: {worst}% peak chance in the race window, "
                                 "and Cup cars don't run ovals in the rain. Delay or postponement risk is real.")
                elif worst >= 20:
                    parts.append(f"Some rain around ({worst}% peak): worth watching, ovals don't run wet.")
                else:
                    parts.append("No rain threat: this one should run on time.")
                if race["tempSwing"] >= 12:
                    cools = hourly[-1]["t"] < hourly[0]["t"]
                    parts.append(f"The air {'cools' if cools else 'warms'} {race['tempSwing']}° through the window: "
                                 + ("grip picks up late, watch for handling swings." if cools
                                    else "the track gets slicker as it goes."))
                payload["brief"] = " ".join(parts)
        else:
            payload["waiting"] = dict(opens=opens.isoformat(), first=nxt["date"])
            payload["brief"] = (f"Next up: {nxt['name']} at {nxt['track']}, {race['day']}"
                                + (f" at {race['time']}" if et else "") + ". "
                                f"The first forecast posts {opens.strftime('%B %-d')}.")
        payload["race"] = race
    else:
        payload["seasonComplete"] = True
        payload["brief"] = "The season is complete. The radar returns for Daytona in February."
    with open(OUT, "w") as f:
        json.dump(payload, f, separators=(",", ":"), ensure_ascii=False)
    print(f"Wrote {OUT}: {payload['race']['name'] if payload['race'] else 'no race'}"
          f" (inWindow={payload['race']['inWindow'] if payload['race'] else '-'})")


if __name__ == "__main__":
    main()
