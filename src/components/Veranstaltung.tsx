// Bausteine für Veranstaltungen und Aufgaben (Liste, Detail, Heute)
import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Avatar, Sheet } from './Bausteine'
import { KalenderKnopf } from './Kalender'
import { Icon } from './Icon'
import { supabase } from '../lib/supabase'
import {
  SICHTBARKEIT,
  TECHNIK_STATUS,
  darfVerwalten,
  datumKurz,
  faelligFarbe,
  faelligText,
  fehlerText,
  heute,
  tagUndMonat,
  type Aufgabe,
  type Daten,
  type IchKurz,
  type Veranstaltung,
} from '../lib/daten'

export const personName = (d: Daten, id: string | null) => (id ? (d.personen.get(id)?.name ?? 'Unbekannt') : '')
export const zustaendigName = (d: Daten, a: Aufgabe) =>
  a.personId ? personName(d, a.personId) : a.gemeindeId ? (d.gemeinden.get(a.gemeindeId) ?? 'Gemeinde') : ''

/** Karte in der Veranstaltungsliste */
export function VeranstaltungKarte({ v, d, reiter }: { v: Veranstaltung; d: Daten; reiter?: string }) {
  const auf = d.aufgaben.filter((a) => a.veranstaltungId === v.id)
  const fertig = auf.filter((a) => a.erledigtAm).length
  const prozent = auf.length ? Math.round((fertig / auf.length) * 100) : 0
  const t = tagUndMonat(v.datum)
  const technik = d.technik.get(v.id)
  const helfendAlle = d.helfende.filter((h) => h.veranstaltungId === v.id).length
  const helfend = Math.min(helfendAlle, v.helfendeGesucht ?? helfendAlle)
  const ersatz = helfendAlle - helfend
  const wirkenMit = d.mitwirkende.filter((m) => m.veranstaltungId === v.id).length
  const nr = v.konzeptId ? d.veranstaltungen.filter((x) => x.konzeptId === v.konzeptId && x.datum <= v.datum).length : 0
  const termin = d.termine.find((x) => x.veranstaltungId === v.id && x.datum >= heute())
  return (
    <Link className="card ev" to={`/veranstaltungen/${v.id}`} state={reiter ? { reiter } : undefined}>
      <span className="datum-box">
        <b>{t.tag}</b>
        {t.monat}
      </span>
      <span className="grow">
        <span className="t">{v.titel}</span>
        <span className="meta">
          {v.art === 'anfrage' && <span className="chip">Anfrage</span>}
          {v.anfrageStatus === 'offen' && <span className="chip org">zu verteilen</span>}
          {v.beginn && <span>{v.beginn} Uhr</span>}
          <span>{v.ort}</span>
          {v.leitungId && <span>Leitung: {personName(d, v.leitungId)}</span>}
          {nr > 0 && <span className="chip">{nr}. Aufführung</span>}
          {v.sichtbarkeit !== 'alle' && <span className="chip acc">{SICHTBARKEIT[v.sichtbarkeit]}</span>}
          {technik && <span className={`chip ${TECHNIK_STATUS[technik.status][0]}`}>{TECHNIK_STATUS[technik.status][1]}</span>}
          {v.helfendeGesucht && (
            <span className={`chip ${helfend >= v.helfendeGesucht ? 'grn' : 'acc'}`}>
              {helfend} von {v.helfendeGesucht} Helfenden{ersatz > 0 ? ` + ${ersatz} Ersatz` : ''}
            </span>
          )}
          {wirkenMit > 0 && <span className="chip acc">{wirkenMit} {wirkenMit === 1 ? "wirkt" : "wirken"} mit</span>}
          {termin && (
            <span className="chip">
              {termin.titel} {datumKurz(termin.datum)}
            </span>
          )}
        </span>
        {auf.length > 0 && (
          <>
            <span className="bar">
              <i style={{ width: `${prozent}%` }} />
            </span>
            <span className="meta">
              {fertig} von {auf.length} Aufgaben erledigt
            </span>
          </>
        )}
      </span>
    </Link>
  )
}

// ---------------------------------------------------------------------------
// Aufgaben: übernehmen, abgeben, abhaken
// ---------------------------------------------------------------------------

export type Ergebnis = { ok: boolean; text: string }

