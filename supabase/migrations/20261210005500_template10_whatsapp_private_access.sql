alter table public.client_module_permissions
  add column show_template10 boolean not null default false;

insert into public.client_module_permissions (user_id, show_template10)
select id, true
from auth.users
where lower(email) = 'goldencajeros@gmail.com'
on conflict (user_id) do update set show_template10 = excluded.show_template10;

create policy "Administrators read client module permissions"
on public.client_module_permissions for select to authenticated
using (exists (
  select 1 from public.profiles where id = (select auth.uid()) and role = 'admin'
));

-- The public formatter takes Template 10 from config.template. These checks
-- also reserve its canonical layout values in the published snapshot.
create policy "Template 10 permission on landing insert"
on public.landings as restrictive for insert to authenticated
with check (
  (coalesce(config ->> 'template', '') <> 'template10'
    and coalesce(landing_config #> '{layout,template}' not in ('10'::jsonb, '"10"'::jsonb), true))
  or exists (
    select 1 from public.client_module_permissions permission
    where permission.user_id = landings.user_id and permission.show_template10
  )
);

create policy "Template 10 permission on landing update"
on public.landings as restrictive for update to authenticated
using (true)
with check (
  (coalesce(config ->> 'template', '') <> 'template10'
    and coalesce(landing_config #> '{layout,template}' not in ('10'::jsonb, '"10"'::jsonb), true))
  or exists (
    select 1 from public.client_module_permissions permission
    where permission.user_id = landings.user_id and permission.show_template10
  )
);

notify pgrst, 'reload schema';
