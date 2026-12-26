import { test, expect, type Page } from "@playwright/test";

function workspaceEntry(index: number, name: string, email: string) {
  const uuid = (kind: number) => `${kind}0000000-0000-4000-8000-00000000000${index}`;
  const project = {
    id: uuid(2), owner_id: uuid(1), name, client: `Cliente de prueba ${index}`,
    city: "Barranquilla", base_date: "2026-12-01", execution_date: "2027-01-12",
    revision: 1, updated_at: "2026-12-01T12:00:00Z",
  };
  const visit = {
    id: uuid(3), project_id: project.id, owner_id: project.owner_id,
    name: "Ambiente 1", space: "Cocina", width: "2", length: "3", wall_height: "2.4",
    plumbing: "Sí", floor: "Bueno", lighting: "Natural", photo_name: "", revision: 1,
  };
  const quote = {
    id: uuid(4), folio: `MI-EQUIPO-00${index}`, issued_at: "2026-12-01T13:00:00Z",
    totals: {
      subtotal_minor: "150000", discount_minor: "0", taxable_minor: "150000",
      iva_minor: "0", transport_minor: "0", total_minor: "150000",
    },
  };
  const material = {
    product_id: uuid(5), sku: `PIS-00${index}`, name: `Porcelanato marfil ${index}`,
    target: "Piso", unit: "m2", quantity: "6",
  };
  return { project, email, visit, quote, material };
}

const own = workspaceEntry(1, "Estudio central", "admin@example.test");
const north = workspaceEntry(2, "Casa del norte", "norte@example.test");
const south = workspaceEntry(3, "Apartamento del sur", "sur@example.test");
const team = [own, north, south];

async function openWorkspace(page: Page, view: "Proyectos" | "Cotizaciones") {
  const user = {
    id: own.project.owner_id, email: own.email, role: "authenticated",
    app_metadata: {}, user_metadata: {},
  };
  let role = "administrador";
  const token = "local-team-session";

  await page.route("https://*.supabase.co/**", route => route.abort());
  await page.route("http://127.0.0.1:54321/**", route => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    if (pathname === "/auth/v1/token") {
      return route.fulfill({ json: {
        access_token: token, refresh_token: "local-refresh", token_type: "bearer", expires_in: 3600, user,
      } });
    }
    expect(request.headers().authorization).toBe("Bearer " + token);
    if (pathname === "/auth/v1/user") return route.fulfill({ json: user });
    if (pathname === "/rest/v1/rpc/current_user_role") {
      return route.fulfill({ contentType: "application/json", body: JSON.stringify(role) });
    }

    // The draft store always uses the signed-in account, including for administrators.
    expect(request.method()).toBe("GET");
    expect(searchParams.get("owner_id")).toBe("eq." + user.id);
    if (pathname === "/rest/v1/projects") {
      const id = searchParams.get("id");
      if (!id) return route.fulfill({ json: [own.project] });
      if (id === "eq." + own.project.id) return route.fulfill({ json: own.project });
      return route.fulfill({ status: 406, json: { code: "PGRST116", message: "No rows" } });
    }
    expect(pathname).toBe("/rest/v1/project_visits");
    expect(searchParams.get("project_id")).toContain(own.project.id);
    return route.fulfill({ json: [own.visit] });
  });

  await page.route("**/api/v1/**", route => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    if (pathname === "/api/v1/capabilities") return route.fulfill({ json: {} });
    expect(request.headers().authorization).toBe("Bearer " + token);
    expect(request.method()).toBe("GET");
    if (pathname === "/api/v1/rooms/progress") return route.fulfill({ json: {} });
    if (pathname === "/api/v1/quotations") {
      expect(searchParams.get("project_id")).toBe(own.project.id);
      return route.fulfill({ json: [own.quote] });
    }

    const base = "/api/v1/admin/workspace";
    expect(pathname.startsWith(base + "/")).toBe(true);
    if (role !== "administrador") {
      return route.fulfill({ status: 403, json: { error: { code: "ADMIN_REQUIRED" } } });
    }
    if (pathname === base + "/projects") {
      expect(searchParams.get("offset")).toBe("0");
      const items = team.map(({ project, email, visit }) => ({
        ...project, owner_email: email, visits: [visit],
      }));
      return route.fulfill({ json: { items, next_offset: null } });
    }
    if (pathname === base + "/quotations") {
      expect(searchParams.get("offset")).toBe("0");
      const items = team.map(({ project, email, quote }) => ({
        ...quote, project_id: project.id, project_name: project.name,
        owner_id: project.owner_id, owner_email: email, client: project.client, city: project.city,
      }));
      return route.fulfill({ json: { items, next_offset: null } });
    }
    for (const { project, email, visit, quote, material } of team) {
      if (pathname === base + "/projects/" + project.id) {
        return route.fulfill({ json: {
          rooms: [{ room_id: visit.id, selection: [material], photo_url: null }],
          quotations: [quote],
        } });
      }
      if (pathname === base + "/quotations/" + quote.id) {
        return route.fulfill({ json: {
          ...quote, owner_id: project.owner_id, owner_email: email, project, pdf_url: "http://127.0.0.1:3100/test-pdf/" + quote.id,
          currency: "COP", minor_unit_scale: 0, discount: null, iva: null,
          lines: [{
            ...material, unit_amount_minor: "25000", minor_unit_scale: 0,
            currency: "COP", line_total_minor: "150000",
          }],
          transport: { city: project.city, amount_minor: "0", valid_from: "2027-01-01", valid_until: "2028-01-01" },
        } });
      }
    }
    throw new Error("Unexpected team request: " + pathname);
  });

  await page.goto("/?view=" + view);
  await page.getByLabel("Correo", { exact: true }).fill(user.email);
  await page.getByLabel("Contraseña", { exact: true }).fill("local-test-only");
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  const settings = page.getByRole("button", { name: "Ajustes", exact: true });
  await expect(settings).toBeVisible();
  return async function demote() {
    role = "asesor";
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(settings).toHaveCount(0);
  };
}

