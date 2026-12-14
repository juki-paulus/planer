import { useEffect, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Layout } from './components/Layout'
import { UpdateHinweis } from './components/UpdateHinweis'
import { AnmeldungProvider, useAnmeldung } from './lib/anmeldung'
import { Heute } from './pages/Heute'
import { NichtGefunden } from './pages/Platzhalter'
import { Technik } from './pages/Technik'
import { Veranstaltungen } from './pages/Veranstaltungen'
import { VeranstaltungDetail } from './pages/VeranstaltungDetail'
import { Mitglieder } from './pages/Mitglieder'
import { Profil } from './pages/Profil'
import { Status } from './pages/Status'
import { Anmelden } from './pages/Anmelden'
import { KeinZugang } from './pages/KeinZugang'
import { GastBereich } from './pages/Gast'
import { NichtIch } from './pages/NichtIch'
import { Papierkorb } from './pages/Papierkorb'
import { Aufgaben } from './pages/Aufgaben'
import { KeineVerbindung } from './pages/KeineVerbindung'

/** Ladeanzeige; dauert es länger (Handy kommt aus dem Schlaf, Netz noch nicht da), sagen wir das */
function Laden() {
  const [lange, setLange] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setLange(true), 6000)
    return () => clearTimeout(t)
  }, [])
  return (
    <div className="shell">
      <div className="empty" style={{ marginTop: '30vh' }}>
        JuKi Planer wird geladen …
        {lange && (
          <p className="meta" style={{ display: 'block', marginTop: 12 }}>
            Das dauert gerade länger. Wahrscheinlich ist das Netz noch nicht da. Du bleibst angemeldet.
          </p>
        )}
      </div>
    </div>
  )
}

function Seiten() {
  const { laedt, keineVerbindung, sitzung, ich, gast } = useAnmeldung()
  const { pathname } = useLocation()

  // Link „Das war ich nicht“ aus der Warnmail: geht immer, angemeldet oder nicht
  if (pathname.replace(/\/$/, '') === '/nicht-ich') {
    return (
      <div className="shell">
        <NichtIch />
      </div>
    )
  }

  if (laedt) return <Laden />

  // Angemeldet, aber gerade kein Netz: nicht die Anmeldeseite zeigen (die Anmeldung ist noch da)
  if (keineVerbindung) {
    return (
      <div className="shell">
        <Routes>
          <Route path="status" element={<Status />} />
          <Route path="*" element={<KeineVerbindung />} />
        </Routes>
        <UpdateHinweis />
      </div>
    )
  }

  // Gast einer Gemeinde (Zugangscode): eigener, kleiner Bereich
  if (sitzung && !ich && gast) return <GastBereich />

  // Nicht angemeldet: nur Anmelden und Status (zum Prüfen der Verbindung)
  if (!sitzung || !ich) {
    return (
      <div className="shell">
        <Routes>
          <Route path="status" element={<Status />} />
          <Route path="*" element={sitzung ? <KeinZugang /> : <Anmelden />} />
        </Routes>
        <UpdateHinweis />
      </div>
    )
  }

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Heute />} />
        <Route path="veranstaltungen" element={<Veranstaltungen />} />
        <Route path="veranstaltungen/:id" element={<VeranstaltungDetail />} />
        <Route path="papierkorb" element={<Papierkorb />} />
        <Route path="aufgaben" element={<Aufgaben />} />
        <Route path="technik" element={<Technik />} />
        <Route path="mitglieder" element={<Mitglieder />} />
        {/* alte Adresse (vor der Umbenennung) leitet weiter */}
        <Route path="leute" element={<Navigate to="/mitglieder" replace />} />
        <Route path="profil" element={<Profil />} />
        <Route path="status" element={<Status />} />
        <Route path="*" element={<NichtGefunden />} />
      </Route>
    </Routes>
  )
}

export function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <AnmeldungProvider>
        <Seiten />
      </AnmeldungProvider>
    </BrowserRouter>
  )
}
