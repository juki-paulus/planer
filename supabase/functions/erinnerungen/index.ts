// Server-Funktion „erinnerungen“ (Etappe 7a): Benachrichtigungen aufs Handy per Web-Push – ohne Zusatz-App.
//
// Aufrufe
//   aus der App (angemeldet):    { aktion: 'schluessel' }  → öffentlicher Schlüssel zum Einschalten
//                                { aktion: 'test' }        → Probe-Erinnerung an die eigenen Geräte
//   vom Zeitplan (zweimal täglich, siehe unten):
//                                { aktion: 'taeglich', durchgang: 'morgens' | 'nachmittags' }
//
// Zeitplan: pg_cron in der Datenbank (pünktlich, weist sich mit „x-juki-job“ aus) und als Reserve
// GitHub Actions (mit dem geheimen Schlüssel). Was schon verschickt wurde, wird nie doppelt geschickt.
//   morgens (ca. 7 Uhr):      bald fällig (1–3 Tage), heute fällig, überfällig → Leitung, kein Techniker → Technik
//   nachmittags (ca. 16 Uhr): nochmal für alles, was heute oder morgen fällig ist (nach der Schule)
//   Termine (Proben, Planungstreffen): an alle Eingetragenen nachmittags am Vortag und morgens am Tag
//
// Der Schlüssel zum Versenden (VAPID) wird beim ersten Aufruf hier erzeugt und in der Tabelle
// app_schluessel abgelegt. Er verlässt den Server nie, niemand muss ihn von Hand eintragen.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'
import { einzeilig, MailFehler, mailEingerichtet, mailSenden } from '../_shared/postausgang.ts'
import { einladungSenden } from '../_shared/gemeinden.ts'
import { APP_ADRESSE, APP_PFAD } from '../_shared/app.ts'

const URL = Deno.env.get('SUPABASE_URL')!

// Neue Projekte: JSON mit benannten Schlüsseln ({"default":"sb_secret_…"}), ältere: einzelner Schlüssel
function schluessel(neu: string, alt: string): string {
  try {
    const alle = JSON.parse(Deno.env.get(neu) ?? '{}') as Record<string, string>
    const name = alle.default ? 'default' : Object.keys(alle)[0]
    if (name && alle[name]) return alle[name]
  } catch { /* kein JSON → alter Schlüssel */ }
  return Deno.env.get(alt) ?? ''
}
const GEHEIM = schluessel('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY')

// Neue Schlüssel (sb_secret_…) nur im Header „apikey“, nie als „Authorization: Bearer“
const nurApikey: typeof fetch = (eingabe, init = {}) => {
  const kopf = new Headers(init.headers)
  if (kopf.get('Authorization') === `Bearer ${GEHEIM}`) kopf.delete('Authorization')
  return fetch(eingabe, { ...init, headers: kopf })
}

const ERLAUBT = ['https://juki-paulus.github.io', 'http://localhost:5173', 'http://127.0.0.1:5173']
// Pfad der App (für Links in den Benachrichtigungen) und Kontakt für die Push-Dienste
const KONTAKT = APP_ADRESSE

class Hinweis extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

/** Zeitvergleich ohne Abkürzung (gegen Raten des Schlüssels über die Antwortzeit) */
function gleich(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false
  let x = 0
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return x === 0
}

/** Heutiges Datum in Deutschland als JJJJ-MM-TT */
function heuteBerlin(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date())
}
function stundeBerlin(): number {
  return Number(new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', hour12: false }).format(new Date()))
}
const plusTage = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const datumKurz = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

// ---------------------------------------------------------------------------
// VAPID-Schlüssel: einmal erzeugen, dann immer denselben verwenden
// ---------------------------------------------------------------------------

async function vapid(admin: SupabaseClient): Promise<{ publicKey: string; privateKey: string }> {
  const lesen = async () => {
    const { data, error } = await admin.from('app_schluessel').select('name, wert').in('name', ['vapid_public', 'vapid_private'])
    if (error) throw error
    const m = new Map((data ?? []).map((x) => [x.name, x.wert]))
    return m.get('vapid_public') && m.get('vapid_private') ? { publicKey: m.get('vapid_public')!, privateKey: m.get('vapid_private')! } : null
  }
  const da = await lesen()
  if (da) return da
  const neu = webpush.generateVAPIDKeys()
  // Kommen zwei Aufrufe gleichzeitig, gewinnt der erste; beide lesen danach dasselbe Paar
  await admin.from('app_schluessel').upsert(
    [
      { name: 'vapid_public', wert: neu.publicKey },
      { name: 'vapid_private', wert: neu.privateKey },
    ],
    { onConflict: 'name', ignoreDuplicates: true },
  )
  const jetzt = await lesen()
  if (!jetzt) throw new Error('VAPID-Schlüssel konnten nicht gespeichert werden')
  console.log('erinnerungen: neue VAPID-Schlüssel erzeugt')
  return jetzt
}

// ---------------------------------------------------------------------------
// Versenden
// ---------------------------------------------------------------------------

type Nachricht = { titel: string; text: string; url: string; tag: string }
type Ergebnis = { gesendet: number; fehlgeschlagen: number; ohneGeraet: number }

async function anPersonen(admin: SupabaseClient, personen: string[], n: Nachricht, erg: Ergebnis) {
  await anEmpfaenger(admin, 'person_id', personen, n, erg)
}

/** Gast-Zugänge: an alle Geräte der Gemeinde */
async function anGemeinden(admin: SupabaseClient, gemeinden: string[], n: Nachricht, erg: Ergebnis) {
  await anEmpfaenger(admin, 'gemeinde_id', gemeinden, n, erg)
}

async function anEmpfaenger(admin: SupabaseClient, spalte: 'person_id' | 'gemeinde_id', ids: string[], n: Nachricht, erg: Ergebnis) {
  if (!ids.length) return
  const { data: abos, error } = await admin.from('push_abos').select('id, person_id, gemeinde_id, endpoint, p256dh, auth').in(spalte, ids)
  if (error) throw error
  for (const p of ids) if (!(abos ?? []).some((a) => a[spalte] === p)) erg.ohneGeraet++
  for (const a of abos ?? []) {
    try {
      await webpush.sendNotification(
        { endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } },
        JSON.stringify({ ...n, url: `${APP_PFAD}${n.url.replace(/^\//, '')}` }),
        { TTL: 60 * 60 * 24, urgency: 'high' },
      )
      erg.gesendet++
      await admin.from('push_abos').update({ zuletzt_ok_am: new Date().toISOString() }).eq('id', a.id)
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode
      if (status === 404 || status === 410) {
        // Das Gerät gibt es nicht mehr (App gelöscht, Benachrichtigungen aus) → abmelden
        await admin.from('push_abos').delete().eq('id', a.id)
      } else {
        erg.fehlgeschlagen++
        console.error(`erinnerungen: Zustellung fehlgeschlagen (${status ?? 'keine Antwort'})`, (e as Error).message)
      }
    }
  }
}

