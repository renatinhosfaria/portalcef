# Link da portaria: check-in sem login — Plano de implementação

> **Para agentes:** SUB-SKILL OBRIGATÓRIA: use superpowers:subagent-driven-development (recomendado) ou superpowers:executing-plans para executar este plano tarefa a tarefa. Os passos usam checkbox (`- [ ]`).

**Objetivo:** a escola gera no painel um link da portaria por evento. Quem abre o link no celular, sem login no Portal, faz o check-in daquele evento com as mesmas regras do painel.

**Arquitetura:**
- Uma tabela nova guarda o link. O código do link é o id do link assinado com HMAC, então o banco não guarda segredo.
- `EventosCheckinService` passa a receber um **operador**: usuário logado ou link. As regras do cartão, as travas e a contagem continuam num lugar só.
- Um controller público, `eventos/portaria/check-in`, resolve o link pelo cabeçalho e chama o mesmo serviço.
- No `eventos-admin`, o login e o `Shell` vão para o grupo `app/(painel)/`. A página `app/portaria/[codigo]` fica fora dele e reaproveita a `TelaCheckIn`, que passa a receber um cliente HTTP de fora.

**Stack:** NestJS + Drizzle (Postgres 16), `@nestjs/throttler`, Zod em `@essencia/shared/schemas`, Next.js 15 + React 19, vitest + Testing Library, jest + ts-jest.

**Spec:** `docs/superpowers/specs/2026-12-07-eventos-check-in-link-portaria-design.md`. Leia a spec inteira antes da primeira tarefa. Ela traz o SQL da migration, as tabelas de erros e os textos da tela, que este plano só repete quando precisa fixar um valor.

**Branch:** `feat/eventos-link-portaria`, que já existe e tem a spec commitada.

## Restrições globais

- **Idioma:** código de domínio, textos, comentários e commits em português do Brasil (CLAUDE.md).
- **Validade do link:** até `maior endsAt das sessões PUBLICADA/ESGOTADA/ENCERRADA + 6 horas`. Sem sessão nesses status, `validoAte` é `null` e o link não vence.
- **Um link ativo por evento:** índice único parcial `uq_evento_links_portaria_ativo` (`event_id` onde `desativado_em IS NULL`).
- **Chave do código:** `HMAC-SHA256(EVENTOS_QR_SECRET, "eventos:link-portaria")`. Código = `` `${linkId}.${HMAC-SHA256(chave, linkId) em base64url}` ``.
- **Cabeçalhos da portaria:** `x-portaria-codigo` e `x-portaria-aparelho`. O aparelho casa com `^[A-Za-z0-9_-]{16,64}$`.
- **Limite das rotas da portaria:** `@Throttle({ strict: { limit: 300, ttl: 60000 } })` em cada rota, com `@Public()` e `@UsarIpRealDoProxy()` no controller.
- **Códigos de erro:**
  - `404 LINK_PORTARIA_INVALIDO`;
  - `410 LINK_PORTARIA_ENCERRADO`;
  - `403 CHECKIN_DE_OUTRO_APARELHO`, com a mensagem "Esta entrada não foi feita neste celular.".
- **Nome nas entradas do link:** `"Link da portaria"`.
- **Identificador do celular:** chave `essencia:portaria:aparelho` no `localStorage`, com 32 caracteres hexadecimais de `crypto.getRandomValues`.
- **Textos fixos:**
  - link encerrado: "Este link não funciona mais. Peça o link novo à escola.";
  - limite estourado: "Muitas leituras seguidas. Espere alguns segundos.";
  - título da lista na portaria: "Últimas entradas deste celular".
- **Chamadas da portaria:** direto em `/api/eventos/portaria/check-in/...`, com `credentials: "omit"`, sem passar pelo proxy do `eventos-admin`. Veja "Ajuste feito depois da aprovação" na spec.
- **Antes de cada commit:** `pnpm turbo lint typecheck --filter=<pacotes tocados> --concurrency=1`. Na última tarefa, rode o pipeline completo `pnpm turbo lint && pnpm turbo typecheck --concurrency=1`.
- **Dist dos pacotes:** a API e os testes dela leem o `dist` de `@essencia/db` e `@essencia/shared`. Depois de mudar esses pacotes, rode `pnpm --filter @essencia/db build && pnpm --filter @essencia/shared build` antes do jest da API.
- **Jest da API:** use `--maxWorkers=2`, e nunca rode junto com o typecheck (falta memória no servidor).

## Foco de revisão

1. **Celular logado no Portal abre o link.** As chamadas da portaria não podem levar o cookie da sessão, e a entrada fica como "Link da portaria". Teste: Tarefa 6 (`credentials: "omit"`).
2. **Sessão remarcada depois de gerar o link.** A validade acompanha a data nova sem gerar link novo. Teste: Tarefa 3.
3. **Código com espaço nas pontas, ou lixo enorme no cabeçalho.** Espaço nas pontas é aceito; lixo vira "link inválido", sem erro 500. Teste: Tarefa 2.
4. **Navegador recusa a cópia** (iPhone, permissão negada). O endereço fica selecionado para copiar à mão. Teste: Tarefa 7.
5. **"Minhas últimas entradas" no painel.** Não pode trazer entradas feitas pelo link, que não têm usuário. Teste: Tarefa 4.

---

### Task 1: Banco — tabela do link e origem das entradas

