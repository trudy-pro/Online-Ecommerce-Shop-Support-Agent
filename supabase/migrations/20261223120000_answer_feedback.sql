-- PR 10: pilot feedback. Each person rates answers they were given: used,
-- edited or wrong. One rating per answer and person, changeable. No text.

create type public.feedback_rating as enum ('used', 'edited', 'wrong');

create table public.answer_feedback (
  id              uuid primary key default gen_random_uuid(),
  -- Kept when the chat is deleted (retention, PR 11): the counts survive.
  chat_history_id uuid references public.chat_history (id) on delete set null,
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  rating          public.feedback_rating not null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (chat_history_id, user_id)
);
create index answer_feedback_created_at on public.answer_feedback (created_at);

comment on table public.answer_feedback is
  'Ratings of answers (used, edited, wrong). No question or answer text. Each person sees only their own rows.';

revoke all on table public.answer_feedback from anon, authenticated;
grant select on table public.answer_feedback to authenticated;
alter table public.answer_feedback enable row level security;

create policy "Users read their own feedback"
  on public.answer_feedback for select to authenticated
  using (user_id = (select auth.uid()));

create function public.touch_answer_feedback() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger answer_feedback_touch before update on public.answer_feedback
  for each row execute function public.touch_answer_feedback();
revoke execute on function public.touch_answer_feedback() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- rate_answer: sets or changes the caller's rating of one of their own
-- answers. Someone else's answer, or one that doesn't exist, is refused with
-- the same error. security definer only to write the table; it checks the
-- answer belongs to auth.uid() itself.
-- ---------------------------------------------------------------------------
create function public.rate_answer(p_chat_history_id uuid, p_rating public.feedback_rating)
returns public.feedback_rating
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  if p_rating is null then
    raise exception 'invalid_rating' using errcode = '22023';
  end if;
  if not exists (select 1 from public.chat_history where id = p_chat_history_id and user_id = v_user) then
    raise exception 'answer_not_found' using errcode = 'P0002';
  end if;

  insert into public.answer_feedback (chat_history_id, user_id, rating)
  values (p_chat_history_id, v_user, p_rating)
  on conflict (chat_history_id, user_id) do update set rating = excluded.rating;
  return p_rating;
end;
$$;

revoke execute on function public.rate_answer(uuid, public.feedback_rating) from public, anon;
grant execute on function public.rate_answer(uuid, public.feedback_rating) to authenticated;

-- ---------------------------------------------------------------------------
-- feedback_weekly: counts per week (Monday, Zurich time) and rating, for
-- admins only. Numbers only: no ids, no text, no names.
-- ---------------------------------------------------------------------------
create function public.feedback_weekly(p_weeks integer default 12)
returns table (week date, rating public.feedback_rating, total integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  if p_weeks is null or p_weeks < 1 or p_weeks > 104 then
    raise exception 'invalid_weeks' using errcode = '22023';
  end if;

  return query
    select date_trunc('week', f.created_at at time zone 'Europe/Zurich')::date as week,
           f.rating,
           count(*)::integer as total
    from public.answer_feedback f
    where f.created_at >= date_trunc('week', now() at time zone 'Europe/Zurich') at time zone 'Europe/Zurich'
                          - make_interval(weeks => p_weeks - 1)
    group by 1, 2
    order by 1 desc, 2;
end;
$$;

revoke execute on function public.feedback_weekly(integer) from public, anon;
grant execute on function public.feedback_weekly(integer) to authenticated;
