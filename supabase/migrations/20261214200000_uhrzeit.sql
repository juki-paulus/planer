-- Uhrzeit für Veranstaltungen (Wunsch aus der Sitzung am 14.12.2026)
-- Freiwillig nur der Beginn, weil das Ende oft nicht klar ist. Leer = ganztägig.
-- Die Technik plant weiterhin pro Tag (zwei kleine Sachen am selben Tag teilen sich das Material).

alter table public.veranstaltungen add column beginn time;
comment on column public.veranstaltungen.beginn is 'Beginn (freiwillig). Leer = ganztägig bzw. Uhrzeit nur im Zeitplan.';
grant update (beginn) on public.veranstaltungen to authenticated;

-- veranstaltung_anlegen bekommt den Beginn dazu (neue Signatur → alte Funktion weg)
drop function public.veranstaltung_anlegen(text, date, uuid, text, text, uuid, uuid[]);

create function public.veranstaltung_anlegen(
  p_titel        text,
  p_datum        date,
  p_vorlage_id   uuid,
  p_ort          text,
  p_sichtbarkeit text,
  p_leitung_id   uuid,
  p_eingeladene  uuid[] default '{}',
  p_beginn       time default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  ich     uuid := privat.ich();
  leitung uuid := coalesce(p_leitung_id, privat.ich());
  neu     uuid;
begin
  if ich is null then
    raise exception 'Nur Mitglieder der JuKi können Veranstaltungen anlegen.' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_titel, ''))) = 0 or p_datum is null then
    raise exception 'Bitte Name und Datum eintragen.' using errcode = 'P0001';
  end if;
  if p_sichtbarkeit not in ('alle', 'technik', 'eingeladene') then
    raise exception 'Unbekannte Sichtbarkeit.' using errcode = 'P0001';
  end if;
  if p_sichtbarkeit = 'technik' and not privat.technik_oder_leitung() then
    raise exception '„Nur Technik“ können nur Technik und Leitung wählen.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.personen p where p.id = leitung and p.entfernt_am is null) then
    raise exception 'Diese Person kann keine Leitung übernehmen.' using errcode = 'P0001';
  end if;
  if p_vorlage_id is not null and not exists (select 1 from public.vorlagen v where v.id = p_vorlage_id) then
    raise exception 'Diese Vorlage gibt es nicht mehr.' using errcode = 'P0001';
  end if;

  insert into public.veranstaltungen (titel, datum, beginn, art, vorlage_id, ort, sichtbarkeit, leitung_id, erstellt_von)
  values (btrim(p_titel), p_datum, p_beginn, 'juki', p_vorlage_id,
          coalesce(nullif(btrim(p_ort), ''), 'Pauluskirche'), p_sichtbarkeit, leitung, ich)
  returning id into neu;

  -- Aufgaben aus der Vorlage; Deadlines, die schon vorbei wären, landen auf heute
  insert into public.aufgaben (veranstaltung_id, titel, faellig_am)
  select neu, va.titel, greatest(p_datum + va.tage_relativ, current_date)
  from public.vorlage_aufgaben va
  where va.vorlage_id = p_vorlage_id
  order by va.reihenfolge;

  -- Standard-Zeitplan der Vorlage, z. B. 15:00 Aufbau · 16:00 Probe · 18:00 Beginn
  insert into public.zeitplan_punkte (veranstaltung_id, uhrzeit, was)
  select neu, (z ->> 'zeit')::time, z ->> 'was'
  from public.vorlagen v, jsonb_array_elements(v.standard_zeitplan) z
  where v.id = p_vorlage_id and z ? 'zeit' and z ? 'was';

  -- „Nur Eingeladene“: ausgewählte Personen + Leitung + wer anlegt
  if p_sichtbarkeit = 'eingeladene' then
    insert into public.veranstaltung_eingeladene (veranstaltung_id, person_id)
    select distinct neu, p.id
    from public.personen p
    where p.entfernt_am is null
      and (p.id = any (coalesce(p_eingeladene, '{}')) or p.id in (ich, leitung));
  end if;

  return neu;
end $$;

comment on function public.veranstaltung_anlegen(text, date, uuid, text, text, uuid, uuid[], time) is
  'Legt eine Veranstaltung an, mit Aufgaben und Zeitplan aus der Vorlage. Darf jedes Mitglied.';

revoke all on function public.veranstaltung_anlegen(text, date, uuid, text, text, uuid, uuid[], time) from public, anon;
grant execute on function public.veranstaltung_anlegen(text, date, uuid, text, text, uuid, uuid[], time) to authenticated;
