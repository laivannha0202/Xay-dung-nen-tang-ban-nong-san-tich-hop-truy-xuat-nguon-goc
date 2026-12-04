# Yêu cầu nghiệp vụ

AgriMarket phục vụ một doanh nghiệp bán nông sản trực tiếp. Nhà cung cấp và nông trại là nguồn hàng. API và PostgreSQL quản lý đơn, kho và lịch sử cho cả ba ứng dụng.

- Kho quản lý theo lô, kho và đơn vị gốc. Nhập nguồn chịu giới hạn sản lượng. Điều chuyển tạo phiếu xuất và nhập cân bằng. Kho ghi nhận kiểm kê rồi duyệt nếu số liệu vẫn còn hiệu lực.
- Đơn chốt giá theo dòng. Đổi lô giữ nguyên sản phẩm, số lượng và giá đã chốt. Xuất kho yêu cầu phân bổ đủ từng dòng.
- Thu hồi có hiệu lực với đặt hàng, xuất kho và truy xuất. Tem cũ giữ nguyên lô liên kết.
- Hoàn tiền dùng số thực thu. Khoản đến muộn sau hủy có sổ đối soát và tham chiếu hoàn riêng.

[Đặc tả hiện có](../requirements-traceability.md) · [Ma trận tính năng](03_FEATURE_MATRIX.md)
