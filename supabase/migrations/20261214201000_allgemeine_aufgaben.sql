-- Allgemeine Aufgaben (Wunsch aus der Sitzung am 14.12.2026)
-- Nicht alles hängt an einer Veranstaltung. Allgemeine Aufgaben haben keine Veranstaltung (veranstaltung_id leer),
-- sonst alles wie gewohnt: zuständige Person, Deadline, Erinnerungen, Kommentare, „Ich helfe mit“.
-- • Sehen: alle Mitglieder (keine Gemeinden)
-- • Anlegen, verteilen, ändern, löschen: nur die Leitung
-- • Übernehmen, abgeben, abhaken: wie bei Veranstaltungen
-- • Überfällig: Bescheid an die Person, die angelegt hat, und die hauptamtliche Person

alter table public.aufgaben alter column veranstaltung_id drop not null;
alter table public.aufgaben add column erstellt_von uuid references public.personen (id) on delete set null;
comment on column public.aufgaben.erstellt_von is 'Wer die Aufgabe angelegt hat (automatisch). Bekommt bei allgemeinen Aufgaben den Überfällig-Hinweis.';
-- Gemeinden gibt es nur bei Veranstaltungen
alter table public.aufgaben add constraint aufgaben_allgemein_ohne_gemeinde check (veranstaltung_id is not null or gemeinde_id is null);
create index aufgaben_allgemein on public.aufgaben (faellig_am) where veranstaltung_id is null;

-- Wer anlegt, steht automatisch drin (nicht fälschbar)
create function privat.aufgabe_urheber() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then
    new.erstellt_von := privat.ich();
  end if;
  return new;
end $$;
revoke execute on function privat.aufgabe_urheber() from public, anon, authenticated;
create trigger aufgabe_urheber
  before insert on public.aufgaben
  for each row execute function privat.aufgabe_urheber();

