# Relatórios de vendas e financeiro do evento — Plano de implementação

> **Para agentes:** SUB-SKILL OBRIGATÓRIA: use superpowers:subagent-driven-development (recomendado) ou superpowers:executing-plans para implementar este plano tarefa por tarefa. Os passos usam checkbox (`- [ ]`) para acompanhamento.

**Objetivo:** a aba "Relatórios" do evento mostra o relatório de vendas e o financeiro, com PDF para baixar ou compartilhar, e o portal passa a gravar a taxa e o estorno de cada pagamento de evento vindos do Stripe.

**Arquitetura:** uma migration acrescenta as colunas de taxa e estorno em `evento_pagamentos`. Uma tarefa agendada (`EventosTaxasStripeJob`) preenche essas colunas a cada 5 minutos, e o webhook `charge.refunded` grava o total estornado. Os relatórios saem de `EventosRelatoriosService`: poucas consultas, cujo resultado vai para duas funções puras (`montarRelatorioVendas` e `montarRelatorioFinanceiro`). No painel, funções puras transformam cada relatório numa `VisaoRelatorio` (cartões, avisos e tabelas em texto pronto), que uma aba genérica e um documento PDF genérico desenham da mesma forma.

**Stack:** NestJS 10 + Drizzle + `@nestjs/schedule` (API, jest com banco falso sobre `test/db-jest-shim.ts` e integração com Postgres descartável), Stripe SDK (`apiVersion: "2025-12-15.clover"`), Next.js 15 + React 19 (painel, vitest + Testing Library), `@react-pdf/renderer` `^4.3.1`.

**Spec:** `docs/superpowers/specs/2026-12-03-eventos-relatorios-design.md`

## Restrições globais

- Código de domínio, comentários, mensagens e commits em português do Brasil. Commits terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Trabalhe num worktree, na branch `feat/eventos-relatorios`, que já existe e tem o spec e este plano. Não troque a branch de `/var/www/essencia`, que é a origem do deploy de produção.
- **Pedido pago:** `origin = "VENDA"` e `status` em `["CONFIRMADO", "USADO", "NO_SHOW"]`.
- **Ingresso válido:** `status` em `["EMITIDO", "USADO"]`.
- **Cortesia:** ingresso válido de pedido com `origin = "CORTESIA"`.
- Dinheiro sempre em centavos inteiros. Na tela e no PDF, use `formatarValorIngresso` (`@essencia/shared/eventos/ingresso`). Datas no fuso `America/Sao_Paulo`, com `partesNoFuso` (`@essencia/shared/eventos/datas`).
- `confirmarCheckout` continua sem nenhuma chamada ao Stripe.
- Rotas novas: `@UseGuards(AuthGuard, RolesGuard)`, `@ExactRoles()`, `@Roles(...EVENTOS_ADMIN_ROLES)`, como em `EventosPedidosAdminController`. A escola vem sempre da sessão (`assertSchoolScope`).
- O painel chama só `/eventos-admin/api/eventos/admin/${eventId}/relatorios/...`. O proxy `app/api/eventos/admin/[[...path]]/route.ts` já repassa qualquer caminho.
- O texto que vai para o PDF usa só caracteres do WinAnsi (fonte Helvetica padrão). Para subtrair, use "(-)" com hífen comum, nunca "−" (U+2212). O travessão "—" é permitido.
- A API lê `@essencia/shared` e `@essencia/db` pelo `dist`. Depois de mudar tipos ou schema, rode `pnpm --filter @essencia/shared --filter @essencia/db build` antes do jest e do typecheck da API.
- Antes de cada commit, rode lint e typecheck só dos pacotes tocados (`pnpm turbo lint typecheck --filter=<pacote> --concurrency=1`). Nunca rode typecheck ao mesmo tempo que o jest da API, por falta de memória no servidor.
- Deploy fora deste plano. Quando o Renato autorizar, o deploy é `./scripts/deploy.sh --migrar`.

## Comandos de teste

| Pacote | Comando (a partir da raiz do worktree) |
|--------|----------------------------------------|
| db | `pnpm --filter @essencia/db test` |
| API | `cd services/api && NODE_OPTIONS=--experimental-vm-modules npx jest <caminho do spec>` |
| Integração (Postgres descartável) | `./scripts/testar-concorrencia-eventos.sh` |
| painel | `pnpm --filter @essencia/eventos-admin test -- <caminho relativo ao app>` |

Testes do painel que usam DOM começam com `// @vitest-environment jsdom`, como `painel-pedidos.test.tsx`.

## Foco da revisão

Entradas que a spec implica, mas que nenhum teste óbvio cobriria. Cada linha tem um teste na tarefa dona do código.

1. **Sessão sem inventário** (rascunho sem mapa, 0 lugares à venda): ocupação 0, sem `NaN` nem `Infinity`, na sessão e no resumo. Teste na Tarefa 5.
2. **Webhook de estorno chegando antes da tarefa**, que depois lê no Stripe um valor menor ou desatualizado: o valor gravado não diminui. Teste na Tarefa 7.
3. **Sessão perto da meia-noite em UTC** (`2026-12-08T02:30Z`): aparece como "07/12/2026 às 23:30". O nome do arquivo usa a data de São Paulo. Teste na Tarefa 8.
4. **Título do evento com acentos, barra, emoji ou só símbolos**: o nome do arquivo sai limpo (`espetaculo-de-natal`, ou `evento` quando não sobra nada) e o PDF é gerado mesmo com o emoji no título. Testes nas Tarefas 8 e 9.
5. **Clique repetido em "Baixar PDF" ou "Compartilhar"** enquanto o PDF é gerado: uma geração só. Teste na Tarefa 10.

---

### Tarefa 1: Migration e schema de `evento_pagamentos`

**Arquivos:**
- Modificar: `packages/db/src/schema/eventos.ts` (tabela `eventoPagamentos`)
- Criar: `packages/db/drizzle/0062_eventos_taxas_stripe.sql`
- Modificar: `packages/db/drizzle/meta/_journal.json`
- Teste: `packages/db/src/schema/eventos.test.ts`

**Interfaces:**
- Produz: em `eventoPagamentos`, as colunas `stripeChargeId` (`varchar(255)`), `taxaStripeCents` (`integer`), `liquidoStripeCents` (`integer`), `estornadoCents` (`integer`, `notNull`, `default(0)`), `taxaSincronizadaEm`, `taxaTentativaEm` (`timestamp` com fuso) e `taxaErro` (`text`). Nomes SQL em snake_case, como na tabela "Modelo de dados" da spec. Também produz a constraint `evento_pagamentos_taxas_nao_negativas` e o índice parcial `idx_evento_pagamentos_taxa_pendente`.

- [ ] **Passo 1: escrever o teste, que deve falhar**

Acrescente `eventoPagamentos` aos imports do teste e escreva:

```typescript
test("pagamentos guardam taxa, líquido e estorno do Stripe", () => {
  for (const coluna of ["stripeChargeId", "taxaStripeCents", "liquidoStripeCents", "taxaSincronizadaEm", "taxaTentativaEm", "taxaErro"] as const) {
    assert.ok(coluna in eventoPagamentos);
    assert.equal(eventoPagamentos[coluna].notNull, false);
  }
  assert.equal(eventoPagamentos.estornadoCents.notNull, true);
  assert.equal(eventoPagamentos.estornadoCents.default, 0);
  const config = getTableConfig(eventoPagamentos);
  assert.ok(config.checks.some((c) => c.name === "evento_pagamentos_taxas_nao_negativas"));
  assert.ok(config.indexes.some((i) => i.config.name === "idx_evento_pagamentos_taxa_pendente"));
  const migracao = readFileSync(join(__dirname, "../../drizzle/0062_eventos_taxas_stripe.sql"), "utf8");
  assert.match(migracao, /ADD COLUMN "estornado_cents" integer DEFAULT 0 NOT NULL/);
  assert.match(migracao, /CREATE INDEX "idx_evento_pagamentos_taxa_pendente"[\s\S]*WHERE "status" = 'APROVADO' AND "taxa_sincronizada_em" IS NULL/);
  assert.doesNotMatch(migracao, /DROP|DELETE|UPDATE/i);
  const journal = JSON.parse(readFileSync(join(__dirname, "../../drizzle/meta/_journal.json"), "utf8"));
  assert.ok(journal.entries.some((entry: { tag: string }) => entry.tag === "0062_eventos_taxas_stripe"));
});
```

- [ ] **Passo 2: rodar e ver falhar**

Run: `pnpm --filter @essencia/db test`
Expected: FAIL em "pagamentos guardam taxa, líquido e estorno do Stripe".

- [ ] **Passo 3: implementar**

- **Schema:** acrescente as colunas em `eventoPagamentos`, a `check` (taxa e líquido nulos ou `>= 0`; `estornado_cents >= 0`) e o índice com `.on(table.processedAt).where(sql\`...\`)`.
- **Migration:** escreva à mão, um `ALTER TABLE "evento_pagamentos"` por coluna, separados por `--> statement-breakpoint`, como em `0060_eventos_preparacao_checkout.sql`. O nome do arquivo precisa conter "evento" para o banco de integração aplicá-lo.
- **Journal:** acrescente `{ "idx": 62, "version": "7", "when": 1794978000000, "tag": "0062_eventos_taxas_stripe", "breakpoints": true }`.

- [ ] **Passo 4: rodar e ver passar; compilar o pacote**

Run: `pnpm --filter @essencia/db test && pnpm --filter @essencia/db build`
Expected: todos os testes PASS e o build sem erro.

- [ ] **Passo 5: commit** — `feat(eventos): colunas de taxa e estorno do Stripe nos pagamentos`

---

### Tarefa 2: Busca da taxa no Stripe (`PaymentsService.obterFinanceiroCobranca`)

**Arquivos:**
- Modificar: `services/api/src/modules/payments/payments.service.ts`
- Teste: `services/api/src/modules/payments/payments.service.spec.ts`

**Interfaces:**
- Produz:

```typescript
export interface FinanceiroCobrancaStripe {
  paymentIntentId: string; chargeId: string; taxaCents: number; liquidoCents: number; estornadoCents: number; moeda: string;
}
async obterFinanceiroCobranca(ref: { paymentIntentId: string | null; checkoutSessionId: string | null }): Promise<FinanceiroCobrancaStripe | null>
```

- [ ] **Passo 1: escrever os testes, que devem falhar**

Novo `describe("PaymentsService.obterFinanceiroCobranca")`, com o Stripe falso no padrão do arquivo (`(service as any).stripe = { paymentIntents: { retrieve }, checkout: { sessions: { retrieve: sessao } } }`):

```typescript
const cobranca = { id: "ch_1", amount_refunded: 500, balance_transaction: { fee: 249, net: 4251, currency: "brl" } };

it("lê taxa, líquido e estorno do PaymentIntent expandido", async () => {
  retrieve.mockResolvedValue({ id: "pi_1", latest_charge: cobranca });
  await expect(service.obterFinanceiroCobranca({ paymentIntentId: "pi_1", checkoutSessionId: "cs_1" })).resolves.toEqual({ paymentIntentId: "pi_1", chargeId: "ch_1", taxaCents: 249, liquidoCents: 4251, estornadoCents: 500, moeda: "brl" });
  expect(retrieve).toHaveBeenCalledWith("pi_1", { expand: ["latest_charge.balance_transaction"] });
  expect(sessao).not.toHaveBeenCalled();
});

it("usa a checkout session quando falta o PaymentIntent", async () => {
  sessao.mockResolvedValue({ payment_intent: { id: "pi_2", latest_charge: cobranca } });
  await expect(service.obterFinanceiroCobranca({ paymentIntentId: null, checkoutSessionId: "cs_2" })).resolves.toMatchObject({ paymentIntentId: "pi_2", taxaCents: 249 });
  expect(sessao).toHaveBeenCalledWith("cs_2", { expand: ["payment_intent.latest_charge.balance_transaction"] });
});

it.each([
  ["sem cobrança", { id: "pi_1", latest_charge: null }],
  ["cobrança não expandida", { id: "pi_1", latest_charge: "ch_1" }],
  ["sem balance transaction", { id: "pi_1", latest_charge: { ...cobranca, balance_transaction: null } }],
  ["balance transaction não expandido", { id: "pi_1", latest_charge: { ...cobranca, balance_transaction: "txn_1" } }],
])("devolve null quando a taxa ainda não existe: %s", async (_caso, intent) => {
  retrieve.mockResolvedValue(intent);
  await expect(service.obterFinanceiroCobranca({ paymentIntentId: "pi_1", checkoutSessionId: null })).resolves.toBeNull();
});

it("devolve null sem chamar o Stripe quando não há referência", async () => {
  await expect(service.obterFinanceiroCobranca({ paymentIntentId: null, checkoutSessionId: null })).resolves.toBeNull();
  expect(retrieve).not.toHaveBeenCalled(); expect(sessao).not.toHaveBeenCalled();
});
```

Inclua também "devolve null quando a session não tem PaymentIntent" (`payment_intent: null`) e "propaga erros do Stripe" (`rejects.toBe(erro)`).

- [ ] **Passo 2: rodar e ver falhar** — `cd services/api && NODE_OPTIONS=--experimental-vm-modules npx jest src/modules/payments/payments.service.spec.ts` → FAIL, porque `obterFinanceiroCobranca` não existe.

- [ ] **Passo 3: implementar `obterFinanceiroCobranca` em `payments.service.ts`**

Exporte a interface do próprio arquivo. Um objeto não expandido chega como `string` e deve ser tratado como ausente. Não capture erros do Stripe aqui.

- [ ] **Passo 4: rodar e ver passar** — o mesmo comando → PASS.

- [ ] **Passo 5: commit** — `feat(payments): ler taxa, líquido e estorno de uma cobrança do Stripe`

---

### Tarefa 3: Estorno gravado pelo webhook

**Arquivos:**
- Modificar: `services/api/src/modules/eventos/eventos-pagamentos.service.ts`
- Modificar: `services/api/src/modules/payments/payments-webhook.controller.ts` (`handleChargeRefunded`)
- Teste: `services/api/src/modules/eventos/eventos-pagamentos.service.spec.ts`
- Teste: `services/api/src/modules/payments/payments-webhook.controller.spec.ts`

**Interfaces:**
- Consome: coluna `estornadoCents` (Tarefa 1).
- Produz: `async registrarEstorno(paymentIntentId: string, estornadoCents: number): Promise<boolean>` em `EventosPagamentosService`.

- [ ] **Passo 1: escrever os testes, que devem falhar**

Em `eventos-pagamentos.service.spec.ts`, novo `describe("registrarEstorno")`. Use um banco falso mínimo que guarda o `set` e o `where` do `update` e devolve `rows` em `.returning()`:

