#!/usr/bin/env python3
"""DFSRADAR — "RADAR Flag of the Day": tonight's biggest ballpark weather, as a post.

Reads the free MLB slate (site/data.json) and picks the open-air game where the
forecast moves home runs most. Every number is the site's own (scripts/effects.py);
nothing is written that the page does not show. No link in the text: links cost
reach on X.

  python3 scripts/promo/flag_of_day.py site/data.json                      # 6:35 PM ET or later
  python3 scripts/promo/flag_of_day.py site/data.json --window "12:40 PM-2:10 PM"
  python3 scripts/promo/flag_of_day.py site/data.json --all
"""
import json, re, sys
from datetime import datetime

NIGHT = 18 * 60 + 35
FLAG = 10                          # percent: smaller moves aren't worth a post
WAY = {"OUT TO CF": "out to center", "OUT TO RF": "out to right", "OUT TO LF": "out to left", "IN FROM CF": "in from center",
       "IN FROM RF": "in from right", "IN FROM LF": "in from left"}


def minutes(t):
    m = re.match(r"(\d+):(\d+)\s*(AM|PM)", str(t or ""))
    return None if not m else int(m[1]) % 12 * 60 + int(m[2]) + (720 if m[3] == "PM" else 0)


def main():
    games = json.load(open(sys.argv[1]))["games"]
    if "--window" in sys.argv:
        lo, hi = (minutes(x.strip()) for x in sys.argv[sys.argv.index("--window") + 1].split("-"))
        games = [g for g in games if lo <= (minutes(g["time"]) or -1) <= hi]
    elif "--all" not in sys.argv:
        games = [g for g in games if (minutes(g["time"]) or 0) >= NIGHT]
    flags = sorted((g for g in games if not g["dome"] and abs(g.get("hr") or 0) >= FLAG), key=lambda g: -abs(g["hr"]))
    if not flags:
        print("Nothing on this slate moves home runs by 10%. Skip the post, or post the record instead.")
        return
    g, up = flags[0], flags[0]["hr"] > 0
    pw = g.get("parkFx") or {}
    lines = [f"RADAR FLAG, {datetime.now():%-m/%-d}", "", f"{g['away']} at {g['home']}, {g['time']}", "",
             f"{g['temp']}° at first pitch" + (f", {g['wind']} mph {WAY[g['windLabel']]}" if g["wind"] >= 5 and g["windLabel"] in WAY else ""), "",
             f"That weather is worth {g['hr']:+d}% home runs at {g['park'].split(' ·')[0]}, against its usual."]
    if g["wind"] >= 8 and g["windLabel"] in WAY and pw.get("wind", 0) >= 20:
        lines += ["", f"10 mph straight out is worth {pw['wind']:+d}% there. The average park: {pw['windLg']:+d}%."]
    other = [x for x in flags[1:] if (x["hr"] > 0) != up]
    if len(flags) > 1:
        lines += ["", f"{len(flags)} games tonight where the weather moves home runs by 10% or more" + (", and not all of them up." if up and other else ".")]
    text = "\n".join(lines)
    print(f"{len(flags)} flags: " + ", ".join(f"{x['away']}@{x['home']} {x['hr']:+d}%" for x in flags) + f"\n\n{text}\n\n({len(text)} characters)")


if __name__ == "__main__":
    main()
