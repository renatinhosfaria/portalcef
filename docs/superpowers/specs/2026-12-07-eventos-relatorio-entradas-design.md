# Entradas na portaria no relatório de vendas do evento — Design

**Data:** 2026-12-07
**Status:** implementado em 2026-12-07 na branch `feat/eventos-relatorio-entradas`
**Contexto:** depois que o link da portaria entrou em produção, o Renato perguntou em qual relatório os check-ins aparecem. Hoje nenhum relatório mostra as entradas.

## Intenção

As entradas registradas na porta só aparecem em dois lugares: no contador da tela de check-in ("X de Y entraram") e no selo "Usado" de cada ingresso na aba Pedidos. A direção não tem como ver, depois do evento, quantas pessoas vieram em cada sessão.

O relatório de vendas passa a mostrar quantos ingressos já entraram, por sessão e no total, e a presença em porcentagem. O PDF acompanha a tela.

Sucesso é: depois do evento, a diretora abre o relatório de vendas e vê quantas pessoas entraram em cada sessão. Esses números batem com o contador da tela de check-in.

## Decisões tomadas com o Renato

| Tema | Decisão |
|------|---------|
| Detalhe | Só os números: quantos entraram, quantos não entraram e a presença. Sem quem confirmou, sem reentradas e sem lista de nomes. |
| Lugar | Dois cartões no resumo e um bloco próprio, "Entradas na portaria", logo depois de "Por sessão". A tabela "Por sessão" não muda. |

Esta spec revê um item que a spec dos relatórios (`2026-12-03-eventos-relatorios-design.md`) deixou fora do escopo: "presença na portaria (check-in)".

## Estado atual que a mudança toca

- `montarRelatorioVendas` (`services/api/src/modules/eventos/relatorios-evento.ts`) já recebe em `dados.ingressos` o `status` de cada ingresso do evento. Uma entrada confirmada deixa o ingresso `USADO`. Desfazer a entrada devolve o ingresso a `EMITIDO`. Uma reentrada não muda o status.
- Ingresso válido é `EMITIDO` ou `USADO` (`STATUS_INGRESSO_VALIDO`). Na tabela "Por sessão", `vendidos` conta os ingressos válidos de pedidos pagos e `cortesias`, os ingressos válidos de pedidos `origin = CORTESIA`. Os dois usam a sessão do pedido.
- O contador da tela de check-in (`EventosCheckinService.consultaContagem`) usa como `total` os ingressos válidos de pedidos pagos, inclusive cortesias, que nascem `CONFIRMADO`. Como `entraram`, usa os `USADO` desses ingressos. Ele agrupa pela sessão do ingresso. Hoje nenhum código muda um ingresso de sessão (a tabela `evento_transferencias` não é usada), então a sessão do ingresso é sempre a do pedido.
- A tela e o PDF desenham o relatório a partir da mesma visão, `visaoVendas` (`apps/eventos-admin/features/eventos/relatorios/visao-relatorio.ts`), com cartões (`CartaoRelatorio`) e blocos (`BlocoRelatorio`). Na tela, o `detalhe` de um cartão aparece como selo de aviso em âmbar, por isso não serve para mostrar a porcentagem.
- `services/api` lê `@essencia/shared` pelo `dist`. Depois de mudar os tipos, é preciso rodar o build do shared antes do jest da API.

## Objetivos

- Mostrar no relatório de vendas, na tela e no PDF, quantos ingressos já entraram e a presença, no evento inteiro e por sessão.
- Usar a mesma regra do contador da tela de check-in, para que os números batam.

## Fora do escopo

- Quem confirmou cada entrada (pessoa do painel ou link da portaria) e quantas reentradas houve.
- Lista nominal de quem entrou ou de quem faltou.
- Horário das entradas e entradas por hora.
- Qualquer mudança no relatório financeiro, na tabela "Por sessão", no check-in, no banco ou nas permissões.

## Regras

