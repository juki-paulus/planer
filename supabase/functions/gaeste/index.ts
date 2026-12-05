// Server-Funktion „gaeste“: Gast-Zugang für Gemeinden mit festem Code
//
//   anmelden   (ohne Anmeldung) Code prüfen → einmaliger Anmelde-Schlüssel für das Konto der Gemeinde
//   anlegen    neue Gemeinde mit Code anlegen, optional gleich zu einer Veranstaltung einladen
//              (Leitung oder wer eine Veranstaltung leitet – wie in den Rechte-Regeln)
//   neuer_code neuen Code erzeugen (nur Leitung); wer mit dem alten Code angemeldet ist, fliegt raus
//
// Hinter jeder Gemeinde steht ein eigenes Anmelde-Konto mit einer Platzhalter-Adresse
// (gemeinde-<id>@gaeste.juki-planer.invalid). An diese Adresse geht nie eine Mail.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { einzeilig, MailFehler, mailSenden } from '../_shared/postausgang.ts'

const URL = Deno.env.get('SUPABASE_URL')!

function schluessel(neu: string, alt: string): string {
  try {
    const alle = JSON.parse(Deno.env.get(neu) ?? '{}') as Record<string, string>
    const name = alle.default ? 'default' : Object.keys(alle)[0]
    if (name && alle[name]) return alle[name]
  } catch { /* kein gültiges JSON → alter Schlüssel */ }
  return Deno.env.get(alt) ?? ''
}
const GEHEIM = schluessel('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY')
const OEFFENTLICH = schluessel('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY')

const nurApikey: typeof fetch = (eingabe, init = {}) => {
  const kopf = new Headers(init.headers)
  if (kopf.get('Authorization') === `Bearer ${GEHEIM}`) kopf.delete('Authorization')
  return fetch(eingabe, { ...init, headers: kopf })
}

const ERLAUBT = [
  'https://juki-paulus.github.io',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
]

// Ohne 0/O und 1/I, damit man den Code gut abtippen kann. 32 Zeichen → 12 Stellen = 60 Bit Zufall.
const ZEICHEN = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

class Hinweis extends Error {
  constructor(public status: number, message: string) { super(message) }
}

