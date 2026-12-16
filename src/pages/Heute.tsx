import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Kopf } from '../components/Layout'
import { Icon, type IconName } from '../components/Icon'
import { useMeldung } from '../components/Bausteine'
import { AufgabeSheet, AufgabeZeile, personName, type Ergebnis } from '../components/Veranstaltung'
import { technikHinweise } from '../components/Technik'
import { ErinnerungenKarte } from '../components/Erinnerungen'
import { terminWann } from '../components/Termine'
import { supabase } from '../lib/supabase'
import { useAnmeldung } from '../lib/anmeldung'
import { datumKurz, heute, tageBis, useDaten, type Daten, type IchKurz } from '../lib/daten'

type Hinweis = { key: string; farbe: string; titel: string; text: string; ziel: string; reiter?: string }

/** Hinweise wie im Prototyp: was gerade Aufmerksamkeit braucht */
function hinweiseFuer(d: Daten, ich: IchKurz): Hinweis[] {
  const h = heute()
  const raus: Hinweis[] = []
  for (const v of d.veranstaltungen.filter((x) => x.datum >= h)) {
    const offen = d.aufgaben.filter((a) => a.veranstaltungId === v.id && !a.erledigtAm)
    const ziel = `/veranstaltungen/${v.id}`
    // Veranstaltungsleitung und hauptamtliche Begleitung bekommen dieselben Hinweise
    const aufsicht = v.leitungId === ich.id ? 'du leitest' : v.begleitungId === ich.id ? 'du begleitest' : ''
    if (aufsicht) {
      const frei = offen.filter((a) => !a.personId && !a.gemeindeId).length
      if (frei)
        raus.push({ key: `frei-${v.id}`, farbe: 'org', titel: `${frei} ${frei === 1 ? 'Aufgabe' : 'Aufgaben'} noch ohne Zuständige`, text: `${v.titel} · ${aufsicht}`, ziel })
      for (const a of offen.filter((x) => (x.personId || x.gemeindeId) && x.personId !== ich.id && tageBis(x.faelligAm) < 0)) {
        const wer = a.personId ? personName(d, a.personId) : (d.gemeinden.get(a.gemeindeId ?? '') ?? 'Gast')
        raus.push({ key: `ueber-${a.id}`, farbe: 'red', titel: `${wer}: „${a.titel}“ ist überfällig`, text: `${v.titel} · ${aufsicht}`, ziel })
      }
    }
    // Termine (Proben, Planungstreffen) in den nächsten 14 Tagen bei Veranstaltungen, an denen ich beteiligt bin
    const beteiligt =
      v.leitungId === ich.id ||
      v.begleitungId === ich.id ||
      offen.some((a) => a.personId === ich.id) ||
      d.vorOrt.some((o) => o.veranstaltungId === v.id && o.personId === ich.id) ||
      d.helfende.some((x) => x.veranstaltungId === v.id && x.personId === ich.id) ||
      d.mitwirkende.some((x) => x.veranstaltungId === v.id && x.personId === ich.id)
    if (beteiligt) {
      for (const t of d.termine.filter((x) => x.veranstaltungId === v.id && x.datum >= h && tageBis(x.datum) <= 14 && !x.personen.includes(ich.id)))
        raus.push({ key: `termin-${t.id}`, farbe: 'acc', titel: `${t.titel} · ${terminWann(t)}: Bist du dabei?`, text: `${v.titel}${t.ort ? ` · ${t.ort}` : ''}`, ziel })
    }
    if (v.helfendeGesucht) {
      const dabei = d.helfende.filter((x) => x.veranstaltungId === v.id)
      const fehlen = v.helfendeGesucht - dabei.length
      if (fehlen > 0 && !dabei.some((x) => x.personId === ich.id))
        raus.push({ key: `helf-${v.id}`, farbe: 'acc', titel: `${fehlen} ${fehlen === 1 ? 'Person' : 'Personen'} gesucht`, text: `${v.titel} · ${datumKurz(v.datum)}`, ziel })
    }
  }
  return raus
}

