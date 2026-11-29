-- Fills in a new profile's birth year from the birthdate the app sends to
-- Cognito at sign-up (it arrives as a claim in the ID token). The nutrition
-- targets use it. A birth year the user already set is never overwritten.

create or replace function public.ensure_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  birthdate text := auth.jwt() ->> 'birthdate';
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  insert into auth.users (id, email)
    values (uid, auth.jwt() ->> 'email')
    on conflict (id) do update set email = excluded.email;
  if birthdate ~ '^\d{4}-\d{2}-\d{2}$' then
    update public.profiles
      set birth_year = left(birthdate, 4)::smallint
      where id = uid and birth_year is null;
  end if;
end;
$$;

revoke execute on function public.ensure_my_account() from public, anon;
grant execute on function public.ensure_my_account() to authenticated;
