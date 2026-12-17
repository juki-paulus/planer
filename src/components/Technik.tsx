// Etappe 5a: Technik-Anfragen – Angefragt → Angenommen → Geplant (oder Abgelehnt), Techniker vor Ort,
// Ansprechperson von außen und „Anfrage eintragen“
import { useAnmeldung } from '../lib/anmeldung'
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Avatar, Sheet } from './Bausteine'
import { GeraeteTeil } from './Geraete'
import { MailVerlauf } from './Mails'
import { mailSchicken, mitMail } from '../lib/mails'
import { personName } from './Veranstaltung'
import { supabase } from '../lib/supabase'
import {
  TECHNIK_STATUS,
  anfrageGemeinde,
  darfVerwalten,
  datumKurz,
  fehlerText,
  heute,
  plusTage,
  tageBis,
  type Daten,
  type IchKurz,
  type TechnikAnfrage,
  type Veranstaltung,
} from '../lib/daten'

/** Wer darf die Kontaktdaten der Ansprechperson sehen und ändern? (wie in der Datenbank) */
export const darfKontakt = (v: Veranstaltung, ich: IchKurz) =>
  ich.istTechnik || ich.istLeitung || v.erstelltVon === ich.id || v.leitungId === ich.id

/** Wer eine Technik-Anfrage stellen darf: Verwaltende, wer angelegt hat, wer eine Aufgabe hat, Technik */
const darfAnfragen = (v: Veranstaltung, d: Daten, ich: IchKurz) =>
  darfVerwalten(v, ich) || ich.istTechnik || v.erstelltVon === ich.id || d.aufgaben.some((a) => a.veranstaltungId === v.id && a.personId === ich.id)

const vonText = (d: Daten, t: TechnikAnfrage, ich: IchKurz) =>
  t.angefragtVon ? (t.angefragtVon === ich.id ? 'dir' : personName(d, t.angefragtVon)) : t.angefragtVonGemeinde ? (d.gemeinden.get(t.angefragtVonGemeinde) ?? 'Gast') : '?'

export function Stufen({ status }: { status: TechnikAnfrage['status'] }) {
  const k = ['angefragt', 'angenommen', 'geplant'].indexOf(status)
  if (k < 0) return null
  return (
    <div className="steps" aria-label={`Stand: ${TECHNIK_STATUS[status][1]}`}>
      {['Angefragt', 'Angenommen', 'Geplant'].map((l, i) => (
        <span key={l} style={{ display: 'contents' }}>
          {i > 0 && <em />}
          <span className={i <= k ? 'on' : ''}>{l}</span>
        </span>
      ))}
    </div>
  )
}

/** Karte „Anfrage“ oben in der Veranstaltung: von wem, was, Ansprechperson */
export function AnfrageKarte({
  v,
  d,
  ich,
  bearbeiten,
  geaendert,
}: {
  v: Veranstaltung
  d: Daten
  ich: IchKurz
  bearbeiten: () => void
  geaendert: (text: string) => Promise<void>
}) {
  const kontakt = d.ansprechpersonen.get(v.id)
  const darf = darfKontakt(v, ich)
  const gemeinde = anfrageGemeinde(v, d)
  if (v.art !== 'anfrage' && !kontakt) return null
  return (
    <>
      <div className="card note">
        <div className="tbar">
          <b>Anfrage</b>
          {darf && (
            <button className="btn sm ghost" onClick={bearbeiten}>
              {kontakt ? 'Kontakt ändern' : '+ Ansprechperson'}
            </button>
          )}
        </div>
        {v.anfrageVon && <div className="meta">{v.anfrageVon}</div>}
        {v.anfrageNotiz && <p style={{ whiteSpace: 'pre-wrap' }}>{v.anfrageNotiz}</p>}
        {kontakt && (
          <div className="meta">
            <span>
              <b>Ansprechperson:</b> {kontakt.name ?? ''}
            </span>
            {kontakt.handy && <a href={`tel:${kontakt.handy.replace(/[^\d+]/g, '')}`}>{kontakt.handy}</a>}
            {kontakt.email && (
              <a href={`mailto:${kontakt.email}`} style={{ overflowWrap: 'anywhere' }}>
                {kontakt.email}
              </a>
            )}
          </div>
        )}
        {v.anfrageStatus && <AnfrageVerteilen v={v} d={d} ich={ich} geaendert={geaendert} />}
      </div>
      {gemeinde && (ich.istTechnik || ich.istLeitung) && <MailVerlauf v={v} d={d} ich={ich} meldung={geaendert} />}
    </>
  )
}

