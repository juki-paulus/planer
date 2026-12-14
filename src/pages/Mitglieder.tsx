import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Kopf } from '../components/Layout'
import { GemeindenVerwaltung } from '../components/Gaeste'
import { Avatar, Sheet, datumKurz, useMeldung } from '../components/Bausteine'
import { supabase } from '../lib/supabase'
import { funktionsFehler, useAnmeldung } from '../lib/anmeldung'

type Person = {
  id: string
  name: string
  email: string | null
  istLeitung: boolean
  istTechnik: boolean
  hauptamtlich: boolean
  eingeladenAm: string
  angemeldetAm: string | null
  offeneAufgaben: number
}

type Rolle = 'mitglied' | 'technik' | 'leitung' | 'beides'
const ROLLEN: [Rolle, string][] = [
  ['mitglied', 'Mitglied'],
  ['technik', 'Technik'],
  ['leitung', 'Leitung'],
  ['beides', 'Leitung & Technik'],
]
const rolleVon = (p: { istLeitung: boolean; istTechnik: boolean }): Rolle =>
  p.istLeitung && p.istTechnik ? 'beides' : p.istLeitung ? 'leitung' : p.istTechnik ? 'technik' : 'mitglied'
const flags = (r: Rolle) => ({ ist_leitung: r === 'leitung' || r === 'beides', ist_technik: r === 'technik' || r === 'beides' })
/** Technik-Rolle vergeben/wegnehmen darf nur, wer Leitung + Technik ist (prüft auch die Datenbank) */
const rollenFuer = (technikVergeben: boolean, istTechnik: boolean) =>
  technikVergeben ? ROLLEN : ROLLEN.filter(([r]) => flags(r).ist_technik === istTechnik)

async function aufruf(aktion: string, daten: Record<string, unknown>): Promise<{ ok: true; meldung: string } | { ok: false; fehler: string }> {
  const { data, error } = await supabase.functions.invoke('leute', { body: { aktion, ...daten } })
  if (error) return { ok: false, fehler: await funktionsFehler(error) }
  return { ok: true, meldung: String((data as { meldung?: string })?.meldung ?? 'Erledigt.') }
}

