# "Vendas encerradas" em vez de "Esgotada" no site de eventos

**Data:** 07/12/2026 · **Status:** aprovado pelo Renato ("Sem mexer no tipo")

## Problema

A API devolvia `sold_out` em duas situações diferentes: quando a sessão não tinha
lugar livre e quando a janela de vendas estava fora do horário (ainda não aberta ou
já encerrada). O site traduzia `sold_out` como "Esgotada". No Ballet de 07/12/2026,
a venda fecha às 19h com 179 lugares livres, e a página passaria a mostrar "Esgotada".

## Desenho

**API (`eventos.service.ts`):**
- `sold_out` só quando não há lugar livre, mesmo que a venda também esteja fechada.
- Com lugar livre e fora da janela de vendas: `unavailable`, valor que já existia
  no tipo `availability` e não era usado.
- Cartão do evento (`listarPublicados`): `available` se alguma sessão está à venda;
  senão `unavailable` se alguma tem lugar livre; senão `sold_out`.

**Site (`apps/eventos`):**
- Lista de sessões, para `unavailable`:
  - se `salesStartsAt` ainda não chegou: selo "Vendas em breve" e o aviso
    "As vendas abrem em DD/MM às 9h.";
  - nos outros casos: selo "Vendas encerradas" e o aviso
    "As vendas para esta sessão foram encerradas.".
- `sold_out` continua com "Esgotada" e "Sessão esgotada.".
- Cartão do evento e destaque da página inicial: `unavailable` → "Vendas encerradas".

## Sem mudança em `packages/shared`

O tipo não muda. Por isso o deploy só reconstrói a API e o site de eventos.

**Limitação aceita:** o cartão da página inicial não recebe as datas de venda. Num
evento futuro cuja venda ainda não abriu, ele mostraria "Vendas encerradas"; a lista
de sessões do evento mostra o certo ("Vendas em breve"). Hoje não há evento nessa
situação.

## Testes

- API: `eventos.service.spec.ts`, bloco "disponibilidade pública fora da janela
  de vendas" (sessão e cartão).
- Site: `detalhe-evento-ingresso.test.tsx` (três estados da lista de sessões) e
  `catalogo-eventos.test.tsx` (rótulo do cartão).
- Junto: o teste do checkout tinha uma reserva fixa que expirava em
  07/12/2026 às 15h30 e passou a falhar nesse dia. A data foi movida para 2099.