/** Nur einmal pro Erinnerung: gibt die Personen zurück, die diese Erinnerung noch nicht bekommen haben */
/** Wohin führt das Antippen? Aufgaben einer Veranstaltung → Veranstaltung, allgemeine Aufgaben → Seite „Allgemeine Aufgaben“ */
const aufgabeUrl = (veranstaltungId: string | null) => (veranstaltungId ? `veranstaltungen/${veranstaltungId}` : 'aufgaben')

async function nochNicht(admin: SupabaseClient, art: string, bezug: string, personen: string[]): Promise<string[]> {
  if (!personen.length) return []
  const { data, error } = await admin
    .from('erinnerungen_gesendet')
    .upsert(personen.map((p) => ({ art, bezug, person_id: p })), { onConflict: 'art,bezug,person_id', ignoreDuplicates: true })
    .select('person_id')
  if (error) throw error
  return (data ?? []).map((x) => x.person_id)
}

// ---------------------------------------------------------------------------
// Neuer Kommentar: sofort Bescheid geben (Paket 3b)
// ---------------------------------------------------------------------------

/**
 * Wer bekommt Bescheid?
 *  • Veranstaltungsleitung, hauptamtliche Begleitung und die zuständige Person der Aufgabe
 *  • alle, die bei dieser Aufgabe schon kommentiert haben (damit Rückfragen ankommen)
 *  • Gemeinden (zuständig oder schon kommentiert): Push an den Gast-Zugang und Mail an die Kontakt-Adresse
 * Nie die Person oder Gemeinde, die geschrieben hat. Jeder Kommentar nur einmal (benachrichtigt_am).
 */
/** Ersatz ist nachgerückt (16.12.2026): Nachricht an die Person, die jetzt fest dabei ist */
async function nachgeruecktMelden(admin: SupabaseClient, veranstaltungId: string, personId: string) {
  const erg: Ergebnis = { gesendet: 0, fehlgeschlagen: 0, ohneGeraet: 0 }
  const { data: v } = await admin.from('veranstaltungen').select('id, titel, datum').eq('id', veranstaltungId).maybeSingle()
  if (!v) return { ...erg, grund: 'Veranstaltung nicht gefunden' }
  await anPersonen(
    admin,
    [personId],
    {
      titel: 'Du bist jetzt fest dabei',
      text: `${einzeilig(v.titel)} am ${datumKurz(v.datum)} – jemand ist abgesprungen, du rückst als Ersatz nach.`,
      url: `veranstaltungen/${v.id}`,
      tag: `nachgerueckt-${v.id}`,
    },
    erg,
  )
  return erg
}

/** Aufgabe weitergegeben (16.12.2026): Nachricht an die neue zuständige Person */
async function weitergegebenMelden(admin: SupabaseClient, aufgabeId: string, vonId: string) {
  const erg: Ergebnis = { gesendet: 0, fehlgeschlagen: 0, ohneGeraet: 0 }
  const { data: a } = await admin
    .from('aufgaben')
    .select('id, titel, person_id, faellig_am, veranstaltung_id, veranstaltungen(titel)')
    .eq('id', aufgabeId)
    .maybeSingle()
  if (!a?.person_id) return { ...erg, grund: 'Aufgabe nicht gefunden' }
  const { data: von } = await admin.from('personen').select('name').eq('id', vonId).maybeSingle()
  const v = (Array.isArray(a.veranstaltungen) ? a.veranstaltungen[0] : a.veranstaltungen) as { titel: string } | null
  await anPersonen(
    admin,
    [a.person_id],
    {
      titel: `${einzeilig(von?.name ?? 'Jemand')} hat dir eine Aufgabe gegeben`,
      text: `${einzeilig(a.titel)} · ${v?.titel ? einzeilig(v.titel) : 'Allgemeine Aufgabe'} · bis ${datumKurz(a.faellig_am)}`,
      url: aufgabeUrl(a.veranstaltung_id),
      tag: `aufgabe-${a.id}`,
    },
    erg,
  )
  return erg
}

/** Techniker eingeteilt (17.12.2026): Nachricht an die Person, die jemand anderes vor Ort oder als zuständig eingetragen hat */
async function technikEingeteiltMelden(admin: SupabaseClient, als: 'vor_ort' | 'zustaendig', veranstaltungId: string, personId: string, vonId: string) {
  const erg: Ergebnis = { gesendet: 0, fehlgeschlagen: 0, ohneGeraet: 0 }
  const { data: v } = await admin.from('veranstaltungen').select('id, titel, datum, geloescht_am').eq('id', veranstaltungId).maybeSingle()
  if (!v || v.geloescht_am) return { ...erg, grund: 'Veranstaltung nicht gefunden' }
  // Nur melden, wenn die Einteilung noch gilt (zwischendurch wieder ausgetragen → nichts schicken)
  if (als === 'vor_ort') {
    const { data: o } = await admin.from('technik_vor_ort').select('person_id').eq('veranstaltung_id', v.id).eq('person_id', personId).maybeSingle()
    if (!o) return { ...erg, grund: 'nicht mehr vor Ort' }
  } else {
    const { data: t } = await admin.from('technik_anfragen').select('zustaendig_id').eq('veranstaltung_id', v.id).maybeSingle()
    if (t?.zustaendig_id !== personId) return { ...erg, grund: 'nicht mehr zuständig' }
  }
  const { data: von } = await admin.from('personen').select('name').eq('id', vonId).maybeSingle()
  const wer = einzeilig(von?.name ?? 'Jemand')
  await anPersonen(
    admin,
    [personId],
    {
      titel: als === 'vor_ort' ? `${wer} hat dich für die Technik eingeteilt` : `${wer} hat dir eine Technik-Anfrage gegeben`,
      text:
        als === 'vor_ort'
          ? `${einzeilig(v.titel)} am ${datumKurz(v.datum)} – du bist vor Ort eingetragen.`
          : `${einzeilig(v.titel)} am ${datumKurz(v.datum)} – du kümmerst dich um die Technik.`,
      url: `veranstaltungen/${v.id}`,
      tag: `technik-${als}-${v.id}`,
    },
    erg,
  )
  return erg
}

