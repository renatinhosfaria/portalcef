import { eventoAuditorias, eventoIngressos, eventoPedidos, eventos } from "@essencia/db";
import type { EventoActor } from "@essencia/shared/types";
import { EventosPedidosAdminService } from "./eventos-pedidos-admin.service";
import { montarPedidoComIngressos } from "./montar-pedido-ingressos";

jest.mock("./montar-pedido-ingressos", () => ({ montarPedidoComIngressos: jest.fn() }));

const ator: EventoActor = { userId: "user-1", role: "gerente_unidade", schoolId: "escola-1" };

type Linha = Record<string, Record<string, unknown>>;

/** Avalia `and`, `eq` e `inArray` do shim de `@essencia/db` contra uma linha com uma entrada por tabela. */
function casa(predicado: any, linha: Linha): boolean {
  if (!predicado?.name) return true;
  if (predicado.name === "and") return predicado.args.every((item: any) => casa(item, linha));
  const { __table: tabela, __column: coluna } = predicado.args[0] ?? {};
  const valor = linha[tabela]?.[coluna];
  if (predicado.name === "eq") return predicado.args[1]?.__column ? true : valor === predicado.args[1];
  if (predicado.name === "inArray") return (predicado.args[1] as unknown[]).includes(valor);
  return true;
}

class FakePedidosDb {
  eventos = [{ id: "event-1", schoolId: "escola-1" }, { id: "event-2", schoolId: "escola-2" }];
  linhas: Linha[] = [];
  carregados: Array<{ order: any; event: any; session: any; location: any }> = [];
  private sequencia = 0;
  /** Operações de escrita e travas registradas, para os testes conferirem o que foi tocado. */
  updates: Array<{ tabela: any; valores: any }> = [];
  inserts: Array<{ tabela: any; valores: any }> = [];
  travas: any[] = [];
  /** Sequência única de operações; `emTransacao` diz se vieram do `tx` ou do banco fora da transação. */
  operacoes: Array<{ tipo: "select" | "trava" | "update" | "insert"; tabela: any; emTransacao: boolean }> = [];
  transacoes = 0;
  emTransacao = false;

  /** O `tx` é um objeto distinto (sobre o mesmo estado), marcado como `emTransacao`. */
  transaction = async (fn: (tx: any) => unknown) => {
    this.transacoes++;
    const tx = Object.create(this);
    tx.emTransacao = true;
    return fn(tx);
  };

  vender(extra: { pedido?: object; ingresso?: object; participante?: object; item?: object } = {}) {
    const n = ++this.sequencia;
    this.linhas.push({
      eventoIngressos: { numero: `ING${n}`, status: "EMITIDO", ...extra.ingresso },
      eventoParticipantes: { fullName: `Convidado ${n}`, studentName: `Aluna ${n}`, ...extra.participante },
      eventoPedidos: { id: `pedido-${n}`, eventId: "event-1", origin: "VENDA", status: "CONFIRMADO", orderNumber: `PED${n}`, sessionId: "sessao-1", buyerName: `Comprador ${n}`, buyerEmail: `c${n}@teste.com`, buyerPhone: "11999999999", totalCents: 5000, confirmedAt: new Date("2026-12-01T12:00:00Z"), ...extra.pedido },
      eventoItensPedido: { pricingEvidence: null, ...extra.item },
      eventoTiposIngresso: { name: "Inteira" },
      eventoMapaAssentos: { rowLabel: "A", seatNumber: String(n) },
      eventoSessoes: { startsAt: new Date("2026-12-07T19:00:00Z") },
    });
  }

  update(tabela: any) {
    return {
      set: (valores: any) => ({
        where: async (predicado: any) => {
          this.updates.push({ tabela, valores });
          this.operacoes.push({ tipo: "update", tabela, emTransacao: this.emTransacao });
          if (tabela !== eventoPedidos) return;
          for (const linha of this.linhas) if (casa(predicado, linha)) Object.assign(linha.eventoPedidos!, valores);
        },
      }),
    };
  }

  insert(tabela: any) {
    return { values: async (valores: any) => { this.inserts.push({ tabela, valores }); this.operacoes.push({ tipo: "insert", tabela, emTransacao: this.emTransacao }); } };
  }

