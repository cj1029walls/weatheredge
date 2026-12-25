/* DFSRADAR · cross-sport summaries for Home, the Weather hub and the Props hub.
 *   H.load(parts)          -> Promise<{mlb:{…}, nfl:{…}, …}>  parts: "wx","pro","rec"
 *   H.status(k, s)         -> {k, name, head, sub, watch:[…], fresh:{…}, href, idle}
 *                             idle: nothing to forecast right now (off day, between weeks, off-season)
 *   H.pickCard(k, s, opt)  -> the sport's free #1 as a card (or a note why there isn't one)
 *   H.pickRow(el, all)     fills el with every live free pick
 *   H.deskNow(k, s)        -> {n, head, sub, off}: what is on its board at this moment
 *   H.recordLine(k, s)     -> one-line record summary
 *   H.fit()                -> the width of each sport's card in a .g6 grid
 */
(function () {
  "use strict";
  var D = window.DR, F = window.F, esc = D.esc, isNum = D.isNum;

  var URLS = {
    mlb: { wx: F.mlb.url, pro: F.mlb.proUrl, rec: F.mlb.recUrl },
    nfl: { wx: F.nfl.url, pro: F.nfl.proUrl, rec: F.nfl.recUrl },
    cfb: { wx: F.cfb.url, pro: F.cfb.proUrl, rec: F.cfb.recUrl },
    pga: { wx: F.pga.url, pro: F.pga.proUrl, rec: F.pga.recUrl },
    nascar: { wx: F.nascar.url, pro: F.nascar.proUrl, rec: F.nascar.recUrl }
  };
  function load(parts) {
    var out = {}, jobs = [];
    Object.keys(URLS).forEach(function (k) {
      out[k] = {};
      parts.forEach(function (p) { jobs.push(D.get(URLS[k][p]).then(function (v) { out[k][p] = v; })); });
    });
    return Promise.all(jobs).then(function () { return out; });
  }

  function watchOf(k, s) {
    var w = s.wx;
    if (!w) return [];
    return (F[k].watch(w) || []).map(function (x) { x.sport = k; return x; });
  }

  function roofs(n) { return n ? n + " under a roof" : "all open-air"; }

  function status(k, s) {
    var w = s.wx, sp = D.sport(k), r = { k: k, name: sp.name, href: D.u(sp.weather), watch: watchOf(k, s), head: "", sub: "", fresh: null };
    if (!w) { r.head = "Forecast unavailable"; r.sub = "The feed didn't load. Refresh in a minute."; return r; }
    if (k === "mlb") {
      var n = (w.games || []).length;
      r.head = n ? D.plural(n, "game") + " · " + D.longDate(w.date).replace(/^(\w+),.*/, "$1") : "No games today";
      var first = (w.games || []).slice().sort(function (a, b) { return a.sortTime - b.sortTime; })[0];
      r.sub = n ? "First pitch " + first.time + " · " + roofs(w.games.filter(function (g) { return g.dome; }).length) : (w.note || "Back tomorrow.");
      r.idle = !n;
      r.fresh = { built: w.generated, stale: w.stale, status: w.status, maxAgeH: 9, forDate: w.date };
    } else if (k === "nfl") {
      var g = w.games || [];
      r.head = g.length ? (F.nfl.week(g[0]) || "This week") + " · " + D.plural(g.length, "game") : "Between weeks";
      var up = g.filter(function (x) { return F.nfl.phase(x) === "pre"; }), n = up.length;
      var d0 = n ? up[0].day.split(" ")[0] : "", d1 = n ? up[n - 1].day.split(" ")[0] : "";
      r.sub = n ? roofs(up.filter(function (x) { return x.dome; }).length) + (n < g.length ? " · " + n + " still to play, " : " · ") + (d0 === d1 ? "kickoff " + d0 + " " + (up[0].time || "") : "kickoffs " + d0 + "–" + d1)
        : g.length ? "Every game has kicked off" : "Next slate appears as its forecasts come into range.";
      r.idle = !g.length;
      r.fresh = { built: w.generated, stale: w.stale, status: w.status, maxAgeH: 30 };
    } else if (k === "cfb") {
      var c = w.games || [];
      r.head = c.length ? (F.cfb.week(w) || "This week") + " · " + D.plural(c.length, "game") : "Between weeks";
      var cu = c.filter(function (x) { return F.cfb.phase(x) === "pre"; });
      var lv = function (k) { return cu.filter(function (x) { return (x.edge || {}).level === k; }).length; }, sv = lv("severe"), el = lv("elevated");
      r.sub = !c.length ? "Inside the forecast window" : !cu.length ? "Every game has kicked off" :
        (cu.length < c.length ? cu.length + " still to play" : roofs(cu.filter(function (x) { return x.dome; }).length)) + " · " +
        (sv || el ? [sv ? sv + " severe" : "", el ? el + " where weather matters" : ""].filter(Boolean).join(", ") :
          "next kickoff " + F.kickoff(cu.slice().sort(function (a, b) { return String(a.sortTime).localeCompare(String(b.sortTime)); })[0], "today"));
      r.idle = !c.length;
      r.fresh = { built: w.generated, stale: w.stale, status: w.status, maxAgeH: 30 };
    } else if (k === "pga") {
      r.head = w.event ? w.event.name : "No event this week";
      r.sub = w.event ? w.event.course + " · " + (w.event.dates || "") : (w.brief || "");
      r.idle = !w.event || !!w.waiting;
      r.fresh = { built: w.generated, stale: w.stale, status: w.status, maxAgeH: 30 };
    } else if (k === "nascar") {
      r.head = w.race ? w.race.name : "No race this week";
      r.sub = w.race ? w.race.track + " · " + w.race.day.split(",")[0] + (w.race.tba ? ", time TBA" : " " + w.race.time) : (w.brief || "");
      r.idle = !w.race || !!w.waiting;
      r.fresh = { built: w.generated, stale: w.stale, status: w.status, maxAgeH: 30 };
    }
    var ss = sp.season || {};
    if (!ss.on && ss.back && r.idle) { r.off = true; r.head = "Off-season"; r.sub = "Back " + ss.back + (ss.what ? " · " + ss.what : ""); }
    return r;
  }

  /* each sport's free #1, as a card */
  function pickCard(k, s) {
    var pro = s.pro, sp = D.sport(k), href = D.u(sp.props);
    var none = function (why) {
      return '<div class="pc"><div class="pc__top"><span class="pc__sport">' + sp.name + '</span><span class="chip chip--sm">No pick</span></div>' +
        '<div class="pc__who" style="font-size:17px">' + esc(why) + '</div><div class="pc__cta"><span></span><a href="' + href + '">' + sp.name + " props →</a></div></div>";
    };
    if (!pro) return none("The board isn't posted yet.");
    if (k === "mlb") {
      if (!pro.targets || !pro.targets.length || pro.date !== D.todayET()) return none(pro.targets && pro.targets.length ? "Tomorrow's card posts in the morning." : "No MLB card today.");
      return window.P.mlbCard(F.mlb.picks(pro)[0], { href: href });
    }
    if (k === "nfl") {
      var L = F.nfl.picks(pro);
      if (!L.length) return none((pro.watch || []).length ? "No call yet. They post inside three days of kickoff, where the books' line sits above our number." : "Nothing on this week's slate is windy or wet enough to change a number.");
      if (L[0].phase !== "pre") return none("This week's calls have all kicked off.");
      return window.P.nflCard(L[0], { href: href });
    }
    if (k === "cfb") {
      var C = F.cfb.picks(pro).filter(function (p) { return p.phase === "pre"; }), T = F.cfb.totals(pro, true);
      if (T.length) return window.P.cfbTotalCard(T[0], { href: href });
      if (!C.length) return none(pro.paused ? "Trench board paused: our college data source is down." : pro.over ? (D.sport("cfb").season.on ? "The next bowl board posts when its matchups are set." : "That's a wrap on the college season.") : pro.stage ? "No bowl call on the board right now." : "No rushing call this week.");
      return window.P.topCard({ sportLabel: "CFB · team rushing · " + C[0].game, player: C[0].player, side: C[0].side, sub: C[0].when, nums: [{ v: D.signed(C[0].cd, 1), l: "Trench edge", cls: "cyan" }], href: href, hrefLabel: "The trench board" });
    }
    if (k === "pga") {
      var G = F.pga.picks(pro);
      if (!G.length) return none(pro.event ? "Golf targets post when the field is out." : "No golf targets this week.");
      return window.P.topCard({ sportLabel: "Golf · top-20 · " + (pro.event ? pro.event.name : ""), player: G[0].player, side: G[0].side, sub: G[0].why,
        nums: [{ v: isNum(G[0].chance) ? D.pct(G[0].chance, 0) : "—", l: "Our top-20 chance", cls: "cyan" }, { v: D.validOdds(G[0].price) ? D.odds(G[0].price) : "—", l: "Books · to win" }], href: href, hrefLabel: "All golf targets" });
    }
    if (k === "nascar") {
      var R = F.nascar.picks(pro);
      if (!R.length) return none(pro.race ? "Race targets post the week of the race." : "No race targets this week.");
      return window.P.topCard({ sportLabel: "NASCAR · " + R[0].market.toLowerCase() + " · " + (pro.race ? pro.race.track : ""), player: R[0].player, side: R[0].side, sub: R[0].why,
        nums: isNum(R[0].chance) ? [{ v: D.pct(R[0].chance, 0), l: "Our top-10 chance", cls: "cyan" }] : [], href: href, hrefLabel: "All race targets" });
    }
    return "";
  }

  /* the free picks as a row that is always full: every sport with one, or -- when
     only one desk is live -- its pick beside what the rest of that board holds */
  function pickRow(el, all, opt) {
    var ks = D.SPORTS.map(function (s) { return s.k; }), max = (opt && opt.max) || 3;
    var live = ks.filter(function (k) { return pickCard(k, all[k]).indexOf("pc--free") >= 0; }).slice(0, max);
    var html = live.map(function (k) { return pickCard(k, all[k]); });
    if (live.length === 1) {
      var k = live[0], n = F[k].picks(all[k].pro).filter(function (p) { return !p.phase || p.phase === "pre"; }).length - 1, r = recordLine(k, all[k]);
      html.push(window.P.lockedCard(D.sport(k).name + (n > 0 ? " · " + D.plural(n, "more call") : " · the full board"), Math.max(n, 0),
        r.v !== "—" ? "The rest of the board, with the reasoning behind every call. " + D.sport(k).name + " this season: " + r.v + "." : "The rest of the board, with the reasoning behind every call."));
    }
    if (!live.length) html = ks.filter(function (k) { return D.sport(k).season.on; }).slice(0, max).map(function (k) { return pickCard(k, all[k]); });
    el.className = "grid " + (html.length > 2 ? "g3" : "g2");
    el.innerHTML = html.join("") || '<div class="empty card" style="grid-column:1/-1"><h3>No free picks today</h3><p>The next boards post as each slate comes into range.</p></div>';
  }

  /* "7 calls" / "14 numbers for Week 16", or when the sport is back */
  function deskNow(k, s) {
    var p = s.pro || {}, ss = D.sport(k).season, pre = function (x) { return !x.phase || x.phase === "pre"; }, n = 0, r = null;
    if (k === "nfl" && (p.games || []).length) {
      var all = F.nfl.numbers(p).filter(pre), wk = p.games[0].stage || "Week " + p.week;
      n = F.nfl.picks(p).filter(pre).length;
      r = { head: n ? D.plural(n, "call") : "No calls yet", sub: all.length ? D.plural(all.length, "number") + " for " + wk : "Quiet weather in " + wk };
    } else if (k === "cfb" && !p.over && (p.totals || (p.leans || []).length)) {
      var t = F.cfb.totals(p, true).length, tr = F.cfb.picks(p).filter(pre).length, w = ((p.totals || {}).watch || []).length;
      n = t + tr;
      r = { head: n ? [t ? D.plural(t, "weather total") : "", tr ? D.plural(tr, "rushing call") : ""].filter(Boolean).join(", ") : "No calls yet", sub: w ? D.plural(w, "forecast") + " to watch" : p.stage ? "Bowls and playoff" : "Posts through the week" };
    } else if ((k === "pga" && p.event || k === "nascar" && p.race) && F[k].picks(p).length) {
      n = F[k].picks(p).length;
      r = { head: D.plural(n, "target"), sub: (p.event || p.race).name };
    } else if (k === "mlb" && (p.targets || []).length && p.date === D.todayET()) {
      var h = [], v = p.targets.filter(function (x) { return x.value; }).length;
      p.games.forEach(function (g) { Object.keys(g.lineup || {}).forEach(function (c) { h = h.concat(g.lineup[c]); }); });
      n = h.length;
      r = { head: D.plural(n, "hitter"), sub: D.plural(p.games.length, "game") + (v ? " · " + D.plural(v, "value flag") : "") };
    }
    if (r) { r.n = n; return r; }
    return ss.on ? { n: 0, head: "Between boards", sub: "The next one posts as its games come into range" } : { n: 0, off: true, head: "Back " + ss.back, sub: ss.what };
  }

  function recordLine(k, s) {
    var r = s.rec;
    if (!r || !r.summary) return { v: "—", s: "No graded calls yet" };
    var x = r.summary;
    if (k === "mlb") {      // the nightly top HR pick, like every other sport's record; units ride along because HR props pay long odds
      var t = x.top1 || {}, vf = x.value || {};
      return { v: t.n ? t.w + "–" + (t.n - t.w) : "—", s: "Top HR pick each night" + (t.priced ? " · " + D.signed(t.units, 2, "u") + " at the books' prices" : "") + (vf.n ? " · value flags " + D.signed(vf.units, 2, "u") : "") };
    }
    var o = x.overall || {};
    var lab = { nfl: "NFL weather calls", cfb: "CFB trench calls", pga: "Golf targets · top-20", nascar: "NASCAR targets · top-10" }[k];
    var tt = k === "cfb" && r.totals && r.totals.n ? " · weather totals " + r.totals.w + "–" + (r.totals.n - r.totals.w) : "";
    return { v: o.n ? o.w + "–" + (o.n - o.w) : "—", s: lab + (o.n ? " · " + D.pct(o.w / o.n * 100, 0) : "") + tt };
  }

  function watchItem(x) {
    var sp = D.sport(x.sport);
    var href = x.sport === "pga" || x.sport === "nascar" ? D.u(sp.weather) : D.u(sp.weather) + "#g=" + encodeURIComponent(x.id);
    return '<a href="' + href + '"><span class="ic ' + (x.tone || "") + '" aria-hidden="true">' + x.icon + "</span>" +
      '<span><span class="w" style="display:block;margin:0 0 4px"><b style="color:var(--cyan2);font-weight:700">' + sp.name + "</b> · " + esc((x.game || "") + (x.when ? " · " + x.when : "")) + "</span>" +
      '<span class="t" style="display:block">' + esc(x.title) + '</span><span class="s" style="display:block">' + esc(x.sub) + "</span></span></a>";
  }

  /* ------------------------------------------------------------ featured venue
     One venue per sport worth seeing in 3D today, best first: the strongest
     wind at an open-air game still to come (rain adds weight, today beats
     later), race day at the track, the round being played at the course. */
  function etKey(d) {                      // Date -> "2026-09-25 19:05" in ET
    try {
      var o = {};
      new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
        .formatToParts(d).forEach(function (p) { o[p.type] = p.value; });
      return o.year + "-" + o.month + "-" + o.day + " " + o.hour + ":" + o.minute;
    } catch (e) { return ""; }
  }
  function mins(key) {                     // "YYYY-MM-DD HH:MM" -> minutes, for differences
    var m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/.exec(key || "");
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) / 60000 : null;
  }
  function featured(all) {
    var now = etKey(new Date()), nowM = mins(now), today = now.slice(0, 10), out = [];
    var soon = function (key, horizonH) {  // started under 3h ago, or starting within the horizon
      var m = mins(key); if (m == null || nowM == null) return false;
      return m >= nowM - 180 && m <= nowM + horizonH * 60;
    };
    var windChip = function (txt, calm) { return '<span class="chip' + (calm ? "" : " chip--cyan") + '">' + D.wx("wind") + esc(txt) + "</span>"; };
    var tempChip = function (t, lab) { return isNum(t) ? '<span class="chip">' + D.wx("temp") + t + "° " + lab + "</span>" : ""; };
    var rainChip = function (r, g) { return isNum(r) && r >= 40 ? '<span class="chip chip--warn">' + D.wx("drop") + r + "% " + F.wetWord(g).toLowerCase() + "</span>" : ""; };
    var best = function (list, score) { var b = null, bs = -1e9; list.forEach(function (g) { var s = score(g); if (s > bs) { bs = s; b = g; } }); return b ? { g: b, s: bs } : null; };

    var M = all.mlb && all.mlb.wx;
    if (M && M.games && M.games.length) {
      var FM = F.mlb, keyOf = function (g) { var t = isNum(g.sortTime) ? g.sortTime : 0; return M.date + " " + String(Math.floor(t / 100)).padStart(2, "0") + ":" + String(t % 100).padStart(2, "0"); };
      var open = M.games.filter(function (g) { return !g.dome && soon(keyOf(g), 36); });
      var b = best(open, function (g) { var k = FM.windKind(g); return (g.wind || 0) * (k === "out" || k === "in" ? 1.15 : 1) + (g.rain >= 40 ? 6 : 0) + (keyOf(g).slice(0, 10) === today ? 3 : 0); });
      if (b) {
        var g = b.g, k = FM.windKind(g), w = FM.wind(g.windLabel);
        out.push({ k: "mlb", s: b.s, spec: { sport: "mlb", g: g }, venue: FM.park(g), match: FM.name(g.away) + " at " + FM.name(g.home) + " · " + g.time,
          chips: [windChip(k === "calm" ? "Light wind" : g.wind + " mph " + w, k === "calm"), tempChip(g.temp, "at first pitch"), rainChip(g.rain)].filter(Boolean),
          cap: "Wind drawn against " + FM.park(g) + "'s real field layout at the forecast angle.", href: D.u("/mlb/") + "#g=" + encodeURIComponent(g.id),
          label: "3D view of " + FM.park(g) + (k === "calm" ? " in light wind" : " with the wind blowing " + w) });
      }
    }
    var N = all.nfl && all.nfl.wx;
    if (N && N.games && N.games.length) {
      var FN = F.nfl, nKey = function (g) { var s = String(g.sortTime || ""); return s.slice(0, 10) + " " + s.slice(10, 15); };
      var b2 = best(N.games.filter(function (g) { return !g.dome && soon(nKey(g), 100); }), function (g) {
        var dAway = Math.max(0, (mins(nKey(g)) - nowM) / 1440); return (g.wind || 0) * 1.1 + (g.rain >= 40 ? 6 : 0) + (nKey(g).slice(0, 10) === today ? 4 : 0) - dAway * 2; });
      if (b2) {
        var n = b2.g, calm = !isNum(n.wind) || n.wind < 4;
        out.push({ k: "nfl", s: b2.s, spec: { sport: "nfl", g: n }, venue: FN.venue(n), match: FN.name(n.away) + " " + F.vs(n, 1) + " " + FN.name(n.home) + " · " + (n.day || "") + " " + n.time,
          chips: [windChip(calm ? "Light wind" : n.wind + " mph · " + FN.axis(n), calm), tempChip(n.temp, "at kickoff"), rainChip(n.rain, n)].filter(Boolean),
          cap: F.windCap(n), href: D.u("/nfl/") + "#g=" + encodeURIComponent(n.id),
          label: "3D view of " + FN.venue(n) });
      }
    }
    var C = all.cfb && all.cfb.wx;
    if (C && C.games && C.games.length) {
      var cKey = function (g) { var d = Date.parse(g.sortTime || ""); return isNaN(d) ? "" : etKey(new Date(d)); };
      var b3 = best(C.games.filter(function (g) { return !g.dome && soon(cKey(g), 100); }), function (g) {
        var dAway = Math.max(0, (mins(cKey(g)) - nowM) / 1440); return (g.wind || 0) + (g.rain >= 40 ? 6 : 0) + (cKey(g).slice(0, 10) === today ? 4 : 0) - dAway * 2 - (g.fcs ? 3 : 0); });
      if (b3) {
        var c = b3.g, cc = !isNum(c.wind) || c.wind < 3, stad = String(c.stadium || "").split("·")[0].trim();
        out.push({ k: "cfb", s: b3.s, spec: { sport: "cfb", g: c }, venue: stad, match: (c.bowl ? c.bowl + " · " : "") + c.away + " " + F.vs(c, 1) + " " + c.home + " · " + (c.day || "") + " " + (c.time || ""),
          chips: [windChip(cc ? "Light wind" : c.wind + " mph " + (c.windClass ? "· " + F.cfb.axis(c) : F.windFrom(c)), cc), tempChip(c.temp, "at kickoff"), rainChip(c.rain, c)].filter(Boolean),
          cap: F.windCap(c), href: D.u("/cfb/") + "#g=" + encodeURIComponent(c.id),
          label: "3D view of " + stad });
      }
    }
    var R = all.nascar && all.nascar.wx, rc = R && R.race;
    if (rc && !R.waiting && rc.shape && (rc.shape.path || /^(oval|flat|paperclip|bullring|trioval|quadoval|dshape|egg|dogleg)$/.test(rc.shape.kind || ""))) {
      var raceDay = rc.day === D.longDate(today);
      out.push({ k: "nascar", s: (raceDay ? 14 : rc.inWindow ? 5 : 1) + (rc.wind || 0) * 0.4, spec: { sport: "nascar", g: rc }, venue: rc.track, match: rc.name + " · " + String(rc.day || "").split(",")[0] + (rc.tba ? "" : " " + (rc.time || "")),
        chips: rc.inWindow ? [tempChip(rc.temp, rc.temp >= 88 ? "· hot track" : "at the green flag"), '<span class="chip">' + D.wx("wind") + rc.wind + " mph" + (isNum(rc.gust) ? ", gusts " + rc.gust : " wind") + "</span>", rainChip(rc.rain)].filter(Boolean) : ['<span class="chip">Race-day forecast not in range yet</span>'],
        cap: (rc.shape.path ? "The track as it lies on the ground (map data © OpenStreetMap contributors)." : "Drawn from the track's layout, length and banking.") + " The forecast has no wind direction, so wind shows in the flag.", href: D.u("/nascar/"),
        label: "3D view of " + rc.track });
    }
    var P = all.pga && all.pga.wx, ev = P && P.event;
    if (ev && ev.hole && !P.waiting) {
      var rd = null, r1 = /^(\d{4})-(\d{2})-(\d{2})/.exec(ev.r1 || "");
      (P.rounds || []).forEach(function (r, i) {
        if (rd || !r.inWindow || !r1) return;
        var day = new Date(Date.UTC(+r1[1], +r1[2] - 1, +r1[3] + i, 12)).toISOString().slice(0, 10);
        if (day >= today) rd = { r: r, today: day === today };
      });
      out.push({ k: "pga", s: rd ? (rd.today ? 6 : 3) + (rd.r.wind || 0) * 0.5 : 1, spec: { sport: "pga", g: rd ? { wind: rd.r.wind, gust: rd.r.gust, rain: rd.r.rain } : { wind: 6 }, event: ev },
        venue: "No. " + ev.hole.n + " at " + ev.course, match: ev.name + " · par " + ev.hole.par + ", " + ev.hole.yds + " yards",
        chips: rd ? ['<span class="chip chip--cyan">' + D.wx("wind") + esc(rd.r.name.split(" · ")[0]) + ": " + rd.r.wind + " mph" + (isNum(rd.r.gust) ? ", gusts " + rd.r.gust : " wind") + "</span>"] : ['<span class="chip">Round forecasts not in range yet</span>'],
        cap: "Drawn from the hole's par, length, dogleg and water: an illustration, not a survey. The flag shows wind speed.", href: D.u("/pga/"),
        label: "3D illustration of hole " + ev.hole.n + " at " + ev.course });
    }
    return out.sort(function (a, b) { return b.s - a.s; });
  }

  /* how many sixths of a row each sport's card takes: in-season sports fill the
     first rows, the rest sit below them, and no row is left half empty */
  function fit() {
    var F6 = { 1: [6], 2: [3, 3], 3: [2, 2, 2], 4: [3, 3, 3, 3], 5: [3, 3, 2, 2, 2] };
    var on = D.SPORTS.filter(function (s) { return s.season.on; }).length;
    return (F6[on] || []).concat(F6[D.SPORTS.length - on] || []);
  }

  window.H = { load: load, status: status, fit: fit, pickCard: pickCard, pickRow: pickRow, deskNow: deskNow, recordLine: recordLine, watchOf: watchOf, watchItem: watchItem, featured: featured };
})();
