# BIOS VGA: đọc file ROM card rời (hoặc tìm ROM VGA nằm trong BIOS laptop), sửa công suất / xung / điện áp
# cho AMD Polaris (RX 470/480/570/580/590, RX 460/560/550...) và tự tính lại checksum.
# NVIDIA GTX 10xx trở lên: BIOS có chữ ký số -> chỉ đọc thông tin, không sửa.
import re
import struct

VENDORS = {0x10DE: "NVIDIA", 0x1002: "AMD", 0x8086: "Intel"}
CODE_TYPES = {0: "Legacy (x86)", 1: "Open Firmware", 3: "UEFI (GOP)"}

AMD_NAMES = {
    0x67DF: "Polaris 10/20/30 — RX 470/480/570/580/590", 0x6FDF: "Polaris 20 — RX 580 2048SP",
    0x67EF: "Polaris 11 — RX 460/560 / laptop RX 460M-560X", 0x67FF: "Polaris 21 — RX 560/550",
    0x699F: "Polaris 12 — RX 540/550", 0x6987: "Polaris 12 — RX 540X/550X (laptop)", 0x6981: "Polaris 12 — Pro/WX",
    0x687F: "Vega 10 — RX Vega 56/64", 0x731F: "Navi 10 — RX 5600/5700", 0x7340: "Navi 14 — RX 5500",
    0x73BF: "Navi 21 — RX 6800/6900", 0x73DF: "Navi 22 — RX 6700", 0x73FF: "Navi 23 — RX 6600",
}
NV_FAMILY = [
    ((0x0FC0, 0x12BF), "Kepler (GTX 6xx/7xx)", "old"),
    ((0x1340, 0x143F), "Maxwell (GTX 750/9xx)", "old"),
    ((0x15F0, 0x15FF), "Pascal (Tesla/Quadro)", "signed"),
    ((0x1617, 0x17FF), "Maxwell (GTX 9xx)", "old"),
    ((0x1B00, 0x1DFF), "Pascal (GTX 10xx / MX)", "signed"),
    ((0x1E00, 0x1FFF), "Turing (RTX 20xx / GTX 16xx)", "signed"),
    ((0x2180, 0x21FF), "Turing (GTX 16xx)", "signed"),
    ((0x2200, 0x25FF), "Ampere (RTX 30xx)", "signed"),
    ((0x2600, 0x28FF), "Ada (RTX 40xx)", "signed"),
    ((0x2900, 0x2FFF), "Blackwell (RTX 50xx)", "signed"),
]

# Giới hạn an toàn khi sửa Polaris
LIMITS = {"tdp": (20, 300), "tdc": (20, 300), "max_power": (20, 350), "power_limit_pct": (0, 50),
          "tjmax": (60, 105), "shutdown_temp": (70, 110), "sclk": (200, 1700), "mclk": (300, 2600), "vddc": (650, 1250)}


def u8(b, o): return b[o]
def u16(b, o): return struct.unpack_from("<H", b, o)[0]
def u32(b, o): return struct.unpack_from("<I", b, o)[0]


def _image_at(data, off):
    if data[off:off + 2] != b"\x55\xaa" or off + 0x1A > len(data):
        return None
    p = u16(data, off + 0x18)
    if not 0x1A <= p < 0x10000 or off + p + 0x18 > len(data) or data[off + p:off + p + 4] != b"PCIR":
        return None
    vendor, device = u16(data, off + p + 4), u16(data, off + p + 6)
    length = u16(data, off + p + 0x10) * 512
    if not length or off + length > len(data):
        return None
    code = data[off + p + 0x14]
    img = data[off:off + length]
    return {"offset": off, "length": length, "vendor": vendor, "device": device, "pcir": p,
            "class": data[off + p + 0x0F], "code_type": code, "code_name": CODE_TYPES.get(code, f"Loại {code}"),
            "last": bool(data[off + p + 0x15] & 0x80),
            "checksum_ok": (sum(img) & 0xFF) == 0 if code == 0 else None}


