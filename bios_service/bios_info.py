# Chuyển thông tin máy (SN, MTM, MAC, key Windows OEM...) từ file dump lỗi (old) sang file chạy ok (new).
# Không sửa file nào tại chỗ: trả về bản sao của new đã vá + danh sách thay đổi (xem trước được).
import re
import struct

import bios_core

# Key Windows OEM (MSDM): 5 nhóm 5 ký tự, bảng chữ của key Microsoft
KEY_CHARS = rb"[BCDFGHJKMNPQRTVWXY2346789]"
KEY_RE = re.compile(KEY_CHARS + rb"{5}(?:-" + KEY_CHARS + rb"{5}){4}")
BLOCK = 0x1000
MAX_DONOR_HITS = 20


def _blank(b):
    return bool(b) and (b.count(0xFF) == len(b) or b.count(0x00) == len(b))


def _hits(data, needle, limit=200):
    out, pos = [], data.find(needle)
    while pos != -1 and len(out) < limit:
        out.append(pos)
        pos = data.find(needle, pos + 1)
    return out


def _region_at(regions, off):
    return next((r["name"] for r in regions if r["start"] <= off <= r["end"]), "?")


# ---------- MAC (vùng GbE của Intel) ----------
def _gbe_banks(data, regions):
    r = bios_core.region_by_name(regions, "GbE")
    if not r:
        return []
    banks = [r["start"]]
    if r["size"] >= 0x2000:
        banks.append(r["start"] + 0x1000)
    return banks


def _gbe_ok(data, base):
    words = struct.unpack_from("<64H", data, base)
    return (sum(words) & 0xFFFF) == 0xBABA


def read_mac(data, regions):
    for base in _gbe_banks(data, regions):
        mac = data[base:base + 6]
        if mac not in (b"\xff" * 6, b"\x00" * 6) and _gbe_ok(data, base):
            return mac
    for base in _gbe_banks(data, regions):  # không bank nào đúng checksum: lấy bank đầu có dữ liệu
        mac = data[base:base + 6]
        if mac not in (b"\xff" * 6, b"\x00" * 6):
            return mac
    return None


def _fmt_mac(mac):
    return ":".join(f"{b:02X}" for b in mac) if mac else None


def parse_mac(text):
    h = re.sub(r"[^0-9A-Fa-f]", "", text or "")
    if len(h) != 12:
        raise ValueError(f"MAC không hợp lệ: {text}")
    return bytes.fromhex(h)


# ---------- Key Windows OEM (bảng ACPI MSDM) ----------
def find_msdm(data):
    out = []
    for pos in _hits(data, b"MSDM"):
        if pos + 0x55 > len(data) or struct.unpack_from("<I", data, pos + 4)[0] != 0x55:
            continue
        key = data[pos + 0x38:pos + 0x38 + 29]
        if KEY_RE.fullmatch(key):
            out.append({"offset": pos, "key": key.decode()})
        elif _blank(key):
            out.append({"offset": pos, "key": None})
    return out


def loose_keys(data, tables):
    inside = {t["offset"] + 0x38 for t in tables}
    return [{"offset": m.start(), "key": m.group().decode()} for m in KEY_RE.finditer(data) if m.start() not in inside]


def read_info(data):
    regions = bios_core.parse_regions(data) or []
    tables = find_msdm(data)
    return {
        "mac": _fmt_mac(read_mac(data, regions)),
        "msdm": tables,
        "key": next((t["key"] for t in tables if t["key"]), None) or next((k["key"] for k in loose_keys(data, tables)), None),
        "loose_keys": loose_keys(data, tables)[:10],
        "size": len(data),
    }


