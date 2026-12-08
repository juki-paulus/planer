-- Ablauf „Probe“, Schritt 3 (nach dem Kopieren der echten Daten): Probe „entschärfen“.
-- Ziel: Aus der Probe darf nichts bei echten Mitgliedern, Gemeinden oder Ansprechpersonen ankommen.
-- Läuft NUR in der Probe-Datenbank, mit abgeschalteten Auslösern (sonst würden z. B. Benachrichtigungen ausgelöst).
\set ON_ERROR_STOP on
set session_replication_role = replica;

begin;

-- 1. Keine Benachrichtigungen an echte Handys: Push-Anmeldungen leeren (werden schon nicht kopiert, sicher ist sicher)
truncate table public.push_abos;

-- 2. Keine Anmeldungen/Geräte der echten App übernehmen
delete from auth.refresh_tokens;
delete from auth.sessions;
do $$
declare t text;
begin
  foreach t in array array['mfa_amr_claims', 'mfa_challenges', 'mfa_factors', 'one_time_tokens', 'flow_state', 'audit_log_entries']
  loop
    if to_regclass('auth.' || t) is not null then
      execute format('delete from auth.%I', t);
    end if;
  end loop;
end $$;
truncate table privat.anmeldungen;

-- 3. Mail-Adressen ersetzen. Nur wer Leitung UND Technik ist (der Owner), behält die echte Adresse,
--    damit er sich in der Probe mit Code anmelden kann.
create temporary table probe_behalten on commit drop as
  select p.id as person_id, p.auth_user_id
  from public.personen p
  where p.ist_leitung and p.ist_technik and p.entfernt_am is null;

update public.personen_emails e
   set email = 'person-' || replace(e.person_id::text, '-', '') || '@probe.invalid'
 where e.person_id not in (select person_id from probe_behalten);

-- Anmelde-Konten bekommen dieselbe Adresse wie die Person; Gast-Konten der Gemeinden sind schon „…invalid“
update auth.users u
   set email = coalesce(
         (select e.email from public.personen p join public.personen_emails e on e.person_id = p.id where p.auth_user_id = u.id),
         'konto-' || replace(u.id::text, '-', '') || '@probe.invalid'),
       email_change = '',
       phone = null
 where u.id not in (select auth_user_id from probe_behalten where auth_user_id is not null)
   and coalesce(u.email, '') not like '%@gaeste.juki-planer.invalid';

update auth.identities i
   set identity_data = jsonb_set(i.identity_data, '{email}', to_jsonb(u.email)),
       provider_id = case when i.provider_id like '%@%' then u.email else i.provider_id end
  from auth.users u
 where u.id = i.user_id
   and i.provider = 'email'
   and i.identity_data ? 'email'
   and i.identity_data ->> 'email' is distinct from u.email;

update public.gemeinde_kontakte
   set email = 'gemeinde-' || replace(gemeinde_id::text, '-', '') || '@probe.invalid';

update public.ansprechpersonen
   set email = 'ansprechperson-' || replace(veranstaltung_id::text, '-', '') || '@probe.invalid'
 where email is not null;

update public.leih_protokolle
   set kopie_an = 'kopie-' || replace(id::text, '-', '') || '@probe.invalid'
 where kopie_an is not null;

-- 4. Kontrolle: außer den behaltenen Adressen darf keine echte Adresse übrig sein
do $$
declare uebrig int;
begin
  select count(*) into uebrig from (
    select email from public.personen_emails where person_id not in (select person_id from probe_behalten)
    union all select email from auth.users where id not in (select auth_user_id from probe_behalten where auth_user_id is not null)
    union all select email from public.gemeinde_kontakte
    union all select email from public.ansprechpersonen where email is not null
    union all select kopie_an from public.leih_protokolle where kopie_an is not null
  ) x
  where email is not null and email not like '%.invalid';
  if uebrig > 0 then
    raise exception 'Entschärfen unvollständig: % Adresse(n) nicht ersetzt', uebrig;
  end if;
end $$;

commit;
reset session_replication_role;
