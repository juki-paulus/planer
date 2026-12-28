// Gast-Zugang für Gemeinden: einladen/ausladen an der Veranstaltung, Verwaltung unter „Mitglieder“
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Avatar, Sheet } from './Bausteine'
import { supabase } from '../lib/supabase'
import { funktionsFehler } from '../lib/anmeldung'
import { darfVerwalten, datumLang, fehlerText, tageBis, type Daten, type IchKurz, type Veranstaltung } from '../lib/daten'

const APP_ADRESSE = () => `${window.location.origin}${import.meta.env.BASE_URL}`

/** Text zum Weitergeben (WhatsApp, Mail): Link zur App + Code */
export const einladungsText = (gemeinde: string, code: string, v?: Veranstaltung) =>
  `Hallo ${gemeinde}! ${v ? `Ihr seid bei „${v.titel}“ am ${datumLang(v.datum)} dabei. ` : ''}` +
  `Im JuKi Planer seht ihr Aufgaben, Zeitplan und Dateien und könnt Aufgaben übernehmen.\n\n` +
  `1. ${APP_ADRESSE()} öffnen\n2. „Gast einer Gemeinde? Mit Zugangscode anmelden“ antippen\n3. Code eingeben: ${code}\n\n` +
  `Anleitung mit Bildern: ${APP_ADRESSE()}anleitung-gemeinden.pdf\n\n` +
  `Den Code bitte nur in eurer Gemeinde weitergeben.`

