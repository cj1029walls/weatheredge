"""Curated NASCAR Cup Series schedule — no API dependency.

RACES: date, name, track and, once NASCAR announces it, the green flag in
Eastern time ("HH:MM"). et=None means it was not announced when the schedule
went in: the weekly build then looks it up on ESPN's calendar and says "time TBA"
until it is there.

  chase       one of the last ten races
  exhibition  no points (the Clash, the Duels, the All-Star Race): the forecast
              page covers it, the PRO board and the record do not

TRACKS holds what never changes: where it is, its shape for the drawings (kind,
miles, banking in the turns) and its clock.

Refresh yearly when the new schedule drops (source: jayski.com / nascar.com).
2027 was entered on Dec 23, 2026 and every date matches ESPN's list of that day.
"""

_ET, _CT = "America/New_York", "America/Chicago"

TRACKS = {
    "daytona": dict(track="Daytona International Speedway", city="Daytona Beach, FL", lat=29.185, lon=-81.070, tz=_ET,
                    shape=dict(kind="trioval", mi=2.5, bank=31)),
    "atlanta": dict(track="EchoPark Speedway", city="Hampton, GA", lat=33.387, lon=-84.316, tz=_ET,
                    shape=dict(kind="quadoval", mi=1.54, bank=28)),
    "cota": dict(track="Circuit of the Americas", city="Austin, TX", lat=30.133, lon=-97.641, tz=_CT,
                 shape=dict(kind="road", mi=2.4)),
    "phoenix": dict(track="Phoenix Raceway", city="Avondale, AZ", lat=33.375, lon=-112.311, tz="America/Phoenix",
                    shape=dict(kind="dogleg", mi=1.0, bank=11)),
    "vegas": dict(track="Las Vegas Motor Speedway", city="Las Vegas, NV", lat=36.272, lon=-115.010, tz="America/Los_Angeles",
                  shape=dict(kind="trioval", mi=1.5, bank=20)),
    "darlington": dict(track="Darlington Raceway", city="Darlington, SC", lat=34.295, lon=-79.905, tz=_ET,
                       shape=dict(kind="egg", mi=1.37, bank=25)),
    "bristol": dict(track="Bristol Motor Speedway", city="Bristol, TN", lat=36.516, lon=-82.257, tz=_ET,
                    shape=dict(kind="bullring", mi=0.533, bank=28)),
    "martinsville": dict(track="Martinsville Speedway", city="Martinsville, VA", lat=36.634, lon=-79.851, tz=_ET,
                         shape=dict(kind="paperclip", mi=0.526, bank=12)),
    "talladega": dict(track="Talladega Superspeedway", city="Talladega, AL", lat=33.566, lon=-86.066, tz=_CT,
                      shape=dict(kind="trioval", mi=2.66, bank=33)),
    "texas": dict(track="Texas Motor Speedway", city="Fort Worth, TX", lat=33.037, lon=-97.282, tz=_CT,
                  shape=dict(kind="quadoval", mi=1.5, bank=24)),
    "kansas": dict(track="Kansas Speedway", city="Kansas City, KS", lat=39.116, lon=-94.831, tz=_CT,
                   shape=dict(kind="trioval", mi=1.5, bank=17)),
    "dover": dict(track="Dover Motor Speedway", city="Dover, DE", lat=39.190, lon=-75.530, tz=_ET,
                  shape=dict(kind="oval", mi=1.0, bank=24)),
    "wilkesboro": dict(track="North Wilkesboro Speedway", city="North Wilkesboro, NC", lat=36.161, lon=-81.065, tz=_ET,
                       shape=dict(kind="oval", mi=0.625, bank=13)),
    "charlotte": dict(track="Charlotte Motor Speedway", city="Concord, NC", lat=35.352, lon=-80.683, tz=_ET,
                      shape=dict(kind="quadoval", mi=1.5, bank=24)),
    "nashville": dict(track="Nashville Superspeedway", city="Lebanon, TN", lat=36.046, lon=-86.408, tz=_CT,
                      shape=dict(kind="dshape", mi=1.33, bank=14)),
    "pocono": dict(track="Pocono Raceway", city="Long Pond, PA", lat=41.054, lon=-75.512, tz=_ET,
                   shape=dict(kind="triangle", mi=2.5, bank=14)),
    "michigan": dict(track="Michigan International Speedway", city="Brooklyn, MI", lat=42.065, lon=-84.241, tz="America/Detroit",
                     shape=dict(kind="dshape", mi=2.0, bank=18)),
    "chicagoland": dict(track="Chicagoland Speedway", city="Joliet, IL", lat=41.475, lon=-88.057, tz=_CT,
                        shape=dict(kind="trioval", mi=1.5, bank=18)),
    "iowa": dict(track="Iowa Speedway", city="Newton, IA", lat=41.674, lon=-93.014, tz=_CT,
                 shape=dict(kind="oval", mi=0.875, bank=14)),
    "sonoma": dict(track="Sonoma Raceway", city="Sonoma, CA", lat=38.161, lon=-122.455, tz="America/Los_Angeles",
                   shape=dict(kind="road", mi=1.99)),
    "indy": dict(track="Indianapolis Motor Speedway", city="Speedway, IN", lat=39.795, lon=-86.234, tz="America/Indiana/Indianapolis",
                 shape=dict(kind="flat", mi=2.5, bank=9)),
    "san-diego": dict(track="Naval Base Coronado", city="San Diego, CA", lat=32.699, lon=-117.215, tz="America/Los_Angeles",
                      shape=dict(kind="road", mi=3.4)),
    "gateway": dict(track="World Wide Technology Raceway", city="Madison, IL", lat=38.651, lon=-90.137, tz=_CT,
                    shape=dict(kind="egg", mi=1.25, bank=11)),
    "richmond": dict(track="Richmond Raceway", city="Richmond, VA", lat=37.592, lon=-77.420, tz=_ET,
                     shape=dict(kind="dshape", mi=0.75, bank=14)),
    "glen": dict(track="Watkins Glen International", city="Watkins Glen, NY", lat=42.336, lon=-76.927, tz=_ET,
                 shape=dict(kind="road", mi=2.45)),
    "loudon": dict(track="New Hampshire Motor Speedway", city="Loudon, NH", lat=43.363, lon=-71.461, tz=_ET,
                   shape=dict(kind="flat", mi=1.06, bank=7)),
    "homestead": dict(track="Homestead-Miami Speedway", city="Homestead, FL", lat=25.452, lon=-80.409, tz=_ET,
                      shape=dict(kind="oval", mi=1.5, bank=20)),
}

