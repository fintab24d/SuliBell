-- 5.15: 🔐 6 számjegyű PIN + kötelező Email 2FA (Owner, Admin, Moderátor, Tesztelő rangoknak és /admin belépéshez)

alter table public.player_profile_secrets
  add column if not exists pin_digits smallint not null default 4 check (pin_digits in (4, 6));

alter table public.player_admin_links
  add column if not exists twofa_email text;

create table if not exists public.auth_2fa_challenges (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('profile_login', 'profile_adopt', 'admin_login', 'admin_session')),
  school_id uuid references public.schools(id) on delete cascade,
  player_id text,
  admin_user_id uuid,
  target_email text not null,
  code_hash text not null,
  attempts integer not null default 0,
  used boolean not null default false,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.auth_2fa_challenges enable row level security;

create index if not exists idx_auth_2fa_challenges_expires on public.auth_2fa_challenges(expires_at);

create table if not exists public.admin_2fa_sessions (
  session_id uuid primary key,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days')
);
alter table public.admin_2fa_sessions enable row level security;

create or replace function public._requires_staff_2fa(p_roles text[])
returns boolean
language sql immutable set search_path = public as $$
  select coalesce(p_roles, '{}'::text[]) && array['owner', 'admin', 'mod', 'tester']::text[];
$$;

create or replace function public._resolve_profile_2fa_email(p_school uuid, p_player text)
returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(trim(l.twofa_email), ''), u.email::text)
  from public.player_admin_links l
  left join auth.users u on u.id = l.admin_user_id
  where l.school_id = p_school and l.player_id = p_player
  limit 1;
$$;

create or replace function public._mask_email(p_email text)
returns text
language plpgsql immutable set search_path = public as $$
declare
  v_parts text[];
  v_local text;
  v_dom text;
begin
  if p_email is null or position('@' in p_email) = 0 then
    return '***';
  end if;
  v_parts := string_to_array(trim(p_email), '@');
  v_local := v_parts[1];
  v_dom := v_parts[2];
  if length(v_local) <= 2 then
    return left(v_local, 1) || '***@' || v_dom;
  end if;
  return left(v_local, 2) || '***' || right(v_local, 1) || '@' || v_dom;
end $$;

create or replace function public.is_admin_2fa_verified()
returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := (select auth.uid());
  v_sid_txt text;
  v_sid uuid;
begin
  if v_uid is null then
    return false;
  end if;
  v_sid_txt := nullif(trim(coalesce((select auth.jwt())->>'session_id', '')), '');
  if v_sid_txt is null then
    return false;
  end if;
  begin
    v_sid := v_sid_txt::uuid;
  exception when others then
    return false;
  end;
  return exists (
    select 1
    from public.admin_2fa_sessions s
    where s.session_id = v_sid
      and s.user_id = v_uid
      and s.expires_at > now()
  );
end $$;

create or replace function public.can_edit(sid uuid, area text)
returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin_2fa_verified()
     and exists (
       select 1
       from public.school_members
       where user_id = (select auth.uid())
         and school_id = sid
         and (perms is null or area = any(perms))
     );
$$;

