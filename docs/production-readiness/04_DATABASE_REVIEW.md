# Database và migration

| Migration | Bất biến và dữ liệu |
|---|---|
| `016_operations_integrity.sql` | Bù bộ đếm theo mã đã phát hành, bảo vệ trạng thái thu hồi, lưu lịch sử tem và chống lặp yêu cầu nhập nguồn |
| `017_payment_reconciliation.sql` | Ghi thời điểm hủy, tham chiếu hoàn duy nhất và sổ chuyển khoản tới muộn |
| `018_warehouse_operations.sql` | Lưu lệnh điều chuyển, ảnh chụp kiểm kê và phiên bản tồn để nhận biết phiếu cũ |

Token đã bị ghi đè trước migration 016 cần dữ liệu lưu độc lập để phục hồi. Đơn cũ thiếu audit hủy giữ trống thời điểm hủy. Dòng tồn sai với sổ kho cần đối soát theo chứng từ.

[ERD nền](../ERD.md) · [Đối soát kho](13_INVENTORY_RECONCILIATION.md)
