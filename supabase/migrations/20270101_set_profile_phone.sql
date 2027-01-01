create unique index if not exists samir_profiles_phone_key on public.samir_profiles (phone) where phone is not null;
create or replace function public.set_profile_phone(p_phone text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_norm text;
  v_uid uuid := auth.uid();
  v_other uuid;
begin
  if v_uid is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  v_norm := public.tg_norm_phone(p_phone);
  if v_norm is null or length(v_norm) < 8 then raise exception 'phone_invalid' using errcode = '22023'; end if;
  select user_id into v_other from public.samir_profiles where phone = v_norm and user_id <> v_uid limit 1;
  if v_other is not null then raise exception 'phone_taken' using errcode = '23505'; end if;
  update public.samir_profiles set phone = v_norm, updated_at = now() where user_id = v_uid;
  return v_norm;
end $$;
revoke all on function public.set_profile_phone(text) from public;
grant execute on function public.set_profile_phone(text) to authenticated;