async function expectNoTeamBackup(page: Page) {
  const storage = await page.evaluate(() => JSON.stringify(Object.entries(localStorage)));
  for (const { project, email, visit, quote, material } of [north, south]) {
    for (const value of [project.id, project.owner_id, project.name, project.client, email,
      visit.id, quote.id, quote.folio, material.name]) {
      expect(storage).not.toContain(value);
    }
  }
}

test("administrators see each project once and lose read-only team access on a role change", async ({ page }) => {
  const demote = await openWorkspace(page, "Proyectos");
  const row = (name: string) => page.getByRole("button").filter({ hasText: name });
  await expect(row(north.project.name)).toBeVisible();
  await expect(row(south.project.name)).toContainText(south.email);
  await expect(row(own.project.name)).toHaveCount(1);

  const filter = page.getByLabel("Filtrar por responsable");
  await filter.selectOption(north.project.owner_id);
  await expect(row(north.project.name)).toBeVisible();
  await expect(row(south.project.name)).toHaveCount(0);
  await expect(row(own.project.name)).toHaveCount(0);
  await filter.selectOption("");
  const search = page.getByLabel("Buscar proyectos");
  await search.fill(north.project.name);
  await expect(row(south.project.name)).toHaveCount(0);
  await expect(row(north.project.name)).toContainText(north.email);
  await expect(row(north.project.name)).toContainText("Ver proyecto");
  await search.clear();
  await row(north.project.name).click();

  await expect(page.getByText(/Solo lectura/).first()).toBeVisible();
  await expect(page.getByText(north.material.name, { exact: false }).first()).toBeVisible();
  await expect(page.getByText(north.quote.folio, { exact: false }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Guardar|Añadir ambiente|Emitir cotización/ })).toHaveCount(0);
  await expectNoTeamBackup(page);

  await demote();
  await expect(page.getByText(/Solo lectura|Porcelanato marfil 2|MI-EQUIPO-002/)).toHaveCount(0);
  await page.getByRole("navigation", { name: "Navegación principal" })
    .getByRole("button", { name: /^Proyectos/ }).click();
  await expect(row(own.project.name)).toBeVisible();
  await expect(row(north.project.name)).toHaveCount(0);
  await expect(row(south.project.name)).toHaveCount(0);
  await expectNoTeamBackup(page);
});

test("administrators find issued proposals by advisor email and open the PDF of the selected one", async ({ page }) => {
  await openWorkspace(page, "Cotizaciones");
  await page.getByRole("button", { name: "Emitidas", exact: true }).click();
  for (const { quote } of team) {
    await expect(page.getByText(quote.folio, { exact: true })).toBeVisible();
  }
  await page.getByLabel("Buscar cotizaciones").fill(south.email);
  await expect(page.getByText(own.quote.folio, { exact: true })).toHaveCount(0);
  await expect(page.getByText(north.quote.folio, { exact: true })).toHaveCount(0);
  await page.getByText(south.quote.folio, { exact: true }).click();

  const document = page.getByLabel("Documento de cotización");
  await expect(document).toContainText(south.quote.folio);
  await expect(document).toContainText(south.project.name);
  await expect(document).toContainText(south.material.name);
  // Un solo botón: el PDF oficial, igual al documento que se ve.
  await expect(page.getByRole("button", { name: /Imprimir/ })).toHaveCount(0);
  await page.context().route("**/test-pdf/**", route => route.fulfill({ contentType: "text/plain", body: "PDF de prueba" }));
  const popup = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Abrir PDF oficial" }).click();
  await (await popup).waitForURL(new RegExp("test-pdf/" + south.quote.id));
  await expectNoTeamBackup(page);
});
