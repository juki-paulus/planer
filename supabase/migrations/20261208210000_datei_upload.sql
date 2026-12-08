-- Dateien hochladen (Owner, 08.12.2026)
--
-- Wer an einer Veranstaltung arbeitet (auch eingeladene Gemeinden), lädt Dateien direkt vom Handy oder PC hoch.
-- Sie liegen im privaten Speicher „dateien“ in Supabase (Free: 1 GB insgesamt), max. 25 MB pro Datei.
-- Ordner: veranstaltungen/<Veranstaltung>/<zufällige Kennung>.<Endung>  bzw.  konzepte/<Konzept>/…
--
-- • Hochladen: wer die Veranstaltung sieht (Konzept: alle Mitglieder), nur erlaubte Dateiarten.
-- • Öffnen: wer einen sichtbaren Eintrag in „dateien“ zu dieser Datei sieht (kurzlebiger Link aus der App).
-- • Löschen: nur über den Papierkorb (Eintrag) – die Datei im Speicher räumt der Morgen-Lauf weg,
--   sobald kein Eintrag mehr auf sie zeigt.
-- Eine spätere Kopie nach OneDrive/Drive (Sicherung) ist noch offen.

-- Sichtbarkeit eines Datei-Eintrags (wie die Regel auf „dateien“)
create function privat.datei_eintrag_sichtbar(v uuid, k uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when v is not null then privat.darf_sehen(v)
              when k is not null then privat.darf_konzept_sehen(k)
              else privat.ist_person() end
$$;

-- Darf ich unter diesem Pfad hochladen?
create function privat.darf_datei_hochladen(pfad text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  teil text[] := string_to_array(pfad, '/');
begin
  if array_length(teil, 1) <> 3
     or teil[2] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or lower(teil[3]) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|docx?|xlsx?|pptx?|odt|ods|odp|rtf|txt|csv|pages|numbers|key|jpe?g|png|webp|gif|heic|mp3|m4a|wav|ogg|mp4|mov|zip)$' then
    return false;
  end if;
  if teil[1] = 'veranstaltungen' then
    return privat.darf_sehen(teil[2]::uuid);
  elsif teil[1] = 'konzepte' then
    return privat.ist_person() and exists (select 1 from public.konzepte k where k.id = teil[2]::uuid);
  end if;
  return false;
end $$;

-- Darf ich diese Datei öffnen? (es gibt einen sichtbaren, nicht gelöschten Eintrag dazu)
create function privat.darf_datei_laden(pfad text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.dateien d
                 where d.speicher_pfad = pfad and d.geloescht_am is null
                   and privat.datei_eintrag_sichtbar(d.veranstaltung_id, d.konzept_id))
$$;

revoke all on function privat.datei_eintrag_sichtbar(uuid, uuid), privat.darf_datei_hochladen(text), privat.darf_datei_laden(text)
  from public, anon;
grant execute on function privat.datei_eintrag_sichtbar(uuid, uuid), privat.darf_datei_hochladen(text), privat.darf_datei_laden(text)
  to authenticated;

do $speicher$
begin
  if not exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects') then
    raise notice 'Kein Speicher-Dienst in dieser Datenbank – Datei-Speicher wird übersprungen.';
    return;
  end if;

  insert into storage.buckets (id, name, public) values ('dateien', 'dateien', false)
  on conflict (id) do nothing;
  if exists (select 1 from information_schema.columns
             where table_schema = 'storage' and table_name = 'buckets' and column_name = 'file_size_limit') then
    execute $q$update storage.buckets set file_size_limit = 25 * 1024 * 1024 where id = 'dateien'$q$;
  end if;

  execute $q$create policy "Dateien: öffnen, wer den Eintrag sieht"
    on storage.objects for select to authenticated
    using (bucket_id = 'dateien' and privat.darf_datei_laden(name))$q$;
  execute $q$create policy "Dateien: hochladen, wer an der Veranstaltung arbeitet"
    on storage.objects for insert to authenticated
    with check (bucket_id = 'dateien' and privat.darf_datei_hochladen(name))$q$;
end
$speicher$;

-- Ein Eintrag mit hochgeladener Datei muss auf eine eigene, frische Datei im passenden Ordner zeigen
-- (oder auf eine Datei, die man ohnehin schon sehen darf, z. B. beim „Nochmal aufführen“).
-- So kann niemand sich über einen eigenen Eintrag Zugang zu fremden Dateien verschaffen.
create function privat.datei_pfad_pruefen() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.speicher_pfad is null or auth.uid() is null then return new; end if;
  if exists (select 1 from public.dateien d
             where d.speicher_pfad = new.speicher_pfad and d.geloescht_am is null
               and privat.datei_eintrag_sichtbar(d.veranstaltung_id, d.konzept_id)) then
    return new;
  end if;
  if not (new.speicher_pfad like case when new.veranstaltung_id is not null then 'veranstaltungen/' || new.veranstaltung_id || '/%'
                                      when new.konzept_id is not null then 'konzepte/' || new.konzept_id || '/%'
                                      else '-' end)
     or not exists (select 1 from storage.objects o
                    where o.bucket_id = 'dateien' and o.name = new.speicher_pfad
                      and coalesce(to_jsonb(o) ->> 'owner_id', to_jsonb(o) ->> 'owner') = auth.uid()::text) then
    raise exception 'Die Datei gehört nicht zu dieser Veranstaltung. Bitte nochmal hochladen.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger datei_pfad_pruefen before insert on public.dateien
  for each row execute function privat.datei_pfad_pruefen();
revoke all on function privat.datei_pfad_pruefen() from public, anon, authenticated;

-- Für den Morgen-Lauf (nur Server): Dateien im Speicher, auf die kein Eintrag mehr zeigt, älter als 1 Tag
create function public.verwaiste_dateien() returns setof text
language plpgsql stable security definer set search_path = '' as $$
begin
  return query
  select o.name from storage.objects o
  where o.bucket_id = 'dateien' and o.created_at < now() - interval '1 day'
    and not exists (select 1 from public.dateien d where d.speicher_pfad = o.name)
  limit 500;
end $$;
revoke all on function public.verwaiste_dateien() from public, anon, authenticated;
grant execute on function public.verwaiste_dateien() to service_role;

-- Belegter Speicher (für den Hinweis an die Leitung): Dateien + Fotos/Unterschriften, in Bytes
create function public.speicher_belegt() returns bigint
language plpgsql stable security definer set search_path = '' as $$
begin
  if not privat.ist_leitung() then return null; end if;
  return (select coalesce(sum((o.metadata ->> 'size')::bigint), 0) from storage.objects o where o.bucket_id in ('dateien', 'fotos'));
end $$;
revoke all on function public.speicher_belegt() from public, anon;
grant execute on function public.speicher_belegt() to authenticated;

-- „Nochmal aufführen“: hochgeladene Dateien mitnehmen, nichts aus dem Papierkorb
create or replace function public.veranstaltung_nochmal(
  p_quelle     uuid,
  p_titel      text,
  p_datum      date,
  p_ort        text,
  p_leitung_id uuid default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  ich     uuid := privat.ich();
  leitung uuid := coalesce(p_leitung_id, privat.ich());
  alt     public.veranstaltungen;
  konzept uuid;
  neu     uuid;
  abstand int;
begin
  if ich is null then
    raise exception 'Nur Mitglieder der JuKi können Veranstaltungen anlegen.' using errcode = '42501';
  end if;
  select * into alt from public.veranstaltungen where id = p_quelle;
  if not found or not privat.darf_sehen(p_quelle) then
    raise exception 'Diese Veranstaltung gibt es nicht (mehr).' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_titel, ''))) = 0 or p_datum is null then
    raise exception 'Bitte Name und Datum eintragen.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.personen p where p.id = leitung and p.entfernt_am is null) then
    raise exception 'Diese Person kann keine Leitung übernehmen.' using errcode = 'P0001';
  end if;

  -- Konzept finden oder anlegen
  konzept := alt.konzept_id;
  if konzept is null then
    insert into public.konzepte (name, erstellt_von) values (alt.titel, ich) returning id into konzept;
    -- Die alte Veranstaltung darf hier verknüpft werden, auch wenn man sie nicht verwaltet
    -- (nur für diesen einen Schritt, siehe Schutz-Regel unten)
    perform set_config('juki.konzept_verknuepfen', 'ja', true);
    update public.veranstaltungen set konzept_id = konzept where id = alt.id;
    perform set_config('juki.konzept_verknuepfen', '', true);
  end if;

  abstand := p_datum - alt.datum;

  insert into public.veranstaltungen (titel, datum, art, vorlage_id, ort, sichtbarkeit, leitung_id, erstellt_von, konzept_id)
  values (btrim(p_titel), p_datum, 'juki', alt.vorlage_id,
          coalesce(nullif(btrim(p_ort), ''), alt.ort),
          -- „Nur Technik“ darf nur Technik/Leitung wählen; sonst wird es „Alle in der JuKi“
          case when alt.sichtbarkeit = 'technik' and not privat.technik_oder_leitung() then 'alle' else alt.sichtbarkeit end,
          leitung, ich, konzept)
  returning id into neu;

  insert into public.zeitplan_punkte (veranstaltung_id, uhrzeit, was)
  select neu, z.uhrzeit, z.was from public.zeitplan_punkte z where z.veranstaltung_id = alt.id;

  -- Termine (Proben, Planungstreffen) mit gleichem Abstand zur Veranstaltung, ohne Teilnehmende
  insert into public.termine (veranstaltung_id, titel, datum, uhrzeit, ort, notiz, erstellt_von)
  select neu, t.titel, greatest(t.datum + abstand, current_date), t.uhrzeit, t.ort, t.notiz, ich
  from public.termine t where t.veranstaltung_id = alt.id
  order by t.datum, t.uhrzeit;

  insert into public.aufgaben (veranstaltung_id, titel, beschreibung, faellig_am)
  select neu, a.titel, a.beschreibung, greatest(a.faellig_am + abstand, current_date)
  from public.aufgaben a where a.veranstaltung_id = alt.id
  order by a.faellig_am;

  -- Dateien: Links und hochgeladene Dateien (dieselbe Datei im Speicher, nichts im Papierkorb)
  insert into public.dateien (veranstaltung_id, titel, link, speicher_pfad, person_id)
  select neu, d.titel, d.link, d.speicher_pfad, ich
  from public.dateien d where d.veranstaltung_id = alt.id and d.geloescht_am is null;

  if alt.sichtbarkeit = 'eingeladene' then
    insert into public.veranstaltung_eingeladene (veranstaltung_id, person_id)
    select distinct neu, p.id
    from public.personen p
    where p.entfernt_am is null
      and (p.id in (ich, leitung)
           or p.id in (select e.person_id from public.veranstaltung_eingeladene e where e.veranstaltung_id = alt.id));
  end if;

  -- Technik: Was beim letzten Mal geplant war, geht als neue Anfrage an die Technik (Geräte werden nicht
  -- automatisch reserviert – ob sie am neuen Tag frei sind, prüft die Technik beim Planen)
  if exists (select 1 from public.reservierungen r where r.veranstaltung_id = alt.id) then
    insert into public.technik_anfragen (veranstaltung_id, beschreibung, status, angefragt_von_person)
    select neu,
           left('Technik wie bei der Aufführung am ' || to_char(alt.datum, 'DD.MM.YYYY') || ': '
                || string_agg(r.anzahl || '× ' || t.name, ', ' order by t.kategorie, t.name) || '.', 2000),
           'angefragt', ich
    from public.reservierungen r join public.teile t on t.id = r.teil_id
    where r.veranstaltung_id = alt.id;
  elsif exists (select 1 from public.technik_anfragen t where t.veranstaltung_id = alt.id and t.status <> 'abgelehnt') then
    insert into public.technik_anfragen (veranstaltung_id, beschreibung, status, angefragt_von_person)
    select neu, left('Technik wie bei der Aufführung am ' || to_char(alt.datum, 'DD.MM.YYYY') || ': ' || t.beschreibung, 2000),
           'angefragt', ich
    from public.technik_anfragen t where t.veranstaltung_id = alt.id;
  end if;

  return neu;
end $$;
