# Datenbank (Supabase)

Hier liegen alle Änderungen an der Datenbank als **Migrationsdateien**
(`migrations/JJJJMMTTHHMMSS_beschreibung.sql`). Jede Datei wird genau einmal eingespielt,
in der Reihenfolge ihres Namens. So lässt sich die Datenbank jederzeit nachbauen
(Test, Live, oder bei einem Anbieterwechsel).

## So kommen Änderungen in die Datenbank
Ablauf `.github/workflows/datenbank.yml`:
1. **Pull Request**: „Probelauf mit leerer Datenbank“ spielt alle Dateien in eine frische Supabase-Datenbank auf GitHub ein und testet danach die Rechte-Regeln (einmal leer, einmal mit Testdaten). Fehler fallen vor dem Merge auf.
2. **Merge auf `main`**: „In die echte App einspielen (planer)“ spielt neue Dateien in das Supabase-Projekt `planer` ein (früher in den Anleitungen „juki-test“ genannt) (seit 05.12.2026 die echte Umgebung, **ohne** Testdaten).
3. Kontrolle: Status-Seite der App (ⓘ) → „Datenbank eingerichtet · Neueste Änderung vom …“

Geheime Werte dafür liegen nur in GitHub (Settings → Secrets and variables → Actions):
`SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD_LIVE`.

