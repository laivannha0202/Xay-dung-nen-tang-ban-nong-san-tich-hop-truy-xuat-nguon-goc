# Bàn giao checkpoint AgriMarket

## 1. Tổng quan kết quả

- Commit gốc `7019d46cee075b2502f7b026d891b1c8aa0246d8`. Commit chức năng đã kiểm thử `867460b27f25cd8bba8497fcd2b594fe05585e42`. Nhánh `fix/agrimarket-production-readiness`.
- 11 vấn đề được ghi nhận trong ma trận baseline, gồm 6 P0 và 5 P1. Có 5 mục đạt phạm vi xác minh cục bộ và 6 mục còn tiêu chí PARTIAL. Các số liệu này thuộc những dòng đã kiểm toán trong checkpoint.
- Thêm ba migration và chín test hồi quy tích hợp. Baseline 108 PASS, 27 FAIL. Sau sửa 144 PASS, 0 FAIL. Ma trận nghiệp vụ có 50 PASS, 17 PARTIAL và 8 BLOCKED.
- Chức năng bổ sung gồm hủy đơn từ Admin, ghi nhận và hoàn chuyển khoản đến muộn, điều chuyển kho, kiểm kê có duyệt và báo cáo đối soát tồn.

## 2. Kết quả từng ứng dụng

| Ứng dụng | Phạm vi | Kiểm chứng | Còn lại |
|---|---|---|---|
| Customer Web | Khiếu nại từ QR có ảnh, URL tem gốc, thông báo đổi lô | Build và Playwright | Duyệt đủ màn và chính sách CSKH |
| Admin Web | Đổi lô có kiểm tra, hủy, chuyển khoản đến muộn, hoàn tiền, tem, kho | Build, Playwright, API | Phân vai vận hành và thu mua |
| Customer Mobile | Cảnh báo và khiếu nại từ QR, ngữ cảnh đăng nhập | Typecheck, Expo export, 3 ca Expo Web | Camera, thư viện ảnh và trải nghiệm thiết bị |
| Backend API | Bất biến tồn, phân bổ, thu hồi, tiền, khiếu nại | 144 test và 38 bước acceptance | Giao lại, đổi trả, thông báo và tích hợp ngoài |
| Database | Ba migration; sao lưu/phục hồi cụm riêng | Migration và đọc dữ liệu phục hồi | Migration trên bản sao dữ liệu vận hành |
| Traceability | Cảnh báo thống nhất, tem lịch sử, PDF, lô thực giao | API, Web, Expo Web, PDF | Token đã mất trước migration, quy trình tem vật lý |

## 3. Danh sách lỗi và kết quả

