import { Logger } from "@nestjs/common";
import { EventosTaxasStripeJob } from "./eventos-taxas-stripe.job";

describe("EventosTaxasStripeJob", () => {
  beforeEach(() => { jest.spyOn(Logger.prototype, "log").mockImplementation(() => undefined); });
  afterEach(() => jest.restoreAllMocks());

  it("devolve o resumo da rodada", async () => {
    const resumo = { gravados: 2, adiados: 1, erros: 0 };
    const taxas = { sincronizar: jest.fn().mockResolvedValue(resumo) };
    const job = new EventosTaxasStripeJob(taxas as any);
    const agora = new Date("2026-12-03T15:00:00Z");
    await expect(job.sincronizarTaxas(agora)).resolves.toEqual(resumo);
    expect(taxas.sincronizar).toHaveBeenCalledWith(agora);
  });

  it("não executa duas rodadas ao mesmo tempo", async () => {
    let liberar!: (valor: unknown) => void;
    const taxas = { sincronizar: jest.fn().mockReturnValue(new Promise((resolve) => { liberar = resolve; })) };
    const job = new EventosTaxasStripeJob(taxas as any);
    const primeira = job.sincronizarTaxas();
    await expect(job.sincronizarTaxas()).resolves.toBeNull();
    liberar({ gravados: 0, adiados: 0, erros: 0 });
    await primeira;
    expect(taxas.sincronizar).toHaveBeenCalledTimes(1);
  });

  it("libera a próxima rodada depois de um erro", async () => {
    const erro = jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    const resumo = { gravados: 1, adiados: 0, erros: 0 };
    const taxas = { sincronizar: jest.fn().mockRejectedValueOnce(new Error("falhou")).mockResolvedValueOnce(resumo) };
    const job = new EventosTaxasStripeJob(taxas as any);
    await expect(job.sincronizarTaxas()).resolves.toBeNull();
    expect(erro).toHaveBeenCalled();
    await expect(job.sincronizarTaxas()).resolves.toEqual(resumo);
  });
});
