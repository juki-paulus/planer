import { useState } from 'react'
import { Kopf } from '../components/Layout'
import { VeranstaltungKarte } from '../components/Veranstaltung'
import { AnfrageSheet } from '../components/Technik'
import { BestandAnsicht } from '../components/Bestand'
import { TechnikKalender } from '../components/TechnikKalender'
import { useMeldung } from '../components/Bausteine'
import { useAnmeldung } from '../lib/anmeldung'
import { heute, useBestand, useDaten, type Veranstaltung } from '../lib/daten'
import { speicherName } from '../lib/config'

const gemerkt = () => {
  try {
    const w = localStorage.getItem(speicherName('juki.technik'))
    return w === 'bestand' || w === 'kalender' ? w : 'anfragen'
  } catch {
    return 'anfragen'
  }
}

// Technik-Bereich: Anfragen nach Stand (5a) und Bestand mit Defekten und Inventur (5b-1); Kalender folgt
export function Technik() {
  const { ich } = useAnmeldung()
  const { daten, fehler, laden } = useDaten()
  const { bestand, fehler: bestandFehler, laden: bestandLaden } = useBestand()
  const [anfrage, setAnfrage] = useState(false)
  const [ansicht, setAnsicht] = useState<'anfragen' | 'bestand' | 'kalender'>(gemerkt)
  const [meldung, zeigeMeldung] = useMeldung()
  if (!ich) return null

  if (!ich.istTechnik) {
    return (
      <>
        <Kopf titel="Technik" />
        <main className="main">
          <div className="card empty">Diese Seite ist für die Technik. Den Stand einer Technik-Anfrage siehst du in der Veranstaltung im Reiter Technik.</div>
        </main>
      </>
    )
  }

  const h = heute()
  const mit = (status: string[]) =>
    (daten?.veranstaltungen ?? []).filter((v) => v.datum >= h && status.includes(daten!.technik.get(v.id)?.status ?? ''))
  const neu = mit(['angefragt'])
  const inArbeit = mit(['angenommen'])
  const geplant = mit(['geplant'])
  const abgelehnt = mit(['abgelehnt'])
  const ohneVorOrt = [...inArbeit, ...geplant].filter((v) => !daten!.vorOrt.some((o) => o.veranstaltungId === v.id)).length

  const abschnitt = (titel: string, liste: Veranstaltung[], leer: string) => (
    <>
      <h3>
        {titel} · {liste.length}
      </h3>
      {liste.map((v) => (
        <VeranstaltungKarte key={v.id} v={v} d={daten!} reiter="technik" />
      ))}
      {!liste.length && <div className="card empty">{leer}</div>}
    </>
  )

  return (
    <>
      <Kopf
        titel="Technik"
        sub={
          ansicht === 'kalender'
            ? 'Wo ist Technik verplant, passt ein Termin?'
            : ansicht === 'bestand'
              ? bestand
                ? `${bestand.teile.length} Positionen · ${new Set(bestand.defekte.filter((x) => !x.repariertAm).map((x) => x.teilId)).size} mit Defekt`
                : 'Bestand'
              : daten
                ? `${neu.length} neu · ${inArbeit.length} in Arbeit · ${geplant.length} geplant${ohneVorOrt ? ` · ${ohneVorOrt} ohne Techniker` : ''}`
                : 'Anfragen und Bestand'
        }
      />
      <main className="main">
        <div className="seg seg3" style={{ marginTop: 0 }}>
          {(
            [
              ['anfragen', 'Anfragen'],
              ['bestand', 'Bestand'],
              ['kalender', 'Kalender'],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              className={ansicht === k ? 'on' : ''}
              aria-pressed={ansicht === k}
              onClick={() => {
                setAnsicht(k)
                try {
                  localStorage.setItem(speicherName('juki.technik'), k)
                } catch {
                  /* egal */
                }
              }}
            >
              {l}
            </button>
          ))}
        </div>

        {ansicht === 'bestand' && (
          <>
            {bestandFehler && (
              <div className="card note" role="alert">
                <b>Bestand konnte nicht geladen werden.</b>
                <button className="btn ghost wide" onClick={() => void bestandLaden()}>
                  Nochmal versuchen
                </button>
              </div>
            )}
            {(!bestand || !daten) && !bestandFehler && <div className="card empty">Wird geladen …</div>}
            {bestand && daten && (
              <BestandAnsicht
                b={bestand}
                d={daten}
                ich={ich}
                geaendert={async (text) => {
                  if (text) zeigeMeldung(text)
                  await bestandLaden()
                }}
              />
            )}
          </>
        )}

        {ansicht === 'anfragen' && (
          <>
            <button className="btn wide" style={{ marginTop: 0 }} onClick={() => setAnfrage(true)}>
              + Anfrage
            </button>
            {fehler && (
              <div className="card note" role="alert">
                <b>Konnte nicht geladen werden.</b>
                <button className="btn ghost wide" onClick={() => void laden()}>
                  Nochmal versuchen
                </button>
              </div>
            )}
            {!daten && !fehler && <div className="card empty">Wird geladen …</div>}
            {daten && (
              <>
                {abschnitt('Neu angefragt', neu, 'Keine neuen Anfragen.')}
                {abschnitt('Angenommen, in Arbeit', inArbeit, 'Gerade nichts in Arbeit.')}
                {abschnitt('Geplant', geplant, 'Noch nichts geplant.')}
                {abgelehnt.length > 0 && abschnitt('Abgelehnt', abgelehnt, '')}
              </>
            )}
          </>
        )}

        {ansicht === 'kalender' && (
          <>
            {(fehler || bestandFehler) && (
              <div className="card note" role="alert">
                <b>Konnte nicht geladen werden.</b>
                <button className="btn ghost wide" onClick={() => void Promise.all([laden(), bestandLaden()])}>
                  Nochmal versuchen
                </button>
              </div>
            )}
            {(!daten || !bestand) && !fehler && !bestandFehler && <div className="card empty">Wird geladen …</div>}
            {daten && bestand && <TechnikKalender d={daten} b={bestand} />}
          </>
        )}
      </main>
      <AnfrageSheet offen={anfrage} schliessen={() => setAnfrage(false)} />
      {meldung}
    </>
  )
}
