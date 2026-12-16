// Veranstaltungen, Aufgaben & Co. laden (Etappe 4a)
// Die Datenbank liefert nur, was die angemeldete Person sehen darf (Row Level Security).
// Darum lädt die App einfach „alles“ – bei ca. 20 Leuten sind das wenige Hundert Zeilen.

import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'

export type Sichtbarkeit = 'alle' | 'technik' | 'eingeladene'
export type TechnikStatus = 'angefragt' | 'angenommen' | 'geplant' | 'abgelehnt'

export type Veranstaltung = {
  id: string
  titel: string
  datum: string // JJJJ-MM-TT
  /** Beginn „HH:MM“ (freiwillig, 14.12.2026); leer = ganztägig */
  beginn: string | null
  art: 'juki' | 'anfrage'
  vorlageId: string | null
  ort: string
  sichtbarkeit: Sichtbarkeit
  leitungId: string | null
  /** Hauptamtliche Begleitung (14.12.2026): zusätzlich zur Leitung, zum Überblick; bei Anfragen leer */
  begleitungId: string | null
  erstelltVon: string | null
  konzeptId: string | null
  anfrageVon: string | null
  anfrageNotiz: string | null
  helfendeGesucht: number | null
  nachbesprechung: string | null
  /** Anfragen aus dem Gast-Zugang (05.12.2026): Gemeinde, Stand (offen → verteilt/abgelehnt), Wunsch */
  anfrageGemeinde: string | null
  anfrageStatus: 'offen' | 'verteilt' | 'abgelehnt' | null
  anfrageAblehnung: string | null
  wunschTechnik: boolean
  wunschHelfende: number | null
}

/** Datei als Link oder hochgeladen, an einer Veranstaltung oder am Konzept (dann in allen Aufführungen sichtbar) */
export type Datei = {
  id: string
  veranstaltungId: string | null
  konzeptId: string | null
  titel: string
  link: string | null
  /** Hochgeladene Datei im Speicher „dateien“ (statt Link) */
  speicherPfad: string | null
  personId: string | null
  gemeindeId: string | null
  erstelltAm: string
}

export type Aufgabe = {
  id: string
  /** leer = allgemeine Aufgabe ohne Veranstaltung (14.12.2026) */
  veranstaltungId: string | null
  titel: string
  beschreibung: string | null
  personId: string | null
  gemeindeId: string | null
  faelligAm: string
  erledigtAm: string | null
}

export type TechnikAnfrage = {
  status: TechnikStatus
  zustaendigId: string | null
  beschreibung: string
  angefragtVon: string | null
  angefragtVonGemeinde: string | null
  ablehnungsgrund: string | null
}
export type Ansprechperson = { name: string | null; handy: string | null; email: string | null }

export type PersonKurz = { id: string; name: string; entfernt: boolean; istTechnik: boolean; istLeitung: boolean; hauptamtlich: boolean }
export type Vorlage = { id: string; name: string; aufgaben: { titel: string; tage: number }[]; zeitplan: number }
export type ZeitplanPunkt = { id: string; veranstaltungId: string; uhrzeit: string; was: string }
/** Termin vor (oder nach) der Veranstaltung: Probe, Planungstreffen … */
export type Termin = {
  id: string
  veranstaltungId: string
  titel: string
  datum: string
  uhrzeit: string | null // „18:30“
  ort: string | null
  notiz: string | null
  /** Wer ist dabei: Personen und Gast-Gemeinden */
  personen: string[]
  gemeinden: string[]
}

export type Daten = {
  veranstaltungen: Veranstaltung[]
  aufgaben: Aufgabe[]
  personen: Map<string, PersonKurz>
  gemeinden: Map<string, string>
  gemeindenGesperrt: Set<string>
  /** Zu welchen Veranstaltungen welche Gemeinde eingeladen ist */
  gaeste: { veranstaltungId: string; gemeindeId: string }[]
  technik: Map<string, TechnikAnfrage>
  ansprechpersonen: Map<string, Ansprechperson>
  vorOrt: { veranstaltungId: string; personId: string }[]
  helfende: { veranstaltungId: string; personId: string }[]
  /** „Ich wirke mit“ (14.12.2026): Lust mitzumachen, auch ohne eigene Aufgabe */
  mitwirkende: { veranstaltungId: string; personId: string }[]
  eingeladene: { veranstaltungId: string; personId: string }[]
  zeitplan: ZeitplanPunkt[]
  /** sortiert nach Datum und Uhrzeit */
  termine: Termin[]
  kommentarAnzahl: Map<string, number>
  /** „Ich helfe mit“: Aufgabe → Personen, die zusätzlich mithelfen */
  aufgabeHelfende: Map<string, string[]>
  konzepte: Map<string, string>
  dateien: Datei[]
}

