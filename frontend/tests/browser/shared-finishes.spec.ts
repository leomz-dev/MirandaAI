import { test, expect, type Page } from "@playwright/test";
import { roomChoices } from "../../../backend/src/room-progress";
import { normalizeFinishes, type RoomFinishes } from "../../../backend/src/project-scope";
import { choiceKey, follows, isEmptyPart, partKey, refitted, roomRoles, sameMeasures, sharedChoice, sharedParts, withOrigin, withOwnTiles, withShared, type Measures, type RoomContent, type SharedPart, type Spread } from "../../../backend/src/shared-finishes";

type Line = { product_id: string; sku?: string; name?: string; target: string; quantity: string; unit: "unit" | "m2" | "ml"; category?: string };
type Config = { revision: number; source_revision: number; snapshot: { selection: Line[]; photo_key: string | null; finishes: Partial<RoomFinishes>; review_quantities?: boolean; measures?: Measures } };
type Post = { selection: Line[]; finishes: RoomFinishes; share?: SharedPart[]; expected_revision: number; source_revision: number; photo_key: string | null; review_quantities?: boolean; measures?: Measures };

const owner = "10000000-0000-4000-8000-000000000001", projectId = "20000000-0000-4000-8000-000000000001", batch = "90000000-0000-4000-8000-000000000001";
const roomId = (n: number) => `30000000-0000-4000-8000-00000000000${n}`;
const reference = (row: number, name: string, category: string) => ({ id: `${batch}:${row}`, sku: `REF-${row}`, name, category, material: "Porcelanato", finish: "Mate", unit: "m2", images: [],
  prices: [], rates: [{ city: "Barranquilla", unit: "m2", amount_cop: "50000", valid_from: "2027-01-01", valid_until: "2027-12-31", test: true }] });
const catalog = [reference(2, "Piso claro", "Piso"), reference(3, "Piso oscuro", "Piso"), reference(4, "Enchape blanco", "Pared"),
  { ...reference(5, "Aplique", "Iluminación"), unit: "unit" }, reference(6, "Pintura blanca", "Pared")];
const line = (row: number, target: string, quantity: string): Line => ({ product_id: `${batch}:${row}`, sku: `REF-${row}`, name: catalog[row - 2].name, target, quantity, unit: "m2" });

