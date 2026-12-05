# Check-in de ingressos na porta do evento — Plano de implementação

> **Para agentes:** SUB-SKILL OBRIGATÓRIA: use superpowers:subagent-driven-development (recomendado) ou superpowers:executing-plans para executar este plano tarefa a tarefa. Os passos usam checkbox (`- [ ]`).

**Objetivo:** a funcionária abre uma tela de check-in no celular, lê o QR do voucher ou digita o número do ingresso, confere os dados e confirma a entrada. O sistema também permite reentrada com motivo e desfazer.

**Arquitetura:**
- Uma função pura (`classificarIngressoCheckin`) decide a situação do ingresso.
- `EventosCheckinService` lê os dados e grava confirmação, reentrada e desfazer em transações, com o ingresso travado por `FOR UPDATE`.
- O painel `eventos-admin` ganha uma rota em tela cheia (`/check-in/[id]`) com câmera (`barcode-detector`), campo de número, cartão colorido e a lista de últimas entradas.

**Stack:** NestJS + Drizzle (Postgres 16), Zod em `@essencia/shared/schemas`, Next.js 15 + React 19, vitest + Testing Library, jest + ts-jest, `barcode-detector@3.2.5` (com `zxing-wasm@3.1.8`).

**Spec:** `docs/superpowers/specs/2026-12-05-eventos-check-in-design.md`. Leia a spec inteira antes da primeira tarefa: ela traz as tabelas de situação, os textos da tela e os códigos de erro que este plano não repete.

**Branch:** `feat/eventos-check-in`, que já existe e tem a spec commitada.

## Restrições globais

- **Idioma:** código de domínio, textos, comentários e commits em português do Brasil (CLAUDE.md).
- **Acesso:** o controller usa `@UseGuards(AuthGuard, RolesGuard)`, `@ExactRoles()` e `@Roles(...EVENTOS_ADMIN_ROLES)`, nesta ordem, como `EventosPedidosAdminController`.
- **Escola:** vem da sessão. Todo método do serviço chama `assertSchoolScope(actor, evento.schoolId)` antes de qualquer outra leitura.
- **Status válidos:**
  - pedido pago: `STATUS_PEDIDO_PAGO` (de `relatorios-evento.ts`);
  - ingresso válido: `STATUS_INGRESSO_VALIDO` (de `relatorios-evento.ts`);
  - sessão aceita no check-in: `["PUBLICADA", "ESGOTADA", "ENCERRADA"]`.
- **Motivo de reentrada:** de 3 a 200 caracteres, depois do `trim`.
- **Últimas entradas:** no máximo 10.
- **Leitura da câmera:** a cada 250 ms. A janela de repetição é de 2000 ms.
- **Datas na tela:** sempre no fuso `America/Sao_Paulo`, com `partesNoFuso` e `hora` de `@essencia/shared/eventos/datas`.
- **Sem CDN externo:** o `.wasm` do leitor fica em `apps/eventos-admin/public/zxing/zxing_reader.wasm`.
- **Bipes:** Web Audio, sem arquivos de som.
- **Antes de cada commit:** `pnpm turbo lint typecheck --filter=<pacotes tocados> --concurrency=1`. Na última tarefa, o pipeline completo `pnpm turbo lint && pnpm turbo typecheck --concurrency=1`.
- **Dist dos pacotes:** a API e os testes dela leem o `dist` de `@essencia/shared` e `@essencia/db`. Depois de mudar tipos ou schemas nesses pacotes, rode `pnpm --filter @essencia/db build && pnpm --filter @essencia/shared build` antes do jest da API.
- **Jest da API:** use `--maxWorkers=2`.

## Foco de revisão

1. **QR parado na frente da câmera depois da confirmação.** O cartão não pode reabrir como "Já utilizado". Teste: Tarefa 9 (`filtro-leitura`) e Tarefa 11 (tela).
2. **Toque duplo em "Confirmar entrada" com internet lenta.** Deve sair uma requisição só. Teste: Tarefa 10 (botão desabilitado) e Tarefa 11 (uma chamada).
3. **Câmera negada ou inexistente.** A tela explica como liberar, e o campo de número continua funcionando. Teste: Tarefa 9 (leitor).
4. **Celular em outro fuso.** "Entrou às 19h12" sai no horário de São Paulo. Teste: Tarefa 10 (cartão).
5. **QR com espaço ou quebra de linha nas pontas** (alguns leitores acrescentam). Deve ser lido normalmente. Teste: Tarefa 3.

---

### Tarefa 1: Banco — desfazer e reentrada em `evento_checkins`

**Arquivos:**
- Criar: `packages/db/drizzle/0063_eventos_checkin_desfazer.sql`
- Alterar: `packages/db/drizzle/meta/_journal.json` (entrada `idx: 63`, `tag: "0063_eventos_checkin_desfazer"`, `version: "7"`, `breakpoints: true`, `when` maior que o da 0062)
- Alterar: `packages/db/src/schema/eventos.ts`
  - `eventoCheckinResultadoEnum` ganha `"REENTRADA"`;
  - `eventoCheckins` ganha `desfeitoEm: timestamp("desfeito_em", { withTimezone: true })` e `desfeitoPor: uuid("desfeito_por").references(() => users.id, { onDelete: "restrict" })`;
  - a relação `undoneBy` vai para `users`.
- Alterar: `services/api/test/preparar-banco-eventos.cjs`: a tabela mínima `users` ganha `name text NOT NULL DEFAULT 'Usuária de teste'`, que a Tarefa 6 lê.
- Teste: `packages/db/src/schema/eventos.test.ts`

**Interfaces:**
- Produz:
  - `eventoCheckins.desfeitoEm` e `eventoCheckins.desfeitoPor`;
  - `EventoCheckinResultado`, que inclui `"REENTRADA"`.

- [ ] **Passo 1: escrever o teste que falha.** Siga o modelo do teste "pagamentos guardam taxa, líquido e estorno do Stripe":

