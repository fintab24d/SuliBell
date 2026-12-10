-- 5.17: /extrak oldal központi konfigurációja (__EXTRAS__:) és Supabase Storage 'extras' bucket

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'extras',
  'extras',
  true,
  5242880,
  array['image/png', 'image/jpeg', 'image/webp', 'image/gif']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists extras_admin_write on storage.objects;
create policy extras_admin_write on storage.objects
  for all to authenticated
  using (
    bucket_id = 'extras'
    and (
      public.can_edit((storage.foldername(name))[1]::uuid, 'announcements')
      or public.can_edit((storage.foldername(name))[1]::uuid, 'settings')
    )
  )
  with check (
    bucket_id = 'extras'
    and (
      public.can_edit((storage.foldername(name))[1]::uuid, 'announcements')
      or public.can_edit((storage.foldername(name))[1]::uuid, 'settings')
    )
  );

drop policy if exists admin_write on public.announcements;
create policy admin_write on public.announcements
  for all to authenticated
  using (
    public.can_edit(school_id, 'announcements')
    or (public.can_edit(school_id, 'videos') and (text like '__RADIO__:%' or text like '__BANNED_WORDS__:%'))
    or (public.can_edit(school_id, 'settings') and (text like '__MAINT__:%' or text like '__BANNED_WORDS__:%' or text like '__TV_DISPLAY__:%' or text like '__EXTRAS__:%'))
  )
  with check (
    public.can_edit(school_id, 'announcements')
    or (public.can_edit(school_id, 'videos') and (text like '__RADIO__:%' or text like '__BANNED_WORDS__:%'))
    or (public.can_edit(school_id, 'settings') and (text like '__MAINT__:%' or text like '__BANNED_WORDS__:%' or text like '__TV_DISPLAY__:%' or text like '__EXTRAS__:%'))
  );
