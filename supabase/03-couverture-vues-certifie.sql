-- Couverture choisie, nombre de vues, badge certifié.
-- À appliquer une fois : supabase db query --remote=<projet> -f supabase/03-couverture-vues-certifie.sql

-- couverture du clip (image de la vidéo ou image importée) et vues
alter table clips add column if not exists poster_url text not null default '';
alter table clips add column if not exists views integer not null default 0;

-- une vue de plus : appelé par l'appli quand un clip est vraiment regardé
create or replace function add_view(clip uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('respawn.add_view', 'on', true);
  update clips set views = views + 1 where id = clip;
  perform set_config('respawn.add_view', 'off', true);
end $$;
revoke all on function add_view(uuid) from public;
grant execute on function add_view(uuid) to anon, authenticated;

-- l'auteur peut changer la couverture de son clip (et rien d'autre ne bouge côté vues)
drop policy if exists "clips: auteur modifie" on clips;
create policy "clips: auteur modifie" on clips for update using (auth.uid() = uid) with check (auth.uid() = uid);
create or replace function clips_keep_views() returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('respawn.add_view', true), '') <> 'on' and coalesce(auth.role(), '') in ('authenticated', 'anon') then new.views := old.views; end if;
  return new;
end $$;
drop trigger if exists clips_keep_views on clips;
create trigger clips_keep_views before update on clips for each row execute function clips_keep_views();

-- badge certifié : seul l'admin (SQL / service) peut le donner
alter table profiles add column if not exists verified boolean not null default false;
create or replace function profiles_keep_verified() returns trigger language plpgsql as $$
begin
  if coalesce(auth.role(), '') in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then new.verified := false; else new.verified := old.verified; end if;
  end if;
  return new;
end $$;
drop trigger if exists profiles_keep_verified on profiles;
create trigger profiles_keep_verified before insert or update on profiles for each row execute function profiles_keep_verified();
