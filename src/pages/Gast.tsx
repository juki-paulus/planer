// Gast-Zugang einer Gemeinde: sieht nur Veranstaltungen, zu denen die Gemeinde eingeladen ist.
// Dort: Aufgaben übernehmen, abhaken und abgeben, kommentieren, Datei-Links hinzufügen.
// Was erlaubt ist, entscheiden die Rechte-Regeln der Datenbank (privat.meine_gemeinde()).
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, Route, Routes, useParams } from 'react-router-dom'
import { Avatar, LogoMarke, Sheet, UmgebungsSchild, useMeldung } from '../components/Bausteine'
import { Icon } from '../components/Icon'
import { UpdateHinweis } from '../components/UpdateHinweis'
import { linkPruefen } from '../components/Dateien'
import { HochladenSheet, dateiKuerzel, useDateiAdressen } from '../components/DateiHochladen'
import { GastTermineKarte } from '../components/Termine'
import { Stufen } from '../components/Technik'
import { KalenderKnopf, veranstaltungEintrag } from '../components/Kalender'
import { personName, zustaendigName } from '../components/Veranstaltung'
import { Status } from './Status'
import { NachrichtenKarteGast } from '../components/Erinnerungen'
import { speicherName } from '../lib/config'
import { supabase } from '../lib/supabase'
import { useAnmeldung, type Gast } from '../lib/anmeldung'
import {
  anfrageGemeinde,
  datumKurz,
  datumLang,
  faelligFarbe,
  faelligText,
  fehlerText,
  heute,
  tageBis,
  useDaten,
  type Aufgabe,
  type Daten,
  type Veranstaltung,
} from '../lib/daten'

