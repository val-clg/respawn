-- Respawn — mise à jour 2 : QG (serveurs avec salons texte et vocaux) et Lobbies (sessions pour trouver des joueurs).
-- À coller dans Supabase > SQL Editor > New query, puis "Run". Peut être relancé sans risque.
-- Nécessite d'avoir déjà lancé schema.sql.

-- ============ QG ============
create table if not exists hubs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 40),
  about text not null default '' check (char_length(about) <= 200),
  color text not null default '#9146ff',
  icon_url text not null default '',
  is_public boolean not null default true,
  official boolean not null default false,
  invite_code text unique not null default substr(md5(random()::text), 1, 8),
  owner uuid references profiles on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists hub_members (
  hub_id uuid references hubs on delete cascade,
  uid uuid references profiles on delete cascade,
  role text not null default 'member' check (role in ('owner', 'mod', 'member')),
  joined_at timestamptz not null default now(),
  primary key (hub_id, uid)
);

create table if not exists hub_channels (
  id uuid primary key default gen_random_uuid(),
  hub_id uuid not null references hubs on delete cascade,
  name text not null check (char_length(name) between 1 and 30),
  kind text not null default 'text' check (kind in ('text', 'voice')),
  position int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists hub_messages (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references hub_channels on delete cascade,
  hub_id uuid not null references hubs on delete cascade,
  uid uuid references profiles on delete set null,
  t text not null default '' check (char_length(t) <= 2000),
  clip_id uuid references clips on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists hub_messages_channel on hub_messages (channel_id, created_at desc);

create or replace function is_hub_member(h uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from hub_members where hub_id = h and uid = auth.uid());
$$;
create or replace function hub_role(h uuid) returns text
language sql security definer stable set search_path = public as $$
  select role from hub_members where hub_id = h and uid = auth.uid();
$$;
create or replace function hub_visible(h uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from hubs where id = h and (is_public or is_hub_member(h)));
$$;

-- un nouveau QG : son créateur en devient le chef, avec trois salons de départ
create or replace function hub_created() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.owner is not null then
    insert into hub_members (hub_id, uid, role) values (new.id, new.owner, 'owner') on conflict do nothing;
  end if;
  insert into hub_channels (hub_id, name, kind, position) values
    (new.id, 'général', 'text', 0), (new.id, 'clips', 'text', 1), (new.id, 'Vocal', 'voice', 2);
  return new;
end $$;
drop trigger if exists hubs_created on hubs;
create trigger hubs_created after insert on hubs for each row execute function hub_created();

-- rejoindre un QG privé avec son code d'invitation
create or replace function join_hub_by_code(code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare h uuid;
begin
  select id into h from hubs where invite_code = lower(trim(code));
  if h is null then raise exception 'bad_code'; end if;
  insert into hub_members (hub_id, uid) values (h, auth.uid()) on conflict do nothing;
  return h;
end $$;
grant execute on function join_hub_by_code(text) to authenticated;

alter table hubs enable row level security;
alter table hub_members enable row level security;
alter table hub_channels enable row level security;
alter table hub_messages enable row level security;

drop policy if exists "voir" on hubs;           create policy "voir" on hubs for select to authenticated using (is_public or is_hub_member(id) or owner = auth.uid());
drop policy if exists "créer" on hubs;          create policy "créer" on hubs for insert to authenticated with check (owner = auth.uid() and not official);
drop policy if exists "modifier" on hubs;       create policy "modifier" on hubs for update to authenticated using (owner = auth.uid());
drop policy if exists "supprimer" on hubs;      create policy "supprimer" on hubs for delete to authenticated using (owner = auth.uid());

drop policy if exists "voir" on hub_members;    create policy "voir" on hub_members for select to authenticated using (hub_visible(hub_id));
drop policy if exists "rejoindre" on hub_members; create policy "rejoindre" on hub_members for insert to authenticated
  with check (uid = auth.uid() and role = 'member' and exists (select 1 from hubs where id = hub_id and is_public));
drop policy if exists "quitter" on hub_members; create policy "quitter" on hub_members for delete to authenticated
  using (uid = auth.uid() or hub_role(hub_id) in ('owner', 'mod'));
drop policy if exists "rôles" on hub_members;   create policy "rôles" on hub_members for update to authenticated using (hub_role(hub_id) = 'owner');

drop policy if exists "voir" on hub_channels;   create policy "voir" on hub_channels for select to authenticated using (hub_visible(hub_id));
drop policy if exists "gérer" on hub_channels;  create policy "gérer" on hub_channels for all to authenticated
  using (hub_role(hub_id) in ('owner', 'mod')) with check (hub_role(hub_id) in ('owner', 'mod'));

drop policy if exists "lire" on hub_messages;   create policy "lire" on hub_messages for select to authenticated using (hub_visible(hub_id));
drop policy if exists "écrire" on hub_messages; create policy "écrire" on hub_messages for insert to authenticated
  with check (uid = auth.uid() and is_hub_member(hub_id) and exists (select 1 from hub_channels c where c.id = channel_id and c.hub_id = hub_messages.hub_id and c.kind = 'text'));
drop policy if exists "effacer" on hub_messages; create policy "effacer" on hub_messages for delete to authenticated
  using (uid = auth.uid() or hub_role(hub_id) in ('owner', 'mod'));

-- le QG officiel, ouvert à tous
insert into hubs (id, name, about, color, is_public, official, invite_code)
values ('00000000-0000-4000-8000-000000000001', 'Klutchy', 'Le QG officiel : présente-toi, partage tes clips, trouve des joueurs.', '#9146ff', true, true, 'klutchy')
on conflict (id) do nothing;
-- (le déclencheur ajoute général, clips et Vocal ; on complète)
insert into hub_channels (hub_id, name, kind, position)
select '00000000-0000-4000-8000-000000000001', n, k, p from (values ('présentations', 'text', 1), ('recherche-de-joueurs', 'text', 3), ('Vocal 2', 'voice', 5)) v(n, k, p)
where not exists (select 1 from hub_channels where hub_id = '00000000-0000-4000-8000-000000000001' and name = v.n);

-- ============ Lobbies ============
create table if not exists lobbies (
  id uuid primary key default gen_random_uuid(),
  host uuid not null references profiles on delete cascade,
  game text not null,
  title text not null check (char_length(title) between 1 and 40),
  goal text not null default '' check (char_length(goal) <= 200),
  platform text not null check (platform in ('ps', 'xbox', 'pc', 'switch', 'mobile', 'cross')),
  max_players int not null check (max_players between 2 and 32),
  starts_at timestamptz not null default now(),
  status text not null default 'open' check (status in ('open', 'full', 'closed')),
  created_at timestamptz not null default now()
);
create index if not exists lobbies_open on lobbies (status, starts_at);

create table if not exists lobby_members (
  lobby_id uuid references lobbies on delete cascade,
  uid uuid references profiles on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (lobby_id, uid)
);

create table if not exists lobby_messages (
  id uuid primary key default gen_random_uuid(),
  lobby_id uuid not null references lobbies on delete cascade,
  uid uuid references profiles on delete set null,
  t text not null check (char_length(t) between 1 and 1000),
  created_at timestamptz not null default now()
);

create or replace function is_lobby_member(l uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from lobby_members where lobby_id = l and uid = auth.uid());
$$;

-- l'hôte est membre d'office ; places comptées par la base
create or replace function lobby_created() returns trigger language plpgsql security definer set search_path = public as $$
begin insert into lobby_members (lobby_id, uid) values (new.id, new.host) on conflict do nothing; return new; end $$;
drop trigger if exists lobbies_created on lobbies;
create trigger lobbies_created after insert on lobbies for each row execute function lobby_created();

create or replace function lobby_join_check() returns trigger language plpgsql security definer set search_path = public as $$
declare l lobbies;
begin
  select * into l from lobbies where id = new.lobby_id for update;
  if l.status = 'closed' then raise exception 'lobby_closed'; end if;
  if new.uid <> l.host and (select count(*) from lobby_members where lobby_id = l.id) >= l.max_players then raise exception 'lobby_full'; end if;
  return new;
end $$;
drop trigger if exists lobby_members_check on lobby_members;
create trigger lobby_members_check before insert on lobby_members for each row execute function lobby_join_check();

create or replace function lobby_count() returns trigger language plpgsql security definer set search_path = public as $$
declare lid uuid := coalesce(new.lobby_id, old.lobby_id); n int; m int; st text;
begin
  select count(*) into n from lobby_members where lobby_id = lid;
  select max_players, status into m, st from lobbies where id = lid;
  if st <> 'closed' then update lobbies set status = case when n >= m then 'full' else 'open' end where id = lid; end if;
  if tg_op = 'INSERT' then
    insert into notifs (to_id, from_id, type, text)
    select l.host, new.uid, 'lobby', l.title from lobbies l where l.id = lid and l.host <> new.uid;
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists lobby_members_count on lobby_members;
create trigger lobby_members_count after insert or delete on lobby_members for each row execute function lobby_count();

alter table notifs drop constraint if exists notifs_type_check;
alter table notifs add constraint notifs_type_check check (type in ('like', 'comment', 'hype', 'follow', 'cmlike', 'lobby'));

alter table lobbies enable row level security;
alter table lobby_members enable row level security;
alter table lobby_messages enable row level security;

drop policy if exists "voir" on lobbies;        create policy "voir" on lobbies for select to authenticated using (true);
drop policy if exists "créer" on lobbies;       create policy "créer" on lobbies for insert to authenticated with check (host = auth.uid());
drop policy if exists "modifier" on lobbies;    create policy "modifier" on lobbies for update to authenticated using (host = auth.uid());
drop policy if exists "supprimer" on lobbies;   create policy "supprimer" on lobbies for delete to authenticated using (host = auth.uid());

drop policy if exists "voir" on lobby_members;  create policy "voir" on lobby_members for select to authenticated using (true);
drop policy if exists "rejoindre" on lobby_members; create policy "rejoindre" on lobby_members for insert to authenticated with check (uid = auth.uid());
drop policy if exists "quitter" on lobby_members; create policy "quitter" on lobby_members for delete to authenticated
  using (uid = auth.uid() or exists (select 1 from lobbies where id = lobby_id and host = auth.uid()));

drop policy if exists "lire" on lobby_messages; create policy "lire" on lobby_messages for select to authenticated using (is_lobby_member(lobby_id));
drop policy if exists "écrire" on lobby_messages; create policy "écrire" on lobby_messages for insert to authenticated with check (uid = auth.uid() and is_lobby_member(lobby_id));

-- ============ temps réel ============
do $$ declare t text; begin
  foreach t in array array['hubs', 'hub_members', 'hub_channels', 'hub_messages', 'lobbies', 'lobby_members', 'lobby_messages'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = t) then
      execute format('alter publication supabase_realtime add table %I', t);
    end if;
  end loop;
end $$;
