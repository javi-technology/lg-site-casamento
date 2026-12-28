import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SITE_CONFIG, type SiteConfig } from '../site-config.model';
import { provideGiftsFlag } from '../testing';
import { NOW } from './clock';
import { RsvpApi, type SessionOutcome, type SubmitOutcome, type SubmitPayload } from './rsvp-api';
import { RsvpPage } from './rsvp-page';
import { RSVP_STORAGE, SESSION_KEY } from './rsvp-session';

class FakeApi {
  submits: SubmitPayload[] = [];
  sessions: string[] = [];
  nextSubmit: () => Promise<SubmitOutcome> = () =>
    Promise.resolve({
      kind: 'ok',
      editToken: 'tok-1',
      name: 'Ana Souza',
      attending: true,
      updated: false,
    });
  nextSession: () => Promise<SessionOutcome> = () => Promise.resolve({ kind: 'not-found' });

  submit(payload: SubmitPayload): Promise<SubmitOutcome> {
    this.submits.push(payload);
    return this.nextSubmit();
  }

  session(token: string): Promise<SessionOutcome> {
    this.sessions.push(token);
    return this.nextSession();
  }
}

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    clear: () => {
      data.clear();
    },
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => {
      data.delete(k);
    },
    setItem: (k, v) => {
      data.set(k, v);
    },
  };
}

const CONFIG: SiteConfig = {
  coupleNames: 'Ana & Bruno',
  whatsappNumber: '+55 11 90000-0000',
  whatsappMessage: '',
  mapUrl: 'https://www.google.com/maps/search/?api=1&query=Andar43',
};

interface Setup {
  now?: Date;
  storage?: Storage;
  api?: FakeApi;
  config?: SiteConfig;
  /** Flag da lista de presentes (#20); ligada por padrão nos testes. */
  giftsEnabled?: boolean;
}

let fixture: ComponentFixture<RsvpPage>;
let page: HTMLElement;
let api: FakeApi;
let storage: Storage;

async function render(options: Setup = {}): Promise<void> {
  api = options.api ?? new FakeApi();
  storage = options.storage ?? memoryStorage();
  const now = options.now ?? new Date('2027-01-05T10:00:00-03:00');
  TestBed.configureTestingModule({
    imports: [RsvpPage],
    providers: [
      provideRouter([]),
      { provide: RsvpApi, useValue: api },
      { provide: RSVP_STORAGE, useValue: storage },
      { provide: NOW, useValue: () => now },
      { provide: SITE_CONFIG, useValue: options.config ?? CONFIG },
      provideGiftsFlag(options.giftsEnabled ?? true),
    ],
  });
  fixture = TestBed.createComponent(RsvpPage);
  page = fixture.nativeElement as HTMLElement;
  document.body.appendChild(page);
  await settle();
}

async function settle(): Promise<void> {
  await fixture.whenStable();
  await new Promise((resolve) => setTimeout(resolve));
  await fixture.whenStable();
}

afterEach(() => {
  page.remove();
});

const text = (el: Element | null | undefined) =>
  (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const $ = (selector: string) => page.querySelector<HTMLElement>(selector);
function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('elemento não encontrado');
  return value;
}
const byLabel = (label: string): HTMLInputElement => {
  const el = [...page.querySelectorAll('label')].find((l) => text(l).startsWith(label));
  const id = el?.getAttribute('for');
  const input = id ? page.querySelector<HTMLInputElement>(`#${id}`) : el?.querySelector('input');
  if (!input) throw new Error(`campo "${label}" não encontrado`);
  return input;
};
const nameInput = () => byLabel('Nome completo');
const docInput = () => page.querySelector<HTMLInputElement>('input[name="document"]');
const doc = () => must(docInput());
const radio = (value: 'sim' | 'nao') =>
  must(page.querySelector<HTMLInputElement>(`input[type="radio"][value="${value}"]`));
