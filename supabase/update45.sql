-- SuliBell update45.sql: Supabase teljesítmény- és RLS-optimalizáció
-- 1. Hiányzó idegen kulcs indexek (unindexed_foreign_keys -> 0)
-- 2. auth_rls_initplan javítások ((select auth.uid()) használata)
-- 3. Átfedő FOR ALL admin policy-k szétbontása INSERT/UPDATE/DELETE szabályokra (multiple_permissive_policies -> 0)
-- 4. normalize_player_key search_path rögzítése + lejárt 2FA challenge takarítás + ANALYZE

-- ==================== 1. HIÁNYZÓ FK INDEXEK ====================
create index if not exists idx_auth_2fa_challenges_school_id on public.auth_2fa_challenges (school_id);
create index if not exists idx_player_admin_links_admin_user_id on public.player_admin_links (admin_user_id);
create index if not exists idx_schedule_dates_schedule_id on public.schedule_dates (schedule_id);
create index if not exists idx_school_members_school_id on public.school_members (school_id);

-- ==================== 2. AUTH RLS INITPLAN JAVÍTÁSOK ====================
drop policy if exists own_membership on public.school_members;
create policy own_membership on public.school_members
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "School members can view visit stats" on public.visit_stats;
create policy "School members can view visit stats" on public.visit_stats
  for select to authenticated
  using (
    exists (
      select 1
      from public.school_members m
      where m.school_id = visit_stats.school_id
        and m.user_id = (select auth.uid())
    )
  );

-- ==================== 3. ÁTFEDŐ ADMIN POLICY-K SZÉTBONTÁSA ====================
-- announcements
drop policy if exists admin_write on public.announcements;
create policy admin_insert on public.announcements
  for insert to authenticated
  with check (
    can_edit(school_id, 'announcements'::text)
    or (can_edit(school_id, 'videos'::text) and ((text ~~ '__RADIO__:%'::text) or (text ~~ '__BANNED_WORDS__:%'::text)))
    or (can_edit(school_id, 'settings'::text) and ((text ~~ '__MAINT__:%'::text) or (text ~~ '__BANNED_WORDS__:%'::text) or (text ~~ '__TV_DISPLAY__:%'::text) or (text ~~ '__EXTRAS__:%'::text) or (text ~~ '__APP_CONFIG__:%'::text)))
  );
create policy admin_update on public.announcements
  for update to authenticated
  using (
    can_edit(school_id, 'announcements'::text)
    or (can_edit(school_id, 'videos'::text) and ((text ~~ '__RADIO__:%'::text) or (text ~~ '__BANNED_WORDS__:%'::text)))
    or (can_edit(school_id, 'settings'::text) and ((text ~~ '__MAINT__:%'::text) or (text ~~ '__BANNED_WORDS__:%'::text) or (text ~~ '__TV_DISPLAY__:%'::text) or (text ~~ '__EXTRAS__:%'::text) or (text ~~ '__APP_CONFIG__:%'::text)))
  )
  with check (
    can_edit(school_id, 'announcements'::text)
    or (can_edit(school_id, 'videos'::text) and ((text ~~ '__RADIO__:%'::text) or (text ~~ '__BANNED_WORDS__:%'::text)))
    or (can_edit(school_id, 'settings'::text) and ((text ~~ '__MAINT__:%'::text) or (text ~~ '__BANNED_WORDS__:%'::text) or (text ~~ '__TV_DISPLAY__:%'::text) or (text ~~ '__EXTRAS__:%'::text) or (text ~~ '__APP_CONFIG__:%'::text)))
  );
create policy admin_delete on public.announcements
  for delete to authenticated
  using (
    can_edit(school_id, 'announcements'::text)
    or (can_edit(school_id, 'videos'::text) and ((text ~~ '__RADIO__:%'::text) or (text ~~ '__BANNED_WORDS__:%'::text)))
    or (can_edit(school_id, 'settings'::text) and ((text ~~ '__MAINT__:%'::text) or (text ~~ '__BANNED_WORDS__:%'::text) or (text ~~ '__TV_DISPLAY__:%'::text) or (text ~~ '__EXTRAS__:%'::text) or (text ~~ '__APP_CONFIG__:%'::text)))
  );

