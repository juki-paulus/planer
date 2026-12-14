import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Kopf } from '../components/Layout'
import { Sheet, useMeldung } from '../components/Bausteine'
import { VeranstaltungKarte } from '../components/Veranstaltung'
import { AnfrageSheet } from '../components/Technik'
import { terminWann } from '../components/Termine'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ladePapierkorb } from './Papierkorb'
import { useAnmeldung } from '../lib/anmeldung'
import { supabase } from '../lib/supabase'
import { speicherName } from '../lib/config'
import {
  SICHTBARKEIT,
  datumLang,
  fehlerText,
  heute,
  isoVon,
  ladeVorlagen,
  plusTage,
  useDaten,
  type Daten,
  type Sichtbarkeit,
  type Veranstaltung,
  type Vorlage,
} from '../lib/daten'

// Filter und Ansicht werden auf dem Gerät gemerkt (kann in seltenen Fällen fehlen, z. B. im privaten Modus)
const merken = (k: string, w: string) => {
  try {
    localStorage.setItem(speicherName(`juki.${k}`), w)
  } catch {
    /* egal */
  }
}
const gemerkt = (k: string, standard: string) => {
  try {
    return localStorage.getItem(speicherName(`juki.${k}`)) ?? standard
  } catch {
    return standard
  }
}

type Filter = { key: string; label: string; liste: Veranstaltung[] }

function filterListe(d: Daten, ichId: string, technikSicht: boolean): Filter[] {
  const h = heute()
  const aktuell = d.veranstaltungen.filter((v) => v.datum >= h)
  const archiv = d.veranstaltungen.filter((v) => v.datum < h).reverse()
  if (!technikSicht) {
    return [
      { key: 'alle', label: 'Aktuell', liste: aktuell },
      { key: 'archiv', label: 'Archiv', liste: archiv },
    ]
  }
  return [
    { key: 'alle', label: 'Alle', liste: aktuell },
    { key: 'juki', label: 'JuKi', liste: aktuell.filter((v) => v.art === 'juki') },
    { key: 'anfragen', label: 'Anfragen', liste: aktuell.filter((v) => v.art === 'anfrage') },
    {
      key: 'offen',
      label: 'Offen',
      liste: aktuell.filter((v) => ['angefragt', 'angenommen'].includes(d.technik.get(v.id)?.status ?? '')),
    },
    {
      key: 'mine',
      label: 'Meine Einsätze',
      liste: aktuell.filter((v) => d.vorOrt.some((o) => o.veranstaltungId === v.id && o.personId === ichId)),
    },
    { key: 'archiv', label: 'Archiv', liste: archiv },
  ]
}