## Was liegt wo?
| Datei | Inhalt |
|---|---|
| `migrations/…_grundeinrichtung.sql` | Funktion für die Status-Seite (Etappe 2a) |
| `migrations/…_tabellen.sql` | Alle Tabellen (Etappe 2b) |
| `migrations/…_rechte_regeln.sql` | Wer darf was sehen und ändern + Schutz-Regeln (Etappe 2b) |
| `tests/rechte.sql` | Automatische Tests der Rechte-Regeln (laufen bei jedem Pull Request) |
| `seed.sql` | Erfundene Testdaten wie im Prototyp – **nur für die Prüfläufe** (Wegwerf-Datenbanken), nie für die echte App |
| `migrations/…_login_leute.sql` | Einladungsstatus für die Mitglieder-Seite (Etappe 3a) |
| `migrations/…_veranstaltungen.sql` | Anlegen mit Vorlage (Aufgaben + Zeitplan in einem Schritt), Datum verschieben mit Deadlines (Etappe 4a) |
| `migrations/…_nochmal_auffuehren.sql` | „Nochmal aufführen“: neue Aufführung desselben Konzepts mit Zeitplan, Aufgaben und Datei-Links (Etappe 4b) |
| `migrations/…_anfrage_eintragen.sql` | „Anfrage von außen eintragen“: Veranstaltung + Technik-Anfrage und/oder Helfende + Ansprechperson in einem Schritt (Etappe 5a) |
| `migrations/…_fotos_speicher.sql` | Privater Foto-Speicher „fotos“ (Ordner `defekte/`: Technik + Leitung sehen und laden hoch, Leitung löscht) (Etappe 5b-1) |
| `migrations/…_geraete_leihgaben.sql` | Unterschriften der Leih-Protokolle (Ordner `protokolle/`, nur PNG, Technik + Leitung), „Nochmal aufführen“ fragt die Technik vom letzten Mal neu an (Etappe 5b-2) |
| `migrations/…_erinnerungen.sql` | Erinnerungen per Web-Push: angemeldete Geräte (`push_abos`, jede Person nur die eigenen), „schon verschickt“, Server-Schlüssel (Etappe 7a) |
| `functions/erinnerungen/` | Server-Funktion: Schlüssel für die App, „Erinnerung testen“, täglicher Lauf (Erinnerungen, Überfällig, kein Techniker, Aufräumen) |
| `migrations/…_erinnerung_nachmittags.sql` | Zweite Erinnerung nachmittags (heute/morgen fällig); Zeitplan in der Datenbank (pg_cron + pg_net, morgens ~7 Uhr, nachmittags ~16 Uhr) mit eigenem Ausweis `job_token` |
| `functions/leute/` | Server-Funktion: einladen, erneut senden, zurückziehen, entfernen |
| `functions/gaeste/` | Server-Funktion: Gast-Zugang für Gemeinden – mit Code anmelden, Gemeinde anlegen (mit Code), neuer Code (Leitung) |
| `migrations/…_gast_zugang.sql` | Zugangscodes (`gemeinde_codes`, nur Server) und `gemeinde_zugaenge()` (Codes für die Leitung) |
| `functions/mails/` | Server-Funktion: Mails an Ansprechpersonen von außen (Angenommen/Geplant/Abgelehnt, Rückfrage mit Antwort-an, Leih-Protokoll), Probe-Mail für die Leitung |
| `migrations/…_mails.sql` | Mailverlauf: aus der App nur „Antwort übernehmen“ (und wieder entfernen); verschickte Mails trägt nur der Server ein |
| `migrations/…_termine.sql` | Termine vor der Veranstaltung (Proben, Planungstreffen) mit „Ich bin dabei“; wandern beim Verschieben mit, „Nochmal aufführen“ übernimmt sie; Erinnerung für Eingetragene |
| `migrations/…_bestand_import.sql` | Feld `inventarnummern` an Teilen (für den Bestand-Import aus einer Tabelle; Import selbst in der App, nur Leitung) |
| `functions/kalender` | Kalender-Datei (.ics) mit Erinnerungen aus den Angaben im Link – ohne Anmeldung, liest keine Datenbank, speichert nichts |
| `migrations/…_meine_geraete.sql` | „Meine Geräte“ (`meine_geraete`, `geraet_abmelden`), Warnmail bei neuer Anmeldung (Auslöser an `auth.sessions` → `privat.anmeldungen`, pg_cron jede Minute → Funktion `geraete`), Push-Abos gehören zur Anmeldung |
| `functions/geraete` | Warnmail „Neue Anmeldung“ und „Das war ich nicht“ (alle Geräte abmelden) |
| `migrations/…_loeschfrist_protokoll_kopie.sql` | Löschfrist: Ansprechpersonen, Mailverlauf und Leih-Protokolle 1 Jahr nach der Veranstaltung (pg_cron jede Nacht); `leih_protokolle.kopie_an` für eine Protokoll-Kopie |
| `migrations/…_papierkorb.sql` | Papierkorb für Veranstaltungen und Dateien (`veranstaltung_in_papierkorb`, `datei_in_papierkorb`, `papierkorb`, `papierkorb_wiederherstellen`, `papierkorb_endgueltig_loeschen`); nach 30 Tagen endgültig. Entfernte Mitglieder nach 30 Tagen endgültig gelöscht; Kommentare bleiben („Ehemaliges Mitglied“) |
| `migrations/…_datei_upload.sql` | Dateien hochladen: privater Speicher „dateien“ (25 MB pro Datei, nur erlaubte Dateiarten), hochladen darf, wer die Veranstaltung sieht (auch Gemeinden), öffnen, wer einen sichtbaren Eintrag sieht; `verwaiste_dateien()` für den Morgen-Lauf, `speicher_belegt()` für die Leitung; „Nochmal aufführen“ nimmt hochgeladene Dateien mit |
| `migrations/…_gemeinde_geraete.sql` | `gemeinde_geraete()`: Anzahl der Anmeldungen je Gemeinde und letzte Nutzung (nur Leitung, nur Zahlen, keine Angaben zum Gerät) |
| `templates/` | Deutsche Mail-Vorlagen (Code, Einladung) |