function corsKopf(req: Request): Record<string, string> {
  const herkunft = req.headers.get('Origin') ?? ''
  return {
    'Access-Control-Allow-Origin': ERLAUBT.includes(herkunft) ? herkunft : ERLAUBT[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  }
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

function neuerCode(): string {
  const zufall = crypto.getRandomValues(new Uint8Array(12))
  return Array.from(zufall, (b) => ZEICHEN[b % 32]).join('')
}

/** „juki-7kq2 m9xa-p4td“ → „7KQ2M9XAP4TD“ */
function codeNormal(eingabe: unknown): string {
  const s = (typeof eingabe === 'string' ? eingabe : '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  return s.startsWith('JUKI') && s.length === 16 ? s.slice(4) : s
}

const anzeige = (c: string) => `JUKI-${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8, 12)}`
const kontoAdresse = (gemeindeId: string) => `gemeinde-${gemeindeId}@gaeste.juki-planer.invalid`
const APP_STANDARD = 'https://juki-paulus.github.io/planer/'
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

async function codeSpeichern(admin: SupabaseClient, gemeindeId: string): Promise<string> {
  for (let i = 0; i < 5; i++) {
    const code = neuerCode()
    const { error } = await admin.from('gemeinde_codes').upsert({ gemeinde_id: gemeindeId, code, erstellt_am: new Date().toISOString() })
    if (!error) return code
    if (error.code !== '23505') {
      console.error('gaeste: Code nicht gespeichert', error)
      break
    }
  }
  throw new Hinweis(500, 'Der Code konnte nicht gespeichert werden.')
}

// ---------------------------------------------------------------------------
// Anmelden mit Code (ohne vorherige Anmeldung)
// ---------------------------------------------------------------------------

async function anmelden(admin: SupabaseClient, b: Record<string, unknown>) {
  const code = codeNormal(b.code)
  const { data: treffer } = code.length === 12
    ? await admin.from('gemeinde_codes').select('gemeinde_id').eq('code', code).maybeSingle()
    : { data: null }
  if (!treffer) {
    await pause(800) // Raten bremsen
    throw new Hinweis(401, 'Dieser Code stimmt nicht. Bitte genau abtippen, z. B. JUKI-7KQ2-M9XA-P4TD.')
  }
  const { data: g } = await admin.from('gemeinden').select('id, name, gesperrt, auth_user_id').eq('id', treffer.gemeinde_id).single()
  if (!g) throw new Hinweis(401, 'Dieser Code stimmt nicht.')
  if (g.gesperrt) throw new Hinweis(403, 'Der Zugang deiner Gemeinde ist gerade gesperrt. Bitte melde dich bei der JuKi.')

  const email = kontoAdresse(g.id)
  if (!g.auth_user_id) {
    const neu = await admin.auth.admin.createUser({ email, email_confirm: true, user_metadata: { gast: true, gemeinde: g.name } })
    if (neu.error && !/already|registered|exists/i.test(neu.error.message)) {
      console.error('gaeste: Konto nicht angelegt', neu.error)
      throw new Hinweis(500, 'Der Zugang konnte nicht eingerichtet werden. Bitte später nochmal versuchen.')
    }
  }
  // Einmaliger Anmelde-Schlüssel (es wird keine Mail verschickt); die App löst ihn sofort ein
  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email })
  if (link.error || !link.data.properties?.hashed_token || !link.data.user) {
    console.error('gaeste: Anmelde-Schlüssel nicht erzeugt', link.error)
    throw new Hinweis(500, 'Die Anmeldung klappt gerade nicht. Bitte später nochmal versuchen.')
  }
  if (g.auth_user_id !== link.data.user.id) {
    const { error } = await admin.from('gemeinden').update({ auth_user_id: link.data.user.id }).eq('id', g.id)
    if (error) {
      console.error('gaeste: Konto nicht verknüpft', error)
      throw new Hinweis(500, 'Der Zugang konnte nicht eingerichtet werden.')
    }
  }
  return { token_hash: link.data.properties.hashed_token, gemeinde: g.name }
}

// ---------------------------------------------------------------------------
// Für angemeldete Personen
// ---------------------------------------------------------------------------

type Kontext = { admin: SupabaseClient; nutzer: SupabaseClient; ich: { id: string; ist_leitung: boolean } }

async function anlegen({ admin, nutzer, ich }: Kontext, b: Record<string, unknown>) {
  const name = typeof b.name === 'string' ? b.name.trim().replace(/\s+/g, ' ') : ''
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : ''
  if (email && (!ich.ist_leitung || !EMAIL.test(email) || email.length > 200)) {
    throw new Hinweis(400, ich.ist_leitung ? 'Die Mail-Adresse sieht nicht richtig aus.' : 'Mail-Adressen von Gemeinden trägt nur die Leitung ein.')
  }
  if (!name || name.length > 80) throw new Hinweis(400, 'Bitte den Namen der Gemeinde eintragen (höchstens 80 Zeichen).')
  // Über die eigene Anmeldung, damit die Rechte-Regeln greifen (Leitung oder Veranstaltungsleitung)
  const { data: g, error } = await nutzer.from('gemeinden').insert({ name }).select('id').single()
  if (error || !g) {
    if (error?.code === '23505') throw new Hinweis(409, 'Diese Gemeinde gibt es schon. Wähle sie oben aus.')
    if (error?.code === '42501') throw new Hinweis(403, 'Gemeinden anlegen dürfen die Leitung und wer eine Veranstaltung leitet.')
    console.error('gaeste: Gemeinde nicht angelegt', error)
    throw new Hinweis(500, 'Die Gemeinde konnte nicht angelegt werden.')
  }
  const code = await codeSpeichern(admin, g.id)
  let eingeladen = false
  if (typeof b.veranstaltung_id === 'string') {
    const e = await nutzer.from('veranstaltung_gemeinden').insert({ veranstaltung_id: b.veranstaltung_id, gemeinde_id: g.id })
    if (e.error) console.error('gaeste: Einladen fehlgeschlagen', e.error)
    eingeladen = !e.error
  }
  // Mit Mail-Adresse (nur Leitung): gleich die Willkommens-Mail schicken. Scheitert die Mail, ist die Gemeinde trotzdem angelegt.
  let mail_an: string | null = null
  let mail_fehler: string | null = null
  if (email) {
    const kontakt = await admin.from('gemeinde_kontakte').upsert({ gemeinde_id: g.id, email, geaendert_am: new Date().toISOString() })
    if (kontakt.error) mail_fehler = 'Die Mail-Adresse konnte nicht gespeichert werden.'
    else {
      try {
        mail_an = await willkommenSenden(admin, g.id)
      } catch (e) {
        mail_fehler = e instanceof Hinweis ? e.message : 'Die Willkommens-Mail konnte nicht verschickt werden.'
      }
    }
  }
  return { gemeinde_id: g.id, code: anzeige(code), eingeladen, mail_an, mail_fehler }
}

// ---------------------------------------------------------------------------
// Willkommens-Mail an die Gemeinde (Owner, 05.12.2026): Code, Link, kurze Anleitung + PDF mit Bildern
// ---------------------------------------------------------------------------

const datumLang = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Berlin' })

/** Anleitung als PDF von der App-Adresse holen; klappt das nicht, steht der Link in der Mail */
async function anleitungPdf(app: string): Promise<Uint8Array | null> {
  try {
    const r = await fetch(`${app}anleitung-gemeinden.pdf`, { signal: AbortSignal.timeout(8000) })
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('pdf')) return null
    return new Uint8Array(await r.arrayBuffer())
  } catch {
    return null
  }
}

