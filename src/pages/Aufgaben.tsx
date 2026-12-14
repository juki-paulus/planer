// Allgemeine Aufgaben (Sitzung 14.12.2026): Aufgaben, die zu keiner Veranstaltung gehören.
// Alle Mitglieder sehen sie und können freie übernehmen; anlegen und verteilen kann die Leitung.
import { useState } from 'react'
import { Kopf } from '../components/Layout'
import { useMeldung } from '../components/Bausteine'
import { AufgabeSheet, AufgabeZeile, type Ergebnis } from '../components/Veranstaltung'
import { Sitzung } from '../components/Sitzung'
import { NeueAufgabeSheet } from './VeranstaltungDetail'
import { useAnmeldung } from '../lib/anmeldung'
import { useDaten, type Aufgabe } from '../lib/daten'

export function Aufgaben() {
  const { ich } = useAnmeldung()
  const { daten, fehler, laden } = useDaten()
  const [aufgabeId, setAufgabeId] = useState<string | null>(null)
  const [neu, setNeu] = useState(false)
  const [sitzung, setSitzung] = useState(false)
  const [meldung, zeigeMeldung] = useMeldung()

  if (!ich) return null
  const alle = (daten?.aufgaben ?? []).filter((a) => !a.veranstaltungId)
  const frei = alle.filter((a) => !a.personId && !a.erledigtAm)
  const verteilt = alle.filter((a) => a.personId && !a.erledigtAm)
  const erledigt = alle.filter((a) => a.erledigtAm).sort((a, b) => (b.erledigtAm ?? '').localeCompare(a.erledigtAm ?? ''))
  const offen = frei.length + verteilt.length

  const ausfuehren = (p: Promise<Ergebnis>) =>
    void p.then(async (r) => {
      zeigeMeldung(r.text)
      await laden()
    })
  const zeile = (a: Aufgabe) =>
    daten && <AufgabeZeile key={a.id} a={a} d={daten} ich={ich} oeffnen={(x) => setAufgabeId(x.id)} ausfuehren={ausfuehren} />

  return (
    <>
      <Kopf titel="Allgemeine Aufgaben" sub={daten ? `${offen} offen · gehören zu keiner Veranstaltung` : 'Wird geladen …'} zurueck="/veranstaltungen" />
      <main className="main">
        {fehler && (
          <div className="card note" role="alert">
            <b>Konnte nicht geladen werden.</b>
            <button className="btn ghost wide" onClick={() => void laden()}>
              Nochmal versuchen
            </button>
          </div>
        )}
        {!daten && !fehler && <div className="card empty">Wird geladen …</div>}

        {daten && ich.istLeitung && (
          <>
            <button className={`btn wide${sitzung ? '' : ' ghost'}`} style={{ margin: '0 0 4px' }} aria-pressed={sitzung} onClick={() => setSitzung(!sitzung)}>
              {sitzung ? 'Fertig mit Verteilen' : 'Aufgaben verteilen (Sitzung)'}
            </button>
            {!sitzung && (
              <button className="btn ghost wide" style={{ margin: '8px 0 0' }} onClick={() => setNeu(true)}>
                + Allgemeine Aufgabe
              </button>
            )}
          </>
        )}

        {daten && sitzung && ich.istLeitung && (
          <Sitzung
            v={null}
            d={daten}
            ich={ich}
            geaendert={async (t) => {
              if (t) zeigeMeldung(t)
              await laden()
            }}
          />
        )}

        {daten && !sitzung && (
          <>
            {frei.length > 0 && (
              <>
                <h3>Sucht noch jemanden · {frei.length}</h3>
                <div className="card">{frei.map(zeile)}</div>
              </>
            )}
            <h3>Verteilt</h3>
            <div className="card">{verteilt.length ? verteilt.map(zeile) : <div className="empty">Noch nichts verteilt</div>}</div>
            {erledigt.length > 0 && (
              <details className="card" style={{ marginTop: 14 }}>
                <summary>Erledigt · {erledigt.length}</summary>
                {erledigt.map(zeile)}
              </details>
            )}
            <p className="meta hinweis-text">
              {ich.istLeitung
                ? 'Für alles, was zu keiner Veranstaltung gehört. Alle Mitglieder sehen die Liste und können freie Aufgaben übernehmen.'
                : 'Für alles, was zu keiner Veranstaltung gehört. Freie Aufgaben kannst du übernehmen; verteilen kann die Leitung.'}
            </p>
          </>
        )}
      </main>

      {daten && (
        <>
          <NeueAufgabeSheet
            offen={neu}
            v={null}
            d={daten}
            ich={ich}
            schliessen={() => setNeu(false)}
            fertig={async (t) => {
              if (t) {
                setNeu(false)
                zeigeMeldung(t)
              }
              await laden()
            }}
          />
          <AufgabeSheet
            aufgabe={daten.aufgaben.find((a) => a.id === aufgabeId) ?? null}
            d={daten}
            ich={ich}
            schliessen={() => setAufgabeId(null)}
            fertig={async (text) => {
              if (text) {
                setAufgabeId(null)
                zeigeMeldung(text)
              }
              await laden()
            }}
          />
        </>
      )}
      {meldung}
    </>
  )
}
