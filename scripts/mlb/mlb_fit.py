#!/usr/bin/env python3
"""Fit the home run and strikeout models, and test them -> data/mlb/model.json

Reads every plate appearance of the last ten seasons from Retrosheet's event
files (the Chadwick Bureau mirror on GitHub) and the park weather already in
data/parks_history.json. Runs once a year, after "Build history dataset" has
picked up the new season, and takes about ten minutes. The features live in
mlb_model.py, so the nightly build and this fit cannot drift apart.

The test is the part that matters: each season from 2020 is scored with a fit on
the seasons before it, using only what was known that morning. Its results are
stored with the model and shown on the MLB desk.

Needs numpy; the nightly builders do not.

  python scripts/mlb/mlb_fit.py [folder to keep the event files in]
"""
import concurrent.futures, csv, functools, json, math, os, re, sys, tempfile, urllib.request
from datetime import date
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..")]
import effects                                            # noqa: E402
import mlb_model as M                                     # noqa: E402
from parks import PARKS, RETRO_TO_CODE                    # noqa: E402

print = functools.partial(print, flush=True)
ROOT = os.path.join(HERE, "..", "..")
HISTORY = os.path.join(ROOT, "data", "parks_history.json")
MIRROR = "https://raw.githubusercontent.com/chadwickbureau/retrosheet/master/"
TEST_FROM, BACK = 2020, 7                                  # first test season; seasons a fit looks back
PARK_YEARS, PARK_PULL = 5, 9000
NOT_PA = re.compile(r"^(NP|SB|CS|PO|WP|PB|BK|DI|OA|FLE)")
AIR = re.compile(r"/([GFLP])[0-9DSMX]*")
BUNT = re.compile(r"/(?:BP|BG|BL)")


# ------------------------------------------------------------------ event files
def get(url, path):
    if os.path.exists(path) and os.path.getsize(path) > 200:
        return True
    for i in range(4):
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                data = r.read()
            with open(path + ".part", "wb") as f:
                f.write(data)
            os.replace(path + ".part", path)
            return True
        except Exception as e:
            err = e
    print(f"  {url.rsplit('/', 1)[1]}: {err}")
    return False


def download(year, folder):
    """[event file paths] for a season, or [] if it is not published yet."""
    d = os.path.join(folder, str(year))
    os.makedirs(d, exist_ok=True)
    base, team = f"{MIRROR}seasons/{year}/", os.path.join(d, f"TEAM{year}")
    if not get(base + f"TEAM{year}", team):
        return []
    clubs = [ln.split(",")[:2] for ln in open(team) if ln[:3] not in ("ALS", "NLS")]
    want = [f"{year}{c}.EV{lg}" for c, lg in clubs] + [f"{c}{year}.ROS" for c, _ in clubs]
    with concurrent.futures.ThreadPoolExecutor(8) as ex:
        ok = list(ex.map(lambda n: get(base + n, os.path.join(d, n)), want))
    if not all(ok):
        return []
    return [os.path.join(d, n) for n in want if ".EV" in n]


def hands(files):
    out = {}
    for f in sorted({os.path.dirname(x) for x in files}):
        for n in os.listdir(f):
            if n.endswith(".ROS"):
                for ln in open(os.path.join(f, n), encoding="latin-1"):
                    p = ln.strip().split(",")
                    if len(p) >= 5:
                        out[p[0]] = (p[3], p[4])
    return out


def outcome(ev):
    """'hr', 'k', 'bb', 'xb' (double or triple), 'other', or None if not a plate appearance."""
    e = ev.split(".")[0]
    if NOT_PA.match(e):
        return None
    if e.startswith("HP") or e.startswith("IW") or (e[0] == "I"):
        return "other"
    return {"H": "hr", "W": "bb", "K": "k", "D": "xb", "T": "xb"}.get(e[0], "other")


def air_out(ev, kind):
    """A ball hit in the air for an out: a fly, a liner or a pop-up, not a bunt."""
    e = ev.split(".")[0]
    if kind != "other" or e[0] in "SCI" or e.startswith("HP") or BUNT.search(e):
        return False
    m = AIR.search(e)
    return bool(m and m.group(1) != "G")


