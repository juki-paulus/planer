// „Neu in der App“: einmal nach einem Update, und zum Nachlesen im Profil (16.12.2026)
import { useEffect, useState } from 'react'
import { Sheet } from './Bausteine'
import { useAnmeldung } from '../lib/anmeldung'
import { heute, datumKurz } from '../lib/daten'
import { alsGesehenMerken, fuerMich, NEUIGKEITEN, ungesehen, type Neuigkeit } from '../lib/neuigkeiten'

export function NeuigkeitenListe({ eintraege }: { eintraege: Neuigkeit[] }) {
  return (
    <>
      {eintraege.map((e) => (
        <div key={e.id} style={{ marginBottom: 12 }}>
          <b>{datumKurz(e.datum)}</b>
          <ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>
            {e.punkte.map((p, i) => (
              <li key={i} style={{ marginBottom: 6 }}>
                {p.text}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </>
  )
}

/** Zeigt sich von selbst, wenn es seit dem letzten Öffnen etwas Neues gibt */
export function NeuigkeitenHinweis() {
  const { ich } = useAnmeldung()
  const [neu, setNeu] = useState<Neuigkeit[]>([])

  useEffect(() => {
    if (!ich) return
    const l = ungesehen(ich, heute())
    if (l.length) setNeu(l)
    else alsGesehenMerken()
  }, [ich])

  const fertig = () => {
    alsGesehenMerken()
    setNeu([])
  }

  return (
    <Sheet titel="Neu in der App" offen={neu.length > 0} schliessen={fertig}>
      <NeuigkeitenListe eintraege={neu} />
      <button className="btn wide" onClick={fertig}>
        Alles klar
      </button>
    </Sheet>
  )
}

/** Profil → „Was ist neu?“ */
export function NeuigkeitenProfil() {
  const { ich } = useAnmeldung()
  const [offen, setOffen] = useState(false)
  if (!ich) return null
  const alle = fuerMich(NEUIGKEITEN, ich).slice(0, 10)
  if (!alle.length) return null
  return (
    <>
      <h3>Was ist neu?</h3>
      <div className="card">
        <p className="meta" style={{ display: 'block', margin: 0 }}>
          Zuletzt: {datumKurz(alle[0].datum)} · {alle[0].punkte.length} {alle[0].punkte.length === 1 ? 'Änderung' : 'Änderungen'}
        </p>
        <button className="btn ghost wide" onClick={() => setOffen(true)}>
          Änderungen ansehen
        </button>
      </div>
      <Sheet titel="Was ist neu?" offen={offen} schliessen={() => setOffen(false)}>
        <NeuigkeitenListe eintraege={alle} />
        <button className="btn wide" onClick={() => setOffen(false)}>
          Schließen
        </button>
      </Sheet>
    </>
  )
}
