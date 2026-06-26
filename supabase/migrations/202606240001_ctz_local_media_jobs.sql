alter table public.ctz_product_assets
  add column if not exists product_id uuid references public.products(id) on delete restrict,
  add column if not exists campaign_id uuid references public.ctz_campaigns(id) on delete set null,
  add column if not exists media_type text check (media_type in ('image','carousel','video')),
  add column if not exists platform public.ctz_platform,
  add column if not exists media_set_id uuid,
  add column if not exists status text not null default 'ready' check (status in ('queued','rendering','ready','failed')),
  add column if not exists render_config jsonb not null default '{}'::jsonb;

create index if not exists ctz_assets_campaign_idx on public.ctz_product_assets(campaign_id, status, media_type);
create index if not exists ctz_assets_media_set_idx on public.ctz_product_assets(media_set_id);

alter table public.ctz_campaigns
  add column if not exists media_asset_ids jsonb not null default '[]'::jsonb;

update storage.buckets
set allowed_mime_types = array['image/jpeg','image/png','image/webp','video/mp4','video/webm','audio/mpeg','application/pdf','application/json']
where id = 'ctz-media';
