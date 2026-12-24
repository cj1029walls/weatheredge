#!/usr/bin/env python3
"""DFSRADAR PRO — NFL weekly board -> site/pro/nfl.json.

Every number here is ours against the books', in games where the weather is
strong enough to change one:

  TOTAL   the game total, UNDER, when we count on 12+ mph at kickoff
  PASS    each starting quarterback's passing yards
  REC     each team's leading receiver, receiving yards
  KICK    each kicker's points

Our number for a player is his recent form times what this weather has done to
everyone at his position (scripts/nfl/ourline.py, where both are tested). The
weather is the forecast less its usual miss (wx.expect): strong wind mostly
comes in lighter than forecast. It becomes a call -- always an under -- only
when the books' line still sits above our number by more than our own margin of
error; otherwise the row says the books have already priced it in.

Calls post inside three days of kickoff, at the line and price then on the
board, and that is the line they are graded at, whatever happens to it later. A
posted call that today's forecast or line would not make stays up, and says so.

What used to be here and is not any more (Dec 23, 2026): calls from a player's
or a team's own record in wind or cold, backs to go over in bad weather, and
travel spots. None of them held up when past seasons were replayed.

Forecasts and totals come from site/nfl/data.json, built just before this in
the same workflow; player lines from The Odds API. Every call is archived in
data/pro/nfl_predictions/{season}-w{week}.json and graded by nfl_grade.py.

No third-party dependencies.
"""
import functools, json, os, re, sys, unicodedata
from archive import save_merged
from nfl_grade import bet, letters
import urllib.request
from datetime import datetime, timedelta, timezone

print = functools.partial(print, flush=True)

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
sys.path.insert(0, os.path.join(ROOT, "scripts", "nfl"))
import weekly_build as WB                      # GAMES_URL, get_json, ET, stage names
import ourline                                 # our number for a player, and what it rests on
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "odds"))
from prices import consensus_line, median_price, payout, valid   # noqa: E402
from stadiums import STADIUMS

FREE_DATA = os.path.join(ROOT, "site", "nfl", "data.json")
OUT = os.path.join(ROOT, "site", "pro", "nfl.json")
ARCHIVE_DIR = os.path.join(ROOT, "data", "pro", "nfl_predictions")

PROP_MARKETS = os.environ.get("ODDS_NFL_PROP_MARKETS",
                              "player_pass_yds,player_reception_yds,player_kicking_points")
EVENTS_URL = ("https://api.the-odds-api.com/v4/sports/americanfootball_nfl/events"
              "?apiKey={key}")
EVENT_ODDS_URL = ("https://api.the-odds-api.com/v4/sports/americanfootball_nfl/"
                  "events/{eid}/odds?apiKey={key}&regions=us&markets={mkts}"
                  "&oddsFormat=american")

MODEL = 2                # stamped on every call; the record counts it apart from the old rules
CALL_DAYS = 3            # how many days ahead of kickoff calls start to post
WIND_TOTAL = 12          # mph at kickoff that has beaten closing totals
MIN_FX = -6              # percent off a player's normal day before his prop is worth a look
# kind -> prop wording, books' market, how far above our number (percent) the line must sit
PROPS = {"PASS": ("pass", "pass yds", "player_pass_yds", 3),
         "REC": ("rec", "rec yds", "player_reception_yds", 10),
         "KICK": ("kick", "kicking pts", "player_kicking_points", 8)}


# ---------------------------------------------------------------- schedule
def load_week():
    """All rows for the target week: next-10-day games, else next scheduled week."""
    raw = urllib.request.urlopen(
        urllib.request.Request(WB.GAMES_URL, headers={"User-Agent": "dfsradar-build/1.0"}),
        timeout=90).read()
    import csv, io
    rows = list(csv.DictReader(io.TextIOWrapper(io.BytesIO(raw), encoding="utf-8")))
    today = datetime.now(WB.ET).date()

    def gdate(r):
        try:
            return datetime.strptime(r.get("gameday") or "", "%Y-%m-%d").date()
        except ValueError:
            return None

    future = [r for r in rows if not r.get("home_score")
              and (d := gdate(r)) and d >= today]
    if not future:
        return [], None, None
    near = [r for r in future if gdate(r) <= today + timedelta(days=10)]
    pool = near or future
    # lock to a single (season, week): the earliest one in the pool
    first = min(pool, key=gdate)
    season, week = first.get("season"), first.get("week")
    wk = [r for r in future if r.get("season") == season and r.get("week") == week]
    wk.sort(key=lambda r: (r.get("gameday"), r.get("gametime")))
    print(f"target: season {season} week {week} — {len(wk)} games")
    return wk, season, week


