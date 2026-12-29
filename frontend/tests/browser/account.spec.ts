import { expect, test, type Page } from "@playwright/test";

const email = "lina.martinez@example.test";
const quoteId = "40000000-0000-4000-8000-000000000001";

async function account(page: Page, { role = "asesor", metadata = {}, issued = true, failSummary = false } = {}) {
  const user = { id: "00000000-0000-4000-8000-000000000001", email, role: "authenticated", app_metadata: {}, user_metadata: metadata as Record<string, unknown> };
  const state = { password: "local-test-only", updates: [] as Record<string, unknown>[], probes: 0 };
  await page.route("http://127.0.0.1:54321/**", route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/token")) {
      state.probes++;
      if (request.postDataJSON().password !== state.password)
        return route.fulfill({ status: 400, json: { error_code: "invalid_credentials", msg: "Invalid login credentials" } });
      return route.fulfill({ json: { access_token: `local-test-${state.probes}`, refresh_token: "local-refresh", token_type: "bearer", expires_in: 3600, user } });
    }
    if (path.endsWith("/logout")) {
      // Solo se cierra la sesión que se abrió para comprobar la contraseña.
      expect(request.headers().authorization).not.toBe("Bearer local-test-1");
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith("/user")) {
      if (request.method() === "PUT") {
        const change = request.postDataJSON();
        state.updates.push(change);
        if (change.password === "local-test-only") return route.fulfill({ status: 422, json: { error_code: "same_password", msg: "same" } });
        if (change.password) state.password = change.password;
        if (change.data) user.user_metadata = { ...user.user_metadata, ...change.data };
      }
      return route.fulfill({ json: user });
    }
    if (path.endsWith("/current_user_role")) return route.fulfill({ contentType: "application/json", body: JSON.stringify(role) });
    return route.fulfill({ json: [] });
  });
  await page.route("**/api/v1/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/quotations/summary")) {
      if (failSummary) {
        failSummary = false;
        return route.fulfill({ status: 503, json: { error: { code: "QUOTATION_NOT_CONFIGURED" } } });
      }
      return route.fulfill({ json: issued ? { projects: 14, issued: 9, issued_this_month: 2,
        latest: { id: quoteId, folio: "COT-2026-00031", issued_at: "2026-12-28T15:00:00Z", client: "Ana Gómez", project_name: "Apartamento del parque" } }
        : { projects: 0, issued: 0, issued_this_month: 0, latest: null } });
    }
    if (path.endsWith(`/quotations/${quoteId}`)) return route.fulfill({ json: {
      id: quoteId, folio: "COT-2026-00031", issued_at: "2026-12-28T15:00:00Z", currency: "COP", minor_unit_scale: 0, discount: null, iva: null, lines: [],
      project: { id: quoteId, name: "Apartamento del parque", client: "Ana Gómez", city: "Barranquilla", execution_date: "2027-02-01" },
      totals: { subtotal_minor: "150000", discount_minor: "0", taxable_minor: "150000", iva_minor: "0", total_minor: "150000" },
      validity: { from: "2027-01-01", until: "2027-12-31" }, advisor: { name: "Lina Martínez", phone: "300 123 4567" } } });
    if (path.endsWith("/admin/workspace/projects")) return route.fulfill({ json: { items: [], next_offset: null } });
    return route.fulfill({ json: {} });
  });
  await page.goto("/?view=Usuarios");
  await page.getByLabel("Correo", { exact: true }).fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill("local-test-only");
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(page.getByRole("heading", { name: "Mi cuenta" })).toBeVisible();
  return state;
}

test("the name and phone are previewed, checked, saved and shown in the menu", async ({ page }) => {
  const { updates } = await account(page);
  const profile = page.getByRole("region", { name: "Datos personales" });
  const slip = profile.getByRole("figure");
  const save = profile.getByRole("button", { name: "Guardar datos" });
  await expect(slip).toContainText("Escribe tu nombre para aparecer aquí");
  await expect(save).toBeDisabled();
  await profile.getByLabel("Nombre y apellido").fill("  Lina   Martínez ");
  await expect(slip).toContainText("Lina Martínez");
  await profile.getByLabel("Teléfono").fill("300");
  await save.click();
  await expect(profile.getByRole("alert")).toContainText("teléfono válido");
  await expect(profile.getByLabel("Teléfono")).toBeFocused();
  expect(updates).toEqual([]);
  await profile.getByLabel("Teléfono").fill("+57 3001234567");
  await expect(slip).toContainText("300 123 4567");
  await profile.getByLabel("Teléfono").press("Enter");
  await expect(profile.getByText("Datos guardados")).toBeVisible();
  expect(updates).toHaveLength(1);
  expect(updates[0]).toMatchObject({ data: { full_name: "Lina Martínez", phone: "300 123 4567" } });
  await expect(profile.getByLabel("Teléfono")).toHaveValue("300 123 4567");
  await expect(save).toBeDisabled();
  await expect(page.getByRole("heading", { name: "Lina Martínez" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Mi cuenta/ })).toContainText("Lina Martínez");
  // Se puede quitar: la cotización vuelve a salir sin asesor.
  await profile.getByLabel("Nombre y apellido").fill("");
  await profile.getByLabel("Teléfono").fill("");
  await save.click();
  await expect(page.getByRole("heading", { name: email })).toBeVisible();
  expect(updates.at(-1)).toMatchObject({ data: { full_name: null, phone: null } });
});