**Arquivos:**
- Criar: `packages/db/drizzle/0064_eventos_link_portaria.sql`, com o SQL da seção "Modelo de dados" da spec e os comandos separados por `--> statement-breakpoint`.
- Alterar: `packages/db/drizzle/meta/_journal.json`: entrada `idx: 64`, `tag: "0064_eventos_link_portaria"`, `version: "7"`, `breakpoints: true`, com `when` maior que o da 0063.
- Alterar: `packages/db/src/schema/eventos.ts`
- Teste: `packages/db/src/schema/eventos.test.ts`

**Interfaces:**
- Produz:
  - tabela `eventoLinksPortaria` (`id`, `eventId`, `criadoPor`, `desativadoEm`, `desativadoPor`, `...timestamps()`) e os tipos `EventoLinkPortaria` e `NewEventoLinkPortaria`;
  - em `eventoCheckins`: `checkedInBy` sem `notNull()`, mais `linkId`, `aparelho: varchar("aparelho", { length: 64 })` e `desfeitoPorLinkId`, com FKs para `eventoLinksPortaria.id` e `onDelete: "restrict"`.

- [ ] **Passo 1: escrever o teste que falha.** Siga o modelo do teste "check-ins guardam quem desfez e aceitam reentrada":

```ts
test("link da portaria e origem das entradas", () => {
  assert.equal(eventoCheckins.checkedInBy.notNull, false);
  assert.equal(eventoCheckins.linkId.notNull, false);
  assert.equal(eventoCheckins.aparelho.notNull, false);
  assert.equal(eventoCheckins.desfeitoPorLinkId.notNull, false);
  assert.equal(eventoLinksPortaria.eventId.notNull, true);
  assert.equal(eventoLinksPortaria.criadoPor.notNull, true);
  const migracao = readFileSync(join(__dirname, "../../drizzle/0064_eventos_link_portaria.sql"), "utf8");
  assert.match(migracao, /CREATE TABLE "evento_links_portaria"/);
  assert.match(migracao, /CREATE UNIQUE INDEX "uq_evento_links_portaria_ativo"[\s\S]*WHERE "desativado_em" IS NULL/);
  assert.match(migracao, /ALTER COLUMN "checked_in_by" DROP NOT NULL/);
  assert.match(migracao, /"ck_evento_checkins_origem"/);
  assert.match(migracao, /"ck_evento_checkins_aparelho"/);
  assert.match(migracao, /"ck_evento_checkins_desfeito"/);
  assert.doesNotMatch(migracao, /DROP TABLE|DELETE|UPDATE /i);
  const journal = JSON.parse(readFileSync(join(__dirname, "../../drizzle/meta/_journal.json"), "utf8"));
  assert.ok(journal.entries.some((e: { tag: string }) => e.tag === "0064_eventos_link_portaria"));
});
```

- [ ] **Passo 2:** rode `pnpm --filter @essencia/db test`. Esperado: FALHA, porque o arquivo `0064` e as colunas não existem.
- [ ] **Passo 3:** escreva a migration, o journal e o schema.
- [ ] **Passo 4:** rode `pnpm --filter @essencia/db test`. Esperado: PASSA.
- [ ] **Passo 5:** rode `pnpm --filter @essencia/db build`, lint e typecheck de `@essencia/db`, e faça o commit `feat(eventos): tabela do link da portaria e origem das entradas`.

### Task 2: Código assinado do link

**Arquivos:**
- Criar: `services/api/src/modules/eventos/link-portaria.ts`
- Alterar: `services/api/src/modules/eventos/token-ingresso.ts`: `obterSegredoQr` passa a ser `export`.
- Teste: `services/api/src/modules/eventos/link-portaria.spec.ts`

**Interfaces:**
- Produz:

```ts
export function gerarCodigoPortaria(linkId: string): string;            // `${linkId}.${assinatura}`
export function lerCodigoPortaria(codigo: string): string | null;       // linkId ou null
```

`lerCodigoPortaria` faz o `trim`, separa no último ponto, exige UUID na primeira parte (`z.string().uuid()` ou regex equivalente), recusa entrada com mais de 200 caracteres antes de calcular o HMAC e compara com `timingSafeEqual`, depois de checar o tamanho, como em `lerTokenIngresso`.

- [ ] **Passo 1: escrever o teste que falha.** Use `process.env.EVENTOS_QR_SECRET = "segredo-de-teste"` no `beforeAll`:
  - `lerCodigoPortaria(gerarCodigoPortaria(id))` devolve `id`;
  - o mesmo código com espaço e quebra de linha nas pontas também devolve `id` (Foco de revisão 3);
  - devolve `null` para:
    - a assinatura com um caractere trocado;
    - o código de `id` com o `linkId` de outro UUID;
    - o código sem o último caractere;
    - um texto sem ponto;
    - `"abc.def"`;
    - `""`;
    - `"x".repeat(5000)` (Foco de revisão 3);
  - devolve `null` para `` `${id}.${assinatura de id com a chave EVENTOS_QR_SECRET direta}` ``: a assinatura de QR não serve como código de link.
- [ ] **Passo 2:** rode `pnpm --filter @essencia/api exec jest --config jest.eventos.config.js --maxWorkers=2 src/modules/eventos/link-portaria.spec.ts src/modules/eventos/token-ingresso.spec.ts`. Esperado: FALHA o do link.
- [ ] **Passo 3:** implemente.
- [ ] **Passo 4:** rode o mesmo comando. Esperado: os dois PASSAM.
- [ ] **Passo 5:** lint e typecheck de `@essencia/api`, depois o commit `feat(eventos): código assinado do link da portaria`.

