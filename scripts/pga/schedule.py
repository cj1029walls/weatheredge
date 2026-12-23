"""Curated PGA Tour schedule — no API dependency.

Each event: tournament name, course, city, coordinates, IANA timezone, and
round dates (r1 = first round, end = last). Team events flagged. The list runs
in date order; in a week with two events the main one comes first (that is the
one the site covers).

  team   a cup: team match play, no waves and no PRO board
  small  fields of 80 or fewer: tee times run in one block, so the split is early
         against late starters, not two waves
  pairs  two-man teams (the Zurich): a normal forecast, but no PRO board
  hole   the hole the 3D view draws: number, par, yards, dogleg (-1 left,
         1 right), where the water is
  hist   where the COURSE's history sits in data/pga/deep.json when it is not
         simply this event's own past editions: [(event key, years or None)].
         The Sentry moved to Torrey Pines, so its course history is the old
         Farmers Insurance Open's; the 2027 U.S. Open is at Pebble Beach.
         (scripts/pga/courses.py knows which editions of an event were away.)

Refresh yearly when the new schedule drops (source: pgatour.com). 2027 was
entered on Dec 23, 2026, and every date matches ESPN's schedule of that day.
The fall events are on ESPN's list with dates only: they are in at the course
each used in 2026 -- check the courses in August. Left out: the Puerto Rico Open
(opposite the Genesis), Mexico and Austin (no 2027 date yet).
"""

EVENTS = [
    dict(hole=dict(n=15, par=5, yds=545, dl=1,  water="front"),
         name="Wyndham Championship", course="Sedgefield Country Club",
         city="Greensboro, NC", lat=36.048, lon=-79.888, tz="America/New_York",
         r1="2026-08-06", end="2026-08-09", team=False),
    dict(hole=dict(n=11, par=3, yds=158, dl=0,  water="left"),
         name="FedEx St. Jude Championship", course="TPC Southwind",
         city="Memphis, TN", lat=35.062, lon=-89.853, tz="America/Chicago",
         r1="2026-08-13", end="2026-08-16", team=False),
    dict(hole=dict(n=17, par=5, yds=558, dl=1,  water="right"),
         name="BMW Championship", course="Bellerive Country Club",
         city="Town and Country, MO", lat=38.632, lon=-90.438, tz="America/Chicago",
         r1="2026-08-20", end="2026-08-23", team=False),
    dict(hole=dict(n=15, par=3, yds=210, dl=0,  water="front"),
         name="TOUR Championship", course="East Lake Golf Club",
         city="Atlanta, GA", lat=33.740, lon=-84.308, tz="America/New_York",
         r1="2026-08-27", end="2026-08-30", team=False),
    dict(hole=dict(n=16, par=4, yds=445, dl=-1, water="left"),
         name="Biltmore Championship", course="The Cliffs at Walnut Cove",
         city="Asheville, NC", lat=35.438, lon=-82.525, tz="America/New_York",
         r1="2026-09-17", end="2026-09-20", team=False),
    dict(hole=dict(n=17, par=3, yds=193, dl=0,  water="front"),
         name="Presidents Cup", course="Medinah Country Club",
         city="Medinah, IL", lat=41.973, lon=-88.045, tz="America/Chicago",
         r1="2026-09-24", end="2026-09-27", team=True),
    dict(hole=dict(n=15, par=3, yds=180, dl=0,  water="none", desert=True),
         name="Bank of Utah Championship", course="Black Desert Resort GC",
         city="Ivins, UT", lat=37.168, lon=-113.679, tz="America/Denver",
         r1="2026-10-01", end="2026-10-04", team=False),
    dict(hole=dict(n=18, par=4, yds=460, dl=1,  water="none"),
         name="Baycurrent Classic", course="Yokohama Country Club",
         city="Yokohama, Japan", lat=35.383, lon=139.532, tz="Asia/Tokyo",
         r1="2026-10-08", end="2026-10-11", team=False),
    dict(hole=dict(n=16, par=3, yds=235, dl=0,  water="left"),
         name="Butterfield Bermuda Championship", course="Port Royal Golf Course",
         city="Southampton, Bermuda", lat=32.253, lon=-64.863, tz="Atlantic/Bermuda",
         r1="2026-10-22", end="2026-10-25", team=False),
    dict(hole=dict(n=18, par=4, yds=452, dl=-1, water="right"),
         name="VidantaWorld Mexico Open", course="Vidanta Vallarta",
         city="Puerto Vallarta, Mexico", lat=20.691, lon=-105.294, tz="America/Bahia_Banderas",
         r1="2026-10-29", end="2026-11-01", team=False),
    dict(hole=dict(n=17, par=3, yds=167, dl=0, water="none", desert=True),
         name="World Wide Technology Championship", course="El Cardonal at Diamante",
         city="Los Cabos, Mexico", lat=22.903, lon=-110.021, tz="America/Mazatlan",
         r1="2026-11-05", end="2026-11-08", team=False),
    dict(hole=dict(n=18, par=5, yds=570, dl=-1, water="front"),
         # Announced as the Good Good Championship; Good Good withdrew as title
         # sponsor in Aug 2026 and the TOUR renamed it (presented by Compliance
         # Solutions since Nov 2).
         name="Austin Championship", course="Omni Barton Creek (Fazio Canyons)",
         city="Austin, TX", lat=30.293, lon=-97.872, tz="America/Chicago",
         r1="2026-11-12", end="2026-11-15", team=False),
    dict(hole=dict(n=17, par=3, yds=180, dl=0,  water="left"),
         name="The RSM Classic", course="Sea Island GC (Seaside)",
         city="St. Simons Island, GA", lat=31.152, lon=-81.390, tz="America/New_York",
         r1="2026-11-19", end="2026-11-22", team=False),
]

