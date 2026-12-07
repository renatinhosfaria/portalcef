import { randomUUID } from 'node:crypto';
import { eq, eventoCheckins, eventoIngressos, eventoInventarioAssentos, eventoItensPedido, eventoLinksPortaria, eventoMapaAssentos, eventoMapas, eventoPagamentos, eventoParticipantes, eventoPedidos, eventoSessoes, eventoTiposIngresso, eventos, getDb, schools, sql, type EventoLinkPortaria } from '@essencia/db';
import { gerarNumeroIngresso } from '@essencia/shared/eventos/ingresso';

if (process.env.EVENTOS_BANCO_TESTE !== '1' || !process.env.DATABASE_URL?.endsWith('/eventos_teste')) {
  throw new Error('Integração permitida somente no banco descartável eventos_teste. Use scripts/testar-concorrencia-eventos.sh.');
}
export const db = getDb();
export const HORA_MS = 60 * 60 * 1000;

export async function criarEvento(titulo: string, assentos: number) {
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

export type IngressoTeste = { itemIndice: number; status: any; numero?: string; signedToken?: string; qrPayload?: string };

/** Insere o pedido como o checkout o deixaria no banco: participante, itens, ingressos e pagamentos. */
export async function criarPedido(base: Awaited<ReturnType<typeof criarEvento>>, p: {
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
export async function criarUsuaria(nome: string): Promise<string> {
  const [linha] = await db.execute(sql`INSERT INTO users (name) VALUES (${nome}) RETURNING id`);
  return String((linha as any).id);
}

/** Pedido pago simples, de um ingresso, no lugar informado do mapa. */
export async function ingressoPago(base: Awaited<ReturnType<typeof criarEvento>>, sessionId: string, lugarIndice: number, extra: Partial<IngressoTeste> = {}, participanteNome?: string) {
  const tipo = await base.tipo('Inteira', 4500);
  const inv = await base.inventario(sessionId, lugarIndice);
  const { pedido, ingressos } = await criarPedido(base, {
    sessionId, inventarioId: inv.id, origin: 'VENDA', status: 'CONFIRMADO', totalCents: 4500,
    participante: participanteNome ? { fullName: participanteNome } : undefined,
    itens: [{ ticketTypeId: tipo.id, totalPriceCents: 4500 }], ingressos: [{ itemIndice: 0, status: 'EMITIDO', ...extra }],
    pagamentos: [{ method: 'card' }],
  });
  return { pedido, ingresso: ingressos[0] };
}

/** Ator da escola do evento com uma linha real em users, exigida pelas FKs de evento_checkins. */
export async function atora(base: Awaited<ReturnType<typeof criarEvento>>, nome: string) {
  return { userId: await criarUsuaria(nome), role: 'diretora_geral', schoolId: base.escola.id };
}

export async function ingressoNoBanco(ingressoId: string) {
  const [linha] = await db.select().from(eventoIngressos).where(eq(eventoIngressos.id, ingressoId));
  return linha;
}

export async function entradasDoIngresso(ingressoId: string) {
  return db.select().from(eventoCheckins).where(eq(eventoCheckins.ticketId, ingressoId)).orderBy(eventoCheckins.checkedInAt);
}

/** Erro lançado pela promessa, para conferir a classe e o corpo. */
export function erroDe(promessa: Promise<unknown>): Promise<any> {
  return promessa.then(() => { throw new Error('Era esperado um erro'); }, (erro) => erro);
}

/** Insere direto um link da portaria, criado por uma usuária real. */
export async function criarLink(base: Awaited<ReturnType<typeof criarEvento>>, opcoes: { desativado?: boolean } = {}): Promise<EventoLinkPortaria> {
  const criadoPor = await criarUsuaria('Criadora do link');
  const [link] = await db.insert(eventoLinksPortaria).values({
    eventId: base.evento.id, criadoPor,
    ...(opcoes.desativado ? { desativadoEm: new Date(), desativadoPor: criadoPor } : {}),
  }).returning();
  return link;
}
