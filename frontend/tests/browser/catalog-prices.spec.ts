import { expect, test, type Page } from "@playwright/test";

const reference = "90000000-0000-4000-8000-000000000001:2";
const user = { id: "10000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated",
  email: "admin@example.test", app_metadata: {}, user_metadata: {}, created_at: "2026-11-18T00:00:00Z" };
const rate = (city: string, amount_cop: string, more = {}) => ({ city, unit: "m2", amount_cop,
  valid_from: "2027-01-01", valid_until: "2028-01-01", test: true, ...more });

/** Servidor simulado: tarifas del equipo por un lado y borrador privado por otro. */
async function openEditor(page: Page, options: { draft?: object; local?: object[]; prices?: ReturnType<typeof rate>[]; id?: string; mode?: string } = {}) {
  const { id = reference, mode = "staging_review" } = options;
  const server = {
    version: 1,
    prices: options.prices ?? [rate("Bogotá", "78400"), rate("Cali", "74400")],
    draft: options.draft ? { revision: 1, payload: options.draft } : null as null | { revision: number; payload: any },
    published: [] as any[],
    /** Qué hace el próximo guardado de precios. */
    next: "ok" as "ok" | "lost" | "refused",
    /** Nadie contesta por los precios vigentes. */
    down: false,
    /** Lo que tarda en guardarse el borrador, y cuántos se han enviado. */
    draftDelay: 0,
    drafts: 0,
  };
  const current = () => ({ version: `v${server.version}`, prices: server.prices });
  await page.route("http://127.0.0.1:54321/**", route => {
    const url = route.request().url();
    return route.fulfill({ json: url.includes("/rpc/current_user_role") ? "administrador"
      : url.includes("/auth/v1/token") ? { access_token: "t", refresh_token: "r", token_type: "bearer", expires_in: 3600, user }
        : url.includes("/auth/v1/user") ? user : [] });
  });
  await page.route("**/api/v1/catalog/products*", route => route.fulfill({ json: { mode, next_offset: null, total: 1, facets: {},
    items: [{ id, sku: "PIS-010", name: "Piso claro", category: "Piso", material: "Porcelanato", finish: "Mate", description: "", revision: server.draft?.revision ?? 0,
      prices: server.draft?.payload.prices ?? [], prices_base: server.draft?.payload.prices_base, images: [], unit: "m2", rates: server.prices.map(p => ({ ...p, valid_until: "2027-12-31" })) }] } }));
  await page.route("**/api/v1/admin/catalog/candidates*", route => route.fulfill({ json: { items: [], next_offset: null } }));
  await page.route("**/api/v1/drafts/catalog_product/**", async route => {
    if (route.request().method() === "POST") {
      server.drafts += 1;
      await new Promise(done => setTimeout(done, server.draftDelay));
      const { expected_revision, payload } = route.request().postDataJSON();
      server.draft = { revision: expected_revision + 1, payload };
    }
    return route.fulfill({ json: { record: server.draft } });
  });
  await page.route("**/api/v1/admin/catalog/prices*", route => {
    if (route.request().method() === "GET") return server.down ? route.abort() : route.fulfill({ json: current() });
    const body = route.request().postDataJSON();
    const outcome = server.next;
    server.next = "ok";
    if (outcome === "refused") return route.fulfill({ status: 503, json: { error: { code: "ADMIN_BACKEND_UNAVAILABLE" } } });
    if (body.expected_version !== `v${server.version}`) return route.fulfill({ status: 409, json: { error: { code: "CATALOG_PRICES_CONFLICT" } } });
    server.published.push(body);
    server.version += 1;
    server.prices = body.prices.map((p: any) => ({ ...p, test: !!p.test }));
    return outcome === "lost" ? route.abort() : route.fulfill({ json: current() });
  });
  // Cambios que quedaron en este equipo al cerrar otras pestañas, sin llegar al servidor.
  if (options.local) await page.addInitScript(([key, copies]) => (copies as object[]).forEach((payload, i) =>
    localStorage.setItem(`${key}:tab:cerrada-${i}`, JSON.stringify({ version: 3, savedAt: i + 1, expected_revision: 0, payload }))),
    [`miranda-catalog-edit:${user.id}:${id}`, options.local]);
  await page.goto("/?view=Cat%C3%A1logo");
  await page.getByLabel("Correo", { exact: true }).fill(user.email);
  await page.getByLabel("Contraseña", { exact: true }).fill("local-test-password");
  await page.getByRole("button", { name: "Iniciar sesión", exact: true }).click();
  await page.getByRole("button", { name: "Revisar y editar", exact: true }).click();
  const open = () => page.getByRole("button", { name: "Editar ficha y precios" }).click();
  await open();
  const dialog = page.getByRole("dialog");
  const row = (number: number) => dialog.getByRole("group", { name: `Tarifa ${number}`, exact: true });
  return { server, dialog, row, open,
    amount: (number: number) => row(number).getByRole("textbox", { name: "Precio a todo costo (COP)" }),
    save: dialog.getByRole("button", { name: "Guardar", exact: true }),
    status: dialog.locator("footer").getByRole("status") };
}
const ficha = { name: "Piso claro", category: "Piso", material: "Porcelanato", finish: "Mate", dimensions: "" };

