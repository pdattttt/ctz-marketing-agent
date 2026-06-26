create extension if not exists pgcrypto;

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text,
  sort_order integer not null default 0,
  published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories(id),
  slug text not null unique,
  name text not null,
  short_description text not null default '',
  usage_summary text not null default '',
  safety_summary text not null default '',
  content_status text not null default 'draft'
    check (content_status in ('placeholder', 'draft', 'review', 'approved')),
  image_url text,
  badge text,
  color_start text not null default '#559563',
  color_end text not null default '#164b31',
  published boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  sku text not null unique,
  unit_name text not null,
  unit_size text not null,
  price numeric(14,2) not null default 0 check (price >= 0),
  compare_at_price numeric(14,2),
  min_order_quantity integer not null default 1,
  max_order_quantity integer not null default 99,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;

revoke all on public.categories, public.products, public.product_variants from anon, authenticated;
