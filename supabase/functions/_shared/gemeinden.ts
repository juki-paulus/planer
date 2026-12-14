// Gemeinden: Zugangscodes und Mails (Willkommen, Einladung zu einer Veranstaltung).
// Gemeinsam genutzt von den Funktionen „gaeste“ und „erinnerungen“.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { einzeilig, mailEingerichtet, mailSenden } from './postausgang.ts'
import { APP_ADRESSE } from './app.ts'

/** Fehler mit einer Meldung, die man der Person zeigen kann */
export class GemeindeFehler extends Error {
  constructor(public status: number, meldung: string) {
    super(meldung)
  }
}

// Ohne 0/O und 1/I, damit man den Code gut abtippen kann. 32 Zeichen → 12 Stellen = 60 Bit Zufall.
const ZEICHEN = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const APP_STANDARD = APP_ADRESSE

export function neuerCode(): string {
  const zufall = crypto.getRandomValues(new Uint8Array(12))
  return Array.from(zufall, (b) => ZEICHEN[b % 32]).join('')
}

export const anzeige = (c: string) => `JUKI-${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8, 12)}`

export async function codeSpeichern(admin: SupabaseClient, gemeindeId: string): Promise<string> {
  for (let i = 0; i < 5; i++) {
    const code = neuerCode()
    const { error } = await admin.from('gemeinde_codes').upsert({ gemeinde_id: gemeindeId, code, erstellt_am: new Date().toISOString() })
    if (!error) return code
    if (error.code !== '23505') {
      console.error('gemeinden: Code nicht gespeichert', error)
      break
    }
  }
  throw new GemeindeFehler(500, 'Der Code konnte nicht gespeichert werden.')
}

const datumLang = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Berlin' })
const heuteBerlin = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' })

export async function appAdresse(admin: SupabaseClient): Promise<string> {
  const { data } = await admin.from('app_schluessel').select('wert').eq('name', 'app_url').maybeSingle()
  return (data?.wert ?? APP_STANDARD).replace(/\/?$/, '/')
}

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

type Gemeinde = { id: string; name: string; email: string }

async function ladeGemeinde(admin: SupabaseClient, gemeindeId: string): Promise<Gemeinde> {
  const { data: g } = await admin.from('gemeinden').select('id, name, gesperrt').eq('id', gemeindeId).maybeSingle()
  if (!g) throw new GemeindeFehler(404, 'Diese Gemeinde gibt es nicht (mehr).')
  if (g.gesperrt) throw new GemeindeFehler(409, `${g.name} ist gesperrt. Erst freigeben, dann die Mail schicken.`)
  const { data: k } = await admin.from('gemeinde_kontakte').select('email').eq('gemeinde_id', g.id).maybeSingle()
  if (!k?.email) throw new GemeindeFehler(409, `Für ${g.name} ist keine Mail-Adresse eingetragen.`)
  return { id: g.id, name: einzeilig(g.name), email: k.email }
}

/**
 * Willkommens-Mail: Code, App-Link, 4 Schritte, kommende Veranstaltungen, Anleitung als PDF.
 * nurWennNeu: nur schicken, wenn noch keine rausging (für automatische Auslöser) – atomar über
 * gemeinde_kontakte.willkommen_am, damit zwei gleichzeitige Auslöser nicht doppelt schicken.
 * Gibt die Adresse zurück oder null, wenn (bei nurWennNeu) schon eine rausging.
 */
