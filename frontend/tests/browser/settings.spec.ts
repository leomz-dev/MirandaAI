import { expect, test, type Page } from "@playwright/test";

async function settings(page: Page, failStatus = false, failRemoval = false) {
  const admin = {id:"00000000-0000-4000-8000-000000000001", email:"lina.martinez@example.test", role:"authenticated", app_metadata:{}, user_metadata:{}};
  const members = [
    {id:admin.id, email:admin.email, role:"administrador", pending:false},
    {id:"00000000-0000-4000-8000-000000000002", email:"andres.rios@example.test", role:"asesor", pending:false},
    {id:"00000000-0000-4000-8000-000000000003", email:"sara.perez@example.test", role:"asesor", pending:true},
  ];
  const changes: string[] = [];
  await page.route("http://127.0.0.1:54321/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/token")) return route.fulfill({json:{access_token:"local-test", refresh_token:"local-refresh",
      token_type:"bearer",expires_in:3600,user:admin}});
    if (path.endsWith("/current_user_role"))
      return route.fulfill({contentType:"application/json",body:JSON.stringify("administrador")});
    return route.fulfill({json:path.endsWith("/user") ? admin : []});
  });
  await page.route("**/api/v1/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/admin/users")) return route.fulfill({json:members});
    if (path.endsWith("/admin/users/invite")) {
      const invite = route.request().postDataJSON();
      expect(invite).toEqual({email:"maria.vera@example.test",role:"asesor",delivery:"email"});
      members.push({id:"00000000-0000-4000-8000-000000000004",email:invite.email,role:invite.role,pending:true});
      return route.fulfill({json:{role:invite.role}});
    }
    if (path.endsWith("/admin/users/remove")) {
      const input = route.request().postDataJSON();
      const index = members.findIndex(member => member.id === input.user_id);
      expect(index).toBeGreaterThan(0);
      const {id, email, role, pending} = members[index];
      expect(input).toEqual({ user_id: id, email, role, pending });
      changes.push(email);
      if (failRemoval) {
        failRemoval = false;
        Object.assign(members[index], {removing:true, pending:false});
        return route.fulfill({status:503, json:{error:{code:"REMOVAL_PENDING"}}});
      }
      members.splice(index, 1);
      return route.fulfill({json:{status:"removed"}});
    }
    if (path.endsWith("/admin/users/role")) {
      const {user_id, role} = route.request().postDataJSON();
      expect(user_id).toEqual(members[1].id);
      changes.push(role);
      members[1].role = role;
      return route.fulfill({json:{role}});
    }
    if (path.endsWith("/capabilities")) {
      if (failStatus) {
        failStatus = false;
        return route.fulfill({status:503, json:{error:{code:"BACKEND_UNAVAILABLE"}}});
      }
      return route.fulfill({json:{drafts:true,room_photos:true,quotations:true,catalog_review:true,
        visual_search:false,render_jobs:false}});
    }
    if (path.endsWith("/quotations/summary")) return route.fulfill({json:{projects:0,issued:0,issued_this_month:0,latest:null}});
    if (path.endsWith("/rooms/progress")) return route.fulfill({json:{}});
    if (path.endsWith("/admin/workspace/projects")) return route.fulfill({json:{items:[],next_offset:null}});
    throw new Error("Unexpected request "+path);
  });
  await page.goto("/?view=Ajustes");
  await page.getByLabel("Correo", {exact:true}).fill(admin.email);
  await page.getByLabel("Contraseña", {exact:true}).fill("local-test-only");
  await page.getByRole("button", {name:"Iniciar sesión"}).click();
  await expect(page.getByRole("heading", {name:"Ajustes del espacio"})).toBeVisible();
  await expect(page.getByText("3 cuentas",{exact:true})).toBeVisible();
  return changes;
}

