@version 8

=== CHƯƠNG: 1. Linh kiện trên mainboard

--- BÀI: nhan-dien-linh-kien | Nhận diện linh kiện trên main | Nhìn hình đoán linh kiện, đọc ký hiệu PR/PC/PL/PQ/PU

![Nhận diện linh kiện dán trên mainboard](/img/lessons/linh-kien.svg)

## Đọc ký hiệu in cạnh linh kiện (designator)
Trên main và trong boardview, mỗi linh kiện có một **mã vị trí**: chữ cho biết loại, số là thứ tự.

| Ký hiệu | Linh kiện | Ghi chú |
|---|---|---|
| R / **PR** | Điện trở | P = thuộc khối nguồn (Compal, Quanta, Wistron…) |
| C / **PC** | Tụ | PC thường là tụ khối, tụ lọc nguồn |
| L / **PL** | Cuộn cảm | PL = cuộn nguồn xung |
| D / **PD** | Diode | |
| Q / **PQ** | Transistor, MOSFET | PQ = MOSFET nguồn |
| U / **PU** | IC | PU = IC nguồn, IC sạc |
| F / **PF** | Cầu chì | |
| Y / X | Thạch anh | |
| J / JP / CN | Đầu nối, jack, cổng | |

> Đây là quy ước **hay gặp**, không phải hãng nào cũng giống. Luôn đối chiếu boardview và schematic.

## Mẹo nhận diện nhanh
- **Khối nguồn** trên laptop: tìm cụm **cuộn cảm xám + MOSFET 8 chân + tụ polymer đen** đứng gần nhau. Mỗi cụm là một nguồn buck.
- **Nguồn CPU (VCORE)**: nhiều cuộn cảm giống nhau xếp hàng gần CPU (mỗi cuộn là một pha).
- **Mạch sạc**: gần jack sạc, có trở shunt to (R010) và IC sạc nhiều chân.
- **Vỏ SOT-23 (3 chân)** có thể là MOSFET nhỏ, diode kép, transistor hay IC ổn áp. Phải **tra mã in trên thân** (mã SMD) mới biết.

## Áp dụng thực tế
- **Laptop**: main dày đặc, dùng boardview để tìm đúng mã vị trí rồi mới đo.
- **PC**: linh kiện to, dễ nhìn. Khu VRM quanh socket CPU gồm nhiều cuộn cảm (choke) và DrMOS vuông.
- **VGA**: cụm VRM nằm phía cuối card (gần đầu nguồn phụ). Nhân GPU thường nhiều pha nhất, bộ nhớ 1–3 pha.

--- BÀI: dien-tro | Điện trở (R / PR) | Hạn dòng, kéo mức, cầu phân áp, trở shunt đo dòng

## Điện trở dùng để làm gì?
- **Hạn dòng**: giới hạn dòng qua LED, chân IC.
- **Kéo lên / kéo xuống (pull-up / pull-down)**: giữ một chân tín hiệu ở mức cao hoặc thấp khi không ai điều khiển. Ví dụ đường nút nguồn được kéo lên 3,3V, bấm nút thì xuống 0V.
- **Cầu phân áp**: hai điện trở nối tiếp để lấy ra một điện áp nhỏ hơn.
- **Hồi tiếp (FB)**: cầu phân áp đặt điện áp ra cho IC nguồn (xem bài *Đặt điện áp ra — chân FB*).
- **Trở shunt**: trở rất nhỏ để đo dòng.
- **Trở 0Ω (cầu nối)**: dùng làm cầu nối, có thể tháo ra để **tách một nhánh mạch** khi tìm chập.

## Cầu phân áp
![Cầu phân áp cơ bản và ví dụ chân ACDET](/img/lessons/cau-phan-ap.svg)

**Vout = Vin × R2 / (R1 + R2)**, với R1 là trở trên (nối Vin), R2 là trở dưới (nối GND).

Công thức đúng khi **không có tải** kéo dòng ở điểm giữa. Nếu điểm giữa nối vào chân IC có trở kháng thấp, hoặc đo bằng đồng hồ có trở kháng thấp, điện áp thực tế sẽ thấp hơn.

> Tính nhanh bằng công cụ **Cầu phân áp** (tab ở trang Đào tạo): nhập 3 giá trị, bấm ô còn thiếu.

## Trở shunt (trở đo dòng)
![Trở shunt đo dòng](/img/lessons/tro-shunt.svg)

- Giá trị rất nhỏ, thường **5–20 mΩ** (in R005, R010, R020…), thân to, nằm trên đường nguồn chính.
- Dòng đi qua tạo một sụt áp nhỏ: **Vshunt = I × R**. Ví dụ 3A × 0,01Ω = 30mV.
- IC sạc đọc sụt áp này (chân ACP/ACN, SRP/SRN) để biết dòng adapter và dòng sạc.

## Đọc mã điện trở dán
| Mã | Cách đọc | Giá trị |
|---|---|---|
| 103 | 10 × 10³ | 10kΩ |
| 4702 | 470 × 10² | 47kΩ |
| 4R7 | R là dấu phẩy | 4,7Ω |
| R010 | R là dấu phẩy | 0,01Ω |
| 01C | Mã EIA-96: 01 = 100, C = ×100 | 10kΩ |

Điện trở 0402 / 0201 trên laptop thường **không in mã**. Muốn biết giá trị thì xem schematic.

## Đo và hỏng thường gặp
- Đo trên main thường ra **thấp hơn** giá trị thật, vì có linh kiện khác mắc song song. Muốn chắc thì **nhấc một chân lên** rồi đo.
- Hỏng thường gặp: **đứt** (đo vô cùng), **tăng trị số**, **cháy** do quá dòng, **nứt** do rơi máy, **ăn mòn** do nước (trở bị xanh, đen).

## Áp dụng thực tế
- **Laptop**: trở cầu **ACDET** bị ăn mòn làm máy không nhận sạc. Trở **0Ω** nối các nhánh nguồn rất tiện để tách nhánh khi tìm chập. Trở shunt **R010** bong làm không sạc pin.
- **PC**: trở kéo lên của **PS_ON#**, nút nguồn; trở cảm biến dòng ở VRM CPU.
- **VGA**: trở shunt đo dòng 12V vào card (dạng R005, R002 gần đầu nguồn phụ). Shunt hỏng có thể làm card **giới hạn công suất, chạy yếu** hoặc không khởi động. Trở trong cầu FB của nguồn nhớ hoặc nguồn nhân lệch trị số thì card **sai điện áp**.

--- BÀI: tu-dien | Tụ điện (C / PC) | Lọc nguồn, tích năng lượng; chập tụ là bệnh hay gặp nhất

## Tụ điện dùng để làm gì?
Tụ **tích trữ năng lượng** và **lọc gợn, lọc nhiễu**: điện áp nguồn có sóng nhấp nhô thì tụ làm phẳng lại.

## Các loại tụ trên main
| Loại | Hình dạng | Dùng ở đâu |
|---|---|---|
| Tụ gốm MLCC | Nhỏ, màu nâu/vàng, không in chữ | Lọc nhiễu cao tần, đặt sát chân IC, nhiều nhất trên main |
| Tụ polymer / tantalum | Khối đen hoặc vàng, có vạch cực | Tụ khối ở đầu ra nguồn (sau cuộn cảm), đường B+ |
| Tụ điện phân (hóa) | Hình trụ, có vạch cực | Main PC đời cũ, VGA đời cũ; ít gặp trên laptop |
| Tụ rắn (solid polymer) | Hình trụ, vỏ nhôm, không có rãnh chữ K | Main PC, VGA đời mới |

## Hỏng thường gặp
- **Chập** (hay gặp nhất): rail nguồn chạm mass, nguồn đo nhảy dòng hoặc báo quá dòng. Tụ trên đường **B+ (19V)** và tụ đầu ra nguồn hay bị.
- **Rò**: không chập hẳn nhưng ăn dòng, nóng.
- **Nứt**: do rơi máy hoặc cong main.
- **Giảm điện dung / tăng ESR**: nguồn gợn nhiều, máy chập chờn khi chạy nặng.
- **Phồng, chảy dịch** (tụ hóa): thấy được bằng mắt. Hay gặp trên main PC, VGA cũ.

## Cách xác định tụ chập
1. Đo trở kháng rail về GND (xem bài *Đo trở kháng đường nguồn*).
2. Rail chập thì **bơm áp** để tìm tụ nóng (xem bài *Bơm áp tìm điểm chập*).
3. Nhấc tụ nghi ngờ ra, đo lại rail. Hết chập thì đúng là tụ đó.

> Không kết luận tụ hỏng chỉ vì loại tụ hay vị trí. Hãy đo sau khi đã tách khỏi mạch, và so với đường nguồn tương tự.

## Thay tụ
- Thay đúng **điện dung** và **điện áp chịu đựng** (bằng hoặc cao hơn). Tụ trên đường **B+** phải chịu **≥ 25V**.
- Tụ MLCC trên đường lọc phụ, nếu chập mà không có sẵn để thay, đôi khi có thể tháo bỏ tạm. Không bỏ tụ trên đường nguồn chính hoặc tụ hồi tiếp. Báo lại trong ghi chú task.

## Áp dụng thực tế
- **Laptop**: tụ MLCC trên **B+** gần jack sạc, gần cổng USB-C hay chập khi cắm adapter kém chất lượng. Tụ MLCC dưới **CPU / GPU** (mặt sau main) hay nứt khi main bị cong.
- **PC**: main đời cũ hay **phồng tụ hóa** quanh socket CPU, gây khởi động chập chờn, tự reset. Thay bằng tụ rắn cùng điện dung và điện áp.
- **VGA**: tụ MLCC hoặc tụ polymer trên **đường 12V** chập là nguyên nhân hay gặp khiến cắm card vào thì PC không lên. Tụ lọc **nhân GPU** mặt sau card chập thì nguồn core chạm mass.

--- BÀI: cuon-cam | Cuộn cảm (L / PL) | Cuộn dây nguồn xung — điểm đo điện áp ra, điểm tách nhánh

## Cuộn cảm dùng để làm gì?
Cuộn cảm tích năng lượng trong từ trường và **chống lại sự thay đổi đột ngột của dòng điện** (V = L × di/dt).

Trong nguồn xung (buck), cuộn cảm nằm giữa **chân PHASE** và **đầu ra**:
- Chân phía PHASE: xung vuông.
- Chân phía đầu ra: điện áp một chiều phẳng (VOUT).

## Mẹo dùng trong sửa chữa
- **Đo điện áp ra của một nguồn**: đo ở chân cuộn cảm phía tụ lọc. Vừa to vừa dễ đặt que.
- **Tách nhánh khi tìm chập**: nhấc cuộn cảm ra để xem chập nằm ở phía IC nguồn (MOSFET) hay phía tải.
- **Bơm áp**: chân cuộn cảm phía đầu ra là điểm bơm thuận tiện.
- Đọc mã: **R47** = 0,47µH, **1R0** = 1µH, **2R2** = 2,2µH. Nguồn VCORE thường dùng cuộn rất nhỏ (0,15–0,47µH), nguồn 3V/5V lớn hơn (1–4,7µH).

## Hỏng thường gặp
- Cuộn cảm **ít khi đứt**. Có thể hỏng do nứt, bong chân, quá nhiệt hoặc chập vòng.
- Đo điện trở cuộn cảm gần **0Ω là bình thường**. Không vì thế mà kết luận cuộn cảm chập.

## Áp dụng thực tế
- **Laptop**: mỗi cuộn cảm gắn với một rail. Tra boardview tên net hai chân cuộn (ví dụ +3VALW_P và +3VALW) để biết rail nào.
- **PC / VGA**: cuộn VRM (choke) to, kêu rít (coil whine) khi tải nặng thường là bình thường, không phải lỗi. Nhấc từng choke để tìm pha chập.

--- BÀI: cau-chi-thach-anh | Cầu chì & thạch anh (F / Y) | Hai linh kiện nhỏ nhưng hay gây mất nguồn, không khởi động

## Cầu chì (F, PF)
- Nằm ở đường nguồn vào (sau jack sạc), cổng USB, đường nguồn bàn phím, màn hình…
- Bình thường đo **thông mạch ~0Ω**. Đứt thì đo vô cùng.
- Cầu chì đứt thường do **phía sau bị chập**. Phải tìm và xử lý chỗ chập trước, rồi mới thay cầu chì **đúng định mức**.
- **Không** nối tắt cầu chì bằng dây để dùng lâu dài.

## Thạch anh (Y, X)
Thạch anh tạo xung clock (nhịp đồng hồ) cho IC.
- **32,768 kHz**: thạch anh RTC (đồng hồ thời gian thực), gần PCH/SoC hoặc EC. Hỏng thì máy có thể **không kích nguồn** hoặc mất giờ.
- **24 / 25 / 38,4 MHz…**: clock chính của PCH/SoC, LAN, âm thanh… tùy nền tảng.
- Kiểm tra bằng **dao động ký**: có sóng sin ổn định, đúng tần số. Đồng hồ VOM chỉ đo được điện áp DC ở hai chân (thường vài trăm mV), không khẳng định được thạch anh chạy.

## Áp dụng thực tế
- **Laptop**: cầu chì sau jack sạc, cầu chì nguồn bàn phím, cầu chì nguồn màn hình (mất hình do đứt cầu chì LCD). Thạch anh RTC dính nước làm máy không kích.
- **PC**: cầu chì tự phục hồi (polyfuse) ở cổng USB, bàn phím PS/2. Mất USB phía sau thường do polyfuse hoặc chập cổng.
- **VGA**: một số card có **cầu chì trên đường 12V** (gần đầu nguồn phụ, khe PCIe). Đứt cầu chì thì gần như chắc chắn có **chập phía sau** (VRM), phải tìm trước khi thay.

--- BÀI: diode | Diode (D / PD) | Chỉnh lưu, chống ngược, bảo vệ quá áp

![Diode: chiều dẫn và cách đo](/img/lessons/diode.svg)

## Diode dùng để làm gì?
Diode cho dòng đi **một chiều**, từ anode sang cathode, và chặn chiều ngược lại (trong giới hạn định mức). Trên thân diode dán, **vạch** đánh dấu cathode.

| Loại | Dùng ở đâu |
|---|---|
| Schottky | Chỉnh lưu, chọn nguồn (OR-ing): ví dụ lấy nguồn từ adapter hoặc pin |
| Zener / TVS | Kẹp quá áp, chống xung, chống tĩnh điện ở cổng USB, jack sạc |
| Diode tín hiệu | Định tuyến, bảo vệ đường logic |
| Diode kép (3 chân) | 2 diode trong một vỏ, cũng có thể là linh kiện khác; tra mã trước khi kết luận |

