# Phân tích sâu dump Intel (tối ưu cho gen 7 trở lên: CSME 11+):
# bảng phân vùng ME ($FPT), phiên bản ME theo FTPR, đoán thế hệ CPU/chipset, Boot Guard, quyền ghi của descriptor,
# máy 2 chip; thay ME bằng file ME sạch.
import struct

import bios_core

# (major, minor từ) -> thế hệ (ước đoán theo phiên bản ME/CSME)
ME_GEN = [
    ((6, 0), "Gen 1 (Nehalem/Arrandale) · chipset 5 series"),
    ((7, 0), "Gen 2 (Sandy Bridge) · chipset 6 series"),
    ((8, 0), "Gen 3 (Ivy Bridge) · chipset 7 series"),
    ((9, 0), "Gen 4 (Haswell) · chipset 8 series"),
    ((9, 5), "Gen 4 laptop (Haswell ULT) · 8 series LP"),
    ((10, 0), "Gen 5 (Broadwell) · 9 series LP"),
    ((11, 0), "Gen 6–7 (Skylake / Kaby Lake) · chipset 100/200"),
    ((12, 0), "Gen 8–9 (Coffee Lake / Whiskey Lake) · chipset 300"),
    ((13, 0), "Gen 10 laptop (Ice Lake)"),
    ((13, 30), "Jasper Lake (Celeron/Pentium N)"),
    ((14, 0), "Gen 10 (Comet Lake) · chipset 400"),
    ((15, 0), "Gen 11 (Tiger Lake / Rocket Lake) · chipset 500"),
    ((16, 0), "Gen 12 (Alder Lake) · chipset 600"),
    ((16, 1), "Gen 13–14 (Raptor Lake) · chipset 700"),
    ((16, 50), "Alder Lake-N (N100/N200/i3-N305)"),
    ((18, 0), "Core Ultra S1 (Meteor Lake)"),
    ((19, 0), "Core Ultra S2 (Lunar Lake / Arrow Lake)"),
]
PART_NOTE = {
    "FTPR": "Code chính (bắt buộc)", "NFTP": "Code phụ", "MFS": "Dữ liệu ME (cấu hình, trạng thái)", "FITC": "Cấu hình FIT",
    "EFFS": "Dữ liệu ME (ME 6–10)", "UTOK": "Token", "ISHC": "Cảm biến (ISH)", "IUNP": "ISH", "PSVN": "Phiên bản bảo mật",
    "FLOG": "Nhật ký lỗi", "DLMP": "Debug", "RBEP": "ROM Boot Ext", "PMCP": "PMC", "IOMP": "IOM", "TBTP": "Thunderbolt",
    "OEMP": "OEM", "PCHC": "Cấu hình PCH", "SPHY": "PHY", "GLUT": "Bảng tra", "WCOD": "WLAN", "LOCL": "Ngôn ngữ",
}


def me_gen(major, minor):
    best = None
    for (ma, mi), name in ME_GEN:
        if major == ma and minor >= mi:
            best = name
    if best is None:
        best = next((n for (ma, _), n in ME_GEN if ma == major), None)
    return best


def raw_region_limits(data):
    """Giới hạn các vùng theo descriptor, kể cả vùng vượt quá kích thước file (máy 2 chip)."""
    sig = bios_core.find_descriptor(data)
    if sig is None:
        return []
    flmap0 = struct.unpack_from("<I", data, sig + 4)[0]
    frba = ((flmap0 >> 16) & 0xFF) << 4
    out = []
    for i, name in enumerate(bios_core.REGION_NAMES):
        off = frba + i * 4
        if off + 4 > len(data) or off + 4 > 0x1000:
            break
        v = struct.unpack_from("<I", data, off)[0]
        base, limit = (v & 0x7FFF) << 12, (((v >> 16) & 0x7FFF) << 12) | 0xFFF
        if (v == 0 and i != 0) or v == 0xFFFFFFFF or base > limit:
            continue
        out.append((name, base, limit))
    return out


