# Pedidos pagos no painel do evento — Plano de implementação

> **Para agentes:** SUB-SKILL OBRIGATÓRIA: use superpowers:subagent-driven-development (recomendado) ou superpowers:executing-plans para implementar este plano tarefa por tarefa. Os passos usam checkbox (`- [ ]`) para acompanhamento.

**Objetivo:** a aba "Pedidos" do evento lista os pedidos pagos, encontra o comprador por qualquer dado que ele lembre, gera o voucher idêntico ao da página pública (baixar ou compartilhar) e permite corrigir o e-mail e o telefone com auditoria.

**Arquitetura:** a API ganha `EventosPedidosAdminService` e `EventosPedidosAdminController` no módulo de eventos. A montagem do `PedidoComIngressos` sai do serviço público e vira uma função compartilhada (`montarPedidoComIngressos`). O painel ganha a pasta `features/eventos/pedidos/`: o cliente da API, a busca pura, o voucher, o cartão, o formulário de correção e o painel. O PDF usa o gerador já compartilhado em `@essencia/components/eventos/pdf-ingresso`.

**Stack:** NestJS 10 + Drizzle (API, jest com banco falso sobre `test/db-jest-shim.ts`), Next.js 15 + React (painel, vitest + Testing Library), zod (`@essencia/shared/schemas`), jsPDF (`@essencia/components`).

**Spec:** `docs/superpowers/specs/2026-12-03-eventos-pedidos-painel-design.md`

## Restrições globais

- Código de domínio, comentários, mensagens de erro e commits em português do Brasil.
- Trabalhe num worktree, na branch `feat/eventos-pedidos-painel` criada a partir da `main`. Não troque a branch de `/var/www/essencia`, que é a origem do deploy de produção.
- Rotas novas: `@Controller("eventos/admin/:id")`, `@UseGuards(AuthGuard, RolesGuard)`, `@ExactRoles()`, `@Roles(...EVENTOS_ADMIN_ROLES)`, igual a `EventosCortesiasController`. Todo método do serviço começa carregando o evento e chamando `assertSchoolScope(actor, event.schoolId)` (de `./eventos.service`).
- Pedidos considerados: `origin = "VENDA"` e `status` em `["CONFIRMADO", "USADO"]`. Ingressos listados: `status` em `["EMITIDO", "USADO"]`.
- Pedido fora dessas regras, de outro evento ou inexistente: `NotFoundException({ code: "ORDER_NOT_FOUND", message: "Pedido não encontrado" })`.
- Auditoria da correção: `action: "CONTATO_ALTERADO"`, `resourceType: "evento_pedido"`, `resourceId` = id do pedido, `reason` = motivo, `metadata: { antes: { email, phone }, depois: { email, phone } }`.
- Sem migration. O deploy é o normal, sem `--migrar`.
- O painel nunca acessa o banco. As chamadas vão para `/eventos-admin/api/eventos/admin/${eventId}/...`, que já repassa GET e PATCH para a API.
- Datas na tela em pt-BR. A data e hora da sessão usam `formatarDataHoraExtenso` (`@essencia/shared/eventos/datas`). Valores usam `formatarValorIngresso` e números de ingresso usam `formatarNumeroIngresso` (`@essencia/shared/eventos/ingresso`).
- Textos fixos da tela, exatamente assim:
  - menu: "Pedidos";
  - placeholder da busca: "Buscar por nome, aluna, e-mail, telefone, pedido ou ingresso";
  - contador: "N de M pedidos pagos";
  - botões: "Baixar PDF", "Compartilhar", "Corrigir contato";
  - campo do formulário: "Motivo";
  - selo do ingresso: "Usado";
  - enquanto gera o PDF: "Preparando…";
  - erro ao carregar: "Não foi possível carregar os pedidos.", com o botão "Tentar de novo";
  - evento sem pedidos: "Nenhum pedido pago neste evento ainda.";
  - busca sem resultado: "Nenhum pedido encontrado para «busca»." (com o texto digitado);
  - erro no PDF: "Não foi possível gerar o PDF. Tente de novo.";
  - aviso depois do download no lugar do compartilhamento: "O PDF foi baixado. Anexe o arquivo na conversa do WhatsApp.".
- A API lê `@essencia/shared` e `@essencia/db` pelo `dist`. Depois de mudar tipos ou schemas, rode `pnpm --filter @essencia/shared --filter @essencia/db build` antes do jest da API.
- Typecheck e lint rodam com `--concurrency=1` e nunca ao mesmo tempo que o jest da API, por falta de memória no servidor.

## Comandos de teste

| Pacote | Comando (a partir da raiz do worktree) |
|--------|----------------------------------------|
| API | `cd services/api && NODE_OPTIONS=--experimental-vm-modules npx jest <caminho do spec>` |
| shared | `pnpm --filter @essencia/shared test -- <caminho relativo ao pacote>` |
| components | `pnpm --filter @essencia/components test -- <caminho relativo ao pacote>` |
| painel | `pnpm --filter @essencia/eventos-admin test -- <caminho relativo ao app>` |

