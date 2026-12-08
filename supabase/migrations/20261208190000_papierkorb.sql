-- Papierkorb und Aufräumen nach 30 Tagen (Owner, 08.12.2026)
--
-- 1. Papierkorb für Veranstaltungen und Dateien
--    • „Löschen“ legt sie in den Papierkorb (geloescht_am). Dort sieht sie niemand mehr in der App,
--      es gibt keine Erinnerungen, Gemeinden sehen nichts, reservierte Geräte sind wieder frei.
--    • Wiederherstellen oder endgültig löschen: die Leitung (alles) und wer es gelöscht hat.
--    • Nach 30 Tagen im Papierkorb löscht die nächtliche Löschfrist es endgültig.
--    • Direktes Löschen über die Schnittstelle geht nicht mehr, nur über die Funktionen unten.
-- 2. Entfernte Mitglieder werden 30 Tage nach dem Entfernen endgültig gelöscht (mit Anmelde-Konto).
-- 3. Kommentare bleiben dabei stehen und erscheinen als „Ehemaliges Mitglied“ (vorher gingen sie mit weg).

-- ---------------------------------------------------------------------------
-- Spalten
-- ---------------------------------------------------------------------------
alter table public.veranstaltungen
  add column geloescht_am  timestamptz,
  add column geloescht_von uuid references public.personen (id) on delete set null;
comment on column public.veranstaltungen.geloescht_am is 'Im Papierkorb seit (leer = nicht gelöscht). Nach 30 Tagen endgültig weg.';
create index on public.veranstaltungen (geloescht_am) where geloescht_am is not null;

alter table public.dateien
  add column geloescht_am           timestamptz,
  add column geloescht_von          uuid references public.personen (id) on delete set null,
  add column geloescht_von_gemeinde uuid references public.gemeinden (id) on delete set null;
comment on column public.dateien.geloescht_am is 'Im Papierkorb seit (leer = nicht gelöscht). Nach 30 Tagen endgültig weg.';
create index on public.dateien (geloescht_am) where geloescht_am is not null;

-- Beim Anlegen über die App bleiben die Papierkorb-Spalten leer
create function privat.papierkorb_leer_anlegen() returns trigger
language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null then
    new.geloescht_am := null;
    new.geloescht_von := null;
  end if;
  return new;
end $$;
create trigger veranstaltung_papierkorb_leer before insert on public.veranstaltungen
  for each row execute function privat.papierkorb_leer_anlegen();
create function privat.datei_papierkorb_leer_anlegen() returns trigger
language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null then
    new.geloescht_am := null;
    new.geloescht_von := null;
    new.geloescht_von_gemeinde := null;
  end if;
  return new;
end $$;
create trigger datei_papierkorb_leer before insert on public.dateien
  for each row execute function privat.datei_papierkorb_leer_anlegen();
revoke all on function privat.papierkorb_leer_anlegen(), privat.datei_papierkorb_leer_anlegen() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Was im Papierkorb liegt, ist für alle Regeln „nicht da“
-- ---------------------------------------------------------------------------
create function privat.im_papierkorb(v uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.veranstaltungen e where e.id = v and e.geloescht_am is not null)
$$;

