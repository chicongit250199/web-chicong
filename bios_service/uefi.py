# Đọc cấu trúc UEFI (kiểu UEFITool): firmware volume -> file FFS -> section, giải nén LZMA, kiểm checksum,
# microcode, NVRAM (VSS / AMI NVAR); tách module; so sánh / chép module từ file sạch; đưa NVRAM về mặc định.
import hashlib
import lzma
import struct
import uuid

import bios_core


def G(b, o=0):
    return str(uuid.UUID(bytes_le=bytes(b[o:o + 16]))).upper()


def GB(s):
    return uuid.UUID(s).bytes_le


def u16(b, o): return struct.unpack_from("<H", b, o)[0]
def u32(b, o): return struct.unpack_from("<I", b, o)[0]
def u64(b, o): return struct.unpack_from("<Q", b, o)[0]
def al(x, a): return (x + a - 1) & ~(a - 1)


FS_FFS2, FS_FFS3 = "8C8CE578-8A3D-4F1C-9935-896185C32DD3", "5473C07A-3DCB-4DCA-BD6F-1E9689E7349A"
FS_NAMES = {FS_FFS2: "FFSv2", FS_FFS3: "FFSv3", "FFF12B8D-7696-4C8B-A985-2747075B4F50": "NVRAM",
            "7A9354D9-0468-444A-81CE-0BF617D890DF": "FFSv2 (Apple)", "04ADEEAD-61FF-4D31-B6BA-64F8BF901F5A": "Apple Boot Volume"}
FILE_TYPES = {0x01: "Raw", 0x02: "Freeform", 0x03: "SEC core", 0x04: "PEI core", 0x05: "DXE core", 0x06: "PEI module",
              0x07: "DXE driver", 0x08: "PEI+DXE", 0x09: "Application", 0x0A: "SMM module", 0x0B: "Volume image",
              0x0C: "SMM+DXE", 0x0D: "SMM core", 0xF0: "Pad"}
SEC_TYPES = {0x01: "Compressed", 0x02: "GUID defined", 0x03: "Disposable", 0x10: "PE32 image", 0x11: "PIC image",
             0x12: "TE image", 0x13: "DXE dependency", 0x14: "Version", 0x15: "UI (tên)", 0x16: "Compatibility16",
             0x17: "Volume image", 0x18: "Freeform subtype GUID", 0x19: "Raw", 0x1B: "PEI dependency", 0x1C: "SMM dependency"}
G_LZMA, G_LZMAF86 = "EE4E5898-3914-4259-9D6E-DC7BD79403CF", "D42AE6BD-1352-4BFB-909A-CA72A6EAE889"
G_TIANO, G_CRC32, G_BROTLI = "A31280AD-481E-41B6-95E8-127F4C984779", "FC1BCDB0-7D31-49AA-936A-A4600D9DD083", "3D532050-5CDA-4FD0-879E-0F7F630D5AFB"
G_MICROCODE = "197DB236-F856-4924-90F8-CDF12FB875F3"
G_MICROCODE_AMI = "17088572-377F-44EF-8F4E-B09FFF46A070"  # AMI Aptio: file microcode trong volume riêng
KNOWN_FILES = {G_MICROCODE: "Microcode CPU", "17088572-377F-44EF-8F4E-B09FFF46A070": "Microcode CPU (AMI)", "CEF5B9A3-476D-497F-9FDC-E98143E0422C": "NVRAM (AMI)",
               "1B45CC0A-156A-428A-AF62-49864DA0E6E6": "PEI Apriori", "FC510EE7-FFDC-11D4-BD41-0080C73C8881": "DXE Apriori",
               "1BA0062E-C779-4582-8566-336AE8F78F09": "Reset vector (VTF)", "7BB28B99-61BB-11D5-9A5D-0090273FC14D": "Logo"}