## Foco da revisão

Entradas que a spec implica, mas que nenhum teste óbvio cobriria. Cada linha tem um teste na tarefa dona do código.

1. **Pedido sem nome, e-mail ou telefone** (pedidos antigos têm essas colunas nulas): a busca e a ordenação não quebram, o pedido vai para o fim da lista e o cartão mostra "—". Testes nas Tarefas 7 e 10.
2. **Telefone com código do país de um lado só** ("+55 34 99999-1234" contra "34999991234" gravado, e o contrário): o pedido é encontrado. Teste na Tarefa 7.
3. **Número de pedido ou de ingresso digitado com hífen, espaço ou minúsculas** ("abcd-2345" para "ABCD2345"): o pedido é encontrado. Teste na Tarefa 7.
4. **Clique repetido em "Baixar PDF" ou "Compartilhar" enquanto o PDF é gerado**: só uma geração acontece. Teste na Tarefa 10.
5. **Ingresso pedido individualmente que não está no voucher** (reemitido entre a lista e o clique): erro claro no cartão, sem PDF vazio. Teste na Tarefa 8.

---

### Tarefa 1: Tipos, schema e ação de auditoria

**Arquivos:**
- Modificar: `packages/shared/src/types/eventos.ts` (perto de `IngressoDaAluna`)
- Modificar: `packages/shared/src/schemas/eventos.ts`
- Modificar: `packages/db/src/schema/eventos.ts` (`eventoAuditoriaAcaoEnum`)
- Criar teste: `packages/shared/src/schemas/eventos-pedidos-admin.test.ts`

**Interfaces:**
- Produz: `PedidoAdminResumo` e `IngressoPedidoAdmin`, exatamente como na seção "API" da spec. Também produz `corrigirContatoPedidoSchema` e `type CorrigirContatoPedidoInput = z.infer<typeof corrigirContatoPedidoSchema>`, além de `"CONTATO_ALTERADO"` em `eventoAuditoriaAcaoEnum`.

- [ ] **Passo 1: escrever o teste do schema, que deve falhar**

```typescript
import { describe, expect, it } from "vitest";
import { corrigirContatoPedidoSchema } from "./eventos";

const valido = { email: " Ana@Exemplo.com ", phone: " (34) 99999-1234 ", motivo: " e-mail digitado errado " };

describe("corrigirContatoPedidoSchema", () => {
  it("aceita e apara os campos", () => {
    expect(corrigirContatoPedidoSchema.parse(valido)).toEqual({ email: "Ana@Exemplo.com", phone: "(34) 99999-1234", motivo: "e-mail digitado errado" });
  });
  it.each([
    ["motivo ausente", { ...valido, motivo: undefined }],
    ["motivo curto", { ...valido, motivo: " ab " }],
    ["e-mail inválido", { ...valido, email: "ana@" }],
    ["telefone curto", { ...valido, phone: "1234567" }],
    ["campo extra", { ...valido, buyerName: "Outra" }],
  ])("recusa %s", (_caso, corpo) => {
    expect(corrigirContatoPedidoSchema.safeParse(corpo).success).toBe(false);
  });
});
```

- [ ] **Passo 2: rodar e confirmar a falha**

Rode: `pnpm --filter @essencia/shared test -- src/schemas/eventos-pedidos-admin.test.ts`
Esperado: FALHA (`corrigirContatoPedidoSchema` não existe).

- [ ] **Passo 3: implementar**

Implemente o schema com os limites da spec: e-mail até 320, telefone de 8 a 30 e motivo de 3 a 500, com `trim` e `.strict()`. Acrescente os dois tipos e `"CONTATO_ALTERADO"` no fim do enum de auditoria.

- [ ] **Passo 4: rodar o teste, o build dos pacotes e o typecheck do shared**

Rode: `pnpm --filter @essencia/shared test -- src/schemas/eventos-pedidos-admin.test.ts && pnpm --filter @essencia/shared --filter @essencia/db build && pnpm --filter @essencia/shared typecheck`
Esperado: PASSA, e o build termina sem erro.

- [ ] **Passo 5: commit**

```bash
git add packages/shared/src packages/db/src/schema/eventos.ts
git commit -m "feat(eventos): tipos e schema dos pedidos no painel"
```

---

### Tarefa 2: Montagem compartilhada do voucher

**Arquivos:**
- Modificar: `services/api/src/modules/eventos/montar-pedido-ingressos.ts`
- Modificar: `services/api/src/modules/eventos/eventos-public-sales.service.ts` (`pedidoResult`, `obterIngressos`)
- Teste: `services/api/src/modules/eventos/montar-pedido-ingressos.spec.ts`
- Teste (regressão): `services/api/src/modules/eventos/eventos-public-sales.service.spec.ts`

