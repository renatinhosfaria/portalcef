# Check-in de ingressos na porta do evento — Design

**Data:** 2026-12-05
**Status:** aprovado pelo Renato em 2026-12-05, aguardando plano de implementação
**Contexto:** na entrada do evento, a funcionária da escola precisa conferir o ingresso de quem chega. Ela pode ler o QR code do voucher com a câmera do celular ou digitar o número do ingresso, e o sistema registra a entrada.

## Intenção

O voucher já diz "Na entrada, mostre o QR code ou informe o número", mas o sistema ainda não tem como conferir nada. Hoje a escola não sabe se um ingresso é verdadeiro, se já entrou ou se foi cancelado.

O painel do evento ganha uma tela de check-in pensada para o celular. A funcionária escolhe a sessão, lê o QR code ou digita o número e vê um cartão com os dados do ingresso e uma cor que diz o que fazer. A entrada só vale depois que ela toca em "Confirmar entrada". Ingresso já usado pode entrar de novo, desde que ela informe o motivo. Tudo fica registrado com quem fez e quando.

Sucesso é:
- a fila anda com um toque por pessoa;
- nenhum ingresso entra duas vezes sem que alguém libere a reentrada de propósito;
- duas portas ao mesmo tempo nunca aceitam o mesmo ingresso;
- QR inventado ou adulterado nunca passa.

## Decisões tomadas com o Renato

| Tema | Decisão |
|------|---------|
| Aparelho | Celular (da funcionária ou da escola), com a câmera pelo navegador. Sem leitor USB. |
| Quem faz o check-in | Só os perfis que já entram no painel de eventos (`EVENTOS_ADMIN_ROLES`: master, diretora geral, gerente de unidade, auxiliar administrativo). Os acessos não mudam. |
| Internet | Cada leitura consulta o servidor na hora. Sem modo offline. |
| Confirmação | Ler o QR ou buscar o número mostra o cartão. A entrada só é gravada no toque em "Confirmar entrada", nos dois casos. |
| Ingresso já usado | O cartão fica vermelho com a hora e quem registrou. A funcionária pode tocar em "Liberar reentrada", que exige um motivo. |
| Desfazer | A lista "Minhas últimas entradas" oferece "Desfazer" para a funcionária corrigir uma confirmação errada. |
| Onde fica a tela | Endereço próprio, em tela cheia, fora do layout do painel do evento (abordagem A). O menu do evento ganha o item "Check-in". |
| Estorno feito no Stripe | Estorno do valor inteiro: o ingresso não entra ("Pedido estornado"). Estorno de parte do valor: aviso amarelo, e a funcionária ainda pode confirmar. |
| Horário | O sistema não bloqueia por horário. Só recusa sessão cancelada ou em rascunho. |
| Leituras sem entrada | Não ficam gravadas. Só confirmação, reentrada e desfazer ficam no banco. |

Suposições minhas, não contestadas:
- a tela mantém o celular acordado (Wake Lock) enquanto a câmera estiver ligada, onde o navegador permitir;
- quem pode desfazer, no servidor, é qualquer perfil com acesso ao check-in. A tela só lista as entradas da própria funcionária;
- a busca por nome fica fora da porta: quem esqueceu o voucher é encontrado na aba Pedidos e o número é digitado no check-in.

## Estado atual que a mudança toca

- **`evento_ingressos`** já tem `numero` (8 caracteres, exibido como `XXXX-XXXX` por `formatarNumeroIngresso`), `signed_token` (único), `qr_payload`, `status` (`EMITIDO`, `USADO`, `CANCELADO`, `REEMITIDO`, `REVOGADO`) e `used_at`. Nenhum código grava `USADO` hoje.
- **`gerarTokenIngresso`** (`services/api/src/modules/eventos/token-ingresso.ts`) monta `payload = orderNumber:itemId:nonce` e assina com HMAC-SHA256 usando `EVENTOS_QR_SECRET`.
  - `signedToken = payload.assinatura`;
  - `qrPayload = "evento:" + signedToken`.

  O QR do voucher (página pública e PDF de `@essencia/components/eventos/pdf-ingresso`) contém `qrPayload`.