create or replace function public.check_my_school_admin(p_school uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := (select auth.uid());
  v_perms text[];
  v_is_member boolean := false;
  v_2fa boolean := false;
begin
  if v_uid is null or p_school is null then
    return jsonb_build_object('is_member', false, 'needs_2fa', false, 'is_full', false, 'perms', null);
  end if;

  select m.perms
    into v_perms
  from public.school_members m
  where m.school_id = p_school and m.user_id = v_uid;

  v_is_member := found;
  if not v_is_member then
    return jsonb_build_object('is_member', false, 'needs_2fa', false, 'is_full', false, 'perms', null);
  end if;

  v_2fa := public.is_admin_2fa_verified();
  return jsonb_build_object(
    'is_member', v_2fa,
    'needs_2fa', not v_2fa,
    'is_full', v_2fa and (v_perms is null),
    'perms', case when v_2fa then v_perms else null end
  );
end $$;

create or replace function public.check_my_admin_2fa()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text;
  v_is_member boolean := false;
begin
  if v_uid is null then
    return jsonb_build_object('ok', true, 'signed_in', false, 'is_member', false, 'verified', false, 'email', null);
  end if;

  select u.email::text into v_email from auth.users u where u.id = v_uid;
  select exists (select 1 from public.school_members m where m.user_id = v_uid) into v_is_member;

  return jsonb_build_object(
    'ok', true,
    'signed_in', true,
    'is_member', v_is_member,
    'verified', public.is_admin_2fa_verified(),
    'email', v_email,
    'masked_email', public._mask_email(v_email)
  );
end $$;

revoke all on function public.check_my_admin_2fa() from public;
grant execute on function public.check_my_admin_2fa() to anon, authenticated;

create or replace function public.get_player_account_state(p_school uuid, p_player text, p_token text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_prof record;
  v_data jsonb;
  v_flags record;
  v_pin_digits smallint := 4;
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

  select coalesce(s.pin_digits, 4)
    into v_pin_digits
  from public.player_profile_secrets s
  where s.school_id = p_school and s.player_id = p_player;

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
    'pin_digits', coalesce(v_pin_digits, 4),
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

create or replace function public.login_player_profile(p_school uuid, p_name text, p_pin text)
returns jsonb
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

  select player_id, player_name, has_pin, vip_tier, vip_unlocked_at, roles
    into v_prof
  from public.player_profiles
  where school_id = p_school and name_key = v_key;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  select pin_hash, pin_digits, failed_attempts, locked_until
    into v_sec
  from public.player_profile_secrets
  where school_id = p_school and player_id = v_prof.player_id;

  if not found or not v_prof.has_pin then
    return jsonb_build_object(
      'ok', false,
      'error', 'no_pin',
      'requires_2fa', public._requires_staff_2fa(v_prof.roles)
    );
  end if;

  if public._requires_staff_2fa(v_prof.roles) then
    return jsonb_build_object(
      'ok', false,
      'error', 'twofa_required',
      'name', v_prof.player_name,
      'pin_digits', coalesce(v_sec.pin_digits, 4)
    );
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
      'pin_digits', coalesce(v_sec.pin_digits, 4),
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

drop function if exists public.save_player_profile(uuid, text, text, text, text);

create or replace function public.save_player_profile(
  p_school uuid,
  p_player text,
  p_name text,
  p_pin text default null,
  p_name_key text default null,
  p_token text default null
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
  v_req_2fa boolean := false;
  v_cur_digits smallint := 4;
  v_new_digits smallint := 4;
begin
  v_name := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_key := coalesce(nullif(trim(coalesce(p_name_key, '')), ''), public.normalize_player_key(v_name));
  v_pin := trim(coalesce(p_pin, ''));

  if v_name = '' or v_key = '' or length(v_name) > 24 then
    return jsonb_build_object('ok', false, 'error', 'invalid_name');
  end if;

  select player_id, player_name, has_pin, vip_tier, vip_unlocked_at, roles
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

    if public._requires_staff_2fa(v_existing.roles) then
      return jsonb_build_object(
        'ok', false,
        'error', 'twofa_adopt_required',
        'existing_name', v_existing.player_name
      );
    end if;

    if v_pin !~ '^\d{4}$' then
      return jsonb_build_object('ok', false, 'error', 'pin_invalid');
    end if;

    insert into public.player_profile_secrets(school_id, player_id, pin_hash, pin_digits, failed_attempts, locked_until, updated_at)
      values (p_school, v_existing.player_id, extensions.crypt(v_pin, extensions.gen_salt('bf', 6)), 4, 0, null, now())
      on conflict (school_id, player_id)
      do update set
        pin_hash = excluded.pin_hash,
        pin_digits = 4,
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
      'pin_digits', 4,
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

  select player_id, has_pin, vip_tier, vip_unlocked_at, roles
    into v_mine
  from public.player_profiles
  where school_id = p_school and player_id = p_player;

  if found then
    v_req_2fa := public._requires_staff_2fa(v_mine.roles);
    select coalesce(s.pin_digits, 4) into v_cur_digits
    from public.player_profile_secrets s
    where s.school_id = p_school and s.player_id = p_player;
    v_cur_digits := coalesce(v_cur_digits, 4);

    if v_req_2fa and not public._verify_player_session(p_school, p_player, p_token) then
      return jsonb_build_object('ok', false, 'error', 'session_required');
    end if;

    if v_pin <> '' then
      if v_req_2fa then
        if v_pin !~ '^\d{6}$' then
          return jsonb_build_object('ok', false, 'error', 'pin_must_be_6');
        end if;
        v_new_digits := 6;
      else
        if v_pin !~ '^\d{4}$' then
          return jsonb_build_object('ok', false, 'error', 'pin_invalid');
        end if;
        v_new_digits := 4;
      end if;
    else
      if not v_mine.has_pin then
        return jsonb_build_object('ok', false, 'error', case when v_req_2fa then 'pin_must_be_6' else 'pin_invalid' end);
      end if;
      v_new_digits := v_cur_digits;
    end if;

    update public.player_profiles
      set player_name = v_name,
          name_key = v_key,
          has_pin = true,
          updated_at = now()
      where school_id = p_school and player_id = p_player;

    if v_pin <> '' then
      insert into public.player_profile_secrets(school_id, player_id, pin_hash, pin_digits, failed_attempts, locked_until, updated_at)
        values (p_school, p_player, extensions.crypt(v_pin, extensions.gen_salt('bf', 6)), v_new_digits, 0, null, now())
        on conflict (school_id, player_id)
        do update set
          pin_hash = excluded.pin_hash,
          pin_digits = excluded.pin_digits,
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
      'pin_digits', v_new_digits,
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

  insert into public.player_profile_secrets(school_id, player_id, pin_hash, pin_digits, failed_attempts, locked_until, updated_at)
    values (p_school, p_player, extensions.crypt(v_pin, extensions.gen_salt('bf', 6)), 4, 0, null, now())
    on conflict (school_id, player_id)
    do update set
      pin_hash = excluded.pin_hash,
      pin_digits = 4,
      failed_attempts = 0,
      locked_until = null,
      updated_at = now();

  v_token := public._issue_player_session(p_school, p_player);

  return jsonb_build_object(
    'ok', true,
    'name', v_name,
    'player_id', p_player,
    'has_pin', true,
    'pin_digits', 4,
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

revoke all on function public.save_player_profile(uuid, text, text, text, text, text) from public;
grant execute on function public.save_player_profile(uuid, text, text, text, text, text) to anon, authenticated;

create or replace function public.admin_list_profile_links(p_school uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_rows jsonb := '[]'::jsonb;
begin
  if not (public.can_edit(p_school, 'settings') or public.can_edit(p_school, 'videos')) then
    return '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'player_id', p.player_id,
    'admin_user_id', l.admin_user_id,
    'admin_email', u.email::text,
    'twofa_email', l.twofa_email,
    'effective_2fa_email', coalesce(nullif(trim(l.twofa_email), ''), u.email::text),
    'pin_digits', coalesce(s.pin_digits, 4),
    'has_staff_pw', (l.staff_pw_hash is not null),
    'staff_perms', l.staff_perms
  )), '[]'::jsonb)
    into v_rows
  from public.player_profiles p
  left join public.player_admin_links l on l.school_id = p.school_id and l.player_id = p.player_id
  left join auth.users u on u.id = l.admin_user_id
  left join public.player_profile_secrets s on s.school_id = p.school_id and s.player_id = p.player_id
  where p.school_id = p_school;

  return coalesce(v_rows, '[]'::jsonb);
end $$;

create or replace function public.admin_set_profile_2fa_email(
  p_school uuid,
  p_player text,
  p_email text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
begin
  if not (public.can_edit(p_school, 'settings') or public.can_edit(p_school, 'videos')) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_email');
  end if;

  insert into public.player_admin_links(school_id, player_id, twofa_email, updated_at)
  values (p_school, p_player, v_email, now())
  on conflict (school_id, player_id)
  do update set
    twofa_email = excluded.twofa_email,
    updated_at = now();

  return jsonb_build_object('ok', true, 'twofa_email', v_email);
end $$;

revoke all on function public.admin_set_profile_2fa_email(uuid, text, text) from public;
grant execute on function public.admin_set_profile_2fa_email(uuid, text, text) to authenticated;

-- ---- Service-role-only 2FA backend RPCs ----

create or replace function public.svc_start_profile_2fa(
  p_school uuid,
  p_name text,
  p_pin text,
  p_code text,
  p_mode text default 'login'
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_key text := public.normalize_player_key(p_name);
  v_pin text := trim(coalesce(p_pin, ''));
  v_prof record;
  v_sec record;
  v_fails int;
  v_email text;
  v_ch_id uuid;
  v_recent_at timestamptz;
  v_digits smallint := 4;
begin
  if v_key = '' then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  select player_id, player_name, has_pin, roles
    into v_prof
  from public.player_profiles
  where school_id = p_school and name_key = v_key;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  if not public._requires_staff_2fa(v_prof.roles) then
    return jsonb_build_object('ok', false, 'error', 'not_staff');
  end if;

  if p_mode = 'adopt' then
    if v_prof.has_pin then
      return jsonb_build_object('ok', false, 'error', 'pin_required');
    end if;
    if v_pin !~ '^\d{6}$' then
      return jsonb_build_object('ok', false, 'error', 'pin_must_be_6');
    end if;
    v_digits := 4;
  else
    select pin_hash, pin_digits, failed_attempts, locked_until
      into v_sec
    from public.player_profile_secrets
    where school_id = p_school and player_id = v_prof.player_id;

    if not found or not v_prof.has_pin then
      return jsonb_build_object('ok', false, 'error', 'no_pin');
    end if;

    v_digits := coalesce(v_sec.pin_digits, 4);

    if v_sec.locked_until is not null and v_sec.locked_until > now() then
      return jsonb_build_object(
        'ok', false,
        'error', 'locked',
        'retry_sec', greatest(1, ceil(extract(epoch from (v_sec.locked_until - now())))::int)
      );
    end if;

    if not (
      ((v_digits = 6 and v_pin ~ '^\d{6}$') or (v_digits = 4 and v_pin ~ '^(\d{4}|\d{6})$'))
      and extensions.crypt(v_pin, v_sec.pin_hash) = v_sec.pin_hash
    ) then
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
    end if;

    update public.player_profile_secrets
      set failed_attempts = 0,
          locked_until = null,
          updated_at = now()
      where school_id = p_school and player_id = v_prof.player_id;
  end if;

  v_email := public._resolve_profile_2fa_email(p_school, v_prof.player_id);
  if v_email is null or v_email = '' then
    return jsonb_build_object('ok', false, 'error', 'missing_2fa_email');
  end if;

  select created_at into v_recent_at
  from public.auth_2fa_challenges
  where school_id = p_school
    and player_id = v_prof.player_id
    and used = false
    and expires_at > now()
  order by created_at desc
  limit 1;

  if v_recent_at is not null and v_recent_at > now() - interval '20 seconds' then
    return jsonb_build_object(
      'ok', false,
      'error', 'cooldown',
      'retry_sec', greatest(1, ceil(extract(epoch from ((v_recent_at + interval '20 seconds') - now())))::int)
    );
  end if;

  delete from public.auth_2fa_challenges where expires_at < now() - interval '1 hour';

  insert into public.auth_2fa_challenges(kind, school_id, player_id, target_email, code_hash, expires_at)
  values (
    case when p_mode = 'adopt' then 'profile_adopt' else 'profile_login' end,
    p_school,
    v_prof.player_id,
    v_email,
    extensions.crypt(p_code, extensions.gen_salt('bf', 6)),
    now() + interval '10 minutes'
  )
  returning id into v_ch_id;

  return jsonb_build_object(
    'ok', true,
    'challenge_id', v_ch_id,
    'email', v_email,
    'masked_email', public._mask_email(v_email),
    'player_name', v_prof.player_name,
    'needs_pin_upgrade', (p_mode = 'adopt' or v_digits < 6)
  );
end $$;

create or replace function public.svc_verify_profile_2fa(
  p_challenge uuid,
  p_code text,
  p_new_pin text default null
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_ch record;
  v_prof record;
  v_sec record;
  v_new_pin text := trim(coalesce(p_new_pin, ''));
  v_code text := trim(coalesce(p_code, ''));
  v_cur_digits smallint := 4;
  v_token text;
  v_data jsonb;
  v_flags record;
begin
  select * into v_ch
  from public.auth_2fa_challenges
  where id = p_challenge and kind in ('profile_login', 'profile_adopt')
  for update;

  if not found or v_ch.used then
    return jsonb_build_object('ok', false, 'error', 'invalid_challenge');
  end if;

  if v_ch.expires_at <= now() then
    return jsonb_build_object('ok', false, 'error', 'expired');
  end if;

  if v_ch.attempts >= 5 then
    return jsonb_build_object('ok', false, 'error', 'locked');
  end if;

  if v_code !~ '^\d{6}$' or extensions.crypt(v_code, v_ch.code_hash) <> v_ch.code_hash then
    update public.auth_2fa_challenges
       set attempts = attempts + 1
     where id = p_challenge;
    return jsonb_build_object('ok', false, 'error', 'wrong_code', 'attempts_left', greatest(0, 4 - v_ch.attempts));
  end if;

  select player_id, player_name, has_pin, vip_tier, vip_unlocked_at
    into v_prof
  from public.player_profiles
  where school_id = v_ch.school_id and player_id = v_ch.player_id;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  select pin_digits into v_sec
  from public.player_profile_secrets
  where school_id = v_ch.school_id and player_id = v_ch.player_id;
  v_cur_digits := coalesce(v_sec.pin_digits, 4);

  if v_ch.kind = 'profile_adopt' or v_cur_digits < 6 then
    if v_new_pin !~ '^\d{6}$' then
      return jsonb_build_object('ok', false, 'error', 'pin_must_be_6');
    end if;

    insert into public.player_profile_secrets(school_id, player_id, pin_hash, pin_digits, failed_attempts, locked_until, updated_at)
      values (v_ch.school_id, v_ch.player_id, extensions.crypt(v_new_pin, extensions.gen_salt('bf', 6)), 6, 0, null, now())
      on conflict (school_id, player_id)
      do update set
        pin_hash = excluded.pin_hash,
        pin_digits = 6,
        failed_attempts = 0,
        locked_until = null,
        updated_at = now();

    update public.player_profiles
       set has_pin = true,
           updated_at = now()
     where school_id = v_ch.school_id and player_id = v_ch.player_id;

    v_cur_digits := 6;
  end if;

  update public.auth_2fa_challenges set used = true where id = p_challenge;

  if v_ch.kind = 'profile_adopt' then
    delete from public.player_sessions where school_id = v_ch.school_id and player_id = v_ch.player_id;
    delete from public.player_staff_sessions where school_id = v_ch.school_id and player_id = v_ch.player_id;
  end if;

  v_token := public._issue_player_session(v_ch.school_id, v_ch.player_id);

  select coalesce(data, '{}'::jsonb)
    into v_data
  from public.player_account_data
  where school_id = v_ch.school_id and player_id = v_ch.player_id;

  select * into v_flags from public._profile_staff_flags(v_ch.school_id, v_ch.player_id);

  return jsonb_build_object(
    'ok', true,
    'player_id', v_prof.player_id,
    'name', v_prof.player_name,
    'has_pin', true,
    'pin_digits', v_cur_digits,
    'adopted', (v_ch.kind = 'profile_adopt'),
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
end $$;

create or replace function public.svc_start_admin_2fa(
  p_user_id uuid,
  p_email text,
  p_kind text,
  p_code text
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_recent_at timestamptz;
  v_ch_id uuid;
begin
  if p_user_id is null or nullif(trim(coalesce(p_email, '')), '') is null then
    return jsonb_build_object('ok', false, 'error', 'missing_email');
  end if;

  if p_kind not in ('admin_login', 'admin_session') then
    return jsonb_build_object('ok', false, 'error', 'invalid_kind');
  end if;

  if not exists (select 1 from public.school_members m where m.user_id = p_user_id) then
    return jsonb_build_object('ok', false, 'error', 'not_admin');
  end if;

  select created_at into v_recent_at
  from public.auth_2fa_challenges
  where admin_user_id = p_user_id
    and kind = p_kind
    and used = false
    and expires_at > now()
  order by created_at desc
  limit 1;

  if v_recent_at is not null and v_recent_at > now() - interval '20 seconds' then
    return jsonb_build_object(
      'ok', false,
      'error', 'cooldown',
      'retry_sec', greatest(1, ceil(extract(epoch from ((v_recent_at + interval '20 seconds') - now())))::int)
    );
  end if;

  delete from public.auth_2fa_challenges where expires_at < now() - interval '1 hour';

  insert into public.auth_2fa_challenges(kind, admin_user_id, target_email, code_hash, expires_at)
  values (
    p_kind,
    p_user_id,
    trim(p_email),
    extensions.crypt(p_code, extensions.gen_salt('bf', 6)),
    now() + interval '10 minutes'
  )
  returning id into v_ch_id;

  return jsonb_build_object(
    'ok', true,
    'challenge_id', v_ch_id,
    'email', trim(p_email),
    'masked_email', public._mask_email(trim(p_email))
  );
end $$;

create or replace function public.svc_verify_admin_2fa(
  p_challenge uuid,
  p_code text,
  p_session_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_ch record;
  v_code text := trim(coalesce(p_code, ''));
begin
  select * into v_ch
  from public.auth_2fa_challenges
  where id = p_challenge and kind in ('admin_login', 'admin_session')
  for update;

  if not found or v_ch.used then
    return jsonb_build_object('ok', false, 'error', 'invalid_challenge');
  end if;

  if v_ch.expires_at <= now() then
    return jsonb_build_object('ok', false, 'error', 'expired');
  end if;

  if v_ch.attempts >= 5 then
    return jsonb_build_object('ok', false, 'error', 'locked');
  end if;

  if v_code !~ '^\d{6}$' or extensions.crypt(v_code, v_ch.code_hash) <> v_ch.code_hash then
    update public.auth_2fa_challenges
       set attempts = attempts + 1
     where id = p_challenge;
    return jsonb_build_object('ok', false, 'error', 'wrong_code', 'attempts_left', greatest(0, 4 - v_ch.attempts));
  end if;

  update public.auth_2fa_challenges set used = true where id = p_challenge;

  if p_session_id is not null and v_ch.admin_user_id is not null then
    insert into public.admin_2fa_sessions(session_id, user_id, expires_at)
    values (p_session_id, v_ch.admin_user_id, now() + interval '30 days')
    on conflict (session_id)
    do update set user_id = excluded.user_id, expires_at = excluded.expires_at;
  end if;

  return jsonb_build_object(
    'ok', true,
    'kind', v_ch.kind,
    'user_id', v_ch.admin_user_id,
    'email', v_ch.target_email
  );
end $$;

create or replace function public.svc_mark_admin_session_2fa(
  p_session_id uuid,
  p_user_id uuid
) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_session_id is null or p_user_id is null then
    return;
  end if;
  delete from public.admin_2fa_sessions where expires_at < now();
  insert into public.admin_2fa_sessions(session_id, user_id, expires_at)
  values (p_session_id, p_user_id, now() + interval '30 days')
  on conflict (session_id)
  do update set user_id = excluded.user_id, expires_at = excluded.expires_at;
end $$;

create or replace function public.svc_resend_2fa(
  p_challenge uuid,
  p_new_code text
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_ch record;
begin
  select * into v_ch
  from public.auth_2fa_challenges
  where id = p_challenge
  for update;

  if not found or v_ch.used then
    return jsonb_build_object('ok', false, 'error', 'invalid_challenge');
  end if;

  if v_ch.created_at > now() - interval '20 seconds' then
    return jsonb_build_object(
      'ok', false,
      'error', 'cooldown',
      'retry_sec', greatest(1, ceil(extract(epoch from ((v_ch.created_at + interval '20 seconds') - now())))::int)
    );
  end if;

  update public.auth_2fa_challenges
     set code_hash = extensions.crypt(p_new_code, extensions.gen_salt('bf', 6)),
         attempts = 0,
         created_at = now(),
         expires_at = now() + interval '10 minutes'
   where id = p_challenge;

  return jsonb_build_object(
    'ok', true,
    'email', v_ch.target_email,
    'masked_email', public._mask_email(v_ch.target_email),
    'kind', v_ch.kind
  );
end $$;

revoke all on function public.svc_start_profile_2fa(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.svc_verify_profile_2fa(uuid, text, text) from public, anon, authenticated;
revoke all on function public.svc_start_admin_2fa(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.svc_verify_admin_2fa(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.svc_mark_admin_session_2fa(uuid, uuid) from public, anon, authenticated;
revoke all on function public.svc_resend_2fa(uuid, text) from public, anon, authenticated;

grant execute on function public.svc_start_profile_2fa(uuid, text, text, text, text) to service_role;
grant execute on function public.svc_verify_profile_2fa(uuid, text, text) to service_role;
grant execute on function public.svc_start_admin_2fa(uuid, text, text, text) to service_role;
grant execute on function public.svc_verify_admin_2fa(uuid, text, uuid) to service_role;
grant execute on function public.svc_mark_admin_session_2fa(uuid, uuid) to service_role;
grant execute on function public.svc_resend_2fa(uuid, text) to service_role;
