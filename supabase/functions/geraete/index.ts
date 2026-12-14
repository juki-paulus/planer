// Server-Funktion „geraete“ (Etappe 3c): Warnmail bei einer neuen Anmeldung und „Das war ich nicht“.
//
//   neu        Aufruf aus der Datenbank (pg_cron, jede Minute, nur wenn es neue Anmeldungen gibt; Ausweis
//              „x-juki-job“). Schickt an die Person eine Mail mit Gerät und Uhrzeit und einem Link
//              „Das war ich nicht“. Keine Mail bei der allerersten Anmeldung einer Person.
//   nicht_ich  Aus der App (Seite /nicht-ich, ohne Anmeldung): Mit dem Schlüssel aus der Mail werden alle
//              Anmeldungen der Person beendet. Der Schlüssel gilt 7 Tage und nur einmal; gespeichert ist nur
//              sein Fingerabdruck (SHA-256).
//
// Verschickt wird wie bei „mails“ über das Postfach der JuKi bei web.de (Secrets SMTP_USER und SMTP_PASS).

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import nodemailer from 'npm:nodemailer@6.9.16'
import { APP_ADRESSE } from '../_shared/app.ts'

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

// Neue Schlüssel (sb_secret_…) dürfen nur im Header „apikey“ stehen
const nurApikey: typeof fetch = (eingabe, init = {}) => {
  const kopf = new Headers(init.headers)
  if (kopf.get('Authorization') === `Bearer ${GEHEIM}`) kopf.delete('Authorization')
  return fetch(eingabe, { ...init, headers: kopf })
}

const SMTP = {
  host: Deno.env.get('SMTP_HOST') || 'smtp.web.de',
  port: Number(Deno.env.get('SMTP_PORT') || 465),
  sicher: (Deno.env.get('SMTP_SICHER') || 'ja') !== 'nein',
  user: Deno.env.get('SMTP_USER') ?? '',
  pass: Deno.env.get('SMTP_PASS') ?? '',
  absender: Deno.env.get('SMTP_ABSENDER') || Deno.env.get('SMTP_USER') || '',
}

const ERLAUBT = ['https://juki-paulus.github.io', 'http://localhost:5173', 'http://127.0.0.1:5173']
// Adresse der App für den Link in der Mail: trägt „erinnerungen“ ein, sobald die App sie aufruft
// (Erinnerungen einschalten/testen). Bis dahin die bisherige Adresse.
const APP_STANDARD = APP_ADRESSE

class Hinweis extends Error {
  constructor(public status: number, message: string) { super(message) }
}

/** Vergleich ohne Zeitunterschied (gegen Raten über die Antwortzeit) */
function gleich(a: string, b: string) {
  if (a.length !== b.length) return false
  let x = 0
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return x === 0
}

async function fingerabdruck(s: string) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, '0')).join('')
}