- **`evento_checkins`** existe (migration `0049`) e não tem uso. Colunas: `ticket_id`, `session_id`, `result` (texto, sem `CHECK` no banco; o enum `eventoCheckinResultadoEnum` só existe no TypeScript), `checked_in_at`, `checked_in_by`, `reason`.
- **`normalizarNumeroIngresso`** (`packages/shared/src/eventos/ingresso.ts`) aceita o número com ou sem hífen, em qualquer caixa, e devolve `null` quando não é válido.
- **Estorno no Stripe:** quando há estorno, `EventosPagamentosService.registrarEstorno` só grava `evento_pagamentos.estornado_cents`. O pedido continua `CONFIRMADO` e o ingresso continua `EMITIDO`. Os relatórios já tratam isso como "estornados com ingressos válidos".
- **`relatorios-evento.ts`** define `STATUS_PEDIDO_PAGO = ["CONFIRMADO", "USADO", "NO_SHOW"]` e `STATUS_INGRESSO_VALIDO = ["EMITIDO", "USADO"]`. O check-in usa as mesmas constantes.
- **`apps/eventos-admin/app/eventos/[id]/check-in/page.tsx`** é um rascunho que diz "Check-in do evento ainda depende da API da próxima etapa". Nenhum item do menu leva até ele. `WorkspaceShell` acrescenta "Inventário", "Cortesias", "Alunas convidadas", "Pedidos" e "Relatórios".
- **Layout raiz do `eventos-admin`:** exige sessão (`/api/auth/me`) e envolve tudo em `<Shell>`, com barra lateral, `TopBar` e `main` com `p-8`. No celular, `[id]/layout.tsx` (`WorkspaceShell`) empilha o menu do evento inteiro acima do conteúdo.
- **Permissões e escola:** as rotas de admin de eventos usam `@UseGuards(AuthGuard, RolesGuard)`, `@ExactRoles()` e `@Roles(...EVENTOS_ADMIN_ROLES)`. O serviço confere a escola com `assertSchoolScope(actor, event.schoolId)`.
- **Câmera:** não há `Permissions-Policy` no nginx nem nos apps, então a câmera fica liberada para a própria origem. A produção é HTTPS, exigido pelo `getUserMedia`.

## Objetivos

1. Tela de check-in em tela cheia, usável com uma mão no celular.
2. Escolha da sessão, com a sessão de hoje pré-selecionada e o contador "Entraram X de Y".
3. Leitura do QR pela câmera e busca pelo número digitado, os dois levando ao mesmo cartão.
4. Cartão com cor e ações conforme a situação do ingresso.
5. Confirmação, reentrada com motivo e desfazer, gravados no banco com autor e horário.
6. Nenhum ingresso aceito duas vezes por confirmações simultâneas.

## Fora do escopo

- Modo sem internet.
- Acesso para outros cargos ou um perfil só de portaria.
- Relatório de presença ou exportação da lista de quem entrou.
- Bloqueio por horário da sessão (o resultado `FORA_DA_JANELA` continua sem uso).
- Busca por nome do comprador na tela de check-in.
- Mudar o status do pedido para `USADO` quando todos os ingressos entram. O pedido fica como está, e os relatórios não mudam.
- Gravar leituras que não viraram entrada (`JA_UTILIZADO`, `CANCELADO`, `SESSAO_INCORRETA` e `RECUSADO` continuam sem uso).

## Modelo de dados

Migration `0063_eventos_checkin_desfazer.sql`:

```sql
ALTER TABLE "evento_checkins" ADD COLUMN "desfeito_em" timestamp with time zone;
ALTER TABLE "evento_checkins" ADD COLUMN "desfeito_por" uuid;
ALTER TABLE "evento_checkins" ADD CONSTRAINT "evento_checkins_desfeito_por_users_id_fk"
  FOREIGN KEY ("desfeito_por") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
```

