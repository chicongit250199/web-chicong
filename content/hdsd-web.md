@version 7
Hướng dẫn sử dụng web cửa hàng cho nhân viên (Đào tạo - HTKT → tab HDSD web). Học viên không xem được.
Nạp vào DB lần đầu khi khởi động (services/lessons.js, giáo trình "hdsd"); sửa / thêm ảnh, video trên web (quản lý).
Tăng số @version để nạp lại bài chưa ai sửa trên web.

=== CHƯƠNG: Làm quen với web
--- BÀI: hdsd-bat-dau | Đăng nhập và menu | mở web, tìm chức năng nhanh, dùng trên điện thoại
## Mở web
- Trong mạng của tiệm, mở trình duyệt vào **http://chicongcomputer.local** (không vào được thì dùng **http://192.168.1.199:3000**).
- Đăng nhập bằng tài khoản quản lý cấp. Không đưa mật khẩu cho người khác, mọi thao tác đều ghi tên người làm.
- Điện thoại: mở bằng Chrome / Safari rồi chọn **Thêm vào màn hình chính** để mở nhanh như ứng dụng.

## Menu bên trái
Menu chia theo nhóm công việc:
- **Sửa chữa**: Bảng công việc, Nhận - Trả máy, Quản lý task, Khách đối tác
- **Bán hàng & Kho**: Bán hàng / Dịch vụ, Quản lý kho, Build PC - Giá linh kiện, Đăng sản phẩm web
- **Đào tạo - HTKT**: giáo trình, tra cứu BIOS / schematic, cầu phân áp, hướng dẫn này
- **Công cụ**: In tài liệu, hợp đồng mua bán

