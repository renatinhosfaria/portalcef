# API Documentation

Documentacao da API REST do Portal Digital Colegio Essencia Feliz.

---

## Informacoes Gerais

### Base URL

| Ambiente        | URL                           |
| --------------- | ----------------------------- |
| Desenvolvimento | http://localhost:3001         |
| Producao        | https://www.portalcef.com.br  |

### Formato de Respostas

**Sucesso:**

```json
{
  "success": true,
  "data": { "...": "..." },
  "meta": {
    "pagination": {
      "page": 1,
      "limit": 20,
      "total": 100,
      "totalPages": 5,
      "hasNext": true,
      "hasPrev": false
    }
  }
}
```

**Erro:**

```json
{
  "success": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "Descricao do erro",
    "details": { "...": "..." }
  }
}
```

Os endpoints do módulo de usuários lançam `HttpException` para erros de validação,
escopo e inexistência; nesses casos o status HTTP é 4xx e o corpo segue o formato
de erro acima.

### Headers Padrao

```http
Content-Type: application/json
Accept: application/json
```

### Codigos de Resposta

| Codigo | Significado       | Quando                |
| ------ | ----------------- | --------------------- |
| 200    | OK                | Operacao bem sucedida |
| 201    | Created           | Recurso criado        |
| 204    | No Content        | Delete sem body       |
| 400    | Bad Request       | Validacao falhou      |
| 401    | Unauthorized      | Nao autenticado       |
| 403    | Forbidden         | Sem permissao         |
| 404    | Not Found         | Recurso nao existe    |
| 429    | Too Many Requests | Rate limit excedido   |

---

## Autenticacao

A API usa cookies de sessao com Redis.

### Cookie de Sessao

| Atributo | Valor |
| -------- | ----- |
| Nome     | `cef_session` |
| HttpOnly | `true` |
| Secure   | `true` (producao), `false` (dev) |
| SameSite | `Lax` |
| Path     | `/` |
| Domain   | `COOKIE_DOMAIN` |
| Max-Age  | 86400 (24h) |

### Dados da Sessao

```ts
interface SessionData {
  userId: string;
  role: string;
  schoolId: string | null;
  unitId: string | null;
  stageId: string | null;
  createdAt: number;
}
```

### Sliding Window

A sessao e renovada quando o TTL restante fica abaixo de `SESSION_RENEWAL_THRESHOLD` (padrao 0.25).

---

## Rate Limiting

| Endpoint            | Limite           | Janela |
| ------------------- | ---------------- | ------ |
| `/stats/dashboard`  | 5 requests/IP    | 15s    |
| `/shop/orders`      | 50 requests/IP   | 1h     |
| `/shop/orders/pre-venda` | 50 requests/IP | 1h     |

---

## Endpoints

### Health

#### GET `/health`

Retorna status da API.

---

### Setup (publico)

#### GET `/setup/status`

Verifica se o sistema foi inicializado.

#### POST `/setup/init`

Bootstrap inicial (escola, unidade, usuario master).

#### POST `/setup/reset`

Reset do sistema (uso em dev).

---

### Auth

#### POST `/auth/login`

Body:

```json
{
  "email": "usuario@essencia.edu.br",
  "password": "senha123"
}
```

#### POST `/auth/logout`

Encerra a sessao atual.

#### POST `/auth/change-password`

Altera a senha do usuario autenticado.

Body:

```json
{
  "currentPassword": "senha-atual",
  "newPassword": "nova-senha"
}
```

#### GET `/auth/me`

Retorna o usuario autenticado.

---

### Schools

#### GET `/schools`

Acesso: `master`.

#### GET `/schools/:id`

Acesso: `gerente_financeiro`+ (restrito a propria escola).

#### POST `/schools`

Acesso: `master`.

#### PUT `/schools/:id`

Acesso: `master`.

#### DELETE `/schools/:id`

Acesso: `master`.

---

### Units

#### GET `/schools/:schoolId/units`

Acesso: `coordenadora_geral`+ (scope por tenant).

#### GET `/schools/:schoolId/units/:id`

Acesso: `coordenadora_geral`+ (scope por tenant).

#### POST `/schools/:schoolId/units`

Acesso: `diretora_geral`+.

#### PUT `/schools/:schoolId/units/:id`

Acesso: `diretora_geral`+.

#### DELETE `/schools/:schoolId/units/:id`

Acesso: `diretora_geral`+.

---

### Stages (Etapas)

#### GET `/stages`

Lista etapas globais (autenticado).

#### GET `/units/:unitId/stages`

Lista etapas da unidade (TenantGuard).

#### POST `/units/:unitId/stages`

Acesso: `master`.

#### PUT `/units/:unitId/stages`

Acesso: `master`.

#### DELETE `/units/:unitId/stages/:stageId`

Acesso: `master`.

---

### Users

#### GET `/users`

Acesso: `master`, `diretora_geral`, `gerente_unidade`, `gerente_financeiro`,
coordenadoras, `analista_pedagogico`, `professora` e `auxiliar_sala`.

Query opcional: `inativos=true` inclui usuários inativos. Por padrão, apenas
usuários ativos são retornados.

#### GET `/users/buscar`

Busca usuários ativos da escola para atribuições.

Query opcional: `busca` (nome) e `roles` (lista separada por vírgulas).

#### GET `/users/:id`

Acesso: `master`, `diretora_geral`, `gerente_unidade` e `gerente_financeiro`.

#### POST `/users`

Acesso: `master`, `diretora_geral`, `gerente_unidade` e `gerente_financeiro`.

#### PUT `/users/:id`

Acesso: `master`, `diretora_geral`, `gerente_unidade` e `gerente_financeiro`.

#### DELETE `/users/:id`

Acesso: `master`, `diretora_geral`, `gerente_unidade` e `gerente_financeiro`.

#### PUT `/users/:id/inativar`

Inativa o usuário, encerra sessões ativas e retorna `422` com
`error.details.turmas` quando uma professora ainda possui turmas ativas.

#### PUT `/users/:id/reativar`

Reativa um usuário previamente inativado.

---

### Turmas

#### GET `/turmas`

Query: `unitId`, `stageId`, `year`.

#### GET `/turmas/:id`

#### GET `/units/:unitId/turmas`

Query: `year`.

#### POST `/turmas`

Cria turma (retorna 200 com `success: false` em validacao Zod).

#### PUT `/turmas/:id`

Atualiza turma.

#### DELETE `/turmas/:id`

Arquiva a turma para compatibilidade com clientes antigos. A exclusão física
não faz parte da API operacional.

#### PATCH `/turmas/:id/arquivar`

Arquiva a turma (`is_active = false`) sem remover planos, provas ou relatórios.

#### PATCH `/turmas/:id/restaurar`

Reativa uma turma arquivada.

#### PUT `/turmas/:id/professora`

Atribui professora titular.

#### DELETE `/turmas/:id/professora`

Remove professora titular.

#### GET `/turmas/:id/professoras-disponiveis`

Lista professoras disponiveis para a turma.

---

### Calendar

#### GET `/calendar/events`

Query: `unitId`, `year`, `month`, `eventType`.

#### GET `/calendar/events/:id`

#### POST `/calendar/events`

#### PUT `/calendar/events/:id`

#### DELETE `/calendar/events/:id`