/** Anfrage aus dem Gast-Zugang: Die Leitung verteilt sie an Technik, Helfende oder beides – oder lehnt ab (05.12.2026) */
function AnfrageVerteilen({ v, d, ich, geaendert }: { v: Veranstaltung; d: Daten; ich: IchKurz; geaendert: (text: string) => Promise<void> }) {
  const [technik, setTechnik] = useState(v.wunschTechnik)
  const [helfen, setHelfen] = useState(!!v.wunschHelfende)
  const [anzahl, setAnzahl] = useState(String(v.wunschHelfende ?? 2))
  const [ablehnen, setAblehnen] = useState(false)
  const [grund, setGrund] = useState('')
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const wunsch = [v.wunschTechnik ? 'Technik' : '', v.wunschHelfende ? `${v.wunschHelfende} Helfende` : ''].filter(Boolean).join(' + ') || 'nichts angekreuzt'

  if (v.anfrageStatus === 'verteilt')
    return (
      <p className="meta" style={{ display: 'block', margin: '8px 0 0' }}>
        Verteilt an {[d.technik.has(v.id) ? 'die Technik' : '', v.helfendeGesucht ? `alle (${v.helfendeGesucht} Helfende gesucht)` : ''].filter(Boolean).join(' und ') || '–'}.
      </p>
    )
  if (v.anfrageStatus === 'abgelehnt')
    return (
      <p className="meta" style={{ display: 'block', margin: '8px 0 0' }}>
        <b>Abgelehnt</b>
        {v.anfrageAblehnung ? `: ${v.anfrageAblehnung}` : ''}
      </p>
    )
  if (!ich.istLeitung)
    return (
      <p className="meta" style={{ display: 'block', margin: '8px 0 0' }}>
        Noch nicht verteilt – die Leitung entscheidet, wer sich kümmert.
      </p>
    )

  const verteilen = async () => {
    const n = helfen ? Number(anzahl) : null
    if (!technik && !helfen) return setFehler('Wähle Technik, Helfende oder beides.')
    if (helfen && (!Number.isInteger(n) || n! < 1 || n! > 100)) return setFehler('Bitte zwischen 1 und 100 Helfende angeben.')
    setLaeuft(true)
    setFehler('')
    const { error } = await supabase.rpc('anfrage_verteilen', { p_veranstaltung: v.id, p_technik: technik, p_helfende: n })
    setLaeuft(false)
    if (error) return setFehler(fehlerText(error))
    await geaendert(
      `Verteilt. ${technik ? 'Alle aus der Technik bekommen eine Nachricht. ' : ''}${helfen ? 'Die Helfenden-Suche sehen jetzt alle. ' : ''}Du bist bei der JuKi Ansprechperson der Anfrage.`,
    )
  }
  const absagen = async (e: FormEvent) => {
    e.preventDefault()
    if (!grund.trim()) return setFehler('Bitte kurz begründen. Die Gemeinde bekommt die Begründung.')
    setLaeuft(true)
    setFehler('')
    const { error } = await supabase.rpc('anfrage_ablehnen', { p_veranstaltung: v.id, p_grund: grund.trim() })
    setLaeuft(false)
    if (error) return setFehler(fehlerText(error))
    await geaendert('Abgelehnt. Die Gemeinde bekommt Bescheid (App und Mail, falls hinterlegt).')
  }

  if (ablehnen)
    return (
      <form className="form" style={{ padding: '10px 0 0' }} onSubmit={absagen}>
        <label>
          Warum geht es nicht?
          <textarea rows={3} value={grund} maxLength={1000} onChange={(e) => setGrund(e.target.value)} placeholder="z. B. An dem Tag ist die Technik schon verplant." />
        </label>
        {fehler && (
          <p className="fehler" role="alert">
            {fehler}
          </p>
        )}
        <button className="btn no" disabled={laeuft}>
          Ablehnen und Gemeinde informieren
        </button>
        <button type="button" className="btn ghost" onClick={() => setAblehnen(false)}>
          Zurück
        </button>
      </form>
    )

  return (
    <div className="form" style={{ padding: '10px 0 0' }}>
      <p className="meta" style={{ display: 'block', margin: 0 }}>
        <b>Noch nicht verteilt.</b> Wunsch der Gemeinde: {wunsch}. Wer soll sich kümmern?
      </p>
      <label className="cb">
        <input type="checkbox" checked={technik} onChange={(e) => setTechnik(e.target.checked)} /> An die Technik
      </label>
      <label className="cb">
        <input type="checkbox" checked={helfen} onChange={(e) => setHelfen(e.target.checked)} /> Helfende suchen
        {helfen && (
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={100}
            value={anzahl}
            onChange={(e) => setAnzahl(e.target.value)}
            aria-label="Wie viele Helfende?"
            style={{ width: 80, height: 40 }}
          />
        )}
      </label>
      <p className="meta" style={{ display: 'block', margin: 0 }}>
        Technik: nur die Technik sieht die Anfrage und bekommt eine Nachricht. Helfende: alle Mitglieder sehen die Suche.
      </p>
      {fehler && (
        <p className="fehler" role="alert">
          {fehler}
        </p>
      )}
      <div className="act2" style={{ margin: 0 }}>
        <button className="btn" disabled={laeuft} onClick={() => void verteilen()}>
          Verteilen
        </button>
        <button className="btn no" disabled={laeuft} onClick={() => setAblehnen(true)}>
          Ablehnen
        </button>
      </div>
    </div>
  )
}


