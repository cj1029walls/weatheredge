#!/usr/bin/env python3
"""DFSRADAR PRO — CFB Trench Edge grading.

Grades every archived weekly board (data/pro/cfb_predictions/<season>-w<week>.json)
against actual rushing box scores from CFBD once a week's games complete.

Grading is exactly the claim the board makes — rushing output, nothing else:
  * a TARGET (STACKED RUSH / RUSH EDGE) hits when the flagged team's YPC beats
    that week's FBS median YPC
  * a RUSH FADE hits when the flagged team's YPC lands below the median
The weekly-median benchmark is self-normalizing: a league-wide sloppy week
can't fake wins or losses. A week with fewer than ten games (Army-Navy week)
has no meaningful median of its own, so it is graded against the median of the
season's weekly medians. Actual att/yds/ypc are stored with every lean.
Bowls and the playoff are one long week (99) against that same season median,
graded a few at a time as games finish.

Outputs:
  data/pro/cfb_results.json     (committed — full graded history)
  site/pro/cfb_record.json      (deployed — summary + weekly detail for the page)

Runs in the CFB weekly workflow before the board build. CFBD is only asked for
a week's box scores once the cached schedule says every game of that week has
finished (it used to be asked every day, Monday through Saturday, for a week
that had not been played). No third-party deps.
"""
import functools, json, os, re, statistics, sys
from datetime import datetime, timedelta, timezone

print = functools.partial(print, flush=True)

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
sys.path.insert(0, os.path.join(ROOT, "scripts", "cfb"))
import cfbd_cache as cfbd       # noqa: E402
ARCH = os.path.join(ROOT, "data", "pro", "cfb_predictions")
RESULTS = os.path.join(ROOT, "data", "pro", "cfb_results.json")
RECORD = os.path.join(ROOT, "site", "pro", "cfb_record.json")
BOWLS = 99


def gv(d, *names):
    for n in names:
        if n in d and d[n] is not None:
            return d[n]
    return None


def week_final(season, week):
    """True once every FBS game of the week kicked off 5+ hours ago, per the
    schedule the slate build cached this run; None if that is unknown."""
    games = cfbd.peek("/games", year=season, seasonType="regular")
    starts = []
    for g in games or []:
        if gv(g, "week") != week:
            continue
        try:
            starts.append(datetime.fromisoformat(
                (gv(g, "startDate", "start_date") or "").replace("Z", "+00:00")))
        except ValueError:
            continue
    if not starts:
        return None
    return max(starts) <= datetime.now(timezone.utc) - timedelta(hours=5)


def carries(t):
    """{att, yds, ypc} from one team's box score, or None."""
    stats = {gv(x, "category"): gv(x, "stat") for x in gv(t, "stats") or []}
    try:
        att, yds = float(stats.get("rushingAttempts")), float(stats.get("rushingYards"))
    except (TypeError, ValueError):
        return None
    return dict(att=int(att), yds=int(yds), ypc=round(yds / att, 2)) if att >= 10 else None


def week_rushing(season, week, final=None):
    """{team: {att, yds, ypc}} from the week's box scores; {} if not ready,
    None if CFBD could not be reached."""
    out = {}
    try:
        # A finished week's box scores are final: cache them for days. If we
        # cannot tell it is finished, never reuse a possibly partial copy.
        rows = cfbd.get("/games/teams", ttl=(3 * cfbd.DAY if final else 0),
                        year=season, week=week, seasonType="regular")
    except cfbd.Unavailable as e:
        print(f"  box scores unavailable ({e})")
        print(f"::warning title=CFB grading skipped::{e.why}")
        return None
    for g in rows:
        for t in (gv(g, "teams") or []):
            name, act = gv(t, "school", "team"), carries(t)
            if name and act:
                out[name] = act
    return out


def grade_week(pred, rush, med=None):
    """Pure grading of one archived board against a week's rushing actuals."""
    if med is None:
        med = statistics.median(v["ypc"] for v in rush.values())
    graded = []
    for l in pred.get("leans", []):
        act = rush.get(l["who"])
        hit = None
        if act:
            hit = (act["ypc"] > med) if l["side"] == "TARGET" else (act["ypc"] < med)
        graded.append(dict(k=l["k"], side=l["side"], who=l["who"], game=l["game"],
                           cd=l.get("cd"), act=act, hit=hit))
    return dict(medYpc=round(med, 2), nBox=len(rush), leans=graded)


def week_order(key):
    """Sort archive keys by real week number: '2026-w10' must outrank '2026-w9'."""
    m = re.match(r"(\d+)\D+(\d+)$", key or "")
    return (int(m.group(1)), int(m.group(2))) if m else (0, 0)