#### GET `/calendar/stats`

Query: `unitId`, `year` (default 2026).

---

### Plannings

Controller legado mantido apenas para a consulta de turmas usada pelas telas atuais de planejamento e provas. Os fluxos de plano, revisão, dashboard e períodos usam os módulos `plano-aula`, `plano-aula-periodo`, `prova` e `prova-ciclo`.

#### GET `/plannings/turmas`

---

### Plano de Aula (Novo Sistema)

Sistema de planos de aula com workflow de aprovacao em duas etapas: analista pedagogico + coordenadora.

**Guards:** `AuthGuard` + `RolesGuard` (TenantGuard nao e usado - isolamento via UserContext no service).

**Grupos de Roles:**
- **Professora**: `professora`
- **Analista**: `analista_pedagogico`
- **Coordenadora**: `coordenadora_geral`, `coordenadora_bercario`, `coordenadora_infantil`, `coordenadora_fundamental_i`, `coordenadora_fundamental_ii`, `coordenadora_medio`
- **Gestao**: `master`, `diretora_geral`, `gerente_unidade`, `gerente_financeiro` e todas as roles `coordenadora_*`

No módulo de planejamento, todas as coordenadoras têm a mesma superfície de gestão da gerente de unidade dentro da própria unidade.

---

#### POST `/plano-aula`

Cria ou retorna plano existente para turma/quinzena.

Acesso: Professora.

Body:

```json
{
  "turmaId": "uuid-turma",
  "quinzenaId": "uuid-quinzena",
  "planoAulaPeriodoId": "uuid-periodo"
}
```

---

#### GET `/plano-aula/meus`

Lista os planos da turma selecionada. Os planos permanecem vinculados à turma
quando a professora titular é trocada.

Acesso: Professora.

Query: `turmaId` (obrigatório), `quinzenaId` (opcional).

---

#### GET `/plano-aula/:id`

Busca plano por ID com documentos e comentarios.

Acesso: Todas as roles do workflow (professora, analista, coordenadoras, gestao).

---

#### GET `/plano-aula/:id/historico`

Retorna historico completo de acoes do plano, ordenado por data (mais recente primeiro).

Acesso: Todas as roles do workflow.

Resposta:

```json
{
  "success": true,
  "data": [
    {
      "id": "uuid",
      "planoId": "uuid",
      "userId": "uuid",
      "userName": "Nome do Usuario",
      "userRole": "coordenadora_geral",
      "acao": "APROVADO_COORDENADORA",
      "statusAnterior": "AGUARDANDO_COORDENADORA",
      "statusNovo": "APROVADO",
      "detalhes": null,
      "createdAt": "2026-01-21T13:00:00.000Z"
    }
  ]
}
```

Tipos de acao: `CRIADO`, `SUBMETIDO`, `APROVADO_ANALISTA`, `DEVOLVIDO_ANALISTA`, `APROVADO_COORDENADORA`, `DEVOLVIDO_COORDENADORA`, `DOCUMENTO_IMPRESSO`.

---

#### POST `/plano-aula/:id/submeter`

Submete plano para analise pedagogica. Muda status de `RASCUNHO` para `AGUARDANDO_ANALISTA`.

Acesso: Professora.

---

#### POST `/plano-aula/:id/documentos/upload`

Upload de arquivo para o plano (multipart/form-data).

Acesso: Professora, Analista.

Tipos aceitos: PDF, DOC, DOCX, PNG, JPG. Tamanho maximo: 500MB.

---

#### POST `/plano-aula/:id/documentos/link`

Adiciona link do YouTube ao plano.

Acesso: Professora, Analista.

Body:

```json
{
  "url": "https://www.youtube.com/watch?v=...",
  "titulo": "Titulo opcional"
}
```

---

#### DELETE `/plano-aula/:id/documentos/:docId`

Remove documento do plano.

Acesso: Gestao, Analista. **Professoras NAO podem excluir documentos.**

---

#### GET `/plano-aula/analista/pendentes`

Lista planos pendentes para analise pedagogica (status `AGUARDANDO_ANALISTA` e `REVISAO_ANALISTA`).

Acesso: Analista.

---

#### POST `/plano-aula/:id/analista/aprovar`

Aprova plano como analista. Status muda para `AGUARDANDO_COORDENADORA`.

Acesso: Analista.

---

#### POST `/plano-aula/:id/analista/devolver`

Devolve plano como analista com comentarios em documentos especificos.

Acesso: Analista.

Body:

```json
{
  "comentarios": [
    {
      "documentoId": "uuid-doc",
      "comentario": "Texto do feedback"
    }
  ]
}
```

---

#### GET `/plano-aula/coordenadora/pendentes`

Lista planos pendentes para coordenadora (status `AGUARDANDO_COORDENADORA`).

Acesso: Coordenadoras + Gestao.

---

#### POST `/plano-aula/:id/coordenadora/aprovar`

Aprovacao final do plano. Status muda para `APROVADO`.

Acesso: Coordenadoras + Gestao.

---

#### POST `/plano-aula/:id/coordenadora/devolver`

Devolve plano como coordenadora.

Acesso: Coordenadoras + Gestao.

Body:

```json
{
  "comentarios": [
    {
      "documentoId": "uuid-doc",
      "comentario": "Texto do feedback"
    }
  ]
}
```

---

#### GET `/plano-aula/dashboard`

Dashboard com estatisticas por status e segmento.

Acesso: Gestao + Coordenadoras.

Query: `unitId` (opcional), `quinzenaId` (opcional).

---

#### GET `/plano-aula/gestao/listar`

Lista planos com filtros e paginacao para gestao.

Acesso: Gestao + Coordenadoras.

Query: filtros de status, etapa, turma, quinzena, paginacao.

---

#### POST `/plano-aula/config/deadline`

Define deadline para quinzena.

Acesso: Gestao.

Body:

```json
{
  "quinzenaId": "uuid-quinzena",
  "deadline": "2026-02-25T23:59:59Z"
}
```

---

#### GET `/plano-aula/config/deadlines`

Lista deadlines configurados para a unidade.

Acesso: Gestao.

---

#### DELETE `/plano-aula/:id`

Exclui permanentemente um plano de aula.

Acesso: Gestao.

---

#### POST `/plano-aula/comentarios`

Adiciona comentario a um documento.

Acesso: Analista, Coordenadoras.

Body:

```json
{
  "documentoId": "uuid-doc",
  "comentario": "Texto do comentario"
}
```

---

#### PATCH `/plano-aula/comentarios/:id`

Edita um comentario (apenas autor).

Acesso: Analista, Coordenadoras.

Body:

```json
{
  "comentario": "Texto atualizado"
}
```

---

#### DELETE `/plano-aula/comentarios/:id`

Deleta um comentario (apenas autor).

Acesso: Analista, Coordenadoras.

---

#### POST `/plano-aula/documentos/:id/aprovar`

Aprova um documento individualmente.

Acesso: `analista_pedagogico`.

---

#### POST `/plano-aula/documentos/:id/desaprovar`

Desfaz a aprovacao de um documento.

Acesso: `analista_pedagogico`.

---

#### POST `/plano-aula/documentos/:id/imprimir`

Registra a impressao de um documento aprovado.

Acesso: Todas as roles do workflow.

---

### Stats