LA, PHX, CT, NY = "America/Los_Angeles", "America/Phoenix", "America/Chicago", "America/New_York"


def _e(r1, end, name, course, city, lat, lon, tz, hole, team=False, **more):
    n, par, yds, dl, water = hole
    return dict(hole=dict(n=n, par=par, yds=yds, dl=dl, water=water, **({"desert": True} if more.pop("desert", 0) else {})),
                name=name, course=course, city=city, lat=lat, lon=lon, tz=tz,
                r1=f"2027-{r1}", end=f"2027-{end}", team=team, **more)


EVENTS += [
    _e("01-21", "01-24", "The American Express", "PGA WEST (Stadium Course)", "La Quinta, CA",
       33.643, -116.268, LA, (17, 3, 165, 0, "front")),
    _e("01-27", "01-30", "The Sentry", "Torrey Pines (South Course)", "San Diego, CA",
       32.904, -117.245, LA, (3, 3, 201, 0, "none"), hist=[("torrey", None), ("riviera", [2025]), ("us-open", [2021])]),
    _e("02-04", "02-07", "AT&T Pebble Beach Pro-Am", "Pebble Beach Golf Links", "Pebble Beach, CA",
       36.569, -121.951, LA, (7, 3, 106, 0, "right"), hist=[("pebble", None), ("us-open", [2019])], small=True),
    _e("02-11", "02-14", "WM Phoenix Open", "TPC Scottsdale (Stadium Course)", "Scottsdale, AZ",
       33.640, -111.910, PHX, (16, 3, 163, 0, "none"), desert=True),
    _e("02-18", "02-21", "The Genesis Invitational", "The Riviera Country Club", "Pacific Palisades, CA",
       34.050, -118.501, LA, (10, 4, 315, 0, "none"), small=True),
    _e("02-25", "02-28", "Cognizant Classic in The Palm Beaches", "PGA National (Champion Course)",
       "Palm Beach Gardens, FL", 26.827, -80.142, NY, (17, 3, 175, 0, "front")),
    _e("03-04", "03-07", "Cadillac Championship", "Trump National Doral (Blue Monster)", "Miami, FL",
       25.814, -80.340, NY, (18, 4, 473, -1, "left"), small=True),
    _e("03-11", "03-14", "THE PLAYERS Championship", "TPC Sawgrass (Stadium Course)", "Ponte Vedra Beach, FL",
       30.197, -81.393, NY, (17, 3, 141, 0, "front")),
    _e("03-18", "03-21", "Arnold Palmer Invitational", "Bay Hill Club & Lodge", "Orlando, FL",
       28.459, -81.510, NY, (18, 4, 458, 1, "front"), small=True),
    _e("03-25", "03-28", "Texas Children's Houston Open", "Memorial Park Golf Course", "Houston, TX",
       29.773, -95.433, CT, (16, 5, 616, 0, "right")),
    _e("04-01", "04-04", "Valero Texas Open", "TPC San Antonio (Oaks Course)", "San Antonio, TX",
       29.665, -98.400, CT, (16, 3, 183, 0, "none")),
    _e("04-08", "04-11", "Masters Tournament", "Augusta National Golf Club", "Augusta, GA",
       33.503, -82.020, NY, (12, 3, 155, 0, "front")),
    _e("04-15", "04-18", "RBC Heritage", "Harbour Town Golf Links", "Hilton Head Island, SC",
       32.136, -80.810, NY, (18, 4, 478, 0, "left"), small=True),
    _e("04-22", "04-25", "Zurich Classic of New Orleans", "TPC Louisiana", "Avondale, LA",
       29.903, -90.189, CT, (18, 5, 585, 1, "right"), pairs=True),
    _e("04-29", "05-02", "THE CJ CUP Byron Nelson", "TPC Craig Ranch", "McKinney, TX",
       33.137, -96.726, CT, (17, 3, 135, 0, "none")),
    _e("05-06", "05-09", "Valspar Championship", "Innisbrook Resort (Copperhead Course)", "Palm Harbor, FL",
       28.111, -82.757, NY, (16, 4, 475, 1, "right")),
    _e("05-13", "05-16", "Truist Championship", "Quail Hollow Club", "Charlotte, NC",
       35.116, -80.842, NY, (17, 3, 190, 0, "left"), hist=[("truist", None), ("pga-champ", [2025])], small=True),
    _e("05-13", "05-16", "ONEflight Myrtle Beach Classic", "Dunes Golf & Beach Club", "Myrtle Beach, SC",
       33.757, -78.797, NY, (13, 5, 625, 1, "right")),
    _e("05-20", "05-23", "PGA Championship", "PGA Frisco (Fields Ranch East)", "Frisco, TX",
       33.210, -96.849, CT, (18, 5, 575, 0, "left"), hist=[]),
    _e("05-27", "05-30", "Charles Schwab Challenge", "Colonial Country Club", "Fort Worth, TX",
       32.717, -97.372, CT, (5, 4, 476, 1, "right")),
    _e("06-03", "06-06", "the Memorial Tournament", "Muirfield Village Golf Club", "Dublin, OH",
       40.141, -83.141, NY, (12, 3, 180, 0, "front"), hist=[("memorial", None), ("workday-charity-open", [2020])], small=True),
    _e("06-10", "06-13", "RBC Canadian Open", "TPC Toronto at Osprey Valley (North Course)", "Caledon, ON",
       43.840, -80.041, "America/Toronto", (14, 3, 144, 0, "none")),
    _e("06-17", "06-20", "U.S. Open", "Pebble Beach Golf Links", "Pebble Beach, CA",
       36.569, -121.951, LA, (7, 3, 109, 0, "right"), hist=[("pebble", None), ("us-open", [2019])]),
    _e("06-24", "06-27", "Travelers Championship", "TPC River Highlands", "Cromwell, CT",
       41.632, -72.640, NY, (15, 4, 296, 0, "left"), small=True),
    _e("07-01", "07-04", "John Deere Classic", "TPC Deere Run", "Silvis, IL",
       41.478, -90.392, CT, (16, 3, 158, 0, "left")),
    _e("07-08", "07-11", "Genesis Scottish Open", "The Renaissance Club", "North Berwick, Scotland",
       56.051, -2.809, "Europe/London", (18, 4, 481, 0, "none")),
    _e("07-08", "07-11", "ISCO Championship", "Hurstbourne Country Club", "Louisville, KY",
       38.238, -85.592, "America/Kentucky/Louisville", (18, 4, 450, 0, "none")),
    _e("07-15", "07-18", "The Open", "St Andrews (Old Course)", "St Andrews, Scotland",
       56.343, -2.803, "Europe/London", (17, 4, 495, 1, "none"), hist=[("the-open", [2022])]),
    _e("07-15", "07-18", "Corales Puntacana Championship", "Corales Golf Course", "Punta Cana, Dominican Republic",
       18.565, -68.342, "America/Santo_Domingo", (18, 4, 501, 1, "right")),
    _e("07-22", "07-25", "3M Open", "TPC Twin Cities", "Blaine, MN",
       45.177, -93.213, CT, (18, 5, 596, 1, "right")),
    _e("07-29", "08-01", "Sompo Championship", "Silverado Resort (North Course)", "Napa, CA",
       38.348, -122.266, LA, (17, 3, 182, 0, "front")),
    _e("08-05", "08-08", "The GO by Raymond James", "Sedgefield Country Club", "Greensboro, NC",
       36.014, -79.887, NY, (15, 5, 545, 1, "front")),
    _e("08-12", "08-15", "FedEx St. Jude Championship", "TPC Southwind", "Memphis, TN",
       35.057, -89.779, CT, (11, 3, 168, 0, "front"), small=True),
    _e("08-19", "08-22", "BMW Championship", "Liberty National Golf Club", "Jersey City, NJ",
       40.698, -74.069, NY, (14, 3, 150, 0, "right"), hist=[("the-northern-trust", [2019, 2021])], small=True),
    _e("08-26", "08-29", "TOUR Championship", "East Lake Golf Club", "Atlanta, GA",
       33.744, -84.303, NY, (15, 3, 215, 0, "front"), small=True),
    _e("09-17", "09-19", "Ryder Cup", "Adare Manor", "Adare, Ireland",
       52.566, -8.783, "Europe/Dublin", (18, 5, 548, 0, "left"), team=True),
    _e("09-30", "10-03", "Biltmore Championship", "The Cliffs at Walnut Cove", "Asheville, NC",
       35.438, -82.525, NY, (16, 4, 445, -1, "left")),
    _e("10-07", "10-10", "Bank of Utah Championship", "Black Desert Resort GC", "Ivins, UT",
       37.168, -113.679, "America/Denver", (15, 3, 180, 0, "none"), desert=True),
    _e("10-21", "10-24", "Baycurrent Classic", "Yokohama Country Club", "Yokohama, Japan",
       35.383, 139.532, "Asia/Tokyo", (18, 4, 460, 1, "none")),
    _e("11-04", "11-07", "World Wide Technology Championship", "El Cardonal at Diamante", "Los Cabos, Mexico",
       22.903, -110.021, "America/Mazatlan", (17, 3, 167, 0, "none"), desert=True),
    _e("11-11", "11-14", "Butterfield Bermuda Championship", "Port Royal Golf Course", "Southampton, Bermuda",
       32.253, -64.863, "Atlantic/Bermuda", (16, 3, 235, 0, "left")),
    _e("11-18", "11-21", "The RSM Classic", "Sea Island GC (Seaside)", "St. Simons Island, GA",
       31.152, -81.390, NY, (17, 3, 180, 0, "left")),
]
