# Kiến trúc CTZ

```text
Vercel Web App
  ├── Supabase Auth
  ├── Product + dossier administration
  ├── Brand/content settings
  └── Approval and publishing UI

Supabase
  ├── Storefront products/product_variants
  ├── CTZ dossiers, campaigns, jobs and append-only audit
  ├── Private ctz-media bucket
  ├── ctz_private.social_tokens (AES-GCM ciphertext)
  └── Edge Functions
      ├── ctz-products: create/update/archive/export/import
      ├── ctz-oauth: Facebook/TikTok/YouTube OAuth
      └── ctz-publish: platform publishing and retries
```

## Nguồn dữ liệu

- Thư mục sản phẩm là hồ sơ chuẩn.
- Web lưu thay đổi với `pending_export`.
- Export JSON chứa dossier version, manifest tài sản và checksum.
- Import đúng cùng version chuyển sang `synced`; version khác chuyển `conflict`.
- `conflict`, `pending_export`, R&D hoặc dossier chưa approved đều không được xuất bản.
- Media thật nằm trong private Storage; thư mục chỉ giữ manifest/path/checksum.

## Bảo mật

- Frontend chỉ nhận Supabase publishable key.
- OAuth callback chạy trong Edge Function; token không trả về trình duyệt.
- Token payload được AES-GCM bằng `CTZ_TOKEN_ENCRYPTION_KEY`, lưu trong schema riêng.
- Hàm đọc/ghi token chỉ cấp cho `service_role`.
- RLS phân quyền `admin`, `marketing`, `technical_legal`, `publisher`, `viewer`.
- Social metadata được frontend đọc; `token_secret_id` chỉ là opaque reference.
- Audit production được ghi phía máy chủ.

## Đăng bài

- Facebook: ảnh Page hoặc video Page.
- TikTok: Direct Post từ URL media; app chưa audit phải dùng phạm vi/quyền mà TikTok cho phép.
- YouTube: multipart upload, mặc định `unlisted` trong lần tích hợp đầu.
- Job khóa bởi `campaignId:campaignVersion:platform`.
- Lỗi một nền tảng không rollback nền tảng đã thành công.
- Chỉ job `failed` mới được retry và vẫn giữ idempotency key.
