# API và hợp đồng

| Endpoint (tiền tố `/api/v1`) | Hành vi |
|---|---|
| POST `/admin/orders/:id/reallocate` | Kiểm tra sản phẩm, lượng cần đổi, lô và kho đủ điều kiện |
| POST `/admin/orders/:id/ship` | Kiểm tra đủ phân bổ từng dòng và tồn giữ chỗ |
| POST `/admin/orders/:id/payment` | Chặn xác nhận thu thông thường cho đơn hủy hoặc giao thất bại |
| POST `/admin/refunds/:id/complete` | Yêu cầu tham chiếu lần chuyển hoàn |
| POST `/admin/orders/:id/late-transfers` | Lưu số đã nhận, giờ nhận và tham chiếu khoản đến muộn |
| POST `/admin/stock/receipts` | Hỗ trợ `receipt_key` cho việc gửi lại phiếu |
| POST `/admin/stock/transfers` | Yêu cầu khóa `transfer_key` cho mỗi giao dịch điều chuyển |
| GET/POST `/admin/stock/counts` | Xem, lập phiếu và duyệt qua `/:id/approve` |
| GET `/admin/stock/reconciliation` | Trả chênh lệch sổ kho và giữ chỗ |
| GET `/t/:token` | Trả `alert` có kiểu, `qr_status` và hồ sơ lô |

[Danh mục route hiện có](../audit/ROUTE_INVENTORY.md)
