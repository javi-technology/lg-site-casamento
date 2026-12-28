/**
 * Caminho da rota dentro da função `api`, igual pelo Hosting (`/api/presentes`) e pela URL direta
 * da função (`/presentes`): sem o prefixo `/api` e sem barras no fim.
 */
export function routePath(path: string): string {
  return (path.replace(/^\/api(?=\/)/, '') || '/').replace(/\/+$/, '') || '/';
}
