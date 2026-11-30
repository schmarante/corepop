import { describe, expect, it } from 'vitest';
import { LEVELS, levelIndex } from '../src/scripts/core/levels.js';
import { createGame, TIMING, FACING, BLOCKED_AFTER, STAR_TWO, STAR_THREE } from '../src/scripts/core/game.js';
import { BLAST, blastPower, blastReach, clearRay, createAsteroid, facing, hittable, removeVoxel, sees, voxelKey } from '../src/scripts/core/asteroid.js';
import { createRng } from '../src/scripts/core/rng.js';
import { MODELS } from '../src/scripts/core/models/index.js';
import { MIN_AMMO } from '../src/scripts/core/fleet.js';
import { simulate } from '../src/scripts/core/simulate.js';

/** Kamera kreist um den Asteroiden (wie die Eigendrehung), Abstand in Voxeln */
const orbit = (t, distance = 20) => ({ x: Math.sin(t) * distance, y: 4, z: Math.cos(t) * distance });

/** Alle Schiffe, die noch nicht gestartet sind (alle Spalten) */
const waitingShips = game => game.columns.flat();

/** Startet blind die erste Spalte, deren vorderes Schiff noch gebraucht wird – auf irgendeine freie Plattform */
function launchAny(game) {
  const column = game.columns.findIndex(c => c.length && game.asteroid.aliveByColor.get(c[0].color));
  return column >= 0 ? game.launch(column) : [];
}

/** Munition je Farbe (Spalten + Hangar) */
function ammoByColor(game) {
  const ammo = {};
  const ships = [...waitingShips(game), ...game.slots.filter(e => e && e.phase !== 'leaving').map(e => e.ship)];
  for (const ship of ships) ammo[ship.color] = (ammo[ship.color] ?? 0) + ship.ammo;
  return ammo;
}

/** Stellt ein Schiff vorn in eine Spalte und gibt die Spalte zurück */
function putInFront(game, ship, column = 0) {
  game.columns[column].unshift(ship);
  return column;
}

/** Unbegrenzter Hangar: Jedes Schiff kann sofort starten */
const unbounded = level => ({ ...level, slots: 300, columns: 5 });

/** Lebende Voxel je Farbe (nur Farben, die noch vorkommen) */
const aliveByColor = game => Object.fromEntries([...game.asteroid.aliveByColor].filter(([, n]) => n > 0));

/** Spielt automatisch (blind, siehe launchAny). */
function autoplay(game, { seconds = 600, dt = 1 / 30 } = {}) {
  let time = 0;
  while (game.state === 'play' && time < seconds) {
    launchAny(game);
    game.step(dt, orbit(time * 0.4));
    time += dt;
  }
  return time;
}

/** Ein Schiff einer Farbe, die anfangs nirgends frei liegt (tiefste Kernfarbe) */
const deepShip = (game, id, ammo = 5) => {
  const deepest = game.asteroid.voxels.reduce((a, v) => (v.layer > a.layer && v.color !== BLAST ? v : a));
  return { id, color: deepest.color, ammo, capacity: 50 };
};

