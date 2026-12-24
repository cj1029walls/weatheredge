#!/usr/bin/env python3
"""DFSRADAR PRO — college weather totals -> "totals" in site/pro/cfb.json

One rule, separate from the trench board: when the forecast, less its usual miss
(wx.expect), takes 10% or more off scoring (scripts/effects.py), call the UNDER
at the books' total. Replayed season by season on 2015-2025, each time with an
effect fitted only on earlier seasons, games in weather that strong finished
under their closing total about 64% of the time; smaller effects (6 to 9%) did
no better than a coin flip, so they are not calls. The replay is run again on
every build and its result goes out with the board.

It works in bowl season too, when the trench board is finished: weather has no
season. Calls post inside three days of kickoff, at the total then on the
board, and stay as posted. Final scores come from the schedule feed the free
page already keeps (scripts/cfb/cfbd_cache.py), so this makes no request of its
own. Every call, open or graded, lives in data/pro/cfb_totals.json; the board
and the record files get their share after the trench steps have written them.

No third-party dependencies.
"""
import functools, json, os, sys
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

print = functools.partial(print, flush=True)

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..", "..")
for d in ("..", os.path.join("..", "cfb")):
    sys.path.insert(0, os.path.join(HERE, d))
import cfbd_cache as cfbd                             # noqa: E402
import effects                                        # noqa: E402

HISTORY = os.path.join(ROOT, "data", "cfb", "venues_history.json")
FREE = os.path.join(ROOT, "site", "cfb", "data.json")
BOOK = os.path.join(ROOT, "data", "pro", "cfb_totals.json")
BOARD = os.path.join(ROOT, "site", "pro", "cfb.json")
RECORD = os.path.join(ROOT, "site", "pro", "cfb_record.json")
ET = ZoneInfo("America/New_York")
CALL_FX = -10            # percent off scoring before the under is a call
CALL_DAYS = 3            # a wind forecast is good about three days out
FIRST_TEST = 2015


def replay(hist):
    """The rule on every past season, judged only on what came before it."""
    n = w = 0
    miss = 0.0
    years = sorted({effects._season(g["d"]) for v, b in hist.items() if not v.startswith("_") for g in b["games"]})
    for y in (y for y in years if y >= FIRST_TEST):
        past = {v: (b if v.startswith("_") else dict(b, games=[g for g in b["games"] if effects._season(g["d"]) < y]))
                for v, b in hist.items()}
        fit = effects.Football(past)
        for v, b in hist.items():
            if v.startswith("_") or b.get("dome"):
                continue
            for g in b["games"]:
                if effects._season(g["d"]) != y or not g.get("line") or g["pts"] == g["line"]:
                    continue
                e = fit.pct("pts", g["t"], g["w"])
                if e is not None and e <= CALL_FX:
                    n, w, miss = n + 1, w + (g["pts"] < g["line"]), miss + g["pts"] - g["line"]
    return dict(n=n, w=w, miss=round(miss / n, 1) if n else None, since=FIRST_TEST, through=years[-1])


def scores(year):
    """{game id: points scored} for every finished game the schedule cache knows."""
    out = {}
    for st in ("regular", "postseason"):
        for g in cfbd.peek("/games", year=year, seasonType=st) or []:
            h, a = g.get("homePoints", g.get("home_points")), g.get("awayPoints", g.get("away_points"))
            if h is not None and a is not None and g.get("completed", True):
                out[str(g["id"])] = h + a
    return out


def grade(calls):
    new = 0
    for year in sorted({c["season"] for c in calls if c.get("hit") is None and not c.get("push")}):
        final = scores(year)
        for c in calls:
            if c["season"] != year or c.get("hit") is not None or c.get("push") or c["id"] not in final:
                continue
            c["act"] = final[c["id"]]
            if c["act"] == c["line"]:
                c["push"] = True
            else:
                c["hit"] = c["act"] < c["line"]
            new += 1
    return new


