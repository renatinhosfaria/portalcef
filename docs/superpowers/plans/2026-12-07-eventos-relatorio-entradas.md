# Entradas na portaria no relatório de vendas — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mostrar no relatório de vendas do evento, na tela e no PDF, quantos ingressos já entraram na porta e a presença, por sessão e no total.

**Architecture:** `montarRelatorioVendas` passa a calcular `entraram` e `presenca` a partir do status dos ingressos, que já vem em `dados.ingressos`. Não há consulta, rota nem migration nova. No painel, só `visaoVendas` muda: ela ganha dois cartões e o bloco "Entradas na portaria". A tela e o PDF já desenham cartões e blocos de forma genérica.

**Tech Stack:** TypeScript, NestJS (jest + ts-jest), Next.js 15 (vitest), `@react-pdf/renderer`, pnpm + Turborepo.

**Spec:** `docs/superpowers/specs/2026-12-07-eventos-relatorio-entradas-design.md`

## Global Constraints

- Código, testes, comentários e commits em português do Brasil.
- Textos exatos: cartões "Entraram" e "Presença"; bloco "Entradas na portaria"; colunas "Sessão", "Ingressos", "Entraram", "Não entraram", "Presença"; linha "Total"; texto vazio "Nenhum ingresso emitido até agora.".
- Ingressos de uma sessão = `vendidos + cortesias`, com as regras que a tabela "Por sessão" já usa. Entraram = os ingressos com status `USADO` entre esses. Presença = `entraram ÷ ingressos`, de 0 a 1, e 0 quando não há ingresso.
- Sem migration, sem rota nova, sem consulta nova e sem mudança de permissão. O relatório financeiro e a tabela "Por sessão" não mudam.
- TDD: o teste é escrito e falha antes do código.
- Antes de cada commit: `pnpm turbo lint --concurrency=1 && pnpm turbo typecheck --concurrency=1`. Nunca rodar typecheck junto com o jest da API, por causa da memória do servidor.
- O jest da API lê `@essencia/shared` pelo `dist`. Depois de mudar os tipos, rodar `pnpm --filter @essencia/shared build`.
- Commits terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- Ingresso `USADO` de pedido não pago (expirado ou cancelado): não conta em "Entraram". O teste está na Tarefa 1.
- Sessão cancelada que ainda tem ingresso válido: aparece com os próprios números, sem quebrar o total. O teste está na Tarefa 1 (S3 do teste de sessões canceladas).
- Evento com sessões e nenhum ingresso: o bloco mostra o texto vazio e não tem linha de total. O teste está na Tarefa 2.
- Sessão sem ingresso entre duas sessões com ingresso: fica fora do bloco, e a ordem das outras se mantém. O teste está na Tarefa 2.
- Presença de 100%: aparece "100%", com "Não entraram" igual a "0". O teste está na Tarefa 2.

---

### Task 1: Cálculo das entradas na API

**Files:**
- Modify: `packages/shared/src/types/eventos.ts` (interface `RelatorioVendasEvento`)
- Modify: `services/api/src/modules/eventos/relatorios-evento.ts` (`montarRelatorioVendas`)
- Test: `services/api/src/modules/eventos/relatorios-evento.spec.ts`
- Test: `services/api/test/eventos-relatorios.integracao.ts` (linha 108)
- Modify: `apps/eventos-admin/features/eventos/relatorios/exemplos-relatorio.ts` (só para o tipo novo compilar)

**Interfaces:**
- Produces: `RelatorioVendasEvento.resumo.entraram: number`, `RelatorioVendasEvento.resumo.presenca: number` (0 a 1), e em cada item de `RelatorioVendasEvento.sessoes`: `entraram: number`, `presenca: number` (0 a 1).

- [ ] **Step 1: Atualizar as asserções existentes e escrever os testes novos em `relatorios-evento.spec.ts`**

Asserções existentes que passam a incluir os campos novos:
- Cenário base (`monta o relatório de vendas do cenário`): `r.resumo` com `entraram: 1, presenca: 1 / 6`. `r.sessoes[0]` com `entraram: 1, presenca: 0.25` (o ingresso `USADO` de P2). `r.sessoes[1]` com `entraram: 0, presenca: 0`.
- Sessões canceladas: `r.resumo` com `entraram: 1, presenca: 1 / 7`. S3 com `entraram: 0, presenca: 0`. S4 com `entraram: 0, presenca: 0`.
- Evento sem vendas: `r.resumo` com `entraram: 0, presenca: 0`, e `Number.isFinite` também para cada `presenca`.

Testes novos, no `describe("montarRelatorioVendas")`:

