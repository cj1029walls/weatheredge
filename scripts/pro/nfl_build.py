#!/usr/bin/env python3
"""DFSRADAR PRO — NFL weekly board -> site/pro/nfl.json.

Builds the upcoming week's PRO slate: every game with its line, situational
edge block (refs, travel/rest, team weather identity, QB/kicker splits from
data/nfl/deep.json), plus PROP LEANS priced against The Odds API when player
prop markets are available.

Week selection: games in the next 10 days that haven't been played; if none
(offseason / early week), falls forward to the next scheduled week so the
board always shows the real upcoming slate with real posted lines.

Forecast weather (when kickoffs are inside the 16-day window) is read from
site/nfl/data.json — built by scripts/nfl/weekly_build.py in the same
workflow run — so this script never re-hits the weather API.

Lean rules (all display historical records, never guarantees):
  QB WIND   — forecast wind 15+ and QB's windy split shows real decay
              (ypg delta <= -8%, 5+ game sample)  -> pass yds UNDER lean
  KICKER    — forecast wind 15+ and kicker <=75% in wind (8+ att), or
              Denver altitude book, or cold-game decay -> kicking pts lean
  REF TOTAL — crew overPct >= 57 or <= 43 across 80+ games -> total lean
  SPOT      — WEST AT NIGHT (unders 64-43 since 2015), BODY CLOCK with a
              team-specific record, CROSS-COUNTRY
  COLD      — team scores 8%+ under its norm in sub-40 games (10+ sample)
              and kickoff forecast is sub-40 -> team total under lean

Odds API props (guarded — market keys can change; override with env
ODDS_NFL_PROP_MARKETS, default "player_pass_yds,player_kicking_points").
Each lean that matches a live prop line carries the posted line + price.

Grading: predictions archived to data/pro/nfl_predictions/{season}-w{week}.json
so the grader (built when Week 1 results exist) can score every lean publicly.

No third-party dependencies.
"""
import functools, json, os, re, sys, unicodedata
from archive import save_merged
import urllib.request
from datetime import datetime, timedelta, timezone

print = functools.partial(print, flush=True)

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
sys.path.insert(0, os.path.join(ROOT, "scripts", "nfl"))
import weekly_build as WB                      # build_edge, GAMES_URL, get_json, ET
import usage                                   # who had a role in his team's last game
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "odds"))
from prices import consensus_line, median_price, payout, valid   # noqa: E402
from stadiums import STADIUMS

DEEP = os.path.join(ROOT, "data", "nfl", "deep.json")
FREE_DATA = os.path.join(ROOT, "site", "nfl", "data.json")
OUT = os.path.join(ROOT, "site", "pro", "nfl.json")
ARCHIVE_DIR = os.path.join(ROOT, "data", "pro", "nfl_predictions")

PROP_MARKETS = os.environ.get("ODDS_NFL_PROP_MARKETS",
                              "player_pass_yds,player_rush_yds,player_receptions,"
                              "player_kicking_points,player_anytime_td")
EVENTS_URL = ("https://api.the-odds-api.com/v4/sports/americanfootball_nfl/events"
              "?apiKey={key}")
EVENT_ODDS_URL = ("https://api.the-odds-api.com/v4/sports/americanfootball_nfl/"
                  "events/{eid}/odds?apiKey={key}&regions=us&markets={mkts}"
                  "&oddsFormat=american")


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