# The tracks that are not ovals, traced on the ground: metres east and north of the
# middle, one lap, in the direction they race. (c) OpenStreetMap contributors, ODbL.
OUTLINE = {
    "cota": ("-621,-78 -83,-496 -25,-533 -13,-537 -5,-536 2,-529 2,-518 -51,-353 -51,-323 -36,-283 -21,-263 0,-246 "
        "154,-151 173,-125 191,-81 205,-59 220,-48 262,-31 280,-18 288,-7 294,7 303,64 310,81 329,106 358,128 "
        "366,150 364,165 342,235 335,241 317,250 307,289 302,295 291,300 255,299 24,272 18,266 19,254 71,187 "
        "128,101 132,92 131,81 126,72 110,66 54,70 40,76 31,86 10,135 -32,178 -47,183 -78,187 -85,186 -93,181 "
        "-95,171 -92,162 -6,12 0,-7 0,-21 -8,-57 -18,-81 -30,-99 -41,-107 -106,-137 -130,-141 -161,-137 -195,-127 "
        "-226,-110 -237,-100 -293,-21 -353,54 -365,64 -376,67 -391,66 -415,59 -630,-35 -638,-43 -640,-55 -633,-67"),
    "sonoma": ("-304,374 -244,325 -185,306 -153,279 -130,251 -108,237 -81,229 -13,228 5,221 26,208 51,184 128,57 176,14 "
        "211,-10 238,-27 271,-39 367,-58 400,-78 419,-100 441,-145 527,-426 529,-447 525,-459 518,-465 503,-469 "
        "487,-463 475,-451 415,-264 401,-241 386,-227 215,-92 195,-82 172,-78 70,-78 41,-82 15,-96 -18,-125 "
        "-32,-146 -43,-172 -56,-189 -75,-199 -101,-200 -133,-182 -191,-128 -231,-83 -258,-43 -276,-27 -300,-21 "
        "-366,-24 -390,-9 -532,203 -534,211 -523,230 -481,287 -421,361 -377,425 -361,442 -346,446 -331,439 "
        "-326,431 -311,384"),
    "glen": ("252,33 271,-486 264,-513 238,-544 238,-605 241,-622 263,-647 270,-662 277,-705 280,-751 277,-784 "
        "272,-802 262,-817 234,-848 210,-864 187,-870 164,-874 142,-872 117,-865 93,-853 73,-836 55,-815 44,-789 "
        "-91,-179 -106,-143 -128,-120 -161,-105 -373,-91 -395,-87 -415,-73 -426,-61 -438,-36 -441,-20 -440,23 "
        "-398,649 -389,667 -373,678 -349,681 -335,680 -232,663 -125,640 -71,621 -47,603 -20,573 3,527 12,496 "
        "25,406 47,358 82,314 160,249 185,219 219,165 244,97 251,59"),
    "pocono": ("-377,480 -665,325 -712,288 -735,260 -760,215 -769,192 -777,148 -778,96 -771,56 -761,21 -745,-11 -722,-43 "
        "-671,-88 -598,-124 435,-539 466,-549 503,-553 533,-552 567,-546 627,-518 658,-494 689,-454 704,-426 "
        "716,-393 723,-338 720,-309 711,-274 699,-246 676,-209 120,538 98,561 60,589 20,608 -29,621 -86,621 "
        "-115,616 -147,603"),
}
for _k, _p in OUTLINE.items():
    TRACKS[_k]["shape"]["path"] = [[int(n) for n in p.split(",")] for p in _p.split()]

