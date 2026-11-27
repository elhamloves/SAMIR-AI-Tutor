-- Samir AI Tutor: one clean schema (tables, row level security, coins, AI usage limit)
create extension if not exists pgcrypto;

create table if not exists public.messages (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null,
  text text not null,
  created_at timestamptz default now()
);
create index if not exists idx_messages_user_created on public.messages(user_id, created_at desc);

create table if not exists public.pdf_metadata (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  pdf_id text not null,
  filename text not null,
  file_size bigint,
  title text, authors text[], affiliations text[], abstract text, keywords text[],
  publication_date date, doi text,
  processed_title text, processed_author text, detected_title text,
  detected_authors text[] default '{}', detected_logo boolean default false,
  has_table_of_contents boolean default false,
  total_pages integer default 0, language text default 'en',
  total_chunks integer default 0, total_words integer default 0, total_text_length integer default 0,
  sections_count integer default 0, headings_count integer default 0, tables_count integer default 0,
  figures_count integer default 0, images_count integer default 0,
  ocr_performed boolean default false, processing_status text default 'pending',
  extraction_status text default 'pending', extraction_error text,
  full_text_preview text, processed_at timestamptz, extracted_at timestamptz,
  uploaded_at timestamptz default now(), last_accessed_at timestamptz default now(),
  unique(user_id, pdf_id)
);

create table if not exists public.pdf_chunks (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  pdf_id text not null,
  chunk_id integer not null,
  chunk_text text not null,
  word_count integer default 0, start_index integer default 0, end_index integer default 0,
  section_title text, section_level integer default 0,
  page_start integer, page_end integer,
  figure_references text[], table_references text[],
  created_at timestamptz default now(),
  unique(user_id, pdf_id, chunk_id)
);
create index if not exists idx_pdf_chunks_user_pdf on public.pdf_chunks(user_id, pdf_id);

create table if not exists public.query_cache (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  pdf_id text not null, query_hash text not null, query_text text not null,
  response_text text not null, model_used text,
  created_at timestamptz default now(), expires_at timestamptz default now() + interval '7 days',
  unique(user_id, pdf_id, query_hash)
);

create table if not exists public.pdf_figures (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  pdf_id text not null, figure_id text not null, caption text,
  page_number integer not null, alt_text text, image_data text,
  created_at timestamptz default now(),
  unique(user_id, pdf_id, figure_id)
);
create table if not exists public.pdf_tables (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  pdf_id text not null, table_id text not null, caption text,
  page_number integer not null, table_data jsonb, table_text text,
  created_at timestamptz default now(),
  unique(user_id, pdf_id, table_id)
);
create table if not exists public.pdf_references (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  pdf_id text not null, reference_id integer not null, citation_text text not null,
  authors text[], title text, journal text, year integer, doi text, url text,
  created_at timestamptz default now(),
  unique(user_id, pdf_id, reference_id)
);
create table if not exists public.pdf_toc (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  pdf_id text not null, entry_title text not null, entry_level integer not null,
  page_number integer not null, entry_order integer not null, parent_entry_id bigint,
  created_at timestamptz default now()
);

create table if not exists public.quiz_results (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  "timestamp" timestamptz default now(),
  score integer not null, total_questions integer not null,
  time_taken_ms bigint, detailed_results jsonb, tags text
);
create index if not exists idx_quiz_results_user on public.quiz_results(user_id, "timestamp" desc);

-- Samir coins live here, not in the browser
create table if not exists public.samir_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  coins integer not null default 0,
  gain_day date not null default current_date,
  gain_today integer not null default 0,
  updated_at timestamptz default now()
);

create table if not exists public.ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null default current_date,
  calls integer not null default 0,
  tokens_in bigint not null default 0,
  tokens_out bigint not null default 0,
  primary key (user_id, day)
);

