import { BadRequestException, GoneException } from "@nestjs/common";
import { IS_PUBLIC_KEY } from "../../common/decorators/public.decorator";
import { IP_REAL_DO_PROXY } from "../../common/guards/throttler-ip-real.guard";
import { EventosPortariaController } from "./eventos-portaria.controller";

const sessaoId = "11111111-1111-4111-8111-111111111111";
const ingressoId = "22222222-2222-4222-8222-222222222222";
const checkinId = "33333333-3333-4333-8333-333333333333";
const aparelho = "aparelho-a-0000000000";
const operador = { tipo: "LINK", linkId: "l1", aparelho };

function criar() {
  const links = { resolver: jest.fn().mockResolvedValue({ linkId: "l1", eventId: "evt-do-link" }) };
  const checkin = {
    sessoes: jest.fn().mockResolvedValue({ sessoes: [] }),
    consultar: jest.fn().mockResolvedValue({ cartao: true }),
    confirmar: jest.fn().mockResolvedValue({ confirmado: true }),
    reentrada: jest.fn().mockResolvedValue({ reentrada: true }),
    desfazer: jest.fn().mockResolvedValue({ contagem: {} }),
    minhasEntradas: jest.fn().mockResolvedValue([]),
  };
  return { links, checkin, controller: new EventosPortariaController(links as any, checkin as any) };
}

async function erroValidacao(promessa: Promise<unknown>) {
  const erro = await promessa.then(() => null, (e) => e);
  expect(erro).toBeInstanceOf(BadRequestException);
  expect((erro as BadRequestException).getResponse()).toMatchObject({ code: "VALIDATION_ERROR" });
}

const rotas = ["sessoes", "consultar", "confirmar", "reentrada", "desfazer", "minhasEntradas"];

describe("EventosPortariaController", () => {
  it("é público, usa o IP real do proxy e não tem guards", () => {
    expect(Reflect.getMetadata("path", EventosPortariaController)).toBe("eventos/portaria/check-in");
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, EventosPortariaController)).toBe(true);
    expect(Reflect.getMetadata(IP_REAL_DO_PROXY, EventosPortariaController)).toBe(true);
    expect(Reflect.getMetadata("__guards__", EventosPortariaController)).toBeUndefined();
  });

  it("aplica throttle estrito de 300 por minuto em cada rota", () => {
    const proto = EventosPortariaController.prototype as any;
    for (const nome of rotas) {
      expect(Reflect.getMetadata("THROTTLER:LIMITstrict", proto[nome])).toBe(300);
      expect(Reflect.getMetadata("THROTTLER:TTLstrict", proto[nome])).toBe(60000);
    }
  });

  it("mapeia método, caminho e status de cada rota", () => {
    const proto = EventosPortariaController.prototype as any;
    const rota = (nome: string) => [Reflect.getMetadata("method", proto[nome]), Reflect.getMetadata("path", proto[nome])];
    expect(rota("sessoes")).toEqual([0, "sessoes"]);
    expect(rota("consultar")).toEqual([1, "consultar"]);
    expect(rota("confirmar")).toEqual([1, "confirmar"]);
    expect(rota("reentrada")).toEqual([1, "reentrada"]);
    expect(rota("desfazer")).toEqual([1, "entradas/:checkinId/desfazer"]);
    expect(rota("minhasEntradas")).toEqual([0, "minhas-entradas"]);
    for (const nome of ["consultar", "confirmar", "reentrada", "desfazer"]) {
      expect(Reflect.getMetadata("__httpCode__", proto[nome])).toBe(200);
    }
  });

  it("resolve o link e repassa o evento do link com o operador LINK", async () => {
    const { controller, links, checkin } = criar();
    await controller.sessoes("cod", aparelho);
    expect(links.resolver).toHaveBeenCalledWith("cod");
    expect(checkin.sessoes).toHaveBeenCalledWith("evt-do-link", operador);

    await controller.consultar({ sessaoId, qr: " abc " }, "cod", aparelho);
    expect(checkin.consultar).toHaveBeenCalledWith("evt-do-link", { sessaoId, qr: "abc" }, operador);

    await controller.confirmar({ sessaoId, ingressoId }, "cod", aparelho);
    expect(checkin.confirmar).toHaveBeenCalledWith("evt-do-link", { sessaoId, ingressoId }, operador);

    await controller.reentrada({ sessaoId, ingressoId, motivo: "saiu e voltou" }, "cod", aparelho);
    expect(checkin.reentrada).toHaveBeenCalledWith("evt-do-link", { sessaoId, ingressoId, motivo: "saiu e voltou" }, operador);

    await controller.desfazer(checkinId, "cod", aparelho);
    expect(checkin.desfazer).toHaveBeenCalledWith("evt-do-link", checkinId, operador);

    await controller.minhasEntradas(sessaoId, "cod", aparelho);
    expect(checkin.minhasEntradas).toHaveBeenCalledWith("evt-do-link", sessaoId, operador);
  });

  it("repassa código ausente ao resolver, que o recusa", async () => {
    const { controller, links, checkin } = criar();
    const invalido = new BadRequestException({ code: "LINK_PORTARIA_INVALIDO" });
    links.resolver.mockRejectedValueOnce(invalido);
    await expect(controller.sessoes(undefined, aparelho)).rejects.toBe(invalido);
    expect(links.resolver).toHaveBeenCalledWith(undefined);
    expect(checkin.sessoes).not.toHaveBeenCalled();
  });

  it("valida o corpo de consultar: qr e número juntos dão VALIDATION_ERROR", async () => {
    const { controller, checkin } = criar();
    await erroValidacao(controller.consultar({ sessaoId, qr: "abc", numero: "AB12CD34" }, "cod", aparelho));
    expect(checkin.consultar).not.toHaveBeenCalled();
  });

  it("recusa aparelho inválido sem chamar o check-in", async () => {
    const { controller, checkin } = criar();
    await erroValidacao(controller.sessoes("cod", "curto"));
    await erroValidacao(controller.sessoes("cod", undefined));
    expect(checkin.sessoes).not.toHaveBeenCalled();
  });

  it("link encerrado responde encerrado antes de validar o aparelho", async () => {
    const { controller, links, checkin } = criar();
    const encerrado = new GoneException({ code: "LINK_PORTARIA_ENCERRADO" });
    links.resolver.mockRejectedValue(encerrado);
    await expect(controller.sessoes("cod", "curto")).rejects.toBe(encerrado);
    await expect(controller.confirmar({ sessaoId, ingressoId }, "cod", "curto")).rejects.toBe(encerrado);
    expect(checkin.sessoes).not.toHaveBeenCalled();
    expect(checkin.confirmar).not.toHaveBeenCalled();
  });

  it("recusa ids inválidos em desfazer e minhas-entradas", async () => {
    const { controller, checkin } = criar();
    await erroValidacao(controller.desfazer("nao-e-uuid", "cod", aparelho));
    await erroValidacao(controller.minhasEntradas("123", "cod", aparelho));
    expect(checkin.desfazer).not.toHaveBeenCalled();
    expect(checkin.minhasEntradas).not.toHaveBeenCalled();
  });
});
