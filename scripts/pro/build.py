#!/usr/bin/env python3
"""DFSRADAR PRO — tonight's MLB board -> site/pro/data.json

Runs in the daily workflow after scripts/daily_build.py, so today's slate with
its weather, starters and umpires is on disk, and after the odds step, so the
books' prices are too. For every hitter in every lineup: his chance of a home
run (scripts/mlb/mlb_model.py, where the model and its tests are), beside the
books' price. For every starter: a strikeout projection beside the books' line.

  our chance   the model's own number; the books' price never goes into it
  edge         our chance minus the books' with their margin taken out
  value flag   a price that still pays after we move our chance halfway to the
               books' (they know things we don't), on a hitter we give 12% or
               better, at three or more books; the best five a night

The card is archived when it goes up and graded by grade.py. It freezes at the
first pitch of the night. No third-party dependencies.
"""
import functools, json, math, os, sys, time, unicodedata, urllib.request
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from archive import save_locked

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.join(HERE, ".."), os.path.join(HERE, "..", "mlb")]
import mlb_model as M                                     # noqa: E402
from parks import MLBID_TO_CODE                           # noqa: E402

print = functools.partial(print, flush=True)
ROOT = os.path.join(HERE, "..", "..")
SLATE = os.path.join(ROOT, "site", "data.json")
PROPS = os.path.join(ROOT, "site", "pro", "props.json")
OUT = os.path.join(ROOT, "site", "pro", "data.json")
PRED_DIR = os.path.join(ROOT, "data", "pro", "predictions")
ET = ZoneInfo("America/New_York")
API = "https://statsapi.mlb.com/api/v1/"
LINEUPS = (API + "schedule?sportId=1&startDate={a}&endDate={b}&hydrate=lineups"
           "&fields=dates,games,gamePk,gameDate,gameType,teams,home,away,team,id,lineups,homePlayers,awayPlayers,fullName")
PEOPLE = (API + "people?personIds={ids}&hydrate=stats(group=[{grp}],type=[yearByYear],sportId=1)"
          "&fields=people,id,fullName,batSide,pitchHand,code,stats,splits,season,numTeams,stat,{want}")
BAT_WANT = "plateAppearances,homeRuns,doubles,triples,strikeOuts"
PIT_WANT = "battersFaced,homeRuns,airOuts,groundOuts,strikeOuts,gamesStarted,gamesPlayed"
LEAGUE = API + "teams/stats?sportId=1&stats=season&group=hitting&season={y}"
MARGIN = 0.87            # a one-sided home run price carries about 13% of margin
HALFWAY = 0.5            # how far a flag moves our chance toward the books'
FLAG_FROM = 12           # percent: below this one lucky week moves a hitter's number too much
MODEL = 2                # stamped on every archived call: the board rebuilt for 2027
WIND = {"OUT TO CF": "out to center", "OUT TO RF": "out to right", "OUT TO LF": "out to left", "IN FROM CF": "in from center",
        "IN FROM RF": "in from right", "IN FROM LF": "in from left", "CROSS L→R": "across, left to right", "CROSS R→L": "across, right to left"}


def get_json(url, tries=4):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "dfsradar-pro/1.0"})
            with urllib.request.urlopen(req, timeout=45) as r:
                return json.loads(r.read())
        except Exception as e:
            if i == tries - 1:
                raise
            print(f"    retry {i+1}/{tries}: {type(e).__name__}")
            time.sleep(5 * (i + 1))


def norm_name(s):
    s = unicodedata.normalize("NFD", s or "")
    s = "".join(c for c in s if not unicodedata.combining(c))
    return s.lower().replace(".", "").replace("jr", "").strip()


# ------------------------------------------------------------------ who is playing
def lineups(day):
    """(posted, last): posted[(gamePk, side)] and, for the clubs that have not
    posted yet, the nine they sent out last -- both [(id, name)] in batting order."""
    d0 = datetime.strptime(day, "%Y-%m-%d")
    posted, last = {}, {}
    try:
        sched = get_json(LINEUPS.format(a=(d0 - timedelta(days=6)).strftime("%Y-%m-%d"), b=day))
    except Exception as e:
        print(f"::warning::lineups unavailable ({type(e).__name__}) — no hitters on the board")
        return posted, last
    games = sorted((g for d in sched.get("dates", []) for g in d.get("games", [])), key=lambda g: g["gameDate"])
    for g in games:
        today = datetime.fromisoformat(g["gameDate"].replace("Z", "+00:00")).astimezone(ET).strftime("%Y-%m-%d") == day
        for side in ("home", "away"):
            nine = [(p["id"], p.get("fullName") or "") for p in (g.get("lineups") or {}).get(side + "Players") or []]
            club = MLBID_TO_CODE.get(g["teams"][side]["team"]["id"])
            if len(nine) == 9 and club:
                if today:
                    posted[(g["gamePk"], side)] = nine
                last[club] = nine
    return posted, last


