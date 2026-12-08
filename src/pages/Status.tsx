import { useEffect, useState } from 'react'
import { Kopf } from '../components/Layout'
import { config, fehlendeEinstellungen } from '../lib/config'
import { holeDatenbankStand, pruefeVerbindung, speicherGeschuetzt, type VerbindungsErgebnis } from '../lib/supabase'

type Zeile = { farbe: 'grn' | 'org' | 'red' | ''; titel: string; text: string }

function StatusZeile({ farbe, titel, text }: Zeile) {
  return (
    <div className="row">
      <span className={`dot ${farbe}`} />
      <div className="grow">
        <span className="t">{titel}</span>
        <div className="meta">{text}</div>
      </div>
    </div>
  )
}

export function Status() {
  const [ergebnis, setErgebnis] = useState<VerbindungsErgebnis | null>(null)
  const [laeuft, setLaeuft] = useState(false)
  const [stand, setStand] = useState<Awaited<ReturnType<typeof holeDatenbankStand>> | null>(null)
  const fehlt = fehlendeEinstellungen()
  const [geschuetzt, setGeschuetzt] = useState<boolean | null>(null)
  useEffect(() => {
    void speicherGeschuetzt().then(setGeschuetzt)
  }, [])

  const pruefen = async () => {
    setLaeuft(true)
    const e = await pruefeVerbindung()
    setErgebnis(e)
    setStand(e.ok ? await holeDatenbankStand() : null)
    setLaeuft(false)
  }
  useEffect(() => {
    if (!fehlt.length) void pruefen()
  }, []) // nur einmal beim Öffnen

  const installiert = window.matchMedia('(display-mode: standalone)').matches
  const projekt = config.supabaseUrl.replace(/^https:\/\//, '').split('.')[0] || '–'

  const zeilen: Zeile[] = [
    fehlt.length
      ? { farbe: 'red', titel: 'Einstellungen fehlen', text: fehlt.join(', ') }
      : { farbe: 'grn', titel: 'Einstellungen vollständig', text: `Datenbank-Projekt ${projekt}` },
    !ergebnis
      ? { farbe: '', titel: 'Datenbank', text: laeuft ? 'Wird geprüft …' : 'Noch nicht geprüft' }
      : ergebnis.ok
        ? { farbe: 'grn', titel: 'Datenbank erreichbar', text: `Antwort in ${ergebnis.dauerMs} ms (Supabase Frankfurt)` }
        : { farbe: 'red', titel: 'Datenbank nicht erreichbar', text: ergebnis.fehler },
    ergebnis?.ok
      ? ergebnis.selbstRegistrierungAus
        ? { farbe: 'grn', titel: 'Selbst-Registrierung aus', text: 'Nur eingeladene Adressen bekommen einen Code.' }
        : {
            farbe: 'org',
            titel: 'Selbst-Registrierung ist noch AN',
            text: 'Vor dem Login (Etappe 3) in Supabase abschalten: Authentication → Sign In / Providers → „Allow new users to sign up“ aus.',
          }
      : { farbe: '', titel: 'Selbst-Registrierung', text: 'Wird nach der Verbindung angezeigt' },
    !stand
      ? { farbe: '', titel: 'Datenbank-Stand', text: 'Wird nach der Verbindung angezeigt' }
      : !stand.ok
        ? { farbe: 'red', titel: 'Datenbank-Stand unbekannt', text: 'Abfrage fehlgeschlagen' }
        : stand.stand
          ? { farbe: 'grn', titel: 'Datenbank eingerichtet', text: `Neueste Änderung vom ${stand.stand}` }
          : { farbe: 'org', titel: 'Datenbank noch leer', text: 'Der Ablauf „Datenbank“ auf GitHub hat noch nichts eingespielt.' },
    {
      farbe: installiert ? 'grn' : '',
      titel: installiert ? 'Als App installiert' : 'Im Browser geöffnet',
      text: installiert ? 'Läuft vom Startbildschirm.' : 'Über „Zum Home-Bildschirm“ lässt sich die App installieren.',
    },
    geschuetzt
      ? { farbe: 'grn', titel: 'Anmeldung geschützt', text: 'Der Browser löscht die Daten der App nicht von selbst.' }
      : {
          farbe: geschuetzt === false ? 'org' : '',
          titel: geschuetzt === false ? 'Anmeldung nicht geschützt' : 'Schutz der Anmeldung unbekannt',
          text:
            geschuetzt === false
              ? 'Bei wenig Speicher kann der Browser die Anmeldung löschen. Hilft meist: App installieren und Erinnerungen einschalten.'
              : 'Dieser Browser sagt dazu nichts.',
        },
  ]

  return (
    <>
      <Kopf titel="Status" sub="Technischer Check der App" zurueck="/" />
      <main className="main">
        <div className="card">
          {zeilen.map((z) => (
            <StatusZeile key={z.titel} {...z} />
          ))}
        </div>
        <button className="btn ghost wide" onClick={pruefen} disabled={laeuft || fehlt.length > 0}>
          {laeuft ? 'Prüfe …' : 'Erneut prüfen'}
        </button>

        <h3>Version</h3>
        <div className="card">
          <StatusZeile farbe="" titel={`Version ${config.version}`} text={`Stand ${config.commit} · gebaut ${new Date(config.buildZeit).toLocaleString('de-DE')}`} />
          <StatusZeile
            farbe={config.umgebung === 'live' ? 'grn' : 'org'}
            titel={config.umgebung === 'live' ? 'Live-Umgebung' : config.umgebung === 'probe' ? 'Probe-App' : 'Test-Umgebung'}
            text={
              config.umgebung === 'live'
                ? 'Echte Daten'
                : config.umgebung === 'probe'
                  ? 'Kopie der echten Daten – was du hier änderst, landet nicht in der echten App'
                  : 'Nur erfundene Daten verwenden'
            }
          />
        </div>
      </main>
    </>
  )
}