# ---------------------------------------------------------------- helpers
def norm_name(s):
    """'S.Darnold' / 'Sam Darnold' -> 'darnold' (last name, ascii, lower)."""
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode()
    s = re.sub(r"[^A-Za-z. ]", "", s).strip()
    # suffixes dropped: "Marvin Harrison Jr." used to key as "" and never price
    parts = [p for p in re.split(r"[. ]+", s)
             if p and p.lower() not in ("jr", "sr", "ii", "iii", "iv")]
    return parts[-1].lower() if parts else ""


def fmt_time(r):
    t = (r.get("gametime") or "").strip()
    if not t:
        return "TBD"
    try:
        hh, mm = t.split(":")
        h = int(hh)
        ap = "AM" if h < 12 else "PM"
        h12 = h % 12 or 12
        return f"{h12}:{mm} {ap} ET"
    except ValueError:
        return t


def kicked_off(g, now=None):
    """True once a board game's scheduled kickoff (ET) has passed."""
    try:
        t = datetime.strptime(f"{g['date']} {g['time'].replace(' ET', '')}", "%Y-%m-%d %I:%M %p")
    except (KeyError, TypeError, ValueError):
        return False
    return (now or datetime.now(WB.ET)) >= t.replace(tzinfo=WB.ET)


def spread_txt(r, away, home):
    s = r.get("spread_line")
    try:
        v = float(s)
    except (TypeError, ValueError):
        return None
    # nflverse: positive spread_line = home favored
    if v > 0:
        return f"{home} -{v:g}"
    if v < 0:
        return f"{away} -{-v:g}"
    return "PK"


# ---------------------------------------------------------------- the numbers
def weather_txt(wx):
    """The forecast as the free page shows it."""
    bits = [f"{wx['wind']} mph wind" + (f" gusting to {wx['gust']}" if (wx.get("gust") or 0) >= wx["wind"] + 8 else ""),
            f"{wx['temp']}°"]
    wet = (wx.get("delay") or {}).get("pct") or 0
    if wet >= 30:
        bits.append(f"{wet}% chance of {dict(snow='snow', mix='rain or snow').get(wx.get('wet'), 'rain')}")
    return ", ".join(bits)


def surname(name):
    parts = [p for p in name.split() if p.lower().strip(".") not in ("jr", "sr", "ii", "iii", "iv", "v")]
    return parts[-1] if len(parts) > 1 else name


def game_rows(g, wx, nums, people):
    """Everything this game's weather is strong enough to change, before prices."""
    fx, x = (wx or {}).get("fx"), (wx or {}).get("expect")        # x: the forecast, less its usual miss
    if not fx or not x or wx.get("dome"):
        return []
    key, out, day = f"{g['away']}@{g['home']}", [], (wx["temp"], x["wind"], x["rain"], x["snow"])
    if x["wind"] >= WIND_TOTAL:
        t = nums.d["total"]
        out.append(dict(m=MODEL, k="TOTAL", side="UNDER", game=key, who="Game total", prop="game total",
                        factor="Wind", fx=fx.get("pts"), line=wx.get("total"), price=wx.get("underPx"),
                        why=(f"The forecast is {weather_txt(wx)}, which has usually meant about {x['wind']:.0f} mph "
                             f"at kickoff. Since {t['since']}, games with 12 mph or more have "
                             f"finished under their closing total {t['w']} times in {t['n']} "
                             f"({100 * t['w'] / t['n']:.0f}%), {-t['miss']:.1f} points under on average.")))
    for team in (g["away"], g["home"]):
        for k, (kind, prop, _, _) in PROPS.items():
            e = fx.get(kind)
            men = (people.get(team) or {}).get(kind) or []
            if e is None or e > MIN_FX or not men:
                continue
            name, form, n = men[0]
            ours = nums.ours(kind, form, *day)
            what = {"pass": "passing yards", "rec": "receiving yards", "kick": "kicking points"}[kind]
            out.append(dict(m=MODEL, k=k, side="UNDER", game=key, who=f"{name} ({team})", prop=prop,
                            factor=nums.main(kind, *day), fx=e, n=min(n, 20),
                            form=round(form, 1), ours=round(ours, 1) if kind == "kick" else round(ours),
                            why=(f"{surname(name)} has averaged {form:.{1 if kind == 'kick' else 0}f} {what} lately. "
                                 f"A forecast like this ({weather_txt(wx)}) has taken about {-e}% off that for "
                                 f"{'kickers' if kind == 'kick' else 'passers' if kind == 'pass' else 'receivers'} across the league.")))
    return out


