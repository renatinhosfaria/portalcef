# Relatórios de vendas e financeiro do evento — Design

**Data:** 2026-12-03
**Status:** implementado em 2026-12-03 na branch `feat/eventos-relatorios`, aguardando deploy com `--migrar`
**Contexto:** a diretora do Colégio Essência Feliz pediu um relatório de vendas e um relatório financeiro para cada evento.

## Intenção

O painel do evento mostra os pedidos um a um, mas não dá a visão do todo: quantos lugares foram vendidos em cada sessão, quanto entrou, quanto os cupons custaram e quanto o Stripe ficou de taxa. Hoje esses números saem de contas feitas à mão no painel do Stripe, que mistura loja e eventos na mesma conta.

O evento ganha a aba "Relatórios", com duas abas internas, "Vendas" e "Financeiro". Cada uma mostra os números do evento inteiro no momento em que a tela abre e gera um PDF para imprimir ou mandar pelo WhatsApp.

Sucesso é: a diretora abre o evento e vê, sem planilha, a ocupação de cada sessão e o valor líquido que fica para a escola; o PDF mostra os mesmos números da tela; e nenhum número provisório aparece como se fosse definitivo.

## Decisões tomadas com o Renato

| Tema | Decisão |
|------|---------|
| Financeiro | Entradas das vendas e taxas do Stripe. Despesas do evento ficam de fora. |
| Formato | Tela no painel do evento e PDF. Sem Excel. |
| Blocos de vendas | Resumo, por sessão, por tipo de ingresso, cupons e pacotes. Sem vendas por dia e sem presença. |
| Acesso | Os dois relatórios para os quatro perfis de `EVENTOS_ADMIN_ROLES`. |
| Taxa do Stripe | Gravada no portal (abordagem A), não buscada a cada abertura do relatório. |
| Mecanismo da taxa | Tarefa automática a cada 5 minutos, que também preenche os pagamentos antigos. Substitui a busca no momento da aprovação e o comando manual. |
| Cálculo | Consultas simples e duas funções puras de cálculo, testáveis sem banco. |

Suposições minhas, não contestadas:
- um evento tem no máximo alguns milhares de ingressos, então trazer as linhas e somar em TypeScript não pesa;
- a API roda num único contêiner (`essencia-api`), então a tarefa agendada não executa em duplicidade;
- a conta Stripe liquida em reais; outra moeda é tratada como erro.

## Estado atual que a mudança toca

- `evento_pedidos` guarda `subtotalCents`, `offerDiscountCents`, `couponDiscountCents`, `discountCents` e `totalCents`. Pedidos antigos podem ter `subtotalCents = 0` (coluna com padrão 0), então o valor de tabela não pode vir dessa coluna.
- `evento_itens_pedido` tem um item por lugar. `totalPriceCents` já traz o preço final, com os descontos de oferta e de cupom distribuídos pelo método do maior resto (`pricingEvidence.allocationMethod = "MAIOR_RESTO"`).
- `evento_tipos_ingresso.lugaresPorPacote` define os combos: o preço cadastrado vale pelo pacote inteiro e cada lugar vira um item e um ingresso.
- As ofertas de desconto por quantidade foram arquivadas em 16/11/2026. Pedidos antigos mantêm `offerDiscountCents` e `appliedOfferId`.
- Pedidos de valor zero (cupom de 100%) são confirmados em `EventosPublicSalesService` com `confirmarPedido(order.id, "CORTESIA_100", tx)`, continuam com `origin = VENDA` e não têm pagamento no Stripe.
- `evento_pagamentos` guarda `method` (`card` ou `pix`), `receivedAmountCents`, `stripePaymentIntentId` e `status`. Não guarda a taxa nem o valor estornado.
- `EventosPagamentosService.confirmarCheckout` aprova o pagamento dentro de uma transação com travas de linha. Nenhuma chamada ao Stripe acontece ali.
- `PaymentsWebhookController.handleChargeRefunded` chama `EventosPagamentosService.reverterUsoPorPagamento`, que só devolve o uso do cupom. O pedido continua `CONFIRMADO` e os ingressos continuam válidos.
- `PaymentsService` cria o cliente Stripe com `apiVersion: "2025-12-15.clover"`. `EventosModule` já importa `PaymentsModule` com `forwardRef`.
- `evento_inventario_assentos.status` vale `DISPONIVEL`, `RESERVADO`, `VENDIDO`, `BLOQUEADO` ou `LIBERADO`. Vendas e cortesias deixam o lugar `VENDIDO`.
- O cron já é usado no módulo (`EventosExpirationJob`, `@Cron(CronExpression.EVERY_MINUTE)`), com `ScheduleModule.forRoot()` em `AppModule`.
- O menu do evento é montado em `apps/eventos-admin/features/eventos/workspace-shell.tsx`. O último item é "Pedidos".
- `compartilharOuBaixar` e `baixarArquivo` estão em `packages/components/src/eventos/pdf-ingresso.ts`.
- `@react-pdf/renderer` (`^4.3.1`) é usado em `apps/loja` e `apps/planejamento`, mas não é dependência de `apps/eventos-admin`.
- Os testes de serviço do módulo de eventos usam um banco falso em memória (veja `eventos-pedidos-admin.service.spec.ts`), não um Postgres real.