## Wer darf was? (Kurzfassung der Rechte-Regeln)
| | Mitglied | Technik | Leitung | Gast (Gemeinde) |
|---|---|---|---|---|
| Veranstaltungen sehen | „Alle in der JuKi“, eingeladen, eigene Aufgabe, selbst angelegt/geleitet | dazu „Nur Technik“ und alles mit Technik-Anfrage | alles | nur wozu die Gemeinde eingeladen ist |
| Veranstaltung anlegen | ✓ | ✓ | ✓ | – |
| Aufgaben verteilen, Deadlines, Gäste einladen | als Veranstaltungsleitung | als Veranstaltungsleitung | ✓ | – |
| Freie Aufgabe übernehmen, eigene abhaken, kommentieren | ✓ | ✓ | ✓ | ✓ |
| Termine (Probe, Planungstreffen) anlegen/ändern | als Veranstaltungsleitung | als Veranstaltungsleitung oder bei Technik-Anfrage | ✓ | – |
| Bei Terminen „Ich bin dabei“ | ✓ (sich selbst) | ✓ (sich selbst) | ✓ | ✓ (für die eigene Gemeinde) |
| Technik anfragen | wenn beteiligt | ✓ | ✓ | wenn eingeladen |
| Anfrage annehmen/planen/ablehnen, Geräte verplanen | – | ✓ | ✓ | – |
| Status der eigenen Anfrage + wer vor Ort ist | ✓ | ✓ | ✓ | ✓ |
| Geräte, Mailverlauf, Leih-Protokolle | – | ✓ | ✓ | – |
| Ansprechperson (Name, Handy, Mail) | wenn selbst eingetragen oder Veranstaltungsleitung | ✓ | ✓ | – |
| Bestand sehen/anlegen/bearbeiten, Defekte, Inventur | – | ✓ | ✓ | – |
| Lager-Teile löschen | – | – | ✓ | – |
| Veranstaltung in den Papierkorb | als Veranstaltungsleitung | als Veranstaltungsleitung | ✓ | – |
| Datei hochladen / Link hinzufügen | wenn sichtbar (Konzept: ✓) | wenn sichtbar (Konzept: ✓) | ✓ | wenn eingeladen |
| Datei (hochgeladen oder Link) in den Papierkorb | eigene, als Veranstaltungsleitung | eigene, als Veranstaltungsleitung | ✓ | eigene |
| Papierkorb: wiederherstellen, endgültig löschen | was man selbst gelöscht hat | was man selbst gelöscht hat | alles | – |
| Leute einladen, Rollen, Entfernen, Gemeinden sperren | – | – | ✓ | – |
| E-Mail-Adressen | nur eigene | nur eigene | alle | – |

Zusätzlich prüft die Datenbank selbst (egal, was die App schickt):
- Es gibt immer mindestens eine Leitung; niemand entfernt sich selbst.
- Entfernte Personen sehen nichts mehr; ihre offenen Aufgaben werden frei, Einsätze ausgetragen. 30 Tage nach dem Entfernen
  werden sie samt Anmelde-Konto gelöscht (Kommentare bleiben ohne Namen stehen).
- Was im Papierkorb liegt, sieht niemand (auch keine Gemeinde), es gibt keine Erinnerungen, reservierte Geräte sind frei.
  Löschen geht nur über den Papierkorb; nach 30 Tagen löscht die nächtliche Löschfrist endgültig.
- „Geplant“ erst mit mindestens einem Techniker vor Ort.
- Am selben Tag wird nicht mehr Technik verplant, als frei ist (defekte Stücke zählen nicht).
- „Helfende gesucht“: höchstens gesucht + 2 Eintragungen (die ersten sind fest, danach Ersatz nach Reihenfolge); springt
  jemand Festes ab, bekommt der Nachrückende eine Handy-Nachricht. Sichtbar für alle, bis auch die Ersatz-Plätze voll sind.
- Aufgaben: wer zuständig ist, darf sie an ein anderes Mitglied weitergeben (nicht an Gemeinden) → Nachricht an die neue Person.
- Hauptamtliche Begleitung (`hauptamtlich_setzen`, nur Leitung): höchstens eine Person mit Leitung-Rolle. Sie wird bei
  jeder neuen Veranstaltung außer Anfragen als `begleitung_id` eingetragen (bei der Auswahl auch bei allen kommenden) und
  bekommt dieselben Hinweise wie die Veranstaltungsleitung. Begleitung ändern nur die Leitung; ohne Leitung-Rolle fällt sie weg.
