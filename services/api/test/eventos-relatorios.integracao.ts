import { randomUUID } from 'node:crypto';
import { closeDb, eq, eventoCupons, eventoIngressos, eventoInventarioAssentos, eventoItensPedido, eventoMapaAssentos, eventoMapas, eventoPagamentos, eventoParticipantes, eventoPedidos, eventoSessoes, eventoTiposIngresso, eventos, getDb, schools, sql } from '@essencia/db';
import { EventosPagamentosService } from '../src/modules/eventos/eventos-pagamentos.service';
import { EventosRelatoriosService } from '../src/modules/eventos/eventos-relatorios.service';
import { EventosTaxasStripeService } from '../src/modules/eventos/eventos-taxas-stripe.service';
import { montarRelatorioFinanceiro, montarRelatorioVendas } from '../src/modules/eventos/relatorios-evento';

if (process.env.EVENTOS_BANCO_TESTE !== '1' || !process.env.DATABASE_URL?.endsWith('/eventos_teste')) {
  throw new Error('Integração permitida somente no banco descartável eventos_teste. Use scripts/testar-concorrencia-eventos.sh.');
}
const db = getDb();
const banco = { db } as any;
const AGORA = new Date('2026-12-03T15:00:00Z');
const HORA_MS = 60 * 60 * 1000;

afterAll(async () => { await closeDb(); });

async function criarEvento(titulo: string, assentos: number) {
  const [escola] = await db.insert(schools).values({ name: 'Escola de teste', code: randomUUID() }).returning();
  const [evento] = await db.insert(eventos).values({ schoolId: escola.id, slug: randomUUID(), title: titulo, status: 'PUBLICADO' }).returning();
  const [mapa] = await db.insert(eventoMapas).values({ eventId: evento.id, originalFileKey: 'teste', status: 'CONFIRMADO' }).returning();
  const lugares = await db.insert(eventoMapaAssentos).values(Array.from({ length: assentos }, (_, i) => ({ mapId: mapa.id, rowLabel: 'A', seatNumber: String(i + 1), x: i, y: 0 }))).returning();
  const sessao = async (startsAt: Date) => {
    const [criada] = await db.insert(eventoSessoes).values({ eventId: evento.id, mapId: mapa.id, startsAt, endsAt: new Date(startsAt.getTime() + HORA_MS), capacity: assentos, status: 'PUBLICADA' }).returning();
    return criada;
  };
  const tipo = async (name: string, priceCents: number, lugaresPorPacote = 1) => {
    const [criado] = await db.insert(eventoTiposIngresso).values({ eventId: evento.id, name, priceCents, lugaresPorPacote }).returning();
    return criado;
  };
  return { evento, lugares, sessao, tipo };
}

/** Insere o pedido como o checkout o deixaria no banco: participante, itens, ingressos e pagamento. */
async function criarPedido(base: Awaited<ReturnType<typeof criarEvento>>, p: {
  numero: string; sessionId: string; inventarioId: string; origin: 'VENDA' | 'CORTESIA'; status: any; totalCents: number;
  descontoOferta?: number; descontoCupom?: number; cupomId?: string;
  itens: Array<{ ticketTypeId: string; totalPriceCents: number }>; ingressos: Array<{ itemIndice: number; status: any }>;
  pagamento?: Partial<typeof eventoPagamentos.$inferInsert> & { method: 'card' | 'pix' };
}) {
  const [pedido] = await db.insert(eventoPedidos).values({
    eventId: base.evento.id, sessionId: p.sessionId, orderNumber: p.numero, status: p.status, origin: p.origin, totalCents: p.totalCents,
    // Sem desconto fica nulo no banco: carregarDados converte em 0.
    offerDiscountCents: p.descontoOferta ?? null, couponDiscountCents: p.descontoCupom ?? null, appliedCouponId: p.cupomId ?? null,
    idempotencyKey: randomUUID(),
  }).returning();
  const [participante] = await db.insert(eventoParticipantes).values({ eventId: base.evento.id, orderId: pedido.id, type: 'CONVIDADO', fullName: 'Participante de teste' }).returning();
  const itens = await db.insert(eventoItensPedido).values(p.itens.map((item) => ({
    orderId: pedido.id, inventorySeatId: p.inventarioId, ticketTypeId: item.ticketTypeId, unitPriceCents: item.totalPriceCents, totalPriceCents: item.totalPriceCents,
  }))).returning();
  if (p.ingressos.length > 0) {
    await db.insert(eventoIngressos).values(p.ingressos.map((ingresso) => ({
      orderId: pedido.id, itemId: itens[ingresso.itemIndice].id, sessionId: p.sessionId, inventorySeatId: p.inventarioId, participantId: participante.id,
      numero: randomUUID().slice(0, 8), status: ingresso.status, signedToken: randomUUID(), qrPayload: randomUUID(),
    })));
  }
  if (p.pagamento) {
    await db.insert(eventoPagamentos).values({ orderId: pedido.id, expectedAmountCents: p.totalCents, status: 'APROVADO', ...p.pagamento });
  }
  return pedido;
}

