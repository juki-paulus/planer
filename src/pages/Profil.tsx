import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Kopf } from '../components/Layout'
import { ErinnerungenProfil } from '../components/Erinnerungen'
import { NeuigkeitenProfil } from '../components/Neuigkeiten'
import { ausschalten } from '../lib/push'
import { mailSchicken } from '../lib/mails'
import { Avatar, useMeldung } from '../components/Bausteine'
import { rollenText, useAnmeldung } from '../lib/anmeldung'
import { supabase } from '../lib/supabase'
import { fehlerText } from '../lib/daten'
import { geraetName } from '../lib/geraete'

type Geraet = { id: string; geraet: string | null; angemeldet_am: string; zuletzt_aktiv: string | null; dieses: boolean }

const wann = (iso: string | null) => {
  if (!iso) return '–'
  const d = new Date(iso)
  const tage = Math.floor((Date.now() - d.getTime()) / 864e5)
  const uhr = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
  if (tage < 1 && d.toDateString() === new Date().toDateString()) return `heute, ${uhr} Uhr`
  if (tage < 2 && new Date(Date.now() - 864e5).toDateString() === d.toDateString()) return `gestern, ${uhr} Uhr`
  return d.toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })
}

/** Profil → Meine Geräte: wo bin ich angemeldet? Andere Geräte einzeln abmelden. */
function MeineGeraete({ meldung }: { meldung: (t: string) => void }) {
  const [liste, setListe] = useState<Geraet[] | null>(null)
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState('')
  const laden = useCallback(async () => {
    const { data, error } = await supabase.rpc('meine_geraete')
    if (error) return setFehler(fehlerText(error))
    setListe((data ?? []) as Geraet[])
  }, [])
  useEffect(() => {
    void laden()
  }, [laden])

  return (
    <>
      <h3>Meine Geräte{liste ? ` · ${liste.length}` : ''}</h3>
      <div className="card">
        {!liste && !fehler && <div className="empty">Wird geladen …</div>}
        {fehler && <p className="fehler" style={{ margin: 12 }}>{fehler}</p>}
        {liste?.map((g) => (
          <div className="row" key={g.id}>
            <div className="grow">
              <span className="t">
                {geraetName(g.geraet)} {g.dieses && <span className="chip grn">dieses Gerät</span>}
              </span>
              <span className="meta">
                <span>angemeldet {wann(g.angemeldet_am)}</span>
                {!g.dieses && <span>zuletzt aktiv {wann(g.zuletzt_aktiv)}</span>}
              </span>
            </div>
            {!g.dieses && (
              <button
                className="btn sm ghost"
                disabled={!!laeuft}
                onClick={async () => {
                  setLaeuft(g.id)
                  const { error } = await supabase.rpc('geraet_abmelden', { p_id: g.id })
                  setLaeuft('')
                  if (error) return meldung(fehlerText(error))
                  meldung(`${geraetName(g.geraet)} ist abgemeldet. Erinnerungen gehen dort nicht mehr hin.`)
                  await laden()
                }}
              >
                {laeuft === g.id ? '…' : 'Abmelden'}
              </button>
            )}
          </div>
        ))}
      </div>
      <p className="meta" style={{ display: 'block', margin: '8px 4px' }}>
        Bei jeder neuen Anmeldung bekommst du eine Mail. Warst du das nicht, tippst du dort auf den Link, und alle Geräte
        werden abgemeldet. Ein abgemeldetes Gerät sieht spätestens nach einer Stunde nichts mehr.
      </p>
    </>
  )
}

export function Profil() {
  const { ich, abmelden } = useAnmeldung()
  const [laeuft, setLaeuft] = useState(false)
  const [meldung, zeigeMeldung] = useMeldung()
  const [geraeteStand, setGeraeteStand] = useState(0)
  if (!ich) return null

  return (
    <>
      <Kopf titel="Profil" sub={rollenText(ich)} zurueck="/" />
      <main className="main">
        <div className="card">
          <div className="row">
            <Avatar id={ich.id} name={ich.name} />
            <div className="grow">
              <span className="t">{ich.name}</span>
              <div className="meta">
                <span style={{ overflowWrap: 'anywhere' }}>{ich.email ?? 'keine E-Mail-Adresse eingetragen'}</span>
              </div>
            </div>
          </div>
        </div>
        <p className="meta" style={{ display: 'block', margin: '8px 4px' }}>
          Name oder Adresse falsch? Sag der Leitung Bescheid, sie kann beides unter „Mitglieder“ ändern.
        </p>

        <ErinnerungenProfil meldung={zeigeMeldung} />

        <NeuigkeitenProfil />

        {ich.istLeitung && (
          <>
            <h3>Mailversand</h3>
            <div className="card note">
              <p style={{ margin: 0 }}>
                Ansprechpersonen von außen bekommen Mails aus dem JuKi-Postfach (Technik angenommen, geplant, abgelehnt,
                Rückfragen, Leih-Protokoll). Hier kannst du prüfen, ob der Versand klappt.
              </p>
              <button
                className="btn ghost wide"
                disabled={laeuft}
                onClick={async () => {
                  setLaeuft(true)
                  const m = await mailSchicken({ aktion: 'test' })
                  setLaeuft(false)
                  zeigeMeldung(m.ok ? m.meldung : m.fehler)
                }}
              >
                Probe-Mail an mich schicken
              </button>
            </div>
          </>
        )}

        <MeineGeraete key={geraeteStand} meldung={zeigeMeldung} />

        <h3>Anmeldung</h3>
        <div className="card note">
          <p style={{ margin: 0 }}>
            Du bleibst auf diesem Gerät angemeldet. Auf einem anderen Handy angemeldet, das du nicht mehr nutzt (oder das
            weg ist)? Dann melde es hier ab.
          </p>
          <button
            className="btn ghost wide"
            disabled={laeuft}
            onClick={async () => {
              setLaeuft(true)
              await abmelden('others')
              setLaeuft(false)
              setGeraeteStand((n) => n + 1)
              zeigeMeldung('Alle anderen Geräte sind abgemeldet. Hier bleibst du angemeldet.')
            }}
          >
            Auf allen anderen Geräten abmelden
          </button>
          <button
            className="btn no wide"
            disabled={laeuft}
            onClick={async () => {
              // Erinnerungen dieses Geräts gehören dann niemandem mehr (z. B. geliehenes Handy)
              setLaeuft(true)
              await ausschalten().catch(() => undefined)
              await abmelden('local')
            }}
          >
            Auf diesem Gerät abmelden
          </button>
        </div>

        <Link to="/status" className="btn ghost wide">
          Status und Version
        </Link>
      </main>
      {meldung}
    </>
  )
}
