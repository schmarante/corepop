// Level-Definitionen.
//   model    Figur, die die Außenhaut bestimmt: { type, …Parameter } (siehe models/)
//   radius   Grundgröße der Figur in Voxeln
//   skin     Dicke der Außenhaut in Voxeln (in den Farben der Figur)
//   core     Kernschichten von außen nach innen („Lolli“); mehrere Farben einer Schicht bilden eine Spirale
//   slots    Hangar-Plattformen. Schiffe ohne Ziel blockieren ihre; alle blockiert = verloren (wichtigster Hebel)
//   columns  Spalten unter dem Deck (Standard: so viele wie `slots`); nur das vorderste Schiff jeder Spalte ist antippbar
//   shuffle  mischt die Reihenfolge (0 … 1.8, core/fleet.js): Schiffe für tiefe Kernfarben stehen früher vorn
//   spin     Eigendrehung (rad/s)
//   ships    Mischung der Schiffsklassen { Munition: Gewicht } – 50, 100, 250 (core/fleet.js); größere Schiffe =
//            weniger Schiffe (kürzeres Level), aber Fehlgriffe blockieren länger und ein großes Schiff braucht lange,
//            bis es leer ist
//   crystals Anzahl Riss-Kristalle in den inneren Kernschichten (wunde Punkte, sprengen ein Bruchstück ab)
//   boss     Boss (größer, mehr Würfel) – auf Level 5, 10, 15 und 20 (Endboss)
//   seed     Startwert für den Zufall – gleicher Seed, gleiches Level
//
// Je Figur ein Level (Übersicht: /dev/modelle/), Bosse auf 5, 10, 15 und 20.
export const LEVELS = [
  { model: { type: 'football' }, radius: 8, skin: 1, core: [['y'], ['b', 'p'], ['g'], ['r']], spin: 0.3, ships: { 50: 1, 100: 1 }, slots: 5, shuffle: 0, crystals: 2, seed: 'corepop-football' },
  { model: { type: 'heart' }, radius: 9, skin: 1, core: [['y'], ['b', 'p'], ['g'], ['o']], spin: 0.35, ships: { 100: 2, 250: 1 }, slots: 4, shuffle: 0.9, crystals: 2, seed: 'corepop-heart' },
  { model: { type: 'basketball' }, radius: 8, skin: 1, core: [['y'], ['b', 'p'], ['g'], ['r']], spin: 0.3, ships: { 100: 1 }, slots: 3, shuffle: 0.3, crystals: 2, seed: 'corepop-basketball' },
  { model: { type: 'poop' }, radius: 9, skin: 1, core: [['y'], ['b', 'p'], ['g'], ['r']], spin: 0.3, ships: { 50: 1, 100: 1 }, slots: 3, shuffle: 0.6, crystals: 2, seed: 'corepop-poop' },
  // Boss
  { model: { type: 'pirateShip' }, radius: 26, skin: 1, core: [['g'], ['b', 'p'], ['o'], ['r']], spin: 0.22, ships: { 100: 1, 250: 1 }, slots: 4, shuffle: 0.6, crystals: 3, boss: true, seed: 'corepop-pirate-ship' },
  { model: { type: 'rocket' }, radius: 11, skin: 1, core: [['y'], ['g', 'p'], ['o']], spin: 0.35, ships: { 100: 1 }, slots: 3, shuffle: 1.2, crystals: 2, seed: 'corepop-rocket' },
  { model: { type: 'watermelon' }, radius: 9, skin: 1, core: [['y'], ['b', 'p'], ['o']], spin: 0.3, ships: { 50: 1, 100: 1 }, slots: 3, shuffle: 1, crystals: 2, seed: 'corepop-watermelon' },
  { model: { type: 'cherries' }, radius: 9, skin: 1, core: [['y'], ['b', 'p'], ['o']], spin: 0.3, ships: { 50: 1, 100: 1 }, slots: 3, shuffle: 1, crystals: 2, seed: 'corepop-cherries' },
  { model: { type: 'avocado' }, radius: 9, skin: 1, core: [['y'], ['b', 'p'], ['o']], spin: 0.3, ships: { 50: 2, 100: 1 }, slots: 3, columns: 4, shuffle: 1.2, crystals: 2, seed: 'corepop-avocado' },
  // Boss
  { model: { type: 'tank' }, radius: 24, skin: 1, core: [['y'], ['b', 'p'], ['o'], ['r']], spin: 0.22, ships: { 100: 1, 250: 1 }, slots: 4, shuffle: 0.6, crystals: 3, boss: true, seed: 'corepop-tank' },
  { model: { type: 'popsicle' }, radius: 9, skin: 1, core: [['y'], ['b', 'g']], spin: 0.35, ships: { 50: 2, 100: 1 }, slots: 3, columns: 4, shuffle: 0.9, crystals: 2, seed: 'corepop-popsicle' },
  { model: { type: 'panda' }, radius: 9, skin: 1, core: [['y'], ['b', 'p'], ['g'], ['r']], spin: 0.3, ships: { 50: 1, 100: 1 }, slots: 3, shuffle: 1.5, crystals: 2, seed: 'corepop-panda' },
  { model: { type: 'teddy' }, radius: 8, skin: 1, core: [['y'], ['b', 'p'], ['g'], ['r']], spin: 0.3, ships: { 50: 1, 100: 1 }, slots: 3, shuffle: 1.5, crystals: 2, seed: 'corepop-teddy' },
  { model: { type: 'eyes' }, radius: 9, skin: 1, core: [['y'], ['g', 'p'], ['r']], spin: 0.3, ships: { 50: 1, 100: 1 }, slots: 3, shuffle: 1.2, crystals: 2, seed: 'corepop-eyes' },
  // Boss
  { model: { type: 'mask' }, radius: 24, skin: 1, core: [['g'], ['b', 'p'], ['o'], ['r']], spin: 0.22, ships: { 100: 1, 250: 1 }, slots: 4, shuffle: 0.6, crystals: 2, boss: true, seed: 'corepop-mask' },
  { model: { type: 'chicken' }, radius: 9, skin: 1, core: [['y'], ['b', 'p'], ['g']], spin: 0.3, ships: { 100: 1 }, slots: 3, columns: 4, shuffle: 1.5, crystals: 3, seed: 'corepop-chicken' },
  { model: { type: 'mushroom' }, radius: 9, skin: 1, core: [['y'], ['b', 'p'], ['g']], spin: 0.3, ships: { 100: 1 }, slots: 3, columns: 4, shuffle: 1.5, crystals: 2, seed: 'corepop-mushroom' },
  { model: { type: 'chest' }, radius: 10, skin: 1, core: [['g'], ['b', 'p'], ['o'], ['r']], spin: 0.3, ships: { 50: 1, 100: 1 }, slots: 3, columns: 4, shuffle: 1.8, crystals: 2, seed: 'corepop-chest' },
  { model: { type: 'coin' }, radius: 10, skin: 1, core: [['b'], ['g', 'p'], ['r']], spin: 0.35, ships: { 50: 1, 100: 1 }, slots: 3, columns: 4, shuffle: 1.8, crystals: 2, seed: 'corepop-coin' },
  // Endboss: die Maske, diesmal mit zwei Händen, die nach uns greifen
  { model: { type: 'mask', hands: true }, radius: 24, skin: 1, core: [['g'], ['b', 'p'], ['o'], ['r']], spin: 0.22, ships: { 100: 1, 250: 1 }, slots: 4, shuffle: 0.9, crystals: 2, boss: true, seed: 'corepop-mask-hands' },
];

/** Level-Nummer (1-basiert, z. B. aus ?level=) → gültiger Index */
export const levelIndex = n => Math.min(LEVELS.length, Math.max(1, Math.floor(Number(n)) || 1)) - 1;