export function GastBereich() {
  const { gast } = useAnmeldung()
  if (!gast) return null
  return (
    <div className="shell">
      <Routes>
        <Route index element={<GastStart gast={gast} />} />
        <Route path="veranstaltungen/:id" element={<GastVeranstaltung gast={gast} />} />
        <Route path="status" element={<Status />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <UpdateHinweis />
    </div>
  )
}

function GastKopf({ titel, sub, zurueck }: { titel: string; sub?: string; zurueck?: boolean }) {
  const { abmelden } = useAnmeldung()
  return (
    <header className="top">
      <div className="hrow">
        {zurueck ? (
          <Link to="/" className="hbtn" style={{ border: 0, background: 'none', paddingLeft: 0 }}>
            <Icon name="back" /> Zurück
          </Link>
        ) : (
          <span className="appn">
            <LogoMarke />
            JuKi Planer <UmgebungsSchild />
          </span>
        )}
        {!zurueck && (
          <button className="hbtn" onClick={() => void abmelden()}>
            Abmelden
          </button>
        )}
      </div>
      <h1>{titel}</h1>
      {sub && <div className="sub">{sub}</div>}
    </header>
  )
}

const meineVeranstaltungen = (d: Daten, gast: Gast) => {
  const ids = new Set(d.gaeste.filter((g) => g.gemeindeId === gast.gemeindeId).map((g) => g.veranstaltungId))
  return d.veranstaltungen.filter((v) => ids.has(v.id))
}

function GastStart({ gast }: { gast: Gast }) {
  const { daten: d, fehler, laden } = useDaten()
  const [anfrageNeu, setAnfrageNeu] = useState(false)
  const [fragen, setFragen] = useState<string[]>([])
  useEffect(() => {
    if (d) void supabase.rpc('gast_offene_rueckfragen').then(({ data }) => setFragen(((data ?? []) as string[]).filter(Boolean)))
  }, [d])
  const alle = d ? meineVeranstaltungen(d, gast) : []
  const kommend = alle.filter((v) => tageBis(v.datum) >= 0)
  const vorbei = alle.filter((v) => tageBis(v.datum) < 0).reverse()
  const offen = d ? d.aufgaben.filter((a) => a.gemeindeId === gast.gemeindeId && !a.erledigtAm) : []
  const [soGehts, setSoGehts] = useState(() => !gemerkt(SO_GEHTS))
  const [meldung, zeigeMeldung] = useMeldung()

  return (
    <>
      <GastKopf titel={`Willkommen, ${gast.name}!`} sub="Ihr seht nur Veranstaltungen, zu denen eure Gemeinde eingeladen ist." />
      <main className="main">
        {fehler && <div className="card note">Die Daten konnten nicht geladen werden. Bist du online?</div>}
        {!d && !fehler && <div className="card empty">Wird geladen …</div>}
        {d && <NachrichtenKarteGast meldung={zeigeMeldung} />}
        {d &&
          fragen.map((id) => {
            const v = d.veranstaltungen.find((x) => x.id === id)
            return v ? (
              <Link key={id} to={`/veranstaltungen/${id}`} className="card note" style={{ display: 'block', color: 'inherit', textDecoration: 'none' }}>
                <b>Die JuKi hat eine Frage</b>
                <p className="meta" style={{ display: 'block', margin: '4px 0 0' }}>
                  Zu „{v.titel}“. Antippen und direkt in der App antworten.
                </p>
              </Link>
            ) : null
          })}
        {d && soGehts && (
          <SoGehtsKarte
            verstanden={() => {
              merken(SO_GEHTS)
              setSoGehts(false)
            }}
          />
        )}
        {d && (
          <>
            {offen.length > 0 && (
              <>
                <h3>Eure offenen Aufgaben</h3>
                <div className="card">
                  {offen.map((a) => {
                    const v = d.veranstaltungen.find((x) => x.id === a.veranstaltungId)
                    return (
                      <Link key={a.id} to={`/veranstaltungen/${a.veranstaltungId}`} className="row hint">
                        <span className="grow">
                          <span className="t">{a.titel}</span>
                          <span className="meta">
                            <span>{v?.titel}</span>
                            <span className={`chip ${faelligFarbe(a.faelligAm)}`}>{faelligText(a.faelligAm)}</span>
                          </span>
                        </span>
                      </Link>
                    )
                  })}
                </div>
              </>
            )}
            <h3>Veranstaltungen</h3>
            <div className="card">
              {kommend.map((v) => (
                <VeranstaltungZeile key={v.id} v={v} d={d} />
              ))}
              {!kommend.length && <div className="empty">Gerade ist eure Gemeinde zu keiner kommenden Veranstaltung eingeladen.</div>}
            </div>
            <button className="btn ghost wide" style={{ marginTop: 10 }} onClick={() => setAnfrageNeu(true)}>
              + Anfrage stellen
            </button>
            <p className="meta hinweis-text">Ihr braucht Technik (Ton, Licht, Beamer) oder helfende Hände von der JuKi? Hier anfragen, wir melden uns.</p>
            {vorbei.length > 0 && (
              <>
                <h3>Vorbei</h3>
                <div className="card">
                  {vorbei.map((v) => (
                    <VeranstaltungZeile key={v.id} v={v} d={d} />
                  ))}
                </div>
              </>
            )}
            {!soGehts && (
              <p className="meta" style={{ display: 'block', textAlign: 'center', marginTop: 16 }}>
                <button className="btn sm ghost" onClick={() => setSoGehts(true)}>
                  So geht's
                </button>
              </p>
            )}
          </>
        )}
      </main>
      <GastAnfrageSheet
        offen={anfrageNeu}
        schliessen={() => setAnfrageNeu(false)}
        fertig={async (text) => {
          setAnfrageNeu(false)
          zeigeMeldung(text)
          await laden()
        }}
      />
      {meldung}
    </>
  )
}

// ---------------------------------------------------------------------------
// Gemeinde stellt selbst eine Anfrage (Owner, 05.12.2026): Technik und/oder Helfende; die Leitung verteilt
// ---------------------------------------------------------------------------

function GastAnfrageSheet({ offen, schliessen, fertig }: { offen: boolean; schliessen: () => void; fertig: (text: string) => Promise<void> }) {
  const [titel, setTitel] = useState('')
  const [datum, setDatum] = useState('')
  const [ort, setOrt] = useState('')
  const [was, setWas] = useState('')
  const [beginn, setBeginn] = useState('')
  const [daAb, setDaAb] = useState('')
  const [daBis, setDaBis] = useState('')
  const [technik, setTechnik] = useState(false)
  const [helfen, setHelfen] = useState(false)
  const [helfende, setHelfende] = useState('2')
  const [name, setName] = useState('')
  const [handy, setHandy] = useState('')
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  useEffect(() => {
    if (offen) {
      setTitel('')
      setDatum('')
      setOrt('')
      setWas('')
      setBeginn('')
      setDaAb('')
      setDaBis('')
      setTechnik(false)
      setHelfen(false)
      setHelfende('2')
      setName('')
      setHandy('')
      setFehler('')
    }
  }, [offen])

  const senden = async (e: FormEvent) => {
    e.preventDefault()
    if (!titel.trim() || !datum || !was.trim()) return setFehler('Bitte ausfüllen: was stattfindet, wann und was ihr braucht.')
    if (datum < heute()) return setFehler('Das Datum liegt in der Vergangenheit.')
    if (!beginn || !daAb) return setFehler('Bitte angeben, wann es beginnt und ab wann die Leute von der JuKi da sein sollen.')
    if (daBis && daBis <= daAb) return setFehler('„Fertig ca.“ muss nach „Da ab“ liegen.')
    const anzahl = helfen ? Number(helfende) : null
    if (helfen && (!Number.isInteger(anzahl) || anzahl! < 1 || anzahl! > 100)) return setFehler('Bitte zwischen 1 und 100 Helfende angeben.')
    setLaeuft(true)
    setFehler('')
    const { error } = await supabase.rpc('gast_anfrage_eintragen', {
      p_titel: titel.trim(),
      p_datum: datum,
      p_ort: ort.trim(),
      p_was: was.trim(),
      p_technik: technik,
      p_helfende: anzahl,
      p_kontakt_name: name.trim() || null,
      p_kontakt_handy: handy.trim() || null,
      p_beginn: beginn,
      p_da_ab: daAb,
      p_da_bis: daBis || null,
    })
    setLaeuft(false)
    if (error) return setFehler(fehlerText(error))
    await fertig('Anfrage ist bei der JuKi. Ihr seht den Stand bei der Veranstaltung und bekommt Bescheid.')
  }

  return (
    <Sheet titel="Anfrage stellen" offen={offen} schliessen={schliessen}>
      <form className="form" style={{ padding: '8px 0 0' }} onSubmit={senden} noValidate>
        <label>
          Was findet statt?
          <input value={titel} maxLength={120} onChange={(e) => setTitel(e.target.value)} placeholder="z. B. Krippenspiel" />
        </label>
        <label>
          Wann?
          <input type="date" value={datum} min={heute()} onChange={(e) => setDatum(e.target.value)} />
        </label>
        <div className="two">
          <label>
            Beginn
            <input type="time" value={beginn} onChange={(e) => setBeginn(e.target.value)} />
          </label>
          <label>
            JuKi-Leute da ab
            <input type="time" value={daAb} onChange={(e) => setDaAb(e.target.value)} />
          </label>
        </div>
        <label>
          Fertig ca. (freiwillig)
          <input type="time" value={daBis} onChange={(e) => setDaBis(e.target.value)} />
        </label>
        <p className="meta" style={{ margin: 0 }}>
          „Da ab“ = wann Technik oder Helfende bei euch sein sollen, z. B. zum Aufbau.
        </p>
        <label>
          Wo?
          <input value={ort} maxLength={120} onChange={(e) => setOrt(e.target.value)} placeholder="z. B. Gemeindehaus St. Josef" />
        </label>
        <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 6 }}>
          <legend className="meta">Was braucht ihr von der JuKi? (freiwillig, die JuKi entscheidet)</legend>
          <label className="cb">
            <input type="checkbox" checked={technik} onChange={(e) => setTechnik(e.target.checked)} /> Technik (Ton, Licht, Beamer)
          </label>
          <label className="cb">
            <input type="checkbox" checked={helfen} onChange={(e) => setHelfen(e.target.checked)} /> Helfende Hände
            {helfen && (
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={100}
                value={helfende}
                onChange={(e) => setHelfende(e.target.value)}
                aria-label="Wie viele Helfende?"
                style={{ width: 80, height: 40 }}
              />
            )}
          </label>
        </fieldset>
        <label>
          Was genau?
          <textarea
            rows={4}
            value={was}
            maxLength={2000}
            onChange={(e) => setWas(e.target.value)}
            placeholder="z. B. 2 Mikros und Beamer, 4 Leute für Aufbau. Beginn 16 Uhr, Aufbau ab 14 Uhr."
          />
        </label>
        <label>
          Ansprechperson vor Ort (freiwillig)
          <input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder="Name" />
        </label>
        <input value={handy} maxLength={40} inputMode="tel" onChange={(e) => setHandy(e.target.value)} placeholder="Handynummer" aria-label="Handynummer der Ansprechperson" />
        <p className="meta" style={{ margin: 0 }}>
          Name und Nummer sieht nur die JuKi. Rückfragen kommen hier in der App (und per Mail, falls die JuKi eure Adresse hat).
        </p>
        {fehler && (
          <p className="fehler" role="alert">
            {fehler}
          </p>
        )}
        <button className="btn" disabled={laeuft}>
          {laeuft ? 'Wird gesendet …' : 'Anfrage senden'}
        </button>
        <button type="button" className="btn ghost" onClick={schliessen}>
          Abbrechen
        </button>
      </form>
    </Sheet>
  )
}