def games(files, hand):
    """Every game: dict(id, date, n, home, away, site, ump, pas=[(batter, pitcher, side, throws, kind, air, half, slot, starter)])."""
    for f in files:
        g = None
        for ln in open(f, encoding="latin-1"):
            t = ln.rstrip("\n").split(",")
            k = t[0]
            if k == "id":
                if g:
                    yield g
                g = dict(id=t[1], info={}, pas=[])
                cur, first, slot, bh, ph = [None, None], [None, None], {}, {}, {}
            elif k == "info" and len(t) > 2:
                g["info"][t[1]] = t[2]
            elif k in ("start", "sub"):
                tm, order, pos = int(t[3]), int(t[4]), int(t[5])
                if pos == 1:
                    cur[tm] = t[1]
                    if k == "start":
                        first[tm] = t[1]
                if k == "start" and order > 0:
                    slot[(tm, t[1])] = order
            elif k == "badj":
                bh[t[1]] = t[2]
            elif k == "padj":
                ph[t[1]] = t[2]
            elif k == "play":
                kind = outcome(t[6])
                if kind is None:
                    continue
                half, b = int(t[2]), t[3]
                p = cur[1 - half]
                throws = ph.get(p) or hand.get(p, ("R", "R"))[1]
                hits = bh.pop(b, None) or M.side(hand.get(b, ("R", "R"))[0].replace("B", "S"), throws)
                g["pas"].append((b, p, hits, throws, kind, air_out(t[6], kind), half, slot.get((half, b), 0), p == first[1 - half]))
        if g:
            yield g


# ------------------------------------------------------------------ one pass in date order
def build(files, hand):
    """Rows of what was known the morning of each game, and what happened."""
    tot = dict(b={}, p={})                 # player -> {season: dict(pa, hr, xb, ao, so)}
    rows, starts, pk, umps, park, road, day_lg = [], [], [], {}, {}, {}, {}
    allg = sorted(games(files, hand), key=lambda g: (g["info"].get("date", ""), g["id"]))
    print(f"{len(allg)} games")
    buf, today = [], None

    def seasons(kind, who, y, n):
        s = tot[kind].get(who) or {}
        return [s.get(y - i) for i in range(n)]

    def flush():
        for kind, who, y, add in buf:
            t = tot[kind].setdefault(who, {}).setdefault(y, dict(pa=0, hr=0, xb=0, ao=0, so=0))
            for k, v in add.items():
                t[k] += v
        buf.clear()

    faced = {}                             # pitcher -> [(season, hitters faced)] as a starter
    for g in allg:
        i = g["info"]
        d = i.get("date", "").replace("/", "")
        if d != today:
            flush()
            today = d
        y, home, away, site = int(d[:4]), i.get("hometeam"), i.get("visteam"), i.get("site")
        code, lines, sp = RETRO_TO_CODE.get(home), {}, {}
        for b, p, hits, throws, kind, air, half, slot, starter in g["pas"]:
            hr = kind == "hr"
            for key, box in (((y, site, home, hits), park), ((y, away, hits), road)):
                c = box.setdefault(key, [0, 0])
                c[0] += 1
                c[1] += hr
            c = day_lg.setdefault(y, {}).setdefault(d[4:], [0, 0])
            c[0] += hr
            c[1] += 1
            u = umps.setdefault(i.get("umphome"), {}).setdefault(y, [0, 0, 0, set()])
            u[0] += 1
            u[1] += kind == "k"
            u[2] += kind == "bb"
            u[3].add(g["id"])
            buf.append(("b", b, y, dict(pa=1, hr=hr, xb=kind == "xb", so=kind == "k")))
            buf.append(("p", p, y, dict(pa=1, hr=hr, ao=air, so=kind == "k")))
            if starter and half not in sp:
                sp[half] = (p, throws)
            if slot:
                ln = lines.setdefault((half, b), [0, 0, slot])
                ln[0] += 1
                ln[1] += hr
        for (half, b), (n, hr, slot) in lines.items():
            if half not in sp:
                continue
            p, throws = sp[half]
            hits = M.side(hand.get(b, ("R", "R"))[0].replace("B", "S"), throws)
            f = dict(M.bat(seasons("b", b, y, 4)), **M.pit(seasons("p", p, y, 4)))
            rows.append((y, int(d), i.get("number", "0"), code or "", site, half, slot, n, hr, hits == "L", hits != throws,
                         f["hr"], f["xb"], f["lpa"], f["shr"], f["sao"], f["sso"]))
        # strikeouts: the starter against the nine hitters he faces
        for half, (p, throws) in sp.items():
            mine = [x for x in g["pas"] if x[6] == half and x[8]]
            nine, kp = {}, M.krate(seasons("p", p, y, 3), 100)
            for b, _, hits, th, *_ in mine:
                nine.setdefault(b, (M.krate(seasons("b", b, y, 3), 60), hits))
            order = list(nine.values())[:9]
            past = faced.get(p, [])
            bf = usual(past, y)
            starts.append((y, int(d), len(mine), sum(x[4] == "k" for x in mine), kp, bf, i.get("umphome"), order, throws))
            for j, (b, _, hits, th, kind, *_) in enumerate(mine):
                pk.append((y, kind == "k", nine[b][0], kp, hits != th, i.get("umphome"), 9 <= j < 18, j >= 18))
            faced.setdefault(p, []).append((y, len(mine)))
    flush()
    return rows, starts, pk, umps, park, road, day_lg