const labelOf = (input: HTMLInputElement) => text(page.querySelector(`label[for="${input.id}"]`));
const submitButton = () => must(page.querySelector<HTMLButtonElement>('button[type="submit"]'));
const status = () => text($('[data-testid="anuncio"]'));
const describedText = (el: Element) =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => text(page.querySelector(`#${id}`)))
    .join(' | ');
const links = () => [...page.querySelectorAll('a, button')].map((el) => text(el));

async function type(input: HTMLInputElement, value: string): Promise<void> {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
}

async function blur(input: HTMLInputElement): Promise<void> {
  input.dispatchEvent(new Event('blur'));
  await settle();
}

async function choose(value: 'sim' | 'nao'): Promise<void> {
  radio(value).focus();
  radio(value).click();
  await settle();
}

async function submit(): Promise<void> {
  submitButton().click();
  await settle();
}

async function fillConfirm(value = '529.982.247-25'): Promise<void> {
  await type(nameInput(), 'Ana Souza');
  await choose('sim');
  await type(doc(), value);
}

async function expireWhileEditing(): Promise<void> {
  await fillConfirm();
  await submit();
  must(page.querySelector<HTMLButtonElement>('[data-testid="alterar"]')).click();
  await settle();
  api.nextSubmit = () => Promise.resolve({ kind: 'session-expired' });
  await choose('nao');
  await submit();
}

describe('RsvpPage: estado vazio', () => {
  it('mostra título, prazo, nome, as duas opções, botão, lista de presentes e WhatsApp', async () => {
    await render();

    expect(text($('h1'))).toBe('Confirme sua presença');
    expect(text($('[data-testid="prazo"]'))).toBe('Responda até 13/01/2027');
    expect(nameInput().getAttribute('autocomplete')).toBe('name');
    expect(nameInput().maxLength).toBe(120);
    expect(text($('fieldset legend'))).toBe('Você vai comparecer?');
    expect(labelOf(radio('sim'))).toBe('Confirmarei presença');
    expect(describedText(radio('sim'))).toBe('Pediremos seu RG ou CPF para a portaria.');
    expect(labelOf(radio('nao'))).toBe('Não poderei comparecer');
    expect(radio('sim').checked || radio('nao').checked).toBe(false);
    expect(docInput()).toBeNull();
    expect(text(submitButton())).toBe('Enviar resposta');
    const list = [...page.querySelectorAll('a')].find(
      (a) => text(a) === 'Ver a lista de presentes',
    );
    expect(list?.getAttribute('href')).toBe('/lista-de-presentes');
    expect(text($('footer'))).toBe('Dúvidas? Fale com os noivos no WhatsApp.');
    expect($('footer a')?.getAttribute('href')).toBe('https://wa.me/5511900000000');
  });

  it('tem um honeypot fora da árvore de acessibilidade e do Tab', async () => {
    await render();

    const trap = page.querySelector<HTMLInputElement>('input[name="website"]');
    expect(trap?.tabIndex).toBe(-1);
    expect(trap?.getAttribute('autocomplete')).toBe('off');
    expect(trap?.closest('[aria-hidden="true"]')).not.toBeNull();
  });
});

