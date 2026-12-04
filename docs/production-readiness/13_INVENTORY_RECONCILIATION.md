# Đối soát tồn kho

`GET /api/v1/admin/stock/reconciliation` trả dòng lệch theo lô và kho. Tồn vật lý đối chiếu tổng chứng từ từ đầu sổ. Tồn giữ chỗ đối chiếu tổng phân bổ đang hoạt động và chưa xuất.

Điều chuyển có hai bút toán bằng nhau. Kiểm kê có phiên bản tồn, chặn duyệt nếu đã có biến động hoặc nếu tồn thực đếm nhỏ hơn lượng giữ. Chênh lệch sổ cũ cần truy về chứng từ mở sổ, phiếu nhập hoặc phát sinh ngoài hệ thống.