**Interfaces:**
- Produz:
  - `export type PedidoCarregado`: a linha de `evento_pedidos` mais `event`, `session` e `location` (opcional), no formato que `getOrder` devolve hoje.
  - `export async function montarPedidoPublico(db: any, order: PedidoCarregado): Promise<PedidoPublicoResult>`: o corpo atual de `pedidoResult` sem a checagem de publicação.
  - `export async function montarPedidoComIngressos(db: any, order: PedidoCarregado): Promise<PedidoComIngressos>`: `montarPedidoPublico` mais `buyerName`, `event` e `tickets`, como o retorno atual de `obterIngressos`. Os `tickets` só vêm quando `order.status` é `CONFIRMADO` ou `USADO`; nos outros casos, `[]`.
- A ordem das consultas não muda: primeiro os itens (com `orderBy`), depois os ingressos. O helper `ingressosPublicosDb` do spec público depende dessa ordem.

- [ ] **Passo 1: escrever os testes que devem falhar, em `montar-pedido-ingressos.spec.ts`**

Crie um banco falso cuja primeira consulta devolve os itens e a segunda devolve os ingressos, com `orderBy` encadeável:
- `it("monta o pedido de um evento pausado com oferta, cupom e valor pago")`: com `event.status = "PAUSADO"` e `session.status = "ENCERRADA"`, o resultado tem `orderNumber`, `appliedCoupon` igual a `order.couponSnapshot`, `couponDiscountCents`, `buyerName`, `event.locationName` vindo de `location.name` e `tickets[0].priceCents` igual ao `totalPriceCents` do item.
- `it("não devolve ingressos de pedido não pago")`: com `status = "RESERVADO"`, `tickets` é `[]`.

- [ ] **Passo 2: rodar e confirmar a falha**

Rode: `cd services/api && NODE_OPTIONS=--experimental-vm-modules npx jest src/modules/eventos/montar-pedido-ingressos.spec.ts`
Esperado: FALHA (`montarPedidoComIngressos` não exportado).

- [ ] **Passo 3: extrair as funções**

`pedidoResult` mantém só a checagem de `PUBLICADO`/`PUBLICADA` e chama `montarPedidoPublico`. `obterIngressos` mantém a checagem do token e de publicação e devolve `montarPedidoComIngressos(this.db, order)`.

- [ ] **Passo 4: rodar os dois specs**

Rode: `cd services/api && NODE_OPTIONS=--experimental-vm-modules npx jest src/modules/eventos/montar-pedido-ingressos.spec.ts src/modules/eventos/eventos-public-sales.service.spec.ts src/modules/eventos/eventos-public.controller.spec.ts`
Esperado: PASSA, inclusive todos os testes antigos de `obterIngressos`, `consultarPedido` e `meus ingressos`.

- [ ] **Passo 5: commit**

```bash
git add services/api/src/modules/eventos/montar-pedido-ingressos.ts services/api/src/modules/eventos/montar-pedido-ingressos.spec.ts services/api/src/modules/eventos/eventos-public-sales.service.ts
git commit -m "refactor(eventos): compartilhar a montagem do pedido com ingressos"
```

---

### Tarefa 3: Serviço do painel: lista e voucher

**Arquivos:**
- Criar: `services/api/src/modules/eventos/eventos-pedidos-admin.service.ts`
- Teste: `services/api/src/modules/eventos/eventos-pedidos-admin.service.spec.ts`

**Interfaces:**
- Consome: `montarPedidoComIngressos` e `PedidoCarregado` (Tarefa 2), `PedidoAdminResumo` e `IngressoPedidoAdmin` (Tarefa 1), `assertSchoolScope`.
- Produz:
  - `@Injectable() class EventosPedidosAdminService { constructor(private readonly database: DatabaseService) }`
  - `listar(eventId: string, actor: EventoActor): Promise<PedidoAdminResumo[]>`
  - `obterVoucher(eventId: string, orderId: string, actor: EventoActor): Promise<PedidoComIngressos>`
  - `protected carregarEvento(db: any, eventId: string, actor: EventoActor): Promise<void>`: 404 `EVENT_NOT_FOUND` e escopo da escola, como em `EventosAlunasService`.
  - `protected resumos(db: any, eventId: string, orderId?: string): Promise<PedidoAdminResumo[]>`: uma consulta a partir de `eventoIngressos` com `innerJoin` em `eventoPedidos`, `eventoParticipantes`, `eventoItensPedido`, `eventoTiposIngresso`, `eventoInventarioAssentos`, `eventoMapaAssentos` e `eventoSessoes`, agrupada por pedido. O `where` usa `and(eq(eventoPedidos.eventId, eventId), eq(eventoPedidos.origin, "VENDA"), inArray(eventoPedidos.status, ["CONFIRMADO", "USADO"]), inArray(eventoIngressos.status, ["EMITIDO", "USADO"]))`, mais `eq(eventoPedidos.id, orderId)` quando houver `orderId`. O `ticketTypeName` segue a mesma regra de `montarIngressosDoPedido`: `pricingEvidence.pacote.nomeTipo`, senão o nome do tipo. A Tarefa 4 reutiliza este método.

- [ ] **Passo 1: escrever os testes que devem falhar**

