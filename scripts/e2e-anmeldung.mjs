// Ende-zu-Ende-Test: Login per Code, Leute verwalten, Erinnerungen und Mails an Ansprechpersonen
//
// Läuft im Ablauf „Datenbank“ bei jedem Pull Request gegen ein komplettes lokales Supabase
// (Datenbank, Anmeldung, Server-Funktionen und Mailpit als Test-Postfach).
// Aufruf: node scripts/e2e-anmeldung.mjs <Ausgabe von `supabase status -o json`>
//
// Alle Adressen enden auf .invalid: Diese Mails landen nur im Test-Postfach.

import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const status = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const nimm = (...namen) => namen.map((n) => status[n]).find(Boolean)
const API = nimm('API_URL')
const OEFFENTLICH = nimm('PUBLISHABLE_KEY', 'ANON_KEY')
const GEHEIM = nimm('SECRET_KEY', 'SERVICE_ROLE_KEY')
const MAILPIT = nimm('MAILPIT_URL', 'INBUCKET_URL')
if (!API || !OEFFENTLICH || !GEHEIM || !MAILPIT) {
  console.error('Werte fehlen in supabase status. Vorhanden:', Object.keys(status).join(', '))
  process.exit(1)
}

const ohneSitzung = { auth: { persistSession: false, autoRefreshToken: false } }
const admin = createClient(API, GEHEIM, ohneSitzung)
const neuerClient = () => createClient(API, OEFFENTLICH, ohneSitzung)
const pause = (ms) => new Promise((r) => setTimeout(r, ms))

let fehler = 0
function pruefe(ok, text, info = '') {
  console.log(`${ok ? '✓' : '✗'} ${text}${!ok && info ? `  (${info})` : ''}`)
  if (!ok) fehler++
}

// --- Test-Postfach (Mailpit) ------------------------------------------------
// Alle Mails holen und selbst filtern (neueste zuerst)
async function alleMails() {
  const r = await fetch(`${MAILPIT}/api/v1/messages?limit=200`)
  return (await r.json()).messages ?? []
}
async function mails(an) {
  return (await alleMails()).filter((m) => (m.To ?? []).some((t) => t.Address?.toLowerCase() === an.toLowerCase()))
}
async function postfachZeigen() {
  for (const m of await alleMails()) console.log(`    Postfach: an ${(m.To ?? []).map((t) => t.Address).join(', ')} · „${m.Subject}“`)
}
async function warteAufMail(an, betreff, anzahlVorher, sekunden = 15) {
  for (let i = 0; i < sekunden * 2; i++) {
    const m = (await mails(an)).filter((x) => x.Subject.includes(betreff))
    if (m.length > anzahlVorher) return m[0]
    await pause(500)
  }
  return null
}
const zaehle = async (an, betreff) => (await mails(an)).filter((x) => x.Subject.includes(betreff)).length
async function mailText(id) {
  const r = await fetch(`${MAILPIT}/api/v1/message/${id}`)
  const m = await r.json()
  return `${m.Subject}\n${m.Text ?? ''}\n${m.HTML ?? ''}`
}

// --- Anmelden per Code ------------------------------------------------------
async function anmelden(email) {
  const c = neuerClient()
  const vorher = await zaehle(email, 'Code')
  const { error } = await c.auth.signInWithOtp({ email, options: { shouldCreateUser: false } })
  const mail = await warteAufMail(email, 'Code', vorher, error ? 3 : 15)
  if (!mail) return { c, sitzung: null, mail: null, fehler: error?.message ?? 'keine Mail angekommen' }
  const code = mail.Subject.match(/\d{6,10}/)?.[0]
  const v = await c.auth.verifyOtp({ email, token: code, type: 'email' })
  return { c, sitzung: v.data.session, mail, fehler: v.error?.message }
}

// --- Server-Funktion „leute“ ------------------------------------------------
async function leute(sitzung, body) {
  const r = await fetch(`${API}/functions/v1/leute`, {
    method: 'POST',
    headers: {
      apikey: OEFFENTLICH,
      'Content-Type': 'application/json',
      ...(sitzung ? { Authorization: `Bearer ${sitzung.access_token}` } : {}),
    },
    body: JSON.stringify(body),
  })
  return { status: r.status, body: await r.json().catch(() => ({})) }
}

const LEITUNG = 'leitung@e2e.invalid'
const LENA = 'lena@e2e.invalid'
const LENA_NEU = 'lena.neu@e2e.invalid'
const NOAH = 'noah@e2e.invalid'

// ---------------------------------------------------------------------------
// Vorbereitung: Beim Start lädt die Anmeldung die deutschen Vorlagen nach ein paar Sekunden nach.
// Warten, bis eine Probe-Mail die deutsche Vorlage hat (betrifft nur diesen Testaufbau).
{
  const probe = 'aufwaermen@e2e.invalid'
  await admin.auth.admin.createUser({ email: probe, email_confirm: true })
  let bereit = false
  for (let i = 0; i < 20 && !bereit; i++) {
    await neuerClient().auth.signInWithOtp({ email: probe, options: { shouldCreateUser: false } })
    await pause(2500)
    bereit = (await mails(probe)).some((m) => m.Subject.includes('Code'))
  }
  if (!bereit) {
    await postfachZeigen()
    console.error('Die deutschen Mail-Vorlagen wurden nicht geladen. Abbruch.')
    process.exit(1)
  }
  console.log('(Deutsche Mail-Vorlagen sind aktiv)')
}

console.log('— Erste Leitung (wird wie im Dashboard von Hand angelegt)')
const konto = await admin.auth.admin.createUser({ email: LEITUNG, email_confirm: true })
if (konto.error) throw konto.error
const leitungPerson = await admin
  .from('personen')
  .insert({ name: 'E2E Leitung', ist_leitung: true, ist_technik: false, auth_user_id: konto.data.user.id })
  .select('id')
  .single()
if (leitungPerson.error) throw leitungPerson.error
await admin.from('personen_emails').insert({ person_id: leitungPerson.data.id, email: LEITUNG })

console.log('— Anmelden per Code')
const leitung = await anmelden(LEITUNG)
pruefe(!!leitung.sitzung, 'Leitung meldet sich mit dem 8-stelligen Code aus der Mail an', leitung.fehler)
if (!leitung.sitzung) {
  await postfachZeigen()
  console.error('Ohne Anmeldung der Leitung sind die weiteren Prüfungen sinnlos. Abbruch.')
  process.exit(1)
}
const codeMail = leitung.mail ? await mailText(leitung.mail.ID) : ''
pruefe(/Dein Code für den JuKi Planer/.test(codeMail) && /Nicht angefordert/.test(codeMail), 'Code-Mail ist die deutsche Vorlage')

const falsch = await neuerClient().auth.verifyOtp({ email: LEITUNG, token: '000000', type: 'email' })
pruefe(!!falsch.error && !falsch.data.session, 'Ein falscher Code wird abgelehnt')

await neuerClient().auth.signInWithOtp({ email: 'fremd@e2e.invalid', options: { shouldCreateUser: false } })
await pause(3000)
pruefe((await mails('fremd@e2e.invalid')).length === 0, 'Unbekannte Adresse bekommt keinen Code')
const { data: fremdKonto } = await admin.auth.admin.listUsers()
pruefe(!fremdKonto.users.some((u) => u.email === 'fremd@e2e.invalid'), 'Unbekannte Adresse legt kein Konto an')

