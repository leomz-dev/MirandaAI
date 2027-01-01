import { expect, test, type Page } from "@playwright/test";

const user = { id: "10000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated",
  email: "admin@example.test", app_metadata: {}, user_metadata: {}, created_at: "2026-11-18T00:00:00Z" };
const cities = ["Barranquilla", "Bogotá", "Cali", "Medellín"];
const uid = (n: number) => `18000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const planSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><rect width="1200" height="900" fill="#fff"/><path d="M60 60h1080v780H60zM600 60v780M60 450h540" fill="none" stroke="#123" stroke-width="14"/></svg>';

/** PDF mínimo: una página apaisada por color. Con `locked`, protegido con una clave que nadie conoce. */
function pdf(colors: string[], locked = false) {
  const objects = ["<</Type/Catalog/Pages 2 0 R>>",
    `<</Type/Pages/Count ${colors.length}/Kids[${colors.map((_, i) => `${3 + i * 2} 0 R`).join(" ")}]>>`,
    ...colors.flatMap((color, i) => {
      const draw = `${color} rg 0 0 400 300 re f`;
      return [`<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 300]/Contents ${4 + i * 2} 0 R>>`, `<</Length ${draw.length}>>stream\n${draw}\nendstream`];
    })];
  if (locked) objects.push(`<</Filter/Standard/V 1/R 2/P -4/O<${"41".repeat(32)}>/U<${"42".repeat(32)}>>>`);
  let body = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => { const at = body.length; body += `${i + 1} 0 obj\n${object}\nendobj\n`; return at; });
  const table = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(at => String(at).padStart(10, "0") + " 00000 n \n").join("")}` +
    `trailer\n<</Size ${objects.length + 1}/Root 1 0 R${locked ? `/Encrypt ${objects.length} 0 R/ID[<4142><4142>]` : ""}>>\nstartxref\n${table}\n%%EOF`;
  return { name: "planos.pdf", mimeType: "application/pdf", buffer: Buffer.from(body, "latin1") };
}

