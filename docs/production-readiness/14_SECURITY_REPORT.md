# Bảo mật

API kiểm tra quyền quản trị trước khi ghi kho, tài chính và QR. Khiếu nại có tham chiếu đơn đối chiếu quyền sở hữu và lô thực xuất. Ảnh bằng chứng phải thuộc người tải lên.

Production yêu cầu HTTPS cho URL cửa hàng và CORS, cấu hình PostgreSQL và khóa JWT tối thiểu 32 ký tự. Khai báo `TRUSTED_PROXIES` khi dùng reverse proxy. Các lệnh seed mẫu bị chặn khi `NODE_ENV=production`. Lưu tệp, rate limit tập trung và quyền nghiệp vụ chi tiết còn cần xác nhận.

[Kiểm thử bảo mật hiện có](../final-acceptance/SECURITY_TEST_REPORT.md)
