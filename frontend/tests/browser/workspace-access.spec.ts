import { test, expect, type Page } from "@playwright/test";

function advisor(number: number, name: string) {
  const id = (kind: number) => `${kind}0000000-0000-4000-8000-00000000000${number}`;
  const user = {
    id: id(1), email: `asesor${number}@example.test`, role: "authenticated",
    app_metadata: {}, user_metadata: {},
  };
  const project = {
    id: id(2), owner_id: user.id, name, client: `Cliente ${number}`, city: "Barranquilla",
    base_date: "2026-12-01", execution_date: "2027-01-12",
    revision: 1, updated_at: "2026-12-01T12:00:00Z",
  };
  const visit = {
    id: id(3), owner_id: user.id, project_id: project.id, name: "Ambiente 1",
    space: "Cocina", width: "2", length: "3", wall_height: "2.4",
    plumbing: "Sí", floor: "Bueno", lighting: "Natural", photo_name: "", revision: 1,
  };
  const quote = {
    id: id(4), folio: `MI-2026-00${number}`, issued_at: "2026-12-01T13:00:00Z",
    totals: {
      subtotal_minor: "150000", discount_minor: "0", taxable_minor: "150000",
      iva_minor: "0", transport_minor: "0", total_minor: "150000",
    },
  };
  return { user, project, visit, quote, token: `local-session-${number}` };
}

const first = advisor(1, "Casa del río");
const second = advisor(2, "Apartamento del parque");
const accounts = [first, second];

async function login(page: Page, account: typeof first) {
  await page.getByLabel("Correo", { exact: true }).fill(account.user.email);
  await page.getByLabel("Contraseña", { exact: true }).fill("local-test-only");
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(page.getByRole("navigation", { name: "Navegación principal" })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  // Derive the account from each request, even while switching users in the same tab.
  function authenticated(header: string) {
    const account = accounts.find(a => header === "Bearer " + a.token);
    if (!account) throw new Error("Expected a local advisor session");
    return account;
  }

  await page.route("https://*.supabase.co/**", route => route.abort());
  await page.route("http://127.0.0.1:54321/**", async route => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    if (pathname === "/auth/v1/token") {
      const account = accounts.find(a => a.user.email === request.postDataJSON().email);
      if (!account) throw new Error("Unknown local account");
      return route.fulfill({ json: {
        access_token: account.token, refresh_token: "local-refresh",
        token_type: "bearer", expires_in: 3600, user: account.user,
      } });
    }
    const { user, project, visit } = authenticated(request.headers().authorization);
    if (pathname === "/auth/v1/user") return route.fulfill({ json: user });
    if (pathname === "/auth/v1/logout") return route.fulfill({ status: 204 });
    if (pathname === "/rest/v1/rpc/current_user_role") {
      return route.fulfill({ contentType: "application/json", body: JSON.stringify("asesor") });
    }
    expect(request.method()).toBe("GET");
    expect(searchParams.get("owner_id")).toBe("eq." + user.id);
    if (pathname === "/rest/v1/projects") {
      const id = searchParams.get("id");
      if (!id) return route.fulfill({ json: [project] });
      if (id === "eq." + project.id) return route.fulfill({ json: project });
      return route.fulfill({ status: 406, json: { code: "PGRST116", message: "No rows" } });
    }
    expect(pathname).toBe("/rest/v1/project_visits");
    expect(searchParams.get("project_id")).toContain(project.id);
    return route.fulfill({ json: [visit] });
  });

  await page.route("**/api/v1/**", async route => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    if (pathname === "/api/v1/capabilities") return route.fulfill({ json: {} });
    const { project, visit, quote } = authenticated(request.headers().authorization);
    if (pathname === "/api/v1/catalog/products") {
      if (searchParams.get("source") === "published") return route.fulfill({json: {
        mode:"published", next_offset:null, items:[{
          id:"90000000-0000-4000-8000-000000000001", sku:"PIS-TEST", name:"Piso publicado",
          category:"Pisos", material:"", finish:"", unit:"m2", images:[], prices:[],
        }],
      }});
      return route.fulfill({ json: {
        mode: "staging_review", next_offset: null, total: 1,
        items: [{
          id: "90000000-0000-4000-8000-000000000001:2", sku: "PIS-TEST", name: "Piso claro",
          category: "Piso", material: "Porcelanato", finish: "Mate", images: [], prices: [],
        }],
      } });
    }
    if (pathname === `/api/v1/rooms/${visit.id}/configuration` ||
        pathname === `/api/v1/drafts/image_plan/${visit.id}`) {
      if (request.method() === "POST" && pathname.includes("/rooms/")) {
        const {selection,source_revision} = request.postDataJSON();
        expect(selection[0]).toMatchObject({product_id:"90000000-0000-4000-8000-000000000001",unit:"m2",quantity:"6"});
        return route.fulfill({json:{record:{revision:1,source_revision,snapshot:{selection,photo_key:null}},photo_url:null}});
      }
      return route.fulfill({ json: { record: null, photo_url: null } });
    }
    if (pathname === "/api/v1/quotations") {
      expect(searchParams.get("project_id")).toBe(project.id);
      return route.fulfill({ json: [quote] });
    }
    if (pathname === "/api/v1/quotations/preview" || pathname === "/api/v1/quotations/issue") {
      expect(request.postDataJSON().project_id).toBe(project.id);
      const issued = pathname.endsWith("/issue");
      if (issued) expect(request.headers()["idempotency-key"]).toMatch(/^[a-f0-9-]{36}$/);
      return route.fulfill({ json: {
        ...(issued ? {...quote, pdf_status: "archived"} : {}),
        project, currency: "COP", minor_unit_scale: 0, totals: quote.totals,
        discount: null, iva: null, lines: [],
        transport: { city: project.city, amount_minor: "0", valid_from: "2027-01-01", valid_until: "2028-01-01" },
      } });
    }
    throw new Error("Unexpected advisor request: " + pathname);
  });
});