### Task 3: Serviço do link (gerar, ver, desativar, resolver)

**Arquivos:**
- Alterar: `packages/shared/src/types/eventos.ts`
- Criar: `services/api/src/modules/eventos/eventos-link-portaria.service.ts`
- Criar: `services/api/test/auxiliares-checkin.ts`. Mova para ele, sem mudar o comportamento, os auxiliares que hoje ficam em `test/eventos-checkin.integracao.ts`:
  - a trava do banco de teste e `db`;
  - `criarEvento`, `criarPedido`, `criarUsuaria`, `ingressoPago` e `atora`;
  - `ingressoNoBanco`, `entradasDoIngresso`, `erroDe` e `HORA_MS`.

  Acrescente `criarLink(base, opcoes?: { desativado?: boolean }): Promise<EventoLinkPortaria>`, que insere direto em `eventoLinksPortaria` com uma usuária criada por `criarUsuaria`. O nome do arquivo não termina em `.integracao.ts`, então o jest não o roda como teste.
- Alterar: `services/api/test/eventos-checkin.integracao.ts`, que passa a importar os auxiliares.
- Teste: `services/api/test/eventos-link-portaria.integracao.ts`

**Interfaces:**
- Consome: Tarefa 1 (`eventoLinksPortaria`) e Tarefa 2 (`gerarCodigoPortaria`, `lerCodigoPortaria`).
- Produz:

```ts
// @essencia/shared/types
export interface LinkPortaria { codigo: string; criadoEm: string; criadoPorNome: string; validoAte: string | null; vencido: boolean }
export interface RespostaLinkPortaria { link: LinkPortaria | null }

// eventos-link-portaria.service.ts — @Injectable(), constructor(private readonly database: DatabaseService)
export const HORAS_VALIDADE_APOS_SESSAO = 6;
atual(eventId: string, actor: EventoActor): Promise<RespostaLinkPortaria>;
gerar(eventId: string, actor: EventoActor): Promise<RespostaLinkPortaria>;
desativar(eventId: string, actor: EventoActor): Promise<RespostaLinkPortaria>;  // sempre { link: null }
resolver(codigo: string | undefined): Promise<{ linkId: string; eventId: string }>;
```

Os três métodos do painel carregam o evento (`404 EVENT_NOT_FOUND`) e chamam `assertSchoolScope(actor, evento.schoolId)` antes de qualquer outra leitura. `gerar` segue a ordem de transação da spec: `FOR UPDATE` no evento, desativar o link ativo e inserir o novo. `resolver` segue a ordem de checagens da spec.

- [ ] **Passo 1: escrever os testes de integração que falham.** Cada `it` cria o próprio evento, com sessões relativas a `Date.now()`:
  - `gerar` e depois `atual` devolvem o mesmo link:
    - `lerCodigoPortaria(link.codigo)` é o id do link no banco;
    - `criadoPorNome` é o nome da atora;
    - `validoAte` é o maior `endsAt` + 6 h, considerando só sessões `PUBLICADA`/`ESGOTADA`/`ENCERRADA`; uma sessão `RASCUNHO` mais tarde não conta;
    - `vencido: false`;
  - sem link, `atual` devolve `{ link: null }`;
  - `gerar` de novo desativa o anterior, com `desativadoPor` igual à atora, e `atual` devolve o novo;
  - dois `gerar` simultâneos (`Promise.all`) terminam sem erro e deixam um link com `desativado_em IS NULL`;
  - `desativar` sem link devolve `{ link: null }`; com link, marca `desativado_em`;
  - `resolver`:
    - `undefined`, `"lixo"` e um código bem assinado de um UUID sem linha no banco dão `NotFoundException` com `code: "LINK_PORTARIA_INVALIDO"`;
    - link desativado dá `GoneException` com `code: "LINK_PORTARIA_ENCERRADO"`;
    - sessão que terminou há 7 h dá `LINK_PORTARIA_ENCERRADO`;
    - sessão que terminou há 5 h devolve `{ linkId, eventId }`;
    - evento só com sessão `CANCELADA` devolve `{ linkId, eventId }`, e `atual` traz `validoAte: null`;
  - **sessão remarcada** (Foco de revisão 2): com a única sessão terminada há 7 h, `resolver` recusa; depois de um `update` do `endsAt` para daqui a 1 h, o mesmo código é aceito;
  - atora de outra escola recebe o erro de `assertSchoolScope` em `atual`, `gerar` e `desativar` (mesma checagem do teste "ator de outra escola recebe FORBIDDEN" do check-in).
- [ ] **Passo 2:** rode `pnpm --filter @essencia/shared build` e depois `./scripts/testar-concorrencia-eventos.sh test/eventos-link-portaria.integracao.ts test/eventos-checkin.integracao.ts`. Esperado: FALHA o do link, e o do check-in continua PASSANDO com os auxiliares movidos.
- [ ] **Passo 3:** implemente o serviço.
- [ ] **Passo 4:** rode o mesmo script. Esperado: os dois PASSAM.
- [ ] **Passo 5:** lint e typecheck de `@essencia/shared` e `@essencia/api`, depois o commit `feat(eventos): serviço do link da portaria`.

### Task 4: Operador do check-in (usuário ou link)

**Arquivos:**
- Alterar: `services/api/src/modules/eventos/eventos-checkin.service.ts`
- Alterar: `services/api/src/modules/eventos/eventos-checkin.controller.ts`: cada rota passa `{ tipo: "USUARIO", actor }`.
- Alterar: `services/api/src/modules/eventos/eventos-checkin.controller.spec.ts`: as expectativas de repasse passam a usar o operador.
- Teste: `services/api/test/eventos-checkin.integracao.ts`

