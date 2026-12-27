-- 5.23: Biztonsági javítások
--   1. Diákprofil átvételének lezárása: PIN-nel védett profil (diák és stáb egyaránt) csak érvényes munkamenettel módosítható.
--   2. Régi, nem használt claim_player_name és az 5 paraméteres save_player_profile eltávolítása.
--   3. Belső 2FA/e-mail segédfüggvények és táblák elzárása anon/authenticated elől (csak service_role érheti el).

-- 1) Régi, felesleges függvények visszavonása és törlése
revoke all on function public.claim_player_name(uuid, text, text, text) from public, anon, authenticated;
drop function if exists public.claim_player_name(uuid, text, text, text);
drop function if exists public.save_player_profile(uuid, text, text, text, text);

-- 2) save_player_profile (6 paraméter): minden PIN-nel védett profil módosításához érvényes munkamenet kell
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

    if (v_mine.has_pin or v_req_2fa) and not public._verify_player_session(p_school, p_player, p_token) then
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

-- 3) Belső e-mail / 2FA segédfüggvények és táblák elzárása anon és authenticated elől
revoke all on function public._resolve_profile_2fa_email(uuid, text) from public, anon, authenticated;
grant execute on function public._resolve_profile_2fa_email(uuid, text) to service_role;

revoke all on function public._mask_email(text) from public, anon, authenticated;
grant execute on function public._mask_email(text) to service_role;

revoke all on function public._requires_staff_2fa(text[]) from public, anon, authenticated;
grant execute on function public._requires_staff_2fa(text[]) to service_role;

revoke all on function public._profile_staff_flags(uuid, text) from public, anon, authenticated;

revoke all on public.auth_2fa_challenges, public.admin_2fa_sessions from public, anon, authenticated;
