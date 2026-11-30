// Modell „Goldmünze“ (eigenes Design): eine dicke Comic-Münze, die zur Kamera schaut (Scheibe in der x-y-Ebene) und
// sich beim Drehen um die Hochachse von beiden Seiten zeigt. Vorn ein erhabener fünfzackiger Stern, hinten der
// corepop-Würfel (der Spreng-Kristall aus dem Logo) als Prägung in Schrägansicht: drei Flächen in drei Goldtönen mit
// dunklen Kanten. Rundum ein erhabener Rand, die Seite ist geriffelt (Streifen hell/dunkel). Die Prägungen sind
// genau einen Voxel hoch und von einer dunklen Linie umrandet – sonst gehen sie im Gold unter.
// Der bunte Kern steckt in der dicken Scheibe.

/** Farben der Außenhaut (für Tests/Übersicht) */
export const SKIN_COLORS = ['a', 'd', 'q'];

const STAR_POINTS = 5;
const STAR_INNER = 0.47;   // Innenradius des Sterns (Anteil vom Außenradius) – dick, damit er bei ~10 Voxeln lesbar bleibt
const REEDS = 18;          // Riffel auf dem Rand

/** @param {{ radius: number }} params  radius: Radius der Scheibe in Voxeln */
export function coinModel({ radius: R }) {
  const half = Math.max(2, Math.round(R * 0.3));   // halbe Dicke ohne Rand und Prägung
  const rimFrom = R - 1.6;                           // ab hier ist der Rand einen Voxel höher
  const face = half + 1;                             // z der Prägung bzw. Randoberkante

  // Stern (vorn): Spitze nach oben, Außenradius 0,66·R
  const starOuter = R * 0.66;
  const star = Array.from({ length: STAR_POINTS * 2 }, (_, k) => {
    const r = k % 2 ? starOuter * STAR_INNER : starOuter;
    const a = Math.PI / 2 + (k * Math.PI) / STAR_POINTS;
    return [Math.cos(a) * r, Math.sin(a) * r - R * 0.04];
  });
  const inStar = (x, y) => inPolygon(x, y, star);

  // Würfel (hinten) in Schrägansicht: Sechseck aus Deckel (oben) und zwei Seitenflächen
  const cube = R * 0.6;
  const cos30 = Math.cos(Math.PI / 6);
  const tan30 = Math.tan(Math.PI / 6);
  const inCube = (x, y) => Math.abs(x) <= cube * cos30 + 0.3 && Math.abs(y) <= cube - Math.abs(x) * tan30 + 0.3;
  /** Fläche des Würfels: 'top' | 'left' | 'right' | 'edge' (Kante zwischen zwei Flächen) */
  const cubeFace = (x, y) => {
    const rise = Math.abs(x) * tan30;
    if (Math.abs(y - rise) < 0.6 && y > -0.3) return 'edge';   // Kanten vom Mittelpunkt nach links/rechts oben
    if (Math.abs(x) < 0.6 && y < 0.3) return 'edge';           // Kante vom Mittelpunkt nach unten
    if (y > rise) return 'top';
    return x < 0 ? 'left' : 'right';
  };

  // Rückseite wird von hinten betrachtet: x spiegeln, damit der Würfel von dort richtig herum steht
  const relief = (x, y, z) => (z > 0 ? inStar(x, y) : inCube(-x, y));
  const nearRelief = (x, y, z) =>
    !relief(x, y, z) && [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].some(([dx, dy]) => relief(x + dx, y + dy, z));

  return {
    bounds: Math.ceil(R) + 1,
    solid(x, y, z) {
      const r = Math.hypot(x, y);
      if (r > R + 0.3) return false;
      if (Math.abs(z) <= half) return true;
      if (Math.abs(z) > face) return false;
      return r >= rimFrom || relief(x, y, z);
    },
    skin(x, y, z) {
      const r = Math.hypot(x, y);
      // geriffelte Seite: Streifen hell/dunkel rundum
      if (r >= R - 0.5 && Math.abs(z) <= half) {
        const k = Math.floor(((Math.atan2(y, x) / (2 * Math.PI)) * REEDS + REEDS) % REEDS);
        return k % 2 ? 'd' : 'a';
      }
      if (r >= rimFrom) return 'q';   // Randoberkante: hell
      if (Math.abs(z) < half) return 'a';
      // Vorderseite: heller Stern, dunkel umrandet, Feld in Gold
      if (z > 0) {
        if (inStar(x, y)) return 'q';
        return nearRelief(x, y, z) ? 'd' : 'a';
      }
      // Rückseite: Würfel mit drei Tönen (Deckel hell, links Gold, rechts dunkel), Kanten und Umriss dunkel
      if (inCube(-x, y)) {
        const f = cubeFace(-x, y);
        return f === 'top' ? 'q' : f === 'left' ? 'a' : 'd';
      }
      return nearRelief(x, y, z) ? 'd' : 'a';
    },
  };
}

/** Punkt (x, y) im (auch nicht konvexen) Polygon – Strahl-Test */
function inPolygon(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
