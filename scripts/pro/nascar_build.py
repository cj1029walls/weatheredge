#!/usr/bin/env python3
"""DFSRADAR PRO — NASCAR race board -> site/pro/nascar.json

The next points race, driver by driver:
  * THE FIELD — every regular's chance of a top-10 and a top-5 finish, from
    recent form moved for the kind of track and for the track itself
    (scripts/nascar/rating.py, which also holds the race-by-race test)
  * TARGETS — the five best top-10 chances and the best top-5 chance: archived,
    locked on race day and graded in public
  * TRACK HISTORY — finishes at this track, the current car (2022-) split out
  * DELAY CONTEXT — the free radar's rain outlook, carried onto the card

Two kinds of call ended on Dec 23, 2026: targets ranked by track history alone
(48% top-10 over 2023-2026, against 55% for the rating) and "heat edge" calls,
which turned out to be chance.

There is no entry list to read before a race weekend, so the field is whoever
started one of the last three points races.

No third-party dependencies.
"""
import functools, json, os, sys
from datetime import datetime
from archive import save_locked

print = functools.partial(print, flush=True)

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
sys.path.insert(0, os.path.join(ROOT, "scripts", "nascar"))
import rating
from deep_history import TRACKS
from schedule import NOT_BACK, RACES, TRACKS as PLACES

DEEP = os.path.join(ROOT, "data", "nascar", "deep.json")
FREE = os.path.join(ROOT, "site", "nascar", "data.json")
OUT = os.path.join(ROOT, "site", "pro", "nascar.json")
ARCH = os.path.join(ROOT, "data", "pro", "nascar_predictions")

from zoneinfo import ZoneInfo
ET = ZoneInfo("America/New_York")
NG_YEAR = 2022        # the current car
TARGETS, RECENT = 5, 3
EARLY = 10            # days before a race its targets post; the field's chances show earlier
OTHER = {"roval": "Charlotte Roval", "chicago-st": "Chicago street course", "indy-rc": "Indianapolis road course",
         "daytona-rc": "Daytona road course"}        # layouts no longer raced
KIND = dict(SS="superspeedways", INT="intermediate tracks", SHORT="short tracks", FLAT="flat tracks", ROAD="road courses")


def track_name(key):
    return PLACES[key]["track"] if key in PLACES else OTHER.get(key) or key.replace("-", " ").title()


def avg(v):
    return round(sum(v) / len(v), 1) if v else None


def regulars(deep, season):
    """Drivers who started one of the last few points races on file."""
    last = len(deep.get("races") or []) - RECENT
    return {d for d, rows in (deep.get("drivers") or {}).items()
            if rows[-1][5] >= last and not (d in NOT_BACK and rows[-1][1] < season)}


