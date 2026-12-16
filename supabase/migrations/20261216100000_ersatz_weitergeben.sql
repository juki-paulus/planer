-- Wünsche vom 16.12.2026
-- 1. „Helfende gesucht“: Wenn alle Plätze voll sind, können sich noch bis zu 2 Personen als Ersatz eintragen
--    (Reihenfolge = wer sich zuerst eingetragen hat). Springt jemand Festes ab, rückt der erste Ersatz
--    automatisch nach und bekommt eine Handy-Nachricht. Die Anfrage bleibt für alle sichtbar, bis auch
--    die Ersatz-Plätze voll sind.
-- 2. Aufgaben weitergeben: Wer zuständig ist, kann die Aufgabe direkt an ein anderes Mitglied geben
--    (nicht an Gemeinden). Die neue Person bekommt eine Handy-Nachricht.

-- ---------------------------------------------------------------------------
-- 1. Ersatz bei Helfenden
-- ---------------------------------------------------------------------------
create or replace function privat.helfende_pruefen() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  gesucht int;
begin
  -- Zeile sperren, damit sich zwei Leute nicht gleichzeitig auf den letzten Platz eintragen
  select helfende_gesucht into gesucht from public.veranstaltungen where id = new.veranstaltung_id for update;
  if gesucht is null then
    raise exception 'Für diese Veranstaltung werden keine Helfenden gesucht.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.helfende where veranstaltung_id = new.veranstaltung_id) >= gesucht + 2 then
    raise exception 'Es sind schon genug Leute eingetragen, auch als Ersatz.' using errcode = 'P0001';
  end if;
  return new;
end $$;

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

  -- „Helfende gesucht“: für alle sichtbar, bis voll – inklusive 2 Ersatz-Plätze (16.12.2026);
  -- danach nur noch für Eingetragene
  if e.helfende_gesucht is not null then
    return exists (select 1 from public.helfende h where h.veranstaltung_id = v and h.person_id = ich)
        or (select count(*) from public.helfende h where h.veranstaltung_id = v) < e.helfende_gesucht + 2;
  end if;

  return e.sichtbarkeit = 'alle'
      or (e.sichtbarkeit = 'eingeladene' and exists (
            select 1 from public.veranstaltung_eingeladene ei
            where ei.veranstaltung_id = v and ei.person_id = ich));
end $$;

-- Nachrücken: Springt jemand von den festen Plätzen ab, ist der erste Ersatz jetzt fest dabei → Nachricht
create function privat.helfende_nachruecken() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  gesucht     int;
  vorher      int;
  nachruecker uuid;
begin
  select e.helfende_gesucht into gesucht from public.veranstaltungen e
   where e.id = old.veranstaltung_id and e.datum >= current_date and e.geloescht_am is null;
  if gesucht is null then return null; end if;

  -- War die Person auf einem festen Platz? (weniger als „gesucht“ haben sich vor ihr eingetragen)
  select count(*) into vorher from public.helfende h
   where h.veranstaltung_id = old.veranstaltung_id and (h.eingetragen_am, h.person_id) < (old.eingetragen_am, old.person_id);
  if vorher >= gesucht then return null; end if;

  -- Wer steht jetzt auf dem letzten festen Platz? Das ist der bisherige erste Ersatz.
  select h.person_id into nachruecker from public.helfende h
   where h.veranstaltung_id = old.veranstaltung_id
   order by h.eingetragen_am, h.person_id
   offset gesucht - 1 limit 1;
  if nachruecker is null then return null; end if;

  perform privat.erinnerungen_anstossen(jsonb_build_object(
    'aktion', 'nachgerueckt', 'veranstaltung', old.veranstaltung_id, 'person', nachruecker));
  return null;
end $$;
revoke execute on function privat.helfende_nachruecken() from public, anon, authenticated;
create trigger helfende_nachruecken
  after delete on public.helfende
  for each row execute function privat.helfende_nachruecken();

-- ---------------------------------------------------------------------------
-- 2. Aufgabe weitergeben
-- ---------------------------------------------------------------------------
create or replace function privat.aufgabe_pruefen() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ich  uuid := privat.ich();
  gast uuid := privat.meine_gemeinde();
begin
  if tg_op = 'UPDATE' and new.veranstaltung_id is distinct from old.veranstaltung_id then
    raise exception 'Eine Aufgabe kann nicht in eine andere Veranstaltung verschoben werden.' using errcode = '42501';
  end if;

  if new.gemeinde_id is not null and (tg_op = 'INSERT' or new.gemeinde_id is distinct from old.gemeinde_id)
     and not exists (
      select 1 from public.veranstaltung_gemeinden vg
      where vg.veranstaltung_id = new.veranstaltung_id and vg.gemeinde_id = new.gemeinde_id) then
    raise exception 'Die Gemeinde ist zu dieser Veranstaltung nicht eingeladen.' using errcode = 'P0001';
  end if;
  if new.person_id is not null and (tg_op = 'INSERT' or new.person_id is distinct from old.person_id)
     and exists (select 1 from public.personen p where p.id = new.person_id and p.entfernt_am is not null) then
    raise exception 'Diese Person ist nicht mehr dabei.' using errcode = 'P0001';
  end if;

  if tg_op = 'INSERT' or auth.uid() is null or privat.aufgabe_verwalten(new.veranstaltung_id) then
    return new;
  end if;

  if (new.titel, new.beschreibung, new.faellig_am) is distinct from (old.titel, old.beschreibung, old.faellig_am) then
    raise exception 'Titel, Beschreibung und Deadline ändert die Veranstaltungsleitung bzw. die Leitung.' using errcode = '42501';
  end if;
  if (new.person_id, new.gemeinde_id) is distinct from (old.person_id, old.gemeinde_id) then
    -- erlaubt: freie Aufgabe selbst übernehmen, eigene Aufgabe wieder abgeben
    -- oder (seit 16.12.2026) eigene Aufgabe direkt an ein anderes Mitglied weitergeben
    if not ((old.person_id is null and old.gemeinde_id is null
             and ((new.person_id = ich and new.gemeinde_id is null) or (new.gemeinde_id = gast and new.person_id is null)))
         or ((old.person_id = ich or old.gemeinde_id = gast) and new.person_id is null and new.gemeinde_id is null)
         or (ich is not null and old.person_id = ich and new.person_id is not null and new.gemeinde_id is null)) then
      raise exception 'Du kannst nur freie Aufgaben übernehmen oder deine eigenen abgeben oder weitergeben.' using errcode = '42501';
    end if;
  end if;
  if new.erledigt_am is distinct from old.erledigt_am
     and not (new.person_id = ich or new.gemeinde_id = gast) then
    raise exception 'Abhaken kann nur, wer zuständig ist.' using errcode = '42501';
  end if;
  return new;
end $$;

create function privat.aufgabe_weitergegeben() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and old.person_id = privat.ich() then
    perform privat.erinnerungen_anstossen(jsonb_build_object(
      'aktion', 'weitergegeben', 'aufgabe', new.id, 'von', old.person_id));
  end if;
  return null;
end $$;
revoke execute on function privat.aufgabe_weitergegeben() from public, anon, authenticated;
-- Nur wenn jemand seine eigene Aufgabe an eine andere Person gibt (nicht, wenn die Leitung verteilt)
create trigger aufgabe_weitergegeben
  after update of person_id on public.aufgaben
  for each row
  when (old.person_id is not null and new.person_id is not null and new.person_id <> old.person_id)
  execute function privat.aufgabe_weitergegeben();