## Objetivos

- Mostrar o relatório de vendas e o financeiro de cada evento numa aba "Relatórios" do painel.
- Gravar a taxa, o líquido e o valor estornado de cada pagamento de evento, inclusive dos pagamentos já feitos.
- Gerar cada relatório em PDF, com os mesmos números da tela, para baixar ou compartilhar.
- Avisar quando um número é provisório ou quando um estorno no Stripe não se refletiu no pedido.

## Fora do escopo

- Despesas do evento e cálculo de lucro.
- Mudar o status do pedido ou cancelar ingressos quando houver estorno no Stripe. O relatório só aponta o caso.
- Vendas por dia e presença na portaria (check-in).
- Exportação em Excel.
- Filtro por período, comparação entre eventos e relatório de todos os eventos juntos.
- Conciliação com os repasses (payouts) do Stripe para a conta bancária.
- Qualquer mudança no site público ou no checkout.

## Definições comuns

- **Pedido pago:** `origin = VENDA` e `status` em `CONFIRMADO`, `USADO` ou `NO_SHOW`. É o critério da aba Pedidos mais o `NO_SHOW`, que hoje nenhum código grava, mas que continua sendo dinheiro recebido; a aba "Alunas convidadas" já o trata como pago.
- **Ingresso válido:** `evento_ingressos.status` em `EMITIDO` ou `USADO`. Reemitidos, revogados e cancelados não contam.
- **Cortesia:** ingresso válido de pedido com `origin = CORTESIA`.
- Os relatórios cobrem o evento inteiro, todas as sessões, sem filtro de período. Valores em centavos inteiros. Datas exibidas no fuso `America/Sao_Paulo`.

## Relatório de vendas

### Resumo

| Campo | Regra |
|-------|-------|
| Pedidos pagos | Quantidade de pedidos pagos |
| Ingressos vendidos | Ingressos válidos de pedidos pagos |
| Cortesias | Ingressos válidos de cortesia |
| Lugares à venda | Lugares do inventário das sessões à venda, menos os `BLOQUEADO` |
| Lugares livres | Lugares `DISPONIVEL` ou `LIBERADO` das sessões à venda |
| Ocupação | (vendidos + cortesias das sessões à venda) ÷ lugares à venda; 0 quando não há lugar à venda |

Sessão à venda é a que está ou esteve aberta ao público: status `PUBLICADA`, `ESGOTADA` ou `ENCERRADA`. Sessões `CANCELADA` e `RASCUNHO` não entram nos lugares, nos livres nem na ocupação (decisão de 04/12/2026), mas os ingressos vendidos nelas continuam contados em "Ingressos vendidos".

### Por sessão

Uma linha por sessão do evento, em ordem de `startsAt`: data e hora, lugares à venda, vendidos, cortesias, bloqueados, em reserva (`RESERVADO`, carrinhos ainda abertos), livres e ocupação, com as mesmas regras do resumo aplicadas à sessão. Sessão cancelada ou em rascunho continua na tabela, com lugares, bloqueados, em reserva, livres e ocupação zerados, e mostra os vendidos e as cortesias que tiver.

### Por tipo de ingresso

Uma linha por tipo de ingresso com venda, em ordem alfabética:

- **Ingressos:** ingressos válidos de pedidos pagos daquele tipo.
- **Valor pago:** soma de `evento_itens_pedido.totalPriceCents` dos itens de pedidos pagos daquele tipo. A soma da coluna é igual à receita do relatório financeiro.
- **Pacotes:** só para `lugaresPorPacote > 1`; número de itens de pedidos pagos daquele tipo dividido por `lugaresPorPacote`, arredondado para baixo. Nos demais tipos fica vazio.