Use um banco falso no estilo de `FakeAlunasDb` (`eventos-alunas.service.spec.ts`): o predicado `casa` avalia `and`/`eq`/`inArray`, e `vender(...)` acrescenta linhas. Casos:
- `it("lista só pedidos de venda pagos deste evento, com os ingressos agrupados")`: um pedido com dois ingressos aparece uma vez, com `ingressos.length === 2`, `studentName`, `rowLabel` e `sessionStartsAt`. Cortesia, `RESERVADO`, `CANCELADO` e pedido do `event-2` ficam de fora.
- `it("deixa de fora ingressos reemitidos, revogados e cancelados")`.
- `it("recusa evento de outra escola")`: espera `response.code === "FORBIDDEN"` (`assertSchoolScope` lança `BadRequestException` com esse código).
- `it("voucher funciona com o evento pausado e repassa o pedido carregado")`: o banco falso devolve `{ order, event: { status: "PAUSADO" }, session, location }`. Faça `jest.mock("./montar-pedido-ingressos", ...)` só para `montarPedidoComIngressos` e verifique que ele recebe `{ ...order, event, session, location }` e que o resultado é repassado.
- `it.each(["CORTESIA origem", "RESERVADO", "outro evento"])("voucher responde 404 para %s")`: `response.code === "ORDER_NOT_FOUND"`.

- [ ] **Passo 2: rodar e confirmar a falha**

Rode: `cd services/api && NODE_OPTIONS=--experimental-vm-modules npx jest src/modules/eventos/eventos-pedidos-admin.service.spec.ts`
Esperado: FALHA (o módulo não existe).

- [ ] **Passo 3: implementar `listar`, `obterVoucher`, `carregarEvento` e `resumos`**

`obterVoucher` carrega o pedido com `select({ order: eventoPedidos, event: eventos, session: eventoSessoes, location: eventoLocais })`, fazendo `innerJoin` no evento e na sessão e `leftJoin` em `eventoLocais` por `eventoSessoes.locationId`. O filtro é por `id` e `eventId`; a origem e o status são conferidos no código.

- [ ] **Passo 4: rodar e confirmar que passa**

Rode o mesmo comando do Passo 2. Esperado: PASSA.

- [ ] **Passo 5: commit**

```bash
git add services/api/src/modules/eventos/eventos-pedidos-admin.service.ts services/api/src/modules/eventos/eventos-pedidos-admin.service.spec.ts
git commit -m "feat(eventos): listar pedidos pagos e gerar voucher no painel"
```

---

### Tarefa 4: Serviço do painel: corrigir contato

**Arquivos:**
- Modificar: `services/api/src/modules/eventos/eventos-pedidos-admin.service.ts`
- Teste: `services/api/src/modules/eventos/eventos-pedidos-admin.service.spec.ts`

**Interfaces:**
- Consome: `resumos`, `carregarEvento` (Tarefa 3) e `CorrigirContatoPedidoInput` (Tarefa 1).
- Produz: `corrigirContato(eventId: string, orderId: string, input: CorrigirContatoPedidoInput, actor: EventoActor): Promise<PedidoAdminResumo>`.

- [ ] **Passo 1: escrever os testes que devem falhar**

Estenda o banco falso com `transaction`, `update().set().where()`, `insert().values()` e registro de `.for("update")`. Casos:
- `it("grava o contato normalizado e a auditoria na mesma transação")`:
  - entrada `{ email: " Ana@Exemplo.COM ", phone: "34 99999-1234", motivo: "e-mail errado" }`;
  - o pedido fica com `buyerEmail = "ana@exemplo.com"` e `buyerPhone = "34 99999-1234"`;
  - a auditoria tem `action: "CONTATO_ALTERADO"`, `resourceType: "evento_pedido"`, `actorId`, `actorRole`, `sessionId`, `reason: "e-mail errado"` e `metadata: { antes: { email: "velho@x.com", phone: "3499990000" }, depois: { email: "ana@exemplo.com", phone: "34 99999-1234" } }`;
  - a leitura do pedido usou `for("update")`;
  - o retorno é o resumo com o contato novo.
- `it("não grava nada quando o contato normalizado é igual ao atual")`: nenhum `update` e nenhum `insert`.
- `it.each(["cortesia", "RESERVADO", "outro evento"])("recusa %s com 404")`: nenhum `update` e nenhum `insert`.
- `it("não toca nas tabelas de cupom nem de tokens")`: os `update` e `insert` registrados só atingem `eventoPedidos` e `eventoAuditorias`.

- [ ] **Passo 2: rodar e confirmar a falha**

Rode: `cd services/api && NODE_OPTIONS=--experimental-vm-modules npx jest src/modules/eventos/eventos-pedidos-admin.service.spec.ts`
Esperado: FALHA (`corrigirContato` não existe).

- [ ] **Passo 3: implementar `corrigirContato`**

