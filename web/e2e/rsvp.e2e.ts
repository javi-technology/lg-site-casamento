import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, type Route, test } from '@playwright/test';
import { mockGiftsFlag } from './support/flag';

// Teste de layout da confirmação de presença (#5) em Chromium, com a API simulada por page.route
// e o relógio fixo (antes do prazo, salvo no estado de prazo encerrado). Roda no projeto
// "exemplo" (WhatsApp configurado, que mostra o rodapé). Com QA_SCREENSHOTS_DIR definido, salva
// os prints de cada estado em 320, 360 e 1440 px.

const WIDTHS = [
  { width: 320, label: '320 px (e reflow a 400% de 1280 px)' },
  { width: 359, label: '359 px' },
  { width: 360, label: '360 px' },
  { width: 390, label: '390 px' },
  { width: 720, label: '1440 px com zoom de 200%' },
  { width: 768, label: '768 px' },
  { width: 1024, label: '1024 px' },
  { width: 1440, label: '1440 px' },
];
const SCREENSHOT_WIDTHS = new Set([320, 360, 1440]);
const BEFORE_DEADLINE = new Date('2027-01-05T10:00:00-03:00');
const AFTER_DEADLINE = new Date('2027-01-14T00:00:00-03:00');

type State =
  | 'vazio'
  | 'confirmando'
  | 'recusando'
  | 'erros'
  | 'enviando'
  | 'confirmado'
  | 'recusado'
  | 'alterar'
  | 'nome-duplicado'
  | 'sessao-vencida'
  | 'prazo-encerrado';

const STATES: State[] = [
  'vazio',
  'confirmando',
  'recusando',
  'erros',
  'enviando',
  'confirmado',
  'recusado',
  'alterar',
  'nome-duplicado',
  'sessao-vencida',
  'prazo-encerrado',
];

function ok(name: string, attending: boolean) {
  return { ok: true, editToken: 'tok', name, attending, updated: false };
}

