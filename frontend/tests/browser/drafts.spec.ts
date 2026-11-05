import { test, expect } from '@playwright/test';

test('Auth, create, partial retry, refresh, conflict resolution and logout (mock API)', async ({ page }) => {
  const user = { id: '00000000-0000-4000-8000-000000000001', email: 'local@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-11-18T00:00:00Z' };
  const rows: Record<string, Record<string, any>> = { projects: {}, project_visits: {} };
  let failVisit = true;
  const methods: string[] = [];
  let configuration: any = null;
  await page.route('**/api/v1/catalog/products*', route => route.fulfill({contentType:'application/json',body:JSON.stringify({items:[{id:'90000000-0000-4000-8000-000000000001:2',sku:'PIS-TEST',name:'Piso de prueba',images:[]}],next_offset:null})}));
  await page.route('**/api/v1/rooms/**', route => {
    if(route.request().method()==='POST'){
      const d=route.request().postDataJSON();
      configuration={revision:1,source_revision:d.source_revision,snapshot:{photo_key:d.photo_key,selection:d.selection}};
      return route.fulfill({contentType:'application/json',body:JSON.stringify({record:configuration,photo_url:null})});
    }
    return route.fulfill({contentType:'application/json',body:JSON.stringify({record:configuration,photo_url:null})});
  });
  await page.route('http://127.0.0.1:54321/**', async route => {
    const request = route.request(); const url = new URL(request.url());
    const send = (data: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    if (url.pathname.includes('/auth/v1/token')) return send({ access_token: 'test-access-token-not-a-secret', refresh_token: 'test-refresh-token', token_type: 'bearer', expires_in: 3600, user });
    if (url.pathname.endsWith('/auth/v1/user')) return send(user);
    if (url.pathname.includes('/auth/v1/logout')) return send({});
    methods.push(request.method());
    expect(request.headers().authorization).toBe('Bearer test-access-token-not-a-secret');
    const table = url.pathname.split('/').at(-1)!;
    if (url.pathname.includes('/rpc/')) {
      const args = request.postDataJSON();
      const kind = table === 'save_project_draft' ? 'projects' : 'project_visits';
      const id = args.p_project_id ?? args.p_visit_id;
      const row = rows[kind][id];
      const payload = Object.fromEntries(Object.entries(args).filter(([k]) => !['p_project_id', 'p_visit_id', 'p_expected_revision'].includes(k)).map(([k,v]) => [k.slice(2), v]));
      if (row.revision !== args.p_expected_revision) return send({ status: 'revision_conflict', current_revision: row.revision });
      rows[kind][id] = { ...row, ...payload, revision: row.revision + 1 };
      return send({ status: 'updated', record: rows[kind][id] });
    }
    if (request.method() === 'POST') {
      expect(request.headers().prefer).toContain('resolution=ignore-duplicates');
      const payload = request.postDataJSON();
      if (table === 'project_visits' && failVisit) { failVisit = false; return send({ code: 'test_unavailable' }, 503); }
      rows[table][payload.id] ??= { ...payload, revision: 1, updated_at: '2026-11-18T12:00:00Z' };
      return send(null, 201);
    }
    const id = url.searchParams.get('id')?.replace('eq.', '');
    if (id) return send(rows[table][id]);
    const projectId = url.searchParams.get('project_id')?.replace('eq.', '').replace(/^in\.\(/, '').replace(/\)$/, '');
    return send(Object.values(rows[table]).filter(r => !projectId || r.project_id === projectId));
  });
  await page.goto('/');
  await page.getByLabel('Correo', { exact: true }).fill(user.email);
  await page.getByLabel('Contraseña', { exact: true }).fill('local-test-password');
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await page.getByRole('button', { name: 'Nuevo proyecto', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Nombre del proyecto').fill('Prueba local');
  await dialog.getByLabel('Cliente', { exact: true }).fill('Cliente ficticio');
  await dialog.getByLabel('Ciudad', { exact: true }).fill('Bogotá');
  await dialog.getByLabel('Fecha prevista de ejecución').fill('2028-06-01');
  await dialog.getByRole('button', { name: 'Crear proyecto' }).click();
  await page.getByLabel('Altura del muro del espacio en metros').fill('2.4');
  await expect(page.getByRole('heading', {name:'Prepara las imágenes para IA'})).toBeVisible();
  await page.screenshot({path:'test-results/workspace.png',fullPage:true});
  await page.getByRole('button', { name: 'Guardar cambios en servidor' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'No se pudo completar' })).toBeVisible();
  expect(Object.keys(rows.projects)).toHaveLength(1);
  expect(Object.keys(rows.project_visits)).toHaveLength(0);
  await page.getByRole('button', { name: 'Guardar cambios en servidor' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Guardado confirmado' })).toBeVisible();
  const visitId = Object.keys(rows.project_visits)[0];
  expect(rows.project_visits[visitId].wall_height).toBe('2.4');
  const configurator=page.getByRole('region',{name:'Configuración persistente del ambiente'});
  await configurator.getByRole('button',{name:'Buscar referencias',exact:true}).click();
  await configurator.getByRole('button',{name:'Añadir al ambiente'}).click();
  await configurator.getByLabel('Zona de aplicación',{exact:true}).fill('piso');
  await configurator.getByLabel('Cantidad',{exact:true}).fill('3');
  await configurator.getByRole('button',{name:'Guardar configuración',exact:true}).click();
  await expect(configurator.getByRole('status')).toContainText('Configuración confirmada');
  expect(configuration.snapshot.selection[0].quantity).toBe('3');
  await page.reload();
  await page.getByRole('button', { name: 'Cargar listado del servidor' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Listado actualizado' })).toBeVisible();
  await page.getByRole('button').filter({ hasText: 'Prueba local' }).first().click();
  await expect(page.getByLabel('Altura del muro del espacio en metros')).toHaveValue('2.4');
  await expect(page.getByRole('region',{name:'Configuración persistente del ambiente'}).getByLabel('Cantidad',{exact:true})).toHaveValue('3');
  await page.getByLabel('Altura del muro del espacio en metros').fill('2.8');
  rows.project_visits[visitId].revision += 1;
  rows.project_visits[visitId].wall_height = '3.0';
  await page.getByRole('button', { name: 'Guardar cambios en servidor' }).click();
  await expect(page.getByRole('heading', { name: 'Comparar conflicto antes de guardar' })).toBeVisible();
  await expect(page.getByLabel('Altura del muro del espacio en metros')).toHaveValue('2.8');
  await page.getByRole('button', { name: 'Conservar mi edición sobre esta revisión' }).click();
  await page.getByRole('button', { name: 'Guardar cambios en servidor' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Guardado confirmado' })).toBeVisible();
  expect(rows.project_visits[visitId].wall_height).toBe('2.8');
  expect(methods).not.toContain('PATCH');
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Prueba local' })).toHaveCount(0);
});

test('HTTP capabilities and unauthenticated endpoint isolation', async ({ request }) => {
 const capabilities = await request.get('/api/v1/capabilities');
 expect(capabilities.status()).toBe(200);
 expect((await capabilities.json()).pricing_basis).toBe('execution_date');
 const calls = await Promise.all(Array.from({length:15},()=>request.get('/api/v1/catalog/products')));
 expect(calls.every(r=>r.status()===401)).toBeTruthy();
});