-- break_videos
drop policy if exists bv_admin on public.break_videos;
create policy bv_admin_insert on public.break_videos
  for insert to authenticated
  with check (can_edit(school_id, 'videos'::text));
create policy bv_admin_update on public.break_videos
  for update to authenticated
  using (can_edit(school_id, 'videos'::text))
  with check (can_edit(school_id, 'videos'::text));
create policy bv_admin_delete on public.break_videos
  for delete to authenticated
  using (can_edit(school_id, 'videos'::text));

-- changes
drop policy if exists admin_write on public.changes;
create policy admin_insert on public.changes
  for insert to authenticated
  with check (can_edit(school_id, 'changes'::text));
create policy admin_update on public.changes
  for update to authenticated
  using (can_edit(school_id, 'changes'::text))
  with check (can_edit(school_id, 'changes'::text));
create policy admin_delete on public.changes
  for delete to authenticated
  using (can_edit(school_id, 'changes'::text));

-- closed_days
drop policy if exists admin_write on public.closed_days;
create policy admin_insert on public.closed_days
  for insert to authenticated
  with check (can_edit(school_id, 'calendar'::text));
create policy admin_update on public.closed_days
  for update to authenticated
  using (can_edit(school_id, 'calendar'::text))
  with check (can_edit(school_id, 'calendar'::text));
create policy admin_delete on public.closed_days
  for delete to authenticated
  using (can_edit(school_id, 'calendar'::text));

-- countdowns
drop policy if exists admin_write on public.countdowns;
create policy admin_insert on public.countdowns
  for insert to authenticated
  with check (can_edit(school_id, 'calendar'::text));
create policy admin_update on public.countdowns
  for update to authenticated
  using (can_edit(school_id, 'calendar'::text))
  with check (can_edit(school_id, 'calendar'::text));
create policy admin_delete on public.countdowns
  for delete to authenticated
  using (can_edit(school_id, 'calendar'::text));

-- jukebox_songs
drop policy if exists jukebox_songs_admin on public.jukebox_songs;
create policy jukebox_songs_admin_insert on public.jukebox_songs
  for insert to authenticated
  with check (can_edit(school_id, 'videos'::text) or can_edit(school_id, 'music_mod'::text));
create policy jukebox_songs_admin_update on public.jukebox_songs
  for update to authenticated
  using (can_edit(school_id, 'videos'::text) or can_edit(school_id, 'music_mod'::text))
  with check (can_edit(school_id, 'videos'::text) or can_edit(school_id, 'music_mod'::text));
create policy jukebox_songs_admin_delete on public.jukebox_songs
  for delete to authenticated
  using (can_edit(school_id, 'videos'::text) or can_edit(school_id, 'music_mod'::text));

-- lessons
drop policy if exists admin_write on public.lessons;
create policy admin_insert on public.lessons
  for insert to authenticated
  with check (can_edit((select s.school_id from public.schedules s where s.id = lessons.schedule_id), 'schedules'::text));
create policy admin_update on public.lessons
  for update to authenticated
  using (can_edit((select s.school_id from public.schedules s where s.id = lessons.schedule_id), 'schedules'::text))
  with check (can_edit((select s.school_id from public.schedules s where s.id = lessons.schedule_id), 'schedules'::text));
create policy admin_delete on public.lessons
  for delete to authenticated
  using (can_edit((select s.school_id from public.schedules s where s.id = lessons.schedule_id), 'schedules'::text));

-- menus
drop policy if exists admin_write on public.menus;
create policy admin_insert on public.menus
  for insert to authenticated
  with check (can_edit(school_id, 'menu'::text));
create policy admin_update on public.menus
  for update to authenticated
  using (can_edit(school_id, 'menu'::text))
  with check (can_edit(school_id, 'menu'::text));
create policy admin_delete on public.menus
  for delete to authenticated
  using (can_edit(school_id, 'menu'::text));

-- polls
drop policy if exists polls_admin on public.polls;
create policy polls_admin_insert on public.polls
  for insert to authenticated
  with check (can_edit(school_id, 'polls'::text));
