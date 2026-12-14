-- „Ich wirke mit“ (Wunsch aus der Sitzung am 14.12.2026)
-- Mitglieder können bei einer Veranstaltung sagen „Ich habe Lust und wirke mit“, ohne schon eine Aufgabe
-- zu haben. Die Veranstaltungsleitung sieht so, wen sie beim Verteilen ansprechen kann.
-- Nicht bei Anfragen (dort gibt es „Helfende gesucht“). Keine Erinnerungen.

create table public.mitwirkende (
  veranstaltung_id uuid not null references public.veranstaltungen (id) on delete cascade,
  person_id        uuid not null references public.personen (id) on delete cascade,
  eingetragen_am   timestamptz not null default now(),
  primary key (veranstaltung_id, person_id)
);
comment on table public.mitwirkende is 'Wer bei einer Veranstaltung mitwirken möchte, auch ohne eigene Aufgabe.';
create index mitwirkende_person on public.mitwirkende (person_id);

alter table public.mitwirkende enable row level security;
revoke all on public.mitwirkende from anon, authenticated;
grant select, insert, delete on public.mitwirkende to authenticated;
grant all on public.mitwirkende to service_role;

create policy "Mitwirkende: sieht, wer die Veranstaltung sieht" on public.mitwirkende
  for select to authenticated
  using (privat.darf_sehen(veranstaltung_id));

-- Eintragen: nur sich selbst, bei kommenden JuKi-Veranstaltungen (keine Anfragen), die man sieht
create policy "Mitwirkende: Mitglieder tragen sich selbst ein" on public.mitwirkende
  for insert to authenticated
  with check (
    person_id = (select privat.ich())
    and privat.darf_sehen(veranstaltung_id)
    and exists (select 1 from public.veranstaltungen e
                where e.id = veranstaltung_id and e.art is distinct from 'anfrage' and e.datum >= current_date));

-- Austragen: sich selbst, oder wer die Veranstaltung verwaltet
create policy "Mitwirkende: selbst austragen oder Verwaltende" on public.mitwirkende
  for delete to authenticated
  using (person_id = (select privat.ich()) or privat.darf_verwalten(veranstaltung_id));

-- Wer entfernt wird, wirkt bei kommenden Veranstaltungen nicht mehr mit
create function privat.mitwirkende_entfernt() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.mitwirkende m using public.veranstaltungen e
   where m.veranstaltung_id = e.id and m.person_id = new.id and e.datum >= current_date;
  return null;
end $$;
revoke execute on function privat.mitwirkende_entfernt() from public, anon, authenticated;
create trigger mitwirkende_entfernt
  after update of entfernt_am on public.personen
  for each row when (old.entfernt_am is null and new.entfernt_am is not null)
  execute function privat.mitwirkende_entfernt();