// ---------------------------------------------------------------------------
// „So geht's“ – kurze Einführung beim ersten Anmelden (nur Gemeinden, Owner 03.12.)
// ---------------------------------------------------------------------------

const SO_GEHTS = 'juki-gast-so-gehts'
// Browser-Speicher kann fehlen oder gesperrt sein → dann erscheint die Karte eben wieder
const gemerkt = (k: string) => {
  try {
    return localStorage.getItem(speicherName(k)) === '1'
  } catch {
    return false
  }
}
const merken = (k: string) => {
  try {
    localStorage.setItem(speicherName(k), '1')
  } catch {
    /* egal */
  }
}
const installiert = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
const iPhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent)

function SoGehtsKarte({ verstanden }: { verstanden: () => void }) {
  const punkte: [string, ReactNode][] = [
    ['Aufgabe übernehmen', <>Veranstaltung antippen, bei einer offenen Aufgabe auf <b>„Übernehmen“</b>. Ist sie erledigt: abhaken.</>],
    ['Termin zusagen', <>Bei Proben und Treffen auf <b>„Wir sind dabei“</b> tippen, dann weiß die JuKi Bescheid.</>],
    ['Fragen stellen', <>Aufgabe antippen und einen <b>Kommentar</b> schreiben. So sehen alle Beteiligten die Antwort.</>],
    ['Anfrage stellen', <>Technik oder Helfende gebraucht? Unten auf <b>„+ Anfrage stellen“</b>. Rückfragen beantwortet ihr direkt bei der Veranstaltung.</>],
  ]
  if (!installiert())
    punkte.push([
      'App aufs Handy legen',
      iPhone() ? (
        <>
          Unten auf <b>Teilen</b> → <b>„Zum Home-Bildschirm“</b>. Danach die App von dort öffnen und mit eurem Code anmelden.
        </>
      ) : (
        <>
          Oben rechts auf <b>⋮</b> → <b>„App installieren“</b>. Dann habt ihr den JuKi Planer wie eine normale App.
        </>
      ),
    ])
  return (
    <div className="card note" role="region" aria-label="So geht's">
      <b>So geht's</b>
      <ol style={{ margin: '8px 0 12px', paddingLeft: 20 }}>
        {punkte.map(([titel, text]) => (
          <li key={titel} style={{ marginBottom: 6 }}>
            <b>{titel}:</b> {text}
          </li>
        ))}
      </ol>
      <button className="btn" onClick={verstanden}>
        Verstanden
      </button>
    </div>
  )
}

