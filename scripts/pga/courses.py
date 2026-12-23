"""Which past editions were played on this year's course.

Golf results are filed by EVENT (scripts/pga/deep_history.py), but history only
means something at the same COURSE, and events move: the Houston Open left the
Golf Club of Houston, the 2025 Genesis was played at Torrey Pines, the U.S. Open
goes somewhere new every June. Everything that shows course history asks here
first -- the PRO board, the Venue Atlas and the wind tags.
"""

# event key -> first season at the course it uses now (events that never moved
# since 2018 are not listed)
SINCE = {
    "houston": 2020,            # Memorial Park; Golf Club of Houston before
    "byron-nelson": 2021,       # TPC Craig Ranch; Trinity Forest before
    "canadian": 2025,           # TPC Toronto; a different course most years before
    "isco-championship": 2025,  # Hurstbourne; Keene Trace before
    "wwt": 2023,                # El Cardonal; Mayakoba before (filed separately)
    "mexico-open": 2022,        # Vidanta Vallarta
    "bermuda": 2019,
    "japan": 2025,              # Yokohama; Narashino (and Sherwood, 2020) before
}

# event key -> seasons it was played somewhere else for a year
AWAY = {
    "riviera": {2025},          # Torrey Pines, after the January 2025 fires
    "truist": {2022, 2025},     # TPC Potomac; Philadelphia Cricket Club
}

# events with a new course every year: no history of their own at any course
ROTATES = {"bmw", "us-open", "the-open", "pga-champ", "team-cup"}

# one edition at a known course, for the wind tag: (lat, lon, timezone)
_TORREY = (32.904, -117.245, "America/Los_Angeles")
_PEBBLE = (36.569, -121.951, "America/Los_Angeles")
_LIBERTY = (40.698, -74.069, "America/New_York")
ONE_OFF = {
    ("riviera", 2025): _TORREY,
    ("us-open", 2019): _PEBBLE,
    ("us-open", 2021): _TORREY,
    ("the-open", 2022): (56.343, -2.803, "Europe/London"),
    ("the-northern-trust", 2019): _LIBERTY,
    ("the-northern-trust", 2021): _LIBERTY,
}


def home(key, year):
    """Was this event at its usual (present) course that year?"""
    return key not in ROTATES and int(year) >= SINCE.get(key, 0) and int(year) not in AWAY.get(key, ())


def played_here(ev, key):
    """(event key, year) -> bool, for the course ev is played on. ev is a
    schedule entry; its hist lists the editions when they are not simply the
    event's own: [(event key, [years] or None for all of them)]."""
    hist = ev.get("hist")
    if hist is None:
        hist = [(key, None)]

    def ok(k, y):
        return any(k == hk and (home(k, y) if years is None else int(y) in years) for hk, years in hist)
    return ok