console.log('— Einladen')
const ohne = await leute(null, { aktion: 'einladen', name: 'X', email: 'x@e2e.invalid' })
pruefe(ohne.status === 401, 'Ohne Anmeldung kann niemand einladen', `Status ${ohne.status}`)

const ein = await leute(leitung.sitzung, { aktion: 'einladen', name: 'Lena', email: LENA, ist_leitung: false, ist_technik: false })
pruefe(ein.status === 200 && ein.body.person_id, 'Leitung lädt Lena ein', JSON.stringify(ein.body))
const einladung = await warteAufMail(LENA, 'eingeladen', 0)
const einladungText = einladung ? await mailText(einladung.ID) : ''
pruefe(/Hallo Lena!/.test(einladungText) && einladungText.includes(LENA), 'Lena bekommt die deutsche Einladungsmail mit Namen und Adresse')
pruefe(/href="https?:\/\/[^"]+\/planer\/"/.test(einladungText), 'Hinter dem Knopf „JuKi Planer öffnen“ steht die App-Adresse', einladungText.match(/href="[^"]*"/)?.[0])

const doppelt = await leute(leitung.sitzung, { aktion: 'einladen', name: 'Lena 2', email: 'LENA@e2e.invalid' })
pruefe(doppelt.status === 409, 'Dieselbe Adresse lässt sich nicht zweimal einladen', JSON.stringify(doppelt.body))

let st = await leitung.c.rpc('einladungsstatus')
pruefe(st.data?.some((x) => x.person_id === ein.body.person_id && !x.zuletzt_angemeldet_am), 'Lena steht als „Einladung offen“ da')

console.log('— Eingeladene Person meldet sich an')
const lena = await anmelden(LENA)
pruefe(!!lena.sitzung, 'Lena meldet sich mit Code an', lena.fehler)
const ichLena = await lena.c.from('personen').select('name, ist_leitung').eq('auth_user_id', lena.sitzung?.user.id ?? '').maybeSingle()
pruefe(ichLena.data?.name === 'Lena' && ichLena.data.ist_leitung === false, 'Lena hat sofort ihre Rolle (Mitglied)')
st = await leitung.c.rpc('einladungsstatus')
pruefe(st.data?.some((x) => x.person_id === ein.body.person_id && x.zuletzt_angemeldet_am), 'Nach der Anmeldung ist Lenas Einladung nicht mehr offen')

const lenaLaedt = await leute(lena.sitzung, { aktion: 'einladen', name: 'Hack', email: 'hack@e2e.invalid' })
pruefe(lenaLaedt.status === 403, 'Ein Mitglied kann niemanden einladen', `Status ${lenaLaedt.status}`)
pruefe((await mails('hack@e2e.invalid')).length === 0, 'Dabei geht auch keine Mail raus')

console.log('— Name und Adresse ändern')
const aend = await leute(leitung.sitzung, { aktion: 'aendern', person_id: ein.body.person_id, name: 'Lena B.', email: LENA_NEU })
pruefe(aend.status === 200, 'Leitung ändert Lenas Namen und E-Mail-Adresse', JSON.stringify(aend.body))
const lenaAlt = await anmelden(LENA)
pruefe(!lenaAlt.sitzung, 'Mit der alten Adresse kommt Lena nicht mehr rein')
const lenaNeueAdresse = await anmelden(LENA_NEU)
pruefe(!!lenaNeueAdresse.sitzung, 'Mit der neuen Adresse meldet sich Lena an', lenaNeueAdresse.fehler)
const nameNeu = await lenaNeueAdresse.c.from('personen').select('name').eq('auth_user_id', lenaNeueAdresse.sitzung?.user.id ?? '').maybeSingle()
pruefe(nameNeu.data?.name === 'Lena B.', 'Der neue Name ist gespeichert')
const lenaAlteSitzung = await lena.c.from('personen').select('id')
pruefe((lenaAlteSitzung.data ?? []).length > 0, 'Auf dem schon angemeldeten Gerät bleibt Lena angemeldet')
const belegt = await leute(leitung.sitzung, { aktion: 'aendern', person_id: ein.body.person_id, name: 'Lena B.', email: LEITUNG })
pruefe(belegt.status === 409, 'Eine Adresse, die schon jemand anderes hat, wird abgelehnt', JSON.stringify(belegt.body))
const lenaAendert = await leute(lena.sitzung, { aktion: 'aendern', person_id: leitungPerson.data.id, name: 'Hack', email: 'hack@e2e.invalid' })
pruefe(lenaAendert.status === 403, 'Ein Mitglied kann niemanden umbenennen', `Status ${lenaAendert.status}`)

console.log('— Erneut senden und zurückziehen')
// Technik-Rolle vergibt nur Leitung + Technik (Paket 2)
const nurLeitung = await leute(leitung.sitzung, { aktion: 'einladen', name: 'Noah', email: NOAH, ist_technik: true })
pruefe(nurLeitung.status === 403, 'Reine Leitung kann niemanden mit Technik-Rolle einladen', `Status ${nurLeitung.status}`)
await admin.from('personen').update({ ist_technik: true }).eq('id', leitungPerson.data.id)
const noah = await leute(leitung.sitzung, { aktion: 'einladen', name: 'Noah', email: NOAH, ist_technik: true })
pruefe(noah.status === 200, 'Leitung + Technik lädt Noah (Technik) ein', JSON.stringify(noah.body))
await warteAufMail(NOAH, 'eingeladen', 0)
const nochmal = await leute(leitung.sitzung, { aktion: 'erneut_senden', person_id: noah.body.person_id })
pruefe(nochmal.status === 200 && !!(await warteAufMail(NOAH, 'eingeladen', 1)), 'Einladung an Noah geht ein zweites Mal raus', JSON.stringify(nochmal.body))
const lenaZurueck = await leute(leitung.sitzung, { aktion: 'zurueckziehen', person_id: ein.body.person_id })
pruefe(lenaZurueck.status === 409, 'Bei Lena (schon angemeldet) geht nur „Entfernen“, nicht „Zurückziehen“')
const zurueck = await leute(leitung.sitzung, { aktion: 'zurueckziehen', person_id: noah.body.person_id })
pruefe(zurueck.status === 200, 'Leitung zieht Noahs Einladung zurück', JSON.stringify(zurueck.body))
const noahWeg = await admin.from('personen').select('id').eq('id', noah.body.person_id)
pruefe(noahWeg.data?.length === 0, 'Noah ist aus der Liste verschwunden')
const noahLogin = await anmelden(NOAH)
pruefe(!noahLogin.sitzung, 'Mit zurückgezogener Einladung kommt Noah nicht rein')

console.log('— Entfernen')
const selbst = await leute(leitung.sitzung, { aktion: 'entfernen', person_id: leitungPerson.data.id })
pruefe(selbst.status === 409 && /selbst/.test(selbst.body.fehler ?? ''), 'Leitung kann sich nicht selbst entfernen', JSON.stringify(selbst.body))
const weg = await leute(leitung.sitzung, { aktion: 'entfernen', person_id: ein.body.person_id })
pruefe(weg.status === 200, 'Leitung entfernt Lena', JSON.stringify(weg.body))
const lenaSieht = await lena.c.from('personen').select('id')
pruefe((lenaSieht.data ?? []).length === 0, 'Lena sieht sofort nichts mehr, obwohl sie noch angemeldet ist')
const lenaNeu = await anmelden(LENA_NEU)
pruefe(!lenaNeu.sitzung, 'Lena kann sich nicht neu anmelden (Konto gesperrt)')
const lenaVerlaengern = await lena.c.auth.refreshSession()
pruefe(!lenaVerlaengern.data.session, 'Lenas Anmeldung lässt sich nicht verlängern')

