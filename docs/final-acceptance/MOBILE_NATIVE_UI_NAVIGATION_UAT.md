# AgriMarket — Mobile native UI & navigation UAT (owner device)

Automated checks (typecheck, API tests, verify, e2e, acceptance, Expo export) cannot see system bars,
the Android back gesture or the keyboard. This checklist is the only source of truth for those.
Run it on the real Android phone (and iPhone if available) against the current Expo dev server.

Device: .....................  Android version: ............  Navigation mode: gesture / 3 buttons
Screen: ..................... dp  Font scale: ............  Expo Go / dev build: ............

Legend for **Trạng thái**: `PASS` · `FAIL` · `BLOCKED` (say why) · leave blank = chưa test.

| ID | Màn hình | Thao tác | Kết quả mong đợi | Kết quả thực tế | Trạng thái |
|---|---|---|---|---|---|
| SA-01 | Header | Mở app, nhìn logo AgriMarket | Đồng hồ/bpin/Wi-Fi không đè logo, chữ hay nút QR |  |  |
| SA-02 | Header | Nhìn icon QR + giỏ hàng | Nằm dưới status bar, không chồng, bấm trúng |  |  |
| SA-03 | Header | Thiết bị camera đục lỗ / tai thỏ | Logo và tên không bị khoét |  |  |
| SA-04 | Bottom nav | Nhìn 5 tab trên thanh cử chỉ Android | Icon + chữ nằm trên vạch cử chỉ, không bị che |  |  |
| SA-05 | Bottom nav | Android 3 nút | 5 tab không bị thanh điều hướng che |  |  |
| SA-06 | Bottom nav | iPhone Home Indicator / Dynamic Island | Tab không bị indicator che |  |  |
| SA-07 | Bottom nav | Bấm lần lượt 5 tab | Tab đúng sáng, badge giỏ không bị cắt |  |  |
| SA-08 | Product detail | Cuộn hết trang | Thanh giá + "Thêm vào giỏ" không bị thanh cử chỉ che |  |  |
| NV-01 | Chi tiết sản phẩm | Vuốt Back từ cạnh / bấm Back | Về danh sách đã mở sản phẩm, app không thoát |  |  |
| NV-02 | Thanh toán từ giỏ | Vuốt Back | Về Giỏ hàng |  |  |
| NV-03 | Thanh toán từ mua lại | Vuốt Back | Về chi tiết đơn đã bấm mua lại |  |  |
| NV-04 | Hồ sơ cá nhân | Vuốt Back | Về Tài khoản |  |  |
| NV-05 | Địa chỉ giao hàng | Vuốt Back | Về Tài khoản |  |  |
| NV-06 | Thêm/sửa địa chỉ | Vuốt Back | Đóng form / về danh sách địa chỉ, không mất địa chỉ đã lưu |  |  |
| NV-07 | Đổi mật khẩu | Vuốt Back | Về Tài khoản |  |  |
| NV-08 | Ví voucher | Vuốt Back | Về màn hình đã mở ví |  |  |
| NV-09 | Chi tiết đơn hàng | Vuốt Back | Về danh sách đơn |  |  |
| NV-10 | Khiếu nại (chi tiết) | Vuốt Back | Về danh sách khiếu nại |  |  |
| NV-11 | Đánh giá | Vuốt Back | Về màn hình trước |  |  |
| NV-12 | Quét QR (mở từ header) | Vuốt Back | Về màn hình đang đứng trước khi quét, không thoát app |  |  |
| NV-13 | Hồ sơ lô (mở từ quét) | Vuốt Back | Về màn hình quét QR |  |  |
| NV-14 | Modal/bottom sheet đang mở | Back | Đóng sheet trước, màn hình phía dưới còn nguyên |  |  |
| NV-15 | Bàn phím đang mở | Back | Bàn phím đóng, không rời màn hình, không thoát app |  |  |
| NV-16 | Tab Tài khoản (gốc) | Back | Về Trang chủ (không thoát app) |  |  |
| NV-17 | Trang chủ (gốc) | Back | Hiện hộp thoại "Thoát AgriMarket?" — Chọn thoát mới đóng app |  |  |
| NV-18 | Bất kỳ màn hình con | Bấm Back thật nhanh 3 lần | Không crash, không nhảy nhiều màn hình một lúc |  |  |
| NV-19 | Đặt hàng thành công | Back | Không quay lại form thanh toán, không tạo đơn thứ hai |  |  |
| NV-20 | Đăng xuất | Back sau khi đăng xuất | Về Trang chủ, không mở lại màn hình riêng tư |  |  |
| KB-01 | Đăng nhập | Mở bàn phím, cuộn | Thấy đủ trường, nút Đăng nhập và link Đăng ký, không che lỗi |  |  |
| KB-02 | Đăng ký | Bật/tắt đăng ký | Form cuộn được, không che nút Đăng ký |  |  |
| KB-03 | Email / Mật khẩu | Gõ thử | Email không tự viết hoa, mật khẩu không auto-correct, icon mắt giữ nguyên giá trị |  |  |
| KB-04 | Địa chỉ | Thêm địa chỉ, mở bàn phím | Ô xã/phường và nút Lưu không bị che, tìm xã gõ có/không dấu đều ra |  |  |
| KB-05 | Đánh giá | Gõ nhận xét | Nút Gửi đánh giá không bị bàn phím che |  |  |
| KB-06 | Khiếu nại | Gửi khiếu nại | Nút Gửi không bị che; đóng bàn phím xong màn hình không kẹt |  |  |
| KB-07 | Quét QR | Nhập mã tay | Bàn phím không che nút Tra cứu |  |  |
| KB-08 | Bộ lọc sản phẩm | Nhập khoảng giá | Bàn phím số, nút "Áp dụng bộ lọc" vẫn thấy |  |  |
| QR-01 | Quét QR | Quét tem thật | Mở đúng hồ sơ, chỉ một lần mở dù mã còn trong khung |  |  |
| QR-02 | Quét QR | Rời màn hình quét | Camera tắt (không còn đèn/khung hình nền) |  |  |
| QR-03 | Quét QR | Từ chối quyền camera | Có lời giải thích + nút cấp quyền + nhập mã tay |  |  |
| LF-01 | Mất mạng | Tắt Wi-Fi/4G rồi mở lại | App báo lỗi mạng, kết nối lại dùng được, giỏ hàng còn nguyên |  |  |
| LF-02 | Nền → mở lại | Đưa app xuống nền 3 phút rồi mở | Vẫn ở màn hình cũ, không có modal vô hình, không mất giỏ |  |  |
| LF-03 | Phiên hết hạn | Đổi mật khẩu trên web rồi thao tác trong app | Bị đưa về đăng nhập, không hiện dữ liệu tài khoản cũ |  |  |
| RC-01 | Nút cài đặt xám nổi | Quan sát | Xác định nguồn: accessibility của Android / Expo Go dev menu / không phải mã AgriMarket |  |  |
| RC-02 | Layout | Mở app ở cỡ chữ hệ thống lớn nhất | Không chữ đè chữ, không tràn ngang, tab vẫn đọc được |  |  |

## Ghi chú cho owner

- **Nút bánh răng xám**: mã nguồn AgriMarket không vẽ nút nổi nào (`grep gear|settings-outline` = 0 hit).
  Nó là **Android Accessibility shortcut / Quick settings Floating button** hoặc **Expo Go dev menu**.
  Kiểm tra: Settings → Accessibility → "Accessibility shortcut"/"Floating button" → tắt thử; hoặc chạy bản
  `npx expo run:android` (dev build, không qua Expo Go) — nếu nút biến mất thì do Expo Go, không phải app.
- **Vuốt Back trên iOS**: dự án không tự thêm swipe-back (chưa có test thiết bị), nên dùng nút "Quay lại" trên header.
  Chỉ thêm gesture khi có bằng chứng thiết bị, để không xung đột ScrollView ngang / camera / bottom sheet.
- Báo lại mọi dòng FAIL kèm tên máy + phiên bản Android để vá đúng inset.
