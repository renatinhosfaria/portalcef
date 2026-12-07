# Link da portaria: check-in sem login no Portal — Design

**Data:** 2026-12-07
**Status:** desenho aprovado pelo Renato em 2026-12-07; spec aguardando revisão
**Contexto:** a escola pediu que o check-in do evento possa ser feito por pessoas que não têm acesso ao Portal CEF. A equipe da porta recebe um link avulso, abre no celular e faz o check-in sem login.

## Intenção

Hoje a tela de check-in (`/eventos-admin/check-in/{eventoId}`) exige login no Portal com um perfil de `EVENTOS_ADMIN_ROLES`. Cada entrada grava o usuário que confirmou. Voluntários e funcionários terceirizados da porta não têm usuário, e criar um usuário para cada um daria acesso a outras partes do painel.

O painel passa a gerar um **link da portaria** por evento. Quem tem o link vê só a tela de check-in daquele evento, com as mesmas regras de hoje, e mais nada.

Sucesso é:
- a escola gera o link e manda pelo WhatsApp em menos de um minuto;
- quem abre o link no celular, sem login, faz o check-in como a funcionária faz hoje;
- o link para de funcionar sozinho depois do evento, ou na hora em que a escola gera outro ou o desativa;
- o link não dá acesso a nenhum outro evento nem a nenhuma outra tela do Portal;
- as garantias do check-in continuam valendo, como "duas portas nunca aceitam o mesmo ingresso" e "QR adulterado nunca passa".

## Decisões tomadas com o Renato

| Tema | Decisão |
|------|---------|
| Identificação de quem usa o link | Link único, sem nome. As entradas feitas pelo link aparecem como "Link da portaria". |
| Validade | Do momento em que é gerado até 6 horas depois do fim da última sessão do evento. "Gerar novo link" desativa o anterior na hora. Há também "Desativar link". |
| Ações pelo link | As três do painel: confirmar, liberar reentrada com motivo e desfazer. A lista de últimas entradas e o "Desfazer" valem só para o que foi feito no mesmo celular. |
| Onde fica a página | Dentro do `eventos-admin`, fora do login, em `/eventos-admin/portaria/{código}` (abordagem A). As outras abordagens eram o site público, que exigiria mover o leitor de QR, e um login automático com usuário fictício, com risco de acesso indevido. |
| Código do link | Assinatura HMAC do id do link, como no QR dos ingressos. O banco não guarda segredo, e o painel recalcula o link para mostrar de novo. |
| Limite de tentativas | 300 por minuto por IP nas rotas da portaria. |
| Botão no painel | "Link da portaria", na tela de check-in do painel, ao lado de "Sair". |

### Ajuste feito depois da aprovação

O desenho aprovado previa uma rota intermediária no `eventos-admin`, como a que o painel usa hoje (`app/api/eventos/admin/[[...path]]`), para levar as chamadas da portaria até a API. Ao conferir o código, apareceram dois problemas:

- **IP:** o limite por IP (`ThrottlerIpRealGuard`) lê o `X-Real-IP` que o nginx põe na requisição. Com a rota intermediária, a API recebe a chamada do contêiner do Next, e o `proxyRequest` não repassa esse cabeçalho. Todos os celulares de todas as portas cairiam no mesmo balde de 300 por minuto.
- **Cabeçalhos:** o `proxyRequest` só repassa uma lista fixa de cabeçalhos (`CABECALHOS_REPASSADOS`), e o código do link iria num cabeçalho novo.

Por isso, a tela da portaria chama a API **direto em `/api/eventos/portaria/...`**, do mesmo jeito que o site público de eventos chama `/api/eventos/public/...`. O nginx já encaminha `/api` para a API com `X-Real-IP` e com o limite `api_limit`, de 20 requisições por segundo por IP com folga de 40. Nada muda no nginx nem no `proxyRequest`.

## Estado atual que a mudança toca

