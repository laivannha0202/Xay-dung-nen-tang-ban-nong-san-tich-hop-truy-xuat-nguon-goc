# Luồng nghiệp vụ và ngoại lệ

1. Công bố sau khi có kiểm nghiệm đạt và đủ hồ sơ. Nhập nguồn ghi lượng thực nhập theo kho.
2. Checkout chốt giá và giữ chỗ cùng giao dịch. Đổi lô theo lượng trên từng phân bổ. Nếu thiếu hàng, có thể hủy và hoàn phần thực thu còn khả dụng.
3. Thu hồi giải phóng phân bổ chưa giao của lô đó. Nếu dữ liệu giữ chỗ bị lệch, lô vẫn bị khóa và đơn được đánh dấu để đối soát. Kiểm nghiệm lại giữ trạng thái thu hồi.
4. Ghi nhận thu và hoàn theo sao kê. Với đơn chuyển khoản đã hủy, ghi khoản đến muộn và tham chiếu hoàn riêng.
5. Điều chuyển dùng lượng vật lý chưa giữ chỗ. Duyệt kiểm kê kiểm lại phiên bản tồn trước khi ghi sổ.

[Vòng đời hiện có](../state-machines.md) · [Ma trận nghiệm thu](15_TEST_CASES.md)
