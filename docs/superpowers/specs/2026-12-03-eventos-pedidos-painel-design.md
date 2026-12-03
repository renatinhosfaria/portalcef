# Pedidos pagos no painel do evento — Design

**Data:** 2026-12-03
**Status:** implementado em 2026-12-03 na branch `feat/eventos-pedidos-painel`
**Contexto:** compradores de ingressos reclamam que não lembram o número do pedido, o e-mail nem o telefone usados na compra. O administrativo da escola pediu acesso a esses ingressos dentro do evento, no Portal CEF, para encaminhar os vouchers.

## Intenção

Hoje, quem esqueceu os dados da compra fica sem saída: a página pública "Meus ingressos" exige o e-mail e, junto, o telefone ou o número do pedido. A escola também não tem como ajudar, porque o painel não mostra os pedidos vendidos.

A aba "Pedidos" do evento passa a listar os pedidos pagos, com uma busca que encontra o comprador pelo que ele lembrar. Dali a escola baixa ou compartilha pelo WhatsApp o mesmo voucher que o comprador receberia e, quando o contato foi digitado errado, corrige o e-mail e o telefone do pedido.

Sucesso é: a secretaria acha o pedido em segundos a partir do nome do responsável, da criança ou da aluna; o PDF enviado entra no check-in como o original; e toda correção de contato fica registrada com autor, motivo e valores antigos.

## Decisões tomadas com o Renato

| Tema | Decisão |
|------|---------|
| Entrega do voucher | A escola baixa o PDF ou compartilha pelo WhatsApp, como nas cortesias. O sistema não envia nada. |
| Pedidos listados | Só os pagos (`CONFIRMADO` e `USADO`) de venda. Cortesias continuam na aba própria. |
| Correção de contato | Permitida para e-mail e telefone, com motivo obrigatório e registro na auditoria. O nome não é editável. |
| Abordagem | Implementar a aba "Pedidos" do evento (abordagem A), com busca, voucher e correção. |
| Busca | Um campo único: nome do comprador, de quem vai assistir ou da aluna, e-mail, telefone, número do pedido ou do ingresso. |
| Ações | "Baixar PDF" e "Compartilhar" por pedido (todos os ingressos num arquivo) e por ingresso. |
| Voucher | Idêntico ao da página pública, com o mesmo QR code e o mesmo valor. Nada é reemitido. |

Suposições minhas, não contestadas:
- os perfis com acesso são os de `EVENTOS_ADMIN_ROLES`;
- a ordem da lista é alfabética pelo nome do comprador;
- um evento tem no máximo alguns milhares de pedidos pagos, então a lista chega inteira e o filtro roda no navegador.

## Estado atual que a mudança toca

- `apps/eventos-admin/app/eventos/[id]/pedidos/page.tsx` existe, mas só mostra "Pedidos do evento ainda depende da API da próxima etapa". Nenhum item do menu leva até ela: `WorkspaceShell` acrescenta "Inventário", "Cortesias" e "Alunas convidadas" depois do item `mapa`, e não acrescenta "Pedidos".
- `EventosPublicSalesService.obterIngressos` monta o `PedidoComIngressos` da página pública. A montagem fica no método privado `pedidoResult`, que lança 404 quando o evento não está `PUBLICADO` ou a sessão não está `PUBLICADA`. Os ingressos vêm de `montarIngressosDoPedido` (`montar-pedido-ingressos.ts`).
- `EventosCortesiasService.obterVoucher` monta um `PedidoComIngressos` próprio, só para `origin = CORTESIA`, sem oferta nem cupom.
- O PDF é gerado no navegador por `gerarPdfIngressos` e `gerarPdfLoteIngressos` em `@essencia/components/eventos/pdf-ingresso`. A opção `variante` aceita `"INGRESSO"` (padrão) ou `"CORTESIA"`. `compartilharOuBaixar` usa `navigator.share` quando o navegador aceita arquivos e, senão, baixa o arquivo. O trecho de download está embutido nessa função.
- `carregarArteAdmin`, em `apps/eventos-admin/features/eventos/cortesias/baixar-voucher.ts`, busca a arte do evento pelo otimizador de imagens do painel.
- `evento_pedidos.buyerEmail` e `buyerPhone` são lidos por:
  - `buscarMeusIngressos`, que compara o e-mail em minúsculas e o telefone normalizado;
  - os inserts em `evento_tokens_consulta`, cuja coluna `email` é só informativa.

  Os limites de cupom por comprador usam as cópias gravadas em `evento_cupom_retencoes` e `evento_cupom_usos` e não releem o pedido.
