-- Respawn — base de données Supabase
-- À coller dans Supabase > SQL Editor > New query, puis "Run". Peut être relancé sans risque.

create extension if not exists pgcrypto;

-- ============ tables ============
create table if not exists profiles (
  id uuid primary key references auth.users on delete cascade,
  handle text unique not null check (handle ~ '^[a-z0-9._]{3,20}$'),
  name text not null check (char_length(name) between 1 and 30),
  bio text not null default '' check (char_length(bio) <= 120),
  avatar_url text not null default '',
  tags jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists games (
  id text primary key,
  name text not null check (char_length(name) between 1 and 40),
  genre text not null default '',
  cover_url text not null default '',
  created_by uuid references profiles on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists clips (
  id uuid primary key default gen_random_uuid(),
  uid uuid not null references profiles on delete cascade,
  game text not null,
  cat text not null,
  cap text not null default '' check (char_length(cap) <= 140),
  video_url text not null,
  video_path text not null,
  created_at timestamptz not null default now()
);
create index if not exists clips_created on clips (created_at desc);

create table if not exists likes (
  clip_id uuid references clips on delete cascade,
  uid uuid references profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (clip_id, uid)
);

create table if not exists hypes (
  clip_id uuid references clips on delete cascade,
  uid uuid references profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (clip_id, uid)
);

create table if not exists comments (
  id uuid primary key default gen_random_uuid(),
  clip_id uuid not null references clips on delete cascade,
  uid uuid not null references profiles on delete cascade,
  t text not null check (char_length(t) between 1 and 300),
  created_at timestamptz not null default now()
);

create table if not exists comment_likes (
  comment_id uuid references comments on delete cascade,
  uid uuid references profiles on delete cascade,
  primary key (comment_id, uid)
);

create table if not exists saves (
  clip_id uuid references clips on delete cascade,
  uid uuid references profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (clip_id, uid)
);

create table if not exists follows (
  from_id uuid references profiles on delete cascade,
  to_id uuid references profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (from_id, to_id),
  check (from_id <> to_id)
);

create table if not exists notifs (
  id uuid primary key default gen_random_uuid(),
  to_id uuid not null references profiles on delete cascade,
  from_id uuid not null references profiles on delete cascade,
  type text not null check (type in ('like','comment','hype','follow','cmlike')),
  clip_id uuid references clips on delete cascade,
  text text not null default '',
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists notifs_to on notifs (to_id, created_at desc);

create table if not exists convos (
  id uuid primary key default gen_random_uuid(),
  is_group boolean not null default false,
  name text not null default '' check (char_length(name) <= 40),
  created_by uuid references profiles on delete set null,
  last_at timestamptz not null default now()
);

create table if not exists convo_members (
  convo_id uuid references convos on delete cascade,
  uid uuid references profiles on delete cascade,
  read_at timestamptz not null default to_timestamp(0),
  primary key (convo_id, uid)
);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  convo_id uuid not null references convos on delete cascade,
  uid uuid references profiles on delete set null,
  t text not null default '' check (char_length(t) <= 1000),
  clip_id uuid references clips on delete set null,
  sys boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists messages_convo on messages (convo_id, created_at);

-- ============ helpers ============
create or replace function is_member(c uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from convo_members where convo_id = c and uid = auth.uid());
$$;

-- 3 Hypes par jour, jamais sur son propre clip
create or replace function check_hype() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from clips where id = new.clip_id and uid = new.uid) then
    raise exception 'own_clip';
  end if;
  if (select count(*) from hypes where uid = new.uid and created_at > now() - interval '24 hours') >= 3 then
    raise exception 'hype_limit';
  end if;
  return new;
end $$;
drop trigger if exists hypes_check on hypes;
create trigger hypes_check before insert on hypes for each row execute function check_hype();

-- Notifications créées par la base, pas par l'app : personne ne peut en inventer
create or replace function notify_on() returns trigger language plpgsql security definer set search_path = public as $$
declare owner uuid; typ text := tg_argv[0]; clip uuid; txt text := '';
begin
  if typ = 'follow' then
    insert into notifs (to_id, from_id, type) values (new.to_id, new.from_id, 'follow');
    return new;
  elsif typ = 'cmlike' then
    select c.uid, c.clip_id, left(c.t, 80) into owner, clip, txt from comments c where c.id = new.comment_id;
  else
    clip := new.clip_id;
    select uid into owner from clips where id = clip;
    if typ = 'comment' then txt := left(new.t, 80); end if;
  end if;
  if owner is not null and owner <> new.uid then
    insert into notifs (to_id, from_id, type, clip_id, text) values (owner, new.uid, typ, clip, txt);
  end if;
  return new;
end $$;

create or replace function unnotify_on() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_argv[0] = 'follow' then
    delete from notifs where type = 'follow' and from_id = old.from_id and to_id = old.to_id;
  else
    delete from notifs where type = tg_argv[0] and from_id = old.uid and clip_id = old.clip_id;
  end if;
  return old;
end $$;

drop trigger if exists likes_n on likes;          create trigger likes_n after insert on likes for each row execute function notify_on('like');
drop trigger if exists likes_un on likes;         create trigger likes_un after delete on likes for each row execute function unnotify_on('like');
drop trigger if exists hypes_n on hypes;          create trigger hypes_n after insert on hypes for each row execute function notify_on('hype');
drop trigger if exists hypes_un on hypes;         create trigger hypes_un after delete on hypes for each row execute function unnotify_on('hype');
drop trigger if exists comments_n on comments;    create trigger comments_n after insert on comments for each row execute function notify_on('comment');
drop trigger if exists cmlikes_n on comment_likes; create trigger cmlikes_n after insert on comment_likes for each row execute function notify_on('cmlike');
drop trigger if exists follows_n on follows;      create trigger follows_n after insert on follows for each row execute function notify_on('follow');
drop trigger if exists follows_un on follows;     create trigger follows_un after delete on follows for each row execute function unnotify_on('follow');

-- un nouveau message fait remonter la conversation
create or replace function bump_convo() returns trigger language plpgsql security definer set search_path = public as $$
begin update convos set last_at = new.created_at where id = new.convo_id; return new; end $$;
drop trigger if exists messages_bump on messages;
create trigger messages_bump after insert on messages for each row execute function bump_convo();

-- supprimer son compte (et tout ce qui va avec, par cascade)
create or replace function delete_my_account() returns void language sql security definer set search_path = public, auth as $$
  delete from auth.users where id = auth.uid();
$$;
grant execute on function delete_my_account() to authenticated;

-- ============ sécurité (Row Level Security) ============
alter table profiles enable row level security;
alter table games enable row level security;
alter table clips enable row level security;
alter table likes enable row level security;
alter table hypes enable row level security;
alter table comments enable row level security;
alter table comment_likes enable row level security;
alter table saves enable row level security;
alter table follows enable row level security;
alter table notifs enable row level security;
alter table convos enable row level security;
alter table convo_members enable row level security;
alter table messages enable row level security;

do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public' loop
    execute format('drop policy %I on %I', r.policyname, r.tablename);
  end loop;
end $$;

create policy "lire" on profiles for select to authenticated using (true);
create policy "créer le sien" on profiles for insert to authenticated with check (id = auth.uid());
create policy "modifier le sien" on profiles for update to authenticated using (id = auth.uid());

create policy "lire" on games for select to authenticated using (true);
create policy "ajouter" on games for insert to authenticated with check (created_by = auth.uid());

create policy "lire" on clips for select to authenticated using (true);
create policy "publier" on clips for insert to authenticated with check (uid = auth.uid());
create policy "supprimer le sien" on clips for delete to authenticated using (uid = auth.uid());

create policy "lire" on likes for select to authenticated using (true);
create policy "liker" on likes for insert to authenticated with check (uid = auth.uid());
create policy "unliker" on likes for delete to authenticated using (uid = auth.uid());

create policy "lire" on hypes for select to authenticated using (true);
create policy "hyper" on hypes for insert to authenticated with check (uid = auth.uid());
create policy "unhyper" on hypes for delete to authenticated using (uid = auth.uid());

create policy "lire" on comments for select to authenticated using (true);
create policy "commenter" on comments for insert to authenticated with check (uid = auth.uid());
create policy "supprimer le sien" on comments for delete to authenticated using (uid = auth.uid());

create policy "lire" on comment_likes for select to authenticated using (true);
create policy "liker" on comment_likes for insert to authenticated with check (uid = auth.uid());
create policy "unliker" on comment_likes for delete to authenticated using (uid = auth.uid());

create policy "les siens" on saves for select to authenticated using (uid = auth.uid());
create policy "garder" on saves for insert to authenticated with check (uid = auth.uid());
create policy "retirer" on saves for delete to authenticated using (uid = auth.uid());

create policy "lire" on follows for select to authenticated using (true);
create policy "suivre" on follows for insert to authenticated with check (from_id = auth.uid());
create policy "ne plus suivre" on follows for delete to authenticated using (from_id = auth.uid());

create policy "les miennes" on notifs for select to authenticated using (to_id = auth.uid());
create policy "marquer lues" on notifs for update to authenticated using (to_id = auth.uid());

create policy "membres" on convos for select to authenticated using (is_member(id) or created_by = auth.uid());
create policy "créer" on convos for insert to authenticated with check (created_by = auth.uid());
create policy "renommer" on convos for update to authenticated using (is_member(id));

create policy "membres" on convo_members for select to authenticated using (is_member(convo_id));
create policy "ajouter" on convo_members for insert to authenticated
  with check (is_member(convo_id) or exists (select 1 from convos c where c.id = convo_id and c.created_by = auth.uid()));
create policy "lu" on convo_members for update to authenticated using (uid = auth.uid());
create policy "quitter" on convo_members for delete to authenticated using (uid = auth.uid());

create policy "membres" on messages for select to authenticated using (is_member(convo_id));
create policy "écrire" on messages for insert to authenticated with check (uid = auth.uid() and is_member(convo_id));

-- ============ temps réel ============
do $$ declare t text; begin
  foreach t in array array['clips','likes','hypes','comments','follows','notifs','convos','convo_members','messages'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = t) then
      execute format('alter publication supabase_realtime add table %I', t);
    end if;
  end loop;
end $$;

-- ============ stockage des fichiers ============
insert into storage.buckets (id, name, public, file_size_limit)
values ('clips', 'clips', true, 52428800), ('images', 'images', true, 2097152)
on conflict (id) do nothing;

drop policy if exists "respawn upload" on storage.objects;
drop policy if exists "respawn delete" on storage.objects;
create policy "respawn upload" on storage.objects for insert to authenticated
  with check (bucket_id in ('clips','images') and (storage.foldername(name))[1] = auth.uid()::text);
create policy "respawn delete" on storage.objects for delete to authenticated
  using (bucket_id in ('clips','images') and (storage.foldername(name))[1] = auth.uid()::text);
