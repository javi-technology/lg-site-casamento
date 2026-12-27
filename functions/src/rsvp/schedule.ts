/** O job de descarte roda todo dia às 0h05 de São Paulo e só apaga a partir de 15/03/2027. */
export const PURGE_SCHEDULE = { schedule: '5 0 * * *', timeZone: 'America/Sao_Paulo' } as const;
