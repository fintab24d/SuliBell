-- 3.11: Discord-stílusú profilrangok + Admin-Profil összeköttetés + Gyors Stáb/Admin menü + Admin Minden Feloldva

-- 1. Discord-stílusú rangok oszlop a játékosprofilokon
alter table public.player_profiles
  add column if not exists roles text[] not null default '{}'::text[];

-- 2. Admin / Stáb összeköttetések (RLS-sel védett privát tábla)
create table if not exists public.player_admin_links (
  school_id uuid not null references public.schools(id) on delete cascade,
  player_id text not null,
  admin_user_id uuid references auth.users(id) on delete set null,
  staff_pw_hash text,
  staff_perms text[],
  updated_at timestamptz not null default now(),
  primary key (school_id, player_id)
);

alter table public.player_admin_links enable row level security;
revoke all on public.player_admin_links from anon, authenticated;

-- 3. Rövid élettartamú (12 órás) Stáb gyorsjelszó session tokenek
create table if not exists public.player_staff_sessions (
  token_hash text primary key,
  school_id uuid not null references public.schools(id) on delete cascade,
  player_id text not null,
  expires_at timestamptz not null default (now() + interval '12 hours'),
  created_at timestamptz not null default now()
);

create index if not exists idx_player_staff_sessions_player
  on public.player_staff_sessions (school_id, player_id, expires_at desc);

alter table public.player_staff_sessions enable row level security;
revoke all on public.player_staff_sessions from anon, authenticated;

