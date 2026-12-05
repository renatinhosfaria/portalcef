import { BadRequestException, ConflictException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { closeDb, eventoCheckins, eventoIngressos, eventoInventarioAssentos, eventoItensPedido, eventoMapaAssentos, eventoMapas, eventoPagamentos, eventoParticipantes, eventoPedidos, eventoSessoes, eventoTiposIngresso, eventos, getDb, schools, sql } from '@essencia/db';
import { gerarNumeroIngresso } from '@essencia/shared/eventos/ingresso';
import { EventosCheckinService } from '../src/modules/eventos/eventos-checkin.service';
import { gerarTokenIngresso } from '../src/modules/eventos/token-ingresso';

if (process.env.EVENTOS_BANCO_TESTE !== '1' || !process.env.DATABASE_URL?.endsWith('/eventos_teste')) {
  throw new Error('Integração permitida somente no banco descartável eventos_teste. Use scripts/testar-concorrencia-eventos.sh.');
}
const db = getDb();
/** Expõe a contagem protegida, que as rotas de escrita reusam dentro da transação. */
class ServicoCheckinTeste extends EventosCheckinService {
  contar(sessaoId: string) { return this.contagem(db, sessaoId); }
}
const servico = new ServicoCheckinTeste({ db } as any);
const HORA_MS = 60 * 60 * 1000;

afterAll(async () => { await closeDb(); });

async function criarEvento(titulo: string, assentos: number) {
  const [escola] = await db.insert(schools).values({ name: 'Escola de teste', code: randomUUID() }).returning();
  const [evento] = await db.insert(eventos).values({ schoolId: escola.id, slug: randomUUID(), title: titulo, status: 'PUBLICADO' }).returning();
  const [mapa] = await db.insert(eventoMapas).values({ eventId: evento.id, originalFileKey: 'teste', status: 'CONFIRMADO' }).returning();
  const lugares = await db.insert(eventoMapaAssentos).values(Array.from({ length: assentos }, (_, i) => ({ mapId: mapa.id, rowLabel: 'A', seatNumber: String(i + 1), x: i, y: 0 }))).returning();
  const sessao = async (startsAt: Date, status: 'RASCUNHO' | 'PUBLICADA' | 'ESGOTADA' | 'ENCERRADA' | 'CANCELADA' = 'PUBLICADA') => {
    const [criada] = await db.insert(eventoSessoes).values({ eventId: evento.id, mapId: mapa.id, startsAt, endsAt: new Date(startsAt.getTime() + HORA_MS), capacity: assentos, status }).returning();
    return criada;
  };
  const tipo = async (name: string, priceCents: number, lugaresPorPacote = 1) => {
    const [criado] = await db.insert(eventoTiposIngresso).values({ eventId: evento.id, name, priceCents, lugaresPorPacote }).returning();
    return criado;
  };
  /** Inventário de um lugar do mapa na sessão. */
  const inventario = async (sessionId: string, lugarIndice: number) => {
    const [criado] = await db.insert(eventoInventarioAssentos).values({ sessionId, seatId: lugares[lugarIndice].id, status: 'VENDIDO' }).returning();
    return criado;
  };
  const ator = { userId: randomUUID(), role: 'diretora_geral', schoolId: escola.id };
  return { escola, evento, lugares, sessao, tipo, inventario, ator };
}

type IngressoTeste = { itemIndice: number; status: any; numero?: string; signedToken?: string; qrPayload?: string };

/** Insere o pedido como o checkout o deixaria no banco: participante, itens, ingressos e pagamentos. */
async function criarPedido(base: Awaited<ReturnType<typeof criarEvento>>, p: {
  sessionId: string; inventarioId: string; origin: 'VENDA' | 'CORTESIA'; status: any; totalCents: number;
  participante?: { fullName: string; studentName?: string | null };
  itens: Array<{ ticketTypeId: string; totalPriceCents: number; pricingEvidence?: unknown }>; ingressos: IngressoTeste[];
  pagamentos?: Array<Partial<typeof eventoPagamentos.$inferInsert> & { method: 'card' | 'pix' }>;
}) {
  const [pedido] = await db.insert(eventoPedidos).values({
    eventId: base.evento.id, sessionId: p.sessionId, orderNumber: `P-${randomUUID().slice(0, 8)}`, status: p.status, origin: p.origin, totalCents: p.totalCents,
    idempotencyKey: randomUUID(),
  }).returning();
  const [participante] = await db.insert(eventoParticipantes).values({
    eventId: base.evento.id, orderId: pedido.id, type: 'CONVIDADO',
    fullName: p.participante?.fullName ?? 'Participante de teste', studentName: p.participante?.studentName ?? null,
  }).returning();
  const itens = await db.insert(eventoItensPedido).values(p.itens.map((item) => ({
    orderId: pedido.id, inventorySeatId: p.inventarioId, ticketTypeId: item.ticketTypeId, unitPriceCents: item.totalPriceCents, totalPriceCents: item.totalPriceCents,
    pricingEvidence: item.pricingEvidence ?? null,
  }))).returning();
  const ingressos = p.ingressos.length === 0 ? [] : await db.insert(eventoIngressos).values(p.ingressos.map((ingresso) => ({
    orderId: pedido.id, itemId: itens[ingresso.itemIndice].id, sessionId: p.sessionId, inventorySeatId: p.inventarioId, participantId: participante.id,
    numero: ingresso.numero ?? gerarNumeroIngresso(), status: ingresso.status,
    signedToken: ingresso.signedToken ?? randomUUID(), qrPayload: ingresso.qrPayload ?? randomUUID(),
  }))).returning();
  for (const pagamento of p.pagamentos ?? []) {
    await db.insert(eventoPagamentos).values({ orderId: pedido.id, expectedAmountCents: p.totalCents, status: 'APROVADO', ...pagamento });
  }
  return { pedido, ingressos };
}

/** O banco descartável tem só id e name em users. */
async function criarUsuaria(nome: string): Promise<string> {
  const [linha] = await db.execute(sql`INSERT INTO users (name) VALUES (${nome}) RETURNING id`);
  return String((linha as any).id);
}

/** Pedido pago simples, de um ingresso, no lugar informado do mapa. */
async function ingressoPago(base: Awaited<ReturnType<typeof criarEvento>>, sessionId: string, lugarIndice: number, extra: Partial<IngressoTeste> = {}) {
  const tipo = await base.tipo('Inteira', 4500);
  const inv = await base.inventario(sessionId, lugarIndice);
  const { pedido, ingressos } = await criarPedido(base, {
    sessionId, inventarioId: inv.id, origin: 'VENDA', status: 'CONFIRMADO', totalCents: 4500,
    itens: [{ ticketTypeId: tipo.id, totalPriceCents: 4500 }], ingressos: [{ itemIndice: 0, status: 'EMITIDO', ...extra }],
    pagamentos: [{ method: 'card' }],
  });
  return { pedido, ingresso: ingressos[0] };
}

describe('Check-in com PostgreSQL real', () => {
  it('sessoes lista só as sessões aceitas, em ordem de início, com a contagem de quem entrou', async () => {
    const base = await criarEvento('Espetáculo de Natal', 6);
    const s2 = await base.sessao(new Date('2026-12-09T22:00:00Z'), 'ENCERRADA');
    const s1 = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    await base.sessao(new Date('2026-12-06T22:00:00Z'), 'RASCUNHO');
    await base.sessao(new Date('2026-12-06T23:00:00Z'), 'CANCELADA');
    const s3 = await base.sessao(new Date('2026-12-08T22:00:00Z'), 'ESGOTADA');
    const tipo = await base.tipo('Inteira', 4500);
    const inv = await base.inventario(s1.id, 0);
    const invExpirado = await base.inventario(s1.id, 1);

    await criarPedido(base, { sessionId: s1.id, inventarioId: inv.id, origin: 'VENDA', status: 'CONFIRMADO', totalCents: 18000,
      itens: [{ ticketTypeId: tipo.id, totalPriceCents: 4500 }],
      ingressos: [{ itemIndice: 0, status: 'EMITIDO' }, { itemIndice: 0, status: 'EMITIDO' }, { itemIndice: 0, status: 'USADO' }, { itemIndice: 0, status: 'CANCELADO' }] });
    // Ingresso EMITIDO de pedido EXPIRADO: só o status do pedido o tira da conta.
    await criarPedido(base, { sessionId: s1.id, inventarioId: invExpirado.id, origin: 'VENDA', status: 'EXPIRADO', totalCents: 4500,
      itens: [{ ticketTypeId: tipo.id, totalPriceCents: 4500 }], ingressos: [{ itemIndice: 0, status: 'EMITIDO' }] });

    const resultado = await servico.sessoes(base.evento.id, base.ator);

    expect(resultado.evento).toEqual({ id: base.evento.id, nome: 'Espetáculo de Natal' });
    expect(resultado.sessoes).toEqual([
      { id: s1.id, startsAt: '2026-12-07T22:00:00.000Z', endsAt: '2026-12-07T23:00:00.000Z', status: 'PUBLICADA', entraram: 1, total: 3 },
      { id: s3.id, startsAt: '2026-12-08T22:00:00.000Z', endsAt: '2026-12-08T23:00:00.000Z', status: 'ESGOTADA', entraram: 0, total: 0 },
      { id: s2.id, startsAt: '2026-12-09T22:00:00.000Z', endsAt: '2026-12-09T23:00:00.000Z', status: 'ENCERRADA', entraram: 0, total: 0 },
    ]);
    await expect(servico.contar(s1.id)).resolves.toEqual({ entraram: 1, total: 3 });
    await expect(servico.contar(s3.id)).resolves.toEqual({ entraram: 0, total: 0 });
  });

  it('consultar por QR real de ingresso EMITIDO dá VALIDO com os dados do ingresso', async () => {
    const base = await criarEvento('Espetáculo do QR', 3);
    const sessao = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const tipo = await base.tipo('Combo 2', 3600, 2);
    const inv = await base.inventario(sessao.id, 2);
    const token = gerarTokenIngresso('P-QR', randomUUID());
    const { pedido, ingressos } = await criarPedido(base, { sessionId: sessao.id, inventarioId: inv.id, origin: 'VENDA', status: 'CONFIRMADO', totalCents: 3600,
      participante: { fullName: 'Maria Souza', studentName: 'Ana Souza' },
      itens: [{ ticketTypeId: tipo.id, totalPriceCents: 3600, pricingEvidence: { pacote: { nomeTipo: 'Combo família' } } }],
      ingressos: [{ itemIndice: 0, status: 'EMITIDO', ...token }], pagamentos: [{ method: 'pix' }] });

    const cartao = await servico.consultar(base.evento.id, { sessaoId: sessao.id, qr: token.qrPayload }, base.ator);

    expect(cartao).toEqual({
      situacao: 'VALIDO',
      ingresso: {
        id: ingressos[0].id, numero: ingressos[0].numero, participantName: 'Maria Souza', studentName: 'Ana Souza',
        rowLabel: 'A', seatNumber: '3', ticketTypeName: 'Combo família', orderNumber: pedido.orderNumber,
      },
    });
  });

  it('consultar pelo número em caixa baixa e com hífen dá o mesmo cartão do QR', async () => {
    const base = await criarEvento('Espetáculo do número', 1);
    const sessao = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const token = gerarTokenIngresso('P-NUM', randomUUID());
    const numero = gerarNumeroIngresso();
    const { ingresso } = await ingressoPago(base, sessao.id, 0, { numero, ...token });
    const digitado = `${numero.slice(0, 4)}-${numero.slice(4)}`.toLowerCase();

    const porQr = await servico.consultar(base.evento.id, { sessaoId: sessao.id, qr: token.qrPayload }, base.ator);
    const porNumero = await servico.consultar(base.evento.id, { sessaoId: sessao.id, numero: digitado }, base.ator);

    expect(porQr.situacao).toBe('VALIDO');
    expect(porQr.ingresso?.id).toBe(ingresso.id);
    expect(porNumero).toEqual(porQr);
  });

  it('QR com assinatura trocada dá NAO_ENCONTRADO por QR_INVALIDO', async () => {
    const base = await criarEvento('Espetáculo da assinatura', 1);
    const sessao = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const token = gerarTokenIngresso('P-ASS', randomUUID());
    await ingressoPago(base, sessao.id, 0, token);
    const outro = gerarTokenIngresso('P-OUTRO', randomUUID());
    const trocado = `${token.qrPayload.slice(0, token.qrPayload.lastIndexOf('.'))}${outro.qrPayload.slice(outro.qrPayload.lastIndexOf('.'))}`;

    const cartao = await servico.consultar(base.evento.id, { sessaoId: sessao.id, qr: trocado }, base.ator);

    expect(cartao).toEqual({ situacao: 'NAO_ENCONTRADO', motivoNaoEncontrado: 'QR_INVALIDO' });
  });

  it('número válido que não existe, ou fora do formato, dá NAO_ENCONTRADO por NUMERO_INEXISTENTE', async () => {
    const base = await criarEvento('Espetáculo sem o número', 1);
    const sessao = await base.sessao(new Date('2026-12-07T22:00:00Z'));

    const inexistente = await servico.consultar(base.evento.id, { sessaoId: sessao.id, numero: gerarNumeroIngresso() }, base.ator);
    const foraDoFormato = await servico.consultar(base.evento.id, { sessaoId: sessao.id, numero: 'ABC0' }, base.ator);

    expect(inexistente).toEqual({ situacao: 'NAO_ENCONTRADO', motivoNaoEncontrado: 'NUMERO_INEXISTENTE' });
    expect(foraDoFormato).toEqual({ situacao: 'NAO_ENCONTRADO', motivoNaoEncontrado: 'NUMERO_INEXISTENTE' });
  });

  it('ingresso de outro evento dá OUTRO_EVENTO sem revelar o ingresso', async () => {
    const base = await criarEvento('Espetáculo da portaria', 1);
    const sessao = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const outro = await criarEvento('Espetáculo de outra escola', 1);
    const outraSessao = await outro.sessao(new Date('2026-12-07T22:00:00Z'));
    const { ingresso } = await ingressoPago(outro, outraSessao.id, 0);

    const cartao = await servico.consultar(base.evento.id, { sessaoId: sessao.id, numero: ingresso.numero }, base.ator);

    expect(cartao).toEqual({ situacao: 'NAO_ENCONTRADO', motivoNaoEncontrado: 'OUTRO_EVENTO' });
  });

  it('ingresso de cortesia mostra o tipo Cortesia', async () => {
    const base = await criarEvento('Espetáculo da cortesia', 1);
    const sessao = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const tipo = await base.tipo('Inteira', 4500);
    const inv = await base.inventario(sessao.id, 0);
    const { ingressos } = await criarPedido(base, { sessionId: sessao.id, inventarioId: inv.id, origin: 'CORTESIA', status: 'CONFIRMADO', totalCents: 0,
      itens: [{ ticketTypeId: tipo.id, totalPriceCents: 0, pricingEvidence: { origem: 'CORTESIA' } }], ingressos: [{ itemIndice: 0, status: 'EMITIDO' }] });

    const cartao = await servico.consultar(base.evento.id, { sessaoId: sessao.id, numero: ingressos[0].numero }, base.ator);

    expect(cartao.situacao).toBe('VALIDO');
    expect(cartao.ingresso?.ticketTypeName).toBe('Cortesia');
  });

  it('pagamento APROVADO com estorno parcial traz estornoParcialCents; outros pagamentos não entram na soma', async () => {
    const base = await criarEvento('Espetáculo do estorno', 1);
    const sessao = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const tipo = await base.tipo('Inteira', 4500);
    const inv = await base.inventario(sessao.id, 0);
    const { ingressos } = await criarPedido(base, { sessionId: sessao.id, inventarioId: inv.id, origin: 'VENDA', status: 'CONFIRMADO', totalCents: 4500,
      itens: [{ ticketTypeId: tipo.id, totalPriceCents: 4500 }], ingressos: [{ itemIndice: 0, status: 'EMITIDO' }],
      pagamentos: [{ method: 'card', estornadoCents: 1000 }, { method: 'card', status: 'RECUSADO', estornadoCents: 3500 }] });

    const cartao = await servico.consultar(base.evento.id, { sessaoId: sessao.id, numero: ingressos[0].numero }, base.ator);

    expect(cartao.situacao).toBe('VALIDO');
    expect(cartao.estornoParcialCents).toBe(1000);
    expect(cartao.ingresso?.ticketTypeName).toBe('Inteira');
  });

  it('ingresso de outra sessão traz a sessão do ingresso', async () => {
    const base = await criarEvento('Espetáculo de duas sessões', 1);
    const escolhida = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const doIngresso = await base.sessao(new Date('2026-12-08T22:00:00Z'));
    const { ingresso } = await ingressoPago(base, doIngresso.id, 0);

    const cartao = await servico.consultar(base.evento.id, { sessaoId: escolhida.id, numero: ingresso.numero }, base.ator);

    expect(cartao.situacao).toBe('OUTRA_SESSAO');
    expect(cartao.ingresso?.id).toBe(ingresso.id);
    expect(cartao.sessaoDoIngresso).toEqual({ id: doIngresso.id, startsAt: '2026-12-08T22:00:00.000Z' });
    expect(cartao.ultimaEntrada).toBeUndefined();
  });

  it('ingresso já utilizado traz a última entrada ativa e o nome de quem registrou', async () => {
    const base = await criarEvento('Espetáculo da reentrada', 2);
    const sessao = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const { ingresso } = await ingressoPago(base, sessao.id, 0, { status: 'USADO' });
    const { ingresso: semEntrada } = await ingressoPago(base, sessao.id, 1, { status: 'USADO' });
    const fulana = await criarUsuaria('Fulana de Tal');
    const beltrana = await criarUsuaria('Beltrana');
    await db.insert(eventoCheckins).values([
      { ticketId: ingresso.id, sessionId: sessao.id, result: 'VALIDO', checkedInAt: new Date('2026-12-07T21:30:00Z'), checkedInBy: beltrana },
      { ticketId: ingresso.id, sessionId: sessao.id, result: 'REENTRADA', reason: 'saiu e voltou', checkedInAt: new Date('2026-12-07T21:40:00Z'), checkedInBy: fulana },
      // A mais recente foi desfeita: não conta.
      { ticketId: ingresso.id, sessionId: sessao.id, result: 'REENTRADA', reason: 'engano', checkedInAt: new Date('2026-12-07T21:50:00Z'), checkedInBy: beltrana,
        desfeitoEm: new Date('2026-12-07T21:51:00Z'), desfeitoPor: beltrana },
    ]);

    const cartao = await servico.consultar(base.evento.id, { sessaoId: sessao.id, numero: ingresso.numero }, base.ator);
    const cartaoSemEntrada = await servico.consultar(base.evento.id, { sessaoId: sessao.id, numero: semEntrada.numero }, base.ator);

    expect(cartao.situacao).toBe('JA_UTILIZADO');
    expect(cartao.ultimaEntrada).toEqual({ em: '2026-12-07T21:40:00.000Z', porNome: 'Fulana de Tal', tipo: 'REENTRADA' });
    expect(cartaoSemEntrada.situacao).toBe('JA_UTILIZADO');
    expect(cartaoSemEntrada.ingresso?.id).toBe(semEntrada.id);
    expect(cartaoSemEntrada).not.toHaveProperty('ultimaEntrada');
  });

  it('sessão em RASCUNHO ou de outro evento dá 409 SESSAO_INDISPONIVEL_CHECKIN', async () => {
    const base = await criarEvento('Espetáculo em rascunho', 1);
    const rascunho = await base.sessao(new Date('2026-12-07T22:00:00Z'), 'RASCUNHO');
    const outro = await criarEvento('Outro espetáculo', 1);
    const sessaoDoOutro = await outro.sessao(new Date('2026-12-07T22:00:00Z'));

    for (const sessaoId of [rascunho.id, sessaoDoOutro.id]) {
      const erro = await servico.consultar(base.evento.id, { sessaoId, numero: gerarNumeroIngresso() }, base.ator).catch((e) => e);
      expect(erro).toBeInstanceOf(ConflictException);
      expect(erro.getResponse()).toMatchObject({ code: 'SESSAO_INDISPONIVEL_CHECKIN' });
    }
  });

  it('ator de outra escola recebe FORBIDDEN', async () => {
    const base = await criarEvento('Espetáculo protegido', 1);
    const sessao = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const { ingresso } = await ingressoPago(base, sessao.id, 0);
    const intrusa = { userId: randomUUID(), role: 'diretora_geral', schoolId: randomUUID() };

    for (const chamada of [
      () => servico.sessoes(base.evento.id, intrusa),
      () => servico.consultar(base.evento.id, { sessaoId: sessao.id, numero: ingresso.numero }, intrusa),
    ]) {
      const erro = await chamada().catch((e) => e);
      expect(erro).toBeInstanceOf(BadRequestException);
      expect(erro.getResponse()).toMatchObject({ code: 'FORBIDDEN' });
    }
  });
});
