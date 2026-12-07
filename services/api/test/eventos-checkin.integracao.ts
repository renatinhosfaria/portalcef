import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { closeDb, eventoCheckins, eventoIngressos, eventoPedidos, eq, sql } from '@essencia/db';
import { gerarNumeroIngresso } from '@essencia/shared/eventos/ingresso';
import { EventosCheckinService } from '../src/modules/eventos/eventos-checkin.service';
import { gerarTokenIngresso } from '../src/modules/eventos/token-ingresso';
import type { EventoActor } from '@essencia/shared/types';
import { atora, criarEvento, criarLink, criarPedido, criarUsuaria, db, entradasDoIngresso, erroDe, HORA_MS, ingressoNoBanco, ingressoPago } from './auxiliares-checkin';

/** Expõe a contagem protegida, que as rotas de escrita reusam dentro da transação. */
class ServicoCheckinTeste extends EventosCheckinService {
  contar(sessaoId: string) { return this.contagem(db, sessaoId); }
}
const servico = new ServicoCheckinTeste({ db } as any);

const comoUsuario = (actor: EventoActor) => ({ tipo: 'USUARIO', actor }) as const;

afterAll(async () => { await closeDb(); });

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

    const resultado = await servico.sessoes(base.evento.id, comoUsuario(base.ator));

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

    const cartao = await servico.consultar(base.evento.id, { sessaoId: sessao.id, qr: token.qrPayload }, comoUsuario(base.ator));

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

    const porQr = await servico.consultar(base.evento.id, { sessaoId: sessao.id, qr: token.qrPayload }, comoUsuario(base.ator));
    const porNumero = await servico.consultar(base.evento.id, { sessaoId: sessao.id, numero: digitado }, comoUsuario(base.ator));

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

    const cartao = await servico.consultar(base.evento.id, { sessaoId: sessao.id, qr: trocado }, comoUsuario(base.ator));

    expect(cartao).toEqual({ situacao: 'NAO_ENCONTRADO', motivoNaoEncontrado: 'QR_INVALIDO' });
  });

  it('número válido que não existe, ou fora do formato, dá NAO_ENCONTRADO por NUMERO_INEXISTENTE', async () => {
    const base = await criarEvento('Espetáculo sem o número', 1);
    const sessao = await base.sessao(new Date('2026-12-07T22:00:00Z'));

    const inexistente = await servico.consultar(base.evento.id, { sessaoId: sessao.id, numero: gerarNumeroIngresso() }, comoUsuario(base.ator));
    const foraDoFormato = await servico.consultar(base.evento.id, { sessaoId: sessao.id, numero: 'ABC0' }, comoUsuario(base.ator));

    expect(inexistente).toEqual({ situacao: 'NAO_ENCONTRADO', motivoNaoEncontrado: 'NUMERO_INEXISTENTE' });
    expect(foraDoFormato).toEqual({ situacao: 'NAO_ENCONTRADO', motivoNaoEncontrado: 'NUMERO_INEXISTENTE' });
  });

  it('ingresso de outro evento dá OUTRO_EVENTO sem revelar o ingresso', async () => {
    const base = await criarEvento('Espetáculo da portaria', 1);
    const sessao = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const outro = await criarEvento('Espetáculo de outra escola', 1);
    const outraSessao = await outro.sessao(new Date('2026-12-07T22:00:00Z'));
    const { ingresso } = await ingressoPago(outro, outraSessao.id, 0);

    const cartao = await servico.consultar(base.evento.id, { sessaoId: sessao.id, numero: ingresso.numero }, comoUsuario(base.ator));

    expect(cartao).toEqual({ situacao: 'NAO_ENCONTRADO', motivoNaoEncontrado: 'OUTRO_EVENTO' });
  });

  it('ingresso de cortesia mostra o tipo Cortesia', async () => {
    const base = await criarEvento('Espetáculo da cortesia', 1);
    const sessao = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const tipo = await base.tipo('Inteira', 4500);
    const inv = await base.inventario(sessao.id, 0);
    const { ingressos } = await criarPedido(base, { sessionId: sessao.id, inventarioId: inv.id, origin: 'CORTESIA', status: 'CONFIRMADO', totalCents: 0,
      itens: [{ ticketTypeId: tipo.id, totalPriceCents: 0, pricingEvidence: { origem: 'CORTESIA' } }], ingressos: [{ itemIndice: 0, status: 'EMITIDO' }] });

    const cartao = await servico.consultar(base.evento.id, { sessaoId: sessao.id, numero: ingressos[0].numero }, comoUsuario(base.ator));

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

    const cartao = await servico.consultar(base.evento.id, { sessaoId: sessao.id, numero: ingressos[0].numero }, comoUsuario(base.ator));

    expect(cartao.situacao).toBe('VALIDO');
    expect(cartao.estornoParcialCents).toBe(1000);
    expect(cartao.ingresso?.ticketTypeName).toBe('Inteira');
  });

  it('ingresso de outra sessão traz a sessão do ingresso', async () => {
    const base = await criarEvento('Espetáculo de duas sessões', 1);
    const escolhida = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const doIngresso = await base.sessao(new Date('2026-12-08T22:00:00Z'));
    const { ingresso } = await ingressoPago(base, doIngresso.id, 0);

    const cartao = await servico.consultar(base.evento.id, { sessaoId: escolhida.id, numero: ingresso.numero }, comoUsuario(base.ator));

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

    const cartao = await servico.consultar(base.evento.id, { sessaoId: sessao.id, numero: ingresso.numero }, comoUsuario(base.ator));
    const cartaoSemEntrada = await servico.consultar(base.evento.id, { sessaoId: sessao.id, numero: semEntrada.numero }, comoUsuario(base.ator));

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
      const erro = await servico.consultar(base.evento.id, { sessaoId, numero: gerarNumeroIngresso() }, comoUsuario(base.ator)).catch((e) => e);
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
      () => servico.sessoes(base.evento.id, comoUsuario(intrusa)),
      () => servico.consultar(base.evento.id, { sessaoId: sessao.id, numero: ingresso.numero }, comoUsuario(intrusa)),
      () => servico.confirmar(base.evento.id, { sessaoId: sessao.id, ingressoId: ingresso.id }, comoUsuario(intrusa)),
      () => servico.reentrada(base.evento.id, { sessaoId: sessao.id, ingressoId: ingresso.id, motivo: 'saiu e voltou' }, comoUsuario(intrusa)),
      () => servico.desfazer(base.evento.id, randomUUID(), comoUsuario(intrusa)),
      () => servico.minhasEntradas(base.evento.id, sessao.id, comoUsuario(intrusa)),
    ]) {
      const erro = await chamada().catch((e) => e);
      expect(erro).toBeInstanceOf(BadRequestException);
      expect(erro.getResponse()).toMatchObject({ code: 'FORBIDDEN' });
    }
  });

  it('confirmar deixa o ingresso USADO, grava a entrada VALIDO e devolve o cartão JA_UTILIZADO com a contagem', async () => {
    const base = await criarEvento('Espetáculo da confirmação', 2);
    const sessao = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const { ingresso } = await ingressoPago(base, sessao.id, 0);
    await ingressoPago(base, sessao.id, 1);
    const fulana = await atora(base, 'Fulana da Portaria');
    const antes = await servico.contar(sessao.id);

    const resposta = await servico.confirmar(base.evento.id, { sessaoId: sessao.id, ingressoId: ingresso.id }, comoUsuario(fulana));

    const noBanco = await ingressoNoBanco(ingresso.id);
    expect(noBanco.status).toBe('USADO');
    expect(noBanco.usedAt).toBeInstanceOf(Date);
    const entradas = await entradasDoIngresso(ingresso.id);
    expect(entradas).toHaveLength(1);
    expect(entradas[0]).toMatchObject({
      id: resposta.checkinId, sessionId: sessao.id, result: 'VALIDO', checkedInBy: fulana.userId, reason: null, desfeitoEm: null, desfeitoPor: null,
    });
    expect(entradas[0].checkedInAt.getTime()).toBe(noBanco.usedAt!.getTime());
    expect(resposta.cartao.situacao).toBe('JA_UTILIZADO');
    expect(resposta.cartao.ingresso?.id).toBe(ingresso.id);
    expect(resposta.cartao.ultimaEntrada).toEqual({ em: entradas[0].checkedInAt.toISOString(), porNome: 'Fulana da Portaria', tipo: 'VALIDO' });
    expect(antes).toEqual({ entraram: 0, total: 2 });
    expect(resposta.contagem).toEqual({ entraram: 1, total: 2 });
  });

  it('duas confirmações simultâneas do mesmo ingresso geram uma entrada só e um 409 com o cartão JA_UTILIZADO', async () => {
    const base = await criarEvento('Espetáculo da porta dupla', 1);
    const sessao = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const { ingresso } = await ingressoPago(base, sessao.id, 0);
    const fulana = await atora(base, 'Fulana');
    const beltrana = await atora(base, 'Beltrana');
    const entrada = { sessaoId: sessao.id, ingressoId: ingresso.id };

    const resultados = await Promise.allSettled([
      servico.confirmar(base.evento.id, entrada, comoUsuario(fulana)),
      servico.confirmar(base.evento.id, entrada, comoUsuario(beltrana)),
    ]);

    const vencedoras = resultados.filter((r): r is PromiseFulfilledResult<any> => r.status === 'fulfilled');
    const perdedoras = resultados.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(vencedoras).toHaveLength(1);
    expect(perdedoras).toHaveLength(1);
    expect(perdedoras[0].reason).toBeInstanceOf(ConflictException);
    const corpo = perdedoras[0].reason.getResponse();
    expect(corpo).toMatchObject({ code: 'CHECKIN_SITUACAO_MUDOU', message: 'A situação do ingresso mudou', details: { cartao: { situacao: 'JA_UTILIZADO' } } });
    // A perdedora vê quem registrou a entrada vencedora.
    const nomeDaVencedora = resultados[0].status === 'fulfilled' ? 'Fulana' : 'Beltrana';
    expect(corpo.details.cartao.ultimaEntrada).toMatchObject({ porNome: nomeDaVencedora, tipo: 'VALIDO' });
    const entradas = await entradasDoIngresso(ingresso.id);
    expect(entradas).toHaveLength(1);
    expect(entradas[0].id).toBe(vencedoras[0].value.checkinId);
  });

  it('confirmar ingresso já usado, inexistente ou de outro evento dá 409 CHECKIN_SITUACAO_MUDOU com o cartão atual', async () => {
    const base = await criarEvento('Espetáculo do ingresso usado', 1);
    const sessao = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const { ingresso: usado } = await ingressoPago(base, sessao.id, 0, { status: 'USADO' });
    const outro = await criarEvento('Espetáculo vizinho', 1);
    const outraSessao = await outro.sessao(new Date('2026-12-07T22:00:00Z'));
    const { ingresso: doOutro } = await ingressoPago(outro, outraSessao.id, 0);
    const fulana = await atora(base, 'Fulana');

    const casos: Array<[string, unknown]> = [
      [usado.id, { situacao: 'JA_UTILIZADO' }],
      [randomUUID(), { situacao: 'NAO_ENCONTRADO', motivoNaoEncontrado: 'NUMERO_INEXISTENTE' }],
      [doOutro.id, { situacao: 'NAO_ENCONTRADO', motivoNaoEncontrado: 'OUTRO_EVENTO' }],
    ];
    for (const [ingressoId, cartao] of casos) {
      const erro = await erroDe(servico.confirmar(base.evento.id, { sessaoId: sessao.id, ingressoId }, comoUsuario(fulana)));
      expect(erro).toBeInstanceOf(ConflictException);
      expect(erro.getResponse()).toMatchObject({ code: 'CHECKIN_SITUACAO_MUDOU', details: { cartao } });
    }
    expect(await entradasDoIngresso(usado.id)).toHaveLength(0);
    expect(await entradasDoIngresso(doOutro.id)).toHaveLength(0);
    expect((await ingressoNoBanco(doOutro.id)).status).toBe('EMITIDO');
  });

  it('confirmar em sessão fora do check-in dá 409 SESSAO_INDISPONIVEL_CHECKIN sem gravar', async () => {
    const base = await criarEvento('Espetáculo cancelado', 1);
    const cancelada = await base.sessao(new Date('2026-12-07T22:00:00Z'), 'CANCELADA');
    const { ingresso } = await ingressoPago(base, cancelada.id, 0);
    const fulana = await atora(base, 'Fulana');

    const erro = await erroDe(servico.confirmar(base.evento.id, { sessaoId: cancelada.id, ingressoId: ingresso.id }, comoUsuario(fulana)));

    expect(erro).toBeInstanceOf(ConflictException);
    expect(erro.getResponse()).toMatchObject({ code: 'SESSAO_INDISPONIVEL_CHECKIN' });
    expect((await ingressoNoBanco(ingresso.id)).status).toBe('EMITIDO');
    expect(await entradasDoIngresso(ingresso.id)).toHaveLength(0);
  });

  it('reentrada de ingresso usado grava REENTRADA com o motivo e não muda o ingresso', async () => {
    const base = await criarEvento('Espetáculo da reentrada liberada', 1);
    const sessao = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const { ingresso } = await ingressoPago(base, sessao.id, 0);
    const beltrana = await atora(base, 'Beltrana');
    const fulana = await atora(base, 'Fulana de Tal');
    const confirmacao = await servico.confirmar(base.evento.id, { sessaoId: sessao.id, ingressoId: ingresso.id }, comoUsuario(beltrana));
    const usadoAntes = await ingressoNoBanco(ingresso.id);

    const resposta = await servico.reentrada(base.evento.id, { sessaoId: sessao.id, ingressoId: ingresso.id, motivo: 'saiu para buscar o filho' }, comoUsuario(fulana));

    const depois = await ingressoNoBanco(ingresso.id);
    expect(depois.status).toBe('USADO');
    expect(depois.usedAt?.getTime()).toBe(usadoAntes.usedAt?.getTime());
    const entradas = await entradasDoIngresso(ingresso.id);
    expect(entradas).toHaveLength(2);
    expect(entradas[0].id).toBe(confirmacao.checkinId);
    expect(entradas[1]).toMatchObject({
      id: resposta.checkinId, sessionId: sessao.id, result: 'REENTRADA', reason: 'saiu para buscar o filho', checkedInBy: fulana.userId, desfeitoEm: null,
    });
    expect(resposta.cartao.situacao).toBe('JA_UTILIZADO');
    expect(resposta.cartao.ultimaEntrada).toEqual({ em: entradas[1].checkedInAt.toISOString(), porNome: 'Fulana de Tal', tipo: 'REENTRADA' });
    expect(resposta.contagem).toEqual({ entraram: 1, total: 1 });
    const consulta = await servico.consultar(base.evento.id, { sessaoId: sessao.id, numero: ingresso.numero }, comoUsuario(fulana));
    expect(consulta.ultimaEntrada).toMatchObject({ tipo: 'REENTRADA', porNome: 'Fulana de Tal' });
  });

  it('reentrada de ingresso EMITIDO dá 409 CHECKIN_SITUACAO_MUDOU com o cartão VALIDO', async () => {
    const base = await criarEvento('Espetáculo sem entrada', 1);
    const sessao = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const { ingresso } = await ingressoPago(base, sessao.id, 0);
    const fulana = await atora(base, 'Fulana');

    const erro = await erroDe(servico.reentrada(base.evento.id, { sessaoId: sessao.id, ingressoId: ingresso.id, motivo: 'saiu e voltou' }, comoUsuario(fulana)));

    expect(erro).toBeInstanceOf(ConflictException);
    expect(erro.getResponse()).toMatchObject({ code: 'CHECKIN_SITUACAO_MUDOU', details: { cartao: { situacao: 'VALIDO' } } });
    expect(await entradasDoIngresso(ingresso.id)).toHaveLength(0);
    expect((await ingressoNoBanco(ingresso.id)).status).toBe('EMITIDO');
  });

  it('desfazer a entrada VALIDO devolve o ingresso a EMITIDO e marca quem desfez', async () => {
    const base = await criarEvento('Espetáculo do engano', 1);
    const sessao = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const { ingresso } = await ingressoPago(base, sessao.id, 0);
    const fulana = await atora(base, 'Fulana');
    const beltrana = await atora(base, 'Beltrana');
    const { checkinId } = await servico.confirmar(base.evento.id, { sessaoId: sessao.id, ingressoId: ingresso.id }, comoUsuario(fulana));

    const resposta = await servico.desfazer(base.evento.id, checkinId, comoUsuario(beltrana));

    expect(resposta).toEqual({ contagem: { entraram: 0, total: 1 } });
    const noBanco = await ingressoNoBanco(ingresso.id);
    expect(noBanco.status).toBe('EMITIDO');
    expect(noBanco.usedAt).toBeNull();
    const [entrada] = await entradasDoIngresso(ingresso.id);
    expect(entrada.desfeitoEm).toBeInstanceOf(Date);
    expect(entrada.desfeitoPor).toBe(beltrana.userId);
    const consulta = await servico.consultar(base.evento.id, { sessaoId: sessao.id, numero: ingresso.numero }, comoUsuario(fulana));
    expect(consulta.situacao).toBe('VALIDO');
  });

  it('desfazer duas vezes dá 409 CHECKIN_JA_DESFEITO', async () => {
    const base = await criarEvento('Espetáculo do duplo engano', 1);
    const sessao = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const { ingresso } = await ingressoPago(base, sessao.id, 0);
    const fulana = await atora(base, 'Fulana');
    const { checkinId } = await servico.confirmar(base.evento.id, { sessaoId: sessao.id, ingressoId: ingresso.id }, comoUsuario(fulana));
    await servico.desfazer(base.evento.id, checkinId, comoUsuario(fulana));
    const [primeiraVez] = await entradasDoIngresso(ingresso.id);

    const erro = await erroDe(servico.desfazer(base.evento.id, checkinId, comoUsuario(fulana)));

    expect(erro).toBeInstanceOf(ConflictException);
    expect(erro.getResponse()).toMatchObject({ code: 'CHECKIN_JA_DESFEITO', message: 'Esta entrada já foi desfeita' });
    const [depois] = await entradasDoIngresso(ingresso.id);
    expect(depois.desfeitoEm?.getTime()).toBe(primeiraVez.desfeitoEm?.getTime());
  });

  it('desfazer a entrada VALIDO com reentrada ativa dá 409 CHECKIN_TEM_REENTRADA; desfeita a reentrada, passa', async () => {
    const base = await criarEvento('Espetáculo da ordem de desfazer', 1);
    const sessao = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const { ingresso } = await ingressoPago(base, sessao.id, 0);
    const fulana = await atora(base, 'Fulana');
    const confirmacao = await servico.confirmar(base.evento.id, { sessaoId: sessao.id, ingressoId: ingresso.id }, comoUsuario(fulana));
    const reentrada = await servico.reentrada(base.evento.id, { sessaoId: sessao.id, ingressoId: ingresso.id, motivo: 'saiu e voltou' }, comoUsuario(fulana));

    const erro = await erroDe(servico.desfazer(base.evento.id, confirmacao.checkinId, comoUsuario(fulana)));
    expect(erro).toBeInstanceOf(ConflictException);
    expect(erro.getResponse()).toMatchObject({ code: 'CHECKIN_TEM_REENTRADA', message: 'Desfaça antes a reentrada' });
    expect((await entradasDoIngresso(ingresso.id)).every((entrada) => entrada.desfeitoEm === null)).toBe(true);

    // Desfazer a reentrada não muda o ingresso.
    await expect(servico.desfazer(base.evento.id, reentrada.checkinId, comoUsuario(fulana))).resolves.toEqual({ contagem: { entraram: 1, total: 1 } });
    expect((await ingressoNoBanco(ingresso.id)).status).toBe('USADO');

    await expect(servico.desfazer(base.evento.id, confirmacao.checkinId, comoUsuario(fulana))).resolves.toEqual({ contagem: { entraram: 0, total: 1 } });
    expect((await ingressoNoBanco(ingresso.id)).status).toBe('EMITIDO');
  });

  it('desfazer a entrada de um ingresso cancelado depois mantém o ingresso CANCELADO', async () => {
    const base = await criarEvento('Espetáculo do cancelamento', 1);
    const sessao = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const { ingresso } = await ingressoPago(base, sessao.id, 0);
    const fulana = await atora(base, 'Fulana');
    const { checkinId } = await servico.confirmar(base.evento.id, { sessaoId: sessao.id, ingressoId: ingresso.id }, comoUsuario(fulana));
    const revogadoEm = new Date('2026-12-07T22:30:00Z');
    await db.update(eventoIngressos).set({ status: 'CANCELADO', revokedAt: revogadoEm }).where(eq(eventoIngressos.id, ingresso.id));
    const usadoEm = (await ingressoNoBanco(ingresso.id)).usedAt;

    await servico.desfazer(base.evento.id, checkinId, comoUsuario(fulana));

    const noBanco = await ingressoNoBanco(ingresso.id);
    expect(noBanco.status).toBe('CANCELADO');
    expect(noBanco.usedAt?.getTime()).toBe(usadoEm?.getTime());
    const [entrada] = await entradasDoIngresso(ingresso.id);
    expect(entrada.desfeitoPor).toBe(fulana.userId);
  });

  it('desfazer entrada inexistente ou de sessão de outro evento dá 404 CHECKIN_NAO_ENCONTRADO', async () => {
    const base = await criarEvento('Espetáculo da portaria certa', 1);
    await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const outro = await criarEvento('Espetáculo de outra portaria', 1);
    const outraSessao = await outro.sessao(new Date('2026-12-07T22:00:00Z'));
    const { ingresso } = await ingressoPago(outro, outraSessao.id, 0);
    const daOutra = await atora(outro, 'Fulana da outra portaria');
    const { checkinId } = await servico.confirmar(outro.evento.id, { sessaoId: outraSessao.id, ingressoId: ingresso.id }, comoUsuario(daOutra));
    const fulana = await atora(base, 'Fulana');

    for (const id of [checkinId, randomUUID()]) {
      const erro = await erroDe(servico.desfazer(base.evento.id, id, comoUsuario(fulana)));
      expect(erro).toBeInstanceOf(NotFoundException);
      expect(erro.getResponse()).toMatchObject({ code: 'CHECKIN_NAO_ENCONTRADO', message: 'Entrada não encontrada' });
    }
    const [entrada] = await entradasDoIngresso(ingresso.id);
    expect(entrada.desfeitoEm).toBeNull();
    expect((await ingressoNoBanco(ingresso.id)).status).toBe('USADO');
  });

  it('minhasEntradas devolve as 10 entradas ativas mais recentes da atora na sessão', async () => {
    const base = await criarEvento('Espetáculo da fila', 13);
    const sessao = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const outraSessao = await base.sessao(new Date('2026-12-08T22:00:00Z'));
    const fulana = await atora(base, 'Fulana');
    const beltrana = await atora(base, 'Beltrana');
    const ingressos = [];
    for (let i = 0; i < 12; i++) {
      ingressos.push((await ingressoPago(base, sessao.id, i, { status: 'USADO' }, `Participante ${i + 1}`)).ingresso);
    }
    const { ingresso: daOutraSessao } = await ingressoPago(base, outraSessao.id, 12, { status: 'USADO' });
    const minuto = (m: number) => new Date(Date.UTC(2026, 11, 7, 21, m));
    // 12 entradas ativas da Fulana, uma por minuto; a 11ª (índice 10) é uma reentrada.
    const minhas = await db.insert(eventoCheckins).values(ingressos.map((ingresso, i) => ({
      ticketId: ingresso.id, sessionId: sessao.id, result: (i === 10 ? 'REENTRADA' : 'VALIDO') as 'REENTRADA' | 'VALIDO',
      reason: i === 10 ? 'saiu e voltou' : null, checkedInAt: minuto(i), checkedInBy: fulana.userId,
    }))).returning();
    // Mais recentes que todas as dela, mas fora da lista: desfeita, de outra pessoa, de outra sessão e com resultado antigo.
    await db.insert(eventoCheckins).values([
      { ticketId: ingressos[0].id, sessionId: sessao.id, result: 'REENTRADA', reason: 'engano', checkedInAt: minuto(30), checkedInBy: fulana.userId, desfeitoEm: minuto(31), desfeitoPor: fulana.userId },
      { ticketId: ingressos[1].id, sessionId: sessao.id, result: 'REENTRADA', reason: 'saiu', checkedInAt: minuto(32), checkedInBy: beltrana.userId },
      { ticketId: daOutraSessao.id, sessionId: outraSessao.id, result: 'VALIDO', checkedInAt: minuto(33), checkedInBy: fulana.userId },
      { ticketId: ingressos[2].id, sessionId: sessao.id, result: 'JA_UTILIZADO', checkedInAt: minuto(34), checkedInBy: fulana.userId },
    ]);

    const lista = await servico.minhasEntradas(base.evento.id, sessao.id, comoUsuario(fulana));

    const esperadas = [11, 10, 9, 8, 7, 6, 5, 4, 3, 2].map((i) => ({
      id: minhas[i].id, tipo: i === 10 ? 'REENTRADA' : 'VALIDO', em: minuto(i).toISOString(), numero: ingressos[i].numero,
      participantName: `Participante ${i + 1}`, rowLabel: 'A', seatNumber: String(i + 1),
    }));
    expect(lista).toEqual(esperadas);
  });

  it('minhasEntradas de sessão de outro evento dá 409 SESSAO_INDISPONIVEL_CHECKIN', async () => {
    const base = await criarEvento('Espetáculo da lista', 1);
    await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const outro = await criarEvento('Espetáculo da outra lista', 1);
    const sessaoDoOutro = await outro.sessao(new Date('2026-12-07T22:00:00Z'));
    const fulana = await atora(base, 'Fulana');

    const erro = await erroDe(servico.minhasEntradas(base.evento.id, sessaoDoOutro.id, comoUsuario(fulana)));

    expect(erro).toBeInstanceOf(ConflictException);
    expect(erro.getResponse()).toMatchObject({ code: 'SESSAO_INDISPONIVEL_CHECKIN' });
  });
});

