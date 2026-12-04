# 🌸 Đại Gia

App lập kế hoạch & theo dõi chi tiêu hàng tháng, chạy offline (PWA).

- Mở link GitHub Pages trên điện thoại → *Thêm vào màn hình chính*.
- Dữ liệu lưu trên máy và đồng bộ lên Supabase sau khi đăng nhập bằng email (mã OTP). Repo này chỉ chứa code, không chứa dữ liệu chi tiêu.
- Sao lưu / chuyển máy: tab Tổng quan → Dữ liệu → Sao lưu / Khôi phục.
- Bảo mật: CSP chặt (chỉ chạy script của app), chỉ kết nối tới Supabase của chính chủ app, noindex.
- Cập nhật code: tăng `VERSION` trong `sw.js`.
