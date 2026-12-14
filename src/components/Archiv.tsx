// Etappe 4b: Nachbesprechung, Konzepte und „Nochmal aufführen“
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Sheet } from './Bausteine'
import { Icon } from './Icon'
import { personName } from './Veranstaltung'
import { supabase } from '../lib/supabase'
import { darfVerwalten, datumMitJahr, fehlerText, heute, plusTage, type Daten, type IchKurz, type Veranstaltung } from '../lib/daten'

/** Alle Aufführungen eines Konzepts, älteste zuerst (nur die, die man sehen darf) */
export const auffuehrungen = (d: Daten, konzeptId: string | null) =>
  konzeptId ? d.veranstaltungen.filter((x) => x.konzeptId === konzeptId).sort((a, b) => (a.datum < b.datum ? -1 : 1)) : []

/** „2. Aufführung“ */
export const auffuehrungNr = (d: Daten, v: Veranstaltung) => auffuehrungen(d, v.konzeptId).findIndex((x) => x.id === v.id) + 1

/** Zeile in der Ort/Zeitplan-Karte: „Konzept „Star-Wars-GoDi“ · 2. Aufführung“ */
export function KonzeptZeile({ v, d, oeffnen }: { v: Veranstaltung; d: Daten; oeffnen: () => void }) {
  const alle = auffuehrungen(d, v.konzeptId)
  if (!v.konzeptId || !alle.length) return null
  return (
    <button className="row hint konzept-zeile" onClick={oeffnen}>
      <span className="grow">
        <span className="t">
          Konzept „{d.konzepte.get(v.konzeptId) ?? v.titel}“ · {auffuehrungNr(d, v)}. Aufführung
        </span>
        <span className="meta">
          {alle.length} {alle.length === 1 ? 'Aufführung' : 'Aufführungen'} mit Notizen ansehen
        </span>
      </span>
      <Icon name="chev" />
    </button>
  )
}

export function KonzeptSheet({ offen, v, d, schliessen }: { offen: boolean; v: Veranstaltung; d: Daten; schliessen: () => void }) {
  const navigate = useNavigate()
  const alle = auffuehrungen(d, v.konzeptId)
  return (
    <Sheet titel={`Konzept „${d.konzepte.get(v.konzeptId ?? '') ?? v.titel}“`} offen={offen} schliessen={schliessen}>
      <p className="meta" style={{ display: 'block' }}>
        {alle.length} {alle.length === 1 ? 'Aufführung' : 'Aufführungen'}. Die Notizen aus der Nachbesprechung helfen beim nächsten Mal.
      </p>
      <div className="card">
        {alle.map((x, i) => (
          <button
            className="row hint"
            key={x.id}
            style={{ alignItems: 'flex-start' }}
            onClick={() => {
              schliessen()
              navigate(`/veranstaltungen/${x.id}`)
            }}
          >
            <span className="grow">
              <span className="t">
                {i + 1}. Aufführung · {datumMitJahr(x.datum)}
              </span>
              <span className="meta">
                <span>{x.ort}</span>
                {x.leitungId && <span>Leitung: {personName(d, x.leitungId)}</span>}
                {x.id === v.id && <span className="chip acc">du bist hier</span>}
              </span>
              {x.nachbesprechung && (
                <span className="meta" style={{ display: 'block', whiteSpace: 'pre-wrap' }}>
                  {x.nachbesprechung}
                </span>
              )}
            </span>
            <Icon name="chev" />
          </button>
        ))}
      </div>
      <button className="btn ghost wide" onClick={schliessen}>
        Schließen
      </button>
    </Sheet>
  )
}

/** Notizfeld bei vergangenen Veranstaltungen */
export function Nachbesprechung({
  v,
  ich,
  gespeichert,
}: {
  v: Veranstaltung
  ich: IchKurz
  gespeichert: (text: string) => Promise<void>
}) {
  const verwalten = darfVerwalten(v, ich)
  const [text, setText] = useState(v.nachbesprechung ?? '')
  const [laeuft, setLaeuft] = useState(false)
  const [fehler, setFehler] = useState('')
  useEffect(() => setText(v.nachbesprechung ?? ''), [v.id, v.nachbesprechung])

  const speichern = async () => {
    setLaeuft(true)
    const { error } = await supabase.from('veranstaltungen').update({ nachbesprechung: text.trim() || null }).eq('id', v.id)
    setLaeuft(false)
    if (error) return setFehler(fehlerText(error))
    setFehler('')
    await gespeichert('Gespeichert. Die Notiz erscheint beim Konzept und bei der nächsten Aufführung.')
  }

  return (
    <div className="card note">
      <div className="tbar">
        <b>Nachbesprechung</b>
        <span className="chip">vorbei</span>
      </div>
      {verwalten ? (
        <>
          <textarea
            rows={4}
            style={{ marginTop: 8 }}
            value={text}
            maxLength={5000}
            onChange={(e) => setText(e.target.value)}
            placeholder="Was lief gut, was machen wir nächstes Mal anders?"
            aria-label="Nachbesprechung"
          />
          {fehler && <p className="fehler" role="alert">{fehler}</p>}
          <button className="btn sm ghost" style={{ marginTop: 8 }} disabled={laeuft || text === (v.nachbesprechung ?? '')} onClick={() => void speichern()}>
            {laeuft ? 'Wird gespeichert …' : 'Speichern'}
          </button>
        </>
      ) : (
        <p style={{ whiteSpace: 'pre-wrap' }}>{v.nachbesprechung || 'Noch keine Notizen. Die Veranstaltungsleitung trägt sie ein.'}</p>
      )}
    </div>
  )
}