export function Mitglieder() {
  const { ich, neuLaden } = useAnmeldung()
  const [leute, setLeute] = useState<Person[] | null>(null)
  const [entfernte, setEntfernte] = useState<{ id: string; name: string; email: string | null; entferntAm: string }[]>([])
  const [ladeFehler, setLadeFehler] = useState(false)
  const [sheet, setSheet] = useState(false)
  const [bearbeiten, setBearbeiten] = useState<Person | null>(null)
  const [bestaetigen, setBestaetigen] = useState<{ id: string; art: 'entfernen' | 'zurueckziehen' } | null>(null)
  const [beschaeftigt, setBeschaeftigt] = useState<string | null>(null)
  const [meldung, zeigeMeldung] = useMeldung()

  const laden = useCallback(async () => {
    const [p, s, a, ex] = await Promise.all([
      supabase
        .from('personen')
        .select('id, name, ist_leitung, ist_technik, ist_hauptamtlich, eingeladen_am, personen_emails(email)')
        .is('entfernt_am', null)
        .order('name'),
      supabase.rpc('einladungsstatus'),
      supabase.from('aufgaben').select('person_id').is('erledigt_am', null).not('person_id', 'is', null),
      supabase.from('personen').select('id, name, entfernt_am, personen_emails(email)').not('entfernt_am', 'is', null).order('name'),
    ])
    setEntfernte(
      (ex.data ?? []).map((x) => {
        const m = x.personen_emails as unknown as { email: string } | { email: string }[] | null
        return { id: x.id, name: x.name, email: Array.isArray(m) ? (m[0]?.email ?? null) : (m?.email ?? null), entferntAm: x.entfernt_am as string }
      }),
    )
    if (p.error || s.error) {
      setLadeFehler(true)
      return
    }
    const angemeldet = new Map((s.data as { person_id: string; zuletzt_angemeldet_am: string | null }[]).map((x) => [x.person_id, x.zuletzt_angemeldet_am]))
    const aufgaben = new Map<string, number>()
    for (const x of (a.data ?? []) as { person_id: string }[]) aufgaben.set(x.person_id, (aufgaben.get(x.person_id) ?? 0) + 1)
    setLeute(
      p.data.map((x) => {
        const m = x.personen_emails as unknown as { email: string } | { email: string }[] | null
        return {
          id: x.id,
          name: x.name,
          email: Array.isArray(m) ? (m[0]?.email ?? null) : (m?.email ?? null),
          istLeitung: x.ist_leitung,
          istTechnik: x.ist_technik,
          hauptamtlich: x.ist_hauptamtlich,
          eingeladenAm: x.eingeladen_am,
          angemeldetAm: angemeldet.get(x.id) ?? null,
          offeneAufgaben: aufgaben.get(x.id) ?? 0,
        }
      }),
    )
    setLadeFehler(false)
  }, [])

  useEffect(() => {
    void laden()
  }, [laden])

  const rolleAendern = async (p: Person, r: Rolle) => {
    setBeschaeftigt(p.id)
    const { error } = await supabase.from('personen').update(flags(r)).eq('id', p.id)
    setBeschaeftigt(null)
    if (error) {
      zeigeMeldung(error.code === 'P0001' ? error.message : 'Das hat nicht geklappt. Bitte nochmal versuchen.')
    } else {
      zeigeMeldung(`${p.name} ist jetzt ${ROLLEN.find(([k]) => k === r)?.[1]}.`)
      if (p.id === ich?.id) await neuLaden() // eigene Rolle geändert → Navigation anpassen
    }
    await laden()
  }

  const hauptamtlichSetzen = async (id: string) => {
    const p = (leute ?? []).find((x) => x.id === id)
    setBeschaeftigt('hauptamtlich')
    const { data, error } = await supabase.rpc('hauptamtlich_setzen', { p_person: id || null })
    setBeschaeftigt(null)
    if (error) zeigeMeldung(error.code === 'P0001' ? error.message : 'Das hat nicht geklappt. Bitte nochmal versuchen.')
    else if (!p) zeigeMeldung('Niemand ist mehr als hauptamtlich eingetragen. Neue Veranstaltungen bekommen keine Begleitung.')
    else {
      const n = Number(data ?? 0)
      zeigeMeldung(
        `${p.name} begleitet jetzt alle neuen Veranstaltungen.` +
          (n ? ` Bei ${n} kommenden ${n === 1 ? 'Veranstaltung' : 'Veranstaltungen'} nachgetragen.` : ''),
      )
    }
    await laden()
  }

  const ausfuehren = async (p: Person, aktion: 'erneut_senden' | 'zurueckziehen' | 'entfernen') => {
    setBeschaeftigt(p.id)
    const r = await aufruf(aktion, { person_id: p.id })
    setBeschaeftigt(null)
    setBestaetigen(null)
    zeigeMeldung(r.ok ? r.meldung : r.fehler)
    await laden()
  }

  if (!ich?.istLeitung) {
    return (
      <>
        <Kopf titel="Mitglieder" />
        <main className="main">
          <div className="card empty">Diese Seite ist nur für die Leitung.</div>
        </main>
      </>
    )
  }

  const offen = (leute ?? []).filter((p) => !p.angemeldetAm)
  const dabei = (leute ?? []).filter((p) => p.angemeldetAm)

  const bestaetigung = (p: Person) =>
    bestaetigen?.id === p.id && (
      <div className="bestaetigen">
        <span className="grow">
          {bestaetigen.art === 'entfernen'
            ? `${p.name} wirklich entfernen? Offene Aufgaben werden frei, ${p.name} wird auf allen Geräten abgemeldet.`
            : `Einladung an ${p.name} wirklich zurückziehen?`}
        </span>
        <div className="act2" style={{ marginTop: 8 }}>
          <button className="btn no sm" disabled={beschaeftigt === p.id} onClick={() => void ausfuehren(p, bestaetigen.art)}>
            {bestaetigen.art === 'entfernen' ? 'Ja, entfernen' : 'Ja, zurückziehen'}
          </button>
          <button className="btn ghost sm" onClick={() => setBestaetigen(null)}>
            Abbrechen
          </button>
        </div>
      </div>
    )

  const rollenAuswahl = (p: Person) => (
    <select
      value={rolleVon(p)}
      aria-label={`Rolle von ${p.name}`}
      disabled={beschaeftigt === p.id}
      onChange={(e) => {
        const v = e.target.value
        if (v === 'entfernen' || v === 'zurueckziehen') setBestaetigen({ id: p.id, art: v })
        else void rolleAendern(p, v as Rolle)
      }}
      style={{ width: 'auto' }}
    >
      {rollenFuer(ich.istLeitung && ich.istTechnik, p.istTechnik).map(([k, l]) => (
        <option key={k} value={k}>
          {l}
        </option>
      ))}
      {p.id !== ich.id && <option value={p.angemeldetAm ? 'entfernen' : 'zurueckziehen'}>{p.angemeldetAm ? 'Entfernen …' : 'Einladung zurückziehen …'}</option>}
    </select>
  )

  return (
    <>
      <Kopf titel="Mitglieder" sub={leute ? `${dabei.length} dabei · ${offen.length} ${offen.length === 1 ? 'Einladung' : 'Einladungen'} offen` : 'Wird geladen …'} />
      <main className="main">
        <button className="btn wide" style={{ marginTop: 0 }} onClick={() => setSheet(true)}>
          + Person einladen
        </button>

        {ladeFehler && (
          <div className="card note" role="alert">
            <b>Konnte nicht geladen werden.</b>
            <button className="btn ghost wide" onClick={() => void laden()}>
              Nochmal versuchen
            </button>
          </div>
        )}

        {offen.length > 0 && (
          <>
            <h3>Einladung offen · {offen.length}</h3>
            <div className="card">
              {offen.map((p) => (
                <div className="row wrap" key={p.id}>
                  <Avatar id={p.id} name={p.name} />
                  <div className="grow">
                    <span className="t">{p.name}</span>
                    <div className="meta">
                      <span>eingeladen {datumKurz(p.eingeladenAm)}</span>
                      {p.email && <span style={{ overflowWrap: 'anywhere' }}>{p.email}</span>}
                    </div>
                  </div>
                  <div className="zeile-aktionen">
                    {rollenAuswahl(p)}
                    <button className="btn sm ghost" onClick={() => setBearbeiten(p)} aria-label={`${p.name} bearbeiten`}>
                      Bearbeiten
                    </button>
                    <button className="btn sm ghost" disabled={beschaeftigt === p.id} onClick={() => void ausfuehren(p, 'erneut_senden')}>
                      Erneut senden
                    </button>
                  </div>
                  {bestaetigung(p)}
                </div>
              ))}
            </div>
            <p className="meta" style={{ display: 'block', margin: '8px 4px' }}>
              Hier steht, wer sich noch nie angemeldet hat. Kam keine Mail an? Adresse prüfen und „Erneut senden“.
            </p>
          </>
        )}

        {leute !== null && (
          <>
            <h3>Hauptamtliche Begleitung</h3>
            <div className="card">
              <div className="row wrap">
                <div className="grow">
                  <span className="t">Begleitet jede Veranstaltung</span>
                  <div className="meta" style={{ display: 'block' }}>
                    Wird bei jeder neuen Veranstaltung (außer Anfragen) neben der Leitung eingetragen und bekommt dieselben Hinweise:
                    überfällige Aufgaben und neue Kommentare. Nur Personen mit Leitung-Rolle.
                  </div>
                </div>
                <select
                  aria-label="Hauptamtliche Begleitung"
                  value={leute.find((p) => p.hauptamtlich)?.id ?? ''}
                  disabled={beschaeftigt === 'hauptamtlich'}
                  onChange={(e) => void hauptamtlichSetzen(e.target.value)}
                  style={{ width: 'auto', maxWidth: '100%' }}
                >
                  <option value="">niemand</option>
                  {leute
                    .filter((p) => p.istLeitung)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
              </div>
            </div>
          </>
        )}

        <h3>Dabei · {dabei.length}</h3>
        <div className="card">
          {leute === null && !ladeFehler && <div className="empty">Wird geladen …</div>}
          {leute !== null && !dabei.length && <div className="empty">Noch niemand angemeldet.</div>}
          {dabei.map((p) => (
            <div className="row wrap" key={p.id}>
              <Avatar id={p.id} name={p.name} />
              <div className="grow">
                <span className="t">
                  {p.name}
                  {p.id === ich.id && <span className="meta" style={{ display: 'inline' }}> · du</span>}
                  {p.hauptamtlich && <span className="meta" style={{ display: 'inline' }}> · hauptamtlich</span>}
                </span>
                <div className="meta">
                  <span>
                    {p.offeneAufgaben} offene {p.offeneAufgaben === 1 ? 'Aufgabe' : 'Aufgaben'}
                  </span>
                  {p.angemeldetAm && <span>zuletzt angemeldet {datumKurz(p.angemeldetAm)}</span>}
                </div>
              </div>
              <div className="zeile-aktionen">
                {rollenAuswahl(p)}
                <button className="btn sm ghost" onClick={() => setBearbeiten(p)} aria-label={`${p.name} bearbeiten`}>
                  Bearbeiten
                </button>
              </div>
              {bestaetigung(p)}
            </div>
          ))}
        </div>

        {entfernte.length > 0 && (
          <details className="card" style={{ marginTop: 14 }}>
            <summary>Entfernte Mitglieder · {entfernte.length}</summary>
            {entfernte.map((p) => (
              <div className="row wrap" key={p.id}>
                <Avatar id={p.id} name={p.name} />
                <div className="grow">
                  <span className="t">{p.name}</span>
                  <div className="meta">
                    <span>entfernt {datumKurz(p.entferntAm)}</span>
                    <span>wird am {datumKurz(new Date(new Date(p.entferntAm).getTime() + 30 * 864e5).toISOString())} gelöscht</span>
                    {!p.email && <span>keine Mail-Adresse</span>}
                  </div>
                </div>
                <button
                  className="btn sm ghost"
                  disabled={!p.email || beschaeftigt === p.id}
                  onClick={async () => {
                    setBeschaeftigt(p.id)
                    // Kommt als Mitglied zurück; Rollen danach wie gewohnt ändern
                    const r = await aufruf('einladen', { name: p.name, email: p.email, ist_leitung: false, ist_technik: false })
                    setBeschaeftigt(null)
                    zeigeMeldung(r.ok ? r.meldung : r.fehler)
                    await laden()
                  }}
                >
                  Wieder aufnehmen
                </button>
                <button
                  className="btn sm no"
                  disabled={beschaeftigt === p.id}
                  onClick={async () => {
                    if (
                      !window.confirm(
                        `${p.name} schon jetzt endgültig löschen?\n\nName, Mail-Adresse und Anmelde-Konto sind dann weg. Kommentare bleiben ` +
                          'als „Ehemaliges Mitglied“ stehen. Das lässt sich nicht rückgängig machen. Später einladen geht trotzdem wieder.',
                      )
                    )
                      return
                    setBeschaeftigt(p.id)
                    const r = await aufruf('endgueltig_loeschen', { person_id: p.id })
                    setBeschaeftigt(null)
                    zeigeMeldung(r.ok ? r.meldung : r.fehler)
                    await laden()
                  }}
                >
                  Endgültig löschen
                </button>
              </div>
            ))}
            <p className="meta" style={{ display: 'block', margin: '8px 4px' }}>
              „Wieder aufnehmen“ schickt eine neue Einladungsmail. Aufgaben und Kommentare von früher bleiben erhalten. Für ein neues Handy
              muss niemand entfernt werden: Dort einfach mit der eigenen Mail-Adresse anmelden. 30 Tage nach dem Entfernen löscht die App
              Name, Mail-Adresse und Anmelde-Konto automatisch; Kommentare bleiben als „Ehemaliges Mitglied“ stehen. Danach geht nur noch
              eine neue Einladung.
            </p>
          </details>
        )}

        <details className="card note" style={{ marginTop: 14 }}>
          <summary>
            <b>Was dürfen die Rollen?</b>
          </summary>
          <p className="meta" style={{ display: 'block' }}>
            <b>Mitglied:</b> sieht Veranstaltungen für alle und alles, wo es eine Aufgabe hat. Kann Aufgaben übernehmen
            und Technik anfragen.
            <br />
            <b>Technik:</b> zusätzlich Kalender und Bestand, nimmt Anfragen an, plant Geräte, Leihgaben und Inventur
            und trägt sich für Einsätze ein.
            <br />
            <b>Leitung:</b> sieht alle Veranstaltungen, verwaltet Veranstaltungen, Mitglieder und Gemeinden und vergibt
            die Leitung-Rolle. Technik planen nur Techniker; bei Technik sieht die Leitung nur den Stand.
            <br />
            <b>Hauptamtlich:</b> eine Person mit Leitung-Rolle, die bei jeder Veranstaltung (außer Anfragen) als
            Begleitung eingetragen ist und dieselben Hinweise bekommt wie die Veranstaltungsleitung.
            <br />
            <b>Leitung &amp; Technik:</b> darf beides und als Einzige die Technik-Rolle vergeben. Es muss immer
            mindestens eine Leitung und eine Person mit Leitung &amp; Technik geben.
          </p>
        </details>

        <GemeindenVerwaltung meldung={zeigeMeldung} />
      </main>

      <EinladenSheet
        technikVergeben={ich.istLeitung && ich.istTechnik}
        offen={sheet}
        schliessen={() => setSheet(false)}
        fertig={async (text) => {
          setSheet(false)
          zeigeMeldung(text)
          await laden()
        }}
      />
      <BearbeitenSheet
        person={bearbeiten}
        schliessen={() => setBearbeiten(null)}
        fertig={async (text) => {
          const warIch = bearbeiten?.id === ich.id
          setBearbeiten(null)
          zeigeMeldung(text)
          await laden()
          if (warIch) await neuLaden() // eigener Name/eigene Adresse geändert
        }}
      />
      {meldung}
    </>
  )
}

function BearbeitenSheet({ person, schliessen, fertig }: { person: Person | null; schliessen: () => void; fertig: (meldung: string) => Promise<void> }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const [fehler, setFehler] = useState('')

  useEffect(() => {
    if (person) {
      setName(person.name)
      setEmail(person.email ?? '')
      setFehler('')
    }
  }, [person])

  const absenden = async (e: FormEvent) => {
    e.preventDefault()
    if (!person) return
    if (!name.trim() || !email.trim()) {
      setFehler('Bitte Name und E-Mail-Adresse eintragen.')
      return
    }
    setLaeuft(true)
    const r = await aufruf('aendern', { person_id: person.id, name: name.trim(), email: email.trim() })
    setLaeuft(false)
    if (!r.ok) {
      setFehler(r.fehler)
      return
    }
    await fertig(r.meldung)
  }

  return (
    <Sheet titel={person ? `${person.name} bearbeiten` : 'Bearbeiten'} offen={!!person} schliessen={schliessen}>
      <form className="form" style={{ padding: '8px 0 0' }} onSubmit={absenden} noValidate>
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="off" />
        </label>
        <label>
          E-Mail-Adresse
          <input
            type="email"
            inputMode="email"
            autoCapitalize="off"
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <p className="meta" style={{ display: 'block', margin: 0 }}>
          Mit einer neuen Adresse meldet sich die Person ab sofort an. Auf ihren Geräten bleibt sie angemeldet.
          {person && !person.angemeldetAm && ' Danach am besten „Erneut senden“, damit die Einladung an die neue Adresse geht.'}
        </p>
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

function EinladenSheet({
  offen,
  schliessen,
  fertig,
  technikVergeben,
}: {
  offen: boolean
  schliessen: () => void
  fertig: (meldung: string) => Promise<void>
  technikVergeben: boolean
}) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [rolle, setRolle] = useState<Rolle>('mitglied')
  const [laeuft, setLaeuft] = useState(false)
  const [fehler, setFehler] = useState('')

  useEffect(() => {
    if (offen) {
      setName('')
      setEmail('')
      setRolle('mitglied')
      setFehler('')
    }
  }, [offen])

  const absenden = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim() || !email.trim()) {
      setFehler('Bitte Name und E-Mail-Adresse eintragen.')
      return
    }
    setLaeuft(true)
    const r = await aufruf('einladen', { name: name.trim(), email: email.trim(), ...flags(rolle) })
    setLaeuft(false)
    if (!r.ok) {
      setFehler(r.fehler)
      return
    }
    await fertig(r.meldung)
  }

  return (
    <Sheet titel="Person einladen" offen={offen} schliessen={schliessen}>
      <p className="meta" style={{ display: 'block' }}>
        Die Person bekommt eine Einladungsmail und meldet sich danach mit ihrer Adresse und einem Code an. Sie hat dann
        sofort ihre Rolle.
      </p>
      <form className="form" style={{ padding: '8px 0 0' }} onSubmit={absenden} noValidate>
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. Lena" maxLength={60} autoComplete="off" />
        </label>
        <label>
          E-Mail-Adresse
          <input
            type="email"
            inputMode="email"
            autoCapitalize="off"
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@beispiel.de"
          />
        </label>
        <label>
          Rolle
          <select value={rolle} onChange={(e) => setRolle(e.target.value as Rolle)}>
            {(technikVergeben ? ROLLEN : rollenFuer(false, false)).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        {fehler && <p className="fehler" role="alert">{fehler}</p>}
        <button className="btn" disabled={laeuft}>
          {laeuft ? 'Wird eingeladen …' : 'Einladen'}
        </button>
        <button type="button" className="btn ghost" onClick={schliessen}>
          Abbrechen
        </button>
      </form>
    </Sheet>
  )
}

