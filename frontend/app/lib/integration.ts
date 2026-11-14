import type { SupabaseClient } from '@supabase/supabase-js';
export const integrationMessages: Record<string,string> = {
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
 UNAUTHENTICATED:'Vuelve a iniciar sesión para continuar.',
 BACKEND_UNAVAILABLE:'El servicio no está disponible. Conserva el borrador e intenta más tarde.',
 REVISION_CONFLICT:'La visita cambió. Guarda o resuelve su revisión antes de preparar la imagen.',
};
export async function integrationRequest<T>(client: SupabaseClient, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
 const {data} = await client.auth.getSession();
 if (!data.session) throw new Error(integrationMessages.UNAUTHENTICATED);
 const result = await fetch(`/api/v1/${path}`, { method:body ? 'POST':'GET', headers:{Authorization:`Bearer ${data.session.access_token}`,...(body ? {'Content-Type':'application/json'}:{})}, ...(body ? {body:JSON.stringify(body)}:{}), signal:signal ?? AbortSignal.timeout(10000),cache:'no-store' });
 const response = await result.json();
 if (!result.ok) throw new Error(integrationMessages[response.error?.code] ?? 'No se pudo completar la solicitud. Tu borrador se conserva.');
 return response as T;
}
