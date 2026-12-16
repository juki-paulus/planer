import { NavLink, Outlet, Link } from 'react-router-dom'
import type { ReactNode } from 'react'
import { Icon, type IconName } from './Icon'
import { UpdateHinweis } from './UpdateHinweis'
import { NeuigkeitenHinweis } from './Neuigkeiten'
import { useAnmeldung } from '../lib/anmeldung'
import { Avatar, LogoMarke, UmgebungsSchild } from './Bausteine'

type NavPunkt = { pfad: string; label: string; icon: IconName; nurFuer?: 'technik' | 'leitung' }

// Untere Leiste wie im Prototyp: Technik nur für Technik (und Leitung), Mitglieder nur für die Leitung
const navigation: NavPunkt[] = [
  { pfad: '/', label: 'Heute', icon: 'home' },
  { pfad: '/veranstaltungen', label: 'Veranstaltungen', icon: 'cal' },
  { pfad: '/technik', label: 'Technik', icon: 'box', nurFuer: 'technik' },
  { pfad: '/mitglieder', label: 'Mitglieder', icon: 'users', nurFuer: 'leitung' },
]

export function Layout() {
  const { ich } = useAnmeldung()
  const sichtbar = navigation.filter(
    (n) => !n.nurFuer || (n.nurFuer === 'leitung' ? ich?.istLeitung : ich?.istTechnik),
  )
  return (
    <div className="shell">
      <Outlet />
      <nav className="tabs" aria-label="Hauptnavigation">
        {sichtbar.map((n) => (
          <NavLink key={n.pfad} to={n.pfad} end={n.pfad === '/'}>
            <Icon name={n.icon} />
            {n.label}
          </NavLink>
        ))}
      </nav>
      <UpdateHinweis />
      <NeuigkeitenHinweis />
    </div>
  )
}

/** Dunkler Kopfbereich jeder Seite */
export function Kopf({ titel, sub, zurueck, aktionen }: { titel: string; sub?: ReactNode; zurueck?: string; aktionen?: ReactNode }) {
  const { ich } = useAnmeldung()
  return (
    <header className="top">
      <div className="hrow">
        {zurueck ? (
          <Link to={zurueck} className="hbtn" style={{ border: 0, background: 'none', paddingLeft: 0 }}>
            <Icon name="back" /> Zurück
          </Link>
        ) : (
          <span className="appn">
            <LogoMarke />
            JuKi Planer <UmgebungsSchild />
          </span>
        )}
        <span style={{ display: 'flex', gap: 8 }}>
          <Link to="/status" className="hbtn" aria-label="Status und Version">
            <Icon name="info" />
          </Link>
          {ich && (
            <Link to="/profil" className="profil-knopf" aria-label={`Profil von ${ich.name}`}>
              <Avatar id={ich.id} name={ich.name} />
            </Link>
          )}
        </span>
      </div>
      <h1>{titel}</h1>
      {sub && <div className="sub">{sub}</div>}
      {aktionen && <div className="hbtn-zeile">{aktionen}</div>}
    </header>
  )
}

/** Platzhalter, bis die Seite in ihrer Etappe gebaut wird */
export function KommtNoch({ etappe, was }: { etappe: number; was: string }) {
  return (
    <div className="card note">
      <div className="meta" style={{ marginTop: 0 }}>
        <span className="chip acc">Etappe {etappe}</span>
      </div>
      <p>{was}</p>
    </div>
  )
}