**Interfaces:**
- Consome: Tarefa 1 (colunas novas) e Tarefa 3 (`criarLink`).
- Produz:

```ts
export type OperadorCheckin =
  | { tipo: "USUARIO"; actor: EventoActor }
  | { tipo: "LINK"; linkId: string; aparelho: string };
export const ROTULO_LINK_PORTARIA = "Link da portaria";

sessoes(eventId: string, operador: OperadorCheckin): Promise<SessoesCheckin>;
consultar(eventId: string, input: ConsultarCheckinInput, operador: OperadorCheckin): Promise<CartaoCheckin>;
confirmar(eventId: string, input: ConfirmarCheckinInput, operador: OperadorCheckin): Promise<RespostaEntradaCheckin>;
reentrada(eventId: string, input: ReentradaCheckinInput, operador: OperadorCheckin): Promise<RespostaEntradaCheckin>;
desfazer(eventId: string, checkinId: string, operador: OperadorCheckin): Promise<{ contagem: ContagemCheckin }>;
minhasEntradas(eventId: string, sessaoId: string, operador: OperadorCheckin): Promise<EntradaCheckinResumo[]>;
```

Onde o operador muda o comportamento, siga a tabela "Operador do check-in" da spec:
- `carregarEvento`;
- `gravarEntrada`;
- quem pode desfazer e o que se grava ao desfazer;
- o filtro de `minhasEntradas`.

No `desfazer`, a checagem de link e aparelho vem logo depois de reler a entrada travada e antes de `CHECKIN_JA_DESFEITO`. `ultimaEntrada` usa `leftJoin(users)` e `porNome = users.name ?? ROTULO_LINK_PORTARIA`.

- [ ] **Passo 1: escrever os testes que falham.**
  - Em `eventos-checkin.integracao.ts`, crie `const comoUsuario = (actor: EventoActor) => ({ tipo: "USUARIO", actor }) as const` e faça toda chamada existente ao `servico` passar o ator por ele. Os casos atuais não mudam.
  - Acrescente um `describe("Check-in pelo link da portaria")`, com `const pelo = (link, aparelho = "aparelho-a-0000000000") => ({ tipo: "LINK", linkId: link.id, aparelho }) as const`:
    - confirmar pelo link grava `linkId` e `aparelho`, com `checkedInBy` nulo, e o cartão devolvido traz `ultimaEntrada.porNome === "Link da portaria"`;
    - o banco recusa, com erro de `CHECK`, um insert direto em `eventoCheckins`: sem `checkedInBy` e sem `linkId`; com os dois; com `linkId` e sem `aparelho`;
    - o aparelho B do mesmo link não desfaz a entrada do aparelho A: `ForbiddenException` com `code: "CHECKIN_DE_OUTRO_APARELHO"`, e o ingresso continua `USADO`;
    - outro link não desfaz a entrada do primeiro: `CHECKIN_DE_OUTRO_APARELHO`;
    - o link desfaz a própria entrada: o ingresso volta a `EMITIDO`, e a linha tem `desfeitoPorLinkId` igual ao link e `desfeitoPor` nulo;
    - o painel desfaz uma entrada feita pelo link e grava `desfeitoPor`, com `desfeitoPorLinkId` nulo;
    - reentrada pelo link grava `REENTRADA` com o motivo, o link e o aparelho;
    - `minhasEntradas` pelo link devolve só as entradas daquele link e daquele aparelho;
    - **painel** (Foco de revisão 5): `minhasEntradas` de uma atora não traz entradas feitas pelo link na mesma sessão;
    - confirmação simultânea do mesmo ingresso pelo painel e pelo link (`Promise.all`) gera uma entrada e um `409 CHECKIN_SITUACAO_MUDOU`.
  - Em `eventos-checkin.controller.spec.ts`, cada rota repassa `{ tipo: "USUARIO", actor }` ao serviço.
- [ ] **Passo 2:** rode `./scripts/testar-concorrencia-eventos.sh test/eventos-checkin.integracao.ts`. Esperado: os casos novos FALHAM. O ts-jest da integração usa `isolatedModules` e não confere tipos, então a falha aparece na execução.
- [ ] **Passo 3:** implemente no serviço e no controller.
- [ ] **Passo 4:** rode o mesmo script e `pnpm --filter @essencia/api exec jest --config jest.eventos.config.js --maxWorkers=2 src/modules/eventos/eventos-checkin.controller.spec.ts`. Esperado: PASSAM.
- [ ] **Passo 5:** lint e typecheck de `@essencia/api`, depois o commit `feat(eventos): check-in aceita operador usuário ou link`.

### Task 5: Rotas da portaria e rotas do link no painel

**Arquivos:**
- Criar: `services/api/src/modules/eventos/eventos-portaria.controller.ts`
- Alterar: `services/api/src/modules/eventos/eventos-checkin.controller.ts`: três rotas do link, com `EventosLinkPortariaService` injetado.
- Alterar: `services/api/src/modules/eventos/eventos.module.ts`: `EventosPortariaController` em `controllers` e `EventosLinkPortariaService` em `providers`.
- Teste: `services/api/src/modules/eventos/eventos-portaria.controller.spec.ts`
- Teste: `services/api/src/modules/eventos/eventos-checkin.controller.spec.ts`