def grade_bowls(pred, was, season, med):
    """The bowl board so far: every call whose game is final, against the season's
    median. By game, not by team: a playoff team plays more than once."""
    games, box = {f"{g['away']} @ {g['home']}": g for g in pred.get("games") or []}, None
    out, have = list(was), {(x["who"], x["game"]) for x in was}
    for l in pred["leans"]:
        g = games.get(l["game"]) or {}
        if (l["who"], l["game"]) in have or not g.get("kick") or \
                datetime.fromisoformat(g["kick"].replace("Z", "+00:00")) > datetime.now(timezone.utc) - timedelta(hours=5):
            continue
        if box is None:
            try:
                rows = cfbd.get("/games/teams", ttl=0, year=season, week=1, seasonType="postseason")
            except cfbd.Unavailable as e:
                print(f"::warning title=CFB grading skipped::{e.why}")
                break
            box = {(str(gv(x, "id", "gameId")), gv(t, "school", "team")): carries(t) for x in rows for t in gv(x, "teams") or []}
        act = box.get((str(g["id"]), l["who"]))
        if act:
            out.append(dict(k=l["k"], side=l["side"], who=l["who"], game=l["game"], neutral=bool(g.get("neutral")), cd=l.get("cd"), act=act,
                            hit=act["ypc"] > med if l["side"] == "TARGET" else act["ypc"] < med))
    return out


def main():
    if not os.path.isdir(ARCH):
        print("no archived boards yet — nothing to grade")
        return
    results = json.load(open(RESULTS)) if os.path.exists(RESULTS) else {"weeks": {}}
    new = 0
    for f in sorted(os.listdir(ARCH)):
        if not f.endswith(".json"):
            continue
        key = f[:-5]                       # "<season>-w<week>"
        if key in results["weeks"] and not key.endswith(f"-w{BOWLS}"):
            continue
        pred = json.load(open(os.path.join(ARCH, f)))
        season, week = pred.get("season"), pred.get("week")
        if not season or not week or not pred.get("leans"):
            continue
        season_med = [w["medYpc"] for k, w in results["weeks"].items() if k.startswith(f"{season}-") and k != f"{season}-w{BOWLS}"]
        if week == BOWLS:
            med, was = round(statistics.median(season_med), 2), (results["weeks"].get(key) or {}).get("leans") or []
            done = grade_bowls(pred, was, season, med)
            if len(done) > len(was):
                results["weeks"][key] = dict(medYpc=med, nBox=len(done), leans=done, bench="season", model=pred.get("model") or "line")
                new += 1
            print(f"  {key}: {len(done)} of {len(pred['leans'])} bowl calls graded, {len(done) - len(was)} new")
            continue
        final = week_final(season, week)
        if final is False:
            print(f"  {key}: games still to be played — not asking CFBD yet")
            continue
        rush = week_rushing(season, week, final)
        if rush is None:
            continue                       # CFBD down: retry next run
        played = [l for l in pred["leans"] if l["who"] in rush]
        # grade only when most of the week's flagged teams have final boxes
        # a finished week that was simply small (Army-Navy) is graded against
        # the season's median; it used to be retried forever
        small = bool(final) and len(rush) < 20 and len(played) == len(pred["leans"])
        if small and not season_med:
            continue
        if not small and (len(rush) < 20 or len(played) < max(3, len(pred["leans"]) * 0.7)):
            print(f"  {key}: week not complete ({len(played)}/{len(pred['leans'])} "
                  f"flagged teams final) — will retry")
            continue
        results["weeks"][key] = grade_week(pred, rush, round(statistics.median(season_med), 2) if small else None)
        if small:
            results["weeks"][key]["bench"] = "season"
        results["weeks"][key]["model"] = pred.get("model") or "weight"
        g = results["weeks"][key]["leans"]
        w = sum(1 for x in g if x["hit"])
        n = sum(1 for x in g if x["hit"] is not None)
        print(f"  {key}: graded {n} leans — {w}W {n - w}L "
              f"(week median {results['weeks'][key]['medYpc']} YPC)")
        new += 1

    allg = [x for wk in results["weeks"].values() for x in wk["leans"]
            if x["hit"] is not None]
    def rec(rows):
        return dict(n=len(rows), w=sum(1 for r in rows if r["hit"]))
    results["summary"] = dict(
        weeks=len(results["weeks"]),
        overall=rec(allg),
        targets=rec([x for x in allg if x["side"] == "TARGET"]),
        fades=rec([x for x in allg if x["side"] == "FADE"]),
        stacked=rec([x for x in allg if x["k"] == "STACKED RUSH"]))
    # the board changed models in Week 11, 2026 (roster weight -> line play):
    # the old calls stay in the record, and each model also shows its own
    for name in ("line", "weight"):
        rows = [x for wk in results["weeks"].values() if (wk.get("model") or "weight") == name
                for x in wk["leans"] if x["hit"] is not None]
        results["summary"][name] = dict(weeks=sum(1 for wk in results["weeks"].values()
                                                  if (wk.get("model") or "weight") == name),
                                        overall=rec(rows),
                                        targets=rec([x for x in rows if x["side"] == "TARGET"]),
                                        fades=rec([x for x in rows if x["side"] == "FADE"]))
    os.makedirs(os.path.dirname(RESULTS), exist_ok=True)
    json.dump(results, open(RESULTS, "w"), separators=(",", ":"))

    # slim public record: summary + the last 4 graded weeks in full
    recent = []
    for key in sorted(results["weeks"], key=week_order, reverse=True)[:4]:
        wk = results["weeks"][key]
        recent.append(dict(week=key, medYpc=wk["medYpc"],
                           leans=[x for x in wk["leans"] if x["hit"] is not None]))
    json.dump(dict(summary=results["summary"], recent=recent),
              open(RECORD, "w"), separators=(",", ":"))
    print(f"graded {new} new week(s) · record: {results['summary']}")


if __name__ == "__main__":
    try:
        main()
    finally:
        cfbd.report("cfb grading")