console.log('— Wieder aufnehmen')
const nochmalAktiv = await leute(leitung.sitzung, { aktion: 'einladen', name: 'Nochmal Leitung', email: LEITUNG })
pruefe(nochmalAktiv.status === 409 && /gehört schon zu/.test(nochmalAktiv.body.fehler ?? ''), 'Adresse einer aktiven Person kann man nicht nochmal einladen', JSON.stringify(nochmalAktiv.body))
const zurueckLena = await leute(leitung.sitzung, { aktion: 'einladen', name: 'Lena', email: LENA_NEU })
pruefe(zurueckLena.status === 200 && zurueckLena.body.person_id === ein.body.person_id, 'Entfernte Person wird beim Einladen wieder aufgenommen (gleiche Person)', JSON.stringify(zurueckLena.body))
const lenaWieder = await admin.from('personen').select('entfernt_am, auth_user_id').eq('id', ein.body.person_id).single()
pruefe(lenaWieder.data?.entfernt_am === null && !!lenaWieder.data?.auth_user_id, 'Lena ist nicht mehr entfernt und hat ein neues Konto')
const lenaWiederDa = await anmelden(LENA_NEU)
pruefe(!!lenaWiederDa.sitzung, 'Lena kann sich wieder anmelden')

// Endgültig löschen (05.12.2026): nur entfernte Personen, nur Leitung
const ida = await leute(leitung.sitzung, { aktion: 'einladen', name: 'Ida', email: 'ida@e2e.invalid', ist_leitung: false, ist_technik: false })
const idaKonto = (await admin.from('personen').select('auth_user_id').eq('id', ida.body.person_id).single()).data?.auth_user_id
const idaZuFrueh = await leute(leitung.sitzung, { aktion: 'endgueltig_loeschen', person_id: ida.body.person_id })
pruefe(idaZuFrueh.status === 409, 'Aktive Mitglieder lassen sich nicht endgültig löschen', `Status ${idaZuFrueh.status}`)
await leute(leitung.sitzung, { aktion: 'entfernen', person_id: ida.body.person_id })
const idaLena = await leute(lenaWiederDa.sitzung, { aktion: 'endgueltig_loeschen', person_id: ida.body.person_id })
pruefe(idaLena.status === 403, 'Mitglieder löschen niemanden endgültig', `Status ${idaLena.status}`)
const idaWeg = await leute(leitung.sitzung, { aktion: 'endgueltig_loeschen', person_id: ida.body.person_id })
pruefe(idaWeg.status === 200, 'Leitung löscht eine entfernte Person endgültig', JSON.stringify(idaWeg.body))
const idaRest = await admin.from('personen').select('id').eq('id', ida.body.person_id)
const idaMail = await admin.from('personen_emails').select('person_id').eq('email', 'ida@e2e.invalid')
const idaAuth = idaKonto ? await admin.auth.admin.getUserById(idaKonto) : null
pruefe((idaRest.data ?? []).length === 0 && (idaMail.data ?? []).length === 0 && (!!idaAuth?.error || !idaAuth?.data?.user),
  '… Person, Mail-Adresse und Anmelde-Konto sind weg')
const idaNeu = await leute(leitung.sitzung, { aktion: 'einladen', name: 'Ida', email: 'ida@e2e.invalid', ist_leitung: false, ist_technik: false })
pruefe(idaNeu.status === 200, '… und sie kann später ganz neu eingeladen werden', JSON.stringify(idaNeu.body))
const altSitzung = await lena.c.auth.refreshSession()
pruefe(!altSitzung.data.session, 'Die alte Anmeldung von vor dem Entfernen bleibt ungültig')

console.log('— Rollen')
// Testdaten (seed.sql) enthalten weitere Leitungen; für diese Prüfung ist E2E Leitung die einzige
await admin.from('personen').update({ ist_leitung: false }).neq('id', leitungPerson.data.id)
const letzte = await leitung.c.from('personen').update({ ist_leitung: false }).eq('id', leitungPerson.data.id)
pruefe(/mindestens eine Leitung/.test(letzte.error?.message ?? ''), 'Die letzte Leitung kann ihre Rolle nicht abgeben', letzte.error?.message)