def since(call, wx, today):
    """Why a posted call would not go up now, or "" if it would. `today`: the row
    today's forecast and line make for him, or {} if they make none."""
    wx, k = wx or {}, call["k"]
    e = (wx.get("fx") or {}).get(PROPS[k][0]) if k in PROPS else None
    if today.get("status") == "pass":
        txt = f"On today's forecast our number is {today['ours']}, about where the books are"
    elif wx.get("dome"):
        txt = "The roof is closed for this one now"
    elif k == "TOTAL" and wx.get("expect") and wx["expect"]["wind"] < WIND_TOTAL:
        txt = f"The forecast is {wx['wind']} mph now, less than a new call needs"
    elif e is not None and e > MIN_FX:
        txt = f"Today's forecast takes {f'about {-e}%' if e < 0 else 'nothing'} off, less than a new call needs"
    else:
        return ""
    return f" {txt}. The call stands as posted."


def decide(row, days):
    """call, or why not: 'early' (forecast too far out), 'wait' (no line yet),
    'pass' (the books are already at or near our number)."""
    if days > CALL_DAYS:
        return "early"
    if row.get("line") is None:
        return "wait"
    if row["k"] == "TOTAL":
        return "call"
    row["gap"] = round(100 * (row["line"] / row["ours"] - 1), 1)
    return "call" if row["gap"] >= PROPS[row["k"]][3] else "pass"


# ---------------------------------------------------------------- odds props
MKT = {v[1]: v[2] for v in PROPS.values()}


def props_needed(rows):
    """{"AWAY@HOME": {market, ...}}: only the markets a row on the board uses."""
    need = {}
    for r in rows:
        if MKT.get(r.get("prop")):
            need.setdefault(r["game"], set()).add(MKT[r["prop"]])
    return need


def fetch_props(week_rows, leans):
    """Live prop lines keyed by (game, market, last-name). Fully guarded —
    prop market keys drift; failure just means leans post without prices.

    Credits are charged per market returned per event call, so buy only the
    markets a row on the board will show, only for games that have one, only
    before kickoff and only once books post (<= 4 days out)."""
    key = (os.environ.get("ODDS_API_KEY") or "").strip()
    if not key:
        print("props: no ODDS_API_KEY — leans post without live prices")
        return {}
    allowed = {m.strip() for m in PROP_MARKETS.split(",") if m.strip()}
    need = {g: m & allowed for g, m in props_needed(leans).items() if m & allowed}
    if not need:
        print("props: no player row on the board takes a price — 0 credits")
        return {}
    now = datetime.now(timezone.utc)
    out = {}
    try:
        events = WB.get_json(EVENTS_URL.format(key=key), tries=2)
    except Exception as e:
        print(f"props: events endpoint unavailable ({e})")
        return {}
    used = 0
    for ev in events:
        a = WB.ODDS_TEAM_NAMES.get(ev.get("away_team"))
        h = WB.ODDS_TEAM_NAMES.get(ev.get("home_team"))
        mkts = need.get(f"{a}@{h}")
        if not a or not h or not mkts:
            continue
        try:
            t = datetime.fromisoformat(ev["commence_time"].replace("Z", "+00:00"))
        except (KeyError, TypeError, ValueError):
            continue
        if not (now + timedelta(minutes=5) < t <= now + timedelta(days=4)):
            continue     # under way (in-play lines) or props not posted yet
        if used >= 16:   # credit guard — one call per game max
            break
        try:
            data = WB.get_json(EVENT_ODDS_URL.format(
                eid=ev["id"], key=key, mkts=",".join(sorted(mkts))), tries=1)
            used += 1
        except Exception as e:
            print(f"props: {a}@{h} skipped ({e})")
            continue
        for bk in data.get("bookmakers", []):
            for mk in bk.get("markets", []):
                for oc in mk.get("outcomes", []):
                    if oc.get("point") is None:
                        continue
                    kk = (f"{a}@{h}", mk.get("key"), norm_name(oc.get("description") or ""))
                    out.setdefault(kk, []).append(
                        dict(side=oc.get("name"), point=oc.get("point"), price=oc.get("price"),
                             who=oc.get("description"), book=bk.get("title") or bk.get("key")))
    print(f"props: priced {len(out)} (game, market, player) combos from {used} events")
    return out