function VeranstaltungZeile({ v, d }: { v: Veranstaltung; d: Daten }) {
  const frei = d.aufgaben.filter((a) => a.veranstaltungId === v.id && !a.personId && !a.gemeindeId && !a.erledigtAm).length
  const t = d.technik.get(v.id)
  return (
    <Link to={`/veranstaltungen/${v.id}`} className="row hint">
      <span className="grow">
        <span className="t">{v.titel}</span>
        <span className="meta">
          <span>{datumKurz(v.datum)}</span>
          <span>{v.ort}</span>
          {frei > 0 && tageBis(v.datum) >= 0 && <span className="chip acc">{frei} Aufgaben suchen noch jemanden</span>}
          {t && tageBis(v.datum) >= 0 && <span className={`chip${t.status === 'geplant' ? ' grn' : t.status === 'abgelehnt' ? ' red' : ''}`}>Technik: {t.status}</span>}
        </span>
      </span>
    </Link>
  )
}

// ---------------------------------------------------------------------------
// Eine Veranstaltung
// ---------------------------------------------------------------------------

function GastVeranstaltung({ gast }: { gast: Gast }) {
  const { id } = useParams()
  const { daten: d, fehler, laden } = useDaten()
  const [meldung, zeigeMeldung] = useMeldung()
  const [offeneAufgabe, setOffeneAufgabe] = useState<Aufgabe | null>(null)
  const [linkNeu, setLinkNeu] = useState(false)
  const [hochladen, setHochladen] = useState(false)

  const v = d?.veranstaltungen.find((x) => x.id === id)
  const eingeladen = !!d && !!v && d.gaeste.some((g) => g.veranstaltungId === v.id && g.gemeindeId === gast.gemeindeId)
  const adresse = useDateiAdressen(d && v ? d.dateien.filter((x) => x.veranstaltungId === v.id || (v.konzeptId && x.konzeptId === v.konzeptId)) : [])

  const ausfuehren = async (aenderung: PromiseLike<{ error: { code?: string; message?: string } | null }>, ok: string) => {
    const { error } = await aenderung
    zeigeMeldung(error ? fehlerText(error) : ok)
    await laden()
  }

  if (fehler) return <GastFehler text="Die Daten konnten nicht geladen werden. Bist du online?" />
  if (!d) return <GastFehler text="Wird geladen …" />
  if (!v || !eingeladen) return <GastFehler text="Diese Veranstaltung gibt es nicht (mehr), oder eure Gemeinde ist nicht mehr eingeladen." />

  const aufgaben = d.aufgaben.filter((a) => a.veranstaltungId === v.id)
  const vorbei = tageBis(v.datum) < 0
  const zeitplan = d.zeitplan.filter((z) => z.veranstaltungId === v.id)
  const dateien = d.dateien.filter((x) => x.veranstaltungId === v.id || (v.konzeptId && x.konzeptId === v.konzeptId))
  const leute = [...new Set(aufgaben.map((a) => a.personId).filter((x): x is string => !!x))].filter((p) => p !== v.leitungId)
  const andereGemeinden = d.gaeste.filter((g) => g.veranstaltungId === v.id && g.gemeindeId !== gast.gemeindeId).map((g) => g.gemeindeId)

  const zeile = (a: Aufgabe) => {
    const unsere = a.gemeindeId === gast.gemeindeId
    const frei = !a.personId && !a.gemeindeId
    const kommentare = d.kommentarAnzahl.get(a.id) ?? 0
    return (
      <div className={`row${a.erledigtAm ? ' done' : ''}`} key={a.id}>
        <button
          className={`chk${a.erledigtAm ? ' on' : ''}`}
          disabled={!unsere}
          aria-label={a.erledigtAm ? `„${a.titel}“ wieder öffnen` : `„${a.titel}“ abhaken`}
          aria-pressed={!!a.erledigtAm}
          onClick={() =>
            void ausfuehren(
              supabase.from('aufgaben').update({ erledigt_am: a.erledigtAm ? null : new Date().toISOString() }).eq('id', a.id),
              a.erledigtAm ? 'Wieder offen.' : 'Erledigt. Danke!',
            )
          }
        >
          {a.erledigtAm && <Icon name="check" />}
        </button>
        <button className="tbtn" onClick={() => setOffeneAufgabe(a)}>
          <span className="t">{a.titel}</span>
          <span className="meta">
            {!frei && <span>{unsere ? 'Ihr' : zustaendigName(d, a)}</span>}
            {!a.erledigtAm && <span className={`chip ${faelligFarbe(a.faelligAm)}`}>{faelligText(a.faelligAm)}</span>}
            {kommentare > 0 && (
              <span className="chip">
                {kommentare} {kommentare === 1 ? 'Kommentar' : 'Kommentare'}
              </span>
            )}
          </span>
        </button>
        {frei && !a.erledigtAm && !vorbei ? (
          <button
            className="btn sm ghost"
            onClick={() =>
              void ausfuehren(
                supabase.from('aufgaben').update({ gemeinde_id: gast.gemeindeId, person_id: null }).eq('id', a.id),
                'Übernommen. Die JuKi sieht, dass ihr euch kümmert.',
              )
            }
          >
            Übernehmen
          </button>
        ) : a.personId ? (
          <Avatar id={a.personId} name={personName(d, a.personId)} />
        ) : null}
      </div>
    )
  }

  return (
    <>
      <GastKopf titel={v.titel} sub={`${datumLang(v.datum)} · ${v.ort}${v.leitungId ? ` · Leitung: ${personName(d, v.leitungId)}` : ''}`} zurueck />
      <main className="main">
        {(zeitplan.length > 0 || v.datum >= heute()) && (
          <div className="card note">
            <b>{zeitplan.length ? 'Zeitplan' : v.ort}</b>
            {zeitplan.length > 0 && (
              <div style={{ marginTop: 6 }}>
                {zeitplan.map((z) => (
                  <div className="pl" key={z.id}>
                    <b>{z.uhrzeit}</b>
                    <span>{z.was}</span>
                  </div>
                ))}
              </div>
            )}
            {v.datum >= heute() && <KalenderKnopf eintrag={veranstaltungEintrag(v, zeitplan)} />}
          </div>
        )}

        <GastTermineKarte v={v} d={d} gemeindeId={gast.gemeindeId} ausfuehren={(p, ok) => void ausfuehren(p, ok)} />

        <GastAnfrageKarte v={v} d={d} gast={gast} meldung={zeigeMeldung} />
        <GastTechnikKarte v={v} d={d} />

        <h3>Aufgaben</h3>
        <div className="card">
          {aufgaben.map(zeile)}
          {!aufgaben.length && <div className="empty">Noch keine Aufgaben.</div>}
        </div>
        <p className="meta hinweis-text">
          Übernehmt freie Aufgaben für eure Gemeinde. Tippt auf eine Aufgabe, um Fragen zu stellen oder Infos zu geben.
        </p>

        <h3>Dateien</h3>
        <div className="card">
          {dateien.map((x) => (
            <div className="row wrap" key={x.id}>
              <span className="ext" aria-hidden="true">
                {dateiKuerzel(x)}
              </span>
              <a className="grow" href={adresse(x) ?? '#'} target="_blank" rel="noopener noreferrer">
                <span className="t">{x.titel}</span>
                <span className="meta">
                  <span>
                    {x.personId ? `von ${personName(d, x.personId)}` : x.gemeindeId === gast.gemeindeId ? 'von euch' : x.gemeindeId ? `von ${d.gemeinden.get(x.gemeindeId) ?? 'Gast'}` : ''}
                  </span>
                  <span>{datumKurz(x.erstelltAm)}</span>
                </span>
              </a>
              {x.gemeindeId === gast.gemeindeId && (
                <button
                  className="btn sm ghost"
                  onClick={() =>
                    void ausfuehren(
                      supabase.rpc('datei_in_papierkorb', { p_datei: x.id }),
                      'Entfernt. War das ein Versehen? Die JuKi-Leitung kann es 30 Tage lang zurückholen.',
                    )
                  }
                >
                  Entfernen
                </button>
              )}
            </div>
          ))}
          {!dateien.length && <div className="empty">Noch keine Dateien.</div>}
        </div>
        {!vorbei && (
          <div className="act2">
            <button className="btn" onClick={() => setHochladen(true)}>
              + Datei hochladen
            </button>
            <button className="btn ghost" onClick={() => setLinkNeu(true)}>
              + Link
            </button>
          </div>
        )}

        <h3>Wer macht's</h3>
        <div className="card">
          {v.leitungId && (
            <div className="row">
              <Avatar id={v.leitungId} name={personName(d, v.leitungId)} />
              <div className="grow">
                <span className="t">{personName(d, v.leitungId)}</span>
                <div className="meta">Leitung der Veranstaltung</div>
              </div>
            </div>
          )}
          {leute.map((p) => (
            <div className="row" key={p}>
              <Avatar id={p} name={personName(d, p)} />
              <div className="grow">
                <span className="t">{personName(d, p)}</span>
                <div className="meta">
                  {aufgaben
                    .filter((a) => a.personId === p)
                    .map((a) => a.titel)
                    .join(', ')}
                </div>
              </div>
            </div>
          ))}
          <div className="row">
            <Avatar id={gast.gemeindeId} name={gast.name} />
            <div className="grow">
              <span className="t">{gast.name} (ihr)</span>
              <div className="meta">
                {aufgaben
                  .filter((a) => a.gemeindeId === gast.gemeindeId)
                  .map((a) => a.titel)
                  .join(', ') || 'Noch keine Aufgaben'}
              </div>
            </div>
          </div>
          {andereGemeinden.map((g) => (
            <div className="row" key={g}>
              <Avatar id={g} name={d.gemeinden.get(g) ?? 'Gast'} />
              <div className="grow">
                <span className="t">{d.gemeinden.get(g) ?? 'Gemeinde'}</span>
                <div className="meta">Gast</div>
              </div>
            </div>
          ))}
        </div>
      </main>

      <KommentarSheet a={offeneAufgabe} d={d} gast={gast} schliessen={() => setOffeneAufgabe(null)} geaendert={laden} />
      <HochladenSheet
        offen={hochladen}
        veranstaltungId={v.id}
        schliessen={() => setHochladen(false)}
        fertig={async (text) => {
          setHochladen(false)
          zeigeMeldung(text)
          await laden()
        }}
      />
      <LinkSheet
        offen={linkNeu}
        v={v}
        schliessen={() => setLinkNeu(false)}
        fertig={async (text) => {
          setLinkNeu(false)
          zeigeMeldung(text)
          await laden()
        }}
      />
      {meldung}
    </>
  )
}