def people(ids, grp):
    """{id: {name, bats, throws, seasons {year: stat}}}, a traded man's season as one line."""
    out, ids = {}, sorted(set(ids))
    want = BAT_WANT if grp == "hitting" else PIT_WANT
    for i in range(0, len(ids), 50):
        d = get_json(PEOPLE.format(ids=",".join(map(str, ids[i:i + 50])), grp=grp, want=want))
        for p in d.get("people", []):
            by = {}
            for st in p.get("stats", []):
                for sp in st.get("splits", []):
                    if sp.get("numTeams") or sp.get("season") not in by:
                        by[sp.get("season")] = sp.get("stat") or {}
            out[p["id"]] = dict(name=p.get("fullName"), bats=(p.get("batSide") or {}).get("code") or "R",
                                throws=(p.get("pitchHand") or {}).get("code") or "R", by={int(y): s for y, s in by.items() if y})
        time.sleep(0.2)
    return out


def bat_seasons(p, y):
    n = lambda s, k: s.get(k) or 0                                             # noqa: E731
    return [None if s is None else dict(pa=n(s, "plateAppearances"), hr=n(s, "homeRuns"), xb=n(s, "doubles") + n(s, "triples"), so=n(s, "strikeOuts"))
            for s in (p["by"].get(y - i) for i in range(4))]


def pit_seasons(p, y):
    """MLB scores some ground-ball outs that the event files call fly balls the
    other way round; the shift between the two is steady, so it is undone here."""
    n = lambda s, k: s.get(k) or 0                                             # noqa: E731
    return [None if s is None else dict(pa=n(s, "battersFaced"), hr=n(s, "homeRuns"), so=n(s, "strikeOuts"), ao=n(s, "airOuts") + 0.085 * n(s, "groundOuts"))
            for s in (p["by"].get(y - i) for i in range(4))]


def usual_bf(p, y):
    """Hitters he faces a start. With relief outings mixed in we only have the
    season's total: take four a relief outing off, and no more than an average start."""
    out = []
    for k in (0, 1):
        s = p["by"].get(y - k) or {}
        gs, g, bf = s.get("gamesStarted") or 0, s.get("gamesPlayed") or 0, s.get("battersFaced") or 0
        out.append((gs, bf if g == gs else max(0, min(22.5 * gs, bf - 4.3 * (g - gs)))))
    return M.usual_bf(out)


def league_level(model, day):
    """This season's home run level so far against last season's on the same date."""
    try:
        rows = [sp.get("stat") or {} for st in get_json(LEAGUE.format(y=day[:4])).get("stats", []) for sp in st.get("splits", [])]
        hr, pa = sum(s.get("homeRuns") or 0 for s in rows), sum(s.get("plateAppearances") or 0 for s in rows)
        return model.drift(hr, pa, day[5:7] + day[8:10]) if pa else 0.0
    except Exception as e:
        print(f"league totals unavailable ({type(e).__name__}) — last season's home run level")
        return 0.0


# ------------------------------------------------------------------ the numbers
def pct(x):
    return round(100 * (x - 1))


def line_text(p, y):
    """'31 HR in 512 PA this season, 28 in 640 last'"""
    now, last = p["by"].get(y) or {}, p["by"].get(y - 1) or {}
    bits = []
    if now.get("plateAppearances"):
        bits.append(f"{now.get('homeRuns') or 0} HR in {now['plateAppearances']} PA this season")
    if last.get("plateAppearances"):
        bits.append(f"{last.get('homeRuns') or 0} in {last['plateAppearances']} last" if bits else f"{last.get('homeRuns') or 0} HR in {last['plateAppearances']} PA last season")
    return ", ".join(bits) or "No MLB plate appearances in the last two seasons"


