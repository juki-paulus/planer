// Etappe 4b: Dateien als Link (OneDrive/SharePoint), an der Veranstaltung oder am Konzept
import { useEffect, useState, type FormEvent } from 'react'
import { Sheet } from './Bausteine'
import { personName } from './Veranstaltung'
import { supabase } from '../lib/supabase'
import { darfVerwalten, datumKurz, fehlerText, type Daten, type Datei, type IchKurz, type Veranstaltung } from '../lib/daten'

/** Kurzes Kürzel für das Kästchen links: Dateiendung aus dem Link oder der Dienst */
function kuerzel(d: Datei): string {
  const quelle = `${d.titel} ${d.link ?? ''}`.toLowerCase()
  const endung = quelle.match(/\.(pdf|docx?|xlsx?|pptx?|png|jpe?g|mp3|mp4)\b/)
  if (endung) return endung[1].replace('jpeg', 'jpg').slice(0, 4).toUpperCase()
  if (/sharepoint|onedrive|1drv\.ms/.test(quelle)) return 'M365'
  return 'LINK'
}

/** Link prüfen und vervollständigen: „onedrive.live.com/…“ → „https://onedrive.live.com/…“ */
export function linkPruefen(eingabe: string): { ok: true; link: string } | { ok: false; fehler: string } {
  let t = eingabe.trim()
  if (!t) return { ok: false, fehler: 'Bitte den Link einfügen.' }
  if (t.startsWith('http://')) return { ok: false, fehler: 'Nur sichere Links (https://) gehen. Kopiere den Link nochmal über „Teilen“.' }
  if (!/^https:\/\//i.test(t)) t = `https://${t}`
  try {
    const u = new URL(t)
    if (!u.hostname.includes('.')) throw new Error()
    return { ok: true, link: u.toString() }
  } catch {
    return { ok: false, fehler: 'Das sieht nicht nach einem Link aus.' }
  }
}

export function DateienReiter({
  v,
  d,
  ich,
  hinzufuegen,
  geaendert,
}: {
  v: Veranstaltung
  d: Daten
  ich: IchKurz
  hinzufuegen: () => void
  geaendert: (text: string) => Promise<void>
}) {
  const [loeschen, setLoeschen] = useState<string | null>(null)
  const eigene = d.dateien.filter((x) => x.veranstaltungId === v.id)
  const vomKonzept = v.konzeptId ? d.dateien.filter((x) => x.konzeptId === v.konzeptId) : []
  const verwalten = darfVerwalten(v, ich)

  const weg = async (x: Datei) => {
    const { error } = await supabase.rpc('datei_in_papierkorb', { p_datei: x.id })
    setLoeschen(null)
    await geaendert(error ? fehlerText(error) : `„${x.titel}“ liegt im Papierkorb. Du kannst den Link 30 Tage lang wiederherstellen.`)
  }

  const zeile = (x: Datei) => {
    const darf = x.personId === ich.id || ich.istLeitung || (verwalten && x.veranstaltungId === v.id)
    return (
      <div className="row wrap" key={x.id}>
        <span className="ext" aria-hidden="true">
          {kuerzel(x)}
        </span>
        <a className="tbtn" href={x.link ?? '#'} target="_blank" rel="noopener noreferrer">
          <span className="t" style={{ overflowWrap: 'anywhere' }}>
            {x.titel}
          </span>
          <span className="meta">
            {x.personId ? `von ${x.personId === ich.id ? 'dir' : personName(d, x.personId)}` : x.gemeindeId ? `von ${d.gemeinden.get(x.gemeindeId) ?? 'Gast'}` : ''} · {datumKurz(x.erstelltAm)}
          </span>
        </a>
        {darf && loeschen !== x.id && (
          <button className="btn sm ghost" aria-label={`„${x.titel}“ entfernen`} onClick={() => setLoeschen(x.id)}>
            ×
          </button>
        )}
        {loeschen === x.id && (
          <div className="bestaetigen">
            „{x.titel}“ in den Papierkorb legen? Du kannst den Link 30 Tage lang wiederherstellen. Die Datei selbst bleibt, wo sie ist.
            <div className="act2" style={{ marginTop: 8 }}>
              <button className="btn no sm" onClick={() => void weg(x)}>
                In den Papierkorb
              </button>
              <button className="btn ghost sm" onClick={() => setLoeschen(null)}>
                Abbrechen
              </button>
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <>
      <button className="btn ghost wide" style={{ margin: 0 }} onClick={hinzufuegen}>
        + Link zu einer Datei
      </button>
      <h3>Diese Veranstaltung</h3>
      <div className="card">{eigene.length ? eigene.map(zeile) : <div className="empty">Noch keine Dateien</div>}</div>
      {v.konzeptId && (
        <>
          <h3>Vom Konzept „{d.konzepte.get(v.konzeptId) ?? v.titel}“ · in allen Aufführungen</h3>
          <div className="card">{vomKonzept.length ? vomKonzept.map(zeile) : <div className="empty">Noch keine Dateien am Konzept</div>}</div>
        </>
      )}
      <p className="meta hinweis-text">
        Die Dateien selbst liegen in OneDrive oder SharePoint, hier steht nur der Link. Tipp auf eine Datei öffnet sie.
      </p>
    </>
  )
}

export function LinkSheet({
  offen,
  v,
  d,
  schliessen,
  fertig,
}: {
  offen: boolean
  v: Veranstaltung
  d: Daten
  schliessen: () => void
  fertig: (text: string) => Promise<void>
}) {
  const [titel, setTitel] = useState('')
  const [link, setLink] = useState('')
  const [amKonzept, setAmKonzept] = useState(false)
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)

  useEffect(() => {
    if (!offen) return
    setTitel('')
    setLink('')
    setAmKonzept(false)
    setFehler('')
  }, [offen])

  const speichern = async (e: FormEvent) => {
    e.preventDefault()
    if (!titel.trim()) return setFehler('Bitte einen Namen eintragen, z. B. „Ablaufplan“.')
    const l = linkPruefen(link)
    if (!l.ok) return setFehler(l.fehler)
    setLaeuft(true)
    const { error } = await supabase.from('dateien').insert({
      titel: titel.trim(),
      link: l.link,
      ...(amKonzept && v.konzeptId ? { konzept_id: v.konzeptId } : { veranstaltung_id: v.id }),
    })
    setLaeuft(false)
    if (error) return setFehler(fehlerText(error))
    await fertig(amKonzept ? 'Hinzugefügt. Der Link steht jetzt in allen Aufführungen.' : 'Hinzugefügt. Alle, die die Veranstaltung sehen, können ihn öffnen.')
  }

  return (
    <Sheet titel="Link zu einer Datei" offen={offen} schliessen={schliessen}>
      <p className="meta" style={{ display: 'block' }}>
        In OneDrive oder SharePoint die Datei auswählen → „Teilen“ → „Link kopieren“ und hier einfügen. Prüfe dabei, wer den Link öffnen
        darf.
      </p>
      <form className="form" style={{ padding: '8px 0 0' }} onSubmit={speichern} noValidate>
        <label>
          Name
          <input value={titel} onChange={(e) => setTitel(e.target.value)} placeholder="z. B. Ablaufplan" maxLength={160} />
        </label>
        <label>
          Link
          <input
            type="url"
            inputMode="url"
            autoCapitalize="off"
            autoComplete="off"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="https://…"
          />
        </label>
        {v.konzeptId && (
          <label className="cb">
            <input type="checkbox" checked={amKonzept} onChange={(e) => setAmKonzept(e.target.checked)} />
            Für alle Aufführungen von „{d.konzepte.get(v.konzeptId) ?? v.titel}“
          </label>
        )}
        {fehler && <p className="fehler" role="alert">{fehler}</p>}
        <button className="btn" disabled={laeuft}>
          {laeuft ? 'Wird gespeichert …' : 'Hinzufügen'}
        </button>
        <button type="button" className="btn ghost" onClick={schliessen}>
          Abbrechen
        </button>
      </form>
    </Sheet>
  )
}
