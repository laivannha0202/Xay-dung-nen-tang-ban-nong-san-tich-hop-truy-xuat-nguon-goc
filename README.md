# AgriMarket — bán nông sản theo lô, truy xuất nguồn gốc

Một API, một cơ sở dữ liệu, **hai website độc lập** cộng một ứng dụng di động:

| Thành phần | Thư mục | Cổng | Vai trò |
|---|---|---|---|
| Cửa hàng | `apps/customer-web` | 3000 | Next.js 15 (App Router, Server Components) |
| Quản trị | `apps/admin-web` | 3001 | Dashboard SaaS, toàn bộ `/admin/*` |
| Ứng dụng khách hàng (Expo) | `apps/customer-mobile` | 8081 (web) | Expo SDK 58, quét QR bằng camera |
| API | `apps/api` | 4000 | Fastify 5 + PostgreSQL 18, SQL thuần |
| Gói dùng chung | `packages/core`, `packages/ui` | — | Kiểu dữ liệu + client, token CSS + component |

Không ORM, không mock. Toàn bộ dữ liệu demo sinh từ `apps/api/src/scripts/seed.ts`.

## Chạy nhanh

```bash
pnpm install

# 1. PostgreSQL nhúng (không cần Docker), cổng 5544
node scripts/db.mjs up

# 2. Bảng + dữ liệu mẫu
pnpm db:migrate
pnpm db:seed

# (tuỳ chọn) thêm 8 sản phẩm + lô demo vào CSDL dev đang chạy, KHÔNG xoá dữ liệu
cd apps/api && npx tsx src/scripts/seed-demo-catalog.ts

# (tuỳ chọn) 5 đơn demo đủ trạng thái + đánh giá + khiếu nại + voucher HUNGYEN10, idempotent
cd apps/api && npx tsx src/scripts/seed-demo-orders.ts

# 3. API
pnpm api            # http://localhost:4000/api/v1  (Swagger: /docs)

# 4. Hai website (mỗi lệnh một tiến trình)
pnpm shop           # http://localhost:3000  cửa hàng
pnpm admin          # http://localhost:3001  quản trị

# 5. Ứng dụng di động
pnpm mobile         # Expo: quét QR bằng Expo Go, hoặc bấm w để chạy bản web
```

API đọc `apps/api/.env` khi chạy cục bộ. Hai website đọc `.env.local` trong thư mục ứng dụng tương ứng. Dùng file `.env.example` của từng ứng dụng làm mẫu và giữ cấu hình thật ngoài Git.

> Dùng `http://localhost:3000` và `http://localhost:3001`, **không** dùng `127.0.0.1`: `CORS_ORIGINS` chỉ chứa `localhost`, nên mọi thao tác ghi từ origin `127.0.0.1` sẽ hỏng preflight.

## Tài khoản demo

| Vai trò | Email | Mật khẩu |
|---|---|---|
| Quản trị | `admin@agrimarket.vn` | `Admin@123456` |
| Khách hàng | `khach1@example.com` | `Khach@123456` |
| Khách hàng | `khach2@example.com` | `Khach@123456` |

Mã QR demo (nhập vào `/tim-kiem` hoặc tab **Quét QR**): `demo-ca-chua-lo-0001`, `demo-ca-chua-lo-0002`, `demo-ca-chua-het-han`, `demo-xoai-lo-0005`, `demo-rau-muong`, `demo-buoi-da-xanh`, `demo-gao-st25`, `demo-mat-ong-rung`, `demo-cam-sanh`, `demo-nhan-long-hung-yen`, `demo-chuoi-gia-nam`, `demo-dua-hau-kim-long`, `demo-du-du-ruot-do`, `demo-bi-do-hokkai`, `demo-xa-lach-romaine`, `demo-gao-nep-cai-hoa-vang`.

## Kiểm thử

```bash
pnpm test          # chạy bộ Vitest trên PostgreSQL agrimarket_test
pnpm typecheck     # tsc --noEmit cho cả sáu gói
pnpm build         # next build + tsc
pnpm verify:local  # toàn bộ kiểm tra local, PASS/FAIL từng bước, exit 1 nếu lỗi
pnpm e2e:local     # Playwright trên API + shop + admin đang chạy
pnpm acceptance    # 38 bước chuỗi thật: NCC → mùa vụ → lô → kiểm nghiệm → QR → đơn → thu hồi
```

Đợt nghiệm thu trước đây ghi nhận **120 PASS / 2 PARTIAL** trong 122 yêu cầu P1. Chi tiết:
`docs/AGRIMARKET_MOI_MA_TRAN_NGHIEM_THU_122_P1.md` và `docs/final-acceptance/`.

Hướng dẫn đầy đủ (cài đặt, database, migrations, Expo Go, xử lý lỗi, kiểm tra trước khi push): `docs/LOCAL_TESTING_GUIDE.md`.

