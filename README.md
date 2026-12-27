# lg-site-casamento

Site de casamento: lista de presentes, orientações aos convidados e confirmação de presença.

Hoje o site tem a página inicial do convite (issue #3), a confirmação de presença com proteção de
dados (issue #5, abaixo) e a função `health`. A lista de presentes (#6) ainda é placeholder.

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

## Confirmação de presença (issue #5)

Tela em `/confirmar-presenca` (`web/src/app/rsvp/`) e API na função `rsvp`
(`functions/src/rsvp/`), publicada pelo Hosting em `POST /api/rsvp` (grava) e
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

1. roda a trava anti-placeholder (`node scripts/check-launch-ready.mjs`);
2. roda formatação, lint, tipos, testes e build;
3. autentica no Google Cloud por Workload Identity Federation;
4. roda `firebase deploy --project lg-site-casamento --non-interactive`, com `--only` escolhido no
   input `only` (`tudo`, o padrão, ou `hosting`, `firestore:rules`, `firestore:indexes`,
   `functions`).

Ele usa o Environment `production` (dá para exigir aprovação) e um grupo de concorrência, então dois
deploys nunca rodam juntos. As actions são fixadas por SHA.

### Trava anti-placeholder

`scripts/check-launch-ready.mjs` falha o deploy (sem imprimir os valores) se:

- `coupleNames` ou `whatsappNumber` em `web/src/app/site-config.ts` estiverem vazios, iguais ao
  exemplo fictício ou, no WhatsApp, sem DDI 55 + DDD + número;
- o `og:image` em `web/src/index.html` não for uma URL `https` absoluta de domínio real (relativo,
  `example.com`, `localhost` etc. falham);
- `/confirmar-presenca` (#5) ou `/lista-de-presentes` (#6) ainda usarem a página "Em breve".

Hoje ela falha de propósito: faltam nomes, WhatsApp, `og:image` do domínio final e a lista de
presentes (PR #10). Rode localmente com `node scripts/check-launch-ready.mjs`.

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
   | `roles/cloudscheduler.admin`              | criar o job do `purgeRsvp` (e do `expireGiftReservations`, com o #10)                         |
   | `roles/secretmanager.viewer`              | o deploy confere se os segredos existem                                                       |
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

   Com o PR #10: `MERCADO_PAGO_ACCESS_TOKEN`, `MERCADO_PAGO_PUBLIC_KEY` e
   `MERCADO_PAGO_WEBHOOK_SECRET`. Sem os segredos, o deploy das Functions falha. Dê à conta de
   runtime `roles/secretmanager.secretAccessor` em cada segredo antes do deploy
   (`gcloud secrets add-iam-policy-binding RSVP_IP_HMAC_KEY --member=serviceAccount:PROJECT_NUMBER-compute@developer.gserviceaccount.com --role=roles/secretmanager.secretAccessor --project lg-site-casamento`);
   assim a conta de deploy não precisa alterar IAM de segredos.

4. **Workload Identity Federation** (troque `PROJECT_NUMBER`):

   ```sh
   gcloud iam workload-identity-pools create github --location=global \
     --project lg-site-casamento
   gcloud iam workload-identity-pools providers create-oidc lg-site-casamento \
     --location=global --workload-identity-pool=github --project lg-site-casamento \
     --issuer-uri=https://token.actions.githubusercontent.com \
     --attribute-mapping=google.subject=assertion.sub,attribute.repository=assertion.repository \
     --attribute-condition="assertion.sub == 'repo:javi-technology/lg-site-casamento:environment:production'"
   gcloud iam service-accounts add-iam-policy-binding \
     deploy-github@lg-site-casamento.iam.gserviceaccount.com --project lg-site-casamento \
     --role=roles/iam.workloadIdentityUser \
     --member="principal://iam.googleapis.com/projects/PROJECT_NUMBER/locations/global/workloadIdentityPools/github/subject/repo:javi-technology/lg-site-casamento:environment:production"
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

7. **App Check** da função `rsvp`: criar uma chave reCAPTCHA Enterprise (tipo Web) para os domínios
   do site (`lara-e-greg.web.app`, `lara-e-greg.firebaseapp.com` e o domínio final), registrar o app
   web no Firebase e ligar o App Check com o provedor reCAPTCHA Enterprise. Depois disso, em código
   (issue própria): o site passa a enviar o token no cabeçalho `X-Firebase-AppCheck`, e a função
   confere com `getAppCheck().verifyToken()` (o `onRequest` não tem `enforceAppCheck`, que é só do
   `onCall`).

   **Ingress:** restringir a `internal-and-cloud-load-balancing` não é viável com rewrites do
   Hosting: o Hosting não é um balanceador do projeto, então o rewrite deixaria de chegar à função.
   Só daria com um balanceador externo próprio na frente, o que troca o Hosting como borda. O
   ingress fica `all`; a proteção da URL direta é o App Check.

8. **Placeholders**: nomes do casal e WhatsApp em `site-config.ts`, `og:image` absoluto do domínio
   final em `index.html` e PR #10 (lista de presentes) na `main`, com o catálogo real no Firestore.
   A trava acima precisa passar.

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

## Fluxo de trabalho

Issue → branch `issue-<N>` a partir da `main` → TDD (Red → Green → Refactor) → PR com
`Closes #<N>`. Commits em Conventional Commits com o escopo da issue, por exemplo
`feat(#1): adiciona página inicial`.
