// Server-Funktion „kalender“: macht aus einem Termin eine Kalender-Datei (.ics) mit Erinnerung.
//
// Warum über den Server? iPhones fügen Kalender-Dateien zuverlässig nur dann hinzu, wenn sie von einer
// echten Internet-Adresse kommen (dann erscheint „Zum Kalender hinzufügen“). Eine im Browser erzeugte
// Datei landet je nach Handy nur in „Downloads“.
//
// Die Funktion speichert nichts und liest keine Datenbank: Alles, was im Eintrag steht, kommt aus der
// Adresse, die die App gebaut hat (Titel, Datum, Uhrzeit, Ort, kurze Beschreibung). Darum ist keine
// Anmeldung nötig. Längen sind begrenzt, der Link im Eintrag zeigt nur auf die JuKi-App.
//
// Parameter: t Titel · d Datum (JJJJ-MM-TT) · z Beginn (HH:MM, ohne = ganztägig) · e Ende (HH:MM)
//            o Ort · b Beschreibung · a Erinnerungen in Minuten vor Beginn (Komma-Liste, bei ganztägig
//            vor 0 Uhr des Tages; negativ = danach, z. B. -480 = 8 Uhr am Tag) · u eindeutige Kennung
//            l Pfad in der App (z. B. veranstaltungen/<id>) · h Adresse der App (nur bekannte)

import { APP_PFAD } from '../_shared/app.ts'
const ERLAUBT = ['https://juki-paulus.github.io', 'http://localhost:5173', 'http://127.0.0.1:5173']

// Zeitzone Deutschland, damit Uhrzeiten auch nach der Zeitumstellung stimmen
const VTIMEZONE = [
  'BEGIN:VTIMEZONE',
  'TZID:Europe/Berlin',
  'BEGIN:DAYLIGHT',
  'TZOFFSETFROM:+0100',
  'TZOFFSETTO:+0200',
  'TZNAME:CEST',
  'DTSTART:19700329T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
  'END:DAYLIGHT',
  'BEGIN:STANDARD',
  'TZOFFSETFROM:+0200',
  'TZOFFSETTO:+0100',
  'TZNAME:CET',
  'DTSTART:19701025T030000',
  'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
  'END:STANDARD',
  'END:VTIMEZONE',
]

/** Text für Kalender-Dateien schützen (\ ; , und Zeilenumbrüche) */
export const icsText = (s: string) =>
  s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')

/** Zeilen länger als 75 Bytes umbrechen (Regel für Kalender-Dateien) */
export function falten(zeile: string): string {
  const enc = new TextEncoder()
  if (enc.encode(zeile).length <= 75) return zeile
  const teile: string[] = []
  let akt = ''
  for (const z of zeile) {
    if (enc.encode(akt + z).length > (teile.length ? 74 : 75)) {
      teile.push(akt)
      akt = ''
    }
    akt += z
  }
  teile.push(akt)
  return teile.join('\r\n ')
}

