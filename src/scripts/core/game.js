// Spielablauf als reine Logik (ohne Grafik, ohne DOM, deterministisch per Seed).
//
//   const game = createGame(LEVELS[0]);
//   game.launch(column, prefer)    → vorderstes Schiff der Spalte auf eine freie Plattform (bevorzugt Slot `prefer`)
//   game.step(dt, camera, origin)  → Zeit vorspulen (Schiffe schießen); liefert Ereignisse für Darstellung, UI und
//                                    später das Netzwerk
//   game.special(id, …)            → Special einsetzen (je Versuch einmal): 'pad' | 'recolor' | 'nova' | 'recall'
//   game.stars()                   → 0 … 3 Sterne (nach dem Sieg), aus game.stats
//
// Spalten: Unter dem Deck stehen die Schiffe in `level.columns` Spalten (Standard: so viele wie Plattformen). Nur das
// vorderste Schiff einer Spalte ist antippbar; es fliegt auf irgendeine freie Plattform (bevorzugt die darüber), und
// das nächste rückt sofort von unten nach – kein Warten auf Nachschub. Es fällt nichts weg: Die Munition je Farbe ist
// genau die Voxelzahl (fleet.js). Ist eine Farbe fertig (z. B. durch Bruchstücke), fliegen ihre übrigen Schiffe aus
// den Spalten ab (Ereignis 'skip') – auch die, die schon auf einer Plattform stehen ('leave').
//
// Knobel-Regel „Hangar = Engpass“: Ein Schiff bleibt auf seiner Plattform, bis seine Munition leer ist. Findet es kein
// Ziel ganz außen, steht es blockiert herum (BLOCKED_AFTER, für die Darstellung) und belegt die Plattform, bis seine
// Farbe wieder außen auftaucht. Sind alle Plattformen mit blockierten Schiffen belegt → verloren. Wer ein Schiff
// startet, dessen Farbe gerade kaum außen liegt, verschenkt also eine Plattform – man muss hinschauen und planen.
//
// `camera`: Kameraposition im Asteroiden-Raster (lokale Koordinaten, 1 = ein Voxel), siehe asteroid.js → facing().
// `origin(slot)`: Position des Schiffs in diesem Slot, ebenfalls im Raster.
//
// Zielregel: Ein Schiff trifft nur Flächen, die es sieht (zeigen zu ihm, gerade Linie frei – nicht um die Ecke), die
// zur Kamera zeigen (nie auf die Rückseite) und die ganz außen liegen (asteroid.js → clearRay: vor der Fläche liegt in
// gerader Linie nichts mehr bis nach draußen). Was nicht passt, muss man zudrehen.
//
// Ereignisse (game.step / game.launch):
//   { type: 'launch', ship, slot, column }  vorderstes Schiff der Spalte `column` fliegt in Slot `slot`
//   { type: 'skip', ship, column }        Farbe fertig: Schiff verlässt die Spalte (wird nicht mehr gebraucht)
//   { type: 'fire', ship, slot, shot }     Schuss auf shot.voxel
//   { type: 'hit', shot, voxel }          Voxel zerstört
//   { type: 'fizzle', shot }              Ziel war schon weg (mit einem Bruchstück abgesprengt) – Schuss verpufft
//   { type: 'break', crystal, voxels, energy, mass }  Sprengsatz: `voxels` fliegen weg; je Voxel Restenergie und
//                                         Masse (innen schwerer) → Tempo √(2E/m)
//   { type: 'blocked', ship, slot }       Fehlstart: Schiff steht mit Munition blockiert da (einmal je Schiff)
//   { type: 'leave', ship, slot }         Munition leer (oder Farbe weg), Schiff fliegt ab
//   { type: 'free', slot }                Slot wieder frei
//   { type: 'pad', slot }                 Special: Zusatz-Plattform `slot`
//   { type: 'recolor', ship, voxels, color }  Special Farbwechsel: `voxels` haben jetzt `color`, `ship` +Munition
//   { type: 'recall', ship, slot, column }  Special Zurückziehen: Schiff verlässt Slot `slot` und stellt sich mit
//                                         Restmunition vorn in Spalte `column`
//   { type: 'won' }
//   { type: 'lost', reason }              reason 'jam': alle Plattformen mit blockierten Schiffen belegt

import { createRng } from './rng.js';
import { createAsteroid, removeVoxel, openNormals, clearRay, hittable, sees, blastReach, blastPower, BLAST } from './asteroid.js';
import { createFleet } from './fleet.js';