```typescript
it("grava o total estornado sem deixar o valor diminuir", async () => {
  const { service, chamadas } = criar([{ id: "pag-1" }]);
  await expect(service.registrarEstorno("pi_1", 1000)).resolves.toBe(true);
  expect(chamadas.where).toEqual(eq(eventoPagamentos.stripePaymentIntentId, "pi_1"));
  expect(chamadas.set.estornadoCents.name).toBe("sql");
  expect(JSON.stringify(chamadas.set.estornadoCents.args)).toContain("GREATEST");
  expect(chamadas.set.estornadoCents.args).toContain(1000);
});

it("devolve false quando o pagamento não é de evento", async () => {
  const { service } = criar([]);
  await expect(service.registrarEstorno("pi_loja", 1000)).resolves.toBe(false);
});
```

Em `payments-webhook.controller.spec.ts`:
- **Mocks existentes:** no teste "reverte cupom de pedido de Evento em charge.refunded sem tocar na loja", acrescente `registrarEstorno: jest.fn().mockResolvedValue(true)` ao mock e confira `expect(eventosPagamentos.registrarEstorno).toHaveBeenCalledWith("pi_evento", 1000)` e `expect(eventosPagamentos.registrarEstorno.mock.invocationCallOrder[0]).toBeLessThan(eventosPagamentos.reverterUsoPorPagamento.mock.invocationCallOrder[0])`.
- **Pagamento da loja:** no teste em que `reverterUsoPorPagamento` devolve `false`, acrescente `registrarEstorno: jest.fn().mockResolvedValue(false)` e confira que `reconcileStripeRefund` continua sendo chamado.
- **Mocks antigos sem o método:** os testes que montam `eventosPagamentos` sem `registrarEstorno` devem continuar passando.

- [ ] **Passo 2: rodar e ver falhar** — `npx jest src/modules/eventos/eventos-pagamentos.service.spec.ts src/modules/payments/payments-webhook.controller.spec.ts` (com o `NODE_OPTIONS` da tabela) → FAIL.

- [ ] **Passo 3: implementar**

- **`registrarEstorno`:** faz `update(eventoPagamentos).set({ estornadoCents: sql\`GREATEST(${eventoPagamentos.estornadoCents}, ${estornadoCents})\`, updatedAt: new Date() }).where(eq(eventoPagamentos.stripePaymentIntentId, paymentIntentId)).returning({ id: eventoPagamentos.id })` e devolve `true` quando alguma linha mudou. Acrescente `sql` aos imports de `@essencia/db`.
- **`handleChargeRefunded`:** com `paymentIntentId`, chama `await this.eventosPagamentosService?.registrarEstorno?.(paymentIntentId, charge.amount_refunded)` antes de `reverterUsoPorPagamento`. O resto do fluxo não muda.

- [ ] **Passo 4: rodar e ver passar** — o mesmo comando → PASS.

- [ ] **Passo 5: commit** — `feat(eventos): gravar o total estornado no pagamento ao receber charge.refunded`

---

### Tarefa 4: Tarefa que traz as taxas do Stripe

**Arquivos:**
- Criar: `services/api/src/modules/eventos/eventos-taxas-stripe.service.ts` e `.spec.ts`
- Criar: `services/api/src/modules/eventos/jobs/eventos-taxas-stripe.job.ts` e `.spec.ts`
- Modificar: `services/api/src/modules/eventos/eventos.module.ts` (providers)

**Interfaces:**
- Consome: `FinanceiroCobrancaStripe` e `obterFinanceiroCobranca` (Tarefa 2); colunas da Tarefa 1.
- Produz:

```typescript
export const LIMITE_TAXAS_POR_RODADA = 100;
export const ESPERA_APOS_ERRO_MS = 60 * 60 * 1000;
export interface PagamentoSemTaxa { id: string; stripePaymentIntentId: string | null; stripeCheckoutSessionId: string | null }
export interface ResumoSincronizacaoTaxas { gravados: number; adiados: number; erros: number }

@Injectable() export class EventosTaxasStripeService {
  constructor(database: DatabaseService, @Inject(forwardRef(() => PaymentsService)) payments: PaymentsService)
  buscarPendentes(agora: Date, limite = LIMITE_TAXAS_POR_RODADA): Promise<PagamentoSemTaxa[]>
  gravarTaxa(pagamentoId: string, financeiro: FinanceiroCobrancaStripe, agora: Date): Promise<void>
  gravarFalha(pagamentoId: string, motivo: string, agora: Date): Promise<void>
  sincronizar(agora?: Date): Promise<ResumoSincronizacaoTaxas>
}

@Injectable() export class EventosTaxasStripeJob {
  constructor(taxas: EventosTaxasStripeService)
  @Cron("*/5 * * * *") sincronizarTaxas(agora?: Date): Promise<ResumoSincronizacaoTaxas | null>
}
```

- [ ] **Passo 1: escrever os testes do serviço, que devem falhar**

Os testes de `sincronizar` usam `jest.spyOn(service, "buscarPendentes" | "gravarTaxa" | "gravarFalha")` e um `payments` falso. Com `agora = new Date("2026-12-03T15:00:00Z")` e `financeiro = { paymentIntentId: "pi_1", chargeId: "ch_1", taxaCents: 249, liquidoCents: 4251, estornadoCents: 0, moeda: "brl" }`:

- `"grava a taxa de cada pagamento"`: dois pendentes → `gravarTaxa` chamado com `("pag-1", financeiro, agora)` e `("pag-2", …)`; o resultado é `{ gravados: 2, adiados: 0, erros: 0 }`.
- `"passa as duas referências ao Stripe"`: `obterFinanceiroCobranca` chamado com `{ paymentIntentId: null, checkoutSessionId: "cs_1" }`.
- `"deixa para a próxima rodada quando o Stripe ainda não tem a taxa"`: o Stripe devolve `null` → nem `gravarTaxa` nem `gravarFalha` são chamados; o resultado é `{ gravados: 0, adiados: 1, erros: 0 }`.
- `"grava erro quando a moeda não é real"`: com `moeda: "usd"` → `gravarFalha("pag-1", "Moeda inesperada: usd", agora)` e `erros: 1`.
- `"um erro do Stripe não impede os pagamentos seguintes"`: o primeiro rejeita com `new Error("Stripe fora do ar")` → `gravarFalha("pag-1", "Stripe fora do ar", agora)`; o segundo é gravado; o resultado é `{ gravados: 1, adiados: 0, erros: 1 }`.

Os métodos de banco usam um `db` falso que guarda o encadeamento (`select/from/where/orderBy/limit` e `update/set/where`):

- `"busca no máximo 100 pendentes, os mais novos primeiro"`: `limit(100)`, `orderBy(desc(eventoPagamentos.processedAt))`. O `where` contém `lt(eventoPagamentos.taxaTentativaEm, new Date("2026-12-03T14:00:00Z"))`. Procure o nó com `JSON.stringify`.
- `"gravarTaxa grava os valores e limpa o erro"`: o `set` tem `stripeChargeId: "ch_1"`, `taxaStripeCents: 249`, `liquidoStripeCents: 4251`, `taxaSincronizadaEm: agora`, `taxaTentativaEm: null` e `taxaErro: null`. `estornadoCents` é `sql` com `GREATEST`, e `stripePaymentIntentId` é `sql` com `COALESCE`.
- `"gravarFalha guarda a tentativa e corta o motivo em 500 caracteres"`.
- **Injeção de dependências:** `Test.createTestingModule({ providers: [EventosTaxasStripeService, EventosTaxasStripeJob, { provide: DatabaseService, useValue: { db: {} } }, { provide: PaymentsService, useValue: {} }] }).compile()` resolve os dois providers.