describe('RsvpPage: campo condicional do documento', () => {
  it('ao confirmar, revela o campo abaixo do grupo sem mover o foco e anuncia uma vez', async () => {
    await render();

    await choose('sim');

    const input = doc();
    expect(document.activeElement).toBe(radio('sim'));
    expect(status()).toBe('Informe seu RG ou CPF no campo abaixo.');
    const fieldset = $('fieldset');
    expect(fieldset?.compareDocumentPosition(input) ?? 0).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(labelOf(input)).toBe('RG ou CPF');
    expect(input.type).toBe('text');
    expect(input.getAttribute('inputmode')).toBe('text');
    expect(input.getAttribute('spellcheck')).toBe('false');
    expect(input.getAttribute('autocapitalize')).toBe('characters');
    expect(input.getAttribute('autocomplete')).toBe('off');
    expect(input.maxLength).toBe(40);
    expect(describedText(input)).toContain('CPF com 11 números, ou RG como está no documento.');
    expect(describedText(input)).toContain(
      'Usamos seu documento só para identificar você na portaria no dia do evento. Só os noivos têm acesso, e apagamos até 15/03/2027, 30 dias depois do casamento.',
    );
    expect(links()).toContain('Como tratamos seus dados');
  });

  it('ao recusar, remove o campo de verdade, mostra o aviso curto e anuncia', async () => {
    await render();
    await choose('sim');

    await choose('nao');

    expect(docInput()).toBeNull();
    expect(page.querySelectorAll('input[name="document"]')).toHaveLength(0);
    expect(status()).toBe('Não vamos pedir seu documento.');
    expect(text($('[data-testid="aviso-recusa"]'))).toBe(
      'Guardamos só seu nome e sua resposta, até 15/03/2027.',
    );
  });

  it('o valor digitado fica só na memória da tela e volta ao confirmar de novo', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    await render();
    await fillConfirm('MG-12.345.678');

    await choose('nao');
    await choose('sim');

    expect(docInput()?.value).toBe('MG-12.345.678');
    expect(storage.length).toBe(0);
    expect(setItem).not.toHaveBeenCalled();
    expect(document.cookie).toBe('');
    setItem.mockRestore();
  });

  it('não envia o documento de quem trocou para a recusa', async () => {
    await render();
    await fillConfirm();
    await choose('nao');

    await submit();

    expect(api.submits).toHaveLength(1);
    expect(api.submits[0]).toEqual({ name: 'Ana Souza', attending: false, website: '' });
  });

  it('ao sair do campo, formata CPF válido e limpa o RG', async () => {
    await render();
    await fillConfirm('529 982 247 25');

    await blur(doc());
    expect(docInput()?.value).toBe('529.982.247-25');

    await type(doc(), 'mg-12.345.678');
    await blur(doc());
    expect(docInput()?.value).toBe('MG12345678');
  });

  it('ao sair do campo, aponta CPF inválido', async () => {
    await render();
    await fillConfirm('529.982.247-24');

    await blur(doc());

    expect(docInput()?.getAttribute('aria-invalid')).toBe('true');
    expect(describedText(doc())).toContain('Esse CPF não parece correto. Confira os números.');
  });
});

describe('RsvpPage: validação ao enviar', () => {
  it('sem nada preenchido, mostra os erros e foca o primeiro inválido', async () => {
    await render();

    await submit();

    expect(api.submits).toHaveLength(0);
    expect(nameInput().getAttribute('aria-invalid')).toBe('true');
    expect(describedText(nameInput())).toContain('Informe seu nome completo.');
    expect(describedText(must($('fieldset')))).toContain('Escolha se você vai comparecer.');
    expect(document.activeElement).toBe(nameInput());
  });

  it('pede nome e sobrenome', async () => {
    await render();
    await type(nameInput(), 'Ana');
    await choose('nao');

    await submit();

    expect(describedText(nameInput())).toContain('Informe nome e sobrenome.');
  });

  it('foca a escolha quando só ela falta', async () => {
    await render();
    await type(nameInput(), 'Ana Souza');

    await submit();

    expect(document.activeElement).toBe(radio('sim'));
  });

  it.each([
    ['', 'Informe seu RG ou CPF para a portaria.'],
    ['111.111.111-11', 'Esse CPF não parece correto. Confira os números.'],
    ['1234', 'Esse RG não parece correto. Digite como está no documento.'],
  ])('documento "%s": "%s"', async (value, message) => {
    await render();
    await fillConfirm(value);

    await submit();

    expect(api.submits).toHaveLength(0);
    expect(docInput()?.getAttribute('aria-invalid')).toBe('true');
    expect(describedText(doc())).toContain(message);
    expect(document.activeElement).toBe(docInput());
  });

  it('envia o documento sem pontos, traços e espaços', async () => {
    await render();
    await fillConfirm('529.982.247-25');

    await submit();

    expect(api.submits[0]).toEqual({
      name: 'Ana Souza',
      attending: true,
      document: '52998224725',
      website: '',
    });
  });

  it('mostra os erros que o servidor devolver', async () => {
    await render();
    api.nextSubmit = () => Promise.resolve({ kind: 'invalid', fields: { document: 'invalid-rg' } });
    await fillConfirm('MG12345');

    await submit();

    expect(describedText(doc())).toContain(
      'Esse RG não parece correto. Digite como está no documento.',
    );
    expect(document.activeElement).toBe(docInput());
  });
});