async function ladeAlles(): Promise<Daten> {
  const [v, a, p, g, t, o, h, e, z, k, kz, df, ap, vg, tm, tt, ah, mw] = await Promise.all([
    supabase
      .from('veranstaltungen')
      .select(
        'id, titel, datum, beginn, art, vorlage_id, ort, sichtbarkeit, leitung_id, begleitung_id, erstellt_von, konzept_id, anfrage_von, anfrage_notiz, helfende_gesucht, nachbesprechung, anfrage_gemeinde, anfrage_status, anfrage_ablehnung, wunsch_technik, wunsch_helfende',
      )
      .order('datum'),
    supabase.from('aufgaben').select('id, veranstaltung_id, titel, beschreibung, person_id, gemeinde_id, faellig_am, erledigt_am').order('faellig_am'),
    supabase.from('personen').select('id, name, entfernt_am, ist_technik, ist_leitung, ist_hauptamtlich').order('name'),
    supabase.from('gemeinden').select('id, name, gesperrt').order('name'),
    supabase.from('technik_anfragen').select('veranstaltung_id, status, zustaendig_id, beschreibung, angefragt_von_person, angefragt_von_gemeinde, ablehnungsgrund'),
    supabase.from('technik_vor_ort').select('veranstaltung_id, person_id'),
    // Reihenfolge wichtig: die ersten „gesucht“ sind fest dabei, danach Ersatz (16.12.2026)
    supabase.from('helfende').select('veranstaltung_id, person_id').order('eingetragen_am').order('person_id'),
    supabase.from('veranstaltung_eingeladene').select('veranstaltung_id, person_id'),
    supabase.from('zeitplan_punkte').select('id, veranstaltung_id, uhrzeit, was').order('uhrzeit'),
    supabase.from('kommentare').select('aufgabe_id'),
    supabase.from('konzepte').select('id, name'),
    supabase.from('dateien').select('id, veranstaltung_id, konzept_id, titel, link, speicher_pfad, person_id, gemeinde_id, erstellt_am').order('erstellt_am'),
    // Kontaktdaten von außen: nur Technik, Leitung, wer eingetragen hat und die Veranstaltungsleitung
    supabase.from('ansprechpersonen').select('veranstaltung_id, name, handy, email'),
    supabase.from('veranstaltung_gemeinden').select('veranstaltung_id, gemeinde_id'),
    supabase.from('termine').select('id, veranstaltung_id, titel, datum, uhrzeit, ort, notiz').order('datum').order('uhrzeit', { nullsFirst: true }),
    supabase.from('termin_teilnahmen').select('termin_id, person_id, gemeinde_id').order('eingetragen_am'),
    supabase.from('aufgabe_helfende').select('aufgabe_id, person_id').order('eingetragen_am'),
    supabase.from('mitwirkende').select('veranstaltung_id, person_id').order('eingetragen_am'),
  ])
  const fehler = [v, a, p, g, t, o, h, e, z, k, kz, df, ap, vg, tm, tt, ah, mw].find((x) => x.error)
  if (fehler?.error) throw fehler.error

  const paare = (rows: { veranstaltung_id: string; person_id: string }[] | null) =>
    (rows ?? []).map((r) => ({ veranstaltungId: r.veranstaltung_id, personId: r.person_id }))
  const kommentarAnzahl = new Map<string, number>()
  for (const r of k.data ?? []) kommentarAnzahl.set(r.aufgabe_id, (kommentarAnzahl.get(r.aufgabe_id) ?? 0) + 1)
  const aufgabeHelfende = new Map<string, string[]>()
  for (const r of ah.data ?? []) aufgabeHelfende.set(r.aufgabe_id, [...(aufgabeHelfende.get(r.aufgabe_id) ?? []), r.person_id])

  return {
    veranstaltungen: (v.data ?? []).map((r) => ({
      id: r.id,
      titel: r.titel,
      datum: r.datum,
      beginn: r.beginn ? String(r.beginn).slice(0, 5) : null,
      art: r.art,
      vorlageId: r.vorlage_id,
      ort: r.ort,
      sichtbarkeit: r.sichtbarkeit,
      leitungId: r.leitung_id,
      begleitungId: r.begleitung_id,
      erstelltVon: r.erstellt_von,
      konzeptId: r.konzept_id,
      anfrageVon: r.anfrage_von,
      anfrageNotiz: r.anfrage_notiz,
      helfendeGesucht: r.helfende_gesucht,
      nachbesprechung: r.nachbesprechung,
      anfrageGemeinde: r.anfrage_gemeinde,
      anfrageStatus: r.anfrage_status,
      anfrageAblehnung: r.anfrage_ablehnung,
      wunschTechnik: r.wunsch_technik === true,
      wunschHelfende: r.wunsch_helfende,
    })),
    aufgaben: (a.data ?? []).map((r) => ({
      id: r.id,
      veranstaltungId: r.veranstaltung_id,
      titel: r.titel,
      beschreibung: r.beschreibung,
      personId: r.person_id,
      gemeindeId: r.gemeinde_id,
      faelligAm: r.faellig_am,
      erledigtAm: r.erledigt_am,
    })),
    personen: new Map((p.data ?? []).map((r) => [r.id, {
        id: r.id,
        name: r.name,
        entfernt: !!r.entfernt_am,
        istTechnik: r.ist_technik,
        istLeitung: r.ist_leitung,
        hauptamtlich: r.ist_hauptamtlich,
      }])),
    gemeinden: new Map((g.data ?? []).map((r) => [r.id, r.name])),
    gemeindenGesperrt: new Set((g.data ?? []).filter((r) => r.gesperrt).map((r) => r.id)),
    gaeste: (vg.data ?? []).map((r) => ({ veranstaltungId: r.veranstaltung_id, gemeindeId: r.gemeinde_id })),
    technik: new Map(
      (t.data ?? []).map((r) => [
        r.veranstaltung_id,
        {
          status: r.status,
          zustaendigId: r.zustaendig_id,
          beschreibung: r.beschreibung,
          angefragtVon: r.angefragt_von_person,
          angefragtVonGemeinde: r.angefragt_von_gemeinde,
          ablehnungsgrund: r.ablehnungsgrund,
        },
      ]),
    ),
    ansprechpersonen: new Map((ap.data ?? []).map((r) => [r.veranstaltung_id, { name: r.name, handy: r.handy, email: r.email }])),
    vorOrt: paare(o.data),
    helfende: paare(h.data),
    mitwirkende: paare(mw.data),
    eingeladene: paare(e.data),
    zeitplan: (z.data ?? []).map((r) => ({ id: r.id, veranstaltungId: r.veranstaltung_id, uhrzeit: String(r.uhrzeit).slice(0, 5), was: r.was })),
    termine: (tm.data ?? []).map((r) => {
      const dabei = (tt.data ?? []).filter((x) => x.termin_id === r.id)
      return {
        id: r.id,
        veranstaltungId: r.veranstaltung_id,
        titel: r.titel,
        datum: r.datum,
        uhrzeit: r.uhrzeit ? String(r.uhrzeit).slice(0, 5) : null,
        ort: r.ort,
        notiz: r.notiz,
        personen: dabei.map((x) => x.person_id).filter((x): x is string => !!x),
        gemeinden: dabei.map((x) => x.gemeinde_id).filter((x): x is string => !!x),
      }
    }),
    kommentarAnzahl,
    aufgabeHelfende,
    konzepte: new Map((kz.data ?? []).map((r) => [r.id, r.name])),
    dateien: (df.data ?? []).map((r) => ({
      id: r.id,
      veranstaltungId: r.veranstaltung_id,
      konzeptId: r.konzept_id,
      titel: r.titel,
      link: r.link,
      speicherPfad: r.speicher_pfad,
      personId: r.person_id,
      gemeindeId: r.gemeinde_id,
      erstelltAm: r.erstellt_am,
    })),
  }
}