async function kommentarMelden(admin: SupabaseClient, kommentarId: string) {
  // Atomar „als benachrichtigt markieren“ – ein zweiter Aufruf findet nichts mehr
  const { data: k, error } = await admin
    .from('kommentare')
    .update({ benachrichtigt_am: new Date().toISOString() })
    .eq('id', kommentarId)
    .is('benachrichtigt_am', null)
    .gte('erstellt_am', new Date(Date.now() - 24 * 3600e3).toISOString())
    .select('id, aufgabe_id, person_id, gemeinde_id, text')
    .maybeSingle()
  if (error) throw error
  const erg: Ergebnis & { mails: number } = { gesendet: 0, fehlgeschlagen: 0, ohneGeraet: 0, mails: 0 }
  if (!k) return { ...erg, uebersprungen: 'schon gemeldet oder zu alt' }

  const { data: a } = await admin
    .from('aufgaben')
    .select('id, titel, person_id, gemeinde_id, veranstaltung_id, erstellt_von, veranstaltungen(titel, datum, leitung_id, begleitung_id)')
    .eq('id', k.aufgabe_id)
    .single()
  if (!a) return erg
  const v = (Array.isArray(a.veranstaltungen) ? a.veranstaltungen[0] : a.veranstaltungen) as {
    titel: string
    datum: string
    leitung_id: string | null
    begleitung_id: string | null
  } | null
  // Allgemeine Aufgabe (ohne Veranstaltung): statt Leitung/Begleitung die Person, die angelegt hat, und die hauptamtliche Person
  const { data: haupt } = v ? { data: null } : await admin.from('personen').select('id').eq('ist_hauptamtlich', true).is('entfernt_am', null).maybeSingle()
  const aufsicht = v ? [v.leitung_id, v.begleitung_id] : [a.erstellt_von, haupt?.id ?? null]

  const { data: frueher } = await admin.from('kommentare').select('person_id, gemeinde_id').eq('aufgabe_id', a.id).neq('id', k.id)
  const personen = new Set<string>([...aufsicht, a.person_id, ...(frueher ?? []).map((x) => x.person_id)].filter((x): x is string => !!x))
  const gemeinden = new Set<string>([a.gemeinde_id, ...(frueher ?? []).map((x) => x.gemeinde_id)].filter((x): x is string => !!x))
  if (k.person_id) personen.delete(k.person_id)
  if (k.gemeinde_id) gemeinden.delete(k.gemeinde_id)

  // Nur aktive Personen; nur Gemeinden, die nicht gesperrt und noch eingeladen sind
  const [{ data: aktiv }, { data: eingeladen }, { data: autor }] = await Promise.all([
    personen.size ? admin.from('personen').select('id').in('id', [...personen]).is('entfernt_am', null) : Promise.resolve({ data: [] }),
    gemeinden.size
      ? admin.from('veranstaltung_gemeinden').select('gemeinde_id, gemeinden!inner(name, gesperrt)').eq('veranstaltung_id', a.veranstaltung_id).in('gemeinde_id', [...gemeinden])
      : Promise.resolve({ data: [] }),
    k.person_id
      ? admin.from('personen').select('name').eq('id', k.person_id).maybeSingle()
      : admin.from('gemeinden').select('name').eq('id', k.gemeinde_id).maybeSingle(),
  ])
  const gem = (eingeladen ?? [])
    .map((x) => ({ id: x.gemeinde_id as string, ...((Array.isArray(x.gemeinden) ? x.gemeinden[0] : x.gemeinden) as { name: string; gesperrt: boolean }) }))
    .filter((x) => !x.gesperrt)

  const wer = einzeilig(autor?.name ?? 'Jemand')
  const kurz = einzeilig(k.text).length > 140 ? `${einzeilig(k.text).slice(0, 140)} …` : einzeilig(k.text)
  const n: Nachricht = { titel: `Neuer Kommentar: ${a.titel}`, text: `${wer}: ${kurz}`, url: aufgabeUrl(a.veranstaltung_id), tag: `kommentar-${a.id}` }
  await anPersonen(admin, (aktiv ?? []).map((p) => p.id), n, erg)
  await anGemeinden(admin, gem.map((g) => g.id), n, erg)

  // Gemeinden zusätzlich per Mail („man weiß nicht, wo sie den Zugang haben“)
  if (gem.length && v && mailEingerichtet()) {
    const { data: kontakte } = await admin.from('gemeinde_kontakte').select('gemeinde_id, email').in('gemeinde_id', gem.map((g) => g.id))
    const { data: app } = await admin.from('app_schluessel').select('wert').eq('name', 'app_url').maybeSingle()
    const link = `${(app?.wert ?? KONTAKT).replace(/\/?$/, '/')}veranstaltungen/${a.veranstaltung_id}`
    for (const g of gem) {
      const an = kontakte?.find((x) => x.gemeinde_id === g.id)?.email
      if (!an) continue
      try {
        await mailSenden({
          an,
          betreff: `Neuer Kommentar: ${a.titel}`,
          text:
            `Hallo ${einzeilig(g.name)},\n\n` +
            `${wer} hat bei der Aufgabe „${einzeilig(a.titel)}“ (${einzeilig(v.titel)}, ${datumKurz(v.datum)}) geschrieben:\n\n` +
            `${k.text.trim()}\n\n` +
            `Antworten könnt ihr direkt im JuKi Planer (mit eurem Zugangscode):\n${link}`,
        })
        erg.mails++
      } catch (e) {
        console.error('erinnerungen: Kommentar-Mail nicht verschickt', e instanceof MailFehler ? e.message : (e as Error).message)
      }
    }
  }
  return erg
}

// ---------------------------------------------------------------------------
// Inventur: fehlende Teile melden
// ---------------------------------------------------------------------------

/**
 * Nach dem Abschließen einer Inventur: Wer bekommt Bescheid?
 *  • Techniker, die eine kommende Veranstaltung mit dem fehlenden Teil betreuen (zuständig oder vor Ort)
 *  • alle mit Leitung + Technik
 * Nie die Person, die die Inventur abgeschlossen hat. Bestehende Planungen bleiben unverändert.
 */
// ---------------------------------------------------------------------------
// Anfragen von Gemeinden (Owner, 05.12.2026)
// ---------------------------------------------------------------------------

/** Alle aktiven Personen mit der Rolle (Technik oder Leitung) */
async function rolle(admin: SupabaseClient, spalte: 'ist_technik' | 'ist_leitung'): Promise<string[]> {
  const { data } = await admin.from('personen').select('id').eq(spalte, true).is('entfernt_am', null)
  return (data ?? []).map((p) => p.id as string)
}

/** Von welcher Gemeinde kommt die Anfrage? (selbst gestellt oder von der JuKi für sie eingetragen) */
async function anfrageGemeinde(admin: SupabaseClient, veranstaltungId: string): Promise<string | null> {
  const [{ data: v }, { data: t }] = await Promise.all([
    admin.from('veranstaltungen').select('anfrage_gemeinde').eq('id', veranstaltungId).maybeSingle(),
    admin.from('technik_anfragen').select('angefragt_von_gemeinde').eq('veranstaltung_id', veranstaltungId).maybeSingle(),
  ])
  return (v?.anfrage_gemeinde as string | null) ?? (t?.angefragt_von_gemeinde as string | null) ?? null
}