- [ ] **Passo 2: escrever os testes da tarefa agendada, que devem falhar**

- `"devolve o resumo da rodada"`.
- `"não executa duas rodadas ao mesmo tempo"`: a primeira chamada fica pendente numa promessa controlada; a segunda devolve `null`; `sincronizar` é chamado uma vez.
- `"libera a próxima rodada depois de um erro"`: o serviço rejeita uma vez → devolve `null`, registra no `Logger.error` e a chamada seguinte executa.

- [ ] **Passo 3: rodar e ver falhar** — `npx jest src/modules/eventos/eventos-taxas-stripe.service.spec.ts src/modules/eventos/jobs/eventos-taxas-stripe.job.spec.ts` → FAIL.

- [ ] **Passo 4: implementar o serviço e a tarefa; registrar os dois em `EventosModule.providers`**

- **`buscarPendentes`:** filtra `status = "APROVADO"` E `taxaSincronizadaEm` nulo E (`stripePaymentIntentId` ou `stripeCheckoutSessionId` preenchido) E (`taxaTentativaEm` nulo ou anterior a `agora - ESPERA_APOS_ERRO_MS`).
- **`sincronizar`:** percorre os pagamentos em sequência, sem paralelismo, para não pressionar o Stripe.
- **Log da tarefa:** `Taxas do Stripe: N gravadas, N adiadas, N com erro`, só quando a soma for maior que zero.

- [ ] **Passo 5: rodar e ver passar** — o mesmo comando → PASS.

- [ ] **Passo 6: commit** — `feat(eventos): tarefa que traz a taxa e o estorno do Stripe a cada 5 minutos`

---

### Tarefa 5: Tipos dos relatórios e funções de cálculo

**Arquivos:**
- Modificar: `packages/shared/src/types/eventos.ts`
- Criar: `services/api/src/modules/eventos/relatorios-evento.ts` e `relatorios-evento.spec.ts`

**Interfaces:**
- Produz, em `@essencia/shared/types`: `CabecalhoRelatorioEvento`, `RelatorioVendasEvento`, `FormaPagamentoRelatorio`, `ValoresFinanceirosRelatorio` e `RelatorioFinanceiroEvento`, **exatamente** como na seção "API dos relatórios" da spec.
- Produz, em `relatorios-evento.ts`:

```typescript
export const STATUS_PEDIDO_PAGO = ["CONFIRMADO", "USADO", "NO_SHOW"] as const;
export const STATUS_INGRESSO_VALIDO = ["EMITIDO", "USADO"] as const;
export interface DadosRelatorioEvento {
  evento: { id: string; titulo: string };
  sessoes: Array<{ id: string; startsAt: Date }>;
  inventario: Array<{ sessionId: string; status: string; quantidade: number }>;
  pedidos: Array<{ id: string; orderNumber: string; sessionId: string; origin: string; status: string; totalCents: number; offerDiscountCents: number; couponDiscountCents: number; appliedCouponId: string | null }>;
  itens: Array<{ orderId: string; ticketTypeId: string; totalPriceCents: number }>;
  ingressos: Array<{ orderId: string; ticketTypeId: string; status: string }>;
  /** Só pagamentos APROVADO. */
  pagamentos: Array<{ orderId: string; method: string; taxaStripeCents: number | null; estornadoCents: number; taxaSincronizadaEm: Date | null }>;
  tiposIngresso: Array<{ id: string; nome: string; lugaresPorPacote: number }>;
  cupons: Array<{ id: string; codigo: string; nome: string | null }>;
}
export function montarRelatorioVendas(dados: DadosRelatorioEvento, geradoEm: Date): RelatorioVendasEvento
export function montarRelatorioFinanceiro(dados: DadosRelatorioEvento, geradoEm: Date): RelatorioFinanceiroEvento
```

- [ ] **Passo 1: escrever os testes com o cenário-padrão, que devem falhar**

Crie no spec uma função `cenario(): DadosRelatorioEvento` com:

- **Ids:** evento `{ id: "ev-1", titulo: "Espetáculo de Natal" }`; sessões `"S1"` e `"S2"`; tipos `"inteira"`, `"combo"` e `"cortesia"`; cupom `"C1"`. Cada pedido usa o próprio nome como `id` e como `orderNumber` (`"P1"` … `"P6"`).
- **Sessões:** S1 `2026-12-07T22:00:00Z` e S2 `2026-12-08T22:00:00Z`, passadas fora de ordem (S2 primeiro).
- **Inventário:**
  - S1: `VENDIDO` 4, `BLOQUEADO` 1, `RESERVADO` 1, `DISPONIVEL` 1;
  - S2: `VENDIDO` 2, `DISPONIVEL` 3, `LIBERADO` 1.
- **Tipos:** "Inteira" (1 lugar), "Combo 2" (2 lugares), "Cortesia" (1 lugar).
- **Cupom:** `C1` "AMIGO10", nome `null`.
- **Pedidos:**

| Pedido | Sessão | Origem e status | Valores | Itens | Ingressos | Pagamento |
|--------|--------|-----------------|---------|-------|-----------|-----------|
| P1 | S1 | VENDA CONFIRMADO | total 4500 | Inteira 4500 | EMITIDO | card, taxa 249, sincronizado |
| P2 | S1 | VENDA USADO | total 7200, cupom C1 de 800 | Combo 2 3600 + 3600 | USADO e EMITIDO | pix, taxa `null`, não sincronizado |
| P3 | S2 | VENDA CONFIRMADO | total 0, cupom C1 de 4500 | Inteira 0 | EMITIDO | sem pagamento |
| P4 | S2 | CORTESIA CONFIRMADO | total 0 | Cortesia 0 | EMITIDO | — |
| P5 | S2 | VENDA EXPIRADO | total 4500 | Inteira 4500 | nenhum | — |
| P6 | S1 | VENDA CONFIRMADO | total 4500, `offerDiscountCents` 500 | Inteira 4500 | REEMITIDO e EMITIDO | card, taxa 230, estornado 4500, sincronizado |

