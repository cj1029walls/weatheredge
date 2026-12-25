/* DFSRADAR · 3D venues (three.js r128, loaded on demand).
 *
 * One look for every sport: each venue is a finished model on a lit base,
 * standing on the site's radar scope. Real turf, dirt, sand and water; slate
 * structure from the site's palette; full crowds in the home team's colors;
 * and cyan for the one thing that moves the numbers: the wind.
 *
 *   Venue3D.load()               -> Promise<THREE>   (three.js + fonts, once)
 *   Venue3D.mount(canvas, spec)  -> instance | null  (null = no WebGL: keep the flat view)
 *       spec.sport  "mlb" | "nfl" | "cfb" | "nascar" | "pga"
 *       spec.g      the feed object: MLB/NFL/CFB game, NASCAR race, PGA round
 *       spec.event  PGA only: the event (carries .hole)
 *   Venue3D.dispose(instance)
 *   Park3D.load / mount(canvas, g) / dispose   MLB alias kept for older callers
 *
 * Honest about what we know. MLB: the outfield wall is the park's real one and
 * the wind is drawn at the feed's angle to center field; the stands are not a
 * likeness, apart from a few landmarks (LANDMARK below). Football: the field is
 * to scale, wind is drawn against its measured compass direction with north
 * marked, and a field whose direction is not on file is drawn north-south and
 * says so. NASCAR and golf feeds carry no wind direction, so there the wind
 * shows only as flags moving with its speed. The videoboards show the feed's own
 * forecast, and nothing when there is none.
 */
(function () {
"use strict";

/* ================================================================ loader */
const THREE_SRC = "https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js";
const RM = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
let threeP = null, fontsP = null;
function loadThree() {
  if (window.THREE) return Promise.resolve(window.THREE);
  if (!threeP) threeP = new Promise((resolve, reject) => {
    const sc = document.createElement("script");
    let settled = false;
    const done = (ok, err) => { if (settled) return; settled = true; clearTimeout(timer); if (ok) resolve(window.THREE); else { threeP = null; reject(err); } };
    const timer = setTimeout(() => done(false, new Error("three.js timed out")), 15000);
    sc.src = THREE_SRC; sc.async = true;
    sc.onload = () => done(!!window.THREE, new Error("three.js missing"));
    sc.onerror = () => done(false, new Error("three.js failed to load"));
    document.head.appendChild(sc);
  });
  return threeP;
}
/* labels are painted with the site's display face; wait for it (briefly) */
function fontsReady() {
  if (!fontsP) {
    const f = document.fonts;
    fontsP = !f || !f.load ? Promise.resolve() :
      Promise.race([Promise.all([f.load("700 64px Sora"), f.load("600 64px Sora")]), new Promise(r => setTimeout(r, 1500))]).catch(() => {});
  }
  return fontsP;
}
function load() { return Promise.all([loadThree(), fontsReady()]).then(() => window.THREE); }

/* ================================================================ palette */
const PAL = {
  card: "#323A4A", table: "#222C3D", soil: "#2C3240", soilDk: "#1D222C",
  turf: "#1F6A43", turf2: "#2A7A4E", turfDeep: "#1A5638", rough: "#235A3C", cut: "#276745", green: "#3F9A68",
  dirt: "#8A5F47", dirt2: "#9A6E54", track: "#7A5743", sand: "#DCCDA6", waste: "#8C7560",
  pave: "#434C5E", pave2: "#525D74", asphalt: "#2B303B", asphaltHot: "#332D30", apron: "#4A5366",
  concrete: "#8E99AF", concreteDk: "#5C677E", facade: "#4C5770", steel: "#B4BED0", seat: "#30405E", glass: "#141D2B",
  pad: "#1F4A49", white: "#EEF2F8", ink: "#141923", chalk: "#F1F4F9", dim: "#8E97AD",
  water: "#17415C", trunk: "#4B3F3A", leaf: "#2F6A4A", leaf2: "#3C7B50", pine: "#235443", palm: "#4A8A55", scrub: "#5F7256",
  cyan: "#22d3ee", cyan2: "#67e8f9", warn: "#fbbf24", cool: "#93b4dd", lamp: "#F6FAFF", warm: "#FFD9A0", post: "#F3CF4E"
};

/* ================================================================ team colors
   main and second color, for crowds, end zones and uniforms */
const colors = s => { const o = {}; s.split(";").forEach(x => { const [k, v] = x.split(":"); const c = v.split(","); o[k.trim()] = ["#" + c[0], "#" + (c[1] || "EEF2F8")]; }); return o; };
const NFL = colors("ARI:97233F,FFB612;ATL:A71930,1A1A1A;BAL:3A2387,9E7C0C;BUF:00419E,C60C30;CAR:0085CA,1A1F24;CHI:14264B,D65A1E;CIN:F05A1E,1A1A1A;CLE:4A2A14,F0501E;DAL:0A3A84,9AA7B5;DEN:F05A1E,0A2A54;DET:0E7DBB,B0B7BC;GB:24513F,FFB612;HOU:0B2A3E,B32038;IND:0A3C74,EEF2F8;JAX:0A6B78,D7A22A;KC:D3202F,FFB81C;LA:0A3E9A,FFC24A;LAC:1486C8,FFC20E;LV:22262C,A5ACAF;MIA:0A949C,F26A2E;MIN:55309A,FFC62F;NE:0F2A50,C62038;NO:C9B27C,1A1F24;NYG:14307A,B02038;NYJ:17604A,EEF2F8;PHI:0A565E,A5ACAF;PIT:F5B21E,1A1F24;SEA:0F2A50,69BE28;SF:B3141E,B8A268;TB:C81420,4A443E;TEN:12315E,4B92DB;WAS:6A1C22,FFB612");
const NICK = {}; "ARI:Cardinals;ATL:Falcons;BAL:Ravens;BUF:Bills;CAR:Panthers;CHI:Bears;CIN:Bengals;CLE:Browns;DAL:Cowboys;DEN:Broncos;DET:Lions;GB:Packers;HOU:Texans;IND:Colts;JAX:Jaguars;KC:Chiefs;LA:Rams;LAC:Chargers;LV:Raiders;MIA:Dolphins;MIN:Vikings;NE:Patriots;NO:Saints;NYG:Giants;NYJ:Jets;PHI:Eagles;PIT:Steelers;SEA:Seahawks;SF:49ers;TB:Buccaneers;TEN:Titans;WAS:Commanders".split(";").forEach(x => { const p = x.split(":"); NICK[p[0]] = p[1].toUpperCase(); });
const MLB = colors("ARI:A71930,E3D4AD;ATH:0B4A3E,EFB21E;ATL:C41640,1B335C;BAL:DF4F12,1A1A1A;BOS:BD3039,14294E;CHC:14429A,CC3433;CIN:C6101F,1A1A1A;CLE:0C3C66,E0203A;COL:3E3C78,C4CED4;CWS:2A2A2E,C4CED4;DET:14294E,F0501E;HOU:0A3468,EB6E1F;KC:0A5296,BD9B60;LAA:BA1021,0A3263;LAD:0F64A8,EEF2F8;MIA:0AA0DC,EF3340;MIL:1A3462,FFC52F;MIN:0A3464,D31145;NYM:0A3A84,F2621E;NYY:14294E,C4CED3;PHI:DC1A2A,0A3A84;PIT:2A2A2E,FDB827;SD:4A3528,FFC425;SEA:103658,0A7070;SF:F0601E,2A2A2E;STL:C41E3A,14294E;TB:103668,8FBCE6;TEX:0A3E84,C0111F;TOR:1C5298,E8291C;WSH:AB1020,1C2C64");
const CFB = colors("Alabama:9E1B32;Arizona:C01A38,0A3366;Arizona State:8C1D40,FFC627;Arkansas:9D2235;Auburn:12305A,E87722;BYU:0A3A72;Baylor:1C4A38,FFB81C;Boston College:8A0A2E,BC9B6A;California:0A3A6A,FDB515;Cincinnati:D00A24,1A1A1A;Clemson:EE6A12,522D80;Colorado:C8B27A,1A1A1A;Duke:0A3A92;Florida:0A30A8,F25A22;Florida State:7A2F42,CEB888;Georgia:BA0C2F,1A1A1A;Georgia Tech:B3A369,0A3057;Houston:C8102E;Illinois:E05A2C,14294E;Indiana:990A14;Iowa:F2C81E,1A1A1A;Iowa State:C0142E,F1BE48;Kansas:0A54B4,E0142E;Kansas State:55309A;Kentucky:0A3A9E;LSU:4F2A86,FDD023;Louisville:AD0A14,1A1A1A;Maryland:D83A3E,FFD520;Miami:EE7022,0A5A3A;Michigan:0F2F58,FFCB05;Michigan State:1E5240;Minnesota:7A0A1E,FFCC33;Mississippi State:6A0A1A;Missouri:F1B82D,1A1A1A;NC State:C80A14;Nebraska:D81E34;North Carolina:7BAFD4;Northwestern:55309A;Notre Dame:14294E,C99700;Ohio State:BB0A14,8A8F96;Oklahoma:841617;Oklahoma State:F0701E,1A1A1A;Ole Miss:14213D,CE1126;Oregon:1C6038,FEE123;Penn State:0F2A54;Pittsburgh:0A3A92,FFB81C;Purdue:CEB888,1A1A1A;Rutgers:C80A2E;SMU:0A3A9E,C8102E;South Carolina:7A0A14,1A1A1A;Stanford:8C1515;Syracuse:EE6E12,14294E;TCU:55309A;Tennessee:F58220;Texas:BF5A10;Texas A&M:5A0A0E;Texas Tech:C80A14,1A1A1A;UCF:BA9B37,1A1A1A;UCLA:2D68C4,F2A900;USC:990A14,FFC72C;Utah:C80A14;Vanderbilt:BA9A5A,1A1A1A;Virginia:232D4B,F0601E;Virginia Tech:6A0A32,E06A22;Wake Forest:BA9A5A,1A1A1A;Washington:4F2E86,B7A57A;West Virginia:0A2A54,EAAA00;Wisconsin:C40A14;Boise State:0A3AA0,E0602A;Army:2A2A2E,D3BC8D;Navy:0F2A54,C5B783;Air Force:0A3A92,8A8F96;Memphis:0A3A92,8A8F96;Tulane:0A6A4A,4B92DB;UNLV:C40A2E,8A8F96;San Diego State:B40A2E,1A1A1A;Wyoming:4A3528,FFC425;James Madison:55309A,C5B783;Marshall:0A7A4A;Appalachian State:FFCC00,1A1A1A;Coastal Carolina:0A7078,A27752;East Carolina:55309A,FDC82F;South Florida:0A6A4A,CFC493;Fresno State:C40A2E,0F2A54;Colorado State:1E5A3A,C8C372;Utah State:0F2A54;Washington State:9A1E32,5E6A71;Oregon State:DC4405,1A1A1A;Central Michigan:6A0A32,FFC82E;Toledo:14294E,FFCE00;Ohio:0A5A3A;Liberty:0A2A5A,C40A2E;New Mexico:BA0C2F,63666A");
const ANY = ["#2F6F9E", "#A9B4C8"];
/* fields that are not green */
const TURF = { "Boise State": ["#1F49A8", "#2652B4"], "Coastal Carolina": ["#0E7C86", "#128A94"], "Eastern Washington": ["#A3202E", "#AE2836"], "Eastern Michigan": ["#5C626C", "#666C76"] };

/* ================================================================ MLB parks
   real fence distances [LF, LCF, CF, RCF, RF] and wall heights (ft) */
const PARKS = {
  ARI:{name:"Chase Field",              dims:[330,374,407,374,334], walls:[8,8,25,8,9],    roof:true},
  ATH:{name:"Sutter Health Park",       dims:[330,396,403,386,325], walls:[8,8,8,8,8]},
  ATL:{name:"Truist Park",              dims:[335,385,400,375,325], walls:[8,8,8,8,16]},
  BAL:{name:"Camden Yards",             dims:[333,364,410,373,318], walls:[7,7,7,8,21]},
  BOS:{name:"Fenway Park",              dims:[310,379,390,380,302], walls:[37,37,17,5,3]},
  CHC:{name:"Wrigley Field",            dims:[355,368,400,368,353], walls:[15,11,11,11,15]},
  CIN:{name:"Great American Ball Park", dims:[328,379,404,370,325], walls:[12,8,8,8,8]},
  CLE:{name:"Progressive Field",        dims:[325,370,405,375,325], walls:[19,19,9,9,9]},
  COL:{name:"Coors Field",              dims:[347,390,415,375,350], walls:[8,8,8,13,14]},
  CWS:{name:"Rate Field",               dims:[330,375,400,375,335], walls:[8,8,8,8,8]},
  DET:{name:"Comerica Park",            dims:[345,370,412,365,330], walls:[8,8,9,9,8]},
  HOU:{name:"Daikin Park",              dims:[315,362,409,373,326], walls:[19,19,9,9,7],   roof:true},
  KC: {name:"Kauffman Stadium",         dims:[330,387,410,387,330], walls:[8,8,8,8,8]},
  LAA:{name:"Angel Stadium",            dims:[330,387,396,370,330], walls:[8,8,8,18,18]},
  LAD:{name:"Dodger Stadium",           dims:[330,385,395,385,330], walls:[8,8,8,8,8]},
  MIA:{name:"loanDepot park",           dims:[344,386,400,387,335], walls:[10,10,10,10,10],roof:true},
  MIL:{name:"American Family Field",    dims:[344,371,400,374,345], walls:[8,8,8,8,8],     retract:true},
  MIN:{name:"Target Field",             dims:[339,377,404,367,328], walls:[8,8,8,23,23]},
  NYM:{name:"Citi Field",               dims:[335,370,408,380,330], walls:[8,8,8,8,8]},
  NYY:{name:"Yankee Stadium",           dims:[318,399,408,385,314], walls:[8,8,8,8,8]},
  PHI:{name:"Citizens Bank Park",       dims:[329,374,401,369,330], walls:[12,12,6,12,12]},
  PIT:{name:"PNC Park",                 dims:[325,389,399,375,320], walls:[6,10,10,21,21]},
  SD: {name:"Petco Park",               dims:[336,390,396,391,322], walls:[4,8,8,8,10]},
  SEA:{name:"T-Mobile Park",            dims:[331,378,401,381,326], walls:[8,8,8,8,8],     retract:true},
  SF: {name:"Oracle Park",              dims:[339,364,391,415,309], walls:[8,8,8,8,25]},
  STL:{name:"Busch Stadium",            dims:[336,375,400,375,335], walls:[8,8,8,8,8]},
  TB: {name:"Tropicana Field",          dims:[315,370,404,370,322], walls:[10,10,10,10,10],roof:true},
  TEX:{name:"Globe Life Field",         dims:[329,372,407,374,326], walls:[8,8,8,8,8],     roof:true},
  TOR:{name:"Rogers Centre",            dims:[328,375,400,375,328], walls:[10,10,10,10,10],retract:true},
  WSH:{name:"Nationals Park",           dims:[336,377,402,370,335], walls:[8,8,8,8,8]},
};
const PARK_DEFAULT = { dims: [335, 375, 400, 375, 335], walls: [8, 8, 8, 8, 8] };

/* ================================================================ helpers */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const isN = v => typeof v === "number" && isFinite(v);
function rng(seed) { let t = seed >>> 0; return () => { t += 0x6D2B79F5; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; }
function seedOf(s) { let h = 2166136261; for (const c of String(s || "")) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }
function hourOf(s) { /* "7:05 PM ET" -> 19.08 */
  const m = /(\d{1,2}):(\d{2})\s*([AP])M/i.exec(String(s || ""));
  if (!m) return null;
  let h = +m[1] % 12; if (/p/i.test(m[3])) h += 12;
  return h + (+m[2]) / 60;
}

/* ================================================================ drawing kit */
function kit(T, q) {
  const lin = hex => new T.Color(hex).convertSRGBToLinear();
  const std = (hex, o) => new T.MeshStandardMaterial(Object.assign({ color: lin(hex), roughness: 0.92, metalness: 0, envMapIntensity: 0.55 }, o || {}));
  const bas = (hex, o) => new T.MeshBasicMaterial(Object.assign({ color: lin(hex), toneMapped: false }, o || {}));
  const V2 = (x, y) => new T.Vector2(x, y), V3 = (x, y, z) => new T.Vector3(x, y, z);
  const cv = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d")]; };
  const mixHex = (a, b, t) => "#" + new T.Color(a).lerp(new T.Color(b), t).getHexString();
  /* 256 px of grey grain; laid over paint in soft light it gives turf, dirt and
     concrete their tooth, and stretched it mottles large areas */
  let grainC = null;
  function grain(x, w, h, amt, scale) {
    if (!grainC) {
      const [c, g] = cv(256, 256), im = g.createImageData(256, 256), d = im.data, R = rng(5);
      for (let i = 0; i < d.length; i += 4) { d[i] = d[i + 1] = d[i + 2] = R() * 255; d[i + 3] = 255; }
      g.putImageData(im, 0, 0); grainC = c;
    }
    x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = "soft-light"; x.globalAlpha = amt;
    x.scale(scale, scale); x.fillStyle = x.createPattern(grainC, "repeat"); x.fillRect(0, 0, w / scale, h / scale); x.restore();
  }
  function tex(c, o) {
    o = o || {};
    const t = new T.CanvasTexture(c);
    t.encoding = o.linear ? T.LinearEncoding : T.sRGBEncoding; t.anisotropy = q.aniso;
    if (o.repeat !== undefined) { t.wrapS = t.wrapT = T.RepeatWrapping; if (o.repeat) t.repeat.set(o.repeat[0], o.repeat[1]); }
    return t;
  }
  function pattern(w, h, draw, o) { const [c, x] = cv(w, h); draw(x, w, h); return tex(c, Object.assign({ repeat: null }, o || {})); }

  /* shape coords (x, y) lie flat on the ground as world (x, h, -y) */
  function flat(pts, y, mat, o) {
    o = o || {};
    const sh = new T.Shape(pts); (o.holes || []).forEach(hp => sh.holes.push(new T.Path(hp)));
    const geo = new T.ShapeGeometry(sh);
    if (o.uv) { const p = geo.attributes.position, u = geo.attributes.uv; for (let i = 0; i < p.count; i++) { const r = o.uv(p.getX(i), p.getY(i)); u.setXY(i, r[0], r[1]); } }
    geo.rotateX(-Math.PI / 2);
    const m = new T.Mesh(geo, mat); m.position.y = y; m.receiveShadow = o.shadow !== false;
    return m;
  }
  /* quad strip between parallel polylines (rows of Vector3 of equal length).
     uv: (row, i, point, run along the first row) -> [u, v] */
  function strip(rows, mat, o) {
    o = o || {};
    const n = rows[0].length, pos = [], uv = [], idx = [], run = [0], col = o.color ? [] : null;
    for (let i = 1; i < n; i++) run.push(run[i - 1] + rows[0][i].distanceTo(rows[0][i - 1]));
    rows.forEach((row, r) => row.forEach((p, i) => {
      pos.push(p.x, p.y, p.z);
      const u = o.uv ? o.uv(r, i, p, run[i]) : [run[i] / (o.uScale || 1), r * (o.vScale || 1)]; uv.push(u[0], u[1]);
      if (col) { const c = o.color(r, i); col.push(c.r, c.g, c.b); }
    }));
    for (let r = 0; r < rows.length - 1; r++) for (let i = 0; i < n - 1; i++) {
      const a = r * n + i, b = a + 1, c = a + n, d = c + 1; idx.push(a, c, b, b, c, d);
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    if (col) geo.setAttribute("color", new T.Float32BufferAttribute(col, 3));
    geo.setIndex(idx); geo.computeVertexNormals();
    if (o.weld) {                                  // a closed run: the seam takes one normal
      const N = geo.attributes.normal;
      for (let r = 0; r < rows.length; r++) { const a = r * n, b = a + n - 1, x = N.getX(a) + N.getX(b), y = N.getY(a) + N.getY(b), z = N.getZ(a) + N.getZ(b), l = Math.hypot(x, y, z) || 1; N.setXYZ(a, x / l, y / l, z / l); N.setXYZ(b, x / l, y / l, z / l); }
    }
    const m = new T.Mesh(geo, mat); m.castShadow = !!o.cast; m.receiveShadow = o.receive !== false;
    return m;
  }
  /* flat band of width w along a ground polyline (Vector2 shape coords) */
  function band(pts2, w, y, mat, closed) {
    const L = [], R = [], n = pts2.length;
    for (let i = 0; i < n; i++) {
      const a = pts2[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], b = pts2[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
      const t = V2(b.x - a.x, b.y - a.y).normalize();
      L.push(V3(pts2[i].x - t.y * w / 2, y, -(pts2[i].y + t.x * w / 2))); R.push(V3(pts2[i].x + t.y * w / 2, y, -(pts2[i].y - t.x * w / 2)));
    }
    if (closed) { L.push(L[0].clone()); R.push(R[0].clone()); }
    return strip([L, R], mat, { receive: true });
  }
  /* a bag of small matte parts, poured into one mesh with vertex colors */
  const UBOX = new T.BoxGeometry(1, 1, 1).toNonIndexed(), UCYL = {};
  const MM = new T.Matrix4(), QQ = new T.Quaternion(), EE = new T.Euler(), PP = V3(0, 0, 0), SS = V3(1, 1, 1);
  function at(x, y, z, sx, sy, sz, ry, rx, rz) { EE.set(rx || 0, ry || 0, rz || 0, "YXZ"); QQ.setFromEuler(EE); return MM.compose(PP.set(x, y, z), QQ, SS.set(sx, sy, sz)); }
  function bag() {
    const P = [], N = [], C = [], v = V3(0, 0, 0), nm = new T.Matrix3(), memo = {};
    const color = h => typeof h === "string" ? (memo[h] || (memo[h] = lin(h))) : h;
    const B = {
      get count() { return P.length / 3; },
      add(geo, m, hex, shade) {
        const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position, n = g.attributes.normal, c = color(hex); nm.getNormalMatrix(m);
        for (let i = 0; i < p.count; i++) {
          v.fromBufferAttribute(p, i); const k = shade ? shade(v) : 1; v.applyMatrix4(m); P.push(v.x, v.y, v.z);
          v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); N.push(v.x, v.y, v.z); C.push(c.r * k, c.g * k, c.b * k);
        }
        if (g !== geo) g.dispose();
        return B;
      },
      box(w, h, d, x, y, z, ry, hex, rx, rz) { return B.add(UBOX, at(x, y, z, w, h, d, ry, rx, rz), hex); },
      cyl(r0, r1, h, x, y, z, hex, seg, ry, rx, rz) { const k = (r1 / r0).toFixed(2) + "/" + (seg || 8); const g = UCYL[k] || (UCYL[k] = new T.CylinderGeometry(r1 / r0, 1, 1, seg || 8).toNonIndexed()); return B.add(g, at(x, y, z, r0, h, r0, ry, rx, rz), hex); },
      /* a round bar between two points */
      bar(a, b, r, hex, seg) {
        const d = b.clone().sub(a), len = d.length(), g = UCYL["1.00/" + (seg || 6)] || (UCYL["1.00/" + (seg || 6)] = new T.CylinderGeometry(1, 1, 1, seg || 6).toNonIndexed());
        QQ.setFromUnitVectors(V3(0, 1, 0), d.normalize()); return B.add(g, MM.compose(a.clone().add(b).multiplyScalar(0.5), QQ, SS.set(r, len, r)), hex);
      },
      geo() { const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(P, 3)); g.setAttribute("normal", new T.Float32BufferAttribute(N, 3)); g.setAttribute("color", new T.Float32BufferAttribute(C, 3)); return g; },
      mesh(o) { o = o || {}; const m = new T.Mesh(B.geo(), std("#ffffff", Object.assign({ vertexColors: true, roughness: 0.8 }, o.mat || {}))); m.castShadow = o.cast !== false; m.receiveShadow = o.receive !== false; return m; }
    };
    return B;
  }
  /* many copies of one geometry: list = [{x,y,z,s:[sx,sy,sz],ry,c:"#hex"}] */
  function many(geo, mat, list, o) {
    o = o || {};
    const im = new T.InstancedMesh(geo, mat, Math.max(1, list.length));
    list.forEach((p, i) => { im.setMatrixAt(i, at(p.x, p.y, p.z, p.s[0], p.s[1], p.s[2], p.ry, p.rx, p.rz)); if (p.c) im.setColorAt(i, typeof p.c === "string" ? lin(p.c) : p.c); });
    im.count = list.length; im.frustumCulled = false; im.castShadow = o.cast !== false; im.receiveShadow = o.receive !== false; im.userData.noFit = true;
    return im;
  }
  /* text in the site's display face */
  function textTex(text, o) {
    o = o || {};
    const px = o.px || 96, pad = o.pad == null ? Math.round(px * 0.3) : o.pad;
    const [c, cx] = cv(4, 4), font = (o.weight || 700) + " " + px + "px Sora, \"Segoe UI\", Arial, sans-serif";
    cx.font = font; const tw = Math.ceil(cx.measureText(text).width) + (o.letter || 0) * text.length;
    c.width = tw + pad * 2; c.height = Math.ceil(px * 1.25) + pad;
    cx.font = font; cx.textAlign = "center"; cx.textBaseline = "middle";
    if (o.bg) {
      roundRect(cx, 2, 2, c.width - 4, c.height - 4, Math.min(c.height / 2, px * 0.5));
      cx.fillStyle = o.bg; cx.fill();
      if (o.border) { cx.strokeStyle = o.border; cx.lineWidth = Math.max(2, px * 0.05); cx.stroke(); }
    }
    if (o.letter) { try { cx.letterSpacing = o.letter + "px"; } catch (e) {} }
    cx.fillStyle = o.color || PAL.chalk; cx.fillText(text, c.width / 2, c.height / 2 + px * 0.04);
    const t = tex(c); t.generateMipmaps = true;
    return { tex: t, aspect: c.width / c.height };
  }
  /* a label that always faces the viewer and is never hidden by the venue */
  function tag(text, h, o) {
    const t = textTex(text, Object.assign({ px: 64, weight: 700, color: PAL.chalk, bg: "rgba(24,29,39,.86)", border: "rgba(103,232,249,.5)" }, o || {}));
    const s = new T.Sprite(new T.SpriteMaterial({ map: t.tex, transparent: true, depthWrite: false, depthTest: !!(o && o.depth), toneMapped: false, fog: false }));
    s.scale.set(h * t.aspect, h, 1); s.renderOrder = 12;
    return s;
  }
  let glowC = null;
  function glow(size, color, opacity) {
    if (!glowC) {
      const [c, x] = cv(128, 128), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.12, "rgba(240,248,255,.62)"); g.addColorStop(0.36, "rgba(205,230,255,.17)"); g.addColorStop(0.7, "rgba(200,225,255,.035)"); g.addColorStop(1, "rgba(200,225,255,0)");
      x.fillStyle = g; x.fillRect(0, 0, 128, 128); glowC = new T.CanvasTexture(c);
    }
    const s = new T.Sprite(new T.SpriteMaterial({ map: glowC, color: lin(color || "#ffffff"), transparent: true, opacity: opacity == null ? 0.9 : opacity, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
    s.scale.set(size, size, 1); s.renderOrder = 9;
    return s;
  }
  return { T, q, lin, std, bas, V2, V3, cv, mixHex, grain, tex, pattern, flat, strip, band, bag, many, at, textTex, tag, glow };
}
function roundRect(x, a, b, w, h, r) {
  x.beginPath(); x.moveTo(a + r, b); x.lineTo(a + w - r, b); x.quadraticCurveTo(a + w, b, a + w, b + r); x.lineTo(a + w, b + h - r); x.quadraticCurveTo(a + w, b + h, a + w - r, b + h);
  x.lineTo(a + r, b + h); x.quadraticCurveTo(a, b + h, a, b + h - r); x.lineTo(a, b + r); x.quadraticCurveTo(a, b, a + r, b); x.closePath();
}
/* evenly spaced points along a polyline of Vector2 (a closed one doesn't repeat its first point) */
function resample(pts, n, closed) {
  const src = closed ? pts.concat([pts[0]]) : pts, L = [0];
  for (let i = 1; i < src.length; i++) L.push(L[i - 1] + src[i].distanceTo(src[i - 1]));
  const tot = L[L.length - 1], out = [], m = closed ? n : n - 1;
  for (let i = 0, k = 0; i < n; i++) { const d = tot * i / m; while (k < src.length - 2 && L[k + 1] < d) k++; out.push(src[k].clone().lerp(src[k + 1], clamp((d - L[k]) / Math.max(1e-6, L[k + 1] - L[k]), 0, 1))); }
  out.total = tot;
  return out;
}
/* unit normals along a path: out of a closed loop, or away from ctr along an open one */
function outward(pts, closed, ctr) {
  const n = pts.length; let area = 0; if (closed) pts.forEach((p, i) => { const q = pts[(i + 1) % n]; area += p.x * q.y - q.x * p.y; });
  return pts.map((p, i) => {
    const a = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const v = p.clone().set(b.y - a.y, a.x - b.x).normalize();
    if (closed ? area < 0 : v.x * (p.x - ctr.x) + v.y * (p.y - ctr.y) < 0) v.multiplyScalar(-1);
    return v;
  });
}
/* is p inside a closed outline? */
function inside(poly, p) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) if ((poly[i].y > p.y) !== (poly[j].y > p.y) && p.x < (poly[j].x - poly[i].x) * (p.y - poly[i].y) / (poly[j].y - poly[i].y) + poly[i].x) c = !c; return c; }
/* smooth a list of numbers around a loop (or along a line) */
function blurList(a, r, closed) { const n = a.length; return a.map((_, i) => { let s = 0, c = 0; for (let j = -r; j <= r; j++) { const k = closed ? (i + j + n) % n : i + j; if (k < 0 || k >= n) continue; s += a[k]; c++; } return s / c; }); }

/* ================================================================ stage: renderer, light, the table */
function makeRenderer(T, canvas) {
  let r;
  try { r = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" }); } catch (e) { return null; }
  if (!r || !r.getContext()) return null;
  return r;
}
/* what the surfaces reflect: a dim studio with a bright panel overhead */
function studio(T, K, renderer, env) {
  const s = new T.Scene(), g = new T.SphereGeometry(20, 24, 16), p = g.attributes.position, col = [];
  const top = K.lin(env.lit ? "#22304A" : "#A9C0DE"), hor = K.lin(env.lit ? "#31405C" : "#DDE7F3"), bot = K.lin("#1A1F2A"), c = new T.Color();
  for (let i = 0; i < p.count; i++) { const y = p.getY(i) / 20; if (y >= 0) c.copy(hor).lerp(top, Math.pow(y, 0.6)); else c.copy(hor).lerp(bot, Math.min(1, -y * 4)); col.push(c.r, c.g, c.b); }
  g.setAttribute("color", new T.Float32BufferAttribute(col, 3));
  s.add(new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide })));
  const pan = (w, h, x, y, z, k) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(k, k, k * 1.05), side: T.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
  pan(9, 5, -8, 12, 6, env.lit ? 2.2 : 5); pan(3, 9, 14, 6, -6, env.lit ? 1.2 : 2.4);
  const pm = new T.PMREMGenerator(renderer), rt = pm.fromScene(s, 0.04);
  pm.dispose(); s.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  return rt;
}
function makeStage(T, K, canvas, renderer, env) {
  const q = K.q;
  renderer.setPixelRatio(q.dpr); renderer.setClearColor(0x000000, 0);
  renderer.outputEncoding = T.sRGBEncoding; renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = env.lit ? 1.1 : 1.0;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true;
  renderer.setSize(canvas.clientWidth || 800, canvas.clientHeight || 400, false);
  const scene = new T.Scene(), S = env.S, c = env.center;
  /* fog is mixed after encoding in r128, so it takes the card's sRGB value: the
     far side of a venue hazes into the card behind the canvas */
  scene.fog = new T.Fog(new T.Color(PAL.card), S, S * 4);
  const envRT = studio(T, K, renderer, env); scene.environment = envRT.texture;

  const soft = env.overcast ? 1 : 0;
  scene.add(new T.HemisphereLight(K.lin(env.lit ? "#9FB6DA" : "#D5E3F5"), K.lin(env.lit ? "#1B2130" : "#39414F"), env.lit ? 0.42 : lerp(0.5, 0.86, soft)));
  let key;
  if (env.lit) {                                   // floodlights: a pool of light on the field, the rest falls away
    key = new T.SpotLight(K.lin("#F2F7FF"), 1.55, 0, Math.atan((env.pool || S * 0.98) / (S * 1.9)), 0.95, 0);
    key.position.set(c.x + S * 0.22, S * 1.9, c.z + S * 0.34);
    key.shadow.camera.near = S * 0.6; key.shadow.camera.far = S * 3.2;
  } else {                                         // the sun, from over the viewer's left shoulder
    key = new T.DirectionalLight(K.lin(env.overcast ? "#EAF0FA" : "#FFEFD6"), lerp(1.42, 0.72, soft));
    key.position.set(c.x - S * 0.95, S * 1.35, c.z + S * 0.55);
    const sc = key.shadow.camera, e = S * 1.22; sc.left = -e; sc.right = e; sc.top = e; sc.bottom = -e; sc.near = 1; sc.far = S * 4.2;
  }
  key.target.position.copy(c); key.castShadow = true; key.shadow.mapSize.set(q.shadow, q.shadow);
  key.shadow.bias = env.lit ? -0.0004 : -0.0005; key.shadow.normalBias = S * 0.0016;
  const rim = new T.DirectionalLight(K.lin("#8FD8F2"), env.lit ? 0.32 : 0.3); rim.position.set(c.x + S * 0.9, S * 0.5, c.z - S * 1.1);
  scene.add(key, key.target, rim);

  /* the table: slate that fades out at its edge, under a radar scope */
  const gr = S * 2.7;
  const [fc, fx] = K.cv(256, 256), fg = fx.createRadialGradient(128, 128, 40, 128, 128, 128);
  fg.addColorStop(0, "#fff"); fg.addColorStop(0.6, "#b4b4b4"); fg.addColorStop(1, "#000"); fx.fillStyle = fg; fx.fillRect(0, 0, 256, 256);
  const floor = new T.Mesh(new T.CircleGeometry(gr, 72), new T.MeshLambertMaterial({ color: K.lin(PAL.table), transparent: true, alphaMap: K.tex(fc, { linear: true }), depthWrite: false }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(c.x, env.tableY - 0.6, c.z); floor.receiveShadow = true; floor.renderOrder = -4; scene.add(floor);
  const rings = K.pattern(1024, 1024, (x, w) => {
    const R = w / 2, n = 7;
    for (let i = 1; i <= n; i++) { x.beginPath(); x.arc(R, R, R * (i / (n + 0.5)), 0, Math.PI * 2); x.strokeStyle = "rgba(103,232,249," + (0.24 - i * 0.016).toFixed(3) + ")"; x.lineWidth = i === n ? 2.2 : 1.3; x.stroke(); }
    for (let a = 0; a < 360; a += 3) { const t = a * Math.PI / 180, r0 = R * (n / (n + 0.5)), len = a % 30 === 0 ? 20 : a % 15 === 0 ? 12 : 6; x.beginPath(); x.moveTo(R + Math.cos(t) * r0, R + Math.sin(t) * r0); x.lineTo(R + Math.cos(t) * (r0 + len), R + Math.sin(t) * (r0 + len)); x.strokeStyle = "rgba(103,232,249," + (a % 30 === 0 ? 0.3 : 0.15) + ")"; x.lineWidth = a % 30 === 0 ? 2 : 1.1; x.stroke(); }
    x.globalCompositeOperation = "destination-in"; const g = x.createRadialGradient(R, R, R * 0.1, R, R, R);
    g.addColorStop(0, "rgba(0,0,0,.6)"); g.addColorStop(0.5, "rgba(0,0,0,1)"); g.addColorStop(0.9, "rgba(0,0,0,.65)"); g.addColorStop(1, "rgba(0,0,0,0)"); x.fillStyle = g; x.fillRect(0, 0, w, w);
  }, { repeat: undefined });
  const scope = new T.Mesh(new T.PlaneGeometry(gr * 1.7, gr * 1.7), new T.MeshBasicMaterial({ map: rings, transparent: true, depthWrite: false, toneMapped: false, opacity: 0.8 }));
  scope.rotation.x = -Math.PI / 2; scope.position.set(c.x, env.tableY - 0.4, c.z); scope.renderOrder = -3; scene.add(scope);
  let sweep = null;
  if (!RM.matches) {                               // a slow radar sweep; skipped for reduced motion
    /* the glow is kept at full strength in the picture and turned down by the
       material: painted this faint, it would show its steps */
    const st = K.pattern(512, 512, (x, w) => {
      const im = x.createImageData(w, w), D = im.data, R = w / 2, Q = rng(9);
      for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
        const dx = i + 0.5 - R, dy = j + 0.5 - R, r = Math.hypot(dx, dy) / R, u = -Math.atan2(dy, dx) / 1.25, k = (j * w + i) * 4; D[k] = 103; D[k + 1] = 232; D[k + 2] = 249; if (r >= 1) continue;
        const tail = u >= 0 && u < 1 ? Math.pow(1 - u, 2.4) * 0.62 : 0, line = dx > 0 ? Math.exp(-dy * dy / 2.6) : 0;
        D[k + 3] = clamp((tail + line * 0.75) * smooth(0, 0.34, r) * (1 - smooth(0.5, 1, r)) * 255 + (tail ? (Q() - 0.5) * 7 : 0), 0, 255);
      }
      x.putImageData(im, 0, 0);
    }, { repeat: undefined });
    sweep = new T.Mesh(new T.CircleGeometry(gr * 0.66, 72), new T.MeshBasicMaterial({ map: st, transparent: true, depthWrite: false, toneMapped: false, blending: T.AdditiveBlending, opacity: 0.17 }));
    sweep.rotation.x = -Math.PI / 2; sweep.position.set(c.x, env.tableY - 0.3, c.z); sweep.renderOrder = -2; scene.add(sweep);
  }
  /* the light comes over the viewer's left shoulder, wherever the viewer starts */
  const lights = [[key, key.position.clone().sub(c)], [rim, rim.position.clone().sub(c)]], face = th => lights.forEach(([l, p]) => { l.position.set(c.x + p.x * Math.cos(th) + p.z * Math.sin(th), p.y, c.z - p.x * Math.sin(th) + p.z * Math.cos(th)); });
  return { scene, key, sweep, envRT, face };
}

/* the base every venue stands on: a slab in the shape of its grounds with a lit
   edge, and the soft shadow it throws on the table. paint(x) draws the top in
   shape coordinates (feet). */
function plinth(T, K, grp, outline, o) {
  const depth = o.depth || 16, y = o.y || 0;
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; outline.forEach(p => { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); });
  if (o.paint) {
    const w = x1 - x0, h = y1 - y0, W = K.q.hi ? 2048 : 1024, H = W, [c, x] = K.cv(W, H);
    x.setTransform(W / w, 0, 0, -H / h, -x0 * W / w, y1 * H / h); o.paint(x, W / w); x.setTransform(1, 0, 0, 1, 0, 0); K.grain(x, W, H, 0.1, 1); K.grain(x, W, H, 0.12, 12);
    grp.add(K.flat(outline, y, K.std("#ffffff", { map: K.tex(c), roughness: 0.95 }), { uv: (px, py) => [(px - x0) / w, (py - y0) / h], holes: o.holes }));
  }
  const L = outline.concat([outline[0]]), rowAt = (off, yy) => { const n = outline.length; return L.map((p, i) => { const k = i % n, nn = o.nrm[k]; return K.V3(p.x + nn.x * off, yy, -(p.y + nn.y * off)); }); };
  const cT = K.lin(PAL.soil), cB = K.lin(PAL.soilDk);
  grp.add(K.strip([rowAt(0, y), rowAt(1.6, y - 2), rowAt(1.6, y - depth)], K.std("#ffffff", { vertexColors: true, side: T.DoubleSide, roughness: 0.8 }), { color: r => r < 2 ? cT : cB, weld: true, receive: true }));
  const edge = K.strip([rowAt(1.9, y - 2.4), rowAt(1.9, y - 4.6)], K.bas(PAL.cyan2, { transparent: true, opacity: o.night ? 0.85 : 0.6, side: T.DoubleSide }), { receive: false }); edge.renderOrder = 2; edge.userData.noFit = true; grp.add(edge);
  /* contact shadow */
  const m = 0.22, w = (x1 - x0) * (1 + m * 2), h = (y1 - y0) * (1 + m * 2), [sc, sx] = K.cv(256, 256), px = p => [((p.x - x0) / (x1 - x0) + m) / (1 + 2 * m) * 256, (1 - ((p.y - y0) / (y1 - y0) + m) / (1 + 2 * m)) * 256];
  sx.shadowColor = "rgba(8,11,17,1)"; sx.shadowBlur = 26; sx.shadowOffsetX = 1000; sx.fillStyle = "#000"; sx.beginPath(); outline.forEach((p, i) => { const a = px(p); if (i) sx.lineTo(a[0] - 1000, a[1]); else sx.moveTo(a[0] - 1000, a[1]); }); sx.closePath(); sx.fill(); sx.fill();
  const sh = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: K.tex(sc), transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false, fog: false }));
  sh.rotation.x = -Math.PI / 2; sh.position.set((x0 + x1) / 2, y - depth - 0.1, -(y0 + y1) / 2); sh.renderOrder = -2; sh.userData.noFit = true; grp.add(sh);
}

/* ================================================================ wind, rain, snow, flags */
/* wind: ribbons that sweep across the venue, dipping into the bowl and out of it.
   Each carries comets (soft tail, bright head) downwind at a pace set by the
   forecast speed. One merged mesh, one scrolling texture. */
function windLines(T, K, scene, o) {
  const mph = o.mph || 0, str = clamp(mph / 20, 0.12, 1), S = o.S, R0 = rng(41 + Math.round(mph));
  const N = Math.round((K.q.hi ? 11 : 9) + str * 11), d = K.V2(o.dir.x, o.dir.z).normalize(), px = -d.y, pz = d.x, C = o.center, R = o.R || S;
  const rnd = (a, b) => a + R0() * (b - a), dash = S * 0.86, pos = [], uv = [], col = [], idx = [], cc = K.lin(PAL.cyan2);
  let vi = 0;
  for (let k = 0; k < N; k++) {
    const off = lerp(-R * 0.9, R * 0.9, (k + rnd(0.2, 0.8)) / N), half = Math.sqrt(Math.max(0, R * R - off * off)) * 1.04;
    if (half < R * 0.25) continue;
    const y0 = lerp(o.y0, o.y1, R0()), rise = rnd(-0.02, 0.03) * S, amp = rnd(0.01, 0.03) * S, fq = rnd(0.6, 1.2) * Math.PI / half, ph = rnd(0, 6.28), w = S * rnd(0.016, 0.026), u0 = R0(), a0 = rnd(0.6, 1), M = 72, pts = [];
    for (let i = 0; i <= M; i++) { const t = lerp(-half, half, i / M), lat = off + amp * Math.sin(fq * t + ph); pts.push(K.V3(C.x + d.x * t + px * lat, y0 + rise * (i / M) + amp * 0.35 * Math.sin(fq * 1.7 * t + ph * 2), C.z + d.y * t + pz * lat)); }
    let run = 0;
    for (let i = 0; i <= M; i++) {
      const P = pts[i], Q = pts[Math.min(M, i + 1)], B = pts[Math.max(0, i - 1)], tx = Q.x - B.x, tz = Q.z - B.z, tl = Math.hypot(tx, tz) || 1, nx = -tz / tl * w / 2, nz = tx / tl * w / 2;
      if (i) run += P.distanceTo(pts[i - 1]);
      const f = i / M, a = smooth(0, 0.2, f) * smooth(1, 0.8, f) * a0, u = u0 + run / dash;
      pos.push(P.x + nx, P.y, P.z + nz, P.x - nx, P.y, P.z - nz); uv.push(u, 0, u, 1); col.push(cc.r, cc.g, cc.b, a, cc.r, cc.g, cc.b, a);
      if (i < M) { const b = vi + i * 2; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
    }
    vi += (M + 1) * 2;
  }
  const comet = K.pattern(1024, 32, (x, w, h) => {
    const im = x.createImageData(w, h), D = im.data;
    for (let i = 0; i < w; i++) {
      const u = i / w, body = u < 0.94 ? Math.pow(smooth(0.18, 0.93, u), 2.2) : smooth(0.965, 0.94, u), wide = lerp(0.1, 0.5, smooth(0.2, 0.93, u));
      for (let j = 0; j < h; j++) { const v = Math.abs((j + 0.5) / h - 0.5) * 2, core = Math.exp(-Math.pow(v / wide, 2) * 2.2), k = (j * w + i) * 4; D[k] = D[k + 1] = D[k + 2] = 255; D[k + 3] = 255 * body * core; }
    }
    x.putImageData(im, 0, 0);
  });
  comet.wrapT = T.ClampToEdgeWrapping;
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2)); geo.setAttribute("color", new T.Float32BufferAttribute(col, 4)); geo.setIndex(idx);
  const mk = (map, op) => { const m = new T.Mesh(geo, new T.MeshBasicMaterial({ map, vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, toneMapped: false, fog: false, opacity: op })); m.renderOrder = 10; m.frustumCulled = false; scene.add(m); return m; };
  mk(comet, 0.7 + 0.3 * str);
  const line = K.pattern(4, 32, (x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, "rgba(255,255,255,0)"); g.addColorStop(0.42, "rgba(255,255,255,0)"); g.addColorStop(0.5, "rgba(255,255,255,1)"); g.addColorStop(0.58, "rgba(255,255,255,0)"); g.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = g; x.fillRect(0, 0, w, h); });
  mk(line, 0.12 + 0.1 * str);
  const speed = S * (0.1 + mph * 0.0125) / dash;
  return dt => { comet.offset.x -= dt * speed; };
}
/* snow: slow, wide-drifting flakes; the wind pushes them much further than rain */
function snowFall(T, K, scene, o) {
  const N = Math.round((320 + clamp((o.pct - 40) / 50, 0, 1) * 620) * (K.q.hi ? 1 : 0.6)), bx = o.box, rnd = (p, r) => p + Math.random() * (r - p);
  const push = o.dir ? clamp(o.mph / 18, 0.1, 1.2) : 0.05, fall = o.S * 0.13, pos = new Float32Array(N * 3), ph = new Float32Array(N), v = new Float32Array(N);
  for (let i = 0; i < N; i++) { pos[i * 3] = rnd(bx.x0, bx.x1); pos[i * 3 + 1] = rnd(0, bx.y1 * 1.3); pos[i * 3 + 2] = rnd(bx.z0, bx.z1); ph[i] = rnd(0, 6.28); v[i] = rnd(0.7, 1.3); }
  const geo = new T.BufferGeometry(); geo.setAttribute("position", new T.BufferAttribute(pos, 3));
  const dot = K.pattern(32, 32, (x, w) => { const g = x.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.5, "rgba(255,255,255,.8)"); g.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = g; x.fillRect(0, 0, w, w); }, { repeat: undefined });
  const pts = new T.Points(geo, new T.PointsMaterial({ map: dot, color: K.lin(PAL.chalk), size: 1, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false }));
  pts.material.userData.world = o.S * 0.0065; pts.frustumCulled = false; pts.renderOrder = 9; scene.add(pts);
  return (dt, t) => {
    for (let i = 0; i < N; i++) {
      const j = i * 3, sway = Math.sin((t || 0) * 0.9 + ph[i]) * o.S * 0.018;
      pos[j] += ((o.dir ? o.dir.x : 0) * push * fall + sway) * v[i] * dt; pos[j + 2] += ((o.dir ? o.dir.z : 0) * push * fall + sway * 0.6) * v[i] * dt; pos[j + 1] -= fall * v[i] * dt;
      if (pos[j + 1] < 0.5) { pos[j] = rnd(bx.x0, bx.x1); pos[j + 1] = bx.y1 * 1.3; pos[j + 2] = rnd(bx.z0, bx.z1); }
    }
    geo.attributes.position.needsUpdate = true;
  };
}
function rainFall(T, K, scene, o) {
  const N = Math.round((260 + clamp((o.pct - 40) / 50, 0, 1) * 640) * (K.q.hi ? 1 : 0.6)), a = Math.atan2(o.dir ? o.dir.x : 0, o.dir ? -o.dir.z : -1), tilt = o.dir ? Math.min(0.45, o.mph * 0.028) : 0.05;
  const vel = K.V3(Math.sin(a) * tilt, -1, -Math.cos(a) * tilt).normalize(), bx = o.box, rnd = (p, r) => p + Math.random() * (r - p), drops = [], P = new Float32Array(N * 6), C = new Float32Array(N * 8), len = o.S * 0.034, speed = o.S * 0.95, c = K.lin("#B9D6F2");
  for (let i = 0; i < N; i++) { drops.push(K.V3(rnd(bx.x0, bx.x1), rnd(0, bx.y1 * 1.3), rnd(bx.z0, bx.z1))); const k = rnd(0.35, 0.8); C.set([c.r, c.g, c.b, 0, c.r, c.g, c.b, k], i * 8); }
  const geo = new T.BufferGeometry(); geo.setAttribute("position", new T.BufferAttribute(P, 3)); geo.setAttribute("color", new T.BufferAttribute(C, 4));
  const mesh = new T.LineSegments(geo, new T.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.75, toneMapped: false, depthWrite: false }));
  mesh.frustumCulled = false; mesh.renderOrder = 9; scene.add(mesh);
  return dt => {
    for (let i = 0; i < N; i++) {
      const d = drops[i], j = i * 6; d.addScaledVector(vel, speed * dt);
      if (d.y < 0.5) d.set(rnd(bx.x0, bx.x1), bx.y1 * 1.3, rnd(bx.z0, bx.z1));
      P[j] = d.x - vel.x * len; P[j + 1] = d.y - vel.y * len; P[j + 2] = d.z - vel.z * len; P[j + 3] = d.x; P[j + 4] = d.y; P[j + 5] = d.z;
    }
    geo.attributes.position.needsUpdate = true;
  };
}
/* a cloth flag: hoist at the origin, flying along +x of its group */
function makeFlag(T, K, o) {
  const w = o.w, h = o.h, geo = new T.PlaneGeometry(w, h, 14, 5); geo.translate(w / 2, -h / 2, 0);
  const mat = o.map ? K.std("#ffffff", { map: o.map, side: T.DoubleSide }) : K.std(o.color || PAL.cyan, { side: T.DoubleSide, emissive: K.lin(o.color || PAL.cyan), emissiveIntensity: 0.4 });
  const mesh = new T.Mesh(geo, mat); mesh.userData.noFit = true; const grp = new T.Group(); grp.add(mesh);
  const base = geo.attributes.position.array.slice(), mph = o.mph || 0, lift = clamp(mph / 14, 0.15, 1), amp = 0.05 + clamp(mph / 25, 0, 1) * 0.16, freq = 2.2 + mph * 0.22, ph = Math.random() * 6;
  function update(t) {
    const a = geo.attributes.position.array;
    for (let i = 0; i < a.length; i += 3) { const x = base[i], u = x / w; a[i] = x * (0.82 + 0.18 * lift); a[i + 1] = base[i + 1] - (1 - lift) * u * u * h * 1.25; a[i + 2] = Math.sin(u * 7.5 - t * freq + ph) * amp * w * u + Math.sin(u * 3.1 - t * freq * 0.6) * amp * 0.4 * w * u; }
    geo.attributes.position.needsUpdate = true; geo.computeVertexNormals();
  }
  update(0);
  return { group: grp, update };
}

/* ================================================================ crowds, people, trees, cars */
/* a crowd is one cloud of little people, each a point that always faces the
   viewer: tens of thousands of them for the price of one draw */
function crowdOf(T, K, env, R) {
  const P = [], C = [], F = [], c = new T.Color(), memo = {};
  const col = h => memo[h] || (memo[h] = K.lin(h));
  const shirts = ["#EEF2F8", "#D7DDE8", "#AEB8CA", "#6E7A92", "#3E4A62", "#252D3D", "#C9A98C", "#7FB9D6"];
  return {
    get n() { return P.length / 3; },
    /* team: [main, second]; k: how much light falls there; share: how many wear the colors */
    add(x, y, z, team, k, share) {
      const u = R(), sh = share == null ? 0.52 : share;
      c.copy(col(u < sh * 0.72 ? team[0] : u < sh ? team[1] : shirts[(R() * shirts.length) | 0]));
      if (u < sh * 0.72) c.lerp(col("#ffffff"), 0.06);
      const s = k * (0.78 + R() * 0.44);
      P.push(x, y, z); C.push(c.r * s, c.g * s, c.b * s); F.push(s);
    },
    mesh(size, anims) {
      if (!P.length) return null;
      const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(P, 3)); g.setAttribute("color", new T.Float32BufferAttribute(C, 3));
      g.setAttribute("lit", new T.Float32BufferAttribute(F, 1));
      /* the picture is two masks: red takes the shirt and cap, green the face */
      const [k, x] = K.cv(32, 32), sh = x.createLinearGradient(0, 14, 0, 32); sh.addColorStop(0, "#ff0000"); sh.addColorStop(1, "#c80000"); x.fillStyle = sh; roundRect(x, 6, 13.4, 20, 18.6, 6); x.fill(); x.fillStyle = "#00ff00"; x.beginPath(); x.arc(16, 9.2, 5.3, 0, 7); x.fill(); x.fillStyle = "#ee0000"; x.beginPath(); x.arc(16, 9, 5.6, Math.PI, 0); x.fill();
      const map = new T.CanvasTexture(k); map.generateMipmaps = false; map.minFilter = T.LinearFilter;
      const mat = new T.PointsMaterial({ map, alphaTest: 0.4, vertexColors: true, size: 1 }), u = { value: 0 }; mat.userData.world = size || 3.1;
      mat.onBeforeCompile = s => {
        s.uniforms.uT = u; const move = anims && !RM.matches ? [
          "transformed.y += sin( uT * ( 1.1 + cph * 0.35 ) + cph ) * 0.16;",                                   // people shift, and now and then a wave goes round
          "float ca = atan( position.z, position.x ), cw = mod( uT * 0.62, 25.0 );",
          "transformed.y += 1.9 * smoothstep( 0.32, 0.0, abs( mod( ca - cw + 3.1416, 6.2832 ) - 3.1416 ) ) * step( cw, 6.2832 );"] : [];
        s.vertexShader = "uniform float uT;\nattribute float lit;\nvarying vec3 vFace;\n" + s.vertexShader.replace("#include <begin_vertex>", ["#include <begin_vertex>",
          "float cph = fract( sin( dot( position.xz, vec2( 12.99, 78.23 ) ) ) * 437.58 ) * 6.283;",
          "vFace = mix( vec3( 0.72, 0.41, 0.27 ), vec3( 0.17, 0.075, 0.04 ), pow( fract( cph * 7.31 ), 1.7 ) ) * lit;"].concat(move).join("\n"));
        s.fragmentShader = "varying vec3 vFace;\n" + s.fragmentShader.replace("#include <color_fragment>", "diffuseColor.rgb = diffuseColor.r * vColor + diffuseColor.g * vFace;");
      };
      if (anims && !RM.matches) anims.push((dt, t) => { u.value = t; });
      const m = new T.Points(g, mat); m.frustumCulled = false; return m;
    }
  };
}
/* players, coaches, officials: list = [{x, z, y, ry, c: jersey, h}] */
function people(T, K, grp, list, o) {
  o = o || {}; if (!list.length) return;
  const jersey = K.bag(), rest = K.bag();
  jersey.cyl(0.62, 0.86, 2.5, 0, 4.0, 0, "#ffffff", 8).cyl(0.24, 0.2, 2.1, 0.98, 4.0, 0.1, "#ffffff", 5, 0, 0, 0.28).cyl(0.24, 0.2, 2.1, -0.98, 4.0, 0.1, "#ffffff", 5, 0, 0, -0.28);
  if (o.cap) jersey.add(new T.SphereGeometry(0.56, 8, 5, 0, 6.3, 0, 1.6), K.at(0, 5.95, 0, 1, 1, 1), "#ffffff").box(0.8, 0.12, 0.6, 0, 6.0, 0.6, 0, "#ffffff");
  if (o.helmet) jersey.add(new T.SphereGeometry(0.62, 10, 8), K.at(0, 5.95, 0.05, 1, 1, 1.08), "#ffffff");
  rest.cyl(0.34, 0.4, 2.9, 0.42, 1.4, 0, o.pants || "#DDE3EC", 6, 0, 0, 0.06).cyl(0.34, 0.4, 2.9, -0.42, 1.4, 0, o.pants || "#DDE3EC", 6, 0, 0, -0.06);
  if (!o.helmet) rest.add(new T.SphereGeometry(0.5, 8, 6), K.at(0, 5.85, 0, 1, 1.1, 1), "#B98E70");
  const L = list.map(p => ({ x: p.x, y: p.y || 0, z: p.z, ry: p.ry || 0, s: [(p.h || 9) / 6.4, (p.h || 9) / 6.4, (p.h || 9) / 6.4], c: p.c }));
  grp.add(K.many(jersey.geo(), K.std("#ffffff", { roughness: 0.7 }), L), K.many(rest.geo(), K.std("#ffffff", { vertexColors: true, roughness: 0.8 }), L.map(p => Object.assign({}, p, { c: null }))));
}
/* leaves: cards that always face the viewer, each lit as if it sat on a rounded
   crown, so a tree reads as foliage from every side. They stir at the forecast
   wind, and hang still when there is none. clumps = [[x, y, z, radius], ...] */
function cards(T, L) {                             // L = [[x, y, z, nx, ny, nz, size, turn, shade], ...]
  const P = [], N = [], U = [], C = [], F = [], I = [];
  L.forEach((q, i) => { [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(e => { P.push(q[0], q[1], q[2]); N.push(q[3], q[4], q[5]); U.push(e[0], e[1]); C.push(q[8], q[8], q[8]); F.push(q[6], q[7]); }); I.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3); });
  const g = new T.BufferGeometry(), set = (name, l, w) => g.setAttribute(name, new T.Float32BufferAttribute(l, w)); set("position", P, 3); set("normal", N, 3); set("uv", U, 2); set("color", C, 3); set("puff", F, 2); g.setIndex(I); return g;
}
function leafCards(T, K, clumps, n, seed) {
  const R = rng(seed), L = [], d = K.V3(0, 0, 0), sum = clumps.reduce((a, q) => a + Math.pow(q[3], 1.6), 0), y0 = Math.min(...clumps.map(q => q[1] - q[3])), y1 = Math.max(...clumps.map(q => q[1] + q[3]));
  clumps.forEach((q, c) => {
    const m = Math.max(6, Math.round(n * Math.pow(q[3], 1.6) / sum));
    for (let i = 0; i < m; i++) {
      const h = 1 - (i + 0.5) / m * 1.8, a = i * 2.39996 + c * 1.3, r = Math.sqrt(Math.max(0, 1 - h * h)), x = q[0] + Math.cos(a) * r * q[3] * 0.95, y = q[1] + h * q[3] * 0.88, z = q[2] + Math.sin(a) * r * q[3] * 0.95;
      if (clumps.some((o, k) => k !== c && Math.hypot(x - o[0], y - o[1], z - o[2]) < o[3] * 0.7)) continue;      // buried in the clump next to it
      d.set(Math.cos(a) * r * 0.65 + x * 0.9, h * 0.65 + (y - (y0 + y1) / 2) * 0.9 + 0.4, Math.sin(a) * r * 0.65 + z * 0.9).normalize();
      L.push([x, y, z, d.x, d.y, d.z, q[3] * (0.9 + R() * 0.34), R() * 6.28, (0.6 + 0.6 * clamp((y - y0) / (y1 - y0), 0, 1)) * (0.84 + R() * 0.3)]);
    }
  });
  return cards(T, L.sort((a, b) => b[1] - a[1]));      // top first: from above, what is hidden is then skipped
}
/* what the leaves look like: color in one picture, outline in the other */
const LEAF = {
  broad(x, w, h, R, ink) {
    const leaf = (r, l, v) => { const a = R() * 6.2832; x.save(); x.translate(w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r); x.rotate(a + (R() - 0.5) * 1.9); x.fillStyle = ink(v); x.beginPath(); x.ellipse(0, 0, l, l * 0.46, 0, 0, 7); x.fill(); x.restore(); };
    for (let i = 0; i < 90; i++) leaf(Math.sqrt(R()) * 38, 10 + R() * 5, 128 + R() * 60); for (let i = 0; i < 84; i++) leaf(12 + R() * 38, 8 + R() * 6, 180 + R() * 75);
  },
  needle(x, w, h, R, ink) {                         // a bough, hanging from the top of the picture
    x.lineCap = "round"; for (let i = 0; i < 190; i++) { const f = i / 190, a = (R() - 0.5) * 2.1, l = h * (0.46 + R() * 0.4) * (1 - 0.22 * Math.abs(a)), y = h * 0.09, u = w / 2 + (R() - 0.5) * w * 0.2; x.strokeStyle = ink(110 + f * 80 + R() * 60); x.lineWidth = 2.2 + R() * 2.2; x.beginPath(); x.moveTo(u, y); x.quadraticCurveTo(u + Math.sin(a) * l * 0.5, y + Math.cos(a) * l * 0.36, u + Math.sin(a) * l * 0.62, y + Math.cos(a) * l * 0.92); x.stroke(); }
  },
  frond(x, w, h, R, ink) {                          // leaflets either side of a rib, base at the left
    for (let i = 0; i < 62; i++) { const u = w * (0.05 + 0.93 * i / 62), l = h * 0.49 * Math.pow(Math.sin(Math.PI * clamp(0.16 + 0.8 * i / 62, 0, 1)), 0.7); [-1, 1].forEach(d => { x.strokeStyle = ink(140 + R() * 100); x.lineWidth = 2.9; x.beginPath(); x.moveTo(u, h / 2); x.lineTo(Math.min(w, u + l * 0.5), h / 2 + d * l); x.stroke(); }); }
    x.strokeStyle = ink(235); x.lineWidth = 4; x.beginPath(); x.moveTo(0, h / 2); x.lineTo(w, h / 2); x.stroke();
  }
};
function leafMat(T, K, kind) {
  const memo = K.leaves || (K.leaves = {}), w = kind === "frond" ? 256 : 128, draw = (shape, back) => (x, a, h) => { x.fillStyle = back; x.fillRect(0, 0, a, h); LEAF[kind](x, a, h, rng(17), v => { v = shape ? 255 : v | 0; return "rgb(" + v + "," + v + "," + v + ")"; }); };
  K.sway = K.sway || { t: { value: 0 }, w: { value: 0 } };
  const tx = memo[kind] || (memo[kind] = { map: K.pattern(w, 128, draw(false, "#989898"), { repeat: undefined }), alphaMap: K.pattern(w, 128, draw(true, "#000"), { repeat: undefined, linear: true }) });
  /* edges are smoothed by coverage; the picture's own transparency is left alone */
  const m = new T.MeshLambertMaterial(Object.assign({ color: new T.Color(1.42, 1.42, 1.42), vertexColors: true, side: kind === "frond" ? T.DoubleSide : T.FrontSide, alphaTest: 0.38, alphaToCoverage: true, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.ZeroFactor, blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneFactor }, tx));
  if (kind === "frond") return m;
  m.onBeforeCompile = s => {
    s.uniforms.uT = K.sway.t; s.uniforms.uW = K.sway.w; s.uniforms.uHang = { value: kind === "needle" ? 1.1 : 0 };
    s.vertexShader = "attribute vec2 puff;\nuniform float uT;\nuniform float uW;\nuniform float uHang;\n" + s.vertexShader.replace("#include <project_vertex>", [
      "vec4 mvPosition = vec4( transformed, 1.0 ), stem = vec4( 0.0, transformed.y, 0.0, 1.0 ); float grow = 1.0, turn = puff.y;",
      "#ifdef USE_INSTANCING",
      "mvPosition = instanceMatrix * mvPosition; stem = instanceMatrix * stem; grow = length( instanceMatrix[ 1 ].xyz );",
      "#endif",
      "float gust = uW * ( sin( uT * 1.7 + mvPosition.x * 0.021 + mvPosition.z * 0.017 ) + 0.5 * sin( uT * 4.3 + puff.y * 3.0 ) );",
      "mvPosition = modelViewMatrix * mvPosition;",
      "turn += clamp( ( mvPosition.x - ( modelViewMatrix * stem ).x ) / ( grow * 0.15 ), - 1.0, 1.0 ) * uHang;",      // boughs splay to either side of the stem
      "turn += gust * 0.09; vec2 e = ( uv - 0.5 ) * puff.x * grow;",
      "mvPosition.xy += vec2( e.x * cos( turn ) - e.y * sin( turn ) + gust * grow * position.y * 0.012, e.x * sin( turn ) + e.y * cos( turn ) );",
      "gl_Position = projectionMatrix * mvPosition;"].join("\n"));
  };
  return m;
}
/* trees, one geometry a kind, shaded darker underneath: [what casts the shadow, trunk, leaves] */
const CROWN = [[0, 0.62, 0, 0.34], [0.24, 0.5, 0.1, 0.25], [-0.22, 0.54, 0.13, 0.26], [0.03, 0.48, -0.26, 0.25], [-0.08, 0.82, -0.04, 0.22]], CROWN2 = [[0.16, 0.74, -0.12, 0.21], [-0.2, 0.42, -0.14, 0.2], [0.12, 0.44, 0.27, 0.2], [0.1, 0.86, 0.08, 0.15], [-0.26, 0.7, -0.05, 0.18]];
const core = (T, K, L, k, d) => { const b = K.bag(), ico = new T.IcosahedronGeometry(1, d); L.forEach(q => b.add(ico, K.at(q[0], q[1], q[2], q[3] * 0.8, q[3] * 0.74, q[3] * 0.8, q[0] * 5), "#ffffff", v => k * (0.6 + 0.4 * clamp(v.y * 0.5 + 0.5, 0, 1)))); return b.geo(); };
const TREE = {
  oak(T, K, fine, many) {                          // a forest seen from afar gets fewer leaves a tree
    const L = fine ? CROWN.concat(CROWN2) : CROWN, n = fine ? (K.q.hi ? 170 : 100) : clamp((K.q.hi ? 9000 : 4500) / many, 28, K.q.hi ? 80 : 50);
    return [core(T, K, L, 0.42, fine ? 1 : 0), K.bag().cyl(0.045, 0.03, 0.4, 0, 0.2, 0, PAL.trunk, 6).geo(), leafCards(T, K, L, n, 3)];
  },
  pine(T, K, fine, many) {
    const b = K.bag(), R = rng(6), L = [], n = fine ? 11 : many > 160 ? 6 : 8, per = K.q.hi ? (fine ? 17 : many > 160 ? 8 : 11) : fine ? 10 : 7;
    for (let i = 0; i < n; i++) {                   // tiers of boughs, closer together toward the top
      const t = 1 - Math.pow(1 - i / (n - 1), 1.5), r = lerp(0.25, 0.026, Math.pow(t, 0.92)), y = 0.14 + t * 0.74, h = lerp(0.26, 0.1, t), m = Math.max(4, Math.round(per * r / 0.25));
      b.add(new T.ConeGeometry(r * 0.84, h, fine ? 9 : 6, 1, true), K.at(0, y + h / 2, 0, 1, 1, 1, i), "#ffffff", v => 0.5 - v.y * 0.9);
      for (let j = 0; j < m; j++) { const a = (j + R() * 0.7) / m * 6.2832 + i * 1.1, c = Math.cos(a), z = Math.sin(a), u = r * (0.62 + R() * 0.3); L.push([c * u, y + h * 0.3 + (R() - 0.5) * 0.03, z * u, c * 0.8, 0.6, z * 0.8, (r * 0.52 + 0.056) * (0.85 + R() * 0.3), (R() - 0.5) * 0.5, (0.72 + 0.44 * t) * (0.8 + R() * 0.4)]); }
    }
    b.add(new T.ConeGeometry(0.01, 0.1, 5, 1), K.at(0, 0.99, 0, 1, 1, 1), "#ffffff", () => 0.95); L.push([0, 0.955, 0, 0, 1, 0, 0.078, 0, 1.15]);
    return [b.geo(), K.bag().cyl(0.035, 0.03, 0.24, 0, 0.12, 0, PAL.trunk, 6).geo(), cards(T, L), "needle"];
  },
  palm(T, K) {
    const P = [], N = [], U = [], C = [], n = K.q.hi ? 15 : 11, v = K.V3(0, 0, 0);
    for (let i = 0; i < n; i++) {
      const fr = new T.PlaneGeometry(1, 1, 7, 2), p = fr.attributes.position, up = (i % 3) / 2, len = 0.4 + up * 0.05;
      for (let k = 0; k < p.count; k++) { const u = p.getX(k) + 0.5, w = p.getY(k); p.setXYZ(k, u * len * (1 - 0.16 * u * (1 - up)), lerp(0.05, 0.16, up) * Math.sin(u * 2.3) - lerp(0.36, 0.2, up) * u * u - Math.abs(w) * 0.05, -w * 0.21); } fr.computeVertexNormals();
      const g = fr.toNonIndexed(), q = g.attributes.position, t = g.attributes.uv, m = K.at(0, 0.87, 0, 1, 1, 1, i * 2.39996); for (let k = 0; k < q.count; k++) { v.fromBufferAttribute(q, k); const s = 0.72 + v.x * 1.1; v.applyMatrix4(m); P.push(v.x, v.y, v.z); v.set(v.x * 1.6, 0.8, v.z * 1.6).normalize(); N.push(v.x, v.y, v.z); U.push(t.getX(k), t.getY(k)); C.push(s, s, s); } fr.dispose(); g.dispose();
    }
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(P, 3)); g.setAttribute("normal", new T.Float32BufferAttribute(N, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(U, 2)); g.setAttribute("color", new T.Float32BufferAttribute(C, 3));
    return [g, K.bag().cyl(0.026, 0.017, 0.88, 0, 0.44, 0, "#7A6A5C", 6).geo(), null, "frond"];
  },
  cactus(T, K) {
    const b = K.bag(); b.cyl(0.075, 0.065, 0.86, 0, 0.43, 0, "#ffffff", 8).add(new T.SphereGeometry(0.066, 8, 5), K.at(0, 0.86, 0, 1, 1, 1), "#ffffff");
    [[1, 0.42, 0.3], [-1, 0.56, 0.2]].forEach(a => { b.cyl(0.045, 0.045, 0.16, a[0] * 0.13, a[1], 0, "#ffffff", 7, 0, 0, Math.PI / 2).cyl(0.045, 0.04, a[2], a[0] * 0.2, a[1] + a[2] / 2 - 0.02, 0, "#ffffff", 7); });
    return [b.geo(), null];
  },
  bush(T, K, fine) {
    const L = [[0, 0.4, 0, 0.5], [0.4, 0.3, 0.1, 0.36], [-0.36, 0.28, -0.12, 0.38]];
    return [core(T, K, L, 0.42, 0), null, leafCards(T, K, L, K.q.hi ? (fine ? 50 : 34) : 26, 5)];
  }
};
/* list = [{x, y, z, h, w, c}] of one kind */
function trees(T, K, grp, kind, list, fine) {
  if (!list.length) return;
  const g = TREE[kind](T, K, fine, list.length), L = list.map(t => ({ x: t.x, y: t.y || 0, z: t.z, ry: (t.x * 7.3 + t.z * 3.1) % 6.28, s: [(t.w || 1) * t.h, t.h, (t.w || 1) * t.h], c: t.c }));
  const m = g[3] === "frond" ? leafMat(T, K, "frond") : K.std("#ffffff", { vertexColors: true, roughness: 0.95, envMapIntensity: 0.25 }), body = K.many(g[0], m, L); grp.add(body);
  if (m.alphaMap) body.customDepthMaterial = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, alphaMap: m.alphaMap, alphaTest: 0.5 });
  if (g[1]) grp.add(K.many(g[1], K.std("#ffffff", { vertexColors: true }), L.map(p => Object.assign({}, p, { c: null }))));
  if (g[2]) grp.add(K.many(g[2], leafMat(T, K, g[3] || "broad"), L, { cast: false }));
}
const CARS = ["#DDE3EC", "#AEB8CA", "#59647A", "#2A3242", "#8C96AA", "#7A2F38", "#2F4F7A", "#EEF2F8", "#3B4456"];
function parked(T, K, grp, list) {
  if (!list.length) return;
  const b = K.bag().box(15, 3.2, 6.4, 0, 2.4, 0, 0, "#ffffff").box(8, 2.4, 5.6, -0.6, 5.0, 0, 0, "#8E9BB4");
  grp.add(K.many(b.geo(), K.std("#ffffff", { vertexColors: true, roughness: 0.45, envMapIntensity: 0.9 }), list.map(p => ({ x: p.x, y: p.y || 0, z: p.z, ry: p.ry, s: [1, 1, 1], c: p.c }))));
}

/* ================================================================ stands */
/* paint for a seating deck: one section wide (48 ft, its aisle at the left), eight rows deep */
function seatPaint(T, K, hex) {
  return K.pattern(256, 256, (x, w, h) => {
    x.fillStyle = "#6B768C"; x.fillRect(0, 0, w, h);
    const rh = h / 8, sw = (w - 22) / 20;
    for (let r = 0; r < 8; r++) {
      const y = r * rh; x.fillStyle = "rgba(12,16,24,.42)"; x.fillRect(0, y, w, rh * 0.18); x.fillStyle = "rgba(255,255,255,.10)"; x.fillRect(0, y + rh * 0.86, w, rh * 0.14);
      for (let i = 0; i < 20; i++) { x.fillStyle = hex; x.fillRect(20 + i * sw + 1, y + rh * 0.24, sw - 2, rh * 0.52); x.fillStyle = "rgba(255,255,255,.12)"; x.fillRect(20 + i * sw + 1, y + rh * 0.24, sw - 2, 3); }
    }
    x.fillStyle = "#9AA5BA"; x.fillRect(2, 0, 15, h); for (let r = 0; r < 16; r++) { x.fillStyle = r % 2 ? "rgba(10,14,20,.25)" : "rgba(255,255,255,.12)"; x.fillRect(2, r * h / 16, 15, h / 16); }
  });
}
/* the back of a stand: arcade, two concourses, raking frames. 64 x 96 ft */
function facadePaint(T, K, lit, o) {
  const draw = glow => (x, w, h) => {
    const X = w / 64, Y = h / 96, R = rng(9), Yh = f => h - f * Y;
    x.fillStyle = glow ? "#000" : (o && o.hex) || PAL.facade; x.fillRect(0, 0, w, h);
    if (!glow) { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, "rgba(255,255,255,.10)"); g.addColorStop(0.7, "rgba(0,0,0,.05)"); g.addColorStop(1, "rgba(0,0,0,.42)"); x.fillStyle = g; x.fillRect(0, 0, w, h); }
    const open = (a, b, u0, u1, warm) => { if (glow) { if (R() < warm) { const g = x.createLinearGradient(0, Yh(b), 0, Yh(a)); g.addColorStop(0, "rgba(255,214,150," + (0.55 + R() * 0.45) + ")"); g.addColorStop(1, "rgba(255,190,110,.18)"); x.fillStyle = g; x.fillRect(u0 * X, Yh(b), (u1 - u0) * X, (b - a) * Y); } } else { x.fillStyle = "#151C29"; x.fillRect(u0 * X, Yh(b), (u1 - u0) * X, (b - a) * Y); x.fillStyle = "rgba(160,190,225,.13)"; x.fillRect(u0 * X, Yh(b), (u1 - u0) * X, 1.2 * Y); } };
    for (let i = 0; i < 4; i++) { const u = i * 16; open(0, 14, u + 2.4, u + 13.6, 0.85); open(21, 33, u + 1.6, u + 14.4, 0.7); open(40, 50, u + 1.6, u + 14.4, 0.6); }
    if (!glow) {
      x.fillStyle = "rgba(255,255,255,.16)"; [17, 36, 53].forEach(f => x.fillRect(0, Yh(f + 1.6), w, 1.6 * Y)); x.fillStyle = "rgba(0,0,0,.3)"; [17, 36, 53].forEach(f => x.fillRect(0, Yh(f), w, 1 * Y));
      x.fillStyle = "rgba(0,0,0,.14)"; for (let i = 0; i < 8; i++) x.fillRect((i * 8 + 3) * X, Yh(96), 2 * X, 40 * Y);
    }
  };
  const map = K.pattern(512, 512, draw(false)); return { map, emissiveMap: lit ? K.pattern(256, 256, draw(true)) : null };
}
/* one seating deck along a path: rows climb from offset a(i), height ya(i) to
   offset b(i), height yb(i). Paint, crowd, aisles and vomitories. */
function deck(ctx, o) {
  const { K, grp, crowd, R } = ctx, path = o.path, nrm = o.nrm, n = path.length, cl = !!o.closed, m = cl ? n + 1 : n, sect = o.sect || 48, rowD = 3.15;
  const A = [], B = [], run = [0]; for (let i = 1; i < m; i++) run.push(run[i - 1] + path[i % n].distanceTo(path[(i - 1) % n]));
  const nSect = Math.max(1, Math.round(run[m - 1] / sect)), sl = run[m - 1] / nSect;
  for (let i = 0; i < m; i++) { const k = i % n, p = path[k], q = nrm[k]; A.push(K.V3(p.x + q.x * o.a(k), o.ya(k), -(p.y + q.y * o.a(k)))); B.push(K.V3(p.x + q.x * o.b(k), o.yb(k), -(p.y + q.y * o.b(k)))); }
  const mesh = K.strip([A, B], o.mat, { cast: true, weld: cl, uv: (r, i) => { const k = i % n; return [run[i] / sl, r * (o.b(k) - o.a(k)) / rowD / 8]; } });
  grp.add(mesh);
  if (o.fill === 0) return mesh;
  /* light on the crowd: by which way each bit of the deck faces */
  const N = mesh.geometry.attributes.normal, kd = ctx.keyDir, lum = []; for (let i = 0; i < m; i++) lum.push(ctx.env.lit ? 1 : 0.62 + 0.62 * Math.max(0, N.getX(i) * kd.x + N.getY(i) * kd.y + N.getZ(i) * kd.z));
  let maxD = 0; for (let i = 0; i < n; i++) maxD = Math.max(maxD, o.b(i) - o.a(i));
  const rows = Math.floor(maxD / rowD), step = o.step || (K.q.hi ? 2.45 : 3.9), fill = o.fill || 0.9;
  for (let r = 0; r < rows; r++) {
    const off = (r + 0.5) * rowD, vom = o.voms && Math.abs(r - o.voms) < 2.2;
    let want = R() * step, d = 0;
    for (let i = 0; i < m - 1; i++) {
      const k0 = i % n, k1 = (i + 1) % n, x0 = path[k0].x + nrm[k0].x * (o.a(k0) + off), y0 = path[k0].y + nrm[k0].y * (o.a(k0) + off), x1 = path[k1].x + nrm[k1].x * (o.a(k1) + off), y1 = path[k1].y + nrm[k1].y * (o.a(k1) + off), L = Math.hypot(x1 - x0, y1 - y0);
      while (want < d + L) {
        const f = (want - d) / L; want += step;
        const dep = lerp(o.b(k0) - o.a(k0), o.b(k1) - o.a(k1), f); if (off > dep - 1) continue;
        const s = lerp(run[i], run[i + 1], f) / sl, fr = s - Math.floor(s); if (fr < 0.075) continue;
        if (vom && Math.floor(s) % 2 === 0 && Math.abs(fr - 0.54) < 0.13) continue;
        if (R() > fill * (0.94 + 0.12 * Math.sin(s * 2.1 + r * 0.7))) continue;
        const u = off / dep, y = lerp(lerp(o.ya(k0), o.yb(k0), u), lerp(o.ya(k1), o.yb(k1), u), f), far = ctx.env.lit ? lerp(1, 0.55, u * (o.dim || 1)) : 1;
        const fx = lerp(x0, x1, f), fy = lerp(y0, y1, f); crowd.add(fx, y + 1.9, -fy, ctx.team(fx, fy, s / nSect), lerp(lum[i], lum[i + 1], f) * far * (o.k || 1), ctx.share);
      }
      d += L;
    }
  }
  if (o.voms) for (let s = 0; s < nSect; s += 2) {
    const at = (s + 0.54) * sl; let i = 0; while (i < m - 2 && run[i + 1] < at) i++;
    const f = (at - run[i]) / (run[i + 1] - run[i]), k0 = i % n, k1 = (i + 1) % n, off = (o.voms + 0.5) * rowD, dep = lerp(o.b(k0) - o.a(k0), o.b(k1) - o.a(k1), f); if (off + 5 > dep) continue;
    const g = (a, b) => lerp(a, b, f), nx = g(nrm[k0].x, nrm[k1].x), ny = g(nrm[k0].y, nrm[k1].y), a0 = g(o.a(k0), o.a(k1)), x = g(path[k0].x, path[k1].x) + nx * (a0 + off), y = g(path[k0].y, path[k1].y) + ny * (a0 + off), u = off / dep, ha = g(o.ya(k0), o.ya(k1)), hb = g(o.yb(k0), o.yb(k1)), hh = lerp(ha, hb, u), ry = Math.atan2(nx, -ny), sl2 = Math.atan2(hb - ha, dep);
    ctx.parts.box(11.4, 0.7, 12.6, x, hh + 0.35, -y, ry, "#8994AA", sl2).box(8.6, 0.7, 10, x, hh + 0.7, -y, ry, "#0D121B", sl2);
  }
  return mesh;
}
/* a level of glass boxes between two heights, with floor edges */
function suites(ctx, o) {
  const { T, K, grp } = ctx, n = o.path.length, m = o.closed ? n + 1 : n, at = (i, off, y) => { const k = i % n; return K.V3(o.path[k].x + o.nrm[k].x * off(k), y(k), -(o.path[k].y + o.nrm[k].y * off(k))); };
  const line = (off, y) => { const L = []; for (let i = 0; i < m; i++) L.push(at(i, off, y)); return L; }, lit = ctx.env.lit;
  const draw = glow => (x, w, h) => { const R = rng(17); x.fillStyle = glow ? "#000" : "#121A28"; x.fillRect(0, 0, w, h); for (let i = 0; i < 8; i++) { const u = i * w / 8; if (glow) { x.fillStyle = "rgba(255," + (205 + R() * 30 | 0) + ",150," + (0.45 + R() * 0.55).toFixed(2) + ")"; if (R() < 0.86) x.fillRect(u + 3, h * 0.16, w / 8 - 6, h * 0.62); } else { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, "#3C5372"); g.addColorStop(1, "#1A2436"); x.fillStyle = g; x.fillRect(u + 3, h * 0.14, w / 8 - 6, h * 0.66); } } if (!glow) { x.fillStyle = "#A9B4C8"; x.fillRect(0, 0, w, h * 0.1); x.fillRect(0, h * 0.88, w, h * 0.12); } };
  const mat = K.std("#ffffff", { map: K.pattern(256, 64, draw(false)), roughness: 0.25, metalness: 0.2, envMapIntensity: 1.1, side: T.DoubleSide });
  if (lit) { mat.emissive = K.lin("#ffffff"); mat.emissiveMap = K.pattern(256, 64, draw(true)); mat.emissiveIntensity = 0.95; }
  grp.add(K.strip([line(o.off, o.y0), line(o.off, o.y1)], mat, { cast: true, weld: o.closed, uScale: 72 }));
}
/* LED ribbon board along the front of an upper deck */
function ribbon(ctx, o) {
  const { T, K, grp } = ctx, n = o.path.length, m = o.closed ? n + 1 : n, L = y => { const a = []; for (let i = 0; i < m; i++) { const k = i % n; a.push(K.V3(o.path[k].x + o.nrm[k].x * o.off(k), y(k), -(o.path[k].y + o.nrm[k].y * o.off(k)))); } return a; };
  const t = K.pattern(1024, 32, (x, w, h) => { x.fillStyle = "#0B2A33"; x.fillRect(0, 0, w, h); const g = x.createLinearGradient(0, 0, w, 0); [[0, "#0E7490"], [0.25, "#67e8f9"], [0.5, "#0E7490"], [0.75, "#22d3ee"], [1, "#0E7490"]].forEach(s => g.addColorStop(s[0], s[1])); x.fillStyle = g; x.fillRect(0, 5, w, h - 10); x.fillStyle = "rgba(6,20,28,.55)"; for (let i = 0; i < w; i += 64) x.fillRect(i, 0, 3, h); });
  const m2 = K.strip([L(o.y0), L(o.y1)], new T.MeshBasicMaterial({ map: t, toneMapped: false, side: T.DoubleSide, color: new T.Color(ctx.env.lit ? 1 : 0.8, ctx.env.lit ? 1 : 0.8, ctx.env.lit ? 1 : 0.8) }), { receive: false, uScale: 420 });
  grp.add(m2); if (!RM.matches) ctx.anims.push(dt => { t.offset.x -= dt * 0.03; });
}

/* ================================================================ lights, boards, roofs */
/* a bank of floodlights on a mast; at night it glows and throws a faint beam */
function lightBank(ctx, at, h, face, o) {
  const { T, K, grp, parts, env } = ctx; o = o || {}; const w = o.w || 26, hh = o.hh || 12, y = at.y + h;
  parts.cyl(1.3, 0.8, h, at.x, at.y + h / 2, at.z, PAL.steel, 8);
  /* an open frame with round lamps in it, so a near one never blanks out the field */
  const head = new T.Object3D(); head.position.set(at.x, y + hh / 2, at.z); head.lookAt(face.x, at.y * 0.4, face.z); head.updateMatrix();
  const M = head.matrix, m4 = new T.Matrix4(), put = (sx, sy, sz, a, b, c) => { m4.compose(K.V3(a, b, c), new T.Quaternion(), K.V3(sx, sy, sz)); m4.premultiply(M); parts.add(ctx.ubox || (ctx.ubox = new T.BoxGeometry(1, 1, 1)), m4, PAL.steel); };
  for (let i = 0; i < 4; i++) put(w, 0.55, 0.9, 0, (i - 1.5) * hh / 3, -0.6); [-1, 1].forEach(s => put(0.7, hh, 1.1, s * w / 2, 0, -0.6));
  for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) ctx.lamps.push(new T.Matrix4().makeTranslation((i - 2.5) * w / 6.1, (j - 1) * hh / 3, 0).premultiply(M));
  if (env.lit) {
    const g = K.glow(o.glow || 120, "#E6F2FF", 0.62); g.position.copy(head.position); grp.add(g);
    if (K.q.hi && o.beam !== false) {
      const to = K.V3(face.x, 0, face.z), from = head.position, len = from.distanceTo(to) * 0.92;
      if (!ctx.beamM) { const bt = K.pattern(4, 128, (x, W, H) => { const g2 = x.createLinearGradient(0, 0, 0, H); g2.addColorStop(0, "rgba(220,238,255,1)"); g2.addColorStop(0.25, "rgba(210,232,255,.42)"); g2.addColorStop(1, "rgba(200,225,255,0)"); x.fillStyle = g2; x.fillRect(0, 0, W, H); }, { repeat: undefined }); ctx.beamM = new T.MeshBasicMaterial({ map: bt, transparent: true, opacity: 0.05, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, toneMapped: false, fog: false }); }
      const cg = new T.CylinderGeometry(w * 0.34, len * 0.3, len, 28, 1, true); cg.translate(0, -len / 2, 0); cg.rotateX(-Math.PI / 2);
      const beam = new T.Mesh(cg, ctx.beamM); beam.position.copy(from); beam.lookAt(to); beam.renderOrder = 8; beam.userData.noFit = true; grp.add(beam);
    }
  }
}
function lampHeads(ctx) {
  const { T, K, grp, env, lamps } = ctx; if (!lamps.length) return;
  const mk = (geo, mat) => { const m = new T.InstancedMesh(geo, mat, lamps.length); lamps.forEach((q, i) => m.setMatrixAt(i, q)); m.frustumCulled = false; m.userData.noFit = true; grp.add(m); return m; };
  const can = new T.CylinderGeometry(1.75, 1.2, 1.7, 10); can.rotateX(Math.PI / 2); mk(can, K.std("#4A566E", { roughness: 0.5 })).castShadow = true;
  const f = new T.CircleGeometry(1.6, 12); f.translate(0, 0, 0.88); mk(f, env.lit ? new T.MeshBasicMaterial({ color: new T.Color(1.6, 1.65, 1.7), toneMapped: false, fog: false }) : K.std("#D9E1EC", { roughness: 0.2, metalness: 0.3, envMapIntensity: 1.2 }));
}
/* the videoboard: what the feed says about this game, or the venue's name */
function boardLines(spec) {
  const g = spec.g || {}, ab = v => String(v || "").toUpperCase().slice(0, 4), A = ab(g.awayAb || g.away), H = ab(g.homeAb || g.home), L = [];
  if (A && H) L.push({ a: A, h: H });
  if (isN(g.temp) && !g.dome) L.push({ big: Math.round(g.temp) + "°", sub: isN(g.wind) ? "WIND " + Math.round(g.wind) + " MPH" : "", sub2: isN(g.rain) && g.rain >= 15 ? (g.wet === "snow" ? "SNOW " : "RAIN ") + Math.round(g.rain) + "%" : "" });
  else if (g.dome) L.push({ big: "ROOF", sub: "CLOSED", sub2: "" });
  return L;
}
function board(ctx, o) {
  const { T, K, grp, parts, env } = ctx, w = o.w, h = o.h, lines = o.lines || [], W = 1024, H = Math.round(W * h / w / 64) * 64;
  const [c, x] = K.cv(W, H), g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, (o.skin || {}).a || "#0C1626"); g.addColorStop(1, (o.skin || {}).b || "#0A2530"); x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.textAlign = "center"; x.textBaseline = "middle"; const f = (s, wt) => (wt || 700) + " " + s + "px Sora, \"Segoe UI\", Arial, sans-serif", fitTxt = (t, s, max) => { x.font = f(s); const m = x.measureText(t).width; if (m > max) x.font = f(s * max / m); };
  const m = lines.find(l => l.a), v = lines.find(l => l.big);
  if (m) {
    const y = v ? H * 0.25 : H * 0.5; [[m.a, ctx.away || ANY, W * 0.25], [m.h, ctx.home || ANY, W * 0.75]].forEach(p => { x.fillStyle = p[1][0]; roundRect(x, p[2] - W * 0.2, y - H * 0.165, W * 0.4, H * 0.33, 18); x.fill(); x.strokeStyle = "rgba(255,255,255,.35)"; x.lineWidth = 4; x.stroke(); x.fillStyle = "#fff"; fitTxt(p[0], H * 0.25, W * 0.34); x.fillText(p[0], p[2], y + H * 0.01); });
    x.fillStyle = "#9FB2CC"; x.font = f(H * 0.13, 600); x.fillText(o.vs || "@", W / 2, y);
  }
  if (v) { const y = m ? H * 0.71 : H * 0.5, z = m ? 1 : 1.5; x.fillStyle = "#EAF7FF"; fitTxt(v.big, H * 0.42 * z, W * 0.4); x.fillText(v.big, W * 0.25, y); x.fillStyle = "#67e8f9"; fitTxt(v.sub, H * 0.17 * z, W * 0.46); x.fillText(v.sub, W * 0.71, v.sub2 ? y - H * 0.1 * z : y); if (v.sub2) { x.fillStyle = "#C7D6EA"; fitTxt(v.sub2, H * 0.15 * z, W * 0.46); x.fillText(v.sub2, W * 0.71, y + H * 0.11 * z); } }
  if (!m && !v && o.title) { x.fillStyle = "#EAF7FF"; fitTxt(o.title, H * 0.36, W * 0.88); x.fillText(o.title, W / 2, H * (o.sub ? 0.4 : 0.52)); if (o.sub) { x.fillStyle = "#67e8f9"; fitTxt(o.sub, H * 0.17, W * 0.8); x.fillText(o.sub, W / 2, H * 0.72); } }
  x.fillStyle = "rgba(0,0,0,.13)"; for (let yy = 0; yy < H; yy += 4) x.fillRect(0, yy, W, 1);
  const s = new T.Group(); s.position.set(o.x, o.y, o.z); s.rotation.y = o.ry || 0; if (o.tilt) s.rotateX(o.tilt);
  const fc = (o.skin || {}).frame || "#2A3346", fr = K.bag().box(w + 5, h + 5, 5, 0, 0, -2.8, 0, fc).box(w + 7, 2, 7, 0, h / 2 + 3, -2.6, 0, PAL.steel).box(w + 7, 2, 7, 0, -h / 2 - 3, -2.6, 0, PAL.steel); [-1, 1].forEach(q => fr.box(2, h + 7, 7, q * (w / 2 + 3), 0, -2.6, 0, PAL.steel));
  for (let i = 0; i < 6; i++) fr.box(1.2, h + 4, 1.4, lerp(-w / 2, w / 2, i / 5), 0, -6.2, 0, "#566178"); s.add(fr.mesh());
  const nx = Math.sin(o.ry || 0), nz = Math.cos(o.ry || 0); if (o.hide !== false) ctx.views.push(cam => { s.visible = (cam.position.x - o.x) * nx + (cam.position.z - o.z) * nz > -8; });
  const k = env.lit ? 1 : 0.92, sm = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: K.tex(c), toneMapped: false, color: new T.Color(k, k, k) })); sm.position.z = 0.05; s.add(sm); grp.add(s);
  (o.legs || []).forEach(q => { const lx = o.x + Math.cos(o.ry || 0) * q * w / 2, lz = o.z - Math.sin(o.ry || 0) * q * w / 2, bk = 4, bx = -Math.sin(o.ry || 0) * bk, bz = -Math.cos(o.ry || 0) * bk, top = o.y - h / 2, y0 = o.base || 0; parts.box(3.4, top - y0 - 1, 3.4, lx + bx, (top + y0) / 2, lz + bz, o.ry || 0, PAL.concreteDk); });
  if (env.lit) { const gl = K.glow(Math.max(w, h) * 1.7, "#5BBFD8", 0.2); gl.position.set(o.x + Math.sin(o.ry || 0) * 6, o.y, o.z + Math.cos(o.ry || 0) * 6); grp.add(gl); }
}
/* a closed roof, drawn as its frame with a skin you can see through:
   edge = the rim as Vector3s, rise = how far the crown stands above it */
function roofFrame(ctx, edge, rise, o) {
  const { T, K, grp } = ctx, B = K.bag(), n = edge.length, ctr = edge.reduce((a, p) => a.add(p), K.V3(0, 0, 0)).multiplyScalar(1 / n); o = o || {};
  const up = (p, f) => K.V3(lerp(p.x, ctr.x, f), p.y + rise * Math.sin(f * Math.PI / 2), lerp(p.z, ctr.z, f)), ribs = o.ribs || 20, seg = 9, rows = [], NR = 8;
  for (let k = 0; k < ribs; k++) { const p = edge[Math.round(k * n / ribs) % n]; let a = up(p, 0); for (let j = 1; j <= seg; j++) { const b = up(p, j / seg * 0.985); B.bar(a, b, lerp(2.1, 1.1, j / seg), PAL.white, 6); a = b; } }
  [0, 0.3, 0.58, 0.82].forEach((f, q) => { for (let i = 0; i < n; i += 2) B.bar(up(edge[i], f), up(edge[(i + 2) % n], f), q ? 0.9 : 2.8, q ? PAL.steel : PAL.white, 6); });
  const m = B.mesh({ mat: { roughness: 0.45, metalness: 0.25, envMapIntensity: 1 }, cast: false }); m.renderOrder = 6; grp.add(m);
  for (let j = 0; j <= NR; j++) { const r = []; for (let i = 0; i <= n; i++) r.push(up(edge[i % n], j / NR)); rows.push(r); }
  const skin = K.strip(rows, new T.MeshBasicMaterial({ color: K.lin("#CFE6F5"), transparent: true, opacity: 0.075, depthWrite: false, side: T.DoubleSide, toneMapped: false }), { receive: false }); skin.renderOrder = 7; grp.add(skin);
}

/* a sheet of water: dark, glossy, with ripples that drift */
function water(ctx, poly, y, o) {
  const { K, grp, anims } = ctx, N = 256; o = o || {};
  if (!ctx.ripple) {
    const [c, x] = K.cv(N, N), im = x.createImageData(N, N), D = im.data, R = rng(21), W = [], H = new Float32Array(N * N);
    for (let i = 0; i < 26; i++) { const a = R() * 6.283, f = 2 + R() * 13; W.push([Math.round(Math.cos(a) * f), Math.round(Math.sin(a) * f), R() * 6.283, 1 / (1 + f * 0.55)]); }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let v = 0; for (const w of W) v += Math.sin((w[0] * i + w[1] * j) / N * 6.28319 + w[2]) * w[3]; H[j * N + i] = v; }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const dx = H[j * N + (i + 1) % N] - H[j * N + (i + N - 1) % N], dy = H[((j + 1) % N) * N + i] - H[((j + N - 1) % N) * N + i], l = Math.hypot(dx, dy, 1.1), k = (j * N + i) * 4; D[k] = 127.5 - dx / l * 127; D[k + 1] = 127.5 + dy / l * 127; D[k + 2] = 127.5 + 1.1 / l * 127; D[k + 3] = 255; }
    x.putImageData(im, 0, 0); ctx.ripple = K.tex(c, { linear: true, repeat: null });
    anims.push(dt => { ctx.ripple.offset.x += dt * 0.012; ctx.ripple.offset.y += dt * 0.007; });
  }
  const m = K.std(o.color || PAL.water, { normalMap: ctx.ripple, roughness: 0.2, metalness: 0.05, envMapIntensity: ctx.env.lit ? 1.2 : 0.8 }); m.normalScale.set(o.rough || 0.26, o.rough || 0.26);
  const sc = o.scale || 120, mesh = K.flat(poly, y, m, { uv: (a, b) => [a / sc, b / sc] }); grp.add(mesh); return mesh;
}
/* keep the part of a polygon on the far side of a line: n.p >= d */
function clipHalf(poly, nx, ny, d) {
  const out = [], f = p => p.x * nx + p.y * ny - d;
  poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length], a = f(p), b = f(q); if (a >= 0) out.push(p.clone()); if ((a >= 0) !== (b >= 0)) out.push(p.clone().lerp(q, a / (a - b))); });
  return out;
}
/* a smooth outline around everything standing on the grounds */
function hull(K, pts, ctr, n, margin, r) {
  const m = pts.length, rad = [];
  for (let k = 0; k < n; k++) {
    const a = k / n * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a); let best = 0;
    for (let i = 0; i < m; i++) { const p = pts[i], q = pts[(i + 1) % m], ex = q.x - p.x, ey = q.y - p.y, den = dx * ey - dy * ex; if (Math.abs(den) < 1e-9) continue; const px = p.x - ctr.x, py = p.y - ctr.y, t = (px * ey - py * ex) / den, s = (px * dy - py * dx) / den; if (t > best && s >= -1e-6 && s <= 1 + 1e-6) best = t; }
    rad.push(best);
  }
  /* widen before smoothing, so nothing pokes through */
  const w = r || 6, mx = rad.map((_, i) => { let v = 0; for (let j = -w; j <= w; j++) v = Math.max(v, rad[(i + j + n) % n]); return v; }), sm = blurList(mx, w, true);
  return sm.map((v, k) => K.V2(ctr.x + Math.cos(k / n * Math.PI * 2) * (v + margin), ctr.y + Math.sin(k / n * Math.PI * 2) * (v + margin)));
}
/* close the open end of a stand: profile = [[offset, height], ...] at path point i */
function endcap(ctx, p, q, profile, mat) {
  const { T, K, grp } = ctx, geo = new T.ShapeGeometry(new T.Shape(profile.map(a => K.V2(a[0], a[1])))), A = geo.attributes.position;
  for (let k = 0; k < A.count; k++) { const o = A.getX(k), h = A.getY(k); A.setXYZ(k, p.x + q.x * o, h, -(p.y + q.y * o)); }
  geo.computeVertexNormals(); const m = new T.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; grp.add(m);
}
/* paint for the grounds around a stadium: paving, a green belt, paths in */
function groundsPaint(x, k, ring, o) {
  const poly = a => { x.beginPath(); a.forEach((p, i) => i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y)); x.closePath(); }, c = o.c || { x: 0, y: 0 };
  x.fillStyle = PAL.pave; x.fillRect(-2000, -2000, 4000, 4000);
  x.strokeStyle = "rgba(255,255,255,.055)"; x.lineWidth = 0.9; for (let i = 0; i < 180; i++) { const a = i / 180 * Math.PI * 2; x.beginPath(); x.moveTo(c.x + Math.cos(a) * 150, c.y + Math.sin(a) * 150); x.lineTo(c.x + Math.cos(a) * 900, c.y + Math.sin(a) * 900); x.stroke(); }
  [16, 30].forEach(d => { poly(ring(d)); x.lineWidth = 0.8; x.strokeStyle = "rgba(255,255,255,.08)"; x.stroke(); });
  poly(ring(41)); x.lineWidth = 15; x.strokeStyle = "#2C5A49"; x.stroke();
  (o.paths || []).forEach(a => { x.save(); x.translate(c.x, c.y); x.rotate(a); x.fillStyle = PAL.pave2; x.fillRect(150, -26, 800, 52); x.restore(); });
  poly(ring(-2)); x.shadowColor = "rgba(6,9,14,.9)"; x.shadowBlur = 26 * k; x.fillStyle = "#1a1f29"; x.fill(); x.shadowBlur = 0;
}
/* the convex outline of a set of points */
function convex(pts) {
  const p = pts.slice().sort((a, b) => a.x - b.x || a.y - b.y), cr = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x), half = L => { const h = []; L.forEach(q => { while (h.length > 1 && cr(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); }); h.pop(); return h; };
  return half(p).concat(half(p.slice().reverse()));
}
/* push p out from q until it is d away */
function away(p, q, d) { const v = p.clone().sub(q), l = v.length(); return l > 1e-6 ? q.clone().add(v.multiplyScalar(Math.max(l, d) / l)) : q.clone().add(v.set(0, d)); }

/* ================================================================ football stadium (NFL + college) */
function rrect(K, hx, hy, r, n) {
  const pts = [];
  [[hx - r, hy - r, 0], [-hx + r, hy - r, Math.PI / 2], [-hx + r, -hy + r, Math.PI], [hx - r, -hy + r, Math.PI * 1.5]].forEach(([cx, cy, a0]) => { for (let i = 0; i <= n; i++) { const a = a0 + (Math.PI / 2) * i / n; pts.push(K.V2(cx + Math.cos(a) * r, cy + Math.sin(a) * r)); } });
  return pts;
}
/* the field, painted: 456 x 264 ft including the sidelines */
function gridiron(ctx, o) {
  const { K, home } = ctx, FW = 456, FH = 264, W = K.q.hi ? 4096 : 2048, H = W / 2, [c, x] = K.cv(W, H);
  const S = () => x.setTransform(W / FW, 0, 0, H / FH, W / 2, H / 2), rect = (a, b, cc, d, f) => { x.fillStyle = f; x.fillRect(a, b, cc - a, d - b); };
  const T1 = o.turf[0], T2 = o.turf[1], deep = K.mixHex(T1, "#10202A", 0.32); S();
  rect(-228, -132, 228, 132, deep);
  for (let i = -19; i < 19; i++) if (i % 2) rect(i * 12, -132, i * 12 + 12, 132, "rgba(255,255,255,.025)");
  for (let i = -10; i < 10; i++) rect(i * 15, -80, i * 15 + 15, 80, i % 2 ? T1 : T2);
  /* a season's wear between the hashes */
  let gr = x.createRadialGradient(0, 0, 10, 0, 0, 120); gr.addColorStop(0, "rgba(120,104,60,.20)"); gr.addColorStop(1, "rgba(120,104,60,0)"); x.save(); x.scale(1.2, 0.34); x.fillStyle = gr; x.beginPath(); x.arc(0, 0, 120, 0, 7); x.fill(); x.restore();
  x.setTransform(1, 0, 0, 1, 0, 0); K.grain(x, W, H, 0.34, K.q.hi ? 2 : 1); K.grain(x, W, H, 0.24, 14); S();
  /* end zones in the home color */
  [1, -1].forEach(e => {
    /* a neutral site gives each team an end zone */
    const side = o.split && e < 0 ? ctx.away : home, name = String((o.split && e < 0 ? o.awayName : o.name) || "").toUpperCase(), ez = K.mixHex(side[0], T1, 0.2);
    rect(e > 0 ? 150 : -180, -80, e > 0 ? 180 : -150, 80, ez);
    x.save(); x.beginPath(); x.rect(e > 0 ? 150 : -180, -80, 30, 160); x.clip(); x.fillStyle = "rgba(255,255,255,.045)"; for (let i = -14; i < 14; i++) { x.beginPath(); x.moveTo(e * 150, i * 14); x.lineTo(e * 150, i * 14 + 7); x.lineTo(e * 180, i * 14 + 27); x.lineTo(e * 180, i * 14 + 20); x.fill(); } x.restore();
    if (name) { x.save(); x.translate(e * 165, 0); x.rotate(e * Math.PI / 2 * -1); const px = 21; x.font = "800 " + px + "px Sora, \"Segoe UI\", Arial, sans-serif"; const w0 = x.measureText(name).width, k = Math.min(1.45, 136 / w0); x.scale(k * Math.min(1, 1.25 / k), Math.min(1, k * 1.05)); x.textAlign = "center"; x.textBaseline = "middle"; x.lineJoin = "round"; x.lineWidth = 2.6; x.strokeStyle = side[1] === "#EEF2F8" ? "rgba(10,14,22,.55)" : side[1]; x.strokeText(name, 0, 0.8); x.fillStyle = "#F4F7FB"; x.fillText(name, 0, 0.8); x.restore(); }
  });
  const ch = "rgba(244,248,252,.94)"; x.fillStyle = ch;
  [[-186, 80, 186, 86], [-186, -86, 186, -80], [180, -86, 186, 86], [-186, -86, -180, 86]].forEach(b => rect(b[0], b[1], b[2], b[3], ch));
  for (let yd = -50; yd <= 50; yd += 5) { const w = Math.abs(yd) === 50 ? 1 : 0.42; rect(yd * 3 - w, -80, yd * 3 + w, 80, ch); }
  const hz = o.college ? 20 : 9.25; for (let yd = -49; yd <= 49; yd++) if (yd % 5) [hz, -hz, 78, -78].forEach(z => rect(yd * 3 - 0.24, z - 1.15, yd * 3 + 0.24, z + 1.15, ch));
  [10, 20, 30, 40, 50, 40, 30, 20, 10].forEach((n, i) => [1, -1].forEach(sd => { x.save(); x.translate((i - 4) * 30, sd * 50); if (sd < 0) x.rotate(Math.PI); x.font = "800 13px Sora, \"Segoe UI\", Arial, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillStyle = ch; const s = String(n); x.fillText(s[0], -5.4, 0); x.fillText(s[1], 5.4, 0); if (n !== 50) { const dir = (i < 4 ? -1 : 1) * sd; x.beginPath(); x.moveTo(dir * 14.6, -5.2); x.lineTo(dir * 17.4, -4.2); x.lineTo(dir * 14.6, -3.2); x.fill(); } x.restore(); }));
  [1, -1].forEach(e => { rect(e * 144 - 0.4, -1.6, e * 144 + 0.4, 1.6, ch); });
  /* our own mark at midfield: the radar scope */
  x.save(); x.lineWidth = 0.9; [19, 12.6, 6.2].forEach((r, i) => { x.beginPath(); x.arc(0, 0, r, 0, 7); x.strokeStyle = i ? "rgba(103,232,249,.6)" : "rgba(103,232,249,.95)"; x.lineWidth = i ? 0.55 : 1.2; x.stroke(); }); const sw = x.createLinearGradient(0, 0, 14, -14); sw.addColorStop(0, "rgba(34,211,238,.10)"); sw.addColorStop(1, "rgba(34,211,238,.6)"); x.fillStyle = sw; x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, 18.4, -Math.PI / 2, -0.35); x.closePath(); x.fill(); x.fillStyle = "#67e8f9"; x.beginPath(); x.arc(0, 0, 1.4, 0, 7); x.fill(); x.restore();
  /* benches' rubber matting, and shade at the foot of the wall */
  [1, -1].forEach(s => { rect(-78, s > 0 ? 96 : -112, 78, s > 0 ? 112 : -96, "rgba(18,24,34,.5)"); });
  x.setTransform(1, 0, 0, 1, 0, 0);
  return K.std("#ffffff", { map: K.tex(c), roughness: 0.96, envMapIntensity: 0.25 });
}
/* the few stadiums whose bowl we know to be one deck, all the way round */
const ONE_DECK = { "Michigan": 1, "UCLA": 1, "USC": 1, "Yale": 1, "GB": 1 };
/* and those with a roof over the seats: all the way round, or along the sidelines only */
const CANOPY = { MIA: 1, BUF: 1, SEA: 2 };
function buildFootball(ctx) {
  const { T, K, grp, env, spec, R, parts, anims } = ctx, V2 = K.V2, g = spec.g || {}, college = spec.sport === "cfb";
  const code = String(g.homeAb && NFL[g.homeAb] ? g.homeAb : g.home || "").toUpperCase(), known = isN(g.bearing), b = known ? g.bearing : 0;
  const own = c => /^#?[0-9a-f]{6}$/i.test(String(c || "")) ? ["#" + String(c).replace("#", ""), "#EEF2F8"] : null;
  ctx.home = college ? CFB[g.home] || own(g.homeColor) || ANY : NFL[code] || ANY; ctx.away = college ? CFB[g.away] || own(g.awayColor) || ["#DDE3EC", "#6E7A92"] : NFL[String(g.away || "").toUpperCase()] || ["#DDE3EC", "#6E7A92"];
  const hasGame = !!g.away, neutral = !!g.neutral && hasGame;
  /* home colors all round but for one visiting corner; a neutral site splits down the middle */
  ctx.team = (x, y) => neutral ? (y > 0 ? ctx.home : ctx.away) : hasGame && x < -150 && y > 60 && x + 1.1 * y < 40 ? ctx.away : ctx.home;
  const called = (t, ab) => college ? (String(t || "").length <= 12 ? t : ab || String(t).slice(0, 12)) : NICK[String(ab && NFL[ab] ? ab : t || "").toUpperCase()] || ab || t, name = called(g.home, g.homeAb);

  /* the bowl: a lower deck, a level of suites, and an upper deck that sweeps up
     along the sidelines and dips behind the end zones */
  const one = ONE_DECK[college ? g.home : code], N = K.q.hi ? 176 : 120, front = resample(rrect(K, 222, 126, 60, 16), N, true), nrm = outward(front, true, V2(0, 0));
  const side = blurList(front.map(p => smooth(175, 95, Math.abs(p.x))), 9, true), U = side.map(s => one ? 0 : college ? s : lerp(0.42, 1, s));
  const L1 = one ? 134 : college ? 88 : 74, H1 = one ? 56 : college ? 38 : 32, y0 = 4.5, uA = L1 - 12, uH = H1 + 15;
  const upB = i => uA + 6 + 58 * U[i], upY = i => uH + 3 + 37 * U[i], rimO = i => Math.max(L1 + 5, U[i] > 0.06 ? upB(i) + 4 : 0), rimH = i => U[i] > 0.06 ? upY(i) + 4 : H1 + 6;
  const outO = blurList(front.map((_, i) => rimO(i)), 3, true), outH = blurList(front.map((_, i) => rimH(i)), 2, true);
  const shell = off => front.map((p, i) => V2(p.x + nrm[i].x * off(i), p.y + nrm[i].y * off(i)));

  /* grounds */
  const base = resample(shell(i => outO[i] + 52), N, true), bn = outward(base, true, V2(0, 0)); env.tableY = -17;
  const poly = (x, a) => { x.beginPath(); a.forEach((p, i) => i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y)); x.closePath(); };
  plinth(T, K, grp, base, { nrm: bn, night: env.lit, depth: 16, paint: (x, k) => {
    x.fillStyle = PAL.pave; x.fillRect(-900, -900, 1800, 1800);
    x.strokeStyle = "rgba(255,255,255,.055)"; x.lineWidth = 0.9; for (let i = 0; i < 180; i++) { const a = i / 180 * Math.PI * 2; x.beginPath(); x.moveTo(Math.cos(a) * 180, Math.sin(a) * 180); x.lineTo(Math.cos(a) * 760, Math.sin(a) * 760); x.stroke(); }
    [16, 30].forEach(d => { poly(x, shell(i => outO[i] + d)); x.lineWidth = 0.8; x.strokeStyle = "rgba(255,255,255,.08)"; x.stroke(); });
    poly(x, shell(i => outO[i] + 41)); x.lineWidth = 15; x.strokeStyle = "#2C5A49"; x.stroke(); x.lineWidth = 1; x.strokeStyle = "rgba(255,255,255,.12)";
    [0, Math.PI / 2, Math.PI, Math.PI * 1.5].forEach(a => { x.save(); x.rotate(a); x.fillStyle = PAL.pave2; x.fillRect(150, -26, 700, 52); x.restore(); });
    poly(x, shell(i => outO[i] - 2)); x.shadowColor = "rgba(6,9,14,.9)"; x.shadowBlur = 26 * k; x.fillStyle = "#1a1f29"; x.fill(); x.shadowBlur = 0;
  } });
  const tr = []; shell(i => outO[i] + 41).forEach((p, i) => { if (i % (K.q.hi ? 2 : 3) || Math.min(Math.abs(p.x), Math.abs(p.y)) < 34) return; tr.push({ x: p.x + (R() - 0.5) * 6, z: -p.y + (R() - 0.5) * 6, h: 19 + R() * 9, c: K.mixHex(PAL.leaf, PAL.leaf2, R()) }); });
  trees(T, K, grp, "oak", tr);
  /* people on the concourse outside */
  for (let i = 0; i < (K.q.hi ? 620 : 260); i++) { const a = R() * N | 0, d = 8 + R() * 24, p = front[a], q = nrm[a]; ctx.crowd.add(p.x + q.x * (outO[a] + d), 2.4, -(p.y + q.y * (outO[a] + d)), ctx.home, env.lit ? 0.32 : 0.95, 0.6); }

  /* field */
  const turf = college && TURF[g.home] || [PAL.turf, PAL.turf2], fm = gridiron(ctx, { turf, name, college, split: neutral, awayName: called(g.away, g.awayAb) });
  grp.add(K.flat(resample(rrect(K, 224, 128, 60, 14), 80, true), 0.6, fm, { uv: (px, py) => [px / 456 + 0.5, py / 264 + 0.5] }));

  /* stands */
  const seats = K.std("#ffffff", { map: seatPaint(T, K, K.mixHex(PAL.seat, ctx.home[0], 0.35)), side: T.DoubleSide, roughness: 0.85 }), all = { path: front, nrm, closed: true };
  const strip = (o1, h1, o2, h2, mat, o) => { const row = (f, h) => { const r = []; for (let i = 0; i <= N; i++) { const k = i % N; r.push(K.V3(front[k].x + nrm[k].x * f(k), h(k), -(front[k].y + nrm[k].y * f(k)))); } return r; }; const m = K.strip([row(o1, h1), row(o2, h2)], mat, Object.assign({ cast: true, weld: true }, o || {})); grp.add(m); return m; };
  const conc = K.std(PAL.concrete, { side: T.DoubleSide }), dk = K.std(PAL.concreteDk, { side: T.DoubleSide });
  const pad = K.pattern(1024, 32, (x, w, h) => { x.fillStyle = K.mixHex(ctx.home[0], "#111824", 0.35); x.fillRect(0, 0, w, h); x.fillStyle = "rgba(255,255,255,.7)"; x.fillRect(0, 0, w, 3); for (let i = 0; i < 16; i++) { x.fillStyle = "rgba(0,0,0,.25)"; x.fillRect(i * 64, 0, 2, h); } });
  strip(() => 0, () => 0.4, () => 0, () => y0, K.std("#ffffff", { map: pad, side: T.DoubleSide }), { uScale: 160 });
  deck(ctx, Object.assign({ a: () => 0.4, ya: () => y0, b: () => L1, yb: () => H1, mat: seats, voms: one ? 20 : 11 }, all));
  if (one) strip(() => L1, () => H1, () => L1 + 5, () => H1 + 6, conc);
  else {
    suites(ctx, Object.assign({ off: () => L1 + 0.5, y0: () => H1 - 1, y1: () => uH + 4 }, all));
    strip(() => uA, () => uH - 1.5, () => L1 + 1, () => uH - 1.5, dk);                                      // underside of the overhang
    strip(() => uA, () => uH - 1.6, () => uA, () => uH + 3, conc);
    ribbon(ctx, Object.assign({ off: () => uA - 0.35, y0: () => uH - 0.8, y1: () => uH + 2.2 }, all));
    deck(ctx, Object.assign({ a: () => uA + 1, ya: () => uH + 3, b: i => Math.max(uA + 1.2, upB(i)), yb: i => Math.max(uH + 3.1, upY(i)), mat: seats, voms: 5, dim: 1.2, k: 0.94 }, all));
    strip(i => Math.max(uA + 1.2, upB(i)), i => Math.max(uH + 3.1, upY(i)), i => outO[i], i => outH[i], conc);
  }
  const cover = college || env.dome || one ? 0 : CANOPY[code];
  if (cover) {
    const f = i => cover === 1 ? 1 : smooth(0.3, 0.8, side[i]), cw = i => 50 * f(i), top = Math.max(...outH) + 9, cy = i => lerp(outH[i], top, f(i)), rib = K.pattern(256, 32, (x, w, h) => { x.fillStyle = "#C3CDDB"; x.fillRect(0, 0, w, h); for (let i = 0; i < 8; i++) { x.fillStyle = "rgba(20,28,42,.24)"; x.fillRect(i * 32, 0, 3, h); x.fillStyle = "rgba(255,255,255,.3)"; x.fillRect(i * 32 + 3, 0, 4, h); } }), cm = K.std("#ffffff", { map: rib, side: T.DoubleSide, roughness: 0.5, metalness: 0.1 });
    strip(i => outO[i] - cw(i), i => cy(i) + 5 * f(i), i => outO[i] + 4 * f(i), cy, cm, { uScale: 80 }); strip(i => outO[i] - cw(i), i => cy(i) + 5 * f(i), i => outO[i] - cw(i), i => cy(i) + 2.6 * f(i), K.std(PAL.white, { side: T.DoubleSide }), { cast: false });
    for (let i = 0; i < N; i += K.q.hi ? 6 : 8) if (f(i) > 0.9) { const P = (o, h) => K.V3(front[i].x + nrm[i].x * o, h, -(front[i].y + nrm[i].y * o)); parts.bar(P(outO[i] - 2, outH[i] - 4), P(outO[i] + 1, cy(i)), 0.9, PAL.steel, 6).bar(P(outO[i] - 2, outH[i] - 4), P(outO[i] - 38, cy(i) + 3.6), 0.6, PAL.steel, 5); }
    if (cover === 1) [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(c => { let k = 0, best = -1e9; front.forEach((p, i) => { const v = p.x * c[0] / 1.5 + p.y * c[1]; if (v > best) { best = v; k = i; } }); const P = (o, h) => K.V3(front[k].x + nrm[k].x * o, h, -(front[k].y + nrm[k].y * o)), m = P(outO[k] + 6, top + 74); parts.bar(P(outO[k] + 6, 0), m, 2.1, PAL.white, 8); [-26, -13, 13, 26].forEach(d => { const q = (k + d + N) % N; parts.bar(m, K.V3(front[q].x + nrm[q].x * (outO[q] - 42), cy(q) + 4.6, -(front[q].y + nrm[q].y * (outO[q] - 42))), 0.42, PAL.steel, 4); }); });
  }
  if (code === "TB" && !college) {                 // the ship behind the end zone
    const x = -270, y = 40, W = "#6B4A34", D = "#3E2C24"; parts.box(34, 5, 62, x, y - 6, 0, 0, "#59657C").box(15, 9, 46, x, y + 1, 0, 0, W).box(17, 2, 49, x, y + 6, 0, 0, "#8A6345").box(13, 9, 12, x, y + 11, 18, 0, W).box(15, 1.6, 14, x, y + 16, 18, 0, "#8A6345").bar(K.V3(x, y + 6, -22), K.V3(x, y + 17, -44), 0.9, D, 6);
    [[-12, 46], [4, 56], [18, 40]].forEach(m => { parts.cyl(0.9, 0.5, m[1], x, y + 6 + m[1] / 2, m[0], D, 7); [0.42, 0.74].forEach(f => parts.box(0.9, m[1] * 0.25, 19 - f * 8, x + 2, y + 6 + m[1] * f, m[0], 0, "#E9E2D2").box(1.2, 0.8, 21 - f * 8, x + 1.4, y + 6 + m[1] * (f + 0.14), m[0], 0, D)); parts.box(0.5, 3.4, 6, x, y + 8 + m[1], m[0] + 3, 0, "#B8202E"); });
  }
  /* the back: arcades and concourses between real columns */
  const fp = facadePaint(T, K, env.lit), fmat = K.std("#ffffff", { map: fp.map, side: T.DoubleSide, roughness: 0.75 }); if (env.lit) { fmat.emissive = K.lin("#ffffff"); fmat.emissiveMap = fp.emissiveMap; fmat.emissiveIntensity = 0.75; }
  strip(i => outO[i], i => outH[i], i => outO[i], () => 0, fmat, { uv: (r, i, p, run) => [run / 64, p.y / 96] });
  strip(i => outO[i] - 1.4, i => outH[i] + 0.2, i => outO[i] + 1.6, i => outH[i] + 0.2, K.std(PAL.steel, { roughness: 0.5, side: T.DoubleSide }));
  const back = resample(shell(i => outO[i] + 1.4), 400, true), nc = K.q.hi ? 72 : 48;
  for (let c = 0; c < nc; c++) { const i = Math.round(c * 400 / nc), p = back[i], s = c / nc * N, k = Math.floor(s) % N, h = lerp(outH[k], outH[(k + 1) % N], s - Math.floor(s)), q = nrm[k]; parts.box(2.4, h - 1, 5, p.x, (h - 1) / 2, -p.y, Math.atan2(q.x, -q.y), "#7A869D"); }
  /* gates */
  [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => { let k = 0, best = -1e9; front.forEach((p, i) => { const v = p.x * dx + p.y * dy - Math.abs(p.x * dy - p.y * dx) * 2; if (v > best) { best = v; k = i; } }); const p = front[k], q = nrm[k], X = p.x + q.x * (outO[k] + 3), Y = p.y + q.y * (outO[k] + 3), ry = Math.atan2(q.x, -q.y); parts.box(46, 26, 8, X, 13, -Y, ry, "#6B778E").box(50, 2.4, 13, X + q.x * 2, 27, -(Y + q.y * 2), ry, PAL.white).box(36, 16, 1, X + q.x * 4.2, 8.6, -(Y + q.y * 4.2), ry, env.lit ? "#F1C987" : "#1A2434"); });

  /* sidelines: benches, players, coaches; two teams lined up; officials */
  [1, -1].forEach(s => { parts.box(70, 1.6, 2.2, -40, 2.2, s * 106, 0, PAL.steel).box(70, 1.6, 2.2, 40, 2.2, s * 106, 0, PAL.steel); });
  const H0 = ctx.home[0], A0 = "#EEF2F8", ref = "#B9C2D2", P = [], ball = -24, add = (x, z, ry, c) => P.push({ x, z, ry, c, y: 0.6 });
  [-6.4, -3.2, 0, 3.2, 6.4, 10].forEach(z => add(ball - 2.4, z, Math.PI / 2, H0)); add(ball - 15, 0, Math.PI / 2, H0); add(ball - 18, 6, Math.PI / 2, H0); add(ball - 2, -62, Math.PI / 2, H0); add(ball - 3, 58, Math.PI / 2, H0); add(ball - 3, -28, Math.PI / 2, H0);
  [-7, -2.3, 2.6, 8].forEach(z => add(ball + 2.6, z, -Math.PI / 2, A0)); [-12, 1, 13].forEach(z => add(ball + 14, z, -Math.PI / 2, A0)); add(ball + 17, -60, -Math.PI / 2, A0); add(ball + 20, 57, -Math.PI / 2, A0); add(ball + 42, -20, -Math.PI / 2, A0); add(ball + 39, 24, -Math.PI / 2, A0);
  people(T, K, grp, P, { helmet: true });
  const B2 = [], C2 = []; [1, -1].forEach(s => { for (let i = 0; i < 38; i++) { const x = -74 + R() * 148, z = s * (93 + R() * 10); (R() < 0.76 ? B2 : C2).push({ x, z, y: 0.6, ry: (s > 0 ? Math.PI : 0) + (R() - 0.5) * 1.2, c: R() < 0.76 ? (s > 0 ? H0 : A0) : "#252D3D", h: 8.6 }); } });
  people(T, K, grp, B2, { helmet: true }); [[ball + 24, 3], [ball - 26, -9], [ball + 1, 78], [ball + 1, -78], [ball + 48, 0]].forEach(q => C2.push({ x: q[0], z: q[1], y: 0.6, c: ref, ry: R() * 6, h: 8.4 })); people(T, K, grp, C2, { pants: "#1C2433" });
  /* goalposts, flagged at the top like the real ones; pylons */
  const post = K.bag(), flags = [];
  [1, -1].forEach(e => {
    const xb = e * 189, xe = e * 180; post.cyl(1.5, 1.5, 7, xb, 4.1, 0, ctx.home[0], 12).cyl(0.85, 0.85, 12, xb, 6.6, 0, PAL.post, 10);
    let a = K.V3(xb, 12, 0); for (let i = 1; i <= 8; i++) { const t = i / 8, bb = K.V3(lerp(xb, lerp(xb, xe, t), t), lerp(lerp(12, 14, t), 14, t), 0); post.bar(a, bb, 0.75, PAL.post, 8); a = bb; }
    post.bar(K.V3(xe, 14, -9.6), K.V3(xe, 14, 9.6), 0.72, PAL.post, 8); [9.4, -9.4].forEach(z => { post.bar(K.V3(xe, 13.6, z), K.V3(xe, 50, z), 0.6, PAL.post, 8); flags.push(K.V3(xe, 50, z)); });
    [80, -80].forEach(z => [150, 180].forEach(x => post.box(1.2, 3, 1.2, e * x, 2.1, z, 0, "#F0803C")));
  });
  const pm = post.mesh({ mat: { roughness: 0.45, emissive: K.lin("#5A4A14"), emissiveIntensity: 0.5 } }); grp.add(pm);

  /* videoboards behind each end zone, lights around the rim */
  let e1 = 0, e2 = 0; front.forEach((p, i) => { if (p.x - Math.abs(p.y) * 2 > front[e1].x - Math.abs(front[e1].y) * 2) e1 = i; if (-p.x - Math.abs(p.y) * 2 > -front[e2].x - Math.abs(front[e2].y) * 2) e2 = i; });
  const lines = boardLines(spec), title = { title: name ? String(name).toUpperCase() : "", sub: college ? "COLLEGE FOOTBALL" : "" };
  if (!env.dome) [[e1, -1], [e2, 1]].forEach(([k, s]) => { const X = front[k].x + nrm[k].x * (outO[k] - 7), top = outH[k] + (cover === 1 ? 14 : 0); board(ctx, Object.assign({ w: 128, h: 46, x: X, y: top + 33, z: 0, ry: s * Math.PI / 2, base: top - 24, legs: [-0.62, 0.62], lines, vs: g.neutral ? "VS" : "@", tilt: 0.06 }, title)); });
  const lamps = env.dome || cover === 1 ? [] : [0.09, 0.19, 0.31, 0.41, 0.59, 0.69, 0.81, 0.91]; lamps.forEach(f => { const a = f * Math.PI * 2, X = Math.cos(a), Y = Math.sin(a); let k = 0, best = -1; front.forEach((p, i) => { const v = (p.x / 222 * X + p.y / 126 * Y) / Math.hypot(p.x / 222, p.y / 126); if (v > best) { best = v; k = i; } }); const q = nrm[k]; lightBank(ctx, K.V3(front[k].x + q.x * (outO[k] - 1), outH[k] - 2, -(front[k].y + q.y * (outO[k] - 1))), 26, K.V3(0, 0, 0), { w: 30, hh: 13, glow: 130 }); });
  if (env.dome) {
    roofFrame(ctx, resample(shell(i => outO[i] - 2), 80, true).map(p => K.V3(p.x, 104, -p.y)), 46, { ribs: 20 }); strip(i => outO[i] - 1, i => outH[i], i => outO[i] - 1, () => 104, K.std("#9FB4CC", { transparent: true, opacity: 0.32, roughness: 0.2, metalness: 0.3, envMapIntensity: 1.2, side: T.DoubleSide }), { cast: false, receive: false });
    [[1, -1], [-1, 1]].forEach(([e, s]) => board(ctx, Object.assign({ w: 118, h: 40, x: e * (222 + uA + 4), y: 78, z: 0, ry: s * Math.PI / 2, lines, vs: g.neutral ? "VS" : "@" }, title)));
  }

  /* compass: the far-left end of the drawing is the end the field points to
     (its bearing); without one on file the field is drawn north-south */
  const compass = deg => { const a = (deg - b) * Math.PI / 180; return { x: -Math.cos(a), z: -Math.sin(a) }; };
  if (!env.dome && (known || (college && g.windDir != null))) { const n = K.tag("N", 27, { px: 80, color: PAL.cyan2 }), p = compass(0); let far = 0; base.forEach(q => { far = Math.max(far, (q.x * p.x - q.y * p.z) - Math.abs(q.x * p.z + q.y * p.x) * 0.6); }); grp.add(n);
    /* north sits on the table just off the base, further out when the stands would hide it */
    ctx.views.push(cam => { const l = Math.hypot(cam.position.x, cam.position.z) || 1, k = -(cam.position.x * p.x + cam.position.z * p.z) / l, r = far + lerp(28, 150, smooth(-0.1, 0.8, k)); n.position.set(p.x * r, 0, p.z * r); }); }
  let dir = null;
  if (!env.dome && g.wind > 1) {
    if (g.windDir != null && (known || college)) dir = compass(g.windDir + 180);
    else if (g.ax != null) { const a = g.ax * Math.PI / 180; dir = { x: Math.cos(a), z: -Math.sin(a) }; }
  }
  if (dir) flags.forEach(p => { const f = makeFlag(T, K, { w: 9, h: 3.2, color: PAL.cyan2, mph: g.wind }); f.group.position.copy(p); f.group.rotation.y = Math.atan2(-dir.z, dir.x); grp.add(f.group); anims.push((dt, t) => f.update(t)); });
  const fit = []; base.forEach((p, i) => { if (i % 6 === 0) fit.push(K.V3(p.x * 0.985, -8, -p.y * 0.985)); }); front.forEach((p, i) => { if (i % 6 === 0) fit.push(K.V3(p.x + nrm[i].x * outO[i], outH[i] + (env.dome ? 40 : cover === 1 ? 34 : 14), -(p.y + nrm[i].y * outO[i]))); });
  return { fit, cam: { target: K.V3(0, 14, 0), el: cover ? 0.74 : 0.6, theta: 0.18, aim: [-0.8, 0.9] }, box: { x0: -430, x1: 430, y0: 10, y1: 190, z0: -350, z1: 350 }, flow: { center: K.V3(0, 0, 0), R: 400, y0: 62, y1: 128 }, dir };
}

/* ================================================================ MLB ballpark */
/* What we know is really there; everything else about the stands is generic.
   bd: where the main board stands, in degrees from center (+ is right field).
   Things beyond the wall are a nod to the real ones, not to scale. */
const LANDMARK = {
  ARI: { bd: 0, pool: 1 }, ATH: { one: 1, lawn: 1, bd: -22 }, BAL: { warehouse: 1, bd: -10 }, BOS: { monster: 1, bd: 13 }, CHC: { ivy: 1, bd: 0 }, CIN: { stacks: 1, bd: -26 },
  CLE: { bd: -28 }, COL: { pines: 1, bd: -28 }, CWS: { pinwheels: 1, bd: 0 }, DET: { keyhole: 1, bd: -27 }, KC: { crown: 1, fountains: 1, bd: 0 }, LAA: { rocks: 1, palms: 1, bd: 29 },
  LAD: { pavilions: 1, palms: 1, bd: -27, bd2: 27 }, MIL: { bd: 0 }, MIN: { bd: -27 }, NYM: { bd: 0 }, NYY: { frieze: 1, bd: 0 }, PHI: { bd: -27 }, PIT: { river: 1, bd: -28 },
  SD: { metal: 1, palms: 1, bd: -20 }, SF: { cove: 1, palms: 1, bd: -4 }, STL: { arch: 1, bd: 22 }, TOR: { hotel: 1, bd: 0 }, WSH: { bd: 21 }
};
/* the playing field, painted: paint(x) works in feet, home plate at 0,0, center field up */
function diamond(ctx, o) {
  const { K } = ctx, { X, Y0, Y1, whole, grass, fair, foulL, foulR, LM } = o, W = K.q.hi ? 4096 : 2048, H = Math.round(W * (Y1 - Y0) / (2 * X) / 4) * 4, [c, x] = K.cv(W, H), kx = W / (2 * X), ky = H / (Y1 - Y0);
  const S = () => x.setTransform(kx, 0, 0, -ky, X * kx, Y1 * ky), P = a => { x.beginPath(); a.forEach((p, i) => i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y)); x.closePath(); }, circ = (a, b, r, f) => { x.beginPath(); x.arc(a, b, r, 0, 7); x.fillStyle = f; x.fill(); };
  const grit = (a, s) => K.grain(x, W, H, a, s), SQ = Math.SQRT1_2; S();
  x.fillStyle = PAL.track; x.fillRect(-X, Y0, 2 * X, Y1 - Y0);
  x.save(); P(whole); x.clip(); x.lineWidth = 9; x.strokeStyle = "rgba(30,18,12,.32)"; P(whole); x.stroke(); x.restore();
  /* foul ground */
  P(grass); x.fillStyle = PAL.cut; x.fill(); x.save(); P(grass); x.clip(); x.fillStyle = "rgba(255,255,255,.028)"; for (let i = -30; i < 30; i++) if (i % 2) x.fillRect(i * 14, Y0, 14, Y1 - Y0);
  /* the mower's work: each park gets one of four patterns */
  P(fair); x.clip(); x.fillStyle = PAL.turf2; x.fillRect(-X, 0, 2 * X, Y1);
  const w = o.mow === 2 ? 24 : 21, stripes = (a, al) => { x.save(); x.rotate(a); x.fillStyle = al; for (let i = -40; i < 40; i++) if (i % 2) x.fillRect(i * w, -700, w, 1500); x.restore(); };
  if (o.mow === 0) { stripes(Math.PI / 4, "rgba(10,60,36,.36)"); stripes(-Math.PI / 4, "rgba(10,60,36,.36)"); }
  else if (o.mow === 1) { stripes(0, "rgba(10,60,36,.36)"); stripes(Math.PI / 2, "rgba(10,60,36,.28)"); }
  else if (o.mow === 2) stripes(-Math.PI / 4, "rgba(10,60,36,.5)");
  else for (let i = 3; i < 26; i++) if (i % 2) { x.beginPath(); x.arc(0, 60.5, i * 19 + 19, 0, 7); x.arc(0, 60.5, i * 19, 0, 7, true); x.fillStyle = "rgba(10,60,36,.46)"; x.fill(); }
  x.restore();
  /* infield: a skin of clay swung 95 feet from the rubber, the grass square with its corners cut out */
  const clay = PAL.dirt, wet = "#7B543F";
  x.save(); x.beginPath(); x.moveTo(0, -5); x.lineTo(150, 145); x.lineTo(150, 260); x.lineTo(-150, 260); x.lineTo(-150, 145); x.closePath(); x.clip(); circ(0, 60.5, 95, clay); x.restore();
  const G = 127.28 / 2, gg = [[0, 5.2], [G - 5.2, G], [0, 2 * G - 5.2], [-G + 5.2, G]].map(p => K.V2(p[0], p[1]));
  x.save(); P(gg); x.clip(); x.fillStyle = PAL.turf2; x.fillRect(-90, 0, 180, 150); x.rotate(Math.PI / 4); x.fillStyle = "rgba(10,60,36,.36)"; for (let i = -14; i < 14; i++) if (i % 2) x.fillRect(i * 11, -140, 11, 320); x.rotate(-Math.PI / 2); if (o.mow !== 2) for (let i = -14; i < 14; i++) if (i % 2) x.fillRect(i * 11, -140, 11, 320); x.restore();
  x.save(); P(gg); x.clip(); [[G, G], [0, 2 * G], [-G, G]].forEach(b => circ(b[0], b[1], 13, clay)); x.restore();
  circ(0, 0, 13, clay); circ(0, 60.5, 9, clay);
  if (LM.keyhole) { x.fillStyle = clay; x.fillRect(-2.4, 5, 4.8, 52); }
  [[0, 95, 34], [38, 76, 20], [-38, 76, 20]].forEach(q => { const g = x.createRadialGradient(q[0], q[1] + 40, 2, q[0], q[1] + 40, q[2]); g.addColorStop(0, "rgba(60,36,24,.14)"); g.addColorStop(1, "rgba(60,36,24,0)"); x.fillStyle = g; x.fillRect(-100, 60, 200, 110); });
  circ(0, 60.5, 3.2, wet); circ(-3.4, 0, 2.6, wet); circ(3.4, 0, 2.6, wet); circ(0, -5, 3, wet);
  [[-1, 1], [1, 1]].forEach(s => circ(s[0] * 39, -15, 3.6, clay));
  x.setTransform(1, 0, 0, 1, 0, 0); grit(0.36, K.q.hi ? 2 : 1); grit(0.22, 13); S();
  /* chalk */
  const ch = "rgba(246,248,252,.95)"; x.strokeStyle = ch; x.lineCap = "butt"; const L = (a, b, wd) => { x.lineWidth = wd; x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke(); };
  L([-4.4, 4.4], [foulL.x, foulL.y], 1.15); L([4.4, 4.4], [foulR.x, foulR.y], 1.15);
  x.lineWidth = 0.5; [-1, 1].forEach(s => { x.strokeRect(s > 0 ? 1.4 : -5.4, -3, 4, 6); }); x.strokeRect(-1.8, -8, 3.6, 5);
  const n = [SQ, -SQ]; L([45 * SQ + 3 * n[0], 45 * SQ + 3 * n[1]], [90 * SQ + 3 * n[0], 90 * SQ + 3 * n[1]], 0.5);
  [-1, 1].forEach(s => { const a = [s * SQ, SQ], q = [s * SQ, -SQ], p = (d, off) => [a[0] * d + q[0] * off, a[1] * d + q[1] * off]; x.lineWidth = 0.45; x.beginPath(); [p(74, 21), p(74, 13), p(94, 13), p(94, 21)].forEach((v, i) => i ? x.lineTo(v[0], v[1]) : x.moveTo(v[0], v[1])); x.stroke(); });
  x.fillStyle = "#fff"; x.beginPath(); [[-1, 0.9], [1, 0.9], [1, -0.2], [0, -1.2], [-1, -0.2]].forEach((v, i) => i ? x.lineTo(v[0], v[1]) : x.moveTo(v[0], v[1])); x.fill();
  x.setTransform(1, 0, 0, 1, 0, 0);
  return K.std("#ffffff", { map: K.tex(c), roughness: 0.96, envMapIntensity: 0.22 });
}
function brick(K, a, o) { return K.pattern(256, 256, (x, w, h) => { const R = rng(12); x.fillStyle = a; x.fillRect(0, 0, w, h); for (let j = 0; j < 32; j++) for (let i = 0; i < 17; i++) { x.fillStyle = R() < 0.5 ? "rgba(0,0,0," + (R() * 0.2).toFixed(2) + ")" : "rgba(255,255,255," + (R() * 0.1).toFixed(2) + ")"; x.fillRect(i * 16 - (j % 2) * 8, j * 8, 15, 7); } }, o); }
/* a building front: rows of windows, some lit at night */
function windows(K, wall, cols, rows, lit, o) {
  const draw = gl => (x, w, h) => { const R = rng(cols * 31 + rows), cw = w / cols, rh = h / rows; x.fillStyle = gl ? "#000" : wall; x.fillRect(0, 0, w, h); for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { if (gl) { if (R() < 0.5) { x.fillStyle = "rgba(255,212,150," + (0.4 + R() * 0.6).toFixed(2) + ")"; x.fillRect((i + 0.26) * cw, (j + 0.2) * rh, cw * 0.48, rh * 0.58); } } else { x.fillStyle = "#1B2536"; x.fillRect((i + 0.24) * cw, (j + 0.18) * rh, cw * 0.52, rh * 0.62); x.fillStyle = "rgba(190,215,240,.16)"; x.fillRect((i + 0.24) * cw, (j + 0.18) * rh, cw * 0.52, rh * 0.2); x.fillStyle = "rgba(255,255,255,.16)"; x.fillRect((i + 0.2) * cw, (j + 0.82) * rh, cw * 0.6, rh * 0.06); } } };
  const m = K.std("#ffffff", Object.assign({ map: K.pattern(512, 512, draw(false), { repeat: undefined }), roughness: 0.8 }, o || {})); if (lit) { m.emissive = K.lin("#ffffff"); m.emissiveMap = K.pattern(256, 256, draw(true), { repeat: undefined }); m.emissiveIntensity = 0.8; } return m;
}
function buildMLB(ctx) {
  const { T, K, grp, env, spec, R, parts, anims } = ctx, V2 = K.V2, V3 = K.V3, g = spec.g || {}, code = String(g.home || "").toUpperCase(), hi = K.q.hi, DS = T.DoubleSide;
  const park = PARKS[code] || PARK_DEFAULT, LM = LANDMARK[code] || {}, D = park.dims, WH = park.walls, seed = seedOf(code), SQ = Math.SQRT1_2, HS = 1.5;
  ctx.home = MLB[code] || ANY; ctx.away = MLB[String(g.away || "").toUpperCase()] || ["#B9C2D2", "#6E7A92"];
  const uL = V2(-SQ, SQ), uR = V2(SQ, SQ), nL = V2(-SQ, -SQ), nR = V2(SQ, -SQ), at = (u, s, n, off) => V2(u.x * s + n.x * off, u.y * s + n.y * off), P3 = (p, h) => V3(p.x, h, -p.y);
  const poleL = at(uL, D[0], nL, 0), poleR = at(uR, D[4], nR, 0);

  /* the wall, from the real distances; heights are drawn half again as tall */
  const ang = [-45, -22.5, 0, 22.5, 45].map(a => a * Math.PI / 180), ctrl = D.map((r, i) => V2(Math.sin(ang[i]) * r, Math.cos(ang[i]) * r)), NW = 150, wall = new T.SplineCurve(ctrl).getPoints(NW);
  const hAt = i => { const f = clamp(i / NW, 0, 1) * 4, k = Math.min(3, Math.floor(f)); return lerp(WH[k], WH[k + 1], f - k) * HS; }, deg = p => Math.atan2(p.x, p.y) * 180 / Math.PI, rad = wall.map(p => p.clone().normalize());
  const inward = (p, by) => { const r = p.length(); return p.clone().multiplyScalar((r - by) / r); }, wallR = a => { let b = 0; wall.forEach((p, i) => { if (Math.abs(deg(p) - a) < Math.abs(deg(wall[b]) - a)) b = i; }); return { r: wall[b].length(), h: hAt(b), i: b }; };

  /* seats begin 57 feet behind the plate and close in on the lines toward the poles */
  const foul = (s, S) => lerp(57, 17, smooth(100, S - 6, s)), raw = [];
  for (let i = 0; i <= 34; i++) { const s = D[4] * (1 - i / 34); raw.push(at(uR, s, nR, foul(s, D[4]))); }
  for (let i = 1; i < 20; i++) { const a = -Math.PI / 4 - (Math.PI / 2) * (i / 20); raw.push(V2(Math.cos(a) * 57, Math.sin(a) * 57)); }
  for (let i = 0; i <= 34; i++) { const s = D[0] * i / 34; raw.push(at(uL, s, nL, foul(s, D[0]))); }
  const N = hi ? 150 : 104, front = resample(raw, N, false), nrm = outward(front, false, V2(0, 150));
  const one = !!LM.one, U = blurList(front.map(p => one ? 0 : 1 - smooth(215, 325, p.length())), 4, false);
  const L1 = one ? 74 : 64, H1 = one ? 34 : 28, y0 = 3.4, uA = L1 - 12, uH = H1 + 14, upB = i => uA + 6 + 56 * U[i], upY = i => uH + 3 + 34 * U[i];
  const outO = blurList(front.map((_, i) => Math.max(L1 + 5, U[i] > 0.05 ? upB(i) + 4 : 0)), 3, false), outH = blurList(front.map((_, i) => U[i] > 0.05 ? upY(i) + 4 : H1 + 5), 2, false);

  /* what stands beyond the wall, segment by segment */
  const gap = LM.pines ? 13 : 9.5, segs = [], seg = (a0, a1, o) => { const I = []; wall.forEach((p, i) => { const d = deg(p); if (d >= a0 - 0.01 && d <= a1 + 0.01) I.push(i); }); if (I.length > 3) segs.push(Object.assign({ I, a: 3, b: 60, dy: 1.5, up: 23 }, o)); };
  if (LM.monster) { seg(-45, -21, { a: 1, b: 15, dy: 0.5, up: 9, monster: 1 }); seg(-20, -gap, {}); seg(gap, 45, { b: 66, up: 25 }); }
  else if (LM.cove) { seg(-45, -gap, {}); seg(gap, 21, { b: 46, up: 17 }); seg(22, 45, { a: 1, b: 12.6, dy: 0.6, up: 6 }); }
  else if (LM.river) { seg(-45, -gap, {}); seg(gap, 21, { b: 44, up: 16 }); seg(22, 45, { a: 1, b: 28, dy: 0.6, up: 12 }); }
  else if (LM.lawn) { seg(-45, -gap, { b: 44, up: 16 }); seg(gap, 45, { b: 56, up: 13, lawn: 1 }); }
  else if (LM.fountains) { seg(-45, -13, {}); seg(38, 45, { b: 34, up: 12 }); }
  else if (LM.rocks) { seg(-45, -24, {}); seg(gap, 45, {}); }
  else { const pen = seed % 2 ? 1 : -1; seg(-45, pen < 0 ? -24 : -gap, {}); seg(pen > 0 ? 24 : gap, 45, {}); if (pen < 0) seg(-23, -gap, { pen: 1, a: 34, b: 66, dy: 3, up: 13 }); else seg(gap, 23, { pen: 1, a: 34, b: 66, dy: 3, up: 13 }); }
  const far = wall.map((p, i) => { const s = segs.find(q => q.I.indexOf(i) >= 0); return s ? s.b + 5 : LM.fountains ? 54 : 34; });

  /* the grounds */
  const outer = [...front.map((p, i) => V2(p.x + nrm[i].x * outO[i], p.y + nrm[i].y * outO[i])), ...blurList(far, 4, false).map((f, i) => V2(wall[i].x + rad[i].x * f, wall[i].y + rad[i].y * f))];
  const wet = LM.cove ? { n: V2(0.94, 0.342), d: Math.max(314, D[4] * 0.98 + 27) } : LM.river ? { n: V2(0.7, 0.714), d: 443 } : null, C0 = V2(0, 140);
  const reach = []; if (wet) for (let t = LM.river ? -60 : -150; t <= (LM.river ? 330 : 190); t += 34) reach.push(V2(wet.n.x * (wet.d + 118) - wet.n.y * t, wet.n.y * (wet.d + 118) + wet.n.x * t));
  if (LM.warehouse) reach.push(at(uR, 500, uL, -70), at(uR, 500, uL, 330)); if (LM.ivy) [-40, -24, 24, 40].forEach(a => reach.push(V2(Math.sin(a / 57.3) * 508, Math.cos(a / 57.3) * 508))); if (LM.arch) reach.push(V2(10, 520), V2(130, 510)); if (LM.hotel) reach.push(V2(-60, 500), V2(60, 500));
  let base = hull(K, outer, C0, 180, 46, 7);
  if (reach.length) { const rr = base.map(p => p.distanceTo(C0)); base.forEach((p, k) => { reach.forEach(q => { const a = Math.atan2(p.y - C0.y, p.x - C0.x), b = Math.atan2(q.y - C0.y, q.x - C0.x), d = Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))); if (d < 0.35) rr[k] = Math.max(rr[k], q.distanceTo(C0) * lerp(1, 0.86, smooth(0.06, 0.35, d)) + 14); }); }); const s = blurList(rr, 5, true); base = base.map((p, k) => p.clone().sub(C0).setLength(s[k]).add(C0)); }
  base = resample(base, 200, true); const bn = outward(base, true, C0); env.tableY = -17;
  const ring = d => hull(K, outer, C0, 180, d, 5);
  plinth(T, K, grp, base, { nrm: bn, night: env.lit, depth: 16, paint: (x, k) => groundsPaint(x, k, ring, { c: C0, paths: [-Math.PI / 2, Math.PI * 0.86, Math.PI * 0.14] }) });
  const dry = p => !wet || p.x * wet.n.x + p.y * wet.n.y < wet.d - 12, clear = p => dry(p) && !(LM.warehouse && p.x > 170 && p.y > 40) && !(LM.ivy && p.y > 250) && !(LM.arch && Math.abs(p.x - 72) < 100 && p.y > 420);
  const tr = [], pal = LM.palms, kind = pal ? "palm" : "oak"; ring(41).forEach((p, i) => { if (i % (hi ? 3 : 4) || Math.abs(p.x) < 34 && p.y < 0 || !clear(p)) return; tr.push({ x: p.x + (R() - 0.5) * 6, z: -p.y + (R() - 0.5) * 6, h: pal ? 40 + R() * 16 : 19 + R() * 9, w: pal ? 0.8 : 1, c: K.mixHex(pal ? PAL.palm : PAL.leaf, PAL.leaf2, R()) }); });
  trees(T, K, grp, kind, tr);
  const walk = ring(18); for (let i = 0; i < (hi ? 560 : 230); i++) { const p = walk[(R() * walk.length) | 0], q = V2(p.x + (R() - 0.5) * 22, p.y + (R() - 0.5) * 22); if (dry(q)) ctx.crowd.add(q.x, 2.4, -q.y, ctx.home, env.lit ? 0.32 : 0.95, 0.6); }

  /* the field */
  const X = Math.max(...wall.map(p => Math.abs(p.x)), ...front.map(p => Math.abs(p.x))) + 4, Y1 = Math.max(...wall.map(p => p.y)) + 4, whole = [...wall, ...front], grass = [...wall.map(p => inward(p, 16)), ...front.map((p, i) => V2(p.x - nrm[i].x * lerp(13, 8, smooth(150, 300, p.length())), p.y - nrm[i].y * lerp(13, 8, smooth(150, 300, p.length()))))], fair = [V2(0, 0), ...wall.map(p => inward(p, 16))];
  const fm = diamond(ctx, { X, Y0: -64, Y1, whole, grass, fair, foulL: poleL, foulR: poleR, LM, mow: seed % 4 });
  grp.add(K.flat(whole, 0.6, fm, { uv: (a, b) => [(a + X) / (2 * X), (b + 64) / (Y1 + 64)] }));
  const md = new T.Mesh(new T.SphereGeometry(1, 40, 10, 0, Math.PI * 2, 0, Math.PI / 2), K.std(PAL.dirt2, { roughness: 1 })); md.scale.set(8.6, 1.7, 8.6); md.position.set(0, 0.6, -60.5); md.receiveShadow = true; grp.add(md);
  parts.box(2.6, 0.4, 0.8, 0, 2.35, -60.5, 0, "#ffffff"); [[63.64, 63.64], [0, 127.28], [-63.64, 63.64]].forEach(b => parts.box(2.5, 0.7, 2.5, b[0], 1.0, -b[1], Math.PI / 4, "#ffffff"));

  /* the wall itself */
  const pathW = [at(uL, D[0], nL, foul(D[0], D[0])), ...wall, at(uR, D[4], nR, foul(D[4], D[4]))], hs = pathW.map((_, i) => i === 0 ? WH[0] * HS : i > wall.length ? WH[4] * HS : hAt(i - 1));
  const wallHex = LM.monster ? "#2B5A46" : LM.ivy ? "#6E4A3C" : LM.cove ? "#234A3E" : ["#1E4640", "#22385E", "#233A44", "#1F4238"][seed % 4];
  const padT = LM.ivy ? K.pattern(1024, 128, (x, w, h) => { const Q = rng(4); x.fillStyle = "#7A4E3E"; x.fillRect(0, 0, w, h); for (let j = 0; j < 16; j++) for (let i = 0; i < 65; i++) { x.fillStyle = "rgba(0,0,0," + (Q() * 0.2).toFixed(2) + ")"; x.fillRect(i * 16 - (j % 2) * 8, j * 8, 15, 7); } for (let i = 0; i < 5200; i++) { const u = Q() * w, v = Math.pow(Q(), 0.75) * h; x.fillStyle = ["#2E6B3F", "#3B7F48", "#255A37", "#4A8F50", "#1E4C30"][(Q() * 5) | 0]; x.beginPath(); x.ellipse(u, v, 3 + Q() * 4, 2 + Q() * 3, Q() * 3, 0, 7); x.fill(); } })
    : K.pattern(512, 64, (x, w, h) => { x.fillStyle = wallHex; x.fillRect(0, 0, w, h); const gr = x.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, "rgba(255,255,255,.12)"); gr.addColorStop(1, "rgba(0,0,0,.3)"); x.fillStyle = gr; x.fillRect(0, 0, w, h); for (let i = 0; i < 8; i++) { x.fillStyle = "rgba(0,0,0,.35)"; x.fillRect(i * 64, 0, 2, h); x.fillStyle = "rgba(255,255,255,.07)"; x.fillRect(i * 64 + 2, 0, 2, h); } });
  grp.add(K.strip([pathW.map((p, i) => P3(p, hs[i])), pathW.map(p => P3(p, 0))], K.std("#ffffff", { map: padT, side: DS, roughness: 0.85 }), { cast: true, uScale: LM.ivy ? 90 : 64 }));
  const lip = d => pathW.map((p, i) => { const e = i === 0 || i === pathW.length - 1; return P3(e ? p : p.clone().add(p.clone().normalize().multiplyScalar(d)), hs[i] + 0.15); });
  grp.add(K.strip([lip(-0.3), lip(2.6)], K.std(LM.ivy ? "#8A5B49" : PAL.steel, { side: DS, roughness: 0.6 }), { cast: false }));
  if (!LM.ivy) { const yl = d => wall.map((p, i) => P3(inward(p, 0.25), hAt(i) - d)); const m = K.strip([yl(0), yl(0.85)], K.bas("#F2D04A", { side: DS }), { receive: false }); m.renderOrder = 1; grp.add(m); }
  /* distances: painted on the wall, and floating over it at the lines and center */
  ctrl.forEach((p, i) => { const h = WH[i] * HS, t = K.textTex(String(D[i]), { px: 90, weight: 800, color: LM.ivy ? "#F3D94E" : "#F4F7FB", pad: 4 }), th = clamp(h * 0.62, 5, 9.5), dir = p.clone().normalize(), sh = i === 0 ? 0.045 : i === 4 ? -0.045 : 0, a = Math.atan2(dir.x, dir.y) + sh, w3 = wallR(a * 180 / Math.PI), pos = V2(Math.sin(a) * (w3.r - 0.9), Math.cos(a) * (w3.r - 0.9)), i0 = Math.max(0, w3.i - 3), i1 = Math.min(NW, w3.i + 3), tx = wall[i1].x - wall[i0].x, ty = wall[i1].y - wall[i0].y; const m = new T.Mesh(new T.PlaneGeometry(th * t.aspect, th), new T.MeshBasicMaterial({ map: t.tex, transparent: true, toneMapped: false, depthWrite: false })); m.position.set(pos.x, Math.min(h * 0.55, 7.5) + 0.4, -pos.y); m.rotation.y = Math.atan2(ty, tx); m.renderOrder = 2; grp.add(m); });
  [0, 2, 4].forEach(i => { const p = ctrl[i], h = WH[i] * HS, s = K.tag(String(D[i]) + " ft", 17, { px: 60 }); s.position.set(p.x, h + (i === 2 ? 13 : 34), -p.y); grp.add(s); });
  [[poleL, WH[0]], [poleR, WH[4]]].forEach(([p, h]) => { const ph = Math.max(h * HS + 30, 58); parts.cyl(0.95, 0.8, ph, p.x, ph / 2, -p.y, PAL.post, 10); const sc = new T.Mesh(new T.PlaneGeometry(4.6, ph * 0.62), K.std(PAL.post, { side: DS, transparent: true, opacity: 0.55 })); sc.position.set(p.x + (p.x < 0 ? 2.6 : -2.6), ph * 0.66, -p.y); sc.userData.noFit = true; grp.add(sc); });

  /* grandstand */
  const seats = K.std("#ffffff", { map: seatPaint(T, K, LM.monster ? K.mixHex(PAL.seat, "#B02A30", 0.55) : LM.ivy ? "#2C5A46" : K.mixHex(PAL.seat, ctx.home[0], 0.35)), side: DS, roughness: 0.85 }), all = { path: front, nrm, closed: false };
  const row = (f, h) => front.map((p, i) => P3(V2(p.x + nrm[i].x * f(i), p.y + nrm[i].y * f(i)), h(i))), strip = (o1, h1, o2, h2, mat, o) => { const m = K.strip([row(o1, h1), row(o2, h2)], mat, Object.assign({ cast: true }, o || {})); grp.add(m); return m; };
  const conc = K.std(PAL.concrete, { side: DS }), dk = K.std(PAL.concreteDk, { side: DS });
  strip(() => 0, () => y0, () => 0, () => 0.4, K.std(wallHex, { side: DS }));
  strip(() => 0, () => y0, () => -0.4, () => y0 + 0.6, K.std(PAL.steel, { side: DS }), { cast: false });
  deck(ctx, Object.assign({ a: () => 0.4, ya: () => y0, b: () => L1, yb: () => H1, mat: seats, voms: 10 }, all));
  if (one) { strip(() => L1, () => H1, () => L1 + 5, () => H1 + 5, conc); }
  else {
    suites(ctx, Object.assign({ off: () => L1 + 0.5, y0: () => H1 - 1, y1: i => Math.min(uH + 4, outH[i] + 0.2) }, all));
    strip(i => U[i] > 0.05 ? uA : L1, () => uH - 1.5, () => L1 + 1, () => uH - 1.5, dk); strip(i => U[i] > 0.05 ? uA : L1, () => uH - 1.6, i => U[i] > 0.05 ? uA : L1, i => U[i] > 0.05 ? uH + 3 : uH - 1.6, conc);
    ribbon(ctx, Object.assign({ off: i => (U[i] > 0.05 ? uA : L1) - 0.35, y0: () => uH - 0.8, y1: i => U[i] > 0.05 ? uH + 2.2 : uH - 0.8 }, all));
    deck(ctx, Object.assign({ a: () => uA + 1, ya: () => uH + 3, b: i => Math.max(uA + 1.2, upB(i)), yb: i => Math.max(uH + 3.1, upY(i)), mat: seats, voms: 5, dim: 1.2, k: 0.94 }, all));
    strip(i => Math.max(uA + 1.2, upB(i)), i => Math.max(uH + 3.1, upY(i)), i => outO[i], i => outH[i], conc);
    /* a canopy over the last rows, on struts */
    if (!env.dome) {
      const cw = i => 27 * smooth(0.6, 0.95, U[i]), cy = i => outH[i] + 11 * smooth(0.5, 0.95, U[i]), rib = K.pattern(256, 32, (x, w, h) => { x.fillStyle = "#A7B3C7"; x.fillRect(0, 0, w, h); for (let i = 0; i < 8; i++) { x.fillStyle = "rgba(20,28,42,.28)"; x.fillRect(i * 32, 0, 3, h); x.fillStyle = "rgba(255,255,255,.2)"; x.fillRect(i * 32 + 3, 0, 3, h); } });
      const cm = K.std("#ffffff", { map: rib, side: DS, roughness: 0.55, metalness: 0.15 }); strip(i => outO[i] - cw(i), i => cy(i) + 1.6, i => outO[i] + 1.5, i => cy(i), cm, { uScale: 64 }); strip(i => outO[i] - cw(i), i => cy(i) + 1.6, i => outO[i] - cw(i), i => cy(i) + 0.2, K.std(PAL.white, { side: DS }), { cast: false });
      for (let i = 4; i < N - 4; i += hi ? 5 : 6) if (U[i] > 0.9) { const p = front[i], q = nrm[i], a = P3(V2(p.x + q.x * (outO[i] - 1), p.y + q.y * (outO[i] - 1)), outH[i] - 2), b = P3(V2(p.x + q.x * (outO[i] - 20), p.y + q.y * (outO[i] - 20)), cy(i) + 1), c = P3(V2(p.x + q.x * outO[i], p.y + q.y * outO[i]), cy(i)); parts.bar(a, b, 0.5, PAL.steel, 5).bar(a, c, 0.6, PAL.steel, 5); }
      if (LM.frieze) { const fz = K.pattern(256, 64, (x, w, h) => { x.clearRect(0, 0, w, h); x.fillStyle = "#F4F7FC"; x.fillRect(0, 0, w, 14); for (let i = 0; i < 4; i++) { x.beginPath(); x.moveTo(i * 64, 0); x.lineTo(i * 64, h); x.lineTo(i * 64 + 7, h); x.quadraticCurveTo(i * 64 + 32, -6, i * 64 + 57, h); x.lineTo(i * 64 + 64, h); x.lineTo(i * 64 + 64, 0); x.fill(); } }); strip(i => outO[i] - cw(i) - 0.6, i => cy(i) + 3.5, i => outO[i] - cw(i) - 0.6, i => cy(i) + 3.5 - 11 * smooth(0.6, 0.95, U[i]), K.std("#ffffff", { map: fz, side: DS, alphaTest: 0.5, emissive: K.lin("#8A93A3"), emissiveIntensity: 0.35 }), { uScale: 70, uv: (r, i, p, run) => [run / 70, 1 - r] }); }
    }
  }
  const fp = facadePaint(T, K, env.lit), fmat = K.std("#ffffff", { map: fp.map, side: DS, roughness: 0.75 }); if (env.lit) { fmat.emissive = K.lin("#ffffff"); fmat.emissiveMap = fp.emissiveMap; fmat.emissiveIntensity = 0.75; }
  const fuv = (r, i, p, run) => [run / 64, p.y / 96]; strip(i => outO[i], i => outH[i], i => outO[i], () => 0, fmat, { uv: fuv });
  [0, N - 1].forEach(i => endcap(ctx, front[i], nrm[i], [[0, 0], [0, y0], [L1, H1], [L1 + 0.5, outH[i]], [outO[i], outH[i]], [outO[i], 0]], K.std(PAL.facade, { side: DS })));
  const nc = hi ? 46 : 32; for (let c = 0; c < nc; c++) { const s = (c + 0.5) / nc * (N - 1), k = Math.floor(s), f = s - k, p = front[k].clone().lerp(front[k + 1], f), q = nrm[k], o1 = lerp(outO[k], outO[k + 1], f) + 1.4, h = lerp(outH[k], outH[k + 1], f); parts.box(2.4, h - 1, 5, p.x + q.x * o1, (h - 1) / 2, -(p.y + q.y * o1), Math.atan2(q.x, -q.y), "#7A869D"); }
  /* home plate gate, and one down each line */
  [0.5, 0.17, 0.83].forEach((f, n) => { const k = Math.round(f * (N - 1)), p = front[k], q = nrm[k], a = Math.atan2(q.x, -q.y), x = p.x + q.x * (outO[k] + 3), y = p.y + q.y * (outO[k] + 3), w = n ? 40 : 58; parts.box(w, 26, 8, x, 13, -y, a, "#6B778E").box(w + 4, 2.4, 13, x + q.x * 2, 27, -(y + q.y * 2), a, PAL.white).box(w - 10, 16, 1, x + q.x * 4.2, 8.6, -(y + q.y * 4.2), a, env.lit ? "#F1C987" : "#1A2434"); });

  /* dugouts, on-deck hitters, players, coaches, umpires */
  const men = [], away = [], blue = [], face = (x, y, tx, ty) => Math.atan2(tx - x, -(ty - y)), man = (l, x, y, tx, ty, c, h) => l.push({ x, z: -y, y: 0.6, ry: face(x, y, tx, ty), c, h: (h || 8.6) * 1.18 });
  [[uL, nL], [uR, nR]].forEach(([u, n], s) => {
    const off = foul(86, D[0]) - 5.2, m = at(u, 88, n, off), a = Math.atan2(u.y, u.x), top = K.mixHex(ctx.home[0], "#3A465C", 0.4); parts.box(66, 0.9, 11, m.x, 5.2, -m.y, a, top).box(66, 4.4, 1, m.x + n.x * 4.6, 2.4, -(m.y + n.y * 4.6), a, "#0E141F").box(66, 0.5, 9, m.x, 0.7, -m.y, a, "#1A2230").box(66, 0.45, 0.45, m.x - n.x * 5.4, 3.6, -(m.y - n.y * 5.4), a, PAL.steel); [-33, 33].forEach(d => { const e = at(u, 88 + d, n, off); parts.box(0.9, 5, 11, e.x, 2.6, -e.y, a, "#59657C"); });
    for (let i = 0; i < 9; i++) { const p = at(u, 60 + i * 7 + R() * 3, n, off - 5.9 - R()); man(s ? men : away, p.x, p.y, 0, 60, s ? ctx.home[0] : "#AEB7C6", 8); }
  });
  [[0, 59, 0, 0], [0, -5.4, 0, 60], [66, 82, 0, 40], [36, 134, 0, 0], [-37, 133, 0, 0], [-66, 84, 0, 40], [-138, 258, 0, 0], [6, 306, 0, 0], [140, 256, 0, 0]].forEach((p, i) => man(men, p[0], p[1], p[2], p[3], ctx.home[0], i === 1 ? 6.4 : 9)); men[men.length - 9].y = 2.2;
  man(away, -3.6, 0.6, 0, 60, "#AEB7C6", 9); man(away, 39, -15, 0, 60, "#AEB7C6"); [[-73, 52], [73, 52]].forEach(p => man(away, p[0], p[1], 0, 0, "#AEB7C6")); [[0, -10, 0, 60], [82, 92, 0, 60], [-84, 96, 0, 60], [22, 150, 0, 60]].forEach(p => man(blue, p[0], p[1], p[2], p[3], "#1B2434", 8.8));
  people(T, K, grp, men, { cap: true, pants: "#EEF2F8" }); people(T, K, grp, away, { cap: true, pants: "#B4BDCB" }); people(T, K, grp, blue, { cap: true, pants: "#59647A" });

  /* outfield: bleachers, pens, the batter's eye */
  const segWall = K.std(PAL.facade, { side: DS }), lawnM = K.std(PAL.turf2, { side: DS, roughness: 1 });
  segs.forEach(s => {
    const pts = s.I.map(i => wall[i]), nn = s.I.map(i => rad[i]), h0 = s.I.map(i => hAt(i)), top = s.I.map((i, k) => h0[k] + s.dy + s.up), all2 = { path: pts, nrm: nn, closed: false }, rows = (f, h) => pts.map((p, k) => P3(V2(p.x + nn[k].x * f, p.y + nn[k].y * f), h(k)));
    if (s.lawn) { grp.add(K.strip([rows(3, k => h0[k]), rows(s.b, k => h0[k] + s.up)], lawnM, { cast: true })); for (let i = 0; i < 420; i++) { const k = (R() * pts.length) | 0, u = R(), f = 4 + u * (s.b - 8); ctx.crowd.add(pts[k].x + nn[k].x * f + R() * 4, h0[k] + u * s.up + 2, -(pts[k].y + nn[k].y * f), ctx.home, env.lit ? 0.7 : 0.95, 0.5); } }
    else deck(ctx, Object.assign({ a: () => s.a, ya: k => h0[k] + s.dy, b: () => s.b, yb: k => top[k], mat: seats, sect: 40, voms: s.b > 40 ? 9 : 0 }, all2));
    if (s.a > 5) { grp.add(K.strip([rows(1, () => 0.8), rows(s.a, () => 0.8)], K.std(PAL.cut, { side: DS }), {})); grp.add(K.strip([rows(s.a, k => h0[k] + s.dy), rows(s.a, () => 0)], K.std(wallHex, { side: DS }), { cast: true })); const m = pts.length >> 1; [-1, 1].forEach(d => { const k = clamp(m + d * Math.round(pts.length * 0.22), 0, pts.length - 1), p = V2(pts[k].x + nn[k].x * 17, pts[k].y + nn[k].y * 17); parts.cyl(4.6, 1.6, 1.2, p.x, 1.4, -p.y, PAL.dirt2, 14); man(blue, p.x, p.y, 0, 0, ctx.home[0]); }); }
    grp.add(K.strip([rows(s.b, k => s.lawn ? h0[k] + s.up : top[k]), rows(s.b + 4, k => (s.lawn ? h0[k] + s.up : top[k]) + 3)], conc, { cast: true })); grp.add(K.strip([rows(s.b + 4, k => (s.lawn ? h0[k] + s.up : top[k]) + 3), rows(s.b + 4, () => 0)], fmat, { cast: true, uv: fuv }));
    [0, pts.length - 1].forEach(k => endcap(ctx, pts[k], nn[k], [[s.a > 5 ? s.a : 1, 0], [s.a > 5 ? s.a : 1, h0[k] + s.dy], [s.b, top[k]], [s.b + 4, top[k] + 3], [s.b + 4, 0]], segWall));
    s.top = top; s.rim = Math.max(...top) + 3;
  });
  const eye = wall.map((p, i) => i).filter(i => Math.abs(deg(wall[i])) <= gap + 0.01), eh = i => hAt(i) + (LM.pines ? 3 : 24), er = (f, h) => eye.map(i => P3(V2(wall[i].x + rad[i].x * f, wall[i].y + rad[i].y * f), h(i)));
  if (!LM.fountains) {
    grp.add(K.strip([er(2.8, i => hAt(i) + 0.2), er(16, i => hAt(i) + 1)], K.std("#1F4A35", { side: DS, roughness: 1 }), {})); grp.add(K.strip([er(16, eh), er(16, i => hAt(i) + 1)], K.std("#15302A", { side: DS, roughness: 1 }), { cast: true })); grp.add(K.strip([er(16, eh), er(30, i => eh(i))], K.std("#223A38", { side: DS }), { cast: true })); grp.add(K.strip([er(30, eh), er(30, () => 0)], fmat, { cast: true, uv: fuv }));
    [eye[0], eye[eye.length - 1]].forEach(i => endcap(ctx, wall[i], rad[i], [[2.8, 0], [2.8, hAt(i)], [16, hAt(i) + 1], [16, eh(i)], [30, eh(i)], [30, 0]], segWall));
    if (!LM.pines) trees(T, K, grp, "bush", eye.filter((_, k) => k % 3 === 1).map(i => ({ x: wall[i].x + rad[i].x * 9, z: -(wall[i].y + rad[i].y * 9), y: hAt(i) + 0.2, h: 7 + R() * 3, w: 1.2, c: PAL.pine })));
  }

  /* the board: this game's teams and forecast, or the park's name */
  const lines = boardLines(spec), title = { title: park.name ? park.name.toUpperCase() : "", sub: "" }, facing = a => { const w = wallR(a), s = segs.find(q => q.I.indexOf(w.i) >= 0), off = s ? s.b + 3 : LM.fountains ? 34 : 26, r = w.r + off, X2 = Math.sin(a / 57.2958) * r, Y2 = Math.cos(a / 57.2958) * r; return { x: X2, z: -Y2, ry: Math.atan2(-X2, Y2), rim: s ? s.top[Math.max(0, s.I.indexOf(w.i))] + 3 : LM.fountains ? 6 : eh(w.i) }; };
  const bd = LM.bd == null ? (seed % 2 ? -17 : 17) : LM.bd, brd = [bd].concat(LM.bd2 == null ? [] : [LM.bd2]), sk = LM.ivy ? { a: "#16382B", b: "#123026", frame: "#1F4B39" } : null, bw = LM.ivy ? 84 : LM.bd2 ? 86 : 112, bh = LM.ivy ? 31 : LM.bd2 ? 36 : 42, high = []; let top = null;
  if (!env.dome) brd.forEach(a => { const f = facing(a); board(ctx, Object.assign({ w: bw, h: bh, x: f.x, y: f.rim + bh / 2 + 9, z: f.z, ry: f.ry, base: f.rim - 4, legs: [-0.7, 0, 0.7], lines, skin: sk }, title)); top = Object.assign({ y: f.rim + bh + 13 }, f); high.push(V3(f.x - bw / 2, f.rim + bh + 10, f.z), V3(f.x + bw / 2, f.rim + bh + 10, f.z)); });
  else { const f = facing(0); board(ctx, Object.assign({ w: 104, h: 36, x: f.x, y: f.rim + 34, z: f.z, ry: f.ry, base: f.rim - 4, legs: [-0.7, 0.7], lines }, title)); }

  if (!env.dome) {
    [0.1, 0.29, 0.71, 0.9].forEach(f => { const i = Math.round(f * (N - 1)), p = front[i], q = nrm[i]; lightBank(ctx, P3(V2(p.x + q.x * (outO[i] - 1), p.y + q.y * (outO[i] - 1)), outH[i] - 2), 38, V3(0, 0, -170), { w: 30, hh: 14, glow: 130 }); });
    [-33, 33].forEach(a => { if (LM.bd2) a *= 1.25; if (Math.abs(a - bd) < 13) a += a > 0 ? -16 : 16; const f = facing(a); lightBank(ctx, V3(f.x, f.rim - 2, f.z), 40, V3(0, 0, -150), { w: 30, hh: 14, glow: 130 }); });
  }
  landmarks(ctx, { LM, wall, rad, deg, wallR, wet, base, at, P3, uL, uR, nL, poleL, top, segs, high });

  if (env.dome) {
    const edge = resample(hull(K, outer, C0, 160, -2, 5), 84, true); roofFrame(ctx, edge.map(p => V3(p.x, 106, -p.y)), 62, { ribs: 22 });
    const w0 = edge.concat([edge[0]]); grp.add(K.strip([w0.map(p => V3(p.x, 106, -p.y)), w0.map(p => V3(p.x, 30, -p.y))], K.std("#9FB4CC", { transparent: true, opacity: 0.2, roughness: 0.2, metalness: 0.3, envMapIntensity: 1.2, side: DS, depthWrite: false }), { receive: false, weld: true }));
  }
  const dir = env.dome || !(g.wind > 1) || g.windAngle == null ? null : { x: Math.sin(g.windAngle * Math.PI / 180), z: -Math.cos(g.windAngle * Math.PI / 180) };
  /* a flag over center field, flying with the wind we have */
  if (!env.dome) { const a = Math.abs(bd) < 8 ? 9 : 0, f = facing(a), y = f.rim + 44; parts.cyl(0.6, 0.35, y, f.x, y / 2, f.z, PAL.steel, 8); if (dir) { const fl = makeFlag(T, K, { w: 15, h: 9, color: PAL.cyan2, mph: g.wind }); fl.group.position.set(f.x, y, f.z); fl.group.rotation.y = Math.atan2(-dir.z, dir.x); grp.add(fl.group); anims.push((dt, t) => fl.update(t)); } }
  const fit = []; base.forEach((p, i) => { if (i % 6 === 0) fit.push(V3(p.x * 0.985, -8, -p.y)); }); front.forEach((p, i) => { if (i % 8 === 0) fit.push(P3(V2(p.x + nrm[i].x * outO[i], p.y + nrm[i].y * outO[i]), outH[i] + (env.dome ? 44 : 20))); }); wall.forEach((p, i) => { if (i % 15 === 0) fit.push(P3(V2(p.x + rad[i].x * 60, p.y + rad[i].y * 60), env.dome ? 120 : 64)); });
  high.forEach(p => fit.push(p));
  return { fit, cam: { target: V3(0, 10, -165), el: 0.69, theta: 0, aim: [-0.9, 0.9] }, center: V3(0, 0, -150), box: { x0: -470, x1: 470, y0: 10, y1: 190, z0: -620, z1: 240 }, flow: { center: V3(0, 0, -170), R: 430, y0: 66, y1: 138 }, dir };
}
/* the parts of a park everyone would know it by */
function landmarks(ctx, o) {
  const { T, K, grp, env, R, parts, anims } = ctx, { LM, wall, rad, deg, wallR, wet, base, at, P3, uL, uR, nL, poleL, top, high } = o, V2 = K.V2, V3 = K.V3, DS = T.DoubleSide, polar = (a, r) => V2(Math.sin(a / 57.2958) * r, Math.cos(a / 57.2958) * r);
  const block = (w, h, d, x, z, ry, side, roof) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), [side, side, K.std(roof || "#59657C"), K.std("#2A3242"), side, side]); m.position.set(x, h / 2, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; grp.add(m); return m; };
  if (LM.monster) {                                // the hand-kept scoreboard at the foot of the left-field wall
    const i0 = 24, i1 = 62, A = [], B = []; for (let i = i0; i <= i1; i++) { const q = wall[i].clone().multiplyScalar((wall[i].length() - 0.9) / wall[i].length()); A.push(P3(q, 17)); B.push(P3(q, 1.6)); }
    const t = K.pattern(1024, 128, (x, w, h) => { const Q = rng(8); x.fillStyle = "#21483A"; x.fillRect(0, 0, w, h); x.strokeStyle = "rgba(255,255,255,.75)"; x.lineWidth = 3; x.strokeRect(5, 5, w - 10, h - 10); x.lineWidth = 1.5; for (let j = 0; j < 3; j++) for (let i = 0; i < 24; i++) { x.fillStyle = "#12261F"; x.fillRect(150 + i * 36, 16 + j * 34, 28, 26); if (Q() < 0.55) { x.fillStyle = "#F2F5FA"; x.font = "700 21px Sora, Arial"; x.textAlign = "center"; x.fillText(String((Q() * 5) | 0), 164 + i * 36, 37 + j * 34); } } x.fillStyle = "#F2F5FA"; [0, 1, 2].forEach(j => x.fillRect(22, 24 + j * 34, 100, 9)); }, { repeat: undefined });
    const m = K.strip([A, B], K.std("#ffffff", { map: t, side: DS }), { uv: (r, i) => [i / (i1 - i0), 1 - r] }); grp.add(m);
  }
  if (LM.ivy) {                                    // the hand-turned board over the bleachers, and the rooftops across the street
    if (top) { const c = Math.cos(top.ry), s = Math.sin(top.ry); parts.cyl(6.4, 6.4, 1.6, top.x + s * 1, top.y + 6, top.z + c * 1, "#1F4B39", 24, 0, Math.PI / 2).cyl(5.2, 5.2, 1.8, top.x + s * 1.2, top.y + 6, top.z + c * 1.2, "#F4F7FB", 24, 0, Math.PI / 2).box(0.7, 4.2, 0.4, top.x + s * 2.4, top.y + 7.4, top.z + c * 2.4, top.ry, "#141923").box(3.4, 0.7, 0.4, top.x + s * 2.4 + c * 1.4, top.y + 6, top.z + c * 2.4 - s * 1.4, top.ry, "#141923"); }
    const br = ["#FFFFFF", "#D8C8C0", "#F0D8C8", "#B8A8A8"], sideM = windows(K, "#7E4D3F", 5, 4, env.lit), roofs = [];
    [-1, 1].forEach(sd => { for (let i = 0; i < 6; i++) { const a = sd * (15.5 + i * 5.9), r = wallR(a).r + 118, p = polar(a, r), h = 36 + R() * 8, ry = Math.atan2(-p.x, p.y); roofs.push({ x: p.x, y: h / 2, z: -p.y, s: [37, h, 42], ry, c: br[(R() * 4) | 0] }); const s = Math.sin(ry), c = Math.cos(ry); for (let q = 0; q < 4; q++) { parts.box(30, 1.2, 4.6, p.x + s * (12 - q * 5), h + 2.4 + q * 2.6, -p.y + c * (12 - q * 5), ry, "#7A869D"); for (let n = 0; n < 11; n++) if (R() < 0.8) { const u = -14 + n * 2.7; ctx.crowd.add(p.x + s * (12 - q * 5) + c * u, h + 5 + q * 2.6, -p.y + c * (12 - q * 5) - s * u, ctx.home, env.lit ? 0.6 : 0.95, 0.6); } } } });
    grp.add(K.many(new T.BoxGeometry(1, 1, 1), [sideM, sideM, K.std("#5A6274"), K.std("#2A3242"), sideM, sideM], roofs));
  }
  if (wet) {
    const poly = clipHalf(base, wet.n.x, wet.n.y, wet.d), wx = wet.n.x, wy = wet.n.y; if (poly.length > 3) {
      water(ctx, poly.map(p => V2(p.x * 0.999, p.y * 0.999)), 0.7, { color: "#164A66", scale: 90 });
      const A = V2(wx * wet.d + wy * 420, wy * wet.d - wx * 420), B = V2(wx * wet.d - wy * 420, wy * wet.d + wx * 420);
      for (let t = 0; t < 1; t += 0.012) { const p = A.clone().lerp(B, t); if (inside(base, p)) parts.box(10.6, 3, 3, p.x, 1.2, -p.y, Math.atan2(wx, -wy), PAL.concrete); }
      const boat = (p, l, c) => { const a = R() * 6; parts.box(l, 1.4, l * 0.26, p.x, 1.6, -p.y, a, c).box(l * 0.34, 1.2, l * 0.2, p.x, 2.7, -p.y, a, "#EEF2F8"); };
      if (LM.cove) { const got = []; for (let i = 0; i < 90 && got.length < 24; i++) { const big = got.length < 3, f = big ? 48 + R() * 46 : 14 + R() * 70, t = -60 + R() * 215, p = V2(wx * (wet.d + f) - wy * t, wy * (wet.d + f) + wx * t); if (!inside(base, V2(p.x * 1.04, p.y * 1.04)) || got.some(q => q.distanceTo(p) < (big ? 60 : 17))) continue; got.push(p); boat(p, big ? 22 : 9.5, big ? "#DDE3EC" : ["#E8663C", "#F2C94A", "#4AA3D8", "#EEF2F8"][got.length % 4]); } }
      if (LM.river) {                              // the yellow bridge into town
        const Y = "#E3B43A", s = V2(wx * (wet.d - 30) - wy * 232, wy * (wet.d - 30) + wx * 232), e = V2(s.x + wx * 150, s.y + wy * 150), ry = Math.atan2(wy, wx), L = s.distanceTo(e), pt = (f, off) => V2(lerp(s.x, e.x, f) - wy * off, lerp(s.y, e.y, f) + wx * off); parts.box(L, 1.6, 26, (s.x + e.x) / 2, 16, -(s.y + e.y) / 2, ry, "#7A869D").box(L, 1.2, 1.4, pt(0.5, 13).x, 17.4, -pt(0.5, 13).y, ry, Y).box(L, 1.2, 1.4, pt(0.5, -13).x, 17.4, -pt(0.5, -13).y, ry, Y);
        [13, -13].forEach(q => { let a = null; for (let i = 0; i <= 16; i++) { const f = i / 16, h = 18 + 27 * Math.pow(Math.abs(Math.cos(f * Math.PI)), 1.5), p = pt(f, q), v = P3(p, h); if (a) parts.bar(a, v, 0.9, Y, 5); if (i % 2 === 0) parts.bar(P3(p, 17), v, 0.32, Y, 4); a = v; } [0.02, 0.98].forEach(f => { const p = pt(f, q); parts.box(3, 47, 3, p.x, 23.5, -p.y, ry, Y); high.push(P3(p, 47)); }); });
      }
    }
  }
  if (LM.warehouse) {                              // the long brick warehouse beyond right field
    const m = at(uR, 474, uL, 132), ry = Math.atan2(uL.y, uL.x), side = windows(K, "#7A4A3B", 34, 8, env.lit), end = windows(K, "#7A4A3B", 5, 8, env.lit), b = new T.Mesh(new T.BoxGeometry(392, 78, 50), [end, end, K.std("#59657C"), K.std("#2A3242"), side, side]); b.position.set(m.x, 39, -m.y); b.rotation.y = ry; b.castShadow = b.receiveShadow = true; grp.add(b); parts.box(394, 2, 52, m.x, 79, -m.y, ry, "#A9785F"); [-190, 190].forEach(u => { const p = at(uR, 474, uL, 132 + u); high.push(V3(p.x, 80, -p.y)); });
  }
  if (LM.fountains) {                              // falls and jets from center to right
    const I = wall.map((_, i) => i).filter(i => deg(wall[i]) > -12.5 && deg(wall[i]) < 37.5), rr = (f, h) => I.map(i => P3(V2(wall[i].x + rad[i].x * f, wall[i].y + rad[i].y * f), h));
    grp.add(K.strip([rr(2.8, 9), rr(50, 9)], K.std("#33405A", { side: DS }), {})); const poly = [...I.map(i => V2(wall[i].x + rad[i].x * 8, wall[i].y + rad[i].y * 8)), ...I.slice().reverse().map(i => V2(wall[i].x + rad[i].x * 26, wall[i].y + rad[i].y * 26))]; water(ctx, poly, 10.4, { color: "#2A7898", scale: 60 }); grp.add(K.strip([rr(26, 20), rr(26, 9.6)], K.std("#BFE6F5", { side: DS, roughness: 0.2, emissive: K.lin("#4AA8CC"), emissiveIntensity: 0.35 }), {})); const p2 = [...I.map(i => V2(wall[i].x + rad[i].x * 26, wall[i].y + rad[i].y * 26)), ...I.slice().reverse().map(i => V2(wall[i].x + rad[i].x * 40, wall[i].y + rad[i].y * 40))]; water(ctx, p2, 20.2, { color: "#2A7898", scale: 60 }); grp.add(K.strip([rr(40, 21), rr(50, 21)], K.std("#4C5770", { side: DS }), {}), K.strip([rr(50, 21), rr(50, 0)], K.std(PAL.facade, { side: DS }), { cast: true }));
    const jet = new T.ConeGeometry(1, 1, 7, 1, true); jet.translate(0, 0.5, 0); const L = []; I.forEach((i, k) => { if (k % 3 === 1) [14, 33].forEach((f, q) => L.push({ x: wall[i].x + rad[i].x * f, y: q ? 20.4 : 10.4, z: -(wall[i].y + rad[i].y * f), s: [1.7, q ? 21 : 13, 1.7], ry: 0 })); }); const jm = K.many(jet, K.std("#DDF4FC", { transparent: true, opacity: 0.62, roughness: 0.3, emissive: K.lin("#8FD8F2"), emissiveIntensity: env.lit ? 0.8 : 0.3, depthWrite: false }), L, { cast: false, receive: false }); grp.add(jm);
    if (!RM.matches) anims.push((dt, t) => { L.forEach((p, i) => jm.setMatrixAt(i, K.at(p.x, p.y, p.z, 1.7, p.s[1] * (0.72 + 0.28 * Math.sin(t * 1.4 + i * 0.7)), 1.7))); jm.instanceMatrix.needsUpdate = true; });
  }
  if (LM.crown && top) { const c = Math.cos(top.ry), s = Math.sin(top.ry), G = "#E2B94C"; parts.box(76, 5, 4, top.x, top.y + 1, top.z, top.ry, G); [-34, -17, 0, 17, 34].forEach((u, i) => { const h = i === 2 ? 25 : i % 2 ? 19 : 14, x = top.x + c * u, z = top.z - s * u; high.push(V3(x, top.y + 6 + h, z)); parts.cyl(7.5, 0.7, h, x, top.y + 3 + h / 2, z, G, 4, top.ry + Math.PI / 4).add(new T.SphereGeometry(2.2, 10, 8), K.at(x, top.y + 4 + h, z, 1, 1, 1), "#F6E3A8"); }); }
  if (LM.pines) { const L = []; for (let i = 0; i < 46; i++) { const a = -13 + R() * 26, r = wallR(a).r + 5 + R() * 24, p = polar(a, r); L.push({ x: p.x, z: -p.y, y: 9, h: 28 + R() * 24, c: K.mixHex(PAL.pine, "#2F6B50", R()) }); } trees(T, K, grp, "pine", L); const rk = new T.DodecahedronGeometry(1, 0), Q = []; for (let i = 0; i < 26; i++) { const a = -11 + R() * 22, p = polar(a, wallR(a).r + 4 + R() * 10); Q.push({ x: p.x, y: 11, z: -p.y, s: [3 + R() * 4, 2 + R() * 3, 3 + R() * 4], ry: R() * 6, c: K.mixHex("#8C7F78", "#6D6A72", R()) }); } grp.add(K.many(rk, K.std("#ffffff"), Q)); }
  if (LM.rocks) { const rk = new T.DodecahedronGeometry(1, 0), Q = []; for (let i = 0; i < 70; i++) { const a = -23 + R() * 13, u = R(), p = polar(a, wallR(a).r + 5 + u * 44); Q.push({ x: p.x, y: 6 + u * 24, z: -p.y, s: [6 + R() * 8, 5 + R() * 7, 6 + R() * 8], ry: R() * 6, rx: R(), c: K.mixHex("#A58B74", "#7D6A60", R()) }); } grp.add(K.many(rk, K.std("#ffffff"), Q)); [-19.5, -15.5].forEach(a => { const p = polar(a, wallR(a).r + 8), q = polar(a, wallR(a).r + 34); parts.bar(P3(q, 34), P3(p, 12), 2.4, "#BFE6F5", 6); }); trees(T, K, grp, "palm", [-24, -21, -17, -12].map(a => { const p = polar(a, wallR(a).r + 46); return { x: p.x, z: -p.y, y: 20, h: 34, w: 0.8, c: PAL.palm }; })); }
  if (LM.metal) { const c = V2(poleL.x + uL.x * 34 + nL.x * 38, poleL.y + uL.y * 34 + nL.y * 38), side = windows(K, "#8A5440", 5, 4, env.lit); block(64, 64, 68, c.x, -c.y, Math.atan2(uL.y, uL.x), side, "#6B5A54"); parts.box(67, 2.4, 71, c.x, 65, -c.y, Math.atan2(uL.y, uL.x), "#B98A70"); }
  if (LM.arch) { const c = polar(9, 492), ry = Math.atan2(-c.x, c.y), W = 60, H = 122; let a = null; high.push(V3(c.x, H, -c.y)); for (let i = 0; i <= 36; i++) { const u = i / 18 - 1, y = H * (1 - (Math.cosh(u * 2.6) - 1) / (Math.cosh(2.6) - 1)), v = V3(c.x + Math.cos(ry) * u * W, y, -c.y - Math.sin(ry) * u * W); if (a) parts.bar(a, v, lerp(1.9, 4, Math.abs(u)), "#D3DCE8", 5); a = v; } }
  if (LM.stacks) [15, 19].forEach(a => { const p = polar(a, wallR(a).r + 50); parts.cyl(4.2, 3.6, 72, p.x, 36, -p.y, "#D9DFE9", 12).cyl(4.6, 5.8, 7, p.x, 75, -p.y, "#1B2230", 12).cyl(4.35, 4.3, 5, p.x, 58, -p.y, ctx.home[0], 12); });
  if (LM.pinwheels && top) { const c = Math.cos(top.ry), s = Math.sin(top.ry), W = []; for (let i = 0; i < 7; i++) { const u = -45 + i * 15, x = top.x + c * u, z = top.z - s * u; parts.cyl(0.7, 0.6, 15, x, top.y + 6, z, PAL.steel, 6); W.push({ x, z }); } const t = K.pattern(128, 128, (x) => { x.clearRect(0, 0, 128, 128); for (let i = 0; i < 12; i++) { x.fillStyle = ["#F2F5FA", "#D8344A", "#4AA3D8", "#F2C94A"][i % 4]; x.beginPath(); x.moveTo(64, 64); x.arc(64, 64, 60, i * Math.PI / 6, (i + 0.72) * Math.PI / 6); x.fill(); } }, { repeat: undefined }); W.forEach((w, i) => { const m = new T.Mesh(new T.CircleGeometry(6.4, 24), new T.MeshBasicMaterial({ map: t, transparent: true, side: DS, toneMapped: false, alphaTest: 0.3 })); m.position.set(w.x + s * 1.4, top.y + 15, w.z + c * 1.4); m.rotation.y = top.ry; grp.add(m); if (!RM.matches) anims.push(dt => { m.rotation.z -= dt * (0.8 + i * 0.07); }); }); }
  if (LM.pool) { const a = 27, w = wallR(a), p = polar(a, w.r + 14), ry = Math.atan2(-p.x, p.y), q = [[-15, -7], [15, -7], [15, 7], [-15, 7]].map(v => V2(p.x + Math.cos(ry) * v[0] + Math.sin(ry) * v[1], p.y + Math.sin(ry) * v[0] - Math.cos(ry) * v[1])), y = w.h + 13; parts.box(40, 2, 24, p.x, y - 1, -p.y, ry, PAL.white); water(ctx, q, y + 0.3, { color: "#2FA8C8", scale: 40 }); }
  if (LM.hotel) { const m = polar(0, wallR(0).r + 74), s = windows(K, "#8E99AF", 22, 9, true), e = windows(K, "#8E99AF", 4, 9, env.lit); const b = new T.Mesh(new T.BoxGeometry(250, 92, 36), [e, e, K.std("#59657C"), K.std("#2A3242"), s, s]); b.position.set(m.x, 46, -m.y); b.castShadow = b.receiveShadow = true; grp.add(b); high.push(V3(-125, 92, -m.y), V3(125, 92, -m.y)); }
  if (LM.pavilions) o.segs.forEach(s => {          // folded roofs over both pavilions
    const pts = s.I.map(i => wall[i]), nn = s.I.map(i => rad[i]), z = [], z2 = []; pts.forEach((p, k) => { const f = 0.5 + 0.5 * Math.cos(k / pts.length * Math.PI * 2 * 7), h = s.top[k]; z.push(P3(V2(p.x + nn[k].x * (s.b - 26), p.y + nn[k].y * (s.b - 26)), h + 9 + f * 5)); z2.push(P3(V2(p.x + nn[k].x * (s.b + 6), p.y + nn[k].y * (s.b + 6)), h + 12 + f * 5)); }); grp.add(K.strip([z, z2], K.std("#B4BFD1", { side: DS, roughness: 0.6 }), { cast: true })); pts.forEach((p, k) => { if (k % 9 === 4) parts.cyl(0.6, 0.6, 16, p.x + nn[k].x * (s.b - 2), s.top[k] + 6, -(p.y + nn[k].y * (s.b - 2)), PAL.steel, 6); });
  });
}

/* ================================================================ NASCAR track */
/* what we know of a track beyond its layout, length and banking */
const TRACKS = [
  [/daytona/i, { land: "palm", lake: 1, yellow: 1 }], [/talladega/i, { land: "pine", yellow: 1 }], [/homestead/i, { land: "palm" }], [/phoenix/i, { land: "desert" }], [/las vegas/i, { land: "desert" }],
  [/bristol/i, { land: "oak", bowl: 1, concrete: 1 }], [/dover/i, { land: "oak", concrete: 1 }], [/nashville/i, { land: "oak", concrete: 1 }], [/martinsville/i, { land: "oak", corners: 1 }],
  [/indianapolis/i, { land: "oak", bricks: 1 }], [/sonoma/i, { land: "dry" }], [/americas/i, { land: "dry2" }], [/watkins|pocono|new hampshire/i, { land: "forest" }], [/darlington|charlotte|rockingham|wilkesboro|echopark|atlanta/i, { land: "pine" }]
];
/* the racing line for each layout, as a closed loop scaled to its length */
function trackLine(T, kind, mi) {
  const P = { oval: { sr: 2.0 }, flat: { sr: 2.4 }, paperclip: { sr: 3.2 }, bullring: { sr: 1.35 },
    trioval: { sr: 2.1, tri: 0.2 }, quadoval: { sr: 2.2, quad: 0.16 }, dshape: { sr: 1.8, dee: 0.34 },
    egg: { sr: 1.9, egg: 0.78 }, dogleg: { sr: 1.9, egg: 0.86, dog: 0.15 } }[kind] || { sr: 2.0 };
  const r = 1, a = P.sr * r / 2, per = 4 * a + 2 * Math.PI * r, M = 900;
  /* the base stadium shape sampled evenly by arc length (straights + half
     circles), then bent into the layout; no spline, so no overshoot */
  const at = d => {
    d = ((d % per) + per) % per;
    if (d < a) return [d, -r];
    d -= a; if (d < Math.PI * r) { const t = -Math.PI / 2 + d / r; return [a + Math.cos(t) * r, Math.sin(t) * r]; }
    d -= Math.PI * r; if (d < 2 * a) return [a - d, r];
    d -= 2 * a; if (d < Math.PI * r) { const t = Math.PI / 2 + d / r; return [-a + Math.cos(t) * r, Math.sin(t) * r]; }
    d -= Math.PI * r; return [-a + d, -r];
  };
  const raw = [];
  for (let i = 0; i < M; i++) {
    let [x, y] = at(per * i / M);
    if (P.egg && x > 0) y *= 1 - (1 - P.egg) * smooth(0, a + r, x);
    const onFront = y < 0 && Math.abs(x) <= a, onBack = y > 0 && Math.abs(x) <= a;
    if (onFront && P.tri) y -= P.tri * r * Math.pow(Math.max(0, 1 - Math.abs(x) / a), 1.15);
    if (onFront && P.quad) y -= P.quad * r * (1 - smooth(0.32 * a, 0.92 * a, Math.abs(x)));
    if (onFront && P.dee) y -= P.dee * r * (1 - (x / a) * (x / a));
    if (onBack && P.dog) y += P.dog * r * Math.max(0, 1 - Math.abs(x + 0.2 * a) / (0.6 * a));
    raw.push(new T.Vector2(x, y));
  }
  /* drawn to a display size: a long track still reads longer than a short one */
  const line = resample(raw, 360, true); let x0 = 1e9, x1 = -1e9; line.forEach(p => { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); });
  const k = lerp(700, 1100, clamp(((mi || 1.5) - 0.5) / 2, 0, 1)) / (x1 - x0);
  return line.map(p => p.multiplyScalar(k));
}
/* a road course: its real outline (meters east and north), one lap in racing direction */
function pathLine(T, path) {
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; path.forEach(p => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); });
  const k = 1180 / Math.max(x1 - x0, (y1 - y0) * 1.12), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, to = (x, y) => new T.Vector2((x - cx) * k, (y - cy) * k);
  let line = resample(path.map(p => to(p[0], p[1])), 560, true);
  for (let q = 0; q < 2; q++) { const xs = blurList(line.map(p => p.x), 2, true), ys = blurList(line.map(p => p.y), 2, true); line = xs.map((x, i) => new T.Vector2(x, ys[i])); }
  return { line: resample(line, 560, true), to, k };
}
/* the racing surface: seams, a rubbered-in groove, tire marks, edge lines */
function surface(K, o) {
  return K.pattern(2048, 256, (x, w, h) => {
    const Q = rng(33); x.fillStyle = o.concrete ? "#8D929B" : o.hot ? "#463F41" : "#3D4452"; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) { x.fillStyle = Q() < 0.5 ? "rgba(0,0,0,.05)" : "rgba(255,255,255,.035)"; x.fillRect(Q() * w, Q() * h, 60 + Q() * 260, 20 + Q() * 70); }
    if (o.concrete) { x.fillStyle = "rgba(30,34,42,.3)"; for (let i = 0; i < 64; i++) x.fillRect(i * 32, 0, 1.6, h); }
    if (o.brick) { for (let j = 0; j < 32; j++) for (let i = 0; i < 128; i++) { x.fillStyle = ["#7A4437", "#8A5142", "#6B3B31", "#945B49"][(Q() * 4) | 0]; x.fillRect(i * 16 - (j % 2) * 8, j * 8, 15, 7); } }
    const g = x.createLinearGradient(0, 0, 0, h), dk = o.concrete ? 0.46 : 0.4; g.addColorStop(0.06, "rgba(10,12,16,0)"); g.addColorStop(0.22, "rgba(10,12,16," + dk + ")"); g.addColorStop(0.5, "rgba(10,12,16," + dk * 0.85 + ")"); g.addColorStop(0.74, "rgba(10,12,16,.05)"); g.addColorStop(1, "rgba(10,12,16,0)"); x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.fillStyle = "rgba(8,10,14,.4)"; [0.34, 0.67].forEach(v => x.fillRect(0, h * v, w, 1.6));
    for (let i = 0; i < 90; i++) { const u = Q() * w, v = h * (0.12 + Q() * 0.6), l = 80 + Q() * 420; x.strokeStyle = "rgba(6,8,12," + (0.08 + Q() * 0.2).toFixed(2) + ")"; x.lineWidth = 1 + Q() * 2.4; x.beginPath(); x.moveTo(u, v); x.quadraticCurveTo(u + l / 2, v + (Q() - 0.5) * 26, u + l, v + (Q() - 0.5) * 34); x.stroke(); }
    x.fillStyle = o.yellow ? "#E9C43C" : "#EEF2F8"; x.fillRect(0, 2, w, 5); if (o.yellow) x.fillRect(0, 11, w, 5); if (o.both) { x.fillStyle = "#EEF2F8"; x.fillRect(0, h - 8, w, 6); }
    K.grain(x, w, h, 0.4, 1);
  });
}
/* a stock car, nose along +x, 15.7 ft long: paint takes the instance color */
function stockCar(T, K) {
  const a = K.bag(), b = K.bag(), w = (B, x0, x1, y0, y1, t0, t1, z0, z1, c) => { const g = new T.BoxGeometry(1, 1, 1).toNonIndexed(), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const up = p.getY(i) > 0, r = p.getX(i) > 0; p.setXYZ(i, up ? (r ? t1 : t0) : (r ? x1 : x0), up ? y1 : y0, (p.getZ(i) > 0 ? 1 : -1) * (up ? z1 : z0)); } g.computeVertexNormals(); B.add(g, K.at(0, 0, 0, 1, 1, 1), c); };
  w(a, -7.8, 7.9, 0.75, 2.45, -7.7, 7.45, 3.25, 3.2, "#ffffff"); w(a, -7.7, 7.45, 2.45, 3.1, -7.4, 5.8, 3.2, 2.8, "#ffffff"); w(a, -5.3, 3.4, 3.05, 4.45, -2.9, 0.9, 2.75, 2.25, "#0E131C"); w(a, -2.95, 0.95, 4.45, 4.72, -2.75, 0.75, 2.27, 2.15, "#ffffff");
  a.box(0.35, 0.95, 6.1, -7.45, 3.6, 0, 0, "#161C28").box(15.4, 0.4, 6.7, 0.1, 0.6, 0, 0, "#161C28"); [[4.9, 3.0], [4.9, -3.0], [-4.9, 3.0], [-4.9, -3.0]].forEach(q => a.cyl(1.22, 1.22, 0.95, q[0], 1.22, q[1], "#0B0F16", 12, 0, Math.PI / 2));
  w(b, -7.86, 7.7, 1.25, 1.85, -7.84, 7.62, 3.29, 3.27, "#ffffff"); w(b, 3.6, 7.3, 2.98, 3.13, 3.9, 6.3, 1.25, 1.1, "#ffffff"); w(b, -2.1, 0.1, 4.7, 4.8, -2.0, 0, 1.3, 1.25, "#ffffff"); w(b, -7.3, -5.5, 3.05, 3.16, -7.2, -5.6, 1.7, 1.6, "#ffffff");
  return [a.geo(), b.geo()];
}
const LIVERY = [["#D8202E", "#F4F7FB"], ["#1E58C8", "#F2C62E"], ["#F2C62E", "#1B2230"], ["#F4F7FB", "#D8202E"], ["#2B9A52", "#F4F7FB"], ["#F0702A", "#14264B"], ["#20262F", "#F0702A"], ["#7A3FC0", "#F4F7FB"], ["#38A8DC", "#14264B"], ["#F4F7FB", "#1E58C8"], ["#B01828", "#F2C62E"], ["#14264B", "#7FD0F0"], ["#E84F8A", "#F4F7FB"], ["#8FB52E", "#1B2230"], ["#C8D0DC", "#D8202E"]];
function buildNASCAR(ctx) {
  const { T, K, grp, env, spec, R, parts, anims } = ctx, V2 = K.V2, V3 = K.V3, DS = T.DoubleSide, hi = K.q.hi, rc = spec.g || {}, sh = rc.shape || { kind: "oval", mi: 1.5, bank: 18 }, road = !!(sh.path && sh.path.length > 8);
  const info = Object.assign({ land: "oak" }, ...TRACKS.filter(t => t[0].test(rc.track || "")).map(t => t[1])), rp = road ? pathLine(T, sh.path) : null, line = road ? rp.line : trackLine(T, sh.kind, sh.mi), n = line.length, W = road ? 25 : 58, AP = road ? 0 : 22, P3 = (p, h) => V3(p.x, h, -p.y), wrap = i => ((i % n) + n) % n;
  /* which way it turns, how hard, and how steep that makes it */
  const tan = [], nrm = []; for (let i = 0; i < n; i++) { const a = line[wrap(i - 1)], b = line[wrap(i + 1)], t = V2(b.x - a.x, b.y - a.y).normalize(); tan.push(t); nrm.push(V2(-t.y, t.x)); }
  const kap = tan.map((_, i) => { const a = tan[wrap(i - 1)], b = tan[wrap(i + 1)]; return Math.atan2(a.x * b.y - a.y * b.x, a.dot(b)); }), ks = blurList(kap, road ? 5 : 14, true), km = Math.max(...kap.map(Math.abs)) || 1, bd = road ? 0 : sh.bank || 12, b0 = Math.min(bd * 0.3, 9), bank = ks.map(k => lerp(b0, bd, smooth(0.1, 0.75, Math.abs(k) / km)));
  let area = 0; line.forEach((p, i) => { const q = line[wrap(i + 1)]; area += p.x * q.y - q.x * p.y; }); const IN = area > 0 ? 1 : -1;
  const edge = (i, off) => { const k = wrap(i); return V2(line[k].x + nrm[k].x * off * IN, line[k].y + nrm[k].y * off * IN); }, out = i => V2(-nrm[wrap(i)].x * IN, -nrm[wrap(i)].y * IN), hOut = bank.map(b => W * Math.tan(b * Math.PI / 180) * 1.15);
  const lap = (f, h, a, b) => { const r = []; for (let i = a == null ? 0 : a; i <= (b == null ? n : b); i++) r.push(P3(edge(i, f(wrap(i))), h(wrap(i)))); return r; };
  let fi = 0; if (road) { const p = sh.sf ? rp.to(sh.sf[0], sh.sf[1]) : sh.pit ? rp.to(sh.pit[sh.pit.length >> 1][0], sh.pit[sh.pit.length >> 1][1]) : V2(0, -1e4); line.forEach((q, i) => { if (q.distanceTo(p) < line[fi].distanceTo(p)) fi = i; }); } else line.forEach((p, i) => { if (p.y < line[fi].y) fi = i; });
  const C = V2((Math.min(...line.map(p => p.x)) + Math.max(...line.map(p => p.x))) / 2, (Math.min(...line.map(p => p.y)) + Math.max(...line.map(p => p.y))) / 2);
  const shirts = LIVERY.slice(0, 12); ctx.home = LIVERY[0]; ctx.team = () => shirts[(R() * shirts.length) | 0]; ctx.share = 0.62;

  /* where people sit */
  const bowl = !!info.bowl, span = Math.round(n * 0.18), SB = W / 2 + 15, stands = [];
  if (!road) {
    if (bowl) stands.push({ a: 0, b: n - 1, closed: true, d1: 56, h1: 30, up: 0 });
    stands.push({ a: fi - span, b: fi + span, d1: 50, h1: 25, up: 1, main: 1 });
    if (!bowl && sh.mi < 1.12) { const m = fi + (n >> 1); stands.push({ a: m - Math.round(n * 0.1), b: m + Math.round(n * 0.1), d1: 34, h1: 14, up: 0 }); }
    else if (!bowl) [-1, 1].forEach(s => stands.push({ a: fi + s * Math.round(n * 0.27) - 13, b: fi + s * Math.round(n * 0.27) + 13, d1: 36, h1: 16, up: 0 }));
  }
  const reachOut = i => { let d = W / 2 + 12 + hOut[i] * 1.7; stands.forEach(s => { for (let k = s.a; k <= s.b; k++) if (wrap(k) === i) d = Math.max(d, SB + (s.up ? 112 : s.d1 + 8)); }); return d; };
  const ro = blurList(line.map((_, i) => reachOut(i)), 4, true), realStands = road ? (sh.stands || []).map(s => { const p = []; for (let i = 1; i < s.length; i += 2) p.push(rp.to(s[i], s[i + 1])); return { dep: Math.max(13, s[0] * rp.k * 1.35), p }; }) : [];
  const outer = line.map((_, i) => edge(i, -ro[i])); const mark = road ? realStands.reduce((a, s) => a.concat(s.p.map(q => { let b = 0; line.forEach((l, i) => { if (l.distanceTo(q) < line[b].distanceTo(q)) b = i; }); return away(q, line[b], q.distanceTo(line[b]) + s.dep + 6); })), []) : [];
  let base = hull(K, outer, C, 200, road ? 74 : 84, road ? 9 : 6); if (mark.length) { const rr = base.map(p => p.distanceTo(C)); mark.forEach(q => { base.forEach((p, k) => { const a = Math.atan2(p.y - C.y, p.x - C.x) - Math.atan2(q.y - C.y, q.x - C.x), d = Math.abs(Math.atan2(Math.sin(a), Math.cos(a))); if (d < 0.22) rr[k] = Math.max(rr[k], q.distanceTo(C) + 44); }); }); const s = blurList(rr, 6, true); base = base.map((p, k) => p.clone().sub(C).setLength(s[k]).add(C)); }
  if (!road) base = convex(base); base = resample(base, 220, true); if (!road) { const xs = blurList(base.map(p => p.x), 9, true), ys = blurList(base.map(p => p.y), 9, true); base = resample(xs.map((x, i) => V2(x, ys[i])), 220, true); } const bn = outward(base, true, C); env.tableY = -17;

  /* the ground: grass, forest floor or desert; infield roads, garage, lake, lots */
  const LAND = { palm: ["#2B5A41", "#2F6147"], pine: ["#27513B", "#2C5941"], oak: ["#28553D", "#2D5E43"], forest: ["#224735", "#27503B"], desert: ["#7E6851", "#877058"], dry: ["#7F7749", "#888050"], dry2: ["#58673F", "#606F45"] }[info.land], tarmac = "#4A5261", within = d => { const a = []; for (let i = 0; i < n; i += 2) a.push(edge(i, d)); return a; };
  const poly = (x, a, c) => { x.beginPath(); a.forEach((p, i) => i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y)); if (c !== false) x.closePath(); }, ft = tan[fi], fo = out(fi), F = edge(fi, 0), fx = (u, d) => V2(F.x + ft.x * u - fo.x * d, F.y + ft.y * u - fo.y * d);    // along the front stretch, and toward the infield
  const lake = info.lake ? (() => { const m = edge(fi + (n >> 1), W / 2 + AP + 70), a = []; for (let i = 0; i < 40; i++) { const t = i / 40 * Math.PI * 2; const sq = v => Math.sign(v) * Math.pow(Math.abs(v), 0.62); a.push(V2(m.x + sq(Math.cos(t)) * 225 * (1 + 0.03 * Math.sin(t * 3)), m.y + sq(Math.sin(t)) * 36)); } return a; })() : null;
  plinth(T, K, grp, base, { nrm: bn, night: env.lit, depth: 16, paint: x => {
    x.fillStyle = LAND[0]; x.fillRect(-2000, -2000, 4000, 4000); x.fillStyle = LAND[1]; for (let i = -80; i < 80; i++) if (i % 2) x.fillRect(i * 22, -2000, 22, 4000);
    for (let i = 0; i < 160; i++) { const a = R() * 6.28, r = Math.sqrt(R()) * 900, q = 14 + R() * 46, g = x.createRadialGradient(C.x + Math.cos(a) * r, C.y + Math.sin(a) * r, 0, C.x + Math.cos(a) * r, C.y + Math.sin(a) * r, q); g.addColorStop(0, R() < 0.5 ? "rgba(0,0,0,.09)" : "rgba(255,255,255,.05)"); g.addColorStop(1, "rgba(0,0,0,0)"); x.fillStyle = g; x.fillRect(C.x + Math.cos(a) * r - q, C.y + Math.sin(a) * r - q, q * 2, q * 2); }
    if (road) { poly(x, line); x.lineWidth = W + 26; x.strokeStyle = "rgba(196,188,160,.24)"; x.lineJoin = "round"; x.stroke(); x.lineWidth = W + 11; x.strokeStyle = "#59616F"; x.stroke(); }
    else {
      poly(x, outer); x.lineWidth = 40; x.strokeStyle = "rgba(96,106,124,.75)"; x.stroke();
      poly(x, within(W / 2 + AP - 1)); x.save(); x.clip(); x.fillStyle = info.land === "desert" ? "#76624B" : "#2B6044"; x.fill(); if (info.land !== "desert") { x.fillStyle = "rgba(255,255,255,.03)"; for (let i = -60; i < 60; i++) if (i % 2) x.fillRect(i * 26, -2000, 26, 4000); }
      poly(x, within(W / 2 + AP + 78)); x.lineWidth = 13; x.strokeStyle = tarmac; x.stroke();
      const sp = span * 2.1 * (line[1].distanceTo(line[0])); x.save(); x.translate(F.x, F.y); x.rotate(Math.atan2(ft.y, ft.x)); x.fillStyle = tarmac; const up = -(fo.x * -ft.y + fo.y * ft.x) > 0 ? 1 : -1; x.fillRect(-sp * 0.42, up > 0 ? W / 2 + AP + 42 : -(W / 2 + AP + 42 + 118), sp * 0.84, 118); x.restore(); x.restore();
    }
    poly(x, base.map((p, i) => V2(p.x - bn[i].x * 34, p.y - bn[i].y * 34))); x.lineWidth = 12; x.strokeStyle = tarmac; x.stroke(); x.lineWidth = 0.8; x.strokeStyle = "rgba(255,255,255,.35)"; x.setLineDash([9, 12]); x.stroke(); x.setLineDash([]);
  } });
  if (lake) { const m = lake.reduce((a, p) => a.add(p), V2(0, 0)).multiplyScalar(1 / lake.length), g = d => lake.map(p => V2(p.x + Math.sign(p.x - m.x) * d, p.y + Math.sign(p.y - m.y) * d)); grp.add(K.flat(g(9), 0.35, K.std("#5C6A58")), K.flat(g(4), 0.42, K.std("#B9AE8C"))); water(ctx, lake, 0.55, { color: "#123F58", scale: 80 }); }

  /* the track */
  const hot = isN(rc.temp) && rc.temp >= 88, tx = surface(K, { hot, concrete: info.concrete, yellow: info.yellow, both: road }), tm = K.std("#ffffff", { map: tx, side: DS, roughness: 0.88, envMapIntensity: 0.3 });
  const face = (o0, o1, lift, mat, u, a, b, uv) => { const h = o => i => 0.6 + hOut[i] * (W / 2 - o) / W + lift; return K.strip([lap(() => o0, h(o0), a, b), lap(() => o1, h(o1), a, b)], mat, { receive: true, weld: a == null, uv: uv || ((r, i, p, run) => [run / u, r]) }); };
  grp.add(face(W / 2, -W / 2, 0, tm, 480));
  if (info.corners) { const ct = K.std("#ffffff", { map: surface(K, { concrete: 1 }), side: DS, roughness: 0.88, envMapIntensity: 0.3 }); let a = -1; for (let i = 0; i <= n; i++) { const on = i < n && Math.abs(ks[i]) / km > 0.5; if (on && a < 0) a = i; if (!on && a >= 0) { grp.add(face(W / 2, -W / 2, 0.12, ct, 480, a, i)); a = -1; } } }
  if (road) {                                      // kerbs on the inside of the bends
    const kt = K.pattern(64, 16, (x, w, h) => { x.fillStyle = "#F1F4F9"; x.fillRect(0, 0, w, h); x.fillStyle = "#D8344A"; x.fillRect(0, 0, w / 2, h); }), km2 = K.std("#ffffff", { map: kt, side: DS }); let a = -1, sg = 0;
    for (let i = 0; i <= n; i++) { const k = i < n ? ks[i] : 0, on = Math.abs(k) > 0.035, s = Math.sign(k) * IN; if (a >= 0 && (!on || s !== sg)) { if (i - a > 4) { const o = sg > 0 ? W / 2 : -W / 2; grp.add(K.strip([lap(() => o - sg * 0.2, () => 0.95, a, i), lap(() => o + sg * 4.4, () => 0.75, a, i)], km2, { uScale: 12, receive: true })); } a = -1; } if (on && a < 0) { a = i; sg = s; } }
  } else {
    grp.add(K.strip([lap(() => W / 2 + AP, () => 0.4), lap(() => W / 2, () => 0.6)], K.std("#ffffff", { map: K.pattern(512, 64, (x, w, h) => { x.fillStyle = "#5B6475"; x.fillRect(0, 0, w, h); x.fillStyle = "rgba(255,255,255,.8)"; x.fillRect(0, 0, w, 3); x.fillStyle = "rgba(0,0,0,.2)"; for (let i = 0; i < 8; i++) x.fillRect(i * 64, 0, 1.5, h); K.grain(x, w, h, 0.4, 1); }), side: DS }), { weld: true, uv: (r, i, p, run) => [run / 160, r] }));
  }
  /* start and finish */
  const chk = K.pattern(128, 32, (x, w, h) => { for (let a = 0; a < w; a += 8) for (let b = 0; b < h; b += 8) { x.fillStyle = ((a + b) / 8) % 2 ? "#141923" : "#F4F7FB"; x.fillRect(a, b, 8, 8); } }, { repeat: undefined }), sfl = (wd, l, mat) => { const A = [], B = []; for (let q = 0; q <= 8; q++) { const o = W / 2 - W * q / 8, p = edge(fi, o), h = 0.6 + hOut[fi] * q / 8 + l; A.push(P3(V2(p.x - ft.x * wd, p.y - ft.y * wd), h)); B.push(P3(V2(p.x + ft.x * wd, p.y + ft.y * wd), h)); } return K.strip([A, B], mat, { uv: (r, i) => [i / 8, r] }); };
  if (info.bricks) grp.add(sfl(9, 0.16, K.std("#ffffff", { map: brick(K, "#7A4437", { repeat: undefined }), side: DS }))); if (!road || sh.sf) grp.add(sfl(road ? 3 : 4, 0.22, K.std("#ffffff", { map: chk, side: DS })));

  /* walls and catch fence */
  const white = K.std("#E9EDF4", { side: DS, roughness: 0.6 }), wallH = road ? 3 : 4.2;
  if (!road) {
    const o = -W / 2 - 0.8, safer = K.pattern(512, 32, (x, w, h) => { x.fillStyle = "#EEF1F6"; x.fillRect(0, 0, w, h); x.fillStyle = "rgba(20,28,42,.16)"; for (let i = 0; i < 16; i++) x.fillRect(i * 32, 0, 2, h); x.fillStyle = "rgba(20,24,32,.25)"; for (let i = 0; i < 24; i++) x.fillRect((i * 97) % w, h * 0.45, 30, 5); x.fillStyle = PAL.cyan; x.fillRect(0, 0, w, 3); });
    grp.add(K.strip([lap(() => o, i => hOut[i] + wallH + 0.6), lap(() => o, i => hOut[i] + 0.5)], K.std("#ffffff", { map: safer, side: DS, roughness: 0.6 }), { cast: true, weld: true, uv: (r, i, p, run) => [run / 260, 1 - r] })); grp.add(K.strip([lap(() => o, i => hOut[i] + wallH + 0.6), lap(() => o - 2.4, i => hOut[i] + wallH + 0.6)], white, { weld: true }));
    grp.add(K.strip([lap(() => o - 2.4, i => hOut[i] + wallH + 0.6), lap(() => o - 4, i => hOut[i] * 0.94), lap(i => -(W / 2 + 10 + hOut[i] * 1.7), () => 0)], K.std(LAND[0], { side: DS, roughness: 1 }), { weld: true }));
    const ft2 = K.pattern(128, 128, (x, w, h) => { x.clearRect(0, 0, w, h); x.strokeStyle = "rgba(222,234,248,.5)"; x.lineWidth = 1.2; for (let i = 0; i <= 8; i++) { x.beginPath(); x.moveTo(i * 16, 0); x.lineTo(i * 16, h); x.moveTo(0, i * 16); x.lineTo(w, i * 16); x.stroke(); } x.fillStyle = "rgba(226,234,246,.95)"; x.fillRect(0, 0, 5, h); }), fm = new T.MeshBasicMaterial({ map: ft2, transparent: true, opacity: 0.42, side: DS, depthWrite: false, color: K.lin("#B9CAE0") }), fe = K.strip([lap(() => o - 1.4, i => hOut[i] + wallH), lap(() => o - 1.4, i => hOut[i] + wallH + 13), lap(() => o + 1.6, i => hOut[i] + wallH + 17)], fm, { receive: false, uv: (r, i, p, run) => [run / 22, r * 0.72] }); fe.renderOrder = 3; grp.add(fe);
  } else {                                         // a road course has its guardrails, both sides
    const free = (p, i) => line.every((q, k) => Math.min(wrap(k - i), wrap(i - k)) < 26 || q.distanceTo(p) > W / 2 + 7); [W / 2 + 13, -W / 2 - 13].forEach(o => { let a = -1; for (let i = 0; i <= n; i++) { const ok = i < n && free(edge(i, o), i) && Math.abs(ks[i]) < 0.09; if (ok && a < 0) a = i; if (!ok && a >= 0) { if (i - a > 8) grp.add(K.strip([lap(() => o, () => wallH, a, i - 1), lap(() => o, () => 0, a, i - 1)], K.std("#AEB9CB", { side: DS }), { cast: true })); a = -1; } } });
  }

  /* pit road */
  const crew = [], box = (p, w, h, d, a, c, y) => parts.box(w, h, d, p.x, (y || 0) + h / 2, -p.y, a, c), pitTex = K.pattern(1024, 128, (x, w, h) => { x.fillStyle = "#4B5363"; x.fillRect(0, 0, w, h); x.fillStyle = "#5C6576"; x.fillRect(0, h * 0.52, w, h * 0.48); x.fillStyle = "rgba(240,243,248,.85)"; x.fillRect(0, h * 0.5, w, 3); for (let i = 0; i < 16; i++) x.fillRect(i * 64, h * 0.52, 3, h * 0.42); x.fillStyle = "#E9C43C"; x.fillRect(0, 0, w, 3); K.grain(x, w, h, 0.35, 1); });
  const pm = K.std("#ffffff", { map: pitTex, side: DS });
  if (!road) {
    const s = Math.round(n * 0.12), a = fi - s, b = fi + s, o = W / 2 + AP; grp.add(K.strip([lap(() => o + 8, () => 0.7, a, b), lap(() => o + 40, () => 0.7, a, b)], pm, { uv: (r, i, p, run) => [run / 420, r] })); grp.add(K.strip([lap(() => o + 40, () => 3.4, a, b), lap(() => o + 40, () => 0.4, a, b)], white, { cast: true }), K.strip([lap(() => o + 40, () => 3.4, a, b), lap(() => o + 41.6, () => 3.4, a, b)], white, {}));
    [[a, 1], [b, -1]].forEach(([i, q]) => { const A = [], B = []; for (let t = 0; t <= 14; t++) { const k = i - q * t, f = smooth(0, 14, t); A.push(P3(edge(k, lerp(o + 8, o - 3, f)), 0.65)); B.push(P3(edge(k, lerp(o + 24, o + 3, f)), 0.65)); } grp.add(K.strip([A, B], K.std("#4B5363", { side: DS }), {})); });
    for (let t = -13; t <= 13; t++) { const i = fi + Math.round(t * s / 13.6), k = wrap(i), ry = Math.atan2(tan[k].y, tan[k].x), c = LIVERY[(t + 26) % LIVERY.length], p = edge(i, o + 47), q = edge(i, o + 37); box(p, 9, 6, 5, ry, c[0]); box(p, 10, 0.6, 9, ry, c[1], 9.4); parts.cyl(0.3, 0.3, 4, p.x, 7.8, -p.y, PAL.steel, 5); for (let m = 0; m < 4; m++) crew.push({ x: q.x + tan[k].x * (m * 3.2 - 5), z: -(q.y + tan[k].y * (m * 3.2 - 5)), y: 0.6, ry: R() * 6, c: c[0], h: 8.4 }); }
    /* garages, haulers, the tower with the running order */
    const ry = Math.atan2(ft.y, ft.x), sp = sh.mi < 0.8 ? 0.72 : 1; [[-92, 74], [92, 74]].forEach(q => { const p = fx(q[0] * sp, o + q[1]); box(p, 158 * sp, 11, 26, ry, "#7C879D"); box(p, 162 * sp, 1.6, 31, ry, PAL.white, 11); for (let i = 0; i < 12; i++) { const d = fx((q[0] - 68 + i * 12.4) * sp, o + q[1] - 13.2); box(d, 8.6 * sp, 7.6, 0.6, ry, env.lit ? "#E8B878" : "#222C3E", 0.6); } });
    for (let i = 0; i < 22; i++) { const p = fx((-168 + i * 16) * sp, o + 118), c = LIVERY[i % LIVERY.length]; box(p, 7.4, 9.4, 40, ry, i % 3 ? "#EEF2F8" : c[0], 2.4); box(p, 7.6, 2, 38, ry, c[i % 3 ? 0 : 1], 6.4); const t = fx((-168 + i * 16) * sp, o + 118 + 27); box(t, 7, 8, 11, ry, c[0], 1); }
    const tw = fx(sh.mi < 0.8 ? 70 : 120, o + 56); parts.box(9, 104, 9, tw.x, 52, -tw.y, ry, "#1B2434").box(12, 3, 12, tw.x, 105, -tw.y, ry, PAL.steel); const pt = K.pattern(128, 1024, (x, w, h) => { x.fillStyle = "#0A111C"; x.fillRect(0, 0, w, h); x.textAlign = "center"; x.textBaseline = "middle"; const Q = rng(seedOf(rc.track || sh.kind)), used = {}; for (let i = 0; i < 20; i++) { let v; do v = 1 + (Q() * 98 | 0); while (used[v]); used[v] = 1; x.fillStyle = i ? "#F2C94A" : "#67e8f9"; x.font = "800 40px Sora, Arial"; x.fillText(String(v), w / 2, 28 + i * 50.6); } }, { repeat: undefined }), pmat = new T.MeshBasicMaterial({ map: pt, toneMapped: false }); [0, 1, 2, 3].forEach(q => { const m = new T.Mesh(new T.PlaneGeometry(8, 98), pmat), a = ry + q * Math.PI / 2; m.position.set(tw.x + Math.sin(a) * 4.6, 53, -tw.y + Math.cos(a) * 4.6); m.rotation.y = a; grp.add(m); });
  } else if (sh.pit) {                             // the real pit lane, and a paddock beside it
    let pl = resample(sh.pit.map(p => rp.to(p[0], p[1])), 60, false); const len = pl.total, near = p => { let b = 0; line.forEach((q, i) => { if (q.distanceTo(p) < line[b].distanceTo(p)) b = i; }); return b; };
    pl = pl.map((p, i) => { const k = near(p), d = p.distanceTo(line[k]), want = W / 2 + 13, f = smooth(0, 7, Math.min(i, 59 - i)); return d < want ? p.clone().lerp(away(p, line[k], want), f) : p; });
    grp.add(K.band(pl, 15, 0.66, K.std("#525B6C", { side: DS }), false)); const m = 30, t = pl[36].clone().sub(pl[24]).normalize(), c = near(pl[m]), off = away(pl[m], line[c], 1).sub(line[c]).normalize(), ry = Math.atan2(t.y, t.x), L = Math.min(190, len * 0.34), g = pl[m].clone().add(off.clone().multiplyScalar(27)); box(g, L, 12, 20, ry, "#7C879D"); box(g, L + 4, 1.6, 25, ry, PAL.white, 12);
    for (let i = 0; i < 18; i++) { const u = (i / 17 - 0.5) * L, p = V2(g.x + t.x * u + off.x * 38, g.y + t.y * u + off.y * 38), c2 = LIVERY[i % LIVERY.length]; box(p, 6, 8, 26, ry, i % 3 ? "#EEF2F8" : c2[0], 1.4); box(p, 6.2, 2, 24, ry, c2[i % 3 ? 0 : 1], 5); }
  }
  people(T, K, grp, crew, { helmet: true, pants: "#2A3344" });

  /* campers in the infield, cars and campers outside */
  const car = [], spots = []; if (!road) {
    const far = i => Math.min(wrap(i - fi), wrap(fi - i)) / n; for (let q = 0; q < 3; q++) for (let i = 0; i < n; i += sh.mi < 0.8 ? 11 : 7) { if (far(i) < 0.2 || q > 1 && sh.mi < 0.8) continue; const p = edge(i, W / 2 + AP + 14 + q * 24); if (lake && p.y > C.y && Math.abs(p.x - C.x) < 262 && q > 0 || R() < 0.14) continue; spots.push({ x: p.x, z: -p.y, ry: Math.atan2(tan[i].y, tan[i].x) + Math.PI / 2 }); }
  }
  if (!road) {
    const ring = within(W / 2 + AP + 96), inn = p => inside(ring, p), ry = Math.atan2(ft.y, ft.x);
    for (let v = W / 2 + AP + 196; v < 900; v += 30) for (let u = -520; u <= 520; u += 13) { const p = fx(u, v), blk = Math.floor((u + 520) / 156), lane = ((u + 520) % 156) < 26 || Math.floor((v - W / 2 - AP - 196) / 30) % 4 === 3; if (lane || !inn(p) || (lake && Math.abs(p.y - lake[10].y + 36) < 66 && Math.abs(p.x - C.x) < 262)) continue; const kind = (blk * 7 + Math.floor((v - 100) / 120) * 3) % 3; if (kind === 2) continue; if (kind === 0) { if (Math.round((u + 520) / 13) % 2 === 0 && R() < 0.86) spots.push({ x: p.x, z: -p.y, ry: ry + Math.PI / 2 }); } else if (R() < 0.82) car.push({ x: p.x, z: -p.y, ry: ry + Math.PI / 2, c: CARS[(R() * CARS.length) | 0] }); }
  }
  const lotR = hull(K, outer, C, 200, 26, 6), lotR2 = hull(K, outer, C, 200, 46, 6); [lotR, lotR2].forEach((L, q) => L.forEach((p, i) => { const nx = L[(i + 1) % 200]; if (road && line.some(l => l.distanceTo(p) < W / 2 + 26) || mark.some(m => m.distanceTo(p) < 40)) return; const ry = Math.atan2(nx.y - p.y, nx.x - p.x) + Math.PI / 2; if (info.land === "forest" && road && i % 40 > 11) return; const seg = p.distanceTo(nx), k = Math.max(1, Math.round(seg / 11)); for (let j = 0; j < k; j++) if (R() < 0.8) { const u = p.clone().lerp(nx, j / k); if (i % 25 < 11 && q === 0) { if (j % 2 === 0) spots.push({ x: u.x, z: -u.y, ry }); } else car.push({ x: u.x, z: -u.y, ry, c: CARS[(R() * CARS.length) | 0] }); } }));
  const rg = K.bag().box(23, 8.6, 8.2, 0, 5.6, 0, 0, "#ffffff").box(5, 5.6, 7.8, 13.6, 4.2, 0, 0, "#E6EAF1").box(23.2, 1.4, 8.4, 0, 4.4, 0, 0, "#8FA2BE").box(1, 2.4, 6.6, 16, 5.6, 0, 0, "#18202E").box(14, 2, 0.4, -1, 7.4, 4.1, 0, "#26324A").box(14, 2, 0.4, -1, 7.4, -4.1, 0, "#26324A").box(12, 0.4, 6, -1, 9.2, 7, 0, "#9FB6D4");
  grp.add(K.many(rg.geo(), K.std("#ffffff", { vertexColors: true, roughness: 0.55 }), spots.map(p => ({ x: p.x, y: 0, z: p.z, ry: p.ry, s: [0.92, 0.92, 0.92], c: ["#FFFFFF", "#EDE6DA", "#DCE4EE", "#F4EFE6"][(R() * 4) | 0] })))); parked(T, K, grp, car);
  spots.forEach(p => { for (let i = 0; i < 2; i++) ctx.crowd.add(p.x + (R() - 0.5) * 30, 2.6, p.z + (R() - 0.5) * 30, ctx.team(), env.lit ? 0.4 : 0.95, 0.7); });

  /* grandstands */
  const seats = K.std("#ffffff", { map: seatPaint(T, K, K.mixHex(PAL.seat, "#3A6AA8", 0.25)), side: DS, roughness: 0.85 }), conc = K.std(PAL.concrete, { side: DS }), fp = facadePaint(T, K, env.lit), fmat = K.std("#ffffff", { map: fp.map, side: DS, roughness: 0.75 }), fuv = (r, i, p, run) => [run / 64, p.y / 96]; if (env.lit) { fmat.emissive = K.lin("#ffffff"); fmat.emissiveMap = fp.emissiveMap; fmat.emissiveIntensity = 0.75; }
  stands.forEach(s => {
    const path = [], nn = [], idx = []; for (let i = s.a; i <= s.b; i++) { path.push(edge(i, -SB)); nn.push(out(i)); idx.push(wrap(i)); }
    const N = path.length, TT = i => s.up ? HM + s.h1 : h0(i) + s.h1, h0 = i => Math.max(3, hOut[idx[i]] * 0.85) + 4, HM = Math.max(...idx.map((_, i) => h0(i))), U = path.map((_, i) => s.up ? smooth(0, N * 0.2, Math.min(i, N - 1 - i)) : 0), all = { path, nrm: nn, closed: !!s.closed }, skip = s.closed ? i => Math.min(wrap(idx[i] - fi), wrap(fi - idx[i])) < span - 2 : () => false, row = (f, h) => { const r = []; for (let i = 0; i < N + (s.closed ? 1 : 0); i++) { const k = i % N; r.push(P3(V2(path[k].x + nn[k].x * f(k), path[k].y + nn[k].y * f(k)), h(k))); } return r; }, st = (a, b, c, d, m, o) => grp.add(K.strip([row(a, b), row(c, d)], m, Object.assign({ cast: true, weld: !!s.closed }, o || {})));
    if (s.closed) { const I = []; for (let i = 0; i < N; i++) if (!skip(i)) I.push(i); const cut = I.findIndex((v, k) => k && v - I[k - 1] > 1), J = cut > 0 ? I.slice(cut).concat(I.slice(0, cut)) : I, P = J.map(i => path[i]), Q = J.map(i => nn[i]), H = J.map(i => h0(i)), TOP = Math.max(...H) + s.h1 * 0.8; deck(ctx, { path: P, nrm: Q, closed: false, a: () => 0, ya: k => H[k], b: () => s.d1, yb: () => TOP, mat: seats, voms: 9 }); const rr = (f, g) => J.map((_, k) => P3(V2(P[k].x + Q[k].x * f, P[k].y + Q[k].y * f), g(k))); grp.add(K.strip([rr(0, k => H[k]), rr(0, () => 0)], conc, {}), K.strip([rr(s.d1, () => TOP), rr(s.d1 + 5, () => TOP + 5)], conc, { cast: true }), K.strip([rr(s.d1 + 5, () => TOP + 5), rr(s.d1 + 5, () => 0)], fmat, { cast: true, uv: fuv })); return; }
    st(() => 0, h0, () => 0, () => 0, conc); deck(ctx, Object.assign({ a: () => 0, ya: h0, b: () => s.d1, yb: i => TT(i), mat: seats, voms: s.d1 > 40 ? 8 : 0 }, all));
    if (!s.up) { st(() => s.d1, i => TT(i), () => s.d1 + 4, i => TT(i) + 3.5, conc); st(() => s.d1 + 4, i => TT(i) + 3.5, () => s.d1 + 4, () => 0, fmat, { uv: fuv }); [0, N - 1].forEach(i => endcap(ctx, path[i], nn[i], [[0, 0], [0, h0(i)], [s.d1, TT(i)], [s.d1 + 4, TT(i) + 3.5], [s.d1 + 4, 0]], K.std(PAL.facade, { side: DS }))); return; }
    const a2 = s.d1 - 6, y2 = i => TT(i) + 12, d2 = i => 50 * U[i], up2 = i => 31 * U[i], oo = i => Math.max(s.d1 + 5, a2 + d2(i) + 5), oh = i => Math.max(TT(i) + 5, y2(i) + up2(i) + 4 * U[i] - 8 * (1 - U[i]));
    suites(ctx, Object.assign({ off: () => s.d1 + 0.5, y0: i => TT(i) - 1, y1: i => Math.min(oh(i), y2(i) + 1) }, all)); st(() => a2, i => y2(i) - 1.6, () => a2, i => U[i] > 0.04 ? y2(i) + 2 : y2(i) - 1.6, conc); ribbon(ctx, Object.assign({ off: () => a2 - 0.3, y0: i => y2(i) - 1.2, y1: i => U[i] > 0.04 ? y2(i) + 1.4 : y2(i) - 1.2 }, all));
    deck(ctx, Object.assign({ a: () => a2 + 1, ya: i => y2(i) + 2, b: i => Math.max(a2 + 1.2, a2 + d2(i)), yb: i => y2(i) + 2 + Math.max(0.1, up2(i)), mat: seats, voms: 6, k: 0.95 }, all)); st(i => Math.max(a2 + 1.2, a2 + d2(i)), i => y2(i) + 2 + Math.max(0.1, up2(i)), oo, oh, conc); st(oo, oh, oo, () => 0, fmat, { uv: fuv });
    [0, N - 1].forEach(i => endcap(ctx, path[i], nn[i], [[0, 0], [0, h0(i)], [s.d1, TT(i)], [oo(i), oh(i)], [oo(i), 0]], K.std(PAL.facade, { side: DS })));
    /* suites along the roofline, and the board */
    const m0 = Math.round(N * 0.3), m1 = Math.round(N * 0.7), rs = (f, h) => { const r = []; for (let i = m0; i <= m1; i++) r.push(P3(V2(path[i].x + nn[i].x * f(i), path[i].y + nn[i].y * f(i)), h(i))); return r; }, gl = windows(K, "#8E99AF", 26, 1, env.lit); grp.add(K.strip([rs(i => oo(i) - 15, i => oh(i) + 13), rs(i => oo(i) - 15, i => oh(i) - 4)], gl, { cast: true, uv: (r, i) => [i / (m1 - m0), 1 - r] }), K.strip([rs(i => oo(i) - 18, i => oh(i) + 13.4), rs(i => oo(i) + 3, i => oh(i) + 13)], K.std(PAL.white, { side: DS }), { cast: true }), K.strip([rs(i => oo(i) + 2, i => oh(i) + 13), rs(i => oo(i) + 2, i => oh(i) - 6)], fmat, { cast: true, uv: fuv }));
    const m = Math.round((N - 1) / 2), lines = boardLines(spec), bp = V2(path[m].x + nn[m].x * (oo(m) - 6), path[m].y + nn[m].y * (oo(m) - 6)); if (lines.length || rc.track) board(ctx, { w: lines.length ? 128 : 190, h: lines.length ? 42 : 30, x: bp.x, z: -bp.y, y: oh(m) + (lines.length ? 40 : 34), ry: Math.atan2(-nn[m].x, nn[m].y), base: oh(m) + 12, legs: [-0.7, -0.24, 0.24, 0.7], lines, title: String(rc.track || "").toUpperCase(), sub: "" });
    s.top = oh(m) + 58; s.at = bp;
  });
  realStands.forEach(s => {                        // a road course's grandstands, where they really are
    const near = p => { let b = 0; line.forEach((q, i) => { if (q.distanceTo(p) < line[b].distanceTo(p)) b = i; }); return b; }, N = Math.max(6, Math.round(s.p.reduce((a, p, i) => i ? a + p.distanceTo(s.p[i - 1]) : 0, 0) / 9)), P = resample(s.p, N, false), mid = P[N >> 1], c = line[near(mid)];
    const q = outward(P, false, c), f = P.map(p => { const l = line[near(p)], d = p.distanceTo(l); return Math.max(0, W / 2 + 19 - d); }), push = Math.max(...f), path = P.map((p, i) => p.clone().add(q[i].clone().multiplyScalar(push))), D = s.dep, H = D * 0.5; deck(ctx, { path, nrm: q, closed: false, a: () => 0, ya: () => 4, b: () => D, yb: () => 4 + H, mat: seats, sect: 32, step: 2.1 }); const rr = (g, h) => path.map((p, i) => P3(V2(p.x + q[i].x * g, p.y + q[i].y * g), h)); grp.add(K.strip([rr(0, 4), rr(0, 0)], conc, {}), K.strip([rr(D, 4 + H), rr(D + 2.4, 7 + H)], conc, { cast: true }), K.strip([rr(D + 2.4, 7 + H), rr(D + 2.4, 0)], fmat, { cast: true, uv: fuv })); [0, N - 1].forEach(i => endcap(ctx, path[i], q[i], [[0, 0], [0, 4], [D, 4 + H], [D + 2.4, 7 + H], [D + 2.4, 0]], K.std(PAL.facade, { side: DS }))); s.path = path; s.q = q;
  });

  /* trees, or what grows there */
  const G = { oak: [], pine: [], palm: [], cactus: [], bush: [] }, L = info.land, ok = (p, d) => !line.some(q => q.distanceTo(p) < d) && !realStands.some(s => s.p.some(q => q.distanceTo(p) < 44)) && !(road && sh.pit && sh.pit.some(q => rp.to(q[0], q[1]).distanceTo(p) < 74)), grow = p => { const u = R(), z = { x: p.x, z: -p.y }; if (L === "palm") G.palm.push(Object.assign(z, { h: 38 + R() * 18, w: 0.8, c: K.mixHex(PAL.palm, PAL.leaf2, R()) })); else if (L === "desert") (u < 0.4 ? G.cactus : G.bush).push(Object.assign(z, u < 0.4 ? { h: 15 + R() * 11, w: 1, c: K.mixHex("#4E7A4C", "#5F8752", R()) } : { h: 6 + R() * 5, w: 1.2, c: K.mixHex(PAL.scrub, "#7C7F54", R()) })); else { const pine = u < { pine: 0.75, forest: 0.6, oak: 0.2, dry: 0.1, dry2: 0.05 }[L]; (pine ? G.pine : G.oak).push(Object.assign(z, { h: (pine ? 34 : 24) + R() * 14, w: 1, c: pine ? K.mixHex(PAL.pine, "#2F6B50", R()) : K.mixHex(L === "dry" ? "#4E6B3C" : PAL.leaf, L === "dry" ? "#5E7A44" : PAL.leaf2, R()) })); } };
  base.forEach((p, i) => { const k = L === "forest" ? 1 : L === "dry" || L === "dry2" ? 5 : L === "desert" ? 2 : 3; if (i % k) return; for (let q = 0; q < (L === "forest" ? 2 : 1); q++) { const d = 10 + R() * 14 + q * 34, z = V2(p.x - bn[i].x * d, p.y - bn[i].y * d); if (!road || ok(z, W / 2 + 22)) grow(z); } });
  if (road) { const M = { forest: 520, dry: 90, dry2: 110 }[L] || 160; let b = [1e9, -1e9, 1e9, -1e9]; base.forEach(p => { b = [Math.min(b[0], p.x), Math.max(b[1], p.x), Math.min(b[2], p.y), Math.max(b[3], p.y)]; }); const isIn = p => inside(base, p); for (let i = 0; i < M * (hi ? 1.6 : 0.9); i++) { const p = V2(lerp(b[0], b[1], R()), lerp(b[2], b[3], R())); if (Math.sin(p.x * 0.013 + 2) + Math.cos(p.y * 0.017 + p.x * 0.004) < (L === "forest" ? -0.9 : 0.1)) continue; if (isIn(V2(C.x + (p.x - C.x) * 1.06, C.y + (p.y - C.y) * 1.06)) && ok(p, W / 2 + 24)) grow(p); } }
  Object.keys(G).forEach(k => trees(T, K, grp, k, G[k]));

  /* the flag stand, with the checkered flag moving at the forecast wind */
  const sb = edge(fi, -W / 2 - (road ? 7 : 4)), yb = hOut[fi], a0 = Math.atan2(ft.y, ft.x); [-6, 6].forEach(d => parts.box(1.2, 30, 1.2, sb.x + ft.x * d, yb + 15, -(sb.y + ft.y * d), a0, PAL.steel)); parts.box(17, 1.2, 9, sb.x, yb + 29, -sb.y, a0, PAL.white).box(17, 4, 0.8, sb.x + fo.x * -4.2, yb + 31, -(sb.y + fo.y * -4.2), a0, "#D8344A").box(18, 1.2, 10, sb.x, yb + 40, -sb.y, a0, PAL.white).cyl(0.3, 0.3, 26, sb.x, yb + 52, -sb.y, PAL.white, 6); [-8, 8].forEach(d => parts.box(0.7, 11, 0.7, sb.x + ft.x * d, yb + 35, -(sb.y + ft.y * d), a0, PAL.steel));
  const fl = makeFlag(T, K, { w: 17, h: 10.5, map: K.pattern(80, 48, (x, w, h) => { for (let a = 0; a < w; a += 8) for (let b = 0; b < h; b += 8) { x.fillStyle = ((a + b) / 8) % 2 ? "#141923" : "#F4F7FB"; x.fillRect(a, b, 8, 8); } }), mph: rc.wind || 0 }); fl.group.position.set(sb.x, yb + 64.5, -sb.y); fl.group.rotation.y = a0; grp.add(fl.group); anims.push((dt, t) => fl.update(t));

  /* the field: stock cars nose to tail on the racing line, leaning with the banking */
  const cum = [0]; for (let i = 1; i <= n; i++) cum.push(cum[i - 1] + line[i % n].distanceTo(line[i - 1])); const LAP = cum[n], NC = road ? 30 : 36, CS = road ? 1.3 : 1.72, big = !road && sh.mi >= 2.4 && bd > 25, gap = big ? 33 : Math.min(LAP * 0.94 / NC, road ? 78 : 58), cg = stockCar(T, K), cars = [];
  for (let i = 0; i < NC; i++) cars.push({ s: LAP * 0.02 - (big ? Math.floor(i / 2) * gap * 1.12 + (i % 2) * 7 : i * gap + (R() - 0.5) * gap * 0.5), l: road ? (i % 2 ? 1 : -1) * 2.6 : big ? (i % 2 ? 8.5 : -5.5) : (i % 3 ? 5 : -5), ph: R() * 6.28, c: LIVERY[(i * 7 + 1) % LIVERY.length] });
  const place = cars.map(c => ({ x: 0, y: 0, z: 0, s: [1, 1, 1], c: c.c[0] })), b1 = K.many(cg[0], K.std("#ffffff", { vertexColors: true, roughness: 0.32, metalness: 0.1, envMapIntensity: 1.1 }), place, { cast: false }), b2 = K.many(cg[1], K.std("#ffffff", { vertexColors: true, roughness: 0.4 }), place.map((p, i) => Object.assign({}, p, { c: cars[i].c[1] })), { cast: false }), st2 = K.pattern(64, 32, (x, w, h) => { x.clearRect(0, 0, w, h); x.shadowColor = "#000"; x.shadowBlur = 7; x.shadowOffsetX = 200; x.fillStyle = "#000"; x.fillRect(9 - 200, 8, w - 18, h - 16); x.fillRect(9 - 200, 8, w - 18, h - 16); }, { repeat: undefined }), sg = new T.PlaneGeometry(21, 10.5); sg.rotateX(-Math.PI / 2); const b3 = K.many(sg, new T.MeshBasicMaterial({ map: st2, transparent: true, opacity: env.lit ? 0.55 : 0.7, depthWrite: false }), place.map(p => Object.assign({}, p, { c: null })), { cast: false, receive: false }); b3.renderOrder = 1; grp.add(b3, b1, b2);
  const X = V3(0, 0, 0), Y = V3(0, 0, 0), Z = V3(0, 0, 0), M = new T.Matrix4(), M2 = new T.Matrix4(); let clock = 0;
  const put = () => {
    cars.forEach((c, q) => {
      const sv = ((c.s % LAP) + LAP) % LAP; let lo = 0, hi2 = n; while (hi2 - lo > 1) { const m = (lo + hi2) >> 1; if (cum[m] <= sv) lo = m; else hi2 = m; }
      const f = (sv - cum[lo]) / Math.max(1e-6, cum[lo + 1] - cum[lo]), j = lo % n, k = (lo + 1) % n, turn = smooth(0.15, 0.8, Math.abs(lerp(ks[j], ks[k], f)) / km), off = (road ? 0 : lerp(-2, 6, turn)) + c.l + Math.sin(clock * 0.35 + c.ph) * (road ? 1.2 : 2.6), A = edge(j, off), B = edge(k, off), b = lerp(bank[j], bank[k], f) * Math.PI / 180 * 1.1;
      const x = lerp(A.x, B.x, f), y = lerp(A.y, B.y, f), hh = 0.75 + lerp(hOut[j], hOut[k], f) * (W / 2 - off) / W; X.set(B.x - A.x, 0, -(B.y - A.y)).normalize(); const ix = lerp(nrm[j].x, nrm[k].x, f) * IN, iy = lerp(nrm[j].y, nrm[k].y, f) * IN; Y.set(ix * Math.sin(b), Math.cos(b), -iy * Math.sin(b)).normalize(); Z.crossVectors(X, Y).normalize(); Y.crossVectors(Z, X);
      M.makeBasis(X, Y, Z); M.scale(M2sv.setScalar(CS)); M.setPosition(x, hh, -y); b1.setMatrixAt(q, M); b2.setMatrixAt(q, M); M2.copy(M).setPosition(x + Y.x * 0.35, hh + 0.35 * Y.y, -y + Y.z * 0.35); b3.setMatrixAt(q, M2);
    });
    b1.instanceMatrix.needsUpdate = b2.instanceMatrix.needsUpdate = b3.instanceMatrix.needsUpdate = true;
  }, M2sv = V3(1, 1, 1); put(); const sec = road ? 34 : 13 + (sh.mi || 1.5) * 1.6; anims.push(dt => { clock += dt; cars.forEach(c => { c.s += LAP / sec * dt; }); put(); });

  /* night races run under lights */
  if (env.lit) for (let i = 0; i < n; i += 24) { const p = edge(i, -ro[i] - 6), h = stands.some(s => { for (let k = s.a; k <= s.b; k++) if (wrap(k) === i) return s.up; return false; }) ? 104 : 74; lightBank(ctx, P3(p, 0), h, V3(line[i].x, 0, -line[i].y), { w: 34, hh: 15, glow: 150, beam: false }); }
  if (road) { const s = K.tag("N", 30, { px: 80, color: PAL.cyan2 }); let top = base[0]; base.forEach(p => { if (p.y - Math.abs(p.x - C.x) * 0.3 > top.y - Math.abs(top.x - C.x) * 0.3) top = p; }); s.position.set(top.x, 6, -(top.y + 30)); grp.add(s); }
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; base.forEach(p => { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }); const ctr = V3((x0 + x1) / 2, 0, -(y0 + y1) / 2), fit = []; base.forEach((p, i) => { if (i % 5 === 0) fit.push(V3(ctr.x + (p.x - ctr.x) * 0.985, -8, ctr.z + (-p.y - ctr.z) * 0.985)); }); stands.forEach(s => { if (s.top) fit.push(V3(s.at.x - 60, s.top, -s.at.y), V3(s.at.x + 60, s.top, -s.at.y)); });
  return { fit, center: ctr, S: Math.max(x1 - x0, y1 - y0) / 2 + 70, cam: { target: ctr.clone(), el: road ? 0.8 : bowl ? 0.66 : 0.58, theta: road ? 0.12 : Math.PI + 0.16, sway: 0.3, turn: road, crop: road ? 0.93 : 1 }, dir: null, person: 3.4 };
}

/* ================================================================ golf: the signature hole */
/* Drawn from what the schedule says about the hole (par, length, dogleg, water,
   desert), with the setting its course is known for: an illustration of the
   hole, not a survey of it. Long holes are drawn shorter than they are. */
const COURSES = [
  [/sawgrass/i, { trees: { palm: 0.25, pine: 0.35, oak: 0.4 }, island: [17] }], [/pga west/i, { trees: { palm: 1 }, island: [17], rock: 1 }], [/southwind/i, { trees: { oak: 0.9, pine: 0.1 }, island: [11], neck: 1 }],
  [/scottsdale/i, { trees: { cactus: 0.45, bush: 0.55 }, desert: 1, arena: [16] }], [/augusta/i, { trees: { pine: 0.8, oak: 0.2 }, azalea: 1, bridge: [12] }], [/pebble/i, { trees: { pine: 0.8, oak: 0.2 }, few: 1, sea: [7], cliff: 1 }],
  [/harbour town/i, { trees: { pine: 0.6, oak: 0.4 }, sea: [18], lighthouse: [18] }], [/torrey/i, { trees: { pine: 0.7, oak: 0.3 }, few: 1, coast: 1 }], [/st\.? andrews/i, { links: 1, road: [17] }], [/renaissance/i, { links: 1 }],
  [/black desert/i, { trees: { bush: 1 }, desert: 1, lava: 1 }], [/cardonal|diamante/i, { trees: { cactus: 0.35, bush: 0.45, palm: 0.2 }, desert: 1 }], [/vidanta|corales|port royal|doral|bay hill|pga national|kapalua|waialae/i, { trees: { palm: 0.65, oak: 0.35 } }],
  [/sea island|quail|east lake|sedgefield|walnut cove|dunes|innisbrook|copperhead|louisiana|yokohama/i, { trees: { pine: 0.65, oak: 0.35 } }], [/riviera|silverado/i, { trees: { oak: 0.85, palm: 0.15 } }], [/liberty national/i, { trees: { oak: 1 }, few: 1 }]
];
function buildPGA(ctx) {
  const { T, K, grp, env, spec, R, parts, anims } = ctx, V2 = K.V2, V3 = K.V3, DS = T.DoubleSide, hi = K.q.hi, ev = spec.event || {}, hole = ev.hole || { n: 18, par: 4, yds: 440, dl: 0, water: "none" }, rd = spec.g || {};
  const par = hole.par || 4, yds = hole.yds || (par === 3 ? 180 : par === 5 ? 560 : 440), dl = hole.dl || 0, wet = hole.water || "none", where = (ev.course || "") + " " + (ev.city || ""), has = a => !!a && a.indexOf(hole.n) >= 0;
  const C = Object.assign({ trees: { oak: 0.75, pine: 0.25 } }, ...COURSES.filter(c => c[0].test(where)).map(c => c[1])), desert = !!hole.desert || !!C.desert, links = !!C.links, island = has(C.island), arena = has(C.arena), sea = has(C.sea) ? wet : null; if (desert && !C.desert) C.trees = { cactus: 0.4, bush: 0.6 };
  /* the hole in its own coordinates: s along the line of play from the tee, w to the right */
  const feet = yds * 3, L = Math.max(360, feet <= 460 ? feet : 460 + (feet - 460) * 0.33), wide = par === 3 ? 176 : 206, sA = arena ? -166 : -96, sB = L + (arena ? 172 : 132), turn = dl * 0.62, bAt = par === 5 ? 0.6 : 0.54, rnd = (a, b) => a + R() * (b - a);
  const step = 4, PX = [], S0 = -240; { let x = 0, y = 0, a = 0; const n = Math.ceil((L + 560) / step), h = s => turn * smooth(bAt - 0.2, bAt + 0.2, s / L); for (let i = 0; i <= n; i++) { a = h(S0 + i * step); PX.push([x, y, a]); x += Math.sin(a) * step; y += Math.cos(a) * step; } const z = -S0 / step, o = PX[z]; const ox = o[0], oy = o[1]; PX.forEach(p => { p[0] -= ox; p[1] -= oy; }); }
  const at = (s, w) => { const f = clamp((s - S0) / step, 0, PX.length - 1.001), i = Math.floor(f), t = f - i, a = PX[i], b = PX[i + 1], h = lerp(a[2], b[2], t); return V2(lerp(a[0], b[0], t) + Math.cos(h) * w, lerp(a[1], b[1], t) - Math.sin(h) * w); }, head = s => PX[clamp(Math.round((s - S0) / step), 0, PX.length - 1)][2];
  /* soft random hills */
  const G = []; { const Q = rng(seedOf(where + hole.n)); for (let i = 0; i < 64 * 64; i++) G.push(Q()); } const hill = (x, y, f) => { x = x / f + 31.7; y = y / f + 17.3; const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), g = (p, q) => G[(((p % 64) + 64) % 64) + 64 * (((q % 64) + 64) % 64)]; return lerp(lerp(g(i, j), g(i + 1, j), a), lerp(g(i, j + 1), g(i + 1, j + 1), a), b) - 0.5; };
  /* a rounded, slightly irregular patch; d = 1 on its edge */
  const blob = (s, w, a, b, rot, seed) => { const c = Math.cos(rot || 0), n = Math.sin(rot || 0), rr = t => 1 + 0.13 * Math.sin(t * 2 + seed) + 0.08 * Math.sin(t * 3 + seed * 2.1); return { s, w, a, b, d(x, y) { const p = x - s, q = y - w, u = (p * c + q * n) / a, v = (-p * n + q * c) / b; return Math.hypot(u, v) / rr(Math.atan2(v, u)); }, pts(k, n2) { const o = []; for (let i = 0; i < (n2 || 48); i++) { const t = i / (n2 || 48) * Math.PI * 2, r = rr(t) * k, u = Math.cos(t) * r * a, v = Math.sin(t) * r * b; o.push([s + u * c - v * n, w + u * n + v * c]); } return o; } }; };
  const green = blob(L, 0, island ? 47 : 43, island ? 58 : 50, 0.2, seedOf(where) % 6), pin = [L + 11, dl ? dl * 13 : -12], W = [], B = [];
  /* water: ahead of the green, down one side, all the way round it, or the sea */
  if (island) { if (C.neck) W.push(blob(L - 118, 0, 74, 168, 0, 1.1), blob(L + 4, 118, 96, 44, 0, 2), blob(L + 4, -118, 96, 44, 0, 3.2)); else W.push(blob(L - 52, 0, 148, 146, 0, 1.4)); }
  else if (wet === "front") W.push(par === 3 ? blob(L - 122, 0, 46, 260, 0.1, 0.9) : blob(L - 118, dl * -8, 34, 280, 0.12 * (dl || 1), 2.2)); else if (wet === "left" || wet === "right") { const g = wet === "left" ? -1 : 1; if (!sea) { const len = par === 3 ? L * 0.3 : L * 0.24; W.push(blob(L - len * 0.72, g * 112, len + 18, 46, 0, 1.9 + g)); if (par === 5) W.push(blob(L * 0.42, g * 122, 92, 36, 0, 4)); } }
  const shore = s => (62 + 13 * Math.sin(s * 0.021 + 1) + 7 * Math.sin(s * 0.047)) + 46 * (1 - smooth(-40, 80, s)) + (par === 3 ? 0 : 20 * (1 - smooth(L * 0.55, L * 0.9, s))), sg = sea === "left" ? -1 : 1, seaD = (s, w) => sea ? (shore(s) - w * sg) / 40 + 1 : 9;   // under 1 = in the sea
  const inWater = (s, w) => { let d = sea ? Math.min(seaD(s, w), C.cliff ? (L + 74 + 8 * Math.sin(w * 0.06) - s) / 40 + 1 : 9) : 9; W.forEach(b => { d = Math.min(d, b.d(s, w)); }); if (island && !C.neck) { const k = green.d(s, w); if (k < 1.34) d = Math.max(d, 1 + (1.34 - k) * 2.6); } return d; };
  /* sand */
  const trap = (s, w, a, b, r) => { const q = blob(s, w, a, b, r, rnd(0, 6)); if (q.pts(1.25, 16).every(p => inWater(p[0], p[1]) > 1.06)) B.push(q); };
  if (!island) { if (wet !== "left") trap(L - 6, -72, 22, 13, 0.4); if (wet !== "right") trap(L + 14, 72, 21, 12, -0.4); if (wet !== "front") trap(L - 62, wet === "right" ? -18 : 16, 11, 25, 0.1); trap(L + 60, 12, 12, 27, 0); if (links) { trap(L - 34, -58, 9, 9, 0); trap(L * 0.5, 48, 9, 10, 0); trap(L * 0.62, -46, 10, 9, 0); } if (par > 3) { trap(L * 0.56, (dl || 1) * -64, 32, 14, 0.1); trap(L * 0.5, (dl || -1) * 66, 24, 12, -0.2); if (par === 5) trap(L * 0.76, (dl || 1) * 60, 26, 13, 0.3); } } else trap(L - 20, 34, 7, 9, 0);
  /* the fairway */
  const f0 = par === 3 ? (island ? 9e9 : L - (wet === "front" ? 66 : 112)) : L * 0.24, f1 = L - 30, fw = s => (par === 3 ? 31 : links ? 56 : 42) * Math.pow(Math.max(0, Math.sin(Math.PI * clamp((s - f0) / (f1 - f0 + 60), 0, 1))), 0.3) + 6 * Math.sin(s * 0.019 + 2), onFair = (s, w) => s > f0 && s < f1 + 20 && Math.abs(w - 5 * Math.sin(s * 0.011)) < fw(s);
  const teeH = C.cliff ? 26 : par === 3 ? 10 : 7, gH = C.cliff ? 9 : island ? 5 : 8, WY = -3.4;
  const land = (s, w) => {
    const p = at(s, w), n = hill(p.x, p.y, 150) * (links ? 13 : 11) + hill(p.x + 400, p.y, 58) * (links ? 7 : 4), aw = Math.abs(w); let h = 5 + n * (onFair(s, w) ? 0.55 : 0.85) + (sea ? 0 : 12 * smooth(84, 176, aw) * (0.75 + hill(p.x, p.y + 900, 90))) + (C.cliff ? 16 * (1 - smooth(-60, L * 0.7, s)) : 0);
    h = Math.max(h, 1.4); const g = green.d(s, w), kg = 1 - smooth(1.05, 1.85, g); h = lerp(h, gH + 0.9 * hill(p.x * 2, p.y * 2, 60) + (s - L) * 0.02, kg); const td = Math.max(Math.abs(s + 2) / 34, Math.abs(w) / 21), kt = 1 - smooth(0.96, 1.7, td); h = lerp(h, teeH, kt);
    const wd = inWater(s, w); if (wd < 1.5) { const bank = smooth(0.94, 1.32, wd); h = lerp(-11, Math.max(h, 1), bank); if (island && !C.neck && green.d(s, w) < 1.3) h = gH; } B.forEach(b => { const d = b.d(s, w); if (d < 1.34) h += d < 1 ? -4.6 * (1 - Math.pow(d, 3)) - 0.2 : 1.1 * (1 - Math.abs(d - 1.12) / 0.22); }); return h;
  };
  /* the slab: a strip of country along the hole, rounded at both ends */
  const NU = hi ? 236 : 130, NV = hi ? 104 : 58, sm = (sA + sB) / 2, hs = (sB - sA) / 2, half = (u, s) => wide * (1 - 0.46 * Math.pow(Math.abs(u), 9)) * (1 + 0.05 * Math.sin(s * 0.012 + 1)), grid = (i, j) => { const u = i / NU * 2 - 1, v = j / NV * 2 - 1, s = sm + u * hs; return [s - Math.sign(u) * Math.pow(Math.abs(u), 7) * Math.pow(Math.abs(v), 2.4) * (arena ? 40 : 74), v * half(u, s)]; };
  const loop0 = []; { const e = (i, j) => { const q = grid(i, j); return at(q[0], q[1]); }; for (let i = 0; i <= NU; i += 4) loop0.push(e(i, NV)); for (let j = NV - 1; j >= 0; j -= 3) loop0.push(e(NU, j)); for (let i = NU; i >= 0; i -= 4) loop0.push(e(i, 0)); for (let j = 3; j < NV; j += 3) loop0.push(e(0, j)); } const ln = outward(loop0, true), keep = d => loop0.map((p, i) => V2(p.x - ln[i].x * d, p.y - ln[i].y * d)), k12 = keep(12), k5 = keep(5), on12 = (s, w) => inside(k12, at(s, w)), on5 = (s, w) => inside(k5, at(s, w));
  const pos = [], uv = [], idx = [], rim = [], ys = []; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; const pts = []; for (let i = 0; i <= NU; i++) for (let j = 0; j <= NV; j++) { const q = grid(i, j), p = at(q[0], q[1]), h = land(q[0], q[1]); pts.push(p); ys.push(h); pos.push(p.x, h, -p.y); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  pts.forEach(p => uv.push((p.x - x0) / (x1 - x0), (p.y - y0) / (y1 - y0))); for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const a = i * (NV + 1) + j, b = a + 1, c = a + NV + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
  for (let i = 0; i <= NU; i++) rim.push(i * (NV + 1) + NV); for (let j = NV - 1; j >= 0; j--) rim.push(NU * (NV + 1) + j); for (let i = NU - 1; i >= 0; i--) rim.push(i * (NV + 1)); for (let j = 1; j < NV; j++) rim.push(j);
  const y = (s, w) => land(s, w), P3 = (s, w, h) => { const p = at(s, w); return V3(p.x, h, -p.y); };

  /* what grows and where, before the paint, so the ground can be shaded under it */
  const plants = { oak: [], pine: [], palm: [], cactus: [], bush: [] }, kinds = Object.keys(C.trees), spot = [], dens = links ? 0 : C.few ? 0.42 : 1, clear = (s, w, m) => { if (!on12(s, w) || inWater(s, w) < 1 + m / 60 || green.d(s, w) < 1.9 + m / 60 || Math.hypot(s, w) < 46 + m || Math.abs(w) < (s > f0 - 60 && s < L ? fw(clamp(s, f0 + 30, f1)) + 20 + m : par === 3 ? 44 + m * 0.5 : 30 + m)) return false; return !B.some(b => b.d(s, w) < 1.6); };
  const edgeOf = s => half((s - sm) / hs, s) - 9; if (dens) for (let i = 0; i < (hi ? 430 : 230) * dens * (desert ? 0.62 : 1) * L / 620; i++) { const s = rnd(sA + 14, sB - 12), side = R() < 0.5 ? -1 : 1, e = edgeOf(s), w = side * lerp(66, e, Math.pow(R(), side > 0 ? 0.5 : 0.62)); if (side > 0 && !desert && R() < 0.35 || arena && Math.abs(w) < 158 || !clear(s, w, 14) || hill(s, w + 300, 70) < -0.16) continue; spot.push([s, w]); }
  spot.forEach(q => { let u = R(), k = kinds[0]; for (const n of kinds) { if (u < C.trees[n]) { k = n; break; } u -= C.trees[n]; } const p = at(q[0], q[1]), h0 = y(q[0], q[1]) - 0.6, z = { x: p.x, z: -p.y, y: h0 }; plants[k].push(Object.assign(z, k === "oak" ? { h: rnd(36, 58), w: rnd(0.9, 1.15), c: K.mixHex(PAL.leaf, PAL.leaf2, R()) } : k === "pine" ? { h: rnd(48, 78), w: rnd(0.75, 1), c: K.mixHex(PAL.pine, "#2F6B50", R()) } : k === "palm" ? { h: rnd(44, 66), w: 0.78, c: K.mixHex(PAL.palm, PAL.leaf2, R()) } : k === "cactus" ? { h: rnd(17, 30), w: 1, c: K.mixHex("#4E7A4C", "#5F8752", R()) } : { h: rnd(6, 12), w: rnd(1, 1.5), c: C.lava ? K.mixHex("#6A7A4A", "#8A8A58", R()) : K.mixHex(PAL.scrub, "#7C8A5A", R()) })); });
  if (links || C.coast || C.cliff) for (let i = 0; i < 120; i++) { const s = rnd(sA + 12, sB - 12), w = (R() < 0.5 ? -1 : 1) * rnd(78, edgeOf(s)); if (clear(s, w, 8)) { const p = at(s, w); plants.bush.push({ x: p.x, z: -p.y, y: y(s, w) - 0.5, h: rnd(5, 9), c: links ? K.mixHex("#6B7440", "#8C8648", R()) : K.mixHex("#5F7048", "#7C8056", R()) }); } }
  const flowers = []; if (C.azalea) for (let i = 0; i < 90; i++) { const t = rnd(-1.15, 1.15), r = rnd(88, 112), s = L + Math.cos(t) * r, w = Math.sin(t) * r; if (inWater(s, w) > 1.15 && on12(s, w)) { const p = at(s, w); flowers.push({ x: p.x, z: -p.y, y: y(s, w) - 0.5, h: rnd(6, 10), c: ["#E8559A", "#F08ABF", "#D83A7E", "#F4F0F4"][(R() * 4) | 0] }); } }

  /* the ground, painted */
  const wx = x1 - x0, wy = y1 - y0, big = hi ? 4096 : 2048, kk = Math.min(big / wx, big / wy, hi ? 4.4 : 2.6), CW = Math.round(wx * kk / 4) * 4, CH = Math.round(wy * kk / 4) * 4, [c, x] = K.cv(CW, CH), S = () => x.setTransform(CW / wx, 0, 0, -CH / wy, -x0 * CW / wx, y1 * CH / wy); S();
  const TONE = desert ? { a: "#8F7656", b: "#A0855F", cut: "#2B6A45", f1: PAL.turf, f2: PAL.turf2 } : links ? { a: "#5E6A3E", b: "#75784A", cut: "#4A6E40", f1: "#3E7144", f2: "#4A7D4C" } : { a: "#1F4B33", b: "#27573B", cut: "#28603F", f1: PAL.turf, f2: PAL.turf2 };
  const trace = (a, map) => { x.beginPath(); a.forEach((q, i) => { const p = map === false ? q : at(q[0], q[1]); i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y); }); x.closePath(); }, soft = (p, r, col, al) => { const g = x.createRadialGradient(p.x, p.y, 0, p.x, p.y, r); g.addColorStop(0, col.replace("$", al)); g.addColorStop(1, col.replace("$", 0)); x.fillStyle = g; x.fillRect(p.x - r, p.y - r, r * 2, r * 2); };
  x.fillStyle = TONE.a; x.fillRect(x0 - 5, y0 - 5, wx + 10, wy + 10); for (let i = 0; i < 520; i++) { const p = V2(rnd(x0, x1), rnd(y0, y1)); soft(p, rnd(10, 46), R() < 0.55 ? hexA(TONE.b) : "rgba(6,18,12,$)", rnd(0.1, 0.34)); }
  if (links) for (let i = 0; i < 260; i++) soft(V2(rnd(x0, x1), rnd(y0, y1)), rnd(8, 30), "rgba(196,178,110,$)", rnd(0.08, 0.26));
  const strip = (w0, a, b, col, f) => { const l = [], r = []; for (let i = 0; i <= 80; i++) { const s = lerp(a, b, i / 80), h = w0(s); if (h <= 0.2) continue; const m = f ? 5 * Math.sin(s * 0.011) : 0; l.push([s, m - h]); r.push([s, m + h]); } trace(l.concat(r.reverse())); x.fillStyle = col; }, cut0 = s => fw(clamp(s, f0 + 18, f1)) + 15;
  if (f0 < 1e6) { strip(s => cut0(s) * smooth(f0 - 46, f0 + 20, s), f0 - 44, L + 10, TONE.cut, 1); x.fill(); strip(fw, f0, f1 + 20, TONE.f2, 1); x.fill(); x.save(); strip(fw, f0, f1 + 20, TONE.f2, 1); x.clip(); const bw = 15; for (let q = 0; q < 2; q++) for (let i = -30; i < (L + 200) / bw; i++) if (i % 2) { x.beginPath(); [[i * bw, -90], [i * bw + bw, -90], [i * bw + bw + (q ? -120 : 120), 90], [i * bw + (q ? -120 : 120), 90]].forEach((v, k) => { const p = at(v[0], v[1]); k ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y); }); x.closePath(); x.fillStyle = links ? "rgba(20,50,24,.2)" : "rgba(8,56,32,.27)"; x.fill(); } x.restore(); }
  if (desert || par === 3) { trace([[-46, -27], [44, -27], [44, 27], [-46, 27]]); x.fillStyle = TONE.cut; x.fill(); } if (desert) { trace(green.pts(1.85)); x.fillStyle = TONE.cut; x.fill(); }
  trace([[-33, -18], [29, -18], [29, 18], [-33, 18]]); x.fillStyle = TONE.f2; x.fill(); x.save(); x.clip(); x.fillStyle = "rgba(8,56,32,.3)"; for (let i = -6; i < 8; i++) if (i % 2) { trace([[-40, i * 5], [40, i * 5], [40, i * 5 + 5], [-40, i * 5 + 5]]); x.fillStyle = "rgba(8,56,32,.3)"; x.fill(); } x.restore();
  /* under the trees: needles or shade */
  Object.keys(plants).forEach(k => plants[k].forEach(p => { if (k === "bush" || k === "cactus") { soft(V2(p.x, -p.z), 7, "rgba(6,12,10,$)", 0.4); return; } if (k === "pine" && !C.few) soft(V2(p.x, -p.z), 24, "rgba(142,98,64,$)", 0.42); soft(V2(p.x, -p.z), k === "palm" ? 11 : 20, "rgba(4,14,10,$)", 0.5); }));
  if (C.lava) for (let i = 0; i < 240; i++) { const s = rnd(sA, sB), w = rnd(-185, 185); if (clear(s, w, 0)) soft(at(s, w), rnd(10, 26), "rgba(28,24,26,$)", rnd(0.3, 0.75)); }
  /* the cart path */
  if (!links && !C.cliff) { const g = wet === "right" ? -1 : 1, q = []; for (let s = -70; s <= L + 92; s += 7) q.push([s, g * (92 + 9 * Math.sin(s * 0.018) - 40 * (1 - smooth(-60, 60, s)))]); [["rgba(8,16,12,.4)", 10.5], ["#A39E90", 7.2]].forEach(z => { x.beginPath(); let on = 0; q.forEach(v => { if (inWater(v[0], v[1]) < 1.25 || B.some(b => b.d(v[0], v[1]) < 1.3)) { on = 0; return; } const p = at(v[0], v[1]); on ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y); on = 1; }); x.lineWidth = z[1]; x.strokeStyle = z[0]; x.lineJoin = x.lineCap = "round"; x.stroke(); }); }
  if (has(C.road)) { x.beginPath(); [-150, 150].forEach((w, i) => { const p = at(L + 74, w); i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y); }); x.lineWidth = 17; x.strokeStyle = "#7F8794"; x.stroke(); }
  /* shoreline */
  { const im = hi ? 2.6 : 4; for (let s = sA; s <= sB; s += im) for (let w = -wide * 1.06; w <= wide * 1.06; w += im) { const d = inWater(s, w); if (d < 1.24) { const p = at(s, w), q = smooth(1.24, 1.12, d), n = 0.82 + 0.5 * (hill(p.x, p.y, 9) + 0.5) * 0.6, c3 = d < 1.03 ? [30, 52, 64] : C.cliff ? [128 * n, 110 * n, 88 * n] : sea || desert ? [184 * n, 166 * n, 128 * n] : [58 * n, 72 * n, 54 * n]; x.fillStyle = "rgba(" + (c3[0] | 0) + "," + (c3[1] | 0) + "," + (c3[2] | 0) + "," + (d < 1.03 ? 1 : (sea || desert ? 0.95 : 0.6) * q).toFixed(2) + ")"; x.beginPath(); x.arc(p.x, p.y, im * 0.95, 0, 7); x.fill(); } } }
  /* green, collar and sand */
  trace(green.pts(island ? 1.24 : 1.3)); x.fillStyle = TONE.f2; x.fill(); trace(green.pts(1.02)); x.fillStyle = "#2F8252"; x.fill(); trace(green.pts(0.97)); x.fillStyle = links ? "#5C9A58" : "#46A06A"; x.fill(); x.save(); x.clip(); for (let i = -14; i < 14; i++) if (i % 2) { trace([[L - 90, i * 7], [L + 90, i * 7 + 40], [L + 90, i * 7 + 47], [L - 90, i * 7 + 7]]); x.fillStyle = "rgba(255,255,255,.075)"; x.fill(); } x.restore();
  B.forEach(b => { trace(b.pts(1.24)); x.fillStyle = links ? "#3C5E34" : "#1E5236"; x.globalAlpha = 0.75; x.fill(); x.globalAlpha = 1; trace(b.pts(1.02)); x.fillStyle = "#B49E72"; x.fill(); trace(b.pts(0.96)); x.fillStyle = PAL.sand; x.fill(); x.save(); x.clip(); x.lineWidth = 0.5; x.strokeStyle = "rgba(120,98,62,.28)"; for (let k = 0.2; k < 1; k += 0.1) { trace(b.pts(k)); x.stroke(); } x.restore(); });
  x.setTransform(1, 0, 0, 1, 0, 0); K.grain(x, CW, CH, 0.3, hi ? 2 : 1); K.grain(x, CW, CH, 0.22, 11);
  const geo = new T.BufferGeometry(); geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals(); const gm = new T.Mesh(geo, K.std("#ffffff", { map: K.tex(c), roughness: 0.96, envMapIntensity: 0.25 })); gm.receiveShadow = true; gm.castShadow = true; grp.add(gm);
  /* the cut edge of the slab, and the base it sits on */
  const ol = rim.map(i => pts[i]), on = outward(ol, true, V2((x0 + x1) / 2, (y0 + y1) / 2)), LP = rim.concat([rim[0]]), top = [], sub = [], bot = [], wetRim = []; LP.forEach((i, k) => { const p = pts[i], q = on[k % rim.length], w = ys[i] < WY - 0.4; wetRim.push(w); top.push(V3(p.x, w ? WY : ys[i], -p.y)); sub.push(V3(p.x + q.x * 0.6, (w ? WY : ys[i]) - 2.6, -(p.y + q.y * 0.6))); bot.push(V3(p.x + q.x * 1.4, -20, -(p.y + q.y * 1.4))); });
  /* layers of soil and stone, as in a cut bank */
  const strata = K.pattern(512, 128, (x2, w, h) => {
    const Q = rng(31); x2.fillStyle = "#c4c4c4"; x2.fillRect(0, 0, w, h); const wave = (y, a, p) => { x2.beginPath(); for (let i = 0; i <= 64; i++) { const u = i / 64, v = y + a * Math.sin(u * 6.2832 * p) + a * 0.5 * Math.sin(u * 6.2832 * (p + 3) + y); i ? x2.lineTo(u * w, v) : x2.moveTo(0, v); } };
    for (let j = 0; j < 15; j++) { wave(j * 9 + Q() * 5, 1.5 + Q() * 2, 1 + (j % 3)); x2.lineWidth = 2 + Q() * 6; x2.strokeStyle = Q() < 0.5 ? "rgba(0,0,0," + (0.08 + Q() * 0.2).toFixed(2) + ")" : "rgba(255,255,255," + (0.08 + Q() * 0.22).toFixed(2) + ")"; x2.stroke(); }
    for (let i = 0; i < 150; i++) { x2.fillStyle = Q() < 0.6 ? "rgba(255,255,255," + (0.1 + Q() * 0.3).toFixed(2) + ")" : "rgba(0,0,0," + (0.1 + Q() * 0.25).toFixed(2) + ")"; x2.beginPath(); x2.ellipse(Q() * w, Q() * h, 1.5 + Q() * 4, 1 + Q() * 2.2, Q() * 0.6 - 0.3, 0, 7); x2.fill(); } K.grain(x2, w, h, 0.5, 1);
  });
  const cG = K.lin(TONE.a), cS = K.lin(desert ? "#8E7256" : "#665446"), cD = K.lin(desert ? "#4A3F38" : "#3A3530"), cW = K.lin("#1E5674"), cW2 = K.lin("#12384E"); grp.add(K.strip([top, sub, sub.map(p => V3(p.x, p.y - 0.6, p.z)), bot], K.std("#ffffff", { map: strata, vertexColors: true, side: DS, roughness: 0.9 }), { weld: true, uv: (r, i, p, run) => [run / 170, (p.y + 20) / 40], color: (r, i) => wetRim[i] ? (r < 1 ? cW : cW2) : r < 2 ? cG : r < 3 ? cS : cD }));
  const po = resample(ol, 200, true); env.tableY = -33; plinth(T, K, grp, po, { nrm: outward(po, true, V2((x0 + x1) / 2, (y0 + y1) / 2)), y: -20, depth: 12, night: false });
  /* water, inside the slab only */
  if (W.length || sea) {
    const cells = [], ix = [], uvw = [], wc = [], seen = {}, nv = NV + 1, cSh = K.lin(sea ? "#2E8C98" : "#2B7478"), cDp = K.lin(sea ? "#10465F" : "#113E50"); let n = 0; const vid = i => { if (seen[i] == null) { seen[i] = n++; { const t = smooth(0.4, 7, WY - ys[i]), q = cSh.clone().lerp(cDp, t); wc.push(q.r, q.g, q.b); } cells.push(pts[i].x, WY, -pts[i].y); uvw.push(pts[i].x / 95, pts[i].y / 95); } return seen[i]; };
    for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const a = i * nv + j, q = [a, a + 1, a + nv, a + nv + 1]; if (q.some(k => ys[k] < WY)) ix.push(vid(q[0]), vid(q[1]), vid(q[2]), vid(q[1]), vid(q[3]), vid(q[2])); }
    const m = water(ctx, [V2(0, 0), V2(1, 0), V2(0, 1)], WY, { color: "#ffffff", rough: sea ? 0.34 : 0.2 }), wg = new T.BufferGeometry(); wg.setAttribute("position", new T.Float32BufferAttribute(cells, 3)); wg.setAttribute("uv", new T.Float32BufferAttribute(uvw, 2)); wg.setAttribute("color", new T.Float32BufferAttribute(wc, 3)); wg.setIndex(ix); wg.computeVertexNormals(); m.material.vertexColors = true; m.material.needsUpdate = true; m.geometry.dispose(); m.geometry = wg; m.position.y = 0;
    if (sea || desert || C.rock || C.cliff) { const rk = []; for (let i = 0; i < 2600 && rk.length < (sea ? 190 : 80); i++) { const s = rnd(sA + 8, sB - 8), w = rnd(-wide + 14, wide - 14), d = inWater(s, w); if (d > 0.92 && d < 1.18 && green.d(s, w) > 1.3 && on5(s, w)) { const p = at(s, w), z = rnd(2.4, sea ? 8 : 5); rk.push({ x: p.x, y: Math.max(y(s, w), WY) + z * 0.1, z: -p.y, s: [z, z * 0.75, z * rnd(0.8, 1.3)], ry: R() * 6, rx: R(), c: K.mixHex(sea ? "#6E6A66" : "#8A7A68", "#4E4E56", R()) }); } } grp.add(K.many(new T.DodecahedronGeometry(1, 0), K.std("#ffffff"), rk)); }
  }
  if (island) { const A = [], D = [], e = green.pts(1.33, 96); e.push(e[0]); e.forEach(q => { const p = P3(q[0], q[1], gH + 0.4); A.push(p); D.push(V3(p.x, WY - 1, p.z)); }); if (!C.neck) { grp.add(K.strip([A, D], K.std("#ffffff", { map: K.pattern(256, 64, (x2, w, h) => { x2.fillStyle = "#7A5F48"; x2.fillRect(0, 0, w, h); for (let i = 0; i < 16; i++) { x2.fillStyle = i % 2 ? "rgba(0,0,0,.22)" : "rgba(255,255,255,.07)"; x2.fillRect(i * 16, 0, 15, h); } x2.fillStyle = "rgba(255,255,255,.2)"; x2.fillRect(0, 0, w, 6); }), side: DS }), { cast: true, uScale: 60 })); const a = at(L + 44, 34), b = at(L + 101, 62), m = a.clone().add(b).multiplyScalar(0.5); parts.box(a.distanceTo(b), 1, 8, m.x, gH * 0.6, -m.y, Math.atan2(b.y - a.y, b.x - a.x), "#A08468"); } }
  Object.keys(plants).forEach(k => trees(T, K, grp, k, plants[k], true)); if (flowers.length) trees(T, K, grp, "bush", flowers);
  if (C.lava) { const rk = []; for (let i = 0; i < 260; i++) { const s = rnd(sA + 8, sB - 8), w = rnd(-172, 172); if (!clear(s, w, 4)) continue; const p = at(s, w), z = rnd(3, 10); rk.push({ x: p.x, y: y(s, w) + z * 0.15, z: -p.y, s: [z, z * 0.6, z * 1.2], ry: R() * 6, rx: R(), c: K.mixHex("#2A2628", "#4A4042", R()) }); } grp.add(K.many(new T.DodecahedronGeometry(1, 0), K.std("#ffffff"), rk)); }

  /* landmarks */
  if (has(C.lighthouse)) { const s = L + 82, w = -44, p = at(s, w), h = y(s, w); for (let i = 0; i < 7; i++) parts.cyl(9.4 - i * 0.62, 8.8 - i * 0.62, 11, p.x, h + 5.5 + i * 11, -p.y, i % 2 ? "#F4F7FB" : "#C8303C", 16); parts.cyl(8.4, 8.4, 1.6, p.x, h + 78, -p.y, "#1E2532", 16).cyl(4, 4, 7, p.x, h + 82, -p.y, "#FFE3A0", 12).cyl(5.4, 0.4, 5.5, p.x, h + 88, -p.y, "#C8303C", 16); }
  if (has(C.bridge)) { const s = L - 122, w = -74; let a = null; for (let i = 0; i <= 12; i++) { const f = i / 12, q = P3(s - 58 + 116 * f, w, 0); q.y = 3.4 + 7.5 * Math.sin(f * Math.PI); if (a) { const m = a.clone().add(q).multiplyScalar(0.5), d = q.clone().sub(a); parts.box(d.length() + 0.6, 2.4, 11, m.x, m.y, m.z, Math.atan2(-d.z, d.x), "#A79C8A", 0, Math.asin(d.y / d.length())); [5, -5].forEach(z => parts.box(d.length() + 0.6, 2, 1.2, m.x + Math.sin(Math.atan2(-d.z, d.x)) * z, m.y + 2, m.z + Math.cos(Math.atan2(-d.z, d.x)) * z, Math.atan2(-d.z, d.x), "#BDB3A2", 0, Math.asin(d.y / d.length()))); } a = q; } }
  if (has(C.road)) { const a = at(L + 90, -78), b = at(L + 90, 78), m = a.clone().add(b).multiplyScalar(0.5), ry = Math.atan2(b.y - a.y, b.x - a.x); parts.box(a.distanceTo(b), 7, 2.4, m.x, y(L + 90, 0) + 3, -m.y, ry, "#8C8A84"); [[L * 0.3, 88], [L * 0.36, 90], [L * 0.42, 92]].forEach(q => { const p = at(q[0], q[1]), g = y(q[0], q[1]); parts.box(24, 16, 40, p.x, g + 7, -p.y, -head(q[0]), "#23292F").box(26, 2, 42, p.x, g + 16, -p.y, -head(q[0]), "#3A424C"); }); }

  /* the crowd: ropes down both sides, a ring behind the green, and stands */
  ctx.home = ["#EEF2F8", "#7FB9D6"]; const hue = [["#EEF2F8", "#D8DEE8"], ["#2F6FB8", "#EEF2F8"], ["#C8404A", "#EEF2F8"], ["#3C8A5C", "#EEF2F8"], ["#E8C24A", "#2A3344"], ["#2A3344", "#8FA2BE"], ["#E88AA8", "#EEF2F8"]]; ctx.team = () => hue[(R() * hue.length) | 0]; ctx.share = 0.8;
  const fan = (s, w) => { if (!on5(s, w) || inWater(s, w) < 1.12 || green.d(s, w) < 1.38 || B.some(b => b.d(s, w) < 1.35) || Math.abs(w) > edgeOf(s) + 4) return; const p = at(s, w); ctx.crowd.add(p.x, y(s, w) + 2.5, -p.y, ctx.team(), 0.95, 0.8); };
  if (!arena) { const dens2 = hi ? 1 : 0.55; for (let s = 24; s < L - 30; s += 2.6 / dens2) [-1, 1].forEach(g => { if (R() < (g > 0 ? 0.5 : 0.72)) fan(s + rnd(-2, 2), g * (Math.max(par === 3 ? 48 : 56, fw(clamp(s, f0 + 30, f1)) + 17) + 7 * R() * R() * 3)); }); for (let i = 0; i < 620 * dens2; i++) { const t = rnd(-1.9, 1.9), r = 1.62 + R() * R() * 0.7; fan(L + Math.cos(t) * r * green.a, Math.sin(t) * r * green.b); } for (let i = 0; i < 70; i++) { const t = rnd(1.7, 4.6); fan(Math.cos(t) * rnd(46, 60), Math.sin(t) * rnd(34, 46)); } }
  const seats = K.std("#ffffff", { map: seatPaint(T, K, "#2E5A48"), side: DS, roughness: 0.85 }), conc = K.std(PAL.concrete, { side: DS }), fp = facadePaint(T, K, false, { hex: "#33564A" }), fm = K.std("#ffffff", { map: fp.map, side: DS });
  const stand = (path, closed, d, h, ctr) => { const q = outward(path, closed, ctr), n = path.length, hb = path.map((p, i) => Math.max(...[0, d * 0.5, d].map(o => { const v = V2(p.x + q[i].x * o, p.y + q[i].y * o); let b = 0, bd = 1e9; for (let k = 0; k < pts.length; k += 5) { const e = (pts[k].x - v.x) ** 2 + (pts[k].y - v.y) ** 2; if (e < bd) { bd = e; b = k; } } return ys[b]; })) + 1.5), base = Math.max(...hb), rr = (f, g) => { const o = []; for (let i = 0; i < n + (closed ? 1 : 0); i++) { const k = i % n; o.push(V3(path[k].x + q[k].x * f, g, -(path[k].y + q[k].y * f))); } return o; };
    deck(ctx, { path, nrm: q, closed, a: () => 0, ya: () => base + 5, b: () => d, yb: () => base + 5 + h, mat: seats, sect: 34, step: hi ? 1.95 : 3, k: 0.98, voms: d > 40 ? 8 : 0 }); const o = { cast: true, weld: closed }; grp.add(K.strip([rr(0, base + 5), rr(0, base - 9)], K.std("#1F4A3A", { side: DS }), o), K.strip([rr(d, base + 5 + h), rr(d + 3, base + 8 + h)], conc, o), K.strip([rr(d + 3, base + 8 + h), rr(d + 3, base - 12)], fm, Object.assign({ uv: (r, i, p, run) => [run / 64, (p.y - base + 12) / 96] }, o))); if (!closed) [0, n - 1].forEach(i => endcap(ctx, path[i], q[i], [[0, base - 9], [0, base + 5], [d, base + 5 + h], [d + 3, base + 8 + h], [d + 3, base - 12]], K.std("#2A4A40", { side: DS }))); return base + h; };
  let high = 0; if (arena) { const loop = []; for (let i = 0; i < 88; i++) { const t = i / 88 * Math.PI * 2, e = v => Math.sign(v) * Math.pow(Math.abs(v), 0.55); loop.push(at(L * 0.5 + e(Math.cos(t)) * (L * 0.5 + 66), e(Math.sin(t)) * 84)); } high = stand(resample(loop, hi ? 120 : 84, true), true, 50, 29, at(L / 2, 0)); }
  else if (hole.n >= 15 && !links && !C.azalea && !C.cliff && !has(C.lighthouse)) { const a = []; for (let i = 0; i <= 18; i++) { const t = lerp(-0.62, 0.62, i / 18), s = L + Math.cos(t) * 98, w = Math.sin(t) * 112; a.push([s, w]); } if (a.every(q => inWater(q[0], q[1]) > 1.05 && on5(q[0] + 26, q[1] * 1.2))) high = stand(resample(a.map(q => at(q[0], q[1])), 26, false), false, 25, 15, at(L - 40, 0)); }

  /* players, caddies, tee markers, the pin */
  const men = [], cad = [], put = (l, s, w, tx, ty, col, h) => { const p = at(s, w), q = at(tx, ty); l.push({ x: p.x, z: -p.y, y: y(s, w), ry: Math.atan2(q.x - p.x, -(q.y - p.y)), c: col, h: h || 9.4 }); }; put(men, 6, -3, L, 0, "#F4F7FB"); put(cad, -6, -9, L, 0, "#2E8B5A"); put(men, -12, 8, 40, 0, "#2F6FB8"); put(cad, -14, 13, 40, 0, "#2E8B5A"); put(men, L - 20, 17, pin[0], pin[1], "#C8404A"); put(cad, pin[0] + 5, pin[1] + 5, pin[0], pin[1], "#2E8B5A"); put(men, L + 14, 26, pin[0], pin[1], "#2A3344"); people(T, K, grp, men, { cap: true, pants: "#3A465C" }); people(T, K, grp, cad, { cap: true, pants: "#EEF2F8" });
  [-9, 9].forEach(w => { const p = at(16, w); parts.add(new T.SphereGeometry(1.4, 12, 8), K.at(p.x, teeH + 1, -p.y, 1, 1, 1), "#22C3DE"); });
  const pp = at(pin[0], pin[1]), ph = y(pin[0], pin[1]), PH = 27; parts.cyl(0.42, 0.42, PH, pp.x, ph + PH / 2, -pp.y, "#F4F7FB", 8); { const cup = new T.Mesh(new T.CircleGeometry(1.6, 18), K.bas("#0C121C")); cup.rotation.x = -Math.PI / 2; cup.position.set(pp.x, ph + 0.35, -pp.y); grp.add(cup); }
  const flag = makeFlag(T, K, { w: 14, h: 9, color: PAL.cyan, mph: rd.wind || 0 }); flag.group.position.set(pp.x, ph + PH, -pp.y); flag.group.rotation.y = -Math.PI / 4 - (turn ? turn * 0.4 : 0); grp.add(flag.group); anims.push((dt, t) => flag.update(t));
  const ring = new T.Mesh(new T.RingGeometry(0.86, 1, 56), K.bas(PAL.cyan2, { transparent: true, opacity: 0.75, depthWrite: false })); ring.rotation.x = -Math.PI / 2; ring.position.set(pp.x, ph + 0.7, -pp.y); ring.scale.setScalar(8); ring.renderOrder = 3; grp.add(ring);

  /* the shots: each one drawn as a tracer, with the ball in the air */
  const legs = par === 3 ? [[8, 0, pin[0] - 7, pin[1] + 4, 0.27]] : par === 4 ? [[8, 0, L * 0.6, 4, 0.2], [L * 0.6, 4, pin[0] - 6, pin[1] + 4, 0.24]] : [[8, 0, L * 0.48, 4, 0.2], [L * 0.48, 4, L * 0.78, -4, 0.2], [L * 0.78, -4, pin[0] - 6, pin[1] + 4, 0.3]], arcs = [];
  const tr = K.pattern(512, 32, (x2, w, h) => { const im = x2.createImageData(w, h), D = im.data; for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) { const v = Math.abs((j + 0.5) / h - 0.5) * 2, k = (j * w + i) * 4; D[k] = D[k + 1] = D[k + 2] = 255; D[k + 3] = 255 * Math.exp(-v * v * 5) * (0.5 + 0.5 * Math.pow(i / w, 1.4)); } x2.putImageData(im, 0, 0); }, { repeat: undefined });
  legs.forEach(q => { const a = P3(q[0], q[1], y(q[0], q[1]) + 2.4), b = P3(q[2], q[3], y(q[2], q[3]) + 1), len = Math.hypot(b.x - a.x, b.z - a.z), H = len * q[4], N = 60, P = []; for (let i = 0; i <= N; i++) { const t = i / N; P.push(V3(lerp(a.x, b.x, t), lerp(a.y, b.y, t) + H * 4 * Math.pow(t, 1.12) * (1 - Math.pow(t, 1.12)), lerp(a.z, b.z, t))); }
    const g = new T.BufferGeometry(), p2 = [], u2 = [], i2 = []; P.forEach((p, i) => { [-1, 1].forEach(z => { p2.push(p.x, p.y + z * L * 0.0036, p.z); u2.push(i / N, z * 0.5 + 0.5); }); if (i < N) { const k = i * 2; i2.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } }); g.setAttribute("position", new T.Float32BufferAttribute(p2, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(u2, 2)); g.setIndex(i2); const m = new T.Mesh(g, new T.MeshBasicMaterial({ map: tr, transparent: true, depthWrite: false, side: DS, toneMapped: false, fog: false, blending: T.AdditiveBlending, opacity: 0.85 })); m.renderOrder = 8; m.userData.noFit = true; grp.add(m); arcs.push({ P, N, m, H }); });
  const ball = new T.Mesh(new T.SphereGeometry(1.7, 14, 10), new T.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false })), halo = K.glow(20, "#DFF6FF", 0.85), hit = new T.Mesh(new T.RingGeometry(0.8, 1, 40), K.bas("#ffffff", { transparent: true, opacity: 0, depthWrite: false })); hit.rotation.x = -Math.PI / 2; hit.renderOrder = 4; grp.add(ball, halo, hit);
  const fly = 2.5, rest = 1.3, cyc = legs.length * (fly + 0.5) + rest; const shoot = t => { const q = t % cyc, k = Math.min(legs.length - 1, Math.floor(q / (fly + 0.5))), f = clamp((q - k * (fly + 0.5)) / fly, 0, 1), out = q > legs.length * (fly + 0.5); arcs.forEach((a, i) => { const n = i < k || out ? a.N : i > k ? 0 : Math.floor(f * a.N); a.m.geometry.setDrawRange(0, n * 6); a.m.material.opacity = 0.85 * (out ? 1 - smooth(0.3, 1.1, q - legs.length * (fly + 0.5)) : 1); }); const A = arcs[k].P, i = Math.min(A.length - 2, Math.floor(f * (A.length - 1))), u = f * (A.length - 1) - i; ball.position.copy(A[i]).lerp(A[i + 1], u); halo.position.copy(ball.position); const e = A[A.length - 1], z = clamp((q - k * (fly + 0.5) - fly) / 0.5, 0, 1); hit.position.set(e.x, e.y + 0.4, e.z); hit.scale.setScalar(2 + z * 15); hit.material.opacity = z > 0 && z < 1 ? 0.8 * (1 - z) : 0; };
  if (RM.matches) { arcs.forEach(a => { a.m.material.opacity = 0.6; }); ball.position.copy(arcs[arcs.length - 1].P[60]); halo.position.copy(ball.position); } else { shoot(0.01); anims.push((dt, t) => shoot(t)); }

  /* how far to the green, like the sprinkler heads; and the hole's card over the tee */
  if (par > 3) [100, 200, 300].forEach(v => { if (v * 3 > feet - 240) return; const s = L * (1 - v * 3 / feet), g = K.tag(String(v), 15, { px: 56, bg: "rgba(24,29,39,.72)", border: "rgba(190,204,226,.45)" }); g.position.copy(P3(s, 0, y(s, 0) + 13)); grp.add(g); });
  const card = K.tag("No. " + (hole.n || "") + " · Par " + par + " · " + yds + " yds", clamp(L * 0.034, 15, 25), { px: 60, weight: 600 }), cp = P3(-14, 0, teeH + (arena ? 74 : 46)); card.position.copy(cp); grp.add(card);
  const ctr = V3((x0 + x1) / 2, 0, -(y0 + y1) / 2), fit = []; po.forEach((p, i) => { if (i % 5 === 0) fit.push(V3(p.x, -24, -p.y)); }); fit.push(V3(cp.x, cp.y + 14, cp.z + 60), V3(cp.x, cp.y + 14, cp.z - 60), V3(cp.x + 60, cp.y + 14, cp.z), P3(L, 0, Math.max(72, high + 20))); arcs.forEach(a => { fit.push(a.P[30]); });
  let tall = 0; ["oak", "pine", "palm"].forEach(k => plants[k].forEach(p => { if (p.y + p.h > tall) tall = p.y + p.h; })); [0.25, 0.75].forEach(f => fit.push(P3(L * f, -150, tall * 0.86), P3(L * f, 150, tall * 0.8)));
  return { fit, center: ctr, S: Math.max(x1 - x0, y1 - y0) / 2 + 60, cam: { target: ctr.clone(), el: par === 3 ? 0.64 : 0.76, theta: 0.2, wide: Math.PI / 2 + (dl ? dl * -0.12 : 0), sway: 0.26, crop: 0.9, tall: 0.93 }, dir: null, person: 3.6, box: { x0, x1, y0: 0, y1: 210, z0: -y1, z1: -y0 } };
}
function hexA(h) { return "rgba(" + parseInt(h.slice(1, 3), 16) + "," + parseInt(h.slice(3, 5), 16) + "," + parseInt(h.slice(5, 7), 16) + ",$)"; }

/* ================================================================ camera + controls */
const SWAY = 0.42;
function orbit(canvas, cam, o) {
  let theta = o.theta || 0, el = o.el, dist = o.dist || 800; const now = { theta, el, dist };
  const target = o.target.clone(), home = { theta, el, dist }, ptr = new Map(); let pinch = 0, idle = 0, dirty = true;
  function place() { const e = now.el, t = now.theta, d = now.dist; cam.position.set(target.x + Math.sin(t) * Math.cos(e) * d, target.y + Math.sin(e) * d, target.z + Math.cos(t) * Math.cos(e) * d); cam.lookAt(target); }
  let base = dist, swayOn = false, swayBase = 0, ph = 0;
  const clampAll = () => { el = clamp(el, o.minEl || 0.16, o.maxEl || 1.35); dist = clamp(dist, base * 0.36, base * 1.6); };
  const spread = () => { const p = [...ptr.values()]; return Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y); };
  function down(e) { ptr.set(e.pointerId, { x: e.clientX, y: e.clientY }); try { canvas.setPointerCapture(e.pointerId); } catch (x) {} idle = 0; if (ptr.size === 2) pinch = spread(); }
  function move(e) {
    if (!ptr.has(e.pointerId)) return;
    const prev = ptr.get(e.pointerId), cur = { x: e.clientX, y: e.clientY }; ptr.set(e.pointerId, cur); idle = 0; dirty = true;
    if (ptr.size === 1) { theta -= (cur.x - prev.x) * 0.0065; el += (cur.y - prev.y) * 0.0042; }
    else if (ptr.size === 2) { const s = spread(); if (pinch > 0) dist *= pinch / s; pinch = s; }
    clampAll();
  }
  function up(e) { ptr.delete(e.pointerId); pinch = ptr.size === 2 ? spread() : 0; }
  function wheel(e) { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); dist *= Math.exp(e.deltaY * 0.0025); clampAll(); idle = 0; dirty = true; }
  function dbl() { theta = home.theta + Math.round((theta - home.theta) / (Math.PI * 2)) * Math.PI * 2; el = home.el; dist = home.dist; dirty = true; idle = 0; }
  canvas.addEventListener("pointerdown", down); canvas.addEventListener("pointermove", move); canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("wheel", wheel, { passive: false }); canvas.addEventListener("dblclick", dbl);
  return {
    place,
    /* the view glides to where it was asked to go */
    glide(dt) { const k = dt == null ? 1 : 1 - Math.exp(-dt * 9), a = now.theta, b = now.el, c = now.dist; now.theta += (theta - now.theta) * k; now.el += (el - now.el) * k; now.dist += (dist - now.dist) * k; if (Math.abs(now.theta - a) + Math.abs(now.el - b) + Math.abs(now.dist - c) / base > 1e-5) dirty = true; },
    open(d, e) { now.dist = dist * d; now.el = el + e; },
    rebase(b) { if (!(b > 0)) return; dist *= b / base; now.dist *= b / base; home.dist = b; base = b; dirty = true; },
    set(th, e, d) { if (isN(th)) theta = th; if (isN(e)) el = e; if (isN(d)) dist = d; now.theta = theta; now.el = el; now.dist = dist; idle = -1e9; dirty = true; },
    /* when left alone, the view sways gently around wherever it was left */
    tick(dt) {
      idle += dt; if (ptr.size || idle <= 3) { swayOn = false; return; }
      if (!swayOn) { swayOn = true; swayBase = theta; ph = 0; }
      ph += dt; theta = swayBase + (o.sway == null ? SWAY : o.sway) * Math.sin(ph * 0.16) * smooth(0, 3, ph);
    },
    get dirty() { const d = dirty; dirty = false; return d; },
    dispose() {
      canvas.removeEventListener("pointerdown", down); canvas.removeEventListener("pointermove", move); canvas.removeEventListener("pointerup", up); canvas.removeEventListener("pointercancel", up);
      canvas.removeEventListener("wheel", wheel); canvas.removeEventListener("dblclick", dbl);
    }
  };
}

/* ================================================================ mount */
const BUILD = { nfl: buildFootball, cfb: buildFootball, mlb: buildMLB, nascar: buildNASCAR, pga: buildPGA };

function envFor(T, spec) {
  const g = spec.g || {}; let hour = null;
  if (spec.sport === "mlb") hour = isN(g.sortTime) ? Math.floor(g.sortTime / 100) + (g.sortTime % 100) / 60 : hourOf(g.time);
  else if (spec.sport === "nfl") { const m = /(\d{2}):(\d{2})$/.exec(String(g.sortTime || "")); hour = m ? +m[1] + (+m[2]) / 60 : hourOf(g.time); }
  else if (spec.sport === "cfb") hour = g.kickHour != null ? +g.kickHour : hourOf(g.time);
  else if (spec.sport === "nascar") hour = hourOf(g.time);
  const night = hour != null && hour >= 18.5 && spec.sport !== "pga", dome = !!g.dome, sky = String(g.sky || "");
  return { night, dome, lit: night || dome, overcast: !night && !dome && /overcast|cloud|rain|snow|fog|shower|storm/i.test(sky) && !/partly/i.test(sky), fog: /fog|marine|mist/i.test(sky),
    S: { mlb: 480, nfl: 420, cfb: 420, nascar: 750, pga: 700 }[spec.sport] || 500, center: new T.Vector3(0, 0, spec.sport === "mlb" ? -150 : 0), tableY: -16 };
}

/* Every different mix of features is a shader of its own, and each one holds up
   the first frame. So plain parts get what the painted ones have (a white
   picture, white vertices) and a venue needs three or four instead of a dozen. */
function alike(T, scene) {
  const white = new T.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1), one = new T.Color(1, 1, 1); white.encoding = T.sRGBEncoding; white.needsUpdate = true;
  scene.traverse(o => {
    const ms = o.isMesh ? [].concat(o.material) : []; if (!ms.some(m => m.isMeshStandardMaterial)) return;
    ms.forEach(m => { m.map = m.map || white; m.vertexColors = true; if (!o.isInstancedMesh && m.side !== T.DoubleSide) { m.side = T.DoubleSide; m.shadowSide = T.BackSide; } });
    if (!o.geometry.attributes.color) o.geometry.setAttribute("color", new T.BufferAttribute(new Float32Array(o.geometry.attributes.position.count * 3).fill(1), 3));
    if (o.isInstancedMesh && !o.instanceColor) for (let i = 0; i < o.count; i++) o.setColorAt(i, one);
  });
}
function mount(canvas, spec) {
  const T = window.THREE;
  if (!T || !canvas || !spec || !BUILD[spec.sport]) return null;
  const renderer = makeRenderer(T, canvas); if (!renderer) return null;
  /* a phone by its width, or a touch screen on its side; a laptop with a short window is not one */
  const phone = (window.innerWidth || 1000) < 700 || (window.innerHeight || 800) < 700 && !!window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
  const q = { hi: !phone && renderer.capabilities.isWebGL2 && renderer.capabilities.maxTextureSize >= 8192 && (navigator.hardwareConcurrency || 8) > 4, phone, dpr: Math.min(window.devicePixelRatio || 1, phone ? 2 : 1.75), aniso: Math.min(phone ? 4 : 16, renderer.capabilities.getMaxAnisotropy()), shadow: phone ? 1024 : 2048 };
  const K = kit(T, q), env = envFor(T, spec), g = spec.g || {}, grp = new T.Group(), R = rng(seedOf((g.home || "") + (g.track || "") + JSON.stringify((spec.event || {}).hole || "") + spec.sport));
  const kd = env.lit ? K.V3(0.1, 1, 0.16) : K.V3(-0.95, 1.35, 0.55); if (spec.sport === "nascar") { kd.x *= -1; kd.z *= -1; }
  const ctx = { T, K, grp, env, spec, R, anims: [], views: [], lamps: [], parts: K.bag(), crowd: crowdOf(T, K, env, R), home: ANY, away: ANY, team: () => ctx.home, keyDir: kd.normalize() };
  const v = BUILD[spec.sport](ctx);                 // the venue comes first: it decides how big the stage is
  if (v.S) env.S = v.S; if (v.center) env.center.copy(v.center);
  const st = makeStage(T, K, canvas, renderer, env), scene = st.scene, anims = ctx.anims; scene.add(grp);
  lampHeads(ctx); if (ctx.parts.count) grp.add(ctx.parts.mesh());
  const cm = ctx.crowd.mesh(v.person || 3.2, anims); if (cm) grp.add(cm);
  if (v.dir && v.flow) anims.push(windLines(T, K, scene, Object.assign({ dir: v.dir, mph: g.wind || 0, S: env.S }, v.flow)));
  if (!env.dome && (g.rain || 0) >= 40) {
    const b = v.box || { x0: env.center.x - env.S, x1: env.center.x + env.S, y0: 0, y1: env.S * 0.3, z0: env.center.z - env.S, z1: env.center.z + env.S };
    anims.push((g.wet === "snow" ? snowFall : rainFall)(T, K, scene, { pct: g.rain, dir: v.dir, mph: g.wind || 0, box: b, S: env.S }));
  }
  if (st.sweep) anims.push(dt => { st.sweep.rotation.z -= dt * 0.35; });
  if (K.sway) { K.sway.w.value = env.dome ? 0 : clamp((g.wind || 0) / 22, 0, 1.4); anims.push((dt, t) => { K.sway.t.value = t; }); }
  /* turn the opening view so the wind crosses the screen instead of running
     toward the camera, staying near the venue's natural angle */
  if (v.dir && v.cam.aim) {
    let best = v.cam.theta, bs = -1;
    for (let th = v.cam.aim[0]; th <= v.cam.aim[1] + 1e-6; th += 0.05) { const sc = Math.abs(v.dir.x * Math.cos(th) - v.dir.z * Math.sin(th)) - 0.1 * Math.abs(th - v.cam.theta); if (sc > bs) { bs = sc; best = th; } }
    v.cam.theta = best;
  }
  alike(T, scene);
  const W = canvas.clientWidth || 800, H = canvas.clientHeight || 400;
  /* a long venue (a golf hole) is shown side-on in any landscape box */
  if (v.cam.wide != null && W / H > 1.22) v.cam.theta = v.cam.wide;
  const cam = new T.PerspectiveCamera(30, W / H, 10, env.S * 14), pts = v.fit, tmp = K.V3(0, 0, 0), tg = v.cam.target;
  /* frame the venue: the closest camera distance that keeps its outline in view
     across the whole sway, for this box's shape, with the lens shifted so the
     venue sits in the middle of the picture */
  const baseEl = v.cam.el, sway = v.cam.sway == null ? SWAY : v.cam.sway, f3 = K.V3(0, 0, 0), r3 = K.V3(0, 0, 0), u3 = K.V3(0, 0, 0);
  function bounds(d, el, aspect) {
    const tv = Math.tan(cam.fov * Math.PI / 360), th = tv * aspect; let x = 0, lo = 1e9, hi = -1e9, l0 = 1e9, h0 = -1e9;
    for (let k = -2; k <= 2; k++) {
      const a = v.cam.theta + sway * k / 2; f3.set(-Math.sin(a) * Math.cos(el), -Math.sin(el), -Math.cos(a) * Math.cos(el)); r3.set(Math.cos(a), 0, -Math.sin(a)); u3.set(-Math.sin(a) * Math.sin(el), Math.cos(el), -Math.cos(a) * Math.sin(el));
      for (let i = 0; i < pts.length; i++) { tmp.copy(pts[i]).sub(tg); const z = tmp.dot(f3) + d; if (z < 1) return null; x = Math.max(x, Math.abs(tmp.dot(r3)) / (z * th)); const y = tmp.dot(u3) / (z * tv); lo = Math.min(lo, y); hi = Math.max(hi, y); if (!k) { l0 = Math.min(l0, y); h0 = Math.max(h0, y); } }
    }
    const s = (l0 + h0) / 2; return { x, lo, hi, s, near: (h0 - l0) / 2 };
  }
  /* the chips laid over the top of the stage get their own room */
  const hud = canvas.parentNode && canvas.parentNode.querySelector ? canvas.parentNode.querySelector(".v3d__hud") : null, inset = () => hud && canvas.clientHeight ? clamp((hud.offsetHeight + 8) / canvas.clientHeight, 0, 0.16) : 0;
  function fitTo(aspect) {
    const t = inset();
    const el = aspect < 1.35 ? baseEl + 0.14 : aspect > 2 ? baseEl - 0.07 : baseEl, mx = aspect < 1.35 ? 1.1 * (v.cam.crop || 1) : 0.985, my = 0.945 * (1 - t) * (aspect < 1.35 && v.cam.tall || 1); let a = env.S * 0.3, b = env.S * 14, B = null;
    for (let i = 0; i < 26; i++) { const m = (a + b) / 2, q = bounds(m, el, aspect); if (q && q.x <= mx && q.near <= my && q.hi - q.lo <= 2.015 - 1.2 * t) { b = m; B = q; } else a = m; }
    /* centered in the free room, but never so low that the sway takes the near edge out of the picture */
    return { d: b, el, shift: B ? clamp(B.s + t, B.hi - 1.03 + 1.2 * t, B.lo + 0.985) : 0 };
  }
  const lens = (w, h, s) => { cam.aspect = w / h; cam.setViewOffset(w, h, 0, -s * h / 2, w, h); };
  /* the haze is set from where the camera ends up, not from the venue's size alone */
  const hazeFor = d => { scene.fog.near = d * (env.fog ? 0.62 : 0.94); scene.fog.far = d * (env.fog ? 1.9 : 2.7); };
  /* points are sized in feet, whatever the lens */
  scene.traverse(o => { if (o.isPoints && o.material.userData.world) o.material.size = o.material.userData.world / Math.tan(cam.fov * Math.PI / 360); });
  if (v.cam.turn && W / H > 1.25) { let best = [1e9, 0]; for (let a = -8; a <= 8; a++) { v.cam.theta = a * Math.PI / 16; const d = fitTo(W / H).d * (1 + 0.035 * Math.abs(a / 4)); if (d < best[0]) best = [d, v.cam.theta]; } v.cam.theta = best[1]; }
  const f0 = fitTo(W / H); v.cam.el = f0.el; v.cam.dist = f0.d; hazeFor(f0.d); lens(W, H, f0.shift); st.face(v.cam.theta);
  const ctl = orbit(canvas, cam, v.cam), still = RM.matches; ctl.place();
  if (still) for (let i = 0; i < 90; i++) anims.forEach(f => f(1 / 60, i / 60)); else { ctl.open(1.16, 0.12); }
  const inst = { renderer, scene, cam, grp, raf: 0, ctl, io: null, ro: null, dead: false, env: st.envRT, fps: 0,
    view(th, e, d) { ctl.set(th, e, d == null ? null : d * v.cam.dist); dirty = true; } };
  let visible = true, t = 0, dirty = true;
  if ("IntersectionObserver" in window) { inst.io = new IntersectionObserver(es => { visible = es[es.length - 1].isIntersecting; }); inst.io.observe(canvas); }
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
    renderer.setSize(w, h, false); const n = fitTo(w / h); lens(w, h, n.shift); ctl.rebase(n.d); hazeFor(n.d); dirty = true;
  }
  if ("ResizeObserver" in window) { inst.ro = new ResizeObserver(resize); inst.ro.observe(canvas); }
  const clock = new T.Clock(), minDt = phone ? 1 / 32 : 0;          // phones draw at ~30 fps: the motion is slow, and it halves the battery cost
  let acc = 0, slow = 0, seen = 0, dpr = q.dpr;
  (function tick() {
    if (inst.dead) return;
    inst.raf = requestAnimationFrame(tick);
    if (!canvas.isConnected) { dispose(inst); return; }
    const raw = clock.getDelta(); acc += Math.min(raw, 0.1);
    if (!visible || document.hidden) { acc = 0; return; }
    if (acc < minDt) return;
    const dt = Math.min(acc, 0.06); acc = 0; t += dt;
    /* a machine that can't keep up gets fewer pixels, never fewer frames */
    if (++seen > 20 && !still) { inst.fps = inst.fps ? inst.fps * 0.95 + 0.05 / Math.max(raw, 1e-3) : 1 / Math.max(raw, 1e-3); slow = raw > (phone ? 0.05 : 0.034) ? slow + 1 : Math.max(0, slow - 1); if (slow > 24 && dpr > 1) { dpr = Math.max(1, dpr - 0.25); slow = 0; renderer.setPixelRatio(dpr); renderer.setSize(canvas.clientWidth, canvas.clientHeight, false); } }
    if (still) { ctl.glide(null); if (!(ctl.dirty || dirty)) return; dirty = false; ctl.place(); ctx.views.forEach(f => f(cam)); renderer.render(scene, cam); return; }
    ctl.tick(dt); ctl.glide(dt);
    for (let i = 0; i < anims.length; i++) anims[i](dt, t);
    ctl.place(); for (let i = 0; i < ctx.views.length; i++) ctx.views[i](cam);
    renderer.render(scene, cam);
  })();
  return inst;
}

function dispose(inst) {
  if (!inst || inst.dead) return;
  inst.dead = true; cancelAnimationFrame(inst.raf);
  if (inst.io) inst.io.disconnect(); if (inst.ro) inst.ro.disconnect(); if (inst.ctl) inst.ctl.dispose();
  inst.scene.traverse(o => {
    if (o.geometry) o.geometry.dispose();
    (Array.isArray(o.material) ? o.material : o.material ? [o.material] : []).forEach(m => { ["map", "alphaMap", "emissiveMap", "normalMap", "roughnessMap"].forEach(k => { if (m[k]) m[k].dispose(); }); m.dispose(); });
  });
  if (inst.env) inst.env.dispose();
  inst.renderer.dispose();
  try { inst.renderer.forceContextLoss(); } catch (e) {}
}

window.Venue3D = { load, mount, dispose, PARKS };
/* older callers: Park3D.mount(canvas, game) is the MLB view */
window.Park3D = { load, mount: (canvas, g) => mount(canvas, { sport: "mlb", g }), dispose, PARKS };
})();
