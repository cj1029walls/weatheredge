/* DFSRADAR · NFL renderers shared by the NFL weather page and the NFL props desk.
 *   N.card(g, ctx) · N.detail(g, ctx) · N.gameProps(g, ctx)
 * ctx = { d: /nfl/data.json, pro: /pro/nfl.json|null, member: bool, freeKey }
 */
(function () {
  "use strict";
  var D = window.DR, F = window.F, esc = D.esc, isNum = D.isNum, FN = F.nfl;

  function teams(g) { return esc(FN.name(g.away)) + ' <span class="at">' + F.vs(g, 1) + "</span> " + esc(FN.name(g.home)); }
  function where(g) { var c = FN.city(g); return esc(FN.venue(g)) + (c ? " · " + esc(c) : g.neutral ? " · " + esc(String(g.stadium).split("·")[1] || "").trim() : ""); }
  function when(g) { return esc((g.stage ? g.stage + " · " : "") + (g.day || "") + " · " + g.time); }
  function real(g) { return { from: g.windDir, bearing: g.bearing }; }        // the field's true direction, when the feed has it
  function axWord(ax) { return ax == null ? "" : ax >= 60 ? "cross" : ax <= 30 ? "down" : "angled"; }
  function statTile(v, l, s) { return '<div class="stat"><div class="stat__v">' + v + '</div><div class="stat__l">' + l + "</div>" + (s ? '<div class="stat__s">' + s + "</div>" : "") + "</div>"; }
  function tile(ico, v, l, lcls) { return '<div class="gc__tile">' + ico + '<div style="min-width:0"><div class="v">' + v + '</div><div class="l ' + (lcls || "") + '">' + l + "</div></div></div>"; }

  function hourRows(detail, g) {
    var r = [
      { k: g.wet === "mix" ? "Rain/\u200bsnow" : F.wetWord(g), f: function (h) { return isNum(h.rain) ? h.rain + "%" : null; }, cls: function (h) { return D.rainCls(h.rain); } },
      { k: "Temp", f: function (h) { return isNum(h.t) ? h.t + "°" : null; } },
      { k: "Wind" + (detail ? " mph" : ""), f: function (h) { return isNum(h.w) ? h.w : null; } },
      { k: "Vs field", f: function (h) { return h.ax == null ? null : axWord(h.ax); } }
    ];
    if (detail && (g.hourly || []).some(function (h) { return isNum(h.g); })) r.splice(3, 0, { k: "Gusts", f: function (h) { return isNum(h.g) ? h.g : null; } });
    if (detail) r.push({ k: "Humidity", f: function (h) { return isNum(h.rh) ? h.rh + "%" : null; } });
    return r;
  }

  function proGame(g, pro) {
    if (!pro || !pro.games) return null;
    for (var i = 0; i < pro.games.length; i++) if (pro.games[i].away === g.away && pro.games[i].home === g.home) return pro.games[i];
    return null;
  }
  function leansFor(g, pro) {
    if (!pro || !pro.leans) return [];
    var key = g.away + "@" + g.home;
    return F.nfl.picks(pro).filter(function (p) { return p.game === key; });
  }

  /* ------------------------------------------------------------ card */
  function card(g, ctx) {
    var ph = FN.phase(g), tz = ctx.d && ctx.d.tz;
    var head = '<div class="gc__h"><div><div class="gc__teams">' + teams(g) + '</div><div class="gc__where">' + where(g) + "</div></div>" +
      '<div class="gc__when"><div class="t">' + esc(g.time) + '</div><div class="l">' + esc(D.PHASE[ph] || g.day || "Kickoff") + "</div></div></div>";
    var n = leansFor(g, ctx.pro).length;
    var foot = '<div class="gc__foot"><button class="dr-link" type="button" data-open="' + esc(g.id) + '">Full forecast &amp; history →</button>' +
      (n ? '<a class="small dim" href="' + D.u("/props/nfl/") + "#game=" + encodeURIComponent(g.away + "@" + g.home) + '">' + D.plural(n, "call") + "</a>" : "") + "</div>";
    if (g.dome) {
      return '<article class="gc gc--dome" id="g-' + esc(g.id) + '">' + head +
        '<div class="gc__impact" style="border-top:1px solid var(--line2)"><div class="row" style="gap:14px">' + D.fieldWind(0, 0, true, 44) +
        '<div><div style="font:700 16px/1.3 var(--display)">Roof closed, so the weather stays out</div><div class="small dim">' +
        (isNum(g.ptsGm) && g.sample ? g.ptsGm + " points per game indoors here (" + g.sample + " games)" : "Indoor game") + "</div></div></div></div>" + foot + "</article>";
    }
    var dl = FN.delayOf(g);
    var rainL = dl ? dl[0] : F.wetWord(g) + " chance";
    var tiles =
      tile('<span class="ico" aria-hidden="true">' + D.sky(g) + "</span>", g.temp + "°", g.sky ? esc(g.sky) : "At kickoff") +
      tile(D.fieldWind(g.ax, g.wind, false, 52, real(g)), (isNum(g.wind) ? g.wind : "—") + "<small>mph</small>", esc(F.cap(FN.axis(g))) + (F.gusty(g) ? " · gusts " + g.gust : ""), g.wind >= 15 ? "warn" : "") +
      tile('<span class="ico" aria-hidden="true">' + D.wx(g.wet === "snow" ? "snow" : "drop") + "</span>", (isNum(g.rain) ? g.rain : "—") + "%", rainL, dl ? dl[1] : "") +
      tile('<span class="ico" aria-hidden="true">' + D.wx("football") + "</span>", F.fxTile(g)[0], F.fxTile(g)[1]);
    var chips = [];
    ((g.edge && g.edge.badges) || []).forEach(function (b) { chips.push('<span class="chip" title="' + esc(b.txt) + '">' + esc(F.cap(b.k.toLowerCase())) + " · " + esc(b.team) + "</span>"); });
    if (isNum(g.total)) chips.push('<span class="chip">Total ' + g.total + "</span>");
    return '<article class="gc" id="g-' + esc(g.id) + '">' + head + '<div class="gc__tiles">' + tiles + "</div>" + D.hourly(g.hourly || [], hourRows(false, g), { tz: tz }) +
      (chips.length ? '<div class="gc__impact"><div class="chips">' + chips.join("") + "</div></div>" : "") + foot + "</article>";
  }

  /* ------------------------------------------------------------ detail */
  function detail(g, ctx) {
    var h = [];
    var badges = ((g.edge && g.edge.badges) || []).map(function (b) { return '<span class="chip">' + esc(b.txt) + "</span>"; }).join("");
    h.push('<div class="sec"><div class="ph__eyebrow" style="margin-bottom:8px">' + when(g) + " · " + where(g) + "</div>" +
      '<h2 style="font-size:clamp(24px,3vw,32px)">' + teams(g) + "</h2>" +
      '<div class="chips mt12">' + (g.dome ? '<span class="chip">Roof closed</span>' : "") + (isNum(g.total) ? '<span class="chip">Total ' + g.total + "</span>" : "") +
      D.phaseChip(FN.phase(g)) + badges + "</div></div>");

    h.push('<div class="sec"><div class="sec__h"><h3 class="sec__title">At kickoff</h3></div><div class="stats">' +
      statTile(D.sky(g) + g.temp + "°", "Temperature", esc(g.sky || "")) +
      statTile((isNum(g.wind) ? g.wind : "—") + "<small>mph</small>", "Wind", esc(F.cap(FN.axis(g))) + (isNum(g.gust) && g.gust > g.wind ? ", gusts to " + g.gust : "")) +
      statTile((isNum(g.rain) ? g.rain : "—") + "<small>%</small>", F.wetWord(g) + " chance", FN.delayOf(g) ? FN.delayOf(g)[0] + (isNum(g.delay.pct) ? " — up to " + g.delay.pct + "%" : "") : g.dome ? "" : "Dry") +
      statTile((isNum(g.dew) ? g.dew : "—") + "°", "Dew point", isNum(g.rh) ? g.rh + "% humidity" : "") +
      (isNum(g.pres) ? statTile(g.pres + "<small>hPa</small>", "Pressure", "") : "") + "</div></div>");     // the National Weather Service forecasts none

    if (!g.dome) {
      var end = F.windEnd(g), from = F.windFrom(g);
      var wtxt = !isNum(g.wind) || g.wind < 4 ? "Barely a breeze." : g.wind + " mph" + (from ? " " + from : "") + (isNum(g.gust) && g.gust > g.wind ? ", gusting to " + g.gust : "") + ": " + (g.windClass === "cross" ? "a crosswind."
        : g.windClass === "along" ? "straight down the field" + (end ? " toward the " + end + " end" : "") + ". Each team has it at its back for about half the game." : g.windClass === "angled" ? "quartering across the field." : "its direction against this field isn't on file.");
      h.push('<div class="sec"><div class="sec__h"><div><h3 class="sec__title">Wind at ' + esc(FN.venue(g)) + '</h3><p class="sec__sub">' + esc(wtxt) + "</p></div>" + D.btn3d("View in 3D") + "</div>" +
        '<div class="card card--flat" style="padding:18px;display:flex;justify-content:center;overflow:hidden" data-3d-box><div data-flat style="width:100%;display:flex;justify-content:center">' + D.fieldWindBig(g.ax, g.wind, false, real(g)) + "</div></div></div>");
    }
    if (g.hourly && g.hourly.length) h.push('<div class="sec"><div class="sec__h"><div><h3 class="sec__title">Hour by hour</h3><p class="sec__sub">Kickoff hour highlighted' + (ctx.d && ctx.d.tz ? ", Eastern time" : "") + ".</p></div></div>" +
      '<div class="card card--flat" style="padding:10px 14px">' + D.hourly(g.hourly, hourRows(true, g), { full: true, tz: ctx.d && ctx.d.tz }) + "</div></div>");

    if (g.fx) {
      var N0 = (ctx.d && ctx.d.fxN) || {}, any = Math.min(g.fx.pts || 0, g.fx.pass || 0, g.fx.kick || 0) <= -3;
      h.push('<div class="sec"><div class="sec__h"><div><h3 class="sec__title">What this forecast does to a game</h3><p class="sec__sub">' +
        (any ? "Against a calm, mild, dry day, " : "Next to nothing: this is close to a calm, mild, dry day. ") +
        (any ? "measured on " + (N0.games || 2000).toLocaleString("en-US") + " outdoor games since 2015. Strong wind mostly comes in lighter than forecast, so it's marked down first." : "Wind, rain and snow are what move NFL games.") + "</p></div></div>" +
        '<div class="grid g2"><div class="card card--flat card--pad">' + F.fxBars([["Points", g.fx.pts], ["Passing yards", g.fx.pass], ["Receiving yards", g.fx.rec], ["Kicking points", g.fx.kick], ["Rushing yards", null, "Doesn't move with weather"]]) + "</div>" +
        '<div class="card card--flat card--pad"><p class="muted" style="margin:0">The same size for every team and stadium. We tested each player\'s and each stadium\'s own record in bad weather too, and those didn\'t carry over to the next game, so nothing here leans on them.</p>' +
        '<p class="small dim mt12">Books move their lines for weather as well. Our <a href="' + D.u("/props/nfl/") + '">props board</a> shows where they haven\'t moved far enough.</p></div></div></div>');
    }

    h.push('<div class="sec" data-game-props>' + gameProps(g, ctx) + "</div>");
    if (g.matches && g.matches.length > 2) {
      var rows = g.matches.map(function (m) {
        var dd = String(m.d || ""), date = dd.length === 8 ? dd.slice(4, 6) + "/" + dd.slice(6, 8) + "/" + dd.slice(0, 4) : esc(dd);
        return "<tr><td>" + date + '</td><td class="num">' + m.t + '°</td><td class="num">' + m.w + " mph" + (m.ax != null ? ' <span class="dim">' + axWord(m.ax) + "</span>" : "") +
          '</td><td class="num">' + m.pts + '</td><td class="num">' + (m.line != null ? m.line : "—") + '</td><td class="num">' + (m.res ? '<span class="res res--' + (m.res === "over" ? "w" : m.res === "under" ? "l" : "p") + '">' + esc(m.res.toUpperCase()) + "</span>" : "—") + "</td></tr>";
      }).join("");
      h.push('<div class="sec"><div class="sec__h"><div><h3 class="sec__title">Past games here in this weather</h3><p class="sec__sub">' +
        (isNum(g.ptsGm) && isNum(g.ptsStad) ? D.plural(g.sample, "game") + " averaged " + D.fixed(g.ptsGm, 1) + " points, against " + D.fixed(g.ptsStad, 1) + " here normally. " : "") +
        "For the record, not a forecast: samples this small haven't predicted the next game." + (g.histNote ? " " + esc(g.histNote) : "") + "</p></div></div>" +
        '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Date</th><th class="num">Temp</th><th class="num">Wind</th><th class="num">Points</th><th class="num">Line</th><th class="num">O/U</th></tr></thead><tbody>' + rows + "</tbody></table></div></div>");
    }
    return h.join("");
  }

  /* ------------------------------------------------------------ props in this game */
  function oursTxt(p) { return isNum(p.ours) ? D.fixed(p.ours, p.k === "KICK" ? 1 : 0) : "—"; }
  function leanRow(p, isFree) {
    return '<tr><td class="who">' + esc(p.player) + " " + D.phaseChip(p.phase, p.gone) + (isFree ? ' <span class="chip chip--free">FREE PICK</span>' : "") + "<small>" + esc(p.team ? p.team + " · " : "") + esc(p.k === "TOTAL" ? "Both teams' points" : p.market) + "</small></td>" +
      '<td><span class="nb">' + window.P.sideTag(p.side) + (isNum(p.line) ? '<b class="tnum">' + p.line + "</b>" : "") + "</span></td>" +
      '<td class="num"><b>' + oursTxt(p) + "</b></td>" +
      '<td class="num">' + (D.validOdds(p.price) ? "<b>" + D.odds(p.price) + "</b>" + bestLine(p) : '<span class="dim">no price</span>') + "</td></tr>";
  }
  function bestLine(p) {
    var b = p.raw && p.raw.best;
    if (b && (b.line !== p.line || b.price !== p.price)) return '<div class="small" style="font-size:11.5px;color:var(--good2)">best ' + (p.side === "UNDER" ? "u" : "o") + b.line + " " + D.odds(b.price) + " · " + window.P.bookTag(b.book) + "</div>";
    return p.books ? '<div class="small dim" style="font-size:11.5px">' + D.plural(p.books, "book") + "</div>" : "";
  }
  function gameProps(g, ctx) {
    var head = '<div class="sec__h"><div><h3 class="sec__title">Props in this game</h3><p class="sec__sub">Where the books\' line still sits above our number for this weather.</p></div>' +
      '<a class="sec__more" href="' + D.u("/props/nfl/") + "#game=" + encodeURIComponent(g.away + "@" + g.home) + '">Open in NFL props →</a></div>';
    if (!ctx.pro) return head + '<div class="note">' + D.IC.info + "<div>This week's board isn't posted yet.</div></div>";
    var L = leansFor(g, ctx.pro);
    if (!L.length) {
      var strong = g.fx && (g.fx.pass <= -6 || g.fx.kick <= -6 || g.wind >= 12);
      return head + '<div class="note">' + D.IC.info + "<div>" + (strong ? "No call in this game so far. Calls post inside three days of kickoff, once the books have lines up and only where they sit above our number."
        : "No call in this game: the forecast isn't strong enough to change a number.") + "</div></div>";
    }
    var thead = "<thead><tr><th>Player · prop</th><th>Call</th><th class=\"num\">Our number</th><th class=\"num\">Books</th></tr></thead>";
    if (!ctx.member) {
      var free = L.filter(function (p) { return ctx.freeKey && ctx.freeKey === p.player + "|" + p.game + "|" + p.k; })[0];
      return head + '<div class="tbl-wrap">' + (free ? '<table class="tbl">' + thead + "<tbody>" + leanRow(free, true) + "</tbody></table>" : "") +
        D.lockbar({ count: free ? L.length - 1 : L.length, what: "call", title: free ? null : D.plural(L.length, "call") + " in this game, unlocked with PRO" }) + "</div>";
    }
    return head + '<div class="tbl-wrap"><table class="tbl">' + thead + "<tbody>" + L.map(function (p) { return leanRow(p, false); }).join("") + "</tbody></table></div>" +
      '<p class="small dim mt12">' + L.map(function (p) { return "<b>" + esc(p.player) + ":</b> " + esc(p.why); }).join("<br>") + "</p>";
  }

  /* ------------------------------------------------------------ 3D view */
  var v3 = null;
  function afterDetail(root, g) {
    var btn = root.querySelector("[data-3d]"), box = root.querySelector("[data-3d-box]");
    if (!btn || !box) return;
    var calm = !isNum(g.wind) || g.wind < 4;
    v3 = D.view3d({ auto: true, onLabel: "Show the diagram", btn: btn, box: box, flat: box.querySelector("[data-flat]"), spec: { sport: "nfl", g: g },
      chips: ['<span class="chip' + (calm ? "" : " chip--cyan") + '">' + D.wx("wind") + (calm ? "Light wind" : g.wind + " mph · " + esc(FN.axis(g))) + "</span>",
        '<span class="chip">' + (isNum(g.temp) ? g.temp + "°" : "") + " at kickoff</span>"],
      cap: F.windCap(g),
      label: "3D view of " + FN.venue(g) + (calm ? " in light wind" : " with a " + g.wind + " mph wind " + FN.axis(g)) });
  }
  function dispose() { if (v3) v3.close(); v3 = null; }

  window.N = { card: card, detail: detail, afterDetail: afterDetail, dispose: dispose, gameProps: gameProps, leanRow: leanRow, bestLine: bestLine, oursTxt: oursTxt, leansFor: leansFor, proGame: proGame };
})();
