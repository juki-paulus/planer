// Hilfsprogramm für den Ablauf „Probe“ (.github/workflows/probe.yml). Spricht mit der Supabase-Verwaltung
// (api.supabase.com) und dem Datei-Speicher der Projekte. Gibt NIE Daten oder geheime Schlüssel aus –
// die Protokolle der Abläufe sind öffentlich (öffentliches Repository).
//
//   node scripts/probe/projekt.mjs verbindung <projekt>      → Datenbank-Adresse ohne Passwort (für psql)
//   node scripts/probe/projekt.mjs oeffentlich <projekt>     → öffentlicher Schlüssel (sb_publishable_…)
//   node scripts/probe/projekt.mjs dateien <echt> <probe>    → Speicher der Probe leeren, Dateien der echten App kopieren
//
// Zugangsschlüssel kommen aus der Umgebung: SUPABASE_ACCESS_TOKEN (für „verbindung“/„oeffentlich“),
// bei „dateien“ TOKEN_ECHT und TOKEN_PROBE (jeder Schlüssel gilt nur für sein Projekt).

const API = 'https://api.supabase.com/v1/projects'
const EIMER = ['fotos', 'dateien'] // Buckets der App (siehe supabase/migrations)

function abbruch(meldung) {
  console.error(`::error::${meldung}`)
  process.exit(1)
}

async function verwaltung(token, projekt, pfad) {
  if (!token) abbruch(`Zugangsschlüssel für ${projekt} fehlt.`)
  const res = await fetch(`${API}/${projekt}${pfad}`, { headers: { Authorization: `Bearer ${token}` } })
  if (!res.ok) abbruch(`Supabase-Verwaltung antwortet mit ${res.status} (${pfad.split('?')[0]}). Darf der Zugangsschlüssel das?`)
  return res.json()
}

/** Datenbank-Adresse über den Pooler (Session-Modus), ohne Passwort – das kommt aus PGPASSWORD */
async function verbindung(token, projekt) {
  const liste = await verwaltung(token, projekt, '/config/database/pooler')
  const haupt = (Array.isArray(liste) ? liste : [liste]).find((x) => x.database_type === 'PRIMARY')
  if (!haupt?.connection_string) abbruch(`Keine Datenbank-Adresse für ${projekt} gefunden.`)
  let adresse = haupt.connection_string.replaceAll(':[YOUR-PASSWORD]', '')
  if (haupt.pool_mode !== 'session') adresse = adresse.replace(':6543/', ':5432/')
  return `${adresse}${adresse.includes('?') ? '&' : '?'}sslmode=require`
}

/** Schlüssel des Projekts: öffentlich (publishable/anon) oder geheim (secret/service_role) */
async function schluessel(token, projekt, art) {
  const liste = await verwaltung(token, projekt, '/api-keys?reveal=true')
  const neu = liste.find((k) => k.type === art && k.api_key && !k.api_key.includes('·'))
  if (neu) return { wert: neu.api_key, neu: true }
  const alt = liste.find((k) => k.name === (art === 'secret' ? 'service_role' : 'anon') && k.api_key)
  if (alt) return { wert: alt.api_key, neu: false }
  abbruch(`Kein ${art === 'secret' ? 'geheimer' : 'öffentlicher'} Schlüssel für ${projekt} gefunden.`)
}

// ---------------------------------------------------------------------------------------------
// Datei-Speicher
// ---------------------------------------------------------------------------------------------