BPDT_NAMES = {0: "SMIP", 1: "RBEP", 2: "FTPR", 3: "UCOD", 4: "IBBP", 5: "S_BPDT", 6: "OBBP", 7: "NFTP", 8: "ISHC", 9: "DLMP",
              10: "UEBP", 11: "UTOK", 12: "UFS PHY", 13: "UFS GPP", 14: "PMCP", 15: "IUNP", 16: "NVMC", 17: "UEP", 18: "WCOD",
              19: "LOCL", 20: "OEMP", 21: "FITC", 22: "IOMP", 23: "NPHY", 24: "TBTP", 25: "PLTS"}


def cse_layout(me):
    """CSME 12+: vùng ME mở đầu bằng CSE Layout Table (ME+0x10) trỏ tới phân vùng dữ liệu ($FPT) và các phân vùng khởi động (BPDT).
    1.6 (CSME 12): [data off, size, BP1 off, size, ...]; 1.7+ (CSME 13+): [size/flags, CRC32, data off, size, BP1 off, size, ...]."""
    if len(me) < 0x50:
        return None
    w = struct.unpack_from("<16I", me, 0x10)
    for start in (2, 0):
        do, ds = w[start], w[start + 1]
        if not (0 < do < len(me) and ds and do + ds <= len(me)):
            continue
        fo = do if me[do:do + 4] == b"$FPT" else do + 0x10 if me[do + 0x10:do + 0x14] == b"$FPT" else None
        if fo is None:
            continue
        boot = []
        for i in range(start + 2, min(start + 12, 16), 2):
            bo, bs = w[i], w[i + 1]
            if bo and bs and bo + bs <= len(me) and bo + 24 <= len(me) and u32le(me, bo) & 0xFFFF == 0x55AA:
                boot.append((bo, bs))
        return {"data": do, "data_size": ds, "fpt": fo, "boot": boot}
    return None


def u32le(b, o):
    return struct.unpack_from("<I", b, o)[0]


def bpdt_entries(me, bo, bs):
    n = struct.unpack_from("<H", me, bo + 4)[0]
    out = []
    for i in range(min(n, 64)):
        e = bo + 24 + i * 12
        if e + 12 > len(me):
            break
        typ, _, off, size = struct.unpack_from("<HHII", me, e)
        out.append((typ, off, size))
    return out


def find_fpt(me):
    for off in (0x10, 0x0):
        if me[off:off + 4] == b"$FPT":
            return off
    lay = cse_layout(me)
    if lay:
        return lay["fpt"]
    pos = me.find(b"$FPT", 0, 0x1000)
    return pos if pos != -1 else None


def _mn2_version(buf, start=0, end=None):
    end = len(buf) if end is None else min(end, len(buf))
    pos = buf.find(b"$MN2", start, end)
    while pos != -1:
        hdr = pos - 0x1C
        if hdr >= 0 and hdr + 0x2C <= len(buf):
            major, minor, hotfix, build = struct.unpack_from("<HHHH", buf, hdr + 0x24)
            if 0 < major < 50:
                return major, minor, hotfix, build
        pos = buf.find(b"$MN2", pos + 4, end)
    return None


