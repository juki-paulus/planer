// Erinnerungen aufs Handy (Etappe 7a): Web-Push über den Service Worker der App – ohne Zusatz-App.
//
// Android (Chrome, Firefox, Samsung): geht im Browser und in der installierten App.
// iPhone/iPad: nur, wenn die App über „Teilen → Zum Home-Bildschirm“ installiert ist (ab iOS 16.4).

import { supabase } from './supabase'
import { funktionsFehler } from './anmeldung'
import { speicherName } from './config'

export type PushStand =
  | 'laedt'
  | 'nicht-moeglich' // Browser kann keine Benachrichtigungen
  | 'iphone-home' // iPhone im Browser: erst zum Home-Bildschirm hinzufügen
  | 'blockiert' // Benachrichtigungen wurden abgelehnt → in den Handy-Einstellungen erlauben
  | 'aus'
  | 'an'

export const istIPhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const istInstalliert = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

// „Erinnerung testen“ auf der Startseite nur in den ersten Tagen nach dem Einschalten (Owner, 06.12.2026).
// Im Profil bleibt der Knopf immer. Gemerkt pro Gerät; ohne Vermerk (früher eingeschaltet) → nicht mehr zeigen.
const AN_SEIT = speicherName('juki-push-an-seit')
const TESTEN_TAGE = 3
function anSeitMerken() {
  try {
    localStorage.setItem(AN_SEIT, String(Date.now()))
  } catch {
    /* privates Fenster o. Ä. – dann eben ohne */
  }
}
export function testenAufStartseite(): boolean {
  try {
    const seit = Number(localStorage.getItem(AN_SEIT))
    return !!seit && Date.now() - seit < TESTEN_TAGE * 24 * 3600_000
  } catch {
    return false
  }
}

/** Samsung Internet: Benachrichtigungen hängen dort auf manchen Handys (Test 05.12.2026) – in Chrome klappt es */
export const istSamsung = () => /SamsungBrowser/.test(navigator.userAgent)

/** Öffnet die aktuelle Seite in Chrome (Android-„Intent“-Link; klappt aus dem Samsung-Browser heraus) */
export function inChromeOeffnen() {
  const ziel = `${location.host}${location.pathname}${location.search}`
  location.href = `intent://${ziel}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(location.href)};end`
}

/** Manche Browser (z. B. Samsung Internet, eingebaute Browser anderer Apps) antworten bei einzelnen Schritten nie.
 *  Damit der Knopf nicht ewig „Einen Moment …“ zeigt, bricht jeder Schritt nach einer Weile ab. */
class Zeitueberschreitung extends Error {
  constructor(public schritt: string) { super(schritt) }
}
function mitFrist<T>(p: Promise<T>, sekunden: number, schritt: string): Promise<T> {
  return new Promise<T>((ja, nein) => {
    const t = setTimeout(() => nein(new Zeitueberschreitung(schritt)), sekunden * 1000)
    p.then(
      (x) => (clearTimeout(t), ja(x)),
      (e) => (clearTimeout(t), nein(e)),
    )
  })
}
function hinweisHaengt(schritt: string): string {
  const browser = istSamsung()
    ? 'Im Samsung-Browser klappt das auf manchen Handys nicht. Bitte die App in Chrome öffnen (Link kopieren → in Chrome einfügen), dort anmelden und hier nochmal tippen.'
    : 'Bitte die App in Chrome (Android) bzw. als installierte App (iPhone) öffnen und es dort nochmal versuchen.'
  console.warn(`push: Schritt „${schritt}“ antwortet nicht`)
  return `Das Handy antwortet nicht (${schritt}). ${browser}`
}

/** Service Worker der App (nur im fertigen Build; beim Entwickeln gibt es keinen) */
async function registrierung(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null
  const r = await navigator.serviceWorker.getRegistration()
  if (!r) return null
  if (r.active) return r
  return mitFrist(navigator.serviceWorker.ready, 10, 'App-Dienst startet')
}

export async function pushStand(): Promise<PushStand> {
  const kann = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  if (!kann) return istIPhone() && !istInstalliert() ? 'iphone-home' : 'nicht-moeglich'
  if (Notification.permission === 'denied') return 'blockiert'
  const r = await registrierung().catch(() => null)
  if (!r) return 'nicht-moeglich'
  const abo = await mitFrist(r.pushManager.getSubscription(), 10, 'Abo prüfen').catch(() => null)
  return abo && Notification.permission === 'granted' ? 'an' : 'aus'
}

