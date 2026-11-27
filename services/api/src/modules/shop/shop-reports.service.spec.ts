import { getDb } from "@essencia/db";
import { ShopReportsService } from "./shop-reports.service";
import { ReportFiltersDto, getReportDateRange } from "./dto/report-filters.dto";

type MockDb = ReturnType<typeof makeDb>;

jest.mock("@essencia/db", () => ({
  getDb: jest.fn(),
  shopOrders: { paidAt: "paidAt", createdAt: "orderCreatedAt", schoolId: "orderSchoolId", unitId: "orderUnitId", status: "orderStatus" }, shopOrderItems: {}, shopInventoryLedger: { createdAt: "ledgerCreatedAt", movementType: "movementType" }, shopInventory: { unitId: "inventoryUnitId" },
  shopInterestRequests: { createdAt: "interestCreatedAt", schoolId: "interestSchoolId", unitId: "interestUnitId" }, shopInterestItems: {}, shopProductVariants: {}, shopProducts: {},
  and: jest.fn((...args) => ({ op: "and", args })),
  eq: jest.fn((...args) => ({ op: "eq", args })),
  gte: jest.fn((...args) => ({ op: "gte", args })),
  lt: jest.fn((...args) => ({ op: "lt", args })),
  isNotNull: jest.fn((...args) => ({ op: "isNotNull", args })),
  inArray: jest.fn((...args) => ({ op: "inArray", args })),
}));

function makeDb() {
  return {
    query: {
      shopOrders: { findMany: jest.fn() },
      shopInventory: { findMany: jest.fn() },
      shopInterestRequests: { findMany: jest.fn() },
    },
  };
}

const scope = { userId: "user", role: "gerente_unidade", schoolId: "school", unitId: "unit" };
const filters: ReportFiltersDto = { startDate: "2026-11-01", endDate: "2026-11-30" };

describe("ShopReportsService", () => {
  let service: ShopReportsService;
  let db: MockDb;

  beforeEach(() => {
    db = makeDb();
    (getDb as jest.Mock).mockReturnValue(db);
    service = new ShopReportsService();
  });

  it("filtra vendas por paidAt e agrega por produto e tamanho no escopo da unidade", async () => {
    db.query.shopOrders.findMany.mockResolvedValue([
      {
        id: "order-1", status: "PAGO", totalAmount: 2500, paidAt: new Date("2026-11-15T12:00:00Z"),
        schoolId: "school", unitId: "unit", items: [
          { quantity: 2, unitPrice: 1250, variant: { id: "variant-1", size: "M", product: { id: "product-1", name: "Camiseta" } },
          },
        ],
      },
    ]);

    const result = await service.getSalesReport(filters, scope);

    expect(result).toEqual({
      totalOrders: 1, totalAmount: 2500, totalItems: 2,
      items: [{ productId: "product-1", productName: "Camiseta", variantId: "variant-1", size: "M", quantity: 2, totalAmount: 2500 }],
    });
    const query = db.query.shopOrders.findMany.mock.calls[0][0];
    expect(query.with.items.with.variant.with.product).toBe(true);
    expect(JSON.stringify(query.where)).toContain("paidAt");
    expect(JSON.stringify(query.where)).toContain("PAGO");
    expect(JSON.stringify(query.where)).toContain("RETIRADO");
    expect(JSON.stringify(query.where)).toContain("school");
    expect(JSON.stringify(query.where)).toContain("unit");
  });

  it("retorna estoque agregado por movimentação e saldo atual", async () => {
    db.query.shopInventory.findMany.mockResolvedValue([
      { id: "inventory-1", unitId: "unit", quantity: 8, reservedQuantity: 2, variant: { id: "variant-1", size: "M", product: { id: "product-1", name: "Camiseta", schoolId: "school" } },
        ledger: [
          { movementType: "ENTRADA", quantityChange: 10, createdAt: new Date("2026-11-10T12:00:00") },
          { movementType: "VENDA_ONLINE", quantityChange: -2, createdAt: new Date("2026-11-11T12:00:00") },
        ] },
    ]);

    const result = await service.getInventoryReport(filters, scope);

    expect(result.summary).toEqual({ ENTRADA: 10, VENDA_ONLINE: -2, VENDA_PRESENCIAL: 0, AJUSTE: 0, RESERVA: 0, LIBERACAO: 0 });
    const query = db.query.shopInventory.findMany.mock.calls[0][0];
    expect(JSON.stringify(query.where)).toContain("unit");
    expect(JSON.stringify(query.with.ledger.where)).toContain("ledgerCreatedAt");
    expect(result.items).toEqual([{ productId: "product-1", productName: "Camiseta", variantId: "variant-1", size: "M", quantity: 8, reservedQuantity: 2, movements: { ENTRADA: 10, VENDA_ONLINE: -2, VENDA_PRESENCIAL: 0, AJUSTE: 0, RESERVA: 0, LIBERACAO: 0 } }]);
  });

  it("agrega interesse por variante e status no período", async () => {
    db.query.shopInterestRequests.findMany.mockResolvedValue([
      { id: "request-1", status: "PENDENTE", items: [{ quantity: 3, variant: { id: "variant-1", size: "M", product: { id: "product-1", name: "Camiseta" } } }] },
      { id: "request-2", status: "CONTATADO", items: [{ quantity: 1, variant: { id: "variant-1", size: "M", product: { id: "product-1", name: "Camiseta" } } }] },
    ]);

    const result = await service.getInterestReport(filters, scope);

    const query = db.query.shopInterestRequests.findMany.mock.calls[0][0];
    expect(JSON.stringify(query.where)).toContain("interestCreatedAt");
    expect(JSON.stringify(query.where)).toContain("school");
    expect(JSON.stringify(query.where)).toContain("unit");
    expect(result).toEqual({
      totalRequests: 2, totalItems: 4,
      byStatus: { PENDENTE: 1, CONTATADO: 1 },
      items: [{ productId: "product-1", productName: "Camiseta", variantId: "variant-1", size: "M", quantity: 4 }],
    });
  });

  it("usa a janela padrão por componentes de calendário", () => {
    const original = Date;
    jest.useFakeTimers();
    jest.setSystemTime(new original(2026, 9, 31, 12));
    const range = getReportDateRange({});
    expect(range.start.getDate()).toBe(1);
    expect(range.end.getDate()).toBe(1);
    expect(range.end.getMonth()).toBe(10);
    jest.useRealTimers();
  });

  it("mantém totais vazios quando não há dados", async () => {
    db.query.shopOrders.findMany.mockResolvedValue([]);
    db.query.shopInventory.findMany.mockResolvedValue([]);
    db.query.shopInterestRequests.findMany.mockResolvedValue([]);

    await expect(service.getSalesReport(filters, scope)).resolves.toEqual({ totalOrders: 0, totalAmount: 0, totalItems: 0, items: [] });
    await expect(service.getInventoryReport(filters, scope)).resolves.toMatchObject({ items: [] });
    await expect(service.getInterestReport(filters, scope)).resolves.toEqual({ totalRequests: 0, totalItems: 0, byStatus: {}, items: [] });
  });

  it("valida datas e converte o fim inclusivo para limite exclusivo", () => {
    expect(getReportDateRange(filters)).toEqual({ start: new Date("2026-11-01T00:00:00"), end: new Date("2026-12-01T00:00:00") });
    expect(() => getReportDateRange({ startDate: "2026-12-01", endDate: "2026-11-01" })).toThrow();
    expect(() => getReportDateRange({ startDate: "2026-02-30", endDate: "2026-03-01" })).toThrow();
  });
});
