#!/usr/bin/env python3
"""How likely is each golfer to finish in the top 20?

Until December 2026 the golf board ranked "course horses": the best average
finish at this event. Tested on every event since 2020, that rule found a top-20
finisher 35% of the time. Recent results against the whole field find one 49% of
the time, better in every single season, and course history adds almost nothing on
top. So the board now works like this:

  score    every finish becomes a score against its own field: a win in a full
           field is worth about +2.5, the middle 0, last about -2.5
  rating   the average of a player's scores this season and the two before (60
           at most), the newest counting most (the weight halves every 15
           starts), pulled toward average for a short record. Fewer than 8
           starts in that time: no rating. Older results add nothing, and they
           flatter players who have hardly teed it up here since.
  course   how his results at this course compare with that rating nudges it a
           little (12 starts' worth of doubt, so two good weeks move it slightly)
  chance   the rating against the field's average, and the size of the field,
           turned into a top-20 chance by a curve fitted on 2019-2026. Fitted on
           2019-2023 only and checked on 2024-2026 it held: players it gave
           10-20% finished there 15% of the time, those it gave 60-70% did 65%.

A golfer's record in wind is not used. Across 235 players the split between
windy and calm weeks was no bigger than chance and did not repeat from one half
of a career to the other; the calls made from it in 2026 went 0-10.

    python scripts/pga/rating.py      re-runs the season-by-season test and
                                      writes data/pga/rating_test.json
"""
import json, math, os, statistics, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
DEEP = os.path.join(ROOT, "data", "pga", "deep.json")
TEST = os.path.join(ROOT, "data", "pga", "rating_test.json")

HALF, WINDOW, SEASONS, PULL, MIN_STARTS, COURSE_PULL = 15, 60, 2, 4, 8, 12
CURVE = (0.0237, 2.7065, 1.062)       # constant, rating above the field, field size
TOP = 20
SKIP = {"zurich"}                      # two-man teams
_N = statistics.NormalDist()


def score(pos, n):
    q = 1 - (pos - .5) / n
    return _N.inv_cdf(min(max(q, .001), .999))


def rate(rows, year, here=()):
    """rows: [event key, season, place, field, ...] oldest first; year: the season
    of the event being rated; here: the rows at its course, however old. None for
    a player without enough recent starts."""
    rows = [r for r in rows if r[1] >= year - SEASONS]
    if len(rows) < MIN_STARTS:
        return None
    num = den = 0.0
    for i, r in enumerate(reversed(rows[-WINDOW:])):
        w = .5 ** (i / HALF)
        num += w * score(r[2], r[3])
        den += w
    base = num / (den + PULL)
    if here:
        base += sum(score(r[2], r[3]) - base for r in here) / (len(here) + COURSE_PULL)
    return base


def chance(rating, field_mean, n):
    """Top-20 chance, 0-1."""
    even = min(.95, TOP / max(n, 1))
    x = CURVE[0] + CURVE[1] * (rating - field_mean) + CURVE[2] * math.log(even / (1 - even))
    return 1 / (1 + math.exp(-x))


def field_board(players, names, n, year, here):
    """[(name, rating, chance)] best first, for the players we can rate.
    here(event key, year) -> was that edition played on this course?"""
    rated = []
    for p in names:
        rows = [r for r in players.get(p) or [] if r[0] not in SKIP]
        s = rate(rows, year, [r for r in rows if here(r[0], r[1])])
        if s is not None:
            rated.append((p, s))
    if not rated:
        return []
    mean = statistics.mean(s for _, s in rated)
    return sorted(((p, s, chance(s, mean, n)) for p, s in rated), key=lambda t: (-t[2], t[0]))


def test(deep, since=2020, picks=5):
    """Replay every event from that season on with only what was known before it."""
    from courses import home
    ev, players = deep["events"], deep["players"]
    when = {(k, int(y)): ed["d"] for k, e in ev.items() for y, ed in e["editions"].items()}
    rows = {p: sorted((when[(r[0], r[1])], r) for r in rs if (r[0], r[1]) in when) for p, rs in players.items()}
    field = {}
    for p, rs in rows.items():
        for d, r in rs:
            field.setdefault((d, r[0], r[1]), []).append((p, r[2], r[3]))
    new, old = dict(w=0, n=0), dict(w=0, n=0)
    even, years, oldy, bands = 0.0, {}, {}, {}
    for (d, k, y), f in sorted(field.items()):
        if y < since or k in SKIP or len(f) < 18:
            continue
        n = f[0][2]
        past = {p: [r for dd, r in rows[p] if dd < d] for p, _, _ in f}
        place = {p: pos for p, pos, _ in f}
        board = field_board(past, list(past), n, y, lambda kk, yy: kk == k and home(kk, yy))
        for i, (p, s, c) in enumerate(board):
            hit = place[p] <= TOP
            b = bands.setdefault(min(int(c * 10), 7), [0, 0.0, 0])
            b[0] += 1; b[1] += c; b[2] += hit
            if i < picks:
                new["n"] += 1; new["w"] += hit; even += min(1, TOP / n)
                yr = years.setdefault(y, [0, 0]); yr[0] += hit; yr[1] += 1
        # the rule it replaced: best average percentile at this event, two starts or more
        o = []
        for p, rs in past.items():
            here = [100 * r[2] / r[3] for r in rs if r[0] == k]
            if len(here) >= 2:
                s = (sum(here) + 200) / (len(here) + 4)
                if s <= 42:
                    o.append((s, p))
        for s, p in sorted(o)[:picks]:
            yr = oldy.setdefault(y, [0, 0]); yr[0] += place[p] <= TOP; yr[1] += 1
            old["n"] += 1; old["w"] += place[p] <= TOP
    return dict(years=f"{since}–{max(years)}", w=new["w"], n=new["n"], even=round(100 * even / new["n"], 1), old=old,
                byYear={str(y): v for y, v in sorted(years.items())},
                oldByYear={str(y): v for y, v in sorted(oldy.items())},
                bands=[dict(lo=10 * k, n=b[0], said=round(100 * b[1] / b[0], 1), hit=round(100 * b[2] / b[0], 1))
                       for k, b in sorted(bands.items())])


def summary():
    try:
        with open(TEST) as f:
            t = json.load(f)
        return {k: t[k] for k in ("years", "w", "n", "even", "old", "bands")}
    except Exception:
        return None


if __name__ == "__main__":
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    t = test(json.load(open(DEEP)))
    with open(TEST, "w") as f:
        json.dump(t, f, separators=(",", ":"), ensure_ascii=False)
    print(f"top five each event, {t['years']}: {t['w']}-{t['n'] - t['w']} ({100 * t['w'] / t['n']:.1f}%) · an even field {t['even']}% · "
          f"old rule {t['old']['w']}-{t['old']['n'] - t['old']['w']} ({100 * t['old']['w'] / t['old']['n']:.1f}%)")
    for y in t["byYear"]:
        a, b = t["byYear"][y], t["oldByYear"][y]
        print(f"  {y}: {100 * a[0] / a[1]:.0f}%  (old rule {100 * b[0] / b[1]:.0f}%)")
    for b in t["bands"]:
        print(f"  said {b['said']:5.1f}%  did {b['hit']:5.1f}%  n {b['n']}")