describe('Level-Erzeugung', () => {
  it('ist deterministisch per Seed', () => {
    const a = createGame(LEVELS[0]);
    const b = createGame(LEVELS[0]);
    expect(a.asteroid.voxels.map(v => v.color).join('')).toBe(b.asteroid.voxels.map(v => v.color).join(''));
    expect(JSON.stringify(waitingShips(a))).toBe(JSON.stringify(waitingShips(b)));
    expect(JSON.stringify(a.columns)).toBe(JSON.stringify(b.columns));
    const c = createGame(LEVELS[0], { seed: 'anders' });
    expect(JSON.stringify(waitingShips(c))).not.toBe(JSON.stringify(waitingShips(a)));
  });

  it.each(LEVELS.map((level, i) => [i + 1, level]))('Level %i: Munition pro Farbe = Voxelanzahl, Schiffe reihum auf die Spalten verteilt', (_, level) => {
    const game = createGame(level);
    const voxels = {};
    for (const v of game.asteroid.voxels) voxels[v.color] = (voxels[v.color] ?? 0) + 1;
    const ammo = {};
    for (const ship of waitingShips(game)) ammo[ship.color] = (ammo[ship.color] ?? 0) + ship.ammo;
    expect(ammo).toEqual(voxels);
    expect(game.slots).toHaveLength(level.slots);
    expect(game.columns).toHaveLength(level.columns ?? level.slots);
    const lengths = game.columns.map(c => c.length);
    expect(Math.max(...lengths) - Math.min(...lengths)).toBeLessThanOrEqual(1);
  });

  it.each(LEVELS.map((level, i) => [i + 1, level]))(`Level %i: kein Schiff unter ${MIN_AMMO} Schuss (außer die Farbe hat weniger Würfel)`, (_, level) => {
    const game = createGame(level);
    const voxels = {};
    for (const v of game.asteroid.voxels) voxels[v.color] = (voxels[v.color] ?? 0) + 1;
    for (const ship of waitingShips(game)) {
      if (ship.special === 'bomber') continue;
      if (voxels[ship.color] >= MIN_AMMO) expect(ship.ammo).toBeGreaterThanOrEqual(MIN_AMMO);
      else expect(ship.ammo).toBe(voxels[ship.color]);
    }
  });

  it.each(LEVELS.map((level, i) => [i + 1, level]))('Level %i: Haut in Figurfarben, Kern in seinen Schichtfarben', (_, level) => {
    const { voxels } = createGame(level).asteroid;
    for (const v of voxels) {
      if (v.crystal) expect(v.color).toBe(BLAST);
      else if (v.layer === 0) expect(MODELS[level.model.type].skinColors).toContain(v.color);
      else expect(level.core[v.layer - 1]).toContain(v.color);
    }
    // Haut = genau die äußersten `skin` Voxel, und jede Kernschicht kommt vor
    expect(voxels.filter(v => v.depth < (level.skin ?? 1)).every(v => v.layer === 0)).toBe(true);
    for (let k = 1; k <= level.core.length; k++) expect(voxels.some(v => v.layer === k)).toBe(true);
  });

  it.each(LEVELS.map(l => [l.model.type, l]))('%s: jede Hautfarbe kommt vor, keine Kernfarbe in der Haut', (_, level) => {
    const skin = createGame(level).asteroid.voxels.filter(v => v.layer === 0);
    for (const color of MODELS[level.model.type].skinColors) expect(skin.some(v => v.color === color)).toBe(true);
    for (const layer of level.core) for (const color of layer) expect(MODELS[level.model.type].skinColors).not.toContain(color);
  });

  it('der Fußball hat 12 schwarze Fünfecke: gut 1/4 bis 1/3 der Haut ist schwarz, in 12 getrennten Flecken', () => {
    const level = LEVELS.find(l => l.model.type === 'football');
    const { voxels, grid } = createGame(level).asteroid;
    const skin = voxels.filter(v => v.layer === 0 && v.depth === 0);
    const black = skin.filter(v => v.color === 'n');
    expect(black.length / skin.length).toBeGreaterThan(0.2);
    expect(black.length / skin.length).toBeLessThan(0.4);
    // zusammenhängende schwarze Flecken zählen (Nachbarn inkl. diagonal)
    const seen = new Set();
    let patches = 0;
    for (const start of black) {
      if (seen.has(start)) continue;
      patches++;
      const stack = [start];
      seen.add(start);
      while (stack.length) {
        const v = stack.pop();
        for (let dx = -1; dx <= 1; dx++)
          for (let dy = -1; dy <= 1; dy++)
            for (let dz = -1; dz <= 1; dz++) {
              const n = grid.get(voxelKey(v.x + dx, v.y + dy, v.z + dz));
              if (n && n.layer === 0 && n.color === 'n' && !seen.has(n)) {
                seen.add(n);
                stack.push(n);
              }
            }
      }
    }
    expect(patches).toBe(12);
  });

  it('nur die Hülle liegt anfangs frei', () => {
    const { voxels } = createAsteroid(LEVELS[0], createRng(1));
    expect(voxels.some(v => !v.exposed)).toBe(true);
    expect(voxels.find(v => v.x === 0 && v.y === 0 && v.z === 0).exposed).toBe(false);
  });

  it('levelIndex begrenzt auf gültige Level', () => {
    expect(levelIndex(String(LEVELS.length))).toBe(LEVELS.length - 1);
    expect(levelIndex('99')).toBe(LEVELS.length - 1);
    expect(levelIndex('quatsch')).toBe(0);
  });
});

