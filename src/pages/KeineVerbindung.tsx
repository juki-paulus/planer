import { useState } from 'react'
import { useAnmeldung } from '../lib/anmeldung'
import { LogoMarke } from '../components/Bausteine'

/**
 * Du bist angemeldet, aber die App erreicht den Server gerade nicht
 * (z. B. Handy kommt aus dem Schlaf und das Netz ist noch nicht da).
 * Die Anmeldung bleibt gespeichert; die App versucht es von selbst nochmal.
 */
export function KeineVerbindung() {
  const { neuLaden } = useAnmeldung()
  const [laeuft, setLaeuft] = useState(false)

  const nochmal = async () => {
    setLaeuft(true)
    await neuLaden()
    setLaeuft(false)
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
        <h1>Keine Verbindung</h1>
        <div className="sub">Du bist weiter angemeldet</div>
      </header>
      <main className="main">
        <div className="card note">
          <b>Der JuKi Planer erreicht gerade den Server nicht.</b>
          <p className="meta" style={{ display: 'block' }}>
            Bist du online? Sobald das Netz wieder da ist, geht es von selbst weiter (das kann bis zu einer Minute dauern). Du musst dich nicht neu anmelden.
          </p>
          <button className="btn wide" disabled={laeuft} onClick={() => void nochmal()}>
            {laeuft ? 'Einen Moment …' : 'Nochmal versuchen'}
          </button>
        </div>
      </main>
    </>
  )
}
