#!/usr/bin/env python3
"""What weather does to a game: one tested number instead of a handful of old games.

Until Dec 23, 2026 the free radars quoted the average of the 10 to 20 most
similar games at that one ballpark or stadium. Replayed season by season, each
time using only earlier seasons, that number was mostly chance:

    MLB home runs   said +31%   happened  +8%      (613 games)
    NFL points      said +14%   happened  +1%      (81 games)
    college points  said +13%   happened  +1%      (178 games)

The same history fitted all at once holds up on the same test (MLB: said +11%,
happened +12%; said -19%, happened -20%). So that is what the site quotes now:

  football()  points and passing move with wind (twice as fast above 12 mph),
              cold, rain and snow -- the same everywhere. Differences between
              stadiums are chance (split-half r = 0.10), so there are none here.
  baseball()  home runs and runs move with heat -- the same everywhere -- and
              with wind blowing out, by an amount that really does differ from
              park to park (Wrigley most, several parks not at all). Each park's
              own slope is pulled toward the league's by how little it has shown.
              Strikeouts do not move with weather, so nothing is quoted.

No third-party dependencies.
"""
import math

CALM_WIND, MILD = 6, 60            # football's "calm, mild day": the zero of the scale


# ------------------------------------------------------------------ least squares
def solve(a, b):
    """Gaussian elimination with partial pivoting."""
    n = len(b)
    m = [list(row) + [b[i]] for i, row in enumerate(a)]
    for i in range(n):
        p = max(range(i, n), key=lambda r: abs(m[r][i]))
        m[i], m[p] = m[p], m[i]
        if abs(m[i][i]) < 1e-12:
            m[i][i] = 1e-12
        for r in range(n):
            if r != i:
                f = m[r][i] / m[i][i]
                if f:
                    m[r] = [x - f * y for x, y in zip(m[r], m[i])]
    return [m[i][n] / m[i][i] for i in range(n)]


def ols(xs, ys, doubt=None):
    """Coefficients of ys on the columns of xs (already centred: no intercept).
    doubt = {column: size}: pull that coefficient toward zero as if effects
    bigger than size were unusual -- for things we have seen only a few times
    (there are 18 real snow games on file)."""
    k = len(xs[0])
    a = [[sum(x[i] * x[j] for x in xs) for j in range(k)] for i in range(k)]
    b = [sum(x[i] * y for x, y in zip(xs, ys)) for i in range(k)]
    c = solve(a, b)
    if doubt:
        var = sum((y - sum(p * q for p, q in zip(c, x))) ** 2 for x, y in zip(xs, ys)) / max(1, len(xs) - k)
        for i, size in doubt.items():
            a[i][i] += var / size ** 2
        c = solve(a, b)
    return c


def centred(groups):
    """[(x vector, y)] per group -> xs, ys with each group's own mean removed and
    y as a share of the group's average (0.10 = ten percent above it)."""
    xs, ys = [], []
    for rows in groups:
        n = len(rows)
        if n < 8:
            continue
        my = sum(y for _, y in rows) / n
        if not my:
            continue
        mx = [sum(x[i] for x, _ in rows) / n for i in range(len(rows[0][0]))]
        xs += [[a - b for a, b in zip(x, mx)] for x, _ in rows]
        ys += [y / my - 1 for _, y in rows]
    return xs, ys


# ------------------------------------------------------------------ football
def terms(t, w, rain=0.0, snow=0.0):
    """Wind per 10 mph, the part of it above 12, cold per 10 degrees below 45,
    a real rain (1 = a tenth of an inch or more over the game), snow (1 = half an
    inch). For a game still to come, wind and the chance of each from wx.expect."""
    return [w / 10, max(w - 12, 0) / 10, max(45 - t, 0) / 10, rain, snow]