describe('Sichtbarkeit', () => {
  it('ein Voxel auf der Kameraseite zeigt zur Kamera, einer auf der Rückseite nicht', () => {
    const asteroid = createAsteroid(LEVELS[0], createRng(1));
    const camera = { x: 0, y: 0, z: 20 };
    // ein freiliegender Voxel, dessen offene Fläche genau zur Kamera (+z) bzw. von ihr weg (−z) zeigt
    const front = asteroid.voxels.filter(v => v.x === 0 && v.y === 0).sort((a, b) => b.z - a.z)[0];
    const back = asteroid.voxels.filter(v => v.x === 0 && v.y === 0).sort((a, b) => a.z - b.z)[0];
    camera.z = front.z + 20;
    expect(facing(asteroid, front, camera)).toBeGreaterThan(0.9);
    expect(facing(asteroid, back, camera)).toBeLessThan(FACING);
  });
});

describe('Zielregel', () => {
  it.each(LEVELS.slice(0, 3).map(l => [l.model.type, l]))('%s: jedes Schiff trifft ausschließlich Würfel seiner eigenen Farbe – ein ganzes Spiel lang', (_, level) => {
    const game = createGame({ ...unbounded(level), shuffle: 0 });   // ohne Durchmischung, unbegrenzt: läuft lange genug
    const ship = { x: 0, y: -25, z: 18 };
    let time = 0;
    let checked = 0;
    while (game.state === 'play' && time < 400) {
      launchAny(game);
      for (const e of game.step(0.1, orbit(time * 0.3), () => ship)) {
        if (e.type === 'fire') {
          expect(e.shot.voxel.color).toBe(e.ship.color);
          checked++;
        }
      }
      time += 0.1;
    }
    expect(checked).toBeGreaterThan(500);
  });

  it('jeder Schuss tritt durch eine freie Fläche ein, vor der nichts mehr liegt; Flächen zu Kamera/Schiff zuerst', () => {
    const game = createGame(unbounded(LEVELS[0]));
    const ship = { x: 0, y: -25, z: 18 };
    let time = 0;
    let fired = 0;
    let toward = 0;
    while (game.state === 'play' && time < 8) {
      launchAny(game);
      const camera = orbit(time * 0.4);
      for (const e of game.step(1 / 30, camera, () => ship))
        if (e.type === 'fire') {
          fired++;
          const { voxel, normal } = e.shot;
          // „ganz außen“: vor der Eintrittsfläche liegt in gerader Linie kein Voxel mehr
          expect(clearRay(game.asteroid, voxel, normal)).toBe(true);
          const dot = p => {
            const d = [p.x - voxel.x, p.y - voxel.y, p.z - voxel.z];
            return (normal[0] * d[0] + normal[1] * d[1] + normal[2] * d[2]) / Math.hypot(...d);
          };
          if (Math.max(dot(camera), dot(ship)) >= FACING) toward++;
        }
      time += 1 / 30;
    }
    expect(fired).toBeGreaterThan(50);
    // die meisten – bei schnellem Feuer (TIMING.fireEvery) sind die zugewandten Flächen schneller abgeräumt
    expect(toward / fired).toBeGreaterThan(0.8);
  });

  it('die Wände eines Lochs sind nicht treffbar, sein Boden schon', () => {
    // Würfel 7×7×7 mit einem Schacht von oben (x = z = 0) drei Voxel tief
    const grid = new Map();
    const cube = [];
    for (let x = -3; x <= 3; x++)
      for (let y = -3; y <= 3; y++)
        for (let z = -3; z <= 3; z++) {
          if (x === 0 && z === 0 && y >= 1) continue;
          const v = { x, y, z };
          cube.push(v);
          grid.set(voxelKey(x, y, z), v);
        }
    const body = { grid, bounds: 3 };
    const at = (x, y, z) => grid.get(voxelKey(x, y, z));
    expect(hittable(body, at(0, 0, 0))).toBe(true);    // Boden: Linie nach oben frei
    expect(hittable(body, at(1, 1, 0))).toBe(false);   // Wand: schaut auf die gegenüberliegende Wand
    expect(hittable(body, at(-1, 2, 0))).toBe(false);
    expect(hittable(body, at(3, 0, 0))).toBe(true);    // Außenseite
    expect(hittable(body, at(1, 3, 0))).toBe(true);    // Oberkante neben dem Schacht: nach oben frei
  });

  it('ein Schiff sieht nur Flächen, die zu ihm zeigen und frei vor ihm liegen – nicht um die Ecke', () => {
    // Würfel 5×5×5, Schiff weit vorn (+z)
    const grid = new Map();
    for (let x = -2; x <= 2; x++)
      for (let y = -2; y <= 2; y++)
        for (let z = -2; z <= 2; z++) grid.set(voxelKey(x, y, z), { x, y, z });
    const body = { grid, bounds: 2 };
    const at = (x, y, z) => grid.get(voxelKey(x, y, z));
    const ship = { x: 0, y: 0, z: 30 };
    expect(sees(body, at(0, 0, 2), [0, 0, 1], ship)).toBe(true);     // Vorderseite
    expect(sees(body, at(0, 0, -2), [0, 0, -1], ship)).toBe(false);  // Rückseite: zeigt weg
    expect(sees(body, at(2, 0, 0), [1, 0, 0], ship, 0.1)).toBe(false);   // Seite: nur streifend
    // Schiff schräg vorn rechts: sieht die rechte Seite, aber nicht deren hinteren Rand durch den Würfel hindurch
    const side = { x: 30, y: 0, z: 10 };
    expect(sees(body, at(2, 0, 2), [1, 0, 0], side)).toBe(true);
    expect(sees(body, at(-2, 0, 2), [0, 0, 1], side)).toBe(true);    // Vorderseite links: schräg, aber frei
    grid.set(voxelKey(0, 0, 3), { x: 0, y: 0, z: 3 });               // Buckel vorn …
    expect(sees(body, at(-1, 0, 2), [0, 0, 1], { x: 30, y: 0, z: 3.5 })).toBe(false);   // … verdeckt dahinter
  });
});