/** Stand der Technik-Anfrage (die meisten Anfragen von außen kommen von Gemeinden) */
/** Eigene Anfrage der Gemeinde: Stand, Wunsch und Rückfragen */
function GastAnfrageKarte({ v, d, gast, meldung }: { v: Veranstaltung; d: Daten; gast: Gast; meldung: (text: string) => void }) {
  if (anfrageGemeinde(v, d) !== gast.gemeindeId) return null
  const stand =
    v.anfrageStatus === 'offen'
      ? 'Liegt bei der JuKi-Leitung. Sie gibt die Anfrage an die passenden Leute weiter und meldet sich, falls etwas unklar ist.'
      : v.anfrageStatus === 'abgelehnt'
        ? `Leider nicht möglich${v.anfrageAblehnung ? `: ${v.anfrageAblehnung}` : '.'}`
        : v.anfrageStatus === 'verteilt'
          ? `Weitergegeben${d.technik.has(v.id) ? ' an die Technik' : ''}${v.helfendeGesucht ? `${d.technik.has(v.id) ? ' und' : ''} an alle als Suche nach ${v.helfendeGesucht} Helfenden` : ''}.`
          : ''
  return (
    <>
      <h3>Eure Anfrage</h3>
      <div className="card note">
        {stand && <b>{v.anfrageStatus === 'abgelehnt' ? 'Abgelehnt' : v.anfrageStatus === 'offen' ? 'Eingegangen' : 'In Arbeit'}</b>}
        {stand && (
          <p className="meta" style={{ display: 'block', margin: '6px 0 0' }}>
            {stand}
          </p>
        )}
        {v.anfrageNotiz && (
          <p className="meta" style={{ display: 'block', margin: '8px 0 0', whiteSpace: 'pre-wrap' }}>
            {v.anfrageNotiz}
          </p>
        )}
      </div>
      <GastRueckfragen v={v} meldung={meldung} />
    </>
  )
}