describe('RsvpPage: envio', () => {
  it('enquanto envia, usa aria-disabled e "Enviando…", mantém os campos e não reenvia', async () => {
    await render();
    let resolve!: (value: SubmitOutcome) => void;
    api.nextSubmit = () => new Promise((r) => (resolve = r));
    await fillConfirm();

    await submit();
    expect(submitButton().getAttribute('aria-disabled')).toBe('true');
    expect(submitButton().disabled).toBe(false);
    expect(text(submitButton())).toBe('Enviando…');
    expect(nameInput().value).toBe('Ana Souza');
    await submit();
    expect(api.submits).toHaveLength(1);

    resolve({ kind: 'ok', editToken: 't', name: 'Ana Souza', attending: true, updated: false });
    await settle();
    expect(text($('h1'))).toBe('Presença confirmada!');
  });

  it('na falha de rede, avisa com role="alert" e mantém os dados', async () => {
    await render();
    api.nextSubmit = () => Promise.resolve({ kind: 'network' });
    await fillConfirm();

    await submit();

    expect(text($('[role="alert"]'))).toBe(
      'Não foi possível enviar agora. Seus dados continuam aqui. Tente de novo.',
    );
    expect(nameInput().value).toBe('Ana Souza');
    expect(docInput()?.value).toBe('529.982.247-25');
    expect(submitButton().getAttribute('aria-disabled')).not.toBe('true');
    expect(text(submitButton())).toBe('Enviar resposta');
  });

  it('com nome que já tem resposta em outra sessão, explica e foca o nome', async () => {
    await render();
    api.nextSubmit = () => Promise.resolve({ kind: 'duplicate-name' });
    await fillConfirm();

    await submit();

    expect(nameInput().getAttribute('aria-invalid')).toBe('true');
    expect(describedText(nameInput())).toContain(
      'Já recebemos uma resposta com esse nome. Para alterar, fale com os noivos no WhatsApp. Se for outra pessoa com o mesmo nome, acrescente um sobrenome.',
    );
    expect(document.activeElement).toBe(nameInput());
  });
});