**Interfaces:**
- Consome: Tarefa 3 (`EventosLinkPortariaService`) e Tarefa 4 (`OperadorCheckin`).
- Produz:

| Controller | Método | Caminho | Serviço |
|---|---|---|---|
| `EventosCheckinController` | `GET` | `link` | `links.atual(id, actor)` |
| `EventosCheckinController` | `POST` (200) | `link` | `links.gerar(id, actor)` |
| `EventosCheckinController` | `POST` (200) | `link/desativar` | `links.desativar(id, actor)` |
| `EventosPortariaController` (`eventos/portaria/check-in`) | as seis rotas do check-in, com os mesmos caminhos, verbos, `@HttpCode(200)` e validações de `EventosCheckinController` | — | `checkin.<metodo>(link.eventId, ..., { tipo: "LINK", linkId, aparelho })` |

No `EventosPortariaController`:
- os dois cabeçalhos são lidos com `@Headers("x-portaria-codigo")` e `@Headers("x-portaria-aparelho")`;
- um método privado `operador(codigo, aparelho)` chama primeiro `links.resolver(codigo)` e só depois valida o aparelho com `validar(z.string().regex(/^[A-Za-z0-9_-]{16,64}$/), aparelho)`. Assim, um link vencido sempre responde "encerrado".

- [ ] **Passo 1: escrever os testes que falham** (modelo: `eventos-public.controller.spec.ts` e `eventos-checkin.controller.spec.ts`):
  - **portaria:**
    - `IS_PUBLIC_KEY` e `IP_REAL_DO_PROXY` verdadeiros na classe;
    - nenhum `__guards__` na classe;
    - `THROTTLER:LIMITstrict` 300 e `THROTTLER:TTLstrict` 60000 em cada uma das seis rotas;
    - método e caminho de cada rota;
  - com serviços falsos:
    - `sessoes("cod", "aparelho-a-0000000000")` chama `links.resolver("cod")` e depois `checkin.sessoes("evt-do-link", { tipo: "LINK", linkId: "l1", aparelho: "aparelho-a-0000000000" })`;
    - `sessoes(undefined, ...)` repassa `undefined` a `links.resolver`, que responde `LINK_PORTARIA_INVALIDO` (testado na Tarefa 3);
    - `consultar` valida o corpo com `consultarCheckinSchema`: `qr` e `numero` juntos dão `VALIDATION_ERROR`;
    - aparelho `"curto"` dá `BadRequestException` `VALIDATION_ERROR` e não chama o check-in;
    - `resolver` rejeitando com `GoneException` faz a rota rejeitar com ela, sem validar o aparelho nem chamar o check-in;
  - **painel:** as três rotas do link (método, caminho e repasse de `(id, actor)`), cobertas pelos guards e perfis da classe.
- [ ] **Passo 2:** rode `pnpm --filter @essencia/api exec jest --config jest.eventos.config.js --maxWorkers=2 src/modules/eventos/eventos-portaria.controller.spec.ts src/modules/eventos/eventos-checkin.controller.spec.ts`. Esperado: FALHA.
- [ ] **Passo 3:** implemente os controllers e registre no módulo.
- [ ] **Passo 4:** rode o mesmo comando e depois a suíte de eventos inteira: `pnpm --filter @essencia/api exec jest --config jest.eventos.config.js --maxWorkers=2`. Esperado: PASSA.
- [ ] **Passo 5:** lint e typecheck de `@essencia/api`, depois o commit `feat(eventos): rotas da portaria e do link no painel`.

### Task 6: Painel — clientes do check-in e identificador do celular

**Arquivos:**
- Alterar: `apps/eventos-admin/features/eventos/check-in/api-check-in.ts`
- Criar: `apps/eventos-admin/features/eventos/check-in/cliente-check-in.ts`
- Criar: `apps/eventos-admin/features/eventos/check-in/api-portaria.ts`
- Criar: `apps/eventos-admin/features/eventos/check-in/aparelho-portaria.ts`
- Testes: `api-check-in.test.ts`, `cliente-check-in.test.ts`, `api-portaria.test.ts` e `aparelho-portaria.test.ts`, na mesma pasta

**Interfaces:**
- Produz:

```ts
// api-check-in.ts
export async function buscarComPrazo<T>(url: string, init?: RequestInit): Promise<T>; // passa a ser exportada, sem mudar
export type ErroCheckin = /* os tipos atuais */ | { tipo: "LINK_ENCERRADO" };

// cliente-check-in.ts — arquivo separado, para o vi.mock("./api-check-in") dos testes da tela continuar valendo
export interface ClienteCheckin { /* exatamente a interface da seção "Cliente do check-in" da spec */ }
export function criarClientePainel(eventId: string): ClienteCheckin; // delega às funções de api-check-in.ts

// api-portaria.ts
export const BASE_PORTARIA = "/api/eventos/portaria/check-in";
export function criarClientePortaria(codigo: string, aparelho: string): ClienteCheckin;

// aparelho-portaria.ts
export const CHAVE_APARELHO = "essencia:portaria:aparelho";
export function obterAparelho(): string;
```

Novas linhas de `classificarErroCheckin`:

| Código | Saída |
|---|---|
| `LINK_PORTARIA_INVALIDO`, `LINK_PORTARIA_ENCERRADO` | `{ tipo: "LINK_ENCERRADO" }` |
| `TOO_MANY_REQUESTS` (o `429` do throttler) | `{ tipo: "MENSAGEM", mensagem: "Muitas leituras seguidas. Espere alguns segundos." }` |

