-- 5.13: 🎧 SuliDJ zenevezérlés (élő számcsere, sorba tétel jóváhagyás nélkül, sor szerkesztés/törlés, SuliRádió bővítés)

create or replace function public.dj_music_action(
  p_school uuid,
  p_player text,
  p_token text,
  p_action text,
  p_payload jsonb default '{}'::jsonb
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_auth_uid uuid := auth.uid();
  v_is_admin_music boolean := false;
  v_is_dj boolean := false;
  v_dj_name text := 'SuliDJ';
  v_roles text[] := '{}'::text[];
  v_day date := coalesce(nullif(trim(coalesce(p_payload->>'day', '')), '')::date, (now() at time zone 'Europe/Budapest')::date);
  v_title text;
  v_yt text;
  v_by text;
  v_dur integer;
  v_id text;
  v_consume_id text;
  v_now_ms bigint := floor(extract(epoch from now()) * 1000)::bigint;
  v_dj_obj jsonb;
  v_radio_raw text;
  v_radio_arr jsonb := '[]'::jsonb;
  v_existing_ids uuid[];
  v_new_track jsonb;
begin
  if p_school is null then
    return jsonb_build_object('ok', false, 'error', 'missing_school');
  end if;

  if v_auth_uid is not null then
    v_is_admin_music := public.can_edit(p_school, 'videos') or public.can_edit(p_school, 'music_mod');
  end if;

  if public._verify_player_session(p_school, p_player, p_token) then
    select coalesce(pp.roles, '{}'::text[]), coalesce(nullif(trim(pp.player_name), ''), 'SuliDJ')
      into v_roles, v_dj_name
    from public.player_profiles pp
    where pp.school_id = p_school and pp.player_id = p_player;
    v_is_dj := 'dj' = any(coalesce(v_roles, '{}'::text[]));
  end if;

  if not v_is_dj and not v_is_admin_music then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  v_by := coalesce(nullif(left(trim(coalesce(p_payload->>'by', '')), 32), ''), v_dj_name);

  if p_action = 'play_now' then
    v_title := left(trim(coalesce(p_payload->>'title', '')), 100);
    v_yt := trim(coalesce(p_payload->>'yt_id', ''));
    if length(v_title) = 0 or v_yt !~ '^[A-Za-z0-9_-]{11}$' then
      return jsonb_build_object('ok', false, 'error', 'invalid_track');
    end if;
    v_dur := greatest(30, least(900, coalesce(nullif(trim(coalesce(p_payload->>'dur', '')), '')::integer, 240)));
    v_id := coalesce(nullif(trim(coalesce(p_payload->>'id', '')), ''), 'dj-now-' || substr(md5(random()::text || clock_timestamp()::text), 1, 8));
    v_dj_obj := jsonb_build_object(
      'id', v_id,
      'day', v_day::text,
      'title', v_title,
      'ytId', v_yt,
      'by', v_by,
      'startedAtMs', v_now_ms,
      'dur', v_dur
    );

    select array_agg(id) into v_existing_ids
    from public.announcements
    where school_id = p_school and text like '__DJ_NOW__:%';

    if v_existing_ids is not null and array_length(v_existing_ids, 1) >= 1 then
      if array_length(v_existing_ids, 1) > 1 then
        delete from public.announcements
        where school_id = p_school and id = any(v_existing_ids[2:array_length(v_existing_ids, 1)]);
      end if;
      update public.announcements
         set text = '__DJ_NOW__:' || v_dj_obj::text,
             active_until = null
       where id = v_existing_ids[1];
    else
      insert into public.announcements(school_id, text, active_until)
      values (p_school, '__DJ_NOW__:' || v_dj_obj::text, null);
    end if;

    v_consume_id := trim(coalesce(p_payload->>'consume_wish_id', ''));
    if length(v_consume_id) > 0 then
      update public.jukebox_songs
         set deleted = true
       where school_id = p_school and day = v_day and song_id = v_consume_id;
    end if;

    return jsonb_build_object('ok', true, 'dj_now', v_dj_obj);
  end if;

  if p_action = 'clear_now' then
    delete from public.announcements
    where school_id = p_school and text like '__DJ_NOW__:%';
    return jsonb_build_object('ok', true);
  end if;

  if p_action = 'add_song' then
    v_title := left(trim(coalesce(p_payload->>'title', '')), 80);
    v_yt := trim(coalesce(p_payload->>'yt_id', ''));
    if length(v_title) = 0 or v_yt !~ '^[A-Za-z0-9_-]{11}$' then
      return jsonb_build_object('ok', false, 'error', 'invalid_track');
    end if;
    v_id := coalesce(nullif(trim(coalesce(p_payload->>'song_id', '')), ''), 'dj-' || substr(md5(random()::text || clock_timestamp()::text), 1, 8));

    insert into public.jukebox_songs(
      school_id, day, song_id, title, requester, yt_id, media_url, kind, votes, deleted, approved, approved_at, is_vip
    )
    values (
      p_school, v_day, v_id, v_title, v_by, v_yt, null, 'music', 1, false, true, now(), false
    )
    on conflict (school_id, day, song_id) do update
      set title = excluded.title,
          requester = excluded.requester,
          yt_id = excluded.yt_id,
          deleted = false,
          approved = true,
          approved_at = coalesce(jukebox_songs.approved_at, now());

    return jsonb_build_object('ok', true, 'song_id', v_id);
  end if;

  if p_action = 'edit_song' then
    v_id := trim(coalesce(p_payload->>'song_id', ''));
    v_title := left(trim(coalesce(p_payload->>'title', '')), 80);
    v_yt := trim(coalesce(p_payload->>'yt_id', ''));
    if length(v_id) = 0 or length(v_title) = 0 then
      return jsonb_build_object('ok', false, 'error', 'invalid_track');
    end if;
    if length(v_yt) > 0 and v_yt !~ '^[A-Za-z0-9_-]{11}$' then
      return jsonb_build_object('ok', false, 'error', 'invalid_yt');
    end if;

    update public.jukebox_songs
       set title = v_title,
           yt_id = case when length(v_yt) > 0 then v_yt else yt_id end
     where school_id = p_school and day = v_day and song_id = v_id;

    if not found then
      return jsonb_build_object('ok', false, 'error', 'not_found');
    end if;
    return jsonb_build_object('ok', true);
  end if;

  if p_action = 'approve_song' then
    v_id := trim(coalesce(p_payload->>'song_id', ''));
    if length(v_id) = 0 then
      return jsonb_build_object('ok', false, 'error', 'missing_id');
    end if;
    update public.jukebox_songs
       set approved = true,
           approved_at = coalesce(approved_at, now()),
           deleted = false
     where school_id = p_school and day = v_day and song_id = v_id;
    return jsonb_build_object('ok', true);
  end if;

  if p_action = 'delete_song' then
    v_id := trim(coalesce(p_payload->>'song_id', ''));
    if length(v_id) = 0 then
      return jsonb_build_object('ok', false, 'error', 'missing_id');
    end if;
    update public.jukebox_songs
       set deleted = true
     where school_id = p_school and day = v_day and song_id = v_id;
    return jsonb_build_object('ok', true);
  end if;

  if p_action = 'add_radio' then
    v_title := left(trim(coalesce(p_payload->>'title', '')), 100);
    v_yt := trim(coalesce(p_payload->>'yt_id', ''));
    if length(v_title) = 0 or v_yt !~ '^[A-Za-z0-9_-]{11}$' then
      return jsonb_build_object('ok', false, 'error', 'invalid_track');
    end if;

    select array_agg(id), min(text) into v_existing_ids, v_radio_raw
    from public.announcements
    where school_id = p_school and text like '__RADIO__:%';

    if v_radio_raw is not null and length(v_radio_raw) > length('__RADIO__:') then
      begin
        v_radio_arr := substr(v_radio_raw, length('__RADIO__:') + 1)::jsonb;
        if jsonb_typeof(v_radio_arr) <> 'array' then
          v_radio_arr := '[]'::jsonb;
        end if;
      exception when others then
        v_radio_arr := '[]'::jsonb;
      end;
    end if;

    if exists (
      select 1 from jsonb_array_elements(v_radio_arr) elem
      where elem->>'ytId' = v_yt
    ) then
      return jsonb_build_object('ok', false, 'error', 'duplicate');
    end if;

    if jsonb_array_length(v_radio_arr) >= 80 then
      return jsonb_build_object('ok', false, 'error', 'radio_full');
    end if;

    v_new_track := jsonb_build_object(
      'id', 'r-custom-' || v_yt,
      'title', v_title,
      'ytId', v_yt,
      'tier', 'custom',
      'addedBy', v_by,
      'addedAt', v_now_ms
    );
    v_radio_arr := v_radio_arr || jsonb_build_array(v_new_track);

    if v_existing_ids is not null and array_length(v_existing_ids, 1) >= 1 then
      if array_length(v_existing_ids, 1) > 1 then
        delete from public.announcements
        where school_id = p_school and id = any(v_existing_ids[2:array_length(v_existing_ids, 1)]);
      end if;
      update public.announcements
         set text = '__RADIO__:' || v_radio_arr::text,
             active_until = null
       where id = v_existing_ids[1];
    else
      insert into public.announcements(school_id, text, active_until)
      values (p_school, '__RADIO__:' || v_radio_arr::text, null);
    end if;

    return jsonb_build_object('ok', true);
  end if;

  return jsonb_build_object('ok', false, 'error', 'unknown_action');
end $$;

revoke all on function public.dj_music_action(uuid, text, text, text, jsonb) from public;
grant execute on function public.dj_music_action(uuid, text, text, text, jsonb) to anon, authenticated;
