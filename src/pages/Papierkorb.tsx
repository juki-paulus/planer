// Papierkorb (08.12.2026): gelöschte Veranstaltungen und Dateien, 30 Tage lang wiederherstellbar.
// Die Leitung sieht alles, alle anderen nur, was sie selbst gelöscht haben.
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Kopf } from '../components/Layout'
import { useMeldung } from '../components/Bausteine'
import { useAnmeldung } from '../lib/anmeldung'
import { supabase } from '../lib/supabase'
import { datumLang, fehlerText } from '../lib/daten'

type Eintrag = {
  art: 'veranstaltung' | 'datei'
  id: string
  titel: string
  datum: string | null
  gehoert_zu: string | null
  geloescht_am: string
  geloescht_von: string
  endgueltig_am: string
  inhalt: string | null
}

/** Papierkorb laden (für die Seite und den Hinweis in der Veranstaltungsliste) */
export async function ladePapierkorb(): Promise<Eintrag[]> {
  const { data, error } = await supabase.rpc('papierkorb')
  if (error) throw error
  return (data ?? []) as Eintrag[]
}

const kurz = (iso: string) => new Date(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })

export function Papierkorb() {
  const { ich } = useAnmeldung()
  const [liste, setListe] = useState<Eintrag[] | null>(null)
  const [fehler, setFehler] = useState('')
  const [offen, setOffen] = useState<string | null>(null) // „endgültig löschen“ aufgeklappt
  const [name, setName] = useState('')
  const [laeuft, setLaeuft] = useState<string | null>(null)
  const [meldung, zeigeMeldung] = useMeldung()

  const laden = useCallback(async () => {
    try {
      setListe(await ladePapierkorb())
      setFehler('')
    } catch (e) {
      setFehler(fehlerText(e as { message?: string }))
    }
  }, [])

  useEffect(() => {
    void laden()
  }, [laden])

  if (!ich) return null

  const zurueckholen = async (x: Eintrag) => {
    setLaeuft(x.id)
    const { data, error } = await supabase.rpc('papierkorb_wiederherstellen', { p_art: x.art, p_id: x.id })
    setLaeuft(null)
    if (error) return zeigeMeldung(fehlerText(error))
    const erg = (data ?? {}) as { geraete_knapp?: string | null; veranstaltung_im_papierkorb?: boolean }
    zeigeMeldung(
      erg.geraete_knapp
        ? `„${x.titel}“ ist wieder da. Achtung: ${erg.geraete_knapp} ist an dem Tag inzwischen anders verplant – bitte mit der Technik klären.`
        : erg.veranstaltung_im_papierkorb
          ? `„${x.titel}“ ist wieder da. Sichtbar wird der Link erst, wenn auch die Veranstaltung „${x.gehoert_zu}“ wiederhergestellt ist.`
          : `„${x.titel}“ ist wieder da.`,
    )
    await laden()
  }

  const endgueltig = async (x: Eintrag) => {
    setLaeuft(x.id)
    const { error } = await supabase.rpc('papierkorb_endgueltig_loeschen', {
      p_art: x.art,
      p_id: x.id,
      p_titel: x.art === 'veranstaltung' ? name : null,
    })
    setLaeuft(null)
    if (error) return zeigeMeldung(fehlerText(error))
    setOffen(null)
    setName('')
    zeigeMeldung(`„${x.titel}“ ist endgültig gelöscht.`)
    await laden()
  }

  const veranstaltungen = (liste ?? []).filter((x) => x.art === 'veranstaltung')
  const dateien = (liste ?? []).filter((x) => x.art === 'datei')

  const zeile = (x: Eintrag) => {
    const passt = x.art !== 'veranstaltung' || name.trim().toLowerCase() === x.titel.trim().toLowerCase()
    return (
      <div className="row wrap" key={x.id}>
        <div className="grow">
          <span className="t" style={{ overflowWrap: 'anywhere' }}>
            {x.titel}
          </span>
          <div className="meta">
            {x.art === 'veranstaltung' && x.datum && <span>{datumLang(x.datum)}</span>}
            {x.art === 'datei' && x.gehoert_zu && <span>bei {x.gehoert_zu}</span>}
            {x.inhalt && <span>{x.inhalt}</span>}
          </div>
          <div className="meta">
            <span>
              gelöscht {kurz(x.geloescht_am)} von {x.geloescht_von}
            </span>
            <span>endgültig weg am {kurz(x.endgueltig_am)}</span>
          </div>
        </div>
        {offen !== x.id && (
          <div className="act2" style={{ width: '100%' }}>
            <button className="btn sm" disabled={laeuft === x.id} onClick={() => void zurueckholen(x)}>
              Wiederherstellen
            </button>
            <button
              className="btn sm ghost"
              disabled={laeuft === x.id}
              onClick={() => {
                setOffen(x.id)
                setName('')
              }}
            >
              Endgültig löschen …
            </button>
          </div>
        )}
        {offen === x.id && (
          <div className="bestaetigen" style={{ width: '100%' }}>
            {x.art === 'veranstaltung' ? (
              <>
                <b>„{x.titel}“ endgültig löschen?</b> Aufgaben, Kommentare, Zeitplan, Termine, Dateien und Technik-Planung sind dann für immer
                weg. Zur Sicherheit bitte den Namen eintippen:
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={x.titel}
                  aria-label="Name der Veranstaltung"
                  autoComplete="off"
                  style={{ marginTop: 8, width: '100%' }}
                />
              </>
            ) : (
              <>
                <b>„{x.titel}“ endgültig löschen?</b> Das lässt sich nicht rückgängig machen.
              </>
            )}
            <div className="act2" style={{ marginTop: 8 }}>
              <button className="btn no sm" disabled={!passt || laeuft === x.id} onClick={() => void endgueltig(x)}>
                Endgültig löschen
              </button>
              <button className="btn ghost sm" onClick={() => setOffen(null)}>
                Abbrechen
              </button>
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <>
      <Kopf titel="Papierkorb" sub="30 Tage lang wiederherstellbar" zurueck="/veranstaltungen" />
      <main className="main">
        <p className="meta hinweis-text" style={{ marginTop: 0 }}>
          {ich.istLeitung
            ? 'Als Leitung siehst du alles, was gelöscht wurde. '
            : 'Hier siehst du, was du selbst gelöscht hast. '}
          Nach 30 Tagen wird es automatisch endgültig gelöscht.
        </p>
        {fehler && (
          <div className="card note" role="alert">
            <b>Konnte nicht geladen werden.</b> {fehler}
            <button className="btn ghost wide" onClick={() => void laden()}>
              Nochmal versuchen
            </button>
          </div>
        )}
        {!liste && !fehler && <div className="card empty">Wird geladen …</div>}
        {liste && !liste.length && (
          <div className="card empty">
            Der Papierkorb ist leer. <Link to="/veranstaltungen">Zu den Veranstaltungen</Link>
          </div>
        )}
        {veranstaltungen.length > 0 && (
          <>
            <h3>Veranstaltungen</h3>
            <div className="card">{veranstaltungen.map(zeile)}</div>
          </>
        )}
        {dateien.length > 0 && (
          <>
            <h3>Dateien</h3>
            <div className="card">{dateien.map(zeile)}</div>
          </>
        )}
      </main>
      {meldung}
    </>
  )
}