export function Veranstaltungen() {
  const { ich } = useAnmeldung()
  const { daten, fehler, laden } = useDaten()
  const [ansicht, setAnsicht] = useState(() => gemerkt('ansicht', 'liste'))
  const [filter, setFilter] = useState(() => gemerkt('filter', 'alle'))
  const [anlegen, setAnlegen] = useState(false)
  const [anfrage, setAnfrage] = useState(false)
  const [monat, setMonat] = useState(() => heute().slice(0, 7))
  const [tag, setTag] = useState<string | null>(null)
  const [meldung, zeigeMeldung] = useMeldung()
  const navigate = useNavigate()
  const ort = useLocation()
  const [imPapierkorb, setImPapierkorb] = useState(0)

  // Meldung nach dem Löschen („liegt im Papierkorb …“)
  useEffect(() => {
    const m = (ort.state as { meldung?: string } | null)?.meldung
    if (m) zeigeMeldung(m)
  }, [ort.state, zeigeMeldung])

  // Papierkorb: nur zeigen, wenn dort etwas für mich liegt
  useEffect(() => {
    ladePapierkorb()
      .then((l) => setImPapierkorb(l.length))
      .catch(() => setImPapierkorb(0))
  }, [ort.key])

  if (!ich) return null
  const technikSicht = ich.istTechnik || ich.istLeitung
  const filterL = daten ? filterListe(daten, ich.id, technikSicht) : []
  const aktiv = filterL.find((f) => f.key === filter) ?? filterL[0]

  return (
    <>
      <Kopf titel="Veranstaltungen" sub="Alles, was du sehen darfst" />
      <main className="main">
        <div className="seg seg2" style={{ marginTop: 0 }}>
          {[
            ['liste', 'Liste'],
            ['kalender', 'Kalender'],
          ].map(([k, l]) => (
            <button
              key={k}
              className={ansicht === k ? 'on' : ''}
              aria-pressed={ansicht === k}
              onClick={() => {
                setAnsicht(k)
                merken('ansicht', k)
              }}
            >
              {l}
            </button>
          ))}
        </div>
        <div className="act2" style={{ margin: '0 0 14px' }}>
          <button className="btn" onClick={() => setAnlegen(true)}>
            + Veranstaltung
          </button>
          <button className="btn ghost" onClick={() => setAnfrage(true)}>
            + Anfrage
          </button>
        </div>

        {fehler && (
          <div className="card note" role="alert">
            <b>Konnte nicht geladen werden.</b>
            <button className="btn ghost wide" onClick={() => void laden()}>
              Nochmal versuchen
            </button>
          </div>
        )}
        {!daten && !fehler && <div className="card empty">Wird geladen …</div>}

        {daten && ansicht === 'kalender' && (
          <Kalender d={daten} monat={monat} setMonat={setMonat} tag={tag} setTag={setTag} />
        )}

        {daten && ansicht !== 'kalender' && <AllgemeineKarte d={daten} ichId={ich.id} />}

        {daten && ansicht !== 'kalender' && aktiv && (
          <>
            <div className="chips" role="toolbar" aria-label="Filter">
              {filterL.map((f) => (
                <button
                  key={f.key}
                  className={aktiv.key === f.key ? 'on' : ''}
                  aria-pressed={aktiv.key === f.key}
                  onClick={() => {
                    setFilter(f.key)
                    merken('filter', f.key)
                  }}
                >
                  {f.label} {f.liste.length}
                </button>
              ))}
            </div>
            {aktiv.key === 'archiv' && (
              <p className="meta hinweis-text" style={{ marginTop: 0 }}>
                Vergangene Veranstaltungen, die neuesten zuerst. Öffnen und „Nochmal aufführen“, um ein Konzept wieder zu verwenden.
              </p>
            )}
            {aktiv.liste.map((v) => (
              <VeranstaltungKarte key={v.id} v={v} d={daten} />
            ))}
            {!aktiv.liste.length && <div className="card empty">Hier ist gerade nichts.</div>}
          </>
        )}
        {imPapierkorb > 0 && (
          <Link to="/papierkorb" className="btn ghost wide" style={{ marginTop: 14 }}>
            Papierkorb · {imPapierkorb}
          </Link>
        )}
      </main>

      {daten && (
        <AnlegenSheet
          offen={anlegen}
          d={daten}
          vorschlagDatum={tag && tag >= heute() ? tag : null}
          schliessen={() => setAnlegen(false)}
          fertig={(id, text) => {
            setAnlegen(false)
            zeigeMeldung(text)
            navigate(`/veranstaltungen/${id}`, { state: { meldung: text } })
          }}
        />
      )}
      <AnfrageSheet offen={anfrage} vorschlagDatum={tag && tag >= heute() ? tag : null} schliessen={() => setAnfrage(false)} />
      {meldung}
    </>
  )
}

