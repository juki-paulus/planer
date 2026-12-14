// „In meinen Kalender“: Termine, Veranstaltungen und Deadlines als Eintrag mit eigener Erinnerung
// in den Handy-Kalender übernehmen (Wunsch des Owners, 02.12.).
//
// Zwei Wege, weil Handys verschieden sind:
//   • „Zum Kalender hinzufügen“ öffnet eine Kalender-Datei von der Server-Funktion „kalender“
//     (iPhone, Samsung, Outlook …) – mit den hier gewählten Erinnerungen
//   • „Google Kalender“ öffnet den Eintrag in Google Kalender (Android mit Google Kalender);
//     dort gelten die eigenen Google-Erinnerungen
// Der Eintrag ist eine Kopie: Ändert sich der Termin später, bleibt er im Handy-Kalender so.
import { useState, type ReactNode } from 'react'
import { Icon } from './Icon'
import { config } from '../lib/config'

export type KalenderEintrag = {
  /** für eine gleichbleibende Kennung, z. B. „termin-<id>“ */
  uid: string
  titel: string
  datum: string
  von?: string | null // „18:30“, ohne = ganztägig
  bis?: string | null
  ort?: string | null
  text?: string | null
  /** Pfad in der App, z. B. veranstaltungen/<id> */
  pfad: string
}

type Wahl = { min: number; text: string }
const MIT_UHRZEIT: Wahl[] = [
  { min: 10080, text: '1 Woche vorher' },
  { min: 1440, text: '1 Tag vorher' },
  { min: 120, text: '2 Stunden vorher' },
  { min: 60, text: '1 Stunde vorher' },
  { min: 15, text: '15 Minuten vorher' },
]
// Ganztägig: Minuten vor 0 Uhr des Tages (negativ = am Tag selbst)
const GANZTAEGIG: Wahl[] = [
  { min: 3 * 1440 - 17 * 60, text: '3 Tage vorher, 17 Uhr' },
  { min: 1440 - 17 * 60, text: 'Am Vortag, 17 Uhr' },
  { min: -8 * 60, text: 'Am Tag, 8 Uhr' },
]
const VORAUSWAHL_UHRZEIT = [1440, 60]
const VORAUSWAHL_GANZTAEGIG = [1440 - 17 * 60, -8 * 60]

const plusZwei = (z: string) => {
  const [h, m] = z.split(':').map(Number)
  return `${String(Math.min(h + 2, 23)).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/** Adresse der Kalender-Datei (Server-Funktion „kalender“) */
export function icsAdresse(e: KalenderEintrag, erinnerungen: number[]) {
  const p = new URLSearchParams({ t: e.titel, d: e.datum, u: e.uid, l: e.pfad, h: location.origin })
  if (e.von) p.set('z', e.von)
  if (e.von && e.bis) p.set('e', e.bis)
  if (e.ort) p.set('o', e.ort)
  if (e.text) p.set('b', e.text.slice(0, 600))
  if (erinnerungen.length) p.set('a', erinnerungen.join(','))
  return `${config.supabaseUrl}/functions/v1/kalender?${p}`
}

/** Link für Google Kalender (Vorlage zum Speichern) */
export function googleAdresse(e: KalenderEintrag) {
  const ohne = (s: string) => s.replace(/[-:]/g, '')
  const folgetag = (() => {
    const x = new Date(`${e.datum}T12:00:00Z`)
    x.setUTCDate(x.getUTCDate() + 1)
    return x.toISOString().slice(0, 10)
  })()
  let zeit: string
  if (e.von) {
    const bis = e.bis ?? plusZwei(e.von)
    const endeTag = bis <= e.von ? folgetag : e.datum
    zeit = `${ohne(e.datum)}T${ohne(e.von)}00/${ohne(endeTag)}T${ohne(bis)}00`
  } else zeit = `${ohne(e.datum)}/${ohne(folgetag)}`
  const link = `${location.origin}${import.meta.env.BASE_URL}${e.pfad}`
  const p = new URLSearchParams({
    action: 'TEMPLATE',
    text: e.titel,
    dates: zeit,
    ctz: 'Europe/Berlin',
    details: [e.text, `Im JuKi Planer: ${link}`].filter(Boolean).join('\n\n'),
  })
  if (e.ort) p.set('location', e.ort)
  return `https://calendar.google.com/calendar/render?${p}`
}

/**
 * Knopf + aufklappbares Feld. `knopf` gehört z. B. in eine Zeile, `feld` direkt darunter.
 * klein = nur Symbol (für Listen).
 */