/**
 * Lädt alle sichtbaren Daten. Lädt automatisch neu, wenn die App wieder in den Vordergrund kommt
 * (z. B. nach dem Wechsel aus WhatsApp), damit man nicht auf alten Ständen arbeitet.
 */
export function useDaten() {
  const [daten, setDaten] = useState<Daten | null>(null)
  const [fehler, setFehler] = useState(false)

  const laden = useCallback(async () => {
    try {
      setDaten(await ladeAlles())
      setFehler(false)
    } catch {
      setFehler(true)
    }
  }, [])

  useEffect(() => {
    void laden()
    const sichtbar = () => {
      if (document.visibilityState === 'visible') void laden()
    }
    document.addEventListener('visibilitychange', sichtbar)
    return () => document.removeEventListener('visibilitychange', sichtbar)
  }, [laden])

  return { daten, fehler, laden }
}

export async function ladeVorlagen(): Promise<Vorlage[]> {
  const { data } = await supabase
    .from('vorlagen')
    .select('id, name, standard_zeitplan, vorlage_aufgaben(titel, tage_relativ, reihenfolge)')
    .order('reihenfolge')
  return (data ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    zeitplan: Array.isArray(r.standard_zeitplan) ? r.standard_zeitplan.length : 0,
    aufgaben: ((r.vorlage_aufgaben ?? []) as { titel: string; tage_relativ: number; reihenfolge: number }[])
      .sort((x, y) => x.reihenfolge - y.reihenfolge)
      .map((x) => ({ titel: x.titel, tage: x.tage_relativ })),
  }))
}

