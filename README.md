# lg-site-casamento

Site de casamento: lista de presentes, orientações aos convidados e confirmação de presença.

Hoje o site tem a página inicial do convite (issue #3), a lista de presentes com pagamento pelo
Mercado Pago (issue #6) e uma função `health`. A tela de confirmação de presença (#5) ainda é um
placeholder.

## Stack

| Parte      | Tecnologia                                                                 |
| ---------- | -------------------------------------------------------------------------- |
| Web        | Angular 22 (standalone, OnPush), Tailwind CSS 4 via `@tailwindcss/postcss` |
| Testes web | `ng test` (Vitest + jsdom, sem navegador real)                             |
| Layout     | Playwright (Chromium) + axe-core, em `web/e2e/`                            |
| Fontes     | Cormorant Garamond e Source Sans 3 via `@fontsource` (sem Google Fonts)    |
| API        | Cloud Functions 2ª geração, Node 22 + TypeScript, bundle com `tsup`        |
| Testes API | Vitest                                                                     |
| Dados      | Firestore (regras fechadas por padrão)                                     |
| Hospedagem | Firebase Hosting                                                           |

## Estrutura

```
.
├── web/                    # app Angular (workspace npm "web")
│   ├── src/index.html      # documento com lang="pt-BR"
│   ├── src/app/            # componente raiz, rotas e páginas (pages/)
│   ├── src/app/site-config.ts  # configuração do site (nomes, WhatsApp, mapa)
│   ├── public/og-image.png # imagem de compartilhamento (gerada por scripts/)
│   ├── e2e/                # teste de layout em navegador (Playwright)
│   └── .postcssrc.json     # Tailwind CSS 4 via @tailwindcss/postcss
├── functions/              # Cloud Functions (workspace npm "functions")
│   └── src/                # index.ts publica as funções; health.ts e testes *.spec.ts
├── firebase.json           # Hosting, Functions, Firestore e portas dos emuladores
├── .firebaserc             # projeto Firebase (hoje o demo, ver abaixo)
├── firestore.rules         # nega toda leitura e escrita do cliente
├── firestore.indexes.json  # índices (vazio)
└── .github/workflows/ci.yml  # CI de PR, sem deploy
```

## Pré-requisitos

- Node 22 (`.nvmrc`; com nvm, `nvm use`) e npm.
- Java 21+ para os emuladores do Firebase.
- Nenhum login no Firebase é necessário para desenvolver: os emuladores usam o projeto demo.

## Comandos

| Tarefa                 | Comando                                      |
| ---------------------- | -------------------------------------------- |
| Instalar               | `npm install`                                |
| Lint                   | `npm run lint`                               |
| Formatar / conferir    | `npm run format` / `npm run format:check`    |
| Tipos                  | `npm run typecheck`                          |
| Testes (tudo)          | `npm test`                                   |
| Testes de um workspace | `npm test -w web` ou `npm test -w functions` |
| Teste de layout        | `npm run e2e -w web`                         |
| Build                  | `npm run build`                              |
| Frontend local         | `npm start -w web` (http://localhost:4200)   |
| Emuladores             | `npm run emulators`                          |

`npm run emulators` faz o build dos dois workspaces e sobe os emuladores de Functions, Firestore e
Hosting no projeto `demo-lg-site-casamento`:

| Serviço   | Endereço                                                        |
| --------- | --------------------------------------------------------------- |
| UI        | http://127.0.0.1:4010                                           |
| Hosting   | http://127.0.0.1:5012                                           |
| Functions | http://127.0.0.1:5011/demo-lg-site-casamento/us-central1/health |
| Firestore | 127.0.0.1:8081                                                  |

As portas fogem das padrão para não colidir com outros projetos Firebase rodando na mesma
máquina; mude em `firebase.json` se precisar.

## Configuração do convite

O conteúdo fixo do convite (título, data, chegada, local, endereço e traje) fica em
`web/src/app/invitation.ts`. O que os noivos ainda vão definir fica em
**`web/src/app/site-config.ts`**; basta trocar o valor e publicar de novo:

| Campo             | Padrão provisório                           | Efeito                                                                                                                                     |
| ----------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `coupleNames`     | vazio                                       | Nomes entre o título e o filete. Vazio: a página não mostra nomes. Nunca use os nomes de referência do material visual.                    |
| `whatsappNumber`  | vazio                                       | Número com DDI e DDD, em qualquer formato (`+55 11 91234-5678`); só os dígitos entram no `wa.me`. Vazio: o rodapé de WhatsApp não aparece. |
| `whatsappMessage` | vazio                                       | Texto que já vem escrito na conversa (opcional, vai codificado no link).                                                                   |
| `mapUrl`          | busca do Google Maps por Andar43 + endereço | Destino do botão "Como chegar" (abre em outra aba). Pode ser trocado por um link do Waze ou de um local salvo no Maps.                     |

`web/src/app/site-config.example.ts` é um exemplo com dados fictícios, usado só pela
configuração `exemplo` do Angular (`npx ng serve --configuration exemplo` em `web/`) para o teste
de layout e os prints. Ele não entra no build de produção.

### Compartilhamento

Os metadados (`og:*`, `robots: noindex`) ficam em `web/src/index.html`. A imagem
`web/public/og-image.png` é estática; se o texto ou a paleta mudarem, gere de novo com
`npm run og-image -w web`. Antes de publicar, troque `og:image` pela URL absoluta do domínio final
(alguns apps de mensagem ignoram caminho relativo).

## Teste de layout

`npm run e2e -w web` sobe o build de produção duas vezes (configuração padrão e `exemplo`) e
confere, no Chromium, nas larguras 320, 359, 360, 390, 720 (1440 com zoom de 200%), 768, 1024 e
1440 px: ausência de rolagem horizontal, alvos de toque de 44 px (botões de 48 px), axe com WCAG 2.1
AA (inclui contraste) e anel de foco visível. A largura de 320 px cobre o reflow a 400% de uma tela
de 1280 px. Na primeira vez, instale o navegador com `npx playwright install chromium` em `web/`.
As portas são 4321 e 4322; para mudar, use `E2E_PORT=<porta> npm run e2e -w web`.

## Projeto Firebase

Ainda não há projeto Firebase real. O `.firebaserc` aponta para `demo-lg-site-casamento`: projetos
com prefixo `demo-` só funcionam nos emuladores e nunca acessam recursos reais.

Antes do primeiro deploy (que depende de autorização do Vinicius):

1. Troque `demo-lg-site-casamento` pelo ID real em `.firebaserc` (`projects.default`).
2. Se o Hosting usar um site com nome diferente do projeto, adicione `"site"` em `hosting` no
   `firebase.json`.
3. Confira a região das Functions (`us-central1`, em `functions/src/index.ts`) e a localização do
   Firestore.

Nenhum segredo ou credencial fica no repositório; segredos futuros vão para o Secret Manager.

## CI

`.github/workflows/ci.yml` roda em todo PR dois jobs em paralelo: um com `format:check`, `lint`,
`typecheck`, testes e build, e outro com a auditoria de dependências. `.github/workflows/e2e.yml` roda o teste de layout no
Chromium. Não há deploy automático.

### Auditoria de dependências

| Script                | O que checa                                                        | No CI       |
| --------------------- | ------------------------------------------------------------------ | ----------- |
| `npm run audit:prod`  | produção (`--omit=dev`): nenhuma vulnerabilidade moderada ou acima | bloqueante  |
| `npm run audit:all`   | árvore inteira, inclui dev: nenhuma alta ou crítica                | informativo |
| `npm run audit:check` | os dois acima, para uso local                                      | —           |

A auditoria fica num job próprio para que uma falha de advisory ou do endpoint do npm nunca esconda
o resultado de lint, tipos, testes e build. No CI só a produção bloqueia; a árvore inteira roda como
passo informativo (`continue-on-error`), e um alerta alto ali deve virar issue.

Riscos aceitos (issue #4): 14 alertas moderados vêm só do `firebase-tools` (CLI dos emuladores e do
deploy, devDependency), em `@google-cloud/pubsub`, `@opentelemetry/core`, `glob`, `minimatch`,
`uuid`, `gaxios` e afins. Nada disso vai para o site publicado nem para o bundle das Functions, e a
única correção é o `firebase-tools` 16 (major). Reavaliar ao migrar para o `firebase-tools` 16 ou se
algum desses alertas subir para alta.

O `@grpc/grpc-js` (alta, GHSA-m9gg-hp2v-232j e GHSA-f596-whhp-79r4) vinha do
`@firebase/rules-unit-testing` 5, usado só nos testes das regras: ele puxava o `firebase` 12, cujo
Firestore fixava o `@grpc/grpc-js` 1.9. Foi corrigido subindo o pai para o
`@firebase/rules-unit-testing` 6 (`firebase` 13, `@grpc/grpc-js` 1.14), sem override.

O `tar` (alta) foi corrigido com `overrides` em `package.json`, que força o `tar` 8 dentro do
`firebase-tools` 15 (mesma versão usada pelo `firebase-tools` 16). O override é escopado a
`firebase-tools@^15.38.0` (a mesma faixa da devDependency) e deixa de valer sozinho na migração para
o 16; remova-o nessa hora.

## Lista de presentes e pagamento (issue #6)

`/lista-de-presentes` mostra o catálogo com cotas por quantidade, e `/lista-de-presentes/<id>/presentear`
cobra pelo próprio site com o **Payment Brick** do Mercado Pago (checkout transparente: cartão de
crédito à vista e Pix). Os dados do cartão são tokenizados no navegador pelo Mercado Pago e nunca
passam pelo nosso servidor.

### Como funciona

1. **Seus dados**: nome, mensagem (opcional, até 200 caracteres) e e-mail. Ao continuar, a função
   `api` cria uma **reserva de 15 minutos** de uma unidade, numa transação do Firestore (duas
   pessoas nunca levam a última unidade).
2. **Pagamento**: o Brick é montado só depois da reserva. O pagamento vai para `POST /api/pagamentos`
   com o token do cartão (ou Pix); o **valor vem sempre da reserva**, nunca do navegador. Cada
   tentativa usa `X-Idempotency-Key` própria e `external_reference` igual ao id da reserva.
3. **Pix**: o Mercado Pago só aceita validade de 30 minutos a 30 dias, então o Pix vale 31 minutos e a
   reserva se estende até ele vencer (regra confirmada pelo Vinicius). Cartão em análise segura a cota até o resultado.
4. **Confirmação**: a função `mercadoPagoWebhook` confere o `x-signature`, consulta o pagamento na API e
   aplica a transição de forma atômica e idempotente. Aprovado baixa a cota uma vez só; recusado ou
   cancelado depois do prazo libera a cota; Pix pago depois de a cota acabar é **estornado
   automaticamente** (chave de idempotência fixa por pagamento).
5. A função agendada `expireGiftReservations` libera a cada minuto as reservas vencidas (a reserva
   também libera vencidas do mesmo presente na hora).

O navegador guarda só a chave da reserva (UUID) no `localStorage`; o estado vem sempre do servidor.

### Dados no Firestore

| Coleção        | Conteúdo                                                                                            | Leitura pelo cliente |
| -------------- | --------------------------------------------------------------------------------------------------- | -------------------- |
| `gifts`        | `name`, `imageUrl`, `priceCents`, `quantityTotal`, `quantityRemaining`, `quantityReserved`, `order` | pública (só leitura) |
| `reservations` | reserva, status do pagamento, id do pagamento                                                       | nenhuma              |
| `donors`       | nome, mensagem e e-mail de quem presenteou (só os noivos veem, pelo console)                        | nenhuma              |
| `refunds`      | estornos automáticos                                                                                | nenhuma              |

O CPF pedido pelo Mercado Pago vai direto para ele e não é gravado. Os logs só têm ids e status.

**Catálogo real**: cadastre cada presente em `gifts` (id do documento vira a URL) com
`quantityRemaining` igual a `quantityTotal` e `quantityReserved: 0`. Preço em centavos
(`12000` = R$ 120,00). `order` define a posição na lista.

**Seed de exemplo** (só emulador, recusa projeto que não seja `demo-`): com os emuladores no ar,
`npm run seed:emulator -w functions` grava três presentes marcados "(exemplo)".

### Configuração do Mercado Pago

Nas Functions, via Secret Manager (`defineSecret`):

```sh
firebase functions:secrets:set MERCADO_PAGO_ACCESS_TOKEN
firebase functions:secrets:set MERCADO_PAGO_PUBLIC_KEY
firebase functions:secrets:set MERCADO_PAGO_WEBHOOK_SECRET
```

A public key chega ao site por `GET /api/config`, então o web não precisa de rebuild para trocá-la.
Parâmetros (em `functions/.env.<projeto>` ou no prompt do deploy):

| Parâmetro                  | Padrão | Uso                                  |
| -------------------------- | ------ | ------------------------------------ |
| `MERCADO_PAGO_WEBHOOK_URL` | vazio  | `notification_url` de cada pagamento |
| `DONOR_NAME_ENABLED`       | `true` | pede "Seu nome"                      |
| `DONOR_MESSAGE_ENABLED`    | `true` | pede "Mensagem para os noivos"       |

No painel do Mercado Pago (Suas integrações → Webhooks), aponte o evento **Pagamentos** para a URL da
função `mercadoPagoWebhook` (`https://us-central1-<projeto>.cloudfunctions.net/mercadoPagoWebhook`) e
copie a assinatura secreta para `MERCADO_PAGO_WEBHOOK_SECRET`.

Nos emuladores, os segredos vêm de `functions/.secret.local` (no `.gitignore`), com valores falsos:

```
MERCADO_PAGO_ACCESS_TOKEN=fake-emulador
MERCADO_PAGO_PUBLIC_KEY=TEST-chave-publica-emulador
MERCADO_PAGO_WEBHOOK_SECRET=segredo-emulador
```

### Testes

- `npm test -w functions` sobe o emulador do Firestore (`emulators:exec`, precisa de Java) e roda
  reservas, corrida na última unidade, pagamentos, webhook, estorno e as regras do Firestore. O
  Mercado Pago é simulado em memória: nenhum teste acessa a rede. Para usar outras portas, aponte
  `LG_FIREBASE_CONFIG` para outro `firebase.json`.
- `npm run e2e -w web` testa o layout da lista e da página Presentear com a API e o SDK do Mercado
  Pago simulados. `PRINTS_DIR=<pasta> npx playwright test --project=exemplo prints` (em `web/`) gera
  os prints dos estados.

### Antes do primeiro deploy

- Criar as credenciais do Mercado Pago (conta dos noivos) e gravar os três segredos acima.
- Configurar o webhook no painel e `MERCADO_PAGO_WEBHOOK_URL`.
- Cadastrar o catálogo real em `gifts` (fotos em `web/public` ou URLs).
- Confirmar com o Mercado Pago os prazos de devolução do estorno (Pix e cartão) e ajustar o texto da
  página Presentear (há um `TODO(#6)` em `give-gift.html`).
- Publicar os índices de `firestore.indexes.json` (`firebase deploy --only firestore:indexes`).
- Testar um pagamento real em sandbox com as credenciais de teste antes de abrir aos convidados,
  num celular: conferir no Brick real a área de toque, o foco visível e o contraste dos rádios e
  campos (o tema em `payment-brick.ts` não controla a área de toque).
- Fechar a URL direta da função `api` (`https://us-central1-<projeto>.cloudfunctions.net/api`):
  decidir o `ingress` e o App Check. O limite por IP confia no `fastly-client-ip` do Hosting, que
  quem chama a URL direta pode forjar; o limite também é por instância, na memória.

## Fluxo de trabalho

Issue → branch `issue-<N>` a partir da `main` → TDD (Red → Green → Refactor) → PR com
`Closes #<N>`. Commits em Conventional Commits com o escopo da issue, por exemplo
`feat(#1): adiciona página inicial`.
