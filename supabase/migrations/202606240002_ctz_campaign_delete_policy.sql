grant delete on public.ctz_campaigns to authenticated;

drop policy if exists "Admins and marketing delete unpublished campaigns" on public.ctz_campaigns;
create policy "Admins and marketing delete unpublished campaigns" on public.ctz_campaigns
for delete to authenticated using (
  public.ctz_is_role(array['admin','marketing']::public.ctz_app_role[]) and
  status <> 'published'
);