### Cupons e pacotes

- Uma linha por cupom usado em pedidos pagos (`appliedCouponId`), com o código e o nome do cupom, os pedidos, os ingressos válidos e o desconto concedido (soma de `couponDiscountCents`).
- Uma linha "Desconto por quantidade (regra antiga)" com os pedidos e a soma de `offerDiscountCents`, só quando houver algum pedido pago com `offerDiscountCents > 0`.
- Os combos aparecem no bloco "Por tipo de ingresso", na coluna "Pacotes", e não se repetem aqui.

## Relatório financeiro

### Resumo em cascata

| Linha | Regra |
|-------|-------|
| Valor de tabela | Receita + desconto por quantidade + desconto de cupons |
| − Desconto por quantidade (regra antiga) | Soma de `offerDiscountCents` dos pedidos pagos |
| − Desconto de cupons | Soma de `couponDiscountCents` dos pedidos pagos |
| **= Receita** | Soma de `totalCents` dos pedidos pagos |
| − Estornos | Soma de `estornadoCents` dos pagamentos aprovados desses pedidos |
| − Taxas do Stripe | Soma de `taxaStripeCents` dos pagamentos aprovados desses pedidos |
| **= Líquido para a escola** | Receita − estornos − taxas |

O valor de tabela é derivado da receita e dos descontos, e não lido de `subtotalCents`, para que a cascata feche também nos pedidos antigos. A linha do desconto por quantidade só aparece quando for maior que zero, como no relatório de vendas.

No Brasil o Stripe não devolve a taxa quando há estorno, por isso a taxa continua descontada mesmo nos pedidos estornados.

### Por forma de pagamento

Linhas "Pix", "Cartão" e "Sem cobrança", com pedidos, receita, taxas, estornos e líquido.

- A forma vem do `method` do pagamento `APROVADO` do pedido.
- "Sem cobrança" reúne os pedidos pagos com `totalCents = 0`, que não passam pelo Stripe.
- Um pedido pago com `totalCents > 0` e sem pagamento aprovado entra numa linha "Sem pagamento registrado", que só aparece quando houver algum. É uma inconsistência que a tela deve deixar visível, não esconder.

### Por sessão

Uma linha por sessão, em ordem de `startsAt`: receita, taxas, estornos e líquido.

### Avisos

Ficam no topo da aba e também no PDF:

- **Taxa em apuração:** quantidade de pagamentos aprovados com `totalCents > 0` e `taxaSincronizadaEm` vazio, e a receita desses pedidos. Enquanto houver algum, o líquido aparece com o selo "provisório" e é calculado com taxa zero para esses pagamentos.
- **Estornado no Stripe, ingressos válidos:** pedidos pagos com `estornadoCents > 0`, listados por número do pedido, sessão e valor estornado.

As cortesias não aparecem no financeiro.

## Modelo de dados

Uma migration aditiva em `evento_pagamentos`:

| Coluna | Tipo | Uso |
|--------|------|-----|
| `stripe_charge_id` | `varchar(255)`, nulo | Cobrança do Stripe ligada ao pagamento |
| `taxa_stripe_cents` | `integer`, nulo | Taxa cobrada pelo Stripe (`balance_transaction.fee`) |
| `liquido_stripe_cents` | `integer`, nulo | Líquido da cobrança (`balance_transaction.net`) |
| `estornado_cents` | `integer`, não nulo, padrão 0 | Total já estornado (`charge.amount_refunded`) |
| `taxa_sincronizada_em` | `timestamptz`, nulo | Quando a taxa foi gravada |
| `taxa_tentativa_em` | `timestamptz`, nulo | Última tentativa que falhou |
| `taxa_erro` | `text`, nulo | Motivo da última falha |

Restrições: `taxa_stripe_cents`, `liquido_stripe_cents` e `estornado_cents` não negativos. Um índice parcial `idx_evento_pagamentos_taxa_pendente` em `processed_at` com `WHERE status = 'APROVADO' AND taxa_sincronizada_em IS NULL` atende a tarefa.

Todas as colunas são opcionais ou têm padrão, então os registros atuais não mudam. O deploy usa `./scripts/deploy.sh --migrar`.

## Taxas e estornos do Stripe

### Busca no Stripe

Método novo em `PaymentsService`:

```typescript
export interface FinanceiroCobrancaStripe {
  paymentIntentId: string;
  chargeId: string;
  taxaCents: number;
  liquidoCents: number;
  estornadoCents: number;
  moeda: string;
}

/** Devolve null quando a cobrança ou o balance transaction ainda não existem. */
async obterFinanceiroCobranca(ref: {
  paymentIntentId: string | null;
  checkoutSessionId: string | null;
}): Promise<FinanceiroCobrancaStripe | null>
```

Com `paymentIntentId`, ele chama `paymentIntents.retrieve(paymentIntentId, { expand: ["latest_charge.balance_transaction"] })`. Sem ele, chama `checkout.sessions.retrieve(checkoutSessionId, { expand: ["payment_intent.latest_charge.balance_transaction"] })`. Sem PaymentIntent, sem `latest_charge`, ou com `balance_transaction` vazio ou não expandido, devolve `null`. Erros do Stripe sobem para quem chamou.

### Tarefa `EventosTaxasStripeJob`

Em `services/api/src/modules/eventos/jobs/`, registrada em `EventosModule`, com `@Cron("*/5 * * * *")`.

1. Se a execução anterior ainda não terminou, sai sem fazer nada (flag em memória).
2. Seleciona até 100 pagamentos com `status = 'APROVADO'`, `stripePaymentIntentId` ou `stripeCheckoutSessionId` preenchido, `taxaSincronizadaEm` vazio e `taxaTentativaEm` vazio ou anterior a 1 hora atrás, em ordem de `processedAt` decrescente. Os pagamentos novos vêm primeiro, para que o evento em venda tenha os números em dia enquanto o histórico é preenchido. Um pagamento aprovado sem nenhuma das duas referências não tem como ser consultado: fica fora da tarefa e continua no aviso "Taxa em apuração".
3. Para cada um, chama `obterFinanceiroCobranca`:
   - `null`: não grava nada; tenta de novo na próxima rodada;
   - moeda diferente de `brl`: grava `taxaTentativaEm = agora` e `taxaErro = "Moeda inesperada: <moeda>"`;
   - erro do Stripe: grava `taxaTentativaEm = agora` e `taxaErro` com a mensagem, e segue para o próximo;
   - sucesso: grava `stripeChargeId` (e o `stripePaymentIntentId`, quando faltava), `taxaStripeCents`, `liquidoStripeCents`, `estornadoCents = GREATEST(estornado_cents, valor lido)`, `taxaSincronizadaEm = agora`, e limpa `taxaTentativaEm` e `taxaErro`.
4. Registra no log quantos foram gravados, adiados e com erro.

A confirmação do pagamento continua sem chamar o Stripe: a venda não depende dessa consulta, e a taxa aparece em até 5 minutos.

### Estorno pelo webhook

Método novo em `EventosPagamentosService`:

```typescript
/** Grava o total estornado da cobrança. Devolve false se o pagamento não é de evento. */
async registrarEstorno(paymentIntentId: string, estornadoCents: number): Promise<boolean>
```

Ele atualiza `estornado_cents = GREATEST(estornado_cents, estornadoCents)` do pagamento com aquele `stripePaymentIntentId`. `handleChargeRefunded` chama `registrarEstorno(paymentIntentId, charge.amount_refunded)` antes de `reverterUsoPorPagamento`. Como `amount_refunded` é o total acumulado da cobrança e o valor só cresce, avisos repetidos ou fora de ordem não somam em dobro nem voltam o valor para trás. O pedido e os ingressos não mudam.

## API dos relatórios

Novo controller `EventosRelatoriosController` e novo serviço `EventosRelatoriosService`, registrados em `EventosModule`:

```typescript
@Controller("eventos/admin/:id/relatorios")
@UseGuards(AuthGuard, RolesGuard)
@Roles(...EVENTOS_ADMIN_ROLES)
```

- `GET /eventos/admin/:id/relatorios/vendas` → `RelatorioVendasEvento`
- `GET /eventos/admin/:id/relatorios/financeiro` → `RelatorioFinanceiroEvento`

Cada método carrega o evento e aplica `assertSchoolScope(actor, event.schoolId)`, com a escola da sessão. Evento inexistente responde 404 `EVENT_NOT_FOUND`. Evento de outra escola recebe a resposta que `assertSchoolScope` já dá nas outras abas (`FORBIDDEN`).

O serviço faz poucas consultas, sem nenhuma por pedido:

- sessões do evento;
- contagem do inventário por sessão e status (`GROUP BY session_id, status`);
- pedidos pagos e de cortesia do evento;
- itens desses pedidos com o tipo de ingresso;
- ingressos desses pedidos com o status;
- pagamentos aprovados desses pedidos;
- cupons do evento.

As linhas vão para duas funções puras, em `services/api/src/modules/eventos/relatorios-evento.ts`. As duas recebem o mesmo conjunto de dados, carregado por uma só rotina do serviço:

```typescript
export function montarRelatorioVendas(dados: DadosRelatorioEvento, geradoEm: Date): RelatorioVendasEvento
export function montarRelatorioFinanceiro(dados: DadosRelatorioEvento, geradoEm: Date): RelatorioFinanceiroEvento
```

Os tipos de resposta ficam em `packages/shared/src/types/eventos.ts`:

```typescript
export interface CabecalhoRelatorioEvento {
  eventId: string;
  titulo: string;
  geradoEm: string; // ISO 8601
}

export interface RelatorioVendasEvento extends CabecalhoRelatorioEvento {
  resumo: {
    pedidosPagos: number;
    ingressosVendidos: number;
    cortesias: number;
    lugaresAVenda: number;
    lugaresLivres: number;
    ocupacao: number; // 0 a 1
  };
  sessoes: Array<{
    sessionId: string;
    startsAt: string;
    lugaresAVenda: number;
    vendidos: number;
    cortesias: number;
    bloqueados: number;
    emReserva: number;
    livres: number;
    ocupacao: number;
  }>;
  tiposIngresso: Array<{
    ticketTypeId: string;
    nome: string;
    lugaresPorPacote: number;
    ingressos: number;
    pacotes: number | null;
    valorPagoCents: number;
  }>;
  cupons: Array<{
    cupomId: string;
    codigo: string;
    nome: string | null;
    pedidos: number;
    ingressos: number;
    descontoCents: number;
  }>;
  descontoQuantidadeAntigo: { pedidos: number; descontoCents: number } | null;
}

export type FormaPagamentoRelatorio = "PIX" | "CARTAO" | "SEM_COBRANCA" | "SEM_PAGAMENTO_REGISTRADO";

export interface ValoresFinanceirosRelatorio {
  receitaCents: number;
  taxasCents: number;
  estornosCents: number;
  liquidoCents: number;
}

export interface RelatorioFinanceiroEvento extends CabecalhoRelatorioEvento {
  resumo: ValoresFinanceirosRelatorio & {
    valorTabelaCents: number;
    descontoQuantidadeCents: number;
    descontoCuponsCents: number;
    liquidoProvisorio: boolean;
  };
  formasPagamento: Array<ValoresFinanceirosRelatorio & { forma: FormaPagamentoRelatorio; pedidos: number }>;
  sessoes: Array<ValoresFinanceirosRelatorio & { sessionId: string; startsAt: string }>;
  avisos: {
    taxaEmApuracao: { pagamentos: number; receitaCents: number } | null;
    estornadosComIngressosValidos: Array<{
      orderNumber: string;
      sessionStartsAt: string;
      estornadoCents: number;
    }>;
  };
}
```

Em `formasPagamento`, as linhas sem pedido não são enviadas.

## Tela

- `workspace-shell.tsx` ganha o item `{ key: "relatorios", label: "Relatórios", href: "/eventos/<id>/relatorios", semEstado: true }`, logo depois de "Pedidos".
- Nova página `apps/eventos-admin/app/eventos/[id]/relatorios/page.tsx`, com as abas "Vendas" e "Financeiro". A aba ativa busca só o próprio relatório; a troca de aba não recarrega a outra.
- Os componentes ficam em `apps/eventos-admin/features/eventos/relatorios/`: o cliente da API (no padrão de `api-alunas.ts`), uma aba por relatório, os dois documentos PDF e um módulo de formatação (R$, %, data e hora) compartilhado entre a tela e o PDF.
- Cada aba mostra cartões com o resumo e uma tabela por bloco. No financeiro, os avisos ficam no topo, e o líquido provisório leva o selo "provisório".
- Enquanto carrega, a aba mostra um estado de carregamento. Se a API falhar, mostra o erro em português e o botão "Tentar de novo"; nunca mostra zeros no lugar de um erro.
- Evento sem nenhuma venda mostra os blocos com zeros e a frase "Nenhuma venda até agora" no lugar das tabelas vazias.

## PDF