def me_details(data, regions):
    r = bios_core.region_by_name(regions, "ME")
    if not r:
        return None
    me = data[r["start"]:r["end"] + 1]
    out = {"present": not r["empty"], "fpt": None, "partitions": [], "version": None, "family": None, "gen": None,
           "fit_version": None, "problems": []}
    if r["empty"]:
        out["problems"].append("Vùng ME trống hoàn toàn")
        return out
    fpt = find_fpt(me)
    if fpt is None:
        out["problems"].append("Không thấy bảng phân vùng ME ($FPT) - vùng ME hỏng hoặc bị ghi đè")
        v = _mn2_version(me)
    else:
        n, hver = struct.unpack_from("<I", me, fpt + 4)[0], me[fpt + 8]
        hlen = me[fpt + 10] or 0x20
        out["fpt"] = {"offset": r["start"] + fpt, "entries": n, "header_version": f"{hver >> 4}.{hver & 0xF}"}
        if hver in (0x20, 0x21) and fpt + 0x20 <= len(me):
            fv = struct.unpack_from("<HHHH", me, fpt + 0x18)
            if any(fv) and fv != (0xFFFF,) * 4:
                out["fit_version"] = ".".join(map(str, fv))
        if not 0 < n <= 64:
            out["problems"].append(f"Bảng phân vùng ME báo {n} phân vùng - bảng hỏng")
            n = 0
        v = None
        lay = cse_layout(me) if fpt > 0x10 else None
        base = lay["data"] if lay else 0  # CSME 12+: vị trí phân vùng tính từ đầu phân vùng dữ liệu
        out["layout"] = "CSE (ME 12+)" if lay else "FPT"
        for i in range(n):
            e = fpt + hlen + i * 0x20
            if e + 0x20 > len(me):
                break
            name = me[e:e + 4].rstrip(b"\x00").decode("ascii", "replace")
            off, size = struct.unpack_from("<II", me, e + 8)
            valid = me[e + 0x1F] != 0xFF
            p = {"name": name, "offset": base + off if off != 0xFFFFFFFF else off, "size": size, "valid": valid, "note": PART_NOTE.get(name, "")}
            off = p["offset"]
            if size and off != 0xFFFFFFFF and valid:
                if off + size > len(me):
                    p["state"] = "Vượt ra ngoài vùng ME"
                    out["problems"].append(f"Phân vùng {name} vượt ra ngoài vùng ME")
                else:
                    chunk = me[off:off + size]
                    blank = chunk.count(0xFF) == len(chunk)
                    p["state"] = "Trống (toàn FF)" if blank else "Có dữ liệu"
                    if blank and name in ("FTPR", "MFS", "EFFS"):
                        out["problems"].append(f"Phân vùng {name} trống - ME sẽ không chạy" if name == "FTPR" else f"Phân vùng {name} trống - ME mất dữ liệu cấu hình")
                    if name == "FTPR" and not blank:
                        v = _mn2_version(me, off, off + min(size, 0x4000)) or v
            else:
                p["state"] = "Không dùng"
            out["partitions"].append(p)
        if lay:
            # code ME nằm trong các phân vùng khởi động BPDT (BP1 chính, BP2 dự phòng, BP3 phụ)
            for k, (bo, bs) in enumerate(lay["boot"]):
                for typ, off, size in bpdt_entries(me, bo, bs):
                    if not size:
                        continue
                    name = BPDT_NAMES.get(typ, f"BPDT {typ}")
                    p = {"name": name, "offset": bo + off, "size": size, "valid": True, "note": f"Boot partition {k + 1}" + (" · " + PART_NOTE[name] if name in PART_NOTE else "")}
                    if bo + off + size > len(me):
                        p["state"] = "Vượt ra ngoài vùng ME"
                        out["problems"].append(f"{name} (BP{k + 1}) vượt ra ngoài vùng ME")
                    else:
                        chunk = me[bo + off:bo + off + size]
                        blank = chunk.count(0xFF) == len(chunk) or chunk.count(0) == len(chunk)
                        p["state"] = "Trống (toàn FF)" if blank else "Có dữ liệu"
                        if blank and name in ("FTPR", "RBEP", "NFTP"):
                            out["problems"].append(f"Phân vùng {name} (boot partition {k + 1}) trống - ME sẽ không chạy")
                        if name == "FTPR" and not blank and not v:
                            v = _mn2_version(me, bo + off, bo + off + min(size, 0x8000))
                    out["partitions"].append(p)
            if not lay["boot"]:
                out["problems"].append("Không thấy phân vùng khởi động (BPDT) của ME - code ME hỏng hoặc bị ghi đè")
        elif not any(p["name"] == "FTPR" for p in out["partitions"]):
            out["problems"].append("Không thấy phân vùng FTPR (code chính của ME)")
        v = v or _mn2_version(me)
    if v:
        major, minor, hotfix, build = v
        out["version"] = f"{major}.{minor}.{hotfix}.{build}"
        out["family"] = "CSME" if major >= 11 else "ME"
        out["gen"] = me_gen(major, minor)
        out["major"] = major
    return out