# ---------- Chuyển thông tin ----------
class Plan:
    def __init__(self, old, new):
        if len(old) != len(new):
            raise ValueError(f"Hai file khác kích thước ({len(old)} và {len(new)} byte) - phải cùng loại chip / cùng mainboard")
        self.old, self.new, self.out = old, new, bytearray(new)
        self.regions = bios_core.parse_regions(new) or bios_core.parse_regions(old) or []
        self.changes, self.warnings, self.touched = [], [], set()

    def write(self, field, off, data, how):
        cur = bytes(self.out[off:off + len(data)])
        if cur == data:
            return False
        self.out[off:off + len(data)] = data
        self.touched.add((off, len(data)))
        self.changes.append({"field": field, "offset": off, "length": len(data), "region": _region_at(self.regions, off),
                             "before": _show(cur), "after": _show(data), "how": how})
        return True

    # ----- MAC -----
    def mac(self, override=None):
        mac = parse_mac(override) if override else read_mac(self.old, bios_core.parse_regions(self.old) or [])
        if not mac:
            return self.warnings.append("MAC: không đọc được MAC trong file dump lỗi - nhập MAC trên tem máy")
        if mac == bytes.fromhex("888888888788"):
            self.warnings.append("MAC trong file dump lỗi là MAC mặc định 88:88:88:88:87:88 - nên nhập MAC trên tem máy")
        banks = _gbe_banks(self.new, self.regions)
        if not banks:
            return self.warnings.append("MAC: file chạy ok không có vùng GbE (LAN không phải Intel) - MAC nằm chỗ khác, nhập vào mục 'Chuỗi khác' nếu MAC lưu dạng chữ")
        valid = [b for b in banks if _gbe_ok(self.new, b)] or banks[:1]
        for base in valid:
            if self.write("MAC", base, mac, "Vùng GbE"):
                words = list(struct.unpack_from("<64H", self.out, base))
                csum = (0xBABA - sum(words[:63])) & 0xFFFF
                struct.pack_into("<H", self.out, base + 0x7E, csum)
                self.changes[-1]["how"] = f"Vùng GbE (bank {hex(base)}), đã tính lại checksum"

    # ----- Key Windows OEM -----
    def key(self):
        src = [t for t in find_msdm(self.old) if t["key"]]
        if not src:
            lk = loose_keys(self.old, find_msdm(self.old))
            return self.warnings.append("Key OEM: không thấy bảng MSDM có key trong file dump lỗi" + (f" (có chuỗi giống key ở {hex(lk[0]['offset'])}: {lk[0]['key']} - chưa tự chép)" if lk else ""))
        key_table = self.old[src[0]["offset"]:src[0]["offset"] + 0x55]
        dst = find_msdm(self.new)
        if not dst:
            off = src[0]["offset"]
            if _blank(self.new[off:off + 0x55]):
                return self.write("Key Windows OEM", off, key_table, "Chép nguyên bảng MSDM vào đúng vị trí (file ok đang trống)")
            return self.warnings.append("Key OEM: file chạy ok không có bảng MSDM và vị trí tương ứng không trống - không tự chép được")
        for t in dst:
            if self.write("Key Windows OEM", t["offset"], key_table, f"Thay bảng MSDM (key cũ: {t['key'] or 'trống'})"):
                pass

    # ----- Chuỗi (SN, MTM, UUID dạng chữ...) -----
    def string(self, field, value, donor=None):
        value = (value or "").strip()
        if not value:
            return
        found = False
        donors = set()
        for enc in ("ascii", "utf-16-le"):
            needle = value.encode(enc)
            for off in _hits(self.old, needle):
                found = True
                cur = bytes(self.new[off:off + len(needle)])
                if cur == needle:
                    continue
                anchor = self.old[max(0, off - 16):off]
                same_ctx = len(anchor) == 16 and bytes(self.new[off - 16:off]) == anchor
                # 1) cùng vị trí: giá trị của máy khác (cùng độ dài) hoặc chỗ trống có cùng dữ liệu đứng trước
                if _plausible(cur, enc, len(value)):
                    donors.add(cur.decode(enc))
                    self.write(field, off, needle, f"Cùng vị trí, thay giá trị cũ {cur.decode(enc)}")
                    continue
                if _blank(cur) and same_ctx:
                    self.write(field, off, needle, "Cùng vị trí (file ok đang trống)")
                    continue
                # 2) file sạch: cả khối 4 KB trống -> chép nguyên khối từ dump lỗi
                blk = off - off % BLOCK
                if _blank(cur) and _blank(self.new[blk:blk + BLOCK]) and not _blank(self.old[blk:blk + BLOCK]):
                    if self.write(field, blk, self.old[blk:blk + BLOCK], f"Chép nguyên khối 4 KB chứa {field} (file ok trống khối này)"):
                        self.warnings.append(f"{field}: đã chép nguyên khối 4 KB ở {hex(blk)} từ dump lỗi - nạp xong kiểm tra lại trong BIOS; máy không nhận thì ghi SN bằng tool của hãng")
                    continue
                # 3) vị trí lệch (vùng biến NVRAM ghi nối tiếp): tìm theo 16 byte đứng trước làm neo
                spots = _hits(self.new, anchor, 3) if len(anchor) == 16 and not _blank(anchor) else []
                if len(spots) == 1:
                    off2 = spots[0] + 16
                    cur2 = bytes(self.new[off2:off2 + len(needle)])
                    if cur2 == needle:
                        continue
                    if _plausible(cur2, enc, len(value)) or _blank(cur2):
                        if not _blank(cur2):
                            donors.add(cur2.decode(enc))
                        self.write(field, off2, needle, "Tìm theo dữ liệu đứng trước (vị trí lệch)" + (f", thay {cur2.decode(enc)}" if not _blank(cur2) else ""))
                        continue
                self.warnings.append(f"{field}: chỗ {hex(off)} ({enc}) trong file dump lỗi không có chỗ tương ứng trong file ok - bỏ qua")
        if not found:
            self.warnings.append(f"{field}: không thấy '{value}' trong file dump lỗi - kiểm tra lại (gõ đúng như trên tem / trong BIOS)")
        if donor and donor.strip() and donor.strip() != value:
            donors.add(donor.strip())
        # giá trị của máy cho file ok: thay ở mọi chỗ còn lại
        for d in donors:
            if len(d) != len(value):
                self.warnings.append(f"{field}: giá trị cũ '{d}' khác độ dài '{value}' - không thay được (sẽ làm lệch dữ liệu)")
                continue
            if len(d) < 5:
                self.warnings.append(f"{field}: giá trị cũ '{d}' quá ngắn - không tự thay ở chỗ khác cho an toàn")
                continue
            for enc in ("ascii", "utf-16-le"):
                nd, nv = d.encode(enc), value.encode(enc)
                hits = _hits(bytes(self.out), nd)
                if len(hits) > MAX_DONOR_HITS:
                    self.warnings.append(f"{field}: '{d}' xuất hiện {len(hits)} lần - quá nhiều, không tự thay")
                    continue
                for off in hits:
                    self.write(field, off, nv, f"Thay giá trị của máy cho file ({d})")

    def result(self):
        for name in ("Descriptor", "ME"):
            r = bios_core.region_by_name(self.regions, name)
            if r and any(not (off + ln <= r["start"] or off > r["end"]) for off, ln in self.touched):
                self.warnings.append(f"Có thay đổi nằm trong vùng {name} - kiểm tra kỹ trước khi nạp")
        return {"changes": self.changes, "warnings": self.warnings, "changed": bool(self.changes),
                "old_info": read_info(self.old), "new_info": read_info(bytes(self.out))}


def _plausible(cur, enc, n):
    try:
        s = cur.decode(enc)
    except UnicodeDecodeError:
        return False
    return len(s) == n and all(c.isalnum() or c in "-_ ." for c in s) and any(c.isalnum() for c in s)


def _show(b):
    if len(b) > 32:
        return f"{len(b)} byte" + (" (trống)" if _blank(b) else "")
    t = b.replace(b"\x00", b"")
    if t and all(32 <= c < 127 for c in t):
        return t.decode()
    return b.hex(" ").upper()


def transfer(old, new, spec):
    p = Plan(old, new)
    if spec.get("mac"):
        p.mac(spec.get("mac_value") or None)
    if spec.get("key"):
        p.key()
    for f in spec.get("strings") or []:
        p.string(str(f.get("label") or "Chuỗi")[:40], str(f.get("value") or "")[:64], str(f.get("donor") or "")[:64])
    return p