test("the prices of the team change when the administrator saves, and not before", async ({ page }, info) => {
  const { server, dialog, row, amount, save, status, open } = await openEditor(page);
  await expect(page.getByText("Al guardar una referencia, las cotizaciones de todo el equipo usan esos precios.")).toBeVisible();
  await expect(page.getByText("Pendientes de publicación")).toHaveCount(0);
  // El editor abre con lo que usa hoy la cotización, listo para cambiar.
  await expect(amount(1)).toHaveValue("78.400");
  await expect(amount(2)).toHaveValue("74.400");
  await expect(row(1)).toContainText("Precio de prueba, sin validez comercial.");
  await expect(row(1).getByLabel("Hasta (incluido)")).toHaveValue("2027-12-31");
  await expect(save).toBeDisabled();
  await dialog.screenshot({ path: info.outputPath("editor-precios.png") });

  // Con el teclado: al llegar al campo, lo escrito reemplaza el precio anterior.
  await row(1).getByRole("combobox", { name: "Cobro por" }).focus();
  await page.keyboard.press("Tab");
  await page.keyboard.type("90000");
  await expect(amount(1)).toHaveValue("90000");
  await expect(row(1)).not.toContainText("Precio de prueba");
  await expect(row(2)).toContainText("Precio de prueba");
  // Escribir guarda el borrador, pero ningún precio a medias llega a un cliente.
  await expect.poll(() => server.draft?.payload.prices[0].amount_cop).toBe("90000");
  await expect(status).toContainText("todavía no se usan en las cotizaciones");
  await expect(dialog.getByRole("region", { name: "Precios que usan hoy las cotizaciones" })).toContainText("78.400");
  expect(server.published).toHaveLength(0);
  await dialog.screenshot({ path: info.outputPath("editor-precio-sin-aplicar.png") });

  await save.click();
  await expect(status).toContainText("las cotizaciones ya los usan");
  expect(server.published).toHaveLength(1);
  expect(server.published[0]).toMatchObject({ id: reference, expected_version: "v1",
    prices: [{ city: "Bogotá", unit: "m2", amount_cop: "90000", valid_from: "2027-01-01", valid_until: "2028-01-01" }, rate("Cali", "74400")] });
  expect(server.published[0].prices[0].test).toBeUndefined();
  await expect.poll(() => server.draft?.payload.prices).toEqual([]);
  await expect(save).toBeDisabled();
  await dialog.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(page.getByText("Precios guardados: las cotizaciones ya los usan.")).toBeVisible();

  // Al volver, otra persona ya cambió Cali: se ve lo vigente, no una copia vieja.
  server.version += 1;
  server.prices = [server.prices[0], rate("Cali", "80000", { test: false })];
  await open();
  await expect(amount(1)).toHaveValue("90.000");
  await expect(amount(2)).toHaveValue("80.000");
  await expect(save).toBeDisabled();
  await dialog.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

test("a price written before and never applied is shown next to the ones in use", async ({ page }) => {
  const { server, dialog, row, amount, save } = await openEditor(page, {
    draft: { ...ficha, prices: [{ city: "Bogotá", unit: "m2", amount_cop: "70000", valid_from: "2026-01-01", valid_until: "2027-01-01" }] } });
  await expect(amount(1)).toHaveValue("70.000");
  await expect(row(1).getByLabel("Hasta (incluido)")).toHaveValue("2026-12-31");
  await expect(amount(2)).toHaveValue("78.400");
  await expect(amount(3)).toHaveValue("74.400");
  await dialog.getByRole("button", { name: "Descartar mis cambios y dejar estos" }).click();
  await expect(amount(1)).toHaveValue("78.400");
  await expect(save).toBeDisabled();
  await expect.poll(() => server.draft?.payload.prices).toEqual([]);
  expect(server.published).toHaveLength(0);
});

test("leaving with prices not applied asks first and can save them", async ({ page }) => {
  const { server, dialog, row, amount, open } = await openEditor(page);
  await row(2).getByRole("button", { name: "Es el precio real" }).click();
  await page.keyboard.press("Escape");
  const question = dialog.getByRole("alert");
  await expect(question).toContainText("¿Cerrar sin aplicar los precios que cambiaste?");
  await expect(question.getByRole("button", { name: "Guardar precios y cerrar" })).toBeFocused();
  // El navegador no deja frenar un segundo Escape seguido: la pregunta tiene que seguir ahí.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(question.getByRole("button", { name: "Guardar precios y cerrar" })).toBeFocused();
  await question.getByRole("button", { name: "Cerrar sin aplicarlos" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Cerraste sin aplicar los precios que cambiaste.")).toBeVisible();
  expect(await page.evaluate(() => document.body.style.overflow)).not.toBe("hidden");
  expect(server.published).toHaveLength(0);

  await open();
  await expect(amount(2)).toHaveValue("74.400");
  await expect(row(2)).not.toContainText("Precio de prueba");
  await amount(2).fill("75000");
  await dialog.getByRole("button", { name: "Cerrar editor" }).click();
  await question.getByRole("button", { name: "Guardar precios y cerrar" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Precios guardados: las cotizaciones ya los usan.")).toBeVisible();
  expect(server.published).toHaveLength(1);
  expect(server.published[0].prices[1]).toMatchObject({ city: "Cali", amount_cop: "75000" });
});

test("a failed save, a lost answer and a change by someone else never lose or repeat a price", async ({ page }) => {
  const { server, dialog, amount, save, status } = await openEditor(page);
  await amount(1).fill("91000");
  server.next = "refused";
  await save.click();
  await expect(dialog.getByRole("alert")).toContainText("Inténtalo de nuevo");
  await expect(amount(1)).toHaveValue("91.000");
  await expect(dialog.getByRole("alert")).toBeFocused();
  await expect(status).toContainText("Revisa el aviso");
  // La respuesta se pierde, pero el servidor sí guardó: repetir no crea nada nuevo.
  server.next = "lost";
  server.down = true;
  await save.click();
  await expect(dialog.getByRole("alert")).toContainText("no sabemos si los precios quedaron guardados");
  await expect(status).not.toContainText("todavía no se usan");
  server.down = false;
  await save.click();
  await expect(status).toContainText("las cotizaciones ya los usan");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  expect(server.published).toHaveLength(1);

  await amount(1).fill("95000");
  server.version += 1;
  server.prices = [server.prices[0], rate("Cali", "80000", { test: false })];
  await save.click();
  await expect(dialog.getByRole("alert")).toContainText("Otra persona cambió estos precios");
  await expect(amount(1)).toHaveValue("95.000");
  // Solo cambié Bogotá: en Cali vale lo que puso la otra persona, y guardar no lo devuelve atrás.
  await expect(amount(2)).toHaveValue("80.000");
  await expect(dialog.getByRole("region", { name: "Precios que usan hoy las cotizaciones" })).toContainText("80.000");
  expect(server.published).toHaveLength(1);
  await save.click();
  await expect(status).toContainText("las cotizaciones ya los usan");
  expect(server.prices.map(p => [p.city, p.amount_cop, p.test])).toEqual([["Bogotá", "95000", false], ["Cali", "80000", false]]);

  // Si se pierde la respuesta pero se puede consultar, el editor comprueba solo que sí quedó.
  await amount(1).fill("96000");
  server.next = "lost";
  await save.click();
  await expect(status).toContainText("las cotizaciones ya los usan");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  expect(server.prices[0].amount_cop).toBe("96000");
});

test("withdrawing a price that someone else just changed is asked again, never ignored", async ({ page }) => {
  const { server, dialog, row, save, status } = await openEditor(page);
  await row(2).getByRole("button", { name: "Quitar tarifa 2" }).click();
  await row(2).getByRole("button", { name: "Quitar", exact: true }).click();
  await expect(row(2)).toHaveCount(0);
  server.version += 1;
  server.prices = [server.prices[0], rate("Cali", "80000", { test: false })];
  await save.click();
  await expect(dialog.getByRole("alert")).toContainText("Otra persona cambió estos precios");
  await expect(dialog.getByRole("region", { name: "Precios que usan hoy las cotizaciones" })).toContainText("80.000");
  await expect(row(2)).toHaveCount(0);
  expect(server.published).toHaveLength(0);
  await save.click();
  await expect(status).toContainText("las cotizaciones ya los usan");
  expect(server.prices.map(p => p.city)).toEqual(["Bogotá"]);
});

test("the catalog card and the closing note tell what quotations really use", async ({ page }) => {
  const { server, dialog, amount, save, status, open } = await openEditor(page);
  const card = page.getByRole("article").filter({ hasText: "PIS-010" });
  const pending = card.getByText("Tienes cambios de precio sin aplicar");
  await amount(1).fill("60000");
  await save.click();
  await expect(status).toContainText("las cotizaciones ya los usan");
  // Aplicado un cambio, el siguiente se queda sin aplicar: el aviso habla de este último.
  await amount(1).fill("65000");
  await expect.poll(() => server.draft?.payload.prices[0]?.amount_cop).toBe("65000");
  await page.keyboard.press("Escape");
  await dialog.getByRole("button", { name: "Cerrar sin aplicarlos" }).click();
  await expect(page.getByText("Cerraste sin aplicar los precios que cambiaste.")).toBeVisible();
  await expect(page.getByText("las cotizaciones ya los usan")).toHaveCount(0);
  await expect(card).toContainText("Desde $ 60.000 / m²");
  await expect(card).not.toContainText("precio de prueba");
  await expect(pending).toBeVisible();

  // Otra persona pone ese mismo precio: ya no hay nada pendiente, y el borrador se limpia solo.
  server.version += 1;
  server.prices = [rate("Bogotá", "65000", { test: false }), server.prices[1]];
  await open();
  await expect(amount(1)).toHaveValue("65.000");
  await expect(save).toBeDisabled();
  await expect.poll(() => server.draft?.payload.prices).toEqual([]);
  await dialog.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(pending).toHaveCount(0);
});

test("a change left in a closed tab can be discarded and does not come back", async ({ page }) => {
  const live = [rate("Bogotá", "78400"), rate("Cali", "74400")];
  const left = (city: string) => ({ ...ficha, prices_base: live,
    prices: [...live, rate(city, "", { valid_from: "", valid_until: "", test: undefined })] });
  const { server, dialog, row, amount, save, status } = await openEditor(page, { local: [left("Barranquilla"), left("Medellín")] });
  await expect(row(3).getByRole("combobox", { name: "Ciudad" })).toHaveValue("Medellín");
  await dialog.getByRole("button", { name: "Descartar mis cambios y dejar estos" }).click();
  await expect(row(3)).toHaveCount(0);
  await expect.poll(() => server.drafts).toBeGreaterThan(0);
  await expect(status).toContainText("Guardado");
  // Al volver a la ventana se consulta otra vez lo guardado.
  const again = page.waitForResponse("**/api/v1/drafts/catalog_product/**");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await again;
  await expect(row(2)).toBeVisible();
  await expect(row(3)).toHaveCount(0);
  await expect(dialog.getByText("Hay dos versiones de esta ficha")).toHaveCount(0);
  await amount(1).fill("90000");
  await expect(save).toBeEnabled();
});

test("closing at once leaves the card, the alert and the amount as they really are", async ({ page }) => {
  const { server, dialog, row, amount, save, status, open } = await openEditor(page);
  const pending = page.getByRole("article").filter({ hasText: "PIS-010" }).getByText("Tienes cambios de precio sin aplicar");
  // Antes de que el borrador llegue a guardarse.
  await amount(1).fill("65000");
  await page.keyboard.press("Escape");
  await dialog.getByRole("button", { name: "Cerrar sin aplicarlos" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(pending).toBeVisible();
  await open();
  await expect(amount(1)).toHaveValue("65.000");
  await dialog.getByRole("button", { name: "Descartar mis cambios y dejar estos" }).click();
  await dialog.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(pending).toHaveCount(0);

  // Guardar con Enter devuelve al campo con el precio seleccionado: lo que se escriba lo reemplaza.
  await open();
  await amount(1).focus();
  await page.keyboard.type("90000");
  await page.keyboard.press("Enter");
  await expect(status).toContainText("las cotizaciones ya los usan");
  await expect(amount(1)).toBeFocused();
  await page.keyboard.type("95000");
  await expect(amount(1)).toHaveValue("95000");

  // Un aviso que ya no viene al caso no reaparece con el siguiente cambio.
  server.next = "refused";
  await save.click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await amount(1).fill("90000");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await row(2).getByRole("textbox", { name: "Precio a todo costo (COP)" }).fill("70000");
  await expect(status).toContainText("todavía no se usan en las cotizaciones");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
});

test("a reference without prices gets its first one and forgets an alert that no longer applies", async ({ page }) => {
  const { server, dialog, row, amount, save, status } = await openEditor(page, { prices: [] });
  const add = async () => {
    await dialog.getByRole("button", { name: "Añadir vigencia" }).click();
    await row(1).getByRole("combobox", { name: "Ciudad" }).selectOption("Bogotá");
    await row(1).getByRole("combobox", { name: "Cobro por" }).selectOption("m2");
    await amount(1).fill("50000");
    await row(1).getByLabel("Desde").fill("2027-01-01");
    await row(1).getByLabel("Hasta (incluido)").fill("2027-12-31");
  };
  await add();
  server.next = "refused";
  await save.click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await row(1).getByRole("button", { name: "Quitar tarifa 1" }).click();
  await row(1).getByRole("button", { name: "Quitar", exact: true }).click();
  await expect(row(1)).toHaveCount(0);
  await add();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await save.click();
  await expect(status).toContainText("las cotizaciones ya los usan");
  expect(server.prices).toEqual([rate("Bogotá", "50000", { test: false })]);
});

test("prices can be applied while the private draft is still saving or loading", async ({ page }) => {
  const { server, dialog, amount, save, status, open } = await openEditor(page);
  server.draftDelay = 2500;
  await amount(1).fill("90000");
  await page.keyboard.press("Escape");
  await expect.poll(() => server.drafts).toBe(1);
  await dialog.getByRole("button", { name: "Guardar precios y cerrar" }).click();
  await expect.poll(() => server.published.length).toBe(1);
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Precios guardados: las cotizaciones ya los usan.")).toBeVisible();
  server.draftDelay = 0;
  await expect.poll(() => server.draft?.payload.prices).toEqual([]);

  // Volver a la ventana consulta el borrador otra vez, pero no quita de las manos el botón «Guardar».
  await open();
  await amount(1).fill("91000");
  await expect.poll(() => server.draft?.payload.prices[0]?.amount_cop).toBe("91000");
  await expect(status).toContainText("todavía no se usan");
  await page.route("**/api/v1/drafts/catalog_product/**", async route => {
    await new Promise(done => setTimeout(done, 1500));
    return route.fallback();
  });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(save).toBeEnabled({ timeout: 700 });
  await save.click({ timeout: 700 });
  await expect(status).toContainText("las cotizaciones ya los usan");
  expect(server.published).toHaveLength(2);
});

test("a published product keeps its private draft until it is published", async ({ page }) => {
  let asked = 0;
  page.on("request", request => { if (request.url().includes("admin/catalog/prices")) asked += 1; });
  const { server, dialog } = await openEditor(page, { id: reference.split(":")[0], mode: "published" });
  await expect(page.getByText("Lo que edites se guarda solo y es privado")).toBeVisible();
  await expect(page.getByText("Pendientes de publicación")).toBeVisible();
  await expect(dialog.getByText("Solo lo ves tú").filter({ visible: true })).toHaveCount(1);
  await dialog.getByLabel("Nombre").fill("Piso nuevo");
  await expect.poll(() => server.draft?.payload.name).toBe("Piso nuevo");
  await dialog.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(page.getByText("Ficha y precios guardados. Son privados hasta publicarse.")).toBeVisible();
  expect(asked).toBe(0);
});

test("an old change not applied does not undo what another administrator saved meanwhile", async ({ page }) => {
  const { server, dialog, amount, save, open } = await openEditor(page);
  await amount(1).fill("90000");
  await expect.poll(() => server.draft?.payload.prices[0].amount_cop).toBe("90000");
  await dialog.getByRole("button", { name: "Cerrar", exact: true }).click();
  await dialog.getByRole("button", { name: "Cerrar sin aplicarlos" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Tienes cambios de precio sin aplicar")).toBeVisible();

  server.version += 1;
  server.prices = [server.prices[0], rate("Cali", "80000", { test: false })];
  await open();
  await expect(amount(1)).toHaveValue("90.000");
  await expect(amount(2)).toHaveValue("80.000");
  await save.click();
  await expect(dialog.locator("footer").getByRole("status")).toContainText("las cotizaciones ya los usan");
  expect(server.prices.map(p => [p.city, p.amount_cop, p.test])).toEqual([["Bogotá", "90000", false], ["Cali", "80000", false]]);
  await dialog.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(page.getByText("Tienes cambios de precio sin aplicar")).toHaveCount(0);
});

test("the price editor fits a phone and asks to complete a new rate", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { server, dialog, row, save } = await openEditor(page, { prices: [rate("Bogotá", "78400")] });
  await dialog.getByRole("button", { name: "Añadir vigencia" }).click();
  await expect(row(2).getByRole("combobox", { name: "Cobro por" })).toHaveValue("m2");
  await save.click();
  await expect(dialog.getByRole("alert")).toContainText("campos antes de guardar");
  expect(server.published).toHaveLength(0);
  expect(await dialog.evaluate(d => [d, ...d.querySelectorAll("fieldset, section")].every(el => el.scrollWidth <= el.clientWidth + 1))).toBe(true);
  await row(1).scrollIntoViewIfNeeded();
  await dialog.screenshot({ path: info.outputPath("editor-precios-celular.png") });
});