No schema Drizzle:
- `eventoCheckins` ganha `desfeitoEm` e `desfeitoPor`;
- `eventoCheckinResultadoEnum` ganha `"REENTRADA"`. A coluna é texto sem `CHECK`, então isso não precisa de migration.

Cada linha de `evento_checkins` é uma entrada:
- `result = "VALIDO"`: primeira entrada do ingresso;
- `result = "REENTRADA"`: entrada liberada de novo, com `reason` obrigatório.

"Desfazer" preenche `desfeito_em` e `desfeito_por`. Nenhuma linha é apagada.

Efeito no ingresso:
- confirmar: `EMITIDO` → `USADO`, `used_at = agora`;
- desfazer uma entrada `VALIDO`: `USADO` → `EMITIDO`, `used_at = null`;
- reentrada e desfazer reentrada não mudam o ingresso.

## Regra da situação

Função pura `classificarIngressoCheckin` em `services/api/src/modules/eventos/checkin-regras.ts`.

- **Recebe:** o ingresso (ou nada), o pedido, o id do evento do pedido, a sessão escolhida, a sessão do ingresso, o pagamento aprovado do pedido (se houver) e a última entrada ativa do ingresso.
- **Devolve:** a situação e, quando couber, o aviso de estorno parcial.

As regras são avaliadas nesta ordem; vale a primeira que bater:

| # | Condição | Situação | Cor na tela |
|---|----------|----------|-------------|
| 1 | QR com assinatura inválida ou formato errado, número que não existe, ou ingresso de outro evento | `NAO_ENCONTRADO` | cinza |
| 2 | Ingresso `CANCELADO`, `REEMITIDO` ou `REVOGADO`, ou pedido fora de `STATUS_PEDIDO_PAGO` | `CANCELADO` | vermelho |
| 3 | Pedido com total > 0 e `estornado_cents >= total_cents` | `ESTORNADO` | vermelho |
| 4 | `ingresso.session_id` diferente da sessão escolhida | `OUTRA_SESSAO` | laranja |
| 5 | Ingresso `USADO` | `JA_UTILIZADO` | vermelho |
| 6 | Ingresso `EMITIDO` | `VALIDO` | verde |

Quando a situação é `VALIDO` ou `JA_UTILIZADO` e `0 < estornado_cents < total_cents`, o resultado traz `estornoParcialCents`. A tela mostra o aviso amarelo "Este pedido teve estorno de R$ X, confira com a administração".

`NAO_ENCONTRADO` traz um motivo: `QR_INVALIDO`, `NUMERO_INEXISTENTE` ou `OUTRO_EVENTO`. Um ingresso de outro evento não revela nada desse evento, porque pode ser de outra escola.

### Leitura do QR

Nova função `lerTokenIngresso(conteudo: string): string | null` em `token-ingresso.ts`:
1. remove espaços das pontas e exige o prefixo `evento:`;
2. separa `payload.assinatura` no último ponto;
3. recalcula o HMAC com `EVENTOS_QR_SECRET` e compara com `timingSafeEqual`;
4. devolve o `signedToken` ou `null`.

O ingresso é buscado por `signed_token`.

## API

Novo controller `EventosCheckinController` (`eventos-checkin.controller.ts`) em `eventos/admin/:id/check-in`:
- guards e decorators iguais aos de `EventosPedidosAdminController`;
- validação dos corpos com Zod (`@essencia/shared/schemas`);
- tipos de resposta em `@essencia/shared/types`.

Serviço `EventosCheckinService` (`eventos-checkin.service.ts`). Todo método começa carregando o evento e chamando `assertSchoolScope`.

Sessões aceitas no check-in: status `PUBLICADA`, `ESGOTADA` ou `ENCERRADA`, do próprio evento. Qualquer outra resposta é `409 SESSAO_INDISPONIVEL_CHECKIN`.