```ts
test("check-ins guardam quem desfez e aceitam reentrada", () => {
  assert.ok(eventoCheckinResultadoEnum.includes("REENTRADA"));
  assert.equal(eventoCheckins.desfeitoEm.notNull, false);
  assert.equal(eventoCheckins.desfeitoPor.notNull, false);
  const migracao = readFileSync(join(__dirname, "../../drizzle/0063_eventos_checkin_desfazer.sql"), "utf8");
  assert.match(migracao, /ADD COLUMN "desfeito_em" timestamp with time zone/);
  assert.match(migracao, /ADD COLUMN "desfeito_por" uuid/);
  assert.match(migracao, /FOREIGN KEY \("desfeito_por"\) REFERENCES "public"."users"\("id"\)/);
  assert.doesNotMatch(migracao, /DROP|DELETE|UPDATE/i);
  const journal = JSON.parse(readFileSync(join(__dirname, "../../drizzle/meta/_journal.json"), "utf8"));
  assert.ok(journal.entries.some((e: { tag: string }) => e.tag === "0063_eventos_checkin_desfazer"));
});
```

- [ ] **Passo 2:** rode `pnpm --filter @essencia/db test`. Esperado: FALHA, porque o arquivo `0063` e as colunas não existem.
- [ ] **Passo 3:** escreva a migration com o SQL da seção "Modelo de dados" da spec. Separe os comandos com `--> statement-breakpoint`. Depois altere o schema, o journal e `preparar-banco-eventos.cjs`.
- [ ] **Passo 4:** rode `pnpm --filter @essencia/db test`. Esperado: PASSA.
- [ ] **Passo 5:** rode `pnpm --filter @essencia/db build`, depois lint e typecheck de `@essencia/db`, e faça o commit `feat(eventos): colunas de desfazer e reentrada nos check-ins`.

### Tarefa 2: Contratos compartilhados (Zod e tipos)

**Arquivos:**
- Alterar: `packages/shared/src/schemas/eventos.ts`
- Alterar: `packages/shared/src/types/eventos.ts`
- Teste: `packages/shared/src/schemas/eventos-checkin.test.ts`

**Interfaces (produz, exatamente com estes nomes):**

```ts
// schemas/eventos.ts
export const consultarCheckinSchema; // { sessaoId: uuid; qr?: string (trim, 1..2000); numero?: string (trim, 1..20) }, strict, refine: exatamente um entre qr e numero
export const confirmarCheckinSchema; // { sessaoId: uuid; ingressoId: uuid }, strict
export const reentradaCheckinSchema; // { sessaoId: uuid; ingressoId: uuid; motivo: string trim 3..200 }, strict
export type ConsultarCheckinInput; export type ConfirmarCheckinInput; export type ReentradaCheckinInput;

// types/eventos.ts
export type SituacaoCheckin = "VALIDO" | "JA_UTILIZADO" | "OUTRA_SESSAO" | "CANCELADO" | "ESTORNADO" | "NAO_ENCONTRADO";
export type MotivoNaoEncontradoCheckin = "QR_INVALIDO" | "NUMERO_INEXISTENTE" | "OUTRO_EVENTO";
export interface CartaoCheckin { /* exatamente o tipo da spec, seção "POST consultar" */ }
export interface ContagemCheckin { entraram: number; total: number }
export interface SessaoCheckin { id: string; startsAt: string; endsAt: string; status: string; entraram: number; total: number }
export interface SessoesCheckin { evento: { id: string; nome: string }; sessoes: SessaoCheckin[] }
export interface RespostaEntradaCheckin { checkinId: string; cartao: CartaoCheckin; contagem: ContagemCheckin }
export interface EntradaCheckinResumo { id: string; tipo: "VALIDO" | "REENTRADA"; em: string; numero: string; participantName: string; rowLabel: string; seatNumber: string }
```

- [ ] **Passo 1: escrever o teste que falha** (modelo: `eventos-pedidos-admin.test.ts`):
  - `consultarCheckinSchema` aceita só `qr` e aceita só `numero` (com `trim`);
  - recusa os dois juntos, nenhum dos dois, `sessaoId` que não é uuid e campo extra;
  - `reentradaCheckinSchema` apara o motivo e recusa `" ab "` e 201 caracteres;
  - `confirmarCheckinSchema` recusa `ingressoId` que não é uuid.
- [ ] **Passo 2:** rode `pnpm --filter @essencia/shared exec vitest run --environment node --globals src/schemas/eventos-checkin.test.ts`. Esperado: FALHA na importação.
- [ ] **Passo 3:** implemente os schemas e os tipos acima. Confira que `index.ts` de `schemas` e de `types` já reexporta `eventos`.
- [ ] **Passo 4:** rode o mesmo comando. Esperado: PASSA.
- [ ] **Passo 5:** rode `pnpm --filter @essencia/shared build`, depois lint e typecheck de `@essencia/shared`, e faça o commit `feat(eventos): contratos do check-in`.

### Tarefa 3: Leitura e conferência do QR

**Arquivos:**
- Alterar: `services/api/src/modules/eventos/token-ingresso.ts`
- Teste: `services/api/src/modules/eventos/token-ingresso.spec.ts`

**Interfaces:**
- Produz: `lerTokenIngresso(conteudo: string): string | null`, que devolve o `signedToken` (sem o prefixo `evento:`) quando a assinatura confere.

- [ ] **Passo 1: escrever os testes que falham** no spec existente, com `process.env.EVENTOS_QR_SECRET` definido no `beforeEach`:
  - `lerTokenIngresso(gerarTokenIngresso("ORD-1", "item-1").qrPayload)` é igual ao `signedToken` gerado;
  - o mesmo, com `"  \n"` antes e depois, também lê (Foco de revisão 5);
  - trocar um caractere da assinatura dá `null`;
  - trocar um caractere do payload dá `null`;
  - `signedToken` sem o prefixo `evento:` dá `null`;
  - `"evento:"`, `""`, `"https://exemplo.com"` e `"evento:sem-ponto"` dão `null`;
  - sem `EVENTOS_QR_SECRET`, lança `InternalServerErrorException` com `code: "EVENTOS_QR_SECRET_MISSING"`, como `gerarTokenIngresso`.