A spec fala num tipo `LIMITE`. Ele vira `MENSAGEM` com o texto fixo, porque a tela trata os dois do mesmo jeito. `CHECKIN_DE_OUTRO_APARELHO` não precisa de linha: o `default` já mostra a mensagem da API na linha da lista. A spec também falava em recarregar a lista nesse caso; o aviso na linha basta.

- [ ] **Passo 1: escrever os testes que falham:**
  - **`api-check-in`:** as duas linhas novas da tabela.
  - **`cliente-check-in`:** com `./api-check-in` mockado, cada método de `criarClientePainel("e1")` chama a função do painel com `"e1"` e os argumentos recebidos.
  - **`api-portaria`**, com `fetch` falso:
    - cada método chama `/api/eventos/portaria/check-in/<caminho>` com o verbo certo, os dois cabeçalhos e o corpo JSON;
    - `desfazer("c1")` vai para `entradas/c1/desfazer`;
    - `ultimasEntradas("s1")` vai para `minhas-entradas?sessaoId=s1`;
    - **sem cookie** (Foco de revisão 1): o `init` de toda chamada tem `credentials: "omit"`.
  - **`aparelho-portaria`** (jsdom):
    - a primeira chamada grava 32 caracteres hexadecimais em `CHAVE_APARELHO`, e a segunda devolve o mesmo valor;
    - com um valor já gravado, ele é devolvido;
    - com `localStorage.getItem` lançando erro, devolve um valor válido, e duas chamadas no mesmo carregamento devolvem o mesmo valor.
- [ ] **Passo 2:** rode `pnpm --filter @essencia/eventos-admin exec vitest run --environment node features/eventos/check-in`. Esperado: os testes novos FALHAM.
- [ ] **Passo 3:** implemente.
- [ ] **Passo 4:** rode o mesmo comando. Esperado: PASSA.
- [ ] **Passo 5:** lint e typecheck de `@essencia/eventos-admin`, depois o commit `feat(eventos): clientes do check-in para painel e portaria`.

### Task 7: Painel — quadro "Link da portaria"

**Arquivos:**
- Criar: `apps/eventos-admin/features/eventos/check-in/api-link-portaria.ts`
- Criar: `apps/eventos-admin/features/eventos/check-in/quadro-link-portaria.tsx`
- Teste: `apps/eventos-admin/features/eventos/check-in/quadro-link-portaria.test.tsx` (jsdom), com `./api-link-portaria` mockado (menos `enderecoLinkPortaria`)

**Interfaces:**
- Consome: `RespostaLinkPortaria` (Tarefa 3) e `formatarSessaoCurta` (`sessoes-check-in.ts`).
- Produz:

```ts
// api-link-portaria.ts — via buscarApi, base `/eventos-admin/api/eventos/admin/${eventId}/check-in/link`
export function obterLinkPortaria(eventId: string): Promise<RespostaLinkPortaria>;
export function gerarLinkPortaria(eventId: string): Promise<RespostaLinkPortaria>;      // POST na base
export function desativarLinkPortaria(eventId: string): Promise<RespostaLinkPortaria>;  // POST em /desativar
export function enderecoLinkPortaria(codigo: string, origem: string): string;          // `${origem}/eventos-admin/portaria/${codigo}`

// quadro-link-portaria.tsx
export function QuadroLinkPortaria(props: { eventId: string; aoFechar: () => void }): React.JSX.Element;
```

Os estados e os textos seguem a tabela "Quadro Link da portaria" da spec. Datas com `formatarSessaoCurta`: "Vale até {data}" e "Gerado por {nome} em {data}". As confirmações ficam no próprio quadro, como em `UltimasEntradas`, com os botões "Sim, gerar novo" ou "Sim, desativar", e "Não". O quadro tem o botão "Fechar", que chama `aoFechar`.

- [ ] **Passo 1: escrever os testes que falham:**
  - **carregando:** mostra "Carregando…";
  - **sem link:** mostra "Nenhum link ativo.". "Gerar link" chama `gerarLinkPortaria("e1")` e passa a mostrar o endereço `enderecoLinkPortaria(codigo, window.location.origin)`;
  - **link válido:** mostra o endereço, "Vale até …" e "Gerado por Renata em …". Com `validoAte: null`, mostra "Vale enquanto o evento tiver sessões";
  - **copiar:** com `navigator.clipboard.writeText` resolvendo, "Copiar link" copia o endereço completo e mostra "Link copiado";
  - **cópia recusada** (Foco de revisão 4): com `writeText` rejeitando, o campo do endereço fica selecionado (`selectionStart === 0` e `selectionEnd === endereço.length`), e a mensagem "Copie o link selecionado." aparece;
  - **compartilhar:** "Compartilhar" só aparece com `navigator.share` definido, e chama `share({ url: endereço })`;
  - **gerar novo:** "Gerar novo link" mostra a pergunta da spec. "Não" não chama a API; "Sim, gerar novo" chama `gerarLinkPortaria`;
  - **desativar:** "Desativar link" mostra a pergunta da spec. "Sim, desativar" chama `desativarLinkPortaria` e volta a "Nenhum link ativo.";
  - **vencido:** `vencido: true` mostra "Este link venceu em …";
  - **erro:** a falha de `obterLinkPortaria` mostra "Não foi possível carregar o link. Tente de novo.", e "Tentar de novo" chama `obterLinkPortaria` outra vez;
  - **erro ao gerar ou desativar:** a rejeição mostra a mensagem do erro dentro do quadro e mantém o link que estava na tela.