## Tìm chức năng nhanh
Ô **Tìm chức năng** ở đầu menu: gõ không dấu cũng được (VD: `tra may`, `bao hanh`, `hop dong`). Trên máy tính bấm phím **/** để nhảy vào ô tìm.

> Trang nào đang mở thì mục đó trên menu được tô sáng. Số đỏ cạnh mục là việc đang chờ (VD máy chờ trả).

--- BÀI: hdsd-thong-bao | Thông báo và chấm công | chuông thông báo, cảnh báo task quá hạn, chấm công tự động
## Thông báo
- Biểu tượng **chuông** góc trên: có task mới, task được giao, máy sửa xong, bán hàng… hiện ngay không cần tải lại trang.
- Task quá hạn hiện cảnh báo trên đầu trang: mở xử lý hoặc báo quản lý dời ngày trả.
- Một số tin quan trọng còn gửi qua **Zalo** (nhóm của tiệm).

## Chấm công
- Web **tự chấm công**: ngày nào bạn có mở trang / thao tác trên web bằng tài khoản của mình thì tính là có đi làm.
- Vì vậy mỗi người dùng **đúng tài khoản của mình**, không dùng chung máy đang đăng nhập tài khoản người khác.

=== CHƯƠNG: Sửa chữa
--- BÀI: hdsd-nhan-may | Nhận máy của khách | tạo phiếu nhận, in phiếu, gắn cấu hình máy
## Các bước
1. Menu **Nhận - Trả máy** → tab **Nhận máy**.
2. Nhập **Tên khách hàng** và **SĐT khách hàng** (bắt buộc, dùng để tìm phiếu và tra bảo hành sau này).
3. Nhập **Model máy / linh kiện**, **Mô tả lỗi** (ghi đúng lời khách nói: "không lên nguồn", "vào nước", "màn sọc"…).
4. **Phụ kiện đi kèm**: sạc, túi, chuột… ghi đủ để lúc trả không thiếu.
5. **Báo giá dự kiến** và **Ngày trả dự kiến** nếu đã hẹn với khách (quá ngày này task bị tính quá hạn).
6. Bấm **Lưu & in phiếu**: máy in bill in phiếu nhận, đưa khách giữ, dán / kẹp 1 phiếu vào máy.

## Gắn cấu hình máy (máy còn lên)
- Bấm **Lấy từ máy đã kiểm tra** để gắn báo cáo cấu hình (CPU, RAM, ổ cứng, pin…) vào phiếu.
- Trên máy khách: mở PowerShell (Admin), gõ lệnh hiện trong hộp đó rồi chọn **Kiểm tra cấu hình máy**. Kết quả tự hiện lên web sau vài giây.

> Kiểm tra kỹ tình trạng ngoài (trầy, nứt, thiếu ốc) và ghi vào **Ghi chú** trước khi khách về, tránh tranh cãi lúc trả.

--- BÀI: hdsd-quan-ly-task | Quản lý task | các tab trạng thái, tìm phiếu, task quá hạn
## Các tab
| Tab | Ý nghĩa |
|---|---|
| Chưa làm | Máy mới nhận, chưa ai nhận sửa |
| Được giao | Quản lý giao cho bạn |
| Đang làm | Đã bấm Xử lý, đang sửa |
| ⚠ Quá hạn | Quá ngày trả dự kiến (hoặc để lâu) |
| Chờ trả máy | Đã sửa xong / không sửa được, chờ khách lấy |
| Đã trả | Đã giao lại khách |

- Ô tìm: gõ mã phiếu, SĐT, tên khách hoặc model.
- **Bảng công việc** (trang đầu) gom task mới + task của bạn để xem nhanh.

> Mỗi ngày mở tab **Quá hạn** trước: máy nào đang chờ linh kiện thì ghi chú lại và báo khách.

--- BÀI: hdsd-xu-ly-task | Sửa máy: Xử lý → Sửa xong / Không sửa được | nhận sửa, ghi kết quả, giá tiền
## Nhận sửa
Mở task → bấm **Xử lý** → **Xác nhận**. Task chuyển sang **Đang sửa** và ghi tên bạn là KTV.

## Sửa xong
Bấm **Sửa xong**, điền:
- **Chi tiết lỗi**: lỗi thật tìm ra (VD: "chạm tụ 1.05V, hỏng IC nguồn RT8xxx").
- **Vị trí sửa chữa / linh kiện đã thay**: ghi rõ mã linh kiện, để lần sau máy quay lại còn biết.
- **Giá tiền**: số tiền báo khách.

## Không sửa được
Bấm **Không sửa được**, ghi **Lý do** (hết linh kiện, khách không đồng ý giá, chết chip…). Máy chuyển sang chờ trả.

> Ghi kết quả càng rõ càng tốt: đây là kho kinh nghiệm của tiệm, người sau tra lại được.

--- BÀI: hdsd-tra-may | Trả máy và thu tiền | hoàn thành phiếu, bán kèm, công nợ, in phiếu thanh toán
## Các bước
1. Menu **Nhận - Trả máy** → tab **Trả máy** (số đỏ = số máy đang chờ trả). Tìm theo SĐT hoặc mã phiếu.
2. Mở phiếu → bấm **Trả máy** → hiện hộp **Xác nhận trả máy cho khách**.
3. Kiểm tra **Tiền sửa máy** và **Bảo hành sửa chữa** (số tháng).
4. Khách mua thêm (sạc, chuột, cài win…) thì thêm ở **Bán kèm hàng / dịch vụ**.
5. Chọn **Hình thức thanh toán**: Tiền mặt / Chuyển khoản / **Công nợ** (khách trả trước một phần thì nhập số trả trước, phần còn lại ghi nợ).
6. Bấm **Xác nhận trả máy** → in **Phiếu thanh toán** nếu khách cần.

> Trả máy xong là doanh thu được ghi ngay, nhập sai tiền phải báo quản lý sửa.

--- BÀI: hdsd-bao-hanh | Máy quay lại: bảo hành, sửa lại | nhận bảo hành theo phiếu cũ, sửa lại task
## Khách mang máy quay lại bảo hành
- Tìm phiếu cũ (Quản lý kho → **Tra cứu bảo hành**, hoặc tìm SĐT ở Quản lý task).
- Mở phiếu đã trả → bấm **Nhận bảo hành**: phiếu nhận mới tự điền thông tin và gắn với phiếu cũ.

## Sửa lại khi chưa trả máy
Máy đã báo **Sửa xong** nhưng test lại còn lỗi: mở task → **Sửa lại**, ghi **Lý do sửa lại**. Lần sửa trước vẫn lưu trong **Lịch sử các lần sửa trước**.

--- BÀI: hdsd-doi-tac | Khách đối tác | khách sỉ / cửa hàng gửi máy thường xuyên
- Menu **Khách đối tác**: danh sách cửa hàng, thợ gửi máy thường xuyên.
- Khi bán hàng ghi công nợ, nhập đúng SĐT / tên đối tác thì công nợ tự gộp về đối tác đó.
- Mục **Gợi ý** liệt kê khách có tên giống cửa hàng nhưng chưa là đối tác: bấm thêm nếu đúng.

=== CHƯƠNG: Bán hàng & Kho
--- BÀI: hdsd-ban-hang | Bán hàng / Dịch vụ | tạo đơn bán, serial, bảo hành, thanh toán
## Các bước
1. Menu **Bán hàng / Dịch vụ**.
2. Gõ **Tên hàng hóa / dịch vụ**: hàng có trong kho sẽ hiện gợi ý, chọn đúng **Số Serial**.
3. Hàng không có trong kho (dịch vụ cài win, vệ sinh…) cứ gõ tiếp, chọn loại **Dịch vụ** hoặc **Bán hàng ngoài kho**.
4. Nhập **Giá tiền**, **Bảo hành (tháng)** → **Thêm vào đơn**. Lặp lại cho món khác.
5. Chọn hình thức thanh toán, nhập **SĐT / tên khách** (bắt buộc khi ghi công nợ), **Địa chỉ** nếu giao hàng.
6. Lưu đơn → **In phiếu** bảo hành / thanh toán.

> Trước khi lưu, web hiện bảng xác nhận đơn: thấy sai thì bấm **Quay lại sửa**. Đơn đã lưu mà sai thì báo quản lý.

--- BÀI: hdsd-nhap-kho | Nhập kho | thêm hàng mới, serial, giá, bảo hành nhập / xuất
1. Menu **Quản lý kho** → tab **Nhập kho**.
2. Nhập **Tên hàng hóa / linh kiện**, **Mã hàng**, **Nhà phân phối (NPP)**.
3. Hàng có serial: mỗi máy / mỗi món 1 serial. Hàng không serial: nhập **Số lượng**.
4. **Giá kỹ thuật** (giá bán cho thợ) và **Giá bán lẻ**.
5. **THBH nhập**: số tháng NPP bảo hành cho tiệm. **THBH xuất**: số tháng tiệm bảo hành cho khách.
6. **Tình trạng**: mới / cũ… Laptop cũ thì gắn **cấu hình máy đã kiểm tra** cho đúng.
7. **Lưu vào kho**.

--- BÀI: hdsd-ton-kho | Tồn kho, hàng đã bán, tra bảo hành | tìm hàng, xem chi tiết, tra serial
- **Tồn kho**: lọc theo danh mục ở các tab trên cùng, gõ tên / mã / serial để tìm. Bấm vào dòng để xem chi tiết.
- **Đã bán**: xem hàng đã bán cho ai, ngày nào.
- **Tra cứu bảo hành**: gõ **serial**, **SĐT** hoặc tên khách → ra hàng đã mua, giao dịch và **lịch sử sửa chữa** của khách đó.

--- BÀI: hdsd-ic | IC sửa chữa và tra cứu IC | quản lý IC dự phòng, tra chức năng, datasheet
- Quản lý kho → **IC sửa chữa**: danh sách IC tiệm có sẵn để thay (không bán). Dùng nút **+ / −** khi lấy ra / bổ sung.
- **Thêm IC**: nhập mã IC, **Ký hiệu trên chip** (marking), số lượng. Nút Gemini tự tìm chức năng + link datasheet.
- **Tra cứu IC**: gõ mã hoặc ký hiệu trên chip để tìm IC tương đương.

> Lấy IC ra thay thì bấm **−** ngay, để số lượng luôn đúng với thực tế.

--- BÀI: hdsd-build-pc | Build PC và báo giá | chọn linh kiện, in báo giá, chốt bán
1. Menu **Build PC - Giá linh kiện**.
2. Chọn linh kiện theo từng nhóm (CPU, main, RAM, VGA…). Có thể **Bắt đầu từ cấu hình mẫu**.
3. Thêm **Công lắp đặt** hoặc **Dòng khác** nếu cần.
4. Nhập tên / SĐT khách → **In báo giá** (có bản tiếng Anh **Quotation (EN)**).
5. Khách đồng ý → **Chốt bán**: chuyển sang trang Bán hàng, món có trong kho đã chọn sẵn serial.

--- BÀI: hdsd-dang-san-pham | Đăng sản phẩm lên website | đăng máy / linh kiện chờ quản lý duyệt
1. Menu **Đăng sản phẩm web**.
2. Chọn **Danh mục**, nhập **Tên sản phẩm / model**, **Giá bán**, **Cấu hình / thông số**, **Mô tả chi tiết**.
3. Thêm **Ảnh sản phẩm**: chụp thẳng bằng điện thoại, nền gọn, đủ sáng.
4. Gửi → quản lý duyệt xong mới hiện trên website. Xem lại ở **Sản phẩm tôi đã đăng**.

=== CHƯƠNG: Công cụ
--- BÀI: hdsd-in-tai-lieu | In tài liệu và phiếu gửi hàng | in file từ điện thoại / máy tính, in phiếu gửi
- Menu **In tài liệu** → tab **In file**: chọn file PDF / ảnh / txt, chọn máy in, số bản → in. In được từ điện thoại.
- Tab **Phiếu gửi hàng**: nhập người gửi, người nhận, SĐT, địa chỉ → in phiếu (khổ A4) dán lên gói hàng.
- Mục **Đang chờ in**: xem lệnh in đang chờ, hủy được nếu in nhầm.

> Máy in báo không trực tuyến: kiểm tra đã bật nguồn, còn giấy, dây mạng / USB.

--- BÀI: hdsd-hop-dong | Hợp đồng mua bán | thu mua máy cũ / bán máy có hợp đồng
1. In tài liệu → **Hợp đồng mua bán** → **Hợp đồng mới**.
2. Điền **Bên A — Bên mua**, **Bên B — Bên bán**: họ tên, số CCCD, địa chỉ, SĐT (đối chiếu CCCD thật của khách).
3. **Hàng hóa**: tên máy, serial, giá. **Tình trạng thực tế thiết bị**: ghi rõ lỗi, trầy xước.
4. Chọn **Có / Không bảo hành**, xem lại điều khoản → **Lưu PDF** / in 2 bản, mỗi bên giữ 1 bản.

--- BÀI: hdsd-dao-tao | Đào tạo - HTKT: tra cứu và công cụ | tra BIOS / schematic, cầu phân áp, tài liệu học
- **Cầu phân áp**: nhập 3 trong 4 giá trị (Vin, R1, R2, Vout) → tính ra giá trị còn thiếu, gợi ý điện trở chuẩn, đọc mã điện trở dán.
- **Tra cứu**: gõ model máy / mã main (VD `LA-K491P`, `NM-C821`) → tìm trong thư viện tiệm, giáo trình, rồi bấm các nguồn (disk server, Telegram, web) để tìm tiếp.
- **Tài liệu học**: thư viện tài liệu chung, ai cũng thêm được tài liệu mình có.
- **Giáo trình**: giáo trình sửa main laptop / PC / VGA, đánh dấu bài đã học.

--- BÀI: hdsd-dcmon | DC Monitor: đo điện áp nhiều kênh | kết nối tool đo áp, đo trực tiếp, ghi trình tự nguồn, xuất CSV
Tool **DC Monitor** đo cùng lúc tối đa 8 điện áp DC (0–36 V) trên main và gửi số đo lên web theo thời gian thực. Mở ở menu **DC Monitor**.

![Video minh họa: đo trình tự nguồn bằng DC Monitor (1 phút 50 giây, có giọng đọc và phụ đề)](/media/dcmon-trinh-tu.webm)

![Cách đấu que đo của DC Monitor lên main](/img/lessons/dcmon-ket-noi.svg)

## Chuẩn bị
1. Bật công tắc nguồn tool. Màn tool hiện **SAN SANG** là tool đã vào WiFi và nối được web.
2. Nếu trang báo **Server DC Monitor đang tắt** → gạt công tắc **Server bật** cạnh tiêu đề trang.
3. Kẹp **dây GND của tool vào mass main trước** (lỗ ốc, vỏ cổng USB), rồi mới cắm que các kênh vào điểm đo.

## Đo trực tiếp
1. Bấm **Kết nối**. Chưa bấm Kết nối thì không điều khiển được tool.
2. Bấm **Bắt đầu đo** — hoặc bấm nhanh nút trên hộp tool. Bấm lần nữa = **Dừng đo** (biểu đồ đứng yên ở điểm cuối).
3. Mỗi kênh hiện điện áp hiện tại và **min / max** trong lần đo. Bấm **Đặt lại min/max** trước khi thao tác mới (cắm sạc, bấm nút nguồn).
4. Kênh vượt ngưỡng cảnh báo hoặc sụt áp chớp nhoáng sẽ đổi màu và báo chuông.
5. Xong việc bấm **Ngắt kết nối**. Bỏ trang quá 45 giây không xem thì web tự ngắt.

## Ghi trình tự nguồn (khi bấm nút nguồn main)
1. Tab **Trình tự nguồn**. Tắt main hẳn, các que đã cắm sẵn.
2. **Kích khi**: *Nguồn lên* · **Ngưỡng kích**: 0,5 V (mặc định) · **Thời lượng**: 2 s cho laptop, 5 s nếu main lên chậm.
3. Bấm **Ghi** → trong 30 giây bấm nút nguồn main. Tool ghi khoảng 1 mẫu / ms, kể cả một đoạn trước lúc kích.
4. Bảng phân tích xếp các rail **theo thứ tự lên**, thời gian lên, mức ổn định và ghi chú: *không lên*, *lên rồi mất*, *sụt xuống…*.
5. Ghi chú vào bản ghi (mã phiếu, tình trạng) để tra lại sau. Cách đọc kết quả xem bài **Đo trình tự nguồn bằng DC Monitor** trong Giáo trình.

## Lịch sử, nhật ký, CSV
- Tab **Lịch sử**: điện áp theo thời gian (giữ 30 ngày), tải **CSV** để gửi kèm phiếu hoặc so sánh.
- Tab **Nhật ký**: ai kết nối, đo, cảnh báo, mất kết nối.

## Pin của tool và quyền
- **Pin xx%** trên thanh thiết bị và góc màn tool. Dưới 15% web báo chuông — cắm sạc cổng USB của tool.
- **Nhân viên**: kết nối, đo, **bật / tắt từng kênh**, ghi trình tự, ghi chú, xem / tải dữ liệu, bật tắt server.
- **Quản lý**: thêm đặt tên / màu kênh, ngưỡng cảnh báo, gain / hiệu chuẩn, quét module, cài đặt thiết bị, cập nhật firmware. Kênh cần đặt tên rail (VD `3VALW`) thì báo quản lý.

## Gặp lỗi
| Hiện tượng | Cách xử lý |
|---|---|
| Trang báo **ESP tắt** | Bật nguồn tool, chờ 10–20 giây; kiểm tra pin |
| Khung đỏ **mất kết nối khi đang đo** | Tool tắt nguồn / rớt WiFi. Bật lại khi trang còn mở thì tự đo tiếp |
| Kênh báo **ERR** | Module đo lỗi / lỏng dây — báo quản lý |
| Số đo nhảy lung tung khi chưa cắm que | Bình thường (que để trống). Cắm vào điểm đo là ổn định |
| Ghi trình tự báo **hết 30 giây không thấy kênh nào vượt ngưỡng** | Main chưa tắt hẳn trước khi ghi, hoặc que chưa chạm điểm đo |