console.log('— Erinnerungen (Server-Funktion „erinnerungen“)')
async function erinnerungen(kopf, body) {
  const r = await fetch(`${API}/functions/v1/erinnerungen`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...kopf },
    body: JSON.stringify(body),
  })
  return { status: r.status, body: await r.json().catch(() => ({})) }
}
const alsLeitung = { apikey: OEFFENTLICH, Authorization: `Bearer ${leitung.sitzung.access_token}` }
const sch = await erinnerungen(alsLeitung, { aktion: 'schluessel' })
pruefe(sch.status === 200 && /^[A-Za-z0-9_-]{80,90}$/.test(sch.body.schluessel ?? ''), 'App bekommt den öffentlichen Schlüssel zum Einschalten', JSON.stringify(sch.body))
const sch2 = await erinnerungen(alsLeitung, { aktion: 'schluessel' })
pruefe(sch2.body.schluessel === sch.body.schluessel, 'Der Schlüssel wird nur einmal erzeugt und bleibt gleich')
const ohneGeraet = await erinnerungen(alsLeitung, { aktion: 'test' })
pruefe(ohneGeraet.status === 409, '„Erinnerung testen“ ohne eingeschaltetes Gerät gibt einen verständlichen Hinweis', JSON.stringify(ohneGeraet.body))
const anon = await erinnerungen({ apikey: OEFFENTLICH }, { aktion: 'schluessel' })
pruefe(anon.status === 401, 'Ohne Anmeldung gibt es keinen Schlüssel', `Status ${anon.status}`)
const fremdJob = await erinnerungen({ apikey: OEFFENTLICH, Authorization: `Bearer ${leitung.sitzung.access_token}` }, { aktion: 'taeglich' })
pruefe(fremdJob.status === 401, 'Den täglichen Lauf startet nur der Server (nicht die App)', `Status ${fremdJob.status}`)
const abo = await leitung.c.rpc('push_abo_speichern', { p_endpoint: 'https://push.example.invalid/e2e', p_p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', p_auth: 'tBHItJI5svbpez7KI4CCXg', p_geraet: 'E2E' })
pruefe(!abo.error, 'Leitung schaltet Erinnerungen auf einem Gerät ein', abo.error?.message)
const unzustellbar = await erinnerungen(alsLeitung, { aktion: 'test' })
pruefe(unzustellbar.status === 502, 'Nicht erreichbares Gerät führt zu einer klaren Meldung statt Absturz', JSON.stringify(unzustellbar.body))
// Eine Aufgabe für die Leitung, heute fällig
const heute = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date())
const va = await admin.from('veranstaltungen').insert({ titel: 'E2E Erinnerung', datum: heute, leitung_id: leitungPerson.data.id, erstellt_von: leitungPerson.data.id }).select('id').single()
const auf = await admin.from('aufgaben').insert({ veranstaltung_id: va.data?.id, titel: 'E2E heute fällig', person_id: leitungPerson.data.id, faellig_am: heute }).select('id').single()
pruefe(!va.error && !auf.error, 'Testaufgabe (heute fällig) angelegt', va.error?.message ?? auf.error?.message)
const lauf1 = await erinnerungen({ apikey: GEHEIM }, { aktion: 'taeglich' })
pruefe(lauf1.status === 200 && lauf1.body.heute >= 1, 'Täglicher Lauf findet die heute fällige Aufgabe', JSON.stringify(lauf1.body))
const lauf2 = await erinnerungen({ apikey: GEHEIM }, { aktion: 'taeglich' })
pruefe(lauf2.status === 200 && lauf2.body.heute === 0, 'Ein zweiter Lauf am selben Tag schickt nichts doppelt', JSON.stringify(lauf2.body))
const gemerkt = await admin.from('erinnerungen_gesendet').select('art').eq('bezug', auf.data?.id)
pruefe((gemerkt.data ?? []).some((x) => x.art === 'heute'), 'Verschickte Erinnerung ist vermerkt')
const nm1 = await erinnerungen({ apikey: GEHEIM }, { aktion: 'taeglich', durchgang: 'nachmittags' })
pruefe(nm1.status === 200 && nm1.body.nm_heute >= 1 && nm1.body.heute === 0, 'Nachmittags kommt nochmal eine Erinnerung für heute Fälliges', JSON.stringify(nm1.body))
const nm2 = await erinnerungen({ apikey: GEHEIM }, { aktion: 'taeglich', durchgang: 'nachmittags' })
pruefe(nm2.status === 200 && nm2.body.nm_heute === 0, 'Auch nachmittags nichts doppelt', JSON.stringify(nm2.body))
const adr = await admin.from('app_schluessel').select('wert').eq('name', 'funktion_url').maybeSingle()
pruefe(/\/functions\/v1\/erinnerungen$/.test(adr.data?.wert ?? ''), 'Die Funktion trägt ihre Adresse für den Zeitplan in der Datenbank ein', adr.data?.wert)
const tok = await admin.from('app_schluessel').select('wert').eq('name', 'job_token').maybeSingle()
const mitToken = await erinnerungen({ 'x-juki-job': tok.data?.wert ?? '' }, { aktion: 'taeglich', durchgang: 'nachmittags' })
pruefe(mitToken.status === 200, 'Der Zeitplan der Datenbank darf den Lauf starten (eigener Ausweis)', JSON.stringify(mitToken.body))
const falschToken = await erinnerungen({ 'x-juki-job': 'falsch' }, { aktion: 'taeglich' })
pruefe(falschToken.status === 401, 'Mit falschem Ausweis geht es nicht', `Status ${falschToken.status}`)

console.log('— Mails an Ansprechpersonen (Server-Funktion „mails“)')
async function mailsAufruf(sitzung, body) {
  const r = await fetch(`${API}/functions/v1/mails`, {
    method: 'POST',
    headers: { apikey: OEFFENTLICH, 'Content-Type': 'application/json', ...(sitzung ? { Authorization: `Bearer ${sitzung.access_token}` } : {}) },
    body: JSON.stringify(body),
  })
  return { status: r.status, body: await r.json().catch(() => ({})) }
}
async function mailDetail(id) {
  return await (await fetch(`${MAILPIT}/api/v1/message/${id}`)).json()
}
const KONTAKT = 'kontakt@e2e.invalid'
const probeMail = await mailsAufruf(leitung.sitzung, { aktion: 'test' })
const probeKam = probeMail.status === 200 ? await warteAufMail(LEITUNG, 'Probe-Mail', 0) : null
pruefe(!!probeKam, 'Leitung schickt sich eine Probe-Mail (Mailversand funktioniert)', JSON.stringify(probeMail.body))
const ohneAnmeldung = await mailsAufruf(null, { aktion: 'test' })
pruefe(ohneAnmeldung.status === 401, 'Ohne Anmeldung verschickt die Funktion nichts', `Status ${ohneAnmeldung.status}`)
const lenaMail = await mailsAufruf(lena.sitzung, { aktion: 'test' })
pruefe([401, 403].includes(lenaMail.status), 'Entfernte Personen können keine Mails verschicken', `Status ${lenaMail.status}`)

// Anfrage von außen mit Ansprechperson; die E2E-Leitung ist auch Technik
await admin.from('personen').update({ ist_technik: true }).eq('id', leitungPerson.data.id)
const bald = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date(Date.now() + 10 * 864e5))
const anf = await admin.from('veranstaltungen').insert({ titel: 'E2E Gemeindefest', datum: bald, art: 'anfrage', sichtbarkeit: 'technik', leitung_id: leitungPerson.data.id, erstellt_von: leitungPerson.data.id }).select('id').single()
const anfId = anf.data?.id
await admin.from('ansprechpersonen').insert({ veranstaltung_id: anfId, name: 'Frau Test', email: KONTAKT })
await admin.from('technik_anfragen').insert({ veranstaltung_id: anfId, beschreibung: 'Ton für eine Band' })
pruefe(!anf.error, 'Anfrage von außen mit Ansprechperson angelegt', anf.error?.message)

const annehmen = await leitung.c.from('technik_anfragen').update({ status: 'angenommen', zustaendig_id: leitungPerson.data.id }).eq('veranstaltung_id', anfId)
const st1 = await mailsAufruf(leitung.sitzung, { aktion: 'status', veranstaltung_id: anfId })
const annahmeMail = await warteAufMail(KONTAKT, 'angenommen', 0)
pruefe(!annehmen.error && st1.status === 200 && st1.body.gesendet === true && !!annahmeMail, 'Angenommen → Ansprechperson bekommt automatisch eine Mail', JSON.stringify(st1.body))
if (annahmeMail) {
  const t = await mailText(annahmeMail.ID)
  pruefe(t.includes('Hallo Frau Test') && t.includes('E2E Leitung') && t.includes('E2E Gemeindefest'), 'Die Mail nennt Anrede, Veranstaltung und wer sich kümmert', t.slice(0, 300))
}
const st2 = await mailsAufruf(leitung.sitzung, { aktion: 'status', veranstaltung_id: anfId })
pruefe(st2.status === 200 && st2.body.gesendet === false && (await zaehle(KONTAKT, 'angenommen')) === 1, 'Dieselbe Mail geht nicht doppelt raus', JSON.stringify(st2.body))

const rf = await mailsAufruf(leitung.sitzung, { aktion: 'rueckfrage', veranstaltung_id: anfId, text: 'Wie viele Mikros braucht ihr?' })
const rfMail = await warteAufMail(KONTAKT, 'Rückfrage', 0)
pruefe(rf.status === 200 && !!rfMail, 'Rückfrage per Mail geht an die Ansprechperson', JSON.stringify(rf.body))
if (rfMail) {
  const det = await mailDetail(rfMail.ID)
  pruefe((det.ReplyTo ?? []).some((x) => x.Address === LEITUNG), 'Antworten auf die Rückfrage gehen an den Techniker (Antwort-an)', JSON.stringify(det.ReplyTo))
}
const leer = await mailsAufruf(leitung.sitzung, { aktion: 'rueckfrage', veranstaltung_id: anfId, text: '  ' })
pruefe(leer.status === 400, 'Leere Rückfrage wird abgelehnt', `Status ${leer.status}`)

const prot = await admin.from('leih_protokolle').insert({ veranstaltung_id: anfId, art: 'ausgabe', name: 'Frau Test', unterschrift_pfad: 'protokolle/e2e.png', teile_text: '2× Funkmikro', erstellt_von: leitungPerson.data.id }).select('id').single()
const pm = await mailsAufruf(leitung.sitzung, { aktion: 'protokoll', protokoll_id: prot.data?.id })
const pmMail = await warteAufMail(KONTAKT, 'Leih-Protokoll', 0)
pruefe(pm.status === 200 && !!pmMail && (await mailText(pmMail.ID)).includes('2× Funkmikro'), 'Leih-Protokoll geht per Mail an die Ansprechperson', JSON.stringify(pm.body))
const pm2 = await mailsAufruf(leitung.sitzung, { aktion: 'protokoll', protokoll_id: prot.data?.id })
pruefe(pm2.status === 200 && pm2.body.gesendet === false, 'Das Protokoll geht nur einmal raus', JSON.stringify(pm2.body))