```typescript
it("monta o relatório de vendas do cenário", () => {
  const r = montarRelatorioVendas(cenario(), new Date("2026-12-03T15:00:00Z"));
  expect(r).toMatchObject({ eventId: "ev-1", titulo: "Espetáculo de Natal", geradoEm: "2026-12-03T15:00:00.000Z" });
  expect(r.resumo).toEqual({ pedidosPagos: 4, ingressosVendidos: 5, cortesias: 1, lugaresAVenda: 12, lugaresLivres: 5, ocupacao: 0.5 });
  expect(r.sessoes.map((s) => s.sessionId)).toEqual(["S1", "S2"]);
  expect(r.sessoes[0]).toMatchObject({ startsAt: "2026-12-07T22:00:00.000Z", lugaresAVenda: 6, vendidos: 4, cortesias: 0, bloqueados: 1, emReserva: 1, livres: 1 });
  expect(r.sessoes[0].ocupacao).toBeCloseTo(4 / 6);
  expect(r.sessoes[1]).toMatchObject({ lugaresAVenda: 6, vendidos: 1, cortesias: 1, bloqueados: 0, emReserva: 0, livres: 4 });
  expect(r.tiposIngresso).toEqual([
    { ticketTypeId: "combo", nome: "Combo 2", lugaresPorPacote: 2, ingressos: 2, pacotes: 1, valorPagoCents: 7200 },
    { ticketTypeId: "inteira", nome: "Inteira", lugaresPorPacote: 1, ingressos: 3, pacotes: null, valorPagoCents: 9000 },
  ]);
  expect(r.cupons).toEqual([{ cupomId: "C1", codigo: "AMIGO10", nome: null, pedidos: 2, ingressos: 3, descontoCents: 5300 }]);
  expect(r.descontoQuantidadeAntigo).toEqual({ pedidos: 1, descontoCents: 500 });
});

it("monta o relatório financeiro do cenário", () => {
  const r = montarRelatorioFinanceiro(cenario(), new Date("2026-12-03T15:00:00Z"));
  expect(r.resumo).toEqual({ valorTabelaCents: 22000, descontoQuantidadeCents: 500, descontoCuponsCents: 5300, receitaCents: 16200, estornosCents: 4500, taxasCents: 479, liquidoCents: 11221, liquidoProvisorio: true });
  expect(r.formasPagamento).toEqual([
    { forma: "PIX", pedidos: 1, receitaCents: 7200, taxasCents: 0, estornosCents: 0, liquidoCents: 7200 },
    { forma: "CARTAO", pedidos: 2, receitaCents: 9000, taxasCents: 479, estornosCents: 4500, liquidoCents: 4021 },
    { forma: "SEM_COBRANCA", pedidos: 1, receitaCents: 0, taxasCents: 0, estornosCents: 0, liquidoCents: 0 },
  ]);
  expect(r.sessoes).toEqual([
    { sessionId: "S1", startsAt: "2026-12-07T22:00:00.000Z", receitaCents: 16200, taxasCents: 479, estornosCents: 4500, liquidoCents: 11221 },
    { sessionId: "S2", startsAt: "2026-12-08T22:00:00.000Z", receitaCents: 0, taxasCents: 0, estornosCents: 0, liquidoCents: 0 },
  ]);
  expect(r.avisos).toEqual({ taxaEmApuracao: { pagamentos: 1, receitaCents: 7200 }, estornadosComIngressosValidos: [{ orderNumber: "P6", sessionStartsAt: "2026-12-07T22:00:00.000Z", estornadoCents: 4500 }] });
});

it("a soma do valor pago por tipo é igual à receita", () => {
  const dados = cenario(); const agora = new Date("2026-12-03T15:00:00Z");
  const soma = montarRelatorioVendas(dados, agora).tiposIngresso.reduce((total, tipo) => total + tipo.valorPagoCents, 0);
  expect(soma).toBe(montarRelatorioFinanceiro(dados, agora).resumo.receitaCents);
});
```

Testes adicionais, cada um alterando o cenário:
- `"pedido pago com valor e sem pagamento aprovado cai em Sem pagamento registrado"`: retire o pagamento de P1 → aparece a linha `SEM_PAGAMENTO_REGISTRADO` com `pedidos: 1` e `receitaCents: 4500`.
- `"pedido NO_SHOW conta como pago"`: P1 com `status: "NO_SHOW"` mantém `pedidosPagos: 4`.
- `"sem taxa pendente o líquido não é provisório"`: P2 sincronizado com taxa 300 → `liquidoProvisorio: false`, `taxaEmApuracao: null` e `taxasCents: 779`.
- `"evento sem vendas e com sessão sem inventário"`: uma sessão, nenhum inventário e nenhum pedido → resumo todo zerado com `ocupacao: 0`; a sessão com `ocupacao: 0`; `tiposIngresso: []`, `cupons: []` e `descontoQuantidadeAntigo: null`; no financeiro, tudo zerado, `formasPagamento: []`, `liquidoProvisorio: false` e `avisos: { taxaEmApuracao: null, estornadosComIngressosValidos: [] }`. Confira com `Number.isFinite(...)` todas as ocupações.

- [ ] **Passo 2: rodar e ver falhar** — `npx jest src/modules/eventos/relatorios-evento.spec.ts` → FAIL.

- [ ] **Passo 3: implementar os tipos e as duas funções**

Siga as regras das seções "Relatório de vendas" e "Relatório financeiro" da spec:
- tipos de ingresso em ordem alfabética (`localeCompare` com `"pt-BR"`);
- cupons em ordem de `codigo`;
- estornados em ordem de `orderNumber`;
- formas de pagamento na ordem `PIX`, `CARTAO`, `SEM_COBRANCA`, `SEM_PAGAMENTO_REGISTRADO`, sem as vazias;
- `pacotes = Math.floor(itens / lugaresPorPacote)`.

- [ ] **Passo 4: rodar e ver passar; compilar o shared** — o mesmo comando → PASS; depois `pnpm --filter @essencia/shared build`.

- [ ] **Passo 5: commit** — `feat(eventos): cálculo dos relatórios de vendas e financeiro`

---

### Tarefa 6: Serviço e rotas dos relatórios

**Arquivos:**
- Criar: `services/api/src/modules/eventos/eventos-relatorios.service.ts` e `.spec.ts`
- Criar: `services/api/src/modules/eventos/eventos-relatorios.controller.ts` e `.spec.ts`
- Modificar: `services/api/src/modules/eventos/eventos.module.ts` (controller e provider)

**Interfaces:**
- Consome: `DadosRelatorioEvento`, `montarRelatorioVendas`, `montarRelatorioFinanceiro` e as constantes de status (Tarefa 5).
- Produz:

```typescript
@Injectable() export class EventosRelatoriosService {
  constructor(database: DatabaseService)
  vendas(eventId: string, actor: EventoActor): Promise<RelatorioVendasEvento>
  financeiro(eventId: string, actor: EventoActor): Promise<RelatorioFinanceiroEvento>
  /** Público para o teste de integração. */
  carregarDados(evento: { id: string; titulo: string }): Promise<DadosRelatorioEvento>
}
// Rotas: GET eventos/admin/:id/relatorios/vendas e GET eventos/admin/:id/relatorios/financeiro
```

- [ ] **Passo 1: escrever os testes, que devem falhar**

No serviço:
- mocke `./relatorios-evento` (como `eventos-pedidos-admin.service.spec.ts` mocka `./montar-pedido-ingressos`);
- use um banco falso que responde a `select().from(eventos).where(...)` com `avaliarPredicado` (de `./avaliar-predicado.spec-helper`);
- faça `jest.spyOn(service, "carregarDados")`.

Testes:
- `"evento inexistente responde 404 EVENT_NOT_FOUND"`: `rejects.toMatchObject({ response: { code: "EVENT_NOT_FOUND" } })`, e `carregarDados` não é chamado.
- `"evento de outra escola é recusado com FORBIDDEN"`.
- `"master vê evento de qualquer escola"`.
- `"vendas monta o relatório com os dados do evento"`: `carregarDados` recebe `{ id: "event-1", titulo: "Espetáculo" }`, e `montarRelatorioVendas` é chamado com `(dados, expect.any(Date))` e devolvido.
- `"financeiro monta o relatório com os dados do evento"`: o mesmo, com `montarRelatorioFinanceiro`.
- **Injeção de dependências:** `Test.createTestingModule` com o serviço, o controller e `DatabaseService` falso compila.

No controller, siga `eventos-pedidos-admin.controller.spec.ts`:
- `path` é `"eventos/admin/:id/relatorios"`;
- guards `[AuthGuard, RolesGuard]`, roles `[...EVENTOS_ADMIN_ROLES]` e `roles:exact` `true`;
- `GET vendas` e `GET financeiro` repassam `(id, actor)` ao serviço.

