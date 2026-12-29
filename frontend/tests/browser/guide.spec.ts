import { expect, test, type Page } from "@playwright/test";

const user = { id: "10000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated",
  email: "asesor@example.test", app_metadata: {}, user_metadata: {}, created_at: "2026-11-18T00:00:00Z" };
const home = { id: "20000000-0000-4000-8000-000000000001", owner_id: user.id, name: "Casa de ejemplo", client: "Cliente de ejemplo",
  city: "Cali", base_date: "2026-12-01", execution_date: "2027-01-12", revision: 1, updated_at: "2026-12-01T12:00:00Z" };
const flat = { ...home, id: "20000000-0000-4000-8000-000000000002", name: "Apartamento de ejemplo", project_type: "obra_gris",
  builder_id: "16000000-0000-4000-8000-000000000001", builder_project_id: "17000000-0000-4000-8000-000000000001", builder_unit_id: "18000000-0000-4000-8000-000000000001" };
const visit = { id: "30000000-0000-4000-8000-000000000001", owner_id: user.id, project_id: home.id, name: "Ambiente 1", space: "Sala",
  width: "4", length: "3", wall_height: "2.4", plumbing: "No", floor: "Bueno", lighting: "Natural", photo_name: "", revision: 1 };
const zone = { ...visit, id: "30000000-0000-4000-8000-000000000002", project_id: flat.id, name: "Sala", width: "", length: "", wall_height: "" };

async function start(page: Page, path = "/", role = "asesor") {
  const failures: string[] = [];
  page.on("pageerror", error => failures.push(error.message));
  await page.route("http://127.0.0.1:54321/**", route => {
    const { pathname, searchParams } = new URL(route.request().url());
    const id = searchParams.get("id");
    const answers: Record<string, unknown> = {
      "/auth/v1/token": { access_token: "t", refresh_token: "r", token_type: "bearer", expires_in: 3600, user },
      "/auth/v1/user": user,
      "/rest/v1/rpc/current_user_role": role,
      "/rest/v1/projects": id ? [home, flat].find(p => id === "eq." + p.id) ?? null : [home, flat],
      "/rest/v1/project_visits": [visit, zone],
      "/rest/v1/builders": [{ id: flat.builder_id, name: "Constructora de ejemplo" }],
      "/rest/v1/builder_projects": [{ id: flat.builder_project_id, builder_id: flat.builder_id, name: "Torre", city: "Cali", plan_group: null }],
      "/rest/v1/builder_project_units": [{ id: flat.builder_unit_id, builder_project_id: flat.builder_project_id, area_m2: 52, plan_path: null, plan_label: null }],
    };
    return route.fulfill({ json: answers[pathname] ?? [] });
  });
  await page.route("**/api/v1/**", route => {
    const { pathname } = new URL(route.request().url());
    if (pathname.endsWith("/catalog/products")) return route.fulfill({ json: { mode: "staging_review", next_offset: null, total: 0, items: [] } });
    if (pathname.endsWith("/rooms/sync")) return route.fulfill({ json: { rooms: {}, waiting: [] } });
    if (pathname.endsWith("/renders")) return route.fulfill({ json: { enabled: false, budget_available: true, items: [] } });
    if (pathname.endsWith("/configuration") || pathname.includes("/drafts/")) return route.fulfill({ json: { record: null, photo_url: null } });
    if (pathname.includes("/admin/workspace/")) return route.fulfill({ json: { items: [], next_offset: null } });
    if (pathname.endsWith("/quotations/summary")) return route.fulfill({ json: { projects: 2, issued: 0, issued_this_month: 0, latest: null } });
    if (pathname.endsWith("/quotations") || pathname.endsWith("/admin/users")) return route.fulfill({ json: [] });
    return route.fulfill({ json: {} });
  });
  await page.goto(path);
  await page.getByLabel("Correo", { exact: true }).fill(user.email);
  await page.getByLabel("Contraseña", { exact: true }).fill("local-test-only");
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(page.getByRole("navigation", { name: "Navegación principal" })).toBeVisible();
  return failures;
}
const guide = (page: Page) => page.getByRole("dialog", { name: "Guía de uso" });
const chapter = (page: Page, name: string) => guide(page).getByRole("heading", { level: 3, name, exact: true });
async function openGuide(page: Page) {
  const menu = page.getByRole("button", { name: "Menú", exact: true });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole("button", { name: "Guía de uso" }).click();
  await expect(guide(page)).toBeVisible();
}
const closeGuide = async (page: Page) => {
  await guide(page).getByRole("button", { name: "Cerrar guía" }).click();
  await expect(guide(page)).toHaveCount(0);
};

