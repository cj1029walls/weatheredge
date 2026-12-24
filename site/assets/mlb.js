/* DFSRADAR · MLB renderers shared by the MLB weather page and the MLB props desk.
 *   M.card(g, ctx)      one game card (Roth-style: four big numbers + the hours around first pitch)
 *   M.detail(g, ctx)    the full game view (sheet)          -> html; call M.afterDetail(root, g) once it's in the DOM
 *   M.gameProps(g, ctx) props in this game (PRO rows, the free #1 if it's here)
 * ctx = { d: /data.json, pd: /pro/data.json|null, member: bool, freeKey: "player|game" }
 */
(function () {
  "use strict";
  var D = window.DR, F = window.F, esc = D.esc, isNum = D.isNum;
  var FM = F.mlb;

  function teams(g) { return esc(FM.name(g.away)) + ' <span class="at">at</span> ' + esc(FM.name(g.home)); }
  function where(g) { return esc(g.park) + (FM.city(g.home) ? " · " + esc(FM.city(g.home)) : ""); }
  function pk(g) { return esc(FM.park(g)); }
  function hrTone(v) { return !isNum(v) ? "dim" : v >= 5 ? "good" : v <= -5 ? "cool" : "muted"; }

  function hourRows(detail) {
    var rows = [
      { k: "Rain", f: function (h) { return isNum(h.rain) ? h.rain + "%" : null; }, cls: function (h) { return D.rainCls(h.rain); } },
      { k: "Temp", f: function (h) { return isNum(h.t) ? h.t + "°" : null; } },
      { k: "Wind" + (detail ? " mph" : ""), f: function (h) { return isNum(h.w) ? h.w : null; } },
      { k: "Dir", f: function (h) { return h.dir || null; } }
    ];
    if (detail) {
      rows.push({ k: "Dew pt", f: function (h) { return isNum(h.dew) ? h.dew + "°" : null; } });
      rows.push({ k: "Humidity", f: function (h) { return isNum(h.rh) ? h.rh + "%" : null; } });
    }
    return rows;
  }

  function delayChip(g) {
    var dl = g.delay && FM.delay[g.delay.level];
    return dl ? '<span class="chip chip--' + dl[1] + '">' + dl[0] + "</span>" : "";
  }

  /* ------------------------------------------------------------ card */
  function card(g, ctx) {
    var started = FM.started(ctx.d, g);
    var head = '<div class="gc__h"><div><div class="gc__teams">' + teams(g) + '</div><div class="gc__where">' + where(g) + "</div></div>" +
      '<div class="gc__when"><div class="t">' + esc(g.time) + '</div><div class="l">' + (started ? "Underway" : "First pitch") + "</div></div></div>";
    if (g.dome) {
      return '<article class="gc gc--dome" id="g-' + esc(g.id) + '" data-id="' + esc(g.id) + '">' + head +
        '<div class="gc__impact" style="border-top:1px solid var(--line2)"><div class="row" style="gap:14px">' + D.parkWind(0, 0, true, 44) +
        '<div><div style="font:700 16px/1.3 var(--display)">Roof closed, so the weather stays out</div><div class="small dim">Outside: ' +
        g.temp + "°, " + ((g.outside || {}).wind || 0) + " mph wind" + (g.outside && g.outside.sky ? ", " + esc(g.outside.sky.toLowerCase()) : "") + "</div></div></div></div>" +
        foot(g, ctx) + "</article>";
    }
    var k = FM.windKind(g);
    var windL = k === "calm" ? "Light wind" : F.cap(FM.wind(g.windLabel, true));
    var dly = g.delay && FM.delay[g.delay.level];
    var rainL = dly ? dly[0] + (isNum(g.delay.pct) && g.delay.pct > (g.rain || 0) ? " · peaks " + g.delay.pct + "%" : "") : "Rain chance";
    var rainCls = g.delay && FM.delay[g.delay.level] ? FM.delay[g.delay.level][1] : "";
    var fx = fxTile(g);
    var tiles =
      tile('<span class="ico" aria-hidden="true">' + D.sky(g) + "</span>", g.temp + "°", g.sky ? esc(g.sky) : "At first pitch") +
      tile(D.parkWind(g.windAngle, g.wind, false, 52), (isNum(g.wind) ? g.wind : "—") + "<small>mph</small>", esc(windL) + (gusty(g) ? ", gusts " + g.gust : ""), k === "out" && g.wind >= 8 ? "good" : "") +
      tile('<span class="ico" aria-hidden="true">' + D.wx("drop") + "</span>", (isNum(g.rain) ? g.rain : "—") + "%", rainL, rainCls) +
      tile('<span class="ico" aria-hidden="true">' + D.wx("ball") + "</span>", fx[0], fx[1]);
    var chips = [];
    if (started) chips.push('<span class="chip">Underway</span>');
    var pw = g.parkFx || {};
    if (isNum(pw.wind) && pw.wind >= 20 && (k === "out" || k === "in") && g.wind >= 8) chips.push('<span class="chip" title="10 mph straight out is worth ' + D.signed(pw.wind, 0, "%") + " home runs here, " + D.signed(pw.windLg, 0, "%") + ' in the average park">Wind matters more here</span>');
    return '<article class="gc" id="g-' + esc(g.id) + '" data-id="' + esc(g.id) + '">' + head +
      '<div class="gc__tiles">' + tiles + "</div>" +
      D.hourly(g.hourly || [], hourRows(false)) +
      (chips.length ? '<div class="gc__impact"><div class="chips">' + chips.join("") + "</div></div>" : "") +
      foot(g, ctx) + "</article>";
  }
  function gusty(g) { return isNum(g.gust) && isNum(g.wind) && g.gust >= g.wind + 8 && g.gust >= 20; }
  /* what the forecast is worth in home runs, against the park's own usual weather */
  function fxTile(g) {
    var v = g.hr;
    return !isNum(v) ? ["—", "No effect on file"] : Math.abs(v) < 3 ? ["Normal", "Home runs in this weather"] : ['<span class="' + hrTone(v) + '">' + D.signed(v, 0, "%") + "</span>", "Home runs in this weather"];
  }
  function tile(ico, v, l, lcls) {
    return '<div class="gc__tile">' + ico + '<div style="min-width:0"><div class="v">' + v + '</div><div class="l ' + (lcls || "") + '">' + l + "</div></div></div>";
  }
  function foot(g, ctx) {
    var n = ctx.pd ? propCount(g, ctx.pd) : 0;
    return '<div class="gc__foot"><button class="dr-link" type="button" data-open="' + esc(g.id) + '">Full forecast &amp; history →</button>' +
      (n ? '<a class="small dim" href="' + D.u("/props/mlb/") + "#game=" + encodeURIComponent(g.away + "@" + g.home) + '">' + n + " priced props</a>" :
        (isNum(g.total) ? '<span class="small dim">Books\' total ' + g.total + "</span>" : "")) + "</div>";
  }

  /* ------------------------------------------------------------ PRO join */
  function proGame(g, pd) {
    if (!pd || !pd.games) return null;
    for (var i = 0; i < pd.games.length; i++) if (pd.games[i].gamePk && pd.games[i].gamePk === g.gamePk) return pd.games[i];
    return null;
  }
  function batters(pg) {
    var out = [];
    if (!pg || !pg.lineup) return out;
    Object.keys(pg.lineup).forEach(function (t) { (pg.lineup[t] || []).forEach(function (b) { out.push(b); }); });
    out.sort(function (a, b) { return (b.prob || 0) - (a.prob || 0); });
    return out;
  }
  function kFor(pg, pd) {
    if (!pg || !pd || !pd.kprops) return [];
    return pd.kprops.filter(function (k) { return k.pitcher === pg.spAway || k.pitcher === pg.spHome; });
  }
  function propCount(g, pd) {
    var pg = proGame(g, pd);
    if (!pg) return 0;
    return batters(pg).filter(function (b) { return D.validOdds(b.price); }).length + kFor(pg, pd).filter(function (k) { return isNum(k.line); }).length;
  }

  /* ------------------------------------------------------------ detail */
  function statTile(v, l, s) { return '<div class="stat"><div class="stat__v">' + v + '</div><div class="stat__l">' + l + "</div>" + (s ? '<div class="stat__s">' + s + "</div>" : "") + "</div>"; }

  function detail(g, ctx) {
    var k = FM.windKind(g);
    var h = [];
    h.push('<div class="sec"><div class="ph__eyebrow" style="margin-bottom:8px">' + esc(g.time) + " · " + where(g) + "</div>" +
      '<h2 style="font-size:clamp(24px,3vw,32px)">' + teams(g) + "</h2>" +
      '<div class="chips mt12">' + (g.dome ? '<span class="chip">Roof closed</span>' : "") + delayChip(g) +
      (isNum(g.total) ? '<span class="chip">Books\' total ' + g.total + "</span>" : "") + "</div></div>");

    /* conditions */
    h.push('<div class="sec"><div class="sec__h"><h3 class="sec__title">At first pitch</h3></div><div class="stats">' +
      statTile(D.sky(g) + g.temp + "°", "Temperature", esc(g.sky || "")) +
      statTile((isNum(g.wind) ? g.wind : "—") + "<small>mph</small>", "Wind", g.dome ? "Roof closed" : esc(F.cap(FM.wind(g.windLabel))) + (g.dir ? " (from " + esc(g.dir) + ")" : "") + (gusty(g) ? ", gusts " + g.gust : "")) +
      statTile((isNum(g.rain) ? g.rain : "—") + "<small>%</small>", "Rain chance", g.delay && FM.delay[g.delay.level] ? FM.delay[g.delay.level][0] + (isNum(g.delay.pct) ? " — peaks " + g.delay.pct + "% in the game window" : "") : "No delay concern") +
      statTile((isNum(g.dew) ? g.dew : "—") + "°", "Dew point", isNum(g.rh) ? g.rh + "% humidity" : "") +
      (isNum(g.pres) ? statTile(g.pres + "<small>hPa</small>", "Pressure", isNum(g.cloud) ? g.cloud + "% cloud cover" : "") :
        isNum(g.cloud) ? statTile(g.cloud + "<small>%</small>", "Cloud cover", "") : "") +     // the National Weather Service forecasts no pressure
      "</div></div>");

    /* wind + 3D */
    if (!g.dome) {
      var windTxt = k === "calm" ? "Barely a breeze, so wind isn't a factor." :
        k === "out" ? g.wind + " mph blowing " + FM.wind(g.windLabel) + ". That helps fly balls carry." :
        k === "in" ? g.wind + " mph blowing " + FM.wind(g.windLabel) + ". That knocks fly balls down." :
        g.wind + " mph blowing " + FM.wind(g.windLabel) + ", mostly across the field.";
      var w = g.parkFx || {}, fx = !isNum(w.wind) ? "" : w.wind >= 4 ? " 10 mph straight out has been worth about " + D.signed(w.wind, 0, "%") + " home runs here, against " + D.signed(w.windLg, 0, "%") + " in the average park." :
        " Wind has hardly moved home runs here, whichever way it blows.";
      h.push('<div class="sec"><div class="sec__h"><div><h3 class="sec__title">Wind at ' + pk(g) + '</h3><p class="sec__sub">' + esc(windTxt) + fx + "</p></div>" +
        D.btn3d("View in 3D") + "</div>" +
        '<div class="card card--flat" style="padding:18px;display:flex;align-items:center;justify-content:center;min-height:220px;position:relative;overflow:hidden" data-3d-box>' +
        '<div data-flat style="width:100%;display:flex;justify-content:center">' + D.parkWindBig(g.windAngle, g.wind, false) + '</div></div></div>');
    }

    /* hourly */
    h.push('<div class="sec"><div class="sec__h"><div><h3 class="sec__title">Hour by hour</h3><p class="sec__sub">Eastern time, first-pitch hour highlighted.</p></div></div>' +
      '<div class="card card--flat" style="padding:10px 14px">' + D.hourly(g.hourly || [], hourRows(true), { full: true }) + "</div></div>");

    /* what it is worth */
    if (!g.dome && isNum(g.hr)) {
      var quiet = Math.abs(g.hr) < 3 && Math.abs(g.runs || 0) < 3;
      h.push('<div class="sec"><div class="sec__h"><div><h3 class="sec__title">What this weather does to a game</h3><p class="sec__sub">' +
        (quiet ? "Next to nothing: this is close to the usual weather here." : "Against the usual weather at " + pk(g) + (g.parkFx && isNum(g.parkFx.temp) ? ", where first pitch averages " + g.parkFx.temp + "°." : ".")) + "</p></div></div>" +
        '<div class="grid g2"><div class="card card--flat card--pad">' + bar("Home runs", g.hr) + bar("Runs", g.runs) + bar("Strikeouts", null, "Don't move with weather") + "</div>" +
        '<div class="card card--flat card--pad"><p class="muted" style="margin:0">Two things move the ball: heat, which is worth the same everywhere, and wind blowing out or in, which is worth more at some parks than others. Measured on every open-air game since ' + ((ctx.d && ctx.d.since) || 2015) + ". Forecast wind is marked down a little first, because it mostly comes in lighter.</p>" +
        '<p class="small dim mt12">Replayed on seasons it hadn\'t seen: on the days it said home runs would run 11% high, they ran 12% high. On the days it said 19% low, 20% low.</p></div></div></div>');
    }

    /* starters and umpire */
    var mu = matchup(g);
    if (mu) h.push(mu);

    /* props in this game */
    h.push('<div class="sec" data-game-props>' + gameProps(g, ctx) + "</div>");

    /* past games in weather like it: history, not a forecast */
    if (g.matches && g.matches.length > 2) {
      var rows = g.matches.map(function (m) {
        var dd = String(m.d || "");
        var date = dd.length === 8 ? dd.slice(4, 6) + "/" + dd.slice(6, 8) + "/" + dd.slice(0, 4) : esc(dd);
        return "<tr><td>" + date + '</td><td class="num">' + m.t + '°</td><td class="num">' + m.w + ' mph</td><td class="num">' + m.r + '</td><td class="num">' + m.hr + "</td></tr>";
      }).join("");
      h.push('<div class="sec"><div class="sec__h"><div><h3 class="sec__title">Past games here in this weather</h3><p class="sec__sub">' +
        (isNum(g.hrGm) && isNum(g.hrPark) ? D.plural(g.sample, "game") + " within " + esc(g.note) + ": " + D.fixed(g.hrGm, 1) + " home runs and " + D.fixed(g.rGm, 1) + " runs a game, against " + D.fixed(g.hrPark, 1) + " and " + D.fixed(g.rPark, 1) + " here normally. " : "") +
        "For the record, not a forecast: samples this small haven't predicted the next game." + (g.sample > g.matches.length ? " The latest " + g.matches.length + ":" : "") + "</p></div></div>" +
        '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Date</th><th class="num">Temp</th><th class="num">Wind</th><th class="num">Runs</th><th class="num">HR</th></tr></thead><tbody>' +
        rows + "</tbody></table></div></div>");
    }
    return h.join("");
  }

  function bar(label, v, note) {
    return isNum(v) && Math.abs(v) >= 3 ? D.impact(label, v) : '<div class="imp"><span class="k">' + esc(label) + '</span><span class="small dim" style="grid-column:span 2">' + (note || "No real change") + "</span></div>";
  }

  /* "strikeouts up 4%, walks down 8%" for the plate umpire; the two things umpires do move */
  function zoneTxt(u) {
    var t = [["strikeouts", u.k], ["walks", u.bb]].filter(function (x) { return isNum(x[1]) && Math.abs(x[1]) >= 1; })
      .map(function (x) { return x[0] + " " + (x[1] > 0 ? "up " : "down ") + Math.abs(Math.round(x[1])) + "%"; });
    return t.length ? t.join(", ") : "an average zone";
  }

  function matchup(g) {
    var P = g.pitchers || {}, parts = [], y = 0;
    var pr = ["away", "home"].map(function (sd) {
      var p = P[sd];
      if (!p || !p.name) return "";
      if (p.since) y = Math.max(y, p.since);
      return '<tr><td class="who">' + esc(p.name) + (p.hand ? ' <span class="dim">' + esc(p.hand) + "HP</span>" : "") + "<small>" + esc(FM.name(g[sd])) + (isNum(p.ip) ? " · " + D.fixed(p.ip, 0) + " innings since " + p.since : " · few innings in the last two seasons") + "</small></td>" +
        [[p.era, 2], [p.k9, 1], [p.hr9, 2]].map(function (x) { return '<td class="num">' + (isNum(x[0]) ? x[0].toFixed(x[1]) : "—") + "</td>"; }).join("") + "</tr>";
    }).join("");
    if (pr) parts.push('<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Starting pitcher</th><th class="num">ERA</th><th class="num">K/9</th><th class="num">HR/9</th></tr></thead><tbody>' + pr + "</tbody></table></div>");
    var u = g.ump;
    if (u && u.name) parts.push('<div class="note mt16">' + D.IC.info + "<div><b>Behind the plate: " + esc(u.name) + ".</b> " + (u.n ? F.cap(zoneTxt(u)) + " against the average umpire, over " + u.n + " games. " : "") +
      "Umpires move strikeouts and walks. They don't move home runs.</div></div>");
    return !parts.length ? "" : '<div class="sec"><div class="sec__h"><div><h3 class="sec__title">On the mound and behind the plate</h3><p class="sec__sub">This season and last.</p></div></div>' + parts.join("") + "</div>";
  }

  /* ------------------------------------------------------------ props in this game */
  function gameProps(g, ctx) {
    var head = '<div class="sec__h"><div><h3 class="sec__title">Props in this game</h3><p class="sec__sub">Our chance beside the books\' price as last pulled.</p></div>' +
      '<a class="sec__more" href="' + D.u("/props/mlb/") + "#game=" + encodeURIComponent(g.away + "@" + g.home) + '">Open in MLB props →</a></div>';
    if (!ctx.pd) return head + '<div class="note">' + D.IC.info + "<div>Props load with the day's PRO card. Check back after the morning build.</div></div>";
    var pg = proGame(g, ctx.pd);
    if (!pg) return head + '<div class="note">' + D.IC.info + "<div>No props posted for this game yet.</div></div>";
    var bs = batters(pg).slice(0, 8);
    var ks = kFor(pg, ctx.pd);
    var u = g.ump || {}, env = '<div class="stats" style="margin-bottom:16px">' +
      statTile(isNum(pg.expHr) && pg.expHr ? pg.expHr.toFixed(1) : "—", "Expected home runs", isNum(pg.vsLg) ? D.signed(pg.vsLg, 0, "%") + " vs the average game" : "") +
      (isNum(g.total) ? statTile(String(g.total), "Books' total", Math.abs(g.runs || 0) >= 3 ? "The weather is worth " + D.signed(g.runs, 0, "%") + " runs" : "Normal scoring weather") : "") +
      (u.name && u.n ? statTile('<span style="font-size:20px">' + esc(u.name) + "</span>", "Plate umpire", F.cap(zoneTxt(u))) : "") + "</div>";
    if (!ctx.member) {
      var free = bs.filter(function (b) { return ctx.freeKey && ctx.freeKey === b.player + "|" + b.game; })[0];
      var n = bs.length + ks.length;
      var t = free ? '<div class="tbl-wrap"><table class="tbl"><tbody>' + hrRow(free, true) + "</tbody></table>" + D.lockbar({ count: n - 1, what: "more prop" }) + "</div>"
        : '<div class="tbl-wrap">' + D.lockbar({ title: n ? D.plural(n, "prop") + " priced in this game, unlocked with PRO" : "Unlock this game's props with PRO" }) + "</div>";
      return head + env + t;
    }
    var rows = bs.map(function (b) { return hrRow(b, false); }).join("");
    var krows = ks.map(function (k) {
      return '<tr><td class="who">' + esc(k.pitcher) + "<small>" + esc(k.team) + " vs " + esc(k.opp) + "</small></td>" +
        '<td class="num"><b>' + D.fixed(k.proj, 1) + '</b> <span class="dim">K</span></td>' +
        '<td class="num">' + (isNum(k.line) ? k.line + ' <span class="dim">o' + D.odds(k.over) + " / u" + D.odds(k.under) + "</span>" : '<span class="dim">no line</span>') + "</td>" +
        '<td class="num">' + (isNum(k.diff) ? '<span class="edge ' + (k.diff >= 0.5 ? "edge--pos" : k.diff <= -0.5 ? "edge--neg" : "edge--flat") + '">' + D.signed(k.diff, 1) + "</span>" : "—") + "</td></tr>";
    }).join("");
    return head + env +
      (rows ? '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Hitter · home run</th><th class="num">Our chance</th><th class="num">Books</th><th class="num">Edge</th></tr></thead><tbody>' + rows + "</tbody></table></div>" : "") +
      (krows ? '<div class="tbl-wrap mt16"><table class="tbl"><thead><tr><th>Pitcher · strikeouts</th><th class="num">Our projection</th><th class="num">Books\' line</th><th class="num">Diff</th></tr></thead><tbody>' + krows + "</tbody></table></div>" : "");
  }
  function hrRow(b, isFree) {
    return '<tr><td class="who">' + esc(b.player) + (isFree ? ' <span class="chip chip--free">FREE PICK</span>' : "") + "<small>" + esc(b.team) + (b.order ? " · bats " + D.ordinal(b.order) : "") + " · vs " + esc(b.sp || "TBD") + "</small></td>" +
      '<td class="num"><b>' + D.pct(b.prob) + "</b></td>" +
      '<td class="num">' + (D.validOdds(b.price) ? D.odds(b.price) + ' <span class="dim">' + D.pct(b.implied) + "</span>" : '<span class="dim">no price</span>') + "</td>" +
      '<td class="num">' + (isNum(b.edge) ? '<span class="edge ' + (b.edge >= 2 ? "edge--pos" : b.edge <= -2 ? "edge--neg" : "edge--flat") + '">' + D.signed(b.edge, 1) + "</span>" : "—") + "</td></tr>";
  }

  /* ------------------------------------------------------------ 3D view */
  var v3 = null;
  function afterDetail(root, g) {
    var btn = root.querySelector("[data-3d]"), box = root.querySelector("[data-3d-box]");
    if (!btn || !box) return;
    var k = FM.windKind(g), park = FM.park(g), w = FM.wind(g.windLabel);
    v3 = D.view3d({ auto: true, onLabel: "Show the diagram", btn: btn, box: box, flat: box.querySelector("[data-flat]"), spec: { sport: "mlb", g: g },
      chips: ['<span class="chip' + (k === "calm" ? "" : " chip--cyan") + '">' + D.wx("wind") + (k === "calm" ? "Light wind" : g.wind + " mph " + esc(w)) + "</span>",
        '<span class="chip">' + (isNum(g.temp) ? g.temp + "°" : "") + " at first pitch</span>"],
      cap: "Wind drawn against " + park + "'s real field layout at the forecast angle. Walls are shown 1.5× taller so they read, and the stands are not a likeness.",
      label: "3D view of " + park + (k === "calm" ? " in light wind" : " with the wind blowing " + w) });
  }
  function dispose() { if (v3) v3.close(); v3 = null; }

  window.M = { zoneTxt: zoneTxt, card: card, detail: detail, afterDetail: afterDetail, dispose: dispose, gameProps: gameProps, proGame: proGame, batters: batters, kFor: kFor, propCount: propCount, hrRow: hrRow };
})();
