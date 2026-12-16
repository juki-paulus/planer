# Hinweise für Claude

Dieses Repository ist der **JuKi Planer** der Jugendkirche JuKi Paulus. Grundlage sind die Dokumente
„Konzept JuKi Planer“ und „Setup-Stand JuKi Planer“ im Claude-Projekt „App für die JuKi“ – vor größeren
Änderungen dort nachlesen. Der Owner ist kein Entwickler: Erklärungen auf Deutsch, einfach, ohne Fachjargon.

## Arbeitsweise
- Jede Änderung in einem eigenen Zweig, als Pull Request mit deutscher Beschreibung (was, warum, wie testen).
- **Größere Änderungen erst in die Probe-App** (README → „Probe-App“): `git push -f origin HEAD:probe`, Ablauf „Probe“
  abwarten, Owner testet unter `/planer/probe/`, erst dann Merge. Nur ein Pull Request gleichzeitig in der Probe.
  Neue Tabellen mit Mail-Adressen oder anderen Kontaktwegen → in `scripts/probe/entschaerfen.sql` ergänzen.
- Nie direkt auf `main`. Erst nach „Merge“ durch den Owner geht etwas live.
- Vor dem Pull Request: `npm run build` muss fehlerfrei laufen.
- **„Neu in der App“**: Bei jeder Änderung, die Mitglieder merken, oben in `src/lib/neuigkeiten.ts` einen Eintrag
  ergänzen (kurz, „du“, `fuer` nur für Leitung/Technik-Punkte). Die App zeigt ihn nach dem Update einmal an.
- Nach jeder Etappe den „Setup-Stand“ im Claude-Projekt aktualisieren.

## Technik
- Vite + React + TypeScript, PWA über `vite-plugin-pwa` (Update-Hinweis, kein stilles Update)
- Supabase (`src/lib/supabase.ts`), Werte aus `.env` (Test); Live-Werte später im Veröffentlichungs-Ablauf
- Veröffentlichung: GitHub Pages über `.github/workflows/veroeffentlichen.yml`, App liegt unter `/planer/` (`base` in `vite.config.ts`). Sicherheitsregeln (CSP) als Meta-Tag im Build, 404.html = index.html
- Repository ist **öffentlich**: niemals Personendaten, Testdaten mit echten Namen oder Geheimnisse committen
- Design aus Prototyp v5: Variablen in `src/styles/app.css`, mobil zuerst, Tippflächen ≥ 44 px
- Texte in der App: Deutsch, freundlich, kurz, „du“

## Sicherheit
- Nie geheime Schlüssel in Code oder Chat (DB-Passwort, `sb_secret_…`, `service_role`, Mail-Passwörter).
- Sicherheit liegt in Row Level Security auf **jeder** Tabelle, nicht im Verstecken von Code.
- Keine echten Personendaten im Repository.
