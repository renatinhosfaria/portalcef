# Relatórios da loja com filtros por período

## Intenção

Disponibilizar dados reais da loja no módulo `loja-admin` para vendas, estoque e interesse, com filtro por data inicial e data final. A tela atual já possui as abas, mas três delas exibem apenas um estado de preparação.

## Objetivos

- Exibir relatório de vendas agrupado por período e produto, usando a data de confirmação do pagamento (`shop_orders.paidAt`).
- Exibir movimentações de estoque registradas no livro razão (`shop_inventory_ledger.createdAt`), agrupadas por tipo e produto.
- Exibir demanda de interesse usando as solicitações criadas no período (`shop_interest_requests.createdAt`), agrupada por produto e variante.
- Aplicar o escopo de escola e unidade definido pela sessão do usuário em todas as consultas.
- Permitir selecionar data inicial e final, com limites inclusivos e validação de intervalo.
- Manter a aba de pré-venda existente funcionando.

## Fora do escopo

- Exportação CSV ou PDF.
- Comparação entre períodos.
- Alteração dos dados da loja.
- Regras de pagamento ou estoque diferentes das já usadas no módulo `shop`.

## Definições dos relatórios

### Vendas

Considera pedidos com status `PAGO` ou `RETIRADO`, `paidAt` preenchido e `paidAt` dentro do período. O resumo deve informar quantidade de pedidos, valor total e itens vendidos agrupados por produto e tamanho. Vendas presenciais entram pelo mesmo critério, pois são gravadas como pedidos pagos.

### Estoque

Considera lançamentos do `shop_inventory_ledger` cujo `createdAt` esteja no período. O resumo deve informar entradas, saídas, reservas, liberações e ajustes, com quantidade total por tipo e detalhamento por produto e tamanho. O saldo atual continua vindo de `shop_inventory` e é exibido junto ao resumo do período.

### Interesse

Considera `shop_interest_requests.createdAt` dentro do período e seus itens associados. O resumo deve informar quantidade de solicitações, quantidade de itens interessados, distribuição por status e ranking por produto e tamanho.

## Interface da API

Serão criados endpoints administrativos separados, todos aceitando `startDate` e `endDate` no formato `YYYY-MM-DD`:

- `GET /shop/admin/reports/sales`
- `GET /shop/admin/reports/inventory`
- `GET /shop/admin/reports/interest`

Quando o filtro não for informado, a interface usará o mês corrente. A API validará datas inválidas, exigirá `startDate <= endDate` e transformará o intervalo em início inclusivo e fim exclusivo do dia seguinte ao `endDate`, respeitando o fuso operacional do servidor.

Cada endpoint retornará `{ success: true, data: ... }` e seguirá o escopo de tenant aplicado pelo `ShopAdminController`.

## Interface da tela

A página `/relatorios` terá um seletor de data inicial, um seletor de data final e uma ação para aplicar o período. A aba ativa fará a consulta do próprio relatório. Cada aba exibirá cards de totais e uma tabela com os agrupamentos definidos acima. Erros de API serão mostrados como erro, sem converter a resposta em dados vazios.

## Abordagens consideradas

1. Uma API única recebendo o tipo do relatório. Reduz o número de rotas, mas mistura contratos e regras de três consultas diferentes.
2. Uma rota por relatório, todas com o mesmo filtro de período. Foi escolhida porque preserva a separação atual do módulo `shop-admin` e permite evoluir cada relatório sem contrato genérico.
3. Calcular os relatórios no frontend a partir de pedidos e estoque. Foi descartada porque desloca regras de negócio para a interface e pode carregar dados excessivos.

## Decisões em aberto para o construtor

- Reutilizar os serviços existentes quando eles já entregarem o mesmo dado, adicionando apenas parâmetros de período quando necessário.
- Criar testes unitários dos serviços e testes de contrato do controller antes das consultas de produção.
- Atualizar os testes da página para confirmar filtros, chamadas de API e renderização dos dados reais.

