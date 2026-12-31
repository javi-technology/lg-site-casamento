# lg-site-casamento

Site de casamento: lista de presentes, orientações aos convidados e confirmação de presença.

Hoje o site tem a página inicial do convite (issue #3), a confirmação de presença com proteção de
dados (issue #5, abaixo) e a lista de presentes com pagamento pelo Mercado Pago (issue #6, abaixo).

Todas as rotas HTTP ficam numa única Cloud Function, `api` (issue #18), atrás do rewrite `/api/**`
do Hosting:

| Rota                                                                 | Quem chama   | Proteção                                                       |
| -------------------------------------------------------------------- | ------------ | -------------------------------------------------------------- |
| `GET /api/health`                                                    | qualquer um  | pública, não lê segredo nem Firestore                          |
| `POST /api/rsvp`, `/api/rsvp/session`                                | o site       | limite por IP no Firestore (HMAC do IP com `RSVP_IP_HMAC_KEY`) |
| `/api/presentes`, `/api/config`, `/api/reservas*`, `/api/pagamentos` | o site       | limite por IP na memória da instância                          |
| `POST /api/webhooks/mercado-pago`                                    | Mercado Pago | assinatura `x-signature` com `MERCADO_PAGO_WEBHOOK_SECRET`     |

Além da `api`, só a função agendada `purgeRsvp`. A `api` declara os
quatro segredos, mas cada rota só lê os seus (`functions/src/http/app.ts`).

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
│   └── src/                # index.ts publica as funções; http/app.ts roteia a api; testes *.spec.ts
├── firebase.json           # Hosting, Functions, Firestore e portas dos emuladores
├── .firebaserc             # projeto Firebase real (lg-site-casamento), ver abaixo
├── firestore.rules         # nega toda leitura e escrita do cliente
├── firestore.indexes.json  # índices (vazio)
├── scripts/check-launch-ready.mjs  # trava anti-placeholder do deploy
└── .github/workflows/      # ci.yml e e2e.yml (PR, sem deploy); deploy.yml (manual)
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
| Testes no emulador     | `npm run test:emulator`                      |
| Smoke nos emuladores   | `npm run emulators:smoke`                    |

`npm run emulators` faz o build dos dois workspaces e sobe os emuladores de Functions, Firestore e
Hosting no projeto `demo-lg-site-casamento`:

| Serviço   | Endereço                                                            |
| --------- | ------------------------------------------------------------------- |
| UI        | http://127.0.0.1:4010                                               |
| Hosting   | http://127.0.0.1:5012                                               |
| Functions | http://127.0.0.1:5011/demo-lg-site-casamento/us-central1/api/health |
| Firestore | 127.0.0.1:8081                                                      |

As portas fogem das padrão para não colidir com outros projetos Firebase rodando na mesma
máquina; mude em `firebase.json` se precisar.

## Configuração do convite

O conteúdo fixo do convite (título, data, chegada, local, endereço e traje) fica em
`web/src/app/invitation.ts`. O que os noivos definem fica em
**`web/src/app/site-config.ts`**; basta trocar o valor e publicar de novo:

| Campo             | Valor atual                                 | Efeito                                                                                                                                     |
| ----------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `coupleNames`     | `Lara e Greg` (confirmado na #15)           | Nomes entre o título e o filete. Vazio: a página não mostra nomes.                                                                         |
| `whatsappNumber`  | WhatsApp oficial dos noivos (#15)           | Número com DDI e DDD, em qualquer formato (`+55 11 91234-5678`); só os dígitos entram no `wa.me`. Vazio: o rodapé de WhatsApp não aparece. |
| `whatsappMessage` | vazio                                       | Texto que já vem escrito na conversa (opcional, vai codificado no link).                                                                   |
| `mapUrl`          | busca do Google Maps por Andar43 + endereço | Destino do botão "Como chegar" (abre em outra aba). Pode ser trocado por um link do Waze ou de um local salvo no Maps.                     |

`web/src/app/site-config.example.ts` é um exemplo com dados fictícios, usado só pela
configuração `exemplo` do Angular (`npx ng serve --configuration exemplo` em `web/`) para o teste
de layout e os prints. Ele não entra no build de produção.

### Compartilhamento

Os metadados (`og:*`, `robots: noindex`) ficam em `web/src/index.html`. A imagem
`web/public/og-image.png` é estática; se o texto ou a paleta mudarem, gere de novo com
`npm run og-image -w web`. O `og:image` usa a URL absoluta do domínio final,
`https://lara-e-greg.web.app/og-image.png` (alguns apps de mensagem ignoram caminho relativo), e o
`og:url` aponta para `https://lara-e-greg.web.app/`. O build copia `web/public/` para a raiz do
site, e um teste confere que a URL do `og:image` corresponde a um arquivo de `web/public/`.

## Teste de layout

`npm run e2e -w web` sobe o build de produção duas vezes (configuração padrão e `exemplo`) e
confere, no Chromium, nas larguras 320, 359, 360, 390, 720 (1440 com zoom de 200%), 768, 1024 e
1440 px: ausência de rolagem horizontal, alvos de toque de 44 px (botões de 48 px), axe com WCAG 2.1
AA (inclui contraste) e anel de foco visível. A largura de 320 px cobre o reflow a 400% de uma tela
de 1280 px. Na primeira vez, instale o navegador com `npx playwright install chromium` em `web/`.
As portas são 4321 e 4322; para mudar, use `E2E_PORT=<porta> npm run e2e -w web`.

## Confirmação de presença (issue #5)

Tela em `/confirmar-presenca` (`web/src/app/rsvp/`) e API nas rotas de RSVP da função `api`
(`functions/src/rsvp/`), publicadas pelo Hosting em `POST /api/rsvp` (grava) e
`POST /api/rsvp/session` (lê a resposta da própria sessão). Prazo: 13/01/2027 às 23h59 em São
Paulo; depois disso o servidor responde 410 e a tela mostra o prazo encerrado.

### Dados e LGPD

- **Coleta:** nome e resposta de todos; RG ou CPF **só de quem confirma**. Na recusa o campo some
  da tela e, se vier algum documento, o servidor ignora e nunca grava.
- **Validação nos dois lados:** CPF (11 dígitos) com dígitos verificadores e sem sequência
  repetida; qualquer outro valor é RG, de 5 a 14 caracteres (letras sem acento, números e barra,
  depois de tirar pontos, traços e espaços). A regra é igual em `web/src/app/rsvp/document.ts` e
  `functions/src/rsvp/document.ts` (um teste garante).
- **Exibição:** o documento nunca volta em resposta da API, mensagem de erro ou log, nem para o
  próprio convidado. Os logs têm só o evento e o status HTTP.
- **Descarte:** o job `purgeRsvp` roda todo dia às 0h05 (America/Sao_Paulo). Todo dia ele apaga
  as sessões de edição e as janelas do limite por IP vencidas (`expireAt` no passado); a partir de
  **15/03/2027** (30 dias depois do casamento), apaga as quatro coleções abaixo. Por isso não é
  preciso criar política de TTL no Firestore. Testado no emulador com relógio simulado (`functions/src/rsvp/purge.emulator.spec.ts`).

### Coleções do Firestore

Todas fechadas ao cliente em `firestore.rules` (nenhuma leitura ou escrita, nem autenticado; testado
no emulador). Só as Cloud Functions, pelo Admin SDK, leem e escrevem.

| Coleção            | ID                                   | Conteúdo                                      | Quem acessa                  |
| ------------------ | ------------------------------------ | --------------------------------------------- | ---------------------------- |
| `rsvpResponses`    | SHA-256 do nome normalizado          | `name`, `attending`, `createdAt`, `updatedAt` | noivos (console / Admin SDK) |
| `rsvpDocuments`    | o mesmo ID da resposta               | `type` (`cpf` ou `rg`), `value`, `createdAt`  | noivos (console / Admin SDK) |
| `rsvpEditSessions` | SHA-256 do token de edição           | `responseKey`, `createdAt`, `expireAt`        | só a função                  |
| `rsvpRateLimits`   | HMAC-SHA-256 do IP com chave secreta | `windowStart`, `count`, `expireAt`            | só a função                  |

O ID da resposta vem do nome normalizado (sem acento, sem caixa e sem espaços extras), o que torna
a checagem de nome duplicado atômica: um segundo envio com o mesmo nome, fora da sessão, recebe 409
e a tela pede para falar com os noivos no WhatsApp ou acrescentar um sobrenome, sem expor nada da
outra resposta.

### Alteração da resposta (mesma aba)

Ao gravar uma resposta nova, o servidor gera um token aleatório de 32 bytes, guarda só o SHA-256
dele em `rsvpEditSessions` e devolve o token. A tela guarda o token na `sessionStorage` da aba
(chave `rsvp.editToken`; nunca nome, resposta ou documento). Com ele, "Alterar minha resposta"
reenvia a resposta sem pedir documento para identificar; o documento nunca vem preenchido e, se a
pessoa passar a recusar, o servidor apaga o documento guardado. Recarregar a mesma aba mantém a
sessão; outra aba ou outro dia não tem o token, e o caminho é o WhatsApp. No servidor, a sessão
vale **24 horas** a partir da primeira resposta, ou até o prazo de 13/01/2027 às 23h59, o que vier
antes, e não renova ao alterar. Um token vencido ou desconhecido não lê a resposta (404) e, ao
enviar, é recusado com 409 `session-expired` sem gravar nada (nem uma resposta nova com outro
nome); a tela limpa o token, descarta o que foi digitado e troca o formulário por um cartão
que leva ao WhatsApp dos noivos ou a "Responder por outra pessoa". Se o navegador bloquear a `sessionStorage`, o token fica só na
memória da tela até recarregar. "Responder por outra
pessoa" cria outra resposta e o token novo passa a valer.

### Anti-abuso

Campo honeypot (`website`, fora da árvore de acessibilidade e do Tab): preenchido, a API responde
como sucesso e não grava nada. Limite de 20 envios por IP por hora (janela fixa, em
`functions/src/index.ts`), com 429 tratado na tela como falha de envio.

**Qual IP:** o `Fastly-Client-IP`, que a borda do Firebase Hosting sobrescreve em `/api/rsvp`;
sem ele (emulador ou chamada direta), o último item do `X-Forwarded-For` (o primeiro vem do cliente
e é forjável) e, por fim, `req.ip`. IPv6 é agrupado pelo prefixo /64. A leitura da sessão
(`/api/rsvp/session`) também tem limite, numa janela própria, e responde 429 sem ler o Firestore.
Depois do prazo, o envio é recusado antes de contar no limite.

O ID da janela é o **HMAC-SHA-256 do IP** com uma chave secreta, e não o SHA-256 puro: o espaço
do IPv4 é pequeno, e um hash sem chave seria revertido por força bruta. A chave fica no Secret
Manager (`RSVP_IP_HMAC_KEY`, via `defineSecret`). Escolhemos o segredo fixo em vez de uma chave
diária porque é o mais simples: não exige guardar nem rodar chaves, e as janelas duram uma hora e
saem no descarte diário de qualquer forma. Sem a chave em produção, a função falha em vez de gravar
um hash reversível. Nos emuladores, `npm run emulators` e `npm run emulators:smoke` criam
`functions/.secret.local` (ignorado pelo git) com uma chave fictícia; os testes usam uma chave fixa
de teste.

Antes do primeiro deploy, crie a chave (valor aleatório, nunca no repositório):

```sh
openssl rand -base64 32 | firebase functions:secrets:set RSVP_IP_HMAC_KEY --data-file=-
```

A URL direta da função (`cloudfunctions.net` / `run.app`) aceita um `Fastly-Client-IP` forjado,
porque não passa pela borda do Hosting. Restringir o ingress não resolve sem quebrar o rewrite do
Hosting, e o App Check ainda depende de configuração de produção (ver "Publicação"); até lá, o
limite só é confiável pelo caminho do Hosting.

### Como os noivos consultam as respostas

Por enquanto não há área administrativa (fora do escopo). Consulte pelo
[console do Firestore](https://console.firebase.google.com/) do projeto (coleções `rsvpResponses`
e, para a portaria, `rsvpDocuments` com o mesmo ID) ou por um script com o Admin SDK e credenciais
do projeto, sem salvar cópias fora do Firebase:

```ts
const db = getFirestore();
const [responses, documents] = await Promise.all([
  db.collection('rsvpResponses').get(),
  db.collection('rsvpDocuments').get(),
]);
```

### Testes

- `npm test`: unidade (validação, serviço com repositório em memória, HTTP sem dados pessoais em
  log, prazo, honeypot, limite por IP; tela com estados, anúncios e foco).
- `npm run test:emulator`: repositório e limite no Firestore (inclusive envios simultâneos do mesmo
  nome), descarte com relógio simulado e regras, no emulador.
- `npm run emulators:smoke`: build e envio real pelo Hosting até o Firestore nos emuladores.
- `npm run e2e -w web` (ou `test:layout`): Playwright nas larguras aprovadas, com a API simulada. Com
  `QA_SCREENSHOTS_DIR=<pasta>`, salva os prints de cada estado em 320, 360 e 1440 px.

## Projeto Firebase

| O quê               | Valor                                                                 |
| ------------------- | --------------------------------------------------------------------- |
| Projeto real        | `lg-site-casamento` (padrão em `.firebaserc`)                         |
| Site do Hosting     | `lara-e-greg` (`hosting.site` em `firebase.json`)                     |
| Functions           | `us-central1` (em `functions/src/index.ts`)                           |
| Firestore           | banco `(default)`, Native, `nam5`                                     |
| Projeto de dev/test | `demo-lg-site-casamento` (só emuladores, nunca acessa recursos reais) |

O padrão do `.firebaserc` é o projeto real, mas nada local publica nem lê esse projeto: os scripts
`emulators`, `test:emulator` e `emulators:smoke` passam `--project demo-lg-site-casamento`
explícito, os testes no emulador usam o mesmo ID, e nenhum script do npm faz deploy
(`functions/src/deploy-config.spec.ts` garante isso). Ao rodar o `firebase` à mão, passe sempre
`--project`. Nenhum segredo ou credencial fica no repositório; os segredos ficam no Secret Manager.

## Publicação

O deploy só acontece pelo workflow **Deploy** (`.github/workflows/deploy.yml`), disparado à mão em
Actions → Deploy → Run workflow. Merge ou push na `main` nunca publicam. O job:

1. instala as dependências e roda a trava anti-placeholder (`node scripts/check-launch-ready.mjs`) e
   a trava dos parâmetros das Functions (`node scripts/check-functions-params.mjs`; ver "Parâmetros
   das Functions");
2. roda formatação, lint, tipos, testes e build;
3. autentica no Google Cloud por Workload Identity Federation;
4. confere, só lendo, que cada segredo das Functions tem versão ativa no Secret Manager
   (`RSVP_IP_HMAC_KEY`, `MERCADO_PAGO_ACCESS_TOKEN`, `MERCADO_PAGO_PUBLIC_KEY`,
   `MERCADO_PAGO_WEBHOOK_SECRET`) e, se a flag da lista de presentes estiver ligada, que o catálogo
   de presentes no Firestore é real (`check-gift-catalog.ts`; ver "Flag da lista de presentes");
5. roda `firebase deploy --project lg-site-casamento --non-interactive`, com `--only` escolhido no
   input `only` (`tudo`, o padrão, ou `hosting`, `firestore:rules`, `firestore:indexes`,
   `functions`).

O deploy completo publica o Hosting (`lara-e-greg`), as regras e os índices do Firestore e as
Functions `api` (todas as rotas HTTP, #18) e `purgeRsvp`. O job do Cloud Scheduler de `purgeRsvp`
(diário, 00h05 de São Paulo) é criado pelo próprio `firebase deploy`, que também vincula os segredos de
`defineSecret` à `api`, a única função que os usa.

Ele usa o Environment `production` (dá para exigir aprovação) e um grupo de concorrência, então dois
deploys nunca rodam juntos. As actions são fixadas por SHA.

### Parâmetros das Functions

O `firebase deploy --non-interactive` falha ("In non-interactive mode but have no value for the
following environment variables") se um parâmetro de `defineString`, `defineBoolean`, `defineInt`,
`defineFloat` ou `defineList` não tiver valor em `functions/.env.lg-site-casamento`, mesmo com
`default` no código. Por isso esse arquivo é versionado (exceção explícita no `.gitignore`; todo
outro `.env` continua ignorado) e guarda só parâmetros não secretos:

```
MERCADO_PAGO_WEBHOOK_URL=https://lara-e-greg.web.app/api/webhooks/mercado-pago
DONOR_NAME_ENABLED=false
DONOR_MESSAGE_ENABLED=false
```

`scripts/check-functions-params.mjs` lê os parâmetros declarados em `functions/src` (fora dos
testes) e falha, sem imprimir valores, se algum não tiver valor válido no arquivo (booleano só
`true` ou `false`; URL só `https` absoluta com host de domínio, sem IP, espaço, credenciais, query,
hash ou caracteres estranhos no caminho), se uma chave aparecer duas vezes (o Firebase CLI usa a
primeira), se o arquivo tiver chave não declarada, nome de segredo (os de `defineSecret` e
`defineJsonSecret` ou nomes com `SECRET`, `TOKEN`, `KEY`, `PASSWORD`...) ou valor com cara de token. Ela roda no workflow Deploy logo depois do `npm ci`, antes de autenticar, e também pelo
`npm test` (`functions/src/functions-params.spec.ts`), então o CI de PR já barra o erro.

Nos emuladores (projeto `demo-lg-site-casamento`), esse arquivo não é lido: valem os `default` do
código, e o teste exige `default` em todo parâmetro não secreto para os emuladores nunca pedirem
valor.

### Ao adicionar um parâmetro das Functions

1. Declare com `default` (os emuladores usam esse valor).
2. Se for segredo, use `defineSecret` e o Secret Manager, nunca o `.env` (ver "Configuração do
   Mercado Pago" e a conferência de segredos do workflow).
3. Se não for segredo, acrescente `NOME=valor` em `functions/.env.lg-site-casamento` no mesmo PR;
   sem isso, `npm test` e a trava do deploy falham.
4. Atualize a tabela de parâmetros em "Configuração do Mercado Pago" ou a seção da funcionalidade.

### Trava anti-placeholder

`scripts/check-launch-ready.mjs` falha o deploy (sem imprimir os valores) se:

- `coupleNames` ou `whatsappNumber` do objeto de `export const siteConfig` em
  `web/src/app/site-config.ts` estiverem vazios, não forem texto literal, forem iguais ao exemplo
  fictício (os nomes sem diferença de caixa nem de espaços) ou, no WhatsApp, não tiverem DDI 55 +
  DDD + número;
- o `og:image` em `web/src/index.html` não for exatamente uma meta (fora de comentários HTML,
  atributos em qualquer ordem, aspas simples ou duplas) com URL `https` absoluta de domínio real:
  relativo, endereço IP (v4 ou v6), host sem ponto, `example.com`, `localhost` ou host com `demo-`
  falham;
- `/confirmar-presenca` (#5) ou `/lista-de-presentes` (#6) em `export const routes` ainda usarem a
  página "Em breve" (`component` ou `loadComponent`), ou não tiverem componente legível.

`site-config.ts` e `app.routes.ts` são lidos pelo AST do TypeScript (pacote `typescript`, por isso
a trava roda depois do `npm ci`): comentários e outros objetos do arquivo ficam de fora. A leitura
usa lista de permissão estrita e falha fechado em qualquer outra forma:

- `siteConfig` e cada rota só com propriedades `nome: valor` (sem spread, shorthand, propriedade
  computada, método, getter ou setter), e o array `routes` só com objetos `{ ... }`;
- `component` só como identificador;
- `loadComponent` só como `() => import('<caminho>')` ou
  `() => import('<caminho>').then((m) => m.<Tela>)` (a função do `then` pode ter um bloco com um
  único `return m.<Tela>`), sem `ComingSoonPage` nem `coming-soon` no caminho ou no nome.

O catálogo de presentes fica no Firestore, então é conferido depois da autenticação
(`functions/src/launch/gift-catalog.ts`). A trava lê primeiro a flag `config/site.giftsEnabled`
(issue #20): **desligada**, passa com a mensagem "Lista de presentes desligada", porque a lista não
aparece no site nem aceita reservas; **ligada**, exige em `gifts` exatamente os 20 presentes de
`functions/src/catalog/gifts.ts` (#24) e falha com: catálogo vazio, presente faltando ou fora do
catálogo, nome ou valor diferente, presente de exemplo (`example: true`, "(exemplo)" no nome ou
imagem em `/presentes-exemplo/`), item incompleto (`name` e `imageUrl` preenchidos, `priceCents`
inteiro positivo e `order` numérico, sem o qual o presente some da lista), foto provisória
genérica (`/presentes/provisoria.svg`) ou `imageUrl` diferente do mapa
`functions/src/catalog/photos.ts`. Sem cota, campos de quantidade antigos são ignorados. As
mensagens citam só o id do documento.

A trava de placeholders (nomes do casal, WhatsApp, `og:image` e telas #5 e #6) não depende da flag:
continua exigida em todo deploy, com a lista ligada ou desligada.

As duas travas e a conferência dos segredos rodam em **todo** deploy, inclusive os parciais
(`only: firestore:rules`, `firestore:indexes`, `functions` ou `hosting`): enquanto houver
placeholder, nenhum deploy passa.

Com os nomes do casal e o WhatsApp (#15) e o `og:image` do domínio final (#14) definitivos, a trava
do repositório passa. Rode localmente com `node scripts/check-launch-ready.mjs` (depois do
`npm install`).

### Autenticação: Workload Identity Federation

O GitHub troca o token OIDC do job por uma credencial de curta duração da conta de serviço de
deploy, sem chave JSON guardada em lugar nenhum. É a opção recomendada pelo Google: não há segredo
de longa duração para vazar nem rodar, e o provedor aceita só este repositório no Environment
`production`. O custo é configurar uma vez o pool e o provedor (comandos abaixo). A alternativa, uma
chave da conta de serviço num secret do GitHub (`credentials_json`), é um passo a menos, mas a
chave vale até ser revogada e dá acesso de deploy a quem a obtiver.

### Checklist antes do primeiro deploy

Tudo abaixo é mudança de produção e depende de autorização do Vinicius. Nos comandos,
`PROJECT_NUMBER` é o número do projeto e `deploy-github` é um nome sugerido para a conta de deploy.

1. **APIs** no projeto `lg-site-casamento`:

   ```sh
   gcloud services enable cloudfunctions.googleapis.com run.googleapis.com \
     cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com \
     cloudscheduler.googleapis.com eventarc.googleapis.com pubsub.googleapis.com \
     iamcredentials.googleapis.com firebaseextensions.googleapis.com \
     --project lg-site-casamento
   ```

   (`eventarc`, `pubsub`, `iamcredentials` e `firebaseextensions` são usados pelo deploy das
   Functions agendadas, pelo WIF e pela checagem de extensões do `firebase deploy`.)

2. **Conta de serviço de deploy** (`deploy-github@lg-site-casamento.iam.gserviceaccount.com`) com
   os papéis:

   | Papel                                     | Para quê                                                                                      |
   | ----------------------------------------- | --------------------------------------------------------------------------------------------- |
   | `roles/firebasehosting.admin`             | publicar o Hosting                                                                            |
   | `roles/firebaserules.admin`               | publicar as regras do Firestore                                                               |
   | `roles/datastore.indexAdmin`              | publicar os índices do Firestore                                                              |
   | `roles/cloudfunctions.admin`              | criar e atualizar as Functions                                                                |
   | `roles/run.admin`                         | serviço Cloud Run e invoker público das Functions de 2ª geração                               |
   | `roles/cloudscheduler.admin`              | criar o job do `purgeRsvp`                                                                    |
   | `roles/secretmanager.viewer`              | o deploy confere se os segredos existem                                                       |
   | `roles/datastore.viewer`                  | a trava lê o catálogo `gifts` (só leitura)                                                    |
   | `roles/artifactregistry.admin`            | política de limpeza das imagens das Functions                                                 |
   | `roles/firebaseextensions.viewer`         | checagem de extensões do `firebase deploy`                                                    |
   | `roles/serviceusage.serviceUsageConsumer` | o CLI confere as APIs ativas                                                                  |
   | `roles/iam.serviceAccountUser`            | só na conta de runtime das Functions (`PROJECT_NUMBER-compute@developer.gserviceaccount.com`) |

   Valide a lista no primeiro deploy; se faltar permissão, o erro do CLI cita o papel.

3. **Segredos no Secret Manager** (valores nunca no repositório nem em log):

   ```sh
   openssl rand -base64 32 | firebase functions:secrets:set RSVP_IP_HMAC_KEY --data-file=- \
     --project lg-site-casamento
   ```

   Também os do Mercado Pago (#6), com as credenciais de produção da conta dos noivos:
   `MERCADO_PAGO_ACCESS_TOKEN`, `MERCADO_PAGO_PUBLIC_KEY` e `MERCADO_PAGO_WEBHOOK_SECRET` (ver
   "Configuração do Mercado Pago"). Sem os quatro segredos, o workflow para antes do deploy.

   Dê à conta de runtime (`PROJECT_NUMBER-compute@developer.gserviceaccount.com`)
   `roles/secretmanager.secretAccessor` em cada um dos quatro antes do deploy, para a conta de deploy
   não precisar alterar IAM de segredos:

   ```sh
   for s in RSVP_IP_HMAC_KEY MERCADO_PAGO_ACCESS_TOKEN MERCADO_PAGO_PUBLIC_KEY MERCADO_PAGO_WEBHOOK_SECRET; do
     gcloud secrets add-iam-policy-binding "$s" --project lg-site-casamento \
       --member=serviceAccount:PROJECT_NUMBER-compute@developer.gserviceaccount.com \
       --role=roles/secretmanager.secretAccessor
   done
   ```

   Os parâmetros não secretos `MERCADO_PAGO_WEBHOOK_URL`, `DONOR_NAME_ENABLED` e
   `DONOR_MESSAGE_ENABLED` vêm de `functions/.env.lg-site-casamento`, versionado (ver "Parâmetros
   das Functions").

4. **Workload Identity Federation** (troque `PROJECT_NUMBER`):

   O repositório foi criado depois de 15/07/2026, então o GitHub emite o `sub` do OIDC no formato
   imutável, com os ids do dono e do repositório
   (`repo:javi-technology@222522703/lg-site-casamento@1514202747:environment:production`; confira
   em `gh api repos/javi-technology/lg-site-casamento/actions/oidc/customization/sub`). A condição
   aceita só esse `sub` (job no Environment `production`) e `ref` igual a `refs/heads/main`; um
   disparo de outra branch é recusado mesmo que o Environment deixe passar.

   ```sh
   gcloud iam workload-identity-pools create github --location=global \
     --project lg-site-casamento
   gcloud iam workload-identity-pools providers create-oidc lg-site-casamento \
     --location=global --workload-identity-pool=github --project lg-site-casamento \
     --issuer-uri=https://token.actions.githubusercontent.com \
     --attribute-mapping=google.subject=assertion.sub,attribute.repository=assertion.repository \
     --attribute-condition="assertion.sub == 'repo:javi-technology@222522703/lg-site-casamento@1514202747:environment:production' && assertion.ref == 'refs/heads/main'"
   gcloud iam service-accounts add-iam-policy-binding \
     deploy-github@lg-site-casamento.iam.gserviceaccount.com --project lg-site-casamento \
     --role=roles/iam.workloadIdentityUser \
     --member="principal://iam.googleapis.com/projects/PROJECT_NUMBER/locations/global/workloadIdentityPools/github/subject/repo:javi-technology@222522703/lg-site-casamento@1514202747:environment:production"
   ```

5. **GitHub**: crie o Environment `production` (Settings → Environments), com o Vinicius como
   revisor obrigatório e só a branch `main` liberada, e nele as **variáveis** (não são segredos):

   | Variável                         | Valor                                                                                               |
   | -------------------------------- | --------------------------------------------------------------------------------------------------- |
   | `GCP_WORKLOAD_IDENTITY_PROVIDER` | `projects/PROJECT_NUMBER/locations/global/workloadIdentityPools/github/providers/lg-site-casamento` |
   | `GCP_SERVICE_ACCOUNT`            | `deploy-github@lg-site-casamento.iam.gserviceaccount.com`                                           |

   Nenhum secret do GitHub é necessário.

6. **Firestore**: decidir proteção contra exclusão e PITR (hoje desligados). Sugestão: ligar os
   dois (`gcloud firestore databases update --database="(default)" --delete-protection --enable-pitr
--project lg-site-casamento`); o PITR tem custo de armazenamento e guarda 7 dias, o que deve ser
   considerado junto do descarte de dados pessoais (LGPD).

7. **App Check** das rotas do site na função `api` (RSVP e presentes confiam no `fastly-client-ip`
   do Hosting para o limite por IP, e a URL direta da `api` aceita esse cabeçalho forjado): criar uma chave reCAPTCHA Enterprise (tipo Web) para os domínios
   do site (`lara-e-greg.web.app`, `lara-e-greg.firebaseapp.com` e o domínio final), registrar o app
   web no Firebase e ligar o App Check com o provedor reCAPTCHA Enterprise. Depois disso, em código
   (issue própria): o site passa a enviar o token no cabeçalho `X-Firebase-AppCheck`, e as rotas de
   RSVP e presentes conferem com `getAppCheck().verifyToken()` (o `onRequest` não tem `enforceAppCheck`, que é só do
   `onCall`). O webhook do Mercado Pago (protegido pela assinatura do provedor) e o health
   (público) ficam sem App Check.

   **Ingress:** restringir a `internal-and-cloud-load-balancing` não é viável com rewrites do
   Hosting: o Hosting não é um balanceador do projeto, então o rewrite deixaria de chegar à função.
   Só daria com um balanceador externo próprio na frente, o que troca o Hosting como borda. O
   ingress fica `all`; a proteção da URL direta da `api` é o App Check nas rotas do site.

8. **Placeholders**: a trava de placeholders precisa passar. O catálogo real em `gifts` só é
   exigido com a flag da lista de presentes ligada; o site pode ir ao ar com a lista desligada
   (padrão) e ela é ligada depois, sem novo deploy (ver "Flag da lista de presentes").

9. **Primeiro deploy**: Actions → Deploy → Run workflow (`only: tudo`), aprovar no Environment e
   conferir Hosting, regras, índices, Functions e os jobs do Cloud Scheduler. Se o CLI pedir uma
   política de limpeza do Artifact Registry, rode uma vez
   `firebase functions:artifacts:setpolicy --project lg-site-casamento`.

## CI

`.github/workflows/ci.yml` roda em todo PR dois jobs em paralelo: um com `format:check`, `lint`,
`typecheck`, testes e build, e outro com a auditoria de dependências. `.github/workflows/e2e.yml` roda o teste de layout no
Chromium. Não há deploy automático: a publicação é manual, por `.github/workflows/deploy.yml` (ver
"Publicação").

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

O `tar` (alta) foi corrigido com `overrides` em `package.json`, que força o `tar` 8 dentro do
`firebase-tools` 15 (mesma versão usada pelo `firebase-tools` 16). O override é escopado a
`firebase-tools@^15.38.0` (a mesma faixa da devDependency) e deixa de valer sozinho na migração para
o 16; remova-o nessa hora.

O `@grpc/grpc-js` 1.9 (5 alertas altos, issue #5) vinha só dos testes de regras, por
`@firebase/rules-unit-testing` 5 → `firebase` 12 → `@firebase/firestore`. Foi corrigido sem
override, atualizando as devDependencies de `functions` para `@firebase/rules-unit-testing` 6 e
`firebase` 13.5, que usam o `@grpc/grpc-js` 1.14 (o mesmo do `firebase-admin`).

## Lista de presentes e pagamento (issue #6)

`/lista-de-presentes` mostra os 20 presentes do catálogo real (#24), **sem cota**: cada presente pode
ser escolhido e pago por quantos convidados quiserem, ao mesmo tempo. `/lista-de-presentes/<id>/presentear`
cobra pelo próprio site com o **Payment Brick** do Mercado Pago (checkout transparente: cartão de
crédito à vista e Pix). Os dados do cartão são tokenizados no navegador pelo Mercado Pago e nunca
passam pelo nosso servidor.

A função `api` atende `/api/**` no Hosting, inclusive o RSVP e o webhook (#18): o `firebase.json`
tem um único rewrite para função, e `functions/src/firebase-config.spec.ts` confere isso.

### Como funciona

1. **Seus dados**: nome, mensagem (opcional, até 200 caracteres) e e-mail. Ao continuar, a função
   `api` abre um **pedido de pagamento** (coleção `reservations`) com o valor do catálogo. Ele não
   segura estoque nem tem prazo: fica aberto até pagar ou cancelar (#24).
2. **Pagamento**: o Brick é montado só depois do pedido. O pagamento vai para `POST /api/pagamentos`
   com o token do cartão (ou Pix); o **valor vem sempre do pedido**, nunca do navegador. Cada
   tentativa usa `X-Idempotency-Key` própria e `external_reference` igual ao id do pedido.
3. **Pix**: o Mercado Pago só aceita validade de 30 minutos a 30 dias, então o Pix vale 31 minutos.
   Vencido no Mercado Pago, a tela oferece "Gerar novo Pix" no mesmo pedido. É a única expiração
   que sobrou: não há mais reserva de 15 minutos.
4. **Confirmação**: o webhook (`POST /api/webhooks/mercado-pago`, na função `api`) confere o
   `x-signature`, consulta o pagamento na API e aplica a transição de forma atômica e idempotente,
   com notificações repetidas ou fora de ordem:
   - aprovado confirma o pedido uma vez só (inclusive Pix pago depois de o pedido ser cancelado);
   - em análise, recusado, cancelado ou vencido só acompanham a tentativa, e a tela pede outra;
   - **duplicidade** (outro aprovado no mesmo pedido já confirmado ou devolvido): não há estorno
     automático. O pagamento
     extra fica em `duplicatePaymentIds` e o log avisa "pagamento em duplicidade" só com ids; os
     noivos devolvem pelo painel do Mercado Pago;
   - **reembolso ou contestação no Mercado Pago** (`refunded` ou `charged_back`) do pagamento
     confirmado marcam o pedido como devolvido: a tela mostra "Seu pagamento foi devolvido pelo
     Mercado Pago" e o card volta a oferecer "Presentear". `in_mediation` mantém confirmado.

No card, quem tem um pagamento próprio em andamento neste aparelho vê "Ver meu pagamento" no lugar de
"Presentear", para não pagar duas vezes sem querer; confirmado ou devolvido, o card mostra a linha
do estado e o "Presentear" volta, e presentear de novo usa outra chave. A tela de presente
confirmado também tem "Presentear de novo". O navegador guarda só a
chave do pedido (UUID) no `localStorage`; o estado vem sempre do servidor.

### Dados no Firestore

| Coleção        | Conteúdo                                                                     | Leitura pelo cliente                    |
| -------------- | ---------------------------------------------------------------------------- | --------------------------------------- |
| `gifts`        | `name`, `imageUrl`, `priceCents`, `order` (sem quantidade, #24)              | nenhuma (só pela api, `/api/presentes`) |
| `reservations` | pedido de pagamento, status, ids dos pagamentos (inclusive em duplicidade)   | nenhuma                                 |
| `donors`       | nome, mensagem e e-mail de quem presenteou (só os noivos veem, pelo console) | nenhuma                                 |

O CPF pedido pelo Mercado Pago vai direto para ele e não é gravado. Os logs só têm ids e status. A
coleção `refunds` e o job `expireGiftReservations` da #6 saíram com as cotas.

### Catálogo e fotos (issue #24)

- **Catálogo:** `functions/src/catalog/gifts.ts` tem os 20 presentes (id, nome, preço em centavos e
  ordem). É a fonte do seed e da trava `check-gift-catalog`; o id vira o id do documento em `gifts`
  e a URL (`/lista-de-presentes/<id>/presentear`).
- **Fotos:** `functions/src/catalog/photos.ts` é o **único** lugar com caminho de foto: um mapa do
  id do presente para a URL. Hoje são ilustrações SVG estáticas, sem texto, desenhadas para o site e
  guardadas em `web/public/presentes/<id>.svg` (o Vinicius aprovou que contam como fotos
  definitivas). São decorativas, porque o nome já está no card: na tela têm `alt=""`, 400×300 fixos
  e `loading="lazy"`.
- **Trocar uma foto:** ponha o arquivo em `web/public/presentes/` (ou use uma URL `https`), mude a
  linha do presente em `photos.ts` e grave o mesmo caminho em `imageUrl` do documento em `gifts`. A trava recusa o que estiver diferente do mapa e a foto provisória genérica
  (`/presentes/provisoria.svg`, que já saiu do projeto).

**Cadastro em produção** (manual, com autorização do Vinicius): para cada item de `gifts.ts`, um
documento em `gifts` com o id do item, `name`, `priceCents` e `order` iguais e `imageUrl` do mapa
de fotos. Preço em centavos (`12000` = R$ 120,00).

**Seed** (só emulador, recusa projeto que não seja `demo-`): com os emuladores no ar,
`npm run seed:emulator -w functions` grava os 20 presentes do catálogo com as ilustrações. Para
vê-los no site local, ligue também a flag no Emulator UI (documento `config/site`,
`giftsEnabled: true`).

### Flag da lista de presentes (issue #20)

A lista de presentes fica atrás de uma flag **desligada por padrão**, para o site ir ao ar antes de
a lista real estar cadastrada e a lista ser liberada depois **sem código novo nem deploy**.

**Onde fica:** Firestore do projeto, documento `config/site`, campo `giftsEnabled` (booleano).
Documento ausente, campo ausente ou qualquer valor diferente do booleano `true` (inclusive o texto
`"true"`) contam como desligado. O código está em `functions/src/site/gifts-flag.ts`.

| Onde                                                                                                                  | Flag desligada (padrão)                                                                                                                                     | Flag ligada                                  |
| --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Convite (#3)                                                                                                          | só "Confirmar presença" (principal) e "Como chegar" (secundário), sem espaço sobrando                                                                       | mais "Lista de presentes"                    |
| Confirmação de presença (#5)                                                                                          | sem "Ver lista de presentes" em nenhum estado; confirmado ou alterado: "Como chegar" vira o botão principal; recusado e prazo encerrado: sem bloco de ações | como na #5                                   |
| `/lista-de-presentes` e `/lista-de-presentes/<id>/presentear`                                                         | voltam ao convite sem mensagem, com `replaceUrl` (a URL da lista não fica no histórico); nada da lista é buscado nem aparece                                | lista, reserva, pagamento e comprovante (#6) |
| `/api/presentes`, `/api/config`, `/api/reservas`, `/api/reservas/status`, `/api/reservas/cancelar`, `/api/pagamentos` | `404 {"error":"not_found"}`, igual a rota desconhecida, sem ler segredo nem gastar o limite por IP                                                          | normais                                      |
| `/api/site`                                                                                                           | `{"giftsEnabled": false}`                                                                                                                                   | `{"giftsEnabled": true}`                     |
| Webhook do Mercado Pago                                                                                               | continua conferindo o `x-signature` e processando o que já existe                                                                                           | normal                                       |
| `check-gift-catalog` (deploy)                                                                                         | passa sem exigir `gifts`, com a mensagem "Lista de presentes desligada"                                                                                     | exige o catálogo real e válido               |

- **Salvaguarda:** flag ligada com a coleção `gifts` vazia (ou sem nenhum presente com `order`, que
  some da lista) conta como **desligada** em runtime (site e api). Ligar a flag por engano antes do
  cadastro não expõe uma lista vazia, já que a trava do catálogo só roda no deploy.
- **Webhook com a flag desligada:** processa normalmente. Desligar a lista não pode perder pagamento:
  um Pix pago ou um cartão aprovado depois de desligar ainda confirma o presente, e uma devolução
  no Mercado Pago ainda marca o pedido como devolvido.
- **Como o site lê a flag:** pela api, em `GET /api/site` (o site não usa o SDK do Firestore). A
  flag é resolvida antes da primeira renderização (`provideAppInitializer`), então os botões nunca
  entram depois de a tela aparecer. Erro, resposta estranha ou mais de 3 s de espera contam como
  desligada, nunca como ligada. A resposta tem `Cache-Control: public, max-age=0, s-maxage=60`:
  a CDN do Hosting guarda até 60 s, então ligar ou desligar leva **até 1 minuto** para aparecer no
  site (a api bloqueia ou libera as rotas de presentes na hora).
- **Regras do Firestore:** `config` e `gifts` ficam fechados a clientes (nem leitura, nem escrita),
  com a flag ligada ou desligada. O site lê a flag só por `/api/site` e o catálogo só por
  `/api/presentes`, com o Admin SDK, que aplica a flag; presentes ainda em cadastro nunca vazam
  pela API do Firestore. Quem liga é o Vinicius, pelo console do Firebase ou pelo Admin SDK.

**Procedimento seguro de ativação** (mudança de produção, só com autorização do Vinicius):

1. **Cadastrar** os presentes reais em `gifts` (ver "Catálogo real" acima), com a flag ainda
   desligada. Nada aparece no site enquanto isso.
2. **Conferir** o catálogo, só leitura, com credenciais que leiam o Firestore do projeto
   (`roles/datastore.viewer`; por exemplo `gcloud auth application-default login`):
   `node functions/scripts/check-gift-catalog.ts lg-site-casamento --exigir`. O `--exigir` confere
   o catálogo mesmo com a flag desligada; precisa terminar com "pronto para publicar".
3. **Ligar** a flag: no console do Firebase, Firestore → coleção `config` → documento `site` (crie
   se não existir) → campo `giftsEnabled`, tipo **boolean**, valor `true` (o texto `"true"` não
   liga).
4. **Verificar** depois de até 1 minuto: `https://lara-e-greg.web.app/api/site` responde
   `{"giftsEnabled":true}`; o convite e a confirmação de presença mostram os botões da lista;
   `/lista-de-presentes` abre a lista real. Se algo estiver errado, volte `giftsEnabled` para
   `false`. Daí em diante, todo deploy exige o catálogo real (a trava vê a flag ligada).

**Desligar depois de haver reservas pede decisão de produto antes.** Com a flag desligada, a página
Presentear volta ao convite e `/api/reservas/status` e `/api/reservas/cancelar` respondem 404: quem
pagou perde o acesso ao comprovante pelo site, e quem tem Pix pendente não vê mais o QR Code (o
pagamento em si continua sendo confirmado pelo webhook). Antes de desligar com reservas ativas ou
pagas, alinhe com os noivos como avisar essas pessoas.

### Configuração do Mercado Pago

Nas Functions, via Secret Manager (`defineSecret`):

```sh
firebase functions:secrets:set MERCADO_PAGO_ACCESS_TOKEN
firebase functions:secrets:set MERCADO_PAGO_PUBLIC_KEY
firebase functions:secrets:set MERCADO_PAGO_WEBHOOK_SECRET
```

A public key chega ao site por `GET /api/config`, então o web não precisa de rebuild para trocá-la.
Parâmetros (o padrão vale nos emuladores; no projeto real, o valor vem de
`functions/.env.lg-site-casamento`, ver "Parâmetros das Functions"):

| Parâmetro                  | Padrão | `lg-site-casamento`                                     | Uso                                  |
| -------------------------- | ------ | ------------------------------------------------------- | ------------------------------------ |
| `MERCADO_PAGO_WEBHOOK_URL` | vazio  | `https://lara-e-greg.web.app/api/webhooks/mercado-pago` | `notification_url` de cada pagamento |
| `DONOR_NAME_ENABLED`       | `true` | `false`                                                 | pede "Seu nome"                      |
| `DONOR_MESSAGE_ENABLED`    | `true` | `false`                                                 | pede "Mensagem para os noivos"       |

No painel do Mercado Pago (Suas integrações → Webhooks), aponte o evento **Pagamentos** para a URL
pública do webhook, na função `api` pelo Hosting (#18):

```
https://lara-e-greg.web.app/api/webhooks/mercado-pago
```

e copie a assinatura secreta para `MERCADO_PAGO_WEBHOOK_SECRET`. A mesma rota responde na URL direta
da função (`https://us-central1-lg-site-casamento.cloudfunctions.net/api/webhooks/mercado-pago`),
mas o cadastro usa a do Hosting. A antiga Cloud Function `mercadoPagoWebhook` não existe mais.

Nos emuladores, os segredos vêm de `functions/.secret.local` (no `.gitignore`), com valores falsos
(`npm run emulators` e `npm run emulators:smoke` criam os que faltarem):

```
MERCADO_PAGO_ACCESS_TOKEN=fake-emulador
MERCADO_PAGO_PUBLIC_KEY=TEST-chave-publica-emulador
MERCADO_PAGO_WEBHOOK_SECRET=segredo-emulador
```

### Testes

- `npm test` roda os testes de unidade (inclusive o catálogo e o mapa de fotos). Os que usam o
  Firestore (`*.emulator.spec.ts`: pedidos, o mesmo presente pago por várias pessoas ao mesmo tempo,
  pagamentos, duplicidade, devolução, webhook, API, seed, trava do catálogo e as regras) rodam em
  `npm run test:emulator`, que sobe o emulador (precisa de Java). O Mercado Pago é simulado em
  memória: nenhum teste acessa a rede.
- `npm run emulators:smoke` sobe Hosting, Functions e Firestore e confere, pelos rewrites, o RSVP
  (`/api/rsvp`), a lista de presentes (`/api/config`, `/api/presentes`, `/api/reservas/status`), o
  health (`/api/health`) e que o webhook (`/api/webhooks/mercado-pago`) recusa notificação sem
  assinatura.
  `scripts/ensure-secret-local.mjs` completa `functions/.secret.local` com os segredos falsos que
  faltarem, sem trocar os existentes.
- `npm run e2e -w web` testa o layout da lista e da página Presentear com a API e o SDK do Mercado
  Pago simulados. `PRINTS_DIR=<pasta> npx playwright test --project=exemplo prints` (em `web/`) gera
  os prints dos estados.

### Antes do primeiro deploy

- Criar as credenciais do Mercado Pago (conta dos noivos) e gravar os três segredos acima.
- Configurar o webhook no painel com `https://lara-e-greg.web.app/api/webhooks/mercado-pago` (a
  mesma URL de `MERCADO_PAGO_WEBHOOK_URL` em `functions/.env.lg-site-casamento`).
- Conferir `functions/.env.lg-site-casamento`: todo parâmetro não secreto das Functions com valor,
  nenhum segredo (`node scripts/check-functions-params.mjs`).
- Cadastrar o catálogo real em `gifts` (ver "Catálogo e fotos") e conferir com
  `check-gift-catalog --exigir`.
- Publicar os índices de `firestore.indexes.json` pelo workflow Deploy (`only: firestore:indexes`).
  Desde a #24 a lista é vazia (os índices de `holdUntil` saíram com a expiração das reservas).
- Se a função agendada `expireGiftReservations` (#6) já tiver sido publicada, apagá-la antes do
  próximo deploy (`firebase functions:delete expireGiftReservations --project lg-site-casamento`,
  com autorização do Vinicius): o `firebase deploy --non-interactive` recusa apagar sozinho uma
  função que saiu do código.
- Testar um pagamento real em sandbox com as credenciais de teste antes de abrir aos convidados,
  num celular: conferir no Brick real a área de toque, o foco visível e o contraste dos rádios e
  campos (o tema em `payment-brick.ts` não controla a área de toque).
- Fechar a URL direta da função `api` (`https://us-central1-<projeto>.cloudfunctions.net/api`):
  decidir o `ingress` e o App Check. O limite por IP confia no `fastly-client-ip` do Hosting, que
  quem chama a URL direta pode forjar.
- **Limite por IP na memória (trade-off aceito)**: cada instância da `api` conta sozinha, então o
  limite real é o configurado vezes o número de instâncias. Por isso a `api` roda com
  `maxInstances: 3` (no pior caso, 3× o limite de `API_RATE_LIMITS` em
  `functions/src/http/rate-limit.ts`). Para um casamento, 3 instâncias sobram e o limite continua
  barrando abuso casual sem custo de Firestore por requisição. Se o tráfego crescer ou o abuso for
  real, trocar por um contador no Firestore, como o do RSVP (#5).

## Fluxo de trabalho

Issue → branch `issue-<N>` a partir da `main` → TDD (Red → Green → Refactor) → PR com
`Closes #<N>`. Commits em Conventional Commits com o escopo da issue, por exemplo
`feat(#1): adiciona página inicial`.
