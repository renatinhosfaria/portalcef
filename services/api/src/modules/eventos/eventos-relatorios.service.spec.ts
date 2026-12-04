import { Test } from "@nestjs/testing";
import { eventos } from "@essencia/db";
import type { EventoActor } from "@essencia/shared/types";
import { AuthGuard } from "../../common/guards/auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { DatabaseService } from "../../common/database/database.service";
import { avaliarPredicado } from "./avaliar-predicado.spec-helper";
import { EventosRelatoriosController } from "./eventos-relatorios.controller";
import { EventosRelatoriosService } from "./eventos-relatorios.service";
import { montarRelatorioFinanceiro, montarRelatorioVendas } from "./relatorios-evento";

jest.mock("./relatorios-evento", () => ({
  montarRelatorioVendas: jest.fn(),
  montarRelatorioFinanceiro: jest.fn(),
  STATUS_PEDIDO_PAGO: ["CONFIRMADO", "USADO", "NO_SHOW"],
  STATUS_INGRESSO_VALIDO: ["EMITIDO", "USADO"],
}));

const ator: EventoActor = { userId: "user-1", role: "gerente_unidade", schoolId: "escola-1" };
const master = { userId: "user-2", role: "master", schoolId: null } as unknown as EventoActor;

class FakeDb {
  eventos = [
    { id: "event-1", schoolId: "escola-1", title: "Espetáculo" },
    { id: "event-2", schoolId: "escola-2", title: "Outro" },
  ];
  select() {
    return {
      from: (tabela: unknown) => ({
        where: async (predicado: unknown) => (tabela === eventos ? this.eventos.filter((e) => avaliarPredicado(predicado, e)) : []),
      }),
    };
  }
}

function criar() {
  const service = new EventosRelatoriosService({ db: new FakeDb() } as any);
  const dados = { evento: { id: "event-1", titulo: "Espetáculo" } } as any;
  const carregarDados = jest.spyOn(service, "carregarDados").mockResolvedValue(dados);
  return { service, carregarDados, dados };
}

describe("EventosRelatoriosService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (montarRelatorioVendas as jest.Mock).mockReturnValue({ relatorio: "vendas" });
    (montarRelatorioFinanceiro as jest.Mock).mockReturnValue({ relatorio: "financeiro" });
  });

  it("evento inexistente responde 404 EVENT_NOT_FOUND", async () => {
    const { service, carregarDados } = criar();
    await expect(service.vendas("nao-existe", ator)).rejects.toMatchObject({ response: { code: "EVENT_NOT_FOUND" } });
    expect(carregarDados).not.toHaveBeenCalled();
  });

  it("evento de outra escola é recusado com FORBIDDEN", async () => {
    const { service, carregarDados } = criar();
    await expect(service.financeiro("event-2", ator)).rejects.toMatchObject({ response: { code: "FORBIDDEN" } });
    expect(carregarDados).not.toHaveBeenCalled();
  });

  it("master vê evento de qualquer escola", async () => {
    const { service, carregarDados } = criar();
    await expect(service.vendas("event-2", master)).resolves.toEqual({ relatorio: "vendas" });
    expect(carregarDados).toHaveBeenCalledWith({ id: "event-2", titulo: "Outro" });
  });

  it("vendas monta o relatório com os dados do evento", async () => {
    const { service, carregarDados, dados } = criar();
    await expect(service.vendas("event-1", ator)).resolves.toEqual({ relatorio: "vendas" });
    expect(carregarDados).toHaveBeenCalledWith({ id: "event-1", titulo: "Espetáculo" });
    expect(montarRelatorioVendas).toHaveBeenCalledWith(dados, expect.any(Date));
  });

  it("financeiro monta o relatório com os dados do evento", async () => {
    const { service, carregarDados, dados } = criar();
    await expect(service.financeiro("event-1", ator)).resolves.toEqual({ relatorio: "financeiro" });
    expect(carregarDados).toHaveBeenCalledWith({ id: "event-1", titulo: "Espetáculo" });
    expect(montarRelatorioFinanceiro).toHaveBeenCalledWith(dados, expect.any(Date));
  });

  it("carregarDados lê tudo numa transação só de leitura com foto única", async () => {
    const consulta: any = { from: () => consulta, innerJoin: () => consulta, where: () => consulta, groupBy: () => consulta, then: (resolver: (v: unknown[]) => unknown) => resolver([]) };
    const tx = { select: jest.fn(() => consulta) };
    const fora = jest.fn(() => { throw new Error("consulta fora da transação"); });
    const transaction = jest.fn(async (callback: (t: unknown) => Promise<unknown>, _config: unknown) => callback(tx));
    const service = new EventosRelatoriosService({ db: { select: fora, transaction } } as any);
    await service.carregarDados({ id: "event-1", titulo: "Espetáculo" });
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transaction.mock.calls[0][1]).toEqual({ isolationLevel: "repeatable read", accessMode: "read only" });
    expect(tx.select).toHaveBeenCalledTimes(8);
    expect(fora).not.toHaveBeenCalled();
  });

  it("resolve serviço e controller pela injeção de dependências", async () => {
    const modulo = await Test.createTestingModule({
      controllers: [EventosRelatoriosController],
      providers: [EventosRelatoriosService, { provide: DatabaseService, useValue: { db: {} } }],
    })
      .overrideGuard(AuthGuard).useValue({})
      .overrideGuard(RolesGuard).useValue({})
      .compile();
    expect(modulo.get(EventosRelatoriosService)).toBeInstanceOf(EventosRelatoriosService);
    expect(modulo.get(EventosRelatoriosController)).toBeInstanceOf(EventosRelatoriosController);
  });
});
