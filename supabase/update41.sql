-- 5.19: 💻 Fejlesztő ('dev') rang támogatása a játékosrangokban, stáb/admin jogosultságokban és a kötelező 2FA-ban
-- A 'dev' rang hozzáfér a Tesztelő Laborhoz (/teszteles) és az Admin gyorsmenühöz,
-- valamint 6 jegyű PIN-t + Email 2FA-t igényel, de a tulajdonosi élesítést (owner_release_action) nem kapja meg.

create or replace function public._requires_staff_2fa(p_roles text[])
returns boolean
language sql immutable set search_path = public as $$
  select coalesce(p_roles, '{}'::text[]) && array['owner', 'dev', 'admin', 'mod', 'tester']::text[];
$$;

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
  is_admin_unlocked := has_linked_admin or ('owner' = any(roles)) or ('dev' = any(roles)) or ('admin' = any(roles));
  has_staff_access := is_admin_unlocked or has_staff_pw or ('mod' = any(roles));
  return next;
end $$;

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
  where x in ('owner', 'dev', 'admin', 'mod', 'dj', 'og', 'tester');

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

  if found and not ('owner' = any(v_roles) or 'dev' = any(v_roles) or 'admin' = any(v_roles)) then
    update public.player_profiles
       set roles = array_append(v_roles, 'admin'),
           updated_at = now()
     where school_id = p_school and player_id = p_player;
  end if;

  return jsonb_build_object('ok', true, 'linked', true);
end $$;
