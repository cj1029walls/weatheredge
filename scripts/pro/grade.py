#!/usr/bin/env python3
"""DFSRADAR PRO — nightly results grading.

Grades every archived PRO card (data/pro/predictions/<YYYYMMDD>.json) against
real MLB boxscores: did each home run target homer, how far off was each
strikeout projection. Keeps a cumulative record with a calibration table: the
chance we stated against how often it happened.

Cards since the 2027 rebuild (m = 2) name the game and the player's id, so a
doubleheader is graded game by game; the 2026 cards went by name and day. The
rebuilt model's results are counted in the record and also on their own.

Outputs:
  data/pro/results.json   (committed — full graded history)
  site/pro/record.json    (deployed — summary + recent nights for the page)

Runs in the daily workflow before the PRO build. No third-party dependencies.
"""
import functools, json, os, time, unicodedata, urllib.request
from datetime import datetime

print = functools.partial(print, flush=True)

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
PRED_DIR = os.path.join(ROOT, "data", "pro", "predictions")
RESULTS = os.path.join(ROOT, "data", "pro", "results.json")
RECORD = os.path.join(ROOT, "site", "pro", "record.json")

from zoneinfo import ZoneInfo
ET = ZoneInfo("America/New_York")  # real Eastern time: a fixed UTC-4 is an hour off from Nov 1 (DST ends)
SCHED = "https://statsapi.mlb.com/api/v1/schedule?sportId=1&date={d}"
BOX = "https://statsapi.mlb.com/api/v1/game/{pk}/boxscore"


def get_json(url, tries=4):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "dfsradar-pro/1.0"})
            with urllib.request.urlopen(req, timeout=45) as r:
                return json.loads(r.read())
        except Exception as e:
            if i == tries - 1:
                raise
            print(f"    retry {i+1}/{tries}: {e}")
            time.sleep(6 * (i + 1))


def norm_name(s):
    s = unicodedata.normalize("NFD", s or "")
    s = "".join(c for c in s if not unicodedata.combining(c))
    return s.lower().replace(".", "").replace("jr", "").strip()


def day_stats(dstr):
    """(name -> {hr, k, ab} for the day, gamePk -> total game HRs) for that date.
    The first also carries (gamePk, player id) -> {hr, k, pa} for one game."""
    d = f"{dstr[4:6]}/{dstr[6:8]}/{dstr[:4]}"
    sched = get_json(SCHED.format(d=d))
    stats, game_hr = {}, {}
    for day in sched.get("dates", []):
        for g in day.get("games", []):
            if g.get("status", {}).get("abstractGameState") != "Final":
                continue
            try:
                box = get_json(BOX.format(pk=g["gamePk"]))
            except Exception as e:
                print(f"  boxscore {g['gamePk']} unavailable ({e})")
                continue
            tot = 0
            for side in ("home", "away"):
                tot += ((box["teams"][side].get("teamStats") or {})
                        .get("batting") or {}).get("homeRuns") or 0
                for pl in box["teams"][side]["players"].values():
                    nm = norm_name((pl.get("person") or {}).get("fullName", ""))
                    if not nm:
                        continue
                    bat = (pl.get("stats") or {}).get("batting") or {}
                    pit = (pl.get("stats") or {}).get("pitching") or {}
                    e = stats.setdefault(nm, {"hr": 0, "k": 0, "ab": 0})
                    e["hr"] += bat.get("homeRuns") or 0
                    e["ab"] += bat.get("atBats") or 0
                    e["k"] += pit.get("strikeOuts") or 0
                    one = dict(hr=bat.get("homeRuns") or 0, k=pit.get("strikeOuts") if pit else None, pa=bat.get("plateAppearances") or 0)
                    stats[(g["gamePk"], (pl.get("person") or {}).get("id"))] = stats[(g["gamePk"], nm)] = one
            game_hr[g["gamePk"]] = tot
            time.sleep(0.25)
    return stats, game_hr


def grade_day(pred, stats, game_hr):
    """Pure grading of one archived card against actual stats."""
    tg, new = [], pred.get("m") == 2
    for t in pred.get("targets", []):
        if new:                                  # this game, this man; no plate appearance = no bet
            s = stats.get((t.get("pk"), t.get("id")))
            hit = None if not s or not s["pa"] else s["hr"] >= 1
        else:
            s = stats.get(norm_name(t["player"]))
            hit = None if s is None or s.get("ab", 0) == 0 else (s.get("hr", 0) >= 1)
        tg.append(dict(player=t["player"], team=t.get("team"), game=t.get("game"),
                       prob=t.get("prob"), price=t.get("price"),
                       value=bool(t.get("value")), hit=hit, **(dict(m=2) if new else {})))
    kk = []
    for k in pred.get("kprops", []):
        if k.get("line") is None:
            continue
        s = stats.get((k.get("pk"), norm_name(k["pitcher"]))) if new else stats.get(norm_name(k["pitcher"]))
        act = s.get("k") if s else None
        res = None if act is None else ("over" if act > k["line"] else "under")
        win = None
        if res is not None and k.get("lean"):
            win = (k["lean"] == "OVER") == (res == "over")
        kk.append(dict(pitcher=k["pitcher"], game=k.get("game"), proj=k.get("proj"),
                       line=k["line"], actual=act, **(dict(m=2) if new else dict(lean=k.get("lean"), res=res, win=win))))
    gg = []
    for g in pred.get("games", []):
        act = game_hr.get(g.get("pk"))
        if act is None or not g.get("expHr"):
            continue
        gg.append(dict(pk=g.get("pk"), m=g.get("m"), exp=g["expHr"], act=act,
                       delta=round(act - g["expHr"], 2)))
    return dict(targets=tg, k=kk, games=gg)


