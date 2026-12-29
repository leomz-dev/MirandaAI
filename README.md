# Miranda AI

Cotizador de proyectos de remodelación para trabajar con el cliente durante una visita. La aplicación reúne el registro del proyecto, las medidas de cada ambiente, la selección de materiales y la propuesta comercial.

La interfaz está construida con Next.js y TypeScript. El backend utiliza servicios de Node.js y funciones de PostgreSQL en Supabase.

> Cronología retrospectiva preparada el 13 de diciembre de 2026 a partir de versiones del proyecto y cambios locales. Las fechas organizan los avances por funcionalidad y no representan un registro diario de horas trabajadas.

## Recorrido de una visita

1. En **Proyectos**, crea el proyecto con cliente, ciudad y fecha prevista de ejecución.
2. Añade un ambiente y registra ancho, largo y altura del muro.
3. Revisa las superficies antes de elegir los acabados. En **Foto y materiales**, selecciona productos y comprueba las cantidades.
4. En **Cotización**, revisa las partidas y los importes antes de emitir la propuesta. Las propuestas emitidas se consultan desde **Cotizaciones**.

## Visualización

La foto de un ambiente es privada. Adjunta únicamente imágenes que puedas utilizar con autorización del cliente. La búsqueda visual y la generación de imágenes dependen de servicios configurados por separado. El panel de Ajustes muestra la disponibilidad que informa el servidor.

## Guía de uso

La guía se abre desde la barra lateral, o desde **Menú** en celular y tableta, en el capítulo de la pantalla actual. Sus textos están en `frontend/app/lib/guide.ts`. Lo que va entre «» es el nombre exacto de un botón o de un aviso: si cambia en la aplicación, `npm test --prefix frontend` avisa para corregirlo también en la guía.

Las imágenes salen de un proyecto ficticio. Cuando cambie una pantalla, regenéralas con `npm run guide:images --prefix frontend`, con el puerto local 3100 libre.

## Desarrollo local

Usa la versión de Node.js indicada en `frontend/.nvmrc`. Ejecuta estos comandos desde la raíz.

```sh
npm ci --prefix backend
npm ci --prefix frontend
npm run dev --prefix frontend
```

Abre [la aplicación local](http://localhost:3000). El inicio de sesión requiere configurar el entorno de Supabase.

### Configuración

Copia `frontend/.env.example` y `backend/.env.example` a `.env.local` en la carpeta correspondiente. Mantén las claves privadas en el servidor. Solo la URL y los valores publicables del cliente deben llevar el prefijo `NEXT_PUBLIC_`.

Revisa las migraciones en `backend/supabase/migrations` antes de aplicarlas en un entorno de desarrollo aislado. Los scripts de importación y almacenamiento consultan `MIRANDA_SUPABASE_ORIGIN` y `MIRANDA_ALLOWED_SUPABASE_ORIGIN` en `backend/.env.local`. Ambas variables deben identificar el mismo origen HTTPS.

### Catálogo privado

Un administrador crea, elimina y recupera referencias en Catálogo › Revisar y editar. Eliminar no borra: la referencia deja de ofrecerse, y los ambientes que ya la tienen la conservan y se cotizan igual.

La importación de imágenes utiliza archivos locales que se excluyen del repositorio. El descargador toma la lista de imágenes de `backend/.env.image-downloads.json` y genera un manifiesto dentro de `backend/.image-import/`. Para subirlas, prepara el inventario `catalog-image-inventory.json` en esa misma carpeta y verifica las coincidencias antes de publicar las fichas.

## Acceso por rol

| Rol | Alcance |
| --- | --- |
| Asesor | Crear y cotizar proyectos propios, consultar materiales y revisar sus propuestas. |
| Administrador | Consultar proyectos del equipo, gestionar usuarios, revisar tarifas y administrar el catálogo. |

Las cuentas nuevas se crean con el rol de asesor. El responsable de la base de datos debe asignar el primer administrador de forma explícita en cada entorno. La migración pública no identifica a un usuario concreto.

### Respaldo de visitas

Cuando trabajes con varias pestañas, revisa el aviso de conflicto antes de guardar. Desde **Respaldos** puedes actualizar la lista y exportar una copia local. Los archivos exportados pueden contener datos del cliente. Guárdalos fuera del repositorio. Las fotos necesitan almacenamiento privado configurado en el servidor.

## Tarifas y propuestas

La disponibilidad del precio depende de la ciudad, la unidad y la fecha de ejecución. Las migraciones con `seed` contienen ejemplos para desarrollo. Sustituye esas tarifas por valores comerciales aprobados antes de emitir propuestas reales.

## Despliegue en Vercel

El proyecto `miranda-ai` de Vercel está conectado a `leomz-dev/MirandaAI`. Cada vez que subes cambios a `main`, Vercel inicia un despliegue de producción. GitHub Actions ejecuta las pruebas en paralelo.

Para verificar una entrega, abre **Deployments** en Vercel y compara el commit activo de producción con el último de `main` en GitHub. Si difieren, revisa el estado y los registros de compilación del nuevo despliegue.

Usa `frontend` como directorio raíz del proyecto Next.js y permite incluir los archivos externos a ese directorio. Las rutas de servidor importan módulos de `backend/src`. El archivo `frontend/vercel.json` instala las dependencias de ambas carpetas y compila la aplicación.

Configura las variables de `frontend/.env.example` en el entorno de producción antes de compilar. Guarda `SUPABASE_SECRET_KEY` como secreto de servidor. Elige explícitamente el modo del catálogo según las referencias aprobadas. Para que funcionen los enlaces de invitación y recuperación, configura `MIRANDA_APP_URL` con el dominio de producción y verifica las redirecciones permitidas en Supabase Auth.

Después de publicar, comprueba que aparezca el inicio de sesión, que `/api/v1/health` devuelva `healthy` y que `/api/v1/admin/users` rechace las solicitudes sin sesión. Consulta `/api/v1/capabilities` para verificar qué módulos están disponibles.

## Correos de acceso

Los diseños de los correos están en `backend/supabase/templates`. Vercel no los envía a Supabase. Después de cambiarlos, copia el contenido en **Authentication > Emails** del proyecto de Supabase:

| Correo en Supabase | Archivo | Asunto |
|---|---|---|
| Invite user | `invite.html` | Activa tu cuenta de Miranda Innovación |
| Reset password | `recovery.html` | Cambia tu contraseña de Miranda Innovación |

En el plan gratuito, Supabase solo permite editarlos si el proyecto tiene un servidor SMTP propio. El logo se carga desde la aplicación publicada.

## Comprobaciones

```sh
npm test --prefix backend
npm test --prefix frontend
npm run lint --prefix frontend
npm run typecheck --prefix frontend
npm run build --prefix frontend
```

Las pruebas de navegador requieren Microsoft Edge y el puerto local 3100 libre. Ejecútalas con `npm run test:e2e --prefix frontend`. Para las pruebas de PostgreSQL en Windows, indica la ubicación de los binarios mediante el parámetro `-PgBin` de `backend/tests/run-sql.ps1`.