/** Neue Anfrage aus dem Gast-Zugang → Leitung; an die Technik verteilt → alle aus der Technik; abgelehnt → Gemeinde */
async function anfrageMelden(admin: SupabaseClient, art: 'anfrage_neu' | 'anfrage_technik' | 'anfrage_abgelehnt', veranstaltungId: string) {
  const erg: Ergebnis = { gesendet: 0, fehlgeschlagen: 0, ohneGeraet: 0 }
  const { data: v } = await admin
    .from('veranstaltungen')
    .select('id, titel, datum, anfrage_von, anfrage_ablehnung, wunsch_technik, wunsch_helfende')
    .eq('id', veranstaltungId)
    .maybeSingle()
  if (!v) return { ...erg, grund: 'Veranstaltung nicht gefunden' }
  const von = v.anfrage_von ? ` von ${einzeilig(v.anfrage_von)}` : ''
  // Früheste Uhrzeit im Zeitplan = wann die JuKi-Leute da sein sollen (06.12.2026)
  const { data: z } = await admin.from('zeitplan_punkte').select('uhrzeit').eq('veranstaltung_id', v.id).order('uhrzeit').limit(1)
  const ab = z?.[0]?.uhrzeit ? `, ab ${String(z[0].uhrzeit).slice(0, 5)} Uhr` : ''
  if (art === 'anfrage_neu') {
    const wunsch = [v.wunsch_technik ? 'Technik' : '', v.wunsch_helfende ? `${v.wunsch_helfende} Helfende` : ''].filter(Boolean).join(' + ')
    await anPersonen(
      admin,
      await rolle(admin, 'ist_leitung'),
      { titel: `Neue Anfrage${von}`, text: `${einzeilig(v.titel)} am ${datumKurz(v.datum)}${ab}${wunsch ? ` · ${wunsch}` : ''} – bitte verteilen`, url: `veranstaltungen/${v.id}`, tag: `anfrage-${v.id}` },
      erg,
    )
    return erg
  }
  if (art === 'anfrage_technik') {
    await anPersonen(
      admin,
      await rolle(admin, 'ist_technik'),
      { titel: `Neue Technik-Anfrage${von}`, text: `${einzeilig(v.titel)} am ${datumKurz(v.datum)}${ab}`, url: `veranstaltungen/${v.id}`, tag: `anfrage-${v.id}` },
      erg,
    )
    return erg
  }
  // abgelehnt: Gemeinde per Handy-Nachricht und Mail
  const gid = await anfrageGemeinde(admin, v.id)
  if (!gid) return { ...erg, grund: 'keine Gemeinde' }
  const { data: g } = await admin.from('gemeinden').select('name, gesperrt').eq('id', gid).maybeSingle()
  if (!g || g.gesperrt) return { ...erg, grund: 'Gemeinde gesperrt' }
  await anGemeinden(admin, [gid], { titel: `Anfrage: leider nicht möglich`, text: `${einzeilig(v.titel)} am ${datumKurz(v.datum)}`, url: `veranstaltungen/${v.id}`, tag: `anfrage-${v.id}` }, erg)
  let mail = 'keine Mail-Adresse'
  const { data: k } = await admin.from('gemeinde_kontakte').select('email').eq('gemeinde_id', gid).maybeSingle()
  if (k?.email && mailEingerichtet()) {
    try {
      await mailSenden({
        an: k.email,
        betreff: `Eure Anfrage: leider nicht möglich – ${einzeilig(v.titel)}`,
        text:
          `Hallo ${einzeilig(g.name)},\n\nleider können wir eure Anfrage „${einzeilig(v.titel)}“ am ${datumKurz(v.datum)} nicht übernehmen.` +
          (v.anfrage_ablehnung ? `\n\nBegründung: ${v.anfrage_ablehnung}` : '') +
          `\n\nBei Fragen antwortet einfach auf diese Mail.\n\nViele Grüße\nJuKi Paulus`,
      })
      mail = 'Mail verschickt'
    } catch (e) {
      mail = `Mail fehlgeschlagen: ${(e as Error).message}`
    }
  }
  return { ...erg, mail }
}

/** Rückfrage an eine Gemeinde → Gemeinde; Antwort einer Gemeinde → wer gefragt hat + zuständige/vor Ort eingetragene Technik
 *  (ist das niemand: die Leitung) */
async function anfrageNachrichtMelden(admin: SupabaseClient, mailId: string) {
  const erg: Ergebnis = { gesendet: 0, fehlgeschlagen: 0, ohneGeraet: 0 }
  const { data: m } = await admin.from('anfrage_mails').select('id, veranstaltung_id, art, text, person_id, gemeinde_id, erstellt_am').eq('id', mailId).maybeSingle()
  if (!m) return { ...erg, grund: 'Nachricht nicht gefunden' }
  if (Date.now() - new Date(m.erstellt_am).getTime() > 24 * 3600_000) return { ...erg, grund: 'zu alt' }
  const [{ data: v }, { data: t }, gid] = await Promise.all([
    admin.from('veranstaltungen').select('id, titel, datum').eq('id', m.veranstaltung_id).maybeSingle(),
    admin.from('technik_anfragen').select('zustaendig_id').eq('veranstaltung_id', m.veranstaltung_id).maybeSingle(),
    anfrageGemeinde(admin, m.veranstaltung_id),
  ])
  if (!v || !gid) return { ...erg, grund: 'keine Anfrage einer Gemeinde' }
  const auszug = einzeilig(m.text).slice(0, 140)
  if (m.art === 'rueckfrage') {
    const { data: g } = await admin.from('gemeinden').select('gesperrt').eq('id', gid).maybeSingle()
    if (!g || g.gesperrt) return { ...erg, grund: 'Gemeinde gesperrt' }
    await anGemeinden(admin, [gid], { titel: `Rückfrage der JuKi: ${einzeilig(v.titel)}`, text: auszug, url: `veranstaltungen/${v.id}`, tag: `rueckfrage-${v.id}` }, erg)
    return erg
  }
  if (m.art === 'antwort' && m.gemeinde_id) {
    const [{ data: vorOrt }, { data: frager }] = await Promise.all([
      admin.from('technik_vor_ort').select('person_id').eq('veranstaltung_id', v.id),
      admin.from('anfrage_mails').select('person_id').eq('veranstaltung_id', v.id).eq('art', 'rueckfrage'),
    ])
    let an = [...new Set([t?.zustaendig_id, ...(vorOrt ?? []).map((o) => o.person_id), ...(frager ?? []).map((f) => f.person_id)].filter((x): x is string => !!x))]
    if (!an.length) an = await rolle(admin, 'ist_leitung')
    const { data: g } = await admin.from('gemeinden').select('name').eq('id', m.gemeinde_id).maybeSingle()
    await anPersonen(admin, an, { titel: `Antwort von ${einzeilig(g?.name ?? 'der Gemeinde')}: ${einzeilig(v.titel)}`, text: auszug, url: `veranstaltungen/${v.id}`, tag: `antwort-${v.id}` }, erg)
    return erg
  }
  return { ...erg, grund: 'nichts zu melden' }
}

