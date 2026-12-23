/* DFSRADAR · props desk building blocks (every sport's desk + the Props hub).
 *
 *   P.board(el, spec)      a sortable board with expandable "why" rows and the
 *                          free-#1 / PRO lock built in; re-render with P.refresh(el)
 *   P.topCard(pick, opt)   the featured free pick
 *   P.recordStrip(items)   the record tiles every desk opens with
 *
 * spec = { cols:[{k,label,num,cls,sm,lo,html(row,i),sort(row)}],   (sm: false hides the column on phones;
 *                 lo: true = the sort key is negated because lower is better, so say the order the reader sees)
 *          rows:[], key(row), expand(row) -> html,
 *          free: 1 (rows shown to non-members), member: bool, lock:{what, title, sub},
 *          sort:{k, dir}, last(row) -> true to keep a row at the bottom, empty:"…", foot:"…" }
 * Rows beyond `free` are never written into the page for non-members — only a
 * count and blurred placeholder shapes.
 */
(function () {
  "use strict";
  var D = window.DR, esc = D.esc, isNum = D.isNum;
  var specs = new WeakMap();

  function board(el, spec) {
    if (!el) return;
    var prev = specs.get(el);
    spec.state = spec.state || (prev && prev.state) || { k: spec.sort && spec.sort.k, dir: (spec.sort && spec.sort.dir) || "desc", open: {} };
    specs.set(el, spec);
    render(el);
    if (!el.__wired) {
      el.__wired = true;
      el.addEventListener("click", function (e) {
        var sp = specs.get(el);
        if (e.target.closest && e.target.closest("[data-all]")) { sp.state.all = true; render(el); return; }
        var th = e.target.closest && e.target.closest("th[data-sort]");
        if (th) {
          var k = th.getAttribute("data-sort");
          if (sp.state.k === k) sp.state.dir = sp.state.dir === "desc" ? "asc" : "desc";
          else { sp.state.k = k; sp.state.dir = "desc"; }
          render(el);
          return;
        }
        var tr = e.target.closest && e.target.closest("tr[data-row]");
        if (tr && sp.expand && !e.target.closest("a,button:not(.row-btn)")) {
          var id = tr.getAttribute("data-row"), key = document.activeElement && document.activeElement.classList.contains("row-btn");
          sp.state.open[id] = !sp.state.open[id];
          render(el);
          if (key) Array.prototype.some.call(el.querySelectorAll("tr[data-row]"), function (x) {       // redrawn: keep the keyboard where it was
            if (x.getAttribute("data-row") !== id) return false;
            x.querySelector(".row-btn").focus();
            return true;
          });
        }
      });
      el.addEventListener("keydown", function (e) {                 // column heads sort from the keyboard too
        var th = e.target.closest && e.target.closest("th[data-sort]");
        if (!th || (e.key !== "Enter" && e.key !== " ")) return;
        e.preventDefault();
        var k = th.getAttribute("data-sort");
        th.click();
        var again = el.querySelector('th[data-sort="' + k + '"]');
        if (again) again.focus();
      });
    }
  }
  function refresh(el, patch) {
    var sp = specs.get(el);
    if (!sp) return;
    if (patch) Object.keys(patch).forEach(function (k) { sp[k] = patch[k]; });
    render(el);
  }

  function sorted(sp) {
    var rows = sp.rows.slice(), last = sp.last;
    var col = sp.cols.filter(function (c) { return c.k === sp.state.k; })[0];
    if (col && col.sort) {
      var dir = sp.state.dir === "asc" ? 1 : -1;
      rows.sort(function (a, b) {
        var x = col.sort(a), y = col.sort(b);
        var nx = x == null || (typeof x === "number" && !isFinite(x)), ny = y == null || (typeof y === "number" && !isFinite(y));
        if (nx && ny) return 0; if (nx) return 1; if (ny) return -1;
        return x < y ? -dir : x > y ? dir : 0;
      });
    }
    // rows whose game has started stay on the board, under everything still to play
    return last ? rows.filter(function (r) { return !last(r); }).concat(rows.filter(last)) : rows;
  }

  function render(el) {
    var sp = specs.get(el);
    var cols = sp.cols, member = !!sp.member;
    var head = "<tr>" + cols.map(function (c) {
      var sm = c.sm === false ? " hide-sm" : "";                          // a column phones can do without
      var s = c.sort && member ? ' class="sortable' + (c.num ? " num" : "") + sm + '" data-sort="' + c.k + '" tabindex="0"' + (sp.state.k === c.k ? ' aria-sort="' + ((sp.state.dir === "asc") !== !!c.lo ? "ascending" : "descending") + '"' : "")
        : (c.num || sm ? ' class="' + ((c.num ? "num" : "") + sm).trim() + '"' : "");
      return "<th" + s + (c.w ? ' style="width:' + c.w + '"' : "") + ">" + c.label + "</th>";
    }).join("") + "</tr>";
    if (!sp.rows.length) {
      el.innerHTML = '<div class="tbl-wrap"><div class="empty"><h3>' + esc(sp.emptyTitle || "Nothing on this board yet") + "</h3><p>" + (sp.empty || "") + "</p></div></div>";
      return;
    }
    var all = member ? sorted(sp) : sp.rows.slice(0, sp.free == null ? 1 : sp.free);
    var lim = member && sp.limit && !sp.state.all ? sp.limit : 0;
    var rows = lim ? all.slice(0, lim) : all;
    var body = rows.map(function (r, i) {
      var id = sp.key ? sp.key(r) : String(i), open = !!sp.state.open[id];
      var isFree = !member;
      var tr = '<tr data-row="' + esc(id) + '"' + (sp.expand ? ' style="cursor:pointer"' : "") + (open ? ' class="is-open"' : "") + ">" +
        cols.map(function (c, ci) { var k = ((c.num ? "num" : c.cls || "") + (c.sm === false ? " hide-sm" : "")).trim(); return "<td" + (k ? ' class="' + k + '"' : "") + ">" + (ci || !sp.expand ? "" : '<button type="button" class="row-btn sr" aria-expanded="' + open + '">The reasoning behind this row</button>') + c.html(r, i, isFree) + "</td>"; }).join("") + "</tr>";
      if (open && sp.expand) tr += '<tr class="x"><td colspan="' + cols.length + '">' + sp.expand(r) + "</td></tr>";
      return tr;
    }).join("");
    var hidden = member ? 0 : Math.max(0, sp.rows.length - (sp.free == null ? 1 : sp.free));
    if (hidden) body += D.fakeRows(Math.min(hidden, 4), cols);
    var foot = "";
    if (hidden) foot = D.lockbar({ count: hidden, what: (sp.lock && sp.lock.what) || "more prop", title: sp.lock && sp.lock.title, sub: sp.lock && sp.lock.sub });
    else if (lim && all.length > lim) foot = '<div class="tbl-foot row between"><span>Showing ' + lim + " of " + all.length + '</span><button class="btn btn--sm btn--ghost" type="button" data-all>Show all ' + all.length + "</button></div>";
    else if (sp.foot) foot = '<div class="tbl-foot">' + sp.foot + "</div>";
    el.innerHTML = '<div class="tbl-wrap"><table class="tbl"><thead>' + head + "</thead><tbody>" + body + "</tbody></table>" + foot + "</div>";
  }

  /* ------------------------------------------------------------ bits */
  function sideTag(side) {
    var s = String(side || "").toUpperCase();
    var cls = { OVER: "over", UNDER: "under", YES: "yes", TARGET: "target", FADE: "fade", WATCH: "watch" }[s] || "watch";
    var label = { YES: "HR", TARGET: "TARGET" }[s] || s;
    return '<span class="side side--' + cls + '">' + esc(label) + "</span>";
  }
  function edgeHtml(v, suf, lo, dir) {
    lo = lo == null ? 1.5 : lo;
    if (!isNum(v)) return '<span class="dim">—</span>';
    return '<span class="edge ' + (v >= lo ? "edge--pos" : v <= -lo ? (dir ? "edge--under" : "edge--neg") : "edge--flat") + '">' + D.signed(v, 1, suf || "") + "</span>";
  }
  var BOOK = { DraftKings: "DK", FanDuel: "FD", BetMGM: "MGM", Caesars: "CZR", "Caesars Sportsbook": "CZR", BetRivers: "BR", "ESPN BET": "ESPN",
    Fanatics: "FAN", bet365: "365", "Hard Rock Bet": "HRB", BetOnline: "BOL", "BetOnline.ag": "BOL", Bovada: "BOV", MyBookie: "MYB", LowVig: "LV", "LowVig.ag": "LV", BetUS: "BUS", Fliff: "FLF" };
  function bookTag(b) { return b ? '<span title="' + esc(b) + '">' + esc(BOOK[b] || String(b).slice(0, 4)) + "</span>" : ""; }
  /* median price, implied %, book count and — when one book beats the median — the best price and where */
  function priceHtml(p, imp, books, best) {
    if (!D.validOdds(p)) return '<span class="dim">no price</span>';
    var b = best && D.validOdds(best.price) && best.price !== p ? '<div class="small" style="font-size:11.5px;color:var(--good2)">best ' + D.odds(best.price) + " · " + bookTag(best.book) + "</div>" : "";
    return "<b>" + D.odds(p) + "</b>" + (isNum(imp) ? ' <span class="dim hide-sm">' + D.pct(imp) + "</span>" : "") +
      (b || (books ? '<div class="small dim" style="font-size:11.5px">' + D.plural(books, "book") + "</div>" : ""));
  }

  /* featured pick: pick = {sportLabel, market, side, player, sub, nums:[{v,l,cls}], chips:[], why, href} */
  function topCard(p, o) {
    o = o || {};
    return '<div class="pc' + (o.plain ? "" : " pc--free") + '"><div class="pc__top"><span class="pc__sport">' + esc(p.sportLabel || "") + "</span>" +
      '<span class="chip ' + (o.pro ? "chip--solid-pro" : "chip--free") + '">' + esc(o.tag || "FREE PICK") + "</span></div>" +
      '<div class="pc__who">' + (p.side ? sideTag(p.side) : "") + esc(p.player) + "<small>" + esc(p.sub || "") + "</small></div>" +
      (p.nums && p.nums.length ? '<div class="pc__nums" style="grid-template-columns:repeat(' + p.nums.length + ',minmax(0,1fr))">' + p.nums.map(function (n) {
        return '<div><div class="v ' + (n.cls || "") + '">' + n.v + '</div><div class="l">' + esc(n.l) + "</div></div>";
      }).join("") + "</div>" : "") +
      (p.why ? '<p class="why">' + p.why + "</p>" : "") +
      (p.chips && p.chips.length ? '<div class="chips">' + p.chips.join("") + "</div>" : "") +
      (p.href ? '<div class="pc__cta"><span class="small dim">' + esc(p.note || "") + '</span><a href="' + p.href + '">' + esc(p.hrefLabel || "See the board") + " →</a></div>" : "") +
      "</div>";
  }
  /* a hitter's home run chance as a card, and in a sentence what makes tonight different */
  function mlbWhy(p) {
    var t = p.raw, bits = p.factors.filter(function (f) { return f.k !== "bat" && Math.abs(f.pct) >= 3; })
      .map(function (f) { return "the " + f.label.toLowerCase() + " " + D.signed(f.pct, 0, "%"); });
    return !isNum(t.plain) ? "" : D.pct(t.plain) + " on an ordinary night" + (bits.length ? "; tonight " + (bits.length > 1 ? bits.slice(0, -1).join(", ") + " and " : "") + bits[bits.length - 1] + "." : ", and nothing about tonight changes that much.");
  }
  function mlbCard(p, o) {
    return topCard({ sportLabel: "MLB · home run · " + p.game, player: p.player, side: "YES", sub: p.team + " · " + p.why,
      nums: [{ v: p.oursTxt, l: "Our chance", cls: "cyan" }, { v: p.priceTxt, l: "Books' price" }, { v: isNum(p.edge) ? D.signed(p.edge, 1) : "—", l: "Edge (pts)", cls: p.edge >= 2 ? "good" : p.edge <= -2 ? "bad" : "" }],
      why: o && o.why ? esc(mlbWhy(p) + (p.value ? " Clears our value bar." : "") + (p.line ? " " + p.line + "." : "")) : "", href: o && o.href, hrefLabel: "All MLB props" }, o && o.pro ? { tag: "PRO", pro: true, plain: true } : {});
  }
  /* an NFL call as a card: our number for this weather beside the books' line */
  function nflCard(p, o) {
    var tot = p.k === "TOTAL";
    return topCard({ sportLabel: "NFL · " + p.market.toLowerCase() + " · " + p.gameTxt, player: p.player, side: p.side, sub: (p.team ? p.team + " · " : "") + String(p.factor || "").toLowerCase() + " in the forecast",
      nums: (tot ? [{ v: isNum(p.fx) ? D.signed(p.fx, 0, "%") : "—", l: "Points in this weather", cls: "cool" }] : [{ v: isNum(p.ours) ? D.fixed(p.ours, p.k === "KICK" ? 1 : 0) : "—", l: "Our number", cls: "cyan" }])
        .concat([{ v: isNum(p.line) ? String(p.line) : "—", l: tot ? "Books' total" : "Books' line" }, { v: D.validOdds(p.price) ? D.odds(p.price) : "—", l: "Books' price" }]),
      why: o && o.why ? esc(p.why) : "", href: o && o.href, hrefLabel: "All NFL calls" }, o && o.pro ? { tag: "PRO", pro: true, plain: true } : {});
  }
  function cfbTotalCard(c, o) {
    return topCard({ sportLabel: "CFB · game total · " + c.away + (c.neutral ? " vs " : " @ ") + c.home, player: "Game total", side: c.side, sub: (c.bowl ? c.bowl + " · " : "") + c.day + " · " + c.time,
      nums: [{ v: D.signed(c.fx, 0, "%"), l: "Points in this weather", cls: "cool" }, { v: String(c.line), l: "Books' total" }, { v: c.wind + "<small>mph</small>", l: "Wind at kickoff" }],
      why: o && o.why ? esc(c.why) : "", href: o && o.href, hrefLabel: "All CFB calls" }, o && o.pro ? { tag: "PRO", pro: true, plain: true } : {});
  }
  function lockedCard(label, n, blurb) {
    return '<div class="pc pc--locked"><div class="pc__top"><span class="pc__sport">' + esc(label) + '</span><span class="chip chip--pro">PRO</span></div>' +
      '<div class="pc__who" aria-hidden="true">Hidden Player<small>Team · Game · Details</small></div>' +
      '<div class="pc__nums" aria-hidden="true"><div><div class="v">24.1%</div><div class="l">Ours</div></div><div><div class="v">+320</div><div class="l">Books</div></div><div><div class="v">+3.1</div><div class="l">Edge</div></div></div>' +
      '<div class="pc__cta"><span class="small muted">' + esc(blurb || (n ? D.plural(n, "more pick") + " on this board." : "The full board.")) + "</span>" +
      '<a class="btn btn--sm btn--pro pay-cta" href="' + D.u("/pro/") + '">Get PRO</a></div></div>';
  }

  function recordStrip(items) {
    return '<div class="stats">' + items.map(function (it) {
      return '<div class="stat"><div class="stat__v ' + (it.cls || "") + '">' + it.v + '</div><div class="stat__l">' + esc(it.l) + "</div>" + (it.s ? '<div class="stat__s">' + it.s + "</div>" : "") + "</div>";
    }).join("") + "</div>";
  }

  /* what changed in a published record, and why: said on the page, never slipped in */
  function corrections(list) {
    return (list || []).map(function (c) {
      return '<div class="note mt16">' + D.IC.info + "<div><b>Corrected " + esc(D.longDate(c.date).replace(/^\w+, /, "")) + ":</b> this record read " + esc(c.was) + " and now reads " + esc(c.now) + ". " + esc(c.why) + "</div></div>";
    }).join("");
  }

  /* a method and its test: what it would have done season by season, against
     names out of a hat and the rule it replaced -- and whether a 30% chance
     happens about 30% of the time. t is `summary()` from the sport's rating.py */
  function tested(t, o) {
    if (!t) return "";
    var pc = function (x) { return D.pct(x.w / x.n * 100, 0); };
    return recordStrip([
      { v: pc(t), cls: "cyan", l: o.hit, s: t.w.toLocaleString() + " of " + t.n.toLocaleString() + " calls, " + esc(t.years) },
      { v: D.pct(t.even, 0), l: "Names out of a hat", s: "same fields, same number of calls" },
      { v: pc(t.old), l: "The rule it replaced", s: esc(o.old) }]) +
      '<div class="card card--pad card--flat mt16"><div class="label">When we say 30%, does it happen 30% of the time?</div>' +
      '<div class="cal mt12">' + t.bands.map(function (b, i) {
        return '<div class="cal__r"><span>' + (i === t.bands.length - 1 ? b.lo + "%+" : (b.lo || "0") + "–" + (b.lo + 10) + "%") + '</span><span class="meter" aria-hidden="true"><i class="said" style="width:' + b.said + '%"></i><i style="width:' + b.hit + '%"></i></span>' +
          '<span class="num"><span class="dim">said</span> ' + D.pct(b.said, 0) + ' <span class="dim">·</span> <b class="cyan">' + D.pct(b.hit, 0) + '</b> <span class="dim">did</span></span><span class="num dim cal__n">' + b.n.toLocaleString() + "</span></div>";
      }).join("") + "</div></div>";
  }

  /* graded list rows: [{res:'w'|'l'|'p', title, sub, right}] */
  function results(list) {
    if (!list.length) return '<div class="empty"><p>Nothing graded yet.</p></div>';
    return '<div class="tbl-wrap"><table class="tbl"><tbody>' + list.map(function (r) {
      return '<tr><td style="width:56px"><span class="res res--' + r.res + '">' + ({ w: "HIT", l: "MISS", p: "PUSH" }[r.res] || "—") + "</span></td>" +
        '<td><div class="who" style="white-space:normal">' + r.title + "</div>" + (r.sub ? '<div class="small dim">' + r.sub + "</div>" : "") + "</td>" +
        '<td class="num small">' + (r.right || "") + "</td></tr>";
    }).join("") + "</tbody></table></div>";
  }

  /* units at the posted price: [{price, hit}] -> {n, w, units, roi} */
  function units(list) {
    var n = 0, w = 0, u = 0;
    list.forEach(function (x) {
      if (!D.validOdds(x.price) || x.hit == null) return;
      n++;
      if (x.hit === true) { w++; u += D.payout(x.price); }
      else if (x.hit === false) u -= 1;
    });
    return { n: n, w: w, units: Math.round(u * 100) / 100, roi: n ? u / n * 100 : null };
  }

  window.P = { board: board, refresh: refresh, sideTag: sideTag, edgeHtml: edgeHtml, priceHtml: priceHtml, bookTag: bookTag, topCard: topCard, mlbCard: mlbCard, mlbWhy: mlbWhy, nflCard: nflCard, cfbTotalCard: cfbTotalCard,
    lockedCard: lockedCard, recordStrip: recordStrip, corrections: corrections, tested: tested, results: results, units: units };
})();