export function Heute() {
  const { ich } = useAnmeldung()
  const { daten, fehler, laden } = useDaten()
  const [offeneEinladungen, setOffeneEinladungen] = useState(0)
  const [aufgabeId, setAufgabeId] = useState<string | null>(null)
  const [meldung, zeigeMeldung] = useMeldung()

  useEffect(() => {
    if (!ich?.istLeitung) return
    void supabase.rpc('einladungsstatus').then(({ data }) => {
      setOffeneEinladungen(((data ?? []) as { zuletzt_angemeldet_am: string | null }[]).filter((x) => !x.zuletzt_angemeldet_am).length)
    })
  }, [ich?.istLeitung])

  if (!ich) return null

  const hinweise = daten
    ? [
        ...technikHinweise(daten, ich).map((t) => ({ ...t, ziel: `/veranstaltungen/${t.veranstaltungId}`, reiter: 'technik' })),
        ...hinweiseFuer(daten, ich),
      ]
    : []
  // Anfragen aus dem Gast-Zugang, die noch niemand verteilt hat (nur Leitung)
  if (ich.istLeitung && daten) {
    for (const v of daten.veranstaltungen.filter((x) => x.anfrageStatus === 'offen').reverse()) {
      hinweise.unshift({
        key: `anfrage-${v.id}`,
        farbe: 'acc',
        titel: `Neue Anfrage${v.anfrageVon ? ` von ${v.anfrageVon}` : ''}: ${v.titel}`,
        text: `${datumKurz(v.datum)} · bitte an Technik und/oder Helfende verteilen`,
        ziel: `/veranstaltungen/${v.id}`,
      })
    }
  }
  if (ich.istLeitung && offeneEinladungen > 0) {
    hinweise.unshift({
      key: 'einladungen',
      farbe: 'acc',
      titel: `${offeneEinladungen} ${offeneEinladungen === 1 ? 'Einladung ist' : 'Einladungen sind'} noch offen`,
      text: 'Noch nie angemeldet · unter Mitglieder erneut senden',
      ziel: '/mitglieder',
    })
  }

  // Eigene Aufgaben, Technik-Einsätze und Helfer-Einsätze, gegliedert nach Veranstaltung
  const h = heute()
  const gruppen = (daten?.veranstaltungen ?? [])
    .map((v) => ({
      v,
      // Eigene Aufgaben und solche, bei denen ich mithelfe („Ich helfe mit“)
      aufgaben: daten!.aufgaben.filter(
        (a) => a.veranstaltungId === v.id && !a.erledigtAm && (a.personId === ich.id || (daten!.aufgabeHelfende.get(a.id) ?? []).includes(ich.id)),
      ),
      vorOrt: v.datum >= h && daten!.vorOrt.some((o) => o.veranstaltungId === v.id && o.personId === ich.id),
      hilft: v.datum >= h && daten!.helfende.some((x) => x.veranstaltungId === v.id && x.personId === ich.id),
      // Ersatz: steht hinter den gesuchten festen Plätzen (16.12.2026)
      ersatz:
        v.datum >= h &&
        !!v.helfendeGesucht &&
        daten!.helfende.filter((x) => x.veranstaltungId === v.id).findIndex((x) => x.personId === ich.id) >= v.helfendeGesucht,
      termine: daten!.termine.filter((t) => t.veranstaltungId === v.id && t.datum >= h && t.personen.includes(ich.id)),
    }))
    .filter((g) => g.aufgaben.length || g.vorOrt || g.hilft || g.termine.length)
  // Allgemeine Aufgaben (ohne Veranstaltung), die ich habe oder bei denen ich mithelfe
  const allgemein = (daten?.aufgaben ?? []).filter(
    (a) => !a.veranstaltungId && !a.erledigtAm && (a.personId === ich.id || (daten!.aufgabeHelfende.get(a.id) ?? []).includes(ich.id)),
  )
  const anzahl = gruppen.reduce((n, g) => n + g.aufgaben.length, 0) + allgemein.length

  const ausfuehren = (p: Promise<Ergebnis>) =>
    void p.then(async (r) => {
      zeigeMeldung(r.text)
      await laden()
    })

  const einsatz = (icon: IconName, text: string, datum: string, zusatz?: string, key?: string): ReactNode => (
    <div className="row" key={key}>
      <span className="ext">
        <Icon name={icon} />
      </span>
      <div className="grow">
        <span className="t">{text}</span>
        <div className="meta">
          <span className={`chip ${tageBis(datum) <= 3 ? 'org' : ''}`}>{datumKurz(datum)}</span>
          {zusatz && <span>{zusatz}</span>}
        </div>
      </div>
    </div>
  )

  return (
    <>
      <Kopf
        titel={`Hallo ${ich.name}!`}
        sub={daten ? (anzahl ? `${anzahl} offene ${anzahl === 1 ? 'Aufgabe' : 'Aufgaben'} für dich` : 'Gerade nichts offen für dich') : 'Schön, dass du da bist'}
      />
      <main className="main">
        <ErinnerungenKarte meldung={zeigeMeldung} />
        {fehler && (
          <div className="card note" role="alert">
            <b>Konnte nicht geladen werden.</b>
            <button className="btn ghost wide" onClick={() => void laden()}>
              Nochmal versuchen
            </button>
          </div>
        )}

        {hinweise.length > 0 && (
          <>
            <h3 style={{ marginTop: 4 }}>Hinweise · {hinweise.length}</h3>
            <div className="card">
              {hinweise.map((x) => (
                <Link className="row hint" to={x.ziel} state={x.reiter ? { reiter: x.reiter } : undefined} key={x.key}>
                  <span className={`dot ${x.farbe}`} />
                  <div className="grow">
                    <span className="t">{x.titel}</span>
                    <div className="meta">{x.text}</div>
                  </div>
                  <Icon name="chev" />
                </Link>
              ))}
            </div>
          </>
        )}

        {!daten && !fehler && <div className="card empty">Wird geladen …</div>}
        {daten && !gruppen.length && !allgemein.length && (
          <>
            <h3>Meine Aufgaben</h3>
            <div className="card empty">
              Du hast gerade nichts übernommen. Unter <Link to="/veranstaltungen">Veranstaltungen</Link> suchen Aufgaben noch jemanden.
            </div>
          </>
        )}
        {daten && allgemein.length > 0 && (
          <div>
            <Link className="ehead" to="/aufgaben">
              <span className="t">Allgemeine Aufgaben</span>
              <span className="meta">ohne Veranstaltung</span>
            </Link>
            <div className="card">
              {allgemein.map((a) => (
                <AufgabeZeile key={a.id} a={a} d={daten} ich={ich} oeffnen={(x) => setAufgabeId(x.id)} ausfuehren={ausfuehren} />
              ))}
            </div>
          </div>
        )}
        {daten &&
          gruppen.map((g) => (
            <div key={g.v.id}>
              <Link className="ehead" to={`/veranstaltungen/${g.v.id}`}>
                <span className="t">{g.v.titel}</span>
                <span className="meta">{datumKurz(g.v.datum)}</span>
              </Link>
              <div className="card">
                {g.vorOrt && einsatz('box', 'Technik-Einsatz vor Ort', g.v.datum)}
                {g.hilft && einsatz('hand', g.ersatz ? 'Du bist Ersatz' : 'Du hilfst mit', g.v.datum)}
                {g.termine.map((t) => einsatz('cal', t.titel, t.datum, [t.uhrzeit && `${t.uhrzeit} Uhr`, t.ort].filter(Boolean).join(' · '), t.id))}
                {g.aufgaben.map((a) => (
                  <AufgabeZeile key={a.id} a={a} d={daten} ich={ich} oeffnen={(x) => setAufgabeId(x.id)} ausfuehren={ausfuehren} />
                ))}
              </div>
            </div>
          ))}

      </main>
      {daten && (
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
      )}
      {meldung}
    </>
  )
}
