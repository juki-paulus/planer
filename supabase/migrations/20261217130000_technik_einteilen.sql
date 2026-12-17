-- Techniker einteilen (Owner, 17.12.2026)
-- Bisher konnte sich die Technik nur selbst „vor Ort“ eintragen; andere eintragen durfte nur Leitung+Technik,
-- und in der App gab es dafür keine Auswahl. Neu:
-- • Alle mit Technik-Rolle dürfen andere Techniker vor Ort eintragen und wieder austragen
--   (der Auslöser „vor_ort_pruefen“ sorgt weiter dafür, dass nur Leute aus der Technik eingetragen werden).
-- • „Zuständig“ (kümmert sich um das Ganze) darf die Technik schon immer ändern – die App bekommt jetzt die Auswahl.
-- • Wer von jemand anderem eingeteilt wird, bekommt eine Handy-Nachricht (Funktion „erinnerungen“, Aktion „technik_eingeteilt“).

drop policy "Vor Ort: Technik trägt sich selbst ein, Leitung+Technik auch andere" on public.technik_vor_ort;
create policy "Vor Ort: Technik trägt sich und andere Techniker ein" on public.technik_vor_ort
  for insert to authenticated
  with check ((select privat.ist_technik()));

drop policy "Vor Ort: selbst austragen oder Leitung+Technik" on public.technik_vor_ort;
create policy "Vor Ort: selbst austragen oder Technik" on public.technik_vor_ort
  for delete to authenticated
  using (person_id = (select privat.ich()) or (select privat.ist_technik()));

-- Nachricht an die eingeteilte Person (nicht, wenn man sich selbst einträgt)
create function privat.vor_ort_eingeteilt() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and new.person_id is distinct from privat.ich() then
    perform privat.erinnerungen_anstossen(jsonb_build_object(
      'aktion', 'technik_eingeteilt', 'als', 'vor_ort',
      'veranstaltung', new.veranstaltung_id, 'person', new.person_id, 'von', privat.ich()));
  end if;
  return null;
end $$;
revoke all on function privat.vor_ort_eingeteilt() from public, anon, authenticated;
create trigger vor_ort_eingeteilt
  after insert on public.technik_vor_ort
  for each row execute function privat.vor_ort_eingeteilt();

create function privat.technik_zustaendig_eingeteilt() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and new.zustaendig_id is not null
     and (tg_op = 'INSERT' or new.zustaendig_id is distinct from old.zustaendig_id)
     and new.zustaendig_id is distinct from privat.ich() then
    perform privat.erinnerungen_anstossen(jsonb_build_object(
      'aktion', 'technik_eingeteilt', 'als', 'zustaendig',
      'veranstaltung', new.veranstaltung_id, 'person', new.zustaendig_id, 'von', privat.ich()));
  end if;
  return null;
end $$;
revoke all on function privat.technik_zustaendig_eingeteilt() from public, anon, authenticated;
create trigger technik_zustaendig_eingeteilt
  after insert or update of zustaendig_id on public.technik_anfragen
  for each row execute function privat.technik_zustaendig_eingeteilt();
