# Đọc dump chip BIOS AMD (Ryzen, PSP): Embedded Firmware Structure (EFS), bảng PSP / BIOS directory (cấp 1, cấp 2, combo),
# kiểm checksum Fletcher-32, phân vùng trống, phiên bản AGESA → dòng CPU. Chỉ đọc — không sửa file.
# Tham khảo cấu trúc: coreboot util/amdfwtool, PSPTool.
import re
import struct

EFS_SIG = 0x55AA55AA
EFS_OFFSETS = (0xFA0000, 0xF20000, 0xE20000, 0xC20000, 0x820000, 0x020000)  # trong mỗi cửa sổ 16 MB
WIN = 0x1000000

PSP_TYPES = {
    0x00: "Khóa công khai AMD", 0x01: "PSP boot loader", 0x02: "PSP secure OS", 0x03: "PSP recovery boot loader",
    0x04: "PSP NVRAM (fTPM)", 0x05: "Khóa ký BIOS (RTM)", 0x06: "PSP secure OS (bản 2)", 0x08: "SMU firmware",
    0x09: "Khóa debug", 0x0A: "Khóa ký OEM", 0x0B: "Soft fuse", 0x0C: "PSP trustlet", 0x0D: "Khóa trustlet",
    0x10: "AGESA bootloader (ABL)", 0x12: "SMU firmware 2", 0x13: "PSP early unlock", 0x1A: "Ứng dụng PSP S3",
    0x20: "IP discovery", 0x21: "Khóa wrapped iKEK", 0x22: "Token unlock", 0x24: "Bảng bảo mật", 0x28: "Driver hệ thống",
    0x2A: "SMU firmware (DXIO)", 0x30: "ABL 0", 0x31: "ABL 1", 0x32: "ABL 2", 0x33: "ABL 3", 0x34: "ABL 4", 0x35: "ABL 5",
    0x36: "ABL 6", 0x37: "ABL 7", 0x38: "SEV", 0x39: "SEV driver", 0x3A: "Danh sách serial", 0x3C: "VBIOS / DXIO",
    0x40: "PSP directory cấp 2", 0x42: "DMCU", 0x44: "USB PHY", 0x45: "Bảng bảo mật TOS", 0x47: "DRTM TA",
    0x48: "PSP directory cấp 2 (A)", 0x49: "BIOS directory cấp 2 (A)", 0x4A: "PSP directory cấp 2 (B)", 0x4C: "SPL",
    0x4E: "MP2 firmware", 0x50: "Khóa SPL", 0x51: "Khóa SPL 2", 0x52: "Bảng SPL", 0x54: "PSP NVRAM (RPMC)",
    0x55: "SPL table", 0x5A: "MSMU", 0x5D: "MPIO", 0x64: "RAS", 0x71: "DMCUB", 0x73: "PSP boot loader AB",
    0x76: "RIB", 0x80: "OEM sys TA", 0x8C: "MPDMA TF",
}
BIOS_TYPES = {
    0x05: "Khóa ký BIOS", 0x07: "Chữ ký BIOS", 0x60: "APCB (cấu hình AGESA)", 0x61: "APOB", 0x62: "BIOS (code UEFI)",
    0x63: "APOB NV (dữ liệu dò RAM)", 0x64: "PMU code (train RAM)", 0x65: "PMU data (train RAM)", 0x66: "Microcode",
    0x67: "Core machine exceptions", 0x68: "APCB dự phòng", 0x69: "Ảnh EARLY VGA", 0x6A: "MP2 cấu hình",
    0x6B: "Thông tin bảo mật", 0x6D: "Volatile NVRAM", 0x70: "BIOS directory cấp 2",
}
# Tên AGESA → dòng CPU (gợi ý)
FAMILIES = [
    ("Picasso", "Ryzen 3000 laptop (Zen+) · FP5"), ("Raven", "Ryzen 2000 laptop (Zen) · FP5"), ("Dali", "Athlon / Ryzen 3 3x50 (Zen) · FP5"),
    ("Pollock", "Athlon / Ryzen 3 3x50 (Zen) · FT5"), ("Renoir", "Ryzen 4000 (Zen 2) · FP6 / AM4"), ("Lucienne", "Ryzen 5x00U (Zen 2) · FP6"),
    ("Cezanne", "Ryzen 5000 (Zen 3) · FP6 / AM4"), ("Barcelo", "Ryzen 5x25U / 7x30U (Zen 3) · FP6"), ("Rembrandt", "Ryzen 6000 / 7x35 (Zen 3+) · FP7"),
    ("Mendocino", "Ryzen / Athlon 7x20U (Zen 2) · FT6"), ("Phoenix", "Ryzen 7x40 / 8x40 (Zen 4) · FP7 / FP8"),
    ("HawkPoint", "Ryzen 8x45 / 200 series (Zen 4) · FP8"), ("Hawk", "Ryzen 8x45 / 200 series (Zen 4) · FP8"),
    ("Strix", "Ryzen AI 300 (Zen 5) · FP8"), ("Krackan", "Ryzen AI 300 (Zen 5) · FP8"), ("Dragon", "Ryzen 7045 HX (Zen 4) · FL1"),
    ("Raphael", "Ryzen 7000 desktop (Zen 4) · AM5"), ("Granite", "Ryzen 9000 desktop (Zen 5) · AM5"), ("ComboAm5", "Ryzen 7000/8000/9000 desktop · AM5"),
    ("ComboAm4", "Ryzen desktop AM4 (nhiều đời)"), ("ComboAM4", "Ryzen desktop AM4 (nhiều đời)"), ("Matisse", "Ryzen 3000 desktop (Zen 2) · AM4"),
    ("Vermeer", "Ryzen 5000 desktop (Zen 3) · AM4"), ("Pinnacle", "Ryzen 2000 desktop (Zen+) · AM4"), ("Summit", "Ryzen 1000 desktop (Zen) · AM4"),
    ("Stoney", "A-series / E-series (Stoney Ridge) · FT4"), ("Bristol", "A-series 9000 (Bristol Ridge)"), ("Carrizo", "A-series 8000 (Carrizo)"),
]