async function reply(route: Route, status: number, body: unknown): Promise<void> {
  await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

async function open(page: Page, width: number, now = BEFORE_DEADLINE): Promise<void> {
  await page.clock.setFixedTime(now);
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/confirmar-presenca');
  await expect(page.locator('h1')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

async function confirming(page: Page): Promise<void> {
  await page.getByLabel('Nome completo').fill('Ana Souza');
  await page.getByLabel('Confirmarei presença').check();
  await page.getByLabel('RG ou CPF').fill('529.982.247-25');
}

async function goTo(page: Page, width: number, state: State): Promise<void> {
  if (state === 'prazo-encerrado') {
    await open(page, width, AFTER_DEADLINE);
    return;
  }
  let submits = 0;
  await page.route('**/api/rsvp', async (route) => {
    submits += 1;
    if (state === 'sessao-vencida' && submits > 1) {
      await reply(route, 409, { ok: false, error: 'session-expired' });
      return;
    }
    const body = route.request().postDataJSON() as { name: string; attending: boolean };
    if (state === 'enviando') return; // nunca responde: a tela fica em "Enviando…"
    if (state === 'nome-duplicado') {
      await reply(route, 409, { ok: false, error: 'duplicate-name' });
      return;
    }
    await reply(route, 200, ok(body.name, body.attending));
  });
  await open(page, width);
  switch (state) {
    case 'vazio':
      return;
    case 'confirmando':
      await confirming(page);
      return;
    case 'recusando':
      await page.getByLabel('Nome completo').fill('Ana Souza');
      await page.getByLabel('Não poderei comparecer').check();
      return;
    case 'erros':
      await page.getByLabel('Nome completo').fill('Ana');
      await page.getByLabel('Confirmarei presença').check();
      await page.getByLabel('RG ou CPF').fill('111.111.111-11');
      await page.getByRole('button', { name: 'Enviar resposta' }).click();
      await expect(
        page.getByText('Esse CPF não parece correto. Confira os números.'),
      ).toBeVisible();
      return;
    case 'enviando':
      await confirming(page);
      await page.getByRole('button', { name: 'Enviar resposta' }).click();
      await expect(page.getByRole('button', { name: 'Enviando…' })).toBeVisible();
      await page.mouse.move(0, 0); // sem hover, para o print mostrar a cor do estado
      await expect
        .poll(() =>
          page
            .locator('button[type="submit"]')
            .evaluate((el) => getComputedStyle(el).backgroundColor),
        )
        .toBe('rgb(47, 74, 63)');
      return;
    case 'confirmado':
      await confirming(page);
      await page.getByRole('button', { name: 'Enviar resposta' }).click();
      await expect(page.locator('h1')).toHaveText('Presença confirmada!');
      return;
    case 'recusado':
      await page.getByLabel('Nome completo').fill('Ana Souza');
      await page.getByLabel('Não poderei comparecer').check();
      await page.getByRole('button', { name: 'Enviar resposta' }).click();
      await expect(page.locator('h1')).toHaveText('Resposta registrada');
      return;
    case 'alterar':
      await confirming(page);
      await page.getByRole('button', { name: 'Enviar resposta' }).click();
      await page.getByRole('button', { name: 'Alterar minha resposta' }).click();
      await expect(page.getByText('Por segurança, não mostramos o documento.')).toBeVisible();
      return;
    case 'sessao-vencida':
      await confirming(page);
      await page.getByRole('button', { name: 'Enviar resposta' }).click();
      await page.getByRole('button', { name: 'Alterar minha resposta' }).click();
      await page.getByLabel('Não poderei comparecer').check();
      await page.getByRole('button', { name: 'Enviar resposta' }).click();
      await expect(page.locator('h1')).toHaveText('Não é mais possível alterar por aqui.');
      await expect(page.locator('h1')).toBeFocused();
      await expect(page.locator('form')).toHaveCount(0);
      return;
    case 'nome-duplicado':
      await confirming(page);
      await page.getByRole('button', { name: 'Enviar resposta' }).click();
      await expect(page.getByText('Já recebemos uma resposta com esse nome.')).toBeVisible();
      return;
  }
}

test.beforeEach(async ({ page }) => {
  test.skip(test.info().project.name !== 'exemplo', 'roda só com a configuração de exemplo');
  // Lista de presentes ligada (#20); o caso desligado fica em flag-presentes.e2e.ts.
  await mockGiftsFlag(page, true);
});

for (const { width, label } of WIDTHS) {
  test.describe(`confirmação de presença em ${label}`, () => {
    for (const state of STATES) {
      test(`${state}: sem rolagem horizontal, axe limpo, alvos e campos no tamanho`, async ({
        page,
      }) => {
        await goTo(page, width, state);

        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow).toBeLessThanOrEqual(0);

        const results = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .exclude('.honeypot')
          .analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

        const sizes = await page
          .locator('main a, main button, footer a, main input.field, main .radio-card')
          .evaluateAll((els) =>
            els.map((el) => {
              const box = el.getBoundingClientRect();
              return {
                name:
                  el.textContent.trim() ||
                  el.getAttribute('name') ||
                  el.getAttribute('class') ||
                  '',
                kind: el.matches('.btn, input.field') ? 48 : el.matches('.radio-card') ? 56 : 44,
                width: box.width,
                height: box.height,
                font: el.matches('input') ? getComputedStyle(el).fontSize : null,
              };
            }),
          );
        for (const target of sizes) {
          expect
            .soft(target.height, `altura de "${target.name}"`)
            .toBeGreaterThanOrEqual(target.kind);
          expect.soft(target.width, `largura de "${target.name}"`).toBeGreaterThanOrEqual(44);
          if (target.font) expect.soft(target.font, `fonte de "${target.name}"`).toBe('16px');
        }

        const card = await page.locator('main .card').first().boundingBox();
        expect(card?.width ?? 0).toBeLessThanOrEqual(36 * 16);
        // Margem lateral do sistema visual (#3): 16 px abaixo de 400 px, 24 px ou mais acima.
        if (width < 400) expect(card?.x).toBe(16);
        else expect(card?.x ?? 0).toBeGreaterThanOrEqual(24);

        const dir = process.env['QA_SCREENSHOTS_DIR'];
        if (dir && SCREENSHOT_WIDTHS.has(width)) {
          mkdirSync(dir, { recursive: true });
          const shot = (suffix: string) =>
            page.screenshot({
              path: join(dir, `${String(width)}px-${state}${suffix}.png`),
              fullPage: true,
              animations: 'disabled',
              caret: 'hide',
            });
          await shot('');
          const details = page.locator('details#como-tratamos-seus-dados');
          if ((await details.count()) > 0) {
            await details.evaluate((el: HTMLDetailsElement) => {
              el.open = true;
            });
            await shot('-dados-abertos');
          }
        }
      });
    }

    test('o botão de enviar ocupa a largura toda até 640 px e mantém a largura ao enviar', async ({
      page,
    }) => {
      await page.route('**/api/rsvp', () => undefined);
      await open(page, width);
      await confirming(page);
      const button = page.locator('button[type="submit"]');
      const before = await button.boundingBox();
      const form = await page.locator('form').boundingBox();
      if (width < 640) expect(before?.width).toBeCloseTo(form?.width ?? 0, 0);

      await button.click();
      await expect(button).toHaveText('Enviando…');
      const after = await button.boundingBox();
      expect(after?.width).toBeCloseTo(before?.width ?? 0, 0);
    });
  });
}

/** Razão de contraste WCAG entre duas cores rgb(). */
function contrast(a: string, b: string): number {
  const lum = (rgb: string) => {
    const [r, g, bl] = (rgb.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map((v) => {
      const c = Number(v) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (bl ?? 0);
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

test('"Enviando…" mantém o verde cheio com texto branco (contraste de 9,7:1) e aria-disabled', async ({
  page,
}) => {
  await page.route('**/api/rsvp', () => undefined);
  await open(page, 390);
  await confirming(page);
  const button = page.locator('button[type="submit"]');
  await button.click();
  await expect(button).toHaveText('Enviando…');
  await expect(button).toHaveAttribute('aria-disabled', 'true');
  await page.mouse.move(0, 0); // sem hover

  const read = () =>
    button.evaluate((el) => {
      const css = getComputedStyle(el);
      return { bg: css.backgroundColor, color: css.color, opacity: css.opacity };
    });
  await expect.poll(async () => (await read()).bg).toBe('rgb(47, 74, 63)');
  const style = await read();
  expect(style).toEqual({ bg: 'rgb(47, 74, 63)', color: 'rgb(255, 255, 255)', opacity: '1' });
  expect(Math.round(contrast(style.bg, style.color) * 10) / 10).toBe(9.7);
});

test('"Presença confirmada!": alterar e outra pessoa com 44 px de toque e aviso em 15 px', async ({
  page,
}) => {
  await goTo(page, 360, 'confirmado');

  for (const name of ['Alterar minha resposta', 'Responder por outra pessoa']) {
    const box = await page.getByRole('button', { name }).boundingBox();
    expect(box?.height ?? 0, name).toBeGreaterThanOrEqual(44);
  }
  const note = page.getByText('Você pode alterar enquanto esta aba estiver aberta.');
  expect(await note.evaluate((el) => getComputedStyle(el).fontSize)).toBe('15px');
});

test('o link "Como tratamos seus dados" abre o bloco recolhido e foca o resumo', async ({
  page,
}) => {
  await open(page, 390);
  const details = page.locator('details#como-tratamos-seus-dados');
  await expect(details).not.toHaveAttribute('open');
  await page.getByLabel('Confirmarei presença').check();

  await page.getByRole('link', { name: 'Como tratamos seus dados' }).click();

  await expect(details).toHaveAttribute('open');
  await expect(details.locator('summary')).toBeFocused();
  await expect(page.getByText('Correção ou exclusão:')).toBeVisible();
});

test('foco: anel de 3 px #1F3A8A com afastamento de 3 px em todos os focáveis do formulário', async ({
  page,
}) => {
  await open(page, 390);
  const seen: string[] = [];
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    const ring = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const style = getComputedStyle(el);
      return {
        id: el.id || el.textContent.trim(),
        style: style.outlineStyle,
        width: style.outlineWidth,
        color: style.outlineColor,
        offset: style.outlineOffset,
      };
    });
    if (!ring) break;
    seen.push(ring.id);
    expect(ring, `foco em ${ring.id}`).toMatchObject({
      style: 'solid',
      width: '3px',
      color: 'rgb(31, 58, 138)',
      offset: '3px',
    });
    // Só com teclado: marca "Confirmarei presença" com Espaço e o campo aparece depois do grupo.
    if (ring.id === 'rsvp-sim') {
      await page.keyboard.press('Space');
      await expect(page.getByLabel('RG ou CPF')).toBeVisible();
    }
  }
  expect(seen.slice(0, 3)).toEqual(['rsvp-name', 'rsvp-sim', 'rsvp-document']);
  expect(seen).not.toContain('rsvp-website');
});

test('ao recusar, o documento sai do Tab e do envio; recarregar na mesma aba mantém a resposta', async ({
  page,
}) => {
  const sent: unknown[] = [];
  await page.route('**/api/rsvp', async (route) => {
    sent.push(route.request().postDataJSON());
    await reply(route, 200, ok('Ana Souza', false));
  });
  await page.route('**/api/rsvp/session', (route) =>
    reply(route, 200, { ok: true, name: 'Ana Souza', attending: false }),
  );
  await open(page, 390);
  await confirming(page);
  await page.getByLabel('Não poderei comparecer').check();
  await expect(page.locator('input[name="document"]')).toHaveCount(0);

  await page.getByRole('button', { name: 'Enviar resposta' }).click();
  await expect(page.locator('h1')).toHaveText('Resposta registrada');
  expect(sent).toEqual([{ name: 'Ana Souza', attending: false, website: '' }]);
  const stored = await page.evaluate(() => ({
    session: Object.fromEntries(Object.entries(sessionStorage)),
    local: localStorage.length,
    cookie: document.cookie,
  }));
  expect(stored).toEqual({ session: { 'rsvp.editToken': 'tok' }, local: 0, cookie: '' });

  await page.reload();
  await expect(page.locator('h1')).toHaveText('Resposta registrada');
});

test('outra aba não herda a sessão de edição', async ({ page, context }) => {
  await page.route('**/api/rsvp', (route) => reply(route, 200, ok('Ana Souza', true)));
  await open(page, 390);
  await confirming(page);
  await page.getByRole('button', { name: 'Enviar resposta' }).click();
  await expect(page.locator('h1')).toHaveText('Presença confirmada!');

  const other = await context.newPage();
  await open(other, 390);
  await expect(other.locator('h1')).toHaveText('Confirme sua presença');
});