# ---------------------------------------------------------------- leans
def build_leans(g, edge, wx):
    """wx = matching free-site game dict (forecast) or None (outside window)."""
    leans = []
    away, home = g["away"], g["home"]
    wind = wx.get("wind") if wx and not wx.get("dome") else None
    temp = wx.get("temp") if wx and not wx.get("dome") else None

    # REF total lean — crew tendency alone, no forecast needed
    ref = edge.get("ref")
    if ref and ref.get("n", 0) >= 80:
        if ref["overPct"] >= 57:
            leans.append(dict(k="REF TOTAL", side="OVER", game=f"{away}@{home}",
                who=ref["name"],
                why=f"{ref['overPct']}% overs across {ref['n']} games · {ref['ppg']} pts/gm ({ref['vslg']:+g} vs league)"))
        elif ref["overPct"] <= 43:
            leans.append(dict(k="REF TOTAL", side="UNDER", game=f"{away}@{home}",
                who=ref["name"],
                why=f"only {ref['overPct']}% overs across {ref['n']} games · {ref['ppg']} pts/gm ({ref['vslg']:+g} vs league)"))

    # SPOT leans from badges
    for b in edge.get("badges", []):
        if b["k"] == "WEST AT NIGHT":
            leans.append(dict(k="SPOT", side="UNDER", game=f"{away}@{home}",
                who=b["team"], why=f"{b['txt']} — {b.get('rec','')}"))
        elif b["k"] in ("BODY CLOCK", "CROSS-COUNTRY") and b.get("rec"):
            leans.append(dict(k="SPOT", side="WATCH", game=f"{away}@{home}",
                who=b["team"], why=f"{b['txt']} — {b.get('rec','')}"))

    # weather-dependent leans need a forecast
    if wind is not None and wind >= 15:
        for nm, q in (edge.get("qbs") or {}).items():
            s = q.get("windy")
            if s and s.get("g", 0) >= 5 and s.get("delta", 0) <= -8:
                leans.append(dict(k="QB WIND", side="UNDER", game=f"{away}@{home}",
                    who=f"{nm} ({q['team']})", prop="pass yds",
                    why=f"forecast {wind} mph · {s['ypg']} ypg in wind ({s['delta']}% vs {q['base']['ypg']} norm, {s['g']} gms)"))
        for nm, k in (edge.get("kickers") or {}).items():
            w = k.get("windy")
            if w and w.get("att", 0) >= 8 and w.get("pct", 100) <= 75:
                leans.append(dict(k="KICKER", side="UNDER", game=f"{away}@{home}",
                    who=f"{nm} ({k['team']})", prop="kicking pts",
                    why=f"forecast {wind} mph · {w['pct']}% in wind ({w['made']}/{w['att']}) vs {k['all']['pct']}% career"))

    if wind is not None and wind >= 15:
        # v6: run-script props — backs whose windy games show held/boosted output
        for nm, p in (edge.get("rbs") or {}).items():
            sw = p.get("windy")
            if sw and sw.get("g", 0) >= 4 and sw.get("delta", -99) >= 5:
                leans.append(dict(k="RB WIND", side="OVER", game=f"{away}@{home}",
                    who=f"{nm} ({p['team']})", prop="rush yds",
                    why=f"forecast {wind} mph — run-script spot · {sw['ypg']} rush ypg in wind ({sw['delta']:+d}% vs {p['base']['ypg']} norm, {sw['attG']} att/gm, {sw['g']} gms)"))
        for nm, p in (edge.get("wrs") or {}).items():
            sw = p.get("windy")
            if sw and sw.get("g", 0) >= 4 and sw.get("delta", 0) <= -10:
                leans.append(dict(k="WR WIND", side="UNDER", game=f"{away}@{home}",
                    who=f"{nm} ({p['team']})", prop="receptions",
                    why=f"forecast {wind} mph · {sw['recG']} rec/gm in wind ({sw['delta']}% vs {p['base']['recG']} norm, {sw['g']} gms)"))

    if temp is not None and temp < 40:
        # v6: cold-game workhorses
        for nm, p in (edge.get("rbs") or {}).items():
            sc = p.get("cold")
            if sc and sc.get("g", 0) >= 4 and sc.get("delta", -99) >= 5:
                leans.append(dict(k="RB COLD", side="OVER", game=f"{away}@{home}",
                    who=f"{nm} ({p['team']})", prop="rush yds",
                    why=f"forecast {temp}° — cold-script spot · {sc['ypg']} rush ypg in sub-40 games ({sc['delta']:+d}% vs {p['base']['ypg']} norm, {sc['g']} gms)"))
        for t in (away, home):
            w = (edge.get("teamWx") or {}).get(t)
            c = (w or {}).get("cold")
            if c and c.get("n", 0) >= 10 and c.get("delta", 0) <= -8:
                leans.append(dict(k="COLD", side="UNDER", game=f"{away}@{home}",
                    who=t, prop="team total",
                    why=f"forecast {temp}° · {c['ppg']} pts/gm in sub-40 games ({c['delta']}% vs {w['basePpg']} norm, {c['n']} gms)"))
        for nm, q in (edge.get("qbs") or {}).items():
            s = q.get("cold")
            if s and s.get("g", 0) >= 5 and s.get("delta", 0) <= -10:
                leans.append(dict(k="QB COLD", side="UNDER", game=f"{away}@{home}",
                    who=f"{nm} ({q['team']})", prop="pass yds",
                    why=f"forecast {temp}° · {s['ypg']} ypg in cold ({s['delta']}% vs {q['base']['ypg']} norm, {s['g']} gms)"))

    # Denver altitude book — visiting kicker history at altitude
    if home == "DEN":
        for nm, k in (edge.get("kickers") or {}).items():
            alt = k.get("altitude")
            if k.get("team") == away and alt and alt.get("att", 0) >= 6:
                edge_v = alt["pct"] - k["all"]["pct"]
                leans.append(dict(k="ALTITUDE", side="WATCH", game=f"{away}@{home}",
                    who=f"{nm} ({k['team']})", prop="kicking pts",
                    why=f"{alt['pct']}% at altitude ({alt['made']}/{alt['att']}) vs {k['all']['pct']}% career ({edge_v:+d}%) — ball flies ~5% farther in Denver"))
    return leans


