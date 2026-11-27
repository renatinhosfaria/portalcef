import { BadRequestException } from "@nestjs/common";
import { ShopAdminController } from "./shop-admin.controller";

describe("ShopAdminController relatórios", () => {
  const reports = {
    getSalesReport: jest.fn().mockResolvedValue({ totalOrders: 1 }),
    getInventoryReport: jest.fn().mockResolvedValue({ summary: {} }),
    getInterestReport: jest.fn().mockResolvedValue({ totalRequests: 1 }),
  };
  const user = { userId: "u", role: "gerente_unidade", schoolId: "school", unitId: "unit" };
  const controller = new ShopAdminController({} as never, {} as never, {} as never, {} as never, {} as never, reports as never);

  beforeEach(() => jest.clearAllMocks());

  it("repassa datas e escopo para vendas", async () => {
    const filters = { startDate: "2026-11-01", endDate: "2026-11-30" };
    await expect(controller.getSalesReport({ user }, filters)).resolves.toEqual({ success: true, data: { totalOrders: 1 } });
    expect(reports.getSalesReport).toHaveBeenCalledWith(filters, { userId: "u", role: "gerente_unidade", schoolId: "school", unitId: "unit" });
  });

  it("expõe os três relatórios com a resposta de sucesso", async () => {
    await expect(controller.getInventoryReport({ user }, {})).resolves.toEqual({ success: true, data: { summary: {} } });
    await expect(controller.getInterestReport({ user }, {})).resolves.toEqual({ success: true, data: { totalRequests: 1 } });
  });

  it("converte erro de filtro em BadRequestException", async () => {
    reports.getSalesReport.mockRejectedValueOnce(new Error("Data inválida"));
    await expect(controller.getSalesReport({ user }, { startDate: "2026-02-30" })).rejects.toBeInstanceOf(BadRequestException);
  });
});
