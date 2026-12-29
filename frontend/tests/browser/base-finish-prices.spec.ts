import { expect, test, type Page } from "@playwright/test";

const user = { id: "10000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated",
  email: "admin@example.test", app_metadata: {}, user_metadata: {}, created_at: "2026-11-18T00:00:00Z" };
const price = (item: string, finish: string, amount_cop: string, more = {}) =>
  ({ item, finish, amount_cop, valid_from: "2027-01-01", valid_until: "2028-01-01", test: true, ...more });

/** Servidor simulado: una lista de precios por ciudad y metraje. */
async function openCatalog(page: Page, role = "administrador") {
  const server = {
    lists: {
      "Barranquilla|": { version: 1, prices: [price("muros", "estucado_liso", "32000"), price("cielo_raso", "estuco", "36000"), price("pintura", "general", "16000")] },
      "Barranquilla|56": { version: 1, prices: [price("piso", "porcelanato", "4540000"), price("pintura", "general", "2150000")] },
    } as Record<string, { version: number; prices: any[] }>,
    published: [] as any[],
    /** Qué hace el próximo guardado. */
    next: "ok" as "ok" | "lost" | "refused",
  };
  const list = (city: string, area: string) => server.lists[`${city}|${area}`] ??= { version: 1, prices: [] };
  const reply = (l: { version: number; prices: any[] }) => ({ version: `v${l.version}`, prices: l.prices });
  await page.route("http://127.0.0.1:54321/**", route => {
    const url = route.request().url();
    return route.fulfill({ json: url.includes("/rpc/current_user_role") ? role
      : url.includes("/auth/v1/token") ? { access_token: "t", refresh_token: "r", token_type: "bearer", expires_in: 3600, user }
        : url.includes("/auth/v1/user") ? user
          : url.includes("/builder_project_units") ? [["u1", "p1", 56], ["u2", "p2", 56], ["u3", "p2", 60.5]].map(([id, builder_project_id, area_m2]) => ({ id, builder_project_id, area_m2, plan_path: null, plan_label: null }))
            : url.includes("/builder_projects") ? [["p1", "Amatista"], ["p2", "Manglar"]].map(([id, name]) => ({ id, name, builder_id: "b1", city: null, plan_group: null }))
              : url.includes("/builders") ? [{ id: "b1", name: "Constructora" }] : [] });
  });
  await page.route("**/api/v1/catalog/products*", route => route.fulfill({ json: { mode: "staging_review", next_offset: null, total: 0, facets: {}, items: [] } }));
  await page.route("**/api/v1/admin/catalog/candidates*", route => route.fulfill({ json: { items: [], next_offset: null } }));
  await page.route("**/api/v1/admin/catalog/base-finishes*", route => {
    if (route.request().method() === "GET") {
      const query = new URL(route.request().url()).searchParams;
      return route.fulfill({ json: reply(list(query.get("city")!, query.get("area") ?? "")) });
    }
    const body = route.request().postDataJSON();
    const target = list(body.city, body.area_m2 === null ? "" : String(body.area_m2));
    const outcome = server.next;
    server.next = "ok";
    if (outcome === "refused") return route.fulfill({ status: 503, json: { error: { code: "ADMIN_BACKEND_UNAVAILABLE" } } });
    if (body.expected_version !== `v${target.version}`) return route.fulfill({ status: 409, json: { error: { code: "CATALOG_PRICES_CONFLICT" } } });
    server.published.push(body);
    target.version += 1;
    target.prices = body.prices.map((p: any) => ({ ...p, test: !!p.test }));
    return outcome === "lost" ? route.abort() : route.fulfill({ json: reply(target) });
  });
  await page.goto("/?view=Cat%C3%A1logo");
  await page.getByLabel("Correo", { exact: true }).fill(user.email);
  await page.getByLabel("Contraseña", { exact: true }).fill("local-test-password");
  await page.getByRole("button", { name: "Iniciar sesión", exact: true }).click();
  return server;
}