# ---------------------------------------------------------------- odds props
MKT = {"pass yds": "player_pass_yds", "kicking pts": "player_kicking_points",
       "rush yds": "player_rush_yds", "receptions": "player_receptions"}


def props_needed(leans):
    """{"AWAY@HOME": {market, ...}}: only the markets attach_prices() can use."""
    need = {}
    for ln in leans:
        if not ln.get("who"):
            continue
        if MKT.get(ln.get("prop")):
            need.setdefault(ln["game"], set()).add(MKT[ln["prop"]])
        if ln.get("k") in ("RB WIND", "RB COLD"):
            need.setdefault(ln["game"], set()).add("player_anytime_td")
    return need


def fetch_props(week_rows, leans):
    """Live prop lines keyed by (game, market, last-name). Fully guarded —
    prop market keys drift; failure just means leans post without prices.

    Credits are charged per market returned per event call, so buy only the
    markets a lean on the board will actually show, only for games that have
    such a lean, only before kickoff and only once books post (<= 4 days out).
    It used to buy all five markets for every game every run (~30-80 credits
    a run) while almost every board had no priceable lean at all."""
    key = (os.environ.get("ODDS_API_KEY") or "").strip()
    if not key:
        print("props: no ODDS_API_KEY — leans post without live prices")
        return {}
    allowed = {m.strip() for m in PROP_MARKETS.split(",") if m.strip()}
    need = {g: m & allowed for g, m in props_needed(leans).items() if m & allowed}
    if not need:
        print("props: no lean on the board takes a player-prop price — 0 credits")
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
                    if oc.get("point") is None and mk.get("key") != "player_anytime_td":
                        continue
                    if mk.get("key") == "player_anytime_td" and oc.get("name") != "Yes":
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
        nm = norm_name(ln["who"].split("(")[0])
        rows = props.get((ln["game"], m, nm))
        if not rows:
            continue
        if len({r.get("who") for r in rows}) > 1:
            continue    # two players share this surname in this game (A.J. Brown /
                        # Amon-Ra St. Brown) — never post a blend of their lines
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
        # under, the lowest for an over, then the best price at that line
        cands = [r for r in pick if r.get("point") is not None and valid(r.get("price"))]
        if len(cands) > 1:
            sgn = 1 if side == "Under" else -1
            b = max(cands, key=lambda r: (sgn * r["point"], payout(r["price"])))
            ln["best"] = dict(line=b["point"], price=int(b["price"]), book=b.get("book"))
    # anytime-TD price shown as market context on RB run-script leans — the
    # books' number, never ours; we model the script, not TD probability
    for ln in leans:
        if ln.get("k") in ("RB WIND", "RB COLD") and ln.get("who"):
            nm = norm_name(ln["who"].split("(")[0])
            rows = props.get((ln["game"], "player_anytime_td", nm))
            if rows:
                atd = median_price([r.get("price") for r in rows])
                if atd is not None:
                    ln["atd"] = atd
    return leans


def plays(ln, rl, opened):
    """Is the player this call names expected to play?"""
    m = re.match(r"(.+?) \(([A-Z]{2,4})\)$", ln.get("who") or "")
    if not m or ln.get("prop") not in MKT:
        return True                      # a team or schedule spot, not a player
    if ln.get("line") is not None:
        return True
    if (ln["game"], MKT[ln["prop"]]) in opened:
        return False
    return usage.active(rl, m.group(2), m.group(1), ln["prop"]) is not False