def usual(past, y):
    """Hitters faced a start from this season's and last season's starts, as the nightly build sees them."""
    lines = [[n for s, n in past if s == y - k] for k in (0, 1)]
    return M.usual_bf([(len(x), sum(x)) for x in lines])


# ------------------------------------------------------------------ parks and weather
def park_factor(y, park, road):
    """{(site, side): log factor}: home runs there against the same club's road games."""
    seen, out = {}, {}
    for (yy, site, home, side), (pa, hr) in park.items():
        if y - PARK_YEARS <= yy < y:
            s = seen.setdefault((site, side), [0, 0.0, 0])
            r = road.get((yy, home, side))
            s[0] += hr
            if r and r[0] > 500:
                s[1] += pa * r[1] / r[0]
                s[2] += pa
    for k, (hr, e, pa) in seen.items():
        if pa >= 800:
            out[k] = math.log((hr + PARK_PULL * M.LG_HR) / (e + PARK_PULL * M.LG_HR))
    return out


class Weather:
    """The free page's weather number for past games, fitted only on earlier seasons."""
    def __init__(self):
        self.hist, self.by = json.load(open(HISTORY)), {}
        for c, blob in self.hist.items():
            if c.startswith("_"):
                continue
            for g in blob["games"]:
                shut = PARKS[c]["roof"] == "dome" or g.get("rc") == 1 or g.get("t") is None
                self.by.setdefault((c, int(g["d"])), []).append(None if shut else g)

    def game(self, park, d, num):
        """(on file, the game's weather or None if the roof was shut)"""
        gs = self.by.get((park, d))
        return (False, None) if not gs else (True, gs[min({"1": 0, "2": 1}.get(num, 0), len(gs) - 1)])

    def before(self, y):
        return effects.Baseball({c: (b if c.startswith("_") else dict(games=[g for g in b["games"] if int(g["d"][:4]) < y]))
                                 for c, b in self.hist.items() if c.startswith("_") or PARKS[c]["roof"] != "dome"}, ("hr",))


# ------------------------------------------------------------------ fitting
def logistic(X, k, n, given=0.0):
    """Log-odds of k in n on the columns of X, on top of what is given."""
    X = np.column_stack([np.ones(len(X)), X])
    b = np.zeros(X.shape[1])
    b[0] = M.lo(k.sum() / n.sum())
    for _ in range(30):
        p = 1 / (1 + np.exp(-(X @ b + given)))
        w = n * p * (1 - p)
        step = np.linalg.solve((X * w[:, None]).T @ X + 1e-7 * np.eye(len(b)), X.T @ (k - n * p))
        b += step
        if np.abs(step).max() < 1e-8:
            break
    return b


