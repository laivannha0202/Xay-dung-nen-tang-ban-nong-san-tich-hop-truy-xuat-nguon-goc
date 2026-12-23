export interface Policy {
  title: string
  intro: string
  sections: Array<{ h: string; p: string }>
}

export const POLICIES: Record<string, Policy> = {
  'giao-hang': {
    title: 'Chính sách giao hàng',
    intro: 'AgriMarket hiện chỉ giao hàng trong tỉnh Hưng Yên (104 xã/phường sau sáp nhập), kể từ khi đơn được xác nhận.',
    sections: [
      { h: 'Phạm vi', p: 'Giao tận nơi trong tỉnh Hưng Yên. Bạn vẫn xem sản phẩm và tra cứu QR trên toàn quốc, nhưng địa chỉ nhận hàng phải thuộc Hưng Yên.' },
      { h: 'Phí giao', p: 'Đồng giá 20.000₫ cho đơn dưới 500.000₫. Miễn phí giao cho đơn từ 500.000₫. Phí được chốt theo địa chỉ bạn chọn.' },
      { h: 'Thời gian', p: 'Nội tỉnh: trong 24 giờ làm việc kể từ khi đơn được xác nhận.' },
      { h: 'Kiểm hàng', p: 'Bạn được mở kiểm trước khi thanh toán. Từ chối nhận nếu tem QR không khớp với lô đã đặt.' },
    ],
  },
  'doi-tra': {
    title: 'Đổi trả & hoàn tiền',
    intro: 'Nông sản tươi được đổi hoặc hoàn tiền khi không đúng lô, hư hỏng khi nhận, hoặc thiếu cân.',
    sections: [
      { h: 'Thời hạn', p: 'Gửi yêu cầu trong 24 giờ kể từ khi nhận đối với hàng tươi, 48 giờ với hàng khô.' },
      { h: 'Cách gửi', p: 'Mở đơn hàng trong mục Tài khoản và gửi khiếu nại kèm ảnh, hoặc quét tem QR để báo vấn đề đúng lô.' },
      { h: 'Hoàn tiền', p: 'Chuyển khoản trong 1–3 ngày làm việc sau khi đối soát. Đơn thanh toán COD được hoàn qua tài khoản ngân hàng của bạn.' },
    ],
  },
  'bao-mat': {
    title: 'Bảo mật thông tin',
    intro: 'Chúng tôi chỉ dùng dữ liệu cần thiết để giao hàng, xử lý khiếu nại và truy xuất nguồn gốc.',
    sections: [
      { h: 'Dữ liệu thu thập', p: 'Họ tên, email, số điện thoại, địa chỉ giao hàng và lịch sử đơn. Không lưu số thẻ.' },
      { h: 'Chia sẻ', p: 'Chỉ chia sẻ với đơn vị vận chuyển phần thông tin cần để giao hàng.' },
      { h: 'Quyền của bạn', p: 'Cập nhật hồ sơ bất kỳ lúc nào trong mục Tài khoản. Có thể xóa tài khoản trong Đăng nhập & bảo mật khi không còn đơn đang xử lý hoặc khoản hoàn tiền chưa xong.' },
    ],
  },
  'thanh-toan': {
    title: 'Thanh toán',
    intro: 'AgriMarket nhận thanh toán khi nhận hàng (COD) hoặc chuyển khoản ngân hàng.',
    sections: [
      { h: 'Thanh toán khi nhận hàng (COD)', p: 'Trả tiền mặt cho người giao khi nhận hàng. Bạn kiểm hàng trước khi thanh toán.' },
      { h: 'Chuyển khoản ngân hàng', p: 'Chỉ hiển thị khi cửa hàng đã cấu hình tài khoản nhận. Sau khi đặt, trang đơn hàng hiện số tiền, số tài khoản và nội dung chuyển khoản là mã đơn. Cửa hàng đối soát và xác nhận thủ công.' },
      { h: 'Thời hạn chuyển khoản', p: 'Đơn chuyển khoản chưa nhận được tiền trong thời hạn ghi trên trang đơn hàng sẽ tự động bị hủy. Chuyển khoản muộn vẫn được ghi nhận và hoàn lại theo quy trình hoàn tiền.' },
    ],
  },
  'dieu-khoan': {
    title: 'Điều khoản mua hàng',
    intro: 'Điều khoản áp dụng khi đặt hàng trên AgriMarket.',
    sections: [
      { h: 'Giá và lô hàng', p: 'Giá và tồn kho theo từng lô hàng đang bán. Lô cận hạn có thể được giảm giá; số tiền bạn thanh toán là giá sau giảm.' },
      { h: 'Phí giao hàng', p: 'Đồng giá 20.000₫ cho đơn có tiền hàng dưới 500.000₫ (tính sau giảm giá theo lô). Từ 500.000₫ tiền hàng, miễn phí giao.' },
      { h: 'Mã giảm giá', p: 'Mỗi chương trình có số lượt dùng giới hạn. Lượt đã dùng cho một đơn được tính là đã dùng, kể cả khi đơn bị hủy hoặc trả hàng; lượt đó không được hoàn lại.' },
      { h: 'Khu vực giao', p: 'Chỉ nhận đơn giao trong tỉnh Hưng Yên.' },
      { h: 'Hủy đơn', p: 'Bạn hủy được đơn khi đơn chưa xuất kho. Đơn đã xuất kho không hủy được; khi nhận hàng, hãy gửi khiếu nại hoặc yêu cầu đổi trả.' },
    ],
  },
  'khieu-nai': {
    title: 'Khiếu nại & hoàn tiền',
    intro: 'Báo vấn đề về sản phẩm, giao hàng hoặc thanh toán để được xử lý theo đúng lô hàng.',
    sections: [
      { h: 'Gửi khiếu nại', p: 'Mở đơn hàng trong Tài khoản, chọn Khiếu nại, mô tả vấn đề và đính kèm ảnh khi cần. Khiếu nại gắn với đơn và lô hàng bạn đã nhận.' },
      { h: 'Lô hàng bị thu hồi', p: 'Nếu lô hàng bạn đã nhận bị thu hồi, trang chủ và mục Tài khoản sẽ hiện cảnh báo kèm mã đơn. Mở đơn đó để xem hướng dẫn và gửi yêu cầu.' },
      { h: 'Hoàn tiền', p: 'Khoản hoàn tiền tính theo phần hàng trả về; phí giao chỉ được hoàn khi lỗi thuộc về cửa hàng. Khi có khoản hoàn đang chờ, nhập tài khoản nhận tiền trong chi tiết đơn hàng.' },
    ],
  },
  'lien-he': {
    title: 'Liên hệ',
    intro: 'Thông tin liên hệ chính thức của cửa hàng. Chỉ hiển thị các mục cửa hàng đã khai báo.',
    sections: [],
  },
}

export const POLICY_SLUGS = Object.keys(POLICIES)