| ID | Nguyên nhân | Sửa và kiểm chứng | Trạng thái |
|---|---|---|---|
| BUG-01 | Chọn lô theo tồn, thiếu đối chiếu sản phẩm | Điều kiện API và bộ lọc Admin, test 18 từ chối lô sai sản phẩm | VERIFIED |
| BUG-02 | Nhả toàn lượng cũ và ghi đè tồn từ ảnh chụp trước xuất | Giữ phần còn lại, trừ tồn theo giao dịch, test 18 đổi và xuất nhiều dòng cùng kho/lô | VERIFIED |
| BUG-03 | Thu hồi nhả cả đơn và form bỏ qua phân bổ cần thay | Nhả đúng lô, khôi phục phân bổ và xuất đúng lô qua test 18. Đổi sản phẩm và thông báo chủ động còn mở. | PARTIAL |
| BUG-04 | Kiểm nghiệm trượt ghi đè trạng thái an toàn | Bảo vệ thu hồi bằng DB và khóa trong checkout/xuất; test 18 chạy kiểm nghiệm lại và thu hồi đồng thời | VERIFIED |
| BUG-05 | Tạo yêu cầu và hủy đơn thiếu đồng bộ hạn mức | Khóa đơn, tính tiền đã thu, kiểm tra lại khi hoàn và lưu tham chiếu; test 18 gửi đồng thời | VERIFIED |
| BUG-06 | Xác nhận thu thiếu điều kiện trạng thái đơn | Chặn xác nhận sai; thử sổ đến muộn và hoàn riêng. Đối soát COD thu hộ còn mở. | PARTIAL |
| BUG-07 | Nhập theo kho thiếu kiểm tra sản lượng toàn lô | Chặn vượt sản lượng, chống gửi lặp theo khóa và kiểm tra đơn vị. Phân rã sau sơ chế/đóng gói còn mở. | PARTIAL |
| BUG-08 | App dùng sai kiểu cảnh báo | Dùng hợp đồng chung, thứ tự an toàn và ngày Việt Nam. Cần xác nhận đủ cảnh báo trên thiết bị native. | PARTIAL |
| BUG-09 | Điều hướng mất lô và Web về bằng mã lô | Web và Expo Web gửi được ảnh theo đúng lô và giữ URL/token. Cần xác nhận thư viện ảnh native. | PARTIAL |
| BUG-10 | Tạo lại ghi đè token đã in | Thêm tem lịch sử, test 18 giữ cả tem cũ và cảnh báo. Quy trình vô hiệu hóa và đối chiếu in vật lý còn mở. | PARTIAL |
| AUD-01 | Seed chiếm mã nhưng thiếu bộ đếm năm tương ứng | Bù từ mã đã dùng, hồi quy đặt đơn và khiếu nại đạt | VERIFIED |

Liên kết mã nguồn, test và hợp đồng có trong [kiểm toán baseline](00_BASELINE_AUDIT.md), [API](05_API_REVIEW.md) và [kết quả chạy](16_TEST_RESULTS.md).

## 4. Danh sách chưa hoàn thành

Các nhóm chưa đạt điều kiện sản xuất gồm SKU/quy đổi/giá vốn, mua hàng và công nợ, vòng đời giao lại và hàng hoàn cách ly, phân vai nghiệp vụ, đối soát COD và UAT native. Các điều kiện về ngân hàng, SMTP/SMS, giao vận và production smoke cần môi trường hoặc quyền truy cập thật. Xem [các mục mở và điều kiện đóng](21_REMAINING_ISSUES.md).

## 5. GitHub và cách chạy

[Repository AgriMarket](https://github.com/laivannha0202/Xay-dung-nen-tang-ban-nong-san-tich-hop-truy-xuat-nguon-goc) · [Nhánh checkpoint](https://github.com/laivannha0202/Xay-dung-nen-tang-ban-nong-san-tich-hop-truy-xuat-nguon-goc/tree/fix/agrimarket-production-readiness) · [PR nháp #5](https://github.com/laivannha0202/Xay-dung-nen-tang-ban-nong-san-tich-hop-truy-xuat-nguon-goc/pull/5) · [Hướng dẫn chạy bản mới](18_DEPLOYMENT_GUIDE.md)

Từ nhánh checkpoint, cài lockfile, áp migration trên database phù hợp, chạy `pnpm typecheck`, `pnpm test`, `pnpm verify:local` và khởi chạy các ứng dụng để nghiệm thu. PR đang mở dưới dạng bản nháp để review. Trạng thái merge là chưa hợp nhất.

## 6. Đánh giá sẵn sàng

| Khía cạnh | Kết luận |
|---|---|
| Đồ án và demo | Xác minh được chuỗi nguồn hàng đến giao và thu hồi trên dữ liệu thử |
| Nghiệp vụ và dữ liệu | Có test thành công cho các bất biến chính trong phạm vi checkpoint, cần hoàn tất phần nghiệp vụ còn mở |
| Trải nghiệm khách và quản trị | Kịch bản Web đạt, Expo Web đạt ba ca, native chờ UAT |
| Bảo mật | Các cổng test cục bộ đạt, cần xác nhận phân quyền hẹp và cấu hình vận hành |
| Pilot và production | BLOCKED đến khi có staging, cấu hình thật, kiểm toán dữ liệu và UAT của người vận hành |