export async function willkommenSenden(admin: SupabaseClient, gemeindeId: string, nurWennNeu = false): Promise<string | null> {
  const g = await ladeGemeinde(admin, gemeindeId)
  if (nurWennNeu) {
    const { data: frei } = await admin
      .from('gemeinde_kontakte')
      .update({ willkommen_am: new Date().toISOString() })
      .eq('gemeinde_id', g.id)
      .is('willkommen_am', null)
      .select('gemeinde_id')
    if (!frei?.length) return null
  }
  try {
    const { data: c } = await admin.from('gemeinde_codes').select('code').eq('gemeinde_id', g.id).maybeSingle()
    const code = anzeige(c?.code ?? (await codeSpeichern(admin, g.id)))
    const { data: ev } = await admin
      .from('veranstaltung_gemeinden')
      .select('veranstaltungen!inner(titel, datum)')
      .eq('gemeinde_id', g.id)
      .gte('veranstaltungen.datum', heuteBerlin())
      .is('veranstaltungen.geloescht_am', null)
    const veranstaltungen = (ev ?? [])
      .map((x) => (Array.isArray(x.veranstaltungen) ? x.veranstaltungen[0] : x.veranstaltungen) as { titel: string; datum: string })
      .sort((a, b) => a.datum.localeCompare(b.datum))
    const app = await appAdresse(admin)
    const pdf = await anleitungPdf(app)
    const text =
      `Hallo ${g.name},\n\n` +
      `schön, dass ihr dabei seid! Gemeinsam mit euch planen wir im JuKi Planer der Jugendkirche JuKi Paulus: ` +
      `Zeitplan, Proben, Aufgaben und Dateien an einem Ort.\n\n` +
      (veranstaltungen.length
        ? `Ihr seid eingeladen zu:\n${veranstaltungen.map((v) => `– ${einzeilig(v.titel)} (${datumLang(v.datum)})`).join('\n')}\n\n`
        : '') +
      `EUER ZUGANG\n` +
      `App: ${app}\n` +
      `Zugangscode: ${code}\n\n` +
      `SO GEHT'S\n` +
      `1. Den Link in Safari (iPhone) oder Chrome (Android) öffnen. Auf Samsung-Handys bitte Chrome nehmen, nicht den Samsung-Browser – dort klappen die Nachrichten oft nicht.\n` +
      `2. Auf den Home-Bildschirm legen: iPhone: unten „Teilen“ → „Zum Home-Bildschirm“. Android: oben rechts ⋮ → „App installieren“.\n` +
      `3. Die App vom Home-Bildschirm öffnen, „Gast einer Gemeinde? Mit Zugangscode anmelden“ antippen und den Code eingeben.\n` +
      `4. Auf eurer Startseite „Nachrichten einschalten“ – dann kommen neue Kommentare und Rückfragen auch aufs Handy.\n\n` +
      `Ihr braucht Technik oder helfende Hände von der JuKi? Auf eurer Startseite unten „+ Anfrage stellen“. Rückfragen dazu beantwortet ihr direkt in der App.\n\n` +
      (pdf ? `Die ausführliche Anleitung mit Bildern hängt als PDF an.\n` : `Die ausführliche Anleitung mit Bildern: ${app}anleitung-gemeinden.pdf\n`) +
      `Der Code gilt für eure ganze Gemeinde. Bitte gebt ihn nur innerhalb eurer Gemeinde weiter.\n\n` +
      `Fragen? Antwortet einfach auf diese Mail.`
    await mailSenden({
      an: g.email,
      betreff: `Willkommen im JuKi Planer – euer Zugang für ${g.name}`,
      text,
      anhang: pdf ? { name: 'JuKi-Planer-Anleitung-fuer-Gemeinden.pdf', inhalt: pdf, typ: 'application/pdf' } : null,
    })
    if (!nurWennNeu) await admin.from('gemeinde_kontakte').update({ willkommen_am: new Date().toISOString() }).eq('gemeinde_id', g.id)
    return g.email
  } catch (e) {
    // Automatischer Versand gescheitert: Vermerk zurücknehmen, damit es beim nächsten Mal klappt
    if (nurWennNeu) await admin.from('gemeinde_kontakte').update({ willkommen_am: null }).eq('gemeinde_id', g.id)
    throw e
  }
}

/**
 * Neue Einladung zu einer Veranstaltung (ausgelöst von der Datenbank).
 * • keine Mail-Adresse, gesperrt oder Veranstaltung vorbei → nichts (Ergebnis sagt warum)
 * • noch keine Willkommens-Mail → stattdessen die Willkommens-Mail (enthält die Veranstaltung)
 * • Willkommens-Mail gerade erst raus (< 10 Min.) → nichts, sie nennt die Veranstaltung schon
 * • sonst → kurze Einladungs-Mail mit Link direkt zur Veranstaltung
 */