async function willkommenSenden(admin: SupabaseClient, gemeindeId: string): Promise<string> {
  const { data: g } = await admin.from('gemeinden').select('id, name, gesperrt').eq('id', gemeindeId).maybeSingle()
  if (!g) throw new Hinweis(404, 'Diese Gemeinde gibt es nicht (mehr).')
  if (g.gesperrt) throw new Hinweis(409, `${g.name} ist gesperrt. Erst freigeben, dann die Mail schicken.`)
  const { data: k } = await admin.from('gemeinde_kontakte').select('email').eq('gemeinde_id', g.id).maybeSingle()
  if (!k?.email) throw new Hinweis(409, `Für ${g.name} ist keine Mail-Adresse eingetragen.`)
  const { data: c } = await admin.from('gemeinde_codes').select('code').eq('gemeinde_id', g.id).maybeSingle()
  const code = anzeige(c?.code ?? (await codeSpeichern(admin, g.id)))
  const heute = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' })
  const { data: ev } = await admin
    .from('veranstaltung_gemeinden')
    .select('veranstaltungen!inner(titel, datum)')
    .eq('gemeinde_id', g.id)
    .gte('veranstaltungen.datum', heute)
  const veranstaltungen = (ev ?? [])
    .map((x) => (Array.isArray(x.veranstaltungen) ? x.veranstaltungen[0] : x.veranstaltungen) as { titel: string; datum: string })
    .sort((a, b) => a.datum.localeCompare(b.datum))
  const { data: a } = await admin.from('app_schluessel').select('wert').eq('name', 'app_url').maybeSingle()
  const app = (a?.wert ?? APP_STANDARD).replace(/\/?$/, '/')
  const pdf = await anleitungPdf(app)
  const name = einzeilig(g.name)

  const text =
    `Hallo ${name},\n\n` +
    `schön, dass ihr dabei seid! Gemeinsam mit euch planen wir im JuKi Planer der Jugendkirche JuKi Paulus: ` +
    `Zeitplan, Proben, Aufgaben und Dateien an einem Ort.\n\n` +
    (veranstaltungen.length
      ? `Ihr seid eingeladen zu:\n${veranstaltungen.map((v) => `– ${einzeilig(v.titel)} (${datumLang(v.datum)})`).join('\n')}\n\n`
      : '') +
    `EUER ZUGANG\n` +
    `App: ${app}\n` +
    `Zugangscode: ${code}\n\n` +
    `SO GEHT'S\n` +
    `1. Den Link in Safari (iPhone) oder Chrome (Android) öffnen.\n` +
    `2. Auf den Home-Bildschirm legen: iPhone: unten „Teilen“ → „Zum Home-Bildschirm“. Android: oben rechts ⋮ → „App installieren“.\n` +
    `3. Die App vom Home-Bildschirm öffnen, „Gast einer Gemeinde? Mit Zugangscode anmelden“ antippen und den Code eingeben.\n` +
    `4. Auf eurer Startseite „Nachrichten einschalten“ – dann kommen neue Kommentare auch aufs Handy.\n\n` +
    (pdf ? `Die ausführliche Anleitung mit Bildern hängt als PDF an.\n` : `Die ausführliche Anleitung mit Bildern: ${app}anleitung-gemeinden.pdf\n`) +
    `Der Code gilt für eure ganze Gemeinde. Bitte gebt ihn nur innerhalb eurer Gemeinde weiter.\n\n` +
    `Fragen? Antwortet einfach auf diese Mail.`
  try {
    await mailSenden({
      an: k.email,
      betreff: `Willkommen im JuKi Planer – euer Zugang für ${name}`,
      text,
      anhang: pdf ? { name: 'JuKi-Planer-Anleitung-fuer-Gemeinden.pdf', inhalt: pdf, typ: 'application/pdf' } : null,
    })
  } catch (e) {
    if (e instanceof MailFehler) throw new Hinweis(e.status, e.message)
    throw e
  }
  return k.email
}

