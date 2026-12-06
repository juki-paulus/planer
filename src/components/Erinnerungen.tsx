// Etappe 7a: Erinnerungen aufs Handy einschalten, testen, ausschalten
import { useCallback, useEffect, useState } from 'react'
import { Icon } from './Icon'
import { ausschalten, einschalten, inChromeOeffnen, istIPhone, istSamsung, pushStand, testen, testenAufStartseite, type PushStand } from '../lib/push'

/** Im Samsung-Browser vorab: Benachrichtigungen lieber in Chrome einschalten */
function SamsungHinweis({ gast }: { gast?: boolean }) {
  if (!istSamsung()) return null
  return (
    <div className="card note">
      <b>Tipp für Samsung-Handys</b>
      <p className="meta" style={{ display: 'block' }}>
        Im Samsung-Browser klappen {gast ? 'Nachrichten' : 'Erinnerungen'} oft nicht. Öffnet die App in <b>Chrome</b>, meldet{gast ? ' euch' : ' dich'} dort
        an und {gast ? 'schaltet' : 'schalte'} sie dort ein. Am besten dann über ⋮ → <b>„App installieren“</b> aufs Handy legen.
      </p>
      <button className="btn wide" onClick={inChromeOeffnen}>
        In Chrome öffnen
      </button>
    </div>
  )
}

export function useErinnerungen(meldung: (text: string) => void) {
  const [stand, setStand] = useState<PushStand>('laedt')
  const [laeuft, setLaeuft] = useState(false)
  const pruefen = useCallback(() => void pushStand().then(setStand).catch(() => setStand('nicht-moeglich')), [])
  useEffect(pruefen, [pruefen])
  const los = (f: () => Promise<{ ok: boolean; text: string }>) => async () => {
    setLaeuft(true)
    try {
      const r = await f()
      meldung(r.text)
    } catch {
      meldung('Das hat nicht geklappt. Bitte nochmal versuchen.')
    } finally {
      setLaeuft(false)
      pruefen()
    }
  }
  return { stand, laeuft, einschalten: los(einschalten), ausschalten: los(ausschalten), testen: los(testen) }
}

/** Große Karte oben auf „Heute“: einschalten oder testen */
export function ErinnerungenKarte({ meldung }: { meldung: (text: string) => void }) {
  const e = useErinnerungen(meldung)
  if (e.stand === 'laedt' || e.stand === 'nicht-moeglich') return null
  if (e.stand === 'iphone-home')
    return (
      <div className="card note">
        <b>Erinnerungen aufs iPhone</b>
        <p className="meta" style={{ display: 'block' }}>
          Auf dem iPhone geht das nur in der installierten App: In Safari unten auf <b>Teilen</b> tippen → <b>Zum Home-Bildschirm</b>. Dann
          die App vom Home-Bildschirm öffnen, einmal anmelden und hier „Erinnerungen einschalten“.
        </p>
      </div>
    )
  if (e.stand === 'blockiert')
    return (
      <div className="card note">
        <b>Benachrichtigungen sind blockiert</b>
        <p className="meta" style={{ display: 'block' }}>
          {istIPhone()
            ? 'In den Einstellungen des iPhones unter „Mitteilungen“ → „JuKi Planer“ erlauben.'
            : 'In den Einstellungen des Handys (oder im Browser über das Schloss-Symbol) die Benachrichtigungen für den JuKi Planer erlauben.'}
        </p>
      </div>
    )
  if (e.stand === 'aus' && istSamsung()) return <SamsungHinweis />
  // Nach ein paar Tagen verschwindet „Erinnerung testen“ von Heute (im Profil bleibt es)
  if (e.stand === 'an' && !testenAufStartseite()) return null
  return (
    <button className="alertbtn" disabled={e.laeuft} onClick={() => void (e.stand === 'an' ? e.testen() : e.einschalten())}>
      <Icon name="bell" />
      <span>
        <b>{e.stand === 'an' ? 'Erinnerung testen' : 'Erinnerungen einschalten'}</b>
        <br />
        <small>
          {e.laeuft
            ? 'Einen Moment …'
            : e.stand === 'an'
              ? 'So erscheint eine fällige Aufgabe auf dem Handy'
              : '3 Tage vorher und am Fälligkeitstag kommt eine Nachricht aufs Handy'}
        </small>
      </span>
    </button>
  )
}