## Đo diode bằng VOM (thang diode)
- Chiều thuận: thường hiện **0,2–0,7V** (Schottky thấp hơn).
- Chiều ngược: **OL** (không lên).
- Cả hai chiều đều gần 0 → **chập**. Cả hai chiều đều OL → **đứt**.
- Đo trên main có thể bị **linh kiện song song** làm sai. Nghi ngờ thì nhấc ra đo.

## Áp dụng thực tế
- **Laptop**: TVS ở cổng USB-C, jack sạc rất hay chập khi cắm sạc kém chất lượng. Tháo TVS chập ra thì rail hết chập. Nên thay lại TVS mới để còn bảo vệ.
- **PC**: diode bảo vệ trên đường 5VSB, cổng USB.
- **VGA**: một số card có diode TVS trên đường 12V. Khi nguồn PC lỗi, TVS chập để tự hy sinh, bảo vệ VRM. Thay TVS xong thì kiểm tra cả VRM.

--- BÀI: mosfet | MOSFET (Q / PQ) | Công tắc điện tử — điều khiển bằng điện áp G–S

![MOSFET: ký hiệu và cách đo](/img/lessons/mosfet.svg)

## MOSFET là gì?
MOSFET là **công tắc điện tử** có 3 chân: **G** (cổng điều khiển), **D** (máng), **S** (nguồn). Điện áp **VGS = VG − VS** quyết định MOSFET mở hay đóng.

## MOSFET kênh N
- Mở khi **VGS dương** và đủ lớn.
- **VGS(th)** trong datasheet chỉ là ngưỡng **bắt đầu** dẫn ở dòng rất nhỏ. Muốn dẫn tốt phải cấp VGS cao hơn mức ghi ở thông số RDS(on).
- MOSFET N ở **phía trên (high-side)**: source nối với tải nên gate phải cao hơn source. Điện áp này do mạch **bootstrap** hoặc **charge-pump** tạo ra. Ví dụ VIN 19V thì gate cần khoảng 24V so với mass.
- **Không mặc định gate luôn là 25V.** Phải đo và đối chiếu thiết kế, không vượt giới hạn VGS tuyệt đối.

## MOSFET kênh P
- Mở khi **VGS âm** đủ lớn (gate thấp hơn source).
- Thường dùng làm công tắc phía trên ở điện áp thấp và trung bình (đóng/cắt nguồn cho một khối), vì mạch điều khiển đơn giản hơn kênh N.

## Đo MOSFET (khi đã tháo khỏi mạch)
1. Chập 3 chân để xả điện tích ở gate.
2. Đo **D–S** (thang diode): một chiều lên khoảng **0,4–0,7V** (diode thân), chiều kia **OL**.
3. Đo **G–S, G–D**: hai chiều đều **OL**.
4. Cả D–S hai chiều về gần **0** → MOSFET **chập**.

> Đo trên main thì D–S có thể thấp do tải phía sau. So với MOSFET cùng vị trí trên main tốt, hoặc tháo ra đo.

## DrMOS / Power stage
Main PC và VGA đời mới hay dùng **DrMOS (power stage)**: một con IC vuông gồm **driver + MOSFET trên + MOSFET dưới**. Chân chính: **VIN (12V), SW/PHASE, PGND, PWM, VCC (5V), BOOT**. Đo chập: **VIN–SW** (MOSFET trên chập) và **SW–PGND** (MOSFET dưới chập).

## Áp dụng thực tế
- **Laptop**: MOSFET trên của nguồn B+ → 3V/5V hay chập, làm **B+ chạm thẳng rail 3V/5V**. Khi đó đo 3VALW/5VALW có thể thấy cao bất thường (gần 19V), có thể **cháy các IC phía sau**. Thay MOSFET xong phải kiểm tra lại rail ra trước khi cấp nguồn.
- **PC**: DrMOS VRM CPU chập **VIN–SW** làm **12V EPS chập**, nguồn PC bật rồi ngắt ngay (bảo vệ).
- **VGA**: DrMOS nhân GPU chập là bệnh **rất hay gặp** (cắm card PC tắt). Sau khi thay phải đo trở kháng nhân GPU, vì **12V có thể đã đánh vào nhân** làm chết GPU.

--- BÀI: transistor-bjt | Transistor BJT | Điều khiển bằng dòng base — đảo mức, bật LED, tín hiệu nhỏ

- BJT gồm hai loại **NPN** và **PNP**, có 3 chân **B – C – E**, được điều khiển bằng **dòng vào chân B**.
- Trên main thường dùng để **đảo mức logic**, đóng/cắt tín hiệu nhỏ, điều khiển LED, mạch cảm biến.
- Hay gặp dạng **transistor số** (có sẵn trở bên trong) hoặc **hai transistor trong một vỏ** 6 chân.
- Kiểm tra: xác định đúng chân B-C-E và loại NPN/PNP theo **mã in và datasheet**, rồi đo tiếp giáp **B–E** và **B–C** như hai diode (thang diode khoảng 0,5–0,7V một chiều, chiều kia OL). C–E hai chiều đều OL.
- Không đoán loại hay chân chỉ từ hình dạng vỏ (SOT-23 có thể là diode, MOSFET, BJT hoặc IC nhỏ).

## Áp dụng thực tế
- **Laptop**: transistor đảo mức trong đường **đèn nền màn hình**, LED báo sạc, mạch nhận pin.
- **PC**: transistor điều khiển quạt, đèn LED, đảo mức PS_ON#.

--- BÀI: linh-kien-khac | Hạt ferrite, NTC, IC logic & cảm biến nắp | Các linh kiện nhỏ hay bị bỏ qua nhưng gây mất nguồn, tự tắt, tắt màn

## Hạt ferrite (ferrite bead)
- Ký hiệu **L, FB, FL** (hoặc PL ở khối nguồn). Hình giống trở/tụ dán nhỏ, thường màu đen hoặc xám, **không in mã**.
- Là bộ lọc nhiễu cao tần, nối **một rail sang rail con** (ví dụ +3VS → +3VS_AUDIO). Đo thông mạch **~0Ω là bình thường**.
- Đứt thì **rail con mất**, rail mẹ vẫn bình thường. Hay đứt do quá dòng khi tải phía sau chập.
- Rất tiện để **tách nhánh** khi tìm chập (nhấc ra là tách được tải phía sau).

## Nhiệt điện trở NTC (thermistor)
- Ký hiệu **RT, TH, NTC**. Điện trở **giảm khi nóng lên**; hay gặp loại 10kΩ hoặc 100kΩ ở 25°C.
- Dùng đo nhiệt: **pin** (chân TS / THERM ở jack pin), VRM, IC sạc, gần CPU.
- NTC hỏng hoặc đứt dây có thể làm máy **báo nhiệt sai**: quạt chạy hết tốc, **không sạc pin**, tự tắt, CPU giảm xung.

## IC logic nhỏ
- IC 5–6 chân mã **74LVC1G…, 74AUP1G…** (AND, OR, đảo), **IC dịch mức** (level shifter), **IC giám sát áp (reset IC)**.
- Trong trình tự nguồn hay dùng để **gom PGOOD** (AND nhiều tín hiệu) hoặc đảo mức EN. Ra sai mức thì rail sau không bật.
- Tra mã in trên thân (mã SMD) ra datasheet, đối chiếu bảng logic với các chân vào.