test("the guide opens on the chapter of each screen and closing it changes nothing", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const failures = await start(page);
  await openGuide(page);
  await expect(chapter(page, "Antes de empezar")).toBeVisible();
  await expect(guide(page).getByRole("button", { name: "Cerrar guía" })).toBeFocused();
  await closeGuide(page);
  await expect(page.getByRole("button", { name: "Guía de uso" })).toBeFocused();
  const sections = page.getByRole("navigation", { name: "Navegación principal" });
  for (const [view, title] of [["Proyectos", "Crear el proyecto"], ["Catálogo", "Elegir los acabados"], ["Cotizaciones", "Precios, descuento e IVA"]]) {
    await sections.getByRole("button", { name: view }).click();
    await openGuide(page);
    await expect(chapter(page, title)).toBeVisible();
    await closeGuide(page);
  }
  await page.getByRole("button", { name: "Mi cuenta" }).click();
  await openGuide(page);
  await expect(chapter(page, "Mi cuenta")).toBeVisible();
  await guide(page).getByRole("button", { name: "Ir a Mi cuenta" }).click();
  await expect(guide(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Mi cuenta" })).toBeVisible();
  // Dentro de un proyecto depende de la pestaña abierta, y al cerrar todo sigue igual.
  await page.goto(`/?view=Proyectos&project=${home.id}&room=${visit.id}`);
  const width = page.getByLabel("Ancho del espacio en metros");
  await width.fill("5,25");
  await openGuide(page);
  await expect(chapter(page, "Ambientes y medidas")).toBeVisible();
  await closeGuide(page);
  await expect(width).toHaveValue("5,25");
  await page.getByRole("button", { name: "Render con IA" }).click();
  await openGuide(page);
  await expect(chapter(page, "Mostrar cómo quedaría")).toBeVisible();
  await closeGuide(page);
  await expect(page).toHaveURL(new RegExp(`project=${home.id}`));
  expect(failures).toEqual([]);
});

test("Back and Escape close the guide without leaving the screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const failures = await start(page, "/?view=Proyectos");
  await expect(page.getByRole("heading", { level: 1, name: "Proyectos" })).toBeVisible();
  await openGuide(page);
  await page.goBack();
  await expect(guide(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Proyectos" })).toBeVisible();
  await openGuide(page);
  // Dos veces seguidas: solo se cierra la guía, no se retrocede otra pantalla.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(guide(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Proyectos" })).toBeVisible();
  await expect(page).toHaveURL(/view=Proyectos/);
  expect(failures).toEqual([]);
});

test("search finds a section with or without accents and recovers when nothing matches", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const failures = await start(page);
  await openGuide(page);
  const field = guide(page).getByRole("searchbox", { name: "Buscar en la guía" });
  await field.fill("sin precio");
  await expect(guide(page).getByRole("status")).toContainText(/resultados para “sin precio”/);
  await guide(page).getByRole("button", { name: /Al cotizar/ }).first().click();
  await expect(chapter(page, "Si algo no sale")).toBeVisible();
  await expect(guide(page).getByRole("heading", { name: "Al cotizar" })).toBeInViewport();
  await guide(page).getByRole("button", { name: "Volver a los resultados" }).click();
  await expect(guide(page).getByRole("status")).toContainText("sin precio");
  await field.fill("emision pdf");
  await expect(guide(page).getByRole("status")).not.toContainText("Sin resultados");
  await field.fill("zzzz");
  await expect(guide(page).getByRole("status")).toHaveText("Sin resultados para “zzzz”");
  await guide(page).getByRole("button", { name: "Ver los avisos más comunes" }).click();
  await expect(chapter(page, "Si algo no sale")).toBeVisible();
  // Escape borra lo buscado antes de cerrar.
  await field.fill("iva");
  await page.keyboard.press("Escape");
  await expect(field).toHaveValue("");
  await expect(guide(page)).toBeVisible();
  // Lo de administradores no aparece para un asesor.
  await field.fill("crear usuario");
  await expect(guide(page).getByRole("button", { name: /Catálogo, planos y equipo/ })).toHaveCount(0);
  expect(failures).toEqual([]);
});

test("each chapter leads to its screen, with and without an open project", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const failures = await start(page);
  const index = guide(page).getByRole("navigation", { name: "Capítulos de la guía" });
  const go = async (title: string, action: string) => {
    await openGuide(page);
    await index.getByRole("button", { name: title }).click();
    await expect(chapter(page, title)).toBeFocused();
    await guide(page).getByRole("button", { name: action, exact: true }).click();
    await expect(guide(page)).toHaveCount(0);
  };
  await go("Elegir los acabados", "Ir a Proyectos");
  await expect(page.getByRole("heading", { level: 1, name: "Proyectos" })).toBeVisible();
  await go("Emitir y entregar", "Ver las emitidas");
  await expect(page).toHaveURL(/quotesTab=issued/);
  await expect(page.getByRole("button", { name: /^Emitidas/ })).toHaveAttribute("aria-pressed", "true");
  await go("Precios, descuento e IVA", "Ir a Cotizaciones");
  await expect(page.getByRole("button", { name: /^Por preparar/ })).toHaveAttribute("aria-pressed", "true");

  await page.goto(`/?view=Proyectos&project=${home.id}&room=${visit.id}`);
  const tasks = page.getByRole("group", { name: "Tareas del ambiente" });
  await expect(tasks).toBeVisible();
  await go("Elegir los acabados", "Ir a los acabados");
  await expect(tasks.getByRole("button", { name: "Foto y materiales" })).toHaveAttribute("aria-pressed", "true");
  await expect(tasks).toBeInViewport();
  await go("Precios, descuento e IVA", "Ir a la cotización");
  await expect(page).toHaveURL(/step=quote/);
  // Desde la cotización vuelve al ambiente, y la misma pestaña se puede pedir otra vez.
  await go("Ambientes y medidas", "Ir a las medidas");
  await expect(page.getByLabel("Ancho del espacio en metros")).toBeVisible();
  await tasks.getByRole("button", { name: "Render con IA" }).click();
  await go("Ambientes y medidas", "Ir a las medidas");
  await expect(tasks.getByRole("button", { name: "Medidas y condiciones" })).toHaveAttribute("aria-pressed", "true");

  // Obra gris no tiene medidas: el capítulo lleva al plano.
  await page.goto(`/?view=Proyectos&project=${flat.id}&room=${zone.id}`);
  await expect(page.getByRole("heading", { name: "Plano del apartamento" })).toBeVisible();
  await openGuide(page);
  await expect(chapter(page, "Elegir los acabados")).toBeVisible();
  await closeGuide(page);
  await go("Ambientes y medidas", "Ir al plano");
  await expect(page.locator("#project-plan")).toBeFocused();
  expect(failures).toEqual([]);
});