def hitter(model, p, slot, home, arm, park, wx, level, y):
    """One hitter tonight: his chance, and what moves it off an ordinary night."""
    b = M.bat(bat_seasons(p, y))
    if arm:
        ph, hits = M.pit(pit_seasons(arm, y)), M.side(p["bats"], arm["throws"])
        rate = model.rate(b, ph, hits, arm["throws"], park, wx, level)
    else:                                       # no starter named: an average right-hander
        ph, hits = dict(shr=0.0, sao=0.0, sso=0.0), M.side(p["bats"], "R")
        rate = model.rate(b, ph, hits, "R", park, wx, level)
    one, two, n = model.night(rate, slot, home)
    c, L = model.h["coef"], float(hits == "L")
    opp = float(hits != (arm or {}).get("throws", "R"))
    vs = c["shr"] * ph["shr"] + c["sao"] * ph["sao"] + c["sso"] * ph["sso"] + c["opp"] * opp + c["L"] * L + c["Lopp"] * L * opp
    where = c["pf"] * model.h["park"].get(park, [0, 0])[int(L)]
    plain = model.night(M.ex(M.lo(rate) - vs - where - wx), slot, home)[0]
    f = dict(bat=round(M.ex(b["hr"]) / M.LG_HR, 2), sp=round(math.exp(vs), 2), park=round(math.exp(where), 2), wx=round(math.exp(wx), 2))
    return one, two, n, f, plain


def price_row(row, o):
    """The books' side of a hitter's row, and what our number says about it."""
    row.update(price=o["price"], implied=o["implied"], books=o.get("books") or 0, fair=round(o["implied"] * MARGIN, 1))
    row["edge"] = round(row["prob"] - row["fair"], 1)
    pays = o["price"] / 100 if o["price"] > 0 else 100 / -o["price"]
    safe = (1 - HALFWAY) * row["prob"] + HALFWAY * row["fair"]
    row["_ev"] = safe / 100 * (1 + pays) - 1
    for k in ("best", "alt"):
        if o.get(k):
            row[k] = o[k]
    if o.get("open") and o["open"].get("price") not in (None, o["price"]):
        row["open"] = o["open"]                  # today's first price, when it has moved


def notes(games, rows, ks, umps):
    """The night in plain English. Every line is a number on the board."""
    out = []
    by = sorted((g for g in games if g["expHr"]), key=lambda g: -g["expHr"])
    if by:
        g = by[0]
        out.append(dict(icon="💣", tag="TONIGHT", game=f"{g['away']} @ {g['home']}", title=f"Most home runs expected: {g['away']} @ {g['home']}",
                        text=f"{g['expHr']:.1f} expected, against {g['lgHr']:.1f} in an average game."))
    for g in sorted(games, key=lambda g: -abs(g["weatherHr"] or 0)):
        w = g["weatherHr"] or 0
        if abs(w) >= 10 and not g["dome"]:
            out.append(dict(icon="☀️" if w > 0 else "🌬️", tag="WEATHER", game=f"{g['away']} @ {g['home']}",
                            title=f"The weather {'adds' if w > 0 else 'takes'} {abs(w)}% {'to' if w > 0 else 'off'} home runs in {g['away']} @ {g['home']}",
                            text=f"{g['temp']}° at first pitch, " + (f"wind {g['wind']} mph {g['windTxt']}." if g["wind"] >= 5 else "light wind.")))
    up = sorted((r for r in rows if r["prob"] >= 14), key=lambda r: -(r["prob"] - r["plain"]))[:4]
    for r in up:
        if r["prob"] - r["plain"] >= 2.5:
            why = [t for t, v in ((f"the matchup with {r['sp']}", r["f"]["sp"]), ("the park", r["f"]["park"]), ("the weather", r["f"]["wx"])) if v >= 1.05]
            out.append(dict(icon="📈", tag="BETTER THAN USUAL", game=r["game"], title=f"{r['player']}: {r['prob']:.1f}% tonight, {r['plain']:.1f}% on an ordinary night",
                            text=f"Helped by {' and '.join(why) if len(why) < 3 else ', '.join(why[:-1]) + ' and ' + why[-1]}." if why else ""))
    for k in sorted((k for k in ks if k["diff"] is not None), key=lambda k: -abs(k["diff"]))[:2]:
        if abs(k["diff"]) >= 1:
            out.append(dict(icon="🎯", tag="STRIKEOUTS", game=k["game"], title=f"{k['pitcher']}: we project {k['proj']}, the books' line is {k['line']}",
                            text="A projection, not a call. The books' strikeout lines have been closer than ours."))
    for u in umps:
        if u.get("n") and (abs(u["k"]) >= 2.5 or abs(u["bb"]) >= 6):
            out.append(dict(icon="⚖️", tag="UMPIRE", game=u["game"], title=f"{u['name']} behind the plate",
                            text=" and ".join(f"{w} {'up' if v > 0 else 'down'} {abs(v):.0f}%" for w, v in (("strikeouts", u["k"]), ("walks", u["bb"])) if abs(v) >= 1).capitalize()
                            + f" with him, against the average umpire, over {u['n']} games."))
    return out[:14]