// Rückgabe: Die Mail listet jedes Teil mit Zustand (Nachweis für die Ansprechperson)
const teileE2e = await admin.from('teile').insert([{ name: 'E2E Funkmikro', kategorie: 'Ton', anzahl: 4 }, { name: 'E2E Box', kategorie: 'Ton', anzahl: 2 }]).select('id, name')
const tid = (n) => teileE2e.data?.find((x) => x.name === n)?.id
// (alle Zeilen mit denselben Feldern, sonst setzt die Schnittstelle fehlende auf leer)
const resE2e = await admin.from('reservierungen').insert([
  { veranstaltung_id: anfId, teil_id: tid('E2E Funkmikro'), anzahl: 2, raus: true, zurueck: true, beschaedigt: false },
  { veranstaltung_id: anfId, teil_id: tid('E2E Box'), anzahl: 2, raus: true, zurueck: true, beschaedigt: true },
])
pruefe(!teileE2e.error && !resE2e.error, 'Teile verplant und zurückgegeben (eins beschädigt)', teileE2e.error?.message ?? resE2e.error?.message)
const rprot = await admin.from('leih_protokolle').insert({ veranstaltung_id: anfId, art: 'rueckgabe', name: 'Frau Test', unterschrift_pfad: 'protokolle/e2e2.png', teile_text: '2× E2E Funkmikro, 2× E2E Box (1× beschädigt zurück)', kopie_an: 'kopie-e2e@juki-test.invalid', erstellt_von: leitungPerson.data.id }).select('id').single()
const rm = await mailsAufruf(leitung.sitzung, { aktion: 'protokoll', protokoll_id: rprot.data?.id })
const rmMail = await warteAufMail(KONTAKT, 'Rückgabe bestätigt', 0)
const rmText = rmMail ? await mailText(rmMail.ID) : ''
pruefe(rm.status === 200 && rmText.includes('2× E2E Funkmikro – vollständig zurück') && rmText.includes('2× E2E Box – zurück, 1× beschädigt') && rmText.includes('beschädigt zurück (siehe Liste)'),
  'Rückgabe-Mail listet jedes Teil mit Zustand (vollständig / beschädigt)', rmText.slice(0, 600) || JSON.stringify(rm.body))
const kopieMail = await warteAufMail('kopie-e2e@juki-test.invalid', 'Rückgabe bestätigt', 0)
const kopieText = kopieMail ? await mailText(kopieMail.ID) : ''
pruefe(!!kopieMail && kopieText.includes('Hallo Frau Test') && !kopieText.includes(KONTAKT),
  'Kopie des Protokolls geht als eigene Mail an die unterschreibende Person', kopieText.slice(0, 300) || 'keine Kopie angekommen')

const ablehnen = await leitung.c.from('technik_anfragen').update({ status: 'abgelehnt', ablehnungsgrund: 'An dem Tag ist alles verliehen.' }).eq('veranstaltung_id', anfId)
const st3 = await mailsAufruf(leitung.sitzung, { aktion: 'status', veranstaltung_id: anfId })
const absage = await warteAufMail(KONTAKT, 'abgesagt', 0)
pruefe(!ablehnen.error && st3.status === 200 && !!absage && (await mailText(absage.ID)).includes('alles verliehen'), 'Abgelehnt → Mail mit Begründung', JSON.stringify(st3.body))

const verlauf = await leitung.c.from('anfrage_mails').select('art').eq('veranstaltung_id', anfId).order('erstellt_am')
pruefe((verlauf.data ?? []).map((x) => x.art).join(',') === 'annahme,rueckfrage,protokoll,protokoll,absage', 'Alle verschickten Mails stehen im Mailverlauf der Anfrage', JSON.stringify(verlauf.data))
const erfunden = await leitung.c.from('anfrage_mails').insert({ veranstaltung_id: anfId, art: 'zusage', text: 'erfunden' })
pruefe(!!erfunden.error, 'Aus der App lässt sich keine verschickte Mail erfinden')
const antwort = await leitung.c.from('anfrage_mails').insert({ veranstaltung_id: anfId, art: 'antwort', text: 'Zwei Mikros reichen.' })
pruefe(!antwort.error, 'Antwort der Ansprechperson lässt sich übernehmen', antwort.error?.message)

console.log('— Gast-Zugang für Gemeinden (Server-Funktion „gaeste“)')
async function gaeste(sitzung, body) {
  const r = await fetch(`${API}/functions/v1/gaeste`, {
    method: 'POST',
    headers: { apikey: OEFFENTLICH, 'Content-Type': 'application/json', ...(sitzung ? { Authorization: `Bearer ${sitzung.access_token}` } : {}) },
    body: JSON.stringify(body),
  })
  return { status: r.status, body: await r.json().catch(() => ({})) }
}
async function alsGast(code) {
  const r = await gaeste(null, { aktion: 'anmelden', code })
  if (r.status !== 200) return { r, c: null }
  const c = neuerClient()
  const v = await c.auth.verifyOtp({ token_hash: r.body.token_hash, type: 'magiclink' })
  return { r, c: v.data.session ? c : null, fehler: v.error?.message }
}
const fest = await admin.from('veranstaltungen').insert({ titel: 'E2E Ökumenisches Fest', datum: bald, leitung_id: leitungPerson.data.id, erstellt_von: leitungPerson.data.id }).select('id').single()
const freieAufgabe = await admin.from('aufgaben').insert({ veranstaltung_id: fest.data?.id, titel: 'E2E Kuchen backen', faellig_am: bald }).select('id').single()
const neuG = await gaeste(leitung.sitzung, { aktion: 'anlegen', name: 'E2E St. Josef', veranstaltung_id: fest.data?.id })
pruefe(neuG.status === 200 && /^JUKI-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(neuG.body.code ?? '') && neuG.body.eingeladen === true,
  'Leitung legt eine Gemeinde an, bekommt den Code und lädt sie gleich ein', JSON.stringify(neuG.body))
const gDoppelt = await gaeste(leitung.sitzung, { aktion: 'anlegen', name: 'e2e st. josef' })
pruefe(gDoppelt.status === 409, 'Dieselbe Gemeinde lässt sich nicht doppelt anlegen', JSON.stringify(gDoppelt.body))
const ohneLogin = await gaeste(null, { aktion: 'anlegen', name: 'Hack' })
pruefe(ohneLogin.status === 401, 'Ohne Anmeldung legt niemand Gemeinden an', `Status ${ohneLogin.status}`)