describe('Check-in pelo link da portaria', () => {
  const pelo = (link: { id: string }, aparelho = 'aparelho-a-0000000000') => ({ tipo: 'LINK', linkId: link.id, aparelho }) as const;

  async function cenario(lugares = 2) {
    const base = await criarEvento('Espetáculo da portaria', lugares);
    const sessao = await base.sessao(new Date('2026-12-07T22:00:00Z'));
    const link = await criarLink(base);
    return { base, sessao, link };
  }

  it('confirmar pelo link grava linkId e aparelho, sem checkedInBy, e o cartão mostra "Link da portaria"', async () => {
    const { base, sessao, link } = await cenario();
    const { ingresso } = await ingressoPago(base, sessao.id, 0);

    const resposta = await servico.confirmar(base.evento.id, { sessaoId: sessao.id, ingressoId: ingresso.id }, pelo(link));

    const [entrada] = await entradasDoIngresso(ingresso.id);
    expect(entrada).toMatchObject({ result: 'VALIDO', checkedInBy: null, linkId: link.id, aparelho: 'aparelho-a-0000000000' });
    expect(resposta.cartao.situacao).toBe('JA_UTILIZADO');
    expect(resposta.cartao.ultimaEntrada?.porNome).toBe('Link da portaria');
    expect((await ingressoNoBanco(ingresso.id)).status).toBe('USADO');
  });

  it('o link opera o evento do próprio link sem checagem de escola e dá 404 para evento inexistente', async () => {
    const { base, link } = await cenario();
    await expect(servico.sessoes(base.evento.id, pelo(link))).resolves.toMatchObject({ evento: { id: base.evento.id } });
    const erro = await erroDe(servico.sessoes(randomUUID(), pelo(link)));
    expect(erro).toBeInstanceOf(NotFoundException);
    expect(erro.getResponse()).toMatchObject({ code: 'EVENT_NOT_FOUND' });
  });

  it('o banco recusa entrada sem origem, com as duas origens e com link sem aparelho', async () => {
    const { base, sessao, link } = await cenario();
    const { ingresso } = await ingressoPago(base, sessao.id, 0, { status: 'USADO' });
    const usuaria = await criarUsuaria('Usuária do CHECK');
    const comum = { ticketId: ingresso.id, sessionId: sessao.id, result: 'VALIDO' as const, checkedInAt: new Date() };

    for (const valores of [
      { ...comum },
      { ...comum, checkedInBy: usuaria, linkId: link.id, aparelho: 'aparelho-a-0000000000' },
      { ...comum, linkId: link.id },
    ]) {
      const erro = await erroDe(db.insert(eventoCheckins).values(valores));
      expect(String(erro.cause?.message ?? erro.message)).toMatch(/ck_evento_checkins|check constraint/i);
    }
  });

  it('o aparelho B do mesmo link não desfaz a entrada do aparelho A', async () => {
    const { base, sessao, link } = await cenario();
    const { ingresso } = await ingressoPago(base, sessao.id, 0);
    const { checkinId } = await servico.confirmar(base.evento.id, { sessaoId: sessao.id, ingressoId: ingresso.id }, pelo(link, 'aparelho-a-0000000000'));

    const erro = await erroDe(servico.desfazer(base.evento.id, checkinId, pelo(link, 'aparelho-b-0000000000')));

    expect(erro).toBeInstanceOf(ForbiddenException);
    expect(erro.getResponse()).toMatchObject({ code: 'CHECKIN_DE_OUTRO_APARELHO', message: 'Esta entrada não foi feita neste celular.' });
    expect((await ingressoNoBanco(ingresso.id)).status).toBe('USADO');
  });

  it('outro link não desfaz a entrada do primeiro', async () => {
    const { base, sessao, link } = await cenario();
    const outroLink = await criarLink(base, { desativado: true });
    const { ingresso } = await ingressoPago(base, sessao.id, 0);
    const { checkinId } = await servico.confirmar(base.evento.id, { sessaoId: sessao.id, ingressoId: ingresso.id }, pelo(link));

    const erro = await erroDe(servico.desfazer(base.evento.id, checkinId, pelo(outroLink)));

    expect(erro).toBeInstanceOf(ForbiddenException);
    expect(erro.getResponse()).toMatchObject({ code: 'CHECKIN_DE_OUTRO_APARELHO' });
    expect((await ingressoNoBanco(ingresso.id)).status).toBe('USADO');
  });

  it('o link não desfaz entrada feita pelo painel', async () => {
    const { base, sessao, link } = await cenario();
    const fulana = await atora(base, 'Fulana');
    const { ingresso } = await ingressoPago(base, sessao.id, 0);
    const { checkinId } = await servico.confirmar(base.evento.id, { sessaoId: sessao.id, ingressoId: ingresso.id }, comoUsuario(fulana));

    const erro = await erroDe(servico.desfazer(base.evento.id, checkinId, pelo(link)));

    expect(erro).toBeInstanceOf(ForbiddenException);
    expect(erro.getResponse()).toMatchObject({ code: 'CHECKIN_DE_OUTRO_APARELHO' });
  });

  it('o link desfaz a própria entrada e grava desfeitoPorLinkId, sem desfeitoPor', async () => {
    const { base, sessao, link } = await cenario();
    const { ingresso } = await ingressoPago(base, sessao.id, 0);
    const { checkinId } = await servico.confirmar(base.evento.id, { sessaoId: sessao.id, ingressoId: ingresso.id }, pelo(link));

    const resposta = await servico.desfazer(base.evento.id, checkinId, pelo(link));

    expect(resposta).toEqual({ contagem: { entraram: 0, total: 1 } });
    expect((await ingressoNoBanco(ingresso.id)).status).toBe('EMITIDO');
    const [entrada] = await entradasDoIngresso(ingresso.id);
    expect(entrada.desfeitoEm).not.toBeNull();
    expect(entrada.desfeitoPorLinkId).toBe(link.id);
    expect(entrada.desfeitoPor).toBeNull();
  });

  it('o painel desfaz entrada feita pelo link e grava desfeitoPor, sem desfeitoPorLinkId', async () => {
    const { base, sessao, link } = await cenario();
    const fulana = await atora(base, 'Fulana');
    const { ingresso } = await ingressoPago(base, sessao.id, 0);
    const { checkinId } = await servico.confirmar(base.evento.id, { sessaoId: sessao.id, ingressoId: ingresso.id }, pelo(link));

    await servico.desfazer(base.evento.id, checkinId, comoUsuario(fulana));

    const [entrada] = await entradasDoIngresso(ingresso.id);
    expect(entrada.desfeitoPor).toBe(fulana.userId);
    expect(entrada.desfeitoPorLinkId).toBeNull();
    expect((await ingressoNoBanco(ingresso.id)).status).toBe('EMITIDO');
  });

  it('reentrada pelo link grava REENTRADA com o motivo, o link e o aparelho', async () => {
    const { base, sessao, link } = await cenario();
    const { ingresso } = await ingressoPago(base, sessao.id, 0);
    await servico.confirmar(base.evento.id, { sessaoId: sessao.id, ingressoId: ingresso.id }, pelo(link));

    const resposta = await servico.reentrada(base.evento.id, { sessaoId: sessao.id, ingressoId: ingresso.id, motivo: 'saiu e voltou' }, pelo(link));

    const entradas = await entradasDoIngresso(ingresso.id);
    const reentrada = entradas.find((e) => e.id === resposta.checkinId);
    expect(reentrada).toMatchObject({ result: 'REENTRADA', reason: 'saiu e voltou', checkedInBy: null, linkId: link.id, aparelho: 'aparelho-a-0000000000' });
  });

  it('minhasEntradas pelo link devolve só as entradas daquele link e daquele aparelho', async () => {
    const { base, sessao, link } = await cenario(4);
    const outroLink = await criarLink(base, { desativado: true });
    const fulana = await atora(base, 'Fulana');
    const ingressos = [];
    for (let i = 0; i < 4; i++) ingressos.push((await ingressoPago(base, sessao.id, i)).ingresso);
    const entrada = (i: number, op: any) => servico.confirmar(base.evento.id, { sessaoId: sessao.id, ingressoId: ingressos[i].id }, op);
    const a = await entrada(0, pelo(link, 'aparelho-a-0000000000'));
    await entrada(1, pelo(link, 'aparelho-b-0000000000'));
    await entrada(2, pelo(outroLink, 'aparelho-a-0000000000'));
    await entrada(3, comoUsuario(fulana));

    const lista = await servico.minhasEntradas(base.evento.id, sessao.id, pelo(link, 'aparelho-a-0000000000'));

    expect(lista.map((e) => e.id)).toEqual([a.checkinId]);
  });

  it('minhasEntradas do painel não traz entradas feitas pelo link na mesma sessão', async () => {
    const { base, sessao, link } = await cenario();
    const fulana = await atora(base, 'Fulana');
    const { ingresso: doLink } = await ingressoPago(base, sessao.id, 0);
    const { ingresso: doPainel } = await ingressoPago(base, sessao.id, 1);
    await servico.confirmar(base.evento.id, { sessaoId: sessao.id, ingressoId: doLink.id }, pelo(link));
    const painel = await servico.confirmar(base.evento.id, { sessaoId: sessao.id, ingressoId: doPainel.id }, comoUsuario(fulana));

    const lista = await servico.minhasEntradas(base.evento.id, sessao.id, comoUsuario(fulana));

    expect(lista.map((e) => e.id)).toEqual([painel.checkinId]);
  });

  it('confirmação simultânea do mesmo ingresso pelo painel e pelo link gera uma entrada e um 409', async () => {
    const { base, sessao, link } = await cenario();
    const fulana = await atora(base, 'Fulana');
    const { ingresso } = await ingressoPago(base, sessao.id, 0);
    const entrada = { sessaoId: sessao.id, ingressoId: ingresso.id };

    const resultados = await Promise.allSettled([
      servico.confirmar(base.evento.id, entrada, comoUsuario(fulana)),
      servico.confirmar(base.evento.id, entrada, pelo(link)),
    ]);

    expect(resultados.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const recusada = resultados.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(recusada.reason).toBeInstanceOf(ConflictException);
    expect(recusada.reason.getResponse()).toMatchObject({ code: 'CHECKIN_SITUACAO_MUDOU' });
    expect(await entradasDoIngresso(ingresso.id)).toHaveLength(1);
  });
});
