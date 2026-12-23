#!/usr/bin/env python3
"""The home run and strikeout models behind the MLB desk.

What goes into a hitter's home run chance, and why nothing else does: every
piece below was kept because it improved the number on seasons it had not seen
(2020-2026, each scored with a fit on the seasons before it).

  the hitter    home runs per plate appearance, this season counting most and
                three before it for less; extra-base hits; how much he plays
  the pitcher   home runs allowed, balls hit in the air, strikeouts
  the matchup   which side he hits from against that arm
  the park      home runs there against the same club's road games, by side
  the weather   the free page's own number for tonight (scripts/effects.py):
                heat, and wind blowing out by what it is worth at that park
  his spot      how many times that lineup slot bats, home and away

Left out because they did not help: the plate umpire (home runs with him behind
the plate are chance: half of an umpire's games say nothing about the other
half), career numbers against tonight's starter, and similar-weather splits.

The strikeout projection adds up the nine hitters he faces: their strikeout
rates and his, the platoon, the umpire's zone (that one is real) and how deep he
usually goes. It is a projection, not a call: it is closer than our old one but
the books' line is still closer.

Coefficients, park factors, umpires and the test results are fitted once a year
by mlb_fit.py and stored in data/mlb/model.json. No third-party dependencies.
"""
import json, math, os, unicodedata

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
MODEL = os.path.join(ROOT, "data", "mlb", "model.json")

BAT_W = (1, 0.6, 0.4, 0.2)      # this season, last season, the two before
PIT_W = (1, 0.8, 0.6, 0.4)
K_W = (1, 0.6, 0.3)
LG_HR, LG_K = 0.031, 0.222      # per plate appearance: where thin samples are pulled
COLS = ("hr", "xb", "lpa", "L", "opp", "Lopp", "shr", "sao", "sso", "pf")


def lo(p):
    return math.log(p / (1 - p))


def ex(x):
    return 1 / (1 + math.exp(-x))


def fold(s):
    """Accent-insensitive name key ('Alfonso Marquez' == 'Alfonso Márquez')."""
    return "".join(c for c in unicodedata.normalize("NFD", s or "") if c.isalpha()).lower()


def _sum(seasons, w, key):
    return sum(a * ((s or {}).get(key) or 0) for a, s in zip(w, seasons))


# ------------------------------------------------------------------ what we know about a player
def bat(seasons):
    """[this season, last, two ago, three ago], each {pa, hr, xb}."""
    pa, hr, xb = (_sum(seasons, BAT_W, k) for k in ("pa", "hr", "xb"))
    return dict(hr=lo((hr + 150 * LG_HR) / (pa + 150)), xb=(xb + 7.5) / (pa + 150) - 0.05,
                lpa=math.log((pa + 100) / 900))


def pit(seasons):
    """The same for a pitcher: {pa, hr, ao (balls in the air for outs), so}."""
    pa, hr, ao, so = (_sum(seasons, PIT_W, k) for k in ("pa", "hr", "ao", "so"))
    return dict(shr=lo((hr + 500 * LG_HR) / (pa + 500)) - lo(LG_HR),
                sao=(ao + 40.5) / (pa + 150) - 0.27, sso=(so + 33) / (pa + 150) - 0.22)


def krate(seasons, k):
    """Strikeouts per plate appearance, as log-odds against the league."""
    pa, so = _sum(seasons, K_W, "pa"), _sum(seasons, K_W, "so")
    return lo((so + k * LG_K) / (pa + k)) - lo(LG_K)


def side(bats, throws):
    """The side he hits from against this arm: a switch hitter takes the other one."""
    return ("R" if throws == "L" else "L") if bats == "S" else ("L" if bats == "L" else "R")


def weather(pct):
    """The free page's percent change in home runs, as the model takes it."""
    return math.log(1 + max(-60, min(75, pct or 0)) / 100)


# ------------------------------------------------------------------ the numbers
class Model:
    def __init__(self, path=MODEL):
        with open(path) as f:
            self.d = json.load(f)
        self.h, self.k, self.umps = self.d["hr"], self.d["k"], self.d["umps"]
        self.byump = {fold(n): n for n in self.umps}

    def drift(self, hr, pa, md):
        """This season's home run level so far against the same date last season,
        given league totals to date. Pulled toward no change while it is early."""
        by = self.h["season"]["byDate"]
        at = max((k for k in by if k <= md), default=None)
        h0, p0 = by[at] if at and by[at][1] >= 8000 else self.h["season"]["all"]
        r = h0 / p0
        return lo((hr + 20000 * r) / (pa + 20000)) - lo(r)

    # ---- one hitter
    def rate(self, b, p, hits, throws, park, wx=0.0, drift=0.0):
        """Home run chance in one plate appearance. b, p from bat() and pit()."""
        c, L = self.h["coef"], float(hits == "L")
        opp = float(hits != throws)
        x = dict(b, L=L, opp=opp, Lopp=L * opp, pf=self.h["park"].get(park, [0, 0])[int(L)], **p)
        return ex(self.h["b0"] + drift + wx + sum(c[k] * v for k, v in x.items()))

    def night(self, rate, slot, home):
        """(chance of a home run, of two or more, home runs expected) for a lineup spot."""
        one = two = n = 0.0
        for j, w in enumerate(self.h["pa"][("h" if home else "a") + str(slot)]):
            q = (1 - rate) ** j
            one += w * (1 - q)
            two += w * (1 - q - (j * rate * (1 - rate) ** (j - 1) if j else 0))
            n += w * j
        return one, two, n * rate

    # ---- strikeouts
    def ump(self, name):
        """{n, k, bb}: games on file, and strikeouts and walks against the average
        umpire (percent, thin samples pulled in). None if we have not seen him."""
        n = self.byump.get(fold(name))
        return dict(self.umps[n], name=n) if n else None

    def strikeouts(self, nine, p, throws, bf, ump=None):
        """nine: [(krate, side)] for the lineup he faces; p: his own krate; bf: how
        many hitters he usually faces."""
        k = self.k
        u = self.ump(ump) if ump else None
        o = sum(x for x, _ in nine) / len(nine)
        opp = sum(s != throws for _, s in nine) / len(nine)
        e = k["b0"] + k["bat"] * o + k["pit"] * p + k["opp"] * opp + k["ump"] * (u["u"] if u else 0)
        return min(bf, 9) * ex(e) + max(0, min(bf - 9, 9)) * ex(e + k["t2"]) + max(0, bf - 18) * ex(e + k["t3"])


def usual_bf(lines):
    """Hitters faced a start, from [(starts, faced in them)] for this season and last."""
    g = b = 0.0
    for (s, f), w in zip(lines, (1, 0.35)):
        g, b = g + w * s, b + w * f
    return max(12.0, min(27.0, (b + 3 * 21) / (g + 3)))