#### GET `/stats/dashboard`

Rate limit: 5 req/15s por IP.

#### GET `/stats/master-overview`

Acesso: `master`.

---

### Storage

#### POST `/storage/upload`

Upload multipart (requer autenticacao). Endpoint so fica ativo se `MINIO_*` estiver configurado.

---

### Shop (publico)

#### GET `/shop/locations`

#### GET `/shop/catalog/:schoolId/:unitId`

Query: `category`, `size`, `inStock`, `modoVenda`.

`modoVenda` aceita `PRONTA_ENTREGA` ou `PRE_VENDA`. O catálogo classifica cada variante por disponibilidade: `availableStock > 0` retorna `modoVenda = "PRONTA_ENTREGA"`; `availableStock = 0` retorna `modoVenda = "PRE_VENDA"`.

#### GET `/shop/products/:id`

Query obrigatoria: `schoolId`, `unitId`.

Retorna detalhe publico do produto com variantes da unidade consultada. Cada variante deve expor, no minimo:

- `availableStock`: estoque disponivel calculado para a unidade.
- `isAvailable`: `true` quando `availableStock > 0`.
- `modoVenda`: `PRONTA_ENTREGA` quando `availableStock > 0`; `PRE_VENDA` quando `availableStock = 0`.

#### POST `/shop/orders`

Rate limit: 50 pedidos/hora por IP.

Cria voucher de pronta entrega com `orderSource = ONLINE`, status inicial `AGUARDANDO_PAGAMENTO` e reserva de estoque em `reservedQuantity`.

**Resposta (voucher ativo):**

```json
{
  "success": true,
  "data": {
    "orderId": "uuid",
    "orderNumber": "123456",
    "totalAmount": 17000,
    "expiresAt": "2026-01-09T15:30:00Z"
  }
}
```

#### POST `/shop/orders/pre-venda`

Endpoint público da API para voucher de pré-venda. No app `loja`, o proxy público é `POST /api/shop/orders/pre-venda/:schoolId`; ele injeta `schoolId` no body e repassa para `POST /api/shop/orders/pre-venda`.

Rate limit: 50 pedidos/hora por IP.

Usa o mesmo body de criação de pedido público. Cria pedido com `orderSource = PRE_VENDA`, status inicial `AGUARDANDO_PAGAMENTO` e `expiresAt = null`.

Body mínimo:

```json
{
  "schoolId": "uuid",
  "unitId": "uuid",
  "customerName": "Maria Silva",
  "customerPhone": "11987654321",
  "items": [
    {
      "variantId": "uuid",
      "quantity": 1,
      "studentName": "João Silva"
    }
  ]
}
```

Contrato de estoque:

- Não altera `quantity`, `reservedQuantity` nem ledger de estoque na criação.
- Revalida as variantes sob lock de inventário.
- Rejeita produto não marcado como pré-venda com erro `PRODUCT_NOT_PRE_SALE`.
- Rejeita limite por aluno acima do permitido com erro `QUANTITY_LIMIT_EXCEEDED`.

**Resposta (voucher de pré-venda):**

```json
{
  "success": true,
  "data": {
    "orderId": "uuid",
    "orderNumber": "123456",
    "totalAmount": 17000,
    "expiresAt": null
  }
}
```

#### GET `/shop/orders/:orderNumber`

Query: `phone` (obrigatorio).

#### POST `/shop/interest`

Registra interesse em produtos sem estoque.

#### POST `/shop/checkout/init`

O pagamento online da loja está desativado. A rota é mantida para informar clientes antigos e responde `410 Gone` com o código `SHOP_ONLINE_PAYMENT_DISABLED`. Novos pedidos da loja devem usar o voucher presencial. O pagamento online continua disponível no módulo de eventos.

```json
{
  "statusCode": 410,
  "code": "SHOP_ONLINE_PAYMENT_DISABLED",
  "message": "O pagamento online está desativado na loja. Gere um voucher para pagar na retirada. Pagamentos online estão disponíveis somente em eventos."
}
```

---

### Shop (admin)

Todos os endpoints exigem `AuthGuard -> RolesGuard -> TenantGuard`.

**Roles base:** `master`, `diretora_geral`, `gerente_unidade`, `gerente_financeiro`, `auxiliar_administrativo`.
No `loja-admin`, `auxiliar_administrativo` possui a mesma superfície de permissões de `gerente_unidade`; `gerente_financeiro` mantém apenas as operações financeiras e de atendimento liberadas nos controllers.

#### GET `/shop/admin/dashboard`

#### GET `/shop/admin/products`

#### GET `/shop/admin/products/:id`

#### POST `/shop/admin/products`

#### PATCH `/shop/admin/products/:id`

#### DELETE `/shop/admin/products/:id`

Retorna 204 (sem body).

#### POST `/shop/admin/variants`

#### PATCH `/shop/admin/variants/:id`

#### DELETE `/shop/admin/variants/:id`

Retorna 204 (sem body).

#### GET `/shop/admin/inventory`

#### GET `/shop/admin/inventory/:variantId/:unitId`

#### POST `/shop/admin/inventory/entry`

#### POST `/shop/admin/inventory/adjust`

#### GET `/shop/admin/inventory/ledger/:variantId/:unitId`

#### GET `/shop/admin/orders`

Query: `status`, `orderSource`, `search`, `page`, `limit`.

Use `orderSource=PRE_VENDA` para listar somente reservas de pré-venda.

#### GET `/shop/admin/orders/pre-venda/summary`

Resume a demanda de pré-venda por produto e tamanho, considerando pedidos `PRE_VENDA` nos status `AGUARDANDO_PAGAMENTO`, `PAGO` e `RETIRADO`.

Retorna totais de quantidade reservada, paga e retirada, além dos responsáveis vinculados a cada variante.

#### GET `/shop/admin/orders/:id`

#### POST `/shop/admin/orders/presencial`

#### PATCH `/shop/admin/orders/:id/cancel`

Para `orderSource = PRE_VENDA`, cancela sem alterar `quantity`, `reservedQuantity` ou ledger de estoque.

#### PATCH `/shop/admin/orders/:id/confirm-payment`

Para `orderSource = PRE_VENDA`, muda `AGUARDANDO_PAGAMENTO -> PAGO` e registra pagamentos, sem baixar `quantity`, converter reserva ou alterar `reservedQuantity`.

#### PATCH `/shop/admin/orders/:id/pickup`

Para `orderSource = PRE_VENDA`, muda `PAGO -> RETIRADO` sem alterar `quantity`, `reservedQuantity` ou ledger de estoque.

#### DELETE `/shop/admin/orders/:id`

Exclui permanentemente um pedido. Apenas pedidos `AGUARDANDO_PAGAMENTO`, `CANCELADO` ou `EXPIRADO`.
Para `orderSource = PRE_VENDA`, exclui sem liberar reserva e sem alterar `quantity`, `reservedQuantity` ou ledger de estoque.
Retorna 204 (sem body).

#### GET `/shop/admin/interest`

Query: `status`, `search`, `page`, `limit`.

#### GET `/shop/admin/interest/summary`

#### PATCH `/shop/admin/interest/:id/contacted`

#### GET `/shop/admin/settings/:unitId`

#### PATCH `/shop/admin/settings/:unitId`

Body:

```json
{
  "maxInstallments": 6,
  "isShopEnabled": true,
  "pickupInstructions": "Retirada na secretaria..."
}
```

---

### Eventos (público) - Cupons e checkout

As rotas públicas de eventos não exigem autenticação. Para novos pedidos, cupons são o único desconto configurável: a sessão não anuncia ofertas e a aplicação de cupom recalcula o total sobre o subtotal. O pedido mantém o snapshot do cupom aplicado; alterações posteriores no cadastro administrativo não mudam o preço já reservado. `offerDiscountCents` e `appliedOffer` permanecem na resposta apenas para representar o histórico de pedidos antigos.

#### POST `/eventos/public/pedidos/:orderNumber/cupom`

Aplica, substitui ou remove um cupom do pedido nos estados `INICIADO` ou `RESERVADO`. Para remover, envie `code` vazio. O código é normalizado com `trim()` e letras maiúsculas (`toUpperCase()`).

Corpo:

```json
{ "code": "FAMILIA10" }
```

Resposta: `PedidoPublicoResult`, contendo `subtotalCents`, `offerDiscountCents` (zero em novos pedidos), `couponDiscountCents`, `discountCents`, `totalCents`, `appliedOffer` (nulo em novos pedidos), `appliedCoupon` e os itens com seus preços recalculados. A chamada é idempotente por pedido e código normalizado.

Erros: `VALIDATION_ERROR` (400), `COUPON_INACTIVE`, `COUPON_NOT_STARTED`, `COUPON_EXPIRED`, `COUPON_USAGE_LIMIT_REACHED` e `INVALID_AMOUNT` (400), `COUPON_NOT_FOUND` e `ORDER_NOT_FOUND` (404), `ORDER_NOT_AVAILABLE` (409). Pedidos históricos podem continuar retornando `offerDiscountCents` e `appliedOffer` do snapshot persistido.

### Eventos (admin) - Cupons

Prefixo `/eventos/admin/:id` (`:id` é o evento). As rotas exigem `AuthGuard -> RolesGuard` com os papéis `master`, `diretora_geral`, `gerente_unidade` ou `auxiliar_administrativo`. O evento precisa pertencer à escola da sessão.

#### GET `/eventos/admin/:id/cupons`

Lista os cupons do evento, inclusive inativos. Cada item informa `id`, `version`, `code`, `name`, `pricingType` (`PERCENTUAL` ou `VALOR_FIXO`), `discountPercent` ou `discountCents`, vigência (`startsAt`, `endsAt`), `usageLimit`, `usageLimitPerBuyer`, `active` e `confirmedUses`. Retenções internas não são expostas.

#### PATCH `/eventos/admin/:id/cupons`

Cria ou atualiza um ou vários cupons. O corpo pode ser um objeto ou uma lista de objetos; ao atualizar, informe `id` e a `version` atual para controle de concorrência.

Exemplo:

```json
{
  "code": "FAMILIA10",
  "name": "Família - 10%",
  "pricingType": "PERCENTUAL",
  "discountPercent": 10,
  "startsAt": "2026-12-01T00:00:00.000Z",
  "endsAt": "2026-12-31T23:59:59.000Z",
  "usageLimit": 100,
  "usageLimitPerBuyer": 1,
  "active": true
}
```

Para valor fixo, use `pricingType: "VALOR_FIXO"` e `discountCents` como inteiro não negativo. Percentuais aceitam de 1 a 100. A resposta é `{ "success": true, "data": [...] }` com os cupons salvos.

Erros: `VALIDATION_ERROR` (400), `EVENT_NOT_FOUND` (404), `COUPON_NOT_FOUND` (404), `DUPLICATE_COUPON_CODE` (400/409), `COUPON_VERSION_REQUIRED` (400), `VERSION_CONFLICT` (409), `INVALID_COUPON_PERIOD` (400), `INVALID_COUPON_LIMIT` (400) e `FORBIDDEN` (400).

#### DELETE `/eventos/admin/:id/cupons/:couponId`

Remove um cupom que ainda não possui uso ou retenção, preservando a auditoria. Cupons com histórico não podem ser removidos. Resposta: `{ "success": true, "data": null }`.

Erros: `COUPON_NOT_FOUND` (404), `COUPON_IN_USE` (409), `EVENT_NOT_FOUND` (404) e `FORBIDDEN` (400).

### Eventos (admin) - Cortesias

Prefixo `/eventos/admin/:id` (`:id` é o evento). Todas as rotas exigem `AuthGuard -> RolesGuard`, com correspondência exata de papel.

**Roles:** `master`, `diretora_geral`, `gerente_unidade`, `auxiliar_administrativo`.

A escola vem sempre da sessão. Evento de outra escola responde `400` com `code: "FORBIDDEN"` (comportamento do módulo de eventos). As respostas são devolvidas diretamente, sem envelope `{ success, data }`. Payload inválido responde `400` com `{ code: "VALIDATION_ERROR", message: "Dados inválidos", details }`, onde `details` é o resultado de `flatten()` do Zod.

#### GET `/eventos/admin/:id/cortesias`

Lista as cortesias do evento, da mais recente para a mais antiga. Cada item traz `orderId`, `orderNumber`, sessão (`id`, `startsAt`), `rowLabel`, `seatNumber`, `participantName`, `grupo`, `motivo`, `numero` do ingresso, `situacao` (`ATIVA`, `USADA` ou `CANCELADA`), `emitidaPor`, `emitidaEm` e `canceladaEm`.

Erros: `EVENT_NOT_FOUND` (404), `FORBIDDEN` (400).

#### GET `/eventos/admin/:id/sessoes/:sessionId/mapa-admin`

Mapa da sessão com o estado de cada assento, sem exigir evento publicado. Exige mapa `CONFIRMADO`.

Erros: `EVENT_NOT_FOUND` (404), `SESSION_NOT_FOUND` (404), `MAP_NOT_CONFIRMED` (409), `FORBIDDEN` (400).

#### POST `/eventos/admin/:id/cortesias`

Emite um lote de cortesias em uma única transação.

Corpo:

```json
{
  "sessionId": "uuid",
  "chave": "chave-de-idempotencia (8 a 100 caracteres)",
  "grupo": "Professores",
  "motivo": "Convidados da direção",
  "contatoEmail": "opcional@exemplo.com",
  "contatoTelefone": "opcional",
  "assentos": [{ "inventorySeatId": "uuid", "nome": "opcional" }]
}
```

`grupo`: 2 a 200 caracteres. `motivo`: 3 a 500. `assentos`: de 1 a 50, sem repetição. Campos desconhecidos são recusados. Repetir a mesma `chave` não duplica e devolve o resultado da emissão anterior.

Resposta: lista das cortesias emitidas, no mesmo formato da listagem.

Erros: `VALIDATION_ERROR` (400), `EVENT_NOT_FOUND` (404), `SESSION_NOT_FOUND` (404), `MAP_NOT_CONFIRMED` (409), `EVENTO_CANCELADO` (409), `ASSENTOS_INDISPONIVEIS` (409, traz a lista `{ inventorySeatId, rowLabel, seatNumber, motivo }`), `EVENTOS_QR_SECRET_MISSING` (500), `FORBIDDEN` (400).

#### GET `/eventos/admin/:id/cortesias/:orderId/voucher`