- **`evento_checkins`:** `checked_in_by` é `NOT NULL` com FK para `users`. `desfeito_por` é opcional, com FK para `users`. A migration `0063` acrescentou `desfeito_em` e `desfeito_por`.
- **`EventosCheckinService`** (`services/api/src/modules/eventos/eventos-checkin.service.ts`): todo método recebe `actor: EventoActor`.
  - `carregarEvento` chama `assertSchoolScope(actor, evento.schoolId)`;
  - `gravarEntrada` grava `checkedInBy: actor.userId`;
  - `desfazer` grava `desfeitoPor: actor.userId`;
  - `minhasEntradas` filtra por `checkedInBy = actor.userId`;
  - `ultimaEntrada` faz `innerJoin(users)` para o nome de quem registrou.
- **`EventosCheckinController`** (`eventos/admin/:id/check-in`): usa `@UseGuards(AuthGuard, RolesGuard)`, `@ExactRoles()` e `@Roles(...EVENTOS_ADMIN_ROLES)`.
- **Rotas públicas:** `EventosPublicController` usa `@Public()`, `@UsarIpRealDoProxy()` e `@Throttle({ strict: { limit, ttl } })` em cada rota. O guard global é `ThrottlerIpRealGuard`, e não existe guard de autenticação global.
- **`token-ingresso.ts`:** `assinar(payload, secret)` faz HMAC-SHA256 em base64url com `EVENTOS_QR_SECRET`. `lerTokenIngresso` confere com `timingSafeEqual`.
- **Layout raiz do `eventos-admin`** (`app/layout.tsx`): exige sessão (`exigirSessao` → `/api/auth/me`) e envolve tudo em `TenantProvider` e `<Shell>`. O teste `app/admin-boundary.test.ts` lê esse arquivo e confere essas exigências.
- **Rotas do `eventos-admin`:** `app/page.tsx`, `app/eventos/`, `app/check-in/[id]/`, `app/inscricoes-evento/` e o proxy `app/api/eventos/admin/[[...path]]/`.
- **`TelaCheckIn`** (`features/eventos/check-in/tela-check-in.tsx`): recebe `{ eventId }` e importa as funções de `api-check-in.ts`, que chamam `/eventos-admin/api/eventos/admin/{id}/check-in/...`. Erro de login (`classificarErroCheckin(...).tipo === "LOGIN"`) recarrega a página. Não usa `useTenant`.

## Objetivos

1. Gerar, mostrar, copiar, compartilhar e desativar o link da portaria no painel.
2. Página `/eventos-admin/portaria/{código}` com a tela de check-in, sem login e sem o menu do Portal.
3. Rotas da API sem login, autorizadas só pelo código do link, presas ao evento do link e com limite por IP.
4. Entradas feitas pelo link gravadas com o link e o celular, e mostradas como "Link da portaria".
5. Desfazer pelo link restrito às entradas do mesmo link e do mesmo celular.
6. O mesmo serviço de check-in atende o painel e a portaria: regras, travas e contagem num lugar só.

## Fora do escopo

- Um link por sessão, por porta ou por pessoa.
- Nome de quem opera o link.
- Modo sem internet.
- Relatório de presença ou lista de quem entrou.
- Mudar as regras do cartão, da reentrada ou do desfazer feito pelo painel.

## Modelo de dados

Migration `0064_eventos_link_portaria.sql`:

```sql
CREATE TABLE "evento_links_portaria" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "event_id" uuid NOT NULL,
  "criado_por" uuid NOT NULL,
  "desativado_em" timestamp with time zone,
  "desativado_por" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "evento_links_portaria_event_id_eventos_id_fk"
    FOREIGN KEY ("event_id") REFERENCES "public"."eventos"("id") ON DELETE restrict,
  CONSTRAINT "evento_links_portaria_criado_por_users_id_fk"
    FOREIGN KEY ("criado_por") REFERENCES "public"."users"("id") ON DELETE restrict,
  CONSTRAINT "evento_links_portaria_desativado_por_users_id_fk"
    FOREIGN KEY ("desativado_por") REFERENCES "public"."users"("id") ON DELETE restrict,
  CONSTRAINT "ck_evento_links_portaria_desativado"
    CHECK (("desativado_em" IS NULL) = ("desativado_por" IS NULL))
);
CREATE UNIQUE INDEX "uq_evento_links_portaria_ativo"
  ON "evento_links_portaria" ("event_id") WHERE "desativado_em" IS NULL;

ALTER TABLE "evento_checkins" ALTER COLUMN "checked_in_by" DROP NOT NULL;
ALTER TABLE "evento_checkins" ADD COLUMN "link_id" uuid;
ALTER TABLE "evento_checkins" ADD COLUMN "aparelho" varchar(64);
ALTER TABLE "evento_checkins" ADD COLUMN "desfeito_por_link_id" uuid;
ALTER TABLE "evento_checkins" ADD CONSTRAINT "evento_checkins_link_id_evento_links_portaria_id_fk"
  FOREIGN KEY ("link_id") REFERENCES "public"."evento_links_portaria"("id") ON DELETE restrict;
ALTER TABLE "evento_checkins" ADD CONSTRAINT "evento_checkins_desfeito_por_link_id_evento_links_portaria_id_fk"
  FOREIGN KEY ("desfeito_por_link_id") REFERENCES "public"."evento_links_portaria"("id") ON DELETE restrict;
-- Toda entrada tem exatamente uma origem: um usuário do painel ou um link.
ALTER TABLE "evento_checkins" ADD CONSTRAINT "ck_evento_checkins_origem"
  CHECK (("checked_in_by" IS NULL) <> ("link_id" IS NULL));
-- O celular só existe nas entradas feitas pelo link, e é obrigatório nelas.
ALTER TABLE "evento_checkins" ADD CONSTRAINT "ck_evento_checkins_aparelho"
  CHECK (("link_id" IS NULL) = ("aparelho" IS NULL));
-- Entrada ativa não tem autor de desfazer. Entrada desfeita tem exatamente um.
ALTER TABLE "evento_checkins" ADD CONSTRAINT "ck_evento_checkins_desfeito"
  CHECK (
    ("desfeito_em" IS NULL AND "desfeito_por" IS NULL AND "desfeito_por_link_id" IS NULL)
    OR ("desfeito_em" IS NOT NULL AND (("desfeito_por" IS NULL) <> ("desfeito_por_link_id" IS NULL)))
  );
```

As linhas que já existem em produção cumprem as três regras: todas têm `checked_in_by`, nenhuma tem link, e o desfazer de hoje preenche `desfeito_em` e `desfeito_por` juntos. Se alguma linha não cumprir, a migration falha, e o `deploy.sh --migrar` para antes de trocar os serviços.

No schema Drizzle (`packages/db/src/schema/eventos.ts`):
- tabela nova `eventoLinksPortaria`, com os tipos `EventoLinkPortaria` e `NewEventoLinkPortaria`;
- `eventoCheckins`:
  - `checkedInBy` deixa de ser `notNull()`;
  - ganha as colunas `linkId`, `aparelho` e `desfeitoPorLinkId`.

## O código do link

Arquivo novo `services/api/src/modules/eventos/link-portaria.ts`:

- **Chave derivada:** `HMAC-SHA256(EVENTOS_QR_SECRET, "eventos:link-portaria")`. Uma chave separada impede que a assinatura de um link sirva como assinatura de QR de ingresso, e o contrário.
- **`gerarCodigoPortaria(linkId: string): string`** devolve `` `${linkId}.${assinatura}` ``, em que `assinatura` é o HMAC-SHA256 do `linkId` com a chave derivada, em base64url. O código tem cerca de 80 caracteres.
- **`lerCodigoPortaria(codigo: string): string | null`**:
  1. separa no último ponto;
  2. exige que a primeira parte seja um UUID;
  3. recalcula a assinatura e compara com `timingSafeEqual`, com a mesma checagem de tamanho de `lerTokenIngresso`;
  4. devolve o `linkId` ou `null`.

`obterSegredoQr` passa a ser exportado de `token-ingresso.ts` para os dois arquivos usarem a mesma leitura do segredo.

## Validade do link

Um link está **ativo** quando `desativado_em` é nulo. Um link ativo está **vencido** quando agora passou de `validoAte`:

- `validoAte` = maior `endsAt` entre as sessões do evento com status em `STATUS_SESSAO_CHECKIN` (`PUBLICADA`, `ESGOTADA`, `ENCERRADA`), mais 6 horas;
- se o evento não tem nenhuma sessão nesses status, `validoAte` é nulo e o link não vence. Nada se registra sem sessão aceita, porque toda ação passa por `sessaoAceita`.