async function aufgabeAendern(id: string, werte: Record<string, unknown>, okText: string): Promise<Ergebnis> {
  const { data, error } = await supabase.from('aufgaben').update(werte).eq('id', id).select('id')
  if (error) return { ok: false, text: fehlerText(error) }
  if (!data?.length) return { ok: false, text: 'Das geht hier nicht (mehr). Vielleicht hat jemand anderes schneller übernommen.' }
  return { ok: true, text: okText }
}

export const aufgabeUebernehmen = (a: Aufgabe, ich: IchKurz) =>
  aufgabeAendern(a.id, { person_id: ich.id, gemeinde_id: null }, 'Du bist jetzt zuständig. Danke!')
export const aufgabeAbgeben = (a: Aufgabe) =>
  aufgabeAendern(a.id, { person_id: null, gemeinde_id: null }, 'Abgegeben. Die Aufgabe sucht jetzt wieder jemanden.')
export const aufgabeAbhaken = (a: Aufgabe) =>
  a.erledigtAm
    ? aufgabeAendern(a.id, { erledigt_am: null }, 'Wieder offen.')
    : aufgabeAendern(a.id, { erledigt_am: new Date().toISOString() }, 'Erledigt. Super!')

/** Eine Zeile mit Haken, Titel, Zuständigen und Deadline */
export function AufgabeZeile({
  a,
  d,
  ich,
  oeffnen,
  ausfuehren,
}: {
  a: Aufgabe
  d: Daten
  ich: IchKurz
  oeffnen: (a: Aufgabe) => void
  ausfuehren: (p: Promise<Ergebnis>) => void
}) {
  const v = d.veranstaltungen.find((x) => x.id === a.veranstaltungId)
  // Allgemeine Aufgaben (ohne Veranstaltung) verwaltet die Leitung
  const verwalten = v ? darfVerwalten(v, ich) : !a.veranstaltungId && ich.istLeitung
  const meins = a.personId === ich.id
  const frei = !a.personId && !a.gemeindeId
  const kommentare = d.kommentarAnzahl.get(a.id) ?? 0
  const helfende = d.aufgabeHelfende.get(a.id) ?? []
  const ichHelfe = helfende.includes(ich.id)
  return (
    <div className={`row${a.erledigtAm ? ' done' : ''}`}>
      <button
        className={`chk${a.erledigtAm ? ' on' : ''}`}
        disabled={!(meins || verwalten)}
        aria-label={a.erledigtAm ? `„${a.titel}“ wieder öffnen` : `„${a.titel}“ abhaken`}
        aria-pressed={!!a.erledigtAm}
        onClick={() => ausfuehren(aufgabeAbhaken(a))}
      >
        {a.erledigtAm && <Icon name="check" />}
      </button>
      <button className="tbtn" onClick={() => oeffnen(a)}>
        <span className="t">{a.titel}</span>
        <span className="meta">
          {!frei && <span>{meins ? 'Du' : zustaendigName(d, a)}</span>}
          {ichHelfe ? (
            <span className="chip acc">Du hilfst mit</span>
          ) : (
            helfende.length > 0 && <span>+{helfende.length} {helfende.length === 1 ? 'hilft' : 'helfen'} mit</span>
          )}
          {!a.erledigtAm && <span className={`chip ${faelligFarbe(a.faelligAm)}`}>{faelligText(a.faelligAm)}</span>}
          {kommentare > 0 && (
            <span className="chip">
              {kommentare} {kommentare === 1 ? 'Kommentar' : 'Kommentare'}
            </span>
          )}
        </span>
      </button>
      {frei && !a.erledigtAm ? (
        <button className="btn sm ghost" onClick={() => ausfuehren(aufgabeUebernehmen(a, ich))}>
          Übernehmen
        </button>
      ) : a.personId ? (
        <Avatar id={a.personId} name={meins ? 'Du' : personName(d, a.personId)} />
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Aufgabe im Detail: Zuständig, Deadline, Kommentare
// ---------------------------------------------------------------------------

type Kommentar = { id: string; personId: string | null; gemeindeId: string | null; ehemals: string | null; text: string; erstelltAm: string }

export function AufgabeSheet({
  aufgabe,
  d,
  ich,
  schliessen,
  fertig,
}: {
  aufgabe: Aufgabe | null
  d: Daten
  ich: IchKurz
  schliessen: () => void
  fertig: (text: string) => Promise<void>
}) {
  const [kommentare, setKommentare] = useState<Kommentar[] | null>(null)
  const [text, setText] = useState('')
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const [weiter, setWeiter] = useState('')
  const [loeschen, setLoeschen] = useState(false)
  const [hinweis, setHinweis] = useState('')

  const v = aufgabe ? d.veranstaltungen.find((x) => x.id === aufgabe.veranstaltungId) : undefined
  const allgemein = !!aufgabe && !aufgabe.veranstaltungId
  const verwalten = v ? darfVerwalten(v, ich) : allgemein && ich.istLeitung

  const ladeKommentare = async (id: string) => {
    const { data } = await supabase
      .from('kommentare')
      .select('id, person_id, gemeinde_id, ehemals, text, erstellt_am')
      .eq('aufgabe_id', id)
      .order('erstellt_am')
    setKommentare(
      (data ?? []).map((k) => ({ id: k.id, personId: k.person_id, gemeindeId: k.gemeinde_id, ehemals: k.ehemals, text: k.text, erstelltAm: k.erstellt_am })),
    )
  }

  useEffect(() => {
    setText('')
    setFehler('')
    setLoeschen(false)
    setHinweis('')
    setKommentare(null)
    if (aufgabe) void ladeKommentare(aufgabe.id)
  }, [aufgabe?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!aufgabe || (!v && !allgemein)) return <Sheet titel="Aufgabe" offen={false} schliessen={schliessen}>{null}</Sheet>

  const helfende = d.aufgabeHelfende.get(aufgabe.id) ?? []
  const ichHelfe = helfende.includes(ich.id)
  // „Ich helfe mit“: zusätzlich zur verantwortlichen Person; Erinnerungen bekommt nur sie
  const helfen = async (an: boolean) => {
    setLaeuft(true)
    setFehler('')
    const { error } = an
      ? await supabase.from('aufgabe_helfende').insert({ aufgabe_id: aufgabe.id, person_id: ich.id })
      : await supabase.from('aufgabe_helfende').delete().eq('aufgabe_id', aufgabe.id).eq('person_id', ich.id)
    setLaeuft(false)
    if (error) return setFehler(fehlerText(error))
    await fertig(an ? 'Danke! Du hilfst mit. Die Aufgabe steht jetzt bei „Meine Aufgaben“.' : 'Du hilfst hier nicht mehr mit.')
  }

  // offenLassen: beim Verteilen in der Sitzung bleibt das Fenster offen (Person und Deadline nacheinander ändern)
  const aendern = async (werte: Record<string, unknown>, ok: string, offenLassen = false) => {
    setLaeuft(true)
    setFehler('')
    const r = await aufgabeAendern(aufgabe.id, werte, ok)
    setLaeuft(false)
    if (!r.ok) return setFehler(r.text)
    if (offenLassen) {
      setHinweis(r.text)
      await fertig('')
    } else await fertig(r.text)
  }

  const senden = async (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return setFehler('Schreib zuerst etwas.')
    setLaeuft(true)
    const { error } = await supabase.from('kommentare').insert({ aufgabe_id: aufgabe.id, text: text.trim() })
    setLaeuft(false)
    if (error) return setFehler(fehlerText(error))
    setText('')
    setFehler('')
    await ladeKommentare(aufgabe.id)
    await fertig('')
  }

  const kommentarLoeschen = async (k: Kommentar) => {
    const { error } = await supabase.from('kommentare').delete().eq('id', k.id)
    if (error) return setFehler(fehlerText(error))
    await ladeKommentare(aufgabe.id)
    await fertig('')
  }

  const aufgabeLoeschen = async () => {
    setLaeuft(true)
    const { error } = await supabase.from('aufgaben').delete().eq('id', aufgabe.id)
    setLaeuft(false)
    if (error) return setFehler(fehlerText(error))
    await fertig('Aufgabe gelöscht.')
  }

  const meins = aufgabe.personId === ich.id
  const frei = !aufgabe.personId && !aufgabe.gemeindeId
  const leute = [...d.personen.values()].filter((p) => !p.entfernt || p.id === aufgabe.personId)

  return (
    <Sheet titel={aufgabe.titel} offen schliessen={schliessen}>
      <p className="meta" style={{ display: 'block' }}>
        {v ? `${v.titel} · ${datumKurz(v.datum)}` : 'Allgemeine Aufgabe'}
      </p>
      {aufgabe.beschreibung && <p style={{ whiteSpace: 'pre-wrap' }}>{aufgabe.beschreibung}</p>}
      {!aufgabe.erledigtAm && (
        <KalenderKnopf
          eintrag={{
            uid: `aufgabe-${aufgabe.id}`,
            titel: `Deadline: ${aufgabe.titel}`,
            datum: aufgabe.faelligAm,
            text: [v ? `Für „${v.titel}“ am ${datumKurz(v.datum)}` : '', aufgabe.beschreibung ?? ''].filter(Boolean).join('\n\n') || null,
            pfad: v ? `veranstaltungen/${v.id}` : 'aufgaben',
          }}
        />
      )}

      {verwalten ? (
        <div className="two" style={{ marginTop: 8 }}>
          <label className="form" style={{ padding: 0, fontSize: 14, fontWeight: 600 }}>
            Zuständig
            <select
              value={aufgabe.personId ?? (aufgabe.gemeindeId ? `g:${aufgabe.gemeindeId}` : '')}
              disabled={laeuft}
              onChange={(e) => {
                const w = e.target.value
                if (w.startsWith('g:')) {
                  const g = w.slice(2)
                  if (g !== aufgabe.gemeindeId) void aendern({ person_id: null, gemeinde_id: g }, `${d.gemeinden.get(g) ?? 'Die Gemeinde'} ist zuständig.`, true)
                  return
                }
                const name = w ? personName(d, w) : ''
                void aendern({ person_id: w || null, gemeinde_id: null }, w ? `${name} ist zuständig.` : 'Sucht jetzt wieder jemanden.', true)
              }}
            >
              <option value="">Noch offen</option>
              {[...new Set([...(aufgabe.gemeindeId ? [aufgabe.gemeindeId] : []), ...d.gaeste.filter((g) => !!v && g.veranstaltungId === v.id).map((g) => g.gemeindeId)])].map((g) => (
                <option key={g} value={`g:${g}`}>
                  {d.gemeinden.get(g) ?? 'Gemeinde'} (Gast)
                </option>
              ))}
              {leute.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.id === ich.id ? `${p.name} (du)` : p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="form" style={{ padding: 0, fontSize: 14, fontWeight: 600 }}>
            Deadline
            <input
              type="date"
              defaultValue={aufgabe.faelligAm}
              key={aufgabe.faelligAm}
              disabled={laeuft}
              onChange={(e) => {
                if (e.target.value && e.target.value !== aufgabe.faelligAm) void aendern({ faellig_am: e.target.value }, 'Deadline geändert.', true)
              }}
            />
          </label>
        </div>
      ) : (
        <p className="meta">
          <span>{frei ? 'Sucht noch jemanden' : `Zuständig: ${meins ? 'du' : zustaendigName(d, aufgabe)}`}</span>
          <span className={`chip ${aufgabe.erledigtAm ? 'grn' : faelligFarbe(aufgabe.faelligAm)}`}>
            {aufgabe.erledigtAm ? 'erledigt' : faelligText(aufgabe.faelligAm)}
          </span>
        </p>
      )}

      {helfende.length > 0 && (
        <p className="meta" style={{ display: 'block' }}>
          Helfen mit: {helfende.map((p) => (p === ich.id ? 'du' : personName(d, p))).join(', ')}
        </p>
      )}
      {hinweis && (
        <p className="meta" role="status" style={{ display: 'block', color: 'var(--grn)', fontWeight: 600 }}>
          ✓ {hinweis}
        </p>
      )}
      <div className="act2" style={{ marginTop: 12 }}>
        {frei && !aufgabe.erledigtAm && (
          <button className="btn" disabled={laeuft} onClick={() => void aendern({ person_id: ich.id, gemeinde_id: null }, 'Du bist jetzt zuständig. Danke!')}>
            Übernehmen
          </button>
        )}
        {(meins || verwalten) && (
          <button className="btn ghost" disabled={laeuft} onClick={() => void aendern({ erledigt_am: aufgabe.erledigtAm ? null : new Date().toISOString() }, aufgabe.erledigtAm ? 'Wieder offen.' : 'Erledigt. Super!')}>
            {aufgabe.erledigtAm ? 'Wieder öffnen' : 'Erledigt'}
          </button>
        )}
        {!meins && !aufgabe.erledigtAm && (
          <button className="btn ghost" disabled={laeuft} onClick={() => void helfen(!ichHelfe)}>
            {ichHelfe ? 'Ich helfe nicht mehr mit' : 'Ich helfe mit'}
          </button>
        )}
        {meins && !verwalten && !aufgabe.erledigtAm && (
          <button className="btn ghost" disabled={laeuft} onClick={() => void aendern({ person_id: null }, 'Abgegeben. Die Aufgabe sucht jetzt wieder jemanden.')}>
            Abgeben
          </button>
        )}
      </div>
      {meins && !verwalten && !aufgabe.erledigtAm && (
        <div className="form" style={{ padding: '10px 0 0' }}>
          <label>
            Weitergeben an …
            <select value={weiter} disabled={laeuft} onChange={(e) => setWeiter(e.target.value)}>
              <option value="">Person wählen</option>
              {leute
                .filter((p) => p.id !== ich.id && !p.entfernt)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </label>
          {weiter && (
            <button
              className="btn"
              disabled={laeuft}
              onClick={() => {
                const name = personName(d, weiter)
                setWeiter('')
                void aendern({ person_id: weiter }, `${name} ist jetzt zuständig und bekommt eine Nachricht.`)
              }}
            >
              An {personName(d, weiter)} weitergeben
            </button>
          )}
          <p className="meta" style={{ display: 'block', margin: 0 }}>
            Sprich am besten vorher kurz mit der Person.
          </p>
        </div>
      )}

      <h3 style={{ margin: '20px 4px 8px' }}>Kommentare</h3>
      <div className="card">
        {kommentare === null && <div className="empty">Wird geladen …</div>}
        {kommentare?.length === 0 && <div className="empty">Noch keine Kommentare. Fragen hier stellen statt in WhatsApp.</div>}
        {kommentare?.map((k) => {
          const name = k.personId
            ? personName(d, k.personId)
            : k.gemeindeId
              ? (d.gemeinden.get(k.gemeindeId) ?? 'Gast')
              : k.ehemals === 'gast'
                ? 'Ehemaliger Gast'
                : 'Ehemaliges Mitglied'
          const eigener = k.personId === ich.id
          return (
            <div className="cm" key={k.id}>
              <Avatar id={k.personId ?? k.gemeindeId ?? ''} name={name} />
              <div className="grow">
                <b>{eigener ? 'Du' : name}</b>{' '}
                <span className="meta" style={{ display: 'inline' }}>
                  {datumKurz(k.erstelltAm)}
                </span>
                <p>{k.text}</p>
              </div>
              {(eigener || verwalten) && (
                <button className="btn sm ghost" onClick={() => void kommentarLoeschen(k)} aria-label="Kommentar löschen">
                  ×
                </button>
              )}
            </div>
          )
        })}
      </div>
      <form className="form" style={{ padding: '10px 0 0' }} onSubmit={senden}>
        <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} placeholder="Frage oder Info zur Aufgabe" aria-label="Kommentar" />
        {fehler && <p className="fehler" role="alert">{fehler}</p>}
        <button className="btn" disabled={laeuft}>
          Senden
        </button>
        {verwalten &&
          (loeschen ? (
            <div className="bestaetigen">
              „{aufgabe.titel}“ wirklich löschen? Kommentare gehen mit verloren.
              <div className="act2" style={{ marginTop: 8 }}>
                <button type="button" className="btn no sm" disabled={laeuft} onClick={() => void aufgabeLoeschen()}>
                  Ja, löschen
                </button>
                <button type="button" className="btn ghost sm" onClick={() => setLoeschen(false)}>
                  Abbrechen
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="btn no" onClick={() => setLoeschen(true)}>
              Aufgabe löschen
            </button>
          ))}
        <button type="button" className="btn ghost" onClick={schliessen}>
          Schließen
        </button>
      </form>
    </Sheet>
  )
}