describe('Spielablauf', () => {
  it('Spalten: das vorderste Schiff startet, das nächste rückt nach; Plattform darüber bevorzugt, sonst die nächste freie; alle belegt → full', () => {
    const game = createGame({ ...LEVELS[0], slots: 5 });
    const column = game.columns[2];
    const [ship, next] = column;
    const length = column.length;
    expect(game.canLaunch(2)).toBe('ok');
    expect(game.launch(2)[0]).toEqual({ type: 'launch', ship, slot: 2, column: 2 });
    expect(game.slots[2].ship).toBe(ship);
    expect(column[0]).toBe(next);   // rückt sofort nach
    expect(column).toHaveLength(length - 1);
    // Plattform 2 belegt: die nächste daneben
    const [first] = game.launch(2, 2);
    expect(Math.abs(first.slot - 2)).toBe(1);
    const [second] = game.launch(0, 2);
    expect(Math.abs(second.slot - 2)).toBe(1);
    expect(second.slot).not.toBe(first.slot);
    const [third] = game.launch(1, 2);
    expect([0, 4]).toContain(third.slot);
    expect(game.launch(3, 2)[0].slot).toBe(4 - third.slot);
    expect(game.slots.includes(null)).toBe(false);
    const front = game.columns[4][0];
    expect(game.canLaunch(4)).toBe('full');
    expect(game.launch(4)).toEqual([]);
    expect(game.columns[4][0]).toBe(front);
    // leere Spalte
    game.columns[4].length = 0;
    expect(game.canLaunch(4)).toBe('empty');
  });

  it('ist eine Farbe fertig, verlassen ihre übrigen Schiffe die Spalten (skip)', () => {
    const game = createGame({ ...LEVELS[0], crystals: 0 });
    const { color } = game.columns[0][0];
    const ships = waitingShips(game).filter(s => s.color === color);
    expect(ships.length).toBeGreaterThan(0);
    for (const v of game.asteroid.voxels) if (v.color === color && v.alive) removeVoxel(game.asteroid, v);
    const events = game.step(0.01, orbit(0));
    expect(events.filter(e => e.type === 'skip').map(e => e.ship).sort((a, b) => a.id - b.id)).toEqual(ships.sort((a, b) => a.id - b.id));
    expect(waitingShips(game).some(s => s.color === color)).toBe(false);
  });

  it('bei beliebigem Starten: Munition je Farbe ≥ Bedarf, das Spiel wird gewonnen', () => {
    const level = LEVELS.find(l => l.crystals > 0);
    const game = createGame(unbounded(level));
    const rng = createRng('spalten');
    for (let t = 0; t < 900 && game.state === 'play'; t += 0.1) {
      const filled = game.columns.flatMap((c, k) => (c.length ? [k] : []));
      if (filled.length && rng() < 0.3) game.launch(rng.pick(filled));
      game.step(0.1, orbit(t * 0.4));
      if (game.state !== 'play') break;
      // Bedarf: lebende Würfel ohne die, auf die schon ein Schuss fliegt
      const need = aliveByColor(game);
      for (const shot of game.shots) if (shot.voxel.alive) need[shot.voxel.color]--;
      const ammo = ammoByColor(game);
      for (const [color, n] of Object.entries(need)) expect(ammo[color] ?? 0).toBeGreaterThanOrEqual(n);
    }
    expect(game.state).toBe('won');
  }, 60_000);

  it('Schiff schießt erst nach dem Anflug', () => {
    const game = createGame(LEVELS[0]);
    launchAny(game);
    expect(game.step(TIMING.arrive / 2, orbit(0)).some(e => e.type === 'fire')).toBe(false);
    let fired = false;
    for (let t = 0; t < 10 && !fired; t += 0.05) fired = game.step(0.05, orbit(t)).some(e => e.type === 'fire');
    expect(fired).toBe(true);
  });

  it.each(LEVELS.map((level, i) => [i + 1, level]))('Level %i ist mit unbegrenztem Hangar immer zu gewinnen', (_, level) => {
    const game = createGame(unbounded(level));
    autoplay(game);
    expect(game.state).toBe('won');
    expect(game.destroyed).toBe(game.asteroid.total);
  }, 60_000);

  it('ein Schiff ohne Ziel ganz außen bleibt blockiert auf seiner Plattform, ohne zu schießen', () => {
    const game = createGame({ ...LEVELS[0], slots: 2 });
    const ship = deepShip(game, 900);
    game.launch(putInFront(game, ship));
    const events = [];
    for (let t = 0; t < TIMING.arrive + BLOCKED_AFTER + 1; t += 0.05) events.push(...game.step(0.05, orbit(t)));
    expect(events.some(e => e.type === 'fire' || e.type === 'leave')).toBe(false);
    expect(game.slots[0]).toMatchObject({ ship, phase: 'ready' });
    expect(game.slots[0].idle).toBeGreaterThan(BLOCKED_AFTER);
    expect(ship.ammo).toBe(5);
    expect(game.state).toBe('play');   // eine Plattform ist noch frei
  });

  it('alle Plattformen mit blockierten Schiffen belegt → verloren', () => {
    const game = createGame({ ...LEVELS[0], slots: 2 });
    game.launch(putInFront(game, deepShip(game, 900)));
    game.launch(putInFront(game, deepShip(game, 901)));
    let lost = null;
    for (let t = 0; t < 5 && !lost; t += 0.05) lost = game.step(0.05, orbit(t)).find(e => e.type === 'lost');
    expect(lost).toEqual({ type: 'lost', reason: 'jam' });
    expect(game.state).toBe('lost');
  });

  it('volle Slots ohne passende Ziele → verloren', () => {
    const game = createGame({ ...LEVELS[0], slots: 1 });
    launchAny(game);
    // alle Voxel der Schiffsfarbe als reserviert markieren: das Schiff findet kein Ziel mehr
    const color = game.slots[0].ship.color;
    for (const v of game.asteroid.voxels) if (v.color === color) v.reserved = true;
    let lost = false;
    for (let t = 0; t < 5 && !lost; t += 0.1) lost = game.step(0.1, orbit(t)).some(e => e.type === 'lost');
    expect(lost).toBe(true);
  });
});