function GastTechnikKarte({ v, d }: { v: Veranstaltung; d: Daten }) {
  const t = d.technik.get(v.id)
  if (!t) return null
  const vorOrt = d.vorOrt.filter((o) => o.veranstaltungId === v.id).map((o) => personName(d, o.personId))
  const wer = t.zustaendigId ? personName(d, t.zustaendigId) : 'Die JuKi-Technik'
  const text = {
    angefragt: 'Die Anfrage liegt bei der JuKi-Technik. Sobald jemand sie annimmt, steht hier, wer sich kümmert.',
    angenommen: `${wer} kümmert sich und meldet sich, falls noch etwas zu klären ist.`,
    geplant: `Alles geplant. ${vorOrt.length ? `Vor Ort: ${vorOrt.join(', ')}.` : 'Die Technik ist am Tag da.'}`,
    abgelehnt: `Leider klappt es diesmal nicht${t.ablehnungsgrund ? `: ${t.ablehnungsgrund}` : '.'}`,
  }[t.status]
  return (
    <>
      <h3>Technik</h3>
      <div className="card note">
        {t.status === 'abgelehnt' ? <b>Abgelehnt</b> : <Stufen status={t.status} />}
        <p className="meta" style={{ display: 'block', margin: '8px 0 0' }}>
          {text}
        </p>
      </div>
    </>
  )
}