- [ ] **Passo 2:** rode `pnpm --filter @essencia/api exec jest --config jest.eventos.config.js --maxWorkers=2 src/modules/eventos/token-ingresso.spec.ts`. Esperado: FALHA.
- [ ] **Passo 3:** implemente `lerTokenIngresso` com `trim`, prefixo, `lastIndexOf(".")`, HMAC-SHA256 em base64url e `timingSafeEqual`. Antes de comparar, confira se os tamanhos são iguais. Extraia a leitura do segredo para uma função interna usada pelas duas funções.
- [ ] **Passo 4:** rode o mesmo comando. Esperado: PASSA.
- [ ] **Passo 5:** commit `feat(eventos): conferência da assinatura do QR do ingresso`.

### Tarefa 4: Regra da situação do ingresso

**Arquivos:**
- Criar: `services/api/src/modules/eventos/checkin-regras.ts`
- Teste: `services/api/src/modules/eventos/checkin-regras.spec.ts`

**Interfaces (produz):**

```ts
export const STATUS_SESSAO_CHECKIN = ["PUBLICADA", "ESGOTADA", "ENCERRADA"] as const;
export interface DadosClassificacaoCheckin {
  eventId: string;            // evento da tela
  sessaoId: string;           // sessão escolhida no topo
  origemBusca: "QR" | "NUMERO";
  ingresso: { status: EventoIngressoStatus; sessionId: string } | null; // null: QR inválido ou número inexistente
  pedido: { eventId: string; status: EventoPedidoStatus; totalCents: number } | null;
  estornadoCents: number;     // soma de estornado_cents dos pagamentos APROVADO do pedido; 0 sem pagamento
}
export type ResultadoClassificacaoCheckin =
  | { situacao: "NAO_ENCONTRADO"; motivo: MotivoNaoEncontradoCheckin }
  | { situacao: Exclude<SituacaoCheckin, "NAO_ENCONTRADO">; estornoParcialCents?: number };
export function classificarIngressoCheckin(dados: DadosClassificacaoCheckin): ResultadoClassificacaoCheckin;
```

- [ ] **Passo 1: escrever os testes que falham.** Use um `it.each` com uma linha por regra da tabela "Regra da situação" da spec:
  - `ingresso: null` com `origemBusca: "QR"` dá `QR_INVALIDO`; com `"NUMERO"`, dá `NUMERO_INEXISTENTE`;
  - pedido de outro evento dá `OUTRO_EVENTO`;
  - `CANCELADO`, `REEMITIDO` e `REVOGADO` dão `CANCELADO`;
  - pedido `REEMBOLSADO` ou `EXPIRADO` dá `CANCELADO`;
  - `estornadoCents: 4500` com `totalCents: 4500` dá `ESTORNADO`;
  - outra sessão dá `OUTRA_SESSAO`;
  - `USADO` dá `JA_UTILIZADO`;
  - `EMITIDO` dá `VALIDO`.

  Mais estes casos:
  - **precedência:** ingresso cancelado de outra sessão dá `CANCELADO`; estornado e usado dá `ESTORNADO`;
  - **estorno parcial:** `estornadoCents: 1000` e `totalCents: 4500` dão `VALIDO` com `estornoParcialCents: 1000`, e o mesmo em `JA_UTILIZADO`;
  - **cortesia:** `totalCents: 0` e `estornadoCents: 0` nunca dão `ESTORNADO`, e o resultado não tem `estornoParcialCents`.
- [ ] **Passo 2:** rode `pnpm --filter @essencia/api exec jest --config jest.eventos.config.js --maxWorkers=2 src/modules/eventos/checkin-regras.spec.ts`. Esperado: FALHA.
- [ ] **Passo 3:** implemente na ordem 1 a 6 da tabela da spec, usando `STATUS_PEDIDO_PAGO` de `relatorios-evento.ts`.
- [ ] **Passo 4:** rode o mesmo comando. Esperado: PASSA.
- [ ] **Passo 5:** commit `feat(eventos): regra da situação do ingresso no check-in`.

### Tarefa 5: Serviço — sessões e consulta (só leitura)

**Arquivos:**
- Criar: `services/api/src/modules/eventos/eventos-checkin.service.ts`
- Criar: `services/api/test/eventos-checkin.integracao.ts`. Copie os auxiliares `criarEvento` e `criarPedido` de `eventos-relatorios.integracao.ts` e ajuste `criarPedido` para aceitar `numero`, `signedToken` e `qrPayload` do ingresso. Use `gerarTokenIngresso` quando o teste precisar de QR real.

**Interfaces:**
- Consome: Tarefas 2, 3 e 4.
- Produz (`@Injectable()`, `constructor(private readonly database: DatabaseService)`, `private get db()` como em `EventosRelatoriosService`):

```ts
sessoes(eventId: string, actor: EventoActor): Promise<SessoesCheckin>;
consultar(eventId: string, input: ConsultarCheckinInput, actor: EventoActor): Promise<CartaoCheckin>;
// internos, reusados na Tarefa 6 dentro da transação:
protected carregarEvento(db: any, eventId: string, actor: EventoActor): Promise<{ id: string; title: string }>;
protected sessaoAceita(db: any, eventId: string, sessaoId: string): Promise<void>; // 409 SESSAO_INDISPONIVEL_CHECKIN
protected montarCartao(db: any, eventId: string, sessaoId: string, ingressoId: string | null, origemBusca: "QR" | "NUMERO"): Promise<CartaoCheckin>;
protected contagem(db: any, sessaoId: string): Promise<ContagemCheckin>;
```

Regras de montagem que o plano fixa:
- **`ticketTypeName`:** `"Cortesia"` quando `pedido.origin === "CORTESIA"`. Nos outros casos, `item.pricingEvidence?.pacote?.nomeTipo ?? tipo.name`.
- **`ultimaEntrada`:** a linha de `evento_checkins` do ingresso com `desfeito_em IS NULL` e o `checked_in_at` mais recente, mais `users.name` de `checked_in_by`. Só aparece em `JA_UTILIZADO`.
- **`sessaoDoIngresso`:** só aparece em `OUTRA_SESSAO`.
- **`NAO_ENCONTRADO`:** nunca traz `ingresso`.
- **`nome` do evento:** `eventos.title`.

