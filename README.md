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
porque não passa pela borda do Hosting. No deploy, restrinja o ingress da função (só tráfego do
Hosting/balanceador) ou exija App Check; até lá, o limite só é confiável pelo caminho do Hosting.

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
