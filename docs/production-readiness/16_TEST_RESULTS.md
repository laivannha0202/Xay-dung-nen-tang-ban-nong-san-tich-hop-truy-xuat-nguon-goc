# Kết quả chạy ngày 04/12/2026

Môi trường Windows, Node.js 26.12.0, pnpm 12.9.1, PostgreSQL 18.6 nhúng và Playwright. Bộ tích hợp dùng `agrimarket_test`. Lượt Web, Expo Web và acceptance dùng cơ sở dữ liệu demo riêng. Dữ liệu kiểm chứng và ảnh lưu cục bộ dưới `.verify`.

Commit mã nguồn đã kiểm thử là `867460b27f25cd8bba8497fcd2b594fe05585e42`.

| Kiểm tra | Kết quả | Bằng chứng |
|---|---|---|
| Baseline API, commit `7019d46` | 108 PASS, 27 FAIL, 20 tệp | Mã đơn và khiếu nại trùng năm 2026 trong dữ liệu seed |
| API sau thay đổi | 144 PASS, 0 FAIL, 21 tệp | `.verify/readiness-api.log`, thêm 9 test ở `18-operations-integrity.test.ts` |
| Chuỗi nghiệp vụ qua API thật | 38/38 PASS | `.verify/readiness-acceptance.log` |
| Web khách và Web quản trị | 13/13 PASS | `.verify/readiness-browser.log`. Console có một phản hồi 401, ca đổi vai trò và chuyển hướng checkout vẫn đạt. |
| Expo Web | 3/3 PASS | `.verify/readiness-app-web.log`. Cảnh báo hết hạn, giữ ngữ cảnh qua đăng nhập, khiếu nại QR kèm ảnh. |
| Sao lưu nguội và phục hồi | PASS | `.verify/readiness-backup.log`. Đọc lại 17 migration đã áp dụng, 3 đơn, 17 lô, 16 tem. |
| Typecheck | PASS | API, Web khách, Web quản trị, App và hai gói dùng chung |
| `pnpm build` | PASS | Build hai Web, kiểm tra TypeScript cho API và App |
| Expo export Web | PASS | `.verify/readiness-expo.log` |
| `pnpm verify:local` | 10/10 PASS | Env local, PostgreSQL, migrations, typecheck, tests, hai Web, Expo check/export và quét secret |
| Thống kê coverage theo tệp | BLOCKED | Vitest thiếu `@vitest/coverage-v8`, repo chưa khai báo ngưỡng bắt buộc |
| Native UAT và production smoke | BLOCKED | Cần thiết bị và môi trường đã được cấp |

Chín hồi quy mới kiểm tra kết quả nghiệp vụ qua API và truy vấn PostgreSQL, gồm lượng trước/sau đổi lô, kho trước/sau xuất, giới hạn hoàn, bút toán điều chuyển và dữ liệu sau duyệt kiểm kê. Ma trận 75 kịch bản không cộng trùng với tổng test tự động. Xem [ma trận](15_TEST_CASES.md) và [ảnh](17_UI_SCREENSHOT_INDEX.md).
