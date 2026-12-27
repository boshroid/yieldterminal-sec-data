"""Local TJX sample with OpenBB-compatible discovery routes. Run with python openbb_tjx.py."""
import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit
from urllib.request import urlopen

ORIGIN = os.getenv("OPENBB_ORIGIN", "http://127.0.0.1:7779")
if ORIGIN not in ("http://127.0.0.1:7779", "http://localhost:3000", "http://127.0.0.1:3000"):
    raise ValueError("Choose an allowed Workspace origin")
SAMPLE = ("https://yieldterminalpro.com/api/apps/6a44fce3122251d9ebac82ed/"
          "functions/data-sample?endpoint=outlook&ticker=TJX")
KEY = "yieldterminal_tjx"
TITLE = "TJX guidance changes | YieldTerminal Pro"
DESCRIPTION = "Compare reported guidance with the previous outlook and inspect both SEC sources."
WIDGETS = {KEY: dict(name=TITLE, description=DESCRIPTION, category="Equities",
                     type="table", endpoint="guidance", source="YieldTerminal Pro",
                     params=[], gridData=dict(w=32, h=10))}
APPS = [dict(name=TITLE, description=DESCRIPTION, img="", img_dark="", img_light="",
             allowCustomization=True, tabs={"": dict(id="", name="", layout=[
                 dict(i=KEY, x=0, y=0, w=32, h=10, state=dict(params={}))])})]
FIELDS = ("ticker", "period_code", "metric", "old_text", "new_text", "prev_filed",
          "filed", "prev_source_url", "source_url", "prev_sentence", "sentence")


def pairs(data):
    if (not isinstance(data, dict) or data.get("endpoint") != "outlook"
            or data.get("ticker") != "TJX" or not isinstance(data.get("outlook"), list)):
        raise ValueError("Expected a TJX outlook sample")
    result = []
    for row in data["outlook"]:
        if not isinstance(row, dict) or not all(
                isinstance(row.get(k), str) and row[k].strip() for k in FIELDS):
            continue
        if row["ticker"] != "TJX" or row["prev_filed"] >= row["filed"]:
            continue
        if not all(row[k].startswith("https://www.sec.gov/Archives/edgar/")
                   for k in ("source_url", "prev_source_url")):
            continue
        result.append({k: row[k] for k in FIELDS})
    if not result:
        raise ValueError("No complete filing pairs")
    return result


class Handler(BaseHTTPRequestHandler):
    def respond(self, status, data):
        body = json.dumps(data).encode() if data is not None else b""
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", ORIGIN)
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.respond(204, None)

    def do_GET(self):
        if self.headers.get("Origin") not in (None, ORIGIN):
            return self.respond(403, {"error": "Origin not supported"})
        path = urlsplit(self.path).path
        if path == "/widgets.json":
            return self.respond(200, WIDGETS)
        if path == "/apps.json":
            return self.respond(200, APPS)
        if path != "/guidance":
            return self.respond(404, {"error": "Unknown route"})
        try:
            with urlopen(SAMPLE, timeout=15) as response:
                result = pairs(json.load(response))
        except (OSError, ValueError):
            return self.respond(502, {"error": "TJX sample unavailable or incomplete"})
        self.respond(200, result)


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 7779), Handler) as server:
        print("TJX sample at http://127.0.0.1:7779/guidance")
        server.serve_forever()

