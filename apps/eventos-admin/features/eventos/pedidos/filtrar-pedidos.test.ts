import { describe, expect, it } from "vitest";
import type { PedidoAdminResumo } from "@essencia/shared/types";
import { filtrarPedidos, ordenarPedidos } from "./filtrar-pedidos";

function pedido(extra: Partial<PedidoAdminResumo>): PedidoAdminResumo {
  return {
    id: "id",
    orderNumber: "PED0000",
    status: "CONFIRMADO",
    sessionId: "s-1",
    sessionStartsAt: new Date("2026-12-10T19:00:00Z"),
    buyerName: null,
    buyerEmail: null,
    buyerPhone: null,
    totalCents: 10000,
    confirmedAt: null,
    ingressos: [],
    ...extra,
  };
}

const joao = pedido({
  id: "1",
  orderNumber: "PED0001",
  buyerName: "João Peçanha",
  buyerEmail: "JOAO@Exemplo.com",
  buyerPhone: "34999991234",
  ingressos: [{ numero: "ABCD2345", participantName: "Maria Clara", studentName: "Beatriz Souza", rowLabel: "A", seatNumber: "1", ticketTypeName: "Inteira", status: "EMITIDO" }],
});
const bruna = pedido({
  id: "2",
  orderNumber: "PED0002",
  buyerName: "Bruna Lima",
  buyerEmail: "bruna@exemplo.com",
  buyerPhone: "+5534988887777",
  ingressos: [{ numero: "WXYZ9876", participantName: "Pedro", studentName: null, rowLabel: "B", seatNumber: "2", ticketTypeName: "Inteira", status: "USADO" }],
});
const semContato = pedido({
  id: "3",
  orderNumber: "PED0003",
  ingressos: [{ numero: "QQQQ1111", participantName: "Ana", studentName: null, rowLabel: "C", seatNumber: "3", ticketTypeName: "Meia", status: "EMITIDO" }],
});
const todos = [joao, bruna, semContato];

const ids = (lista: PedidoAdminResumo[]) => lista.map((p) => p.id);

describe("filtrarPedidos", () => {
  it("encontra pelo nome do comprador sem acento e sem maiúsculas", () => {
    expect(ids(filtrarPedidos(todos, "joao"))).toEqual(["1"]);
    expect(ids(filtrarPedidos(todos, "PECANHA"))).toEqual(["1"]);
  });

  it("encontra pelo participante, pela aluna e pelo e-mail em maiúsculas", () => {
    expect(ids(filtrarPedidos(todos, "maria clara"))).toEqual(["1"]);
    expect(ids(filtrarPedidos(todos, "beatriz"))).toEqual(["1"]);
    expect(ids(filtrarPedidos(todos, "BRUNA@EXEMPLO.COM"))).toEqual(["2"]);
  });

  it("encontra por número de pedido e de ingresso com hífen, espaço ou minúsculas", () => {
    expect(ids(filtrarPedidos(todos, "abcd-2345"))).toEqual(["1"]);
    expect(ids(filtrarPedidos(todos, "wxyz 9876"))).toEqual(["2"]);
    expect(ids(filtrarPedidos(todos, "ped 0001"))).toEqual(["1"]);
  });

  it("encontra por telefone formatado ou pelos 4 últimos dígitos", () => {
    expect(ids(filtrarPedidos(todos, "(34) 99999-1234"))).toEqual(["1"]);
    expect(ids(filtrarPedidos(todos, "1234"))).toEqual(["1"]);
  });

  it("encontra telefone com código do país de um lado só", () => {
    expect(ids(filtrarPedidos(todos, "+55 34 99999-1234"))).toEqual(["1"]);
    expect(ids(filtrarPedidos(todos, "34988887777"))).toEqual(["2"]);
  });

  it("não usa a regra de telefone com menos de 4 dígitos", () => {
    expect(filtrarPedidos(todos, "12")).toEqual([]);
  });

  it("busca curta não casa com o código, mas casa com o texto", () => {
    const porCodigo = pedido({ id: "4", orderNumber: "PED0034", buyerName: "Carla" });
    const porNome = pedido({ id: "5", orderNumber: "PED0099", buyerName: "Turma 34" });
    expect(ids(filtrarPedidos([porCodigo, porNome], "34"))).toEqual(["5"]);
  });

  it("busca com letras não aciona a regra do telefone", () => {
    expect(filtrarPedidos(todos, "xx1234")).toEqual([]);
  });

  it("espaços repetidos valem como um só", () => {
    const maria = pedido({ id: "6", buyerName: "Maria  Silva" });
    expect(ids(filtrarPedidos([maria], "maria  silva"))).toEqual(["6"]);
    expect(ids(filtrarPedidos([maria], "maria silva"))).toEqual(["6"]);
  });

  it("busca vazia ou só com espaços devolve todos", () => {
    expect(filtrarPedidos(todos, "")).toEqual(todos);
    expect(filtrarPedidos(todos, "   ")).toEqual(todos);
  });

  it("pedido sem contato não quebra a busca", () => {
    expect(ids(filtrarPedidos(todos, "qqqq1111"))).toEqual(["3"]);
    expect(filtrarPedidos([semContato], "joao")).toEqual([]);
  });
});

describe("ordenarPedidos", () => {
  it("ordena em pt-BR com acentos no lugar certo e sem nome no fim", () => {
    const lista = [
      pedido({ id: "e", orderNumber: "PED0005", buyerName: "Érica" }),
      pedido({ id: "x", orderNumber: "PED0001", buyerName: null }),
      pedido({ id: "b", orderNumber: "PED0004", buyerName: "Bruna" }),
      pedido({ id: "a", orderNumber: "PED0003", buyerName: "Álvaro" }),
    ];
    const copia = [...lista];

    expect(ids(ordenarPedidos(lista))).toEqual(["a", "b", "e", "x"]);
    expect(lista).toEqual(copia);
  });

  it("desempata pelo número do pedido", () => {
    const lista = [
      pedido({ id: "2", orderNumber: "PED0002", buyerName: "Ana" }),
      pedido({ id: "1", orderNumber: "PED0001", buyerName: "ana" }),
    ];
    expect(ids(ordenarPedidos(lista))).toEqual(["1", "2"]);
  });
});