  select(campos?: unknown) {
    let tabela: any;
    const resolver = (predicado: any) => {
      // Leitura simples de pedidos (sem campos): devolve a linha do pedido, sem duplicar por ingresso.
      if (tabela === eventoPedidos && !campos) {
        const unicos = new Map<unknown, any>();
        for (const linha of this.linhas) if (casa(predicado, linha)) unicos.set(linha.eventoPedidos!.id, linha.eventoPedidos);
        return [...unicos.values()];
      }
      if (tabela === eventos) return this.eventos.filter((e) => casa(predicado, { eventos: e }));
      if (tabela === eventoIngressos) {
        return this.linhas.filter((linha) => casa(predicado, linha)).map((l) => ({ ingresso: l.eventoIngressos, participante: l.eventoParticipantes, pedido: l.eventoPedidos, item: l.eventoItensPedido, tipo: l.eventoTiposIngresso, assento: l.eventoMapaAssentos, sessao: l.eventoSessoes }));
      }
      if (tabela === eventoPedidos) return this.carregados.filter((c) => casa(predicado, { eventoPedidos: c.order }));
      return [];
    };
    const cadeia: any = {
      from: (selecionada: any) => { tabela = selecionada; return cadeia; },
      innerJoin: () => cadeia,
      leftJoin: () => cadeia,
      where: (predicado: any) => {
        this.operacoes.push({ tipo: "select", tabela, emTransacao: this.emTransacao });
        const promessa: any = Promise.resolve(resolver(predicado));
        promessa.orderBy = () => promessa;
        promessa.for = (modo: string) => { this.travas.push({ tabela, modo }); this.operacoes.push({ tipo: "trava", tabela, emTransacao: this.emTransacao }); return promessa; };
        return promessa;
      },
    };
    return cadeia;
  }
}

