-- PR 4: is_admin() reads the role from the user's record, not from the token.
--
-- Before: is_admin() read app_metadata.role from the sign-in token (JWT). A
-- token stays valid until it expires (jwt_expiry, 1 hour), so someone whose
-- admin role was removed kept admin rights in the database for up to an hour.
-- Now: it reads auth.users.raw_app_meta_data for the signed-in user, so a
-- removed role stops working on the very next request, and a granted role
-- starts working at once.
--
-- security definer: signed-in users cannot read auth.users themselves. The
-- function returns only true or false for the caller's own id, nothing else.

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select u.raw_app_meta_data ->> 'role' = 'admin'
     from auth.users u
     where u.id = (select auth.uid())),
    false
  )
$$;

revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
