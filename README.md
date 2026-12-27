# lg-site-casamento

Site de casamento: lista de presentes, orientações aos convidados e confirmação de presença.

Por enquanto só a estrutura base (issue #1): uma página inicial de placeholder e uma função
`health`. As funcionalidades chegam em issues próprias.

## Stack

| Parte      | Tecnologia                                                                 |
| ---------- | -------------------------------------------------------------------------- |
| Web        | Angular 22 (standalone, OnPush), Tailwind CSS 4 via `@tailwindcss/postcss` |
| Testes web | `ng test` (Vitest + jsdom, sem navegador real)                             |
| API        | Cloud Functions 2ª geração, Node 22 + TypeScript, bundle com `tsup`        |
| Testes API | Vitest                                                                     |
| Dados      | Firestore (regras fechadas por padrão)                                     |
| Hospedagem | Firebase Hosting                                                           |

## Estrutura

```
.
├── web/                    # app Angular (workspace npm "web")
│   ├── src/index.html      # documento com lang="pt-BR"
│   ├── src/app/            # componente raiz e a página inicial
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

`.github/workflows/ci.yml` roda em todo PR: `format:check`, `lint`, `typecheck`, testes e build.
Não há deploy automático.

## Fluxo de trabalho

Issue → branch `issue-<N>` a partir da `main` → TDD (Red → Green → Refactor) → PR com
`Closes #<N>`. Commits em Conventional Commits com o escopo da issue, por exemplo
`feat(#1): adiciona página inicial`.
