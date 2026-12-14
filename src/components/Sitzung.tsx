// Etappe 4b: „Aufgaben verteilen“ für die Sitzung
// Alle offenen Aufgaben untereinander; Person und Deadline direkt ändern, jede Änderung wird sofort gespeichert.
import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { fehlerText, heute, plusTage, type Aufgabe, type Daten, type IchKurz, type Veranstaltung } from '../lib/daten'

export function Sitzung({
  v,
  d,
  ich,
  geaendert,
}: {
  /** leer = allgemeine Aufgaben (ohne Veranstaltung) */
  v: Veranstaltung | null
  d: Daten
  ich: IchKurz
  geaendert: (text: string) => Promise<void>
}) {
  const vid = v?.id ?? null
  const offen = d.aufgaben.filter((a) => a.veranstaltungId === vid && !a.erledigtAm)
  const leute = [...d.personen.values()].filter((p) => !p.entfernt)
  // „Ich wirke mit“: wen die Leitung beim Verteilen ansprechen kann
  const mw = v ? d.mitwirkende.filter((m) => m.veranstaltungId === v.id).map((m) => m.personId) : []
  const name = (id: string) => d.personen.get(id)?.name ?? 'Ehemaliges Mitglied'
  const wirkenMit = mw.map(name)
  const nochOhne = mw.filter((id) => !d.aufgaben.some((a) => a.veranstaltungId === vid && a.personId === id)).map(name)
  const [titel, setTitel] = useState('')
  const [person, setPerson] = useState('')
  const vorschlag = plusTage(heute(), 7)
  const [faellig, setFaellig] = useState(!v || vorschlag < v.datum ? vorschlag : v.datum < heute() ? heute() : v.datum)
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)

  const aendern = async (a: Aufgabe, werte: Record<string, unknown>, ok: string) => {
    const { error } = await supabase.from('aufgaben').update(werte).eq('id', a.id)
    await geaendert(error ? fehlerText(error) : ok)
  }

  const hinzufuegen = async (e: FormEvent) => {
    e.preventDefault()
    if (!titel.trim()) return setFehler('Schreib zuerst, was zu tun ist.')
    if (!faellig) return setFehler('Bitte eine Deadline eintragen.')
    setLaeuft(true)
    const { error } = await supabase.from('aufgaben').insert({ veranstaltung_id: vid, titel: titel.trim(), person_id: person || null, faellig_am: faellig })
    setLaeuft(false)
    if (error) return setFehler(fehlerText(error))
    setTitel('')
    setPerson('')
    setFehler('')
    await geaendert('Hinzugefügt.')
  }

  const personAuswahl = (wert: string, aendern: (w: string) => void, label: string) => (
    <select value={wert} onChange={(e) => aendern(e.target.value)} aria-label={label}>
      <option value="">Noch offen</option>
      {leute.map((p) => (
        <option key={p.id} value={p.id}>
          {p.id === ich.id ? `${p.name} (du)` : p.name}
        </option>
      ))}
    </select>
  )

  return (
    <>
      <p className="meta hinweis-text">Für die Sitzung: Person und Deadline direkt ändern, alles wird sofort gespeichert.</p>
      {wirkenMit.length > 0 && (
        <p className="meta hinweis-text">
          <b>Wirken mit:</b> {wirkenMit.join(', ')} – noch ohne Aufgabe: {nochOhne.length ? nochOhne.join(', ') : 'niemand'}
        </p>
      )}
      <div className="card">
        {offen.map((a) => (
          <div className="qrow" key={a.id}>
            <span className="t">{a.titel}</span>
            {a.gemeindeId ? (
              <select value="g" disabled aria-label={`Zuständig für ${a.titel}`}>
                <option value="g">{d.gemeinden.get(a.gemeindeId) ?? 'Gemeinde'}</option>
              </select>
            ) : (
              personAuswahl(
                a.personId ?? '',
                (w) => void aendern(a, { person_id: w || null }, w ? `${d.personen.get(w)?.name} ist zuständig für „${a.titel}“.` : `„${a.titel}“ sucht wieder jemanden.`),
                `Zuständig für ${a.titel}`,
              )
            )}
            <input
              type="date"
              key={a.faelligAm}
              defaultValue={a.faelligAm}
              aria-label={`Deadline für ${a.titel}`}
              onChange={(e) => {
                if (e.target.value && e.target.value !== a.faelligAm) void aendern(a, { faellig_am: e.target.value }, 'Deadline geändert.')
              }}
            />
          </div>
        ))}
        {!offen.length && <div className="empty">Keine offenen Aufgaben.</div>}
        <form className="qrow neu" onSubmit={hinzufuegen} noValidate>
          <input className="full" value={titel} onChange={(e) => setTitel(e.target.value)} placeholder="Neue Aufgabe" aria-label="Neue Aufgabe" maxLength={120} />
          {personAuswahl(person, setPerson, 'Zuständig für die neue Aufgabe')}
          <input type="date" value={faellig} onChange={(e) => setFaellig(e.target.value)} aria-label="Deadline der neuen Aufgabe" />
          {fehler && (
            <p className="fehler full" role="alert">
              {fehler}
            </p>
          )}
          <button className="btn sm full" disabled={laeuft}>
            Hinzufügen
          </button>
        </form>
      </div>
    </>
  )
}
