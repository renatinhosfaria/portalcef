import { BadRequestException, GoneException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { and, closeDb, eq, eventoLinksPortaria, eventoSessoes, isNull } from '@essencia/db';
import { EventosLinkPortariaService } from '../src/modules/eventos/eventos-link-portaria.service';
import { gerarCodigoPortaria, lerCodigoPortaria } from '../src/modules/eventos/link-portaria';
import { atora, criarEvento, criarLink, db, erroDe, HORA_MS } from './auxiliares-checkin';

const servico = new EventosLinkPortariaService({ db } as any);

afterAll(async () => { await closeDb(); });

const ativosDoEvento = (eventId: string) =>
  db.select().from(eventoLinksPortaria).where(and(eq(eventoLinksPortaria.eventId, eventId), isNull(eventoLinksPortaria.desativadoEm)));

describe('Link da portaria com PostgreSQL real', () => {
  it('gerar e depois atual devolvem o mesmo link, com a validade da última sessão aceita mais 6 h', async () => {
    const base = await criarEvento('Espetáculo do link', 1);
    const agora = Date.now();
    await base.sessao(new Date(agora + 1 * HORA_MS));
    const ultima = await base.sessao(new Date(agora + 24 * HORA_MS), 'ENCERRADA');
    await base.sessao(new Date(agora + 72 * HORA_MS), 'RASCUNHO');
    const ator = await atora(base, 'Maria da Portaria');

    const gerado = await servico.gerar(base.evento.id, ator);
    const atual = await servico.atual(base.evento.id, ator);

    expect(atual).toEqual(gerado);
    const link = gerado.link!;
    const [noBanco] = await ativosDoEvento(base.evento.id);
    expect(lerCodigoPortaria(link.codigo)).toBe(noBanco.id);
    expect(link.criadoPorNome).toBe('Maria da Portaria');
    expect(link.validoAte).toBe(new Date(ultima.endsAt.getTime() + 6 * HORA_MS).toISOString());
    expect(link.vencido).toBe(false);
  });

  it('sem link, atual devolve link nulo', async () => {
    const base = await criarEvento('Espetáculo sem link', 1);
    await expect(servico.atual(base.evento.id, await atora(base, 'Ana'))).resolves.toEqual({ link: null });
  });

  it('gerar de novo desativa o anterior e atual devolve o novo', async () => {
    const base = await criarEvento('Espetáculo do link novo', 1);
    const ator = await atora(base, 'Bia');
    const primeiro = await servico.gerar(base.evento.id, ator);
    const segundo = await servico.gerar(base.evento.id, ator);

    expect(segundo.link!.codigo).not.toBe(primeiro.link!.codigo);
    const [antigo] = await db.select().from(eventoLinksPortaria).where(eq(eventoLinksPortaria.id, lerCodigoPortaria(primeiro.link!.codigo)!));
    expect(antigo.desativadoEm).not.toBeNull();
    expect(antigo.desativadoPor).toBe(ator.userId);
    expect((await servico.atual(base.evento.id, ator)).link!.codigo).toBe(segundo.link!.codigo);
  });

  it('dois gerar simultâneos terminam sem erro e deixam um link ativo', async () => {
    const base = await criarEvento('Espetáculo concorrente', 1);
    const ator = await atora(base, 'Carla');

    await Promise.all([servico.gerar(base.evento.id, ator), servico.gerar(base.evento.id, ator)]);

    expect(await ativosDoEvento(base.evento.id)).toHaveLength(1);
  });

  it('desativar sem link devolve link nulo; com link, marca desativado_em', async () => {
    const base = await criarEvento('Espetáculo desativado', 1);
    const ator = await atora(base, 'Dora');
    await expect(servico.desativar(base.evento.id, ator)).resolves.toEqual({ link: null });

    await servico.gerar(base.evento.id, ator);
    await expect(servico.desativar(base.evento.id, ator)).resolves.toEqual({ link: null });

    expect(await ativosDoEvento(base.evento.id)).toHaveLength(0);
    await expect(servico.atual(base.evento.id, ator)).resolves.toEqual({ link: null });
  });

  it('resolver recusa código ausente, lixo e código assinado sem linha no banco', async () => {
    for (const codigo of [undefined, 'lixo', gerarCodigoPortaria(randomUUID())]) {
      const erro = await erroDe(servico.resolver(codigo));
      expect(erro).toBeInstanceOf(NotFoundException);
      expect(erro.getResponse()).toMatchObject({ code: 'LINK_PORTARIA_INVALIDO' });
    }
  });

  it('resolver de link desativado dá 410 LINK_PORTARIA_ENCERRADO', async () => {
    const base = await criarEvento('Espetáculo do link morto', 1);
    const link = await criarLink(base, { desativado: true });

    const erro = await erroDe(servico.resolver(gerarCodigoPortaria(link.id)));

    expect(erro).toBeInstanceOf(GoneException);
    expect(erro.getResponse()).toMatchObject({ code: 'LINK_PORTARIA_ENCERRADO' });
  });

  it('resolver recusa quando a sessão terminou há 7 h e aceita quando terminou há 5 h', async () => {
    const velho = await criarEvento('Espetáculo velho', 1);
    await velho.sessao(new Date(Date.now() - 8 * HORA_MS)); // termina há 7 h
    const linkVelho = await criarLink(velho);
    const erro = await erroDe(servico.resolver(gerarCodigoPortaria(linkVelho.id)));
    expect(erro).toBeInstanceOf(GoneException);
    expect(erro.getResponse()).toMatchObject({ code: 'LINK_PORTARIA_ENCERRADO' });

    const recente = await criarEvento('Espetáculo recente', 1);
    await recente.sessao(new Date(Date.now() - 6 * HORA_MS)); // termina há 5 h
    const linkRecente = await criarLink(recente);
    await expect(servico.resolver(gerarCodigoPortaria(linkRecente.id))).resolves.toEqual({ linkId: linkRecente.id, eventId: recente.evento.id });
  });

  it('evento só com sessão cancelada: resolver aceita e atual traz validoAte nulo', async () => {
    const base = await criarEvento('Espetáculo cancelado', 1);
    await base.sessao(new Date(Date.now() - 48 * HORA_MS), 'CANCELADA');
    const link = await criarLink(base);

    await expect(servico.resolver(gerarCodigoPortaria(link.id))).resolves.toEqual({ linkId: link.id, eventId: base.evento.id });
    const atual = await servico.atual(base.evento.id, await atora(base, 'Eva'));
    expect(atual.link!.validoAte).toBeNull();
    expect(atual.link!.vencido).toBe(false);
  });

  it('sessão remarcada depois do link: a validade acompanha a data nova', async () => {
    const base = await criarEvento('Espetáculo remarcado', 1);
    const sessao = await base.sessao(new Date(Date.now() - 8 * HORA_MS));
    const link = await criarLink(base);
    const codigo = gerarCodigoPortaria(link.id);
    expect((await erroDe(servico.resolver(codigo))).getResponse()).toMatchObject({ code: 'LINK_PORTARIA_ENCERRADO' });

    await db.update(eventoSessoes).set({ endsAt: new Date(Date.now() + HORA_MS) }).where(eq(eventoSessoes.id, sessao.id));

    await expect(servico.resolver(codigo)).resolves.toEqual({ linkId: link.id, eventId: base.evento.id });
  });

  it('atora de outra escola recebe FORBIDDEN em atual, gerar e desativar', async () => {
    const base = await criarEvento('Espetáculo protegido', 1);
    const intrusa = { userId: randomUUID(), role: 'diretora_geral', schoolId: randomUUID() };

    for (const chamada of [
      () => servico.atual(base.evento.id, intrusa),
      () => servico.gerar(base.evento.id, intrusa),
      () => servico.desativar(base.evento.id, intrusa),
    ]) {
      const erro = await chamada().catch((e) => e);
      expect(erro).toBeInstanceOf(BadRequestException);
      expect(erro.getResponse()).toMatchObject({ code: 'FORBIDDEN' });
    }
  });

  it('evento inexistente dá 404 EVENT_NOT_FOUND', async () => {
    const erro = await erroDe(servico.atual(randomUUID(), { userId: randomUUID(), role: 'master', schoolId: null }));
    expect(erro).toBeInstanceOf(NotFoundException);
    expect(erro.getResponse()).toMatchObject({ code: 'EVENT_NOT_FOUND' });
  });
});