class Table:
    """The hitter-game rows as columns."""
    def __init__(self, rows, park, road):
        c = list(zip(*rows))
        self.y, self.d = np.array(c[0]), np.array(c[1])
        self.code, self.half, self.slot = np.array(c[3]), np.array(c[5]), np.array(c[6])
        self.n, self.k = np.array(c[7], float), np.array(c[8], float)
        L, opp = np.array(c[9], float), np.array(c[10], float)
        pf = {y: park_factor(y, park, road) for y in sorted(set(c[0]))}
        F = dict(L=L, opp=opp, Lopp=L * opp, pf=np.array([pf[y].get((s, "L" if l else "R"), 0.0) for y, s, l in zip(c[0], c[4], c[9])]))
        for j, name in enumerate(("hr", "xb", "lpa", "shr", "sao", "sso")):
            F[name] = np.array(c[11 + j], float)
        self.W = Weather()
        self.at = [(code, d, num) for code, d, num in zip(c[3], c[1], c[2])]
        self.has = np.array([self.W.game(*x)[0] for x in self.at])
        self.X = np.column_stack([F[c_] for c_ in M.COLS])
        self.any = (self.k > 0).astype(float)

    def weather(self, y):
        """The weather term for every row, from what was known before season y."""
        B, seen = self.W.before(y), {}
        for x in set(self.at):
            g = self.W.game(*x)[1]
            seen[x] = M.weather(B.pct("hr", x[0], g["t"], g["w"], g["rel"])) if g else 0.0
        return np.array([seen[x] for x in self.at])

    def fit(self, y):
        """Model for season y from the seasons before it."""
        tr = (self.y < y) & (self.y >= max(int(self.y.min()) + 3, y - BACK))
        yrs = sorted(set(self.y[tr]))
        dummies = np.column_stack([(self.y[tr] == v).astype(float) for v in yrs[1:]])
        self.wx, j = self.weather(y), len(yrs) - 1
        b = logistic(np.column_stack([dummies, self.X[tr]]), self.k[tr], self.n[tr], self.wx[tr])
        pa = {}
        for h, tag in ((0, "a"), (1, "h")):
            for s in range(1, 10):
                w = tr & (self.half == h) & (self.slot == s)
                c = np.bincount(np.clip(self.n[w].astype(int), 0, 8), minlength=9) / w.sum()
                pa[tag + str(s)] = [round(float(v), 4) for v in c]
        return dict(b0=float(b[0] + b[j]), coef=dict(zip(M.COLS, map(float, b[1 + j:]))), pa=pa)

    def predict(self, fit, m, drift):
        """Chance of a home run for the rows in m (straight after their fit)."""
        eta = fit["b0"] + drift[m] + self.wx[m] + self.X[m] @ np.array([fit["coef"][c] for c in M.COLS])
        q, out = 1 - 1 / (1 + np.exp(-eta)), np.zeros(m.sum())
        for tag, c in fit["pa"].items():
            w = (self.half[m] == (tag[0] == "h")) & (self.slot[m] == int(tag[1]))
            out[w] = sum(v * (1 - q[w] ** j) for j, v in enumerate(c))
        return out


def drifts(day_lg):
    """{(season, mmdd): shift} — this season's level so far against last season's on the same date."""
    cum, out = {}, {}
    for y, days in day_lg.items():
        h = p = 0
        for md in sorted(days):
            cum.setdefault(y, {})[md] = (h, p)          # before that day's games
            h, p = h + days[md][0], p + days[md][1]
        cum[y]["all"] = (h, p)
    for y in cum:
        py = y - 1 if y != 2021 else 2019
        if py not in cum:
            continue
        for md, (h, p) in cum[y].items():
            at = max((k for k in cum[py] if k != "all" and k <= md), default=None) if md != "all" else None
            h0, p0 = cum[py][at] if at and cum[py][at][1] >= 8000 else cum[py]["all"]
            r = h0 / p0
            out[(y, md)] = M.lo((h + 20000 * r) / (p + 20000)) - M.lo(r)
    return out, cum


