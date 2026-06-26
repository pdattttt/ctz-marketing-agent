# CTZ Marketing Agent

CTZ là demo nội bộ local-first cho phòng marketing: quản lý hồ sơ sản phẩm, tạo content bằng AI, duyệt 2 lớp và chuẩn bị đăng thật lên nền tảng xã hội.

## Chạy local

Yêu cầu: Docker Desktop đang chạy.

```powershell
npm.cmd install
npm.cmd run local:setup
npm.cmd run dev:local
```

Địa chỉ local:

- Website CTZ: `http://127.0.0.1:4174`
- Supabase Studio: `http://127.0.0.1:54323`
- Supabase API/Auth/Storage: `http://127.0.0.1:54321`
- PostgreSQL: `127.0.0.1:54322`
- Local media service: `http://127.0.0.1:4175/health`

Tài khoản demo: `admin@ctz.local` / `CtzLocal123!`.

## Local media và AI image

Content Studio có 2 luồng chính:

- Tạo ảnh: dùng OpenAI qua Edge Function để tạo copy, tiêu đề, hashtag và một hoặc nhiều ảnh AI thật. Nếu thiếu key hoặc API lỗi, CTZ báo lỗi rõ và không render template thay thế.
- Tạo video: template local đã được gỡ bỏ. Luồng video cần provider/API AI video server-side trước khi tạo media video thật.

Media được upload vào Supabase Storage bucket `ctz-media` và gắn với campaign. YouTube publishing yêu cầu campaign đã duyệt đủ 2 lớp và có video asset trạng thái `ready`.

## Key local server-only

`npm run local:setup` tạo `.env.local` cho frontend và `.env.local.server` cho Edge Functions. Chỉ nhập key thật vào `.env.local.server`.

Các key YouTube cần bổ sung sau:

```text
CTZ_GOOGLE_CLIENT_ID=
CTZ_GOOGLE_CLIENT_SECRET=
CTZ_TOKEN_ENCRYPTION_KEY=
```

Các key AI image cần bổ sung nếu muốn tạo ảnh AI thật:

```text
OPENAI_API_KEY=
CTZ_COPY_MODEL=gpt-4.1-mini
CTZ_IMAGE_MODEL=gpt-image-2
CTZ_IMAGE_SIZE=1024x1536
CTZ_IMAGE_QUALITY=medium
CTZ_IMAGE_FORMAT=png
```

Sau khi sửa `.env.local.server`, dừng terminal đang chạy và chạy lại:

```powershell
npm.cmd run dev:local
```

Callback YouTube local:

```text
http://127.0.0.1:54321/functions/v1/ctz-oauth/youtube/callback
```

TikTok/Facebook connector vẫn được giữ trong code nhưng không phải luồng nghiệm thu chính của local demo.

## Kiểm tra

```powershell
npm.cmd run check
```

## Ghi chú public/cloud

Vercel/Supabase Cloud/app review production chưa thuộc đường chạy chính của demo hiện tại. Khi cần public, xem thêm tài liệu trong `docs/`.

Staging demo tren Vercel Free + Supabase Cloud: xem `docs/VERCEL-FREE-STAGING.md`.