export async function einladungSenden(admin: SupabaseClient, gemeindeId: string, veranstaltungId: string): Promise<string> {
  if (!mailEingerichtet()) return 'Mailversand nicht eingerichtet'
  let g: Gemeinde
  try {
    g = await ladeGemeinde(admin, gemeindeId)
  } catch (e) {
    return e instanceof GemeindeFehler ? e.message : 'Gemeinde nicht gefunden'
  }
  const { data: v } = await admin
    .from('veranstaltungen')
    .select('id, titel, datum, ort, personen!veranstaltungen_leitung_id_fkey(name)')
    .eq('id', veranstaltungId)
    .is('geloescht_am', null)
    .maybeSingle()
  if (!v) return 'Veranstaltung nicht gefunden'
  if (v.datum < heuteBerlin()) return 'Veranstaltung ist vorbei'
  // Noch eingeladen? (Ein schnelles Ausladen soll keine Mail auslösen)
  const { count } = await admin
    .from('veranstaltung_gemeinden')
    .select('gemeinde_id', { count: 'exact', head: true })
    .eq('gemeinde_id', g.id)
    .eq('veranstaltung_id', v.id)
  if (!count) return 'nicht mehr eingeladen'

  // Anfrage dieser Gemeinde (selbst in der App gestellt oder von der JuKi für sie eingetragen):
  // statt „ihr seid dabei“ eine Eingangsbestätigung
  const [{ data: va }, { data: ta }] = await Promise.all([
    admin.from('veranstaltungen').select('anfrage_gemeinde, erstellt_von').eq('id', v.id).maybeSingle(),
    admin.from('technik_anfragen').select('angefragt_von_gemeinde').eq('veranstaltung_id', v.id).maybeSingle(),
  ])
  if ((va?.anfrage_gemeinde ?? ta?.angefragt_von_gemeinde) === g.id) {
    const vonJuki = !!va?.erstellt_von
    if (vonJuki && (await willkommenSenden(admin, g.id, true))) return 'Willkommens-Mail (mit Anfrage)'
    const app = await appAdresse(admin)
    await mailSenden({
      an: g.email,
      betreff: `Anfrage eingegangen: ${einzeilig(v.titel)} am ${datumLang(v.datum)}`,
      text:
        `Hallo ${g.name},\n\n` +
        `eure Anfrage für „${einzeilig(v.titel)}“ am ${datumLang(v.datum)} ist bei der JuKi eingegangen.\n\n` +
        `Den Stand und mögliche Rückfragen seht ihr im JuKi Planer – dort könnt ihr auch direkt antworten:\n${app}veranstaltungen/${v.id}\n\n` +
        `Wir melden uns, sobald sich jemand darum kümmert.`,
    })
    return 'Eingangsbestätigung Anfrage'
  }

  if (await willkommenSenden(admin, g.id, true)) return 'Willkommens-Mail (mit Einladung)'
  const { data: k } = await admin.from('gemeinde_kontakte').select('willkommen_am').eq('gemeinde_id', g.id).maybeSingle()
  if (k?.willkommen_am && Date.now() - new Date(k.willkommen_am).getTime() < 10 * 60_000) return 'Willkommens-Mail gerade erst verschickt'

  const app = await appAdresse(admin)
  const leitung = (Array.isArray(v.personen) ? v.personen[0] : v.personen) as { name: string } | null
  const text =
    `Hallo ${g.name},\n\n` +
    `ihr seid bei „${einzeilig(v.titel)}“ dabei: ${datumLang(v.datum)}${v.ort ? `, ${einzeilig(v.ort)}` : ''}.\n\n` +
    `Zeitplan, Termine und eure Aufgaben findet ihr im JuKi Planer:\n${app}veranstaltungen/${v.id}\n\n` +
    (leitung?.name ? `Bei der JuKi leitet ${einzeilig(leitung.name)} die Veranstaltung.\n` : '') +
    `Euren Zugangscode findet ihr in der Willkommens-Mail. Nicht mehr da? Antwortet einfach auf diese Mail.`
  await mailSenden({ an: g.email, betreff: `Einladung: ${einzeilig(v.titel)} am ${datumLang(v.datum)}`, text })
  return 'Einladungs-Mail'
}