-- Row level security: each student sees only their own rows
do $$
declare t text;
begin
  foreach t in array array['messages','pdf_metadata','pdf_chunks','query_cache','pdf_figures','pdf_tables','pdf_references','pdf_toc','quiz_results'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format('create policy "own rows" on public.%I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

alter table public.samir_profiles enable row level security;
drop policy if exists "read own profile" on public.samir_profiles;
create policy "read own profile" on public.samir_profiles for select to authenticated using (user_id = auth.uid());
-- no insert/update policy: coins can only change through add_samir_coins()

alter table public.ai_usage enable row level security; -- no policies: only the server function touches it

-- Coins: only +1..+5 per call, and at most 200 coins per day per student
create or replace function public.add_samir_coins(amount integer)
returns integer language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); result integer;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if amount < 1 or amount > 5 then raise exception 'bad amount'; end if;
  insert into samir_profiles(user_id) values (uid) on conflict do nothing;
  update samir_profiles set
    gain_today = case when gain_day = current_date then gain_today else 0 end,
    gain_day = current_date
  where user_id = uid;
  update samir_profiles set coins = coins + amount, gain_today = gain_today + amount, updated_at = now()
  where user_id = uid and gain_today + amount <= 200
  returning coins into result;
  if result is null then select coins into result from samir_profiles where user_id = uid; end if;
  return result;
end $$;
revoke all on function public.add_samir_coins(integer) from public, anon;
grant execute on function public.add_samir_coins(integer) to authenticated;

create or replace function public.bump_ai_usage(p_user uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  insert into ai_usage(user_id, day, calls) values (p_user, current_date, 1)
  on conflict (user_id, day) do update set calls = ai_usage.calls + 1
  returning calls into n;
  return n;
end $$;
revoke all on function public.bump_ai_usage(uuid) from public, anon, authenticated;


-- Usage counter: tokens used per day per student (average tokens per call = tokens / calls).
alter table public.ai_usage add column if not exists tokens_in bigint not null default 0;
alter table public.ai_usage add column if not exists tokens_out bigint not null default 0;
create or replace function public.log_ai_tokens(p_user uuid, p_in integer, p_out integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  update ai_usage set tokens_in = tokens_in + greatest(p_in,0), tokens_out = tokens_out + greatest(p_out,0)
  where user_id = p_user and day = current_date;
end $$;
revoke all on function public.log_ai_tokens(uuid, integer, integer) from public, anon, authenticated;

-- Owner view: totals per day (run in the Supabase SQL editor to see cost drivers)
create or replace view public.ai_usage_daily as
  select day, count(distinct user_id) as active_students, sum(calls) as calls,
         sum(tokens_in) as tokens_in, sum(tokens_out) as tokens_out,
         round(sum(tokens_in)::numeric / nullif(sum(calls),0)) as avg_in_per_call,
         round(sum(tokens_out)::numeric / nullif(sum(calls),0)) as avg_out_per_call
  from public.ai_usage group by day order by day desc;
revoke all on public.ai_usage_daily from anon, authenticated;

-- Which AI provider answered (for the fallback chain). One row per day and provider.
create table if not exists public.ai_provider_usage (
  day date not null default current_date,
  provider text not null,
  calls bigint not null default 0,
  failures bigint not null default 0,
  tokens_in bigint not null default 0,
  tokens_out bigint not null default 0,
  primary key (day, provider)
);
alter table public.ai_provider_usage enable row level security; -- no policies: server only
create or replace function public.log_ai_provider(p_provider text, p_in integer, p_out integer, p_failed boolean)
returns void language sql security definer set search_path = public as $$
  insert into ai_provider_usage(day, provider, calls, failures, tokens_in, tokens_out)
  values (current_date, p_provider, case when p_failed then 0 else 1 end, case when p_failed then 1 else 0 end, greatest(p_in,0), greatest(p_out,0))
  on conflict (day, provider) do update set
    calls = ai_provider_usage.calls + case when p_failed then 0 else 1 end,
    failures = ai_provider_usage.failures + case when p_failed then 1 else 0 end,
    tokens_in = ai_provider_usage.tokens_in + greatest(p_in,0),
    tokens_out = ai_provider_usage.tokens_out + greatest(p_out,0);
$$;
revoke all on function public.log_ai_provider(text, integer, integer, boolean) from public, anon, authenticated;

-- ===== Trial limits (prepared; enforced by the ai-chat function only when TRIAL_ENFORCE=1) =====
alter table public.samir_profiles add column if not exists plan text not null default 'trial'; -- trial | basic | accessibility | pro
create table if not exists public.trials (
  user_id uuid primary key,
  started_at timestamptz not null default now(),
  device_hash text,           -- salted hash, never the raw device id
  ip_hash text,               -- salted hash of the network address; used for a soft cap only
  flagged boolean not null default false,
  questions_used integer not null default 0
);
create index if not exists trials_ip_idx on public.trials (ip_hash, started_at);
alter table public.trials enable row level security; -- no policies: server only

-- Returns 'ok', 'trial_over' (question allowance used) or 'network_busy' (too many new trials from one network today).
-- Paying plans are not counted here. Soft cap flags the trial only; the hard cap is set high so shared Wi-Fi and
-- carrier NAT (many phones behind one address) are not blocked.
create or replace function public.use_trial_question(p_user uuid, p_device text, p_ip text, p_max integer, p_ip_soft integer, p_ip_hard integer)
returns text language plpgsql security definer set search_path = public as $$
declare plan_now text; n_ip integer; used integer;
begin
  select plan into plan_now from samir_profiles where user_id = p_user;
  if plan_now is not null and plan_now <> 'trial' then return 'ok'; end if;
  if not exists (select 1 from trials where user_id = p_user) then
    select count(*) into n_ip from trials where p_ip is not null and ip_hash = p_ip and started_at > now() - interval '24 hours';
    if n_ip >= p_ip_hard then return 'network_busy'; end if;
    insert into trials(user_id, device_hash, ip_hash, flagged) values (p_user, p_device, p_ip, n_ip >= p_ip_soft);
  end if;
  update trials set questions_used = questions_used + 1 where user_id = p_user and questions_used < p_max returning questions_used into used;
  if used is null then return 'trial_over'; end if;
  return 'ok';
end $$;
revoke all on function public.use_trial_question(uuid, text, text, integer, integer, integer) from public, anon, authenticated;

-- Account types (student | learning | teacher | center). Chosen at sign-up, kept in the profile.
-- Users cannot edit it directly (no update policy); the sign-up trigger sets it, and set_account_type()
-- lets an older account choose once.
alter table public.samir_profiles add column if not exists account_type text not null default 'student';
alter table public.samir_profiles add column if not exists account_type_set boolean not null default false;
alter table public.samir_profiles drop constraint if exists samir_profiles_account_type_check;
alter table public.samir_profiles add constraint samir_profiles_account_type_check check (account_type in ('student','learning','teacher','center'));

create or replace function public.handle_new_user_profile()
returns trigger language plpgsql security definer set search_path = public as $$
declare t text := new.raw_user_meta_data->>'account_type';
begin
  insert into samir_profiles(user_id, account_type, account_type_set)
  values (new.id, case when t in ('student','learning','teacher','center') then t else 'student' end,
          t in ('student','learning','teacher','center'))
  on conflict (user_id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile after insert on auth.users
  for each row execute function public.handle_new_user_profile();

create or replace function public.set_account_type(p_type text)
returns text language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); cur boolean;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if p_type not in ('student','learning','teacher','center') then raise exception 'bad type'; end if;
  insert into samir_profiles(user_id) values (uid) on conflict do nothing;
  select account_type_set into cur from samir_profiles where user_id = uid;
  if cur then raise exception 'account type already chosen'; end if;
  update samir_profiles set account_type = p_type, account_type_set = true, updated_at = now() where user_id = uid;
  return p_type;
end $$;
revoke all on function public.set_account_type(text) from public, anon;
grant execute on function public.set_account_type(text) to authenticated;