- [ ] **Passo 2:** rode `pnpm --filter @essencia/eventos-admin exec vitest run --environment node features/eventos/check-in/quadro-link-portaria.test.tsx`. Esperado: FALHA.
- [ ] **Passo 3:** implemente. Os botões têm pelo menos 48 px de altura, e o endereço fica num `<input readOnly>`.
- [ ] **Passo 4:** rode o mesmo comando. Esperado: PASSA.
- [ ] **Passo 5:** lint e typecheck de `@essencia/eventos-admin`, depois o commit `feat(eventos): quadro do link da portaria no painel`.

### Task 8: Painel — tela de check-in com cliente e modo

**Arquivos:**
- Alterar: `apps/eventos-admin/features/eventos/check-in/tela-check-in.tsx`
- Alterar: `apps/eventos-admin/features/eventos/check-in/ultimas-entradas.tsx`: prop nova `titulo: string`
- Criar: `apps/eventos-admin/features/eventos/check-in/check-in-painel.tsx`
- Alterar: `apps/eventos-admin/app/check-in/[id]/page.tsx`: renderiza `<CheckInPainel eventId={id} />`
- Teste: `apps/eventos-admin/features/eventos/check-in/tela-check-in.test.tsx`

**Interfaces:**
- Consome: Tarefa 6 (`ClienteCheckin`, `criarClientePainel`, `LINK_ENCERRADO`) e Tarefa 7 (`QuadroLinkPortaria`).
- Produz:

```ts
export type PropsTelaCheckIn =
  | { modo: "PAINEL"; cliente: ClienteCheckin; eventId: string }
  | { modo: "PORTARIA"; cliente: ClienteCheckin; onLinkEncerrado: () => void };
export function TelaCheckIn(props: PropsTelaCheckIn): React.JSX.Element;
export function CheckInPainel(props: { eventId: string }): React.JSX.Element; // "use client"; cliente com useMemo(() => criarClientePainel(eventId), [eventId])
```

O que muda na `TelaCheckIn`:
- toda chamada à API passa pelo `cliente`, e as dependências dos `useCallback` trocam `eventId` por `cliente`;
- a resposta de `listarSessoes` guarda também `evento.nome`;
- todo ponto que hoje trata `LOGIN` passa a tratar também `LINK_ENCERRADO`, chamando `onLinkEncerrado` no modo portaria;
- a tabela de modos da spec ("`TelaCheckIn`") decide:
  - o topo: "Sair" e o botão "Link da portaria", que abre `QuadroLinkPortaria` por cima da tela, contra o nome do evento;
  - o título da lista;
  - a mensagem de "Nenhuma sessão disponível", sem "Sair" na portaria.

- [ ] **Passo 1: adaptar e escrever os testes.**
  - Crie no arquivo de teste `const clientePainel = criarClientePainel("e1")` e troque os cinco `<TelaCheckIn eventId="e1" />` por `<TelaCheckIn modo="PAINEL" cliente={clientePainel} eventId="e1" />`. O `vi.mock("./api-check-in")` continua, e as asserções atuais não mudam.
  - Mocke `./quadro-link-portaria` com um componente que mostra "quadro do link".
  - Casos novos:
    - **painel:** "Link da portaria" abre "quadro do link", e o título da lista é "Minhas últimas entradas";
    - **portaria**, com um cliente falso feito de `vi.fn()`:
      - mostra o nome do evento vindo de `listarSessoes`, não mostra o link "Sair" e usa o título "Últimas entradas deste celular";
      - uma leitura chama `cliente.consultar({ sessaoId, qr })`;
      - `listarSessoes` rejeitando com `ErroApiMapa` `LINK_PORTARIA_ENCERRADO` chama `onLinkEncerrado`;
      - `confirmar` rejeitando com `LINK_PORTARIA_INVALIDO` chama `onLinkEncerrado`;
      - sem sessões, mostra "Nenhuma sessão disponível para check-in." sem "Sair".
- [ ] **Passo 2:** rode `pnpm --filter @essencia/eventos-admin exec vitest run --environment node features/eventos/check-in/tela-check-in.test.tsx`. Esperado: FALHA (props novas e casos novos).
- [ ] **Passo 3:** implemente a `TelaCheckIn`, a prop de `UltimasEntradas`, a `CheckInPainel` e a página.
- [ ] **Passo 4:** rode `pnpm --filter @essencia/eventos-admin exec vitest run --environment node features/eventos/check-in`. Esperado: PASSA, incluindo os testes antigos da tela.
- [ ] **Passo 5:** lint e typecheck de `@essencia/eventos-admin`, depois o commit `feat(eventos): tela de check-in recebe cliente e modo`.

### Task 9: Login só no grupo do painel e página da portaria

