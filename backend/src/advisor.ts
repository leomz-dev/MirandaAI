// Nombre y teléfono que cada persona escribe en Mi cuenta. Viven en los metadatos de su usuario:
// los puede cambiar ella misma, así que sirven para mostrarse y nunca para dar permisos.
export type Advisor = { name: string; phone?: string };

export const ADVISOR_NAME_MAX = 80;

const line = (value: unknown) => typeof value === 'string'
  ? value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim() : '';

export const advisorName = (value: unknown) => line(value).slice(0, ADVISOR_NAME_MAX).trim();

/** Entre 7 y 15 dígitos, con indicativo opcional. Un celular colombiano queda como 300 123 4567. Vacío si no es un teléfono. */
export function advisorPhone(value: unknown): string {
  const text = line(value);
  const digits = text.replace(/\D/g, '');
  if (!/^\+?[\d\s().-]+$/.test(text) || digits.length < 7 || digits.length > 15) return '';
  const local = /^(?:57)?(3\d{9})$/.exec(digits)?.[1];
  if (local) return `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
  return text;
}

/** Sin nombre no hay a quién presentar: el teléfono solo no identifica a nadie. */
export function advisorOf(metadata: unknown): Advisor | undefined {
  const data = (metadata && typeof metadata === 'object' ? metadata : {}) as Record<string, unknown>;
  const name = advisorName(data.full_name);
  const phone = advisorPhone(data.phone);
  return name ? { name, ...(phone ? { phone } : {}) } : undefined;
}
