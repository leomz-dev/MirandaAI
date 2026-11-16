import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  const records = new Map<string, any>();
  await page.route("**/api/v1/drafts/**", (route) => {
    const key = new URL(route.request().url()).pathname;
    if (route.request().method() === "GET")
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          record: records.get(key) ?? null,
          reference_urls: {},
        }),
      });
    const input = route.request().postDataJSON();
    const old = records.get(key);
    if (old && old.revision !== input.expected_revision)
      return route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({
          error: { code: "PRIVATE_DRAFT_REVISION_CONFLICT" },
        }),
      });
    const record = {
      revision: (old?.revision ?? 0) + 1,
      payload: input.payload,
    };
    records.set(key, record);
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ record }),
    });
  });
});

test("Auth, create, partial retry, refresh, conflict resolution and logout (mock API)", async ({
  page,
}) => {
  const user = {
    id: "00000000-0000-4000-8000-000000000001",
    email: "local@example.test",
    aud: "authenticated",
    role: "authenticated",
    app_metadata: {},
    user_metadata: {},
    created_at: "2026-11-18T00:00:00Z",
  };
  const rows: Record<string, Record<string, any>> = {
    projects: {},
    project_visits: {},
  };
  let failVisit = true;
  const methods: string[] = [];
  let configuration: any = null;
  await page.route("**/api/v1/catalog/products*", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        items: [
          {
            id: "90000000-0000-4000-8000-000000000001:2",
            sku: "PIS-TEST",
            name: "Piso de prueba",
            images: [],
          },
        ],
        next_offset: null,
      }),
    }),
  );
  await page.route("**/api/v1/rooms/**", (route) => {
    if (route.request().method() === "POST") {
      const d = route.request().postDataJSON();
      configuration = {
        revision: 1,
        source_revision: d.source_revision,
        snapshot: { photo_key: d.photo_key, selection: d.selection },
      };
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ record: configuration, photo_url: null }),
      });
    }
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ record: configuration, photo_url: null }),
    });
  });
  await page.route("http://127.0.0.1:54321/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const send = (data: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(data),
      });
    if (url.pathname.includes("/auth/v1/token"))
      return send({
        access_token: "test-access-token-not-a-secret",
        refresh_token: "test-refresh-token",
        token_type: "bearer",
        expires_in: 3600,
        user,
      });
    if (url.pathname.endsWith("/auth/v1/user")) return send(user);
    if (url.pathname.includes("/auth/v1/logout")) return send({});
    methods.push(request.method());
    expect(request.headers().authorization).toBe(
      "Bearer test-access-token-not-a-secret",
    );
    const table = url.pathname.split("/").at(-1)!;
    if (url.pathname.includes("/rpc/")) {
      const args = request.postDataJSON();
      const kind =
        table === "save_project_draft" ? "projects" : "project_visits";
      const id = args.p_project_id ?? args.p_visit_id;
      const row = rows[kind][id];
      const payload = Object.fromEntries(
        Object.entries(args)
          .filter(
            ([k]) =>
              !["p_project_id", "p_visit_id", "p_expected_revision"].includes(
                k,
              ),
          )
          .map(([k, v]) => [k.slice(2), v]),
      );
      if (row.revision !== args.p_expected_revision)
        return send({
          status: "revision_conflict",
          current_revision: row.revision,
        });
      rows[kind][id] = { ...row, ...payload, revision: row.revision + 1 };
      return send({ status: "updated", record: rows[kind][id] });
    }
    if (request.method() === "POST") {
      expect(request.headers().prefer).toContain(
        "resolution=ignore-duplicates",
      );
      const payload = request.postDataJSON();
      if (table === "project_visits" && failVisit) {
        failVisit = false;
        return send({ code: "test_unavailable" }, 503);
      }
      rows[table][payload.id] ??= {
        ...payload,
        revision: 1,
        updated_at: "2026-11-18T12:00:00Z",
      };
      return send(null, 201);
    }
    const id = url.searchParams.get("id")?.replace("eq.", "");
    if (id) return send(rows[table][id]);
    const projectId = url.searchParams
      .get("project_id")
      ?.replace("eq.", "")
      .replace(/^in\.\(/, "")
      .replace(/\)$/, "");
    return send(
      Object.values(rows[table]).filter(
        (r) => !projectId || r.project_id === projectId,
      ),
    );
  });
  await page.goto("/");
  await page.getByLabel("Correo", { exact: true }).fill(user.email);
  await page
    .getByLabel("Contraseña", { exact: true })
    .fill("local-test-password");
  await page
    .getByRole("button", { name: "Iniciar sesión", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Nuevo proyecto", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Nombre del proyecto")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(
    dialog.getByRole("button", { name: "Cerrar", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(
    dialog.getByRole("button", { name: "Crear proyecto" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(
    page.getByRole("button", { name: "Nuevo proyecto", exact: true }),
  ).toBeFocused();
  await page
    .getByRole("button", { name: "Nuevo proyecto", exact: true })
    .click();
  await dialog.getByLabel("Nombre del proyecto").fill("Prueba local");
  await dialog.getByLabel("Cliente", { exact: true }).fill("Cliente ficticio");
  await dialog.getByLabel("Ciudad", { exact: true }).fill("Bogotá");
  await dialog.getByLabel("Fecha prevista de ejecución").fill("2028-06-01");
  await dialog.getByRole("button", { name: "Crear proyecto" }).click();
  await expect(page).toHaveURL(/project=/);
  await page.getByLabel("Altura del muro del espacio en metros").fill("2.4");
  await expect(
    page.getByRole("heading", { name: "Prepara las imágenes para IA" }),
  ).toBeVisible();
  await page.screenshot({ path: "test-results/workspace.png", fullPage: true });
  await page
    .getByRole("button", { name: "Guardar cambios en servidor" })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "No se pudo completar" }),
  ).toBeVisible();
  expect(Object.keys(rows.projects)).toHaveLength(1);
  expect(Object.keys(rows.project_visits)).toHaveLength(0);
  await page
    .getByRole("button", { name: "Guardar cambios en servidor" })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Guardado confirmado" }),
  ).toBeVisible();
  const visitId = Object.keys(rows.project_visits)[0];
  expect(rows.project_visits[visitId].wall_height).toBe("2.4");
  const configurator = page.getByRole("region", {
    name: "Configuración persistente del ambiente",
  });
  await configurator
    .getByRole("button", { name: "Buscar referencias", exact: true })
    .click();
  await configurator
    .getByRole("button", { name: "Añadir al ambiente" })
    .click();
  await configurator
    .getByLabel("Zona de aplicación", { exact: true })
    .fill("piso");
  await configurator.getByLabel("Cantidad", { exact: true }).fill("3");
  await configurator
    .getByRole("button", { name: "Guardar configuración", exact: true })
    .click();
  await expect(configurator.getByRole("status")).toContainText(
    "Configuración confirmada",
  );
  expect(configuration.snapshot.selection[0].quantity).toBe("3");
  await page.reload();
  await page
    .getByRole("button", { name: "Cargar listado del servidor" })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Listado actualizado" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Prueba local", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Altura del muro del espacio en metros"),
  ).toHaveValue("2.4");
  await expect(
    page
      .getByRole("region", { name: "Configuración persistente del ambiente" })
      .getByLabel("Cantidad", { exact: true }),
  ).toHaveValue("3");
  await page.getByLabel("Altura del muro del espacio en metros").fill("2.8");
  rows.project_visits[visitId].revision += 1;
  rows.project_visits[visitId].wall_height = "3.0";
  await page
    .getByRole("button", { name: "Guardar cambios en servidor" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Comparar conflicto antes de guardar" }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Altura del muro del espacio en metros"),
  ).toHaveValue("2.8");
  await page
    .getByRole("button", { name: "Conservar mi edición sobre esta revisión" })
    .click();
  await page
    .getByRole("button", { name: "Guardar cambios en servidor" })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Guardado confirmado" }),
  ).toBeVisible();
  expect(rows.project_visits[visitId].wall_height).toBe("2.8");
  expect(methods).not.toContain("PATCH");
  await page.getByText("Opciones", { exact: true }).click();
  await page
    .getByRole("button", { name: "Cerrar sesión", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Iniciar sesión" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Prueba local" })).toHaveCount(
    0,
  );
});

