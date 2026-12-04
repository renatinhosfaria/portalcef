import { AuthGuard } from "../../common/guards/auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { EVENTOS_ADMIN_ROLES } from "./eventos.constants";
import { EventosRelatoriosController } from "./eventos-relatorios.controller";

const ator = { userId: "u1", schoolId: "s1", role: "diretora_geral" } as any;

function criar() {
  const service = {
    vendas: jest.fn().mockResolvedValue({ relatorio: "vendas" }),
    financeiro: jest.fn().mockResolvedValue({ relatorio: "financeiro" }),
  };
  return { service, controller: new EventosRelatoriosController(service as any) };
}

describe("EventosRelatoriosController", () => {
  it("declara prefixo, guards na ordem e papéis administrativos", () => {
    expect(Reflect.getMetadata("path", EventosRelatoriosController)).toBe("eventos/admin/:id/relatorios");
    expect(Reflect.getMetadata("__guards__", EventosRelatoriosController)).toEqual([AuthGuard, RolesGuard]);
    expect(Reflect.getMetadata("roles", EventosRelatoriosController)).toEqual([...EVENTOS_ADMIN_ROLES]);
    expect(Reflect.getMetadata("roles:exact", EventosRelatoriosController)).toBe(true);
  });

  it("mapeia GET vendas e GET financeiro", () => {
    const proto = EventosRelatoriosController.prototype as any;
    const rota = (nome: string) => [Reflect.getMetadata("method", proto[nome]), Reflect.getMetadata("path", proto[nome])];
    expect(rota("vendas")).toEqual([0, "vendas"]);
    expect(rota("financeiro")).toEqual([0, "financeiro"]);
  });

  it("repassa evento e ator ao serviço", async () => {
    const { controller, service } = criar();
    await expect(controller.vendas("e1", ator)).resolves.toEqual({ relatorio: "vendas" });
    await expect(controller.financeiro("e1", ator)).resolves.toEqual({ relatorio: "financeiro" });
    expect(service.vendas).toHaveBeenCalledWith("e1", ator);
    expect(service.financeiro).toHaveBeenCalledWith("e1", ator);
  });
});
