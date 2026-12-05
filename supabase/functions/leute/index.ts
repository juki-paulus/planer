// Server-Funktion „leute“ (Etappe 3a): Leute einladen, Einladung erneut senden oder zurückziehen,
// Leute entfernen. Nur für die Leitung.
//
// Warum auf dem Server? Anmelde-Konten anlegen, löschen und sperren geht nur mit dem geheimen
// Schlüssel. Der liegt nur hier bei Supabase, nie in der App und nie im Repository.
//
// Aufruf aus der App: supabase.functions.invoke('leute', { body: { aktion: 'einladen', … } })

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

// ---------------------------------------------------------------------------
// Einstellungen (setzt Supabase automatisch)
// ---------------------------------------------------------------------------

const URL = Deno.env.get('SUPABASE_URL')!

// Neue Projekte: JSON mit benannten Schlüsseln, z. B. {"default":"sb_secret_…"}.
// Ältere Projekte: nur der alte Schlüssel (JWT). Wir nehmen „default“, sonst den ersten, sonst den alten.
function schluessel(neu: string, alt: string): { wert: string; quelle: string } {
  try {
    const alle = JSON.parse(Deno.env.get(neu) ?? '{}') as Record<string, string>
    const name = alle.default ? 'default' : Object.keys(alle)[0]
    if (name && alle[name]) return { wert: alle[name], quelle: `${neu}.${name}` }
  } catch { /* kein gültiges JSON → alter Schlüssel */ }
  return { wert: Deno.env.get(alt) ?? '', quelle: alt }
}
const geheim = schluessel('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY')
const oeffentlich = schluessel('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY')
const GEHEIM = geheim.wert
const OEFFENTLICH = oeffentlich.wert

// Neue Schlüssel (sb_secret_…) sind keine JWTs und dürfen nur im Header „apikey“ stehen.
// Manche Versionen von supabase-js schicken sie zusätzlich als „Authorization: Bearer …“ –
// das lehnt Supabase ab. Darum entfernen wir genau diesen Header vor jeder Anfrage.
const nurApikey: typeof fetch = (eingabe, init = {}) => {
  const kopf = new Headers(init.headers)
  if (kopf.get('Authorization') === `Bearer ${GEHEIM}`) kopf.delete('Authorization')
  return fetch(eingabe, { ...init, headers: kopf })
}

// Nur Art und Herkunft protokollieren, nie den Schlüssel selbst
const art = (k: string) => (!k ? 'leer' : k.startsWith('sb_secret_') ? 'sb_secret' : k.startsWith('sb_publishable_') ? 'sb_publishable' : k.startsWith('eyJ') ? 'JWT' : 'unbekannt')
console.log(`leute: geheimer Schlüssel aus ${geheim.quelle} (${art(GEHEIM)}), öffentlicher aus ${oeffentlich.quelle} (${art(OEFFENTLICH)})`)

// Nur von hier aus darf die Funktion aufgerufen werden (App-Adressen)
const ERLAUBT = [
  'https://juki-paulus.github.io',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
]

// Gesperrt = praktisch für immer (100 Jahre)
const FUER_IMMER = '876000h'

// ---------------------------------------------------------------------------
// Hilfen
// ---------------------------------------------------------------------------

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

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

function text(wert: unknown, feld: string, max: number): string {
  const s = typeof wert === 'string' ? wert.trim() : ''
  if (!s || s.length > max) throw new Hinweis(400, `Bitte ${feld} eintragen.`)
  return s
}

/** Fehler aus der Datenbank: eigene deutsche Meldungen (P0001) durchreichen, sonst allgemein. */
function dbFehler(e: { code?: string; message?: string } | null, sonst: string): never {
  if (e?.code === 'P0001' && e.message) throw new Hinweis(409, e.message)
  if (e?.code === '23505') throw new Hinweis(409, 'Diese E-Mail-Adresse ist schon eingetragen.')
  console.error(sonst, e)
  throw new Hinweis(500, sonst)
}

type Person = { id: string; name: string; auth_user_id: string | null; entfernt_am: string | null; email: string | null }

async function ladePerson(admin: SupabaseClient, id: unknown): Promise<Person> {
  if (typeof id !== 'string') throw new Hinweis(400, 'Person fehlt.')
  const { data, error } = await admin
    .from('personen')
    .select('id, name, auth_user_id, entfernt_am, personen_emails(email)')
    .eq('id', id)
    .maybeSingle()
  if (error) dbFehler(error, 'Person konnte nicht geladen werden.')
  if (!data) throw new Hinweis(404, 'Diese Person gibt es nicht (mehr).')
  const mail = (data.personen_emails as { email: string } | { email: string }[] | null)
  const email = Array.isArray(mail) ? mail[0]?.email ?? null : mail?.email ?? null
  return { id: data.id, name: data.name, auth_user_id: data.auth_user_id, entfernt_am: data.entfernt_am, email }
}