/** Proyecto ficticio: guarda cada ambiente y reparte el piso y las paredes con la misma regla que el servidor. */
async function openProject(page: Page, type: "remodelacion" | "obra_gris", rooms: [space: string, width?: string, length?: string, height?: string][], saved: Record<string, Config> = {}) {
  const user = { id: owner, email: "asesor@example.test", role: "authenticated", app_metadata: {}, user_metadata: {} };
  const project = { id: projectId, owner_id: owner, name: "Casa compartida", client: "Cliente", city: "Barranquilla", base_date: "2026-12-01", execution_date: "2027-01-12",
    project_type: type, revision: 1, updated_at: "2026-12-01T12:00:00Z" };
  const visits = rooms.map(([space, width = "", length = "", wall_height = ""], i) => ({ id: roomId(i + 1), owner_id: owner, project_id: projectId, name: `Ambiente ${i + 1}`, space, width, length, wall_height,
    plumbing: "", floor: "", lighting: "", photo_name: "", revision: 1 }));
  const db = { saved, visits, posts: [] as (Post & { room: string })[], syncs: 0, down: false, mute: false, refused: 0, before: null as null | (() => Promise<void>) };
  function spread(parts: readonly SharedPart[], skip: string[], fillOnly: boolean, source?: Post): Spread {
    const result: Spread = { rooms: {}, waiting: [] };
    for (const visit of visits.filter(v => !skip.includes(v.id))) {
      const roles = roomRoles(visit.space), config = db.saved[visit.id];
      if (!roles) continue;
      const before = contentOf(visit), measures = { width: visit.width, length: visit.length, height: visit.wall_height }, known = config?.snapshot.measures;
      const selection = known && type !== "obra_gris" && !sameMeasures(known, measures) ? refitted(before.selection, known, measures) : before.selection;
      let next = selection === before.selection ? before : { ...before, selection };
      for (const part of parts) {
        const choice = source ? sharedChoice(source, part) : choices(visit.id)[part];
        if (!choice || !follows(roles[part], before, part) || (fillOnly && roles[part] === "common" && !isEmptyPart(before, part)) || partKey(next, part) === choiceKey(choice, part)) continue;
        const filled = withShared(next, choice, part, { measures, byArea: type === "obra_gris" });
        if (filled) next = filled; else result.waiting.push(visit.id);
      }
      if (next !== before) db.saved[visit.id] = { revision: (config?.revision ?? 0) + 1, source_revision: visit.revision, snapshot: { photo_key: config?.snapshot.photo_key ?? null, measures, ...next } };
      if (next !== before || !fillOnly) result.rooms[visit.id] = roomChoices(next);
    }
    return result;
  }
  const contentOf = (v: { id: string; space: string }): RoomContent<Line> => withOwnTiles<Line>({ selection: db.saved[v.id]?.snapshot.selection ?? [],
    finishes: normalizeFinishes(db.saved[v.id]?.snapshot.finishes) }, roomRoles(v.space));
  function choices(except: string) {
    const first = (part: SharedPart) => {
      const found = visits.filter(v => v.id !== except && roomRoles(v.space)?.[part] === "common" && db.saved[v.id]).map(contentOf).find(c => !isEmptyPart(c, part)); return found ? sharedChoice(found, part) : null;
    };
    return { piso: first("piso"), paredes: first("paredes") };
  }
  await page.route("https://*.supabase.co/**", route => route.abort());
  await page.route("http://127.0.0.1:54321/**", route => {
    const { pathname, searchParams } = new URL(route.request().url());
    if (pathname === "/auth/v1/token") return route.fulfill({ json: { access_token: "local", refresh_token: "local", token_type: "bearer", expires_in: 3600, user } });
    if (pathname === "/auth/v1/user") return route.fulfill({ json: user });
    if (pathname === "/rest/v1/rpc/current_user_role") return route.fulfill({ contentType: "application/json", body: '"asesor"' });
    if (pathname === "/rest/v1/projects") return route.fulfill({ json: searchParams.get("id") ? project : [project] });
    if (pathname === "/rest/v1/project_visits") return route.fulfill({ json: visits });
    if (pathname === "/rest/v1/rpc/save_project_visit_draft") {
      const body = route.request().postDataJSON(), visit = visits.find(v => v.id === body.p_visit_id)!;
      Object.assign(visit, { space: body.p_space, width: body.p_width, length: body.p_length, wall_height: body.p_wall_height, revision: visit.revision + 1 });
      return route.fulfill({ json: { status: "updated", record: visit } });
    }
    return route.fulfill({ json: [] });
  });
  await page.route("**/api/v1/**", async route => {
    const request = route.request(), { pathname, searchParams } = new URL(request.url());
    // Las respuestas simuladas llegan aunque el navegador esté sin conexión: el corte se hace aquí.
    if (db.down && request.method() === "POST") { db.refused++; return route.abort("internetdisconnected"); }
    if (pathname === "/api/v1/capabilities") return route.fulfill({ json: {} });
    if (pathname === "/api/v1/catalog/products") {
      const q = searchParams.get("q");
      // Cada espacio tiene sus referencias: el piso oscuro no está entre las de la sala.
      const items = q ? catalog.filter(p => p.sku === q) : catalog.filter(p => searchParams.get("space") !== "Sala" || p.id !== `${batch}:3`);
      return route.fulfill({ json: { mode: "staging_review", next_offset: null, total: items.length, items } });
    }
    if (pathname === "/api/v1/rooms/progress") return route.fulfill({ json: Object.fromEntries(Object.entries(db.saved).map(([id, c]) => [id, roomChoices(c.snapshot)])) });
    if (pathname === "/api/v1/rooms/sync") {
      db.syncs += 1;
      return route.fulfill({ json: spread(sharedParts, request.postDataJSON().skip, true) });
    }
    if (pathname.endsWith("/renders")) return route.fulfill({ json: { enabled: false, budget_available: true, items: [] } });
    if (pathname.endsWith("/configuration")) {
      const room = pathname.split("/")[4];
      if (request.method() === "GET") return route.fulfill({ json: { record: db.saved[room] ?? null, photo_url: null, shared: choices(room) } });
      const body = request.postDataJSON() as Post;
      if (body.expected_revision !== (db.saved[room]?.revision ?? 0)) return route.fulfill({ status: 409, json: { error: { code: "ROOM_REVISION_CONFLICT" } } });
      db.posts.push({ ...body, room });
      await db.before?.();
      const { photo_key, review_quantities, measures } = body, roles = roomRoles(visits.find(v => v.id === room)!.space);
      const share = (body.share ?? []).filter(part => roles?.[part] === "common");
      const finishes = (body.share ?? []).filter(part => roles?.[part] === "flexible").reduce((all, part) => withOrigin(all, part, "room"), normalizeFinishes(body.finishes));
      const selection = body.selection.map(l => ({ ...l, category: catalog.find(p => p.id === l.product_id)!.category }));
      db.saved[room] = { revision: body.expected_revision + 1, source_revision: body.source_revision, snapshot: { selection, finishes, photo_key, measures, ...(review_quantities ? { review_quantities } : {}) } };
      const reply = { record: db.saved[room], photo_url: null, ...(share.length ? { spread: spread(share, [room], false, { ...body, selection }) } : {}) };
      // Guardado, pero la respuesta se pierde por el camino.
      if (db.mute) { db.refused++; return route.abort("connectionreset"); }
      return route.fulfill({ json: reply });
    }
    return route.fulfill({ json: { record: null } });
  });
  await page.goto("/?view=Proyectos");
  await page.getByLabel("Correo", { exact: true }).fill(user.email);
  await page.getByLabel("Contraseña", { exact: true }).fill("local-test-only");
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await page.getByRole("button", { name: /Casa compartida/ }).click();
  return db;
}
const roomsList = (page: Page) => page.getByRole("group", { name: "Ambientes del proyecto" });
async function openRoom(page: Page, space: string) {
  await roomsList(page).getByRole("button", { name: new RegExp(`^${space}`) }).click();
  await page.getByRole("button", { name: "Foto y materiales", exact: true }).click();
  const room = page.getByRole("region", { name: `Acabados de ${space}` });
  await expect(room.getByRole("status").first()).not.toHaveText("Cargando…");
  const base = room.getByRole("region", { name: /^Acabados base/ });
  return { room, base, cards: room.getByRole("region", { name: /^Materiales elegidos/ }).getByRole("button"), floor: base.getByRole("group", { name: "Piso" }), walls: base.getByRole("group", { name: /^(Paredes|Muros)$/ }), ceiling: base.getByRole("group", { name: "Cielo raso" }),
    saved: room.getByRole("status").filter({ hasText: /^Guardado$/ }), chosen: room.getByRole("region", { name: /^Resumen de/ }).getByRole("listitem") };
}
async function pickFloor(room: Awaited<ReturnType<typeof openRoom>>, name: string) {
  await room.floor.getByRole("button", { name: /^(Elegir|Cambiar) piso$/ }).click();
  const type = room.room.getByRole("group", { name: "Tipo de piso" }).getByRole("button", { name: /^Porcelanato/ });
  if (await type.getAttribute("aria-pressed") !== "true") await type.click();
  await room.room.getByRole("article").filter({ has: room.room.page().getByRole("heading", { name }) }).getByRole("button", { name: /Usar este piso|Elegir esta referencia|Cambiar por esta/ }).click();
}

