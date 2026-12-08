// Dateien hochladen (08.12.2026): direkt vom Handy oder PC in den privaten Speicher „dateien“.
// Fotos werden verkleinert; alles andere bleibt, wie es ist (max. 25 MB).
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Sheet } from './Bausteine'
import { supabase } from '../lib/supabase'
import { fehlerText, fotoVerkleinern, type Datei } from '../lib/daten'

export const MAX_MB = 25

/** Erlaubte Endungen und ihre Dateiart (muss zur Regel in der Datenbank passen) */
const ARTEN: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  rtf: 'application/rtf',
  txt: 'text/plain',
  csv: 'text/csv',
  pages: 'application/octet-stream',
  numbers: 'application/octet-stream',
  key: 'application/octet-stream',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  zip: 'application/zip',
}
const ACCEPT = Object.keys(ARTEN)
  .map((e) => `.${e}`)
  .join(',')

const endung = (name: string) => (name.match(/\.([a-z0-9]{1,7})$/i)?.[1] ?? '').toLowerCase()
const ohneEndung = (name: string) => name.replace(/\.[a-z0-9]{1,7}$/i, '')

export const mb = (bytes: number) => (bytes / 1024 / 1024).toLocaleString('de-DE', { maximumFractionDigits: bytes < 10 * 1024 * 1024 ? 1 : 0 })

/** Kurzlebige Adressen (1 Stunde) für hochgeladene Dateien; Links bleiben, wie sie sind */
export function useDateiAdressen(dateien: Datei[]) {
  const pfade = useMemo(() => dateien.map((x) => x.speicherPfad).filter((p): p is string => !!p), [dateien])
  const schluessel = pfade.join('|')
  const [adressen, setAdressen] = useState<Map<string, string>>(new Map())
  useEffect(() => {
    if (!pfade.length) return setAdressen(new Map())
    let aktuell = true
    void supabase.storage
      .from('dateien')
      .createSignedUrls(pfade, 3600)
      .then(({ data }) => {
        if (!aktuell) return
        const m = new Map<string, string>()
        for (const x of data ?? []) if (x.path && x.signedUrl) m.set(x.path, x.signedUrl)
        setAdressen(m)
      })
    return () => {
      aktuell = false
    }
  }, [schluessel]) // eslint-disable-line react-hooks/exhaustive-deps
  return (x: Datei) => (x.speicherPfad ? (adressen.get(x.speicherPfad) ?? null) : x.link)
}

/** Kürzel für das Kästchen links: Dateiendung, „M365“ bei OneDrive/SharePoint, sonst „LINK“ */
export function dateiKuerzel(d: Datei): string {
  if (d.speicherPfad) return (endung(d.speicherPfad) || 'DATEI').replace('jpeg', 'jpg').slice(0, 4).toUpperCase()
  const quelle = `${d.titel} ${d.link ?? ''}`.toLowerCase()
  const e = quelle.match(/\.(pdf|docx?|xlsx?|pptx?|png|jpe?g|mp3|mp4)\b/)
  if (e) return e[1].replace('jpeg', 'jpg').slice(0, 4).toUpperCase()
  if (/sharepoint|onedrive|1drv\.ms/.test(quelle)) return 'M365'
  return 'LINK'
}