`validoAte` é calculado a cada uso. Se uma sessão mudar de data, a validade acompanha.

## API

### Serviço do link: `EventosLinkPortariaService`

Arquivo `eventos-link-portaria.service.ts`.

**Tipos:**

```ts
// @essencia/shared/types
type LinkPortaria = {
  codigo: string;
  criadoEm: string;
  criadoPorNome: string;
  validoAte: string | null;
  vencido: boolean;
};
```

**Painel (recebem `actor`, carregam o evento e chamam `assertSchoolScope`):**
- **`atual(eventId, actor)`** devolve `{ link: LinkPortaria | null }`, com o link ativo do evento, vencido ou não.
- **`gerar(eventId, actor)`** roda numa transação:
  1. trava a linha do evento (`SELECT ... FROM eventos WHERE id = $1 FOR UPDATE`) para que dois "Gerar" simultâneos sejam atendidos um depois do outro;
  2. desativa o link ativo, se houver (`desativado_em = agora`, `desativado_por = actor.userId`);
  3. insere o link novo;
  4. devolve `{ link }`.

  O índice único parcial `uq_evento_links_portaria_ativo` é a segunda barreira.
- **`desativar(eventId, actor)`** desativa o link ativo e devolve `{ link: null }`. Sem link ativo, devolve `{ link: null }` sem erro.

**Portaria:**
- **`resolver(codigo: string | undefined)`** devolve `{ linkId, eventId }`. Ordem das checagens:
  1. código ausente ou `lerCodigoPortaria` devolve `null`: `404 LINK_PORTARIA_INVALIDO`;
  2. link inexistente: `404 LINK_PORTARIA_INVALIDO`;
  3. link desativado ou vencido: `410 LINK_PORTARIA_ENCERRADO`.

### Operador do check-in

`EventosCheckinService` passa a receber um operador em vez de `actor`:

```ts
// eventos-checkin.service.ts (só na API)
export type OperadorCheckin =
  | { tipo: "USUARIO"; actor: EventoActor }
  | { tipo: "LINK"; linkId: string; aparelho: string };
```

Muda só onde o operador importa:

| Ponto | `USUARIO` | `LINK` |
|-------|-----------|--------|
| `carregarEvento` | `assertSchoolScope(actor, ...)`, como hoje | Sem checagem de escola: o `eventId` vem do próprio link, resolvido pelo controller |
| `gravarEntrada` | `checkedInBy = actor.userId` | `linkId`, `aparelho` |
| `desfazer`: quem pode | Qualquer entrada da sessão do evento, como hoje | Só entrada com `link_id` e `aparelho` iguais aos do operador. Senão, `403 CHECKIN_DE_OUTRO_APARELHO` |
| `desfazer`: o que grava | `desfeito_por = actor.userId` | `desfeito_por_link_id = linkId` |
| `minhasEntradas` | Filtra `checked_in_by = actor.userId` | Filtra `link_id` e `aparelho` |

`ultimaEntrada` troca o `innerJoin(users)` por `leftJoin(users)` e devolve `porNome = users.name ?? "Link da portaria"`. Entradas feitas por um link já desativado também aparecem como "Link da portaria".

O `EventosCheckinController` atual passa `{ tipo: "USUARIO", actor }`. O comportamento do painel não muda.

O link é conferido no começo de cada requisição, e não dentro da transação de escrita. Uma confirmação que começou um instante antes de "Gerar novo link" ainda termina, e a próxima já é recusada.

### Rotas do painel (com login)

No `EventosCheckinController`, com os mesmos guards e perfis:

| Rota | Serviço |
|------|---------|
| `GET eventos/admin/:id/check-in/link` | `atual` |
| `POST eventos/admin/:id/check-in/link` | `gerar` |
| `POST eventos/admin/:id/check-in/link/desativar` | `desativar` |

### Rotas da portaria (sem login)

Controller novo `EventosPortariaController` (`eventos-portaria.controller.ts`), em `eventos/portaria/check-in`, com `@Public()`, `@UsarIpRealDoProxy()` e `@Throttle({ strict: { limit: 300, ttl: 60000 } })` em cada rota.

