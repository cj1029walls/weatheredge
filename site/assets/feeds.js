/* DFSRADAR · feed normalizers shared by the hubs (home, Weather, Props, Record)
 * and the sport pages. Light on purpose: no rendering beyond small strings.
 *
 * Each sport exposes:
 *   F.<sport>.url / F.<sport>.proUrl     where its feeds live (always the live site root)
 *   F.<sport>.watch(data)                weather-watch items, biggest first
 *   F.<sport>.picks(pro, extra)          its prop board, ranked — [0] is the free #1
 *   F.<sport>.record(rec)                headline record numbers
 * Items share one shape so any page can list them together.
 */
(function () {
  "use strict";
  var D = window.DR;
  var isNum = D.isNum;

  /* ============================================================ MLB */
  var MLB = {
    ARI: ["Diamondbacks", "Phoenix, AZ"], ATH: ["Athletics", "West Sacramento, CA"], ATL: ["Braves", "Atlanta, GA"],
    BAL: ["Orioles", "Baltimore, MD"], BOS: ["Red Sox", "Boston, MA"], CHC: ["Cubs", "Chicago, IL"], CIN: ["Reds", "Cincinnati, OH"],
    CLE: ["Guardians", "Cleveland, OH"], COL: ["Rockies", "Denver, CO"], CWS: ["White Sox", "Chicago, IL"], DET: ["Tigers", "Detroit, MI"],
    HOU: ["Astros", "Houston, TX"], KC: ["Royals", "Kansas City, MO"], LAA: ["Angels", "Anaheim, CA"], LAD: ["Dodgers", "Los Angeles, CA"],
    MIA: ["Marlins", "Miami, FL"], MIL: ["Brewers", "Milwaukee, WI"], MIN: ["Twins", "Minneapolis, MN"], NYM: ["Mets", "Queens, NY"],
    NYY: ["Yankees", "Bronx, NY"], PHI: ["Phillies", "Philadelphia, PA"], PIT: ["Pirates", "Pittsburgh, PA"], SD: ["Padres", "San Diego, CA"],
    SEA: ["Mariners", "Seattle, WA"], SF: ["Giants", "San Francisco, CA"], STL: ["Cardinals", "St. Louis, MO"], TB: ["Rays", "St. Petersburg, FL"],
    TEX: ["Rangers", "Arlington, TX"], TOR: ["Blue Jays", "Toronto, ON"], WSH: ["Nationals", "Washington, DC"]
  };
  function mlbName(a) { return (MLB[a] || [a])[0]; }
  function mlbCity(a) { return (MLB[a] || ["", ""])[1]; }

  /* "IN FROM RF" -> "in from right" ; "CROSS L→R" -> "across, left to right" */
  function mlbWind(lbl, short) {
    var s = String(lbl || "").toUpperCase().trim();
    var side = { LF: "left", CF: "center", RF: "right" };
    var m;
    if ((m = /^OUT TO (LF|CF|RF)/.exec(s))) return "out to " + side[m[1]];
    if ((m = /^IN FROM (LF|CF|RF)/.exec(s))) return "in from " + side[m[1]];
    if (/^CROSS L/.test(s)) return short ? "across, L to R" : "across, left to right";
    if (/^CROSS R/.test(s)) return short ? "across, R to L" : "across, right to left";
    if (/CALM/.test(s)) return "calm";
    return s.toLowerCase();
  }
  function cap(s) { s = String(s || ""); return s.charAt(0).toUpperCase() + s.slice(1); }

  /* ------------------------------------------------ football, both leagues */
  function vs(g, long) { return g && g.neutral ? "vs" : long ? "at" : "@"; }          // bowls and overseas games have no home team
  function pairing(g) { return g.away + " " + vs(g) + " " + g.home; }
  var WET = { rain: "Rain", mix: "Rain or snow", snow: "Snow" };
  function wetWord(g) { return WET[g && g.wet] || "Rain"; }                            // what falls at this temperature
  function wetPct(g) { return Math.max(g.rain || 0, (g.delay && g.delay.pct) || 0); }
  var WETNESS = { watch: ["watch", "warn"], likely: ["likely", "bad"], severe: ["very likely", "bad"] };
  function delayOf(g) {                        // the game window's rain or snow: [words, tone]
    var d = g.delay && WETNESS[g.delay.level];
    return d ? [wetWord(g) + " " + d[0], d[1]] : null;
  }
  function gusty(g) { return isNum(g.gust) && isNum(g.wind) && g.gust >= g.wind + 8 && g.gust >= 20; }
  function fieldAxis(g) {                      // plain words for the wind vs the field
    if (g.dome) return "roof closed";
    if (!isNum(g.wind) || g.wind < 4) return "light wind";
    if (g.ax == null || !g.windClass) return "direction vs field not on file";
    return g.windClass === "cross" ? "crosswind" : g.windClass === "along" ? "down the field" : "quartering";
  }
  function windFrom(g) { return isNum(g.windDir) && isNum(g.wind) && g.wind >= 4 ? "from the " + D.compassWord(g.windDir) : ""; }
  function windEnd(g) {                        // the end a down-the-field wind blows toward: "south"
    if (g.windClass !== "along" || !isNum(g.windDir) || !isNum(g.bearing)) return "";
    var off = Math.abs((g.windDir + 180 - g.bearing + 720) % 360 - 180);              // 180 = straight at the end the field points to
    return D.compassWord(off > 90 ? g.bearing : g.bearing + 180);
  }
  /* what the 3D view of a football field shows, in one line */
  function windCap(g) {
    if (isNum(g.bearing)) return "Field and wind at their real compass directions: N marks north.";
    return isNum(g.windDir) ? "Field drawn north–south with the wind by compass: we don't have this field's direction on file."
      : "Wind drawn at its forecast angle to the field. The forecast gives the angle, not which end it blows toward.";
  }
  /* What this weather does to a game, from the feed's own tested numbers (g.fx,
     scripts/effects.py): percent against a calm, mild, dry day, one size for the
     whole league. "about 9% fewer passing yards" */
  function passFx(g) { var f = g && g.fx; return f ? (isNum(f.pass) ? f.pass : f.pa) : null; }
  function fxTxt(g) {
    var p = passFx(g), t = g && g.fx && g.fx.pts, b = [];
    if (isNum(p) && p <= -3) b.push("about " + -p + "% fewer passing yards");
    if (isNum(t) && t <= -3) b.push((b.length ? "" : "about ") + -t + "% fewer points");
    return b.join(" and ");
  }
  /* the card's fourth tile and the bars in a game's full view, both leagues */
  function fxTile(g) {
    var v = g.fx && g.fx.pts, big = isNum(v) && v <= -3;
    return [!isNum(v) ? "—" : big ? '<span class="cool">' + D.signed(v, 0, "%") + "</span>" : "Normal", isNum(v) ? "Points with this forecast" : "No scoring effect on file"];
  }
  function fxBars(rows) {                      // [label, percent | null, note]; null says it does not move
    return rows.map(function (r) {
      return isNum(r[1]) && r[1] <= -3 ? D.impact(r[0], r[1]) :
        '<div class="imp"><span class="k">' + D.esc(r[0]) + '</span><span class="small dim" style="grid-column:span 2">' + D.esc(r[2] || "No real change") + "</span></div>";
    }).join("");
  }
  function startOf(g) { return /T/.test(g.sortTime || g.kick || "") ? cfbStart(g) : nflStart(g); }
  /* "Sun 1:00 PM ET". Bowls are listed more than a week ahead, where a bare weekday
     reads as this week's, so the date joins it: "Fri Jan 1, 8:00 PM ET". today: the
     word for a game being played today, where the page wants one. */
  function kickoff(g, today) {
    var n = D.daysOut(startOf(g)), day = String(g.day || "");
    return (today && n === 0 ? today + " " : isNum(n) && n < 6 ? day.split(" ")[0] + " " : day ? day + ", " : "") + (g.time || "");
  }
  /* A game's place on the watch list: how severe the forecast reads, plus what
     weather like it has done to passing and scoring, less a little for each day
     still to go, since a far-off forecast is the one most likely to change. */
  function weight(g, R) {
    var big = Math.max(-(passFx(g) || 0), -((g.fx || {}).pts || 0), 0);
    return R[0].sev + R.length * 0.1 + Math.min(big, 24) / 6 - Math.max(D.daysOut(startOf(g)) || 0, 0) * 0.3;
  }
  /* Reasons a game is worth watching for weather (both leagues). Heat on its own
     has not moved scoring in either; neither has cold without wind in the NFL. */
  function footballReasons(g, windAt) {
    var R = [], fx = fxTxt(g);
    if (delayOf(g) && g.delay.level !== "watch" || wetPct(g) >= 40) {
      var p = wetPct(g), snow = g.wet === "snow";
      R.push({ sev: p >= 70 ? 4 : 3, icon: D.wx(snow || g.wet === "mix" ? "snow" : "rain"), tone: p >= 70 ? "bad" : "warn", title: wetWord(g) + ": " + p + "% during the game",
        sub: snow ? "Snow makes footing, kicks and the deep ball harder." : "A wet ball is harder to throw and catch downfield.", short: p + "% " + wetWord(g).toLowerCase() });
    }
    if (isNum(g.wind) && g.wind >= windAt) {
      var ax = g.ax == null || !g.windClass ? windFrom(g) : fieldAxis(g);
      R.push({ sev: g.wind >= 20 ? 4 : 3, icon: D.wx("wind"), tone: "cool", title: g.wind + " mph wind" + (ax ? ", " + ax : ""),
        pre: gusty(g) ? "Gusts to " + g.gust + ". " : "", sub: "The passing game is what wind takes away first.", short: g.wind + " mph" + (ax ? " " + ax : "") });
    } else if (gusty(g) && g.gust >= 30) {
      R.push({ sev: 2, icon: D.wx("wind"), tone: "cool", title: "Gusts to " + g.gust + " mph", sub: "Steady wind is only " + g.wind + " mph.", short: "gusts to " + g.gust + " mph" });
    }
    if (isNum(g.temp) && g.temp <= 32 && g.wind >= 12) R.push({ sev: 3, icon: D.wx("cold"), tone: "cool", title: "Freezing and windy: " + g.temp + "°, " + g.wind + " mph", sub: "The hardest weather there is to throw in.", short: g.temp + "°" });
    else if (isNum(g.temp) && g.temp <= 20) R.push({ sev: 1, icon: D.wx("cold"), tone: "cool", title: "Bitter cold: " + g.temp + "°", sub: "Without wind, cold alone has barely moved scoring.", short: g.temp + "°" });
    if (isNum(g.temp) && g.temp >= 90) R.push({ sev: 1, icon: D.wx("hot"), tone: "warn", title: "Heat: " + g.temp + "°", sub: "On its own, heat hasn't moved scoring.", short: g.temp + "° heat" });
    R.sort(function (a, b) { return b.sev - a.sev; });
    if (R.length) R[0].sub = (R[0].pre || "") + (fx ? "A forecast like this has meant " + fx + "." : R[0].sub);      // the lead item says what it all adds up to
    return R;
  }
  function windKind(g) {                       // out · in · cross · calm · roof
    if (g.dome) return "roof";
    if (!isNum(g.wind) || g.wind < 5) return "calm";
    var s = String(g.windLabel || "").toUpperCase();
    return /^OUT/.test(s) ? "out" : /^IN/.test(s) ? "in" : "cross";
  }

  /* ET clock now as HHMM (1305) — to mark games that have started */
  function etHHMM() {
    try {
      var o = {};
      new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
        .formatToParts(new Date()).forEach(function (p) { o[p.type] = p.value; });
      return (+o.hour) * 100 + (+o.minute);
    } catch (e) { return null; }
  }
  function mlbStarted(d, g) {
    if (!d || d.date !== D.todayET()) return d && d.date < D.todayET();
    var now = etHHMM();
    return now != null && isNum(g.sortTime) && now >= g.sortTime;
  }

  var DELAY = { watch: ["Rain watch", "warn"], likely: ["Delay likely", "bad"], severe: ["Postponement risk", "bad"] };

  function parkName(g) { return String(g.park || "").split("·")[0].trim(); }

  /* Worth watching: rain, and any game where the feed's own tested number
     (scripts/effects.py) says the weather moves home runs. One item per game. */
  function mlbSky(g) { return g.temp + "° at first pitch, " + (windKind(g) === "calm" ? "light wind" : g.wind + " mph " + mlbWind(g.windLabel)); }
  function mlbWatch(d) {
    var out = [];
    (d && d.games || []).forEach(function (g) {
      if (g.dome) return;
      var game = g.away + " @ " + g.home, R = [], dl = g.delay && DELAY[g.delay.level], v = isNum(g.hr) ? g.hr : 0, up = v > 0, k = windKind(g);
      if (dl) R.push({ sev: g.delay.level === "watch" ? 3 : 4, icon: D.wx("rain"), tone: dl[1], title: dl[0],
        sub: "Rain chance peaks near " + (g.delay.pct != null ? g.delay.pct : g.rain) + "% during the game window at " + parkName(g) + ".", short: dl[0].toLowerCase() });
      if (Math.abs(v) >= 10) {
        var blow = (up ? k === "out" : k === "in") && g.wind >= 8, usual = (g.parkFx || {}).temp;
        R.push({ sev: Math.abs(v) >= 25 ? 4 : Math.abs(v) >= 15 ? 3 : 2, icon: D.wx(blow ? "wind" : up ? "hot" : isNum(usual) && g.temp <= usual - 6 ? "cold" : "wind"), tone: up ? "good" : "cool",
          title: "Home runs " + D.signed(v, 0, "%"), sub: mlbSky(g) + (isNum(g.runs) && Math.abs(g.runs) >= 2 ? ". Runs " + D.signed(g.runs, 0, "%") + " too" : "") + ", against this park's usual weather.", short: "home runs " + D.signed(v, 0, "%") });
      }
      if (!R.length) return;
      R.sort(function (a, b) { return b.sev - a.sev; });
      out.push({ sport: "mlb", id: g.id, game: game, when: g.time, sev: R[0].sev + Math.abs(v) / 100, icon: R[0].icon, tone: R[0].tone, title: R[0].title, sub: R[0].sub, also: R.slice(1).map(function (r) { return r.short; }) });
    });
    return out.sort(function (a, b) { return b.sev - a.sev; });
  }

  /* what moves a hitter's chance tonight -> readable chips */
  var FACTORS = [["bat", "His power"], ["sp", "Matchup"], ["park", "Park"], ["wx", "Weather"]];
  function mlbFactors(f) {
    return !f ? [] : FACTORS.filter(function (x) { return isNum(f[x[0]]); }).map(function (x) {
      var v = f[x[0]], pctv = Math.round((v - 1) * 100);
      return { k: x[0], label: x[1], v: v, pct: pctv, txt: x[0] === "bat" ? v.toFixed(1) + "× the league" : pctv ? D.signed(pctv, 0, "%") : "neutral" };
    });
  }

  /* one normalized pick row from a PRO HR target */
  function mlbHrPick(t, i) {
    return {
      sport: "mlb", rank: i + 1, market: "Home run", marketKey: "hr", side: "YES", player: t.player, team: t.team, opp: t.opp, game: t.game,
      ours: t.prob, oursTxt: D.pct(t.prob), oursLab: "Our HR chance",
      price: t.price, books: t.books, implied: t.implied, fair: t.fair, edge: t.edge, value: !!t.value,
      priceTxt: D.odds(t.price), impliedTxt: isNum(t.implied) ? D.pct(t.implied) : "—",
      edgeTxt: isNum(t.edge) ? D.signed(t.edge, 1, " pts") : "—",
      why: (t.order ? "Batting " + D.ordinal(t.order) + ", " : "") + "vs " + (t.sp || "a starter to be named"), line: t.hits || t.seasons || "",
      factors: mlbFactors(t.f), raw: t
    };
  }
  function mlbPicks(pd) {
    if (!pd || !pd.targets) return [];
    return pd.targets.map(mlbHrPick);
  }
  function mlbRecord(rec) {
    var s = rec && rec.summary;
    return !s ? null : { top1: s.top1, value: s.value, kleans: s.kleans, nights: s.nights, graded: s.graded, cal: s.cal, model: s.model && s.model.nights ? s.model : null };
  }


  /* ============================================================ NFL */
  var NFL = {
    ARI: ["Cardinals", "Glendale, AZ"], ATL: ["Falcons", "Atlanta, GA"], BAL: ["Ravens", "Baltimore, MD"], BUF: ["Bills", "Orchard Park, NY"],
    CAR: ["Panthers", "Charlotte, NC"], CHI: ["Bears", "Chicago, IL"], CIN: ["Bengals", "Cincinnati, OH"], CLE: ["Browns", "Cleveland, OH"],
    DAL: ["Cowboys", "Arlington, TX"], DEN: ["Broncos", "Denver, CO"], DET: ["Lions", "Detroit, MI"], GB: ["Packers", "Green Bay, WI"],
    HOU: ["Texans", "Houston, TX"], IND: ["Colts", "Indianapolis, IN"], JAX: ["Jaguars", "Jacksonville, FL"], KC: ["Chiefs", "Kansas City, MO"],
    LV: ["Raiders", "Las Vegas, NV"], LAC: ["Chargers", "Inglewood, CA"], LA: ["Rams", "Inglewood, CA"], LAR: ["Rams", "Inglewood, CA"],
    MIA: ["Dolphins", "Miami Gardens, FL"], MIN: ["Vikings", "Minneapolis, MN"], NE: ["Patriots", "Foxborough, MA"], NO: ["Saints", "New Orleans, LA"],
    NYG: ["Giants", "East Rutherford, NJ"], NYJ: ["Jets", "East Rutherford, NJ"], PHI: ["Eagles", "Philadelphia, PA"], PIT: ["Steelers", "Pittsburgh, PA"],
    SF: ["49ers", "Santa Clara, CA"], SEA: ["Seahawks", "Seattle, WA"], TB: ["Buccaneers", "Tampa, FL"], TEN: ["Titans", "Nashville, TN"],
    WAS: ["Commanders", "Landover, MD"], WSH: ["Commanders", "Landover, MD"]
  };
  function nflName(a) { return (NFL[a] || [a])[0]; }
  function nflCity(g) { return g.neutral ? "" : (NFL[g.home] || ["", ""])[1]; }
  function nflVenue(g) { return String(g.stadium || "").split("·")[0].trim(); }
  function nflStart(g) { var s = String(g.sortTime || ""); return s ? D.etMs(s.slice(0, 10), s.slice(10)) : D.etMs(g.date, g.time); }
  function nflPhase(g) { return D.phase(nflStart(g)); }
  var ROUND = { 19: "Wild Card weekend", 20: "Divisional round", 21: "Conference championships", 22: "Super Bowl" };
  function weekKey(k, nfl) {                   // "2026-w12" -> "2026 · week 12"; "2026-w19" -> "2026 · Wild Card weekend"
    var m = /^(\d{4})-w(\d+)$/.exec(k || "");
    return m ? m[1] + " · " + (nfl && ROUND[m[2]] || (m[2] === "99" ? "bowls" : "week " + m[2])) : String(k || "");
  }
  function nflWeek(x) { return x && (x.stage || x.label) || (x && x.week ? "Week " + x.week : ""); }   // playoff rounds have names, not numbers
  function nflWatch(d) {
    var out = [];
    if (!d || !d.games) return out;
    d.games.forEach(function (g) {
      if (g.dome || nflPhase(g) !== "pre") return;           // once it kicks off there is nothing left to watch for
      var R = footballReasons(g, 12);
      if (!R.length) return;
      var top = R[0];
      out.push({ sport: "nfl", id: g.id, game: pairing(g), when: kickoff(g, "Today"), sev: weight(g, R),
        icon: top.icon, tone: top.tone, title: top.title, sub: top.sub, also: R.slice(1).map(function (r) { return r.short; }) });
    });
    out.sort(function (a, b) { return b.sev - a.sev; });
    return out;
  }

  /* NFL calls: our number for the player in this weather against the books' line */
  var NKIND = { PASS: "Passing yards", REC: "Receiving yards", KICK: "Kicking points", TOTAL: "Game total",
    // calls made under the rules in use before Dec 23, 2026
    "QB WIND": "Passing yards", "QB COLD": "Passing yards", "RB WIND": "Rushing yards", "RB COLD": "Rushing yards", "WR WIND": "Receptions",
    KICKER: "Kicking points", ALTITUDE: "Kicking points", COLD: "Team total", SPOT: "Game total", "REF TOTAL": "Game total" };
  function nflPick(l, game) {
    var who = String(l.who || ""), team = (/\(([A-Z]{2,3})\)/.exec(who) || [])[1] || "";
    return {
      sport: "nfl", k: l.k, market: NKIND[l.k] || l.prop || l.k, factor: l.factor || "Weather", side: l.side, player: who.replace(/\s*\([A-Z]{2,3}\)\s*$/, ""), team: team, game: l.game,
      gameTxt: game ? pairing(game) : String(l.game || "").replace("@", " @ "), phase: game ? nflPhase(game) : "pre", status: l.status || "call",
      line: l.line, price: l.price, books: l.books, ours: l.ours, form: l.form, fx: l.fx, gap: l.gap, gone: l.gone, n: l.n, priced: D.validOdds(l.price) && isNum(l.line),
      score: l.k === "TOTAL" ? 8 : isNum(l.gap) ? l.gap / (l.k === "PASS" ? 1 : 3) : 0, why: l.why, raw: l
    };
  }
  /* best first; then any we would not post on today's numbers; then games already under way */
  function nflPicks(pro) {
    if (!pro || !pro.leans) return [];
    var by = {};
    (pro.games || []).forEach(function (g) { by[g.away + "@" + g.home] = g; });
    return pro.leans.map(function (l) { return nflPick(l, by[l.game]); }).sort(function (a, b) { return (a.phase !== "pre") - (b.phase !== "pre") || !!a.gone - !!b.gone || b.score - a.score; });
  }
  /* every number on the board, calls first: the rest say why they are not one */
  function nflNumbers(pro) {
    var by = {};
    (pro && pro.games || []).forEach(function (g) { by[g.away + "@" + g.home] = g; });
    return nflPicks(pro).concat((pro && pro.watch || []).map(function (l) { return nflPick(l, by[l.game]); }));
  }

  /* ============================================================ CFB */
  function cfbStart(g) { var t = Date.parse(g.sortTime || g.kick || ""); return isNaN(t) ? null : t; }
  function cfbPhase(g) { return D.phase(cfbStart(g), 4); }
  function cfbWeek(d) { var g = d && d.games && d.games[0]; return d && d.label || (g && (g.stage || (g.week ? "Week " + g.week : ""))) || (d && d.week ? "Week " + d.week : ""); }
  var CLEVEL = { severe: ["Severe weather", "bad", 4], elevated: ["Weather matters", "warn", 3], watch: ["Worth a look", "", 1] };
  function cfbWatch(d) {
    var out = [];
    if (!d || !d.games) return out;
    d.games.forEach(function (g) {
      if (g.dome || cfbPhase(g) !== "pre") return;
      var lv = g.edge && CLEVEL[g.edge.level];
      var R = footballReasons(g, 15);
      if (!R.length && lv && lv[2] >= 3) R.push({ sev: lv[2], icon: D.wx("warn"), tone: lv[1], title: lv[0], sub: fxTxt(g) ? "A forecast like this has meant " + fxTxt(g) + "." : "The forecast here is strong enough to move this game's numbers.", short: lv[0].toLowerCase() });
      if (!R.length) return;
      var top = R[0];
      out.push({ sport: "cfb", id: g.id, game: pairing(g), when: kickoff(g, "Today"), sev: weight(g, R) + (g.p4 ? 0.5 : 0),
        icon: top.icon, tone: top.tone, title: top.title, sub: top.sub, also: R.slice(1).map(function (r) { return r.short; }), p4: g.p4 });
    });
    out.sort(function (a, b) { return b.sev - a.sev; });
    return out;
  }
  function cfbPick(l, g) {
    return { sport: "cfb", k: l.k, market: "Team rushing", factor: "Trenches", side: l.side, player: l.who, team: "", game: g ? pairing(g) : l.game, when: g ? g.day + ", " + g.time : "", phase: D.phase(g ? Date.parse(g.kick) : null, 4),
      cd: l.cd, why: l.why || "", raw: l, score: Math.abs(l.cd || 0) };
  }
  /* rushing calls still to play, biggest edge first; games being played go last */
  function cfbPicks(pro) {
    var at = {};
    (pro && pro.games || []).forEach(function (g) { at[g.away + " @ " + g.home] = g; });
    return (pro && pro.leans || []).map(function (l) { return cfbPick(l, at[l.game]); }).filter(function (p) { return p.phase !== "done"; })
      .sort(function (a, b) { return (a.phase === "live") - (b.phase === "live") || b.score - a.score; });
  }
  /* weather totals still to play, the strongest forecast first */
  function cfbTotPhase(c) { return D.phase(Date.parse(c.sortTime), 4); }
  function cfbTotals(pro, pre) {
    return (pro && pro.totals && pro.totals.calls || []).filter(function (c) { return cfbTotPhase(c) !== "done" && (!pre || cfbTotPhase(c) === "pre"); }).sort(function (a, b) { return !!a.gone - !!b.gone || a.fx - b.fx; });
  }

  /* ============================================================ PGA */
  function pgaWatch(d) {
    var out = [];
    if (!d || !d.rounds) return out;
    d.rounds.forEach(function (r) {
      if (!r.inWindow) return;
      var R = [];
      if (isNum(r.gust) && r.gust >= 25 || isNum(r.wind) && r.wind >= 15) R.push({ sev: 3, icon: D.wx("wind"), tone: "cool", title: (r.wind || 0) + " mph" + (isNum(r.gust) ? ", gusts " + r.gust : " wind"), sub: "Scoring climbs and ball-strikers separate.", short: isNum(r.gust) ? "gusts " + r.gust : r.wind + " mph" });
      if ((r.rain || 0) >= 40 || r.delay === "likely" || r.delay === "severe") R.push({ sev: 3, icon: D.wx("rain"), tone: "warn", title: "Rain: " + r.rain + "%", sub: "Soft greens and possible delays.", short: r.rain + "% rain" });
      if (isNum(r.temp) && r.temp <= 50) R.push({ sev: 1, icon: D.wx("cold"), tone: "cool", title: "Cold: " + r.temp + "°", sub: "The ball won't fly as far.", short: r.temp + "°" });
      if (!R.length) return;
      R.sort(function (a, b) { return b.sev - a.sev; });
      var t = R[0];
      out.push({ sport: "pga", id: r.name, game: d.event && d.event.name, when: r.name, sev: t.sev, icon: t.icon, tone: t.tone, title: t.title, sub: t.sub, also: R.slice(1).map(function (x) { return x.short; }) });
    });
    return out;
  }
  function pgaPick(l) {
    var mk = l.market || {};
    return { sport: "pga", k: l.k, market: "Top-20 finish", factor: "Form and course", side: l.side || "TARGET", player: l.who, game: "", why: l.why, chance: l.p20, score: l.p20 || 0,
      price: mk.price, implied: mk.implied, raw: l };
  }
  function pgaPicks(pro) { return pro && pro.leans ? pro.leans.map(pgaPick) : []; }

  /* ============================================================ NASCAR */
  function nascarWatch(d) {
    var r = d && d.race, out = [];
    if (!r || !r.inWindow) return out;
    var R = [];
    var dl = r.delay && r.delay.level && r.delay.level !== "clear";
    if (dl || (r.rain || 0) >= 30) R.push({ sev: r.delay && (r.delay.level === "likely" || r.delay.level === "severe") ? 4 : 2, icon: D.wx("rain"), tone: "warn",
      title: "Rain risk: " + Math.max(r.rain || 0, (r.delay && r.delay.pct) || 0) + "%", sub: r.road ? "Road courses race on in the wet, on rain tires: grip changes, the race doesn't stop." : "Ovals don't race wet, so a delay or a shortened race changes strategy.", short: "rain" });
    if (isNum(r.temp) && r.temp >= 88) R.push({ sev: 2, icon: D.wx("hot"), tone: "warn", title: "Hot track: " + r.temp + "°", sub: "A slick, greasy track: tire wear and handling decide it.", short: r.temp + "°" });
    if (isNum(r.gust) && r.gust >= 25) R.push({ sev: 1, icon: D.wx("wind"), tone: "cool", title: "Gusts to " + r.gust + " mph", sub: "Crosswinds unsettle cars in the corners.", short: "gusts" });
    if (!R.length) return out;
    R.sort(function (a, b) { return b.sev - a.sev; });
    var t = R[0];
    out.push({ sport: "nascar", id: "race", game: r.name, when: r.day + (r.tba ? "" : " " + r.time), sev: t.sev, icon: t.icon, tone: t.tone, title: t.title, sub: t.sub, also: R.slice(1).map(function (x) { return x.short; }) });
    return out;
  }
  function nascarPick(l) {
    return { sport: "nascar", k: l.k, market: l.k === "TOP 5" || l.k === "DOMINATOR" ? "Top-5 finish" : "Top-10 finish", factor: "Form and track", side: l.side || "TARGET", player: l.who, game: "", why: l.why, chance: l.p, raw: l };
  }
  function nascarPicks(pro) { return pro && pro.leans ? pro.leans.map(nascarPick) : []; }

  window.F = {
    mlb: {
      url: "/data.json", proUrl: "/pro/data.json", recUrl: "/pro/record.json",
      name: mlbName, city: mlbCity, park: parkName, wind: mlbWind, windKind: windKind, started: mlbStarted, delay: DELAY,
      watch: mlbWatch, picks: mlbPicks, hrPick: mlbHrPick, factors: mlbFactors, record: mlbRecord
    },
    nfl: {
      url: "/nfl/data.json", proUrl: "/pro/nfl.json", recUrl: "/pro/nfl_record.json",
      name: nflName, city: nflCity, venue: nflVenue, axis: fieldAxis, delayOf: delayOf, watch: nflWatch, picks: nflPicks, numbers: nflNumbers, kinds: NKIND,
      phase: nflPhase, week: nflWeek
    },
    cfb: { url: "/cfb/data.json", proUrl: "/pro/cfb.json", wxUrl: "/pro/cfb_wx.json", recUrl: "/pro/cfb_record.json", levels: CLEVEL, watch: cfbWatch, picks: cfbPicks, totals: cfbTotals, totPhase: cfbTotPhase,
      axis: fieldAxis, delayOf: delayOf, phase: cfbPhase, week: cfbWeek },
    pga: { url: "/pga/data.json", proUrl: "/pro/pga.json", recUrl: "/pro/pga_record.json", watch: pgaWatch, picks: pgaPicks },
    nascar: { url: "/nascar/data.json", proUrl: "/pro/nascar.json", recUrl: "/pro/nascar_record.json", watch: nascarWatch, picks: nascarPicks },
    cap: cap, etHHMM: etHHMM, vs: vs, pairing: pairing, kickoff: kickoff, wetWord: wetWord, wetPct: wetPct, gusty: gusty, windFrom: windFrom, windEnd: windEnd, windCap: windCap, weekKey: weekKey, fxTxt: fxTxt, fxTile: fxTile, fxBars: fxBars
  };
})();