export function HochladenSheet({
  offen,
  veranstaltungId,
  konzept,
  schliessen,
  fertig,
}: {
  offen: boolean
  veranstaltungId: string
  /** Wenn gesetzt: Auswahl „für alle Aufführungen“ (nur Mitglieder) */
  konzept?: { id: string; name: string } | null
  schliessen: () => void
  fertig: (text: string) => Promise<void>
}) {
  const [datei, setDatei] = useState<File | null>(null)
  const [titel, setTitel] = useState('')
  const [amKonzept, setAmKonzept] = useState(false)
  const [fehler, setFehler] = useState('')
  const [stand, setStand] = useState('')
  const eingabe = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!offen) return
    setDatei(null)
    setTitel('')
    setAmKonzept(false)
    setFehler('')
    setStand('')
    if (eingabe.current) eingabe.current.value = ''
  }, [offen])

  const gewaehlt = (f: File | null) => {
    setFehler('')
    setDatei(f)
    if (!f) return
    if (!ARTEN[endung(f.name)]) {
      setFehler('Diese Dateiart geht leider nicht. Möglich sind PDF, Word, Excel, PowerPoint, Bilder, Audio, kurze Videos und ZIP.')
      return
    }
    if (!titel.trim()) setTitel(ohneEndung(f.name).slice(0, 160))
  }

  const hochladen = async (e: FormEvent) => {
    e.preventDefault()
    if (!datei) return setFehler('Bitte zuerst eine Datei auswählen.')
    let ext = endung(datei.name)
    if (!ARTEN[ext]) return setFehler('Diese Dateiart geht leider nicht.')
    if (!titel.trim()) return setFehler('Bitte einen Namen eintragen, z. B. „Ablaufplan“.')

    let inhalt: Blob = datei
    // Große Fotos verkleinern (bleibt gut lesbar, spart Platz). Klappt das nicht, das Original nehmen.
    if (['jpg', 'jpeg', 'png', 'webp', 'heic'].includes(ext) && datei.size > 2_500_000) {
      setStand('Foto wird verkleinert …')
      try {
        inhalt = await fotoVerkleinern(datei, 2_000_000, 2400)
        ext = 'jpg'
      } catch {
        inhalt = datei
      }
    }
    if (inhalt.size > MAX_MB * 1024 * 1024) {
      setStand('')
      return setFehler(`Die Datei ist ${mb(inhalt.size)} MB groß. Erlaubt sind höchstens ${MAX_MB} MB – größere Dateien bitte als Link einfügen.`)
    }

    const ziel = amKonzept && konzept ? { ordner: `konzepte/${konzept.id}`, spalte: { konzept_id: konzept.id } } : { ordner: `veranstaltungen/${veranstaltungId}`, spalte: { veranstaltung_id: veranstaltungId } }
    const pfad = `${ziel.ordner}/${crypto.randomUUID()}.${ext}`
    setStand(`Wird hochgeladen (${mb(inhalt.size)} MB) …`)
    const hoch = await supabase.storage.from('dateien').upload(pfad, inhalt, { contentType: ext === 'jpg' ? 'image/jpeg' : ARTEN[ext], upsert: false })
    if (hoch.error) {
      setStand('')
      return setFehler(
        /exceeded|too large|413/i.test(hoch.error.message)
          ? `Die Datei ist zu groß (höchstens ${MAX_MB} MB).`
          : /row-level|policy|403|unauthorized/i.test(hoch.error.message)
            ? 'Hier darfst du keine Dateien hochladen.'
            : `Hochladen hat nicht geklappt. Bist du online? (${hoch.error.message})`,
      )
    }
    const { error } = await supabase.from('dateien').insert({ titel: titel.trim(), speicher_pfad: pfad, ...ziel.spalte })
    setStand('')
    if (error) return setFehler(fehlerText(error))
    await fertig(amKonzept ? 'Hochgeladen. Die Datei steht jetzt in allen Aufführungen.' : 'Hochgeladen. Alle, die die Veranstaltung sehen, können sie öffnen.')
  }

  const laeuft = !!stand
  return (
    <Sheet titel="Datei hochladen" offen={offen} schliessen={schliessen}>
      <form className="form" style={{ padding: '8px 0 0' }} onSubmit={hochladen} noValidate>
        <label>
          Datei
          <input ref={eingabe} type="file" accept={ACCEPT} onChange={(e) => gewaehlt(e.target.files?.[0] ?? null)} disabled={laeuft} />
        </label>
        {datei && (
          <p className="meta" style={{ display: 'block', margin: 0 }}>
            {datei.name} · {mb(datei.size)} MB
          </p>
        )}
        <label>
          Name
          <input value={titel} onChange={(e) => setTitel(e.target.value)} placeholder="z. B. Ablaufplan" maxLength={160} disabled={laeuft} />
        </label>
        {konzept && (
          <label className="cb">
            <input type="checkbox" checked={amKonzept} onChange={(e) => setAmKonzept(e.target.checked)} disabled={laeuft} />
            Für alle Aufführungen von „{konzept.name}“
          </label>
        )}
        <p className="meta" style={{ display: 'block', margin: 0 }}>
          PDF, Word, Excel, PowerPoint, Bilder, Audio, kurze Videos oder ZIP, höchstens {MAX_MB} MB. Große Fotos werden automatisch verkleinert.
        </p>
        {fehler && <p className="fehler" role="alert">{fehler}</p>}
        <button className="btn" disabled={laeuft || !datei}>
          {stand || 'Hochladen'}
        </button>
        <button type="button" className="btn ghost" onClick={schliessen} disabled={laeuft}>
          Abbrechen
        </button>
      </form>
    </Sheet>
  )
}

/** Belegter Speicher (nur Leitung): „120 MB von 1 GB belegt“, ab 80 % als Warnung */
export function SpeicherStand() {
  const [bytes, setBytes] = useState<number | null>(null)
  useEffect(() => {
    void supabase.rpc('speicher_belegt').then(({ data }) => setBytes(typeof data === 'number' ? data : null))
  }, [])
  if (bytes === null) return null
  const anteil = bytes / (1024 * 1024 * 1024)
  return (
    <p className={anteil >= 0.8 ? 'fehler' : 'meta hinweis-text'} style={anteil >= 0.8 ? undefined : { marginTop: 0 }}>
      Speicher der App: {mb(bytes)} MB von 1.024 MB belegt ({Math.round(anteil * 100)} %).
      {anteil >= 0.8 && ' Bald voll – große Dateien lieber als Link einfügen und alte Dateien in den Papierkorb legen.'}
    </p>
  )
}