async function openPrices(page: Page) {
  const server = await openCatalog(page);
  await page.getByRole("button", { name: "Revisar y editar", exact: true }).click();
  await page.getByRole("button", { name: "Precios de acabados base", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Precios de acabados base" });
  return { server, dialog,
    amount: (group: string, label: string) => dialog.getByRole("group", { name: group, exact: true }).getByRole("textbox", { name: label, exact: true }),
    save: dialog.getByRole("button", { name: "Guardar", exact: true }),
    status: dialog.locator("footer").getByRole("status") };
}

test("an administrator sets the price per m² of stucco and ceilings", async ({ page }, info) => {
  const { server, dialog, amount, save, status } = await openPrices(page);
  await expect(amount("Paredes", "Estucado liso")).toHaveValue("32.000");
  await expect(amount("Cielo raso", "Estuco")).toHaveValue("36.000");
  await expect(amount("Cielo raso", "Drywall liso")).toHaveValue("");
  await expect(dialog.getByRole("group", { name: "Piso", exact: true })).toHaveCount(0);
  await expect(save).toBeDisabled();
  await dialog.screenshot({ path: info.outputPath("remodelacion.png") });

  await amount("Paredes", "Estucado liso").focus();
  await page.keyboard.type("34500");
  await page.keyboard.press("Tab");
  await expect(amount("Paredes", "Estucado liso")).toHaveValue("34.500");
  await dialog.getByRole("button", { name: "Es el precio real: Cielo raso, Estuco" }).click();
  await amount("Cielo raso", "Drywall liso").fill("92.000");
  await expect(status).toContainText("todavía no se usan en las cotizaciones");
  expect(server.published).toHaveLength(0);
  await save.click();
  await expect(status).toContainText("las cotizaciones ya los usan");
  const year = { valid_from: "2027-01-01", valid_until: "2028-01-01" };
  expect(server.published).toHaveLength(1);
  expect(server.published[0]).toMatchObject({ city: "Barranquilla", area_m2: null, expected_version: "v1" });
  // La pintura por m² no se muestra, porque la cotización no la usa, pero tampoco se pierde.
  expect([...server.published[0].prices].sort((a, b) => a.amount_cop.localeCompare(b.amount_cop))).toEqual([
    { item: "pintura", finish: "general", amount_cop: "16000", test: true, ...year },
    { item: "muros", finish: "estucado_liso", amount_cop: "34500", ...year },
    { item: "cielo_raso", finish: "estuco", amount_cop: "36000", ...year },
    { item: "cielo_raso", finish: "drywall_liso", amount_cop: "92000", ...year }]);
  await expect(dialog.getByText("Precio de prueba")).toHaveCount(0);
  await expect(save).toBeDisabled();
  await dialog.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

test("obra gris has one price per finish for each apartment size", async ({ page }, info) => {
  const { server, dialog, amount, save, status } = await openPrices(page);
  await dialog.getByRole("button", { name: "Obra gris" }).click();
  await expect(dialog.getByRole("combobox", { name: "Metraje" })).toHaveValue("56");
  await expect(dialog.getByText("Se usa en Amatista, Manglar.")).toBeVisible();
  await expect(amount("Piso", "Porcelanato")).toHaveValue("4.540.000");
  for (const [group, count] of [["Piso", 4], ["Enchape", 4], ["Paredes", 2], ["Cielo raso", 3]] as const)
    await expect(dialog.getByRole("group", { name: group, exact: true }).getByRole("textbox")).toHaveCount(count);
  await dialog.screenshot({ path: info.outputPath("obra-gris.png") });

  await amount("Enchape", "Porcelanato").fill("3200000");
  await save.click();
  await expect(status).toContainText("las cotizaciones ya los usan");
  expect(server.published[0]).toMatchObject({ city: "Barranquilla", area_m2: 56 });
  expect(server.published[0].prices).toHaveLength(3);

  // Un metraje sin precios empieza con una vigencia nueva.
  await dialog.getByRole("combobox", { name: "Metraje" }).selectOption("60.5");
  await expect(dialog.getByText("Aún no hay precios para este metraje en Barranquilla")).toBeVisible();
  await dialog.getByRole("button", { name: "Añadir vigencia" }).click();
  await expect(dialog.getByLabel("Desde")).toBeFocused();
  await amount("Piso", "Cerámica").fill("3300000");
  await save.click();
  await expect(status).toContainText("Revisa los campos marcados");
  await expect(dialog.getByLabel("Desde")).toBeFocused();
  await dialog.getByLabel("Desde").fill("2027-01-01");
  await dialog.getByLabel("Hasta (incluido)").fill("2027-12-31");
  await save.click();
  await expect(status).toContainText("las cotizaciones ya los usan");
  expect(server.published[1]).toEqual({ city: "Barranquilla", area_m2: 60.5, expected_version: "v1",
    prices: [{ item: "piso", finish: "ceramica", amount_cop: "3300000", valid_from: "2027-01-01", valid_until: "2028-01-01" }] });
});

test("changes not saved are never lost without asking", async ({ page }) => {
  const { server, dialog, amount, save, status } = await openPrices(page);
  await amount("Paredes", "Estucado liso").fill("40000");
  await dialog.getByLabel("Ciudad").selectOption("Cali");
  await expect(dialog.getByRole("alert")).toContainText("¿Seguir sin guardar?");
  await expect(dialog.getByRole("button", { name: "Seguir editando" })).toBeFocused();
  await expect(dialog.getByLabel("Ciudad")).toHaveValue("Barranquilla");
  await dialog.getByRole("button", { name: "Seguir editando" }).click();
  await expect(amount("Paredes", "Estucado liso")).toHaveValue("40.000");
  await page.keyboard.press("Escape");
  await expect(dialog.getByRole("alert")).toContainText("¿Seguir sin guardar?");
  await dialog.getByRole("button", { name: "Seguir editando" }).click();

  // Quitar un precio se avisa antes de guardar.
  await amount("Cielo raso", "Estuco").fill("");
  await expect(status).toContainText("se quita 1 precio");
  await dialog.getByLabel("Ciudad").selectOption("Cali");
  await dialog.getByRole("button", { name: "Descartar mis cambios" }).click();
  await expect(dialog.getByLabel("Ciudad")).toHaveValue("Cali");
  await expect(dialog.getByText("Aún no hay precios en Cali")).toBeVisible();
  await expect(save).toBeDisabled();
  expect(server.published).toHaveLength(0);
});

test("a change made by someone else is never overwritten without choosing", async ({ page }) => {
  const { server, dialog, amount, save, status } = await openPrices(page);
  await amount("Paredes", "Estucado liso").fill("40000");
  const list = server.lists["Barranquilla|"];
  list.version = 5;
  list.prices = [price("muros", "estucado_liso", "39000", { test: false })];
  await save.click();
  await expect(dialog.getByRole("alert")).toContainText("Hay dos versiones de estos precios");
  await dialog.getByRole("button", { name: "Usar lo guardado" }).click();
  await expect(amount("Paredes", "Estucado liso")).toHaveValue("39.000");
  await expect(save).toBeDisabled();

  // Sin respuesta, pero guardado: no se pide repetir.
  server.next = "lost";
  await amount("Paredes", "Estucado liso").fill("41000");
  await save.click();
  await expect(status).toContainText("las cotizaciones ya los usan");
  server.next = "refused";
  await amount("Paredes", "Estucado liso").fill("42000");
  await save.click();
  await expect(dialog.getByRole("alert")).toContainText("No se pudo consultar la administración");
  await expect(amount("Paredes", "Estucado liso")).toHaveValue("42.000");
  await save.click();
  await expect(status).toContainText("las cotizaciones ya los usan");
  expect(server.published.map(p => p.prices[0].amount_cop)).toEqual(["41000", "42000"]);
});

test("the prices fit on a phone, and advisors do not see them", async ({ page }, info) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const { dialog, amount } = await openPrices(page);
  await dialog.getByRole("button", { name: "Obra gris" }).click();
  await expect(amount("Piso", "Porcelanato")).toHaveValue("4.540.000");
  expect(await dialog.evaluate(node => [...node.querySelectorAll("*")].filter(e => e.getBoundingClientRect().right > innerWidth + 1).length)).toBe(0);
  await dialog.screenshot({ path: info.outputPath("celular.png") });

  const other = await page.context().browser()!.newPage({ baseURL: info.project.use.baseURL });
  await openCatalog(other, "asesor");
  await expect(other.getByRole("heading", { name: "Catálogo de materiales" })).toBeVisible();
  await expect(other.getByRole("button", { name: "Precios de acabados base" })).toHaveCount(0);
  await other.close();
});