def attach_prices(leans, props):
    for ln in leans:
        m = MKT.get(ln.get("prop"))
        if not m or not ln.get("who"):
            continue
        name = ln["who"].split("(")[0]
        # his own line or none: a surname is not enough (Elijah Moore once went up
        # at DJ Moore's number), and two who share an initial need the full name
        rows = [r for r in props.get((ln["game"], m, norm_name(name))) or []
                if letters(r.get("who"))[:1] == letters(name)[:1]]
        if len({letters(r.get("who")) for r in rows}) > 1:
            rows = [r for r in rows if letters(r.get("who")) == letters(name)]
        if not rows:
            continue
        side = "Under" if ln["side"] == "UNDER" else "Over"
        pick = [r for r in rows if r["side"] == side] or rows
        # the line most books hang, priced from those books only, in
        # probability space — a raw median of American prices across -100/+100
        # isn't a price (it posted a "0" receptions price)
        line = consensus_line([r["point"] for r in pick])
        at = [r for r in pick if r["point"] == line] or pick
        ln["line"] = line
        med = median_price([r.get("price") for r in at])
        if med is not None:
            ln["price"] = med
        ln["books"] = len(at)
        # the best number on the board for this side: the highest line for an
        # under, the lowest for an over, then the best price at that line. A
        # book's far-off alternate at a steep price is not a better number.
        cands = [r for r in pick if r.get("point") is not None and valid(r.get("price"))
                 and abs(r["point"] - line) <= max(1, 0.06 * line) and payout(r["price"]) >= 0.65]
        if len(cands) > 1:
            sgn = 1 if side == "Under" else -1
            b = max(cands, key=lambda r: (sgn * r["point"], payout(r["price"])))
            ln["best"] = dict(line=b["point"], price=int(b["price"]), book=b.get("book"))
    return leans


