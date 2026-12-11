# Descriptor kiểu FIT (Intel Flash Image Tool): bản đồ descriptor, cấu hình chip, quyền đọc/ghi từng master,
# mở / khóa descriptor, bit HAP (tắt ME, CSME 11+), đặt MAC GbE.
import struct

import bios_core
import bios_info
import bios_intel

MASTERS = {1: "CPU / BIOS", 2: "ME", 3: "GbE (LAN)", 4: "Reserved", 5: "EC"}
DENS = {0: "512 KB", 1: "1 MB", 2: "2 MB", 3: "4 MB", 4: "8 MB", 5: "16 MB", 6: "32 MB", 7: "64 MB", 0xF: "không dùng"}
# Bộ quyền "khóa như máy hãng" (theo vùng: 0 Descriptor, 1 BIOS, 2 ME, 3 GbE)
LOCK = {1: ({0, 1, 3}, {1, 3}), 2: ({0, 2, 3}, {2}), 3: ({0, 3}, {3})}


def u32(b, o): return struct.unpack_from("<I", b, o)[0]


def _layout(data):
    sig = bios_core.find_descriptor(data)
    if sig is None:
        raise ValueError("Không có Flash Descriptor (không phải dump chip Intel đầy đủ)")
    m0, m1, m2 = u32(data, sig + 4), u32(data, sig + 8), u32(data, sig + 12)
    return {"sig": sig, "fcba": (m0 & 0xFF) << 4, "nc": ((m0 >> 8) & 3) + 1, "frba": ((m0 >> 16) & 0xFF) << 4, "nr": (m0 >> 24) & 7,
            "fmba": (m1 & 0xFF) << 4, "nm": ((m1 >> 8) & 7) + 1, "fpsba": ((m1 >> 16) & 0xFF) << 4, "isl": (m1 >> 24) & 0xFF,
            "fmsba": (m2 & 0xFF) << 4, "msl": (m2 >> 8) & 0xFF}


# Vị trí bit HAP (tắt ME) theo đời chipset — theo coreboot ifdtool (csme_strap_words):
# CSME 11–14 (100–400 series): PCHSTRP0 bit 16. Alder / Raptor Lake (CSME 16): theo số strap PCH (PSL = FLMAP1 bit 24–31):
# PSL 70 → word 31 (ADP-P/N), 114 → word 52 (ADP-S A0), 115 → word 55 (ADP-S B0 / RPL-S).
# Đời khác (CSME 15 Tiger Lake, 18+ Meteor Lake…) chưa có nguồn chắc chắn → không cho sửa (ghi nhầm bit có thể làm máy không lên).
HAP_ADL = {70: 31, 114: 52, 115: 55}


def hap_word(me_major, psl):
    if not me_major:
        return None
    if 11 <= me_major <= 14:
        return 0
    if me_major == 16:
        return HAP_ADL.get(psl)
    return None


def _v2(data):
    regs = bios_core.parse_regions(data) or []
    me = bios_intel.me_details(data, regs) if regs else None
    if me and me.get("major"):
        return me["major"] >= 11, me
    L = _layout(data)
    return bool((u32(data, L["fmba"]) >> 8) & 0xFF), me