// Willkommens-Mail (05.12.2026): mit Mail-Adresse angelegt → Code, Link und Anleitung per Mail
const WILLKOMMEN = 'gemeinde-paul@e2e.invalid'
const gMail = await gaeste(leitung.sitzung, { aktion: 'anlegen', name: 'E2E St. Paul', email: WILLKOMMEN })
pruefe(gMail.status === 200 && gMail.body.mail_an === WILLKOMMEN, 'Gemeinde mit Mail-Adresse anlegen schickt die Willkommens-Mail', JSON.stringify(gMail.body))
const wMail = await warteAufMail(WILLKOMMEN, 'Willkommen im JuKi Planer', 0, 30)
pruefe(!!wMail, 'Die Willkommens-Mail kommt an')
if (wMail) {
  const wText = await mailText(wMail.ID)
  pruefe(wText.includes(gMail.body.code) && wText.includes('Gast einer Gemeinde? Mit Zugangscode anmelden') && /anleitung-gemeinden\.pdf|als PDF an/.test(wText),
    'Die Mail enthält Zugangscode, Anleitung und die PDF (oder ihren Link)', wText.slice(0, 400))
}
const wNochmal = await gaeste(leitung.sitzung, { aktion: 'willkommen', gemeinde_id: gMail.body.gemeinde_id })
pruefe(wNochmal.status === 200 && (await warteAufMail(WILLKOMMEN, 'Willkommen im JuKi Planer', 1, 30)), 'Leitung kann die Willkommens-Mail nochmal senden', JSON.stringify(wNochmal.body))
const wLena = await gaeste(lenaWiederDa.sitzung, { aktion: 'willkommen', gemeinde_id: gMail.body.gemeinde_id })
pruefe(wLena.status === 403, 'Mitglieder schicken keine Willkommens-Mails', `Status ${wLena.status}`)

// Einladungs-Mail (05.12.2026): Gemeinde zu einer Veranstaltung eingeladen → Datenbank stößt die Mail an
const doppelWillkommen = await zaehle(WILLKOMMEN, 'Willkommen im JuKi Planer')
await admin.from('gemeinde_kontakte').update({ willkommen_am: '2026-01-01T10:00:00Z' }).eq('gemeinde_id', gMail.body.gemeinde_id) // „schon länger willkommen“
const ladeEin = await leitung.c.from('veranstaltung_gemeinden').insert({ veranstaltung_id: fest.data?.id, gemeinde_id: gMail.body.gemeinde_id })
pruefe(!ladeEin.error, 'Leitung lädt St. Paul zum Fest ein', ladeEin.error?.message)
const eMail = await warteAufMail(WILLKOMMEN, 'Einladung: E2E Ökumenisches Fest', 0, 30)
pruefe(!!eMail, 'Die Gemeinde bekommt eine Einladungs-Mail zur Veranstaltung')
if (eMail) {
  const eText = await mailText(eMail.ID)
  pruefe(eText.includes(`/veranstaltungen/${fest.data?.id}`) && !eText.includes(gMail.body.code), 'Die Einladung verlinkt die Veranstaltung und schickt den Code nicht nochmal', eText.slice(0, 300))
}
pruefe((await zaehle(WILLKOMMEN, 'Willkommen im JuKi Planer')) === doppelWillkommen, 'Wer schon willkommen war, bekommt keine zweite Willkommens-Mail')
const hatMail = await leitung.c.rpc('gemeinde_hat_mail', { p_gemeinde: gMail.body.gemeinde_id })
pruefe(hatMail.data === true, 'Die App erfährt, ob eine Mail-Adresse hinterlegt ist (ohne die Adresse)')

// Gemeinde löschen (05.12.2026): z. B. Einzelperson, die nur einmal dabei war
const einmal = await gaeste(leitung.sitzung, { aktion: 'anlegen', name: 'E2E Einmal-Gast', veranstaltung_id: fest.data?.id })
const einmalGast = await alsGast(einmal.body.code)
const einmalAufgabe = await admin.from('aufgaben').insert({ veranstaltung_id: fest.data?.id, titel: 'E2E Deko', faellig_am: bald, gemeinde_id: einmal.body.gemeinde_id }).select('id').single()
const einmalKonto = (await admin.from('gemeinden').select('auth_user_id').eq('id', einmal.body.gemeinde_id).single()).data?.auth_user_id
pruefe(!!einmalGast.c && !!einmalKonto && !einmalAufgabe.error, 'Einmal-Gast ist angemeldet und hat eine Aufgabe', einmalAufgabe.error?.message)
const loeschLena = await gaeste(lenaWiederDa.sitzung, { aktion: 'loeschen', gemeinde_id: einmal.body.gemeinde_id })
pruefe(loeschLena.status === 403, 'Mitglieder löschen keine Gemeinden', `Status ${loeschLena.status}`)
const loesch = await gaeste(leitung.sitzung, { aktion: 'loeschen', gemeinde_id: einmal.body.gemeinde_id })
pruefe(loesch.status === 200, 'Leitung löscht eine Gemeinde', JSON.stringify(loesch.body))
const nochDa = await admin.from('gemeinden').select('id').eq('id', einmal.body.gemeinde_id)
pruefe((nochDa.data ?? []).length === 0, '… die Gemeinde ist weg')
const kontoDa = einmalKonto ? await admin.auth.admin.getUserById(einmalKonto) : null
pruefe(!!kontoDa?.error || !kontoDa?.data?.user, '… das Gast-Konto ist gelöscht')
const einmalCode = await gaeste(null, { aktion: 'anmelden', code: einmal.body.code })
pruefe(einmalCode.status === 401, '… der Code gilt nicht mehr', `Status ${einmalCode.status}`)
const freiWieder = await admin.from('aufgaben').select('gemeinde_id').eq('id', einmalAufgabe.data?.id).single()
pruefe(!!freiWieder.data && freiWieder.data.gemeinde_id === null, '… ihre Aufgabe ist wieder frei')

