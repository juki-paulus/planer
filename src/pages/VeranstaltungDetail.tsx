import { useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Kopf } from '../components/Layout'
import { Avatar, Sheet, useMeldung } from '../components/Bausteine'
import { AufgabeSheet, AufgabeZeile, personName, type Ergebnis } from '../components/Veranstaltung'
import { KonzeptSheet, KonzeptZeile, Nachbesprechung, NochmalSheet } from '../components/Archiv'
import { DateienReiter, LinkSheet } from '../components/Dateien'
import { HochladenSheet } from '../components/DateiHochladen'
import { Sitzung } from '../components/Sitzung'
import { AnfrageKarte, KontaktSheet, TechnikReiter } from '../components/Technik'
import { GaesteKarte } from '../components/Gaeste'
import { TermineKarte } from '../components/Termine'
import { KalenderKnopf, veranstaltungEintrag } from '../components/Kalender'
import { useAnmeldung } from '../lib/anmeldung'
import { supabase } from '../lib/supabase'
import {
  SICHTBARKEIT,
  abstandText,
  darfVerwalten,
  darfZeitplan,
  datumKurzJahr,
  fehlerText,
  heute,
  plusTage,
  tageBis,
  useDaten,
  type Daten,
  type IchKurz,
  type Sichtbarkeit,
  type Veranstaltung,
} from '../lib/daten'

type Reiter = 'aufgaben' | 'technik' | 'dateien' | 'wer'