describe("EventosPedidosAdminService", () => {
  let db: FakePedidosDb;
  let service: EventosPedidosAdminService;

  beforeEach(() => {
    db = new FakePedidosDb();
    service = new EventosPedidosAdminService({ db } as any);
    (montarPedidoComIngressos as jest.Mock).mockReset();
  });

  describe("listar", () => {
    it("lista só pedidos de venda pagos deste evento, com os ingressos agrupados", async () => {
      db.vender({ pedido: { id: "pedido-a", orderNumber: "PEDA", status: "USADO" }, ingresso: { numero: "INGA1" }, participante: { studentName: "Beatriz" } });
      db.vender({ pedido: { id: "pedido-a", orderNumber: "PEDA", status: "USADO" }, ingresso: { numero: "INGA2", status: "USADO" } });
      db.vender({ pedido: { origin: "CORTESIA" } });
      db.vender({ pedido: { status: "RESERVADO" } });
      db.vender({ pedido: { status: "CANCELADO" } });
      db.vender({ pedido: { eventId: "event-2" } });

      const r = await service.listar("event-1", ator);

      expect(r).toHaveLength(1);
      expect(r[0]).toMatchObject({ id: "pedido-a", orderNumber: "PEDA", status: "USADO", sessionId: "sessao-1", sessionStartsAt: new Date("2026-12-07T19:00:00Z"), totalCents: 5000 });
      expect(r[0]!.ingressos).toHaveLength(2);
      expect(r[0]!.ingressos[0]).toEqual({ numero: "INGA1", participantName: "Convidado 1", studentName: "Beatriz", rowLabel: "A", seatNumber: "1", ticketTypeName: "Inteira", status: "EMITIDO" });
      expect(r[0]!.ingressos[1]).toMatchObject({ numero: "INGA2", status: "USADO" });
    });

    it("usa o nome do pacote quando o item traz essa evidência", async () => {
      db.vender({ item: { pricingEvidence: { pacote: { nomeTipo: "Pacote Família" } } } });

      const r = await service.listar("event-1", ator);

      expect(r[0]!.ingressos[0]!.ticketTypeName).toBe("Pacote Família");
    });

    it("deixa de fora ingressos reemitidos, revogados e cancelados", async () => {
      db.vender({ pedido: { id: "pedido-a" }, ingresso: { numero: "OK" } });
      for (const status of ["REEMITIDO", "REVOGADO", "CANCELADO"]) db.vender({ pedido: { id: "pedido-a" }, ingresso: { status } });

      const r = await service.listar("event-1", ator);

      expect(r.flatMap((p) => p.ingressos.map((i) => i.numero))).toEqual(["OK"]);
    });

    it("recusa evento inexistente e evento de outra escola", async () => {
      await expect(service.listar("nao-existe", ator)).rejects.toMatchObject({ response: { code: "EVENT_NOT_FOUND" } });
      await expect(service.listar("event-2", ator)).rejects.toMatchObject({ response: { code: "FORBIDDEN" } });
    });
  });

  describe("obterVoucher", () => {
    const pedido = (extra: object = {}) => ({ id: "pedido-1", eventId: "event-1", origin: "VENDA", status: "CONFIRMADO", ...extra });

    it("funciona com o evento pausado e repassa o pedido carregado", async () => {
      const order = pedido();
      const event = { status: "PAUSADO" };
      const session = { id: "sessao-1" };
      const location = { name: "Teatro" };
      db.carregados.push({ order, event, session, location });
      (montarPedidoComIngressos as jest.Mock).mockResolvedValue({ voucher: true });

      const r = await service.obterVoucher("event-1", "pedido-1", ator);

      expect(montarPedidoComIngressos).toHaveBeenCalledWith(db, { ...order, event, session, location });
      expect(r).toEqual({ voucher: true });
    });

    it("recusa evento de outra escola", async () => {
      await expect(service.obterVoucher("event-2", "pedido-1", ator)).rejects.toMatchObject({ response: { code: "FORBIDDEN" } });
    });

    it.each([
      ["CORTESIA origem", pedido({ origin: "CORTESIA" })],
      ["RESERVADO", pedido({ status: "RESERVADO" })],
      ["outro evento", pedido({ eventId: "event-2" })],
    ])("voucher responde 404 para %s", async (_nome, order) => {
      db.carregados.push({ order, event: {}, session: {}, location: null });

      await expect(service.obterVoucher("event-1", "pedido-1", ator)).rejects.toMatchObject({ response: { code: "ORDER_NOT_FOUND" } });
      expect(montarPedidoComIngressos).not.toHaveBeenCalled();
    });

    it("responde 404 para pedido inexistente", async () => {
      await expect(service.obterVoucher("event-1", "nao-existe", ator)).rejects.toMatchObject({ response: { code: "ORDER_NOT_FOUND" } });
    });
  });

  describe("corrigirContato", () => {
    const entrada = { email: " Ana@Exemplo.COM ", phone: "34 99999-1234", motivo: "e-mail errado" };
    const pedidoVelho = { id: "pedido-a", buyerEmail: "velho@x.com", buyerPhone: "3499990000" };

    it("grava o contato normalizado e a auditoria na mesma transação", async () => {
      db.vender({ pedido: pedidoVelho });

      const r = await service.corrigirContato("event-1", "pedido-a", entrada, ator);

      expect(db.linhas[0]!.eventoPedidos).toMatchObject({ buyerEmail: "ana@exemplo.com", buyerPhone: "34999991234" });
      expect(db.updates).toHaveLength(1);
      expect(db.updates[0]!.tabela).toBe(eventoPedidos);
      expect(db.updates[0]!.valores.updatedAt).toBeInstanceOf(Date);
      expect(db.inserts).toHaveLength(1);
      expect(db.inserts[0]!.tabela).toBe(eventoAuditorias);
      expect(db.inserts[0]!.valores).toEqual({
          eventId: "event-1",
          sessionId: "sessao-1",
          actorId: "user-1",
          actorRole: "gerente_unidade",
          action: "CONTATO_ALTERADO",
          resourceType: "evento_pedido",
          resourceId: "pedido-a",
          reason: "e-mail errado",
          metadata: { antes: { email: "velho@x.com", phone: "3499990000" }, depois: { email: "ana@exemplo.com", phone: "34999991234" } },
      });
      expect(db.travas).toHaveLength(1);
      expect(db.travas[0]!.tabela).toBe(eventoPedidos);
      expect(db.travas[0]!.modo).toBe("update");
      expect(r).toMatchObject({ id: "pedido-a", buyerEmail: "ana@exemplo.com", buyerPhone: "34999991234" });
    });

    it("trava, atualiza, audita e lê o resumo dentro do tx, nessa ordem", async () => {
      db.vender({ pedido: pedidoVelho });

      await service.corrigirContato("event-1", "pedido-a", entrada, ator);

      expect(db.transacoes).toBe(1);
      expect(db.operacoes.length).toBeGreaterThan(0);
      expect(db.operacoes.filter((o) => !o.emTransacao)).toEqual([]);
      expect(db.operacoes.filter((o) => o.tipo !== "select").map((o) => o.tipo)).toEqual(["trava", "update", "insert"]);
      const ultima = db.operacoes[db.operacoes.length - 1]!;
      expect(ultima.tipo).toBe("select");
      expect(ultima.tabela).toBe(eventoIngressos);
    });

    it("não grava nada quando o contato normalizado é igual ao atual", async () => {
      db.vender({ pedido: { ...pedidoVelho, buyerEmail: "ana@exemplo.com", buyerPhone: "34999991234" } });

      const r = await service.corrigirContato("event-1", "pedido-a", entrada, ator);

      expect(db.updates).toHaveLength(0);
      expect(db.inserts).toHaveLength(0);
      expect(r.buyerEmail).toBe("ana@exemplo.com");
    });

    it("grava o telefone só com os dígitos, como no checkout", async () => {
      db.vender({ pedido: pedidoVelho });

      await service.corrigirContato("event-1", "pedido-a", { ...entrada, phone: "(34) 99999-1234" }, ator);

      expect(db.linhas[0]!.eventoPedidos).toMatchObject({ buyerPhone: "34999991234" });
    });

    it("redigitar com máscara o mesmo telefone não grava nem audita", async () => {
      db.vender({ pedido: { ...pedidoVelho, buyerEmail: "ana@exemplo.com", buyerPhone: "34999991234" } });

      await service.corrigirContato("event-1", "pedido-a", { ...entrada, phone: "(34) 99999-1234" }, ator);

      expect(db.updates).toHaveLength(0);
      expect(db.inserts).toHaveLength(0);
    });

    it("devolve 404 e desfaz quando nenhum ingresso válido sobra para o resumo", async () => {
      db.vender({ pedido: pedidoVelho, ingresso: { status: "REEMITIDO" } });

      await expect(service.corrigirContato("event-1", "pedido-a", entrada, ator)).rejects.toMatchObject({ response: { code: "ORDER_NOT_FOUND" } });
    });

    it.each([
      ["cortesia", { origin: "CORTESIA" }],
      ["RESERVADO", { status: "RESERVADO" }],
      ["outro evento", { eventId: "event-2" }],
    ])("recusa %s com 404", async (_nome, extra) => {
      db.vender({ pedido: { ...pedidoVelho, ...extra } });

      await expect(service.corrigirContato("event-1", "pedido-a", entrada, ator)).rejects.toMatchObject({ response: { code: "ORDER_NOT_FOUND" } });
      expect(db.updates).toHaveLength(0);
      expect(db.inserts).toHaveLength(0);
    });

    it("recusa pedido inexistente e evento de outra escola sem gravar", async () => {
      await expect(service.corrigirContato("event-1", "nao-existe", entrada, ator)).rejects.toMatchObject({ response: { code: "ORDER_NOT_FOUND" } });
      await expect(service.corrigirContato("event-2", "pedido-a", entrada, ator)).rejects.toMatchObject({ response: { code: "FORBIDDEN" } });
      expect(db.updates).toHaveLength(0);
      expect(db.inserts).toHaveLength(0);
    });

    it("não toca nas tabelas de cupom nem de tokens", async () => {
      db.vender({ pedido: pedidoVelho });

      await service.corrigirContato("event-1", "pedido-a", entrada, ator);

      expect(db.updates.every((u) => u.tabela === eventoPedidos)).toBe(true);
      expect(db.inserts.every((i) => i.tabela === eventoAuditorias)).toBe(true);
    });
  });
});