create or replace function privat.darf_sehen(v uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  ich uuid := privat.ich();
  e   public.veranstaltungen;
begin
  select * into e from public.veranstaltungen where id = v;
  if not found then return false; end if;

  -- Im Papierkorb: für niemanden sichtbar (nur über die Papierkorb-Funktionen)
  if e.geloescht_am is not null then return false; end if;

  -- Gast: nur, wozu die eigene (nicht gesperrte) Gemeinde eingeladen ist
  if ich is null then
    return exists (select 1 from public.veranstaltung_gemeinden vg
                   where vg.veranstaltung_id = v and vg.gemeinde_id = privat.meine_gemeinde());
  end if;

  -- Leitung sieht alles; Veranstaltungsleitung und wer es angelegt hat, sieht die eigene
  if privat.ist_leitung() or e.leitung_id = ich or e.erstellt_von = ich then return true; end if;

  -- Wer eine Aufgabe hat, sieht die Veranstaltung automatisch
  if exists (select 1 from public.aufgaben a where a.veranstaltung_id = v and a.person_id = ich) then
    return true;
  end if;

  -- Technik sieht „Nur Technik“ und alles mit Technik-Anfrage
  if privat.ist_technik() and (e.sichtbarkeit = 'technik'
      or exists (select 1 from public.technik_anfragen t where t.veranstaltung_id = v)) then
    return true;
  end if;

  -- „Helfende gesucht“: für alle sichtbar, bis voll; danach nur noch für Eingetragene
  if e.helfende_gesucht is not null then
    return exists (select 1 from public.helfende h where h.veranstaltung_id = v and h.person_id = ich)
        or (select count(*) from public.helfende h where h.veranstaltung_id = v) < e.helfende_gesucht;
  end if;

  return e.sichtbarkeit = 'alle'
      or (e.sichtbarkeit = 'eingeladene' and exists (
            select 1 from public.veranstaltung_eingeladene ei
            where ei.veranstaltung_id = v and ei.person_id = ich));
end $$;

create or replace function privat.darf_verwalten(v uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not privat.im_papierkorb(v)
     and (privat.ist_leitung()
          or exists (select 1 from public.veranstaltungen e where e.id = v and e.leitung_id = privat.ich()))
$$;

create or replace function privat.darf_zeitplan(v uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select privat.darf_verwalten(v)
      or (not privat.im_papierkorb(v) and privat.ist_technik()
          and exists (select 1 from public.technik_anfragen t where t.veranstaltung_id = v))
$$;

create or replace function privat.ist_beteiligt(v uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not privat.im_papierkorb(v) and (
         privat.darf_verwalten(v)
      or privat.ist_technik()
      or exists (select 1 from public.veranstaltungen e where e.id = v and e.erstellt_von = privat.ich())
      or exists (select 1 from public.aufgaben a where a.veranstaltung_id = v
                 and (a.person_id = privat.ich() or a.gemeinde_id = privat.meine_gemeinde()))
      or exists (select 1 from public.veranstaltung_gemeinden vg
                 where vg.veranstaltung_id = v and vg.gemeinde_id = privat.meine_gemeinde()))
$$;

create or replace function privat.darf_kontakt_sehen(v uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not privat.im_papierkorb(v) and (
         privat.ist_technik() or privat.ist_leitung()
      or exists (select 1 from public.veranstaltungen e where e.id = v
                 and privat.ich() in (e.erstellt_von, e.leitung_id)))
$$;

-- Anfragen von Gemeinden im Papierkorb: keine Rückfragen/Antworten/Hinweise mehr
create or replace function privat.anfrage_gemeinde(v uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select case when privat.im_papierkorb(v) then null else coalesce(
    (select e.anfrage_gemeinde from public.veranstaltungen e where e.id = v),
    (select t.angefragt_von_gemeinde from public.technik_anfragen t where t.veranstaltung_id = v)) end
$$;

revoke all on function privat.im_papierkorb(uuid) from public, anon;
grant execute on function privat.im_papierkorb(uuid) to authenticated, service_role;

-- Reservierte Geräte von Veranstaltungen im Papierkorb gelten als frei
create or replace function privat.reservierung_pruefen() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  teil   public.teile;
  tag    date;
  defekt int;
  belegt int;
begin
  if tg_op = 'UPDATE' and new.anzahl <= old.anzahl then return new; end if;
  -- Teil sperren, damit zwei Techniker nicht gleichzeitig das letzte Stück verplanen
  select * into teil from public.teile where id = new.teil_id for update;
  select datum into tag from public.veranstaltungen where id = new.veranstaltung_id;
  select count(*) into defekt from public.defekte where teil_id = new.teil_id and repariert_am is null;
  select coalesce(sum(r.anzahl), 0) into belegt
    from public.reservierungen r
    join public.veranstaltungen e on e.id = r.veranstaltung_id
    left join public.technik_anfragen t on t.veranstaltung_id = e.id
    where r.teil_id = new.teil_id and e.datum = tag and r.veranstaltung_id <> new.veranstaltung_id
      and coalesce(t.status, '') <> 'abgelehnt' and e.geloescht_am is null;
  if new.anzahl > teil.anzahl - defekt - teil.fehlt - belegt then
    raise exception 'Nicht genug frei: % ist am % nur noch %× verfügbar.',
      teil.name, to_char(tag, 'DD.MM.YYYY'), greatest(teil.anzahl - defekt - teil.fehlt - belegt, 0) using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke execute on function privat.reservierung_pruefen() from public, anon, authenticated;

-- Schutz-Regel „veranstaltung_pruefen“: Die Papierkorb-Funktionen dürfen genau die Papierkorb-Spalten ändern
create or replace function privat.veranstaltung_pruefen() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('juki.papierkorb', true) = 'ja'
     and (to_jsonb(new) - 'geloescht_am' - 'geloescht_von') = (to_jsonb(old) - 'geloescht_am' - 'geloescht_von') then
    return new;
  end if;
  if old.geloescht_am is distinct from new.geloescht_am or old.geloescht_von is distinct from new.geloescht_von then
    if auth.uid() is not null then
      raise exception 'In den Papierkorb nur über „Löschen“.' using errcode = '42501';
    end if;
  end if;
  if current_setting('juki.konzept_verknuepfen', true) = 'ja'
     and (to_jsonb(new) - 'konzept_id') = (to_jsonb(old) - 'konzept_id') and old.konzept_id is null then
    return new;
  end if;
  if auth.uid() is not null and not privat.darf_verwalten(old.id)
     and (to_jsonb(new) - 'ort') is distinct from (to_jsonb(old) - 'ort') then
    raise exception 'Du darfst bei dieser Veranstaltung nur Ort und Zeitplan ändern.' using errcode = '42501';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Dateien: Papierkorb ausblenden, direktes Löschen abschalten
-- ---------------------------------------------------------------------------
drop policy "Dateien: an Veranstaltung, Konzept oder in der Bibliothek, je nach Sichtbarkeit" on public.dateien;
create policy "Dateien: an Veranstaltung, Konzept oder in der Bibliothek, je nach Sichtbarkeit"
  on public.dateien for select to authenticated
  using (geloescht_am is null
         and case when veranstaltung_id is not null then privat.darf_sehen(veranstaltung_id)
                  when konzept_id is not null then privat.darf_konzept_sehen(konzept_id)
                  else (select privat.ist_person()) end);
drop policy "Dateien: löschen durch Hochladende, Verwaltende oder Leitung" on public.dateien;
drop policy "Dateien: umbenennen durch Hochladende oder Leitung" on public.dateien;
create policy "Dateien: umbenennen durch Hochladende oder Leitung"
  on public.dateien for update to authenticated
  using (geloescht_am is null
         and (person_id = (select privat.ich()) or gemeinde_id = (select privat.meine_gemeinde()) or (select privat.ist_leitung())))
  with check (true);
revoke delete on public.dateien from authenticated;

drop policy "Veranstaltungen: Verwaltende löschen" on public.veranstaltungen;
revoke delete on public.veranstaltungen from authenticated;

-- ---------------------------------------------------------------------------
-- Papierkorb-Funktionen (für die App)
-- ---------------------------------------------------------------------------

-- Veranstaltung in den Papierkorb: wer sie verwalten darf (Leitung, Veranstaltungsleitung)
create function public.veranstaltung_in_papierkorb(p_veranstaltung uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  t text;
begin
  if not privat.darf_verwalten(p_veranstaltung) then
    raise exception 'Löschen dürfen nur die Leitung und die Veranstaltungsleitung.' using errcode = '42501';
  end if;
  perform set_config('juki.papierkorb', 'ja', true);
  update public.veranstaltungen set geloescht_am = now(), geloescht_von = privat.ich()
   where id = p_veranstaltung and geloescht_am is null
   returning titel into t;
  perform set_config('juki.papierkorb', '', true);
  return t;
end $$;

-- Datei (Link) in den Papierkorb: wer sie hinzugefügt hat, Verwaltende der Veranstaltung, Leitung
create function public.datei_in_papierkorb(p_datei uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  x public.dateien;
begin
  select * into x from public.dateien where id = p_datei and geloescht_am is null;
  if not found
     or not (case when x.veranstaltung_id is not null then privat.darf_sehen(x.veranstaltung_id)
                  when x.konzept_id is not null then privat.darf_konzept_sehen(x.konzept_id)
                  else privat.ist_person() end)
     or not coalesce(x.person_id = privat.ich() or x.gemeinde_id = privat.meine_gemeinde() or privat.ist_leitung()
             or (x.veranstaltung_id is not null and privat.darf_verwalten(x.veranstaltung_id)), false) then
    raise exception 'Löschen dürfen nur, wer die Datei hinzugefügt hat, die Veranstaltungsleitung und die Leitung.' using errcode = '42501';
  end if;
  update public.dateien set geloescht_am = now(), geloescht_von = privat.ich(), geloescht_von_gemeinde = privat.meine_gemeinde()
   where id = p_datei;
  return x.titel;
end $$;

-- Darf ich diesen Eintrag im Papierkorb sehen/wiederherstellen/endgültig löschen?
-- Leitung: alles. Sonst: wer ihn gelöscht hat.
create function privat.papierkorb_darf(p_geloescht_von uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select privat.ist_leitung() or (privat.ich() is not null and p_geloescht_von = privat.ich())
$$;
revoke all on function privat.papierkorb_darf(uuid) from public, anon;
grant execute on function privat.papierkorb_darf(uuid) to authenticated;

create function public.papierkorb()
returns table (art text, id uuid, titel text, datum date, gehoert_zu text, geloescht_am timestamptz,
               geloescht_von text, endgueltig_am date, inhalt text)
language sql stable security definer set search_path = '' as $$
  select 'veranstaltung', e.id, e.titel, e.datum, null::text, e.geloescht_am,
         coalesce(p.name, 'Unbekannt'),
         ((e.geloescht_am at time zone 'Europe/Berlin') + interval '30 days')::date,
         nullif(concat_ws(' · ',
           case (select count(*) from public.aufgaben a where a.veranstaltung_id = e.id)
             when 0 then null when 1 then '1 Aufgabe'
             else (select count(*) from public.aufgaben a where a.veranstaltung_id = e.id) || ' Aufgaben' end,
           case (select count(*) from public.dateien d where d.veranstaltung_id = e.id and d.geloescht_am is null)
             when 0 then null when 1 then '1 Datei'
             else (select count(*) from public.dateien d where d.veranstaltung_id = e.id and d.geloescht_am is null) || ' Dateien' end,
           case when exists (select 1 from public.technik_anfragen t where t.veranstaltung_id = e.id) then 'Technik-Anfrage' end,
           case (select count(*) from public.termine tm where tm.veranstaltung_id = e.id)
             when 0 then null when 1 then '1 Termin'
             else (select count(*) from public.termine tm where tm.veranstaltung_id = e.id) || ' Termine' end), '')
  from public.veranstaltungen e
  left join public.personen p on p.id = e.geloescht_von
  where e.geloescht_am is not null and privat.papierkorb_darf(e.geloescht_von)
  union all
  select 'datei', d.id, d.titel, e.datum,
         coalesce(e.titel, case when k.name is not null then 'Konzept „' || k.name || '“' end, 'Vorlagen'),
         d.geloescht_am,
         coalesce(p.name, g.name, 'Unbekannt'),
         ((d.geloescht_am at time zone 'Europe/Berlin') + interval '30 days')::date,
         case when e.geloescht_am is not null then 'Die Veranstaltung liegt auch im Papierkorb' end
  from public.dateien d
  left join public.veranstaltungen e on e.id = d.veranstaltung_id
  left join public.konzepte k on k.id = d.konzept_id
  left join public.personen p on p.id = d.geloescht_von
  left join public.gemeinden g on g.id = d.geloescht_von_gemeinde
  where d.geloescht_am is not null and privat.papierkorb_darf(d.geloescht_von)
  order by 6 desc
$$;

-- Wiederherstellen. Bei Veranstaltungen: Hinweis, wenn Geräte inzwischen anders verplant sind.
create function public.papierkorb_wiederherstellen(p_art text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  e       public.veranstaltungen;
  x       public.dateien;
  knapp   text;
begin
  if p_art = 'veranstaltung' then
    select * into e from public.veranstaltungen where id = p_id and geloescht_am is not null;
    if not found or not privat.papierkorb_darf(e.geloescht_von) then
      raise exception 'Das liegt nicht (mehr) in deinem Papierkorb.' using errcode = '42501';
    end if;
    perform set_config('juki.papierkorb', 'ja', true);
    update public.veranstaltungen set geloescht_am = null, geloescht_von = null where id = p_id;
    perform set_config('juki.papierkorb', '', true);
    -- Geräte, die an dem Tag jetzt nicht mehr reichen (abgelehnte Anfragen zählen nicht)
    if coalesce((select t.status from public.technik_anfragen t where t.veranstaltung_id = p_id), '') <> 'abgelehnt' then
      select string_agg(tl.name, ', ' order by tl.name) into knapp
        from public.reservierungen r
        join public.teile tl on tl.id = r.teil_id
        where r.veranstaltung_id = p_id
          and r.anzahl > tl.anzahl - tl.fehlt
            - (select count(*) from public.defekte df where df.teil_id = tl.id and df.repariert_am is null)
            - (select coalesce(sum(r2.anzahl), 0) from public.reservierungen r2
                 join public.veranstaltungen e2 on e2.id = r2.veranstaltung_id
                 left join public.technik_anfragen t2 on t2.veranstaltung_id = e2.id
                 where r2.teil_id = tl.id and e2.datum = e.datum and r2.veranstaltung_id <> p_id
                   and e2.geloescht_am is null and coalesce(t2.status, '') <> 'abgelehnt');
    end if;
    return jsonb_build_object('titel', e.titel, 'geraete_knapp', knapp);
  elsif p_art = 'datei' then
    select * into x from public.dateien where id = p_id and geloescht_am is not null;
    if not found or not privat.papierkorb_darf(x.geloescht_von) then
      raise exception 'Das liegt nicht (mehr) in deinem Papierkorb.' using errcode = '42501';
    end if;
    update public.dateien set geloescht_am = null, geloescht_von = null, geloescht_von_gemeinde = null where id = p_id;
    return jsonb_build_object('titel', x.titel,
      'veranstaltung_im_papierkorb', privat.im_papierkorb(x.veranstaltung_id));
  end if;
  raise exception 'Unbekannte Art.' using errcode = '22023';
end $$;

-- Endgültig löschen. Bei Veranstaltungen muss der Name zur Sicherheit eingetippt werden.
create function public.papierkorb_endgueltig_loeschen(p_art text, p_id uuid, p_titel text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  e public.veranstaltungen;
  x public.dateien;
begin
  if p_art = 'veranstaltung' then
    select * into e from public.veranstaltungen where id = p_id and geloescht_am is not null;
    if not found or not privat.papierkorb_darf(e.geloescht_von) then
      raise exception 'Das liegt nicht (mehr) in deinem Papierkorb.' using errcode = '42501';
    end if;
    if lower(btrim(coalesce(p_titel, ''))) <> lower(btrim(e.titel)) then
      raise exception 'Bitte den Namen der Veranstaltung genau so eintippen: %', e.titel using errcode = 'P0001';
    end if;
    -- Aufgaben zuerst: sonst würde „Gemeinde ausgeladen“ beim Mitlöschen noch Aufgaben ändern wollen
    delete from public.aufgaben where veranstaltung_id = p_id;
    delete from public.veranstaltungen where id = p_id;
    return e.titel;
  elsif p_art = 'datei' then
    select * into x from public.dateien where id = p_id and geloescht_am is not null;
    if not found or not privat.papierkorb_darf(x.geloescht_von) then
      raise exception 'Das liegt nicht (mehr) in deinem Papierkorb.' using errcode = '42501';
    end if;
    delete from public.dateien where id = p_id;
    return x.titel;
  end if;
  raise exception 'Unbekannte Art.' using errcode = '22023';
end $$;

comment on function public.veranstaltung_in_papierkorb(uuid) is 'Legt eine Veranstaltung in den Papierkorb (30 Tage wiederherstellbar).';
comment on function public.datei_in_papierkorb(uuid) is 'Legt eine Datei (Link) in den Papierkorb (30 Tage wiederherstellbar).';
comment on function public.papierkorb() is 'Papierkorb: Leitung sieht alles, sonst nur selbst Gelöschtes.';
comment on function public.papierkorb_wiederherstellen(text, uuid) is 'Holt eine Veranstaltung oder Datei aus dem Papierkorb zurück.';
comment on function public.papierkorb_endgueltig_loeschen(text, uuid, text) is 'Löscht aus dem Papierkorb endgültig (Veranstaltung: Name eintippen).';
revoke all on function public.veranstaltung_in_papierkorb(uuid), public.datei_in_papierkorb(uuid), public.papierkorb(),
  public.papierkorb_wiederherstellen(text, uuid), public.papierkorb_endgueltig_loeschen(text, uuid, text) from public, anon;
grant execute on function public.veranstaltung_in_papierkorb(uuid), public.datei_in_papierkorb(uuid), public.papierkorb(),
  public.papierkorb_wiederherstellen(text, uuid), public.papierkorb_endgueltig_loeschen(text, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Kommentare bleiben, wenn eine Person endgültig gelöscht wird („Ehemaliges Mitglied“)
-- ---------------------------------------------------------------------------
alter table public.kommentare drop constraint kommentare_person_id_fkey;
alter table public.kommentare add constraint kommentare_person_id_fkey
  foreign key (person_id) references public.personen (id) on delete set null;
alter table public.kommentare drop constraint kommentare_check;
alter table public.kommentare add constraint kommentare_check check (num_nonnulls(person_id, gemeinde_id) <= 1);

-- ---------------------------------------------------------------------------
-- Nächtliche Löschfrist erweitert (pg_cron „loeschfristen“ läuft schon jede Nacht 3:15 UTC)
-- ---------------------------------------------------------------------------
create or replace function privat.loeschfristen_anwenden()
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  grenze      date := (now() at time zone 'Europe/Berlin')::date - interval '1 year';
  kontakte    int;
  mails       int;
  protokolle  int;
  papier_v    int;
  papier_d    int;
  ehemalige   int;
  konten      uuid[];
begin
  -- 1. Ein Jahr nach der Veranstaltung: Kontaktdaten von außen, Mailverlauf, Leih-Protokolle
  delete from public.ansprechpersonen a using public.veranstaltungen v
   where v.id = a.veranstaltung_id and v.datum < grenze;
  get diagnostics kontakte = row_count;
  delete from public.anfrage_mails m using public.veranstaltungen v
   where v.id = m.veranstaltung_id and v.datum < grenze;
  get diagnostics mails = row_count;
  delete from public.leih_protokolle p using public.veranstaltungen v
   where v.id = p.veranstaltung_id and v.datum < grenze;
  get diagnostics protokolle = row_count;

  -- 2. Papierkorb: nach 30 Tagen endgültig
  delete from public.dateien where geloescht_am < now() - interval '30 days';
  get diagnostics papier_d = row_count;
  delete from public.veranstaltungen where geloescht_am < now() - interval '30 days';
  get diagnostics papier_v = row_count;

  -- 3. Entfernte Mitglieder: 30 Tage nach dem Entfernen endgültig, samt Anmelde-Konto
  select coalesce(array_agg(auth_user_id) filter (where auth_user_id is not null), '{}') into konten
    from public.personen where entfernt_am < now() - interval '30 days';
  delete from public.personen where entfernt_am < now() - interval '30 days';
  get diagnostics ehemalige = row_count;
  delete from auth.users where id = any (konten);

  if kontakte + mails + protokolle + papier_v + papier_d + ehemalige > 0 then
    raise log 'Löschfrist: % Ansprechpersonen, % Mails, % Leih-Protokolle, Papierkorb % Veranstaltungen + % Dateien, % ehemalige Mitglieder',
      kontakte, mails, protokolle, papier_v, papier_d, ehemalige;
  end if;
  return jsonb_build_object('ansprechpersonen', kontakte, 'mails', mails, 'protokolle', protokolle,
    'papierkorb_veranstaltungen', papier_v, 'papierkorb_dateien', papier_d, 'ehemalige_mitglieder', ehemalige);
end $$;
comment on function privat.loeschfristen_anwenden() is
  'Jede Nacht per pg_cron: Kontaktdaten, Mailverlauf, Leih-Protokolle 1 Jahr nach der Veranstaltung; Papierkorb und entfernte Mitglieder nach 30 Tagen.';
revoke all on function privat.loeschfristen_anwenden() from public, anon, authenticated;
grant execute on function privat.loeschfristen_anwenden() to service_role;