async function schonAngemeldet(admin: SupabaseClient, authId: string | null): Promise<boolean> {
  if (!authId) return false
  const { data } = await admin.auth.admin.getUserById(authId)
  return !!data.user?.last_sign_in_at
}

/** Konto anlegen, Einladungsmail schicken (Vorlage „Einladung“), Konto gleich bestätigen. */
async function kontoEinladen(admin: SupabaseClient, email: string, name: string): Promise<string> {
  let { data, error } = await admin.auth.admin.inviteUserByEmail(email, { data: { name } })
  if (error && /already|registered|exists/i.test(error.message)) {
    // Ein altes Konto ohne Person (z. B. nach einem Abbruch) blockiert die Adresse: aufräumen und nochmal
    const verwaist = await findeKonto(admin, email)
    if (verwaist) {
      const { count } = await admin.from('personen').select('id', { count: 'exact', head: true }).eq('auth_user_id', verwaist)
      if (!count) {
        await admin.auth.admin.deleteUser(verwaist)
        ;({ data, error } = await admin.auth.admin.inviteUserByEmail(email, { data: { name } }))
      }
    }
  }
  if (error || !data.user) {
    console.error('Einladung fehlgeschlagen', error)
    if (error?.status === 429) throw new Hinweis(429, 'Gerade wurden zu viele Mails verschickt. Bitte in ein paar Minuten nochmal.')
    throw new Hinweis(502, 'Die Einladungsmail konnte nicht verschickt werden. Ist der Mailversand in Supabase eingerichtet?')
  }
  // Bestätigen, damit die Anmeldung per Code sofort klappt (Selbst-Registrierung bleibt aus)
  const best = await admin.auth.admin.updateUserById(data.user.id, { email_confirm: true })
  if (best.error) {
    await admin.auth.admin.deleteUser(data.user.id)
    console.error('Bestätigen fehlgeschlagen', best.error)
    throw new Hinweis(500, 'Das Konto konnte nicht angelegt werden.')
  }
  return data.user.id
}

async function findeKonto(admin: SupabaseClient, email: string): Promise<string | null> {
  for (let page = 1; page <= 10; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 100 })
    if (error || !data.users.length) return null
    const u = data.users.find((x) => x.email?.toLowerCase() === email)
    if (u) return u.id
  }
  return null
}

// ---------------------------------------------------------------------------
// Aktionen
// ---------------------------------------------------------------------------

type Kontext = { admin: SupabaseClient; nutzer: SupabaseClient; ichId: string; ichTechnik: boolean }

async function einladen({ admin, ichId, ichTechnik }: Kontext, b: Record<string, unknown>) {
  // Technik-Rolle vergibt nur, wer selbst Leitung + Technik ist (Owner, 03.12.2026)
  if (b.ist_technik === true && !ichTechnik) throw new Hinweis(403, 'Die Technik-Rolle vergibt nur, wer Leitung und Technik ist.')
  const name = text(b.name, 'einen Namen', 60)
  const email = text(b.email, 'eine E-Mail-Adresse', 200).toLowerCase()
  if (!EMAIL.test(email)) throw new Hinweis(400, 'Die E-Mail-Adresse sieht nicht richtig aus.')

  const { data: vorhanden } = await admin.from('personen_emails').select('person_id').eq('email', email).maybeSingle()
  if (vorhanden) {
    const alt = await ladePerson(admin, vorhanden.person_id)
    if (!alt.entfernt_am) {
      throw new Hinweis(409, `Diese E-Mail-Adresse gehört schon zu ${alt.name}. Für ein neues Handy reicht es, sich dort mit der Adresse anzumelden.`)
    }
    return await wiederAufnehmen(admin, ichId, alt, name, email, b)
  }

  const authId = await kontoEinladen(admin, email, name)
  const { data: person, error } = await admin
    .from('personen')
    .insert({ name, ist_leitung: b.ist_leitung === true, ist_technik: b.ist_technik === true, auth_user_id: authId, eingeladen_von: ichId })
    .select('id')
    .single()
  if (error || !person) {
    await admin.auth.admin.deleteUser(authId)
    dbFehler(error, 'Die Person konnte nicht angelegt werden.')
  }
  const mail = await admin.from('personen_emails').insert({ person_id: person.id, email })
  if (mail.error) {
    await admin.from('personen').delete().eq('id', person.id)
    await admin.auth.admin.deleteUser(authId)
    dbFehler(mail.error, 'Die E-Mail-Adresse konnte nicht gespeichert werden.')
  }
  return { person_id: person.id, meldung: `${name} ist eingeladen und bekommt gleich eine Mail.` }
}