export const TIMING = {
  arrive: 0.45,    // s vom Antippen bis schussbereit
  fireEvery: 0.03, // s zwischen zwei Schüssen eines Schiffs
  shot: 0.28,      // s Flugzeit eines Schusses
  leave: 0.7,      // s bis ein leeres Schiff den Slot freigibt
  stuck: 0.8,      // s mit lauter blockierten Schiffen im vollen Hangar, bis das Spiel verloren ist
  search: 0.15,    // s bis ein Schiff ohne Ziel erneut sucht (spart Rechenzeit)
};
/** Mindest-Skalarprodukt Flächennormale · Richtung zur Kamera, damit ein Voxel als „sichtbar“ gilt */
export const FACING = 0.2;
/** Mindest-Skalarprodukt Flächennormale · Richtung zum Schiff, damit das Schiff die Fläche sieht (streifend zählt nicht) */
export const SEE_MIN = 0.1;
/** … und zur Kamera (der Spieler sieht die Fläche: nie auf die Rückseite) */
export const CAMERA_MIN = 0;
const AIM_JITTER = 0.3;   // etwas Zufall bei der Zielwahl, damit nicht alle Schiffe dasselbe Muster schießen
const CRYSTAL_PRIORITY = 1;   // ein sichtbarer Kristall wird vor allen anderen Zielen beschossen
/** Sterne: höchstens so viele Fehlstarts (gestartete Schiffe, die blockiert stehen blieben) für ★★ bzw. ★★★ */
export const STAR_TWO = 4;
export const STAR_THREE = 1;
/** Specials: so viele Blöcke färbt der Farbwechsel höchstens um; so viel stärker als ein Kristall ist die Supernova */
const RECOLOR_MAX = 60;
const NOVA_POWER = 2.6;   // Level 4: ~50 % der Blöcke, Piratenschiff (Boss): ~31 % (früher 1,9: 27 % / 15 %)
/** Eigendrehung, wenn fast nichts mehr übrig ist (Anteil von level.spin) – game.spin */
export const SPIN_MIN = 0.35;
/** s ohne Ziel, ab denen ein Schiff als blockiert gilt (Darstellung: Plattform warnt, Schiff dimmt) */
export const BLOCKED_AFTER = 0.6;

/**
 * @param {object} level  Eintrag aus LEVELS
 * @param {{ seed?: string | number }} [options]  Seed überschreibt level.seed (Battle: gemeinsamer Seed)
 */