Contagem da sessão, devolvida junto em toda resposta que muda dados:
- `total`: ingressos da sessão com status em `STATUS_INGRESSO_VALIDO` e pedido em `STATUS_PEDIDO_PAGO`, vendas e cortesias;
- `entraram`: os desse conjunto com status `USADO`.

### `GET /eventos/admin/:id/check-in/sessoes`

```ts
{
  evento: { id: string; nome: string };
  sessoes: Array<{ id: string; startsAt: string; endsAt: string; status: string; entraram: number; total: number }>;
}
```

As sessões vêm ordenadas por `startsAt`.

### `POST /eventos/admin/:id/check-in/consultar`

Corpo: `{ sessaoId: uuid; qr?: string; numero?: string }`, com exatamente um entre `qr` e `numero`. Usa POST para o conteúdo do QR não aparecer em URL nem em log de acesso.

Só lê, não grava nada. Responde `200` também para `NAO_ENCONTRADO`:

```ts
type CartaoCheckin = {
  situacao: "VALIDO" | "JA_UTILIZADO" | "OUTRA_SESSAO" | "CANCELADO" | "ESTORNADO" | "NAO_ENCONTRADO";
  motivoNaoEncontrado?: "QR_INVALIDO" | "NUMERO_INEXISTENTE" | "OUTRO_EVENTO";
  ingresso?: {
    id: string;
    numero: string;
    participantName: string;
    studentName: string | null;
    rowLabel: string;
    seatNumber: string;
    ticketTypeName: string; // "Cortesia" quando origin = CORTESIA
    orderNumber: string;
  };
  sessaoDoIngresso?: { id: string; startsAt: string }; // só em OUTRA_SESSAO
  ultimaEntrada?: { em: string; porNome: string; tipo: "VALIDO" | "REENTRADA" }; // só em JA_UTILIZADO
  estornoParcialCents?: number;
};
```

`ticketTypeName` segue a regra de `EventosPedidosAdminService.resumos`: `item.pricingEvidence?.pacote?.nomeTipo ?? tipo.name`.

### `POST /eventos/admin/:id/check-in/confirmar`

Corpo: `{ sessaoId: uuid; ingressoId: uuid }`.

Numa transação:
1. trava o ingresso com `SELECT ... FOR UPDATE`;
2. recalcula a situação com os dados atuais;
3. se for `VALIDO`, grava `status = USADO` e `used_at` e insere em `evento_checkins` (`result = VALIDO`, `checked_in_by = actor.userId`, `session_id = sessaoId`).

Resposta: `{ checkinId: string; cartao: CartaoCheckin; contagem: { entraram: number; total: number } }`.

Se a situação não for mais `VALIDO`, responde `409 CHECKIN_SITUACAO_MUDOU` com `details.cartao` atualizado. A segunda de duas confirmações simultâneas cai aqui e recebe `JA_UTILIZADO`.

### `POST /eventos/admin/:id/check-in/reentrada`

Corpo: `{ sessaoId: uuid; ingressoId: uuid; motivo: string }`. O motivo tem de 3 a 200 caracteres, depois do `trim`.

Mesma transação e trava. Exige a situação `JA_UTILIZADO`; senão responde `409 CHECKIN_SITUACAO_MUDOU`. Insere uma linha com `result = REENTRADA` e `reason = motivo`. O ingresso não muda. A resposta tem o mesmo formato de `confirmar`.

### `POST /eventos/admin/:id/check-in/entradas/:checkinId/desfazer`

Numa transação, trava a entrada e o ingresso. Erros:
- entrada inexistente ou de sessão de outro evento: `404 CHECKIN_NAO_ENCONTRADO`;
- entrada já desfeita: `409 CHECKIN_JA_DESFEITO`;
- entrada `VALIDO` com reentrada ativa posterior do mesmo ingresso: `409 CHECKIN_TEM_REENTRADA` ("Desfaça antes a reentrada").

Preenche `desfeito_em` e `desfeito_por`. Se a entrada for `VALIDO` e o ingresso ainda estiver `USADO`, ele volta a `EMITIDO` com `used_at = null`. Se o ingresso tiver mudado de status nesse meio-tempo (por exemplo, cancelado), só a entrada é marcada: desfazer nunca ressuscita um ingresso cancelado.

