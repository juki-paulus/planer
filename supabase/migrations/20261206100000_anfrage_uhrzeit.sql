-- Uhrzeiten bei Anfragen (Owner, 06.12.2026)
-- Bei der ersten echten Anfrage war nur der Tag bekannt. Jetzt sind Pflicht: wann die Veranstaltung beginnt und ab wann
-- die Leute von der JuKi da sein sollen (Aufbau/Treffen); freiwillig: bis wann. Die Zeiten landen als Punkte im Zeitplan
-- der Veranstaltung – so sehen sie Leitung, Technik, Helfende und die Gemeinde an derselben Stelle.

create function privat.anfrage_zeiten_pruefen(p_beginn time, p_da_ab time, p_da_bis time) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_beginn is null or p_da_ab is null then
    raise exception 'Bitte angeben, wann es beginnt und ab wann die Leute von der JuKi da sein sollen.' using errcode = 'P0001';
  end if;
  if p_da_bis is not null and p_da_bis <= p_da_ab then
    raise exception '„Bis“ muss nach „Da ab“ liegen.' using errcode = 'P0001';
  end if;
end $$;
revoke all on function privat.anfrage_zeiten_pruefen(time, time, time) from public, anon, authenticated;

create function privat.anfrage_zeiten_eintragen(v uuid, p_beginn time, p_da_ab time, p_da_bis time) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_da_ab = p_beginn then
    insert into public.zeitplan_punkte (veranstaltung_id, uhrzeit, was) values (v, p_beginn, 'Beginn · JuKi-Team da');
  else
    insert into public.zeitplan_punkte (veranstaltung_id, uhrzeit, was) values
      (v, p_da_ab, 'JuKi-Team da (Aufbau/Treffen)'),
      (v, p_beginn, 'Beginn');
  end if;
  if p_da_bis is not null then
    insert into public.zeitplan_punkte (veranstaltung_id, uhrzeit, was) values (v, p_da_bis, 'JuKi-Team fertig (ca.)');
  end if;
end $$;
revoke all on function privat.anfrage_zeiten_eintragen(uuid, time, time, time) from public, anon, authenticated;

-- Mitglieder: „+ Anfrage“
drop function public.anfrage_eintragen(text, text, date, text, text, boolean, int, text, text, text, uuid);

create function public.anfrage_eintragen(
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
  perform privat.anfrage_zeiten_pruefen(p_beginn, p_da_ab, p_da_bis);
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

comment on function public.anfrage_eintragen(text, text, date, text, text, boolean, int, text, text, text, uuid, time, time, time) is
  'Anfrage eintragen: Veranstaltung + Technik-Anfrage und/oder Helfende + Ansprechperson + Uhrzeiten (Zeitplan) in einem Schritt; optional Gemeinde (wird eingeladen).';

revoke all on function public.anfrage_eintragen(text, text, date, text, text, boolean, int, text, text, text, uuid, time, time, time) from public, anon;
grant execute on function public.anfrage_eintragen(text, text, date, text, text, boolean, int, text, text, text, uuid, time, time, time) to authenticated;

-- Gast-Zugang: „+ Anfrage stellen“
drop function public.gast_anfrage_eintragen(text, date, text, text, boolean, int, text, text);

create function public.gast_anfrage_eintragen(
  p_titel         text,
  p_datum         date,
  p_ort           text,
  p_was           text,
  p_technik       boolean,
  p_helfende      int,
  p_kontakt_name  text default null,
  p_kontakt_handy text default null,
  p_beginn        time default null,
  p_da_ab         time default null,
  p_da_bis        time default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  gem   uuid := privat.meine_gemeinde();
  gname text;
  heute date := (now() at time zone 'Europe/Berlin')::date;
  neu   uuid;
begin
  if gem is null then
    raise exception 'Nur angemeldete Gemeinden können hier Anfragen stellen.' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_titel, ''))) = 0 or p_datum is null or length(btrim(coalesce(p_was, ''))) = 0 then
    raise exception 'Bitte ausfüllen: was stattfindet, wann und was ihr braucht.' using errcode = 'P0001';
  end if;
  if length(btrim(p_titel)) > 120 or length(btrim(coalesce(p_ort, ''))) > 120 or length(btrim(p_was)) > 2000
     or length(coalesce(p_kontakt_name, '')) > 100 or length(coalesce(p_kontakt_handy, '')) > 40 then
    raise exception 'Ein Feld ist zu lang.' using errcode = 'P0001';
  end if;
  if p_helfende is not null and (p_helfende < 1 or p_helfende > 100) then
    raise exception 'Bitte zwischen 1 und 100 Helfende angeben.' using errcode = 'P0001';
  end if;
  perform privat.anfrage_zeiten_pruefen(p_beginn, p_da_ab, p_da_bis);
  if p_datum < heute or p_datum > heute + 730 then
    raise exception 'Bitte ein Datum zwischen heute und in zwei Jahren wählen.' using errcode = 'P0001';
  end if;
  -- Schutz vor Versehen und Missbrauch: höchstens 5 neue Anfragen pro Tag und 10 offene
  if (select count(*) from public.veranstaltungen v
      where v.anfrage_gemeinde = gem and v.anfrage_status is not null and v.erstellt_am > now() - interval '1 day') >= 5 then
    raise exception 'Heute sind schon 5 Anfragen von euch eingegangen. Bitte morgen weiter, oder meldet euch direkt bei der JuKi.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.veranstaltungen v
      where v.anfrage_gemeinde = gem and v.anfrage_status = 'offen' and v.datum >= heute) >= 10 then
    raise exception 'Ihr habt schon 10 offene Anfragen. Bitte wartet, bis die JuKi sie bearbeitet hat.' using errcode = 'P0001';
  end if;

  select name into gname from public.gemeinden where id = gem;

  insert into public.veranstaltungen
    (titel, datum, art, ort, sichtbarkeit, leitung_id, erstellt_von, anfrage_von, anfrage_notiz,
     anfrage_gemeinde, anfrage_status, wunsch_technik, wunsch_helfende)
  values (btrim(p_titel), p_datum, 'anfrage', coalesce(nullif(btrim(p_ort), ''), 'Ort noch offen'), 'eingeladene',
          null, null, gname, btrim(p_was), gem, 'offen', coalesce(p_technik, false), p_helfende)
  returning id into neu;

  insert into public.veranstaltung_gemeinden (veranstaltung_id, gemeinde_id) values (neu, gem);

  if coalesce(nullif(btrim(p_kontakt_name), ''), nullif(btrim(p_kontakt_handy), '')) is not null then
    insert into public.ansprechpersonen (veranstaltung_id, name, handy)
    values (neu, nullif(btrim(p_kontakt_name), ''), nullif(btrim(p_kontakt_handy), ''));
  end if;

  perform privat.anfrage_zeiten_eintragen(neu, p_beginn, p_da_ab, p_da_bis);
  perform privat.erinnerungen_anstossen(jsonb_build_object('aktion', 'anfrage_neu', 'veranstaltung', neu));
  return neu;
end $$;
comment on function public.gast_anfrage_eintragen(text, date, text, text, boolean, int, text, text, time, time, time) is
  'Gast-Zugang: Gemeinde stellt eine Anfrage (art anfrage, Stand offen, zuerst nur für die Leitung sichtbar).';
revoke all on function public.gast_anfrage_eintragen(text, date, text, text, boolean, int, text, text, time, time, time) from public, anon;
grant execute on function public.gast_anfrage_eintragen(text, date, text, text, boolean, int, text, text, time, time, time) to authenticated;