- [ ] **Passo 1: escrever os testes de integração que falham.** Cada `it` cria o próprio evento:
  - `sessoes` lista só `PUBLICADA`, `ESGOTADA` e `ENCERRADA`, em ordem de `startsAt`. Com 2 ingressos `EMITIDO`, 1 `USADO`, 1 `CANCELADO` e 1 de pedido `EXPIRADO`, o resultado é `entraram: 1, total: 3`;
  - `consultar` por QR real de ingresso `EMITIDO` dá `VALIDO`, com nome, fila, lugar, número e `orderNumber`;
  - `consultar` por número em caixa baixa e com hífen dá o mesmo cartão;
  - QR com assinatura trocada dá `NAO_ENCONTRADO/QR_INVALIDO`;
  - número de 8 caracteres válidos inexistente dá `NUMERO_INEXISTENTE`;
  - ingresso de outro evento dá `OUTRO_EVENTO`, sem `ingresso` no cartão;
  - ingresso de cortesia mostra `ticketTypeName: "Cortesia"`;
  - pagamento `APROVADO` com estorno parcial traz `estornoParcialCents`;
  - sessão em `RASCUNHO` dá `ConflictException` com `code: "SESSAO_INDISPONIVEL_CHECKIN"`;
  - ator de outra escola dá o erro `FORBIDDEN` de `assertSchoolScope`.
- [ ] **Passo 2:** rode `./scripts/testar-concorrencia-eventos.sh test/eventos-checkin.integracao.ts`. Esperado: FALHA, porque o serviço não existe.
- [ ] **Passo 3:** implemente `sessoes`, `consultar` e os quatro auxiliares.
  - Número inválido por `normalizarNumeroIngresso`: o serviço responde `NAO_ENCONTRADO/NUMERO_INEXISTENTE` sem consultar o banco.
  - A contagem é uma consulta só, com `count(*) filter (where ...)`.
- [ ] **Passo 4:** rode o mesmo comando. Esperado: PASSA.
- [ ] **Passo 5:** lint e typecheck de `@essencia/api`, depois o commit `feat(eventos): consulta de ingresso e sessões do check-in`.

### Tarefa 6: Serviço — confirmar, reentrada, desfazer e minhas entradas

**Arquivos:**
- Alterar: `services/api/src/modules/eventos/eventos-checkin.service.ts`
- Teste: `services/api/test/eventos-checkin.integracao.ts`

**Interfaces (produz):**

```ts
confirmar(eventId: string, input: ConfirmarCheckinInput, actor: EventoActor): Promise<RespostaEntradaCheckin>;
reentrada(eventId: string, input: ReentradaCheckinInput, actor: EventoActor): Promise<RespostaEntradaCheckin>;
desfazer(eventId: string, checkinId: string, actor: EventoActor): Promise<{ contagem: ContagemCheckin }>;
minhasEntradas(eventId: string, sessaoId: string, actor: EventoActor): Promise<EntradaCheckinResumo[]>;
```

Erros, todos com `{ code, message }` e, quando indicado, `details`:
- `ConflictException`:
  - `CHECKIN_SITUACAO_MUDOU`, com `details: { cartao }`;
  - `CHECKIN_JA_DESFEITO`;
  - `CHECKIN_TEM_REENTRADA` ("Desfaça antes a reentrada");
- `NotFoundException`: `CHECKIN_NAO_ENCONTRADO`.

- [ ] **Passo 1: escrever os testes de integração que falham:**
  - `confirmar` deixa o ingresso `USADO`, com `used_at`, grava uma linha `VALIDO` com `checked_in_by` do ator e devolve `cartao.situacao === "JA_UTILIZADO"` e `contagem.entraram` somado em 1;
  - **simultâneas:** `Promise.allSettled([confirmar(...), confirmar(...)])` para o mesmo ingresso dá exatamente 1 `fulfilled` e 1 `rejected` com `CHECKIN_SITUACAO_MUDOU` e `details.cartao.situacao === "JA_UTILIZADO"`. No banco fica 1 linha em `evento_checkins`;
  - `confirmar` de ingresso já usado dá `409 CHECKIN_SITUACAO_MUDOU`;
  - `reentrada` de ingresso usado grava `REENTRADA` com `reason` e não muda o ingresso. Depois dela, `consultar` mostra `ultimaEntrada.tipo === "REENTRADA"` e `porNome` do ator;
  - `reentrada` de ingresso `EMITIDO` dá `409`;
  - `desfazer` de `VALIDO` devolve o ingresso a `EMITIDO` com `used_at` nulo e preenche `desfeito_em` e `desfeito_por`;
  - `desfazer` duas vezes dá `CHECKIN_JA_DESFEITO`;
  - `desfazer` de `VALIDO` com `REENTRADA` ativa dá `CHECKIN_TEM_REENTRADA`. Desfeita a reentrada, desfazer a entrada passa;
  - `desfazer` a entrada de um ingresso que foi para `CANCELADO` depois mantém `CANCELADO`;
  - `desfazer` de check-in de sessão de outro evento dá `CHECKIN_NAO_ENCONTRADO`;
  - `minhasEntradas` devolve só as do ator, ativas, da sessão, mais recentes primeiro, no máximo 10. O teste cria 12.
- [ ] **Passo 2:** rode `./scripts/testar-concorrencia-eventos.sh test/eventos-checkin.integracao.ts`. Esperado: os testes novos FALHAM.
- [ ] **Passo 3:** implemente cada escrita em `this.db.transaction`, nesta ordem:
  1. `carregarEvento`;
  2. `sessaoAceita`;
  3. `select ... from evento_ingressos where id = ? for update`;
  4. reclassificação via `montarCartao(tx, ...)`;
  5. update e insert.

  No `desfazer`, trave a linha do check-in e a do ingresso.
