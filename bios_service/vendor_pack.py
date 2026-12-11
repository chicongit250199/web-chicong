"""Gói BIOS tải từ hãng (VD ASUS EZ Flash .zip): lấy file BIOS trong zip, bóc header capsule (AMI Aptio / UEFI)
để được bản .bin nạp chip / mở trong Fix BIOS."""
import io
import struct
import uuid
import zipfile

# GUID đầu capsule: AMI Aptio, AMI Aptio có ký, EFI capsule chuẩn, Firmware Management capsule
CAPSULES = {
    "4A3CA68B-7723-48FB-803D-578CC1FEC44D": "AMI Aptio capsule",
    "14EEBB90-890A-43DB-AED1-5D3C4588A418": "AMI Aptio capsule (có ký)",
    "3B6686BD-0D76-4030-B70E-B5519E2FC5A0": "EFI capsule",
    "6DCBD5ED-E82D-4C44-BDA1-7194199AD92A": "FMP capsule",
}
SKIP_EXT = (".txt", ".pdf", ".exe", ".efi", ".nsh", ".bat", ".cmd", ".ini", ".xml", ".htm", ".html", ".dll", ".sys", ".inf")


def _pow2(n):
    return n >= 0x10000 and n & (n - 1) == 0


def strip_capsule(d):
    """Bóc header capsule nếu phần còn lại đúng cỡ chip (2^n). Trả về (dữ liệu, ghi chú hoặc None)."""
    if len(d) < 0x10100:
        return d, None
    g = str(uuid.UUID(bytes_le=bytes(d[:16]))).upper()
    if g not in CAPSULES:
        return d, None
    hsz = struct.unpack_from("<I", d, 16)[0]
    if 0x1C <= hsz <= 0x10000 and _pow2(len(d) - hsz):
        return d[hsz:], f"Đã bóc header {CAPSULES[g]} ({hsz:#x} byte)"
    return d, f"File là {CAPSULES[g]} nhưng không bóc được header (cỡ lạ) — giữ nguyên"


def unpack(body, name="bios"):
    meta = {"source": name, "member": None, "note": None}
    data = body
    if body[:4] == b"PK\x03\x04":
        z = zipfile.ZipFile(io.BytesIO(body))
        cands = [i for i in z.infolist() if not i.is_dir() and not i.filename.lower().endswith(SKIP_EXT) and i.file_size <= 70 * 1024 * 1024]
        if not cands:
            raise ValueError("Trong gói zip không có file BIOS (chỉ có công cụ / hướng dẫn)")
        big = max(cands, key=lambda i: i.file_size)
        data = z.read(big)
        meta["member"] = big.filename
    data, meta["note"] = strip_capsule(data)
    meta["size"] = len(data)
    return data, meta