- [ ] **Passo 2: rodar e ver falhar** — `npx jest src/modules/eventos/eventos-relatorios.service.spec.ts src/modules/eventos/eventos-relatorios.controller.spec.ts` → FAIL.

- [ ] **Passo 3: implementar**

**`carregarDados`** dispara as consultas em `Promise.all`:
- sessões do evento;
- inventário: `count(*)::int` agrupado por `sessionId` e `status`, com junção em `eventoSessoes` filtrada por `eventId`;
- pedidos do evento com status em `STATUS_PEDIDO_PAGO`, qualquer origem;
- itens desses pedidos;
- ingressos desses pedidos, com o `ticketTypeId` vindo da junção com `eventoItensPedido`;
- pagamentos `APROVADO` desses pedidos;
- tipos de ingresso e cupons do evento.

Nenhuma consulta por pedido. Converta `offerDiscountCents` e `couponDiscountCents` nulos em 0.

**`carregarEvento`** segue `EventosPedidosAdminService.carregarEvento` e devolve `{ id, titulo: event.title }`.

- [ ] **Passo 4: rodar e ver passar** — o mesmo comando → PASS.

- [ ] **Passo 5: commit** — `feat(eventos): rotas dos relatórios de vendas e financeiro`

---

### Tarefa 7: Integração com Postgres real

**Arquivos:**
- Criar: `services/api/test/eventos-relatorios.integracao.ts`
- Modificar: `services/api/jest.eventos-integracao.config.js` (`testMatch: ['<rootDir>/test/*.integracao.ts']`)

**Interfaces:**
- Consome: `EventosRelatoriosService.carregarDados` (Tarefa 6), as funções da Tarefa 5, `EventosTaxasStripeService.buscarPendentes` e `gravarTaxa` (Tarefa 4) e `EventosPagamentosService.registrarEstorno` (Tarefa 3), todos com `{ db }` real, como em `eventos-concorrencia.integracao.ts`.

- [ ] **Passo 1: escrever os testes**

Use a mesma guarda de banco descartável de `eventos-concorrencia.integracao.ts`.

- `"as consultas dos relatórios alimentam o cálculo com os números do cenário"`: monte no banco o cenário da Tarefa 5, com inserções diretas de escola, evento, mapa, assentos, inventário com os status indicados, sessões, tipos, cupom, pedidos, itens, participantes, ingressos e pagamentos. Rode `montarRelatorioVendas(await servico.carregarDados({ id, titulo }), agora)` e confira `resumo`, `tiposIngresso` (valores e pacotes), `cupons` e `descontoQuantidadeAntigo` com os números da Tarefa 5. Faça o mesmo com `montarRelatorioFinanceiro`, conferindo `resumo`, `formasPagamento` e `avisos`. Inclua também um pedido de outro evento, que não pode aparecer em nada.
- `"seleciona só pagamentos aprovados sem taxa, respeitando a espera depois de um erro"`. Com `agora`, crie pagamentos:
  - (a) aprovado, com `pi`, sem taxa;
  - (b) aprovado e já sincronizado;
  - (c) com `taxaTentativaEm` 10 minutos antes de `agora`;
  - (d) com `taxaTentativaEm` 2 horas antes;
  - (e) aprovado sem `pi` e sem `cs`;
  - (f) `PENDENTE`;
  - (g) aprovado só com `cs`.

  Confira que `buscarPendentes(agora)` devolve exatamente {a, d, g}.
- `"o estorno gravado nunca diminui"`: `registrarEstorno(pi, 1000)` → `true`, e a coluna fica 1000; `registrarEstorno(pi, 500)` → a coluna continua 1000; `gravarTaxa(id, { …, estornadoCents: 0, paymentIntentId: "pi_outro" }, agora)` → `estornado_cents` continua 1000 e `stripe_payment_intent_id` continua `pi`; `registrarEstorno("pi_inexistente", 10)` → `false`.

- [ ] **Passo 2: rodar**

Run: `./scripts/testar-concorrencia-eventos.sh`
Expected: as suítes de concorrência e de relatórios passam. Se uma consulta da Tarefa 6 ou um filtro da Tarefa 4 estiver errado, corrija o código dessas tarefas (não o teste) e rode de novo.

- [ ] **Passo 3: commit** — `test(eventos): relatórios e taxas contra Postgres real`

---

### Tarefa 8: Cliente da API e visão dos relatórios no painel

**Arquivos:**
- Criar: `apps/eventos-admin/features/eventos/buscar-api.ts`, com a função `buscar` que hoje é privada em `pedidos/api-pedidos.ts`. `api-pedidos.ts` passa a importá-la.
- Criar: `apps/eventos-admin/features/eventos/relatorios/api-relatorios.ts` e `.test.ts`
- Criar: `apps/eventos-admin/features/eventos/relatorios/formatar-relatorio.ts` e `.test.ts`
- Criar: `apps/eventos-admin/features/eventos/relatorios/visao-relatorio.ts` e `.test.ts`
- Criar: `apps/eventos-admin/features/eventos/relatorios/exemplos-relatorio.ts`. São os relatórios de exemplo usados nos testes das Tarefas 8 a 10: os objetos de resposta com os números da Tarefa 5, título "Espetáculo de Natal" e `geradoEm` `"2026-12-04T01:30:00.000Z"`.

**Interfaces:**
- Consome: tipos de `@essencia/shared/types` (Tarefa 5).
- Produz:

```typescript
export function buscarApi<T>(url: string, init?: RequestInit): Promise<T>
export function obterRelatorioVendas(eventId: string): Promise<RelatorioVendasEvento>
export function obterRelatorioFinanceiro(eventId: string): Promise<RelatorioFinanceiroEvento>
export function formatarReais(centavos: number): string
export function formatarPercentual(fracao: number): string
export function formatarDataHora(iso: string): string
export function nomeArquivoRelatorio(tipo: "vendas" | "financeiro", titulo: string, geradoEmIso: string): string
export interface CartaoRelatorio { rotulo: string; valor: string; detalhe?: string }
export interface BlocoRelatorio { titulo: string; colunas: string[]; linhas: string[][]; total?: string[]; vazio: string }
export interface VisaoRelatorio { titulo: string; evento: string; geradoEm: string; cartoes: CartaoRelatorio[]; avisos: string[]; blocos: BlocoRelatorio[]; nomeArquivo: string }
export function visaoVendas(r: RelatorioVendasEvento): VisaoRelatorio
export function visaoFinanceiro(r: RelatorioFinanceiroEvento): VisaoRelatorio
```

- [ ] **Passo 1: escrever os testes, que devem falhar**

```typescript
// formatar-relatorio.test.ts
expect(formatarReais(16200)).toBe("R$ 162,00");
expect(formatarPercentual(0.5)).toBe("50%");
expect(formatarPercentual(4 / 6)).toBe("66,7%");
expect(formatarPercentual(0)).toBe("0%");
expect(formatarPercentual(1)).toBe("100%");
expect(formatarDataHora("2026-12-07T22:00:00.000Z")).toBe("07/12/2026 às 19:00");
expect(formatarDataHora("2026-12-08T02:30:00.000Z")).toBe("07/12/2026 às 23:30");
expect(nomeArquivoRelatorio("vendas", "Espetáculo de Natal", "2026-12-04T01:30:00.000Z")).toBe("relatorio-vendas-espetaculo-de-natal-2026-12-03.pdf");
expect(nomeArquivoRelatorio("financeiro", "Natal ✨ / Gala", "2026-12-03T15:00:00.000Z")).toBe("relatorio-financeiro-natal-gala-2026-12-03.pdf");
expect(nomeArquivoRelatorio("vendas", "✨✨", "2026-12-03T15:00:00.000Z")).toBe("relatorio-vendas-evento-2026-12-03.pdf");
```

