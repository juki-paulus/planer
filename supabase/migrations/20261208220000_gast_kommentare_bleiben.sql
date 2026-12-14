-- Kommentare bleiben auch beim Löschen einer Gemeinde stehen (Owner, 08.12.2026)
--
-- Bisher gingen beim „Gemeinde löschen“ deren Kommentare mit weg. Jetzt bleiben sie stehen und erscheinen
-- als „Ehemaliger Gast“ – so wie Kommentare endgültig gelöschter Mitglieder als „Ehemaliges Mitglied“.
-- Damit die App beides unterscheiden kann, merkt sich die Spalte „ehemals“, wer geschrieben hat.

alter table public.kommentare
  add column ehemals text check (ehemals in ('mitglied', 'gast'));
comment on column public.kommentare.ehemals is
  'Nur wenn Person bzw. Gemeinde gelöscht wurde: wer den Kommentar geschrieben hat (mitglied/gast).';

-- Schon vorhandene Kommentare ohne Namen stammen von gelöschten Mitgliedern (seit 08.12.)
update public.kommentare set ehemals = 'mitglied' where person_id is null and gemeinde_id is null;

alter table public.kommentare drop constraint kommentare_gemeinde_id_fkey;
alter table public.kommentare add constraint kommentare_gemeinde_id_fkey
  foreign key (gemeinde_id) references public.gemeinden (id) on delete set null;

-- Wird die Person oder Gemeinde gelöscht (Fremdschlüssel setzt das Feld leer), „ehemals“ vermerken
create function privat.kommentar_ehemals() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.person_id is not null and new.person_id is null then
    new.ehemals := 'mitglied';
  elsif old.gemeinde_id is not null and new.gemeinde_id is null then
    new.ehemals := 'gast';
  end if;
  return new;
end $$;
create trigger kommentar_ehemals before update of person_id, gemeinde_id on public.kommentare
  for each row execute function privat.kommentar_ehemals();
revoke all on function privat.kommentar_ehemals() from public, anon, authenticated;
