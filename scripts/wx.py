#!/usr/bin/env python3
"""Weather helpers every builder shares.

forecast(...)      a venue's hours, from the US National Weather Service, which sees
                   six to seven days ahead; or from MET Norway (the Norwegian
                   Meteorological Institute), which sees nine, for a venue abroad,
                   an event further out, and whenever the first will not answer.
                   Both are free for a site that sells a subscription. Open-Meteo,
                   which this site used until Dec 24, 2026, is free for
                   non-commercial use only: no build asks it for a forecast.
prefetch(...)      the same for many venues, a few at a time
wet(temp, snow)    what falls when something falls: "rain", "mix" or "snow"
expect(...)        the wind, rain and snow to count on: a forecast less its usual miss
sky_word(...)      the icon and words for an hour
axis_angle(...)    wind against a field's long axis; wind_class() names it
clock_et(...)      an hour at the venue as Eastern time -- the site's one clock
om(url)            for the yearly rebuilds of past-game weather only
"""
import json
import os
import re
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

ET = ZoneInfo("America/New_York")
WET_WORD = dict(rain=("🌧️", "Rain risk"), mix=("🌨️", "Rain or snow"), snow=("🌨️", "Snow risk"))


# ------------------------------------------------------------------ the forecast
class TooFar(Exception):
    """The event is further ahead than the forecast goes."""


HDRS = {"User-Agent": "dfsradar.com forecast build (https://dfsradar.com)"}      # both ask to know who is calling
MET_URL = "https://api.met.no/weatherapi/locationforecast/2.0/complete?lat={:.4f}&lon={:.4f}"
F, MPH = (lambda c: c * 9 / 5 + 32), 2.23694        # from Celsius; miles an hour in a metre a second
# the name the builders use for an hour's value -> (the Weather Service's, its unit, into ours)
NWS_LAYER = {
    "temperature_2m": ("temperature", "degC", F),
    "dew_point_2m": ("dewpoint", "degC", F),
    "relative_humidity_2m": ("relativeHumidity", "percent", float),
    "wind_speed_10m": ("windSpeed", "km_h-1", lambda v: v * 0.621371),
    "wind_gusts_10m": ("windGust", "km_h-1", lambda v: v * 0.621371),
    "wind_direction_10m": ("windDirection", "degree_(angle)", float),
    "cloud_cover": ("skyCover", "percent", float),
    "precipitation_probability": ("probabilityOfPrecipitation", "percent", float),
    "snowfall": ("snowfallAmount", "mm", lambda v: v / 25.4),                       # inches
}
NWS_MAY_LACK = ("snowfall", "wind_gusts_10m")       # snow amounts only reach about three days
_have = {}                                          # {(service, place): its hours, or None: no answer}


def _json(url, tries=3):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=HDRS), timeout=30) as r:
                return json.loads(r.read())
        except Exception as e:
            if i == tries - 1 or getattr(e, "code", None) in (403, 404):      # 404: not in the United States
                raise
            time.sleep(5 * (i + 1))


def _nws_hours(layer, unit, total):
    """{UTC hour: value} from its list of (start/length, value)."""
    layer = layer or {}
    rows, out = layer.get("values") or [], {}
    if rows and not str(layer.get("uom")).endswith(":" + unit):
        raise ValueError(f"unit {layer.get('uom')}, expected {unit}")
    for v in rows:
        start, _, span = v["validTime"].partition("/")
        m = re.match(r"P(?:(\d+)D)?(?:T(?:(\d+)H)?)?", span)
        n = max(1, int(m[1] or 0) * 24 + int(m[2] or 0))
        t = datetime.fromisoformat(start).astimezone(timezone.utc)
        if v["value"] is not None:
            out.update({t + timedelta(hours=i): v["value"] / n if total else v["value"] for i in range(n)})
    return out


def _table(by, L, last, tz):
    """{"by": the service, "hourly": {name: [a value an hour, from midnight at the venue]},
    "last": its last hour}. An hour the service skipped carries the one before it, except for
    what it may lack."""
    z = ZoneInfo(tz)
    t = datetime.now(z).replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
    hours, seen = {k: [] for k in ("time", *L)}, {k: v[min(v)] for k, v in L.items() if v}
    while t <= last:
        hours["time"].append(t.astimezone(z).strftime("%Y-%m-%dT%H:%M"))
        for k, v in L.items():
            x = v.get(t)
            if x is not None:
                seen[k] = x
            hours[k].append(x if x is not None or k in NWS_MAY_LACK else seen.get(k))
        t += timedelta(hours=1)
    hours["surface_pressure"] = [None] * len(hours["time"])       # neither service gives it in one form
    return dict(by=by, hourly=hours, last=last)