test("HTTP capabilities and unauthenticated endpoint isolation", async ({
  request,
}) => {
  const capabilities = await request.get("/api/v1/capabilities");
  expect(capabilities.status()).toBe(200);
  expect((await capabilities.json()).pricing_basis).toBe("execution_date");
  const calls = await Promise.all(
    Array.from({ length: 15 }, () => request.get("/api/v1/catalog/products")),
  );
  expect(calls.every((r) => r.status() === 401)).toBeTruthy();
});

test("catalogue modes, accessible editor, COP, inclusive dates and failed-save recovery", async ({
  page,
}) => {
  const user = {
    id: "00000000-0000-4000-8000-000000000002",
    email: "catalog@example.test",
    aud: "authenticated",
    role: "authenticated",
    app_metadata: {},
    user_metadata: {},
    created_at: "2026-11-18T00:00:00Z",
  };
  const product = {
    id: "90000000-0000-4000-8000-000000000001:2",
    sku: "PIS-TEST",
    name: "Piso claro",
    category: "Piso",
    material: "Porcelanato",
    finish: "Mate",
    description: "Porcelanato mate",
    revision: 0,
    prices: [],
    images: [],
  };
  let submitted: any = null;
  let fail = true;
  await page.route("http://127.0.0.1:54321/**", (route) => {
    const url = route.request().url();
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(
        url.includes("/auth/v1/token")
          ? {
              access_token: "test-token",
              refresh_token: "test-refresh",
              token_type: "bearer",
              expires_in: 3600,
              user,
            }
          : url.includes("/auth/v1/user")
            ? user
            : [],
      ),
    });
  });
  await page.route("**/api/v1/catalog/products*", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        items: [product],
        next_offset: null,
        total: 1,
        facets: {
          category: ["Piso"],
          material: ["Porcelanato"],
          finish: ["Mate"],
        },
      }),
    }),
  );
  await page.route("**/api/v1/drafts/catalog_product/**", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ record: null }),
      });
    const requestDraft = route.request().postDataJSON();
    submitted = {
      draft: {
        ...requestDraft.payload,
        revision: requestDraft.expected_revision,
      },
    };
    if (fail) {
      fail = false;
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "BACKEND_UNAVAILABLE" }),
      });
    }
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        record: { payload: submitted.draft, revision: 1 },
      }),
    });
  });
  await page.goto("/?view=Cat%C3%A1logo");
  await page.getByLabel("Correo", { exact: true }).fill(user.email);
  await page
    .getByLabel("Contraseña", { exact: true })
    .fill("local-test-password");
  await page
    .getByRole("button", { name: "Iniciar sesión", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Catálogo de materiales" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Editar ficha y precios" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Ver ficha e imágenes" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Revisar y editar", exact: true })
    .click();
  await page.getByRole("button", { name: "Editar ficha y precios" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Nombre", { exact: true })).toBeFocused();
  await dialog.getByRole("button", { name: "Añadir vigencia" }).click();
  await dialog
    .getByRole("button", { name: "Guardar ahora en Supabase" })
    .click();
  await expect(dialog.getByLabel("Ciudad", { exact: true })).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await dialog.getByLabel("Ciudad", { exact: true }).fill("Bogotá");
  await dialog.getByLabel("Precio base (COP)").fill("85.000");
  await dialog.getByLabel("Desde", { exact: true }).fill("2028-01-01");
  await dialog.getByLabel("Válido hasta (incluido)").fill("2028-12-31");
  await dialog
    .getByRole("button", { name: "Guardar ahora en Supabase" })
    .click();
  await expect(dialog.getByRole("status")).toContainText("conserva");
  await expect(dialog.getByLabel("Precio base (COP)")).toHaveValue("85.000");
  expect(submitted.draft.prices[0].amount_cop).toBe("85000");
  expect(submitted.draft.prices[0].valid_until).toBe("2029-01-01");
  await dialog
    .getByRole("button", { name: "Guardar ahora en Supabase" })
    .click();
  await expect(dialog.getByRole("status")).toContainText("confirmado");
  await dialog.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page.getByRole("button", { name: "Filtrar y ordenar" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Filtrar y ordenar" }).click();
  await page.getByLabel("Categoría", { exact: true }).selectOption("Piso");
  await expect(page.getByLabel("Categoría", { exact: true })).toHaveValue(
    "Piso",
  );
  await page.getByRole("button", { name: "Proyectos", exact: true }).click();
  await expect(page).toHaveURL(/view=Proyectos/);
  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "Catálogo de materiales" }),
  ).toBeVisible();
});