**Arquivos:**
- Mover com `git mv` para `apps/eventos-admin/app/(painel)/`: `page.tsx`, `page.test.ts`, `eventos/`, `check-in/` e `inscricoes-evento/`. `api/`, `layout.tsx`, `globals.css`, `admin-boundary.test.ts` e `basepath.test.ts` ficam na raiz.
- Depois de mover, troque `../../../../features/` por `@/features/` em `(painel)/eventos/[id]/mapa/page.tsx`, `mapa/page.test.ts`, `sessoes/page.test.ts` e `cortesias/page.test.tsx`, inclusive nos `vi.mock`. Confira com `grep -rn '\.\./\.\./\.\./\.\./features' app` (esperado: nada).
- Criar: `apps/eventos-admin/app/(painel)/layout.tsx`, com `exigirSessao`, `TenantProvider`, `<Shell>` e `export const dynamic = "force-dynamic"`, tirados do layout raiz.
- Alterar: `apps/eventos-admin/app/layout.tsx`: só `html`, `body`, a fonte, os dois `globals.css`, `<Toaster>` e o `metadata`.
- Alterar: `apps/eventos-admin/app/basepath.test.ts`: `./page.tsx` passa a ser `./(painel)/page.tsx`.
- Criar: `apps/eventos-admin/app/portaria/[codigo]/page.tsx`
- Criar: `apps/eventos-admin/features/eventos/check-in/tela-portaria.tsx`
- Testes: `apps/eventos-admin/app/admin-boundary.test.ts`, `apps/eventos-admin/features/eventos/check-in/tela-portaria.test.tsx` (jsdom) e `apps/eventos-admin/app/portaria/[codigo]/page.test.ts`

**Interfaces:**
- Consome: Tarefa 6 (`criarClientePortaria`, `obterAparelho`) e Tarefa 8 (`TelaCheckIn` no modo `PORTARIA`).
- Produz:

```ts
export const MSG_LINK_ENCERRADO = "Este link não funciona mais. Peça o link novo à escola.";
export function TelaPortaria(props: { codigo: string }): React.JSX.Element; // "use client"; cliente com useMemo
// app/portaria/[codigo]/page.tsx
export const metadata: Metadata; // title "Check-in | Essência", robots { index: false, follow: false }, referrer "no-referrer"
```

`TelaPortaria` guarda o estado `encerrado`. Quando ele fica verdadeiro, desenha só a mensagem em tela cheia. Isso desmonta a `TelaCheckIn` e, com ela, o `LeitorQr`, que já para a câmera ao desmontar.

- [ ] **Passo 1: escrever os testes que falham:**
  - **`admin-boundary.test.ts`:**
    - as três asserções atuais sobre sessão, `TenantProvider` e `<Shell>` passam a ler `./(painel)/layout.tsx`;
    - `./layout.tsx` não contém `/api/auth/me`, `<Shell>` nem `TenantProvider`;
    - os diretórios de `app/` são exatamente `(painel)`, `api` e `portaria`. Use `readdirSync(..., { withFileTypes: true })`.
  - **`portaria/[codigo]/page.test.ts`:** o arquivo exporta o `metadata` com `robots` e `referrer` acima e renderiza `TelaPortaria` com o código. Siga o modelo de leitura de fonte de `app/page.test.ts`.
  - **`tela-portaria.test.tsx`:** mocke `./tela-check-in` com um componente que recebe as props e mostra um botão "simular encerrado", que chama `onLinkEncerrado`. Mocke `./api-portaria` e `./aparelho-portaria`. Confira que:
    - `criarClientePortaria` recebe o código e o aparelho;
    - a `TelaCheckIn` recebe `modo: "PORTARIA"`;
    - depois de "simular encerrado", aparece `MSG_LINK_ENCERRADO` e o componente da tela some.
- [ ] **Passo 2:** rode `pnpm --filter @essencia/eventos-admin exec vitest run --environment node app features/eventos/check-in/tela-portaria.test.tsx`. Esperado: FALHA.
- [ ] **Passo 3:** mova os arquivos, ajuste os imports e implemente os dois layouts, a página e a `TelaPortaria`.
- [ ] **Passo 4:** rode `pnpm --filter @essencia/eventos-admin test`. Esperado: PASSA, com os testes das páginas movidas.
- [ ] **Passo 5:** rode `pnpm turbo build --filter=@essencia/eventos-admin`. Esperado: a lista de rotas do build inclui `/check-in/[id]` e `/portaria/[codigo]`, e nenhuma rota tem `(painel)` no caminho. Depois, lint e typecheck de `@essencia/eventos-admin` e o commit `feat(eventos): página da portaria fora do login do painel`.

### Task 10: Verificação final

**Arquivos:**
- Alterar: `docs/superpowers/specs/2026-12-07-eventos-check-in-link-portaria-design.md`, linha `**Status:**`, para "implementado em AAAA-MM-DD na branch `feat/eventos-link-portaria`", com a data real.

- [ ] **Passo 1:** rode `pnpm turbo lint && pnpm turbo typecheck --concurrency=1`. Esperado: sem erros.
- [ ] **Passo 2:** rode os testes unitários, um comando por vez:

  ```bash
  pnpm --filter @essencia/db test
  pnpm --filter @essencia/shared test
  pnpm --filter @essencia/eventos-admin test
  pnpm --filter @essencia/api exec jest --config jest.eventos.config.js --maxWorkers=2
  ```

  Esperado: tudo PASSA.
- [ ] **Passo 3:** rode `./scripts/testar-concorrencia-eventos.sh`. Esperado: todas as integrações PASSAM, inclusive as de check-in e as do link.
- [ ] **Passo 4:** liste para o Renato o roteiro manual da spec, a ser feito antes do deploy com `./scripts/deploy.sh --migrar`:
  - Android/Chrome e iPhone/Safari sem login: ler QR, digitar número, liberar reentrada e desfazer;
  - segundo celular com o mesmo link: a lista começa vazia;
  - "Gerar novo link" com o link antigo aberto: aparece a tela de link encerrado;
  - `/eventos-admin` sem login continua levando ao login.

  O deploy não faz parte deste plano.
- [ ] **Passo 5:** atualize o status da spec e faça o commit `docs(eventos): marca spec do link da portaria como implementada`.