/** Einstieg zu den allgemeinen Aufgaben (ohne Veranstaltung) */
function AllgemeineKarte({ d, ichId }: { d: Daten; ichId: string }) {
  const offen = d.aufgaben.filter((a) => !a.veranstaltungId && !a.erledigtAm)
  const frei = offen.filter((a) => !a.personId).length
  const meine = offen.filter((a) => a.personId === ichId).length
  return (
    <Link className="card ev" to="/aufgaben" style={{ marginBottom: 14 }}>
      <span className="grow">
        <span className="t">Allgemeine Aufgaben</span>
        <span className="meta">
          <span>{offen.length ? `${offen.length} offen` : 'Gerade nichts offen'}</span>
          {frei > 0 && <span className="chip org">{frei} sucht noch jemanden</span>}
          {meine > 0 && <span className="chip acc">{meine} für dich</span>}
        </span>
      </span>
    </Link>
  )
}

// ---------------------------------------------------------------------------
// Kalender
// ---------------------------------------------------------------------------

function Kalender({
  d,
  monat,
  setMonat,
  tag,
  setTag,
}: {
  d: Daten
  monat: string
  setMonat: (m: string) => void
  tag: string | null
  setTag: (t: string | null) => void
}) {
  const [j, m] = monat.split('-').map(Number)
  const erster = new Date(j, m - 1, 1, 12)
  const start = new Date(erster)
  start.setDate(1 - ((erster.getDay() + 6) % 7)) // Montag davor
  const letzter = new Date(j, m, 0, 12)
  const ende = new Date(letzter)
  ende.setDate(letzter.getDate() + (6 - ((letzter.getDay() + 6) % 7)))
  const h = heute()

  const proTag = useMemo(() => {
    const map = new Map<string, Veranstaltung[]>()
    for (const v of d.veranstaltungen) map.set(v.datum, [...(map.get(v.datum) ?? []), v])
    return map
  }, [d])
  const termineProTag = useMemo(() => {
    const map = new Map<string, Daten['termine']>()
    for (const t of d.termine) map.set(t.datum, [...(map.get(t.datum) ?? []), t])
    return map
  }, [d])

  const tage: string[] = []
  for (const x = new Date(start); x <= ende; x.setDate(x.getDate() + 1)) tage.push(isoVon(x))
  const blaettern = (n: number) => setMonat(isoVon(new Date(j, m - 1 + n, 1, 12)).slice(0, 7))

  return (
    <>
      <div className="mnav">
        <button onClick={() => blaettern(-1)} aria-label="Vorheriger Monat">
          ‹
        </button>
        <b>{erster.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })}</b>
        <button onClick={() => blaettern(1)} aria-label="Nächster Monat">
          ›
        </button>
      </div>
      <div className="kal">
        {['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((w) => (
          <span className="wd" key={w}>
            {w}
          </span>
        ))}
        {tage.map((t) => {
          const anzahl = proTag.get(t)?.length ?? 0
          const termine = termineProTag.get(t)?.length ?? 0
          const kl = [t.slice(0, 7) !== monat && 'adj', t === h && 'heute', t === tag && 'sel'].filter(Boolean).join(' ')
          return (
            <button
              key={t}
              className={kl}
              onClick={() => setTag(t === tag ? null : t)}
              aria-label={`${datumLang(t)}${anzahl ? `, ${anzahl} ${anzahl === 1 ? 'Veranstaltung' : 'Veranstaltungen'}` : ''}${termine ? `, ${termine} ${termine === 1 ? 'Termin' : 'Termine'}` : ''}`}
              aria-pressed={t === tag}
            >
              {Number(t.slice(8))}
              <span className="dots">
                {Array.from({ length: Math.min(anzahl, 3) }, (_, i) => (
                  <i key={i} />
                ))}
                {Array.from({ length: Math.min(termine, 3 - Math.min(anzahl, 3)) }, (_, i) => (
                  <i key={`t${i}`} className="t" />
                ))}
              </span>
            </button>
          )
        })}
      </div>
      {d.termine.length > 0 && (
        <div className="legende">
          <span style={{ ['--c' as string]: 'var(--acc)' }}>Veranstaltung</span>
          <span className="legende-ring">Termin vorher (Probe, Treffen)</span>
        </div>
      )}
      {tag && (
        <>
          <h3>{datumLang(tag)}</h3>
          {(proTag.get(tag) ?? []).map((v) => (
            <VeranstaltungKarte key={v.id} v={v} d={d} />
          ))}
          {(termineProTag.get(tag) ?? []).length > 0 && (
            <div className="card" style={{ marginBottom: 10 }}>
              {termineProTag.get(tag)!.map((t) => {
                const v = d.veranstaltungen.find((x) => x.id === t.veranstaltungId)
                return (
                  <Link key={t.id} className="row hint" to={`/veranstaltungen/${t.veranstaltungId}`}>
                    <span className="dot acc" />
                    <span className="grow">
                      <span className="t">{t.titel}</span>
                      <span className="meta">
                        <span>{terminWann(t)}</span>
                        {t.ort && <span>{t.ort}</span>}
                        {v && <span>für „{v.titel}“ am {datumLang(v.datum)}</span>}
                        <span>{t.personen.length + t.gemeinden.length} dabei</span>
                      </span>
                    </span>
                  </Link>
                )
              })}
            </div>
          )}
          {!proTag.get(tag)?.length && !termineProTag.get(tag)?.length && <div className="card empty">Keine Veranstaltung an dem Tag. Mit „+ Veranstaltung“ oder „+ Anfrage“ legst du eine für diesen Tag an.</div>}
        </>
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// Neue Veranstaltung
// ---------------------------------------------------------------------------

function AnlegenSheet({
  offen,
  d,
  vorschlagDatum,
  schliessen,
  fertig,
}: {
  offen: boolean
  d: Daten
  vorschlagDatum: string | null
  schliessen: () => void
  fertig: (id: string, text: string) => void
}) {
  const { ich } = useAnmeldung()
  const [vorlagen, setVorlagen] = useState<Vorlage[]>([])
  const [titel, setTitel] = useState('')
  const [datum, setDatum] = useState('')
  const [beginn, setBeginn] = useState('')
  const [vorlage, setVorlage] = useState('')
  const [ort, setOrt] = useState('Pauluskirche')
  const [sicht, setSicht] = useState<Sichtbarkeit>('alle')
  const [leitung, setLeitung] = useState('')
  const [eingeladen, setEingeladen] = useState<string[]>([])
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)

  useEffect(() => {
    if (!offen || !ich) return
    setTitel('')
    setDatum(vorschlagDatum ?? plusTage(heute(), 42))
    setBeginn('')
    setOrt('Pauluskirche')
    setSicht('alle')
    setLeitung(ich.id)
    setEingeladen([])
    setFehler('')
    void ladeVorlagen().then((l) => {
      setVorlagen(l)
      setVorlage(l[0]?.id ?? '')
    })
  }, [offen, ich, vorschlagDatum])

  if (!ich) return null
  const leute = [...d.personen.values()].filter((p) => !p.entfernt)
  const gewaehlt = vorlagen.find((v) => v.id === vorlage)

  const absenden = async (e: FormEvent) => {
    e.preventDefault()
    if (!titel.trim() || !datum) return setFehler('Bitte Name und Datum eintragen.')
    setLaeuft(true)
    const { data, error } = await supabase.rpc('veranstaltung_anlegen', {
      p_titel: titel.trim(),
      p_datum: datum,
      p_vorlage_id: vorlage || null,
      p_ort: ort,
      p_sichtbarkeit: sicht,
      p_leitung_id: leitung || ich.id,
      p_eingeladene: sicht === 'eingeladene' ? eingeladen : [],
      p_beginn: beginn || null,
    })
    setLaeuft(false)
    if (error || !data) return setFehler(fehlerText(error))
    const n = gewaehlt?.aufgaben.length ?? 0
    const andere = leitung && leitung !== ich.id ? ` ${d.personen.get(leitung)?.name} leitet.` : ''
    fertig(String(data), (n ? `Angelegt mit ${n} Aufgaben aus der Vorlage.` : 'Veranstaltung angelegt.') + andere)
  }

  return (
    <Sheet titel="Neue Veranstaltung" offen={offen} schliessen={schliessen}>
      <form className="form" style={{ padding: '8px 0 0' }} onSubmit={absenden} noValidate>
        <label>
          Name
          <input value={titel} onChange={(e) => setTitel(e.target.value)} placeholder="z. B. Star-Wars-GoDi" maxLength={120} />
        </label>
        <div className="two">
          <label>
            Datum
            <input type="date" value={datum} onChange={(e) => setDatum(e.target.value)} />
          </label>
          <label>
            Beginn (freiwillig)
            <input type="time" value={beginn} onChange={(e) => setBeginn(e.target.value)} aria-describedby="beginn-hinweis" />
          </label>
        </div>
        <p className="meta" id="beginn-hinweis" style={{ display: 'block', margin: 0 }}>
          Ohne Uhrzeit gilt die Veranstaltung als ganztägig.
        </p>
        <label>
          Vorlage
          <select value={vorlage} onChange={(e) => setVorlage(e.target.value)}>
            {vorlagen.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
            <option value="">Ohne Vorlage</option>
          </select>
        </label>
        <p className="meta" style={{ display: 'block', margin: 0 }}>
          {gewaehlt?.aufgaben.length
            ? `${gewaehlt.aufgaben.length} Aufgaben werden automatisch angelegt: ${gewaehlt.aufgaben.map((a) => a.titel).join(', ')}.`
            : 'Ohne Aufgaben. Du legst sie danach selbst an.'}
          {gewaehlt && gewaehlt.zeitplan > 0 && ' Dazu ein Standard-Zeitplan.'}
        </p>
        <div className="two">
          <label>
            Sichtbar für
            <select value={sicht} onChange={(e) => setSicht(e.target.value as Sichtbarkeit)}>
              {(Object.keys(SICHTBARKEIT) as Sichtbarkeit[])
                .filter((k) => k !== 'technik' || ich.istTechnik)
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
              {leute.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.id === ich.id ? `${p.name} (du)` : p.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {leitung && leitung !== ich.id && !ich.istLeitung && (
          <p className="meta" style={{ display: 'block', margin: 0 }}>
            Danach verteilt {d.personen.get(leitung)?.name} die Aufgaben und ändert den Zeitplan.
          </p>
        )}
        {(() => {
          const h = [...d.personen.values()].find((p) => p.hauptamtlich && !p.entfernt)
          return (
            h && (
              <p className="meta" style={{ display: 'block', margin: 0 }}>
                Begleitung: {h.id === ich.id ? 'du' : h.name} (hauptamtlich) wird automatisch eingetragen.
              </p>
            )
          )
        })()}
        <label>
          Ort
          <input value={ort} onChange={(e) => setOrt(e.target.value)} maxLength={120} />
        </label>
        {sicht === 'eingeladene' && (
          <div className="card form">
            <b>Wer ist eingeladen?</b>
            <p className="meta" style={{ display: 'block', margin: 0 }}>
              Du und die Leitung seid automatisch dabei. Wer später eine Aufgabe bekommt, sieht die Veranstaltung auch.
            </p>
            {leute
              .filter((p) => p.id !== ich.id && p.id !== leitung)
              .map((p) => (
                <label className="cb" key={p.id}>
                  <input
                    type="checkbox"
                    checked={eingeladen.includes(p.id)}
                    onChange={(e) => setEingeladen(e.target.checked ? [...eingeladen, p.id] : eingeladen.filter((x) => x !== p.id))}
                  />
                  {p.name}
                </label>
              ))}
          </div>
        )}
        {fehler && <p className="fehler" role="alert">{fehler}</p>}
        <button className="btn" disabled={laeuft}>
          {laeuft ? 'Wird angelegt …' : 'Anlegen'}
        </button>
        <button type="button" className="btn ghost" onClick={schliessen}>
          Abbrechen
        </button>
      </form>
    </Sheet>
  )
}
