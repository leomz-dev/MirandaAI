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
      iva_minor: "0", total_minor: "150000",
    },
  };
  return { user, project, visit, quote, token: `local-session-${number}` };
}

const first = advisor(1, "Casa del río");
const second = advisor(2, "Apartamento del parque");
// Obra gris con metraje y plano: los ambientes salen de las zonas marcadas.
const third = advisor(3, "Apartamento obra gris");
Object.assign(third.project, {
  project_type: "obra_gris", builder_id: "16000000-0000-4000-8000-000000000001",
  builder_project_id: "17000000-0000-4000-8000-000000000001", builder_unit_id: "18000000-0000-4000-8000-000000000001",
});
Object.assign(third.visit, { name: "Cocina", width: "", length: "", wall_height: "" });
const accounts = [first, second, third];
let roomPosts: { selection: { product_id: string }[]; finishes?: Record<string, unknown> }[] = [];

async function login(page: Page, account: typeof first) {
  await page.getByLabel("Correo", { exact: true }).fill(account.user.email);
  await page.getByLabel("Contraseña", { exact: true }).fill("local-test-only");
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(page.getByRole("navigation", { name: "Navegación principal" })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  roomPosts = [];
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
    // Plano privado: enlace firmado ficticio y una imagen con proporciones reales.
    if (pathname.startsWith("/storage/v1/object/sign/builder-plans/")) {
      if (request.method() === "POST") {
        authenticated(request.headers().authorization);
        return route.fulfill({ json: { signedURL: pathname.replace("/storage/v1", "") + "?token=local" } });
      }
      // La imagen se pide con el token del enlace firmado, sin cabecera de sesión.
      expect(searchParams.get("token")).toBe("local");
      return route.fulfill({ contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1000"><rect width="1200" height="1000" fill="#eee"/></svg>' });
    }
    const { user, project, visit } = authenticated(request.headers().authorization);
    if (pathname === "/auth/v1/user") return route.fulfill({ json: user });
    if (pathname === "/auth/v1/logout") return route.fulfill({ status: 204 });
    if (pathname === "/rest/v1/rpc/current_user_role") {
      return route.fulfill({ contentType: "application/json", body: JSON.stringify("asesor") });
    }
    expect(request.method()).toBe("GET");
    // Listas compartidas del equipo (ficticias): no se filtran por propietario.
    if (pathname === "/rest/v1/builders") return route.fulfill({ json: [
      { id: "16000000-0000-4000-8000-000000000001", name: "Constructora Uno" },
      { id: "16000000-0000-4000-8000-000000000002", name: "Constructora Dos" },
    ] });
    if (pathname === "/rest/v1/builder_projects") return route.fulfill({ json: [
      { id: "17000000-0000-4000-8000-000000000001", builder_id: "16000000-0000-4000-8000-000000000001", name: "Torre Norte", city: "Cali" },
      { id: "17000000-0000-4000-8000-000000000002", builder_id: "16000000-0000-4000-8000-000000000001", name: "Parque Sur", city: null },
    ] });
    if (pathname === "/rest/v1/builder_project_units") return route.fulfill({ json: [
      { id: "18000000-0000-4000-8000-000000000003", builder_project_id: "17000000-0000-4000-8000-000000000002", area_m2: 48, plan_path: null, plan_label: null },
      { id: "18000000-0000-4000-8000-000000000001", builder_project_id: "17000000-0000-4000-8000-000000000001", area_m2: 52, plan_path: "18000000-0000-4000-8000-000000000001.webp", plan_label: "Apartamento tipo 52" },
      { id: "18000000-0000-4000-8000-000000000002", builder_project_id: "17000000-0000-4000-8000-000000000001", area_m2: 56.5, plan_path: null, plan_label: null },
    ] });
    if (pathname === "/rest/v1/builder_plan_zones") {
      expect(searchParams.get("unit_id")).toBe("eq.18000000-0000-4000-8000-000000000001");
      return route.fulfill({ json: [
        { id: "19000000-0000-4000-8000-000000000001", space: "Cocina", label: "Cocina", points: [[0, 0], [0.5, 0], [0.5, 0.5], [0, 0.5]] },
        { id: "19000000-0000-4000-8000-000000000002", space: "Sala", label: "Sala", points: [[0.5, 0], [1, 0], [1, 1], [0.5, 1]] },
      ] });
    }
    // Sin vistas del plano, salvo en la prueba que las usa.
    if (pathname === "/rest/v1/builder_plan_views") return route.fulfill({ json: [] });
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
          category: "Piso", material: "Porcelanato", finish: "Mate", images: [], prices: [], unit: "m2",
          rates: [
            { city: "Barranquilla", unit: "m2", amount_cop: "84000", valid_from: "2027-01-01", valid_until: "2027-12-31", test: true },
            { city: "Cali", unit: "m2", amount_cop: "78100", valid_from: "2027-01-01", valid_until: "2027-12-31", test: true },
          ],
        }],
      } });
    }
    // Avance de los ambientes: sin nada guardado todavía.
    if (pathname === "/api/v1/rooms/progress") return route.fulfill({ json: {} });
    // Piso y paredes compartidos: nada que completar, salvo en las pruebas que lo usan.
    if (pathname === "/api/v1/rooms/sync") return route.fulfill({ json: { rooms: {}, waiting: [] } });
    if (pathname === `/api/v1/drafts/quotation_terms/${project.id}`) {
      return route.fulfill({ json: { record: request.method() === "POST"
        ? { revision: request.postDataJSON().expected_revision + 1, payload: request.postDataJSON().payload } : null } });
    }
    if (pathname === `/api/v1/rooms/${visit.id}/renders`) return route.fulfill({ json: { enabled: false, budget_available: true, items: [] } });
    if (pathname === `/api/v1/rooms/${visit.id}/configuration` ||
        pathname === `/api/v1/drafts/image_plan/${visit.id}`) {
      if (request.method() === "POST" && pathname.includes("/rooms/")) {
        const body = request.postDataJSON();
        const {selection,source_revision,finishes,render_id} = body;
        roomPosts.push(body);
        if (selection.some((line: {product_id: string}) => !line.product_id.includes(":")))
          expect(selection[0]).toMatchObject({product_id:"90000000-0000-4000-8000-000000000001",unit:"m2",quantity:"6"});
        return route.fulfill({json:{record:{revision:roomPosts.length,source_revision,snapshot:{selection,photo_key:null,finishes,render_id}},photo_url:null}});
      }
      return route.fulfill({ json: { record: null, photo_url: null } });
    }
    if (pathname === "/api/v1/quotations/summary") return route.fulfill({ json: { projects: 1, issued: 1, issued_this_month: 0,
      latest: { id: quote.id, folio: quote.folio, issued_at: quote.issued_at, client: project.client, project_name: project.name } } });
    if (pathname === "/api/v1/quotations") {
      expect(searchParams.get("project_id")).toBe(project.id);
      return route.fulfill({ json: [quote] });
    }
    if (pathname === `/api/v1/quotations/${quote.id}`) return route.fulfill({ json: { ...quote,
      project, currency: "COP", minor_unit_scale: 0, discount: null, iva: null, lines: [],
      validity: { from: "2027-01-01", until: "2027-12-31" } } });
    if (pathname === "/api/v1/quotations/preview" || pathname === "/api/v1/quotations/issue") {
      expect(request.postDataJSON().project_id).toBe(project.id);
      const issued = pathname.endsWith("/issue");
      if (issued) expect(request.headers()["idempotency-key"]).toMatch(/^[a-f0-9-]{36}$/);
      return route.fulfill({ json: {
        ...(issued ? {...quote, pdf_status: "archived"} : {}),
        project, currency: "COP", minor_unit_scale: 0, totals: quote.totals,
        discount: null, iva: null, lines: [],
        validity: { from: "2027-01-01", until: "2027-12-31" },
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
  // La ficha muestra el precio de cada ciudad con su vigencia y avisa que es de prueba.
  await expect(page.getByRole("dialog").getByRole("listitem")).toHaveText([/Barranquilla · 01 de ene\.? de 2027 al 31 de dic\.? de 2027\$\s?84\.000 \/ m²/, /Cali.*78\.100 \/ m²/]);
  await expect(page.getByRole("dialog")).toContainText("Precios de prueba, sin validez comercial");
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
  await expect(page.getByText(/Ese proyecto no está disponible para tu cuenta/)).toBeVisible();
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
  // Sin acabados no hay nada que presentar: la pantalla lleva a elegirlos.
  await expect(studio.getByText("Todavía no hay acabados elegidos en ningún ambiente.")).toBeVisible();
  await studio.getByRole("button", { name: "Ir a los ambientes" }).click();
  await expect(page.getByRole("group", { name: "Ambientes del proyecto" })).toBeVisible();
});

const oneFloor = (account: typeof first) => ({ record: { revision: 1, source_revision: 1, snapshot: { photo_key: null, finishes: {},
  selection: [{ product_id: "90000000-0000-4000-8000-000000000001", sku: "PIS-TEST", name: "Piso publicado", target: "Piso", unit: "m2", quantity: "6" }] } },
  photo_url: null, account: account.user.id });

test("issuing asks for confirmation, is offered once per content and never mixes with an older quotation", async ({ page }) => {
  await page.route("**/api/v1/rooms/*/configuration", route => route.fulfill({ json: oneFloor(second) }));
  const quoteLine = { product_id: "90000000-0000-4000-8000-000000000001", sku: "PIS-TEST", name: "Piso publicado", target: "Piso", unit: "m2",
    quantity: "6", unit_amount_minor: "25000", minor_unit_scale: 0, currency: "COP", line_total_minor: "150000", room: "Cocina", room_id: second.visit.id };
  const snapshot = { project: second.project, currency: "COP", minor_unit_scale: 0, totals: second.quote.totals, discount: null, iva: { enabled: false, rate: "19" },
    lines: [quoteLine], validity: { from: "2027-01-01", until: "2027-12-31" } };
  const older = { ...snapshot, id: second.quote.id, folio: second.quote.folio, issued_at: second.quote.issued_at,
    lines: [{ ...quoteLine, name: "Piso anterior", line_total_minor: "90000" }], totals: { ...second.quote.totals, subtotal_minor: "90000", total_minor: "90000" } };
  const issued = { ...snapshot, id: "40000000-0000-4000-8000-000000000099", folio: "MI-2026-099", issued_at: "2026-12-26T13:00:00Z" };
  const list: Record<string, unknown>[] = [older];
  const keys: string[] = [];
  let pdfs = 0;
  await page.route("**/api/v1/quotations?*", route => route.fulfill({ json: list }));
  await page.route("**/api/v1/quotations/*", route => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1);
    if (id === "preview") return route.fulfill({ json: snapshot });
    if (id === "issue") {
      keys.push(route.request().headers()["idempotency-key"]);
      // La primera respuesta se pierde: el segundo intento repite la misma clave y no duplica el número.
      if (keys.length === 1) return route.abort();
      list.unshift(issued);
      return route.fulfill({ json: { ...issued, pdf_status: "archived" } });
    }
    pdfs += 1;
    return route.fulfill({ json: { ...(id === issued.id ? issued : older), pdf_url: `http://127.0.0.1:3100/test-pdf/${id}?token=${pdfs}` } });
  });
  await page.context().route("**/test-pdf/**", route => route.fulfill({ contentType: "text/plain", body: "PDF de prueba" }));
  await page.goto("/?view=Proyectos");
  await login(page, second);
  await page.goto(`/?view=Proyectos&project=${second.project.id}&step=quote`);
  const studio = page.getByRole("region", { name: "Cotización del proyecto" });
  await expect(studio.getByText(/Total:.*150\.000/)).toBeVisible();
  // Una cotización anterior se consulta aparte y lo de hoy sigue intacto.
  await studio.getByRole("button", { name: `Ver la cotización ${older.folio}` }).click();
  const viewing = page.getByRole("region", { name: `Cotización ${older.folio}` });
  await expect(viewing.getByLabel("Documento de cotización")).toContainText("Piso anterior");
  await expect(studio.getByText(/Total:.*150\.000/)).toBeVisible();
  await studio.getByRole("button", { name: "Presentar al cliente" }).click();
  const stage = page.getByRole("dialog");
  await stage.getByRole("button", { name: "Resumen" }).click();
  await expect(stage.getByText(/150\.000/).first()).toBeVisible();
  await expect(stage.getByRole("button", { name: /Emitir/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  // Emitir pide confirmación y se puede cancelar.
  const issue = studio.getByRole("button", { name: "Emitir cotización" });
  await issue.click();
  const confirm = page.getByRole("dialog", { name: "¿Emitir esta cotización?" });
  await expect(confirm).toContainText(/150\.000/);
  await confirm.getByRole("button", { name: "Volver" }).click();
  expect(keys).toHaveLength(0);
  await issue.click();
  await confirm.getByRole("button", { name: "Emitir cotización" }).click();
  await expect(confirm.getByRole("alert")).toContainText("Sin conexión");
  await confirm.getByRole("button", { name: "Emitir cotización" }).click();
  await expect(studio.getByRole("status").filter({ hasText: "MI-2026-099 emitida" })).toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
  // Con los mismos datos ya no se ofrece emitir otra: queda abrir su PDF, con un enlace nuevo en cada toque.
  await expect(issue).toHaveCount(0);
  const pdf = studio.getByRole("listitem").filter({ hasText: "Emitir la cotización oficial" }).getByRole("button", { name: "Abrir PDF oficial" });
  for (let i = 0; i < 2; i++) {
    const popup = page.waitForEvent("popup");
    await pdf.click();
    const tab = await popup;
    await tab.waitForURL(/test-pdf/);
    expect(new URL(tab.url()).searchParams.get("token")).toBe(String(pdfs));
    await tab.close();
  }
});

test("the quotation warns about finishes left on this device and reports every missing price at once", async ({ page }) => {
  await page.route("**/api/v1/rooms/*/configuration", route => route.fulfill({ json: oneFloor(second) }));
  await page.route("**/api/v1/quotations/preview", route => route.fulfill({ status: 422, json: { error: { code: "PRICE_NOT_FOUND", issues: [
    { code: "PRICE_NOT_FOUND", name: "Mueble alto", room_id: second.visit.id, room: "Cocina" },
    { code: "PRICE_NOT_FOUND", name: "Lavaplatos", room_id: second.visit.id, room: "Cocina" },
  ] } } }));
  await page.goto("/?view=Proyectos");
  await login(page, second);
  await page.evaluate(({ user, visit }) => localStorage.setItem(`miranda-room:${user}:${visit}:tab:otra`, "{}"), { user: second.user.id, visit: second.visit.id });
  await page.goto(`/?view=Proyectos&project=${second.project.id}&step=quote`);
  const studio = page.getByRole("region", { name: "Cotización del proyecto" });
  await expect(studio.getByRole("alert")).toContainText("Falta el precio de 2 acabados");
  await expect(studio.getByRole("alert")).toContainText("Cocina · Mueble alto, Lavaplatos: sin precio para la ciudad y la fecha de ejecución.");
  await expect(studio.getByRole("button", { name: "Presentar al cliente" })).toBeDisabled();
  await studio.getByRole("button", { name: "Presentar sin precios" }).click();
  const warning = page.getByRole("dialog", { name: "Antes de presentar" });
  await expect(warning).toContainText("Cocina tiene cambios sin guardar");
  await warning.getByRole("button", { name: "Presentar de todas formas" }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: second.project.client })).toBeVisible();
});

test("the client presentation walks through each room with photos and closes on the total", async ({ page }) => {
  const product = (n: number) => `91000000-0000-4000-8000-00000000000${n}`;
  const selection = [
    { product_id: `${product(1)}:7`, sku: "PIS-01", name: "Porcelanato Roble", target: "Piso", unit: "m2", quantity: "6" },
    { product_id: product(2), sku: "PAR-02", name: "Cerámica Blanca Brillante", target: "Pared", unit: "m2", quantity: "9" },
  ];
  const photo = (color: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="${color}"/>` +
    `<path d="M0 100H400M0 200H400M133 0V300M266 0V300" stroke="#fff" stroke-width="4"/></svg>`;
  await page.route("**/test-photos/**", route => route.fulfill({ contentType: "image/svg+xml",
    body: photo(route.request().url().includes("roble") ? "#a47148" : "#e8ecef") }));
  await page.route("**/api/v1/rooms/*/configuration", route => route.fulfill({ json: {
    record: { revision: 1, source_revision: 1, snapshot: { selection, photo_key: "room.jpg", finishes: { wall: "estucado_liso", ceiling: "drywall_liso" } } },
    photo_url: "/studio/hero.webp",
  } }));
  await page.route("**/api/v1/catalog/products?*", route => {
    const params = new URL(route.request().url()).searchParams;
    const card = (id: string, sku: string, photo: string | null) => ({ id, sku, name: sku, material: "Porcelanato", finish: "Mate",
      dimensions: "60 x 60 cm", review_required: photo === "roble", images: photo ? [{ url: `/test-photos/${photo}.svg`, ambiguous: photo === "dudosa" }] : [] });
    // Como en el servidor: las tarifas publicadas no traen fotos ni filtran por código; el catálogo en revisión sí.
    if (params.get("source") === "published") return route.fulfill({ json: { mode: "published", next_offset: null,
      items: selection.map(l => ({ ...card(l.product_id, l.sku, null), material: "", finish: "", dimensions: "" })) } });
    return route.fulfill({ json: { mode: "staging_review", next_offset: null, items: params.get("q") === "PIS-01"
      ? [card(`${product(9)}:1`, "PIS-01", "otro-producto"), card(selection[0].product_id, "PIS-01", "roble")]
      : [card(`${product(9)}:2`, "PAR-02", "blanca")] } });
  });
  await page.route("**/api/v1/quotations/preview", route => route.fulfill({ json: {
    project: second.project, currency: "COP", minor_unit_scale: 0, discount: { type: "percent", value: "10" }, iva: { enabled: true, rate: "19" },
    lines: selection.map((l, i) => ({ ...l, unit_amount_minor: "50000", minor_unit_scale: 0, currency: "COP", line_total_minor: i ? "450000" : "300000" })),
    validity: { from: "2027-01-01", until: "2027-12-31" }, test_prices: true,
    pending: [{ room_id: second.visit.id, key: "wall", reason: "measures" }, { room_id: second.visit.id, key: "ceiling", reason: "measures" }],
    totals: { subtotal_minor: "750000", discount_minor: "75000", taxable_minor: "675000", iva_minor: "128250", total_minor: "803250" },
  } }));
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto("/?view=Proyectos");
  await login(page, second);
  await page.goto(`/?view=Proyectos&project=${second.project.id}&step=quote`);
  const studio = page.getByRole("region", { name: "Cotización del proyecto" });
  await expect(studio.getByRole("button", { name: /Cocina.*4 acabados/ })).toBeVisible();
  await expect(studio.getByText(/803\.250/)).toBeVisible();
  // PROPOSAL_SHOTS=<carpeta> guarda capturas de cada diapositiva para revisar el diseño.
  const shots = process.env.PROPOSAL_SHOTS;
  const shot = async (name: string) => {
    if (!shots) return;
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${shots}/${name}` });
  };
  if (shots) await studio.screenshot({ path: `${shots}/0-flujo.png` });
  await studio.getByRole("button", { name: "Presentar al cliente" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: second.project.client })).toBeVisible();
  await shot("1-portada.png");
  await dialog.getByRole("button", { name: "Siguiente" }).click();
  // El cliente ve el espacio, no el nombre automático "Ambiente 1".
  await expect(dialog.getByRole("heading", { name: "Cocina" })).toBeVisible();
  await expect(dialog.getByText("Porcelanato Roble")).toBeVisible();
  const finish = (name: string) => dialog.getByRole("listitem").filter({ hasText: name });
  // La foto es la del producto elegido aunque otro repita el código, y se avisa si ilustra varios colores.
  await expect(finish("Porcelanato Roble").locator("img")).toHaveAttribute("src", "/test-photos/roble.svg");
  await expect(finish("Porcelanato Roble")).toContainText("Porcelanato · Mate · 60 x 60 cm. La foto muestra el diseño, no el color");
  await expect(finish("Cerámica Blanca Brillante").locator("img")).toHaveAttribute("src", "/test-photos/blanca.svg");
  await expect(finish("Cerámica Blanca Brillante")).not.toContainText("La foto muestra el diseño");
  await expect(dialog.getByText("Estucado liso")).toBeVisible();
  await expect(dialog.getByText("Valor por confirmar")).toHaveCount(2);
  await expect(dialog.getByText("Drywall liso")).toBeVisible();
  await expect(dialog.getByText(/750\.000/).first()).toBeVisible();
  await shot("2-ambiente.png");
  await page.keyboard.press("ArrowRight");
  await expect(dialog.getByText(/803\.250/)).toBeVisible();
  await expect(dialog.getByText("Descuento especial del 10 %")).toBeVisible();
  await expect(dialog.getByText(/No incluye el estucado de paredes ni el cielo raso: su valor está por confirmar/)).toBeVisible();
  await expect(dialog.getByText(/vigentes del 01 de ene\.? de 2027 al 31 de dic\.? de 2027/)).toBeVisible();
  await expect(dialog.getByText("Precios de prueba, sin validez comercial.")).toBeVisible();
  await shot("3-resumen.png");
  await dialog.getByRole("button", { name: "Siguiente" }).click();
  await expect(dialog.getByRole("heading", { name: "Próximos pasos" })).toBeVisible();
  // Emitir es cosa del asesor: al cliente no se le muestra.
  await expect(dialog.getByRole("button", { name: /Emitir/ })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Siguiente" })).toBeDisabled();
  await shot("4-pasos.png");
  // La foto se amplía y en el celular se sabe en qué parte del recorrido se está.
  await page.setViewportSize({ width: 390, height: 780 });
  await dialog.getByRole("button", { name: "Anterior" }).click();
  await dialog.getByRole("button", { name: "Anterior" }).click();
  await expect(dialog.getByText("2 de 4 · Cocina")).toBeVisible();
  await dialog.getByRole("button", { name: /Porcelanato Roble/ }).click();
  const zoom = page.getByRole("dialog", { name: /Porcelanato Roble/ });
  await expect(zoom.locator("img")).toHaveAttribute("src", "/test-photos/roble.svg");
  await zoom.getByRole("button", { name: "Cerrar la foto" }).click();
  await expect(zoom).toHaveCount(0);
  await dialog.getByRole("button", { name: "Siguiente" }).click();
  await dialog.getByRole("button", { name: "Siguiente" }).click();
  await dialog.getByRole("button", { name: "Terminar la presentación" }).click();
  await expect(dialog).toHaveCount(0);
});

