import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { GIFT_CATALOG } from './gifts';
import { GIFT_PHOTOS, PROVISIONAL_PHOTO, isProvisionalPhoto, photoFor } from './photos';

// Catálogo real da issue #24: 20 presentes, sem quantidade. As fotos ficam só em photos.ts.

const ROOT = resolve(import.meta.dirname, '../../..');

describe('catálogo real (#24)', () => {
  it('tem os 20 presentes da issue, com nomes e valores exatos, nesta ordem', () => {
    expect(GIFT_CATALOG.map((g) => [g.order, g.name, g.priceCents])).toEqual([
      [1, 'Um pedido de iFood', 10000],
      [2, 'Oportunidade do noivo estar certo na briga', 12000],
      [3, 'Contribuição pro fundo de compras por impulso', 13500],
      [4, 'Uma contribuição para a herança dos gatos', 15000],
      [5, 'Um mês de paz e harmonia no lar', 16000],
      [6, 'Uma dose de Mounjaro do Paraguai pros noivos', 17000],
      [7, 'Pet sitter para cuidar dos gatos na lua de mel', 18000],
      [8, 'Panela de pressão elétrica', 19000],
      [9, 'Adesivo de nicotina do noivo', 11000],
      [10, 'Castelinho pros gatos', 20000],
      [11, 'Batedeira planetária', 23000],
      [12, 'Robô limpa-vidros', 25000],
      [13, 'Um dia de spa para a noiva', 26000],
      [14, 'Máquina de gelo', 28000],
      [15, 'Uma noite extra de lua de mel', 30000],
      [16, 'Adega climatizada', 35000],
      [17, 'Uma viagem surpresa', 40000],
      [18, 'Robô aspirador', 45000],
      [19, 'Máquina de lavar louça', 50000],
      [20, 'Máquina lava e seca', 100000],
    ]);
  });

  it('usa ids únicos que servem de URL (/lista-de-presentes/<id>/presentear)', () => {
    const ids = GIFT_CATALOG.map((g) => g.id);
    expect(new Set(ids).size).toBe(20);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it('não tem quantidade, cota nem foto no catálogo', () => {
    for (const gift of GIFT_CATALOG) {
      expect(Object.keys(gift).sort()).toEqual(['id', 'name', 'order', 'priceCents']);
    }
  });
});

describe('fotos dos presentes (#24)', () => {
  it('tem exatamente uma foto por presente do catálogo', () => {
    expect(Object.keys(GIFT_PHOTOS).sort()).toEqual(GIFT_CATALOG.map((g) => g.id).sort());
    for (const gift of GIFT_CATALOG) expect(photoFor(gift.id)).toBe(GIFT_PHOTOS[gift.id]);
  });

  it('por enquanto todas são a foto provisória, que existe em web/public', () => {
    for (const gift of GIFT_CATALOG) expect(isProvisionalPhoto(photoFor(gift.id))).toBe(true);
    expect(PROVISIONAL_PHOTO).toBe('/presentes/provisoria.svg');
    expect(existsSync(resolve(ROOT, 'web/public', PROVISIONAL_PHOTO.slice(1)))).toBe(true);
  });

  it('reconhece só a foto provisória como provisória', () => {
    expect(isProvisionalPhoto('/presentes/provisoria.svg')).toBe(true);
    expect(isProvisionalPhoto(' /presentes/provisoria.svg ')).toBe(true);
    expect(isProvisionalPhoto('/presentes/robo-aspirador.jpg')).toBe(false);
    expect(isProvisionalPhoto('https://lara-e-greg.web.app/presentes/ifood.jpg')).toBe(false);
  });

  it('a foto provisória é neutra: SVG sem texto, para ninguém achar que é a definitiva', () => {
    const svg = readFileSync(resolve(ROOT, 'web/public/presentes/provisoria.svg'), 'utf8');
    expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 400 300"/);
    expect(svg).not.toMatch(/<text|<script|href=/i);
  });

  it('nenhum outro arquivo do código cita caminho de foto de presente (fora testes)', () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = resolve(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== 'testing') walk(path);
        } else if (/\.ts$/.test(entry.name) && !/(\.spec|^testing)\.ts$/.test(entry.name)) {
          if (readFileSync(path, 'utf8').includes('/presentes/')) offenders.push(path);
        }
      }
    };
    walk(resolve(ROOT, 'functions/src'));
    walk(resolve(ROOT, 'web/src/app'));
    expect(offenders.map((p) => p.slice(ROOT.length + 1))).toEqual([
      'functions/src/catalog/photos.ts',
    ]);
  });
});