Tudo dentro de `this.db.transaction`. A ordem é:
1. `carregarEvento(tx, ...)`;
2. ler o pedido com `.for("update")` e conferir as regras;
3. normalizar: e-mail com `trim().toLowerCase()` e telefone com `trim()`;
4. comparar com os valores atuais;
5. se mudou, fazer o `update` (com `updatedAt: new Date()`) e o `insert` em `eventoAuditorias`;
6. devolver `(await this.resumos(tx, eventId, orderId))[0]`.

- [ ] **Passo 4: rodar e confirmar que passa**

Rode o mesmo comando do Passo 2. Esperado: PASSA.

- [ ] **Passo 5: commit**

```bash
git add services/api/src/modules/eventos/eventos-pedidos-admin.service.ts services/api/src/modules/eventos/eventos-pedidos-admin.service.spec.ts
git commit -m "feat(eventos): corrigir contato do pedido com auditoria"
```

---

### Tarefa 5: Controller e registro no módulo

**Arquivos:**
- Criar: `services/api/src/modules/eventos/eventos-pedidos-admin.controller.ts`
- Modificar: `services/api/src/modules/eventos/eventos.module.ts`
- Teste: `services/api/src/modules/eventos/eventos-pedidos-admin.controller.spec.ts`

**Interfaces:**
- Consome: `EventosPedidosAdminService` (Tarefas 3 e 4) e `corrigirContatoPedidoSchema` (Tarefa 1).
- Produz as rotas:
  - `listar`: `@Get("pedidos")`;
  - `voucher`: `@Get("pedidos/:orderId/voucher")`;
  - `corrigirContato`: `@Patch("pedidos/:orderId/contato")`.

  O corpo é validado com a mesma função `validar` de `eventos-alunas.controller.ts`, que lança 400 `VALIDATION_ERROR`.

- [ ] **Passo 1: escrever o teste que deve falhar, no molde de `eventos-alunas.controller.spec.ts`**

- `it("declara prefixo, guards na ordem e papéis administrativos")`: `path` igual a `"eventos/admin/:id"`, `__guards__` igual a `[AuthGuard, RolesGuard]`, `roles` igual a `[...EVENTOS_ADMIN_ROLES]` e `roles:exact` igual a `true`.
- `it("mapeia método e caminho das três rotas")`: `listar` → `[0, "pedidos"]`, `voucher` → `[0, "pedidos/:orderId/voucher"]` e `corrigirContato` → `[4, "pedidos/:orderId/contato"]` (4 é PATCH em `RequestMethod`).
- `it("repassa evento, pedido, corpo validado e ator")`: o corpo `{ email: " a@b.com ", phone: " 34999991234 ", motivo: " erro " }` chega ao serviço já aparado.
- `it("recusa corpo sem motivo com VALIDATION_ERROR")`.

- [ ] **Passo 2: rodar e confirmar a falha**

Rode: `cd services/api && NODE_OPTIONS=--experimental-vm-modules npx jest src/modules/eventos/eventos-pedidos-admin.controller.spec.ts`
Esperado: FALHA.

- [ ] **Passo 3: implementar o controller e registrar o controller e o serviço em `EventosModule`**

- [ ] **Passo 4: rodar o spec, a suíte de eventos e o typecheck da API**

Rode: `cd services/api && NODE_OPTIONS=--experimental-vm-modules npx jest src/modules/eventos && pnpm --filter @essencia/api typecheck`
Esperado: PASSA, sem erros de tipo.

- [ ] **Passo 5: commit**

```bash
git add services/api/src/modules/eventos/eventos-pedidos-admin.controller.ts services/api/src/modules/eventos/eventos-pedidos-admin.controller.spec.ts services/api/src/modules/eventos/eventos.module.ts
git commit -m "feat(eventos): rotas de pedidos no painel administrativo"
```

---

### Tarefa 6: `baixarArquivo` no gerador de PDF

**Arquivos:**
- Modificar: `packages/components/src/eventos/pdf-ingresso.ts`
- Teste: `packages/components/src/eventos/pdf-ingresso.test.ts`

**Interfaces:**
- Produz: `export function baixarArquivo(arquivo: File): void`. É o trecho de download que hoje está dentro de `compartilharOuBaixar`; essa função passa a chamá-lo.

- [ ] **Passo 1: escrever o teste que deve falhar**

`it("baixarArquivo cria um link com o nome do arquivo, clica e remove")`: espione `document.createElement("a")`, `URL.createObjectURL` e `URL.revokeObjectURL`. Verifique `link.download === "ingresso.pdf"`, que houve um clique, que o link não ficou no `document.body` e que a URL foi revogada.

- [ ] **Passo 2: rodar e confirmar a falha**

Rode: `pnpm --filter @essencia/components test -- src/eventos/pdf-ingresso.test.ts`
Esperado: FALHA (`baixarArquivo` não exportado).

- [ ] **Passo 3: extrair `baixarArquivo`**

- [ ] **Passo 4: rodar e confirmar que passa**

Rode o mesmo comando. Esperado: PASSA, inclusive os testes antigos de `compartilharOuBaixar`.

- [ ] **Passo 5: commit**