function speicher(projekt, key) {
  const basis = `https://${projekt}.supabase.co/storage/v1`
  // Neue geheime Schlüssel (sb_secret_…) gehören NUR in den Header „apikey“ (siehe PR #7)
  const kopf = key.neu ? { apikey: key.wert } : { apikey: key.wert, Authorization: `Bearer ${key.wert}` }
  const pfad = (p) => p.split('/').map(encodeURIComponent).join('/')
  const anfrage = async (methode, url, init = {}) => {
    for (let versuch = 1; ; versuch++) {
      const res = await fetch(`${basis}${url}`, { method: methode, ...init, headers: { ...kopf, ...(init.headers ?? {}) } })
      if (res.ok || versuch >= 3 || res.status < 500) return res
      await new Promise((r) => setTimeout(r, 1000 * versuch))
    }
  }
  return {
    /** Alle Dateien eines Eimers (rekursiv), nur Pfade */
    async alle(eimer, prefix = '') {
      const dateien = []
      for (let offset = 0; ; offset += 1000) {
        const res = await anfrage('POST', `/object/list/${eimer}`, {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prefix, limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }),
        })
        if (res.status === 400 || res.status === 404) return dateien // Eimer gibt es (noch) nicht
        if (!res.ok) abbruch(`Dateiliste ${eimer} von ${projekt}: Fehler ${res.status}`)
        const eintraege = await res.json()
        for (const e of eintraege) {
          const voll = prefix ? `${prefix}/${e.name}` : e.name
          if (e.id === null) dateien.push(...(await this.alle(eimer, voll)))
          else dateien.push(voll)
        }
        if (eintraege.length < 1000) return dateien
      }
    },
    async loeschen(eimer, pfade) {
      for (let i = 0; i < pfade.length; i += 100) {
        const res = await anfrage('DELETE', `/object/${eimer}`, {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prefixes: pfade.slice(i, i + 100) }),
        })
        if (!res.ok) abbruch(`Löschen in ${eimer} von ${projekt}: Fehler ${res.status}`)
      }
    },
    async laden(eimer, p) {
      const res = await anfrage('GET', `/object/authenticated/${eimer}/${pfad(p)}`)
      if (!res.ok) return null
      return { daten: await res.arrayBuffer(), art: res.headers.get('content-type') || 'application/octet-stream' }
    },
    async speichern(eimer, p, datei) {
      const res = await anfrage('POST', `/object/${eimer}/${pfad(p)}`, {
        headers: { 'Content-Type': datei.art, 'x-upsert': 'true', 'cache-control': 'max-age=3600' },
        body: datei.daten,
      })
      return res.ok ? null : res.status
    },
  }
}

async function dateienKopieren(echt, probe) {
  if (echt === probe) abbruch('Echtes Projekt und Probe sind gleich – Abbruch.')
  const quelle = speicher(echt, await schluessel(process.env.TOKEN_ECHT, echt, 'secret'))
  const ziel = speicher(probe, await schluessel(process.env.TOKEN_PROBE, probe, 'secret'))
  let fehler = 0
  for (const eimer of EIMER) {
    const alt = await ziel.alle(eimer)
    if (alt.length) await ziel.loeschen(eimer, alt)
    const pfade = await quelle.alle(eimer)
    let kopiert = 0
    for (const p of pfade) {
      const datei = await quelle.laden(eimer, p)
      const status = datei ? await ziel.speichern(eimer, p, datei) : 'nicht lesbar'
      if (status === null) kopiert++
      else {
        fehler++
        // Nur der Status, nie der Dateiname (könnte etwas über Personen verraten)
        console.log(`::warning::Eine Datei in „${eimer}“ ließ sich nicht kopieren (${status}).`)
      }
    }
    console.log(`${eimer}: ${alt.length} alte Dateien in der Probe gelöscht, ${kopiert} von ${pfade.length} kopiert.`)
  }
  if (fehler) console.log(`::warning::${fehler} Datei(en) fehlen in der Probe. Der Rest der Probe funktioniert trotzdem.`)
}

const [befehl, a, b] = process.argv.slice(2)
if (befehl === 'verbindung' && a) console.log(await verbindung(process.env.SUPABASE_ACCESS_TOKEN, a))
else if (befehl === 'oeffentlich' && a) console.log((await schluessel(process.env.SUPABASE_ACCESS_TOKEN, a, 'publishable')).wert)
else if (befehl === 'dateien' && a && b) await dateienKopieren(a, b)
else abbruch('Aufruf: verbindung <projekt> | oeffentlich <projekt> | dateien <echt> <probe>')