- **Ingressos** de uma sessão: `vendidos + cortesias` da sessão, com as regras que a tabela "Por sessão" já usa.
- **Entraram:** os ingressos `USADO` entre esses. Cada ingresso conta uma vez, mesmo que tenha reentrada. Uma entrada desfeita deixa de contar, porque o ingresso volta a `EMITIDO`. Entram as confirmadas pelo painel e pelo link da portaria.
- **Não entraram:** `ingressos − entraram`.
- **Presença:** `entraram ÷ ingressos`, de 0 a 1. Vale 0 quando a sessão não tem ingresso, sem divisão por zero.
- No resumo, as mesmas contas valem para o evento inteiro: ingressos = `ingressosVendidos + cortesias`, e entraram = soma das sessões.
- Sessões canceladas ou em rascunho seguem a regra: os ingressos válidos que tiverem contam.

## API

Nenhuma rota, consulta ou permissão nova. `GET /eventos/admin/:id/relatorios/vendas` ganha quatro campos em `RelatorioVendasEvento` (`packages/shared/src/types/eventos.ts`):

```typescript
resumo: {
  // ...campos atuais
  entraram: number;
  presenca: number; // 0 a 1
};
sessoes: Array<{
  // ...campos atuais
  entraram: number;
  presenca: number; // 0 a 1
}>;
```

`montarRelatorioVendas` calcula os quatro a partir de `dados.ingressos`, que já traz o status. O relatório financeiro não muda.

## Tela e PDF

Tudo muda em `visaoVendas`. A tela (`aba-relatorio.tsx`) e o PDF (`documento-relatorio.tsx`) já desenham cartões e blocos de forma genérica e não mudam.

**Cartões do resumo:** dois cartões novos, logo depois de "Ocupação":

- "Entraram", com `resumo.entraram`;
- "Presença", com `resumo.presenca` em porcentagem (`formatarPercentual`).

**Bloco "Entradas na portaria":** logo depois de "Por sessão".

| Coluna | Valor |
|--------|-------|
| Sessão | Data e hora da sessão (`formatarDataHora`), como em "Por sessão" |
| Ingressos | `vendidos + cortesias` |
| Entraram | `entraram` |
| Não entraram | `ingressos − entraram` |
| Presença | `presenca` (`formatarPercentual`) |

- Uma linha por sessão com pelo menos um ingresso, na ordem de "Por sessão". Sessões sem ingresso ficam de fora.
- Linha de total, quando houver alguma linha: "Total", os ingressos e as entradas do resumo, a diferença entre os dois e a presença do resumo.
- Sem nenhuma linha, o bloco mostra "Nenhum ingresso emitido até agora."

Exemplo:

| Sessão | Ingressos | Entraram | Não entraram | Presença |
|--------|-----------|----------|--------------|----------|
| 06/12 19:00 | 180 | 171 | 9 | 95% |
| 07/12 19:00 | 170 | 116 | 54 | 68% |
| Total | 350 | 287 | 63 | 82% |

## Testes

Todos escritos antes do código, seguindo TDD.

**Cálculo** (`relatorios-evento.spec.ts`):
- um ingresso `USADO` de pedido pago conta em `entraram`, e um `EMITIDO` não;
- um ingresso `USADO` de cortesia conta em `entraram`;
- ingressos `REEMITIDO`, `REVOGADO` e `CANCELADO` não contam na base nem em `entraram`;
- a presença da sessão é `entraram ÷ (vendidos + cortesias)`;
- uma sessão sem ingresso tem presença 0;
- o resumo soma as entradas das sessões, e a presença do resumo usa `ingressosVendidos + cortesias`;
- um evento sem ingresso tem `entraram` 0 e presença 0.

**Visão** (`visao-relatorio.test.ts`):
- os cartões "Entraram" e "Presença" vêm logo depois de "Ocupação";
- o bloco "Entradas na portaria" vem logo depois de "Por sessão", com as cinco colunas;
- a sessão sem ingresso fica fora do bloco;
- a linha de total soma as sessões e usa a presença do resumo;
- sem ingresso, o bloco mostra "Nenhum ingresso emitido até agora." e não tem total.

**PDF** (`documento-relatorio.test.tsx`): o documento de vendas mostra o bloco "Entradas na portaria".

Os exemplos de resposta (`exemplos-relatorio.ts`) ganham os campos novos.

## Entrega

Não há migration. O deploy é `./scripts/deploy.sh`, sem `--migrar`. As entradas já registradas, inclusive as da sessão de 07/12/2026, aparecem no relatório assim que a versão nova entrar no ar.