# firmware bắt buộc: trống là máy không lên (psp: False, bios: True)
CRITICAL = {False: {0x00, 0x01, 0x02, 0x03, 0x08, 0x12, 0x30, 0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x73},
            True: {0x60, 0x62, 0x64, 0x65}}


def u32(b, o): return struct.unpack_from("<I", b, o)[0]
def u64(b, o): return struct.unpack_from("<Q", b, o)[0]


def fletcher32(buf):
    c0 = c1 = 0xFFFF
    words = struct.unpack_from(f"<{len(buf) // 2}H", buf)
    i = 0
    while i < len(words):
        blk = words[i:i + 359]
        for w in blk:
            c0 += w
            c1 += c0
        c0 = (c0 & 0xFFFF) + (c0 >> 16)
        c1 = (c1 & 0xFFFF) + (c1 >> 16)
        i += 359
    c0 = (c0 & 0xFFFF) + (c0 >> 16)
    c1 = (c1 & 0xFFFF) + (c1 >> 16)
    return (c1 << 16) | c0


def find_efs(data):
    for base in range(0, max(len(data), WIN), WIN):
        for off in EFS_OFFSETS:
            o = base + off
            if o + 0x40 <= len(data) and u32(data, o) == EFS_SIG:
                return o, base
    return None, None


def _addr(a, base, size):
    """Địa chỉ trong EFS / directory: địa chỉ bộ nhớ (0xFFxxxxxx), offset tuyệt đối trên chip, hoặc offset trong cửa sổ 16 MB."""
    if a in (0, 0xFFFFFFFF, 0xFFFFFFFFFFFFFFFF):
        return None
    a &= 0x3FFFFFFFFFFFFFFF  # bỏ 2 bit chế độ địa chỉ (bit 62–63)
    win = min(size, WIN)      # chip nhỏ hơn 16 MB (VD 8 MB): ánh xạ ngay dưới 4 GB
    if 0x100000000 - win <= a <= 0xFFFFFFFF:
        a = a - (0x100000000 - win) + base
    elif a >= 0xFF000000 and a <= 0xFFFFFFFF:
        a = (a & 0xFFFFFF) + base
    elif a >= size:
        a = (a & 0xFFFFFF) + base
    return a if a < size else None