describe('Relatórios do evento com PostgreSQL real', () => {
  it('as consultas dos relatórios alimentam o cálculo com os números do cenário', async () => {
    const base = await criarEvento('Espetáculo de Natal', 7);
    const s2 = await base.sessao(new Date('2026-12-08T22:00:00Z'));
    const s1 = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const inteira = await base.tipo('Inteira', 4500);
    const combo = await base.tipo('Combo 2', 3600, 2);
    const cortesia = await base.tipo('Cortesia', 0);
    const [cupom] = await db.insert(eventoCupons).values({ eventId: base.evento.id, code: 'AMIGO10', name: null, pricingType: 'VALOR_FIXO', discountCents: 800 }).returning();

    const status1 = ['VENDIDO', 'VENDIDO', 'VENDIDO', 'VENDIDO', 'BLOQUEADO', 'RESERVADO', 'DISPONIVEL'] as const;
    const status2 = ['VENDIDO', 'VENDIDO', 'DISPONIVEL', 'DISPONIVEL', 'DISPONIVEL', 'LIBERADO'] as const;
    const inv1 = await db.insert(eventoInventarioAssentos).values(status1.map((status, i) => ({ sessionId: s1.id, seatId: base.lugares[i].id, status }))).returning();
    const inv2 = await db.insert(eventoInventarioAssentos).values(status2.map((status, i) => ({ sessionId: s2.id, seatId: base.lugares[i].id, status }))).returning();
    const sincronizado = new Date('2026-12-03T14:00:00Z');

    await criarPedido(base, { numero: 'P1', sessionId: s1.id, inventarioId: inv1[0].id, origin: 'VENDA', status: 'CONFIRMADO', totalCents: 4500,
      itens: [{ ticketTypeId: inteira.id, totalPriceCents: 4500 }], ingressos: [{ itemIndice: 0, status: 'EMITIDO' }],
      pagamento: { method: 'card', taxaStripeCents: 249, taxaSincronizadaEm: sincronizado } });
    await criarPedido(base, { numero: 'P2', sessionId: s1.id, inventarioId: inv1[1].id, origin: 'VENDA', status: 'USADO', totalCents: 7200, descontoCupom: 800, cupomId: cupom.id,
      itens: [{ ticketTypeId: combo.id, totalPriceCents: 3600 }, { ticketTypeId: combo.id, totalPriceCents: 3600 }], ingressos: [{ itemIndice: 0, status: 'USADO' }, { itemIndice: 1, status: 'EMITIDO' }],
      pagamento: { method: 'pix', taxaStripeCents: null, taxaSincronizadaEm: null } });
    await criarPedido(base, { numero: 'P3', sessionId: s2.id, inventarioId: inv2[0].id, origin: 'VENDA', status: 'CONFIRMADO', totalCents: 0, descontoCupom: 4500, cupomId: cupom.id,
      itens: [{ ticketTypeId: inteira.id, totalPriceCents: 0 }], ingressos: [{ itemIndice: 0, status: 'EMITIDO' }] });
    await criarPedido(base, { numero: 'P4', sessionId: s2.id, inventarioId: inv2[1].id, origin: 'CORTESIA', status: 'CONFIRMADO', totalCents: 0,
      itens: [{ ticketTypeId: cortesia.id, totalPriceCents: 0 }], ingressos: [{ itemIndice: 0, status: 'EMITIDO' }] });
    await criarPedido(base, { numero: 'P5', sessionId: s2.id, inventarioId: inv2[2].id, origin: 'VENDA', status: 'EXPIRADO', totalCents: 4500,
      itens: [{ ticketTypeId: inteira.id, totalPriceCents: 4500 }], ingressos: [] });
    await criarPedido(base, { numero: 'P6', sessionId: s1.id, inventarioId: inv1[2].id, origin: 'VENDA', status: 'CONFIRMADO', totalCents: 4500, descontoOferta: 500,
      itens: [{ ticketTypeId: inteira.id, totalPriceCents: 4500 }], ingressos: [{ itemIndice: 0, status: 'REEMITIDO' }, { itemIndice: 0, status: 'EMITIDO' }],
      pagamento: { method: 'card', taxaStripeCents: 230, estornadoCents: 4500, taxaSincronizadaEm: sincronizado } });

    // Outro evento, com venda paga própria: não pode aparecer em nada.
    const outro = await criarEvento('Outro evento', 1);
    const outraSessao = await outro.sessao(new Date('2026-12-09T22:00:00Z'));
    const outroTipo = await outro.tipo('Inteira', 9900);
    const [outroInv] = await db.insert(eventoInventarioAssentos).values([{ sessionId: outraSessao.id, seatId: outro.lugares[0].id, status: 'VENDIDO' }]).returning();
    await criarPedido(outro, { numero: 'PX', sessionId: outraSessao.id, inventarioId: outroInv.id, origin: 'VENDA', status: 'CONFIRMADO', totalCents: 9900,
      itens: [{ ticketTypeId: outroTipo.id, totalPriceCents: 9900 }], ingressos: [{ itemIndice: 0, status: 'EMITIDO' }],
      pagamento: { method: 'card', taxaStripeCents: 999, estornadoCents: 100, taxaSincronizadaEm: sincronizado } });

    const servico = new EventosRelatoriosService(banco);
    const dados = await servico.carregarDados({ id: base.evento.id, titulo: 'Espetáculo de Natal' });

    const vendas = montarRelatorioVendas(dados, AGORA);
    expect(vendas.resumo).toEqual({ pedidosPagos: 4, ingressosVendidos: 5, cortesias: 1, lugaresAVenda: 12, lugaresLivres: 5, ocupacao: 0.5, entraram: 1, presenca: 1 / 6 });
    expect(vendas.sessoes.map((s) => s.sessionId)).toEqual([s1.id, s2.id]);
    expect(vendas.tiposIngresso).toEqual([
      { ticketTypeId: combo.id, nome: 'Combo 2', lugaresPorPacote: 2, ingressos: 2, pacotes: 1, valorPagoCents: 7200 },
      { ticketTypeId: inteira.id, nome: 'Inteira', lugaresPorPacote: 1, ingressos: 3, pacotes: null, valorPagoCents: 9000 },
    ]);
    expect(vendas.cupons).toEqual([{ cupomId: cupom.id, codigo: 'AMIGO10', nome: null, pedidos: 2, ingressos: 3, descontoCents: 5300 }]);
    expect(vendas.descontoQuantidadeAntigo).toEqual({ pedidos: 1, descontoCents: 500 });

    const financeiro = montarRelatorioFinanceiro(dados, AGORA);
    expect(financeiro.resumo).toEqual({ valorTabelaCents: 22000, descontoQuantidadeCents: 500, descontoCuponsCents: 5300, receitaCents: 16200, estornosCents: 4500, taxasCents: 479, liquidoCents: 11221, liquidoProvisorio: true });
    expect(financeiro.formasPagamento).toEqual([
      { forma: 'PIX', pedidos: 1, receitaCents: 7200, taxasCents: 0, estornosCents: 0, liquidoCents: 7200 },
      { forma: 'CARTAO', pedidos: 2, receitaCents: 9000, taxasCents: 479, estornosCents: 4500, liquidoCents: 4021 },
      { forma: 'SEM_COBRANCA', pedidos: 1, receitaCents: 0, taxasCents: 0, estornosCents: 0, liquidoCents: 0 },
    ]);
    expect(financeiro.avisos).toEqual({ taxaEmApuracao: { pagamentos: 1, receitaCents: 7200 }, estornadosComIngressosValidos: [{ orderNumber: 'P6', sessionStartsAt: '2026-12-07T22:00:00.000Z', estornadoCents: 4500 }] });
  });

  it('carregarDados lê numa transação só de leitura e não vê o que outro commit grava depois da primeira consulta', async () => {
    const base = await criarEvento('Espetáculo de leitura', 2);
    await base.tipo('Inteira', 4500);
    let transacoes = 0;
    let isolamento = '';
    let somenteLeitura = '';
    const bancoComIntruso = {
      db: {
        transaction: (callback: (tx: any) => Promise<unknown>, config: any) => {
          transacoes += 1;
          return db.transaction(async (tx) => {
            // A foto da transação nasce na primeira consulta; só então outro commit grava um tipo novo.
            await tx.execute(sql`SELECT 1`);
            await db.insert(eventoTiposIngresso).values({ eventId: base.evento.id, name: 'Chegou depois', priceCents: 1000 });
            const resultado = await callback(tx);
            isolamento = String((await tx.execute(sql`SELECT current_setting('transaction_isolation') AS valor`))[0].valor);
            somenteLeitura = String((await tx.execute(sql`SELECT current_setting('transaction_read_only') AS valor`))[0].valor);
            return resultado;
          }, config);
        },
      },
    } as any;
    const dados = await new EventosRelatoriosService(bancoComIntruso).carregarDados({ id: base.evento.id, titulo: 'Espetáculo de leitura' });
    expect(transacoes).toBe(1);
    expect(isolamento).toBe('repeatable read');
    expect(somenteLeitura).toBe('on');
    expect(dados.tiposIngresso.map((t: any) => t.nome)).toEqual(['Inteira']);
  });

  it('seleciona só pagamentos aprovados sem taxa, respeitando a espera depois de um erro', async () => {
    const base = await criarEvento('Taxas', 1);
    const sessao = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const tipo = await base.tipo('Inteira', 4500);
    const [inv] = await db.insert(eventoInventarioAssentos).values([{ sessionId: sessao.id, seatId: base.lugares[0].id, status: 'VENDIDO' }]).returning();
    const sufixo = randomUUID().slice(0, 8);
    const pagamento = async (letra: string, extra: Partial<typeof eventoPagamentos.$inferInsert>) => {
      const pedido = await criarPedido(base, { numero: `T${letra}-${sufixo}`, sessionId: sessao.id, inventarioId: inv.id, origin: 'VENDA', status: 'CONFIRMADO', totalCents: 4500,
        itens: [{ ticketTypeId: tipo.id, totalPriceCents: 4500 }], ingressos: [], pagamento: { method: 'card', ...extra } });
      const [criado] = await db.select().from(eventoPagamentos).where(eq(eventoPagamentos.orderId, pedido.id));
      return criado.id;
    };
    const a = await pagamento('a', { stripePaymentIntentId: `pi_${randomUUID()}` });
    const b = await pagamento('b', { stripePaymentIntentId: `pi_${randomUUID()}`, taxaSincronizadaEm: new Date(AGORA.getTime() - HORA_MS), taxaStripeCents: 100 });
    const c = await pagamento('c', { stripePaymentIntentId: `pi_${randomUUID()}`, taxaTentativaEm: new Date(AGORA.getTime() - 10 * 60 * 1000) });
    const d = await pagamento('d', { stripePaymentIntentId: `pi_${randomUUID()}`, taxaTentativaEm: new Date(AGORA.getTime() - 2 * HORA_MS) });
    const e = await pagamento('e', {});
    const f = await pagamento('f', { status: 'PENDENTE', stripePaymentIntentId: `pi_${randomUUID()}` });
    const g = await pagamento('g', { stripeCheckoutSessionId: `cs_${randomUUID()}` });

    const servico = new EventosTaxasStripeService(banco, {} as any);
    const pendentes = await servico.buscarPendentes(AGORA, 1000);
    // O banco é compartilhado com a suíte de concorrência, cujos pagamentos aprovados também entram na seleção.
    const meus = new Set([a, b, c, d, e, f, g]);
    expect(pendentes.map((p) => p.id).filter((id) => meus.has(id)).sort()).toEqual([a, d, g].sort());
  });

  it('o estorno gravado nunca diminui', async () => {
    const base = await criarEvento('Estornos', 1);
    const sessao = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const tipo = await base.tipo('Inteira', 4500);
    const [inv] = await db.insert(eventoInventarioAssentos).values([{ sessionId: sessao.id, seatId: base.lugares[0].id, status: 'VENDIDO' }]).returning();
    const pi = `pi_${randomUUID()}`;
    const pedido = await criarPedido(base, { numero: `E-${randomUUID().slice(0, 8)}`, sessionId: sessao.id, inventarioId: inv.id, origin: 'VENDA', status: 'CONFIRMADO', totalCents: 4500,
      itens: [{ ticketTypeId: tipo.id, totalPriceCents: 4500 }], ingressos: [], pagamento: { method: 'card', stripePaymentIntentId: pi } });
    const ler = async () => (await db.select().from(eventoPagamentos).where(eq(eventoPagamentos.orderId, pedido.id)))[0];

    const pagamentos = new EventosPagamentosService(banco);
    await expect(pagamentos.registrarEstorno(pi, 1000)).resolves.toBe(true);
    expect((await ler()).estornadoCents).toBe(1000);
    await pagamentos.registrarEstorno(pi, 500);
    expect((await ler()).estornadoCents).toBe(1000);

    const taxas = new EventosTaxasStripeService(banco, {} as any);
    await taxas.gravarTaxa((await ler()).id, { paymentIntentId: 'pi_outro', chargeId: 'ch_1', taxaCents: 249, liquidoCents: 4251, estornadoCents: 0, moeda: 'brl' }, AGORA);
    const depois = await ler();
    expect(depois.estornadoCents).toBe(1000);
    expect(depois.stripePaymentIntentId).toBe(pi);
    expect(depois.taxaStripeCents).toBe(249);

    await expect(pagamentos.registrarEstorno('pi_inexistente', 10)).resolves.toBe(false);
  });
});
