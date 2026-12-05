-- 5.14: 🚀 Béta funkciók élesítése & Éles karbantartás vezérlés (/teszteles & /admin)
-- Kizárólag PIN-azonosított 'owner' rangú tulajdonos vagy 'settings' jogosultságú Supabase admin hívhatja.

create or replace function public.owner_release_action(
  p_school uuid,
  p_player text,
  p_token text,
  p_action text,
  p_payload jsonb default '{}'::jsonb
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_auth_uid uuid := (select auth.uid());
  v_is_admin_settings boolean := false;
  v_is_owner boolean := false;
  v_roles text[] := '{}'::text[];
  v_existing_ids uuid[];
  v_now_ms bigint := floor(extract(epoch from now()) * 1000)::bigint;
  v_live_ids jsonb := '[]'::jsonb;
  v_elem text;
  v_clean_arr text[] := '{}'::text[];
  v_beta_obj jsonb;
  v_main boolean := false;
  v_tv boolean := false;
  v_text text;
  v_main_starts bigint := null;
  v_tv_starts bigint := null;
  v_reload_at bigint := null;
  v_maint_obj jsonb;
begin
  if p_school is null then
    return jsonb_build_object('ok', false, 'error', 'missing_school');
  end if;

  if v_auth_uid is not null then
    v_is_admin_settings := public.can_edit(p_school, 'settings');
  end if;

  if public._verify_player_session(p_school, p_player, p_token) then
    select coalesce(pp.roles, '{}'::text[])
      into v_roles
    from public.player_profiles pp
    where pp.school_id = p_school and pp.player_id = p_player;
    v_is_owner := 'owner' = any(coalesce(v_roles, '{}'::text[]));
  end if;

  if not v_is_owner and not v_is_admin_settings then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  if p_action = 'set_beta' then
    if jsonb_typeof(p_payload->'liveIds') = 'array' then
      for v_elem in
        select jsonb_array_elements_text(p_payload->'liveIds')
        limit 64
      loop
        v_elem := trim(coalesce(v_elem, ''));
        if v_elem ~ '^[a-z0-9_-]{1,48}$' and not (v_elem = any(v_clean_arr)) then
          v_clean_arr := array_append(v_clean_arr, v_elem);
        end if;
      end loop;
    end if;

    v_live_ids := to_jsonb(v_clean_arr);
    v_beta_obj := jsonb_build_object(
      'liveIds', v_live_ids,
      'updatedAt', v_now_ms
    );

    select array_agg(id) into v_existing_ids
    from public.announcements
    where school_id = p_school and text like '__BETA__:%';

    if v_existing_ids is not null and array_length(v_existing_ids, 1) >= 1 then
      if array_length(v_existing_ids, 1) > 1 then
        delete from public.announcements
        where school_id = p_school and id = any(v_existing_ids[2:array_length(v_existing_ids, 1)]);
      end if;
      update public.announcements
         set text = '__BETA__:' || v_beta_obj::text,
             active_until = null
       where id = v_existing_ids[1];
    else
      insert into public.announcements(school_id, text, active_until)
      values (p_school, '__BETA__:' || v_beta_obj::text, null);
    end if;

    return jsonb_build_object('ok', true, 'beta', v_beta_obj);
  end if;

  if p_action = 'set_live_maint' then
    v_main := coalesce((p_payload->>'main')::boolean, false);
    v_tv := coalesce((p_payload->>'tv')::boolean, false);
    v_text := coalesce(
      nullif(left(trim(coalesce(p_payload->>'text', '')), 240), ''),
      'Az oldal jelenleg frissül, kérjük várj néhány pillanatot…'
    );

    begin
      if (p_payload ? 'mainStartsAt') and coalesce(p_payload->>'mainStartsAt', '') ~ '^\d+$' then
        v_main_starts := (p_payload->>'mainStartsAt')::bigint;
      end if;
    exception when others then v_main_starts := null;
    end;

    begin
      if (p_payload ? 'tvStartsAt') and coalesce(p_payload->>'tvStartsAt', '') ~ '^\d+$' then
        v_tv_starts := (p_payload->>'tvStartsAt')::bigint;
      end if;
    exception when others then v_tv_starts := null;
    end;

    begin
      if (p_payload ? 'reloadAt') and coalesce(p_payload->>'reloadAt', '') ~ '^\d+$' then
        v_reload_at := (p_payload->>'reloadAt')::bigint;
      end if;
    exception when others then v_reload_at := null;
    end;

    if not v_main or coalesce(v_main_starts, 0) <= 0 then
      v_main_starts := null;
    end if;
    if not v_tv or coalesce(v_tv_starts, 0) <= 0 then
      v_tv_starts := null;
    end if;
    if coalesce(v_reload_at, 0) <= 0 then
      v_reload_at := null;
    end if;

    v_maint_obj := jsonb_build_object(
      'main', v_main,
      'tv', v_tv,
      'text', v_text
    );
    if v_main_starts is not null then
      v_maint_obj := v_maint_obj || jsonb_build_object('mainStartsAt', v_main_starts);
    end if;
    if v_tv_starts is not null then
      v_maint_obj := v_maint_obj || jsonb_build_object('tvStartsAt', v_tv_starts);
    end if;
    if v_reload_at is not null then
      v_maint_obj := v_maint_obj || jsonb_build_object('reloadAt', v_reload_at);
    end if;

    delete from public.announcements
    where school_id = p_school and text like '__MAINT__:%';

    if v_main or v_tv or v_reload_at is not null then
      insert into public.announcements(school_id, text, active_until)
      values (p_school, '__MAINT__:' || v_maint_obj::text, null);
    end if;

    return jsonb_build_object('ok', true, 'maint', v_maint_obj);
  end if;

  return jsonb_build_object('ok', false, 'error', 'unknown_action');
end $$;

revoke all on function public.owner_release_action(uuid, text, text, text, jsonb) from public;
grant execute on function public.owner_release_action(uuid, text, text, text, jsonb) to anon, authenticated;
