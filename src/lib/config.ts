// Alle Einstellungen an einer Stelle. Werte kommen aus .env (bzw. später aus dem Veröffentlichungs-Ablauf).

export const config = {
  supabaseUrl: import.meta.env.VITE_SUPABASE_URL ?? '',
  supabaseKey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '',
  // test = erfundene Daten, live = echte App, probe = Probe-App (Kopie der echten Daten zum Ausprobieren vor dem Merge)
  umgebung: (import.meta.env.VITE_UMGEBUNG ?? 'test') as 'test' | 'live' | 'probe',
  version: __APP_VERSION__,
  commit: __COMMIT__,
  buildZeit: __BUILD_ZEIT__,
}

export const istTest = config.umgebung === 'test'
export const istProbe = config.umgebung === 'probe'

/**
 * Name für Einträge im Speicher des Browsers (localStorage). Probe-App und echte App laufen unter derselben
 * Adresse (juki-paulus.github.io) und teilen sich diesen Speicher – die Probe bekommt deshalb eigene Namen.
 */
export const speicherName = (name: string) => (istProbe ? `probe.${name}` : name)

/** Liefert eine Liste fehlender Einstellungen (leer = alles da). */
export function fehlendeEinstellungen(): string[] {
  const fehlt: string[] = []
  if (!config.supabaseUrl) fehlt.push('VITE_SUPABASE_URL')
  if (!config.supabaseKey) fehlt.push('VITE_SUPABASE_PUBLISHABLE_KEY')
  // Schutz: Ein geheimer Schlüssel darf nie in der App landen
  if (config.supabaseKey.startsWith('sb_secret_') || config.supabaseKey.includes('service_role')) {
    fehlt.push('Achtung: Statt des öffentlichen wurde ein GEHEIMER Schlüssel eingetragen!')
  }
  return fehlt
}