test("changing the password asks for the current one and keeps the session", async ({ page }) => {
  const state = await account(page);
  const panel = page.getByRole("region", { name: "Contraseña" });
  const open = panel.getByRole("button", { name: "Cambiar contraseña" });
  await open.click();
  const current = panel.getByLabel("Contraseña actual", { exact: true });
  await expect(current).toBeFocused();
  await panel.getByRole("button", { name: "Cancelar" }).click();
  await expect(open).toBeFocused();
  await open.click();
  const fill = async (old: string, next: string, confirm = next) => {
    await current.fill(old);
    await panel.getByLabel("Nueva contraseña", { exact: true }).fill(next);
    await panel.getByLabel("Confirma la contraseña", { exact: true }).fill(confirm);
    await panel.getByRole("button", { name: "Guardar contraseña" }).click();
  };
  await fill("local-test-only", "otra-clave-larga", "otra-clave-corta");
  await expect(panel.getByText("Las contraseñas no coinciden.")).toBeVisible();
  await fill("no-es-esta", "otra-clave-larga");
  await expect(panel.getByText("Esa no es tu contraseña actual.")).toBeVisible();
  await expect(current).toBeFocused();
  expect(state.updates).toEqual([]);
  await fill("local-test-only", "local-test-only");
  await expect(panel.getByRole("alert")).toContainText("distinta de la actual");
  await fill("local-test-only", "otra-clave-larga");
  await expect(panel.getByRole("status")).toContainText("Contraseña actualizada");
  await expect(panel.getByLabel("Contraseña actual", { exact: true })).toHaveCount(0);
  expect(state.password).toBe("otra-clave-larga");
  await expect(page.getByRole("heading", { name: "Mi cuenta" })).toBeVisible();
});

test("the summary recovers from an error and opens the latest quotation with its adviser", async ({ page }, info) => {
  await account(page, { failSummary: true });
  const work = page.getByRole("region", { name: "Tu trabajo" });
  await work.getByRole("button", { name: "Reintentar" }).click();
  await expect(work.getByRole("definition")).toHaveText(["14", "9", "2"]);
  await work.getByRole("button", { name: /COT-2026-00031/ }).click();
  await expect(page).toHaveURL(new RegExp(`view=Cotizaciones.*folio=${quoteId}`));
  await expect(page.getByRole("article", { name: "Documento de cotización" })).toContainText("Tu asesorLina Martínez300 123 4567");
  await page.screenshot({ path: info.outputPath("document.png"), fullPage: true });
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Mi cuenta" })).toBeVisible();
});

test("permissions follow the role", async ({ page }) => {
  await account(page, { issued: false });
  const list = page.getByRole("region", { name: "Qué puedes hacer" });
  await expect(list.getByText("Solo administradores")).toHaveCount(3);
  await expect(page.getByText("Cuando emitas tu primera cotización, la verás aquí.")).toBeVisible();
  await page.route("**/rest/v1/rpc/current_user_role*", route => route.fulfill({ contentType: "application/json", body: '"administrador"' }));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(list.getByText("Solo administradores")).toHaveCount(0);
});

test("the account layout fits every screen", async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await account(page, { role: "administrador", metadata: { full_name: "Lina Martínez", phone: "300 123 4567" } });
  await expect(page.getByText("COT-2026-00031")).toBeVisible();
  async function check(name: string, width: number, height: number) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const small = await page.locator("main button:visible, main input:visible")
      .evaluateAll(list => list.filter(el => el.getBoundingClientRect().height < 44 || el.getBoundingClientRect().width < 44).map(el => el.outerHTML.slice(0, 100)));
    expect(small).toEqual([]);
    await page.screenshot({ path: info.outputPath(name + ".png"), fullPage: true, animations: "disabled" });
  }
  await check("desktop", 1440, 960);
  await check("laptop", 1180, 900);
  await check("tablet", 820, 1024);
  await page.getByRole("button", { name: "Cambiar contraseña" }).click();
  await check("password-desktop", 1440, 960);
  await check("mobile", 375, 812);
  await check("small", 320, 700);
  await page.addStyleTag({ content: "html { font-size: 125% }" });
  await check("large-text", 375, 812);
});
