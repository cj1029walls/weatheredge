#!/usr/bin/env python3
"""Our number for a passer, receiver or kicker in the weather he is about to get.

Until Dec 23, 2026 the NFL board called props from each player's own games in
wind or cold ("down 14% in wind over 5 games"). Replayed over 2018-2026, always
using only the games before the one being called, those splits said nothing
about the next game (correlation between -0.18 and +0.05 for passers, backs and
receivers). The weather itself did, for everybody: in 15+ mph wind passers
finished under their own recent median 62% of the time, against 48% on calm
days. Running backs did not move in wind or cold at all. So:

  our number = what his recent games say he does on a normal day
               x what this weather has done to every player at his position

  form      his last games, the latest counting most (half-life six games),
            pulled toward the position's average, set at the middle of the
            distribution -- where the books hang a line
  weather   wind (more above 12 mph), cold, rain and snow, fitted on every
            outdoor game since 2015 (scripts/effects.py defines the terms)

"python scripts/nfl/ourline.py" refits everything from nflverse's weekly player
stats and data/nfl/stadiums_history.json, replays past seasons, and writes
data/nfl/effects.json (whenever the NFL history is rebuilt). The builders only read it.

No third-party dependencies.
"""
import csv, gzip, io, json, os, statistics, sys, tempfile, urllib.request
from datetime import date

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, ".."))
sys.path.insert(0, HERE)
from effects import terms, ols                   # noqa: E402

ROOT = os.path.join(HERE, "..", "..")
HISTORY = os.path.join(ROOT, "data", "nfl", "stadiums_history.json")
OUT = os.path.join(ROOT, "data", "nfl", "effects.json")
STATS = ("https://github.com/nflverse/nflverse-data/releases/download/"
         "stats_player/stats_player_week_{y}.csv.gz")
GAMES = "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv"
FIRST = 2013                       # two seasons of form before the first weather game
HALF = 6
# kind -> positions, the stat, what counts as a game for him, the least form worth a number
KIND = {
    "pass": dict(pos=("QB",), stat="passing_yards", need=("attempts", 15), least=150),
    "rec": dict(pos=("WR", "TE"), stat="receiving_yards", need=("targets", 3), least=30),
    "kick": dict(pos=("K",), stat="kp", need=("tries", 1), least=4),
}


def num(r, k):
    try:
        return float(r.get(k) or 0)
    except (TypeError, ValueError):
        return 0.0


def fetch(url):
    """Bytes at url, kept for the rest of the run (the builders ask twice)."""
    path = os.path.join(os.environ.get("RUNNER_TEMP") or tempfile.gettempdir(),
                        "nfl_" + url.rsplit("/", 1)[1])
    if not os.path.exists(path):
        req = urllib.request.Request(url, headers={"User-Agent": "dfsradar-build/1.0"})
        with urllib.request.urlopen(req, timeout=180) as r:
            data = r.read()
        with open(path + ".part", "wb") as f:
            f.write(data)
        os.replace(path + ".part", path)
    with open(path, "rb") as f:
        return f.read()


def season_rows(y):
    f = io.TextIOWrapper(gzip.GzipFile(fileobj=io.BytesIO(fetch(STATS.format(y=y)))),
                         encoding="utf-8", errors="replace")
    out = []
    for r in csv.DictReader(f):
        if (r.get("position") or "").upper() not in ("QB", "WR", "TE", "K"):
            continue
        r["kp"] = 3 * num(r, "fg_made") + num(r, "pat_made")
        r["tries"] = num(r, "fg_att") + num(r, "pat_att")
        out.append(r)
    return out


def plays(r, kind):
    k = KIND[kind]
    return (r.get("position") or "").upper() in k["pos"] and num(r, k["need"][0]) >= k["need"][1]


def form(values):
    """Average of his games so far, each game back worth a little less."""
    w = [0.5 ** ((len(values) - 1 - i) / HALF) for i in range(len(values))]
    return sum(a * b for a, b in zip(values, w)) / sum(w)