-- 4. Belső jogosultsági és flag segédfüggvények
create or replace function public._profile_staff_flags(
  p_school uuid,
  p_player text
) returns table(
  roles text[],
  has_linked_admin boolean,
  has_staff_pw boolean,
  is_admin_unlocked boolean,
  has_staff_access boolean
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_roles text[] := '{}'::text[];
  v_admin_uid uuid;
  v_has_pw boolean := false;
  v_in_members boolean := false;
begin
  select coalesce(pp.roles, '{}'::text[])
    into v_roles
  from public.player_profiles pp
  where pp.school_id = p_school and pp.player_id = p_player;

  select l.admin_user_id, (l.staff_pw_hash is not null)
    into v_admin_uid, v_has_pw
  from public.player_admin_links l
  where l.school_id = p_school and l.player_id = p_player;

  if v_admin_uid is not null then
    select exists(
      select 1 from public.school_members m
      where m.school_id = p_school and m.user_id = v_admin_uid
    ) into v_in_members;
  end if;

  roles := coalesce(v_roles, '{}'::text[]);
  has_linked_admin := coalesce(v_in_members, false);
  has_staff_pw := coalesce(v_has_pw, false);
  is_admin_unlocked := has_linked_admin or ('owner' = any(roles)) or ('admin' = any(roles));
  has_staff_access := is_admin_unlocked or has_staff_pw or ('mod' = any(roles));
  return next;
end $$;

create or replace function public._verify_staff_session(
  p_school uuid,
  p_player text,
  p_pin_token text,
  p_staff_token text
) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_clean text := trim(coalesce(p_staff_token, ''));
  v_hash text;
  v_ok boolean;
begin
  if not public._verify_player_session(p_school, p_player, p_pin_token) then
    return false;
  end if;
  if length(v_clean) < 32 then
    return false;
  end if;
  v_hash := encode(extensions.digest(v_clean, 'sha256'), 'hex');
  select exists(
    select 1
    from public.player_staff_sessions s
    where s.token_hash = v_hash
      and s.school_id = p_school
      and s.player_id = p_player
      and s.expires_at > now()
  ) into v_ok;
  return coalesce(v_ok, false);
end $$;

create or replace function public._effective_staff_perms(
  p_school uuid,
  p_player text,
  p_pin_token text,
  p_staff_token text
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_auth_uid uuid := auth.uid();
  v_mem_perms text[];
  v_link record;
begin
  if v_auth_uid is not null then
    select m.perms into v_mem_perms
    from public.school_members m
    where m.school_id = p_school and m.user_id = v_auth_uid;
    if found then
      return jsonb_build_object('authorized', true, 'full', v_mem_perms is null, 'perms', v_mem_perms);
    end if;
  end if;

  if public._verify_staff_session(p_school, p_player, p_pin_token, p_staff_token) then
    select l.staff_pw_hash, l.staff_perms
      into v_link
    from public.player_admin_links l
    where l.school_id = p_school and l.player_id = p_player;
    if found and v_link.staff_pw_hash is not null then
      return jsonb_build_object(
        'authorized', true,
        'full', v_link.staff_perms is null,
        'perms', v_link.staff_perms
      );
    end if;
  end if;

  return jsonb_build_object('authorized', false);
end $$;

create or replace function public._can_staff_area(
  p_school uuid,
  p_player text,
  p_pin_token text,
  p_staff_token text,
  p_area text
) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_eff jsonb;
  v_perms jsonb;
begin
  if auth.uid() is not null and public.can_edit(p_school, p_area) then
    return true;
  end if;
  v_eff := public._effective_staff_perms(p_school, p_player, p_pin_token, p_staff_token);
  if coalesce((v_eff->>'authorized')::boolean, false) = false then
    return false;
  end if;
  if coalesce((v_eff->>'full')::boolean, false) = true then
    return true;
  end if;
  v_perms := v_eff->'perms';
  if jsonb_typeof(v_perms) = 'array' then
    return exists(select 1 from jsonb_array_elements_text(v_perms) x where x = p_area);
  end if;
  return false;
end $$;

revoke all on function public._profile_staff_flags(uuid, text) from public, anon, authenticated;
revoke all on function public._verify_staff_session(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public._effective_staff_perms(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public._can_staff_area(uuid, text, text, text, text) from public, anon, authenticated;

-- 5. Meglévő profil RPC-k bővítése a rangokkal és admin/stáb jelzőkkel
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
  v_flags record;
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

    delete from public.player_sessions where school_id = p_school and player_id = v_existing.player_id;
    delete from public.player_staff_sessions where school_id = p_school and player_id = v_existing.player_id;

    v_token := public._issue_player_session(p_school, v_existing.player_id);

    select coalesce(data, '{}'::jsonb)
      into v_data
    from public.player_account_data
    where school_id = p_school and player_id = v_existing.player_id;

    select * into v_flags from public._profile_staff_flags(p_school, v_existing.player_id);

    return jsonb_build_object(
      'ok', true,
      'name', v_name,
      'player_id', v_existing.player_id,
      'has_pin', true,
      'adopted', true,
      'session_token', v_token,
      'vip_tier', v_existing.vip_tier,
      'vip_unlocked_at', case when v_existing.vip_unlocked_at is not null then (extract(epoch from v_existing.vip_unlocked_at) * 1000)::bigint else null end,
      'account_data', coalesce(v_data, '{}'::jsonb),
      'roles', coalesce(v_flags.roles, '{}'::text[]),
      'has_linked_admin', coalesce(v_flags.has_linked_admin, false),
      'has_staff_pw', coalesce(v_flags.has_staff_pw, false),
      'is_admin_unlocked', coalesce(v_flags.is_admin_unlocked, false),
      'has_staff_access', coalesce(v_flags.has_staff_access, false)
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

      delete from public.player_sessions where school_id = p_school and player_id = p_player;
      delete from public.player_staff_sessions where school_id = p_school and player_id = p_player;
      v_token := public._issue_player_session(p_school, p_player);
    end if;

    update public.arena_scores
      set player_name = v_name
      where school_id = p_school
        and day >= (current_date - 30)
        and player_id = p_player;

    select * into v_flags from public._profile_staff_flags(p_school, p_player);

    return jsonb_build_object(
      'ok', true,
      'name', v_name,
      'player_id', p_player,
      'has_pin', true,
      'session_token', v_token,
      'vip_tier', v_mine.vip_tier,
      'vip_unlocked_at', case when v_mine.vip_unlocked_at is not null then (extract(epoch from v_mine.vip_unlocked_at) * 1000)::bigint else null end,
      'roles', coalesce(v_flags.roles, '{}'::text[]),
      'has_linked_admin', coalesce(v_flags.has_linked_admin, false),
      'has_staff_pw', coalesce(v_flags.has_staff_pw, false),
      'is_admin_unlocked', coalesce(v_flags.is_admin_unlocked, false),
      'has_staff_access', coalesce(v_flags.has_staff_access, false)
    );
  end if;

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
    'account_data', '{}'::jsonb,
    'roles', '{}'::text[],
    'has_linked_admin', false,
    'has_staff_pw', false,
    'is_admin_unlocked', false,
    'has_staff_access', false
  );
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'pin_required');
end $$;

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
  v_flags record;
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

    select * into v_flags from public._profile_staff_flags(p_school, v_prof.player_id);

    return jsonb_build_object(
      'ok', true,
      'player_id', v_prof.player_id,
      'name', v_prof.player_name,
      'has_pin', true,
      'session_token', v_token,
      'vip_tier', v_prof.vip_tier,
      'vip_unlocked_at', case when v_prof.vip_unlocked_at is not null then (extract(epoch from v_prof.vip_unlocked_at) * 1000)::bigint else null end,
      'account_data', coalesce(v_data, '{}'::jsonb),
      'roles', coalesce(v_flags.roles, '{}'::text[]),
      'has_linked_admin', coalesce(v_flags.has_linked_admin, false),
      'has_staff_pw', coalesce(v_flags.has_staff_pw, false),
      'is_admin_unlocked', coalesce(v_flags.is_admin_unlocked, false),
      'has_staff_access', coalesce(v_flags.has_staff_access, false)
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

create or replace function public.get_player_account_state(
  p_school uuid,
  p_player text,
  p_token text
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_prof record;
  v_data jsonb;
  v_flags record;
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

  select * into v_flags from public._profile_staff_flags(p_school, p_player);

  return jsonb_build_object(
    'ok', true,
    'player_id', v_prof.player_id,
    'name', v_prof.player_name,
    'has_pin', v_prof.has_pin,
    'vip_tier', v_prof.vip_tier,
    'vip_unlocked_at', case when v_prof.vip_unlocked_at is not null then (extract(epoch from v_prof.vip_unlocked_at) * 1000)::bigint else null end,
    'account_data', coalesce(v_data, '{}'::jsonb),
    'roles', coalesce(v_flags.roles, '{}'::text[]),
    'has_linked_admin', coalesce(v_flags.has_linked_admin, false),
    'has_staff_pw', coalesce(v_flags.has_staff_pw, false),
    'is_admin_unlocked', coalesce(v_flags.is_admin_unlocked, false),
    'has_staff_access', coalesce(v_flags.has_staff_access, false)
  );
end $$;

-- 6. Admin ellenőrző + Gyorsbelépő + Stáb jelszó RPC-k
create or replace function public.check_my_school_admin(
  p_school uuid
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_perms text[];
begin
  if v_uid is null or p_school is null then
    return jsonb_build_object('is_member', false, 'is_full', false, 'perms', null);
  end if;

  select m.perms
    into v_perms
  from public.school_members m
  where m.school_id = p_school and m.user_id = v_uid;

  if not found then
    return jsonb_build_object('is_member', false, 'is_full', false, 'perms', null);
  end if;

  return jsonb_build_object(
    'is_member', true,
    'is_full', v_perms is null,
    'perms', v_perms
  );
end $$;

create or replace function public.resolve_linked_admin_login(
  p_school uuid,
  p_player text,
  p_token text
) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_link record;
  v_email text;
  v_prof_name text;
begin
  if not public._verify_player_session(p_school, p_player, p_token) then
    return jsonb_build_object('ok', false, 'error', 'session_invalid');
  end if;

  select player_name into v_prof_name
  from public.player_profiles
  where school_id = p_school and player_id = p_player;

  select l.admin_user_id, (l.staff_pw_hash is not null) as has_pw, l.staff_perms
    into v_link
  from public.player_admin_links l
  where l.school_id = p_school and l.player_id = p_player;

  if not found then
    return jsonb_build_object(
      'ok', true,
      'profile_name', v_prof_name,
      'has_linked_admin', false,
      'email', null,
      'has_staff_pw', false,
      'staff_perms', null
    );
  end if;

  if v_link.admin_user_id is not null then
    select u.email::text
      into v_email
    from public.school_members m
    join auth.users u on u.id = m.user_id
    where m.school_id = p_school and m.user_id = v_link.admin_user_id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'profile_name', v_prof_name,
    'has_linked_admin', v_email is not null,
    'email', v_email,
    'has_staff_pw', coalesce(v_link.has_pw, false),
    'staff_perms', v_link.staff_perms
  );
end $$;

create or replace function public.verify_staff_password(
  p_school uuid,
  p_player text,
  p_token text,
  p_password text
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_pw text := coalesce(p_password, '');
  v_link record;
  v_raw text;
  v_hash text;
begin
  if not public._verify_player_session(p_school, p_player, p_token) then
    return jsonb_build_object('ok', false, 'error', 'session_invalid');
  end if;

  select l.staff_pw_hash, l.staff_perms
    into v_link
  from public.player_admin_links l
  where l.school_id = p_school and l.player_id = p_player;

  if not found or v_link.staff_pw_hash is null then
    return jsonb_build_object('ok', false, 'error', 'no_staff_pw');
  end if;

  if v_pw = '' or extensions.crypt(v_pw, v_link.staff_pw_hash) <> v_link.staff_pw_hash then
    return jsonb_build_object('ok', false, 'error', 'wrong_password');
  end if;

  v_raw := encode(extensions.gen_random_bytes(32), 'hex');
  v_hash := encode(extensions.digest(v_raw, 'sha256'), 'hex');

  insert into public.player_staff_sessions(token_hash, school_id, player_id, expires_at)
  values (v_hash, p_school, p_player, now() + interval '12 hours');

  delete from public.player_staff_sessions
  where expires_at < now();

  return jsonb_build_object(
    'ok', true,
    'staff_token', v_raw,
    'perms', v_link.staff_perms
  );
end $$;

-- 7. Gyors Admin / Stáb műveletek RPC
create or replace function public.staff_quick_action(
  p_school uuid,
  p_player text,
  p_token text,
  p_staff_token text,
  p_action text,
  p_payload jsonb default '{}'::jsonb
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_eff jsonb;
  v_day date := coalesce(nullif(trim(coalesce(p_payload->>'day', '')), '')::date, (now() at time zone 'Europe/Budapest')::date);
  v_pending jsonb := '[]'::jsonb;
  v_today jsonb := '[]'::jsonb;
  v_reqs jsonb := '[]'::jsonb;
  v_changes jsonb := '[]'::jsonb;
  v_alert_active boolean := false;
  v_alert_text text := '';
  v_menu text := '';
  v_kind text;
  v_label text;
  v_text text;
  v_song_id text;
  v_target_player text;
  v_req_id uuid;
  v_chg_id uuid;
begin
  v_eff := public._effective_staff_perms(p_school, p_player, p_token, p_staff_token);
  if coalesce((v_eff->>'authorized')::boolean, false) = false then
    return jsonb_build_object('ok', false, 'error', 'unauthorized');
  end if;

  if p_action = 'get_overview' then
    if public._can_staff_area(p_school, p_player, p_token, p_staff_token, 'videos') then
      select coalesce(jsonb_agg(jsonb_build_object(
        'song_id', j.song_id, 'title', j.title, 'requester', j.requester,
        'yt_id', j.yt_id, 'day', j.day, 'is_vip', j.is_vip, 'created_at', j.created_at
      ) order by j.created_at asc), '[]'::jsonb)
        into v_pending
      from public.jukebox_songs j
      where j.school_id = p_school and j.day = v_day and j.deleted = false and j.approved = false;

      select coalesce(jsonb_agg(jsonb_build_object(
        'song_id', j.song_id, 'title', j.title, 'requester', j.requester,
        'yt_id', j.yt_id, 'day', j.day, 'is_vip', j.is_vip, 'votes', j.votes
      ) order by coalesce(j.approved_at, j.created_at) asc), '[]'::jsonb)
        into v_today
      from public.jukebox_songs j
      where j.school_id = p_school and j.day = v_day and j.deleted = false and j.approved = true;
    end if;

    if public._can_staff_area(p_school, p_player, p_token, p_staff_token, 'videos')
       or public._can_staff_area(p_school, p_player, p_token, p_staff_token, 'settings') then
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', r.id, 'player_id', r.player_id, 'player_name', r.player_name,
        'note', r.note, 'created_at', r.created_at
      ) order by r.created_at desc), '[]'::jsonb)
        into v_reqs
      from public.pin_reset_requests r
      where r.school_id = p_school and r.status = 'pending';
    end if;

    select coalesce(s.alert_active, false), coalesce(s.alert_text, '')
      into v_alert_active, v_alert_text
    from public.settings s
    where s.school_id = p_school;

    if public._can_staff_area(p_school, p_player, p_token, p_staff_token, 'changes') then
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', c.id, 'kind', c.kind, 'lesson_label', c.lesson_label, 'text', c.text
      ) order by c.created_at asc), '[]'::jsonb)
        into v_changes
      from public.changes c
      where c.school_id = p_school and c.day = v_day;
    end if;

    if public._can_staff_area(p_school, p_player, p_token, p_staff_token, 'menu') then
      select coalesce(m.text, '')
        into v_menu
      from public.menus m
      where m.school_id = p_school and m.day = v_day;
    end if;

    return jsonb_build_object(
      'ok', true,
      'day', v_day,
      'full', coalesce((v_eff->>'full')::boolean, false),
      'perms', v_eff->'perms',
      'pending_wishes', coalesce(v_pending, '[]'::jsonb),
      'today_wishes', coalesce(v_today, '[]'::jsonb),
      'pin_requests', coalesce(v_reqs, '[]'::jsonb),
      'alert_active', coalesce(v_alert_active, false),
      'alert_text', coalesce(v_alert_text, ''),
      'today_changes', coalesce(v_changes, '[]'::jsonb),
      'today_menu', coalesce(v_menu, '')
    );
  end if;

  if p_action = 'approve_wish' then
    if not public._can_staff_area(p_school, p_player, p_token, p_staff_token, 'videos') then
      return jsonb_build_object('ok', false, 'error', 'forbidden');
    end if;
    v_song_id := trim(coalesce(p_payload->>'song_id', ''));
    update public.jukebox_songs
       set approved = true,
           approved_at = coalesce(approved_at, now())
     where school_id = p_school and day = v_day and song_id = v_song_id;
    return jsonb_build_object('ok', true);
  end if;

  if p_action = 'delete_wish' then
    if not public._can_staff_area(p_school, p_player, p_token, p_staff_token, 'videos') then
      return jsonb_build_object('ok', false, 'error', 'forbidden');
    end if;
    v_song_id := trim(coalesce(p_payload->>'song_id', ''));
    update public.jukebox_songs
       set deleted = true
     where school_id = p_school and day = v_day and song_id = v_song_id;
    return jsonb_build_object('ok', true);
  end if;

  if p_action = 'reset_pin' then
    if not (public._can_staff_area(p_school, p_player, p_token, p_staff_token, 'videos')
            or public._can_staff_area(p_school, p_player, p_token, p_staff_token, 'settings')) then
      return jsonb_build_object('ok', false, 'error', 'forbidden');
    end if;
    v_target_player := trim(coalesce(p_payload->>'target_player', ''));
    delete from public.player_profile_secrets where school_id = p_school and player_id = v_target_player;
    delete from public.player_sessions where school_id = p_school and player_id = v_target_player;
    delete from public.player_staff_sessions where school_id = p_school and player_id = v_target_player;
    update public.player_profiles set has_pin = false, updated_at = now() where school_id = p_school and player_id = v_target_player;
    update public.pin_reset_requests set status = 'resolved', resolved_at = now()
     where school_id = p_school and player_id = v_target_player and status = 'pending';
    return jsonb_build_object('ok', true);
  end if;

  if p_action = 'dismiss_pin_reset' then
    if not (public._can_staff_area(p_school, p_player, p_token, p_staff_token, 'videos')
            or public._can_staff_area(p_school, p_player, p_token, p_staff_token, 'settings')) then
      return jsonb_build_object('ok', false, 'error', 'forbidden');
    end if;
    v_req_id := nullif(trim(coalesce(p_payload->>'request_id', '')), '')::uuid;
    update public.pin_reset_requests set status = 'dismissed', resolved_at = now()
     where id = v_req_id and school_id = p_school and status = 'pending';
    return jsonb_build_object('ok', true);
  end if;

  if p_action = 'set_alert' then
    if not (public._can_staff_area(p_school, p_player, p_token, p_staff_token, 'announcements')
            or public._can_staff_area(p_school, p_player, p_token, p_staff_token, 'settings')) then
      return jsonb_build_object('ok', false, 'error', 'forbidden');
    end if;
    update public.settings
       set alert_active = coalesce((p_payload->>'active')::boolean, false),
           alert_text = left(trim(coalesce(p_payload->>'text', '')), 200)
     where school_id = p_school;
    return jsonb_build_object('ok', true);
  end if;

  if p_action = 'add_change' then
    if not public._can_staff_area(p_school, p_player, p_token, p_staff_token, 'changes') then
      return jsonb_build_object('ok', false, 'error', 'forbidden');
    end if;
    v_kind := coalesce(nullif(trim(coalesce(p_payload->>'kind', '')), ''), 'cancel');
    if v_kind not in ('cancel', 'substitute', 'room', 'info') then
      v_kind := 'info';
    end if;
    v_label := left(trim(coalesce(p_payload->>'lesson_label', '')), 40);
    v_text := left(trim(coalesce(p_payload->>'text', '')), 120);
    if v_label = '' and v_text = '' then
      return jsonb_build_object('ok', false, 'error', 'empty');
    end if;
    insert into public.changes(school_id, day, kind, lesson_label, text)
    values (p_school, v_day, v_kind, v_label, v_text);
    return jsonb_build_object('ok', true);
  end if;

  if p_action = 'delete_change' then
    if not public._can_staff_area(p_school, p_player, p_token, p_staff_token, 'changes') then
      return jsonb_build_object('ok', false, 'error', 'forbidden');
    end if;
    v_chg_id := nullif(trim(coalesce(p_payload->>'id', '')), '')::uuid;
    delete from public.changes where id = v_chg_id and school_id = p_school;
    return jsonb_build_object('ok', true);
  end if;

  if p_action = 'set_menu' then
    if not public._can_staff_area(p_school, p_player, p_token, p_staff_token, 'menu') then
      return jsonb_build_object('ok', false, 'error', 'forbidden');
    end if;
    v_text := left(trim(coalesce(p_payload->>'text', '')), 400);
    if v_text = '' then
      delete from public.menus where school_id = p_school and day = v_day;
    else
      insert into public.menus(school_id, day, text)
      values (p_school, v_day, v_text)
      on conflict (school_id, day)
      do update set text = excluded.text;
    end if;
    return jsonb_build_object('ok', true);
  end if;

  return jsonb_build_object('ok', false, 'error', 'unknown_action');
end $$;

-- 8. Teljes Admin felületi rang- és összeköttetés-kezelő RPC-k
create or replace function public.admin_set_player_roles(
  p_school uuid,
  p_player text,
  p_roles text[]
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_clean text[];
begin
  if not (public.can_edit(p_school, 'settings') or public.can_edit(p_school, 'videos')) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  select coalesce(array_agg(distinct x), '{}'::text[])
    into v_clean
  from unnest(coalesce(p_roles, '{}'::text[])) x
  where x in ('owner', 'admin', 'mod', 'dj', 'og', 'tester');

  update public.player_profiles
     set roles = coalesce(v_clean, '{}'::text[]),
         updated_at = now()
   where school_id = p_school and player_id = p_player;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  return jsonb_build_object('ok', true, 'roles', v_clean);
end $$;

create or replace function public.admin_link_my_profile(
  p_school uuid,
  p_player text,
  p_unlink boolean default false
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_roles text[];
begin
  if v_uid is null or not exists(
    select 1 from public.school_members m where m.school_id = p_school and m.user_id = v_uid
  ) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  if coalesce(p_unlink, false) then
    update public.player_admin_links
       set admin_user_id = null,
           updated_at = now()
     where school_id = p_school and player_id = p_player;
    delete from public.player_admin_links
     where school_id = p_school and player_id = p_player and admin_user_id is null and staff_pw_hash is null;
    return jsonb_build_object('ok', true, 'linked', false);
  end if;

  insert into public.player_admin_links(school_id, player_id, admin_user_id, updated_at)
  values (p_school, p_player, v_uid, now())
  on conflict (school_id, player_id)
  do update set
    admin_user_id = v_uid,
    updated_at = now();

  select coalesce(roles, '{}'::text[]) into v_roles
  from public.player_profiles
  where school_id = p_school and player_id = p_player;

  if found and not ('owner' = any(v_roles) or 'admin' = any(v_roles)) then
    update public.player_profiles
       set roles = array_append(v_roles, 'admin'),
           updated_at = now()
     where school_id = p_school and player_id = p_player;
  end if;

  return jsonb_build_object('ok', true, 'linked', true);
end $$;

create or replace function public.admin_set_staff_access(
  p_school uuid,
  p_player text,
  p_staff_password text,
  p_perms text[] default null,
  p_clear boolean default false
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_pw text := trim(coalesce(p_staff_password, ''));
  v_clean_perms text[];
begin
  if not (public.is_full_admin(p_school) or public.can_edit(p_school, 'settings')) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  delete from public.player_staff_sessions where school_id = p_school and player_id = p_player;

  if coalesce(p_clear, false) then
    update public.player_admin_links
       set staff_pw_hash = null,
           staff_perms = null,
           updated_at = now()
     where school_id = p_school and player_id = p_player;
    delete from public.player_admin_links
     where school_id = p_school and player_id = p_player and admin_user_id is null and staff_pw_hash is null;
    return jsonb_build_object('ok', true, 'cleared', true);
  end if;

  if length(v_pw) < 6 then
    return jsonb_build_object('ok', false, 'error', 'weak_password');
  end if;

  if p_perms is not null then
    select array_agg(distinct x)
      into v_clean_perms
    from unnest(p_perms) x
    where x in ('videos', 'changes', 'announcements', 'menu', 'settings');
  end if;

  insert into public.player_admin_links(school_id, player_id, staff_pw_hash, staff_perms, updated_at)
  values (p_school, p_player, extensions.crypt(v_pw, extensions.gen_salt('bf', 8)), v_clean_perms, now())
  on conflict (school_id, player_id)
  do update set
    staff_pw_hash = excluded.staff_pw_hash,
    staff_perms = excluded.staff_perms,
    updated_at = now();

  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_list_profile_links(
  p_school uuid
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_rows jsonb := '[]'::jsonb;
begin
  if not (public.can_edit(p_school, 'settings') or public.can_edit(p_school, 'videos')) then
    return '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'player_id', l.player_id,
    'admin_user_id', l.admin_user_id,
    'admin_email', u.email::text,
    'has_staff_pw', (l.staff_pw_hash is not null),
    'staff_perms', l.staff_perms
  )), '[]'::jsonb)
    into v_rows
  from public.player_admin_links l
  left join auth.users u on u.id = l.admin_user_id
  where l.school_id = p_school;

  return coalesce(v_rows, '[]'::jsonb);
end $$;

-- 9. Törlés/nullázás karbantartók frissítése (player_admin_links és player_staff_sessions tisztítással)
create or replace function public.admin_reset_player_pin(
  p_school uuid,
  p_player text
) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not (public.can_edit(p_school, 'videos') or public.can_edit(p_school, 'settings')) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  delete from public.player_profile_secrets where school_id = p_school and player_id = p_player;
  delete from public.player_sessions where school_id = p_school and player_id = p_player;
  delete from public.player_staff_sessions where school_id = p_school and player_id = p_player;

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

  delete from public.player_profile_secrets where school_id = p_school and player_id = p_player;
  delete from public.player_sessions where school_id = p_school and player_id = p_player;
  delete from public.player_staff_sessions where school_id = p_school and player_id = p_player;
  delete from public.player_admin_links where school_id = p_school and player_id = p_player;
  delete from public.player_account_data where school_id = p_school and player_id = p_player;
  delete from public.player_profiles where school_id = p_school and player_id = p_player;

  update public.pin_reset_requests
    set status = 'resolved',
        resolved_at = now()
    where school_id = p_school
      and player_id = p_player
      and status = 'pending';

  if p_delete_scores then
    delete from public.arena_scores where school_id = p_school and player_id = p_player;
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
  delete from public.player_staff_sessions where school_id = p_school;
  delete from public.player_admin_links where school_id = p_school;
  delete from public.player_account_data where school_id = p_school;
  delete from public.pin_reset_requests where school_id = p_school;
  delete from public.player_profiles where school_id = p_school;

  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.check_my_school_admin(uuid) from public;
revoke all on function public.resolve_linked_admin_login(uuid, text, text) from public;
revoke all on function public.verify_staff_password(uuid, text, text, text) from public;
revoke all on function public.staff_quick_action(uuid, text, text, text, text, jsonb) from public;
revoke all on function public.admin_set_player_roles(uuid, text, text[]) from public;
revoke all on function public.admin_link_my_profile(uuid, text, boolean) from public;
revoke all on function public.admin_set_staff_access(uuid, text, text, text[], boolean) from public;
revoke all on function public.admin_list_profile_links(uuid) from public;

grant execute on function public.check_my_school_admin(uuid) to authenticated;
grant execute on function public.resolve_linked_admin_login(uuid, text, text) to anon, authenticated;
grant execute on function public.verify_staff_password(uuid, text, text, text) to anon, authenticated;
grant execute on function public.staff_quick_action(uuid, text, text, text, text, jsonb) to anon, authenticated;
grant execute on function public.admin_set_player_roles(uuid, text, text[]) to authenticated;
grant execute on function public.admin_link_my_profile(uuid, text, boolean) to authenticated;
grant execute on function public.admin_set_staff_access(uuid, text, text, text[], boolean) to authenticated;
grant execute on function public.admin_list_profile_links(uuid) to authenticated;

-- Meglévő DÖK rang eltávolítása a profilokból
update public.player_profiles
   set roles = array_remove(roles, 'dok')
 where 'dok' = any(roles);
