import { Logger } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { desc, eventoPagamentos, lt } from "@essencia/db";
import { DatabaseService } from "../../common/database/database.service";
import { PaymentsService } from "../payments/payments.service";
import { EventosTaxasStripeJob } from "./jobs/eventos-taxas-stripe.job";
import { EventosTaxasStripeService } from "./eventos-taxas-stripe.service";

const agora = new Date("2026-12-03T15:00:00Z");
const financeiro = { paymentIntentId: "pi_1", chargeId: "ch_1", taxaCents: 249, liquidoCents: 4251, estornadoCents: 0, moeda: "brl" };

function criarServico(payments: any = {}, db: any = {}) {
  return new EventosTaxasStripeService({ db } as any, payments);
}

describe("EventosTaxasStripeService", () => {
  describe("sincronizar", () => {
    const pendentes = [
      { id: "pag-1", stripePaymentIntentId: null, stripeCheckoutSessionId: "cs_1" },
      { id: "pag-2", stripePaymentIntentId: "pi_2", stripeCheckoutSessionId: null },
    ];

    function preparar(obter: jest.Mock) {
      const servico = criarServico({ obterFinanceiroCobranca: obter });
      jest.spyOn(servico, "buscarPendentes").mockResolvedValue(pendentes);
      const gravarTaxa = jest.spyOn(servico, "gravarTaxa").mockResolvedValue(undefined);
      const gravarFalha = jest.spyOn(servico, "gravarFalha").mockResolvedValue(undefined);
      return { servico, gravarTaxa, gravarFalha };
    }

    it("grava a taxa de cada pagamento", async () => {
      const { servico, gravarTaxa } = preparar(jest.fn().mockResolvedValue(financeiro));
      await expect(servico.sincronizar(agora)).resolves.toEqual({ gravados: 2, adiados: 0, erros: 0 });
      expect(gravarTaxa).toHaveBeenCalledWith("pag-1", financeiro, agora);
      expect(gravarTaxa).toHaveBeenCalledWith("pag-2", financeiro, agora);
    });

    it("passa as duas referências ao Stripe", async () => {
      const obter = jest.fn().mockResolvedValue(financeiro);
      const { servico } = preparar(obter);
      await servico.sincronizar(agora);
      expect(obter).toHaveBeenCalledWith({ paymentIntentId: null, checkoutSessionId: "cs_1" });
      expect(obter).toHaveBeenCalledWith({ paymentIntentId: "pi_2", checkoutSessionId: null });
    });

    it("deixa para a próxima rodada quando o Stripe ainda não tem a taxa", async () => {
      const { servico, gravarTaxa, gravarFalha } = preparar(jest.fn().mockResolvedValue(null));
      await expect(servico.sincronizar(agora)).resolves.toEqual({ gravados: 0, adiados: 2, erros: 0 });
      expect(gravarTaxa).not.toHaveBeenCalled();
      expect(gravarFalha).not.toHaveBeenCalled();
    });

    it("grava erro quando a moeda não é real", async () => {
      const { servico, gravarTaxa, gravarFalha } = preparar(jest.fn().mockResolvedValue({ ...financeiro, moeda: "usd" }));
      const resumo = await servico.sincronizar(agora);
      expect(gravarFalha).toHaveBeenCalledWith("pag-1", "Moeda inesperada: usd", agora);
      expect(resumo.erros).toBe(2);
      expect(gravarTaxa).not.toHaveBeenCalled();
    });

    it("um erro do Stripe não impede os pagamentos seguintes", async () => {
      const obter = jest.fn().mockRejectedValueOnce(new Error("Stripe fora do ar")).mockResolvedValueOnce(financeiro);
      const { servico, gravarTaxa, gravarFalha } = preparar(obter);
      await expect(servico.sincronizar(agora)).resolves.toEqual({ gravados: 1, adiados: 0, erros: 1 });
      expect(gravarFalha).toHaveBeenCalledWith("pag-1", "Stripe fora do ar", agora);
      expect(gravarTaxa).toHaveBeenCalledWith("pag-2", financeiro, agora);
    });
  });

  describe("banco", () => {
    function dbFalso(resultado: any[] = []) {
      const chamadas: Record<string, any[]> = {};
      const cadeia: any = {};
      const encadear = (nome: string) => (...args: any[]) => { chamadas[nome] = args; return cadeia; };
      cadeia.select = encadear("select");
      cadeia.from = encadear("from");
      cadeia.orderBy = encadear("orderBy");
      cadeia.update = encadear("update");
      cadeia.set = encadear("set");
      // `where` serve aos dois encadeamentos: o do select continua em orderBy, o do update é aguardado.
      cadeia.where = (...args: any[]) => {
        chamadas.where = args;
        return Object.assign(Promise.resolve(undefined), cadeia);
      };
      cadeia.limit = (...args: any[]) => { chamadas.limit = args; return Promise.resolve(resultado); };
      return { db: cadeia, chamadas };
    }

    it("busca no máximo 100 pendentes, os mais novos primeiro", async () => {
      const { db, chamadas } = dbFalso([{ id: "pag-1" }]);
      const servico = criarServico({}, db);
      await expect(servico.buscarPendentes(agora)).resolves.toEqual([{ id: "pag-1" }]);
      expect(chamadas.limit).toEqual([100]);
      expect(JSON.stringify(chamadas.orderBy)).toEqual(JSON.stringify([desc(eventoPagamentos.processedAt)]));
      const limite = JSON.stringify(lt(eventoPagamentos.taxaTentativaEm, new Date("2026-12-03T14:00:00Z")));
      expect(JSON.stringify(chamadas.where)).toContain(limite);
    });

    it("gravarTaxa grava os valores e limpa o erro", async () => {
      const { db, chamadas } = dbFalso();
      await criarServico({}, db).gravarTaxa("pag-1", financeiro, agora);
      const set = chamadas.set[0];
      expect(set).toMatchObject({
        stripeChargeId: "ch_1",
        taxaStripeCents: 249,
        liquidoStripeCents: 4251,
        taxaSincronizadaEm: agora,
        taxaTentativaEm: null,
        taxaErro: null,
      });
      expect(JSON.stringify(set.estornadoCents)).toContain("GREATEST");
      expect(JSON.stringify(set.stripePaymentIntentId)).toContain("COALESCE");
    });

    it("gravarFalha guarda a tentativa e corta o motivo em 500 caracteres", async () => {
      const { db, chamadas } = dbFalso();
      await criarServico({}, db).gravarFalha("pag-1", "x".repeat(600), agora);
      expect(chamadas.set[0]).toEqual({ taxaTentativaEm: agora, taxaErro: "x".repeat(500) });
    });

    it("gravarFalha avisa no log o id do pagamento e o motivo gravado", async () => {
      const aviso = jest.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
      const { db } = dbFalso();
      await criarServico({}, db).gravarFalha("pag-9", "Moeda inesperada: usd", agora);
      expect(aviso).toHaveBeenCalledTimes(1);
      const mensagem = String(aviso.mock.calls[0][0]);
      expect(mensagem).toContain("pag-9");
      expect(mensagem).toContain("Moeda inesperada: usd");
      aviso.mockRestore();
    });
  });

  it("resolve o serviço e a tarefa pela injeção de dependências", async () => {
    const modulo = await Test.createTestingModule({
      providers: [
        EventosTaxasStripeService,
        EventosTaxasStripeJob,
        { provide: DatabaseService, useValue: { db: {} } },
        { provide: PaymentsService, useValue: {} },
      ],
    }).compile();
    expect(modulo.get(EventosTaxasStripeService)).toBeInstanceOf(EventosTaxasStripeService);
    expect(modulo.get(EventosTaxasStripeJob)).toBeInstanceOf(EventosTaxasStripeJob);
  });
});