type Rueckfrage = { id: string; art: string; text: string; erstellt_am: string; von: string; von_uns: boolean }

/** Rückfragen der JuKi zur eigenen Anfrage – direkt in der App beantworten */
function GastRueckfragen({ v, meldung }: { v: Veranstaltung; meldung: (text: string) => void }) {
  const [liste, setListe] = useState<Rueckfrage[] | null>(null)
  const [text, setText] = useState('')
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const laden = useCallback(async () => {
    const { data } = await supabase.rpc('gast_rueckfragen', { p_veranstaltung: v.id })
    setListe((data ?? []) as Rueckfrage[])
  }, [v.id])
  useEffect(() => {
    void laden()
  }, [laden])
  if (!liste?.length) return null

  const antworten = async (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return setFehler('Schreibt zuerst eure Antwort.')
    setLaeuft(true)
    setFehler('')
    const { error } = await supabase.rpc('gast_antworten', { p_veranstaltung: v.id, p_text: text.trim() })
    setLaeuft(false)
    if (error) return setFehler(fehlerText(error))
    setText('')
    meldung('Antwort ist bei der Technik.')
    await laden()
  }

  return (
    <>
      <h3>Rückfragen der JuKi</h3>
      <div className="card">
        {liste.map((m) => (
          <div className="cm" key={m.id}>
            <Avatar id={m.von} name={m.von} />
            <div className="grow">
              <b>{m.von_uns ? 'Ihr' : m.von}</b>{' '}
              <span className="meta" style={{ display: 'inline' }}>
                {datumKurz(m.erstellt_am)}
              </span>
              <p style={{ whiteSpace: 'pre-wrap' }}>{m.text}</p>
            </div>
          </div>
        ))}
        <form className="form" style={{ padding: '10px 0 0' }} onSubmit={antworten}>
          <textarea rows={3} value={text} maxLength={3000} onChange={(e) => setText(e.target.value)} placeholder="Eure Antwort" aria-label="Eure Antwort" />
          {fehler && (
            <p className="fehler" role="alert">
              {fehler}
            </p>
          )}
          <button className="btn" disabled={laeuft}>
            {laeuft ? 'Wird gesendet …' : 'Antworten'}
          </button>
        </form>
      </div>
    </>
  )
}

function GastFehler({ text }: { text: string }) {
  return (
    <>
      <GastKopf titel="Veranstaltung" zurueck />
      <main className="main">
        <div className="card empty">{text}</div>
      </main>
    </>
  )
}

type Kommentar = { id: string; personId: string | null; gemeindeId: string | null; ehemals: string | null; text: string; erstelltAm: string }

