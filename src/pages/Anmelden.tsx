import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { abmeldehinweis, supabase } from '../lib/supabase'
import { speicherName } from '../lib/config'
import { Icon } from '../components/Icon'
import { LogoMarke, UmgebungsSchild } from '../components/Bausteine'
import { funktionsFehler } from '../lib/anmeldung'
import { imBrowserOeffnen, istIphoneImBrowser, miniBrowser } from '../lib/geraete'

const WARTEZEIT = 60 // Sekunden bis zum nächsten Code (wie in Supabase eingestellt)
// Der Code hat 8 Ziffern. Angenommen werden 6–10, damit die Anmeldung auch klappt, wenn die Länge
// in Supabase einmal kurz anders ist als in der App (z. B. direkt nach einer Umstellung).
const CODE_LAENGE = 8
const codeGueltig = (c: string) => c.length >= 6 && c.length <= 10

export function Anmelden() {
  const [schritt, setSchritt] = useState<'email' | 'code' | 'gast'>('email')
  const [gastCode, setGastCode] = useState('')
  const [email, setEmail] = useState(() => localStorage.getItem(speicherName('juki-letzte-email')) ?? '')
  const [code, setCode] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const [fehler, setFehler] = useState('')
  const [warten, setWarten] = useState(0)
  const codeFeld = useRef<HTMLInputElement>(null)
  // iPhone im Browser: Die App auf dem Home-Bildschirm hat eine eigene Anmeldung → erst installieren
  // Eingebauter Browser einer anderen App (z. B. Link aus Gmail): eigene Anmeldung, kein Installieren möglich
  const [mini, setMini] = useState(() => miniBrowser())
  const [kopiert, setKopiert] = useState(false)
  const [iphoneHinweis, setIphoneHinweis] = useState(() => !miniBrowser() && istIphoneImBrowser())
  // Warst du hier angemeldet und wurdest abgemeldet, ohne selbst auf „Abmelden“ zu tippen?
  const [abgemeldet] = useState(() => abmeldehinweis())

  const zumCode = (adresse: string, wartezeit: number) => {
    localStorage.setItem(speicherName('juki-letzte-email'), adresse)
    setEmail(adresse)
    setSchritt('code')
    setCode('')
    setWarten(wartezeit)
    setTimeout(() => codeFeld.current?.focus(), 50)
  }

  useEffect(() => {
    if (warten <= 0) return
    const t = setTimeout(() => setWarten(warten - 1), 1000)
    return () => clearTimeout(t)
  }, [warten])

  const codeAnfordern = async (e?: FormEvent) => {
    e?.preventDefault()
    const adresse = email.trim().toLowerCase()
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(adresse) || adresse.endsWith('.invalid')) {
      setFehler('Bitte gib deine E-Mail-Adresse ein.')
      return
    }
    setLaeuft(true)
    setFehler('')
    const { error } = await supabase.auth.signInWithOtp({ email: adresse, options: { shouldCreateUser: false } })
    setLaeuft(false)
    // Unbekannte Adressen bekommen keinen Code, sehen aber dieselbe Meldung.
    // So kann niemand ausprobieren, welche Adressen eingetragen sind.
    if (error && error.status === 429) {
      // Meist: Für diese Adresse wurde gerade schon ein Code verschickt (z. B. vorhin im Browser).
      // Der gilt 24 Stunden – also direkt zur Code-Eingabe statt warten.
      zumCode(adresse, WARTEZEIT)
      setFehler(
        error.code === 'over_email_send_rate_limit' && !/seconds|Sekunden/i.test(error.message)
          ? 'Gerade wurden sehr viele Codes verschickt. Ein Code, den du in den letzten 24 Stunden bekommen hast, gilt noch. Sonst bitte etwas später nochmal.'
          : 'Für diese Adresse wurde gerade schon ein Code verschickt. Schau in dein Postfach (auch im Spam) – der Code gilt 24 Stunden.',
      )
      return
    }
    if (error && (error.status ?? 0) >= 500) {
      setFehler('Der Server ist gerade nicht erreichbar. Bitte später nochmal versuchen.')
      return
    }
    if (error && error.name === 'AuthRetryableFetchError') {
      setFehler('Keine Verbindung. Bist du online?')
      return
    }
    zumCode(adresse, WARTEZEIT)
  }

  const codePruefen = async (e?: FormEvent) => {
    e?.preventDefault()
    const c = code.replace(/\D/g, '')
    if (!codeGueltig(c)) {
      setFehler(`Der Code hat ${CODE_LAENGE} Ziffern.`)
      return
    }
    setLaeuft(true)
    setFehler('')
    const { error } = await supabase.auth.verifyOtp({ email, token: c, type: 'email' })
    setLaeuft(false)
    if (error) {
      setFehler(
        error.status === 429
          ? 'Zu viele Versuche. Bitte warte kurz und fordere dann einen neuen Code an.'
          : 'Der Code stimmt nicht oder ist abgelaufen.',
      )
      return
    }
    // Weiter geht es automatisch: Die Anmeldung meldet sich bei der App.
  }

  // Gast einer Gemeinde: Code prüfen lassen, dann mit dem einmaligen Schlüssel anmelden
  const gastAnmelden = async (e: FormEvent) => {
    e.preventDefault()
    if (gastCode.replace(/[^a-z0-9]/gi, '').length < 12) {
      setFehler('Bitte den ganzen Code eingeben, z. B. JUKI-7KQ2-M9XA-P4TD.')
      return
    }
    setLaeuft(true)
    setFehler('')
    const { data, error } = await supabase.functions.invoke('gaeste', { body: { aktion: 'anmelden', code: gastCode } })
    if (error || !data?.token_hash) {
      setLaeuft(false)
      setFehler(error ? await funktionsFehler(error) : 'Die Anmeldung hat nicht geklappt.')
      return
    }
    const { error: e2 } = await supabase.auth.verifyOtp({ token_hash: data.token_hash as string, type: 'magiclink' })
    setLaeuft(false)
    if (e2) setFehler('Die Anmeldung hat nicht geklappt. Bitte nochmal versuchen.')
  }

  const titel = schritt === 'email' ? 'Willkommen!' : schritt === 'gast' ? 'Gast-Zugang' : 'Schau in dein Postfach'
  const unterzeile =
    schritt === 'email'
      ? 'Melde dich mit deiner E-Mail-Adresse an'
      : schritt === 'gast'
        ? 'Für Gemeinden, die bei einer Veranstaltung mitmachen'
        : 'Wir haben dir einen Code geschickt'

  return (
    <>
      <header className="top">
        <div className="hrow">
          <span className="appn">
            <LogoMarke />
            JuKi Planer <UmgebungsSchild />
          </span>
          <Link to="/status" className="hbtn" aria-label="Status und Version">
            <Icon name="info" />
          </Link>
        </div>
        <h1>{titel}</h1>
        <div className="sub">{unterzeile}</div>
      </header>
      <main className="main">
        {schritt === 'email' && !mini && !iphoneHinweis && (
          <div className="logo-gross">
            <img src={`${import.meta.env.BASE_URL}logo.png`} alt="Logo der JuKi Paulus" width={570} height={640} />
          </div>
        )}
        {mini && (
          <div className="card note hinweis-iphone">
            <b>Bitte im {mini.system === 'android' ? 'Chrome-Browser' : 'Safari-Browser'} öffnen</b>
            <p style={{ margin: '6px 0 0' }}>
              Du bist im eingebauten Browser von {mini.app}. Der hat eine <b>eigene Anmeldung</b>, und die App lässt sich von
              hier nicht aufs Handy holen. Meldest du dich hier an, musst du es nachher nochmal tun.
            </p>
            <a className="btn wide" style={{ display: 'flex', justifyContent: 'center', textDecoration: 'none' }} href={imBrowserOeffnen(mini.system)}>
              In {mini.system === 'android' ? 'Chrome' : 'Safari'} öffnen
            </a>
            <p className="meta" style={{ display: 'block', margin: '8px 0 0' }}>
              Klappt nicht? {mini.system === 'android' ? 'Oben rechts auf ⋮ tippen → „In Chrome öffnen“ bzw. „Im Browser öffnen“.' : 'Unten rechts auf das Safari-Symbol (Kompass) oder ⋯ → „In Safari öffnen“ tippen.'}{' '}
              Oder den Link kopieren und im Browser einfügen:
            </p>
            <button
              type="button"
              className="btn ghost wide"
              onClick={() => {
                void navigator.clipboard
                  ?.writeText(location.href)
                  .then(() => setKopiert(true))
                  .catch(() => setKopiert(false))
              }}
            >
              {kopiert ? 'Link kopiert ✓' : 'Link kopieren'}
            </button>
            <button type="button" className="btn ghost wide" onClick={() => setMini(null)}>
              Trotzdem hier anmelden
            </button>
          </div>
        )}
        {schritt === 'email' && !mini && iphoneHinweis && (
          <div className="card note hinweis-iphone">
            <b>Erst die App aufs iPhone holen</b>
            <p style={{ margin: '6px 0 0' }}>
              Du bist gerade im Browser. Die App auf dem Home-Bildschirm hat eine <b>eigene Anmeldung</b> – meldest du dich
              hier an, musst du es dort nochmal tun.
            </p>
            <ol style={{ margin: '8px 0 0', paddingLeft: 20 }}>
              <li>
                Unten auf <b>Teilen</b> tippen (Quadrat mit Pfeil nach oben)
              </li>
              <li>
                <b>„Zum Home-Bildschirm“</b> wählen und „Hinzufügen“
              </li>
              <li>Die App auf dem Home-Bildschirm öffnen und <b>dort</b> anmelden</li>
            </ol>
            <p className="meta" style={{ display: 'block', margin: '8px 0 0' }}>
              Kein „Zum Home-Bildschirm“ zu finden? Dann bist du wahrscheinlich im Browser einer anderen App (z. B. Gmail): Tippe auf
              das Safari-Symbol bzw. „In Safari öffnen“ und mach es dort.
            </p>
            <button type="button" className="btn ghost wide" onClick={() => setIphoneHinweis(false)}>
              Trotzdem hier im Browser anmelden
            </button>
          </div>
        )}
        {abgemeldet && schritt === 'email' && !mini && (
          <div className="card note">
            <b>Du wurdest auf diesem Gerät abgemeldet</b>
            <p className="meta" style={{ display: 'block', margin: '6px 0 0' }}>
              Bitte melde dich einfach neu an. Passiert das öfter, sag der JuKi-Leitung Bescheid und nenne diese Zeile:
            </p>
            <p className="meta" style={{ display: 'block', margin: '6px 0 0', fontFamily: 'monospace' }}>
              {abgemeldet.zeit ? abgemeldet.zeit.toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) + ' · ' : ''}
              {abgemeldet.grund}
            </p>
          </div>
        )}
        {schritt === 'gast' ? (
          <form className="card form" onSubmit={gastAnmelden} noValidate>
            <label>
              Zugangscode eurer Gemeinde
              <input
                className="code gastcode"
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                placeholder="JUKI-XXXX-XXXX-XXXX"
                value={gastCode}
                maxLength={24}
                onChange={(e) => {
                  setGastCode(e.target.value.toUpperCase())
                  setFehler('')
                }}
                autoFocus
              />
            </label>
            {fehler && <p className="fehler" role="alert">{fehler}</p>}
            <button className="btn" disabled={laeuft}>
              {laeuft ? 'Prüfe …' : 'Als Gast anmelden'}
            </button>
            <p className="meta" style={{ display: 'block', margin: 0 }}>
              Den Code bekommt ihr von der JuKi. Damit seht ihr die Veranstaltungen, zu denen eure Gemeinde eingeladen ist.
            </p>
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                setSchritt('email')
                setFehler('')
              }}
            >
              Zurück zur Anmeldung mit E-Mail
            </button>
          </form>
        ) : schritt === 'email' ? (
          <form className="card form" onSubmit={codeAnfordern} noValidate>
            <label>
              E-Mail-Adresse
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="off"
                placeholder="name@beispiel.de"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoFocus
              />
            </label>
            {fehler && <p className="fehler" role="alert">{fehler}</p>}
            <button className="btn" disabled={laeuft}>
              {laeuft ? 'Einen Moment …' : 'Code anfordern'}
            </button>
            <p className="meta" style={{ display: 'block', margin: 0 }}>
              Kein Passwort nötig. Du bekommst einen 8-stelligen Code per Mail. Die App ist nur für eingeladene Leute
              der JuKi Paulus.
            </p>
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                const adresse = email.trim().toLowerCase()
                if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(adresse)) return setFehler('Gib zuerst deine E-Mail-Adresse ein.')
                setFehler('')
                zumCode(adresse, 0)
              }}
            >
              Code schon per Mail bekommen? Hier eingeben
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                setSchritt('gast')
                setFehler('')
              }}
            >
              Gast einer Gemeinde? Mit Zugangscode anmelden
            </button>
          </form>
        ) : (
          <form className="card form" onSubmit={codePruefen} noValidate>
            <p style={{ margin: 0 }}>
              Wenn <b style={{ overflowWrap: 'anywhere' }}>{email}</b> bei uns eingetragen ist, kommt gleich ein Code. Schau
              auch im Spam-Ordner nach.
            </p>
            <label>
              Code
              <input
                ref={codeFeld}
                className="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={10}
                placeholder="12345678"
                value={code}
                onChange={(e) => {
                  const c = e.target.value.replace(/\D/g, '').slice(0, 10)
                  setCode(c)
                  setFehler('')
                }}
              />
            </label>
            {fehler && <p className="fehler" role="alert">{fehler}</p>}
            <button className="btn" disabled={laeuft || !codeGueltig(code)}>
              {laeuft ? 'Prüfe …' : 'Anmelden'}
            </button>
            <div className="act2">
              <button type="button" className="btn ghost" disabled={laeuft || warten > 0} onClick={() => void codeAnfordern()}>
                {warten > 0 ? `Neuer Code in ${warten} s` : 'Neuen Code schicken'}
              </button>
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  setSchritt('email')
                  setFehler('')
                }}
              >
                Andere Adresse
              </button>
            </div>
          </form>
        )}
      </main>
    </>
  )
}
