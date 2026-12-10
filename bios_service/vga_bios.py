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
    ((0x1340, 0x143F), "Maxwell (GTX 750/9xxM)", "old"),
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
    return {"roms": out, "size": len(data), "embedded": bool(out) and (out[0]["offset"] > 0x10000 or len(data) >= 2 * 1024 * 1024)}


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
    if not nc or nc[0]["offset"] != 0:
        raise ValueError("File ROM VGA mới không hợp lệ (không bắt đầu bằng 55 AA / PCIR)")
    a, b = c["images"][0], nc[0]["images"][0]
    if (a["vendor"], a["device"]) != (b["vendor"], b["device"]):
        raise ValueError(f"ROM mới là {b['vendor']:04X}:{b['device']:04X}, ROM trong máy là {a['vendor']:04X}:{a['device']:04X} - khác chip, không thay")
    rom = new_rom[:nc[0]["length"]]
    if len(rom) > c["length"]:
        raise ValueError(f"ROM mới ({len(rom)} byte) lớn hơn chỗ chứa trong BIOS ({c['length']} byte)")
    warnings = []
    if len(rom) < c["length"]:
        warnings.append(f"ROM mới nhỏ hơn chỗ cũ ({len(rom)} / {c['length']} byte) - phần dư điền FF")
    out = bytearray(data)
    out[offset:offset + c["length"]] = rom + b"\xff" * (c["length"] - len(rom))
    return bytes(out), warnings