def describe(data):
    L = _layout(data)
    v2, me = _v2(data)
    rd, wr, nreg = (8, 20, 12) if v2 else (16, 24, 8)
    flcomp = u32(data, L["fcba"])
    dens = [flcomp & 0xF, (flcomp >> 4) & 0xF] if v2 else [flcomp & 7, (flcomp >> 3) & 7]
    chips = [DENS.get(d, f"mã {d}") for d in dens[:L["nc"]]]
    regions = bios_core.parse_regions(data) or []
    names = [r["name"] for r in regions]
    masters = []
    for i in range(1, min(L["nm"], 5) + 1):
        off = L["fmba"] + (i - 1) * 4
        if off + 4 > 0x1000:
            break
        v = u32(data, off)
        masters.append({"id": i, "name": MASTERS.get(i, f"Master {i}"), "value": f"0x{v:08X}", "off": off,
                        "read": [r for r in range(nreg) if v >> (rd + r) & 1], "write": [r for r in range(nreg) if v >> (wr + r) & 1]})
    hap, hap_off, hap_note = None, None, None
    word = hap_word(me and me.get("major"), L["isl"]) if v2 else None
    if word is not None and L["isl"] > word and L["fpsba"] + word * 4 + 4 <= 0x1000:
        hap_off = L["fpsba"] + word * 4
        hap = bool(u32(data, hap_off) >> 16 & 1)
    elif v2:
        hap_note = (f"HAP: chưa hỗ trợ đời ME {me.get('version')} (PSL {L['isl']}) — chỉnh bằng Intel FIT"
                    if me and me.get("major") else "HAP: không xác định được đời ME")
    return {"ifd": "v2 (100 series trở lên)" if v2 else "v1 (trước 100 series)", "v2": v2, "layout": L, "chips": chips,
            "regions": regions, "region_names": names + [], "region_count": nreg, "masters": masters,
            "region_labels": bios_core.REGION_NAMES[:nreg], "hap": hap, "hap_off": hap_off, "hap_note": hap_note, "straps": L["isl"],
            "me": me and {k: me.get(k) for k in ("version", "gen")}, "mac": bios_info._fmt_mac(bios_info.read_mac(data, regions))}


def apply(data, spec):
    d = describe(data)
    L, v2 = d["layout"], d["v2"]
    rd, wr = (8, 20) if v2 else (16, 24)
    keep = 0xFF if v2 else 0xFFFF  # bit thấp: requester ID (v1) / reserved (v2)
    out, log = bytearray(data), []
    preset = spec.get("preset")
    for m in d["masters"]:
        cur = u32(data, m["off"])
        if preset == "unlock":
            new = (cur & keep) | (0xFFF << rd if v2 else 0xFF << rd) | (0xFFF << wr if v2 else 0xFF << wr)
        elif preset == "lock" and m["id"] in LOCK:
            r, w = LOCK[m["id"]]
            new = cur & keep
            for x in r:
                new |= 1 << (rd + x)
            for x in w:
                new |= 1 << (wr + x)
        elif str(m["id"]) in (spec.get("masters") or {}):
            want = spec["masters"][str(m["id"])]
            new = cur & keep
            for x in want.get("read", []):
                if 0 <= int(x) < d["region_count"]:
                    new |= 1 << (rd + int(x))
            for x in want.get("write", []):
                if 0 <= int(x) < d["region_count"]:
                    new |= 1 << (wr + int(x))
        else:
            continue
        new &= 0xFFFFFFFF
        if new != cur:
            struct.pack_into("<I", out, m["off"], new)
            log.append({"field": f"FLMSTR{m['id']} ({m['name']})", "before": f"0x{cur:08X}", "after": f"0x{new:08X}"})
    if spec.get("hap") is not None and d["hap"] is not None and bool(spec["hap"]) != d["hap"]:
        o = d["hap_off"]
        cur = u32(out, o)
        new = cur | (1 << 16) if spec["hap"] else cur & ~(1 << 16)
        struct.pack_into("<I", out, o, new)
        log.append({"field": f"HAP (PCHSTRP{(o - L['fpsba']) // 4} bit 16)", "before": "bật" if d["hap"] else "tắt", "after": "bật — ME dừng sau khi khởi động" if spec["hap"] else "tắt — ME chạy bình thường"})
    if spec.get("mac"):
        p = bios_info.Plan(bytes(out), bytes(out))
        p.mac(spec["mac"])
        if p.warnings and not p.changes:
            raise ValueError(p.warnings[0])
        out = p.out
        log += [{"field": c["field"], "before": c["before"], "after": c["after"]} for c in p.changes]
    if not log:
        raise ValueError("Không có gì thay đổi")
    return bytes(out), log
