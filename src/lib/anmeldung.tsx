import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { abmeldehinweisErledigt, anmeldungGespeichert, dauerhaftSpeichern, selbstAbmelden, supabase } from './supabase'

/** Die angemeldete Person mit Rolle */
export type Ich = {
  id: string
  name: string
  email: string | null
  istLeitung: boolean
  istTechnik: boolean
}

/** Angemeldet als Gast einer Gemeinde (Zugangscode) */
export type Gast = { gemeindeId: string; name: string }

type Zustand = {
  laedt: boolean
  /** Angemeldet, aber Server gerade nicht erreichbar (z. B. Handy kommt aus dem Schlaf, kein Netz) */
  keineVerbindung: boolean
  sitzung: Session | null
  ich: Ich | null
  gast: Gast | null
  neuLaden: () => Promise<void>
  abmelden: (ueberall?: 'local' | 'others' | 'global') => Promise<void>
}

const Kontext = createContext<Zustand | null>(null)

/** 'fehler' = konnte nicht laden (z. B. offline) – nicht dasselbe wie „gibt es nicht“ */
async function ladeIch(authId: string): Promise<Ich | null | 'fehler'> {
  const { data, error } = await supabase
    .from('personen')
    .select('id, name, ist_leitung, ist_technik, personen_emails(email)')
    .eq('auth_user_id', authId)
    .is('entfernt_am', null)
    .maybeSingle()
  if (error) return 'fehler'
  if (!data) return null
  const mail = data.personen_emails as unknown as { email: string } | { email: string }[] | null
  return {
    id: data.id,
    name: data.name,
    email: Array.isArray(mail) ? (mail[0]?.email ?? null) : (mail?.email ?? null),
    istLeitung: data.ist_leitung,
    istTechnik: data.ist_technik,
  }
}

/** Gast: Die eigene Gemeinde ist nur sichtbar, solange sie nicht gesperrt ist (Rechte-Regeln) */
async function ladeGast(authId: string): Promise<Gast | null | 'fehler'> {
  const { data, error } = await supabase.from('gemeinden').select('id, name').eq('auth_user_id', authId).maybeSingle()
  if (error) return 'fehler'
  return data ? { gemeindeId: data.id, name: data.name } : null
}

export function AnmeldungProvider({ children }: { children: ReactNode }) {
  const [laedt, setLaedt] = useState(true)
  const [keineVerbindung, setKeineVerbindung] = useState(false)
  const [sitzung, setSitzung] = useState<Session | null>(null)
  const [ich, setIch] = useState<Ich | null>(null)
  const [gast, setGast] = useState<Gast | null>(null)
  const ohneNetz = useRef(false)
  useEffect(() => {
    ohneNetz.current = keineVerbindung
  }, [keineVerbindung])

  const uebernehmen = useCallback(async (s: Session | null) => {
    // Keine Sitzung, aber noch eine Anmeldung gespeichert: Sie ließ sich nur gerade nicht
    // erneuern (kein Netz). Dann NICHT die Anmeldeseite zeigen, sondern „Keine Verbindung“.
    if (!s && anmeldungGespeichert()) {
      setKeineVerbindung(true)
      setLaedt(false)
      return
    }
    const person = s ? await ladeIch(s.user.id) : null
    const g = s && !person ? await ladeGast(s.user.id) : null
    if (person === 'fehler' || g === 'fehler') {
      setSitzung(s)
      setKeineVerbindung(true)
      setLaedt(false)
      return
    }
    setKeineVerbindung(false)
    setSitzung(s)
    setIch(person)
    setGast(g)
    setLaedt(false)
    if (s && (person || g)) {
      abmeldehinweisErledigt()
      void dauerhaftSpeichern()
    }
  }, [])

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => uebernehmen(data.session))
    const { data } = supabase.auth.onAuthStateChange((ereignis, s) => {
      // Nur bei echtem Wechsel neu laden (nicht bei jeder Token-Verlängerung)
      if (ereignis === 'SIGNED_IN' || ereignis === 'SIGNED_OUT' || ereignis === 'USER_UPDATED') {
        setTimeout(() => void uebernehmen(s), 0)
      } else if (s) {
        setSitzung(s)
        // Die Bibliothek hat die Anmeldung von selbst erneuert, sobald das Netz wieder da war
        if (ereignis === 'TOKEN_REFRESHED' && ohneNetz.current) setTimeout(() => void uebernehmen(s), 0)
      }
    })
    return () => data.subscription.unsubscribe()
  }, [uebernehmen])

  const neuLaden = useCallback(async () => {
    const { data } = await supabase.auth.getSession()
    await uebernehmen(data.session)
  }, [uebernehmen])

  // Ohne Verbindung: von selbst nochmal versuchen (Netz zurück, App wieder im Vordergrund, alle 15 s)
  useEffect(() => {
    if (!keineVerbindung) return
    const versuchen = () => {
      if (document.visibilityState === 'visible') void neuLaden()
    }
    const t = setInterval(versuchen, 15000)
    window.addEventListener('online', versuchen)
    document.addEventListener('visibilitychange', versuchen)
    return () => {
      clearInterval(t)
      window.removeEventListener('online', versuchen)
      document.removeEventListener('visibilitychange', versuchen)
    }
  }, [keineVerbindung, neuLaden])

  const abmelden = useCallback(
    async (scope: 'local' | 'others' | 'global' = 'local') => {
      await selbstAbmelden(scope)
      if (scope !== 'others') await uebernehmen(null)
    },
    [uebernehmen],
  )

  return (
    <Kontext.Provider value={{ laedt, keineVerbindung, sitzung, ich, gast, neuLaden, abmelden }}>{children}</Kontext.Provider>
  )
}

export function useAnmeldung(): Zustand {
  const k = useContext(Kontext)
  if (!k) throw new Error('useAnmeldung außerhalb von AnmeldungProvider')
  return k
}

/** „Leitung & Technik“, „Technik“ … */
export function rollenText(p: { istLeitung: boolean; istTechnik: boolean }): string {
  if (p.istLeitung && p.istTechnik) return 'Leitung & Technik'
  if (p.istLeitung) return 'Leitung'
  if (p.istTechnik) return 'Technik'
  return 'Mitglied'
}

/** Fehlermeldung aus der Server-Funktion lesen (deutscher Text im Feld „fehler“) */
export async function funktionsFehler(error: unknown): Promise<string> {
  const ctx = (error as { context?: Response } | null)?.context
  if (ctx && typeof ctx.json === 'function') {
    try {
      const body = (await ctx.json()) as { fehler?: string }
      if (body.fehler) return body.fehler
    } catch {
      /* keine lesbare Antwort */
    }
  }
  return 'Keine Verbindung zum Server. Bitte später nochmal versuchen.'
}