-- ---------------------------------------------------------------------------
-- Prüf-Funktionen: mit Veranstaltung wie bisher, ohne Veranstaltung = allgemein
-- ---------------------------------------------------------------------------
create function privat.aufgabe_sehen(v uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when v is null then coalesce(privat.ist_person(), false)
              else coalesce(privat.darf_sehen(v), false) end
$$;
create function privat.aufgabe_verwalten(v uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when v is null then coalesce(privat.ist_leitung(), false)
              else coalesce(privat.darf_verwalten(v), false) end
$$;
revoke execute on function privat.aufgabe_sehen(uuid), privat.aufgabe_verwalten(uuid) from public, anon;
grant execute on function privat.aufgabe_sehen(uuid), privat.aufgabe_verwalten(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Regeln neu (gleicher Inhalt, nur mit den neuen Prüf-Funktionen)
-- ---------------------------------------------------------------------------
drop policy "Aufgaben: sieht, wer die Veranstaltung sieht" on public.aufgaben;
drop policy "Aufgaben: Verwaltende legen an" on public.aufgaben;
drop policy "Aufgaben: Verwaltende ändern alles, sonst nur eigene oder freie übernehmen" on public.aufgaben;
drop policy "Aufgaben: Verwaltende löschen" on public.aufgaben;
create policy "Aufgaben: sieht, wer die Veranstaltung sieht (allgemeine: alle Mitglieder)"
  on public.aufgaben for select to authenticated using (privat.aufgabe_sehen(veranstaltung_id));
create policy "Aufgaben: Verwaltende legen an (allgemeine: Leitung)"
  on public.aufgaben for insert to authenticated with check (privat.aufgabe_verwalten(veranstaltung_id));
create policy "Aufgaben: Verwaltende ändern alles, sonst nur eigene oder freie übernehmen"
  on public.aufgaben for update to authenticated
  using (privat.aufgabe_verwalten(veranstaltung_id)
         or person_id = (select privat.ich())
         or gemeinde_id = (select privat.meine_gemeinde())
         or (person_id is null and gemeinde_id is null and privat.aufgabe_sehen(veranstaltung_id)))
  with check (true); -- was genau geändert werden darf, prüft der Trigger „aufgabe_pruefen“
create policy "Aufgaben: Verwaltende löschen (allgemeine: Leitung)"
  on public.aufgaben for delete to authenticated using (privat.aufgabe_verwalten(veranstaltung_id));

drop policy "Kommentare: sieht, wer die Aufgabe sieht" on public.kommentare;
drop policy "Kommentare: schreibt, wer die Aufgabe sieht, unter eigenem Namen" on public.kommentare;
drop policy "Kommentare: eigene löschen, Verwaltende alle" on public.kommentare;
create policy "Kommentare: sieht, wer die Aufgabe sieht"
  on public.kommentare for select to authenticated
  using (exists (select 1 from public.aufgaben a where a.id = aufgabe_id and privat.aufgabe_sehen(a.veranstaltung_id)));
create policy "Kommentare: schreibt, wer die Aufgabe sieht, unter eigenem Namen"
  on public.kommentare for insert to authenticated
  with check (exists (select 1 from public.aufgaben a where a.id = aufgabe_id and privat.aufgabe_sehen(a.veranstaltung_id))
              and ((person_id = (select privat.ich()) and gemeinde_id is null)
                or (gemeinde_id = (select privat.meine_gemeinde()) and person_id is null)));
create policy "Kommentare: eigene löschen, Verwaltende alle"
  on public.kommentare for delete to authenticated
  using (person_id = (select privat.ich()) or gemeinde_id = (select privat.meine_gemeinde())
         or exists (select 1 from public.aufgaben a where a.id = aufgabe_id and privat.aufgabe_verwalten(a.veranstaltung_id)));

drop policy "Aufgabe-Helfende: sehen, wer die Veranstaltung sieht" on public.aufgabe_helfende;
drop policy "Aufgabe-Helfende: sich selbst eintragen" on public.aufgabe_helfende;
drop policy "Aufgabe-Helfende: selbst austragen oder Verwaltende" on public.aufgabe_helfende;
create policy "Aufgabe-Helfende: sehen, wer die Aufgabe sieht" on public.aufgabe_helfende
  for select to authenticated
  using (exists (select 1 from public.aufgaben a where a.id = aufgabe_id and privat.aufgabe_sehen(a.veranstaltung_id)));
create policy "Aufgabe-Helfende: sich selbst eintragen" on public.aufgabe_helfende
  for insert to authenticated
  with check (
    person_id = (select privat.ich())
    and exists (select 1 from public.aufgaben a
                where a.id = aufgabe_id and a.erledigt_am is null
                  and a.person_id is distinct from (select privat.ich())
                  and privat.aufgabe_sehen(a.veranstaltung_id)));
create policy "Aufgabe-Helfende: selbst austragen oder Verwaltende" on public.aufgabe_helfende
  for delete to authenticated
  using (person_id = (select privat.ich())
         or exists (select 1 from public.aufgaben a where a.id = aufgabe_id and privat.aufgabe_verwalten(a.veranstaltung_id)));

-- Schutz-Regel für Aufgaben: „verwalten“ gilt jetzt auch für allgemeine Aufgaben (Leitung)
create or replace function privat.aufgabe_pruefen() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ich  uuid := privat.ich();
  gast uuid := privat.meine_gemeinde();
begin
  if tg_op = 'UPDATE' and new.veranstaltung_id is distinct from old.veranstaltung_id then
    raise exception 'Eine Aufgabe kann nicht in eine andere Veranstaltung verschoben werden.' using errcode = '42501';
  end if;

  if new.gemeinde_id is not null and (tg_op = 'INSERT' or new.gemeinde_id is distinct from old.gemeinde_id)
     and not exists (
      select 1 from public.veranstaltung_gemeinden vg
      where vg.veranstaltung_id = new.veranstaltung_id and vg.gemeinde_id = new.gemeinde_id) then
    raise exception 'Die Gemeinde ist zu dieser Veranstaltung nicht eingeladen.' using errcode = 'P0001';
  end if;
  if new.person_id is not null and (tg_op = 'INSERT' or new.person_id is distinct from old.person_id)
     and exists (select 1 from public.personen p where p.id = new.person_id and p.entfernt_am is not null) then
    raise exception 'Diese Person ist nicht mehr dabei.' using errcode = 'P0001';
  end if;

  if tg_op = 'INSERT' or auth.uid() is null or privat.aufgabe_verwalten(new.veranstaltung_id) then
    return new;
  end if;

  if (new.titel, new.beschreibung, new.faellig_am) is distinct from (old.titel, old.beschreibung, old.faellig_am) then
    raise exception 'Titel, Beschreibung und Deadline ändert die Veranstaltungsleitung bzw. die Leitung.' using errcode = '42501';
  end if;
  if (new.person_id, new.gemeinde_id) is distinct from (old.person_id, old.gemeinde_id) then
    -- erlaubt: freie Aufgabe selbst übernehmen, oder eigene Aufgabe wieder abgeben
    if not ((old.person_id is null and old.gemeinde_id is null
             and ((new.person_id = ich and new.gemeinde_id is null) or (new.gemeinde_id = gast and new.person_id is null)))
         or ((old.person_id = ich or old.gemeinde_id = gast) and new.person_id is null and new.gemeinde_id is null)) then
      raise exception 'Du kannst nur freie Aufgaben übernehmen oder deine eigenen abgeben.' using errcode = '42501';
    end if;
  end if;
  if new.erledigt_am is distinct from old.erledigt_am
     and not (new.person_id = ich or new.gemeinde_id = gast) then
    raise exception 'Abhaken kann nur, wer zuständig ist.' using errcode = '42501';
  end if;
  return new;
end $$;
