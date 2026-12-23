#!/usr/bin/env python3
"""DFSRADAR PRO — golf board -> site/pro/pga.json

This week's tournament, player by player:
  * THE FIELD — every golfer's chance of a top-20 finish, from recent form with
    a light nudge for his results at this course (scripts/pga/rating.py, which
    also holds the season-by-season test of the method)
  * TARGETS — the five best chances: archived, locked when round 1 starts and
    graded in public on a top-20 finish
  * COURSE HISTORY — who has played well HERE: the same course, wherever the
    event itself was played (scripts/pga/courses.py)
  * WAVE WATCH — the free radar's AM/PM splits, carried onto the card

The field comes from ESPN's scoreboard once it is posted, usually the Friday or
Monday before. Until then there are no targets: a name that isn't in the field
is not a call.

Two kinds of call ended on Dec 23, 2026. "Course horses" ranked players by course
history alone, which finds a top-20 finisher 35% of the time against 49% for the
rating. "Wind week" calls leaned on a golfer's record in wind, which turned out
to be chance.

No third-party dependencies.
"""
import functools, json, os, sys
from datetime import datetime, timedelta
from archive import save_locked

print = functools.partial(print, flush=True)

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
sys.path.insert(0, os.path.join(ROOT, "scripts", "pga"))
import rating
from courses import played_here
from deep_history import canon_key, norm_player, get_json, SB_URL
from schedule import EVENTS

DEEP = os.path.join(ROOT, "data", "pga", "deep.json")
FREE = os.path.join(ROOT, "site", "pga", "data.json")
OUT = os.path.join(ROOT, "site", "pro", "pga.json")
ARCH = os.path.join(ROOT, "data", "pro", "pga_predictions")

from zoneinfo import ZoneInfo
ET = ZoneInfo("America/New_York")
TARGETS = 5


def day(s):
    return datetime.strptime(s, "%Y-%m-%d").date()


def current_event(today):
    """The event being played or the next one up. Cups and two-man teams have no
    board: an individual top-20 means nothing there."""
    live = [e for e in EVENTS if not e.get("team") and not e.get("pairs") and day(e["end"]) >= today]
    return min(live, key=lambda e: e["r1"]) if live else None


def team_week(today):
    """The cup or two-man-team event being played this week, if any."""
    for e in EVENTS:
        if (e.get("team") or e.get("pairs")) and day(e["r1"]) - timedelta(days=4) <= today <= day(e["end"]):
            return e
    return None


def _days_apart(a, b):
    try:
        return abs((day(a) - day(b)).days)
    except ValueError:
        return 99


def fetch_field(ev_key, year, r1=None):
    """This week's field from ESPN's current-season scoreboard, if posted."""
    try:
        sb = get_json(SB_URL.format(y=year), tries=2)
    except Exception as e:
        print(f"field: espn unavailable ({e})")
        return []
    evs = sb.get("events") or []
    hit = next((e for e in evs if canon_key(e.get("name") or "", year) == ev_key), None)
    if hit is None and r1:
        # Name drift must not silently zero the field (Sept 2026: ESPN's
        # "Biltmore Championship Asheville" keyed differently from ours and the
        # board said the field wasn't posted). Fall back to the single ESPN
        # event starting within a day of our round 1 — and say so loudly.
        near = [e for e in evs if _days_apart((e.get("date") or "")[:10], r1) <= 1]
        if len(near) == 1:
            hit = near[0]
        if near:
            print(f"::warning::PGA field: no ESPN event keys to '{ev_key}'"
                  + (f"; using '{hit.get('name')}' (same start date) — add a CANON anchor" if hit
                     else f"; same-week candidates: {[e.get('name') for e in near]}"))
    if hit is None:
        return []
    comps = hit.get("competitions") or []
    rows = comps[0].get("competitors") if comps else []
    return [norm_player((c.get("athlete") or {}).get("displayName") or "")
            for c in (rows or []) if (c.get("athlete") or {}).get("displayName")]


def place(n):
    return "won" if n == 1 else f"{n}{'th' if 10 <= n % 100 <= 20 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


def why(rows, here):
    last = rows[-5:]
    top = sum(1 for r in last if r[2] <= rating.TOP)
    latest = "won his latest" if last[-1][2] == 1 else "missed his latest cut" if last[-1][4:] == [1] else f"latest {place(last[-1][2])}"
    out = f"Top-20 in {top} of his last {len(last)} starts, {latest}"
    if here:
        best = min(r[2] for r in here)
        out += f" · {len(here)} start{'s' if len(here) != 1 else ''} here, " + ("won it" if best == 1 else f"best {place(best)}")
    return out


