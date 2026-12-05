-- Entfernen = sofort von allen Geräten abmelden (Owner, 05.12.2026)
-- Bisher: Person sieht sofort nichts mehr (RLS), Konto gesperrt (keine neuen Codes, keine Verlängerung).
-- Neu: Alle Sitzungen und Push-Abos werden beim Entfernen gelöscht. Die Geräte verschwinden aus
-- „Meine Geräte“, und es kommen keine Benachrichtigungen mehr an.

create function privat.person_abmelden() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.push_abos where person_id = new.id;
  if new.auth_user_id is not null then
    delete from auth.sessions where user_id = new.auth_user_id;
    delete from auth.refresh_tokens where user_id = new.auth_user_id::text;
  end if;
  return null;
end $$;
revoke execute on function privat.person_abmelden() from public, anon, authenticated;

create trigger person_abmelden
  after update of entfernt_am on public.personen
  for each row when (old.entfernt_am is null and new.entfernt_am is not null)
  execute function privat.person_abmelden();