def top(d, p, a, n):
    """Hit rate of the n best chances each night, and what we said."""
    o = np.lexsort((-p, d))
    d, p, a = d[o], p[o], a[o]
    first = np.r_[True, d[1:] != d[:-1]]
    rank = np.arange(len(d)) - np.maximum.accumulate(np.where(first, np.arange(len(d)), 0))
    m = rank < n
    return dict(n=int(m.sum()), w=int(a[m].sum()), said=round(100 * float(p[m].mean()), 1))


def test_hr(T, day_lg):
    dr, _ = drifts(day_lg)
    shift = np.array([dr.get((y, f"{d % 10000:04d}"), 0.0) for y, d in zip(T.y.tolist(), T.d.tolist())])
    P, last = np.full(len(T.y), np.nan), int(T.y.max())
    for y in range(TEST_FROM, last + 1):
        m = T.y == y
        P[m] = T.predict(T.fit(y), m, shift)
    m = np.isfinite(P) & T.has
    p, a, d = P[m], T.any[m], T.d[m]
    bins = []
    for lo, hi in ((0, .06), (.06, .1), (.1, .14), (.14, .18), (.18, .22), (.22, .26), (.26, 1)):
        w = (p >= lo) & (p < hi)
        bins.append(dict(lo=round(100 * lo), n=int(w.sum()), said=round(100 * float(p[w].mean()), 1), hit=round(100 * float(a[w].mean()), 1)))
    out = dict(since=TEST_FROM, through=last, n=int(m.sum()), top1=top(d, p, a, 1), top10=top(d, p, a, 10), top20=top(d, p, a, 20), bins=bins,
               logloss=round(float(-(a * np.log(p) + (1 - a) * np.log(1 - p)).mean()), 5))
    return out, P


# ------------------------------------------------------------------ umpires and strikeouts
def zone(umps, y, back=6):
    """{umpire id: (games, strikeout log-odds, strikeouts %, walks %)} against the
    average umpire over the seasons before y, thin samples pulled in."""
    s = {}
    for u, by in umps.items():
        r = [v for yy, v in by.items() if y - back <= yy < y]
        if u and r:
            s[u] = [sum(v[i] for v in r) for i in range(3)] + [sum(len(v[3]) for v in r)]
    n = sum(v[0] for v in s.values())
    k0, w0 = (sum(v[i] for v in s.values()) / n for i in (1, 2))
    out = {}
    for u, (pa, k, w, g) in s.items():
        kr, wr = (k + 4000 * k0) / (pa + 4000), (w + 2500 * w0) / (pa + 2500)
        out[u] = (g, M.lo(kr) - M.lo(k0), 100 * (kr / k0 - 1), 100 * (wr / w0 - 1))
    return out


K_COLS = ("bat", "pit", "opp", "ump", "t2", "t3")


def fit_k(pk, umps, y):
    z = {yy: zone(umps, yy) for yy in range(y - 4, y)}
    r = [x for x in pk if y - 4 <= x[0] < y]
    X = np.array([(x[2], x[3], x[4], z[x[0]].get(x[5], (0, 0.0))[1], x[6], x[7]) for x in r], float)
    b = logistic(X, np.array([x[1] for x in r], float), np.ones(len(r)))
    return dict(b0=float(b[0]), **dict(zip(K_COLS, map(float, b[1:]))))