/**
 * Entfernte Person wieder aufnehmen (Owner, 05.12.2026): Person, Verlauf und Kommentare bleiben erhalten.
 * Das gesperrte alte Konto wird gelöscht (alte Geräte sind damit sicher abgemeldet) und ein neues Konto
 * mit Einladungsmail angelegt – wie bei „Erneut senden“.
 */
async function wiederAufnehmen(admin: SupabaseClient, ichId: string, alt: Person, name: string, email: string, b: Record<string, unknown>) {
  if (alt.auth_user_id) await admin.auth.admin.deleteUser(alt.auth_user_id)
  const authId = await kontoEinladen(admin, email, name)
  const { error } = await admin
    .from('personen')
    .update({
      name,
      ist_leitung: b.ist_leitung === true,
      ist_technik: b.ist_technik === true,
      entfernt_am: null,
      auth_user_id: authId,
      eingeladen_von: ichId,
      eingeladen_am: new Date().toISOString(),
    })
    .eq('id', alt.id)
  if (error) {
    await admin.auth.admin.deleteUser(authId)
    dbFehler(error, 'Die Person konnte nicht wieder aufgenommen werden.')
  }
  return { person_id: alt.id, meldung: `${name} ist wieder dabei und bekommt gleich eine Einladungsmail.` }
}

async function erneutSenden({ admin }: Kontext, b: Record<string, unknown>) {
  const p = await ladePerson(admin, b.person_id)
  if (p.entfernt_am) throw new Hinweis(409, `${p.name} wurde entfernt.`)
  if (!p.email) throw new Hinweis(409, `Für ${p.name} ist keine E-Mail-Adresse eingetragen.`)
  if (await schonAngemeldet(admin, p.auth_user_id)) throw new Hinweis(409, `${p.name} hat sich schon angemeldet.`)
  // Supabase kann an ein bestehendes Konto keine zweite Einladung schicken: altes Konto weg, neues an
  if (p.auth_user_id) await admin.auth.admin.deleteUser(p.auth_user_id)
  const authId = await kontoEinladen(admin, p.email.toLowerCase(), p.name)
  const { error } = await admin.from('personen').update({ auth_user_id: authId }).eq('id', p.id)
  if (error) dbFehler(error, 'Die Einladung konnte nicht gespeichert werden.')
  return { meldung: `Einladung an ${p.name} ist nochmal raus.` }
}

async function zurueckziehen({ admin }: Kontext, b: Record<string, unknown>) {
  const p = await ladePerson(admin, b.person_id)
  if (await schonAngemeldet(admin, p.auth_user_id)) {
    throw new Hinweis(409, `${p.name} hat sich schon angemeldet. Statt zurückziehen bitte „Entfernen“ wählen.`)
  }
  const { error } = await admin.from('personen').delete().eq('id', p.id)
  if (error) dbFehler(error, 'Die Einladung konnte nicht zurückgezogen werden.')
  if (p.auth_user_id) await admin.auth.admin.deleteUser(p.auth_user_id)
  return { meldung: `Einladung an ${p.name} ist zurückgezogen.` }
}

async function entfernen({ admin, nutzer }: Kontext, b: Record<string, unknown>) {
  const p = await ladePerson(admin, b.person_id)
  if (p.entfernt_am) return { meldung: `${p.name} ist schon entfernt.` }
  // Über die Verbindung der Leitung, damit alle Regeln greifen (z. B. „nicht sich selbst“,
  // „mindestens eine Leitung“, offene Aufgaben werden frei)
  const { data, error } = await nutzer.from('personen').update({ entfernt_am: new Date().toISOString() }).eq('id', p.id).select('id')
  if (error) dbFehler(error, 'Die Person konnte nicht entfernt werden.')
  if (!data?.length) throw new Hinweis(403, 'Das darf nur die Leitung.')
  // Konto sperren: keine neuen Codes, keine Verlängerung der Anmeldung auf allen Geräten
  if (p.auth_user_id) {
    const { error: e } = await admin.auth.admin.updateUserById(p.auth_user_id, { ban_duration: FUER_IMMER })
    if (e) console.error('Sperren fehlgeschlagen', e)
  }
  return { meldung: `${p.name} wurde entfernt. Offene Aufgaben sind wieder frei.` }
}