export function VeranstaltungDetail() {
  const { id } = useParams()
  const { ich } = useAnmeldung()
  const { daten, fehler, laden } = useDaten()
  const ort = useLocation()
  const [reiter, setReiter] = useState<Reiter>(() => (ort.state as { reiter?: Reiter } | null)?.reiter ?? 'aufgaben')
  const [aufgabeId, setAufgabeId] = useState<string | null>(null)
  const [sheet, setSheet] = useState<null | 'zeitplan' | 'bearbeiten' | 'neu' | 'eingeladene' | 'konzept' | 'nochmal' | 'link' | 'hochladen' | 'kontakt'>(null)
  const [sitzung, setSitzung] = useState(false)
  const [meldung, zeigeMeldung] = useMeldung()

  // Beim Wechsel zu einer anderen Veranstaltung (z. B. aus dem Konzept oder nach „Nochmal aufführen“)
  // oben anfangen und neu laden – die neue Veranstaltung ist sonst noch nicht in den Daten
  const [geladenFuer, setGeladenFuer] = useState(id)
  useEffect(() => {
    setReiter((ort.state as { reiter?: Reiter } | null)?.reiter ?? 'aufgaben')
    setSitzung(false)
    window.scrollTo(0, 0)
    if (id !== geladenFuer) {
      setGeladenFuer(id)
      void laden()
    }
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Meldung vom Anlegen („Angelegt mit 8 Aufgaben …“) hier anzeigen
  useEffect(() => {
    const m = (ort.state as { meldung?: string } | null)?.meldung
    if (m) zeigeMeldung(m)
  }, [ort.state, zeigeMeldung])

  if (!ich) return null
  const v = daten?.veranstaltungen.find((x) => x.id === id)

  if (!daten || !v) {
    return (
      <>
        <Kopf titel="Veranstaltung" zurueck="/veranstaltungen" />
        <main className="main">
          {fehler ? (
            <div className="card note" role="alert">
              <b>Konnte nicht geladen werden.</b>
              <button className="btn ghost wide" onClick={() => void laden()}>
                Nochmal versuchen
              </button>
            </div>
          ) : !daten ? (
            <div className="card empty">Wird geladen …</div>
          ) : (
            <div className="card empty">
              Diese Veranstaltung gibt es nicht (mehr), oder du kannst sie nicht sehen. <Link to="/veranstaltungen">Zur Übersicht</Link>
            </div>
          )}
        </main>
      </>
    )
  }

  const verwalten = darfVerwalten(v, ich)
  const zeitplanRecht = darfZeitplan(v, daten, ich)
  const vorbei = tageBis(v.datum) < 0
  const offeneAufgaben = daten.aufgaben.filter((a) => a.veranstaltungId === v.id && !a.erledigtAm).length
  const dateienAnzahl = daten.dateien.filter((x) => x.veranstaltungId === v.id || (v.konzeptId && x.konzeptId === v.konzeptId)).length

  const ausfuehren = (p: Promise<Ergebnis>) => {
    void p.then(async (r) => {
      zeigeMeldung(r.text)
      await laden()
    })
  }
  const nachAenderung = async (text: string) => {
    if (text) zeigeMeldung(text)
    await laden()
  }

  const sub = [datumKurzJahr(v.datum) + (v.beginn ? `, ${v.beginn} Uhr` : ''), abstandText(v.datum), v.leitungId ? `Leitung: ${personName(daten, v.leitungId)}` : 'ohne Leitung', v.begleitungId ? `Begleitung: ${personName(daten, v.begleitungId)}` : '', vorbei ? 'Archiv' : '', v.sichtbarkeit !== 'alle' ? SICHTBARKEIT[v.sichtbarkeit] : '']
    .filter(Boolean)
    .join(' · ')

  return (
    <>
      <Kopf
        titel={v.titel}
        sub={sub}
        zurueck="/veranstaltungen"
        aktionen={
          verwalten && (
            <button className="hbtn" onClick={() => setSheet('bearbeiten')}>
              Bearbeiten
            </button>
          )
        }
      />
      <main className="main">
        <OrtUndZeitplan v={v} d={daten} darf={zeitplanRecht && !vorbei} bearbeiten={() => setSheet('zeitplan')} konzept={() => setSheet('konzept')} />
        <TermineKarte v={v} d={daten} ichId={ich.id} darf={zeitplanRecht && !vorbei} ausfuehren={ausfuehren} geaendert={nachAenderung} />

        {vorbei && (
          <>
            <Nachbesprechung v={v} ich={ich} gespeichert={nachAenderung} />
            <button className="btn wide" style={{ margin: '0 0 12px' }} onClick={() => setSheet('nochmal')}>
              Nochmal aufführen
            </button>
          </>
        )}

        <AnfrageKarte v={v} d={daten} ich={ich} bearbeiten={() => setSheet('kontakt')} geaendert={nachAenderung} />

        <div className="seg" role="tablist">
          {(
            [
              ['aufgaben', `Aufgaben ${offeneAufgaben}`],
              ['technik', 'Technik'],
              ['dateien', `Dateien ${dateienAnzahl}`],
              ['wer', "Wer macht's"],
            ] as [Reiter, string][]
          ).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={reiter === k} className={reiter === k ? 'on' : ''} onClick={() => setReiter(k)}>
              {l}
            </button>
          ))}
        </div>

        {reiter === 'aufgaben' && verwalten && !vorbei && (
          <button className={`btn wide${sitzung ? '' : ' ghost'}`} style={{ margin: '0 0 4px' }} aria-pressed={sitzung} onClick={() => setSitzung(!sitzung)}>
            {sitzung ? 'Fertig mit Verteilen' : 'Aufgaben verteilen (Sitzung)'}
          </button>
        )}
        {reiter === 'aufgaben' && verwalten && sitzung && !vorbei && <Sitzung v={v} d={daten} ich={ich} geaendert={nachAenderung} />}
        {reiter === 'aufgaben' && !(verwalten && sitzung && !vorbei) && (
          <AufgabenReiter v={v} d={daten} ich={ich} oeffnen={(a) => setAufgabeId(a.id)} ausfuehren={ausfuehren} neu={() => setSheet('neu')} />
        )}
        {reiter === 'technik' && <TechnikReiter v={v} d={daten} ich={ich} geaendert={nachAenderung} />}
        {reiter === 'dateien' && <DateienReiter v={v} d={daten} ich={ich} hinzufuegen={() => setSheet('link')} hochladen={() => setSheet('hochladen')} geaendert={nachAenderung} />}
        {reiter === 'wer' && <WerMachtWas v={v} d={daten} ich={ich} geaendert={nachAenderung} eingeladeneAendern={() => setSheet('eingeladene')} />}
      </main>

      <AufgabeSheet
        aufgabe={daten.aufgaben.find((a) => a.id === aufgabeId) ?? null}
        d={daten}
        ich={ich}
        schliessen={() => setAufgabeId(null)}
        fertig={async (text) => {
          if (text) setAufgabeId(null)
          await nachAenderung(text)
        }}
      />
      <ZeitplanSheet offen={sheet === 'zeitplan'} v={v} d={daten} schliessen={() => setSheet(null)} fertig={async (t) => { setSheet(null); await nachAenderung(t) }} />
      <BearbeitenSheet offen={sheet === 'bearbeiten'} v={v} d={daten} ich={ich} schliessen={() => setSheet(null)} fertig={async (t) => { setSheet(null); await nachAenderung(t) }} />
      <NeueAufgabeSheet offen={sheet === 'neu'} v={v} d={daten} ich={ich} schliessen={() => setSheet(null)} fertig={async (t) => { setSheet(null); await nachAenderung(t) }} />
      <KonzeptSheet offen={sheet === 'konzept'} v={v} d={daten} schliessen={() => setSheet(null)} />
      <NochmalSheet offen={sheet === 'nochmal'} v={v} d={daten} ich={ich} schliessen={() => setSheet(null)} />
      <LinkSheet offen={sheet === 'link'} v={v} d={daten} schliessen={() => setSheet(null)} fertig={async (t) => { setSheet(null); await nachAenderung(t) }} />
      <HochladenSheet
        offen={sheet === 'hochladen'}
        veranstaltungId={v.id}
        konzept={v.konzeptId ? { id: v.konzeptId, name: daten.konzepte.get(v.konzeptId) ?? v.titel } : null}
        schliessen={() => setSheet(null)}
        fertig={async (t) => {
          setSheet(null)
          await nachAenderung(t)
        }}
      />
      <KontaktSheet offen={sheet === 'kontakt'} v={v} d={daten} schliessen={() => setSheet(null)} fertig={async (t) => { setSheet(null); await nachAenderung(t) }} />
      <EingeladeneSheet offen={sheet === 'eingeladene'} v={v} d={daten} schliessen={() => setSheet(null)} fertig={async (t) => { setSheet(null); await nachAenderung(t) }} />
      {meldung}
    </>
  )
}

// ---------------------------------------------------------------------------

function OrtUndZeitplan({ v, d, darf, bearbeiten, konzept }: { v: Veranstaltung; d: Daten; darf: boolean; bearbeiten: () => void; konzept: () => void }) {
  const punkte = d.zeitplan.filter((z) => z.veranstaltungId === v.id)
  return (
    <div className="card note">
      <div className="tbar">
        <b>{v.ort || 'Ort noch offen'}</b>
        {darf && (
          <button className="btn sm ghost" onClick={bearbeiten}>
            Zeitplan bearbeiten
          </button>
        )}
      </div>
      <div style={{ marginTop: 6 }}>
        {punkte.length ? (
          punkte.map((z) => (
            <div className="pl" key={z.id}>
              <b>{z.uhrzeit}</b>
              <span>{z.was}</span>
            </div>
          ))
        ) : (
          <p className="meta" style={{ display: 'block', margin: 0 }}>
            Noch kein Zeitplan{darf ? '.' : '. Die Leitung trägt ihn ein.'}
          </p>
        )}
      </div>
      <KonzeptZeile v={v} d={d} oeffnen={konzept} />
      {v.datum >= heute() && <KalenderKnopf eintrag={veranstaltungEintrag(v, punkte)} />}
    </div>
  )
}

