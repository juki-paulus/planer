import { createClient } from '@supabase/supabase-js'
import { config, speicherName } from './config'

// --- Angemeldet bleiben ----------------------------------------------------------------------
// Die Anmeldung liegt im Speicher des Browsers (localStorage). Damit wir später sehen können,
// WARUM jemand abgemeldet wurde, merken wir uns die letzte Antwort beim Erneuern der Anmeldung
// und schreiben ein kleines Protokoll, wenn die Anmeldung gelöscht wird, ohne dass jemand
// auf „Abmelden“ getippt hat. Es enthält keine Schlüssel, nur Uhrzeit und Fehlercode.

const PROTOKOLL = speicherName('juki-abmeldung')
const WAR_ANGEMELDET = speicherName('juki-war-angemeldet')
// Name, unter dem supabase-js die Anmeldung speichert (Standard: sb-<Projekt>-auth-token). Nur der eigene zählt –
// auf demselben Gerät kann auch die Anmeldung der Probe-App (anderes Projekt) liegen.
const ANMELDE_SCHLUESSEL = (() => {
  try {
    return `sb-${new URL(config.supabaseUrl).hostname.split('.')[0]}-auth-token`
  } catch {
    return 'sb-fehlt-auth-token'
  }
})()
const istAnmeldeSchluessel = (k: string) => k === ANMELDE_SCHLUESSEL

/** Letzte Antwort beim Erneuern der Anmeldung (nur Status und Fehlercode) */
let letzteErneuerung: { zeit: string; status: number; code?: string } | null = null
/** true, solange die App selbst abmeldet (Knopf „Abmelden“, „Das war ich nicht“) */
let absichtlich = false

function lesen(k: string): string | null {
  try {
    return localStorage.getItem(k)
  } catch {
    return null
  }
}
function schreiben(k: string, v: string) {
  try {
    localStorage.setItem(k, v)
  } catch {
    /* Speicher voll oder gesperrt */
  }
}
function loeschen(k: string) {
  try {
    localStorage.removeItem(k)
  } catch {
    /* egal */
  }
}

const speicher = {
  getItem: lesen,
  setItem: (k: string, v: string) => {
    schreiben(k, v)
    if (istAnmeldeSchluessel(k)) schreiben(WAR_ANGEMELDET, '1')
  },
  removeItem: (k: string) => {
    if (istAnmeldeSchluessel(k) && !absichtlich && lesen(k) !== null) {
      schreiben(
        PROTOKOLL,
        JSON.stringify({ zeit: new Date().toISOString(), online: navigator.onLine, erneuerung: letzteErneuerung }),
      )
    }
    loeschen(k)
  },
}

/** Merkt sich Status + Fehlercode der Anfragen, mit denen die Anmeldung erneuert wird */
const mitProtokoll: typeof fetch = async (eingabe, init) => {
  const url = typeof eingabe === 'string' ? eingabe : eingabe instanceof URL ? eingabe.href : eingabe.url
  const erneuern = url.includes('/auth/v1/token') && url.includes('grant_type=refresh_token')
  try {
    const antwort = await fetch(eingabe, init)
    if (erneuern) {
      let code: string | undefined
      if (!antwort.ok) {
        const daten = (await antwort.clone().json().catch(() => null)) as { error_code?: string; code?: string } | null
        code = daten?.error_code ?? daten?.code
      }
      letzteErneuerung = { zeit: new Date().toISOString(), status: antwort.status, code }
    }
    return antwort
  } catch (e) {
    if (erneuern) letzteErneuerung = { zeit: new Date().toISOString(), status: 0, code: 'keine_verbindung' }
    throw e
  }
}

/** Abmelden, das die App selbst auslöst (wird nicht als „unerwartet abgemeldet“ protokolliert) */
export async function selbstAbmelden(scope: 'local' | 'others' | 'global') {
  absichtlich = scope !== 'others'
  // Vorher aufräumen: Die Anmeldeseite erscheint schon, während signOut noch läuft
  if (absichtlich) {
    loeschen(WAR_ANGEMELDET)
    loeschen(PROTOKOLL)
  }
  try {
    await supabase.auth.signOut({ scope })
  } finally {
    absichtlich = false
  }
}

/** Liegt auf diesem Gerät noch eine Anmeldung? (Dann ist sie nur gerade nicht erneuerbar, z. B. offline) */
export function anmeldungGespeichert(): boolean {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && istAnmeldeSchluessel(k) && localStorage.getItem(k)) return true
    }
  } catch {
    /* kein Speicher */
  }
  return false
}

