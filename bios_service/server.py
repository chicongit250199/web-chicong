# POST /analyze (raw body .bin) | POST /find?text=ABC (raw body)
# POST /compare (multipart: a, b)
# POST /info (raw body) | POST /transfer_info[?apply=1] (multipart: old, new, spec JSON) -> JSON xem trước / .bin
# POST /pass_scan (raw) -> tìm biến mật khẩu Setup | POST /pass_clear (raw) -> .bin đã vô hiệu mật khẩu
# POST /intel (raw) | POST /amd (raw) | POST /me_replace (multipart: target, me) -> .bin
# POST /vga_info (raw) | /vga_edit?offset= (multipart: file, spec) | /vga_extract?offset= (raw) | /vga_replace?offset= (multipart: bios, rom) -> .bin
# POST /vga_compare[?offset=] (multipart: old, new) -> so sánh ROM VGA trước khi nạp
# Kết quả dạng .bin kèm header X-Result = base64(JSON)
# POST /uefi (raw) | /uefi_extract?id=&what= (raw) | /uefi_compare (a, b) | /uefi_copy (target, clean, spec) | /nvram (raw) | /nvram_reset (target[, clean])
# POST /fit (raw) | /fit_apply (file, spec)
# POST /vendor_unpack?name= (raw zip / capsule tải từ hãng) -> .bin
# GET /health
import argparse
import base64
import json
import re
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

import bios_amd
import bios_core
import bios_info
import bios_intel
import bios_pass
import fit
import uefi
import vendor_pack
import vga_bios

MAX_SIZE = 70 * 1024 * 1024


def parse_multipart(headers, body):
    """Tách multipart/form-data -> {tên: bytes}. Tự viết (tìm boundary trực tiếp trên bytes) vì email.BytesParser
    tốn ~800 MB RAM và 7 giây cho 2 file 32 MB — vượt giới hạn 600 MB của PM2, dịch vụ bị khởi động lại giữa chừng."""
    m = re.search(r'boundary="?([^";]+)"?', headers.get("Content-Type", ""))
    if not m:
        raise ValueError("Thiếu boundary multipart")
    delim = b"--" + m.group(1).encode()
    parts, pos = {}, body.find(delim)
    while pos != -1:
        start = pos + len(delim)
        if body[start:start + 2] == b"--":
            break
        if body[start:start + 2] == b"\r\n":
            start += 2
        hend = body.find(b"\r\n\r\n", start)
        if hend == -1:
            break
        nxt = body.find(b"\r\n" + delim, hend + 4)
        if nxt == -1:
            raise ValueError("Dữ liệu multipart bị cắt cụt")
        name = re.search(rb'name="([^"]*)"', body[start:hend])
        if name:
            parts[name.group(1).decode("utf-8", "replace")] = body[hend + 4:nxt]
        pos = nxt + 2
    return parts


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

    def _bin(self, data, meta):
        self._send(200, data, "application/octet-stream",
                   {"X-Result": base64.b64encode(json.dumps(meta, ensure_ascii=False).encode()).decode()})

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
            if url.path == "/vendor_unpack":  # gói BIOS tải từ hãng (zip / capsule) -> .bin
                data, meta = vendor_pack.unpack(body, q.get("name", "bios"))
                return self._bin(data, meta)
            if url.path == "/amd":
                return self._send(200, bios_amd.amd_report(body))
            if url.path == "/intel":
                return self._send(200, bios_intel.intel_report(body))
            if url.path == "/me_replace":
                f = parse_multipart(self.headers, body)
                out, meta = bios_intel.replace_me(f["target"], f["me"])
                return self._bin(out, meta)
            if url.path == "/vga_info":
                return self._send(200, vga_bios.describe(body))
            if url.path == "/vga_extract":
                return self._bin(vga_bios.extract(body, int(q.get("offset", "0"))), {})
            if url.path == "/vga_edit":
                f = parse_multipart(self.headers, body)
                out, log = vga_bios.edit_polaris(f["file"], int(q.get("offset", "0")), json.loads(f["spec"].decode("utf-8")))
                return self._bin(out, {"changes": log})
            if url.path == "/vga_compare":
                f = parse_multipart(self.headers, body)
                off = q.get("offset")
                return self._send(200, vga_bios.compare(f["old"], f["new"], int(off) if off not in (None, "") else None))
            if url.path == "/vga_replace":
                f = parse_multipart(self.headers, body)
                out, warnings = vga_bios.replace(f["bios"], int(q.get("offset", "0")), f["rom"])
                try:  # kèm kết quả so sánh (RAM, hãng card, checksum…) vào cảnh báo
                    cmp = vga_bios.compare(f["bios"], f["rom"], int(q.get("offset", "0")))
                    warnings += [f'{c["item"]}: {c["note"]}' for c in cmp["checks"] if c["level"] in ("bad", "warn") and c["note"]]
                except ValueError:
                    pass
                return self._bin(out, {"warnings": warnings})
            if url.path == "/uefi":
                return self._send(200, uefi.report(body))
            if url.path == "/uefi_extract":
                out, ext = uefi.extract(body, int(q.get("id", "-1")), q.get("what", "raw"))
                return self._bin(out, {"ext": ext})
            if url.path == "/uefi_compare":
                f = parse_multipart(self.headers, body)
                return self._send(200, uefi.compare(f["a"], f["b"]))
            if url.path == "/uefi_copy":
                f = parse_multipart(self.headers, body)
                out, log = uefi.copy_modules(f["target"], f["clean"], json.loads(f["spec"].decode("utf-8")).get("keys", []))
                return self._bin(out, {"changes": log})
            if url.path == "/nvram":
                return self._send(200, uefi.nvram_report(body))
            if url.path == "/nvram_reset":
                f = parse_multipart(self.headers, body)
                out, log = uefi.nvram_reset(f["target"], f.get("clean"))
                return self._bin(out, {"changes": log})
            if url.path == "/fit":
                return self._send(200, fit.describe(body))
            if url.path == "/fit_apply":
                f = parse_multipart(self.headers, body)
                out, log = fit.apply(f["file"], json.loads(f["spec"].decode("utf-8")))
                return self._bin(out, {"changes": log})
            if url.path == "/pass_scan":  # tìm biến mật khẩu Setup (xem trước)
                return self._send(200, bios_pass.scan(body))
            if url.path == "/pass_clear":  # vô hiệu biến mật khẩu Setup -> .bin
                out, log = bios_pass.clear(body)
                return self._bin(out, {"changes": log})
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


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request, client_address):
        # web ngắt kết nối khi người dùng hủy (Xóa file đang làm): không phải lỗi, chỉ ghi 1 dòng
        if isinstance(sys.exc_info()[1], (BrokenPipeError, ConnectionResetError)):
            print("Đã hủy: web ngắt kết nối trước khi xử lý xong", flush=True)
            return
        super().handle_error(request, client_address)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8765)
    a = ap.parse_args()
    print(f"BIOS service chạy tại http://{a.host}:{a.port}")
    Server((a.host, a.port), Handler).serve_forever()
