-- Ablauf „Probe“, Schritt 1 (nach dem Zurücksetzen und den Datenbank-Änderungen von main):
-- Zeitpläne anhalten und alle Tabellen der App leeren, damit gleich die Daten der echten App hineinpassen.
-- Läuft NUR in der Probe-Datenbank.
\set ON_ERROR_STOP on

do $$
declare r record;
begin
  -- Zeitpläne (Erinnerungen, Warnmail, Löschfristen) laufen in der Probe nicht
  if to_regclass('cron.job') is not null then
    perform cron.unschedule(jobid) from cron.job;
  end if;

  -- Alle Tabellen der App leeren – nur die eigenen Schlüssel der Probe bleiben (app_schluessel:
  -- Job-Ausweis, später Push-Schlüssel). Die der echten App werden NIE kopiert.
  for r in
    select schemaname, tablename from pg_tables
    where schemaname in ('public', 'privat')
      and not (schemaname = 'public' and tablename = 'app_schluessel')
  loop
    execute format('truncate table %I.%I cascade', r.schemaname, r.tablename);
  end loop;
end $$;
