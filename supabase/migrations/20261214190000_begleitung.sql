-- Hauptamtliche Begleitung bei Veranstaltungen (Wunsch aus der Sitzung am 14.12.2026)
--
-- • Bei Mitglieder bekommt eine Person mit Leitung-Rolle den Schalter „Hauptamtlich“ (höchstens eine).
-- • Jede neue Veranstaltung – außer Anfragen – bekommt diese Person automatisch als „Begleitung“.
--   Die Veranstaltungsleitung (meist Jugendliche) bleibt unverändert.
-- • Wird jemand hauptamtlich, übernimmt er/sie alle kommenden Veranstaltungen ohne Begleitung oder mit
--   der bisherigen hauptamtlichen Person.
-- • Die Begleitung bekommt dieselben Hinweise wie die Veranstaltungsleitung (überfällig, Kommentare).
--   Verwalten darf sie ohnehin alles, weil sie Leitung ist.
-- • Begleitung ändern oder entfernen: nur die Leitung. Begleitung kann nur jemand mit Leitung-Rolle sein.

alter table public.personen add column ist_hauptamtlich boolean not null default false;
create unique index personen_nur_ein_hauptamtlich on public.personen (ist_hauptamtlich) where ist_hauptamtlich;
comment on column public.personen.ist_hauptamtlich is
  'Hauptamtliche Person: wird automatisch Begleitung jeder neuen Veranstaltung (außer Anfragen). Nur über hauptamtlich_setzen().';

alter table public.veranstaltungen add column begleitung_id uuid references public.personen (id) on delete set null;
create index veranstaltungen_begleitung on public.veranstaltungen (begleitung_id);
comment on column public.veranstaltungen.begleitung_id is
  'Hauptamtliche Begleitung (zum Überblick), zusätzlich zur Veranstaltungsleitung. Bei Anfragen leer.';

-- Begleitung darf man über die App ändern (geprüft im Trigger unten); ist_hauptamtlich nicht (nur Funktion)
grant update (begleitung_id) on public.veranstaltungen to authenticated;

-- ---------------------------------------------------------------------------
-- Automatisch eintragen: jede neue Veranstaltung außer Anfragen (auch „Nochmal aufführen“)
-- ---------------------------------------------------------------------------
create function privat.begleitung_eintragen() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.art is distinct from 'anfrage' and new.begleitung_id is null then
    select p.id into new.begleitung_id
      from public.personen p
     where p.ist_hauptamtlich and p.ist_leitung and p.entfernt_am is null
     limit 1;
  end if;
  return new;
end $$;
create trigger begleitung_eintragen
  before insert on public.veranstaltungen
  for each row execute function privat.begleitung_eintragen();

-- Prüfen (läuft nach „begleitung_eintragen“, Trigger gehen alphabetisch):
-- ändern nur die Leitung; eingetragen werden kann nur, wer Leitung ist und nicht entfernt.
create function privat.begleitung_pruefen() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.begleitung_id is not distinct from old.begleitung_id then
    return new;
  end if;
  if tg_op = 'UPDATE' and auth.uid() is not null and not coalesce(privat.ist_leitung(), false) then
    raise exception 'Die Begleitung ändert nur die Leitung.' using errcode = '42501';
  end if;
  if new.begleitung_id is not null and not exists (
       select 1 from public.personen p where p.id = new.begleitung_id and p.ist_leitung and p.entfernt_am is null) then
    raise exception 'Begleitung kann nur jemand mit der Rolle Leitung sein.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger begleitung_pruefen
  before insert or update of begleitung_id on public.veranstaltungen
  for each row execute function privat.begleitung_pruefen();

-- ---------------------------------------------------------------------------
-- Leitung-Rolle weg oder entfernt: nicht mehr hauptamtlich, kommende Begleitungen werden frei
-- ---------------------------------------------------------------------------
create function privat.hauptamtlich_abgeben() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.ist_hauptamtlich and (not new.ist_leitung or new.entfernt_am is not null) then
    new.ist_hauptamtlich := false;
  end if;
  return new;
end $$;
create trigger hauptamtlich_abgeben
  before update of ist_leitung, entfernt_am on public.personen
  for each row execute function privat.hauptamtlich_abgeben();

create function privat.begleitung_frei() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.veranstaltungen set begleitung_id = null
   where begleitung_id = new.id and datum >= current_date and geloescht_am is null;
  return null;
end $$;
create trigger begleitung_frei
  after update of ist_leitung, entfernt_am on public.personen
  for each row when ((old.ist_leitung and not new.ist_leitung) or (old.entfernt_am is null and new.entfernt_am is not null))
  execute function privat.begleitung_frei();

-- ---------------------------------------------------------------------------
-- Für die App: hauptamtliche Person festlegen (oder mit null: niemand). Nur Leitung.
-- Gibt zurück, bei wie vielen kommenden Veranstaltungen die Begleitung eingetragen wurde.
-- ---------------------------------------------------------------------------
create function public.hauptamtlich_setzen(p_person uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  bisher uuid;
  n integer := 0;
begin
  if not coalesce(privat.ist_leitung(), false) then
    raise exception 'Das darf nur die Leitung.' using errcode = '42501';
  end if;
  if p_person is not null and not exists (
       select 1 from public.personen where id = p_person and ist_leitung and entfernt_am is null) then
    raise exception 'Hauptamtlich kann nur jemand mit der Rolle Leitung sein.' using errcode = 'P0001';
  end if;

  select id into bisher from public.personen where ist_hauptamtlich;
  if bisher is not distinct from p_person then
    return 0;
  end if;

  update public.personen set ist_hauptamtlich = false where ist_hauptamtlich;
  if p_person is null then
    return 0;
  end if;
  update public.personen set ist_hauptamtlich = true where id = p_person;

  -- Kommende Veranstaltungen (nicht Anfragen, nicht im Papierkorb) bekommen die neue Begleitung
  update public.veranstaltungen
     set begleitung_id = p_person
   where datum >= current_date
     and art is distinct from 'anfrage'
     and geloescht_am is null
     and (begleitung_id is null or begleitung_id = bisher);
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.hauptamtlich_setzen(uuid) from public, anon;
grant execute on function public.hauptamtlich_setzen(uuid) to authenticated;

revoke execute on function privat.begleitung_eintragen(), privat.begleitung_pruefen(), privat.hauptamtlich_abgeben(),
  privat.begleitung_frei() from public, anon, authenticated;