export function NochmalSheet({
  offen,
  v,
  d,
  ich,
  schliessen,
}: {
  offen: boolean
  v: Veranstaltung
  d: Daten
  ich: IchKurz
  schliessen: () => void
}) {
  const navigate = useNavigate()
  const [titel, setTitel] = useState('')
  const [datum, setDatum] = useState('')
  const [ort, setOrt] = useState('')
  const [leitung, setLeitung] = useState('')
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)

  useEffect(() => {
    if (!offen) return
    setTitel(v.titel)
    setDatum(plusTage(heute(), 60))
    setOrt(v.ort)
    setLeitung(ich.id)
    setFehler('')
  }, [offen]) // eslint-disable-line react-hooks/exhaustive-deps

  const aufgaben = d.aufgaben.filter((a) => a.veranstaltungId === v.id).length
  const zeitplan = d.zeitplan.filter((z) => z.veranstaltungId === v.id).length
  const termine = d.termine.filter((t) => t.veranstaltungId === v.id).length
  const dateien = d.dateien.filter((x) => x.veranstaltungId === v.id && x.link).length
  const hatGeraete = d.technik.has(v.id) && d.technik.get(v.id)!.status !== 'abgelehnt'
  const technikText = hatGeraete
    ? 'Die Technik vom letzten Mal geht automatisch als neue Anfrage an die Technik. Sie prüft, ob am neuen Tag alles frei ist.'
    : 'Technik bei Bedarf danach in der neuen Aufführung anfragen.'
  const teile = [
    zeitplan ? 'der Zeitplan' : '',
    termine ? `${termine} ${termine === 1 ? 'Termin' : 'Termine'} wie Proben (mit gleichem Abstand, ohne Eingetragene)` : '',
    aufgaben ? `${aufgaben} ${aufgaben === 1 ? 'Aufgabe' : 'Aufgaben'} (ohne Personen, Deadlines passend verschoben)` : '',
    dateien ? `${dateien} ${dateien === 1 ? 'Datei' : 'Dateien'}` : '',
  ].filter(Boolean)

  const anlegen = async (e: FormEvent) => {
    e.preventDefault()
    if (!titel.trim() || !datum) return setFehler('Bitte Name und Datum eintragen.')
    setLaeuft(true)
    const { data, error } = await supabase.rpc('veranstaltung_nochmal', {
      p_quelle: v.id,
      p_titel: titel.trim(),
      p_datum: datum,
      p_ort: ort,
      p_leitung_id: leitung || ich.id,
    })
    // Beginn mitnehmen (darf, wer die neue Aufführung verwaltet)
    if (!error && data && v.beginn && (ich.istLeitung || (leitung || ich.id) === ich.id))
      await supabase.from('veranstaltungen').update({ beginn: v.beginn }).eq('id', String(data))
    setLaeuft(false)
    if (error || !data) return setFehler(fehlerText(error))
    schliessen()
    navigate(`/veranstaltungen/${String(data)}`, {
      state: { meldung: aufgaben ? 'Neue Aufführung angelegt. Jetzt die Aufgaben verteilen.' : 'Neue Aufführung angelegt.' },
    })
  }

  return (
    <Sheet titel="Nochmal aufführen" offen={offen} schliessen={schliessen}>
      <p className="meta" style={{ display: 'block' }}>
        {teile.length ? `Kopiert werden ${teile.join(', ').replace(/, ([^,]*)$/, ' und $1')}.` : 'Es gibt nichts zu kopieren, die neue Aufführung startet leer.'}{' '}
        Beide Aufführungen hängen danach am selben Konzept, mit allen Notizen.
      </p>
      <form className="form" style={{ padding: '8px 0 0' }} onSubmit={anlegen} noValidate>
        <label>
          Name
          <input value={titel} onChange={(e) => setTitel(e.target.value)} maxLength={120} />
        </label>
        <div className="two">
          <label>
            Datum
            <input type="date" value={datum} onChange={(e) => setDatum(e.target.value)} />
          </label>
          <label>
            Leitung
            <select value={leitung} onChange={(e) => setLeitung(e.target.value)}>
              {[...d.personen.values()]
                .filter((p) => !p.entfernt)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id === ich.id ? `${p.name} (du)` : p.name}
                  </option>
                ))}
            </select>
          </label>
        </div>
        <label>
          Ort
          <input value={ort} onChange={(e) => setOrt(e.target.value)} maxLength={120} />
        </label>
        <p className="meta" style={{ display: 'block', margin: 0 }}>
          {technikText}
        </p>
        {fehler && <p className="fehler" role="alert">{fehler}</p>}
        <button className="btn" disabled={laeuft}>
          {laeuft ? 'Wird angelegt …' : 'Neue Aufführung anlegen'}
        </button>
        <button type="button" className="btn ghost" onClick={schliessen}>
          Abbrechen
        </button>
      </form>
    </Sheet>
  )
}
