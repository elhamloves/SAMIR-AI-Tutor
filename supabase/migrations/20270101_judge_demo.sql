-- Judge demo mode (competition judging only).
--
-- One row per judge who opened the Telegram deep link. It holds the judge's own demo session: a
-- token, the language, and the questions they asked the sample book. No student row is read or
-- written here, and nothing joins to a real account.
--
-- RLS is on with no policy, so the table is reachable only through the function below (or the
-- service role the bot already uses). The function returns one session, by its own random token.
-- Removing the feature: drop table public.judge_demo_sessions; and drop function
-- public.judge_demo_public(text);

create table if not exists public.judge_demo_sessions (
  chat_id      text primary key,
  token        text not null unique,
  lang         text not null default 'en',
  started_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  turns        int not null default 0,
  questions    jsonb not null default '[]'::jsonb
);

alter table public.judge_demo_sessions enable row level security;

create or replace function public.judge_demo_public(p_token text)
returns jsonb
language sql
security definer
set search_path to 'public'
as $$
  select jsonb_build_object(
    'ok', true,
    'token', s.token,
    'lang', s.lang,
    'started_at', s.started_at,
    'questions', coalesce(s.questions, '[]'::jsonb)
  )
  from public.judge_demo_sessions s
  where s.token = p_token
  limit 1;
$$;

revoke all on function public.judge_demo_public(text) from public;
grant execute on function public.judge_demo_public(text) to anon, authenticated;