test("the quotation fits its panel and keeps totals together through preview and confirmation", async ({ page }) => {
  const room = oneFloor(second);
  const total = "1122492880";
  await page.route("**/api/v1/rooms/*/configuration", route => route.fulfill({ json: room }));
  await page.route("**/api/v1/quotations/preview", route => route.fulfill({ json: {
    project: second.project, currency: "COP", minor_unit_scale: 0, discount: null, iva: null,
    lines: [{ ...room.record.snapshot.selection[0], room: "Cocina", room_id: second.visit.id, quantity: "1",
      unit_amount_minor: total, minor_unit_scale: 0, currency: "COP", line_total_minor: total }],
    validity: { from: "2027-01-01", until: "2027-12-31" },
    totals: { ...second.quote.totals, subtotal_minor: total, taxable_minor: total, total_minor: total },
  } }));
  await page.goto("/?view=Proyectos");
  await login(page, second);
  await page.goto(`/?view=Proyectos&project=${second.project.id}&step=quote`);
  const studio = page.getByRole("region", { name: "Cotización del proyecto" });
  await studio.getByRole("button", { name: "Ver el documento" }).click();
  await page.evaluate(() => document.fonts.ready);
  const amounts = studio.locator(".quote-flow-value strong, .quote-total dd");
  await expect(amounts).toHaveCount(2);
  for (const width of [320, 375, 768, 1024, 1180, 1440]) {
    await page.setViewportSize({ width, height: 820 });
    const layout = await studio.evaluate(el => {
      const flow = el.querySelector(".quote-flow")!;
      const [setup, delivery] = [...flow.children].map(child => child.getBoundingClientRect());
      return {
        fits: delivery.right <= flow.getBoundingClientRect().right + 1 && el.scrollWidth <= el.clientWidth,
        stacked: delivery.top >= setup.bottom,
      };
    });
    expect.soft(layout, String(width)).toEqual({ fits: true, stacked: width <= 1024 });
    const issueButton = studio.getByRole("button", { name: "Emitir cotización", exact: true });
    await issueButton.click();
    const dialog = page.getByRole("dialog", { name: "¿Emitir esta cotización?" });
    await expect(dialog).toBeVisible();
    await expect(amounts).toHaveText([/1\.122\.492\.880/, /1\.122\.492\.880/, /1\.122\.492\.880/]);
    const fits = await amounts.evaluateAll(nodes => nodes.every(el => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getClientRects().length === 1 && el.scrollWidth <= el.clientWidth;
    }));
    expect.soft(fits, String(width)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(issueButton).toBeFocused();
  }
  await page.emulateMedia({ media: "print" });
  await expect(studio.getByLabel("Documento de cotización")).toBeVisible();
  await expect(studio.getByRole("button", { name: "Presentar al cliente" })).toBeHidden();
});

