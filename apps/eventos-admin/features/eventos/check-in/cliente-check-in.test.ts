import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "./api-check-in";
import { criarClientePainel } from "./cliente-check-in";

vi.mock("./api-check-in", () => ({
  listarSessoesCheckin: vi.fn(),
  consultarIngresso: vi.fn(),
  confirmarEntrada: vi.fn(),
  liberarReentrada: vi.fn(),
  desfazerEntrada: vi.fn(),
  listarMinhasEntradas: vi.fn(),
}));

beforeEach(() => vi.clearAllMocks());

describe("criarClientePainel", () => {
  const cliente = criarClientePainel("e1");

  it("listarSessoes chama listarSessoesCheckin com o evento", async () => {
    vi.mocked(api.listarSessoesCheckin).mockResolvedValue({ sessoes: [] } as never);
    await expect(cliente.listarSessoes()).resolves.toEqual({ sessoes: [] });
    expect(api.listarSessoesCheckin).toHaveBeenCalledWith("e1");
  });

  it("consultar chama consultarIngresso com o evento e a entrada", async () => {
    const input = { codigo: "x" } as never;
    vi.mocked(api.consultarIngresso).mockResolvedValue("cartao" as never);
    await expect(cliente.consultar(input)).resolves.toBe("cartao");
    expect(api.consultarIngresso).toHaveBeenCalledWith("e1", input);
  });

  it("confirmar chama confirmarEntrada com o evento e a entrada", async () => {
    const input = { codigo: "x" } as never;
    vi.mocked(api.confirmarEntrada).mockResolvedValue("resp" as never);
    await expect(cliente.confirmar(input)).resolves.toBe("resp");
    expect(api.confirmarEntrada).toHaveBeenCalledWith("e1", input);
  });

  it("reentrada chama liberarReentrada com o evento e a entrada", async () => {
    const input = { codigo: "x" } as never;
    vi.mocked(api.liberarReentrada).mockResolvedValue("resp" as never);
    await expect(cliente.reentrada(input)).resolves.toBe("resp");
    expect(api.liberarReentrada).toHaveBeenCalledWith("e1", input);
  });

  it("desfazer chama desfazerEntrada com o evento e o checkinId", async () => {
    vi.mocked(api.desfazerEntrada).mockResolvedValue({ contagem: {} } as never);
    await cliente.desfazer("c1");
    expect(api.desfazerEntrada).toHaveBeenCalledWith("e1", "c1");
  });

  it("ultimasEntradas chama listarMinhasEntradas com o evento e a sessão", async () => {
    vi.mocked(api.listarMinhasEntradas).mockResolvedValue([] as never);
    await expect(cliente.ultimasEntradas("s1")).resolves.toEqual([]);
    expect(api.listarMinhasEntradas).toHaveBeenCalledWith("e1", "s1");
  });
});
