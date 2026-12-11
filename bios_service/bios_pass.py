# Xóa mật khẩu Supervisor / Power-on (BIOS Setup) trong file dump SPI.
# Mật khẩu loại này lưu ở biến NVRAM: Insyde (SystemSupervisorPw / SystemUserPw...), AMI Aptio (AMITSESetup giữ cả pass
# admin + user), Phoenix. Cách làm an toàn, KHÔNG phụ thuộc offset bên trong biến (khác nhau theo máy): tìm đúng biến
# chứa mật khẩu rồi vô hiệu nguyên biến đó ở mọi kho NVRAM thật (BIOS sẽ coi như chưa đặt pass), giữ nguyên các biến khác.
# Không đụng tới pass ổ cứng (ATA/HDD) — loại đó nằm trong firmware ổ cứng, không có trong dump BIOS.
import re

import uefi

# Tên biến chứa mật khẩu Setup (so khớp không phân biệt hoa/thường, bỏ ký tự không phải chữ-số, theo chuỗi con)
PW_PATTERNS = (
    "supervisorpw", "userpw", "masterpw",                 # Insyde: SystemSupervisorPw, SystemUserPw, SystemMasterPw
    "supervisorpassword", "userpassword",                 # dạng đầy đủ (một số Insyde / Phoenix)
    "adminpassword", "setuppassword", "systempassword", "poweronpassword",
    "amitsesetup",                                        # AMI Aptio: TSE lưu cả mật khẩu admin + user
)
# Biến có chữ "password" nhưng KHÔNG xử lý (không phải pass vào Setup): pass ổ cứng (ATA) không nằm trong dump BIOS
SKIP_PATTERNS = ("hddpassword", "harddiskpassword", "diskpassword", "hddpw", "hdpassword")


def _norm(name):
    return re.sub(r"[^a-z0-9]", "", (name or "").lower())


def _is_pw(name):
    n = _norm(name)
    if any(s in n for s in SKIP_PATTERNS):
        return False
    return any(p in n for p in PW_PATTERNS)


def _blank(b):
    return not b or b.count(0) == len(b) or b.count(0xFF) == len(b)


def _stores(data):
    t = uefi.Tree(data)
    # chỉ kho NVRAM thật (máy ghi biến vào đây) — bỏ kho lồng và bộ mặc định nằm trong code BIOS
    return t, [s for s in uefi.nvram_stores(t) if not s["nested"] and not s["defaults"]]


def _hits(data):
    """Các biến mật khẩu còn hiệu lực (bản hiện hành) trong mọi kho NVRAM thật — kèm (kho, biến)."""
    t, stores = _stores(data)
    hits = [(s, v) for s in stores for v in s["vars"] if v.get("valid") and _is_pw(v.get("name"))]
    return t, stores, hits


def scan(data):
    """Xem trước: liệt kê biến mật khẩu tìm thấy + đoán có đang đặt pass không (chưa sửa gì)."""
    _t, stores, hits = _hits(data)
    found = []
    for s, v in hits:
        do, ds = v.get("data_off"), v.get("size") or 0
        # VSS đọc được vùng dữ liệu -> đoán đặt pass (dữ liệu khác rỗng); AMI NVAR gộp nhiều thứ -> không chắc
        pw_set = (not _blank(bytes(data[do:do + ds]))) if (do is not None and ds and s["kind"] != "AMI NVAR") else None
        found.append({"name": v["name"], "store": s["kind"], "store_off": s["off"],
                      "off": v["off"], "size": ds, "set": pw_set})
    return {"vendor": uefi.vendor_of(data), "stores": len(stores), "found": found,
            "any_set": any(f["set"] for f in found)}


def clear(data):
    """Vô hiệu các biến mật khẩu Setup -> file mới (BIOS coi như chưa đặt pass). Trả về (bytes, danh sách thay đổi)."""
    _t, _stores_, hits = _hits(data)
    if not hits:
        raise ValueError(
            "Không thấy biến mật khẩu Setup quen thuộc trong file. Máy có thể lưu mật khẩu ở chip EEPROM riêng "
            "(một số HP / Lenovo / Dell đời mới) — không xóa được từ dump BIOS này; hoặc tên biến lạ, thử tab NVRAM.")
    out, log = bytearray(data), []
    for s, v in hits:
        if s["kind"] == "AMI NVAR":
            ao = v.get("attr_off")
            if ao is None:
                continue
            out[ao] &= 0x7F  # xóa cờ VALID (bit 0x80) -> BIOS bỏ qua bản ghi này
            log.append({"name": v["name"], "store": s["kind"], "off": v["off"], "action": "Vô hiệu biến (xóa cờ còn-hiệu-lực)"})
        else:  # VSS (UEFI chuẩn / Insyde / Phoenix)
            so, do, ds = v.get("state_off"), v.get("data_off"), v.get("size") or 0
            if so is None:
                continue
            out[so] &= 0xFC  # đánh dấu biến đã xóa (trạng thái 0x3F/0x3E -> 0x3C)
            wiped = ""
            if do is not None and ds:
                out[do:do + ds] = b"\x00" * ds  # xóa luôn nội dung mật khẩu đang lưu
                wiped = f", xóa {ds} byte dữ liệu"
            log.append({"name": v["name"], "store": s["kind"], "off": v["off"], "action": "Đánh dấu biến đã xóa" + wiped})
    if not log:
        raise ValueError("Không vô hiệu được biến mật khẩu nào (dữ liệu kho NVRAM không như dự kiến)")
    return bytes(out), log
