# Vấn đề còn mở

| ID | Trạng thái | Nội dung | Điều kiện nghiệm thu |
|---|---|---|---|
| R-01 | PARTIAL | SKU, quy đổi, giá vốn, phân rã sản lượng | Chốt tồn theo quy cách, migration và luồng mua hàng |
| R-02 | PARTIAL | Đơn mua, nhận một phần, công nợ | Chứng từ từ đơn mua đến lô, kho và thanh toán |
| R-03 | PARTIAL | Giao lại, trả hàng cách ly, đổi sản phẩm, tiêu hủy | Kiểm chứng vòng giao vận và hàng hoàn theo hàng/tiền |
| R-04 | PARTIAL | Vai trò kho, chất lượng, CSKH và kế toán | Thêm quyền hẹp và kiểm tra toàn bộ route ghi |
| R-05 | PARTIAL | Dashboard, doanh thu kế toán, giá vốn, lãi gộp | Chốt KPI và đối chiếu từ chứng từ tới báo cáo |
| R-06 | BLOCKED | Native UAT | Thiết bị/emulator và người vận hành duyệt |
| R-07 | BLOCKED | Ngân hàng, COD đối soát, SMTP/SMS, giao vận, thông báo chủ động | Tài khoản hợp lệ và cấu hình staging |
| R-08 | BLOCKED | Pilot, production smoke, phê duyệt UAT | Môi trường, thông tin doanh nghiệp và dữ liệu đã đối soát |
| R-09 | PARTIAL | Tem đã mất token trước migration | Đối chiếu tem đã in từ nguồn lưu độc lập nếu có |
| R-10 | PARTIAL | Ma trận 75 ca, hiệu năng, bao phủ UI | Chạy các ca còn mở trong [ma trận](15_TEST_CASES.md) |
