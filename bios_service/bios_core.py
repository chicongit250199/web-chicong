import hashlib
import struct

REGION_NAMES = [
    "Descriptor", "BIOS", "ME", "GbE", "PDR", "DevExp", "BIOS2", "Reserved7",
    "EC", "DevExp2", "IE", "10GbE1", "10GbE2", "Reserved13", "Reserved14", "PTT",
]
FD_SIGNATURE = 0x0FF0A55A
COMMON_SIZES = {4, 8, 16, 32, 64}  # MB


def _ratio(data, byte):
    return data.count(bytes([byte])) / len(data) if data else 0.0


def find_descriptor(data):
    for off in (0x10, 0x0):
        if len(data) >= off + 4 and struct.unpack_from("<I", data, off)[0] == FD_SIGNATURE:
            return off
    return None


def parse_regions(data):
    sig = find_descriptor(data)
    if sig is None:
        return None
    flmap0 = struct.unpack_from("<I", data, sig + 4)[0]
    frba = ((flmap0 >> 16) & 0xFF) << 4
    regions = []
    for i, name in enumerate(REGION_NAMES):
        off = frba + i * 4
        if off + 4 > len(data) or off + 4 > 0x1000:
            break
        v = struct.unpack_from("<I", data, off)[0]
        base = (v & 0x7FFF) << 12
        limit = (((v >> 16) & 0x7FFF) << 12) | 0xFFF
        if (v == 0 and i != 0) or v == 0xFFFFFFFF or base > limit or limit >= len(data):
            continue
        chunk = data[base:limit + 1]
        regions.append({
            "index": i, "name": name, "start": base, "end": limit,
            "size": limit - base + 1,
            "empty": _ratio(chunk, 0xFF) > 0.999,
            "sha1": hashlib.sha1(chunk).hexdigest()[:12],
        })
    return regions


def region_by_name(regions, name):
    for r in regions or []:
        if r["name"].lower() == name.lower():
            return r
    return None


def gbe_mac(data, regions):
    r = region_by_name(regions, "GbE")
    if not r:
        return None
    mac = data[r["start"]:r["start"] + 6]
    if mac in (b"\xff" * 6, b"\x00" * 6):
        return {"mac": None, "note": "Vùng GbE có nhưng MAC trống"}
    note = "MAC mặc định 88:88:88:88:87:88 - chưa phải MAC thật của máy" if mac == bytes.fromhex("888888888788") else ""
    return {"mac": ":".join(f"{b:02X}" for b in mac), "note": note}


def me_version(data, regions):
    r = region_by_name(regions, "ME")
    if not r or r["empty"]:
        return None
    me = data[r["start"]:r["end"] + 1]
    pos = me.find(b"$MN2")
    while pos != -1:
        hdr = pos - 0x1C
        if hdr >= 0 and hdr + 0x2C <= len(me):
            major, minor, hotfix, build = struct.unpack_from("<HHHH", me, hdr + 0x24)
            if 0 < major < 50:
                return f"{major}.{minor}.{hotfix}.{build}"
        pos = me.find(b"$MN2", pos + 4)
    return None


def analyze(data):
    size = len(data)
    mb = size / (1024 * 1024)
    warnings = []
    if size == 0:
        return {"ok": False, "warnings": ["File rỗng"]}
    ff, zero = _ratio(data, 0xFF), _ratio(data, 0x00)
    if mb not in COMMON_SIZES:
        warnings.append(f"Kích thước {mb:.2f} MB không khớp chip thông dụng (4/8/16/32/64 MB) - có thể đọc thiếu, hoặc là file BIOS của hãng chứ không phải dump chip")
    if ff > 0.98:
        warnings.append("File gần như toàn FF - chip trống hoặc đọc không được")
    if zero > 0.98:
        warnings.append("File gần như toàn 00 - đọc lỗi (kẹp lỏng, sai điện áp, sai chip)")
    regions = parse_regions(data)
    if regions is None:
        warnings.append("Không thấy Flash Descriptor - không phải dump chip đầy đủ của máy Intel (có thể là file AMD, file update của hãng, hoặc chip EC/phụ)")
    else:
        bios = region_by_name(regions, "BIOS")
        me = region_by_name(regions, "ME")
        if bios and bios["empty"]:
            warnings.append("Vùng BIOS trống")
        if me and me["empty"]:
            warnings.append("Vùng ME trống - máy sẽ lỗi ME / không lên hoặc tắt sau 30 phút")
    return {
        "ok": not any("toàn" in w or "rỗng" in w for w in warnings),
        "size_bytes": size, "size_mb": round(mb, 2),
        "sha1": hashlib.sha1(data).hexdigest(),
        "ff_percent": round(ff * 100, 1),
        "descriptor_offset": find_descriptor(data),
        "regions": regions or [],
        "gbe": gbe_mac(data, regions) if regions else None,
        "me_version": me_version(data, regions) if regions else None,
        "warnings": warnings,
    }


def compare(a, b, block=0x1000, max_blocks=200):
    if len(a) != len(b):
        return {"same_size": False, "size_a": len(a), "size_b": len(b),
                "note": "Hai file khác kích thước - không so từng khối được"}
    regions = parse_regions(a) or []
    diffs, by_region, total = [], {}, 0
    for off in range(0, len(a), block):
        if a[off:off + block] != b[off:off + block]:
            total += 1
            where = next((r["name"] for r in regions if r["start"] <= off <= r["end"]), "?")
            by_region[where] = by_region.get(where, 0) + 1
            if len(diffs) < max_blocks:
                diffs.append({"offset": off, "region": where})
    return {"same_size": True, "identical": total == 0, "diff_blocks": total,
            "block_size": block, "by_region": by_region, "diffs": diffs}


def transplant(target, donor, region_name):
    rt, rd = parse_regions(target), parse_regions(donor)
    if rt is None or rd is None:
        raise ValueError("Một trong hai file không có Flash Descriptor")
    a, b = region_by_name(rt, region_name), region_by_name(rd, region_name)
    if not a or not b:
        raise ValueError(f"Không thấy vùng {region_name} ở cả hai file")
    if (a["start"], a["end"]) != (b["start"], b["end"]):
        raise ValueError(f"Vùng {region_name} khác vị trí/kích thước giữa 2 file - không chép được")
    out = bytearray(target)
    out[a["start"]:a["end"] + 1] = donor[b["start"]:b["end"] + 1]
    return bytes(out)


def find_text(data, text, limit=50):
    hits = []
    regions = parse_regions(data) or []
    for enc in ("ascii", "utf-16-le"):
        try:
            needle = text.encode(enc)
        except UnicodeEncodeError:
            continue
        if not needle:
            continue
        pos = data.find(needle)
        while pos != -1 and len(hits) < limit:
            where = next((r["name"] for r in regions if r["start"] <= pos <= r["end"]), "?")
            hits.append({"offset": pos, "encoding": enc, "region": where})
            pos = data.find(needle, pos + 1)
    return hits
