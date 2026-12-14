# Tạo giọng đọc tiếng Việt (giọng Linh của macOS: lệnh say, afconvert) cho video trong content/video.
# Chạy trên Mac: python3 voice.py dcmon-trinh-tu | vom-do-diode-tro-volt  -> ra NAME.voice.js (lời + mốc giãn hình), chép lên NUC cạnh file .html rồi dựng.
# python3 voice.py NAME RATE  -> tạo NAME.voice.js (giọng Linh), in bảng thời gian
import subprocess, sys, json, base64, re, os
NAME, RATE = sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 0
LINES = {
'dcmon-trinh-tu': [
 (0.6, 'Đo trình tự nguồn bằng Đê Xê Mo ni tơ.'),
 (5.3, 'Đê Xê Mo ni tơ đo nhiều đường nguồn cùng lúc. Số đo hiện ngay trên trang web.'),
 (13.3, 'Bước một: kẹp dây mát của tool vào lỗ ốc trên main, trước tiên.'),
 (17, 'Bước hai: chạm que từng kênh vào chân tụ, hoặc đầu ra cuộn cảm của từng đường nguồn. Không chạm vào chân i xi, vì dễ chập hai chân kề nhau.'),
 (26.2, 'Ghi lại kênh nào cắm đường nào. Khi tháo, rút que trước, dây mát sau cùng.'),
 (30, 'Trên web, bấm Kết nối, rồi bấm Bắt đầu đo. Hoặc bấm nút trên hộp tool.'),
 (37.5, 'Cắm sạc. Nguồn bê cộng, và nguồn chờ ba vôn ba, năm vôn, phải lên trước khi bấm nút nguồn.'),
 (47.5, 'Mở tab Trình tự nguồn, bấm Ghi, rồi bấm nút nguồn main trong vòng ba mươi giây.'),
 (53, 'Tool ghi khoảng một mẫu mỗi mi li giây, có cả đoạn trước lúc kích.'),
 (59, 'Các đường nguồn được xếp theo thứ tự lên, kèm thời gian. Ở đây, ram lên trước, rồi đến vê co.'),
 (67.5, 'Bảng phân tích cho biết thứ tự, thời gian lên, và mức ổn định. Main tốt thì lưu lại làm mẫu.'),
 (77.5, 'Với main lỗi, so với bản ghi main tốt sẽ thấy ngay đường nguồn sai. Ở đây, ram lên rồi mất, vê co không lên.'),
 (85.2, 'Đo tiếp: đo trở đường ram về mát, bơm áp tìm linh kiện nóng.'),
 (89.2, 'Vê co không lên vì đường trước đã mất. Sửa đường ram trước.'),
 (93.5, 'Ghi nhớ: mức điện áp của từng đường nguồn, luôn tra sơ đồ mạch đúng mã main.'),
],
'vom-do-diode-tro-volt': [
 (0.6, 'Đo đi ốt, điện trở, và điện áp bằng đồng hồ vạn năng.'),
 (5.3, 'Thang đi ốt và thang điện trở: đo khi main không có điện. Thang vôn: đo khi main đang có điện. Luôn chọn thang trước khi chạm que.'),
 (14.6, 'Que đen cắm cổng côm, que đỏ cắm cổng vê ôm.'),
 (17.5, 'Đo đi ốt chiều thuận: que đỏ vào a nốt, que đen vào ca tốt, phía có vạch. Đồng hồ hiện từ không phẩy hai, đến không phẩy bảy vôn.'),
 (24.6, 'Đổi que, đo chiều ngược: đồng hồ hiện ô lờ, nghĩa là không dẫn.'),
 (29.2, 'Cả hai chiều gần không là chập. Cả hai chiều ô lờ là đứt. Cách này dùng cho đi ốt, tê vê ét, và đi ốt trong mót phét.'),
 (35.5, 'Đo đường nguồn khi main đã rút sạc, tháo pin. Que đỏ vào mát, que đen vào chân tụ.'),
 (40.8, 'Ba vôn ba chờ gần không, và kêu bíp: nghi chập.'),
 (44, 'Đo lần lượt từng đường, ghi lại số đo, và so với main tốt cùng mã. Vê co và ram đọc thấp, vẫn có thể bình thường.'),
 (57.5, 'Thang điện trở. Số tăng dần vì tụ đang nạp. Chờ số đứng yên rồi mới đọc.'),
 (65.2, 'Vê co chỉ vài ôm, vẫn có thể bình thường. Hãy so với main tốt.'),
 (70.2, 'Ba vôn ba chờ gần không ôm, là chập. Tách từng nhánh, rồi bơm áp tìm điểm nóng.'),
 (77.5, 'Thang vôn, main đang có điện. Que đen vào mát, que đỏ vào đường nguồn. Cắm sạc là có bê cộng, ba vôn ba, và năm vôn chờ.'),
 (87.2, 'Bấm nút nguồn, mới có ram và vê co.'),
 (93.2, 'Đang có điện thì không chuyển sang thang điện trở hay đi ốt. Giữ que chắc, không để trượt chập chân.'),
 (97.5, 'Ghi nhớ: tra sơ đồ mạch, và so với main tốt cùng mã.'),
]}
TOTAL = {'dcmon-trinh-tu': 100, 'vom-do-diode-tro-volt': 106}[NAME]
os.makedirs(NAME, exist_ok=True)
L = LINES[NAME]; out, K, R = [], [], 0.0
for i, (t, txt) in enumerate(L):
    a, w = f'{NAME}/{i:02}.aiff', f'{NAME}/{i:02}.wav'
    subprocess.run(['say', '-v', os.environ.get('VOICE_NAME', 'Linh (Enhanced)'), '-o', a] + (['-r', str(RATE)] if RATE else []) + [txt], check=True)
    subprocess.run(['afconvert', '-f', 'WAVE', '-d', 'LEI16@22050', '-c', '1', a, w], check=True)
    d = float(re.search(r'estimated duration: ([\d.]+)', subprocess.run(['afinfo', w], capture_output=True, text=True).stdout).group(1))
    b = 0 if i == 0 else t; nb = L[i + 1][0] if i + 1 < len(L) else TOTAL
    off = t - b; seglen = max(nb - b, off + d + 0.5)
    K.append([round(R, 3), b]); out.append({'t': round(R + off, 3), 'src': 'data:audio/wav;base64,' + base64.b64encode(open(w, 'rb').read()).decode()})
    print(f'hình {b:6.1f}-{nb:6.1f} ({nb-b:4.1f}s)  lời {d:4.1f}s  -> thật {R:6.1f} dài {seglen:4.1f}  x{seglen/(nb-b):.2f}')
    R += seglen
K.append([round(R, 3), TOTAL])
open(f'{NAME}.voice.js', 'w').write('window.__VOICE=' + json.dumps(out) + ';\nwindow.__WARP=' + json.dumps(K) + ';\n')
print('tổng', round(R, 1), 's  file', os.path.getsize(f'{NAME}.voice.js'))