Cabeçalhos:
- `x-portaria-codigo`: o código do link. Vai num cabeçalho para não aparecer no endereço nem em cada linha de log da API;
- `x-portaria-aparelho`: o identificador do celular. Precisa casar com `^[A-Za-z0-9_-]{16,64}$`; senão, `400`. As rotas que só leem (`sessoes` e `consultar`) também o exigem, para manter uma regra só.

Cada rota chama `resolver` e então o `EventosCheckinService` com `eventId = link.eventId` e o operador `{ tipo: "LINK", linkId, aparelho }`:

| Rota | Corpo e resposta |
|------|------------------|
| `GET sessoes` | `SessoesCheckin`, como no painel |
| `POST consultar` | Corpo e resposta de `consultar` no painel |
| `POST confirmar` | Idem |
| `POST reentrada` | Idem |
| `POST entradas/:checkinId/desfazer` | Idem |
| `GET minhas-entradas?sessaoId=` | Idem, filtrado pelo link e pelo celular |

O cookie de sessão do Portal, se o celular tiver um, é ignorado nessas rotas.

## Telas

### Separar o login do painel

| Antes | Depois |
|-------|--------|
| `app/layout.tsx` exige sessão e desenha `TenantProvider` + `Shell` | `app/layout.tsx` fica com `html`, `body`, a fonte, os dois `globals.css`, o `Toaster` e o `metadata` |
| — | `app/(painel)/layout.tsx` com `exigirSessao`, `TenantProvider` e `<Shell>` |
| `app/page.tsx`, `app/eventos/`, `app/check-in/`, `app/inscricoes-evento/` | Os mesmos, dentro de `app/(painel)/`, com os testes ao lado |
| `app/api/` | Continua na raiz. Route handlers não usam layout |
| — | `app/portaria/[codigo]/page.tsx`, fora do grupo |

O grupo `(painel)` não entra no endereço, então nenhuma URL do painel muda.

`app/admin-boundary.test.ts` passa a conferir:
- que a exigência de sessão, o `TenantProvider` e o `<Shell>` estão em `app/(painel)/layout.tsx`;
- que `app/layout.tsx` não exige sessão nem desenha o `Shell`;
- que as únicas pastas de rota fora de `(painel)` são `api` e `portaria`. Uma página nova criada por engano fora do grupo derruba o teste.

### Página da portaria

`app/portaria/[codigo]/page.tsx`:
- `metadata`: título "Check-in | Essência", `robots: { index: false, follow: false }` e `referrer: "no-referrer"`;
- repassa o `codigo` para `TelaPortaria`, um Client Component.

`features/eventos/check-in/tela-portaria.tsx`:
- obtém o identificador do celular com `obterAparelho()`;
- cria o cliente da portaria e desenha `TelaCheckIn` no modo portaria;
- quando o cliente acusa link encerrado ou inválido, troca a tela inteira pela mensagem: **"Este link não funciona mais. Peça o link novo à escola."**

`features/eventos/check-in/aparelho-portaria.ts`:
- **`obterAparelho()`** lê `essencia:portaria:aparelho` no `localStorage`;
- se não existir, cria 32 caracteres hexadecimais com `crypto.getRandomValues` e grava. Usa `getRandomValues` em vez de `randomUUID` porque funciona em Safari mais antigo;
- se o `localStorage` não estiver disponível, guarda o valor em memória enquanto a página estiver aberta.

### Cliente do check-in

`features/eventos/check-in/cliente-check-in.ts` define a interface que a tela usa:

```ts
interface ClienteCheckin {
  listarSessoes(): Promise<SessoesCheckin>;
  consultar(input: ConsultarCheckinInput): Promise<CartaoCheckin>;
  confirmar(input: ConfirmarCheckinInput): Promise<RespostaEntradaCheckin>;
  reentrada(input: ReentradaCheckinInput): Promise<RespostaEntradaCheckin>;
  desfazer(checkinId: string): Promise<{ contagem: ContagemCheckin }>;
  ultimasEntradas(sessaoId: string): Promise<EntradaCheckinResumo[]>;
}
```