async function aendern({ admin, nutzer }: Kontext, b: Record<string, unknown>) {
  const p = await ladePerson(admin, b.person_id)
  if (p.entfernt_am) throw new Hinweis(409, `${p.name} wurde entfernt.`)
  const name = text(b.name, 'einen Namen', 60)
  const email = text(b.email, 'eine E-Mail-Adresse', 200).toLowerCase()
  if (!EMAIL.test(email)) throw new Hinweis(400, 'Die E-Mail-Adresse sieht nicht richtig aus.')

  const alteMail = p.email?.toLowerCase() ?? null
  if (email !== alteMail) {
    const { count } = await admin.from('personen_emails').select('person_id', { count: 'exact', head: true }).eq('email', email).neq('person_id', p.id)
    if (count) throw new Hinweis(409, 'Diese E-Mail-Adresse ist schon bei jemand anderem eingetragen.')
    // Erst in der Datenbank, dann beim Anmelde-Konto; klappt das Konto nicht, alte Adresse zurück
    const neu = await admin.from('personen_emails').upsert({ person_id: p.id, email })
    if (neu.error) dbFehler(neu.error, 'Die E-Mail-Adresse konnte nicht gespeichert werden.')
    if (p.auth_user_id) {
      const { error } = await admin.auth.admin.updateUserById(p.auth_user_id, { email, email_confirm: true })
      if (error) {
        if (alteMail) await admin.from('personen_emails').update({ email: alteMail }).eq('person_id', p.id)
        console.error('leute: E-Mail im Anmelde-Konto nicht geändert', error)
        throw new Hinweis(/already|registered|exists/i.test(error.message) ? 409 : 500,
          /already|registered|exists/i.test(error.message)
            ? 'Mit dieser Adresse gibt es schon ein Anmelde-Konto.'
            : 'Die E-Mail-Adresse konnte nicht geändert werden.')
      }
    }
  }
  if (name !== p.name) {
    // Über die Verbindung der Leitung, damit die Rechte-Regeln greifen
    const { error } = await nutzer.from('personen').update({ name }).eq('id', p.id)
    if (error) dbFehler(error, 'Der Name konnte nicht gespeichert werden.')
  }
  return {
    meldung: email !== alteMail ? `Gespeichert. ${name} meldet sich ab jetzt mit ${email} an.` : 'Gespeichert.',
  }
}

const aktionen: Record<string, (k: Kontext, b: Record<string, unknown>) => Promise<Record<string, unknown>>> = {
  einladen,
  aendern,
  erneut_senden: erneutSenden,
  zurueckziehen,
  entfernen,
}

// ---------------------------------------------------------------------------
// Einstieg
// ---------------------------------------------------------------------------

Deno.serve(async (req) => {
  const cors = corsKopf(req)
  const antwort = (status: number, body: Record<string, unknown>) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return antwort(405, { fehler: 'Nur POST.' })

  try {
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    if (!jwt) throw new Hinweis(401, 'Bitte melde dich an.')

    const admin = createClient(URL, GEHEIM, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: nurApikey },
    })
    const { data: wer, error: werFehler } = await admin.auth.getUser(jwt)
    if (werFehler || !wer.user) throw new Hinweis(401, 'Bitte melde dich neu an.')

    const nutzer = createClient(URL, OEFFENTLICH, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    })

    // Wer bin ich? Über die eigene Anmeldung lesen (Rechte-Regeln), unabhängig vom geheimen Schlüssel
    const { data: ich, error: ichFehler } = await nutzer
      .from('personen')
      .select('id, ist_leitung, ist_technik, entfernt_am')
      .eq('auth_user_id', wer.user.id)
      .maybeSingle()
    if (ichFehler) {
      console.error('leute: eigene Person nicht lesbar', ichFehler)
      throw new Hinweis(500, 'Deine Rolle konnte nicht geprüft werden. Bitte später nochmal versuchen.')
    }
    if (!ich || ich.entfernt_am || !ich.ist_leitung) throw new Hinweis(403, 'Das darf nur die Leitung.')

    // Kommt die Funktion mit dem geheimen Schlüssel an die Datenbank? (nötig zum Anlegen von Konten)
    const probe = await admin.from('personen').select('id', { count: 'exact', head: true })
    if (probe.error) {
      console.error(`leute: geheimer Schlüssel (${geheim.quelle}, ${art(GEHEIM)}) wird von der Datenbank abgelehnt (Status ${probe.status})`, probe.error)
      throw new Hinweis(500, 'Die Server-Funktion kommt nicht an die Datenbank (geheimer Schlüssel). Bitte Claude Bescheid geben.')
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const aktion = aktionen[String(body.aktion)]
    if (!aktion) throw new Hinweis(400, 'Unbekannte Aktion.')

    return antwort(200, { ok: true, ...(await aktion({ admin, nutzer, ichId: ich.id, ichTechnik: ich.ist_technik === true }, body)) })
  } catch (e) {
    if (e instanceof Hinweis) return antwort(e.status, { fehler: e.message })
    console.error(e)
    return antwort(500, { fehler: 'Da ist etwas schiefgelaufen. Bitte später nochmal versuchen.' })
  }
})