describe('RsvpPage: depois de enviar', () => {
  it('confirmou: cartão com foco no título, role="status" e as ações', async () => {
    await render();
    await fillConfirm();

    await submit();

    const title = $('h1');
    expect(text(title)).toBe('Presença confirmada!');
    expect(document.activeElement).toBe(title);
    expect(title?.closest('[role="status"]')).not.toBeNull();
    expect(text($('[data-testid="resultado"]'))).toContain(
      'Ana, esperamos você no sábado, 13 de fevereiro de 2027, às 17h30, no Andar43.',
    );
    expect($('form')).toBeNull();
    expect(links()).toEqual(
      expect.arrayContaining([
        'Ver lista de presentes',
        'Como chegar',
        'Alterar minha resposta',
        'Responder por outra pessoa',
      ]),
    );
    expect(text(page)).toContain(
      'Você pode alterar enquanto esta aba estiver aberta. Depois, fale com os noivos no WhatsApp.',
    );
    expect(storage.getItem(SESSION_KEY)).toBe('tok-1');
    expect(storage.length).toBe(1);
  });

  it('recusou: "Resposta registrada", sem "Como chegar"', async () => {
    await render();
    api.nextSubmit = () =>
      Promise.resolve({
        kind: 'ok',
        editToken: 't',
        name: 'Ana Souza',
        attending: false,
        updated: false,
      });
    await type(nameInput(), 'Ana Souza');
    await choose('nao');

    await submit();

    expect(text($('h1'))).toBe('Resposta registrada');
    expect(text($('[data-testid="resultado"]'))).toContain('Ana, vamos sentir sua falta.');
    expect(links()).not.toContain('Como chegar');
  });

  it('alterar: reabre com nome e escolha, documento vazio com o aviso, e envia o token', async () => {
    await render();
    await fillConfirm();
    await submit();

    (page.querySelector('[data-testid="alterar"]') as HTMLButtonElement).click();
    await settle();

    expect(nameInput().value).toBe('Ana Souza');
    expect(radio('sim').checked).toBe(true);
    expect(docInput()?.value).toBe('');
    expect(describedText(doc())).toContain(
      'Por segurança, não mostramos o documento. Informe de novo.',
    );
    const reset = must($('#rsvp-document-reset'));
    expect(reset.classList.contains('hint')).toBe(false);
    expect(reset.classList.contains('notice')).toBe(true);
    const editing = must($('[data-testid="alterando"]'));
    expect(text(editing)).toBe('Você está alterando sua resposta.');
    expect(must($('h1')).compareDocumentPosition(editing)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    api.nextSubmit = () =>
      Promise.resolve({
        kind: 'ok',
        editToken: 'tok-1',
        name: 'Ana Souza',
        attending: false,
        updated: true,
      });
    await choose('nao');
    await submit();

    expect(api.submits[1]).toEqual({
      name: 'Ana Souza',
      attending: false,
      editToken: 'tok-1',
      website: '',
    });
    expect(text($('[role="status"]'))).toContain(
      'Resposta atualizada. Vale a última que você enviou.',
    );
  });

  it('na tela de alterar, o prazo vem logo abaixo do título e o aviso de alteração depois', async () => {
    await render();
    await fillConfirm();
    await submit();

    must(page.querySelector<HTMLButtonElement>('[data-testid="alterar"]')).click();
    await settle();

    const title = must($('h1'));
    const deadline = must($('[data-testid="prazo"]'));
    const editing = must($('[data-testid="alterando"]'));
    expect(title.nextElementSibling).toBe(deadline);
    expect(deadline.compareDocumentPosition(editing)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('sessão vencida: troca o formulário por um cartão com alerta, foco no título e o token limpo', async () => {
    await render();

    await expireWhileEditing();

    expect(storage.getItem(SESSION_KEY)).toBeNull();
    expect($('form')).toBeNull();
    expect(page.querySelectorAll('input')).toHaveLength(0);
    expect([...page.querySelectorAll('button')].map((b) => text(b))).not.toContain(
      'Enviar resposta',
    );
    const title = must($('h1'));
    expect(text(title)).toBe('Não é mais possível alterar por aqui.');
    expect(document.activeElement).toBe(title);
    const alert = must($('[role="alert"]'));
    expect(alert.contains(title)).toBe(true);
    expect(text(alert)).toContain('Para alterar sua resposta, fale com os noivos no WhatsApp.');
    expect(text(page)).not.toContain('recarregue a página');
  });

  it('sessão vencida: WhatsApp em nova aba, outra pessoa e lista de presentes', async () => {
    await render();

    await expireWhileEditing();

    const whatsapp = must(
      [...page.querySelectorAll('a')].find((a) => text(a) === 'Falar com os noivos no WhatsApp'),
    );
    expect(whatsapp.getAttribute('href')).toBe('https://wa.me/5511900000000');
    expect(whatsapp.getAttribute('target')).toBe('_blank');
    expect(whatsapp.getAttribute('rel')).toBe('noopener noreferrer');
    expect(whatsapp.getAttribute('aria-label')).toBe(
      'Falar com os noivos no WhatsApp, abre em outra aba',
    );
    expect(whatsapp.classList.contains('btn-primary')).toBe(true);
    const list = must(
      [...page.querySelectorAll('a')].find((a) => text(a) === 'Ver a lista de presentes'),
    );
    expect(list.classList.contains('text-link')).toBe(true);

    const other = must(
      [...page.querySelectorAll('button')].find((b) => text(b) === 'Responder por outra pessoa'),
    );
    expect(other.classList.contains('btn-secondary')).toBe(true);
    other.click();
    await settle();

    expect(text($('h1'))).toBe('Confirme sua presença');
    expect(nameInput().value).toBe('');
    expect(radio('sim').checked || radio('nao').checked).toBe(false);
    expect($('[data-testid="alterando"]')).toBeNull();
  });

  it('sessão vencida sem WhatsApp configurado: sem o botão, como no rodapé', async () => {
    await render({ config: { ...CONFIG, whatsappNumber: '' } });

    await expireWhileEditing();

    expect(text($('h1'))).toBe('Não é mais possível alterar por aqui.');
    expect([...page.querySelectorAll('a')].map((a) => text(a))).not.toContain(
      'Falar com os noivos no WhatsApp',
    );
  });

  it('depois do envio, o documento não fica na memória da tela', async () => {
    await render();
    await fillConfirm();

    await submit();

    const instance = fixture.componentInstance as unknown as { documentValue: () => string };
    expect(instance.documentValue()).toBe('');
  });

  it('cancelar alteração volta ao cartão de confirmado sem mudar nada', async () => {
    await render();
    await fillConfirm();
    await submit();
    must(page.querySelector<HTMLButtonElement>('[data-testid="alterar"]')).click();
    await settle();
    await choose('nao');

    const cancel = [...page.querySelectorAll('button')].find(
      (b) => text(b) === 'Cancelar alteração',
    );
    must(cancel).click();
    await settle();

    expect(api.submits).toHaveLength(1);
    const title = $('h1');
    expect(text(title)).toBe('Presença confirmada!');
    expect(document.activeElement).toBe(title);
    expect(text($('[data-testid="resultado"]'))).not.toContain('Resposta atualizada');
  });

  it('responder por outra pessoa não mostra o aviso de alteração', async () => {
    await render();
    await fillConfirm();
    await submit();

    must(page.querySelector<HTMLButtonElement>('[data-testid="outra-pessoa"]')).click();
    await settle();

    expect($('[data-testid="alterando"]')).toBeNull();
  });

  it('responder por outra pessoa: formulário vazio, sem token; o novo token passa a valer', async () => {
    await render();
    await fillConfirm();
    await submit();

    (page.querySelector('[data-testid="outra-pessoa"]') as HTMLButtonElement).click();
    await settle();

    expect(nameInput().value).toBe('');
    expect(radio('sim').checked || radio('nao').checked).toBe(false);
    expect(docInput()).toBeNull();
    api.nextSubmit = () =>
      Promise.resolve({
        kind: 'ok',
        editToken: 'tok-2',
        name: 'Bruno Lima',
        attending: false,
        updated: false,
      });
    await type(nameInput(), 'Bruno Lima');
    await choose('nao');
    await submit();

    expect(api.submits[1]).toEqual({ name: 'Bruno Lima', attending: false, website: '' });
    expect(storage.getItem(SESSION_KEY)).toBe('tok-2');
    (page.querySelector('[data-testid="alterar"]') as HTMLButtonElement).click();
    await settle();
    expect(nameInput().value).toBe('Bruno Lima');
  });
});

describe('RsvpPage: recarregar na mesma aba', () => {
  it('com token na sessão, volta ao cartão da resposta', async () => {
    const api = new FakeApi();
    api.nextSession = () => Promise.resolve({ kind: 'ok', name: 'Ana Souza', attending: false });

    await render({ api, storage: memoryStorage({ [SESSION_KEY]: 'tok-9' }) });

    expect(api.sessions).toEqual(['tok-9']);
    expect(text($('h1'))).toBe('Resposta registrada');
    expect(links()).toContain('Alterar minha resposta');
  });

  it('com token que o servidor não conhece, limpa a sessão e mostra o formulário', async () => {
    await render({ storage: memoryStorage({ [SESSION_KEY]: 'velho' }) });

    expect(storage.getItem(SESSION_KEY)).toBeNull();
    expect(text($('h1'))).toBe('Confirme sua presença');
  });
});

describe('RsvpPage: prazo encerrado', () => {
  it('depois de 13/01/2027 23h59, mostra o estado de prazo encerrado', async () => {
    await render({ now: new Date('2027-01-14T00:00:00-03:00') });

    expect(text($('h1'))).toBe('O prazo para responder terminou');
    expect(text(page)).toContain(
      'Terminou em 13/01/2027. Se precisar de ajuda, fale com os noivos no WhatsApp.',
    );
    expect(links()).toContain('Ver a lista de presentes');
    expect($('form')).toBeNull();
    expect(text(page)).not.toContain('Sua resposta não foi enviada.');
  });

  it('no limite (23h59min59s) ainda mostra o formulário', async () => {
    await render({ now: new Date('2027-01-13T23:59:59-03:00') });

    expect(text($('h1'))).toBe('Confirme sua presença');
  });

  it('se o servidor recusar pelo prazo, avisa que a resposta não foi enviada', async () => {
    await render();
    api.nextSubmit = () => Promise.resolve({ kind: 'deadline' });
    await fillConfirm();

    await submit();

    const title = $('h1');
    expect(text(title)).toBe('O prazo para responder terminou');
    expect(document.activeElement).toBe(title);
    expect(text($('main'))).toMatch(/^Sua resposta não foi enviada\./);
  });
});

describe('RsvpPage: como tratamos seus dados', () => {
  it('explica quem coleta, quais dados, finalidade, acesso, descarte e como pedir correção', async () => {
    await render();

    const section = $('#como-tratamos-seus-dados');
    const content = text(section);
    expect(text(section?.querySelector('h2'))).toBe('Como tratamos seus dados');
    expect(content).toContain('noivos');
    expect(content).toContain('nome, resposta e documento de quem confirma');
    expect(content).toContain('portaria');
    expect(content).toContain('15/03/2027');
    expect(content).toContain('WhatsApp');
  });

  it('fica recolhido num details fechado, com o título no summary', async () => {
    await render();

    const details = page.querySelector<HTMLDetailsElement>('details#como-tratamos-seus-dados');
    expect(details).not.toBeNull();
    expect(details?.open).toBe(false);
    expect(text(details?.querySelector('summary'))).toBe('Como tratamos seus dados');
  });

  it('o link abre o details e leva o foco para ele', async () => {
    await render();
    await choose('sim');

    const link = [...page.querySelectorAll('a')].find(
      (a) => text(a) === 'Como tratamos seus dados',
    );
    must(link).click();
    await settle();

    const details = must(page.querySelector<HTMLDetailsElement>('#como-tratamos-seus-dados'));
    expect(details.open).toBe(true);
    expect(document.activeElement).toBe(details.querySelector('summary'));
  });

  it('no prazo encerrado fica escondido', async () => {
    await render({ now: new Date('2027-01-14T00:00:00-03:00') });

    expect($('#como-tratamos-seus-dados')).toBeNull();
  });
});

describe('RsvpPage: lista de presentes atrás da flag (#20)', () => {
  const nextSteps = () => $('nav[aria-label="Próximos passos"]');
  const ok =
    (attending: boolean, updated = false) =>
    () =>
      Promise.resolve({
        kind: 'ok' as const,
        editToken: 't',
        name: 'Ana Souza',
        attending,
        updated,
      });

  /** Nada de presentes no DOM (nem escondido) e nenhum contêiner de ações vazio. */
  function expectNoGifts(): void {
    expect(page.querySelector('a[href*="presentes"]')).toBeNull();
    expect(text(page)).not.toMatch(/presente/i);
    const labels = [...page.querySelectorAll('[aria-label]')].map((el) =>
      el.getAttribute('aria-label'),
    );
    expect(labels.join(' ')).not.toMatch(/presente/i);
    // Fora a região viva do anúncio (role="status"), nenhum bloco de ações ou parágrafo vazio.
    for (const box of page.querySelectorAll('nav, p:not([role])')) {
      expect(text(box)).not.toBe('');
    }
  }

  async function answer(attending: boolean, updated = false): Promise<void> {
    await render({ giftsEnabled: false });
    api.nextSubmit = ok(attending, updated);
    if (attending) {
      await fillConfirm();
    } else {
      await type(nameInput(), 'Ana Souza');
      await choose('nao');
    }
    await submit();
  }

  describe('desligada', () => {
    it('formulário: sem o link para a lista', async () => {
      await render({ giftsEnabled: false });

      expect(text($('h1'))).toBe('Confirme sua presença');
      expectNoGifts();
    });

    it.each([
      ['confirmado', false],
      ['presença alterada', true],
    ])('%s: "Como chegar" vira o botão principal, com os links abaixo', async (_caso, updated) => {
      await answer(true, updated);

      expect(text($('h1'))).toBe('Presença confirmada!');
      const steps = [...(nextSteps()?.children ?? [])] as HTMLElement[];
      expect(steps.map((el) => text(el))).toEqual(['Como chegar']);
      expect(steps[0]?.classList.contains('btn-primary')).toBe(true);
      expect(steps[0]?.classList.contains('btn-secondary')).toBe(false);
      expect(steps[0]?.getAttribute('aria-label')).toBe('Como chegar, abre o mapa em outra aba');
      expect(links()).toEqual(
        expect.arrayContaining(['Alterar minha resposta', 'Responder por outra pessoa']),
      );
      expectNoGifts();
    });

    it('recusado: nada muda além de sumir a lista, sem bloco de ações vazio', async () => {
      await answer(false);

      expect(text($('h1'))).toBe('Resposta registrada');
      expect(nextSteps()).toBeNull();
      expect(links()).not.toContain('Como chegar');
      expect(links()).toEqual(
        expect.arrayContaining(['Alterar minha resposta', 'Responder por outra pessoa']),
      );
      expectNoGifts();
    });

    it('sessão vencida: WhatsApp e outra pessoa, sem o link para a lista', async () => {
      await render({ giftsEnabled: false });
      await expireWhileEditing();

      expect(links()).toEqual(
        expect.arrayContaining(['Falar com os noivos no WhatsApp', 'Responder por outra pessoa']),
      );
      expectNoGifts();
    });

    it('prazo encerrado: sem o botão e sem o bloco de ações vazio', async () => {
      await render({ giftsEnabled: false, now: new Date('2027-01-14T00:00:00-03:00') });

      expect(text($('h1'))).toBe('O prazo para responder terminou');
      expect(nextSteps()).toBeNull();
      expectNoGifts();
    });
  });

  describe('ligada', () => {
    it('confirmado: lista como principal e "Como chegar" como secundário, como antes', async () => {
      await render({ giftsEnabled: true });
      api.nextSubmit = ok(true);
      await fillConfirm();
      await submit();

      const steps = [...(nextSteps()?.children ?? [])] as HTMLElement[];
      expect(steps.map((el) => text(el))).toEqual(['Ver lista de presentes', 'Como chegar']);
      expect(steps[0]?.classList.contains('btn-primary')).toBe(true);
      expect(steps[1]?.classList.contains('btn-secondary')).toBe(true);
    });

    it('recusado: só o botão da lista', async () => {
      await render({ giftsEnabled: true });
      api.nextSubmit = ok(false);
      await type(nameInput(), 'Ana Souza');
      await choose('nao');
      await submit();

      expect([...(nextSteps()?.children ?? [])].map((el) => text(el))).toEqual([
        'Ver lista de presentes',
      ]);
    });
  });
});