VSS_GUIDS = {"DDCF3616-3275-4164-98B6-FE85707FFE7D": "VSS", "AAF32C78-947B-439A-A180-2E144EC37792": "VSS (auth)"}
CPU_NAMES = {
    0x406E3: "Skylake U/Y", 0x506E3: "Skylake S/H", 0x806E9: "Kaby Lake U/Y", 0x906E9: "Kaby Lake S/H",
    0x806EA: "Kaby Lake R / Coffee Lake U", 0x906EA: "Coffee Lake S/H", 0x906EB: "Coffee Lake S", 0x906EC: "Coffee Lake R",
    0x906ED: "Coffee Lake R", 0x806EB: "Whiskey Lake U", 0x806EC: "Whiskey/Comet Lake U", 0xA0652: "Comet Lake S/H",
    0xA0653: "Comet Lake S", 0xA0655: "Comet Lake S", 0xA0660: "Comet Lake U", 0xA0661: "Comet Lake U",
    0x706E5: "Ice Lake U", 0x806C1: "Tiger Lake U", 0x806C2: "Tiger Lake U", 0x806D1: "Tiger Lake H", 0xA0671: "Rocket Lake S",
    0x90672: "Alder Lake S", 0x90675: "Alder Lake S", 0x906A3: "Alder Lake P", 0x906A4: "Alder Lake P",
    0xB0671: "Raptor Lake S", 0xB06A2: "Raptor Lake P", 0xB06A3: "Raptor Lake P", 0xB06F2: "Raptor Lake S", 0xB06F5: "Raptor Lake S",
    0x806D0: "Tiger Lake H (bản thử)", 0x906A2: "Alder Lake P (bản thử)", 0xB06E0: "Alder Lake-N (N100/N200)", 0xB06A8: "Raptor Lake P", 0xB06F6: "Raptor Lake S", 0x906A3: "Alder Lake P",
    0xA06A4: "Meteor Lake (Core Ultra S1)", 0xB06D1: "Lunar Lake (Core Ultra S2)", 0xC0652: "Arrow Lake", 0xC0662: "Arrow Lake H",
    0xC0664: "Arrow Lake", 0x906C0: "Jasper Lake", 0x706A1: "Gemini Lake", 0x706A8: "Gemini Lake Refresh", 0x506C9: "Apollo Lake",
    0x306C3: "Haswell", 0x40651: "Haswell ULT", 0x306D4: "Broadwell U", 0x206A7: "Sandy Bridge", 0x306A9: "Ivy Bridge",
}
MAX_DECOMP = 400 * 1024 * 1024