// ---------------------------------------------------------------------------
// Rechte (genau wie in der Datenbank; die Datenbank prüft trotzdem jedes Mal selbst)
// ---------------------------------------------------------------------------

export type IchKurz = { id: string; istLeitung: boolean; istTechnik: boolean }

/** Von welcher Gemeinde kommt die Anfrage? (selbst gestellt oder von der JuKi für sie eingetragen) */
export const anfrageGemeinde = (v: Veranstaltung, d: Daten) => v.anfrageGemeinde ?? d.technik.get(v.id)?.angefragtVonGemeinde ?? null

/** Leitung oder Veranstaltungsleitung: Aufgaben verteilen, Zeitplan, Datum, Sichtbarkeit … */
export const darfVerwalten = (v: Veranstaltung, ich: IchKurz) => ich.istLeitung || v.leitungId === ich.id
/** Ort, Zeitplan und Termine: zusätzlich die Technik, wenn es eine Technik-Anfrage gibt */
export const darfZeitplan = (v: Veranstaltung, d: Daten, ich: IchKurz) => darfVerwalten(v, ich) || (ich.istTechnik && d.technik.has(v.id))

// ---------------------------------------------------------------------------
// Datum (immer als Kalendertag, ohne Zeitzonen-Überraschungen)
// ---------------------------------------------------------------------------

const tag = (iso: string) => new Date(iso.slice(0, 10) + 'T12:00:00')
export const isoVon = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const heute = () => isoVon(new Date())
export const plusTage = (iso: string, n: number) => {
  const d = tag(iso)
  d.setDate(d.getDate() + n)
  return isoVon(d)
}
/** Tage bis zum Datum (negativ = vorbei) */
export const tageBis = (iso: string) => Math.round((tag(iso).getTime() - tag(heute()).getTime()) / 864e5)

/** „Sa., 20. Dez.“ */
export const datumKurz = (iso: string) => tag(iso).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' })
/** „So., 20. Dez.“, aus anderen Jahren „So., 30. Nov. 2025“ */
export const datumKurzJahr = (iso: string) =>
  iso.slice(0, 4) === heute().slice(0, 4)
    ? datumKurz(iso)
    : tag(iso).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
