#!/usr/bin/env python3
"""DFSRADAR PRO — golf grading.

Grades every archived event board (data/pro/pga_predictions/<year>-<key>.json)
against ESPN's final leaderboard once the event completes.

The bar is stated, fixed, and the same one the page advertises:
  * a TARGET hits on a top-20 finish, ties included (T20 counts)
  * a missed cut is a loss (cut players rank behind the field)
Nothing is graded until ESPN reports the event completed, and a player who
never teed off (WD before round 1, no leaderboard row) is left ungraded
rather than counted as a loss.

The headline record is targets only. A FADE (2026 only) wins when a player
finishes OUTSIDE the top 20, which most of any field does, so fades are listed
beside it, never inside it. even is what five names out of a hat would have
done in the same fields.

Outputs:
  data/pro/pga_results.json     (committed — full graded history)
  site/pro/pga_record.json      (deployed — summary + recent events)

Runs in the PGA weekly workflow before the board build. No third-party deps.
"""
import functools, json, os, re, sys, unicodedata
from datetime import date

print = functools.partial(print, flush=True)

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
sys.path.insert(0, os.path.join(ROOT, "scripts", "pga"))
from deep_history import SB_URL, get_json, positions

ARCH = os.path.join(ROOT, "data", "pro", "pga_predictions")
RESULTS = os.path.join(ROOT, "data", "pro", "pga_results.json")
RECORD = os.path.join(ROOT, "site", "pro", "pga_record.json")

TOP_N = 20
V = 2                 # 2 = ties share a place (an event graded before that is placed again)

# Changes made to the published record, newest first. Shown on the site.
CORRECTIONS = [
    dict(date="2026-12-23", was="28–33", now="23–32",
         why=("Fades are listed separately now. A fade wins whenever a player misses the top 20, which most of "
              "any field does, so counting six of them (5–1) with the targets flattered the record.")),
]


def norm_player(s):
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z ]", "", s.lower()).strip()


def norm_event(s):
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]", "", s.lower())


def season_results(year, _cache={}):
    """{normalized event name: {player -> finishing position}} for one season.

    Only events ESPN reports completed are returned, so an in-progress
    tournament is never graded."""
    if year in _cache:
        return _cache[year]
    out = {}
    try:
        sb = get_json(SB_URL.format(y=year))
    except Exception as e:
        print(f"  season {year}: leaderboard unavailable ({e})")
        _cache[year] = out
        return out
    for ev in sb.get("events") or []:
        name = ev.get("name") or ""
        comps = ev.get("competitions") or []
        if not name or not comps:
            continue
        if ((ev.get("status") or {}).get("type") or {}).get("completed") is not True:
            continue
        rows = comps[0].get("competitors") or []
        if len(rows) < 20:
            continue
        board = {norm_player(who): pos for who, pos, _ in positions(rows)}
        if board:
            out[norm_event(name)] = dict(name=name, n=len(rows), board=board,
                                         date=(ev.get("date") or "")[:10])
    _cache[year] = out
    print(f"  season {year}: {len(out)} completed events on the leaderboard feed")
    return out


def find_event(results, archived_name, key):
    """Match an archived board to its ESPN event by name, then by key."""
    want = norm_event(archived_name)
    if want in results:
        return results[want]
    for k, ev in results.items():
        if want and (want in k or k in want):
            return ev
    kk = norm_event(key)
    for k, ev in results.items():
        if kk and kk in k:
            return ev
    return None


def even_chance(n):
    return min(1, TOP_N / n)


def main():
    if not os.path.isdir(ARCH):
        print("no archived PGA boards yet — nothing to grade")
        return
    results = json.load(open(RESULTS)) if os.path.exists(RESULTS) else {"events": {}}
    results.setdefault("events", {})
    today = date.today().isoformat()
    new = 0

    for fn in sorted(os.listdir(ARCH)):
        if not fn.endswith(".json"):
            continue
        akey = fn[:-5]
        old = results["events"].get(akey)
        if old and old.get("v") == V:
            continue
        pred = json.load(open(os.path.join(ARCH, fn)))
        year, leans = pred.get("year"), pred.get("leans") or []
        if not year or not leans:
            continue

        ev = find_event(season_results(int(year)), pred.get("event") or "",
                        pred.get("key") or "")
        if not ev:
            print(f"  {akey}: not final on the leaderboard feed yet — will retry")
            continue
        if ev.get("date") and ev["date"] >= today:
            print(f"  {akey}: finishes today — holding until tomorrow's run")
            continue

        graded = []
        for ln in leans:
            side = ln.get("side")
            pos = ev["board"].get(norm_player(ln.get("who")))
            hit = None if pos is None else (pos > TOP_N if side == "FADE" else pos <= TOP_N)
            g = dict(k=ln.get("k"), side=side, who=ln.get("who"), why=ln.get("why"),
                     pos=pos, field=ev["n"], hit=hit)
            if ln.get("p20") is not None:
                g["p20"] = ln["p20"]
            graded.append(g)
        done = [g for g in graded if g["hit"] is not None]
        results["events"][akey] = dict(event=ev["name"], date=ev.get("date"), field=ev["n"], v=V, leans=graded)
        print(f"  {akey}: graded {len(done)}/{len(graded)} calls — "
              f"{sum(1 for g in done if g['hit'])}W {sum(1 for g in done if not g['hit'])}L"
              + (" (placed again: ties share a place)" if old else ""))
        new += 1

    allg = [x for e in results["events"].values() for x in e["leans"] if x["hit"] is not None]
    targets = [x for x in allg if x["side"] != "FADE"]
    rated = [x for x in targets if x["k"] == "TOP 20"]

    def rec(rows):
        return dict(n=len(rows), w=sum(1 for r in rows if r["hit"]))

    places = sorted(x["pos"] for x in targets if x["pos"])
    results["summary"] = dict(
        events=len({k for k, e in results["events"].items() if e["leans"]}), bar=f"top-{TOP_N} finish",
        overall=rec(targets), fades=rec([x for x in allg if x["side"] == "FADE"]),
        courseHorse=rec([x for x in targets if x["k"] == "COURSE HORSE"]),
        windWeek=rec([x for x in targets if x["k"] == "WIND WEEK"]),
        rating=dict(rec(rated), said=round(sum(x["p20"] for x in rated) / len(rated), 1)) if rated else None,
        even=round(sum(even_chance(x["field"]) for x in targets), 1),
        medFinish=places[len(places) // 2] if places else None,
        wins=sum(1 for x in targets if x["pos"] == 1),
        top5=sum(1 for x in targets if x["pos"] and x["pos"] <= 5))
    os.makedirs(os.path.dirname(RESULTS), exist_ok=True)
    json.dump(results, open(RESULTS, "w"), separators=(",", ":"), ensure_ascii=False)

    recent = []
    for k in sorted(results["events"], key=lambda k: results["events"][k].get("date") or "", reverse=True)[:4]:
        e = results["events"][k]
        recent.append(dict(event=e["event"], date=e.get("date"), field=e.get("field"),
                           leans=[x for x in e["leans"] if x["hit"] is not None]))
    os.makedirs(os.path.dirname(RECORD), exist_ok=True)
    json.dump(dict(summary=results["summary"], recent=recent, corrections=CORRECTIONS),
              open(RECORD, "w"), separators=(",", ":"), ensure_ascii=False)
    print(f"graded {new} event(s) · record: {results['summary']}")


if __name__ == "__main__":
    main()