- [ ] **Passo 4:** rode o mesmo comando, mais `./scripts/testar-concorrencia-eventos.sh`, que roda todas as integrações (inclusive relatórios e concorrência), para conferir que o `users.name` da Tarefa 1 não quebrou nada. Esperado: PASSA.
- [ ] **Passo 5:** commit `feat(eventos): confirmar, reentrada e desfazer no check-in`.

### Tarefa 7: Controller e registro no módulo

**Arquivos:**
- Criar: `services/api/src/modules/eventos/eventos-checkin.controller.ts`
- Alterar: `services/api/src/modules/eventos/eventos.module.ts`: `EventosCheckinController` em `controllers` e `EventosCheckinService` em `providers`
- Teste: `services/api/src/modules/eventos/eventos-checkin.controller.spec.ts`

**Interfaces:** `@Controller("eventos/admin/:id/check-in")`. Rotas:

| Método | Caminho | Validação |
|---|---|---|
| `GET` | `sessoes` | — |
| `POST` | `consultar` | `consultarCheckinSchema` |
| `POST` | `confirmar` | `confirmarCheckinSchema` |
| `POST` | `reentrada` | `reentradaCheckinSchema` |
| `POST` | `entradas/:checkinId/desfazer` | — |
| `GET` | `minhas-entradas` | `@Query("sessaoId")`, validado como uuid |

Os POST respondem `@HttpCode(200)`. O corpo é validado com a função `validar`, igual à de `EventosPedidosAdminController`; mova-a para `services/api/src/modules/eventos/validar-corpo.ts` e reuse nos dois controllers.

- [ ] **Passo 1: escrever o teste que falha** (modelo: `eventos-relatorios.controller.spec.ts`):
  - prefixo, guards `[AuthGuard, RolesGuard]`, `roles` igual a `[...EVENTOS_ADMIN_ROLES]` e `roles:exact` verdadeiro;
  - método e caminho de cada rota;
  - repasse de `(id, corpo validado, ator)` ao serviço;
  - corpo com `qr` e `numero` juntos dá `BadRequestException` com `code: "VALIDATION_ERROR"`;
  - `sessaoId` inválido em `minhas-entradas` dá `VALIDATION_ERROR`.
- [ ] **Passo 2:** rode `pnpm --filter @essencia/api exec jest --config jest.eventos.config.js --maxWorkers=2 src/modules/eventos/eventos-checkin.controller.spec.ts src/modules/eventos/eventos-pedidos-admin.controller.spec.ts`. Esperado: FALHA o do check-in.
- [ ] **Passo 3:** implemente o controller, extraia `validar` e registre no módulo.
- [ ] **Passo 4:** rode o mesmo comando. Esperado: os dois PASSAM.
- [ ] **Passo 5:** lint e typecheck de `@essencia/api`, depois o commit `feat(eventos): rotas do check-in`.

### Tarefa 8: Painel — cliente HTTP, sessões e erros

**Arquivos:**
- Criar: `apps/eventos-admin/features/eventos/check-in/api-check-in.ts`
- Criar: `apps/eventos-admin/features/eventos/check-in/sessoes-check-in.ts`
- Teste: `apps/eventos-admin/features/eventos/check-in/api-check-in.test.ts`
- Teste: `apps/eventos-admin/features/eventos/check-in/sessoes-check-in.test.ts`

**Interfaces (produz):**

```ts
// api-check-in.ts — base `/eventos-admin/api/eventos/admin/${eventId}/check-in`, via buscarApi
export function listarSessoesCheckin(eventId: string): Promise<SessoesCheckin>;
export function consultarIngresso(eventId: string, input: ConsultarCheckinInput): Promise<CartaoCheckin>;
export function confirmarEntrada(eventId: string, input: ConfirmarCheckinInput): Promise<RespostaEntradaCheckin>;
export function liberarReentrada(eventId: string, input: ReentradaCheckinInput): Promise<RespostaEntradaCheckin>;
export function desfazerEntrada(eventId: string, checkinId: string): Promise<{ contagem: ContagemCheckin }>;
export function listarMinhasEntradas(eventId: string, sessaoId: string): Promise<EntradaCheckinResumo[]>;
export type ErroCheckin =
  | { tipo: "CONFLITO"; cartao: CartaoCheckin }
  | { tipo: "SESSAO_INDISPONIVEL" }
  | { tipo: "LOGIN"; }
  | { tipo: "SEM_ACESSO" }
  | { tipo: "MENSAGEM"; mensagem: string };
export function classificarErroCheckin(erro: unknown): ErroCheckin;

// sessoes-check-in.ts
export function escolherSessaoInicial(sessoes: SessaoCheckin[], agora: Date): string | null;
export function formatarSessaoCurta(startsAt: string): string; // "Sábado 06/12, 19h"
```

`classificarErroCheckin` lê `code` e `details` de `ErroApiMapa`:

| Entrada | Saída |
|---|---|
| `CHECKIN_SITUACAO_MUDOU` com `details.cartao` | `CONFLITO` |
| `SESSAO_INDISPONIVEL_CHECKIN` | `SESSAO_INDISPONIVEL` |
| `UNAUTHORIZED` | `LOGIN` |
| `FORBIDDEN` | `SEM_ACESSO` |
| sem `code`, `INTERNAL_ERROR` ou erro de rede de `buscarApi` | `MENSAGEM` com "Sem conexão. Tente de novo." |
| outros códigos | `MENSAGEM` com `erro.message` |

- [ ] **Passo 1: escrever os testes que falham.**
  - Em `api-check-in.test.ts`, com `fetch` falso, cada função chama a URL e o método certos e envia o corpo JSON. Inclua cada linha da tabela de `classificarErroCheckin`.
  - Em `sessoes-check-in.test.ts`:
    - uma sessão só é escolhida mesmo em outro dia;
    - duas sessões hoje, a das 15h já terminada e a das 19h não, escolhe a das 19h;
    - duas de hoje já terminadas escolhe a última;
    - nenhuma de hoje dá `null`;
    - **virada de dia:** sessão em `2026-12-07T02:30:00Z` conta como 06/12 em São Paulo, com `agora` em `2026-12-06T20:00:00Z`;
    - `formatarSessaoCurta("2026-12-06T22:00:00Z")` dá `"Sábado 06/12, 19h"`.