def find_roms(data, limit=8):
    """Các chuỗi ROM VGA (legacy + UEFI GOP liền nhau) trong file. Card rời: thường 1 chuỗi ở đầu file."""
    chains, used, pos = [], set(), data.find(b"\x55\xaa")
    while pos != -1 and len(chains) < limit:
        if pos not in used:
            img = _image_at(data, pos)
            if img and img["vendor"] in (0x10DE, 0x1002) and img["class"] == 0x03:
                imgs, off = [img], pos + img["length"]
                while not imgs[-1]["last"]:
                    nxt = _image_at(data, off)
                    if not nxt:
                        break
                    imgs.append(nxt)
                    off += nxt["length"]
                for i in imgs:
                    used.add(i["offset"])
                chains.append({"offset": pos, "length": off - pos, "images": imgs})
        pos = data.find(b"\x55\xaa", pos + 1)
    return chains


# ---------- NVIDIA ----------
def nv_family(device):
    for (lo, hi), name, kind in NV_FAMILY:
        if lo <= device <= hi:
            return name, kind
    return "Không rõ đời", "unknown"


def nv_info(rom):
    out = {"version": None, "names": []}
    bit = rom.find(b"\xff\xb8BIT\x00")
    if bit != -1 and bit + 12 <= len(rom):
        hsize, tsize, n = rom[bit + 8], rom[bit + 9], rom[bit + 10]
        for i in range(min(n, 64)):
            t = bit + hsize + i * tsize
            if t + 6 > len(rom):
                break
            tid, ptr = rom[t], u16(rom, t + 4)
            if tid == 0x42 and ptr + 5 <= len(rom):  # 'B' BIOSDATA
                v, oem = u32(rom, ptr), rom[ptr + 4]
                out["version"] = f"{v >> 24 & 0xFF:02X}.{v >> 16 & 0xFF:02X}.{v >> 8 & 0xFF:02X}.{v & 0xFF:02X}.{oem:02X}"
    names = re.findall(rb"[ -~]{6,60}", rom[:0x40000])
    seen = []
    for s in names:
        t = s.decode().strip()
        if re.search(r"GeForce|Quadro|TITAN|RTX|GTX|NVIDIA [A-Z]", t) and t not in seen:
            seen.append(t)
    out["names"] = seen[:5]
    return out


# ---------- AMD ATOM / Polaris ----------
def atom_tables(rom):
    if len(rom) < 0x50:
        return None
    hdr = u16(rom, 0x48)
    if hdr + 36 > len(rom) or rom[hdr + 4:hdr + 8] != b"ATOM":
        return None
    master_data = u16(rom, hdr + 32)
    boot = u16(rom, hdr + 16)
    msg = rom[boot:boot + 120].split(b"\x00")[0].decode("ascii", "replace").strip() if boot < len(rom) else ""
    pp = u16(rom, master_data + 4 + 15 * 2) if master_data + 4 + 32 <= len(rom) else 0
    return {"header": hdr, "master_data": master_data, "bootup": re.sub(r"\s+", " ", msg), "powerplay": pp}