def _blank(b):
    return bool(b) and (b.count(0xFF) == len(b) or b.count(0) == len(b))


def _dir(data, off, base, kind, seen, out, depth=0):
    if off is None or off in seen or off + 16 > len(data) or depth > 3:
        return
    seen.add(off)
    cookie = data[off:off + 4]
    n = u32(data, off + 8)
    if cookie in (b"2PSP", b"2BHD") and 0 < n <= 32:  # combo: nhiều bảng cấp 1 cho từng đời CPU
        out.append({"cookie": cookie.decode(), "off": off, "kind": "combo", "entries": [], "checksum_ok": None})
        for i in range(n):
            e = off + 32 + i * 16
            if e + 16 > len(data):
                break
            _dir(data, _addr(u64(data, e + 8), base, len(data)), base, "psp" if cookie == b"2PSP" else "bios", seen, out, depth + 1)
        return
    if cookie not in (b"$PSP", b"$PL2", b"$BHD", b"$BL2"):
        # Rembrandt trở lên: mục A/B trỏ tới Image Slot Header (ISH), vị trí bảng cấp 2 ở ISH+0x10
        if kind == "ish" and off + 0x20 <= len(data):
            _dir(data, _addr(u32(data, off + 0x10), base, len(data)), base, "psp", seen, out, depth + 1)
        return
    if not 0 < n <= 256:
        return
    is_bios = cookie in (b"$BHD", b"$BL2")
    esz = 24 if is_bios else 16
    end = off + 16 + n * esz
    if end > len(data):
        return
    ok = fletcher32(data[off + 8:end]) == u32(data, off + 4)
    # chế độ địa chỉ của cả bảng (additional_info bit 29–30): 0 bộ nhớ x86, 1 offset trên chip, 2 tương đối theo bảng, 3 theo slot
    dir_mode = (u32(data, off + 12) >> 29) & 3
    d = {"cookie": cookie.decode(), "off": off, "kind": "bios" if is_bios else "psp", "level": 2 if cookie in (b"$PL2", b"$BL2") else 1,
         "checksum_ok": ok, "entries": []}
    out.append(d)
    names = BIOS_TYPES if is_bios else PSP_TYPES
    for i in range(n):
        e = off + 16 + i * esz
        typ, sub = data[e], data[e + 1] if not is_bios else data[e + 3]
        size = u32(data, e + 4)
        src = u64(data, e + 8)
        mode = (src >> 62) & 3 or dir_mode
        if mode in (2, 3) and src != 0xFFFFFFFFFFFFFFFF:
            rel = src & 0x3FFFFFFFFFFFFFFF
            addr = off + rel if off + rel < len(data) else None
        else:
            addr = _addr(src, base, len(data))
        x = {"type": typ, "name": names.get(typ, f"Loại {typ:#04x}"), "size": size, "off": addr, "sub": sub}
        if typ in (0x40, 0x48, 0x4A, 0x49, 0x70):
            before = len(out)
            was_seen = addr in seen
            _dir(data, addr, base, "bios" if typ in (0x49, 0x70) else "ish" if typ in (0x48, 0x4A) else "psp", seen, out, depth + 1)
            x["dir"] = True
            if addr is not None and not was_seen and len(out) == before and (size != 0 or typ in (0x48, 0x4A)):
                x["broken"] = True  # có con trỏ tới bảng con nhưng không đọc được bảng
        elif addr is not None and 0 < size < 0x1000000 and addr + size <= len(data) and src != 0xFFFFFFFFFFFFFFFF:
            if typ in CRITICAL[is_bios]:  # chỉ báo trống với firmware bắt buộc (vùng dữ liệu / tùy chọn trống là bình thường)
                x["blank"] = _blank(data[addr:addr + min(size, 0x10000)])
        d["entries"].append(x)


