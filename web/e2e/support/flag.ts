import type { BrowserContext, Page } from '@playwright/test';

/**
 * Responde `GET /api/site` com a flag da lista de presentes (issue #20). `'pending'` nunca
 * responde, para testar a espera máxima; `delayMs` atrasa a resposta.
 */
export async function mockGiftsFlag(
  target: Page | BrowserContext,
  enabled: boolean | 'pending',
  delayMs = 0,
): Promise<void> {
  await target.route('**/api/site', async (route) => {
    if (enabled === 'pending') return;
    if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ giftsEnabled: enabled }),
    });
  });
}
