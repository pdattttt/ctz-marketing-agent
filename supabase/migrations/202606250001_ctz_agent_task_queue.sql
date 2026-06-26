create table if not exists public.ctz_agent_tasks (
  id uuid primary key default gen_random_uuid(),
  workflow text not null,
  title text not null,
  status text not null default 'queued'
    check (status in ('queued','running','waiting_boss','completed','failed','cancelled')),
  current_step_id text,
  input jsonb not null default '{}'::jsonb,
  output jsonb,
  error text,
  campaign_id uuid references public.ctz_campaigns(id) on delete set null,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ctz_agent_task_steps (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.ctz_agent_tasks(id) on delete cascade,
  step_id text not null,
  agent_name text not null,
  label text not null,
  status text not null default 'pending'
    check (status in ('pending','running','waiting_boss','completed','failed','cancelled')),
  message text not null default '',
  sort_order integer not null default 0,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (task_id, step_id)
);

create index if not exists ctz_agent_tasks_status_idx on public.ctz_agent_tasks(status, updated_at desc);
create index if not exists ctz_agent_tasks_campaign_idx on public.ctz_agent_tasks(campaign_id, updated_at desc);
create index if not exists ctz_agent_steps_task_idx on public.ctz_agent_task_steps(task_id, sort_order);

drop trigger if exists ctz_agent_tasks_touch on public.ctz_agent_tasks;
drop trigger if exists ctz_agent_steps_touch on public.ctz_agent_task_steps;
create trigger ctz_agent_tasks_touch before update on public.ctz_agent_tasks
for each row execute function public.ctz_touch_updated_at();
create trigger ctz_agent_steps_touch before update on public.ctz_agent_task_steps
for each row execute function public.ctz_touch_updated_at();

alter table public.ctz_agent_tasks enable row level security;
alter table public.ctz_agent_task_steps enable row level security;

grant select, insert, update on public.ctz_agent_tasks to authenticated;
grant select, insert, update on public.ctz_agent_task_steps to authenticated;
grant select, insert, update on public.ctz_agent_tasks to service_role;
grant select, insert, update on public.ctz_agent_task_steps to service_role;
grant select on public.products, public.product_variants, public.ctz_product_dossiers,
  public.ctz_brand_settings to service_role;
grant select, insert, update on public.ctz_campaigns to service_role;
grant select, insert, update on public.ctz_product_assets to service_role;

drop policy if exists "CTZ staff read agent tasks" on public.ctz_agent_tasks;
drop policy if exists "Workflow roles create agent tasks" on public.ctz_agent_tasks;
drop policy if exists "Workflow roles update agent tasks" on public.ctz_agent_tasks;
drop policy if exists "CTZ staff read agent task steps" on public.ctz_agent_task_steps;
drop policy if exists "Workflow roles create agent task steps" on public.ctz_agent_task_steps;
drop policy if exists "Workflow roles update agent task steps" on public.ctz_agent_task_steps;

create policy "CTZ staff read agent tasks" on public.ctz_agent_tasks
for select to authenticated using (public.ctz_current_role() is not null);
create policy "Workflow roles create agent tasks" on public.ctz_agent_tasks
for insert to authenticated with check (public.ctz_is_role(array['admin','marketing','technical_legal']::public.ctz_app_role[]));
create policy "Workflow roles update agent tasks" on public.ctz_agent_tasks
for update to authenticated using (public.ctz_is_role(array['admin','marketing','technical_legal']::public.ctz_app_role[]))
with check (public.ctz_is_role(array['admin','marketing','technical_legal']::public.ctz_app_role[]));

create policy "CTZ staff read agent task steps" on public.ctz_agent_task_steps
for select to authenticated using (public.ctz_current_role() is not null);
create policy "Workflow roles create agent task steps" on public.ctz_agent_task_steps
for insert to authenticated with check (
  public.ctz_is_role(array['admin','marketing','technical_legal']::public.ctz_app_role[]) and
  exists (select 1 from public.ctz_agent_tasks t where t.id = task_id)
);
create policy "Workflow roles update agent task steps" on public.ctz_agent_task_steps
for update to authenticated using (public.ctz_is_role(array['admin','marketing','technical_legal']::public.ctz_app_role[]))
with check (public.ctz_is_role(array['admin','marketing','technical_legal']::public.ctz_app_role[]));