- Allgemeine Aufgaben (`aufgaben.veranstaltung_id` leer): sehen alle Mitglieder (keine Gemeinden), anlegen/verteilen/löschen nur
  die Leitung (`privat.aufgabe_sehen` / `privat.aufgabe_verwalten`), keine Gemeinde als Zuständige. `erstellt_von` setzt die
  Datenbank. Überfällig-Push an `erstellt_von` + hauptamtliche Person.
- Beginn einer Veranstaltung (`veranstaltungen.beginn`): freiwillig, ändern wie die anderen Angaben (Verwaltende).
- „Ich wirke mit“ (`mitwirkende`): nur sich selbst, nur bei kommenden Veranstaltungen, die man sieht, nicht bei Anfragen.
  Austragen: man selbst oder Verwaltende.
- Gesperrte Gemeinden sehen nichts mehr; ausgeladene Gemeinden verlieren ihre offenen Aufgaben.
- Wer etwas anlegt oder kommentiert, steht automatisch als Urheber:in drin und kann das nicht fälschen.
- Anlegen mit Vorlage (`veranstaltung_anlegen`): Aufgaben aus der Vorlage entstehen mit, auch wenn eine andere Person
  die Leitung übernimmt. Deadlines, die schon vorbei wären, landen auf heute. „Nur Technik“ nur für Technik/Leitung.
- Datum verschieben (`veranstaltung_verschieben`): nur Leitung und Veranstaltungsleitung; offene Deadlines und kommende Termine wandern mit.
- Nochmal aufführen (`veranstaltung_nochmal`): wer die alte Veranstaltung sehen darf, legt eine neue Aufführung an und
  leitet sie. Gibt es noch kein Konzept, entsteht eins mit dem Namen der alten Veranstaltung. Aufgaben ohne Personen,
  Deadlines und Termine im selben Abstand (nie vor heute), Termine ohne Eingetragene. Nachbesprechung schreibt nur die Veranstaltungsleitung bzw. Leitung.
- Anfrage eintragen (`anfrage_eintragen`): jede Person; sie leitet die Anfrage. Nur Technik → „Nur Technik“, mit Helfenden →
  „Alle in der JuKi“. Kontaktdaten der Ansprechperson sehen nur Technik, Leitung, wer eingetragen hat und die Veranstaltungsleitung.
- Dateien sind nur Links mit `https://`. Am Konzept hängende Links sieht man in allen Aufführungen.

## Login & Leute (Etappe 3a)
- Anmeldung nur per **8-stelligem Code** (24 Stunden gültig) aus der Mail (Vorlage `templates/code.html`), kein Passwort.
- Eingeladen wird in der App unter **Mitglieder** (nur Leitung; bis 30.11. hieß die Seite „Leute“). Die Server-Funktion `functions/leute` legt dabei das
  Anmelde-Konto an und schickt die Einladungsmail (`templates/einladung.html`). Entfernen sperrt das Konto.
- Mail-Vorlagen und Anmelde-Einstellungen trägt der Ablauf nach dem Merge selbst ein (`scripts/auth-einstellungen.mjs`).
  Das Mail-Passwort (SMTP) trägt nur der Owner im Dashboard ein: Authentication → Emails → SMTP Settings.

### Die allererste Leitung (einmalig pro Projekt, im Supabase-Dashboard)
1. **Authentication → Users → Add user → Create new user**: eigene E-Mail-Adresse, ein beliebiges langes Passwort
   (wird nie gebraucht), Haken bei **Auto Confirm User**.
2. **SQL Editor** → folgendes einfügen, die eigene Adresse (zweimal) und den eigenen Namen eintragen und „Run“:
   ```sql
   with p as (
     insert into public.personen (name, ist_leitung, ist_technik, auth_user_id)
     select 'DEIN NAME', true, true, id from auth.users where email = 'DEINE@ADRESSE.DE'
     returning id)
   insert into public.personen_emails (person_id, email) select id, 'DEINE@ADRESSE.DE' from p;
   ```
   (Früher stand hier „Testperson Alex übernehmen“. Seit „Startklar machen“ am 05.12.2026 gibt es keine Testpersonen mehr –
   wer Alex übernommen hatte, wurde dabei mit gelöscht und legt sich mit diesem Befehl neu an.)