- **`criarClientePainel(eventId)`** embrulha as funções que já existem em `api-check-in.ts`.
- **`criarClientePortaria(codigo, aparelho)`** fica em `api-portaria.ts`. Chama `/api/eventos/portaria/check-in/...` com os dois cabeçalhos e usa o mesmo prazo de 10 s (`buscarComPrazo`), que passa a ser exportado de `api-check-in.ts`.

`classificarErroCheckin` ganha dois tipos:
- `LINK_ENCERRADO`, para `LINK_PORTARIA_INVALIDO` e `LINK_PORTARIA_ENCERRADO`;
- `LIMITE`, para `429`.

### `TelaCheckIn`

Props novas: `{ cliente: ClienteCheckin; modo: "PAINEL" | "PORTARIA"; eventId?: string; onLinkEncerrado?: () => void }`. Todas as chamadas passam pelo `cliente`.

| Ponto | `PAINEL` | `PORTARIA` |
|-------|----------|------------|
| Topo | "Sair" e "Link da portaria" | Nome do evento. Sem "Sair" |
| Título da lista | "Minhas últimas entradas" | "Últimas entradas deste celular" |
| Erro `LOGIN` | Recarrega a página, como hoje | Não acontece |
| Erro `LINK_ENCERRADO` | Não acontece | Chama `onLinkEncerrado` |

A página `app/(painel)/check-in/[id]/page.tsx` passa a desenhar uma casca cliente que monta `criarClientePainel(id)` e `TelaCheckIn` no modo painel.

### Quadro "Link da portaria" (painel)

`features/eventos/check-in/quadro-link-portaria.tsx` e `api-link-portaria.ts` (chamadas por `/eventos-admin/api/eventos/admin/{id}/check-in/link`, pelo proxy atual).

O botão "Link da portaria", no topo da tela de check-in do painel, abre o quadro por cima da tela.

| Estado | O que mostra |
|--------|--------------|
| Carregando | "Carregando…" |
| Sem link | "Nenhum link ativo." e **Gerar link** |
| Link válido | O endereço completo (`{origem}/eventos-admin/portaria/{codigo}`), **Copiar link**, **Compartilhar** (só onde existir `navigator.share`), "Vale até domingo 14/12, 23h" (ou "Vale enquanto o evento tiver sessões", quando `validoAte` é nulo), "Gerado por Fulana em 07/12, 14h", **Gerar novo link** e **Desativar link** |
| Link vencido | "Este link venceu em …", **Gerar novo link** e **Desativar link** |
| Erro | "Não foi possível carregar o link. Tente de novo." e um botão para tentar de novo |

Confirmações:
- **Gerar novo link:** "Quem estiver usando o link atual vai parar de conseguir fazer check-in. Gerar novo link?"
- **Desativar link:** "Quem estiver usando o link vai parar de conseguir fazer check-in. Desativar?"

"Copiar link" usa `navigator.clipboard.writeText` e mostra "Link copiado". Se o navegador recusar, o endereço fica selecionado para copiar à mão.

## Erros

**Tela da portaria**

| Caso | O que a tela faz |
|------|------------------|
| `404 LINK_PORTARIA_INVALIDO` ou `410 LINK_PORTARIA_ENCERRADO`, em qualquer chamada | Tela cheia: "Este link não funciona mais. Peça o link novo à escola." A câmera é desligada |
| `429` | No cartão ou acima do campo: "Muitas leituras seguidas. Espere alguns segundos." |
| `403 CHECKIN_DE_OUTRO_APARELHO` | Aviso: "Esta entrada não foi feita neste celular." A lista é recarregada |
| Sem conexão, `409 CHECKIN_SITUACAO_MUDOU`, `409 SESSAO_INDISPONIVEL_CHECKIN`, `409 CHECKIN_TEM_REENTRADA`, `409 CHECKIN_JA_DESFEITO` | Igual ao check-in do painel |
| Evento sem sessão aceita | "Nenhuma sessão disponível para check-in." (sem botão "Sair") |
| `localStorage` indisponível | O identificador vale enquanto a página estiver aberta. Ao recarregar, a lista recomeça vazia, e as entradas continuam gravadas |

**Painel**

| Caso | O que acontece |
|------|----------------|
| Erros das rotas do link | Mensagem no próprio quadro. A tela de check-in continua funcionando |
| `401` | Recarrega a página, como hoje |