export function createGame(level, { seed = level.seed } = {}) {
  const rng = createRng(seed);
  const asteroid = createAsteroid(level, rng);
  const fleet = createFleet(asteroid, level, rng);
  /** @type {object[][]} Spalten unter dem Deck, vorderstes Schiff zuerst – reihum aus der Flotten-Reihenfolge */
  const columns = Array.from({ length: Math.max(1, level.columns ?? level.slots) }, () => []);
  fleet.forEach((ship, k) => columns[k % columns.length].push(ship));
  const aimRng = createRng(`${seed}:aim`);   // eigener Strom: Zielwahl verändert die Level-Erzeugung nicht

  /** @type {(null | { ship, phase: 'arriving' | 'ready' | 'leaving', t: number, cooldown: number, inFlight: number,
   *                    idle: number })[]}  idle: s seit dem letzten Schuss (≥ BLOCKED_AFTER → blockiert) */
  const slots = new Array(level.slots).fill(null);
  const used = new Set();   // eingesetzte Specials (je Versuch einmal)
  /** Auswertung: Fehlstarts (gestartet, dann blockiert) */
  const stats = { misfires: 0 };
  const shooter = new WeakMap();   // Schuss → Slot-Eintrag des Schiffs (der Slot kann inzwischen frei sein: Zurückziehen)
  let shots = [];
  let nextShot = 0;
  let stuckFor = 0;
  let state = 'play';   // 'play' | 'won' | 'lost'

  /** Bestes Ziel samt Eintrittsfläche, oder null: Das Schiff (`from`, ohne Angabe die Kamera) sieht die Fläche – sie
   *  zeigt zu ihm, und auf der geraden Linie liegt nichts (sees: nicht um die Ecke) –, der Spieler sieht sie auch (zeigt
   *  zur Kamera, frei davor: nie auf die Rückseite), und sie liegt ganz außen (clearRay: kein Tunnel). Was nicht passt,
   *  muss man zudrehen. Flächen, die direkter zum Schiff zeigen, kommen zuerst dran. Die teuren Linien werden nur
   *  geprüft, wenn der Kandidat besser wäre. */
  function findTarget(color, camera, from = camera) {
    let best = null;
    let bestScore = -Infinity;
    for (const v of asteroid.targets.get(color) ?? []) {
      if (!v.alive || v.reserved) continue;
      const bonus = aimRng() * AIM_JITTER + (v.crystal ? CRYSTAL_PRIORITY : 0);
      const dx = from.x - v.x;
      const dy = from.y - v.y;
      const dz = from.z - v.z;
      const length = Math.hypot(dx, dy, dz) || 1;
      const cx = camera.x - v.x;
      const cy = camera.y - v.y;
      const cz = camera.z - v.z;
      const cameraLength = Math.hypot(cx, cy, cz) || 1;
      for (const n of openNormals(asteroid, v)) {
        const dot = (n[0] * dx + n[1] * dy + n[2] * dz) / length;
        if (dot < SEE_MIN || (n[0] * cx + n[1] * cy + n[2] * cz) / cameraLength < CAMERA_MIN) continue;
        const score = dot + bonus;
        if (score <= bestScore || !clearRay(asteroid, v, n) || !sees(asteroid, v, n, from, SEE_MIN)) continue;
        bestScore = score;
        best = { voxel: v, normal: n };
      }
    }
    return best;
  }

  const hasAnyTarget = color => {
    for (const v of asteroid.targets.get(color) ?? []) if (v.alive && !v.reserved && hittable(asteroid, v)) return true;
    return false;
  };
  const colorGone = color => !asteroid.aliveByColor.get(color);
  /** Spalte unter einer Plattform (Zusatz-Plattform: die äußerste) */
  const columnBelow = slot => Math.min(columns.length - 1, Math.round(((slot + 0.5) / level.slots) * columns.length - 0.5));

  /** Kristall getroffen: Sprengsatz – alle Voxel, bei denen noch Energie ankommt (asteroid.js → blastReach), fliegen
   *  weg. Erreicht die Druckwelle einen weiteren Kristall, geht der auch hoch. */
  function breakOff(crystal, events) {
    const hits = blastReach(asteroid, crystal, blastPower(level));
    for (const { voxel } of hits) removeVoxel(asteroid, voxel);
    events.push({ type: 'break', crystal, voxels: hits.map(h => h.voxel), energy: hits.map(h => h.energy), mass: hits.map(h => h.mass) });
    for (const { voxel } of hits) if (voxel.crystal) breakOff(voxel, events);
  }

  return {
    level,
    asteroid,
    /** Spalten (je ein Array, vorderstes Schiff zuerst) – nur lesen */
    columns,
    slots,
    get state() {
      return state;
    },
    get shots() {
      return shots;
    },
    get destroyed() {
      return asteroid.total - asteroid.alive;
    },
    /** Eigendrehung jetzt (rad/s): je weniger Würfel übrig, desto langsamer (sie verliert Masse) – bis SPIN_MIN */
    get spin() {
      return level.spin * (SPIN_MIN + (1 - SPIN_MIN) * (asteroid.alive / asteroid.total));
    },

    /** Kann das vorderste Schiff dieser Spalte starten? 'ok' | 'full' (keine Plattform frei) | 'empty' | 'over' */
    canLaunch(column) {
      if (state !== 'play') return 'over';
      if (!columns[column]?.length) return 'empty';
      return slots.includes(null) ? 'ok' : 'full';
    },

    /**
     * Startet das vorderste Schiff einer Spalte auf eine freie Plattform – `prefer` (z. B. die darüber), sonst die
     * nächste freie. Das nächste Schiff der Spalte rückt nach.
     * @returns {object[]} Ereignisse (leer, wenn nicht möglich)
     */
    launch(column, prefer = column) {
      if (this.canLaunch(column) !== 'ok') return [];
      prefer = Math.max(0, Math.min(slots.length - 1, prefer));
      let slot = -1;
      for (let d = 0; d < slots.length * 2 && slot < 0; d++) {
        const i = prefer + (d % 2 ? -(d + 1) / 2 : d / 2);   // prefer, prefer−1, prefer+1, prefer−2, …
        if (i >= 0 && i < slots.length && !slots[i]) slot = i;
      }
      if (slot < 0) slot = slots.indexOf(null);
      const ship = columns[column].shift();
      slots[slot] = { ship, phase: 'arriving', t: 0, cooldown: 0, inFlight: 0, idle: 0, misfire: false, blocked: false, aiming: false };
      return [{ type: 'launch', ship, slot, column }];
    },

    /** Auswertung (für Sterne und Anzeige) */
    get stats() {
      return stats;
    },
    /**
     * Sterne nach dem Sieg (sonst 0): ★ geschafft · ★★ höchstens STAR_TWO Fehlstarts · ★★★ höchstens STAR_THREE
     */
    stars() {
      if (state !== 'won') return 0;
      if (stats.misfires <= STAR_THREE) return 3;
      return stats.misfires <= STAR_TWO ? 2 : 1;
    },
    /** Specials, die in diesem Versuch schon eingesetzt wurden */
    get usedSpecials() {
      return used;
    },
    /**
     * Special einsetzen (je Versuch einmal; ob es freigeschaltet ist, prüft der Modus):
     *   'pad'                      Zusatz-Plattform
     *   'recolor', column          die äußersten Blöcke anderer Farben werden zur Farbe des vordersten Schiffs dieser
     *                              Spalte – so viele, wie es Munition hat (höchstens RECOLOR_MAX; es bekommt die
     *                              Schüsse dazu)
     *   'nova', camera             Riesen-Explosion am Punkt der Figur, der am weitesten zur Kamera zeigt
     *   'recall', slot             Schiff auf dieser Plattform zurückziehen (z. B. blockiert): stellt sich vorn in die
     *                              Spalte darunter – nur schussbereit (nicht beim Landen/Abflug)
     * @returns {object[]} Ereignisse (leer, wenn nicht möglich)
     */
    special(id, arg) {
      const events = [];
      if (state !== 'play' || used.has(id)) return events;
      if (id === 'pad') {
        slots.push(null);
        events.push({ type: 'pad', slot: slots.length - 1 });
      } else if (id === 'recolor') {
        const ship = columns[arg]?.[0];
        if (!ship || ship.special) return events;
        // die äußersten Blöcke (treffbar), Hülle zuerst – keine Kristalle, nicht die eigene Farbe
        const candidates = [];
        for (const [color, list] of asteroid.targets)
          if (color !== ship.color && color !== BLAST)
            for (const v of list) if (v.alive && !v.reserved && hittable(asteroid, v)) candidates.push(v);
        candidates.sort((a, b) => a.layer - b.layer || a.i - b.i);
        const voxels = candidates.slice(0, Math.min(ship.ammo, RECOLOR_MAX));
        if (!voxels.length) return events;
        for (const v of voxels) {
          asteroid.aliveByColor.set(v.color, asteroid.aliveByColor.get(v.color) - 1);
          asteroid.targets.get(v.color).delete(v);
          v.color = ship.color;
          asteroid.aliveByColor.set(v.color, (asteroid.aliveByColor.get(v.color) ?? 0) + 1);
          asteroid.targets.get(v.color).add(v);
        }
        ship.ammo += voxels.length;
        events.push({ type: 'recolor', ship, voxels, color: ship.color });
      } else if (id === 'nova') {
        // Mittelpunkt: der lebende Voxel, der am weitesten zur Kamera hin liegt
        const len = Math.hypot(arg.x, arg.y, arg.z) || 1;
        let center = null;
        let best = -Infinity;
        for (const v of asteroid.voxels) {
          if (!v.alive) continue;
          const d = (v.x * arg.x + v.y * arg.y + v.z * arg.z) / len;
          if (d > best) {
            best = d;
            center = v;
          }
        }
        if (!center) return events;
        removeVoxel(asteroid, center);
        events.push({ type: 'hit', shot: null, voxel: center });
        const hits = blastReach(asteroid, center, blastPower(level) * NOVA_POWER);
        for (const { voxel } of hits) removeVoxel(asteroid, voxel);
        events.push({ type: 'break', crystal: center, voxels: hits.map(h => h.voxel), energy: hits.map(h => h.energy), mass: hits.map(h => h.mass), nova: true });
        for (const { voxel } of hits) if (voxel.crystal) breakOff(voxel, events);
      } else if (id === 'recall') {
        const entry = slots[arg];
        if (!entry || entry.phase !== 'ready') return events;   // Schüsse in der Luft fliegen weiter
        slots[arg] = null;
        const column = columnBelow(arg);
        columns[column].unshift(entry.ship);   // wieder vorn in der Spalte darunter
        events.push({ type: 'recall', ship: entry.ship, slot: arg, column });
      } else return events;
      used.add(id);
      return events;
    },

    /** Test-Hilfe (Taste W): räumt alle Voxel ab – das nächste step meldet 'won'. Keine Ereignisse je Voxel (die
     *  Darstellung lässt den ganzen Körper wegschrumpfen). @returns {boolean} ob etwas passiert ist */
    clearAll() {
      if (state !== 'play') return false;
      for (const v of asteroid.voxels) if (v.alive) removeVoxel(asteroid, v);
      return true;
    },

    /**
     * Zündet einen Kristall sofort (ohne Schiff) – für Test-Hilfen (Taste B) und später Booster wie eine Bombe.
     * @returns {object[]} Ereignisse (hit, break …)
     */
    detonate(crystal) {
      const events = [];
      if (state !== 'play' || !crystal?.alive) return events;
      removeVoxel(asteroid, crystal);
      events.push({ type: 'hit', shot: null, voxel: crystal });
      breakOff(crystal, events);
      return events;
    },

    /** Spielzeit vorspulen. @returns {object[]} Ereignisse in dieser Reihenfolge */
    step(dt, camera, origin) {
      const events = [];
      if (state !== 'play') return events;

      slots.forEach((entry, slot) => {
        if (!entry) return;
        entry.t += dt;
        if (entry.phase === 'arriving') {
          if (entry.t >= TIMING.arrive) Object.assign(entry, { phase: 'ready', t: 0 });
        } else if (entry.phase === 'ready') {
          entry.cooldown -= dt;
          entry.idle += dt;   // seit dem letzten Schuss (wird beim Schießen zurückgesetzt)
          // Fehlstart (für die Sterne): steht mit Munition blockiert da – seine Farbe liegt nirgends ganz außen, Drehen
          // hilft also nicht – einmal je Schiff gezählt. Sieht es nur gerade nichts, wartet es (`aiming`: zudrehen!)
          const stalled = entry.idle >= BLOCKED_AFTER && entry.ship.ammo > 0;
          if (!entry.misfire && stalled && entry.blocked) {
            entry.misfire = true;
            stats.misfires++;
            events.push({ type: 'blocked', ship: entry.ship, slot });
          }
          entry.aiming = stalled && !entry.blocked;
          if (entry.ship.ammo > 0 && entry.cooldown <= 0) {
            const target = findTarget(entry.ship.color, camera, origin?.(slot));
            if (!target) {
              entry.cooldown = TIMING.search;
              entry.blocked = !hasAnyTarget(entry.ship.color);
            } else {
              entry.blocked = false;
              const { voxel, normal } = target;
              voxel.reserved = true;
              entry.ship.ammo--;
              entry.inFlight++;
              entry.cooldown = TIMING.fireEvery;
              entry.idle = 0;
              const shot = { id: nextShot++, slot, voxel, normal, t: 0 };   // normal: Eintrittsfläche (Raster)
              shooter.set(shot, entry);
              shots.push(shot);
              events.push({ type: 'fire', ship: entry.ship, slot, shot });
            }
          }
          // leer – oder seine Farbe wurde fertig, während es hier stand (Bruchstücke): dann fliegt es ab
          if ((entry.ship.ammo === 0 || colorGone(entry.ship.color)) && entry.inFlight === 0) {
            Object.assign(entry, { phase: 'leaving', t: 0 });
            events.push({ type: 'leave', ship: entry.ship, slot });
          }
        } else if (entry.t >= TIMING.leave) {
          slots[slot] = null;
          events.push({ type: 'free', slot });
        }
      });

      shots = shots.filter(shot => {
        shot.t += dt / TIMING.shot;
        if (shot.t < 1) return true;
        shooter.get(shot).inFlight--;
        if (!shot.voxel.alive) {
          events.push({ type: 'fizzle', shot });
          return false;
        }
        removeVoxel(asteroid, shot.voxel);
        events.push({ type: 'hit', shot, voxel: shot.voxel });
        if (shot.voxel.crystal) breakOff(shot.voxel, events);
        return false;
      });

      // Farbe fertig (Bruchstücke, Farbwechsel): ihre Schiffe in den Spalten werden nicht mehr gebraucht
      columns.forEach((ships, column) => {
        for (let k = ships.length - 1; k >= 0; k--)
          if (colorGone(ships[k].color)) events.push({ type: 'skip', ship: ships.splice(k, 1)[0], column });
      });

      if (asteroid.alive === 0) {
        state = 'won';
        events.push({ type: 'won' });
        return events;
      }

      // Verloren: alle Plattformen mit schussbereiten Schiffen belegt, und keines hat ein Ziel ganz außen
      const jammed = shots.length === 0 && slots.every(e => e && e.phase === 'ready' && e.ship.ammo > 0 && !hasAnyTarget(e.ship.color));
      stuckFor = jammed ? stuckFor + dt : 0;
      if (stuckFor > TIMING.stuck) {
        state = 'lost';
        events.push({ type: 'lost', reason: 'jam' });
      }
      return events;
    },
  };
}
