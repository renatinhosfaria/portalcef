import { BadRequestException } from "@nestjs/common";
import { AuthGuard } from "../../common/guards/auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { EVENTOS_ADMIN_ROLES } from "./eventos.constants";
import { EventosCheckinController } from "./eventos-checkin.controller";

const ator = { userId: "u1", schoolId: "s1", role: "diretora_geral" } as any;
const sessaoId = "11111111-1111-4111-8111-111111111111";
const ingressoId = "22222222-2222-4222-8222-222222222222";
const checkinId = "33333333-3333-4333-8333-333333333333";

function criar() {
  const service = {
    sessoes: jest.fn().mockResolvedValue({ sessoes: [] }),
    consultar: jest.fn().mockResolvedValue({ cartao: true }),
    confirmar: jest.fn().mockResolvedValue({ confirmado: true }),
    reentrada: jest.fn().mockResolvedValue({ reentrada: true }),
    desfazer: jest.fn().mockResolvedValue({ contagem: {} }),
    minhasEntradas: jest.fn().mockResolvedValue([]),
  };
  const links = {
    atual: jest.fn().mockResolvedValue({ ativo: true }),
    gerar: jest.fn().mockResolvedValue({ ativo: true }),
    desativar: jest.fn().mockResolvedValue({ ativo: false }),
  };
  return { service, links, controller: new EventosCheckinController(service as any, links as any) };
}

async function erroDe(promessa: Promise<unknown>) {
  const erro = await promessa.then(() => null, (e) => e);
  expect(erro).toBeInstanceOf(BadRequestException);
  expect((erro as BadRequestException).getResponse()).toMatchObject({ code: "VALIDATION_ERROR" });
}

describe("EventosCheckinController", () => {
  it("declara prefixo, guards na ordem e papéis administrativos", () => {
    expect(Reflect.getMetadata("path", EventosCheckinController)).toBe("eventos/admin/:id/check-in");
    expect(Reflect.getMetadata("__guards__", EventosCheckinController)).toEqual([AuthGuard, RolesGuard]);
    expect(Reflect.getMetadata("roles", EventosCheckinController)).toEqual([...EVENTOS_ADMIN_ROLES]);
    expect(Reflect.getMetadata("roles:exact", EventosCheckinController)).toBe(true);
  });

  it("mapeia método e caminho de cada rota", () => {
    const proto = EventosCheckinController.prototype as any;
    const rota = (nome: string) => [Reflect.getMetadata("method", proto[nome]), Reflect.getMetadata("path", proto[nome])];
    expect(rota("sessoes")).toEqual([0, "sessoes"]);
    expect(rota("consultar")).toEqual([1, "consultar"]);
    expect(rota("confirmar")).toEqual([1, "confirmar"]);
    expect(rota("reentrada")).toEqual([1, "reentrada"]);
    expect(rota("desfazer")).toEqual([1, "entradas/:checkinId/desfazer"]);
    expect(rota("minhasEntradas")).toEqual([0, "minhas-entradas"]);
    expect(rota("linkAtual")).toEqual([0, "link"]);
    expect(rota("linkGerar")).toEqual([1, "link"]);
    expect(rota("linkDesativar")).toEqual([1, "link/desativar"]);
  });

  it("repassa (id, actor) nas rotas do link e responde 200 nos POST", async () => {
    const { controller, links } = criar();
    const proto = EventosCheckinController.prototype as any;
    expect(Reflect.getMetadata("__httpCode__", proto.linkGerar)).toBe(200);
    expect(Reflect.getMetadata("__httpCode__", proto.linkDesativar)).toBe(200);
    await controller.linkAtual("e1", ator);
    await controller.linkGerar("e1", ator);
    await controller.linkDesativar("e1", ator);
    expect(links.atual).toHaveBeenCalledWith("e1", ator);
    expect(links.gerar).toHaveBeenCalledWith("e1", ator);
    expect(links.desativar).toHaveBeenCalledWith("e1", ator);
  });

  it("responde 200 nos POST", () => {
    const proto = EventosCheckinController.prototype as any;
    for (const nome of ["consultar", "confirmar", "reentrada", "desfazer"]) {
      expect(Reflect.getMetadata("__httpCode__", proto[nome])).toBe(200);
    }
  });

  it("repassa evento, corpo validado e operador (usuário) ao serviço", async () => {
    const { controller, service } = criar();
    const operador = { tipo: "USUARIO", actor: ator };
    await controller.sessoes("e1", ator);
    expect(service.sessoes).toHaveBeenCalledWith("e1", operador);

    await controller.consultar("e1", { sessaoId, qr: " abc " }, ator);
    expect(service.consultar).toHaveBeenCalledWith("e1", { sessaoId, qr: "abc" }, operador);

    await controller.confirmar("e1", { sessaoId, ingressoId }, ator);
    expect(service.confirmar).toHaveBeenCalledWith("e1", { sessaoId, ingressoId }, operador);

    await controller.reentrada("e1", { sessaoId, ingressoId, motivo: " saiu e voltou " }, ator);
    expect(service.reentrada).toHaveBeenCalledWith("e1", { sessaoId, ingressoId, motivo: "saiu e voltou" }, operador);

    await controller.desfazer("e1", checkinId, ator);
    expect(service.desfazer).toHaveBeenCalledWith("e1", checkinId, operador);

    await controller.minhasEntradas("e1", sessaoId, ator);
    expect(service.minhasEntradas).toHaveBeenCalledWith("e1", sessaoId, operador);
  });

  it("recusa consulta com qr e número juntos", async () => {
    const { controller, service } = criar();
    await erroDe(Promise.resolve().then(() => controller.consultar("e1", { sessaoId, qr: "abc", numero: "AB12CD34" }, ator)));
    expect(service.consultar).not.toHaveBeenCalled();
  });

  it("recusa corpo inválido em confirmar e reentrada", async () => {
    const { controller } = criar();
    await erroDe(Promise.resolve().then(() => controller.confirmar("e1", { sessaoId, ingressoId: "x" }, ator)));
    await erroDe(Promise.resolve().then(() => controller.reentrada("e1", { sessaoId, ingressoId, motivo: "ab" }, ator)));
  });

  it("recusa sessaoId inválido em minhas-entradas", async () => {
    const { controller, service } = criar();
    await erroDe(Promise.resolve().then(() => controller.minhasEntradas("e1", "123", ator)));
    await erroDe(Promise.resolve().then(() => controller.minhasEntradas("e1", undefined as any, ator)));
    expect(service.minhasEntradas).not.toHaveBeenCalled();
  });

  it("recusa checkinId inválido em desfazer", async () => {
    const { controller, service } = criar();
    await erroDe(Promise.resolve().then(() => controller.desfazer("e1", "nao-e-uuid", ator)));
    expect(service.desfazer).not.toHaveBeenCalled();
  });
});
