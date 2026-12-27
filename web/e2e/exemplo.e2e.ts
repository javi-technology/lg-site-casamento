import { expect, test } from '@playwright/test';

// Só no projeto "exemplo" (ver playwright.config.ts): configuração preenchida de
// src/app/site-config.example.ts.

test('mostra os nomes e o rodapé com o link do WhatsApp', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByText('Ana & Bruno')).toBeVisible();
  const whatsapp = page.getByRole('contentinfo').getByRole('link');
  await expect(whatsapp).toHaveText('Fale com os noivos no WhatsApp');
  await expect(whatsapp).toHaveAttribute('href', /^https:\/\/wa\.me\/5511900000000\?text=/);
});