test("administrators get their own chapter from Catálogo and Ajustes", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const failures = await start(page, "/?view=Cat%C3%A1logo", "administrador");
  await openGuide(page);
  await expect(chapter(page, "Catálogo, planos y equipo")).toBeVisible();
  await guide(page).getByRole("button", { name: "Ir a Ajustes" }).click();
  await expect(page.getByRole("heading", { name: "Ajustes del espacio" })).toBeVisible();
  expect(failures).toEqual([]);
});

for (const [name, width, height] of [["phone", 360, 740], ["tablet", 820, 1180], ["desktop", 1280, 800]] as const)
  test(`every chapter reads well on a ${name}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    const failures = await start(page, "/", "administrador");
    await openGuide(page);
    const toggle = guide(page).getByRole("button", { name: /Índice/ });
    const index = guide(page).getByRole("navigation", { name: "Capítulos de la guía" });
    if (width < 1024) {
      await expect(index).toBeHidden();
      await toggle.click();
      await expect(index).toBeVisible();
      await page.screenshot({ path: info.outputPath("indice.png") });
      await index.getByRole("button", { name: "Antes de empezar" }).click();
      await expect(index).toBeHidden();
    } else {
      await expect(toggle).toBeHidden();
      await expect(index).toBeVisible();
    }
    for (let n = 1; ; n++) {
      const article = guide(page).getByRole("article");
      const title = await article.getByRole("heading", { level: 3 }).innerText();
      const wide = await article.evaluate(node => {
        const limit = document.documentElement.clientWidth;
        const body = node.parentElement!;
        return [...node.querySelectorAll("*")].filter(el => el.getBoundingClientRect().right > limit + 1).map(el => el.tagName + " " + el.textContent?.slice(0, 40))
          .concat(body.scrollWidth > body.clientWidth ? ["El capítulo se desplaza de lado"] : []);
      });
      expect(wide, title).toEqual([]);
      const small = await article.getByRole("button").evaluateAll(list => list.filter(b => b.getBoundingClientRect().height < 40).map(b => b.textContent));
      expect(small, title).toEqual([]);
      // Las imágenes se cargan al acercarse: todas deben llegar.
      for (const image of await article.locator("img").all()) {
        await image.scrollIntoViewIfNeeded();
        await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth), { message: title }).toBeGreaterThan(0);
      }
      const next = article.getByRole("button", { name: /^Siguiente/ });
      if (!await next.count()) { expect(n).toBe(14); break; }
      await next.click();
      await expect(article.getByRole("heading", { level: 3 })).toBeFocused();
      await expect(article.getByRole("heading", { level: 3 })).toBeInViewport();
    }
    expect(failures).toEqual([]);
  });

test("pictures open large and closing them returns to the guide", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await start(page);
  await openGuide(page);
  const picture = guide(page).getByRole("button", { name: /^Ampliar/ }).first();
  await picture.click();
  const close = page.getByRole("button", { name: "Cerrar la foto" });
  await expect(close).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(close).toHaveCount(0);
  await expect(guide(page)).toBeVisible();
  await expect(picture).toBeFocused();
});