test("advisors cannot open settings by URL or edit the catalog", async ({ page }) => {
  await page.goto("/?view=Ajustes");
  await login(page, first);
  await expect(page).toHaveURL(/view=Inicio/);
  await expect(page.getByText(/Ajustes está disponible solo para administradores/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Ajustes|Gestionar equipo/ })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Ajustes del espacio" })).toHaveCount(0);
  const nav = page.getByRole("navigation", { name: "Navegación principal" });
  await nav.getByRole("button", { name: "Catálogo" }).click();
  await page.getByRole("button", { name: "Ver ficha e imágenes" }).click();
  await expect(page.getByRole("dialog")).toContainText("Piso claro");
  await expect(page.getByRole("dialog").getByRole("textbox")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Revisar y editar|Editar ficha y precios|Publicar/ })).toHaveCount(0);
});

test("switching advisors isolates local backups, project links and issued quotations", async ({ page }) => {
  await page.goto("/?view=Proyectos");
  await login(page, first);
  await expect(page.getByText(first.project.name, { exact: true })).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Navegación principal" });
  await nav.getByRole("button", { name: "Cotizaciones" }).click();
  await page.getByRole("button", { name: "Emitidas" }).click();
  await expect(page.getByText(first.quote.folio, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Mi cuenta/ }).click();
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.getByLabel("Correo", { exact: true })).toBeVisible();

  // A pending backup survives refresh, so an unscoped lookup would expose it.
  await page.evaluate(project => {
    const backup = {
      id: project.id, name: "Borrador privado anterior", client: project.client,
      city: project.city, date: project.base_date, updatedAt: project.updated_at,
      revision: project.revision, dirty: true, visits: [],
    };
    localStorage.setItem(`miranda-drafts-v3:${project.owner_id}:other-tab`,
      JSON.stringify({ version: 3, savedAt: Date.now(), projects: [backup] }));
  }, first.project);

  await login(page, second);
  await nav.getByRole("button", { name: /^Proyectos/ }).click();
  await expect(page.getByText(second.project.name, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Nuevo proyecto" })).toBeEnabled();
  await expect(page.getByText(/Casa del río|Borrador privado anterior/)).toHaveCount(0);

  await page.goto(`/?view=Proyectos&project=${first.project.id}&room=${first.visit.id}&step=quote`);
  await expect(page.getByText(/Registro no disponible o sin permiso/)).toBeVisible();
  await expect(page.getByText(/Casa del río|Borrador privado anterior/)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Cotización del proyecto" })).toHaveCount(0);
  await nav.getByRole("button", { name: "Cotizaciones" }).click();
  await page.getByRole("button", { name: "Emitidas" }).click();
  await expect(page.getByText(second.quote.folio, { exact: true })).toBeVisible();
  await expect(page.getByText(first.quote.folio, { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Por preparar" }).click();
  await page.getByRole("button", { name: /Apartamento del parque/ }).click();
  await expect(page).toHaveURL(/step=quote/);
  const studio = page.getByRole("region", { name: "Cotización del proyecto" });
  await studio.getByRole("button", { name: "Calcular vista previa" }).click();
  await expect(studio.getByLabel("Documento de cotización")).toContainText(second.project.name);
  await studio.getByRole("button", { name: "Presentar al cliente" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Emitir cotización" }).click();
  await expect(dialog.getByLabel("Documento de cotización")).toContainText(second.quote.folio);
});

test("advisors can use a published floor and the saved dimensions of their own visit", async ({page})=>{
  await page.goto("/?view=Proyectos");
  await login(page, first);
  await page.getByRole("button", {name:/Casa del río/}).click();
  await page.getByRole("button", {name:"Foto y materiales",exact:true}).click();
  await page.getByRole("button", {name:"Con tarifa publicada"}).click();
  await page.getByRole("button", {name:/^Piso · 6/}).click();
  await page.getByRole("button", {name:"Usar este piso"}).click();
  await expect(page.getByLabel("Cantidad", {exact:true})).toHaveValue("6");
  await expect(page.getByText(/Configuración confirmada en servidor/)).toBeVisible({timeout:10000});
});

test.describe("mobile navigation", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: {width: 375, height: 812} });

  test("advisors have four reachable tabs and a restricted menu", async ({page}, info) => {
    await page.goto("/");
    await login(page,first);
    const nav = page.getByRole("navigation", {name:"Navegación principal"});
    const buttons = nav.getByRole("button");
    const tabs = ["Inicio", "Proyectos", "Catálogo", "Cotizaciones"];
    await expect(buttons).toHaveText(tabs, {useInnerText:true});
    await expect(page.getByText(first.project.name,{exact:true}).first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({path:info.outputPath("home-mobile.png")});
    await page.setViewportSize({width:320,height:690});
    const backups = page.locator('summary[aria-label="Sincronización y respaldos"]');
    await backups.tap();
    await expect(page.getByRole("button",{name:"Exportar copia local"})).toBeInViewport({ratio:1});
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await backups.tap();
    await page.getByRole("button",{name:/Casa del río/}).first().tap();
    const tasks = page.getByRole("group",{name:"Tareas del ambiente"});
    await expect(tasks).toBeVisible();
    await tasks.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    const rows = await tasks.getByRole("button").evaluateAll(items=>items.map(item=>item.getBoundingClientRect().y));
    expect(new Set(rows).size).toBe(1);
    await page.screenshot({path:info.outputPath("room-mobile.png")});
    await tasks.getByRole("button",{name:"Foto y materiales"}).tap();
    await expect(tasks.getByRole("button",{name:"Foto y materiales"})).toHaveAttribute("aria-pressed","true");
    await page.setViewportSize({width:375,height:812});
    for (const tab of [...tabs.slice(1), tabs[0]]) {
      await page.evaluate(() => window.scrollTo(0,document.documentElement.scrollHeight));
      const item = nav.getByRole("button",{name:tab,exact:true});
      await expect(item).toBeInViewport({ratio:1});
      const rect = await item.boundingBox();
      expect(rect!.width).toBeGreaterThanOrEqual(44);
      expect(rect!.height).toBeGreaterThanOrEqual(44);
      await item.tap();
      await expect(item).toHaveAttribute("aria-current","page");
      await expect(page.getByRole("banner").getByText(tab,{exact:true})).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
      if (tab === "Cotizaciones") await page.screenshot({path:info.outputPath("quotes-mobile.png")});
      if (tab === "Proyectos") {
        await expect(page.getByText(first.project.name,{exact:true}).first()).toBeVisible();
        await page.screenshot({path:info.outputPath("projects-mobile.png")});
      }
    }
    await page.goBack();
    await expect(nav.getByRole("button",{name:"Cotizaciones"})).toHaveAttribute("aria-current","page");
    await page.getByRole("button",{name:"Menú",exact:true}).tap();
    const menu = page.getByRole("dialog",{name:"Menú"});
    await expect(menu.getByRole("button",{name:"Ajustes"})).toHaveCount(0);
    await menu.getByRole("button",{name:/Mi cuenta/}).tap();
    await expect(page.getByRole("heading",{name:"Mi cuenta"})).toBeVisible();
    await page.setViewportSize({width:667,height:375});
    await expect(nav).toBeInViewport({ratio:1});
    await page.evaluate(() => window.scrollTo(0,document.documentElement.scrollHeight));
    const end = await page.getByRole("contentinfo").boundingBox();
    expect(end!.y + end!.height).toBeLessThanOrEqual((await nav.boundingBox())!.y+1);
  });
});