def main():
    deep = json.load(open(DEEP)) if os.path.exists(DEEP) else {}
    players, events = deep.get("players") or {}, deep.get("events") or {}
    print(f"deep layer: {len(events)} events · {len(players)} players")
    now = datetime.now(ET)
    today = now.date()

    ev = current_event(today)
    if not ev:
        json.dump(dict(updated=now.strftime("%Y-%m-%d %H:%M ET"), event=None, seasonComplete=True, test=rating.summary(),
                       note="The season is complete. The board returns with the first event of the new one."),
                  open(OUT, "w"))
        print("no event — wrote empty board")
        return
    year = int(ev["r1"][:4])
    key = canon_key(ev["name"], year)
    here = played_here(ev, key)
    editions = sorted({(e["d"][:4], k) for k, x in events.items() for y, e in x["editions"].items() if here(k, y)})
    print(f"event: {ev['name']} -> key {key} · {len(editions)} edition(s) at {ev['course']} on file")

    free = {}
    if os.path.exists(FREE):
        try:
            free = json.load(open(FREE))
        except Exception:
            free = {}
    # The free radar's rounds belong to ITS current event: in a team week this
    # board is already on the next stroke-play event.
    same_event = ((free.get("event") or {}).get("name") == ev["name"])
    rounds = (free.get("rounds") or []) if same_event else []
    waves = [dict(name=r.get("name"), am=r.get("am"), pm=r.get("pm"))
             for r in rounds if r.get("inWindow") and r.get("am")]

    field = fetch_field(key, year, ev["r1"])
    print(f"field: {len(field)} players posted")

    def past(p):
        return [r for r in players.get(p) or [] if r[0] not in rating.SKIP]

    def result(r):
        e = events[r[0]]
        return dict(ev=e["editions"][str(r[1])].get("name") or e["names"][-1], y=r[1], pos=r[2], n=r[3], **({"mc": 1} if r[4:] == [1] else {}))

    board = []
    for p, s, c in rating.field_board(players, field, len(field), year, here) if field else []:
        rows = past(p)
        h = [r for r in rows if here(r[0], r[1])]
        board.append(dict(player=p, p20=round(100 * c, 1), starts=sum(1 for r in rows if r[1] >= year - rating.SEASONS),
                          last=[result(r) for r in rows[-5:]][::-1],
                          here=dict(n=len(h), avg=round(sum(r[2] for r in h) / len(h), 1), best=min(r[2] for r in h)) if h else None))
    unrated = sorted(p for p in field if p not in {b["player"] for b in board})

    # who has done it here before: this field once it is out, active players until then
    active = {p for p, rs in players.items() if rs and rs[-1][1] >= year - 1}
    course = []
    for p in field or sorted(active):
        h = [r for r in past(p) if here(r[0], r[1])]
        if len(h) < min(2, len(editions)):
            continue
        course.append(dict(player=p, starts=len(h), avgFin=round(sum(r[2] for r in h) / len(h), 1), best=min(r[2] for r in h),
                           top20=sum(1 for r in h if r[2] <= rating.TOP), last=[result(r) for r in h[-4:]][::-1]))
    course.sort(key=lambda c: (-c["top20"] / (c["starts"] + 2), c["avgFin"], c["player"]))
    course = course[:30]

    leans = []
    for b in board[:TARGETS]:
        rows = past(b["player"])
        leans.append(dict(k="TOP 20", side="TARGET", who=b["player"], p20=b["p20"],
                          why=why(rows, [r for r in rows if here(r[0], r[1])])))

    path = os.path.join(ARCH, f"{year}-{key}.json")
    kept = json.load(open(path)).get("leans") if os.path.exists(path) else None
    notes = []
    tw = team_week(today)
    if tw:
        notes.append(f"{tw['name']} week is {'team match play' if tw.get('team') else 'played in two-man teams'}, so there is "
                     f"no board for it. This is the next one: {ev['name']}.")
    if not field and kept:
        notes.append("The field list couldn't be read today, so the board is short. The targets are the ones already posted.")
    elif not field:
        notes.append("Targets post when the field is out, usually the Friday or Monday before round 1.")
    elif not same_event or not waves:
        notes.append("Tee-time forecast joins once round 1 is inside the radar's window.")
    if editions:
        ys = [y for y, _ in editions]
        hist = f"{len(editions)} edition{'s' if len(editions) != 1 else ''} at this course on file ({ys[0]}–{ys[-1]})." if len(ys) > 1 \
            else f"One edition at this course on file ({ys[0]})."
    else:
        hist = "No TOUR event at this course on file yet: this week starts its history."

    try:
        from market import attach_outright_prices
        attach_outright_prices(leans, "golf")
    except Exception as e:
        print(f"outright join skipped ({e})")

    # Once round 1 is under way the card archived before it is final, and it is
    # the one the page shows: withdrawals must not reshuffle calls being graded.
    started = day(ev["r1"]) <= today
    updated = now.strftime("%Y-%m-%d %H:%M ET")
    # A day when ESPN has no field to give must not empty it either.
    if not leans or not save_locked(path, dict(built=updated, event=ev["name"], key=key, year=year, rule="rating", leans=leans),
                                    started, label="PGA archive"):
        leans = kept or leans

    out = dict(updated=updated,
               event=dict(name=ev["name"], course=ev["course"], city=ev["city"], r1=ev["r1"], end=ev["end"], key=key, histNote=hist),
               started=started, waves=waves, fieldN=len(field), board=board, unrated=unrated, course=course,
               leans=leans, test=rating.summary(), note=" ".join(notes))
    json.dump(out, open(OUT, "w"), separators=(",", ":"), ensure_ascii=False)
    print(f"wrote {OUT}: {len(board)} rated · {len(unrated)} not rated · {len(course)} course rows · {len(leans)} targets")


if __name__ == "__main__":
    main()