- `evento_auditorias.action` é uma coluna `text`. O enum `eventoAuditoriaAcaoEnum` existe só no TypeScript.
- `compradorPublicoSchema` (`packages/shared/src/schemas/eventos.ts`) valida o comprador no checkout: e-mail válido com até 320 caracteres e telefone com 8 a 30 caracteres.
- `EventosCortesiasService.carregarEvento` carrega o evento e chama `assertSchoolScope(actor, event.schoolId)`.

## Objetivos

- Listar, na aba "Pedidos" do evento, os pedidos pagos de venda, com os ingressos de cada um.
- Encontrar um pedido por qualquer dado que o comprador lembre, ignorando acentos, maiúsculas e a formatação do telefone.
- Gerar o voucher em PDF idêntico ao da página pública, por pedido ou por ingresso, mesmo com o evento pausado ou encerrado.
- Permitir corrigir o e-mail e o telefone de um pedido pago, com motivo, de forma atômica e auditada.
- Deixar o item "Pedidos" acessível pelo menu do evento.

## Fora do escopo

- Busca em todos os eventos de uma vez.
- Editar o nome do comprador ou de quem vai assistir.
- Envio automático por e-mail ou WhatsApp.
- Histórico de correções na tela (fica só em `evento_auditorias`).
- Pedidos não pagos, expirados ou cancelados, e as cortesias.
- A tela de Check-in, que continua como está.
- Mudanças na página pública "Meus ingressos".

## Modelo de dados

Nenhuma migration. A única mudança é em TypeScript: `eventoAuditoriaAcaoEnum` ganha `CONTATO_ALTERADO`. O deploy é o normal, sem `--migrar`.

## API

Novo controller `EventosPedidosAdminController` e novo serviço `EventosPedidosAdminService`, no módulo de eventos, registrados em `EventosModule`. Guards e perfis iguais aos das cortesias:

```typescript
@Controller("eventos/admin/:id")
@UseGuards(AuthGuard, RolesGuard)
@Roles(...EVENTOS_ADMIN_ROLES)
```

Todo método começa carregando o evento e aplicando `assertSchoolScope(actor, event.schoolId)`. O `schoolId` vem sempre da sessão, nunca do corpo da requisição.

### `GET /eventos/admin/:id/pedidos`

Devolve `PedidoAdminResumo[]` com os pedidos do evento que têm `origin = VENDA` e `status` em `CONFIRMADO` ou `USADO`.

```typescript
export interface PedidoAdminResumo {
  id: string;
  orderNumber: string;
  status: "CONFIRMADO" | "USADO";
  sessionId: string;
  sessionStartsAt: Date;
  buyerName: string | null;
  buyerEmail: string | null;
  buyerPhone: string | null;
  totalCents: number;
  confirmedAt: Date | null;
  ingressos: IngressoPedidoAdmin[];
}

export interface IngressoPedidoAdmin {
  numero: string;
  participantName: string;
  /** Nome da aluna como o comprador digitou. */
  studentName: string | null;
  rowLabel: string;
  seatNumber: string;
  ticketTypeName: string;
  /** EMITIDO ou USADO. */
  status: string;
}
```

Só entram ingressos válidos (`EMITIDO` e `USADO`), como em "Alunas convidadas". Reemitidos, revogados e cancelados ficam de fora da lista. Os tipos ficam em `packages/shared/src/types/eventos.ts`. Os ingressos vêm de `evento_ingressos`, ligados a `evento_participantes`, `evento_itens_pedido`, `evento_inventario_assentos`, `evento_mapa_assentos` e `evento_tipos_ingresso`. A consulta busca os ingressos de todos os pedidos do evento de uma vez e os agrupa por pedido, sem uma consulta por pedido.

### `GET /eventos/admin/:id/pedidos/:orderId/voucher`

Devolve `PedidoComIngressos`, no mesmo formato e com os mesmos valores da página pública para o mesmo pedido.

Para isso, a montagem sai do método privado `pedidoResult` e do corpo de `obterIngressos` e vira uma função exportada em `montar-pedido-ingressos.ts`:

```typescript
/** Monta o pedido como a página pública o mostra, sem checar publicação nem token. */
export async function montarPedidoComIngressos(db: any, order: PedidoCarregado): Promise<PedidoComIngressos>
```

`PedidoCarregado` é o pedido com `event`, `session` e `location` já carregados, como `getOrder` devolve hoje.

- A página pública continua checando o token de acesso e a publicação antes de chamar a função. O comportamento dela não muda.
- O painel chama a função depois de confirmar que o pedido é do evento, tem `origin = VENDA` e está `CONFIRMADO` ou `USADO`. Não checa publicação: o voucher sai com o evento em qualquer estado.
- O QR code vem do `signedToken` já gravado em `evento_ingressos`. Nenhum token é gerado ou invalidado.

Pedido inexistente, de outro evento, de cortesia ou não pago responde 404 `ORDER_NOT_FOUND`.