export function useKalender(eintrag: KalenderEintrag | null, klein = false): { knopf: ReactNode; feld: ReactNode } {
  const [offen, setOffen] = useState(false)
  const ganztaegig = !eintrag?.von
  const [wahl, setWahl] = useState<number[] | null>(null)
  if (!eintrag) return { knopf: null, feld: null }
  const auswahl = wahl ?? (ganztaegig ? VORAUSWAHL_GANZTAEGIG : VORAUSWAHL_UHRZEIT)
  const optionen = ganztaegig ? GANZTAEGIG : MIT_UHRZEIT
  const umschalten = (min: number) =>
    setWahl(auswahl.includes(min) ? auswahl.filter((x) => x !== min) : [...auswahl, min].slice(-3))

  const knopf = (
    <button
      type="button"
      className={klein ? 'btn sm ghost kal-klein' : 'btn sm ghost'}
      aria-expanded={offen}
      aria-label={klein ? `${eintrag.titel} in meinen Kalender` : undefined}
      title="In meinen Kalender"
      onClick={() => setOffen(!offen)}
    >
      <Icon name="cal" />
      {!klein && ' In meinen Kalender'}
    </button>
  )
  const feld = offen ? (
    <div className="kal-feld">
      <b>Erinnerung im Handy-Kalender</b>
      <div className="chips" role="group" aria-label="Erinnerungen">
        {optionen.map((o) => (
          <button type="button" key={o.min} className={auswahl.includes(o.min) ? 'on' : ''} aria-pressed={auswahl.includes(o.min)} onClick={() => umschalten(o.min)}>
            {o.text}
          </button>
        ))}
      </div>
      <a className="btn wide" href={icsAdresse(eintrag, auswahl)} target="_blank" rel="noopener" onClick={() => setOffen(false)}>
        Zum Kalender hinzufügen
      </a>
      <p className="meta" style={{ display: 'block', margin: '4px 0 0' }}>
        iPhone, Samsung, Outlook … Auf dem iPhone danach „Hinzufügen“ tippen.
      </p>
      <a className="btn ghost wide" href={googleAdresse(eintrag)} target="_blank" rel="noopener" onClick={() => setOffen(false)}>
        In Google Kalender öffnen
      </a>
      <p className="meta" style={{ display: 'block', margin: '4px 0 0' }}>
        Für Android mit Google Kalender: dort „Speichern“ tippen. Es gelten deine Google-Erinnerungen.
      </p>
      <p className="meta" style={{ display: 'block', margin: '8px 0 0' }}>
        Der Eintrag ist eine Kopie. Ändert sich {ganztaegig ? 'die Deadline' : 'der Termin'} später, bitte neu hinzufügen und den alten löschen.
      </p>
    </div>
  ) : null
  return { knopf, feld }
}

/** Veranstaltung als Kalender-Eintrag: von der ersten bis eine Stunde nach der letzten Zeitplan-Zeit */
export function veranstaltungEintrag(
  v: { id: string; titel: string; datum: string; ort: string | null; beginn?: string | null },
  zeitplan: { uhrzeit: string; was: string }[],
): KalenderEintrag {
  // Frühester Zeitpunkt aus Zeitplan und Beginn (wer aufbaut, soll früher da sein)
  const zeiten = [...zeitplan.map((z) => z.uhrzeit), ...(v.beginn ? [v.beginn] : [])].sort()
  const von = zeiten[0] ?? null
  const letzte = zeiten[zeiten.length - 1]
  const bis = letzte && letzte > von! ? `${String(Math.min(Number(letzte.slice(0, 2)) + 1, 23)).padStart(2, '0')}${letzte.slice(2)}` : null
  return {
    uid: `veranstaltung-${v.id}`,
    titel: v.titel,
    datum: v.datum,
    von,
    bis,
    ort: v.ort,
    text: zeitplan.length ? zeitplan.map((z) => `${z.uhrzeit} ${z.was}`).join('\n') : v.beginn ? `Beginn ${v.beginn} Uhr` : null,
    pfad: `veranstaltungen/${v.id}`,
  }
}

/** Einfache Form: Knopf und Feld untereinander */
export function KalenderKnopf({ eintrag }: { eintrag: KalenderEintrag | null }) {
  const { knopf, feld } = useKalender(eintrag)
  if (!eintrag) return null
  return (
    <div className="kal-block">
      {knopf}
      {feld}
    </div>
  )
}
