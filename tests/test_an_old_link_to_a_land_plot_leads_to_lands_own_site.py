"""NADO Land left this repository (#278). A link shared under the old path must still open the same plot on its own site."""
import _harness; HOME = _harness.isolate("nado-test-landmoved-")
import ast, asyncio, os
from types import SimpleNamespace
from aiohttp import web

T = _harness.Report()
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = open(os.path.join(ROOT, "nado.py")).read()                      # sliced: importing nado opens the database
fn = next(n for n in ast.parse(src).body if getattr(n, "name", "") == "land_page_moved")
ns = {"web": web}
exec(ast.get_source_segment(src, fn), ns)


def go(query):
    try:
        asyncio.run(ns["land_page_moved"](SimpleNamespace(query_string=query)))
    except web.HTTPMovedPermanently as e:
        return str(e.location)


T.check("the bare old address leads to Land's site", go("") == "https://land.nadochain.com/", go(""))
T.check("a shared plot keeps its number", go("plot=12&x=3") == "https://land.nadochain.com/?plot=12&x=3", go("plot=12&x=3"))
route, static = src.find('web.get("/static/land.html"'), src.find('"/static/{')
T.check("the route is asked before the static files", 0 < route and (static < 0 or route < static), (route, static))
T.check("the page itself is gone from this repository", not os.path.exists(os.path.join(ROOT, "static", "land.html")))
T.done()
