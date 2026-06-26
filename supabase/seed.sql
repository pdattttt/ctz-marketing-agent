-- Local-only account. Change/remove before any public deployment.
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at, confirmation_token, recovery_token,
  email_change_token_new, email_change
)
values (
  '00000000-0000-0000-0000-000000000000',
  '50000000-0000-0000-0000-000000000001',
  'authenticated', 'authenticated', 'admin@ctz.local',
  crypt('CtzLocal123!', gen_salt('bf')),
  now(), '{"provider":"email","providers":["email"]}', '{"full_name":"CTZ Local Admin"}',
  now(), now(), '', '', '', ''
)
on conflict (id) do update set
  encrypted_password = excluded.encrypted_password,
  email_confirmed_at = excluded.email_confirmed_at,
  updated_at = now();

insert into auth.identities (
  id, user_id, provider_id, identity_data, provider,
  last_sign_in_at, created_at, updated_at
)
values (
  '50000000-0000-0000-0000-000000000001',
  '50000000-0000-0000-0000-000000000001',
  'admin@ctz.local',
  '{"sub":"50000000-0000-0000-0000-000000000001","email":"admin@ctz.local","email_verified":true}',
  'email', now(), now(), now()
)
on conflict (provider_id, provider) do nothing;

insert into public.ctz_profiles(user_id, display_name, role, active)
values ('50000000-0000-0000-0000-000000000001', 'CTZ Local Admin', 'admin', true)
on conflict (user_id) do update set
  display_name = excluded.display_name,
  role = excluded.role,
  active = excluded.active,
  updated_at = now();

insert into public.categories(id, slug, name, sort_order, published)
values
  ('10000000-0000-0000-0000-000000000003', 'dinh-duong-re-dat', 'Dinh dưỡng rễ & đất', 1, true),
  ('10000000-0000-0000-0000-000000000004', 'phuc-hoi-cay-trong', 'Phục hồi cây trồng', 2, true),
  ('10000000-0000-0000-0000-000000000005', 'dinh-duong-vi-luong', 'Dinh dưỡng vi lượng', 3, true),
  ('10000000-0000-0000-0000-000000000006', 'mau-thu', 'Mẫu thử R&D', 4, true)
on conflict (id) do update set name = excluded.name, published = true;

insert into public.products(
  id, category_id, slug, name, short_description, usage_summary, safety_summary,
  content_status, image_url, badge, color_start, color_end, published, sort_order
)
values
  (
    '20000000-0000-0000-0000-000000000005',
    '10000000-0000-0000-0000-000000000003',
    'ct-root-prime', 'CT Root Prime',
    'Dòng dinh dưỡng định hướng hỗ trợ chương trình chăm sóc bộ rễ.',
    'Sử dụng đúng hướng dẫn trên nhãn và tài liệu kỹ thuật đã được phê duyệt.',
    'Đọc kỹ nhãn; dùng đúng liều lượng và trang bị bảo hộ phù hợp.',
    'approved', '/assets/products/ct-root-prime.png', null, '#315c45', '#9abf70', true, 1
  ),
  (
    '20000000-0000-0000-0000-000000000006',
    '10000000-0000-0000-0000-000000000004',
    'ct-revive-amino', 'CT Revive Amino',
    'Dòng amino dùng trong nội dung chăm sóc dinh dưỡng cây trồng có kiểm duyệt.',
    'Tuân thủ liều lượng, thời điểm và phương pháp sử dụng ghi trên nhãn.',
    'Không tự ý phối trộn; tham khảo cán bộ kỹ thuật khi cần.',
    'approved', '/assets/products/ct-revive-amino.png', null, '#184c3b', '#c68c35', true, 2
  ),
  (
    '20000000-0000-0000-0000-000000000007',
    '10000000-0000-0000-0000-000000000005',
    'ct-green-shield', 'CT Green Shield',
    'Sản phẩm dùng trong quy trình chăm sóc cây trồng theo hướng dẫn kỹ thuật.',
    'Chỉ sử dụng cho đối tượng và phạm vi ghi trên nhãn đã phê duyệt.',
    'Bảo quản xa trẻ em, thực phẩm và nguồn nước.',
    'approved', '/assets/products/ct-green-shield.png', null, '#153f32', '#5c9f68', true, 3
  ),
  (
    '20000000-0000-0000-0000-000000000008',
    '10000000-0000-0000-0000-000000000006',
    'ct-draft-lab', 'Sản phẩm R&D — Chưa duyệt',
    'Hồ sơ thử nghiệm phục vụ phát triển concept nội bộ.', '', 'Không dùng cho truyền thông bên ngoài.',
    'draft', null, 'SẢN PHẨM ĐANG PHÁT TRIỂN', '#4b5058', '#8b929d', false, 4
  )
on conflict (id) do update set
  name = excluded.name,
  short_description = excluded.short_description,
  usage_summary = excluded.usage_summary,
  safety_summary = excluded.safety_summary,
  content_status = excluded.content_status,
  image_url = excluded.image_url,
  published = excluded.published;

insert into public.product_variants(id, product_id, sku, unit_name, unit_size, price, active)
values
  ('30000000-0000-0000-0000-000000000005', '20000000-0000-0000-0000-000000000005', 'CT-RP-001', 'Can', '5 lít', 0, true),
  ('30000000-0000-0000-0000-000000000006', '20000000-0000-0000-0000-000000000006', 'CT-RA-002', 'Chai', '500 ml', 0, true),
  ('30000000-0000-0000-0000-000000000007', '20000000-0000-0000-0000-000000000007', 'CT-GS-003', 'Chai', '500 ml', 0, true),
  ('30000000-0000-0000-0000-000000000008', '20000000-0000-0000-0000-000000000008', 'CT-DRAFT-004', 'Mẫu', 'R&D', 0, false)
