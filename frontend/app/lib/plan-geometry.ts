type Point = [number, number];

function contains([x, y]: Point, points: Point[]) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[i], [bx, by] = points[j];
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

function edgeDistance([x, y]: Point, [ax, ay]: Point, [bx, by]: Point) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

/**
 * Punto de una zona para colocar su nombre: el más alejado de los bordes. El promedio de
 * esquinas cae fuera de los espacios en L y se desplaza hacia los lados con más puntos.
 */
export function labelPoint(points: Point[]): Point {
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const left = Math.min(...xs), top = Math.min(...ys);
  const width = Math.max(...xs) - left, height = Math.max(...ys) - top;
  const middle: Point = [left + width / 2, top + height / 2];
  let best = middle, score = -1;
  const steps = 32;
  for (let i = 1; i < steps; i++) for (let j = 1; j < steps; j++) {
    const point: Point = [left + (width * i) / steps, top + (height * j) / steps];
    if (!contains(point, points)) continue;
    const clearance = Math.min(...points.map((p, k) => edgeDistance(point, p, points[(k + 1) % points.length])));
    // A igual holgura se prefiere el punto más cercano al centro de la zona.
    const value = clearance - Math.hypot(point[0] - middle[0], point[1] - middle[1]) * 0.05;
    if (value > score) { score = value; best = point; }
  }
  return best;
}