# ---------------------------------------------------------------- main
def main():
    deep = json.load(open(DEEP)) if os.path.exists(DEEP) else {}
    print(f"deep layer: {len(deep.get('refs', {}))} refs · "
          f"{len(deep.get('qbs', {}))} QBs · {len(deep.get('kickers', {}))} kickers")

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
                       season=None, week=None, games=[], leans=[],
                       note="No upcoming NFL games on the schedule."),
                  open(OUT, "w"))
        print("no upcoming games — wrote empty board")
        return

    games, all_leans = [], []
    for r in rows:
        away = WB.TEAM_FIX.get(r["away_team"], r["away_team"]) if hasattr(WB, "TEAM_FIX") else r["away_team"]
        home = WB.TEAM_FIX.get(r["home_team"], r["home_team"]) if hasattr(WB, "TEAM_FIX") else r["home_team"]
        edge = WB.build_edge(r, away, home, deep)
        wx = free.get((away, home))
        g = dict(
            away=away, home=home, date=r.get("gameday"), time=fmt_time(r),
            day=datetime.strptime(r["gameday"], "%Y-%m-%d").strftime("%a"),
            stadium=((r.get("stadium") or "") if (r.get("location") or "Home") != "Home"
                     else (STADIUMS.get(home) or {}).get("name", r.get("stadium", ""))),
            neutral=(r.get("location") or "Home") != "Home", stage=WB.STAGE.get(r.get("game_type")),
            spread=spread_txt(r, away, home),
            total=(float(r["total_line"]) if (r.get("total_line") or "").strip() else None),
            roof=r.get("roof"), edge=edge,
            wx=(dict(temp=wx["temp"], wind=wx["wind"], sky=wx.get("sky"),
                     dome=wx.get("dome", False)) if wx else None))
        leans = build_leans(g, edge, wx)
        g["leans"] = leans
        all_leans.extend(leans)
        games.append(g)

    props = fetch_props(games, all_leans)
    attach_prices(all_leans, props)

    # Name only players who are playing (scripts/nfl/usage.py): a posted line
    # settles it; a market the books have opened without him settles it the
    # other way; before that, he needs a real role in his team's last game.
    rl = usage.roles(season, before_week=week)
    opened = {(gm, mk) for gm, mk, _ in props}
    out_ = [ln for ln in all_leans if not plays(ln, rl, opened)]
    if out_:
        print(f"usage: {len(out_)} call(s) left off — no role: "
              + ", ".join(sorted({ln["who"] for ln in out_})))
    gone = {id(ln) for ln in out_}
    all_leans = [ln for ln in all_leans if id(ln) not in gone]
    for g in games:
        g["leans"] = [ln for ln in g["leans"] if id(ln) not in gone]
        lined = {ln["who"].split(" (")[0] for ln in g["leans"] if ln.get("line") is not None}
        keep = {w: {nm: p for nm, p in ((g["edge"] or {}).get(w) or {}).items() if nm in lined}
                for w in ("qbs", "rbs", "wrs", "kickers")}
        usage.trim_edge(g["edge"], rl)
        for w, extra in keep.items():
            if extra:
                g["edge"][w].update(extra)

    fc_missing = sum(1 for g in games if g["wx"] is None)
    notes = []
    if fc_missing:
        notes.append(f"Weather leans activate when kickoffs enter the 16-day "
                     f"forecast window ({fc_missing} of {len(games)} games still outside it).")

    out = dict(
        updated=datetime.now(WB.ET).strftime("%Y-%m-%d %H:%M ET"),
        season=season, week=week, games=games, leans=all_leans,
        note=" ".join(notes))
    json.dump(out, open(OUT, "w"))
    print(f"wrote {OUT}: {len(games)} games · {len(all_leans)} leans")

    # archive for public grading
    os.makedirs(ARCHIVE_DIR, exist_ok=True)
    arc = os.path.join(ARCHIVE_DIR, f"{season}-w{week}.json")
    # The weekly slate shrinks as games are played (load_week keeps only
    # unplayed rows), so a straight rewrite would delete Sunday's leans on
    # Monday and leave the grader a Monday-night-only week. Merge instead.
    save_merged(arc, dict(built=out["updated"], season=season, week=week,
                          leans=all_leans,
                          games=[dict(away=g["away"], home=g["home"], date=g["date"],
                                      spread=g["spread"], total=g["total"])
                                 for g in games]),
                key_fields=("game", "k", "who", "prop"), label="NFL archive",
                started={f"{g['away']}@{g['home']}" for g in games if kicked_off(g)})
    print(f"archived predictions -> {arc}")


if __name__ == "__main__":
    main()