function AufgabenReiter({
  v,
  d,
  ich,
  oeffnen,
  ausfuehren,
  neu,
}: {
  v: Veranstaltung
  d: Daten
  ich: IchKurz
  oeffnen: Parameters<typeof AufgabeZeile>[0]['oeffnen']
  ausfuehren: (p: Promise<Ergebnis>) => void
  neu: () => void
}) {
  const verwalten = darfVerwalten(v, ich)
  const alle = d.aufgaben.filter((a) => a.veranstaltungId === v.id)
  const frei = alle.filter((a) => !a.personId && !a.gemeindeId && !a.erledigtAm)
  const rest = alle.filter((a) => a.personId || a.gemeindeId || a.erledigtAm)
  const zeile = (a: (typeof alle)[number]) => <AufgabeZeile key={a.id} a={a} d={d} ich={ich} oeffnen={oeffnen} ausfuehren={ausfuehren} />

  return (
    <>
      {v.helfendeGesucht && <HelfendeKarte v={v} d={d} ich={ich} ausfuehren={ausfuehren} />}
      {v.art !== 'anfrage' && <MitwirkenKarte v={v} d={d} ich={ich} ausfuehren={ausfuehren} />}
      {verwalten && (
        <button className="btn ghost wide" style={{ margin: '8px 0 0' }} onClick={neu}>
          + Aufgabe hinzufügen
        </button>
      )}
      {frei.length > 0 && (
        <>
          <h3>Sucht noch jemanden · {frei.length}</h3>
          <div className="card">{frei.map(zeile)}</div>
        </>
      )}
      <h3>Verteilt</h3>
      <div className="card">{rest.length ? rest.map(zeile) : <div className="empty">Noch nichts verteilt</div>}</div>
      {!verwalten && (
        <p className="meta hinweis-text">Aufgaben verteilen und Deadlines ändern kann die Veranstaltungsleitung. Tipp auf eine Aufgabe für Kommentare.</p>
      )}
    </>
  )
}

function HelfendeKarte({ v, d, ich, ausfuehren }: { v: Veranstaltung; d: Daten; ich: IchKurz; ausfuehren: (p: Promise<Ergebnis>) => void }) {
  const leute = d.helfende.filter((h) => h.veranstaltungId === v.id)
  const dabei = leute.some((h) => h.personId === ich.id)
  const gesucht = v.helfendeGesucht ?? 0
  // Die ersten „gesucht“ sind fest dabei, danach bis zu 2 Ersatz (16.12.2026)
  const ERSATZ = 2
  const fest = leute.slice(0, gesucht)
  const ersatz = leute.slice(gesucht)
  const voll = fest.length >= gesucht
  const ganzVoll = leute.length >= gesucht + ERSATZ
  const ichErsatz = ersatz.some((h) => h.personId === ich.id)
  const umschalten = async (): Promise<Ergebnis> => {
    const { error } = dabei
      ? await supabase.from('helfende').delete().eq('veranstaltung_id', v.id).eq('person_id', ich.id)
      : await supabase.from('helfende').insert({ veranstaltung_id: v.id })
    if (error) return { ok: false, text: fehlerText(error) }
    if (dabei) return { ok: true, text: ichErsatz || !ersatz.length ? 'Ausgetragen.' : 'Ausgetragen. Der erste Ersatz rückt nach und bekommt eine Nachricht.' }
    if (voll) return { ok: true, text: 'Als Ersatz eingetragen. Fällt jemand aus, rückst du automatisch nach und bekommst eine Nachricht.' }
    return { ok: true, text: leute.length + 1 >= gesucht ? 'Eingetragen. Damit sind alle Plätze voll.' : 'Eingetragen. Danke!' }
  }
  return (
    <div className="card note">
      <div className="tbar">
        <b>Helfende gesucht</b>
        <span className={`chip ${voll ? 'grn' : 'acc'}`}>
          {fest.length} von {gesucht}
        </span>
      </div>
      {/* Bild + Name, damit man sieht, wer dabei ist (Wunsch Owner 19.12.2026) */}
      <ul className="namen-liste">
        {fest.map((h) => (
          <li key={h.personId}>
            <Avatar id={h.personId} name={personName(d, h.personId)} />
            <span>{h.personId === ich.id ? `${personName(d, h.personId)} (du)` : personName(d, h.personId)}</span>
          </li>
        ))}
        {Array.from({ length: Math.max(gesucht - fest.length, 0) }, (_, i) => (
          <li key={`frei${i}`} className="frei">
            <Avatar frei />
            <span>Noch frei</span>
          </li>
        ))}
      </ul>
      {ersatz.length > 0 && (
        <p className="meta" style={{ display: 'block' }}>
          <b>Ersatz:</b> {ersatz.map((h, i) => `${i + 1}. ${h.personId === ich.id ? 'du' : personName(d, h.personId)}`).join(' · ')}
        </p>
      )}
      <p className="meta" style={{ display: 'block' }}>
        {ganzVoll
          ? 'Voll, auch mit Ersatz. Die Anfrage sehen jetzt nur noch die Eingetragenen.'
          : voll
            ? `Voll – du kannst dich noch als Ersatz eintragen (${gesucht + ERSATZ - leute.length} frei). Fällt jemand aus, rückt der erste Ersatz nach.`
            : 'Für alle sichtbar, bis genug Leute dabei sind.'}
      </p>
      {(dabei || !ganzVoll) && (
        <button className={`btn wide${dabei || voll ? ' ghost' : ''}`} onClick={() => ausfuehren(umschalten())}>
          {dabei ? (ichErsatz ? 'Als Ersatz austragen' : 'Austragen') : voll ? 'Als Ersatz eintragen' : 'Ich bin dabei'}
        </button>
      )}
    </div>
  )
}