`visao-relatorio.test.ts`, com os exemplos:

- **`visaoVendas`:**
  - `titulo` "Relatório de vendas", `evento` "Espetáculo de Natal", `geradoEm` "03/12/2026 às 22:30" e `nomeArquivo` "relatorio-vendas-espetaculo-de-natal-2026-12-03.pdf";
  - cartões `[["Pedidos pagos","4"],["Ingressos vendidos","5"],["Cortesias","1"],["Lugares livres","5"],["Ocupação","50%"]]` (rótulo e valor);
  - blocos "Por sessão", "Por tipo de ingresso" e "Cupons e pacotes";
  - colunas de sessão `["Sessão","À venda","Vendidos","Cortesias","Bloqueados","Em reserva","Livres","Ocupação"]`;
  - primeira linha de sessão `["07/12/2026 às 19:00","6","4","0","1","1","1","66,7%"]`;
  - linhas de tipo `[["Combo 2","1","2","R$ 72,00"],["Inteira","—","3","R$ 90,00"]]`, com total `["Total","","5","R$ 162,00"]` e colunas `["Tipo","Pacotes","Ingressos","Valor pago"]`;
  - linhas de cupom `[["AMIGO10","2","3","R$ 53,00"],["Desconto por quantidade (regra antiga)","1","—","R$ 5,00"]]`. Um cupom com nome aparece como "CODIGO — Nome".
- **`visaoVendas` sem vendas:** `linhas: []` em tipo e cupons, com `vazio` "Nenhuma venda até agora." e "Nenhum cupom usado.".
- **`visaoFinanceiro`:**
  - cartões `[["Receita","R$ 162,00"],["Taxas do Stripe","R$ 4,79"],["Estornos","R$ 45,00"],["Líquido para a escola","R$ 112,21"]]`, e o último com `detalhe: "provisório"`;
  - avisos:
    - "Taxa em apuração: 1 pagamento, R$ 72,00 de receita. O líquido é provisório até o Stripe informar essas taxas." (com 2 ou mais: "2 pagamentos");
    - "Estornado no Stripe, ingressos válidos: pedido P6 (sessão 07/12/2026 às 19:00), R$ 45,00 estornado.";
  - bloco "Resumo" com colunas `["", "Valor"]` e linhas `[["Valor de tabela","R$ 220,00"],["(-) Desconto por quantidade (regra antiga)","R$ 5,00"],["(-) Desconto de cupons","R$ 53,00"],["(=) Receita","R$ 162,00"],["(-) Estornos","R$ 45,00"],["(-) Taxas do Stripe","R$ 4,79"],["(=) Líquido para a escola (provisório)","R$ 112,21"]]`. Sem desconto antigo, a segunda linha some; sem provisório, a última vira "(=) Líquido para a escola";
  - bloco "Por forma de pagamento" com colunas `["Forma","Pedidos","Receita","Taxas","Estornos","Líquido"]`, rótulos "Pix", "Cartão", "Sem cobrança (cupom de 100%)" e "Sem pagamento registrado", e total `["Total","4","R$ 162,00","R$ 4,79","R$ 45,00","R$ 112,21"]`;
  - bloco "Por sessão" com colunas `["Sessão","Receita","Taxas","Estornos","Líquido"]`;
  - nenhum texto contém "−" (U+2212).
- **`api-relatorios.test.ts`:**
  - `fetch` é chamado com `"/eventos-admin/api/eventos/admin/ev-1/relatorios/vendas"` (e `/financeiro`) e `credentials: "include"`;
  - devolve `data`;
  - uma resposta `{ success: false, error: { message: "Acesso negado" } }` vira `Error("Acesso negado")`.

- [ ] **Passo 2: rodar e ver falhar** — `pnpm --filter @essencia/eventos-admin test -- features/eventos/relatorios` → FAIL.

- [ ] **Passo 3: implementar**

- **`formatarReais`:** delega a `formatarValorIngresso`.
- **`formatarDataHora` e data do arquivo:** usam `partesNoFuso`.
- **Slug do título:** NFD, remove diacríticos, minúsculas, troca `[^a-z0-9]+` por `-`, apara os hífens das pontas e corta em 60 caracteres. Vazio vira "evento".

- [ ] **Passo 4: rodar e ver passar**, incluindo `features/eventos/pedidos/api-pedidos.test.ts`, que deve continuar verde → PASS.

- [ ] **Passo 5: commit** — `feat(eventos): cliente e visão dos relatórios no painel`

---

### Tarefa 9: PDF do relatório

**Arquivos:**
- Modificar: `apps/eventos-admin/package.json` (`"@react-pdf/renderer": "^4.3.1"` em `dependencies`) e `pnpm-lock.yaml` (`pnpm install`)
- Criar: `apps/eventos-admin/features/eventos/compartilhar-arquivo.ts` e `.test.ts`. É o `try/catch` de `compartilharVoucherPedido`, extraído; `pedidos/voucher-pedido.ts` passa a usá-lo.
- Criar: `apps/eventos-admin/features/eventos/relatorios/documento-relatorio.tsx`
- Criar: `apps/eventos-admin/features/eventos/relatorios/gerar-pdf-relatorio.ts` e `.test.ts`
- Criar: `apps/eventos-admin/features/eventos/relatorios/documento-relatorio.test.tsx` (com a biblioteca real)

**Interfaces:**
- Consome: `VisaoRelatorio` e os exemplos (Tarefa 8); `compartilharOuBaixar` e `baixarArquivo` (`@essencia/components/eventos/pdf-ingresso`).
- Produz:

```typescript
export function compartilharArquivo(arquivo: File): Promise<"compartilhado" | "baixado" | "cancelado">
export function DocumentoRelatorio({ visao }: { visao: VisaoRelatorio }): React.JSX.Element
/** Carrega @react-pdf/renderer e o documento com import() só quando chamada. */
export function gerarPdfRelatorio(visao: VisaoRelatorio): Promise<File>
```

- [ ] **Passo 1: escrever os testes, que devem falhar**

- **`compartilhar-arquivo.test.ts`:**
  - `"compartilhado"` quando o navegador compartilha;
  - `AbortError` → `"cancelado"`;
  - `NotAllowedError`, como `DOMException` e como `Error` com `name`, → `baixarArquivo(arquivo)` e `"baixado"`;
  - outro erro é repassado.
- **`gerar-pdf-relatorio.test.ts`:** mocka `@react-pdf/renderer` com `pdf: vi.fn(() => ({ toBlob: async () => new Blob(["%PDF-1.4"]) }))` e `./documento-relatorio`. Confere `File` com `name === visao.nomeArquivo`, `type === "application/pdf"`, e que `pdf` recebeu um elemento com `props.visao === visao`.
- **`documento-relatorio.test.tsx`** (ambiente node, biblioteca real), com `renderToBuffer` de `@react-pdf/renderer`:
  - `"gera um PDF válido do relatório de vendas"`: `(await renderToBuffer(<DocumentoRelatorio visao={visaoVendas(exemploVendas)} />)).subarray(0, 5).toString()` é `"%PDF-"`;
  - o mesmo para `visaoFinanceiro(exemploFinanceiro)`;
  - `"aguenta título com emoji e tabela longa"`: título "Natal ✨ 2026" e um bloco com 60 linhas → `"%PDF-"`.

