#!/usr/bin/env python3
"""Weather helpers every builder shares.

om(url)            Open-Meteo's free service is for non-commercial use, and this
                   site sells a subscription. With a paid key in the repo secret
                   OPEN_METEO_API_KEY every request goes to the customer servers;
                   without one it goes where it always has. No other change needed.
forecast(...)      a venue's hours from Open-Meteo, or from the US National Weather
                   Service when Open-Meteo will not answer. Its free limit is per
                   address, GitHub's machines share theirs with strangers, and a
                   refusal used to leave a page stale until the next build.
prefetch(...)      the same for many venues in one request
nws(...)           the National Weather Service in Open-Meteo's shape. Free for any
                   use, commercial included. WX_FIRST=nws asks it first. Compared
                   on Dec 23, 2026 at 35 of our venues, up to three days ahead: wind
                   10.7 mph against 10.5 on average (2.5 apart in a typical hour),
                   temperature 2.4 degrees apart, direction 7 degrees.
wet(temp, snow)    what falls when something falls: "rain", "mix" or "snow"
expect(...)        the wind, rain and snow to count on: a forecast less its usual miss
sky_word(...)      the icon and words for an hour
axis_angle(...)    wind against a field's long axis; wind_class() names it
clock_et(...)      an hour at the venue as Eastern time -- the site's one clock
"""
import json
import os
import re
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

ET = ZoneInfo("America/New_York")
WET_WORD = dict(rain=("🌧️", "Rain risk"), mix=("🌨️", "Rain or snow"), snow=("🌨️", "Snow risk"))


def om(url):
    key = (os.environ.get("OPEN_METEO_API_KEY") or "").strip()
    if not key:
        return url
    for host in ("api.open-meteo.com", "archive-api.open-meteo.com"):
        url = url.replace(f"https://{host}/", f"https://customer-{host}/")
    return url + ("&" if "?" in url else "?") + "apikey=" + key


# ------------------------------------------------------------------ the forecast
NWS_HDRS = {"User-Agent": "dfsradar.com forecast build (https://dfsradar.com)", "Accept": "application/geo+json"}
# Open-Meteo's name for an hour's value -> (the Weather Service's, its unit, into ours)
NWS_LAYER = {
    "temperature_2m": ("temperature", "degC", lambda v: v * 9 / 5 + 32),
    "dew_point_2m": ("dewpoint", "degC", lambda v: v * 9 / 5 + 32),
    "relative_humidity_2m": ("relativeHumidity", "percent", float),
    "wind_speed_10m": ("windSpeed", "km_h-1", lambda v: v * 0.621371),
    "wind_gusts_10m": ("windGust", "km_h-1", lambda v: v * 0.621371),
    "wind_direction_10m": ("windDirection", "degree_(angle)", float),
    "cloud_cover": ("skyCover", "percent", float),
    "precipitation_probability": ("probabilityOfPrecipitation", "percent", float),
    "precipitation": ("quantitativePrecipitation", "mm", lambda v: v / 25.4),      # inches
    "snowfall": ("snowfallAmount", "mm", lambda v: v / 25.4),
}
NWS_SUMS = ("precipitation", "snowfall")            # totals for the span they cover; only about three days ahead
NWS_MAY_LACK = (*NWS_SUMS, "wind_gusts_10m")
_refused = []                                       # why Open-Meteo stopped answering, once it has this run


def _nws_json(url, tries=3):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=NWS_HDRS), timeout=30) as r:
                return json.loads(r.read())
        except Exception as e:
            if i == tries - 1 or getattr(e, "code", None) == 404:      # 404: not in the United States
                raise
            time.sleep(3 * (i + 1))


def _nws_hours(layer, unit, sums):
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
            out.update({t + timedelta(hours=i): v["value"] / n if sums else v["value"] for i in range(n)})
    return out


def nws(lat, lon, tz, until=None):
    """Hourly forecast in the shape Open-Meteo answers in (Fahrenheit, mph, inches),
    from midnight at the venue to the end of the service's seven days. United
    States only, and no pressure. Raises if it stops before `until`."""
    grid = _nws_json(f"https://api.weather.gov/points/{round(lat, 4)},{round(lon, 4)}")["properties"]["forecastGridData"]
    g = _nws_json(grid)["properties"]
    L = {k: _nws_hours(g.get(name), unit, k in NWS_SUMS) for k, (name, unit, _) in NWS_LAYER.items()}
    gone = [k for k in L if not L[k] and k not in NWS_MAY_LACK]
    if gone:
        raise ValueError("no " + ", ".join(gone))
    last = min(max(L["temperature_2m"]), max(L["wind_speed_10m"]))
    if until and last < until:
        raise ValueError(f"it stops at {last:%b %-d %H:00} UTC, before the event does")
    z = ZoneInfo(tz)
    t = datetime.now(z).replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
    hours = {k: [] for k in ("time", *L, "surface_pressure")}
    seen = {k: L[k][min(L[k])] for k in L if L[k]}              # before its first hour: that hour
    while t <= last:
        hours["time"].append(t.astimezone(z).strftime("%Y-%m-%dT%H:%M"))
        hours["surface_pressure"].append(None)
        for k, (_, _, ours) in NWS_LAYER.items():
            v = L[k].get(t)
            if v is None and k not in NWS_MAY_LACK:
                v = seen[k]                                     # a gap carries the hour before it
            elif v is not None:
                seen[k] = v
            hours[k].append(None if v is None else ours(v))
        t += timedelta(hours=1)
    return dict(hourly=hours, source="nws", last=last)