Dados do voucher da cortesia no formato `PedidoComIngressos`.

Erros: `CORTESIA_NOT_FOUND` (404), `EVENT_NOT_FOUND` (404), `FORBIDDEN` (400).

#### POST `/eventos/admin/:id/cortesias/:orderId/cancelar`

Cancela uma cortesia e libera o assento. Se já estiver cancelada, responde sucesso sem alterar nada.

Corpo: `{ "motivo": "3 a 500 caracteres" }`. Campos desconhecidos são recusados.

Resposta: a cortesia cancelada, no formato da listagem.

Erros: `VALIDATION_ERROR` (400), `CORTESIA_NOT_FOUND` (404), `CORTESIA_JA_UTILIZADA` (409), `EVENT_NOT_FOUND` (404), `FORBIDDEN` (400).

### Eventos (admin) - Link da portaria

Prefixo `/eventos/admin/:id/check-in` (`:id` é o evento). As rotas exigem `AuthGuard -> RolesGuard`, com correspondência exata de papel (`master`, `diretora_geral`, `gerente_unidade` ou `auxiliar_administrativo`). O evento precisa pertencer à escola da sessão. Há no máximo um link ativo por evento.

As três rotas respondem `{ "link": LinkPortaria | null }`, com `LinkPortaria = { codigo, criadoEm, criadoPorNome, validoAte, vencido }`. O link vale até 6 horas depois do fim da última sessão aceita no check-in; `validoAte` é nulo quando o evento não tem sessão assim, e `vencido` indica que o prazo passou.

#### GET `/eventos/admin/:id/check-in/link`

Devolve o link ativo do evento, vencido ou não, ou `{ "link": null }` quando não há.

#### POST `/eventos/admin/:id/check-in/link`

Gera um link novo e desativa o ativo, se houver. Duas chamadas ao mesmo tempo são serializadas por uma trava na linha do evento.

#### POST `/eventos/admin/:id/check-in/link/desativar`

Desativa o link ativo, se houver, sob a mesma trava. Responde `{ "link": null }`.

Erros das três rotas: `EVENT_NOT_FOUND` (404) e `FORBIDDEN` (400, escola diferente).

### Eventos (público) - Check-in pela portaria

Prefixo `/eventos/portaria/check-in`. Rotas sem login (`@Public`), usadas pelo link da portaria. Cada rota tem limite de 300 requisições por minuto por IP (IP real atrás do proxy).

Cabeçalhos obrigatórios em todas as rotas:

| Cabeçalho | Conteúdo |
|-----------|----------|
| `x-portaria-codigo` | Código do link, o mesmo `codigo` devolvido ao painel |
| `x-portaria-aparelho` | Identificador do celular, no formato `^[A-Za-z0-9_-]{16,64}$` |

O código é conferido antes do aparelho: assinatura, existência e validade, nessa ordem. Depois, as rotas funcionam como as de `/eventos/admin/:id/check-in`, com o evento vindo do link.

| Rota | Função |
|------|--------|
| `GET /eventos/portaria/check-in/sessoes` | Evento e sessões disponíveis para check-in |
| `POST /eventos/portaria/check-in/consultar` | Consulta o ingresso lido |
| `POST /eventos/portaria/check-in/confirmar` | Confirma a entrada |
| `POST /eventos/portaria/check-in/reentrada` | Libera reentrada |
| `POST /eventos/portaria/check-in/entradas/:checkinId/desfazer` | Desfaz uma entrada feita por este celular |
| `GET /eventos/portaria/check-in/minhas-entradas?sessaoId=` | Entradas registradas por este celular na sessão |

Erros:

| Status | Código | Quando |
|--------|--------|--------|
| 404 | `LINK_PORTARIA_INVALIDO` | Código ausente, com assinatura inválida ou inexistente |
| 410 | `LINK_PORTARIA_ENCERRADO` | Link desativado ou vencido |
| 403 | `CHECKIN_DE_OUTRO_APARELHO` | Desfazer entrada feita por outro celular ou por outro link |
| 400 | `VALIDATION_ERROR` | Aparelho, corpo, `checkinId` ou `sessaoId` inválidos |

### Payments

#### POST `/payments/webhook`

Webhook Stripe exposto em produção como `https://www.portalcef.com.br/api/payments/webhook`. Valida `stripe-signature`, registra eventos processados para idempotência e confirma/libera reservas via serviço de pedidos. Retorna `{ received: true, eventId }` mesmo em erros internos para evitar retry infinito.

---

## Exemplos cURL

### Login

```bash
curl -X POST http://localhost:3001/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@essencia.edu.br","password":"senha123"}' \
  -c cookies.txt
```

### Criar Pedido (voucher)

```bash
curl -X POST http://localhost:3001/shop/orders \
  -H "Content-Type: application/json" \
  -d '{
    "schoolId": "uuid-escola",
    "unitId": "uuid-unidade",
    "customerName": "Joao Silva",
    "customerPhone": "11987654321",
    "items": [{ "variantId": "uuid-variante", "studentName": "Maria", "quantity": 2 }]
  }'
```

---

## Workflows

Modulo para protocolos operacionais internos por unidade.

### Permissoes

Todos os usuarios autenticados da unidade acessam modelos publicados e proprias execucoes. Gestao (`master`, `diretora_geral`, `gerente_unidade`, `coordenadora_geral`) gerencia modelos, categorias e todas as execucoes da unidade.

### Endpoints do modulo

- `GET /api/workflows/categorias`
- `POST /api/workflows/categorias`
- `PATCH /api/workflows/categorias/:categoriaId`
- `GET /api/workflows/categorias/:categoriaId/sugestoes`
- `GET /api/workflows/modelos`
- `POST /api/workflows/modelos`
- `GET /api/workflows/modelos/:modeloId`
- `PATCH /api/workflows/modelos/:modeloId`
- `POST /api/workflows/modelos/:modeloId/publicar`
- `POST /api/workflows/modelos/:modeloId/inativar`
- `POST /api/workflows/modelos/:modeloId/duplicar`
- `POST /api/workflows/modelos/:modeloId/execucoes`
- `GET /api/workflows/execucoes`
- `GET /api/workflows/execucoes/:execucaoId`
- `PATCH /api/workflows/execucoes/:execucaoId/titulo`
- `PATCH /api/workflows/execucoes/:execucaoId/etapas/:etapaId`
- `POST /api/workflows/execucoes/:execucaoId/concluir`
- `POST /api/workflows/execucoes/:execucaoId/cancelar`
- `POST /api/workflows/execucoes/:execucaoId/reabrir`
- `POST /api/workflows/execucoes/:execucaoId/anexos`
- `DELETE /api/workflows/execucoes/:execucaoId/anexos/:anexoId`
- `DELETE /api/workflows/execucoes/:execucaoId`

---

## Modulo de Tarefas

Sistema de gerenciamento de tarefas com suporte a criacao automatica (via eventos) e manual.

### Listar Tarefas

**GET** `/api/tarefas`

Lista tarefas do usuario autenticado.

**Query Parameters:**

