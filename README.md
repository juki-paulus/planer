# JuKi Planer

Die App der JuKi Paulus, um Veranstaltungen zu planen, Aufgaben zu verteilen und die Technik zu verwalten.
Grundlage ist das Konzept „JuKi Planer“ im Claude-Projekt „App für die JuKi“.

## So hängt alles zusammen

| Teil | Wo | Was |
|---|---|---|
| App-Hülle | GitHub Pages (aus diesem Repository) | Bildschirme, Knöpfe, Design – **keine Daten** |
| Daten & Anmeldung | Supabase, Frankfurt | Veranstaltungen, Aufgaben, Personen; geschützt durch Regeln pro Rolle |
| Code | dieses Repository (öffentlich) | Jede Änderung als Pull Request, erst nach „Merge“ live |

## Umgebungen

- **Echt** (seit 05.12.2026): Supabase-Projekt `planer` (früher hier „juki-test“ genannt), Werte stehen in `.env` (öffentliche Werte, nicht geheim). Das Schild „TEST“ erscheint nur noch beim Entwickeln auf dem eigenen Rechner.
- **Probe** (seit 12/2026): Supabase-Projekt `planer-probe`, App unter `https://juki-paulus.github.io/planer/probe/`
  („JuKi Probe“, oranges Schild „PROBE“). Zum Ausprobieren einer Änderung **vor dem Merge**, mit einer Kopie der echten Daten.

### Probe-App

1. Claude schiebt den Stand eines Pull Requests in den Zweig `probe`.
2. Der Ablauf „Probe“ (`.github/workflows/probe.yml`, ca. 10 Minuten) setzt `planer-probe` zurück, kopiert die echten Daten,
   **entschärft** sie (`scripts/probe/entschaerfen.sql`), spielt die neuen Datenbank-Änderungen und Server-Funktionen ein
   und baut die App. „Veröffentlichen“ legt sie dann neben die echte App.
3. Owner probiert auf dem Handy aus (einmal über Safari/Chrome öffnen und zum Home-Bildschirm hinzufügen, dort mit Code anmelden).
4. Passt alles → Merge. Passt etwas nicht → Claude bessert nach und schiebt erneut in `probe`.

Entschärft heißt: keine Push-Anmeldungen der echten Geräte, alle Mail-Adressen außer Leitung + Technik → `…@probe.invalid`,
keine Anmeldungen/Geräte, keine Schlüssel der echten App, keine Zeitpläne (keine automatischen Erinnerungen),
keine Mail-Passwörter in den Server-Funktionen. Bei jeder Probe wird alles überschrieben. Immer nur ein Pull Request
gleichzeitig. Das kostenlose Projekt schläft nach ca. 7 Tagen ohne Nutzung → Supabase-Dashboard → „Restore“.

**Niemals ins Repository:** Datenbank-Passwort, Supabase Secret Key / `service_role`, Mail-Passwörter.
Solche Werte gehören nur in die geschützten Einstellungen von Supabase oder GitHub (Secrets).

## Veröffentlichung mit GitHub Pages (einmalig einrichten)

Das Repository ist **öffentlich**, damit GitHub Pages kostenlos ist. Öffentlich ist nur der Code –
Daten liegen geschützt in Supabase. Geheime Werte stehen nie im Code.

1. **Settings → Pages → Build and deployment → Source: „GitHub Actions“** auswählen
2. **Settings → Advanced Security** (bzw. „Code security“): **Secret Protection** und **Push protection** einschalten
   – GitHub blockiert dann Uploads, in denen ein geheimer Schlüssel steckt
3. Danach gilt: **Merge auf `main`** → der Ablauf „Veröffentlichen“ baut die App und stellt sie online
   (ca. 1–2 Minuten, Fortschritt unter dem Reiter **Actions**)
4. Adresse: `https://juki-paulus.github.io/planer/`
5. In der App ⓘ oben rechts öffnen → alle Punkte sollten grün sein

## Ordner

| Ordner | Inhalt |
|---|---|
| `src/pages` | Die Bildschirme (Heute, Veranstaltungen, Technik, Leute, Status) |
| `src/components` | Bausteine wie Kopfbereich, untere Leiste, Update-Hinweis |
| `src/lib` | Einstellungen und Verbindung zu Supabase |
| `src/styles` | Farben und Design aus dem Prototyp |
| `public` | App-Symbole |
| `supabase/migrations` | Datenbank-Aufbau (ab Etappe 2) |
| `.github/workflows` | Automatische Prüfung bei jedem Pull Request und Veröffentlichung nach dem Merge, Probe-App |
| `scripts/probe` | Hilfen für die Probe-App (Daten leeren, entschärfen, Dateien kopieren) |
| `probe/icons` | App-Symbole mit Schild „PROBE“ |

## Für Entwickler

```bash
npm install
npm run dev      # lokale Vorschau
npm run build    # Typprüfung + fertige App in dist/
```

Technik: Vite, React, TypeScript, Supabase JS, PWA (installierbar, „Neue Version verfügbar“-Hinweis).
Die Schrift Figtree wird lokal ausgeliefert, nicht von Google geladen.
