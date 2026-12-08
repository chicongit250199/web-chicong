#!/usr/bin/env python3
# Tạo hình minh họa SVG cho Giáo trình (public/img/lessons/*.svg). Chạy: python3 content/lesson-svg.py
# Hình buck.svg / buck-waves.svg vẽ riêng (giữ nguyên file).
import math, os

OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'img', 'lessons')
FONT = 'font-family="Be Vietnam Pro, Segoe UI, Arial, sans-serif"'
INK, MUTED, RED, PUR, AMB, BLU, ORG, TEAL, GND = '#1e293b', '#64748b', '#dc2626', '#7c3aed', '#b45309', '#2563eb', '#ea580c', '#0f766e', '#475569'
BG = '#fffdf7'


class S:
    def __init__(self, w, h, title=None):
        self.w, self.h, self.o = w, h, []
        self.o.append(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}"><rect width="{w}" height="{h}" rx="14" fill="{BG}"/>')
        if title: self.t(w / 2, 28, title, 16, INK, 'middle', 'bold')

    def t(self, x, y, s, size=13, fill=INK, anchor='start', w='normal', italic=False):
        st = ' font-style="italic"' if italic else ''
        s = str(s).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
        self.o.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{fill}" text-anchor="{anchor}" font-weight="{w}"{st} {FONT}>{s}</text>')

    def l(self, pts, c=INK, w=2.2, dash=None):
        d = f' stroke-dasharray="{dash}"' if dash else ''
        self.o.append('<polyline fill="none" stroke="%s" stroke-width="%s" stroke-linejoin="round" stroke-linecap="round"%s points="%s"/>' % (c, w, d, ' '.join(f'{x},{y}' for x, y in pts)))

    def r(self, x, y, w, h, fill='#fff', stroke=INK, rx=6, sw=2):
        self.o.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"/>')

    def c(self, x, y, r=4, fill=INK, stroke='none'):
        self.o.append(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{fill}" stroke="{stroke}" stroke-width="2"/>')

    def raw(self, s): self.o.append(s)

    def arrow(self, x1, y1, x2, y2, c=INK, w=2.2):
        self.l([(x1, y1), (x2, y2)], c, w)
        a = math.atan2(y2 - y1, x2 - x1); L = 9
        p1 = (x2 - L * math.cos(a - 0.4), y2 - L * math.sin(a - 0.4)); p2 = (x2 - L * math.cos(a + 0.4), y2 - L * math.sin(a + 0.4))
        self.o.append(f'<polygon points="{x2},{y2} {p1[0]:.1f},{p1[1]:.1f} {p2[0]:.1f},{p2[1]:.1f}" fill="{c}"/>')

    # linh kiện ký hiệu
    def res_v(self, x, y1, y2, label=None, val=None):  # điện trở đứng từ y1 tới y2
        m = (y1 + y2) / 2
        self.l([(x, y1), (x, m - 20)]); self.l([(x, m + 20), (x, y2)])
        self.r(x - 9, m - 20, 18, 40, '#fff', INK, 3)
        if label: self.t(x + 16, m - 3, label, 13, INK, 'start', 'bold')
        if val: self.t(x + 16, m + 13, val, 12, MUTED)

    def res_h(self, x1, x2, y, label=None, val=None):
        m = (x1 + x2) / 2
        self.l([(x1, y), (m - 20, y)]); self.l([(m + 20, y), (x2, y)])
        self.r(m - 20, y - 9, 40, 18, '#fff', INK, 3)
        if label: self.t(m, y - 15, label, 12, INK, 'middle', 'bold')
        if val: self.t(m, y + 25, val, 11, MUTED, 'middle')

    def cap_v(self, x, y1, y2, label=None):
        m = (y1 + y2) / 2
        self.l([(x, y1), (x, m - 5)]); self.l([(x, m + 5), (x, y2)])
        self.l([(x - 14, m - 5), (x + 14, m - 5)], INK, 3); self.l([(x - 14, m + 5), (x + 14, m + 5)], INK, 3)
        if label: self.t(x + 18, m + 4, label, 11, MUTED)

    def gnd(self, x, y, label=True):
        self.l([(x - 12, y), (x + 12, y)], GND, 2.5); self.l([(x - 7, y + 5), (x + 7, y + 5)], GND, 2); self.l([(x - 3, y + 10), (x + 3, y + 10)], GND, 2)
        if label: self.t(x + 16, y + 8, 'GND', 11, GND, 'start', 'bold')

    def coil_h(self, x, y, n=4, c=INK):
        self.o.append(f'<path d="M{x},{y} ' + ' '.join('a9,9 0 0,1 18,0' for _ in range(n)) + f'" fill="none" stroke="{c}" stroke-width="2.4"/>')

    def diode_h(self, x, y, c=INK, rev=False):  # anode trái -> cathode phải (rev: ngược lại)
        if not rev:
            self.o.append(f'<polygon points="{x},{y-10} {x},{y+10} {x+18},{y}" fill="{c}"/>'); self.l([(x + 18, y - 10), (x + 18, y + 10)], c, 3)
        else:
            self.o.append(f'<polygon points="{x+18},{y-10} {x+18},{y+10} {x},{y}" fill="{c}"/>'); self.l([(x, y - 10), (x, y + 10)], c, 3)

    def box(self, x, y, w, h, title, sub=None, fill='#fff', stroke=INK, tc=INK):
        self.r(x, y, w, h, fill, stroke)
        cy = y + h / 2 + (0 if sub else 5)
        self.t(x + w / 2, cy - (4 if sub else 0), title, 13, tc, 'middle', 'bold')
        if sub: self.t(x + w / 2, cy + 13, sub, 11, MUTED, 'middle')

    def note(self, y, s, size=12):
        self.t(self.w / 2, y, s, size, MUTED, 'middle')

    def save(self, name):
        self.o.append('</svg>')
        with open(os.path.join(OUT, name), 'w') as f: f.write('\n'.join(self.o))


# ---------------------------------------------------------------- 1. nhận diện linh kiện
def components():
    s = S(900, 470, 'Nhận diện linh kiện dán trên mainboard')
    PCB, PAD = '#24324a', '#c9a227'
    items = [
        ('R / PR', 'Điện trở dán', 'thân đen, in mã số'),
        ('C / PC', 'Tụ gốm MLCC', 'nâu/vàng, không chữ'),
        ('PC', 'Tụ polymer / tantalum', 'khối đen, vạch = cực +'),
        ('PL', 'Cuộn cảm', 'khối xám, in R47 / 1R0'),
        ('PR', 'Trở shunt (đo dòng)', 'to, in R005 / R010'),
        ('F / PF', 'Cầu chì', 'in mã / ký hiệu dòng'),
        ('Q / D / U', 'Vỏ SOT-23 (3 chân)', 'có thể là MOSFET, diode…'),
        ('PQ', 'MOSFET 8 chân', 'mặt dưới có tấm tản nhiệt'),
        ('PU / U', 'IC (QFN)', 'chấm tròn = chân 1'),
        ('Y / X', 'Thạch anh', '32.768 kHz, 24 / 25 MHz…'),
    ]
    for i, (des, name, hint) in enumerate(items):
        col, row = i % 5, i // 5
        x, y = 20 + col * 174, 50 + row * 205
        s.r(x, y, 164, 190, '#fff', '#e2e8f0', 10, 1.5)
        s.r(x + 12, y + 12, 140, 100, PCB, PCB, 8, 1)
        cx, cy = x + 82, y + 62
        if i == 0:
            s.r(cx - 34, cy - 12, 14, 24, PAD, PAD, 2, 1); s.r(cx + 20, cy - 12, 14, 24, PAD, PAD, 2, 1)
            s.r(cx - 22, cy - 13, 44, 26, '#111', '#111', 2, 1); s.t(cx, cy + 5, '103', 13, '#f8fafc', 'middle', 'bold')
        elif i == 1:
            s.r(cx - 34, cy - 12, 14, 24, '#d1d5db', '#d1d5db', 2, 1); s.r(cx + 20, cy - 12, 14, 24, '#d1d5db', '#d1d5db', 2, 1)
            s.r(cx - 22, cy - 12, 44, 24, '#a87b4f', '#8b5e34', 2, 1)
        elif i == 2:
            s.r(cx - 40, cy - 26, 80, 52, '#111', '#111', 4, 1); s.r(cx - 40, cy - 26, 12, 52, '#7c2d12', '#7c2d12', 2, 1)
            s.t(cx + 6, cy - 2, '330', 13, '#f8fafc', 'middle', 'bold'); s.t(cx + 6, cy + 14, '2.5V', 11, '#cbd5e1', 'middle')
        elif i == 3:
            s.r(cx - 34, cy - 34, 68, 68, '#6b7280', '#4b5563', 6, 2); s.t(cx, cy + 5, 'R47', 14, '#f8fafc', 'middle', 'bold')
        elif i == 4:
            s.r(cx - 46, cy - 14, 18, 28, PAD, PAD, 2, 1); s.r(cx + 28, cy - 14, 18, 28, PAD, PAD, 2, 1)
            s.r(cx - 32, cy - 15, 64, 30, '#111', '#111', 2, 1); s.t(cx, cy + 5, 'R010', 13, '#f8fafc', 'middle', 'bold')
        elif i == 5:
            s.r(cx - 30, cy - 10, 12, 20, PAD, PAD, 2, 1); s.r(cx + 18, cy - 10, 12, 20, PAD, PAD, 2, 1)
            s.r(cx - 20, cy - 11, 40, 22, '#f1f5f9', '#cbd5e1', 2, 1); s.t(cx, cy + 4, 'F', 12, INK, 'middle', 'bold')
        elif i == 6:
            s.r(cx - 18, cy - 12, 36, 24, '#111', '#111', 2, 1); s.t(cx, cy + 4, 'A7', 11, '#f8fafc', 'middle')
            for px in (cx - 10, cx + 10): s.r(px - 4, cy + 12, 8, 10, PAD, PAD, 1, 1)
            s.r(cx - 4, cy - 22, 8, 10, PAD, PAD, 1, 1)
        elif i == 7:
            s.r(cx - 30, cy - 26, 60, 52, '#111', '#111', 3, 1); s.c(cx - 20, cy - 16, 4, '#475569')
            for k in range(4):
                s.r(cx - 40, cy - 22 + k * 13, 10, 7, PAD, PAD, 1, 1)
            s.r(cx + 30, cy - 24, 10, 48, PAD, PAD, 1, 1)
            s.t(cx + 2, cy + 6, 'PQ', 12, '#f8fafc', 'middle', 'bold')
        elif i == 8:
            s.r(cx - 30, cy - 30, 60, 60, '#111', '#111', 3, 1); s.c(cx - 20, cy - 20, 4, '#475569')
            for k in range(5):
                for side in range(4):
                    o = -20 + k * 10
                    if side == 0: s.r(cx + o - 2, cy - 36, 4, 6, PAD, PAD, 1, 1)
                    if side == 1: s.r(cx + o - 2, cy + 30, 4, 6, PAD, PAD, 1, 1)
                    if side == 2: s.r(cx - 36, cy + o - 2, 6, 4, PAD, PAD, 1, 1)
                    if side == 3: s.r(cx + 30, cy + o - 2, 6, 4, PAD, PAD, 1, 1)
            s.t(cx, cy + 5, 'IC', 13, '#f8fafc', 'middle', 'bold')
        elif i == 9:
            s.r(cx - 32, cy - 14, 64, 28, '#d4d4d8', '#a1a1aa', 12, 2); s.t(cx, cy + 4, '32.768', 11, INK, 'middle', 'bold')
        s.t(x + 82, y + 135, des, 15, AMB, 'middle', 'bold')
        s.t(x + 82, y + 155, name, 12, INK, 'middle', 'bold')
        s.t(x + 82, y + 172, hint, 11, MUTED, 'middle')
    s.note(462, 'Hình minh họa — kích thước, màu sắc thực tế khác nhau theo hãng. Luôn đối chiếu boardview / schematic.', 11)
    s.save('linh-kien.svg')


# ---------------------------------------------------------------- 2. cầu phân áp + ACDET
def divider():
    s = S(860, 340, 'Cầu phân áp — cơ bản và ví dụ chân ACDET của IC sạc')
    # a
    s.t(40, 62, 'A. Cầu cơ bản', 14, INK, 'start', 'bold')
    s.t(150, 92, 'Vin = 19V', 13, RED, 'middle', 'bold'); s.l([(150, 98), (150, 110)], RED)
    s.res_v(150, 110, 180, 'R1', '100k'); s.c(150, 190, 4)
    s.l([(150, 180), (150, 200)]); s.l([(150, 190), (240, 190)], AMB, 2.5); s.t(248, 195, 'Vout ≈ 3,17V', 13, AMB, 'start', 'bold')
    s.res_v(150, 200, 270, 'R2', '20k'); s.gnd(150, 272)
    s.t(40, 315, 'Vout = 19 × 20 / (100 + 20) = 3,17V', 13, TEAL, 'start', 'bold')
    # b
    s.l([(430, 46), (430, 320)], '#e2e8f0', 1.5)
    s.t(460, 62, 'B. Nhận biết adapter (ví dụ minh họa)', 14, INK, 'start', 'bold')
    s.box(470, 80, 110, 44, 'Adapter', '19V', '#fee2e2', RED)
    s.l([(580, 102), (620, 102), (620, 120)], RED, 2.5)
    s.res_v(620, 120, 190, 'R trên', '430k'); s.c(620, 200, 4)
    s.l([(620, 190), (620, 210)]); s.res_v(620, 210, 280, 'R dưới', '66,5k'); s.gnd(620, 282)
    s.l([(620, 200), (720, 200)], AMB, 2.5)
    s.box(720, 170, 120, 70, 'IC sạc', 'chân ACDET', '#fef3c7', AMB)
    s.t(660, 192, '≈ 2,55V', 12, AMB, 'start', 'bold')
    s.t(460, 315, 'ACDET > ngưỡng (BQ24780S ≈ 2,4V) → IC báo ACOK.', 12, TEAL)
    s.t(460, 332, 'Đứt / lệch trở cầu này → máy không nhận sạc dù adapter tốt.', 12, MUTED)
    s.save('cau-phan-ap.svg')


# ---------------------------------------------------------------- 3. trở shunt
def shunt():
    s = S(860, 260, 'Trở shunt đo dòng: sụt áp nhỏ tỉ lệ với dòng')
    s.box(40, 90, 120, 50, 'Từ adapter', 'qua MOSFET đầu vào', '#fee2e2', RED)
    s.l([(160, 115), (330, 115)], RED, 3)
    s.r(330, 100, 120, 30, '#111', '#111', 3, 1); s.t(390, 120, 'R010 (10mΩ)', 12, '#f8fafc', 'middle', 'bold')
    s.l([(450, 115), (640, 115)], RED, 3); s.box(640, 90, 180, 50, 'B+', 'cấp các nguồn buck, sạc pin', '#fee2e2', RED)
    s.c(300, 115, 4, RED); s.c(480, 115, 4, RED)
    s.l([(300, 115), (300, 185), (360, 185)], BLU); s.l([(480, 115), (480, 185), (420, 185)], BLU)
    s.box(360, 165, 60, 40, 'IC', None, '#fef3c7', AMB)
    s.t(300, 210, 'ACP', 12, BLU, 'middle', 'bold'); s.t(480, 210, 'ACN', 12, BLU, 'middle', 'bold')
    s.t(390, 82, 'Dòng 3A × 0,01Ω = 30mV', 13, TEAL, 'middle', 'bold')
    s.note(245, 'IC đọc sụt áp giữa hai đầu shunt để tính dòng. Shunt bong / nứt → không nhận sạc, báo sai dòng, sạc chập chờn.')
    s.save('tro-shunt.svg')


# ---------------------------------------------------------------- 4. MOSFET
def mosfet():
    s = S(900, 360, 'MOSFET: ký hiệu, chân G–D–S và cách đo bằng VOM (thang diode)')

    def sym(x, y, n=True, label=''):
        # thân
        s.l([(x, y - 30), (x, y + 30)], INK, 3)  # gate plate
        s.l([(x - 30, y + 20), (x - 6, y + 20)], INK)  # gate lead (vào dưới)
        s.l([(x - 6, y + 20), (x - 6, y - 25)], INK, 3)
        s.l([(x, y - 22), (x + 30, y - 22), (x + 30, y - 50)])  # D
        s.l([(x, y + 22), (x + 30, y + 22), (x + 30, y + 50)])  # S
        s.l([(x, y), (x + 30, y), (x + 30, y + 22)])
        if n: s.raw(f'<polygon points="{x+4},{y} {x+15},{y-6} {x+15},{y+6}" fill="{INK}"/>')
        else: s.raw(f'<polygon points="{x+26},{y} {x+15},{y-6} {x+15},{y+6}" fill="{INK}"/>')
        # diode thân
        s.l([(x + 30, y - 22), (x + 50, y - 22)]); s.l([(x + 30, y + 22), (x + 50, y + 22)])
        if n: s.raw(f'<polygon points="{x+42},{y+10} {x+58},{y+10} {x+50},{y-6}" fill="{PUR}"/>'); s.l([(x + 42, y - 8), (x + 58, y - 8)], PUR, 2.5)  # N: anode S (dưới), cathode D (trên)
        else: s.raw(f'<polygon points="{x+42},{y+10} {x+58},{y+10} {x+50},{y-6}" fill="{PUR}"/>'); s.l([(x + 42, y - 8), (x + 58, y - 8)], PUR, 2.5)  # P: anode D (dưới), cathode S (trên)
        s.l([(x + 50, y - 22), (x + 50, y + 22)], PUR, 1.5)
        top, bot = ('D', 'S') if n else ('S', 'D')
        s.t(x + 30, y - 56, top, 14, RED, 'middle', 'bold'); s.t(x + 30, y + 68, bot, 14, RED, 'middle', 'bold'); s.t(x - 38, y + 25, 'G', 14, BLU, 'middle', 'bold')
        s.t(x + 20, y + 95, label, 14, INK, 'middle', 'bold')

    sym(100, 150, True, 'Kênh N'); s.t(120, 268, 'Mở khi VG cao hơn VS', 12, MUTED, 'middle')
    sym(280, 150, False, 'Kênh P'); s.t(300, 268, 'Mở khi VG thấp hơn VS', 12, MUTED, 'middle')
    s.t(210, 300, 'Mũi tên tím = diode thân (có sẵn bên trong)', 12, PUR, 'middle')
    # đo
    s.l([(420, 46), (420, 340)], '#e2e8f0', 1.5)
    s.t(450, 66, 'Đo MOSFET kênh N (đã tháo ra, thang diode)', 14, INK, 'start', 'bold')
    rows = [('Que đỏ S – que đen D', '0,4 – 0,7V', 'diode thân — tốt', TEAL),
            ('Que đỏ D – que đen S', 'OL', 'bình thường', TEAL),
            ('G – S, G – D (2 chiều)', 'OL', 'bình thường', TEAL),
            ('D – S cả 2 chiều ≈ 0', '0,00x', 'CHẬP — thay MOSFET', RED)]
    for k, (a, b, c, col) in enumerate(rows):
        y = 100 + k * 52
        s.r(450, y, 420, 42, '#fff' if col == TEAL else '#fef2f2', '#e2e8f0', 8, 1.2)
        s.t(464, y + 26, a, 13, INK); s.t(690, y + 26, b, 14, col, 'middle', 'bold'); s.t(740, y + 26, c, 12, col)
    s.t(450, 325, 'Chập 3 chân để xả gate trước khi đo. Đo trên main: so với main tốt.', 12, MUTED)
    s.save('mosfet.svg')


# ---------------------------------------------------------------- 5. diode
def diode():
    s = S(860, 280, 'Diode: chiều dẫn và cách đo')
    s.l([(60, 110), (130, 110)]); s.diode_h(130, 110); s.l([(148, 110), (220, 110)])
    s.t(70, 95, 'Anode (+)', 12, RED, 'start', 'bold'); s.t(160, 95, 'Cathode (−)', 12, BLU, 'start', 'bold')
    s.arrow(80, 140, 200, 140, TEAL); s.t(140, 160, 'dòng chỉ đi một chiều', 12, TEAL, 'middle')
    # vỏ SMD
    s.r(60, 190, 90, 40, '#111', '#111', 4, 1); s.r(130, 190, 14, 40, '#e5e7eb', '#e5e7eb', 1, 1)
    s.t(160, 215, '← vạch trên thân = Cathode', 12, MUTED)
    s.l([(400, 46), (400, 260)], '#e2e8f0', 1.5)
    s.t(430, 66, 'Đo thang diode', 14, INK, 'start', 'bold')
    rows = [('Đỏ Anode – đen Cathode', '0,2 – 0,7V', 'dẫn (Schottky thấp hơn)', TEAL), ('Đỏ Cathode – đen Anode', 'OL', 'chặn — bình thường', TEAL),
            ('Cả 2 chiều ≈ 0', '0,00x', 'CHẬP', RED), ('Cả 2 chiều OL', 'OL', 'ĐỨT', RED)]
    for k, (a, b, c, col) in enumerate(rows):
        y = 84 + k * 44
        s.r(430, y, 410, 36, '#fff' if col == TEAL else '#fef2f2', '#e2e8f0', 8, 1.2)
        s.t(444, y + 23, a, 12, INK); s.t(660, y + 23, b, 13, col, 'middle', 'bold'); s.t(712, y + 23, c, 12, col)
    s.note(272, 'TVS chống tĩnh điện ở cổng USB / jack sạc hay chập → rail chạm mass.', 12)
    s.save('diode.svg')


# ---------------------------------------------------------------- 6. đường nguồn laptop
def laptop_power():
    s = S(960, 430, 'Đường nguồn laptop: từ adapter tới các rail')
    s.box(20, 70, 100, 50, 'Adapter', '19–20V', '#fee2e2', RED)
    s.box(150, 70, 100, 50, 'Jack DC', 'cầu chì, TVS', '#fff', INK)
    s.box(280, 70, 130, 50, 'MOSFET đầu vào', '(ACFET, 2 con)', '#fff', INK)
    s.box(440, 70, 100, 50, 'Shunt', 'R010', '#fff', INK)
    s.box(570, 64, 120, 62, 'B+', '(19V)', '#fee2e2', RED)
    for a, b in ((120, 150), (250, 280), (410, 440), (540, 570)): s.arrow(a, 95, b, 95, RED)
    s.box(300, 190, 190, 64, 'IC sạc', 'ACDET · ACOK · ACDRV', '#fef3c7', AMB)
    s.l([(345, 190), (345, 120)], AMB, 2, '5 4'); s.t(352, 160, 'ACDRV', 11, AMB)
    s.l([(470, 190), (470, 135), (490, 120)], AMB, 2, '5 4'); s.t(476, 160, 'ACP/ACN', 11, AMB)
    s.box(300, 300, 190, 54, 'MOSFET pin (BATFET)', None)
    s.box(300, 370, 190, 44, 'Pin laptop', None, '#e0e7ff', BLU)
    s.l([(395, 254), (395, 300)], AMB, 2.5); s.l([(395, 354), (395, 370)], BLU, 2.5)
    s.l([(490, 327), (630, 327), (630, 126)], BLU, 2.5); s.t(560, 320, 'pin ↔ B+', 11, BLU, 'middle')
    s.box(60, 190, 170, 64, 'EC', 'nhận ACOK, điều khiển sạc', '#ede9fe', PUR)
    s.l([(230, 222), (300, 222)], PUR, 2, '5 4'); s.t(265, 215, 'ACOK', 11, PUR, 'middle')
    rails = [('+3VALW / +5VALW', 'nguồn chờ'), ('+1.2V RAM', 'VDDQ, VTT'), ('+VCORE', 'CPU nhiều pha'), ('GPU / +3VS…', 'nguồn thứ cấp')]
    for k, (a, b) in enumerate(rails):
        y = 60 + k * 82
        s.box(780, y, 160, 58, a, b, '#fff', INK)
        s.l([(690, 95), (730, 95), (730, y + 29), (780, y + 29)], RED, 2)
    s.t(740, 52, 'các nguồn buck', 11, MUTED, 'middle')
    s.note(422, 'Đo theo chiều mũi tên: mất ở khối nào thì xử lý khối đó. Một số máy cấp B+ từ pin khi rút adapter (qua BATFET).', 11)
    s.save('nguon-laptop.svg')


# ---------------------------------------------------------------- 7. USB-C PD
def usbc():
    s = S(920, 360, 'Sạc USB-C PD: đàm phán 5V → 20V')
    s.box(20, 80, 140, 70, 'Adapter USB-C', '0V → 5V khi nhận máy', '#fee2e2', RED)
    s.r(200, 70, 110, 220, '#f1f5f9', INK, 10)
    s.t(255, 62, 'Cổng Type-C', 12, INK, 'middle', 'bold')
    for k, (p, c) in enumerate((('VBUS', RED), ('CC1 / CC2', BLU), ('SBU', MUTED), ('D+ / D−', MUTED), ('GND', GND))):
        s.t(255, 100 + k * 40, p, 13, c, 'middle', 'bold')
    s.l([(160, 115), (200, 115)], RED, 3)
    s.box(400, 180, 160, 70, 'IC PD', 'TPS6598x, CCGx…', '#dbeafe', BLU)
    s.l([(310, 136), (360, 136), (360, 215), (400, 215)], BLU, 2.5); s.t(372, 160, 'CC', 12, BLU, 'start', 'bold')
    s.box(400, 70, 160, 60, 'MOSFET VBUS', None)
    s.l([(310, 96), (400, 96)], RED, 3)
    s.l([(480, 180), (480, 130)], BLU, 2, '5 4'); s.t(486, 160, 'mở', 11, BLU)
    s.box(620, 70, 140, 60, 'IC sạc', 'buck-boost', '#fef3c7', AMB)
    s.arrow(560, 100, 620, 100, RED); s.box(800, 70, 100, 60, 'B+', None, '#fee2e2', RED); s.arrow(760, 100, 800, 100, RED)
    s.box(620, 190, 140, 50, 'EC', None, '#ede9fe', PUR); s.l([(560, 215), (620, 215)], PUR, 2, '5 4'); s.t(590, 208, 'I2C', 11, PUR, 'middle')
    steps = ['① Cắm: CC nhận ra máy → adapter mới cấp 5V', '② IC PD nói chuyện qua CC → chọn 20V', '③ Adapter nâng 20V, IC PD mở MOSFET VBUS → IC sạc → B+']
    for k, st in enumerate(steps): s.t(400, 290 + k * 20, st, 13, INK)
    s.t(40, 300, 'Đứng 5V → lỗi đàm phán', 13, RED, 'start', 'bold'); s.t(40, 320, '(IC PD, CC, firmware PD)', 12, MUTED)
    s.save('usb-c-pd.svg')


# ---------------------------------------------------------------- 8. power sequence
def power_seq():
    rows = [('Adapter / B+', RED, [(0, 1)]), ('+3VALW / +5VALW', RED, [(1, 1)]), ('RSMRST#', PUR, [(2, 1)]),
            ('Nút nguồn (PWRBTN#)', BLU, 'pulse'), ('SLP_S4# / SLP_S3#', PUR, [(4, 1)]), ('Nguồn RAM, +3VS, +5VS…', AMB, [(5, 1)]),
            ('PGOOD các nguồn', TEAL, [(6, 1)]), ('VR_ON → VCORE', AMB, [(7, 1)]), ('PCH_PWROK / SYS_PWROK', TEAL, [(8, 1)]), ('PLTRST#', PUR, [(9, 1)])]
    H = 34; top = 60; x0 = 230; step = 66
    s = S(940, top + len(rows) * H + 70, 'Trình tự kích nguồn (Intel, minh họa)')
    for k in range(11):
        x = x0 + k * step; s.l([(x, top - 6), (x, top + len(rows) * H)], '#e2e8f0', 1, '3 4')
    for i, (name, c, ev) in enumerate(rows):
        y = top + i * H; lo, hi = y + H - 8, y + 8
        s.t(20, y + H / 2 + 4, name, 12, c, 'start', 'bold')
        if ev == 'pulse':
            t0 = x0 + 3 * step
            s.l([(x0, hi), (t0, hi), (t0, lo), (t0 + 30, lo), (t0 + 30, hi), (x0 + 10 * step, hi)], c, 2.2)
            s.t(t0 + 34, lo - 2, 'bấm', 10, c)
        else:
            t = x0 + ev[0][0] * step
            s.l([(x0, lo), (t, lo), (t + 6, hi), (x0 + 10 * step, hi)], c, 2.2)
    for k in range(10):
        s.t(x0 + k * step + 8, top - 12, str(k + 1), 11, MUTED, 'middle', 'bold')
    y = top + len(rows) * H + 26
    s.note(y, 'Tín hiệu nào không lên → kiểm tra điều kiện ngay trước nó (nguồn nuôi, EN, PGOOD bước trước).', 12)
    s.note(y + 20, 'Tên và thứ tự thực tế xem trang Power Sequence trong schematic của từng máy.', 11)
    s.save('power-sequence.svg')


# ---------------------------------------------------------------- 9. VCORE nhiều pha
def vcore():
    s = S(900, 410, 'Nguồn VCORE nhiều pha (ví dụ 3 pha)')
    s.box(30, 130, 150, 110, 'IC PWM VCORE', 'đa pha', '#fef3c7', AMB)
    for k in range(3):
        y = 70 + k * 100
        s.box(260, y, 150, 56, f'Pha {k+1}', 'driver + 2 MOSFET / DrMOS')
        s.l([(180, 150 + k * 30), (220, 150 + k * 30), (220, y + 28), (260, y + 28)], BLU, 2)
        s.l([(410, y + 28), (450, y + 28)], PUR, 2.5); s.coil_h(450, y + 28, 4); s.l([(522, y + 28), (580, y + 28), (580, 195)], AMB, 2.5)
        s.t(486, y + 14, f'PL{k+1}', 11, MUTED, 'middle')
    s.l([(580, 195), (640, 195)], AMB, 3.5)
    s.cap_v(620, 195, 260, 'tụ ra'); s.gnd(620, 262, False)
    s.box(660, 160, 200, 70, 'CPU', '+VCORE (≈0,6 – 1,5V)', '#fee2e2', RED)
    s.l([(760, 230), (760, 345), (105, 345), (105, 240)], TEAL, 2, '6 4'); s.t(430, 364, 'SVID (SCLK · SDATA · ALERT#): CPU báo mức áp cần → IC chỉnh VCORE', 12, TEAL, 'middle')
    s.t(105, 290, 'CSP/CSN: đọc dòng từng pha', 11, MUTED, 'middle')
    s.note(392, 'Pha nào MOSFET chập → cả VCORE chập. Tách từng pha bằng cách nhấc cuộn cảm PL1, PL2… để tìm.', 11)
    s.save('vcore.svg')


# ---------------------------------------------------------------- 10. SPI flash
def spi():
    s = S(860, 300, 'Chip BIOS SPI (SOIC-8) — sơ đồ chân 25-series (W25Q, MX25L, GD25…)')
    s.r(330, 70, 200, 190, '#111', '#111', 6, 1); s.c(352, 92, 7, '#475569')
    s.t(430, 160, 'W25Q128', 15, '#f8fafc', 'middle', 'bold'); s.t(430, 180, 'FV / JV / FW…', 11, '#cbd5e1', 'middle')
    left = [('1', 'CS#', 'chọn chip'), ('2', 'DO (IO1)', 'dữ liệu ra'), ('3', 'WP# (IO2)', 'chống ghi'), ('4', 'GND', 'mass')]
    right = [('8', 'VCC', '1,8V hoặc 3,3V'), ('7', 'HOLD# (IO3)', ''), ('6', 'CLK', 'xung nhịp'), ('5', 'DI (IO0)', 'dữ liệu vào')]
    for k, (n, p, d) in enumerate(left):
        y = 95 + k * 45; s.r(300, y - 8, 30, 16, '#d4d4d8', '#a1a1aa', 2, 1); s.t(315, y + 5, n, 11, INK, 'middle', 'bold')
        s.t(290, y + 5, p, 13, RED if p == 'CS#' else INK, 'end', 'bold'); s.t(290, y + 21, d, 11, MUTED, 'end')
    for k, (n, p, d) in enumerate(right):
        y = 95 + k * 45; s.r(530, y - 8, 30, 16, '#d4d4d8', '#a1a1aa', 2, 1); s.t(545, y + 5, n, 11, INK, 'middle', 'bold')
        s.t(570, y + 5, p, 13, RED if p in ('VCC', 'CLK') else INK, 'start', 'bold')
        if d: s.t(570, y + 21, d, 11, MUTED)
    s.t(430, 58, 'chấm tròn = chân 1', 11, MUTED, 'middle')
    s.note(285, 'Mã có W (W25Q128FW / JW) thường là 1,8V → máy nạp phải dùng adapter 1,8V. Tra datasheet theo đúng mã in trên chip.', 11)
    s.save('spi-bios.svg')


# ---------------------------------------------------------------- 11. đọc dòng
def current():
    pats = [('Không ăn dòng', 'jack, MOSFET đầu vào, IC sạc, mất nguồn chờ', [(0, 0), (1, 0)], RED),
            ('Đứng ~0,02A, bấm không đổi', 'EC, nút nguồn, RSMRST#, thạch anh RTC', [(0, .04), (1, .04)], AMB),
            ('Bấm lên rồi tụt về', 'thiếu nguồn thứ cấp / PGOOD, chập rail', [(0, .04), (.4, .04), (.42, .3), (.6, .3), (.62, .04), (1, .04)], ORG),
            ('Lên 0,3–1A, dao động', 'đã chạy BIOS: RAM, BIOS, màn hình', [(0, .04), (.4, .04), (.42, .5)] + [(.45 + k * .05, .55 + .15 * math.sin(k * 1.7)) for k in range(12)], TEAL)]
    s = S(900, 400, 'Bắt bệnh theo dòng trên nguồn đo (cấp 19–20V)')
    for i, (t, d, pts, c) in enumerate(pats):
        col, row = i % 2, i // 2
        x, y = 30 + col * 435, 50 + row * 170
        s.r(x, y, 415, 155, '#fff', '#e2e8f0', 10, 1.5)
        s.t(x + 14, y + 24, t, 14, c, 'start', 'bold'); s.t(x + 14, y + 42, d, 11, MUTED)
        gx, gy, gw, gh = x + 40, y + 58, 350, 80
        s.l([(gx, gy), (gx, gy + gh), (gx + gw, gy + gh)], '#94a3b8', 1.5)
        s.t(gx - 6, gy + 8, 'A', 10, MUTED, 'end'); s.t(gx + gw, gy + gh + 14, 'thời gian', 10, MUTED, 'end')
        bx = gx + .4 * gw; s.l([(bx, gy), (bx, gy + gh)], BLU, 1, '3 3'); s.t(bx + 4, gy + 10, 'bấm nút', 10, BLU)
        s.l([(gx + px * gw, gy + gh - py * gh) for px, py in pts], c, 2.6)
    s.note(392, 'Mức dòng chỉ để tham khảo — ghi lại dòng của máy tốt cùng loại vào hồ sơ ca bệnh để so sánh.', 11)
    s.save('doc-dong.svg')


# ---------------------------------------------------------------- 12. đo trở kháng + bơm áp
def measure():
    s = S(920, 340, 'Đo trở kháng rail và bơm áp tìm chập')
    # trái: VOM
    s.t(40, 62, 'A. Đo trở kháng (máy đã ngắt nguồn)', 14, INK, 'start', 'bold')
    s.r(60, 90, 120, 170, '#fde68a', AMB, 14); s.r(76, 106, 88, 44, '#ecfccb', '#4d7c0f', 4, 1.5); s.t(120, 136, '0,512', 18, INK, 'middle', 'bold')
    s.t(120, 180, 'thang diode', 11, INK, 'middle')
    s.c(95, 235, 8, '#111'); s.c(145, 235, 8, RED)
    s.box(250, 110, 150, 50, 'Rail (VD +3VALW)', 'chân cuộn cảm / tụ', '#fff')
    s.box(250, 200, 150, 50, 'GND', 'vỏ cổng USB, lỗ ốc', '#fff')
    s.l([(95, 235), (95, 290), (215, 290), (215, 135), (250, 135)], '#111', 2.5); s.t(222, 104, 'que đen', 11, INK, 'start')
    s.l([(145, 235), (145, 275), (230, 275), (230, 225), (250, 225)], RED, 2.5); s.t(205, 268, 'que đỏ', 11, RED, 'end')
    s.t(40, 320, 'Ghi giá trị → so với main tốt. ≈ 0 cả 2 chiều = chập.', 12, TEAL, 'start', 'bold')
    s.l([(450, 46), (450, 330)], '#e2e8f0', 1.5)
    # phải: bơm áp
    s.t(480, 62, 'B. Bơm áp (rail đã chập)', 14, INK, 'start', 'bold')
    s.r(480, 90, 170, 120, '#e2e8f0', GND, 10); s.t(565, 118, 'Nguồn đo DC', 13, INK, 'middle', 'bold')
    s.t(565, 146, '1,00 V', 16, RED, 'middle', 'bold'); s.t(565, 170, 'giới hạn 2,00 A', 12, BLU, 'middle')
    s.c(525, 192, 7, '#111'); s.c(605, 192, 7, RED)
    s.l([(605, 192), (605, 240), (700, 240), (700, 160), (730, 160)], RED, 2.5); s.l([(525, 192), (525, 280), (730, 280)], '#111', 2.5)
    s.box(730, 130, 160, 60, 'Rail chập', 'bơm vào chân cuộn cảm', '#fee2e2', RED)
    s.box(730, 255, 160, 50, 'GND', None)
    s.t(810, 225, '→ dò linh kiện nóng', 12, ORG, 'middle', 'bold')
    s.t(480, 325, 'Áp ≤ áp rail, bắt đầu thấp, giới hạn dòng.', 11, MUTED)
    s.save('do-tro-bom-ap.svg')


# ---------------------------------------------------------------- 13. PC: nguồn ATX + kích nguồn
def pc_power():
    s = S(960, 400, 'Mainboard PC: nguồn ATX và đường kích nguồn')
    s.box(20, 140, 150, 120, 'Nguồn ATX (PSU)', None, '#e2e8f0', GND)
    s.t(95, 225, '5VSB · 12V · 5V · 3,3V', 11, MUTED, 'middle')
    s.box(250, 60, 170, 56, 'Super I/O / EC', 'nút nguồn, quạt, PS_ON#', '#ede9fe', PUR)
    s.box(250, 170, 170, 56, 'PCH (chipset)', 'SLP_S3#, PLTRST#', '#dbeafe', BLU)
    s.box(250, 290, 170, 56, 'Chip BIOS', 'SPI 3,3V (thường)', '#fff')
    s.box(520, 60, 180, 56, 'VRM CPU', 'nhiều pha, từ 12V EPS', '#fef3c7', AMB)
    s.box(520, 170, 180, 56, 'Nguồn RAM', 'DDR4 1,2V · DDR5 trên thanh RAM', '#fff')
    s.box(520, 290, 180, 56, 'Nguồn phụ', '1,8V, 1,05V, VCCSA…', '#fff')
    s.box(790, 100, 150, 120, 'CPU', None, '#fee2e2', RED)
    s.l([(170, 160), (210, 160), (210, 88), (250, 88)], PUR, 2.5); s.t(214, 80, '5VSB', 11, PUR)
    s.l([(250, 104), (190, 104), (190, 220), (170, 220)], '#16a34a', 2.5, '6 4'); s.t(196, 150, 'PS_ON#', 11, '#15803d', 'start', 'bold')
    s.l([(170, 250), (230, 250), (230, 198), (250, 198)], GND, 2, '4 4'); s.t(176, 272, 'PWR_OK (xám)', 11, GND)
    s.l([(170, 180), (480, 180), (480, 88), (520, 88)], AMB, 3); s.t(470, 150, '12V EPS 8 chân', 11, AMB, 'end')
    s.l([(700, 88), (750, 88), (750, 140), (790, 140)], AMB, 3); s.l([(335, 116), (335, 170)], PUR, 2, '5 4')
    s.note(375, 'Bấm nút → SIO báo PCH → PCH nhả SLP_S3# → SIO kéo PS_ON# xuống 0V → PSU bật 12V/5V/3,3V → PWR_OK → VRM CPU → PLTRST#', 11)
    s.save('pc-nguon.svg')


def atx24():
    pins_a = [('1', '+3,3V', '#f97316'), ('2', '+3,3V', '#f97316'), ('3', 'GND', '#111'), ('4', '+5V', '#dc2626'), ('5', 'GND', '#111'), ('6', '+5V', '#dc2626'),
              ('7', 'GND', '#111'), ('8', 'PWR_OK', '#9ca3af'), ('9', '+5VSB', '#7c3aed'), ('10', '+12V', '#eab308'), ('11', '+12V', '#eab308'), ('12', '+3,3V', '#f97316')]
    pins_b = [('13', '+3,3V', '#f97316'), ('14', '−12V', '#2563eb'), ('15', 'GND', '#111'), ('16', 'PS_ON#', '#16a34a'), ('17', 'GND', '#111'), ('18', 'GND', '#111'),
              ('19', 'GND', '#111'), ('20', 'NC', '#e5e7eb'), ('21', '+5V', '#dc2626'), ('22', '+5V', '#dc2626'), ('23', '+5V', '#dc2626'), ('24', 'GND', '#111')]
    s = S(960, 300, 'Đầu nguồn ATX 24 chân — sơ đồ chân')
    for row, pins in enumerate((pins_b, pins_a)):
        for k, (n, name, col) in enumerate(pins):
            x, y = 40 + k * 74, 70 + row * 90
            s.r(x, y, 64, 54, col, '#334155', 6, 1.5)
            light = col in ('#eab308', '#e5e7eb', '#9ca3af', '#f97316')
            s.t(x + 32, y + 24, n, 14, INK if light else '#fff', 'middle', 'bold'); s.t(x + 32, y + 43, name, 11, INK if light else '#fff', 'middle', 'bold')
    s.t(40, 255, 'Thử PSU: nối chân 16 (PS_ON#, xanh lá) với GND (đen) → nguồn phải chạy, quạt PSU quay.', 13, INK, 'start', 'bold')
    s.t(40, 278, '5VSB (tím) có ngay khi cắm điện — mất 5VSB thì main không kích được. PWR_OK (xám) lên ≈5V sau khi nguồn ổn định.', 12, MUTED)
    s.save('atx-24pin.svg')


# ---------------------------------------------------------------- 14. VGA
def vga():
    s = S(960, 420, 'Card VGA: các khối nguồn chính')
    s.box(20, 70, 160, 60, 'Khe PCIe', '12V (≤66W) · 3,3V', '#e2e8f0', GND)
    s.box(20, 160, 160, 60, 'Đầu nguồn phụ', '6 / 8 pin, 12VHPWR', '#fee2e2', RED)
    s.l([(180, 100), (240, 100)], RED, 3); s.l([(180, 190), (240, 190)], RED, 3); s.l([(240, 90), (240, 330)], RED, 3.5); s.t(248, 82, '12V', 13, RED, 'start', 'bold')
    s.box(300, 60, 230, 66, 'VRM nhân GPU', 'NVVDD / VDDC — nhiều pha, DrMOS', '#fef3c7', AMB)
    s.box(300, 160, 230, 60, 'VRM bộ nhớ', 'FBVDDQ / MVDD (GDDR6 ≈1,35V)', '#fff')
    s.box(300, 250, 230, 60, 'Nguồn phụ', '1,8V · 0,9V PEX… (tên tùy hãng)', '#fff')
    for y in (93, 190, 280): s.l([(240, y), (300, y)], RED, 2.5)
    s.box(620, 60, 160, 160, 'GPU', None, '#fee2e2', RED)
    s.box(820, 60, 120, 70, 'GDDR', 'chip nhớ', '#dbeafe', BLU); s.box(820, 150, 120, 70, 'GDDR', 'chip nhớ', '#dbeafe', BLU)
    s.l([(530, 93), (620, 93)], AMB, 3); s.l([(530, 190), (580, 190), (580, 240), (880, 240), (880, 220)], BLU, 2.5)
    s.l([(780, 95), (820, 95)], BLU, 2); s.l([(780, 185), (820, 185)], BLU, 2)
    s.l([(530, 280), (700, 280), (700, 220)], GND, 2)
    s.box(620, 300, 150, 50, 'VBIOS', 'SPI 25-series', '#fff'); s.l([(695, 300), (695, 220)], MUTED, 2, '4 4')
    s.box(800, 300, 140, 50, 'Quạt, đèn', 'điều khiển PWM', '#fff')
    s.note(385, 'Cắm card là PC tắt / không lên: đo 12V về GND trên card (VRM chập). Có quạt, không hình: VBIOS, nguồn GPU, VRAM.', 11)
    s.note(405, 'Đo trở kháng NVVDD rất thấp (dưới 1Ω) có thể vẫn bình thường — so với card tốt cùng loại.', 11)
    s.save('vga.svg')


# ---------------------------------------------------------------- công tắc nguồn tải & LDO
def load_switch():
    s = S(960, 400, 'Công tắc nguồn tải (load switch) và LDO')
    s.t(240, 62, '① MOSFET / IC load switch: +3VALW → +3VS', 14, BLU, 'middle', 'bold')
    s.box(20, 90, 120, 50, '+3VALW', 'nguồn chờ', '#fee2e2', RED)
    s.box(190, 85, 120, 60, 'MOSFET', 'hoặc IC switch', '#fff')
    s.box(360, 90, 120, 50, '+3VS', 'tải: PCH, SSD…', '#dbeafe', BLU)
    s.arrow(140, 115, 190, 115, RED); s.arrow(310, 115, 360, 115, BLU)
    s.box(190, 190, 120, 50, 'EC / PCH', 'SUSP#, SYSON…', '#ede9fe', PUR)
    s.l([(250, 190), (250, 145)], PUR, 2, '5 4'); s.t(258, 172, 'EN / gate', 11, PUR)
    s.t(240, 275, 'Không biến đổi điện áp: ra = vào (trừ sụt áp nhỏ).', 12, INK, 'middle')
    s.t(240, 295, 'Có vào, không ra → đo EN / gate, rồi đo chập tải.', 12, MUTED, 'middle')
    s.t(240, 315, 'Ra thấp, MOSFET nóng → tải ăn dòng hoặc gate mở chưa đủ.', 12, MUTED, 'middle')
    s.l([(490, 50), (490, 360)], '#e2e8f0', 2)
    s.t(720, 62, '② LDO (ổn áp tuyến tính): 3,3V → 1,8V', 14, TEAL, 'middle', 'bold')
    s.box(520, 90, 110, 50, 'VIN 3,3V', None, '#fee2e2', RED)
    s.box(670, 80, 110, 70, 'LDO', 'IN · OUT · EN · GND', '#ccfbf1', TEAL)
    s.box(820, 90, 120, 50, 'VOUT 1,8V', None, '#dbeafe', BLU)
    s.arrow(630, 115, 670, 115, RED); s.arrow(780, 115, 820, 115, BLU)
    s.l([(725, 150), (725, 185)]); s.gnd(725, 185)
    s.t(720, 240, 'Điều kiện chạy: VIN > VOUT + sụt áp (dropout), có EN.', 12, INK, 'middle')
    s.t(720, 260, 'Phần áp dư biến thành nhiệt: P = (VIN − VOUT) × I.', 12, INK, 'middle')
    s.t(720, 280, 'Ví dụ (3,3 − 1,8) × 0,5A = 0,75W → LDO ấm là bình thường.', 12, MUTED, 'middle')
    s.t(720, 300, 'LDO nóng bỏng tay, VOUT sụt → tải phía sau chập.', 12, RED, 'middle', 'bold')
    s.note(385, 'Cả hai loại không có cuộn cảm, không có xung — khác hẳn nguồn buck. Tra schematic để biết rail tạo bằng cách nào.', 11)
    s.save('load-switch.svg')


# ---------------------------------------------------------------- nguồn màn hình & đèn nền
def backlight():
    s = S(960, 420, 'Nguồn màn hình laptop (eDP) và đèn nền')
    s.box(20, 70, 150, 60, 'PCH / CPU', 'tín hiệu eDP', '#ede9fe', PUR)
    s.box(20, 170, 150, 50, '+3VS', None, '#fee2e2', RED)
    s.box(20, 260, 150, 50, 'B+ (19V)', None, '#fee2e2', RED)
    s.box(240, 160, 150, 70, 'Load switch', 'LCD VDD 3,3V', '#fff')
    s.box(240, 250, 150, 70, 'Cầu chì', 'BL_PWR', '#fff')
    s.arrow(170, 195, 240, 195, RED); s.arrow(170, 285, 240, 285, RED)
    s.l([(95, 130), (95, 150), (315, 150), (315, 160)], PUR, 2, '5 4'); s.t(200, 145, 'EDP_VDDEN', 11, PUR, 'middle', 'bold')
    s.r(470, 50, 230, 320, '#f1f5f9', INK, 10); s.t(585, 70, 'Đầu cáp màn (eDP)', 13, INK, 'middle', 'bold')
    pins = [('Dữ liệu eDP (AUX, lane)', PUR, 100), ('LCD_VDD 3,3V', RED, 195), ('BL_PWR (B+)', RED, 285), ('BL_EN', ORG, 320), ('PWM độ sáng', ORG, 350)]
    for name, c, y in pins: s.t(490, y + 4, name, 12, c, 'start', 'bold')
    s.arrow(170, 100, 470, 100, PUR); s.arrow(390, 195, 470, 195, RED); s.arrow(390, 285, 470, 285, RED)
    s.l([(95, 70), (95, 50), (440, 50), (440, 350), (470, 350)], ORG, 2, '5 4'); s.l([(440, 320), (470, 320)], ORG, 2, '5 4')
    s.t(300, 66, 'BL_EN, PWM từ PCH / EC', 11, ORG, 'middle', 'bold')
    s.box(760, 110, 180, 70, 'Tấm nền LCD', 'cần LCD_VDD + dữ liệu', '#dbeafe', BLU)
    s.box(760, 230, 180, 90, 'Mạch đèn nền', 'boost lên ~30–45V', '#fef3c7', AMB)
    s.t(850, 340, 'thường nằm trong màn hình', 11, MUTED, 'middle')
    s.arrow(700, 145, 760, 145, BLU); s.arrow(700, 275, 760, 275, AMB)
    s.note(395, 'Màn tối, soi đèn pin thấy hình → đèn nền: đo BL_PWR, BL_EN, PWM. Không hình hẳn → LCD_VDD, cáp, tín hiệu eDP.', 11)
    s.save('den-nen.svg')


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for f in (components, divider, shunt, mosfet, diode, laptop_power, usbc, power_seq, vcore, spi, current, measure, pc_power, atx24, vga, load_switch, backlight):
        f()
    print('ok')