## Testes

Primeiro o teste, depois o código.

**API (`services/api`)**
- `link-portaria.spec.ts`:
  - o código gerado é lido de volta e devolve o `linkId`;
  - é recusado o código com assinatura alterada, com `linkId` trocado, truncado, sem ponto, com primeira parte que não é UUID, vazio, ou com a assinatura de um QR de ingresso.
- `eventos-link-portaria.service.spec.ts`, contra Postgres real:
  - `gerar` cria o link e `atual` o devolve com `validoAte` correto;
  - `gerar` de novo desativa o anterior;
  - dois `gerar` simultâneos (`Promise.all`) deixam um link ativo;
  - `desativar` sem link não dá erro;
  - `resolver` recusa código inválido (`404`), link desativado (`410`) e link vencido (`410`, com sessão que terminou há mais de 6 horas);
  - evento sem sessão aceita: o link não vence;
  - evento de outra escola: `assertSchoolScope` recusa.
- `eventos-checkin.service.spec.ts`, com casos novos:
  - confirmar pelo link grava `link_id` e `aparelho`, com `checked_in_by` nulo;
  - o banco recusa entrada sem origem, com as duas origens, ou com link e sem celular;
  - `ultimaEntrada.porNome` é "Link da portaria" para entrada feita pelo link;
  - o celular B do mesmo link não desfaz entrada do celular A (`403`);
  - outro link não desfaz entrada do primeiro (`403`);
  - o painel desfaz entrada feita pelo link e grava `desfeito_por`;
  - o link desfaz a própria entrada e grava `desfeito_por_link_id`;
  - `minhasEntradas` pelo link devolve só as do celular;
  - duas confirmações simultâneas do mesmo ingresso, uma pelo painel e outra pelo link, geram uma entrada e um `409`.
- `eventos-portaria.controller.spec.ts`:
  - as rotas funcionam sem sessão;
  - sem `x-portaria-codigo`: `404`;
  - `x-portaria-aparelho` fora do formato: `400`;
  - o evento usado é o do link.
- `eventos-checkin.controller.spec.ts`: as rotas de link exigem os perfis de `EVENTOS_ADMIN_ROLES`.

**Painel (`apps/eventos-admin`, vitest)**
- `admin-boundary.test.ts`: as regras novas de "Separar o login do painel".
- `aparelho-portaria.test.ts`: cria e reaproveita o identificador; funciona sem `localStorage`.
- `api-portaria.test.ts`: usa `/api/eventos/portaria/check-in/...` com os dois cabeçalhos; `404`/`410` viram `LINK_ENCERRADO`; `429` vira `LIMITE`.
- `tela-check-in.test.tsx`, com os casos atuais passando por um cliente falso, mais:
  - o modo portaria mostra o nome do evento, não mostra "Sair" e usa o título "Últimas entradas deste celular";
  - `LINK_ENCERRADO` chama `onLinkEncerrado`.
- `tela-portaria.test.tsx`: link encerrado troca a tela pela mensagem e desliga a câmera.
- `quadro-link-portaria.test.tsx`:
  - estados sem link, válido, vencido e erro;
  - "Gerar novo link" e "Desativar link" pedem confirmação;
  - "Copiar link" copia o endereço completo.

**Manual, antes do deploy:**
- abrir o link num Android (Chrome) e num iPhone (Safari) sem login no Portal: ler QR, digitar número, liberar reentrada e desfazer;
- num segundo celular com o mesmo link, conferir que a lista dele começa vazia e que o "Desfazer" do primeiro não aparece;
- com o link aberto num celular, gerar um link novo no painel e ver a tela "Este link não funciona mais";
- conferir que `/eventos-admin/portaria/{código}` não mostra menu nem dados do Portal, e que `/eventos-admin` sem login ainda leva ao login.

## Implantação

- A migration `0064` exige `./scripts/deploy.sh --migrar`.
- Sem variável nova: a assinatura usa `EVENTOS_QR_SECRET`, já presente em produção.
- Sem mudança no nginx: `/api` e `/eventos-admin/` já são encaminhados.
- A mudança de layout troca a pasta das páginas do `eventos-admin`, então o deploy reconstrói esse app.
