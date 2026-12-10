# POST /analyze (raw body .bin) | POST /find?text=ABC (raw body)
# POST /compare (multipart: a, b) | POST /transplant?region=ME (multipart: target, donor) -> .bin
# POST /info (raw body) | POST /transfer_info[?apply=1] (multipart: old, new, spec JSON) -> JSON xem trước / .bin
# GET /health
import argparse
import json
from email.parser import BytesParser
from email.policy import default
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

import bios_core
import bios_info

MAX_SIZE = 70 * 1024 * 1024


def parse_multipart(headers, body):
    msg = BytesParser(policy=default).parsebytes(
        b"Content-Type: " + headers["Content-Type"].encode() + b"\r\n\r\n" + body)
    return {p.get_param("name", header="content-disposition"): p.get_payload(decode=True)
            for p in msg.iter_parts()}


class Handler(BaseHTTPRequestHandler):
    def _send(self, code, payload, ctype="application/json; charset=utf-8", extra=None):
        data = payload if isinstance(payload, bytes) else json.dumps(payload, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/health":
            return self._send(200, {"ok": True})
        self._send(404, {"error": "not found"})

    def do_POST(self):
        url = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(url.query).items()}
        length = int(self.headers.get("Content-Length", 0))
        if length <= 0 or length > MAX_SIZE * 2:
            return self._send(400, {"error": "Thiếu file hoặc file quá lớn"})
        body = self.rfile.read(length)
        try:
            if url.path == "/analyze":
                return self._send(200, bios_core.analyze(body))
            if url.path == "/find":
                return self._send(200, {"hits": bios_core.find_text(body, q.get("text", ""))})
            if url.path == "/compare":
                f = parse_multipart(self.headers, body)
                return self._send(200, bios_core.compare(f["a"], f["b"]))
            if url.path == "/transplant":
                f = parse_multipart(self.headers, body)
                out = bios_core.transplant(f["target"], f["donor"], q.get("region", "ME"))
                return self._send(200, out, "application/octet-stream",
                                  {"Content-Disposition": 'attachment; filename="fixed.bin"'})
            if url.path == "/info":
                return self._send(200, bios_info.read_info(body))
            if url.path == "/transfer_info":
                f = parse_multipart(self.headers, body)
                p = bios_info.transfer(f["old"], f["new"], json.loads(f["spec"].decode("utf-8")))
                if q.get("apply") == "1":
                    return self._send(200, bytes(p.out), "application/octet-stream",
                                      {"Content-Disposition": 'attachment; filename="info_fixed.bin"'})
                return self._send(200, p.result())
            self._send(404, {"error": "not found"})
        except (ValueError, KeyError) as e:
            self._send(400, {"error": str(e)})


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8765)
    a = ap.parse_args()
    print(f"BIOS service chạy tại http://{a.host}:{a.port}")
    ThreadingHTTPServer((a.host, a.port), Handler).serve_forever()
