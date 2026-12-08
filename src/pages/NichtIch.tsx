// „Das war ich nicht“: Link aus der Warnmail bei einer neuen Anmeldung.
// Erst ein Tipp auf den Knopf meldet alle Geräte ab (Mail-Programme öffnen Links manchmal von selbst).
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { selbstAbmelden, supabase } from '../lib/supabase'
import { funktionsFehler } from '../lib/anmeldung'
import { LogoMarke } from '../components/Bausteine'

export function NichtIch() {
  const [token] = useState(() => new URLSearchParams(location.hash.replace(/^#/, '')).get('t') ?? '')
  const [stand, setStand] = useState<'frage' | 'laeuft' | 'fertig'>('frage')
  const [fehler, setFehler] = useState('')

  const abmelden = async () => {
    setStand('laeuft')
    setFehler('')
    const { error } = await supabase.functions.invoke('geraete', { body: { aktion: 'nicht_ich', token } })
    if (error) {
      setFehler(await funktionsFehler(error))
      setStand('frage')
      return
    }
    // Auch hier abmelden (die Anmeldung ist auf dem Server schon beendet)
    await selbstAbmelden('local').catch(() => undefined)
    history.replaceState(null, '', location.pathname)
    setStand('fertig')
  }

  return (
    <>
      <header className="top">
        <div className="hrow">
          <span className="appn">
            <LogoMarke />
            JuKi Planer
          </span>
        </div>
        <h1>{stand === 'fertig' ? 'Alle Geräte abgemeldet' : 'Das war ich nicht'}</h1>
        <div className="sub">Neue Anmeldung mit deiner Adresse</div>
      </header>
      <main className="main">
        {stand === 'fertig' ? (
          <div className="card note">
            <p style={{ margin: 0 }}>
              Erledigt: Dein Konto ist jetzt auf <b>allen Geräten abgemeldet</b>, auch bei der Person, die sich angemeldet hat.
              Deine Erinnerungen sind dabei ausgeschaltet worden.
            </p>
            <p>
              <b>Wichtig:</b> Ändere jetzt das Passwort deines E-Mail-Postfachs. Wer dort hineinkommt, kann sich neue
              Anmelde-Codes schicken lassen. Sag am besten auch der Leitung Bescheid.
            </p>
            <p style={{ marginBottom: 0 }}>Danach meldest du dich auf deinem Handy einfach neu an und schaltest die Erinnerungen wieder ein.</p>
            <Link to="/" className="btn wide" style={{ display: 'flex', justifyContent: 'center', textDecoration: 'none' }}>
              Zur Anmeldung
            </Link>
          </div>
        ) : !token ? (
          <div className="card note">
            <p style={{ margin: 0 }}>Der Link ist unvollständig. Bitte öffne den ganzen Link aus der Mail „Neue Anmeldung im JuKi Planer“.</p>
            <Link to="/" className="btn ghost wide" style={{ display: 'flex', justifyContent: 'center', textDecoration: 'none' }}>
              Zur App
            </Link>
          </div>
        ) : (
          <div className="card form">
            <p style={{ margin: 0 }}>
              Du hast eine Mail bekommen, dass sich jemand mit deiner Adresse angemeldet hat, und das warst nicht du?
            </p>
            <p className="meta" style={{ display: 'block', margin: 0 }}>
              Dann melde jetzt <b>alle Geräte</b> ab. Du musst dich danach auf deinem eigenen Handy auch neu anmelden.
            </p>
            {fehler && (
              <p className="fehler" role="alert">
                {fehler}
              </p>
            )}
            <button className="btn no" disabled={stand === 'laeuft'} onClick={() => void abmelden()}>
              {stand === 'laeuft' ? 'Einen Moment …' : 'Alle Geräte abmelden'}
            </button>
            <Link to="/" className="btn ghost" style={{ display: 'flex', justifyContent: 'center', textDecoration: 'none' }}>
              Doch, das war ich – zurück zur App
            </Link>
          </div>
        )}
      </main>
    </>
  )
}
