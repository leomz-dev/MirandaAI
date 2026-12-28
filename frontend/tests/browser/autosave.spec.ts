import { test, expect } from "@playwright/test";
test("newest backup, autosave while typing, CAS pause, room configuration and image instructions", async ({
  page,
}) => {
  const owner = "00000000-0000-4000-8000-000000000005",
    pid = "80000000-0000-4000-8000-000000000001",
    vid = "80000000-0000-4000-8000-000000000002";
  const user = {
    id: owner,
    email: "autosave@example.test",
    aud: "authenticated",
    role: "authenticated",
    app_metadata: {},
    user_metadata: {},
    created_at: "2026-11-23T00:00:00Z",
  };
  const project = {
    id: pid,
    owner_id: owner,
    name: "Auto project",
    client: "Cliente ficticio",
    city: "Bogotá",
    base_date: "2026-11-23",
    execution_date: "2028-01-01",
    revision: 1,
    updated_at: "2026-11-23T00:00:00Z",
  };
  let visit: any = {
    id: vid,
    owner_id: owner,
    project_id: pid,
    name: "Ambiente 1",
    space: "Cocina",
    width: "2",
    length: "3",
    wall_height: "2.4",
    plumbing: "Sí",
    floor: "Bueno",
    lighting: "Natural",
    photo_name: "",
    revision: 1,
  };
  const local = {
    id: pid,
    name: project.name,
    client: project.client,
    city: project.city,
    date: project.base_date,
    executionDate: project.execution_date,
    updatedAt: project.updated_at,
    revision: 1,
    dirty: false,
    visits: [
      {
        id: vid,
        name: "Ambiente 1",
        space: "Cocina",
        width: "2",
        length: "3",
        wallHeight: "2.4",
        plumbing: "Sí",
        floor: "Bueno",
        lighting: "Natural",
        photoName: "",
        revision: 1,
        dirty: false,
      },
    ],
  };
  await page.addInitScript(
    ({ owner, local }) => {
      if (localStorage.getItem("test-backup-seeded")) return;
      localStorage.setItem("test-backup-seeded", "1");
      sessionStorage.setItem("miranda-tab", "old-tab");
      localStorage.setItem(
        `miranda-drafts-v2:${owner}:old-tab`,
        JSON.stringify([local]),
      );
      local.visits[0].width = "4";
      local.visits[0].dirty = true;
      localStorage.setItem(
        `miranda-drafts-v3:${owner}:new-tab`,
        JSON.stringify({ version: 3, savedAt: Date.now(), projects: [local] }),
      );
    },
    { owner, local },
  );
  let release: () => void = () => {};
  let held = false;
  let writes = 0;
  let roomRecord: any = null;
  let planRecord: any = null;
  await page.route("**/api/v1/drafts/image_plan/**", (route) => {
    if (route.request().method() === "POST") {
      const d = route.request().postDataJSON();
      planRecord = { revision: 1, payload: d.payload };
    }
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ record: planRecord }),
    });
  });
  await page.route("**/api/v1/catalog/products*", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        items: [
          {
            id: "90000000-0000-4000-8000-000000000001:2",
            sku: "PIS-TEST",
            name: "Piso",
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
      roomRecord = {
        revision: 1,
        source_revision: d.source_revision,
        snapshot: { selection: d.selection, photo_key: d.photo_key },
      };
    }
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ record: roomRecord, photo_url: null }),
    });
  });
  await page.route("http://127.0.0.1:54321/**", async (route) => {
    const url = new URL(route.request().url());
    const send = (data: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(data),
      });
    if (url.pathname.includes("/auth/v1/token"))
      return send({
        access_token: "test-token",
        refresh_token: "test-refresh",
        token_type: "bearer",
        expires_in: 3600,
        user,
      });
    if (url.pathname.endsWith("/auth/v1/user")) return send(user);
    if (url.pathname.endsWith("/rpc/current_user_role")) return send("asesor");
    if (url.pathname.includes("/rpc/save_project_visit_draft")) {
      writes++;
      const d = route.request().postDataJSON();
      if (d.p_expected_revision !== visit.revision)
        return send({
          status: "revision_conflict",
          current_revision: visit.revision,
        });
      const saved = {
        ...visit,
        width: d.p_width,
        revision: visit.revision + 1,
      };
      if (writes === 1) {
        held = true;
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      }
      visit = saved;
      return send({ status: "updated", record: saved });
    }
    if (url.pathname.endsWith("/projects"))
      return send(url.searchParams.has("id") ? project : [project]);
    if (url.pathname.endsWith("/project_visits"))
      return send(url.searchParams.has("id") ? visit : [visit]);
    return send([]);
  });
  await page.route("**/api/v1/rooms/*/renders", (route) =>
    route.fulfill({ json: { enabled: false, budget_available: true, items: [] } }),
  );
  await page.goto(`/?view=Proyectos&project=${pid}&room=${vid}`);
  await page.getByLabel("Correo", { exact: true }).fill(user.email);
  await page
    .getByLabel("Contraseña", { exact: true })
    .fill("local-test-password");
  await page
    .getByRole("button", { name: "Iniciar sesión", exact: true })
    .click();
  const width = page.getByLabel("Ancho del espacio en metros");
  await expect(width).toHaveValue("4");
  await expect.poll(() => held).toBe(true);
  await expect(width).toBeEnabled();
  await width.fill("6");
  release();
  await expect.poll(() => visit.width).toBe("6");
  expect(visit.revision).toBe(3);
  visit.revision = 4;
  visit.width = "8";
  await width.fill("7");
  await expect(
    page.getByRole("heading", { name: "El ambiente «Ambiente 1» del proyecto «Auto project» se cambió desde otro dispositivo" }),
  ).toBeVisible();
  await expect(width).toHaveValue("7");
  await page
    .getByRole("button", { name: "Dejar lo de esta pantalla" })
    .click();
  await expect.poll(() => visit.width).toBe("7");
  await page.getByRole("button",{name:"Foto y materiales",exact:true}).click();
  const room = page.getByRole("region", {
    name: "Acabados de Cocina",
  });
  await room
    .getByRole("button", { name: "Buscar referencias", exact: true })
    .click();
  await room.getByRole("button", { name: "Añadir al ambiente" }).click();
  const detail = page.getByRole("dialog", { name: "Piso", exact: true });
  await detail.getByLabel("Zona de aplicación", { exact: true }).fill("piso");
  await detail.getByLabel("Cantidad", { exact: true }).fill("3");
  await detail.getByRole("button", { name: "Listo" }).click();
  await expect
    .poll(() => roomRecord?.snapshot.selection[0]?.quantity)
    .toBe("3");
  await page.getByRole("button",{name:"Render con IA",exact:true}).click();
  await page
    .getByLabel("Indicaciones para la IA", { exact: true })
    .fill("Conservar cámara y renovar acabados.");
  await expect
    .poll(() => planRecord?.payload.instructions)
    .toBe("Conservar cámara y renovar acabados.");
  await page.reload();
  await expect(page.getByRole("button",{name:"Render con IA",exact:true})).toHaveAttribute("aria-pressed","true");
  await page.getByRole("button",{name:"Medidas y condiciones",exact:true}).click();
  await expect(width).toHaveValue("7");
  await page.getByRole("button",{name:"Foto y materiales",exact:true}).click();
  await room.getByRole("region", { name: /Materiales elegidos/ }).getByRole("button", { name: /Piso/ }).click();
  await expect(detail.getByLabel("Cantidad", { exact: true })).toHaveValue("3");
  await detail.getByRole("button", { name: "Listo" }).click();
  await page.getByRole("button",{name:"Render con IA",exact:true}).click();
  await expect(
    page.getByLabel("Indicaciones para la IA", { exact: true }),
  ).toHaveValue("Conservar cámara y renovar acabados.");
});
