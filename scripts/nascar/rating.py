#!/usr/bin/env python3
"""How likely is each driver to finish in the top 10, and the top 5?

Until December 2026 the race board ranked drivers by their average finish at the
track in the current car, whatever they had done since. Replayed over 2023-2026
that found a top-10 finisher 48% of the time. A rating that starts from recent
results everywhere, then moves for the kind of track and for the track itself,
finds one 55% of the time and was better in every season.

  score    every finish becomes a score against its own field: a win is worth
           about +2.2, mid-pack 0, last about -2.2
  rating   the average of a driver's scores since 2021, newest counting most
           (the weight halves every 25 races)
  type     how he does on this KIND of track (superspeedway, intermediate, short,
           flat, road) compared with that average, with 10 races' worth of doubt
  track    the same for this track, with 8 races' worth
  chance   turned into top-10 and top-5 chances by a curve fitted on 2022-2026
           (fitted on 2022-2024 alone and checked on 2025-2026, it held)

Superspeedways are the exception and the curve knows it: at Daytona, Talladega
and Atlanta the rating finds a top-10 finisher only 37% of the time, because one
crash takes out whoever happens to be in it.

Heat is not used. Across 61 drivers the split between hot and cool races was no
bigger than chance and did not repeat; the 2026 heat targets went 2-4.

    python scripts/nascar/rating.py   re-runs the race-by-race test and writes
                                      data/nascar/rating_test.json
"""
import collections, json, math, os, statistics

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
DEEP = os.path.join(ROOT, "data", "nascar", "deep.json")
TEST = os.path.join(ROOT, "data", "nascar", "rating_test.json")

SINCE, HALF, PULL, MIN_RACES, TYPE_PULL, TRACK_PULL = 2021, 25, 3, 10, 10, 8
# constant, rating, rating squared (the best cars wreck too: the chance levels off),
# superspeedway, rating at a superspeedway
CURVE10 = (-1.1743, 2.6533, -1.0305, 0.2361, -1.5384)
CURVE5 = (-2.3305, 2.2341, 0.0, 0.4295, -1.288)
TOP_S = 1.28          # where CURVE10 peaks
_N = statistics.NormalDist()


def score(pos, n):
    q = 1 - (pos - .5) / n
    return _N.inv_cdf(min(max(q, .001), .999))


def rate(rows, ttype, track, type_of):
    """rows: [track, season, place, field, hot, race] oldest first."""
    rows = [r for r in rows if r[1] >= SINCE]
    if len(rows) < MIN_RACES:
        return None
    num = den = 0.0
    for i, r in enumerate(reversed(rows)):
        w = .5 ** (i / HALF)
        num += w * score(r[2], r[3])
        den += w
    base = num / (den + PULL)
    s = base
    kind = [score(r[2], r[3]) - base for r in rows if type_of(r[0]) == ttype]
    here = [score(r[2], r[3]) - base for r in rows if r[0] == track]
    return s + sum(kind) / (len(kind) + TYPE_PULL) + sum(here) / (len(here) + TRACK_PULL)


def chance(s, superspeedway, curve=CURVE10):
    ss, s = (1 if superspeedway else 0), min(s, TOP_S)
    x = curve[0] + curve[1] * s + curve[2] * s * s + curve[3] * ss + curve[4] * s * ss
    return 1 / (1 + math.exp(-x))


def field_board(drivers, names, ttype, track, type_of):
    """[(name, rating, top-10 chance, top-5 chance)] best first."""
    out = []
    for d in names:
        s = rate(drivers.get(d) or [], ttype, track, type_of)
        if s is not None:
            out.append((d, s, chance(s, ttype == "SS"), chance(s, ttype == "SS", CURVE5)))
    return sorted(out, key=lambda t: (-t[1], t[0]))


def _runs(deep):
    """Every driver's rows with the race each belongs to, and each race's field."""
    runs, field = {}, collections.defaultdict(list)
    for d, rows in deep["drivers"].items():
        for r in rows:
            runs.setdefault(d, []).append((r[5], r))
            field[r[5]].append((d, r[2]))
    return deep["races"], runs, field


def test(deep, since=2023, picks=5):
    races, runs, field = _runs(deep)
    type_of = lambda k: (deep["tracks"].get(k) or {}).get("type")
    new, old, ss, t5 = [0, 0], [0, 0], [0, 0], [0, 0]
    even, years, oldy, bands = 0.0, {}, {}, {}
    for i, race in enumerate(races):
        if race["y"] < since:
            continue
        past = {d: [r for j, r in runs[d] if j < i] for d, _ in field[i]}
        place = dict(field[i])
        board = field_board(past, list(past), race["type"], race["track"], type_of)
        for j, (d, s, c10, c5) in enumerate(board):
            hit = place[d] <= 10
            b = bands.setdefault(min(int(c10 * 10), 7), [0, 0.0, 0])
            b[0] += 1; b[1] += c10; b[2] += hit
            if j < picks:
                new[0] += hit; new[1] += 1; even += 10 / race["n"]
                y = years.setdefault(race["y"], [0, 0]); y[0] += hit; y[1] += 1
                if race["type"] == "SS":
                    ss[0] += hit; ss[1] += 1
        t5[0] += place[board[0][0]] <= 5; t5[1] += 1
        o = []                         # the rule it replaced
        for d, rs in past.items():
            here = [r for r in rs if r[0] == race["track"]]
            if len(here) < 2 or sum(1 for r in rs if r[1] >= 2022) < 10:
                continue
            ng = [r[2] for r in here if r[1] >= 2022] or [r[2] for r in here]
            if sum(ng) / len(ng) <= 12:
                o.append((sum(ng) / len(ng), d))
        for s, d in sorted(o)[:picks]:
            y = oldy.setdefault(race["y"], [0, 0])
            old[0] += place[d] <= 10; old[1] += 1; y[0] += place[d] <= 10; y[1] += 1
    return dict(years=f"{since}–{max(years)}", w=new[0], n=new[1], even=round(100 * even / new[1], 1),
                old=dict(w=old[0], n=old[1]), ss=dict(w=ss[0], n=ss[1]), top5=dict(w=t5[0], n=t5[1]),
                byYear={str(y): v for y, v in sorted(years.items())},
                oldByYear={str(y): v for y, v in sorted(oldy.items())},
                bands=[dict(lo=10 * k, n=b[0], said=round(100 * b[1] / b[0], 1), hit=round(100 * b[2] / b[0], 1))
                       for k, b in sorted(bands.items())])


def summary():
    try:
        with open(TEST) as f:
            t = json.load(f)
        return {k: t[k] for k in ("years", "w", "n", "even", "old", "ss", "top5", "bands")}
    except Exception:
        return None


if __name__ == "__main__":
    t = test(json.load(open(DEEP)))
    with open(TEST, "w") as f:
        json.dump(t, f, separators=(",", ":"), ensure_ascii=False)
    pc = lambda r: f"{r['w']}-{r['n'] - r['w']} ({100 * r['w'] / r['n']:.1f}%)"
    print(f"top five each race, {t['years']}: {pc(t)} · an even field {t['even']}% · old rule {pc(t['old'])}")
    print(f"superspeedways {pc(t['ss'])} · the top driver's top-5 call {pc(t['top5'])}")
    for y in t["byYear"]:
        a, b = t["byYear"][y], t["oldByYear"][y]
        print(f"  {y}: {100 * a[0] / a[1]:.0f}%  (old rule {100 * b[0] / b[1]:.0f}%)")
    for b in t["bands"]:
        print(f"  said {b['said']:5.1f}%  did {b['hit']:5.1f}%  n {b['n']}")
