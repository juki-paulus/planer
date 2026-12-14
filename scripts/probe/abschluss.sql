-- Ablauf „Probe“, letzter Datenbank-Schritt (nach den neuen Datenbank-Änderungen des Pull Requests):
-- Zeitpläne wieder anhalten (die Änderungen können sie neu anlegen) und die Adresse der Probe-App eintragen.
-- Läuft NUR in der Probe-Datenbank.
\set ON_ERROR_STOP on

do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.unschedule(jobid) from cron.job;
  end if;
end $$;

-- Links in Mails und Benachrichtigungen der Probe zeigen auf die Probe-App
insert into public.app_schluessel (name, wert)
values ('app_url', 'https://juki-paulus.github.io/planer/probe/')
on conflict (name) do update set wert = excluded.wert;

-- Kurzer Überblick fürs Protokoll (nur Anzahlen, keine Inhalte)
select
  (select count(*) from public.personen)          as personen,
  (select count(*) from public.veranstaltungen)   as veranstaltungen,
  (select count(*) from public.aufgaben)          as aufgaben,
  (select count(*) from public.teile)             as teile,
  (select count(*) from public.dateien)           as dateien,
  (select count(*) from public.push_abos)         as push_abos,
  (select count(*) from auth.users)               as konten;
