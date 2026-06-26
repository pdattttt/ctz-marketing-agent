# Triển khai CTZ Production

## 1. Supabase

- Link thư mục này với project đang chạy storefront.
- Chạy migration `202606230001_ctz_marketing_platform.sql`.
- Chạy seed để tạo brand và template mặc định.
- Tạo user nội bộ, gán role trong `ctz_profiles`.
- Deploy `ctz-products`, `ctz-oauth`, `ctz-publish`.

Secrets bắt buộc:

```text
CTZ_APP_ORIGIN=https://ctz.example.com
CTZ_TOKEN_ENCRYPTION_KEY=<ít nhất 32 ký tự ngẫu nhiên>
CTZ_META_APP_ID=
CTZ_META_APP_SECRET=
CTZ_META_GRAPH_VERSION=<phiên bản Graph API được Meta app sử dụng>
CTZ_TIKTOK_CLIENT_KEY=
CTZ_TIKTOK_CLIENT_SECRET=
CTZ_GOOGLE_CLIENT_ID=
CTZ_GOOGLE_CLIENT_SECRET=
```

## 2. Vercel

Đặt:

```text
VITE_SUPABASE_URL=
VITE_SUPABASE_PUBLISHABLE_KEY=
VITE_SUPABASE_FUNCTIONS_URL=https://<project>.supabase.co/functions/v1
VITE_APP_URL=https://ctz.example.com
```

## 3. OAuth callback

```text
Facebook: https://<project>.supabase.co/functions/v1/ctz-oauth/facebook/callback
TikTok:   https://<project>.supabase.co/functions/v1/ctz-oauth/tiktok/callback
Google:   https://<project>.supabase.co/functions/v1/ctz-oauth/youtube/callback
```

Đăng ký chính xác các URL này trong developer console. Cấu hình domain ứng dụng, privacy
policy và terms URL trước khi gửi app review.

## 4. Kiểm thử trước production

1. Dùng tài khoản test/sandbox của từng nền tảng.
2. Kết nối OAuth và xác nhận CTZ chỉ hiển thị metadata, không token.
3. Upload ảnh/video thử vào `ctz-media`.
4. Tạo campaign từ dossier `approved + synced`.
5. Duyệt đủ hai lớp.
6. Đăng private/unlisted trước.
7. Kiểm tra provider post ID, audit và retry/idempotency.
8. Chỉ kết nối tài khoản production sau khi app review hoàn tất.
