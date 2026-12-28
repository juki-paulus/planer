// „Neu in der App“ (16.12.2026): Nach einem Update zeigt die App einmal, was neu ist.
//
// So geht's: Bei jeder Änderung, die Mitglieder merken, oben einen Eintrag ergänzen (neueste zuerst).
// • id: Datum + Buchstabe, z. B. '2026-12-16a' – muss größer sein als alle älteren (Textvergleich)
// • punkte: kurz, freundlich, „du“; „fuer“ nur, wenn ein Punkt bloß Leitung oder Technik betrifft
// Gezeigt wird alles, was das Gerät noch nicht gesehen hat und höchstens 14 Tage alt ist
// (so sehen auch neue Mitglieder nur Aktuelles).

export type Rolle = 'leitung' | 'technik'
export type Neuigkeit = {
  id: string
  datum: string // JJJJ-MM-TT
  punkte: { text: string; fuer?: Rolle }[]
}

export const NEUIGKEITEN: Neuigkeit[] = [
  {
    id: '2026-12-28a',
    datum: '2026-12-28',
    punkte: [
      { text: 'Gemeinden: Unter Mitglieder siehst du jetzt bei jeder Gemeinde, auf wie vielen Geräten sie angemeldet ist und wann sie die App zuletzt benutzt hat.', fuer: 'leitung' },
    ],
  },
  {
    id: '2026-12-19a',
    datum: '2026-12-19',
    punkte: [
      { text: 'Helfende gesucht: Jetzt stehen die Namen neben den Bildern, so siehst du sofort, wer schon dabei ist.' },
    ],
  },
  {
    id: '2026-12-17b',
    datum: '2026-12-17',
    punkte: [
      { text: 'Techniker einteilen: Im Reiter Technik kannst du andere Techniker vor Ort eintragen oder austragen und die Zuständigkeit an jemanden geben. Die Person bekommt eine Nachricht.', fuer: 'technik' },
    ],
  },
  {
    id: '2026-12-17a',
    datum: '2026-12-17',
    punkte: [
      { text: '„+ Anfrage“: Beginn und „JuKi-Team da ab“ sind jetzt freiwillig. Weißt du die Uhrzeiten noch nicht, lass sie einfach leer und ergänze sie später im Zeitplan.' },
    ],
  },
  {
    id: '2026-12-16a',
    datum: '2026-12-16',
    punkte: [
      { text: 'Helfende gesucht: Ist eine Anfrage voll, kannst du dich noch als Ersatz eintragen (bis zu 2). Fällt jemand aus, rückt der erste Ersatz automatisch nach und bekommt eine Nachricht.' },
      { text: 'Aufgabe weitergeben: In deiner Aufgabe gibt es „Weitergeben an …“. Die neue Person bekommt eine Nachricht. Sprich am besten vorher kurz mit ihr.' },
      { text: 'Nach einem Update zeigt dir die App jetzt, was neu ist. Unter Profil kannst du es nachlesen.' },
    ],
  },
  {
    id: '2026-12-14a',
    datum: '2026-12-14',
    punkte: [
      { text: 'Uhrzeit: Veranstaltungen können einen Beginn haben. Ohne Uhrzeit gelten sie als ganztägig.' },
      { text: 'Allgemeine Aufgaben: Aufgaben, die zu keiner Veranstaltung gehören, findest du oben unter „Veranstaltungen“. Freie kannst du übernehmen.' },
      { text: '„Ich wirke mit“: Bei jeder Veranstaltung kannst du sagen, dass du Lust hast mitzumachen – auch ohne feste Aufgabe.' },
      { text: 'Bei jeder Veranstaltung steht jetzt auch die hauptamtliche Begleitung. Sie bekommt dieselben Hinweise wie die Leitung.' },
      { text: 'Die Leitung einer Veranstaltung lässt sich unter „Bearbeiten“ ändern.' },
      { text: 'Hauptamtliche Begleitung festlegen: Mitglieder → „Hauptamtliche Begleitung“.', fuer: 'leitung' },
    ],
  },
]

const SCHLUESSEL = 'juki-neu-gesehen'
const TAGE = 14

/** Nur die Punkte, die diese Person betreffen */
export function fuerMich(n: Neuigkeit[], ich: { istLeitung: boolean; istTechnik: boolean }): Neuigkeit[] {
  return n
    .map((e) => ({
      ...e,
      punkte: e.punkte.filter((p) => !p.fuer || (p.fuer === 'leitung' ? ich.istLeitung : ich.istTechnik)),
    }))
    .filter((e) => e.punkte.length)
}

export function zuletztGesehen(): string {
  try {
    return localStorage.getItem(SCHLUESSEL) ?? ''
  } catch {
    return ''
  }
}

export function alsGesehenMerken() {
  try {
    localStorage.setItem(SCHLUESSEL, NEUIGKEITEN[0]?.id ?? '')
  } catch {
    // privater Modus o. Ä.: dann eben beim nächsten Mal nochmal
  }
}

/** Was dieses Gerät noch nicht gesehen hat (höchstens 14 Tage alt) */
export function ungesehen(ich: { istLeitung: boolean; istTechnik: boolean }, heute: string): Neuigkeit[] {
  const gesehen = zuletztGesehen()
  const grenze = new Date(`${heute}T12:00:00`)
  grenze.setDate(grenze.getDate() - TAGE)
  const ab = grenze.toISOString().slice(0, 10)
  return fuerMich(
    NEUIGKEITEN.filter((e) => e.id > gesehen && e.datum >= ab),
    ich,
  )
}