function KommentarSheet({
  a,
  d,
  gast,
  schliessen,
  geaendert,
}: {
  a: Aufgabe | null
  d: Daten
  gast: Gast
  schliessen: () => void
  geaendert: () => Promise<void>
}) {
  const [liste, setListe] = useState<Kommentar[]>([])
  const [text, setText] = useState('')
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)

  const laden = useCallback(async () => {
    if (!a) return
    const { data } = await supabase.from('kommentare').select('id, person_id, gemeinde_id, ehemals, text, erstellt_am').eq('aufgabe_id', a.id).order('erstellt_am')
    setListe((data ?? []).map((k) => ({ id: k.id, personId: k.person_id, gemeindeId: k.gemeinde_id, ehemals: k.ehemals, text: k.text, erstelltAm: k.erstellt_am })))
  }, [a])
  useEffect(() => {
    setText('')
    setFehler('')
    void laden()
  }, [laden])

  const senden = async (e: FormEvent) => {
    e.preventDefault()
    if (!a || !text.trim()) return setFehler('Schreib zuerst etwas.')
    setLaeuft(true)
    const { error } = await supabase.from('kommentare').insert({ aufgabe_id: a.id, text: text.trim() })
    setLaeuft(false)
    if (error) return setFehler(fehlerText(error))
    setText('')
    await laden()
    await geaendert()
  }

  const unsere = a?.gemeindeId === gast.gemeindeId
  return (
    <Sheet titel={a?.titel ?? 'Aufgabe'} offen={!!a} schliessen={schliessen}>
      {a && (
        <>
          <p className="meta" style={{ display: 'block' }}>
            {a.personId || a.gemeindeId ? `Zuständig: ${unsere ? 'ihr' : zustaendigName(d, a)}` : 'Sucht noch jemanden'} · {faelligText(a.faelligAm)}
          </p>
          {a.beschreibung && <p style={{ whiteSpace: 'pre-wrap' }}>{a.beschreibung}</p>}
          {!a.erledigtAm && (
            <KalenderKnopf
              eintrag={{ uid: `aufgabe-${a.id}`, titel: `Deadline: ${a.titel}`, datum: a.faelligAm, text: a.beschreibung, pfad: `veranstaltungen/${a.veranstaltungId}` }}
            />
          )}
          {unsere && !a.erledigtAm && (
            <button
              className="btn ghost wide"
              disabled={laeuft}
              onClick={async () => {
                setLaeuft(true)
                const { error } = await supabase.from('aufgaben').update({ gemeinde_id: null, person_id: null }).eq('id', a.id)
                setLaeuft(false)
                if (error) return setFehler(fehlerText(error))
                await geaendert()
                schliessen()
              }}
            >
              Aufgabe wieder abgeben
            </button>
          )}
          <h3>Kommentare</h3>
          <div className="card">
            {liste.map((k) => {
              const name = k.personId
                ? personName(d, k.personId)
                : k.gemeindeId === gast.gemeindeId
                  ? `${gast.name} (ihr)`
                  : k.gemeindeId
                    ? (d.gemeinden.get(k.gemeindeId) ?? 'Gast')
                    : k.ehemals === 'gast'
                      ? 'Ehemaliger Gast'
                      : 'Ehemaliges Mitglied'
              return (
                <div className="cm" key={k.id}>
                  <Avatar id={k.personId ?? k.gemeindeId ?? ''} name={name} />
                  <div className="grow">
                    <b>{name}</b>{' '}
                    <span className="meta" style={{ display: 'inline' }}>
                      {datumKurz(k.erstelltAm)}
                    </span>
                    <p>{k.text}</p>
                  </div>
                </div>
              )
            })}
            {!liste.length && <div className="empty">Noch keine Kommentare. Fragen und Infos hier statt in WhatsApp.</div>}
          </div>
          <form className="form" style={{ padding: '10px 0 0' }} onSubmit={senden}>
            <textarea rows={2} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} placeholder="Frage oder Info zur Aufgabe" aria-label="Kommentar" />
            {fehler && (
              <p className="fehler" role="alert">
                {fehler}
              </p>
            )}
            <button className="btn" disabled={laeuft}>
              Senden
            </button>
            <button type="button" className="btn ghost" onClick={schliessen}>
              Schließen
            </button>
          </form>
        </>
      )}
    </Sheet>
  )
}

function LinkSheet({ offen, v, schliessen, fertig }: { offen: boolean; v: Veranstaltung; schliessen: () => void; fertig: (text: string) => Promise<void> }) {
  const [titel, setTitel] = useState('')
  const [link, setLink] = useState('')
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  useEffect(() => {
    if (offen) {
      setTitel('')
      setLink('')
      setFehler('')
    }
  }, [offen])

  const speichern = async (e: FormEvent) => {
    e.preventDefault()
    if (!titel.trim()) return setFehler('Bitte einen Namen für die Datei eintragen.')
    const l = linkPruefen(link)
    if (!l.ok) return setFehler(l.fehler)
    setLaeuft(true)
    const { error } = await supabase.from('dateien').insert({ veranstaltung_id: v.id, titel: titel.trim(), link: l.link })
    setLaeuft(false)
    if (error) return setFehler(fehlerText(error))
    await fertig('Link hinzugefügt. Alle Beteiligten können die Datei öffnen.')
  }

  return (
    <Sheet titel="Link zu einer Datei" offen={offen} schliessen={schliessen}>
      <form className="form" style={{ padding: '8px 0 0' }} onSubmit={speichern} noValidate>
        <label>
          Name
          <input value={titel} maxLength={160} onChange={(e) => setTitel(e.target.value)} placeholder="z. B. Ablauf Gottesdienst" />
        </label>
        <label>
          Link
          <input value={link} inputMode="url" autoCapitalize="off" onChange={(e) => setLink(e.target.value)} placeholder="https://…" />
        </label>
        <p className="meta" style={{ margin: 0 }}>
          Die Datei bleibt bei euch (z. B. OneDrive oder Google Drive). Achtet darauf, dass der Link für alle mit dem Link lesbar ist.
        </p>
        {fehler && (
          <p className="fehler" role="alert">
            {fehler}
          </p>
        )}
        <button className="btn" disabled={laeuft}>
          Hinzufügen
        </button>
        <button type="button" className="btn ghost" onClick={schliessen}>
          Abbrechen
        </button>
      </form>
    </Sheet>
  )
}