```typescript
it("conta como entrada o ingresso usado de venda e de cortesia, e não o emitido", () => {
  const dados = cenario();
  dados.ingressos.find((i) => i.orderId === "P4")!.status = "USADO"; // cortesia em S2
  const r = montarRelatorioVendas(dados, AGORA);
  expect(r.sessoes[1]).toMatchObject({ vendidos: 1, cortesias: 1, entraram: 1, presenca: 0.5 });
  expect(r.resumo).toMatchObject({ entraram: 2, presenca: 2 / 6 });
});

it("ingressos reemitidos, revogados e cancelados não entram na conta das entradas", () => {
  const dados = cenario();
  dados.ingressos.push(
    { orderId: "P1", ticketTypeId: "inteira", status: "REVOGADO" },
    { orderId: "P1", ticketTypeId: "inteira", status: "CANCELADO" },
  );
  const r = montarRelatorioVendas(dados, AGORA);
  expect(r.sessoes[0]).toMatchObject({ vendidos: 4, entraram: 1, presenca: 0.25 });
});

it("ingresso usado de pedido não pago não conta como entrada", () => {
  const dados = cenario();
  dados.ingressos.push({ orderId: "P5", ticketTypeId: "inteira", status: "USADO" }); // P5 está EXPIRADO, em S2
  const r = montarRelatorioVendas(dados, AGORA);
  expect(r.sessoes[1]).toMatchObject({ vendidos: 1, cortesias: 1, entraram: 0, presenca: 0 });
  expect(r.resumo).toMatchObject({ entraram: 1, presenca: 1 / 6 });
});
```

- [ ] **Step 2: Rodar o teste e ver falhar**

Run: `cd services/api && NODE_OPTIONS=--experimental-vm-modules npx jest src/modules/eventos/relatorios-evento.spec.ts`
Expected: FAIL. As asserções com `entraram` e `presenca` falham, porque os campos não existem.

- [ ] **Step 3: Implementar**

- Em `RelatorioVendasEvento` (`packages/shared/src/types/eventos.ts`), acrescentar `entraram: number` e `presenca: number; // 0 a 1` ao `resumo` e a cada item de `sessoes`.
- Em `montarRelatorioVendas`, contar `entraram` por sessão como os ingressos `USADO` entre `ingressosVendidos` e `ingressosCortesia` daquela sessão, pela sessão do pedido (`contarPorSessao`). Calcular `presenca` com a mesma proteção de `calcularOcupacao`: 0 quando o divisor é 0. No resumo, `entraram` é a soma das sessões, e `presenca` usa `ingressosVendidos.length + ingressosCortesia.length`.
- Em `exemplos-relatorio.ts`, acrescentar os campos para o tipo compilar: `resumo` com `entraram: 1, presenca: 1 / 6`; S1 com `entraram: 1, presenca: 0.25`; S2 com `entraram: 0, presenca: 0`.
- Na linha 108 de `services/api/test/eventos-relatorios.integracao.ts`, o `toEqual` do resumo ganha `entraram: 1, presenca: 1 / 6`. O cenário do banco tem o mesmo ingresso `USADO` de P2.

- [ ] **Step 4: Rodar os testes e ver passar**

Run: `pnpm --filter @essencia/shared build && cd services/api && NODE_OPTIONS=--experimental-vm-modules npx jest src/modules/eventos/relatorios-evento.spec.ts src/modules/eventos/eventos-relatorios`
Expected: PASS, sem falhas.

Run: `./scripts/testar-concorrencia-eventos.sh eventos-relatorios`
Expected: PASS na integração com Postgres descartável (precisa de Docker).

- [ ] **Step 5: Lint, typecheck e commit**

Run: `pnpm turbo lint --concurrency=1 && pnpm turbo typecheck --concurrency=1`
Expected: todas as tarefas com sucesso.

```bash
git add packages/shared/src/types/eventos.ts services/api/src/modules/eventos/relatorios-evento.ts services/api/src/modules/eventos/relatorios-evento.spec.ts services/api/test/eventos-relatorios.integracao.ts apps/eventos-admin/features/eventos/relatorios/exemplos-relatorio.ts
git commit -m "feat(eventos): entradas e presença no cálculo do relatório de vendas"
```

### Task 2: Cartões e bloco "Entradas na portaria" no painel

**Files:**
- Modify: `apps/eventos-admin/features/eventos/relatorios/visao-relatorio.ts` (`visaoVendas`)
- Test: `apps/eventos-admin/features/eventos/relatorios/visao-relatorio.test.ts`
- Test: `apps/eventos-admin/features/eventos/relatorios/documento-relatorio.test.tsx`

**Interfaces:**
- Consumes: `RelatorioVendasEvento.resumo.entraram`, `.resumo.presenca`, `.sessoes[].entraram`, `.sessoes[].presenca` (Tarefa 1). `exemploVendas` já traz esses campos.

- [ ] **Step 1: Escrever os testes em `visao-relatorio.test.ts`**

Atualizar `monta o cabeçalho e os cartões`:

```typescript
expect(visao.cartoes.map((c) => [c.rotulo, c.valor])).toEqual([
  ["Pedidos pagos", "4"], ["Ingressos vendidos", "5"], ["Cortesias", "1"], ["Lugares à venda", "12"], ["Lugares livres", "5"], ["Ocupação", "50%"],
  ["Entraram", "1"], ["Presença", "16,7%"],
]);
expect(visao.blocos.map((b) => b.titulo)).toEqual(["Por sessão", "Entradas na portaria", "Por tipo de ingresso", "Cupons e pacotes"]);
```

