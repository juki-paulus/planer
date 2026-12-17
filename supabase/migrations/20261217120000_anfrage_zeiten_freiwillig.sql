-- Uhrzeiten bei „+ Anfrage“ für Mitglieder freiwillig (Owner, 17.12.2026)
-- Mitglieder kennen beim Eintragen oft noch nicht, wann es beginnt oder wann die JuKi da sein soll.
-- „Beginn“ und „JuKi-Team da ab“ sind deshalb für Mitglieder keine Pflicht mehr. Für Gemeinden
-- (Gast-Zugang, gast_anfrage_eintragen) bleiben sie Pflicht. Was angegeben ist, landet wie bisher im Zeitplan.

-- Zeitplan-Punkte: auch mit nur einer oder ganz ohne Uhrzeit (Gemeinden schicken weiter immer beide)
create or replace function privat.anfrage_zeiten_eintragen(v uuid, p_beginn time, p_da_ab time, p_da_bis time) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_beginn is not null and p_da_ab is not null and p_da_ab = p_beginn then
    insert into public.zeitplan_punkte (veranstaltung_id, uhrzeit, was) values (v, p_beginn, 'Beginn · JuKi-Team da');
  else
    if p_da_ab is not null then
      insert into public.zeitplan_punkte (veranstaltung_id, uhrzeit, was) values (v, p_da_ab, 'JuKi-Team da (Aufbau/Treffen)');
    end if;
    if p_beginn is not null then
      insert into public.zeitplan_punkte (veranstaltung_id, uhrzeit, was) values (v, p_beginn, 'Beginn');
    end if;
  end if;
  if p_da_bis is not null then
    insert into public.zeitplan_punkte (veranstaltung_id, uhrzeit, was) values (v, p_da_bis, 'JuKi-Team fertig (ca.)');
  end if;
end $$;
revoke all on function privat.anfrage_zeiten_eintragen(uuid, time, time, time) from public, anon, authenticated;

-- Mitglieder: „+ Anfrage“ (gleiche Signatur, Rechte bleiben)
create or replace function public.anfrage_eintragen(
  p_titel         text,
  p_von           text,
  p_datum         date,
  p_ort           text,
  p_was           text,
  p_technik       boolean,
  p_helfende      int,
  p_kontakt_name  text default null,
  p_kontakt_handy text default null,
  p_kontakt_email text default null,
  p_gemeinde      uuid default null,
  p_beginn        time default null,
  p_da_ab         time default null,
  p_da_bis        time default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  ich uuid := privat.ich();
  neu uuid;
begin
  if ich is null then
    raise exception 'Nur Mitglieder der JuKi können Anfragen eintragen.' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_von, ''))) = 0 or p_datum is null or length(btrim(coalesce(p_was, ''))) = 0 then
    raise exception 'Bitte ausfüllen: von wem, wann und was gebraucht wird.' using errcode = 'P0001';
  end if;
  -- Uhrzeiten freiwillig; nur „Fertig ca.“ vor „Da ab“ ergibt keinen Sinn
  if p_da_bis is not null and p_da_ab is not null and p_da_bis <= p_da_ab then
    raise exception '„Fertig ca.“ muss nach „Da ab“ liegen.' using errcode = 'P0001';
  end if;
  if not coalesce(p_technik, false) and p_helfende is null then
    raise exception 'Wähle Technik, Helfende oder beides.' using errcode = 'P0001';
  end if;
  if p_helfende is not null and (p_helfende < 1 or p_helfende > 100) then
    raise exception 'Bitte zwischen 1 und 100 Helfende angeben.' using errcode = 'P0001';
  end if;
  if nullif(btrim(p_kontakt_email), '') is not null and btrim(p_kontakt_email) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Die E-Mail-Adresse der Ansprechperson sieht nicht richtig aus.' using errcode = 'P0001';
  end if;
  if p_gemeinde is not null and not exists (select 1 from public.gemeinden g where g.id = p_gemeinde and not g.gesperrt) then
    raise exception 'Diese Gemeinde gibt es nicht (mehr) oder sie ist gesperrt.' using errcode = 'P0001';
  end if;

  insert into public.veranstaltungen
    (titel, datum, art, ort, sichtbarkeit, leitung_id, erstellt_von, anfrage_von, anfrage_notiz, helfende_gesucht)
  values (
    coalesce(nullif(btrim(p_titel), ''), 'Anfrage: ' || left(btrim(p_von), 100)),
    p_datum, 'anfrage',
    coalesce(nullif(btrim(p_ort), ''), 'Ort noch offen'),
    case when p_helfende is not null then 'alle' else 'technik' end,
    ich, ich, btrim(p_von), btrim(p_was), p_helfende)
  returning id into neu;

  if coalesce(p_technik, false) then
    insert into public.technik_anfragen (veranstaltung_id, beschreibung, status, angefragt_von_person, angefragt_von_gemeinde)
    values (neu, btrim(p_was), 'angefragt', case when p_gemeinde is null then ich end, p_gemeinde);
  end if;

  if p_gemeinde is not null then
    insert into public.veranstaltung_gemeinden (veranstaltung_id, gemeinde_id) values (neu, p_gemeinde);
  end if;

  if coalesce(nullif(btrim(p_kontakt_name), ''), nullif(btrim(p_kontakt_handy), ''), nullif(btrim(p_kontakt_email), '')) is not null then
    insert into public.ansprechpersonen (veranstaltung_id, name, handy, email)
    values (neu, nullif(btrim(p_kontakt_name), ''), nullif(btrim(p_kontakt_handy), ''), nullif(btrim(p_kontakt_email), ''));
  end if;

  perform privat.anfrage_zeiten_eintragen(neu, p_beginn, p_da_ab, p_da_bis);
  return neu;
end $$;

revoke all on function public.anfrage_eintragen(text, text, date, text, text, boolean, int, text, text, text, uuid, time, time, time) from public, anon;
grant execute on function public.anfrage_eintragen(text, text, date, text, text, boolean, int, text, text, text, uuid, time, time, time) to authenticated;
