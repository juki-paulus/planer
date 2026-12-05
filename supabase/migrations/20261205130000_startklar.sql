-- „Startklar machen“ (Owner, 05.12.2026): juki-test wird zur echten Umgebung.
--
-- Entfernt werden ALLE Test- und Demo-Inhalte:
--   • alle Veranstaltungen (mit Aufgaben, Kommentaren, Terminen, Zeitplan, Dateien-Links, Technik-Anfragen,
--     Vormerkungen, Leih-Protokollen, Mails, Ansprechpersonen …), Konzepte und Vorlagen
--   • alle Gemeinden (mit Zugangscodes, Kontakt-Mails und Gast-Konten)
--   • Defekte und Inventuren (Testeinträge); im Bestand werden „fehlt“ und das Prüfdatum zurückgesetzt
--   • die erfundenen Personen aus den Testdaten (Alex, Tim, Paul, Lena, Mia, Noah, Emma, Jonas)
--   • das Erinnerungs-Protokoll
-- Erhalten bleiben: alle selbst eingeladenen Personen (auch entfernte), ihre Anmeldungen und Geräte,
-- der echte Technik-Bestand und die Schlüssel der App.
--
-- In frischen Prüf-Datenbanken läuft das vor den Testdaten und findet nichts – dort bleibt alles wie bisher.

do $startklar$
declare
  demo uuid[] := array(select md5('juki-test/person/' || n)::uuid
                       from unnest(array['alex', 'tim', 'paul', 'lena', 'mia', 'noah', 'emma', 'jonas']) n);
  konten uuid[];
begin
  -- Inhalte
  delete from public.veranstaltungen;
  delete from public.konzepte;
  delete from public.vorlagen;
  delete from public.defekte;
  delete from public.inventuren;
  update public.teile set fehlt = 0, geprueft_am = null;
  delete from public.erinnerungen_gesendet;

  -- Gemeinden samt Gast-Konten
  konten := array(select auth_user_id from public.gemeinden where auth_user_id is not null);
  delete from public.gemeinden;
  delete from auth.users where id = any (konten);

  -- Erfundene Personen samt (falls vorhanden) Anmelde-Konten
  konten := array(select auth_user_id from public.personen where id = any (demo) and auth_user_id is not null);
  update public.personen set eingeladen_von = null where eingeladen_von = any (demo);
  update public.teile set erstellt_von = null where erstellt_von = any (demo);
  delete from public.personen where id = any (demo);
  delete from auth.users where id = any (konten);
end $startklar$;
