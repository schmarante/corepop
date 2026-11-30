// Spalten unter dem Deck (Spiellogik: core/game.js → columns): Die Flieger stehen mit der Nase nach oben, die Munition
// als Zahl auf dem Rumpf. Vorn (oben, direkt unter dem Deck) steht das startbereite, dahinter – kleiner, dunkler – die
// wartenden; was nicht mehr hinpasst, zeigt „+n“. Startet man das vorderste, rücken die anderen sofort von unten nach.
// Liest jedes Bild die Spalten aus der Logik (Schlüssel = ship.id) und lässt jedes Schiff weich an seinen Platz gleiten –
// Nachrücken und Neues ergeben sich so von selbst. Nichts poppt: neue Flieger wachsen von unten herein, nicht mehr
// gebrauchte (Farbe fertig, 'skip') steigen auf und schrumpfen weg, ein gestarteter wird an den Hangar übergeben
// (take → hangar-view add, er fliegt von hier zur Plattform hoch).
// Ist keine Plattform frei, dimmen die vorderen Flieger etwas ab (Antippen → Wackeln).
import * as THREE from 'three';
import { createShipModel } from './ship-model.js';
import { SLOT_Z, slotSpacing } from './hangar-view.js';
import { candyMaterial } from './asteroid-view.js';
import { easeInCubic, easeOutBack } from './easing.js';

/** sichtbare Flieger je Spalte */
export const VISIBLE = 3;
/** Welteinheiten: Schiff auf der Plattform → vorderster Flieger der Spalte, → jeder weitere (stage.js STACK) */
export const FRONT_GAP = 2.7;
export const ROW_GAP = 1.3;
/** Spalten stehen so weit vor dem Deck (zur Kamera) – sonst verdeckt die gekippte Deckkante die vorderen Flieger */
const FORWARD = 1.7;
const FRONT_SIZE = 0.95;
const WAIT_SIZE = 0.72;
const WAIT_DIM = 0.45;        // wartende Flieger abgedunkelt
const FULL_DIM = 0.3;         // vorderer Flieger, solange keine Plattform frei ist
const MOVE_RATE = 13;         // 1/s – Gleiten an den neuen Platz (Nachrücken)
const ENTER_FROM = -0.9;      // neue Flieger kommen von etwas weiter unten
const SKIP = { time: 0.45, rise: 2.2 };   // nicht mehr gebraucht: steigt auf und schrumpft weg
const SHAKE = 0.35;           // s – Wackeln (keine Plattform frei)
const LABEL_ON_HULL = new THREE.Vector3(0, -0.16, 0.45);
const LABEL_SIZE = 0.62;
const MORE_PX = { w: 160, h: 72 };
const APPEAR = 0.5;
const FADE = 0.3;
// Tutorial-Anzeiger (Level 1): kleine gelbe Pyramide auf der Spitze über dem Flieger, dreht sich und federt
const INDICATOR = { radius: 0.4, height: 0.66, lift: 1.25, bounce: 0.16, bounceRate: 4.2, spin: 2.4, grow: 10 };
const approach = (rate, dt) => 1 - Math.exp(-rate * dt);

/**
 * @param {THREE.Scene} scene
 * @param {number} count  Spalten
 * @param {number} slotCount  Plattformen im Hangar (bevorzugte Plattform über einer Spalte)
 * @param {{ moreText: (n: number) => string, design?: string }} options  „+n“-Text (i18n vom Modus), Flieger-Design
 */