for (const type of ["remodelacion", "obra_gris"] as const) {
  test(`${type}: the floor and walls are chosen once, bathrooms may change them and each room keeps its ceiling`, async ({ page }, info) => {
    const db = await openProject(page, type, [["Habitación", "2", "3", "2.4"], ["Sala", "4", "5", "2.4"], ["Baño", "2", "2", "2.4"]]);
    const kitchen = await openRoom(page, "Habitación");
    await expect(kitchen.floor).toContainText("El mismo en todo el proyecto.");
    await pickFloor(kitchen, "Piso oscuro");
    await kitchen.walls.getByRole("button", { name: "Estucado liso" }).click();
    await kitchen.ceiling.getByRole("button", { name: "Drywall liso" }).click();
    // Se cambia de ambiente sin esperar al guardado: el siguiente ya lo trae, con sus medidas y sin avisos.
    const lounge = await openRoom(page, "Sala");
    await expect(lounge.floor).toContainText("Piso oscuro, Mate");
    await expect(lounge.walls.getByRole("button", { name: "Estucado liso" })).toHaveAttribute("aria-pressed", "true");
    await expect(lounge.ceiling.getByRole("button", { name: "Drywall liso" })).toHaveAttribute("aria-pressed", "false");
    await expect(lounge.chosen).toHaveText(type === "obra_gris" ? /Piso oscuro.*Incluido en el precio por metraje/ : /Piso oscuro, Mate · 20 m² · \$\s?1\.000\.000/);
    await expect(lounge.room.getByRole("alert")).toHaveCount(0);
    await lounge.ceiling.getByRole("button", { name: "Drywall perimetral" }).click();
    await expect(lounge.saved).toBeVisible({ timeout: 10000 });

    const bath = await openRoom(page, "Baño");
    await expect(bath.floor).toContainText("El mismo del proyecto. Aquí puedes cambiarlo.");
    await expect(bath.walls).toContainText(type === "obra_gris" ? "Los mismos del proyecto. Aquí puedes cambiarlos." : "Las mismas del proyecto. Aquí puedes cambiarlas.");
    await pickFloor(bath, "Piso claro");
    await expect(bath.floor).toContainText("Solo en este ambiente.");
    await expect(bath.saved).toBeVisible({ timeout: 10000 });
    expect(db.posts.at(-1)).toMatchObject({ room: roomId(3), finishes: { floor_from: "room", wall_from: "project", wall: "estucado_liso" } });
    expect(db.posts.at(-1)?.share).toBeUndefined();
    await page.evaluate(() => document.fonts.ready);
    for (const width of [1440, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await bath.base.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      expect(Math.min(...await bath.base.getByRole("button").evaluateAll(all => all.map(b => b.getBoundingClientRect().height)))).toBeGreaterThanOrEqual(44);
      await bath.base.screenshot({ path: info.outputPath(`bano-${width}.png`) });
    }
    await page.setViewportSize({ width: 1280, height: 720 });

    // Otro piso para el proyecto: la habitación lo recibe y el baño conserva el suyo.
    const again = await openRoom(page, "Sala");
    await pickFloor(again, "Piso claro");
    await expect(again.room.getByText("Piso claro, Mate: cambiado en piso de todo el proyecto.")).toBeVisible();
    await again.walls.getByRole("button", { name: "Estucado liso" }).click();
    await expect(again.saved).toBeVisible({ timeout: 10000 });
    expect(db.posts.at(-1)?.share?.toSorted()).toEqual(["paredes", "piso"]);
    expect(db.saved[roomId(1)].snapshot.selection.map(l => [l.name, l.quantity])).toEqual([["Piso claro", type === "obra_gris" ? "1" : "6"]]);
    expect(db.saved[roomId(1)].snapshot.finishes).toMatchObject({ wall: null, ceiling: "drywall_liso" });
    expect(db.saved[roomId(3)].snapshot.finishes).toMatchObject({ wall: null, floor_from: "room" });
    const back = await openRoom(page, "Baño");
    await back.floor.getByRole("button", { name: "Usar el del proyecto" }).click();
    await expect(back.floor).toContainText("El mismo del proyecto. Aquí puedes cambiarlo.");
    await expect(back.saved).toBeVisible({ timeout: 10000 });
    expect(db.saved[roomId(3)].snapshot.finishes).toMatchObject({ floor_from: "project" });
    await expect(back.room.getByRole("alert")).toHaveCount(0);
  });
}

test("a room measured afterwards gets the shared floor and follows its corrected measures", async ({ page }) => {
  const db = await openProject(page, "remodelacion", [["Cocina", "2", "3", "2.4"], ["Comedor"], ["Habitación", "3", "3", "2.4"]],
    { [roomId(1)]: { revision: 1, source_revision: 1, snapshot: { selection: [line(2, "Piso", "6")], photo_key: null, finishes: { floor_type: "porcelanato" } } } });
  // El que no está abierto se completa solo.
  await expect.poll(() => db.saved[roomId(3)]?.snapshot.selection[0]?.quantity, { timeout: 10000 }).toBe("9");
  expect(db.saved[roomId(2)]).toBeUndefined();
  const dining = await openRoom(page, "Comedor");
  await expect(dining.floor).toContainText("En el proyecto: Piso claro, Mate. Faltan las medidas de este ambiente.");
  const measure = async (label: string, value: string) => {
    await page.getByRole("button", { name: "Medidas y condiciones" }).click();
    await page.getByLabel(`${label} del espacio en metros`).fill(value);
  };
  await measure("Ancho", "4");
  await measure("Largo", "3");
  await expect.poll(() => db.saved[roomId(2)]?.snapshot.selection[0]?.quantity, { timeout: 15000 }).toBe("12");
  await measure("Ancho", "4,5");
  await expect.poll(() => db.saved[roomId(2)]?.snapshot.selection[0]?.quantity, { timeout: 15000 }).toBe("13.5");
  await page.getByRole("button", { name: "Foto y materiales", exact: true }).click();
  await expect(dining.floor).toContainText("El mismo en todo el proyecto.");
  await expect(dining.room.getByText(/Revisa las cantidades/)).toHaveCount(0);
  await expect(dining.room.getByRole("alert")).toHaveCount(0);
});

test("a different floor from before the rule is only changed when the advisor decides", async ({ page }) => {
  const config = (row: number, quantity: string): Config => ({ revision: 1, source_revision: 1, snapshot: { selection: [line(row, "Piso", quantity)], photo_key: null, finishes: {} } });
  const db = await openProject(page, "remodelacion", [["Cocina", "2", "3", "2.4"], ["Comedor", "4", "5", "2.4"], ["Baño", "2", "2", "2.4"]],
    { [roomId(1)]: config(2, "6"), [roomId(2)]: config(3, "20"), [roomId(3)]: config(3, "4") });
  const dining = await openRoom(page, "Comedor");
  await expect(dining.floor).toContainText("Piso oscuro, Mate");
  await expect(dining.floor).toContainText("El resto del proyecto lleva Piso claro, Mate.");
  await page.waitForTimeout(2500);
  expect(db.posts).toEqual([]);
  await dining.floor.getByRole("button", { name: "Usar este en todos" }).click();
  await expect(dining.saved).toBeVisible({ timeout: 10000 });
  expect([1, 2, 3].map(n => db.saved[roomId(n)].snapshot.selection.map(l => [l.name, l.quantity]))).toEqual([[["Piso oscuro", "6"]], [["Piso oscuro", "20"]], [["Piso oscuro", "4"]]]);
  await expect(dining.floor).toContainText("El mismo en todo el proyecto.");
  // Un baño que ya tenía su piso se trata como propio.
  const bath = await openRoom(page, "Baño");
  await expect(bath.floor).toContainText("Igual que en el resto del proyecto, pero elegido aparte.");
  // Un enchape en parte de los muros se queda en su ambiente.
  const kitchen = await openRoom(page, "Cocina");
  await kitchen.walls.getByRole("button", { name: "Elegir enchape" }).click();
  await kitchen.room.getByLabel(/^Cobertura/).selectOption("Una pared");
  await kitchen.room.getByRole("button", { name: /^2 × 2,4 m$/ }).click();
  await kitchen.room.getByRole("article").filter({ hasText: "Enchape blanco" }).getByRole("button", { name: "Usar este enchape" }).click();
  await expect(kitchen.saved).toBeVisible({ timeout: 10000 });
  expect(db.posts.at(-1)?.share).toBeUndefined();
  expect(db.saved[roomId(1)].snapshot.selection[1]).toMatchObject({ target: "Pared con enchape", quantity: "4.8" });
  await expect(kitchen.walls).toContainText("Enchape: Enchape blanco, Mate");
});

test("only a finished decision reaches the other rooms: not a half-written zone, a lamp or a product that was already different", async ({ page }) => {
  const config = (row: number, quantity: string): Config => ({ revision: 1, source_revision: 1, snapshot: { selection: [line(row, "Piso", quantity)], photo_key: null, finishes: { floor_from: "project" } } });
  const db = await openProject(page, "remodelacion", [["Cocina", "2", "3", "2.4"], ["Comedor", "4", "5", "2.4"], ["Baño", "2", "2", "2.4"], ["Habitación", "3", "3", "2.4"]],
    { [roomId(1)]: config(2, "6"), [roomId(2)]: config(2, "20"), [roomId(3)]: config(2, "4"), [roomId(4)]: config(3, "9") });
  const floors = () => [1, 2, 3, 4].map(n => db.saved[roomId(n)].snapshot.selection.map(l => `${l.name} ${l.target} ${l.quantity}`));
  const dining = await openRoom(page, "Comedor");
  await dining.cards.first().click();
  const detail = page.getByRole("dialog"), zone = detail.getByRole("textbox", { name: "Zona de aplicación" });
  // Al escribir se pasa por «Pis» y «Piso b», y la persona se detiene a pensar.
  await zone.press("End");
  await zone.press("Backspace");
  await page.waitForTimeout(2200);
  await zone.pressSequentially("o balcón");
  await detail.getByRole("button", { name: "Listo" }).click();
  await expect(dining.room.getByText("Con ese nombre, el material queda solo en este ambiente. El resto del proyecto conserva su piso.")).toBeVisible();
  await expect(dining.saved).toBeVisible({ timeout: 10000 });
  expect(floors()).toEqual([["Piso claro Piso 6"], ["Piso claro Piso balcón 20"], ["Piso claro Piso 4"], ["Piso oscuro Piso 9"]]);
  expect(db.posts.map(p => p.share ?? [])).toEqual([[]]);
  await expect(dining.floor).toContainText("En el proyecto: Piso claro, Mate. Aquí la superficie ya tiene otros materiales.");
  // Al volver a llamarlo «Piso» es otra vez el del proyecto.
  await dining.cards.first().click();
  await zone.fill("Piso");
  await detail.getByRole("button", { name: "Listo" }).click();
  await expect(dining.floor).toContainText("El mismo en todo el proyecto.");
  await expect(dining.saved).toBeVisible({ timeout: 10000 });
  // Una lámpara puesta en la pared no es el acabado de las paredes.
  await dining.room.getByRole("group", { name: "Categoría de materiales" }).getByRole("button", { name: "Iluminación" }).click();
  await dining.room.getByRole("article").filter({ hasText: "Aplique" }).getByRole("button", { name: "Elegir referencia" }).click();
  await dining.cards.last().click();
  await zone.fill("Pared");
  await detail.getByLabel("Cantidad").fill("4");
  await detail.getByRole("button", { name: "Listo" }).click();
  await expect(dining.saved).toBeVisible({ timeout: 10000 });
  await expect.poll(() => db.saved[roomId(2)].snapshot.selection.at(-1)?.quantity).toBe("4");
  expect(floors()[0]).toEqual(["Piso claro Piso 6"]);
  // Quitar el piso que era distinto deja el del proyecto, sin tocar los demás.
  const bedroom = await openRoom(page, "Habitación");
  await expect(bedroom.floor).toContainText("El resto del proyecto lleva Piso claro, Mate.");
  await bedroom.cards.first().click();
  await detail.getByRole("button", { name: "Quitar" }).click();
  await expect(bedroom.room.getByText("Piso oscuro, Mate: quitado de este ambiente. El resto del proyecto conserva su piso.")).toBeVisible();
  await expect(bedroom.floor).toContainText("El mismo en todo el proyecto.");
  await expect(bedroom.saved).toBeVisible({ timeout: 10000 });
  expect(floors()).toEqual([["Piso claro Piso 6"], ["Piso claro Piso 20", "Aplique Pared 4"], ["Piso claro Piso 4"], ["Piso claro Piso 9"]]);
});

test("a floor chosen elsewhere joins what a room had pending, and only a real difference asks", async ({ page }) => {
  const config = (quantity: string): Config => ({ revision: 1, source_revision: 1, snapshot: { selection: [line(2, "Piso", quantity)], photo_key: null, finishes: { floor_from: "project" } } });
  const db = await openProject(page, "remodelacion", [["Cocina", "2", "3", "2.4"], ["Comedor", "4", "5", "2.4"]], { [roomId(1)]: config("6"), [roomId(2)]: config("20") });
  // Sin conexión se elige el cielo raso de la cocina y se pasa al comedor.
  const kitchen = await openRoom(page, "Cocina");
  db.down = true;
  await kitchen.ceiling.getByRole("button", { name: "Estuco" }).click();
  await page.waitForTimeout(300);
  await roomsList(page).getByRole("button", { name: /^Comedor/ }).click();
  await expect.poll(() => db.refused).toBeGreaterThan(0);
  db.down = false;
  const dining = await openRoom(page, "Comedor");
  await pickFloor(dining, "Piso oscuro");
  await expect(dining.saved).toBeVisible({ timeout: 10000 });
  const again = await openRoom(page, "Cocina");
  await expect(again.floor).toContainText("Piso oscuro, Mate");
  await expect(again.ceiling.getByRole("button", { name: "Estuco" })).toHaveAttribute("aria-pressed", "true");
  await expect(again.saved).toBeVisible({ timeout: 10000 });
  await expect(again.room.getByRole("alert")).toHaveCount(0);
  expect(db.saved[roomId(1)].snapshot).toMatchObject({ selection: [{ name: "Piso oscuro", quantity: "6" }], finishes: { ceiling: "estuco" } });
  // Desde otro equipo llega otro piso con el ambiente abierto: se une a lo que se elige aquí.
  const remote = (row: number, ceiling: "estuco" | "drywall_liso") => {
    for (const n of [1, 2]) {
      const old = db.saved[roomId(n)];
      db.saved[roomId(n)] = { ...old, revision: old.revision + 1, snapshot: { ...old.snapshot, selection: [line(row, "Piso", n === 1 ? "6" : "20")], finishes: { ...old.snapshot.finishes, ...(n === 1 ? { ceiling } : {}) } } };
    }
  };
  remote(2, "estuco");
  await again.ceiling.getByRole("button", { name: "Drywall perimetral" }).click();
  await expect(again.floor).toContainText("Piso claro, Mate", { timeout: 10000 });
  await expect(again.saved).toBeVisible({ timeout: 10000 });
  await expect(again.room.getByRole("alert")).toHaveCount(0);
  expect(db.saved[roomId(1)].snapshot).toMatchObject({ selection: [{ name: "Piso claro" }], finishes: { ceiling: "drywall_perimetral" } });
  // También cambió allí el cielo raso: esas sí son dos versiones, y al dejar la de aquí se ve que el piso quedó distinto.
  remote(3, "drywall_liso");
  await again.ceiling.getByRole("button", { name: "Estuco" }).click();
  await again.room.getByRole("button", { name: "Dejar lo de esta pantalla" }).click({ timeout: 10000 });
  await expect(again.floor).toContainText("El resto del proyecto lleva Piso oscuro, Mate.");
  await again.floor.getByRole("button", { name: "Usar el del proyecto" }).click();
  await expect(again.floor).toContainText("El mismo en todo el proyecto.");
  await expect(again.saved).toBeVisible({ timeout: 10000 });
  expect(db.saved[roomId(1)].snapshot).toMatchObject({ selection: [{ name: "Piso oscuro", quantity: "6" }], finishes: { ceiling: "estuco" } });
});

test("a bedroom tile from before the rule stays there, and measures corrected in passing still count", async ({ page }) => {
  const measures = { width: "3", length: "3", height: "2.4" };
  const db = await openProject(page, "remodelacion", [["Habitación", "3", "3", "2.4"], ["Sala", "4", "5", "2.4"], ["Comedor", "3", "3", "2.4"]], {
    [roomId(1)]: { revision: 1, source_revision: 1, snapshot: { selection: [line(2, "Piso", "9"), line(4, "Paredes", "6")], photo_key: null, finishes: { wall: "estucado_liso" } } },
    [roomId(3)]: { revision: 1, source_revision: 1, snapshot: { selection: [line(2, "Piso", "9")], photo_key: null, finishes: { wall: "estucado_liso", floor_from: "project", wall_from: "project" }, measures } },
  });
  await expect.poll(() => db.saved[roomId(2)]?.snapshot.finishes.wall, { timeout: 10000 }).toBe("estucado_liso");
  expect(db.saved[roomId(2)].snapshot.selection.map(l => [l.name, l.quantity])).toEqual([["Piso claro", "20"]]);
  // El largo del comedor se corrige y enseguida se abre la habitación.
  await roomsList(page).getByRole("button", { name: /^Comedor/ }).click();
  await page.getByRole("button", { name: "Medidas y condiciones" }).click();
  await page.getByLabel("Largo del espacio en metros").fill("4");
  const bedroom = await openRoom(page, "Habitación");
  await expect.poll(() => db.saved[roomId(3)].snapshot.selection[0].quantity, { timeout: 15000 }).toBe("12");
  await expect(bedroom.walls).toContainText("Enchape: Enchape blanco, Mate");
  // Lo común es el estucado: el enchape de la habitación no se anuncia como de todo el proyecto.
  await expect(bedroom.walls).toContainText("De todo el proyecto: Estucado liso. Lo demás es solo de este ambiente.");
  await expect(bedroom.walls.getByRole("button", { name: "Estucado liso" })).toHaveAttribute("aria-pressed", "true");
  await bedroom.walls.getByRole("button", { name: "Estucado liso" }).click();
  await expect(bedroom.room.getByText("Estucado liso: quitado de todo el proyecto.")).toBeVisible();
  await expect(bedroom.saved).toBeVisible({ timeout: 10000 });
  await expect(bedroom.walls).toContainText("Solo en este ambiente.");
  expect([1, 2, 3].map(n => db.saved[roomId(n)].snapshot.finishes.wall)).toEqual([null, null, null]);
  expect(db.saved[roomId(1)].snapshot.selection.map(l => [l.target, l.quantity])).toEqual([["Piso", "9"], ["Pared con enchape", "6"]]);
});

test("typing an area or moving a material never covers more than the room nor clears the project", async ({ page }) => {
  const config = (quantity: string, more: Line[] = []): Config => ({ revision: 1, source_revision: 1, snapshot: { selection: [line(2, "Piso", quantity), ...more], photo_key: null, finishes: { wall: "estucado_liso", floor_from: "project", wall_from: "project" } } });
  const db = await openProject(page, "remodelacion", [["Habitación", "2", "3", "2.4"], ["Comedor", "4", "5", "2.4"]], { [roomId(1)]: config("6", [line(4, "Pared con enchape", "4.8")]), [roomId(2)]: config("20") });
  const lines = (n: number) => db.saved[roomId(n)].snapshot.selection.map(l => [l.name, l.target, l.quantity]);
  const dining = await openRoom(page, "Comedor");
  const detail = page.getByRole("dialog");
  await dining.cards.first().click();
  await detail.getByRole("textbox", { name: "Zona de aplicación" }).fill("Piso balcón");
  await detail.getByRole("button", { name: "Listo" }).click();
  await dining.cards.first().click();
  const area = detail.getByLabel("Cantidad");
  await area.press("End");
  await area.press("Backspace");
  await area.press("Backspace");
  await area.pressSequentially("5", { delay: 50 });
  await detail.getByRole("button", { name: "Listo" }).click();
  await expect.poll(() => lines(2), { timeout: 10000 }).toEqual([["Piso claro", "Piso balcón", "5"], ["Piso claro", "Piso", "15"]]);
  await expect(dining.saved).toBeVisible({ timeout: 10000 });
  // El piso del balcón pasa a los muros: el resto del proyecto conserva su piso.
  await dining.cards.last().click();
  await detail.getByRole("button", { name: /^Paredes · 96 m² disponibles$/ }).or(detail.getByRole("button", { name: /^Paredes · / })).first().click();
  await detail.getByRole("button", { name: "Listo" }).click();
  await expect(dining.room.getByText("Las paredes cambiaron en todo el proyecto.")).toBeVisible();
  await expect(dining.saved).toBeVisible({ timeout: 10000 });
  await expect.poll(() => lines(2), { timeout: 10000 }).toEqual([["Piso claro", "Piso balcón", "5"], ["Piso claro", "Paredes", "43.2"], ["Piso claro", "Piso", "15"]]);
  expect(lines(1)).toEqual([["Piso claro", "Piso", "6"], ["Enchape blanco", "Pared con enchape", "4.8"], ["Piso claro", "Paredes", "19.2"]]);
  // El enchape de la habitación usa las medidas del ambiente y sigue siendo solo suyo.
  const bedroom = await openRoom(page, "Habitación");
  const posts = db.posts.length;
  await bedroom.cards.last().click();
  await detail.getByRole("button", { name: "Quitar" }).click();
  await expect(bedroom.saved).toBeVisible({ timeout: 10000 });
  await bedroom.cards.last().click();
  await detail.getByRole("button", { name: /^Paredes · 24 m² disponibles$/ }).click();
  await detail.getByRole("button", { name: "Listo" }).click();
  await expect.poll(() => lines(1), { timeout: 10000 }).toEqual([["Piso claro", "Piso", "6"], ["Enchape blanco", "Pared con enchape", "24"]]);
  expect(db.posts.slice(posts).map(p => p.share ?? [])).toEqual([["paredes"], []]);
  expect(lines(2)).toEqual([["Piso claro", "Piso balcón", "5"], ["Piso claro", "Piso", "15"]]);
});

test("a floor left unsent does not undo a later choice for the whole project", async ({ page }) => {
  const config = (quantity: string): Config => ({ revision: 1, source_revision: 1, snapshot: { selection: [line(4, "Piso", quantity)], photo_key: null, finishes: { floor_from: "project" } } });
  const db = await openProject(page, "remodelacion", [["Cocina", "2", "3", "2.4"], ["Comedor", "4", "5", "2.4"]], { [roomId(1)]: config("6"), [roomId(2)]: config("20") });
  const floors = () => [1, 2].map(n => db.saved[roomId(n)].snapshot.selection.map(l => l.name));
  const kitchen = await openRoom(page, "Cocina");
  db.down = true;
  await pickFloor(kitchen, "Piso oscuro");
  await page.waitForTimeout(300);
  await roomsList(page).getByRole("button", { name: /^Comedor/ }).click();
  await expect.poll(() => db.refused).toBeGreaterThan(0);
  db.down = false;
  const dining = await openRoom(page, "Comedor");
  expect(floors()).toEqual([["Enchape blanco"], ["Enchape blanco"]]);
  await pickFloor(dining, "Piso claro");
  await expect(dining.saved).toBeVisible({ timeout: 10000 });
  expect(floors()).toEqual([["Piso claro"], ["Piso claro"]]);
  const again = await openRoom(page, "Cocina");
  await expect(again.room.getByRole("alert")).toContainText("Hay dos versiones de este ambiente");
  await page.waitForTimeout(2500);
  expect(floors()).toEqual([["Piso claro"], ["Piso claro"]]);
  await again.room.getByRole("button", { name: "Usar lo guardado" }).click();
  await expect(again.floor).toContainText("Piso claro, Mate");
  await expect(again.floor).toContainText("El mismo en todo el proyecto.");
});

test("a reply lost on the way does not bring back a floor that was discarded, and paint for one wall stays there", async ({ page }) => {
  const config = (quantity: string, more: Line[] = []): Config => ({ revision: 1, source_revision: 1, snapshot: { selection: [line(2, "Piso", quantity), ...more], photo_key: null, finishes: { floor_from: "project" } } });
  const db = await openProject(page, "remodelacion", [["Cocina", "2", "3", "2.4"], ["Comedor", "4", "5", "2.4"]], { [roomId(1)]: config("6", [line(6, "Pared con pintura", "7.2")]), [roomId(2)]: config("20") });
  const floors = () => [1, 2].map(n => db.saved[roomId(n)].snapshot.selection[0].name);
  const kitchen = await openRoom(page, "Cocina");
  // La pintura de una pared usa toda el área del ambiente, pero sigue siendo solo de la cocina.
  const detail = page.getByRole("dialog");
  await kitchen.cards.last().click();
  await detail.getByRole("button", { name: /^Paredes · 24 m² disponibles$/ }).click();
  await expect(detail.getByRole("textbox", { name: "Zona de aplicación" })).toHaveValue("Pared con pintura");
  await detail.getByRole("button", { name: "Listo" }).click();
  await expect.poll(() => db.saved[roomId(1)].snapshot.selection.map(l => [l.target, l.quantity]), { timeout: 10000 }).toEqual([["Piso", "6"], ["Pared con pintura", "24"]]);
  await expect(kitchen.saved).toBeVisible({ timeout: 10000 });
  expect(db.posts.flatMap(p => p.share ?? [])).toEqual([]);
  // El servidor guarda el piso oscuro, pero la respuesta no llega; después se vuelve al claro desde el comedor.
  db.mute = true;
  await pickFloor(kitchen, "Piso oscuro");
  await page.waitForTimeout(300);
  await roomsList(page).getByRole("button", { name: /^Comedor/ }).click();
  await expect.poll(floors).toEqual(["Piso oscuro", "Piso oscuro"]);
  await expect.poll(() => db.refused).toBeGreaterThan(0);
  db.mute = false;
  const dining = await openRoom(page, "Comedor");
  await expect(dining.floor).toContainText("Piso oscuro, Mate");
  await pickFloor(dining, "Piso claro");
  await expect(dining.saved).toBeVisible({ timeout: 10000 });
  expect(floors()).toEqual(["Piso claro", "Piso claro"]);
  const again = await openRoom(page, "Cocina");
  await expect(again.room.getByRole("alert")).toContainText("Hay dos versiones de este ambiente");
  await page.waitForTimeout(2500);
  expect(floors()).toEqual(["Piso claro", "Piso claro"]);
  await again.room.getByRole("button", { name: "Usar lo guardado" }).click();
  await expect(again.floor).toContainText("Piso claro, Mate");
});

for (const type of ["remodelacion", "obra_gris"] as const) {
  test(`${type}: the kitchen shares the floor but may have its own walls`, async ({ page }, info) => {
    const grey = type === "obra_gris";
    const db = await openProject(page, type, [["Sala", "4", "5", "2.4"], ["Cocina", "2", "3", "2.4"], ["Habitación", "3", "3", "2.4"]]);
    const walls = () => [1, 2, 3].map(n => [db.saved[roomId(n)].snapshot.finishes.wall ?? null, ...db.saved[roomId(n)].snapshot.selection.filter(l => l.target !== "Piso").map(l => `${l.name} ${l.quantity}`)]);
    const floors = () => [1, 2, 3].map(n => db.saved[roomId(n)].snapshot.selection.filter(l => l.target === "Piso").map(l => l.name).join());
    const lounge = await openRoom(page, "Sala");
    await pickFloor(lounge, "Piso claro");
    await lounge.walls.getByRole("button", { name: "Estucado liso" }).click();
    const kitchen = await openRoom(page, "Cocina");
    await expect(kitchen.floor).toContainText("El mismo en todo el proyecto.");
    await expect(kitchen.walls).toContainText(grey ? "Los mismos del proyecto. Aquí puedes cambiarlos." : "Las mismas del proyecto. Aquí puedes cambiarlas.");
    // El enchape de todas las paredes de la cocina es solo suyo.
    await kitchen.walls.getByRole("button", { name: "Elegir enchape" }).click();
    await kitchen.room.getByRole("article").filter({ hasText: "Enchape blanco" }).getByRole("button", { name: "Usar este enchape" }).click();
    await expect(kitchen.walls).toContainText("Solo en este ambiente.");
    await expect(kitchen.saved).toBeVisible({ timeout: 10000 });
    expect(db.posts.at(-1)).toMatchObject({ room: roomId(2), finishes: { wall_from: "room" } });
    expect(db.posts.at(-1)?.share).toBeUndefined();
    const tile = `Enchape blanco ${grey ? "1" : "24"}`;
    expect(walls()).toEqual([["estucado_liso"], ["estucado_liso", tile], ["estucado_liso"]]);
    await page.evaluate(() => document.fonts.ready);
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await kitchen.base.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      await kitchen.base.screenshot({ path: info.outputPath(`cocina-${width}.png`) });
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    // El piso elegido en la cocina sí es el de todos.
    await pickFloor(kitchen, "Piso oscuro");
    await expect(kitchen.saved).toBeVisible({ timeout: 10000 });
    expect(db.posts.at(-1)?.share).toEqual(["piso"]);
    expect(floors()).toEqual(["Piso oscuro", "Piso oscuro", "Piso oscuro"]);
    // Las paredes del proyecto cambian y la cocina conserva las suyas, hasta que se pide usar las del proyecto.
    const again = await openRoom(page, "Sala");
    await again.walls.getByRole("button", { name: "Estucado liso" }).click();
    await expect(again.room.getByText("Estucado liso: quitado de todo el proyecto.")).toBeVisible();
    await again.walls.getByRole("button", { name: /^(Elegir|Añadir otro).*/ }).first().click();
    await again.room.getByRole("article").filter({ hasText: "Pintura blanca" }).getByRole("button", { name: /^Usar est[ea] (enchape|pintura)$/ }).click();
    await expect(again.saved).toBeVisible({ timeout: 10000 });
    expect(walls()).toEqual([[null, `Pintura blanca ${grey ? "1" : "43.2"}`], ["estucado_liso", tile], [null, `Pintura blanca ${grey ? "1" : "28.8"}`]]);
    const back = await openRoom(page, "Cocina");
    await back.walls.getByRole("button", { name: grey ? "Usar los del proyecto" : "Usar las del proyecto" }).click();
    await expect(back.walls).toContainText(grey ? "Los mismos del proyecto. Aquí puedes cambiarlos." : "Las mismas del proyecto. Aquí puedes cambiarlas.");
    await expect(back.saved).toBeVisible({ timeout: 10000 });
    expect(walls()[1]).toEqual([null, `Pintura blanca ${grey ? "1" : "24"}`]);
    await expect(back.room.getByRole("alert")).toHaveCount(0);
  });
}

test("a kitchen with an old strip of tile covers all its walls when it takes the project's", async ({ page }) => {
  const config = (selection: Line[], finishes = {}): Config => ({ revision: 1, source_revision: 1, snapshot: { selection, photo_key: null, finishes } });
  const db = await openProject(page, "remodelacion", [["Sala", "4", "5", "2.4"], ["Cocina", "2", "3", "2.4"], ["Baño", "2", "2", "2.4"]], {
    [roomId(1)]: config([line(6, "Paredes", "43.2")], { wall: "estucado_liso", wall_from: "project" }),
    [roomId(2)]: config([line(4, "Paredes", "6")]),
    [roomId(3)]: config([line(6, "Paredes", "19.2"), line(4, "Pared con enchape", "3")], { wall: "estucado_liso" }),
  });
  // Lleva lo mismo que el proyecto y además un enchape propio: no es igual que en el resto.
  const bath = await openRoom(page, "Baño");
  await expect(bath.walls).toContainText("Solo en este ambiente.");
  await expect(bath.walls).not.toContainText("Igual que en el resto del proyecto");
  const kitchen = await openRoom(page, "Cocina");
  await expect(kitchen.walls).toContainText("Solo en este ambiente.");
  await kitchen.walls.getByRole("button", { name: "Usar las del proyecto" }).click();
  await expect(kitchen.saved).toBeVisible({ timeout: 10000 });
  expect(db.saved[roomId(2)].snapshot.selection.map(l => [l.name, l.target, l.quantity])).toEqual([["Pintura blanca", "Paredes", "24"]]);
  expect(db.saved[roomId(2)].snapshot.finishes).toMatchObject({ wall: "estucado_liso", wall_from: "project" });
});