### `PATCH /eventos/admin/:id/pedidos/:orderId/contato`

Corpo validado por um schema novo em `packages/shared/src/schemas/eventos.ts`:

```typescript
export const corrigirContatoPedidoSchema = z.object({
  email: z.string().trim().email().max(320),
  phone: z.string().trim().min(8).max(30),
  motivo: z.string().trim().min(3).max(500),
}).strict();
```

Numa única transação, o serviço:

1. lê o pedido com trava de linha e confirma que é do evento, tem `origin = VENDA` e está `CONFIRMADO` ou `USADO` (senão, 404 `ORDER_NOT_FOUND`);
2. grava `buyerEmail` em minúsculas e sem espaços, `buyerPhone` só com os dígitos (até 30), como no checkout, e `updatedAt`;
3. insere em `evento_auditorias`:

| Coluna | Valor |
|--------|-------|
| `eventId` | o evento |
| `sessionId` | a sessão do pedido |
| `actorId`, `actorRole` | quem está logado |
| `action` | `CONTATO_ALTERADO` |
| `resourceType` | `evento_pedido` |
| `resourceId` | o id do pedido |
| `reason` | o motivo |
| `metadata` | `{ antes: { email, phone }, depois: { email, phone } }` |

Devolve o `PedidoAdminResumo` atualizado. Se, depois da normalização do passo 2, o e-mail e o telefone forem iguais aos atuais, devolve o resumo sem alterar o pedido e sem gravar auditoria.

`evento_cupom_retencoes`, `evento_cupom_usos` e `evento_tokens_consulta` não são alterados. O limite de cupom por comprador continua valendo para o contato original, e os links de acesso já enviados continuam válidos.

## Painel

### Menu

`WorkspaceShell` acrescenta `{ key: "pedidos", label: "Pedidos", href: "/eventos/${eventId}/pedidos", state: "NAO_INICIADO", semEstado: true }` logo depois de "Alunas convidadas", no mesmo padrão dos itens vizinhos.

### Arquivos

Nova pasta `apps/eventos-admin/features/eventos/pedidos/`:

| Arquivo | Responsabilidade |
|---------|------------------|
| `api-pedidos.ts` | `listarPedidos`, `obterVoucherPedido` e `corrigirContatoPedido`, no mesmo padrão de `api-cortesias.ts`. |
| `filtrar-pedidos.ts` | Funções puras `filtrarPedidos(pedidos, busca)` e `ordenarPedidos(pedidos)`. |
| `voucher-pedido.ts` | `baixarVoucher` e `compartilharVoucherPedido`, para o pedido inteiro ou um ingresso. |
| `painel-pedidos.tsx` | Carrega a lista, mantém a busca e trata erro e carregamento. |
| `cartao-pedido.tsx` | Mostra um pedido, seus ingressos e as ações. |
| `corrigir-contato.tsx` | Formulário de correção dentro do cartão. |

`app/eventos/[id]/pedidos/page.tsx` passa a renderizar `<PainelPedidos eventId={id} />`.

### Busca e ordem

- `ordenarPedidos` ordena por `buyerName` com `localeCompare("pt-BR", { sensitivity: "base" })`, desempatando pelo número do pedido.
- `filtrarPedidos` normaliza a busca e os campos: minúsculas, sem acentos (NFD sem diacríticos) e sem espaços nas pontas. Um pedido entra no resultado se a busca aparecer em:
  - `buyerName`, `buyerEmail`, `orderNumber`;
  - `participantName`, `studentName` ou `numero` de algum ingresso.
- Telefone: quando a busca tiver 4 dígitos ou mais, compara só os dígitos da busca com os dígitos de `buyerPhone`. Assim "(34) 99999-1234", "34999991234" e "1234" encontram o mesmo pedido.
- Busca vazia mostra todos. O topo mostra "N de M pedidos pagos".

### Cartão do pedido

- Cabeçalho: número do pedido, data e hora da sessão, data da compra e valor pago.
- Comprador: nome, e-mail e telefone.
- Ingressos: número, quem vai assistir, aluna, lugar (fila e número), tipo e o selo "Usado" quando `status = USADO`.
- Ações do pedido: "Baixar PDF", "Compartilhar" e "Corrigir contato".
- Ações de cada ingresso: "Baixar PDF" e "Compartilhar".

### PDF e compartilhamento

- `voucher-pedido.ts` busca o voucher pela rota nova e chama `gerarPdfIngressos(pedido, ingressos, { carregarArte: carregarArteAdmin, variante: "INGRESSO" })`.
  - Pedido inteiro: todos os `tickets`, com o nome `nomeArquivoIngresso(pedido)`.
  - Ingresso único: só o escolhido, com o nome `nomeArquivoIngresso(pedido, ingresso)`.
