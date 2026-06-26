create extension if not exists pgcrypto;

do $$ begin
  create type public.ctz_app_role as enum ('admin','marketing','technical_legal','publisher','viewer');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.ctz_product_mode as enum ('new_product','existing_product');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.ctz_dossier_status as enum ('draft','technical_reviewed','approved','expired','archived');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.ctz_sync_status as enum ('synced','pending_export','conflict');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.ctz_platform as enum ('facebook','tiktok','youtube');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.ctz_connection_status as enum ('disconnected','connected','expired','missing_permission','revoked','pending_review');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.ctz_publication_status as enum ('queued','processing','published','failed','cancelled');
exception when duplicate_object then null; end $$;

create table if not exists public.ctz_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  role public.ctz_app_role not null default 'viewer',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.ctz_create_profile_for_new_user()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.ctz_profiles(user_id, display_name, role)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)), 'viewer')
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists ctz_auth_user_created on auth.users;
create trigger ctz_auth_user_created
after insert on auth.users
for each row execute function public.ctz_create_profile_for_new_user();

insert into public.ctz_profiles(user_id, display_name, role)
select id, coalesce(raw_user_meta_data->>'full_name', split_part(email, '@', 1)), 'viewer'
from auth.users
on conflict (user_id) do nothing;

create table if not exists public.ctz_product_dossiers (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null unique references public.products(id) on delete restrict,
  mode public.ctz_product_mode not null,
  status public.ctz_dossier_status not null default 'draft',
  sync_status public.ctz_sync_status not null default 'pending_export',
  version integer not null default 1 check (version > 0),
  folder_version integer check (folder_version is null or folder_version > 0),
  folder_checksum text,
  audience jsonb not null default '[]'::jsonb,
  active_ingredients text not null default '',
  approved_claims jsonb not null default '[]'::jsonb,
  forbidden_claims jsonb not null default '[]'::jsonb,
  usage_instructions text not null default '',
  warnings jsonb not null default '[]'::jsonb,
  pre_harvest_interval text not null default '',
  hashtags jsonb not null default '[]'::jsonb,
  source_snapshot jsonb not null default '{}'::jsonb,
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  archived_at timestamptz,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    status <> 'approved' or
    (
      approved_by is not null and approved_at is not null and
      jsonb_array_length(approved_claims) > 0 and
      sync_status = 'synced'
    )
  )
);

create table if not exists public.ctz_product_assets (
  id uuid primary key default gen_random_uuid(),
  dossier_id uuid not null references public.ctz_product_dossiers(id) on delete cascade,
  asset_type text not null check (asset_type in ('packshot','logo','document','image','video','audio','manifest')),
  storage_bucket text not null default 'ctz-media',
  storage_path text not null,
  mime_type text,
  byte_size bigint check (byte_size is null or byte_size >= 0),
  checksum_sha256 text,
  metadata jsonb not null default '{}'::jsonb,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  unique (storage_bucket, storage_path)
);