/** Servidor simulado con lo que hace la base: estados, versiones y zonas. */
async function open(page: Page, role = "administrador") {
  const unit = (n: number, builder: string, project: string, area_m2: number, more = {}) => ({ id: uid(n), version: "v1", state: "published",
    builder, project, project_id: `p-${project}`, area_m2, plan_path: `${uid(n)}.webp`, plan_label: null, zones: 2, projects: 0, priced_cities: cities, ...more }) as any;
  const server = {
    units: [unit(1, "Constructora Uno", "Torre Norte", 52, { projects: 3 }), unit(2, "Constructora Uno", "Torre Norte", 56.5),
      unit(3, "Constructora Uno", "Alba", 60, { plan_path: null, zones: 0 }), unit(4, "Edificar Álamo", "Faro", 48, { priced_cities: ["Cali"] })],
    zones: {} as Record<string, any[]>, saves: [] as any[], uploads: [] as { type: string; size: number }[],
    /** Qué hace el próximo guardado o cambio de estado. */
    next: "ok" as "ok" | "lost" | "refused",
  };
  for (const u of server.units) if (u.zones) server.zones[u.id] = [
    { id: "z1", space: "Cocina", label: "Cocina", points: [[0.05, 0.05], [0.5, 0.05], [0.5, 0.5], [0.05, 0.5]] },
    { id: "z2", space: "Sala", label: "Sala", points: [[0.5, 0.05], [0.95, 0.05], [0.95, 0.95], [0.5, 0.95]] }];
  await page.route("http://127.0.0.1:54321/**", async route => {
    const request = route.request(), { pathname, searchParams } = new URL(request.url());
    if (request.method() === "PUT") {
      server.uploads.push({ type: request.headers()["content-type"], size: request.postDataBuffer()!.length });
      return route.fulfill({ json: {} });
    }
    if (pathname.includes("/object/sign/builder-plans/")) return request.method() === "POST"
      ? route.fulfill({ json: { signedURL: pathname.replace("/storage/v1", "") + "?token=local" } })
      : route.fulfill({ contentType: "image/svg+xml", body: planSvg });
    if (pathname.endsWith("/rpc/save_plan_zones")) {
      const { p_unit_id, p_zones, p_plan_path } = request.postDataJSON(), target = server.units.find(u => u.id === p_unit_id);
      if (target.plan_path !== p_plan_path) return route.fulfill({ json: { status: "plan_changed" } });
      server.zones[p_unit_id] = p_zones;
      target.zones = p_zones.length;
      return route.fulfill({ json: { status: "saved", count: p_zones.length } });
    }
    // Un asesor solo lee lo que se publicó alguna vez, igual que en la base.
    const visible = server.units.filter(u => role === "administrador" || u.state !== "review");
    return route.fulfill({ json: pathname.endsWith("/rpc/current_user_role") ? role
      : pathname === "/auth/v1/token" ? { access_token: "t", refresh_token: "r", token_type: "bearer", expires_in: 3600, user }
        : pathname === "/auth/v1/user" ? user
          : pathname.endsWith("/builder_plan_zones") ? server.zones[searchParams.get("unit_id")!.slice(3)] ?? []
            : pathname.endsWith("/builder_project_units") ? visible.map(u => ({ id: u.id, builder_project_id: u.project_id, area_m2: u.area_m2, plan_path: u.plan_path, plan_label: u.plan_label, active: u.state === "published" }))
              : pathname.endsWith("/builder_projects") ? [...new Map(visible.map(u => [u.project_id, { id: u.project_id, name: u.project, builder_id: u.builder, city: null, plan_group: null }])).values()]
                : pathname.endsWith("/builders") ? [...new Set(visible.map(u => u.builder))].map(name => ({ id: name, name })) : [] });
  });
  await page.route("**/api/v1/catalog/products*", route => route.fulfill({ json: { mode: "staging_review", next_offset: null, total: 0, facets: {}, items: [] } }));
  await page.route("**/api/v1/admin/catalog/candidates*", route => route.fulfill({ json: { items: [], next_offset: null } }));
  await page.route("**/api/v1/admin/catalog/base-finishes*", route => route.fulfill({ json: { version: "v1", prices: [] } }));
  await page.route("**/api/v1/admin/catalog/builder-units**", route => {
    const request = route.request(), action = new URL(request.url()).pathname.split("builder-units")[1];
    if (request.method() === "GET") return route.fulfill({ json: { units: server.units } });
    const body = request.postDataJSON();
    const refuse = (code: string, status = 409) => route.fulfill({ status, json: { error: { code } } });
    if (action === "/plan") return route.fulfill({ json: { photo_key: `plans/${user.id}/${uid(900 + server.uploads.length)}.png`, upload_url: "http://127.0.0.1:54321/storage/v1/upload" } });
    const outcome = server.next;
    server.next = "ok";
    if (outcome === "refused") return refuse("ADMIN_BACKEND_UNAVAILABLE", 503);
    const answer = (unit: any) => outcome === "lost" ? route.abort() : route.fulfill({ json: { unit } });
    if (action === "/state") {
      const target = server.units.find(u => u.id === body.id);
      if (!target) return refuse("BUILDER_UNIT_NOT_FOUND", 404);
      if (body.action === "discard") server.units = server.units.filter(u => u !== target);
      else target.state = body.action === "publish" ? "published" : "retired";
      return answer(body.action === "discard" ? null : target);
    }
    server.saves.push(body);
    const plan = body.plan_key ? { plan_path: body.plan_key.split("/")[2].replace(".png", ".webp"), zones: 0 } : {};
    // Un nombre que ya existe, escrito de otra forma, es el mismo.
    const plain = (name: string) => name.normalize("NFD").replace(/[^a-z ]/gi, "").toLowerCase();
    const existing = (name: string, names: string[]) => names.find(other => plain(other) === plain(name)) ?? name;
    const builder = body.id && !body.change_builder ? body.builder : existing(body.builder, server.units.map(u => u.builder));
    const project = body.id ? body.project : existing(body.project, server.units.filter(u => u.builder === builder).map(u => u.project));
    const data = { builder, project, area_m2: body.area_m2, plan_label: body.plan_label.trim() || null, ...plan };
    if (body.id) {
      const target = server.units.find(u => u.id === body.id);
      if (target.version !== body.expected_version) return refuse("BUILDER_UNIT_CONFLICT");
      // Otra constructora se lleva el proyecto entero; una corrección cambia el nombre en todos los metrajes de la suya.
      const { builder: before, project_id } = target;
      if (body.change_builder && builder !== before && server.units.some(u => u.project_id === project_id && u.projects)) return refuse("BUILDER_IN_USE");
      for (const u of server.units) if (body.change_builder ? u.project_id === project_id : u.builder === before) u.builder = builder;
      Object.assign(target, data, { version: target.version + "+" });
      if (body.plan_key) server.zones[target.id] = [];
      return answer(target);
    }
    let target = server.units.find(u => u.request === body.request_id);
    if (!target) server.units.push(target = { ...unit(server.units.length + 10, body.builder, body.project, body.area_m2, { state: "review", plan_path: null, zones: 0, priced_cities: [] }), ...data, request: body.request_id });
    return answer(target);
  });
  await page.goto("/?view=Cat%C3%A1logo");
  await page.getByLabel("Correo", { exact: true }).fill(user.email);
  await page.getByLabel("Contraseña", { exact: true }).fill("local-test-password");
  await page.getByRole("button", { name: "Iniciar sesión", exact: true }).click();
  return server;
}

