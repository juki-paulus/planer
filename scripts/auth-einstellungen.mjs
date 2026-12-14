// Trägt die Anmelde-Einstellungen und die deutschen Mail-Vorlagen automatisch in ein Supabase-Projekt ein.
// Läuft im Ablauf „Datenbank“ nach dem Merge (siehe .github/workflows/datenbank.yml).
//
// Nötig: SUPABASE_ACCESS_TOKEN (GitHub-Secret), PROJEKT (Projekt-Kennung), APP_URL (Adresse der App)
// Das Mail-Passwort (SMTP) wird hier NICHT gesetzt. Das trägt der Owner selbst im Dashboard ein.

import { readFile } from 'node:fs/promises'

const { SUPABASE_ACCESS_TOKEN: token, PROJEKT: projekt, APP_URL: appUrl } = process.env
if (!token || !projekt || !appUrl) {
  console.error('::error::SUPABASE_ACCESS_TOKEN, PROJEKT oder APP_URL fehlt.')
  process.exit(1)
}

const api = `https://api.supabase.com/v1/projects/${projekt}/config/auth`
const kopf = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
// Die App-Adresse wird fest eingesetzt, statt sich auf den Platzhalter {{ .SiteURL }} zu verlassen
// (der blieb im Cloud-Projekt in Einladungsmails leer)
const vorlage = async (name) =>
  (await readFile(new URL(`../supabase/templates/${name}`, import.meta.url), 'utf8')).replaceAll('{{ .SiteURL }}', appUrl)

const jetzt = await fetch(api, { headers: kopf })
if (!jetzt.ok) {
  console.error(`::error::Einstellungen konnten nicht gelesen werden (${jetzt.status}). Darf der Zugangsschlüssel die Auth-Einstellungen ändern?`)
  process.exit(1)
}
const alt = await jetzt.json()

// Grundeinstellungen: nur eingeladene Adressen, Code statt Link, 8 Stellen, 24 Stunden gültig
// (Owner 14.12.2026: nicht alle tippen den Code sofort ein. 86400 s ist das Höchste, was Supabase erlaubt.
// 8 statt 6 Stellen gleicht die längere Gültigkeit aus; Buchstaben kann Supabase nicht.)
const neu = {
  site_url: appUrl,
  uri_allow_list: appUrl,
  disable_signup: true,
  external_email_enabled: true,
  mailer_otp_length: 8,
  mailer_otp_exp: 86400,
  smtp_max_frequency: 60,
}

// Vorlagen lassen sich erst ändern, wenn eigener Mailversand (SMTP) eingetragen ist
if (alt.smtp_host) {
  Object.assign(neu, {
    // Höchstens so viele Mails pro Stunde für das ganze Projekt (Codes + Einladungen). Bei der Vorstellung melden
    // sich viele gleichzeitig an; der Standard (30) reicht dann nicht. Pro Adresse bleibt es bei 1 Code pro Minute.
    rate_limit_email_sent: 100,
    mailer_subjects_magic_link: 'Dein Code für den JuKi Planer: {{ .Token }}',
    mailer_templates_magic_link_content: await vorlage('code.html'),
    mailer_subjects_invite: 'Du bist zum JuKi Planer eingeladen',
    mailer_templates_invite_content: await vorlage('einladung.html'),
  })
} else {
  console.log('::warning::Mailversand (SMTP) ist in Supabase noch nicht eingetragen: Mail-Vorlagen werden beim nächsten Lauf gesetzt. Authentication → Emails → SMTP Settings')
}

const geaendert = Object.keys(neu).filter((k) => alt[k] !== neu[k])
if (!geaendert.length) {
  console.log('Anmelde-Einstellungen sind schon aktuell.')
  process.exit(0)
}

const res = await fetch(api, { method: 'PATCH', headers: kopf, body: JSON.stringify(Object.fromEntries(geaendert.map((k) => [k, neu[k]]))) })
if (!res.ok) {
  // Nur Status und Meldung ausgeben, nie die ganze Antwort (könnte Einstellungen enthalten)
  const fehler = await res.json().catch(() => ({}))
  console.error(`::error::Speichern fehlgeschlagen (${res.status}): ${fehler.message ?? ''}`)
  process.exit(1)
}
console.log(`Eingetragen: ${geaendert.join(', ')}`)