- [ ] **Passo 2:** rode `pnpm --filter @essencia/eventos-admin exec vitest run --environment node features/eventos/check-in`. Esperado: FALHA.
- [ ] **Passo 3:** implemente com `partesNoFuso` e `hora` de `@essencia/shared/eventos/datas`.
- [ ] **Passo 4:** rode o mesmo comando. Esperado: PASSA.
- [ ] **Passo 5:** commit `feat(eventos): cliente e sessões do check-in no painel`.

### Tarefa 9: Painel — câmera, detector e filtro de repetição

**Arquivos:**
- Adicionar dependências em `apps/eventos-admin`: `pnpm --filter @essencia/eventos-admin add barcode-detector@3.2.5 zxing-wasm@3.1.8`. `zxing-wasm` entra direto, na mesma versão que o `barcode-detector` fixa, para o teste achar o arquivo.
- Criar: `apps/eventos-admin/public/zxing/zxing_reader.wasm`, cópia de `apps/eventos-admin/node_modules/zxing-wasm/dist/reader/zxing_reader.wasm`. Confira o caminho com `ls` depois de instalar.
- Criar: `apps/eventos-admin/features/eventos/check-in/filtro-leitura.ts`
- Criar: `apps/eventos-admin/features/eventos/check-in/detector-qr.ts`
- Criar: `apps/eventos-admin/features/eventos/check-in/leitor-qr.tsx`
- Criar: `apps/eventos-admin/features/eventos/check-in/bipe.ts`
- Testes: `filtro-leitura.test.ts`, `leitor-qr.test.tsx` (jsdom), `zxing-wasm.test.ts` e `bipe.test.ts`, na mesma pasta

**Interfaces (produz):**

```ts
// filtro-leitura.ts
export const JANELA_REPETICAO_MS = 2000;
export function criarFiltroLeitura(janelaMs?: number): {
  aceitar(codigo: string, agora: number): boolean; // false se for o último código e ele foi visto há menos de janelaMs; toda leitura dele renova o "visto"
  marcar(codigo: string, agora: number): void;     // chamado ao fechar o cartão
};
// detector-qr.ts
export interface DetectorQr { detectar(video: HTMLVideoElement): Promise<string | null> }
export function criarDetectorQr(): Promise<DetectorQr>; // nativo se `BarcodeDetector` existir e aceitar "qr_code"; senão o ponyfill com prepareZXingModule({ overrides: { locateFile: (p, prefixo) => p.endsWith(".wasm") ? "/eventos-admin/zxing/zxing_reader.wasm" : prefixo + p } })
// leitor-qr.tsx
export function LeitorQr(props: { pausado: boolean; aoLer: (codigo: string) => void }): React.JSX.Element;
// bipe.ts
export function tocarBipe(tipo: "sucesso" | "erro"): void; // nunca lança; sem AudioContext não faz nada; vibra onde houver navigator.vibrate
```

Comportamento de `LeitorQr`:
- **Antes de ligar:** mostra o botão "Ligar câmera". Ao tocar, abre `getUserMedia({ video: { facingMode: "environment" } })`.
- **Leitura:** a cada 250 ms chama `detectar` enquanto `pausado` for falso.
- **Câmera negada** (`NotAllowedError`): "A câmera está bloqueada. Libere o acesso nas configurações do navegador e toque em Ligar câmera de novo. Enquanto isso, digite o número do ingresso."
- **Sem câmera** (`NotFoundError`): "Este aparelho não tem câmera disponível. Digite o número do ingresso."
- **Tela acesa:** pede `navigator.wakeLock?.request("screen")` ao ligar e solta ao desmontar.
- **Ao desmontar:** para as trilhas do vídeo.
- **Repetição:** o filtro fica na tela (Tarefa 11), não no leitor.

- [ ] **Passo 1: escrever os testes que falham:**
  - **`filtro-leitura`:**
    - um código novo é aceito;
    - depois de `marcar("A", 0)`, `aceitar("A", 1500)` dá falso, e `aceitar("A", 3400)` também (a leitura em 1500 renovou);
    - `aceitar("A", 5500)` dá verdadeiro (sumiu por mais de 2000);
    - `aceitar("B", 100)` dá verdadeiro.
  - **`leitor-qr`** (Foco de revisão 3), com `navigator.mediaDevices.getUserMedia` falso e `criarDetectorQr` mockado:
    - `NotAllowedError` mostra o texto de câmera bloqueada;
    - `NotFoundError` mostra o texto de sem câmera;
    - com detector que devolve `"evento:x"`, `aoLer` é chamado com `"evento:x"`;
    - com `pausado: true`, não é chamado (use timers falsos).
  - **`zxing-wasm`:** o SHA-256 de `public/zxing/zxing_reader.wasm` é igual ao de `node_modules/zxing-wasm/dist/reader/zxing_reader.wasm`, e a versão de `zxing-wasm` no `package.json` do app é igual à dependência declarada em `node_modules/barcode-detector/package.json`.
  - **`bipe`:** `tocarBipe("erro")` não lança sem `AudioContext`.
- [ ] **Passo 2:** rode `pnpm --filter @essencia/eventos-admin exec vitest run --environment node features/eventos/check-in`. Esperado: os testes novos FALHAM.
- [ ] **Passo 3:** instale as dependências, copie o `.wasm` e implemente os quatro módulos.
- [ ] **Passo 4:** rode o mesmo comando. Esperado: PASSA.
- [ ] **Passo 5:** lint e typecheck de `@essencia/eventos-admin`, depois o commit `feat(eventos): leitor de QR com câmera no painel`, incluindo `pnpm-lock.yaml`.

### Tarefa 10: Painel — cartão do ingresso