Testes novos, no `describe("visaoVendas")`:

```typescript
it("monta o bloco de entradas na portaria com total", () => {
  const b = bloco(visao, "Entradas na portaria");
  expect(b.colunas).toEqual(["Sessão", "Ingressos", "Entraram", "Não entraram", "Presença"]);
  expect(b.linhas).toEqual([
    ["07/12/2026 às 19:00", "4", "1", "3", "25%"],
    ["08/12/2026 às 19:00", "2", "0", "2", "0%"],
  ]);
  expect(b.total).toEqual(["Total", "6", "1", "5", "16,7%"]);
});

it("sessão sem ingresso fica fora do bloco de entradas", () => {
  const vazia = { ...exemploVendas.sessoes[0]!, sessionId: "S0", startsAt: "2026-12-06T22:00:00.000Z", vendidos: 0, cortesias: 0, entraram: 0, presenca: 0 };
  const r: RelatorioVendasEvento = { ...exemploVendas, sessoes: [exemploVendas.sessoes[0]!, vazia, exemploVendas.sessoes[1]!] };
  expect(bloco(visaoVendas(r), "Entradas na portaria").linhas.map((l) => l[0])).toEqual(["07/12/2026 às 19:00", "08/12/2026 às 19:00"]);
});

it("presença de 100% mostra zero em não entraram", () => {
  const s = { ...exemploVendas.sessoes[0]!, entraram: 4, presenca: 1 };
  const r: RelatorioVendasEvento = { ...exemploVendas, sessoes: [s], resumo: { ...exemploVendas.resumo, entraram: 4, presenca: 1 } };
  expect(bloco(visaoVendas(r), "Entradas na portaria").linhas[0]).toEqual(["07/12/2026 às 19:00", "4", "4", "0", "100%"]);
});

it("sem ingressos, o bloco de entradas fica vazio e sem total", () => {
  const sessoes = exemploVendas.sessoes.map((s) => ({ ...s, vendidos: 0, cortesias: 0, entraram: 0, presenca: 0 }));
  const r: RelatorioVendasEvento = { ...exemploVendas, sessoes, resumo: { ...exemploVendas.resumo, ingressosVendidos: 0, cortesias: 0, entraram: 0, presenca: 0 } };
  const b = bloco(visaoVendas(r), "Entradas na portaria");
  expect(b).toMatchObject({ linhas: [], vazio: "Nenhum ingresso emitido até agora." });
  expect(b.total).toBeUndefined();
});
```

Em `documento-relatorio.test.tsx`, teste novo:

```typescript
it("o PDF de vendas leva o bloco de entradas na portaria", () => {
  const texto = JSON.stringify(DocumentoRelatorio({ visao: visaoVendas(exemploVendas) }));
  expect(texto).toContain("Entradas na portaria");
  expect(texto).toContain("Não entraram");
});
```

- [ ] **Step 2: Rodar os testes e ver falhar**

Run: `pnpm --filter @essencia/eventos-admin exec vitest run --environment node features/eventos/relatorios`
Expected: FAIL nos testes de cartões, do bloco de entradas e do PDF.

- [ ] **Step 3: Implementar em `visaoVendas`**

- Acrescentar os cartões `{ rotulo: "Entraram", valor: numero(r.resumo.entraram) }` e `{ rotulo: "Presença", valor: formatarPercentual(r.resumo.presenca) }` depois de "Ocupação", sem `detalhe`. Na tela, o `detalhe` é um selo de aviso.
- Inserir o bloco "Entradas na portaria" entre "Por sessão" e "Por tipo de ingresso":
  - linhas: as sessões de `r.sessoes`, na mesma ordem, com `vendidos + cortesias > 0`. Cada linha tem `formatarDataHora(startsAt)`, ingressos, `entraram`, ingressos − `entraram` e `formatarPercentual(presenca)`;
  - total, só quando houver linha: `["Total", ingressosVendidos + cortesias do resumo, resumo.entraram, a diferença, formatarPercentual(resumo.presenca)]`;
  - `vazio: "Nenhum ingresso emitido até agora."`.

- [ ] **Step 4: Rodar os testes e ver passar**

Run: `pnpm --filter @essencia/eventos-admin exec vitest run --environment node features/eventos/relatorios`
Expected: PASS, sem falhas.

- [ ] **Step 5: Lint, typecheck, suíte do painel e commit**

Run: `pnpm turbo lint --concurrency=1 && pnpm turbo typecheck --concurrency=1 && pnpm --filter @essencia/eventos-admin test`
Expected: tudo com sucesso.

```bash
git add apps/eventos-admin/features/eventos/relatorios/visao-relatorio.ts apps/eventos-admin/features/eventos/relatorios/visao-relatorio.test.ts apps/eventos-admin/features/eventos/relatorios/documento-relatorio.test.tsx
git commit -m "feat(eventos): entradas na portaria no relatório de vendas do painel"
```

Depois da Tarefa 2, a spec muda de status para "implementado em 2026-12-07 na branch `feat/eventos-relatorio-entradas`", no mesmo commit ou num commit `docs(eventos)` separado.