| Parametro | Tipo | Obrigatorio | Descricao |
|-----------|------|-------------|-----------|
| `status` | string | Nao | Filtro por status: `PENDENTE`, `CONCLUIDA`, `CANCELADA` |
| `prioridade` | string | Nao | Filtro por prioridade: `BAIXA`, `MEDIA`, `ALTA` |
| `tipo` | string | Nao | Tipo de visualizacao: `criadas`, `atribuidas`, `todas` |
| `modulo` | string | Nao | Filtro por modulo: `PLANEJAMENTO`, `CALENDARIO`, etc. |
| `quinzenaId` | string | Nao | Filtro por quinzena especifica |

**Resposta 200 OK:**

```json
{
  "success": true,
  "data": [
    {
      "id": "uuid-tarefa",
      "schoolId": "uuid-escola",
      "unitId": "uuid-unidade",
      "titulo": "Revisar plano de aula da quinzena 2026-01",
      "descricao": "Revisar e aprovar planos pendentes",
      "status": "PENDENTE",
      "prioridade": "ALTA",
      "prazo": "2026-01-25T23:59:59.000Z",
      "criadoPor": "uuid-user-criador",
      "responsavel": "uuid-user-responsavel",
      "tipoOrigem": "AUTOMATICA",
      "createdAt": "2026-01-21T10:00:00.000Z",
      "updatedAt": "2026-01-21T10:00:00.000Z",
      "concluidaEm": null,
      "contextos": [
        {
          "modulo": "PLANEJAMENTO",
          "quinzenaId": "2026-01",
          "etapaId": "uuid-etapa",
          "turmaId": "uuid-turma",
          "professoraId": "uuid-professora"
        }
      ]
    }
  ]
}
```

**Exemplo cURL:**

```bash
curl http://localhost:3001/api/tarefas?status=PENDENTE&tipo=atribuidas \
  -b cookies.txt
```

### Criar Tarefa Manual

**POST** `/api/tarefas`

Cria uma tarefa manualmente. Professoras so podem atribuir tarefas a si mesmas.

**Body:**

```json
{
  "titulo": "Revisar plano de aula",
  "descricao": "Revisar e aprovar planos pendentes da quinzena",
  "prioridade": "ALTA",
  "prazo": "2026-12-31T23:59:59Z",
  "responsavel": "uuid-user-responsavel",
  "contextos": [
    {
      "modulo": "PLANEJAMENTO",
      "quinzenaId": "quinzena-2026-01",
      "etapaId": "uuid-etapa",
      "turmaId": "uuid-turma",
      "professoraId": "uuid-professora"
    }
  ]
}
```

**Validacoes:**

- `prazo` nao pode estar no passado
- Professoras: `responsavel` deve ser igual ao `userId` da sessao
- Gestores: devem fornecer todos os campos do contexto (`modulo`, `quinzenaId`, `etapaId`, `turmaId`, `professoraId`)

**Resposta 201 Created:**

```json
{
  "success": true,
  "data": {
    "id": "uuid-tarefa",
    "titulo": "Revisar plano de aula",
    "status": "PENDENTE",
    "prioridade": "ALTA",
    "prazo": "2026-12-31T23:59:59.000Z",
    "criadoPor": "uuid-user-criador",
    "responsavel": "uuid-user-responsavel",
    "tipoOrigem": "MANUAL",
    "createdAt": "2026-01-21T10:00:00.000Z"
  }
}
```

**Erros:**

| Codigo | Mensagem |
|--------|----------|
| 400 | Prazo nao pode estar no passado |
| 403 | Professora so pode criar tarefas para si mesma |
| 400 | Gestores devem fornecer modulo, quinzenaId, etapaId, turmaId e professoraId em todos os contextos |

**Exemplo cURL:**

```bash
curl -X POST http://localhost:3001/api/tarefas \
  -H "Content-Type: application/json" \
  -b cookies.txt \
  -d '{
    "titulo": "Revisar plano",
    "descricao": "Revisar planos pendentes",
    "prioridade": "ALTA",
    "prazo": "2026-12-31T23:59:59Z",
    "responsavel": "uuid-user",
    "contextos": [
      {
        "modulo": "PLANEJAMENTO",
        "quinzenaId": "2026-01"
      }
    ]
  }'
```

### Buscar Tarefa por ID

**GET** `/api/tarefas/:id`

Busca uma tarefa especifica por ID.

**Path Parameters:**

| Parametro | Tipo | Descricao |
|-----------|------|-----------|
| `id` | string (UUID) | ID da tarefa |

**Resposta 200 OK:**

```json
{
  "success": true,
  "data": {
    "id": "uuid-tarefa",
    "titulo": "Revisar plano de aula",
    "descricao": "Revisar e aprovar planos pendentes",
    "status": "PENDENTE",
    "prioridade": "ALTA",
    "prazo": "2026-01-25T23:59:59.000Z",
    "criadoPor": "uuid-user-criador",
    "responsavel": "uuid-user-responsavel",
    "tipoOrigem": "AUTOMATICA",
    "createdAt": "2026-01-21T10:00:00.000Z",
    "updatedAt": "2026-01-21T10:00:00.000Z",
    "concluidaEm": null,
    "contextos": [...]
  }
}
```

**Resposta 404 Not Found:**

```json
{
  "statusCode": 404,
  "message": "Tarefa nao encontrada"
}
```

### Concluir Tarefa

**PATCH** `/api/tarefas/:id/concluir`

Marca uma tarefa como concluida. Apenas o usuario responsavel pode concluir.

**Path Parameters:**

| Parametro | Tipo | Descricao |
|-----------|------|-----------|
| `id` | string (UUID) | ID da tarefa |

**Resposta 200 OK:**

```json
{
  "success": true,
  "data": {
    "id": "uuid-tarefa",
    "status": "CONCLUIDA",
    "concluidaEm": "2026-01-22T14:30:00.000Z",
    "updatedAt": "2026-01-22T14:30:00.000Z"
  }
}
```

**Erros:**

| Codigo | Mensagem |
|--------|----------|
| 404 | Tarefa nao encontrada |
| 403 | Usuario nao e responsavel pela tarefa |
| 400 | Tarefa ja foi concluida |

**Exemplo cURL:**

```bash
curl -X PATCH http://localhost:3001/api/tarefas/uuid-tarefa/concluir \
  -b cookies.txt
```

### Estatisticas de Tarefas

**GET** `/api/tarefas/stats/resumo`

Retorna estatisticas agregadas das tarefas do usuario.

**Resposta 200 OK:**

```json
{
  "success": true,
  "data": {
    "total": 25,
    "pendentes": 8,
    "concluidas": 15,
    "canceladas": 2,
    "atrasadas": 3,
    "proximasVencer": 2
  }
}
```

**Exemplo cURL:**

```bash
curl http://localhost:3001/api/tarefas/stats/resumo \
  -b cookies.txt
```

---

## Modulo de Historico

Sistema de rastreamento de acoes realizadas em planos de aula.

### Buscar Historico de Plano de Aula

**GET** `/api/plano-aula/:id/historico`

Retorna historico completo de acoes de um plano de aula, ordenado por data (mais recente primeiro).

**Path Parameters:**

| Parametro | Tipo | Descricao |
|-----------|------|-----------|
| `id` | string (UUID) | ID do plano de aula |

**Resposta 200 OK:**

