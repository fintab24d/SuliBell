-- 3.10: Minden személyes adat és a VIP státusz PIN-kódos fiókhoz kötése + többeszközös session szinkron

-- 1. VIP mezők a játékosprofilokon
alter table public.player_profiles
  add column if not exists vip_tier text check (vip_tier in ('standard', 'top')),
  add column if not exists vip_unlocked_at timestamptz;

-- 2. Eszközönkénti titkosított session tokenek (csak security definer RPC-ken keresztül érhető el)
create table if not exists public.player_sessions (
  token_hash text primary key,
  school_id uuid not null references public.schools(id) on delete cascade,
  player_id text not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists idx_player_sessions_school_player
  on public.player_sessions (school_id, player_id, created_at desc);

alter table public.player_sessions enable row level security;
revoke all on public.player_sessions from anon, authenticated;

-- 3. Személyes fiókadatok (saját órarend, adventi haladás, VIP preferenciák, játék rekordok)
create table if not exists public.player_account_data (
  school_id uuid not null references public.schools(id) on delete cascade,
  player_id text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (school_id, player_id)
);

alter table public.player_account_data enable row level security;
revoke all on public.player_account_data from anon, authenticated;

-- 4. VIP kódok fiókhoz kötése (1 kód = 1 fiók)
alter table public.vip_codes
  add column if not exists redeemed_by_player_id text,
  add column if not exists redeemed_by_name text,
  add column if not exists redeemed_school_id uuid,
  add column if not exists redeemed_at timestamptz;

alter table public.vip_codes
  alter column max_uses set default 1;

-- 5. Belső session segédfüggvények
create or replace function public._issue_player_session(
  p_school uuid,
  p_player text
) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_raw text;
  v_hash text;
begin
  v_raw := encode(extensions.gen_random_bytes(32), 'hex');
  v_hash := encode(extensions.digest(v_raw, 'sha256'), 'hex');

  insert into public.player_sessions(token_hash, school_id, player_id)
  values (v_hash, p_school, p_player);

  delete from public.player_sessions
  where school_id = p_school
    and player_id = p_player
    and token_hash not in (
      select token_hash
      from public.player_sessions
      where school_id = p_school and player_id = p_player
      order by created_at desc
      limit 12
    );

  return v_raw;
end $$;

create or replace function public._verify_player_session(
  p_school uuid,
  p_player text,
  p_token text
) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_clean text := trim(coalesce(p_token, ''));
  v_hash text;
  v_seen timestamptz;
begin
  if p_school is null or trim(coalesce(p_player, '')) = '' or length(v_clean) < 32 then
    return false;
  end if;

  v_hash := encode(extensions.digest(v_clean, 'sha256'), 'hex');

  select last_seen_at
    into v_seen
  from public.player_sessions
  where token_hash = v_hash
    and school_id = p_school
    and player_id = p_player;

  if not found then
    return false;
  end if;

  if v_seen < now() - interval '1 hour' then
    update public.player_sessions
       set last_seen_at = now()
     where token_hash = v_hash;
  end if;

  return true;
end $$;

revoke all on function public._issue_player_session(uuid, text) from public, anon, authenticated;
revoke all on function public._verify_player_session(uuid, text, text) from public, anon, authenticated;

-- 6. Profil mentés + új PIN esetén korábbi eszközök kijelentkeztetése + session_token kiadása
create or replace function public.save_player_profile(
  p_school uuid,
  p_player text,
  p_name text,
  p_pin text default null,
  p_name_key text default null
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_name text;
  v_key text;
  v_pin text;
  v_existing record;
  v_mine record;
  v_token text;
  v_data jsonb;
begin
  v_name := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_key := coalesce(nullif(trim(coalesce(p_name_key, '')), ''), public.normalize_player_key(v_name));
  v_pin := trim(coalesce(p_pin, ''));

  if v_name = '' or v_key = '' or length(v_name) > 24 then
    return jsonb_build_object('ok', false, 'error', 'invalid_name');
  end if;

  select player_id, player_name, has_pin, vip_tier, vip_unlocked_at
    into v_existing
  from public.player_profiles
  where school_id = p_school and name_key = v_key;

  if found and v_existing.player_id <> p_player then
    if v_existing.has_pin then
      return jsonb_build_object(
        'ok', false,
        'error', 'pin_required',
        'existing_name', v_existing.player_name
      );
    end if;

    -- Admin nullázta a PIN-t: az új 4 jegyű PIN beállításával átvehető a meglévő player_id
    if v_pin !~ '^\d{4}$' then
      return jsonb_build_object('ok', false, 'error', 'pin_invalid');
    end if;

    insert into public.player_profile_secrets(school_id, player_id, pin_hash, failed_attempts, locked_until, updated_at)
      values (p_school, v_existing.player_id, extensions.crypt(v_pin, extensions.gen_salt('bf', 6)), 0, null, now())
      on conflict (school_id, player_id)
      do update set
        pin_hash = excluded.pin_hash,
        failed_attempts = 0,
        locked_until = null,
        updated_at = now();

    update public.player_profiles
      set player_name = v_name,
          has_pin = true,
          updated_at = now()
      where school_id = p_school and player_id = v_existing.player_id;

    delete from public.player_sessions
    where school_id = p_school and player_id = v_existing.player_id;

    v_token := public._issue_player_session(p_school, v_existing.player_id);

    select coalesce(data, '{}'::jsonb)
      into v_data
    from public.player_account_data
    where school_id = p_school and player_id = v_existing.player_id;

    return jsonb_build_object(
      'ok', true,
      'name', v_name,
      'player_id', v_existing.player_id,
      'has_pin', true,
      'adopted', true,
      'session_token', v_token,
      'vip_tier', v_existing.vip_tier,
      'vip_unlocked_at', case when v_existing.vip_unlocked_at is not null then (extract(epoch from v_existing.vip_unlocked_at) * 1000)::bigint else null end,
      'account_data', coalesce(v_data, '{}'::jsonb)
    );
  end if;

  select player_id, has_pin, vip_tier, vip_unlocked_at
    into v_mine
  from public.player_profiles
  where school_id = p_school and player_id = p_player;

  if found then
    if v_pin <> '' and v_pin !~ '^\d{4}$' then
      return jsonb_build_object('ok', false, 'error', 'pin_invalid');
    end if;
    if v_pin = '' and not v_mine.has_pin then
      return jsonb_build_object('ok', false, 'error', 'pin_invalid');
    end if;

    update public.player_profiles
      set player_name = v_name,
          name_key = v_key,
          has_pin = true,
          updated_at = now()
      where school_id = p_school and player_id = p_player;

    if v_pin <> '' then
      insert into public.player_profile_secrets(school_id, player_id, pin_hash, failed_attempts, locked_until, updated_at)
        values (p_school, p_player, extensions.crypt(v_pin, extensions.gen_salt('bf', 6)), 0, null, now())
        on conflict (school_id, player_id)
        do update set
          pin_hash = excluded.pin_hash,
          failed_attempts = 0,
          locked_until = null,
          updated_at = now();

      delete from public.player_sessions
      where school_id = p_school and player_id = p_player;
      v_token := public._issue_player_session(p_school, p_player);
    end if;

    update public.arena_scores
      set player_name = v_name
      where school_id = p_school
        and day >= (current_date - 30)
        and player_id = p_player;

    return jsonb_build_object(
      'ok', true,
      'name', v_name,
      'player_id', p_player,
      'has_pin', true,
      'session_token', v_token,
      'vip_tier', v_mine.vip_tier,
      'vip_unlocked_at', case when v_mine.vip_unlocked_at is not null then (extract(epoch from v_mine.vip_unlocked_at) * 1000)::bigint else null end
    );
  end if;

  -- Vadonatúj profil létrehozása: kötelező 4 jegyű PIN
  if v_pin !~ '^\d{4}$' then
    return jsonb_build_object('ok', false, 'error', 'pin_invalid');
  end if;

  insert into public.player_profiles(school_id, player_id, player_name, name_key, has_pin, updated_at)
    values (p_school, p_player, v_name, v_key, true, now());

  insert into public.player_profile_secrets(school_id, player_id, pin_hash, failed_attempts, locked_until, updated_at)
    values (p_school, p_player, extensions.crypt(v_pin, extensions.gen_salt('bf', 6)), 0, null, now())
    on conflict (school_id, player_id)
    do update set
      pin_hash = excluded.pin_hash,
      failed_attempts = 0,
      locked_until = null,
      updated_at = now();

  v_token := public._issue_player_session(p_school, p_player);

  return jsonb_build_object(
    'ok', true,
    'name', v_name,
    'player_id', p_player,
    'has_pin', true,
    'created', true,
    'session_token', v_token,
    'vip_tier', null,
    'vip_unlocked_at', null,
    'account_data', '{}'::jsonb
  );
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'pin_required');
end $$;

-- 7. PIN-kódos belépés: session_token + VIP + személyes adatok visszaadása
create or replace function public.login_player_profile(
  p_school uuid,
  p_name text,
  p_pin text
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_key text;
  v_pin text;
  v_prof record;
  v_sec record;
  v_fails int;
  v_token text;
  v_data jsonb;
begin
  v_key := public.normalize_player_key(p_name);
  v_pin := trim(coalesce(p_pin, ''));

  if v_key = '' then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  select player_id, player_name, has_pin, vip_tier, vip_unlocked_at
    into v_prof
  from public.player_profiles
  where school_id = p_school and name_key = v_key;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  select pin_hash, failed_attempts, locked_until
    into v_sec
  from public.player_profile_secrets
  where school_id = p_school and player_id = v_prof.player_id;

  if not found or not v_prof.has_pin then
    return jsonb_build_object('ok', false, 'error', 'no_pin');
  end if;

  if v_sec.locked_until is not null and v_sec.locked_until > now() then
    return jsonb_build_object(
      'ok', false,
      'error', 'locked',
      'retry_sec', greatest(1, ceil(extract(epoch from (v_sec.locked_until - now())))::int)
    );
  end if;

  if v_pin ~ '^\d{4}$' and extensions.crypt(v_pin, v_sec.pin_hash) = v_sec.pin_hash then
    update public.player_profile_secrets
      set failed_attempts = 0,
          locked_until = null,
          updated_at = now()
      where school_id = p_school and player_id = v_prof.player_id;

    v_token := public._issue_player_session(p_school, v_prof.player_id);

    select coalesce(data, '{}'::jsonb)
      into v_data
    from public.player_account_data
    where school_id = p_school and player_id = v_prof.player_id;

    return jsonb_build_object(
      'ok', true,
      'player_id', v_prof.player_id,
      'name', v_prof.player_name,
      'has_pin', true,
      'session_token', v_token,
      'vip_tier', v_prof.vip_tier,
      'vip_unlocked_at', case when v_prof.vip_unlocked_at is not null then (extract(epoch from v_prof.vip_unlocked_at) * 1000)::bigint else null end,
      'account_data', coalesce(v_data, '{}'::jsonb)
    );
  end if;

  v_fails := coalesce(v_sec.failed_attempts, 0) + 1;
  if v_fails >= 5 then
    update public.player_profile_secrets
      set failed_attempts = 0,
          locked_until = now() + interval '5 minutes',
          updated_at = now()
      where school_id = p_school and player_id = v_prof.player_id;

    return jsonb_build_object('ok', false, 'error', 'locked', 'retry_sec', 300);
  end if;

  update public.player_profile_secrets
    set failed_attempts = v_fails,
        updated_at = now()
    where school_id = p_school and player_id = v_prof.player_id;

  return jsonb_build_object('ok', false, 'error', 'wrong_pin', 'attempts_left', 5 - v_fails);
end $$;

-- 8. Fiók állapot lekérése és mentése (session token ellenőrzéssel)
create or replace function public.get_player_account_state(
  p_school uuid,
  p_player text,
  p_token text
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_prof record;
  v_data jsonb;
begin
  if not public._verify_player_session(p_school, p_player, p_token) then
    return jsonb_build_object('ok', false, 'error', 'session_invalid');
  end if;

  select player_id, player_name, has_pin, vip_tier, vip_unlocked_at
    into v_prof
  from public.player_profiles
  where school_id = p_school and player_id = p_player;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  select coalesce(data, '{}'::jsonb)
    into v_data
  from public.player_account_data
  where school_id = p_school and player_id = p_player;

  return jsonb_build_object(
    'ok', true,
    'player_id', v_prof.player_id,
    'name', v_prof.player_name,
    'has_pin', v_prof.has_pin,
    'vip_tier', v_prof.vip_tier,
    'vip_unlocked_at', case when v_prof.vip_unlocked_at is not null then (extract(epoch from v_prof.vip_unlocked_at) * 1000)::bigint else null end,
    'account_data', coalesce(v_data, '{}'::jsonb)
  );
end $$;

create or replace function public.save_player_account_data(
  p_school uuid,
  p_player text,
  p_token text,
  p_patch jsonb
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_cur jsonb;
  v_clean jsonb := '{}'::jsonb;
  v_merged jsonb;
begin
  if not public._verify_player_session(p_school, p_player, p_token) then
    return jsonb_build_object('ok', false, 'error', 'session_invalid');
  end if;

  if jsonb_typeof(p_patch) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'invalid_patch');
  end if;

  if p_patch ? 'vipPrefs' and jsonb_typeof(p_patch->'vipPrefs') = 'object' then
    v_clean := v_clean || jsonb_build_object('vipPrefs', p_patch->'vipPrefs');
  end if;
  if p_patch ? 'mySchedule' and jsonb_typeof(p_patch->'mySchedule') = 'object' then
    v_clean := v_clean || jsonb_build_object('mySchedule', p_patch->'mySchedule');
  end if;
  if p_patch ? 'advent' and jsonb_typeof(p_patch->'advent') = 'object' then
    v_clean := v_clean || jsonb_build_object('advent', p_patch->'advent');
  end if;
  if p_patch ? 'bestScores' and jsonb_typeof(p_patch->'bestScores') = 'object' then
    v_clean := v_clean || jsonb_build_object('bestScores', p_patch->'bestScores');
  end if;

  select coalesce(data, '{}'::jsonb)
    into v_cur
  from public.player_account_data
  where school_id = p_school and player_id = p_player;

  v_merged := coalesce(v_cur, '{}'::jsonb) || v_clean;
  if octet_length(v_merged::text) > 65536 then
    return jsonb_build_object('ok', false, 'error', 'too_large');
  end if;

  insert into public.player_account_data(school_id, player_id, data, updated_at)
  values (p_school, p_player, v_merged, now())
  on conflict (school_id, player_id)
  do update set
    data = excluded.data,
    updated_at = now();

  return jsonb_build_object('ok', true);
end $$;

create or replace function public.logout_player_session(
  p_school uuid,
  p_player text,
  p_token text
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_clean text := trim(coalesce(p_token, ''));
begin
  if v_clean <> '' then
    delete from public.player_sessions
    where token_hash = encode(extensions.digest(v_clean, 'sha256'), 'hex')
      and school_id = p_school
      and player_id = p_player;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- 9. VIP kód fiókhoz kötött beváltása
create or replace function public.redeem_vip_code_for_profile(
  p_school uuid,
  p_player text,
  p_token text,
  p_code text
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_clean text := upper(btrim(coalesce(p_code, '')));
  v_prof record;
  v_code record;
  v_code_tier text;
  v_final_tier text;
  v_unlocked_at timestamptz;
begin
  if v_clean = '' then
    return jsonb_build_object('valid', false, 'reason', 'empty');
  end if;

  if not public._verify_player_session(p_school, p_player, p_token) then
    return jsonb_build_object('valid', false, 'reason', 'auth_required');
  end if;

  select player_id, player_name, has_pin, vip_tier, vip_unlocked_at
    into v_prof
  from public.player_profiles
  where school_id = p_school and player_id = p_player;

  if not found or not v_prof.has_pin then
    return jsonb_build_object('valid', false, 'reason', 'auth_required');
  end if;

  select id, tier, used_count, max_uses, redeemed_by_player_id, redeemed_school_id
    into v_code
  from public.vip_codes
  where upper(btrim(code)) = v_clean;

  if not found then
    return jsonb_build_object('valid', false, 'reason', 'invalid');
  end if;

  if v_code.redeemed_by_player_id = p_player and v_code.redeemed_school_id = p_school then
    return jsonb_build_object(
      'valid', true,
      'already_owned', true,
      'tier', coalesce(v_prof.vip_tier, v_code.tier),
      'unlocked_at', case when v_prof.vip_unlocked_at is not null then (extract(epoch from v_prof.vip_unlocked_at) * 1000)::bigint else null end
    );
  end if;

  if v_code.redeemed_by_player_id is not null or v_code.used_count >= v_code.max_uses then
    return jsonb_build_object('valid', false, 'reason', 'limit_reached');
  end if;

  update public.vip_codes
     set used_count = greatest(used_count + 1, max_uses),
         redeemed_by_player_id = p_player,
         redeemed_by_name = v_prof.player_name,
         redeemed_school_id = p_school,
         redeemed_at = now()
   where id = v_code.id
     and redeemed_by_player_id is null
     and used_count < max_uses
  returning tier into v_code_tier;

  if not found then
    return jsonb_build_object('valid', false, 'reason', 'limit_reached');
  end if;

  v_final_tier := case
    when v_prof.vip_tier = 'top' or v_code_tier = 'top' then 'top'
    else 'standard'
  end;

  update public.player_profiles
     set vip_tier = v_final_tier,
         vip_unlocked_at = coalesce(vip_unlocked_at, now()),
         updated_at = now()
   where school_id = p_school and player_id = p_player
  returning vip_unlocked_at into v_unlocked_at;

  return jsonb_build_object(
    'valid', true,
    'tier', v_final_tier,
    'unlocked_at', (extract(epoch from v_unlocked_at) * 1000)::bigint
  );
end $$;

-- Régi fiók nélküli VIP beváltás lezárása
create or replace function public.verify_vip_code(input_code text)
returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  return jsonb_build_object('valid', false, 'reason', 'auth_required');
end $$;

-- 10. Admin VIP kezelés + frissített admin profil-karbantartó RPC-k (update31 + session törlés)
create or replace function public.admin_set_player_vip(
  p_school uuid,
  p_player text,
  p_tier text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_clean text := nullif(trim(coalesce(p_tier, '')), '');
begin
  if not (public.can_edit(p_school, 'settings') or public.can_edit(p_school, 'videos')) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  if v_clean is not null and v_clean not in ('standard', 'top') then
    return jsonb_build_object('ok', false, 'error', 'invalid_tier');
  end if;

  update public.player_profiles
     set vip_tier = v_clean,
         vip_unlocked_at = case when v_clean is null then null else coalesce(vip_unlocked_at, now()) end,
         updated_at = now()
   where school_id = p_school and player_id = p_player;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  return jsonb_build_object('ok', true, 'vip_tier', v_clean);
end $$;

create or replace function public.admin_reset_player_pin(
  p_school uuid,
  p_player text
) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not (public.can_edit(p_school, 'videos') or public.can_edit(p_school, 'settings')) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  delete from public.player_profile_secrets
  where school_id = p_school and player_id = p_player;

  delete from public.player_sessions
  where school_id = p_school and player_id = p_player;

  update public.player_profiles
    set has_pin = false,
        updated_at = now()
    where school_id = p_school and player_id = p_player;

  update public.pin_reset_requests
    set status = 'resolved',
        resolved_at = now()
    where school_id = p_school
      and player_id = p_player
      and status = 'pending';

  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_delete_player_profile(
  p_school uuid,
  p_player text,
  p_delete_scores boolean default false
) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not (public.can_edit(p_school, 'videos') or public.can_edit(p_school, 'settings')) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  delete from public.player_profile_secrets
  where school_id = p_school and player_id = p_player;

  delete from public.player_sessions
  where school_id = p_school and player_id = p_player;

  delete from public.player_account_data
  where school_id = p_school and player_id = p_player;

  delete from public.player_profiles
  where school_id = p_school and player_id = p_player;

  update public.pin_reset_requests
    set status = 'resolved',
        resolved_at = now()
    where school_id = p_school
      and player_id = p_player
      and status = 'pending';

  if p_delete_scores then
    delete from public.arena_scores
    where school_id = p_school and player_id = p_player;
  end if;

  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_reset_all_arena_and_profiles(
  p_school uuid
) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_edit(p_school, 'settings') then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  delete from public.arena_scores where school_id = p_school;
  delete from public.player_profile_secrets where school_id = p_school;
  delete from public.player_sessions where school_id = p_school;
  delete from public.player_account_data where school_id = p_school;
  delete from public.pin_reset_requests where school_id = p_school;
  delete from public.player_profiles where school_id = p_school;

  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.get_player_account_state(uuid, text, text) from public;
revoke all on function public.save_player_account_data(uuid, text, text, jsonb) from public;
revoke all on function public.logout_player_session(uuid, text, text) from public;
revoke all on function public.redeem_vip_code_for_profile(uuid, text, text, text) from public;
revoke all on function public.admin_set_player_vip(uuid, text, text) from public;

grant execute on function public.save_player_profile(uuid, text, text, text, text) to anon, authenticated;
grant execute on function public.login_player_profile(uuid, text, text) to anon, authenticated;
grant execute on function public.get_player_account_state(uuid, text, text) to anon, authenticated;
grant execute on function public.save_player_account_data(uuid, text, text, jsonb) to anon, authenticated;
grant execute on function public.logout_player_session(uuid, text, text) to anon, authenticated;
grant execute on function public.redeem_vip_code_for_profile(uuid, text, text, text) to anon, authenticated;
grant execute on function public.verify_vip_code(text) to anon, authenticated;
grant execute on function public.admin_set_player_vip(uuid, text, text) to authenticated;
grant execute on function public.admin_reset_player_pin(uuid, text) to authenticated;
grant execute on function public.admin_delete_player_profile(uuid, text, boolean) to authenticated;
grant execute on function public.admin_reset_all_arena_and_profiles(uuid) to authenticated;