def polaris_pp(rom):
    """Đọc bảng PowerPlay kiểu Tonga/Polaris (định dạng 7). Trả về dict giá trị + vị trí từng ô (để ghi)."""
    t = atom_tables(rom)
    if not t or not t["powerplay"] or t["powerplay"] + 65 > len(rom):
        return None
    pp = t["powerplay"]
    if rom[pp + 2] != 7:
        return {"unsupported": f"Bảng PowerPlay định dạng {rom[pp + 2]} - chỉ hỗ trợ Polaris (định dạng 7)"}
    size = u16(rom, pp + 5)
    off = lambda o: u16(rom, pp + o)
    ok = lambda o, n=1: o and pp + o + n <= len(rom) and o + n <= size + 0x400
    v, slot = {}, {}

    def field(key, at, kind="H"):
        slot[key] = (at, kind)
        v[key] = struct.unpack_from("<" + kind, rom, at)[0]

    field("power_limit_pct", pp + 31)
    v["max_od_sclk"], v["max_od_mclk"] = u32(rom, pp + 23) // 100, u32(rom, pp + 27) // 100
    pt = off(57)
    if ok(pt, 25):
        b = pp + pt
        v["powertune_rev"] = rom[b]
        field("tdp", b + 1); field("tdc", b + 5); field("max_power", b + 15); field("tjmax", b + 17); field("shutdown_temp", b + 23)
    sc = off(45)
    v["sclk"] = []
    if ok(sc, 2):
        b = pp + sc
        rev, n = rom[b], rom[b + 1]
        es = 15 if rev >= 1 else 11
        for i in range(min(n, 16)):
            e = b + 2 + i * es
            if e + es > len(rom):
                break
            slot[f"sclk{i}"] = (e + 3, "I")
            v["sclk"].append({"mhz": u32(rom, e + 3) // 100, "vddc_index": rom[e]})
    mc = off(43)
    v["mclk"] = []
    if ok(mc, 2):
        b = pp + mc
        for i in range(min(rom[b + 1], 16)):
            e = b + 2 + i * 13
            if e + 13 > len(rom):
                break
            slot[f"mclk{i}"] = (e + 7, "I")
            v["mclk"].append({"mhz": u32(rom, e + 7) // 100, "vddci": u16(rom, e + 1), "mvdd": u16(rom, e + 5)})
    vl = off(47)
    v["vddc"] = []
    if ok(vl, 2):
        b = pp + vl
        for i in range(min(rom[b + 1], 32)):
            e = b + 2 + i * 8
            if e + 8 > len(rom):
                break
            slot[f"vddc{i}"] = (e, "H")
            mv = u16(rom, e)
            v["vddc"].append({"mv": mv, "auto": mv >= 0xFF00})  # 0xFF01.. = điện áp tự động (EVV) theo chip
    fan = off(37)
    if ok(fan, 30) and rom[pp + fan] >= 8:
        b = pp + fan
        v["fan"] = {"t_min": u16(rom, b + 2) / 100, "t_med": u16(rom, b + 4) / 100, "t_high": u16(rom, b + 6) / 100,
                    "t_max": u16(rom, b + 14) / 100, "pwm_min": u16(rom, b + 8) / 100, "pwm_high": u16(rom, b + 12) / 100,
                    "rpm_max": u16(rom, b + 21), "target_temp": rom[b + 27]}
    return {"values": v, "slots": slot, "pp_offset": pp, "bootup": t["bootup"]}


def describe(data):
    chains = find_roms(data)
    out = []
    for c in chains:
        first = c["images"][0]
        rom = data[c["offset"]:c["offset"] + first["length"]]
        item = {**{k: c[k] for k in ("offset", "length")}, "images": c["images"],
                "vendor_name": VENDORS.get(first["vendor"], hex(first["vendor"])), "device": f"{first['device']:04X}",
                "vendor": f"{first['vendor']:04X}", "editable": False}
        if first["vendor"] == 0x10DE:
            fam, kind = nv_family(first["device"])
            item.update(family=fam, nvidia=nv_info(rom),
                        edit_note={"signed": "BIOS có chữ ký số của NVIDIA (GTX 10xx trở lên): sửa công suất/xung thì card không nhận - không sửa được",
                                   "old": "Đời cũ (Kepler/Maxwell) sửa được bằng tool chuyên dụng; web chưa hỗ trợ sửa đời này (cần file thật để làm)",
                                   "unknown": "Chưa rõ đời card - chỉ đọc thông tin"}[kind])
        else:
            item["family"] = AMD_NAMES.get(first["device"], "AMD (chưa có trong danh sách)")
            pp = polaris_pp(rom)
            if pp and "values" in pp:
                item.update(editable=True, polaris=pp["values"], bootup=pp["bootup"])
            else:
                item["edit_note"] = (pp or {}).get("unsupported") or "Không đọc được bảng công suất (PowerPlay) - chỉ hỗ trợ sửa Polaris"
                t = atom_tables(rom)
                item["bootup"] = t["bootup"] if t else None
        out.append(item)
    return {"roms": out, "size": len(data), "embedded": bool(out) and data[:4] != b"NVGI" and (out[0]["offset"] > 0x10000 or len(data) >= 2 * 1024 * 1024)}


def _clamp_check(key, val):
    base = re.sub(r"\d+$", "", key)
    lo, hi = LIMITS[base]
    if not lo <= val <= hi:
        raise ValueError(f"{key}: {val} nằm ngoài giới hạn an toàn {lo}–{hi}")


def edit_polaris(data, offset, changes):
    """changes: {tdp, tdc, max_power, power_limit_pct, tjmax, shutdown_temp, sclk:[MHz], mclk:[MHz], vddc:[mV]} (None = giữ)."""
    img = _image_at(data, offset)
    if not img or img["vendor"] != 0x1002 or img["code_type"] != 0:
        raise ValueError("Không thấy ROM AMD legacy ở vị trí này")
    rom = bytearray(data[offset:offset + img["length"]])
    pp = polaris_pp(bytes(rom))
    if not pp or "slots" not in pp:
        raise ValueError((pp or {}).get("unsupported") or "Không đọc được bảng PowerPlay Polaris")
    slots, before, log = pp["slots"], pp["values"], []

    def put(key, val, raw, label, unit):
        at, kind = slots[key]
        cur = struct.unpack_from("<" + kind, rom, at)[0]
        if cur != raw:
            struct.pack_into("<" + kind, rom, at, raw)
            log.append({"field": label, "before": f"{_disp(cur, kind, key)} {unit}", "after": f"{val} {unit}"})

    labels = {"tdp": ("TDP", "W"), "tdc": ("TDC", "A"), "max_power": ("Công suất tối đa", "W"),
              "power_limit_pct": ("Giới hạn công suất OD", "%"), "tjmax": ("Nhiệt độ tối đa", "°C"), "shutdown_temp": ("Nhiệt độ tự tắt", "°C")}
    for k, (label, unit) in labels.items():
        if changes.get(k) is not None and k in slots:
            val = int(changes[k]); _clamp_check(k, val); put(k, val, val, label, unit)
    for kind, unit, scale in (("sclk", "MHz", 100), ("mclk", "MHz", 100), ("vddc", "mV", 1)):
        for i, val in enumerate(changes.get(kind) or []):
            if val is None or f"{kind}{i}" not in slots:
                continue
            val = int(val)
            if kind == "vddc" and before["vddc"][i]["auto"]:
                if val == before["vddc"][i]["mv"]:
                    continue
            _clamp_check(f"{kind}{i}", val)
            put(f"{kind}{i}", val, val * scale, {"sclk": f"Xung GPU mức {i}", "mclk": f"Xung RAM mức {i}", "vddc": f"Điện áp GPU #{i}"}[kind], unit)
    if not log:
        raise ValueError("Không có giá trị nào thay đổi")
    old_sum = rom[0x21]
    rom[0x21] = 0
    rom[0x21] = (-sum(rom)) & 0xFF
    log.append({"field": "Checksum ROM (0x21)", "before": f"0x{old_sum:02X}", "after": f"0x{rom[0x21]:02X}"})
    out = bytearray(data)
    out[offset:offset + len(rom)] = rom
    return bytes(out), log


def _disp(raw, kind, key):
    if key.startswith("vddc") and raw >= 0xFF00:
        return f"tự động (EVV {raw})"
    return raw // 100 if key.startswith(("sclk", "mclk")) else raw


def extract(data, offset):
    c = next((c for c in find_roms(data) if c["offset"] == offset), None)
    if not c:
        raise ValueError("Không thấy ROM VGA ở vị trí này")
    return data[offset:offset + c["length"]]


def replace(data, offset, new_rom):
    c = next((c for c in find_roms(data) if c["offset"] == offset), None)
    if not c:
        raise ValueError("Không thấy ROM VGA ở vị trí này trong file BIOS")
    nc = find_roms(new_rom)
    if not nc or (nc[0]["offset"] != 0 and new_rom[:4] != b"NVGI"):  # NVGI = bản dump nvflash / TechPowerUp có header
        raise ValueError("File ROM VGA mới không hợp lệ (không bắt đầu bằng 55 AA / PCIR)")
    a, b = c["images"][0], nc[0]["images"][0]
    if (a["vendor"], a["device"]) != (b["vendor"], b["device"]):
        raise ValueError(f"ROM mới là {b['vendor']:04X}:{b['device']:04X}, ROM trong máy là {a['vendor']:04X}:{a['device']:04X} - khác chip, không thay")
    rom = new_rom[nc[0]["offset"]:nc[0]["offset"] + nc[0]["length"]]
    if len(rom) > c["length"]:
        raise ValueError(f"ROM mới ({len(rom)} byte) lớn hơn chỗ chứa trong BIOS ({c['length']} byte)")
    warnings = []
    if len(rom) < c["length"]:
        warnings.append(f"ROM mới nhỏ hơn chỗ cũ ({len(rom)} / {c['length']} byte) - phần dư điền FF")
    out = bytearray(data)
    out[offset:offset + c["length"]] = rom + b"\xff" * (c["length"] - len(rom))
    return bytes(out), warnings


# ---------- So sánh 2 ROM VGA trước khi nạp ----------
NV_MEM = {0: "DDR2", 1: "DDR3", 2: "GDDR3", 3: "GDDR5", 6: "HBM2", 9: "GDDR6"}
AMD_MEM_VENDOR = {1: "Samsung", 2: "Infineon", 3: "Elpida", 4: "Etron", 5: "Nanya", 6: "Hynix", 7: "Mosel", 8: "Winbond", 9: "ESMT", 0xF: "Micron"}
AMD_MEM_TYPE = {0x30: "DDR3", 0x40: "GDDR4", 0x50: "GDDR5", 0x60: "GDDR6", 0x80: "HBM"}
PN_VENDOR = (("K4", "Samsung"), ("H5", "Hynix"), ("H56", "Hynix"), ("MT", "Micron"), ("D9", "Micron"), ("EDW", "Elpida"), ("EDJ", "Elpida"))
SUBSYS = {0x1043: "ASUS", 0x1462: "MSI", 0x1458: "Gigabyte", 0x3842: "EVGA", 0x19DA: "Zotac", 0x1569: "Palit", 0x1B4C: "KFA2/Galax",
          0x10B0: "Gainward", 0x174B: "Sapphire", 0x1682: "XFX", 0x148C: "PowerColor", 0x1849: "ASRock", 0x7377: "Colorful",
          0x10DE: "NVIDIA (mẫu chuẩn)", 0x1002: "AMD (mẫu chuẩn)", 0x1028: "Dell", 0x103C: "HP", 0x17AA: "Lenovo", 0x1025: "Acer",
          0x1558: "Clevo", 0x152D: "Quanta", 0x1D05: "Tongfang", 0x144D: "Samsung", 0x1179: "Toshiba", 0x104D: "Sony", 0x1B0A: "Pegatron"}


def _bit_tokens(rom):
    bit = rom.find(b"\xff\xb8BIT\x00")
    if bit == -1 or bit + 12 > len(rom):
        return {}
    hs, ts, n = rom[bit + 8], rom[bit + 9], rom[bit + 10]
    out = {}
    for i in range(min(n, 64)):
        t = bit + hs + i * ts
        if t + 6 > len(rom):
            break
        out.setdefault(chr(rom[t]), (rom[t + 1], u16(rom, t + 4)))
    return out


def nv_straps(rom):
    """Bảng strap RAM (BIT 'M' → bảng M0203): loại RAM cho từng strap 0-15; None = strap bỏ trống (không hỗ trợ)."""
    ver, ptr = _bit_tokens(rom).get("M", (0, 0))
    if ver != 2 or not ptr or ptr + 5 > len(rom):
        return None
    tbl = u16(rom, ptr + 3)
    if not tbl or tbl + 4 > len(rom) or rom[tbl] != 0x10:
        return None
    hdr, ln, cnt = rom[tbl + 1], rom[tbl + 2], rom[tbl + 3]
    if not ln or cnt > 16:
        return None
    out = []
    for i in range(cnt):
        e = tbl + hdr + i * ln
        if e >= len(rom):
            break
        t = rom[e] & 0x0F
        out.append(None if t == 0x0F else NV_MEM.get(t, f"loại {t}"))
    return out


def amd_memory(rom):
    """Danh sách RAM ROM AMD hỗ trợ (bảng VRAM_Info): [{vendor, pn, type}]."""
    t = atom_tables(rom)
    out = []
    if t and t["master_data"] + 4 + 29 * 2 <= len(rom):
        vi = u16(rom, t["master_data"] + 4 + 28 * 2)
        if vi and vi + 20 < len(rom) and (rom[vi + 2], rom[vi + 3]) in ((2, 1), (2, 2)):
            p, end = vi + 20, vi + u16(rom, vi)
            for _ in range(min(rom[vi + 16], 16)):
                sz = u16(rom, p + 4) if p + 6 <= len(rom) else 0
                if sz < 45 or p + sz > min(end, len(rom)):
                    break
                pn = rom[p + 44:p + sz].split(b"\0")[0].decode("ascii", "replace").strip()
                out.append({"vendor": AMD_MEM_VENDOR.get(rom[p + 28] & 0xF, "?"), "pn": pn, "type": AMD_MEM_TYPE.get(rom[p + 11], f"{rom[p + 11]:02X}")})
                p += sz
    if not out:  # đời khác (Navi…): dò mã chip RAM trong ROM
        for m in sorted(set(re.findall(rb"(?:K4[GZU]|H5G|H56|MT61|MT51|EDW)[0-9A-Z]{6,12}", rom))):
            out.append({"vendor": "?", "pn": m.decode(), "type": "?"})
    for m in out:
        if m["vendor"] == "?":
            m["vendor"] = next((v for p, v in sorted(PN_VENDOR, key=lambda x: -len(x[0])) if m["pn"].startswith(p)), "?")
    return out


def rom_profile(data, offset=None):
    chains = find_roms(data)
    c = chains[0] if offset is None and chains else next((c for c in chains if c["offset"] == offset), None)
    if not c:
        raise ValueError("Không thấy ROM VGA " + ("ở vị trí này" if offset is not None else "trong file") + " (phải bắt đầu bằng 55 AA / PCIR)")
    first = c["images"][0]
    rom = data[c["offset"]:c["offset"] + first["length"]]
    p = {"offset": c["offset"], "length": c["length"], "file_size": len(data), "vendor": first["vendor"], "device": first["device"],
         "chip": f"{first['vendor']:04X}:{first['device']:04X}", "gop": any(i["code_type"] == 3 for i in c["images"]),
         "checksum_ok": all(i["checksum_ok"] is not False for i in c["images"]), "nvgi": data[:4] == b"NVGI",
         "subsys": None, "version": None, "name": None, "mem": None, "clocks": None}
    if first["vendor"] == 0x10DE:
        fam, _ = nv_family(first["device"])
        nv = nv_info(rom)
        sub = None
        if data[:4] == b"NVGI" and len(data) >= 0x10:
            sub = (u16(data, 0x0C), u16(data, 0x0E))
        elif rom[0x54:0x58] != b"PMID" and len(rom) >= 0x58:
            sub = (u16(rom, 0x54), u16(rom, 0x56))
        p.update(family=fam, version=nv["version"], name=" · ".join(nv["names"][:2]) or None, mem=nv_straps(rom), mem_kind="nv",
                 subsys=sub if sub and sub[0] not in (0, 0xFFFF) else None)
    else:
        t = atom_tables(rom)
        p.update(family=AMD_NAMES.get(first["device"], "AMD"), name=t["bootup"] if t else None, mem=amd_memory(rom), mem_kind="amd")
        if t:
            s = (u16(rom, t["header"] + 24), u16(rom, t["header"] + 26))
            p["subsys"] = s if s[0] not in (0, 0xFFFF) else None
        pp = polaris_pp(rom)
        if pp and "values" in pp:
            v = pp["values"]
            p["clocks"] = {"gpu": max((s["mhz"] for s in v["sclk"]), default=None), "mem": max((s["mhz"] for s in v["mclk"]), default=None),
                           "tdp": v.get("tdp"), "max_power": v.get("max_power")}
    if p["subsys"]:
        p["subsys_name"] = f"{SUBSYS.get(p['subsys'][0], 'hãng ' + format(p['subsys'][0], '04X'))} ({p['subsys'][0]:04X}:{p['subsys'][1]:04X})"
    return p


def _fmt_mem(p):
    if p["mem"] is None or p["mem"] == []:
        return "không đọc được"
    if p["mem_kind"] == "nv":
        used = [f"{i}:{t}" for i, t in enumerate(p["mem"]) if t]
        return "strap " + ", ".join(used) if used else "trống"
    return ", ".join(f"{m['pn'] or '(mặc định)'} {m['vendor']}" for m in p["mem"])


def compare(old, new, offset=None):
    """old = ROM đang có trên card (hoặc BIOS laptop chứa ROM VGA ở offset), new = ROM định nạp.
    Trả về {old, new, checks:[{level: ok|warn|bad|info, item, old, new, note}], verdict}."""
    a, b = rom_profile(old, offset), rom_profile(new)
    if b["offset"] != 0 and not b["nvgi"]:
        raise ValueError("File ROM mới không bắt đầu bằng ROM VGA — có thể là cả file BIOS laptop, hãy tách ROM VGA ra trước")
    checks = []

    def add(level, item, va, vb, note=""):
        checks.append({"level": level, "item": item, "old": va if va is not None else "—", "new": vb if vb is not None else "—", "note": note})

    same_chip = (a["vendor"], a["device"]) == (b["vendor"], b["device"])
    add("ok" if same_chip else "bad", "Chip GPU (mã PCI)", f"{a['chip']} {a['family']}", f"{b['chip']} {b['family']}",
        "" if same_chip else "Khác chip — nạp vào card không nhận / mất hình. KHÔNG nạp.")

    if a["subsys"] and b["subsys"]:
        same = a["subsys"] == b["subsys"]
        add("ok" if same else "warn", "Hãng / mẫu card (subsystem)", a["subsys_name"], b["subsys_name"],
            "" if same else "ROM của mẫu card khác (cross-flash): cổng xuất hình, quạt, mức nguồn có thể khác → mất cổng HDMI/DP, quạt chạy sai. "
            + ("nvflash sẽ báo lệch ID, phải nạp bằng nvflash -6." if a["vendor"] == 0x10DE else "Chỉ nạp khi chắc 2 card cùng thiết kế mạch."))
    else:
        add("info", "Hãng / mẫu card (subsystem)", a.get("subsys_name"), b.get("subsys_name"), "Không đọc được ở một bên — tự đối chiếu tên card.")

    # RAM
    if a["mem"] and b["mem"] and a["mem_kind"] == b["mem_kind"] == "nv":
        sa = {i: t for i, t in enumerate(a["mem"]) if t}
        sb = {i: t for i, t in enumerate(b["mem"]) if t}
        miss = [i for i in sa if i not in sb]
        diff = [i for i in sa if i in sb and sa[i] != sb[i]]
        if not miss and not diff:
            lvl, note = "ok", "ROM mới hỗ trợ đủ các strap RAM của ROM gốc."
        elif len(miss) + len(diff) == len(sa):
            lvl, note = "bad", "ROM mới không hỗ trợ strap RAM nào của ROM gốc — RAM trên card sẽ không chạy (treo, sọc màn hình). KHÔNG nạp."
        else:
            lvl = "warn"
            note = (f"ROM mới thiếu strap {', '.join(map(str, miss))}" if miss else "") + \
                   (("; " if miss else "") + f"strap {', '.join(map(str, diff))} khác loại RAM" if diff else "") + \
                   " — nếu card đang chạy strap đó (xem nvflash --version hoặc GPU-Z / mã chip RAM trên card) thì RAM sẽ lỗi."
        add(lvl, "RAM hỗ trợ (strap)", _fmt_mem(a), _fmt_mem(b), note)
    elif a["mem"] and b["mem"] and a["mem_kind"] == b["mem_kind"] == "amd":
        pa = {m["pn"] for m in a["mem"] if m["pn"]}
        pb = {m["pn"] for m in b["mem"] if m["pn"]}
        miss = sorted(pa - pb)
        if not miss:
            lvl, note = "ok", "ROM mới hỗ trợ đủ các chip RAM của ROM gốc."
        elif pa and not (pa & pb):
            lvl, note = "bad", "ROM mới không hỗ trợ chip RAM nào của ROM gốc — RAM trên card sẽ không chạy (treo, sọc, màn hình đen). KHÔNG nạp."
        else:
            lvl, note = "warn", f"ROM mới thiếu {', '.join(miss)} — đối chiếu mã in trên chip RAM của card: card dùng chip này thì không nạp."
        add(lvl, "Chip RAM hỗ trợ", _fmt_mem(a), _fmt_mem(b), note)
    else:
        add("info", "RAM hỗ trợ", _fmt_mem(a), _fmt_mem(b), "Không đọc được bảng RAM ở một bên — tự đối chiếu mã chip RAM trên card.")

    add("ok" if b["checksum_ok"] else "bad", "Checksum ROM mới", "đúng" if a["checksum_ok"] else "SAI", "đúng" if b["checksum_ok"] else "SAI",
        "" if b["checksum_ok"] else "ROM mới hỏng hoặc đã bị sửa dở. KHÔNG nạp.")

    if a["gop"] and not b["gop"]:
        add("warn", "Phần UEFI (GOP)", "có", "không có", "Máy tắt CSM / bật Secure Boot sẽ không lên hình lúc khởi động (vào Windows mới có hình).")
    else:
        add("ok", "Phần UEFI (GOP)", "có" if a["gop"] else "không", "có" if b["gop"] else "không")

    if a["offset"] == 0 or a["nvgi"]:  # file gốc là bản dump nguyên chip EEPROM của card (không phải BIOS laptop)
        if b["file_size"] > a["file_size"]:
            add("warn", "Dung lượng file", a["file_size"], b["file_size"],
                "ROM mới lớn hơn bản dump gốc — nếu bản gốc là dump nguyên chip thì không vừa EEPROM (nvflash/amdvbflash sẽ báo).")
        else:
            add("ok", "Dung lượng file", a["file_size"], b["file_size"])
    else:
        fit = b["length"] <= a["length"]
        add("ok" if fit else "bad", "Vừa chỗ trong BIOS", a["length"], b["length"], "" if fit else "ROM mới lớn hơn chỗ chứa trong BIOS — không thay được.")

    if a["version"] or b["version"]:
        add("info", "Phiên bản BIOS", a["version"], b["version"], "Cùng phiên bản." if a["version"] == b["version"] else "")
    if a["name"] or b["name"]:
        add("info", "Tên / chuỗi khởi động", a["name"], b["name"])
    if a["clocks"] and b["clocks"]:
        f = lambda c: f"GPU {c['gpu']} · RAM {c['mem']} MHz · TDP {c['tdp']} W"
        add("info", "Xung / công suất", f(a["clocks"]), f(b["clocks"]))

    bad = sum(c["level"] == "bad" for c in checks)
    warn = sum(c["level"] == "warn" for c in checks)
    verdict = "bad" if bad else "warn" if warn else "ok"
    strip = lambda p: {k: p[k] for k in ("chip", "family", "version", "offset", "length", "file_size")}
    return {"old": strip(a), "new": strip(b), "checks": checks, "verdict": verdict, "bad": bad, "warn": warn}