def boot_guard(data, regions):
    r = bios_core.region_by_name(regions, "BIOS")
    area = data[r["start"]:r["end"] + 1] if r else data
    keym, acbp, fit = area.find(b"__KEYM__"), area.find(b"__ACBP__"), area.find(b"_FIT_   ")
    fit_types = []
    if fit != -1:
        n = struct.unpack_from("<I", area, fit + 8)[0] & 0xFFFFFF if fit + 16 <= len(area) else 0
        for i in range(1, min(n, 64)):
            e = fit + i * 16
            if e + 16 > len(area):
                break
            fit_types.append(area[e + 14] & 0x7F)
    has = keym != -1 or acbp != -1 or 0x0B in fit_types or 0x0C in fit_types
    return {"likely": has, "key_manifest": keym != -1, "boot_policy": acbp != -1, "fit": fit != -1,
            "note": ("Có Boot Guard (thấy Key Manifest / Boot Policy) - chỉ nạp BIOS gốc đúng model; vùng BIOS của máy khác hoặc BIOS đã sửa sẽ không lên"
                     if has else "Không thấy dấu hiệu Boot Guard trong vùng BIOS")}


def descriptor_access(data, me_major=None):
    sig = bios_core.find_descriptor(data)
    if sig is None:
        return None
    flmap1 = struct.unpack_from("<I", data, sig + 8)[0]
    fmba = (flmap1 & 0xFF) << 4
    if fmba + 12 > min(len(data), 0x1000):
        return None
    m1 = struct.unpack_from("<I", data, fmba)[0]
    # IFD v2 (100 series trở lên): đọc bit 8-19, ghi bit 20-31; v1: đọc 16-23, ghi 24-31
    v2 = me_major >= 11 if me_major else bool((m1 >> 8) & 0xFF)  # v1 để trống bit 8-15 (requester ID)
    rd, wr = (8, 20) if v2 else (16, 24)
    can = lambda base, i: bool(m1 >> (base + i) & 1)
    acc = {name: {"read": can(rd, i), "write": can(wr, i)} for i, name in enumerate(["Descriptor", "BIOS", "ME", "GbE"])}
    locked = not acc["ME"]["write"] or not acc["Descriptor"]["write"]
    return {"flmstr1": f"0x{m1:08X}", "ifd": "v2" if v2 else "v1", "cpu_access": acc, "locked": locked,
            "note": ("Descriptor đang KHÓA: từ Windows/EFI (FPT) không ghi được vùng ME/descriptor - phải nạp bằng máy nạp chip"
                     if locked else "Descriptor đang MỞ: BIOS/CPU ghi được cả vùng ME và descriptor")}


def two_chip(data):
    limits = raw_region_limits(data)
    top = max((l for _, _, l in limits), default=0) + 1
    if top > len(data):
        return {"needed_mb": round(top / 1048576, 2), "file_mb": round(len(data) / 1048576, 2),
                "note": f"Descriptor khai báo {top / 1048576:.0f} MB nhưng file chỉ {len(data) / 1048576:.0f} MB - máy dùng 2 chip (hoặc đọc thiếu): ghép file chip 1 + chip 2 rồi kiểm tra lại"}
    return None