## Cảm biến nắp màn hình (Hall sensor)
- IC 3 chân gần mép main hoặc bàn phím, nhận **nam châm** trên nắp màn hình để báo **đóng nắp** (LID#).
- Hỏng hoặc gần nam châm lạ (ốp, loa) → máy **tự ngủ, tắt màn, không lên hình** dù chạy bình thường.
- Thử: đưa nam châm lại gần / ra xa, đo chân ra có đổi mức không.

## Áp dụng thực tế
- **Laptop**: mất âm thanh, mất USB, mất webcam thường do **ferrite bead** đứt trên nhánh nguồn riêng. Máy không sạc pin dù pin tốt: kiểm tra **NTC** và chân THERM của pin.
- **PC / VGA**: NTC trên VRM đo nhiệt, hỏng thì VRM báo quá nhiệt giả, giảm xung.

=== CHƯƠNG: 2. Nguồn xung (Buck)

--- BÀI: buck-cau-truc | Cấu trúc nguồn xung buck | IC PWM, 2 MOSFET, cuộn cảm, tụ — nhận diện trên main

**Buck converter** là bộ nguồn xung **hạ áp**, ví dụ hạ 19V xuống 5V, 3,3V, 1,2V. Gần như mọi rail nguồn trên main laptop, PC, VGA đều tạo bằng buck.

![Sơ đồ khối nguồn buck đồng bộ](/img/lessons/buck.svg)

## Các thành phần
| Thành phần | Nhiệm vụ |
|---|---|
| IC PWM (PU) | Điều khiển đóng/ngắt, đọc chân FB để giữ điện áp ra đúng |
| MOSFET trên (high-side) | **D nối VIN/B+**, S nối PHASE |
| MOSFET dưới (low-side) | **D nối PHASE**, S nối GND |
| Tụ bootstrap (BOOT) | Nối giữa chân BOOT và PHASE, tạo điện áp mở MOSFET trên |
| Cuộn cảm (PL) | Nối từ PHASE ra đầu ra |
| Tụ đầu ra (PC) | Lọc phẳng điện áp ra |
| Cầu phân áp FB | Đặt mức điện áp ra |

Nhiều IC nguồn nhỏ tích hợp sẵn cả hai MOSFET bên trong. Nguồn CPU, GPU thường gồm nhiều pha ghép song song.

## Các chân / điểm cần biết
- **VIN / B+**: nguồn vào.
- **PHASE / LX / SW**: điểm nối giữa 2 MOSFET và cuộn cảm. Điện áp ở đây là xung vuông, nhiễu cao. Đo cẩn thận, **không kẹp mass que đo vào đây**.
- **UGATE / HGATE** và **LGATE**: chân điều khiển gate MOSFET trên và dưới. Tên chân thay đổi theo IC, phải tra datasheet.
- **EN**: chân cho phép chạy. **PGOOD**: chân báo nguồn ra đã đạt.
- **GND / PGND**: mass công suất.

## Kiểm tra một nguồn buck không ra điện (5 bước)
1. **VIN** có chưa (B+ trên laptop, 12V trên PC/VGA)?
2. **VCC** nuôi IC có chưa (thường 5V)?
3. **EN** đã lên mức cao chưa? Chưa thì lỗi nằm ở **phía điều khiển** (EC, PCH, PGOOD trước), không phải IC này.
4. Có EN mà không ra điện: đo **trở kháng đầu ra** (chập tải sẽ làm IC tự ngắt) và kiểm tra **cầu FB**.
5. Đủ điều kiện mà vẫn không có xung PHASE thì mới nghi **IC PWM** hoặc MOSFET.

## Áp dụng thực tế
- **Laptop**: VIN = B+ 19V. Mỗi rail (3VALW, 5VALW, 1.2V RAM, VCCIO…) là một buck.
- **PC**: VIN = **12V** từ nguồn ATX. VRM CPU nhiều pha dùng 12V từ đầu **EPS 8 chân**.
- **VGA**: VIN = **12V** (khe PCIe + đầu nguồn phụ). Nhân GPU nhiều pha, bộ nhớ 1–3 pha.

--- BÀI: buck-nguyen-ly | Nguyên lý hoạt động buck | 2 giai đoạn đóng–ngắt và vai trò của cuộn cảm

IC PWM đóng/ngắt MOSFET liên tục với tần số **vài trăm kHz đến trên 1 MHz**. Cuộn cảm và tụ làm phẳng xung thành điện áp một chiều.

## Giai đoạn 1: MOSFET trên MỞ, MOSFET dưới TẮT
- PHASE được kéo lên gần **VIN**.
- Dòng đi: **VIN → MOSFET trên → cuộn cảm → tải và tụ ra**.
- Dòng qua cuộn cảm **tăng dần**, cuộn cảm nạp năng lượng.

## Giai đoạn 2: MOSFET trên TẮT, MOSFET dưới MỞ
- Cuộn cảm **giữ dòng chạy tiếp cùng chiều** sang tải. Dòng qua cuộn cảm **giảm dần**.
- Dòng đi vòng: **GND → MOSFET dưới → cuộn cảm → tải**.
- PHASE xuống gần **0V**.

## Thời gian chết (dead-time)
Giữa hai giai đoạn có một khoảng rất ngắn **cả hai MOSFET cùng tắt**. Nếu cả hai cùng mở sẽ **chập thẳng VIN xuống GND** (shoot-through). Trong khoảng này dòng cuộn cảm đi qua diode thân của MOSFET dưới, nên PHASE xuống **hơi âm (khoảng −0,7V)**.

## Điện áp ra
**VOUT ≈ VIN × D**, với D (duty) là tỉ lệ thời gian MOSFET trên mở trong một chu kỳ.

| Nguồn | VIN | VOUT | Duty ≈ |
|---|---|---|---|
| Laptop 3VALW | 19V | 3,3V | 17% |
| Laptop RAM DDR4 | 19V | 1,2V | 6% |
| PC VCORE | 12V | 1,2V | 10% |
| VGA bộ nhớ GDDR6 | 12V | 1,35V | 11% |

IC tự chỉnh D theo chân **FB** để giữ VOUT đúng khi tải thay đổi.

> Khi tải nhẹ (máy nghỉ), nhiều IC chuyển sang chế độ **tiết kiệm** (bỏ xung, DCM): xung PHASE thưa và không đều. Đây là **bình thường**.

## Vì sao MOSFET trên hay chập?
- MOSFET trên chịu **toàn bộ VIN** mỗi lần đóng, dễ hỏng khi có xung quá áp (adapter kém, cắm nóng).
- Khi MOSFET trên chập, **VIN đi thẳng ra đầu ra**: rail 1,2V có thể bị đẩy lên 12V hoặc 19V, **làm cháy tải** (RAM, CPU, GPU). Vì vậy luôn **kiểm tra tải** sau khi thay MOSFET trên.

--- BÀI: buck-fb | Đặt điện áp ra — chân FB | Vout = Vref × (1 + R1/R2) — dùng công cụ Cầu phân áp

Điện áp ra của nguồn buck do **cầu phân áp hồi tiếp** quyết định:
- **R1**: nối từ **VOUT** xuống chân **FB**.
- **R2**: nối từ **FB** xuống **GND**.

IC chỉnh điện áp ra sao cho chân FB luôn bằng **Vref** (điện áp chuẩn bên trong IC, ghi trong datasheet; hay gặp 0,5 / 0,6 / 0,75 / 0,8 / 1,0V).

**VOUT = Vref × (1 + R1 / R2)**

Ví dụ: Vref = 0,8V, R1 = 31,6k, R2 = 10k → VOUT ≈ 3,33V.

> Trong công cụ **Cầu phân áp**, nhập Vin = VOUT của IC và Vout = Vref. Nhập 3 ô đã biết, bấm ô còn lại.

## Ứng dụng khi sửa
- Nguồn ra **sai điện áp** (cao hoặc thấp) mà IC vẫn chạy: kiểm tra R1, R2 (bong, sai trị số) trước khi thay IC.
- **Đứt R2** (trở xuống GND) có thể làm VOUT tăng cao, gây cháy tải. Đo cầu FB trước khi cấp nguồn sau khi thay linh kiện.
- **Thay IC khác mã** (IC tương đương): Vref có thể khác → phải tính lại cầu FB, nếu không điện áp ra sẽ sai.
- Một số IC không có cầu FB ngoài: điện áp chọn bằng chân cài đặt hoặc lập trình qua bus (VCORE, nguồn GPU). Phải tra datasheet.

## Áp dụng thực tế
- **Laptop**: nguồn RAM 1,2V, VCCIO, 1,8V… đều có cầu FB. Main dính nước hay bị **ăn mòn trở FB** làm sai điện áp.
- **PC**: VRM CPU đặt điện áp qua bus SVID (một số rail phụ như VCCSA cũng có thể qua SVID). Các nguồn phụ khác (nguồn chipset, 1,8V, nguồn RAM) thường dùng FB.
- **VGA**: nguồn bộ nhớ (FBVDDQ / MVDD) và nhiều nguồn phụ dùng FB. Nguồn nhân GPU do GPU yêu cầu qua chân VID / bus.

--- BÀI: buck-dao-dong-ky | Dạng sóng buck trên dao động ký | UGATE, LGATE, PHASE, VOUT — đọc đúng và tránh hiểu nhầm

![Dạng sóng nguồn buck 19V → 3,3V](/img/lessons/buck-waves.svg)

## UGATE (gate MOSFET trên)
- Nếu **đo so với GND**: lúc mở cao khoảng **VIN + 5V** (ví dụ ~24V), vì gate phải cao hơn PHASE.
- Muốn biết MOSFET có được mở đủ không thì đo **UGATE so với PHASE** (đó mới là VGS, thường ~5V). Dùng đầu dò vi sai hoặc kênh A − B.

## LGATE (gate MOSFET dưới)
- Đo so với GND, thường **0 ↔ ~5V**, mở khi UGATE tắt (ngược pha).
- Giữa UGATE và LGATE luôn có **dead-time**: hai gate không bao giờ cùng ở mức cao.

## PHASE / LX / SW
- Xung vuông **0V ↔ gần VIN**, có thể có vọt lố và dao động tắt dần (ringing) ở cạnh lên. Trong dead-time PHASE xuống hơi âm.
- **Có xung PHASE chỉ chứng tỏ tầng công suất có đóng ngắt.** Chưa chứng tỏ VOUT đúng hay nguồn chịu được tải.

## VOUT
- Một chiều phẳng, có gợn nhỏ **cùng tần số với xung PHASE**.
- Gợn thường chỉ **vài mV đến vài chục mV**. Đo gợn phải dùng lò xo mass ngắn, có thể bật giới hạn băng thông 20 MHz. Kẹp mass dây dài sẽ thấy gợn to hơn thực tế.

## Đọc nhanh các trường hợp
| Thấy gì | Nghĩa là |
|---|---|
| Không có xung PHASE, không có UGATE/LGATE | IC chưa chạy: thiếu VIN, VCC, EN, hoặc IC tự ngắt do chập đầu ra |
| Có xung PHASE vài lần rồi tắt, lặp lại (hiccup) | **Quá dòng / chập đầu ra**: IC thử chạy rồi tự ngắt |
| UGATE có nhưng PHASE không lên | MOSFET trên hỏng (đứt), mạch boot hỏng |
| PHASE đều nhưng VOUT thấp | Quá tải, cầu FB sai, cuộn cảm hoặc tụ hỏng |

> Biên độ, tần số, dạng sóng khác nhau theo từng IC, tải và chế độ hoạt động. Đối chiếu datasheet và so với main tốt.

=== CHƯƠNG: 3. Hệ thống nguồn trên main laptop

--- BÀI: nguon-vao-ic-sac | Nguồn vào & IC sạc | Jack → MOSFET đầu vào → B+; ví dụ IC sạc BQ24780S

![Đường nguồn laptop](/img/lessons/nguon-laptop.svg)

## Đường đi của nguồn adapter
**Jack sạc → cầu chì / TVS → MOSFET đầu vào (ACFET) → trở shunt → B+ (nguồn chính, 19–20V)**. Từ B+ cấp cho các nguồn buck và mạch sạc pin.

Khi chưa xác nhận adapter, IC sạc giữ MOSFET đầu vào tắt. Đo B+ lúc này có thể thấy ~0V hoặc điện áp từ pin, tùy thiết kế.

## Ví dụ: IC sạc TI BQ24780S
Phải tra **đúng datasheet, đúng kiểu chân (package) và phiên bản** trước khi đo chân.

| Chân | Chức năng |
|---|---|
| VCC | Nguồn nuôi IC (lấy từ adapter hoặc pin) |
| ACDET | Nhận biết adapter qua cầu phân áp. BQ24780S: **> 0,6V** IC bắt đầu chạy mạch nội; **> 2,4V** là adapter hợp lệ |
| ACOK | Báo adapter hợp lệ cho EC. Cực máng hở, cần trở kéo lên (~10k); lên mức cao sau một khoảng trễ (~150ms lần cắm đầu) |
| ACDRV / CMSRC | Điều khiển gate cặp MOSFET đầu vào (qua charge-pump). Khi ACOK cao: **ACDRV ≈ CMSRC + 6V**. Đo theo cặp, không đo riêng ACDRV so với mass |
| ACP / ACN | Đọc sụt áp trên shunt dòng adapter |
| SRP / SRN | Đọc sụt áp trên shunt dòng sạc pin |
| BATDRV | Điều khiển MOSFET pin (BATFET) |

## Thứ tự kiểm tra khi không nhận sạc / không có B+
1. Adapter, jack, cầu chì, TVS.
2. **VCC** của IC sạc.
3. **ACDET**: đủ ngưỡng chưa (kiểm tra cầu phân áp).
4. **ACOK**: IC có báo hợp lệ không.
5. **ACDRV / CMSRC**: ACDRV có cao hơn CMSRC khoảng 6V không. Có mà B+ không lên thì kiểm tra MOSFET đầu vào.
6. Trở shunt, đường B+.

> Không thay IC sạc chỉ vì mất ACOK. Kiểm tra đủ điều kiện đầu vào trước.

> Số liệu BQ24780S theo datasheet TI (xem bài *Tài liệu tham khảo*). IC sạc khác có ngưỡng khác, phải tra đúng mã.

## Bệnh hay gặp
| Hiện tượng | Hướng kiểm tra |
|---|---|
| Chạy pin được, cắm sạc không nhận | ACDET (cầu trở), ACOK, MOSFET đầu vào, trở shunt |
| Nhận sạc nhưng không sạc pin | Pin, chân SMBus pin, BATFET, SRP/SRN, EC |
| Cắm sạc nguồn đo báo chập | Tụ / TVS trên B+, MOSFET trên các nguồn buck chập |
| Dell / HP báo **không nhận loại adapter**, chạy được nhưng không sạc hoặc máy chạy chậm | Chân **ID** (chân giữa) của jack và dây adapter: Dell, HP dùng chip nhận dạng adapter, đứt dây ID là máy không nhận |

--- BÀI: sac-usb-c | Sạc qua USB-C (PD) | Máy đời mới sạc qua Type-C — IC PD đàm phán điện áp

![Sạc USB-C PD](/img/lessons/usb-c-pd.svg)

## Nguyên lý
1. Cắm sạc: adapter USB-C **chưa cấp điện** (VBUS ≈ 0V) cho tới khi nhận ra máy qua **đường CC** (điện trở Rd trên CC). Nhận ra máy thì adapter cấp **5V**.
   - Vì vậy đo VBUS ở **adapter rời** ra 0V là **bình thường**, không phải adapter hỏng.
2. **IC PD** (ví dụ TI TPS6598x, Infineon/Cypress CCGx, Realtek RTS54xx…) đàm phán với adapter qua **đường CC**.
3. Đàm phán xong, adapter nâng lên **9V / 15V / 20V** (chuẩn SPR, tối đa 20V × 5A = 100W). Chuẩn **EPR** (USB PD 3.1) có thêm **28V / 36V / 48V**, tối đa 240W, cần adapter và **cáp hỗ trợ EPR**.
4. IC PD mở **MOSFET đường VBUS**, đưa điện vào IC sạc. IC sạc thường là loại **buck-boost** (ví dụ BQ25700A, ISL9238) vì điện vào có thể từ 5V đến 20V.

## Bệnh thường gặp
| Hiện tượng | Hướng kiểm tra |
|---|---|
| Đồng hồ USB chỉ đứng **5V**, không lên 20V | IC PD không đàm phán: nguồn nuôi IC PD, đường CC, firmware IC PD (nhiều IC PD có flash riêng) |
| Cắm sạc là **báo chập**, không lên 5V | Chập VBUS: TVS, tụ, MOSFET đường VBUS |
| Cắm sạc **không có cả 5V** (đồng hồ USB 0V) | Adapter không thấy máy: đường CC đứt, mất trở Rd, IC PD chết nguồn |
| Lên 20V nhưng không vào máy | MOSFET VBUS, IC sạc, tín hiệu từ EC |
| Cổng Type-C cháy, chân CC chập | Dò chập CC và SBU về GND/VBUS (hay do nước, dị vật) |
| Một cổng sạc được, cổng kia không | IC PD của cổng đó (mỗi cổng thường có IC PD riêng) |

> Dùng **đồng hồ USB-C** (đo áp, dòng, giao thức PD) để xem đã đàm phán lên bao nhiêu V.

## Lưu ý an toàn
- Chân **VBUS nằm sát CC và SBU**. Cổng bẩn, dính nước có thể làm 20V chạm CC/SBU, **cháy IC PD** hoặc IC phía sau.
- Vệ sinh cổng bằng cồn và bàn chải mềm trước khi thử lại.

--- BÀI: pin-sac-pin | Pin laptop & mạch sạc pin | BATFET, SMBus pin, NTC — không nhận pin, không sạc, pin 0%

## Cấu tạo pin laptop
- Gồm các **cell Li-ion / Li-polymer** ghép nối tiếp: **2S, 3S, 4S**. Mỗi cell đầy khoảng **4,2V** (một số loại 4,35–4,4V), cạn khoảng 3,0V.
  - Ví dụ pin 3S đầy ≈ **12,6V**, pin 4S đầy ≈ **16,8V**.
- Trong pin có **mạch bảo vệ + IC đo dung lượng (gauge)**: quản lý sạc xả, ngắt khi quá áp, quá dòng, quá nhiệt; báo % pin cho máy qua **SMBus**.

## Chân jack pin hay gặp
| Chân | Ý nghĩa |
|---|---|
| BAT+ / BAT− | Nguồn pin (thường nhiều chân song song) |
| SMBCLK / SMBDAT | Bus SMBus: EC đọc %, điện áp, nhiệt độ, mã pin |
| TS / THERM / NTC | Nhiệt độ pin (NTC) |
| BATT_PRS# / ID | Báo có pin, nhận dạng pin |

## Đường sạc pin
**B+ → IC sạc (buck) → cuộn cảm → trở shunt (SRP/SRN) → BATFET → pin**. IC sạc sạc theo kiểu **dòng không đổi rồi áp không đổi (CC-CV)**. EC quyết định dòng và áp sạc qua I2C/SMBus.

## Bệnh hay gặp
| Hiện tượng | Hướng kiểm tra |
|---|---|
| Không nhận pin (biểu tượng gạch chéo) | Chân jack pin, **SMBus** (kéo lên 3,3V), BATT_PRS#, pin bị khóa |
| Nhận pin, **không sạc** (0% đứng yên) | NTC / chân THERM, BATFET, SRP/SRN, cài đặt sạc (Lenovo Vantage, Dell BIOS giới hạn sạc) |
| Rút sạc là tắt | Pin chai / hỏng, BATFET không mở (BATDRV) |
| Pin báo % nhảy lung tung | Pin chai, gauge lệch. Thử chạy cạn rồi sạc đầy để hiệu chỉnh |

> Một số pin bị **khóa vĩnh viễn** (cờ lỗi trong IC gauge) sau khi quá xả hoặc lỗi: pin còn áp nhưng máy không sạc. Không mở pin ra kích cell khi chưa được hướng dẫn: **cell Li-ion chập có thể cháy nổ**.

## An toàn
- **Không** cấp nguồn trực tiếp vào cell pin, không đâm thủng, không để pin phồng gần nhiệt.
- Pin **phồng**: tháo ra ngay, để nơi thoáng, xa vật dễ cháy. Không ép, không sạc tiếp.

--- BÀI: nguon-cho | Nguồn chờ (ALW / Standby) | +3VALW, +5VALW — luôn có khi cắm sạc, nuôi EC

- **Nguồn chờ** (ALW = Always) là các rail **luôn có** khi cắm adapter hoặc pin, kể cả khi chưa bấm nút nguồn. Tên hay gặp: **+3VALW, +5VALW, +3V_LDO, +VSB**…
- Nguồn chờ nuôi **EC, nút nguồn, mạch sạc, RTC…** Mất nguồn chờ thì máy **không kích được**.
- Kiến trúc khác nhau theo máy:
  - Một số dùng **LDO bên trong IC nguồn** (chân VREG3 / VREG5, LDO3 / LDO5).
  - Một số dùng **bộ buck riêng**.
  - Một số rail chỉ có sau khi có **tín hiệu EN**.
- Kiểm tra theo schematic: **nguồn vào → EN → điện áp ra → PGOOD**.

> VREG3/VREG5 là tên chân của **một số IC**. Không phải main nào cũng có sẵn hai rail này khi cắm adapter.

## Áp dụng thực tế
- **Laptop**: mất 3VALW / 5VALW thường do **chập tải** (EC, chip âm thanh, cổng USB…) hoặc IC nguồn chờ hỏng. Đo trở kháng rail trước.
- **PC**: nguồn chờ là **5VSB** (dây tím) từ nguồn ATX. Main tạo tiếp 3VSB cho SIO, PCH. Mất 5VSB → kiểm tra nguồn ATX trước.
- **VGA**: không có nguồn chờ. Card chỉ có điện khi PC đã chạy (12V và 3,3V từ khe PCIe).

## Nguồn RTC (pin CMOS)
- Rail **RTC** (VCCRTC, +RTCVCC) nuôi đồng hồ và bộ nhớ CMOS của PCH. Lấy từ **pin CMOS 3V** (CR2032 trên PC; laptop dùng pin nút hàn dây, có loại sạc được), ghép qua **diode kép** với nguồn chờ: có adapter thì lấy từ nguồn chờ, rút ra thì lấy từ pin.
- Mất RTC hoặc pin CMOS cạn: mất giờ, mất cài đặt BIOS. **Một số máy không kích được** khi RTC quá thấp.
- **Xóa CMOS**: chập jumper **RTCRST# / CLR_CMOS** (hoặc tháo pin CMOS vài phút). Hay dùng khi máy không kích, treo logo sau khi đổi RAM/CPU.

--- BÀI: nguon-thu-cap-vcore | Nguồn thứ cấp & VCORE | RAM, chipset, CPU — điện áp tham khảo theo loại RAM

## Nguồn thứ cấp
Nguồn thứ cấp là các rail **chỉ có sau khi bấm nút nguồn**: nguồn RAM, PCH/chipset, SoC, card đồ họa, cổng giao tiếp…

Điện áp RAM tham khảo (luôn đối chiếu schematic):

| Loại RAM | VDDQ / VDD | VTT (kết cuối) |
|---|---|---|
| DDR3 | 1,5V | 0,75V |
| DDR3L | 1,35V | 0,675V |
| DDR4 | 1,2V | 0,6V |
| LPDDR4 | VDD1 1,8V · VDD2 1,1V · VDDQ 1,1V | — |
| LPDDR4X | VDD1 1,8V · VDD2 1,1V · VDDQ 0,6V | — |
| DDR5 | 1,1V (do PMIC trên thanh RAM tạo) | — |
| LPDDR5 / 5X | VDD1 1,8V · VDD2H 1,05V · VDD2L 0,9V · VDDQ 0,5V | — |

Với DDR3/DDR4, **VTT = VDDQ / 2**. RAM **DDR5** (thanh rời) có IC nguồn (PMIC) **ngay trên thanh RAM**, main chỉ cấp **5V** (VIN_BULK). RAM DDR5 không lên thì kiểm tra 5V tới khe RAM trước.

## VCORE (nguồn CPU)
![Nguồn VCORE nhiều pha](/img/lessons/vcore.svg)

- Thường là **nguồn nhiều pha** (2–4 pha trên laptop, 6–20 pha trên PC). Mỗi pha có MOSFET (hoặc DrMOS) và cuộn cảm riêng.
- Điện áp **không cố định**: CPU yêu cầu mức áp qua bus **SVID** (Intel: 3 dây clock, data, alert; schematic hay ghi **SVID_CLK, SVID_DATA, SVID_ALERT#** hoặc VIDSCLK, VIDSOUT, VIDALERT#). AMD dùng giao thức riêng (SVI2/SVI3).
- Khi chưa khởi động, VCORE có thể bằng **0V**. Đó là **bình thường**, phải đo trong lúc kích.
- Trở kháng VCORE về mass **rất thấp** (có thể vài Ω hoặc thấp hơn), bình thường. Xem bài *Đo trở kháng đường nguồn*.

## Áp dụng thực tế
- **Laptop**: CPU đời mới cần nhiều rail, tên rail thay đổi theo từng đời (VCCIN, VCCCORE, VCCGT, VCCSA, VDD_SOC…). Tra trang **Power Map** trong schematic.
- **PC**: VRM CPU nằm quanh socket, cấp từ **12V EPS**. Xem chương *Mainboard PC*.
- **VGA**: nguồn nhân GPU tương tự VCORE (nhiều pha, GPU yêu cầu mức áp). Xem chương *Card VGA*.

--- BÀI: cong-tac-nguon-ldo | Công tắc nguồn tải & LDO | +3VS, +5VS, nguồn USB — không có cuộn cảm, không có xung

![Công tắc nguồn tải và LDO](/img/lessons/load-switch.svg)

Không phải rail nào cũng là nguồn buck. Nhiều rail được tạo **đơn giản hơn**:

## Công tắc nguồn tải (load switch)
- **Đóng cắt một rail có sẵn** sang rail khác, **không đổi điện áp**. Ví dụ **+3VALW → +3VS** (chỉ có khi máy chạy), **+5VALW → +5VS**.
- Thực hiện bằng **MOSFET** (kênh P, hoặc kênh N có gate được cấp áp cao hơn) hoặc **IC load switch** 6–8 chân.
- Bật bằng tín hiệu từ EC / PCH: **SUSP#, SYSON, MAINON, PCH_PWR_EN**…
- Kiểm tra: **có vào → có EN (gate) → có ra**. Có vào, có EN, không ra → MOSFET / IC hỏng hoặc **tải chập** (IC có giới hạn dòng sẽ tự ngắt).

## Công tắc nguồn USB
- Cổng USB lấy 5V qua **IC công tắc có giới hạn dòng** (power switch). Chân hay gặp: **IN, OUT, EN, OC#** (báo quá dòng).
- Cổng USB chết hẳn: đo 5V ở cổng → IC switch (EN, IN) → cầu chì / ferrite. Thiết bị cắm vào bị chập thì IC tự ngắt, báo OC#.

## LDO (ổn áp tuyến tính)
- Hạ áp **không đóng ngắt**: từ rail cao hơn ra rail thấp (ví dụ 3,3V → 1,8V, 5V → 3,3V). Không có cuộn cảm.
- Cần **VIN cao hơn VOUT một khoảng sụt áp (dropout)** mới ra đúng áp. Phần áp dư thành nhiệt: **P = (VIN − VOUT) × I**.
- Hay dùng cho rail dòng nhỏ: nguồn âm thanh, nguồn chờ của EC, PLL, **VTT nguồn RAM** (trong IC nguồn RAM có LDO VTT riêng).
- **LDO nóng bỏng tay** mà VOUT thấp → tải phía sau chập (LDO đang hạn dòng).

## Áp dụng thực tế
- **Laptop**: +3VS / +5VS / +1.8VS hầu hết là load switch hoặc LDO. Mất một rail S mà nguồn chờ vẫn có: đo **EN (SUSP#, SYSON)** trước, rồi mới đo chập tải.
- **PC**: 3VSB tạo từ 5VSB bằng LDO; nguồn USB phía sau qua polyfuse hoặc IC switch; nhiều main dùng LDO cho nguồn phụ chipset.
- **VGA**: các nguồn phụ nhỏ (1,8V, PLL…) thường là LDO.

--- BÀI: nguon-man-hinh | Nguồn màn hình & đèn nền | LCD_VDD, BL_EN, PWM, BL_PWR — máy chạy mà tối màn hoặc không hình

![Nguồn màn hình laptop (eDP) và đèn nền](/img/lessons/den-nen.svg)

## Màn hình laptop cần gì để lên hình?
| Tín hiệu / nguồn | Từ đâu | Thiếu thì |
|---|---|---|
| **LCD_VDD** (3,3V, đôi khi 5V) | Load switch, bật bằng **EDP_VDDEN** từ PCH | Không hình hẳn (màn đen, kể cả soi đèn) |
| **Dữ liệu eDP** (lane, AUX) | CPU / PCH hoặc GPU rời | Không hình, sọc, nháy |
| **BL_PWR** (nguồn đèn nền) | B+ hoặc 5V qua **cầu chì** | Màn tối, soi đèn pin thấy hình mờ |
| **BL_EN** (bật đèn nền) | PCH / EC | Màn tối |
| **PWM** (độ sáng) | PCH / EC | Màn tối hoặc không chỉnh được độ sáng |

- Màn eDP đời mới có **mạch đèn nền (boost LED) nằm trong màn hình**. Main chỉ cấp BL_PWR, BL_EN, PWM.
- Một số máy (đặc biệt MacBook, một số máy cũ) đặt **mạch boost đèn nền trên main**: có cuộn cảm, diode, MOSFET riêng, điện áp ra vài chục volt.
- Máy đời cũ dùng **LVDS** và đèn **CCFL** (cần inverter cao áp) – nay hiếm gặp.

## Quy trình khi máy chạy mà màn không hình
1. Cắm **màn ngoài** (HDMI): lên hình → main chạy, lỗi ở khối màn.
2. **Soi đèn pin**: thấy hình mờ → lỗi **đèn nền**. Đo **BL_PWR, BL_EN, PWM** ở đầu cáp màn.
3. Không thấy hình gì → đo **LCD_VDD**, EDP_VDDEN. Kiểm tra **cầu chì LCD**.
4. Đủ tín hiệu ở đầu cáp → thử **cáp màn khác, màn khác**.
5. Kiểm tra cảm biến nắp (Hall) nếu máy tắt màn khi đóng mở nắp.

> Đo ở đầu cáp màn khi **máy đang chạy**. Cẩn thận chập chân BL_PWR (B+) sang chân dữ liệu: có thể cháy CPU / GPU.

## Áp dụng thực tế
- **Laptop**: cầu chì LCD đứt do cáp màn kẹt bản lề chập. Cáp màn mòn ở bản lề gây **nháy màn, sọc khi mở góc**.
- **PC / VGA**: màn rời có nguồn riêng. Không hình: thử cổng khác, cáp khác, màn khác trước khi nghi card.

--- BÀI: power-sequence | Trình tự kích nguồn (Power Sequence) | Cắm sạc → nguồn chờ → RSMRST# → bấm nút → SLP_S# → rail → PWROK → PLTRST#

![Trình tự kích nguồn (Intel, minh họa)](/img/lessons/power-sequence.svg)

Đây là **trình tự điển hình trên nền tảng Intel**. Tên tín hiệu và thứ tự cụ thể phải xem **schematic** của máy (thường có trang *Power Sequence* hoặc *Power Diagram*).

1. **Cắm adapter**: có B+, có **nguồn chờ** (+3VALW, +5VALW). RTC chạy (thạch anh 32,768 kHz). EC được cấp nguồn và khởi động.
2. **RSMRST#**: EC (hoặc mạch nguồn) giữ RSMRST# ở mức thấp **ít nhất 10ms** sau khi nguồn chờ ổn định, rồi mới nhả lên cao để báo PCH sẵn sàng (theo datasheet PCH Intel). Không có RSMRST# thì bấm nút nguồn không có tác dụng.
3. **Bấm nút nguồn**: chân nút nguồn đang ở mức cao, bấm thì xuống thấp. EC nhận và gửi **PWRBTN#** sang PCH.
4. **PCH chuyển trạng thái** và nhả **SLP_S5# → SLP_S4# → SLP_S3#** (nền tảng mới có thể dùng tín hiệu khác hoặc qua eSPI).
5. **EC / PCH bật các nhóm nguồn** theo thứ tự: nguồn RAM, chipset, VTT, các rail phụ… Tên tín hiệu bật hay gặp: **SUSON, MAINON, VR_ON**… Rail sau có thể chờ **PGOOD** của rail trước.
6. **PGOOD**: mỗi nguồn đạt điện áp thì báo PGOOD (tên khác: HWPG, VR_READY). Các PGOOD được gom lại để bật **VCORE** (VR_ON).
7. **PWROK**: khi đủ nguồn, có các tín hiệu như **PCH_PWROK, SYS_PWROK, ALL_SYS_PWRGD** (tùy nền tảng).
8. **PLTRST#**: PCH nhả reset. CPU bắt đầu đọc BIOS từ SPI flash, chạy POST.

> **Có PLTRST# chưa chắc máy đã POST** hay sẽ lên hình. Đó chỉ là một mốc trong trình tự.

## Cách dùng khi sửa
Đo **lần lượt theo trình tự** trên. Tín hiệu nào **không xuất hiện** thì tập trung vào **điều kiện ngay trước nó**: nguồn nuôi, EN, PGOOD của bước trước.

| Dừng ở bước | Nghi ngờ |
|---|---|
| Không có RSMRST# | Nguồn chờ chưa đủ, EC chưa chạy (firmware EC, thạch anh) |
| Bấm nút không có PWRBTN# | Nút nguồn, cáp nút, EC |
| Có PWRBTN#, không có SLP_S3# | PCH không nhận (RTC, nguồn PCH, BIOS / ME lỗi) |
| Có SLP_S3#, thiếu một rail | EN của rail đó, chập tải, IC nguồn |
| Đủ rail, không có VCORE | PGOOD chưa gom đủ, VR_ON, IC VCORE, chập VCORE |

## Áp dụng thực tế
- **PC**: trình tự tương tự, nhưng **SIO** thay vai trò EC và có thêm bước **PS_ON# → nguồn ATX → PWR_OK**. Xem bài *Nguồn ATX & kích nguồn PC*.
- **AMD**: tên tín hiệu khác (ví dụ RSMRST_L, PWR_GOOD…) nhưng logic tương tự.

=== CHƯƠNG: 4. EC & BIOS

--- BÀI: ec | Embedded Controller (EC / KBC / SIO) | "Bộ não" quản lý nguồn, bàn phím, quạt, sạc

- **EC** quản lý: nút nguồn, bàn phím, touchpad, quạt, sạc pin, đèn báo, cảm biến nhiệt và **trình tự nguồn**.
- Hãng hay gặp: **ITE (IT85xx, IT55xx…), ENE (KB9xxx), Nuvoton (NPCE…), Microchip/SMSC (MEC…)**.
- EC và SIO có thể là hai IC riêng hoặc gộp chung. Kiểu chân và số chân rất đa dạng, không phải lúc nào cũng LQFP 128 chân.
- EC cần đủ 4 điều kiện để chạy:
  1. **Nguồn**: nguồn chờ, có thể có nhiều mức (3,3V, 1,8V…).
  2. **Clock**: thạch anh hoặc clock nội.
  3. **Reset**: chân reset được nhả.
  4. **Firmware**: nằm trong flash bên trong EC, hoặc chung với BIOS trên SPI flash.
- EC lỗi firmware thì thường **không kích được nguồn** dù đủ nguồn chờ.

> Nạp BIOS hệ thống **không chắc** sửa được lỗi EC, vì EC có thể có firmware riêng.

## Áp dụng thực tế
- **Laptop**: hiện tượng "cắm sạc đèn sáng, bấm nút không ăn" (dòng đứng ~0,02A) rất hay do EC hoặc firmware EC. Một số máy (ví dụ dùng EC ITE) lưu firmware EC **chung chip BIOS**, nạp lại BIOS đúng bản thì hết.
- **PC**: chip **Super I/O** (Nuvoton NCT67xx, ITE IT86xx…) quản lý nút nguồn, **PS_ON#**, quạt, cảm biến nhiệt. Chết SIO thì main không kích nguồn.

--- BÀI: bios-spi | ROM BIOS (SPI flash) | Chip 8 chân lưu BIOS — điện áp 1,8V hoặc 3,3V

![Chip BIOS SPI SOIC-8](/img/lessons/spi-bios.svg)

- Thường là **chip 8 chân** (SOIC-8, WSON-8), mã như **W25Q128, MX25L…, GD25…**
- **Điện áp VCC có thể là 1,8V hoặc 3,3V** tùy mã chip. Ví dụ Winbond: W25Q128**JV** dải 2,7–3,6V (loại 3,3V); W25Q128**FW** dải 1,65–1,95V và W25Q128**JW** dải 1,7–1,95V (loại 1,8V). **Nạp nhầm 3,3V vào chip 1,8V có thể làm hỏng chip**, phải dùng adapter 1,8V cho máy nạp.
- Lúc kích nguồn, đo được **xung CLK và CS#** nghĩa là PCH đang đọc BIOS. Không có xung thì kiểm tra nguồn, reset, PCH trước.
- Main đời mới có thể có **2 chip** (BIOS chính và EC hoặc BIOS dự phòng). Xem schematic.

## Áp dụng thực tế
- **Laptop**: chip BIOS thường gần PCH, có khi nằm mặt sau main. Có thể nạp bằng **kẹp SOIC-8** không cần tháo, nhưng nhiều máy phải nhấc chip ra mới đọc được (kẹp làm nuôi cả main).
- **PC**: chip BIOS thường 3,3V, đời cũ cắm **chân DIP-8 trên đế**, rút ra nạp được. Main cao cấp có **Dual BIOS** hoặc nút **BIOS Flashback** (nạp từ USB không cần CPU).
- **VGA**: chip **VBIOS** cũng là SPI 25-series (3,3V hoặc 1,8V tùy card). Xem bài *Bắt bệnh card VGA*.

--- BÀI: nap-bios | Kiểm tra & nạp BIOS đúng cách | Sao lưu trước, đúng mã main, giữ serial/MAC/ME

## Khi nào nghi BIOS?
- Đủ nguồn, có reset, nhưng **không POST**: quạt quay rồi dừng, không hình, nguồn đo dòng đứng.
- Có tiền sử **update BIOS lỗi**, mất điện khi update.
- Máy **tự tắt đúng sau 30 phút** (lỗi vùng ME trên Intel).

**Không quy mọi lỗi không hình về BIOS.** Kiểm tra nguồn, clock, reset, RAM trước.

## Quy trình nạp
1. Xác định **mã chip, điện áp, dung lượng**.
2. **Đọc và sao lưu bản gốc** (đọc 2 lần, so sánh trùng khớp). Lưu file kèm mã main và mã phiếu.
3. Tìm file BIOS **đúng mã mainboard và revision**. Không nạp file chỉ vì **cùng tên model** (một model có nhiều main khác nhau).
4. Chuyển **dữ liệu riêng** từ bản gốc sang: serial, service tag, UUID, MAC, khóa Windows (bảng MSDM), vùng ME…
5. Nạp, **đọc lại và so checksum** (verify).
6. Vẫn không POST thì tiếp tục kiểm tra RAM, CPU, nguồn, clock.

> Tra file BIOS ở tab **Tra cứu** (disk server, nguồn Telegram, web).

## Firmware nền tảng gồm nhiều vùng
**Descriptor, ME (Intel) / PSP (AMD), BIOS/UEFI, dữ liệu cấu hình…** Nạp sai vùng ME có thể làm máy tắt sau 30 phút hoặc không khởi động.

## Áp dụng thực tế
- **Laptop**: máy có **mật khẩu BIOS** (Dell, Lenovo, HP) thường lưu ở vùng riêng hoặc chip riêng. Xóa sai cách có thể mất serial, mất bản quyền Windows.
- **PC**: thử **clear CMOS** (rút pin CMOS hoặc chập jumper CLR_CMOS) trước khi nạp BIOS. Main có BIOS Flashback thì nạp qua USB theo hướng dẫn hãng.
- **VGA**: nạp VBIOS sai (khác hãng bộ nhớ, khác bản card) làm card **không lên hình, lỗi bộ nhớ**. Luôn sao lưu VBIOS gốc trước.

=== CHƯƠNG: 5. Đọc schematic & boardview

--- BÀI: xac-dinh-tai-lieu | Xác định đúng tài liệu | Mã main + revision — cùng model có thể khác main

- Trước khi đo, ghi rõ: **model máy, mã mainboard (in trên main, ví dụ LA-K491P, NM-C821, DA0X…), revision**, CPU/chipset.
- Schematic và boardview phải **đúng mã main và revision**. Cùng tên laptop có thể dùng **nhiều main khác nhau**.
- Đọc **trang tổng quan (Block Diagram)** và **Power Diagram / Power Sequence** trước: nhận diện khối sạc, nguồn chờ, EC, PCH, RAM, CPU, GPU, BIOS, cổng kết nối.
- Ghi tên rail và tín hiệu **đúng như trong tài liệu**, để tìm kiếm (Ctrl+F) cho nhanh.

## Tìm mã main ở đâu?
| Loại | Mã in ở đâu |
|---|---|
| Laptop | Mặt trên hoặc dưới main, dạng LA-xxxxP (Compal), DAxxxxMB (Quanta), 6050Axxxx (Inventec), NM-xxxx… |
| PC | Tên in to trên main (ví dụ B460M-A) + **REV** (1.0, 1.1…) gần khe PCIe |
| VGA | Mã PCB in mặt sau (ví dụ PG132, PG142 với NVIDIA), tên model trên nhãn |

> Tìm schematic, boardview ở tab **Tra cứu**.

--- BÀI: doc-ten-rail | Đọc tên rail, tín hiệu & ký hiệu | +3VALW, EN, PGOOD, dấu # — lần theo đường mạch

## Rail nguồn và tín hiệu điều khiển
- **Rail nguồn**: tên chỉ điện áp, ví dụ **+3VALW, +5VALW, +1.2V_DDR, +VCORE, +3VS**.
- **Tín hiệu điều khiển**: **EN, VR_ON, PGOOD, SUSON, MAINON, RESET#**…
- Dấu **#** (hoặc tiền tố N, hậu tố _L / _N, gạch trên tên) thường nghĩa là **tích cực mức thấp**: tín hiệu có tác dụng khi ở 0V. Ví dụ PLTRST# = 0V là đang reset.
- Hậu tố hay gặp: **ALW** (luôn có), **S/SUS** (có khi máy chạy hoặc ngủ), **_PG / _PWRGD** (power good).

## Lần theo đường mạch
- **Rail nguồn**: nguồn vào → IC → cuộn cảm → tụ ra → các tải.
- **Tín hiệu**: ai phát ra → qua trở / transistor đệm → chân nhận.
- Trong schematic, net đi sang trang khác có **ký hiệu số trang** ở đầu dây (ví dụ "38,41"). Bấm/tìm theo số đó.

> Xem bảng ký hiệu linh kiện PR/PC/PQ/PU ở bài *Nhận diện linh kiện trên main*.

--- BÀI: boardview | Dùng boardview để định vị | Tìm vị trí linh kiện, net, điểm đo — không thay schematic

- Boardview giúp **tìm vị trí linh kiện, chân, net** trên main thật. Bấm vào một chân để thấy **tất cả các điểm cùng net**, rất tiện tìm điểm đo.
- Boardview **không thay schematic**: không có giá trị linh kiện đầy đủ, không có nguyên lý.
- Trước khi tháo hoặc cấp nguồn, **đối chiếu mã linh kiện và tên net** giữa boardview và schematic.
- **Không kết luận hai điểm cùng net vì nằm gần nhau.** Phải kiểm tra trên boardview hoặc đo thông mạch.
- Phần mềm hay dùng: **OpenBoardView, FlexBV, BoardViewer**. Tải ở tab **Tra cứu**.
- Một số boardview (FlexBV) có kèm **giá trị đo tham khảo** (điện áp, trở kháng) ở từng net: rất có ích để so sánh.

## Mẹo
- Tìm nhanh điểm đo rail: tìm tên net → chọn **tụ hoặc cuộn cảm to** trên net đó (dễ đặt que hơn chân IC).
- Lật mặt main (Flip) khi linh kiện nằm mặt dưới.

=== CHƯƠNG: 6. Đo kiểm & bắt bệnh

--- BÀI: an-toan | An toàn & kiểm tra ngoại quan | Tháo pin, xả tụ, chống tĩnh điện, ghi hiện trạng

## Trước khi đo
- **Tháo adapter và pin chính** trước khi đo điện trở, đo diode hay hàn tháo linh kiện. Nhớ **pin CMOS** cũng là nguồn.
- **Xả tụ** đúng cách. **Không chập tụ lớn bằng tua vít.**
- Đeo **vòng chống tĩnh điện**, làm việc trên thảm chống tĩnh điện.
- **PC**: rút dây nguồn, bấm nút nguồn vài giây để xả. Không mở vỏ nguồn ATX khi chưa xả tụ cao áp (có thể còn **hơn 300V**).

## Kiểm tra ngoại quan (dùng kính lúp / kính hiển vi)
- Linh kiện cháy, nổ, phồng, nứt.
- **Oxy hóa, dính nước**: vệt xanh trắng, cặn. Hay ở gần quạt, cổng USB, khu vực bàn phím.
- Chân cắm cong, socket hỏng (**PC: chân socket CPU LGA cong**).
- **Dấu vết sửa trước**: keo, chì lạ, linh kiện thiếu hoặc gắn sai.
- **VGA**: tụ, linh kiện mặt sau bị **gãy khi tháo lắp**, khe PCIe cháy chân.
- **Chụp ảnh hiện trạng** trước khi vệ sinh hoặc tháo linh kiện (gắn vào task trên web).

## Máy dính nước
1. Tháo pin ngay, **không cấp nguồn thử**.
2. Vệ sinh bằng **cồn IPA** (99%) hoặc máy rửa siêu âm, sấy khô.
3. Kiểm tra ăn mòn kỹ ở **chân IC, trở nhỏ, tụ**, đặc biệt mặt dưới IC (BGA).
4. Đo trở kháng các rail **trước khi** cấp nguồn.

--- BÀI: do-vom | Đo diode, điện trở, điện áp bằng đồng hồ vạn năng | 3 thang đo dùng nhiều nhất: khi nào đo, đặt que thế nào, đọc số ra sao

![Video minh họa: đo diode, điện trở, điện áp bằng đồng hồ vạn năng (1 phút 46 giây, có phụ đề, không lời)](/media/vom-do-diode-tro-volt.webm)

## Chuẩn bị
- Que **đen** cắm **COM**, que **đỏ** cắm **VΩ**.
- **Chọn thang trước, rồi mới chạm que.** Không xoay núm khi que đang chạm main.

| Thang | Main có điện không? | Dùng để |
|---|---|---|
| Diode | **Không**: rút sạc, tháo pin, xả tụ | Kiểm tra diode, TVS; đo rail về GND tìm chập |
| Điện trở (Ω) | **Không** | Đo trở kháng rail, kiểm tra trở, cầu chì, cuộn cảm |
| Điện áp DC (V⎓) | **Có** | Đo B+, nguồn chờ, rail sau khi bấm nút nguồn |

## Đo diode linh kiện
- Chiều thuận (đỏ vào anode, đen vào cathode có vạch): **0,2–0,7V**. Schottky thấp hơn.
- Chiều ngược: **OL**.
- Cả 2 chiều gần 0 → **chập**. Cả 2 chiều OL → **đứt**.
- Đo trên main có thể bị linh kiện song song làm sai. Nghi thì nhấc ra đo.

## Đo diode rail (tìm chập nhanh)
- Que **đỏ vào GND**, que **đen vào chân tụ** của rail (đo diode ngược).
- Ghi số từng rail, so với **main tốt cùng mã**.
- Gần 0 và kêu bíp → nghi chập. VCORE, RAM đọc thấp có thể vẫn bình thường.

## Đo điện trở
- Số **tăng dần** khi đo rail là do tụ đang nạp: **chờ số đứng yên** rồi đọc.
- Gần **0Ω cả hai chiều** → chập: tách nhánh, rồi bơm áp tìm điểm nóng.

## Đo điện áp
- Que **đen vào GND** (lỗ ốc, vỏ cổng), que **đỏ vào chân tụ hoặc đầu ra cuộn cảm**.
- Cắm sạc: có B+, +3VALW, +5VALW. Bấm nút nguồn: mới có RAM, VCORE.
- **Đang có điện thì không chuyển sang Ω hay diode**, và giữ que chắc, không để trượt chập 2 chân.

> Số đo trong video là ví dụ minh họa. Mức điện áp và trở kháng chuẩn: tra schematic và so với main tốt cùng mã.

--- BÀI: do-tro-khang | Đo trở kháng đường nguồn | Đo rail về GND khi main không có điện — so với main tốt

![Đo trở kháng rail và bơm áp](/img/lessons/do-tro-bom-ap.svg)

- Đo **điện trở hoặc thang diode giữa rail và GND** khi main **đã ngắt hết nguồn**.
- **Đặt que đỏ vào GND, que đen vào rail** (đo diode ngược) là cách hay dùng. Ghi lại giá trị để so với main tốt.
- **Giá trị thấp chưa chắc là chập:**
  - VCORE, GPU core, nguồn RAM có thể chỉ **vài Ω hoặc thấp hơn**, vẫn bình thường.
  - Rail 3,3V, 5V, B+, 12V thường **cao** (hàng trăm Ω trở lên).
- Thực sự chập (gần **0Ω**, cả hai chiều): **tách từng nhánh** bằng cách nhấc cuộn cảm, trở 0Ω hoặc cầu chì theo sơ đồ, để biết chập ở nhánh nào.
- Tham khảo số liệu từ **main cùng loại** (hỏi đồng nghiệp, xem hồ sơ ca bệnh cũ).

## Rail nên đo trước khi cấp nguồn
| Loại | Rail |
|---|---|
| Laptop | B+ (jack sạc), +3VALW, +5VALW, nguồn RAM, VCORE, nguồn GPU rời |
| PC | 12V (chân vàng ở đầu 24 chân và đầu EPS), 5V, 3,3V, 5VSB, VCORE (cuộn VRM) |
| VGA | 12V (chân đầu nguồn phụ / khe PCIe), 3,3V, nhân GPU, nguồn bộ nhớ |

> **Laptop dính nước, VGA cắm vào PC tắt**: luôn đo trở kháng **trước** khi cấp nguồn. Cấp nguồn vào rail chập có thể làm hỏng thêm.

--- BÀI: bom-ap | Bơm áp tìm điểm chập | Đúng rail, áp thấp, giới hạn dòng — tìm linh kiện nóng

## Nguyên tắc an toàn
- Chỉ bơm khi đã biết **rail nào, điện áp danh định bao nhiêu**, và **mọi tải trên rail chịu được bao nhiêu**.
- **Điện áp bơm ≤ điện áp danh định của rail.** Bắt đầu thấp (ví dụ **0,5–1V** cho rail thấp áp) và **giới hạn dòng** (bắt đầu ~1A, tăng dần).
- **Không bao giờ bơm 19V vào rail thấp áp.**
- Không bơm vào **đường tín hiệu, bus dữ liệu**, hoặc rail có thể dẫn ngược sang IC khác.
- Kẹp **âm vào GND**, dương vào điểm bơm (chân cuộn cảm phía đầu ra, hoặc tụ trên rail).

## Tìm điểm nóng
- **Camera nhiệt** là tốt nhất. Có thể dùng **cồn hoặc nhựa thông (rosin)**: chỗ nào bay hơi hoặc chảy trước là chỗ nóng.
- Theo dõi **dòng và nhiệt độ**. Thấy bất thường (mùi, khói, dòng tăng vọt) thì **dừng ngay**.

## Gợi ý mức bơm (tham khảo, luôn ≤ áp danh định)
| Rail | Bơm thử |
|---|---|
| B+ laptop, 12V PC / VGA | 1–3V, 2–3A |
| 3,3V / 5V | 1V, 2A |
| Nguồn RAM 1,2V, VCORE, nhân GPU | 0,5–1V, tăng dòng dần (rail này chịu dòng lớn) |

## Xác nhận
Linh kiện nóng **chỉ là manh mối**. Tháo linh kiện ra, **đo lại rail**: hết chập mới chắc chắn.

> Bơm vào rail có **CPU / GPU** mà CPU / GPU nóng lên: có thể chính chip chập, **hoặc** chỉ là chip đang tiêu thụ bình thường. Tách tụ, kiểm tra kỹ trước khi kết luận.

--- BÀI: doc-dong-nguon | Đọc dòng trên nguồn đo (bắt bệnh theo dòng) | Cấp 19–20V qua nguồn đo, nhìn kim dòng đoán vùng lỗi

![Bắt bệnh theo dòng trên nguồn đo](/img/lessons/doc-dong.svg)

Cấp nguồn cho main bằng **nguồn đo (DC power supply) 19–20V** thay adapter, rồi **xem dòng tiêu thụ** khi cắm và khi bấm nút nguồn. Đây là cách khoanh vùng nhanh.

| Hiện tượng dòng | Hướng nghi ngờ |
|---|---|
| **0,000A**, bấm nút vẫn 0 | Không vào nguồn: jack, cầu chì, MOSFET đầu vào, IC sạc. Hoặc **mất nguồn chờ** |
| Cắm vào là **báo quá dòng**, sụt áp | **Chập B+**: tụ B+, MOSFET trên của các nguồn buck, IC sạc |
| Đứng **~0,01–0,03A**, bấm nút không đổi | Có nguồn chờ nhưng **không kích**: nút nguồn, EC, RSMRST#, firmware EC, thạch anh RTC |
| Bấm nút **nhảy lên ~0,05–0,2A rồi về 0** (hoặc đứng yên) | Kích được nhưng **thiếu nguồn thứ cấp**: rail không có PGOOD, chập rail, VCORE |
| Lên **~0,3–1A, dao động**, không hình | Đã chạy BIOS: kiểm tra **RAM, BIOS, màn hình**, cáp màn |
| Dòng **cao bất thường** ngay khi bấm, main nóng | **Chập rail thứ cấp** (RAM, VCORE, GPU): đo trở kháng, bơm áp |

> Các mức dòng trên chỉ là **tham khảo**, mỗi đời máy mỗi khác. Hãy ghi lại dòng của **máy tốt cùng loại** vào hồ sơ ca bệnh để so sánh lần sau.

## Áp dụng cho PC và VGA
- **PC**: không cấp bằng nguồn đo được (cần nhiều mức áp). Dùng **card debug** / đèn Q-LED và quạt CPU để khoanh vùng (xem chương *Mainboard PC*).
- **VGA**: có thể cấp **12V từ nguồn đo** vào đầu nguồn phụ (giới hạn dòng 1–2A) để **kiểm tra chập 12V** an toàn trước khi cắm vào PC. Card chưa có tín hiệu từ khe PCIe nên thường không chạy hết, chỉ dùng để dò chập.

--- BÀI: do-theo-trinh-tu | Đo nguồn theo trình tự khi kích | Adapter → B+ → nguồn chờ → nút nguồn → EN → PGOOD → reset → BIOS

Đo **theo đúng thứ tự**, bước trước đạt mới đo bước sau:

1. Adapter, jack sạc.
2. Mạch bảo vệ đầu vào (cầu chì, TVS).
3. IC sạc, MOSFET đầu vào → **B+**.
4. **Nguồn chờ** (+3VALW, +5VALW).
5. **RSMRST#**, tín hiệu **nút nguồn**.
6. **EN** của từng nguồn (SUSON, MAINON, VR_ON…).
7. **PGOOD** của từng nguồn.
8. **Reset, clock**.
9. **BIOS**: xung CS#/CLK ở chip SPI, POST.

Mỗi bước ghi lại: **điện áp, trạng thái trước và sau khi bấm nút, lúc nào xuất hiện, lúc nào mất** (sụp). Một lần đo đơn lẻ không thay được việc **quan sát cả trình tự**.

> Nguồn lên rồi **sụp ngay**: thường do quá dòng hoặc chập phía tải (IC tự ngắt bảo vệ), hoặc thiếu PGOOD làm EC tắt nguồn.

## Bản rút gọn cho PC
**5VSB → nút nguồn → PS_ON# xuống 0V → PSU chạy (12V/5V/3,3V) → PWR_OK → nguồn RAM, chipset → VCORE → reset → mã POST.**

--- BÀI: do-trinh-tu-dcmon | Đo trình tự nguồn bằng DC Monitor | Đo nhiều rail cùng lúc, ghi lại thứ tự lên — thấy ngay rail nào thiếu, rail nào sụp
Đo trình tự bằng đồng hồ phải đo **từng rail một**, rất dễ bỏ sót rail lên rồi sụp trong vài phần trăm giây. Tool **DC Monitor** của tiệm đo **tối đa 8 rail cùng lúc** (0–36 V), ghi lại khoảng **1 mẫu / ms** lúc bấm nút nguồn và tự xếp rail theo thứ tự lên.

![Video minh họa: đo trình tự nguồn bằng DC Monitor (1 phút 40 giây, có phụ đề, không lời)](/media/dcmon-trinh-tu.webm)

> Học viên thực hành dưới sự hướng dẫn của KT (học viên không mở được trang DC Monitor).

![Cách đấu que đo của DC Monitor lên main](/img/lessons/dcmon-ket-noi.svg)

## 1. Chọn rail để đo
Đặt kênh theo **đúng thứ tự trình tự** (bài *Đo nguồn theo trình tự khi kích*), để bảng kết quả dễ so sánh. Ví dụ main laptop:

| Kênh | Rail | Mức thường gặp | Lên khi |
|---|---|---|---|
| CH1 | B+ (sau MOSFET đầu vào) | 19–20 V (hoặc áp pin 11–17 V) | cắm sạc |
| CH2 | +3VALW | 3,3 V | cắm sạc (nguồn chờ) |
| CH3 | +5VALW | 5 V | cắm sạc (nguồn chờ) |
| CH4 | Nguồn RAM (+1.2V_VDDQ / +1.1V) | 1,2 V DDR4 · 1,1 V DDR5 | sau khi bấm nút |
| CH5 | +3VS / +5VS | 3,3 V / 5 V | sau khi bấm nút |
| CH6 | VCCIO / +1.05V / +1.8V | theo schematic | sau khi bấm nút |
| CH7 | VCORE | 0,6–1,2 V (thay đổi theo tải) | cuối cùng |

> Mức cụ thể **luôn tra theo schematic** của đúng mã main. Bảng trên chỉ để định hướng.

## 2. Đấu que an toàn
1. Main **chưa cấp nguồn**. Kẹp **GND của tool vào mass main trước** (lỗ ốc, vỏ cổng USB / HDMI).
2. Que từng kênh chạm vào **chân tụ hoặc đầu ra cuộn cảm** của rail — chỗ to, dễ bám. **Không** chạm chân IC (dễ chập chân kề nhau).
3. Đo lâu / đo nhiều lần: hàn sợi dây mảnh vào chân tụ, kẹp que vào dây.
4. Ghi lại **kênh nào cắm rail nào** trước khi đo. Cắm nhầm rail thì tool vẫn đo bình thường (chịu tới 36 V) nhưng kết luận sẽ sai.
5. Tháo theo thứ tự ngược lại: que các kênh trước, **GND sau cùng**.

## 3. Ghi trình tự
1. Cắm sạc / cấp nguồn cho main — nhìn trên tab **Trực tiếp**: B+ và nguồn chờ phải có trước khi bấm nút.
2. Tab **Trình tự nguồn**: *Nguồn lên*, ngưỡng 0,5 V (mặc định), thời lượng 2 s (5 s nếu main lên chậm) → **Ghi** → bấm nút nguồn main.
3. Rail có từ trước (B+, ALW) hiện **có sẵn**. Các rail sau bấm nút xếp theo thứ tự lên, kèm **thời gian sau rail trước** và **thời gian lên**.

## 4. Đọc kết quả
| Kết quả | Nghĩa là | Đo tiếp |
|---|---|---|
| Rail **không lên** | Thiếu EN, IC nguồn hỏng, hoặc rail bị chập xuống mass | Đo EN của IC nguồn đó; đo trở rail về GND khi tắt máy |
| Rail **lên rồi mất** | IC tự ngắt vì quá dòng / chập tải, hoặc thiếu PGOOD làm EC tắt nguồn | Đo trở rail, bơm áp tìm điểm nóng; kiểm tra PGOOD |
| Rail **sụt xuống… lúc …** | Tải kéo mạnh lúc khởi động, tụ lọc kém | So với main tốt cùng mã; kiểm tra tụ, cuộn cảm |
| Rail **vọt lên** cao hơn mức ổn định | Mạch hồi tiếp (FB) sai, MOSFET high-side rò | Đo điện trở cầu phân áp FB (công cụ *Cầu phân áp*) |
| Thứ tự **khác main tốt** | Sai trình tự EN / PGOOD | Lần theo tín hiệu EN và PGOOD giữa hai rail lệch thứ tự |
| Tất cả rail sau nút nguồn **không lên** | Chưa có lệnh kích: nút nguồn, EC, RSMRST# | Quay lại bài *Trình tự kích nguồn* và *EC* |

## 5. Lưu lại để so sánh
- Ghi chú vào bản ghi: **mã main, mã phiếu, tình trạng** (VD `LA-K491P — main tốt`).
- Mỗi mã main nên có **1 bản ghi của main tốt** làm mẫu. Lần sau gặp main lỗi cùng mã, mở hai bản ghi đối chiếu thứ tự và thời gian lên.
- Ca hay: tải **CSV** đính kèm hồ sơ ca bệnh (bài *Lập hồ sơ ca bệnh*).

> Tool đo **điện áp**, không đo dòng. Bệnh theo dòng (chập, rò) vẫn xem trên nguồn đo — bài *Đọc dòng trên nguồn đo*.

--- BÀI: phan-biet-loi | Mất nguồn / không POST / không hình | Ba mức lỗi khác nhau — đừng nhầm lẫn

| Mức lỗi | Dấu hiệu | Tập trung kiểm tra |
|---|---|---|
| **Mất nguồn** | Một hoặc nhiều rail không có hoặc bị sụp | Nguồn vào, EN, tải chập, PGOOD |
| **Có nguồn, không POST** | Đủ rail cơ bản nhưng khởi động dừng giữa chừng | Reset, clock, **RAM**, BIOS, bus; đọc **mã POST** (card debug, đèn báo, tiếng bíp) nếu máy hỗ trợ |
| **Có POST, không hình** | Máy chạy: có tiếng, đèn Caps Lock, nhận USB, xuất màn ngoài được | Màn hình, cáp, **đèn nền**, nguồn màn hình, eDP/LVDS, GPU |

## Mẹo phân biệt nhanh
- **Laptop**: cắm **màn hình ngoài** (HDMI). Lên hình thì lỗi ở màn hình hoặc cáp. Bấm **Caps Lock**: đèn đổi trạng thái thì BIOS đã chạy.
- **Laptop**: soi đèn pin vào màn hình: thấy hình mờ → **mất đèn nền** (backlight), không phải mất hình.
- **PC**: nhìn **đèn Q-LED / mã POST**: dừng ở CPU, DRAM, VGA hay BOOT.
- **Dell / HP / Lenovo**: đèn báo nháy theo **mã** (số lần nháy cam/trắng). Tra bảng mã của hãng.

=== CHƯƠNG: 7. Mainboard PC

--- BÀI: pc-nguon-atx | Nguồn ATX & kích nguồn PC | 5VSB, PS_ON#, PWR_OK — đầu 24 chân, thử nguồn

![Mainboard PC: nguồn ATX và đường kích nguồn](/img/lessons/pc-nguon.svg)

## Đầu nguồn ATX 24 chân
![Sơ đồ chân ATX 24 chân](/img/lessons/atx-24pin.svg)

| Dây | Tên | Ý nghĩa |
|---|---|---|
| Tím | **+5VSB** | Nguồn chờ, có ngay khi cắm điện |
| Xanh lá | **PS_ON#** | Main kéo xuống 0V để bật nguồn |
| Xám | **PWR_OK** | Nguồn báo đã ổn định (~5V) |
| Vàng | +12V | Nguồn chính (VRM CPU qua đầu EPS, VGA, ổ cứng) |
| Đỏ / cam | +5V / +3,3V | Nguồn phụ |
| Xanh dương | −12V | Hầu như không dùng trên main đời mới |
| Đen | GND | Mass |

## Trình tự kích nguồn PC
1. Cắm điện: có **5VSB** → main tạo 3VSB → SIO, PCH có nguồn chờ.
2. Bấm nút (chân PWR_SW ở cụm F_PANEL): SIO nhận → báo PCH.
3. PCH nhả **SLP_S3#** → SIO kéo **PS_ON#** xuống 0V.
4. Nguồn ATX chạy: có 12V, 5V, 3,3V → báo **PWR_OK**.
5. Main bật nguồn RAM, chipset, **VRM CPU** → reset được nhả → chạy BIOS (mã POST).

## Thử nguồn ATX
- Nối **chân 16 (PS_ON#, xanh lá)** với **GND (đen)** → nguồn phải chạy, quạt nguồn quay.
- Đo 12V, 5V, 3,3V, 5VSB **khi có tải** (gắn ổ cứng, quạt). Nguồn yếu có thể đúng áp khi không tải nhưng sụt khi chạy.

## Bệnh hay gặp
| Hiện tượng | Hướng kiểm tra |
|---|---|
| Bấm nút không gì cả | 5VSB, nút nguồn và dây F_PANEL, **PS_ON#** có xuống không, SIO, pin CMOS, BIOS |
| Quạt quay 1 giây rồi tắt | Chập 12V / VCORE (VRM), nguồn ATX bảo vệ; thử nguồn khác |
| Quạt quay liên tục, không hình | Xem mã POST / Q-LED: CPU, RAM, VGA, BIOS |
| Tự khởi động lại liên tục | RAM, BIOS, VRM quá nhiệt, tụ phồng |

> Chập jumper **CLR_CMOS** (hoặc rút pin CMOS 1 phút) là bước **đầu tiên** khi main PC không kích hoặc không lên hình.

--- BÀI: pc-vrm | VRM CPU trên main PC | Nhiều pha, DrMOS, đầu EPS 12V — đo và tìm pha chập

- VRM CPU nằm quanh socket, gồm **IC PWM đa pha** (Renesas / Intersil ISL69xxx, uPI uP9xxx, Richtek RT3xxx, Infineon…) và **DrMOS / power stage** mỗi pha.
- Nguồn vào là **12V từ đầu EPS** (4 hoặc 8 chân, thường gần góc trên bên trái main).
- Nhiều main còn có **VRM riêng cho iGPU / SoC** (VCCGT, VCCSA trên Intel; VDD_SOC trên AMD).

## Đo kiểm
1. Đo **12V EPS về GND**: gần 0Ω → có pha **chập VIN–SW** (MOSFET trên / DrMOS).
2. Đo **VCORE về GND** (đo ở chân cuộn cảm phía CPU): rất thấp là bình thường, nhưng **≈0 cả hai chiều** khi đã tháo CPU → có pha chập SW–GND.
3. Tìm pha chập: đo từng DrMOS **VIN–SW, SW–PGND**, hoặc nhấc từng cuộn cảm.
4. Thay DrMOS **đúng mã** (hoặc tương đương được hãng cho phép). Kiểm tra lại trở kháng trước khi cắm CPU.

## Lưu ý
- Pha chập VIN–SW có thể làm **12V đánh thẳng vào CPU**. Sau khi sửa, thử bằng **CPU rẻ** hoặc kiểm tra kỹ VCORE trước khi lắp CPU của khách.
- VRM nóng quá do **tản nhiệt VRM** bị tháo hoặc keo khô → CPU giảm xung, máy giật.

--- BÀI: pc-khong-len-hinh | PC kích nguồn nhưng không lên hình | Card debug, Q-LED, tiếng bíp — RAM, CPU, VGA, BIOS

## Công cụ
- **Đèn Q-LED** (CPU / DRAM / VGA / BOOT) hoặc **màn mã Q-Code** có sẵn trên main cao cấp.
- **Card debug POST** (cắm khe PCIe, PCI hoặc M.2 tùy loại; main đời mới nhiều loại không đọc được qua cổng cũ).
- **Loa bíp** (speaker) cắm chân SPEAKER.

## Quy trình
1. **Clear CMOS**, tháo hết chỉ để **CPU + 1 thanh RAM + VGA (hoặc dùng iGPU)**.
2. Xem đèn / mã dừng ở đâu:
   - **CPU**: VRM, socket cong chân, CPU không hợp BIOS (cần update BIOS cho CPU đời mới).
   - **DRAM**: thử từng thanh, từng khe; vệ sinh chân RAM; nguồn RAM.
   - **VGA**: thử card khác, khe PCIe, xuất hình cổng trên main (nếu CPU có iGPU).
   - **BOOT**: ổ cứng, Windows (main đã chạy tốt).
3. Không có mã nào: kiểm tra **reset (PLTRST#), clock, BIOS** (nạp lại, Flashback).

> Main mới + CPU đời mới hơn main thì phải **update BIOS** mới nhận CPU. Đây là lỗi rất hay gặp, không phải main hỏng.

=== CHƯƠNG: 8. Card VGA

--- BÀI: vga-cau-truc | Cấu trúc nguồn card VGA | 12V từ khe PCIe + đầu nguồn phụ → nhân GPU, bộ nhớ, nguồn phụ

![Card VGA: các khối nguồn chính](/img/lessons/vga.svg)

## Nguồn vào
| Nguồn | Công suất tối đa |
|---|---|
| Khe PCIe x16 | 75W (12V ≈ 66W + 3,3V ≈ 10W) |
| Đầu 6 chân | 75W |
| Đầu 8 chân | 150W |
| 12VHPWR / 12V-2x6 (16 chân) | đến 600W |

## Các nguồn trên card
| Nguồn | Tên hay gặp | Ghi chú |
|---|---|---|
| Nhân GPU | NVVDD (NVIDIA), VDDC (AMD) | Nhiều pha, DrMOS; GPU yêu cầu mức áp |
| Bộ nhớ | FBVDDQ (NVIDIA), MVDD (AMD) | GDDR5 ≈1,5V / 1,35V; GDDR6 / 6X: **1,35V hoặc 1,25V** (tùy chip); GDDR6/6X còn có **VPP 1,8V** |
| Nguồn phụ | 1V8, PEX_VDD, 0,9V, **VDDCI** (AMD: nguồn bộ điều khiển nhớ trong GPU)… | IC buck / LDO nhỏ |
| VBIOS | chip SPI 25-series | 3,3V hoặc 1,8V tùy card |

- IC PWM nhân GPU hay gặp: **uPI uP9xxx, ON Semi NCP81xxx, Monolithic MP2888, Infineon / IR35xxx**…
- Card đời mới dùng **DrMOS** cho cả nhân và bộ nhớ.

## Đo trở kháng tham khảo (so với card tốt)
- **12V về GND**: không được gần 0. Thường từ vài trăm Ω trở lên (tụ nạp làm số tăng dần).
- **Nhân GPU về GND**: **rất thấp**, có thể dưới 1Ω trên card lớn. Bình thường nếu giống card tốt cùng loại.
- **Bộ nhớ về GND**: thấp (vài Ω đến vài chục Ω).

> Các số trở kháng trên là **kinh nghiệm tham khảo**, không có trong datasheet. Luôn so với card tốt cùng mã PCB.

--- BÀI: vga-bat-benh | Bắt bệnh card VGA | Cắm vào PC tắt, không nhận, không hình, sọc hình, lỗi driver

| Hiện tượng | Hướng kiểm tra |
|---|---|
| Cắm card là PC **tắt / không lên nguồn** | Chập **12V** trên card: DrMOS / MOSFET trên chập, tụ 12V, TVS |
| PC chạy, quạt card quay, **không hình** | VBIOS, nguồn nhân / bộ nhớ, PEX, GPU; thử cổng xuất hình khác |
| Windows **không nhận card** / lỗi **Code 43** | Bộ nhớ GDDR lỗi, VBIOS, nhân GPU lỏng chân, nguồn bộ nhớ |
| **Sọc, chấm màu (artifact)** | Bộ nhớ GDDR hỏng, GPU lỏng chân, quá nhiệt bộ nhớ |
| Chơi game **tắt màn / văng** | Nguồn PC yếu, VRM card quá nhiệt (pad tản nhiệt), DrMOS yếu |
| Quạt không quay / quay full | IC điều khiển quạt, cáp quạt, VBIOS |

## Quy trình sửa card chập 12V
1. **Không cắm vào PC.** Đo 12V (chân vàng đầu nguồn phụ) về GND.
2. Chập → đo từng **DrMOS VIN–SW** ở khu nhân GPU và bộ nhớ, đo tụ 12V, TVS.
3. **Bơm áp vào đường 12V**: đặt nguồn đo **1–2V**, giới hạn **2–3A** (không bơm 12V vào rail đang chập), dò điểm nóng.
4. Thay DrMOS chập → **đo trở kháng nhân GPU và bộ nhớ** xem 12V có đánh vào chưa (nếu nhân chập về 0 thì GPU có thể đã hỏng).
5. Lần đầu cấp điện: dùng **nguồn đo 12V giới hạn dòng** hoặc cắm vào PC thử (không phải PC của khách).

> Sau khi sửa VRM: thay lại **pad tản nhiệt** đúng độ dày cho DrMOS và bộ nhớ, nếu không VRM sẽ quá nhiệt.

--- BÀI: vga-vbios | VBIOS & bộ nhớ GDDR | Sao lưu VBIOS, đúng bản theo hãng bộ nhớ; thay chip nhớ

## VBIOS
- Chip SPI 8 chân, thường gần GPU. Đọc/ghi bằng máy nạp như BIOS laptop (chú ý **1,8V / 3,3V**).
- **Luôn sao lưu** bản gốc trước khi ghi.
- Chọn VBIOS **đúng model card, đúng mã PCB và đúng hãng bộ nhớ** (Samsung / Micron / Hynix). Nạp sai hãng bộ nhớ → không hình, artifact, lỗi Code 43.
- Card **2 BIOS** (công tắc BIOS chuyển chế độ): thử gạt sang bản còn lại khi nghi VBIOS lỗi.

## Bộ nhớ GDDR
- Mã chip in trên thân: Samsung, Hynix in mã đầy đủ (ví dụ Samsung K4Z…); **Micron in mã rút gọn 5 ký tự** (mã FBGA), phải tra trên trang Micron để ra mã đầy đủ. Tra mã để biết hãng, loại GDDR và dung lượng.
- Phần mềm test bộ nhớ (ví dụ MATS / MODS với card NVIDIA) giúp chỉ ra **chip nhớ hỏng** theo kênh.
- Thay chip nhớ cần **máy khò / máy hàn BGA**, chip đúng mã (hoặc mã tương đương cùng hãng, có thể phải sửa strap / VBIOS).

> Thay GPU / chip nhớ BGA là việc khó, nên làm sau khi đã thành thạo hàn BGA trên main hỏng.

=== CHƯƠNG: 9. Dao động ký & bus (nâng cao)

--- BÀI: dao-dong-ky-an-toan | Dùng dao động ký an toàn | Kẹp mass đúng chỗ, đầu dò ×10, lò xo mass ngắn

- Biết rõ **giới hạn điện áp, băng thông** của máy và đầu dò.
- Kẹp mass của dao động ký **để bàn** thường **nối với đất** qua dây nguồn. **Kẹp mass sai điểm sẽ gây chập.** Chỉ kẹp vào **GND** của main.
- **Không kẹp mass vào PHASE / LX** hay bất kỳ điểm nào không phải GND.
- Dùng đầu dò **×10**. Đo gợn hoặc xung nhanh thì dùng **lò xo mass ngắn** thay dây kẹp dài.
- Đo **UGATE MOSFET trên**: phải so với **PHASE** (đầu dò vi sai hoặc A − B), không so với GND.
- **Không đo phía sơ cấp nguồn ATX** (điện lưới 220V) bằng dao động ký nối đất, có thể nổ đầu dò và nguy hiểm.

--- BÀI: dang-song-can-biet | Các dạng sóng cần biết | PWM/LX, VOUT, clock, reset

- **PWM / LX**: có đóng ngắt không, tần số, duty, vọt lố, ringing; xem dạng sóng thay đổi khi tải thay đổi. Biên độ không nhất thiết đúng bằng VIN.
- **VOUT**: đo DC và gợn với mass ngắn. Mức gợn cho phép xem datasheet; không có một giới hạn chung cho mọi rail.
- **Clock**: tần số, biên độ, lúc nào xuất hiện (so với các rail).
- **Reset**: lúc nào nhả, có bị kéo xuống lại không.

> Có clock hay reset ở một điểm **chưa chứng tỏ** cả hệ thống đã khởi động thành công.

Xem thêm bảng *Đọc nhanh các trường hợp* trong bài *Dạng sóng buck trên dao động ký*.

--- BÀI: i2c-spi | Bus I2C/SMBus & SPI | SCL/SDA kéo lên, CS#/CLK của chip BIOS

## I2C / SMBus (pin, cảm biến, IC sạc, IC PD…)
- Hai dây **SCL (clock)** và **SDA (dữ liệu)**, kiểu cực máng hở (open-drain), **phải có trở kéo lên**.
- Lúc nghỉ, cả hai dây ở **mức cao** (3,3V hoặc 1,8V tùy thiết kế).
- Một dây bị **giữ ở 0V** thì bus treo: thường do một IC trên bus hỏng, hoặc mất trở kéo lên. Tháo lần lượt từng thiết bị (ví dụ rút pin) để tìm.
- Laptop không nhận pin thường do **SMBus của pin** (chân SMBCLK/SMBDAT ở jack pin).

## SPI (chip BIOS)
- **CS#** lúc nghỉ ở mức cao (không chọn chip). Đọc hoặc ghi thì CS# xuống thấp, kèm chuỗi xung **CLK** và dữ liệu.
- Đo đúng mức logic (1,8V / 3,3V). Không để đầu dò làm tải đường tín hiệu.

=== CHƯƠNG: 10. Ca bệnh mẫu

--- BÀI: ca-laptop-chap-b | Ca mẫu: Laptop cắm sạc báo chập | Ví dụ minh họa quy trình — tụ B+ chập

> Đây là **ca minh họa** để học quy trình, không phải ca thật của tiệm. Ca thật hãy ghi vào Tài liệu học → Hướng dẫn sửa.

**Triệu chứng:** cắm adapter đèn không sáng, cấp nguồn đo 19V thì **báo quá dòng, áp sụt về 0**.

1. **Đo trở kháng B+** ở chân MOSFET đầu vào phía B+: **≈ 0,5Ω** cả hai chiều → chập.
2. **Tách**: kiểm tra MOSFET trên của các nguồn buck (3VALW/5VALW, RAM, VCORE…). Đo trở kháng từng rail ra: các rail bình thường → MOSFET trên không chập.
3. **Bơm áp**: 1V, giới hạn 3A vào B+. Dò camera nhiệt: **một tụ MLCC gần jack** nóng.
4. **Xác nhận**: nhấc tụ, đo lại B+ → hết chập (trở kháng hàng trăm Ω).
5. Thay tụ mới **đúng điện dung, chịu ≥ 25V**. Cấp nguồn đo: dòng đứng ~0,02A, bấm nút lên 0,5A → máy lên hình.
6. **Kiểm tra sau sửa**: sạc pin, chạy nặng 15 phút, ghi hồ sơ ca bệnh.

--- BÀI: ca-laptop-khong-sac | Ca mẫu: Laptop chạy pin, không nhận sạc | Ví dụ minh họa — trở cầu ACDET ăn mòn

> **Ca minh họa** để học quy trình.

**Triệu chứng:** chạy pin bình thường, cắm adapter không báo sạc, nguồn đo (rút pin) dòng **0,000A**.

1. Adapter, jack, cầu chì: tốt. Có 19V tới chân **VCC** IC sạc.
2. Đo **ACDET**: **0,9V** (cần > ngưỡng, ví dụ 2,4V) → IC không nhận adapter.
3. Đo **cầu phân áp ACDET** (theo schematic: 430k / 66,5k): trở **430k** đo ra **1,2MΩ**, chân bị xanh do **dính nước**.
4. Dùng công cụ **Cầu phân áp**: 19V, R1 1,2M, R2 66,5k → Vout ≈ 1V, khớp với đo thực tế.
5. Vệ sinh, thay trở 430k → ACDET 2,55V → **ACOK** lên, MOSFET đầu vào mở, B+ có, máy nhận sạc.
6. Kiểm tra kỹ vùng dính nước còn lại, ghi hồ sơ.

--- BÀI: ca-vga-chap-12v | Ca mẫu: Card VGA cắm vào PC tắt | Ví dụ minh họa — DrMOS nhân GPU chập

> **Ca minh họa** để học quy trình.

**Triệu chứng:** cắm card và đầu nguồn phụ, bấm nút PC **quạt quay 1 giây rồi tắt**. Tháo card thì PC chạy.

1. **Không cắm lại vào PC.** Đo 12V (chân vàng đầu 8 chân) về GND: **≈ 0,3Ω** → chập.
2. Đo từng **DrMOS nhân GPU**: chân **VIN–SW** của pha 3 ≈ 0Ω → DrMOS pha 3 chập (MOSFET trên).
3. Đo **nhân GPU về GND** (chân cuộn cảm): so với card cùng loại **gần giống** → nhân GPU có thể chưa bị 12V đánh vào.
4. Thay DrMOS **đúng mã**. Đo lại 12V: trở kháng tăng dần lên hàng trăm Ω → hết chập.
5. Lần đầu cấp điện bằng **PC thử** (không phải PC khách), theo dõi nhiệt VRM. Chạy test nặng 15–30 phút.
6. Thay pad tản nhiệt VRM, ghi hồ sơ (mã card, mã DrMOS, pha hỏng).

=== CHƯƠNG: 11. Hồ sơ ca bệnh & nguyên tắc

--- BÀI: ho-so-ca-benh | Lập hồ sơ ca bệnh | Ghi lại để tra cứu lần sau và đào tạo người mới

Mỗi ca sửa nên có hồ sơ. Ghi vào **ghi chú task** trên web, hoặc thêm vào **Tài liệu học → Hướng dẫn sửa** nếu là ca hay. Tối thiểu gồm:

- **Model máy, mã mainboard, revision**, CPU/GPU, tình trạng ban đầu.
- **Triệu chứng** khách kể và hiện tượng thực tế khi thử.
- **Dòng tiêu thụ trên nguồn đo**: lúc cắm, lúc bấm nút, lúc khởi động.
- **Các rail đã đo**: điện áp theo schematic, giá trị thực tế, trở kháng về GND, lúc nào xuất hiện.
- **Tín hiệu đã kiểm tra** (EN, PGOOD, RESET, CLK) kèm ảnh dạng sóng nếu có.
- **Giả thuyết → phép đo xác nhận → linh kiện đã xử lý → kết quả.**
- **Thử sau khi sửa**: khởi động nguội/nóng, sạc pin, USB, âm thanh, mạng, sleep/wake, chạy nặng, nhiệt độ.

## Mẫu ghi nhanh (copy vào ghi chú task)
| Mục | Ghi |
|---|---|
| Máy / main | VD: Dell 5420 — LA-K491P rev 1.0 |
| Triệu chứng | |
| Dòng nguồn đo | Cắm: … A · Bấm: … A |
| Rail bất thường | VD: +1.2V_DDR = 0V, trở kháng 0,3Ω |
| Linh kiện hỏng | VD: PC123 (tụ MLCC 10µF) chập |
| Kết quả | |

--- BÀI: nguyen-tac | Nguyên tắc kết luận kỹ thuật | Đo trước khi thay — mỗi kết luận phải có căn cứ

1. **Không áp một con số cho mọi main.** Điện áp, tần số, trình tự, tên tín hiệu phải lấy từ **schematic, datasheet và đo thực tế**.
2. **Phân biệt rõ các mức:** có điện áp, có tín hiệu điều khiển, có đóng ngắt, rail ổn định khi có tải, và máy đã POST. Mỗi mức là một kết luận khác nhau.
3. **Không thay linh kiện theo suy đoán.** Mỗi kết luận cần một phép đo hoặc phép thử loại trừ đủ chắc.
4. **Sửa xong phải kiểm tra lại toàn bộ** các chức năng liên quan.
5. **Thay linh kiện nguồn (MOSFET, DrMOS, IC) xong: đo trở kháng và điện áp ra trước khi lắp CPU / RAM / GPU** của khách.
6. Giáo trình chỉ là **nguyên lý và phương pháp chung**. Trên từng main cụ thể, luôn tra **datasheet, schematic, boardview** và giới hạn an toàn của linh kiện.

=== CHƯƠNG: Phụ lục

--- BÀI: thuat-ngu | Thuật ngữ thường gặp | ACDET, ACOK, B+, PGOOD, PHASE, VGS, POST, PS_ON#, NVVDD…

| Thuật ngữ | Giải thích |
|---|---|
| ACDET | Chân nhận biết adapter của IC sạc |
| ACOK | Tín hiệu báo adapter hợp lệ |
| ACDRV | Điều khiển gate MOSFET đầu vào (một số IC sạc) |
| B+ / VIN | Nguồn chính sau jack và mạch bảo vệ (19–20V laptop, 12V PC/VGA) |
| ALW / VSB | Nguồn luôn có khi cắm sạc / cắm điện (nguồn chờ) |
| EN / VR_ON | Tín hiệu cho phép bộ nguồn chạy |
| PGOOD | Báo đầu ra nguồn đã đạt (power good) |
| RSMRST# | Báo nguồn chờ ổn định cho PCH (Intel) |
| SLP_S3# / S4# / S5# | Tín hiệu trạng thái ngủ/tắt từ PCH |
| PS_ON# | Main kéo xuống 0V để bật nguồn ATX (dây xanh lá) |
| PWR_OK | Nguồn ATX báo đã ổn định (dây xám) |
| PHASE / LX / SW | Điểm đóng ngắt của nguồn buck |
| FB / Vref | Chân hồi tiếp / điện áp chuẩn của IC nguồn |
| DrMOS | IC gồm driver + 2 MOSFET cho một pha nguồn |
| VGS | Điện áp giữa gate và source MOSFET |
| CCM / DCM | Dòng cuộn cảm liên tục / gián đoạn |
| SVID | Bus CPU (Intel) yêu cầu mức VCORE |
| NVVDD / VDDC | Nguồn nhân GPU (NVIDIA / AMD) |
| FBVDDQ / MVDD | Nguồn bộ nhớ card VGA (NVIDIA / AMD) |
| PD / CC | Giao thức sạc USB-C / chân đàm phán |
| POST | Quá trình tự kiểm tra khi khởi động |
| PLTRST# | Reset nền tảng, tích cực mức thấp |
| EC / KBC / SIO | Vi điều khiển quản lý nguồn, bàn phím, quạt |
| Load switch | Công tắc đóng cắt một rail sang rail khác (+3VALW → +3VS) |
| LDO | Ổn áp tuyến tính, hạ áp không đóng ngắt |
| Ferrite bead | Hạt lọc nhiễu nối rail mẹ sang rail con (~0Ω) |
| NTC | Nhiệt điện trở, đo nhiệt pin / VRM |
| LCD_VDD / BL_EN | Nguồn tấm nền màn hình / tín hiệu bật đèn nền |
| SMBus | Bus 2 dây (giống I2C) đọc pin, cảm biến |
| RTC / CMOS | Đồng hồ thời gian thực và bộ nhớ cài đặt BIOS, nuôi bằng pin CMOS |

--- BÀI: tai-lieu-tham-khao | Tài liệu tham khảo | Datasheet, chuẩn kỹ thuật dùng để kiểm chứng giáo trình — đọc thêm khi cần số liệu chính xác

Các thông số trong giáo trình đã được **đối chiếu với tài liệu gốc** bên dưới (kiểm tra 12/2026). Khi sửa máy thật, luôn tra **datasheet đúng mã linh kiện** trên main.

> Phần lớn tài liệu bằng tiếng Anh. Dùng Google Dịch (dịch cả trang) nếu cần, nhưng **giữ nguyên tên chân, tên tín hiệu**.

## IC sạc, nguồn
| Tài liệu | Dùng cho bài |
|---|---|
| [Datasheet TI BQ24780S](https://www.ti.com/lit/gpn/bq24780s) — ngưỡng ACDET, ACOK, ACDRV | Nguồn vào & IC sạc |
| [TI — Tính toán tầng công suất buck (SLVA477)](https://www.ti.com/lit/an/slva477b/slva477b.pdf) — duty, cuộn cảm, tụ ra | Nguồn xung buck |
| [TI — Giới thiệu USB Power Delivery](https://www.ti.com/document-viewer/lit/html/SLYY228/GUID-95C35CD1-3DB2-4E34-BBC9-B346FDEC5C21) | Sạc USB-C |
| [TI — Thuật ngữ & thông số LDO (SLVA079)](https://www.ti.com/lit/an/slva079/slva079.pdf) | Công tắc nguồn tải & LDO |
| [TI — Load switch tích hợp và MOSFET rời (SLVA716)](https://www.ti.com/lit/an/slva716/slva716.pdf) | Công tắc nguồn tải & LDO |
| [USB-IF — USB Charger (USB Power Delivery)](https://usb.org/node/261) | Sạc USB-C |

## Nền tảng Intel, EC
| Tài liệu | Dùng cho bài |
|---|---|
| [Intel PCH 700 series — nguồn, tín hiệu (RSMRST#, SLP_S#)](https://edc.intel.com/content/www/us/en/design/products-and-solutions/processors-and-chipsets/700-series-chipset-family-platform-controller-hub-datasheet-volume-1-of/system-power-supplies-planes-and-signals) | Trình tự kích nguồn |
| [Intel EC firmware — Power Sequencing](https://intel.github.io/ecfw-zephyr/reference/power_sequencing/index.html) | Trình tự kích nguồn, EC |

## Bộ nhớ, BIOS
| Tài liệu | Dùng cho bài |
|---|---|
| [Datasheet Winbond W25Q128JV (3V)](https://mm.digikey.com/Volume0/opasdata/d220001/medias/docus/7161/256_W25Q128JV.pdf) — sơ đồ chân SPI | ROM BIOS (SPI flash) |
| [Winbond Serial NOR Flash — bảng sản phẩm (1,8V / 3V)](https://www.winbond.com/productResource-files/Winbond_Serial_Flash_Product%20Brief.pdf) | ROM BIOS, VBIOS |
| [Micron GDDR6 — product flyer (1,35V / 1,25V)](https://www.micron.cn/content/dam/micron/global/public/products/product-flyer/gddr6-product-flyer.pdf) | Card VGA |
| [Micron GDDR6X — tech brief (VDD/VDDQ, VPP)](https://www.micron.cn/content/dam/micron/global/public/products/technical-marketing-brief/gddr6x-pam4-2x-speed-tech-brief.pdf) | Card VGA |
| [Micron LPDDR5/5X datasheet (VDD1, VDD2H, VDD2L, VDDQ)](https://www.mouser.com/datasheet/2/671/Micron_05092023_441b_y4bm_qdp_8dp_auto_lpddr5x-3175583.pdf) | Nguồn thứ cấp & VCORE |
| [Rambus — PMIC cho RAM DDR5](https://www.rambus.com/memory-interface-chips/ddr5-client-dimm-chipset/ddr5-client-pmics/) | Nguồn thứ cấp (DDR5) |

## PC, card VGA
| Tài liệu | Dùng cho bài |
|---|---|
| [Intel — ATX Power Supply Design Guide](https://cdrdv2-public.intel.com/336521/336521_Rev2p1a.pdf) — PS_ON#, PWR_OK, 5VSB | Nguồn ATX & kích nguồn PC |
| [Gigabyte — công suất khe PCIe, đầu 6/8 chân](https://www.gigabyte.com/Support/FAQ/2773) | Cấu trúc nguồn card VGA |
| [Intel — nguồn cấp cho card đồ họa](https://www.intel.com/content/www/us/en/support/articles/000092523/graphics.html) | Cấu trúc nguồn card VGA |

## Phần mềm
| Phần mềm | Ghi chú |
|---|---|
| [OpenBoardView](https://github.com/OpenBoardView/OpenBoardView) | Xem boardview miễn phí |
| [FlexBV](https://pldaniels.com/flexbv5/) | Xem boardview, có số đo tham khảo (trả phí) |

> Link hỏng hoặc có bản mới hơn: báo quản lý cập nhật. Tài liệu nội bộ (schematic, BIOS) xem ở tab **Tra cứu** và **Tài liệu học**.