```json
{
  "success": true,
  "data": [
    {
      "id": "uuid-historico-4",
      "planoId": "uuid-plano",
      "userId": "uuid-coordenadora",
      "userName": "Ana Coordenadora",
      "userRole": "coordenadora_geral",
      "acao": "APROVADO_COORDENADORA",
      "statusAnterior": "AGUARDANDO_COORDENADORA",
      "statusNovo": "APROVADO",
      "detalhes": null,
      "createdAt": "2026-01-21T13:00:00.000Z"
    },
    {
      "id": "uuid-historico-3",
      "planoId": "uuid-plano",
      "userId": "uuid-analista",
      "userName": "Joao Analista",
      "userRole": "analista_pedagogico",
      "acao": "APROVADO_ANALISTA",
      "statusAnterior": "AGUARDANDO_ANALISTA",
      "statusNovo": "AGUARDANDO_COORDENADORA",
      "detalhes": null,
      "createdAt": "2026-01-21T12:00:00.000Z"
    },
    {
      "id": "uuid-historico-2",
      "planoId": "uuid-plano",
      "userId": "uuid-professora",
      "userName": "Maria Professora",
      "userRole": "professora",
      "acao": "SUBMETIDO",
      "statusAnterior": "RASCUNHO",
      "statusNovo": "AGUARDANDO_ANALISTA",
      "detalhes": null,
      "createdAt": "2026-01-21T11:00:00.000Z"
    },
    {
      "id": "uuid-historico-1",
      "planoId": "uuid-plano",
      "userId": "uuid-professora",
      "userName": "Maria Professora",
      "userRole": "professora",
      "acao": "CRIADO",
      "statusAnterior": null,
      "statusNovo": "RASCUNHO",
      "detalhes": {
        "observacao": "Plano criado pela professora"
      },
      "createdAt": "2026-01-21T10:00:00.000Z"
    }
  ]
}
```

**Tipos de Acao:**

| Acao | Descricao |
|------|-----------|
| `CRIADO` | Plano de aula criado |
| `SUBMETIDO` | Plano submetido para revisao |
| `APROVADO_ANALISTA` | Plano aprovado pela analista pedagogica |
| `DEVOLVIDO_ANALISTA` | Plano devolvido pela analista para ajustes |
| `APROVADO_COORDENADORA` | Plano aprovado pela coordenadora |
| `DEVOLVIDO_COORDENADORA` | Plano devolvido pela coordenadora para ajustes |

**Exemplo cURL:**

```bash
curl http://localhost:3001/api/plano-aula/uuid-plano/historico \
  -b cookies.txt
```

---

---

## Edicao de Documentos via Word Desktop (SharePoint)

Sistema de edicao de documentos DOC/DOCX via Microsoft Word desktop, usando SharePoint como intermediario.

### Fluxo

1. Usuario solicita edicao via `GET /plano-aula/:id/documentos/:docId/editar-word`
2. API copia arquivo do MinIO para SharePoint (pasta `edicao-temporaria`)
3. Cria link de compartilhamento anonimo com expiracao de 8h por padrao (`SHAREPOINT_EDIT_TTL_HOURS`)
4. Retorna URL `ms-word:ofe|u|...` que abre diretamente no Word desktop
5. Webhook do Microsoft Graph (`POST /webhooks/graph`) sincroniza alteracoes de volta ao MinIO
6. Campos temporarios (`sharepointItemId`, `sharepointEditUrl`, `editandoDesde`) sao limpos apos sincronizacao

### Endpoints de Edicao

#### GET `/plano-aula/:id/documentos/:docId/editar-word`

Gera URL para edicao via Word desktop (SharePoint). Apenas DOC/DOCX.

Acesso: Professora (owner), Analista.

#### POST `/plano-aula/:id/documentos/:docId/atualizar`

Re-upload manual de documento (fallback quando ms-word: nao funciona). Multipart/form-data.

Acesso: Professora (owner), Analista.

#### GET `/plano-aula/:id/documentos/:docId/editor-config`

Retorna configuracao do OnlyOffice para visualizacao somente leitura.

Acesso: Todas as roles do workflow.

#### POST `/webhooks/graph`

Endpoint publico (server-to-server) para notificacoes do Microsoft Graph. Recebe alteracoes de arquivos no SharePoint e sincroniza com MinIO.

**Nota:** Os mesmos endpoints existem para o modulo de provas (`/prova/:id/documentos/:docId/editar-word`, etc).

---

## Plano de Aula - Períodos

Sistema de gerenciamento de períodos de planejamento por etapa educacional.

### Criar Período

**POST** `/api/plano-aula-periodo`

Cria um novo período de planejamento para uma etapa específica.

**Permissões:** Todas as coordenadoras e Gestão (`coordenadora_geral`, `gerente_unidade`, `diretora_geral`)

**Body:**

```json
{
  "etapa": "INFANTIL",
  "descricao": "Tema: Meio Ambiente",
  "dataInicio": "2026-03-01",
  "dataFim": "2026-03-15",
  "dataMaximaEntrega": "2026-02-25"
}
```

**Campos:**

| Campo | Tipo | Obrigatório | Descrição |
|-------|------|-------------|-----------|
| `etapa` | string | Sim | Etapa educacional (BERCARIO, INFANTIL, FUNDAMENTAL_I, etc.) |
| `descricao` | string | Não | Descrição opcional do período (ex: tema da quinzena) |
| `dataInicio` | string (ISO) | Sim | Data de início do período |
| `dataFim` | string (ISO) | Sim | Data de fim do período |
| `dataMaximaEntrega` | string (ISO) | Sim | Data máxima para entrega dos planos |

**Validações:**

- `dataInicio` deve ser anterior a `dataFim`
- `dataMaximaEntrega` deve ser anterior a `dataInicio`
- Não pode haver sobreposição de períodos para a mesma etapa
- Coordenadoras e Gestão podem criar períodos para qualquer etapa da unidade

**Resposta 201 Created:**

```json
{
  "success": true,
  "data": {
    "id": "uuid-periodo",
    "unitId": "uuid-unidade",
    "etapa": "INFANTIL",
    "descricao": "Tema: Meio Ambiente",
    "dataInicio": "2026-03-01T00:00:00.000Z",
    "dataFim": "2026-03-15T23:59:59.000Z",
    "dataMaximaEntrega": "2026-02-25T23:59:59.000Z",
    "createdAt": "2026-01-27T10:00:00.000Z",
    "updatedAt": "2026-01-27T10:00:00.000Z"
  }
}
```

**Erros:**

| Código | Mensagem |
|--------|----------|
| 400 | Data de início deve ser anterior à data de fim |
| 400 | Data máxima de entrega deve ser anterior à data de início |
| 400 | Já existe um período conflitante para esta etapa |
| 403 | Usuário sem permissão para criar períodos |

**Exemplo cURL:**

```bash
curl -X POST http://localhost:3001/api/plano-aula-periodo \
  -H "Content-Type: application/json" \
  -b cookies.txt \
  -d '{
    "etapa": "INFANTIL",
    "descricao": "Tema: Meio Ambiente",
    "dataInicio": "2026-03-01",
    "dataFim": "2026-03-15",
    "dataMaximaEntrega": "2026-02-25"
  }'
```

### Listar Períodos

**GET** `/api/plano-aula-periodo`

Lista todos os períodos da unidade do usuário autenticado.

**Permissões:** Todos os usuários autenticados

