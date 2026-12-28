-- Automatische Tests der Rechte-Regeln
--
-- Läuft im „Probelauf“ bei jedem Pull Request (siehe .github/workflows/datenbank.yml).
-- Alles passiert in einer einzigen Transaktion, die am Ende zurückgerollt wird:
-- Die Tests legen eigene erfundene Personen an und hinterlassen keine Spuren.
--
-- Jede Zeile „✓ …“ ist eine bestandene Prüfung. Schlägt eine fehl, steht dort „✗ …“
-- und der Probelauf wird rot.

\set ON_ERROR_STOP on
\set QUIET on
\pset tuples_only on
\o /dev/null
set client_min_messages = notice;

begin;
set constraints all immediate; -- „mindestens eine Leitung“ sofort prüfen, nicht erst am Ende

-- ---------------------------------------------------------------------------
-- Werkzeuge
-- ---------------------------------------------------------------------------
create schema test;
grant usage on schema test to anon, authenticated;
create table test.konten (name text primary key, uid uuid not null);
create table test.fehler (nr serial, text text);
grant select on test.konten to anon, authenticated;
grant insert on test.fehler to anon, authenticated;
grant usage on sequence test.fehler_nr_seq to anon, authenticated;

-- Als wer läuft die nächste Prüfung? Bildet eine echte Anmeldung nach (wie Supabase es macht).
create function test.als(wer text) returns void language plpgsql as $$
begin
  if wer = 'server' then
    perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
    perform set_config('role', 'service_role', true);
  elsif wer = 'niemand' then
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    perform set_config('role', 'anon', true);
  else
    perform set_config('request.jwt.claims',
      json_build_object('sub', (select uid from test.konten where name = wer), 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
  end if;
end $$;

create function test.pruefe(ok boolean, beschreibung text) returns void language plpgsql as $$
begin
  if coalesce(ok, false) then
    raise notice '✓ %', beschreibung;
  else
    insert into test.fehler (text) values (beschreibung);
    raise notice '✗ %', beschreibung;
  end if;
end $$;

-- Erwartet: Es wird abgelehnt (Fehlermeldung) oder es betrifft keine einzige Zeile.
-- Wird in jedem Fall zurückgenommen.
create function test.verboten(befehl text, beschreibung text) returns void language plpgsql as $$
declare n int;
begin
  begin
    execute befehl;
    get diagnostics n = row_count;
    raise exception 'TEST_ZURUECK:%', n;
  exception when others then
    if sqlerrm like 'TEST_ZURUECK:%' and split_part(sqlerrm, ':', 2)::int > 0 then
      perform test.pruefe(false, beschreibung || ' (war aber erlaubt)');
    else
      perform test.pruefe(true, beschreibung);
    end if;
  end;
end $$;

-- Erwartet: klappt und betrifft mindestens eine Zeile. Die Änderung bleibt bestehen.
create function test.erlaubt(befehl text, beschreibung text) returns void language plpgsql as $$
declare n int;
begin
  execute befehl;
  get diagnostics n = row_count;
  perform test.pruefe(n > 0, beschreibung || case when n = 0 then ' (keine Zeile betroffen)' else '' end);
exception when others then
  perform test.pruefe(false, beschreibung || ' (Fehler: ' || sqlerrm || ')');
end $$;

create function test.anzahl(abfrage text) returns int language plpgsql as $$
declare n int;
begin
  execute 'select count(*) from (' || abfrage || ') x' into n;
  return n;
end $$;

grant usage on schema test to service_role;
grant select on test.konten to service_role;
grant insert on test.fehler to service_role;
grant usage on sequence test.fehler_nr_seq to service_role;
grant execute on all functions in schema test to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Erfundene Probe-Daten (nur für diesen Testlauf)
-- ---------------------------------------------------------------------------
insert into test.konten values
  ('Leitung', 'e0000000-0000-4000-8000-000000000001'),
  ('Tim',     'e0000000-0000-4000-8000-000000000002'),
  ('Paul',    'e0000000-0000-4000-8000-000000000003'),
  ('Mia',     'e0000000-0000-4000-8000-000000000004'),
  ('Emma',    'e0000000-0000-4000-8000-000000000005'),
  ('Noah',    'e0000000-0000-4000-8000-000000000006'),
  ('Ehemalig','e0000000-0000-4000-8000-000000000007'),
  ('Nord',    'e0000000-0000-4000-8000-000000000008'),
  ('Süd',     'e0000000-0000-4000-8000-000000000009'),
  ('Fremd',   'e0000000-0000-4000-8000-000000000010'),
  ('Eingeladen', 'e0000000-0000-4000-8000-000000000011');
-- Alle Probe-Konten waren schon einmal angemeldet, außer „Eingeladen“ (Einladung offen)
insert into auth.users (id, email, last_sign_in_at)
  select uid, lower(name) || '@test.invalid', case when name = 'Eingeladen' then null else now() end from test.konten;

insert into public.personen (id, name, ist_leitung, ist_technik, auth_user_id, entfernt_am) values
  ('e1000000-0000-4000-8000-000000000001', 'T Leitung', true,  false, 'e0000000-0000-4000-8000-000000000001', null),
  ('e1000000-0000-4000-8000-000000000002', 'T Tim',     false, true,  'e0000000-0000-4000-8000-000000000002', null),
  ('e1000000-0000-4000-8000-000000000003', 'T Paul',    false, true,  'e0000000-0000-4000-8000-000000000003', null),
  ('e1000000-0000-4000-8000-000000000004', 'T Mia',     false, false, 'e0000000-0000-4000-8000-000000000004', null),
  ('e1000000-0000-4000-8000-000000000005', 'T Emma',    false, false, 'e0000000-0000-4000-8000-000000000005', null),
  ('e1000000-0000-4000-8000-000000000006', 'T Noah',    false, false, 'e0000000-0000-4000-8000-000000000006', null),
  ('e1000000-0000-4000-8000-000000000007', 'T Ehemalig',false, false, 'e0000000-0000-4000-8000-000000000007', now()),
  ('e1000000-0000-4000-8000-000000000008', 'T Eingeladen', false, false, 'e0000000-0000-4000-8000-000000000011', null);
insert into public.personen_emails (person_id, email)
  select id, lower(replace(name, 'T ', '')) || '@test.invalid' from public.personen where id::text like 'e1000000%';

-- Andere Daten (z. B. Testdaten aus seed.sql) dürfen die Prüfungen nicht beeinflussen:
-- Für diesen Lauf ist nur die Probe-Leitung Leitung.
update public.personen set ist_leitung = false where id::text not like 'e1000000%';

insert into public.gemeinden (id, name, gesperrt, auth_user_id) values
  ('e2000000-0000-4000-8000-000000000001', 'Test-Gemeinde Nord', false, 'e0000000-0000-4000-8000-000000000008'),
  ('e2000000-0000-4000-8000-000000000002', 'Test-Gemeinde Süd',  true,  'e0000000-0000-4000-8000-000000000009');

-- Veranstaltungen (in 30 Tagen, damit nichts im Archiv liegt)
insert into public.veranstaltungen (id, titel, datum, art, sichtbarkeit, leitung_id, erstellt_von, helfende_gesucht) values
  ('e3000000-0000-4000-8000-000000000001', 'T: Für alle',          current_date + 30, 'juki',    'alle',        'e1000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000005', null),
  ('e3000000-0000-4000-8000-000000000002', 'T: Nur Technik',       current_date + 30, 'juki',    'technik',     'e1000000-0000-4000-8000-000000000002', 'e1000000-0000-4000-8000-000000000002', null),
  ('e3000000-0000-4000-8000-000000000003', 'T: Nur Eingeladene',   current_date + 31, 'juki',    'eingeladene', 'e1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', null),
  ('e3000000-0000-4000-8000-000000000004', 'T: Technik-Anfrage',   current_date + 32, 'anfrage', 'technik',     'e1000000-0000-4000-8000-000000000004', 'e1000000-0000-4000-8000-000000000004', null),
  ('e3000000-0000-4000-8000-000000000005', 'T: Helfende gesucht',  current_date + 33, 'anfrage', 'alle',        'e1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 2),
  ('e3000000-0000-4000-8000-000000000006', 'T: Mia hat Aufgabe',   current_date + 34, 'juki',    'eingeladene', 'e1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', null),
  ('e3000000-0000-4000-8000-000000000007', 'T: Gleicher Tag',      current_date + 32, 'juki',    'technik',     'e1000000-0000-4000-8000-000000000002', 'e1000000-0000-4000-8000-000000000002', null);
insert into public.veranstaltung_eingeladene values
  ('e3000000-0000-4000-8000-000000000003', 'e1000000-0000-4000-8000-000000000006');
insert into public.veranstaltung_gemeinden (veranstaltung_id, gemeinde_id) values
  ('e3000000-0000-4000-8000-000000000003', 'e2000000-0000-4000-8000-000000000001'),
  ('e3000000-0000-4000-8000-000000000001', 'e2000000-0000-4000-8000-000000000002');
insert into public.aufgaben (id, veranstaltung_id, titel, person_id, gemeinde_id, faellig_am) values
  ('e4000000-0000-4000-8000-000000000001', 'e3000000-0000-4000-8000-000000000001', 'Freie Aufgabe',     null, null, current_date + 20),
  ('e4000000-0000-4000-8000-000000000002', 'e3000000-0000-4000-8000-000000000001', 'Emmas Aufgabe',     'e1000000-0000-4000-8000-000000000005', null, current_date + 20),
  ('e4000000-0000-4000-8000-000000000003', 'e3000000-0000-4000-8000-000000000006', 'Mias Aufgabe',      'e1000000-0000-4000-8000-000000000004', null, current_date + 20),
  ('e4000000-0000-4000-8000-000000000004', 'e3000000-0000-4000-8000-000000000003', 'Aufgabe der Gemeinde', null, 'e2000000-0000-4000-8000-000000000001', current_date + 20);
insert into public.technik_anfragen (veranstaltung_id, beschreibung, angefragt_von_person) values
  ('e3000000-0000-4000-8000-000000000004', 'Ton und Licht', 'e1000000-0000-4000-8000-000000000004');
insert into public.ansprechpersonen (veranstaltung_id, name, email) values
  ('e3000000-0000-4000-8000-000000000004', 'Frau Beispiel', 'beispiel@test.invalid');
insert into public.helfende (veranstaltung_id, person_id) values
  ('e3000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000006');
insert into public.teile (id, name, kategorie, anzahl) values
  ('e5000000-0000-4000-8000-000000000001', 'T: Funkmikrofon', 'Ton', 4);

-- ---------------------------------------------------------------------------
-- Nicht angemeldet
-- ---------------------------------------------------------------------------
\echo
\echo '— Nicht angemeldet'
select test.als('niemand');
select test.verboten('select * from public.veranstaltungen', 'Ohne Anmeldung sieht man keine Veranstaltungen');
select test.verboten('select * from public.personen', 'Ohne Anmeldung sieht man keine Personen');
select test.verboten('select * from public.teile', 'Ohne Anmeldung sieht man keinen Technik-Bestand');
select test.verboten($$insert into public.veranstaltungen (titel, datum) values ('Hack', current_date)$$,
                     'Ohne Anmeldung kann man nichts anlegen');
select test.verboten('select * from public.einladungsstatus()', 'Ohne Anmeldung gibt es keinen Einladungsstatus');
reset role;

-- Server-Funktionen (z. B. „leute“) legen Einträge mit dem geheimen Schlüssel an
select test.als('server');
select test.pruefe(test.anzahl('select * from public.personen') >= 7,
  'Server-Funktion kann Personen lesen (Rolle prüfen, Einladungen)');
select test.erlaubt($$insert into public.personen (name) values ('T: Vom Server')$$,
  'Server-Funktion kann Personen anlegen (für Einladungen)');
select test.pruefe(test.anzahl('select * from public.personen_emails') >= 7
               and test.anzahl('select * from public.einladungsstatus()') = 0,
  'Server-Funktion liest E-Mail-Adressen; Einladungsstatus nur für angemeldete Leitung');
select test.erlaubt($$insert into public.veranstaltungen (titel, datum) values ('T: Vom Server', current_date + 50)$$,
  'Server-Funktion kann Veranstaltungen anlegen (für spätere Automationen)');
reset role;
delete from public.veranstaltungen where titel = 'T: Vom Server';
delete from public.personen where name = 'T: Vom Server';

-- Ein Konto, das zu keiner Person/Gemeinde gehört (z. B. irgendwie angelegt), sieht nichts
select test.als('Fremd');
select test.pruefe(test.anzahl('select * from public.veranstaltungen') = 0, 'Fremdes Konto ohne Einladung sieht keine Veranstaltung');
select test.pruefe(test.anzahl('select * from public.personen') = 0, 'Fremdes Konto ohne Einladung sieht keine Personen');
reset role;

-- ---------------------------------------------------------------------------
-- Mitglied (Mia)
-- ---------------------------------------------------------------------------
\echo
\echo '— Mitglied'
select test.als('Mia');
select test.pruefe(test.anzahl($$select * from public.veranstaltungen where titel = 'T: Für alle'$$) = 1,
  'Mitglied sieht Veranstaltung „Alle in der JuKi“');
select test.pruefe(test.anzahl($$select * from public.veranstaltungen where titel = 'T: Nur Technik'$$) = 0,
  'Mitglied sieht keine Nur-Technik-Veranstaltung');
select test.pruefe(test.anzahl($$select * from public.veranstaltungen where titel = 'T: Nur Eingeladene'$$) = 0,
  'Mitglied sieht keine Veranstaltung, zu der es nicht eingeladen ist');
select test.pruefe(test.anzahl($$select * from public.veranstaltungen where titel = 'T: Mia hat Aufgabe'$$) = 1,
  'Mitglied sieht Veranstaltung, in der es eine Aufgabe hat');
select test.pruefe(test.anzahl($$select * from public.technik_anfragen where status = 'angefragt'
    and veranstaltung_id = 'e3000000-0000-4000-8000-000000000004'$$) = 1,
  'Mitglied sieht den Status seiner eigenen Technik-Anfrage');
select test.pruefe(test.anzahl('select * from public.ansprechpersonen') = 1,
  'Mitglied sieht die Ansprechperson seiner eigenen Anfrage');
select test.pruefe(test.anzahl('select * from public.teile') = 0, 'Mitglied sieht keinen Technik-Bestand');
select test.pruefe(test.anzahl('select * from public.reservierungen') = 0, 'Mitglied sieht keine geplanten Geräte');
select test.pruefe(test.anzahl('select * from public.personen_emails') = 1, 'Mitglied sieht nur die eigene E-Mail-Adresse');
select test.pruefe(test.anzahl('select * from public.personen') >= 7, 'Mitglied sieht Namen und Rollen der anderen');
select test.verboten($$update public.personen set ist_leitung = true where name = 'T Mia'$$,
  'Mitglied kann sich nicht selbst zur Leitung machen');
select test.verboten($$update public.personen set auth_user_id = null where name = 'T Emma'$$,
  'Niemand kann per App das Login-Konto einer Person umhängen');
select test.erlaubt($$update public.aufgaben set person_id = privat.ich() where titel = 'Freie Aufgabe'$$,
  'Mitglied übernimmt eine freie Aufgabe');
select test.verboten($$update public.aufgaben set person_id = privat.ich() where titel = 'Emmas Aufgabe'$$,
  'Mitglied kann keine Aufgabe übernehmen, die schon jemand anderes hat');
select test.verboten($$update public.aufgaben set faellig_am = current_date + 99 where titel = 'Freie Aufgabe'$$,
  'Mitglied kann die Deadline nicht ändern (macht die Veranstaltungsleitung)');
select test.erlaubt($$update public.aufgaben set erledigt_am = now() where titel = 'Mias Aufgabe'$$,
  'Mitglied hakt eigene Aufgabe ab');
select test.verboten($$update public.aufgaben set erledigt_am = now() where titel = 'Emmas Aufgabe'$$,
  'Mitglied kann fremde Aufgaben nicht abhaken');
select test.verboten($$insert into public.aufgaben (veranstaltung_id, titel, faellig_am)
    values ('e3000000-0000-4000-8000-000000000001', 'Neu', current_date)$$,
  'Mitglied legt in fremder Veranstaltung keine Aufgaben an');
select test.erlaubt($$insert into public.kommentare (aufgabe_id, text) values ('e4000000-0000-4000-8000-000000000002', 'Frage!')$$,
  'Mitglied kommentiert eine Aufgabe');
select test.verboten($$insert into public.kommentare (aufgabe_id, person_id, text)
    values ('e4000000-0000-4000-8000-000000000002', 'e1000000-0000-4000-8000-000000000005', 'Gefälscht')$$,
  'Mitglied kann nicht unter fremdem Namen kommentieren');
select test.verboten($$insert into public.helfende (veranstaltung_id, person_id)
    values ('e3000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000005')$$,
  'Mitglied kann niemand anderen als Helfende:n eintragen');
select test.erlaubt($$insert into public.helfende (veranstaltung_id) values ('e3000000-0000-4000-8000-000000000005')$$,
  'Mitglied trägt sich als Helfende:r ein (damit ist die Anfrage voll)');
select test.verboten($$insert into public.technik_vor_ort (veranstaltung_id) values ('e3000000-0000-4000-8000-000000000004')$$,
  'Mitglied ohne Technik-Rolle kann sich nicht vor Ort eintragen');
select test.verboten($$update public.technik_anfragen set status = 'abgelehnt', ablehnungsgrund = 'x'$$,
  'Mitglied kann Technik-Anfragen nicht annehmen oder ablehnen');
select test.erlaubt($$insert into public.veranstaltungen (titel, datum) values ('T: Von Mia', current_date + 40)$$,
  'Mitglied legt eine Veranstaltung an');
select test.verboten($$insert into public.veranstaltungen (titel, datum, erstellt_von)
    values ('T: Gefälscht', current_date + 40, 'e1000000-0000-4000-8000-000000000005')$$,
  'Mitglied kann keine Veranstaltung im Namen von jemand anderem anlegen');
select test.verboten($$insert into public.teile (name) values ('Hack')$$, 'Mitglied legt keine Lager-Teile an');
select test.pruefe(test.anzahl('select * from public.einladungsstatus()') = 0,
  'Mitglied sieht nicht, wer sich wann angemeldet hat');
reset role;

-- ---------------------------------------------------------------------------
-- Andere Mitglieder (Emma, Noah)
-- ---------------------------------------------------------------------------
select test.als('Emma');
-- seit 16.12.2026: volle Anfrage bleibt sichtbar, bis auch 2 Ersatz-Plätze voll sind (Ersatz-Tests weiter unten)
select test.pruefe(test.anzahl($$select * from public.veranstaltungen where titel = 'T: Helfende gesucht'$$) = 1,
  'Volle Helfenden-Anfrage bleibt sichtbar, solange Ersatz-Plätze frei sind');
select test.erlaubt($$insert into public.helfende (veranstaltung_id) values ('e3000000-0000-4000-8000-000000000005')$$,
  'Bei voller Helfenden-Anfrage kann man sich als Ersatz eintragen');
select test.erlaubt($$delete from public.helfende where veranstaltung_id = 'e3000000-0000-4000-8000-000000000005' and person_id = privat.ich()$$,
  'Ersatz trägt sich wieder aus');
select test.pruefe(test.anzahl('select * from public.ansprechpersonen') = 0,
  'Mitglied sieht keine Ansprechpersonen fremder Anfragen');
select test.erlaubt($$update public.veranstaltungen set leitung_id = 'e1000000-0000-4000-8000-000000000006'
    where titel = 'T: Für alle'$$,
  'Veranstaltungsleitung kann die Leitung an jemand anderen abgeben');
reset role;

select test.als('Noah');
select test.pruefe(test.anzahl($$select * from public.veranstaltungen where titel = 'T: Nur Eingeladene'$$) = 1,
  'Eingeladenes Mitglied sieht die Veranstaltung „Nur Eingeladene“');
select test.pruefe(test.anzahl($$select * from public.veranstaltungen where titel = 'T: Helfende gesucht'$$) = 1,
  'Eingetragene:r sieht die volle Helfenden-Anfrage weiterhin');
select test.erlaubt($$update public.aufgaben set faellig_am = current_date + 25 where titel = 'Emmas Aufgabe'$$,
  'Neue Veranstaltungsleitung verteilt Aufgaben und ändert Deadlines');
reset role;

-- ---------------------------------------------------------------------------
-- Technik (Tim)
-- ---------------------------------------------------------------------------
\echo
\echo '— Technik'
select test.als('Tim');
select test.pruefe(test.anzahl($$select * from public.veranstaltungen where titel = 'T: Nur Technik'$$) = 1,
  'Technik sieht Nur-Technik-Veranstaltungen');
select test.pruefe(test.anzahl($$select * from public.veranstaltungen where titel = 'T: Technik-Anfrage'$$) = 1,
  'Technik sieht Anfragen, die Technik brauchen');
select test.pruefe(test.anzahl($$select * from public.veranstaltungen where titel = 'T: Nur Eingeladene'$$) = 0,
  'Technik sieht keine Veranstaltung „Nur Eingeladene“ ohne Einladung');
select test.pruefe(test.anzahl($$select * from public.ansprechpersonen
    where veranstaltung_id = 'e3000000-0000-4000-8000-000000000004'$$) = 1, 'Technik sieht die Ansprechperson einer Anfrage');
select test.pruefe(test.anzahl('select * from public.personen_emails') = 1, 'Technik sieht nur die eigene E-Mail-Adresse');
select test.pruefe(test.anzahl('select * from public.teile') >= 1, 'Technik sieht den Bestand');
select test.erlaubt($$insert into public.teile (name, kategorie, anzahl) values ('T: Kabel', 'Kabel', 10)$$,
  'Technik legt ein neues Teil an');
select test.erlaubt($$update public.technik_anfragen set status = 'angenommen', zustaendig_id = privat.ich()
    where veranstaltung_id = 'e3000000-0000-4000-8000-000000000004'$$,
  'Technik nimmt eine Anfrage an');
select test.verboten($$update public.technik_anfragen set status = 'geplant'
    where veranstaltung_id = 'e3000000-0000-4000-8000-000000000004'$$,
  '„Geplant“ geht erst mit mindestens einem Techniker vor Ort');
select test.verboten($$insert into public.technik_vor_ort (veranstaltung_id, person_id)
    values ('e3000000-0000-4000-8000-000000000004', 'e1000000-0000-4000-8000-000000000004')$$,
  'Vor Ort eintragen kann man nur Leute aus der Technik');
select test.erlaubt($$insert into public.technik_vor_ort (veranstaltung_id, person_id)
    values ('e3000000-0000-4000-8000-000000000004', 'e1000000-0000-4000-8000-000000000003')$$,
  'Technik trägt einen anderen Techniker vor Ort ein');
select test.erlaubt($$delete from public.technik_vor_ort
    where veranstaltung_id = 'e3000000-0000-4000-8000-000000000004' and person_id = 'e1000000-0000-4000-8000-000000000003'$$,
  'Technik trägt einen anderen Techniker wieder aus');
select test.erlaubt($$insert into public.technik_vor_ort (veranstaltung_id) values ('e3000000-0000-4000-8000-000000000004')$$,
  'Technik trägt sich selbst vor Ort ein');
select test.erlaubt($$update public.technik_anfragen set status = 'geplant'
    where veranstaltung_id = 'e3000000-0000-4000-8000-000000000004'$$,
  'Mit Techniker vor Ort kann die Anfrage auf „Geplant“');
select test.verboten($$update public.veranstaltungen set titel = 'Umbenannt' where titel = 'T: Technik-Anfrage'$$,
  'Technik kann den Titel einer fremden Anfrage nicht ändern');
select test.erlaubt($$update public.veranstaltungen set ort = 'Gemeindehaus' where titel = 'T: Technik-Anfrage'$$,
  'Technik passt den Ort einer Anfrage an');
select test.erlaubt($$insert into public.zeitplan_punkte (veranstaltung_id, uhrzeit, was)
    values ('e3000000-0000-4000-8000-000000000004', '15:00', 'Aufbau')$$,
  'Technik trägt den Zeitplan einer Anfrage ein');
select test.erlaubt($$insert into public.reservierungen (veranstaltung_id, teil_id, anzahl)
    values ('e3000000-0000-4000-8000-000000000004', 'e5000000-0000-4000-8000-000000000001', 3)$$,
  'Technik verplant 3 von 4 Funkmikros');
select test.verboten($$insert into public.reservierungen (veranstaltung_id, teil_id, anzahl)
    values ('e3000000-0000-4000-8000-000000000007', 'e5000000-0000-4000-8000-000000000001', 2)$$,
  'Am selben Tag lassen sich nicht mehr Mikros verplanen, als frei sind');
select test.erlaubt($$insert into public.defekte (teil_id, beschreibung) values ('e5000000-0000-4000-8000-000000000001', 'Wackelkontakt')$$,
  'Technik meldet einen Defekt');
select test.verboten($$insert into public.reservierungen (veranstaltung_id, teil_id, anzahl)
    values ('e3000000-0000-4000-8000-000000000007', 'e5000000-0000-4000-8000-000000000001', 1)$$,
  'Defekte Stücke zählen nicht als verfügbar');
select test.verboten($$insert into public.anfrage_mails (veranstaltung_id, art, text)
    values ('e3000000-0000-4000-8000-000000000004', 'rueckfrage', 'Mikros oder nur Boxen?')$$,
  'Verschickte Mails trägt nur der Server in den Verlauf ein (keine erfundene „Rückfrage“)');
select test.verboten($$insert into public.anfrage_mails (veranstaltung_id, art, text)
    values ('e3000000-0000-4000-8000-000000000004', 'zusage', 'Alles klar')$$,
  'Auch keine erfundene „Zusage“');
select test.erlaubt($$insert into public.anfrage_mails (veranstaltung_id, art, text)
    values ('e3000000-0000-4000-8000-000000000004', 'antwort', 'Nur Boxen, danke!')$$,
  'Technik übernimmt die Antwort der Ansprechperson in den Mailverlauf');
select test.erlaubt($$delete from public.anfrage_mails where art = 'antwort'
    and veranstaltung_id = 'e3000000-0000-4000-8000-000000000004'$$, 'Technik entfernt eine falsch übernommene Antwort');
reset role;
select test.pruefe(not exists (select 1 from public.anfrage_mails where art = 'antwort'
                   and veranstaltung_id = 'e3000000-0000-4000-8000-000000000004'),
  'Eigene übernommene Antwort ist wieder weg');
-- Was der Server verschickt hat, bleibt im Verlauf
insert into public.anfrage_mails (veranstaltung_id, art, text)
  values ('e3000000-0000-4000-8000-000000000004', 'zusage', 'Die Technik ist geplant.');
select test.als('Tim');
select test.verboten($$delete from public.anfrage_mails where veranstaltung_id = 'e3000000-0000-4000-8000-000000000004'$$,
  'Verschickte Mails bleiben im Verlauf (lassen sich nicht löschen)');
reset role;
reset role;

-- Anfragende sehen nur Status und wer vor Ort ist, keine Geräte und keine Mails
select test.als('Mia');
select test.pruefe(test.anzahl($$select * from public.technik_anfragen where status = 'geplant'
                 and veranstaltung_id = 'e3000000-0000-4000-8000-000000000004'$$) = 1
               and test.anzahl($$select * from public.technik_vor_ort
                 where veranstaltung_id = 'e3000000-0000-4000-8000-000000000004'$$) = 1,
  'Anfragende sehen „Geplant“ und wer vor Ort ist');
select test.pruefe(test.anzahl('select * from public.reservierungen') = 0
               and test.anzahl('select * from public.anfrage_mails') = 0,
  'Anfragende sehen keine Geräte und keinen Mailverlauf');
reset role;

-- ---------------------------------------------------------------------------
-- Gast-Gemeinde
-- ---------------------------------------------------------------------------
\echo
\echo '— Gast'
select test.als('Nord');
select test.pruefe(test.anzahl($$select * from public.veranstaltungen where titel like 'T:%'$$) = 1,
  'Gast sieht nur die Veranstaltung, zu der die Gemeinde eingeladen ist');
select test.pruefe(test.anzahl('select * from public.gemeinden') = 1, 'Gast sieht nur die eigene Gemeinde');
select test.pruefe(test.anzahl('select * from public.personen_emails') = 0, 'Gast sieht keine E-Mail-Adressen');
select test.pruefe(test.anzahl($$select * from public.personen where name = 'T Mia'$$) = 0,
  'Gast sieht keine Namen von Leuten, die mit der Veranstaltung nichts zu tun haben');
select test.pruefe(test.anzahl($$select * from public.personen where name = 'T Leitung'$$) = 1,
  'Gast sieht die Veranstaltungsleitung');
select test.erlaubt($$update public.aufgaben set erledigt_am = now() where titel = 'Aufgabe der Gemeinde'$$,
  'Gast hakt die Aufgabe der eigenen Gemeinde ab');
select test.erlaubt($$insert into public.kommentare (aufgabe_id, text) values ('e4000000-0000-4000-8000-000000000004', 'Erledigt!')$$,
  'Gast kommentiert');
select test.erlaubt($$insert into public.dateien (veranstaltung_id, titel, link)
    values ('e3000000-0000-4000-8000-000000000003', 'Ideen', 'https://example.org/ideen')$$,
  'Gast fügt eine Datei (Link) hinzu');
select test.verboten($$insert into public.veranstaltungen (titel, datum) values ('Gast-Event', current_date)$$,
  'Gast legt keine Veranstaltungen an');
select test.verboten($$insert into public.veranstaltung_gemeinden (veranstaltung_id, gemeinde_id)
    values ('e3000000-0000-4000-8000-000000000001', 'e2000000-0000-4000-8000-000000000001')$$,
  'Gast lädt sich nicht selbst zu anderen Veranstaltungen ein');
reset role;

select test.als('Süd');
select test.pruefe(test.anzahl('select * from public.veranstaltungen') = 0,
  'Gesperrte Gemeinde sieht nichts mehr, obwohl sie eingeladen ist');
reset role;

-- Zugangscodes: nur der Server und (über gemeinde_zugaenge) die Leitung
insert into public.gemeinde_codes (gemeinde_id, code)
  select id, 'TESTCODE2345' from public.gemeinden where name = 'Test-Gemeinde Nord' on conflict do nothing;
select test.als('Nord');
select test.verboten('select * from public.gemeinde_codes', 'Gast kommt nicht an die Codetabelle');
select test.pruefe(test.anzahl('select * from public.gemeinde_zugaenge()') = 0, 'Gast sieht keine Codes');
reset role;
select test.als('Mia');
select test.verboten('select * from public.gemeinde_codes', 'Mitglied kommt nicht an die Codetabelle');
select test.pruefe(test.anzahl('select * from public.gemeinde_zugaenge()') = 0, 'Mitglied sieht keine Codes');
reset role;
select test.als('Leitung');
select test.pruefe((select code from public.gemeinde_zugaenge() z join public.gemeinden g on g.id = z.gemeinde_id
                    where g.name = 'Test-Gemeinde Nord') = 'JUKI-TEST-CODE-2345', 'Leitung sieht den Code zum Weitergeben');
reset role;

-- ---------------------------------------------------------------------------
-- Leitung
-- ---------------------------------------------------------------------------
\echo
\echo '— Leitung'
select test.als('Leitung');
select test.pruefe(test.anzahl($$select * from public.veranstaltungen where titel like 'T:%'$$) = 8,
  'Leitung sieht alle Veranstaltungen');
select test.pruefe(test.anzahl('select * from public.personen_emails') >= 7, 'Leitung sieht alle E-Mail-Adressen');
select test.pruefe(test.anzahl('select * from public.teile') = 0, 'Leitung ohne Technik-Rolle sieht keinen Bestand (seit Paket 2)');
select test.verboten($$update public.personen set entfernt_am = now() where name = 'T Leitung'$$,
  'Leitung kann sich nicht selbst entfernen');
select test.verboten($$update public.personen set ist_leitung = false where name = 'T Leitung'$$,
  'Die letzte Leitung kann ihre Rolle nicht abgeben');
select test.verboten($$update public.personen set ist_technik = true where name = 'T Emma'$$, 'Leitung ohne Technik-Rolle vergibt keine Technik-Rolle');
select test.erlaubt($$update public.personen set entfernt_am = now() where name = 'T Paul'$$, 'Leitung entfernt eine Person, auch aus der Technik');
select test.verboten($$delete from public.teile where name = 'T: Kabel'$$, 'Leitung ohne Technik-Rolle löscht keine Lager-Teile');
select test.erlaubt($$update public.gemeinden set gesperrt = true where name = 'Test-Gemeinde Nord'$$, 'Leitung sperrt eine Gemeinde');
select test.erlaubt($$insert into public.personen (name) values ('T: Neue Person')$$, 'Leitung lädt eine neue Person ein');
select test.erlaubt($$delete from public.personen where name = 'T: Neue Person'$$, 'Leitung zieht eine offene Einladung zurück');
select test.verboten($$delete from public.personen where name = 'T Mia'$$,
  'Wer schon angemeldet war, wird nicht gelöscht, sondern entfernt (Namen bleiben erhalten)');
select test.pruefe(test.anzahl($$select * from public.einladungsstatus()
    where person_id = 'e1000000-0000-4000-8000-000000000008' and zuletzt_angemeldet_am is null$$) = 1
               and test.anzahl($$select * from public.einladungsstatus()
    where person_id = 'e1000000-0000-4000-8000-000000000004' and zuletzt_angemeldet_am is not null$$) = 1,
  'Leitung sieht, wessen Einladung noch offen ist und wer schon angemeldet war');
select test.erlaubt($$delete from public.personen where name = 'T Eingeladen'$$,
  'Leitung zieht eine Einladung zurück, die noch nie benutzt wurde');
reset role;
select test.als('Tim');
select test.erlaubt($$delete from public.teile where name = 'T: Kabel'$$, 'Technik löscht ein Lager-Teil');
reset role;

-- Folgen des Entfernens und Sperrens
select test.als('Leitung');
select test.erlaubt($$update public.personen set entfernt_am = now() where name = 'T Emma'$$, 'Leitung entfernt Emma');
select test.pruefe(test.anzahl($$select * from public.aufgaben where titel = 'Emmas Aufgabe' and person_id is null$$) = 1,
  'Offene Aufgaben einer entfernten Person werden wieder frei');
reset role;
select test.als('Emma');
select test.pruefe(test.anzahl('select * from public.veranstaltungen') = 0, 'Entfernte Person sieht nichts mehr');
reset role;
select test.als('Ehemalig');
select test.pruefe(test.anzahl('select * from public.personen') = 0, 'Entfernte Person sieht keine Personen');
reset role;
select test.als('Nord');
select test.pruefe(test.anzahl('select * from public.veranstaltungen') = 0, 'Gemeinde sieht nach dem Sperren nichts mehr');
reset role;

-- ---------------------------------------------------------------------------
-- Etappe 4a: Anlegen mit Vorlage, Datum verschieben
-- ---------------------------------------------------------------------------
\echo
\echo '— Anlegen mit Vorlage'
reset role;
insert into public.vorlagen (id, name, standard_zeitplan) values
  ('e6000000-0000-4000-8000-000000000001', 'T: Vorlage', '[{"zeit":"15:00","was":"Aufbau"},{"zeit":"18:00","was":"Beginn"}]');
insert into public.vorlage_aufgaben (vorlage_id, titel, tage_relativ, reihenfolge) values
  ('e6000000-0000-4000-8000-000000000001', 'T: Lange vorher', -400, 1),
  ('e6000000-0000-4000-8000-000000000001', 'T: Eine Woche vorher', -7, 2);
create table test.merk (name text primary key, id uuid);
grant select, insert on test.merk to authenticated;

select test.als('Mia');
select test.erlaubt($$insert into test.merk select 'mia-neu', public.veranstaltung_anlegen(
    'T: Mit Vorlage', current_date + 60, 'e6000000-0000-4000-8000-000000000001', '', 'alle',
    'e1000000-0000-4000-8000-000000000006', '{}')$$,
  'Mitglied legt eine Veranstaltung mit Vorlage an und gibt Noah die Leitung');
reset role;
select test.pruefe((select count(*) from public.aufgaben a join test.merk m on m.id = a.veranstaltung_id
                    where m.name = 'mia-neu') = 2,
  'Aufgaben aus der Vorlage werden mit angelegt, obwohl jemand anderes leitet');
select test.pruefe((select a.faellig_am from public.aufgaben a join test.merk m on m.id = a.veranstaltung_id
                    where m.name = 'mia-neu' and a.titel = 'T: Eine Woche vorher') = current_date + 53,
  'Deadline mit Abstand zur Veranstaltung (7 Tage vorher)');
select test.pruefe((select a.faellig_am from public.aufgaben a join test.merk m on m.id = a.veranstaltung_id
                    where m.name = 'mia-neu' and a.titel = 'T: Lange vorher') = current_date,
  'Deadlines, die schon vorbei wären, landen auf heute');
select test.pruefe((select count(*) from public.zeitplan_punkte z join test.merk m on m.id = z.veranstaltung_id
                    where m.name = 'mia-neu') = 2
               and (select v.ort from public.veranstaltungen v join test.merk m on m.id = v.id where m.name = 'mia-neu') = 'Pauluskirche'
               and (select v.erstellt_von from public.veranstaltungen v join test.merk m on m.id = v.id where m.name = 'mia-neu')
                   = 'e1000000-0000-4000-8000-000000000004',
  'Zeitplan aus der Vorlage, Ort Pauluskirche als Standard, Mia als Anlegende eingetragen');

select test.als('Mia');
select test.verboten($$select public.veranstaltung_anlegen('T: Geheim', current_date + 60, null, null, 'technik', null, '{}')$$,
  'Mitglied ohne Technik-Rolle kann „Nur Technik“ nicht wählen');
select test.verboten($$select public.veranstaltung_anlegen('T: Entfernt', current_date + 60, null, null, 'alle',
    'e1000000-0000-4000-8000-000000000007', '{}')$$,
  'Entfernte Person kann nicht Leitung werden');
select test.erlaubt($$insert into test.merk select 'mia-eingeladen', public.veranstaltung_anlegen(
    'T: Kleine Runde', current_date + 61, null, 'Jugendraum', 'eingeladene', null,
    '{e1000000-0000-4000-8000-000000000006}')$$,
  'Mitglied legt eine Veranstaltung „Nur Eingeladene“ an');
select test.pruefe(test.anzahl($$select * from public.veranstaltung_eingeladene e join test.merk m on m.id = e.veranstaltung_id
    where m.name = 'mia-eingeladen'$$) = 2,
  'Eingeladen sind die Ausgewählten und wer anlegt');
select test.verboten($$select public.veranstaltung_verschieben(id, current_date + 70, true) from test.merk where name = 'mia-neu'$$,
  'Wer nur angelegt hat (Leitung abgegeben), verschiebt das Datum nicht');
reset role;

select test.als('Noah');
select test.erlaubt($$select public.veranstaltung_verschieben(id, current_date + 70, true) from test.merk where name = 'mia-neu'$$,
  'Veranstaltungsleitung verschiebt das Datum');
reset role;
select test.pruefe((select a.faellig_am from public.aufgaben a join test.merk m on m.id = a.veranstaltung_id
                    where m.name = 'mia-neu' and a.titel = 'T: Eine Woche vorher') = current_date + 63,
  'Offene Deadlines wandern beim Verschieben mit');

select test.als('Fremd');
select test.verboten($$select public.veranstaltung_anlegen('T: Fremd', current_date + 60, null, null, 'alle', null, '{}')$$,
  'Fremdes Konto kann keine Veranstaltung anlegen');
reset role;
select test.als('Nord');
select test.verboten($$select public.veranstaltung_anlegen('T: Gast', current_date + 60, null, null, 'alle', null, '{}')$$,
  'Gast kann keine Veranstaltung anlegen');
reset role;
select test.als('niemand');
select test.verboten($$select public.veranstaltung_anlegen('T: Anonym', current_date + 60, null, null, 'alle', null, '{}')$$,
  'Ohne Anmeldung kann niemand anlegen');
reset role;

-- ---------------------------------------------------------------------------
-- Etappe 4b: Nochmal aufführen, Nachbesprechung, Dateien als Link
-- ---------------------------------------------------------------------------
\echo
\echo '— Nochmal aufführen'
reset role;
insert into public.veranstaltungen (id, titel, datum, sichtbarkeit, leitung_id, erstellt_von, nachbesprechung) values
  ('e3000000-0000-4000-8000-000000000020', 'T: Vergangen', current_date - 100, 'alle',
   'e1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'Lief gut');
insert into public.zeitplan_punkte (veranstaltung_id, uhrzeit, was) values
  ('e3000000-0000-4000-8000-000000000020', '15:00', 'Aufbau'), ('e3000000-0000-4000-8000-000000000020', '18:00', 'Beginn');
insert into public.aufgaben (veranstaltung_id, titel, person_id, faellig_am, erledigt_am) values
  ('e3000000-0000-4000-8000-000000000020', 'T: Früh', 'e1000000-0000-4000-8000-000000000004', current_date - 130, now()),
  ('e3000000-0000-4000-8000-000000000020', 'T: Kurz vorher', 'e1000000-0000-4000-8000-000000000004', current_date - 101, now());
insert into public.dateien (veranstaltung_id, titel, link, person_id) values
  ('e3000000-0000-4000-8000-000000000020', 'T: Ablauf', 'https://example.org/ablauf', 'e1000000-0000-4000-8000-000000000001');

select test.als('Mia');
select test.verboten($$update public.veranstaltungen set nachbesprechung = 'Hack' where id = 'e3000000-0000-4000-8000-000000000020'$$,
  'Mitglied ändert die Nachbesprechung einer fremden Veranstaltung nicht');
select test.verboten($$update public.veranstaltungen set konzept_id = null where id = 'e3000000-0000-4000-8000-000000000020'$$,
  'Mitglied kann fremde Veranstaltungen nicht selbst mit Konzepten verknüpfen');
select test.erlaubt($$insert into test.merk select 'nochmal', public.veranstaltung_nochmal(
    'e3000000-0000-4000-8000-000000000020', 'T: Zweite Runde', current_date + 30, '', null)$$,
  'Mitglied führt eine fremde, vergangene Veranstaltung nochmal auf');
reset role;
select test.pruefe((select v.konzept_id from public.veranstaltungen v where v.id = 'e3000000-0000-4000-8000-000000000020') is not null
               and (select v.konzept_id from public.veranstaltungen v join test.merk m on m.id = v.id where m.name = 'nochmal')
                 = (select v.konzept_id from public.veranstaltungen v where v.id = 'e3000000-0000-4000-8000-000000000020'),
  'Beide Aufführungen hängen am selben (neu angelegten) Konzept');
select test.pruefe((select k.name from public.konzepte k join public.veranstaltungen v on v.konzept_id = k.id
                    where v.id = 'e3000000-0000-4000-8000-000000000020') = 'T: Vergangen',
  'Das Konzept heißt wie die erste Aufführung');
select test.pruefe((select count(*) from public.zeitplan_punkte z join test.merk m on m.id = z.veranstaltung_id where m.name = 'nochmal') = 2
               and (select count(*) from public.dateien d join test.merk m on m.id = d.veranstaltung_id where m.name = 'nochmal') = 1,
  'Zeitplan und Dateien werden kopiert');
select test.pruefe((select count(*) from public.aufgaben a join test.merk m on m.id = a.veranstaltung_id
                    where m.name = 'nochmal' and a.person_id is null and a.erledigt_am is null) = 2,
  'Aufgaben werden ohne Personen und offen kopiert');
select test.pruefe((select a.faellig_am from public.aufgaben a join test.merk m on m.id = a.veranstaltung_id
                    where m.name = 'nochmal' and a.titel = 'T: Kurz vorher') = current_date + 29
               and (select a.faellig_am from public.aufgaben a join test.merk m on m.id = a.veranstaltung_id
                    where m.name = 'nochmal' and a.titel = 'T: Früh') = current_date,
  'Deadlines behalten den Abstand zur Veranstaltung (nie vor heute)');
select test.pruefe((select v.leitung_id from public.veranstaltungen v join test.merk m on m.id = v.id where m.name = 'nochmal')
                   = 'e1000000-0000-4000-8000-000000000004'
               and (select v.nachbesprechung from public.veranstaltungen v join test.merk m on m.id = v.id where m.name = 'nochmal') is null,
  'Wer nochmal aufführt, leitet; die Nachbesprechung beginnt leer');

select test.als('Mia');
select test.verboten($$select public.veranstaltung_nochmal('e3000000-0000-4000-8000-000000000003', 'T: Geheim', current_date + 40, '', null)$$,
  'Was man nicht sehen darf, kann man auch nicht nochmal aufführen');
select test.erlaubt($$update public.veranstaltungen v set nachbesprechung = 'Nächstes Mal früher anfangen'
    from test.merk m where m.name = 'nochmal' and v.id = m.id$$,
  'Veranstaltungsleitung schreibt die Nachbesprechung');
select test.erlaubt($$insert into public.dateien (konzept_id, titel, link)
    select konzept_id, 'T: Konzept-Datei', 'https://example.org/konzept' from public.veranstaltungen where id = 'e3000000-0000-4000-8000-000000000020'$$,
  'Mitglied hängt einen Link an das Konzept (sichtbar in allen Aufführungen)');
select test.verboten($$insert into public.dateien (veranstaltung_id, titel, link)
    values ('e3000000-0000-4000-8000-000000000020', 'T: Kein https', 'http://example.org/x')$$,
  'Nur sichere Links (https) werden angenommen');
reset role;
select test.als('Tim');
select test.verboten($$delete from public.dateien where titel = 'T: Konzept-Datei'$$,
  'Fremde Dateien löscht nur, wer sie hinzugefügt hat, verwaltet oder leitet');
reset role;
select test.als('Nord');
select test.verboten($$select public.veranstaltung_nochmal('e3000000-0000-4000-8000-000000000003', 'T: Gast', current_date + 40, '', null)$$,
  'Gast kann nicht nochmal aufführen');
reset role;

-- ---------------------------------------------------------------------------
-- Etappe 5a: Anfrage eintragen
-- ---------------------------------------------------------------------------
\echo
\echo '— Anfrage eintragen'
select test.als('Mia');
select test.erlaubt($$insert into test.merk select 'anfrage-technik', public.anfrage_eintragen(
    'T: Konfi-Abschluss', 'Gemeinde Süd, per WhatsApp', current_date + 45, 'Kirche Süd', 'Ton und Licht für den Altarraum',
    true, null, 'Frau Beispiel', '0170 0000000', 'beispiel@test.invalid', p_beginn => '16:00', p_da_ab => '14:00')$$,
  'Mitglied trägt eine Technik-Anfrage von außen ein');
select test.erlaubt($$insert into test.merk select 'anfrage-helfende', public.anfrage_eintragen(
    '', 'Gemeinde Ost', current_date + 46, '', 'Kaffee ausschenken', false, 3, null, null, null, p_beginn => '16:00', p_da_ab => '14:00')$$,
  'Mitglied trägt eine Helfenden-Anfrage ein (ohne Ansprechperson)');
select test.erlaubt($$insert into test.merk select 'anfrage-ohne-zeit', public.anfrage_eintragen('T: Ohne Zeit', 'X', current_date + 45, '', 'Etwas', true, null)$$,
  'Mitglieder: Uhrzeiten sind freiwillig (Anfrage ohne Beginn und „da ab“)');
select test.pruefe(test.anzahl($$select * from public.zeitplan_punkte z join test.merk m on m.id = z.veranstaltung_id
    where m.name = 'anfrage-ohne-zeit'$$) = 0,
  'Ohne Uhrzeiten kommt nichts in den Zeitplan');
select test.erlaubt($$insert into test.merk select 'anfrage-nur-beginn', public.anfrage_eintragen('T: Nur Beginn', 'X', current_date + 45, '', 'Etwas', true, null, p_beginn => '18:00')$$,
  'Mitglieder: nur Beginn angeben geht auch');
select test.pruefe((select string_agg(to_char(z.uhrzeit, 'HH24:MI') || ' ' || z.was, ' | ') from public.zeitplan_punkte z
    join test.merk m on m.id = z.veranstaltung_id where m.name = 'anfrage-nur-beginn') = '18:00 Beginn',
  'Nur Beginn → ein Punkt „Beginn“ im Zeitplan');
select test.verboten($$select public.anfrage_eintragen('T: Zeit verdreht', 'X', current_date + 45, '', 'Etwas', true, null, p_beginn => '16:00', p_da_ab => '14:00', p_da_bis => '13:00')$$,
  '„Bis“ vor „Da ab“ wird abgelehnt');
select test.verboten($$select public.anfrage_eintragen('T: Nichts', 'X', current_date + 45, '', 'Etwas', false, null, p_beginn => '16:00', p_da_ab => '14:00')$$,
  'Ohne Technik und ohne Helfende wird nichts eingetragen');
select test.verboten($$select public.anfrage_eintragen('T: Mail', 'X', current_date + 45, '', 'Etwas', true, null, null, null, 'kaputt', p_beginn => '16:00', p_da_ab => '14:00')$$,
  'Falsche E-Mail-Adresse der Ansprechperson wird abgelehnt');
select test.pruefe(test.anzahl($$select * from public.ansprechpersonen a join test.merk m on m.id = a.veranstaltung_id
    where m.name = 'anfrage-technik'$$) = 1,
  'Wer einträgt, sieht die Ansprechperson');
select test.pruefe((select string_agg(to_char(z.uhrzeit, 'HH24:MI') || ' ' || z.was, ' | ' order by z.uhrzeit) from public.zeitplan_punkte z
                    join test.merk m on m.id = z.veranstaltung_id where m.name = 'anfrage-technik') = '14:00 JuKi-Team da (Aufbau/Treffen) | 16:00 Beginn',
  'Die Uhrzeiten stehen im Zeitplan der Anfrage');
reset role;
select test.pruefe((select v.sichtbarkeit || '/' || v.art || '/' || t.status from public.veranstaltungen v
                    join test.merk m on m.id = v.id join public.technik_anfragen t on t.veranstaltung_id = v.id
                    where m.name = 'anfrage-technik') = 'technik/anfrage/angefragt',
  'Technik-Anfrage ist „Nur Technik“ und steht auf „angefragt“');
select test.pruefe((select v.titel || '/' || v.sichtbarkeit || '/' || v.helfende_gesucht from public.veranstaltungen v
                    join test.merk m on m.id = v.id where m.name = 'anfrage-helfende') = 'Anfrage: Gemeinde Ost/alle/3'
               and not exists (select 1 from public.technik_anfragen t join test.merk m on m.id = t.veranstaltung_id where m.name = 'anfrage-helfende'),
  'Helfenden-Anfrage ist für alle sichtbar, ohne Technik; ohne Namen heißt sie „Anfrage: …“');
select test.als('Tim');
select test.pruefe(test.anzahl($$select * from public.veranstaltungen v join test.merk m on m.id = v.id where m.name = 'anfrage-technik'$$) = 1
               and test.anzahl($$select * from public.ansprechpersonen a join test.merk m on m.id = a.veranstaltung_id where m.name = 'anfrage-technik'$$) = 1,
  'Technik sieht die neue Anfrage samt Ansprechperson');
select test.erlaubt($$update public.technik_anfragen t set status = 'angenommen', zustaendig_id = privat.ich()
    from test.merk m where m.name = 'anfrage-technik' and t.veranstaltung_id = m.id$$,
  'Technik nimmt die eingetragene Anfrage an');
reset role;
select test.als('Noah');
select test.pruefe(test.anzahl($$select * from public.veranstaltungen v join test.merk m on m.id = v.id where m.name = 'anfrage-technik'$$) = 0
               and test.anzahl($$select * from public.veranstaltungen v join test.merk m on m.id = v.id where m.name = 'anfrage-helfende'$$) = 1,
  'Andere Mitglieder sehen die Technik-Anfrage nicht, die Helfenden-Suche schon');
select test.pruefe(test.anzahl($$select * from public.ansprechpersonen a join test.merk m on m.id = a.veranstaltung_id$$) = 0,
  'Andere Mitglieder sehen keine Ansprechpersonen');
select test.verboten($$update public.technik_anfragen t set status = 'angenommen', zustaendig_id = privat.ich()
    from test.merk m where m.name = 'anfrage-technik' and t.veranstaltung_id = m.id$$,
  'Mitglied ohne Technik-Rolle nimmt keine Anfrage an');
reset role;
select test.als('Leitung');
select test.verboten($$update public.technik_anfragen t set zustaendig_id = privat.ich()
    from test.merk m where m.name = 'anfrage-technik' and t.veranstaltung_id = m.id$$,
  'Zuständig für eine Anfrage kann nur jemand aus der Technik sein');
reset role;
select test.als('Nord');
select test.verboten($$select public.anfrage_eintragen('T: Gast', 'X', current_date + 45, '', 'Etwas', true, null, p_beginn => '16:00', p_da_ab => '14:00')$$,
  'Gast kann keine Anfrage über diesen Weg eintragen');
reset role;

-- Gemeinde aus der Liste: steht als „angefragt von“ dran und wird eingeladen
update public.gemeinden set gesperrt = false where name = 'Test-Gemeinde Nord';
select test.als('Mia');
select test.erlaubt($$insert into test.merk select 'anfrage-nord', public.anfrage_eintragen(
    'T: Gemeindefest Nord', 'Gemeinde Nord, per Mail', current_date + 47, '', 'Zwei Boxen und ein Mikro',
    true, null, null, null, null, 'e2000000-0000-4000-8000-000000000001', p_beginn => '16:00', p_da_ab => '14:00')$$,
  'Mitglied trägt eine Anfrage für eine Gemeinde aus der Liste ein');
select test.verboten($$select public.anfrage_eintragen('T: Süd', 'Süd', current_date + 47, '', 'Etwas', true, null,
    null, null, null, 'e2000000-0000-4000-8000-000000000002', p_beginn => '16:00', p_da_ab => '14:00')$$,
  'Gesperrte Gemeinde kann man nicht wählen');
reset role;
select test.pruefe((select t.angefragt_von_gemeinde::text || '/' || coalesce(t.angefragt_von_person::text, '-') from public.technik_anfragen t
                    join test.merk m on m.id = t.veranstaltung_id where m.name = 'anfrage-nord') = 'e2000000-0000-4000-8000-000000000001/-',
  'Technik-Anfrage ist „angefragt von“ der Gemeinde');
select test.als('Nord');
select test.pruefe(test.anzahl($$select * from public.veranstaltungen v join test.merk m on m.id = v.id where m.name = 'anfrage-nord'$$) = 1
               and test.anzahl($$select * from public.technik_anfragen t join test.merk m on m.id = t.veranstaltung_id where m.name = 'anfrage-nord'$$) = 1,
  'Die Gemeinde ist eingeladen und sieht ihre Anfrage samt Technik-Stand');
select test.pruefe(test.anzahl($$select * from public.ansprechpersonen a join test.merk m on m.id = a.veranstaltung_id$$) = 0,
  'Die Gemeinde sieht keine Ansprechpersonen');
reset role;
select test.als('Noah');
select test.pruefe(test.anzahl($$select * from public.veranstaltungen v join test.merk m on m.id = v.id where m.name = 'anfrage-nord'$$) = 0,
  'Andere Mitglieder sehen die Technik-Anfrage der Gemeinde nicht');
reset role;

-- ---------------------------------------------------------------------------
-- Etappe 5b-1: Inventur und Fotos von Defekten
-- ---------------------------------------------------------------------------
\echo
\echo '— Inventur und Fotos'
select test.als('Mia');
select test.verboten($$insert into public.inventuren default values$$, 'Mitglied startet keine Inventur');
reset role;
select test.als('Tim');
select test.erlaubt($$insert into public.inventuren default values$$, 'Technik startet eine Inventur');
select test.verboten($$insert into public.inventuren default values$$, 'Es läuft immer nur eine Inventur gleichzeitig');
select test.erlaubt($$insert into public.inventur_pruefungen (inventur_id, teil_id)
    select id, 'e5000000-0000-4000-8000-000000000001' from public.inventuren where abgeschlossen_am is null$$,
  'Technik hakt ein Teil bei der Inventur ab');
select test.erlaubt($$update public.inventuren set abgeschlossen_am = now(), abgeschlossen_von = privat.ich() where abgeschlossen_am is null$$,
  'Technik schließt die Inventur ab');
select test.pruefe((select geprueft_am from public.teile where id = 'e5000000-0000-4000-8000-000000000001') = (now() at time zone 'Europe/Berlin')::date,
  'Abgehakte Teile bekommen das Prüfdatum');
select test.verboten($$insert into public.defekte (teil_id, beschreibung, foto_pfad)
    values ('e5000000-0000-4000-8000-000000000001', 'x', '../auth/geheim')$$,
  'Defekt-Fotos müssen im Ordner „defekte/“ liegen');
reset role;

select exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects') as speicher \gset
\if :speicher
select test.als('Tim');
select test.erlaubt($$insert into storage.objects (bucket_id, name) values ('fotos', 'defekte/t-test.jpg')$$,
  'Technik lädt ein Defekt-Foto hoch');
select test.verboten($$insert into storage.objects (bucket_id, name) values ('fotos', 'woanders/t-test.jpg')$$,
  'Fotos nur im Ordner „defekte/“');
select test.verboten($$insert into storage.objects (bucket_id, name) values ('fotos', 'defekte/t-test.exe')$$,
  'Nur Bilder (jpg, png, webp)');
select test.pruefe(test.anzahl($$select * from storage.objects where name = 'defekte/t-test.jpg'$$) = 1, 'Technik sieht Defekt-Fotos');
select test.verboten($$delete from storage.objects where name = 'defekte/t-test.jpg'$$, 'Technik löscht keine Fotos');
reset role;
select test.als('Mia');
select test.pruefe(test.anzahl($$select * from storage.objects where bucket_id = 'fotos'$$) = 0, 'Mitglied sieht keine Defekt-Fotos');
select test.verboten($$insert into storage.objects (bucket_id, name) values ('fotos', 'defekte/mia.jpg')$$, 'Mitglied lädt keine Defekt-Fotos hoch');
reset role;
select test.als('niemand');
select test.verboten($$select * from storage.objects where bucket_id = 'fotos'$$, 'Ohne Anmeldung keine Fotos');
reset role;
\else
\echo '  (kein Speicher-Dienst in dieser Datenbank, Foto-Prüfungen übersprungen)'
\endif

-- ---------------------------------------------------------------------------
-- Etappe 5b-2: Packliste, Leihgaben, Leih-Protokoll, Technik beim „Nochmal aufführen“
-- ---------------------------------------------------------------------------
\echo
\echo '— Geräte, Leihgaben, Leih-Protokoll'
reset role;
insert into public.veranstaltungen (id, titel, datum, art, sichtbarkeit, leitung_id, erstellt_von) values
  ('e3000000-0000-4000-8000-000000000030', 'T: Leihgabe', current_date + 50, 'anfrage', 'technik',
   'e1000000-0000-4000-8000-000000000002', 'e1000000-0000-4000-8000-000000000002'),
  ('e3000000-0000-4000-8000-000000000031', 'T: Mit Technik vorbei', current_date - 30, 'juki', 'alle',
   'e1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001');
insert into public.reservierungen (veranstaltung_id, teil_id, anzahl) values
  ('e3000000-0000-4000-8000-000000000031', 'e5000000-0000-4000-8000-000000000001', 1);

select test.als('Tim');
select test.erlaubt($$insert into public.reservierungen (veranstaltung_id, teil_id, anzahl)
    values ('e3000000-0000-4000-8000-000000000030', 'e5000000-0000-4000-8000-000000000001', 2)$$,
  'Technik verplant Geräte für eine Leihgabe');
select test.erlaubt($$update public.reservierungen set gepackt = true where veranstaltung_id = 'e3000000-0000-4000-8000-000000000030'$$,
  'Technik hakt die Packliste ab');
select test.verboten($$update public.reservierungen set zurueck = true where veranstaltung_id = 'e3000000-0000-4000-8000-000000000030'$$,
  '„Zurück“ geht erst nach „Raus“');
select test.erlaubt($$update public.reservierungen set raus = true where veranstaltung_id = 'e3000000-0000-4000-8000-000000000030'$$,
  'Technik gibt die Leihgabe raus');
select test.verboten($$insert into public.leih_protokolle (veranstaltung_id, art, name, unterschrift_pfad, teile_text)
    values ('e3000000-0000-4000-8000-000000000030', 'ausgabe', 'Frau Beispiel', 'defekte/x.png', '2× Mikro')$$,
  'Unterschrift muss im Ordner „protokolle/“ liegen');
select test.erlaubt($$insert into public.leih_protokolle (veranstaltung_id, art, name, unterschrift_pfad, teile_text)
    values ('e3000000-0000-4000-8000-000000000030', 'ausgabe', 'Frau Beispiel', 'protokolle/t-ausgabe.png', '2× Mikro')$$,
  'Technik speichert das Ausgabe-Protokoll mit Unterschrift');
select test.verboten($$insert into public.leih_protokolle (veranstaltung_id, art, name, unterschrift_pfad, teile_text)
    values ('e3000000-0000-4000-8000-000000000030', 'ausgabe', 'Nochmal', 'protokolle/t-zwei.png', '2× Mikro')$$,
  'Pro Leihgabe gibt es nur ein Ausgabe-Protokoll');
reset role;
select test.als('Mia');
select test.pruefe(test.anzahl('select * from public.leih_protokolle') = 0, 'Mitglied sieht keine Leih-Protokolle');
select test.verboten($$update public.reservierungen set gepackt = false$$, 'Mitglied ändert keine Packliste');
select test.erlaubt($$insert into test.merk select 'nochmal-technik', public.veranstaltung_nochmal(
    'e3000000-0000-4000-8000-000000000031', 'T: Mit Technik nochmal', current_date + 70, '', null)$$,
  'Mitglied führt eine Veranstaltung mit Technik nochmal auf');
select test.pruefe((select t.status from public.technik_anfragen t join test.merk m on m.id = t.veranstaltung_id where m.name = 'nochmal-technik') = 'angefragt'
               and (select t.beschreibung from public.technik_anfragen t join test.merk m on m.id = t.veranstaltung_id where m.name = 'nochmal-technik')
                   like 'Technik wie bei der Aufführung am %: 1× T: Funkmikrofon.',
  'Die Technik vom letzten Mal geht als neue Anfrage an die Technik');
reset role;
select test.pruefe(not exists (select 1 from public.reservierungen r join test.merk m on m.id = r.veranstaltung_id where m.name = 'nochmal-technik'),
  'Geräte werden dabei nicht automatisch reserviert (die Technik prüft den neuen Tag)');

\if :speicher
select test.als('Tim');
select test.erlaubt($$insert into storage.objects (bucket_id, name) values ('fotos', 'protokolle/t-ausgabe.png')$$,
  'Technik speichert eine Unterschrift');
select test.verboten($$insert into storage.objects (bucket_id, name) values ('fotos', 'protokolle/t-ausgabe.jpg')$$,
  'Unterschriften nur als PNG');
reset role;
select test.als('Mia');
select test.pruefe(test.anzahl($$select * from storage.objects where name like 'protokolle/%'$$) = 0, 'Mitglied sieht keine Unterschriften');
select test.verboten($$insert into storage.objects (bucket_id, name) values ('fotos', 'protokolle/mia.png')$$, 'Mitglied speichert keine Unterschriften');
reset role;
\endif

-- ---------------------------------------------------------------------------
-- Etappe 7a: Erinnerungen (Web-Push)
-- ---------------------------------------------------------------------------
\echo
\echo '— Erinnerungen aufs Handy'
select test.als('Mia');
select test.erlaubt($$select public.push_abo_speichern('https://push.example.invalid/mia-handy', repeat('p', 87), repeat('a', 22), 'Android')$$,
  'Mitglied schaltet Erinnerungen auf dem Handy ein');
select test.pruefe(test.anzahl('select * from public.push_abos') = 1, 'Mitglied sieht das eigene Gerät');
select test.verboten($$insert into public.push_abos (endpoint, p256dh, auth) values ('https://push.example.invalid/x', repeat('p', 87), repeat('a', 22))$$,
  'Geräte werden nur über die Funktion angemeldet');
select test.verboten($$select public.push_abo_speichern('http://unsicher.invalid/x', repeat('p', 87), repeat('a', 22))$$,
  'Nur sichere Zustell-Adressen (https)');
select test.verboten('select * from public.app_schluessel', 'Die App kommt nicht an die Server-Schlüssel');
select test.verboten('select * from public.erinnerungen_gesendet', 'Die App sieht nicht, welche Erinnerungen verschickt wurden');
reset role;
select test.als('Tim');
select test.pruefe(test.anzahl('select * from public.push_abos') = 0, 'Andere sehen fremde Geräte nicht');
select test.verboten($$delete from public.push_abos$$, 'Andere melden fremde Geräte nicht ab');
select test.erlaubt($$select public.push_abo_speichern('https://push.example.invalid/mia-handy', repeat('q', 87), repeat('b', 22), 'Android')$$,
  'Wird ein Handy weitergegeben, gehört es der Person, die zuletzt eingeschaltet hat');
reset role;
select test.pruefe((select p.name from public.push_abos a join public.personen p on p.id = a.person_id
                    where a.endpoint = 'https://push.example.invalid/mia-handy') = 'T Tim',
  'Das Gerät steht jetzt bei Tim, nicht mehr bei Mia');
select test.als('Tim');
select test.erlaubt($$delete from public.push_abos where endpoint = 'https://push.example.invalid/mia-handy'$$,
  'Erinnerungen auf dem eigenen Gerät ausschalten');
reset role;
select test.als('Nord');
select test.erlaubt($$select public.push_abo_speichern('https://push.example.invalid/gast', repeat('p', 87), repeat('a', 22))$$,
  'Gast-Zugänge schalten Nachrichten ein (seit Paket 3b)');
select test.erlaubt($$delete from public.push_abos where endpoint = 'https://push.example.invalid/gast'$$,
  'und wieder aus');
reset role;
select test.als('server');
select test.erlaubt($$insert into public.app_schluessel (name, wert) values ('t-test', 'x')$$, 'Server-Funktion legt Schlüssel ab');
select test.erlaubt($$insert into public.erinnerungen_gesendet (art, bezug, person_id)
    values ('heute', 'e4000000-0000-4000-8000-000000000003', 'e1000000-0000-4000-8000-000000000004')$$,
  'Server-Funktion merkt sich verschickte Erinnerungen');
reset role;

-- ---------------------------------------------------------------------------
-- Erinnerungen zweimal täglich (Zeitplan in der Datenbank)
-- ---------------------------------------------------------------------------
\echo
\echo '— Zeitplan der Erinnerungen'
select test.pruefe((select length(wert) from public.app_schluessel where name = 'job_token') >= 60, 'Zufalls-Ausweis für den Zeitplan ist angelegt');
select test.als('Leitung');
select test.verboten($$select privat.erinnerungen_ausloesen('morgens')$$, 'Aus der App lässt sich der Zeitplan nicht auslösen');
reset role;
select exists (select 1 from pg_extension where extname = 'pg_cron') as mit_cron \gset
\if :mit_cron
select test.pruefe((select count(*) from cron.job where jobname in ('erinnerungen-morgens', 'erinnerungen-nachmittags')) = 2,
  'Zeitplan morgens und nachmittags ist eingetragen');
\else
\echo '  (kein pg_cron in dieser Datenbank, Zeitplan-Prüfung übersprungen)'
\endif

-- ---------------------------------------------------------------------------
-- Termine vor der Veranstaltung (Proben, Planungstreffen)
-- ---------------------------------------------------------------------------
\echo
\echo '— Termine'
-- Eigene Probe-Veranstaltungen (frühere Prüfungen haben Leitungen getauscht und Nord gesperrt)
update public.gemeinden set gesperrt = false where name = 'Test-Gemeinde Nord';
insert into public.veranstaltungen (id, titel, datum, sichtbarkeit, leitung_id, erstellt_von) values
  ('e3000000-0000-4000-8000-000000000040', 'T: Mit Proben', current_date + 30, 'alle',
   'e1000000-0000-4000-8000-000000000006', 'e1000000-0000-4000-8000-000000000006'),
  ('e3000000-0000-4000-8000-000000000041', 'T: Mit Gast-Probe', current_date + 30, 'eingeladene',
   'e1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001');
insert into public.veranstaltung_gemeinden (veranstaltung_id, gemeinde_id) values
  ('e3000000-0000-4000-8000-000000000041', 'e2000000-0000-4000-8000-000000000001');
select test.als('Noah');
select test.erlaubt($$insert into public.termine (id, veranstaltung_id, titel, datum, uhrzeit, ort)
    values ('e6000000-0000-4000-8000-000000000001', 'e3000000-0000-4000-8000-000000000040', 'T: Probe', current_date + 20, '18:00', 'Gemeindehaus')$$,
  'Veranstaltungsleitung legt einen Termin an');
select test.pruefe((select erstellt_von from public.termine where id = 'e6000000-0000-4000-8000-000000000001') = 'e1000000-0000-4000-8000-000000000006',
  'Wer den Termin angelegt hat, wird automatisch eingetragen');
reset role;
select test.als('Mia');
select test.pruefe(test.anzahl($$select * from public.termine where titel = 'T: Probe'$$) = 1, 'Mitglied sieht Termine von Veranstaltungen für alle');
select test.verboten($$insert into public.termine (veranstaltung_id, titel, datum)
    values ('e3000000-0000-4000-8000-000000000040', 'T: Eigener Termin', current_date + 5)$$,
  'Mitglied ohne Leitung legt keine Termine an');
select test.verboten($$update public.termine set datum = current_date + 3 where titel = 'T: Probe'$$,
  'Mitglied ändert keine Termine');
select test.verboten($$delete from public.termine where titel = 'T: Probe'$$, 'Mitglied löscht keine Termine');
select test.erlaubt($$insert into public.termin_teilnahmen (termin_id) values ('e6000000-0000-4000-8000-000000000001')$$,
  'Mitglied trägt sich bei einem Termin ein („Ich bin dabei“)');
select test.verboten($$insert into public.termin_teilnahmen (termin_id, person_id)
    values ('e6000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000006')$$,
  'Mitglied trägt niemand anderen ein');
select test.verboten($$insert into public.termin_teilnahmen (termin_id) values ('e6000000-0000-4000-8000-000000000001')$$,
  'Doppelt eintragen geht nicht');
select test.pruefe(test.anzahl($$select * from public.termin_teilnahmen where termin_id = 'e6000000-0000-4000-8000-000000000001'$$) = 1,
  'Mitglied sieht, wer dabei ist');
reset role;
-- Ein Termin an „Nur Technik“ (Mia sieht die Veranstaltung nicht)
insert into public.termine (id, veranstaltung_id, titel, datum)
  values ('e6000000-0000-4000-8000-000000000002', 'e3000000-0000-4000-8000-000000000002', 'T: Technik-Treffen', current_date + 10);
select test.als('Mia');
select test.pruefe(test.anzahl($$select * from public.termine where titel = 'T: Technik-Treffen'$$) = 0,
  'Mitglied sieht keine Termine von Veranstaltungen, die es nicht sieht');
select test.verboten($$insert into public.termin_teilnahmen (termin_id) values ('e6000000-0000-4000-8000-000000000002')$$,
  'Mitglied trägt sich nicht bei unsichtbaren Terminen ein');
reset role;
select test.als('Tim');
select test.verboten($$delete from public.termin_teilnahmen where termin_id = 'e6000000-0000-4000-8000-000000000001'$$,
  'Andere tragen niemanden aus');
reset role;
select test.als('Noah');
select test.erlaubt($$update public.termine set uhrzeit = '18:30', notiz = 'Bitte Noten mitbringen' where id = 'e6000000-0000-4000-8000-000000000001'$$,
  'Veranstaltungsleitung ändert den Termin');
select test.verboten($$update public.termine set veranstaltung_id = 'e3000000-0000-4000-8000-000000000041' where id = 'e6000000-0000-4000-8000-000000000001'$$,
  'Ein Termin wandert nicht zu einer anderen Veranstaltung');
select test.erlaubt($$delete from public.termin_teilnahmen where termin_id = 'e6000000-0000-4000-8000-000000000001'$$,
  'Veranstaltungsleitung kann Leute austragen');
reset role;
select test.als('Tim');
select test.erlaubt($$insert into public.termine (veranstaltung_id, titel, datum)
    values ('e3000000-0000-4000-8000-000000000004', 'T: Technik-Check vor Ort', current_date + 25)$$,
  'Technik legt bei einer Technik-Anfrage Termine an (wie beim Zeitplan)');
reset role;

-- Gast
insert into public.termine (id, veranstaltung_id, titel, datum)
  values ('e6000000-0000-4000-8000-000000000003', 'e3000000-0000-4000-8000-000000000041', 'T: Gemeinsame Probe', current_date + 15);
insert into public.termin_teilnahmen (termin_id, person_id)
  values ('e6000000-0000-4000-8000-000000000003', 'e1000000-0000-4000-8000-000000000004');
select test.als('Nord');
select test.pruefe(test.anzahl($$select * from public.termine where titel like 'T:%'$$) = 1,
  'Gast sieht nur Termine der Veranstaltungen, zu denen die Gemeinde eingeladen ist');
select test.pruefe(test.anzahl($$select * from public.personen where name = 'T Mia'$$) = 1,
  'Gast sieht die Namen der Leute, die beim Termin dabei sind');
select test.erlaubt($$insert into public.termin_teilnahmen (termin_id) values ('e6000000-0000-4000-8000-000000000003')$$,
  'Gast trägt die eigene Gemeinde ein („Wir sind dabei“)');
select test.verboten($$insert into public.termin_teilnahmen (termin_id, gemeinde_id, person_id)
    values ('e6000000-0000-4000-8000-000000000003', null, 'e1000000-0000-4000-8000-000000000006')$$,
  'Gast trägt keine Personen ein');
select test.verboten($$insert into public.termine (veranstaltung_id, titel, datum)
    values ('e3000000-0000-4000-8000-000000000041', 'T: Gast-Termin', current_date + 5)$$,
  'Gast legt keine Termine an');
select test.erlaubt($$delete from public.termin_teilnahmen where termin_id = 'e6000000-0000-4000-8000-000000000003' and gemeinde_id is not null$$,
  'Gast trägt die eigene Gemeinde wieder aus');
select test.verboten($$delete from public.termin_teilnahmen where termin_id = 'e6000000-0000-4000-8000-000000000003'$$,
  'Gast trägt keine anderen aus');
reset role;
select test.als('Süd');
select test.pruefe(test.anzahl('select * from public.termine') = 0, 'Gesperrte Gemeinde sieht keine Termine');
reset role;

-- Datum ändern und „Nochmal aufführen“
select test.als('Noah');
select test.erlaubt($$select public.veranstaltung_verschieben('e3000000-0000-4000-8000-000000000040', current_date + 37, true)$$,
  'Veranstaltung um eine Woche verschieben');
reset role;
select test.pruefe((select datum from public.termine where id = 'e6000000-0000-4000-8000-000000000001') = current_date + 27,
  'Kommende Termine wandern beim Verschieben mit');
select test.als('Noah');
select test.erlaubt($$select public.veranstaltung_verschieben('e3000000-0000-4000-8000-000000000040', current_date + 30, false)$$,
  'Zurück verschieben ohne Mitwandern');
reset role;
select test.pruefe((select datum from public.termine where id = 'e6000000-0000-4000-8000-000000000001') = current_date + 27,
  'Ohne Haken bleiben die Termine, wo sie sind');
insert into public.termin_teilnahmen (termin_id, person_id)
  values ('e6000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000004');
select test.als('Noah');
select public.veranstaltung_nochmal('e3000000-0000-4000-8000-000000000040', 'T: Termine nochmal', current_date + 100, '', null);
reset role;
select test.pruefe((select count(*) = 1 and min(t.datum) = current_date + 97 and min(t.uhrzeit) = '18:30' and min(t.notiz) = 'Bitte Noten mitbringen'
                    from public.termine t join public.veranstaltungen v on v.id = t.veranstaltung_id where v.titel = 'T: Termine nochmal'),
  '„Nochmal aufführen“ übernimmt Termine mit gleichem Abstand, Uhrzeit und Notiz');
select test.pruefe(not exists (select 1 from public.termin_teilnahmen tt join public.termine t on t.id = tt.termin_id
                               join public.veranstaltungen v on v.id = t.veranstaltung_id where v.titel = 'T: Termine nochmal'),
  '… aber ohne die Leute, die beim letzten Mal dabei waren');
select test.als('server');
select test.erlaubt($$insert into public.erinnerungen_gesendet (art, bezug, person_id)
    values ('termin_morgen', 'e6000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000004')$$,
  'Server-Funktion merkt sich Termin-Erinnerungen');
select test.pruefe(test.anzahl('select * from public.termin_teilnahmen') >= 1, 'Server-Funktion liest, wer bei Terminen dabei ist');
reset role;
select test.als('niemand');
select test.verboten('select * from public.termine', 'Ohne Anmeldung sieht man keine Termine');
reset role;

-- ---------------------------------------------------------------------------
-- Bestand-Import: mehrere Teile auf einmal (nur Name, Kategorie, Anzahl)
-- ---------------------------------------------------------------------------
\echo
\echo '— Bestand-Import'
update public.personen set ist_leitung = true where id = 'e1000000-0000-4000-8000-000000000001';
select test.als('Leitung');
select test.verboten($$insert into public.teile (name, kategorie, anzahl) values ('T: XLR 3m', 'Kabel', 5)$$,
  'Leitung ohne Technik-Rolle importiert keine Teile');
reset role;
select test.als('Tim');
select test.erlaubt($$insert into public.teile (name, kategorie, anzahl) values
    ('T: XLR 1m', 'Kabel', 5), ('T: XLR 10m', 'Kabel', 30)$$,
  'Technik importiert mehrere Teile auf einmal');
reset role;
select test.als('Tim');
select test.erlaubt($$update public.teile set anzahl = 29, notiz = 'Eins fehlt seit dem Sommer' where name = 'T: XLR 10m'$$,
  'Technik korrigiert Anzahl und Notiz');
select test.verboten($$insert into public.teile (name, anzahl) values (repeat('x', 121), 1)$$,
  'Name höchstens 120 Zeichen');
reset role;
select test.als('Mia');
select test.pruefe(test.anzahl($$select * from public.teile where name like 'T: XLR%'$$) = 0,
  'Mitglieder sehen keinen Bestand');
reset role;

-- ---------------------------------------------------------------------------
-- Meine Geräte und Warnmail bei neuer Anmeldung
-- ---------------------------------------------------------------------------
\echo
\echo '— Meine Geräte'
-- Zwei Probe-Konten und ein Gast-Zugang einer Gemeinde (der bekommt keine Warnmail)
insert into test.konten (name, uid) values ('Gerda', 'e0000000-0000-4000-8000-000000000030'), ('Gustav', 'e0000000-0000-4000-8000-000000000031');
insert into auth.users (id, email, last_sign_in_at) values
  ('e0000000-0000-4000-8000-000000000030', 'gerda@test.invalid', now()),
  ('e0000000-0000-4000-8000-000000000031', 'gustav@test.invalid', now()),
  ('e0000000-0000-4000-8000-000000000032', 'gemeinde-test@gaeste.juki-planer.invalid', now());
insert into public.personen (id, name, auth_user_id) values
  ('e1000000-0000-4000-8000-000000000030', 'T Gerda', 'e0000000-0000-4000-8000-000000000030'),
  ('e1000000-0000-4000-8000-000000000031', 'T Gustav', 'e0000000-0000-4000-8000-000000000031');
insert into auth.sessions (id, user_id, created_at, user_agent) values
  ('e7000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000030', now() - interval '2 hours', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Safari'),
  ('e7000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000030', now() - interval '1 hour', 'Mozilla/5.0 (Linux; Android 15) Chrome/131'),
  ('e7000000-0000-4000-8000-000000000003', 'e0000000-0000-4000-8000-000000000031', now(), 'Mozilla/5.0 (Windows NT 10.0) Firefox/133'),
  ('e7000000-0000-4000-8000-000000000004', 'e0000000-0000-4000-8000-000000000032', now(), 'Gast-Handy');
select test.pruefe((select count(*) from privat.anmeldungen where user_id in ('e0000000-0000-4000-8000-000000000030', 'e0000000-0000-4000-8000-000000000031')) = 3,
  'Neue Anmeldungen werden für die Warnmail gemerkt');
select test.pruefe(not exists (select 1 from privat.anmeldungen where sitzung_id = 'e7000000-0000-4000-8000-000000000004'),
  'Gast-Zugänge der Gemeinden bekommen keine Warnmail');
insert into public.push_abos (person_id, endpoint, p256dh, auth, sitzung_id) values
  ('e1000000-0000-4000-8000-000000000030', 'https://push.example/gerda-android', repeat('p', 30), repeat('a', 20), 'e7000000-0000-4000-8000-000000000002');

-- Gerda auf ihrem iPhone (Anmeldung …01)
create function test.als_geraet(wer text, sitzung uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', (select uid from test.konten where name = wer), 'role', 'authenticated', 'session_id', sitzung)::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
select test.als_geraet('Gerda', 'e7000000-0000-4000-8000-000000000001');
select test.pruefe((select count(*) from public.meine_geraete()) = 2, 'Meine Geräte: nur die eigenen Anmeldungen');
select test.pruefe((select dieses from public.meine_geraete() where id = 'e7000000-0000-4000-8000-000000000001'), '„Dieses Gerät“ wird erkannt');
select test.verboten($$select public.geraet_abmelden('e7000000-0000-4000-8000-000000000001')$$, 'Dieses Gerät meldet man nicht über die Liste ab');
select public.geraet_abmelden('e7000000-0000-4000-8000-000000000003');
select test.erlaubt($$select public.geraet_abmelden('e7000000-0000-4000-8000-000000000002')$$, 'Ein anderes eigenes Gerät abmelden');
select test.verboten('select * from public.geraete_offene_meldungen()', 'Mitglieder sehen die Warnmail-Liste nicht');
select test.verboten($$select public.geraete_nicht_ich('x')$$, 'Mitglieder können „Das war ich nicht“ nicht direkt auslösen');
select test.verboten('select * from privat.anmeldungen', 'Mitglieder lesen die gemerkten Anmeldungen nicht');
select test.erlaubt($$select public.push_abo_speichern('https://push.example/gerda-iphone', repeat('p', 30), repeat('a', 20), 'iPhone')$$,
  'Erinnerungen einschalten merkt sich die Anmeldung');
reset role;
select test.pruefe(exists (select 1 from auth.sessions where id = 'e7000000-0000-4000-8000-000000000003'), 'Fremde Geräte kann man nicht abmelden');
select test.pruefe(not exists (select 1 from auth.sessions where id = 'e7000000-0000-4000-8000-000000000002'), 'Abgemeldetes Gerät ist weg');
select test.pruefe(not exists (select 1 from public.push_abos where endpoint = 'https://push.example/gerda-android'),
  'Erinnerungen des abgemeldeten Geräts sind mit weg');
select test.pruefe((select sitzung_id from public.push_abos where endpoint = 'https://push.example/gerda-iphone') = 'e7000000-0000-4000-8000-000000000001',
  'Neues Push-Abo gehört zur Anmeldung');
select test.als('niemand');
select test.verboten('select * from public.meine_geraete()', 'Ohne Anmeldung keine Geräte-Liste');
reset role;

-- Gemeinden: Auf wie vielen Geräten angemeldet? (nur Leitung, nur Zahlen)
insert into auth.sessions (id, user_id, created_at, updated_at, not_after, user_agent) values
  ('e7000000-0000-4000-8000-000000000011', 'e0000000-0000-4000-8000-000000000008', now() - interval '90 days', now() - interval '1 day', null, 'Gast A'),
  ('e7000000-0000-4000-8000-000000000012', 'e0000000-0000-4000-8000-000000000008', now() - interval '90 days', now() - interval '60 days', null, 'Gast B'),
  ('e7000000-0000-4000-8000-000000000013', 'e0000000-0000-4000-8000-000000000008', now() - interval '2 days', null, now() - interval '1 day', 'Gast abgelaufen');
insert into public.gemeinden (id, name) values ('e2000000-0000-4000-8000-000000000099', 'Test-Gemeinde ohne Anmeldung');
select test.als('Leitung');
select test.pruefe((select z.geraete = 2 and z.aktiv_30_tage = 1 and z.zuletzt_aktiv = now() - interval '1 day'
                    from public.gemeinde_geraete() z join public.gemeinden g on g.id = z.gemeinde_id where g.name = 'Test-Gemeinde Nord'),
  'Leitung sieht Geräte-Zahl und letzte Nutzung einer Gemeinde (abgelaufene zählen nicht)');
select test.pruefe((select geraete = 0 and aktiv_30_tage = 0 and zuletzt_aktiv is null
                    from public.gemeinde_geraete() where gemeinde_id = 'e2000000-0000-4000-8000-000000000099'),
  'Gemeinde ohne Anmeldung steht mit 0 in der Liste');
reset role;
select test.als('Mia');
select test.pruefe(test.anzahl('select * from public.gemeinde_geraete()') = 0, 'Mitglied sieht keine Geräte-Zahlen der Gemeinden');
reset role;
select test.als('Tim');
select test.pruefe(test.anzahl('select * from public.gemeinde_geraete()') = 0, 'Technik sieht keine Geräte-Zahlen der Gemeinden');
reset role;
select test.als('Nord');
select test.pruefe(test.anzahl('select * from public.gemeinde_geraete()') = 0, 'Gast sieht keine Geräte-Zahlen');
reset role;
select test.als('niemand');
select test.verboten('select * from public.gemeinde_geraete()', 'Ohne Anmeldung keine Geräte-Zahlen');
reset role;
delete from public.gemeinden where id = 'e2000000-0000-4000-8000-000000000099';

-- Server: Warnmail-Liste, „Das war ich nicht“
select test.als('server');
select test.pruefe((select count(*) from public.geraete_offene_meldungen() where user_id = 'e0000000-0000-4000-8000-000000000030') = 2
                   and (select erste from public.geraete_offene_meldungen() where sitzung_id = 'e7000000-0000-4000-8000-000000000001'),
  'Server sieht offene Meldungen; die allererste Anmeldung ist markiert');
select test.pruefe((select email from public.geraete_offene_meldungen() where sitzung_id = 'e7000000-0000-4000-8000-000000000003') = 'gustav@test.invalid',
  'Server kennt die Adresse für die Warnmail');
select public.geraete_gemeldet('e7000000-0000-4000-8000-000000000003', 'hash-gustav');
select test.pruefe(not exists (select 1 from public.geraete_offene_meldungen() where sitzung_id = 'e7000000-0000-4000-8000-000000000003'), 'Gemeldet = nicht nochmal');
select test.pruefe(public.geraete_nicht_ich('falsch') is null, 'Falscher Link bewirkt nichts');
select test.pruefe(public.geraete_nicht_ich('hash-gustav') = 'e0000000-0000-4000-8000-000000000031', '„Das war ich nicht“ mit gültigem Link');
reset role;
select test.pruefe(not exists (select 1 from auth.sessions where user_id = 'e0000000-0000-4000-8000-000000000031'), '… meldet alle Geräte der Person ab');
select test.pruefe(exists (select 1 from auth.sessions where user_id = 'e0000000-0000-4000-8000-000000000030'), '… und niemanden sonst');
select test.als('server');
select test.pruefe(public.geraete_nicht_ich('hash-gustav') is null, 'Der Link gilt nur einmal');
reset role;

-- ---------------------------------------------------------------------------
-- Löschfrist (1 Jahr nach der Veranstaltung) und Protokoll-Kopie
-- ---------------------------------------------------------------------------
\echo
\echo '— Löschfrist und Protokoll-Kopie'
insert into public.veranstaltungen (id, titel, datum, art, sichtbarkeit) values
  ('e3000000-0000-4000-8000-000000000050', 'T: Alte Anfrage', current_date - 400, 'anfrage', 'technik'),
  ('e3000000-0000-4000-8000-000000000051', 'T: Junge Anfrage', current_date - 300, 'anfrage', 'technik');
insert into public.ansprechpersonen (veranstaltung_id, name, email) values
  ('e3000000-0000-4000-8000-000000000050', 'T Frau Alt', 'alt@test.invalid'),
  ('e3000000-0000-4000-8000-000000000051', 'T Frau Jung', 'jung@test.invalid');
insert into public.anfrage_mails (veranstaltung_id, art, text) values
  ('e3000000-0000-4000-8000-000000000050', 'annahme', 'T: alte Mail'),
  ('e3000000-0000-4000-8000-000000000051', 'annahme', 'T: junge Mail');
insert into public.leih_protokolle (veranstaltung_id, art, name, unterschrift_pfad, teile_text, kopie_an) values
  ('e3000000-0000-4000-8000-000000000050', 'ausgabe', 'T Alt', 'protokolle/alt.png', '1× Box', 'kopie@test.invalid'),
  ('e3000000-0000-4000-8000-000000000051', 'ausgabe', 'T Jung', 'protokolle/jung.png', '1× Box', null);
select test.als('Tim');
select test.verboten($$insert into public.leih_protokolle (veranstaltung_id, art, name, unterschrift_pfad, teile_text, kopie_an)
    values ('e3000000-0000-4000-8000-000000000051', 'rueckgabe', 'T Jung', 'protokolle/x.png', '1× Box', 'keine-adresse')$$,
  'Kopie nur an eine gültige Mail-Adresse');
select test.verboten('select privat.loeschfristen_anwenden()', 'Mitglieder lösen die Löschfrist nicht selbst aus');
reset role;
select test.als('server');
select test.erlaubt('select privat.loeschfristen_anwenden()', 'Server wendet die Löschfrist an');
reset role;
select test.pruefe(not exists (select 1 from public.ansprechpersonen where veranstaltung_id = 'e3000000-0000-4000-8000-000000000050')
                   and not exists (select 1 from public.anfrage_mails where veranstaltung_id = 'e3000000-0000-4000-8000-000000000050')
                   and not exists (select 1 from public.leih_protokolle where veranstaltung_id = 'e3000000-0000-4000-8000-000000000050'),
  'Nach über einem Jahr: Ansprechperson, Mails und Leih-Protokoll gelöscht');
select test.pruefe(exists (select 1 from public.veranstaltungen where id = 'e3000000-0000-4000-8000-000000000050'),
  '… die Veranstaltung selbst bleibt im Archiv');
select test.pruefe(exists (select 1 from public.ansprechpersonen where veranstaltung_id = 'e3000000-0000-4000-8000-000000000051')
                   and exists (select 1 from public.anfrage_mails where veranstaltung_id = 'e3000000-0000-4000-8000-000000000051')
                   and exists (select 1 from public.leih_protokolle where veranstaltung_id = 'e3000000-0000-4000-8000-000000000051'),
  'Jünger als ein Jahr: bleibt alles');

-- ---------------------------------------------------------------------------
-- Ergebnis
-- ---------------------------------------------------------------------------
-- ---------------------------------------------------------------------------
-- Paket 2: Rollen-Trennung Mitglieder / Technik und Inventur „Stimmt nicht“
-- ---------------------------------------------------------------------------
\echo
\echo '— Rollen: Leitung, Technik, Leitung + Technik'
select set_config('request.jwt.claims', '', true); -- Testdaten ohne Anmeldung anlegen
insert into test.konten values ('Chefin', 'e0000000-0000-4000-8000-000000000012');
insert into auth.users (id, email, last_sign_in_at) values ('e0000000-0000-4000-8000-000000000012', 'chefin@test.invalid', now());
insert into public.personen (id, name, ist_leitung, ist_technik, auth_user_id) values
  ('e1000000-0000-4000-8000-000000000009', 'T Chefin', true, true, 'e0000000-0000-4000-8000-000000000012');
-- Eine kommende Technik-Anfrage mit verplantem Teil (für Rollen und Inventur)
insert into public.teile (id, name, kategorie, anzahl) values ('e7000000-0000-4000-8000-000000000001', 'T: Funk-Set', 'Ton', 4);
insert into public.veranstaltungen (id, titel, datum, ort, sichtbarkeit, leitung_id, erstellt_von) values
  ('e7000000-0000-4000-8000-000000000002', 'T: Rollen-Fest', current_date + 20, 'Saal', 'alle',
   'e1000000-0000-4000-8000-000000000004', 'e1000000-0000-4000-8000-000000000004');
insert into public.technik_anfragen (veranstaltung_id, beschreibung, status, angefragt_von_person, zustaendig_id) values
  ('e7000000-0000-4000-8000-000000000002', 'Funk', 'angenommen', 'e1000000-0000-4000-8000-000000000004', 'e1000000-0000-4000-8000-000000000002');

select test.als('Leitung');
select test.verboten($$update public.technik_anfragen set status = 'abgelehnt', ablehnungsgrund = 'x'
    where veranstaltung_id = 'e7000000-0000-4000-8000-000000000002'$$, 'Leitung ohne Technik nimmt keine Anfragen an oder ab');
select test.verboten($$insert into public.reservierungen (veranstaltung_id, teil_id, anzahl)
    values ('e7000000-0000-4000-8000-000000000002', 'e7000000-0000-4000-8000-000000000001', 1)$$, 'Leitung ohne Technik plant keine Geräte');
select test.verboten($$insert into public.technik_vor_ort (veranstaltung_id, person_id)
    values ('e7000000-0000-4000-8000-000000000002', 'e1000000-0000-4000-8000-000000000002')$$, 'Leitung ohne Technik trägt niemanden vor Ort ein');
select test.verboten($$insert into public.inventuren default values$$, 'Leitung ohne Technik startet keine Inventur');
select test.pruefe(test.anzahl($$select * from public.technik_anfragen where veranstaltung_id = 'e7000000-0000-4000-8000-000000000002'$$) = 1,
  'Leitung sieht den Stand der Technik-Anfrage');
select test.pruefe(test.anzahl($$select * from public.anfrage_mails$$) = 0, 'Leitung ohne Technik sieht keine Mails an Ansprechpersonen');
reset role;

select test.als('Tim');
select test.erlaubt($$insert into public.reservierungen (veranstaltung_id, teil_id, anzahl)
    values ('e7000000-0000-4000-8000-000000000002', 'e7000000-0000-4000-8000-000000000001', 3)$$, 'Technik plant Geräte');
select test.erlaubt($$insert into public.technik_vor_ort (veranstaltung_id, person_id)
    values ('e7000000-0000-4000-8000-000000000002', 'e1000000-0000-4000-8000-000000000009')$$, 'Technik teilt andere Techniker vor Ort ein');
select test.erlaubt($$update public.technik_anfragen set zustaendig_id = 'e1000000-0000-4000-8000-000000000009'
    where veranstaltung_id = 'e7000000-0000-4000-8000-000000000002'$$, 'Technik gibt die Zuständigkeit an einen anderen Techniker');
select test.verboten($$update public.technik_anfragen set zustaendig_id = 'e1000000-0000-4000-8000-000000000004'
    where veranstaltung_id = 'e7000000-0000-4000-8000-000000000002'$$, 'Zuständig kann nur jemand aus der Technik sein');
select test.verboten($$update public.personen set ist_technik = true where name = 'T Noah'$$, 'Technik vergibt keine Technik-Rolle');
reset role;

select test.als('Chefin');
select test.erlaubt($$update public.personen set ist_technik = true where name = 'T Noah'$$, 'Leitung + Technik vergibt die Technik-Rolle');
select test.erlaubt($$update public.personen set ist_technik = false where name = 'T Noah'$$, 'Leitung + Technik nimmt die Technik-Rolle weg');
select test.erlaubt($$insert into public.technik_vor_ort (veranstaltung_id, person_id)
    values ('e7000000-0000-4000-8000-000000000002', 'e1000000-0000-4000-8000-000000000002')$$, 'Leitung + Technik trägt andere Techniker vor Ort ein');
select test.pruefe(test.anzahl($$select * from public.teile where name = 'T: Funk-Set'$$) = 1, 'Leitung + Technik sieht den Bestand');
select test.verboten($$update public.personen set ist_technik = false where name = 'T Chefin'$$,
  'Die letzte Person mit Leitung + Technik kann die Technik-Rolle nicht abgeben');
reset role;
select test.als('Leitung');
select test.verboten($$update public.personen set entfernt_am = now() where name = 'T Chefin'$$,
  'Die letzte Person mit Leitung + Technik kann nicht entfernt werden');
reset role;

\echo
\echo '— Inventur „Stimmt nicht“'
select test.als('Tim');
select test.erlaubt($$with x as (insert into public.inventuren default values returning id) insert into test.merk select 'inventur-2', id from x$$,
  'Technik startet eine Inventur');
reset role;
select test.erlaubt($$insert into public.inventur_pruefungen (inventur_id, teil_id, gefunden, grund)
    select m.id, 'e7000000-0000-4000-8000-000000000001', 1, 'Zwei verliehen' from test.merk m where m.name = 'inventur-2'$$,
  'Technik meldet „Stimmt nicht“: 1 von 4 gefunden');
select test.erlaubt($$update public.inventuren set abgeschlossen_am = now(), abgeschlossen_von = privat.ich()
    where id = (select id from test.merk where name = 'inventur-2')$$, 'Technik schließt die Inventur ab');
reset role;
select test.pruefe((select fehlt from public.teile where id = 'e7000000-0000-4000-8000-000000000001') = 3,
  'Nach dem Abschließen fehlen 3 Stück');
select test.pruefe((select anzahl from public.reservierungen where teil_id = 'e7000000-0000-4000-8000-000000000001') = 3,
  'Bestehende Planung bleibt unverändert (3 Stück)');
select test.als('Tim');
select test.verboten($$update public.reservierungen set anzahl = 4 where teil_id = 'e7000000-0000-4000-8000-000000000001'$$,
  'Fehlende Stücke sind für mehr Planung nicht verfügbar');
select test.erlaubt($$update public.teile set fehlt = 0 where id = 'e7000000-0000-4000-8000-000000000001'$$,
  'Technik meldet „Gefunden“');
select test.erlaubt($$update public.reservierungen set anzahl = 4 where teil_id = 'e7000000-0000-4000-8000-000000000001'$$,
  'Danach ist wieder alles verfügbar');
reset role;
select test.als('Leitung');
select test.verboten($$update public.teile set fehlt = 0$$, 'Leitung ohne Technik ändert den Bestand nicht');
reset role;

-- ---------------------------------------------------------------------------
-- Paket 3a: „Ich helfe mit“ bei Aufgaben
-- ---------------------------------------------------------------------------
\echo
\echo '— Ich helfe mit'
select set_config('request.jwt.claims', '', true);
insert into public.aufgaben (id, veranstaltung_id, titel, person_id, faellig_am) values
  ('e7000000-0000-4000-8000-000000000003', 'e7000000-0000-4000-8000-000000000002', 'T: Deko', 'e1000000-0000-4000-8000-000000000004', current_date + 10),
  ('e7000000-0000-4000-8000-000000000004', 'e7000000-0000-4000-8000-000000000002', 'T: Erledigt', null, current_date + 10);
update public.aufgaben set erledigt_am = now() where id = 'e7000000-0000-4000-8000-000000000004';

select test.als('Noah');
select test.erlaubt($$insert into public.aufgabe_helfende (aufgabe_id, person_id)
    values ('e7000000-0000-4000-8000-000000000003', privat.ich())$$, 'Mitglied hilft bei einer Aufgabe mit');
select test.verboten($$insert into public.aufgabe_helfende (aufgabe_id, person_id)
    values ('e7000000-0000-4000-8000-000000000003', 'e1000000-0000-4000-8000-000000000002')$$, 'Andere kann man nicht als Helfende eintragen');
select test.verboten($$insert into public.aufgabe_helfende (aufgabe_id, person_id)
    values ('e7000000-0000-4000-8000-000000000004', privat.ich())$$, 'Bei erledigten Aufgaben hilft man nicht mehr mit');
select test.pruefe(test.anzahl($$select * from public.aufgabe_helfende where aufgabe_id = 'e7000000-0000-4000-8000-000000000003'$$) = 1,
  'Helfende sehen ihren Eintrag');
select test.erlaubt($$delete from public.aufgabe_helfende where aufgabe_id = 'e7000000-0000-4000-8000-000000000003' and person_id = privat.ich()$$,
  'Helfende tragen sich selbst wieder aus');
select test.erlaubt($$insert into public.aufgabe_helfende (aufgabe_id, person_id)
    values ('e7000000-0000-4000-8000-000000000003', privat.ich())$$, 'Und wieder ein');
reset role;
select test.als('Mia');
select test.verboten($$insert into public.aufgabe_helfende (aufgabe_id, person_id)
    values ('e7000000-0000-4000-8000-000000000003', privat.ich())$$, 'Die verantwortliche Person ist nicht zusätzlich Helfende');
select test.pruefe(test.anzahl($$select * from public.aufgabe_helfende where aufgabe_id = 'e7000000-0000-4000-8000-000000000003'$$) = 1,
  'Verantwortliche sieht, wer mithilft');
reset role;
select set_config('request.jwt.claims', '', true);
update public.aufgaben set person_id = 'e1000000-0000-4000-8000-000000000006' where id = 'e7000000-0000-4000-8000-000000000003';
select test.pruefe(test.anzahl($$select * from public.aufgabe_helfende where aufgabe_id = 'e7000000-0000-4000-8000-000000000003'$$) = 0,
  'Wer übernimmt, steht nicht mehr zusätzlich als Helfende drin');

-- ---------------------------------------------------------------------------
-- Paket 3b: Kommentar-Nachricht, Kontakt-Mail der Gemeinden, Push für Gast-Zugänge
-- ---------------------------------------------------------------------------
\echo
\echo '— Kommentar-Nachricht und Gemeinde-Kontakte'
update public.gemeinden set gesperrt = false where id = 'e2000000-0000-4000-8000-000000000001';
select test.als('Leitung');
select test.erlaubt($$insert into public.gemeinde_kontakte (gemeinde_id, email) values ('e2000000-0000-4000-8000-000000000001', 'nord@test.invalid')$$,
  'Leitung trägt die Mail-Adresse einer Gemeinde ein');
select test.verboten($$insert into public.gemeinde_kontakte (gemeinde_id, email) values ('e2000000-0000-4000-8000-000000000002', 'keine-mail')$$,
  'Nur gültige Mail-Adressen');
reset role;
select test.als('Tim');
select test.pruefe(test.anzahl('select * from public.gemeinde_kontakte') = 0, 'Technik sieht keine Kontakt-Adressen der Gemeinden');
reset role;
select test.als('Mia');
select test.pruefe(test.anzahl('select * from public.gemeinde_kontakte') = 0, 'Mitglieder sehen keine Kontakt-Adressen der Gemeinden');
select test.verboten($$insert into public.gemeinde_kontakte (gemeinde_id, email) values ('e2000000-0000-4000-8000-000000000002', 'x@test.invalid')$$,
  'Mitglieder tragen keine Kontakt-Adressen ein');
select test.verboten($$update public.kommentare set benachrichtigt_am = now()$$, 'Den Vermerk „benachrichtigt“ setzt nur der Server');
reset role;
select test.als('Nord');
select test.pruefe(test.anzahl('select * from public.gemeinde_kontakte') = 0, 'Gemeinden sehen ihre Kontakt-Adresse nicht');
select test.erlaubt($$select public.push_abo_speichern('https://push.example.invalid/nord', repeat('p', 40), repeat('a', 20), 'Test')$$,
  'Gast-Zugang schaltet Nachrichten ein');
select test.pruefe(test.anzahl($$select * from public.push_abos where gemeinde_id = 'e2000000-0000-4000-8000-000000000001'$$) = 1,
  'Gast sieht das eigene Gerät');
reset role;
select test.als('Mia');
select test.pruefe(test.anzahl($$select * from public.push_abos where endpoint = 'https://push.example.invalid/nord'$$) = 0,
  'Andere sehen die Geräte der Gemeinde nicht');
reset role;
select test.als('Nord');
select test.erlaubt($$delete from public.push_abos where endpoint = 'https://push.example.invalid/nord'$$, 'Gast schaltet Nachrichten wieder aus');
reset role;

-- ---------------------------------------------------------------------------
-- Entfernen meldet alle Geräte ab (05.12.2026)
-- ---------------------------------------------------------------------------
\echo
\echo '— Entfernen meldet alle Geräte ab'
select set_config('request.jwt.claims', '', true);
insert into auth.sessions (id, user_id) select 'e8000000-0000-4000-8000-000000000001', k.uid from test.konten k where k.name = 'Noah';
insert into public.push_abos (person_id, endpoint, p256dh, auth) values
  ((select id from public.personen where name = 'T Noah'), 'https://push.example.invalid/noah', repeat('p', 40), repeat('a', 20));
select test.als('Leitung');
select test.erlaubt($$update public.personen set entfernt_am = now() where name = 'T Noah'$$, 'Leitung entfernt Noah');
reset role;
select test.pruefe((select count(*) from auth.sessions where id = 'e8000000-0000-4000-8000-000000000001') = 0,
  'Beim Entfernen sind alle Anmeldungen gelöscht');
select test.pruefe((select count(*) from public.push_abos where endpoint = 'https://push.example.invalid/noah') = 0,
  'Beim Entfernen sind alle Push-Geräte abgemeldet');

-- ---------------------------------------------------------------------------
-- Einladungs-Mail an Gemeinden (05.12.2026)
-- ---------------------------------------------------------------------------
\echo
\echo '— Gemeinde-Einladung'
select test.als('Mia');
select test.pruefe(public.gemeinde_hat_mail('e2000000-0000-4000-8000-000000000001') = true, 'Mitglieder erfahren, ob eine Gemeinde eine Mail-Adresse hat');
select test.pruefe(public.gemeinde_hat_mail('e2000000-0000-4000-8000-000000000002') = false, '… und ob nicht');
reset role;
select test.als('Nord');
select test.pruefe(public.gemeinde_hat_mail('e2000000-0000-4000-8000-000000000001') = false, 'Gäste erfahren darüber nichts');
reset role;
select test.als('Leitung');
select test.verboten($$update public.gemeinde_kontakte set willkommen_am = now()$$, 'Den Vermerk „Willkommens-Mail verschickt“ setzt nur der Server');
select test.erlaubt($$update public.gemeinde_kontakte set email = 'nord2@test.invalid' where gemeinde_id = 'e2000000-0000-4000-8000-000000000001'$$,
  'Leitung ändert die Mail-Adresse weiterhin');
reset role;

-- ---------------------------------------------------------------------------
-- Gemeinden stellen Anfragen, Leitung verteilt, Rückfragen in der App (05.12.2026)
-- ---------------------------------------------------------------------------
\echo
\echo '— Anfragen von Gemeinden'
select test.als('Nord');
select test.erlaubt($$select public.gast_anfrage_eintragen('T Krippenspiel Nord', current_date + 9, 'Gemeindehaus', '2 Mikros, 3 Leute Aufbau', true, 3, 'Frau Test', '0170 0000000', p_beginn => '16:00', p_da_ab => '14:00')$$,
  'Gemeinde stellt selbst eine Anfrage');
select test.pruefe(test.anzahl($$select * from public.veranstaltungen where titel = 'T Krippenspiel Nord' and anfrage_status = 'offen'
  and anfrage_gemeinde = 'e2000000-0000-4000-8000-000000000001' and wunsch_technik and wunsch_helfende = 3$$) = 1,
  '… sie ist offen und die Gemeinde sieht sie');
select test.pruefe(test.anzahl($$select * from public.technik_anfragen t join public.veranstaltungen v on v.id = t.veranstaltung_id
  where v.titel = 'T Krippenspiel Nord'$$) = 0, '… noch ohne Technik-Anfrage (erst die Leitung verteilt)');
select test.pruefe(test.anzahl($$select * from public.ansprechpersonen$$) = 0, '… die Ansprechperson sieht die Gemeinde nicht');
select test.verboten($$select public.gast_anfrage_eintragen('T Ohne Zeit', current_date + 5, '', 'Ton', true, null)$$, 'Gemeinden müssen die Uhrzeiten angeben');
select test.verboten($$select public.gast_anfrage_eintragen('T Zu spät', current_date - 1, '', 'Ton', true, null, p_beginn => '16:00', p_da_ab => '14:00')$$, 'Keine Anfragen für vergangene Tage');
select test.verboten($$select public.gast_anfrage_eintragen('', current_date + 3, '', 'Ton', true, null, p_beginn => '16:00', p_da_ab => '14:00')$$, 'Ohne Titel keine Anfrage');
select test.verboten($$select public.anfrage_verteilen((select id from public.veranstaltungen where titel = 'T Krippenspiel Nord'), true, null)$$,
  'Gemeinden verteilen ihre Anfrage nicht selbst');
select test.verboten($$insert into public.anfrage_mails (veranstaltung_id, art, text)
  select id, 'antwort', 'x' from public.veranstaltungen where titel = 'T Krippenspiel Nord'$$, 'Gemeinden schreiben nicht direkt in den Mailverlauf');
reset role;
select test.als('Mia');
select test.verboten($$select public.gast_anfrage_eintragen('T Mia', current_date + 3, '', 'Ton', true, null, p_beginn => '16:00', p_da_ab => '14:00')$$, 'Mitglieder nutzen dafür „+ Anfrage“, nicht den Gast-Weg');
select test.pruefe(test.anzahl($$select * from public.veranstaltungen where titel = 'T Krippenspiel Nord'$$) = 0, 'Mitglieder sehen die offene Anfrage nicht');
reset role;
select test.als('Tim');
select test.pruefe(test.anzahl($$select * from public.veranstaltungen where titel = 'T Krippenspiel Nord'$$) = 0, 'Technik sieht sie auch noch nicht (erst nach dem Verteilen)');
select test.verboten($$select public.anfrage_verteilen((select id from public.veranstaltungen where anfrage_status = 'offen' limit 1), true, null)$$,
  'Technik verteilt keine Anfragen');
reset role;
select test.als('Leitung');
select test.pruefe(test.anzahl($$select * from public.veranstaltungen where titel = 'T Krippenspiel Nord'$$) = 1, 'Leitung sieht die offene Anfrage');
select test.verboten($$update public.veranstaltungen set anfrage_status = 'verteilt' where titel = 'T Krippenspiel Nord'$$, 'Den Stand ändert man nur über „Verteilen“');
reset role;
-- Rückfrage der Leitung vor dem Verteilen (wie vom Server, Funktion „mails“, eingetragen)
insert into public.anfrage_mails (veranstaltung_id, art, text, person_id)
  select id, 'rueckfrage', 'T Ab wann Aufbau?', 'e1000000-0000-4000-8000-000000000001' from public.veranstaltungen where titel = 'T Krippenspiel Nord';
select test.als('Nord');
select test.pruefe(test.anzahl($$select * from public.gast_offene_rueckfragen()$$) = 1, 'Gemeinde sieht: eine Rückfrage wartet');
select test.pruefe((select von from public.gast_rueckfragen((select id from public.veranstaltungen where titel = 'T Krippenspiel Nord')) limit 1) = 'T Leitung',
  'Gemeinde liest die Rückfrage mit Namen');
select test.erlaubt($$select public.gast_antworten((select id from public.veranstaltungen where titel = 'T Krippenspiel Nord'), 'Ab 14 Uhr')$$,
  'Gemeinde antwortet in der App');
select test.pruefe(test.anzahl($$select * from public.gast_offene_rueckfragen()$$) = 0, '… danach wartet keine Rückfrage mehr');
select test.verboten($$select public.gast_antworten('e3000000-0000-4000-8000-000000000003', 'x')$$, 'Antworten nur zu eigenen Anfragen');
reset role;
select test.als('Leitung');
select test.pruefe(test.anzahl($$select * from public.anfrage_mails where gemeinde_id = 'e2000000-0000-4000-8000-000000000001' and art = 'antwort'$$) = 1,
  'Leitung sieht die Antwort der Gemeinde');
select test.erlaubt($$select public.anfrage_verteilen((select id from public.veranstaltungen where titel = 'T Krippenspiel Nord'), true, 3)$$,
  'Leitung verteilt an Technik und Helfende');
select test.pruefe(test.anzahl($$select * from public.veranstaltungen v join public.technik_anfragen t on t.veranstaltung_id = v.id
  where v.titel = 'T Krippenspiel Nord' and v.anfrage_status = 'verteilt' and v.sichtbarkeit = 'alle' and v.helfende_gesucht = 3
  and t.angefragt_von_gemeinde = 'e2000000-0000-4000-8000-000000000001' and v.leitung_id = 'e1000000-0000-4000-8000-000000000001'$$) = 1,
  '… Technik-Anfrage für die Gemeinde, Helfenden-Suche für alle, Leitung ist Ansprechperson');
select test.verboten($$select public.anfrage_verteilen((select id from public.veranstaltungen where titel = 'T Krippenspiel Nord'), true, null)$$,
  'Zweimal verteilen geht nicht');
reset role;
select test.als('Mia');
select test.pruefe(test.anzahl($$select * from public.veranstaltungen where titel = 'T Krippenspiel Nord'$$) = 1, 'Nach dem Verteilen sehen alle die Helfenden-Suche');
select test.pruefe(test.anzahl($$select * from public.anfrage_mails$$) = 0, '… aber keine Nachrichten');
reset role;
select test.als('Tim');
select test.pruefe(test.anzahl($$select * from public.anfrage_mails where gemeinde_id is not null$$) = 1, 'Technik sieht die Nachrichten der Gemeinde');
reset role;
select test.als('Nord');
select test.erlaubt($$select public.gast_anfrage_eintragen('T Zweite Anfrage', current_date + 12, '', 'Beamer', true, null, p_beginn => '16:00', p_da_ab => '14:00')$$, 'Zweite Anfrage');
reset role;
select test.als('Leitung');
select test.verboten($$select public.anfrage_ablehnen((select id from public.veranstaltungen where titel = 'T Zweite Anfrage'), '  ')$$, 'Ablehnen nur mit Begründung');
select test.erlaubt($$select public.anfrage_ablehnen((select id from public.veranstaltungen where titel = 'T Zweite Anfrage'), 'Technik ist verplant')$$,
  'Leitung lehnt mit Begründung ab');
reset role;
select test.als('Nord');
select test.pruefe((select anfrage_ablehnung from public.veranstaltungen where titel = 'T Zweite Anfrage') = 'Technik ist verplant', 'Gemeinde sieht die Begründung');
reset role;

-- ---------------------------------------------------------------------------
\echo
\echo '— Papierkorb und Aufräumen nach 30 Tagen'
insert into public.veranstaltungen (id, titel, datum, art, sichtbarkeit, leitung_id, erstellt_von) values
  ('e3000000-0000-4000-8000-000000000090', 'T: Papierkorb', current_date + 32, 'juki', 'alle',
   'e1000000-0000-4000-8000-000000000004', 'e1000000-0000-4000-8000-000000000004');
insert into public.veranstaltung_gemeinden (veranstaltung_id, gemeinde_id) values
  ('e3000000-0000-4000-8000-000000000090', 'e2000000-0000-4000-8000-000000000001');
insert into public.aufgaben (veranstaltung_id, titel, gemeinde_id, faellig_am) values
  ('e3000000-0000-4000-8000-000000000090', 'T: Aufgabe im Papierkorb', 'e2000000-0000-4000-8000-000000000001', current_date + 20);
insert into public.teile (id, name, kategorie, anzahl) values ('e5000000-0000-4000-8000-000000000090', 'T: Beamer', 'Video', 2);
insert into public.reservierungen (veranstaltung_id, teil_id, anzahl) values
  ('e3000000-0000-4000-8000-000000000090', 'e5000000-0000-4000-8000-000000000090', 2);

select test.als('Tim');
select test.verboten($$select public.veranstaltung_in_papierkorb('e3000000-0000-4000-8000-000000000090')$$,
  'Wer nicht verwaltet, legt keine Veranstaltung in den Papierkorb');
reset role;
select test.als('Mia');
select test.verboten($$delete from public.veranstaltungen where id = 'e3000000-0000-4000-8000-000000000090'$$,
  'Direktes Löschen einer Veranstaltung geht nicht mehr');
select test.verboten($$update public.veranstaltungen set geloescht_am = now() where id = 'e3000000-0000-4000-8000-000000000090'$$,
  'In den Papierkorb nur über die Funktion');
select test.erlaubt($$select public.veranstaltung_in_papierkorb('e3000000-0000-4000-8000-000000000090')$$,
  'Veranstaltungsleitung legt ihre Veranstaltung in den Papierkorb');
select test.pruefe(test.anzahl($$select * from public.veranstaltungen where id = 'e3000000-0000-4000-8000-000000000090'$$) = 0,
  '… danach sieht sie sie nicht mehr in der Liste');
select test.pruefe(test.anzahl($$select * from public.papierkorb() where id = 'e3000000-0000-4000-8000-000000000090'
  and inhalt like '%1 Aufgabe%' and endgueltig_am = current_date + 30$$) = 1,
  '… aber im eigenen Papierkorb (mit Inhalt und Löschdatum)');
reset role;
select test.als('Tim');
select test.pruefe(test.anzahl($$select * from public.veranstaltungen where id = 'e3000000-0000-4000-8000-000000000090'$$) = 0
  and test.anzahl($$select * from public.aufgaben where veranstaltung_id = 'e3000000-0000-4000-8000-000000000090'$$) = 0,
  'Andere sehen weder Veranstaltung noch Aufgaben');
select test.pruefe(test.anzahl($$select * from public.papierkorb()$$) = 0, 'Fremder Papierkorb bleibt leer');
select test.verboten($$select public.papierkorb_wiederherstellen('veranstaltung', 'e3000000-0000-4000-8000-000000000090')$$,
  'Wiederherstellen nur Leitung oder wer gelöscht hat');
reset role;
select test.als('Nord');
select test.pruefe(test.anzahl($$select * from public.veranstaltungen where id = 'e3000000-0000-4000-8000-000000000090'$$) = 0,
  'Eingeladene Gemeinde sieht sie auch nicht mehr');
reset role;
select test.als('Leitung');
select test.pruefe(test.anzahl($$select * from public.papierkorb() where id = 'e3000000-0000-4000-8000-000000000090' and geloescht_von = 'T Mia'$$) = 1,
  'Leitung sieht den ganzen Papierkorb');
reset role;
-- Geräte sind wieder frei: der Beamer lässt sich am selben Tag woanders verplanen
select test.erlaubt($$insert into public.reservierungen (veranstaltung_id, teil_id, anzahl)
  values ('e3000000-0000-4000-8000-000000000007', 'e5000000-0000-4000-8000-000000000090', 2)$$,
  'Geräte einer Veranstaltung im Papierkorb gelten als frei');
select test.als('Mia');
select test.pruefe((select public.papierkorb_wiederherstellen('veranstaltung', 'e3000000-0000-4000-8000-000000000090') ->> 'geraete_knapp') = 'T: Beamer',
  'Wiederherstellen klappt und warnt, dass der Beamer inzwischen verplant ist');
reset role;
select test.als('Tim');
select test.pruefe(test.anzahl($$select * from public.veranstaltungen where id = 'e3000000-0000-4000-8000-000000000090'$$) = 1,
  '… danach sehen alle sie wieder');
reset role;
select test.als('Mia');
select test.erlaubt($$select public.veranstaltung_in_papierkorb('e3000000-0000-4000-8000-000000000090')$$, 'Nochmal in den Papierkorb');
select test.verboten($$select public.papierkorb_endgueltig_loeschen('veranstaltung', 'e3000000-0000-4000-8000-000000000090', 'Falscher Name')$$,
  'Endgültig löschen nur mit dem richtigen Namen');
select test.erlaubt($$select public.papierkorb_endgueltig_loeschen('veranstaltung', 'e3000000-0000-4000-8000-000000000090', ' t: papierkorb ')$$,
  'Endgültig löschen mit eingetipptem Namen');
reset role;
select test.pruefe(not exists (select 1 from public.veranstaltungen where id = 'e3000000-0000-4000-8000-000000000090'), '… dann ist sie wirklich weg');

-- Dateien
select test.als('Mia');
select test.erlaubt($$insert into public.dateien (veranstaltung_id, titel, link)
  values ('e3000000-0000-4000-8000-000000000001', 'T: Papierkorb-Link', 'https://example.org/ablauf')$$, 'Mitglied hängt einen Link an');
reset role;
select test.als('Tim');
select test.verboten($$select public.datei_in_papierkorb((select id from public.dateien where titel = 'T: Papierkorb-Link'))$$,
  'Fremde Dateien legt nur in den Papierkorb, wer sie hinzugefügt hat, verwaltet oder leitet');
reset role;
select test.als('Mia');
select test.verboten($$delete from public.dateien where titel = 'T: Papierkorb-Link'$$, 'Direktes Löschen einer Datei geht nicht mehr');
select test.erlaubt($$select public.datei_in_papierkorb((select id from public.dateien where titel = 'T: Papierkorb-Link'))$$,
  'Eigene Datei in den Papierkorb');
select test.pruefe(test.anzahl($$select * from public.dateien where titel = 'T: Papierkorb-Link'$$) = 0
  and test.anzahl($$select * from public.papierkorb() where art = 'datei' and titel = 'T: Papierkorb-Link' and gehoert_zu = 'T: Für alle'$$) = 1,
  '… weg aus der Liste, im eigenen Papierkorb');
select test.erlaubt($$select public.papierkorb_wiederherstellen('datei', (select id from public.papierkorb() where titel = 'T: Papierkorb-Link'))$$,
  'Datei wiederherstellen');
select test.pruefe(test.anzahl($$select * from public.dateien where titel = 'T: Papierkorb-Link'$$) = 1, '… ist wieder da');
reset role;
select test.als('Nord');
select test.erlaubt($$insert into public.dateien (id, veranstaltung_id, titel, link)
  values ('e6000000-0000-4000-8000-000000000090', 'e3000000-0000-4000-8000-000000000003', 'T: Gast-Datei', 'https://example.org/gast')$$, 'Gemeinde hängt einen Link an');
select test.erlaubt($$select public.datei_in_papierkorb((select id from public.dateien where titel = 'T: Gast-Datei'))$$,
  'Gemeinde legt ihre Datei in den Papierkorb');
reset role;
select test.als('Mia');
select test.verboten($$select public.papierkorb_wiederherstellen('datei', 'e6000000-0000-4000-8000-000000000090')$$,
  'Von Gemeinden Gelöschtes holt nur die Leitung zurück');
reset role;
select test.als('Leitung');
select test.pruefe(test.anzahl($$select * from public.papierkorb() where titel = 'T: Gast-Datei' and geloescht_von = 'Test-Gemeinde Nord'$$) = 1,
  'Leitung sieht, welche Gemeinde die Datei gelöscht hat');
reset role;

-- Nächtliche Löschfrist: nach 30 Tagen endgültig; Kommentare entfernter Mitglieder bleiben
update public.dateien set geloescht_am = now() - interval '31 days' where titel = 'T: Gast-Datei';
insert into public.kommentare (aufgabe_id, person_id, text) values
  ('e4000000-0000-4000-8000-000000000002', 'e1000000-0000-4000-8000-000000000007', 'T: Kommentar von früher');
update public.personen set entfernt_am = now() - interval '31 days' where id = 'e1000000-0000-4000-8000-000000000007';
-- (läuft wie der nächtliche Zeitplan ohne Anmeldung)
select test.pruefe((privat.loeschfristen_anwenden() ->> 'ehemalige_mitglieder')::int >= 1, 'Löschfrist läuft');
select test.pruefe(not exists (select 1 from public.dateien where titel = 'T: Gast-Datei'), 'Datei nach 30 Tagen im Papierkorb endgültig weg');
select test.pruefe(exists (select 1 from public.dateien where titel = 'T: Papierkorb-Link'), 'Andere Dateien bleiben');
select test.pruefe(not exists (select 1 from public.personen where id = 'e1000000-0000-4000-8000-000000000007')
  and not exists (select 1 from auth.users where id = 'e0000000-0000-4000-8000-000000000007'),
  'Entferntes Mitglied nach 30 Tagen endgültig gelöscht (mit Anmelde-Konto)');
select test.pruefe(exists (select 1 from public.kommentare where text = 'T: Kommentar von früher' and person_id is null and gemeinde_id is null
  and ehemals = 'mitglied'), '… sein Kommentar bleibt stehen (als „Ehemaliges Mitglied“)');
-- Gemeinde löschen: ihre Kommentare bleiben als „Ehemaliger Gast“
insert into public.gemeinden (id, name) values ('e2000000-0000-4000-8000-000000000099', 'T Einmal-Gast');
insert into public.kommentare (aufgabe_id, person_id, gemeinde_id, text) values
  ('e4000000-0000-4000-8000-000000000002', null, 'e2000000-0000-4000-8000-000000000099', 'T: Kommentar vom Einmal-Gast');
delete from public.gemeinden where id = 'e2000000-0000-4000-8000-000000000099';
select test.pruefe(exists (select 1 from public.kommentare where text = 'T: Kommentar vom Einmal-Gast' and gemeinde_id is null
  and person_id is null and ehemals = 'gast'), 'Kommentare einer gelöschten Gemeinde bleiben (als „Ehemaliger Gast“)');
select test.pruefe(exists (select 1 from public.personen where id = 'e1000000-0000-4000-8000-000000000004'), 'Aktive Mitglieder bleiben');
select test.als('Mia');
select test.verboten($$select privat.loeschfristen_anwenden()$$, 'Mitglieder können die Löschfrist nicht auslösen');
reset role;

-- ---------------------------------------------------------------------------
\echo
\echo '— Dateien hochladen'
select exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects') as speicher \gset
\if :speicher
select test.als('Mia');
select test.erlaubt($$insert into storage.objects (bucket_id, name, owner)
  values ('dateien', 'veranstaltungen/e3000000-0000-4000-8000-000000000001/a1000000-0000-4000-8000-000000000001.pdf', 'e0000000-0000-4000-8000-000000000004')$$,
  'Mitglied lädt eine PDF zu einer Veranstaltung hoch, die es sieht');
select test.verboten($$insert into storage.objects (bucket_id, name, owner)
  values ('dateien', 'veranstaltungen/e3000000-0000-4000-8000-000000000003/a1000000-0000-4000-8000-000000000002.pdf', 'e0000000-0000-4000-8000-000000000004')$$,
  'Hochladen nur zu Veranstaltungen, die man sieht');
select test.verboten($$insert into storage.objects (bucket_id, name, owner)
  values ('dateien', 'veranstaltungen/e3000000-0000-4000-8000-000000000001/a1000000-0000-4000-8000-000000000003.html', 'e0000000-0000-4000-8000-000000000004')$$,
  'Keine Webseiten oder Programme hochladen');
select test.verboten($$insert into storage.objects (bucket_id, name, owner)
  values ('dateien', 'woanders/a1000000-0000-4000-8000-000000000004.pdf', 'e0000000-0000-4000-8000-000000000004')$$,
  'Nur in die vorgesehenen Ordner');
select test.pruefe(test.anzahl($$select * from storage.objects where bucket_id = 'dateien'$$) = 0,
  'Ohne Eintrag sieht man die hochgeladene Datei noch nicht');
select test.erlaubt($$insert into public.dateien (veranstaltung_id, titel, speicher_pfad)
  values ('e3000000-0000-4000-8000-000000000001', 'T: Hochgeladen.pdf', 'veranstaltungen/e3000000-0000-4000-8000-000000000001/a1000000-0000-4000-8000-000000000001.pdf')$$,
  'Mitglied trägt die hochgeladene Datei ein');
select test.pruefe(test.anzahl($$select * from storage.objects where bucket_id = 'dateien'$$) = 1, '… und kann sie öffnen');
reset role;
-- Eine Datei bei der Veranstaltung „Nur Eingeladene“ (Mia gehört nicht dazu), ohne Anmeldung eingetragen
select set_config('request.jwt.claims', '{}', true);
insert into storage.objects (bucket_id, name, owner)
  values ('dateien', 'veranstaltungen/e3000000-0000-4000-8000-000000000003/a1000000-0000-4000-8000-000000000005.pdf', 'e0000000-0000-4000-8000-000000000001');
insert into public.dateien (veranstaltung_id, titel, speicher_pfad)
  values ('e3000000-0000-4000-8000-000000000003', 'T: Geheim.pdf', 'veranstaltungen/e3000000-0000-4000-8000-000000000003/a1000000-0000-4000-8000-000000000005.pdf');
select test.als('Mia');
select test.verboten($$insert into public.dateien (veranstaltung_id, titel, speicher_pfad)
  values ('e3000000-0000-4000-8000-000000000001', 'T: Klau', 'veranstaltungen/e3000000-0000-4000-8000-000000000003/a1000000-0000-4000-8000-000000000005.pdf')$$,
  'Über einen eigenen Eintrag kommt man nicht an fremde Dateien');
select test.pruefe(test.anzahl($$select * from storage.objects where name like '%a1000000-0000-4000-8000-000000000005.pdf'$$) = 0,
  'Dateien fremder Veranstaltungen bleiben unsichtbar');
reset role;
select test.als('Tim');
select test.pruefe(test.anzahl($$select * from storage.objects where name like '%a1000000-0000-4000-8000-000000000001.pdf'$$) = 1,
  'Andere, die die Veranstaltung sehen, öffnen die Datei');
reset role;
select test.als('Nord');
select test.pruefe(test.anzahl($$select * from storage.objects where name like '%a1000000-0000-4000-8000-000000000001.pdf'$$) = 0,
  'Nicht eingeladene Gemeinde sieht sie nicht');
select test.erlaubt($$insert into storage.objects (bucket_id, name, owner)
  values ('dateien', 'veranstaltungen/e3000000-0000-4000-8000-000000000003/a1000000-0000-4000-8000-000000000006.jpg', 'e0000000-0000-4000-8000-000000000008')$$,
  'Eingeladene Gemeinde lädt ein Foto hoch');
select test.erlaubt($$insert into public.dateien (veranstaltung_id, titel, speicher_pfad)
  values ('e3000000-0000-4000-8000-000000000003', 'T: Gast-Foto', 'veranstaltungen/e3000000-0000-4000-8000-000000000003/a1000000-0000-4000-8000-000000000006.jpg')$$,
  '… und trägt es ein');
reset role;
select test.als('Mia');
select test.erlaubt($$select public.datei_in_papierkorb((select id from public.dateien where titel = 'T: Hochgeladen.pdf'))$$,
  'Hochgeladene Datei in den Papierkorb');
reset role;
select test.als('Tim');
select test.pruefe(test.anzahl($$select * from storage.objects where name like '%a1000000-0000-4000-8000-000000000001.pdf'$$) = 0,
  'Im Papierkorb lässt sie sich nicht mehr öffnen');
reset role;
-- Morgen-Lauf: Dateien ohne Eintrag (älter als 1 Tag) werden aufgeräumt
insert into storage.objects (bucket_id, name, owner, created_at)
  values ('dateien', 'veranstaltungen/e3000000-0000-4000-8000-000000000001/a1000000-0000-4000-8000-000000000007.pdf', 'e0000000-0000-4000-8000-000000000004', now() - interval '2 days');
select test.als('server');
select test.pruefe(test.anzahl($$select * from public.verwaiste_dateien() x where x like '%a1000000-0000-4000-8000-000000000007.pdf'$$) = 1
  and test.anzahl($$select * from public.verwaiste_dateien() x where x like '%a1000000-0000-4000-8000-000000000001.pdf'$$) = 0,
  'Server findet Dateien ohne Eintrag (Papierkorb zählt noch als Eintrag)');
reset role;
select test.als('Mia');
select test.verboten($$select * from public.verwaiste_dateien()$$, 'Mitglieder rufen das Aufräumen nicht auf');
select test.pruefe((select public.speicher_belegt()) is null, 'Speicherstand sieht nur die Leitung');
reset role;
select test.als('Leitung');
select test.pruefe((select public.speicher_belegt()) is not null, 'Leitung sieht den Speicherstand');
reset role;
\endif

-- ---------------------------------------------------------------------------
-- Hauptamtliche Begleitung (Sitzung 14.12.)
-- ---------------------------------------------------------------------------
\echo
\echo '— Hauptamtliche Begleitung'
reset role;
select set_config('request.jwt.claims', '{}', true); -- Testdaten ohne Anmeldung anlegen
insert into public.veranstaltungen (id, titel, datum, art, leitung_id) values
  ('e3000000-0000-4000-8000-0000000000b1', 'T: Schon geplant', current_date + 20, 'juki', 'e1000000-0000-4000-8000-000000000004'),
  ('e3000000-0000-4000-8000-0000000000b2', 'T: Anfrage ohne Begleitung', current_date + 20, 'anfrage', null);
select test.als('Mia');
select test.verboten($$select public.hauptamtlich_setzen('e1000000-0000-4000-8000-000000000001')$$, 'Mitglieder legen niemanden als hauptamtlich fest');
select test.verboten($$update public.personen set ist_hauptamtlich = true where name = 'T Mia'$$, 'Den Schalter „Hauptamtlich“ ändert man nicht direkt');
reset role;
select test.als('Leitung');
select test.verboten($$select public.hauptamtlich_setzen('e1000000-0000-4000-8000-000000000004')$$, 'Hauptamtlich wird nur jemand mit Leitung-Rolle');
select test.pruefe((select public.hauptamtlich_setzen('e1000000-0000-4000-8000-000000000001')) >= 1, 'Leitung legt die hauptamtliche Person fest');
select test.pruefe((select begleitung_id from public.veranstaltungen where id = 'e3000000-0000-4000-8000-0000000000b1') = 'e1000000-0000-4000-8000-000000000001',
  'Schon angelegte kommende Veranstaltung bekommt die Begleitung');
select test.pruefe((select begleitung_id from public.veranstaltungen where id = 'e3000000-0000-4000-8000-0000000000b2') is null, 'Anfragen bekommen keine Begleitung');
reset role;
select set_config('request.jwt.claims', '{}', true);
insert into public.veranstaltungen (id, titel, datum, art, leitung_id) values ('e3000000-0000-4000-8000-0000000000b3', 'T: Neu angelegt', current_date + 25, 'juki', 'e1000000-0000-4000-8000-000000000004');
select test.pruefe((select begleitung_id from public.veranstaltungen where id = 'e3000000-0000-4000-8000-0000000000b3') = 'e1000000-0000-4000-8000-000000000001',
  'Neue Veranstaltung bekommt die Begleitung automatisch');
select test.als('Mia');
select test.erlaubt($$update public.veranstaltungen set titel = 'T: Neu angelegt (geändert)' where id = 'e3000000-0000-4000-8000-0000000000b3'$$,
  'Veranstaltungsleitung bearbeitet weiter ihre Veranstaltung');
select test.verboten($$update public.veranstaltungen set begleitung_id = null where id = 'e3000000-0000-4000-8000-0000000000b3'$$,
  'Veranstaltungsleitung entfernt die Begleitung nicht');
reset role;
select test.als('Leitung');
select test.verboten($$update public.veranstaltungen set begleitung_id = 'e1000000-0000-4000-8000-000000000004' where id = 'e3000000-0000-4000-8000-0000000000b3'$$,
  'Begleitung kann nur jemand mit Leitung-Rolle sein');
select test.erlaubt($$update public.veranstaltungen set begleitung_id = null where id = 'e3000000-0000-4000-8000-0000000000b3'$$, 'Leitung nimmt die Begleitung bei einer Veranstaltung raus');
reset role;
select test.als('Chefin');
select test.pruefe((select public.hauptamtlich_setzen('e1000000-0000-4000-8000-000000000009')) >= 1, 'Wechsel der hauptamtlichen Person');
select test.pruefe((select begleitung_id from public.veranstaltungen where id = 'e3000000-0000-4000-8000-0000000000b1') = 'e1000000-0000-4000-8000-000000000009'
  and (select count(*) from public.personen where ist_hauptamtlich) = 1,
  'Kommende Veranstaltungen wechseln mit, es gibt nur eine hauptamtliche Person');
select test.pruefe((select public.hauptamtlich_setzen('e1000000-0000-4000-8000-000000000001')) >= 1, 'Zurück zur ersten hauptamtlichen Person');
select test.erlaubt($$update public.personen set ist_leitung = false where id = 'e1000000-0000-4000-8000-000000000001'$$, 'Leitung-Rolle der hauptamtlichen Person wegnehmen');
select test.pruefe((select not ist_hauptamtlich from public.personen where id = 'e1000000-0000-4000-8000-000000000001')
  and (select begleitung_id from public.veranstaltungen where id = 'e3000000-0000-4000-8000-0000000000b1') is null,
  'Ohne Leitung-Rolle nicht mehr hauptamtlich, kommende Begleitungen werden frei');
select test.pruefe((select public.hauptamtlich_setzen(null)) = 0, 'Leitung kann „niemand hauptamtlich“ einstellen');
reset role;

-- ---------------------------------------------------------------------------
-- „Ich wirke mit“ (Sitzung 14.12.)
-- ---------------------------------------------------------------------------
\echo
\echo '— Ich wirke mit'
select test.als('Mia');
select test.erlaubt($$insert into public.mitwirkende (veranstaltung_id, person_id) values ('e3000000-0000-4000-8000-0000000000b3', privat.ich())$$,
  'Mitglied sagt „Ich wirke mit“');
select test.verboten($$insert into public.mitwirkende (veranstaltung_id, person_id) values ('e3000000-0000-4000-8000-0000000000b3', 'e1000000-0000-4000-8000-000000000002')$$,
  'Andere trägt man nicht ein');
select test.verboten($$insert into public.mitwirkende (veranstaltung_id, person_id) values ('e3000000-0000-4000-8000-0000000000b2', privat.ich())$$,
  'Nicht bei Anfragen');
reset role;
select test.als('Tim');
select test.pruefe(test.anzahl($$select * from public.mitwirkende where veranstaltung_id = 'e3000000-0000-4000-8000-0000000000b3'$$) = 1, 'Andere sehen, wer mitwirkt');
select test.verboten($$delete from public.mitwirkende where veranstaltung_id = 'e3000000-0000-4000-8000-0000000000b3'$$, 'Andere tragen niemanden aus');
reset role;
select test.als('Mia');
select test.erlaubt($$delete from public.mitwirkende where veranstaltung_id = 'e3000000-0000-4000-8000-0000000000b3' and person_id = privat.ich()$$, 'Selbst wieder austragen');
reset role;

-- ---------------------------------------------------------------------------
-- Uhrzeit und allgemeine Aufgaben (Sitzung 14.12.)
-- ---------------------------------------------------------------------------
\echo
\echo '— Uhrzeit und allgemeine Aufgaben'
select test.als('Mia');
select test.erlaubt($$select public.veranstaltung_anlegen('T: Kurz am Abend', current_date + 40, null, null, 'alle', null, '{}', '18:30')$$,
  'Veranstaltung mit Beginn anlegen');
select test.pruefe((select beginn from public.veranstaltungen where titel = 'T: Kurz am Abend') = '18:30', '… der Beginn ist gespeichert');
select test.erlaubt($$update public.veranstaltungen set beginn = '19:00' where titel = 'T: Kurz am Abend'$$, 'Veranstaltungsleitung ändert den Beginn');
select test.verboten($$insert into public.aufgaben (titel, faellig_am) values ('T: Allgemein von Mia', current_date + 5)$$,
  'Allgemeine Aufgaben legt nur die Leitung an');
reset role;
select test.als('Chefin');
select test.erlaubt($$insert into public.aufgaben (titel, faellig_am) values ('T: Schlüssel abholen', current_date + 5)$$,
  'Leitung legt eine allgemeine Aufgabe an');
select test.pruefe((select erstellt_von from public.aufgaben where titel = 'T: Schlüssel abholen') = 'e1000000-0000-4000-8000-000000000009', '… und steht als Urheberin drin');
select test.verboten($$update public.aufgaben set gemeinde_id = 'e2000000-0000-4000-8000-000000000001' where titel = 'T: Schlüssel abholen'$$,
  'Allgemeine Aufgaben gehen nicht an Gemeinden');
reset role;
select test.als('Mia');
select test.pruefe(test.anzahl($$select * from public.aufgaben where titel = 'T: Schlüssel abholen'$$) = 1, 'Alle Mitglieder sehen allgemeine Aufgaben');
select test.erlaubt($$update public.aufgaben set person_id = privat.ich() where titel = 'T: Schlüssel abholen'$$, 'Mitglied übernimmt eine freie allgemeine Aufgabe');
select test.verboten($$update public.aufgaben set faellig_am = current_date + 30 where titel = 'T: Schlüssel abholen'$$,
  'Deadline ändert nur die Leitung');
select test.erlaubt($$insert into public.kommentare (aufgabe_id, text) select id, 'Mach ich morgen' from public.aufgaben where titel = 'T: Schlüssel abholen'$$,
  'Kommentar zur allgemeinen Aufgabe');
select test.erlaubt($$update public.aufgaben set erledigt_am = now() where titel = 'T: Schlüssel abholen'$$, 'Zuständige hakt ab');
select test.verboten($$delete from public.aufgaben where titel = 'T: Schlüssel abholen'$$, 'Mitglieder löschen keine allgemeinen Aufgaben');
reset role;
select test.als('Nord');
select test.pruefe(test.anzahl($$select * from public.aufgaben where titel = 'T: Schlüssel abholen'$$) = 0, 'Gemeinden sehen keine allgemeinen Aufgaben');
reset role;
select test.als('Chefin');
select test.erlaubt($$delete from public.aufgaben where titel = 'T: Schlüssel abholen'$$, 'Leitung löscht eine allgemeine Aufgabe');
reset role;

-- ---------------------------------------------------------------------------
-- Ersatz bei Helfenden und Aufgabe weitergeben (16.12.)
-- ---------------------------------------------------------------------------
\echo
\echo '— Ersatz bei Helfenden und Aufgabe weitergeben'
reset role;
select set_config('request.jwt.claims', '{}', true);
insert into public.veranstaltungen (id, titel, datum, art, helfende_gesucht) values
  ('e3000000-0000-4000-8000-0000000000c1', 'T: Eine Person gesucht', current_date + 10, 'anfrage', 1);
insert into public.aufgaben (id, veranstaltung_id, titel, faellig_am, person_id) values
  ('e4000000-0000-4000-8000-0000000000c1', 'e3000000-0000-4000-8000-0000000000b1', 'T: Kuchen backen', current_date + 5, 'e1000000-0000-4000-8000-000000000002');
select test.als('Mia');
select test.erlaubt($$insert into public.helfende (veranstaltung_id) values ('e3000000-0000-4000-8000-0000000000c1')$$, 'Erster fester Platz');
reset role;
select test.als('Tim');
select test.pruefe(test.anzahl($$select * from public.veranstaltungen where id = 'e3000000-0000-4000-8000-0000000000c1'$$) = 1, 'Volle Anfrage bleibt sichtbar, solange Ersatz frei ist');
select test.erlaubt($$insert into public.helfende (veranstaltung_id) values ('e3000000-0000-4000-8000-0000000000c1')$$, 'Erster Ersatz');
reset role;
select test.als('Chefin');
select test.erlaubt($$insert into public.helfende (veranstaltung_id) values ('e3000000-0000-4000-8000-0000000000c1')$$, 'Zweiter Ersatz');
reset role;
select test.als('Leitung'); -- hat seit dem Abschnitt „Begleitung“ keine Leitung-Rolle mehr
select test.pruefe(test.anzahl($$select * from public.veranstaltungen where id = 'e3000000-0000-4000-8000-0000000000c1'$$) = 0, 'Mit 2 Ersatz ist wirklich voll – nicht mehr sichtbar');
select test.verboten($$insert into public.helfende (veranstaltung_id) values ('e3000000-0000-4000-8000-0000000000c1')$$, 'Kein dritter Ersatz');
reset role;
select test.als('Mia');
select test.erlaubt($$delete from public.helfende where veranstaltung_id = 'e3000000-0000-4000-8000-0000000000c1' and person_id = privat.ich()$$, 'Fester Platz springt ab (Ersatz rückt nach)');
reset role;

select test.als('Tim');
select test.verboten($$update public.aufgaben set gemeinde_id = 'e2000000-0000-4000-8000-000000000001', person_id = null where id = 'e4000000-0000-4000-8000-0000000000c1'$$,
  'Eigene Aufgabe nicht an eine Gemeinde weitergeben');
select test.erlaubt($$update public.aufgaben set person_id = 'e1000000-0000-4000-8000-000000000001' where id = 'e4000000-0000-4000-8000-0000000000c1'$$, 'Eigene Aufgabe an ein anderes Mitglied weitergeben');
select test.verboten($$update public.aufgaben set person_id = privat.ich() where id = 'e4000000-0000-4000-8000-0000000000c1'$$, 'Fremde Aufgabe nicht zurückholen');
reset role;

\echo
do $$
declare n int; f text;
begin
  select count(*), string_agg('  ✗ ' || text, e'\n' order by nr) into n, f from test.fehler;
  if n > 0 then
    raise exception e'% Prüfung(en) fehlgeschlagen:\n%', n, f;
  end if;
  raise notice 'Alle Prüfungen bestanden.';
end $$;

rollback;
