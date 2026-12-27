/** Busca do Google Maps (API de URLs, sem chave): abre o app ou o site do Maps. */
export function buildMapUrl(query: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/**
 * Link de conversa do WhatsApp (`wa.me`). O número entra só com dígitos (DDI + DDD + número);
 * sem dígitos não há link. O texto inicial é opcional e vai codificado em `?text=`.
 */
export function buildWhatsAppUrl(number: string, message = ''): string | null {
  const digits = number.replace(/\D/g, '');
  if (!digits) return null;
  const text = message.trim();
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}