/** Abschnitt im Profil: Stand auf diesem Gerät, ein/aus, testen */
export function ErinnerungenProfil({ meldung }: { meldung: (text: string) => void }) {
  const e = useErinnerungen(meldung)
  const text: Record<PushStand, string> = {
    laedt: 'Wird geprüft …',
    'nicht-moeglich': 'Dieser Browser kann keine Benachrichtigungen. Am Handy: Chrome (Android) oder die installierte App (iPhone) nutzen.',
    'iphone-home': 'Auf dem iPhone erst über Teilen → „Zum Home-Bildschirm“ installieren und dort einschalten.',
    blockiert: 'Benachrichtigungen sind für diese App blockiert. Bitte in den Einstellungen erlauben.',
    aus: 'Aus. Du bekommst keine Erinnerungen auf dieses Gerät.',
    an: 'An. Erinnerungen kommen 3 Tage vorher und am Fälligkeitstag. Leitest du eine Veranstaltung, kommt auch ein Hinweis bei überfälligen Aufgaben.',
  }
  return (
    <>
      <h3>Erinnerungen auf diesem Gerät</h3>
      <div className="card note">
        <div className="tbar">
          <b>Benachrichtigungen</b>
          <span className={`chip ${e.stand === 'an' ? 'grn' : ''}`}>{e.stand === 'an' ? 'an' : e.stand === 'laedt' ? '…' : 'aus'}</span>
        </div>
        <p className="meta" style={{ display: 'block' }}>
          {text[e.stand]}
        </p>
        {e.stand === 'aus' && istSamsung() && (
          <p className="meta" style={{ display: 'block' }}>
            Im Samsung-Browser klappt das oft nicht.{' '}
            <button className="btn sm ghost" onClick={inChromeOeffnen}>
              In Chrome öffnen
            </button>
          </p>
        )}
        {e.stand === 'aus' && (
          <button className="btn wide" disabled={e.laeuft} onClick={() => void e.einschalten()}>
            Erinnerungen einschalten
          </button>
        )}
        {e.stand === 'an' && (
          <div className="act2" style={{ marginTop: 8, marginBottom: 0 }}>
            <button className="btn" disabled={e.laeuft} onClick={() => void e.testen()}>
              Erinnerung testen
            </button>
            <button className="btn ghost" disabled={e.laeuft} onClick={() => void e.ausschalten()}>
              Ausschalten
            </button>
          </div>
        )}
        <p className="meta" style={{ display: 'block', marginBottom: 0 }}>
          Gilt nur für dieses Gerät. Auf dem Handy und dem Laptop jeweils einzeln einschalten.
        </p>
      </div>
    </>
  )
}

/** Gast-Zugang (Gemeinden): Nachrichten bei neuen Kommentaren einschalten oder testen */
export function NachrichtenKarteGast({ meldung }: { meldung: (text: string) => void }) {
  const e = useErinnerungen(meldung)
  if (e.stand === 'laedt' || e.stand === 'nicht-moeglich' || e.stand === 'blockiert') return null
  if (e.stand === 'iphone-home')
    return (
      <div className="card note">
        <b>Nachrichten aufs iPhone</b>
        <p className="meta" style={{ display: 'block' }}>
          Geht nur in der installierten App: In Safari unten auf <b>Teilen</b> → <b>Zum Home-Bildschirm</b>. Dann die App vom Home-Bildschirm
          öffnen, mit eurem Code anmelden und hier „Nachrichten einschalten“.
        </p>
      </div>
    )
  if (e.stand === 'aus' && istSamsung()) return <SamsungHinweis gast />
  if (e.stand === 'an' && !testenAufStartseite()) return null
  return (
    <button className="alertbtn" disabled={e.laeuft} onClick={() => void (e.stand === 'an' ? e.testen() : e.einschalten())}>
      <Icon name="bell" />
      <span>
        <b>{e.stand === 'an' ? 'Nachricht testen' : 'Nachrichten einschalten'}</b>
        <br />
        <small>{e.laeuft ? 'Einen Moment …' : e.stand === 'an' ? 'So erscheint ein neuer Kommentar auf dem Handy' : 'Bei neuen Kommentaren und Rückfragen kommt eine Nachricht aufs Handy'}</small>
      </span>
    </button>
  )
}
