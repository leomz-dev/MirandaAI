import type { SupabaseClient } from '@supabase/supabase-js';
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
 ADMIN_BACKEND_UNAVAILABLE:'No se pudo conectar con el servicio de administración.',
 USER_NOT_FOUND:'La cuenta ya no está disponible. Actualiza la lista.',
 PRIVATE_DRAFTS_NOT_CONFIGURED:'No se pudo acceder al respaldo de Supabase. Tu edición local se conserva.',
 PRIVATE_DRAFT_REVISION_CONFLICT:'Otro dispositivo guardó una revisión diferente. Tu edición se conserva; compara antes de reemplazarla.',
 INVALID_PRIVATE_DRAFT:'Revisa el borrador y sus referencias. Tu edición sigue intacta.',
 ROOM_STORAGE_NOT_CONFIGURED:'La configuración persistente del ambiente espera habilitación de su esquema y almacenamiento. Tu preparación se conserva.',
 INVALID_ROOM_CONFIGURATION:'Revisa productos, cantidades y zona de aplicación. Las unidades requieren cantidades enteras.',
 INVALID_ROOM_PHOTO:'La foto debe ser JPG o PNG, hasta 12 MB, y corresponder a este ambiente.',
 ROOM_REVISION_CONFLICT:'La configuración cambió en otra sesión. Conserva tu preparación y compara la versión guardada antes de reintentar.',
 INVALID_CATALOG_EDIT:'Revisa la ficha y las tarifas: importe en pesos enteros, ciudad, fechas válidas y vigencias sin solaparse para la misma ciudad.',
 CATALOG_REVISION_CONFLICT:'Esta ficha fue modificada en otra pestaña. Conserva tus cambios y vuelve a consultar la ficha antes de guardarla.',
 CATALOG_NOT_APPROVED:'El catálogo sigue en staging. Todavía no hay referencias publicadas.',
 PRICES_NOT_APPROVED:'No hay tarifas aprobadas para consultar. No se usarán valores estimados.',
 EXECUTION_DATE_REQUIRED:'Guarda una fecha prevista de ejecución en el proyecto.',
 PRIVATE_STORAGE_NOT_CONFIGURED:'La carga privada de archivos aún no está habilitada. La imagen sigue únicamente en tu navegador.',
 RAG_INDEX_NOT_APPROVED:'La búsqueda de referencias IA espera imágenes verificadas e indexadas.',
 RENDER_NOT_CONFIGURED:'La generación espera proveedor, cola, permisos de imágenes y presupuesto aprobados.',
 QUOTATION_NOT_CONFIGURED:'La cotización espera habilitación de tarifas, transporte y reglas de cálculo.',
 INVALID_QUOTATION:'Revisa el proyecto, el descuento y el IVA antes de cotizar.',
 CITY_REQUIRED:'Guarda la ciudad del proyecto para resolver las tarifas.',
 UNAUTHENTICATED:'Vuelve a iniciar sesión para continuar.',
 BACKEND_UNAVAILABLE:'El servicio no está disponible. Conserva el borrador e intenta más tarde.',
 REVISION_CONFLICT:'La visita cambió. Guarda o resuelve su revisión antes de preparar la imagen.',
 NO_SELECTION:'Añade productos a los ambientes del proyecto antes de cotizar.',
 CATALOG_NOT_PUBLISHED:'Aún no hay productos publicados para cotizar.',
 PRODUCT_NOT_PUBLISHED:'Hay referencias en revisión. Sustitúyelas por productos publicados antes de cotizar.',
 AREA_PRICE_PENDING:'Obra gris se cotiza con precio cerrado por metraje. Esos precios están en revisión y se cargarán cuando estén aprobados.',
 PRICE_NOT_FOUND:'No hay tarifa publicada para la ciudad y la fecha de ejecución del proyecto.',
 TRANSPORT_NOT_FOUND:'No hay tarifa de transporte publicada para la ciudad y la fecha de ejecución.',
 AMBIGUOUS_TRANSPORT:'Hay más de una tarifa de transporte vigente para esa ciudad y fecha.',
 IDEMPOTENCY_KEY_REQUIRED:'No se pudo emitir la cotización. Intenta de nuevo.',
 IDEMPOTENCY_CONFLICT:'Esta emisión ya fue registrada con otro contenido. Recarga la cotización emitida.',
};
export async function integrationRequest<T>(client: SupabaseClient, path: string, body?: unknown, signal?: AbortSignal, headers?: Record<string,string>): Promise<T> {
 const {data} = await client.auth.getSession();
 if (!data.session) throw new Error(integrationMessages.UNAUTHENTICATED);
 const result = await fetch(`/api/v1/${path}`, { method:body ? 'POST':'GET', headers:{Authorization:`Bearer ${data.session.access_token}`,...(body ? {'Content-Type':'application/json'}:{}),...(headers ?? {})}, ...(body ? {body:JSON.stringify(body)}:{}), signal:signal ?? AbortSignal.timeout(10000),cache:'no-store' });
 const response = await result.json();
 if (!result.ok) throw new Error(integrationMessages[response.error?.code] ?? 'No se pudo completar la solicitud. Tu borrador se conserva.');
 return response as T;
}