function zufallsSchluessel() {
  const b = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** „iPhone · Safari“, „Android · Chrome“, „JuKi-App auf dem iPhone“ … (gleiche Regeln wie in der App) */
export function geraetName(ua: string | null | undefined): string {
  const u = ua ?? ''
  if (!u) return 'Unbekanntes Gerät'
  const system = /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android' : /Windows/.test(u) ? 'Windows'
    : /Macintosh|Mac OS X/.test(u) ? 'Mac' : /Linux/.test(u) ? 'Linux' : ''
  // Eingebauter Browser einer anderen App (Mail-App, Google-App, Instagram …)
  if (/; wv\)|FBAN|FBAV|Instagram|GSA\/|Line\//.test(u)) return `${system || 'Handy'} · in einer anderen App`
  // Auf iPhone/iPad fehlt „Safari“, wenn die App vom Home-Bildschirm aus läuft
  if ((system === 'iPhone' || system === 'iPad') && !/Safari|CriOS|FxiOS|EdgiOS/.test(u)) return `JuKi-App auf dem ${system}`
  const browser = /EdgiOS|Edg\//.test(u) ? 'Edge' : /SamsungBrowser/.test(u) ? 'Samsung Internet' : /OPR\/|Opera/.test(u) ? 'Opera'
    : /FxiOS|Firefox\//.test(u) ? 'Firefox' : /CriOS|Chrome\//.test(u) ? 'Chrome' : /Safari\//.test(u) ? 'Safari' : ''
  return [system, browser].filter(Boolean).join(' · ') || 'Unbekanntes Gerät'
}

const zeitText = (iso: string) =>
  new Date(iso).toLocaleString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' })

/** Adresse des Mailservers selbst nachschlagen (nodemailer-Namensauflösung klappt in Supabase-Funktionen nicht) */
async function serverAdresse(host: string): Promise<string> {
  if (/^[\d.]+$/.test(host) || host.includes(':')) return host
  try {
    const ip = (await Deno.resolveDns(host, 'A'))[0]
    if (ip) return ip
  } catch (e) {
    console.warn('geraete: Namensauflösung fehlgeschlagen', (e as Error).message)
  }
  return host
}

let transport: ReturnType<typeof nodemailer.createTransport> | null = null
async function postausgang() {
  if (!SMTP.absender || (SMTP.sicher && !SMTP.pass)) throw new Hinweis(503, 'Mailversand nicht eingerichtet.')
  transport ??= nodemailer.createTransport({
    host: await serverAdresse(SMTP.host),
    port: SMTP.port,
    secure: SMTP.sicher,
    tls: { servername: SMTP.host },
    auth: SMTP.user ? { user: SMTP.user, pass: SMTP.pass } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  })
  return transport
}

const einzeilig = (s: string) => s.replace(/[\r\n\t\u0000-\u001f]+/g, ' ').trim()

type Meldung = { sitzung_id: string; user_id: string; email: string | null; name: string | null; geraet: string | null; angemeldet_am: string; erste: boolean }

async function neueAnmeldungen(admin: SupabaseClient) {
  const { data, error } = await admin.rpc('geraete_offene_meldungen')
  if (error) throw error
  const { data: a } = await admin.from('app_schluessel').select('wert').eq('name', 'app_url').maybeSingle()
  const APP = a?.wert || APP_STANDARD
  const erg = { gemeldet: 0, ohneMail: 0, fehler: 0 }
  for (const m of (data ?? []) as Meldung[]) {
    // Allererste Anmeldung (z. B. nach der Einladung) oder keine Adresse: keine Mail
    if (m.erste || !m.email) {
      await admin.rpc('geraete_gemeldet', { p_sitzung: m.sitzung_id, p_token_hash: null })
      erg.ohneMail++
      continue
    }
    const token = zufallsSchluessel()
    const link = `${APP.replace(/\/?$/, '/')}nicht-ich#t=${token}`
    try {
      await (await postausgang()).sendMail({
        from: { name: 'JuKi Planer', address: SMTP.absender },
        to: m.email,
        subject: 'Neue Anmeldung im JuKi Planer',
        text:
          `Hallo${m.name ? ` ${einzeilig(m.name)}` : ''},\n\n` +
          `gerade hat sich jemand mit deiner Adresse im JuKi Planer angemeldet:\n\n` +
          `Gerät: ${geraetName(m.geraet)}\n` +
          `Zeit: ${zeitText(m.angemeldet_am)} Uhr\n\n` +
          `Warst du das? Dann ist alles gut, du musst nichts tun.\n\n` +
          `Warst du das NICHT? Dann öffne diesen Link und tippe dort auf „Alle Geräte abmelden“ (gilt 7 Tage):\n${link}\n\n` +
          `Ändere danach am besten das Passwort deines E-Mail-Postfachs: Wer dort hineinkommt, kann sich Anmelde-Codes schicken lassen.\n\n` +
          `Viele Grüße\nJuKi Planer\n\n--\nDiese Mail kommt aus dem JuKi Planer der Jugendkirche JuKi Paulus.`,
      })
      await admin.rpc('geraete_gemeldet', { p_sitzung: m.sitzung_id, p_token_hash: await fingerabdruck(token) })
      erg.gemeldet++
    } catch (e) {
      // Nicht als gemeldet markieren: Beim nächsten Durchgang (1 Minute) wird es nochmal versucht
      const info = e as { code?: string; responseCode?: number; message?: string }
      console.error('geraete: Warnmail nicht verschickt', info.code, info.responseCode, info.message)
      erg.fehler++
      if (e instanceof Hinweis) break // Mailversand nicht eingerichtet: Rest auch nicht
    }
  }
  return erg
}

if (import.meta.main) {
  Deno.serve(async (req) => {
    const herkunft = req.headers.get('Origin') ?? ''
    const cors = {
      'Access-Control-Allow-Origin': ERLAUBT.includes(herkunft) ? herkunft : ERLAUBT[0],
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      Vary: 'Origin',
    }
    const antwort = (status: number, body: Record<string, unknown>) =>
      new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
    if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
    if (req.method !== 'POST') return antwort(405, { fehler: 'Nur POST.' })

    try {
      const admin = createClient(URL, GEHEIM, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: nurApikey } })
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>

      if (body.aktion === 'neu') {
        const token = req.headers.get('x-juki-job') ?? ''
        const { data } = await admin.from('app_schluessel').select('wert').eq('name', 'job_token').maybeSingle()
        const ausDb = !!token && !!data?.wert && gleich(token, data.wert)
        if (!ausDb && !gleich(req.headers.get('apikey') ?? '', GEHEIM)) throw new Hinweis(401, 'Nicht erlaubt.')
        const erg = await neueAnmeldungen(admin)
        if (erg.gemeldet || erg.fehler) console.log('geraete: neue Anmeldungen', JSON.stringify(erg))
        return antwort(200, { ok: true, ...erg })
      }

      if (body.aktion === 'nicht_ich') {
        const t = typeof body.token === 'string' ? body.token.trim() : ''
        if (!/^[A-Za-z0-9_-]{40,60}$/.test(t)) throw new Hinweis(400, 'Der Link ist unvollständig. Bitte den ganzen Link aus der Mail öffnen.')
        const { data: wer, error } = await admin.rpc('geraete_nicht_ich', { p_token_hash: await fingerabdruck(t) })
        if (error) throw error
        if (!wer) {
          await new Promise((r) => setTimeout(r, 800)) // Raten bremsen
          throw new Hinweis(410, 'Dieser Link gilt nicht (mehr): Er ist älter als 7 Tage oder wurde schon benutzt.')
        }
        console.log('geraete: „Das war ich nicht“ – alle Anmeldungen beendet')
        return antwort(200, { ok: true })
      }

      throw new Hinweis(400, 'Unbekannte Aktion.')
    } catch (e) {
      if (e instanceof Hinweis) return antwort(e.status, { fehler: e.message })
      console.error('geraete: Fehler', e)
      return antwort(500, { fehler: 'Da ist etwas schiefgegangen. Bitte später nochmal versuchen.' })
    }
  })
}