test("the client reads the whole total and finds the close button on any screen", async ({ page }) => {
  const line = { product_id: "91000000-0000-4000-8000-000000000001:7", sku: "PIS-01", name: "Porcelanato Roble", target: "Piso", unit: "m2", quantity: "6" };
  await page.route("**/api/v1/rooms/*/configuration", route => route.fulfill({ json: {
    record: { revision: 1, source_revision: 1, snapshot: { selection: [line], photo_key: "room.jpg", finishes: {} } }, photo_url: "/studio/hero.webp" } }));
  let total = "22492880";
  await page.route("**/api/v1/quotations/preview", route => route.fulfill({ json: {
    project: second.project, currency: "COP", minor_unit_scale: 0, discount: null, iva: null,
    lines: [{ ...line, unit_amount_minor: total, minor_unit_scale: 0, currency: "COP", line_total_minor: total }],
    validity: { from: "2027-01-01", until: "2027-12-31" }, test_prices: true, pending: [],
    totals: { subtotal_minor: total, discount_minor: "0", taxable_minor: total, iva_minor: "0", total_minor: total },
  } }));
  await page.goto("/?view=Proyectos");
  await login(page, second);
  for (const [value, text] of [["22492880", /22\.492\.880/], ["1122492880", /1\.122\.492\.880/]] as const) {
    total = value;
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.goto(`/?view=Proyectos&project=${second.project.id}&step=quote`);
    await page.getByRole("region", { name: "Cotización del proyecto" }).getByRole("button", { name: "Presentar al cliente" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Siguiente" }).click();
    // Sobre una foto clara, el botón de cerrar necesita su propio fondo oscuro.
    const alpha = await dialog.getByRole("button", { name: "Cerrar presentación" }).evaluate(el => {
      const [r, g, b, a = 1] = getComputedStyle(el).backgroundColor.match(/[\d.]+/g)!.map(Number);
      return Math.max(r, g, b) < 60 ? a : 0;
    });
    expect(alpha).toBeGreaterThanOrEqual(0.7);
    await dialog.getByRole("button", { name: "Siguiente" }).click();
    const amount = dialog.locator(".proposal-total strong");
    await expect(amount).toHaveText(text);
    for (const width of [320, 375, 600, 768, 821, 834, 1024, 1180, 1366, 1920]) {
      await page.setViewportSize({ width, height: 820 });
      const { lines, fits } = await amount.evaluate(el => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return { lines: new Set([...range.getClientRects()].map(r => Math.round(r.top))).size,
          fits: range.getBoundingClientRect().right <= el.getBoundingClientRect().right + 1 };
      });
      expect.soft({ width, value, lines, fits }).toEqual({ width, value, lines: 1, fits: true });
    }
  }
  await page.setViewportSize({ width: 375, height: 812 });
  const place = page.getByRole("dialog").locator(".proposal-place");
  await expect(place).toHaveText("3 de 4 · Resumen");
  expect(await place.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test("advisors can use a published floor and the saved dimensions of their own visit", async ({page})=>{
  await page.goto("/?view=Proyectos");
  await login(page, first);
  await page.getByRole("button", {name:/Casa del río/}).click();
  await page.getByRole("button", {name:"Foto y materiales",exact:true}).click();
  await page.getByRole("button", {name:"Productos publicados"}).click();
  await page.getByRole("button", {name:/^Piso · 6/}).click();
  // Primero el tipo de piso; la referencia publicada sin material queda en «Otros».
  await expect(page.getByRole("button", {name:"Usar este piso"})).toHaveCount(0);
  await page.getByRole("button", {name:/^Otros pisos del catálogo/}).click();
  await page.getByRole("button", {name:"Usar este piso"}).click();
  await page.getByRole("region", { name: /Materiales elegidos/ }).getByRole("button", { name: /Piso publicado/ }).click();
  await expect(page.getByRole("dialog").getByLabel("Cantidad", {exact:true})).toHaveValue("6");
  await page.getByRole("button", { name: "Listo", exact: true }).click();
  await expect(page.getByRole("region", {name:"Acabados de Cocina"}).getByRole("status").filter({hasText:/^Guardado$/})).toBeVisible({timeout:10000});
});

test("each room saves ceiling and floor type on its own and leads to the quotation", async ({page})=>{
  await page.goto("/?view=Proyectos");
  await login(page, first);
  await page.getByRole("button", {name:/Casa del río/}).click();
  await page.getByRole("button", {name:"Foto y materiales",exact:true}).click();
  const room = page.getByRole("region", {name:"Acabados de Cocina"});
  await expect(room.getByRole("heading", {name:"Acabados base Remodelación"})).toBeVisible();
  const ceiling = room.getByRole("group", {name:"Cielo raso"});
  await expect(ceiling.getByRole("button")).toHaveText(["Estuco","Drywall liso","Drywall perimetral","Sin intervención"]);
  await ceiling.getByRole("button", {name:"Drywall perimetral"}).click();
  await room.getByRole("button", {name:/^Piso · 6/}).click();
  const types = room.getByRole("group", {name:"Tipo de piso"});
  await expect(types.getByRole("button", {name:/^Cerámica/})).toBeDisabled();
  await expect(types.getByRole("button", {name:/^Gran formato/})).toBeDisabled();
  await expect(room.getByRole("button", {name:"Usar este piso"})).toHaveCount(0);
  await types.getByRole("button", {name:/^Porcelanato · 1 referencia/}).click();
  await expect(room.locator(".product-footer")).toContainText(/84\.000 \/ m² · precio de prueba/);
  await room.getByRole("button", {name:"Usar este piso"}).click();
  const summary = room.getByRole("region", {name:"Resumen de Cocina"});
  await expect(summary).toContainText("Drywall perimetral · se suma por m² al cotizar");
  await expect(summary).toContainText("Porcelanato");
  await expect(summary).toContainText(/6 m² · \$\s?504\.000 · precio de prueba/);
  // Se guarda solo: no hay que confirmar ni guardar a mano.
  await expect(room.getByRole("button", {name:/Confirmar|Guardar/})).toHaveCount(0);
  await expect(room.getByRole("status").filter({hasText:/^Guardado$/})).toBeVisible({timeout:10000});
  expect(roomPosts.at(-1)?.finishes).toMatchObject({wall:null,ceiling:"drywall_perimetral",tile_height:null,floor_type:"porcelanato"});
  await expect(room.getByText("Listo", {exact:true})).toBeVisible();
  await expect(page.getByRole("group", {name:"Ambientes del proyecto"}).getByRole("button")).toContainText("Listo");
  // Pasar a la cotización no espera al guardado automático.
  const saves = roomPosts.length;
  await ceiling.getByRole("button", {name:"Estuco"}).click();
  await room.getByRole("button", {name:"Ver la cotización"}).click();
  await expect(page.getByRole("button", {name:"Cotización", exact:true})).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => roomPosts.length).toBe(saves + 1);
  expect(roomPosts.at(-1)?.finishes?.ceiling).toBe("estuco");
});

test("new projects keep Remodelación available when there are no builders", async ({ page }) => {
  await page.route("**/rest/v1/builders?*", route => route.fulfill({ json: [] }));
  await page.goto("/?view=Proyectos");
  await login(page, first);
  await page.getByRole("button", { name: /Nuevo proyecto/ }).click();
  const type = page.getByRole("group", { name: "Tipo de proyecto" });
  await expect(type.getByRole("status")).toContainText("cuando se registren constructoras");
  await expect(type.getByRole("button", { name: "Remodelación", pressed: true })).toBeEnabled();
  await expect(type.getByRole("button", { name: "Obra gris" })).toBeDisabled();
});

test("project form keeps input and focuses linked errors on narrow screens", async ({ page }, info) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto("/?view=Proyectos");
  const email = page.getByLabel("Correo", { exact: true });
  await email.fill("correo-incompleto");
  await email.press("Tab");
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await email.fill(first.user.email);
  await expect(email).toHaveAttribute("aria-invalid", "false");
  await page.getByRole("button", { name: "¿Olvidaste tu contraseña?" }).click();
  await expect(email).toHaveValue(first.user.email);
  await page.getByRole("button", { name: "Volver al inicio de sesión" }).click();
  await page.getByRole("button", { name: "Mostrar contraseña" }).click();
  await expect(page.getByLabel("Contraseña", { exact: true })).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Ocultar contraseña" }).click();
  await login(page, first);
  await page.getByRole("button", { name: /Nuevo proyecto/ }).click();
  const dialog = page.getByRole("dialog", { name: "Crear proyecto" });
  const save = dialog.getByRole("button", { name: "Crear proyecto" });
  const type = dialog.getByRole("group", { name: "Tipo de proyecto" });
  const remodel = type.getByRole("button", { name: "Remodelación" });
  const gray = type.getByRole("button", { name: "Obra gris" });
  await expect(gray).toBeEnabled();
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: info.outputPath("project-mobile.png") });
  await expect(save).toBeInViewport({ ratio: 1 });
  await expect(dialog.locator('[aria-invalid="true"]')).toHaveCount(0);
  await dialog.getByLabel("Cliente", { exact: true }).fill("Cliente de prueba");
  await save.click();
  const summary = dialog.getByRole("alert");
  await expect(summary).toBeFocused();
  await summary.getByRole("button", { name: "Nombre del proyecto" }).click();
  const name = dialog.getByLabel("Nombre del proyecto");
  await expect(name).toBeFocused();
  await expect(name).toHaveAccessibleDescription("Escribe el nombre del proyecto.");
  await name.fill("   ");
  await dialog.getByLabel("Ciudad").selectOption("Bogotá");
  await save.click();
  await expect(name).toBeFocused();
  await expect(dialog.getByLabel("Cliente", { exact: true })).toHaveValue("Cliente de prueba");
  await name.fill("Casa del parque");
  await expect(dialog.locator('[aria-invalid="true"]')).toHaveCount(0);
  const selectedType = () => dialog.locator("form").evaluate(form => new FormData(form as HTMLFormElement).get("projectType"));
  await expect(remodel).toHaveAttribute("aria-pressed", "true");
  await expect(gray).toHaveAttribute("aria-pressed", "false");
  expect(await selectedType()).toBe("remodelacion");
  await expect(dialog.getByLabel(/^Constructora/)).toHaveCount(0);
  await remodel.focus();
  await page.keyboard.press("Tab");
  await expect(gray).toBeFocused();
  await page.keyboard.press("Space");
  await expect(remodel).toHaveAttribute("aria-pressed", "false");
  await expect(gray).toHaveAttribute("aria-pressed", "true");
  expect(await selectedType()).toBe("obra_gris");
  const builder = dialog.getByLabel(/^Constructora/);
  const builderProject = dialog.getByLabel(/Proyecto de la constructora/);
  const unit = dialog.getByLabel(/^Metraje/);
  await expect(builderProject).toBeDisabled();
  await expect(unit).toBeDisabled();
  await save.click();
  const missing = dialog.getByRole("alert");
  await expect(missing).toBeFocused();
  await expect(missing.getByRole("button")).toHaveText(["Constructora", "Proyecto de la constructora", "Metraje"]);
  await missing.getByRole("button", { name: "Constructora", exact: true }).click();
  await expect(builder).toBeFocused();
  await expect(builder).toHaveAccessibleDescription("Selecciona la constructora.");
  await builder.selectOption({ label: "Constructora Dos" });
  await expect(builderProject.locator("option")).toHaveText(["Sin proyectos cargados para esta constructora"]);
  await builder.selectOption({ label: "Constructora Uno" });
  await expect(builderProject.locator("option:not([disabled])")).toHaveText(["Torre Norte · Cali", "Parque Sur"]);
  // Un solo metraje: se elige solo; sin plano cargado se avisa.
  await builderProject.selectOption({ label: "Parque Sur" });
  await expect(unit).toHaveValue("18000000-0000-4000-8000-000000000003");
  await expect(dialog.getByText("Este metraje aún no tiene plano oficial cargado.")).toBeVisible();
  // Varios metrajes: hay que elegir uno y aparece su plano.
  await builderProject.selectOption({ label: "Torre Norte · Cali" });
  await expect(unit).toHaveValue("");
  await expect(unit.locator("option:not([disabled])")).toHaveText(["52 m²", "56,5 m² · sin plano"]);
  await unit.selectOption({ label: "52 m²" });
  await gray.click();
  await expect(unit.locator("option:checked")).toHaveText("52 m²");
  const plan = dialog.getByRole("img", { name: "Plano Torre Norte · 52 m²" });
  await plan.scrollIntoViewIfNeeded();
  await expect(plan).toBeVisible();
  await expect(plan).toHaveAttribute("src", /builder-plans\/18000000-0000-4000-8000-000000000001\.webp/);
  await expect(dialog.locator('[aria-invalid="true"]')).toHaveCount(0);
  for (const [width, height] of [[320, 650], [667, 375], [768, 920], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    expect(await dialog.locator(".form-body").evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    const [left, right] = await type.getByRole("button").evaluateAll(buttons =>
      buttons.map(button => button.getBoundingClientRect()));
    expect(left.top).toBe(right.top);
    expect(left.right + 8).toBeLessThanOrEqual(right.left);
    expect(Math.min(left.height, right.height)).toBeGreaterThanOrEqual(44);
    await save.scrollIntoViewIfNeeded();
    await expect(save).toBeInViewport({ ratio: 1 });
  }
  await dialog.locator(".form-body").evaluate(el => el.scrollTo(0, 0));
  await dialog.screenshot({ path: info.outputPath("project-desktop.png") });
  await remodel.click();
  await expect(builder).toHaveCount(0);
  await expect(plan).toHaveCount(0);
  expect(await selectedType()).toBe("remodelacion");
  await dialog.screenshot({ path: info.outputPath("project-remodel.png") });
});

test("room measurements and independent tax and discount validation work on mobile", async ({ page }, info) => {
  await page.route("**/api/v1/rooms/*/configuration", route => route.fulfill({ json: oneFloor(first) }));
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/?view=Proyectos");
  await login(page, first);
  await page.getByRole("button", { name: /Casa del río/ }).click();
  const room = page.getByRole("region", { name: "Medidas de Cocina" });
  await expect(room).toContainText("6 m²");
  await expect(room).toContainText("24 m²");
  await room.screenshot({ path: info.outputPath("measure-mobile.png") });
  await page.getByText("Editar datos del proyecto").click();
  await expect(page.getByLabel("Nombre del proyecto")).toHaveValue(first.project.name);
  await page.getByText("Editar datos del proyecto").click();
  await page.getByRole("button", { name: "Cotización", exact: true }).click();
  const studio = page.getByRole("region", { name: "Cotización del proyecto" });
  await studio.locator("summary", { hasText: "Descuento e IVA" }).click();
  const preview = studio.getByRole("button", { name: "Ver el documento" });
  const outgoing = page.waitForRequest(request => request.url().endsWith("/quotations/preview") && request.postDataJSON().discount?.value === "10.5");
  await studio.getByLabel("Descuento", { exact: true }).selectOption("percent");
  const discount = studio.getByLabel("Valor del descuento (%)");
  await discount.fill("10,5");
  await studio.getByLabel("Incluir IVA").check();
  const rate = studio.getByLabel("Tarifa (%)");
  await rate.fill("101");
  await expect(rate).toHaveAttribute("aria-invalid", "true");
  await expect(discount).toHaveAttribute("aria-invalid", "false");
  await expect(preview).toHaveCount(0);
  await rate.fill("19");
  await discount.fill("100.01");
  await expect(rate).toHaveAttribute("aria-invalid", "false");
  await expect(preview).toHaveCount(0);
  await discount.fill("10,5");
  await expect(preview).toBeEnabled();
  await studio.screenshot({ path: info.outputPath("quote-mobile.png") });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await preview.click();
  await expect(studio.getByLabel("Documento de cotización")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  expect((await outgoing).postDataJSON()).toMatchObject({
    discount: { type: "percent", value: "10.5" },
    iva: { enabled: true, rate: "19" },
  });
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
    const backups = page.locator('summary[aria-label="Copias y sesión"]');
    await backups.tap();
    await expect(page.getByRole("button",{name:"Descargar una copia"})).toBeInViewport({ratio:1});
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

test("a removed advisor cannot resume a project from an open tab", async ({page})=>{
  await page.goto("/?view=Proyectos");
  await login(page,first);
  await page.getByRole("button",{name:/Casa del río/}).click();
  await expect(page.getByRole("heading",{name:"Medidas de Cocina"})).toBeVisible();
  await page.route("**/rest/v1/rpc/current_user_role*", route => route.fulfill({
    contentType:"application/json", body:"null",
  }));
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await expect(page.getByText("Acceso retirado")).toBeVisible();
  await expect(page.getByText(/Casa del río/)).toHaveCount(0);
  await expect(page.getByRole("navigation")).toHaveCount(0);
});

test("obra gris opens the zones of the official plan without per-room measurements", async ({ page }, info) => {
  await page.goto("/?view=Proyectos");
  await login(page, third);
  await page.getByRole("button", { name: /Apartamento obra gris/ }).click();
  const plan = page.getByRole("figure", { name: "Plano Torre Norte · 52 m²" });
  await expect(plan.getByRole("img", { name: "Plano Torre Norte · 52 m²" })).toBeVisible();
  await expect(page.getByText(/ya están en el precio por metraje de 52 m²/)).toBeVisible();
  // Las zonas cubren exactamente la imagen visible, sin márgenes que las corran, en cualquier ancho.
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 800 });
    const [image, layer] = await Promise.all([plan.locator("img").boundingBox(), plan.locator("svg").first().boundingBox()]);
    expect(Math.abs(image!.width / image!.height - 1.2)).toBeLessThan(0.01);
    for (const side of ["x", "y", "width", "height"] as const) expect(Math.abs(image![side] - layer![side])).toBeLessThan(1);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  const areas = plan.getByRole("group", { name: "Áreas del apartamento" });
  await expect(areas.getByRole("button")).toHaveText(["CocinaSin empezar", "SalaSin empezar"]);
  await expect(plan.getByRole("button", { name: /Configurar Sala/ })).toHaveCount(1);
  // Sin medidas por espacio ni botón genérico de "Añadir ambiente".
  await expect(page.getByRole("button", { name: "Medidas y condiciones" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Añadir ambiente" })).toHaveCount(0);
  await plan.getByRole("button", { name: "Configurar Cocina" }).click();
  // La pantalla baja hasta el ambiente elegido, que queda debajo del plano.
  await expect.poll(async () => (await page.locator("#room-workspace").boundingBox())!.y).toBeLessThan(120);
  // Al salir el mouse, la zona con foco no puede tener contorno: en el lienzo 1×1 taparía de negro todo el plano.
  await plan.getByRole("button", { name: "Configurar Sala" }).hover();
  await plan.getByRole("button", { name: "Configurar Cocina" }).focus();
  await expect(plan.getByRole("button", { name: "Configurar Cocina" })).toHaveCSS("outline-style", "none");
  await expect(areas.getByRole("button", { name: "Cocina" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Acabados de Cocina" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: /Acabados base/ })).toBeVisible();
  const finishes = page.getByRole("region", { name: "Acabados de Cocina" });
  await expect(finishes.getByText("Sin empezar")).toBeVisible();
  // El siguiente paso es la otra zona del plano, y lo elegido se cuenta igual en el plano.
  await expect(finishes.getByRole("button", { name: "Seguir con Sala" })).toBeVisible();
  await finishes.getByRole("group", { name: "Cielo raso" }).getByRole("button", { name: "Estuco" }).click();
  await expect(areas.getByRole("button", { name: /Cocina/ })).toContainText("En proceso · Falta: piso, muros", { timeout: 10000 });
  // El asesor no ve el editor de zonas.
  await expect(page.getByRole("button", { name: /zonas del plano/ })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("obra-gris-plan.png") });
  // Sin precio cargado para el metraje, el servidor lo explica y la propuesta se puede presentar sin valores.
  await page.route("**/api/v1/quotations/preview", route => route.fulfill({ status: 422, json: { error: { code: "AREA_PRICE_PENDING" } } }));
  await page.route("**/api/v1/rooms/*/configuration", route => route.fulfill({ json: { record: { revision: 2, source_revision: 1,
    snapshot: { selection: [], photo_key: null, finishes: { ceiling: "estuco" } } }, photo_url: null } }));
  await page.getByRole("button", { name: "Cotización", exact: true }).click();
  const studio = page.getByRole("region", { name: "Cotización del proyecto" });
  await expect(studio.getByRole("status").filter({ hasText: "Falta cargar el precio cerrado por metraje" })).toBeVisible();
  await expect(studio.getByRole("button", { name: "Presentar al cliente" })).toBeDisabled();
  await studio.getByRole("button", { name: "Presentar sin precios" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: third.project.client })).toBeVisible();
  await expect(dialog.getByText("52 m²")).toBeVisible();
  await dialog.getByRole("button", { name: "Resumen" }).click();
  await expect(dialog.getByText("Precio cerrado por metraje")).toBeVisible();
  await expect(dialog.getByText(/\$/)).toHaveCount(0);
});

test("obra gris closes the proposal with one price per work and the products of each room", async ({ page }, info) => {
  const base = { unit: "unit", quantity: "1", minor_unit_scale: 0, currency: "COP", sku: "" };
  const work = (finish: string, name: string, amount: string) => ({ ...base, product_id: `area:${finish}`, name, kind: "area",
    target: "Todo el apartamento", detail: "52 m²", unit_amount_minor: amount, line_total_minor: amount });
  const tap = { product_id: "90000000-0000-4000-8000-000000000001:58", sku: "LAV-001", name: "Lavaplatos", target: "Grifería", unit: "unit", quantity: "1" };
  await page.route("**/api/v1/rooms/*/configuration", route => route.fulfill({ json: {
    record: { revision: 1, source_revision: 1, snapshot: { selection: [tap], photo_key: null, finishes: { wall: "estucado_liso" } } }, photo_url: null } }));
  await page.route("**/api/v1/quotations/preview", route => route.fulfill({ json: {
    project: third.project, currency: "COP", minor_unit_scale: 0, discount: null, iva: null, test_prices: true,
    validity: { from: "2027-01-01", until: "2027-12-31" },
    lines: [work("muros:estucado_liso", "Muros con estucado liso", "3990000"), work("pintura:general", "Pintura de muros", "2000000"),
      { ...base, ...tap, room_id: third.visit.id, room: "Cocina", unit_amount_minor: "690000", line_total_minor: "690000" }],
    totals: { subtotal_minor: "6680000", discount_minor: "0", taxable_minor: "6680000", iva_minor: "0", total_minor: "6680000" },
  } }));
  await page.goto("/?view=Proyectos");
  await login(page, third);
  await page.getByRole("button", { name: /Apartamento obra gris/ }).click();
  await page.getByRole("button", { name: "Cotización", exact: true }).click();
  const studio = page.getByRole("region", { name: "Cotización del proyecto" });
  await studio.getByRole("button", { name: "Ver el documento" }).click();
  const paper = studio.getByLabel("Documento de cotización");
  await expect(paper).toContainText("Precios de prueba, sin validez comercial.");
  await expect(paper.getByRole("region", { name: "Incluido en el precio por metraje" }).getByRole("row", { name: /Muros con estucado liso/ })).toContainText(/52 m².*Precio cerrado.*3\.990\.000/);
  await expect(paper.getByRole("region", { name: "Cocina" }).getByRole("row", { name: /LAV-001/ })).toContainText(/Grifería.*1 unidad.*690\.000/i);
  await expect(paper).toContainText(/vigentes del 01 de ene\.? de 2027 al 31 de dic\.? de 2027/);
  // A todo costo: sin descuento ni IVA, el documento solo tiene el total.
  await expect(paper.getByRole("region", { name: "Totales" })).toHaveText(/^Total\$\s6\.680\.000No incluye IVA\.$/);
  await studio.screenshot({ path: info.outputPath("obra-gris-documento.png") });
  await studio.getByRole("button", { name: "Presentar al cliente" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Cocina" }).click();
  await expect(dialog.getByRole("heading", { name: "Se cotiza aparte" })).toBeVisible();
  await expect(dialog.getByText("Valor por confirmar")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Resumen" }).click();
  await expect(dialog.getByRole("listitem").filter({ hasText: "Pintura de muros" })).toContainText(/2\.000\.000/);
  await expect(dialog.getByRole("listitem").filter({ hasText: /^Cocina/ }).filter({ hasText: "$" })).toContainText(/690\.000/);
  await expect(dialog.getByText(/6\.680\.000/)).toBeVisible();
  await expect(dialog.getByText(/transporte/i)).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("obra-gris-resumen.png") });
});

test("obra gris asks the quantity of products billed apart from the closed price", async ({ page }) => {
  const id = (row: number) => `90000000-0000-4000-8000-000000000001:${row}`;
  const rate = (unit: string, amount_cop: string) => ({ unit, rates: [{ city: third.project.city, unit, amount_cop, valid_from: "2027-01-01", valid_until: "2027-12-31", test: true }] });
  const product = { material: "", finish: "", images: [], prices: [] };
  const views: (string | null)[] = [];
  await page.route("**/api/v1/catalog/products?*", route => {
    const params = new URL(route.request().url()).searchParams;
    views.push(params.get("view"));
    return route.fulfill({ json: params.get("source") === "published" ? { mode: "published", next_offset: null, items: [] } :
      { mode: "staging_review", next_offset: null, total: 3, items: [
        { ...product, id: id(2), sku: "PIS-1", name: "Piso claro", category: "Piso", material: "Porcelanato", ...rate("m2", "84000") },
        { ...product, id: id(3), sku: "ILU-1", name: "Panel LED", category: "Iluminación", ...rate("unit", "79900") },
        { ...product, id: id(4), sku: "MES-1", name: "Mesón gris", category: "Mesón / Encimera", ...rate("m2", "350000") },
      ] } });
  });
  await page.goto("/?view=Proyectos");
  await login(page, third);
  await page.getByRole("button", { name: /Apartamento obra gris/ }).click();
  await page.getByRole("figure", { name: /Plano Torre Norte/ }).getByRole("button", { name: "Configurar Cocina" }).click();
  const room = page.getByRole("region", { name: "Acabados de Cocina" });
  const summary = room.getByRole("region", { name: "Resumen de Cocina" });
  const kinds = room.getByRole("group", { name: "Categoría de materiales" });
  const selected = room.getByRole("region", { name: /Materiales elegidos/ });
  const detail = page.getByRole("dialog");
  const quantity = detail.getByRole("textbox", { name: "Cantidad" });
  // El piso va dentro del precio por metraje: no pide cantidad.
  await kinds.getByRole("button", { name: /^Piso/ }).click();
  await room.getByRole("button", { name: /^Porcelanato/ }).click();
  await room.getByRole("button", { name: "Usar este piso" }).click();
  await selected.getByRole("button", { name: /Piso claro/ }).click();
  await expect(quantity).toHaveCount(0);
  await expect(detail).toContainText("Incluido en el precio por metraje");
  await detail.getByRole("button", { name: "Listo" }).click();
  await expect(summary.getByRole("listitem").filter({ hasText: "Piso claro" })).toContainText("Incluido en el precio por metraje");
  // Una luminaria se cobra aparte, por las unidades que hagan falta.
  await kinds.getByRole("button", { name: "Iluminación" }).click();
  await room.getByRole("button", { name: "Elegir referencia" }).click();
  await selected.getByRole("button", { name: /Panel LED/ }).click();
  await quantity.fill("6");
  await detail.getByRole("button", { name: "Listo" }).click();
  await expect(summary.getByRole("listitem").filter({ hasText: "Panel LED" })).toContainText(/6 ud\. · \$\s?479\.400 · precio de prueba/);
  // Un mesón por m² conserva su unidad y pide el área.
  await kinds.getByRole("button", { name: /Mesón/ }).click();
  await room.getByRole("button", { name: "Elegir referencia" }).click();
  await quantity.fill("2,5");
  await expect(quantity).toHaveValue("2,5");
  await detail.getByRole("button", { name: "Listo" }).click();
  await expect(summary.getByRole("listitem").filter({ hasText: "Mesón gris" })).toContainText(/2,5 m² · \$\s?875\.000/);
  await expect.poll(() => roomPosts.at(-1)?.selection, { timeout: 10000 }).toMatchObject([
    { product_id: id(2), unit: "unit", quantity: "1" }, { product_id: id(3), unit: "unit", quantity: "6" }, { product_id: id(4), unit: "m2", quantity: "2.5" }]);
  // Al cambiar de catálogo se conservan los precios ya consultados.
  await room.getByRole("button", { name: "Productos publicados" }).click();
  await expect(summary.getByRole("listitem").filter({ hasText: "Panel LED" })).toContainText(/479\.400/);
  // El ambiente nunca pide las ediciones privadas del administrador.
  expect(new Set(views)).toEqual(new Set(["room"]));
});

test("a published countertop saved without its area can be corrected after reopening the room", async ({ page }) => {
  const mode = { next_offset: null, items: [] as unknown[] };
  const counter = { product_id: "90000000-0000-4000-8000-000000000009", sku: "COC-001", name: "Mesón de cuarzo", target: "Pared del fondo", unit: "unit", quantity: "1" };
  await page.route("**/api/v1/catalog/products?*", route => route.fulfill({ json: new URL(route.request().url()).searchParams.get("source") === "published"
    ? { ...mode, mode: "published", items: [{ id: counter.product_id, sku: counter.sku, name: counter.name, category: "Cocinas", unit: "m2", images: [],
        prices: [{ city: "Barranquilla", unit: "m2", amount_cop: "1290000", valid_from: "2026-01-01", valid_until: "2027-12-31", test: true }] }] }
    : { ...mode, mode: "staging_review", total: 0 } }));
  await page.route("**/api/v1/rooms/*/configuration", route => route.request().method() === "GET" ? route.fulfill({ json: {
    record: { revision: 1, source_revision: 1, snapshot: { selection: [counter], photo_key: null, finishes: {} } }, photo_url: null } }) : route.fallback());
  await page.goto("/?view=Proyectos");
  await login(page, third);
  await page.getByRole("button", { name: /Apartamento obra gris/ }).click();
  await page.getByRole("figure", { name: /Plano Torre Norte/ }).getByRole("button", { name: "Configurar Cocina" }).click();
  const room = page.getByRole("region", { name: "Acabados de Cocina" });
  const line = room.getByRole("region", { name: "Resumen de Cocina" }).getByRole("listitem").filter({ hasText: "Mesón de cuarzo" });
  // Aunque la zona diga «Pared», un mesón se cobra aparte: pide corregir la unidad y luego el área.
  await expect(line).toContainText("Revisa la unidad: su precio está en otra");
  await room.getByRole("region", { name: /Materiales elegidos/ }).getByRole("button", { name: /Mesón de cuarzo/ }).click();
  const detail = page.getByRole("dialog", { name: "Mesón de cuarzo" });
  await detail.getByRole("combobox", { name: "Unidad" }).selectOption("m2");
  await detail.getByRole("textbox", { name: "Cantidad" }).fill("2");
  await detail.getByRole("button", { name: "Listo" }).click();
  await expect(line).toContainText(/2 m² · \$\s?2\.580\.000 · precio de prueba/);
});

test("a finish chosen after opening the quotation updates its rooms and its prices", async ({ page }) => {
  type Snapshot = { selection: unknown[]; finishes?: Record<string, unknown> };
  let record: { revision: number; source_revision: number; snapshot: Snapshot } = { revision: 1, source_revision: 1,
    snapshot: { selection: [{ product_id: "90000000-0000-4000-8000-000000000001", sku: "PIS-TEST", name: "Piso publicado", target: "Piso", unit: "m2", quantity: "6" }], finishes: {} } };
  let previews = 0;
  let release = () => {};
  let hold = false;
  await page.route("**/api/v1/rooms/*/configuration", async route => {
    if (route.request().method() === "POST") {
      const { selection, finishes, source_revision } = route.request().postDataJSON();
      if (hold) await new Promise<void>(resolve => { release = resolve; });
      record = { revision: record.revision + 1, source_revision, snapshot: { selection, finishes } };
    }
    return route.fulfill({ json: { record, photo_url: null } });
  });
  await page.route("**/api/v1/quotations/preview", route => { previews += 1; return route.fallback(); });
  await page.goto("/?view=Proyectos");
  await login(page, first);
  await page.getByRole("button", { name: /Casa del río/ }).click();
  const quote = page.getByRole("button", { name: "Cotización", exact: true });
  const studio = page.getByRole("region", { name: "Cotización del proyecto" });
  const dialog = page.getByRole("dialog");
  await quote.click();
  await expect(studio.getByRole("button", { name: /Cocina.*1 acabado/ })).toBeVisible();
  await expect.poll(() => previews).toBe(1);
  await studio.getByRole("button", { name: "Presentar al cliente" }).click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(previews).toBe(1);
  // El guardado termina cuando la cotización ya está abierta otra vez.
  hold = true;
  await studio.getByRole("button", { name: /Cocina/ }).click();
  await page.getByRole("button", { name: "Foto y materiales", exact: true }).click();
  const stucco = page.getByRole("group", { name: "Paredes", exact: true }).getByRole("button", { name: "Estucado liso" });
  const saving = page.waitForRequest(r => r.method() === "POST" && r.url().endsWith("/configuration"));
  await stucco.click();
  await saving;
  await quote.click();
  release();
  await expect(studio.getByRole("button", { name: /Cocina.*2 acabados/ })).toBeVisible();
  // El importe anterior ya no vale: se calcula de nuevo antes de mostrarlo.
  await studio.getByRole("button", { name: "Presentar al cliente" }).click();
  await expect(dialog).toBeVisible();
  expect(previews).toBeGreaterThan(1);
});

test("walls offer smooth stucco alone or next to a tile", async ({ page }, info) => {
  await page.route("**/api/v1/catalog/products?*", route => new URL(route.request().url()).searchParams.get("source") === "published"
    ? route.fallback() : route.fulfill({ json: { mode: "staging_review", next_offset: null, total: 12,
      // Una lista más alta que la pantalla, como la del catálogo real.
      items: Array.from({ length: 12 }, (_, i) => ({ id: `90000000-0000-4000-8000-000000000001:${i + 3}`,
        sku: `PAR-${i}`, name: i ? `Muestra ${i}` : "Enchape gris", category: "Pared", material: "Ceramica", finish: "Mate", images: [], prices: [] })) } }));
  await page.goto("/?view=Proyectos");
  await login(page, first);
  await page.getByRole("button", { name: /Casa del río/ }).click();
  await page.getByRole("button", { name: "Foto y materiales", exact: true }).click();
  const room = page.getByRole("region", { name: "Acabados de Cocina" });
  const walls = room.getByRole("group", { name: "Paredes", exact: true });
  const summary = room.getByRole("region", { name: "Resumen de Cocina" });
  const stucco = walls.getByRole("button", { name: "Estucado liso" });
  await expect(stucco).toHaveAttribute("aria-pressed", "false");
  await expect(summary).toContainText("Sin elegir, son opcionales");
  await stucco.click();
  await expect(stucco).toHaveAttribute("aria-pressed", "true");
  await expect(walls.getByText(/Se aplica a los cuatro muros · [\d.,]+ m² brutos/)).toBeVisible();
  await expect(summary).toContainText("Estucado liso · se suma por m² al cotizar");
  await expect.poll(() => roomPosts.at(-1)?.finishes?.wall, { timeout: 10000 }).toBe("estucado_liso");
  // Un enchape parcial le quita superficie al estucado; si cubre los cuatro muros, se avisa.
  // En el celular la lista queda fuera de la pantalla antes de abrirla.
  await page.setViewportSize({ width: 390, height: 700 });
  await walls.getByRole("button", { name: "Elegir enchape" }).click();
  const picker = room.locator("#material-picker");
  // La lista se abre desde su comienzo, justo debajo de la barra superior.
  await expect(picker).toBeFocused();
  await expect.poll(async () => (await picker.boundingBox())!.y).toBeLessThan(160);
  expect((await picker.boundingBox())!.y).toBeGreaterThanOrEqual(0);
  await expect(picker.getByRole("button", { name: "Estucado liso" })).toHaveAttribute("aria-pressed", "true");
  await picker.getByLabel(/^Cobertura/).selectOption("Parte");
  await picker.getByLabel(/^Área a revestir/).fill("10");
  await picker.getByRole("button", { name: "Usar este enchape" }).first().click();
  await expect(walls.getByText("Enchape: Enchape gris, Mate", { exact: true })).toBeVisible();
  await expect(walls.getByText(/^Se aplica a los muros sin enchape · 14 m² brutos.*Se suma por m² al cotizar\.$/)).toBeVisible();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await room.screenshot({ path: info.outputPath(`walls-${width}.png`) });
  }
  // "Cambiar enchape" sustituye la referencia en lugar de añadir otra.
  await walls.getByRole("button", { name: "Cambiar enchape" }).click();
  await expect(picker.getByText("Sustituir · Enchape gris, Mate")).toBeVisible();
  await picker.getByRole("button", { name: "Cancelar" }).click();
  await room.getByRole("region", { name: /Materiales elegidos/ }).getByRole("button", { name: /Enchape gris/ }).click();
  await page.getByRole("dialog").getByRole("textbox", { name: "Cantidad" }).fill("24");
  await page.getByRole("dialog").getByRole("button", { name: "Listo" }).click();
  await expect(walls.getByText(/ya cubre los cuatro muros/)).toBeVisible();
  await expect(stucco).toHaveAttribute("aria-pressed", "true");
  // El render y la propuesta al cliente reciben la misma elección.
  await page.getByRole("button", { name: "Render con IA", exact: true }).click();
  await expect(page.getByRole("region", { name: "Render con IA" }).getByRole("listitem").filter({ hasText: "Estucado liso" })).toBeVisible();
  await page.getByRole("button", { name: "Foto y materiales", exact: true }).click();
  await stucco.click();
  await expect(summary).not.toContainText("Estucado liso");
  await expect.poll(() => roomPosts.at(-1)?.finishes?.wall, { timeout: 10000 }).toBe(null);
});

test("the advisor turns a photo of the space into a render with the chosen products", async ({ page }, info) => {
  const room = first.visit.id;
  const photoKey = `${first.user.id}/${room}/94000000-0000-4000-8000-000000000001.jpg`;
  const request = { products: ["Piso: Porcelanato gris"], ceiling: "drywall_liso", instructions: "", photo_url: "/mock-before.svg", created_at: "2026-12-25T10:00:00Z" };
  const items: Record<string, unknown>[] = [];
  const posts: { key: string; body: Record<string, unknown> }[] = [];
  let enabled = false;
  let signed = 0;
  let down = true;
  await page.route("**/mock-*.svg*", route => route.fulfill({ contentType: "image/svg+xml",
    body: `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><rect width="1200" height="900" fill="${route.request().url().includes("after") ? "#b9c7a8" : "#c9c4bd"}"/></svg>` }));
  await page.route(`**/api/v1/rooms/${room}/configuration`, route => route.fulfill({ json: {
    record: { revision: 4, source_revision: 1, snapshot: { photo_key: photoKey, finishes: { ceiling: "drywall_liso" },
      selection: [{ product_id: "90000000-0000-4000-8000-000000000001:2", name: "Porcelanato gris", target: "Piso", unit: "m2", quantity: "6" }] } },
    photo_url: "/mock-before.svg",
  } }));
  await page.route(`**/api/v1/rooms/${room}/renders`, async route => {
    if (route.request().method() === "POST") {
      posts.push({ key: route.request().headers()["idempotency-key"], body: route.request().postDataJSON() });
      // La primera respuesta se pierde: el segundo intento debe repetir la misma clave.
      if (posts.length === 1) return route.abort();
      items.unshift({ ...request, id: "r1", status: "processing", error: null, url: null });
      return route.fulfill({ status: 202, json: { id: "r1", status: "processing" } });
    }
    if (down) return route.abort();
    // Como el servidor real: cada consulta firma enlaces distintos.
    signed += 1;
    return route.fulfill({ json: { enabled, budget_available: true,
      items: items.map(i => ({ ...i, url: i.url && `${i.url}${signed}`, photo_url: `${i.photo_url}?token=${signed}` })) } });
  });
  await page.goto("/?view=Proyectos");
  await login(page, first);
  await page.getByRole("button", { name: /Casa del río/ }).click();
  await page.getByRole("button", { name: "Render con IA", exact: true }).click();
  const studio = page.getByRole("region", { name: "Render con IA" });
  const generate = studio.getByRole("button", { name: "Generar render" });
  await expect(studio.getByText(/^Sin conexión/).first()).toBeVisible();
  down = false;
  await expect(studio.getByText(/aún no está activada/)).toBeVisible({ timeout: 12000 });
  await expect(generate).toBeDisabled();
  enabled = true;
  await page.getByRole("button", { name: "Foto y materiales", exact: true }).click();
  await page.getByRole("button", { name: "Render con IA", exact: true }).click();
  await expect(studio.getByRole("radio", { name: "Usar Foto del ambiente" })).toBeChecked();
  await expect(studio.getByRole("listitem").filter({ hasText: "Porcelanato gris" })).toBeVisible();
  await expect(studio.getByText(/se envían a OpenAI/)).toBeVisible();
  await expect(studio.getByText(/Gasto en renders/)).toHaveCount(0);
  await generate.click();
  await expect(studio.getByText(/Se perdió la conexión/)).toBeVisible();
  await generate.click();
  await expect(studio.getByText(/Suele tardar uno o dos minutos/)).toBeVisible();
  expect(posts).toHaveLength(2);
  expect(posts[1].key).toBe(posts[0].key);
  expect(posts[1].body).toEqual({ photo_key: photoKey, configuration_revision: 4, instructions: "" });
  await expect(studio.getByRole("button", { name: "Generando…" })).toBeDisabled();
  // Consultar el avance no vuelve a descargar la foto original.
  const original = await studio.getByRole("img", { name: "Foto original del espacio" }).getAttribute("src");
  const polled = signed;
  await expect.poll(() => signed, { timeout: 12000 }).toBeGreaterThan(polled);
  await expect(studio.getByRole("img", { name: "Foto original del espacio" })).toHaveAttribute("src", original!);
  items[0] = { ...items[0], status: "succeeded", url: "/mock-after.svg?token=x" };
  await expect(studio.getByRole("img", { name: /Render con Piso: Porcelanato gris/ })).toBeVisible({ timeout: 8000 });
  await expect(studio.getByRole("link", { name: "Descargar render" })).toHaveAttribute("href", /download=render\.jpg/);
  items.unshift({ ...request, id: "r2", status: "failed", error: "RENDER_NO_CREDIT", url: null });
  await page.getByRole("button", { name: "Foto y materiales", exact: true }).click();
  await page.getByRole("button", { name: "Render con IA", exact: true }).click();
  await expect(studio.getByText(/no tiene saldo disponible/)).toBeVisible();
  // La respuesta se pierde pero el render sí se creó: el siguiente clic pide uno nuevo.
  await page.route(`**/api/v1/rooms/${room}/renders`, route => {
    if (route.request().method() !== "POST") return route.fallback();
    posts.push({ key: route.request().headers()["idempotency-key"], body: route.request().postDataJSON() });
    items.unshift({ ...request, id: `r${posts.length}`, status: "failed", error: "RENDER_PROVIDER_BUSY", url: null });
    return route.abort();
  });
  for (const count of [3, 4]) {
    await generate.click();
    await expect(studio.getByText(/OpenAI está ocupado/)).toHaveCount(count - 2);
    await expect(generate).toBeEnabled();
  }
  expect(posts[3].key).not.toBe(posts[2].key);
  await expect(studio.getByText(/Se perdió la conexión/)).toHaveCount(0);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await studio.screenshot({ path: info.outputPath(`render-${width}.png`) });
  }
});

test("an obra gris room gets its render from a view of the floor plan, without a photo", async ({ page }, info) => {
  const room = third.visit.id;
  const unit = "18000000-0000-4000-8000-000000000001";
  const view = (n: number, zone_label: string, shows: string[]) =>
    ({ id: `98000000-0000-4000-8000-00000000000${n}`, zone_label, plan_path: `${unit}.webp`, storage_key: `${unit}/98000000-0000-4000-8000-00000000000${n}.jpg`, shows });
  const posts: Record<string, unknown>[] = [];
  const items: Record<string, unknown>[] = [];
  let failing = true;
  await page.route("**/rest/v1/builder_plan_views*", route => {
    const query = new URL(route.request().url()).searchParams;
    expect(query.get("unit_id")).toBe("eq." + unit);
    return failing ? route.abort() : route.fulfill({ json: [view(1, "Cocina", ["ventana"]), view(2, "Cocina", ["meson", "ventana"]), view(3, "Sala", ["ventana"]),
      // De un plano anterior: no se ofrece.
      { ...view(4, "Cocina", ["meson"]), plan_path: "18000000-0000-4000-8000-000000000009.webp" }] });
  });
  await page.route("**/storage/v1/object/sign/builder-views", route => route.fulfill({ json:
    (route.request().postDataJSON().paths as string[]).map(path => ({ path, error: null, signedURL: `/object/sign/builder-views/${path}?token=local` })) }));
  await page.route("**/storage/v1/object/sign/builder-views/**", route => route.fulfill({ contentType: "image/svg+xml",
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="1536" height="1024"><rect width="1536" height="1024" fill="#b9b6ae"/><rect y="700" width="1536" height="324" fill="#98958e"/></svg>' }));
  await page.route(`**/api/v1/rooms/${room}/configuration`, route => route.fulfill({ json: { photo_url: null,
    record: { revision: 4, source_revision: 1, snapshot: { photo_key: null,
      selection: [{ product_id: "90000000-0000-4000-8000-000000000001:9", name: "Mueble bajo roble", target: "Muebles", unit: "unit", quantity: "2" }] } } } }));
  await page.route(`**/api/v1/rooms/${room}/renders`, route => {
    if (route.request().method() === "POST") {
      posts.push(route.request().postDataJSON());
      items.unshift({ id: "r1", status: "processing", error: null, url: null, from_plan: true, photo_url: "/studio/hero.webp?token=1",
        products: ["Muebles: Mueble bajo roble"], ceiling: null, instructions: "", created_at: "2026-12-27T10:00:00Z" });
      return route.fulfill({ status: 202, json: { id: "r1", status: "processing" } });
    }
    return route.fulfill({ json: { enabled: true, budget_available: true, items } });
  });
  await page.goto("/?view=Proyectos");
  await login(page, third);
  await page.getByRole("button", { name: /Apartamento obra gris/ }).click();
  await page.getByRole("button", { name: "Render con IA", exact: true }).click();
  const studio = page.getByRole("region", { name: "Render con IA" });
  await expect(studio.getByText("No se pudieron cargar las vistas del plano.")).toBeVisible({ timeout: 15000 });
  await expect(studio.getByText("Sube una foto del espacio para empezar.")).toBeVisible();
  failing = false;
  await studio.getByRole("button", { name: "Reintentar" }).click();
  // Solo las vistas de este ambiente, y propuesta la que muestra lo elegido.
  const views = studio.getByRole("radiogroup", { name: "Punto de vista del plano" }).getByRole("radio");
  await expect(views).toHaveCount(2);
  await expect(studio.getByRole("radio", { name: "Usar Vista 2: mesón y ventana" })).toBeChecked();
  await expect(studio.getByText(/La vista del plano y las imágenes de los productos se envían a OpenAI/)).toBeVisible();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await studio.screenshot({ path: info.outputPath(`vistas-${width}.png`) });
  }
  await studio.getByRole("radio", { name: "Usar Vista 1: ventana" }).check();
  await studio.getByRole("button", { name: "Generar render" }).click();
  await expect(studio.getByText(/Suele tardar uno o dos minutos/)).toBeVisible();
  expect(posts).toEqual([{ view_id: view(1, "", []).id, configuration_revision: 4, instructions: "" }]);
  await expect(studio.getByRole("img", { name: "Vista del plano en obra gris" })).toBeVisible();
  await expect(studio.getByText("Obra gris, según el plano", { exact: true })).toBeVisible();
});

test("changing a finish replaces it, models group their finishes and one product can go on floor and walls", async ({ page }, info) => {
  const id = (row: number) => `90000000-0000-4000-8000-000000000001:${row}`;
  const rates = (unit: string, amount_cop: string) => [{ city: first.project.city, unit, amount_cop, valid_from: "2027-01-01", valid_until: "2027-12-31", test: true }];
  const item = (row: number, name: string, category: string, unit: string, amount: string, more = {}) =>
    ({ id: id(row), sku: `REF-${row}`, name, category, material: "", finish: "", images: [], prices: [], unit, rates: rates(unit, amount), ...more });
  await page.route("**/rest/v1/project_visits*", route => route.fulfill({ json: [{ ...first.visit, space: "Sala" }] }));
  await page.route("**/api/v1/catalog/products?*", route => route.fulfill({ json: { mode: "staging_review", next_offset: null, total: 5, items: [
    item(21, "Piedra clara", "Piso y Pared", "m2", "90000", { material: "Porcelanato" }),
    item(22, "Roble natural", "Piso", "m2", "84000", { material: "Porcelanato" }),
    item(31, "Mueble alto", "Mueble Alto / Bajo", "unit", "700000", { finish: "ambar" }),
    item(32, "Mueble alto ", "Mueble Alto / Bajo", "unit", "750000", { finish: "cartagena " }),
    item(33, "Mueble alto", "Mueble Alto / Bajo", "unit", "710000", { finish: "niebla" }),
  ] } }));
  await page.goto("/?view=Proyectos");
  await login(page, first);
  await page.getByRole("button", { name: /Casa del río/ }).click();
  await page.getByRole("button", { name: "Foto y materiales", exact: true }).click();
  const room = page.getByRole("region", { name: "Acabados de Sala" });
  const summary = room.getByRole("region", { name: "Resumen de Sala" });
  const picker = room.locator("#material-picker");
  const card = (name: string) => picker.getByRole("article").filter({ hasText: name });
  await room.getByRole("button", { name: "Elegir piso" }).click();
  await picker.getByRole("button", { name: /^Porcelanato/ }).click();
  await card("Roble natural").getByRole("button", { name: "Usar este piso" }).click();
  await expect(summary.getByRole("listitem")).toHaveText([/Piso · Roble natural · 6 m²/]);
  // «Cambiar» sustituye; añadir otro es un botón distinto.
  await room.getByRole("button", { name: "Cambiar piso" }).click();
  await expect(picker.getByText("Sustituir · Roble natural")).toBeVisible();
  await card("Piedra clara").getByRole("button", { name: "Elegir esta referencia" }).click();
  await expect(summary.getByRole("listitem")).toHaveText([/Piso · Piedra clara · 6 m²/]);
  await expect(room.getByRole("button", { name: "Añadir otro elemento de piso" })).toBeVisible();
  // El mismo producto sirve para el piso y para los muros.
  await room.getByRole("button", { name: "Elegir enchape" }).click();
  await card("Piedra clara").getByRole("button", { name: "Usar este enchape" }).click();
  await expect(summary.getByRole("listitem")).toHaveText([/Piso · Piedra clara · 6 m²/, /Paredes · Piedra clara · 24 m²/]);
  await expect(room.getByRole("button", { name: "Cambiar piso" })).toHaveCount(1);
  // Dos veces en la misma zona no se puede: se explica y no se guarda.
  const selected = room.getByRole("region", { name: /Materiales elegidos/ });
  await selected.getByRole("button", { name: /Paredes · Piedra clara/ }).click();
  const detail = page.getByRole("dialog", { name: "Piedra clara" });
  const zone = detail.getByRole("textbox", { name: "Zona de aplicación" });
  await zone.fill("piso");
  await expect(detail.getByText("Este producto ya está en esa zona.", { exact: false })).toBeVisible();
  await expect(detail.getByRole("status")).toContainText("Falta completar un dato");
  await zone.fill("Paredes");
  await detail.getByRole("button", { name: "Listo" }).click();
  // Un modelo con varios acabados es una sola tarjeta.
  await room.getByRole("group", { name: "Categoría de materiales" }).getByRole("button", { name: "Muebles" }).click();
  await expect(picker).toBeFocused();
  await expect(card("Mueble alto")).toHaveCount(1);
  const finishes = card("Mueble alto").getByRole("group", { name: "3 acabados" });
  await expect(finishes.getByRole("button")).toHaveText(["Ambar", "Cartagena", "Niebla"]);
  await finishes.getByRole("button", { name: "Cartagena" }).click();
  await expect(card("Mueble alto")).toContainText(/750\.000/);
  await room.screenshot({ path: info.outputPath("modelo-con-acabados.png") });
  await card("Mueble alto").getByRole("button", { name: "Elegir referencia" }).click();
  await expect(summary.getByRole("listitem").nth(2)).toContainText(/Muebles · Mueble alto, Cartagena · 1 ud\. · \$\s?750\.000/);
  await expect.poll(() => roomPosts.at(-1)?.selection, { timeout: 10000 }).toMatchObject([
    { product_id: id(21), target: "Piso", quantity: "6" }, { product_id: id(21), target: "Paredes", quantity: "24" }, { product_id: id(32), target: "Muebles", quantity: "1" }]);
  // Quitar una línea no toca las demás, aunque compartan producto.
  await selected.getByRole("button", { name: /Piso · Piedra clara/ }).click();
  await detail.getByRole("button", { name: "Quitar", exact: true }).click();
  await expect(summary.getByRole("listitem")).toHaveText([/Paredes · Piedra clara/, /Mueble alto, Cartagena/]);
});

test("a room keeps a reference deleted from the catalog and nobody else is offered it", async ({ page }) => {
  const id = (row: number) => `90000000-0000-4000-8000-000000000001:${row}`;
  const item = (row: number, name: string, more = {}) => ({ id: id(row), sku: `REF-${row}`, name, category: "Piso", material: "Porcelanato", finish: "",
    images: [], prices: [], unit: "m2", rates: [{ city: first.project.city, unit: "m2", amount_cop: "90000", valid_from: "2027-01-01", valid_until: "2027-12-31", test: true }], ...more });
  await page.route("**/rest/v1/project_visits*", route => route.fulfill({ json: [{ ...first.visit, space: "Sala" }] }));
  await page.route("**/api/v1/catalog/products?*", route => {
    // El servidor solo entrega las eliminadas a quien las pide.
    const include = new URL(route.request().url()).searchParams.get("archived") === "include";
    return route.fulfill({ json: { mode: "staging_review", next_offset: null, total: 2,
      items: [item(22, "Roble natural"), ...(include ? [item(21, "Piedra retirada", { archived: true })] : [])] } });
  });
  await page.route("**/api/v1/rooms/*/configuration", route => route.request().method() === "GET" ? route.fulfill({ json: { photo_url: null,
    record: { revision: 1, source_revision: 1, snapshot: { photo_key: null, selection: [
      { product_id: id(21), sku: "REF-21", name: "Piedra retirada", category: "Piso", target: "Piso", unit: "m2", quantity: "6" }] } } } }) : route.fallback());
  await page.goto("/?view=Proyectos");
  await login(page, first);
  await page.getByRole("button", { name: /Casa del río/ }).click();
  await page.getByRole("button", { name: "Foto y materiales", exact: true }).click();
  const room = page.getByRole("region", { name: "Acabados de Sala" });
  // Sigue elegida y con su precio: 6 m² × 90.000.
  await expect(room.getByRole("region", { name: "Resumen de Sala" }).getByRole("listitem")).toHaveText([/Piso · Piedra retirada · 6 m².*540\.000/]);
  await room.getByRole("button", { name: "Cambiar piso" }).click();
  const picker = room.locator("#material-picker");
  await picker.getByRole("button", { name: /^Porcelanato/ }).click();
  await expect(picker.getByRole("article")).toHaveCount(1);
  await expect(picker.getByRole("article")).toContainText("Roble natural");
});

test("a room changed on another device offers both versions and the chosen render reaches the presentation", async ({ page }) => {
  const room = first.visit.id;
  const render = (n: number) => `95000000-0000-4000-8000-00000000000${n}`;
  const saved = { product_id: "90000000-0000-4000-8000-000000000001:2", sku: "PIS-TEST", name: "Piso claro", target: "Piso", unit: "m2", quantity: "6" };
  let record: { revision: number; source_revision: number; snapshot: Record<string, unknown> } = { revision: 3, source_revision: 1,
    snapshot: { selection: [saved], photo_key: null, finishes: {} } };
  const posts: Record<string, unknown>[] = [];
  await page.route(`**/api/v1/rooms/${room}/configuration`, route => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      posts.push(body);
      if (body.expected_revision !== record.revision) return route.fulfill({ status: 409, json: { error: { code: "ROOM_REVISION_CONFLICT" } } });
      record = { revision: record.revision + 1, source_revision: body.source_revision,
        snapshot: { selection: body.selection, photo_key: null, finishes: body.finishes, ...(body.render_id ? { render_id: body.render_id } : {}) } };
    }
    return route.fulfill({ json: { record, photo_url: null } });
  });
  const base = { status: "succeeded", error: null, created_at: "2026-12-25T10:00:00Z", photo_url: null, wall: null, instructions: "" };
  await page.route(`**/api/v1/rooms/${room}/renders`, route => route.fulfill({ json: { enabled: true, budget_available: true, items: [
    { ...base, id: render(1), url: "/studio/hero.webp?token=1", products: ["Piso: Piso claro "], ceiling: "drywall_liso" },
    { ...base, id: render(2), url: "/studio/hero.webp?token=2", products: ["Piso: Otro piso"], ceiling: "drywall_liso" },
  ] } }));
  await page.goto("/?view=Proyectos");
  await login(page, first);
  await page.getByRole("button", { name: /Casa del río/ }).click();
  await page.getByRole("button", { name: "Foto y materiales", exact: true }).click();
  const finishes = page.getByRole("region", { name: "Acabados de Cocina" });
  const ceiling = finishes.getByRole("group", { name: "Cielo raso" });
  await expect(finishes.getByRole("status").filter({ hasText: /^Guardado$/ })).toBeVisible();
  // Otro dispositivo guarda antes: no se pierde ninguna de las dos versiones sin elegir.
  record = { ...record, revision: 4, snapshot: { ...record.snapshot, finishes: { ceiling: "estuco" } } };
  await ceiling.getByRole("button", { name: "Drywall liso" }).click();
  const alert = finishes.getByRole("alert");
  await expect(alert).toContainText("Hay dos versiones de este ambiente", { timeout: 10000 });
  await alert.getByRole("button", { name: "Dejar lo de esta pantalla" }).click();
  await expect(alert).toHaveCount(0);
  await expect.poll(() => (record.snapshot.finishes as Record<string, unknown>).ceiling, { timeout: 10000 }).toBe("drywall_liso");
  // Solo con las paredes se uniría, porque son de todo el proyecto; la altura del enchape es de este ambiente.
  record = { ...record, revision: 9, snapshot: { ...record.snapshot, finishes: { ceiling: "drywall_liso", wall: "estucado_liso", tile_height: "1.5" } } };
  await ceiling.getByRole("button", { name: "Estuco" }).click();
  await alert.getByRole("button", { name: "Usar lo guardado" }).click({ timeout: 10000 });
  await expect(ceiling.getByRole("button", { name: "Drywall liso" })).toHaveAttribute("aria-pressed", "true");
  await expect(finishes.getByRole("group", { name: "Paredes", exact: true }).getByRole("button", { name: "Estucado liso" })).toHaveAttribute("aria-pressed", "true");
  await finishes.getByRole("group", { name: "Paredes", exact: true }).getByRole("button", { name: "Estucado liso" }).click();
  await expect(finishes.getByRole("status").filter({ hasText: /^Guardado$/ })).toBeVisible({ timeout: 10000 });
  // Solo se ofrece para el cliente un render con los acabados actuales.
  await page.getByRole("button", { name: "Render con IA", exact: true }).click();
  const studio = page.getByRole("region", { name: "Render con IA" });
  const use = studio.getByRole("button", { name: "Usar en la presentación" });
  await expect(use).toHaveCount(1);
  await expect(studio.getByText("Los acabados cambiaron después de este render.")).toBeVisible();
  await use.click();
  await expect(studio.getByRole("button", { name: "Se muestra en la presentación" })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => posts.at(-1)?.render_id, { timeout: 10000 }).toBe(render(1));
});

test("the execution date is set from the quotation and prices follow it", async ({ page }) => {
  let project: Record<string, unknown> = { ...first.project, execution_date: null };
  await page.route("**/rest/v1/projects*", route => route.fulfill({ json: new URL(route.request().url()).searchParams.has("id") ? project : [project] }));
  await page.route("**/rest/v1/rpc/save_project_draft", route => {
    const args = route.request().postDataJSON();
    project = { ...project, execution_date: args.p_execution_date, revision: Number(project.revision) + 1 };
    return route.fulfill({ json: { status: "updated", record: project } });
  });
  await page.route("**/api/v1/rooms/*/configuration", route => route.fulfill({ json: oneFloor(first) }));
  await page.goto("/?view=Proyectos");
  await login(page, first);
  await page.goto(`/?view=Proyectos&project=${first.project.id}&step=quote`);
  const studio = page.getByRole("region", { name: "Cotización del proyecto" });
  await expect(studio.getByText("Para mostrar valores falta la fecha de ejecución: está en el paso 2.")).toBeVisible();
  await expect(studio.getByRole("button", { name: "Elige una fecha" })).toBeDisabled();
  await studio.getByLabel("Fecha prevista de ejecución").fill("2027-03-01");
  await studio.getByRole("button", { name: "Usar esta fecha" }).click();
  await expect(studio.getByText(/con ejecución el 01 de mar\.? de 2027/)).toBeVisible();
  await expect(studio.getByText(/Total:.*150\.000/)).toBeVisible({ timeout: 10000 });
  await studio.getByRole("button", { name: "Cambiar la fecha" }).click();
  await studio.getByLabel("Fecha prevista de ejecución").fill("2027-04-15");
  await studio.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(studio.getByText(/con ejecución el 01 de mar\.? de 2027/)).toBeVisible();
  expect(project.execution_date).toBe("2027-03-01");
});

/** Servidor de un ambiente con revisiones: rechaza lo que parte de una versión anterior. */
async function roomServer(page: Page, id: string, revision = 0, snapshot: Record<string, unknown> = { selection: [], photo_key: null, finishes: {} }) {
  const server = {
    record: revision ? { revision, source_revision: 1, snapshot } : null as null | { revision: number; source_revision: number; snapshot: Record<string, unknown> },
    posts: [] as { expected_revision: number; selection: Record<string, unknown>[]; finishes: Record<string, unknown> }[],
    /** Respuesta especial para el siguiente guardado. */
    before: null as null | (() => Promise<{ status: number; code: string } | void>),
  };
  await page.route(`**/api/v1/rooms/${id}/configuration`, async route => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      server.posts.push(body);
      const special = server.before;
      server.before = null;
      const failure = await special?.();
      if (failure) return route.fulfill({ status: failure.status, json: { error: { code: failure.code } } });
      if (body.expected_revision !== (server.record?.revision ?? 0)) return route.fulfill({ status: 409, json: { error: { code: "ROOM_REVISION_CONFLICT" } } });
      server.record = { revision: body.expected_revision + 1, source_revision: body.source_revision,
        snapshot: { selection: body.selection, photo_key: body.photo_key, finishes: body.finishes } };
    }
    return route.fulfill({ json: { record: server.record, photo_url: null } });
  });
  return server;
}
const savedNow = (page: Page) => page.getByRole("region", { name: /^Acabados de/ }).getByRole("status").filter({ hasText: /^Guardado$/ });
const roomCopies = (page: Page, id: string) => page.evaluate(id =>
  Object.keys(localStorage).filter(k => k.startsWith("miranda-room:") && k.includes(id) && !k.includes(":archive:")), id);

test("what is chosen while a room is saving arrives even after moving on to the next room", async ({ page }) => {
  const other = { ...first.visit, id: "30000000-0000-4000-8000-000000000008", name: "Baño social", space: "Baño" };
  await page.route("**/rest/v1/project_visits?*", route => route.fulfill({ json: [first.visit, other] }));
  const kitchen = await roomServer(page, first.visit.id);
  await roomServer(page, other.id);
  await page.route(`**/api/v1/drafts/image_plan/${other.id}`, route => route.fulfill({ json: { record: null } }));
  await page.route(`**/api/v1/rooms/${other.id}/renders`, route => route.fulfill({ json: { enabled: false, budget_available: true, items: [] } }));
  await page.goto("/?view=Proyectos");
  await login(page, first);
  await page.getByRole("button", { name: /Casa del río/ }).click();
  await page.getByRole("button", { name: "Foto y materiales", exact: true }).click();
  const room = page.getByRole("region", { name: "Acabados de Cocina" });
  let release = () => {};
  kitchen.before = () => new Promise<void>(resolve => { release = resolve; });
  await room.getByRole("group", { name: "Cielo raso" }).getByRole("button", { name: "Estuco" }).click();
  await expect.poll(() => kitchen.posts.length, { timeout: 10000 }).toBe(1);
  await room.getByRole("group", { name: "Paredes", exact: true }).getByRole("button", { name: "Estucado liso" }).click();
  await room.getByRole("button", { name: "Seguir con Baño social" }).click();
  await expect(page.getByRole("heading", { name: "Medidas de Baño" })).toBeVisible();
  await expect(room).toHaveCount(0);
  release();
  await expect.poll(() => kitchen.posts.length).toBe(2);
  expect(kitchen.posts[1]).toMatchObject({ expected_revision: 1, finishes: { ceiling: "estuco", wall: "estucado_liso" } });
  await expect.poll(() => roomCopies(page, first.visit.id)).toEqual([]);
  // Al volver no hay dos versiones: quedó lo último que se eligió.
  await page.getByRole("button", { name: /Cocina/ }).first().click();
  await page.getByRole("button", { name: "Foto y materiales", exact: true }).click();
  await expect(savedNow(page)).toBeVisible();
  await expect(room.getByRole("alert")).toHaveCount(0);
  await expect(room.getByRole("group", { name: "Paredes", exact: true }).getByRole("button", { name: "Estucado liso" })).toHaveAttribute("aria-pressed", "true");
});

test("the copy of a closed tab is used once and an outdated one is compared before saving", async ({ page }) => {
  const line = { product_id: "90000000-0000-4000-8000-000000000001:2", sku: "PIS-TEST", name: "Piso claro", target: "Piso", unit: "m2", quantity: "" };
  const server = await roomServer(page, first.visit.id, 3);
  const leave = (expected_revision: number) => page.evaluate(([key, copy]) => localStorage.setItem(key, copy),
    [`miranda-room:${first.user.id}:${first.visit.id}:tab:cerrada`, JSON.stringify({ expected_revision, source_revision: 1, photo_key: null, finishes: {},
      selection: [line], _savedAt: Date.now() })]);
  await page.goto("/?view=Proyectos");
  await login(page, first);
  await leave(3);
  await page.getByRole("button", { name: /Casa del río/ }).click();
  await page.getByRole("button", { name: "Foto y materiales", exact: true }).click();
  const room = page.getByRole("region", { name: "Acabados de Cocina" });
  await room.getByRole("region", { name: /Materiales elegidos/ }).getByRole("button", { name: /Piso claro/ }).click();
  await page.getByRole("dialog").getByRole("textbox", { name: "Cantidad" }).fill("4,5");
  await page.getByRole("dialog").getByRole("button", { name: "Listo" }).click();
  await expect(savedNow(page)).toBeVisible({ timeout: 10000 });
  expect(server.posts.at(-1)?.selection[0]).toMatchObject({ quantity: "4.5" });
  expect(await roomCopies(page, first.visit.id)).toEqual([]);
  // Otra copia, de antes de ese guardado: se avisa al abrir, sin enviar nada.
  await leave(3);
  const sent = server.posts.length;
  await page.reload();
  await page.getByRole("button", { name: "Foto y materiales", exact: true }).click();
  await expect(room.getByRole("alert")).toContainText("Hay dos versiones de este ambiente");
  expect(server.posts).toHaveLength(sent);
  await room.getByRole("button", { name: "Usar lo guardado" }).click();
  await expect(savedNow(page)).toBeVisible();
  const restored = room.getByRole("region", { name: /Materiales elegidos/ }).getByRole("button", { name: /Piso claro, Mate/ });
  await restored.click();
  await expect(page.getByRole("dialog").getByLabel("Cantidad", { exact: true })).toHaveValue("4,5");
  await page.keyboard.press("Escape");
  expect(await roomCopies(page, first.visit.id)).toEqual([]);
});

test("rooms keep saving without space on the device and after correcting a rejected value", async ({ page }) => {
  await page.addInitScript(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("miranda-room:") || key.startsWith("miranda-drafts-v3:")) throw new DOMException("full", "QuotaExceededError");
      write.call(this, key, value);
    };
  });
  const server = await roomServer(page, first.visit.id);
  await page.goto("/?view=Proyectos");
  await login(page, first);
  await page.getByRole("button", { name: /Casa del río/ }).click();
  await page.getByRole("button", { name: "Foto y materiales", exact: true }).click();
  const room = page.getByRole("region", { name: "Acabados de Cocina" });
  const ceiling = room.getByRole("group", { name: "Cielo raso" });
  await ceiling.getByRole("button", { name: "Estuco" }).click();
  await expect(room.getByRole("alert")).toContainText("no tiene espacio");
  await expect(savedNow(page)).toBeVisible({ timeout: 10000 });
  await expect(room.getByRole("alert")).toHaveCount(0);
  // El servicio falla una vez: se reintenta solo.
  server.before = async () => ({ status: 503, code: "ROOM_STORAGE_NOT_CONFIGURED" });
  await ceiling.getByRole("button", { name: "Drywall liso" }).click();
  await expect(savedNow(page)).toBeVisible({ timeout: 15000 });
  expect(server.record?.snapshot.finishes).toMatchObject({ ceiling: "drywall_liso" });
  // El servidor rechaza un dato: al cambiarlo se guarda sin pulsar nada.
  server.before = async () => ({ status: 400, code: "INVALID_ROOM_CONFIGURATION" });
  await ceiling.getByRole("button", { name: "Drywall perimetral" }).click();
  await expect(room.getByRole("alert")).toContainText("Revisa los productos", { timeout: 10000 });
  await ceiling.getByRole("button", { name: "Sin intervención" }).click();
  await expect(savedNow(page)).toBeVisible({ timeout: 10000 });
  expect(server.record?.snapshot.finishes).toMatchObject({ ceiling: "sin_intervencion" });
});

test("compact material cards open an editable detail with the matching photo and keyboard zoom", async ({ page }, info) => {
  const batch = "90000000-0000-4000-8000-000000000001";
  const floor = { id: batch + ":1", sku: "P-01", name: "Piso Menorca beige 60 × 60 cm", category: "Piso", finish: "Beige marmolado, ultra brillo",
    images: [{ url: "/samples/missing.svg" }, { url: "/samples/floor.svg" }] };
  const cabinet = { id: batch, sku: "M-02", name: "Mueble superior e inferior de cocina en U", category: "Muebles", unit: "unit", images: [] };
  const light = { id: batch + ":3", sku: "L-03", name: "Ojo de buey cálido 6 W", category: "Iluminación", unit: "unit", images: [] };
  const items = [floor, light,
    { ...cabinet, id: batch + ":4", sku: "M-01", finish: "Blanco", images: [{ url: "/samples/white.svg" }] },
    { ...cabinet, id: batch + ":5", finish: "Roble natural", images: [{ url: "/samples/wood.svg" }], review_required: true },
  ];
  await page.route("**/samples/*.svg", route => {
    const url = route.request().url();
    if (url.endsWith("missing.svg")) return route.fulfill({ status: 404 });
    const sample = url.endsWith("wood.svg")
      ? '<rect width="200" height="160" fill="#f6f4ed"/><path fill="#b18860" d="M10 8h180v55H10zM10 100h180v55H10z"/><path stroke="#573923" d="M70 8v55M130 8v55M70 100v55M130 100v55M10 100h180"/>'
      : '<rect width="200" height="160" fill="#e2ceb4"/><path stroke="#fdfaf4" stroke-width="2" d="M0 80H200M100 0V160"/>';
    return route.fulfill({ contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="160">${sample}</svg>` });
  });
  let down = false;
  await page.route("**/api/v1/catalog/products?*", route => down ? route.abort() : route.fulfill({ json:
    new URL(route.request().url()).searchParams.get("source") === "published"
      ? { mode: "published", items: [cabinet], next_offset: null }
      : { mode: "staging_review", items, total: items.length, next_offset: null },
  }));
  const selection = [floor, cabinet, light].map(p => ({
    product_id: p.id, name: p.name, sku: p.sku, target: p.category, unit: "unit", quantity: p === light ? "6" : "1",
  }));
  const server = await roomServer(page, third.visit.id, 1, { selection, finishes: { wall: "estucado_liso" }, photo_key: null });
  await page.goto("/?view=Proyectos");
  await login(page, third);
  await page.getByRole("button", { name: /Apartamento obra gris/ }).click();
  await page.getByRole("button", { name: "Configurar Cocina" }).click();
  const chosen = page.getByRole("region", { name: /Materiales elegidos/ });
  const cards = chosen.getByRole("button");
  const tile = chosen.getByRole("button", { name: /Piso Menorca/ });
  await chosen.scrollIntoViewIfNeeded();
  await expect(cards).toHaveCount(3);
  await expect(tile.locator("img")).toHaveAttribute("src", "/samples/floor.svg");
  await expect(chosen.getByRole("button", { name: /Roble natural/ }).locator("img")).toHaveAttribute("src", "/samples/wood.svg");
  await expect(chosen.getByText("Sin foto")).toHaveCount(1);
  await expect(chosen.getByText("Cambiar referencia")).toHaveCount(0);
  const detail = page.getByRole("dialog", { name: floor.name, exact: true });
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844], [320, 640]]) {
    await page.setViewportSize({ width, height });
    await chosen.evaluate(el => el.scrollIntoView({ block: "center" }));
    const frames = await cards.evaluateAll(items => items.map(item => item.getBoundingClientRect()));
    expect(frames.filter(frame => frame.top === frames[0].top)).toHaveLength(width < 500 ? 2 : 3);
    expect(Math.max(...frames.map(frame => frame.width))).toBeLessThan(245);
    expect(await chosen.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await chosen.screenshot({ path: info.outputPath(`mini-${width}.png`) });
    await tile.click();
    await expect(detail).toBeVisible();
    await expect(detail).toContainText("Beige marmolado, ultra brillo");
    await expect(detail).toContainText("Incluido en el precio por metraje");
    await expect(detail.getByRole("textbox", { name: "Zona de aplicación" })).toHaveValue("Piso");
    await expect(detail.getByRole("button", { name: "Cerrar detalle" })).toBeFocused();
    expect(await detail.locator(".form-body").evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await detail.screenshot({ path: info.outputPath(`detalle-${width}.png`) });
    await page.keyboard.press("Escape");
    await expect(tile).toBeFocused();
  }
  await tile.press("Enter");
  const enlarge = detail.getByRole("button", { name: /Ampliar foto/ });
  await enlarge.click();
  const zoom = page.getByRole("dialog", { name: /Piso Menorca.*Beige marmolado/ });
  await expect(zoom.locator("img")).toHaveAttribute("src", "/samples/floor.svg");
  await page.keyboard.press("Escape");
  await expect(enlarge).toBeFocused();
  await detail.getByRole("button", { name: "Listo" }).click();
  await cards.filter({ hasText: "Iluminación" }).click();
  const lighting = page.getByRole("dialog", { name: light.name });
  const quantity = lighting.getByRole("textbox", { name: "Cantidad" });
  await expect(quantity).toHaveValue("6");
  await quantity.fill("4");
  await lighting.getByRole("button", { name: "Listo" }).click();
  await expect.poll(() => server.record?.snapshot.selection).toMatchObject([{}, {}, { quantity: "4" }]);
  expect(JSON.stringify(server.record)).not.toContain("/samples/");
  // «Render con IA» repasa lo mismo en tarjetas pequeñas, con la foto de cada producto.
  await page.setViewportSize({ width: 1440, height: 1200 });
  down = true;
  await page.getByRole("button", { name: "Render con IA", exact: true }).click();
  const applied = page.getByRole("list", { name: "Lo que se aplicará" });
  const card = (text: string | RegExp) => applied.getByRole("listitem").filter({ hasText: text });
  await expect(applied.getByRole("listitem")).toHaveCount(4);
  // Sin conexión no afirma que falten las fotos: las carga solas cuando vuelve.
  await expect(card("Mueble superior").locator("img")).toBeVisible();
  await expect(applied.getByText("Sin foto")).toHaveCount(0);
  down = false;
  await expect(card("Piso Menorca").locator("img")).toBeVisible({ timeout: 12000 });
  await expect(card("Piso Menorca").locator("img")).toHaveAttribute("src", "/samples/floor.svg");
  await expect(card("Mueble superior").locator("img")).toHaveAttribute("src", "/samples/wood.svg");
  await expect(card("Ojo de buey")).toContainText("Sin foto");
  // El aviso va al final para no desalinear las zonas entre tarjetas.
  const zones = await applied.locator("strong").evaluateAll(items => items.map(item => Math.round(item.getBoundingClientRect().top)));
  expect(zones[1]).toBe(zones[0]);
  await expect(card("Mueble superior")).toContainText("Foto de referencia");
  // El estucado no es un producto: lleva su símbolo, sin decir que le falta la foto.
  await expect(card("Estucado liso")).toContainText("Paredes");
  await expect(card("Estucado liso")).not.toContainText("Sin foto");
  await applied.getByRole("button", { name: /Ampliar foto de Piso Menorca/ }).click();
  await expect(zoom.locator("img")).toHaveAttribute("src", "/samples/floor.svg");
  await page.keyboard.press("Escape");
  for (const [width, columns] of [[1440, 3], [868, 4], [390, 2], [320, 2]]) {
    await page.setViewportSize({ width, height: 1200 });
    await applied.evaluate(el => el.scrollIntoView({ block: "center" }));
    const tops = await applied.getByRole("listitem").evaluateAll(items => items.map(item => item.getBoundingClientRect().top));
    await applied.screenshot({ path: info.outputPath(`se-aplicara-${width}.png`) });
    expect(tops.filter(top => top === tops[0]).length).toBeGreaterThanOrEqual(columns);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  }
  // Detrás de la cotización espera: las fotos y los renders se piden cuando se vuelve a ver.
  let asked = 0;
  await page.route("**/api/v1/rooms/*/renders", route => { asked += 1; return route.fulfill({ json: { enabled: true, budget_available: true, items: [] } }); });
  await page.goto(`/?view=Proyectos&project=${third.project.id}&step=quote`);
  await expect(page.getByRole("region", { name: "Cotización del proyecto" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(asked).toBe(0);
  await page.getByRole("button", { name: /^Ambientes/ }).click();
  await expect(card("Piso Menorca").locator("img")).toBeVisible();
  await expect.poll(() => asked).toBeGreaterThan(0);
});

test("obra gris keeps paint in the catalog and out of base finishes on desktop and mobile", async ({ page }, info) => {
  const items = ["Piso roble", "Enchape blanco", "Pintura marfil"].map((name, index) => ({
    id: `90000000-0000-4000-8000-000000000001:${index + 1}`, sku: `BASE-${index}`,
    name, category: index ? "Pared" : "Piso", finish: "Mate", images: [], prices: [], unit: "m2",
  }));
  await page.route("**/api/v1/catalog/products?*", route => route.fulfill({ json: {
    mode: "staging_review", next_offset: null, total: items.length, items,
  } }));
  const server = await roomServer(page, third.visit.id);
  await page.goto("/?view=Proyectos");
  await login(page, third);
  await page.getByRole("button", { name: /Apartamento obra gris/ }).click();
  await page.getByRole("button", { name: "Configurar Cocina" }).click();
  const base = page.getByRole("region", { name: /Acabados base/ });
  const ceiling = base.getByRole("group", { name: "Cielo raso" });
  const picker = page.getByRole("region", { name: "Productos para elegir" });
  await expect(base.getByRole("button", { name: /^Elegir / })).toHaveText(["Elegir piso", "Elegir enchape"]);
  await expect(base.getByRole("listitem")).toHaveCount(3);
  await expect(base).not.toContainText(/pintura/i);
  await page.evaluate(() => document.fonts.ready);
  for (const width of [1440, 1024, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await base.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    const heights = await base.getByRole("button").evaluateAll(buttons => buttons.map(b => b.getBoundingClientRect().height));
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
    const rows = await ceiling.getByRole("button").evaluateAll(buttons => buttons.map(b => b.getBoundingClientRect().top));
    expect(rows).toHaveLength(4);
    expect(new Set(rows).size).toBe(width === 1440 ? 1 : 2);
    expect(rows[0]).toBe(rows[1]);
    expect(rows[2]).toBe(rows[3]);
    if (width === 1440 || width === 390) {
      await base.evaluate(el => el.scrollIntoView({ block: "center" }));
      await base.screenshot({ path: info.outputPath(`acabados-base-${width}.png`) });
    }
  }
  const stucco = base.getByRole("button", { name: "Estucado liso" });
  await stucco.press("Space");
  await expect(stucco).toHaveAttribute("aria-pressed", "true");
  const drywall = ceiling.getByRole("button", { name: "Drywall perimetral" });
  await drywall.press("Enter");
  await expect(drywall).toHaveAttribute("aria-pressed", "true");
  await ceiling.getByRole("button", { name: "Sin intervención" }).click();
  await expect(drywall).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("group", { name: "Categoría de materiales" }).getByRole("button", { name: "Pared" }).click();
  await expect(picker).toBeFocused();
  await picker.getByRole("button", { name: "Usar esta pintura" }).click();
  await expect(page.getByRole("region", { name: "Resumen de Cocina" })).toContainText("Pintura marfil");
  await expect(base).not.toContainText(/pintura/i);
  await expect(base.getByRole("button", { name: "Elegir enchape" })).toBeVisible();
  await expect.poll(() => server.record?.snapshot).toMatchObject({
    selection: [{ product_id: items[2].id }], finishes: { wall: "estucado_liso", ceiling: "sin_intervencion" },
  });
});

const remodelRooms = {
  Cocina: ["Piso", "Paredes", "Cielo raso"],
  Sala: ["Centro de entretenimiento", "Iluminación", "Piso", "Paredes", "Techo (cielo raso)"],
  "Zona de Labores": ["Puerta", "Mueble", "Piso", "Baldosa de enchape", "Altura del enchape", "Paredes", "Cielo raso"],
};
for (const [space, rows] of Object.entries(remodelRooms)) {
  test(`remodelación shows base finishes with the obra gris design in ${space}`, async ({ page }, info) => {
    const items = [["Piso roble", "Piso", "m2"], ["Enchape blanco", "Pared", "m2"], ["Puerta corrediza", "Puertas", "unit"], ["Mueble alto", "Mueble Alto / Bajo", "unit"]]
      .map(([name, category, unit], index) => ({ id: `90000000-0000-4000-8000-000000000001:${index + 1}`, sku: `BASE-${index}`,
        name, category, unit, finish: "Mate", material: "Porcelanato", images: [], prices: [] }));
    await page.route("**/rest/v1/project_visits*", route => route.fulfill({ json: [{ ...first.visit, space }] }));
    await page.route("**/api/v1/catalog/products?*", route => route.fulfill({ json: { mode: "staging_review", next_offset: null, total: items.length, items } }));
    await page.goto("/?view=Proyectos");
    await login(page, first);
    await page.getByRole("button", { name: /Casa del río/ }).click();
    await page.getByRole("button", { name: "Foto y materiales", exact: true }).click();
    const room = page.getByRole("region", { name: `Acabados de ${space}` });
    const base = room.getByRole("region", { name: "Acabados base Remodelación" });
    await expect(base.getByText("Precio por m² o por unidad")).toBeVisible();
    await expect(base.getByRole("listitem").locator("strong")).toHaveText(rows);
    const ceiling = base.getByRole("group", { name: /cielo raso/i });
    const tile = base.getByRole("button", { name: "Elegir enchape" });
    if (space !== "Zona de Labores") await expect(tile).toHaveClass(/brand-primary/);
    const height = base.getByRole("textbox", { name: "Altura del enchape" });
    if (space === "Sala") {
      await expect(base.getByRole("group", { name: "Centro de entretenimiento" })).toContainText("Sin referencias para este ambiente");
      await base.getByRole("button", { name: "Elegir piso" }).click();
      await room.getByRole("button", { name: /^Porcelanato/ }).click();
      await room.getByRole("button", { name: "Usar este piso" }).click();
      await expect(base.getByRole("group", { name: "Piso" })).toContainText("Piso roble, Mate");
    }
    if (space === "Zona de Labores") {
      await height.fill("0");
      await expect(height).toHaveAccessibleDescription(/Usa una altura mayor que cero/);
      await height.fill("1,2");
      await expect(height).toHaveAccessibleDescription(/^Cuatro muros hasta esa altura · [\d.,]+ m² brutos/);
      await base.getByRole("button", { name: "Elegir baldosa" }).click();
      await room.getByRole("button", { name: "Usar este enchape" }).click();
      await expect(base.getByRole("button", { name: "Cambiar baldosa" })).toBeVisible();
    }
    await page.evaluate(() => document.fonts.ready);
    for (const width of [1440, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await base.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      const boxes = await base.getByRole("button").evaluateAll(buttons => buttons.map(b => ({ height: b.getBoundingClientRect().height, cut: b.scrollWidth - b.clientWidth })));
      expect(Math.min(...boxes.map(b => b.height))).toBeGreaterThanOrEqual(44);
      expect(Math.max(...boxes.map(b => b.cut))).toBeLessThanOrEqual(0);
      // Los botones no aprietan el nombre del producto elegido.
      const names = await base.locator("strong").evaluateAll(labels => labels.map(l => l.parentElement!.getBoundingClientRect().width));
      expect(Math.min(...names)).toBeGreaterThanOrEqual(120);
      const tops = await ceiling.getByRole("button").evaluateAll(buttons => buttons.map(b => b.getBoundingClientRect().top));
      expect(new Set(tops).size).toBe(width === 1440 ? 1 : 2);
      await base.screenshot({ path: info.outputPath(`remodelacion-${width}.png`) });
    }
  });
}

test("obra gris changes the floor instead of charging for two, unless another one is asked for", async ({ page }) => {
  const id = (row: number) => `90000000-0000-4000-8000-000000000001:${row}`;
  const floor = (row: number, name: string) => ({ id: id(row), sku: `PIS-${row}`, name, category: "Piso", material: "Porcelanato", finish: "", images: [], prices: [], unit: "m2" });
  await page.route("**/api/v1/catalog/products?*", route => route.fulfill({ json: { mode: "staging_review", next_offset: null, total: 2,
    items: [floor(2, "Piso claro"), floor(3, "Piso oscuro")] } }));
  const server = await roomServer(page, third.visit.id);
  await page.goto("/?view=Proyectos");
  await login(page, third);
  await page.getByRole("button", { name: /Apartamento obra gris/ }).click();
  await page.getByRole("figure", { name: /Plano Torre Norte/ }).getByRole("button", { name: "Configurar Cocina" }).click();
  const room = page.getByRole("region", { name: "Acabados de Cocina" });
  const card = (name: string) => room.getByRole("article").filter({ has: page.getByRole("heading", { name }) });
  const chosen = room.getByRole("region", { name: "Resumen de Cocina" }).getByRole("listitem");
  await room.getByRole("button", { name: "Elegir piso" }).click();
  await room.getByRole("button", { name: /^Porcelanato/ }).click();
  await card("Piso claro").getByRole("button", { name: "Usar este piso" }).click();
  await card("Piso oscuro").getByRole("button", { name: "Cambiar por esta referencia" }).click();
  await expect(chosen).toHaveCount(1);
  await expect(chosen).toContainText("Piso oscuro");
  await room.getByRole("button", { name: "Añadir otro elemento de piso" }).click();
  await room.getByRole("button", { name: /^Porcelanato/ }).click();
  await card("Piso claro").getByRole("button", { name: "Usar este piso" }).click();
  await expect(chosen).toHaveCount(2);
  await expect.poll(() => server.record?.snapshot.selection, { timeout: 10000 }).toMatchObject([{ product_id: id(3) }, { product_id: id(2) }]);
});

test("a quotation is only issued with the values that were confirmed", async ({ page }) => {
  await page.route("**/api/v1/rooms/*/configuration", route => route.fulfill({ json: oneFloor(second) }));
  let total = "150000";
  let terms = { revision: 1, payload: { iva: { rate: "19", enabled: false }, discount: null as null | { type: string; value: string } } };
  const issued: Record<string, unknown>[] = [];
  await page.route("**/api/v1/drafts/quotation_terms/*", route => route.fulfill({ json: { record: terms } }));
  await page.route("**/api/v1/quotations?*", route => route.fulfill({ json: [] }));
  await page.route("**/api/v1/quotations/*", route => {
    const body = route.request().postDataJSON();
    const snapshot = { project: second.project, currency: "COP", minor_unit_scale: 0, discount: null, iva: null, lines: [], totals: { ...second.quote.totals, total_minor: total },
      validity: { from: "2027-01-01", until: "2027-12-31" } };
    if (route.request().url().endsWith("/preview")) return route.fulfill({ json: { ...snapshot, check: `huella-${total}` } });
    issued.push(body);
    if (body.check !== `huella-${total}`) return route.fulfill({ status: 409, json: { error: { code: "QUOTATION_CHANGED" } } });
    return route.fulfill({ json: { ...snapshot, id: second.quote.id, folio: "MI-2026-050", issued_at: "2026-12-26T13:00:00Z" } });
  });
  await page.goto("/?view=Proyectos");
  await login(page, second);
  await page.goto(`/?view=Proyectos&project=${second.project.id}&step=quote`);
  const studio = page.getByRole("region", { name: "Cotización del proyecto" });
  const confirm = page.getByRole("dialog", { name: "¿Emitir esta cotización?" });
  await expect(studio.getByText(/Total:.*150\.000/)).toBeVisible();
  await studio.getByRole("button", { name: "Emitir cotización" }).click();
  await expect(confirm).toContainText(/150\.000/);
  // Otro equipo cambia el descuento con la ventana abierta: se cierra y nada se emite.
  terms = { revision: 2, payload: { iva: { rate: "19", enabled: false }, discount: { type: "percent", value: "10" } } };
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(confirm).toHaveCount(0);
  await expect(studio.getByText("Algo cambió mientras confirmabas. Revisa los valores y vuelve a emitir.")).toBeVisible();
  // Otro equipo cambia un acabado: lo detecta el servidor y se confirma el valor nuevo.
  await studio.getByRole("button", { name: "Emitir cotización" }).click();
  await expect(confirm).toContainText("Descuento del 10 %");
  total = "200000";
  await confirm.getByRole("button", { name: "Emitir cotización" }).click();
  await expect(confirm.getByRole("alert")).toContainText("Algo cambió mientras confirmabas");
  await expect(confirm).toContainText(/200\.000/);
  await confirm.getByRole("button", { name: "Emitir cotización" }).click();
  await expect(studio.getByRole("status").filter({ hasText: "MI-2026-050 emitida" })).toBeVisible();
  expect(issued.map(body => body.check)).toEqual(["huella-150000", "huella-200000"]);
  expect(issued[1]).toMatchObject({ iva: null, discount: { type: "percent", value: "10" } });
});

test("a save that stopped stays in sight until it is resolved and resumes when the session is back", async ({ page }) => {
  let project: Record<string, unknown> = { ...first.project };
  let rejected = true;
  let session = true;
  await page.route("**/rest/v1/projects?*", route => route.fulfill({ json: [project] }));
  await page.route("**/auth/v1/user", route => session ? route.fallback() : route.fulfill({ status: 403, json: { error_code: "session_expired", msg: "expired" } }));
  await page.route("**/rest/v1/rpc/save_project_draft", route => {
    if (rejected) return route.fulfill({ status: 400, json: { code: "23514", message: "check" } });
    const args = route.request().postDataJSON();
    project = { ...project, name: args.p_name, revision: Number(project.revision) + 1 };
    return route.fulfill({ json: { status: "updated", record: project } });
  });
  await page.goto("/?view=Proyectos");
  await login(page, first);
  await page.getByRole("button", { name: /Casa del río/ }).click();
  await page.getByText("Editar datos del proyecto").click();
  const name = page.getByLabel("Nombre del proyecto");
  const status = page.getByRole("region", { name: "Estado del guardado" });
  const back = () => page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await name.fill("Casa del lago");
  await expect(status).toContainText("Hay un dato que no se puede guardar", { timeout: 10000 });
  // Volver a la ventana actualiza la lista, pero no anuncia un guardado que está detenido.
  await back();
  await page.waitForResponse(r => r.url().includes("/rest/v1/projects?"));
  await expect(status).toContainText("Hay un dato que no se puede guardar");
  await expect(status.getByRole("button", { name: "Reintentar" })).toBeEnabled();
  rejected = false;
  session = false;
  await name.fill("Casa del mar");
  await expect(status).toContainText("Vuelve a iniciar sesión", { timeout: 10000 });
  session = true;
  await back();
  await expect.poll(() => project.name, { timeout: 10000 }).toBe("Casa del mar");
  await expect(status).toContainText("Cambios guardados");
});