Đợt kiểm toán ngày 04/12/2026 có [báo cáo bàn giao](docs/production-readiness/23_FINAL_HANDOVER_REPORT.md), [kết quả kiểm thử](docs/production-readiness/16_TEST_RESULTS.md), [hướng dẫn triển khai](docs/production-readiness/18_DEPLOYMENT_GUIDE.md) và [các mục còn mở](docs/production-readiness/21_REMAINING_ISSUES.md).

## Tài liệu

- `docs/architecture.md` — kiến trúc hai website, gói dùng chung, luồng dữ liệu.
- `docs/ERD.md` — lược đồ quan hệ (Mermaid).
- `docs/use-cases.md` — ca sử dụng theo vai trò.
- `docs/state-machines.md` — vòng đời đơn hàng, lô hàng, thu hồi.
- `docs/ADR.md` — nhật ký quyết định kiến trúc.
- `docs/requirements-traceability.md` — ADM-01…13, APP-01…12, CUS-* → mã nguồn + test.
- `docs/test-report.md` — kết quả 62 test và phạm vi phủ.
- `docs/ADDRESS_SERVICE_AREA_HUNG_YEN.md` — 104 xã/phường Hưng Yên, chọn địa chỉ, phí giao, vận hành bật/tắt xã.
- `docs/demo-script.md` — kịch bản demo 10 bước.
- `docs/IMPLEMENTATION_STATUS.md` — việc đã xong / còn thiếu.
- `docs/IMAGE_SOURCES.md` — nguồn + giấy phép ảnh sản phẩm/danh mục/banner.
- `docs/UI_UX_UPGRADE_REPORT.md` — đợt nâng cấp giao diện: phạm vi, ảnh, dữ liệu, kiểm chứng.
- `docs/final-acceptance/` — hồ sơ nghiệm thu cuối 12 tệp: kiểm toán hệ thống, ma trận 122 P1, báo cáo chức năng/bảo mật, rà soát DB/API, hướng dẫn native, kịch bản demo, cài đặt, sao lưu–phục hồi, vấn đề còn lại, checklist phát hành.

## Nguyên tắc dữ liệu

- Tiền là số nguyên VND; khối lượng `numeric(12,3)`; thời gian lưu UTC, hiển thị `Asia/Ho_Chi_Minh`.
- Tồn khả dụng **không bao giờ được lưu**; tính bằng `SELLABLE_SQL` trong `apps/api/src/services/invariants.ts`.
- Bất biến chống bán quá tồn nằm ở câu `UPDATE … WHERE on_hand_qty - reserved_qty >= $n RETURNING` bên trong transaction đặt hàng.
- Phân bổ lô mặc định FIFO theo ngày nhập kho; FEFO bật được ở `/admin/cai-dat` (`settings.allocation_strategy`).
- Giao hàng **chỉ trong tỉnh Hưng Yên**: địa chỉ lưu bằng mã xã/phường (`wards.code`), server kiểm lại vùng giao trong transaction đặt hàng. Phí 20.000₫, miễn phí từ 500.000₫.
- Đơn: `tổng = tiền hàng sau giảm lô − voucher + phí giao`. COD chỉ ghi đã thu sau khi giao; đơn chuyển khoản phải thu tiền (có mã tham chiếu) mới xuất kho.
- Đơn chuyển khoản chưa thu quá hạn (mặc định 24 giờ) tự hủy; lô giữ chỗ đã hết hạn được giải phóng để đổi lô. API chạy việc này khi khởi động và mỗi 10 phút.
- **Trước khi bán thật**, vào Quản trị → Cài đặt nhập tên, địa chỉ, hotline, mã số thuế và **tài khoản ngân hàng thật** (dữ liệu mẫu dùng số `0000000000`). Chưa có tài khoản thì không đặt được đơn chuyển khoản.
- Hoàn tiền theo hàng trả: đúng giá trị thực trả của phần hàng (đã trừ giảm lô và voucher theo tỷ lệ); phí giao chỉ hoàn khi lỗi do cửa hàng. Bồi hoàn không trả hàng phải ghi lý do và không vượt số đã thu. Lượt voucher không được trả lại khi hủy đơn.

## Vận hành an toàn

- `pnpm db:seed` chỉ chạy được khi `NODE_ENV=test`/`demo` hoặc đặt `ALLOW_DESTRUCTIVE_SEED=yes`; lệnh này `TRUNCATE` toàn bộ dữ liệu.
- `/api/v1/uploads/:name` trả ảnh catalogue công khai; ảnh khách gửi và hồ sơ lô chỉ mở cho chủ sở hữu/admin, hồ sơ lô chỉ khi lô đã công bố.
- Chạy Expo trên điện thoại thật: đặt LAN IP vào `.env` của `apps/customer-mobile` (`EXPO_PUBLIC_API_BASE=http://<IP>:4000/api/v1`), API phải có IP đó trong `CORS_ORIGINS`.
- Nghiệm thu chạy local: `pnpm verify:local` (môi trường → PostgreSQL → CSDL test → typecheck 6 gói → API tests → build 2 web → typecheck + export Expo Web → quét bí mật). Không dùng GitHub Actions CI; GitHub chỉ lưu mã nguồn. Chi tiết: `docs/LOCAL_TESTING_GUIDE.md`.