test("settings keep admin actions available during a service error and retry", async ({page}) => {
  await settings(page,true);
  const status = page.getByRole("region",{name:"Estado del sistema"});
  await expect(status.getByRole("alert")).toBeVisible();
  const create = page.getByRole("button",{name:"Crear usuario"});
  await create.click();
  await expect(page.getByLabel("Correo electrónico")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(create).toBeFocused();
  await status.getByRole("button",{name:"Reintentar"}).click();
  await expect(status.getByText("Disponible",{exact:true})).toHaveCount(4);
  const ai = page.getByRole("region",{name:"Inteligencia artificial"});
  await expect(ai.getByText("Pendiente",{exact:true})).toHaveCount(2);
  await ai.getByText("Requisitos de activación").press("Enter");
  await expect(ai.getByText(/índice de imágenes/)).toBeVisible();
});

test("an invitation from the overview updates counts and the pending list", async ({page}) => {
  await settings(page);
  await page.getByRole("button",{name:"Crear usuario"}).click();
  await page.getByLabel("Correo electrónico").fill("maria.vera@example.test");
  await page.getByRole("button",{name:"Enviar invitación"}).click();
  await expect(page.getByText("4 cuentas",{exact:true})).toBeVisible();
  await expect(page.getByText("2 invitaciones pendientes",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Gestionar equipo"}).click();
  await page.getByLabel("Filtrar equipo").selectOption("pending");
  await expect(page.getByText("maria.vera@example.test")).toBeVisible();
  await expect(page.getByRole("button",{name:/Reenviar invitación/})).toHaveCount(2);
});

test("team filters, explicit permission confirmation and history", async ({page}) => {
  const changes = await settings(page);
  const open = page.getByRole("button",{name:"Gestionar equipo"});
  await open.click();
  await expect(page).toHaveURL(/section=equipo/);
  const filter = page.getByLabel("Filtrar equipo");
  await filter.selectOption("pending");
  await expect(page.getByText("sara.perez@example.test")).toBeVisible();
  await expect(page.getByText("andres.rios@example.test")).toHaveCount(0);
  await page.getByRole("button",{name:/Reenviar invitación/}).click();
  await expect(page.getByLabel("Correo electrónico")).toBeDisabled();
  await page.keyboard.press("Escape");
  await filter.selectOption("");
  await page.getByLabel("Buscar por correo").fill("ANDRES");
  await expect(page.getByText("sara.perez@example.test")).toHaveCount(0);
  const role = page.getByLabel("Rol de andres.rios@example.test");
  await role.selectOption("administrador");
  await expect(page.getByRole("dialog")).toContainText("Administrador");
  await page.keyboard.press("Escape");
  await expect(role).toHaveValue("asesor");
  await expect(role).toBeFocused();
  expect(changes).toEqual([]);
  await role.selectOption("administrador");
  await page.getByRole("button",{name:"Confirmar cambio"}).click();
  await expect(role).toHaveValue("administrador");
  expect(changes).toEqual(["administrador"]);
  await page.goBack();
  await expect(open).toBeFocused();
  await page.goForward();
  await expect(page.getByText("Tu cuenta",{exact:true})).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading",{name:"Equipo y accesos"})).toBeVisible();
  await page.getByRole("button",{name:"Volver a ajustes"}).click();
  await expect(open).toBeVisible();
});

test("settings layouts support small screens, horizontal orientation and reduced motion", async ({page},info) => {
  await page.emulateMedia({reducedMotion:"reduce"});
  await settings(page);
  await expect(page.getByText("Requisitos de activación")).toBeVisible();
  async function check(name:string, width:number, height:number) {
    await page.setViewportSize({width,height});
    await page.evaluate(()=>document.fonts.ready);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const clipped = await page.getByRole("navigation",{name:"Navegación principal"}).locator("button:visible .studio-tab-label")
      .evaluateAll(labels => labels.filter(el => el.scrollWidth > el.clientWidth + 1 ||
        el.clientHeight > parseFloat(getComputedStyle(el).lineHeight) + 1).map(el => el.textContent));
    expect(clipped).toEqual([]);
    const small = await page.locator("main button:visible, main select:visible, main input:visible, main summary:visible")
      .evaluateAll(list => list.filter(el=>el.getBoundingClientRect().height<44 || el.getBoundingClientRect().width<44)
      .map(el=>el.outerHTML.slice(0,100)));
    expect(small).toEqual([]);
    await page.screenshot({path:info.outputPath(name + ".png"), fullPage:width>=1024, animations:"disabled"});
  }
  await check("desktop",1440,960);
  await check("laptop",1180,900);
  await check("tablet",820,1024);
  await check("landscape",667,375);
  await check("small",320,700);
  await check("phone",390,844);
  await check("mobile",375,812);
  await page.getByRole("button",{name:"Gestionar equipo"}).click();
  await expect(page.getByText("Tu cuenta",{exact:true})).toBeVisible();
  await check("team-mobile",375,812);
  await check("team-desktop",1440,960);
  await page.getByRole("button",{name:"Crear usuario"}).click();
  await check("invite",1440,960);
  await check("invite-mobile",375,812);
  await page.keyboard.press("Escape");
  await page.getByRole("button",{name:"Volver a ajustes"}).click();
  await expect(page.getByText("Requisitos de activación")).toBeVisible();
  await page.addStyleTag({content:"html { font-size: 125% }"});
  await check("large-text",375,812);
});

test("mobile account menu supports keyboard, guide, administrator settings and resizing", async ({page},info) => {
  await page.setViewportSize({width:390,height:844});
  await settings(page);
  const menu = page.getByRole("button",{name:"Menú",exact:true});
  await menu.press("Enter");
  const dialog = page.getByRole("dialog",{name:"Menú"});
  await expect(dialog.getByRole("button",{name:"Cerrar menú"})).toBeFocused();
  await expect(dialog.getByRole("button",{name:"Ajustes"})).toHaveAttribute("aria-current","page");
  await page.screenshot({path:info.outputPath("menu.png")});
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await menu.click();
  await dialog.getByRole("button",{name:"Guía de uso"}).click();
  await page.getByRole("button",{name:"Cerrar guía"}).click();
  await expect(menu).toBeFocused();
  await menu.click();
  await dialog.getByRole("button",{name:/Mi cuenta/}).click();
  await expect(page.getByRole("heading",{name:"Mi cuenta"})).toBeVisible();
  await menu.click();
  await dialog.getByRole("button",{name:"Ajustes"}).click();
  await expect(page.getByRole("heading",{name:"Ajustes del espacio"})).toBeVisible();
  await menu.click();
  await page.setViewportSize({width:1200,height:750});
  await expect(dialog).toHaveCount(0);
  await expect(menu).toBeHidden();
  await expect(page.getByRole("navigation",{name:"Navegación principal"}).getByRole("button",{name:"Ajustes"})).toBeVisible();
});

test("removing an account and revoking an invitation require separate explicit confirmations", async ({page},info) => {
  const changes = await settings(page);
  await page.getByRole("button", {name:"Gestionar equipo"}).click();
  await expect(page.getByRole("button", {name:/Eliminar usuario .*lina/})).toHaveCount(0);
  const remove = page.getByRole("button", {name:/Eliminar usuario .*andres/});
  await remove.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("andres.rios@example.test");
  await expect(dialog).toContainText("proyectos y cotizaciones");
  await page.keyboard.press("Escape");
  await expect(remove).toBeFocused();
  expect(changes).toEqual([]);
  await page.setViewportSize({width:375, height:750});
  await remove.click();
  await expect(dialog.getByRole("button",{name:"Eliminar usuario"})).toBeInViewport({ratio:1});
  await page.screenshot({path:info.outputPath("remove-mobile.png")});
  await dialog.getByRole("button",{name:"Eliminar usuario"}).click();
  await expect(page.getByText(/Usuario eliminado/)).toBeVisible();
  await expect(page.getByLabel("Rol de andres.rios@example.test")).toHaveCount(0);
  await page.getByRole("button",{name:/Cancelar invitación .*sara/}).click();
  await expect(dialog).toContainText("El enlace dejará de funcionar");
  await dialog.getByRole("button",{name:"Volver"}).click();
  expect(changes).toEqual(["andres.rios@example.test"]);
  await page.getByRole("button",{name:/Cancelar invitación .*sara/}).click();
  await dialog.getByRole("button",{name:"Cancelar invitación"}).click();
  await expect(page.getByText(/Invitación cancelada/)).toBeVisible();
  await expect(page.getByRole("button",{name:/Reenviar invitación/})).toHaveCount(0);
  expect(changes).toEqual(["andres.rios@example.test","sara.perez@example.test"]);
  await page.getByRole("button",{name:"Volver a ajustes"}).click();
  await expect(page.getByText("1 cuenta",{exact:true})).toBeVisible();
});

test("an interrupted Auth removal keeps the account locked until a successful retry", async ({page}) => {
  const changes=await settings(page,false,true);
  await page.getByRole("button",{name:"Gestionar equipo"}).click();
  await page.getByRole("button",{name:/Eliminar usuario .*andres/}).click();
  const dialog=page.getByRole("dialog");
  await dialog.getByRole("button",{name:"Eliminar usuario"}).click();
  await expect(dialog.getByRole("alert")).toContainText("acceso ya está retirado");
  await dialog.getByRole("button",{name:"Volver"}).click();
  await expect(page.getByLabel("Rol de andres.rios@example.test")).toBeDisabled();
  await page.getByRole("button",{name:/Reintentar eliminación .*andres/}).click();
  await dialog.getByRole("button",{name:"Reintentar eliminación"}).click();
  await expect(page.getByText(/Usuario eliminado/)).toBeVisible();
  expect(changes).toHaveLength(2);
});