**Arquivos:**
- Criar: `apps/eventos-admin/features/eventos/check-in/cartao-check-in.tsx`
- Teste: `apps/eventos-admin/features/eventos/check-in/cartao-check-in.test.tsx` (jsdom)

**Interfaces (produz):**

```ts
export function CartaoCheckIn(props: {
  cartao: CartaoCheckin;
  enviando: boolean;
  erro: string | null;                       // "Sem conexão. Tente de novo." etc., mostrado dentro do cartão
  aoConfirmar: () => void;
  aoLiberarReentrada: (motivo: string) => void;
  aoFechar: () => void;
}): React.JSX.Element;
```

Títulos, cores e ações: exatamente a tabela "Cartão" da spec. O número do ingresso aparece com `formatarNumeroIngresso`. A raiz do cartão tem `data-situacao={cartao.situacao}`, para os testes e a tela.

- [ ] **Passo 1: escrever os testes que falham:**
  - para cada situação, o título e os botões da tabela da spec;
  - **`VALIDO`:** mostra nome, aluna, "Fila B · Lugar 12", tipo, `"K7Q4-82MX"` e o número do pedido;
  - **`JA_UTILIZADO`:** com `ultimaEntrada: { em: "2026-12-06T22:12:00Z", porNome: "Renata", tipo: "VALIDO" }`, mostra "Entrou às 19h12, registrado por Renata" (Foco de revisão 4). Com `tipo: "REENTRADA"`, mostra "Reentrada às 19h12, registrado por Renata". Sem `ultimaEntrada`, mostra só "Já utilizado";
  - **`OUTRA_SESSAO`:** mostra "Este ingresso é para Domingo 07/12, 16h";
  - **`NAO_ENCONTRADO`:** cada motivo mostra o seu texto;
  - **estorno parcial:** `estornoParcialCents: 4500` mostra "Este pedido teve estorno de R$ 45,00, confira com a administração";
  - **reentrada:** "Liberar reentrada" abre o campo "Motivo". "Confirmar reentrada" fica desabilitado com `" ab "` e, com `"saiu para o banheiro"`, chama `aoLiberarReentrada("saiu para o banheiro")`;
  - **envio** (Foco de revisão 2): com `enviando: true`, os botões "Confirmar entrada" e "Confirmar reentrada" ficam desabilitados, e clicar não chama nada;
  - **erro:** `erro` aparece dentro do cartão.
- [ ] **Passo 2:** rode `pnpm --filter @essencia/eventos-admin exec vitest run --environment node features/eventos/check-in/cartao-check-in.test.tsx`. Esperado: FALHA.
- [ ] **Passo 3:** implemente.
  - Botões com pelo menos 48 px de altura.
  - Cores Tailwind por situação: verde `emerald`, vermelho `red`, laranja `orange`, cinza `slate`, aviso `amber`.
  - Valor do estorno com `formatarValorIngresso`.
- [ ] **Passo 4:** rode o mesmo comando. Esperado: PASSA.
- [ ] **Passo 5:** commit `feat(eventos): cartão do ingresso no check-in`.

### Tarefa 11: Painel — tela de check-in

**Arquivos:**
- Criar: `apps/eventos-admin/features/eventos/check-in/seletor-sessao.tsx`
- Criar: `apps/eventos-admin/features/eventos/check-in/ultimas-entradas.tsx`
- Criar: `apps/eventos-admin/features/eventos/check-in/tela-check-in.tsx`
- Teste: `apps/eventos-admin/features/eventos/check-in/tela-check-in.test.tsx` (jsdom). Mocke `./api-check-in`, `./bipe` e `./leitor-qr`. O leitor falso expõe um botão "simular leitura" que chama `aoLer` com o código de um `data-codigo`.

**Interfaces (produz):**

```ts
export function SeletorSessao(props: { sessoes: SessaoCheckin[]; aoEscolher: (sessaoId: string) => void }): React.JSX.Element;
export function UltimasEntradas(props: { entradas: EntradaCheckinResumo[]; aoDesfazer: (entrada: EntradaCheckinResumo) => Promise<void> }): React.JSX.Element;
export function TelaCheckIn(props: { eventId: string }): React.JSX.Element;
```

Comportamento de `TelaCheckIn`:
- **Raiz:** `fixed inset-0 z-50 overflow-y-auto` com fundo próprio, e um link "Sair" para `/eventos/${eventId}` (Next `Link`; o `basePath` completa o endereço).
- **Ao montar:** carrega as sessões e aplica `escolherSessaoInicial(sessoes, new Date())`.
  - Sem sessão escolhida, mostra o `SeletorSessao`.
  - Lista vazia: "Nenhuma sessão disponível para check-in." e o "Sair".
- **Topo:** `formatarSessaoCurta` e "Entraram X de Y", com o link "trocar", que volta ao seletor.
- **Leitura e busca:** QR lido (aceito pelo filtro) ou número enviado chama `consultarIngresso`. O número passa antes por `normalizarNumeroIngresso`; se der `null`, mostra "Número inválido: são 8 letras e números" e não chama a API.
- **Com o cartão aberto:** `LeitorQr` recebe `pausado`. Situação diferente de `VALIDO` toca `tocarBipe("erro")`.
- **Confirmar ou reentrada com sucesso:**
  1. `tocarBipe("sucesso")`;
  2. "Entrada registrada" por 1500 ms;
  3. atualiza a contagem pela resposta;
  4. recarrega `listarMinhasEntradas`;
  5. fecha o cartão e chama `filtro.marcar(codigoDoCartao, Date.now())` quando o cartão veio do QR.
- **Ao fechar o cartão sem confirmar:** também chama `filtro.marcar`.
- **Erros, por `classificarErroCheckin`:**
  - `CONFLITO`: troca o cartão e toca o bipe de erro;
  - `SESSAO_INDISPONIVEL`: volta ao seletor e recarrega as sessões;
  - `LOGIN`: `window.location.reload()`;
  - `SEM_ACESSO`: "Você não tem acesso ao check-in deste evento.";
  - `MENSAGEM`: o texto dentro do cartão aberto, ou acima do campo de número.
