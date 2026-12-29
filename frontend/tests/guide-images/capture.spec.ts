import { readdirSync, writeFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import sharp from "sharp";
import { art, zones } from "./art";

// Captura las pantallas de la Guía de uso con un proyecto inventado. Todo lo que se ve es ficticio.
const id = (kind: number, n = 1) => `${kind}0000000-0000-4000-8000-00000000000${n}`;
const user = { id: id(1), aud: "authenticated", role: "authenticated", email: "asesor@ejemplo.test", app_metadata: {}, user_metadata: {}, created_at: "2026-11-18T00:00:00Z" };
const home = { id: id(2), owner_id: user.id, name: "Casa de ejemplo", client: "Familia Ejemplo", city: "Cali", base_date: "2026-12-29", execution_date: "2027-03-15",
  project_type: "remodelacion", revision: 1, updated_at: "2026-12-29T14:00:00Z" };
const flat = { ...home, id: id(2, 2), name: "Apartamento de ejemplo", project_type: "obra_gris", builder_id: id(4), builder_project_id: id(5), builder_unit_id: id(6), updated_at: "2026-12-28T14:00:00Z" };
const measured = (n: number, space: string, width: string, length: string) => ({ id: id(3, n), owner_id: user.id, project_id: home.id, name: `Ambiente ${n}`, space, width, length,
  wall_height: "2.4", plumbing: space === "Sala" ? "No" : "Sí", floor: "Demoler", lighting: "Natural", photo_name: "", revision: 1 });
const drawn = (n: number, space: string, name: string) => ({ ...measured(n, space, "", ""), project_id: flat.id, name, wall_height: "" });
const visits = [measured(1, "Sala", "4.2", "3.6"), measured(2, "Cocina", "3", "2.6"), measured(3, "Baño", "2.2", "1.5"),
  drawn(4, "Sala", "Sala"), drawn(5, "Cocina", "Cocina"), drawn(6, "Comedor", "Comedor")];

const batch = id(9);
const reference = (row: number, sku: string, name: string, category: string, dimensions: string, picture: string, price: string) => ({
  id: `${batch}:${row}`, sku, name, category, material: row === 3 ? "Cerámica" : "Porcelanato", finish: "Mate", dimensions, description: "", unit: "m2", prices: [],
  images: [{ url: `/guia-ejemplo/${picture}.svg`, ambiguous: false }],
  rates: ["Bogotá", "Cali"].map((city, i) => ({ city, unit: "m2", amount_cop: String(Number(price) + (i ? 0 : 4000)), valid_from: "2027-01-01", valid_until: "2027-12-31" })) });
const catalog = [
  reference(1, "PIS-101", "Roble natural", "Piso", "20 x 120 cm", "roble", "128000"), reference(2, "PIS-102", "Gris urbano", "Piso", "60 x 60 cm", "gris", "112000"),
  reference(3, "PIS-103", "Arena clara", "Piso", "60 x 60 cm", "arena", "84000"), reference(4, "PAR-201", "Blanco brillante", "Pared", "30 x 60 cm", "blanco", "76000"),
  reference(5, "PAR-202", "Mármol claro", "Pared", "60 x 120 cm", "marmol", "135000"),
];
const line = (row: number, target: string, quantity: string) => ({ product_id: `${batch}:${row}`, sku: catalog[row - 1].sku, name: catalog[row - 1].name, target, quantity, unit: "m2" });
const finishes = { wall: "estucado_liso", ceiling: "drywall_liso" };
const rooms: Record<string, { selection: ReturnType<typeof line>[]; finishes: Partial<typeof finishes> }> = {
  [id(3, 1)]: { selection: [line(1, "Piso", "15.12")], finishes },
  [id(3, 2)]: { selection: [line(1, "Piso", "7.8"), line(4, "Pared", "9")], finishes },
  [id(3, 3)]: { selection: [line(2, "Piso", "3.3"), line(5, "Pared", "12")], finishes },
  [id(3, 4)]: { selection: [line(1, "Piso", "1")], finishes },
  [id(3, 5)]: { selection: [line(1, "Piso", "1")], finishes: { ceiling: "estuco" } },
};
const progress = Object.fromEntries(Object.entries(rooms).map(([room, { selection, finishes: f }]) => [room, {
  finishes: selection.length + Object.keys(f).length, missing: "wall" in f || selection.some(s => s.target === "Pared") ? [] : ["muros"] }]));

function quotation() {
  const names = new Map(visits.map(v => [v.id, v.space]));
  const rated = (room_id: string, base: { product_id: string; sku: string; name: string; target: string; quantity: string; unit: string }, unit: number, kind?: string) => ({
    ...base, ...(kind ? { kind } : {}), room_id, room: names.get(room_id), unit_amount_minor: String(unit), minor_unit_scale: 0, currency: "COP", line_total_minor: String(Math.round(unit * Number(base.quantity))) });
  const work = (key: string, name: string, target: string, quantity: string) => ({ product_id: key, sku: "", name, target, quantity, unit: "m2" });
  const lines = [[1, "37.44", "15.12"], [2, "17.88", "7.8"], [3, "5.76", "3.3"]].flatMap(([n, walls, ceiling]) => {
    const room = id(3, Number(n));
    return [...rooms[room].selection.map(s => rated(room, s, Number(catalog.find(c => c.id === s.product_id)!.rates[1].amount_cop))),
      rated(room, work("finish:wall", "Estucado liso", "Muros", String(walls)), 32000, "finish"), rated(room, work("finish:ceiling", "Drywall liso", "Cielo raso", String(ceiling)), 78000, "finish")];
  });
  const subtotal = lines.reduce((sum, l) => sum + Number(l.line_total_minor), 0), discount = Math.round(subtotal * .05), iva = Math.round((subtotal - discount) * .19);
  return { project: { ...home }, currency: "COP", minor_unit_scale: 0, lines, discount: { type: "percent", value: "5" }, iva: { enabled: true, rate: "19" },
    validity: { from: "2027-01-01", until: "2027-12-31" }, totals: { subtotal_minor: String(subtotal), discount_minor: String(discount), taxable_minor: String(subtotal - discount),
      iva_minor: String(iva), total_minor: String(subtotal - discount + iva) } };
}

let role = "asesor";
async function open(page: Page, path: string, size = { width: 780, height: 1000 }, as = "asesor") {
  role = as;
  await page.setViewportSize(size);
  await page.route("**/guia-ejemplo/*.svg*", route => route.fulfill({ contentType: "image/svg+xml", body: art[new URL(route.request().url()).pathname.split("/").at(-1)!.replace(".svg", "")] }));
  await page.route("http://127.0.0.1:54321/**", route => {
    const { pathname, searchParams } = new URL(route.request().url());
    if (pathname.startsWith("/storage/v1/object/sign/builder-plans/")) return route.request().method() === "POST"
      ? route.fulfill({ json: { signedURL: pathname.replace("/storage/v1", "") + "?token=local" } }) : route.fulfill({ contentType: "image/svg+xml", body: art.plano });
    const asked = searchParams.get("id");
    const answers: Record<string, unknown> = {
      "/auth/v1/token": { access_token: "t", refresh_token: "r", token_type: "bearer", expires_in: 3600, user }, "/auth/v1/user": user, "/rest/v1/rpc/current_user_role": role,
      "/rest/v1/projects": asked ? [home, flat].find(p => asked === "eq." + p.id) ?? null : [home, flat],
      "/rest/v1/project_visits": visits,
      "/rest/v1/builders": [{ id: id(4), name: "Constructora de ejemplo" }],
      "/rest/v1/builder_projects": [{ id: id(5), builder_id: id(4), name: "Torre de ejemplo", city: "Cali", plan_group: null }],
      "/rest/v1/builder_project_units": [{ id: id(6), builder_project_id: id(5), area_m2: 60, plan_path: "ejemplo.webp", plan_label: "Apartamento de ejemplo" }],
      "/rest/v1/builder_plan_zones": zones,
    };
    return route.fulfill({ json: answers[pathname] ?? [] });
  });
  const terms = { revision: 1, payload: { discount: { type: "percent", value: "5" }, iva: { enabled: true, rate: "19" } } };
  await page.route("**/api/v1/**", route => {
    const { pathname, searchParams } = new URL(route.request().url());
    const room = pathname.match(/\/rooms\/([0-9a-f-]{36})\//)?.[1];
    if (pathname.endsWith("/catalog/products")) {
      if (searchParams.get("source") === "published") return route.fulfill({ json: { mode: "published", next_offset: null, items: [] } });
      const q = searchParams.get("q"), items = q ? catalog.filter(c => c.sku === q || c.name.includes(q)) : catalog;
      return route.fulfill({ json: { mode: "staging_review", next_offset: null, total: items.length, facets: {}, items } });
    }
    if (pathname.endsWith("/admin/catalog/prices")) return route.fulfill({ json: { version: "v1", prices: catalog[0].rates.map(r => ({ ...r, valid_until: "2028-01-01" })) } });
    if (pathname.endsWith("/admin/catalog/candidates")) return route.fulfill({ json: { items: [], next_offset: null } });
    if (pathname.endsWith("/rooms/progress")) return route.fulfill({ json: progress });
    if (pathname.endsWith("/rooms/sync")) return route.fulfill({ json: { rooms: {}, waiting: [] } });
    if (pathname.endsWith("/renders")) return route.fulfill({ json: { enabled: true, budget_available: true, items: room !== id(3, 1) ? [] : [{ id: "r1", status: "succeeded", error: null,
      created_at: "2026-12-29T15:20:00Z", url: "/guia-ejemplo/despues.svg?t=1", photo_url: "/guia-ejemplo/antes.svg?t=1", products: ["Piso: Roble natural"], wall: "estucado_liso", ceiling: "drywall_liso", instructions: "" }] } });
    if (pathname.endsWith("/configuration") && room) return route.fulfill({ json: { photo_url: room === id(3, 1) ? "/guia-ejemplo/antes.svg" : null,
      ...(room === id(3, 1) && searchParams.size === 0 ? { render_url: "/guia-ejemplo/despues.svg?t=1" } : {}),
      record: rooms[room] ? { revision: 1, source_revision: 1, snapshot: { ...rooms[room], photo_key: room === id(3, 1) ? "sala.jpg" : null } } : null } });
    if (pathname.includes("/drafts/quotation_terms/")) return route.fulfill({ json: { record: terms } });
    if (pathname.includes("/drafts/")) return route.fulfill({ json: { record: null } });
    if (pathname.endsWith("/quotations/preview")) return route.fulfill({ json: quotation() });
    if (pathname.endsWith("/quotations")) return route.fulfill({ json: [] });
    return route.fulfill({ json: {} });
  });
  await page.goto(path);
  await page.getByLabel("Correo", { exact: true }).fill(user.email);
  await page.getByLabel("Contraseña", { exact: true }).fill("local-test-only");
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(page.getByRole("navigation", { name: "Navegación principal" })).toBeVisible();
}

/** Guarda lo que ocupa un elemento en WebP: hasta `tall` píxeles de alto y con `margin` alrededor si no tiene el suyo. */
async function save(page: Page, target: Locator, name: string, { tall = Infinity, margin = 0, background = "#ffffff" } = {}) {
  await page.addStyleTag({ content: "nextjs-portal, .studio-toast { display: none !important } *, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important } ::-webkit-scrollbar { display: none } .studio-sidebar { visibility: hidden } .miranda-dialog { border-radius: 0 !important }" });
  await target.scrollIntoViewIfNeeded();
  // Sin cursor encima: resaltaría un botón o un área que nadie eligió.
  await page.mouse.move(0, 0);
  await expect.poll(() => target.evaluate(node => [...node.querySelectorAll("img")].every(img => img.complete && img.naturalWidth > 0))).toBe(true);
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); });
  const shot = await target.screenshot();
  const { width, height } = await sharp(shot).metadata();
  const side = margin * 2;
  await sharp(shot).extract({ left: 0, top: 0, width: width!, height: Math.min(height!, Math.round(tall * 2)) })
    .extend({ top: side, bottom: side, left: side, right: side, background }).webp({ quality: 80 }).toFile(`public/guia/${name}.webp`);
}
const project = (step = "", room = 1) => `/?view=Proyectos&project=${home.id}&room=${id(3, room)}${step}`;
const studio = (page: Page) => page.getByRole("region", { name: "Cotización del proyecto" });