on conflict (id) do update set sku = excluded.sku, active = excluded.active;

insert into public.ctz_product_dossiers(
  id, product_id, mode, status, sync_status, version, folder_version, folder_checksum,
  audience, active_ingredients, approved_claims, forbidden_claims,
  usage_instructions, warnings, pre_harvest_interval, hashtags,
  approved_by, approved_at, created_by
)
values
  (
    '60000000-0000-0000-0000-000000000005',
    '20000000-0000-0000-0000-000000000005',
    'existing_product', 'approved', 'synced', 1, 1, 'local-seed-root-prime',
    '["Nhà vườn","Đại lý vật tư nông nghiệp"]', 'Dữ liệu local minh họa',
    '["Hỗ trợ bộ rễ trong chương trình chăm sóc cây trồng","Dạng can thuận tiện cho bảo quản và sử dụng"]',
    '["cam kết 100%","an toàn tuyệt đối","tốt nhất thị trường"]',
    'Sử dụng đúng hướng dẫn trên nhãn và tài liệu kỹ thuật đã được phê duyệt.',
    '["Đọc kỹ nhãn; dùng đúng liều lượng và trang bị bảo hộ phù hợp."]',
    'Theo nhãn được phê duyệt', '["#ChamSocBoRe","#CTRootPrime"]',
    '50000000-0000-0000-0000-000000000001', now(),
    '50000000-0000-0000-0000-000000000001'
  ),
  (
    '60000000-0000-0000-0000-000000000006',
    '20000000-0000-0000-0000-000000000006',
    'existing_product', 'approved', 'synced', 1, 1, 'local-seed-revive-amino',
    '["Nhà vườn","Hợp tác xã"]', 'Dữ liệu local minh họa',
    '["Bổ sung vào quy trình chăm sóc dinh dưỡng cây trồng","Phù hợp cho nội dung hướng dẫn có kiểm duyệt"]',
    '["hồi phục tức thì","cam kết năng suất","không cần bảo hộ"]',
    'Tuân thủ liều lượng, thời điểm và phương pháp sử dụng ghi trên nhãn.',
    '["Không tự ý phối trộn; tham khảo cán bộ kỹ thuật khi cần."]',
    'Theo nhãn được phê duyệt', '["#DinhDuongLa","#CTRevive"]',
    '50000000-0000-0000-0000-000000000001', now(),
    '50000000-0000-0000-0000-000000000001'
  ),
  (
    '60000000-0000-0000-0000-000000000007',
    '20000000-0000-0000-0000-000000000007',
    'existing_product', 'approved', 'synced', 1, 1, 'local-seed-green-shield',
    '["Đại lý","Nhà vườn chuyên nghiệp"]', 'Dữ liệu local minh họa',
    '["Sản phẩm dùng trong quy trình chăm sóc cây trồng theo hướng dẫn kỹ thuật","Bao bì có thông tin hướng dẫn sử dụng"]',
    '["diệt sạch","hiệu quả vĩnh viễn","không độc"]',
    'Chỉ sử dụng cho đối tượng và phạm vi ghi trên nhãn đã phê duyệt.',
    '["Bảo quản xa trẻ em, thực phẩm và nguồn nước."]',
    'Theo nhãn được phê duyệt', '["#ChamSocCayTrong","#CTGreenShield"]',
    '50000000-0000-0000-0000-000000000001', now(),
    '50000000-0000-0000-0000-000000000001'
  ),
  (
    '60000000-0000-0000-0000-000000000008',
    '20000000-0000-0000-0000-000000000008',
    'new_product', 'draft', 'synced', 1, 1, 'local-seed-rnd',
    '[]', '', '[]', '["quảng bá","đặt mua"]', '',
    '["Không dùng cho truyền thông bên ngoài."]', '', '[]',
    null, null, '50000000-0000-0000-0000-000000000001'
  )
on conflict (id) do update set
  status = excluded.status,
  sync_status = excluded.sync_status,
  approved_claims = excluded.approved_claims,
  warnings = excluded.warnings;

insert into public.ctz_brand_settings(
  id, name, colors, tone_of_voice, default_cta, default_hashtags, mandatory_disclaimer, updated_by
)
values (
  '40000000-0000-0000-0000-000000000001',
  'CTZ',
  '{"primary":"#173f30","accent":"#c9ef74","background":"#f3f5f1"}',
  'Rõ ràng, gần gũi, có căn cứ kỹ thuật; không phóng đại công dụng.',
  'Liên hệ đội ngũ CTZ để được tư vấn theo nhu cầu thực tế.',
  '["#CTZ","#NongNghiep"]',
  'Đọc kỹ nhãn và hướng dẫn đã được phê duyệt trước khi sử dụng.',
  '50000000-0000-0000-0000-000000000001'
)
on conflict (name) do update set updated_at = now();

insert into public.ctz_content_templates(
  brand_setting_id, name, platform, media_type, aspect_ratio, duration_seconds, template_config, created_by
)
select
  '40000000-0000-0000-0000-000000000001',
  'Video dọc sản phẩm 30 giây',
  platform,
  'short_video',
  '9:16',
  30,
  '{"scenes":["hook","packshot","approved_claim","usage","warning","cta"]}'::jsonb,
  '50000000-0000-0000-0000-000000000001'
from unnest(array['facebook','tiktok','youtube']::public.ctz_platform[]) platform
where not exists (
  select 1 from public.ctz_content_templates
  where name = 'Video dọc sản phẩm 30 giây' and ctz_content_templates.platform = platform
);