async function openUnits(page: Page) {
  const server = await open(page);
  await page.getByRole("button", { name: "Revisar y editar", exact: true }).click();
  await page.getByRole("button", { name: "Proyectos de obra gris", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Proyectos de obra gris" })).toBeFocused();
  return server;
}
/** Marca una zona tocando sus esquinas, en proporción al plano. */
async function drawZone(page: Page, points: [number, number][]) {
  const canvas = page.locator(".plan-canvas-drawing svg");
  await expect(page.locator(".plan-canvas-drawing img")).toHaveJSProperty("complete", true);
  for (const [x, y] of points) {
    const box = (await canvas.boundingBox())!;
    await canvas.click({ position: { x: box.width * x, y: box.height * y } });
  }
  await page.getByRole("button", { name: "Cerrar zona" }).click();
}

test("an administrator creates a project from a PDF, marks its zones and publishes it", async ({ page }, info) => {
  const server = await openUnits(page);
  await expect(page.getByRole("region", { name: "Constructora Uno" }).getByRole("button")).toHaveText([
    /Torre Norte · 52 m²\s*Publicado$/, /Torre Norte · 56,5 m²\s*Publicado$/, /Alba · 60 m²\s*Publicado · faltan plano y zonas/]);
  await page.screenshot({ path: info.outputPath("lista.png"), fullPage: true });

  await page.getByRole("button", { name: "Nuevo proyecto", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Nuevo proyecto de obra gris" });
  await dialog.getByRole("button", { name: "Guardar y seguir" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Revisa 3 campos");
  await dialog.getByRole("textbox", { name: /^Metraje/ }).fill("56,5");
  const builder = dialog.getByRole("combobox", { name: /^Constructora/ });
  await expect(builder.locator("option")).toHaveText(["Elige la constructora", "Constructora Uno", "Edificar Álamo", "Nueva constructora…"]);
  await expect(dialog.getByText("Elige la constructora.").first()).toBeVisible();
  // Una que ya está, escrita como nueva, es la misma.
  await builder.selectOption("Nueva constructora…");
  await dialog.getByRole("textbox", { name: /^Nombre de la nueva constructora/ }).fill("constructora uno");
  await expect(dialog.getByText("Se agrega a Constructora Uno, que ya existe.")).toBeVisible();
  await builder.selectOption("Constructora Uno");
  await expect(dialog.getByRole("textbox", { name: /^Nombre de la nueva constructora/ })).toHaveCount(0);
  await dialog.getByRole("combobox", { name: /^Proyecto/ }).fill("torre norte");
  await expect(dialog.getByText("Ese metraje ya está en este proyecto. Búscalo en la lista.").first()).toBeVisible();
  await dialog.getByRole("combobox", { name: /^Proyecto/ }).fill("Brisas del Lago");

  // El plano está en la segunda página del PDF: roja la primera, azul la segunda.
  await dialog.getByLabel("Subir plano").setInputFiles(pdf(["0.8 0.1 0.1", "0.1 0.1 0.8"]));
  const preview = dialog.getByRole("img", { name: "Plano que vas a subir" });
  const color = () => preview.evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }), context = canvas.getContext("2d")!;
    context.drawImage(img, 0, 0, 1, 1);
    const [r, , b] = context.getImageData(0, 0, 1, 1).data;
    return `${r > b ? "rojo" : "azul"} ${img.naturalWidth}x${img.naturalHeight}`;
  });
  await expect(preview).toBeVisible();
  expect(await color()).toBe("rojo 3000x2250");
  await dialog.getByLabel("Página del PDF").selectOption({ label: "2 de 2" });
  await expect.poll(color).toBe("azul 3000x2250");
  await dialog.screenshot({ path: info.outputPath("ficha.png") });
  await dialog.getByRole("button", { name: "Guardar y seguir" }).click();
  await expect(dialog).toHaveCount(0);
  expect(server.uploads).toEqual([{ type: "image/png", size: expect.any(Number) }]);
  expect(server.saves).toHaveLength(1);
  expect(server.saves[0]).toMatchObject({ project: "Brisas del Lago", area_m2: 56.5, plan_key: expect.stringMatching(/\.png$/), request_id: expect.stringMatching(/^[0-9a-f-]{36}$/) });

  await expect(page.getByRole("heading", { name: "Brisas del Lago · 56,5 m²" })).toBeFocused();
  await expect(page.getByText("Guardado en revisión. Ahora marca las zonas del plano.")).toBeVisible();
  const publish = page.getByRole("button", { name: "Publicar", exact: true });
  await expect(publish).toBeDisabled();
  await expect(page.getByText("Para publicarlo falta: marcar las zonas.")).toBeVisible();
  await page.getByRole("button", { name: "Marcar zonas" }).click();
  // El editor no queda pegado al borde de su recuadro.
  const gap = await page.getByRole("heading", { name: "Marcar zonas del plano" }).evaluate(el => el.getBoundingClientRect().left - el.parentElement!.getBoundingClientRect().left);
  expect(gap).toBeGreaterThanOrEqual(16);
  await page.screenshot({ path: info.outputPath("zonas.png"), fullPage: true });
  await drawZone(page, [[0.1, 0.1], [0.4, 0.1], [0.4, 0.4], [0.1, 0.4]]);
  await drawZone(page, [[0.6, 0.1], [0.9, 0.1], [0.9, 0.9]]);
  await page.getByRole("button", { name: "Guardar zonas" }).click();
  await expect(page.getByText("Cocina y Sala.")).toBeVisible();
  await expect(page.getByText(/Aún no hay precios para 56,5 m²/)).toBeVisible();
  await page.screenshot({ path: info.outputPath("metraje.png"), fullPage: true });

  // Los precios se abren en ese metraje.
  await page.getByRole("button", { name: "Poner precios" }).click();
  const prices = page.getByRole("dialog", { name: "Precios de acabados base" });
  await expect(prices.getByRole("combobox", { name: "Metraje" })).toHaveValue("56.5");
  await expect(prices.getByRole("button", { name: "Obra gris" })).toHaveAttribute("aria-pressed", "true");
  await prices.getByRole("button", { name: "Cerrar", exact: true }).click();

  await publish.click();
  await expect(page.getByText(/Brisas del Lago · 56,5 m² está publicado/)).toBeVisible();
  await expect(publish).toHaveCount(0);
  expect(server.units.at(-1)).toMatchObject({ state: "published", zones: 2 });

  // Ya se ofrece al crear un proyecto, sin recargar la página.
  await page.getByRole("navigation", { name: "Navegación principal" }).getByRole("button", { name: "Proyectos" }).click();
  await page.getByRole("button", { name: "Nuevo proyecto" }).first().click();
  const create = page.getByRole("dialog", { name: "Crear proyecto" });
  await create.getByRole("button", { name: "Obra gris" }).click();
  await create.getByLabel(/^Constructora/).selectOption({ index: 1 });
  await expect(create.getByLabel(/Proyecto de la constructora/).locator("option", { hasText: "Brisas del Lago" })).toHaveCount(1);
});

test("a published unit is corrected, retired and offered again without touching client projects", async ({ page }) => {
  const server = await openUnits(page);
  await page.getByRole("button", { name: /Torre Norte · 52 m²/ }).click();
  await expect(page.getByText("Lo usan 3 proyectos de clientes.")).toBeVisible();
  await expect(page.getByText("Cocina y Sala.")).toBeVisible();
  await page.getByRole("button", { name: "Editar datos y plano" }).click();
  const dialog = page.getByRole("dialog", { name: "Editar datos y plano" });
  await expect(dialog.getByRole("button", { name: "Guardar", exact: true })).toBeDisabled();
  await expect(dialog.getByRole("textbox", { name: /^Metraje/ })).toBeDisabled();
  // Lo usan clientes: no pasa a otra constructora.
  await expect(dialog.getByRole("combobox", { name: /^Constructora/ })).toBeDisabled();
  await expect(dialog.getByText("No puede pasar a otra constructora: este proyecto ya lo usan clientes.")).toBeVisible();
  await dialog.getByLabel("Cambiar plano").setInputFiles({ name: "plano.svg.png", mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") });
  await expect(dialog.getByText(/Con otro plano, las zonas ya marcadas dejan de valer/)).toBeVisible();
  // Se guardó, pero la respuesta no llegó: no es un error ni se repite.
  server.next = "lost";
  await dialog.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Plano guardado. Marca las zonas sobre el plano nuevo.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Marcar zonas" })).toBeEnabled();
  expect(server.saves).toHaveLength(1);

  await page.getByRole("button", { name: "Retirar de la lista" }).click();
  const confirm = page.getByRole("group", { name: "Confirmar retiro" });
  await expect(confirm).toContainText("Lo usan 3 proyectos de clientes. Siguen igual.");
  await expect(confirm.getByRole("button", { name: "Cancelar" })).toBeFocused();
  server.next = "refused";
  await confirm.getByRole("button", { name: "Sí, retirar" }).click();
  await expect(page.locator(".form-error")).toContainText("No se pudo consultar la administración");
  expect(server.units[0].state).toBe("published");
  await page.getByRole("button", { name: "Retirar de la lista" }).click();
  await confirm.getByRole("button", { name: "Sí, retirar" }).click();
  await expect(page.getByText(/ya no se ofrece al crear un proyecto/)).toBeVisible();
  await page.getByRole("button", { name: "Volver a publicar" }).click();
  await expect(page.getByText(/Torre Norte · 52 m² está publicado/)).toBeVisible();
  expect(server.units[0].state).toBe("published");
});

test("a lost answer never creates the project twice, even after correcting it", async ({ page }) => {
  const server = await openUnits(page);
  await page.getByRole("button", { name: "Nuevo proyecto", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Nuevo proyecto de obra gris" });
  await dialog.getByRole("combobox", { name: /^Constructora/ }).selectOption("Nueva constructora…");
  const name = dialog.getByRole("textbox", { name: /^Nombre de la nueva constructora/ });
  await name.fill("Edificar Alamo");
  await dialog.getByRole("combobox", { name: /^Proyecto/ }).fill("Robles");
  await dialog.getByRole("textbox", { name: /^Metraje/ }).fill("45");
  server.next = "lost";
  await dialog.getByRole("button", { name: "Guardar y seguir" }).click();
  await expect(dialog.getByRole("alert")).toContainText("no se repite");
  await name.fill("Nueva Constructora");
  await dialog.getByRole("textbox", { name: /^Metraje/ }).fill("46");
  await dialog.getByRole("button", { name: "Guardar y seguir" }).click();
  await expect(page.getByRole("heading", { name: "Robles · 46 m²" })).toBeVisible();
  expect(server.units.filter(u => u.project === "Robles").map(u => [u.builder, u.area_m2])).toEqual([["Nueva Constructora", 46]]);
  // La constructora escrita por error, que ya existía, conserva su nombre.
  expect(server.units[3].builder).toBe("Edificar Álamo");

  // Un borrador se puede eliminar del todo.
  await page.getByRole("button", { name: "Eliminar borrador" }).click();
  await page.getByRole("button", { name: "Sí, eliminar" }).click();
  await expect(page.getByText("Robles · 46 m² se eliminó.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Nueva Constructora" })).toHaveCount(0);
});

test("choosing another builder moves the project, and correcting a name is a separate step", async ({ page }, info) => {
  const server = await openUnits(page);
  await page.getByRole("button", { name: /Alba · 60 m²/ }).click();
  const edit = page.getByRole("button", { name: "Editar datos y plano" });
  await edit.click();
  const dialog = page.getByRole("dialog", { name: "Editar datos y plano" }), save = dialog.getByRole("button", { name: "Guardar", exact: true });
  const builder = dialog.getByRole("combobox", { name: /^Constructora/ });
  await expect(builder).toHaveValue("Constructora Uno");
  await expect(builder.locator("option")).toHaveText(["Elige la constructora", "Constructora Uno", "Edificar Álamo", "Nueva constructora…"]);
  await builder.selectOption("Edificar Álamo");
  await expect(dialog.getByText("Al guardar, Alba pasa a Edificar Álamo.")).toBeVisible();
  // Con otra elegida no se ofrece corregir un nombre: no se sabría el de cuál.
  await expect(dialog.getByRole("button", { name: "Corregir el nombre" })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("elegir.png") });
  // Se guardó sin que llegara la respuesta: no es un error.
  server.next = "lost";
  await save.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Edificar Álamo · Publicado")).toBeVisible();
  expect(server.units.map(u => u.builder)).toEqual(["Constructora Uno", "Constructora Uno", "Edificar Álamo", "Edificar Álamo"]);

  // Una que no está en la lista.
  await edit.click();
  await builder.selectOption("Nueva constructora…");
  await expect(save).toBeEnabled();
  await save.click();
  const name = dialog.getByRole("textbox", { name: /^Nombre de la nueva constructora/ });
  await expect(name).toBeFocused();
  await expect(dialog.getByText("Escribe el nombre de la constructora.")).toBeVisible();
  await name.fill("Obras del Sur");
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect(server.units.map(u => u.builder)).toEqual(["Constructora Uno", "Constructora Uno", "Obras del Sur", "Edificar Álamo"]);

  // Corregir el nombre se pide aparte y se puede dejar como estaba.
  await page.getByRole("button", { name: "Todos los proyectos" }).click();
  await page.getByRole("button", { name: /Torre Norte · 56,5 m²/ }).click();
  await edit.click();
  await expect(builder).toBeDisabled();
  await dialog.getByRole("button", { name: "Corregir el nombre" }).click();
  const fixed = dialog.getByRole("textbox", { name: /^Nombre de la constructora/ });
  await expect(fixed).toBeFocused();
  await expect(dialog.getByText("Se corrige en los 2 metrajes de esta constructora.")).toBeVisible();
  await page.screenshot({ path: info.outputPath("corregir.png") });
  await fixed.fill("edificar alamo");
  await save.click();
  await expect(dialog.getByText("Ya hay otra constructora con ese nombre.")).toBeVisible();
  await dialog.getByRole("button", { name: "Dejar el nombre como estaba" }).click();
  await expect(builder).toHaveValue("Constructora Uno");
  await expect(save).toBeDisabled();
  await dialog.getByRole("button", { name: "Corregir el nombre" }).click();
  await fixed.fill("Constructora Primera");
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect(server.units.map(u => u.builder)).toEqual(["Constructora Primera", "Constructora Primera", "Obras del Sur", "Edificar Álamo"]);
});

test("changes of another administrator are never overwritten in silence", async ({ page }) => {
  const server = await openUnits(page);
  await page.getByRole("button", { name: /Faro · 48 m²/ }).click();
  await expect(page.getByText("Faltan en Barranquilla, Bogotá y Medellín.")).toBeVisible();
  await page.getByRole("button", { name: "Editar datos y plano" }).click();
  const dialog = page.getByRole("dialog", { name: "Editar datos y plano" });
  Object.assign(server.units[3], { version: "v2", project: "Faro del Sur" });
  await dialog.getByLabel(/^Referencia del plano/).fill("Tipo B");
  await dialog.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Hay dos versiones de estos datos");
  await expect(dialog.getByRole("alert")).toContainText("Faro del Sur");
  await dialog.getByRole("button", { name: "Usar lo guardado" }).click();
  await expect(dialog.getByRole("combobox", { name: /^Proyecto/ })).toHaveValue("Faro del Sur");
  await dialog.getByLabel(/^Referencia del plano/).fill("Tipo B");
  await page.keyboard.press("Escape");
  await expect(dialog.getByRole("alert")).toContainText("¿Cerrar sin guardar?");
  await dialog.getByRole("button", { name: "Seguir editando" }).click();
  await dialog.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(server.units[3]).toMatchObject({ project: "Faro del Sur", plan_label: "Tipo B" });

  // Otra persona corrigió el nombre de la constructora: seguir con lo de esta pantalla no trae de vuelta el de antes.
  await page.getByRole("button", { name: "Editar datos y plano" }).click();
  Object.assign(server.units[3], { version: "v3", builder: "Edificar Roble" });
  await dialog.getByLabel(/^Referencia del plano/).fill("Tipo C");
  await dialog.getByRole("button", { name: "Guardar", exact: true }).click();
  await dialog.getByRole("button", { name: "Dejar lo de esta pantalla" }).click();
  await expect(dialog.getByRole("combobox", { name: /^Constructora/ })).toHaveValue("Edificar Roble");
  await dialog.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(server.units[3]).toMatchObject({ builder: "Edificar Roble", plan_label: "Tipo C" });

  // Zonas sobre un plano que otra persona cambió mientras tanto.
  await page.getByRole("button", { name: "Editar zonas" }).click();
  server.units[3].plan_path = uid(77) + ".webp";
  await page.getByRole("button", { name: "Guardar zonas" }).click();
  await expect(page.locator(".form-error")).toContainText("Otra persona cambió el plano");
});

test("a file that is not a plan is explained and nothing is lost", async ({ page }) => {
  await openUnits(page);
  await page.getByRole("button", { name: "Nuevo proyecto", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Nuevo proyecto de obra gris" });
  const input = dialog.getByLabel(/Subir plano|Cambiar plano/), alert = dialog.getByRole("alert");
  await input.setInputFiles(pdf(["1 0 0"], true));
  await expect(alert).toContainText("Ese PDF tiene clave");
  await input.setInputFiles({ name: "roto.pdf", mimeType: "application/pdf", buffer: Buffer.from("no soy un pdf") });
  await expect(alert).toContainText("No se pudo abrir ese PDF");
  await input.setInputFiles({ name: "roto.png", mimeType: "image/png", buffer: Buffer.from("no soy una imagen") });
  await expect(alert).toContainText("No se pudo abrir esa imagen");
  await input.setInputFiles({ name: "vacio.png", mimeType: "image/png", buffer: Buffer.alloc(0) });
  await expect(alert).toContainText("Ese archivo está vacío");
  await input.setInputFiles(pdf(["0 0 1"]));
  await expect(dialog.getByRole("img", { name: "Plano que vas a subir" })).toBeVisible();
  await expect(alert).toHaveCount(0);
  // Un archivo malo después de uno bueno no quita el bueno.
  await input.setInputFiles({ name: "roto.pdf", mimeType: "application/pdf", buffer: Buffer.from("no soy un pdf") });
  await expect(alert).toContainText("No se pudo abrir ese PDF");
  await expect(dialog.getByRole("img", { name: "Plano que vas a subir" })).toBeVisible();
  // Los lectores que piden los planos escaneados están publicados junto a la aplicación.
  for (const file of ["wasm/jbig2.wasm", "wasm/openjpeg.wasm", "standard_fonts/LiberationSans-Regular.ttf"])
    expect((await page.request.get("/pdfjs/" + file)).status(), file).toBe(200);
});

test("the search and the screen work on a phone, and an advisor never sees any of it", async ({ page }, info) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const server = await openUnits(page);
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await page.getByLabel("Buscar constructora o proyecto").fill("alamo");
  await expect(page.getByRole("region", { name: "Edificar Álamo" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Constructora Uno" })).toHaveCount(0);
  await page.getByLabel("Buscar constructora o proyecto").fill("zzz");
  await expect(page.getByText("No hay proyectos con ese nombre o metraje.")).toBeVisible();
  await page.getByLabel("Buscar constructora o proyecto").fill("");
  expect(await wide()).toBeLessThanOrEqual(1);
  await page.screenshot({ path: info.outputPath("celular-lista.png"), fullPage: true });
  await page.getByRole("button", { name: /Torre Norte · 52 m²/ }).click();
  await expect(page.getByText("Cocina y Sala.")).toBeVisible();
  expect(await wide()).toBeLessThanOrEqual(1);
  await page.screenshot({ path: info.outputPath("celular-metraje.png"), fullPage: true });
  await page.getByRole("button", { name: "Editar datos y plano" }).click();
  const dialog = page.getByRole("dialog");
  expect(await dialog.locator(".form-body").evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await dialog.screenshot({ path: info.outputPath("celular-ficha.png") });

  const advisor = await page.context().browser()!.newPage();
  server.units.length = 0;
  const other = await open(advisor, "asesor");
  Object.assign(other.units[3], { state: "review" });
  Object.assign(other.units[1], { state: "retired" });
  await expect(advisor.getByRole("heading", { name: "Catálogo de materiales" })).toBeVisible();
  await expect(advisor.getByRole("button", { name: /Proyectos de obra gris|Revisar y editar/ })).toHaveCount(0);
  await advisor.getByRole("navigation", { name: "Navegación principal" }).getByRole("button", { name: "Proyectos" }).click();
  await advisor.getByRole("button", { name: "Nuevo proyecto" }).first().click();
  const create = advisor.getByRole("dialog", { name: "Crear proyecto" });
  await create.getByRole("button", { name: "Obra gris" }).click();
  await expect(create.getByLabel(/^Constructora/).locator("option:not([disabled])")).toHaveText(["Constructora Uno"]);
  await create.getByLabel(/^Constructora/).selectOption({ label: "Constructora Uno" });
  await create.getByLabel(/Proyecto de la constructora/).selectOption({ label: "Torre Norte" });
  await expect(create.getByLabel(/^Metraje/).locator("option:not([disabled])")).toHaveText(["52 m²"]);
  await advisor.close();
});
