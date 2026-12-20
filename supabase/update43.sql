-- 5.21: 📚 Tananyagok & Kötelező Olvasmányok (/tananyagok), diák-beküldés és 'helper' (Segítő) rang

create table if not exists public.study_materials (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  slug text,
  title text not null,
  author_or_topic text not null default '',
  subject text not null default 'literature' check (subject in ('literature', 'history', 'math', 'language', 'other')),
  grades text[] not null default array['9']::text[],
  summary text not null default '',
  key_points jsonb not null default '[]'::jsonb,
  characters jsonb not null default '[]'::jsonb,
  video_url text not null default '',
  video_label text not null default '',
  pdf_url text not null default '',
  epub_url text not null default '',
  audio_url text not null default '',
  extra_url text not null default '',
  extra_label text not null default '',
  quiz jsonb not null default '[]'::jsonb,
  approved boolean not null default true,
  hidden boolean not null default false,
  submitted_by_name text,
  submitted_by_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_study_materials_school_approved
  on public.study_materials (school_id, approved, created_at desc);

create unique index if not exists idx_study_materials_school_slug
  on public.study_materials (school_id, slug)
  where slug is not null;

alter table public.study_materials enable row level security;

drop policy if exists study_materials_select on public.study_materials;
create policy study_materials_select on public.study_materials
  for select to anon, authenticated
  using (
    approved = true
    or public.can_edit(school_id, 'announcements')
    or public.can_edit(school_id, 'settings')
  );

drop policy if exists study_materials_admin_all on public.study_materials;
create policy study_materials_admin_all on public.study_materials
  for all to authenticated
  using (
    public.can_edit(school_id, 'announcements')
    or public.can_edit(school_id, 'settings')
  )
  with check (
    public.can_edit(school_id, 'announcements')
    or public.can_edit(school_id, 'settings')
  );

create or replace function public.submit_study_material(
  p_school uuid,
  p_title text,
  p_author_or_topic text default '',
  p_subject text default 'other',
  p_grades text[] default array['9']::text[],
  p_summary text default '',
  p_key_points jsonb default '[]'::jsonb,
  p_characters jsonb default '[]'::jsonb,
  p_video_url text default '',
  p_pdf_url text default '',
  p_extra_url text default '',
  p_extra_label text default '',
  p_player_id text default '',
  p_player_name text default ''
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_title text := left(trim(coalesce(p_title, '')), 120);
  v_author text := left(trim(coalesce(p_author_or_topic, '')), 100);
  v_subject text := case when p_subject in ('literature', 'history', 'math', 'language', 'other') then p_subject else 'other' end;
  v_grades text[];
  v_summary text := left(trim(coalesce(p_summary, '')), 2400);
  v_video text := left(trim(coalesce(p_video_url, '')), 500);
  v_pdf text := left(trim(coalesce(p_pdf_url, '')), 500);
  v_extra text := left(trim(coalesce(p_extra_url, '')), 500);
  v_extra_label text := left(trim(coalesce(p_extra_label, '')), 50);
  v_pid text := left(trim(coalesce(p_player_id, '')), 80);
  v_pname text := left(regexp_replace(trim(coalesce(p_player_name, '')), '\s+', ' ', 'g'), 40);
  v_pending_count integer := 0;
begin
  if p_school is null or length(v_title) < 3 or v_pname = '' then
    return jsonb_build_object('ok', false, 'error', 'invalid_input');
  end if;

  if (v_video <> '' and v_video !~ '^https://')
     or (v_pdf <> '' and v_pdf !~ '^https://')
     or (v_extra <> '' and v_extra !~ '^https://') then
    return jsonb_build_object('ok', false, 'error', 'invalid_url');
  end if;

  if v_pid <> '' then
    select count(*)::int into v_pending_count
    from public.study_materials
    where school_id = p_school
      and approved = false
      and submitted_by_id = v_pid;
    if v_pending_count >= 5 then
      return jsonb_build_object('ok', false, 'error', 'too_many_pending');
    end if;
  end if;

  select coalesce(array_agg(distinct g), array['9']::text[])
    into v_grades
  from unnest(coalesce(p_grades, array['9']::text[])) g
  where g in ('9', '10', '11', '12');
  if coalesce(array_length(v_grades, 1), 0) = 0 then
    v_grades := array['9']::text[];
  end if;

  insert into public.study_materials (
    school_id, title, author_or_topic, subject, grades, summary,
    key_points, characters, video_url, video_label, pdf_url,
    extra_url, extra_label, approved, hidden,
    submitted_by_name, submitted_by_id
  ) values (
    p_school, v_title, v_author, v_subject, v_grades, v_summary,
    coalesce(p_key_points, '[]'::jsonb), coalesce(p_characters, '[]'::jsonb),
    v_video, case when v_video <> '' then 'Beküldött videó' else '' end, v_pdf,
    v_extra, v_extra_label, false, false,
    v_pname, nullif(v_pid, '')
  );

  return jsonb_build_object('ok', true);
end $$;

grant execute on function public.submit_study_material(
  uuid, text, text, text, text[], text, jsonb, jsonb, text, text, text, text, text, text
) to anon, authenticated;

-- Tananyagok Storage bucket (jegyzetek, PDF, EPUB, MP3, nyomtatható vázlatok)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'study',
  'study',
  true,
  52428800,
  array[
    'application/pdf',
    'application/epub+zip',
    'audio/mpeg',
    'audio/mp3',
    'audio/mp4',
    'text/html',
    'application/zip',
    'application/octet-stream'
  ]
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists study_admin_write on storage.objects;
create policy study_admin_write on storage.objects
  for all to authenticated
  using (
    bucket_id = 'study'
    and (
      public.can_edit((storage.foldername(name))[1]::uuid, 'announcements')
      or public.can_edit((storage.foldername(name))[1]::uuid, 'settings')
    )
  )
  with check (
    bucket_id = 'study'
    and (
      public.can_edit((storage.foldername(name))[1]::uuid, 'announcements')
      or public.can_edit((storage.foldername(name))[1]::uuid, 'settings')
    )
  );

-- 📚 Segítő ('helper') rang engedélyezése az admin_set_player_roles RPC-ben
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
  where x in ('owner', 'dev', 'admin', 'mod', 'dj', 'og', 'helper', 'tester');

  update public.player_profiles
     set roles = coalesce(v_clean, '{}'::text[]),
         updated_at = now()
   where school_id = p_school and player_id = p_player;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  return jsonb_build_object('ok', true, 'roles', v_clean);
end $$;