def bands(rows, edges):
    out = []
    for lo, hi in zip(edges, edges[1:]):
        r = [t for t in rows if lo <= (t["prob"] or 0) < hi]
        if r:
            out.append(dict(range=f"{lo}–{hi if hi < 101 else '+'}", n=len(r), exp=round(sum(t["prob"] for t in r) / len(r), 1),
                            act=round(100 * sum(1 for t in r if t["hit"]) / len(r), 1)))
    return out


def profit(rows):
    """Units at the posted price, one a call."""
    return round(sum(((t["price"] / 100 if t["price"] > 0 else 100 / -t["price"]) if t["hit"] else -1)
                     for t in rows if isinstance(t.get("price"), (int, float)) and abs(t["price"]) >= 100), 2)


def board(days, new):
    """Free pick, value flags and calibration, for every card or the rebuilt model's."""
    def ok(t):
        return t["hit"] is not None and (not new or t.get("m") == 2)
    rows = [t for d in days.values() for t in d["targets"] if ok(t)]
    top = [next((t for t in days[d]["targets"] if ok(t)), None) for d in sorted(days)]
    top, vals = [t for t in top if t], [t for t in rows if t["value"]]
    px = [t for t in top if isinstance(t.get("price"), (int, float)) and abs(t["price"]) >= 100]
    return dict(nights=len(top), graded=len(rows), cal=bands(rows, (0, 10, 14, 18, 22, 26, 101) if new else (0, 15, 20, 25, 101)),
                value=dict(n=len(vals), w=sum(1 for t in vals if t["hit"]), units=profit(vals)),
                top1=dict(n=len(top), w=sum(1 for t in top if t["hit"]), priced=len(px), units=profit(px)))


def summarize(days):
    out = board(days, False)
    kleans = [k for d in days.values() for k in d["k"] if k.get("win") is not None]
    out["kleans"] = dict(n=len(kleans), w=sum(1 for k in kleans if k["win"]))
    new = board(days, True)
    ks = [k for d in days.values() for k in d["k"] if k.get("m") == 2 and k.get("actual") is not None]
    if ks:                                       # how far off we were, and how far off the line was
        new["k"] = dict(n=len(ks), ours=round(sum(abs(k["proj"] - k["actual"]) for k in ks) / len(ks), 2),
                        line=round(sum(abs(k["line"] - k["actual"]) for k in ks) / len(ks), 2))
    out["model"] = new
    return out


def main():
    if not os.path.isdir(PRED_DIR):
        print("no predictions archived yet — nothing to grade")
        return
    results = json.load(open(RESULTS)) if os.path.exists(RESULTS) else {"days": {}}
    today = datetime.now(ET).strftime("%Y%m%d")
    new = 0
    for f in sorted(os.listdir(PRED_DIR)):
        if not f.endswith(".json"):
            continue
        dstr = f[:-5]
        if dstr >= today or dstr in results["days"]:
            continue
        pred = json.load(open(os.path.join(PRED_DIR, f)))
        if not (pred.get("targets") or pred.get("games")):
            continue                  # off-day card: nothing to grade, skip the API
        stats, game_hr = day_stats(dstr)
        if len(stats) < 50:
            print(f"  {dstr}: boxscores not ready ({len(stats)} players) — will retry")
            continue
        results["days"][dstr] = grade_day(pred, stats, game_hr)
        g = results["days"][dstr]
        hits = sum(1 for t in g["targets"] if t["hit"])
        print(f"  {dstr}: graded {len(g['targets'])} targets ({hits} homered), "
              f"{len(g['k'])} K lines")
        new += 1
    results["summary"] = summarize(results["days"])
    results["updated"] = datetime.now(ET).strftime("%Y-%m-%d %H:%M ET")
    os.makedirs(os.path.dirname(RESULTS), exist_ok=True)
    with open(RESULTS, "w") as fo:
        json.dump(results, fo, separators=(",", ":"))
    # slim public record for the page: summary + last 10 nights
    recent = []
    for dstr in sorted(results["days"], reverse=True)[:10]:
        d = results["days"][dstr]
        graded = [t for t in d["targets"] if t["hit"] is not None]
        recent.append(dict(
            d=dstr, n=len(graded), hits=sum(1 for t in graded if t["hit"]),
            top=(dict(player=graded[0]["player"], prob=graded[0]["prob"],
                      hit=graded[0]["hit"], price=graded[0].get("price")) if graded else None),
            valueHits=[dict(player=t["player"], price=t.get("price"), hit=t["hit"])
                       for t in d["targets"] if t["value"]]))
    with open(RECORD, "w") as fo:
        json.dump(dict(summary=results["summary"], updated=results["updated"],
                       recent=recent), fo, separators=(",", ":"))
    print(f"Graded {new} new night(s). Record: {results['summary']}")


if __name__ == "__main__":
    main()