3. In der App mit dieser Adresse anmelden. Alle weiteren Leute lädt die Leitung danach in der App ein.

Die eigene Adresse steht dabei nur in der Datenbank, nie im Repository.

## Gast-Zugang für Gemeinden

- Jede Gemeinde hat **einen festen Code** (`JUKI-XXXX-XXXX-XXXX`, 60 Bit Zufall, ohne 0/O/1/I). Anmelden in der App über
  „Gast einer Gemeinde? Mit Zugangscode anmelden“. Die Funktion `functions/gaeste` prüft den Code und gibt einen einmaligen
  Anmelde-Schlüssel zurück (ohne Mail); dahinter steht ein Konto pro Gemeinde mit Platzhalter-Adresse `…@gaeste.juki-planer.invalid`.
- Was ein Gast sieht und darf, regeln die Rechte-Regeln über `privat.meine_gemeinde()`. **Gesperrt** = sieht sofort nichts mehr.
- **Neuer Code** (nur Leitung): altes Konto wird gelöscht, wer mit dem alten Code angemeldet war, sieht nichts mehr.
  Übernommene Aufgaben, Kommentare und Dateien hängen an der Gemeinde und bleiben.
- Gemeinden anlegen: Leitung oder wer eine Veranstaltung leitet. Codes sehen danach nur die Leitung (Mitglieder → Gemeinden).

## Mails an Ansprechpersonen (Etappe 7b)

- Die Server-Funktion `functions/mails` verschickt über das JuKi-Postfach bei web.de (smtp.web.de, Port 465, verschlüsselt).
  Server-Funktionen dürfen nicht über Port 587 senden, 465 geht.
- **Einmalig im Supabase-Dashboard eintragen** (Edge Functions → Secrets → „Add new secret“), nie im Chat oder Code:
  - `SMTP_USER` = die web.de-Adresse der JuKi (ist zugleich Absender)
  - `SMTP_PASS` = das anwendungsspezifische Passwort „JuKi Planer“ von web.de (dasselbe wie unter Authentication → SMTP)
- Prüfen: In der App unter **Profil → Mailversand → „Probe-Mail an mich schicken“** (nur Leitung).
- Wann geht eine Mail raus? Bei Angenommen, Geplant und Abgelehnt (nicht doppelt, wenn sich nichts geändert hat), bei
  „Rückfrage senden“ (Antwort-an = Adresse des Technikers) und nach jeder Unterschrift im Leih-Protokoll (einmal je Ausgabe/Rückgabe).
  Nur wenn bei der Ansprechperson eine E-Mail-Adresse eingetragen ist. **Erinnerungen gehen nie per Mail** (Owner, 1.12.).
- Im Ende-zu-Ende-Test gehen diese Mails ins Test-Postfach (Mailpit), eingestellt über `SMTP_HOST`/`SMTP_PORT`/`SMTP_SICHER`.

## Testdaten
`seed.sql` wird nur in den Prüfläufen geladen. Seit „Startklar machen“ (05.12.2026, Migration `…_startklar.sql`) ist das Projekt `planer` die echte Umgebung: Im Einspiel-Ablauf darf `--include-seed` **nie** wieder stehen.

## Regeln
- Jede Tabelle bekommt **Row Level Security** – ohne Regel sieht niemand etwas.
- Neue Regel = neuer Test in `tests/rechte.sql`.
- Bereits eingespielte Dateien nie ändern, sondern immer eine neue Datei anlegen.
- Keine echten Personendaten in Migrationen. Testdaten nur erfunden.
- Geheime Werte (Passwörter, Secret Key) nie hier, nur in den Einstellungen von Supabase/GitHub.

`config.jsonc` gilt nur für eine lokale Test-Datenbank, nicht für die Projekte in der Cloud.