/** „AAAA-BB_c…“ (Base64url) → Bytes, wie es pushManager.subscribe erwartet */
function bytes(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4))
  const u = new Uint8Array(new ArrayBuffer(s.length))
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i)
  return u
}

function geraetName(): string {
  const ua = navigator.userAgent
  const system = /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : 'Gerät'
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /SamsungBrowser/.test(ua) ? 'Samsung' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : ''
  return [system, browser, istInstalliert() ? 'App' : 'Browser'].filter(Boolean).join(' · ')
}

export type Ergebnis = { ok: true; text: string } | { ok: false; text: string }

/** Muss direkt nach einem Tipp aufgerufen werden (sonst fragt das Handy nicht nach der Erlaubnis) */
export async function einschalten(): Promise<Ergebnis> {
  try {
    return await einschaltenSchritte()
  } catch (e) {
    if (e instanceof Zeitueberschreitung) return { ok: false, text: hinweisHaengt(e.schritt) }
    console.error('push: Einschalten fehlgeschlagen', e)
    return { ok: false, text: 'Das Einschalten hat nicht geklappt. Bitte nochmal versuchen.' }
  }
}

async function einschaltenSchritte(): Promise<Ergebnis> {
  // Die Frage nach der Erlaubnis darf lange dauern (der Mensch muss tippen)
  const erlaubt = await mitFrist(Notification.requestPermission(), 120, 'Erlaubnis')
  if (erlaubt !== 'granted') return { ok: false, text: 'Ohne Erlaubnis kann die App keine Erinnerungen schicken. Du kannst es später in den Einstellungen des Handys erlauben.' }
  const r = await registrierung()
  if (!r) return { ok: false, text: 'Auf diesem Gerät geht das leider nicht.' }

  const { data, error } = await mitFrist(supabase.functions.invoke('erinnerungen', { body: { aktion: 'schluessel' } }), 20, 'Server')
  if (error || !data?.schluessel) return { ok: false, text: error ? await funktionsFehler(error) : 'Keine Verbindung zum Server.' }

  {
    let abo = await mitFrist(r.pushManager.getSubscription(), 10, 'Abo prüfen')
    // Ein altes Abo mit anderem Schlüssel zuerst abmelden
    const alt = abo?.options.applicationServerKey
    if (abo && alt && btoa(String.fromCharCode(...new Uint8Array(alt))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') !== data.schluessel) {
      await mitFrist(abo.unsubscribe(), 10, 'altes Abo abmelden')
      abo = null
    }
    abo ??= await mitFrist(r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(data.schluessel) }), 20, 'Anmeldung beim Push-Dienst')
    const j = abo.toJSON()
    const { error: e } = await supabase.rpc('push_abo_speichern', {
      p_endpoint: j.endpoint,
      p_p256dh: j.keys?.p256dh,
      p_auth: j.keys?.auth,
      p_geraet: geraetName(),
    })
    if (e) return { ok: false, text: 'Das Gerät konnte nicht gespeichert werden. Bitte nochmal versuchen.' }
    anSeitMerken()
    return { ok: true, text: 'Erinnerungen sind an. Tipp auf „Erinnerung testen“, um es auszuprobieren.' }
  }
}

export async function ausschalten(): Promise<Ergebnis> {
  const r = await registrierung().catch(() => null)
  const abo = await (r ? mitFrist(r.pushManager.getSubscription(), 10, 'Abo prüfen').catch(() => null) : null)
  if (abo) {
    await supabase.from('push_abos').delete().eq('endpoint', abo.endpoint)
    await abo.unsubscribe().catch(() => undefined)
  }
  return { ok: true, text: 'Erinnerungen auf diesem Gerät sind aus.' }
}

export async function testen(): Promise<Ergebnis> {
  const { error } = await supabase.functions.invoke('erinnerungen', { body: { aktion: 'test' } })
  if (error) return { ok: false, text: await funktionsFehler(error) }
  return { ok: true, text: 'Gesendet. Gleich sollte die Erinnerung auf dem Handy erscheinen.' }
}