class Football:
    def __init__(self, hist, keys=("pts",), era=None):
        """hist: {venue: {"games": [{t, w, p, s, dome, <key>...}]}}."""
        self.coef, self.n = {}, {}
        wet = False
        for key in keys:
            groups = []
            for code, blob in hist.items():
                if code.startswith("_") or blob.get("dome"):
                    continue
                rows = []
                for g in blob["games"]:
                    v = g.get("epts") if key == "pts" and g.get("epts") is not None else g.get(key)
                    if g.get("dome") or v is None or g.get("t") is None or g.get("w") is None:
                        continue
                    if era and key in era:
                        v *= era[key].get(_season(g["d"]), 1.0)
                    wet = wet or "p" in g
                    rows.append((terms(g["t"], g["w"], *_wet(g)), v))
                groups.append(rows)
            xs, ys = centred(groups)
            if len(xs) < 800:
                continue
            use = 5 if wet else 3          # college history has no rain or snow on file
            self.coef[key] = ols([x[:use] for x in xs], ys, {3: 0.1, 4: 0.1} if wet else None) + [0.0] * (5 - use)
            self.n[key] = len(xs)

    def pct(self, key, t, w, rain=0.0, snow=0.0):
        """Percent change against a calm, mild, dry day. None if not measured."""
        c = self.coef.get(key)
        if c is None or t is None or w is None:
            return None
        here, base = terms(t, max(w, CALM_WIND), rain, snow), terms(MILD, CALM_WIND)
        return round(100 * sum(a * (x - y) for a, x, y in zip(c, here, base)))


def _season(d):
    return int(d[:4]) - (1 if int(d[4:6]) < 3 else 0)


def _wet(g):
    snow = 1.0 if (g.get("s") or 0) >= 0.5 else 0.0
    return (0.0 if snow else 1.0 if (g.get("p") or 0) >= 0.1 else 0.0), snow


# ------------------------------------------------------------------ baseball
PULL = dict(hr=65, r=50)           # how hard a park's own wind slope is pulled to the league's


class Baseball:
    """Heat and wind-out effects on home runs and runs, from data/parks_history.json."""

    def __init__(self, hist, stats=("hr", "r")):
        self.mean, self.fit = {}, {}
        parks = {c: [g for g in b["games"] if not g.get("rc") and g.get("t") is not None]
                 for c, b in hist.items() if not c.startswith("_")}
        parks = {c: rows for c, rows in parks.items() if len(rows) >= 100}
        for c, rows in parks.items():
            self.mean[c] = (sum(g["t"] for g in rows) / len(rows),
                            sum(self.out(g["w"], g["rel"]) for g in rows) / len(rows))
        for s in stats:
            data = {}
            for c, rows in parks.items():
                by = {}
                for g in rows:
                    by.setdefault(g["d"][:4], []).append(
                        ([g["t"] / 10, self.out(g["w"], g["rel"])], g[s]))
                data[c] = centred(by.values())
            xs = [x for d in data.values() for x in d[0]]
            ys = [y for d in data.values() for y in d[1]]
            if len(xs) < 2000:
                continue
            heat, wind = ols(xs, ys)
            slope = {}
            for c, (px, py) in data.items():
                sxx = sum(x[1] ** 2 for x in px)
                sxy = sum(x[1] * (y - heat * x[0]) for x, y in zip(px, py))
                slope[c] = (sxy + PULL[s] * wind) / (sxx + PULL[s])
            self.fit[s] = dict(heat=heat, wind=wind, park=slope, n=len(xs))

    @staticmethod
    def out(w, rel):
        """The part of the wind blowing out to centre, in tens of mph (minus = in)."""
        return w * math.cos(math.radians(rel)) / 10

    def pct(self, stat, park, t, w, rel):
        """Percent change against this park's own average weather. None if unknown."""
        f, m = self.fit.get(stat), self.mean.get(park)
        if not f or not m or t is None or w is None:
            return None
        e = f["heat"] * (t - m[0]) / 10 + f["park"][park] * (self.out(w, rel) - m[1])
        return round(100 * max(-0.6, min(0.75, e)))

    def park(self, code):
        """How much 10 mph straight out, and 10 degrees, are worth here (percent), and
        the usual temperature at first pitch."""
        f = self.fit.get("hr")
        if not f or code not in f["park"]:
            return None
        return dict(wind=round(100 * f["park"][code]), heat=round(100 * f["heat"]),
                    windLg=round(100 * f["wind"]), temp=round(self.mean[code][0]))