```bash
git add packages/components/src/eventos/pdf-ingresso.ts packages/components/src/eventos/pdf-ingresso.test.ts
git commit -m "refactor(eventos): expor o download do PDF do ingresso"
```

---

### Tarefa 7: Painel: cliente da API e busca

**Arquivos:**
- Criar: `apps/eventos-admin/features/eventos/pedidos/api-pedidos.ts`
- Criar: `apps/eventos-admin/features/eventos/pedidos/filtrar-pedidos.ts`
- Testes: `apps/eventos-admin/features/eventos/pedidos/api-pedidos.test.ts` e `apps/eventos-admin/features/eventos/pedidos/filtrar-pedidos.test.ts`

**Interfaces:**
- Consome: `PedidoAdminResumo`, `PedidoComIngressos` e `CorrigirContatoPedidoInput` (Tarefa 1).
- Produz:
  - `listarPedidos(eventId: string): Promise<PedidoAdminResumo[]>`
  - `obterVoucherPedido(eventId: string, orderId: string): Promise<PedidoComIngressos>`
  - `corrigirContatoPedido(eventId: string, orderId: string, input: CorrigirContatoPedidoInput): Promise<PedidoAdminResumo>`

    As três usam `respostaApi` de `../conferencia/api-mapas`, no padrão de `api-cortesias.ts`, e a mensagem de erro da API chega à tela.
  - `filtrarPedidos(pedidos: PedidoAdminResumo[], busca: string): PedidoAdminResumo[]`
  - `ordenarPedidos(pedidos: PedidoAdminResumo[]): PedidoAdminResumo[]`: não altera a lista de entrada.

- [ ] **Passo 1: escrever os testes que devem falhar**

`api-pedidos.test.ts`: com `fetch` simulado, verifique para cada função a URL (`/eventos-admin/api/eventos/admin/ev-1/pedidos`, `.../pedidos/p-1/voucher` e `.../pedidos/p-1/contato`), o método (`PATCH` na correção), `credentials: "include"` e o corpo JSON. Verifique também que um erro `{ success: false, error: { message: "Pedido não encontrado" } }` vira exceção com essa mensagem.

`filtrar-pedidos.test.ts` (fixture com três pedidos, um deles com `buyerName`, `buyerEmail` e `buyerPhone` nulos):
- `it("encontra pelo nome do comprador sem acento e sem maiúsculas")`: "joao" encontra "João Peçanha".
- `it("encontra pelo participante, pela aluna e pelo e-mail em maiúsculas")`.
- `it("encontra por número de pedido e de ingresso com hífen, espaço ou minúsculas")`: "abcd-2345" encontra o ingresso `ABCD2345`; "ped 0001" encontra o pedido `PED0001`.
- `it("encontra por telefone formatado ou pelos 4 últimos dígitos")`: "(34) 99999-1234" e "1234" encontram `34999991234`.
- `it("encontra telefone com código do país de um lado só")`: "+55 34 99999-1234" encontra `34999991234`, e "34999991234" encontra `+5534999991234`.
- `it("não usa a regra de telefone com menos de 4 dígitos")`: "12" não encontra pelo telefone.
- `it("busca vazia ou só com espaços devolve todos")`.
- `it("pedido sem contato não quebra a busca")`.
- `it("ordena em pt-BR com acentos no lugar certo e sem nome no fim")`: a ordem é "Álvaro", "Bruna", "Érica", e o pedido sem nome fica por último. O desempate é pelo número do pedido.

- [ ] **Passo 2: rodar e confirmar a falha**

Rode: `pnpm --filter @essencia/eventos-admin test -- features/eventos/pedidos/api-pedidos.test.ts features/eventos/pedidos/filtrar-pedidos.test.ts`
Esperado: FALHA.

- [ ] **Passo 3: implementar**

Regras de normalização de `filtrarPedidos`:
- texto: `normalize("NFD")`, sem diacríticos, em minúsculas e aparado;
- números de pedido e de ingresso: só letras e dígitos, em maiúsculas;
- telefone: só dígitos e sem o prefixo `55` quando sobrarem 12 dígitos ou mais, nos dois lados. A regra só entra com 4 dígitos ou mais na busca.

`ordenarPedidos` usa `localeCompare(…, "pt-BR", { sensitivity: "base" })`.

- [ ] **Passo 4: rodar e confirmar que passa**

Rode o mesmo comando do Passo 2. Esperado: PASSA.

- [ ] **Passo 5: commit**

```bash
git add apps/eventos-admin/features/eventos/pedidos
git commit -m "feat(eventos): cliente da API e busca dos pedidos no painel"
```

---

### Tarefa 8: Painel: voucher em PDF

**Arquivos:**
- Criar: `apps/eventos-admin/features/eventos/pedidos/voucher-pedido.ts`
- Teste: `apps/eventos-admin/features/eventos/pedidos/voucher-pedido.test.ts`