def nws(lat, lon, tz):
    """The National Weather Service's forecast for the 2.5 km square a venue sits in, to
    8 PM Eastern six days from now, or seven once an office adds its new day in the
    afternoon. United States only: elsewhere, a 404."""
    grid = _json(f"https://api.weather.gov/points/{round(lat, 4)},{round(lon, 4)}")["properties"]["forecastGridData"]
    g, L = _json(grid)["properties"], {}
    for k, (name, unit, ours) in NWS_LAYER.items():
        L[k] = {t: ours(v) for t, v in _nws_hours(g.get(name), unit, k == "snowfall").items()}
    gone = [k for k in L if not L[k] and k not in NWS_MAY_LACK]
    if gone:
        raise ValueError("no " + ", ".join(gone))
    return _table("nws", L, min(max(L["temperature_2m"]), max(L["wind_speed_10m"])), tz)


def _chance(inches):
    """MET Norway forecasts how much rain, not how likely, outside northern Europe. How often
    rain came when one model run had this much of it over four hours (fall 2026, 20 US
    stadiums, up to three days ahead), in percent."""
    return next(p for top, p in ((0.004, 5), (0.02, 20), (0.1, 50), (0.4, 70), (99, 85)) if inches < top)


def met(lat, lon, tz):
    """MET Norway's forecast: anywhere in the world, hourly for two or three days, then every
    six hours out to nine or so. Straight lines fill the hours between."""
    rows = [(datetime.fromisoformat(r["time"].replace("Z", "+00:00")), r["data"])
            for r in _json(MET_URL.format(lat, lon))["properties"]["timeseries"]]
    L, rain = {k: {} for k in NWS_LAYER}, {}
    for (t, a), (u, b) in zip(rows, rows[1:]):
        x, y, n = a["instant"]["details"], b["instant"]["details"], round((u - t).total_seconds() / 3600)
        ahead = a.get("next_1_hours") if n == 1 else a.get("next_6_hours")
        fall = ((ahead or {}).get("details") or {}).get("precipitation_amount") or 0
        snow = "snow" in ((ahead or {}).get("summary") or {}).get("symbol_code", "")
        for i in range(n):
            h, now = t + timedelta(hours=i), {k: v + (y.get(k, v) - v) * i / n for k, v in x.items()}
            L["temperature_2m"][h] = F(now["air_temperature"])
            L["dew_point_2m"][h] = F(now["dew_point_temperature"])
            L["relative_humidity_2m"][h] = now["relative_humidity"]
            L["wind_speed_10m"][h] = now["wind_speed"] * MPH
            L["wind_direction_10m"][h] = x["wind_from_direction"]
            L["cloud_cover"][h] = now["cloud_area_fraction"]
            if "wind_speed_of_gust" in x:
                L["wind_gusts_10m"][h] = x["wind_speed_of_gust"] * MPH
            rain[h] = fall / (1 if n == 1 else 6) / 25.4                       # inches in the hour
            L["snowfall"][h] = rain[h] * 10 if snow else 0
    for h in rain:
        L["precipitation_probability"][h] = _chance(sum(rain.get(h + timedelta(hours=i), 0) for i in range(-1, 3)))
    return _table("met", L, max(L["temperature_2m"]), tz)


def _ask(service, place):
    """A service's answer for a place, asked for once a run."""
    if (service, place) not in _have:
        try:
            _have[service, place] = service(*place)
        except Exception as e:
            _have[service, place] = None
            if service is met or getattr(e, "code", None) != 404:         # 404: not in the United States
                print(f"    {SERVICE[service]} at {place[0]}, {place[1]}: {type(e).__name__}: {e}")
    return _have[service, place]


SERVICE = {nws: "National Weather Service", met: "MET Norway"}


def prefetch(places, at_once=4):
    """Ask for many venues, [(lat, lon, tz)], a few at a time."""
    todo = list(dict.fromkeys(places))
    with ThreadPoolExecutor(at_once) as pool:
        got = list(pool.map(lambda p: any(_ask(s, p) for s in SERVICE), todo))
    if todo:
        print(f"  forecasts: {sum(got)} of {len(todo)} venues")


def forecast(lat, lon, tz, until=None):
    """One venue's hours, all from the first service that sees as far as `until`, an aware
    datetime: the last hour the event needs."""
    seen = []
    for service in SERVICE:
        fc = _ask(service, (lat, lon, tz))
        if fc and (not until or fc["last"] >= until):
            return fc
        seen += [fc["last"]] if fc else []
    if not seen:
        raise RuntimeError(f"no forecast service answered for {lat}, {lon}")
    raise TooFar(f"the forecast stops at {max(seen):%b %-d, %H:00} UTC")


def om(url):
    """An Open-Meteo archive address with our key on it."""
    return url.replace("https://archive-api.", "https://customer-archive-api.") + "&apikey=" + paid()


def paid():
    return (os.environ.get("OPEN_METEO_API_KEY") or "").strip()