test("direct project link loads an owned project outside the first list page", async ({
  page,
}) => {
  const user = {
    id: "00000000-0000-4000-8000-000000000003",
    email: "link@example.test",
    aud: "authenticated",
    role: "authenticated",
    app_metadata: {},
    user_metadata: {},
    created_at: "2026-11-18T00:00:00Z",
  };
  const id = "70000000-0000-4000-8000-000000000001";
  const room = "70000000-0000-4000-8000-000000000002";
  const project = {
    id,
    owner_id: user.id,
    name: "Proyecto del enlace",
    client: "Cliente ficticio",
    city: "Bogotá",
    base_date: "2026-11-23",
    execution_date: "2028-06-01",
    revision: 1,
    updated_at: "2026-11-23T12:00:00Z",
  };
  await page.route("http://127.0.0.1:54321/**", (route) => {
    const url = new URL(route.request().url());
    let data: unknown = [];
    if (url.pathname.includes("/auth/v1/token"))
      data = {
        access_token: "test-token",
        refresh_token: "test-refresh",
        token_type: "bearer",
        expires_in: 3600,
        user,
      };
    else if (url.pathname.endsWith("/auth/v1/user")) data = user;
    else if (
      url.pathname.endsWith("/projects") &&
      url.searchParams.get("id") === `eq.${id}`
    )
      data = project;
    else if (url.pathname.endsWith("/project_visits"))
      data = [
        {
          id: room,
          owner_id: user.id,
          project_id: id,
          name: "Ambiente 1",
          space: "Cocina",
          width: "3",
          length: "4",
          wall_height: "2.4",
          plumbing: "Sí",
          floor: "Bueno",
          lighting: "Natural",
          photo_name: "",
          revision: 1,
        },
      ];
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(data),
    });
  });
  await page.route("**/api/v1/rooms/**", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ record: null, photo_url: null }),
    }),
  );
  await page.goto(`/?view=Proyectos&project=${id}&room=${room}`);
  await page.getByLabel("Correo", { exact: true }).fill(user.email);
  await page
    .getByLabel("Contraseña", { exact: true })
    .fill("local-test-password");
  await page
    .getByRole("button", { name: "Iniciar sesión", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Proyecto del enlace", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Altura del muro del espacio en metros"),
  ).toHaveValue("2.4");
});