- **Desfazer:** `UltimasEntradas` mostra, por linha, hora (`hora`), número formatado, nome, fila e lugar, com o selo "reentrada" quando for o caso. "Desfazer" vira a pergunta "Desfazer a entrada de {nome}, {fila}{lugar}?" com os botões "Sim, desfazer" e "Não". Depois de desfazer, recarrega a lista e a contagem. `CHECKIN_TEM_REENTRADA` aparece como aviso na linha.

- [ ] **Passo 1: escrever os testes que falham:**
  - **sessão:** com uma sessão, abre direto nela e mostra "Entraram 1 de 3". Com duas sessões em outro dia, mostra o seletor, e escolher uma mostra o topo dela;
  - **leitura:** "simular leitura" chama `consultarIngresso(eventId, { sessaoId, qr })` e mostra o cartão `VALIDO`;
  - **confirmar:** chama `confirmarEntrada` uma vez, mostra "Entrada registrada", passa o contador para "Entraram 2 de 3" e chama `tocarBipe("sucesso")`;
  - **toque duplo** (Foco de revisão 2): com `confirmarEntrada` pendente, dois cliques em "Confirmar entrada" geram uma chamada só;
  - **QR parado** (Foco de revisão 1): depois de confirmar, "simular leitura" com o mesmo código em seguida não chama `consultarIngresso` de novo. Com outro código, chama;
  - **conflito:** `confirmarEntrada` rejeitando com `ErroApiMapa` `CHECKIN_SITUACAO_MUDOU` troca o cartão para "Já utilizado" e chama `tocarBipe("erro")`;
  - **rede:** erro de rede mostra "Sem conexão. Tente de novo." dentro do cartão, que continua aberto;
  - **número:** `"k7q4-82mx"` chama `consultarIngresso` com `numero: "K7Q482MX"`; `"abc"` mostra "Número inválido: são 8 letras e números" sem chamar a API;
  - **desfazer:** pede confirmação, chama `desfazerEntrada` com o id da linha e recarrega a lista.
- [ ] **Passo 2:** rode `pnpm --filter @essencia/eventos-admin exec vitest run --environment node features/eventos/check-in/tela-check-in.test.tsx`. Esperado: FALHA.
- [ ] **Passo 3:** implemente os três componentes. O campo de número usa `inputMode="text"`, `autoCapitalize="characters"`, `autoCorrect="off"` e `spellCheck={false}`.
- [ ] **Passo 4:** rode `pnpm --filter @essencia/eventos-admin exec vitest run --environment node features/eventos/check-in`. Esperado: PASSA.
- [ ] **Passo 5:** lint e typecheck de `@essencia/eventos-admin`, depois o commit `feat(eventos): tela de check-in no painel`.

### Tarefa 12: Rota em tela cheia e item no menu

**Arquivos:**
- Criar: `apps/eventos-admin/app/check-in/[id]/page.tsx`, que só repassa o `id`, como `app/eventos/[id]/pedidos/page.tsx`, e renderiza `<TelaCheckIn eventId={id} />`
- Apagar: `apps/eventos-admin/app/eventos/[id]/check-in/page.tsx`
- Alterar: `apps/eventos-admin/features/eventos/workspace-shell.tsx`: depois de "Relatórios", `items.push({ key: "check-in", label: "Check-in", href: \`/check-in/${eventId}\`, state: "NAO_INICIADO", semEstado: true })`
- Teste: `apps/eventos-admin/features/eventos/workspace-shell.test.tsx`

- [ ] **Passo 1: escrever o teste que falha.** Siga o modelo do teste do item Relatórios: "mostra Check-in logo depois de Relatórios, sem rótulo de estado, apontando para /check-in/evt-1". Confira o `href` no HTML com `expect(html).toContain('href="/check-in/evt-1"')`. No teste de renderização, o `basePath` não entra no `href`; ajuste se o HTML trouxer `/eventos-admin`.
- [ ] **Passo 2:** rode `pnpm --filter @essencia/eventos-admin exec vitest run --environment node features/eventos/workspace-shell.test.tsx`. Esperado: FALHA.
- [ ] **Passo 3:** crie a rota, apague o rascunho e acrescente o item ao menu.
- [ ] **Passo 4:** rode `pnpm --filter @essencia/eventos-admin test`. Esperado: PASSA, sem teste antigo apontando para o rascunho apagado.
- [ ] **Passo 5:** commit `feat(eventos): rota de check-in em tela cheia e item no menu`.

### Tarefa 13: Verificação final

**Arquivos:**
- Alterar: `docs/superpowers/specs/2026-12-05-eventos-check-in-design.md`, linha `**Status:**`, para "implementado em AAAA-MM-DD na branch `feat/eventos-check-in`", com a data real.

- [ ] **Passo 1:** rode `pnpm turbo lint && pnpm turbo typecheck --concurrency=1`. Esperado: sem erros.
- [ ] **Passo 2:** rode os testes unitários:

  ```bash
  pnpm --filter @essencia/db test
  pnpm --filter @essencia/shared test
  pnpm --filter @essencia/eventos-admin test
  pnpm --filter @essencia/api exec jest --config jest.eventos.config.js --maxWorkers=2
  ```

  Esperado: tudo PASSA.
- [ ] **Passo 3:** rode `./scripts/testar-concorrencia-eventos.sh`. Esperado: todas as integrações PASSAM.
- [ ] **Passo 4:** rode `pnpm turbo build --filter=@essencia/eventos-admin` e confira que `zxing/zxing_reader.wasm` está na saída de `public`.
- [ ] **Passo 5:** liste para o Renato o roteiro de teste manual da spec: Android/Chrome e iPhone/Safari, voucher em PDF e na tela de outro celular, pouca luz, câmera negada, duas confirmações simultâneas. Ele precisa ser feito antes do deploy, com `./scripts/deploy.sh --migrar`. O deploy não faz parte deste plano.
- [ ] **Passo 6:** atualize o status da spec e faça o commit `docs(eventos): marca spec do check-in como implementada`.
