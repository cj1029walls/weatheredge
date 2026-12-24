#!/usr/bin/env python3
"""The pictures people see when a dfsradar.com link is shared:
site/og-card.png (free pages) and site/og-pro.png (props and PRO).

Drawn from the site's own colors, fonts and 3D venues, so they can be redrawn
whenever those change: run the "Share cards" workflow, or

    pip install playwright pillow && python scripts/ci/share_cards.py

Uses the Chrome that is already on the machine (or Playwright's own).
"""
import functools, http.server, os, threading
from playwright.sync_api import sync_playwright

SITE = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "site"))
SPORTS = "<u></u>NFL<u></u>CFB<u></u>Golf<u></u>NASCAR<u></u>MLB"
CARDS = {
    "og-card.png": dict(
        head="What the weather<br>does to the game.", pro="",
        sub="Every stadium, ballpark, course and track. Our number beside the books&rsquo;, tested on past seasons and graded in public.",
        scene='{sport:"nfl",g:{away:"GB",home:"CHI",stadium:"Soldier Field",temp:30,wind:19,windDir:300,bearing:182,ax:62,windClass:"cross",sky:"Overcast",dome:false}}'),
    "og-pro.png": dict(
        head="Our number<br>beside the books&rsquo;.", pro="pro",
        sub="Every call on every board, with the test behind it. The top of each board is free, and every call is graded in public.",
        scene='{sport:"mlb",g:{away:"STL",home:"CHC",park:"Wrigley Field",temp:80,wind:16,windAngle:338,windLabel:"OUT TO LF",sky:"Clear",dome:false}}'),
}
PAGE = """<!doctype html><html lang="en"><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Ubuntu:wght@400;500;700&family=Sora:wght@700&display=block">
<style>
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;background:#2E3240;position:relative;overflow:hidden;font-family:Ubuntu,sans-serif;color:#EFF1F7;--on:#22d3ee}
body.pro{--on:#F08A3C}
#scene{position:absolute;right:-205px;top:0;width:900px;height:630px}
#scene .v3d-wrap,#scene .v3d,#scene canvas{width:900px!important;height:630px!important;max-height:none!important;aspect-ratio:auto!important;border:0!important;border-radius:0!important;margin:0!important;background:#2E3240!important}
#scene .v3d__hud,#scene .v3d__hint,#scene .v3d__note,#scene .v3d__load{display:none!important}
.shade{position:absolute;inset:0;background:linear-gradient(90deg,#2E3240 0%,#2E3240 44%,rgba(46,50,64,.9) 53%,rgba(46,50,64,.3) 65%,rgba(46,50,64,0) 76%)}
.bar{position:absolute;left:0;top:0;bottom:0;width:8px;background:var(--on)}
.in{position:absolute;left:64px;top:58px;bottom:56px;width:660px;display:flex;flex-direction:column}
.brand{display:flex;align-items:center;gap:16px;font:700 34px/1 Sora,sans-serif;letter-spacing:.01em}
.brand svg{width:54px;height:54px}.brand b{color:#22d3ee}
.brand i{display:none;font:700 19px/1 Ubuntu,sans-serif;color:#FFA868;border:1.5px solid rgba(240,138,60,.6);background:rgba(255,160,90,.13);border-radius:99px;padding:8px 14px;letter-spacing:.06em}
.pro .brand i{display:block}
h1{font:700 66px/1.06 Sora,sans-serif;letter-spacing:-.035em;margin-top:auto}
p{font:400 28px/1.42 Ubuntu,sans-serif;color:#C7CEDC;margin-top:24px;max-width:590px}
.foot{margin-top:auto;font:500 24px/1 Ubuntu,sans-serif;color:#A9B2C5;display:flex;align-items:center;gap:14px}
.fine{display:none;position:absolute;right:36px;bottom:22px;font:400 15px/1 Ubuntu,sans-serif;color:#9EA7BB}.pro .fine{display:block}
.foot b{color:#EFF1F7;font-weight:700}.foot u{width:5px;height:5px;border-radius:9px;background:var(--on)}
</style>
<body class="__PRO__"><div id="scene"></div><div class="shade"></div><div class="bar"></div>
<div class="in"><div class="brand"><span id="logo" style="display:flex"></span><span>DFS<b>RADAR</b></span><i>PRO</i></div>
<h1>__HEAD__</h1><p>__SUB__</p><div class="foot"><b>dfsradar.com</b>__SPORTS__</div></div>
<div class="fine">21+. Informational only. 1-800-GAMBLER</div>
<script src="/assets/dr.js"></script>
<script>
window.ready = (async function () {
  document.getElementById("logo").innerHTML = DR.IC.logo;
  await document.fonts.ready;
  var ok = await DR.stage3d(document.getElementById("scene"), { spec: __SCENE__ }).ready;
  for (var i = 0; i < 60; i++) await new Promise(requestAnimationFrame);   // let the view settle and the wind fill the air
  return ok;
})();
</script></body></html>"""


def shrink(path):
    """256 well-chosen colors: a quarter of the size, and no one can tell. Some
    apps skip the picture of a link when it is heavy."""
    try:
        from PIL import Image
    except ImportError:
        return
    Image.open(path).convert("RGB").quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(path, optimize=True)


def main():
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=SITE))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    flags = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
    with sync_playwright() as pw:
        try:
            b = pw.chromium.launch(channel="chrome", args=flags)
        except Exception:
            b = pw.chromium.launch(args=flags)
        for name, c in CARDS.items():
            page = b.new_page(viewport=dict(width=1200, height=630))
            # the models draw themselves simpler on a machine with few cores, like the one this runs on
            page.add_init_script("Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => 8 })")
            doc = PAGE.replace("__PRO__", c["pro"]).replace("__HEAD__", c["head"]).replace("__SUB__", c["sub"]).replace("__SPORTS__", SPORTS).replace("__SCENE__", c["scene"])
            page.route("**/share-card", lambda r, _q, doc=doc: r.fulfill(body=doc, content_type="text/html; charset=utf-8"))
            page.set_default_timeout(180000)
            page.goto(f"http://127.0.0.1:{srv.server_port}/share-card")
            if not page.evaluate("window.ready"):
                raise SystemExit(f"{name}: the 3D scene did not draw — keeping the card on file")
            page.screenshot(path=os.path.join(SITE, name))
            shrink(os.path.join(SITE, name))
            page.close()
            print(name, os.path.getsize(os.path.join(SITE, name)) // 1024, "KB")
        b.close()
    srv.shutdown()


if __name__ == "__main__":
    main()
