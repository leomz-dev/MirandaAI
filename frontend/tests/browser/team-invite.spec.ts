import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

test("admin creates an invitation and the recipient sets a password with isolated Auth", async ({page}) => {
  const user = {id:"00000000-0000-4000-8000-000000000001", email:"admin@example.test", role:"authenticated", app_metadata:{},user_metadata:{}};
  const recipient = {...user, id:"00000000-0000-4000-8000-000000000002",email:"invite@example.test"};
  const members = [{id:user.id, email:user.email, role:"administrador", pending:false}];
  const session = {access_token:"test-session",refresh_token:"test-refresh",expires_in:3600,token_type:"bearer"};
  let changed = false;
  await page.route("http://127.0.0.1:54321/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/token")) return route.fulfill({json:{...session,user}});
    if (path.endsWith("/current_user_role")) return route.fulfill({body:JSON.stringify("administrador"),contentType:"application/json"});
    if (path.endsWith("/verify")) {
      expect(request.postDataJSON()).toMatchObject({type:"invite",token_hash:"example-token"});
      return route.fulfill({json:{...session, access_token:"activation-session",user:recipient}});
    }
    if (path.endsWith("/user") && request.method() === "PUT") {
      expect(request.headers().authorization).toBe("Bearer activation-session");
      changed = true;
      return route.fulfill({json:recipient});
    }
    if (path.endsWith("/user")) return route.fulfill({json:user});
    return route.fulfill({json:[]});
  });
  await page.route("**/api/v1/capabilities",route => route.fulfill({json:{}}));
  await page.route("**/api/v1/admin/users",route => route.fulfill({json:members}));
  await page.route("**/api/v1/admin/users/invite",route => {
    expect(route.request().postDataJSON()).toEqual({email:recipient.email,role:"asesor",delivery:"link"});
    members.push({id:recipient.id,email:recipient.email,role:"asesor",pending:true});
    return route.fulfill({json:{role:"asesor",token:"example-token"}});
  });
  await page.goto("/");
  await page.getByLabel("Correo",{exact:true}).fill(user.email);
  await page.getByLabel("Contraseña",{exact:true}).fill("local-test-only");
  await page.getByRole("button",{name:"Iniciar sesión"}).click();
  await page.getByRole("button",{name:"Ajustes"}).click();
  await expect(page.getByRole("heading",{name:"Ajustes del espacio"})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Datos de Miranda"})).toHaveCount(0);
  await page.getByRole("button",{name:/Gestionar equipo/}).click();
  await page.getByRole("button",{name:/Crear usuario/}).click();
  await page.getByLabel("Correo electrónico").fill(recipient.email);
  await page.getByLabel("Activación de la cuenta").selectOption("link");
  await page.getByRole("button",{name:"Generar enlace"}).click();
  const link = await page.getByRole("textbox",{name:"Enlace de activación"}).inputValue();
  await page.getByRole("button",{name:"Cerrar",exact:true}).click();
  await expect(page.getByText("Invitación pendiente")).toBeVisible();
  await page.goto("about:blank");
  await page.goto(link);
  await page.getByLabel("Nueva contraseña").fill("example-password");
  const confirm = page.getByLabel("Confirma la contraseña");
  await confirm.fill("different-value");
  await page.getByRole("button",{name:"Activar cuenta"}).click();
  await expect(confirm).toBeFocused();
  await expect(confirm).toHaveAccessibleDescription("Las contraseñas no coinciden.");
  expect(changed).toBe(false);
  await confirm.fill("example-password");
  await expect(confirm).toHaveAttribute("aria-invalid", "false");
  await page.getByRole("button",{name:"Activar cuenta"}).click();
  await expect(page.getByText("Cuenta activada")).toBeVisible();
  expect(changed).toBe(true);
});

test("the invitation email opens the activation page without consuming the link", async ({page, baseURL}) => {
  const user = {id:"00000000-0000-4000-8000-000000000002",email:"invite@example.test",role:"authenticated",app_metadata:{},user_metadata:{}};
  let verified = 0;
  let changed = false;
  await page.route("http://127.0.0.1:54321/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/verify")) {
      verified++;
      expect(route.request().postDataJSON()).toMatchObject({type:"invite",token_hash:"example-token"});
      return route.fulfill({json:{access_token:"activation-session",refresh_token:"test-refresh",expires_in:3600,token_type:"bearer",user}});
    }
    if (path.endsWith("/user") && route.request().method() === "PUT") changed = true;
    return route.fulfill({json:user});
  });
  const email = readFileSync(new URL("../../../backend/supabase/templates/invite.html", import.meta.url), "utf8")
    .replaceAll("{{ .RedirectTo }}", baseURL!).replaceAll("{{ .TokenHash }}", "example-token");
  await page.setContent(email);
  await page.getByRole("link",{name:"Activar cuenta"}).click();
  await expect(page.getByRole("heading",{name:"Activa tu cuenta"})).toBeVisible();
  await expect(page.getByLabel("Nueva contraseña")).toBeVisible();
  expect(verified).toBe(0);
  await page.getByLabel("Nueva contraseña").fill("example-password");
  await page.getByLabel("Confirma la contraseña").fill("example-password");
  await page.getByRole("button",{name:"Activar cuenta"}).click();
  await expect(page.getByText("Cuenta activada")).toBeVisible();
  expect(verified).toBe(1);
  expect(changed).toBe(true);
});
