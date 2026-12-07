# YoungZoneShop — Quản Lý Bán Hàng (Streetwear & Accessories)

Ứng dụng web quản lý bán hàng hoàn chỉnh cho **YoungZoneShop**, chạy trực tiếp trên **GitHub Pages**, PC và Điện thoại (PWA Ready).

## Tính năng chính
- **Firebase Realtime Database** (`https://web-ban-hang-4fd4e-default-rtdb.asia-southeast1.firebasedatabase.app/`) có **REST API fallback** tự động & bắt rõ lỗi phân quyền HTTP 401.
- **Đồng bộ 12 nhánh dữ liệu `youngzone_...`:** `youngzone_orders`, `youngzone_inventory`, `youngzone_posted_items`, `youngzone_posted_categories`, `youngzone_web_categories`, `youngzone_web_vouchers`, `youngzone_logs`, `youngzone_rmb_rate`, `youngzone_funds`, `youngzone_withdraws`, `youngzone_customers`, `youngzone_web_sidebar_config`.
- **Tự động cập nhật tỷ giá CNY → VND sát thanh toán Taobao** (kèm cấu hình phí % & phí cố định).
- **Công thức tài chính chuẩn xác:**
  - Tiền vốn nhập = `(Giá nhập + Ship nội địa TQ) × Tỷ giá`.
  - Tiền lãi = `Vốn × X% + 50.000đ` (ship VN cố định), làm tròn giá bán đến hàng chục.
  - Đơn cọc 100% ghi nhận lãi ngay; thống kê Doanh thu & Lãi 6 tháng theo **ngày tạo đơn ban đầu**.
  - Vốn góp (`youngzone_funds`), Vốn có sẵn & Số dư tài khoản chống cộng trùng.
- **Tạo / Sửa đơn 4 khối tối ưu PC & Mobile:** nhiều sản phẩm trong 1 đơn, mã vận đơn, 3 ảnh chứng từ (Ảnh cọc · Trước ship · Sau ship, hỗ trợ chọn máy / kéo thả / `Ctrl + V`), voucher, tin nhắn chốt đơn 1 chạm copy, Bill thanh toán giao hàng kèm logo & VietQR.
- **Kho hàng & Hàng đã đăng bán:** bộ nhiều ảnh (gallery + Lightbox), trích xuất link mua hàng gốc Taobao/1688/Pinduoduo.
- **Tab Link mua hàng, Tab Ảnh đơn hàng, Trung tâm Thông báo (PC & Mobile), Nhật ký hệ thống & Đổi Avatar tài khoản.**

## Cách triển khai lên GitHub Pages
1. Tạo repository mới trên GitHub và đẩy toàn bộ thư mục dự án lên nhánh `main` (file `.gitignore` đã tự loại bỏ thư mục `backup/` và `.agents/`).
2. Vào **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main` / `/ (root)` → Save**.
3. Sau ~1 phút, truy cập link `https://<username>.github.io/<repo>/`.

## Kiểm thử cục bộ
```bash
npm test
```