export function TechnikReiter({
  v,
  d,
  ich,
  geaendert,
}: {
  v: Veranstaltung
  d: Daten
  ich: IchKurz
  geaendert: (text: string) => Promise<void>
}) {
  const t = d.technik.get(v.id)
  const [text, setText] = useState('')
  const [grund, setGrund] = useState<string | null>(null)
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const vorOrt = d.vorOrt.filter((o) => o.veranstaltungId === v.id).map((o) => o.personId)
  const technik = ich.istTechnik
  const vorbei = tageBis(v.datum) < 0
  // Alle aktiven Techniker (zum Einteilen, 17.12.2026)
  const techniker = [...d.personen.values()].filter((p) => p.istTechnik && !p.entfernt)

  // Mail an die Ansprechperson – oder an die Gemeinde, von der die Anfrage kommt (der Server prüft, ob sie eine Adresse hat)
  const kontaktMail = !!d.ansprechpersonen.get(v.id)?.email || !!t?.angefragtVonGemeinde
  // mail = true: Nach der Änderung bekommt die Ansprechperson automatisch eine Mail (Angenommen/Geplant/Abgelehnt)
  const los = async (aktion: () => PromiseLike<{ error: { code?: string; message?: string } | null }>, ok: string, mail = false) => {
    setLaeuft(true)
    setFehler('')
    const { error } = await aktion()
    if (error) {
      setLaeuft(false)
      return setFehler(fehlerText(error))
    }
    const m = mail && kontaktMail ? await mailSchicken({ aktion: 'status', veranstaltung_id: v.id }) : null
    setLaeuft(false)
    setGrund(null)
    await geaendert(mitMail(ok, m))
  }
  const anfrage = (werte: Record<string, unknown>) => supabase.from('technik_anfragen').update(werte).eq('veranstaltung_id', v.id)

  // Noch keine Anfrage
  if (!t) {
    if (technik)
      return (
        <div className="card note">
          <b>Noch keine Technik-Anfrage</b>
          <p className="meta" style={{ display: 'block' }}>
            Als Technik kannst du die Veranstaltung direkt übernehmen und planen.
          </p>
          {fehler && <p className="fehler" role="alert">{fehler}</p>}
          <button
            className="btn wide"
            disabled={laeuft}
            onClick={() =>
              void los(
                () =>
                  supabase.from('technik_anfragen').insert({
                    veranstaltung_id: v.id,
                    beschreibung: 'Von der Technik direkt übernommen.',
                    status: 'angenommen',
                    zustaendig_id: ich.id,
                  }),
                'Übernommen. Du kümmerst dich um die Technik.',
              )
            }
          >
            Selbst übernehmen
          </button>
        </div>
      )
    if (!darfAnfragen(v, d, ich) || vorbei) return <div className="card empty">Für diese Veranstaltung ist keine Technik angefragt.</div>
    return (
      <>
        <p className="meta hinweis-text" style={{ marginTop: 0 }}>
          Beschreibt einfach, was ihr braucht. Die Technik klärt die Details mit euch und plant den Rest.
        </p>
        <form
          className="card form"
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            if (!text.trim()) return setFehler('Beschreib kurz, was ihr braucht.')
            void los(
              () => supabase.from('technik_anfragen').insert({ veranstaltung_id: v.id, beschreibung: text.trim() }),
              'Gesendet. Die Technik sieht die Anfrage jetzt.',
            )
          }}
        >
          <label>
            Was braucht ihr?
            <textarea rows={3} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} placeholder="z. B. Licht für die Bühne und Mikros für 2 Leute" />
          </label>
          {fehler && <p className="fehler" role="alert">{fehler}</p>}
          <button className="btn" disabled={laeuft}>
            An die Technik senden
          </button>
        </form>
      </>
    )
  }

  const [farbe, label] = TECHNIK_STATUS[t.status]
  const ichVorOrt = vorOrt.includes(ich.id)
  const karte = (
    <div className="card note">
      <div className="tbar">
        <b>Technik-Anfrage</b>
        <span className={`chip ${farbe}`}>{label.replace('Technik ', '')}</span>
      </div>
      <Stufen status={t.status} />
      <p style={{ whiteSpace: 'pre-wrap' }}>{t.beschreibung}</p>
      <div className="meta">
        <span>angefragt von {vonText(d, t, ich)}</span>
        {t.zustaendigId && <span>{t.zustaendigId === ich.id ? 'Du kümmerst dich' : `${personName(d, t.zustaendigId)} kümmert sich`}</span>}
      </div>
      {t.status === 'abgelehnt' && t.ablehnungsgrund && (
        <p>
          <b>Begründung:</b> {t.ablehnungsgrund}
        </p>
      )}
    </div>
  )
  const vorOrtKarte = (t.status === 'angenommen' || t.status === 'geplant') && (
    <div className="card row" style={{ marginBottom: 12 }}>
      <div className="grow">
        <span className="t">Techniker vor Ort</span>
        <div className="meta">
          {vorOrt.length ? (
            <>
              <span className="avs">
                {vorOrt.map((p) => (
                  <Avatar key={p} id={p} name={personName(d, p)} />
                ))}
              </span>
              <span>{vorOrt.map((p) => (p === ich.id ? 'du' : personName(d, p))).join(', ')}</span>
            </>
          ) : (
            <span className="chip red">Noch niemand, mindestens 1 nötig</span>
          )}
        </div>
      </div>
      {technik && !vorbei && (
        <button
          className={`btn sm${ichVorOrt ? ' ghost' : ''}`}
          disabled={laeuft}
          onClick={() =>
            void los(
              () =>
                ichVorOrt
                  ? supabase.from('technik_vor_ort').delete().eq('veranstaltung_id', v.id).eq('person_id', ich.id)
                  : supabase.from('technik_vor_ort').insert({ veranstaltung_id: v.id }),
              ichVorOrt
                ? vorOrt.length === 1
                  ? 'Ausgetragen. Jetzt ist niemand mehr vor Ort, alle Techniker sehen einen Hinweis.'
                  : 'Ausgetragen.'
                : 'Eingetragen. Der Einsatz steht jetzt unter Heute.',
            )
          }
        >
          {ichVorOrt ? 'Austragen' : 'Ich bin dabei'}
        </button>
      )}
    </div>
  )

  // Technik teilt andere Techniker vor Ort ein oder trägt sie aus (17.12.2026); die Person bekommt eine Nachricht
  const andereVorOrt = vorOrt.filter((p) => p !== ich.id)
  const vorOrtEinteilen = technik && !vorbei && (t.status === 'angenommen' || t.status === 'geplant') && (
    <div className="card" style={{ marginBottom: 12 }}>
      {andereVorOrt.map((p) => (
        <div key={p} className="row" style={{ padding: '4px 0' }}>
          <span className="grow">{personName(d, p)}</span>
          <button
            className="btn sm ghost"
            disabled={laeuft}
            onClick={() =>
              void los(
                () => supabase.from('technik_vor_ort').delete().eq('veranstaltung_id', v.id).eq('person_id', p),
                vorOrt.length === 1 ? `${personName(d, p)} ausgetragen. Jetzt ist niemand mehr vor Ort.` : `${personName(d, p)} ausgetragen.`,
              )
            }
          >
            Austragen
          </button>
        </div>
      ))}
      <TechnikerWahl
        label="Techniker vor Ort eintragen"
        leute={techniker.filter((p) => p.id !== ich.id && !vorOrt.includes(p.id))}
        knopf={(name) => `${name} eintragen`}
        laeuft={laeuft}
        waehlen={(p) =>
          void los(
            () => supabase.from('technik_vor_ort').insert({ veranstaltung_id: v.id, person_id: p }),
            `${personName(d, p)} ist vor Ort eingetragen und bekommt eine Nachricht.`,
          )
        }
      />
    </div>
  )

  // Ansicht für alle ohne Technik-Rolle: nur Stand, Zuständige:r und wer vor Ort ist
  if (!technik) {
    const info = {
      angefragt: 'Die Technik schaut sich die Anfrage an. Sobald jemand sie annimmt, steht hier, wer sich kümmert.',
      angenommen: `${t.zustaendigId ? personName(d, t.zustaendigId) : 'Die Technik'} meldet sich, um genau zu klären, was gebraucht wird.`,
      geplant: 'Alles geplant. Die Technik bringt mit, was ihr braucht.',
      abgelehnt: '',
    }[t.status]
    return (
      <>
        {karte}
        {vorOrtKarte}
        {info && <p className="meta hinweis-text">{info}</p>}
        {/* Seit Paket 2: Geräte, Packliste und Mails nur für die Technik – auch nicht für die Leitung */}
      </>
    )
  }

  return (
    <>
      {karte}
      {t.status === 'angefragt' && grund === null && (
        <>
          <div className="act2">
            <button className="btn" disabled={laeuft} onClick={() => void los(() => anfrage({ status: 'angenommen', zustaendig_id: ich.id }), `Angenommen. Du kümmerst dich und klärst die Details mit ${vonText(d, t, ich)}.`, true)}>
              Annehmen
            </button>
            <button className="btn no" disabled={laeuft} onClick={() => setGrund('')}>
              Ablehnen
            </button>
          </div>
          <p className="meta hinweis-text">Annehmen heißt: Du kümmerst dich und klärst die Details. Danach planst du die Technik.</p>
          <div className="card" style={{ marginBottom: 12 }}>
            <TechnikerWahl
              label="Oder jemand anderem geben"
              leute={techniker.filter((p) => p.id !== ich.id)}
              knopf={(name) => `An ${name} geben`}
              laeuft={laeuft}
              waehlen={(p) =>
                void los(
                  () => anfrage({ status: 'angenommen', zustaendig_id: p }),
                  `Angenommen. ${personName(d, p)} kümmert sich und bekommt eine Nachricht.`,
                  true,
                )
              }
            />
          </div>
        </>
      )}
      {grund !== null && (
        <form
          className="card form"
          onSubmit={(e) => {
            e.preventDefault()
            if (!grund.trim()) return setFehler('Bitte eine kurze Begründung angeben.')
            void los(() => anfrage({ status: 'abgelehnt', ablehnungsgrund: grund.trim(), zustaendig_id: ich.id }), 'Abgelehnt. Die Begründung steht in der Anfrage.', true)
          }}
        >
          <label>
            Warum klappt es nicht?
            <textarea rows={3} value={grund} maxLength={1000} onChange={(e) => setGrund(e.target.value)} placeholder="z. B. An dem Tag ist unsere Technik schon komplett im Einsatz." />
          </label>
          {fehler && <p className="fehler" role="alert">{fehler}</p>}
          <div className="act2">
            <button className="btn no" disabled={laeuft}>
              Ablehnen
            </button>
            <button type="button" className="btn ghost" onClick={() => setGrund(null)}>
              Abbrechen
            </button>
          </div>
        </form>
      )}
      {vorOrtKarte}
      {vorOrtEinteilen}
      {(t.status === 'angenommen' || t.status === 'geplant') && !vorbei && grund === null && (
        <div className="card" style={{ marginBottom: 12 }}>
          <TechnikerWahl
            label="Zuständig ändern (kümmert sich um das Ganze)"
            leute={techniker.filter((p) => p.id !== t.zustaendigId)}
            knopf={(name) => `An ${name} geben`}
            laeuft={laeuft}
            waehlen={(p) =>
              void los(
                () => anfrage({ zustaendig_id: p }),
                p === ich.id ? 'Du kümmerst dich jetzt um die Technik.' : `${personName(d, p)} kümmert sich jetzt und bekommt eine Nachricht.`,
              )
            }
          />
        </div>
      )}
      {/* Schon bei „angefragt“ vormerken: zählt als belegt, wird bei Ablehnung wieder frei */}
      {t.status !== 'abgelehnt' && grund === null && <GeraeteTeil v={v} d={d} ich={ich} geaendert={geaendert} />}
      {t.status === 'angenommen' && (
        <>
          <button className="btn wide" disabled={laeuft || !vorOrt.length} onClick={() => void los(() => anfrage({ status: 'geplant' }), 'Geplant. Alle Beteiligten sehen: Die Technik steht.', true)}>
            Als geplant markieren
          </button>
          {!vorOrt.length && <p className="meta hinweis-text">Geht erst, wenn mindestens ein Techniker vor Ort eingetragen ist.</p>}
          {t.zustaendigId === ich.id && (
            <button className="btn ghost wide" disabled={laeuft} onClick={() => void los(() => anfrage({ status: 'angefragt', zustaendig_id: null }), 'Abgegeben. Die Anfrage ist wieder offen für alle Techniker.')}>
              Zuständigkeit abgeben
            </button>
          )}
        </>
      )}
      {t.status === 'geplant' && !vorbei && (
        <button className="btn ghost wide" disabled={laeuft} onClick={() => void los(() => anfrage({ status: 'angenommen' }), 'Wieder auf „angenommen“ gesetzt.')}>
          Doch noch nicht fertig geplant
        </button>
      )}
      {t.status === 'abgelehnt' && !vorbei && (
        <button className="btn ghost wide" disabled={laeuft} onClick={() => void los(() => anfrage({ status: 'angefragt', ablehnungsgrund: null, zustaendig_id: null }), 'Wieder geöffnet. Die Anfrage ist offen für alle Techniker.')}>
          Wieder öffnen
        </button>
      )}
      {fehler && grund === null && <p className="fehler" role="alert">{fehler}</p>}
      {/* Bei Anfragen von Gemeinden stehen die Nachrichten direkt unter der Anfrage (auch für die Leitung) */}
      {!anfrageGemeinde(v, d) && <MailVerlauf v={v} d={d} ich={ich} meldung={geaendert} />}
    </>
  )
}