**Interfaces:**
- Consome: `obterVoucherPedido` (Tarefa 7), `baixarArquivo` (Tarefa 6), `compartilharOuBaixar`, `gerarPdfIngressos` e `nomeArquivoIngresso` (`@essencia/components/eventos/pdf-ingresso`) e `carregarArteAdmin` (`../cortesias/baixar-voucher`).
- Produz:
  - `baixarVoucher(eventId: string, orderId: string, numero?: string): Promise<void>`
  - `compartilharVoucherPedido(eventId: string, orderId: string, numero?: string): Promise<"compartilhado" | "baixado" | "cancelado">`: devolve `"cancelado"` quando o compartilhamento lança `AbortError`; outros erros são repassados.
  - Sem `numero`: todos os `tickets`, com `nomeArquivoIngresso(pedido)`. Com `numero`: só o ingresso daquele número, com `nomeArquivoIngresso(pedido, ingresso)`. Se o número não estiver no voucher, lança `Error("Ingresso não encontrado no pedido")`.

- [ ] **Passo 1: escrever os testes que devem falhar, no molde de `cortesias/baixar-voucher.test.ts`**

- `it("baixa o pedido inteiro com variante INGRESSO sem chamar navigator.share")`.
- `it("baixa só o ingresso escolhido")`: `gerarPdfIngressos` recebe `[ingresso]`, e o nome do arquivo usa o ingresso.
- `it("compartilha e informa quando caiu no download")`: com `canShare` falso, o retorno é `"baixado"`.
- `it("cancelar a folha de compartilhamento não é erro")`: `share` rejeita com `new DOMException("x", "AbortError")` e o retorno é `"cancelado"`.
- `it("ingresso ausente no voucher lança erro sem gerar PDF")`: `gerarPdfIngressos` não é chamado.

- [ ] **Passo 2: rodar e confirmar a falha**

Rode: `pnpm --filter @essencia/eventos-admin test -- features/eventos/pedidos/voucher-pedido.test.ts`
Esperado: FALHA.

- [ ] **Passo 3: implementar** com `gerarPdfIngressos(pedido, ingressos, { carregarArte: carregarArteAdmin, variante: "INGRESSO" })`.

- [ ] **Passo 4: rodar e confirmar que passa**

Rode o mesmo comando. Esperado: PASSA.

- [ ] **Passo 5: commit**

```bash
git add apps/eventos-admin/features/eventos/pedidos/voucher-pedido.ts apps/eventos-admin/features/eventos/pedidos/voucher-pedido.test.ts
git commit -m "feat(eventos): baixar e compartilhar o voucher do pedido no painel"
```

---

### Tarefa 9: Painel: formulário de correção do contato

**Arquivos:**
- Criar: `apps/eventos-admin/features/eventos/pedidos/corrigir-contato.tsx`
- Teste: `apps/eventos-admin/features/eventos/pedidos/corrigir-contato.test.tsx` (`// @vitest-environment jsdom`)

**Interfaces:**
- Consome: `corrigirContatoPedido` (Tarefa 7) e `corrigirContatoPedidoSchema` (Tarefa 1).
- Produz: `CorrigirContato(props: { eventId: string; pedido: PedidoAdminResumo; aoSalvar: (atualizado: PedidoAdminResumo) => void; aoCancelar: () => void }): React.JSX.Element`. Os campos têm os rótulos "E-mail", "Telefone" e "Motivo", e os botões são "Salvar correção" e "Cancelar".

- [ ] **Passo 1: escrever os testes que devem falhar**

- `it("abre com e-mail e telefone atuais e motivo vazio")`.
- `it("envia os três campos e chama aoSalvar com o pedido devolvido")`.
- `it("não envia sem motivo e mostra a mensagem de validação")`: `corrigirContatoPedido` não é chamado.
- `it("mostra o erro da API e mantém o que foi digitado")`: rejeição com `Error("Pedido não encontrado")`.
- `it("desabilita Salvar enquanto envia")`.

- [ ] **Passo 2: rodar e confirmar a falha**

Rode: `pnpm --filter @essencia/eventos-admin test -- features/eventos/pedidos/corrigir-contato.test.tsx`
Esperado: FALHA.

- [ ] **Passo 3: implementar** o formulário com validação por `corrigirContatoPedidoSchema.safeParse` antes do envio.

- [ ] **Passo 4: rodar e confirmar que passa**

Rode o mesmo comando. Esperado: PASSA.

- [ ] **Passo 5: commit**

```bash
git add apps/eventos-admin/features/eventos/pedidos/corrigir-contato.tsx apps/eventos-admin/features/eventos/pedidos/corrigir-contato.test.tsx
git commit -m "feat(eventos): formulário de correção do contato do pedido"
```

---

### Tarefa 10: Painel: cartão, página e menu

**Arquivos:**
- Criar: `apps/eventos-admin/features/eventos/pedidos/cartao-pedido.tsx`
- Criar: `apps/eventos-admin/features/eventos/pedidos/painel-pedidos.tsx`
- Modificar: `apps/eventos-admin/app/eventos/[id]/pedidos/page.tsx`
- Modificar: `apps/eventos-admin/features/eventos/workspace-shell.tsx` (bloco que acrescenta itens depois de `mapa`)
- Testes: `apps/eventos-admin/features/eventos/pedidos/painel-pedidos.test.tsx` e `apps/eventos-admin/features/eventos/workspace-shell.test.tsx`

