import type { DocumentError } from './document';

/** Textos aprovados pelo Ateliê para a confirmação de presença. */
export const MESSAGES = {
  name: {
    missing: 'Informe seu nome completo.',
    'first-last': 'Informe nome e sobrenome.',
    // Só alcançável sem o maxlength do campo (robôs); reaproveita o texto aprovado.
    'too-long': 'Informe seu nome completo.',
    duplicate:
      'Já recebemos uma resposta com esse nome. Para alterar, fale com os noivos no WhatsApp. Se for outra pessoa com o mesmo nome, acrescente um sobrenome.',
  },
  attending: { missing: 'Escolha se você vai comparecer.' },
  document: {
    missing: 'Informe seu RG ou CPF para a portaria.',
    'invalid-cpf': 'Esse CPF não parece correto. Confira os números.',
    'invalid-rg': 'Esse RG não parece correto. Digite como está no documento.',
  } satisfies Record<DocumentError, string>,
  revealDocument: 'Informe seu RG ou CPF no campo abaixo.',
  hideDocument: 'Não vamos pedir seu documento.',
  sessionExpired:
    'Não é mais possível alterar esta resposta por aqui. Fale com os noivos no WhatsApp. Para responder por outra pessoa, recarregue a página.',
  network: 'Não foi possível enviar agora. Seus dados continuam aqui. Tente de novo.',
} as const;
