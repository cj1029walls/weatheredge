#!/usr/bin/env python3
"""Who actually had a role in his team's last game.

The weather splits in data/nfl/deep.json carry every player with enough
history, whoever he plays for now and whether or not he is playing. In Weeks
1-15 of 2026, 20 of the 50 player calls on the PRO board at kickoff named
someone with no role that week (a backup, an injured starter, a man on the
practice squad). The boards now ask two things:

  * did he have a real role in his team's most recent game? (this file)
  * have the books posted a line for him? (scripts/pro/nfl_build.py) -- books
    do not post one for a player who is out, and they do post one for a
    starter coming back, so a posted line beats last week's box score.

Source: nflverse weekly player stats, the same file the grader uses.
"""
import csv, gzip, os, re, tempfile, urllib.request

URL = ("https://github.com/nflverse/nflverse-data/releases/download/"
       "stats_player/stats_player_week_{season}.csv.gz")
MIN = dict(rush=3, rec=1, kick=1)
_CACHE = {}


def _key(name):
    """'M.Harrison Jr.' -> 'm.harrison' -- the play-by-play spelling, bare."""
    n = re.sub(r"\s+(jr|sr|ii|iii|iv|v)\.?$", "", (name or "").strip(), flags=re.I)
    return re.sub(r"[^a-z.]", "", n.lower())


def _rows(season):
    path = os.path.join(os.environ.get("RUNNER_TEMP") or tempfile.gettempdir(),
                        f"stats_player_week_{season}.csv.gz")
    if not os.path.exists(path):
        req = urllib.request.Request(URL.format(season=season),
                                     headers={"User-Agent": "dfsradar-build/1.0"})
        with urllib.request.urlopen(req, timeout=120) as r:
            data = r.read()
        with open(path + ".part", "wb") as f:
            f.write(data)
        os.replace(path + ".part", path)
    with gzip.open(path, "rt", encoding="utf-8", errors="replace") as f:
        return list(csv.DictReader(f))


def _num(r, col):
    try:
        return float(r.get(col) or 0)
    except (TypeError, ValueError):
        return 0.0


def roles(season, before_week=None, rows=None):
    """{team: {"week": n, "pass"|"rush"|"rec"|"kick": {name keys}}} from each
    team's latest game this season, or {} when the feed can't be read (the
    boards then show everyone, as before)."""
    ck = (str(season), before_week)
    if rows is None and ck in _CACHE:
        return _CACHE[ck]
    try:
        src = rows if rows is not None else _rows(season)
    except Exception as e:
        print(f"usage: player stats unavailable ({type(e).__name__}) — boards not filtered")
        return {}
    last = {}
    for r in src:
        try:
            wk = int(r.get("week") or 0)
        except ValueError:
            continue
        if not wk or (before_week and wk >= int(before_week)):
            continue
        t = (r.get("team") or r.get("recent_team") or "").upper()
        if t and wk >= last.get(t, (0,))[0]:
            if wk > last.get(t, (0,))[0]:
                last[t] = (wk, [])
            last[t][1].append(r)
    out = {}
    for t, (wk, rs) in last.items():
        e = out[t] = dict(week=wk, **{"pass": set(), "rush": set(), "rec": set(), "kick": set()})
        top = max(rs, key=lambda r: _num(r, "attempts"))
        for r in rs:
            k = _key(r.get("player_name") or "")
            if not k:
                continue
            if _num(r, "attempts") >= 10 or (r is top and _num(r, "attempts") > 0):
                e["pass"].add(k)
            if _num(r, "carries") >= MIN["rush"]:
                e["rush"].add(k)
            if _num(r, "targets") >= MIN["rec"]:
                e["rec"].add(k)
            if _num(r, "fg_att") + _num(r, "pat_att") >= MIN["kick"]:
                e["kick"].add(k)
    if rows is None:
        _CACHE[ck] = out
        print(f"usage: last-game roles for {len(out)} teams")
    return out


ROLE_OF = {"qbs": "pass", "rbs": "rush", "wrs": "rec", "kickers": "kick",
           "pass yds": "pass", "rush yds": "rush", "receptions": "rec", "kicking pts": "kick"}


def active(rl, team, name, what):
    """True/False, or None when we have nothing to judge by (week 1, no feed)."""
    t = rl.get((team or "").upper())
    if not t or what not in ROLE_OF:
        return None
    return _key(name) in t[ROLE_OF[what]]


def trim_edge(edge, rl):
    """Drop players without a role from one game's split tables, in place."""
    if not edge or not rl:
        return edge
    for what in ("qbs", "rbs", "wrs", "kickers"):
        edge[what] = {nm: p for nm, p in (edge.get(what) or {}).items()
                      if active(rl, p.get("team"), nm, what) is not False}
    return edge