def txe_in_bios(data, regions):
    """Atom Apollo / Gemini Lake (Celeron / Pentium N…): không có vùng ME, firmware TXE nằm đầu vùng BIOS (IFWI, bảng BPDT)."""
    r = bios_core.region_by_name(regions, "BIOS")
    if not r or r["end"] - r["start"] < 0x1000 or u32le(data, r["start"]) & 0xFFFF != 0x55AA:
        return None
    v = _mn2_version(data, r["start"], r["start"] + 0x400000)
    out = {"present": True, "fpt": None, "partitions": [], "version": None, "family": "TXE", "fit_version": None, "problems": [],
           "gen": "Atom Apollo Lake / Gemini Lake (Celeron / Pentium N) · TXE nằm trong vùng BIOS", "layout": "IFWI"}
    for typ, off, size in bpdt_entries(data, r["start"], r["end"] - r["start"] + 1):
        if size and r["start"] + off + size <= len(data):
            chunk = data[r["start"] + off:r["start"] + off + size]
            blank = chunk.count(0xFF) == len(chunk)
            name = BPDT_NAMES.get(typ, f"BPDT {typ}")
            out["partitions"].append({"name": name, "offset": off, "size": size, "valid": True, "state": "Trống (toàn FF)" if blank else "Có dữ liệu", "note": "Trong vùng BIOS"})
            if blank and name in ("FTPR", "RBEP", "IBBP"):
                out["problems"].append(f"Phân vùng {name} (trong vùng BIOS) trống - máy sẽ không lên")
    if v:
        out["version"] = ".".join(map(str, v))
        out["major"] = v[0]
    return out


def intel_report(data):
    regions = bios_core.parse_regions(data)
    if regions is None:
        return {"intel": False}
    me = me_details(data, regions) or txe_in_bios(data, regions)
    return {
        "intel": True,
        "me": me,
        "boot_guard": boot_guard(data, regions),
        "descriptor": descriptor_access(data, me.get("major") if me else None),
        "two_chip": two_chip(data),
    }


def replace_me(target, me_file):
    """Thay vùng ME của target bằng ME sạch. me_file: dump đầy đủ (lấy vùng ME của nó) hoặc file chỉ có vùng ME."""
    rt = bios_core.parse_regions(target)
    if rt is None:
        raise ValueError("File cần sửa không có Flash Descriptor")
    r = bios_core.region_by_name(rt, "ME")
    if not r:
        raise ValueError("File cần sửa không có vùng ME")
    rs = bios_core.parse_regions(me_file)
    if rs is not None:
        src_r = bios_core.region_by_name(rs, "ME")
        if not src_r:
            raise ValueError("File ME sạch có descriptor nhưng không có vùng ME")
        src = me_file[src_r["start"]:src_r["end"] + 1]
    else:
        src = me_file
    if find_fpt(src) is None:
        raise ValueError("File ME sạch không có bảng phân vùng $FPT - không phải vùng ME")
    if len(src) > r["size"]:
        raise ValueError(f"File ME sạch ({len(src)} byte) lớn hơn vùng ME của máy ({r['size']} byte)")
    old_v = _mn2_version(target[r["start"]:r["end"] + 1])
    new_v = _mn2_version(src)
    warnings = []
    if old_v and new_v and old_v[:2] != new_v[:2]:
        warnings.append(f"ME sạch là {'.'.join(map(str, new_v))}, ME cũ của máy là {'.'.join(map(str, old_v))} - khác đời (major.minor): máy có thể không nhận")
    if len(src) < r["size"]:
        warnings.append(f"File ME sạch nhỏ hơn vùng ME ({len(src)} / {r['size']} byte) - phần dư đã điền FF")
    out = bytearray(target)
    out[r["start"]:r["end"] + 1] = src + b"\xff" * (r["size"] - len(src))
    return bytes(out), {"old_version": ".".join(map(str, old_v)) if old_v else None,
                        "new_version": ".".join(map(str, new_v)) if new_v else None, "warnings": warnings}