Resposta: `{ contagem: { entraram: number; total: number } }`.

### `GET /eventos/admin/:id/check-in/minhas-entradas?sessaoId=`

Devolve as 10 últimas entradas ativas (não desfeitas) da sessão feitas pelo usuário logado, da mais recente para a mais antiga:

```ts
Array<{ id: string; tipo: "VALIDO" | "REENTRADA"; em: string; numero: string; participantName: string; rowLabel: string; seatNumber: string }>
```

### "Já utilizado por Fulana"

`ultimaEntrada` é a entrada ativa mais recente do ingresso (`VALIDO` ou `REENTRADA`), com `users.name` de quem registrou. Se um ingresso estiver `USADO` sem nenhuma entrada ativa, o campo vem ausente e o cartão mostra só "Já utilizado". Hoje isso não acontece, mas a tela não pode quebrar.

## Tela

### Endereço e layout

- **Rota nova:** `apps/eventos-admin/app/check-in/[id]/page.tsx`, que vira `/eventos-admin/check-in/{eventoId}`. Ela fica fora de `app/eventos/[id]/layout.tsx`, então o menu do evento não aparece.
- **Rascunho removido:** `app/eventos/[id]/check-in/page.tsx` deixa de existir.
- **Tela cheia:** o layout raiz continua exigindo sessão e envolvendo tudo em `<Shell>`. A tela de check-in se desenha numa camada `fixed inset-0 z-50` sobre o Shell, com fundo próprio. O topo tem um botão "Sair", que volta para `/eventos/{id}`.
- **Menu do evento:** `WorkspaceShell` acrescenta `{ key: "check-in", label: "Check-in", href: "/check-in/{id}", semEstado: true }` depois de "Relatórios".
- **Carregamento:** como nas abas Pedidos e Relatórios, a página só repassa o `id` para `TelaCheckIn`, um Client Component que busca `/check-in/sessoes` pelo navegador.

### Arquivos novos em `apps/eventos-admin/features/eventos/check-in/`

| Arquivo | Papel |
|---------|-------|
| `api-check-in.ts` | Chamadas às rotas acima (`clientFetch`), com tratamento do `409 CHECKIN_SITUACAO_MUDOU`. |
| `sessoes-check-in.ts` | Funções puras: sessão pré-selecionada e data curta da sessão ("Sábado 06/12, 19h"). |
| `filtro-leitura.ts` | Função pura que decide se um código lido pela câmera deve ser ignorado por repetição. |
| `detector-qr.ts` | Cria o detector de QR: o nativo, se existir, ou o do `barcode-detector` com o `.wasm` local. |
| `tela-check-in.tsx` | Estado da tela: sessão, câmera, cartão aberto, envio em andamento, últimas entradas. |
| `seletor-sessao.tsx` | Lista de sessões com data, hora e "Entraram X de Y". |
| `leitor-qr.tsx` | Câmera e leitura contínua do QR. |
| `cartao-check-in.tsx` | Cartão colorido com dados e ações de cada situação. |
| `ultimas-entradas.tsx` | Lista "Minhas últimas entradas" com "Desfazer". |
| `bipe.ts` | Bipe de sucesso e de erro (Web Audio) e vibração onde houver. |

### Sessão pré-selecionada

`escolherSessaoInicial` (em `sessoes-check-in.ts`) decide qual sessão já vem escolhida:
1. com uma sessão só, é ela;
2. senão, olha as sessões de hoje (data de `startsAt` no fuso `America/Sao_Paulo`) e escolhe a primeira com `endsAt` no futuro. Se todas já terminaram, escolhe a última de hoje;
3. senão, nenhuma vem escolhida, e a tela mostra a lista.

O topo mostra "Sábado 06/12, 19h · Entraram X de Y" e um link "trocar".

### Leitor de QR

