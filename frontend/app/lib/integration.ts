import type { SupabaseClient } from '@supabase/supabase-js';
import type { PricingIssue } from '../../../backend/src/quotations';
export type { PricingIssue };
/** Lleva el código del error: la pantalla decide por el código y no por las palabras del aviso. */
export class IntegrationError extends Error {
 code: string;
 issues: PricingIssue[];
 constructor(code: string, message: string, issues: PricingIssue[] = []) { super(message); this.code = code; this.issues = issues; }
}
export const errorCode = (e: unknown) => e instanceof IntegrationError ? e.code : '';
/** El servidor respondió que no: repetir lo mismo no lo cambia. Sin conexión o con el servicio caído (también llega como NOT_CONFIGURED), sí. */
export const isFinal = (code: string) => /CONFLICT$|^INVALID|^UNAUTHENTICATED$|NOT_FOUND$|REQUIRED$|REVOKED$/.test(code);
export const OFFLINE = 'Sin conexión. Tus cambios siguen guardados en este dispositivo.';
const SLOW = 'La conexión está muy lenta y no hubo respuesta. Tus cambios siguen guardados en este dispositivo.';
/** Texto para el asesor. Los errores propios del navegador llegan en inglés y no le sirven. */
export function errorText(e: unknown, fallback = 'No se pudo completar la operación. Inténtalo de nuevo.') {
 if (e instanceof IntegrationError) return e.message;
 if (e instanceof TypeError || (typeof navigator !== 'undefined' && !navigator.onLine)) return OFFLINE;
 if (e instanceof DOMException) return ['TimeoutError','AbortError'].includes(e.name) ? SLOW : fallback;
 return e instanceof Error && e.name === 'Error' && e.message ? e.message : fallback;
}
/** Operaciones que no dejan copia en el dispositivo: sin respuesta no se sabe si se hicieron. */
export const outcomeText = (e: unknown, unknown: string) => errorCode(e) === 'OFFLINE' ? unknown : errorText(e, unknown);
/** Qué falta para poner precio a un producto o acabado concreto. */
const issueReasons: Record<string,string> = {
 PRICE_NOT_FOUND:'sin precio para la ciudad y la fecha de ejecución',
 PRICE_UNIT_MISMATCH:'la cantidad está en una unidad distinta a la de su precio',
 PRODUCT_NOT_PUBLISHED:'ya no está en el catálogo',
 PRODUCT_ID_MISMATCH:'cambió en el catálogo, hay que elegirlo de nuevo',
 INVALID_SELECTION:'falta completar la cantidad o la zona',
 MEASURES_REQUIRED:'faltan las medidas del ambiente',
 AREA_PRICE_PENDING:'sin precio cerrado por metraje para la ciudad y la fecha de ejecución',
};
export const issueReason = (code: string) => issueReasons[code] ?? 'sin precio';
export const integrationMessages: Record<string,string> = {
 ADMIN_NOT_CONFIGURED:'El servicio de administración no está configurado.',
 INVALID_INVITATION:'Revisa el correo y el rol de la persona.',
 INVITE_LIMIT:'Se alcanzó el límite de invitaciones. Espera unos minutos y vuelve a intentarlo.',
 EMAIL_EXISTS:'Ese correo ya pertenece al equipo. Actualiza la lista para consultar la cuenta.',
 INVITE_CHANGED:'Actualiza el equipo y comprueba la cuenta y su rol antes de volver a invitar.',
 INVITE_FAILED:'No se pudo confirmar la invitación. Actualiza el equipo antes de reintentar.',
 INVITE_EMAIL_FAILED:'No se pudo enviar el correo. Puedes generar un enlace para compartirlo directamente.',
 ACCESS_REVOKED:'Esta cuenta ya no tiene acceso al equipo.',
 SELF_REMOVAL:'No puedes eliminar tu propia cuenta.',
 MEMBER_CHANGED:'La cuenta ha cambiado. Vuelve al listado y revisa los datos antes de continuar.',
 REMOVAL_PENDING:'El acceso ya está retirado. Vuelve al equipo y usa Reintentar para terminar la eliminación.',
 ADMIN_REQUIRED:'Solo un administrador puede realizar esta acción.',
 LAST_ADMINISTRATOR:'Debe permanecer al menos un administrador.',
 ADMIN_BACKEND_UNAVAILABLE:'No se pudo consultar la administración. Inténtalo de nuevo en unos minutos.',
 USER_NOT_FOUND:'La cuenta ya no está disponible. Actualiza la lista.',
 PRIVATE_DRAFTS_NOT_CONFIGURED:'No se pudo consultar lo guardado. Lo que escribiste sigue en este dispositivo.',
 PRIVATE_DRAFT_REVISION_CONFLICT:'Se guardó una versión distinta desde otro dispositivo. La tuya se conserva: compara antes de reemplazarla.',
 INVALID_PRIVATE_DRAFT:'Revisa los datos: hay alguno que no se puede guardar. Lo que escribiste sigue aquí.',
 ROOM_STORAGE_NOT_CONFIGURED:'Por ahora no se pueden guardar los acabados del ambiente. Lo elegido sigue en este dispositivo.',
 ROOM_SHARE_PENDING:'Este ambiente quedó guardado, pero falta llevar el piso o las paredes a los demás. Lo reintentamos en unos segundos.',
 INVALID_ROOM_CONFIGURATION:'Revisa los productos: cantidades, unidades enteras y una sola vez cada producto por zona.',
 INVALID_ROOM_PHOTO:'La foto debe ser JPG o PNG, hasta 12 MB, y corresponder a este ambiente.',
 PLAN_VIEW_UNREADABLE:'No se pudo leer esta vista del plano. Elige otra o usa una foto del espacio.',
 INVALID_PLAN_VIEW:'Esa vista ya no corresponde al plano de este ambiente. Recarga la página y elige otra.',
 ROOM_REVISION_CONFLICT:'Este ambiente se cambió desde otra pestaña o dispositivo. Compara las dos versiones antes de seguir.',
 INVALID_CATALOG_EDIT:'Revisa la ficha y las tarifas: importe en pesos enteros, ciudad, fechas válidas y vigencias sin solaparse para la misma ciudad.',
 CATALOG_PRICES_CONFLICT:'Otra persona cambió estos precios mientras los editabas. Revisa los de abajo y vuelve a guardar.',
 INVALID_BASE_FINISH_PRICES:'Revisa los precios: pesos enteros, fechas válidas y sin repetir fechas para un mismo acabado.',
 AREA_NOT_FOUND:'Ese metraje ya no está disponible. Elige otro.',
 INVALID_BUILDER_UNIT:'Revisa los datos: constructora, proyecto y un metraje entre 1 y 999,99 m².',
 INVALID_PLAN_IMAGE:'No se pudo leer el plano. Sube una foto, una captura o un PDF.',
 BUILDER_UNIT_NOT_FOUND:'Este metraje ya no está en la lista. Vuelve a abrirla.',
 BUILDER_UNIT_CONFLICT:'Otra persona cambió estos datos mientras los editabas. Elige con cuáles seguir.',
 BUILDER_UNIT_EXISTS:'Ese metraje ya existe en el proyecto. Búscalo en la lista.',
 BUILDER_NAME_EXISTS:'Ya hay otra constructora u otro proyecto con ese nombre.',
 BUILDER_IN_USE:'Este proyecto ya lo usan clientes y no puede pasar a otra constructora. Sí puedes corregir su nombre.',
 BUILDER_AREA_IN_USE:'El metraje no se puede cambiar: ya lo usan proyectos de clientes y cambiaría su precio. Crea uno nuevo.',
 BUILDER_UNIT_NOT_READY:'Falta el plano o marcar sus zonas. Complétalo y vuelve a publicar.',
 REFERENCE_NOT_FOUND:'Esta referencia ya no está en el catálogo. Vuelve a buscarla.',
 REFERENCE_CONFLICT:'Otra persona cambió esta referencia mientras la editabas. Elige con cuál versión seguir.',
 REFERENCE_CODE_CONFLICT:'Ese código ya existe en el catálogo o en las eliminadas. Usa otro.',
 REFERENCE_ARCHIVED:'Alguien eliminó esta referencia mientras la editabas. Recupérala en «Eliminadas» para cambiarla.',
 INVALID_REFERENCE_PHOTO:'La foto debe ser JPG o PNG de hasta 12 MB. Elige otra o guarda la referencia sin foto.',
 CATALOG_REVISION_CONFLICT:'Esta ficha se cambió en otra pestaña. Tus cambios se conservan: consulta la ficha de nuevo antes de guardarla.',
 CATALOG_NOT_APPROVED:'Todavía no hay productos publicados en el catálogo.',
 PRICES_NOT_APPROVED:'No hay tarifas aprobadas para consultar. No se usarán valores estimados.',
 EXECUTION_DATE_REQUIRED:'Guarda una fecha prevista de ejecución en el proyecto.',
 PRIVATE_STORAGE_NOT_CONFIGURED:'Por ahora no se pueden subir archivos. La imagen sigue solo en este dispositivo.',
 RAG_INDEX_NOT_APPROVED:'La búsqueda de referencias con IA todavía no está disponible.',
 RENDER_NOT_CONFIGURED:'La generación con IA aún no está activada. Pide a un administrador que la configure.',
 RENDER_NO_SELECTION:'Elige al menos un producto o un acabado de paredes o cielo raso antes de generar el render.',
 RENDER_IN_PROGRESS:'Ya se está generando un render de este ambiente. Espera a que termine.',
 RENDER_BUDGET_EXHAUSTED:'Se alcanzó el tope de gasto en renders. Un administrador puede ampliarlo.',
 RENDER_REQUEST_CONFLICT:'La solicitud cambió mientras se enviaba. Vuelve a generar el render.',
 RENDER_STORAGE_UNAVAILABLE:'No se pudo guardar o consultar el render. Inténtalo de nuevo en unos minutos.',
 INVALID_RENDER_REQUEST:'Revisa la foto o la vista y las indicaciones antes de generar el render.',
 RENDER_KEY_REJECTED:'OpenAI rechazó la clave. Un administrador debe revisarla.',
 RENDER_NO_CREDIT:'La cuenta de OpenAI no tiene saldo disponible.',
 RENDER_MODEL_FORBIDDEN:'La cuenta de OpenAI no tiene acceso al modelo de imágenes. Puede faltar verificar la organización.',
 RENDER_PROVIDER_BUSY:'OpenAI está ocupado. Espera un minuto y vuelve a intentarlo.',
 RENDER_BLOCKED:'El filtro de OpenAI no permitió esta imagen. Prueba con otra foto o vista, o cambia las indicaciones.',
 RENDER_REJECTED:'OpenAI no aceptó la solicitud. Prueba con otra foto o vista.',
 RENDER_PROVIDER_FAILED:'OpenAI no devolvió la imagen. Vuelve a intentarlo.',
 RENDER_TIMEOUT:'La generación tardó demasiado y se detuvo. Vuelve a intentarlo.',
 RENDER_FAILED:'No se pudo generar el render. Vuelve a intentarlo.',
 QUOTATION_NOT_CONFIGURED:'No se pudo calcular la cotización. Inténtalo de nuevo en unos minutos.',
 INVALID_QUOTATION:'Revisa el proyecto, el descuento y el IVA antes de cotizar.',
 CITY_REQUIRED:'Guarda la ciudad del proyecto para resolver las tarifas.',
 UNAUTHENTICATED:'Vuelve a iniciar sesión para continuar.',
 BACKEND_UNAVAILABLE:'El servicio no respondió. Tus cambios siguen guardados en este dispositivo; inténtalo de nuevo en unos minutos.',
 REVISION_CONFLICT:'El ambiente cambió mientras lo editabas. Espera a que termine de guardarse e inténtalo de nuevo.',
 NO_SELECTION:'Elige al menos un producto o un acabado en los ambientes antes de cotizar.',
 CATALOG_NOT_PUBLISHED:'Aún no hay productos publicados para cotizar.',
 PRODUCT_NOT_PUBLISHED:'Una referencia elegida ya no está en el catálogo. Cámbiala antes de cotizar.',
 AREA_PRICE_PENDING:'Falta cargar el precio cerrado por metraje de este apartamento para su ciudad y fecha de ejecución. Puedes presentar la propuesta sin precios.',
 PRICE_NOT_FOUND:'Algún acabado elegido no tiene tarifa para la ciudad y la fecha de ejecución del proyecto.',
 PRICE_UNIT_MISMATCH:'Un material tiene la cantidad en una unidad distinta a la de su tarifa. Revisa su unidad en el ambiente.',
 PRODUCT_ID_MISMATCH:'Una referencia cambió en el catálogo. Vuelve a elegirla en su ambiente antes de cotizar.',
 INVALID_SELECTION:'Revisa las cantidades y las zonas de los materiales elegidos antes de cotizar.',
 MEASURES_REQUIRED:'Faltan las medidas del ambiente para calcular el estucado o el cielo raso.',
 QUOTATION_CHANGED:'Algo cambió mientras confirmabas y los valores se calcularon otra vez. Revísalos antes de emitir.',
 IDEMPOTENCY_KEY_REQUIRED:'No se pudo emitir la cotización. Intenta de nuevo.',
 IDEMPOTENCY_CONFLICT:'Esta cotización ya se emitió con otros datos. Búscala en las cotizaciones emitidas.',
};
/** Sube un archivo con un permiso de un solo uso y devuelve su clave. `failed` es el aviso si no llega. */
export async function sendFile(client: SupabaseClient, path: string, file: File, failed: string) {
 const intent = await integrationRequest<{ photo_key: string; upload_url: string }>(client, path, { mime_type: file.type, size_bytes: file.size });
 const sent = await fetch(intent.upload_url, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file, signal: AbortSignal.timeout(60000) }).catch(() => null);
 if (!sent?.ok) throw new Error(failed);
 return intent.photo_key;
}
export async function integrationRequest<T>(client: SupabaseClient, path: string, body?: unknown, signal?: AbortSignal, headers?: Record<string,string>): Promise<T> {
 const {data} = await client.auth.getSession();
 if (!data.session) throw new IntegrationError('UNAUTHENTICATED', integrationMessages.UNAUTHENTICATED);
 let result: Response;
 try {
  result = await fetch(`/api/v1/${path}`, { method:body ? 'POST':'GET', headers:{Authorization:`Bearer ${data.session.access_token}`,...(body ? {'Content-Type':'application/json'}:{}),...(headers ?? {})}, ...(body ? {body:JSON.stringify(body)}:{}), signal:signal ?? AbortSignal.timeout(10000),cache:'no-store' });
 } catch (e) {
  // Quien canceló la consulta espera su propio aviso; una caída de red, no.
  if (e instanceof DOMException && e.name === 'AbortError') throw e;
  throw new IntegrationError('OFFLINE', errorText(e, OFFLINE));
 }
 const response = await result.json().catch(() => null);
 if (!result.ok || response === null) {
  const code = response?.error?.code ?? 'BACKEND_UNAVAILABLE';
  throw new IntegrationError(code, integrationMessages[code] ?? 'No se pudo completar la solicitud. Tus cambios se conservan.', response?.error?.issues);
 }
 return response as T;
}
