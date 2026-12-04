# Môi trường kiểm thử native — trạng thái READY

Chuẩn bị ngày 2026-11-18, tiếp từ commit `b2c0fea`. Không reset database, không seed phá huỷ.

## 1. Phiên bản và tương thích Expo Go

| Thành phần | Phiên bản |
|---|---|
| Expo SDK | **58.0.25** (`app.json` `runtimeVersion` không ghim; manifest báo `exposdk:58.0.0`) |
| react-native | 0.88.1 |
| react / react-dom | 19.3.1 |
| expo-camera | ~58.0.14 |

`npx expo install --check` báo lệch **minor**: `expo` 58.0.25 → 58.0.26, `react` 19.3.1 → 19.3.0,
`@types/react` 19.1.13 → ~19.3.0, `typescript` 5.9.3 → ~6.0.3. Không phải lệch SDK.

**Kết luận:** Expo Go trong Play Store chạy SDK 58 → **tương thích, không cần development build**.
Manifest đã build thành công cho Android (`platform=android`, Hermes bytecode, 4.28 MB, HTTP 200),
nghĩa là bundle native biên dịch được và đã inline đúng IP LAN.

Nếu Expo Go trên máy bạn báo "project is incompatible" (máy cài Expo Go cũ ≤ SDK 57), hai lựa chọn:

```bash
# Cách A (nhanh): cập nhật Expo Go từ Play Store lên bản SDK 58.
# Cách B (development build, cần Android SDK + USB debugging):
cd apps/customer-mobile
npx expo prebuild --platform android
npx expo run:android        # cài APK dev client, Metro vẫn dùng cổng 8081
```

## 2. IP LAN và cấu hình đã áp

Máy chạy dịch vụ: adapter **Wi-Fi**, IP `192.168.100.226/24`, gateway LAN `lan`.
(`172.30.255.71` là adapter `vgate0` của VPN — **không** dùng.)

| File | Giá trị |
|---|---|
| `apps/customer-mobile/.env` (mới, đã gitignore qua `apps/*/.env`) | `EXPO_PUBLIC_API_BASE=http://192.168.100.226:4000/api/v1`, `EXPO_PUBLIC_WEB_BASE=http://192.168.100.226:3000` |
| `apps/api/.env` `HOST` | `127.0.0.1` → `0.0.0.0` |
| `apps/api/.env` `PUBLIC_WEB_URL` | `http://localhost:3000` → `http://192.168.100.226:3000` (dùng cho link QR in trên tem và PDF) |
| `apps/api/.env` `CORS_ORIGINS` | thêm origin LAN `:3000`, `:3001`, `:8081` |

Bản `apps/api/.env` cũ giữ ở `apps/api/.env.bak` để khôi phục sau nghiệm thu.

Xác nhận bundle native đã inline đúng địa chỉ (không còn `localhost`):

```
$ curl -s "<manifest launchAsset>" | grep -o "http://192.168.100.226:\(4000\|3000\)[^\"' ]*" | sort -u
http://192.168.100.226:3000
http://192.168.100.226:4000/api/v1
```

## 3. Dịch vụ đang chạy

| Dịch vụ | Cổng | Bind | Kiểm tra |
|---|---|---|---|
| PostgreSQL 18.6 (embedded, data cũ giữ nguyên) | 5544 | 127.0.0.1 | `postgres up on 5544` |
| API (Fastify) | 4000 | **0.0.0.0** | `http://192.168.100.226:4000/api/v1/health` → `{"status":"ok"}` |
| Customer Web (Next 15) | 3000 | 0.0.0.0 | LAN 200 |
| Admin Web (Next 15) | 3001 | 0.0.0.0 | LAN 200 |
| Expo Metro | 8081 | 0.0.0.0 | `/status` → `packager-status:running` |

Không chạy `db:seed`. Toàn bộ 66 lô, đơn, tài khoản hiện có được giữ nguyên.

## 4. Windows Firewall

- Profile mạng Wi-Fi `5G 3` = **Public**.
- Đã có rule inbound **Allow**, profile Public, cổng Any cho `C:\Program Files\nodejs\node.exe`
  (tiến trình API/Next/Expo đều chạy bằng binary này) → không cần thêm rule.
- Nếu điện thoại vẫn không vào được, chạy **một lần** trong PowerShell Admin:

```powershell
New-NetFirewallRule -DisplayName "AgriMarket native test" -Direction Inbound -Action Allow `
  -Protocol TCP -LocalPort 4000,3000,3001,8081 -Profile Public
```

Kiểm tra nhanh từ điện thoại (Chrome): mở `http://192.168.100.226:4000/api/v1/health`.
Thấy JSON `{"status":"ok"}` là mạng + firewall thông. Điện thoại phải cùng Wi-Fi `5G 3`,
tắt 4G/VPN trên máy (VPN điện thoại sẽ đổi route và không tới được IP LAN).

## 5. Mã QR

Ảnh trong `docs/final-acceptance/qr/`:

| File | Nội dung | Mục đích | Mã P1 |
|---|---|---|---|
| `expo.png` | `exp://192.168.100.226:8081` | Mở app trong Expo Go | bước 0 |
| `lot-normal.png` | `http://192.168.100.226:3000/t/demo-cam-sanh` | Lô trong hạn (LO-2026-0010, Cam sành Hưng Yên, HSD 2026-12-01) | CUS-09-01…02 |
| `lot-expired.png` | `http://192.168.100.226:3000/t/demo-ca-chua-het-han` | Lô hết hạn (LO-2026-0004, HSD 2026-11-14, `is_expired: true`) | CUS-09-04 |
| `lot-recalled.png` | `http://192.168.100.226:3000/t/0HttkdZIgOUT_HdEBZdMO3Y0tNcMSpl6` | Lô bị thu hồi (LO-2026-0022, Hành tây, recall HIGH đang OPEN) | **CUS-11-06** |

Ba mã lô là URL web để quét bằng **camera hệ thống** hoặc bằng tab **Quét QR** trong app; app nhận
cả URL đầy đủ lẫn mã tem thuần (`extractToken` tự cắt `/t/<token>`). Mục 16 của bảng kiểm yêu cầu
nhập **tay** `demo-cam-sanh` — gõ đúng chuỗi đó, không dán URL.

Payload API đã xác nhận trước khi giao thiết bị:

```
GET /api/v1/t/demo-cam-sanh            -> batch LO-2026-0010, is_expired=false
GET /api/v1/t/demo-ca-chua-het-han     -> batch LO-2026-0004, is_expired=true
GET /api/v1/t/0HttkdZIg...             -> alert.level=RECALL, recall.severity=HIGH, safety_status=RECALLED
GET /api/v1/t/khong-ton-tai            -> 404 NOT_FOUND
```

## 6. Tài khoản dùng cho bảng kiểm

| Vai trò | Email | Mật khẩu |
|---|---|---|
| Khách | `khach1@example.com` | `Khach@123456` |
| Khách 2 (đổi giá chéo thiết bị) | `khach2@example.com` | `Khach@123456` |
| Admin | `admin@agrimarket.vn` | `Admin@123456` |

Dữ liệu có sẵn cho các bước khó:

- Đơn **DELIVERED** để đánh giá/khiếu nại: `AGM-2026-0001` (khach1). Đơn khác đang SHIPPING/PENDING.
- Đơn **nhiều lô** để chọn lô khi khiếu nại (bước 21): `AGM-2026-0103` (khach1, PREPARING, 2 lô).
- Đơn bị recall ảnh hưởng: xem `GET /api/v1/admin/recalls` trong Admin Web → Lô `LO-2026-0022`.

## 7. Lỗi phát hiện khi chuẩn bị (đã sửa)

**CUS-11-06 thiếu nội dung trên app native.** `TraceScreen` chỉ in cảnh báo + lý do thu hồi; không có
hướng dẫn liên hệ và không có đường dẫn khiếu nại — trong khi yêu cầu P1 bắt buộc cả hai. Web đã có.

Sửa tối thiểu ở `apps/customer-mobile/src/screens.tsx` (khối `recalled`): thêm câu hướng dẫn
("Ngừng sử dụng … liên hệ bộ phận hỗ trợ AgriMarket … Tiền chỉ được hoàn sau khi bộ phận hỗ trợ xác
nhận xử lý") và nút **"Gửi khiếu nại về lô này"** → tab Khiếu nại. Câu "đã hoàn tiền" vẫn **không**
xuất hiện ở đây, đúng yêu cầu: chỉ Admin xác nhận refund `COMPLETED` mới hiện trong chi tiết đơn.

`npx tsc --noEmit` sạch; bundle Android 200 và chứa chuỗi mới (`hỗ trợ AgriMarket`).

## 8. Chạy lại môi trường sau khi khởi động lại máy

```bash
cd "D:/xay dung an ban nong san thich hop truy xuat nguon goc"
node scripts/db.mjs up &          # PostgreSQL 5544 (data cũ)
pnpm api &                        # API 4000, HOST=0.0.0.0
pnpm shop &                       # :3000
pnpm admin &                      # :3001
cd apps/customer-mobile && npx expo start --lan --port 8081 &
```

Kiểm tra trước khi quét QR:

```bash
curl -s http://192.168.100.226:4000/api/v1/health
curl -s http://192.168.100.226:8081/status
```

Khôi phục cấu hình localhost sau nghiệm thu: `mv apps/api/.env.bak apps/api/.env`.

## 9. Ghi bằng chứng

Điền trực tiếp vào cột **Kết quả** của bảng 27 bước trong `NATIVE_TESTING_GUIDE.md` và ghi ảnh
`docs/screenshots/final/native-15.png`, `native-16.png`, `native-24.png` (kèm model máy + phiên bản
Android trong tên hoặc ghi chú cạnh ảnh). Ba mục đó quyết định chuyển `PARTIAL/BLOCKED` → `PASS`;
các mục còn lại ghi nhận bổ sung, không đổi kết luận tầng API/Web đã có.