class Tree:
    def __init__(self, data):
        self.bufs = [data]
        self.nodes = []
        self.problems = []
        self.dec_total = 0
        self.unsupported = 0
        regions = bios_core.parse_regions(data)
        bios = bios_core.region_by_name(regions, "BIOS") if regions else None
        lo, hi = (bios["start"], bios["end"] + 1) if bios else (0, len(data))
        self.scan_fvs(0, lo, hi, None, 0, None)
        if not any(n["kind"] == "fv" for n in self.nodes):
            self.problems.append("Không thấy firmware volume UEFI nào trong vùng BIOS (BIOS cũ kiểu Legacy, file bị mã hóa / nén cả file, hoặc vùng BIOS hỏng)")

    def add(self, **n):
        n["id"] = len(self.nodes)
        self.nodes.append(n)
        return n["id"]

    def problem(self, nid, msg):
        self.nodes[nid].setdefault("bad", []).append(msg)
        top = self.nodes[nid]
        where = top.get("name") or top.get("guid") or ""
        self.problems.append(f"{msg}{' — ' + where if where else ''}" + (f" @ {top['off']:#x}" if top["buf"] == 0 else " (trong vùng nén)"))

    # ---------- Volume ----------
    def scan_fvs(self, bi, lo, hi, parent, depth, top):
        b = self.bufs[bi]
        pos = b.find(b"_FVH", lo + 0x28, hi)
        while pos != -1:
            start = pos - 0x28
            end = self.parse_fv(bi, start, hi, parent, depth, top)
            pos = b.find(b"_FVH", end + 0x28 if end else pos + 4, hi)

    def parse_fv(self, bi, start, limit, parent, depth, top):
        b = self.bufs[bi]
        if start < 0 or start + 0x48 > len(b) or b[start + 0x28:start + 0x2C] != b"_FVH":
            return None
        length, attrs, hlen = u64(b, start + 0x20), u32(b, start + 0x2C), u16(b, start + 0x30)
        if hlen < 0x48 or hlen & 1 or length < hlen or start + length > min(limit, len(b)) or length > 0x10000000:
            return None
        fs = G(b, start + 0x10)
        cks_ok = (sum(struct.unpack_from(f"<{hlen // 2}H", b, start)) & 0xFFFF) == 0
        extoff = u16(b, start + 0x34)
        first, name_guid = start + hlen, None
        if extoff and start + extoff + 20 <= start + length:
            name_guid = G(b, start + extoff)
            first = max(first, start + extoff + u32(b, start + extoff + 16))
        first = start + al(first - start, 8)
        nid = self.add(kind="fv", buf=bi, off=start, size=length, hsz=first - start, parent=parent, depth=depth, top=top,
                       guid=name_guid or fs, fs=FS_NAMES.get(fs, fs), type=FS_NAMES.get(fs, "Volume"), name=None,
                       erase=0xFF if attrs & 0x800 else 0x00, rev=b[start + 0x37])
        if not cks_ok:
            if fs in (FS_FFS2, FS_FFS3, "7A9354D9-0468-444A-81CE-0BF617D890DF"):
                self.problem(nid, "Checksum header volume SAI")
            else:  # volume dữ liệu của hãng (Lenovo, HP…) do BIOS tự ghi: checksum header thường không được cập nhật
                self.nodes[nid]["note"] = "Volume dữ liệu — checksum header không khớp (thường gặp, không chắc là lỗi)"
        if fs in (FS_FFS2, FS_FFS3, "7A9354D9-0468-444A-81CE-0BF617D890DF"):
            self.parse_files(bi, first, start + length, nid, depth + 1, fs == FS_FFS3, self.nodes[nid]["erase"], top)
        return start + length

    # ---------- File FFS ----------
    def parse_files(self, bi, off, end, parent, depth, ffs3, erase, top):
        b = self.bufs[bi]
        base = off
        while off + 24 <= end:
            hdr = b[off:off + 24]
            if hdr.count(erase) == 24:
                break  # vùng trống
            typ, attr, size, state = hdr[18], hdr[19], int.from_bytes(hdr[20:23], "little"), hdr[23]
            hsz = 24
            if ffs3 and attr & 0x01:
                if off + 32 > end:
                    break
                size, hsz = u64(b, off + 24), 32
            if size < hsz or off + size > end:
                self.problem(parent, f"Header file FFS hỏng ở {off:#x}" if bi == 0 else "Header file FFS hỏng")
                break
            g = G(b, off)
            h = bytearray(b[off:off + hsz])
            h[17] = 0
            h[23] = 0
            hok = sum(h) & 0xFF == 0
            if attr & 0x40:
                dok = (sum(b[off + hsz:off + size]) + b[off + 17]) & 0xFF == 0
            else:
                dok = b[off + 17] in (0xAA, 0x55)
            st = state ^ 0xFF if erase == 0xFF else state
            if typ == 0xF0:  # pad
                off = base + al(off + size - base, 8)
                continue
            fid = self.add(kind="file", buf=bi, off=off, size=size, hsz=hsz, parent=parent, depth=depth,
                           top=top if top is not None else None, guid=g, type=FILE_TYPES.get(typ, f"Type {typ:#x}"),
                           ftype=typ, name=KNOWN_FILES.get(g), deleted=bool(st & 0x10) or bool(st & 0x20))
            if top is None and bi == 0:
                self.nodes[fid]["top"] = fid
            t = self.nodes[fid]["top"]
            if not hok:
                self.problem(fid, "Checksum header file SAI")
            if not dok:
                self.problem(fid, "Checksum dữ liệu file SAI")
            body = off + hsz
            if typ in (0x01,):  # raw: có thể chứa volume lồng
                if b[body + 0x28:body + 0x2C] == b"_FVH":
                    self.parse_fv(bi, body, off + size, fid, depth + 1, t)
            elif typ != 0xF0:
                self.parse_sections(bi, al(body, 4) if bi else body, off + size, fid, depth + 1, fid, t)
            off = base + al(off + size - base, 8)

    # ---------- Section ----------
    def parse_sections(self, bi, off, end, parent, depth, file_id, top):
        b = self.bufs[bi]
        base = off
        while off + 4 <= end:
            size, typ, hsz = int.from_bytes(b[off:off + 3], "little"), b[off + 3], 4
            if size == 0xFFFFFF:
                if off + 8 > end:
                    break
                size, hsz = u32(b, off + 4), 8
            if size < hsz or off + size > end:
                f = self.nodes[file_id]
                if off == base and parent == file_id and f.get("ftype") == 0x02:
                    # file Freeform chứa dữ liệu thô không chia section (VD âm thanh khởi động WAV của ASUS ROG) — không phải lỗi
                    f["note"] = "Dữ liệu thô (không chia section)" + (" — âm thanh WAV" if b[off:off + 4] == b"RIFF" else "")
                elif b[off:end].count(0xFF) != end - off:
                    self.problem(file_id, "Section hỏng")
                break
            sid = self.add(kind="section", buf=bi, off=off, size=size, hsz=hsz, parent=parent, depth=depth, top=top,
                           type=SEC_TYPES.get(typ, f"Section {typ:#x}"), stype=typ, guid=None, name=None)
            body, bend = off + hsz, off + size
            if typ == 0x01 and bend - body >= 5:
                ctype, data = b[body + 4], b[body + 5:bend]
                if ctype == 0:
                    self.child(data, sid, depth, file_id, top, "Không nén")
                else:
                    self.nodes[sid]["note"] = "Nén EFI/Tiano — chưa giải nén được"
                    self.unsupported += 1
            elif typ == 0x02 and bend - body >= 20:
                sg, doff, sattr = G(b, body), u16(b, body + 16), u16(b, body + 18)
                self.nodes[sid]["guid"] = sg
                data = b[off + doff:bend]
                if sg in (G_LZMA, G_LZMAF86):
                    try:
                        dec = self.unlzma(data, sg == G_LZMAF86)
                        self.child(dec, sid, depth, file_id, top, "LZMA" + (" x86" if sg == G_LZMAF86 else ""))
                    except Exception as e:  # noqa: BLE001
                        self.problem(file_id, f"Giải nén LZMA lỗi ({type(e).__name__}) - dữ liệu hỏng")
                elif sg == G_CRC32 or not sattr & 0x01:
                    self.child(data, sid, depth, file_id, top, "CRC32" if sg == G_CRC32 else "")
                else:
                    self.nodes[sid]["note"] = {G_TIANO: "Nén Tiano — chưa giải nén được", G_BROTLI: "Nén Brotli — chưa giải nén được"}.get(sg, "Định dạng chưa hỗ trợ")
                    self.unsupported += 1
            elif typ == 0x17:
                self.parse_fv(bi, body, bend, sid, depth + 1, top)
            elif typ == 0x15:
                nm = bytes(b[body:bend]).decode("utf-16-le", "replace").split("\x00")[0]
                self.nodes[sid]["name"] = nm
                if not self.nodes[file_id].get("name") or self.nodes[file_id]["name"] in KNOWN_FILES.values():
                    self.nodes[file_id]["name"] = nm
            elif typ == 0x14 and bend - body > 2:
                self.nodes[sid]["name"] = bytes(b[body + 2:bend]).decode("utf-16-le", "replace").split("\x00")[0]
            elif typ == 0x18 and bend - body >= 16:
                self.nodes[sid]["guid"] = G(b, body)
            off = base + al(off + size - base, 4)

    def child(self, data, sid, depth, file_id, top, how):
        self.dec_total += len(data)
        if self.dec_total > MAX_DECOMP:
            self.nodes[sid]["note"] = "Bỏ qua (dữ liệu giải nén quá lớn)"
            return
        self.bufs.append(bytes(data))
        bi = len(self.bufs) - 1
        self.nodes[sid]["note"] = (how + f" → {len(data)} byte").strip(" →") if how else None
        self.nodes[sid]["child_buf"] = bi
        self.parse_sections(bi, 0, len(data), sid, depth + 1, file_id, top)

    @staticmethod
    def unlzma(data, x86):
        props, dsize = data[0], u32(data, 1)
        lc, lp, pb = props % 9, (props // 9) % 5, props // 45
        flt = [{"id": lzma.FILTER_LZMA1, "lc": lc, "lp": lp, "pb": pb, "dict_size": max(dsize, 4096)}]
        if x86:
            flt.insert(0, {"id": lzma.FILTER_X86})
        usize = u64(data, 5)
        out = lzma.LZMADecompressor(format=lzma.FORMAT_RAW, filters=flt).decompress(data[13:], max_length=usize if usize != 0xFFFFFFFFFFFFFFFF else -1)
        if usize != 0xFFFFFFFFFFFFFFFF and len(out) != usize:
            raise ValueError("thiếu dữ liệu")
        return out

    # ---------- Tiện ích ----------
    def body(self, n):
        return self.bufs[n["buf"]][n["off"] + n["hsz"]:n["off"] + n["size"]]

    def raw(self, n):
        return self.bufs[n["buf"]][n["off"]:n["off"] + n["size"]]


def vendor_of(data):
    for sig, name in ((b"InsydeH2O", "Insyde H2O"), (b"$INSYDE", "Insyde"), (b"AMITSE", "AMI Aptio"), (b"$AMIBIOS", "AMI"),
                      (b"Phoenix", "Phoenix"), (b"$IBIOSI$", "Intel"), (b"coreboot", "coreboot")):
        if data.find(sig) != -1:
            return name
    return None


def microcodes(t):
    out = []
    for n in t.nodes:
        if n["kind"] == "file" and n["guid"] in (G_MICROCODE, G_MICROCODE_AMI):
            d, o = t.body(n), 0
            while o + 0x30 <= len(d):
                if u32(d, o) != 1 or u32(d, o + 0x14) != 1:
                    break
                dsz, tsz = u32(d, o + 0x1C), u32(d, o + 0x20)
                total = tsz if dsz else 2048
                if total < 0x30 or o + total > len(d):
                    break
                ok = sum(struct.unpack_from(f"<{total // 4}I", d, o)) & 0xFFFFFFFF == 0
                cpu, rev, date = u32(d, o + 0x0C), u32(d, o + 0x04), u32(d, o + 0x08)
                out.append({"cpuid": f"{cpu:05X}", "cpu": CPU_NAMES.get(cpu, ""), "rev": f"{rev:X}", "size": total, "ok": ok,
                            "date": f"{(date >> 16) & 0xFF:02x}/{(date >> 24) & 0xFF:02x}/{date & 0xFFFF:04x}",
                            "flags": f"{u32(d, o + 0x18):02X}"})
                o += al(total, 16) if total % 16 else total
    return out


# ---------- NVRAM ----------
def _container(t, off):
    best = None
    for n in t.nodes:
        if n["buf"] == 0 and n["kind"] in ("fv", "file") and n["off"] <= off < n["off"] + n["size"]:
            if best is None or n["size"] < best["size"]:
                best = n
    return best


def nvram_stores(t):
    data = t.bufs[0]
    stores, seen = [], set()
    # VSS: header GUID (UEFI) hoặc "$VSS"
    for g, kind in VSS_GUIDS.items():
        pos = data.find(GB(g))
        while pos != -1:
            if pos + 28 <= len(data) and data[pos + 20] == 0x5A and data[pos + 21] == 0xFE:
                stores.append(_vss(t, pos, 28, u32(data, pos + 16), kind == "VSS (auth)", kind))
            pos = data.find(GB(g), pos + 16)
    pos = data.find(b"$VSS")
    while pos != -1:
        if pos + 16 <= len(data) and data[pos + 8] == 0x5A and data[pos + 9] == 0xFE:
            stores.append(_vss(t, pos, 16, u32(data, pos + 4), False, "$VSS"))
        pos = data.find(b"$VSS", pos + 4)
    # AMI NVAR: chuỗi bản ghi liền nhau
    pos = data.find(b"NVAR")
    while pos != -1:
        if pos not in seen:
            s = _nvar(t, pos, seen)
            if s:
                stores.append(s)
        pos = data.find(b"NVAR", pos + 4)
    stores = [s for s in stores if s]
    for st in stores:
        # kho lồng: nằm trong dữ liệu của 1 bản ghi kho khác (VD bản ghi StdDefaults của AMI chứa cả bộ biến mặc định)
        st["nested"] = any(o is not st and o["off"] < st["off"] < o["off"] + o["used"] for o in stores)
        # kho NVRAM thật (máy ghi biến vào đây) hay bộ mặc định nằm trong code BIOS (file Raw / Freeform trong volume code)
        c = st.pop("_c", None)
        st["defaults"] = bool(c) and not (c.get("name") == "NVRAM (AMI)" or c.get("type") == "NVRAM")
    return stores


def _vss(t, pos, hsz, size, auth, kind):
    data = t.bufs[0]
    c = _container(t, pos)
    end = min(pos + size if 0 < size < 0x1000000 else len(data), c["off"] + c["size"] if c else len(data))
    vh = 60 if auth else 32
    o, vars_, used_end = pos + hsz, [], pos + hsz
    o = al(o, 4)
    while o + vh <= end and len(vars_) < 2000:
        if u16(data, o) != 0x55AA:
            break
        state = data[o + 2]
        ns, ds = (u32(data, o + 0x24), u32(data, o + 0x28)) if auth else (u32(data, o + 8), u32(data, o + 12))
        gpos = o + (0x2C if auth else 16)
        if ns > 0x1000 or ds > 0x1000000 or o + vh + ns + ds > end:
            break
        name = bytes(data[o + vh:o + vh + ns]).decode("utf-16-le", "replace").split("\x00")[0]
        vars_.append({"name": name, "guid": G(data, gpos), "size": ds, "valid": state in (0x3F, 0x3E), "off": o,
                      "state_off": o + 2, "data_off": o + vh + ns})
        o = o + vh + ns + ds
        used_end = o
        o = al(o, 4)
    return {"kind": kind, "off": pos, "header": hsz, "end": end, "used": used_end - pos, "size": end - pos,
            "container": c and (c.get("name") or c["type"]), "vars": vars_, "_c": c}


def _nvar(t, pos, seen):
    data = t.bufs[0]
    c = _container(t, pos)
    end = c["off"] + c["size"] if c else len(data)
    o, vars_ = pos, []
    while o + 10 <= end and data[o:o + 4] == b"NVAR" and len(vars_) < 5000:
        seen.add(o)
        size, attr = u16(data, o + 4), data[o + 9]
        if size < 10 or o + size > end:
            break
        if not attr & 0x08:  # có tên (không phải bản ghi chỉ-dữ-liệu)
            p = o + 10 + (16 if attr & 0x04 else 1)
            if attr & 0x02:
                nm = bytes(data[p:min(p + 128, o + size)]).split(b"\x00")[0].decode("latin1")
            else:
                nm = bytes(data[p:min(p + 256, o + size)]).decode("utf-16-le", "replace").split("\x00")[0]
            vars_.append({"name": nm, "guid": None, "size": size, "valid": bool(attr & 0x80), "off": o,
                          "attr_off": o + 9,  # byte thuộc tính: bit 0x80 = bản ghi còn hiệu lực
                          "gidx": None if attr & 0x04 else data[o + 10]})  # chỉ số GUID trong bảng GUID ở cuối kho AMI
        o += size
    if not vars_ and o == pos:
        return None
    # chuỗi NVAR thật kết thúc ở vùng trống (FF) hoặc hết vùng chứa; tránh nhầm chữ "NVAR" nằm trong code
    if o < end and data[o] != 0xFF and len(vars_) < 3:
        return None
    return {"kind": "AMI NVAR", "off": pos, "header": 0, "end": end, "used": o - pos, "size": end - pos,
            "container": c and (c.get("name") or c["type"]), "vars": vars_, "_c": c}


AMI_DEFAULTS = ("StdDefaults", "MfgDefaults")


def _keep_end(s):
    """Khoảng sẽ xóa [a, b): sau header kho; AMI giữ các bản ghi StdDefaults / MfgDefaults đứng đầu (giống BIOS sạch của hãng)
    và giữ phần bảng GUID ở cuối kho (AMI ghi GUID từ cuối kho đi lên, mỗi GUID 16 byte) mà các bản ghi giữ lại còn dùng."""
    a, b = s["off"] + s["header"], s["end"]
    if s["kind"] == "AMI NVAR":
        idx = []
        for v in s["vars"]:
            if v["name"] in AMI_DEFAULTS and v["off"] == a:
                a = v["off"] + v["size"]
                if v.get("gidx") is not None:
                    idx.append(v["gidx"])
            else:
                break
        if idx:
            b = s["end"] - 16 * (max(idx) + 1)
        return a, b
    return (a + 3) & ~3, b


def nvram_reset(data, clean=None):
    """Đưa NVRAM về mặc định: có file sạch -> chép vùng NVRAM của file sạch; không có -> xóa biến (giữ header + bộ mặc định AMI).
    Chỉ đụng kho NVRAM thật — không sửa bộ mặc định nằm trong code BIOS, không xử lý riêng kho lồng."""
    t = Tree(data)
    stores = [s for s in nvram_stores(t) if not s["nested"] and not s["defaults"]]
    if not stores:
        raise ValueError("Không thấy vùng NVRAM (VSS / AMI NVAR) trong file")
    out, log = bytearray(data), []
    if clean is not None:
        if len(clean) != len(data):
            raise ValueError("File sạch khác kích thước file cần sửa")
        cs = {s["off"]: s for s in nvram_stores(Tree(clean)) if not s["nested"] and not s["defaults"]}
        for s in stores:
            k = cs.get(s["off"])
            if not k or k["kind"] != s["kind"]:
                log.append({"store": s["kind"], "off": s["off"], "action": "Bỏ qua — file sạch không có NVRAM cùng vị trí"})
                continue
            a, b = s["off"] + s["header"], max(s["end"], k["end"])
            out[a:b] = clean[a:b]
            log.append({"store": s["kind"], "off": s["off"], "action": f"Chép NVRAM từ file sạch ({b - a} byte, {len(k['vars'])} biến)"})
    else:
        for s in stores:
            a, b = _keep_end(s)
            n = sum(1 for v in s["vars"] if v["off"] >= a)
            if a >= b or not any(x != 0xFF for x in data[a:b]):
                log.append({"store": s["kind"], "off": s["off"], "action": "Đã sạch — không có biến nào cần xóa"})
                continue
            out[a:b] = b"\xff" * (b - a)
            kept = [v["name"] for v in s["vars"] if v["off"] < a]
            log.append({"store": s["kind"], "off": s["off"], "action": f"Xóa {n} biến ({b - a} byte)" + (f", giữ {', '.join(kept)}" if kept else "")})
    if not any(x["action"].startswith(("Chép", "Xóa")) for x in log):
        raise ValueError("NVRAM đã sạch (chỉ còn bộ mặc định) — không có gì để xóa" if log else "Không đổi được vùng NVRAM nào")
    return bytes(out), log


# ---------- Báo cáo / tách / so sánh ----------
def report(data):
    t = Tree(data)
    nodes = []
    for n in t.nodes:
        x = {k: n.get(k) for k in ("id", "kind", "parent", "depth", "guid", "name", "type", "size", "note", "bad", "deleted", "top")}
        x["off"] = n["off"] if n["buf"] == 0 else None
        x["nested"] = n["buf"] != 0
        nodes.append(x)
    files = [n for n in t.nodes if n["kind"] == "file"]
    stores = nvram_stores(t)
    return {
        "vendor": vendor_of(data),
        "nodes": nodes,
        "stats": {"volumes": sum(1 for n in t.nodes if n["kind"] == "fv"), "files": len(files),
                  "pe": sum(1 for n in t.nodes if n["kind"] == "section" and n.get("stype") in (0x10, 0x12)),
                  "unsupported": t.unsupported, "decompressed": t.dec_total},
        "problems": t.problems[:200],
        "microcode": microcodes(t),
        "nvram": [{k: s[k] for k in ("kind", "off", "size", "used", "container", "defaults")} | {"count": len(s["vars"]), "valid": sum(1 for v in s["vars"] if v["valid"])} for s in stores if not s["nested"]],
    }


def nvram_report(data):
    t = Tree(data)
    return {"stores": [{**{k: s[k] for k in ("kind", "off", "size", "used", "container", "header", "defaults")}, "vars": s["vars"][:1500]} for s in nvram_stores(t) if not s["nested"]]}


def extract(data, nid, what="raw"):
    t = Tree(data)
    if not 0 <= nid < len(t.nodes):
        raise ValueError("Không thấy module")
    n = t.nodes[nid]
    if what == "body":
        if n["kind"] == "file":
            # ưu tiên ảnh PE/TE (module chạy được) hoặc dữ liệu raw đã giải nén
            for s in t.nodes[nid + 1:]:
                if s["depth"] <= n["depth"]:
                    break
                if s["kind"] == "section" and s.get("stype") in (0x10, 0x12, 0x19, 0x18):
                    return t.body(s), {0x10: "efi", 0x12: "te", 0x19: "bin", 0x18: "bin"}[s["stype"]]
        return t.body(n), "bin"
    return t.raw(n), "ffs" if n["kind"] == "file" else "fv" if n["kind"] == "fv" else "sct"


def _modules(t):
    """Module theo khóa ổn định: GUID#thứ tự (file ở cấp ảnh gốc) và module lồng trong nó."""
    top, cnt, nested = {}, {}, {}
    for n in t.nodes:
        if n["kind"] != "file":
            continue
        if n["buf"] == 0 and n["top"] == n["id"]:
            k = f"{n['guid']}#{cnt.get(n['guid'], 0)}"
            cnt[n["guid"]] = cnt.get(n["guid"], 0) + 1
            top[k] = n
        if n["top"] is not None and n["top"] != n["id"]:
            nested.setdefault(n["top"], {})[n["guid"]] = (n.get("name"), hashlib.sha1(t.raw(n)).hexdigest())
    return top, nested


def compare(a, b):
    ta, tb = Tree(a), Tree(b)
    ma, na = _modules(ta)
    mb, nb = _modules(tb)
    diff = []
    for k, x in ma.items():
        y = mb.get(k)
        if not y:
            diff.append({"key": k, "name": x.get("name"), "type": x["type"], "state": "Chỉ có ở file cần sửa", "a_off": x["off"], "size": x["size"], "copy": False})
            continue
        ra, rb = ta.raw(x), tb.raw(y)
        if ra == rb:
            continue
        inner = [nm or g for g, (nm, h) in na.get(x["id"], {}).items() if nb.get(y["id"], {}).get(g, (None, None))[1] != h]
        same = x["off"] == y["off"] and x["size"] == y["size"]
        diff.append({"key": k, "name": x.get("name"), "type": x["type"], "state": "Khác nội dung", "a_off": x["off"], "b_off": y["off"],
                     "size": x["size"], "b_size": y["size"], "copy": same, "inner": inner[:30],
                     "bad": bool(x.get("bad")) or any(ta.nodes[i].get("bad") for i in range(x["id"], len(ta.nodes)) if ta.nodes[i].get("top") == x["id"])})
    for k, y in mb.items():
        if k not in ma:
            diff.append({"key": k, "name": y.get("name"), "type": y["type"], "state": "Chỉ có ở file sạch", "b_off": y["off"], "size": y["size"], "copy": False})
    # ghép cặp module "chỉ có ở 1 bên" nhưng cùng vị trí + kích thước: thường là header hỏng (GUID bị sai)
    only_a = [x for x in diff if x["state"] == "Chỉ có ở file cần sửa"]
    only_b = [x for x in diff if x["state"] == "Chỉ có ở file sạch"]
    for x in only_a:
        y = next((y for y in only_b if y.get("b_off") == x.get("a_off") and y["size"] == x["size"]), None)
        if y:
            only_b.remove(y)
            diff.remove(y)
            x.update(key=f"{x['key']}=>{y['key']}", name=y.get("name") or x.get("name"), state="Header khác (GUID sai — có thể hỏng)",
                     b_off=y["b_off"], b_size=y["size"], copy=True, bad=True)
    return {"same_size": len(a) == len(b), "modules_a": len(ma), "modules_b": len(mb), "diff": diff[:500],
            "problems_a": ta.problems[:50], "problems_b": tb.problems[:50]}


def copy_modules(target, clean, keys):
    if len(target) != len(clean):
        raise ValueError("Hai file khác kích thước")
    ta, tb = Tree(target), Tree(clean)
    ma, _ = _modules(ta)
    mb, _ = _modules(tb)
    out, log = bytearray(target), []
    for k in keys:
        ka, _, kb = k.partition("=>")
        x, y = ma.get(ka), mb.get(kb or ka)
        if not x or not y:
            raise ValueError(f"Không thấy module {k} ở cả 2 file")
        if (x["off"], x["size"]) != (y["off"], y["size"]):
            raise ValueError(f"Module {x.get('name') or k} khác vị trí/kích thước - không chép riêng được; dùng file BIOS sạch cùng phiên bản")
        out[x["off"]:x["off"] + x["size"]] = clean[y["off"]:y["off"] + y["size"]]
        log.append({"module": x.get("name") or x["guid"], "off": x["off"], "size": x["size"]})
    if not log:
        raise ValueError("Chưa chọn module nào")
    return bytes(out), log