test.beforeEach(async ({ page }) => page.clock.setFixedTime(new Date("2026-12-29T10:30:00-05:00")));
test.afterAll(async () => {
  const sizes = await Promise.all(readdirSync("public/guia").sort().map(async file => {
    const { width, height } = await sharp(`public/guia/${file}`).metadata();
    return `  ${file.replace(".webp", "")}: [${width}, ${height}],\n`;
  }));
  writeFileSync("app/lib/guide-sizes.ts", `// Generado por \`npm run guide:images\`: ancho y alto de cada imagen de public/guia.\nexport const guideSizes: Record<string, [number, number]> = {\n${sizes.join("")}};\n`);
});

test("inicio", async ({ page }) => {
  await open(page, "/");
  await expect(page.getByText("Casa de ejemplo").first()).toBeVisible();
  await save(page, page.locator("#workspace-content"), "inicio", { tall: 700 });
});
test("proyecto", async ({ page }) => {
  await open(page, "/?view=Proyectos", { width: 780, height: 1300 });
  await page.getByRole("button", { name: "Nuevo proyecto" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(/Nombre del proyecto/).fill("Casa de ejemplo");
  await dialog.getByLabel(/^Cliente/).fill("Familia Ejemplo");
  await dialog.getByLabel(/^Ciudad/).selectOption("Cali");
  await dialog.getByLabel(/Fecha prevista de ejecución/).fill("2027-03-15");
  await save(page, dialog, "proyecto");
});
test("medidas", async ({ page }) => {
  await open(page, project());
  await save(page, page.getByRole("region", { name: "Medidas de Sala" }), "medidas");
});
test("plano", async ({ page }) => {
  await open(page, `/?view=Proyectos&project=${flat.id}&room=${id(3, 5)}`);
  const plan = page.locator("#project-plan");
  await expect(plan.getByRole("button", { name: /Configurar Cocina/ })).toBeVisible();
  await expect(plan.getByText("Falta: muros")).toBeVisible();
  await save(page, plan, "plano", { margin: 20, background: "#f4f6f8" });
});
test("acabados y comparación", async ({ page }) => {
  await open(page, project("", 2));
  await page.getByRole("button", { name: "Foto y materiales", exact: true }).click();
  const base = page.getByRole("region", { name: /^Acabados base/ });
  await expect(base.getByText("Roble natural").first()).toBeVisible();
  await save(page, base, "acabados");
  await base.getByRole("button", { name: "Cambiar piso" }).click();
  await page.getByRole("group", { name: "Tipo de piso" }).getByRole("button", { name: /^Porcelanato/ }).click();
  await page.getByRole("button", { name: "Comparar", exact: true }).first().click();
  await page.getByRole("button", { name: "Comparar", exact: true }).first().click();
  await save(page, page.locator(".material-compare"), "comparar", { margin: 20 });
});
test("render", async ({ page }) => {
  await open(page, project());
  await page.getByRole("button", { name: "Render con IA" }).click();
  const item = page.locator(".render-list > li").first();
  await expect(item.getByRole("button", { name: "Usar en la presentación" })).toBeVisible();
  await save(page, item, "render", { margin: 20 });
});
test("cotización, presentación y emisión", async ({ page }) => {
  await open(page, project("&step=quote"));
  await expect(studio(page).getByText(/Total:/)).toBeVisible();
  await studio(page).locator("summary", { hasText: "Descuento e IVA" }).click();
  await save(page, studio(page).getByRole("list", { name: "Preparar la propuesta" }), "cotizacion", { margin: 20 });
  await studio(page).getByRole("button", { name: "Emitir cotización" }).click();
  await save(page, page.getByRole("dialog"), "emitir");
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1024, height: 700 });
  await studio(page).getByRole("button", { name: "Presentar al cliente" }).click();
  const stage = page.getByRole("dialog");
  await stage.getByRole("navigation").getByRole("button", { name: "Sala" }).click();
  await save(page, stage, "presentacion");
});
test("precios", async ({ page }) => {
  await open(page, "/?view=Cat%C3%A1logo", { width: 780, height: 1500 }, "administrador");
  await page.getByRole("button", { name: "Revisar y editar", exact: true }).click();
  await page.getByRole("button", { name: "Editar ficha y precios" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("group", { name: "Tarifa 2" })).toBeVisible();
  await save(page, dialog.locator("fieldset", { has: page.locator("#catalog-prices") }).last(), "precios");
});
