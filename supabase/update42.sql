-- 5.20: 🌀 Neon Kitérő (egérrel / ujjal irányított kitérős játék) az Aréna napi toplistájában
-- Új 'dodge' játékmód az arena_scores táblában. A napi toplista (get_arena_leaderboard) és a
-- Heti/Havi Nagy Győztesek (get_arena_champions) módfüggetlenek, ezért azokon nem kell változtatni:
-- a Kitérő napi #1 helyezése is 1 győzelmet ér, a toplistán pedig módonként a top 15 látszik.
-- A beküldő függvény megegyezik az update38.sql-es változattal, csak a 'dodge' mód lett engedélyezve.

alter table public.arena_scores drop constraint if exists arena_scores_mode_check;
alter table public.arena_scores add constraint arena_scores_mode_check check (mode in ('reflex', 'quiz', 'snake', 'dodge'));

create or replace function public.submit_arena_score(
  p_school uuid,
  p_day date,
  p_player text,
  p_name text,
  p_mode text,
  p_score integer
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_key text;
  v_claimed text;
begin
  if p_score is null or p_score <= 0 or p_score > 250000 or p_mode not in ('reflex', 'quiz', 'snake', 'dodge') then
    return;
  end if;

  select player_name into v_claimed
  from public.player_profiles
  where school_id = p_school and player_id = p_player;

  v_name := coalesce(nullif(trim(v_claimed), ''), regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'));
  v_key := public.normalize_player_key(v_name);

  if v_name = '' or v_key = '' then
    return;
  end if;

  if exists (
    select 1
    from public.player_profiles
    where school_id = p_school
      and name_key = v_key
      and player_id <> p_player
  ) then
    return;
  end if;

  if v_claimed is null then
    insert into public.player_profiles(school_id, player_id, player_name, name_key, updated_at)
      values (p_school, p_player, v_name, v_key, now())
      on conflict do nothing;
  end if;

  insert into arena_scores(school_id, day, player_id, player_name, mode, score)
    values (p_school, p_day, p_player, v_name, p_mode, p_score)
    on conflict (school_id, day, player_id, mode)
    do update set
      score = greatest(arena_scores.score, excluded.score),
      player_name = excluded.player_name,
      created_at = case when excluded.score > arena_scores.score then now() else arena_scores.created_at end;
end $$;

grant execute on function public.submit_arena_score(uuid, date, text, text, text, integer) to anon, authenticated;