def attach(path, value):
    """Set "totals" in a feed another step owns, leaving the rest alone."""
    try:
        with open(path) as f:
            d = json.load(f)
    except (OSError, ValueError):
        d = {}
    d["totals"] = value
    with open(path, "w") as f:
        json.dump(d, f, separators=(",", ":"))


def why(g, test):
    bits = [f"{g['wind']} mph wind" + (f" gusting to {g['gust']}" if (g.get("gust") or 0) >= g["wind"] + 8 else ""), f"{g['temp']}°"]
    return (f"{', '.join(bits)} forecast at kickoff. A forecast like this has taken about {-g['fx']['pts']}% off college "
            f"scoring. Since {test['since']}, games in weather that strong have finished under the closing total {test['w']} times in "
            f"{test['n']} ({100 * test['w'] / test['n']:.0f}%), {-test['miss']:.1f} points under on average.")


def shown(call, g):
    """An open call as the board shows it: as posted, and saying so when today's
    forecast would not make it."""
    fx = ((g or {}).get("fx") or {}).get("pts")
    if fx is None or fx <= CALL_FX:
        return call
    return dict(call, gone=True, why=f"{call['why']} The forecast is {g['wind']} mph and {g['temp']}° now, "
                                     "less than a new call needs. The call stands as posted.")


def main():
    hist = json.load(open(HISTORY))
    test = replay(hist)
    print(f"replay: under {test['w']}-{test['n'] - test['w']}, {test['miss']} points against the closing total")
    try:
        calls = json.load(open(BOOK))["calls"]
    except (OSError, ValueError, KeyError):
        calls = []
    done = grade(calls)
    free = json.load(open(FREE)) if os.path.exists(FREE) else {}
    now = datetime.now(timezone.utc)
    have = {c["id"]: c for c in calls}
    watch, slate = [], {g["id"]: g for g in free.get("games") or []}
    for g in slate.values():
        fx = (g.get("fx") or {}).get("pts")
        if g.get("dome") or fx is None or fx > CALL_FX or g["id"] in have or g.get("fcs"):
            continue
        kick = datetime.fromisoformat(g["sortTime"])
        if kick <= now:
            continue
        row = dict(id=g["id"], away=g["away"], home=g["home"], neutral=bool(g.get("neutral")), bowl=g.get("bowl"),
                   day=g["day"], time=g["time"], sortTime=g["sortTime"], week=g.get("week") if not g.get("stage") else None,
                   side="UNDER", line=g.get("total"), fx=fx, wind=g["wind"], gust=g.get("gust"), temp=g["temp"], why=why(g, test))
        days = (kick.astimezone(ET).date() - now.astimezone(ET).date()).days
        if days > CALL_DAYS or row["line"] is None:
            watch.append(dict(row, status="early" if days > CALL_DAYS else "wait"))
            continue
        row.update(season=kick.astimezone(ET).year - (kick.astimezone(ET).month < 3),
                   posted=now.astimezone(ET).strftime("%Y-%m-%d %H:%M ET"), hit=None)
        calls.append(row)
        print(f"  call: {row['away']} {'vs' if row['neutral'] else '@'} {row['home']} under {row['line']} ({fx}%)")
    calls.sort(key=lambda c: c["sortTime"])
    with open(BOOK, "w") as f:
        json.dump(dict(calls=calls), f, separators=(",", ":"))
    judged = [c for c in calls if c.get("hit") is not None]
    record = dict(n=len(judged), w=sum(c["hit"] for c in judged))
    open_ = [c for c in calls if c.get("hit") is None and not c.get("push")]
    attach(BOARD, dict(updated=now.astimezone(ET).strftime("%Y-%m-%d %H:%M ET"), rule=dict(fx=CALL_FX, days=CALL_DAYS),
                       test=test, calls=[shown(c, slate.get(c["id"])) for c in open_], watch=watch, record=record))
    attach(RECORD, dict(record, recent=[c for c in reversed(calls) if c.get("hit") is not None or c.get("push")][:12]))
    print(f"weather totals: {len(open_)} open call(s) · {len(watch)} to watch · {done} newly graded · record {record}")


if __name__ == "__main__":
    main()