const DATUM = /^\d{4}-\d{2}-\d{2}$/
const ZEIT = /^([01]\d|2[0-3]):[0-5]\d$/
const ohne = (s: string) => s.replace(/[-:]/g, '')
const plusTag = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00Z`)
  x.setUTCDate(x.getUTCDate() + n)
  return x.toISOString().slice(0, 10)
}
const plusMinuten = (d: string, z: string, min: number) => {
  const x = new Date(`${d}T${z}:00Z`)
  x.setUTCMinutes(x.getUTCMinutes() + min)
  return { d: x.toISOString().slice(0, 10), z: x.toISOString().slice(11, 16) }
}

export type Eintrag = {
  titel: string
  datum: string
  von: string | null
  bis: string | null
  ort: string
  text: string
  erinnerungen: number[]
  uid: string
  link: string
}

/** Liest und prüft die Angaben aus der Adresse */
export function eintragAusAdresse(url: URL): Eintrag {
  const p = (k: string, max: number) => (url.searchParams.get(k) ?? '').trim().slice(0, max)
  const titel = p('t', 120)
  const datum = p('d', 10)
  if (!titel || !DATUM.test(datum) || Number.isNaN(Date.parse(datum))) throw new Error('Titel oder Datum fehlt.')
  const von = ZEIT.test(p('z', 5)) ? p('z', 5) : null
  const bis = von && ZEIT.test(p('e', 5)) ? p('e', 5) : null
  const erinnerungen = [...new Set(p('a', 60).split(',').map((x) => Number(x)).filter((x) => Number.isInteger(x) && x >= -1440 && x <= 20160))].slice(0, 3)
  const herkunft = ERLAUBT.includes(p('h', 60)) ? p('h', 60) : ERLAUBT[0]
  const pfad = p('l', 120).replace(/[^a-z0-9/-]/gi, '')
  const uid = p('u', 80).replace(/[^a-z0-9-]/gi, '') || crypto.randomUUID()
  return { titel, datum, von, bis, ort: p('o', 200), text: p('b', 600), erinnerungen, uid, link: `${herkunft}${APP_PFAD}${pfad}` }
}

export function icsDatei(e: Eintrag, jetzt = new Date()): string {
  const stempel = jetzt.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')
  const zeilen = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//JuKi Paulus//JuKi Planer//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH']
  if (e.von) zeilen.push(...VTIMEZONE)
  zeilen.push('BEGIN:VEVENT', `UID:${e.uid}@juki-planer`, `DTSTAMP:${stempel}`)
  if (e.von) {
    // Ohne Ende: 2 Stunden; Ende vor Beginn heißt „nach Mitternacht“
    let ende = e.bis ? { d: e.datum, z: e.bis } : plusMinuten(e.datum, e.von, 120)
    if (e.bis && e.bis <= e.von) ende = { d: plusTag(e.datum, 1), z: e.bis }
    zeilen.push(`DTSTART;TZID=Europe/Berlin:${ohne(e.datum)}T${ohne(e.von)}00`, `DTEND;TZID=Europe/Berlin:${ohne(ende.d)}T${ohne(ende.z)}00`)
  } else {
    zeilen.push(`DTSTART;VALUE=DATE:${ohne(e.datum)}`, `DTEND;VALUE=DATE:${ohne(plusTag(e.datum, 1))}`, 'TRANSP:TRANSPARENT')
  }
  zeilen.push(`SUMMARY:${icsText(e.titel)}`)
  if (e.ort) zeilen.push(`LOCATION:${icsText(e.ort)}`)
  zeilen.push(`DESCRIPTION:${icsText([e.text, `Im JuKi Planer: ${e.link}`].filter(Boolean).join('\n\n'))}`, `URL:${e.link}`)
  for (const min of e.erinnerungen) {
    const t = Math.abs(min)
    const dauer = `${min >= 0 ? '-' : ''}P${t >= 1440 && t % 1440 === 0 ? `${t / 1440}D` : `T${t}M`}`
    zeilen.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(e.titel)}`, `TRIGGER:${dauer}`, 'END:VALARM')
  }
  zeilen.push('END:VEVENT', 'END:VCALENDAR')
  return zeilen.map(falten).join('\r\n') + '\r\n'
}

/** Dateiname ohne Sonderzeichen */
export const dateiname = (e: Eintrag) =>
  `${e.datum} ${e.titel}`.normalize('NFKD').replace(/[^\w -]/g, '').replace(/\s+/g, '-').slice(0, 60) + '.ics'

if (import.meta.main) {
  Deno.serve((req) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Nur Abrufen erlaubt.', { status: 405 })
    try {
      const e = eintragAusAdresse(new URL(req.url))
      return new Response(icsDatei(e), {
        headers: {
          'Content-Type': 'text/calendar; charset=utf-8',
          'Content-Disposition': `inline; filename="${dateiname(e)}"`,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      })
    } catch (err) {
      return new Response(`Dieser Kalender-Link ist unvollständig. ${(err as Error).message}`, {
        status: 400,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      })
    }
  })
}
