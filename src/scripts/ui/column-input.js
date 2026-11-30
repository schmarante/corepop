// Bedienung der Spalten (3D, render/column-view.js): Antippen einer Spalte startet ihren vordersten Flieger auf eine
// freie Plattform (bevorzugt die darüber). Tastatur: 1 … 9 startet die n-te Spalte von links.
// Was unter dem Finger liegt, weiß nur die Darstellung: `pick(clientX, clientY)` → Treffer | null (null = nichts
// Antippbares – dann gehört die Geste dem Drehen, ui/drag-rotate.js). Treffer: { column, slot } (Spalte) oder
// { recall: slot } (Flieger auf dem Deck, solange das Special „Zurückziehen“ auf ein Ziel wartet).
const TAP_SLOP = 12;   // px – mehr Bewegung ist kein Antippen mehr

/**
 * @param {HTMLElement} el  Fläche, die die Gesten bekommt (Canvas)
 * @param {{ pick: (x: number, y: number) => object | null, onTap: (hit: object) => void, columns: () => number }} handlers
 * @returns {() => void} entfernt die Listener
 */
export function attachColumnInput(el, { pick, onTap, columns }) {
  let gesture = null;   // { pointer, x, y, moved }

  const down = e => {
    if (gesture || !pick(e.clientX, e.clientY)) return;
    gesture = { pointer: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
  };
  const move = e => {
    if (gesture?.pointer === e.pointerId && Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) > TAP_SLOP) gesture.moved = true;
  };
  const up = e => {
    if (gesture?.pointer !== e.pointerId) return;
    const { moved } = gesture;
    gesture = null;
    if (moved || e.type !== 'pointerup') return;
    const hit = pick(e.clientX, e.clientY);
    if (hit) onTap(hit);
  };
  const key = e => {
    if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, dialog')) return;
    if (!/^[1-9]$/.test(e.key)) return;
    const column = Number(e.key) - 1;
    if (column < columns()) onTap({ column, slot: null });
  };

  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  addEventListener('keydown', key);
  return () => {
    el.removeEventListener('pointerdown', down);
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    removeEventListener('keydown', key);
  };
}