**Interfaces:**
- Consome: `listarPedidos` (Tarefa 7), `filtrarPedidos` e `ordenarPedidos` (Tarefa 7), `baixarVoucher` e `compartilharVoucherPedido` (Tarefa 8) e `CorrigirContato` (Tarefa 9).
- Produz:
  - `CartaoPedido(props: { eventId: string; pedido: PedidoAdminResumo; aoAtualizar: (pedido: PedidoAdminResumo) => void }): React.JSX.Element`: o estado de "Preparando…", o aviso e o erro do PDF ficam dentro do cartão.
  - `PainelPedidos(props: { eventId: string }): React.JSX.Element`
  - A página renderiza `<PainelPedidos eventId={id} />`.
  - No menu, `{ key: "pedidos", label: "Pedidos", href: \`/eventos/${eventId}/pedidos\`, state: "NAO_INICIADO", semEstado: true }` entra logo depois de "Alunas convidadas".

- [ ] **Passo 1: escrever os testes que devem falhar**

`painel-pedidos.test.tsx` (jsdom; simule `./api-pedidos` e `./voucher-pedido`):
- `it("lista em ordem alfabética e mostra o contador")`: "3 de 3 pedidos pagos", depois "1 de 3 pedidos pagos" ao buscar.
- `it("mostra o cartão completo")`:
  - número do pedido, data da sessão por `formatarDataHoraExtenso`, valor por `formatarValorIngresso`, e-mail e telefone;
  - o ingresso com número formatado, participante, aluna e lugar "A12";
  - o selo "Usado" só no ingresso usado.
- `it("pedido sem contato mostra —")`.
- `it("estados de vazio e de busca sem resultado")`: "Nenhum pedido pago neste evento ainda." e "Nenhum pedido encontrado para «xyz».".
- `it("erro ao carregar oferece Tentar de novo e recarrega")`.
- `it("Baixar PDF do pedido e de um ingresso chamam baixarVoucher com e sem número")`.
- `it("Compartilhar que caiu no download mostra o aviso do WhatsApp")`.
- `it("Compartilhar cancelado não mostra aviso nem erro")`: `compartilharVoucherPedido` resolve `"cancelado"`.
- `it("clique repetido enquanto prepara gera um PDF só")`: dois cliques seguidos em "Baixar PDF" com a promessa pendente, o que resulta numa única chamada, com os botões mostrando "Preparando…" e desabilitados.
- `it("erro no PDF aparece só no cartão afetado")`.
- `it("correção salva substitui o cartão pelo pedido devolvido")`.

`workspace-shell.test.tsx`: `it("mostra Pedidos logo depois de Alunas convidadas, sem rótulo de estado")`, no mesmo molde do teste existente de Cortesias.

- [ ] **Passo 2: rodar e confirmar a falha**

Rode: `pnpm --filter @essencia/eventos-admin test -- features/eventos/pedidos/painel-pedidos.test.tsx features/eventos/workspace-shell.test.tsx`
Esperado: FALHA.

- [ ] **Passo 3: implementar** o cartão, o painel, a página e o item do menu.

- [ ] **Passo 4: rodar a suíte do painel**

Rode: `pnpm --filter @essencia/eventos-admin test`
Esperado: PASSA, sem regressão nos testes existentes.

- [ ] **Passo 5: commit**

```bash
git add apps/eventos-admin
git commit -m "feat(eventos): aba Pedidos no painel do evento"
```

---

### Tarefa 11: Verificação final

**Arquivos:**
- Modificar: `docs/superpowers/specs/2026-12-03-eventos-pedidos-painel-design.md` (linha de status)

- [ ] **Passo 1: lint e typecheck, em sequência e sem o jest rodando**

Rode: `pnpm turbo lint --concurrency=1 && pnpm turbo typecheck --concurrency=1`
Esperado: os dois terminam sem erros.

- [ ] **Passo 2: suítes afetadas, uma de cada vez**

Rode: `pnpm --filter @essencia/shared --filter @essencia/db build && pnpm turbo test --filter=@essencia/api --concurrency=1`
Depois rode: `pnpm --filter @essencia/components test && pnpm --filter @essencia/eventos-admin test && pnpm --filter @essencia/shared test`
Esperado: todas passam. Se aparecer "SIGKILL" no jest, confira `dmesg | grep -i "killed process"` e rode de novo sozinho.

- [ ] **Passo 3: marcar a spec como implementada**

Troque a linha de status por `**Status:** implementado em <data> na branch \`feat/eventos-pedidos-painel\``.

- [ ] **Passo 4: commit**

```bash
git add docs/superpowers/specs/2026-12-03-eventos-pedidos-painel-design.md
git commit -m "docs(eventos): marca spec dos pedidos no painel como implementada"
```