- **Biblioteca:** `barcode-detector` (versão 3), importada de `barcode-detector/ponyfill`. Usa o `BarcodeDetector` nativo onde existir (Chrome no Android) e o leitor zxing em WebAssembly nos outros (Safari no iPhone).
- **WebAssembly servido pelo próprio app:** o `barcode-detector` fixa a versão exata do `zxing-wasm` (3.2.5 → 3.1.8). O `zxing_reader.wasm` desse pacote é copiado e versionado em `apps/eventos-admin/public/zxing/`, e é carregado com `prepareZXingModule`, apontando para `/eventos-admin/zxing/zxing_reader.wasm`. Nada de CDN externo. Um teste compara o arquivo versionado com o do pacote instalado e falha se a dependência for atualizada sem copiar o arquivo de novo.
- **Câmera:** `getUserMedia({ video: { facingMode: "environment" } })`, ligada por um toque em "Ligar câmera". O navegador exige um gesto da pessoa no iPhone.
- **Leitura:** a cada 250 ms enquanto nenhum cartão estiver aberto. Ao achar um código, pausa e chama `consultar`. Depois que o cartão fecha, o último código fica ignorado enquanto continuar na frente da câmera e por mais 2 segundos depois que sair dela. Assim, quem segura o celular parado depois de entrar não reabre o cartão como "Já utilizado".
- **Câmera negada ou ausente:** a tela explica como liberar a câmera nas configurações do navegador e mantém o campo de número funcionando.
- **Tela acesa:** pede Wake Lock enquanto a câmera estiver ligada e solta ao sair.
- **Ao sair:** desliga a câmera ao sair da tela e ao trocar de sessão.

### Campo de número

"Digitar número do ingresso", com `inputMode="text"`, `autoCapitalize="characters"` e sem autocorreção. No envio, aplica `normalizarNumeroIngresso`. Quando o retorno é `null`, mostra "Número inválido: são 8 letras e números" e não chama a API.

### Cartão

| Situação | Título | Ações |
|----------|--------|-------|
| `VALIDO` | "Ingresso válido" (verde) | **Confirmar entrada** · Cancelar |
| `JA_UTILIZADO` | "Já utilizado", com "Entrou às 19h12, registrado por Fulana" (vermelho). Em reentrada: "Reentrada às…" | **Liberar reentrada** · Fechar |
| `OUTRA_SESSAO` | "Ingresso de outra sessão", com "Este ingresso é para domingo 07/12, 16h" (laranja) | Fechar |
| `CANCELADO` | "Ingresso cancelado" (vermelho) | Fechar |
| `ESTORNADO` | "Pedido estornado" (vermelho) | Fechar |
| `NAO_ENCONTRADO` | "QR code não reconhecido", "Nenhum ingresso com esse número" ou "Este ingresso não é deste evento" (cinza) | Fechar |

O cartão mostra, quando houver ingresso:
- nome de quem vai assistir e, abaixo, o nome da aluna;
- fila e lugar em destaque;
- tipo do ingresso;
- número do ingresso formatado;
- número do pedido.

O aviso de estorno parcial aparece em faixa amarela dentro do cartão.

"Liberar reentrada" abre, no próprio cartão, o campo "Motivo" (obrigatório, de 3 a 200 caracteres) e o botão "Confirmar reentrada".

Os botões de ação ficam desabilitados enquanto o envio está em andamento, para evitar toque duplo.

Ao confirmar a entrada ou a reentrada:
1. toca o bipe de sucesso;
2. mostra "Entrada registrada" por 1,5 s;
3. atualiza o contador e a lista;
4. fecha o cartão e volta a ler.

Situações que não são `VALIDO` tocam o bipe de erro quando o cartão abre.

### Minhas últimas entradas

A lista fica abaixo do campo de número e mostra hora, número, nome, lugar e o selo "reentrada" quando for o caso. "Desfazer" pede confirmação ("Desfazer a entrada de Beatriz Souza, B12?"), chama a rota e recarrega a lista e o contador. O erro `CHECKIN_TEM_REENTRADA` aparece como aviso.

