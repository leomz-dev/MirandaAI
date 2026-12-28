import { expect, test, type Page } from "@playwright/test";

const imported = "90000000-0000-4000-8000-000000000001:2";
const created = "ca7a1060-0000-4000-8000-000000000001:2";
const user = { id: "10000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated",
  email: "admin@example.test", app_metadata: {}, user_metadata: {}, created_at: "2026-11-18T00:00:00Z" };
const price = { city: "Cali", unit: "m2", amount_cop: "74400", valid_from: "2027-01-01", valid_until: "2028-01-01" };
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const card = (id: string, sku: string, name: string, more = {}) => ({ id, sku, name, category: "Piso", material: "Porcelanato", finish: "Mate",
  dimensions: "", description: "", revision: 0, prices: [], prices_base: [], images: [], ...more });

/** Servidor simulado: catálogo, eliminadas y ficha de equipo. */
async function openCatalog(page: Page, { role = "administrador", withCreated = false } = {}) {
  const reference = (id: string, details: any, more = {}) => ({ id, version: "v1", created: id === created, archived: false, rooms: 0, prices: [] as any[], images: [], ...more,
    details: { sku: "", name: "", category: "", material: "", finish: "", dimensions: "", spaces: ["Todos"], ...details } });
  const server = {
    items: [card(imported, "PIS-019", "Piso claro"), ...(withCreated ? [card(created, "PIS-020", "Piso nuevo", { created: true })] : [])] as any[],
    archived: [] as any[],
    team: { [imported]: reference(imported, { sku: "PIS-019", name: "Piso claro", category: "Piso" }, { rooms: 3 }),
      [created]: reference(created, { sku: "PIS-020", name: "Piso nuevo", category: "Piso", spaces: ["Cocina"] }, { prices: [price] }) } as Record<string, any>,
    saved: [] as any[], uploads: 0, searches: [] as URLSearchParams[],
    next: "ok" as "ok" | "lost" | "down" | string,
  };
  const refuse = (code: string, status = 409) => ({ status, json: { error: { code } } });
  await page.route("http://127.0.0.1:54321/**", route => {
    const url = route.request().url();
    if (url.includes("/subida")) { server.uploads += 1; return route.fulfill({ json: {} }); }
    return route.fulfill({ json: url.includes("/rpc/current_user_role") ? role
      : url.includes("/auth/v1/token") ? { access_token: "t", refresh_token: "r", token_type: "bearer", expires_in: 3600, user }
        : url.includes("/auth/v1/user") ? user : [] });
  });
  await page.route("**/api/v1/catalog/products*", route => {
    const query = new URL(route.request().url()).searchParams;
    server.searches.push(query);
    const items = query.get("archived") === "only" ? server.archived : server.items;
    return route.fulfill({ json: { mode: "staging_review", next_offset: null, total: items.length, facets: { category: ["Piso"] }, items } });
  });
  await page.route("**/api/v1/admin/catalog/candidates*", route => route.fulfill({ json: { items: [], next_offset: null } }));
  await page.route("**/api/v1/admin/catalog/prices*", route => route.fulfill({ json: { version: "v1", prices: [] } }));
  await page.route("**/api/v1/drafts/catalog_product/**", route => route.fulfill({ json: { record: null } }));
  await page.route("**/api/v1/admin/catalog/references**", route => {
    const url = new URL(route.request().url()), action = url.pathname.split("/references")[1];
    const outcome = server.next;
    if (route.request().method() === "GET") {
      const id = url.searchParams.get("id");
      return route.fulfill({ json: id ? server.team[id]
        : { codes: [{ sku: "PIS-019", category: "Piso" }, { sku: "GRI-012", category: "Grifería" }, { sku: "MUE-070", category: "Closets" }] } });
    }
    const body = route.request().postDataJSON();
    if (action === "/photo") return route.fulfill({ json: { photo_key: "catalog/a/foto.png", upload_url: "http://127.0.0.1:54321/subida" } });
    server.next = "ok";
    if (outcome === "down") return route.fulfill(refuse("ADMIN_BACKEND_UNAVAILABLE", 503));
    if (!["ok", "lost"].includes(outcome)) return route.fulfill(refuse(outcome));
    if (action === "/archive") {
      const [from, to] = body.archived ? [server.items, server.archived] : [server.archived, server.items];
      const index = from.findIndex(item => item.id === body.id);
      if (index >= 0) to.push(...from.splice(index, 1));
      return route.fulfill({ json: { ...server.team[body.id], archived: body.archived } });
    }
    server.saved.push(body);
    const id = body.id ?? created;
    if (body.id && body.expected_version !== server.team[id].version) return route.fulfill(refuse("REFERENCE_CONFLICT"));
    server.team[id] = reference(id, body.details, { version: `v${server.saved.length + 1}`, prices: body.prices });
    return outcome === "lost" ? route.abort() : route.fulfill({ json: server.team[id] });
  });
  await page.goto("/?view=Cat%C3%A1logo");
  await page.getByLabel("Correo", { exact: true }).fill(user.email);
  await page.getByLabel("Contraseña", { exact: true }).fill("local-test-password");
  await page.getByRole("button", { name: "Iniciar sesión", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Piso claro" })).toBeVisible();
  if (role === "administrador") await page.getByRole("button", { name: "Revisar y editar", exact: true }).click();
  const dialog = page.getByRole("dialog");
  return { server, dialog, input: (name: string) => dialog.getByLabel(name, { exact: false }).first(),
    cards: page.locator(".catalog-grid .product-card"), notice: page.locator(".status-note") };
}

test("an administrator creates a reference with its photo, rooms and price", async ({ page }, info) => {
  const { server, dialog, input, cards, notice } = await openCatalog(page);
  await page.getByRole("button", { name: "Nueva referencia" }).click();
  await expect(input("Nombre")).toBeFocused();
  await dialog.screenshot({ path: info.outputPath("nueva-referencia-vacia.png") });
  // Sin lo obligatorio no se envía nada.
  await dialog.getByRole("button", { name: "Crear referencia" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Revisa 3 campos antes de guardar");
  expect(server.saved).toHaveLength(0);

  await input("Nombre").fill("Piso arena");
  // El código sigue a la categoría hasta que se escribe uno propio, y la categoría existente se respeta.
  await input("Categoría").fill("griferia");
  await expect(input("Código")).toHaveValue("GRI-013");
  await input("Categoría").fill("piso");
  await input("Material").click();
  await expect(input("Categoría")).toHaveValue("Piso");
  await expect(input("Código")).toHaveValue("PIS-020");
  await input("Código").fill("pis-019");
  await input("Material").fill("Porcelanato");
  await expect(dialog.getByText("PIS-019 ya existe. Usa otro código.").first()).toBeVisible();
  await input("Código").fill("arena-1");
  await dialog.getByLabel("Cocina").check();
  await dialog.getByLabel("Baño").check();
  await expect(dialog.getByLabel("Todos", { exact: true })).not.toBeChecked();

  await dialog.locator("input[type=file]").setInputFiles({ name: "nota.pdf", mimeType: "application/pdf", buffer: Buffer.from("x") });
  await expect(dialog.getByText("Usa una foto JPG o PNG de hasta 12 MB.")).toBeVisible();
  await dialog.locator("input[type=file]").setInputFiles({ name: "arena.png", mimeType: "image/png", buffer: png });
  await expect(dialog.getByRole("button", { name: "Quitar esta foto" })).toBeVisible();

  await dialog.getByRole("button", { name: "Añadir vigencia" }).click();
  const rate = dialog.getByRole("group", { name: "Tarifa 1", exact: true });
  await rate.getByLabel("Ciudad").selectOption("Cali");
  await rate.getByLabel("Cobro por").selectOption("m2");
  await rate.getByRole("textbox", { name: "Precio a todo costo (COP)" }).fill("74400");
  await rate.getByLabel("Desde").fill("2027-01-01");
  await rate.getByLabel("Hasta (incluido)").fill("2027-12-31");
  await dialog.screenshot({ path: info.outputPath("nueva-referencia-completa.png") });

  // La respuesta se pierde: al repetir va la misma solicitud y la foto no se sube otra vez.
  server.next = "lost";
  await dialog.getByRole("button", { name: "Crear referencia" }).click();
  await expect(dialog.getByRole("alert")).toContainText("no se repite");
  await dialog.getByRole("button", { name: "Crear referencia" }).click();
  await expect(dialog).toHaveCount(0);
  expect(server.uploads).toBe(1);
  expect(server.saved).toHaveLength(2);
  expect(server.saved[0]).toEqual(server.saved[1]);
  expect(server.saved[0]).toEqual({ request_id: expect.stringMatching(/^[0-9a-f-]{36}$/), photo_key: "catalog/a/foto.png", prices: [price],
    details: { sku: "ARENA-1", name: "Piso arena", category: "Piso", material: "Porcelanato", finish: "", dimensions: "", spaces: ["Cocina", "Baño"] } });
  await expect(notice).toContainText("Piso arena (ARENA-1) ya está en el catálogo para todo el equipo.");
  await expect(cards.first()).toContainText("Piso arena");
  await expect(cards.first()).toContainText("74.400");
  await page.screenshot({ path: info.outputPath("catalogo-con-la-nueva.png") });
});

test("a code taken meanwhile is explained and closing without saving asks first", async ({ page }) => {
  const { server, dialog, input, notice } = await openCatalog(page);
  await page.getByRole("button", { name: "Nueva referencia" }).click();
  await dialog.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  await page.getByRole("button", { name: "Nueva referencia" }).click();
  await input("Nombre").fill("Piso arena");
  await input("Categoría").fill("Piso");
  server.next = "REFERENCE_CODE_CONFLICT";
  await dialog.getByRole("button", { name: "Crear referencia" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Ese código ya existe");
  await page.keyboard.press("Escape");
  await expect(dialog.getByText("¿Cerrar sin guardar?")).toBeVisible();
  await dialog.getByRole("button", { name: "Seguir editando" }).click();
  await expect(input("Nombre")).toHaveValue("Piso arena");
  // Sin precio se puede crear, y se avisa de lo que falta.
  await dialog.getByRole("button", { name: "Crear referencia" }).click();
  await expect(notice).toContainText("Le falta un precio para poder cotizarla.");
  await page.getByRole("button", { name: "Nueva referencia" }).click();
  await input("Nombre").fill("Otra");
  await dialog.getByRole("button", { name: "Cerrar", exact: true }).click();
  await dialog.getByRole("button", { name: "Cerrar sin guardar" }).click();
  await expect(dialog).toHaveCount(0);
  expect(server.saved).toHaveLength(1);
});

test("deleting says where it is used, and it can be brought back", async ({ page }, info) => {
  const { server, dialog, cards, notice } = await openCatalog(page);
  await page.getByRole("button", { name: "Editar ficha y precios" }).click();
  await dialog.getByRole("button", { name: "Eliminar referencia" }).click();
  const question = dialog.getByRole("group", { name: "¿Eliminar «Piso claro» del catálogo?" });
  await expect(question).toContainText("3 ambientes la tienen elegida: la conservan y se cotizan igual.");
  await question.scrollIntoViewIfNeeded();
  await dialog.screenshot({ path: info.outputPath("eliminar.png") });
  await question.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialog.getByRole("button", { name: "Eliminar referencia" })).toBeFocused();
  expect(server.archived).toHaveLength(0);

  await dialog.getByRole("button", { name: "Eliminar referencia" }).click();
  server.next = "down";
  await question.getByRole("button", { name: "Eliminar", exact: true }).click();
  await expect(question.getByRole("alert")).toBeVisible();
  await question.getByRole("button", { name: "Eliminar", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(notice).toContainText("Piso claro (PIS-019) ya no aparece en el catálogo.");
  await expect(cards).toHaveCount(0);

  await page.getByRole("button", { name: "Ver eliminadas" }).click();
  await expect(page.getByRole("heading", { name: "Referencias eliminadas" })).toBeVisible();
  await expect(cards).toHaveCount(1);
  expect(server.searches.at(-1)?.get("fresh")).toBe("1");
  await page.screenshot({ path: info.outputPath("eliminadas.png") });
  await page.getByRole("button", { name: "Recuperar" }).click();
  await expect(notice).toContainText("Piso claro (PIS-019) volvió al catálogo.");
  await expect(cards).toHaveCount(0);
  await page.getByRole("button", { name: "Volver al catálogo" }).click();
  await expect(cards).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Nueva referencia" })).toBeVisible();
});

test("a reference created in the app is corrected for the whole team without stepping on someone else", async ({ page }) => {
  const { server, dialog, input, cards, notice } = await openCatalog(page, { withCreated: true });
  const open = () => cards.filter({ hasText: "PIS-020" }).getByRole("button", { name: "Editar ficha y precios" }).click();
  const save = dialog.getByRole("button", { name: "Guardar", exact: true });
  await open();
  await expect(input("Nombre")).toHaveValue("Piso nuevo");
  await expect(dialog.getByLabel("Cocina")).toBeChecked();
  await expect(dialog.getByRole("textbox", { name: "Precio a todo costo (COP)" })).toHaveValue("74.400");
  await expect(dialog.getByLabel("Código")).toHaveCount(0);
  await expect(save).toBeDisabled();

  await input("Nombre").fill("Piso corregido");
  server.team[created] = { ...server.team[created], version: "v9", details: { ...server.team[created].details, finish: "Brillante" } };
  await save.click();
  await expect(dialog.getByRole("alert")).toContainText("Hay dos versiones de esta ficha");
  await dialog.getByRole("button", { name: "Usar lo guardado" }).click();
  await expect(input("Acabado / color")).toHaveValue("Brillante");
  await expect(input("Nombre")).toHaveValue("Piso nuevo");
  await input("Nombre").fill("Piso corregido");
  // Se guardó, pero la respuesta no llegó: no se pregunta por un choque que no existe.
  server.next = "lost";
  await save.click();
  await expect(notice).toContainText("Piso corregido (PIS-020) se guardó para todo el equipo.");
  expect(server.saved.at(-1)).toMatchObject({ id: created, expected_version: "v9", details: { name: "Piso corregido", finish: "Brillante" }, prices: [{ amount_cop: "74400" }] });
  await expect(cards.filter({ hasText: "PIS-020" })).toContainText("Piso corregido");

  await open();
  await input("Nombre").fill("Tarde");
  server.next = "REFERENCE_ARCHIVED";
  await save.click();
  await expect(dialog.getByRole("alert")).toContainText("Alguien eliminó esta referencia");
});

test("the new form fits a phone", async ({ page }, info) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const { dialog, input } = await openCatalog(page);
  await page.screenshot({ path: info.outputPath("catalogo-movil.png") });
  await page.getByRole("button", { name: "Nueva referencia" }).click();
  await input("Nombre").fill("Piso arena");
  await input("Categoría").fill("Piso");
  await dialog.getByRole("button", { name: "Añadir vigencia" }).click();
  const body = dialog.locator(".form-body");
  expect(await body.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await body.evaluate(node => node.scrollTo(0, 0));
  await dialog.screenshot({ path: info.outputPath("nueva-movil-arriba.png") });
  await body.evaluate(node => node.scrollTo(0, 420));
  await dialog.screenshot({ path: info.outputPath("nueva-movil-medio.png") });
});

test("an advisor cannot create, delete or see archived references", async ({ page }) => {
  await openCatalog(page, { role: "asesor" });
  for (const name of ["Nueva referencia", "Ver eliminadas", "Revisar y editar", "Editar ficha y precios"])
    await expect(page.getByRole("button", { name })).toHaveCount(0);
});

test("a new reference is ready to type its name even when its fields are enabled late", async ({ page }) => {
  const { dialog, input } = await openCatalog(page);
  // En un equipo lento el siguiente cuadro puede llegar antes de que se activen los campos.
  await page.evaluate(() => {
    const next = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = draw => {
      if (document.querySelector("dialog[open] fieldset:disabled #catalog-name")) { draw(performance.now()); return 0; }
      return next(draw);
    };
  });
  await page.getByRole("button", { name: "Nueva referencia" }).click();
  await expect(dialog).toBeVisible();
  await expect(input("Nombre")).toBeFocused();
});
