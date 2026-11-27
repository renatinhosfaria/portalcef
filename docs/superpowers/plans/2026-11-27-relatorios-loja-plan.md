# Relatórios da loja com filtros por período Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implementar relatórios reais de vendas, estoque e interesse no `loja-admin`, filtrados por período.

**Architecture:** Criar um serviço de relatórios no módulo `shop` com consultas separadas e escopo de tenant, exposto por três rotas administrativas. A página existente `/relatorios` manterá a aba de pré-venda e passará a consultar cada relatório ao aplicar o intervalo selecionado.

**Tech Stack:** NestJS, Drizzle ORM, PostgreSQL, Next.js App Router, React, Vitest, Jest.

**Spec:** `docs/superpowers/specs/2026-11-27-relatorios-loja-design.md`

## Global Constraints

- Comunicação, domínio, comentários e documentação em português do Brasil.
- Apps nunca acessam o banco diretamente. As consultas ficam na API HTTP.
- O escopo de escola e unidade vem da sessão e segue `AuthGuard → RolesGuard → TenantGuard`.
- Vendas usam `shop_orders.paidAt` como data do período.
- O intervalo informado é inclusivo para `startDate` e `endDate`.
- A aba de pré-venda existente continua funcionando.

## Review Focus

- Pedido criado antes do período e pago dentro dele deve aparecer em vendas, enquanto pedido pago fora deve ficar de fora.
- `startDate` posterior a `endDate` ou data inválida deve gerar erro de validação.
- Usuário de unidade não pode receber dados de outra unidade, mesmo com datas válidas.
- Período sem dados deve retornar totais zerados e listas vazias, sem erro.
- Alterar o filtro deve consultar novamente apenas o relatório da aba ativa e refletir o período na tela.

### Task 1: Contrato de datas e testes dos relatórios

**Files:**
- Create: `services/api/src/modules/shop/dto/report-filters.dto.ts`
- Create: `services/api/src/modules/shop/shop-reports.service.ts`
- Test: `services/api/src/modules/shop/shop-reports.service.spec.ts`
- Modify: `services/api/src/modules/shop/dto/index.ts`

**Interfaces:**
- Consumes: `ShopTenantScope`, tabelas `shopOrders`, `shopOrderItems`, `shopInventoryLedger`, `shopInventory`, `shopInterestRequests`, `shopInterestItems`, `shopProductVariants`, `shopProducts`.
- Produces: `ShopReportsService.getSalesReport(filters, scope)`, `getInventoryReport(filters, scope)`, `getInterestReport(filters, scope)`.

- [ ] **Step 1: Write failing service tests** para filtrar vendas por `paidAt`, agregar estoque por movimentação e agregar interesse por variante, incluindo período vazio e escopo de unidade.
- [ ] **Step 2: Run `pnpm --filter @essencia/api test -- shop-reports.service.spec.ts`** e confirmar falha pela ausência do serviço e dos contratos.
- [ ] **Step 3: Implementar `ReportFiltersDto`** com `startDate` e `endDate` em `YYYY-MM-DD`, validação de data e ordem, e um helper interno para converter o intervalo em início inclusivo e fim exclusivo.
- [ ] **Step 4: Implementar as três consultas mínimas no `ShopReportsService`**, retornando totais e agrupamentos definidos na especificação, usando apenas condições Drizzle parametrizadas.
- [ ] **Step 5: Rodar o teste específico** e confirmar aprovação.

### Task 2: Endpoints administrativos e isolamento de tenant

**Files:**
- Modify: `services/api/src/modules/shop/shop-admin.controller.ts`
- Test: `services/api/src/modules/shop/shop-admin.controller.spec.ts`
- Modify: `services/api/src/modules/shop/shop.module.ts`

**Interfaces:**
- Consumes: `ReportFiltersDto` e `ShopReportsService` da Task 1.
- Produces: `GET /shop/admin/reports/sales`, `GET /shop/admin/reports/inventory`, `GET /shop/admin/reports/interest`.

- [ ] **Step 1: Criar testes de controller** para os três endpoints, propagando query dates, aplicando o escopo da sessão e rejeitando período inválido.
- [ ] **Step 2: Rodar `pnpm --filter @essencia/api test -- shop-admin.controller.spec.ts`** e confirmar falha antes da implementação.
- [ ] **Step 3: Registrar `ShopReportsService` no módulo** e adicionar os endpoints ao controller com os mesmos roles administrativos dos demais relatórios da loja.
- [ ] **Step 4: Implementar respostas `{ success: true, data }`** e tratamento consistente de `BadRequestException` para filtros inválidos.
- [ ] **Step 5: Rodar os testes do controller e do serviço** e confirmar aprovação.

### Task 3: Contratos de rota no `loja-admin`

**Files:**
- Create: `apps/loja-admin/app/api/shop/admin/reports/sales/route.ts`
- Create: `apps/loja-admin/app/api/shop/admin/reports/inventory/route.ts`
- Create: `apps/loja-admin/app/api/shop/admin/reports/interest/route.ts`
- Test: `apps/loja-admin/__tests__/reports-routes.test.ts`

**Interfaces:**
- Consumes: endpoints da Task 2 através de `apiFetch`.
- Produces: rotas Next.js que repassam `startDate` e `endDate` e preservam status e payload da API.

- [ ] **Step 1: Escrever testes de rota** verificando repasse das datas, método GET e propagação de erro.
- [ ] **Step 2: Rodar `pnpm --filter @essencia/loja-admin test -- reports-routes.test.ts`** e confirmar falha pelas rotas ausentes.
- [ ] **Step 3: Implementar as três rotas** seguindo o padrão de `app/api/shop/admin/dashboard/route.ts`.
- [ ] **Step 4: Rodar os testes de rota** e confirmar aprovação.

### Task 4: Tela de relatórios com filtros e dados reais

**Files:**
- Modify: `apps/loja-admin/app/relatorios/page.tsx`
- Modify: `apps/loja-admin/__tests__/relatorios-page.test.tsx`

**Interfaces:**
- Consumes: rotas da Task 3 e endpoint existente de pré-venda.
- Produces: filtros de período, cards e tabelas para vendas, estoque e interesse.

- [ ] **Step 1: Atualizar os testes da página** para confirmar valores padrão do mês corrente, chamadas com query string, estado vazio, erro e renderização das três tabelas.
- [ ] **Step 2: Rodar `pnpm --filter @essencia/loja-admin test -- relatorios-page.test.tsx`** e confirmar falhas dos novos comportamentos.
- [ ] **Step 3: Implementar estado de período** com início e fim, validação no formulário e carregamento sob demanda da aba ativa.
- [ ] **Step 4: Implementar os componentes de resumo** para vendas, estoque e interesse usando os contratos reais retornados pela API.
- [ ] **Step 5: Preservar pré-venda**, incluindo seu tratamento de erro e sua consulta atual.
- [ ] **Step 6: Rodar o teste da página** e confirmar aprovação.

### Task 5: Verificação integrada e qualidade

**Files:**
- Modify: arquivos das Tasks 1 a 4 somente se a verificação encontrar incompatibilidades.

- [ ] **Step 1: Rodar os testes específicos da API e do `loja-admin`.**
- [ ] **Step 2: Rodar `pnpm turbo lint && pnpm turbo typecheck`.**
- [ ] **Step 3: Rodar `pnpm turbo test` e registrar qualquer falha preexistente separadamente.**
- [ ] **Step 4: Revisar diff, contratos, escopo de tenant e comportamento da aba de pré-venda antes de concluir.**