export type Abmeldehinweis = { zeit: Date | null; grund: string }

/**
 * Warst du auf diesem Gerät angemeldet und bist es jetzt nicht mehr, ohne selbst abzumelden?
 * Liefert dann Uhrzeit und Grund (für die Anmeldeseite), sonst null.
 */
export function abmeldehinweis(): Abmeldehinweis | null {
  if (!lesen(WAR_ANGEMELDET)) return null
  const roh = lesen(PROTOKOLL)
  if (!roh) return { zeit: null, grund: 'ohne Protokoll' }
  try {
    const p = JSON.parse(roh) as { zeit: string; online: boolean; erneuerung: typeof letzteErneuerung }
    const e = p.erneuerung
    const grund = !e
      ? 'ohne Antwort vom Server'
      : e.status === 0
        ? 'keine Verbindung'
        : `Server ${e.status}${e.code ? ` · ${e.code}` : ''}`
    return { zeit: new Date(p.zeit), grund: `${grund}${p.online ? '' : ' · offline'}` }
  } catch {
    return { zeit: null, grund: 'Protokoll unlesbar' }
  }
}

/** Nach erfolgreicher Anmeldung: altes Protokoll weg */
export function abmeldehinweisErledigt() {
  loeschen(PROTOKOLL)
}

/**
 * Bittet den Browser, die Daten der App nicht bei Speicherknappheit zu löschen.
 * Chrome entscheidet selbst (ohne Rückfrage), bei installierten Apps meist „ja“.
 */
export async function dauerhaftSpeichern(): Promise<boolean | null> {
  try {
    if (!navigator.storage?.persist) return null
    if (await navigator.storage.persisted()) return true
    return await navigator.storage.persist()
  } catch {
    return null
  }
}

/** Ist der Speicher der App geschützt? (für die Status-Seite) */
export async function speicherGeschuetzt(): Promise<boolean | null> {
  try {
    return navigator.storage?.persisted ? await navigator.storage.persisted() : null
  } catch {
    return null
  }
}

// Eine einzige Verbindung für die ganze App.
// Sicherheit steckt NICHT in diesem Schlüssel, sondern in den Regeln (Row Level Security)
// der Datenbank.
export const supabase = createClient(config.supabaseUrl || 'http://fehlt.invalid', config.supabaseKey || 'fehlt', {
  auth: {
    persistSession: true, // dauerhaft angemeldet auf dem Gerät
    autoRefreshToken: true,
    detectSessionInUrl: false, // Anmeldung per Code, nicht per Link
    storage: speicher,
  },
  global: { fetch: mitProtokoll },
})

export type VerbindungsErgebnis =
  | { ok: true; selbstRegistrierungAus: boolean; dauerMs: number }
  | { ok: false; fehler: string }

/**
 * Neueste eingespielte Datenbank-Änderung, z. B. „27.11.2026, 17:00“.
 * null = noch keine Änderung eingespielt (Ablauf „Datenbank“ lief noch nicht).
 */
export async function holeDatenbankStand(): Promise<{ ok: true; stand: string | null } | { ok: false }> {
  const { data, error } = await supabase.rpc('datenbank_stand')
  if (error) {
    // Funktion existiert noch nicht → noch nichts eingespielt
    if (error.code === 'PGRST202' || error.code === '42883') return { ok: true, stand: null }
    return { ok: false }
  }
  const v = String(data ?? '')
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})/)
  return { ok: true, stand: m ? `${m[3]}.${m[2]}.${m[1]}, ${m[4]}:${m[5]}` : v || null }
}

/** Prüft, ob die Datenbank erreichbar ist und wie die Anmeldung eingestellt ist. */
export async function pruefeVerbindung(): Promise<VerbindungsErgebnis> {
  const start = performance.now()
  try {
    const res = await fetch(`${config.supabaseUrl}/auth/v1/settings`, {
      headers: { apikey: config.supabaseKey },
      cache: 'no-store',
    })
    if (!res.ok) return { ok: false, fehler: `Server antwortet mit Fehler ${res.status}` }
    const daten = (await res.json()) as { disable_signup?: boolean }
    return { ok: true, selbstRegistrierungAus: daten.disable_signup === true, dauerMs: Math.round(performance.now() - start) }
  } catch {
    return { ok: false, fehler: 'Keine Verbindung (offline oder falsche Adresse)' }
  }
}