## Erros

| Caso | O que a tela faz |
|------|------------------|
| Sem conexão ou 5xx | Mantém o cartão aberto e mostra "Sem conexão. Tente de novo." no próprio cartão. |
| `409 CHECKIN_SITUACAO_MUDOU` | Troca o cartão pelo `details.cartao` recebido, com o bipe de erro. |
| `409 SESSAO_INDISPONIVEL_CHECKIN` | Volta para a escolha de sessão e recarrega a lista. |
| `401` | Recarrega a página, e o layout raiz leva ao login. |
| `403` ou `FORBIDDEN` | "Você não tem acesso ao check-in deste evento." |
| Evento sem sessão disponível | "Nenhuma sessão disponível para check-in." e o botão "Sair". |

## Testes

Primeiro o teste, depois o código.

**API (`services/api`)**
- `checkin-regras.spec.ts`: cada linha da tabela da regra, a ordem de precedência (cancelado e de outra sessão dá `CANCELADO`; estornado e usado dá `ESTORNADO`), o estorno parcial em `VALIDO` e `JA_UTILIZADO`, e o pedido de total zero (cortesia), que nunca é `ESTORNADO`.
- `token-ingresso.spec.ts`: um token gerado por `gerarTokenIngresso` é lido de volta; assinatura alterada, payload alterado, prefixo ausente, texto aleatório e string vazia devolvem `null`.
- `eventos-checkin.service.spec.ts` contra Postgres real, como os testes dos relatórios:
  - confirmar muda o ingresso e grava a entrada;
  - duas confirmações simultâneas do mesmo ingresso (`Promise.all`) geram uma entrada e um `409`;
  - reentrada exige motivo e ingresso usado;
  - desfazer uma entrada devolve o ingresso a `EMITIDO`;
  - desfazer a entrada de um ingresso cancelado depois mantém o ingresso `CANCELADO`;
  - desfazer com reentrada ativa dá `409`;
  - desfazer duas vezes dá `409`;
  - a contagem bate;
  - ingresso de outro evento dá `NAO_ENCONTRADO/OUTRO_EVENTO`;
  - evento de outra escola dá `FORBIDDEN` (o `BadRequestException` de `assertSchoolScope`, como nas outras rotas de eventos).
- `eventos-checkin.controller.spec.ts`: perfis fora de `EVENTOS_ADMIN_ROLES` recebem `403`; corpo com `qr` e `numero` juntos, ou sem nenhum, recebe `400`.

**Painel (`apps/eventos-admin`, vitest)**
- `sessoes-check-in.test.ts`: os três casos da escolha, incluindo a virada de dia no fuso de São Paulo, e a data curta.
- `filtro-leitura.test.ts`: o código continua ignorado enquanto é visto e volta a valer 2 s depois de sumir; outro código vale na hora.
- `cartao-check-in.test.tsx`: título, cor e botões de cada situação; motivo obrigatório na reentrada; aviso de estorno parcial.
- `tela-check-in.test.tsx`, com o leitor substituído por um falso:
  - leitura abre o cartão;
  - confirmar atualiza o contador;
  - `409` troca o cartão;
  - número inválido não chama a API;
  - o mesmo código, ainda na frente da câmera depois de confirmar, não reabre o cartão.
- `workspace-shell.test.tsx`: o item "Check-in" aponta para `/check-in/{id}`.
- `zxing-wasm.test.ts`: o `.wasm` em `public/zxing/` é idêntico ao do `zxing-wasm` instalado.

**Manual, antes do deploy:** ler QR de voucher em PDF e na tela de outro celular, num Android (Chrome) e num iPhone (Safari), com pouca luz; negar a câmera; confirmar o mesmo ingresso em dois celulares ao mesmo tempo.

## Implantação

- A migration `0063` exige `./scripts/deploy.sh --migrar`.
- `EVENTOS_QR_SECRET` já existe em produção, porque os ingressos são assinados com ela.
- Sem variável nova.