**Resposta 200 OK:**

```json
{
  "success": true,
  "data": [
    {
      "id": "uuid-periodo-1",
      "unitId": "uuid-unidade",
      "etapa": "INFANTIL",
      "descricao": "Tema: Meio Ambiente",
      "dataInicio": "2026-03-01T00:00:00.000Z",
      "dataFim": "2026-03-15T23:59:59.000Z",
      "dataMaximaEntrega": "2026-02-25T23:59:59.000Z",
      "createdAt": "2026-01-27T10:00:00.000Z",
      "updatedAt": "2026-01-27T10:00:00.000Z"
    },
    {
      "id": "uuid-periodo-2",
      "unitId": "uuid-unidade",
      "etapa": "FUNDAMENTAL_I",
      "descricao": "Tema: História do Brasil",
      "dataInicio": "2026-03-01T00:00:00.000Z",
      "dataFim": "2026-03-15T23:59:59.000Z",
      "dataMaximaEntrega": "2026-02-25T23:59:59.000Z",
      "createdAt": "2026-01-27T11:00:00.000Z",
      "updatedAt": "2026-01-27T11:00:00.000Z"
    }
  ]
}
```

**Exemplo cURL:**

```bash
curl http://localhost:3001/api/plano-aula-periodo \
  -b cookies.txt
```

### Buscar Período por ID

**GET** `/api/plano-aula-periodo/:id`

Busca um período específico por ID.

**Permissões:** Todos os usuários autenticados

**Path Parameters:**

| Parâmetro | Tipo | Descrição |
|-----------|------|-----------|
| `id` | string (UUID) | ID do período |

**Resposta 200 OK:**

```json
{
  "success": true,
  "data": {
    "id": "uuid-periodo",
    "unitId": "uuid-unidade",
    "etapa": "INFANTIL",
    "descricao": "Tema: Meio Ambiente",
    "dataInicio": "2026-03-01T00:00:00.000Z",
    "dataFim": "2026-03-15T23:59:59.000Z",
    "dataMaximaEntrega": "2026-02-25T23:59:59.000Z",
    "createdAt": "2026-01-27T10:00:00.000Z",
    "updatedAt": "2026-01-27T10:00:00.000Z"
  }
}
```

**Resposta 404 Not Found:**

```json
{
  "statusCode": 404,
  "message": "Período não encontrado"
}
```

**Validações:**

- Período deve pertencer à unidade do usuário (tenant isolation)

**Exemplo cURL:**

```bash
curl http://localhost:3001/api/plano-aula-periodo/uuid-periodo \
  -b cookies.txt
```

### Buscar Períodos de uma Turma

**GET** `/api/plano-aula-periodo/turma/:turmaId`

Busca períodos filtrados pela etapa de uma turma específica.

**Permissões:** Professoras + Coordenadoras

**Path Parameters:**

| Parâmetro | Tipo | Descrição |
|-----------|------|-----------|
| `turmaId` | string (UUID) | ID da turma |

**Resposta 200 OK:**

```json
{
  "success": true,
  "data": [
    {
      "id": "uuid-periodo",
      "unitId": "uuid-unidade",
      "etapa": "INFANTIL",
      "descricao": "Tema: Meio Ambiente",
      "dataInicio": "2026-03-01T00:00:00.000Z",
      "dataFim": "2026-03-15T23:59:59.000Z",
      "dataMaximaEntrega": "2026-02-25T23:59:59.000Z",
      "createdAt": "2026-01-27T10:00:00.000Z",
      "updatedAt": "2026-01-27T10:00:00.000Z"
    }
  ]
}
```

**Resposta 404 Not Found:**

```json
{
  "statusCode": 404,
  "message": "Turma não encontrada"
}
```

**Validações:**

- Turma deve pertencer à unidade do usuário (tenant isolation)
- Retorna apenas períodos da etapa correspondente à turma

**Exemplo cURL:**

```bash
curl http://localhost:3001/api/plano-aula-periodo/turma/uuid-turma \
  -b cookies.txt
```

### Editar Período

**PUT** `/api/plano-aula-periodo/:id`

Edita um período existente.

**Permissões:** Todas as coordenadoras e Gestão (`coordenadora_geral`, `gerente_unidade`, `diretora_geral`)

**Path Parameters:**

| Parâmetro | Tipo | Descrição |
|-----------|------|-----------|
| `id` | string (UUID) | ID do período |

**Body (campos opcionais):**

```json
{
  "descricao": "Tema: Meio Ambiente e Sustentabilidade",
  "dataInicio": "2026-03-01",
  "dataFim": "2026-03-15",
  "dataMaximaEntrega": "2026-02-25"
}
```

**Validações:**

- Mesmas validações do POST
- Coordenadoras podem editar períodos de qualquer etapa da unidade
- Proteção contra edição de datas de períodos em andamento ou finalizados

**Resposta 200 OK:**

```json
{
  "success": true,
  "data": {
    "id": "uuid-periodo",
    "unitId": "uuid-unidade",
    "etapa": "INFANTIL",
    "descricao": "Tema: Meio Ambiente e Sustentabilidade",
    "dataInicio": "2026-03-01T00:00:00.000Z",
    "dataFim": "2026-03-15T23:59:59.000Z",
    "dataMaximaEntrega": "2026-02-25T23:59:59.000Z",
    "createdAt": "2026-01-27T10:00:00.000Z",
    "updatedAt": "2026-01-27T15:00:00.000Z"
  }
}
```

**Erros:**

| Código | Mensagem |
|--------|----------|
| 404 | Período não encontrado |
| 403 | Usuário sem permissão para editar períodos |
| 400 | Não é possível editar datas de período em andamento |

**Exemplo cURL:**

```bash
curl -X PUT http://localhost:3001/api/plano-aula-periodo/uuid-periodo \
  -H "Content-Type: application/json" \
  -b cookies.txt \
  -d '{
    "descricao": "Tema: Meio Ambiente e Sustentabilidade"
  }'
```

### Excluir Período

**DELETE** `/api/plano-aula-periodo/:id`

Exclui um período. Bloqueado se houver planos de aula vinculados.

**Permissões:** Todas as coordenadoras e Gestão (`coordenadora_geral`, `gerente_unidade`, `diretora_geral`)

**Path Parameters:**

| Parâmetro | Tipo | Descrição |
|-----------|------|-----------|
| `id` | string (UUID) | ID do período |

**Resposta 204 No Content**

(Sem body)

**Erros:**

| Código | Mensagem |
|--------|----------|
| 404 | Período não encontrado |
| 403 | Usuário sem permissão para excluir períodos |
| 400 | Não é possível excluir período com planos vinculados |

**Validações:**

- Período deve pertencer à unidade do usuário (tenant isolation)
- Coordenadoras podem excluir períodos de qualquer etapa da unidade
- Bloqueado se existirem planos de aula vinculados ao período

**Exemplo cURL:**

```bash
curl -X DELETE http://localhost:3001/api/plano-aula-periodo/uuid-periodo \
  -b cookies.txt
```

---

## Referencias

- [Arquitetura do Sistema](./ARCHITECTURE.md)
- [Database Schema](./DATABASE.md)
- [Seguranca e RBAC](./SECURITY.md)
- [Modulo de Loja](./MODULO_LOJA.md)