- [ ] **Passo 2: rodar e ver falhar** — `pnpm --filter @essencia/eventos-admin test -- features/eventos/compartilhar-arquivo.test.ts features/eventos/relatorios features/eventos/pedidos/voucher-pedido.test.ts` → FAIL nos arquivos novos, e o voucher continua verde.

- [ ] **Passo 3: implementar**

- **Página:** A4 em pé, margem 32, Helvetica 9.
- **Cabeçalho:** `visao.evento` em negrito 14, `visao.titulo` 12 e "Gerado em {visao.geradoEm}".
- **Cartões:** em linha com quebra.
- **Avisos:** numa caixa destacada.
- **Blocos:** cada um com título em negrito, linha de colunas, linhas, total em negrito e `vazio` quando não há linhas. A primeira coluna alinha à esquerda; as demais, à direita.
- **Rodapé:** fixo, com "Página N de M" pela prop `render`.
- **`gerarPdfRelatorio`:** `Promise.all([import("@react-pdf/renderer"), import("./documento-relatorio")])`.

- [ ] **Passo 4: rodar e ver passar** — o mesmo comando → PASS.

- [ ] **Passo 5: commit** — `feat(eventos): PDF dos relatórios do evento`

---

### Tarefa 10: Aba "Relatórios" no painel do evento

**Arquivos:**
- Criar: `apps/eventos-admin/features/eventos/relatorios/aba-relatorio.tsx` e `.test.tsx`
- Criar: `apps/eventos-admin/features/eventos/relatorios/painel-relatorios.tsx` e `.test.tsx`
- Criar: `apps/eventos-admin/app/eventos/[id]/relatorios/page.tsx` (igual a `pedidos/page.tsx`, com `<PainelRelatorios eventId={id} />`)
- Modificar: `apps/eventos-admin/features/eventos/workspace-shell.tsx` e `workspace-shell.test.tsx`

**Interfaces:**
- Consome: `obterRelatorioVendas` e `obterRelatorioFinanceiro`, `visaoVendas` e `visaoFinanceiro` (Tarefa 8); `gerarPdfRelatorio` e `compartilharArquivo` (Tarefa 9); `baixarArquivo`.
- Produz: `AbaRelatorio({ carregar }: { carregar: () => Promise<VisaoRelatorio> })` e `PainelRelatorios({ eventId }: { eventId: string })`.

Textos fixos, exatamente assim:
- abas: "Vendas" e "Financeiro";
- carregando: "Carregando relatório…";
- erro ao carregar: "Não foi possível carregar o relatório.", seguido da mensagem do erro e do botão "Tentar de novo";
- botões: "Baixar PDF" e "Compartilhar"; durante a geração, os dois ficam desabilitados e o clicado mostra "Gerando…";
- aviso depois do download no lugar do compartilhamento: "O PDF foi baixado. Anexe o arquivo na conversa do WhatsApp.";
- erro no PDF: "Não foi possível gerar o PDF. Tente de novo.";
- selo do cartão com `detalhe`: o texto do detalhe ("provisório").

- [ ] **Passo 1: escrever os testes, que devem falhar**

**`aba-relatorio.test.tsx`** (jsdom; mocke `./gerar-pdf-relatorio`, `../compartilhar-arquivo` e `@essencia/components/eventos/pdf-ingresso`):
- `"mostra o carregamento e depois cartões, avisos e tabelas"`:
  - cada bloco é uma `<table>` com `<caption>` igual ao título do bloco;
  - os avisos ficam numa lista com `aria-label="Avisos"`;
  - o cartão provisório mostra "provisório".
- `"erro ao carregar mostra a mensagem e Tentar de novo recarrega"`: `carregar` rejeita com `Error("Acesso negado")` → aparecem "Não foi possível carregar o relatório." e "Acesso negado", sem nenhum "R$ 0,00"; o clique em "Tentar de novo" chama `carregar` pela segunda vez e mostra as tabelas.
- `"Baixar PDF gera o arquivo uma vez mesmo com cliques repetidos"`: `gerarPdfRelatorio` fica pendente → três cliques → uma chamada só, com a `visao`; ao resolver, `baixarArquivo(arquivo)`.
- `"Compartilhar avisa quando caiu no download"`: `compartilharArquivo` devolve `"baixado"` → aparece o aviso fixo.
- `"falha no PDF mostra o erro e mantém as tabelas"`.

**`painel-relatorios.test.tsx`** (mocke `./api-relatorios` e `./visao-relatorio`):
- `"abre em Vendas sem buscar o financeiro"`;
- `"cada aba busca o próprio relatório uma vez"`: clicar em "Financeiro" chama `obterRelatorioFinanceiro("ev-1")` uma vez; voltar para "Vendas" não chama `obterRelatorioVendas` de novo. Para isso, mantenha montada a aba já aberta, só escondida.

**`workspace-shell.test.tsx`:** `"mostra Relatórios logo depois de Pedidos, sem rótulo de estado"`, no padrão do teste de "Pedidos".

- [ ] **Passo 2: rodar e ver falhar** — `pnpm --filter @essencia/eventos-admin test -- features/eventos/relatorios features/eventos/workspace-shell.test.tsx` → FAIL.

- [ ] **Passo 3: implementar**

- **Abas:** com `role="tablist"`, `role="tab"`, `aria-selected` e `role="tabpanel"`.
- **Menu:** em `workspace-shell.tsx`, logo depois do `push` de "pedidos", acrescente `{ key: "relatorios", label: "Relatórios", href: \`/eventos/${eventId}/relatorios\`, state: "NAO_INICIADO", semEstado: true }`.

- [ ] **Passo 4: rodar e ver passar** — o mesmo comando → PASS.

- [ ] **Passo 5: commit** — `feat(eventos): aba Relatórios no painel do evento`

---

### Tarefa 11: Verificação final

**Arquivos:**
- Modificar: `docs/superpowers/specs/2026-12-03-eventos-relatorios-design.md` (linha **Status**)

- [ ] **Passo 1: compilar os pacotes compartilhados** — `pnpm --filter @essencia/shared --filter @essencia/db build` → sem erro.

- [ ] **Passo 2: lint e typecheck globais, um depois do outro**

Run: `pnpm turbo lint --concurrency=1 && pnpm turbo typecheck --concurrency=1`
Expected: todas as tarefas com sucesso.

- [ ] **Passo 3: suítes completas, depois do typecheck**

Run, em sequência:
- `pnpm --filter @essencia/db test`
- `pnpm --filter @essencia/api test`
- `pnpm --filter @essencia/eventos-admin test`
- `./scripts/testar-concorrencia-eventos.sh`

Expected: tudo PASS. Se o jest da API morrer com SIGKILL, confira com `dmesg | grep -i "killed process"` e rode de novo sozinho.

- [ ] **Passo 4: atualizar o status da spec** para "implementado em AAAA-MM-DD na branch `feat/eventos-relatorios`, aguardando deploy com `--migrar`".

- [ ] **Passo 5: commit** — `docs(eventos): marca spec dos relatórios como implementada`

Não faça merge nem deploy. O Renato decide quando integrar, e o deploy precisa de `./scripts/deploy.sh --migrar`, por causa da migration 0062.
