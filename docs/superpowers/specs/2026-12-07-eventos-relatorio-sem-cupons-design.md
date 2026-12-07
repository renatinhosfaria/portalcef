# Relatório de vendas sem o bloco "Cupons e pacotes" — Design

**Data:** 2026-12-07
**Status:** aprovado em 2026-12-07
**Contexto:** a escola pediu para tirar a parte de cupons e pacotes do relatório de vendas do evento.

## Decisão

- Sai do relatório de vendas, na tela e no PDF, o bloco "Cupons e pacotes": uma linha por cupom usado e a linha "Desconto por quantidade (regra antiga)".
- A coluna "Pacotes" da tabela "Por tipo de ingresso" continua.
- O relatório financeiro não muda e continua mostrando "(-) Desconto de cupons".

## Como

- A mudança fica só em `visaoVendas` (`apps/eventos-admin/features/eventos/relatorios/visao-relatorio.ts`), que monta os blocos para a tela e para o PDF. O bloco e o código que só servia a ele (`linhasCupons`) saem.
- A API continua igual: `RelatorioVendasEvento` mantém `cupons` e `descontoQuantidadeAntigo`, e o cálculo não muda. Assim, o bloco pode voltar sem mexer na API, e o deploy reconstrói só o `eventos-admin`, sem migration.

## Testes (antes do código)

Em `visao-relatorio.test.ts`:
- a lista de blocos de vendas passa a ser `["Por sessão", "Entradas na portaria", "Por tipo de ingresso"]`;
- um teste novo confere que o bloco "Cupons e pacotes" não aparece, mesmo com cupom usado e desconto antigo na resposta da API;
- saem os testes que conferiam o conteúdo do bloco e a parte do bloco no teste "sem vendas".