async function willkommen({ admin, ich }: Kontext, b: Record<string, unknown>) {
  if (!ich.ist_leitung) throw new Hinweis(403, 'Die Willkommens-Mail schickt nur die Leitung.')
  if (typeof b.gemeinde_id !== 'string') throw new Hinweis(400, 'Gemeinde fehlt.')
  const an = await willkommenSenden(admin, b.gemeinde_id)
  return { meldung: `Willkommens-Mail mit Code und Anleitung ist an ${an} raus.` }
}

async function neuerCodeAktion({ admin, ich }: Kontext, b: Record<string, unknown>) {
  if (!ich.ist_leitung) throw new Hinweis(403, 'Einen neuen Code erzeugt nur die Leitung.')
  if (typeof b.gemeinde_id !== 'string') throw new Hinweis(400, 'Gemeinde fehlt.')
  const { data: g } = await admin.from('gemeinden').select('id, name, auth_user_id').eq('id', b.gemeinde_id).maybeSingle()
  if (!g) throw new Hinweis(404, 'Diese Gemeinde gibt es nicht (mehr).')
  const code = await codeSpeichern(admin, g.id)
  // Altes Konto löschen: Wer mit dem alten Code angemeldet ist, ist überall abgemeldet.
  // Beim nächsten Anmelden mit dem neuen Code entsteht ein neues Konto.
  if (g.auth_user_id) {
    const weg = await admin.auth.admin.deleteUser(g.auth_user_id)
    if (weg.error) console.error('gaeste: altes Konto nicht gelöscht', weg.error)
  }
  return { code: anzeige(code), meldung: `Neuer Code für ${g.name}. Der alte gilt nicht mehr.` }
}

// ---------------------------------------------------------------------------
// Einstieg
// ---------------------------------------------------------------------------

Deno.serve(async (req) => {
  const cors = corsKopf(req)
  const antwort = (code: number, body: Record<string, unknown>) =>
    new Response(JSON.stringify(body), { status: code, headers: { ...cors, 'Content-Type': 'application/json' } })

  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return antwort(405, { fehler: 'Nur POST.' })

  try {
    const admin = createClient(URL, GEHEIM, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: nurApikey },
    })
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>

    if (body.aktion === 'anmelden') return antwort(200, { ok: true, ...(await anmelden(admin, body)) })

    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    if (!jwt || jwt === OEFFENTLICH) throw new Hinweis(401, 'Bitte melde dich an.')
    const { data: wer, error: werFehler } = await admin.auth.getUser(jwt)
    if (werFehler || !wer.user) throw new Hinweis(401, 'Bitte melde dich neu an.')
    const nutzer = createClient(URL, OEFFENTLICH, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: ich } = await nutzer
      .from('personen')
      .select('id, ist_leitung, entfernt_am')
      .eq('auth_user_id', wer.user.id)
      .maybeSingle()
    if (!ich || ich.entfernt_am) throw new Hinweis(403, 'Das dürfen nur Mitglieder der JuKi.')

    const k: Kontext = { admin, nutzer, ich }
    if (body.aktion === 'anlegen') return antwort(200, { ok: true, ...(await anlegen(k, body)) })
    if (body.aktion === 'neuer_code') return antwort(200, { ok: true, ...(await neuerCodeAktion(k, body)) })
    if (body.aktion === 'willkommen') return antwort(200, { ok: true, ...(await willkommen(k, body)) })
    throw new Hinweis(400, 'Unbekannte Aktion.')
  } catch (e) {
    if (e instanceof Hinweis) return antwort(e.status, { fehler: e.message })
    console.error(e)
    return antwort(500, { fehler: 'Da ist etwas schiefgelaufen. Bitte später nochmal versuchen.' })
  }
})