create table if not exists public.ctz_brand_settings (
  id uuid primary key default gen_random_uuid(),
  name text not null unique default 'CTZ',
  logo_asset_id uuid references public.ctz_product_assets(id),
  colors jsonb not null default '{"primary":"#173f30","accent":"#c9ef74"}'::jsonb,
  tone_of_voice text not null default '',
  default_cta text not null default '',
  default_hashtags jsonb not null default '[]'::jsonb,
  mandatory_disclaimer text not null default '',
  version integer not null default 1 check (version > 0),
  active boolean not null default true,
  updated_by uuid default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ctz_content_templates (
  id uuid primary key default gen_random_uuid(),
  brand_setting_id uuid not null references public.ctz_brand_settings(id) on delete cascade,
  name text not null,
  platform public.ctz_platform,
  media_type text not null check (media_type in ('image','short_video')),
  aspect_ratio text not null,
  duration_seconds integer check (duration_seconds is null or duration_seconds between 1 and 180),
  template_config jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ctz_campaigns (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete restrict,
  dossier_id uuid not null references public.ctz_product_dossiers(id) on delete restrict,
  dossier_version integer not null,
  generation_mode public.ctz_product_mode not null,
  source_snapshot jsonb not null,
  title text not null,
  brief text not null default '',
  goal text not null default 'awareness',
  platforms jsonb not null default '[]'::jsonb,
  content_payload jsonb not null default '{}'::jsonb,
  compliance_result jsonb not null default '{}'::jsonb,
  status text not null default 'draft'
    check (status in ('draft','marketing_approved','ready','published','failed','archived')),
  version integer not null default 1 check (version > 0),
  marketing_approved_by uuid references auth.users(id),
  marketing_approved_at timestamptz,
  technical_approved_by uuid references auth.users(id),
  technical_approved_at timestamptz,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ctz_social_accounts (
  id uuid primary key default gen_random_uuid(),
  platform public.ctz_platform not null,
  external_account_id text not null,
  display_name text not null,
  account_type text not null,
  status public.ctz_connection_status not null default 'disconnected',
  granted_scopes jsonb not null default '[]'::jsonb,
  missing_scopes jsonb not null default '[]'::jsonb,
  token_expires_at timestamptz,
  provider_metadata jsonb not null default '{}'::jsonb,
  token_secret_id text,
  connected_by uuid default auth.uid() references auth.users(id),
  connected_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (platform, external_account_id)
);

create table if not exists public.ctz_oauth_states (
  state_hash text primary key,
  platform public.ctz_platform not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  redirect_to text not null,
  code_verifier text,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists public.ctz_publishing_jobs (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.ctz_campaigns(id) on delete restrict,
  campaign_version integer not null,
  social_account_id uuid not null references public.ctz_social_accounts(id) on delete restrict,
  platform public.ctz_platform not null,
  idempotency_key text not null unique,
  visibility text not null default 'public' check (visibility in ('private','unlisted','public')),
  status public.ctz_publication_status not null default 'queued',
  media_asset_ids jsonb not null default '[]'::jsonb,
  provider_post_id text,
  provider_url text,
  last_error_code text,
  last_error_message text,
  retry_count integer not null default 0,
  next_retry_at timestamptz,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz
);

create table if not exists public.ctz_publishing_attempts (
  id bigint generated always as identity primary key,
  job_id uuid not null references public.ctz_publishing_jobs(id) on delete cascade,
  attempt_number integer not null check (attempt_number > 0),
  request_summary jsonb not null default '{}'::jsonb,
  response_summary jsonb not null default '{}'::jsonb,
  succeeded boolean not null default false,
  error_code text,
  error_message text,
  created_at timestamptz not null default now(),
  unique (job_id, attempt_number)
);

create table if not exists public.ctz_audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id),
  action text not null,
  target_type text not null,
  target_id text,
  correlation_id uuid not null default gen_random_uuid(),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists ctz_dossiers_status_idx on public.ctz_product_dossiers(status, sync_status);
create index if not exists ctz_campaigns_product_idx on public.ctz_campaigns(product_id, created_at desc);
create index if not exists ctz_jobs_status_idx on public.ctz_publishing_jobs(status, next_retry_at, created_at);
create index if not exists ctz_audit_created_idx on public.ctz_audit_log(created_at desc);

create or replace function public.ctz_current_role()
returns public.ctz_app_role
language sql stable security definer
set search_path = public, pg_temp
as $$
  select role from public.ctz_profiles where user_id = auth.uid() and active limit 1;
$$;

create or replace function public.ctz_is_role(allowed public.ctz_app_role[])
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(public.ctz_current_role() = any(allowed), false);
$$;

create or replace function public.ctz_touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.ctz_protect_social_token_fields()
returns trigger language plpgsql as $$
begin
  if current_user not in ('postgres','service_role','supabase_admin') and
     new.token_secret_id is distinct from old.token_secret_id then
    raise exception 'Token secret metadata can only be changed by the server connector.';
  end if;
  return new;
end;
$$;

create or replace function public.ctz_archive_product(p_product_id uuid)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if not public.ctz_is_role(array['admin']::public.ctz_app_role[]) then
    raise exception 'Admin permission required.';
  end if;
  update public.products set published = false, updated_at = now() where id = p_product_id;
  update public.product_variants set active = false, updated_at = now() where product_id = p_product_id;
  update public.ctz_product_dossiers
    set status = 'archived', archived_at = now(), updated_at = now()
    where product_id = p_product_id;
  insert into public.ctz_audit_log(actor_id, action, target_type, target_id)
  values (auth.uid(), 'product.archived', 'product', p_product_id::text);
end;
$$;

create or replace function public.ctz_mark_dossier_synced(
  p_dossier_id uuid,
  p_folder_version integer,
  p_checksum text
)
returns public.ctz_product_dossiers
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare result public.ctz_product_dossiers;
begin
  if not public.ctz_is_role(array['admin','technical_legal']::public.ctz_app_role[]) then
    raise exception 'Insufficient permission.';
  end if;
  update public.ctz_product_dossiers
  set folder_version = p_folder_version,
      folder_checksum = p_checksum,
      sync_status = case when version = p_folder_version then 'synced' else 'conflict' end,
      updated_at = now()
  where id = p_dossier_id
  returning * into result;
  return result;
end;
$$;

create trigger ctz_profiles_touch before update on public.ctz_profiles
for each row execute function public.ctz_touch_updated_at();
create trigger ctz_dossiers_touch before update on public.ctz_product_dossiers
for each row execute function public.ctz_touch_updated_at();
create trigger ctz_brand_touch before update on public.ctz_brand_settings
for each row execute function public.ctz_touch_updated_at();
create trigger ctz_templates_touch before update on public.ctz_content_templates
for each row execute function public.ctz_touch_updated_at();
create trigger ctz_campaigns_touch before update on public.ctz_campaigns
for each row execute function public.ctz_touch_updated_at();
create trigger ctz_social_touch before update on public.ctz_social_accounts
for each row execute function public.ctz_touch_updated_at();
create trigger ctz_jobs_touch before update on public.ctz_publishing_jobs
for each row execute function public.ctz_touch_updated_at();
create trigger ctz_social_token_guard before update on public.ctz_social_accounts
for each row execute function public.ctz_protect_social_token_fields();

alter table public.ctz_profiles enable row level security;
alter table public.ctz_product_dossiers enable row level security;
alter table public.ctz_product_assets enable row level security;
alter table public.ctz_brand_settings enable row level security;
alter table public.ctz_content_templates enable row level security;
alter table public.ctz_campaigns enable row level security;
alter table public.ctz_social_accounts enable row level security;
alter table public.ctz_oauth_states enable row level security;
alter table public.ctz_publishing_jobs enable row level security;
alter table public.ctz_publishing_attempts enable row level security;
alter table public.ctz_audit_log enable row level security;

grant select on public.ctz_profiles, public.ctz_product_dossiers, public.ctz_product_assets,
  public.ctz_brand_settings, public.ctz_content_templates, public.ctz_campaigns,
  public.ctz_social_accounts, public.ctz_publishing_jobs, public.ctz_publishing_attempts,
  public.ctz_audit_log to authenticated;
grant insert, update on public.ctz_product_dossiers, public.ctz_product_assets,
  public.ctz_brand_settings, public.ctz_content_templates, public.ctz_campaigns,
  public.ctz_publishing_jobs to authenticated;
grant insert, update, delete on public.ctz_profiles to authenticated;

create policy "Users read own profile" on public.ctz_profiles
for select to authenticated using (user_id = auth.uid() or public.ctz_is_role(array['admin']::public.ctz_app_role[]));
create policy "Admins manage profiles" on public.ctz_profiles
for all to authenticated using (public.ctz_is_role(array['admin']::public.ctz_app_role[]))
with check (public.ctz_is_role(array['admin']::public.ctz_app_role[]));

grant select on public.products, public.product_variants, public.categories to authenticated;
grant insert, update on public.products, public.product_variants to authenticated;
create policy "CTZ staff read all products" on public.products
for select to authenticated using (public.ctz_current_role() is not null);
create policy "CTZ admins create products" on public.products
for insert to authenticated with check (public.ctz_is_role(array['admin']::public.ctz_app_role[]));
create policy "CTZ admins update products" on public.products
for update to authenticated using (public.ctz_is_role(array['admin']::public.ctz_app_role[]))
with check (public.ctz_is_role(array['admin']::public.ctz_app_role[]));
create policy "CTZ staff read all variants" on public.product_variants
for select to authenticated using (public.ctz_current_role() is not null);
create policy "CTZ admins create variants" on public.product_variants
for insert to authenticated with check (public.ctz_is_role(array['admin']::public.ctz_app_role[]));
create policy "CTZ admins update variants" on public.product_variants
for update to authenticated using (public.ctz_is_role(array['admin']::public.ctz_app_role[]))
with check (public.ctz_is_role(array['admin']::public.ctz_app_role[]));
create policy "CTZ staff read all categories" on public.categories
for select to authenticated using (public.ctz_current_role() is not null);

create policy "CTZ staff read dossiers" on public.ctz_product_dossiers
for select to authenticated using (public.ctz_current_role() is not null);
create policy "Admins manage dossiers" on public.ctz_product_dossiers
for insert to authenticated with check (public.ctz_is_role(array['admin']::public.ctz_app_role[]));
create policy "Admins and technical update dossiers" on public.ctz_product_dossiers
for update to authenticated using (public.ctz_is_role(array['admin','technical_legal']::public.ctz_app_role[]))
with check (public.ctz_is_role(array['admin','technical_legal']::public.ctz_app_role[]));

create policy "CTZ staff read assets" on public.ctz_product_assets
for select to authenticated using (public.ctz_current_role() is not null);
create policy "CTZ editors manage assets" on public.ctz_product_assets
for all to authenticated using (public.ctz_is_role(array['admin','marketing','technical_legal']::public.ctz_app_role[]))
with check (public.ctz_is_role(array['admin','marketing','technical_legal']::public.ctz_app_role[]));

create policy "CTZ staff read brand" on public.ctz_brand_settings
for select to authenticated using (public.ctz_current_role() is not null);
create policy "Admins manage brand" on public.ctz_brand_settings
for all to authenticated using (public.ctz_is_role(array['admin']::public.ctz_app_role[]))
with check (public.ctz_is_role(array['admin']::public.ctz_app_role[]));
create policy "CTZ staff read templates" on public.ctz_content_templates
for select to authenticated using (public.ctz_current_role() is not null);
create policy "Admins and marketing manage templates" on public.ctz_content_templates
for all to authenticated using (public.ctz_is_role(array['admin','marketing']::public.ctz_app_role[]))
with check (public.ctz_is_role(array['admin','marketing']::public.ctz_app_role[]));

create policy "CTZ staff read campaigns" on public.ctz_campaigns
for select to authenticated using (public.ctz_current_role() is not null);
create policy "Marketing creates campaigns" on public.ctz_campaigns
for insert to authenticated with check (public.ctz_is_role(array['admin','marketing']::public.ctz_app_role[]));
create policy "Workflow roles update campaigns" on public.ctz_campaigns
for update to authenticated using (public.ctz_is_role(array['admin','marketing','technical_legal']::public.ctz_app_role[]))
with check (public.ctz_is_role(array['admin','marketing','technical_legal']::public.ctz_app_role[]));

create policy "CTZ staff read social metadata" on public.ctz_social_accounts
for select to authenticated using (public.ctz_current_role() is not null);
create policy "Admins manage social metadata" on public.ctz_social_accounts
for delete to authenticated using (public.ctz_is_role(array['admin']::public.ctz_app_role[]));
create policy "Users read own oauth states" on public.ctz_oauth_states
for select to authenticated using (user_id = auth.uid());

create policy "CTZ staff read jobs" on public.ctz_publishing_jobs
for select to authenticated using (public.ctz_current_role() is not null);
create policy "Publishers create jobs" on public.ctz_publishing_jobs
for insert to authenticated with check (public.ctz_is_role(array['admin','publisher']::public.ctz_app_role[]));
create policy "Publishers update jobs" on public.ctz_publishing_jobs
for update to authenticated using (public.ctz_is_role(array['admin','publisher']::public.ctz_app_role[]))
with check (public.ctz_is_role(array['admin','publisher']::public.ctz_app_role[]));
create policy "CTZ staff read attempts" on public.ctz_publishing_attempts
for select to authenticated using (public.ctz_current_role() is not null);
create policy "CTZ staff read audit" on public.ctz_audit_log
for select to authenticated using (public.ctz_current_role() is not null);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'ctz-media', 'ctz-media', false, 209715200,
  array['image/jpeg','image/png','image/webp','video/mp4','video/webm','audio/mpeg','application/pdf','application/json']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "CTZ staff read media" on storage.objects
for select to authenticated using (
  bucket_id = 'ctz-media' and public.ctz_current_role() is not null
);
create policy "CTZ editors upload media" on storage.objects
for insert to authenticated with check (
  bucket_id = 'ctz-media' and
  public.ctz_is_role(array['admin','marketing','technical_legal']::public.ctz_app_role[])
);
create policy "CTZ editors update media" on storage.objects
for update to authenticated using (
  bucket_id = 'ctz-media' and
  public.ctz_is_role(array['admin','marketing','technical_legal']::public.ctz_app_role[])
);

revoke all on public.ctz_social_accounts from anon;
revoke all on public.ctz_oauth_states from anon, authenticated;
revoke all on public.ctz_publishing_jobs from anon;
revoke all on public.ctz_publishing_attempts from anon;
revoke all on public.ctz_audit_log from anon;
revoke all on function public.ctz_archive_product(uuid) from public;
revoke all on function public.ctz_mark_dossier_synced(uuid,integer,text) from public;
grant execute on function public.ctz_archive_product(uuid) to authenticated;
grant execute on function public.ctz_mark_dossier_synced(uuid,integer,text) to authenticated;

comment on column public.ctz_social_accounts.token_secret_id is
  'Opaque server-only reference to encrypted token material. Never expose raw access or refresh tokens.';

create schema if not exists ctz_private;
revoke all on schema ctz_private from public, anon, authenticated;

create table if not exists ctz_private.social_tokens (
  id uuid primary key default gen_random_uuid(),
  social_account_id uuid not null unique references public.ctz_social_accounts(id) on delete cascade,
  encrypted_payload text not null,
  encryption_version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

revoke all on ctz_private.social_tokens from public, anon, authenticated;

create or replace function public.ctz_store_social_token(p_social_account_id uuid, p_encrypted_payload text)
returns uuid
language plpgsql security definer
set search_path = public, ctz_private, pg_temp
as $$
declare token_id uuid;
begin
  insert into ctz_private.social_tokens(social_account_id, encrypted_payload, updated_at)
  values (p_social_account_id, p_encrypted_payload, now())
  on conflict (social_account_id) do update
    set encrypted_payload = excluded.encrypted_payload, updated_at = now()
  returning id into token_id;
  return token_id;
end;
$$;

create or replace function public.ctz_read_social_token(p_social_account_id uuid)
returns text
language sql stable security definer
set search_path = public, ctz_private, pg_temp
as $$
  select encrypted_payload from ctz_private.social_tokens where social_account_id = p_social_account_id;
$$;

create or replace function public.ctz_delete_social_token(p_social_account_id uuid)
returns void
language sql volatile security definer
set search_path = public, ctz_private, pg_temp
as $$
  delete from ctz_private.social_tokens where social_account_id = p_social_account_id;
$$;

revoke all on function public.ctz_store_social_token(uuid,text) from public, anon, authenticated;
revoke all on function public.ctz_read_social_token(uuid) from public, anon, authenticated;
revoke all on function public.ctz_delete_social_token(uuid) from public, anon, authenticated;
grant execute on function public.ctz_store_social_token(uuid,text) to service_role;
grant execute on function public.ctz_read_social_token(uuid) to service_role;
grant execute on function public.ctz_delete_social_token(uuid) to service_role;