export function createColumnView(scene, count, slotCount, { moreText, design = 'classic' }) {
  const root = new THREE.Group();
  root.name = 'Spalten';
  scene.add(root);
  const spacing = slotSpacing(count);
  let y = -2.5;
  let age = 0;
  let vanish = null;
  /** ship.id → { model, ship, size, dim, column } */
  const items = new Map();
  /** steigen gerade auf und schrumpfen weg: { model, t, size } */
  const leaving = [];
  const arriving = new Map();   // ship.id → s, bis ein zurückgezogener Flieger in der Spalte ankommt (wächst erst dann)
  const shakes = new Array(count).fill(-1);   // s seit dem Wackeln der Spalte (-1 = ruhig)
  const target = new THREE.Vector3();
  const v = new THREE.Vector3();

  const columnX = c => (c - (count - 1) / 2) * spacing;
  const place = (c, row, out = target) => out.set(columnX(c), y - FRONT_GAP - row * ROW_GAP, SLOT_Z + FORWARD);
  /** Plattform über einer Spalte (nächste nach x) */
  const slotAbove = c => {
    const s = slotSpacing(slotCount);
    return Math.max(0, Math.min(slotCount - 1, Math.round(columnX(c) / s + (slotCount - 1) / 2)));
  };

  // „+n“ je Spalte: Text-Sprite unter der letzten sichtbaren Reihe, blendet weich
  const mores = Array.from({ length: count }, () => {
    const canvas = document.createElement('canvas');
    canvas.width = MORE_PX.w;
    canvas.height = MORE_PX.h;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, opacity: 0, depthWrite: false }));
    sprite.scale.set(0.9, 0.9 * (MORE_PX.h / MORE_PX.w), 1);
    root.add(sprite);
    return { canvas, texture, sprite, shown: 0, opacity: 0 };
  });
  function drawMore(more, n) {
    if (n === more.shown || n <= 0) return;
    more.shown = n;
    const ctx = more.canvas.getContext('2d');
    ctx.clearRect(0, 0, MORE_PX.w, MORE_PX.h);
    ctx.fillStyle = 'rgba(200,205,240,.85)';
    ctx.font = '800 40px ui-rounded, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(moreText(n), MORE_PX.w / 2, MORE_PX.h / 2);
    more.texture.needsUpdate = true;
  }

  // Tutorial-Anzeiger: Pyramide (vier Seiten, flach schattiert), Spitze nach unten; wächst weich herein/heraus
  const indicatorGeometry = new THREE.ConeGeometry(INDICATOR.radius, INDICATOR.height, 4).rotateX(Math.PI);
  const indicatorMaterial = candyMaterial({ color: 0xffe14d, emissive: 0xffc21a, emissiveIntensity: 0.85, flatShading: true, roughness: 0.25 });
  const indicator = new THREE.Mesh(indicatorGeometry, indicatorMaterial);
  indicator.name = 'Tutorial-Pyramide';
  indicator.visible = false;
  indicator.renderOrder = 6;
  root.add(indicator);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let indicatorShip = null;
  let indicatorSize = 0;
  let indicatorTime = 0;

  function create(ship, c, row) {
    const model = createShipModel(ship.color, ship.ammo, { capacity: ship.capacity, special: ship.special, design });
    model.flame.scale.setScalar(0.001);   // Triebwerk aus, bis er startet
    model.label.position.copy(LABEL_ON_HULL);
    model.label.scale.setScalar(LABEL_SIZE);
    // neu hinten: kommt von unten herein; neu vorn (zurückgezogen): wächst an Ort und Stelle
    place(c, row, model.group.position).y += row > 0 ? ENTER_FROM : 0;
    model.group.scale.setScalar(0.001);
    root.add(model.group);
    const item = { model, ship, size: 0, dim: row > 0 ? WAIT_DIM : 0, column: c, wait: arriving.get(ship.id) ?? 0 };
    arriving.delete(ship.id);
    items.set(ship.id, item);
    return item;
  }

  function disposeModel(model) {
    root.remove(model.group);
    model.dispose();
  }

  return {
    get gone() {
      return vanish !== null && vanish >= FADE;
    },
    vanish() {
      vanish ??= 0;
    },
    setY(value) {
      y = value;
    },
    /** Weltposition des vordersten Platzes einer Spalte (dorthin fliegen zurückgezogene Flieger) */
    frontPosition(column, out = new THREE.Vector3()) {
      root.updateMatrixWorld(true);
      return root.localToWorld(place(column, 0, out));
    },
    /** Modell des gestarteten Fliegers für den Hangar (hangar-view add) – oder null */
    take(ship) {
      const item = items.get(ship.id);
      if (!item) return null;
      items.delete(ship.id);
      root.remove(item.model.group);
      return item.model;
    },
    /** Zurückgezogener Flieger: erst nach `delay` s an seinem Platz hereinwachsen (solange fliegt er vom Deck her) */
    arrive(ship, delay) {
      arriving.set(ship.id, delay);
    },
    /** Farbe fertig: Flieger steigt auf und schrumpft weg */
    skip(ship) {
      const item = items.get(ship.id);
      if (!item) return;
      items.delete(ship.id);
      leaving.push({ model: item.model, t: 0, size: item.size });
    },
    /** kurzes Wackeln des vordersten Fliegers einer Spalte (keine Plattform frei) */
    shake(column) {
      if (column >= 0 && column < count) shakes[column] = 0;
    },
    /**
     * Welche Spalte liegt unter diesem Bildschirmpunkt (NDC)? Getippt wird irgendwo auf die Spalte, starten tut der
     * vorderste Flieger. @returns {{ column, slot } | null}  slot: Plattform darüber (bevorzugt beim Start)
     */
    pick(ndc, camera) {
      const top = v.set(0, y - FRONT_GAP + ROW_GAP * 0.75, SLOT_Z + FORWARD).project(camera).y;
      const bottom = v.set(0, y - FRONT_GAP - ROW_GAP * (VISIBLE - 0.2), SLOT_Z + FORWARD).project(camera).y;
      if (ndc.y > top || ndc.y < bottom) return null;
      let column = -1;
      let best = Infinity;
      for (let c = 0; c < count; c++) {
        const d = Math.abs(place(c, 0, v).project(camera).x - ndc.x);
        if (d < best) {
          best = d;
          column = c;
        }
      }
      const reach = Math.abs(place(0, 0, v).project(camera).x - target.set(columnX(0) + Math.max(spacing, 1.6) * 0.5, y - FRONT_GAP, SLOT_Z + FORWARD).project(camera).x);
      if (column < 0 || best > reach) return null;
      return { column, slot: slotAbove(column) };
    },
    /** Plattform über dieser Spalte (Tasten 1 … 9) */
    slotAbove,
    /** Tutorial: Pyramide über diesem Flieger zeigen (null = ausblenden) */
    setIndicator(shipId) {
      indicatorShip = shipId;
    },
    /** Pyramide bewegen – je Bild, auch wenn das Spiel pausiert (Tutorial-Pause) */
    updateIndicator(dt) {
      const item = indicatorShip !== null ? items.get(indicatorShip) : null;
      indicatorSize += ((item ? 1 : 0) - indicatorSize) * (1 - Math.exp(-INDICATOR.grow * dt));
      indicator.visible = indicatorSize > 0.01;
      if (!indicator.visible) return;
      indicatorTime += dt;
      const hop = reducedMotion ? 0 : Math.abs(Math.sin(indicatorTime * INDICATOR.bounceRate)) * INDICATOR.bounce;
      if (item) indicator.position.copy(item.model.group.position).add(v.set(0, INDICATOR.lift + hop, 0.4));
      if (!reducedMotion) indicator.rotation.y += INDICATOR.spin * dt;
      indicator.scale.setScalar(indicatorSize);
    },
    /** Bildschirmpunkt (NDC) eines Fliegers in den Spalten – oder null (Tutorial) */
    screenPosition(id, camera, out = new THREE.Vector3()) {
      const item = items.get(id);
      return item ? out.copy(item.model.group.position).project(camera) : null;
    },
    /**
     * @param {object[][]} columns  game.columns   @param {{ full?: boolean }} state  full: keine Plattform frei
     */
    update(columns, dt, { full = false } = {}) {
      age += dt;
      const out = vanish === null ? 1 : 1 - easeInCubic((vanish += dt) / FADE);
      const grow = age < APPEAR ? Math.max(0.001, easeOutBack(age / APPEAR)) : 1;
      const k = approach(MOVE_RATE, dt);
      const seen = new Set();

      columns.forEach((ships, c) => {
        const shakeT = shakes[c];
        if (shakeT >= 0) shakes[c] = shakeT + dt > SHAKE ? -1 : shakeT + dt;
        ships.slice(0, VISIBLE).forEach((ship, row) => {
          seen.add(ship.id);
          const item = items.get(ship.id) ?? create(ship, c, row);
          const { model } = item;
          place(c, row, target);
          if (row === 0 && shakeT >= 0) target.x += Math.sin(shakeT * 40) * 0.12 * (1 - shakeT / SHAKE);
          model.group.position.lerp(target, k);
          if (item.wait > 0) item.wait -= dt;
          else item.size += ((row === 0 ? FRONT_SIZE : WAIT_SIZE) - item.size) * k;
          item.dim += ((row > 0 ? WAIT_DIM : full ? FULL_DIM : 0) - item.dim) * k;
          model.setDim(item.dim);
          model.setAmmo(ship.ammo);
          model.label.material.opacity = (row === 0 ? 1 : 0.7) * out;
          // vorn: leichtes Schweben, „startbereit“
          model.bob.position.y = row === 0 ? Math.sin(age * 2.4 + c) * 0.05 : 0;
          model.group.scale.setScalar(Math.max(0.001, item.size * out * grow));
        });
        const more = mores[c];
        const rest = ships.length - VISIBLE;
        drawMore(more, rest);
        more.opacity += ((rest > 0 ? 1 : 0) - more.opacity) * k;
        more.sprite.material.opacity = more.opacity * out;
        place(c, VISIBLE - 0.45, more.sprite.position);
      });

      // nicht mehr in den Spalten (Levelende, übersehene): wegschrumpfen
      for (const [id, item] of items)
        if (!seen.has(id)) {
          items.delete(id);
          leaving.push({ model: item.model, t: 0, size: item.size });
        }
      for (let i = leaving.length - 1; i >= 0; i--) {
        const l = leaving[i];
        l.t += dt;
        const p = Math.min(1, l.t / SKIP.time);
        l.model.group.position.y += (SKIP.rise / SKIP.time) * dt * (1 - p);
        l.model.group.scale.setScalar(Math.max(0.001, (1 - easeInCubic(p)) * l.size * out));
        if (p >= 1) {
          disposeModel(l.model);
          leaving.splice(i, 1);
        }
      }
    },
    dispose() {
      for (const item of items.values()) disposeModel(item.model);
      for (const l of leaving) disposeModel(l.model);
      items.clear();
      leaving.length = 0;
      for (const m of mores) {
        m.sprite.material.dispose();
        m.texture.dispose();
      }
      indicatorGeometry.dispose();
      indicatorMaterial.dispose();
      scene.remove(root);
    },
  };
}