# Also from OpenStreetMap, in the same metres, for the 3D view: the pit lane, where
# known the start/finish line, and the grandstands -- each one its depth, then the
# points along its front row.
GROUNDS = {
    "cota": dict(pit="-442,47 -587,-27 -599,-45 -600,-56 -592,-83 -206,-386 -25,-536", sf=[-291, -336],
        stands=("15,-540,-167,-305,-353 | 26,-61,-600,10,-621 | 27,-136,226,-135,166 | 31,-134,156,-38,20 | "
               "5,-206,-7,-188,29 | 9,-188,-24,-174,12 | 24,33,310,157,321 | 16,-297,115,-222,167 | "
               "20,-111,295,-72,300")),
    "sonoma": dict(pit="486,-291 524,-389 541,-449 535,-469 520,-484 503,-488 475,-483 464,-472 400,-275 383,-246 197,-98 154,-89 71,-85 24,-91",
        stands=("26,18,260,94,201,196,99,302,2 | 21,-443,464,-395,472,-351,493,-299,487 | "
               "27,-350,-71,-392,-46,-423,-13,-498,104,-532,136 | "
               "27,-39,-242,-123,-226,-158,-203,-189,-171,-234,-170")),
    "glen": dict(pit="-437,54 -424,87 -395,529 -377,624 -352,657 -326,670 -294,673 -217,664",
        stands=("4,31,335,69,287 | 11,-381,328,-369,493 | 16,-144,682,-89,651 | 5,-436,626,-435,565 | "
               "26,-76,-138,-94,-80 | 16,-374,776,-311,763 | 17,-410,731,-437,677 | 9,-461,202,-455,169,-457,135 "
               "| 20,-466,-20,-468,-81 | 2,-477,-97,-453,-114 | 6,-113,-37,-97,-79")),
    "pocono": dict(pit="-520,-156 -459,-154 -404,-167 80,-363 120,-395 146,-424",
        stands="48,42,-402,-616,-138"),
}
for _k, _g in GROUNDS.items():
    _s = TRACKS[_k]["shape"]
    _s["pit"] = [[int(n) for n in p.split(",")] for p in _g["pit"].split()]
    _s["stands"] = [[int(n) for n in s.split(",")] for s in _g["stands"].split(" | ")]
    if "sf" in _g:
        _s["sf"] = _g["sf"]


