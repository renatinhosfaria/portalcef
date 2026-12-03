import { BadRequestException } from "@nestjs/common";
import { AuthGuard } from "../../common/guards/auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { EVENTOS_ADMIN_ROLES } from "./eventos.constants";
import { EventosPedidosAdminController } from "./eventos-pedidos-admin.controller";

const ator = { userId: "u1", schoolId: "s1", role: "diretora_geral" } as any;

function criar() {
  const service = {
    listar: jest.fn().mockResolvedValue([{ id: "p1" }]),
    obterVoucher: jest.fn().mockResolvedValue({ id: "p1", ingressos: [] }),
    corrigirContato: jest.fn().mockResolvedValue({ id: "p1" }),
  };
  return { service, controller: new EventosPedidosAdminController(service as any) };
}

describe("EventosPedidosAdminController", () => {
  it("declara prefixo, guards na ordem e papéis administrativos", () => {
    expect(Reflect.getMetadata("path", EventosPedidosAdminController)).toBe("eventos/admin/:id");
    expect(Reflect.getMetadata("__guards__", EventosPedidosAdminController)).toEqual([AuthGuard, RolesGuard]);
    expect(Reflect.getMetadata("roles", EventosPedidosAdminController)).toEqual([...EVENTOS_ADMIN_ROLES]);
    expect(Reflect.getMetadata("roles:exact", EventosPedidosAdminController)).toBe(true);
  });

  it("mapeia método e caminho das três rotas", () => {
    const proto = EventosPedidosAdminController.prototype as any;
    const rota = (nome: string) => [Reflect.getMetadata("method", proto[nome]), Reflect.getMetadata("path", proto[nome])];
    expect(rota("listar")).toEqual([0, "pedidos"]);
    expect(rota("voucher")).toEqual([0, "pedidos/:orderId/voucher"]);
    expect(rota("corrigirContato")).toEqual([4, "pedidos/:orderId/contato"]);
  });

  it("repassa evento, pedido, corpo validado e ator", async () => {
    const { controller, service } = criar();
    await expect(controller.listar("e1", ator)).resolves.toEqual([{ id: "p1" }]);
    await controller.voucher("e1", "p1", ator);
    await controller.corrigirContato("e1", "p1", { email: " a@b.com ", phone: " 34999991234 ", motivo: " erro " }, ator);

    expect(service.listar).toHaveBeenCalledWith("e1", ator);
    expect(service.obterVoucher).toHaveBeenCalledWith("e1", "p1", ator);
    expect(service.corrigirContato).toHaveBeenCalledWith("e1", "p1", { email: "a@b.com", phone: "34999991234", motivo: "erro" }, ator);
  });

  it("recusa corpo sem motivo com VALIDATION_ERROR", async () => {
    const { controller, service } = criar();
    const erro: any = await controller.corrigirContato("e1", "p1", { email: "a@b.com", phone: "34999991234" }, ator).catch((e) => e);
    expect(erro).toBeInstanceOf(BadRequestException);
    expect(erro.getResponse()).toMatchObject({ code: "VALIDATION_ERROR" });
    expect(service.corrigirContato).not.toHaveBeenCalled();
  });
});