// Gemeinde stellt selbst eine Anfrage, Leitung fragt nach und verteilt (05.12.2026)
const paulGast = await alsGast(gMail.body.code)
pruefe(!!paulGast.c, 'St. Paul meldet sich mit Code an', paulGast.fehler ?? JSON.stringify(paulGast.r?.body))
if (paulGast.c) {
  const eingangVorher = await zaehle(WILLKOMMEN, 'Anfrage eingegangen')
  const ga = await paulGast.c.rpc('gast_anfrage_eintragen', { p_titel: 'E2E Krippenspiel', p_datum: bald, p_ort: 'Gemeindehaus', p_was: '2 Mikros, Boxen', p_technik: true, p_helfende: null, p_kontakt_name: null, p_kontakt_handy: null, p_beginn: '16:00', p_da_ab: '14:00', p_da_bis: '18:30' })
  pruefe(!ga.error && !!ga.data, 'Gemeinde stellt in der App eine Anfrage', ga.error?.message)
  const gaId = ga.data
  pruefe(!!(await warteAufMail(WILLKOMMEN, 'Anfrage eingegangen', eingangVorher, 30)), 'Die Gemeinde bekommt eine Eingangsbestätigung per Mail')
  const gaV = await admin.from('veranstaltungen').select('anfrage_status, anfrage_gemeinde').eq('id', gaId).maybeSingle()
  pruefe(gaV.data?.anfrage_status === 'offen' && gaV.data?.anfrage_gemeinde === gMail.body.gemeinde_id, '… die Anfrage ist offen und wartet auf die Leitung')

  const rfVorher = await zaehle(WILLKOMMEN, 'Rückfrage zu eurer Anfrage')
  const rfG = await mailsAufruf(leitung.sitzung, { aktion: 'rueckfrage', veranstaltung_id: gaId, text: 'Ab wann braucht ihr Aufbau?' })
  pruefe(rfG.status === 200 && rfG.body.gesendet === true, 'Leitung stellt der Gemeinde vor dem Verteilen eine Rückfrage', JSON.stringify(rfG.body))
  const rfMail = await warteAufMail(WILLKOMMEN, 'Rückfrage zu eurer Anfrage', rfVorher, 20)
  const rfText = rfMail ? await mailText(rfMail.ID) : ''
  pruefe(rfText.includes('Ab wann braucht ihr Aufbau?') && rfText.includes(`/veranstaltungen/${gaId}`), '… sie kommt per Mail mit Link zum Antworten in der App', rfText.slice(0, 300))
  const offen = await paulGast.c.rpc('gast_offene_rueckfragen')
  pruefe((offen.data ?? []).includes(gaId), '… und steht in der App der Gemeinde')
  const ant = await paulGast.c.rpc('gast_antworten', { p_veranstaltung: gaId, p_text: 'Ab 14 Uhr' })
  pruefe(!ant.error, 'Gemeinde antwortet in der App', ant.error?.message)
  const verlauf = await leitung.c.from('anfrage_mails').select('art, text, gemeinde_id').eq('veranstaltung_id', gaId).order('erstellt_am')
  pruefe((verlauf.data ?? []).some((m) => m.art === 'antwort' && m.gemeinde_id === gMail.body.gemeinde_id), 'Leitung sieht die Antwort im Verlauf', JSON.stringify(verlauf.data))

  const vt = await leitung.c.rpc('anfrage_verteilen', { p_veranstaltung: gaId, p_technik: true, p_helfende: null })
  const gaT = await admin.from('technik_anfragen').select('angefragt_von_gemeinde, status').eq('veranstaltung_id', gaId).maybeSingle()
  pruefe(!vt.error && gaT.data?.angefragt_von_gemeinde === gMail.body.gemeinde_id && gaT.data?.status === 'angefragt', 'Leitung verteilt an die Technik', vt.error?.message)

  const anVorher = await zaehle(WILLKOMMEN, 'Technik-Anfrage angenommen')
  await leitung.c.from('technik_anfragen').update({ status: 'angenommen', zustaendig_id: leitungPerson.data.id }).eq('veranstaltung_id', gaId)
  const st = await mailsAufruf(leitung.sitzung, { aktion: 'status', veranstaltung_id: gaId })
  pruefe(st.status === 200 && st.body.gesendet === true && !!(await warteAufMail(WILLKOMMEN, 'Technik-Anfrage angenommen', anVorher, 20)),
    'Annahme geht per Mail an die Gemeinde (ohne eigene Ansprechperson)', JSON.stringify(st.body))

  const ga2 = await paulGast.c.rpc('gast_anfrage_eintragen', { p_titel: 'E2E Gemeindefest', p_datum: bald, p_ort: '', p_was: '4 Leute für den Aufbau', p_technik: false, p_helfende: 4, p_beginn: '15:00', p_da_ab: '13:00' })
  const abVorher = await zaehle(WILLKOMMEN, 'leider nicht möglich')
  const ab = await leitung.c.rpc('anfrage_ablehnen', { p_veranstaltung: ga2.data, p_grund: 'An dem Tag sind alle verplant' })
  const abMail = await warteAufMail(WILLKOMMEN, 'leider nicht möglich', abVorher, 30)
  const abText = abMail ? await mailText(abMail.ID) : ''
  pruefe(!ga2.error && !ab.error && abText.includes('An dem Tag sind alle verplant'), 'Ablehnen schickt der Gemeinde die Begründung per Mail', ga2.error?.message ?? ab.error?.message ?? abText.slice(0, 200))
}
const gFalsch = await gaeste(null, { aktion: 'anmelden', code: 'JUKI-AAAA-BBBB-CCCC' })
pruefe(gFalsch.status === 401, 'Ein falscher Code wird abgelehnt', JSON.stringify(gFalsch.body))

const g1 = await alsGast(neuG.body.code?.toLowerCase().replace(/-/g, ' '))
pruefe(!!g1.c, 'Gast meldet sich mit dem Code an (auch klein geschrieben und mit Leerzeichen)', JSON.stringify(g1.r.body) + (g1.fehler ?? ''))
if (g1.c) {
  const sieht = await g1.c.from('veranstaltungen').select('titel')
  const titel = (sieht.data ?? []).map((x) => x.titel)
  pruefe(titel.length === 1 && titel[0] === 'E2E Ökumenisches Fest', 'Gast sieht nur die Veranstaltung, zu der die Gemeinde eingeladen ist', JSON.stringify(titel))
  const uebern = await g1.c.from('aufgaben').update({ gemeinde_id: neuG.body.gemeinde_id, person_id: null }).eq('id', freieAufgabe.data?.id).select('id')
  pruefe(!uebern.error && uebern.data?.length === 1, 'Gast übernimmt eine freie Aufgabe für die Gemeinde', uebern.error?.message)
  const kom = await g1.c.from('kommentare').insert({ aufgabe_id: freieAufgabe.data?.id, text: 'Wir bringen zwei Kuchen.' })
  pruefe(!kom.error, 'Gast kommentiert die Aufgabe', kom.error?.message)
  const mails = await g1.c.from('personen_emails').select('email')
  pruefe((mails.data ?? []).length === 0, 'Gast sieht keine E-Mail-Adressen')
}
const codes = await leitung.c.rpc('gemeinde_zugaenge')
pruefe((codes.data ?? []).some((x) => x.code === neuG.body.code), 'Leitung sieht den Code unter „Gemeinden“')
if (g1.c) {
  const stand = await leitung.c.rpc('gemeinde_geraete')
  const zeile = (stand.data ?? []).find((x) => x.gemeinde_id === neuG.body.gemeinde_id)
  pruefe(zeile?.geraete >= 1 && zeile?.aktiv_30_tage >= 1 && !!zeile?.zuletzt_aktiv, 'Leitung sieht, dass die Gemeinde angemeldet ist', stand.error?.message ?? JSON.stringify(zeile))
  const gast = await g1.c.rpc('gemeinde_geraete')
  pruefe((gast.data ?? []).length === 0, 'Gast sieht keine Geräte-Zahlen')
}