create policy polls_admin_update on public.polls
  for update to authenticated
  using (can_edit(school_id, 'polls'::text))
  with check (can_edit(school_id, 'polls'::text));
create policy polls_admin_delete on public.polls
  for delete to authenticated
  using (can_edit(school_id, 'polls'::text));

-- schedule_dates
drop policy if exists admin_write on public.schedule_dates;
create policy admin_insert on public.schedule_dates
  for insert to authenticated
  with check (can_edit(school_id, 'calendar'::text));
create policy admin_update on public.schedule_dates
  for update to authenticated
  using (can_edit(school_id, 'calendar'::text))
  with check (can_edit(school_id, 'calendar'::text));
create policy admin_delete on public.schedule_dates
  for delete to authenticated
  using (can_edit(school_id, 'calendar'::text));

-- schedules
drop policy if exists admin_write on public.schedules;
create policy admin_insert on public.schedules
  for insert to authenticated
  with check (can_edit(school_id, 'schedules'::text));
create policy admin_update on public.schedules
  for update to authenticated
  using (can_edit(school_id, 'schedules'::text))
  with check (can_edit(school_id, 'schedules'::text));
create policy admin_delete on public.schedules
  for delete to authenticated
  using (can_edit(school_id, 'schedules'::text));

-- schools
drop policy if exists admin_write on public.schools;
create policy admin_insert on public.schools
  for insert to authenticated
  with check (is_full_admin(id));
create policy admin_update on public.schools
  for update to authenticated
  using (is_full_admin(id))
  with check (is_full_admin(id));
create policy admin_delete on public.schools
  for delete to authenticated
  using (is_full_admin(id));

-- settings
drop policy if exists admin_write on public.settings;
create policy admin_insert on public.settings
  for insert to authenticated
  with check (can_edit(school_id, 'settings'::text));
create policy admin_update on public.settings
  for update to authenticated
  using (can_edit(school_id, 'settings'::text))
  with check (can_edit(school_id, 'settings'::text));
create policy admin_delete on public.settings
  for delete to authenticated
  using (can_edit(school_id, 'settings'::text));

-- study_materials (study_materials_select már kezeli az admin olvasást is)
drop policy if exists study_materials_admin_all on public.study_materials;
create policy study_materials_admin_insert on public.study_materials
  for insert to authenticated
  with check (can_edit(school_id, 'announcements'::text) or can_edit(school_id, 'settings'::text));
create policy study_materials_admin_update on public.study_materials
  for update to authenticated
  using (can_edit(school_id, 'announcements'::text) or can_edit(school_id, 'settings'::text))
  with check (can_edit(school_id, 'announcements'::text) or can_edit(school_id, 'settings'::text));
create policy study_materials_admin_delete on public.study_materials
  for delete to authenticated
  using (can_edit(school_id, 'announcements'::text) or can_edit(school_id, 'settings'::text));

-- supporters
drop policy if exists supporters_public_read_approved on public.supporters;
create policy supporters_public_read_approved on public.supporters
  for select to anon, authenticated
  using (
    is_approved = true
    or exists (
      select 1
      from public.school_members m
      where m.user_id = (select auth.uid())
    )
  );
drop policy if exists supporters_admin_manage on public.supporters;
create policy supporters_admin_insert on public.supporters
  for insert to authenticated
  with check (
    exists (
      select 1
      from public.school_members m
      where m.user_id = (select auth.uid())
    )
  );
create policy supporters_admin_update on public.supporters
  for update to authenticated
  using (
    exists (
      select 1
      from public.school_members m
      where m.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1
      from public.school_members m
      where m.user_id = (select auth.uid())
    )
  );
create policy supporters_admin_delete on public.supporters
  for delete to authenticated
  using (
    exists (
      select 1
      from public.school_members m
      where m.user_id = (select auth.uid())
    )
  );

-- ==================== 4. BIZTONSÁGI ÉS KARBANTARTÁSI TISZTÍTÁS ====================
alter function public.normalize_player_key(text) set search_path = pg_catalog;
delete from public.auth_2fa_challenges where expires_at < now() - interval '1 day';
analyze;