def _r(date, name, key, et=None, **more):
    return dict(TRACKS[key], key=key, name=name, date=date, et=et, **more)


RACES = [
    _r("2027-02-13", "The Clash", "daytona", "20:00", exhibition=True),
    _r("2027-02-18", "Daytona 500 Duels", "daytona", "19:00", exhibition=True),
    _r("2027-02-21", "Daytona 500", "daytona", "14:30"),
    _r("2027-02-28", "Autotrader 400", "atlanta"),
    _r("2027-03-07", "DuraMAX Grand Prix", "cota"),
    _r("2027-03-14", "Straight Talk Wireless 500", "phoenix"),
    _r("2027-03-21", "Pennzoil 400", "vegas"),
    _r("2027-04-04", "Goodyear 400", "darlington"),
    _r("2027-04-11", "Food City 500", "bristol"),
    _r("2027-04-18", "Cook Out 400", "martinsville"),
    _r("2027-04-25", "Jack Link's 500", "talladega"),
    _r("2027-05-02", "Würth 400", "texas"),
    _r("2027-05-09", "AdventHealth 400", "kansas"),
    _r("2027-05-16", "ECOSAVE 400", "dover"),
    _r("2027-05-23", "All-Star Race", "wilkesboro", exhibition=True),
    _r("2027-05-30", "Coca-Cola 600", "charlotte"),
    _r("2027-06-06", "Cracker Barrel 400", "nashville"),
    _r("2027-06-13", "Great American Getaway 400", "pocono"),
    _r("2027-06-20", "FireKeepers Casino 400", "michigan"),
    _r("2027-06-27", "eero 400", "chicagoland"),
    _r("2027-07-04", "Iowa Corn 350", "iowa"),
    _r("2027-07-11", "Toyota / Save Mart 350", "sonoma"),
    _r("2027-07-18", "Quaker State 400", "atlanta"),
    _r("2027-07-25", "Brickyard 400", "indy"),
    _r("2027-08-01", "Anduril 250", "san-diego"),
    _r("2027-08-14", "Bass Pro Shops Night Race", "bristol"),
    _r("2027-08-22", "Enjoy Illinois 300", "gateway"),
    _r("2027-08-28", "Coke Zero Sugar 400", "daytona"),
    _r("2027-09-05", "Cook Out Southern 500", "darlington"),
    _r("2027-09-11", "Cook Out 400", "richmond", chase=True),
    _r("2027-09-19", "Busch Light at The Glen", "glen", chase=True),
    _r("2027-09-26", "Dollar Tree 301", "loudon", chase=True),
    _r("2027-10-03", "Hollywood Casino 400", "kansas", chase=True),
    _r("2027-10-10", "South Point 400", "vegas", chase=True),
    _r("2027-10-17", "Bank of America 400", "charlotte", chase=True),
    _r("2027-10-24", "Freeway Insurance 500", "phoenix", chase=True),
    _r("2027-10-31", "YellaWood 500", "talladega", chase=True),
    _r("2027-11-07", "Xfinity 500", "martinsville", chase=True),
    _r("2027-11-14", "NASCAR Cup Series Championship", "homestead", chase=True),
]

# Regulars of last season with no 2027 ride announced (jayski.com, Dec 22, 2026).
# Without an entry list the first boards of a season start from who raced at the
# end of the last one, so they are held back until they start a race.
NOT_BACK = {"Brad Keselowski", "John Hunter Nemechek"}