async function inventurMelden(admin: SupabaseClient, ichId: string, inventurId: string) {
  const { data: ich } = await admin.from('personen').select('ist_technik').eq('id', ichId).single()
  if (!ich?.ist_technik) throw new Hinweis(403, 'Das darf nur die Technik.')
  const { data: inv } = await admin.from('inventuren').select('id, abgeschlossen_am').eq('id', inventurId).maybeSingle()
  if (!inv?.abgeschlossen_am) throw new Hinweis(409, 'Die Inventur ist noch nicht abgeschlossen.')

  const { data: pr, error } = await admin
    .from('inventur_pruefungen')
    .select('teil_id, gefunden, teile(name, anzahl)')
    .eq('inventur_id', inventurId)
    .not('gefunden', 'is', null)
  if (error) throw error
  const fehlend = (pr ?? [])
    .map((p) => {
      const t = (Array.isArray(p.teile) ? p.teile[0] : p.teile) as { name: string; anzahl: number } | null
      return { teilId: p.teil_id as string, name: t?.name ?? 'Teil', fehlt: Math.max((t?.anzahl ?? 0) - (p.gefunden as number), 0) }
    })
    .filter((x) => x.fehlt > 0)
  const erg: Ergebnis = { gesendet: 0, fehlgeschlagen: 0, ohneGeraet: 0 }
  if (!fehlend.length) return { fehlend: 0, ...erg }

  // Kommende Planungen mit diesen Teilen (abgelehnte Anfragen zählen nicht)
  const { data: res } = await admin
    .from('reservierungen')
    .select('teil_id, veranstaltung_id, anzahl, veranstaltungen!inner(titel, datum)')
    .in('teil_id', fehlend.map((x) => x.teilId))
    .gte('veranstaltungen.datum', heuteBerlin())
    .is('veranstaltungen.geloescht_am', null)
  const vIds = [...new Set((res ?? []).map((r) => r.veranstaltung_id as string))]
  const [{ data: ta }, { data: vo }, { data: lt }] = await Promise.all([
    vIds.length ? admin.from('technik_anfragen').select('veranstaltung_id, status, zustaendig_id').in('veranstaltung_id', vIds) : Promise.resolve({ data: [] }),
    vIds.length ? admin.from('technik_vor_ort').select('veranstaltung_id, person_id').in('veranstaltung_id', vIds) : Promise.resolve({ data: [] }),
    admin.from('personen').select('id').eq('ist_leitung', true).eq('ist_technik', true).is('entfernt_am', null),
  ])
  const abgelehnt = new Set((ta ?? []).filter((t) => t.status === 'abgelehnt').map((t) => t.veranstaltung_id))

  // Pro Person: welche Teile betreffen sie (mit Veranstaltung)?
  const proPerson = new Map<string, Map<string, string[]>>()
  const merke = (p: string | null, teilId: string, hinweis?: string) => {
    if (!p || p === ichId) return
    const m = proPerson.get(p) ?? new Map<string, string[]>()
    m.set(teilId, [...(m.get(teilId) ?? []), ...(hinweis ? [hinweis] : [])])
    proPerson.set(p, m)
  }
  for (const r of res ?? []) {
    if (abgelehnt.has(r.veranstaltung_id)) continue
    const v = (Array.isArray(r.veranstaltungen) ? r.veranstaltungen[0] : r.veranstaltungen) as { titel: string; datum: string }
    const hinweis = `${r.anzahl}× am ${datumKurz(v.datum)} (${v.titel})`
    const leute = [
      ...(ta ?? []).filter((t) => t.veranstaltung_id === r.veranstaltung_id).map((t) => t.zustaendig_id as string | null),
      ...(vo ?? []).filter((o) => o.veranstaltung_id === r.veranstaltung_id).map((o) => o.person_id as string),
    ]
    for (const p of leute) merke(p, r.teil_id as string, hinweis)
  }
  for (const p of lt ?? []) for (const x of fehlend) merke(p.id, x.teilId)

  // Nur Personen, die (noch) Technik sind
  const kandidaten = [...proPerson.keys()]
  const { data: technik } = kandidaten.length
    ? await admin.from('personen').select('id').in('id', kandidaten).eq('ist_technik', true).is('entfernt_am', null)
    : { data: [] }
  const an = await nochNicht(admin, 'inventur', inventurId, (technik ?? []).map((p) => p.id))
  for (const p of an) {
    const teile = [...(proPerson.get(p) ?? new Map()).entries()]
    const zeilen = teile.map(([teilId, plan]) => {
      const x = fehlend.find((f) => f.teilId === teilId)!
      return `${x.name}: ${x.fehlt} nicht gefunden${plan.length ? `, geplant ${plan.join(', ')}` : ''}`
    })
    const text = zeilen.length > 3 ? `${zeilen.slice(0, 3).join(' · ')} · und ${zeilen.length - 3} weitere` : zeilen.join(' · ')
    await anPersonen(admin, [p], { titel: 'Inventur: Teile fehlen', text, url: 'technik', tag: `inventur-${inventurId}` }, erg)
  }
  return { fehlend: fehlend.length, ...erg }
}

// ---------------------------------------------------------------------------
// Täglicher Lauf
// ---------------------------------------------------------------------------

