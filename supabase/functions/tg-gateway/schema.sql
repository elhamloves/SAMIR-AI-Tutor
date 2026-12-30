-- Telegram as the gateway: a code the app can mint, the link state it can read back,
-- a log of what the new sender sent, and the candidate query it runs on.

create table if not exists public.tg_gateway_log (
  chat_id    text not null,
  user_id    uuid not null,
  local_date date not null,
  kind       text not null default 'plan',
  ok         boolean not null default false,
  error      text,
  title      text,
  sent_at    timestamptz not null default now(),
  primary key (chat_id, local_date)
);
alter table public.tg_gateway_log enable row level security;

create or replace function public.tg_make_code()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  uid uuid := auth.uid();
  v_code text;
  i int;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'signed_out'); end if;
  for i in 1..12 loop
    v_code := lpad((floor(random() * 900000) + 100000)::int::text, 6, '0');
    exit when not exists (
      select 1 from tg_link_codes
       where code = v_code and used_at is null and expires_at > now()
    );
  end loop;
  insert into tg_link_codes(code, user_id, relation) values (v_code, uid, 'self');
  return jsonb_build_object(
    'ok', true,
    'code', v_code,
    'bot', coalesce((select value from app_config where key = 'tg_bot_username'), ''),
    'expires_in_minutes', 15
  );
end $function$;

create or replace function public.tg_my_link()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  uid uuid := auth.uid();
  l record;
begin
  if uid is null then return jsonb_build_object('ok', false, 'linked', false); end if;
  select chat_id, label, lang, created_at into l
    from tg_links where user_id = uid and active
    order by created_at desc limit 1;
  if not found then return jsonb_build_object('ok', true, 'linked', false); end if;
  return jsonb_build_object('ok', true, 'linked', true, 'label', l.label, 'lang', l.lang,
                            'since', l.created_at);
end $function$;

create or replace function public.tg_gateway_candidates()
returns table(
  chat_id text, user_id uuid, lang text, timezone text,
  local_hour int, learned_hour int, hour_source text,
  plan_day date, plan_items jsonb
)
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  return query
  with base as (
    select l.chat_id, l.user_id,
           coalesce(l.lang, p.lang, 'en') as lang,
           coalesce(p.timezone, 'UTC') as tz,
           public.study_hour_pattern(l.user_id, coalesce(p.timezone, 'UTC'), 30) as pat
      from tg_links l
      left join samir_profiles p on p.user_id = l.user_id
     where l.active
  ), calc as (
    select b.*, (now() at time zone b.tz) as local_ts, (now() at time zone b.tz)::date as ld,
           coalesce((b.pat->>'hour')::int, 19) as th
      from base b
  )
  select c.chat_id, c.user_id, c.lang, c.tz,
         extract(hour from c.local_ts)::int, c.th,
         coalesce(c.pat->>'source', 'default'),
         pl.plan_date,
         coalesce(pl.items, '[]'::jsonb)
    from calc c
    left join lateral (
      -- the same plan the app's card calls "tomorrow's plan": the first one on or after today
      select s.plan_date, s.items from study_plans s
       where s.user_id = c.user_id and s.plan_date >= c.ld
       order by s.plan_date limit 1
    ) pl on true
   where extract(hour from c.local_ts)::int >= c.th
     and not exists (
       select 1 from tg_gateway_log g
        where g.chat_id = c.chat_id and g.local_date = c.ld and g.ok
     );
end $function$;

revoke all on function public.tg_make_code() from public;
revoke all on function public.tg_my_link() from public;
revoke all on function public.tg_gateway_candidates() from public;
grant execute on function public.tg_make_code() to authenticated;
grant execute on function public.tg_my_link() to authenticated;
grant execute on function public.tg_gateway_candidates() to service_role;