# ------------------------------------------------------------------ the number
class Numbers:
    def __init__(self, path=OUT):
        with open(path) as f:
            self.d = json.load(f)

    def calm(self, kind, f):
        """The middle of his range on a normal day, from his form."""
        a, b, mid = self.d[kind]["form"]
        return mid * (a + b * f)

    def parts(self, kind, t, w, rain=0.0, snow=0.0):
        """What wind, the wind above 12 mph, cold, rain and snow each do to him, against
        a calm, mild, dry day. For a forecast, `w`, `rain` and `snow` are wx.expect's."""
        here, base = terms(t, max(w, 6), rain, snow), terms(60, 6)
        return [a * (x - y) for a, x, y in zip(self.d[kind]["wx"][1:], here, base)]

    def fx(self, *forecast):
        """All of it together, in percent."""
        return round(100 * sum(self.parts(*forecast)))

    def main(self, *forecast):
        """The part doing the most, in one word."""
        wind, more, cold, rain, snow = self.parts(*forecast)
        return min((wind + more, "Wind"), (cold, "Cold"), (rain, "Rain"), (snow, "Snow"))[1]

    def ours(self, kind, f, t, w, rain=0.0, snow=0.0):
        c = self.d[kind]["wx"]
        return self.calm(kind, f) * (1 + c[0] + sum(a * x for a, x in zip(c[1:], terms(t, w, rain, snow))))


def players(season, before_week, stats=season_rows):
    """{team: {"pass": [(name, form, games)], "rec": [...], "kick": [...]}} for the
    men with a real role in their team's latest game, best form first."""
    rows = []
    for y in (int(season) - 1, int(season)):
        try:
            rows += [r for r in stats(y) if y < int(season) or int(num(r, "week")) < int(before_week)]
        except Exception as e:
            print(f"player stats {y} unavailable ({type(e).__name__})")
    rows.sort(key=lambda r: (int(num(r, "season")), int(num(r, "week"))))
    last = {}
    for r in rows:
        if int(num(r, "season")) == int(season) or int(before_week) <= 1:
            last[r["team"]] = (int(num(r, "season")), int(num(r, "week")))
    out = {}
    for kind in KIND:
        hist, now = {}, {}
        for r in rows:
            if plays(r, kind):
                hist.setdefault(r["player_id"], []).append(num(r, KIND[kind]["stat"]))
            if (int(num(r, "season")), int(num(r, "week"))) == last.get(r["team"]) and plays(r, kind):
                now[r["player_id"]] = (r["team"], r.get("player_display_name") or r.get("player_name"), num(r, KIND[kind]["need"][0]))
        for pid, (team, name, use) in now.items():
            v = hist[pid]
            if len(v) >= 4 and form(v) >= KIND[kind]["least"]:
                out.setdefault(team, {}).setdefault(kind, []).append((name, form(v), len(v), use))
    for t in out.values():
        for kind, rs in t.items():
            rs.sort(key=(lambda x: -x[3]) if kind == "pass" else (lambda x: -x[1]))
            t[kind] = [x[:3] for x in rs[:1 if kind != "rec" else 3]]
    return out


# ------------------------------------------------------------------ fit and replay
def dataset():
    with open(HISTORY) as f:
        hist = json.load(f)
    wx = {(t, g["d"]): g for t, b in hist.items() if not t.startswith("_") for g in b["games"]}
    games = {r["game_id"]: r for r in csv.DictReader(io.StringIO(fetch(GAMES).decode("utf-8")))}
    data = {k: [] for k in KIND}
    past = {k: {} for k in KIND}
    for y in range(FIRST, date.today().year + 1):
        try:
            rows = season_rows(y)
        except Exception as e:
            print(f"  {y}: no player stats ({type(e).__name__})")
            continue
        rows.sort(key=lambda r: (games.get(r["game_id"]) or {}).get("gameday") or "")
        for r in rows:
            g = games.get(r["game_id"])
            if not g:
                continue
            w = wx.get((g["home_team"], g["gameday"].replace("-", "")))
            for kind, k in KIND.items():
                if not plays(r, kind):
                    continue
                h = past[kind].setdefault(r["player_id"], [])
                v = num(r, k["stat"])
                if len(h) >= 4 and w and y >= 2015:
                    f = form(h)
                    if f >= k["least"]:
                        data[kind].append(dict(y=y, f=f, v=v, med=statistics.median(h[-10:]), g=w))
                h.append(v)
    return hist, data