/** „Samstag, 20. Dezember“ */
export const datumLang = (iso: string) => tag(iso).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })
/** „20. Dez. 2026“ */
export const datumMitJahr = (iso: string) => tag(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' })
export const tagUndMonat = (iso: string) => {
  const d = tag(iso)
  return { tag: d.getDate(), monat: d.toLocaleDateString('de-DE', { month: 'short' }) }
}

/** „heute“, „morgen“, „in 12 Tagen“, „vorbei“ */
export const abstandText = (iso: string) => {
  const d = tageBis(iso)
  return d < 0 ? 'vorbei' : d === 0 ? 'heute' : d === 1 ? 'morgen' : `in ${d} Tagen`
}

/** Text zur Deadline einer Aufgabe */
export const faelligText = (iso: string) => {
  const d = tageBis(iso)
  if (d < 0) return d === -1 ? 'seit gestern überfällig' : `${-d} Tage überfällig`
  if (d === 0) return 'heute fällig'
  if (d === 1) return 'morgen fällig'
  return d > 7 ? datumKurz(iso) : `in ${d} Tagen`
}
export const faelligFarbe = (iso: string) => {
  const d = tageBis(iso)
  return d < 0 ? 'red' : d <= 3 ? 'org' : ''
}

export const SICHTBARKEIT: Record<Sichtbarkeit, string> = {
  alle: 'Alle in der JuKi',
  technik: 'Nur Technik',
  eingeladene: 'Nur Eingeladene',
}
export const TECHNIK_STATUS: Record<TechnikStatus, [string, string]> = {
  angefragt: ['org', 'Technik angefragt'],
  angenommen: ['acc', 'Technik angenommen'],
  geplant: ['grn', 'Technik geplant'],
  abgelehnt: ['red', 'Technik abgelehnt'],
}

/** Fehlermeldung der Datenbank in verständliches Deutsch */
export function fehlerText(error: { code?: string; message?: string } | null): string {
  if (!error) return ''
  // Eigene Meldungen der Datenbank-Regeln sind schon deutsch
  if ((error.code === 'P0001' || error.code === '42501') && error.message && !error.message.startsWith('new row')) return error.message
  if (error.code === '42501') return 'Das darfst du hier leider nicht.'
  return 'Das hat nicht geklappt. Bitte nochmal versuchen.'
}

// ---------------------------------------------------------------------------
// Technik-Bestand (Etappe 5b): nur für Technik und Leitung sichtbar (Regeln in der Datenbank)
// ---------------------------------------------------------------------------

export const KATEGORIEN = ['Ton', 'Licht', 'Video', 'Kabel', 'Sonstiges'] as const
export type Kategorie = (typeof KATEGORIEN)[number]

export type Teil = {
  id: string
  name: string
  kategorie: Kategorie
  anzahl: number
  notiz: string | null
  /** bei der letzten Inventur nicht gefunden */
  fehlt: number
  geprueftAm: string | null
}
export type Defekt = {
  id: string
  teilId: string
  beschreibung: string | null
  fotoPfad: string | null
  gemeldetVon: string | null
  gemeldetAm: string
  repariertAm: string | null
}
export type Reservierung = {
  veranstaltungId: string
  teilId: string
  anzahl: number
  datum: string
  titel: string
  gepackt: boolean
  raus: boolean
  zurueck: boolean
  beschaedigt: boolean
}
export type Bestand = {
  teile: Teil[]
  defekte: Defekt[]
  reservierungen: Reservierung[]
  inventur: {
    id: string
    gestartetAm: string
    geprueft: Set<string>
    /** „Stimmt nicht“: gefundene Anzahl und Grund je Teil */
    abweichung: Map<string, { gefunden: number; grund: string | null }>
  } | null
}

async function ladeBestand(): Promise<Bestand> {
  const [t, df, r, inv] = await Promise.all([
    supabase.from('teile').select('id, name, kategorie, anzahl, notiz, fehlt, geprueft_am'),
    supabase.from('defekte').select('id, teil_id, beschreibung, foto_pfad, gemeldet_von, gemeldet_am, repariert_am').order('gemeldet_am', { ascending: false }),
    supabase.from('reservierungen').select('veranstaltung_id, teil_id, anzahl, gepackt, raus, zurueck, beschaedigt, veranstaltungen(datum, titel)'),
    supabase.from('inventuren').select('id, gestartet_am, inventur_pruefungen(teil_id, gefunden, grund)').is('abgeschlossen_am', null),
  ])
  const fehler = [t, df, r, inv].find((x) => x.error)
  if (fehler?.error) throw fehler.error
  const offen = (inv.data ?? [])[0]
  return {
    // Natürlich sortiert: „XLR 2,5m“ vor „XLR 10m“
    teile: (t.data ?? [])
      .map((x) => ({
        id: x.id,
        name: x.name,
        kategorie: x.kategorie,
        anzahl: x.anzahl,
        notiz: x.notiz,
        fehlt: x.fehlt ?? 0,
        geprueftAm: x.geprueft_am,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true })),
    defekte: (df.data ?? []).map((x) => ({
      id: x.id,
      teilId: x.teil_id,
      beschreibung: x.beschreibung,
      fotoPfad: x.foto_pfad,
      gemeldetVon: x.gemeldet_von,
      gemeldetAm: x.gemeldet_am,
      repariertAm: x.repariert_am,
    })),
    reservierungen: (r.data ?? []).map((x) => {
      const v = (Array.isArray(x.veranstaltungen) ? x.veranstaltungen[0] : x.veranstaltungen) as { datum: string; titel: string } | null
      return {
        veranstaltungId: x.veranstaltung_id,
        teilId: x.teil_id,
        anzahl: x.anzahl,
        datum: v?.datum ?? '',
        titel: v?.titel ?? '',
        gepackt: x.gepackt,
        raus: x.raus,
        zurueck: x.zurueck,
        beschaedigt: x.beschaedigt,
      }
    }),
    inventur: offen
      ? {
          id: offen.id,
          gestartetAm: offen.gestartet_am,
          geprueft: new Set(((offen.inventur_pruefungen ?? []) as { teil_id: string }[]).map((p) => p.teil_id)),
          abweichung: new Map(
            ((offen.inventur_pruefungen ?? []) as { teil_id: string; gefunden: number | null; grund: string | null }[])
              .filter((p) => p.gefunden !== null)
              .map((p) => [p.teil_id, { gefunden: p.gefunden as number, grund: p.grund }]),
          ),
        }
      : null,
  }
}

/** Bestand laden (aktiv = false: gar nicht erst laden, z. B. für Mitglieder ohne Technik-Rolle) */
export function useBestand(aktiv = true) {
  const [bestand, setBestand] = useState<Bestand | null>(null)
  const [fehler, setFehler] = useState(false)
  const laden = useCallback(async () => {
    if (!aktiv) return
    try {
      setBestand(await ladeBestand())
      setFehler(false)
    } catch {
      setFehler(true)
    }
  }, [aktiv])
  useEffect(() => {
    void laden()
  }, [laden])
  return { bestand, fehler, laden }
}

/**
 * Wie viele Stück eines Teils sind an einem Tag noch frei? (genau wie die Schutz-Regel in der Datenbank:
 * Anzahl − offene Defekte − was andere Veranstaltungen am selben Tag verplant haben, abgelehnte zählen nicht)
 */
export function freiAmTag(b: Bestand, d: Daten, teil: Teil, datum: string, ausser?: string) {
  const andere = b.reservierungen.filter(
    (r) => r.teilId === teil.id && r.datum === datum && r.veranstaltungId !== ausser && d.technik.get(r.veranstaltungId)?.status !== 'abgelehnt',
  )
  const belegt = andere.reduce((n, r) => n + r.anzahl, 0)
  // Fehlende Stücke (Inventur) zählen nicht als verfügbar – wie in der Datenbank
  return { frei: Math.max(teil.anzahl - offeneDefekte(b, teil.id) - teil.fehlt - belegt, 0), belegt, andere }
}

/** Offene Defekte eines Teils */
export const offeneDefekte = (b: Bestand, teilId: string) => b.defekte.filter((x) => x.teilId === teilId && !x.repariertAm).length

/**
 * Foto verkleinern, bevor es hochgeladen wird: längste Seite max. 1280 px, JPEG,
 * Qualität so lange senken, bis es unter ca. 300 KB ist.
 */
export async function fotoVerkleinern(datei: File, zielBytes = 300_000, laengsteSeite = 1280): Promise<Blob> {
  const url = URL.createObjectURL(datei)
  try {
    const bild = await new Promise<HTMLImageElement>((ok, nein) => {
      const i = new Image()
      i.onload = () => ok(i)
      i.onerror = () => nein(new Error('Bild lässt sich nicht öffnen'))
      i.src = url
    })
    let max = laengsteSeite
    for (;;) {
      const f = Math.min(1, max / Math.max(bild.naturalWidth, bild.naturalHeight))
      const c = document.createElement('canvas')
      c.width = Math.round(bild.naturalWidth * f)
      c.height = Math.round(bild.naturalHeight * f)
      c.getContext('2d')!.drawImage(bild, 0, 0, c.width, c.height)
      for (const q of [0.8, 0.7, 0.6, 0.5]) {
        const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', q))
        if (blob && (blob.size <= zielBytes || (q === 0.5 && max <= 640))) return blob
      }
      max = Math.round(max * 0.75)
    }
  } finally {
    URL.revokeObjectURL(url)
  }
}
