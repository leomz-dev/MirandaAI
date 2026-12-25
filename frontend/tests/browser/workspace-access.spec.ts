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
    if (pathname === `/api/v1/rooms/${visit.id}/renders`) return route.fulfill({ json: { enabled: false, budget_available: true, items: [] } });
    if (pathname === `/api/v1/rooms/${visit.id}/configuration` ||
        pathname === `/api/v1/drafts/image_plan/${visit.id}`) {
      if (request.method() === "POST" && pathname.includes("/rooms/")) {
        const body = request.postDataJSON();
        const {selection,source_revision,finishes} = body;
        roomPosts.push(body);
        if (selection.some((line: {product_id: string}) => !line.product_id.includes(":")))
          expect(selection[0]).toMatchObject({product_id:"90000000-0000-4000-8000-000000000001",unit:"m2",quantity:"6"});
        return route.fulfill({json:{record:{revision:roomPosts.length,source_revision,snapshot:{selection,photo_key:null,finishes}},photo_url:null}});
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
  await studio.getByRole("button", { name: "Ver documento detallado" }).click();
  await expect(studio.getByLabel("Documento de cotización")).toContainText(second.project.name);
  await studio.getByRole("button", { name: "Presentar al cliente" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: second.project.client })).toBeVisible();
  await dialog.getByRole("button", { name: "Próximos pasos" }).click();
  await dialog.getByRole("button", { name: "Emitir cotización" }).click();
  await expect(dialog.getByRole("status")).toContainText(second.quote.folio);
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
    transport: { city: "Barranquilla", amount_minor: "80000", valid_from: "2027-01-01", valid_until: "2028-01-01" },
    validity: { from: "2027-01-01", until: "2027-12-31" }, test_prices: true,
    pending: [{ room_id: second.visit.id, key: "wall", reason: "measures" }, { room_id: second.visit.id, key: "ceiling", reason: "measures" }],
    totals: { subtotal_minor: "750000", discount_minor: "75000", taxable_minor: "675000", iva_minor: "128250", transport_minor: "80000", total_minor: "883250" },
  } }));
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto("/?view=Proyectos");
  await login(page, second);
  await page.goto(`/?view=Proyectos&project=${second.project.id}&step=quote`);
  const studio = page.getByRole("region", { name: "Cotización del proyecto" });
  await expect(studio.getByRole("button", { name: /Cocina.*4 acabados/ })).toBeVisible();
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
  await expect(finish("Porcelanato Roble")).toContainText("Mate, 60 x 60 cm. La foto muestra el diseño, no el color");
  await expect(finish("Cerámica Blanca Brillante").locator("img")).toHaveAttribute("src", "/test-photos/blanca.svg");
  await expect(finish("Cerámica Blanca Brillante")).not.toContainText("La foto muestra el diseño");
  await expect(dialog.getByText("Estucado liso")).toBeVisible();
  await expect(dialog.getByText("Valor por confirmar")).toHaveCount(2);
  await expect(dialog.getByText("Drywall liso")).toBeVisible();
  await expect(dialog.getByText(/750\.000/).first()).toBeVisible();
  await shot("2-ambiente.png");
  await page.keyboard.press("ArrowRight");
  await expect(dialog.getByText(/883\.250/)).toBeVisible();
  await expect(dialog.getByText("Descuento especial del 10 %")).toBeVisible();
  await expect(dialog.getByText(/No incluye el estucado de paredes ni el cielo raso: su valor está por confirmar/)).toBeVisible();
  await expect(dialog.getByText(/vigentes del 01 de ene\.? de 2027 al 31 de dic\.? de 2027/)).toBeVisible();
  await expect(dialog.getByText("Precios de prueba, sin validez comercial.")).toBeVisible();
  await shot("3-resumen.png");
  await dialog.getByRole("button", { name: "Siguiente" }).click();
  await expect(dialog.getByRole("heading", { name: "Próximos pasos" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Emitir cotización" })).toBeVisible();
  await shot("4-pasos.png");
  await dialog.getByRole("button", { name: "Terminar" }).click();
  await expect(dialog).toHaveCount(0);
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
  await expect(page.getByLabel("Cantidad", {exact:true})).toHaveValue("6");
  await expect(page.getByText(/Configuración confirmada en servidor/)).toBeVisible({timeout:10000});
});

test("each room records ceiling, floor type and a confirmed summary before quoting", async ({page})=>{
  await page.goto("/?view=Proyectos");
  await login(page, first);
  await page.getByRole("button", {name:/Casa del río/}).click();
  await page.getByRole("button", {name:"Foto y materiales",exact:true}).click();
  const room = page.getByRole("region", {name:"Configuración persistente del ambiente"});
  await expect(room.getByRole("heading", {name:"Elementos de Cocina"})).toBeVisible();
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
  const summary = room.getByRole("region", {name:"Resumen para confirmar"});
  await expect(summary).toContainText("Drywall perimetral · se suma por m² al cotizar");
  await expect(summary).toContainText("Porcelanato");
  await expect(summary).toContainText(/6 m² · \$\s?504\.000 · precio de prueba/);
  await summary.getByRole("button", {name:"Confirmar selección"}).click();
  await expect(summary.getByText("Selección confirmada", {exact:true})).toBeVisible({timeout:10000});
  expect(roomPosts.at(-1)?.finishes).toEqual({wall:null,ceiling:"drywall_perimetral",tile_height:null,floor_type:"porcelanato",confirmed:true});
  await summary.getByRole("button", {name:"Continuar a cotización"}).click();
  await expect(page.getByRole("button", {name:"Cotización", exact:true})).toHaveAttribute("aria-pressed", "true");
  // Un cambio posterior vuelve a pedir confirmación.
  await page.getByRole("button", {name:/^Ambientes/}).click();
  await ceiling.getByRole("button", {name:"Estuco"}).click();
  await expect(summary.getByRole("button", {name:"Confirmar selección"})).toBeVisible();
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
  const type = dialog.getByLabel(/Tipo de proyecto/);
  await expect(type).toHaveValue("remodelacion");
  await expect(type.locator("option")).toHaveText(["Remodelación","Obra gris"]);
  await expect(dialog.getByLabel(/^Constructora/)).toHaveCount(0);
  await type.selectOption("obra_gris");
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
  const plan = dialog.getByRole("img", { name: "Plano Torre Norte · 52 m²" });
  await plan.scrollIntoViewIfNeeded();
  await expect(plan).toBeVisible();
  await expect(plan).toHaveAttribute("src", /builder-plans\/18000000-0000-4000-8000-000000000001\.webp/);
  await expect(dialog.locator('[aria-invalid="true"]')).toHaveCount(0);
  for (const [width, height] of [[320, 650], [667, 375], [768, 920], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    expect(await dialog.locator(".form-body").evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await save.scrollIntoViewIfNeeded();
    await expect(save).toBeInViewport({ ratio: 1 });
  }
  await page.screenshot({ path: info.outputPath("project-desktop.png") });
});

test("room measurements and independent tax and discount validation work on mobile", async ({ page }, info) => {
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
  const preview = studio.getByRole("button", { name: "Ver documento detallado" });
  await studio.getByLabel("Descuento", { exact: true }).selectOption("percent");
  const discount = studio.getByLabel("Valor del descuento (%)");
  await discount.fill("10,5");
  await studio.getByLabel("Incluir IVA").check();
  const rate = studio.getByLabel("Tarifa (%)");
  await rate.fill("101");
  await expect(rate).toHaveAttribute("aria-invalid", "true");
  await expect(discount).toHaveAttribute("aria-invalid", "false");
  await expect(preview).toBeDisabled();
  await rate.fill("19");
  await discount.fill("100.01");
  await expect(rate).toHaveAttribute("aria-invalid", "false");
  await expect(preview).toBeDisabled();
  await discount.fill("10,5");
  await expect(preview).toBeEnabled();
  await studio.screenshot({ path: info.outputPath("quote-mobile.png") });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  const outgoing = page.waitForRequest(request => request.url().endsWith("/quotations/preview"));
  await preview.click();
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
  await expect(page.getByText(/precio cerrado del metraje 52 m²/)).toBeVisible();
  // Las zonas cubren exactamente la imagen visible, sin márgenes que las corran, en cualquier ancho.
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 800 });
    const [image, layer] = await Promise.all([plan.locator("img").boundingBox(), plan.locator("svg").first().boundingBox()]);
    expect(Math.abs(image!.width / image!.height - 1.2)).toBeLessThan(0.01);
    for (const side of ["x", "y", "width", "height"] as const) expect(Math.abs(image![side] - layer![side])).toBeLessThan(1);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  const areas = plan.getByRole("group", { name: "Áreas del apartamento" });
  await expect(areas.getByRole("button")).toHaveText(["Cocina", "Sala"]);
  await expect(plan.getByRole("button", { name: "Configurar Sala" })).toHaveCount(1);
  // Sin medidas por espacio ni botón genérico de "Añadir ambiente".
  await expect(page.getByRole("button", { name: "Medidas y condiciones" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Añadir ambiente" })).toHaveCount(0);
  await plan.getByRole("button", { name: "Configurar Cocina" }).click();
  // Al salir el mouse, la zona con foco no puede tener contorno: en el lienzo 1×1 taparía de negro todo el plano.
  await plan.getByRole("button", { name: "Configurar Sala" }).hover();
  await expect(plan.getByRole("button", { name: "Configurar Cocina" })).toBeFocused();
  await expect(plan.getByRole("button", { name: "Configurar Cocina" })).toHaveCSS("outline-style", "none");
  await expect(areas.getByRole("button", { name: "Cocina" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Acabados de Cocina" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: /Acabados base/ })).toBeVisible();
  // Sin pinturas en el catálogo, la pintura no puede quedar pendiente para siempre.
  await expect(page.getByText("Pendiente: Piso, Muros, Cielo raso.")).toBeVisible();
  // El asesor no ve el editor de zonas.
  await expect(page.getByRole("button", { name: /zonas del plano/ })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("obra-gris-plan.png") });
  // Sin precio cargado para el metraje, el servidor lo explica y la propuesta se puede presentar sin valores.
  await page.route("**/api/v1/quotations/preview", route => route.fulfill({ status: 422, json: { error: { code: "AREA_PRICE_PENDING" } } }));
  await page.getByRole("button", { name: "Cotización", exact: true }).click();
  const studio = page.getByRole("region", { name: "Cotización del proyecto" });
  await studio.getByRole("button", { name: "Presentar al cliente" }).click();
  await expect(studio.getByRole("status")).toContainText("Falta cargar el precio cerrado por metraje");
  await studio.getByRole("button", { name: "Presentar sin precios" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: third.project.client })).toBeVisible();
  await expect(dialog.getByText("52 m²")).toBeVisible();
  await dialog.getByRole("button", { name: "Resumen" }).click();
  await expect(dialog.getByText("Precio cerrado por metraje")).toBeVisible();
  await expect(dialog.getByText(/\$/)).toHaveCount(0);
  await dialog.getByRole("button", { name: "Próximos pasos" }).click();
  await expect(dialog.getByRole("button", { name: "Emitir cotización" })).toHaveCount(0);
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
    transport: { city: "Barranquilla", amount_minor: "200000", valid_from: "2026-01-01", valid_until: "2028-01-01" },
    totals: { subtotal_minor: "6680000", discount_minor: "0", taxable_minor: "6680000", iva_minor: "0", transport_minor: "200000", total_minor: "6880000" },
  } }));
  await page.goto("/?view=Proyectos");
  await login(page, third);
  await page.getByRole("button", { name: /Apartamento obra gris/ }).click();
  await page.getByRole("button", { name: "Cotización", exact: true }).click();
  const studio = page.getByRole("region", { name: "Cotización del proyecto" });
  await studio.getByRole("button", { name: "Ver documento detallado" }).click();
  const paper = studio.getByLabel("Documento de cotización");
  await expect(paper).toContainText("Precios de prueba, sin validez comercial.");
  await expect(paper.getByRole("row", { name: /Muros con estucado liso/ })).toContainText(/52 m².*Todo el apartamento.*Precio cerrado.*3\.990\.000/);
  await expect(paper.getByRole("row", { name: /LAV-001/ })).toContainText(/Cocina · Grifería.*1 Unidad.*690\.000/);
  await expect(paper).toContainText(/vigentes del 01 de ene\.? de 2027 al 31 de dic\.? de 2027/);
  await studio.screenshot({ path: info.outputPath("obra-gris-documento.png") });
  await studio.getByRole("button", { name: "Presentar al cliente" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Cocina" }).click();
  await expect(dialog.getByText("Productos del ambiente")).toBeVisible();
  await expect(dialog.getByText("Valor por confirmar")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Resumen" }).click();
  await expect(dialog.getByRole("listitem").filter({ hasText: "Pintura de muros" })).toContainText(/2\.000\.000/);
  await expect(dialog.getByRole("listitem").filter({ hasText: /^Cocina/ }).filter({ hasText: "$" })).toContainText(/690\.000/);
  await expect(dialog.getByText(/6\.880\.000/)).toBeVisible();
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
  const room = page.getByRole("region", { name: "Configuración persistente del ambiente" });
  const summary = room.getByRole("region", { name: "Resumen para confirmar" });
  const kinds = room.getByRole("group", { name: "Categoría de materiales" });
  const quantity = room.getByRole("textbox", { name: "Cantidad" });
  // El piso va dentro del precio por metraje: no pide cantidad.
  await kinds.getByRole("button", { name: /^Piso/ }).click();
  await room.getByRole("button", { name: /^Porcelanato/ }).click();
  await room.getByRole("button", { name: "Usar este piso" }).click();
  await expect(quantity).toHaveCount(0);
  await expect(summary.getByRole("listitem").filter({ hasText: "Piso claro" })).toContainText("Incluido en el precio por metraje");
  // Una luminaria se cobra aparte, por las unidades que hagan falta.
  await kinds.getByRole("button", { name: "Iluminación" }).click();
  await room.getByRole("button", { name: "Elegir referencia" }).click();
  await quantity.fill("6");
  await expect(summary.getByRole("listitem").filter({ hasText: "Panel LED" })).toContainText(/6 ud\. · \$\s?479\.400 · precio de prueba/);
  // Un mesón por m² conserva su unidad y pide el área.
  await kinds.getByRole("button", { name: /Mesón/ }).click();
  await room.getByRole("button", { name: "Elegir referencia" }).click();
  await quantity.fill("2.5");
  await expect(summary.getByRole("listitem").filter({ hasText: "Mesón gris" })).toContainText(/2\.5 m² · \$\s?875\.000/);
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
  const room = page.getByRole("region", { name: "Configuración persistente del ambiente" });
  const line = room.getByRole("region", { name: "Resumen para confirmar" }).getByRole("listitem").filter({ hasText: "Mesón de cuarzo" });
  // Aunque la zona diga «Pared», un mesón se cobra aparte: pide corregir la unidad y luego el área.
  await expect(line).toContainText("Revisa la unidad: no coincide con la de su tarifa");
  await room.getByRole("button", { name: /Mesón de cuarzo.*Editar/ }).click();
  await room.getByRole("combobox", { name: "Unidad" }).selectOption("m2");
  await room.getByRole("textbox", { name: "Cantidad" }).fill("2");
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
  expect(previews).toBe(2);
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
  const room = page.getByRole("region", { name: "Configuración persistente del ambiente" });
  const walls = room.getByRole("group", { name: "Paredes", exact: true });
  const summary = room.getByRole("region", { name: "Resumen para confirmar" });
  const stucco = walls.getByRole("button", { name: "Estucado liso" });
  await expect(stucco).toHaveAttribute("aria-pressed", "false");
  await expect(summary).not.toContainText("Pendiente: Paredes");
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
  await expect(walls.getByText(/Enchape: Enchape gris\. Se aplica a los muros sin enchape · 14 m² brutos/)).toBeVisible();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await room.screenshot({ path: info.outputPath(`walls-${width}.png`) });
  }
  // "Cambiar enchape" sustituye la referencia en lugar de añadir otra.
  await walls.getByRole("button", { name: "Cambiar enchape" }).click();
  await expect(picker.getByText("Sustituir · Enchape gris")).toBeVisible();
  await picker.getByRole("button", { name: "Cancelar" }).click();
  await room.getByRole("textbox", { name: "Cantidad" }).fill("24");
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
  await expect(studio.getByText(/Sin conexión con el servidor/)).toBeVisible();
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