/** „Ich wirke mit“: Lust mitzumachen, auch ohne eigene Aufgabe (Sitzung 14.12.2026) */
function MitwirkenKarte({ v, d, ich, ausfuehren }: { v: Veranstaltung; d: Daten; ich: IchKurz; ausfuehren: (p: Promise<Ergebnis>) => void }) {
  const leute = d.mitwirkende.filter((m) => m.veranstaltungId === v.id)
  const dabei = leute.some((m) => m.personId === ich.id)
  const kommend = v.datum >= heute()
  if (!kommend && !leute.length) return null
  const umschalten = async (): Promise<Ergebnis> => {
    const { error } = dabei
      ? await supabase.from('mitwirkende').delete().eq('veranstaltung_id', v.id).eq('person_id', ich.id)
      : await supabase.from('mitwirkende').insert({ veranstaltung_id: v.id, person_id: ich.id })
    if (error) return { ok: false, text: fehlerText(error) }
    return { ok: true, text: dabei ? 'Ausgetragen.' : 'Schön, dass du mitwirkst! Die Leitung sieht das beim Verteilen.' }
  }
  return (
    <div className="card">
      <div className="tbar">
        <b>Wirken mit</b>
        <span className="chip acc">{leute.length}</span>
      </div>
      {leute.length > 0 ? (
        <div className="avs" style={{ marginTop: 8 }}>
          {leute.map((m) => (
            <Avatar key={m.personId} id={m.personId} name={personName(d, m.personId)} />
          ))}
        </div>
      ) : null}
      <p className="meta" style={{ display: 'block' }}>
        {leute.length
          ? leute.map((m) => (m.personId === ich.id ? 'du' : personName(d, m.personId))).join(', ')
          : 'Lust mitzumachen, auch ohne feste Aufgabe? Trag dich ein.'}
      </p>
      {kommend && (
        <button className={`btn wide${dabei ? ' ghost' : ''}`} onClick={() => ausfuehren(umschalten())}>
          {dabei ? 'Doch nicht mitwirken' : 'Ich wirke mit'}
        </button>
      )}
    </div>
  )
}