const nc = await gaeste(leitung.sitzung, { aktion: 'neuer_code', gemeinde_id: neuG.body.gemeinde_id })
pruefe(nc.status === 200 && nc.body.code !== neuG.body.code, 'Leitung erzeugt einen neuen Code', JSON.stringify(nc.body))
const alt = await gaeste(null, { aktion: 'anmelden', code: neuG.body.code })
pruefe(alt.status === 401, 'Der alte Code gilt nicht mehr', `Status ${alt.status}`)
if (g1.c) {
  const nachher = await g1.c.from('veranstaltungen').select('id')
  pruefe(!!nachher.error || (nachher.data ?? []).length === 0, 'Wer mit dem alten Code angemeldet war, sieht nichts mehr')
}
const g2 = await alsGast(nc.body.code)
pruefe(!!g2.c, 'Mit dem neuen Code klappt die Anmeldung', JSON.stringify(g2.r.body))
if (g2.c) {
  const auf = await g2.c.from('aufgaben').select('titel, gemeinde_id').eq('id', freieAufgabe.data?.id).maybeSingle()
  pruefe(auf.data?.gemeinde_id === neuG.body.gemeinde_id, 'Übernommene Aufgaben bleiben bei der Gemeinde (neues Konto, gleiche Gemeinde)')
}
// Paket 3b: neuer Kommentar → Gemeinde bekommt eine Mail (Auslöser in der Datenbank → Funktion „erinnerungen“)
const GEMEINDE_MAIL = 'gemeinde-josef@e2e.invalid'
const kontakt = await leitung.c.from('gemeinde_kontakte').upsert({ gemeinde_id: neuG.body.gemeinde_id, email: GEMEINDE_MAIL })
pruefe(!kontakt.error, 'Leitung trägt die Mail-Adresse der Gemeinde ein', kontakt.error?.message)
if (g2.c) {
  const sichtbar = await g2.c.from('gemeinde_kontakte').select('email')
  pruefe((sichtbar.data ?? []).length === 0, 'Die Gemeinde selbst sieht die Kontakt-Adressen nicht')
}
const vorher = await zaehle(GEMEINDE_MAIL, 'Neuer Kommentar')
const kLeitung = await leitung.c.from('kommentare').insert({ aufgabe_id: freieAufgabe.data?.id, text: 'Super, danke! Bitte bis Freitag Bescheid geben.' }).select('id').single()
pruefe(!kLeitung.error, 'Leitung antwortet auf den Kommentar der Gemeinde', kLeitung.error?.message)
const kMail = await warteAufMail(GEMEINDE_MAIL, 'Neuer Kommentar', vorher, 30)
pruefe(!!kMail, 'Die Gemeinde bekommt sofort eine Mail zum neuen Kommentar')
if (kMail) {
  const t = await mailText(kMail.ID)
  pruefe(t.includes('E2E Kuchen backen') && t.includes('Bitte bis Freitag Bescheid geben.') && t.includes('/veranstaltungen/'),
    'Die Mail nennt Aufgabe, Kommentar und den Link zur App', t.slice(0, 300))
}
const markiert = await admin.from('kommentare').select('benachrichtigt_am').eq('id', kLeitung.data?.id).maybeSingle()
pruefe(!!markiert.data?.benachrichtigt_am, 'Der Kommentar ist als „benachrichtigt“ vermerkt (nur einmal)')
if (g2.c) {
  const nochmal = await zaehle(GEMEINDE_MAIL, 'Neuer Kommentar')
  const kGast = await g2.c.from('kommentare').insert({ aufgabe_id: freieAufgabe.data?.id, text: 'Machen wir!' })
  pruefe(!kGast.error, 'Gast antwortet', kGast.error?.message)
  await pause(5000)
  pruefe((await zaehle(GEMEINDE_MAIL, 'Neuer Kommentar')) === nochmal, 'Wer selbst schreibt, bekommt keine Mail dazu')
}

await leitung.c.from('gemeinden').update({ gesperrt: true }).eq('id', neuG.body.gemeinde_id)
const gesperrt = await gaeste(null, { aktion: 'anmelden', code: nc.body.code })
pruefe(gesperrt.status === 403, 'Gesperrte Gemeinde kann sich nicht anmelden', JSON.stringify(gesperrt.body))
if (g2.c) {
  const nichts = await g2.c.from('veranstaltungen').select('id')
  pruefe((nichts.data ?? []).length === 0, 'Gesperrte Gemeinde sieht sofort nichts mehr')
}

console.log('— Kalender-Datei')
{
  // Ohne Anmeldung und ohne Schlüssel abrufbar (wie ein Link auf dem Handy)
  const q = new URLSearchParams({ t: 'Bandprobe; mit Noten', d: '2026-12-10', z: '19:00', o: 'Gemeindehaus', a: '1440,60', u: 'termin-e2e', l: 'veranstaltungen/x', h: 'https://boese.example' })
  const r = await fetch(`${API}/functions/v1/kalender?${q}`)
  const ics = await r.text()
  pruefe(r.status === 200 && (r.headers.get('content-type') ?? '').startsWith('text/calendar'), 'Kalender-Datei kommt ohne Anmeldung als text/calendar', `${r.status} ${r.headers.get('content-type')} ${ics.slice(0, 200)}`)
  pruefe(ics.includes('DTSTART;TZID=Europe/Berlin:20261210T190000') && ics.includes('SUMMARY:Bandprobe\\; mit Noten') && (ics.match(/BEGIN:VALARM/g) ?? []).length === 2,
    'Kalender-Datei: Uhrzeit mit Zeitzone, Titel, zwei Erinnerungen', ics)
  pruefe(!ics.includes('boese.example') && ics.includes('https://juki-paulus.github.io/planer/veranstaltungen/x'), 'Link im Eintrag zeigt nur auf die JuKi-App', ics)
  const kaputt = await fetch(`${API}/functions/v1/kalender?t=x&d=morgen`)
  pruefe(kaputt.status === 400, 'Unvollständiger Kalender-Link wird abgelehnt', `Status ${kaputt.status}`)
}

console.log('— Abmelden')
await leitung.c.auth.signOut({ scope: 'global' })
const danach = await leute(leitung.sitzung, { aktion: 'einladen', name: 'Y', email: 'y@e2e.invalid' })
pruefe(danach.status === 401, 'Nach „überall abmelden“ gilt die alte Anmeldung nicht mehr', `Status ${danach.status}`)

console.log('— Meine Geräte: Warnmail bei neuer Anmeldung')
{
  const vorher = await zaehle(LEITUNG, 'Neue Anmeldung')
  const zweites = await anmelden(LEITUNG) // nicht die erste Anmeldung → Warnmail
  pruefe(!!zweites.sitzung, 'Leitung meldet sich auf einem weiteren Gerät an', zweites.fehler)
  const geraete = await zweites.c.rpc('meine_geraete')
  pruefe(!geraete.error && (geraete.data ?? []).filter((g) => g.dieses).length === 1, 'Meine Geräte: dieses Gerät wird erkannt', geraete.error?.message)
  // Normalerweise ruft die Datenbank die Funktion jede Minute auf; im Test direkt (mit dem geheimen Schlüssel)
  const lauf = await fetch(`${API}/functions/v1/geraete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: GEHEIM },
    body: JSON.stringify({ aktion: 'neu' }),
  })
  const laufBody = await lauf.json().catch(() => ({}))
  const warn = await warteAufMail(LEITUNG, 'Neue Anmeldung', vorher, 20)
  const warnText = warn ? await mailText(warn.ID) : ''
  pruefe(lauf.status === 200 && !!warn && /Gerät: /.test(warnText) && /nicht-ich#t=/.test(warnText),
    'Warnmail mit Gerät, Uhrzeit und Link „Das war ich nicht“', `${lauf.status} ${JSON.stringify(laufBody)} ${warnText.slice(0, 300)}`)
  const ohne = await fetch(`${API}/functions/v1/geraete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ aktion: 'neu' }) })
  pruefe(ohne.status === 401, 'Ohne Ausweis verschickt die Funktion nichts', `Status ${ohne.status}`)

  const token = warnText.match(/nicht-ich#t=([A-Za-z0-9_-]+)/)?.[1] ?? ''
  const nichtIch = (t) =>
    fetch(`${API}/functions/v1/geraete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ aktion: 'nicht_ich', token: t }) })
  const falschNichtIch = await nichtIch('x'.repeat(43))
  pruefe(falschNichtIch.status === 410, 'Falscher Link „Das war ich nicht“ bewirkt nichts', `Status ${falschNichtIch.status}`)
  const ni = await nichtIch(token)
  pruefe(ni.status === 200, '„Das war ich nicht“ mit dem Link aus der Mail', `Status ${ni.status} ${await ni.text().catch(() => '')}`)
  const neuLaden = await zweites.c.auth.refreshSession()
  pruefe(!!neuLaden.error || !neuLaden.data.session, '… danach ist die Anmeldung auf dem Gerät beendet', 'Sitzung lässt sich noch erneuern')
  const nochmal = await nichtIch(token)
  pruefe(nochmal.status === 410, 'Der Link gilt nur einmal', `Status ${nochmal.status}`)
}

console.log(fehler ? `\n${fehler} Prüfung(en) fehlgeschlagen.` : '\nAlle Prüfungen bestanden.')
process.exit(fehler ? 1 : 0)