async function taeglich(admin: SupabaseClient, durchgang: 'morgens' | 'nachmittags') {
  const heute = heuteBerlin()
  const in3 = plusTage(heute, 3)
  const erg: Ergebnis = { gesendet: 0, fehlgeschlagen: 0, ohneGeraet: 0 }
  const zaehler = { in3: 0, heute: 0, ueberfaellig: 0, kein_techniker: 0, nm_heute: 0, nm_morgen: 0, termin_heute: 0, termin_morgen: 0, aufgeraeumt: 0 }

  const { data: personen } = await admin.from('personen').select('id, name, ist_technik, ist_hauptamtlich, entfernt_am')
  const aktiv = new Map((personen ?? []).filter((p) => !p.entfernt_am).map((p) => [p.id, p]))
  const hauptamtlich = [...aktiv.values()].find((p) => p.ist_hauptamtlich)?.id ?? null

  // Nachmittags: nur nochmal an alles erinnern, was heute oder morgen fällig ist
  if (durchgang === 'nachmittags') {
    const morgen = plusTage(heute, 1)
    const { data: bald, error } = await admin
      .from('aufgaben')
      .select('id, titel, person_id, faellig_am, veranstaltung_id, veranstaltungen(titel, geloescht_am)')
      .is('erledigt_am', null)
      .not('person_id', 'is', null)
      .in('faellig_am', [heute, morgen])
    if (error) throw error
    for (const a of bald ?? []) {
      if (!aktiv.has(a.person_id)) continue
      const v = (Array.isArray(a.veranstaltungen) ? a.veranstaltungen[0] : a.veranstaltungen) as { titel: string; geloescht_am: string | null } | null
      if (v?.geloescht_am) continue // Papierkorb: keine Erinnerungen
      const art = a.faellig_am === heute ? 'nm_heute' : 'nm_morgen'
      const an = await nochNicht(admin, art, a.id, [a.person_id])
      if (!an.length) continue
      zaehler[art]++
      await anPersonen(admin, an, {
        titel: art === 'nm_heute' ? 'Nicht vergessen: heute fällig' : 'Nicht vergessen: morgen fällig',
        text: `${a.titel} · ${v?.titel ?? 'Allgemeine Aufgabe'}`,
        url: aufgabeUrl(a.veranstaltung_id),
        tag: `aufgabe-${a.id}`,
      }, erg)
    }
    await terminErinnerungen(admin, morgen, 'termin_morgen', aktiv, zaehler, erg)
    return { datum: heute, durchgang, ...zaehler, ...erg }
  }

  // 1. Eigene Aufgaben: 3 Tage vorher und am Fälligkeitstag
  const { data: aufgaben, error } = await admin
    .from('aufgaben')
    .select('id, titel, person_id, faellig_am, veranstaltung_id, erstellt_von, veranstaltungen(titel, datum, leitung_id, begleitung_id, geloescht_am)')
    .is('erledigt_am', null)
    .not('person_id', 'is', null)
    .lte('faellig_am', in3)
  if (error) throw error
  for (const a of aufgaben ?? []) {
    if (!aktiv.has(a.person_id)) continue
    const v = (Array.isArray(a.veranstaltungen) ? a.veranstaltungen[0] : a.veranstaltungen) as {
      titel: string
      datum: string
      leitung_id: string | null
      begleitung_id: string | null
      geloescht_am: string | null
    } | null
    if (v?.geloescht_am) continue // Papierkorb: keine Erinnerungen
    const url = aufgabeUrl(a.veranstaltung_id)
    // „in3“ auch für Aufgaben, die erst kurzfristig angelegt wurden (fällig in 1–3 Tagen), oder wenn ein Lauf ausfiel
    if (a.faellig_am > heute || a.faellig_am === heute) {
      const art = a.faellig_am === heute ? 'heute' : 'in3'
      const tage = Math.round((Date.parse(`${a.faellig_am}T12:00:00Z`) - Date.parse(`${heute}T12:00:00Z`)) / 864e5)
      const an = await nochNicht(admin, art, a.id, [a.person_id])
      if (an.length) {
        zaehler[art]++
        await anPersonen(admin, an, {
          titel: art === 'heute' ? 'Heute fällig' : tage === 1 ? 'Morgen fällig' : `In ${tage} Tagen fällig`,
          text: `${a.titel} · ${v?.titel ?? 'Allgemeine Aufgabe'}`,
          url,
          tag: `aufgabe-${a.id}`,
        }, erg)
      }
    }
    // 2. Überfällig (seit gestern oder länger): einmal Bescheid an Veranstaltungsleitung und hauptamtliche Begleitung,
    //    bei allgemeinen Aufgaben an die Person, die sie angelegt hat, und die hauptamtliche Person
    const aufsicht = [...new Set(v ? [v.leitung_id, v.begleitung_id] : [a.erstellt_von, hauptamtlich])].filter(
      (p): p is string => !!p && p !== a.person_id && aktiv.has(p),
    )
    if (a.faellig_am < heute && aufsicht.length) {
      const an = await nochNicht(admin, 'ueberfaellig', a.id, aufsicht)
      if (an.length) {
        zaehler.ueberfaellig++
        await anPersonen(admin, an, {
          titel: 'Aufgabe überfällig',
          text: `${aktiv.get(a.person_id)?.name}: „${a.titel}“ · ${v?.titel ?? 'Allgemeine Aufgabe'}`,
          url,
          tag: `ueberfaellig-${a.id}`,
        }, erg)
      }
    }
  }

  // 3. Technik: In den nächsten 7 Tagen braucht eine Veranstaltung Technik, aber niemand ist vor Ort
  const { data: bald } = await admin
    .from('veranstaltungen')
    .select('id, titel, datum, technik_anfragen(status), technik_vor_ort(person_id)')
    .is('geloescht_am', null)
    .gte('datum', heute)
    .lte('datum', plusTage(heute, 7))
  const technik = [...aktiv.values()].filter((p) => p.ist_technik).map((p) => p.id)
  for (const v of bald ?? []) {
    const t = (Array.isArray(v.technik_anfragen) ? v.technik_anfragen[0] : v.technik_anfragen) as { status: string } | null
    const vorOrt = (v.technik_vor_ort ?? []) as unknown[]
    if (!t || !['angenommen', 'geplant'].includes(t.status) || vorOrt.length) continue
    const an = await nochNicht(admin, 'kein_techniker', v.id, technik)
    if (an.length) {
      zaehler.kein_techniker++
      await anPersonen(admin, an, {
        titel: 'Dringend: kein Techniker vor Ort',
        text: `${v.titel} · ${datumKurz(v.datum)}`,
        url: `veranstaltungen/${v.id}`,
        tag: `technik-${v.id}`,
      }, erg)
    }
  }

  // 4. Termine heute (Proben, Planungstreffen): an alle, die sich eingetragen haben
  await terminErinnerungen(admin, heute, 'termin_heute', aktiv, zaehler, erg)

  // 5. Aufräumen: Fotos/Unterschriften, auf die nichts mehr zeigt (z. B. Teil gelöscht), älter als 1 Tag
  const { data: dfo } = await admin.from('defekte').select('foto_pfad').not('foto_pfad', 'is', null)
  const { data: lpr } = await admin.from('leih_protokolle').select('unterschrift_pfad')
  const benutzt = new Set([...(dfo ?? []).map((x) => x.foto_pfad), ...(lpr ?? []).map((x) => x.unterschrift_pfad)])
  const gestern = Date.now() - 24 * 3600 * 1000
  for (const ordner of ['defekte', 'protokolle']) {
    const { data: dateien } = await admin.storage.from('fotos').list(ordner, { limit: 1000 })
    const weg = (dateien ?? [])
      .filter((f) => f.id && !benutzt.has(`${ordner}/${f.name}`) && new Date(f.created_at ?? Date.now()).getTime() < gestern)
      .map((f) => `${ordner}/${f.name}`)
    if (weg.length) {
      await admin.storage.from('fotos').remove(weg)
      zaehler.aufgeraeumt += weg.length
    }
  }

  // 5b. Hochgeladene Dateien, auf die kein Eintrag mehr zeigt (Papierkorb endgültig geleert), älter als 1 Tag
  const { data: verwaist } = await admin.rpc('verwaiste_dateien')
  const wegDateien = ((verwaist ?? []) as string[]).filter(Boolean)
  if (wegDateien.length) {
    const { error: wegFehler } = await admin.storage.from('dateien').remove(wegDateien)
    if (wegFehler) console.error('erinnerungen: Dateien nicht aufgeräumt', wegFehler)
    else zaehler.aufgeraeumt += wegDateien.length
  }

  // 6. Alte Einträge „schon verschickt“ nach 90 Tagen löschen
  await admin.from('erinnerungen_gesendet').delete().lt('gesendet_am', new Date(Date.now() - 90 * 24 * 3600 * 1000).toISOString())

  return { datum: heute, durchgang, ...zaehler, ...erg }
}