def wet(g):
    snow = 1.0 if (g.get("s") or 0) >= 0.5 else 0.0
    return (0.0 if snow else 1.0 if (g.get("p") or 0) >= 0.1 else 0.0), snow


def line_fit(xs, ys, doubt=None):
    """Least squares with an intercept."""
    return ols([[1.0] + list(x) for x in xs], ys, doubt)


def fit(rows):
    a, b = line_fit([[r["f"]] for r in rows], [r["v"] for r in rows])
    ratio = [r["v"] / (a + b * r["f"]) for r in rows]
    mid = statistics.median(ratio)
    cap = sorted(ratio)[int(len(ratio) * 0.995)]
    ratio = [min(x, cap) for x in ratio]
    avg = sum(ratio) / len(ratio)
    out = [(r, x / avg - 1) for r, x in zip(rows, ratio) if not r["g"]["dome"]]
    wx = line_fit([terms(r["g"]["t"], r["g"]["w"], *wet(r["g"])) for r, _ in out], [y for _, y in out],
                  {4: 0.1, 5: 0.1})                       # rain and snow: seen far less often than wind
    return dict(form=[round(a, 2), round(b, 3), round(mid, 3)], wx=[round(c, 4) for c in wx], n=len(out))


def share_under(rows, key):
    u, o = sum(1 for r in rows if r["v"] < r[key]), sum(1 for r in rows if r["v"] > r[key])
    return dict(n=u + o, w=u)


def replay(kind, rows):
    """Each season scored with a fit on the seasons before it."""
    weather, calm, close = [], [], []
    N = Numbers.__new__(Numbers)
    for y in range(2018, max(r["y"] for r in rows) + 1):
        N.d = {kind: fit([r for r in rows if r["y"] < y])}
        for r in (r for r in rows if r["y"] == y and not r["g"]["dome"]):
            g = r["g"]
            r["ours"] = N.ours(kind, r["f"], g["t"], g["w"], *wet(g))
            e = N.fx(kind, g["t"], g["w"], *wet(g))
            (weather if e <= -6 else calm if e >= -2 else close).append(r)
    return dict(weather=share_under(weather, "med"), calm=share_under(calm, "med"),
                ours=share_under(weather, "ours"))


def totals(hist):
    """Closing totals in wind, by the forecast's own source."""
    rows = [g for t, b in hist.items() if not t.startswith("_") for g in b["games"]
            if not g["dome"] and g.get("line") is not None and g["pts"] != g["line"] and g["w"] >= 12]
    year = lambda g: int(g["d"][:4]) - (int(g["d"][4:6]) < 3)      # noqa: E731
    last = max(year(g) for g in rows)
    rec = [g for g in rows if year(g) > last - 3]
    return dict(n=len(rows), w=sum(g["pts"] < g["line"] for g in rows), since=min(year(g) for g in rows),
                miss=round(sum(g["pts"] - g["line"] for g in rows) / len(rows), 1),
                recent=dict(n=len(rec), w=sum(g["pts"] < g["line"] for g in rec), since=last - 2))


def main():
    hist, data = dataset()
    out = dict(built=date.today().isoformat())
    for kind, rows in data.items():
        if len(rows) < 2000:
            raise SystemExit(f"SANITY FAIL: only {len(rows)} {kind} games — keeping the file on disk")
        out[kind] = fit(rows)
        out[kind]["test"] = replay(kind, rows)
        t = out[kind]["test"]
        print(f"{kind}: {out[kind]['n']} outdoor games · weather {out[kind]['wx']} · under his own median "
              f"{100 * t['weather']['w'] / t['weather']['n']:.0f}% of {t['weather']['n']} weather games, "
              f"{100 * t['calm']['w'] / t['calm']['n']:.0f}% of {t['calm']['n']} calm ones; "
              f"under our number {100 * t['ours']['w'] / t['ours']['n']:.0f}%")
    out["total"] = totals(hist)
    print("totals:", out["total"])
    with open(OUT, "w") as f:
        json.dump(out, f, separators=(",", ":"))
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