def agesa(data):
    m = re.search(rb"AGESA!V\d\x00([ -~]{4,64}?)\x00", data)
    if not m:
        m = re.search(rb"AGESA!([ -~]{4,64}?)\x00", data)
    if not m:
        return None, None
    name = m.group(1).decode("ascii", "replace").strip()
    key = re.sub(r"[^a-z0-9]", "", name.lower())
    fam = next((f for k, f in FAMILIES if re.sub(r"[^a-z0-9]", "", k.lower()) in key), None)
    return name, fam


def amd_report(data):
    efs, base = find_efs(data)
    if efs is None:
        return {"amd": False}
    gen2 = not (u32(data, efs + 0x24) & 1)
    dirs, seen = [], set()
    # các con trỏ trong EFS (PSP directory mới / cũ, BIOS directory theo từng đời…): thử hết, _dir chỉ nhận đúng chữ ký bảng
    for o in (0x14, 0x10, 0x18, 0x1C, 0x20, 0x28, 0x2C, 0x30, 0x34, 0x38, 0x3C):
        if o != 0x24:
            _dir(data, _addr(u32(data, efs + o), base, len(data)), base, "psp", seen, dirs)
    name, fam = agesa(data)
    if not name:  # chuỗi AGESA thường nằm trong module UEFI đã nén
        try:
            import uefi
            for buf in uefi.Tree(data).bufs[1:]:
                name, fam = agesa(buf)
                if name:
                    break
        except Exception:  # noqa: BLE001
            pass
    problems = []
    if not any(d["kind"] == "psp" and d["cookie"] != "2PSP" for d in dirs):
        problems.append("Không đọc được bảng PSP directory — vùng PSP hỏng hoặc file bị ghi sai chỗ (máy sẽ không lên)")
    for d in dirs:
        if d.get("checksum_ok") is False:
            problems.append(f"Checksum bảng {d['cookie']} @ {d['off']:#x} SAI — bảng hỏng")
        for e in d["entries"]:
            if e.get("broken"):
                problems.append(f"{e['name']} @ {e['off']:#x} hỏng (không đọc được bảng) — firmware PSP / BIOS hỏng"
                                + (" (máy có thể vẫn chạy bằng bản A/B còn lại, nên nạp lại)" if e["type"] in (0x48, 0x4A) else ", máy sẽ không lên"))
            if e.get("blank"):
                problems.append(f"{e['name']} trong {d['cookie']} @ {e['off']:#x} trống (toàn FF/00) — firmware hỏng")
    def areas(types):
        seen_off, out = set(), []
        for d in dirs:
            for e in d["entries"]:
                if e["type"] in types and e["off"] is not None and e["off"] + e["size"] <= len(data) and e["off"] not in seen_off:
                    seen_off.add(e["off"])
                    out.append({"off": e["off"], "size": e["size"], "used": not _blank(data[e["off"]:e["off"] + e["size"]])})
        return out
    ftpm, apob = areas((0x04, 0x54)), areas((0x63,))
    size_mb = len(data) / 1048576
    if size_mb not in (8, 16, 32, 64):
        problems.append(f"Kích thước {size_mb:.2f} MB lạ — dump chip AMD thường 8 / 16 / 32 MB (có thể đọc thiếu)")
    return {
        "amd": True, "efs": efs, "efs_gen": 2 if gen2 else 1, "agesa": name, "family": fam,
        "dirs": [{k: d.get(k) for k in ("cookie", "off", "kind", "level", "checksum_ok")} | {"entries": d["entries"][:80]} for d in dirs[:24]],
        "ftpm_nvram": ftpm[:4], "apob_nv": apob[:4], "problems": problems[:30],
        "note": "Máy AMD không có Flash Descriptor / ME: các chức năng Thay ME sạch, Descriptor (FIT) chỉ dành cho Intel. Dùng: Cây UEFI, NVRAM, Xóa mật khẩu, So sánh 2 file, Chuyển thông tin máy.",
    }
