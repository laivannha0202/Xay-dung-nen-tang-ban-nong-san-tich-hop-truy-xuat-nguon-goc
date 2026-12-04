# Ma trận 75 kịch bản nghiệm thu

PASS ghi cho phần kịch bản xác minh bằng bài chạy nêu trong cột bằng chứng. Kết quả tổng hợp có tại [kết quả test](16_TEST_RESULTS.md). UAT thực tế được theo dõi trong [checklist vận hành](20_USER_ACCEPTANCE_CHECKLIST.md).

| ID | Kịch bản | Trạng thái | Bằng chứng hoặc điều kiện |
|---|---|---|---|
| E2E-01 | Tạo nhà cung cấp, nông trại và mùa vụ | PASS | Acceptance – nhà cung cấp, nông trại, mùa vụ |
| E2E-02 | Nhập nhật ký canh tác | PASS | Acceptance – nhật ký |
| E2E-03 | Chặn thu hoạch sai thời gian cách ly | PASS | Acceptance – chặn vi phạm cách ly |
| E2E-04 | Tạo lô và ghi nhận sản lượng | PASS | Acceptance – tạo lô |
| E2E-05 | Nhập kho theo lô | PASS | Acceptance – nhập kho |
| E2E-06 | Chặn nhập vượt sản lượng | PASS | Test 18 – hai kho đồng thời |
| E2E-07 | Kiểm nghiệm không đạt và chặn bán | PASS | Test API 01 – an toàn và công bố |
| E2E-08 | Kiểm nghiệm đạt và công bố | PASS | Acceptance – kiểm nghiệm và công bố |
| E2E-09 | Phát hành và quét QR | PASS | Acceptance – phát hành, quét và đếm lượt |
| E2E-10 | Khách đặt hàng từ Web | PASS | Playwright – checkout Web |
| E2E-11 | Khách đặt hàng từ App | BLOCKED | Cần App native hoặc môi trường nghiệm thu đầy đủ |
| E2E-12 | Đặt hàng COD | PASS | Acceptance – đặt COD |
| E2E-13 | Chuyển khoản và xác nhận | PARTIAL | Xác nhận thủ công có test API, chưa đối soát với sao kê của tài khoản thật |
| E2E-14 | Áp dụng voucher | PASS | Test 14 – áp dụng voucher |
| E2E-15 | Hai khách tranh mua lượng tồn cuối | PASS | Test 02 – tranh lượng tồn cuối |
| E2E-16 | Hai khách dùng lượt voucher cuối | PASS | Test 14 – tranh lượt voucher cuối |
| E2E-17 | Bấm đặt hàng nhiều lần | PASS | Test 15–16 – yêu cầu lặp và đồng thời |
| E2E-18 | Mất mạng khi tạo đơn | PARTIAL | Test 16 mô phỏng mất phản hồi API, chưa cắt mạng trên thiết bị |
| E2E-19 | Reload hoặc mở lại App sau khi mất phản hồi đặt hàng | PARTIAL | Test 16 tìm lại đơn theo khóa, chưa chạy khởi động lại App |
| E2E-20 | Giá thay đổi khi checkout | PASS | Test 02/16 – báo thay đổi giá |
| E2E-21 | Địa chỉ ngoài vùng giao | PASS | Test 07 – vùng giao |
| E2E-22 | Vùng giao bị khóa khi đang checkout | PASS | Test 07 – vùng bị khóa |
| E2E-23 | Đổi lô cùng sản phẩm | PASS | Test 06/18 – đổi cùng sản phẩm |
| E2E-24 | Chặn đổi lô sai sản phẩm | PASS | Test 18 – chặn sai sản phẩm |
| E2E-25 | Đổi một phần lô | PASS | Test 18 – đổi một phần, đối chiếu tồn và giá |
| E2E-26 | Chặn xuất khi phân bổ thiếu | PASS | Test 18 – chặn thiếu phân bổ |
| E2E-27 | Xác nhận và xuất kho | PASS | Acceptance – xác nhận và xuất |
| E2E-28 | Giao thành công và thu COD | PARTIAL | Kiểm tra giao và xác nhận thu qua API, COD thu hộ chưa có đối soát |
| E2E-29 | Giao thất bại | PASS | Test 03 – giao thất bại, không trả tồn về bán |
| E2E-30 | Giao lại | BLOCKED | Chưa hoàn thiện luồng giao lại |
| E2E-31 | Hàng hoàn về kho cách ly | BLOCKED | Chưa có luồng hàng hoàn và tồn cách ly |
| E2E-32 | Hủy đơn trước xuất | PASS | Test 18 – khách hủy trước xuất |
| E2E-33 | Admin hủy đơn | PASS | Test 18 – quản trị hủy |
| E2E-34 | Hủy đơn đã thanh toán | PASS | Test 18 – tổng hoàn trên đơn đã thu |
| E2E-35 | Chặn thanh toán thông thường cho đơn đã hủy | PASS | Test 18 – từ chối xác nhận thu |
| E2E-36 | Chuyển khoản đến muộn | PASS | Test 18 – sổ đến muộn, chặn ghi trùng và hoàn trùng |
| E2E-37 | Hoàn tiền một phần | PASS | Test 03 – hoàn một phần và báo cáo |
| E2E-38 | Hoàn tiền toàn bộ | PARTIAL | Đã có trạng thái hoàn toàn bộ và test khả dụng, chưa có kịch bản giao dịch thực thu–hoàn qua sao kê |
| E2E-39 | Hai Admin hoàn tiền đồng thời | PASS | Test 18 – Promise.all hai yêu cầu hoàn |
| E2E-40 | Khiếu nại từ đơn hàng | PARTIAL | Test 08/18 kiểm quyền, ảnh và tham chiếu đơn, thiếu ca giao diện tạo từ chi tiết đơn |
| E2E-41 | Khiếu nại trực tiếp từ QR trên Web | PASS | Playwright – đăng nhập và gửi từ QR Web |
| E2E-42 | Khiếu nại trực tiếp từ QR trên App | PARTIAL | Expo Web gửi thành công sau đăng nhập, cần kiểm chứng native |
| E2E-43 | Khiếu nại có ảnh bằng chứng | PASS | Playwright – ảnh JPG/PNG qua form và API |
| E2E-44 | Gửi và xử lý đánh giá | PASS | Test 03 – điều kiện đánh giá và chống gửi hai lần |
| E2E-45 | Thu hồi lô có đơn đang chờ | PASS | Test 18 – khóa lô và nhả đơn chờ |
| E2E-46 | Phân bổ lại đơn sau thu hồi | PASS | Test 18 – phục hồi phân bổ, giao và truy xuất lô mới |
| E2E-47 | Thu hồi lô đã giao | PASS | Test 03 – truy đúng đơn đã nhận lô |
| E2E-48 | Thu hồi lô trong lúc xuất kho | PASS | Test 18 – thu hồi và xuất đồng thời |
| E2E-49 | Kiểm nghiệm lại lô đã thu hồi | PASS | Test 18 – lấy phiếu FAIL, PASS, xác nhận rồi thử công bố |
| E2E-50 | Quét QR lô bị tạm giữ | PARTIAL | Đã có cảnh báo API/Web/App, thiếu ca quét riêng trên cả ba kênh |
| E2E-51 | Quét QR lô hết hạn | PASS | Test 01 trả EXPIRED và Expo Web xác minh giao diện khi tra cứu bằng mã |
| E2E-52 | Quét QR lô đã thu hồi | PASS | Acceptance/Test 18 – QR lô thu hồi |
| E2E-53 | Thay thế tem QR đã phát hành | PASS | Test 18 – tem cũ và tem mới còn truy xuất |
| E2E-54 | Đồng bộ giỏ hàng giữa Web và App | PARTIAL | API dùng chung, chưa có ca đồng thời giữa hai client |
| E2E-55 | Đồng bộ địa chỉ giữa Web và App | PARTIAL | API dùng chung, chưa chạy đối chiếu hai client |
| E2E-56 | Đồng bộ trạng thái đơn giữa ba ứng dụng | PARTIAL | Backend duy nhất và test API, chưa theo dõi đồng thời cả ba giao diện |
| E2E-57 | Đổi mật khẩu và vô hiệu hóa phiên cũ | PASS | Test 08 – đổi mật khẩu và vô hiệu hóa phiên |
| E2E-58 | Quên mật khẩu | BLOCKED | Chưa tích hợp SMTP và luồng đặt lại mật khẩu |
| E2E-59 | Khóa tài khoản | PARTIAL | Kiểm tra khóa đăng nhập ở API, luồng nhân viên khóa/mở tài khoản còn cần UAT |
| E2E-60 | Kiểm tra phân quyền từng vai trò | PARTIAL | Đã test hai vai trò hiện hữu, vai trò vận hành chi tiết còn mở |
| E2E-61 | Kiểm tra khách không truy cập dữ liệu khách khác | PASS | Test 05/08 – quyền sở hữu tài nguyên |
| E2E-62 | Kiểm kê kho | PASS | Test 18 – kiểm kê, chặn phiếu cũ và duyệt một lần |
| E2E-63 | Điều chuyển kho | PASS | Test 18 – chuyển kho, gửi lại và đối chiếu hai bút toán |
| E2E-64 | Ghi nhận hao hụt | BLOCKED | Chưa chạy nghiệm thu nghiệp vụ hao hụt độc lập |
| E2E-65 | Tiêu hủy hàng hết hạn | BLOCKED | Chưa hoàn thiện quy trình tiêu hủy |
| E2E-66 | Đơn mua hàng và nhận hàng một phần | BLOCKED | Chưa có vòng đời đơn mua và phiếu nhận theo đợt |
| E2E-67 | Đối soát nhà cung cấp | BLOCKED | Chưa có sổ công nợ nhà cung cấp |
| E2E-68 | Đối chiếu báo cáo tài chính | PASS | Test 03/13 – tiền thực thu/hoàn và đối chiếu các nguồn |
| E2E-69 | Đối chiếu báo cáo tồn kho | PASS | Test 18 – đối soát sau nhập, điều chuyển và kiểm kê |
| E2E-70 | Kiểm tra dữ liệu demo không lọt vào production | PARTIAL | Đã test khóa seed trên cấu hình production giả lập, cần kiểm tra dữ liệu staging |
| E2E-71 | Kiểm tra PDF và chứng từ | PASS | Acceptance/Test 04/13 – PDF truy xuất và chứng từ |
| E2E-72 | Kiểm tra thông báo thu hồi đúng khách | PARTIAL | Xác định đúng khách qua phân bổ và cập nhật trong đơn, gửi thông báo chủ động còn mở |
| E2E-73 | Kiểm tra toàn bộ link và nút | PARTIAL | Có smoke test, chưa duyệt toàn bộ liên kết và nút |
| E2E-74 | Kiểm tra responsive | PARTIAL | Đã chạy trang truy xuất 390 px, chưa duyệt toàn bộ kích thước |
| E2E-75 | Kiểm tra backup và restore | PASS | Diễn tập PostgreSQL riêng – sao lưu nguội và đọc bản phục hồi |
