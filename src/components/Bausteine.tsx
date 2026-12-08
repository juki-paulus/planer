import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { istProbe, istTest } from '../lib/config'

// Farben für die runden Namens-Kreise (aus dem Prototyp)
const FARBEN = ['#c8104f', '#1f8a5b', '#5c6470', '#3b6fd8', '#b5651d', '#7a4fc4', '#0f7f8c', '#8a6d00', '#2f6b5e', '#a0527a']

function farbe(schluessel: string): string {
  let h = 0
  for (const z of schluessel) h = (h * 31 + z.charCodeAt(0)) >>> 0
  return FARBEN[h % FARBEN.length]
}

/** Runder Kreis mit den ersten Buchstaben des Namens */
export function Avatar({ id, name, frei }: { id?: string; name?: string; frei?: boolean }) {
  if (frei) return <span className="av free" aria-hidden="true" />
  return (
    <span className="av" style={{ background: farbe(id ?? name ?? '') }} title={name} aria-hidden="true">
      {(name ?? '?').slice(0, 2)}
    </span>
  )
}

/** Formular von unten (Bottom-Sheet) wie im Prototyp */
export function Sheet({ titel, offen, schliessen, children }: { titel: string; offen: boolean; schliessen: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (offen && !d.open) d.showModal()
    if (!offen && d.open) d.close()
  }, [offen])
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-label={titel}
      onClose={schliessen}
      onClick={(e) => {
        if (e.target === ref.current) schliessen() // Tipp auf den dunklen Hintergrund
      }}
    >
      <div className="sheet-innen">
        <h2>{titel}</h2>
        {children}
      </div>
    </dialog>
  )
}

/** Kurze Meldung unten, verschwindet nach ein paar Sekunden */
export function useMeldung(): [ReactNode, (text: string) => void] {
  const [text, setText] = useState('')
  useEffect(() => {
    if (!text) return
    const t = setTimeout(() => setText(''), 4200)
    return () => clearTimeout(t)
  }, [text])
  const zeigen = useCallback((t: string) => setText(t), [])
  return [
    text ? (
      <div className="toast" role="status">
        <span className="grow">{text}</span>
      </div>
    ) : null,
    zeigen,
  ]
}

/** Datum kurz: „Mo., 24. Nov.“ */
export function datumKurz(iso: string): string {
  return new Date(iso).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' })
}

/** Schild neben dem App-Namen: „PROBE“ in der Probe-App, „TEST“ beim Entwickeln, in der echten App nichts */
export function UmgebungsSchild() {
  if (istProbe) return <span className="badge-test badge-probe" title="Kopie der echten Daten zum Ausprobieren">PROBE</span>
  if (istTest) return <span className="badge-test">TEST</span>
  return null
}

/** Kleines JuKi-Paulus-Logo im weißen Kreis (für den Kopfbereich) */
export function LogoMarke() {
  return <img className="logo-marke" src={`${import.meta.env.BASE_URL}logo-marke.png`} alt="" width={28} height={28} />
}