- Cada aba tem os botões "Baixar PDF" e "Compartilhar". "Compartilhar" usa `compartilharOuBaixar`, e "Baixar PDF" usa `baixarArquivo`, ambos de `@essencia/components/eventos/pdf-ingresso`.
- O PDF é montado no navegador com `@react-pdf/renderer`, a partir dos dados já carregados na aba. A biblioteca entra como dependência de `apps/eventos-admin`, na mesma versão da loja, e é carregada com `import()` só no clique.
- Layout A4 em pé: cabeçalho com o nome do evento, o nome do relatório e "Gerado em dd/mm/aaaa às hh:mm"; os mesmos blocos e avisos da tela; número da página no rodapé.
- Nomes dos arquivos: `relatorio-vendas-<slug-do-titulo>-<aaaa-mm-dd>.pdf` e `relatorio-financeiro-<slug-do-titulo>-<aaaa-mm-dd>.pdf`, com a data de geração no fuso de São Paulo.
- Enquanto o PDF é gerado, o botão fica desabilitado com "Gerando…". Se a geração falhar, aparece uma mensagem de erro em português e a tela continua como estava.

## Testes

Todos escritos antes do código, seguindo TDD.

**Funções de cálculo** (`relatorios-evento.spec.ts`):
- pedidos expirados, cancelados e não pagos ficam de fora;
- cortesias contam nas vendas e não no financeiro;
- ingressos reemitidos, revogados e cancelados não contam;
- combo de 10 com 30 itens vendidos mostra 3 pacotes;
- a soma do valor pago por tipo de ingresso é igual à receita;
- pedido com cupom de 100% entra em "Sem cobrança";
- a linha da regra antiga só aparece com `offerDiscountCents > 0`;
- a cascata fecha com pedidos antigos de `subtotalCents = 0`;
- pagamento sem taxa sincronizada gera o aviso e marca o líquido como provisório;
- pedido pago com estorno gera o aviso de estornado;
- pedido pago sem pagamento aprovado e com valor maior que zero cai em "Sem pagamento registrado";
- evento sem vendas e sem lugares mostra zeros e ocupação 0, sem divisão por zero.

**Serviço e controller dos relatórios:** evento inexistente responde 404 `EVENT_NOT_FOUND`; evento de outra escola é recusado com `FORBIDDEN`; o controller declara os mesmos guards e perfis da aba Pedidos.

**`PaymentsService.obterFinanceiroCobranca`:** monta o resultado a partir do PaymentIntent expandido; usa a checkout session quando falta o PaymentIntent; devolve `null` sem cobrança ou sem balance transaction.

**`EventosTaxasStripeJob`:**
- só seleciona aprovados sem taxa, no máximo 100;
- respeita a espera de 1 hora depois de um erro;
- grava os valores e limpa o erro no sucesso;
- grava o erro quando a moeda não é `brl`;
- não grava nada quando o Stripe devolve `null`;
- um erro num pagamento não impede os seguintes;
- não executa duas rodadas ao mesmo tempo.

**Estorno:** `registrarEstorno` grava o total e não diminui um valor maior já gravado; `handleChargeRefunded` chama `registrarEstorno` com `amount_refunded` e continua devolvendo o uso do cupom.

**Migration:** o teste do schema (`packages/db/src/schema/eventos.test.ts`) confere as colunas novas, o padrão de `estornado_cents` e o índice parcial.

**Integração com Postgres real** (`scripts/testar-concorrencia-eventos.sh`, banco descartável): as consultas do serviço dos relatórios alimentam as funções de cálculo com os números esperados de um cenário montado no banco; a seleção de pagamentos sem taxa respeita a espera de 1 hora e ignora pagamentos sem referência; e `registrarEstorno` não diminui o valor gravado.

**Tela:**
- o item "Relatórios" aparece no menu do evento;
- cada aba chama a rota certa;
- um erro da API mostra "Tentar de novo";
- o selo "provisório" e os avisos aparecem quando vêm na resposta;
- o PDF é gerado com o nome de arquivo certo;
- a formatação de R$, % e data é a mesma na tela e no PDF.

## Ordem sugerida

1. Migration e schema de `evento_pagamentos`.
2. `obterFinanceiroCobranca`, `registrarEstorno` e a mudança no webhook.
3. `EventosTaxasStripeJob`.
4. Tipos compartilhados, funções de cálculo, serviço e controller dos relatórios.
5. Tela, menu e PDF.

As etapas 1 a 3 já podem ir para produção sozinhas: a tarefa começa a preencher o histórico de taxas antes de a tela existir.