# ------------------------------------------------------------------ main
def main():
    with open(SLATE) as f:
        slate = json.load(f)
    day, y = slate["date"], int(slate["date"][:4])
    props = json.load(open(PROPS)) if os.path.exists(PROPS) else {"games": []}
    # Today's prices only: when the odds step fails, props.json is the last feed
    # we have, often yesterday's.
    pg = [g for g in props.get("games", []) if str(g.get("commence", "")).startswith(day)]
    hr_px, k_px = {}, {}
    for g in pg:
        for o in g.get("hr", []):
            hr_px.setdefault((g["away"], g["home"], norm_name(o["player"])), o)
        for o in g.get("ks", []):
            k_px.setdefault((g["away"], g["home"], norm_name(o["player"])), o)

    model, games, rows, ks, umps = M.Model(), [], [], [], []
    lg_hr = model.h["season"]["all"][0] / max(1, model.h["season"]["games"])
    if slate.get("games"):
        posted, last = lineups(day)
        nine = {}
        for g in slate["games"]:
            for sd in ("away", "home"):
                nine[(g["gamePk"], sd)] = posted.get((g["gamePk"], sd)) or last.get(g[sd]) or []
        arms_ = {(g.get("pitchers") or {}).get(sd, {}).get("id") for g in slate["games"] for sd in ("away", "home")} - {None}
        bats = people([i for v in nine.values() for i, _ in v], "hitting")
        arms = people(arms_, "pitching")
        level = league_level(model, day)
        print(f"{len(posted)} lineups posted, {len(bats)} hitters, {len(arms)} starters, home run level {100 * (math.exp(level) - 1):+.0f}% on last season")

    for g in slate.get("games", []):
        away, home, label = g["away"], g["home"], f"{g['away']} @ {g['home']}"
        wx, exp, lineup = 0.0 if g.get("dome") else M.weather(g.get("hr")), 0.0, {}
        pit = {sd: (g.get("pitchers") or {}).get(sd) or {} for sd in ("away", "home")}
        ump = g.get("ump") or {}
        if ump.get("name"):
            umps.append(dict(ump, game=label, time=g["time"]))
        for sd, other in (("away", "home"), ("home", "away")):
            arm = arms.get(pit[other].get("id"))
            kr = []
            for slot, (pid, name) in enumerate(nine[(g["gamePk"], sd)], 1):
                p = bats.get(pid)
                if not p:
                    continue
                one, two, n, f, plain = hitter(model, p, slot, sd == "home", arm, home, wx, level, y)
                exp += n
                row = dict(player=p["name"] or name, id=pid, team=g[sd], opp=g[other], game=label, pk=g["gamePk"], order=slot,
                           prob=round(100 * one, 1), p2=round(100 * two, 1), plain=round(100 * plain, 1), f=f, hits=line_text(p, y),
                           sp=pit[other].get("name"), throws=(arm or {}).get("throws"), price=None, implied=None, books=0, fair=None, edge=None, value=False)
                o = hr_px.get((away, home, norm_name(row["player"])))
                if o and o.get("implied") is not None:
                    price_row(row, o)
                lineup.setdefault(g[sd], []).append(row)
                rows.append(row)
                kr.append((M.krate(bat_seasons(p, y)[:3], 60), M.side(p["bats"], (arm or {}).get("throws", "R"))))
            if arm and len(kr) >= 8:            # the starter this nine faces
                bf, mine = usual_bf(arm, y), M.krate(pit_seasons(arm, y)[:3], 100)
                proj = round(model.strikeouts(kr, mine, arm["throws"], bf, ump.get("name")), 1)
                o = k_px.get((away, home, norm_name(pit[other]["name"]))) or {}
                line = o.get("line")
                ks.append(dict(pitcher=pit[other]["name"], team=g[other], opp=g[sd], game=label, pk=g["gamePk"], proj=proj, bf=round(bf, 1),
                               kpct=round(100 * M.ex(mine + M.lo(M.LG_K)), 1), oppK=round(100 * M.ex(sum(x for x, _ in kr) / len(kr) + M.lo(M.LG_K)), 1),
                               umpK=ump.get("k"), line=line, over=o.get("over"), under=o.get("under"), diff=None if line is None else round(proj - line, 1),
                               **{k: o[k] for k in ("best", "open") if o.get(k)}))
        exp *= model.h["all"]
        games.append(dict(away=away, home=home, time=g.get("time"), gamePk=g["gamePk"], dome=bool(g.get("dome")), weatherHr=g.get("hr") or 0, weatherR=g.get("runs") or 0,
                          temp=g.get("temp"), wind=g.get("wind"), windTxt=WIND.get(g.get("windLabel"), ""),
                          total=g.get("total"), ump=ump.get("name"), spAway=pit["away"].get("name"), spHome=pit["home"].get("name"),
                          expHr=round(exp, 2), lgHr=round(lg_hr, 2), vsLg=round(100 * (exp / lg_hr - 1)) if exp else None,
                          luPosted={sd: (g["gamePk"], sd) in posted for sd in ("away", "home")}, lineup=lineup))

    rows.sort(key=lambda r: -r["prob"])
    flagged = sorted((r for r in rows if r.get("_ev", -1) >= 0 and r["books"] >= 3 and r["prob"] >= FLAG_FROM), key=lambda r: -r["_ev"])[:5]
    for r in flagged:
        r["value"] = True
    seen, top = set(), []
    for r in rows:                              # a doubleheader is one man, his better game
        if r["id"] not in seen:
            seen.add(r["id"])
            top.append(r)
    top = top[:20] + [r for r in flagged if r not in top[:20]]
    ks.sort(key=lambda k: (k["line"] is None, -k["proj"]))
    priced = sum(1 for r in rows if r["price"] is not None)
    if sum(len(g.get("hr", [])) for g in pg) >= 30 and rows and not priced:
        print("::warning::props join: home run prices on file but none matched a hitter — check names and dates")

    intel = notes(games, rows, ks, umps)
    for r in rows:
        r.pop("_ev", None)
    now = datetime.now(ET)
    note = slate.get("note") or "No MLB games today. The board returns with the next slate."
    payload = dict(generated=now.strftime("%Y-%m-%d %H:%M ET"), date=day, oddsGenerated=props.get("generated") if pg else None,
                   note=None if games else note, games=games, targets=top, kprops=ks, umps=umps, intel=intel,
                   test={k: model.d["test"][k] for k in ("since", "through", "n", "top1", "top10", "top20", "bins")}, kTest=model.k["test"])
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(payload, f, separators=(",", ":"))
    print(f"Wrote {OUT}: {len(rows)} hitters ({priced} priced), {len(flagged)} value flags, {len(ks)} starters, {len(games)} games")
    if not rows:
        return

    keep = ("player", "id", "team", "game", "pk", "prob", "price", "implied", "value", "f")
    started = any((g.get("sortTime") or 9999) <= now.hour * 100 + now.minute for g in slate["games"]) if day == now.strftime("%Y-%m-%d") else day < now.strftime("%Y-%m-%d")
    save_locked(os.path.join(PRED_DIR, f"{day.replace('-', '')}.json"),
                dict(d=day.replace("-", ""), m=MODEL, targets=[{k: t[k] for k in keep} for t in top],
                     kprops=[dict(pitcher=k["pitcher"], game=k["game"], pk=k["pk"], proj=k["proj"], line=k["line"]) for k in ks if k["line"] is not None],
                     games=[dict(pk=g["gamePk"], m=f"{g['away']}@{g['home']}", expHr=g["expHr"]) for g in games if g["expHr"]]),
                started, label="MLB archive")


if __name__ == "__main__":
    main()