/** Erinnerung an Termine (Proben, Planungstreffen) für alle Eingetragenen – Gast-Gemeinden haben (noch) keine Geräte */
async function terminErinnerungen(
  admin: SupabaseClient,
  datum: string,
  art: 'termin_heute' | 'termin_morgen',
  aktiv: Map<string, unknown>,
  zaehler: Record<string, number>,
  erg: Ergebnis,
) {
  const { data: termine, error } = await admin
    .from('termine')
    .select('id, titel, uhrzeit, ort, veranstaltung_id, veranstaltungen!inner(titel), termin_teilnahmen(person_id)')
    .is('veranstaltungen.geloescht_am', null)
    .eq('datum', datum)
  if (error) throw error
  for (const t of termine ?? []) {
    const leute = ((t.termin_teilnahmen ?? []) as { person_id: string | null }[])
      .map((x) => x.person_id)
      .filter((p): p is string => !!p && aktiv.has(p))
    const an = await nochNicht(admin, art, t.id, leute)
    if (!an.length) continue
    zaehler[art]++
    const v = (Array.isArray(t.veranstaltungen) ? t.veranstaltungen[0] : t.veranstaltungen) as { titel: string } | null
    const wann = t.uhrzeit ? `${String(t.uhrzeit).slice(0, 5)} Uhr` : 'Uhrzeit noch offen'
    await anPersonen(admin, an, {
      titel: `${art === 'termin_heute' ? 'Heute' : 'Morgen'}: ${t.titel}`,
      text: [wann, t.ort, v?.titel].filter(Boolean).join(' · '),
      url: `veranstaltungen/${t.veranstaltung_id}`,
      tag: `termin-${t.id}`,
    }, erg)
  }
}

// ---------------------------------------------------------------------------
// Zeitplan in der Datenbank: eigene Adresse eintragen, Ausweis prüfen
// ---------------------------------------------------------------------------

/** Die Datenbank (pg_cron) braucht die Adresse dieser Funktion – die kennt nur die Funktion selbst */
async function adresseEintragen(admin: SupabaseClient, herkunft: string) {
  const adresse = `${URL.replace(/\/$/, '')}/functions/v1/erinnerungen`
  const { data } = await admin.from('app_schluessel').select('wert').eq('name', 'funktion_url').maybeSingle()
  if (data?.wert !== adresse) await admin.from('app_schluessel').upsert({ name: 'funktion_url', wert: adresse }, { onConflict: 'name' })
  // Adresse der App (für Links in Mails, z. B. „Das war ich nicht“) – nur echte App-Adressen, kein Testrechner
  if (herkunft.startsWith('https://') && ERLAUBT.includes(herkunft)) {
    const app = `${herkunft}${APP_PFAD}`
    const { data: a } = await admin.from('app_schluessel').select('wert').eq('name', 'app_url').maybeSingle()
    if (a?.wert !== app) await admin.from('app_schluessel').upsert({ name: 'app_url', wert: app }, { onConflict: 'name' })
  }
}

async function jobTokenPasst(admin: SupabaseClient, token: string): Promise<boolean> {
  if (!token) return false
  const { data } = await admin.from('app_schluessel').select('wert').eq('name', 'job_token').maybeSingle()
  return !!data?.wert && gleich(token, data.wert)
}

