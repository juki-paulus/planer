-- Mitglieder → Gemeinden: Auf wie vielen Geräten ist eine Gemeinde angemeldet? (28.12.2026)
--
-- Nur für die Leitung und nur Zahlen: Anzahl der Anmeldungen, wie viele davon in den letzten 30 Tagen
-- benutzt wurden und wann zuletzt. Welches Handy es ist, bleibt außen vor (keine Geräteart, keine IP-Adresse).
-- Gezählt werden Anmeldungen: dasselbe Handy im Browser UND als installierte App zählt zweimal.

create function public.gemeinde_geraete()
returns table (gemeinde_id uuid, geraete int, aktiv_30_tage int, zuletzt_aktiv timestamptz)
language sql stable security definer set search_path = '' as $$
  select g.id,
         count(s.id)::int,
         (count(s.id) filter (where s.aktiv > now() - interval '30 days'))::int,
         max(s.aktiv)
  from public.gemeinden g
  left join lateral (
    select a.id, greatest(a.created_at, a.updated_at, a.refreshed_at::timestamptz) as aktiv
    from auth.sessions a
    where a.user_id = g.auth_user_id
      and (a.not_after is null or a.not_after > now())
  ) s on true
  where coalesce(privat.ist_leitung(), false)
  group by g.id
$$;
comment on function public.gemeinde_geraete() is
  'Mitglieder → Gemeinden (nur Leitung): Anzahl der Anmeldungen je Gemeinde und letzte Nutzung, ohne Angaben zum Gerät.';
revoke all on function public.gemeinde_geraete() from public, anon;
grant execute on function public.gemeinde_geraete() to authenticated;