describe('Riss-Kristalle', () => {
  const withCrystals = LEVELS.find(l => l.crystals > 0);

  it('Level ohne Kristalle haben keine, die anderen so viele wie angegeben – ab der zweiten Kernschicht', () => {
    for (const level of LEVELS) {
      const { crystals } = createGame(level).asteroid;
      expect(crystals).toHaveLength(level.crystals ?? 0);
      // Figuren mit festen Kristallen (z. B. die Augen der Maske) legen sie bewusst an die Oberfläche
      const fixed = MODELS[level.model.type].build({ radius: level.radius, ...level.model }, createRng(level.seed)).crystals;
      if (fixed?.length) continue;
      for (const c of crystals) expect(c.layer).toBeGreaterThanOrEqual(Math.min(2, level.core.length));
    }
  });

  it('je Spreng-Block genau ein Spreng-Flieger mit einer Bombe; normale Schiffe haben nie die Spreng-Farbe', () => {
    const game = createGame(withCrystals);
    const ships = waitingShips(game);
    const bombers = ships.filter(s => s.special === 'bomber');
    expect(bombers).toHaveLength(game.asteroid.crystals.length);
    for (const b of bombers) expect(b).toMatchObject({ color: BLAST, ammo: 1 });
    expect(ships.filter(s => !s.special).every(s => s.color !== BLAST)).toBe(true);
  });

  it('Kristalle liegen anfangs verdeckt in einer inneren Schicht', () => {
    const { crystals } = createGame(withCrystals).asteroid;
    for (const c of crystals) {
      expect(c.layer).toBeGreaterThanOrEqual(Math.min(2, withCrystals.core.length));
      expect(c.exposed).toBe(false);
      expect(blastReach(createGame(withCrystals).asteroid, c, blastPower(withCrystals)).length).toBeGreaterThan(20);
    }
  });

  it('Sprengkraft: nimmt mit Abstand und jedem Würfel dazwischen ab; innen liegende Würfel sind schwerer', () => {
    // Kristall im Ursprung; nach +x eine volle Reihe, nach +y nur ein einzelner Würfel im selben Abstand
    const voxels = [];
    const grid = new Map();
    const add = (x, y, z, depth = 0) => {
      const v = { x, y, z, depth, alive: true };
      voxels.push(v);
      grid.set(voxelKey(x, y, z), v);
      return v;
    };
    const crystal = add(0, 0, 0);
    for (let x = 1; x <= 4; x++) add(x, 0, 0, 4 - x);
    const lone = add(0, 4, 0, 3);
    const hits = new Map(blastReach({ voxels, grid }, crystal, 8).map(h => [h.voxel, h]));
    const far = hits.get(grid.get(voxelKey(4, 0, 0)));
    // gleicher Abstand: hinter drei Würfeln kommt drei Einheiten weniger Energie an als durch freie Bahn
    expect(hits.get(lone).energy - far.energy).toBeCloseTo(3);
    // näher dran = mehr Energie
    expect(hits.get(grid.get(voxelKey(1, 0, 0))).energy).toBeGreaterThan(far.energy);
    // Masse wächst mit der Tiefe (innen schwer, außen leicht)
    expect(hits.get(grid.get(voxelKey(1, 0, 0))).mass).toBeGreaterThan(far.mass);
    // zu viele Würfel dazwischen: kommt nichts mehr an
    expect(blastReach({ voxels, grid }, crystal, 4.5).some(h => h.voxel === far.voxel)).toBe(false);
  });

  it('ein Treffer auf den Kristall sprengt alles weg, wo noch Energie ankommt – auch nahe Hülle', () => {
    const game = createGame({ ...withCrystals, slots: 1 });
    const crystal = game.asteroid.crystals[0];
    // Schiff in Kristallfarbe direkt in den Hangar, Kristall als einziges Ziel freilegen
    game.launch(putInFront(game, { id: 999, color: crystal.color, ammo: 1 }));
    // Schacht vom Kristall nach außen graben (entlang seiner größten Achse), Kamera weit draußen in dieser Richtung
    const axis = ['x', 'y', 'z'].reduce((a, b) => (Math.abs(crystal[b]) > Math.abs(crystal[a]) ? b : a));
    const step = { x: 0, y: 0, z: 0, [axis]: Math.sign(crystal[axis]) || 1 };
    for (let k = 1; k < 20; k++) {
      const v = game.asteroid.grid.get(voxelKey(crystal.x + step.x * k, crystal.y + step.y * k, crystal.z + step.z * k));
      if (v) removeVoxel(game.asteroid, v);
    }
    for (const v of game.asteroid.voxels) if (v !== crystal && v.color === crystal.color) v.reserved = true;
    const camera = { x: crystal.x + step.x * 50, y: crystal.y + step.y * 50, z: crystal.z + step.z * 50 };
    const before = game.destroyed;
    const expected = blastReach(game.asteroid, crystal, blastPower(withCrystals)).length;
    const events = [];
    for (let t = 0; t < 3; t += 0.05) events.push(...game.step(0.05, camera));
    expect(events.find(e => e.type === 'hit')?.voxel).toBe(crystal);
    const breaks = events.filter(e => e.type === 'break');
    const blown = breaks.flatMap(e => e.voxels);
    expect(breaks[0].voxels).toHaveLength(expected);
    expect(blown.every(v => !v.alive)).toBe(true);
    expect(blown.some(v => v.layer === 0)).toBe(true);   // die Hülle reißt mit auf
    for (const e of breaks) {
      expect(e.energy).toHaveLength(e.voxels.length);
      expect(e.energy.every(n => n > 0) && e.mass.every(m => m >= 1)).toBe(true);
    }
    expect(game.destroyed).toBe(before + 1 + blown.length);
  });

  it('detonate zündet einen Kristall sofort', () => {
    const game = createGame(withCrystals);
    const crystal = game.asteroid.crystals[0];
    const events = game.detonate(crystal);
    expect(events.map(e => e.type).slice(0, 2)).toEqual(['hit', 'break']);
    expect(crystal.alive).toBe(false);
    expect(events[1].voxels.length).toBeGreaterThan(20);
    expect(events[1].voxels.every(v => !v.alive)).toBe(true);
    expect(game.detonate(crystal)).toEqual([]);
  });

  it('letzter Stein ist ein Kristall: Sprengung mit leerer Würfelliste, danach gewonnen', () => {
    // Regression: die Darstellung stürzte bei der leeren Liste ab, 'won' kam nie an – das Spiel hing
    const game = createGame(withCrystals);
    const crystal = game.asteroid.crystals[0];
    for (const v of game.asteroid.voxels) if (v.alive && v !== crystal) removeVoxel(game.asteroid, v);
    const events = game.detonate(crystal);
    const blast = events.find(e => e.type === 'break');
    expect(blast.voxels).toEqual([]);
    expect(blast.energy).toEqual([]);
    expect(game.asteroid.alive).toBe(0);
    expect(game.step(0.016, { x: 0, y: 0, z: 40 }).map(e => e.type)).toContain('won');
  });

  it('wird die Farbe fertig, während das Schiff auf der Plattform steht, fliegt es mit Restmunition ab', () => {
    const game = createGame(LEVELS[0]);
    game.launch(0, 0);
    const { ship } = game.slots[0];
    for (let t = 0; t < TIMING.arrive + 0.05; t += 0.05) game.step(0.05, orbit(t));
    for (const v of game.asteroid.voxels) if (v.color === ship.color && v.alive) removeVoxel(game.asteroid, v);
    const events = [];
    for (let t = 0; t < 2; t += 0.05) events.push(...game.step(0.05, orbit(t)));
    expect(events.some(e => e.type === 'leave' && e.ship === ship)).toBe(true);
  });

  it('Level mit Kristallen sind mit unbegrenztem Hangar zu gewinnen, Schiffe mit Restmunition fliegen ab', () => {
    const game = createGame(unbounded(withCrystals));
    autoplay(game);
    expect(game.state).toBe('won');
  });
});