/** Auswahl „Techniker wählen“ + Knopf (17.12.2026) */
function TechnikerWahl({
  label,
  leute,
  knopf,
  laeuft,
  waehlen,
}: {
  label: string
  leute: { id: string; name: string }[]
  knopf: (name: string) => string
  laeuft: boolean
  waehlen: (id: string) => void
}) {
  const [wahl, setWahl] = useState('')
  const gewaehlt = leute.find((p) => p.id === wahl)
  if (!leute.length) return null
  return (
    <div className="form" style={{ padding: 0 }}>
      <label>
        {label}
        <select value={wahl} disabled={laeuft} onChange={(e) => setWahl(e.target.value)}>
          <option value="">Techniker wählen</option>
          {leute.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      {gewaehlt && (
        <button
          className="btn"
          disabled={laeuft}
          onClick={() => {
            setWahl('')
            waehlen(gewaehlt.id)
          }}
        >
          {knopf(gewaehlt.name)}
        </button>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Hinweise für „Heute“
// ---------------------------------------------------------------------------

export type TechnikHinweis = { key: string; farbe: string; titel: string; text: string; veranstaltungId: string }

export function technikHinweise(d: Daten, ich: IchKurz): TechnikHinweis[] {
  const raus: TechnikHinweis[] = []
  const h = heute()
  for (const v of d.veranstaltungen.filter((x) => x.datum >= h)) {
    const t = d.technik.get(v.id)
    if (!t) continue
    const vorOrt = d.vorOrt.some((o) => o.veranstaltungId === v.id)
    if (ich.istTechnik) {
      if (t.status === 'angefragt') raus.push({ key: `neu-${v.id}`, farbe: 'acc', titel: 'Neue Technik-Anfrage', text: `${v.titel} · ${datumKurz(v.datum)}`, veranstaltungId: v.id })
      if ((t.status === 'angenommen' || t.status === 'geplant') && !vorOrt) {
        const dringend = tageBis(v.datum) <= 7
        raus.push({
          key: `vorort-${v.id}`,
          farbe: dringend ? 'red' : 'org',
          titel: dringend ? 'Dringend: kein Techniker vor Ort' : 'Noch kein Techniker vor Ort eingetragen',
          text: `${v.titel} · ${datumKurz(v.datum)}`,
          veranstaltungId: v.id,
        })
      }
      if (t.status === 'angenommen' && t.zustaendigId === ich.id)
        raus.push({ key: `klaeren-${v.id}`, farbe: 'org', titel: 'Details klären und fertig planen', text: `${v.titel} · angefragt von ${vonText(d, t, ich)}`, veranstaltungId: v.id })
    } else if (t.angefragtVon === ich.id) {
      const titel = {
        angefragt: 'Deine Technik-Anfrage liegt bei der Technik',
        angenommen: `${t.zustaendigId ? personName(d, t.zustaendigId) : 'Die Technik'} hat deine Technik-Anfrage angenommen`,
        geplant: 'Technik für deine Anfrage ist geplant',
        abgelehnt: 'Deine Technik-Anfrage wurde abgelehnt',
      }[t.status]
      raus.push({ key: `meine-${v.id}`, farbe: TECHNIK_STATUS[t.status][0], titel, text: v.titel, veranstaltungId: v.id })
    }
  }
  return raus
}

// ---------------------------------------------------------------------------
// Anfrage eintragen (von außen: WhatsApp, Mail, Gespräch)
// ---------------------------------------------------------------------------

export function AnfrageSheet({ offen, vorschlagDatum, schliessen }: { offen: boolean; vorschlagDatum?: string | null; schliessen: () => void }) {
  const navigate = useNavigate()
  const eigenerName = useAnmeldung().ich?.name ?? ''
  const [f, setF] = useState({ titel: '', von: '', datum: '', beginn: '', daAb: '', daBis: '', ort: '', was: '', name: '', handy: '', email: '', technik: true, helfende: false, anzahl: '3', gemeinde: '' })
  const [gemeinden, setGemeinden] = useState<{ id: string; name: string }[]>([])
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const setze = (k: keyof typeof f) => (e: { target: { value: string; checked?: boolean; type?: string } }) =>
    setF({ ...f, [k]: e.target.type === 'checkbox' ? !!e.target.checked : e.target.value })

  useEffect(() => {
    if (!offen) return
    // „Von wem?“ mit dem eigenen Namen vorausfüllen (Owner, 04.12.); bei Gemeinde aus der Liste deren Name
    setF({ titel: '', von: eigenerName, datum: vorschlagDatum ?? plusTage(heute(), 21), beginn: '', daAb: '', daBis: '', ort: '', was: '', name: '', handy: '', email: '', technik: true, helfende: false, anzahl: '3', gemeinde: '' })
    setFehler('')
    // Gemeinden zur Auswahl (gesperrte nicht)
    void supabase
      .from('gemeinden')
      .select('id, name')
      .eq('gesperrt', false)
      .order('name')
      .then(({ data }) => setGemeinden(data ?? []))
  }, [offen, vorschlagDatum])

  const absenden = async (e: FormEvent) => {
    e.preventDefault()
    if (!f.von.trim() || !f.datum || !f.was.trim()) return setFehler('Bitte ausfüllen: von wem, wann und was gebraucht wird.')
    if (f.daBis && f.daAb && f.daBis <= f.daAb) return setFehler('„Fertig ca.“ muss nach „Da ab“ liegen.')
    if (!f.technik && !f.helfende) return setFehler('Wähle Technik, Helfende oder beides.')
    const anzahl = Math.max(1, Math.min(100, parseInt(f.anzahl) || 1))
    setLaeuft(true)
    const { data, error } = await supabase.rpc('anfrage_eintragen', {
      p_titel: f.titel,
      p_von: f.von,
      p_datum: f.datum,
      p_ort: f.ort,
      p_was: f.was,
      p_technik: f.technik,
      p_helfende: f.helfende ? anzahl : null,
      p_kontakt_name: f.name,
      p_kontakt_handy: f.handy,
      p_beginn: f.beginn || null,
      p_da_ab: f.daAb || null,
      p_da_bis: f.daBis || null,
      p_kontakt_email: f.email,
      p_gemeinde: f.gemeinde || null,
    })
    setLaeuft(false)
    if (error || !data) return setFehler(fehlerText(error))
    schliessen()
    navigate(`/veranstaltungen/${String(data)}`, {
      state: {
        reiter: f.technik && !f.helfende ? 'technik' : 'aufgaben',
        meldung: f.helfende
          ? `Weitergeleitet. Alle sehen die Anfrage, bis ${anzahl} ${anzahl === 1 ? 'Person' : 'Leute'} dabei sind.`
          : `An die Technik weitergeleitet. Nur die Technik${f.gemeinde ? ', die Gemeinde' : ''} und du sehen die Anfrage.`,
      },
    })
  }

  return (
    <Sheet titel="Anfrage" offen={offen} schliessen={schliessen}>
      <p className="meta" style={{ display: 'block' }}>
        Für eigene Technik- oder Helfenden-Wünsche und für alles, was per WhatsApp, Mail oder im Gespräch von außen reinkommt.
      </p>
      <form className="form" style={{ padding: '8px 0 0' }} onSubmit={absenden} noValidate>
        {gemeinden.length > 0 && (
          <label>
            Gemeinde
            <select
              value={f.gemeinde}
              onChange={(e) => {
                const g = gemeinden.find((x) => x.id === e.target.value)
                const alt = gemeinden.find((x) => x.id === f.gemeinde)
                // „Von wem?“ mit dem Namen vorausfüllen, solange dort nichts Eigenes steht
                const vorbelegt = !f.von.trim() || f.von === alt?.name || f.von === eigenerName
                const von = g && vorbelegt ? g.name : !g && f.von === alt?.name ? eigenerName : f.von
                setF({ ...f, gemeinde: e.target.value, von })
              }}
            >
              <option value="">Keine aus der Liste</option>
              {gemeinden.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {f.gemeinde && (
          <p className="meta" style={{ display: 'block', margin: 0 }}>
            Die Gemeinde wird zur Anfrage eingeladen und sieht im Gast-Zugang, wie weit die Technik ist.
          </p>
        )}
        <label>
          Von wem?
          <input value={f.von} onChange={setze('von')} placeholder="z. B. Gemeinde Ost, per WhatsApp an Lena" maxLength={200} />
        </label>
        <label>
          Name der Veranstaltung (wenn bekannt)
          <input value={f.titel} onChange={setze('titel')} placeholder="z. B. Seniorenadvent Gemeinde Ost" maxLength={120} />
        </label>
        <div className="two">
          <label>
            Datum
            <input type="date" value={f.datum} onChange={setze('datum')} />
          </label>
          <label>
            Ort
            <input value={f.ort} onChange={setze('ort')} placeholder="z. B. Gemeindehaus" maxLength={120} />
          </label>
        </div>
        <div className="two">
          <label>
            Beginn (freiwillig)
            <input type="time" value={f.beginn} onChange={setze('beginn')} />
          </label>
          <label>
            JuKi-Team da ab (freiwillig)
            <input type="time" value={f.daAb} onChange={setze('daAb')} />
          </label>
        </div>
        <label>
          JuKi-Team fertig ca. (freiwillig)
          <input type="time" value={f.daBis} onChange={setze('daBis')} />
        </label>
        <p className="meta" style={{ display: 'block', margin: 0 }}>
          „Da ab“ = wann Technik oder Helfende vor Ort sein sollen, z. B. zum Aufbau. Die Zeiten landen im Zeitplan. Noch nicht bekannt? Einfach leer lassen und später im Zeitplan ergänzen.
        </p>
        <label>
          Was wird gebraucht?
          <textarea rows={3} value={f.was} onChange={setze('was')} maxLength={2000} placeholder="z. B. Licht und Ton für ein Konzert in der Kirche" />
        </label>
        <b style={{ fontSize: 14, marginTop: 4 }}>Ansprechperson (wenn bekannt)</b>
        <div className="two">
          <label>
            Name
            <input value={f.name} onChange={setze('name')} placeholder="z. B. Frau Berger" maxLength={100} autoComplete="off" />
          </label>
          <label>
            Handy
            <input type="tel" value={f.handy} onChange={setze('handy')} placeholder="0170 …" maxLength={40} autoComplete="off" />
          </label>
        </div>
        <label>
          E-Mail
          <input type="email" inputMode="email" autoCapitalize="off" value={f.email} onChange={setze('email')} placeholder="name@gemeinde.de" autoComplete="off" />
        </label>
        <p className="meta" style={{ display: 'block', margin: 0 }}>
          Die Kontaktdaten sehen nur die Technik, die Leitung und du. Sie werden 1 Jahr nach der Veranstaltung automatisch gelöscht.
        </p>
        <label className="cb">
          <input type="checkbox" checked={f.technik} onChange={setze('technik')} /> Technik wird gebraucht (geht an die Technik)
        </label>
        <label className="cb">
          <input type="checkbox" checked={f.helfende} onChange={setze('helfende')} /> Helfende werden gesucht
        </label>
        {f.helfende && (
          <>
            <label>
              Wie viele Personen?
              <input type="number" min={1} max={100} inputMode="numeric" value={f.anzahl} onChange={setze('anzahl')} />
            </label>
            <p className="meta" style={{ display: 'block', margin: 0 }}>
              Die Anfrage ist für alle sichtbar, bis genug Leute dabei sind. Danach sehen sie nur noch die Eingetragenen.
            </p>
          </>
        )}
        {fehler && <p className="fehler" role="alert">{fehler}</p>}
        <button className="btn" disabled={laeuft}>
          {laeuft ? 'Wird eingetragen …' : 'Weiterleiten'}
        </button>
        <button type="button" className="btn ghost" onClick={schliessen}>
          Abbrechen
        </button>
      </form>
    </Sheet>
  )
}

// ---------------------------------------------------------------------------
// Ansprechperson ändern
// ---------------------------------------------------------------------------

export function KontaktSheet({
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
  const alt = d.ansprechpersonen.get(v.id)
  const [name, setName] = useState('')
  const [handy, setHandy] = useState('')
  const [email, setEmail] = useState('')
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)

  useEffect(() => {
    if (!offen) return
    setName(alt?.name ?? '')
    setHandy(alt?.handy ?? '')
    setEmail(alt?.email ?? '')
    setFehler('')
  }, [offen]) // eslint-disable-line react-hooks/exhaustive-deps

  const speichern = async (e: FormEvent) => {
    e.preventDefault()
    const werte = { name: name.trim() || null, handy: handy.trim() || null, email: email.trim() || null }
    if (werte.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(werte.email)) return setFehler('Die E-Mail-Adresse sieht nicht richtig aus.')
    setLaeuft(true)
    const leer = !werte.name && !werte.handy && !werte.email
    const { error } = leer
      ? await supabase.from('ansprechpersonen').delete().eq('veranstaltung_id', v.id)
      : alt
        ? await supabase.from('ansprechpersonen').update(werte).eq('veranstaltung_id', v.id)
        : await supabase.from('ansprechpersonen').insert({ veranstaltung_id: v.id, ...werte })
    setLaeuft(false)
    if (error) return setFehler(fehlerText(error))
    await fertig(leer ? 'Kontaktdaten gelöscht.' : 'Gespeichert.')
  }

  return (
    <Sheet titel="Ansprechperson" offen={offen} schliessen={schliessen}>
      <p className="meta" style={{ display: 'block' }}>
        Sehen nur die Technik, die Leitung, wer die Anfrage eingetragen hat und die Veranstaltungsleitung. Alles leer lassen löscht die
        Kontaktdaten. 1 Jahr nach der Veranstaltung werden sie automatisch gelöscht.
      </p>
      <form className="form" style={{ padding: '8px 0 0' }} onSubmit={speichern} noValidate>
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} autoComplete="off" />
        </label>
        <div className="two">
          <label>
            Handy
            <input type="tel" value={handy} onChange={(e) => setHandy(e.target.value)} maxLength={40} autoComplete="off" />
          </label>
          <label>
            E-Mail
            <input type="email" inputMode="email" autoCapitalize="off" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
          </label>
        </div>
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
