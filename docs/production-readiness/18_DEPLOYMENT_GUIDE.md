# Triển khai

1. Chuẩn bị PostgreSQL, database riêng, các URL HTTPS và user nghiệp vụ. Cấu hình `NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET`, `PUBLIC_WEB_URL`, `CORS_ORIGINS` và `TRUSTED_PROXIES` nếu có reverse proxy. Chuẩn bị kho tệp bền vững tại thư mục lưu upload của API.
2. Dùng phiên bản pnpm trong `packageManager` với `pnpm install --frozen-lockfile`. Sao lưu và phục hồi thử, sau đó áp `pnpm db:migrate` từ một tiến trình phát hành.
3. Cấu hình URL API cho Web và App ở thời điểm build. Chạy `pnpm build`. Kiểm tra `/api/v1/health`, đăng nhập, checkout, truy xuất và đối soát trên staging.
4. Chờ UAT và chốt tồn đầu kỳ trước khi mở giao dịch. Ưu tiên một instance API khi lưu tệp và rate limit còn cục bộ theo tiến trình.

[Chạy local](../LOCAL_TESTING_GUIDE.md) · [Sao lưu](19_BACKUP_RESTORE.md) · [Checklist UAT](20_USER_ACCEPTANCE_CHECKLIST.md)
