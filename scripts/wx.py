#!/usr/bin/env python3
"""Weather helpers every builder shares.

om(url)            Open-Meteo's free service is for non-commercial use, and this
                   site sells a subscription. With a paid key in the repo secret
                   OPEN_METEO_API_KEY every request goes to the customer servers;
                   without one it goes where it always has. No other change needed.
wet(temp, snow)    what falls when something falls: "rain", "mix" or "snow"
sky_word(...)      the icon and words for an hour
axis_angle(...)    wind against a field's long axis; wind_class() names it
clock_et(...)      an hour at the venue as Eastern time -- the site's one clock
"""
import os
from datetime import datetime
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


def wet(temp, snow=None):
    """temp in F, snow = forecast snowfall for the hour (any unit) or None."""
    if temp is None:
        return "rain"
    if snow and snow > 0 and temp <= 38:
        return "snow" if temp <= 35 else "mix"
    return "snow" if temp <= 32 else "mix" if temp <= 35 else "rain"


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