def main():
    deep = json.load(open(DEEP)) if os.path.exists(DEEP) else {}
    drivers, tracks, races = deep.get("drivers") or {}, deep.get("tracks") or {}, deep.get("races") or []
    print(f"deep layer: {len(drivers)} drivers · {len(races)} races")
    now = datetime.now(ET)
    today = now.date()

    nxt = next((r for r in RACES if not r.get("exhibition") and r["date"] >= today.isoformat()), None)
    if not nxt:
        json.dump(dict(updated=now.strftime("%Y-%m-%d %H:%M ET"), race=None, seasonComplete=True, test=rating.summary(),
                       note="The season is complete. The board returns for the Daytona 500."),
                  open(OUT, "w"))
        print("no race — wrote empty board")
        return
    key = nxt["key"]
    ttype = next(t[2] for t in TRACKS if t[1] == key)
    season = int(nxt["date"][:4])
    print(f"race: {nxt['name']} at {nxt['track']} -> {key} ({ttype})")

    free = {}
    if os.path.exists(FREE):
        try:
            free = json.load(open(FREE))
        except Exception:
            free = {}
    fr = free.get("race") or {}
    fr = fr if fr.get("date") == nxt["date"] else {}      # an exhibition week's forecast is not this race's

    names = regulars(deep, season)
    type_of = lambda k: (tracks.get(k) or {}).get("type")
    board = []
    for d, s, c10, c5 in rating.field_board(drivers, names, ttype, key, type_of):
        rows = drivers[d]
        here = [r[2] for r in rows if r[0] == key and r[1] >= NG_YEAR]
        kind = [r[2] for r in rows if r[1] >= NG_YEAR and type_of(r[0]) == ttype][-10:]
        board.append(dict(driver=d, p10=round(100 * c10, 1), p5=round(100 * c5, 1),
                          last=[dict(t=track_name(r[0]), y=r[1], pos=r[2]) for r in rows[-5:]][::-1],
                          kind=dict(n=len(kind), avg=avg(kind)) if kind else None,
                          here=dict(n=len(here), avg=avg(here), best=min(here)) if here else None))
    unrated = sorted(names - {b["driver"] for b in board})

    hist = []
    for d in names:
        rows = drivers[d]
        here = [r for r in rows if r[0] == key]
        if len(here) < 2:
            continue
        fins = [r[2] for r in here]
        ng = [r[2] for r in here if r[1] >= NG_YEAR]
        hist.append(dict(driver=d, starts=len(here), avgFin=avg(fins), best=min(fins), top5=sum(1 for f in fins if f <= 5),
                         ngStarts=len(ng), ngAvg=avg(ng), last=[dict(y=r[1], pos=r[2]) for r in here[-4:]][::-1]))
    hist.sort(key=lambda b: (b["ngAvg"] if b["ngAvg"] is not None else b["avgFin"] + 5, b["avgFin"], b["driver"]))
    hist = hist[:30]

    def why(b):
        last = b["last"]
        out = f"Top-10 in {sum(1 for x in last if x['pos'] <= 10)} of his last {len(last)} races"
        if b["kind"] and b["kind"]["n"] >= 3:
            out += f" · {b['kind']['avg']} average finish in his last {b['kind']['n']} on {KIND[ttype]}"
        if b["here"]:
            out += f" · {b['here']['avg']} here in the current car ({b['here']['n']} start{'s' if b['here']['n'] != 1 else ''})"
        return out

    early = (datetime.strptime(nxt["date"], "%Y-%m-%d").date() - today).days > EARLY
    leans = [] if early else [dict(k="TOP 10", side="TARGET", who=b["driver"], p=b["p10"], why=why(b)) for b in board[:TARGETS]]
    if leans:
        leans.append(dict(k="TOP 5", side="TARGET", who=board[0]["driver"], p=board[0]["p5"], why=why(board[0])))

    past = [r for r in races if r.get("track") == key]
    notes = [f"{len(past)} past race{'s' if len(past) != 1 else ''} at this track on file (since {min(r['y'] for r in past)})."
             if past else "First Cup race at this track: form and the kind of track carry the board."]
    if ttype == "SS":
        notes.append("Superspeedway: one crash can take out half the field, so our top-10 calls hit 37% here in testing "
                     "against 59% everywhere else. The chances already allow for it.")
    if early:
        notes.append("Targets post in the week before the race.")
    if not any(r["y"] == season for r in races):
        notes.append("The board starts from the drivers who finished last season; new rides join after their first start.")

    try:
        from market import attach_outright_prices
        attach_outright_prices(leans, "nascar")
    except Exception as e:
        print(f"outright join skipped ({e})")

    # On race day the card archived before it is final, and it is the one the page shows.
    path = os.path.join(ARCH, f"{nxt['date']}-{key}.json")
    started = nxt["date"] <= today.isoformat()
    updated = now.strftime("%Y-%m-%d %H:%M ET")
    kept = json.load(open(path)).get("leans") if os.path.exists(path) else None
    if not leans or not save_locked(path, dict(built=updated, race=nxt["name"], key=key, date=nxt["date"], rule="rating", leans=leans),
                                    started, label="NASCAR archive"):
        leans = kept or leans

    out = dict(updated=updated,
               race=dict(name=nxt["name"], track=nxt["track"], city=nxt["city"], date=nxt["date"], time=fr.get("time"),
                         key=key, type=ttype, chase=bool(nxt.get("chase"))),
               started=started, delay=fr.get("delay"), temp=fr.get("temp"), board=board, unrated=unrated, history=hist,
               leans=leans, test=rating.summary(), note=" ".join(notes))
    json.dump(out, open(OUT, "w"), separators=(",", ":"), ensure_ascii=False)
    print(f"wrote {OUT}: {len(board)} rated · {len(unrated)} not rated · {len(hist)} with track history · {len(leans)} calls")


if __name__ == "__main__":
    main()