async function kopieren(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

async function gaesteAufruf(body: Record<string, unknown>): Promise<{ ok: true; daten: Record<string, unknown> } | { ok: false; fehler: string }> {
  const { data, error } = await supabase.functions.invoke('gaeste', { body })
  if (error) return { ok: false, fehler: await funktionsFehler(error) }
  return { ok: true, daten: (data ?? {}) as Record<string, unknown> }
}

/** Code anzeigen mit Knopf „Einladung kopieren“ */
function CodeKasten({ gemeinde, code, v, meldung }: { gemeinde: string; code: string; v?: Veranstaltung; meldung: (t: string) => void }) {
  return (
    <div className="card note" style={{ marginTop: 10 }}>
      <b>Zugangscode für {gemeinde}</b>
      <p className="codezeile" style={{ fontSize: 20, margin: '6px 0' }}>
        {code}
      </p>
      <button
        className="btn wide"
        onClick={async () =>
          meldung((await kopieren(einladungsText(gemeinde, code, v))) ? 'Einladung kopiert. Jetzt z. B. in WhatsApp einfügen.' : 'Kopieren ging nicht. Bitte den Code abschreiben.')
        }
      >
        Einladung mit Code kopieren
      </button>
      <p className="meta" style={{ display: 'block', margin: '6px 0 0' }}>
        Der Code bleibt gleich. Bei der nächsten Einladung braucht die Gemeinde keinen neuen.
      </p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// An der Veranstaltung (Reiter „Wer macht's“)
// ---------------------------------------------------------------------------

export function GaesteKarte({ v, d, ich, geaendert }: { v: Veranstaltung; d: Daten; ich: IchKurz; geaendert: (text: string) => Promise<void> }) {
  const verwalten = darfVerwalten(v, ich)
  const [einladen, setEinladen] = useState(false)
  const [laeuft, setLaeuft] = useState(false)
  const da = d.gaeste.filter((g) => g.veranstaltungId === v.id).map((g) => g.gemeindeId)
  const vorbei = tageBis(v.datum) < 0

  const ausladen = async (g: string) => {
    setLaeuft(true)
    const { error } = await supabase.from('veranstaltung_gemeinden').delete().eq('veranstaltung_id', v.id).eq('gemeinde_id', g)
    setLaeuft(false)
    await geaendert(error ? fehlerText(error) : `${d.gemeinden.get(g) ?? 'Die Gemeinde'} ist ausgeladen. Offene Aufgaben der Gemeinde sind wieder frei.`)
  }

  return (
    <>
      <h3>Gäste anderer Gemeinden</h3>
      <div className="card">
        {da.map((g) => (
          <div className="row" key={g}>
            <Avatar id={g} name={d.gemeinden.get(g) ?? 'Gast'} />
            <div className="grow">
              <span className="t">{d.gemeinden.get(g) ?? 'Gemeinde'}</span>
              <div className="meta">
                {d.gemeindenGesperrt.has(g) ? <span className="chip red">Zugang gesperrt</span> : 'sieht nur, wozu die Gemeinde eingeladen ist'}
              </div>
            </div>
            {verwalten && (
              <button className="btn sm ghost" disabled={laeuft} onClick={() => void ausladen(g)}>
                Ausladen
              </button>
            )}
          </div>
        ))}
        {!da.length && <div className="empty">Noch keine Gäste</div>}
      </div>
      {verwalten && !vorbei && (
        <button className="btn ghost wide" onClick={() => setEinladen(true)}>
          + Gast einladen
        </button>
      )}
      <GastEinladenSheet offen={einladen} v={v} d={d} ich={ich} schliessen={() => setEinladen(false)} geaendert={geaendert} />
    </>
  )
}

function GastEinladenSheet({
  offen,
  v,
  d,
  ich,
  schliessen,
  geaendert,
}: {
  offen: boolean
  v: Veranstaltung
  d: Daten
  ich: IchKurz
  schliessen: () => void
  geaendert: (text: string) => Promise<void>
}) {
  const [name, setName] = useState('')
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const [neu, setNeu] = useState<{ gemeinde: string; code: string } | null>(null)
  const [hinweis, setHinweis] = useState('')
  useEffect(() => {
    if (offen) {
      setName('')
      setFehler('')
      setNeu(null)
      setHinweis('')
    }
  }, [offen])

  const da = new Set(d.gaeste.filter((g) => g.veranstaltungId === v.id).map((g) => g.gemeindeId))
  const bekannte = [...d.gemeinden.entries()].filter(([id]) => !da.has(id) && !d.gemeindenGesperrt.has(id))

  const bekannteEinladen = async (id: string, gName: string) => {
    setLaeuft(true)
    const { error } = await supabase.from('veranstaltung_gemeinden').insert({ veranstaltung_id: v.id, gemeinde_id: id })
    setLaeuft(false)
    if (error) return setFehler(fehlerText(error))
    // Mit hinterlegter Mail-Adresse bekommt die Gemeinde automatisch eine Einladungs-Mail
    const { data: hatMail } = await supabase.rpc('gemeinde_hat_mail', { p_gemeinde: id })
    schliessen()
    await geaendert(
      hatMail
        ? `${gName} ist eingeladen und bekommt gleich eine Mail mit dem Link zur Veranstaltung.`
        : `${gName} ist eingeladen. Für die Gemeinde ist keine Mail-Adresse hinterlegt – bitte per WhatsApp Bescheid geben${
            ich.istLeitung ? ' (Code und Mail-Adresse unter Mitglieder → Gemeinden)' : ''
          }.`,
    )
  }

  const anlegen = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return setFehler('Bitte den Namen der Gemeinde eintragen.')
    setLaeuft(true)
    setFehler('')
    const r = await gaesteAufruf({ aktion: 'anlegen', name: name.trim(), veranstaltung_id: v.id })
    setLaeuft(false)
    if (!r.ok) return setFehler(r.fehler)
    setNeu({ gemeinde: name.trim(), code: String(r.daten.code) })
    await geaendert('')
  }

  return (
    <Sheet titel="Gast einladen" offen={offen} schliessen={schliessen}>
      {neu ? (
        <>
          <p style={{ margin: 0 }}>
            <b>{neu.gemeinde}</b> ist angelegt und eingeladen. Schick der Gemeinde jetzt den Code:
          </p>
          <CodeKasten gemeinde={neu.gemeinde} code={neu.code} v={v} meldung={setHinweis} />
          {hinweis && <p className="meta hinweis-text">{hinweis}</p>}
          <button className="btn ghost wide" onClick={schliessen}>
            Fertig
          </button>
        </>
      ) : (
        <>
          <p className="meta" style={{ display: 'block' }}>
            Gäste sehen nur Veranstaltungen, zu denen ihre Gemeinde eingeladen ist. Dort können sie Aufgaben übernehmen,
            kommentieren und Datei-Links hinzufügen. Der Zugang einer Gemeinde bleibt bestehen, ihr ladet sie einfach wieder ein.
          </p>
          {bekannte.length > 0 && (
            <>
              <h3>Bekannte Gemeinden</h3>
              <div className="card">
                {bekannte.map(([id, gName]) => (
                  <div className="row" key={id}>
                    <Avatar id={id} name={gName} />
                    <div className="grow">
                      <span className="t">{gName}</span>
                      <div className="meta">{d.gaeste.filter((g) => g.gemeindeId === id).length}× eingeladen</div>
                    </div>
                    <button className="btn sm" disabled={laeuft} onClick={() => void bekannteEinladen(id, gName)}>
                      Einladen
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
          <h3>Neue Gemeinde</h3>
          <form className="form" style={{ padding: 0 }} onSubmit={anlegen} noValidate>
            <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="z. B. Kath. Gemeinde St. Josef" aria-label="Name der Gemeinde" />
            {fehler && (
              <p className="fehler" role="alert">
                {fehler}
              </p>
            )}
            <button className="btn" disabled={laeuft}>
              {laeuft ? 'Einen Moment …' : 'Zugang erstellen und einladen'}
            </button>
            <button type="button" className="btn ghost" onClick={schliessen}>
              Abbrechen
            </button>
          </form>
        </>
      )}
    </Sheet>
  )
}

// ---------------------------------------------------------------------------
// Unter „Mitglieder“ (nur Leitung): Code, wozu eingeladen, sperren, neuer Code
// ---------------------------------------------------------------------------

/** Auf wie vielen Geräten ist die Gemeinde angemeldet? Nur Zahlen, keine Angaben zum einzelnen Handy. */
type GeraeteStand = { geraete: number; aktiv: number; zuletzt: string | null }
type Gemeinde = {
  id: string
  name: string
  gesperrt: boolean
  code: string | null
  email: string | null
  eingeladen: { titel: string; datum: string }[]
  stand: GeraeteStand | null // null = gerade nicht abrufbar, dann steht einfach nichts da
}

const geraeteText = (n: number) => (n === 1 ? '1 Gerät' : `${n} Geräte`)

/** „heute“, „gestern“, „vor 5 Tagen“, ab 30 Tagen das Datum („am 3. Nov. 2026“) */
const zuletztText = (iso: string) => {
  const t = new Date(iso)
  const mitternacht = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const tage = Math.round((mitternacht(new Date()) - mitternacht(t)) / 864e5)
  if (tage <= 0) return 'heute'
  if (tage === 1) return 'gestern'
  if (tage < 30) return `vor ${tage} Tagen`
  return `am ${t.toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' })}`
}

/** Aufgeklappte Gemeinde: Anmeldungen im Einzelnen, dazu was man tun kann */
function GeraeteInfo({ stand, gesperrt }: { stand: GeraeteStand; gesperrt: boolean }) {
  return (
    <p className="meta" style={{ display: 'block', margin: '10px 0 0' }}>
      {stand.geraete === 0 ? (
        <>
          <b>Niemand angemeldet.</b> {gesperrt ? '' : 'Vielleicht ist der Code noch nicht angekommen – schick ihn einfach nochmal.'}
        </>
      ) : (
        <>
          <b>Auf {stand.geraete === 1 ? '1 Gerät' : `${stand.geraete} Geräten`} angemeldet</b>
          {stand.zuletzt && `, zuletzt aktiv ${zuletztText(stand.zuletzt)}`}. In den letzten 30 Tagen benutzt: {stand.aktiv}. Browser und
          installierte App zählen einzeln.
          {!gesperrt && ' Kommen dir das zu viele vor? „Neuer Code“ meldet alle ab.'}
        </>
      )}
    </p>
  )
}

export function GemeindenVerwaltung({ meldung }: { meldung: (text: string) => void }) {
  const [liste, setListe] = useState<Gemeinde[] | null>(null)
  const [laeuft, setLaeuft] = useState<string | null>(null)
  const [offen, setOffen] = useState<string | null>(null)
  const [neuOffen, setNeuOffen] = useState(false)
  const [neuName, setNeuName] = useState('')
  const [neuEmail, setNeuEmail] = useState('')
  const [neuFehler, setNeuFehler] = useState('')
  const [frisch, setFrisch] = useState<{ gemeinde: string; code: string } | null>(null)

  const laden = useCallback(async () => {
    const [g, c, vg, k, ger] = await Promise.all([
      supabase.from('gemeinden').select('id, name, gesperrt').order('name'),
      supabase.rpc('gemeinde_zugaenge'),
      supabase.from('veranstaltung_gemeinden').select('gemeinde_id, veranstaltungen(titel, datum)'),
      supabase.from('gemeinde_kontakte').select('gemeinde_id, email'),
      supabase.rpc('gemeinde_geraete'),
    ])
    const staende = new Map(
      ((ger.data ?? []) as { gemeinde_id: string; geraete: number; aktiv_30_tage: number; zuletzt_aktiv: string | null }[]).map((x) => [
        x.gemeinde_id,
        { geraete: x.geraete, aktiv: x.aktiv_30_tage, zuletzt: x.zuletzt_aktiv },
      ]),
    )
    const mails = new Map((k.data ?? []).map((x) => [x.gemeinde_id as string, x.email as string]))
    const codes = new Map(((c.data ?? []) as { gemeinde_id: string; code: string }[]).map((x) => [x.gemeinde_id, x.code]))
    const einl = new Map<string, { titel: string; datum: string }[]>()
    for (const x of (vg.data ?? []) as unknown as { gemeinde_id: string; veranstaltungen: { titel: string; datum: string } | null }[]) {
      if (!x.veranstaltungen) continue
      einl.set(x.gemeinde_id, [...(einl.get(x.gemeinde_id) ?? []), x.veranstaltungen])
    }
    setListe(
      (g.data ?? []).map((x) => ({
        id: x.id,
        name: x.name,
        gesperrt: x.gesperrt,
        code: codes.get(x.id) ?? null,
        email: mails.get(x.id) ?? null,
        eingeladen: (einl.get(x.id) ?? []).sort((a, b) => a.datum.localeCompare(b.datum)),
        stand: staende.get(x.id) ?? null,
      })),
    )
  }, [])
  useEffect(() => {
    void laden()
  }, [laden])

  const sperren = async (x: Gemeinde) => {
    setLaeuft(x.id)
    const { error } = await supabase.from('gemeinden').update({ gesperrt: !x.gesperrt }).eq('id', x.id)
    setLaeuft(null)
    meldung(error ? fehlerText(error) : x.gesperrt ? `${x.name} ist wieder freigegeben.` : `${x.name} ist gesperrt und sieht nichts mehr.`)
    await laden()
  }
  const neuerCode = async (x: Gemeinde) => {
    if (x.code && !window.confirm(`Neuen Code für ${x.name} erzeugen? Der alte gilt dann nicht mehr, und wer damit angemeldet ist, wird abgemeldet.`)) return
    setLaeuft(x.id)
    const r = await gaesteAufruf({ aktion: 'neuer_code', gemeinde_id: x.id })
    setLaeuft(null)
    if (!r.ok) return meldung(r.fehler)
    setFrisch({ gemeinde: x.name, code: String(r.daten.code) })
    await laden()
  }
  const loeschen = async (x: Gemeinde) => {
    if (
      !window.confirm(
        `${x.name} ganz löschen?\n\nCode, Zugang, Mail-Adresse und Einladungen sind dann weg. Kommentare der Gemeinde bleiben als „Ehemaliger Gast“ stehen. ` +
          'Übernommene Aufgaben werden wieder frei. Das lässt sich nicht rückgängig machen.',
      )
    )
      return
    setLaeuft(x.id)
    const r = await gaesteAufruf({ aktion: 'loeschen', gemeinde_id: x.id })
    setLaeuft(null)
    if (!r.ok) return meldung(r.fehler)
    setOffen(null)
    meldung(String(r.daten.meldung))
    await laden()
  }
  const anlegen = async (e: FormEvent) => {
    e.preventDefault()
    if (!neuName.trim()) return setNeuFehler('Bitte den Namen der Gemeinde eintragen.')
    if (neuEmail.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(neuEmail.trim())) return setNeuFehler('Die Mail-Adresse sieht nicht richtig aus.')
    setLaeuft('neu')
    const r = await gaesteAufruf({ aktion: 'anlegen', name: neuName.trim(), email: neuEmail.trim() || undefined })
    setLaeuft(null)
    if (!r.ok) return setNeuFehler(r.fehler)
    setNeuOffen(false)
    setNeuEmail('')
    if (r.daten.mail_an) meldung(`${neuName.trim()} ist angelegt. Die Willkommens-Mail mit Code und Anleitung ist an ${String(r.daten.mail_an)} raus.`)
    else if (r.daten.mail_fehler) meldung(`${neuName.trim()} ist angelegt, aber: ${String(r.daten.mail_fehler)}`)
    setFrisch({ gemeinde: neuName.trim(), code: String(r.daten.code) })
    await laden()
  }

  return (
    <>
      <h3>Gemeinden mit Gastzugang</h3>
      <div className="card">
        {(liste ?? []).map((x) => {
          const kommend = x.eingeladen.filter((e) => tageBis(e.datum) >= 0)
          return (
            <div key={x.id}>
              <button className="row hint" style={{ width: '100%', textAlign: 'left' }} onClick={() => setOffen(offen === x.id ? null : x.id)} aria-expanded={offen === x.id}>
                <Avatar id={x.id} name={x.name} />
                <span className="grow">
                  <span className="t">{x.name}</span>
                  <span className="meta">
                    {x.gesperrt ? <span className="chip red">gesperrt</span> : x.code ? <span className="codezeile">{x.code}</span> : <span className="chip org">noch kein Code</span>}
                    {!x.email && !x.gesperrt && <span className="chip">keine Mail</span>}
                    <span>{kommend.length ? `${kommend.length}× eingeladen` : 'gerade nirgends eingeladen'}</span>
                    {x.stand && (
                      <span>
                        {x.stand.geraete
                          ? `${geraeteText(x.stand.geraete)}${x.stand.zuletzt ? ` · zuletzt ${zuletztText(x.stand.zuletzt)}` : ''}`
                          : 'niemand angemeldet'}
                      </span>
                    )}
                  </span>
                </span>
              </button>
              {offen === x.id && (
                <div style={{ padding: '0 12px 12px' }}>
                  {kommend.length > 0 && (
                    <p className="meta" style={{ display: 'block', marginTop: 0 }}>
                      Eingeladen zu: {kommend.map((e) => e.titel).join(', ')}
                    </p>
                  )}
                  {x.stand && <GeraeteInfo stand={x.stand} gesperrt={x.gesperrt} />}
                  {x.code && !x.gesperrt && <CodeKasten gemeinde={x.name} code={x.code} meldung={meldung} />}
                  <KontaktMail
                    gemeinde={x}
                    fertig={async (text) => {
                      meldung(text)
                      await laden()
                    }}
                  />
                  <div className="act2" style={{ marginTop: 10, marginBottom: 0 }}>
                    <button className="btn ghost" disabled={laeuft === x.id} onClick={() => void neuerCode(x)}>
                      {x.code ? 'Neuer Code' : 'Code erzeugen'}
                    </button>
                    <button className={`btn ${x.gesperrt ? '' : 'no'}`} disabled={laeuft === x.id} onClick={() => void sperren(x)}>
                      {x.gesperrt ? 'Freigeben' : 'Sperren'}
                    </button>
                  </div>
                  <button className="btn no wide" style={{ marginTop: 10 }} disabled={laeuft === x.id} onClick={() => void loeschen(x)}>
                    Gemeinde löschen
                  </button>
                  <p className="meta" style={{ display: 'block', margin: '6px 0 0' }}>
                    Sperren: Zugang ruht und lässt sich wieder freigeben. Löschen: alles weg – gut für Gäste, die nur einmal dabei waren.
                  </p>
                </div>
              )}
            </div>
          )
        })}
        {liste && !liste.length && <div className="empty">Noch keine Gemeinden. Ladet sie in einer Veranstaltung unter „Wer macht's“ ein.</div>}
        {!liste && <div className="empty">Wird geladen …</div>}
      </div>
      <button
        className="btn ghost wide"
        onClick={() => {
          setNeuName('')
          setNeuFehler('')
          setNeuOffen(true)
        }}
      >
        + Gemeinde anlegen
      </button>

      <Sheet titel="Gemeinde anlegen" offen={neuOffen} schliessen={() => setNeuOffen(false)}>
        <form className="form" style={{ padding: '8px 0 0' }} onSubmit={anlegen} noValidate>
          <label>
            Name der Gemeinde
            <input value={neuName} maxLength={80} onChange={(e) => setNeuName(e.target.value)} placeholder="z. B. Kath. Gemeinde St. Josef" />
          </label>
          <label>
            Mail-Adresse der Gemeinde (freiwillig)
            <input type="email" inputMode="email" value={neuEmail} maxLength={200} onChange={(e) => setNeuEmail(e.target.value)} placeholder="z. B. jugend@st-josef.de" />
          </label>
          <p className="meta" style={{ display: 'block', margin: 0 }}>
            Mit Mail-Adresse bekommt die Gemeinde gleich eine Willkommens-Mail mit Zugangscode, Link zur App und der Anleitung mit Bildern
            als PDF. Später gehen dorthin auch die Benachrichtigungen bei neuen Kommentaren.
          </p>
          {neuFehler && (
            <p className="fehler" role="alert">
              {neuFehler}
            </p>
          )}
          <button className="btn" disabled={laeuft === 'neu'}>
            Zugang erstellen
          </button>
          <button type="button" className="btn ghost" onClick={() => setNeuOffen(false)}>
            Abbrechen
          </button>
        </form>
      </Sheet>
      <Sheet titel="Zugangscode" offen={!!frisch} schliessen={() => setFrisch(null)}>
        {frisch && <CodeKasten gemeinde={frisch.gemeinde} code={frisch.code} meldung={meldung} />}
        <button className="btn ghost wide" style={{ marginTop: 10 }} onClick={() => setFrisch(null)}>
          Fertig
        </button>
      </Sheet>
    </>
  )
}

/** Mail-Adresse der Gemeinde für Benachrichtigungen (z. B. neue Kommentare). Nur die Leitung sieht sie. */
function KontaktMail({ gemeinde, fertig }: { gemeinde: Gemeinde; fertig: (text: string) => Promise<void> }) {
  const [email, setEmail] = useState(gemeinde.email ?? '')
  const [laeuft, setLaeuft] = useState(false)
  const [fehler, setFehler] = useState('')
  useEffect(() => setEmail(gemeinde.email ?? ''), [gemeinde.email])

  const speichern = async (e: FormEvent) => {
    e.preventDefault()
    const neu = email.trim()
    if (neu && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(neu)) return setFehler('Die Mail-Adresse sieht nicht richtig aus.')
    setLaeuft(true)
    setFehler('')
    const { error } = neu
      ? await supabase.from('gemeinde_kontakte').upsert({ gemeinde_id: gemeinde.id, email: neu, geaendert_am: new Date().toISOString() })
      : await supabase.from('gemeinde_kontakte').delete().eq('gemeinde_id', gemeinde.id)
    if (error) {
      setLaeuft(false)
      return setFehler(fehlerText(error))
    }
    if (!neu) {
      setLaeuft(false)
      return fertig(`${gemeinde.name} bekommt keine Mails mehr.`)
    }
    // Neue Adresse: gleich die Willkommens-Mail mit Code und Anleitung schicken
    const w = await gaesteAufruf({ aktion: 'willkommen', gemeinde_id: gemeinde.id })
    setLaeuft(false)
    await fertig(
      w.ok
        ? `Gespeichert. Die Willkommens-Mail mit Code und Anleitung ist an ${neu} raus.`
        : `Gespeichert, aber die Willkommens-Mail ging nicht raus: ${w.fehler}`,
    )
  }

  const nochmal = async () => {
    setLaeuft(true)
    const w = await gaesteAufruf({ aktion: 'willkommen', gemeinde_id: gemeinde.id })
    setLaeuft(false)
    await fertig(w.ok ? String(w.daten.meldung) : w.fehler)
  }

  return (
    <form className="form" style={{ padding: '10px 0 0' }} onSubmit={(e) => void speichern(e)} noValidate>
      <label>
        Mail für Benachrichtigungen
        <input type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="z. B. jugend@gemeinde-ost.de" maxLength={200} />
      </label>
      <p className="meta" style={{ display: 'block', margin: 0 }}>
        Beim Speichern einer neuen Adresse geht eine Willkommens-Mail mit Code und Anleitung raus. Bei neuen Kommentaren bekommt die
        Gemeinde eine Mail und, wenn eingeschaltet, eine Nachricht aufs Handy. Leer lassen = keine Mails.
      </p>
      {fehler && <p className="fehler" role="alert">{fehler}</p>}
      {email.trim() !== (gemeinde.email ?? '') ? (
        <button className="btn ghost" disabled={laeuft}>
          {laeuft ? 'Wird gespeichert …' : 'Mail speichern'}
        </button>
      ) : (
        gemeinde.email &&
        !gemeinde.gesperrt && (
          <button type="button" className="btn ghost" disabled={laeuft} onClick={() => void nochmal()}>
            {laeuft ? 'Wird verschickt …' : 'Willkommens-Mail nochmal senden'}
          </button>
        )
      )}
    </form>
  )
}