describe('Simulation (Bots)', () => {
  it.each(LEVELS.map((level, i) => [i + 1, level]))('Level %i: der schlaue Bot gewinnt mit dem echten Hangar mindestens 2 von 3 Seeds', (_, level) => {
    const runs = [0, 1, 2].map(k => simulate(level, { bot: 'smart', seed: `${level.seed}#${k}` }));
    expect(runs.filter(r => r.won).length).toBeGreaterThanOrEqual(2);
  }, 120_000);

  it('beide Bots melden Starts, Fehlstarts und Sterne', () => {
    const r = simulate(LEVELS[0], { bot: 'random' });
    expect(r.launches).toBeGreaterThan(0);
    expect(r).toHaveProperty('misfires');
    const smart = simulate(LEVELS[0]);
    expect(smart).toMatchObject({ won: true, left: 0, reason: null });
    expect(smart.stars).toBeGreaterThanOrEqual(1);
  });
});

describe('Sterne und Specials', () => {
  it('Fehlstart: ein gestartetes Schiff, das blockiert stehen bleibt, zählt einmal', () => {
    const game = createGame({ ...LEVELS[0], crystals: 0 });
    launchAny(game);   // Hülle: hat sofort Ziele
    game.launch(putInFront(game, deepShip(game, 900), 1));
    for (let t = 0; t < TIMING.arrive + BLOCKED_AFTER * 4; t += 0.05) game.step(0.05, orbit(t));
    expect(game.stats.misfires).toBe(1);
  });

  it('Sterne: 0 vor dem Sieg; ★★★ bis STAR_THREE Fehlstarts, ★★ bis STAR_TWO, sonst ★', () => {
    const game = createGame({ ...LEVELS[0], crystals: 0 });
    expect(game.stars()).toBe(0);
    expect(game.stats).toEqual({ misfires: 0 });
    game.clearAll();
    game.step(0.01, orbit(0));
    expect(game.state).toBe('won');
    expect(game.stars()).toBe(3);
    game.stats.misfires = STAR_THREE;
    expect(game.stars()).toBe(3);
    game.stats.misfires = STAR_THREE + 1;
    expect(game.stars()).toBe(2);
    game.stats.misfires = STAR_TWO;
    expect(game.stars()).toBe(2);
    game.stats.misfires = STAR_TWO + 1;
    expect(game.stars()).toBe(1);
  });

  it('Plattform +1: eine Zusatz-Plattform, die jedes Schiff nutzen kann – je Versuch einmal', () => {
    const slots = 3;
    const game = createGame({ ...LEVELS[0], slots });
    for (let k = 0; k < slots; k++) launchAny(game);
    const ship = game.columns[0][0];
    expect(game.canLaunch(0)).toBe('full');
    expect(game.special('pad')).toEqual([{ type: 'pad', slot: slots }]);
    expect(game.canLaunch(0)).toBe('ok');
    expect(game.launch(0)[0]).toMatchObject({ type: 'launch', ship, slot: slots });
    expect(game.canLaunch(0)).toBe('full');
    expect(game.special('pad')).toEqual([]);
  });

  it('Farbwechsel: äußerste Blöcke anderer Farben bekommen die Farbe des vordersten Fliegers einer Spalte, er die Schüsse dazu', () => {
    const game = createGame({ ...LEVELS[0], crystals: 0 });
    const ship = game.columns[2][0];
    const ammo = ship.ammo;
    const before = ammoByColor(game);
    expect(game.special('recolor', 99)).toEqual([]);   // keine solche Spalte
    const [event] = game.special('recolor', 2);
    expect(event).toMatchObject({ type: 'recolor', ship, color: ship.color });
    expect(event.voxels.length).toBeGreaterThan(0);
    expect(event.voxels.every(v => v.color === ship.color && hittable(game.asteroid, v))).toBe(true);
    expect(ship.ammo).toBe(ammo + event.voxels.length);
    // Munition reicht weiter für jede Farbe
    const after = ammoByColor(game);
    for (const [color, alive] of Object.entries(aliveByColor(game))) expect(after[color]).toBeGreaterThanOrEqual(alive);
    expect(after[ship.color]).toBe(before[ship.color] + event.voxels.length);
    expect(game.special('recolor', 0)).toEqual([]);   // je Versuch einmal
  });

  it('Zurückziehen: Schiff auf der Plattform stellt sich mit Restmunition vorn in die Spalte darunter – je Versuch einmal', () => {
    const game = createGame({ ...LEVELS[0], crystals: 0 });
    const [event] = launchAny(game);
    const { ship, slot } = event;
    expect(game.special('recall', slot)).toEqual([]);   // landet noch – erst schussbereit zurückholbar
    for (let k = 0; k < 200 && game.slots[slot]?.phase !== 'ready'; k++) game.step(0.01, { x: 0, y: 0, z: 30 });
    expect(game.slots[slot]?.ship).toBe(ship);
    expect(game.special('recall', slot)).toEqual([{ type: 'recall', ship, slot, column: slot }]);
    expect(game.slots[slot]).toBeNull();
    expect(game.columns[slot][0]).toBe(ship);
    expect(game.special('recall', slot)).toEqual([]);
  });

  it('Supernova: reißt die Figur auf der Kameraseite weit auf', () => {
    const game = createGame(LEVELS[0]);
    const before = game.destroyed;
    const events = game.special('nova', { x: 0, y: 0, z: 30 });
    const blown = events.filter(e => e.type === 'break').flatMap(e => e.voxels);
    expect(blown.length).toBeGreaterThan(100);
    expect(game.destroyed).toBe(before + 1 + blown.length);
    // vorn, nicht hinten: der Schwerpunkt der weggesprengten Würfel liegt deutlich auf der Kameraseite (seit NOVA_POWER
    // 2,6 reicht sie tiefer – Schwerpunkt ~1,9 Voxel vor der Mitte)
    expect(blown.reduce((sum, v) => sum + v.z, 0) / blown.length).toBeGreaterThan(1.2);
  });
});