- O trecho de download de `compartilharOuBaixar` sai para uma função exportada `baixarArquivo(arquivo: File)` no mesmo arquivo do pacote compartilhado. `compartilharOuBaixar` passa a chamá-la.
- "Baixar PDF" chama `baixarArquivo`.
- "Compartilhar" chama `compartilharOuBaixar`. Quando o resultado for `"baixado"`, o cartão avisa: "O PDF foi baixado. Anexe o arquivo na conversa do WhatsApp."
- Enquanto o PDF é gerado, os botões daquele cartão ficam desabilitados com o texto "Preparando…".

### Corrigir contato

- O formulário abre dentro do cartão, preenchido com o e-mail e o telefone atuais e com o campo "Motivo" vazio.
- A validação no navegador usa `corrigirContatoPedidoSchema`.
- Ao salvar, o cartão é substituído pelo `PedidoAdminResumo` devolvido pela API e o formulário fecha.
- Se a API recusar, o formulário continua aberto com o que foi digitado e mostra a mensagem.

## Erros

| Situação | Comportamento |
|----------|---------------|
| Falha ao carregar a lista | Mensagem "Não foi possível carregar os pedidos." com o botão "Tentar de novo". |
| Evento sem pedidos pagos | "Nenhum pedido pago neste evento ainda." |
| Busca sem resultado | "Nenhum pedido encontrado para «busca»." |
| Falha ao gerar ou buscar o voucher | Mensagem no cartão: "Não foi possível gerar o PDF. Tente de novo." O resto da tela continua funcionando. |
| Usuário cancela a folha de compartilhamento | Nada acontece e nenhuma mensagem de erro aparece (`AbortError` é ignorado). |
| Correção com dados inválidos (400) ou pedido não encontrado (404) | Mensagem no formulário, que mantém o que foi digitado. |
| Sessão expirada (401) ou perfil sem acesso (403) | Mesmo tratamento das demais telas do painel. |

## Testes

Escritos antes do código, com a falha confirmada antes da implementação.

**API (`services/api`)**
- `EventosPedidosAdminService.listar`:
  - traz só pedidos de venda `CONFIRMADO` ou `USADO` do evento pedido;
  - exclui cortesias, pedidos não pagos e pedidos de outros eventos;
  - recusa evento de outra escola;
  - agrupa os ingressos no pedido certo, com aluna e lugar.
- `montarPedidoComIngressos`: para o mesmo pedido, o resultado é igual ao que `obterIngressos` devolve, com oferta, cupom e `priceCents`. Os testes atuais de `obterIngressos` continuam passando.
- `EventosPedidosAdminService.obterVoucher`:
  - funciona com o evento `PAUSADO` e com a sessão encerrada;
  - responde 404 para cortesia, pedido não pago e pedido de outro evento.
- `EventosPedidosAdminService.corrigirContato`:
  - grava o pedido e a auditoria na mesma transação, com `antes` e `depois`;
  - normaliza o e-mail;
  - não grava nada quando os dados não mudam;
  - recusa cortesia, pedido não pago e pedido de outro evento;
  - não toca nas tabelas de cupom nem de tokens.
- Schema: `corrigirContatoPedidoSchema` exige motivo e recusa e-mail inválido, telefone curto e campos extras.
- Controller: perfis fora de `EVENTOS_ADMIN_ROLES` recebem 403.

**Pacote compartilhado (`packages/components`)**
- `baixarArquivo` cria e clica no link de download.
- `compartilharOuBaixar` continua com o mesmo comportamento.

**Painel (`apps/eventos-admin`)**
- `filtrarPedidos`:
  - encontra por nome com e sem acento;
  - encontra por aluna, por participante, por e-mail em maiúsculas e por número de pedido e de ingresso;
  - encontra por telefone formatado ou só pelos dígitos finais;
  - busca vazia devolve todos.
- `ordenarPedidos` ordena em pt-BR, com acentos na posição certa.
- `voucher-pedido`:
  - gera o PDF com `variante: "INGRESSO"`, com todos os ingressos ou só o escolhido;
  - "Baixar PDF" não chama `navigator.share`.
- `PainelPedidos`:
  - mostra a contagem, os estados de vazio e de erro e a ação "Tentar de novo";
  - o erro no PDF aparece só no cartão afetado.
- `CorrigirContato`:
  - envia o motivo;
  - fecha e atualiza o cartão quando a gravação dá certo;
  - mantém o que foi digitado quando há erro.
- `WorkspaceShell`: o item "Pedidos" aparece depois de "Alunas convidadas".

A API lê os pacotes pelo `dist`: depois de mudar tipos ou schemas em `packages/shared` ou `packages/db`, rode o build desses pacotes antes do jest da API.

Antes do commit final: `pnpm turbo lint && pnpm turbo typecheck`, com `--concurrency=1`.