def archive_open(what):
    """Whether we may ask for past-game weather. It comes from Open-Meteo's archive, whose
    free service is for non-commercial use: without a paid key in the repository secret
    OPEN_METEO_API_KEY nothing asks, and `what` stays as it is."""
    if not paid():
        print(f"::warning title=No past-game weather::{what} (no OPEN_METEO_API_KEY)")
    return bool(paid())


def last_page(path):
    """{game id: the game as the page has it now}: what a game keeps when no
    service will give it a new forecast, instead of taking the whole page down."""
    try:
        with open(path) as f:
            return {str(g.get("id")): g for g in json.load(f).get("games") or []}
    except (OSError, ValueError):
        return {}


def held_ok(held, total):
    """Say which games are on their last forecast; refuse a page made mostly of them."""
    if len(held) > max(2, total // 3):
        raise RuntimeError(f"no new forecast for {len(held)} of {total} games")
    if held:
        print(f"::warning title=Games on their last forecast::{'; '.join(held)}")


def wet(temp, snow=None):
    """temp in F, snow = forecast snowfall for the hour (any unit) or None."""
    if temp is None:
        return "rain"
    if snow and snow > 0 and temp <= 38:
        return "snow" if temp <= 35 else "mix"
    return "snow" if temp <= 32 else "mix" if temp <= 35 else "rain"


# What a wind forecast has been worth: above 8 mph, the wind that came was a + b x the
# wind forecast, by how many days ahead the forecast was made (0 to 7). "What came" is the
# wind on file for past games, which our tests are built on.
# nws   735 outdoor NFL games, Sept 2022 - Jan 2026, against the National Blend of Models
#       at the nearest airport as it stood early that morning and one and two days before
#       (Iowa State's archive), scaled to the stadium by how the Weather Service's forecast
#       differs between the two; three to seven days from the 175 night games. The Weather
#       Service builds its forecast on that blend.
# met   one weather model, unblended: Open-Meteo's forecasts for 20 outdoor NFL stadiums,
#       Sept 23 - Dec 18, 2026, 17,400 hours a day ahead. Runs further over than a blend.
WORTH = dict(
    nws=[(1.7, 0.765), (1.7, 0.765), (2.4, 0.69), (2.5, 0.68), (2.5, 0.665), (2.6, 0.64), (2.8, 0.60), (3.1, 0.55)],
    met=[(0.63, 0.865), (0.68, 0.789), (0.99, 0.707), (1.79, 0.627), (2.24, 0.569), (2.67, 0.512), (3.11, 0.449),
         (4.38, 0.314)])
# And a chance of rain: in the same 735 games, a wet one (a tenth of an inch in the four
# hours from kickoff) came 0.62 x p x p of the time, p being the highest chance forecast in
# them: 92% meant a wet game 58% of the time, 47% meant one 16%. Same at every distance.
WET = 0.62


def expect(fc, wind, hours, pct=0, snow=0):
    """(wind, rain, snow) to count on from a forecast `fc` for an event `hours` away: mph,
    and the chance, 0 to 1, of a wet game or a snowy one. `pct` is the highest hourly
    chance from kickoff to three hours on and `snow` the inches forecast in them (the tests
    call half an inch a snow game). Every effect is worked out from these; pages show the
    forecast."""
    worth = WORTH[fc["by"]]
    day = min(max(hours / 24, 0), len(worth) - 1)
    i = min(int(day), len(worth) - 2)
    a, b = (x + (y - x) * (day - i) for x, y in zip(worth[i], worth[i + 1]))
    p = WET * (min(max(pct or 0, 0), 100) / 100) ** 2
    return round(min(wind, a + b * wind), 1), *((0.0, round(p, 2)) if (snow or 0) >= 0.5 else (round(p, 2), 0.0))


def sky_word(cloud, pp, hour, temp=None, snow=None, at=55):
    night = hour >= 20 or hour < 6
    if pp is not None and pp >= at:
        return WET_WORD[wet(temp, snow)]
    if cloud is None:
        return ("🌤️", "—")
    if cloud >= 85:
        return ("☁️", "Overcast")
    if cloud >= 45:
        return ("🌙", "Partly cloudy") if night else ("⛅", "Partly cloudy")
    return ("🌙", "Clear") if night else ("☀️", "Sunny")


def axis_angle(wind_from, bearing):
    """0 = wind straight down the field's long axis, 90 = pure crosswind."""
    d = (wind_from - bearing) % 180
    return min(d, 180 - d)


def wind_class(ax):
    return "along" if ax <= 30 else "cross" if ax >= 60 else "angled"


def clock_et(stamp, tz, fmt="%-I %p"):
    """'2026-12-25T12:00' at a venue in `tz` -> '1 PM' Eastern."""
    t = datetime.fromisoformat(stamp).replace(tzinfo=ZoneInfo(tz))
    return t.astimezone(ET).strftime(fmt)