// ---------------------------------------------------------------------------
// Einstieg
// ---------------------------------------------------------------------------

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
    const keys = await vapid(admin)
    webpush.setVapidDetails(KONTAKT, keys.publicKey, keys.privateKey)
    await adresseEintragen(admin, herkunft)

    // Zeitplan: pg_cron (mit „x-juki-job“) oder GitHub Actions (mit dem geheimen Schlüssel, der per
    // Zugangsschlüssel in den Ablauf kommt, nie in den Code)
    if (body.aktion === 'taeglich') {
      const ausDb = await jobTokenPasst(admin, req.headers.get('x-juki-job') ?? '')
      if (!ausDb && !gleich(req.headers.get('apikey') ?? '', GEHEIM)) throw new Hinweis(401, 'Nicht erlaubt.')
      const durchgang = body.durchgang === 'nachmittags' ? 'nachmittags' : 'morgens'
      // pg_cron läuft zu zwei UTC-Zeiten (Sommer/Winter): erst ab 7 bzw. 16 Uhr deutscher Zeit loslegen
      if (ausDb && stundeBerlin() < (durchgang === 'morgens' ? 7 : 16)) return antwort(200, { ok: true, uebersprungen: 'noch zu früh' })
      const r = await taeglich(admin, durchgang)
      console.log('erinnerungen: täglicher Lauf', ausDb ? '(Datenbank)' : '(GitHub)', JSON.stringify(r))
      return antwort(200, { ok: true, ...r })
    }

    // Neuer Kommentar: stößt die Datenbank an (Auslöser „kommentar_melden“, Ausweis „x-juki-job“)
    if (body.aktion === 'kommentar') {
      if (!(await jobTokenPasst(admin, req.headers.get('x-juki-job') ?? ''))) throw new Hinweis(401, 'Nicht erlaubt.')
      const id = String(body.kommentar ?? '')
      if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Hinweis(400, 'Welcher Kommentar?')
      const r = await kommentarMelden(admin, id)
      console.log('erinnerungen: Kommentar', JSON.stringify(r))
      return antwort(200, { ok: true, ...r })
    }

    // Ersatz nachgerückt / Aufgabe weitergegeben (16.12.2026): stößt die Datenbank an
    if (body.aktion === 'nachgerueckt' || body.aktion === 'weitergegeben') {
      if (!(await jobTokenPasst(admin, req.headers.get('x-juki-job') ?? ''))) throw new Hinweis(401, 'Nicht erlaubt.')
      const a = String(body.aktion === 'nachgerueckt' ? body.veranstaltung ?? '' : body.aufgabe ?? '')
      const b = String(body.aktion === 'nachgerueckt' ? body.person ?? '' : body.von ?? '')
      if (!/^[0-9a-f-]{36}$/i.test(a) || !/^[0-9a-f-]{36}$/i.test(b)) throw new Hinweis(400, 'Wer oder was?')
      const r = body.aktion === 'nachgerueckt' ? await nachgeruecktMelden(admin, a, b) : await weitergegebenMelden(admin, a, b)
      console.log(`erinnerungen: ${body.aktion}`, JSON.stringify(r))
      return antwort(200, { ok: true, ...r })
    }

    // Techniker eingeteilt (17.12.2026): stößt die Datenbank an (Auslöser „vor_ort_eingeteilt“, „technik_zustaendig_eingeteilt“)
    if (body.aktion === 'technik_eingeteilt') {
      if (!(await jobTokenPasst(admin, req.headers.get('x-juki-job') ?? ''))) throw new Hinweis(401, 'Nicht erlaubt.')
      const als = body.als === 'zustaendig' ? 'zustaendig' : body.als === 'vor_ort' ? 'vor_ort' : null
      const ids = [body.veranstaltung, body.person, body.von].map((x) => String(x ?? ''))
      if (!als || !ids.every((x) => /^[0-9a-f-]{36}$/i.test(x))) throw new Hinweis(400, 'Wer oder was?')
      const r = await technikEingeteiltMelden(admin, als, ids[0], ids[1], ids[2])
      console.log('erinnerungen: technik_eingeteilt', als, JSON.stringify(r))
      return antwort(200, { ok: true, ...r })
    }

    // Anfragen von Gemeinden: stößt die Datenbank an (gast_anfrage_eintragen, anfrage_verteilen/-ablehnen, Auslöser „anfrage_nachricht_melden“)
    if (['anfrage_neu', 'anfrage_technik', 'anfrage_abgelehnt', 'anfrage_nachricht'].includes(String(body.aktion))) {
      if (!(await jobTokenPasst(admin, req.headers.get('x-juki-job') ?? ''))) throw new Hinweis(401, 'Nicht erlaubt.')
      const id = String(body.aktion === 'anfrage_nachricht' ? body.mail ?? '' : body.veranstaltung ?? '')
      if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Hinweis(400, 'Welche Anfrage?')
      const r =
        body.aktion === 'anfrage_nachricht'
          ? await anfrageNachrichtMelden(admin, id)
          : await anfrageMelden(admin, body.aktion as 'anfrage_neu' | 'anfrage_technik' | 'anfrage_abgelehnt', id)
      console.log(`erinnerungen: ${body.aktion}`, JSON.stringify(r))
      return antwort(200, { ok: true, ...r })
    }

    // Gemeinde zu einer Veranstaltung eingeladen: stößt die Datenbank an (Auslöser „gemeinde_eingeladen_melden“)
    if (body.aktion === 'gemeinde_eingeladen') {
      if (!(await jobTokenPasst(admin, req.headers.get('x-juki-job') ?? ''))) throw new Hinweis(401, 'Nicht erlaubt.')
      const g = String(body.gemeinde ?? '')
      const v = String(body.veranstaltung ?? '')
      if (!/^[0-9a-f-]{36}$/i.test(g) || !/^[0-9a-f-]{36}$/i.test(v)) throw new Hinweis(400, 'Welche Einladung?')
      let mail: string
      try {
        mail = await einladungSenden(admin, g, v)
      } catch (e) {
        mail = `Mail fehlgeschlagen: ${(e as Error).message}`
      }
      // Push an den Gast-Zugang (wenn dort eingeschaltet)
      const erg: Ergebnis = { gesendet: 0, fehlgeschlagen: 0, ohneGeraet: 0 }
      const { data: ver } = await admin.from('veranstaltungen').select('titel, datum').eq('id', v).maybeSingle()
      const { data: gem } = await admin.from('gemeinden').select('gesperrt').eq('id', g).maybeSingle()
      if (ver && gem && !gem.gesperrt && ver.datum >= heuteBerlin()) {
        await anGemeinden(admin, [g], { titel: 'Neue Einladung', text: `${einzeilig(ver.titel)} am ${datumKurz(ver.datum)}`, url: `veranstaltungen/${v}`, tag: `einladung-${v}` }, erg)
      }
      console.log('erinnerungen: Gemeinde eingeladen', JSON.stringify({ mail, ...erg }))
      return antwort(200, { ok: true, mail, ...erg })
    }

    // Alles andere nur angemeldet
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    if (!jwt || jwt === GEHEIM) throw new Hinweis(401, 'Bitte melde dich an.')
    const { data: wer, error: werFehler } = await admin.auth.getUser(jwt)
    if (werFehler || !wer.user) throw new Hinweis(401, 'Bitte melde dich neu an.')
    const { data: ich } = await admin.from('personen').select('id, entfernt_am').eq('auth_user_id', wer.user.id).maybeSingle()

    // Gast-Zugang einer Gemeinde: Nachrichten einschalten und testen (Paket 3b)
    if (!ich) {
      const { data: gast } = await admin.from('gemeinden').select('id, gesperrt').eq('auth_user_id', wer.user.id).maybeSingle()
      if (!gast || gast.gesperrt) throw new Hinweis(403, 'Nur für Mitglieder der JuKi und eingeladene Gemeinden.')
      if (body.aktion === 'schluessel') return antwort(200, { ok: true, schluessel: keys.publicKey })
      if (body.aktion === 'test') {
        const erg: Ergebnis = { gesendet: 0, fehlgeschlagen: 0, ohneGeraet: 0 }
        await anGemeinden(admin, [gast.id], { titel: 'Neuer Kommentar', text: 'So sieht eine Nachricht aus dem JuKi Planer aus.', url: '', tag: 'test' }, erg)
        if (!erg.gesendet && erg.ohneGeraet) throw new Hinweis(409, 'Auf diesem Gerät sind die Nachrichten noch nicht eingeschaltet.')
        if (!erg.gesendet) throw new Hinweis(502, 'Die Nachricht konnte nicht zugestellt werden. Bitte aus- und wieder einschalten.')
        return antwort(200, { ok: true, ...erg })
      }
      throw new Hinweis(403, 'Nur für Mitglieder der JuKi.')
    }
    if (ich.entfernt_am) throw new Hinweis(403, 'Nur für Mitglieder der JuKi.')

    if (body.aktion === 'schluessel') return antwort(200, { ok: true, schluessel: keys.publicKey })

    if (body.aktion === 'test') {
      const erg: Ergebnis = { gesendet: 0, fehlgeschlagen: 0, ohneGeraet: 0 }
      // Echte nächste eigene Aufgabe zeigen, sonst ein Beispiel
      const { data: naechste } = await admin
        .from('aufgaben')
        .select('titel, faellig_am, veranstaltung_id, veranstaltungen!inner(titel)')
        .is('veranstaltungen.geloescht_am', null)
        .eq('person_id', ich.id)
        .is('erledigt_am', null)
        .order('faellig_am')
        .limit(1)
        .maybeSingle()
      const v = naechste && ((Array.isArray(naechste.veranstaltungen) ? naechste.veranstaltungen[0] : naechste.veranstaltungen) as { titel: string })
      await anPersonen(
        admin,
        [ich.id],
        naechste
          ? { titel: 'Deadline!', text: `${naechste.titel} · ${v?.titel ?? ''} · fällig ${datumKurz(naechste.faellig_am)}`, url: `veranstaltungen/${naechste.veranstaltung_id}`, tag: 'test' }
          : { titel: 'Deadline!', text: 'So sieht eine Erinnerung aus. Du hast gerade keine offenen Aufgaben.', url: '', tag: 'test' },
        erg,
      )
      if (!erg.gesendet && erg.ohneGeraet) throw new Hinweis(409, 'Auf diesem Gerät sind die Erinnerungen noch nicht eingeschaltet.')
      if (!erg.gesendet) throw new Hinweis(502, 'Die Erinnerung konnte nicht zugestellt werden. Bitte aus- und wieder einschalten.')
      return antwort(200, { ok: true, ...erg })
    }

    // Inventur abgeschlossen: Technik über fehlende Teile informieren (aus der App, nur Technik)
    if (body.aktion === 'inventur') {
      const id = String(body.inventur ?? '')
      if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Hinweis(400, 'Welche Inventur?')
      return antwort(200, { ok: true, ...(await inventurMelden(admin, ich.id, id)) })
    }

    throw new Hinweis(400, 'Unbekannte Aktion.')
  } catch (e) {
    if (e instanceof Hinweis) return antwort(e.status, { fehler: e.message })
    console.error(e)
    return antwort(500, { fehler: 'Da ist etwas schiefgelaufen. Bitte später nochmal versuchen.' })
  }
})