def nws_first():
    return (os.environ.get("WX_FIRST") or "").strip().lower() == "nws"


def reaches(fc, until):
    """Whether a forecast already in hand covers `until` (Open-Meteo's sixteen days do)."""
    return bool(fc) and (not until or fc.get("last") is None or fc["last"] >= until)


def forecast(get, url, lat, lon, tz, until=None):
    """One venue's hours. `get` is the builder's own get_json, `url` its Open-Meteo
    request, `until` (an aware datetime) the last hour the event needs."""
    if not _refused and not nws_first():
        for i in (0, 1):
            try:
                return get(om(url), tries=1)
            except Exception as e:
                if getattr(e, "code", None) == 429 or i:
                    _refused.append(e)
                    print(f"    Open-Meteo: {e} -- asking the National Weather Service from here on")
                    break
                time.sleep(5)
    try:
        return nws(lat, lon, tz, until)
    except Exception as e:
        print(f"    National Weather Service at {lat}, {lon}: {type(e).__name__}: {e}")
    try:                                            # with all its patience, but only once a run
        return get(om(url), tries=1 if len(_refused) > 1 else 5)
    except Exception as e:
        _refused.append(e)
        raise                                       # the builder says so on the page


def prefetch(get, url, venues, size=40):
    """{key: forecast} for many venues at once; `venues` = [(key, lat, lon, tz)]. Open-Meteo
    takes comma-separated places and answers with a list in the same order. One request a
    venue meant ~110 TLS handshakes on a college Saturday, and when each stalls for the
    45-second timeout, as they did on Sept 25, 2026, a build cannot finish inside its time
    limit (the NFL's 16 took two minutes on a good day). Whatever a batch doesn't bring is
    left to forecast()."""
    out, todo = {}, [] if nws_first() else list({v[0]: v for v in venues}.values())
    for i in range(0, len(todo), size):
        chunk = todo[i:i + size]
        lat, lon, tz = (",".join(str(v[j]).replace("/", "%2F") for v in chunk) for j in (1, 2, 3))
        try:
            res = get(om(url.format(lat=lat, lon=lon, tz=tz)), tries=2)
        except Exception as e:
            print(f"    forecast batch of {len(chunk)} failed ({e}): asking one by one")
            continue
        res = res if isinstance(res, list) else [res]
        if len(res) != len(chunk) or not all(
                isinstance(r, dict) and "hourly" in r and int(r.get("location_id") or 0) == j for j, r in enumerate(res)):
            print(f"    forecast batch answered {len(res)} of {len(chunk)} venues: asking one by one")
            continue
        out.update((v[0], r) for v, r in zip(chunk, res))
    if todo:
        print(f"  forecasts: {len(out)} of {len(todo)} venues in {-(-len(todo) // size)} request(s)")
    return out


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


# What a forecast has been worth, by how many days ahead it was made (0 to 7). Open-Meteo's
# forecasts for the 20 outdoor NFL stadiums as they stood on each of those days, against
# the weather record our tests are built on (its archive), noon to 9 PM, Sept 23 - Dec 18,
# 2026: 17,400 hours a day ahead. Above 8 mph, the wind that came was a + b x the wind
# forecast: of the 12 and 13 mph forecasts made two days ahead, only a third reached 12.
# A wet game (a tenth of an inch in the four hours from kickoff) came up about c x p x p
# of the time, p being the highest hourly chance in those hours. Before this was allowed
# for, two of the first ten NFL calls had lost their weather within a day of posting.
WORTH = [(0.63, 0.865, 1.0), (0.68, 0.789, 0.92), (0.99, 0.707, 0.7), (1.79, 0.627, 0.7),
         (2.24, 0.569, 0.7), (2.67, 0.512, 0.7), (3.11, 0.449, 0.7), (4.38, 0.314, 0.7)]


def expect(wind, hours, pct=0, snow=0):
    """(wind, rain, snow) to count on from a forecast made `hours` ahead: mph, and the
    chance, 0 to 1, of a wet game or a snowy one. `pct` is the highest hourly chance from
    kickoff to three hours on and `snow` the inches forecast in them (the tests call half
    an inch a snow game). Every effect is worked out from these; pages show the forecast."""
    day = min(max(hours / 24, 0), len(WORTH) - 1)
    i = min(int(day), len(WORTH) - 2)
    a, b, c = (x + (y - x) * (day - i) for x, y in zip(WORTH[i], WORTH[i + 1]))
    p = c * (min(max(pct or 0, 0), 100) / 100) ** 2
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