# ---------------------------------------------------------------- main
def main():
    try:
        nums = ourline.Numbers()
    except Exception as e:
        sys.exit(f"data/nfl/effects.json unreadable ({type(e).__name__}) — run scripts/nfl/ourline.py")
    free = {}
    if os.path.exists(FREE_DATA):
        try:
            fd = json.load(open(FREE_DATA))
            free = {(g["away"], g["home"]): g for g in fd.get("games", [])}
        except Exception as e:
            print(f"free data.json unreadable ({e}) — no forecasts")
    print(f"forecast games available: {len(free)}")

    rows, season, week = load_week()
    if not rows:
        json.dump(dict(updated=datetime.now(WB.ET).strftime("%Y-%m-%d %H:%M ET"),
                       season=None, week=None, games=[], leans=[], watch=[],
                       note="No upcoming NFL games on the schedule."),
                  open(OUT, "w"))
        print("no upcoming games — wrote empty board")
        return

    now = datetime.now(WB.ET)
    games, cand = [], []
    people = ourline.players(season, week)
    print(f"form on file for {len(people)} teams")
    for r in rows:
        away, home = r["away_team"], r["home_team"]
        wx = free.get((away, home))
        g = dict(
            away=away, home=home, date=r.get("gameday"), time=fmt_time(r),
            day=datetime.strptime(r["gameday"], "%Y-%m-%d").strftime("%a"),
            stadium=((r.get("stadium") or "") if (r.get("location") or "Home") != "Home"
                     else (STADIUMS.get(home) or {}).get("name", r.get("stadium", ""))),
            neutral=(r.get("location") or "Home") != "Home", stage=WB.STAGE.get(r.get("game_type")),
            spread=spread_txt(r, away, home),
            total=(float(r["total_line"]) if (r.get("total_line") or "").strip() else None),
            roof=r.get("roof"),
            wx=(dict(temp=wx["temp"], wind=wx["wind"], gust=wx.get("gust"), sky=wx.get("sky"),
                     dome=wx.get("dome", False), fx=wx.get("fx")) if wx else None))
        games.append(g)
        if not kicked_off(g, now):
            cand += game_rows(g, wx, nums, people)

    attach_prices(cand, fetch_props(games, cand))
    kick = {f"{g['away']}@{g['home']}": datetime.strptime(g["date"], "%Y-%m-%d").replace(tzinfo=WB.ET) for g in games}
    calls, watch = [], []
    for c in cand:
        c["status"] = decide(c, (kick[c["game"]].date() - now.date()).days)
        (calls if c["status"] == "call" else watch).append(c)

    def with_now(p, c):
        """A posted call, plus the books' line today when it has moved."""
        moved = c.get("line") is not None and (p.get("line"), p.get("price")) != (c["line"], c.get("price"))
        return dict(p, now=dict(line=c["line"], price=c.get("price"))) if moved else p

    # A call never comes down and never changes its line once it is posted
    arc = os.path.join(ARCHIVE_DIR, f"{season}-w{week}.json")
    try:
        prior = json.load(open(arc)).get("leans") or []
    except (OSError, ValueError):
        prior = []
    posted = {(p["game"], p["k"], p["who"]): p for p in prior if p.get("m") == MODEL}
    board = []
    for c in calls:
        p = posted.pop((c["game"], c["k"], c["who"]), None)
        if p:
            c = dict(with_now(p, c), best=c.get("best"))
        board.append(c)
    # ... but until kickoff the board says so when we would not make it now
    today = {(w["game"], w["k"], w["who"]): w for w in watch}
    to_play = {f"{g['away']}@{g['home']}" for g in games if not kicked_off(g, now)}
    for key, p in posted.items():
        w = today.get(key, {})
        note = since(p, free.get(tuple(p["game"].split("@"))), w) if p["game"] in to_play else ""
        board.append(dict(with_now(p, w), gone=bool(note), why=(p.get("why") or "") + note))
    watch = [w for w in watch if (w["game"], w["k"], w["who"]) not in posted]
    # what went up this week under the old rules, unless it is also on the board now
    now_up = {bet(c) for c in board}
    old = [{k: p.get(k) for k in ("game", "who", "side", "prop", "line", "price")}
           for p in prior if p.get("m") != MODEL and p.get("side") in ("OVER", "UNDER") and bet(p) not in now_up]

    out = dict(updated=now.strftime("%Y-%m-%d %H:%M ET"), season=season, week=week,
               games=games, leans=board, watch=watch, earlier=old,
               test={k: nums.d[k]["test"] for k in ("pass", "rec", "kick")} | {"total": nums.d["total"]},
               callDays=CALL_DAYS, windTotal=WIND_TOTAL)
    json.dump(out, open(OUT, "w"))
    print(f"wrote {OUT}: {len(games)} games · {len(board)} call(s) · {len(watch)} number(s) without one"
          + (f" · {len(old)} posted under the old rules" if old else ""))

    os.makedirs(ARCHIVE_DIR, exist_ok=True)
    # The weekly slate shrinks as games are played (load_week keeps only
    # unplayed rows), so a straight rewrite would delete Sunday's calls on
    # Monday and leave the grader a Monday-night-only week. Merge instead.
    save_merged(arc, dict(built=out["updated"], season=season, week=week, leans=calls,
                          games=[dict(away=g["away"], home=g["home"], date=g["date"],
                                      spread=g["spread"], total=g["total"])
                                 for g in games]),
                key_fields=("game", "k", "who", "prop"), label="NFL archive",
                started={f"{g['away']}@{g['home']}" for g in games if kicked_off(g)})
    print(f"archived predictions -> {arc}")


if __name__ == "__main__":
    main()
