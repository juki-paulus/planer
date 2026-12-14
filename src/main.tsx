import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles/app.css'
import { istProbe } from './lib/config'

// Die Probe-App liegt unter /planer/probe/. Ruft man dort eine Unterseite direkt auf (z. B. nach dem Neuladen,
// bevor die Probe auf dem Gerät gespeichert ist), liefert GitHub Pages die echte App aus – dann zur Probe wechseln.
const probePfad = `${import.meta.env.BASE_URL}probe/`
if (!istProbe && location.pathname.startsWith(probePfad) && location.pathname !== probePfad) {
  location.replace(probePfad)
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