function WerMachtWas({
  v,
  d,
  ich,
  geaendert,
  eingeladeneAendern,
}: {
  v: Veranstaltung
  d: Daten
  ich: IchKurz
  geaendert: (text: string) => Promise<void>
  eingeladeneAendern: () => void
}) {
  const verwalten = darfVerwalten(v, ich)
  const [laeuft, setLaeuft] = useState(false)
  const auf = d.aufgaben.filter((a) => a.veranstaltungId === v.id)
  const vorOrt = d.vorOrt.filter((o) => o.veranstaltungId === v.id).map((o) => o.personId)
  const helfend = d.helfende.filter((h) => h.veranstaltungId === v.id).map((h) => h.personId)
  const wirkenMit = d.mitwirkende.filter((m) => m.veranstaltungId === v.id).map((m) => m.personId)
  const eingeladen = d.eingeladene.filter((e) => e.veranstaltungId === v.id).map((e) => e.personId)
  const leute = [...new Set([v.leitungId, v.begleitungId, ...auf.map((a) => a.personId), ...vorOrt, ...helfend, ...wirkenMit].filter((x): x is string => !!x))]
  const gemeinden = [...new Set(auf.map((a) => a.gemeindeId).filter((x): x is string => !!x))]

  const leitungAendern = async (neu: string) => {
    const warIch = v.leitungId === ich.id
    if (warIch && !ich.istLeitung && !window.confirm('Danach kannst du hier keine Aufgaben mehr verteilen. Trotzdem abgeben?')) return
    setLaeuft(true)
    const { error } = await supabase.from('veranstaltungen').update({ leitung_id: neu }).eq('id', v.id)
    setLaeuft(false)
    await geaendert(error ? fehlerText(error) : `${personName(d, neu)} leitet jetzt.`)
  }

  const begleitungAendern = async (neu: string) => {
    setLaeuft(true)
    const { error } = await supabase.from('veranstaltungen').update({ begleitung_id: neu || null }).eq('id', v.id)
    setLaeuft(false)
    await geaendert(error ? fehlerText(error) : neu ? `${personName(d, neu)} begleitet jetzt.` : 'Keine Begleitung mehr.')
  }
  const zeigeBegleitung = v.art !== 'anfrage' || !!v.begleitungId

  return (
    <>
      <div className="card">
        <div className="row">
          <div className="grow">
            <span className="t">Veranstaltungsleitung</span>
            <div className="meta">Hat den Überblick, verteilt Aufgaben und bekommt die Hinweise</div>
          </div>
          {verwalten ? (
            <select
              style={{ width: 'auto', maxWidth: '45%' }}
              aria-label="Veranstaltungsleitung"
              value={v.leitungId ?? ''}
              disabled={laeuft}
              onChange={(e) => void leitungAendern(e.target.value)}
            >
              {!v.leitungId && <option value="">niemand</option>}
              {[...d.personen.values()]
                .filter((p) => !p.entfernt || p.id === v.leitungId)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          ) : (
            v.leitungId && <Avatar id={v.leitungId} name={personName(d, v.leitungId)} />
          )}
        </div>
        {zeigeBegleitung && (
          <div className="row">
            <div className="grow">
              <span className="t">Begleitung (hauptamtlich)</span>
              <div className="meta">Behält den Überblick und bekommt dieselben Hinweise wie die Leitung</div>
            </div>
            {ich.istLeitung ? (
              <select
                style={{ width: 'auto', maxWidth: '45%' }}
                aria-label="Begleitung"
                value={v.begleitungId ?? ''}
                disabled={laeuft}
                onChange={(e) => void begleitungAendern(e.target.value)}
              >
                <option value="">niemand</option>
                {[...d.personen.values()]
                  .filter((p) => (p.istLeitung && !p.entfernt) || p.id === v.begleitungId)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            ) : v.begleitungId ? (
              <Avatar id={v.begleitungId} name={personName(d, v.begleitungId)} />
            ) : (
              <span className="meta">niemand</span>
            )}
          </div>
        )}
        <div className="row">
          <div className="grow">
            <span className="t">Sichtbar für</span>
            {v.sichtbarkeit === 'eingeladene' && (
              <div className="meta">
                Eingeladen: {eingeladen.map((p) => personName(d, p)).join(', ') || 'niemand'}, dazu alle mit einer Aufgabe
              </div>
            )}
          </div>
          {v.sichtbarkeit === 'eingeladene' && verwalten ? (
            <button className="btn sm ghost" onClick={eingeladeneAendern}>
              Ändern
            </button>
          ) : (
            <span className="chip acc">{SICHTBARKEIT[v.sichtbarkeit]}</span>
          )}
        </div>
      </div>

      <h3>Wer macht was</h3>
      <div className="card">
        {leute.map((p) => {
          const rollen = [p === v.leitungId && 'Leitung', p === v.begleitungId && 'Begleitung', vorOrt.includes(p) && 'Technik vor Ort', helfend.includes(p) && 'hilft mit', wirkenMit.includes(p) && 'wirkt mit'].filter(Boolean)
          const ihre = auf.filter((a) => a.personId === p)
          return (
            <div className="row" style={{ alignItems: 'flex-start' }} key={p}>
              <Avatar id={p} name={personName(d, p)} />
              <div className="grow">
                <span className="t">
                  {personName(d, p)}
                  {p === ich.id && ' (du)'}
                  {rollen.length > 0 && <span className="meta" style={{ display: 'inline' }}> · {rollen.join(' · ')}</span>}
                </span>
                <div className="meta" style={{ display: 'block' }}>
                  {ihre.length
                    ? ihre.map((a) => (
                        <div key={a.id}>
                          {a.erledigtAm ? '✓ ' : ''}
                          {a.titel}
                        </div>
                      ))
                    : 'Keine Aufgaben'}
                </div>
              </div>
            </div>
          )
        })}
        {gemeinden.map((g) => (
          <div className="row" style={{ alignItems: 'flex-start' }} key={g}>
            <Avatar id={g} name={d.gemeinden.get(g) ?? 'Gast'} />
            <div className="grow">
              <span className="t">
                {d.gemeinden.get(g) ?? 'Gemeinde'} <span className="meta" style={{ display: 'inline' }}>· Gast</span>
              </span>
              <div className="meta" style={{ display: 'block' }}>
                {auf
                  .filter((a) => a.gemeindeId === g)
                  .map((a) => (
                    <div key={a.id}>
                      {a.erledigtAm ? '✓ ' : ''}
                      {a.titel}
                    </div>
                  ))}
              </div>
            </div>
          </div>
        ))}
        {!leute.length && !gemeinden.length && <div className="empty">Noch niemand eingeteilt.</div>}
      </div>
      <GaesteKarte v={v} d={d} ich={ich} geaendert={geaendert} />
    </>
  )
}

// ---------------------------------------------------------------------------
// Formulare
// ---------------------------------------------------------------------------

type SheetProps = { offen: boolean; v: Veranstaltung; d: Daten; schliessen: () => void; fertig: (text: string) => Promise<void> }

const BAUSTEINE = ['Aufbau', 'Probe', 'Einlass', 'Beginn', 'Ende', 'Abbau']

function ZeitplanSheet({ offen, v, d, schliessen, fertig }: SheetProps) {
  const [ort, setOrt] = useState('')
  const [zeilen, setZeilen] = useState<{ uhrzeit: string; was: string }[]>([])
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)

  useEffect(() => {
    if (!offen) return
    setOrt(v.ort)
    setZeilen(d.zeitplan.filter((z) => z.veranstaltungId === v.id).map((z) => ({ uhrzeit: z.uhrzeit, was: z.was })))
    setFehler('')
  }, [offen]) // eslint-disable-line react-hooks/exhaustive-deps

  const baustein = (was: string) => {
    const letzte = zeilen[zeilen.length - 1]?.uhrzeit
    let zeit = '18:00'
    if (letzte && /^\d\d:\d\d$/.test(letzte)) zeit = String(Math.min(23, Number(letzte.slice(0, 2)) + 1)).padStart(2, '0') + letzte.slice(2)
    setZeilen([...zeilen, { uhrzeit: zeit, was }])
  }

  const speichern = async (e: FormEvent) => {
    e.preventDefault()
    const gueltig = zeilen.filter((z) => z.was.trim() && z.uhrzeit)
    setLaeuft(true)
    // Ort ändern (Technik darf bei Anfragen nur den Ort), dann Zeitplan komplett ersetzen
    if (ort.trim() !== v.ort) {
      const { error } = await supabase.from('veranstaltungen').update({ ort: ort.trim() || 'Pauluskirche' }).eq('id', v.id)
      if (error) {
        setLaeuft(false)
        return setFehler(fehlerText(error))
      }
    }
    const weg = await supabase.from('zeitplan_punkte').delete().eq('veranstaltung_id', v.id)
    const neu = gueltig.length
      ? await supabase.from('zeitplan_punkte').insert(gueltig.map((z) => ({ veranstaltung_id: v.id, uhrzeit: z.uhrzeit, was: z.was.trim() })))
      : { error: null }
    setLaeuft(false)
    if (weg.error || neu.error) return setFehler(fehlerText(weg.error ?? neu.error))
    await fertig('Zeitplan gespeichert. Alle Beteiligten sehen ihn hier.')
  }

  return (
    <Sheet titel="Ort und Zeitplan" offen={offen} schliessen={schliessen}>
      <p className="meta" style={{ display: 'block' }}>
        Nur die groben Zeiten. Der genaue Ablauf steht in eurem Ablauf-Dokument.
      </p>
      <form className="form" style={{ padding: '8px 0 0' }} onSubmit={speichern}>
        <label>
          Ort
          <input value={ort} onChange={(e) => setOrt(e.target.value)} maxLength={120} />
        </label>
        {zeilen.map((z, i) => (
          <div className="prow" key={i}>
            <input
              type="time"
              value={z.uhrzeit}
              aria-label="Uhrzeit"
              onChange={(e) => setZeilen(zeilen.map((x, k) => (k === i ? { ...x, uhrzeit: e.target.value } : x)))}
            />
            <input value={z.was} aria-label="Was passiert" maxLength={80} onChange={(e) => setZeilen(zeilen.map((x, k) => (k === i ? { ...x, was: e.target.value } : x)))} />
            <button type="button" className="btn sm no" aria-label="Zeile löschen" onClick={() => setZeilen(zeilen.filter((_, k) => k !== i))}>
              ×
            </button>
          </div>
        ))}
        <div className="chips">
          {BAUSTEINE.map((b) => (
            <button type="button" key={b} onClick={() => baustein(b)}>
              + {b}
            </button>
          ))}
        </div>
        {fehler && <p className="fehler" role="alert">{fehler}</p>}
        <button className="btn" disabled={laeuft}>
          {laeuft ? 'Wird gespeichert …' : 'Speichern'}
        </button>
        <button type="button" className="btn ghost" onClick={schliessen}>
          Abbrechen
        </button>
      </form>
    </Sheet>
  )
}

function BearbeitenSheet({ offen, v, d, ich, schliessen, fertig }: SheetProps & { ich: IchKurz }) {
  const navigate = useNavigate()
  const [titel, setTitel] = useState('')
  const [datum, setDatum] = useState('')
  const [beginn, setBeginn] = useState('')
  const [sicht, setSicht] = useState<Sichtbarkeit>('alle')
  const [leitung, setLeitung] = useState('')
  const [begleitung, setBegleitung] = useState('')
  const [mit, setMit] = useState(true)
  const [loeschen, setLoeschen] = useState(false)
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)

  useEffect(() => {
    if (!offen) return
    setTitel(v.titel)
    setDatum(v.datum)
    setBeginn(v.beginn ?? '')
    setSicht(v.sichtbarkeit)
    setLeitung(v.leitungId ?? '')
    setBegleitung(v.begleitungId ?? '')
    setMit(true)
    setLoeschen(false)
    setFehler('')
  }, [offen]) // eslint-disable-line react-hooks/exhaustive-deps

  const offeneAufgaben = d.aufgaben.filter((a) => a.veranstaltungId === v.id && !a.erledigtAm).length
  const kommendeTermine = d.termine.filter((t) => t.veranstaltungId === v.id && t.datum >= heute()).length
  const verschoben = datum && datum !== v.datum ? Math.round((new Date(datum + 'T12:00').getTime() - new Date(v.datum + 'T12:00').getTime()) / 864e5) : 0

  const speichern = async (e: FormEvent) => {
    e.preventDefault()
    if (!titel.trim() || !datum) return setFehler('Bitte Name und Datum eintragen.')
    setLaeuft(true)
    // Datum zuerst verschieben: Wer die Leitung abgibt, darf danach evtl. nichts mehr ändern
    if (verschoben) {
      const { error } = await supabase.rpc('veranstaltung_verschieben', { p_id: v.id, p_datum: datum, p_deadlines_mit: mit })
      if (error) {
        setLaeuft(false)
        return setFehler(fehlerText(error))
      }
    }
    const aenderung: Record<string, unknown> = {}
    if (titel.trim() !== v.titel) aenderung.titel = titel.trim()
    if (sicht !== v.sichtbarkeit) aenderung.sichtbarkeit = sicht
    if ((beginn || null) !== v.beginn) aenderung.beginn = beginn || null
    if (ich.istLeitung && (begleitung || null) !== v.begleitungId) aenderung.begleitung_id = begleitung || null
    if (leitung && leitung !== v.leitungId) aenderung.leitung_id = leitung
    if (Object.keys(aenderung).length) {
      const { error } = await supabase.from('veranstaltungen').update(aenderung).eq('id', v.id)
      if (error) {
        setLaeuft(false)
        return setFehler(fehlerText(error))
      }
    }
    setLaeuft(false)
    const neueLeitung = leitung && leitung !== v.leitungId ? ` ${personName(d, leitung)} leitet jetzt.` : ''
    const mitgewandert = [offeneAufgaben && 'offenen Deadlines', kommendeTermine && 'Termine'].filter(Boolean).join(' und ')
    await fertig((verschoben && mit && mitgewandert ? `Gespeichert. Die ${mitgewandert} sind mitgewandert.` : 'Gespeichert.') + neueLeitung)
  }

  // Was hängt dran? (für die Nachfrage vor dem Papierkorb)
  const dran = [
    anzahlText(d.aufgaben.filter((a) => a.veranstaltungId === v.id).length, 'Aufgabe', 'Aufgaben'),
    anzahlText(d.dateien.filter((x) => x.veranstaltungId === v.id).length, 'Datei', 'Dateien'),
    anzahlText(d.termine.filter((t) => t.veranstaltungId === v.id).length, 'Termin', 'Termine'),
    d.technik.has(v.id) ? 'die Technik-Anfrage' : '',
  ].filter(Boolean)

  const weg = async () => {
    setLaeuft(true)
    const { error } = await supabase.rpc('veranstaltung_in_papierkorb', { p_veranstaltung: v.id })
    setLaeuft(false)
    if (error) return setFehler(fehlerText(error))
    navigate('/veranstaltungen', {
      replace: true,
      state: { meldung: `„${v.titel}“ liegt im Papierkorb. Du kannst sie 30 Tage lang wiederherstellen.` },
    })
  }

  return (
    <Sheet titel="Veranstaltung bearbeiten" offen={offen} schliessen={schliessen}>
      <form className="form" style={{ padding: '8px 0 0' }} onSubmit={speichern} noValidate>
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
            Beginn (freiwillig)
            <input type="time" value={beginn} onChange={(e) => setBeginn(e.target.value)} />
          </label>
        </div>
        <div className="two">
          <label>
            Sichtbar für
            <select value={sicht} onChange={(e) => setSicht(e.target.value as Sichtbarkeit)}>
              {(Object.keys(SICHTBARKEIT) as Sichtbarkeit[])
                .filter((k) => k !== 'technik' || ich.istTechnik || v.sichtbarkeit === 'technik')
                .map((k) => (
                  <option key={k} value={k}>
                    {SICHTBARKEIT[k]}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Leitung
            <select value={leitung} onChange={(e) => setLeitung(e.target.value)}>
              {!leitung && <option value="">niemand</option>}
              {[...d.personen.values()]
                .filter((p) => !p.entfernt || p.id === v.leitungId)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.id === ich.id ? ' (du)' : ''}
                  </option>
                ))}
            </select>
          </label>
        </div>
        {v.leitungId === ich.id && leitung !== ich.id && !ich.istLeitung && (
          <p className="meta" style={{ display: 'block', margin: 0 }}>
            Danach kannst du hier keine Aufgaben mehr verteilen. {personName(d, leitung)} übernimmt und bekommt die Hinweise.
          </p>
        )}
        {ich.istLeitung && (v.art !== 'anfrage' || !!v.begleitungId) && (
          <label>
            Begleitung (hauptamtlich)
            <select value={begleitung} onChange={(e) => setBegleitung(e.target.value)}>
              <option value="">niemand</option>
              {[...d.personen.values()]
                .filter((p) => (p.istLeitung && !p.entfernt) || p.id === v.begleitungId)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </label>
        )}
        {verschoben !== 0 && (offeneAufgaben > 0 || kommendeTermine > 0) && (
          <label className="cb">
            <input type="checkbox" checked={mit} onChange={(e) => setMit(e.target.checked)} />
            {[
              offeneAufgaben > 0 && `${offeneAufgaben} offene ${offeneAufgaben === 1 ? 'Deadline' : 'Deadlines'}`,
              kommendeTermine > 0 && `${kommendeTermine} ${kommendeTermine === 1 ? 'Termin' : 'Termine'}`,
            ]
              .filter(Boolean)
              .join(' und ')}{' '}
            um {Math.abs(verschoben)} {Math.abs(verschoben) === 1 ? 'Tag' : 'Tage'} {verschoben > 0 ? 'nach hinten' : 'nach vorne'} schieben
          </label>
        )}
        {sicht === 'eingeladene' && v.sichtbarkeit !== 'eingeladene' && (
          <p className="meta" style={{ display: 'block', margin: 0 }}>
            Danach unter „Wer macht's“ auswählen, wer eingeladen ist.
          </p>
        )}
        {fehler && <p className="fehler" role="alert">{fehler}</p>}
        <button className="btn" disabled={laeuft}>
          {laeuft ? 'Wird gespeichert …' : 'Speichern'}
        </button>
        {loeschen ? (
          <div className="bestaetigen">
            <b>„{v.titel}“ in den Papierkorb legen?</b>
            {dran.length > 0 && <> Mit dabei: {aufzaehlen(dran)}.</>} Sie verschwindet dann für alle, auch für eingeladene Gemeinden.
            Es gibt keine Erinnerungen mehr, und reservierte Geräte werden frei.
            <br />
            30 Tage lang kannst du sie unter „Veranstaltungen → Papierkorb“ wiederherstellen, danach ist sie endgültig weg.
            <div className="act2" style={{ marginTop: 8 }}>
              <button type="button" className="btn no sm" disabled={laeuft} onClick={() => void weg()}>
                {laeuft ? 'Einen Moment …' : 'Ja, in den Papierkorb'}
              </button>
              <button type="button" className="btn ghost sm" onClick={() => setLoeschen(false)}>
                Abbrechen
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="btn no" onClick={() => setLoeschen(true)}>
            Veranstaltung löschen …
          </button>
        )}
        <button type="button" className="btn ghost" onClick={schliessen}>
          Abbrechen
        </button>
      </form>
    </Sheet>
  )
}

/** Neue Aufgabe – bei einer Veranstaltung oder (v leer) als allgemeine Aufgabe */
export function NeueAufgabeSheet({ offen, v, d, ich, schliessen, fertig }: Omit<SheetProps, 'v'> & { v: Veranstaltung | null; ich: IchKurz }) {
  const [titel, setTitel] = useState('')
  const [person, setPerson] = useState('')
  const [faellig, setFaellig] = useState('')
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)

  useEffect(() => {
    if (!offen) return
    setTitel('')
    setPerson('')
    const vorschlag = plusTage(heute(), 7)
    setFaellig(!v || vorschlag < v.datum ? vorschlag : v.datum < heute() ? heute() : v.datum)
    setFehler('')
  }, [offen]) // eslint-disable-line react-hooks/exhaustive-deps

  const speichern = async (e: FormEvent, nochEine = false) => {
    e.preventDefault()
    if (!titel.trim()) return setFehler('Schreib zuerst, was zu tun ist.')
    if (!faellig) return setFehler('Bitte eine Deadline eintragen.')
    setLaeuft(true)
    const { error } = await supabase
      .from('aufgaben')
      .insert({ veranstaltung_id: v?.id ?? null, titel: titel.trim(), person_id: person || null, faellig_am: faellig })
    setLaeuft(false)
    if (error) return setFehler(fehlerText(error))
    if (nochEine) {
      setTitel('')
      setPerson('')
      setFehler('')
      await fertig('')
      return
    }
    await fertig(person ? `Hinzugefügt. ${d.personen.get(person)?.name} ist zuständig.` : 'Hinzugefügt. Sucht noch jemanden.')
  }

  return (
    <Sheet titel={v ? 'Neue Aufgabe' : 'Neue allgemeine Aufgabe'} offen={offen} schliessen={schliessen}>
      <form className="form" style={{ padding: '8px 0 0' }} onSubmit={(e) => void speichern(e)} noValidate>
        <label>
          Was ist zu tun?
          <input value={titel} onChange={(e) => setTitel(e.target.value)} placeholder="z. B. Deko besorgen" maxLength={120} />
        </label>
        <div className="two">
          <label>
            Zuständig
            <select value={person} onChange={(e) => setPerson(e.target.value)}>
              <option value="">Noch offen</option>
              {[...d.personen.values()]
                .filter((p) => !p.entfernt)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id === ich.id ? `${p.name} (du)` : p.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Deadline
            <input type="date" value={faellig} onChange={(e) => setFaellig(e.target.value)} />
          </label>
        </div>
        {fehler && <p className="fehler" role="alert">{fehler}</p>}
        <button className="btn" disabled={laeuft}>
          Hinzufügen
        </button>
        <button type="button" className="btn ghost" disabled={laeuft} onClick={(e) => void speichern(e, true)}>
          Hinzufügen und noch eine
        </button>
        <button type="button" className="btn ghost" onClick={schliessen}>
          Abbrechen
        </button>
      </form>
    </Sheet>
  )
}

function EingeladeneSheet({ offen, v, d, schliessen, fertig }: SheetProps) {
  const [auswahl, setAuswahl] = useState<string[]>([])
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const vorher = d.eingeladene.filter((e) => e.veranstaltungId === v.id).map((e) => e.personId)

  useEffect(() => {
    if (!offen) return
    setAuswahl(vorher)
    setFehler('')
  }, [offen]) // eslint-disable-line react-hooks/exhaustive-deps

  const speichern = async (e: FormEvent) => {
    e.preventDefault()
    setLaeuft(true)
    const neu = auswahl.filter((p) => !vorher.includes(p))
    const raus = vorher.filter((p) => !auswahl.includes(p))
    const a = neu.length ? await supabase.from('veranstaltung_eingeladene').insert(neu.map((p) => ({ veranstaltung_id: v.id, person_id: p }))) : { error: null }
    const b = raus.length ? await supabase.from('veranstaltung_eingeladene').delete().eq('veranstaltung_id', v.id).in('person_id', raus) : { error: null }
    setLaeuft(false)
    if (a.error || b.error) return setFehler(fehlerText(a.error ?? b.error))
    await fertig('Gespeichert.')
  }

  return (
    <Sheet titel="Wer ist eingeladen?" offen={offen} schliessen={schliessen}>
      <p className="meta" style={{ display: 'block' }}>
        Wer eine Aufgabe bekommt, sieht die Veranstaltung automatisch.
      </p>
      <form className="form" style={{ padding: '8px 0 0' }} onSubmit={speichern}>
        {[...d.personen.values()]
          .filter((p) => !p.entfernt)
          .map((p) => (
            <label className="cb" key={p.id}>
              <input
                type="checkbox"
                checked={auswahl.includes(p.id)}
                onChange={(e) => setAuswahl(e.target.checked ? [...auswahl, p.id] : auswahl.filter((x) => x !== p.id))}
              />
              {p.name}
            </label>
          ))}
        {fehler && <p className="fehler" role="alert">{fehler}</p>}
        <button className="btn" disabled={laeuft}>
          Speichern
        </button>
        <button type="button" className="btn ghost" onClick={schliessen}>
          Abbrechen
        </button>
      </form>
    </Sheet>
  )
}

/** „1 Aufgabe“ / „12 Aufgaben“ / leer bei 0 */
function anzahlText(n: number, eins: string, mehr: string) {
  return n === 0 ? '' : `${n} ${n === 1 ? eins : mehr}`
}

/** „a, b und c“ */
function aufzaehlen(teile: string[]) {
  return teile.length < 2 ? (teile[0] ?? '') : `${teile.slice(0, -1).join(', ')} und ${teile[teile.length - 1]}`
}