def test_k(starts, pk, umps, last):
    err, n = 0.0, 0
    model = M.Model.__new__(M.Model)
    for y in range(TEST_FROM, last + 1):
        z = zone(umps, y)
        model.k, model.umps, model.byump = fit_k(pk, umps, y), {u: dict(u=v[1]) for u, v in z.items()}, {M.fold(u): u for u in z}
        for yy, _, _, k, kp, bf, ump, nine, throws in starts:
            if yy == y and len(nine) == 9:
                err, n = err + abs(model.strikeouts(nine, kp, throws, bf, ump) - k), n + 1
    return dict(n=n, miss=round(err / n, 2), since=TEST_FROM, through=last)


def ump_names(folder):
    """{Retrosheet id: the name he goes by}."""
    path = os.path.join(folder, "biofile.csv")
    if not get(MIRROR + "reference/biofile.csv", path):
        return {}
    return {r[0]: f"{r[3] or r[2]} {r[1]}" for r in csv.reader(open(path, encoding="utf-8", errors="replace")) if len(r) > 14 and r[14]}


def rounded(x, n=5):
    if isinstance(x, dict):
        return {k: rounded(v, n) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [rounded(v, n) for v in x]
    return round(x, n) if isinstance(x, float) else x


def main():
    folder = sys.argv[1] if len(sys.argv) > 1 else os.path.join(tempfile.gettempdir(), "retrosheet")
    last = date.today().year if date.today().month >= 11 else date.today().year - 1
    files, years = [], []
    for y in range(last - 11, last + 1):
        got = download(y, folder)
        if got:
            files, years = files + got, years + [y]
        print(f"{y}: {len(got)} event files")
    if len(years) < 9 or years[-1] < last - 1:
        raise SystemExit(f"SANITY FAIL: only {years} published — keeping the model on file")
    last = years[-1]
    rows, starts, pk, umps, park, road, day_lg = build(files, hands(files))
    T = Table(rows, park, road)
    print(f"{len(rows)} hitter-games, {T.has.mean():.0%} with weather; {len(starts)} starts")

    test, _ = test_hr(T, day_lg)
    print("home runs:", {k: v for k, v in test.items() if k != "bins"})
    for b in test["bins"]:
        print("   ", b)
    hr = T.fit(last + 1)
    pf, site = park_factor(last + 1, park, road), {}
    for (y, s, home, _), (pa, _) in park.items():        # each club's own park, latest season
        c = RETRO_TO_CODE.get(home)
        if c and pa > site.get(c, (0, 0, ""))[1] * (y <= site.get(c, (0, 0, ""))[0]):
            site[c] = (y, pa, s)
    hr["park"] = {c: [pf.get((s, "R"), 0.0), pf.get((s, "L"), 0.0)] for c, (_, _, s) in site.items()}
    starters = sum(r[8] for r in rows if r[0] >= last - 2)
    everyone = sum(v[0] for y in range(last - 2, last + 1) for v in day_lg[y].values())
    hr["all"] = everyone / starters                     # home runs in a game per one hit by the starting nines
    cum = drifts(day_lg)[1][last]
    hr["season"] = dict(year=last, games=sum(1 for s in starts if s[0] == last) // 2, all=list(cum.pop("all")),
                        byDate={k: list(v) for k, v in cum.items()})
    print("coef", {k: round(v, 3) for k, v in hr["coef"].items()})

    k = fit_k(pk, umps, last + 1)
    k["test"] = test_k(starts, pk, umps, last)
    print("strikeouts:", {a: v if isinstance(v, dict) else round(v, 3) for a, v in k.items()})
    names = ump_names(folder)
    zones = {names[u]: dict(n=g, u=x, k=round(ks, 1), bb=round(w, 1)) for u, (g, x, ks, w) in zone(umps, last + 1).items() if u in names and g >= 30}
    print(len(zones), "umpires")

    out = dict(built=date.today().isoformat(), through=last, hr=hr, k=k, umps=zones, test=test)
    os.makedirs(os.path.dirname(M.MODEL), exist_ok=True)
    with open(M.MODEL, "w") as f:
        json.dump(rounded(out), f, separators=(",", ":"), ensure_ascii=False)
    print(f"wrote {M.MODEL} ({os.path.getsize(M.MODEL) // 1024} KB)")


if __name__ == "__main__":
    main()
