// Dibujos propios para las imágenes de la guía: ni fotos del catálogo, ni planos de constructoras, ni espacios de clientes.
const svg = (width: number, height: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
const rect = (x: number, y: number, w: number, h: number, fill: string, more = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${more}/>`;
const times = (n: number, draw: (i: number) => string) => Array.from({ length: n }, (_, i) => draw(i)).join("");

function tiles(columns: number, rows: number, colors: string[], joint: string, detail = "") {
  const w = 800 / columns, h = 800 / rows;
  return svg(800, 800, rect(0, 0, 800, 800, joint) + times(rows, r => times(columns, c =>
    rect(c * w + 2, r * h + 2, w - 4, h - 4, colors[(r * 7 + c * 3 + r * c) % colors.length]))) + detail);
}
const veins = (color: string) => `<g fill="none" stroke="${color}" stroke-width="5" opacity=".5">${times(6, i =>
  `<path d="M${i * 170 - 120} 0C${i * 170 + 40} 220 ${i * 170 - 60} 430 ${i * 170 + 130} 800"/>`)}</g>`;

/** Sala vista de frente: en obra gris, o con el piso, las paredes y el cielo raso elegidos. */
function room(done: boolean) {
  const c = done ? { ceiling: "#fbfaf7", back: "#f1ede5", left: "#e4dfd5", right: "#e9e4da", floor: "#b98a5c", line: "#94683f" }
    : { ceiling: "#a9a7a2", back: "#bdbab4", left: "#a5a29c", right: "#afaca6", floor: "#918e88", line: "#7d7a75" };
  const plank = (i: number) => { const x = -900 + i * 150; return `<path d="M${600 + (x - 600) * .36} 610L${x} 900" stroke="${c.line}" stroke-width="3"/>`; };
  return svg(1200, 900, `
    <path d="M0 0H1200L930 170H270Z" fill="${c.ceiling}"/><path d="M0 0L270 170V610L0 900Z" fill="${c.left}"/>
    <path d="M1200 0L930 170V610L1200 900Z" fill="${c.right}"/>${rect(270, 170, 660, 440, c.back)}
    <path d="M270 610H930L1200 900H0Z" fill="${c.floor}"/>
    ${done ? times(21, plank) + `<path d="M225 660H975M150 740H1050" stroke="${c.line}" stroke-width="2" opacity=".5"/>`
      : times(9, i => `<circle cx="${330 + i * 70}" cy="${230 + (i * 97) % 330}" r="${5 + i % 4}" fill="#a3a09a"/>`) + `<path d="M270 320H930M270 460H930" stroke="#aeaba5" stroke-width="3"/>`}
    <path d="M70 215L205 262V520L70 590Z" fill="${done ? "#dcecf5" : "#cfd9de"}" stroke="${done ? "#fff" : "#8d8a85"}" stroke-width="12"/>
    <path d="M138 240V555" stroke="${done ? "#fff" : "#8d8a85"}" stroke-width="7"/>
    ${done ? `<path d="M270 598H930V610H270Z" fill="#fff"/><ellipse cx="620" cy="735" rx="330" ry="72" fill="#ded6c8"/>
      ${rect(420, 235, 120, 150, "#fff", 'stroke="#3a4a57" stroke-width="8"')}<path d="M440 360L475 300L500 330L520 285V365H440Z" fill="#c08a3e"/>
      ${rect(565, 235, 120, 150, "#fff", 'stroke="#3a4a57" stroke-width="8"')}<circle cx="625" cy="310" r="32" fill="#35566e"/>
      ${rect(380, 455, 440, 130, "#35566e", 'rx="26"')}${rect(350, 505, 70, 135, "#2c4a60", 'rx="22"')}${rect(780, 505, 70, 135, "#2c4a60", 'rx="22"')}
      ${rect(405, 545, 390, 80, "#41677f", 'rx="16"')}${rect(450, 480, 90, 75, "#e2b04a", 'rx="14"')}${rect(660, 480, 90, 75, "#f1ede5", 'rx="14"')}
      <ellipse cx="610" cy="722" rx="120" ry="28" fill="#8a5f38"/>${rect(602, 725, 16, 55, "#6f4a29")}
      <path d="M885 640V390" stroke="#3a4a57" stroke-width="8"/><path d="M850 395H920L905 335H865Z" fill="#f6dfa4"/>
      <ellipse cx="600" cy="92" rx="70" ry="13" fill="#f6dfa4"/>` : ""}`);
}

/** Cada área ocupa un rectángulo del plano, en metros aproximados. */
export const areas = [
  ["Sala", "Sala", 0, 0, 40, 42], ["Comedor", "Comedor", 0, 42, 40, 26], ["Cocina", "Cocina", 0, 68, 24, 32],
  ["Zona de Labores", "Zona de Labores", 24, 68, 16, 32], ["Baño", "Baño social", 40, 68, 20, 32],
  ["Habitación", "Habitación principal", 60, 0, 40, 50], ["Baño", "Baño principal", 40, 0, 20, 34], ["Habitación", "Habitación 2", 60, 50, 40, 50],
] as const;
function plan() {
  const x = (n: number) => 60 + n * 10.8, y = (n: number) => 60 + n * 8.8;
  const furniture = `<g fill="none" stroke="#9aa7b2" stroke-width="4">
    ${rect(100, 100, 90, 230, "none", 'rx="14"')}${rect(240, 170, 90, 90, "none", 'rx="8"')}${rect(190, 470, 150, 90, "none", 'rx="10"')}
    ${rect(75, 690, 60, 230, "none")}${rect(330, 860, 60, 60, "none")}${rect(520, 80, 60, 90, "none", 'rx="20"')}${rect(520, 860, 60, 70, "none", 'rx="20"')}
    ${rect(850, 90, 230, 200, "none", 'rx="10"')}${rect(850, 660, 230, 170, "none", 'rx="10"')}</g>`;
  return svg(1200, 1000, rect(0, 0, 1200, 1000, "#fff") + furniture
    + areas.map(([, , left, top, w, h]) => rect(x(left), y(top), w * 10.8, h * 8.8, "none", 'stroke="#26394a" stroke-width="10"')).join("")
    + rect(60, 60, 1080, 880, "none", 'stroke="#26394a" stroke-width="18"'));
}
export const zones = areas.map(([space, label, left, top, w, h], i) => {
  const x = (n: number) => (60 + n * 10.8) / 1200, y = (n: number) => (60 + n * 8.8) / 1000;
  return { id: `19000000-0000-4000-8000-00000000000${i + 1}`, space, label,
    points: [[x(left), y(top)], [x(left + w), y(top)], [x(left + w), y(top + h)], [x(left), y(top + h)]] };
});

export const art: Record<string, string> = {
  roble: tiles(3, 5, ["#b98a5c", "#c2966a", "#ae7f52", "#bd9063"], "#8f6842", `<g stroke="#94683f" stroke-width="2" opacity=".45">${times(26, i => `<path d="M0 ${i * 31 + 9}Q400 ${i * 31 + (i % 3) * 8} 800 ${i * 31 + 12}" fill="none"/>`)}</g>`),
  gris: tiles(3, 3, ["#b4b8ba", "#bcc0c2", "#adb1b4"], "#8e9396"),
  arena: tiles(3, 3, ["#dccdb4", "#e2d4bd", "#d6c6ab"], "#b9a98d"),
  blanco: tiles(3, 6, ["#e3eaee", "#dbe4e9", "#e7edf0"], "#b3c0c8"),
  marmol: tiles(2, 2, ["#e6e3de", "#dfdcd7"], "#c3beb6", veins("#a7a199")),
  antes: room(false), despues: room(true), plano: plan(),
};
